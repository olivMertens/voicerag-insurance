"""Curated catalog of supported voices for Realtime API + Azure Speech Avatar/TTS.

Sources verified against Microsoft Learn (June 2026):
- Realtime: https://learn.microsoft.com/azure/ai-services/openai/how-to/realtime-audio
- Speech HD voices: https://learn.microsoft.com/azure/ai-services/speech-service/openai-voices
- Dragon HD Omni (preview): https://learn.microsoft.com/azure/ai-services/speech-service/
  language-support?tabs=tts (see HD Omni section)
- MAI-Voice family (preview): https://learn.microsoft.com/azure/ai-services/speech-service/mai-voices
- MAI-Transcribe (preview): https://learn.microsoft.com/azure/ai-services/speech-service/mai-transcribe

IMPORTANT — Expressivity control:
Azure Speech HD/HD Omni and MAI-Voice voices do NOT expose an SSML `temperature` attribute.
Expressivity is controlled via:
  - `<mstts:express-as style="..." styledegree="...">` — speaking style + intensity
  - `<prosody rate="..." pitch="..." volume="...">` — speed / pitch / volume
HD Omni and MAI-Voice-2 additionally auto-detect context/emotion from the text itself.
MAI-Voice-1 supports a rich set of styles (anger, happiness, joy, professional, ...).
"""

from __future__ import annotations

import re

# Realtime API voices (gpt-realtime / gpt-realtime-mini, GA Aug 2025)
REALTIME_VOICES: tuple[str, ...] = (
    "alloy",
    "ash",
    "ballad",
    "cedar",
    "coral",
    "echo",
    "marin",
    "sage",
    "shimmer",
    "verse",
)

# Azure Speech TTS — Dragon HD Latest Neural (GA)
DRAGON_HD_FR = (
    "fr-FR-Vivienne:DragonHDLatestNeural",
    "fr-FR-Remy:DragonHDLatestNeural",
)
DRAGON_HD_EN = (
    "en-US-Andrew:DragonHDLatestNeural",
    "en-US-Ava:DragonHDLatestNeural",
    "en-US-Brian:DragonHDLatestNeural",
    "en-US-Emma:DragonHDLatestNeural",
)

# Dragon HD Omni (preview, 700+ multilingual voices, auto-emotion)
DRAGON_HD_OMNI_FR = (
    "fr-FR-Vivienne:DragonHDOmniLatestNeural",
    "fr-FR-Remy:DragonHDOmniLatestNeural",
)
DRAGON_HD_OMNI_EN = (
    "en-US-Andrew3:DragonHDOmniLatestNeural",
    "en-US-Aria:DragonHDOmniLatestNeural",
)

