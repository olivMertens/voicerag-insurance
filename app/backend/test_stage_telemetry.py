import pytest
from opentelemetry import trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from telemetry import record_stage, stage_budget_ms, trace_stage

exporter = InMemorySpanExporter()
provider = TracerProvider()
provider.add_span_processor(SimpleSpanProcessor(exporter))
trace.set_tracer_provider(provider)


def test_trace_stage_marks_failures_and_flags_slow_stages():
    exporter.clear()
    with pytest.raises(RuntimeError):
        with trace_stage("voice_live.tool.lookup") as timing:
            raise RuntimeError("down")
    slow = record_stage("voice_live.first_audio", 4000)

    assert timing.event()["status"] == "error"
    assert len(timing.trace_id) == 32
    assert slow.event() | {"trace_id": ""} == {
        "type": "extension.trace",
        "stage": "voice_live.first_audio",
        "duration_ms": 4000,
        "budget_ms": stage_budget_ms("voice_live.first_audio"),
        "status": "ok",
        "trace_id": "",
    }
    spans = {span.name: span for span in exporter.get_finished_spans()}
    assert spans["voice_live.tool.lookup"].status.status_code.name == "ERROR"
    assert spans["voice_live.first_audio"].attributes["myrtille.slow"] is True
    first_audio = spans["voice_live.first_audio"]
    assert (first_audio.end_time - first_audio.start_time) // 1_000_000 == 4000
