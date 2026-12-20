import asyncio
import copy
import json
import logging
import os
import time

import aiohttp
from aiohttp import web
from azure.core.credentials import AzureKeyCredential
from azure.identity import DefaultAzureCredential, get_bearer_token_provider

from agent_profile import AgentProfile, wants_proactive_persona
from tools.base import SILENT_TOOLS, Tool, ToolResult, ToolResultDirection

__all__ = ["RTMiddleTier", "Tool", "ToolResult", "ToolResultDirection"]

# Import conversation logger
try:
    from conversation_logger import conversation_logger
except ImportError:
    conversation_logger = None

# Import telemetry for OpenTelemetry tracing to App Insights
try:
    from telemetry import (
        trace_tool_call,
        trace_voice_pipeline_response,
        trace_voice_pipeline_session,
        trace_voice_pipeline_tool_call,
    )
except ImportError:

    def trace_tool_call(*args, **kwargs):
        pass

    def trace_voice_pipeline_session(*a, **kw):
        from contextlib import contextmanager as _cm

        @_cm
        def _noop(*a2, **kw2):
            yield None, None

        return _noop(*a, **kw)

    def trace_voice_pipeline_response(*a, **kw):
        from contextlib import contextmanager as _cm

        @_cm
        def _noop(*a2, **kw2):
            yield None

        return _noop(*a, **kw)

    def trace_voice_pipeline_tool_call(*a, **kw):
        from contextlib import contextmanager as _cm

        @_cm
        def _noop(*a2, **kw2):
            yield None

        return _noop(*a, **kw)


logger = logging.getLogger("voicerag")


class RTToolCall:
    tool_call_id: str
    previous_id: str

    def __init__(self, tool_call_id: str, previous_id: str):
        self.tool_call_id = tool_call_id
        self.previous_id = previous_id