# MAI-Voice-2 (preview, multilingual prebuilt voices, 10+ languages)
# Send via Azure Speech REST cognitiveservices/v1 with the voice name in <voice name="...">.
# Source: https://learn.microsoft.com/azure/ai-services/speech-service/mai-voices
MAI_VOICE_2: tuple[str, ...] = (
    # French (France)
    "fr-FR-Soleil:MAI-Voice-2",  # Female
    "fr-FR-Marc:MAI-Voice-2",  # Male
    # English (US)
    "en-US-Harper:MAI-Voice-2",  # Female (rich style support)
    "en-US-Olivia:MAI-Voice-2",  # Female (full style support)
    "en-US-Ethan:MAI-Voice-2",  # Male (full style support)
    "en-US-Grant:MAI-Voice-2",  # Male
    "en-US-Iris:MAI-Voice-2",  # Female
    "en-US-Jasper:MAI-Voice-2",  # Male
    # English (Australia)
    "en-AU-Lisa:MAI-Voice-2",  # Female
    # Spanish
    "es-MX-Valeria:MAI-Voice-2",  # Female (Mexico)
    "es-MX-Alejo:MAI-Voice-2",  # Male (Mexico)
    "es-ES-Marta:MAI-Voice-2",  # Female (Spain)
    # German
    "de-DE-Klaus:MAI-Voice-2",  # Male
    "de-DE-Mia:MAI-Voice-2",  # Female
    # Italian
    "it-IT-Luca:MAI-Voice-2",  # Male
    "it-IT-Rosa:MAI-Voice-2",  # Female
    # Portuguese (Brazil)
    "pt-BR-Luana:MAI-Voice-2",  # Female
    "pt-BR-Caio:MAI-Voice-2",  # Male
    "pt-BR-Pedro:MAI-Voice-2",  # Male
    "pt-BR-Rafael:MAI-Voice-2",  # Male
    # Portuguese (Portugal)
    "pt-PT-Rui:MAI-Voice-2",  # Male
    # Chinese (Mandarin)
    "zh-CN-Mei:MAI-Voice-2",  # Female
    "zh-CN-Bo:MAI-Voice-2",  # Male
    "zh-CN-Lan:MAI-Voice-2",  # Female
    # Hindi
    "hi-IN-Arjun:MAI-Voice-2",  # Male
    "hi-IN-Dhruv:MAI-Voice-2",  # Male
    "hi-IN-Kavya:MAI-Voice-2",  # Female
    "hi-IN-Priya:MAI-Voice-2",  # Female
    # Hungarian
    "hu-HU-Bence:MAI-Voice-2",  # Male
    "hu-HU-Levente:MAI-Voice-2",  # Male
    "hu-HU-Lilla:MAI-Voice-2",  # Female
    "hu-HU-Réka:MAI-Voice-2",  # Female
    # Korean
    "ko-KR-Hana:MAI-Voice-2",  # Female
    "ko-KR-Junho:MAI-Voice-2",  # Male
    # Dutch
    "nl-NL-Fleur:MAI-Voice-2",  # Female
    "nl-NL-Sander:MAI-Voice-2",  # Male
    # Romanian
    "ro-RO-Andrei:MAI-Voice-2",  # Male
    "ro-RO-Elena:MAI-Voice-2",  # Female
    "ro-RO-Ioana:MAI-Voice-2",  # Female
    "ro-RO-Radu:MAI-Voice-2",  # Male
    # Russian
    "ru-RU-Lev:MAI-Voice-2",  # Male
    "ru-RU-Masha:MAI-Voice-2",  # Female
    # Thai
    "th-TH-Krit:MAI-Voice-2",  # Male
    "th-TH-Nattapong:MAI-Voice-2",  # Male
    # Turkish
    "tr-TR-Aydin:MAI-Voice-2",  # Male
    "tr-TR-Elif:MAI-Voice-2",  # Female
)

# MAI-Voice-1 (preview, US English, 6 prebuilt voices, rich style control)
# Doc casing uses lowercase locale (en-us-...) but Azure Speech is case-insensitive.
MAI_VOICE_1_EN: tuple[str, ...] = (
    "en-US-Grant:MAI-Voice-1",
    "en-US-Iris:MAI-Voice-1",
    "en-US-Jasper:MAI-Voice-1",
    "en-US-Joy:MAI-Voice-1",
    "en-US-June:MAI-Voice-1",
    "en-US-Reed:MAI-Voice-1",
)

AVATAR_VOICES_BY_LANG: dict[str, tuple[str, ...]] = {
    "fr-FR": DRAGON_HD_FR + DRAGON_HD_OMNI_FR,
    "en-US": DRAGON_HD_EN + DRAGON_HD_OMNI_EN,
}

# Full catalog of voices the Speech TTS endpoint accepts (excludes Realtime voices,
# which are validated separately).
ALL_SPEECH_VOICES: tuple[str, ...] = (
    DRAGON_HD_FR
    + DRAGON_HD_EN
    + DRAGON_HD_OMNI_FR
    + DRAGON_HD_OMNI_EN
    + MAI_VOICE_2
    + MAI_VOICE_1_EN
)

DEFAULT_AVATAR_VOICE_FR = "fr-FR-Vivienne:DragonHDLatestNeural"
DEFAULT_AVATAR_VOICE_EN = "en-US-Ava:DragonHDLatestNeural"

# MAI-Transcribe models (preview) — Speech-to-Text via the LLM Speech REST API
# (`/speechtotext/transcriptions:transcribe?api-version=2025-10-15` with
# `enhancedMode.model`). NOT compatible with the Azure OpenAI Realtime API's
# `input_audio_transcription.model` field — Realtime only accepts whisper-1 /
# gpt-4o-transcribe. MAI-Transcribe also works in Voice Live, which is a
# different endpoint than this app uses; current Voice Live docs show
# mai-transcribe-1 for live session input transcription, while 1.5 remains
# available through Speech REST.
# Source: https://learn.microsoft.com/azure/ai-services/speech-service/mai-transcribe
MAI_TRANSCRIBE_MODELS: tuple[str, ...] = (
    "mai-transcribe-1.5",
    "mai-transcribe-1",
)

