"""Instructions, tools and retrieval settings shared by every engine.

Voice Live, the Azure OpenAI Realtime relay and the text chat read the same
profile, so neither voice engine depends on the other. Per-user choices such as
the proactive persona are passed with each session instead of being stored here.
"""

from dataclasses import dataclass, field
from datetime import UTC, datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from tools.base import Tool

# One language rule for every Contoso template (voice, Realtime, text, audio text).
# French is the default: an ambiguous greeting must not flip the answer to English.
LANGUAGE_RULE = """

LANGUAGE:
- Reply in the language of the customer's last message when it is clearly not French (an English sentence, or a greeting such as "Hello"), and keep it until they switch back.
- French is the default: answer in French when the customer speaks French or when the language is unclear (a name, a single word such as "Contoso", a symbol, background noise).
- Acknowledgments and the summary passed to report_grounding use the language of your answer."""


def current_date_rule(now: datetime | None = None) -> str:
    """Today's date in France, read at each session so a long-running process never goes stale."""
    if now is None:
        try:
            now = datetime.now(ZoneInfo("Europe/Paris"))
        except ZoneInfoNotFoundError:
            now = datetime.now(UTC)
    return (
        f"\n\nCURRENT DATE: today is {now:%Y-%m-%d} ({now:%A}). Never guess a date or a year: "
        "resolve words such as today, tomorrow or yesterday from this date."
    )


@dataclass
class AgentProfile:
    system_message: str
    proactive_selling_prompt: str = ""
    use_vector_query: bool = True
    tools: dict[str, Tool] = field(default_factory=dict)

    def instructions(self, proactive_selling: bool = False) -> str:
        prompt = self.system_message
        if proactive_selling and self.proactive_selling_prompt:
            prompt += self.proactive_selling_prompt
        return prompt + current_date_rule()


def wants_proactive_persona(value: object) -> bool:
    """Read the persona chosen by the browser (query string or JSON body)."""
    return value is True or value == "proactive"
