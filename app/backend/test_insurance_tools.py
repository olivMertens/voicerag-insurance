import asyncio
import json
import socket
import threading
import time
from datetime import date
from pathlib import Path

import pytest

from data.load_data import get_policies_data
from tools import insurance
from tools.mcp_client import McpClient

pytest.importorskip(
    "fastapi", reason="Install app/api/requirements.txt for demo API tests"
)
pytest.importorskip("mcp", reason="Install app/api/requirements.txt for demo API tests")
uvicorn = pytest.importorskip("uvicorn")


@pytest.fixture(scope="module")
def mcp_url():
    import sys

    api_dir = Path(__file__).resolve().parents[1] / "api"
    sys.path.insert(0, str(api_dir))
    from main import app

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    server = uvicorn.Server(
        uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning")
    )
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    deadline = time.time() + 15
    while not server.started:
        assert time.time() < deadline, "demo API did not start"
        time.sleep(0.05)
    yield f"http://127.0.0.1:{port}/mcp"
    server.should_exit = True
    thread.join(timeout=10)


@pytest.fixture
def demo_mcp(monkeypatch, mcp_url):
    monkeypatch.delenv("AZURE_API_ENDPOINT", raising=False)
    monkeypatch.setenv("INSURANCE_MCP_URL", mcp_url)


async def test_official_mcp_client_lists_and_calls_demo_tools(mcp_url):
    from mcp import Client

    async with Client(mcp_url) as client:
        tools = {tool.name for tool in (await client.list_tools()).tools}
        result = await client.call_tool("get_claims", {"claim_number": "CLAIM-001"})

    assert tools == {
        "get_policies",
        "get_claims",
        "get_real_policies",
        "get_agencies",
        "get_contact_info",
    }
    assert not result.is_error
    assert [row["id"] for row in json.loads(result.content[0].text)["claims"]] == [
        "CLAIM-001"
    ]


async def test_mcp_rejects_unknown_host(mcp_url):
    import httpx

    async with httpx.AsyncClient() as client:
        response = await client.post(
            mcp_url,
            headers={
                "Host": "attacker.example",
                "Accept": "application/json, text/event-stream",
            },
            json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
        )
    assert response.status_code == 421


async def test_backend_client_reports_tool_errors(mcp_url):
    client = McpClient(mcp_url)
    assert len(await client.list_tools()) == 5
    with pytest.raises(Exception, match="get_unknown"):
        await client.call_tool("get_unknown", {})


async def test_policy_lookup_filters_by_full_name(demo_mcp):
    matched = json.loads(
        (await insurance._policy_tool({"name": "Jean Dupont"})).to_text()
    )
    assert {row["policy"] for row in matched["policies"]["policies"]} == {
        "CONTOSO-AUTO-001",
        "CONTOSO-HAB-011",
    }

    missing = json.loads((await insurance._policy_tool({"name": "No Match"})).to_text())
    assert missing == {"policies": {"policies": []}}


async def test_type_filters_accept_one_word_of_the_type(demo_mcp):
    life = json.loads(
        (
            await insurance._policy_tool({"name": "Pierre Leroy", "policy_type": "vie"})
        ).to_text()
    )
    assert [row["policy"] for row in life["policies"]["policies"]] == [
        "CONTOSO-VIE-003"
    ]

    glass = json.loads(
        (await insurance._claims_tool({"claim_type": "glace"})).to_text()
    )
    assert "CLAIM-004" in {row["id"] for row in glass["claims"]["claims"]}


def test_demo_policy_dates_stay_consistent_with_active_status():
    today = date.today()
    policies = get_policies_data()

    assert policies
    for policy in policies:
        assert date.fromisoformat(policy["start_date"]) < today
        assert date.fromisoformat(policy["end_date"]) > today


async def test_other_demo_tools_go_through_mcp(demo_mcp):
    claims = json.loads(
        (await insurance._claims_tool({"policy_number": "CONTOSO-AUTO-001"})).to_text()
    )
    assert [row["id"] for row in claims["claims"]["claims"]] == ["CLAIM-001"]
    assert (
        claims["__CALL_HISTORY_METADATA__"][0]["call_history"][0]["call_id"]
        == "CALL-001-001"
    )

    policies = json.loads(
        (
            await insurance._real_policy_tool(
                {
                    "holder_name": "Jean Dupont",
                    "status": "active",
                    "policy_type": "Auto",
                }
            )
        ).to_text()
    )
    assert [row["policy"] for row in policies["real_policies"]["policies"]] == [
        "CONTOSO-AUTO-001"
    ]

    agencies = json.loads((await insurance._agency_tool({"city": "Lyon"})).to_text())
    assert [row["city"] for row in agencies["agencies"]["agencies"]] == ["Lyon"]

    contacts = json.loads(
        (
            await insurance._contact_tool(
                {"company": "CONTOSO", "service_type": "claims"}
            )
        ).to_text()
    )
    assert set(contacts["contact_info"]["contact_info"]["CONTOSO"]) == {"claims"}


async def test_concurrent_tool_calls_succeed(demo_mcp):
    results = await asyncio.gather(
        *[insurance._agency_tool({"city": "Lyon"}) for _ in range(5)]
    )
    assert all(json.loads(r.to_text())["agencies"]["agencies"] for r in results)


async def test_missing_configuration_returns_tool_error(monkeypatch):
    monkeypatch.delenv("INSURANCE_MCP_URL", raising=False)
    monkeypatch.delenv("AZURE_API_ENDPOINT", raising=False)
    result = json.loads((await insurance._agency_tool({"city": "Lyon"})).to_text())
    assert result["agencies"] == [] and "INSURANCE_MCP_URL" in result["error"]
