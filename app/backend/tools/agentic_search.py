"""Azure AI Search — Agentic Retrieval (Knowledge Agents) tool.

GA API version: 2026-04-01 (azure-search-documents>=11.6.0).
Falls back gracefully when SDK lacks the agentic API or feature is disabled.

Feature flag: AZURE_SEARCH_USE_AGENTIC=true to enable. Default false to preserve
existing single-shot `search` tool behaviour (F4 in feature inventory).

Reference:
- https://learn.microsoft.com/azure/search/agentic-retrieval-overview
- https://learn.microsoft.com/azure/search/search-agentic-retrieval-how-to-retrieve
"""

from __future__ import annotations

import logging
import os
from typing import Any

logger = logging.getLogger("voicerag.tools.agentic_search")

AGENTIC_SEARCH_SCHEMA: dict[str, Any] = {
    "type": "function",
    "name": "agentic_search",
    "description": (
        "Multi-hop knowledge base search powered by Azure AI Search Knowledge "
        "Agents. The LLM decomposes complex/compound questions into parallel "
        "sub-queries, hybrid (vector+keyword+semantic) reranks, and returns a "
        "query plan with citations. Prefer this over `search` for questions "
        "spanning multiple facets (e.g. coverage + price + claim history)."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "query": {
                "type": "string",
                "description": "The full user question (do NOT pre-decompose).",
            },
            "max_subqueries": {
                "type": "integer",
                "description": "Maximum parallel sub-queries (1-5).",
                "default": 3,
            },
        },
        "required": ["query"],
    },
}


def is_agentic_enabled() -> bool:
    return os.environ.get("AZURE_SEARCH_USE_AGENTIC", "false").lower() in (
        "1",
        "true",
        "yes",
        "on",
    )


async def agentic_search(
    knowledge_agent_name: str | None,
    search_endpoint: str,
    credentials: Any,
    args: dict[str, Any],
) -> dict[str, Any]:
    """Invoke a Knowledge Agent (or fall back to a stub if SDK is too old).

    Returns a normalised dict: ``{"sources": [...], "query_plan": [...], "answer": str}``.
    """
    query = args.get("query", "").strip()
    if not query:
        return {"sources": [], "query_plan": [], "answer": "", "error": "empty_query"}

    try:
        from azure.search.documents.indexes.aio import (  # type: ignore[import-not-found]
            SearchIndexClient,
        )
    except Exception as e:
        logger.warning(f"Agentic SDK not available ({e}); returning empty result")
        return {
            "sources": [],
            "query_plan": [],
            "answer": "",
            "error": "sdk_unavailable",
        }

    agent_name = knowledge_agent_name or os.environ.get("AZURE_SEARCH_KNOWLEDGE_AGENT")
    if not agent_name:
        logger.warning("AZURE_SEARCH_KNOWLEDGE_AGENT not set; agentic_search disabled")
        return {
            "sources": [],
            "query_plan": [],
            "answer": "",
            "error": "agent_not_configured",
        }

    index_client = None
    try:
        index_client = SearchIndexClient(
            endpoint=search_endpoint,
            credential=credentials,
            user_agent="RTMiddleTier-Agentic",
        )
        # GA 11.6 SDK exposes `get_agent_client`; older betas expose `get_knowledge_agent_client`.
        get_client = getattr(index_client, "get_agent_client", None) or getattr(
            index_client, "get_knowledge_agent_client", None
        )
        if not get_client:
            logger.warning(
                "SDK lacks knowledge agent client — install azure-search-documents>=11.6.0"
            )
            return {
                "sources": [],
                "query_plan": [],
                "answer": "",
                "error": "sdk_missing_agent_client",
            }

        agent_client = get_client(agent_name)
        request_body = {
            "messages": [
                {"role": "user", "content": [{"type": "text", "text": query}]}
            ],
            "max_docs_for_reranker": int(args.get("max_subqueries", 3)) * 50,
            "include_query_plan": True,
        }
        response = await agent_client.retrieve(retrieval_request=request_body)
        as_dict = response.as_dict() if hasattr(response, "as_dict") else dict(response)

        references = as_dict.get("references") or as_dict.get("citations") or []
        sources = [
            {
                "chunk_id": str(r.get("doc_key") or r.get("id") or i),
                "title": (r.get("source_data") or {}).get("title")
                or r.get("title", ""),
                "chunk": (r.get("source_data") or {}).get("content")
                or r.get("content", ""),
            }
            for i, r in enumerate(references)
        ]
        query_plan = as_dict.get("activity") or as_dict.get("query_plan") or []
        try:
            answer = (
                (as_dict.get("response") or [{}])[0]
                .get("content", [{}])[0]
                .get("text", "")
            )
        except Exception:
            answer = ""

        logger.info(
            f"agentic_search: {len(sources)} sources, "
            f"{len(query_plan)} sub-queries, answer={'yes' if answer else 'no'}"
        )
        return {"sources": sources, "query_plan": query_plan, "answer": answer}
    except Exception as e:
        logger.exception(f"agentic_search failed: {e}")
        return {"sources": [], "query_plan": [], "answer": "", "error": str(e)[:200]}
    finally:
        if index_client is not None:
            try:
                await index_client.close()
            except Exception:
                pass


def agentic_search_to_text(result: dict[str, Any]) -> str:
    """Convert agentic_search result into source-name+content format used
    by the existing `search` tool, so `report_grounding` works unchanged."""
    sources = result.get("sources", [])
    if not sources:
        err = result.get("error", "no_results")
        return f"[no agentic results: {err}]"
    out = []
    for s in sources:
        title = s.get("title", "untitled")
        chunk = s.get("chunk", "")
        out.append(f"[{title}]\n{chunk}\n-----")
    return "\n".join(out)
