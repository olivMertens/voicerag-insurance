"""Voice Live transports for the browser.

`/voice-live` relays PCM over a WebSocket through the Voice Live SDK.
`/voice-live-rtc` only relays WebRTC signaling: audio flows directly between the
browser and Voice Live, while tool calls stay on the backend control channel.
"""

import asyncio
import json
import logging
import os
import time
from contextlib import AsyncExitStack, asynccontextmanager, suppress
from dataclasses import dataclass, field, replace
from types import SimpleNamespace
from urllib.parse import urlencode, urlsplit

import aiohttp
from aiohttp import WSMsgType, web
from azure.ai.voicelive.aio import connect
from azure.ai.voicelive.models import (
    AudioEchoCancellation,
    AudioInputTranscriptionOptions,
    AudioNoiseReduction,
    AzureSemanticVadMultilingual,
    AzureStandardVoice,
    InputAudioFormat,
    Modality,
    OutputAudioFormat,
    RequestSession,
)
from azure.core.credentials import AzureKeyCredential
from azure.core.exceptions import AzureError
from azure.identity.aio import DefaultAzureCredential
from opentelemetry import trace as otel_trace

from agent_profile import AgentProfile, wants_proactive_persona
from telemetry import StageTiming, record_stage, trace_stage
from tools.base import SILENT_TOOLS, Tool, ToolResultDirection
from tools.demo_lab import PUBLIC_CONTEXT_RULE

logger = logging.getLogger(__name__)
# Stable (GA) versions keep their contract; a preview one can change before its next
# stable release. 2025-10-01 is not offered: it has no WebRTC /calls route (HTTP 404).
DEFAULT_API_VERSION = "2026-07-15"
VOICE_LIVE_API_VERSIONS = ("2026-07-15", "2026-04-10", "2026-06-01-preview")
TOKEN_SCOPE = "https://ai.azure.com/.default"
DEFAULT_VOICE_LIVE_TRANSCRIPTION_MODEL = "mai-transcribe-2.5"
VOICE_LIVE_TRANSCRIPTION_LIMITS = {"mai-transcribe-2": 200, "mai-transcribe-2.5": 10000}
# Voice Live hosts these models, so switching between them needs no deployment.
# gpt-realtime-1.5 is kept for comparison only: it often starts spoken replies with a stray token ("7", "ANSWER:").
VOICE_LIVE_MODELS = ("gpt-realtime-2.1", "gpt-realtime-2.1-mini", "gpt-realtime-1.5")
# Same Dragon HD voice as the avatar.
VOICE_NAME = os.getenv("AZURE_VOICELIVE_VOICE", "fr-FR-Vivienne:DragonHDLatestNeural")
# Default domain terms that bias MAI-Transcribe recognition.
PHRASE_LIST = [
    "Contoso",
    "multirisque habitation",
    "MRH",
    "dégât des eaux",
    "franchise",
    "sinistre",
    "constat amiable",
    "bris de glace",
    "responsabilité civile",
    "assurance auto",
    "tous risques",
    "au tiers",
    "Vigicrues",
    "Météo-France",
    "Géorisques",
]
# Data-channel events the WebRTC browser relays so the backend can follow turns.
RTC_BROWSER_EVENTS = {
    "input_audio_buffer.speech_started",
    "response.created",
    "response.done",
}


