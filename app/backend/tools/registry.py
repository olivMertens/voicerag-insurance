"""Tool registry: wire all tools into the shared AgentProfile and ChatHandler."""

import logging
import os

from azure.core.credentials import AzureKeyCredential
from azure.identity import DefaultAzureCredential
from azure.search.documents.aio import SearchClient

from agent_profile import AgentProfile

from .base import Tool, ToolResult, ToolResultDirection
from .insurance import (
    _agency_tool,
    _claims_tool,
    _contact_tool,
    _policy_tool,
    _real_policy_tool,
)
from .schemas import (
    AGENCY_TOOL_SCHEMA,
    CLAIMS_TOOL_SCHEMA,
    CONTACT_TOOL_SCHEMA,
    GROUNDING_TOOL_SCHEMA,
    POLICY_TOOL_SCHEMA,
    REAL_POLICY_TOOL_SCHEMA,
    SEARCH_TOOL_SCHEMA,
)
from .search import _report_grounding_tool, _search_tool

logger = logging.getLogger("toolingCall")


def attach_rag_tools(
    agent: AgentProfile,
    credentials: AzureKeyCredential | DefaultAzureCredential,
    search_endpoint: str,
    search_index: str,
    semantic_configuration: str,
    identifier_field: str,
    content_field: str,
    embedding_field: str,
    title_field: str,
) -> None:
    if not isinstance(credentials, AzureKeyCredential):
        credentials.get_token("https://search.azure.com/.default")  # warm up
    search_client = SearchClient(
        search_endpoint, search_index, credentials, user_agent="RTMiddleTier"
    )
    tools = agent.tools
    logger.info("Attaching Rag tool")
    tools["search"] = Tool(
        schema=SEARCH_TOOL_SCHEMA,
        # Read at call time: the vector setting can change at runtime.
        target=lambda args: _search_tool(
            search_client,
            semantic_configuration,
            identifier_field,
            content_field,
            embedding_field,
            agent.use_vector_query,
            args,
        ),
    )
    tools["report_grounding"] = Tool(
        schema=GROUNDING_TOOL_SCHEMA,
        target=lambda args: _report_grounding_tool(
            search_client, identifier_field, title_field, content_field, args
        ),
    )

    # Phase D — Agentic Retrieval (Azure AI Search Knowledge Agents).
    # Opt-in via AZURE_SEARCH_USE_AGENTIC=true; coexists with single-shot `search`.
    try:
        from .agentic_search import (
            AGENTIC_SEARCH_SCHEMA,
            agentic_search,
            agentic_search_to_text,
            is_agentic_enabled,
        )

        if is_agentic_enabled():

            async def _agentic_target(args):
                result = await agentic_search(
                    knowledge_agent_name=None,  # reads AZURE_SEARCH_KNOWLEDGE_AGENT env
                    search_endpoint=search_endpoint,
                    credentials=credentials,
                    args=args,
                )
                return ToolResult(
                    agentic_search_to_text(result), ToolResultDirection.TO_SERVER
                )

            tools["agentic_search"] = Tool(
                schema=AGENTIC_SEARCH_SCHEMA, target=_agentic_target
            )
            logger.info("✅ Attached agentic_search (Knowledge Agents) tool")
    except Exception as e:
        logger.warning(f"agentic_search wiring skipped: {e}")

    logger.info("Attaching policy tool")
    tools["get_policies"] = Tool(
        schema=POLICY_TOOL_SCHEMA, target=lambda args: _policy_tool(args)
    )

    logger.info("Attaching claims tool")
    tools["get_claims"] = Tool(
        schema=CLAIMS_TOOL_SCHEMA, target=lambda args: _claims_tool(args)
    )

    logger.info("Attaching fictitious insurance demo API tools")
    tools["get_real_policies"] = Tool(
        schema=REAL_POLICY_TOOL_SCHEMA, target=lambda args: _real_policy_tool(args)
    )
    tools["get_agencies"] = Tool(
        schema=AGENCY_TOOL_SCHEMA, target=lambda args: _agency_tool(args)
    )
    tools["get_contact_info"] = Tool(
        schema=CONTACT_TOOL_SCHEMA, target=lambda args: _contact_tool(args)
    )


def attach_rag_tools_to_client(
    chat_handler,
    credentials: AzureKeyCredential | DefaultAzureCredential = None,
    search_endpoint: str = None,
    search_index: str = None,
    semantic_configuration: str = None,
    identifier_field: str = None,
    content_field: str = None,
    embedding_field: str = None,
    title_field: str = None,
    use_vector_query: bool = None,
) -> None:
    """Attach RAG tools to chat handler for GPT-4o Audio API."""

    search_endpoint = search_endpoint or os.environ.get("AZURE_SEARCH_ENDPOINT")
    search_index = search_index or os.environ.get("AZURE_SEARCH_INDEX")
    semantic_configuration = semantic_configuration or os.environ.get(
        "AZURE_SEARCH_SEMANTIC_CONFIGURATION", "default"
    )
    identifier_field = identifier_field or os.environ.get(
        "AZURE_SEARCH_IDENTIFIER_FIELD", "chunk_id"
    )
    content_field = content_field or os.environ.get(
        "AZURE_SEARCH_CONTENT_FIELD", "chunk"
    )
    embedding_field = embedding_field or os.environ.get(
        "AZURE_SEARCH_EMBEDDING_FIELD", "text_vector"
    )
    title_field = title_field or os.environ.get("AZURE_SEARCH_TITLE_FIELD", "title")
    use_vector_query = (
        use_vector_query
        if use_vector_query is not None
        else os.environ.get("AZURE_SEARCH_USE_VECTOR_QUERY", "true").lower() == "true"
    )

    if not credentials:
        if "AZURE_SEARCH_API_KEY" in os.environ:
            credentials = AzureKeyCredential(os.environ["AZURE_SEARCH_API_KEY"])
        else:
            credentials = DefaultAzureCredential()

    if not isinstance(credentials, AzureKeyCredential):
        credentials.get_token("https://search.azure.com/.default")

    logger.info("Attaching RAG tools to chat handler")

    search_client = SearchClient(
        search_endpoint, search_index, credentials, user_agent="ChatHandler"
    )

    for schema in (
        SEARCH_TOOL_SCHEMA,
        GROUNDING_TOOL_SCHEMA,
        POLICY_TOOL_SCHEMA,
        CLAIMS_TOOL_SCHEMA,
        REAL_POLICY_TOOL_SCHEMA,
        AGENCY_TOOL_SCHEMA,
        CONTACT_TOOL_SCHEMA,
    ):
        chat_handler.add_tool({"type": "function", "function": schema})

    chat_handler._search_client = search_client
    chat_handler._search_config = {
        "semantic_configuration": semantic_configuration,
        "identifier_field": identifier_field,
        "content_field": content_field,
        "embedding_field": embedding_field,
        "title_field": title_field,
        "use_vector_query": use_vector_query,
    }
