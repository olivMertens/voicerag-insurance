"""Azure AI Search tools: hybrid search + grounding citations."""

import logging
import os
import re
import time
from collections import OrderedDict
from typing import Any

from azure.identity import get_bearer_token_provider
from azure.search.documents.aio import SearchClient
from azure.search.documents.models import VectorizedQuery
from openai import AsyncAzureOpenAI, AsyncOpenAI

from tools.base import ToolResult, ToolResultDirection

try:
    from telemetry import telemetry
except ImportError:

    class _DummyTelemetry:
        def trace_tool_call(self, *a, **kw):
            pass

        def trace_model_call(self, *a, **kw):
            pass

        def trace_search_operation(self, *a, **kw):
            class _N:
                def __enter__(s):
                    return s

                def __exit__(s, *a):
                    return False

                def set_attribute(s, *a, **kw):
                    pass

            return _N()

    telemetry = _DummyTelemetry()

logger = logging.getLogger("toolingCall")

KEY_PATTERN = re.compile(r"^[a-zA-Z0-9_=\-]+$")

# Reused async clients (one TLS connection pool per endpoint) and an LRU of query
# embeddings: demo questions repeat, and each cached hit saves a model round trip.
_embedding_clients: dict[tuple[str, str, int], AsyncOpenAI] = {}
_embedding_cache: OrderedDict[tuple[str, str], list[float]] = OrderedDict()
EMBEDDING_CACHE_SIZE = 256


def _embedding_client(endpoint: str, deployment: str, credential: Any) -> AsyncOpenAI:
    key = (endpoint, deployment, id(credential))
    if key not in _embedding_clients:
        use_v1 = "openai.azure.com" in endpoint or "services.ai.azure.com" in endpoint
        if use_v1 and hasattr(credential, "key"):
            client: AsyncOpenAI = AsyncOpenAI(
                base_url=endpoint.rstrip("/") + "/openai/v1/",
                api_key=credential.key,
                max_retries=2,
                timeout=10.0,
            )
        else:
            client = AsyncAzureOpenAI(
                azure_endpoint=endpoint,
                azure_deployment=deployment,
                azure_ad_token_provider=get_bearer_token_provider(
                    credential, "https://cognitiveservices.azure.com/.default"
                ),
                api_version="2025-04-01-preview",
                max_retries=2,
                timeout=10.0,
            )
        _embedding_clients[key] = client
    return _embedding_clients[key]


async def _embed_query(
    query: str, endpoint: str, deployment: str, credential: Any
) -> tuple[list[float], int | None]:
    """Return (vector, tokens used); tokens is None on a cache hit."""
    cache_key = (deployment, query)
    if cache_key in _embedding_cache:
        _embedding_cache.move_to_end(cache_key)
        return _embedding_cache[cache_key], None
    response = await _embedding_client(
        endpoint, deployment, credential
    ).embeddings.create(input=query, model=deployment)
    vector = response.data[0].embedding
    _embedding_cache[cache_key] = vector
    if len(_embedding_cache) > EMBEDDING_CACHE_SIZE:
        _embedding_cache.popitem(last=False)
    return vector, response.usage.total_tokens if response.usage else None