@dataclass(frozen=True)
class VoiceLiveConfig:
    endpoint: str
    model: str
    key: str = field(repr=False)
    api_version: str = DEFAULT_API_VERSION

    @classmethod
    def from_env(cls):
        return cls(
            os.getenv("AZURE_VOICELIVE_ENDPOINT", "").strip(),
            os.getenv("AZURE_VOICELIVE_MODEL", VOICE_LIVE_MODELS[0]).strip(),
            os.getenv("AZURE_VOICELIVE_API_KEY", "").strip(),
            os.getenv("AZURE_VOICELIVE_API_VERSION", DEFAULT_API_VERSION).strip()
            or DEFAULT_API_VERSION,
        )

    @property
    def enabled(self) -> bool:
        return bool(self.endpoint and self.model)

    @asynccontextmanager
    async def open(self):
        async with AsyncExitStack() as stack:
            credential = (
                AzureKeyCredential(self.key)
                if self.key
                else await stack.enter_async_context(DefaultAzureCredential())
            )
            async with asyncio.timeout(10):
                connection = await stack.enter_async_context(
                    connect(
                        endpoint=self.endpoint,
                        model=self.model,
                        credential=credential,
                        api_version=self.api_version,
                    )
                )
            yield connection

    @property
    def calls_url(self) -> str:
        host = urlsplit(self.endpoint).netloc
        query = urlencode({"api-version": self.api_version, "model": self.model})
        return f"wss://{host}/voice-live/realtime/calls?{query}"

    @asynccontextmanager
    async def open_control(self):
        """Open the WebRTC call control channel (SDP exchange, then tool events)."""
        async with AsyncExitStack() as stack:
            if self.key:
                headers = {"api-key": self.key}
            else:
                credential = await stack.enter_async_context(DefaultAzureCredential())
                token = await credential.get_token(TOKEN_SCOPE)
                headers = {"Authorization": f"Bearer {token.token}"}
            http = await stack.enter_async_context(aiohttp.ClientSession())
            async with asyncio.timeout(10):
                control = await stack.enter_async_context(
                    http.ws_connect(self.calls_url, headers=headers, heartbeat=25)
                )
            yield control


class ControlChannel:
    """The part of the SDK connection API that VoiceLiveTurn uses, over a raw WebSocket."""

    def __init__(self, ws):
        self._ws = ws
        self.response = SimpleNamespace(create=self._create_response)
        self.input_audio_buffer = SimpleNamespace(clear=self._clear)

    async def send(self, payload: dict):
        await self._ws.send_json(payload)

    async def _create_response(self):
        await self.send({"type": "response.create"})

    async def _clear(self):
        await self.send({"type": "input_audio_buffer.clear"})


class TrustedCalls:
    """Tool calls as reported by Voice Live on the control channel.

    In WebRTC mode `response.done` reaches the backend through the browser, so its
    function-call items are replaced by these server-side copies before running tools.
    """

    def __init__(self):
        self.calls: dict[str, dict] = {}
        self.updated = asyncio.Event()

    def record(self, event: dict):
        item = (
            event.get("item") if event["type"] == "response.output_item.done" else event
        )
        if not item or not item.get("call_id") or not item.get("name"):
            return
        self.calls[item["call_id"]] = {
            "type": "function_call",
            "call_id": item["call_id"],
            "name": item["name"],
            "arguments": item.get("arguments") or "{}",
        }
        self.updated.set()

    async def verify(self, response: dict, wait: float = 1.0) -> dict:
        output = response.get("output") or []
        wanted = [
            item.get("call_id")
            for item in output
            if item.get("type") == "function_call"
        ]
        with suppress(TimeoutError):
            async with asyncio.timeout(wait):
                while any(call_id not in self.calls for call_id in wanted):
                    self.updated.clear()
                    await self.updated.wait()
        trusted = [self.calls.pop(c) for c in wanted if c in self.calls]
        others = [item for item in output if item.get("type") != "function_call"]
        return {**response, "output": others + trusted}


