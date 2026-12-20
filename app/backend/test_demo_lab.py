import asyncio
import json
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock

import httpx
import pytest
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from azure.core.credentials import AzureKeyCredential
from webiq.types import SearchAutoEvidenceResponse

from rtmt import RTMiddleTier, RTToolCall, Tool, ToolResult, ToolResultDirection
from tools import demo_lab


@pytest.mark.asyncio
async def test_public_sources_excludes_misleading_hosts_and_mixed_passages(monkeypatch):
    response = SearchAutoEvidenceResponse.model_validate(
        {
            "results": [
                {
                    "evidence": {"type": "text", "content": "Mixed passage"},
                    "citations": [
                        {"url": "https://vigicrues.gouv.fr/", "title": "Vigicrues"},
                        {
                            "url": "https://vigicrues.gouv.fr.example.com/",
                            "title": "Imposter",
                        },
                        {
                            "url": "https://user@meteofrance.com/",
                            "title": "Embedded user",
                        },
                    ],
                },
                {
                    "evidence": {"type": "text", "content": "Official bulletin"},
                    "citations": [
                        {
                            "url": "https://vigilance.meteofrance.com/",
                            "title": "Météo-France",
                        }
                    ],
                },
            ],
        }
    )
    search = AsyncMock(return_value=response)

    @asynccontextmanager
    async def client(*, api_key):
        assert api_key == "test-key"
        yield type("Client", (), {"auto": type("Auto", (), {"search": search})()})()

    monkeypatch.setattr(demo_lab, "WebIQAsyncClient", client)
    sources = await demo_lab._public_sources("test-key", "Lyon", "69", "flood", None)
    assert [(source["host"], source["excerpt"]) for source in sources] == [
        ("vigicrues.gouv.fr", ""),
        ("vigilance.meteofrance.com", "Official bulletin"),
    ]
    assert "Lyon" in search.await_args.args[0]
    assert "69" in search.await_args.args[0]
    assert search.await_args.kwargs["response_filter"] == ["web", "news"]


@pytest.mark.asyncio
async def test_public_lookup_only_sends_allowlisted_query_parameters(monkeypatch):
    monkeypatch.setenv("WEBIQ_API_KEY", "test-key")
    lookup = AsyncMock(return_value=[])
    monkeypatch.setattr(demo_lab, "_public_sources", lookup)
    app = web.Application()
    tool = demo_lab.attach_demo_lab(app)
    for args in (
        {"city": "Lyon private address", "topic": "weather"},
        {"city": "lyon", "topic": "private question"},
        {"city": "lyon", "topic": "agency"},
        {"city": "lyon", "topic": "weather", "date": "2026-02-30"},
        {"city": "lyon", "topic": "weather", "date": "private"},
    ):
        with pytest.raises(ValueError):
            await tool.target(args)
    lookup.assert_not_awaited()
    result = await tool.target(
        {
            "city": "creteil",
            "topic": "flood",
            "date": "2026-12-19",
            "private": "do not forward",
        }
    )
    assert '"sources": []' in result.to_text()
    lookup.assert_awaited_once_with("test-key", "Créteil", "94", "flood", "2026-12-19")
    async with TestClient(TestServer(app)) as client:
        assert (
            await client.post("/api/demo-lab/public-sources/lyon", json={})
        ).status == 404


@pytest.mark.asyncio
async def test_weather_search_limits_sources_and_includes_requested_date(monkeypatch):
    response = SearchAutoEvidenceResponse.model_validate(
        {
            "results": [
                {
                    "evidence": {"type": "text", "content": "Bulletin"},
                    "citations": [
                        {
                            "url": "https://vigilance.meteofrance.fr/lyon",
                            "title": "Vigilance",
                        }
                    ],
                },
                {
                    "evidence": {"type": "text", "content": "Unofficial"},
                    "citations": [
                        {
                            "url": "https://meteofrance.fr.example.com/",
                            "title": "Imposter",
                        }
                    ],
                },
            ]
        }
    )
    search = AsyncMock(return_value=response)

    @asynccontextmanager
    async def client(*, api_key):
        yield type("Client", (), {"auto": type("Auto", (), {"search": search})()})()

    monkeypatch.setattr(demo_lab, "WebIQAsyncClient", client)
    sources = await demo_lab._public_sources(
        "test-key", "Lyon", "69", "weather", "2026-12-19"
    )
    assert [source["host"] for source in sources] == ["vigilance.meteofrance.fr"]
    assert "2026-12-19" in search.await_args.args[0]
    assert "Lyon" in search.await_args.args[0]


def test_communes_are_resolved_without_a_demo_city_list():
    assert demo_lab._resolve_city("Saint Etienne", None) == ("Saint-Étienne", "42")
    assert demo_lab._resolve_city("Mouans-Sartoux", None) == ("Mouans-Sartoux", "06")
    assert demo_lab._resolve_city("saint-martin", "32") == ("Saint-Martin", "32")
    with pytest.raises(ValueError, match="department"):
        demo_lab._resolve_city("Saint-Martin", None)
    with pytest.raises(ValueError, match="not found"):
        demo_lab._resolve_city("12 rue des Lilas 94000 Créteil", None)
    with pytest.raises(ValueError, match="not found"):
        demo_lab._resolve_city("Créteil", "33")


