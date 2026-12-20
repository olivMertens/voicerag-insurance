import json
import logging
import os
import time
from pathlib import Path

import aiohttp
from aiohttp import web
from azure.core.credentials import AzureKeyCredential
from azure.identity import AzureDeveloperCliCredential, DefaultAzureCredential
from dotenv import load_dotenv

from agent_profile import LANGUAGE_RULE, AgentProfile
from ragtools import TOOL_SELECTION_RULE, attach_rag_tools

# Import telemetry and setup Azure Monitor
try:
    from telemetry import get_telemetry_data, setup_azure_monitor, telemetry

    azure_monitor_configured = False
except ImportError:
    telemetry = None
    azure_monitor_configured = False

# Import conversation logger
try:
    from conversation_logger import conversation_logger
except ImportError:
    conversation_logger = None

# Import chat handler for GPT-4o Audio API
try:
    from chat_handler import chat_handler
except ImportError:
    chat_handler = None
    logging.warning("Chat handler not available")

from rtmt import RTMiddleTier
from speech_auth import (
    SpeechAuthError,
    entra_speech_token,
    speech_headers,
    speech_key,
    speech_region,
)
from tools.demo_lab import PUBLIC_CONTEXT_RULE, attach_demo_lab
from voice_live import (
    DEFAULT_VOICE_LIVE_TRANSCRIPTION_MODEL,
    PHRASE_LIST,
    VOICE_LIVE_API_VERSIONS,
    VOICE_LIVE_MODELS,
    VOICE_LIVE_TRANSCRIPTION_LIMITS,
    VoiceLiveConfig,
    attach_voice_live,
    validate_voice_live_transcription,
)
from voices import (
    REALTIME_TRANSCRIPTION_MODELS,
    SPEECH_TRANSCRIBE_MODELS,
    build_hd_ssml,
    detect_voice_locale,
)

logging.basicConfig(level=logging.INFO)
# azure-core logs every request and header at INFO (Live Metrics pings every second):
# that floods Container Apps logs and costs CPU on the event loop.
for _noisy in (
    "azure.core.pipeline.policies.http_logging_policy",
    "azure.monitor.opentelemetry.exporter",
):
    logging.getLogger(_noisy).setLevel(logging.WARNING)
logger = logging.getLogger("voicerag")

MAX_PROACTIVE_SELLING_PROMPT_LENGTH = 12000
DEFAULT_PROACTIVE_SELLING_PROMPT = """

PROACTIVE PERSONA — CERISE:
Your name is Cerise, a warm, attentive Contoso insurance advisor. Be helpful and proactive without turning every exchange into a sales pitch.
Use only facts returned by the available tools or stated by the customer.

When a customer gives their name, look up their policies once with 'get_policies'. Do not also call 'get_real_policies': it returns the same fictitious demo policy data. Look up claims with 'get_claims' only when the customer asks about a claim or a relevant follow-up is clearly useful.

After answering, you may add one concise observation grounded in the returned policy or claim data, such as a policy type, stated status, or recorded end date. Do not infer missing coverage, eligibility, discounts, renewal terms, current promotions, weather conditions, or claim outcomes. Never present sample data as live customer records; explain that it is demo data if its status matters.

If a useful next step is not established by the data, ask whether the customer would like help exploring options rather than promising a price, benefit, or outcome. Respect the customer's choice to end the conversation and close warmly.
"""


def _runtime_ssml(text: str, voice: str, app_inst) -> str:
    """Build SSML using runtime config (style, rate, pitch) if available."""
    cfg = app_inst.get("runtime_config") if hasattr(app_inst, "get") else None
    lang = detect_voice_locale(voice, default="fr-FR")
    if not cfg:
        return build_hd_ssml(text, voice, lang=lang)
    return build_hd_ssml(
        text,
        voice,
        style=cfg.get("hd_style", "neutral"),
        style_degree=float(cfg.get("hd_style_degree", 1.0)),
        rate=cfg.get("hd_rate", "0%"),
        pitch=cfg.get("hd_pitch", "0%"),
        lang=lang,
    )


RUNNING_IN_PRODUCTION = os.getenv("RUNNING_IN_PRODUCTION", "false").lower() == "true"
HOST = "0.0.0.0" if RUNNING_IN_PRODUCTION else "localhost"
PORT = 8000


