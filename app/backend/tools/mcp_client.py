"""Minimal MCP client (streamable HTTP transport) for the demo customer data server.

Implements the subset the assistants need: initialize, tools/list and tools/call, with
both JSON and SSE responses. Kept on httpx so the backend image needs no extra package.
"""

import asyncio
import itertools
import json
import os
from typing import Any

import httpx

from telemetry import trace_stage

PROTOCOL_VERSION = "2025-06-18"
_ids = itertools.count(1)


class McpToolError(RuntimeError):
    pass


def insurance_mcp_url() -> str | None:
    """INSURANCE_MCP_URL, else the demo API endpoint + /mcp. Read at call time."""
    url = os.environ.get("INSURANCE_MCP_URL", "").strip()
    if url:
        return url
    api = os.environ.get("AZURE_API_ENDPOINT", "").strip()
    return f"{api.rstrip('/')}/mcp" if api else None


def _decode(response: httpx.Response) -> dict[str, Any]:
    if response.headers.get("content-type", "").startswith("text/event-stream"):
        for line in reversed(response.text.splitlines()):
            if line.startswith("data:"):
                return json.loads(line[5:].strip())
        raise McpToolError("MCP server returned an empty event stream")
    return response.json()


class McpClient:
    def __init__(self, url: str, timeout: float = 20.0):
        self.url = url
        self.timeout = timeout
        self._http: httpx.AsyncClient | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._session_id: str | None = None
        self._protocol: str | None = None
        self._init_lock: asyncio.Lock | None = None

    def _client(self) -> httpx.AsyncClient:
        loop = asyncio.get_running_loop()
        if self._http is None or self._loop is not loop:
            self._http = httpx.AsyncClient(timeout=self.timeout)
            self._loop = loop
            self._init_lock = asyncio.Lock()
            self._protocol = None
            self._session_id = None
        return self._http

    def _headers(self) -> dict[str, str]:
        headers = {
            "Accept": "application/json, text/event-stream",
            "Content-Type": "application/json",
        }
        if self._protocol:
            headers["MCP-Protocol-Version"] = self._protocol
        if self._session_id:
            headers["Mcp-Session-Id"] = self._session_id
        return headers

    async def _post(self, payload: dict[str, Any]) -> httpx.Response:
        response = await self._client().post(
            self.url, json=payload, headers=self._headers()
        )
        response.raise_for_status()
        return response

    async def _ensure_initialized(self) -> None:
        self._client()
        async with self._init_lock:
            if self._protocol:
                return
            response = await self._post(
                {
                    "jsonrpc": "2.0",
                    "id": next(_ids),
                    "method": "initialize",
                    "params": {
                        "protocolVersion": PROTOCOL_VERSION,
                        "capabilities": {},
                        "clientInfo": {"name": "myrtille-backend", "version": "1.0.0"},
                    },
                }
            )
            self._session_id = response.headers.get("mcp-session-id")
            message = _decode(response)
            if "error" in message:
                raise McpToolError(
                    message["error"].get("message", "MCP initialize failed")
                )
            self._protocol = message["result"]["protocolVersion"]
            await self._post({"jsonrpc": "2.0", "method": "notifications/initialized"})

    async def request(
        self, method: str, params: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        await self._ensure_initialized()
        try:
            response = await self._post(
                {
                    "jsonrpc": "2.0",
                    "id": next(_ids),
                    "method": method,
                    "params": params or {},
                }
            )
        except httpx.HTTPStatusError as exc:
            # A restarted stateful server forgets our session; re-initialize once.
            if exc.response.status_code != 404 or not self._session_id:
                raise
            self._protocol = self._session_id = None
            await self._ensure_initialized()
            response = await self._post(
                {
                    "jsonrpc": "2.0",
                    "id": next(_ids),
                    "method": method,
                    "params": params or {},
                }
            )
        message = _decode(response)
        if "error" in message:
            raise McpToolError(message["error"].get("message", f"MCP {method} failed"))
        return message["result"]

    async def list_tools(self) -> list[dict[str, Any]]:
        return (await self.request("tools/list"))["tools"]

    async def call_tool(self, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
        with trace_stage(
            "mcp.tools/call",
            **{
                "mcp.method.name": "tools/call",
                "gen_ai.tool.name": name,
                "gen_ai.operation.name": "execute_tool",
                "network.transport": "tcp",
            },
        ):
            result = await self.request(
                "tools/call", {"name": name, "arguments": arguments}
            )
        text = "".join(
            c.get("text", "")
            for c in result.get("content", [])
            if c.get("type") == "text"
        )
        if result.get("isError"):
            raise McpToolError(text or f"MCP tool {name} failed")
        if isinstance(result.get("structuredContent"), dict):
            return result["structuredContent"]
        return json.loads(text) if text else {}


_clients: dict[str, McpClient] = {}


def get_client(url: str) -> McpClient:
    if url not in _clients:
        _clients[url] = McpClient(url)
    return _clients[url]
