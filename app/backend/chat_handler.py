"""
Chat handler for GPT-4o Audio API - Text-based conversations with RAG tools
Separate from the Realtime API WebSocket handler for voice conversations
"""

import asyncio
import base64
import contextlib
import io
import json
import logging
import os
import re
import time
import wave
from contextvars import ContextVar
from types import SimpleNamespace
from typing import Any

from aiohttp import web
from azure.identity import DefaultAzureCredential, get_bearer_token_provider
from openai import AsyncAzureOpenAI, AsyncOpenAI

from agent_profile import LANGUAGE_RULE, current_date_rule, wants_proactive_persona
from ragtools import TOOL_SELECTION_RULE, attach_rag_tools_to_client
from telemetry import StageTiming, record_stage, telemetry, trace_stage
from tools.demo_lab import PUBLIC_CONTEXT_RULE

# Stage events of the current /api/chat turn, returned to the browser latency toast.
_turn_traces: ContextVar[list[dict[str, Any]] | None] = ContextVar(
    "chat_turn_traces", default=None
)


def _record(timing: StageTiming | None) -> None:
    traces = _turn_traces.get()
    if timing is not None and traces is not None:
        traces.append(timing.event())


# Ensure .env is loaded before module-level ChatHandler instantiation
if not os.environ.get("RUNNING_IN_PRODUCTION"):
    from pathlib import Path

    from dotenv import load_dotenv

    _env_path = Path(__file__).resolve().parent.parent.parent / ".env"
    if _env_path.exists():
        load_dotenv(_env_path, override=True)

logger = logging.getLogger("chat_handler")

# The text UI does not display report_grounding citations, and each extra tool
# round costs a full GPT-Audio call (about 1.5 s), so text chat answers right after search.
TEXT_TOOL_SELECTION_RULE = TOOL_SELECTION_RULE.replace(", then 'report_grounding'", "")

MAX_TOOL_ROUNDS = 5
_MODEL_TOKEN = re.compile(r"<\|[^|]*\|>")
PCM_SAMPLE_RATE = 24000

CONTENT_FILTER_ERROR = {
    "error": "content_safety_violation",
    "error_type": "content_filter",
    "message": "Votre demande a été filtrée par la politique de sécurité du contenu d'Azure OpenAI. Veuillez modifier votre question et réessayer.",
    "details": {
        "reason": "La question contient du contenu qui viole les politiques de sécurité",
        "action": "Veuillez reformuler votre question de manière appropriée",
        "documentation": "https://go.microsoft.com/fwlink/?linkid=2198766",
    },
}


def _is_content_filter(error: Exception) -> bool:
    text = str(error)
    return "content_filter" in text or "ResponsibleAIPolicyViolation" in text


def _wav_base64(pcm: bytes) -> str:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(PCM_SAMPLE_RATE)
        wav.writeframes(pcm)
    return base64.b64encode(buffer.getvalue()).decode()


