# Expert Reference — Azure OpenAI Realtime API (Python + TypeScript)

> Synthesized from official Microsoft Learn documentation (June 2026).
> Covers: Realtime Audio API, Preview→GA migration, Speech Service regions, TTS HD voices.
> Includes both Python (backend) and TypeScript (frontend) specifics.

---

## 1. SDK Compatibility Matrix

### Python (Backend)

| Package | pyproject.toml min | Installed (uv.lock) | GA Realtime min | Status |
|---|---|---|---|---|
| `openai` | `>=1.58.0` | `2.29.0` | `>=1.54.0` | ✅ Compatible |
| `azure-identity` | `>=1.18.0` | `1.25.3` | any | ✅ Compatible |
| `azure-cognitiveservices-speech` | `>=1.49.0` | `1.50.0` | `>=1.40.0` | ✅ Compatible |
| `aiohttp` | `>=3.9.3` | `3.13.3` | N/A (custom WS) | ✅ Compatible |

**Python version**: requires `>=3.11` (pyproject.toml). MS docs recommend `>=3.10`.

### Install for Realtime (if using openai SDK directly)
```bash
pip install "openai[realtime]>=1.58.0"
pip install azure-identity
```
> This project uses a **custom aiohttp WebSocket relay** (`rtmt.py`), not the openai SDK's
> built-in realtime client. The openai SDK is used only for text-mode chat completions
> in `chat_handler.py`.

### TypeScript / JavaScript (Frontend)

| Package | package.json | Purpose | Status |
|---|---|---|---|
| `microsoft-cognitiveservices-speech-sdk` | `^1.49.0` | Avatar WebRTC (AvatarSynthesizer) | ✅ Compatible (min 1.40.0 for Avatar) |
| `react-use-websocket` | `^4.11.1` | WebSocket hook for Realtime API relay | ✅ Compatible |
| `typescript` | `^5.7.2` | Type checking | ✅ Compatible |
| `vite` | `^6.0.3` | Build tool | ✅ Compatible |

**Node/npm**: Frontend is built during Docker multi-stage build (Vite → static files served by aiohttp).

### Install for Avatar (npm)
```bash
npm install microsoft-cognitiveservices-speech-sdk@^1.49.0
npm install react-use-websocket@^4.11.1
```

---

## 2. Realtime API — Endpoint Formats

### GA Endpoint (used by `rtmt.py`)
```
wss://<resource>.openai.azure.com/openai/v1/realtime?model=<deployment>
```
- No `api-version` parameter needed
- No `OpenAI-Beta` header needed
- Requires `openai>=1.54.0`

