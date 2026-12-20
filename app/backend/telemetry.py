"""
Azure Monitor OpenTelemetry configuration for tracking tool calls and model usage
Compatible with Application Insights and Microsoft Foundry
"""

import asyncio
import json
import logging
import os
import time
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Any

from opentelemetry import metrics, trace
from opentelemetry.trace import Span
from opentelemetry.trace.status import Status, StatusCode

# Global telemetry data storage
_tool_calls: list[dict[str, Any]] = []
_model_calls: list[dict[str, Any]] = []
_azure_monitor_configured: bool = False

logger = logging.getLogger("telemetry")

# One histogram for every timed stage: chart p50/p95 per `stage` in App Insights customMetrics.
_stage_duration = metrics.get_meter("contoso_voice_assistant").create_histogram(
    "myrtille.stage.duration",
    unit="ms",
    description="Duration of voice, tool and MCP stages",
)

# Latency budget per stage prefix (ms). Above budget = slow, above 2x = critical.
STAGE_BUDGETS_MS = {
    "voice_live.session": 24 * 3600 * 1000,
    "voice_live.connect": 1500,
    "voice_live.negotiate": 1500,
    "voice_live.tool": 1000,
    "voice_live.first_audio": 1500,
    "chat.turn": 10000,
    "chat.first_text": 2500,
    "chat.model": 4000,
    "chat.tool": 1000,
    "mcp.": 600,
}


def stage_budget_ms(stage: str) -> int:
    return next(
        (ms for prefix, ms in STAGE_BUDGETS_MS.items() if stage.startswith(prefix)),
        2000,
    )


@dataclass
class StageTiming:
    """Result of a timed stage, ready to be sent to the browser latency toast."""

    stage: str
    span: Span
    duration_ms: int = 0
    status: str = "ok"

    @property
    def trace_id(self) -> str:
        context = self.span.get_span_context()
        return format(context.trace_id, "032x") if context.is_valid else ""

    def fail(self, exc: BaseException) -> None:
        self.status = "error"
        self.span.set_status(Status(StatusCode.ERROR, type(exc).__name__))
        self.span.record_exception(exc)

    def event(self) -> dict[str, Any]:
        return {
            "type": "extension.trace",
            "stage": self.stage,
            "duration_ms": self.duration_ms,
            "budget_ms": stage_budget_ms(self.stage),
            "status": self.status,
            "trace_id": self.trace_id,
        }


def _finish(timing: StageTiming) -> None:
    budget = stage_budget_ms(timing.stage)
    timing.span.set_attributes(
        {
            "myrtille.duration_ms": timing.duration_ms,
            "myrtille.budget_ms": budget,
            "myrtille.slow": timing.duration_ms > budget,
        }
    )
    _stage_duration.record(
        timing.duration_ms, {"stage": timing.stage, "status": timing.status}
    )
    if timing.duration_ms > budget:
        logger.info(
            "Slow stage %s: %d ms (budget %d ms)",
            timing.stage,
            timing.duration_ms,
            budget,
        )


@contextmanager
def trace_stage(stage: str, parent=None, **attributes: Any):
    """Span + latency histogram around a block. Yields a StageTiming."""
    start = time.perf_counter()
    with get_tracer().start_as_current_span(
        stage,
        context=parent,
        attributes=attributes,
        record_exception=False,
        set_status_on_exception=False,
    ) as span:
        timing = StageTiming(stage, span)
        try:
            yield timing
        except asyncio.CancelledError:
            timing.status = "cancelled"
            raise
        except Exception as exc:
            timing.fail(exc)
            raise
        finally:
            timing.duration_ms = round((time.perf_counter() - start) * 1000)
            _finish(timing)


def record_stage(
    stage: str, duration_ms: float, parent=None, status: str = "ok", **attributes: Any
) -> StageTiming:
    """Record a stage measured elsewhere (for example in the browser) as a back-dated span."""
    end = time.time_ns()
    span = get_tracer().start_span(
        stage,
        context=parent,
        start_time=end - int(duration_ms * 1_000_000),
        attributes=attributes,
    )
    timing = StageTiming(stage, span, round(duration_ms), status)
    if status == "error":
        span.set_status(Status(StatusCode.ERROR))
    _finish(timing)
    span.end(end_time=end)
    return timing


