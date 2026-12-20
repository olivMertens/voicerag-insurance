"""Function-calling schemas for RAG + Insurance tools.

Pure data module. No runtime dependencies on Azure SDKs.
"""

SEARCH_TOOL_SCHEMA = {
    "type": "function",
    "name": "search",
    "description": "Search the knowledge base. The knowledge base is in English, translate to and from English if "
    + "needed. Results are formatted as a source name first in square brackets, followed by the text "
    + "content, and a line with '-----' at the end of each result.",
    "parameters": {
        "type": "object",
        "properties": {"query": {"type": "string", "description": "Search query"}},
        "required": ["query"],
        "additionalProperties": False,
    },
}

GROUNDING_TOOL_SCHEMA = {
    "type": "function",
    "name": "report_grounding",
    "description": "Report use of a source from the knowledge base as part of an answer (effectively, cite the source). Sources "
    + "appear in square brackets before each knowledge base passage. Always use this tool to cite sources when responding "
    + "with information from the knowledge base. This will display the referenced FAQ entries to the user for transparency.",
    "parameters": {
        "type": "object",
        "properties": {
            "sources": {
                "type": "array",
                "items": {"type": "string"},
                "description": "List of source chunk IDs from the last search results that were actually used to formulate the response. Do not include sources that were not used.",
            },
            "confidence_level": {
                "type": "string",
                "enum": ["high", "medium", "low"],
                "description": "Confidence level in the information provided based on source quality and relevance",
            },
            "summary": {
                "type": "string",
                "description": "Brief summary of what information was extracted from these sources (optional but recommended for UI display). Write it in the language of your answer.",
            },
        },
        "required": ["sources"],
        "additionalProperties": False,
    },
}

POLICY_TOOL_SCHEMA = {
    "type": "function",
    "name": "get_policies",
    "description": "Retrieve insurance policy information for Contoso demo customers. Each policy includes holder details, coverage type, premiums, vehicle/property information, and status. Supports flexible name search by full name, first name, or last name.",
    "parameters": {
        "type": "object",
        "properties": {
            "policy_number": {
                "type": "string",
                "description": "Policy number (e.g., CONTOSO-AUTO-001, CONTOSO-HAB-002)",
            },
            "name": {
                "type": "string",
                "description": "Full name or partial name of the policyholder (e.g., 'Jean Dupont', 'Jean', 'Dupont')",
            },
            "first_name": {
                "type": "string",
                "description": "First name of the policyholder (e.g., 'Jean', 'Marie')",
            },
            "last_name": {
                "type": "string",
                "description": "Last name of the policyholder (e.g., 'Dupont', 'Martin')",
            },
            "policy_type": {
                "type": "string",
                "description": "Type of policy (Auto, Habitation, Santé, Professionnelle, Assurance Vie, Moto)",
            },
        },
        "required": [],
        "additionalProperties": False,
    },
}

CLAIMS_TOOL_SCHEMA = {
    "type": "function",
    "name": "get_claims",
    "description": "Retrieve insurance claim information for Contoso demo policies. Each claim includes claim number, policy details, type, amounts, status, and processing information. Supports flexible name search by full name, first name, or last name.",
    "parameters": {
        "type": "object",
        "properties": {
            "claim_number": {
                "type": "string",
                "description": "Claim ID (e.g., CLAIM-001, CLAIM-002)",
            },
            "policy_number": {
                "type": "string",
                "description": "Associated policy number (e.g., CONTOSO-AUTO-001)",
            },
            "holder_name": {
                "type": "string",
                "description": "Full name or partial name of the policyholder (e.g., 'Jean Dupont', 'Jean', 'Dupont')",
            },
            "first_name": {
                "type": "string",
                "description": "First name of the claim holder (e.g., 'Jean', 'Marie')",
            },
            "last_name": {
                "type": "string",
                "description": "Last name of the claim holder (e.g., 'Dupont', 'Martin')",
            },
            "claim_type": {
                "type": "string",
                "description": "Type of claim (Auto, Dégât des eaux, Vol, Bris de glace, Tempête, Dégât par animaux, Rachat partiel, Santé)",
            },
        },
        "required": [],
        "additionalProperties": False,
    },
}

REAL_POLICY_TOOL_SCHEMA = {
    "type": "function",
    "name": "get_real_policies",
    "description": "Retrieve fictitious Contoso demo policy information, including coverage and status. This uses the same sample policies as get_policies, with optional status filtering; it is not a live insurance-system lookup.",
    "parameters": {
        "type": "object",
        "properties": {
            "policy_type": {
                "type": "string",
                "description": "Filter by policy type (Auto, Habitation, Santé, Professionnelle, Assurance Vie, Moto)",
            },
            "status": {
                "type": "string",
                "description": "Filter by policy status (active, suspended, expired, pending_claim)",
            },
            "holder_name": {
                "type": "string",
                "description": "Full name or partial name of the policyholder (e.g., 'Jean Dupont', 'Jean', 'Dupont')",
            },
            "first_name": {
                "type": "string",
                "description": "First name of the policyholder (e.g., 'Jean', 'Marie')",
            },
            "last_name": {
                "type": "string",
                "description": "Last name of the policyholder (e.g., 'Dupont', 'Martin')",
            },
        },
        "required": [],
        "additionalProperties": False,
    },
}

AGENCY_TOOL_SCHEMA = {
    "type": "function",
    "name": "get_agencies",
    "description": "Retrieve Contoso agency information including contact details, locations, and agent information for customer service.",
    "parameters": {
        "type": "object",
        "properties": {
            "city": {
                "type": "string",
                "description": "City to find nearby agencies (e.g., Lyon, Paris, Bordeaux)",
            },
            "agent_name": {
                "type": "string",
                "description": "Name of specific insurance agent",
            },
        },
        "required": [],
        "additionalProperties": False,
    },
}

CONTACT_TOOL_SCHEMA = {
    "type": "function",
    "name": "get_contact_info",
    "description": "Retrieve Contoso contact information including phone numbers for customer service, claims, emergencies, and specific departments.",
    "parameters": {
        "type": "object",
        "properties": {
            "service_type": {
                "type": "string",
                "description": "Type of service needed (customer_service, claims, emergency, roadside_assistance)",
            },
            "company": {
                "type": "string",
                "description": "Insurance company (e.g., Contoso)",
            },
        },
        "required": [],
        "additionalProperties": False,
    },
}