async def _search_tool(
    search_client: SearchClient,
    semantic_configuration: str,
    identifier_field: str,
    content_field: str,
    embedding_field: str,
    use_vector_query: bool,
    args: Any,
) -> ToolResult:
    start_time = time.time()

    logger.info(f"🔍 SEARCH TOOL CALLED - Query: '{args['query']}'")
    logger.info(
        f"📊 Search Config: semantic_config={semantic_configuration}, use_vector={use_vector_query}"
    )
    logger.info(
        f"📋 Fields: id={identifier_field}, content={content_field}, embedding={embedding_field}"
    )
    print(f"🔍 Searching for '{args['query']}' in the knowledge base.")

    with telemetry.trace_search_operation(args["query"], 0, "hybrid") as search_span:
        vector_queries = []
        embedding_time = 0

        if use_vector_query:
            try:
                embedding_start = time.time()
                embedding_endpoint = os.environ.get("AZURE_OPENAI_ENDPOINT")
                embedding_deployment = os.environ.get(
                    "AZURE_OPENAI_EMBEDDING_DEPLOYMENT"
                )

                if not embedding_endpoint or not embedding_deployment:
                    logger.warning(
                        "⚠️ Missing embedding configuration, skipping vector search"
                    )
                else:
                    query_text = args["query"][:4000]
                    query_vector, tokens = await _embed_query(
                        query_text,
                        embedding_endpoint,
                        embedding_deployment,
                        search_client._credential,
                    )
                    embedding_time = time.time() - embedding_start

                    telemetry.trace_model_call(
                        model_name=embedding_deployment,
                        operation="embedding_generation",
                        tokens_used=tokens,
                        latency=embedding_time,
                        prompt=query_text,
                        response=f"Generated {len(query_vector)} dimensional vector ({'cache' if tokens is None else 'model'})",
                    )

                    vector_queries.append(
                        VectorizedQuery(
                            vector=query_vector,
                            k_nearest_neighbors=10,
                            fields=embedding_field,
                            weight=0.5,
                        )
                    )
                    logger.info(
                        f"✅ Generated optimized vector query: {len(query_vector)}D in {embedding_time:.3f}s"
                    )

            except Exception as e:
                logger.warning(
                    f"⚠️ Vector embedding failed: {str(e)[:100]}... Continuing with semantic search only"
                )

        try:
            logger.info(
                f"🔎 Executing enhanced hybrid search with {len(vector_queries)} vector queries"
            )

            # No extractive answers or captions: nothing reads them, and answers cost ~350 ms.
            # The model gets each chunk once, in full.
            search_results = await search_client.search(
                search_text=args["query"],
                query_type="semantic",
                semantic_configuration_name=semantic_configuration,
                search_fields=[content_field, "title"],
                top=5,
                vector_queries=vector_queries,
                select=", ".join(
                    [identifier_field, content_field, "title", "category"]
                ),
            )

            result = ""
            result_count = 0

            async for r in search_results:
                search_score = getattr(r, "@search.score", 0.0)
                reranker_score = getattr(r, "@search.reranker_score", None)
                result += f"[{r[identifier_field]}]: {r[content_field]}\n-----\n"
                result_count += 1
                score_info = f"score: {search_score:.3f}" + (
                    f", reranker: {reranker_score:.3f}" if reranker_score else ""
                )
                logger.info(
                    f"📄 Result {result_count}: {r[identifier_field]} - {r.get('title', 'No title')[:50]}... ({score_info})"
                )

            logger.info(f"✅ Hybrid search completed: {result_count} results")

        except Exception as e:
            logger.error(f"❌ Enhanced search failed: {e}")
            result, result_count = await _fallback_search_strategies(
                search_client,
                args["query"],
                identifier_field,
                content_field,
                embedding_field,
                vector_queries,
            )

        search_span.set_attribute("search.results_count", result_count)
        search_span.set_attribute("search.has_vector", len(vector_queries) > 0)
        search_span.set_attribute("search.embedding_time", embedding_time)

        search_duration = time.time() - start_time

        search_response = {
            "results_count": result_count,
            "search_type": "hybrid" if vector_queries else "semantic",
            "embedding_time": embedding_time,
        }

        telemetry.trace_tool_call(
            "search",
            args,
            search_duration,
            search_response,
            len(result.encode("utf-8")) if result else 0,
        )

        logger.info(
            f"🔍 Enhanced search completed: {result_count} results in {search_duration:.3f}s"
        )

        return ToolResult(result, ToolResultDirection.TO_SERVER)


async def _fallback_search_strategies(
    search_client: SearchClient,
    query: str,
    identifier_field: str,
    content_field: str,
    embedding_field: str,
    vector_queries: list,
) -> tuple[str, int]:
    """Enhanced fallback search strategies with multiple approaches."""
    result = ""
    result_count = 0

    try:
        logger.info("🔄 Fallback Strategy 1: Simple text search...")
        search_results = await search_client.search(
            search_text=query,
            search_fields=[content_field, "title"],
            top=8,
            select=", ".join([identifier_field, content_field, "title"]),
            search_mode="any",
            query_type="simple",
        )

        async for r in search_results:
            result += f"[{r[identifier_field]}]: {r[content_field]}\n-----\n"
            result_count += 1
            logger.info(f"📄 Fallback result {result_count}: {r[identifier_field]}")

        if result_count > 0:
            logger.info(f"✅ Fallback Strategy 1 successful: {result_count} results")
            return result, result_count

    except Exception as e:
        logger.warning(f"⚠️ Fallback Strategy 1 failed: {e}")

    if vector_queries:
        try:
            logger.info("🔄 Fallback Strategy 2: Vector search only...")
            search_results = await search_client.search(
                search_text="*",
                vector_queries=vector_queries,
                top=6,
                select=", ".join([identifier_field, content_field, "title"]),
            )

            async for r in search_results:
                result += f"[{r[identifier_field]}]: {r[content_field]}\n-----\n"
                result_count += 1
                logger.info(
                    f"📄 Vector fallback result {result_count}: {r[identifier_field]}"
                )

            if result_count > 0:
                logger.info(
                    f"✅ Fallback Strategy 2 successful: {result_count} vector results"
                )
                return result, result_count

        except Exception as e:
            logger.warning(f"⚠️ Fallback Strategy 2 failed: {e}")

    try:
        logger.info("🔄 Fallback Strategy 3: Keyword-based search...")
        keywords = [word.strip() for word in query.split() if len(word.strip()) > 2][:5]
        if keywords:
            keyword_query = " OR ".join(keywords)
            search_results = await search_client.search(
                search_text=keyword_query,
                search_fields=[content_field, "title"],
                top=5,
                select=", ".join([identifier_field, content_field]),
            )

            async for r in search_results:
                result += f"[{r[identifier_field]}]: {r[content_field]}\n-----\n"
                result_count += 1
                logger.info(
                    f"📄 Keyword fallback result {result_count}: {r[identifier_field]}"
                )

            if result_count > 0:
                logger.info(
                    f"✅ Fallback Strategy 3 successful: {result_count} keyword results"
                )
                return result, result_count

    except Exception as e:
        logger.warning(f"⚠️ Fallback Strategy 3 failed: {e}")

    logger.error("❌ All fallback strategies failed")
    result = "Je n'ai pas pu trouver d'informations pertinentes dans la base de connaissances. Veuillez reformuler votre question ou contacter un conseiller pour une assistance personnalisée."
    return result, 0


