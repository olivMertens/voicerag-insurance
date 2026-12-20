import time

import pytest
from azure.core.credentials import AccessToken

import speech_auth


class _Credential:
    def __init__(self, lifetime_s: float = 3600):
        self.scopes: list[str] = []
        self.lifetime_s = lifetime_s

    async def get_token(self, scope):
        self.scopes.append(scope)
        return AccessToken("entra-token", int(time.time() + self.lifetime_s))


@pytest.fixture
def keyless(monkeypatch):
    for name in ("SPEECH_KEY", "AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("SPEECH_REGION", "swedencentral")
    monkeypatch.setattr(speech_auth, "_credential", _Credential())
    monkeypatch.setattr(speech_auth, "_token", None)


async def test_keyless_speech_uses_entra_resource_token(keyless, monkeypatch):
    monkeypatch.setenv(
        "SPEECH_RESOURCE_ID", "/subscriptions/s/resourceGroups/r/providers/x/accounts/a"
    )

    headers = await speech_auth.speech_headers()

    assert headers == {
        "Authorization": "Bearer aad#/subscriptions/s/resourceGroups/r/providers/x/accounts/a#entra-token"
    }
    assert (
        speech_auth._credential.scopes[-1]
        == "https://cognitiveservices.azure.com/.default"
    )


async def test_key_takes_precedence_and_missing_config_fails(keyless, monkeypatch):
    monkeypatch.delenv("SPEECH_RESOURCE_ID", raising=False)
    with pytest.raises(speech_auth.SpeechAuthError, match="SPEECH_RESOURCE_ID"):
        await speech_auth.speech_headers()

    monkeypatch.setenv("SPEECH_KEY", "k")
    assert await speech_auth.speech_headers() == {"Ocp-Apim-Subscription-Key": "k"}


async def test_entra_token_is_reused_until_it_nears_expiry(keyless, monkeypatch):
    monkeypatch.setenv("SPEECH_RESOURCE_ID", "/subscriptions/s/accounts/a")

    await speech_auth.speech_headers()
    await speech_auth.speech_headers()
    assert len(speech_auth._credential.scopes) == 1

    # A token inside the refresh margin is replaced before it is used.
    monkeypatch.setattr(speech_auth, "_credential", _Credential(lifetime_s=60))
    monkeypatch.setattr(speech_auth, "_token", None)
    await speech_auth.speech_headers()
    await speech_auth.speech_headers()
    assert len(speech_auth._credential.scopes) == 2
