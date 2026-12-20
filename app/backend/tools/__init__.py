"""Tools sub-package — modular RAG tool registry.

For backward compatibility, the legacy public API (`attach_rag_tools`,
`attach_rag_tools_to_client`) is still re-exported from `ragtools.py`.

New code should use the sub-modules directly:
- `tools.agentic_search` — Azure AI Search Knowledge Agents (multi-hop)
"""