def setup_azure_monitor():
    """
    Setup Azure Monitor OpenTelemetry integration with Microsoft Foundry compatibility.
    This should be called once at application startup.
    """
    try:
        from azure.monitor.opentelemetry import configure_azure_monitor

        # Check for connection string or instrumentation key
        connection_string = os.environ.get("APPLICATIONINSIGHTS_CONNECTION_STRING")
        instrumentation_key = os.environ.get("APPINSIGHTS_INSTRUMENTATIONKEY")

        if not connection_string and not instrumentation_key:
            logger.warning(
                "⚠️ No Application Insights connection string or instrumentation key found"
            )
            logger.info(
                "💡 Expected environment variables: APPLICATIONINSIGHTS_CONNECTION_STRING or APPINSIGHTS_INSTRUMENTATIONKEY"
            )
            return False

        # Log which configuration we're using (for debugging)
        if connection_string:
            logger.info(
                f"✅ Using APPLICATIONINSIGHTS_CONNECTION_STRING: {connection_string[:50]}..."
            )
        elif instrumentation_key:
            logger.info(
                f"✅ Using APPINSIGHTS_INSTRUMENTATIONKEY: {instrumentation_key[:10]}..."
            )

        # Configure Azure Monitor with enhanced settings for Microsoft Foundry
        try:
            # In production, sample 25% to reduce cost; dev: 100%
            deployment_env = os.environ.get("RUNNING_IN_PRODUCTION", "false")
            sampling = 0.25 if deployment_env.lower() == "true" else 1.0
            configure_azure_monitor(
                logger_name="insurance_voice_assistant",
                connection_string=connection_string if connection_string else None,
                enable_live_metrics=True,
                sampling_rate=sampling,
            )
            logger.info(f"Sampling rate: {sampling * 100:.0f}%")
            logger.info("✅ Azure Monitor configured successfully")
        except Exception as config_error:
            logger.error(f"❌ Azure Monitor configuration failed: {config_error}")
            return False

        # Try to instrument HTTP libraries for API calls tracing
        try:
            from opentelemetry.instrumentation.requests import RequestsInstrumentor
            from opentelemetry.instrumentation.urllib3 import URLLib3Instrumentor

            RequestsInstrumentor().instrument()
            URLLib3Instrumentor().instrument()

            # Try to instrument httpx if available
            try:
                from opentelemetry.instrumentation.httpx import HTTPXClientInstrumentor

                HTTPXClientInstrumentor().instrument()
            except ImportError:
                pass  # httpx instrumentation not available, skip

            logger.info("✅ HTTP instrumentation enabled")
        except Exception as e:
            logger.warning(f"⚠️ HTTP instrumentation failed: {e}")

        # Set custom resource attributes for Microsoft Foundry
        try:
            from opentelemetry.sdk.resources import Resource

            # Get Microsoft Foundry project information from environment
            ai_foundry_project = os.environ.get(
                "AZURE_AI_FOUNDRY_PROJECT_NAME", "contoso-insurance-assistant"
            )
            ai_foundry_hub = os.environ.get("AZURE_AI_FOUNDRY_HUB_NAME", "")
            deployment_env = os.environ.get("RUNNING_IN_PRODUCTION", "false")

            resource_attributes = {
                "service.name": "contoso-voice-assistant",
                "service.version": "1.0.0",
                "service.namespace": "insurance",
                "deployment.environment": "production"
                if deployment_env.lower() == "true"
                else "development",
                "ai.system": "azure_openai_realtime",
                "ai.foundry.enabled": "true",
            }

            # Add Microsoft Foundry specific attributes if available
            if ai_foundry_project:
                resource_attributes["ai.foundry.project"] = ai_foundry_project
                resource_attributes["ai.foundry.project.name"] = ai_foundry_project

            if ai_foundry_hub:
                resource_attributes["ai.foundry.hub"] = ai_foundry_hub
                resource_attributes["ai.foundry.hub.name"] = ai_foundry_hub

            # Add Azure resource information
            resource_group = os.environ.get("AZURE_RESOURCE_GROUP", "")
            if resource_group:
                resource_attributes["azure.resource_group"] = resource_group

            Resource.create(resource_attributes)
            logger.info(
                f"✅ Microsoft Foundry resource attributes set: {ai_foundry_project}"
            )

        except Exception as e:
            logger.warning(f"⚠️ Resource attributes setup failed: {e}")

        logger.info("✅ Azure Monitor OpenTelemetry configured for Microsoft Foundry")
        global _azure_monitor_configured
        _azure_monitor_configured = True
        return True

    except ImportError as e:
        logger.warning(f"⚠️ Azure Monitor OpenTelemetry not available: {e}")
        logger.info("💡 Install with: pip install azure-monitor-opentelemetry")
        return False
    except Exception as e:
        logger.error(f"❌ Failed to setup Azure Monitor: {e}")
        logger.exception("Full error details:")
        return False