class VoiceLiveTurn:
    """Keep response creation and tool results tied to the current browser turn."""

    def __init__(
        self,
        connection,
        browser: web.WebSocketResponse,
        tools: dict[str, Tool],
        *,
        auto_response: bool = False,
        forward: bool = True,
        trace_ctx=None,
    ):
        self.connection = connection
        self.browser = browser
        self.tools = tools
        # WebRTC sessions let the service create responses after user turns; the
        # backend only creates the follow-up response after tool output.
        self.auto_response = auto_response
        # WebRTC browsers already receive transcript events on the data channel.
        self.forward = forward
        self.active = False
        self.pending = False
        self.turn = 0
        self.response_turn = 0
        self.tool_task: asyncio.Task | None = None
        # Tools started as soon as Voice Live finalizes their arguments, by call ID.
        self.prefetched: dict[str, asyncio.Task] = {}
        self.started_calls: set[str] = set()
        # Session span context: tool and latency spans share the conversation trace.
        self.trace_ctx = trace_ctx
        self.speech_stopped_at: float | None = None
        self.session_id = ""

    def record_session_id(self, event: dict):
        """Attach Voice Live's session ID to the trace; Azure support asks for it."""
        session_id = (event.get("session") or {}).get("id")
        if isinstance(session_id, str) and session_id and session_id != self.session_id:
            self.session_id = session_id
            otel_trace.get_current_span(self.trace_ctx).set_attribute(
                "voice_live.session_id", session_id
            )
            logger.info("Voice Live session %s", session_id)

    async def notify(self, timing: StageTiming):
        """Send a stage timing to the browser latency toast (best effort)."""
        if not self.browser.closed:
            with suppress(ConnectionError, RuntimeError):
                await self.browser.send_json(timing.event())

    async def _call_tool(self, item: dict, turn: int) -> str:
        """Run one tool, push its client payload, and return the model output."""
        try:
            async with asyncio.timeout(10):
                result = await self.tools[item["name"]].target(
                    json.loads(item["arguments"])
                )
        except Exception as exc:
            logger.warning(
                "Voice Live tool %s failed: %s", item.get("name"), type(exc).__name__
            )
            raise
        output = (
            result.to_text()
            if result.destination == ToolResultDirection.TO_SERVER
            else ""
        )
        client_payload = (
            result.to_text()
            if result.destination == ToolResultDirection.TO_CLIENT
            else None
        )
        if output and item["name"] in {"get_policies", "get_claims"}:
            history = json.loads(output).get("__CALL_HISTORY_METADATA__")
            if history:
                client_payload = json.dumps({"__CALL_HISTORY_METADATA__": history})
        if client_payload is not None and turn == self.turn:
            await self.browser.send_json(
                {
                    "type": "extension.middle_tier_tool_response",
                    "previous_item_id": "",
                    "tool_name": item["name"],
                    "tool_result": client_payload,
                }
            )
            if item["name"] == "search_public_context":
                output = client_payload
        return output

    async def _create_response_when_idle(self):
        if self.pending and not self.active:
            self.pending = False
            self.active = True
            self.response_turn = self.turn
            await self.connection.response.create()

    async def _execute(self, item: dict, turn: int) -> str:
        """Run one traced tool call; failures become a generic error output."""
        output = '{"error":"The insurance tool could not complete this request."}'
        timing = None
        try:
            with trace_stage(
                f"voice_live.tool.{item['name']}",
                parent=self.trace_ctx,
                **{
                    "gen_ai.operation.name": "execute_tool",
                    "gen_ai.tool.name": item["name"],
                    "gen_ai.tool.call.id": item["call_id"],
                },
            ) as timing:
                output = await self._call_tool(item, turn)
        except ValueError as exc:
            if item["name"] == "search_public_context":
                output = json.dumps({"error": str(exc)})
            else:
                logger.warning("Voice Live tool input invalid: %s", item["name"])
        except Exception as exc:
            logger.warning("Voice Live tool failed: %s", type(exc).__name__)
        if timing is not None:
            await self.notify(timing)
        return output

    def prefetch(self, item: dict):
        """Start a tool when its arguments are final, without waiting for `response.done`.

        Voice Live is still speaking the short acknowledgment at that point, so the
        tool runs during the acknowledgment instead of after it.
        """
        call_id = item.get("call_id")
        if (
            call_id
            and call_id not in self.started_calls
            and item.get("name") in self.tools
        ):
            self.started_calls.add(call_id)
            self.prefetched[call_id] = asyncio.create_task(
                self._execute(item, self.turn)
            )

    def _drop_prefetched(self):
        for task in self.prefetched.values():
            task.cancel()
        self.prefetched.clear()

    async def _run_tools(
        self,
        calls: list[dict],
        tasks: list[asyncio.Task],
        turn: int,
        follow_up: bool = True,
        response_id: str = "",
    ):
        try:
            # Calls of one response run in parallel; outputs keep the model's order.
            outputs = await asyncio.gather(*tasks)
            if turn != self.turn:
                return
            for item, output in zip(calls, outputs, strict=True):
                await self.connection.send(
                    {
                        "type": "conversation.item.create",
                        "item": {
                            "type": "function_call_output",
                            "call_id": item["call_id"],
                            "output": output,
                        },
                    }
                )
            if turn == self.turn and follow_up:
                self.pending = True
                await self._create_response_when_idle()
            elif turn == self.turn:
                await self.browser.send_json(
                    {
                        "type": "extension.turn_complete",
                        "response_id": response_id,
                        "status": "completed",
                    }
                )
        except asyncio.CancelledError:
            for task in tasks:
                task.cancel()
            raise
        except (AzureError, ConnectionError) as exc:
            logger.warning(
                "Voice Live could not return tool output: %s", type(exc).__name__
            )
            await self.browser.close(code=1011)

    async def receive(self, event: dict):
        kind = event["type"]
        if kind in {"session.created", "session.updated"}:
            self.record_session_id(event)
        if kind == "response.function_call_arguments.done":
            self.prefetch(event)
        if kind == "input_audio_buffer.speech_stopped":
            self.speech_stopped_at = time.perf_counter()
        elif kind == "response.audio.delta" and self.speech_stopped_at is not None:
            elapsed = (time.perf_counter() - self.speech_stopped_at) * 1000
            self.speech_stopped_at = None
            await self.notify(
                record_stage(
                    "voice_live.first_audio",
                    elapsed,
                    self.trace_ctx,
                    **{"voice_live.transport": "websocket"},
                )
            )
        if kind == "input_audio_buffer.speech_started":
            self.turn += 1
            self.pending = False
            if self.tool_task and not self.tool_task.done():
                self.tool_task.cancel()
            self._drop_prefetched()
        elif kind == "input_audio_buffer.committed" and not self.auto_response:
            self.pending = True
            await self._create_response_when_idle()
        elif kind == "response.created" and self.auto_response:
            self.active = True
            self.response_turn = self.turn
        elif kind == "response.done":
            self.active = False
            response = event["response"]
            calls = [
                item
                for item in response.get("output", [])
                if item["type"] == "function_call"
            ]
            if (
                response["status"] == "completed"
                and self.response_turn == self.turn
                and calls
            ):
                # Display-only tools called after the spoken answer need no extra response.
                spoke = any(item["type"] == "message" for item in response["output"])
                follow_up = not (
                    spoke and all(call["name"] in SILENT_TOOLS for call in calls)
                )
                tasks = [
                    self.prefetched.pop(call["call_id"], None)
                    or asyncio.create_task(self._execute(call, self.turn))
                    for call in calls
                ]
                self.tool_task = asyncio.create_task(
                    self._run_tools(
                        calls, tasks, self.turn, follow_up, response.get("id", "")
                    )
                )
            # Prefetched calls this response doesn't confirm are not run.
            self._drop_prefetched()
            if calls:
                response["output"] = [
                    item
                    for item in response["output"]
                    if item["type"] != "function_call"
                ]
            if self.response_turn != self.turn:
                await self._create_response_when_idle()
                return
        elif (
            kind in {"response.audio.delta", "response.audio_transcript.delta"}
            and self.response_turn != self.turn
        ):
            return
        if kind == "error":
            raise AzureError("Voice Live returned an error event")
        # The browser only needs user-visible events, never provider session settings or tool arguments.
        if self.forward and kind in {
            "session.updated",
            "input_audio_buffer.speech_started",
            "conversation.item.input_audio_transcription.completed",
            "response.audio.delta",
            "response.audio_transcript.delta",
            "response.done",
        }:
            await self.browser.send_json(
                {"type": kind} if kind == "session.updated" else event
            )
        if (
            kind == "response.done"
            and (not calls or response.get("status") != "completed")
            and self.response_turn == self.turn
        ):
            await self.browser.send_json(
                {
                    "type": "extension.turn_complete",
                    "response_id": response.get("id", ""),
                    "status": response.get("status", "unknown"),
                }
            )

    async def close(self):
        self._drop_prefetched()
        if self.tool_task:
            self.tool_task.cancel()
            with suppress(asyncio.CancelledError):
                await self.tool_task


