"""Speech authentication: resource key when configured, otherwise Microsoft Entra ID.

Keyless mode needs SPEECH_RESOURCE_ID (the Speech or Foundry resource ID) and the
Cognitive Services User role. Speech accepts `Bearer aad#<resourceId>#<entraToken>`
on regional endpoints, and the browser Speech SDK accepts the same value as an
authorization token.
"""

import asyncio
import os
import time

from azure.core.credentials import AccessToken
from azure.identity.aio import DefaultAzureCredential

_SCOPE = "https://cognitiveservices.azure.com/.default"
# Refresh this long before expiry so a request never carries an expiring token.
_REFRESH_MARGIN_S = 300
_credential: DefaultAzureCredential | None = None
_token: AccessToken | None = None
_token_lock = asyncio.Lock()


class SpeechAuthError(RuntimeError):
    pass


def speech_region() -> str | None:
    return os.environ.get("SPEECH_REGION") or os.environ.get("AZURE_SPEECH_REGION")


def speech_key() -> str | None:
    return os.environ.get("SPEECH_KEY") or os.environ.get("AZURE_SPEECH_KEY")


async def entra_speech_token() -> str:
    resource_id = os.environ.get("SPEECH_RESOURCE_ID", "").strip()
    if not resource_id:
        raise SpeechAuthError("Missing SPEECH_KEY or SPEECH_RESOURCE_ID")
    global _credential, _token
    # DefaultAzureCredential does not cache Azure CLI tokens: locally each sentence of the
    # premium voice ran `az` (~2 s) before synthesis could start.
    async with _token_lock:
        if _token is None or _token.expires_on - time.time() < _REFRESH_MARGIN_S:
            if _credential is None:
                _credential = DefaultAzureCredential()
            _token = await _credential.get_token(_SCOPE)
    return f"aad#{resource_id}#{_token.token}"


async def speech_headers() -> dict[str, str]:
    if not speech_region():
        raise SpeechAuthError("Missing SPEECH_REGION")
    if key := speech_key():
        return {"Ocp-Apim-Subscription-Key": key}
    return {"Authorization": f"Bearer {await entra_speech_token()}"}