def get_tracer():
    """Get OpenTelemetry tracer for creating spans"""
    return trace.get_tracer("contoso_voice_assistant")


def trace_tool_call(
    tool_name: str,
    args: dict[str, Any],
    duration: float | None = None,
    response: Any | None = None,
    response_size: int | None = None,
):
    """Trace a tool call with Microsoft Foundry semantic conventions"""
    tracer = get_tracer()

    with tracer.start_as_current_span(f"ai_tool.{tool_name}") as span:
        # Set Microsoft Foundry compatible attributes
        span.set_attributes(
            {
                # OpenTelemetry GenAI semantic conventions (2026)
                # https://opentelemetry.io/docs/specs/semconv/gen-ai/
                "gen_ai.system": "az.ai.openai",
                "gen_ai.operation.name": "execute_tool",
                "gen_ai.tool.name": tool_name,
                "gen_ai.tool.type": "function",
                # Legacy / project-specific attributes (kept for back-compat dashboards)
                "operation.name": f"ai_tool.{tool_name}",
                "ai.system": "contoso_voice_assistant",
                "ai.tool.name": tool_name,
                "ai.tool.type": "function",
                # Tool-specific attributes
                "tool.name": tool_name,
                "tool.args": json.dumps(args, default=str)[:1000],  # Limit size
                "component": "ai_tool_execution",
                # Performance metrics
                "span.kind": "internal",
            }
        )

        if duration is not None:
            span.set_attribute("duration_ms", duration * 1000)
            span.set_attribute("ai.tool.duration_ms", duration * 1000)

        # Add response details with Microsoft Foundry conventions
        if response is not None:
            if isinstance(response, dict):
                span.set_attribute("ai.tool.response.type", "dict")
                span.set_attribute("ai.tool.response.keys_count", len(response))

                # Special handling for search results
                if tool_name == "search" and "sources" in response:
                    sources = response.get("sources", [])
                    if isinstance(sources, list):
                        span.set_attribute("search.results.count", len(sources))
                        span.set_attribute("ai.tool.search.results_found", len(sources))

                # Special handling for grounding
                if tool_name == "report_grounding":
                    grounding_info = response.get("grounding_info", {})
                    if isinstance(grounding_info, dict):
                        span.set_attribute(
                            "ai.grounding.confidence",
                            grounding_info.get("confidence_level", "unknown"),
                        )
                        span.set_attribute(
                            "ai.grounding.sources_found",
                            grounding_info.get("found_sources", 0),
                        )
                        span.set_attribute(
                            "ai.grounding.status",
                            grounding_info.get("status", "unknown"),
                        )

                response_preview = json.dumps(response, default=str)[:500]
                span.set_attribute("ai.tool.response.preview", response_preview)

            elif isinstance(response, list):
                span.set_attribute("ai.tool.response.type", "list")
                span.set_attribute("ai.tool.response.length", len(response))
                if response:
                    first_item_preview = json.dumps(response[0], default=str)[:200]
                    span.set_attribute(
                        "ai.tool.response.first_item", first_item_preview
                    )
            else:
                span.set_attribute("ai.tool.response.type", type(response).__name__)
                span.set_attribute("ai.tool.response.preview", str(response)[:500])

        if response_size is not None:
            span.set_attribute("ai.tool.response.size_bytes", response_size)

        # Mark as successful
        span.set_status(Status(StatusCode.OK))

        # Store for UI (fallback if Azure Monitor not available)
        tool_call = {
            "id": f"{span.get_span_context().span_id:016x}",
            "tool_name": tool_name,
            "args": args,
            "response_preview": str(response)[:200] if response is not None else None,
            "timestamp": time.time(),
            "duration": duration,
            "status": "completed" if duration is not None else "running",
            "trace_id": f"{span.get_span_context().trace_id:032x}",
        }
        _tool_calls.append(tool_call)

        # Keep only last 50 calls
        if len(_tool_calls) > 50:
            _tool_calls[:] = _tool_calls[-50:]

        logger.info(
            f"🔧 Tool call traced: {tool_name} (duration: {duration:.3f}s)"
            if duration is not None
            else f"🔧 Tool call started: {tool_name}"
        )
        return span