class ChatHandler:
    """Handles text-based chat using GPT-Audio API"""

    def __init__(self):
        # GPT-Audio specific configuration - separate from Realtime API
        self.endpoint = os.environ.get("AZURE_OPENAI_AUDIO_ENDPOINT") or os.environ.get(
            "AZURE_OPENAI_ENDPOINT"
        )
        self.audio_deployment = os.environ.get(
            "AZURE_OPENAI_AUDIO_DEPLOYMENT", "gpt-audio"
        )
        self.embedding_deployment = os.environ.get(
            "AZURE_OPENAI_EMBEDDING_DEPLOYMENT", "text-embedding-3-large"
        )
        self.voice_choice = os.environ.get(
            "AZURE_OPENAI_AUDIO_VOICE_CHOICE"
        ) or os.environ.get("AZURE_OPENAI_REALTIME_VOICE_CHOICE", "alloy")

        # Determine if we can use v1 API (no api-version needed)
        # v1 works on *.openai.azure.com and *.services.ai.azure.com
        use_v1 = self.endpoint and (
            "openai.azure.com" in self.endpoint
            or "services.ai.azure.com" in self.endpoint
        )

        # Initialize Azure OpenAI client
        audio_api_key = os.environ.get("AZURE_OPENAI_AUDIO_API_KEY")
        if use_v1 and (audio_api_key or "AZURE_OPENAI_API_KEY" in os.environ):
            # V1 API — no api-version, use OpenAI client with base_url (API key auth only)
            base_url = self.endpoint.rstrip("/") + "/openai/v1/"
            key = audio_api_key or os.environ["AZURE_OPENAI_API_KEY"]
            self.client = AsyncOpenAI(base_url=base_url, api_key=key)
            logger.info(f"Using v1 API — base_url: {base_url}")
        else:
            # AsyncAzureOpenAI for managed identity (callable token not supported by AsyncOpenAI)
            api_version = os.environ.get(
                "AZURE_OPENAI_AUDIO_API_VERSION", "2025-04-01-preview"
            )
            if audio_api_key:
                self.client = AsyncAzureOpenAI(
                    azure_endpoint=self.endpoint,
                    api_key=audio_api_key,
                    api_version=api_version,
                )
            elif "AZURE_OPENAI_API_KEY" in os.environ:
                self.client = AsyncAzureOpenAI(
                    azure_endpoint=self.endpoint,
                    api_key=os.environ["AZURE_OPENAI_API_KEY"],
                    api_version=api_version,
                )
            else:
                token_provider = get_bearer_token_provider(
                    DefaultAzureCredential(),
                    "https://cognitiveservices.azure.com/.default",
                )
                self.client = AsyncAzureOpenAI(
                    azure_endpoint=self.endpoint,
                    azure_ad_token_provider=token_provider,
                    api_version=api_version,
                )
            logger.info(f"Using Azure OpenAI API — version: {api_version}")

        # Attach RAG tools to the client
        self.tools = []
        self._external_tools = {}
        # The browser sends the persona with each request (see _build_messages).
        self.proactive_selling_prompt = ""
        attach_rag_tools_to_client(self)

        logger.info(
            f"Chat handler initialized with deployment: {self.audio_deployment}"
        )
        logger.info(
            f"Available tools: {[tool.get('function', {}).get('name') for tool in self.tools]}"
        )

    def add_tool(self, tool_definition: dict[str, Any]):
        """Add a tool definition for the chat API"""
        if tool_definition.get("function", {}).get("name") == "report_grounding":
            return
        self.tools.append(tool_definition)
        logger.info(f"Added tool: {tool_definition.get('function', {}).get('name')}")

    def add_external_tool(self, tool) -> None:
        """Share a voice (rtmt) tool with text chat, converting its schema."""
        schema = {k: v for k, v in tool.schema.items() if k != "type"}
        if schema["name"] not in self._external_tools:
            self.add_tool({"type": "function", "function": schema})
        self._external_tools[schema["name"]] = tool

    async def handle_chat(self, request: web.Request) -> web.Response:
        """Handle POST /api/chat: one `chat.turn` span; its stages go to the latency toast."""
        traces: list[dict[str, Any]] = []
        token = _turn_traces.set(traces)
        try:
            with trace_stage("chat.turn") as turn:
                result = await self._handle_chat(request)
                if isinstance(result, web.Response) and result.status >= 500:
                    turn.status = "error"
        finally:
            _turn_traces.reset(token)
        if not isinstance(result, dict):
            return result
        result["traces"] = [*traces, turn.event()]
        return web.json_response(result)

    async def _complete(self, **params):
        """GPT-Audio call timed as a `chat.model` stage."""
        timing = None
        try:
            with trace_stage("chat.model", model=params.get("model", "")) as timing:
                return await self.client.chat.completions.create(**params)
        finally:
            _record(timing)

    def _build_messages(
        self,
        history: list[dict[str, Any]],
        user_message: str,
        generate_audio: bool,
        proactive_selling: bool = False,
    ) -> list[dict[str, Any]]:
        system_message = (
            self._get_audio_system_message()
            if generate_audio
            else self._get_system_message()
        )
        if proactive_selling and self.proactive_selling_prompt:
            system_message += self.proactive_selling_prompt
        if "search_public_context" in self._external_tools:
            system_message += PUBLIC_CONTEXT_RULE
        system_message += current_date_rule()
        messages = [{"role": "system", "content": system_message}]
        messages += [
            {"role": msg["role"], "content": msg.get("content", "")}
            for msg in history[-10:]
            if msg.get("role") in ("user", "assistant")
        ]
        messages.append({"role": "user", "content": user_message})
        return messages

    async def handle_chat_stream(self, request: web.Request) -> web.StreamResponse:
        """POST /api/chat/stream: SSE `text`/`audio` deltas, then one `done` event with the traces."""
        data = await request.json()
        user_message = (data.get("message") or "").strip()
        if not user_message:
            return web.json_response({"error": "Message cannot be empty"}, status=400)
        generate_audio = bool(data.get("generate_audio", False))
        voice = data.get("voice") or self.voice_choice

        response = web.StreamResponse(
            headers={
                "Content-Type": "text/event-stream",
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
            }
        )
        await response.prepare(request)

        async def send(event: dict[str, Any]) -> None:
            payload = json.dumps(event, ensure_ascii=False)
            await response.write(f"data: {payload}\n\n".encode())

        traces: list[dict[str, Any]] = []
        token = _turn_traces.set(traces)
        try:
            with trace_stage("chat.turn", streaming=True) as turn:
                try:
                    messages = self._build_messages(
                        data.get("history", []),
                        user_message,
                        generate_audio,
                        wants_proactive_persona(data.get("persona")),
                    )
                    done = await self._stream_turn(
                        messages, generate_audio, voice, send
                    )
                except (ConnectionResetError, asyncio.CancelledError):
                    raise
                except Exception as e:
                    logger.error(f"Chat stream error: {e}", exc_info=True)
                    turn.status = "error"
                    done = (
                        {"type": "error", **CONTENT_FILTER_ERROR}
                        if _is_content_filter(e)
                        else {"type": "error", "error": f"Chat processing failed: {e}"}
                    )
        finally:
            _turn_traces.reset(token)
        done["traces"] = [*traces, turn.event()]
        await send(done)
        await response.write_eof()
        return response

    async def _stream_turn(
        self, messages, generate_audio, voice, send
    ) -> dict[str, Any]:
        """Stream each GPT-Audio round; run the requested tools in parallel between rounds."""
        start = time.perf_counter()
        first_text_at: float | None = None
        text_parts: list[str] = []
        pending = ""
        pcm = bytearray()
        odd_byte = b""
        public_sources = None

        for tool_round in range(MAX_TOOL_ROUNDS + 1):
            params: dict[str, Any] = {
                "model": self.audio_deployment,
                "messages": messages,
                "temperature": 0.7,
                "max_tokens": 8000,
                "stream": True,
                # gpt-audio requires audio output; streaming only supports pcm16.
                "modalities": ["text", "audio"],
                "audio": {"voice": voice, "format": "pcm16"},
            }
            if self.tools and tool_round < MAX_TOOL_ROUNDS:
                params["tools"] = self.tools
                params["tool_choice"] = "auto"

            calls: dict[int, dict[str, str]] = {}
            round_text: list[str] = []
            timing = None
            try:
                with trace_stage(
                    "chat.model", model=self.audio_deployment, streaming=True
                ) as timing:
                    stream = await self.client.chat.completions.create(**params)
                    async for chunk in stream:
                        if not chunk.choices:
                            continue
                        delta = chunk.choices[0].delta
                        for call in delta.tool_calls or []:
                            slot = calls.setdefault(
                                call.index, {"id": "", "name": "", "arguments": ""}
                            )
                            slot["id"] = call.id or slot["id"]
                            if call.function:
                                slot["name"] += call.function.name or ""
                                slot["arguments"] += call.function.arguments or ""
                        audio = getattr(delta, "audio", None) or {}
                        text = (delta.content or "") + (audio.get("transcript") or "")
                        if text:
                            # Hold back a possibly split internal token such as <|audio_text|>.
                            pending += text
                            cut = pending.rfind("<|")
                            if cut == -1 or "|>" in pending[cut:]:
                                ready, pending = pending, ""
                            else:
                                ready, pending = pending[:cut], pending[cut:]
                            ready = _MODEL_TOKEN.sub("", ready)
                            if ready:
                                if first_text_at is None:
                                    first_text_at = time.perf_counter()
                                    _record(
                                        record_stage(
                                            "chat.first_text",
                                            (first_text_at - start) * 1000,
                                        )
                                    )
                                round_text.append(ready)
                                await send({"type": "text", "delta": ready})
                        if generate_audio and audio.get("data"):
                            data = odd_byte + base64.b64decode(audio["data"])
                            even = len(data) - len(data) % 2
                            odd_byte = data[even:]
                            if even:
                                pcm += data[:even]
                                await send(
                                    {
                                        "type": "audio",
                                        "data": base64.b64encode(data[:even]).decode(),
                                    }
                                )
            finally:
                _record(timing)
            text_parts += round_text

            if not calls:
                break
            tool_calls = [
                SimpleNamespace(
                    id=c["id"],
                    function=SimpleNamespace(name=c["name"], arguments=c["arguments"]),
                )
                for _, c in sorted(calls.items())
            ]
            logger.info(
                f"🔧 Stream tool round {tool_round + 1}: {[c.function.name for c in tool_calls]}"
            )
            results = await asyncio.gather(
                *(self._safe_tool_call(c) for c in tool_calls)
            )
            messages.append(
                {
                    "role": "assistant",
                    "content": "".join(round_text),
                    "tool_calls": [
                        {
                            "id": c.id,
                            "type": "function",
                            "function": {
                                "name": c.function.name,
                                "arguments": c.function.arguments,
                            },
                        }
                        for c in tool_calls
                    ],
                }
            )
            for call, result in zip(tool_calls, results, strict=True):
                messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": result["tool_call_id"],
                        "content": result["content"],
                    }
                )
                if call.function.name == "search_public_context":
                    with contextlib.suppress(json.JSONDecodeError):
                        candidate = json.loads(result["content"])
                        if isinstance(candidate, dict) and isinstance(
                            candidate.get("sources"), list
                        ):
                            public_sources = candidate
                            await send(
                                {"type": "public_sources", "data": public_sources}
                            )

        tail = _MODEL_TOKEN.sub("", pending)
        if tail:
            text_parts.append(tail)
            await send({"type": "text", "delta": tail})
        done: dict[str, Any] = {
            "type": "done",
            "message": "".join(text_parts).strip(),
            "model": self.audio_deployment,
        }
        if public_sources:
            done["public_sources"] = public_sources
        if generate_audio and pcm:
            done["audio"] = _wav_base64(bytes(pcm))
            done["audio_format"] = "wav"
        return done

    async def _safe_tool_call(self, tool_call) -> dict[str, Any]:
        try:
            return await self._execute_tool_call(tool_call)
        except Exception as e:
            logger.error(f"Tool call failed: {e}")
            return {
                "tool_call_id": tool_call.id,
                "content": f"Tool execution failed: {str(e)}",
            }

    async def _execute_tool_call(self, tool_call) -> dict[str, Any]:
        timing = None
        try:
            with trace_stage(f"chat.tool.{tool_call.function.name}") as timing:
                result = await self._run_tool(tool_call)
                if result["content"].startswith(
                    ("Tool execution failed", "Unknown tool")
                ):
                    timing.status = "error"
                return result
        finally:
            _record(timing)

    async def _handle_chat(self, request: web.Request) -> web.Response | dict[str, Any]:
        """Handle POST /api/chat endpoint"""
        try:
            data = await request.json()

            # Extract message and conversation history
            user_message = data.get("message", "")
            conversation_history = data.get("history", [])
            generate_audio = data.get("generate_audio", False)
            voice = data.get("voice") or self.voice_choice

            if not user_message.strip():
                return web.json_response(
                    {"error": "Message cannot be empty"}, status=400
                )

            messages = self._build_messages(
                conversation_history,
                user_message,
                generate_audio,
                wants_proactive_persona(data.get("persona")),
            )

            # Call GPT-Audio with tools - with audio generation if requested
            start_time = asyncio.get_event_loop().time()

            # Build the API call parameters
            api_params = {
                "model": self.audio_deployment,
                "messages": messages,
                "temperature": 0.7,
                "max_tokens": 8000,  # Increased for longer audio responses
                "stream": False,
            }

            # Add tools if available
            if self.tools:
                api_params["tools"] = self.tools
                api_params["tool_choice"] = "auto"

            # gpt-audio-* models REQUIRE at least one audio modality.
            # Always include audio output; when the caller doesn't need it
            # (e.g. HD voice mode) the audio is simply discarded.
            is_audio_model = "audio" in self.audio_deployment.lower()
            if generate_audio or is_audio_model:
                api_params["modalities"] = ["text", "audio"]
                api_params["audio"] = {"voice": voice, "format": "mp3"}
                if generate_audio:
                    logger.info(f"🎵 Generating audio with voice: {voice}")
                else:
                    logger.info(
                        "🔇 Audio modality required by model, but audio output will be discarded"
                    )

            response = await self._complete(**api_params)

            duration = asyncio.get_event_loop().time() - start_time

            # Process response
            assistant_message = response.choices[0].message

            # Pre-filter and regenerate audio if needed (for direct responses without tools)
            if (
                generate_audio
                and assistant_message.content
                and not assistant_message.tool_calls
            ):
                cleaned_content_for_audio = self._clean_response_for_audio(
                    assistant_message.content
                )

                # If content was significantly cleaned, regenerate audio with clean content
                if (
                    len(cleaned_content_for_audio)
                    < len(assistant_message.content) * 0.8
                ):
                    logger.info(
                        "🧹 Direct response content was significantly cleaned, regenerating audio"
                    )

                    # Create new messages with cleaned content for audio generation
                    clean_messages = messages[:-1] + [
                        {"role": "user", "content": user_message},
                        {"role": "assistant", "content": cleaned_content_for_audio},
                    ]

                    clean_audio_params = {
                        "model": self.audio_deployment,
                        "messages": clean_messages,
                        "temperature": 0.0,
                        "max_tokens": len(cleaned_content_for_audio.split()) + 100,
                        "stream": False,
                        "modalities": ["text", "audio"],
                        "audio": {"voice": voice, "format": "mp3"},
                    }

                    clean_audio_response = await self._complete(**clean_audio_params)

                    # Use original text content but clean audio
                    if (
                        hasattr(clean_audio_response.choices[0].message, "audio")
                        and clean_audio_response.choices[0].message.audio
                    ):
                        assistant_message.audio = clean_audio_response.choices[
                            0
                        ].message.audio

            # Handle tool calls — loop to support multi-round tool use
            # (e.g. model calls search first, then get_agencies in a second round)
            max_tool_rounds = 5
            tool_round = 0
            public_sources = None
            while assistant_message.tool_calls and tool_round < max_tool_rounds:
                tool_round += 1
                tool_names = [tc.function.name for tc in assistant_message.tool_calls]
                logger.info(
                    f"🔧 Tool round {tool_round}/{max_tool_rounds}: {tool_names}"
                )

                # Execute tool calls
                tool_results = await asyncio.gather(
                    *(self._safe_tool_call(tc) for tc in assistant_message.tool_calls)
                )
                for tool_call, result in zip(
                    assistant_message.tool_calls, tool_results, strict=True
                ):
                    if tool_call.function.name == "search_public_context":
                        with contextlib.suppress(json.JSONDecodeError):
                            candidate = json.loads(result["content"])
                            if isinstance(candidate, dict) and isinstance(
                                candidate.get("sources"), list
                            ):
                                public_sources = candidate

                # Add tool results to conversation
                # Serialize only the fields the API expects — exclude audio/refusal to avoid 500
                assistant_dict = {
                    "role": "assistant",
                    "content": assistant_message.content or "",
                    "tool_calls": [
                        {
                            "id": tc.id,
                            "type": "function",
                            "function": {
                                "name": tc.function.name,
                                "arguments": tc.function.arguments,
                            },
                        }
                        for tc in assistant_message.tool_calls
                    ],
                }
                messages.append(assistant_dict)
                for result in tool_results:
                    messages.append(
                        {
                            "role": "tool",
                            "tool_call_id": result["tool_call_id"],
                            "content": result["content"],
                        }
                    )

                # Get next response (may contain more tool calls or final answer)
                next_api_params = {
                    "model": self.audio_deployment,
                    "messages": messages,
                    "temperature": 0.7,
                    "max_tokens": 8000,
                    "stream": False,
                }

                # Include tools so model can call more if needed
                if self.tools:
                    next_api_params["tools"] = self.tools
                    next_api_params["tool_choice"] = "auto"

                # gpt-audio-* requires audio modality even when caller doesn't need it
                if generate_audio or is_audio_model:
                    next_api_params["modalities"] = ["text", "audio"]
                    next_api_params["audio"] = {"voice": voice, "format": "mp3"}
                    if generate_audio:
                        logger.info(
                            f"🎵 Generating response after tool round {tool_round} with voice: {voice}"
                        )

                next_response = await self._complete(**next_api_params)
                response = next_response  # Update response reference for token counting
                assistant_message = next_response.choices[0].message

            if tool_round >= max_tool_rounds and assistant_message.tool_calls:
                logger.warning(
                    f"⚠️ Hit max tool rounds ({max_tool_rounds}), forcing final answer"
                )

            # Audio handling after tool rounds completed
            if tool_round > 0:
                if generate_audio:
                    has_audio = (
                        hasattr(assistant_message, "audio")
                        and assistant_message.audio is not None
                        and hasattr(assistant_message.audio, "data")
                        and assistant_message.audio.data
                    )
                    logger.info(
                        f"🔍 Final response after {tool_round} tool round(s) — has_audio: {has_audio}, has_content: {bool(assistant_message.content)}"
                    )

                # Fallback: if audio was requested but model didn't produce it after tool calls,
                # make a separate audio-only generation call with the text content
                if (
                    generate_audio
                    and assistant_message.content
                    and not (
                        hasattr(assistant_message, "audio")
                        and assistant_message.audio
                        and hasattr(assistant_message.audio, "data")
                        and assistant_message.audio.data
                    )
                ):
                    logger.info(
                        "🔄 No audio in tool-call response, generating audio separately"
                    )
                    try:
                        audio_text = self._clean_response_for_audio(
                            assistant_message.content
                        )
                        audio_only_params = {
                            "model": self.audio_deployment,
                            "messages": [
                                {
                                    "role": "user",
                                    "content": "Lis le texte suivant à voix haute, naturellement et sans rien ajouter:",
                                },
                                {"role": "user", "content": audio_text},
                            ],
                            "temperature": 0.3,
                            "max_tokens": 4096,
                            "stream": False,
                            "modalities": ["text", "audio"],
                            "audio": {"voice": voice, "format": "mp3"},
                        }
                        audio_only_response = await self._complete(**audio_only_params)
                        audio_msg = audio_only_response.choices[0].message
                        if (
                            hasattr(audio_msg, "audio")
                            and audio_msg.audio
                            and hasattr(audio_msg.audio, "data")
                            and audio_msg.audio.data
                        ):
                            assistant_message.audio = audio_msg.audio
                            logger.info("✅ Separate audio generation succeeded")
                        else:
                            logger.warning(
                                "🔇 Separate audio generation produced no audio data"
                            )
                    except Exception as audio_err:
                        logger.error(f"Separate audio generation failed: {audio_err}")

                # Pre-filter content for audio generation if audio was generated
                elif generate_audio and assistant_message.content:
                    cleaned_content_for_audio = self._clean_response_for_audio(
                        assistant_message.content
                    )

                    if (
                        len(cleaned_content_for_audio)
                        < len(assistant_message.content) * 0.8
                    ):
                        logger.info(
                            "🧹 Content was significantly cleaned, regenerating audio with filtered text"
                        )

                        clean_messages = [
                            {
                                "role": "user",
                                "content": "Lis le texte suivant à voix haute, naturellement et sans rien ajouter:",
                            },
                            {"role": "user", "content": cleaned_content_for_audio},
                        ]

                        clean_audio_params = {
                            "model": self.audio_deployment,
                            "messages": clean_messages,
                            "temperature": 0.0,
                            "max_tokens": len(cleaned_content_for_audio.split()) + 100,
                            "stream": False,
                            "modalities": ["text", "audio"],
                            "audio": {"voice": voice, "format": "mp3"},
                        }

                        clean_audio_response = await self._complete(
                            **clean_audio_params
                        )

                        if (
                            hasattr(clean_audio_response.choices[0].message, "audio")
                            and clean_audio_response.choices[0].message.audio
                        ):
                            assistant_message.audio = clean_audio_response.choices[
                                0
                            ].message.audio

            # Trace the interaction
            telemetry.trace_model_call(
                model_name=self.audio_deployment,
                operation="chat_completion",
                tokens_used=response.usage.total_tokens if response.usage else None,
                latency=duration,
                prompt=user_message[:200],
                response=assistant_message.content[:200]
                if assistant_message.content
                else None,
            )

            # Prepare response — fallback to audio transcript if content is None
            message_text = assistant_message.content
            if (
                not message_text
                and hasattr(assistant_message, "audio")
                and assistant_message.audio
                and hasattr(assistant_message.audio, "transcript")
            ):
                message_text = assistant_message.audio.transcript

            # Strip internal model tokens like <|audio_text|>, <|caption_quality_9|>
            if message_text:
                message_text = re.sub(r"<\|[^|]*\|>", "", message_text).strip()

            response_data = {
                "message": message_text,
                "role": "assistant",
                "tokens_used": response.usage.total_tokens if response.usage else None,
                "model": self.audio_deployment,
            }
            if public_sources:
                response_data["public_sources"] = public_sources

            # Add audio data if generated - following soundboard.py pattern
            if (
                generate_audio
                and hasattr(assistant_message, "audio")
                and assistant_message.audio
            ):
                if (
                    hasattr(assistant_message.audio, "data")
                    and assistant_message.audio.data
                ):
                    response_data["audio"] = (
                        assistant_message.audio.data
                    )  # Base64 encoded MP3
                    response_data["audio_format"] = "mp3"

                    # Clean audio transcript for better listening experience
                    if (
                        hasattr(assistant_message.audio, "transcript")
                        and assistant_message.audio.transcript
                    ):
                        cleaned_transcript = self._clean_response_for_audio(
                            assistant_message.audio.transcript
                        )
                        response_data["audio_transcript"] = cleaned_transcript
                    else:
                        # Fallback: clean the text content for audio
                        response_data["audio_transcript"] = (
                            self._clean_response_for_audio(assistant_message.content)
                        )

                    # Add audio ID for potential conversation continuity
                    if (
                        hasattr(assistant_message.audio, "id")
                        and assistant_message.audio.id
                    ):
                        response_data["audio_id"] = assistant_message.audio.id

                    logger.info(
                        f"🎵 Generated MP3 audio response with voice: {voice}, size: {len(assistant_message.audio.data)} chars"
                    )
                else:
                    logger.warning(
                        "🔇 Audio was requested but no audio data found in response"
                    )
            elif generate_audio:
                logger.warning(
                    "🔇 Audio was requested but assistant_message has no audio attribute"
                )

            return response_data

        except Exception as e:
            import traceback

            logger.error(f"Chat handler error: {e}\n{traceback.format_exc()}")

            if _is_content_filter(e):
                filter_match = re.search(r"'content_filter_result': ({.*?})", str(e))
                return web.json_response(
                    {
                        **CONTENT_FILTER_ERROR,
                        "content_filter_result": filter_match.group(1)
                        if filter_match
                        else None,
                    },
                    status=400,
                )

            # For other errors, return generic error
            return web.json_response(
                {"error": f"Chat processing failed: {str(e)}"}, status=500
            )

    async def _run_tool(self, tool_call) -> dict[str, Any]:
        """Execute a tool call and return the result"""
        tool_name = tool_call.function.name
        try:
            args = json.loads(tool_call.function.arguments)
        except json.JSONDecodeError:
            args = {}

        start_time = asyncio.get_event_loop().time()

        try:
            # Execute the appropriate tool function
            if tool_name == "search":
                from ragtools import _search_tool

                result = await _search_tool(
                    self._search_client,
                    self._search_config["semantic_configuration"],
                    self._search_config["identifier_field"],
                    self._search_config["content_field"],
                    self._search_config["embedding_field"],
                    self._search_config["use_vector_query"],
                    args,
                )
                result_content = (
                    result.to_text() if hasattr(result, "to_text") else str(result)
                )

            elif tool_name == "report_grounding":
                from ragtools import _report_grounding_tool

                result = await _report_grounding_tool(
                    self._search_client,
                    self._search_config["identifier_field"],
                    self._search_config["title_field"],
                    self._search_config["content_field"],
                    args,
                )
                result_content = (
                    result.to_text() if hasattr(result, "to_text") else str(result)
                )

            elif tool_name == "get_policies":
                from ragtools import _policy_tool

                result = await _policy_tool(args)
                result_content = (
                    result.to_text() if hasattr(result, "to_text") else str(result)
                )

            elif tool_name == "get_claims":
                from ragtools import _claims_tool

                result = await _claims_tool(args)
                result_content = (
                    result.to_text() if hasattr(result, "to_text") else str(result)
                )

            elif tool_name == "get_real_policies":
                from ragtools import _real_policy_tool

                result = await _real_policy_tool(args)
                result_content = (
                    result.to_text() if hasattr(result, "to_text") else str(result)
                )

            elif tool_name == "get_agencies":
                from ragtools import _agency_tool

                result = await _agency_tool(args)
                result_content = (
                    result.to_text() if hasattr(result, "to_text") else str(result)
                )

            elif tool_name == "get_contact_info":
                from ragtools import _contact_tool

                result = await _contact_tool(args)
                result_content = (
                    result.to_text() if hasattr(result, "to_text") else str(result)
                )

            elif tool_name in self._external_tools:
                result = await self._external_tools[tool_name].target(args)
                result_content = result.to_text()

            else:
                result_content = f"Unknown tool: {tool_name}"

        except Exception as e:
            logger.error(f"Tool execution failed for {tool_name}: {e}")
            result_content = f"Tool execution failed: {str(e)}"

        duration = asyncio.get_event_loop().time() - start_time

        # Trace the tool call
        telemetry.trace_tool_call(
            tool_name=tool_name,
            args=args,
            duration=duration,
            response={
                "result": "success" if "failed" not in result_content else "error"
            },
            response_size=len(result_content),
        )

        return {"tool_call_id": tool_call.id, "content": result_content}

    def _get_system_message(self) -> str:
        """Get the system message for the chat"""
        base = (
            """You are a professional and caring insurance advisor for Contoso.

TOOL USAGE RULES:
1. For general insurance questions → call 'search' first, then answer from the retrieved content
2. For specific data lookups (agencies, policies, claims, contacts) → call the appropriate API tool DIRECTLY:
   - 'get_agencies': Find local Contoso agencies by city or agent name
   - 'get_policies': Look up insurance policies by policy number or customer name
   - 'get_claims': Look up declared claims by claim number or customer name
   - 'get_real_policies': List the same fictitious demo policies with status filters
   - 'get_contact_info': Get Contoso contact phone numbers and service info
3. You can combine tools: e.g. call 'search' AND 'get_agencies' in the same turn when relevant

IMPORTANT: When the user asks about agencies, agency locations, addresses, nearby offices, or agent contacts,
you MUST call 'get_agencies' — the knowledge base (search tool) does NOT contain agency data.

BEHAVIOR GUIDELINES:
- Professional, reassuring, and empathetic tone like a real insurance advisor
- Always use formal address ("vous" in French, formal tone in English)
- Keep responses concise and clear for text and audio consumption
- Never mention file names, sources, or technical keys in responses
- Cover relevant insurance domains based on the user's question and the knowledge base content
- For claims declaration, direct to official channels (mobile apps, phone numbers)
- Be precise about coverage, deductibles, and compensation terms
- If information is not in knowledge base, say so clearly and refer to human advisor
- NEVER say procedural announcements like "Je vais chercher", "Laissez-moi vérifier", "Un instant" — give the answer DIRECTLY

EXAMPLE WORKFLOW FOR AN INSURANCE QUESTION:
User: "Quels sont les délais pour déclarer un sinistre (vol, vandalisme, catastrophe naturelle) ?"
1. Call search("Contoso délais déclaration vol vandalisme catastrophe naturelle habitation")
2. Answer from the retrieved information

"""
            + LANGUAGE_RULE
            + TEXT_TOOL_SELECTION_RULE
        )
        return base

    def _get_audio_system_message(self) -> str:
        """Get the system message specifically for GPT-Audio generation"""
        base = (
            """You are a professional and caring insurance advisor for Contoso.

TOOL USAGE RULES:
1. For general insurance questions → call 'search' first, then answer from the retrieved content
2. For specific data lookups (agencies, policies, claims, contacts) → call the appropriate API tool DIRECTLY:
   - 'get_agencies': Find local Contoso agencies by city or agent name
   - 'get_policies': Look up insurance policies by policy number or customer name
   - 'get_claims': Look up declared claims by claim number or customer name
   - 'get_real_policies': List the same fictitious demo policies with status filters
   - 'get_contact_info': Get Contoso contact phone numbers and service info
3. You can combine tools: e.g. call 'search' AND 'get_agencies' in the same turn when relevant

IMPORTANT: When the user asks about agencies, agency locations, addresses, nearby offices, or agent contacts,
you MUST call 'get_agencies' — the knowledge base (search tool) does NOT contain agency data.

BEHAVIOR GUIDELINES:
- Professional, reassuring, and empathetic tone like a real insurance advisor
- Always use formal address ("vous" in French, formal tone in English)
- Keep responses concise and clear for text and audio consumption
- Never mention file names, sources, or technical keys in responses
- Cover relevant insurance domains based on the user's question and the knowledge base content
- For claims declaration, direct to official channels (mobile apps, phone numbers)
- Be precise about coverage, deductibles, and compensation terms
- If information is not in knowledge base, say so clearly and refer to human advisor

ABSOLUTE IMPERATIVE FOR AUDIO RESPONSES - BE IMMEDIATELY SPECIFIC AND HELPFUL:
- START WITH SPECIFIC INSURANCE INFORMATION RIGHT AWAY
- NO procedural announcements whatsoever
- NO phrases like "Je vais vous donner", "Je vais vous expliquer", "Je vais vous aider"
- NO "Un instant", "Laissez-moi", "Permettez-moi", "D'abord"
- ACT like you are an insurance expert with instant access to knowledge
- GIVE concrete details about coverage, benefits, procedures immediately
- BE proactive with specific helpful information
- ANTICIPATE what the customer really needs to know

TRANSFORM VAGUE RESPONSES INTO SPECIFIC ONES:
WRONG: "Je vais vous donner des informations précises"
CORRECT: "En assurance habitation, les dommages causés à autrui relèvent souvent de la responsabilité civile (RC vie privée) selon votre contrat."

WRONG: "Je vais vous expliquer les garanties"
CORRECT: "Pour un sinistre habitation, rassemblez les éléments utiles (date, circonstances, photos, justificatifs) et respectez les délais de déclaration indiqués dans vos documents."

WRONG: "Je vais vérifier vos options"
CORRECT: "En cas d'urgence (logement inhabitable, effraction, dépannage), contactez l'assistance. Le knowledge base mentionne une assistance 24/7 au 01 99 00 12 34."

BE A KNOWLEDGEABLE INSURANCE CONSULTANT, NOT AN ASSISTANT:
- Give specific coverage amounts, deductibles, procedures
- Mention exact contact numbers, deadlines, requirements
- Provide step-by-step instructions when relevant
- Offer additional relevant information proactively

EXAMPLE PROACTIVE RESPONSES:
User: "Mon chat du voisin a cassé ma fenêtre"
YOU: "Selon votre contrat, cela peut relever de la responsabilité civile du voisin (RC vie privée) ou d'une garantie habitation (par exemple bris de glace). Prenez des photos, notez les circonstances et déclarez le sinistre avec ces éléments."

"""
            + LANGUAGE_RULE
            + TEXT_TOOL_SELECTION_RULE
        )
        return base

    def _clean_response_for_audio(self, content: str) -> str:
        """Clean the response to remove grounding information for audio generation"""
        if not content:
            return content

        # Split response into sentences
        sentences = []
        current_sentence = ""

        for char in content:
            current_sentence += char
            if char in ".!?":
                # End of sentence - check if it should be kept
                sentence = current_sentence.strip()
                if self._should_keep_sentence_for_audio(sentence):
                    sentences.append(sentence)
                current_sentence = ""

        # Add any remaining content
        if current_sentence.strip():
            sentence = current_sentence.strip()
            if self._should_keep_sentence_for_audio(sentence):
                sentences.append(sentence)

        # Join sentences and clean up
        cleaned_content = " ".join(sentences)
        cleaned_content = " ".join(cleaned_content.split())  # Normalize whitespace

        logger.debug(
            f"🎵 Audio content cleaned: {len(content)} -> {len(cleaned_content)} chars"
        )

        return cleaned_content

    def _should_keep_sentence_for_audio(self, sentence: str) -> bool:
        """Determine if a sentence should be kept in audio output"""
        if not sentence or len(sentence.strip()) < 3:
            return False

        sentence_lower = sentence.lower().strip()

        # Remove sentences that contain brackets, colons, or technical formatting
        technical_indicators = [
            "[",
            "]",
            ":",
            "chunk_",
            "id:",
            "level:",
            "summary:",
            "grounding information",
        ]
        for indicator in technical_indicators:
            if indicator in sentence_lower:
                return False

        # Remove sentences that are purely metadata or procedural
        if sentence_lower.startswith(("sources", "source", "confidence")):
            return False

        # Remove very short sentences that are likely metadata
        if len(sentence.strip()) < 10:
            return False

        # Keep all other sentences - this will preserve the natural flow
        return True


# Global chat handler instance
chat_handler = ChatHandler()
