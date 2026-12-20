"""MCP server exposing the fictitious Contoso customer data as read-only tools.

Tool names and argument names match the function schemas used by the voice and text
assistants (app/backend/tools/schemas.py), so the backend forwards arguments unchanged.
"""

import os
from collections.abc import Awaitable, Callable
from typing import Any

from mcp.server.mcpserver import MCPServer
from mcp.server.transport_security import TransportSecuritySettings
from mcp_types import ToolAnnotations

Handler = Callable[..., Awaitable[dict[str, Any]]]

_READ_ONLY = ToolAnnotations(
    readOnlyHint=True, idempotentHint=True, openWorldHint=False
)


def mcp_transport_security() -> TransportSecuritySettings:
    """Keep DNS-rebinding protection on while accepting the Container Apps host name."""
    hosts = ["127.0.0.1:*", "localhost:*", "[::1]:*", "testserver"]
    app_name = os.getenv("CONTAINER_APP_NAME")
    dns_suffix = os.getenv("CONTAINER_APP_ENV_DNS_SUFFIX")
    if app_name and dns_suffix:
        hosts += [f"{app_name}.{dns_suffix}", f"{app_name}.internal.{dns_suffix}"]
    hosts += [
        h.strip() for h in os.getenv("MCP_ALLOWED_HOSTS", "").split(",") if h.strip()
    ]
    return TransportSecuritySettings(
        enable_dns_rebinding_protection=True, allowed_hosts=hosts
    )


def create_mcp_server(
    *,
    get_policies: Handler,
    get_claims: Handler,
    get_real_policies: Handler,
    get_agencies: Handler,
    get_contact_info: Handler,
) -> MCPServer:
    server = MCPServer(
        name="contoso-demo-data",
        title="Contoso demo customer data",
        version="1.0.0",
        instructions="Fictitious Contoso customers, policies, claims, agencies and contacts for demos.",
    )

    @server.tool(
        name="get_policies",
        description="Find demo insurance policies by policy number, holder name or policy type.",
        annotations=_READ_ONLY,
    )
    async def policies_tool(
        policy_number: str | None = None,
        name: str | None = None,
        first_name: str | None = None,
        last_name: str | None = None,
        policy_type: str | None = None,
    ) -> dict[str, Any]:
        return await get_policies(
            policy_number=policy_number,
            holder_name=name,
            first_name=first_name,
            last_name=last_name,
            policy_type=policy_type,
        )

    @server.tool(
        name="get_claims",
        description="Find demo insurance claims by claim number, policy number, holder name or claim type.",
        annotations=_READ_ONLY,
    )
    async def claims_tool(
        claim_number: str | None = None,
        policy_number: str | None = None,
        holder_name: str | None = None,
        first_name: str | None = None,
        last_name: str | None = None,
        claim_type: str | None = None,
    ) -> dict[str, Any]:
        return await get_claims(
            claim_number=claim_number,
            policy_number=policy_number,
            holder_name=holder_name,
            first_name=first_name,
            last_name=last_name,
            claim_type=claim_type,
        )

    @server.tool(
        name="get_real_policies",
        description="List fictitious demo policies with status and coverage. This is not a live insurance-system lookup.",
        annotations=_READ_ONLY,
    )
    async def real_policies_tool(
        policy_type: str | None = None,
        status: str | None = None,
        holder_name: str | None = None,
        first_name: str | None = None,
        last_name: str | None = None,
    ) -> dict[str, Any]:
        return await get_real_policies(
            policy_type=policy_type,
            status=status,
            holder_name=holder_name,
            first_name=first_name,
            last_name=last_name,
        )

    @server.tool(
        name="get_agencies",
        description="Find Contoso demo agencies by city or agent name.",
        annotations=_READ_ONLY,
    )
    async def agencies_tool(
        city: str | None = None, agent_name: str | None = None
    ) -> dict[str, Any]:
        return await get_agencies(city=city, agent_name=agent_name)

    @server.tool(
        name="get_contact_info",
        description="Get Contoso phone numbers for customer service, claims, emergencies or roadside assistance.",
        annotations=_READ_ONLY,
    )
    async def contact_tool(
        service_type: str | None = None, company: str | None = None
    ) -> dict[str, Any]:
        return await get_contact_info(service_type=service_type, company=company)

    return server