def trace_model_call(
    model_name: str,
    operation: str,
    tokens_used: int | None = None,
    latency: float | None = None,
    cost: float | None = None,
    prompt: str | None = None,
    response: str | None = None,
):
    """Trace AI model calls with Azure AI Foundry semantic conventions"""
    tracer = get_tracer()

    with tracer.start_as_current_span(f"ai_model.{operation}") as span:
        # Set Azure AI Foundry semantic attributes
        span.set_attributes(
            {
                # Core AI attributes (AI Foundry compatible)
                "ai.system": "azure_openai",
                "ai.model.name": model_name,
                "ai.operation.name": operation,
                "ai.model.provider": "azure",
                "ai.model.type": "chat"
                if "chat" in operation
                else "embedding"
                if "embedding" in operation
                else "completion",
                # Gen AI semantic conventions (OTel GenAI 2026)
                "gen_ai.system": "az.ai.openai",
                "gen_ai.request.model": model_name,
                "gen_ai.operation.name": operation,
                # Standard attributes
                "operation.name": f"ai_model.{operation}",
                "component": "ai_model",
                "span.kind": "client",
            }
        )

        # Usage metrics
        if tokens_used:
            # OTel GenAI 2026 — gen_ai.usage.output_tokens replaces deprecated completion_tokens
            span.set_attribute("gen_ai.usage.output_tokens", tokens_used)
            span.set_attribute(
                "gen_ai.usage.completion_tokens", tokens_used
            )  # legacy compat
            span.set_attribute("ai.model.tokens.total", tokens_used)

        if latency:
            span.set_attribute("duration_ms", latency * 1000)
            span.set_attribute("ai.model.latency_ms", latency * 1000)

        if cost:
            span.set_attribute("gen_ai.usage.cost", cost)
            span.set_attribute("ai.model.cost_usd", cost)

        # Content attributes (with size limits for performance)
        if prompt:
            prompt_preview = prompt[:300]  # First 300 chars
            span.set_attribute("ai.model.prompt.preview", prompt_preview)
            span.set_attribute("ai.model.prompt.length", len(prompt))
            span.set_attribute("gen_ai.prompt.preview", prompt_preview)

        if response:
            response_preview = response[:300]  # First 300 chars
            span.set_attribute("ai.model.completion.preview", response_preview)
            span.set_attribute("ai.model.completion.length", len(response))
            span.set_attribute("gen_ai.completion.preview", response_preview)

        # Mark as successful
        span.set_status(Status(StatusCode.OK))

        # Store for UI (fallback)
        model_call = {
            "id": f"{span.get_span_context().span_id:016x}",
            "model_name": model_name,
            "operation": operation,
            "tokens_used": tokens_used,
            "latency": latency,
            "cost": cost,
            "prompt_preview": prompt[:100] if prompt else None,
            "response_preview": response[:100] if response else None,
            "timestamp": time.time(),
            "status": "completed",
        }
        _model_calls.append(model_call)

        # Keep only last 50 calls
        if len(_model_calls) > 50:
            _model_calls[:] = _model_calls[-50:]

        logger.info(
            f"🤖 Model call traced: {model_name}.{operation} (tokens: {tokens_used}, latency: {latency:.3f}s)"
            if latency
            else f"🤖 Model call: {model_name}.{operation}"
        )
        return span