# Models valid for Azure OpenAI Realtime API `input_audio_transcription.model`.
# Source: https://learn.microsoft.com/azure/ai-services/openai/how-to/realtime-audio
REALTIME_TRANSCRIPTION_MODELS: tuple[str, ...] = (
    "whisper-1",
    "gpt-4o-transcribe",
    "gpt-4o-mini-transcribe",
)

# Allowed values for the standalone Speech batch transcription endpoint
# (`/api/speech/transcribe`) — Whisper + MAI-Transcribe.
SPEECH_TRANSCRIBE_MODELS: tuple[str, ...] = ("whisper-1",) + MAI_TRANSCRIBE_MODELS

# Backwards-compat alias used by app.py / runtime config — exposes the union
# of models the realtime relay can advertise.
SUPPORTED_TRANSCRIPTION_MODELS: tuple[str, ...] = REALTIME_TRANSCRIPTION_MODELS


_LOCALE_RE = re.compile(r"^([a-z]{2}-[A-Z]{2})-")


def detect_voice_locale(voice: str, default: str = "fr-FR") -> str:
    """Extract the BCP-47 locale prefix from a voice id like `fr-FR-Soleil:MAI-Voice-2`."""
    m = _LOCALE_RE.match(voice or "")
    return m.group(1) if m else default


def is_mai_voice(voice: str) -> bool:
    return ":MAI-Voice-" in (voice or "")


# Supported expressive styles for HD voices (subset that work cross-locale)
SUPPORTED_STYLES: tuple[str, ...] = (
    "neutral",
    "cheerful",
    "empathetic",
    "serious",
    "friendly",
    "calm",
    "excited",
    "whispering",
)


def build_hd_ssml(
    text: str,
    voice: str,
    *,
    style: str = "neutral",
    style_degree: float = 1.0,
    rate: str = "0%",
    pitch: str = "0%",
    lang: str = "fr-FR",
) -> str:
    """Build SSML for Azure Speech HD/HD Omni and MAI premium voices.

    Args:
        text: plain text to speak.
        voice: voice short name (e.g. `fr-FR-Vivienne:DragonHDLatestNeural`).
        style: expressive style (`neutral`, `cheerful`, `empathetic`, ...).
               Use `neutral` to skip the express-as wrapper. MAI voices have
               voice-specific style support, so the generic wrapper is skipped.
        style_degree: 0.01–2.0 intensity multiplier (HD voices accept up to 2).
        rate: relative rate string (e.g. `+10%`, `-5%`, `0%`).
        pitch: relative pitch string (e.g. `+2%`, `-3%`).
        lang: BCP-47 locale.
    """
    style_degree = max(0.01, min(2.0, float(style_degree)))

    inner = f'<prosody rate="{rate}" pitch="{pitch}">{text}</prosody>'
    if style and style.lower() != "neutral" and not is_mai_voice(voice):
        inner = (
            f'<mstts:express-as style="{style}" styledegree="{style_degree:.2f}">'
            f"{inner}"
            "</mstts:express-as>"
        )

    return (
        f'<speak version="1.0" xml:lang="{lang}" '
        'xmlns:mstts="http://www.w3.org/2001/mstts">'
        f'<voice name="{voice}">{inner}</voice></speak>'
    )


# Backwards-compat alias (do NOT use — temperature is not a real SSML attr).
# Kept only to avoid import errors during incremental refactor.
def build_hd_omni_ssml(
    text: str, voice: str, temperature: float = 0.7, lang: str = "fr-FR"
) -> str:
    """DEPRECATED. Maps `temperature` to `styledegree` for the `cheerful` style."""
    return build_hd_ssml(
        text,
        voice,
        style="cheerful" if temperature > 0.1 else "neutral",
        style_degree=max(0.01, min(2.0, temperature * 2.0)),
        lang=lang,
    )