class RTMiddleTier:
    endpoint: str
    deployment: str
    key: str | None = None

    # Server-enforced configuration, if set, these will override the client's configuration
    model: str | None = None
    max_tokens: int | None = None
    voice_choice: str | None = None
    transcription_language: str | None = None
    transcription_model: str = "whisper-1"
    # Chosen by the browser for each connection (see _websocket_handler).
    proactive_selling: bool = False

    def __init__(
        self,
        endpoint: str,
        deployment: str,
        credentials: AzureKeyCredential | DefaultAzureCredential,
        voice_choice: str | None = None,
        transcription_language: str | None = None,
        transcription_model: str | None = None,
        agent: AgentProfile | None = None,
    ):
        self.endpoint = endpoint
        self.deployment = deployment
        self.agent = agent or AgentProfile(system_message="")
        self.voice_choice = voice_choice
        self.transcription_language = (
            transcription_language or "auto"
        )  # Default to auto-detection
        # Realtime API input_audio_transcription model. Allowed values:
        # `whisper-1` (default), `gpt-4o-transcribe`, `gpt-4o-mini-transcribe`.
        # MAI-Transcribe-1 / 1.5 are NOT compatible with /openai/realtime —
        # they require Voice Live or the standalone /speechtotext/transcriptions
        # REST endpoint. See app.py /api/speech/transcribe for MAI-Transcribe.
        self.transcription_model = (
            transcription_model
            or os.environ.get("AZURE_REALTIME_TRANSCRIPTION_MODEL")
            or "whisper-1"
        )
        self._token_provider = None
        # Shared by every connection made from this instance (see _new_connection).
        self._stats = {"connect_ms": 0.0}
        self._reset_connection_state()
        self._slow_threshold_ms: float = float(
            os.environ.get("REALTIME_SLOW_THRESHOLD_MS", "5000")
        )
        if voice_choice is not None:
            logger.info("Realtime voice choice set to %s", voice_choice)
        logger.info(
            "Realtime transcription language set to %s", self.transcription_language
        )
        logger.info("Realtime transcription model set to %s", self.transcription_model)
        if isinstance(credentials, AzureKeyCredential):
            self.key = credentials.key
        else:
            self._token_provider = get_bearer_token_provider(
                credentials, "https://cognitiveservices.azure.com/.default"
            )
            self._token_provider()  # Warm up during startup so we have a token cached when the first request arrives

    @property
    def tools(self) -> dict[str, Tool]:
        return self.agent.tools

    @property
    def last_connect_latency_ms(self) -> float:
        return self._stats["connect_ms"]

    def _reset_connection_state(self) -> None:
        """State owned by one browser connection: response state machine, buffers and spans."""
        self._tools_pending = {}
        self._current_session_id = None
        self._assistant_response_buffer = ""
        self._user_transcript_buffer = ""
        self._current_response_id = None
        self._session_span = None
        self._session_ctx = None
        self._response_span = None
        # Response state machine: prevents double response.create() calls
        self._response_lock = asyncio.Lock()
        self._response_idle = asyncio.Event()
        self._response_idle.set()
        self._response_start_time: float = 0.0
        self._first_token_sent: bool = False
        # gpt-realtime-2.1 speaks a preamble before its tool calls, in the same response.
        self._response_spoke: bool = False

    def _new_connection(self, *, proactive_selling: bool) -> "RTMiddleTier":
        """Snapshot the shared settings and give the call its own state, so concurrent calls never mix."""
        connection = copy.copy(self)
        connection._reset_connection_state()
        connection.proactive_selling = proactive_selling
        return connection

    def _realtime_session(self, requested: dict) -> dict:
        """GA session.update: the browser picks modality and VAD, the server owns the rest."""
        audio_input: dict = {
            # Tuned server_vad: 300 ms of silence instead of 500 ms ends the turn sooner.
            "turn_detection": requested.get(
                "turn_detection",
                {
                    "type": "server_vad",
                    "silence_duration_ms": 300,
                    "prefix_padding_ms": 200,
                    "threshold": 0.5,
                },
            )
        }
        if "input_audio_transcription" in requested:
            transcription = {"model": self.transcription_model}
            if self.transcription_language and self.transcription_language != "auto":
                transcription["language"] = self.transcription_language
            audio_input["transcription"] = transcription
        session: dict = {
            "type": "realtime",
            # GA answers with audio (which includes its transcript) or with text, not both.
            "output_modalities": ["text"]
            if requested.get("modalities") == ["text"]
            else ["audio"],
            "audio": {
                "input": audio_input,
                "output": {"voice": self.voice_choice} if self.voice_choice else {},
            },
            "tools": [tool.schema for tool in self.tools.values()],
            "tool_choice": "auto" if self.tools else "none",
        }
        if instructions := self.agent.instructions(self.proactive_selling):
            session["instructions"] = instructions
        if self.max_tokens is not None:
            session["max_output_tokens"] = self.max_tokens
        return session

    async def _create_response_when_idle(
        self, server_ws: web.WebSocketResponse, extra_fields: dict | None = None
    ):
        """Gate all response.create() calls through a lock + idle event to prevent double-response errors."""
        async with self._response_lock:
            # Wait for any in-flight response to complete (with timeout)
            try:
                await asyncio.wait_for(self._response_idle.wait(), timeout=15.0)
            except TimeoutError:
                logger.warning("Timeout waiting for response idle, forcing create")
            # Optimistically clear idle BEFORE sending to prevent race
            self._response_idle.clear()
            payload = {"type": "response.create"}
            if extra_fields:
                payload.update(extra_fields)
            await server_ws.send_json(payload)

    async def _send_timing(
        self, client_ws: web.WebSocketResponse, stage: str, label: str, **meta
    ):
        """Send a debug timing event to the client."""
        try:
            await client_ws.send_json(
                {
                    "type": "extension.debug_timing",
                    "stage": stage,
                    "label": label,
                    "server_ts": time.time(),
                    "meta": meta,
                }
            )
        except Exception:
            pass  # Best-effort, don't break the pipeline

    @staticmethod
    async def _run_tool(tool: Tool, name: str, args: dict) -> ToolResult:
        """A failed tool becomes an error result, so the model still answers the user."""
        try:
            return await tool.target(args)
        except Exception as exc:
            logger.warning("Realtime tool %s failed: %s", name, type(exc).__name__)
            if name != "search_public_context":
                error = f"{name} is unavailable right now"
            elif isinstance(exc, ValueError):
                error = str(exc)
            else:
                error = "Public sources are unavailable. Tell the user and do not infer missing information."
            return ToolResult({"error": error}, ToolResultDirection.TO_SERVER)

    async def _handle_tool_call_bg(
        self,
        server_ws: web.WebSocketResponse,
        client_ws: web.WebSocketResponse,
        item: dict,
        tool: Tool,
        args_str: str,
        tool_call: RTToolCall,
        acknowledged: bool = False,
    ):
        """Handle tool call in background so the message loop stays unblocked.

        This allows response.done to fire naturally before we send new requests,
        preventing conversation_already_has_active_response errors.
        """
        try:
            await self._handle_tool_call_inner(
                server_ws, client_ws, item, tool, args_str, tool_call, acknowledged
            )
        except Exception as e:
            logger.exception(f"Background tool call failed: {e}")
            # Even if the tool call failed, clear pending tools so we don't deadlock
            self._tools_pending.clear()

    async def _handle_tool_call_inner(
        self,
        server_ws: web.WebSocketResponse,
        client_ws: web.WebSocketResponse,
        item: dict,
        tool: Tool,
        args_str: str,
        tool_call: RTToolCall,
        acknowledged: bool = False,
    ):
        """Inner implementation of tool call handling."""
        args = json.loads(args_str)

        # Start tool execution immediately (runs in parallel with continuation speech)
        tool_start = time.time()
        await self._send_timing(
            client_ws,
            "tool-start",
            f"Tool '{item['name']}' executing",
            tool=item["name"],
        )
        tool_task = asyncio.ensure_future(self._run_tool(tool, item["name"], args))

        # Wait for the function-call response to finish
        try:
            await asyncio.wait_for(self._response_idle.wait(), timeout=15.0)
        except TimeoutError:
            logger.warning("Timeout waiting for function-call response to finish")

        # Continuation: model says "Let me check..." while tool runs, unless it already
        # spoke before the call (a second response would answer twice) or the tool is
        # display-only: with the search result in hand, 2.1 answers in full instead.
        if not acknowledged and item["name"] not in SILENT_TOOLS:
            await server_ws.send_json(
                {
                    "type": "conversation.item.create",
                    "item": {
                        "type": "message",
                        "role": "system",
                        "content": [
                            {
                                "type": "input_text",
                                "text": "Say a brief natural acknowledgment to the user (e.g. « Je vérifie ça pour vous… » or « Un instant, s'il vous plaît… ») in French, or in the language the customer clearly speaks. Keep it under 10 words.",
                            }
                        ],
                    },
                }
            )
            await self._create_response_when_idle(
                server_ws, {"response": {"tools": []}}
            )

        # Wait for tool result (failures are already turned into results by _run_tool)
        result = await tool_task
        tool_duration = time.time() - tool_start
        await self._send_timing(
            client_ws,
            "tool-done",
            f"Tool '{item['name']}' done ({tool_duration:.1f}s)",
            tool=item["name"],
            duration_ms=int(tool_duration * 1000),
        )

        # Trace tool call for telemetry + App Insights (voice pipeline child span)
        try:
            with trace_voice_pipeline_tool_call(
                item["name"], args, parent_context=self._session_ctx
            ):
                trace_tool_call(
                    tool_name=item["name"],
                    args=args,
                    duration=tool_duration,
                    response=result.to_text()[:500] if result else None,
                    response_size=len(result.to_text().encode("utf-8"))
                    if result
                    else 0,
                )
            logger.info(
                f"\U0001f527 Tool '{item['name']}' completed in {tool_duration:.3f}s"
            )
        except Exception as trace_err:
            logger.warning(f"Telemetry trace failed: {trace_err}")

        if conversation_logger:
            conversation_logger.log_tool_call(
                tool_name=item["name"],
                args=args,
                response=result.to_text(),
                duration=tool_duration,
            )

        # Wait for continuation response to finish before sending tool result
        try:
            await asyncio.wait_for(self._response_idle.wait(), timeout=15.0)
        except TimeoutError:
            logger.warning("Timeout waiting for continuation response to finish")

        # Now safe to send tool result and trigger final response
        self._tools_pending.pop(item["call_id"], None)
        await server_ws.send_json(
            {
                "type": "conversation.item.create",
                "item": {
                    "type": "function_call_output",
                    "call_id": item["call_id"],
                    "output": result.to_text()
                    if result.destination == ToolResultDirection.TO_SERVER
                    or item["name"] == "search_public_context"
                    else "",
                },
            }
        )
        if result.destination == ToolResultDirection.TO_CLIENT:
            await client_ws.send_json(
                {
                    "type": "extension.middle_tier_tool_response",
                    "previous_item_id": tool_call.previous_id,
                    "tool_name": item["name"],
                    "tool_result": result.to_text(),
                }
            )

        # Final response: model generates full answer with tool results. A display-only
        # tool called after the spoken answer (2.1) needs none, or the answer is repeated.
        if not (acknowledged and item["name"] in SILENT_TOOLS):
            await self._create_response_when_idle(server_ws)

    async def _process_message_to_client(
        self,
        msg: str,
        client_ws: web.WebSocketResponse,
        server_ws: web.WebSocketResponse,
    ) -> str | None:
        message = json.loads(msg.data)
        updated_message = msg.data
        if message is not None:
            match message["type"]:
                case "response.created":
                    # Server-started responses (VAD) must also close the gate, otherwise
                    # their late response.done reopens it during the next response.
                    self._response_idle.clear()
                    self._response_spoke = False
                    # Track the active response ID
                    if "response" in message:
                        self._current_response_id = message["response"].get("id")
                        self._response_start_time = time.time()
                        self._first_token_sent = False
                        logger.info(f"Response started: {self._current_response_id}")
                        await self._send_timing(
                            client_ws,
                            "response-created",
                            "Model generating response",
                            response_id=self._current_response_id,
                        )
                        # Start a telemetry span for this response
                        try:
                            self._response_span_cm = trace_voice_pipeline_response(
                                self._current_response_id,
                                parent_context=self._session_ctx,
                            )
                            self._response_span = self._response_span_cm.__enter__()
                        except Exception:
                            self._response_span = None

                case "session.created":
                    session = message["session"]
                    # Start conversation logging session
                    if conversation_logger:
                        session_id = f"rtmt_{id(client_ws)}_{int(asyncio.get_event_loop().time())}"
                        self._current_session_id = conversation_logger.start_session(
                            session_id
                        )
                        logger.info(
                            f"Started conversation logging for session: {self._current_session_id}"
                        )

                    # Hide the instructions and tools from the browser; transcription,
                    # voice and turn detection are set by _realtime_session().
                    session["instructions"] = ""
                    session["tools"] = []
                    session["tool_choice"] = "none"
                    updated_message = json.dumps(message)

                case "response.output_item.added":
                    if "item" in message and message["item"]["type"] == "function_call":
                        updated_message = None

                case "conversation.item.created" | "conversation.item.added":
                    if "item" in message and message["item"]["type"] == "function_call":
                        item = message["item"]
                        if item["call_id"] not in self._tools_pending:
                            self._tools_pending[item["call_id"]] = RTToolCall(
                                item["call_id"], message["previous_item_id"]
                            )
                        updated_message = None
                    elif (
                        "item" in message
                        and message["item"]["type"] == "function_call_output"
                    ):
                        updated_message = None

                case "response.function_call_arguments.delta":
                    updated_message = None

                case "response.function_call_arguments.done":
                    updated_message = None

                case "response.output_item.done":
                    if "item" in message and message["item"]["type"] == "function_call":
                        item = message["item"]
                        call_id = message["item"]["call_id"]
                        tool_call = self._tools_pending.get(call_id)
                        if not tool_call:
                            tool_call = RTToolCall(
                                call_id, message.get("previous_item_id", "")
                            )
                            self._tools_pending[call_id] = tool_call
                        tool = self.tools[item["name"]]
                        args = item["arguments"]

                        # Schedule as background task — unblocks message loop
                        # so response.done can fire and set _response_idle
                        asyncio.create_task(
                            self._handle_tool_call_bg(
                                server_ws,
                                client_ws,
                                item,
                                tool,
                                args,
                                tool_call,
                                acknowledged=self._response_spoke,
                            )
                        )
                        updated_message = None

                case "response.done":
                    calls = [
                        item
                        for item in message.get("response", {}).get("output", [])
                        if item.get("type") == "function_call"
                    ]
                    # A display-only call after the spoken answer gets no follow-up response.
                    silent = self._response_spoke and all(
                        call["name"] in SILENT_TOOLS for call in calls
                    )
                    own_calls = {call["call_id"] for call in calls}
                    response_has_pending_tools = bool(
                        (calls and not silent)
                        or any(c not in own_calls for c in self._tools_pending)
                    )
                    # Mark response as idle — allows next response.create()
                    self._current_response_id = None
                    self._response_idle.set()
                    await self._send_timing(
                        client_ws, "response-done", "Model response complete"
                    )
                    # Close the telemetry response span
                    if self._response_span is not None:
                        try:
                            self._response_span_cm.__exit__(None, None, None)
                        except Exception:
                            pass
                        self._response_span = None

                    # Log assistant response when complete
                    if conversation_logger and self._assistant_response_buffer.strip():
                        conversation_logger.log_assistant_message(
                            response=self._assistant_response_buffer.strip(),
                            model_used=self.model or self.deployment,
                            metadata={"session_id": self._current_session_id},
                        )
                        self._assistant_response_buffer = ""

                    # Note: tool pending response.create is handled by _handle_tool_call_bg
                    if "response" in message:
                        message["response"]["extension_tool_pending"] = (
                            response_has_pending_tools
                        )
                        # Process from the end to the beginning to avoid index issues when removing items
                        outputs = message["response"]["output"]
                        for i in range(len(outputs) - 1, -1, -1):
                            if outputs[i]["type"] == "function_call":
                                outputs.pop(i)
                        updated_message = json.dumps(message)

                # Add handlers for transcript logging
                case "conversation.item.input_audio_transcription.completed":
                    # Log user transcript when completed
                    if (
                        conversation_logger
                        and "transcript" in message
                        and message["transcript"].strip()
                    ):
                        conversation_logger.log_user_message(
                            transcript=message["transcript"].strip(),
                            metadata={
                                "session_id": self._current_session_id,
                                "item_id": message.get("item_id"),
                            },
                        )

                case "response.output_audio_transcript.delta":
                    # Buffer assistant audio transcript
                    if "delta" in message:
                        self._response_spoke |= bool(message["delta"].strip())
                        if not self._assistant_response_buffer:
                            # First token — send timing event + check latency for region suggestion
                            await self._send_timing(
                                client_ws, "first-token", "First audio transcript token"
                            )
                            if (
                                not self._first_token_sent
                                and self._response_start_time > 0
                            ):
                                self._first_token_sent = True
                                latency_ms = round(
                                    (time.time() - self._response_start_time) * 1000
                                )
                                if (
                                    latency_ms > self._slow_threshold_ms
                                    and hasattr(self, "_app_rt_regions")
                                    and len(self._app_rt_regions) > 1
                                ):
                                    others = [
                                        r
                                        for r in self._app_rt_regions
                                        if r != self._app_active_region
                                    ]
                                    if others:
                                        try:
                                            await client_ws.send_json(
                                                {
                                                    "type": "extension.region_slow",
                                                    "latency_ms": latency_ms,
                                                    "threshold_ms": self._slow_threshold_ms,
                                                    "current_region": self._app_active_region,
                                                    "suggested_region": others[0],
                                                }
                                            )
                                        except Exception:
                                            pass
                        self._assistant_response_buffer += message["delta"]

                case "response.output_text.delta":
                    # Buffer assistant text response
                    if "delta" in message:
                        self._response_spoke |= bool(message["delta"].strip())
                        self._assistant_response_buffer += message["delta"]

        return updated_message

    async def _process_message_to_server(
        self, msg: str, ws: web.WebSocketResponse
    ) -> str | None:
        message = json.loads(msg.data)
        updated_message = msg.data
        if message is not None:
            match message["type"]:
                case "session.update":
                    message["session"] = self._realtime_session(message["session"])
                    logger.info(
                        "Session update - tool_choice: %s, tools: %s, modalities: %s",
                        message["session"]["tool_choice"],
                        [tool["name"] for tool in message["session"]["tools"]],
                        message["session"]["output_modalities"],
                    )
                    updated_message = json.dumps(message)

                case "mute":
                    # Mute protocol: clear audio buffer to prevent false triggers
                    logger.info("\U0001f507 User muted — clearing input audio buffer")
                    await ws.send_json({"type": "input_audio_buffer.clear"})
                    updated_message = None  # Don't forward to OpenAI

                case "unmute":
                    logger.info("\U0001f50a User unmuted")
                    updated_message = None  # Don't forward to OpenAI

        return updated_message

    async def _forward_messages(self, ws: web.WebSocketResponse):
        session_id = f"rtmt_{id(ws)}_{int(time.time())}"
        with trace_voice_pipeline_session(session_id) as (session_span, session_ctx):
            self._session_span = session_span
            self._session_ctx = session_ctx
            await self._forward_messages_inner(ws)
            if session_span is not None:
                session_span.set_attribute("voice_pipeline.deployment", self.deployment)
                session_span.set_attribute(
                    "voice_pipeline.voice", self.voice_choice or "default"
                )

    async def _forward_messages_inner(self, ws: web.WebSocketResponse):
        async with aiohttp.ClientSession(base_url=self.endpoint) as session:
            # GA endpoint: the preview path (/openai/realtime?api-version=...) was retired
            # on April 30, 2026 and now fails with realtime_beta_access_required.
            ws_path = "/openai/v1/realtime"
            params = {"model": self.deployment}
            headers = {}
            if "x-ms-client-request-id" in ws.headers:
                headers["x-ms-client-request-id"] = ws.headers["x-ms-client-request-id"]
            if self.key is not None:
                headers["api-key"] = self.key
            else:
                headers["Authorization"] = f"Bearer {self._token_provider()}"
            logger.info(
                f"Connecting to Realtime API: {ws_path} endpoint={self.endpoint}"
            )
            try:
                _connect_start = time.time()
                target_ws = await session.ws_connect(
                    ws_path, headers=headers, params=params
                )
                self._stats["connect_ms"] = round((time.time() - _connect_start) * 1000)
                logger.info(
                    f"Realtime WS connected in {self.last_connect_latency_ms}ms"
                )
            except Exception as e:
                logger.error(
                    f"Failed to connect to Realtime API: {type(e).__name__}: {e}"
                )
                if self._session_span is not None:
                    self._session_span.set_attribute("error.type", type(e).__name__)
                await ws.close(
                    code=1011, message=b"Failed to connect to upstream Realtime API"
                )
                return

            try:

                async def from_client_to_server():
                    async for msg in ws:
                        if msg.type == aiohttp.WSMsgType.TEXT:
                            # Fast-path: audio append messages are forwarded without JSON parsing
                            if (
                                msg.data
                                and '"input_audio_buffer.append"' in msg.data[:60]
                            ):
                                await target_ws.send_str(msg.data)
                                continue
                            new_msg = await self._process_message_to_server(msg, ws)
                            if new_msg is not None:
                                await target_ws.send_str(new_msg)
                        else:
                            print("Error: unexpected message type:", msg.type)

                    # Means it is gracefully closed by the client then time to close the target_ws
                    if target_ws:
                        print("Closing OpenAI's realtime socket connection.")
                        await target_ws.close()

                async def from_server_to_client():
                    async for msg in target_ws:
                        if msg.type == aiohttp.WSMsgType.TEXT:
                            new_msg = await self._process_message_to_client(
                                msg, ws, target_ws
                            )
                            if new_msg is not None:
                                await ws.send_str(new_msg)
                        else:
                            print("Error: unexpected message type:", msg.type)

                await asyncio.gather(from_client_to_server(), from_server_to_client())
            except ConnectionResetError:
                # Ignore the errors resulting from the client disconnecting the socket
                pass
            finally:
                if not target_ws.closed:
                    await target_ws.close()

    async def _websocket_handler(self, request: web.Request):
        ws = web.WebSocketResponse()
        await ws.prepare(request)
        connection = self._new_connection(
            proactive_selling=wants_proactive_persona(request.query.get("persona"))
        )
        await connection._forward_messages(ws)
        return ws

    def attach_to_app(self, app, path):
        app.router.add_get(path, self._websocket_handler)
