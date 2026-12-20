"""Contoso demo customer data tools, served by the demo API's MCP server (/mcp)."""

import logging
import time
from typing import Any

from tools.base import ToolResult, ToolResultDirection
from tools.mcp_client import get_client, insurance_mcp_url

try:
    from telemetry import telemetry
except ImportError:

    class _DummyTelemetry:
        def trace_tool_call(self, *a, **kw):
            pass

    telemetry = _DummyTelemetry()

logger = logging.getLogger("toolingCall")


def _extract_call_history_metadata(data_items):
    """Extract call history information from policies or claims data for UI popup."""
    call_history_metadata = []

    for item in data_items:
        if "call_history" in item and item["call_history"]:
            customer_info = {
                "name": item.get("holder", item.get("name", "")),
                "first_name": item.get("holder_first_name", item.get("first_name", "")),
                "last_name": item.get("holder_last_name", item.get("last_name", "")),
                "policy_number": item.get("policy_number", item.get("policy", "")),
                "customer_id": item.get("id", ""),
            }

            call_history_metadata.append(
                {"customer": customer_info, "call_history": item["call_history"]}
            )

    return call_history_metadata


async def _call_mcp_tool(
    tool_name: str,
    args: Any,
    allowed: tuple[str, ...],
    result_key: str,
    empty: Any,
    history_key: str | None = None,
) -> ToolResult:
    url = insurance_mcp_url()
    if not url:
        error_msg = "Insurance data is not available. Set INSURANCE_MCP_URL or AZURE_API_ENDPOINT."
        logger.error(error_msg)
        return ToolResult(
            {"error": error_msg, result_key: empty}, ToolResultDirection.TO_SERVER
        )

    arguments = {k: args[k] for k in allowed if (args or {}).get(k)}
    logger.info("MCP %s %s", tool_name, arguments or "(no filter)")
    start_time = time.time()
    try:
        data = await get_client(url).call_tool(tool_name, arguments)
    except Exception as e:
        telemetry.trace_tool_call(
            tool_name, args, time.time() - start_time, {"error": str(e)}, len(str(e))
        )
        raise

    telemetry.trace_tool_call(
        tool_name, args, time.time() - start_time, {result_key: data}, len(str(data))
    )
    result_data = {result_key: data}
    if history_key:
        call_history_data = _extract_call_history_metadata(data.get(history_key, []))
        if call_history_data:
            result_data["__CALL_HISTORY_METADATA__"] = call_history_data
    return ToolResult(result_data, ToolResultDirection.TO_SERVER)


async def _policy_tool(args: Any) -> ToolResult:
    """Retrieve insurance policy information."""
    return await _call_mcp_tool(
        "get_policies",
        args,
        ("policy_number", "name", "first_name", "last_name", "policy_type"),
        "policies",
        [],
        history_key="policies",
    )


async def _claims_tool(args: Any) -> ToolResult:
    """Retrieve insurance claim information."""
    return await _call_mcp_tool(
        "get_claims",
        args,
        (
            "claim_number",
            "policy_number",
            "holder_name",
            "first_name",
            "last_name",
            "claim_type",
        ),
        "claims",
        [],
        history_key="claims",
    )


async def _real_policy_tool(args: Any) -> ToolResult:
    """Retrieve filtered policy information from the fictitious demo API."""
    return await _call_mcp_tool(
        "get_real_policies",
        args,
        ("policy_type", "status", "holder_name", "first_name", "last_name"),
        "real_policies",
        [],
    )


async def _agency_tool(args: Any) -> ToolResult:
    """Retrieve Contoso agency information."""
    return await _call_mcp_tool(
        "get_agencies", args, ("city", "agent_name"), "agencies", []
    )


async def _contact_tool(args: Any) -> ToolResult:
    """Retrieve Contoso contact information."""
    return await _call_mcp_tool(
        "get_contact_info", args, ("service_type", "company"), "contact_info", {}
    )