@contextmanager
def trace_search_operation(query: str, results_count: int, search_type: str = "hybrid"):
    """Context manager that keeps the search span open for enrichment by the caller.

    Usage:
        with trace_search_operation(query, 0, "hybrid") as span:
            # ... do search ...
            span.set_attribute("search.results_count", actual_count)
    """
    tracer = get_tracer()
    with tracer.start_as_current_span(f"ai_search.{search_type}") as span:
        span.set_attributes(
            {
                "ai.system": "azure_ai_search",
                "ai.search.query": query[:200],
                "ai.search.type": search_type,
                "ai.search.results.count": results_count,
                "ai.search.provider": "azure",
                "search.query": query[:200],
                "search.type": search_type,
                "search.results_count": results_count,
                "search.engine": "azure_cognitive_search",
                "operation.name": f"ai_search.{search_type}",
                "component": "azure_search",
                "span.kind": "client",
            }
        )
        try:
            yield span
        except Exception as exc:
            span.set_status(Status(StatusCode.ERROR, str(exc)))
            span.record_exception(exc)
            raise
        else:
            # Enrich quality metrics based on final results_count
            final_count = span.attributes.get("search.results_count", results_count)
            if isinstance(final_count, int):
                if final_count == 0:
                    span.set_attribute("ai.search.quality", "no_results")
                elif final_count <= 2:
                    span.set_attribute("ai.search.quality", "low")
                elif final_count <= 5:
                    span.set_attribute("ai.search.quality", "medium")
                else:
                    span.set_attribute("ai.search.quality", "high")
            span.set_status(Status(StatusCode.OK))
        logger.info(
            f"🔍 Search traced: {search_type} query '{query[:50]}...' -> {results_count} results"
        )


# ---------------------------------------------------------------------------
# Voice pipeline spans — parent/child hierarchy for App Insights / Azure Monitor
# ---------------------------------------------------------------------------


@contextmanager
def trace_voice_pipeline_session(session_id: str):
    """Top-level span that wraps an entire WebSocket voice session.

    Yields ``(span, context)`` so that child spans (response, tool_call)
    can be linked via ``parent_context``.
    """
    tracer = get_tracer()
    with tracer.start_as_current_span("voice_pipeline.session") as span:
        ctx = trace.set_span_in_context(span)
        span.set_attributes(
            {
                "ai.system": "contoso_voice_assistant",
                "voice_pipeline.session_id": session_id,
                "component": "voice_pipeline",
            }
        )
        try:
            yield span, ctx
        except Exception as exc:
            span.set_status(Status(StatusCode.ERROR, str(exc)))
            span.record_exception(exc)
            raise
        else:
            span.set_status(Status(StatusCode.OK))


@contextmanager
def trace_voice_pipeline_response(response_id: str, parent_context=None):
    """Child span for a single model response inside a voice session."""
    tracer = get_tracer()
    with tracer.start_as_current_span(
        "voice_pipeline.response", context=parent_context
    ) as span:
        span.set_attributes(
            {
                "voice_pipeline.response_id": response_id or "unknown",
                "component": "voice_pipeline",
            }
        )
        try:
            yield span
        except Exception as exc:
            span.set_status(Status(StatusCode.ERROR, str(exc)))
            span.record_exception(exc)
            raise
        else:
            span.set_status(Status(StatusCode.OK))


@contextmanager
def trace_voice_pipeline_tool_call(tool_name: str, args: dict, parent_context=None):
    """Child span for a tool call inside a voice response."""
    tracer = get_tracer()
    with tracer.start_as_current_span(
        f"voice_pipeline.tool.{tool_name}", context=parent_context
    ) as span:
        span.set_attributes(
            {
                "ai.tool.name": tool_name,
                "tool.args": json.dumps(args, default=str)[:1000],
                "component": "voice_pipeline",
            }
        )
        try:
            yield span
        except Exception as exc:
            span.set_status(Status(StatusCode.ERROR, str(exc)))
            span.record_exception(exc)
            raise
        else:
            span.set_status(Status(StatusCode.OK))


def get_telemetry_data() -> dict[str, Any]:
    """Get current telemetry data for UI"""
    try:
        ui_limit = int(os.environ.get("TELEMETRY_UI_LIMIT", "50"))
    except ValueError:
        ui_limit = 50
    ui_limit = max(10, min(ui_limit, 200))
    return {
        "tool_calls": _tool_calls[-ui_limit:],
        "model_calls": _model_calls[-ui_limit:],
        "stats": {
            "total_tool_calls": len(_tool_calls),
            "total_model_calls": len(_model_calls),
            "avg_tool_duration": sum(call.get("duration", 0) for call in _tool_calls)
            / len(_tool_calls)
            if _tool_calls
            else 0,
            "avg_model_latency": sum(call.get("latency", 0) for call in _model_calls)
            / len(_model_calls)
            if _model_calls
            else 0,
        },
    }