@pytest.mark.asyncio
async def test_public_lookup_accepts_a_commune_outside_previous_demo_list(monkeypatch):
    monkeypatch.setenv("WEBIQ_API_KEY", "test-key")
    lookup = AsyncMock(return_value=[])
    monkeypatch.setattr(demo_lab, "_public_sources", lookup)
    tool = demo_lab.attach_demo_lab(web.Application())
    await tool.target({"city": "Mouans Sartoux", "topic": "weather"})
    lookup.assert_awaited_once_with("test-key", "Mouans-Sartoux", "06", "weather", None)
    lookup.reset_mock()
    with pytest.raises(ValueError, match="department"):
        await tool.target({"city": "Saint-Martin", "topic": "weather"})
    lookup.assert_not_awaited()


@pytest.mark.asyncio
async def test_realtime_delivers_public_context_to_model_and_client():
    payload = '{"city":"Lyon","topic":"weather","date":null,"sources":[]}'
    tool = Tool(
        schema={},
        target=AsyncMock(
            return_value=ToolResult(payload, ToolResultDirection.TO_CLIENT)
        ),
    )
    rtmt = RTMiddleTier(
        endpoint="https://example.test",
        deployment="test",
        credentials=AzureKeyCredential("test"),
    )
    rtmt._create_response_when_idle = AsyncMock()
    server, client = AsyncMock(), AsyncMock()
    await rtmt._handle_tool_call_inner(
        server,
        client,
        {"name": "search_public_context", "call_id": "c1"},
        tool,
        '{"city":"lyon","topic":"weather"}',
        RTToolCall("c1", "previous"),
    )
    sent = [call.args[0] for call in server.send_json.await_args_list]
    assert any(message.get("item", {}).get("output") == payload for message in sent)
    assert any(
        call.args[0].get("tool_result") == payload
        for call in client.send_json.await_args_list
    )


@pytest.mark.asyncio
async def test_realtime_reports_public_lookup_failure_to_model():
    tool = Tool(schema={}, target=AsyncMock(side_effect=TimeoutError()))
    rtmt = RTMiddleTier(
        endpoint="https://example.test",
        deployment="test",
        credentials=AzureKeyCredential("test"),
    )
    rtmt._create_response_when_idle = AsyncMock()
    server, client = AsyncMock(), AsyncMock()
    await rtmt._handle_tool_call_inner(
        server,
        client,
        {"name": "search_public_context", "call_id": "c1"},
        tool,
        '{"city":"lyon","topic":"weather"}',
        RTToolCall("c1", "previous"),
    )
    assert any(
        "Public sources are unavailable" in message.get("item", {}).get("output", "")
        for message in (call.args[0] for call in server.send_json.await_args_list)
    )


@pytest.mark.asyncio
async def test_simultaneous_public_lookups_wait_for_a_slot_instead_of_failing(
    monkeypatch,
):
    monkeypatch.setenv("WEBIQ_API_KEY", "test-key")
    release, running, peak = asyncio.Event(), 0, 0

    async def slow_lookup(*_args):
        nonlocal running, peak
        running += 1
        peak = max(peak, running)
        await release.wait()
        running -= 1
        return []

    monkeypatch.setattr(demo_lab, "_public_sources", slow_lookup)
    tool = demo_lab.attach_demo_lab(web.Application())
    calls = [
        asyncio.create_task(tool.target({"city": "Lyon", "topic": topic}))
        for topic in ("weather", "flood", "weather", "flood")
    ]
    await asyncio.sleep(0.05)
    assert peak == demo_lab.MAX_CONCURRENT_LOOKUPS
    release.set()
    results = await asyncio.gather(*calls)
    assert all('"sources": []' in result.to_text() for result in results)


@pytest.mark.asyncio
async def test_public_lookup_says_when_the_searches_found_nothing(monkeypatch):
    monkeypatch.setenv("WEBIQ_API_KEY", "test-key")
    found = [{"url": "https://vigicrues.gouv.fr/", "host": "vigicrues.gouv.fr"}]
    lookup = AsyncMock(side_effect=[[], found])
    monkeypatch.setattr(demo_lab, "_public_sources", lookup)
    tool = demo_lab.attach_demo_lab(web.Application())
    empty = json.loads(
        (await tool.target({"city": "Lyon", "topic": "weather"})).to_text()
    )
    assert empty["sources"] == []
    assert "returned nothing" in empty["note"]
    full = json.loads((await tool.target({"city": "Lyon", "topic": "flood"})).to_text())
    assert full["sources"] == found
    assert "note" not in full


@pytest.mark.asyncio
@pytest.mark.parametrize("failure", [TimeoutError(), httpx.ConnectError("down")])
async def test_failed_public_lookup_tells_the_model_what_to_say(monkeypatch, failure):
    monkeypatch.setenv("WEBIQ_API_KEY", "test-key")
    monkeypatch.setattr(demo_lab, "_public_sources", AsyncMock(side_effect=failure))
    tool = demo_lab.attach_demo_lab(web.Application())
    with pytest.raises(
        demo_lab.PublicLookupUnavailable, match="could not be completed"
    ):
        await tool.target({"city": "Lyon", "topic": "weather"})


@pytest.mark.parametrize(
    ("url", "kept"),
    [
        ("https://vigilance.meteofrance.fr/", True),
        ("https://meteofrance.com/previsions-meteo-france/lyon", True),
        ("https://meteofrance.fr.example.com/", False),
    ],
)
def test_official_weather_hosts_include_the_meteo_france_vigilance_site(url, kept):
    host = demo_lab._official_host(url, demo_lab.TOPICS["weather"][1])
    assert bool(host) is kept