async def _report_grounding_tool(
    search_client: SearchClient,
    identifier_field: str,
    title_field: str,
    content_field: str,
    args: Any,
) -> ToolResult:
    sources = [s for s in args["sources"] if KEY_PATTERN.match(s)]
    confidence_level = args.get("confidence_level", "medium")
    summary = args.get("summary", "")

    print(f"📋 Grounding sources: {sources} (confidence: {confidence_level})")

    if not sources:
        logger.warning("No valid sources provided for grounding")
        return ToolResult(
            {
                "sources": [],
                "grounding_info": {
                    "total_sources": 0,
                    "confidence_level": confidence_level,
                    "summary": "No sources were referenced",
                    "status": "no_sources",
                },
            },
            ToolResultDirection.TO_CLIENT,
        )

    try:
        escaped_sources = [s.replace("'", "''") for s in sources]
        filter_expression = (
            f"search.in({identifier_field}, '{','.join(escaped_sources)}')"
        )

        search_results = await search_client.search(
            search_text="*",
            filter=filter_expression,
            select=[identifier_field, title_field, content_field, "category"],
            top=len(sources),
        )

        docs = []
        found_sources = set()

        async for r in search_results:
            found_sources.add(r[identifier_field])

            doc_info = {
                "chunk_id": r[identifier_field],
                "title": r.get(title_field, ""),
                "chunk": r[content_field],
                "category": r.get("category", "General"),
                "excerpt": r[content_field][:200] + "..."
                if len(r[content_field]) > 200
                else r[content_field],
                "word_count": len(r[content_field].split()),
                "relevance": "high" if r[identifier_field] in sources[:2] else "medium",
            }
            docs.append(doc_info)

        missing_sources = set(sources) - found_sources
        if missing_sources:
            logger.warning(f"⚠️ Could not find sources: {missing_sources}")

        grounding_info = {
            "total_sources": len(docs),
            "requested_sources": len(sources),
            "found_sources": len(found_sources),
            "missing_sources": list(missing_sources),
            "confidence_level": confidence_level,
            "summary": summary,
            "status": "success" if docs else "not_found",
            "categories": list(set(doc.get("category", "General") for doc in docs)),
            "total_words": sum(doc.get("word_count", 0) for doc in docs),
            "timestamp": time.time(),
        }

        logger.info(
            f"✅ Grounding completed: {len(docs)} sources found ({confidence_level} confidence)"
        )
        if summary:
            logger.info(f"📝 Summary: {summary}")

        grounding_response = {"sources": docs, "grounding_info": grounding_info}

        telemetry.trace_tool_call(
            "report_grounding",
            {
                "sources_count": len(sources),
                "found_count": len(docs),
                "confidence": confidence_level,
            },
            0.0,
            grounding_response,
        )

        return ToolResult(
            {"sources": docs, "grounding_info": grounding_info},
            ToolResultDirection.TO_CLIENT,
        )

    except Exception as e:
        logger.error(f"❌ Grounding tool error: {e}")
        return ToolResult(
            {
                "sources": [],
                "grounding_info": {
                    "total_sources": 0,
                    "confidence_level": confidence_level,
                    "summary": f"Error retrieving sources: {str(e)}",
                    "status": "error",
                    "error_details": str(e),
                },
            },
            ToolResultDirection.TO_CLIENT,
        )
