"""Tool types shared by every engine (Voice Live, Azure OpenAI Realtime, text chat)."""

import json
from collections.abc import Callable
from enum import Enum
from typing import Any

# Tools whose output is only displayed; once the answer is spoken, no follow-up response.
SILENT_TOOLS = frozenset({"report_grounding"})


class ToolResultDirection(Enum):
    TO_SERVER = 1
    TO_CLIENT = 2


class ToolResult:
    text: str
    destination: ToolResultDirection

    def __init__(self, text: str, destination: ToolResultDirection):
        self.text = text
        self.destination = destination

    def to_text(self) -> str:
        if self.text is None:
            return ""
        return self.text if isinstance(self.text, str) else json.dumps(self.text)


class Tool:
    target: Callable[..., ToolResult]
    schema: Any

    def __init__(self, target: Any, schema: Any):
        self.target = target
        self.schema = schema