def validate_voice_live_transcription(model: str, phrases: list[str]) -> list[str]:
    if not isinstance(model, str) or model not in VOICE_LIVE_TRANSCRIPTION_LIMITS:
        raise ValueError("Invalid Voice Live transcription model")
    if not isinstance(phrases, list) or not all(
        isinstance(phrase, str) for phrase in phrases
    ):
        raise ValueError("Voice Live phrases must be a list of strings")
    phrases = [phrase.strip() for phrase in phrases if phrase.strip()]
    if len(phrases) > VOICE_LIVE_TRANSCRIPTION_LIMITS[model]:
        raise ValueError(
            f"{model} supports at most {VOICE_LIVE_TRANSCRIPTION_LIMITS[model]} phrases"
        )
    if any(len(phrase) > 50 or "," in phrase for phrase in phrases):
        raise ValueError(
            "Each Voice Live phrase must have at most 50 characters and no comma"
        )
    return phrases


def build_session(
    instructions: str,
    tools: dict[str, Tool],
    *,
    webrtc: bool = False,
    transcription_model: str = DEFAULT_VOICE_LIVE_TRANSCRIPTION_MODEL,
    phrase_list: list[str] | None = None,
) -> RequestSession:
    if "search_public_context" in tools and PUBLIC_CONTEXT_RULE not in instructions:
        instructions += PUBLIC_CONTEXT_RULE
    if "report_grounding" in tools:
        # Lets the answer start right after `search`: grounding is shown, not spoken.
        instructions += (
            "\nAfter search, speak your answer first, then call report_grounding at the end of the same response. "
            "Never call report_grounding before speaking."
        )
    if "search" in tools:
        # Realtime audio models don't support Voice Live interim responses, so the
        # model bridges the tool wait itself.
        instructions += (
            "\nBefore calling search or a customer-data tool, say one very short sentence in the user's language "
            "that you are checking (for example: « Je vérifie dans vos garanties. »), then call the tool."
        )
    # WebRTC negotiates its own codec, so PCM formats only apply to the WebSocket bridge.
    pcm = (
        {}
        if webrtc
        else {
            "input_audio_format": InputAudioFormat.PCM16,
            "input_audio_sampling_rate": 24000,
            "output_audio_format": OutputAudioFormat.PCM16,
        }
    )
    phrases = PHRASE_LIST if phrase_list is None else phrase_list
    return RequestSession(
        instructions=instructions,
        modalities=[Modality.TEXT, Modality.AUDIO],
        voice=AzureStandardVoice(name=VOICE_NAME, temperature=0.8),
        input_audio_transcription=AudioInputTranscriptionOptions(
            model=transcription_model,
            **({"phrase_list": phrases} if phrases else {}),
        ),
        input_audio_noise_reduction=AudioNoiseReduction(
            type="azure_deep_noise_suppression"
        ),
        input_audio_echo_cancellation=AudioEchoCancellation(),
        turn_detection=AzureSemanticVadMultilingual(
            create_response=webrtc,
            interrupt_response=True,
            remove_filler_words=True,
        ),
        tools=[tool.schema for tool in tools.values()],
        parallel_tool_calls=False,
        **pcm,
    )