### Retired preview endpoint
```
wss://<resource>.openai.azure.com/openai/realtime?api-version=2025-04-01-preview&deployment=<name>
```
Microsoft retired the preview API on April 30, 2026. On this project's resource it now fails
with `realtime_beta_access_required` ("The Realtime preview API is no longer available for
this request. Please migrate from the preview API to the v1 API."), so `rtmt.py` is GA-only
and `AZURE_OPENAI_REALTIME_API_VERSION` / `AZURE_OPENAI_REALTIME_USE_GA` are no longer read.

---

## 3. Preview → GA Migration Guide

**Status**: done in `rtmt.py` (verified live with two simultaneous connections, persona and tool calls).

### Endpoint Changes
| Aspect | Preview | GA |
|---|---|---|
| Path | `/openai/realtime` | `/openai/v1/realtime` |
| Query params | `api-version=2025-04-01-preview&deployment=<name>` | `model=<deployment>` |
| Header | `OpenAI-Beta: realtime=v1` | *(removed)* |

### Event Name Changes (CRITICAL)
| Preview Event | GA Event |
|---|---|
| `response.audio.delta` | `response.output_audio.delta` |
| `response.audio.done` | `response.output_audio.done` |
| `response.text.delta` | `response.output_text.delta` |
| `response.text.done` | `response.output_text.done` |
| `response.audio_transcript.delta` | `response.output_audio_transcript.delta` |
| `response.audio_transcript.done` | `response.output_audio_transcript.done` |
| *(none)* | `conversation.item.added`, `conversation.item.done` |

`response.content_part.added/done` and `conversation.item.input_audio_transcription.completed`
keep their names. Voice Live still sends the preview names, so `useRealtime.tsx` accepts both.

### Session Configuration Changes
`RTMiddleTier._realtime_session()` builds the GA shape from the browser's request:
```python
{
    "type": "session.update",
    "session": {
        "type": "realtime",                      # required
        "output_modalities": ["audio"],          # ["audio"] (with transcript) OR ["text"], never both
        "instructions": "...",                   # AgentProfile + persona of this connection
        "audio": {
            "input": {
                "turn_detection": {"type": "server_vad"},
                "transcription": {"model": "whisper-1", "language": "fr"},  # server setting
            },
            "output": {"voice": "marin"},
        },
        "tools": [...],
        "tool_choice": "auto",
        "max_output_tokens": 1024,
    }
}
```
GA rejects the preview fields at the top level (`Unknown parameter: 'session.turn_detection'`)
and has no session `temperature`.

### Files involved
1. **`rtmt.py`** — `_forward_messages_inner()` (GA path), `_realtime_session()`, GA event `case`s
2. **`app/frontend/src/hooks/useRealtime.tsx`** — accepts preview and GA event names

### Unchanged Events (no migration needed)
- `session.created`, `session.updated`
- `response.created`, `response.done`
- `response.output_item.added`, `response.output_item.done`
- `response.function_call_arguments.delta`, `response.function_call_arguments.done`
- `conversation.item.created`
- `input_audio_buffer.append`, `input_audio_buffer.clear`, `input_audio_buffer.commit`
- `conversation.item.input_audio_transcription.completed`

---

## 4. Supported Realtime Models (Azure)

| Model | Version | Notes |
|---|---|---|
| `gpt-4o-realtime-preview` | 2024-12-17 | Legacy preview, deprecating |
| `gpt-4o-mini-realtime-preview` | 2024-12-17 | Legacy preview, deprecating |
| `gpt-realtime` | 2025-08-28 | GA successor |
| `gpt-realtime-mini` | 2025-10-06, 2025-12-15 | GA mini |
| `gpt-realtime-1.5` | 2026-02-23 | Offered in the settings for comparison only (Voice Live and Realtime): opens most spoken replies with a stray token, audible in ~6–8 % |
| **`gpt-realtime-2.1`** | 2026-07-07 | GA, default for Voice Live and the Realtime fallback |
| `gpt-realtime-2.1-mini` | 2026-07-07 | GA mini (Voice Live Standard tier), offered in the settings |

### Supported Realtime Voices
`alloy`, `ash`, `ballad`, `cedar`, `coral`, `echo`, `marin`, `sage`, `shimmer`, `verse`

---

## 5. Authentication (Python / aiohttp)

### API Key (current project approach in rtmt.py)
```python
headers["api-key"] = self.key
```

### Entra ID / DefaultAzureCredential (recommended)
```python
from azure.identity import DefaultAzureCredential, get_bearer_token_provider

credential = DefaultAzureCredential()
token_provider = get_bearer_token_provider(credential, "https://cognitiveservices.azure.com/.default")
headers["Authorization"] = f"Bearer {token_provider()}"
```

### Using openai SDK directly (for reference)
```python
from openai import AzureOpenAI
from azure.identity import DefaultAzureCredential, get_bearer_token_provider

credential = DefaultAzureCredential()
token_provider = get_bearer_token_provider(credential, "https://cognitiveservices.azure.com/.default")

client = AzureOpenAI(
    azure_endpoint="https://<resource>.openai.azure.com",
    azure_ad_token_provider=token_provider,
    api_version="2025-04-01-preview",  # or omit for GA
)
```

---

## 6. Response State Machine Pattern (Project-Specific)

This project does NOT use the openai SDK's realtime client. It implements a custom
WebSocket relay in `rtmt.py` with a response state machine:

```
[IDLE] → response.create() → [ACTIVE] → response.done → [IDLE]
                                   ↓ (tool call)
                              _handle_tool_call_bg()
                                   ↓
                              continuation response.create(tools=[])
                              (skipped if the response already spoke, or for SILENT_TOOLS)
                                   ↓
                              tool result → response.create()
                              (skipped for a SILENT_TOOLS call after the spoken answer)
```

`gpt-realtime-2.1` speaks a preamble before its tool calls and ignores the "under 10 words"
acknowledgment limit when it already has the search result, so these two skips prevent it from
answering twice. Measured on spoken questions through `/realtime`: 2.1 went from 4.5 to 2 spoken
responses per turn, and the answer now starts 0.4 s after the last tool (6.9 s before); 1.5 is
unchanged except for the acknowledgment it no longer says before `report_grounding`.

**Key rule**: NEVER call `server_ws.send_json({"type": "response.create"})` directly.
Always go through `_create_response_when_idle()` which uses:
- `_response_lock` (asyncio.Lock) — serializes callers
- `_response_idle` (asyncio.Event) — blocks until previous response completes

This state belongs to one browser connection: `_websocket_handler()` calls
`_new_connection()`, which copies the shared settings and resets the lock, event,
pending tools, transcript buffers and spans. Two simultaneous `/realtime` calls never
share a state machine. The persona comes from `?persona=proactive` on that connection.

---

## 7. Frontend WebSocket Relay (TypeScript)

The frontend connects to the backend relay via `react-use-websocket`, NOT directly to Azure OpenAI.

### Connection Flow (`useRealtime.tsx`)
```
Browser → ws://localhost:8765/realtime → rtmt.py → wss://Azure OpenAI Realtime API
```

```typescript
// useRealtime.tsx — WebSocket endpoint
const wsEndpoint = useDirectAoaiApi
    ? `${aoaiEndpointOverride}/openai/v1/realtime?api-key=...&deployment=...`
    : `/realtime`;  // ← Normal mode: proxied through backend

const { sendJsonMessage } = useWebSocket(connected ? wsEndpoint : null, { ... });
```

### Session Update (TypeScript types in `types.ts`)
```typescript
export type SessionUpdateCommand = {
    type: "session.update";
    session: {
        turn_detection?: { type: "server_vad" | "none" };
        input_audio_transcription?: { model: "whisper-1" };
        modalities?: string[];  // Always ["text", "audio"]
    };
};
```

### Preview Event Names Used in Frontend
The frontend `onMessageReceived()` switch statement uses **Preview** event names:
```typescript
switch (message.type) {
    case "response.done":                    // ← unchanged in GA
    case "response.audio.delta":             // ← GA: "response.output_audio.delta"
    case "response.audio_transcript.delta":  // ← GA: "response.output_audio_transcript.delta"
    case "response.text.delta":              // ← GA: "response.output_text.delta"
    case "input_audio_buffer.speech_started": // ← unchanged in GA
    case "conversation.item.input_audio_transcription.completed": // ← unchanged
    case "extension.middle_tier_tool_response": // ← custom event from rtmt.py
    case "error":
}
```

**GA migration impact**: 3 case labels must be renamed.
Corresponding TypeScript types to update in `types.ts`:
- `ResponseAudioDelta.type` → `"response.output_audio.delta"`
- `ResponseAudioTranscriptDelta.type` → `"response.output_audio_transcript.delta"`
- `ResponseTextDelta.type` → `"response.output_text.delta"`

### Audio Buffer Commands (TypeScript)
```typescript
// Send mic audio to backend relay
sendJsonMessage({ type: "input_audio_buffer.append", audio: base64Audio });

// Clear audio buffer (e.g., on mute)
sendJsonMessage({ type: "input_audio_buffer.clear" });
```

---

## 8. Avatar Integration (TypeScript)

### Architecture
```
useAvatar.ts → fetch /api/speech/token → SpeechConfig
             → fetch /api/avatar/token → ICE servers
             → AvatarSynthesizer.startAvatarAsync(RTCPeerConnection)
             → WebRTC video/audio tracks
```

### SDK Usage (`useAvatar.ts`)
```typescript
// The SDK (~470 kB) is a separate chunk, downloaded only when the avatar connects,
// in parallel with the token requests.
const [{ token, region }, relay, SpeechSDK] = await Promise.all([fetchSpeechToken(), fetchAvatarRelayToken(), loadSpeechSDK()]);

// Speech config from token endpoint
const speechConfig = SpeechSDK.SpeechConfig.fromAuthorizationToken(token, region);
speechConfig.speechSynthesisVoiceName = "fr-FR-Vivienne:DragonHDLatestNeural";

// Avatar config
const avatarConfig = new SpeechSDK.AvatarConfig(character, style, videoFormat);
avatarConfig.backgroundColor = "#FFFFFFFF";

// WebRTC peer connection — only TURN servers, not STUN
const pc = new RTCPeerConnection({ iceServers: turnOnlyServers });
pc.addTransceiver("video", { direction: "sendrecv" });
pc.addTransceiver("audio", { direction: "sendrecv" });

// Start avatar
const avatarSynthesizer = new SpeechSDK.AvatarSynthesizer(speechConfig, avatarConfig);
await avatarSynthesizer.startAvatarAsync(pc);
```

### Key Avatar Patterns
- **Token endpoints**: `/api/speech/token` (Speech auth) + `/api/avatar/token` (relay/ICE)
- **ICE servers**: Filter to `turn:` URLs only (skip `stun:` per Azure docs)
- **Track handling**: Separate video track → `<video>` element, audio track → dynamic `<audio>` element
- **Speak queue**: `speakQueueRef` serializes speak calls to prevent overlap
- **Photo avatar**: Set `avatarConfig.photoAvatarBaseModel = "vasa-1"` for photo/custom types
- **Crop mode**: `visage` crops to face region (640,0)→(1320,1080), `entier` shows full body
- **Synthesis language**: set `speechConfig.speechSynthesisLanguage` to the voice locale.
  `speakTextAsync` wraps text in `<speak xml:lang='en-US'>` by default, so a multilingual
  Dragon HD voice reads an isolated `7` as "seven" instead of "sept"

### Avatar Environment Variables (Frontend)
```
VITE_AVATAR_VOICE       — Default voice (e.g., "fr-FR-Vivienne:DragonHDLatestNeural")
VITE_AVATAR_CHARACTER   — Avatar character (e.g., "lisa")
VITE_AVATAR_STYLE       — Avatar style (e.g., "casual-sitting")
VITE_SPEECH_ENDPOINT    — Optional custom Speech endpoint
```

---

## 9. Azure Speech Service — TTS Avatar Regions

### Avatar-Supported Regions
| Region | Text-to-Speech Avatar |
|---|---|
| `eastus2` | ✅ (also supports WebRTC) |
| `northeurope` | ✅ |
| `southcentralus` | ✅ |
| `southeastasia` | ✅ |
| `swedencentral` | ✅ (also supports WebRTC) |
| `westeurope` | ✅ |
| `westus2` | ✅ |

**WebRTC (for avatar streaming)**: Only `eastus2` and `swedencentral`.
This project uses WebRTC via `useAvatar.ts` → must deploy Speech resource in one of these 2 regions.

### Avatar SDK Setup (Python)
```python
import azure.cognitiveservices.speech as speechsdk

speech_config = speechsdk.SpeechConfig(
    subscription="<SPEECH_KEY>",
    region="<SPEECH_REGION>"  # eastus2 or swedencentral for WebRTC
)
speech_config.speech_synthesis_voice_name = "fr-FR-Vivienne:DragonHDLatestNeural"
```

---

## 10. HD Voices — Dragon HD & Dragon HD Omni

### French HD Voices (GA) — Used by this project
| Voice Name | Gender | Status | Locale |
|---|---|---|---|
| `fr-FR-Vivienne:DragonHDLatestNeural` | Female | **GA** | French (France) |
| `fr-FR-Remy:DragonHDLatestNeural` | Male | **GA** | French (France) |
| `fr-CA-Sylvie:DragonHDLatestNeural` | Female | GA | French (Canada) |
| `fr-CA-Thierry:DragonHDLatestNeural` | Male | GA | French (Canada) |

### HD Voice Regions
HD voices are available in: `canadacentral`, `centralindia`, `eastus`, `eastus2`,
`francecentral`, `southeastasia`, `swedencentral`, `westeurope`, `westus2`

### HD Voice SSML Example
```xml
<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis'
       xmlns:mstts='https://www.w3.org/2001/mstts' xml:lang='fr-FR'>
  <voice name='fr-FR-Vivienne:DragonHDLatestNeural'>
    <mstts:express-as style='friendly' styledegree='1.2'>
      <prosody rate='0%' pitch='0%'>Bonjour, je suis votre assistante Contoso.</prosody>
    </mstts:express-as>
  </voice>
</speak>
```

### Dragon HD Omni (Preview — next-gen)
- 700+ voices including AI-generated
- Advanced style control with natural language descriptions
- Currently available for `en-US-Ava`, `en-US-Andrew` + more
- Format: `<voice>:DragonHDOmniLatestNeural` (e.g. `en-US-Ava:DragonHDOmniLatestNeural`)

### MAI-Voice-1 / MAI-Voice-2 (Preview — Microsoft Foundry, June 2026)

Microsoft's first-party speech models, announced in the [June 2026 Foundry post](https://techcommunity.microsoft.com/blog/azure-ai-foundry-blog/new-mai-models-in-microsoft-foundry-across-text-image-voice-and-speech/4524632).
Routed through the **same** Azure Speech REST `cognitiveservices/v1` endpoint as Dragon HD —
just a different `<voice name="...">`. The existing `_runtime_ssml` + `/api/speech/synthesize`
flow in this repo works unchanged for standalone premium audio. Avatar support for
`:MAI-Voice-2` voices is not assumed; keep avatar selections on known Avatar-compatible
Dragon HD voices unless Azure Speech Avatar synthesis is verified for a MAI voice.

**MAI-Voice-2** (multilingual, gated voice prompting):

| Voice id | Locale | Gender |
|---|---|---|
| `fr-FR-Soleil:MAI-Voice-2` | French (France) | Female |
| `fr-FR-Marc:MAI-Voice-2` | French (France) | Male |
| `en-US-Harper:MAI-Voice-2` | English (US) | Female |
| `en-US-Olivia:MAI-Voice-2` | English (US) | Female |
| `en-US-Ethan:MAI-Voice-2` | English (US) | Male |
| `es-MX-Valeria:MAI-Voice-2` | Spanish (Mexico) | Female |
| `de-DE-Klaus:MAI-Voice-2` | German | Male |

**MAI-Voice-1** (en-US, expressive):
`en-US-Grant`, `en-US-Iris`, `en-US-Jasper`, `en-US-Joy`, `en-US-June`, `en-US-Reed`
— suffix all with `:MAI-Voice-1`. Supports rich `mstts:express-as` styles
(`anger`, `happiness`, `professional`, `whispering`, …).

```xml
<speak version='1.0' xmlns='https://www.w3.org/2001/10/synthesis'
       xmlns:mstts='https://www.w3.org/2001/mstts' xml:lang='fr-FR'>
  <voice name='fr-FR-Soleil:MAI-Voice-2'>
    <prosody rate='0%' pitch='0%'>Bonjour, je suis votre assistante Contoso.</prosody>
  </voice>
</speak>
```

MAI-Voice-2 style support is voice-specific. The current app therefore suppresses the
generic Pro Mode `hd_style` wrapper for MAI voices and relies on their natural prosody
unless a voice-specific style map is added later.

> ⚠️ MAI voices are **only** valid for the Speech / TTS path (standalone premium
> synthesis in this repo). The Realtime API and GPT-Audio API still only accept the 10 OpenAI
> voices (`alloy`, `ash`, `ballad`, `cedar`, `coral`, `echo`, `marin`, `sage`,
> `shimmer`, `verse`). Do **not** add MAI voices to `CompactVoiceSelector`.

### MAI-Transcribe-1.5 / MAI-Transcribe-1 (Preview)

Microsoft's first-party multilingual STT, **NOT** a drop-in for `whisper-1` in
the Azure OpenAI Realtime API. The Realtime `input_audio_transcription.model`
field only accepts `whisper-1`, `gpt-4o-transcribe`, and `gpt-4o-mini-transcribe`.
MAI-Transcribe is exposed through:

1. **Speech REST `/speechtotext/transcriptions:transcribe`** (batch / fast,
   recommended for non-realtime workflows). One-shot upload, returns full
   transcript JSON. This is what the demo wires up via `/api/speech/transcribe`.
2. **Voice Live API** — a different endpoint than `/openai/realtime`. The
   Voice Live defaults to `mai-transcribe-2.5` (preview); `mai-transcribe-2`
   remains selectable as the session input transcription model.

```bash
# Speech REST batch transcription with MAI-Transcribe-1.5
curl -X POST 'https://<resource>.cognitiveservices.azure.com/speechtotext/transcriptions:transcribe?api-version=2025-10-15' \
  -H "Ocp-Apim-Subscription-Key: $SPEECH_KEY" \
  -F "audio=@sample.wav;type=audio/wav" \
  -F 'definition={"locales":["fr","en"],"enhancedMode":{"enabled":true,"model":"mai-transcribe-1.5","transcribeStyle":"verbatim"}}'
```

In this repo:
- `AZURE_REALTIME_TRANSCRIPTION_MODEL` (env) → controls Realtime
  `input_audio_transcription.model`. Tops out at `gpt-4o-transcribe`.
- `AZURE_SPEECH_TRANSCRIBE_MODEL` (env, default `mai-transcribe-1.5`) →
  default for the standalone batch endpoint.
- `RTMiddleTier.transcription_model` field is plumbed through the
  `session.created` handler in `rtmt.py`. Allowed values:

| Where | Allowed model ids | Notes |
|---|---|---|
| Realtime `input_audio_transcription.model` | `whisper-1`, `gpt-4o-transcribe`, `gpt-4o-mini-transcribe` | GA. The MAI doc explicitly says MAI-Transcribe is not yet wired into `/openai/realtime`. |
| `/api/speech/transcribe` (this repo) | `whisper-1`, `mai-transcribe-1.5`, `mai-transcribe-1` | Preview for MAI. Requires a Foundry-tier Speech / AI Foundry resource. |
| Voice Live `input_audio_transcription.model` | `mai-transcribe-2.5`, `mai-transcribe-2` | Defaults to 2.5 (preview); uses `/voice-live/realtime`, not `/openai/realtime`. |

### Voice Live API SDK boundary

Voice Live is a separate live speech stack from this repo's `rtmt.py` Azure OpenAI
Realtime relay. Current Learn guidance uses:

- WebSocket endpoint:
  `wss://<resource>.services.ai.azure.com/voice-live/realtime?api-version=2026-07-15&model=<model>`
  or the legacy `<resource>.cognitiveservices.azure.com` host. The `api-version` is
  `VoiceLiveConfig.api_version` (env `AZURE_VOICELIVE_API_VERSION`, runtime setting
  `voice_live_api_version`), restricted to `VOICE_LIVE_API_VERSIONS` in `voice_live.py`; see
  `docs/customizing_deploy.md` for what each version changes.
- Authentication with API key or Microsoft Entra ID (`https://ai.azure.com/.default`
  for Foundry resources, with legacy Speech resource scope as needed).
- Python SDK `azure-ai-voicelive` 1.3.1: `azure.ai.voicelive.aio.connect`, `RequestSession`,
  `AudioInputTranscriptionOptions(model="mai-transcribe-2.5")`, and
  `AzureStandardVoice`.
- WebRTC is recommended by Microsoft for browser/mobile client-side low-latency
  audio streaming. With a server-side control channel, the client posts
  `rtc.call.sdp.create` (`sdp_offer` + `session`) on
  `wss://<resource>.services.ai.azure.com/voice-live/realtime/calls?api-version=2026-07-15&model=<model>`
  and receives `rtc.call.sdp.created` (`sdp_answer`). Tool and function events
  stay on that control WebSocket; transcripts, VAD and response lifecycle events
  go to the browser data channel `voice-live-events`. Avatar configuration is not
  supported in this mode.

The app defaults to Voice Live when it is configured. The browser first opens
`/voice-live-rtc`: `voice_live.py` relays the SDP offer and answer, keeps the
control channel open, and runs tools with the same response state machine. Only
the arguments received from Azure on the control channel are executed; events
the browser relays (`speech_started`, `response.created`, `response.done`) only
track turn state. On a microphone-independent failure, an ICE `failed` state, or
no data channel after 10 seconds, `useRealtime.tsx` falls back to the `/voice-live`
SDK bridge (24 kHz PCM over WebSocket) for the rest of the page session.
Users can choose Realtime in Settings before starting the microphone; a running
conversation keeps its original engine.
The video avatar keeps using Azure Speech (`useAvatar.ts`), driven by the
assistant transcript, without changing the existing Azure OpenAI Realtime path.

Latency telemetry: `telemetry.trace_stage()` / `record_stage()` create stage spans
(`voice_live.connect|negotiate|tool.<name>|first_audio`, `mcp.tools/call`) with a
budget, record the `myrtille.stage.duration` histogram, and return an
`extension.trace` event the backend sends to the browser's latency toast. With
WebRTC, audio bypasses the backend, so the browser measures first audio
(`speech_stopped` → `output_audio_buffer.started`) and reports it as
`{type: "rtc.metrics", first_audio_ms}` on the `/voice-live-rtc` socket.

Session settings (`build_session`): Dragon HD voice (`AZURE_VOICELIVE_VOICE`),
MAI-Transcribe 2.5 by default with a configurable insurance phrase list,
`azure_deep_noise_suppression`, server echo cancellation and multilingual semantic VAD
with `remove_filler_words`. Voice Live `interim_response` is not used: it only works
in cascaded mode, not with realtime audio models, so the instructions ask the model
to acknowledge briefly before calling a tool.

The browser plays Voice Live's own audio unless the avatar or the premium voice speaks the
transcript. The premium voice uses `POST /api/speech/synthesize` (`format: "pcm"`), which streams
24 kHz PCM from Speech over one keep-alive connection, so the first audio arrives about 200 ms
after a sentence is complete; `useAudioPlayer().playPcm` plays it as it streams.

`voice_live.py` does not depend on `rtmt.py`: instructions and tools come from the
shared `AgentProfile` (`agent_profile.py`), tool types from `tools/base.py`. The
persona is read from `?persona=proactive` on `/voice-live` and `/voice-live-rtc`, so
each browser gets its own instructions.

### Key HD Voice Features
- **Semantic understanding**: Detects emotions in input text, adjusts tone automatically
- **Multilingual**: HD voices support 77+ auto-detected languages, 91 SSML locales
- **Temperature control**: Float 0–1, default 1.0. Lower = more predictable, higher = more varied
- **Conversational**: Reproduces natural pauses, filler words, emphasis

---

## 11. Troubleshooting

### "Conversation already has an active response"
The Realtime API only allows one active response at a time. This error means
`response.create()` was called while a previous response was still in flight.
**Fix**: Use the `_create_response_when_idle()` gate in `rtmt.py`. `response.created` also
closes the gate, otherwise the late `response.done` of a VAD response reopens it while the
tool acknowledgment is still speaking (observed live before the fix).

### `realtime_beta_access_required`
The preview path is retired. `rtmt.py` must connect to `/openai/v1/realtime`.

### `Unknown parameter: 'session.turn_detection'`
A preview-shaped `session.update` reached the GA endpoint. Route it through `_realtime_session()`.

### WebRTC Avatar fails to connect
Avatar WebRTC only works in `eastus2` and `swedencentral`.
**Fix**: Ensure `SPEECH_REGION` is set to one of these regions.

### Tool calls not executing in voice mode
Tool calls in realtime mode are handled asynchronously via `_handle_tool_call_bg()`.
If tools don't fire, check:
1. Tools are registered into the shared `AgentProfile` via `attach_rag_tools()` in `app.py`
2. `session.update` includes `tool_choice: "auto"` and the tools array
3. The response state machine isn't stuck (check `_response_idle` event)

### Audio transcription language
Set `AZURE_OPENAI_REALTIME_TRANSCRIPTION_LANG` to a BCP-47 locale (e.g. `fr-FR`)
or leave blank for auto-detection. Configured in `session.created` handler.

### Avatar ICE connection fails (TypeScript)
The `useAvatar.ts` hook filters ICE servers to `turn:` URLs only.
If avatar video doesn't appear, check:
1. `/api/avatar/token` returns valid relay credentials
2. `SPEECH_REGION` is `eastus2` or `swedencentral`
3. Browser console shows `"ICE Connection State: connected"`
4. No firewall blocking TURN ports (typically UDP 3478, TCP 443)

### Voice Live says a stray word before the answer ("seven", "ANSWER", "Sure")
With Voice Live + an Azure TTS voice, the realtime model writes the text that Azure reads aloud.
`gpt-realtime-1.5` opens most replies to a **spoken** question with a stray token: a line break,
a non-breaking space, and in about 6–8% of replies something audible (`7\r\n`, `29Bonjour`,
`11. Je vérifie`, `ANSWER:`, `Sure`, `\n`). Measured on the same questions: 56/60 replies for 1.5
and 0/65 for `gpt-realtime-2.1`; typed questions, native OpenAI voices and `gpt-4.1` were clean,
the minimal prompt without tools still produced them, and `reasoning_tokens` stayed at 0. So the cause
is 1.5 with audio input and text output, not the prompt or Voice Live. 2.1 is therefore the default
model; 1.5 stays selectable in the settings (with a warning) for comparison, and the client does not
filter reply starts.

### WebSocket reconnection loop (TypeScript)
`useRealtime.tsx` uses `react-use-websocket` with `shouldReconnect: () => connectedRef.current`.
If WebSocket keeps reconnecting, ensure `connected` prop is `false` when not recording.
Max reconnect attempts: 3, interval: 2000ms.

---

## 12. Quick Reference — Event Flow (Preview API)

```
Client → Server:
  session.update          Configure session (tools, voice, instructions)
  input_audio_buffer.append    Stream mic audio
  input_audio_buffer.commit    End of user speech
  response.create         Request model response (via _create_response_when_idle)

Server → Client:
  session.created         Session initialized
  session.updated         Config acknowledged
  response.created        Response started
  response.audio.delta    Audio chunk (Preview name)
  response.audio_transcript.delta  Text transcript of audio
  response.text.delta     Text-only output
  response.output_item.done       Item complete (check for function_call)
  response.done           Response complete → set _response_idle
  conversation.item.input_audio_transcription.completed  User speech transcript
```
