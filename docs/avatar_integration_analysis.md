# Avatar & Voice Architecture — Azure Speech + GPT Realtime 1.5

## Architecture Overview

Three distinct audio paths in a hybrid voice architecture:

```mermaid
flowchart TD
    subgraph Browser
        Mic[🎙 Microphone]
        VoiceUI[Voice Mode]
        TextUI[Text Mode]
        AvatarUI[Avatar Video]
    end
    subgraph Backend
        RTMT[RTMiddleTier\nResponse State Machine]
        ChatAPI[ChatHandler /api/chat]
        TTS[Speech TTS /api/speech/synthesize]
    end
    subgraph Azure
        RT[GPT Realtime 1.5]
        Audio[GPT Audio 1.5]
        Search[Azure AI Search]
        Speech[Azure Speech Dragon V3]
        Avatar[Azure Speech Avatar]
    end
    Mic -->|PCM16| RTMT <-->|WS| RT
    RTMT -->|RAG| Search
    TextUI -->|HTTP| ChatAPI --> Audio
    ChatAPI --> Search
    VoiceUI -->|text deltas| AvatarUI <-->|WebRTC| Avatar
    TTS --> Speech
```

## Voice Paths

| Path | Protocol | Voices | Latency |
|---|---|---|---|
| **Voice** | WebSocket → Realtime 1.5 | alloy, ash, ballad, cedar, coral, echo, marin, sage, shimmer, verse | ~200ms |
| **Text** | HTTP → Audio 1.5 | Same 10 | ~1-2s |
| **Avatar** | WebRTC → Speech SDK | Dragon V3 HD (Vivienne, Remy, Ava, Andrew...) | ~300ms |

## Hybrid: Realtime 1.5 + Dragon V3 TTS

```mermaid
flowchart LR
    User[🎙 User] -->|Audio| RT[Realtime 1.5\nmodalities: text]
    RT -->|text.delta| BE[RTMiddleTier]
    BE -->|Sentences| TTS[Speech TTS\nDragon V3]
    TTS -->|HD Audio| Speaker[🔊]
```

1. Set `modalities: ["text"]` (disable native audio)
2. Stream `response.text.delta` → buffer sentences
3. `POST /api/speech/synthesize` with Dragon V3 voice
4. Play HD audio back

**Trade-off**: +200-400ms for HD quality. Best for Avatar mode.

## Dragon V3 Voices

| Voice | Gender | Locale |
|---|---|---|
| `fr-FR-Vivienne:DragonHDLatestNeural` | Female | French |
| `fr-FR-Remy:DragonHDLatestNeural` | Male | French |
| `en-US-Ava:DragonHDLatestNeural` | Female | English US |
| `en-US-Andrew:DragonHDLatestNeural` | Male | English US |
| `en-GB-Ada:DragonHDLatestNeural` | Female | English UK |
| `en-GB-Ollie:DragonHDLatestNeural` | Male | English UK |

## Key Files

| File | Purpose |
|---|---|
| `rtmt.py` | WebSocket relay + response state machine + semantic VAD |
| `app.py` | Routes, tokens, TTS endpoint |
| `ragtools.py` | RAG tool definitions |
| `useAvatar.ts` | Avatar WebRTC + Speech SDK |
| `useRealtime.tsx` | Voice mode WebSocket |

## Deployment

```bash
azd env set AZURE_OPENAI_REALTIME_MODEL_TYPE gpt-realtime-1.5
azd up
```

GlobalStandard in **East US 2** / **Sweden Central**.
- **Frontend**: `useAvatar` hook manages WebRTC video/audio via `microsoft-cognitiveservices-speech-sdk`.
- **Voice**: Azure Neural Voices (supports **Dragon HD Omni** variants).
- **Environment**: Speech resource `insurance-realtime-swfoundry` (**swedencentral**), OpenAI `gpt-realtime`.

## 🏗 Architecture
```mermaid
flowchart LR
  User((🎙 User)) -->|Audio| RealtimeWS[GPT-4o Realtime WS]
  RealtimeWS -->|Text deltas| AvatarBridge
  AvatarBridge -->|Text| SpeechSDK
  SpeechSDK -->|WebRTC| AvatarSvc[Azure Speech Avatar]
  AvatarSvc -->|Video+Audio| BrowserAvatar
```

## 🔑 Environment Variables
**Backend**
```
SPEECH_KEY=<speech-key>
SPEECH_REGION=swedencentral
SPEECH_ENDPOINT=https://insurance-realtime-swfoundry.cognitiveservices.azure.com/
AZURE_OPENAI_ENDPOINT=https://insurance-realtime-swfoundry.openai.azure.com/
AZURE_OPENAI_DEPLOYMENT=gpt-realtime
AZURE_OPENAI_AUDIO_DEPLOYMENT=gpt-audio
```

**Frontend** (`.env`)
```
VITE_FEATURE_AVATAR=true
VITE_SPEECH_ENDPOINT=https://insurance-realtime-swfoundry.cognitiveservices.azure.com/
VITE_AVATAR_VOICE=fr-FR-DeniseNeural
VITE_AVATAR_CHARACTER=lisa
VITE_AVATAR_STYLE=casual-sitting
```

## 🧩 Backend Implementation
- **File**: `app/backend/app.py`
  - `GET /api/speech/token` → `{ token, region }`
  - `GET /api/avatar/token` → relay token for WebRTC
- **Deps**: `azure-cognitiveservices-speech`, `requests`
- **Text Bridge**: Realtime text deltas buffered and sent to avatar (sentence-level flush)

## 🪄 Frontend Implementation
- **Hook**: `src/hooks/useAvatar.ts`
  - `connect({ voiceName, avatarCharacter, avatarStyle })`
  - `speak(text)`: queues speech
  - `listVoices()`, `listAvatars()` uses Speech SDK
  - Supports `VITE_SPEECH_ENDPOINT` override
- **UI**: `AvatarView` component, toggles in `App.tsx`, voice/avatar/style selectors
- **Voices**: includes **Dragon HD Omni** names:
  - `en-US-DragonHDOmniMultilingualNeural`
  - `en-US-DragonHDOmniLatestNeural`
  - `en-US-DragonHDOmniNeural`

## 📦 Docker & Build
- **Dockerfile (`app/Dockerfile`)**
  - Stage 1: `npm install && npm run build` (frontend)
  - Stage 2: `pip install uv && uv pip install --system -r requirements.txt`
  - Copy `dist` → `/app/static`
  - Gunicorn aiohttp worker

## 🧪 Manual Test Steps
1. **Backend tokens**
   ```bash
   curl http://localhost:8000/api/speech/token
   curl http://localhost:8000/api/avatar/token
   ```
2. **Frontend**
   - Enable avatar toggle
   - Select **Dragon** voice
   - Verify video renders, speech plays
3. **Realtime**
   - Speak; ensure text deltas drive avatar; audio muted when avatar enabled

## 🚀 Deployment (azd)
```bash
azd env select insurance-realtime
azd up   # or azd deploy
```
- Container App builds frontend + backend
- Speech/OpenAI resource: `insurance-realtime-swfoundry` (swedencentral)

## ℹ Notes
- Local VSCode error: install deps for intellisense `cd app/frontend && npm install`
- In container, deps are installed during build; build will succeed.