async def negotiate_call(control, offer: str, session: dict) -> str:
    """Send the browser's SDP offer on the control channel and return the SDP answer."""
    await control.send_json(
        {"type": "rtc.call.sdp.create", "sdp_offer": offer, "session": session}
    )
    async with asyncio.timeout(15):
        async for frame in control:
            if frame.type != WSMsgType.TEXT:
                break
            event = json.loads(frame.data)
            if event.get("type") == "rtc.call.sdp.created" and event.get("sdp_answer"):
                return event["sdp_answer"]
            if event.get("type") in {"rtc.call.error", "error"}:
                code = (event.get("error") or {}).get("code", "unknown")
                raise AzureError(f"Voice Live rejected the WebRTC call: {code}")
    raise ConnectionError("Voice Live closed the call control channel")


def attach_voice_live(
    app: web.Application,
    config: VoiceLiveConfig,
    agent: AgentProfile,
):
    async def open_browser(request: web.Request) -> web.WebSocketResponse:
        if not config.enabled:
            raise web.HTTPServiceUnavailable(text="Voice Live is not configured")
        if (origin := request.headers.get("Origin")) and urlsplit(
            origin
        ).netloc != request.host:
            raise web.HTTPForbidden(text="Voice Live requires a same-origin connection")
        browser = web.WebSocketResponse(heartbeat=25, max_msg_size=256 * 1024)
        await browser.prepare(request)
        return browser

    def session_tools() -> dict[str, Tool]:
        return dict(agent.tools)

    def session_voice() -> VoiceLiveConfig:
        """The model and API version chosen in the shared settings when this session starts."""
        settings = app.get("runtime_config", {})
        return replace(
            config,
            model=settings.get("voice_live_model", config.model),
            api_version=settings.get("voice_live_api_version", config.api_version),
        )

    def session_config(
        request: web.Request, tools: dict[str, Tool], *, webrtc: bool = False
    ) -> RequestSession:
        settings = app.get("runtime_config", {})
        model = settings.get(
            "voice_live_transcription_model", DEFAULT_VOICE_LIVE_TRANSCRIPTION_MODEL
        )
        phrases = validate_voice_live_transcription(
            model, settings.get("voice_live_phrase_list", PHRASE_LIST)
        )
        # The persona is chosen per browser connection, never shared between users.
        instructions = agent.instructions(
            wants_proactive_persona(request.query.get("persona"))
        )
        return build_session(
            instructions,
            tools,
            webrtc=webrtc,
            transcription_model=model,
            phrase_list=phrases,
        )

    async def run_until_first_exit(*coroutines):
        tasks = [asyncio.create_task(c) for c in coroutines]
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                task.result()
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)

    async def handler(request: web.Request) -> web.WebSocketResponse:
        browser = await open_browser(request)
        tools = session_tools()
        voice = session_voice()
        logger.info(
            "Voice Live websocket session: model=%s api-version=%s",
            voice.model,
            voice.api_version,
        )
        try:
            with trace_stage(
                "voice_live.session",
                **{
                    "voice_live.transport": "websocket",
                    "gen_ai.request.model": voice.model,
                    "voice_live.api_version": voice.api_version,
                },
            ) as session_timing:
                ctx = otel_trace.set_span_in_context(session_timing.span)
                started = time.perf_counter()
                await run_websocket_session(
                    request, browser, voice, tools, ctx, started
                )
        except (AzureError, TimeoutError, ValueError, ConnectionError) as exc:
            logger.warning("Voice Live session ended: %s", type(exc).__name__)
            if not browser.closed:
                await browser.send_json(
                    {"type": "error", "error": {"code": "voice_live_unavailable"}}
                )
                await browser.close(code=1011)
        return browser

    async def run_websocket_session(
        request, browser, voice: VoiceLiveConfig, tools, ctx, started: float
    ):
        async with voice.open() as connection:
            await connection.session.update(session=session_config(request, tools))
            async with asyncio.timeout(10):
                while (event := await connection.recv()).type != "session.updated":
                    if event.type == "error":
                        raise AzureError("Voice Live rejected the session settings")
            turn = VoiceLiveTurn(connection, browser, tools, trace_ctx=ctx)
            turn.record_session_id(event.as_dict())
            await turn.notify(
                record_stage(
                    "voice_live.connect", (time.perf_counter() - started) * 1000, ctx
                )
            )
            await turn.receive({"type": "session.updated"})

            async def from_browser():
                async for frame in browser:
                    if frame.type != WSMsgType.TEXT:
                        continue
                    payload = json.loads(frame.data)
                    if not isinstance(payload, dict):
                        raise ValueError("Voice Live client event must be an object")
                    if payload.get(
                        "type"
                    ) == "input_audio_buffer.append" and isinstance(
                        payload.get("audio"), str
                    ):
                        await connection.send(
                            {"type": payload["type"], "audio": payload["audio"]}
                        )
                    elif payload.get("type") in {"input_audio_buffer.clear", "mute"}:
                        await connection.input_audio_buffer.clear()

            async def from_azure():
                async for event in connection:
                    await turn.receive(event.as_dict())

            try:
                await run_until_first_exit(from_browser(), from_azure())
            finally:
                await turn.close()

    async def rtc_handler(request: web.Request) -> web.WebSocketResponse:
        browser = await open_browser(request)
        tools = session_tools()
        voice = session_voice()
        logger.info(
            "Voice Live webrtc session: model=%s api-version=%s",
            voice.model,
            voice.api_version,
        )
        try:
            async with asyncio.timeout(10):
                offer = await browser.receive_json()
            if not (
                isinstance(offer, dict)
                and offer.get("type") == "rtc.offer"
                and isinstance(offer.get("sdp"), str)
                and offer["sdp"].startswith("v=0")
            ):
                raise ValueError("Expected an SDP offer")
            with trace_stage(
                "voice_live.session",
                **{
                    "voice_live.transport": "webrtc",
                    "gen_ai.request.model": voice.model,
                    "voice_live.api_version": voice.api_version,
                },
            ) as session_timing:
                ctx = otel_trace.set_span_in_context(session_timing.span)
                await run_rtc_session(request, browser, voice, tools, offer["sdp"], ctx)
        except (
            AzureError,
            TimeoutError,
            ValueError,
            TypeError,
            ConnectionError,
            aiohttp.ClientError,
        ) as exc:
            logger.warning("Voice Live WebRTC session ended: %s", type(exc).__name__)
            if not browser.closed:
                await browser.send_json(
                    {"type": "error", "error": {"code": "voice_live_unavailable"}}
                )
                await browser.close(code=1011)
        return browser

    async def run_rtc_session(
        request, browser, voice: VoiceLiveConfig, tools, offer: str, ctx
    ):
        started = time.perf_counter()
        async with voice.open_control() as control:
            session = session_config(request, tools, webrtc=True).as_dict()
            answer = await negotiate_call(control, offer, session)
            await browser.send_json({"type": "rtc.answer", "sdp": answer})
            calls = TrustedCalls()
            turn = VoiceLiveTurn(
                ControlChannel(control),
                browser,
                tools,
                auto_response=True,
                forward=False,
                trace_ctx=ctx,
            )
            await turn.notify(
                record_stage(
                    "voice_live.negotiate", (time.perf_counter() - started) * 1000, ctx
                )
            )

            async def from_browser():
                async for frame in browser:
                    if frame.type != WSMsgType.TEXT:
                        continue
                    payload = json.loads(frame.data)
                    if not isinstance(payload, dict):
                        continue
                    if payload.get("type") == "rtc.metrics":
                        # Audio bypasses the backend in WebRTC: the browser measures it.
                        first_audio = payload.get("first_audio_ms")
                        if (
                            isinstance(first_audio, int | float)
                            and 0 < first_audio < 60_000
                        ):
                            await turn.notify(
                                record_stage(
                                    "voice_live.first_audio",
                                    first_audio,
                                    ctx,
                                    **{"voice_live.transport": "webrtc"},
                                )
                            )
                        continue
                    event = payload.get("event")
                    if not (
                        payload.get("type") == "rtc.event"
                        and isinstance(event, dict)
                        and event.get("type") in RTC_BROWSER_EVENTS
                    ):
                        continue
                    if event["type"] == "response.done":
                        response = event.get("response")
                        if not isinstance(response, dict):
                            continue
                        event = {
                            "type": "response.done",
                            "response": await calls.verify(response),
                        }
                    await turn.receive(event)

            async def from_azure():
                async for frame in control:
                    if frame.type != WSMsgType.TEXT:
                        break
                    event = json.loads(frame.data)
                    kind = event.get("type")
                    if kind in {
                        "response.function_call_arguments.done",
                        "response.output_item.done",
                    }:
                        calls.record(event)
                        item = (
                            event.get("item")
                            if kind == "response.output_item.done"
                            else event
                        )
                        if item and item.get("call_id") in calls.calls:
                            turn.prefetch(calls.calls[item["call_id"]])
                    elif kind in {"error", "rtc.call.error"}:
                        code = (event.get("error") or {}).get("code", "unknown")
                        logger.warning("Voice Live WebRTC error event: %s", code)

            try:
                await run_until_first_exit(from_browser(), from_azure())
            finally:
                await turn.close()

    app.router.add_get("/voice-live", handler)
    app.router.add_get("/voice-live-rtc", rtc_handler)
