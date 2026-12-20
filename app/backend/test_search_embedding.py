from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from azure.core.credentials import AzureKeyCredential

from agent_profile import AgentProfile
from tools import registry, search


@pytest.mark.asyncio
async def test_repeated_query_embedding_is_served_from_cache(monkeypatch):
    create = AsyncMock(
        return_value=SimpleNamespace(
            data=[SimpleNamespace(embedding=[0.1, 0.2])],
            usage=SimpleNamespace(total_tokens=4),
        )
    )
    client = SimpleNamespace(embeddings=SimpleNamespace(create=create))
    monkeypatch.setattr(search, "_embedding_client", lambda *_: client)
    monkeypatch.setattr(search, "_embedding_cache", search.OrderedDict())

    first = await search._embed_query("dégât des eaux", "https://x", "emb", None)
    second = await search._embed_query("dégât des eaux", "https://x", "emb", None)

    assert first == ([0.1, 0.2], 4)
    assert second == ([0.1, 0.2], None)
    create.assert_awaited_once()


@pytest.mark.asyncio
async def test_voice_search_uses_current_vector_setting(monkeypatch):
    execute = AsyncMock()
    monkeypatch.setattr(registry, "_search_tool", execute)
    monkeypatch.setattr(registry, "SearchClient", lambda *args, **kwargs: object())
    monkeypatch.setenv("AZURE_SEARCH_USE_AGENTIC", "false")
    agent = AgentProfile(system_message="", use_vector_query=True)
    registry.attach_rag_tools(
        agent,
        AzureKeyCredential("test"),
        "https://example.com",
        "index",
        "semantic",
        "id",
        "content",
        "vector",
        "title",
    )
    await agent.tools["search"].target({"query": "first"})
    assert execute.await_args.args[-2] is True
    agent.use_vector_query = False
    await agent.tools["search"].target({"query": "second"})
    assert execute.await_args.args[-2] is False