def verify_telemetry_setup() -> dict[str, Any]:
    """
    Verify telemetry configuration and return diagnostic information.
    This function helps debug telemetry issues.
    """
    diagnostics = {
        "azure_monitor_configured": _azure_monitor_configured,
        "connection_string_found": False,
        "instrumentation_key_found": False,
        "environment_variables": {},
        "ai_foundry_config": {},
        "errors": [],
    }

    try:
        # Check environment variables
        connection_string = os.environ.get("APPLICATIONINSIGHTS_CONNECTION_STRING")
        instrumentation_key = os.environ.get("APPINSIGHTS_INSTRUMENTATIONKEY")

        diagnostics["connection_string_found"] = bool(connection_string)
        diagnostics["instrumentation_key_found"] = bool(instrumentation_key)

        if connection_string:
            # Only show first and last few characters for security
            masked_conn = (
                f"{connection_string[:20]}...{connection_string[-10:]}"
                if len(connection_string) > 30
                else connection_string
            )
            diagnostics["environment_variables"][
                "APPLICATIONINSIGHTS_CONNECTION_STRING"
            ] = masked_conn

        if instrumentation_key:
            masked_key = (
                f"{instrumentation_key[:8]}...{instrumentation_key[-4:]}"
                if len(instrumentation_key) > 12
                else instrumentation_key
            )
            diagnostics["environment_variables"]["APPINSIGHTS_INSTRUMENTATIONKEY"] = (
                masked_key
            )

        # Check AI Foundry configuration
        ai_foundry_vars = [
            "AZURE_AI_FOUNDRY_PROJECT_NAME",
            "AZURE_AI_FOUNDRY_HUB_NAME",
            "AZURE_RESOURCE_GROUP",
            "RUNNING_IN_PRODUCTION",
        ]

        for var in ai_foundry_vars:
            value = os.environ.get(var)
            if value:
                diagnostics["ai_foundry_config"][var] = value

        # Try to import Azure Monitor
        try:
            import importlib.util

            diagnostics["azure_monitor_available"] = (
                importlib.util.find_spec("azure.monitor.opentelemetry") is not None
            )
            if not diagnostics["azure_monitor_available"]:
                raise ImportError("azure.monitor.opentelemetry not found")
        except ImportError as e:
            diagnostics["azure_monitor_available"] = False
            diagnostics["errors"].append(f"Azure Monitor not available: {e}")

        # Check if telemetry is working
        if connection_string or instrumentation_key:
            try:
                # Try to create a test trace
                tracer = get_tracer()
                with tracer.start_as_current_span("telemetry_test") as span:
                    span.set_attribute("test.status", "success")
                    span.set_attribute("test.timestamp", time.time())
                    diagnostics["test_trace_created"] = True
            except Exception as e:
                diagnostics["test_trace_created"] = False
                diagnostics["errors"].append(f"Failed to create test trace: {e}")

        logger.info(
            f"🔍 Telemetry diagnostics completed: {len(diagnostics['errors'])} errors found"
        )

    except Exception as e:
        diagnostics["errors"].append(f"Diagnostic check failed: {e}")

    return diagnostics


# Deprecated: Keep for backward compatibility
class TelemetryCollector:
    """Deprecated: Use module-level functions instead"""

    def __init__(self):
        pass  # No warning needed - we'll remove the calls

    def trace_tool_call(
        self,
        tool_name: str,
        args: dict[str, Any],
        duration: float | None = None,
        response: Any | None = None,
        response_size: int | None = None,
    ):
        return trace_tool_call(tool_name, args, duration, response, response_size)

    def trace_model_call(
        self,
        model_name: str,
        operation: str,
        tokens_used: int | None = None,
        latency: float | None = None,
        cost: float | None = None,
        prompt: str | None = None,
        response: str | None = None,
    ):
        return trace_model_call(
            model_name, operation, tokens_used, latency, cost, prompt, response
        )

    def trace_search_operation(
        self, query: str, results_count: int, search_type: str = "hybrid"
    ):
        return trace_search_operation(query, results_count, search_type)

    def get_telemetry_data(self) -> dict[str, Any]:
        return get_telemetry_data()


# Global telemetry instance for backward compatibility (no duplication)
telemetry = TelemetryCollector()
