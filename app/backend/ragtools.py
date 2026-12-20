"""Backwards-compatible facade for the modular tools package.

The implementation has moved to `app/backend/tools/`:
    - tools/schemas.py     — JSON schemas (pure data)
    - tools/search.py      — Azure AI Search (hybrid + grounding)
    - tools/insurance.py   — Contoso HTTP API tools
    - tools/agentic_search.py — Azure AI Search Knowledge Agents
    - tools/registry.py    — wiring (attach_rag_tools / attach_rag_tools_to_client)

This module re-exports the public AND legacy private symbols so existing
callers (`app.py`, `chat_handler.py`) keep working unchanged.
"""

from tools.insurance import (
    _agency_tool,
    _claims_tool,
    _contact_tool,
    _extract_call_history_metadata,
    _policy_tool,
    _real_policy_tool,
)
from tools.registry import attach_rag_tools, attach_rag_tools_to_client
from tools.schemas import (
    AGENCY_TOOL_SCHEMA as _agency_tool_schema,
)
from tools.schemas import (
    CLAIMS_TOOL_SCHEMA as _claims_tool_schema,
)
from tools.schemas import (
    CONTACT_TOOL_SCHEMA as _contact_tool_schema,
)
from tools.schemas import (
    GROUNDING_TOOL_SCHEMA as _grounding_tool_schema,
)
from tools.schemas import (
    POLICY_TOOL_SCHEMA as _policy_tool_schema,
)
from tools.schemas import (
    REAL_POLICY_TOOL_SCHEMA as _real_policy_tool_schema,
)
from tools.schemas import (
    SEARCH_TOOL_SCHEMA as _search_tool_schema,
)
from tools.search import (
    KEY_PATTERN,
    _fallback_search_strategies,
    _report_grounding_tool,
    _search_tool,
)

TOOL_SELECTION_RULE = """

WHEN TO USE TOOLS (each tool call adds latency, so only call one when it adds information):
- Insurance knowledge question (coverage, deductibles, procedures, deadlines, products) not yet answered
  in this conversation → call 'search', then 'report_grounding'.
- Agencies, policies, claims, contacts or customer data → call the matching data tool.
- NO tool call for greetings, thanks, goodbyes, small talk, questions about who you are or what you can do,
  requests to repeat, rephrase, summarize, slow down or clarify, or follow-ups that the information
  already retrieved in this conversation answers. Answer those directly and briefly."""

__all__ = [
    "TOOL_SELECTION_RULE",
    "attach_rag_tools",
    "attach_rag_tools_to_client",
    "_search_tool",
    "_report_grounding_tool",
    "_fallback_search_strategies",
    "_policy_tool",
    "_claims_tool",
    "_real_policy_tool",
    "_agency_tool",
    "_contact_tool",
    "_extract_call_history_metadata",
    "_search_tool_schema",
    "_grounding_tool_schema",
    "_policy_tool_schema",
    "_claims_tool_schema",
    "_real_policy_tool_schema",
    "_agency_tool_schema",
    "_contact_tool_schema",
    "KEY_PATTERN",
]