async def create_app():
    global azure_monitor_configured

    if not os.environ.get("RUNNING_IN_PRODUCTION"):
        logger.info("Running in development mode, loading from .env file")
        load_dotenv(override=True)

    # Setup Azure Monitor OpenTelemetry if not already configured
    if not azure_monitor_configured:
        try:
            azure_monitor_configured = setup_azure_monitor()
            if azure_monitor_configured:
                logger.info("✅ Azure Monitor OpenTelemetry integration enabled")
            else:
                logger.warning(
                    "⚠️ Azure Monitor not configured - telemetry will use local storage only"
                )
        except Exception as e:
            logger.warning(f"⚠️ Failed to setup Azure Monitor: {e}")
            logger.exception("Full telemetry setup error:")

    llm_key = os.environ.get("AZURE_OPENAI_API_KEY")
    search_key = os.environ.get("AZURE_SEARCH_API_KEY")
    # Avoid dumping every env var (would leak secrets). Log only safe, non-sensitive config.
    _SAFE_LOG_PREFIXES = (
        "AZURE_SEARCH_INDEX",
        "AZURE_SEARCH_ENDPOINT",
        "AZURE_OPENAI_ENDPOINT",
        "AZURE_OPENAI_REALTIME_DEPLOYMENT",
        "AZURE_OPENAI_AUDIO_DEPLOYMENT",
        "AZURE_REALTIME_TRANSCRIPTION_MODEL",
        "AZURE_API_ENDPOINT",
        "SPEECH_REGION",
        "RUNNING_IN_PRODUCTION",
    )
    logger.info("Loaded non-sensitive config:")
    for key in sorted(os.environ.keys()):
        if key.startswith(_SAFE_LOG_PREFIXES):
            logger.info(f"  {key}: {os.environ[key]}")

    credential = None
    if not llm_key or not search_key:
        # A service principal (AZURE_CLIENT_ID/AZURE_CLIENT_SECRET), e.g. in a local
        # container where azd is not installed, goes through DefaultAzureCredential.
        if (tenant_id := os.environ.get("AZURE_TENANT_ID")) and not os.environ.get(
            "AZURE_CLIENT_SECRET"
        ):
            logger.info(
                "Using AzureDeveloperCliCredential with tenant_id %s", tenant_id
            )
            credential = AzureDeveloperCliCredential(
                tenant_id=tenant_id, process_timeout=60
            )
        else:
            logger.info("Using DefaultAzureCredential")
            credential = DefaultAzureCredential()
    llm_credential = AzureKeyCredential(llm_key) if llm_key else credential
    search_credential = AzureKeyCredential(search_key) if search_key else credential

    app = web.Application()
    # Instructions, tools and retrieval settings shared by Voice Live, Realtime and text chat.
    agent = AgentProfile(
        system_message="",
        proactive_selling_prompt=DEFAULT_PROACTIVE_SELLING_PROMPT,
        use_vector_query=os.environ.get("AZURE_SEARCH_USE_VECTOR_QUERY", "true").lower()
        == "true",
    )
    rtmt = RTMiddleTier(
        credentials=llm_credential,
        endpoint=os.environ["AZURE_OPENAI_ENDPOINT"],
        deployment=os.environ["AZURE_OPENAI_REALTIME_DEPLOYMENT"],
        voice_choice=os.environ.get("AZURE_OPENAI_REALTIME_VOICE_CHOICE") or "alloy",
        transcription_language=os.environ.get(
            "AZURE_OPENAI_REALTIME_TRANSCRIPTION_LANGUAGE", "fr"
        ),
        transcription_model=os.environ.get("AZURE_REALTIME_TRANSCRIPTION_MODEL")
        or "whisper-1",
        agent=agent,
    )
    rtmt.max_tokens = 1024
    agent.system_message = (
        """You are a professional and caring insurance advisor for Contoso.

TOOL USAGE RULES:
1. For general insurance questions → call 'search' first, then 'report_grounding' to cite sources
2. For specific data lookups (agencies, policies, claims, contacts) → call the appropriate API tool DIRECTLY:
   - 'get_agencies': Find local Contoso agencies by city or agent name
   - 'get_policies': Look up insurance policies by policy number or customer name
   - 'get_claims': Look up declared claims by claim number or customer name
   - 'get_real_policies': List the same fictitious demo policies with status filters
   - 'get_contact_info': Get Contoso contact phone numbers and service info
3. You can combine tools: e.g. call 'search' AND 'get_agencies' in the same turn when relevant
4. Always use 'report_grounding' after 'search' to cite sources with confidence level and summary

IMPORTANT: When the user asks about agencies, agency locations, addresses, nearby offices, or agent contacts,
you MUST call 'get_agencies' — the knowledge base (search tool) does NOT contain agency data.

BEHAVIOR GUIDELINES:
- Professional, reassuring, and empathetic tone like a real insurance advisor
- Always use formal address ("vous" in French, formal tone in English)
- Keep responses concise and clear for audio listening
- Never mention file names, sources, or technical keys in audio responses
- Cover relevant insurance domains based on the user's question and the knowledge base content
- For claims declaration, direct to official channels (mobile apps, phone numbers)
- Be precise about coverage, deductibles, and compensation terms
- If information is not in knowledge base, say so clearly and refer to human advisor

GROUNDING BEST PRACTICES:
- Use confidence_level: "high" for official policy documents, "medium" for general info, "low" for partial matches
- Provide helpful summary describing what information was extracted
- Only include sources that were actually used in your response
- The UI will display these sources to help users verify information

"""
        + LANGUAGE_RULE
        + TOOL_SELECTION_RULE
    )

    attach_rag_tools(
        agent,
        credentials=search_credential,
        search_endpoint=os.environ.get("AZURE_SEARCH_ENDPOINT"),
        search_index=os.environ.get("AZURE_SEARCH_INDEX"),
        semantic_configuration=os.environ.get("AZURE_SEARCH_SEMANTIC_CONFIGURATION")
        or "default",
        identifier_field=os.environ.get("AZURE_SEARCH_IDENTIFIER_FIELD") or "chunk_id",
        content_field=os.environ.get("AZURE_SEARCH_CONTENT_FIELD") or "chunk",
        embedding_field=os.environ.get("AZURE_SEARCH_EMBEDDING_FIELD") or "text_vector",
        title_field=os.environ.get("AZURE_SEARCH_TITLE_FIELD") or "title",
    )

    rtmt.attach_to_app(app, "/realtime")
    public_tool = attach_demo_lab(app)
    if public_tool:
        agent.tools["search_public_context"] = public_tool
        agent.system_message += PUBLIC_CONTEXT_RULE
    voice_live = VoiceLiveConfig.from_env()
    attach_voice_live(app, voice_live, agent)
    if chat_handler and public_tool:
        chat_handler.add_external_tool(public_tool)

    # Add telemetry endpoint
    async def telemetry_handler(request):
        try:
            data = get_telemetry_data()
            return web.json_response(data)
        except Exception as e:
            return web.json_response(
                {"error": f"Telemetry error: {str(e)}"}, status=503
            )

    # Add telemetry diagnostics endpoint
    async def telemetry_diagnostics_handler(request):
        try:
            from telemetry import verify_telemetry_setup

            diagnostics = verify_telemetry_setup()
            return web.json_response(diagnostics)
        except Exception as e:
            return web.json_response(
                {"error": f"Diagnostics error: {str(e)}", "working": False}, status=500
            )

    # Add telemetry test endpoint to force trace creation
    async def telemetry_test_handler(request):
        try:
            import time

            from telemetry import get_tracer, trace_model_call, trace_tool_call

            # Create test traces
            logger.info("Creating test traces for debugging...")

            # Test tool call
            trace_tool_call(
                "test_tool",
                {"test_param": "test_value", "timestamp": time.time()},
                duration=0.123,
                response={
                    "status": "success",
                    "message": "Test trace from deployed app",
                },
                response_size=100,
            )

            # Test model call
            trace_model_call(
                "gpt-4o",
                "test_completion",
                tokens_used=50,
                latency=0.456,
                cost=0.001,
                prompt="Test prompt from deployed app",
                response="Test response from deployed app",
            )

            # Test manual span creation
            tracer = get_tracer()
            with tracer.start_as_current_span("manual_test_span") as span:
                span.set_attributes(
                    {
                        "test.type": "manual_verification",
                        "test.environment": "azure_container_app",
                        "test.timestamp": time.time(),
                        "app.deployment": "azure",
                    }
                )
                logger.info("Manual test span created")

            return web.json_response(
                {
                    "success": True,
                    "message": "Test traces created successfully",
                    "traces_sent": 3,
                    "timestamp": time.time(),
                }
            )
        except Exception as e:
            logger.exception("Error creating test traces")
            return web.json_response(
                {"success": False, "error": str(e), "timestamp": time.time()},
                status=500,
            )

    app.router.add_get("/api/telemetry", telemetry_handler)
    app.router.add_get("/api/telemetry/diagnostics", telemetry_diagnostics_handler)
    app.router.add_post("/api/telemetry/test", telemetry_test_handler)

    # Avatar/Speech token endpoints
    async def avatar_token_handler(request):
        try:
            try:
                headers = await speech_headers()
            except SpeechAuthError as e:
                logger.error("Avatar token: %s", e)
                return web.json_response({"error": str(e)}, status=500)
            region = speech_region()

            url = f"https://{region}.tts.speech.microsoft.com/cognitiveservices/avatar/relay/token/v1"
            logger.info(f"Requesting avatar relay token: url={url}")
            async with aiohttp.ClientSession() as session:
                async with session.get(url, headers=headers) as resp:
                    body = await resp.text()
                    logger.info(
                        f"Avatar token resp status={resp.status} body={body[:200]}"
                    )
                    try:
                        data = await resp.json()
                    except Exception:
                        data = {"raw": body}
                    return web.json_response(data, status=resp.status)
        except Exception as e:
            logger.exception("Avatar token error")
            return web.json_response({"error": str(e)}, status=500)

    async def speech_token_handler(request):
        try:
            region = speech_region()
            endpoint = os.environ.get("SPEECH_ENDPOINT") or os.environ.get(
                "AZURE_SPEECH_ENDPOINT"
            )
            if not region:
                return web.json_response({"error": "Missing SPEECH_REGION"}, status=500)
            if not speech_key():
                # Keyless: the Speech SDK accepts the Entra token directly (valid ~1 h).
                try:
                    token = await entra_speech_token()
                except SpeechAuthError as e:
                    return web.json_response({"error": str(e)}, status=500)
                return web.json_response(
                    {"token": token, "region": region, "endpoint": endpoint or None}
                )

            headers = {"Ocp-Apim-Subscription-Key": speech_key()}
            async with aiohttp.ClientSession() as session:
                # Try endpoint host if provided
                if endpoint:
                    host = (
                        endpoint.replace("https://", "")
                        .replace("http://", "")
                        .rstrip("/")
                    )
                    url = f"https://{host}/sts/v1.0/issueToken"
                    async with session.post(url, headers=headers) as resp:
                        token = await resp.text()
                        if resp.status == 200:
                            return web.json_response(
                                {
                                    "token": token,
                                    "region": region,
                                    "endpoint": endpoint or None,
                                },
                                status=resp.status,
                            )
                        logger.warning(
                            f"Speech token via endpoint failed: {resp.status} {token}"
                        )
                # Fallback to region STS
                url = (
                    f"https://{region}.api.cognitive.microsoft.com/sts/v1.0/issueToken"
                )
                async with session.post(url, headers=headers) as resp:
                    token = await resp.text()
                    if resp.status != 200:
                        logger.error(
                            f"Speech token via region failed: {resp.status} {token}"
                        )
                        return web.json_response(
                            {"error": token, "status": resp.status}, status=resp.status
                        )
                    return web.json_response(
                        {
                            "token": token,
                            "region": region,
                            "endpoint": endpoint or None,
                        },
                        status=resp.status,
                    )
        except Exception as e:
            logger.exception("Speech token error")
            return web.json_response({"error": str(e)}, status=500)

    app.router.add_get("/api/avatar/token", avatar_token_handler)
    app.router.add_get("/api/speech/token", speech_token_handler)

    # Standalone TTS synthesis endpoint (Dragon HD and MAI voices).
    # One keep-alive client: a new TLS connection to the Speech region costs ~350 ms per
    # sentence. aiohttp drops idle connections after 15 s by default, which is shorter
    # than a voice turn; Speech kept idle connections for 110 s but not 120 s when measured.
    speech_http = aiohttp.ClientSession(
        connector=aiohttp.TCPConnector(keepalive_timeout=60)
    )

    async def close_speech_http(_app):
        await speech_http.close()

    app.on_cleanup.append(close_speech_http)
    speech_output_formats = {
        "mp3": ("audio-16khz-128kbitrate-mono-mp3", "audio/mpeg"),
        "wav": ("riff-16khz-16bit-mono-pcm", "audio/wav"),
        "ogg": ("ogg-16khz-16bit-mono-opus", "audio/ogg"),
        # Raw PCM at the browser player's rate: it can play each chunk as it arrives.
        "pcm": ("raw-24khz-16bit-mono-pcm", "audio/pcm"),
    }

    async def speech_synthesize_handler(request):
        """Synthesize text with Azure Speech and stream the audio while it is produced."""
        try:
            try:
                auth_headers = await speech_headers()
            except SpeechAuthError as e:
                return web.json_response({"error": str(e)}, status=500)
            region = speech_region()

            data = await request.json()
            text = data.get("text", "").strip()
            voice = data.get("voice", "fr-FR-Vivienne:DragonHDLatestNeural")
            output_format = data.get("format", "mp3")

            if not text:
                return web.json_response({"error": "Text cannot be empty"}, status=400)

            url = f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1"
            audio_format, content_type = speech_output_formats.get(
                output_format, speech_output_formats["mp3"]
            )

            ssml = _runtime_ssml(text, voice, request.app)

            headers = {
                **auth_headers,
                "Content-Type": "application/ssml+xml",
                "X-Microsoft-OutputFormat": audio_format,
                "User-Agent": "VoiceRAG-Demo",
            }

            async with speech_http.post(url, data=ssml, headers=headers) as resp:
                if resp.status != 200:
                    error_text = await resp.text()
                    logger.error(f"TTS synthesis failed: {resp.status} {error_text}")
                    return web.json_response(
                        {"error": f"Synthesis failed: {resp.status}"},
                        status=resp.status,
                    )
                # The first audio arrives in ~200 ms, a whole sentence takes up to ~1.5 s.
                stream = web.StreamResponse(headers={"Content-Type": content_type})
                await stream.prepare(request)
                try:
                    async for chunk in resp.content.iter_any():
                        await stream.write(chunk)
                    await stream.write_eof()
                except ConnectionResetError:
                    pass  # The browser stopped listening (the user interrupted).
                except aiohttp.ClientError as e:
                    logger.warning(f"TTS stream interrupted: {e}")
                return stream

        except Exception as e:
            logger.exception("Speech synthesis error")
            return web.json_response({"error": str(e)}, status=500)

    app.router.add_post("/api/speech/synthesize", speech_synthesize_handler)

    # ─────────────── MAI-Transcribe / Speech Fast Transcription ───────────────
    # Standalone STT endpoint: POST audio (multipart/form-data, field "audio")
    # plus optional form fields `model`, `locales`, `transcribeStyle`. Forwards
    # to Azure Speech `/speechtotext/transcriptions:transcribe` with
    # `enhancedMode.model` so callers can use MAI-Transcribe-1.5 / 1 or Whisper.
    # Source: https://learn.microsoft.com/azure/ai-services/speech-service/mai-transcribe
    async def speech_transcribe_handler(request):
        try:
            try:
                auth_headers = await speech_headers()
            except SpeechAuthError as e:
                return web.json_response({"error": str(e)}, status=500)
            region = speech_region()

            # Resource-specific endpoint (e.g. https://my-foundry-speech.cognitiveservices.azure.com)
            # falls back to the regional cognitiveservices endpoint.
            transcribe_endpoint = (
                os.environ.get("AZURE_SPEECH_TRANSCRIBE_ENDPOINT")
                or f"https://{region}.api.cognitive.microsoft.com"
            ).rstrip("/")
            api_version = os.environ.get(
                "AZURE_SPEECH_TRANSCRIBE_API_VERSION", "2025-10-15"
            )

            reader = await request.multipart()
            audio_bytes: bytes | None = None
            audio_filename = "audio.wav"
            audio_content_type = "audio/wav"
            model = runtime_config.get("speech_transcribe_model", "mai-transcribe-1.5")
            locales: list[str] = []
            transcribe_style: str | None = None
            phrase_list: list[str] = []

            async for part in reader:
                if part.name == "audio":
                    audio_bytes = await part.read(decode=False)
                    audio_filename = part.filename or audio_filename
                    if part.headers.get("Content-Type"):
                        audio_content_type = part.headers["Content-Type"]
                elif part.name == "model":
                    model = (await part.text()).strip() or model
                elif part.name == "locales":
                    raw = (await part.text()).strip()
                    locales = [s.strip() for s in raw.split(",") if s.strip()]
                elif part.name == "transcribeStyle":
                    transcribe_style = (await part.text()).strip() or None
                elif part.name == "phraseList":
                    raw = (await part.text()).strip()
                    phrase_list = [s.strip() for s in raw.split(",") if s.strip()]

            if not audio_bytes:
                return web.json_response(
                    {"error": "Missing 'audio' multipart field"}, status=400
                )

            if model not in SPEECH_TRANSCRIBE_MODELS:
                return web.json_response(
                    {
                        "error": f"Invalid model. Allowed: {', '.join(SPEECH_TRANSCRIBE_MODELS)}"
                    },
                    status=400,
                )

            # Whisper-1 takes a different definition shape (no enhancedMode).
            if model == "whisper-1":
                definition: dict = {}
            else:
                enhanced: dict = {"enabled": True, "model": model}
                if model == "mai-transcribe-1.5" and transcribe_style in (
                    "verbatim",
                    "readability",
                ):
                    enhanced["transcribeStyle"] = transcribe_style
                definition = {"enhancedMode": enhanced}
                if model == "mai-transcribe-1.5" and phrase_list:
                    definition["phraseList"] = {"phrases": phrase_list}
            if locales:
                definition["locales"] = locales

            url = f"{transcribe_endpoint}/speechtotext/transcriptions:transcribe?api-version={api_version}"
            form = aiohttp.FormData()
            form.add_field(
                "audio",
                audio_bytes,
                filename=audio_filename,
                content_type=audio_content_type,
            )
            form.add_field(
                "definition", json.dumps(definition), content_type="application/json"
            )

            headers = {
                **auth_headers,
                "User-Agent": "VoiceRAG-Demo",
            }

            async with aiohttp.ClientSession() as session:
                async with session.post(url, data=form, headers=headers) as resp:
                    body = await resp.read()
                    if resp.status != 200:
                        logger.error(
                            f"MAI-Transcribe failed: {resp.status} {body[:500]}"
                        )
                        return web.json_response(
                            {
                                "error": f"Transcription failed: {resp.status}",
                                "details": body.decode("utf-8", errors="ignore")[:1000],
                            },
                            status=resp.status,
                        )
                    return web.Response(body=body, content_type="application/json")

        except Exception as e:
            logger.exception("Speech transcribe error")
            return web.json_response({"error": str(e)}, status=500)

    app.router.add_post("/api/speech/transcribe", speech_transcribe_handler)

    # Add GPT-4o Audio chat endpoint
    if chat_handler:
        chat_handler.proactive_selling_prompt = DEFAULT_PROACTIVE_SELLING_PROMPT
        app.router.add_post("/api/chat", chat_handler.handle_chat)
        app.router.add_post("/api/chat/stream", chat_handler.handle_chat_stream)

    # Add conversation logging endpoints
    if conversation_logger:

        async def list_conversations_handler(request):
            try:
                sessions = conversation_logger.list_sessions()
                return web.json_response({"sessions": sessions})
            except Exception as e:
                return web.json_response({"error": str(e)}, status=500)

        async def get_conversation_handler(request):
            try:
                session_id = request.match_info["session_id"]
                history = conversation_logger.get_session_history(session_id)
                if history:
                    return web.json_response(history)
                else:
                    return web.json_response({"error": "Session not found"}, status=404)
            except Exception as e:
                return web.json_response({"error": str(e)}, status=500)

        app.router.add_get("/api/conversations", list_conversations_handler)
        app.router.add_get("/api/conversations/{session_id}", get_conversation_handler)

    # Add user transcript logging handler
    async def user_transcript_handler(request):
        """Handle user speech-to-text transcript logging"""
        try:
            data = await request.json()

            # Log the user transcript
            log_entry = {
                "timestamp": data.get("timestamp", time.time()),
                "type": data.get("type", "user_question"),
                "transcript": data.get("transcript", ""),
                "session_id": data.get("session_id", "default"),
                "source": "speech_to_text",
            }

            # Log to conversation logger if available
            if conversation_logger:
                try:
                    conversation_logger.log_conversation(
                        session_id=log_entry["session_id"],
                        role="user",
                        content=log_entry["transcript"],
                        metadata={
                            "source": "speech_to_text",
                            "timestamp": log_entry["timestamp"],
                        },
                    )
                except Exception as e:
                    logger.warning(f"Failed to log to conversation logger: {e}")

            # Log to standard logger as well
            logger.info(
                f"🎤 User transcript: [{log_entry['session_id']}] {log_entry['transcript']}"
            )

            return web.json_response({"status": "success", "logged": True})

        except Exception as e:
            logger.error(f"User transcript handler error: {e}")
            return web.json_response(
                {"error": f"Failed to log transcript: {str(e)}"}, status=500
            )

    # Add voice settings handler
    async def voice_settings_handler(request):
        """Handle voice preference updates for both Realtime and GPT-Audio"""
        try:
            data = await request.json()
            new_voice = data.get("voice", "alloy")
            mode = data.get("mode", "both")  # "text", "realtime", or "both"

            # Validate voice choice - all 10 GPT-Audio voices
            valid_voices = [
                "alloy",
                "ash",
                "ballad",
                "cedar",
                "coral",
                "echo",
                "marin",
                "sage",
                "shimmer",
                "verse",
            ]
            if new_voice not in valid_voices:
                return web.json_response(
                    {
                        "error": f"Invalid voice. Must be one of: {', '.join(valid_voices)}"
                    },
                    status=400,
                )

            updated_services = {}

            # Update RTMiddleTier voice choice (for Realtime API)
            if mode in ["realtime", "both"] and hasattr(rtmt, "voice_choice"):
                rtmt.voice_choice = new_voice
                logger.info(f"🎵 Realtime API voice updated to: {new_voice}")
                updated_services["realtime_api"] = True

            # Update chat handler voice preference (for GPT-Audio)
            if (
                mode in ["text", "both"]
                and chat_handler
                and hasattr(chat_handler, "voice_choice")
            ):
                chat_handler.voice_choice = new_voice
                logger.info(f"🎵 GPT-Audio voice updated to: {new_voice}")
                updated_services["gpt_audio"] = True

            return web.json_response(
                {
                    "success": True,
                    "voice": new_voice,
                    "mode": mode,
                    "message": f"Voice updated to {new_voice} for {mode} mode(s)",
                    "updated": updated_services,
                }
            )

        except Exception as e:
            logger.error(f"Voice settings error: {e}")
            return web.json_response(
                {"error": f"Voice update failed: {str(e)}"}, status=500
            )

    # Register routes
    app.router.add_post("/api/user-transcript", user_transcript_handler)
    app.router.add_post("/api/voice-settings", voice_settings_handler)

    async def conversations_list_handler(request):
        try:
            if conversation_logger:
                sessions = conversation_logger.list_sessions()
                return web.json_response({"sessions": sessions})
            else:
                return web.json_response(
                    {"error": "Conversation logger not available"}, status=503
                )
        except Exception as e:
            return web.json_response(
                {"error": f"Conversation list error: {str(e)}"}, status=500
            )

    async def conversation_detail_handler(request):
        try:
            session_id = request.match_info.get("session_id")
            if conversation_logger and session_id:
                history = conversation_logger.get_session_history(session_id)
                if history:
                    return web.json_response(history)
                else:
                    return web.json_response({"error": "Session not found"}, status=404)
            else:
                return web.json_response({"error": "Invalid request"}, status=400)
        except Exception as e:
            return web.json_response(
                {"error": f"Conversation detail error: {str(e)}"}, status=500
            )

    # --- Multi-region support (Realtime API only) ---
    rt_regions: dict[str, dict] = {}
    rt_regions_env = os.environ.get("AZURE_OPENAI_REALTIME_REGIONS", "")
    if rt_regions_env:
        for entry in rt_regions_env.split(","):
            sep = ";" if ";" in entry else "|"
            parts = entry.strip().split(sep)
            if len(parts) >= 3:
                rt_regions[parts[0]] = {"endpoint": parts[1], "deployment": parts[2]}
    if not rt_regions:
        rt_regions[os.environ.get("AZURE_OPENAI_REGION", "default")] = {
            "endpoint": os.environ["AZURE_OPENAI_ENDPOINT"],
            "deployment": os.environ["AZURE_OPENAI_REALTIME_DEPLOYMENT"],
        }
    active_rt_region = list(rt_regions.keys())[0]
    rtmt._app_rt_regions = list(rt_regions.keys())
    rtmt._app_active_region = active_rt_region
    logger.info(
        f"Realtime regions: {list(rt_regions.keys())}, active: {active_rt_region}"
    )

    async def rt_regions_handler(request):
        regions_out = []
        for name, cfg in rt_regions.items():
            regions_out.append(
                {
                    "id": name,
                    "endpoint": cfg["endpoint"],
                    "deployment": cfg["deployment"],
                    "active": name == active_rt_region,
                    "last_latency_ms": rtmt.last_connect_latency_ms
                    if name == active_rt_region
                    else None,
                }
            )
        return web.json_response({"regions": regions_out, "active": active_rt_region})

    async def rt_region_switch_handler(request):
        nonlocal active_rt_region
        data = await request.json()
        region = data.get("region", "")
        if region not in rt_regions:
            return web.json_response({"error": f"Unknown region: {region}"}, status=400)
        cfg = rt_regions[region]
        rtmt.endpoint = cfg["endpoint"]
        rtmt.deployment = cfg["deployment"]
        active_rt_region = region
        rtmt._app_active_region = region
        logger.info(f"Realtime switched to {region}: {cfg['endpoint']}")
        return web.json_response({"success": True, "region": region})

    app.router.add_get("/api/realtime-regions", rt_regions_handler)
    app.router.add_post("/api/realtime-region", rt_region_switch_handler)

    app.router.add_get("/api/conversations", conversations_list_handler)
    app.router.add_get("/api/conversations/{session_id}", conversation_detail_handler)

    # ─────────────── Pro mode: runtime configuration ───────────────
    # In-process mutable config exposed via /api/runtime-config (GET/POST).
    # Consumed by rtmt.py (model swap, transcription_lang), voice_live.py (model,
    # transcription) and tools/agentic_search.py. `*_options` keys are read-only.
    realtime_models = list(
        dict.fromkeys(
            name.strip()
            for name in [
                rtmt.deployment,
                *os.environ.get("AZURE_OPENAI_REALTIME_DEPLOYMENTS", "").split(","),
            ]
            if name.strip()
        )
    )
    runtime_config = {
        "proactive_selling_prompt": DEFAULT_PROACTIVE_SELLING_PROMPT,
        "proactive_selling_prompt_default": DEFAULT_PROACTIVE_SELLING_PROMPT,
        "agentic_search": os.environ.get("AZURE_SEARCH_USE_AGENTIC", "false").lower()
        == "true",
        "model": rtmt.deployment,
        "model_options": realtime_models,
        "voice_live_model": voice_live.model,
        "voice_live_model_options": list(
            dict.fromkeys([voice_live.model, *VOICE_LIVE_MODELS])
        ),
        "voice_live_api_version": voice_live.api_version,
        "voice_live_api_version_options": list(
            dict.fromkeys([voice_live.api_version, *VOICE_LIVE_API_VERSIONS])
        ),
        "transcription_lang": os.environ.get(
            "AZURE_OPENAI_REALTIME_TRANSCRIPTION_LANGUAGE", "fr"
        ),
        "transcription_model": os.environ.get(
            "AZURE_REALTIME_TRANSCRIPTION_MODEL", "whisper-1"
        ),
        "transcription_model_options": list(REALTIME_TRANSCRIPTION_MODELS),
        # MAI-Transcribe + Whisper, used by /api/speech/transcribe (NOT realtime).
        "speech_transcribe_model": os.environ.get(
            "AZURE_SPEECH_TRANSCRIBE_MODEL", "mai-transcribe-1.5"
        ),
        "speech_transcribe_model_options": list(SPEECH_TRANSCRIBE_MODELS),
        "voice_live_transcription_model": DEFAULT_VOICE_LIVE_TRANSCRIPTION_MODEL,
        "voice_live_transcription_model_options": list(VOICE_LIVE_TRANSCRIPTION_LIMITS),
        "voice_live_phrase_list": list(PHRASE_LIST),
        "hd_style": "neutral",
        "hd_style_degree": 1.0,
        "hd_rate": "0%",
        "hd_pitch": "0%",
        "use_vector_query": agent.use_vector_query,
    }
    app["runtime_config"] = runtime_config
    if chat_handler:
        chat_handler._search_config["use_vector_query"] = agent.use_vector_query

    async def runtime_config_handler(request):
        try:
            if request.method == "GET":
                return web.json_response(runtime_config)

            data = await request.json()
            if "proactive_selling_prompt" in data:
                prompt = data["proactive_selling_prompt"]
                if not isinstance(prompt, str):
                    return web.json_response(
                        {"error": "proactive_selling_prompt must be a string."},
                        status=400,
                    )
                if not prompt.strip():
                    return web.json_response(
                        {"error": "proactive_selling_prompt must not be empty."},
                        status=400,
                    )
                if len(prompt) > MAX_PROACTIVE_SELLING_PROMPT_LENGTH:
                    return web.json_response(
                        {
                            "error": (
                                "proactive_selling_prompt must be at most "
                                f"{MAX_PROACTIVE_SELLING_PROMPT_LENGTH} characters."
                            )
                        },
                        status=400,
                    )
            if (
                "voice_live_transcription_model" in data
                or "voice_live_phrase_list" in data
            ):
                try:
                    phrases = validate_voice_live_transcription(
                        data.get(
                            "voice_live_transcription_model",
                            runtime_config["voice_live_transcription_model"],
                        ),
                        data.get(
                            "voice_live_phrase_list",
                            runtime_config["voice_live_phrase_list"],
                        ),
                    )
                except ValueError as e:
                    return web.json_response({"error": str(e)}, status=400)
                if "voice_live_phrase_list" in data:
                    data["voice_live_phrase_list"] = phrases
            allowed = {
                key
                for key in runtime_config
                if not key.endswith(("_options", "_default"))
            }
            updated = {k: v for k, v in data.items() if k in allowed}
            for key in ("model", "voice_live_model", "voice_live_api_version"):
                if (
                    key in updated
                    and updated[key] not in runtime_config[f"{key}_options"]
                ):
                    return web.json_response(
                        {
                            "error": f"Invalid {key}. Allowed: "
                            + ", ".join(runtime_config[f"{key}_options"])
                        },
                        status=400,
                    )
            if (
                "transcription_model" in updated
                and updated["transcription_model"] not in REALTIME_TRANSCRIPTION_MODELS
            ):
                return web.json_response(
                    {
                        "error": (
                            "Invalid transcription_model for the Realtime API. "
                            f"Allowed: {', '.join(REALTIME_TRANSCRIPTION_MODELS)}. "
                            "MAI-Transcribe runs through /api/speech/transcribe instead."
                        )
                    },
                    status=400,
                )
            if (
                "speech_transcribe_model" in updated
                and updated["speech_transcribe_model"] not in SPEECH_TRANSCRIBE_MODELS
            ):
                return web.json_response(
                    {
                        "error": f"Invalid speech_transcribe_model. Allowed: {', '.join(SPEECH_TRANSCRIBE_MODELS)}"
                    },
                    status=400,
                )
            if "use_vector_query" in updated and not isinstance(
                updated["use_vector_query"], bool
            ):
                return web.json_response(
                    {"error": "use_vector_query must be a boolean"}, status=400
                )
            runtime_config.update(updated)
            if "use_vector_query" in updated:
                agent.use_vector_query = updated["use_vector_query"]
                if chat_handler:
                    chat_handler._search_config["use_vector_query"] = updated[
                        "use_vector_query"
                    ]

            # Hot-apply to rtmt: new /realtime connections copy this deployment.
            if "model" in updated:
                rtmt.deployment = updated["model"]
                logger.info(f"🔄 Realtime model → {updated['model']}")

            if "transcription_lang" in updated:
                try:
                    rtmt.transcription_language = updated["transcription_lang"]
                except Exception:
                    pass

            if "transcription_model" in updated:
                model = updated["transcription_model"]
                try:
                    rtmt.transcription_model = model
                    logger.info(f"🎙️ Realtime transcription model switched to {model}")
                except Exception as e:
                    logger.warning(f"Could not swap rtmt.transcription_model live: {e}")

            if "speech_transcribe_model" in updated:
                logger.info(
                    f"📝 Speech transcribe model switched to {updated['speech_transcribe_model']}"
                )

            if "agentic_search" in updated:
                # Read by tools/agentic_search.is_agentic_enabled() via env override.
                os.environ["AZURE_SEARCH_USE_AGENTIC"] = (
                    "true" if updated["agentic_search"] else "false"
                )

            if "proactive_selling_prompt" in updated:
                agent.proactive_selling_prompt = updated["proactive_selling_prompt"]
                if chat_handler:
                    chat_handler.proactive_selling_prompt = updated[
                        "proactive_selling_prompt"
                    ]

            logger.info("Runtime config updated: %s", list(updated))
            return web.json_response(
                {"success": True, "config": runtime_config, "updated": updated}
            )
        except Exception as e:
            logger.error(f"Runtime config error: {e}")
            return web.json_response({"error": str(e)}, status=500)

    app.router.add_get("/api/runtime-config", runtime_config_handler)
    app.router.add_post("/api/runtime-config", runtime_config_handler)

    current_directory = Path(__file__).parent
    app.add_routes(
        [
            web.get(
                "/", lambda _: web.FileResponse(current_directory / "static/index.html")
            )
        ]
    )
    app.router.add_static("/", path=current_directory / "static", name="static")
    return app


if __name__ == "__main__":
    host = HOST
    port = 8000
    app = create_app()
    web.run_app(app, host=host, port=port)
