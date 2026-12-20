# Copilot Custom Instructions — VoiceRAG Insurance Demo

## Azure Documentation Research (MANDATORY for Azure topics)

When working on Azure features (avatar, realtime, voice, search, deployment), ALWAYS use the Microsoft Learn MCP tools to search for the latest documentation BEFORE making changes:

- **Avatar**: Search `microsoft_docs_search` for "Azure Speech Avatar VASA WebRTC text-to-speech avatar synthesis"
- **Realtime API**: Search for "Azure OpenAI Realtime API gpt-realtime WebSocket session.update response.create"
- **Voice/TTS**: Search for "Azure Speech DragonHDLatestNeural text-to-speech SSML voice list"
- **AI Search**: Search for "Azure AI Search hybrid semantic vector search integrated vectorization"
- **Foundry v2**: Search for "Microsoft Foundry agent deployment Azure AI Foundry project management"
- **Control Plane**: Search for "Azure OpenAI API control plane management deployment model"

When results are insufficient, use `microsoft_docs_fetch` to load full pages from relevant URLs found.
Always verify API versions, parameter names, and endpoint formats against official docs before implementing.

## Project Overview

This is a **hybrid voice + text RAG demo** for insurance (Contoso, a fictitious insurer). It combines:
- **Voice mode (default)**: Azure Voice Live (`gpt-realtime-2.1` by default, selectable in settings) via `voice_live.py` — WebRTC first, WebSocket SDK bridge as fallback
- **Voice mode (advanced fallback)**: WebSocket relay to Azure OpenAI Realtime API via `rtmt.py`
- **Text mode**: HTTP calls to GPT-Audio API via `chat_handler.py`
- **Avatar mode**: Azure Speech Text-to-Speech Avatar via WebRTC in `useAvatar.ts` (Speech SDK loaded on first use)

## Architecture

```
Browser (React/Vite)
  ├── Voice:  useRealtime.tsx → /voice-live-rtc (WebRTC signaling) or /voice-live WS → voice_live.py → Azure Voice Live
  │           The service's own audio plays unless the avatar or the premium voice speaks the transcript
  │           (premium voice: /api/speech/synthesize streaming PCM to useAudioPlayer().playPcm)
  │           (advanced) useRealtime.tsx → /realtime WS → rtmt.py → Azure OpenAI Realtime API
  ├── Text:   useChatWithAudio.tsx → /api/chat/stream SSE → chat_handler.py → GPT-Audio API
  └── Avatar: useAvatar.ts → lazy Speech SDK AvatarSynthesizer → Azure TTS Avatar (WebRTC)

Backend (aiohttp / Python)
  ├── app.py            — main app, routes, token endpoints, runtime config
  ├── agent_profile.py  — AgentProfile: instructions, persona prompt, tools, vector setting shared by all engines
  ├── voice_live.py     — Voice Live sessions (WebRTC + WebSocket), server-side tools
  ├── rtmt.py           — Realtime relay; one state machine per browser connection
  ├── tools/            — base.py (Tool types), registry.py (attach_rag_tools), search, insurance, demo_lab
  ├── ragtools.py       — backwards-compatible re-exports of tools/
  ├── chat_handler.py   — text chat with GPT-Audio
  └── telemetry.py      — OpenTelemetry integration

API Service (FastAPI / Python)
  └── main.py         — insurance data endpoints (policies, claims, agencies)

Frontend (React + Vite + Tailwind)
  ├── App.tsx          — main UI with voice/text/avatar modes
  ├── hooks/           — useRealtime, useChatWithAudio, useAvatar, useVoiceTurnTiming, useVoiceSettings
  ├── components/ui/   — glass morphism components, floating icons bar
  └── contexts/        — ThemeContext (glass/white/black themes)
```

## Critical Patterns

### Per-session state
The proactive persona (Cerise) is chosen by each browser and sent with each session:
`?persona=proactive` on `/voice-live`, `/voice-live-rtc` and `/realtime`, and `persona` in the
`/api/chat/stream` body. Never store per-user choices on shared objects (`AgentProfile`,
`RTMiddleTier`, `chat_handler`). `RTMiddleTier._new_connection()` gives every `/realtime`
connection its own response state machine and buffers. `/api/runtime-config` settings are
deliberately shared (operator settings) and apply to new sessions. They live in process memory,
so `app/Dockerfile` runs a single gunicorn worker; with several workers or replicas each process
keeps its own copy.

### Response State Machine (rtmt.py)
Every `response.create()` MUST go through `_create_response_when_idle()` which uses:
- `_response_lock` (asyncio.Lock) — serializes callers
- `_response_idle` (asyncio.Event) — blocks until previous response completes; also cleared on
  every `response.created`, because VAD responses are started by Azure, not by the relay
- Optimistic clear before sending to prevent race conditions

**Never call `server_ws.send_json({"type": "response.create"})` directly.**

### Continuation Messages (rtmt.py)
When a tool call is detected in `response.output_item.done`:
1. Inject a system message asking the model to acknowledge ("Let me check..."), unless the same
   response already spoke (gpt-realtime-2.1 says a preamble before its calls) or the tool is in
   `SILENT_TOOLS` (`tools/base.py`, display-only like `report_grounding`)
2. Send `response.create(tools=[])` — model speaks without recursing
3. Execute tool in parallel (a failing tool returns an error result, so the model still answers)
4. Send tool result + normal `response.create()`, except for a `SILENT_TOOLS` call made after the
   spoken answer: 2.1 would repeat the answer. `response.done` then reports `extension_tool_pending: false`

### Theme System (3 themes)
- `glass` (default) — gradient background, glass morphism
- `white` — light background, dark text
- `black` — dark background, light text

Always use `text-foreground` instead of hardcoded `text-white` or `text-gray-800` for text that must be readable across themes. CSS variables handle the mapping.

**Brand color CSS variables** (defined per theme in `index.css`):
- `--brand-primary` — main action color (green/blue/blue per theme)
- `--brand-primary-hover` — hover state
- `--brand-accent` — secondary action color (orange/violet/orange per theme)
- `--brand-title` — title text color

Use `bg-[var(--brand-primary)]`, `text-[var(--brand-accent)]` etc. — NEVER hardcode `#00A651` or `#E67E22` in components.

### Realtime API Endpoint Format (GA only)
The preview path `/openai/realtime?api-version=...` was retired on April 30, 2026: Azure now
answers `realtime_beta_access_required`. `rtmt.py` always connects to `/openai/v1/realtime?model=<deployment>`.

- `RTMiddleTier._realtime_session()` turns the browser's `session.update` into the GA shape:
  `type: "realtime"`, `output_modalities` (`["audio"]` or `["text"]`, never both),
  `audio.input.{turn_detection, transcription}`, `audio.output.voice`, `max_output_tokens`.
  GA has no session `temperature`. Instructions, tools, voice and the transcription model are server-owned.
- Azure sends the GA event names (`response.output_audio.delta`, `response.output_audio_transcript.delta`,
  `response.output_text.delta`, `conversation.item.added`). `useRealtime.tsx` accepts both these and the
  names Voice Live still sends (`response.audio.delta`, `response.audio_transcript.delta`).

## Key Environment Variables

| Variable | Purpose |
|---|---|
| `AZURE_OPENAI_ENDPOINT` | OpenAI endpoint URL |
| `AZURE_OPENAI_REALTIME_DEPLOYMENT` | Realtime model deployment name (e.g. `gpt-realtime-2.1`) |
| `AZURE_VOICELIVE_API_VERSION` | Voice Live API version: `2026-07-15` (GA, default), `2026-04-10` (GA) or `2026-06-01-preview`; selectable in settings. `/realtime` is GA v1 only |
| `AZURE_OPENAI_AUDIO_DEPLOYMENT` | GPT-Audio model for text chat |
| `AZURE_SEARCH_ENDPOINT` | Azure AI Search endpoint |
| `AZURE_SEARCH_INDEX` | Search index name |
| `SPEECH_REGION` / `SPEECH_KEY` | Azure Speech for Avatar + MAI-Voice + MAI-Transcribe |
| `AZURE_REALTIME_TRANSCRIPTION_MODEL` | Realtime API STT — `whisper-1` (default), `gpt-4o-transcribe`, or `gpt-4o-mini-transcribe`. **NOT** MAI. |
| `AZURE_SPEECH_TRANSCRIBE_MODEL` | Default for `/api/speech/transcribe` — `mai-transcribe-1.5` (default), `mai-transcribe-1`, or `whisper-1`. |
| `AZURE_SPEECH_TRANSCRIBE_ENDPOINT` | Optional resource-specific endpoint for MAI-Transcribe (e.g. `https://my-foundry-speech.cognitiveservices.azure.com`). |

## Coding Conventions

- **Python**: Follow ruff linting (`pyproject.toml`), use `asyncio` for I/O, type hints on public APIs
- **TypeScript**: React hooks pattern, Tailwind CSS classes, `text-foreground` for theme-aware colors
- **CSS**: Glass morphism utilities in `index.css`, theme-specific overrides via `.theme-white`, `.theme-black`
- **Animations**: Toolbar icons use `icon-bar-animate` with staggered `nth-child` delays
- **Backend tools**: Types in `tools/base.py`, implementations in `tools/`, registered into the shared `AgentProfile` by `attach_rag_tools()` (`tools/registry.py`) — schemas follow OpenAI function calling format. Voice Live and Realtime both read `AgentProfile.tools`; `voice_live.py` must not import `rtmt.py`.

## Files to Update Together

When modifying RAG tools: `tools/` (+ `ragtools.py` re-exports) + `chat_handler.py` (text schemas via `attach_rag_tools_to_client`)
When modifying instructions or persona: `app.py` (`AgentProfile`) + `chat_handler.py` (text system messages)
When modifying themes: `index.css` (variables + overrides) + component classes
When modifying voice settings: `useVoiceSettings.tsx` + `compact-voice-selector.tsx` + `app.py` (voice endpoint)
When modifying deployment: `.env` + `azure.yaml` + `infra/main.bicep`

## Supported Realtime Voices

alloy, ash, ballad, cedar, coral, echo, marin, sage, shimmer, verse

## Deployment

- `azd deploy` — deploys backend + API containers to Azure Container Apps
- Frontend is built during Docker build (Vite → static files served by aiohttp)
- Backend Dockerfile: `app/Dockerfile` (multi-stage: node build → python serve)

## Expert Reference — Realtime API (Python + TypeScript)

**MANDATORY**: Before modifying `rtmt.py`, `useRealtime.tsx`, `useAvatar.ts`, realtime endpoints,
avatar integration, or TTS voice config, read [`docs/expert_realtime_python.md`](../docs/expert_realtime_python.md) which contains:
- SDK compatibility matrix for Python AND TypeScript/npm packages
- GA endpoint format, the GA session shape built by `_realtime_session()`, and the retired preview path
- Full Preview→GA migration checklist (event renames, session.update changes, deadline April 30, 2026)
- Response state machine pattern (never call response.create directly)
- Frontend WebSocket relay architecture (`useRealtime.tsx` event names to update for GA)
- Avatar integration patterns (`useAvatar.ts` — WebRTC, ICE servers, speak queue)
- TTS Avatar regions (WebRTC: eastus2 + swedencentral only)
- French Dragon HD voices (fr-FR-Vivienne, fr-FR-Remy — both GA)
- HD Omni next-gen voices (700+ voices, style control)
- Troubleshooting guide for Python backend + TypeScript frontend issues

### SDK Version Verification Rule
When modifying Python dependencies or upgrading SDK versions, ALWAYS verify against the compatibility matrix
in `docs/expert_realtime_python.md` §1. Key constraints:
- `openai` must be `>=1.54.0` for GA Realtime API support (pyproject.toml pins `>=1.58.0`)
- `azure-cognitiveservices-speech` must be `>=1.40.0` for Avatar WebRTC (pyproject.toml pins `>=1.49.0`; `uv.lock` currently resolves `1.50.0`)
- Python must be `>=3.11` (pyproject.toml) — MS docs recommend `>=3.10`
- If upgrading openai to a major version, check for breaking changes in realtime event names

When modifying npm packages in `app/frontend/package.json`, verify:
- `microsoft-cognitiveservices-speech-sdk` must be `>=1.40.0` for Avatar WebRTC (currently `^1.49.0`, lock resolves `1.50.0`)
- `react-use-websocket` must be `>=4.x` for conditional connection support (currently `^4.11.1`)
- If upgrading Speech SDK, test avatar WebRTC connection + `speakTextAsync` still work

### TTS Voice Selection Rule
When changing avatar or TTS voices:
- French Dragon HD voices: `fr-FR-Vivienne:DragonHDLatestNeural` (Female) or `fr-FR-Remy:DragonHDLatestNeural` (Male)
- French MAI-Voice-2 voices (preview): `fr-FR-Soleil:MAI-Voice-2` (Female), `fr-FR-Marc:MAI-Voice-2` (Male)
- HD voices use SSML `<mstts:express-as>` style/styledegree plus `<prosody>` controls; do not add a nonstandard `temperature` SSML attribute.
- HD and MAI-Voice-2 voices can auto-detect emotions and adjust tone; style tags remain optional for explicit Dragon HD direction.
- MAI-Voice-2 style support varies by voice, so this app does not apply the generic Pro Mode style wrapper to MAI voices.
- MAI-Voice-1 (en-US only): `en-US-Jasper`, `Iris`, `Grant`, `June`, `Joy`, `Reed` — rich style support
- Dragon HD Omni voices (`*:DragonHDOmniLatestNeural`) are preview-only, not yet GA
- MAI voices share the **same Azure Speech REST `cognitiveservices/v1`** endpoint as Dragon HD — only the `<voice name>` changes.

### MAI-Transcribe Routing Rule (CRITICAL)
**MAI-Transcribe is NOT compatible with the Azure OpenAI Realtime API** (`/openai/realtime`).
The Realtime API only accepts `whisper-1`, `gpt-4o-transcribe`, `gpt-4o-mini-transcribe` for
`input_audio_transcription.model`.

MAI-Transcribe-1.5 / MAI-Transcribe-1 are exposed via:
1. **Speech REST `/speechtotext/transcriptions:transcribe?api-version=2025-10-15`** with
   `definition={"enhancedMode":{"enabled":true,"model":"mai-transcribe-1.5"}}`. This is wired
   up in this repo as `POST /api/speech/transcribe` (see `app.py` `speech_transcribe_handler`).
2. **Voice Live API** (different endpoint than `/openai/realtime`) — supports MAI in
   `input_audio_transcription.model`. This demo does NOT use Voice Live.

When wiring transcription:
- For Realtime API streaming → `RTMiddleTier.transcription_model` → `whisper-1` / `gpt-4o-transcribe`.
- For batch / fast STT → `/api/speech/transcribe` endpoint → MAI-Transcribe-* or `whisper-1`.
- Never pass `mai-transcribe-*` to the realtime path — it'll be rejected.

## Available Custom Agents

- **@code-auditor** — Audit code against YAGNI, SOLID, DRY, clean architecture principles. Use for code reviews and refactoring decisions.
- **@debugging-tutor** — Systematic debugging guide with project-specific debug strategies for Voice, Text, Avatar, and Theme issues. Use when troubleshooting bugs.

## Temporary Scripts Convention

When creating one-off helper scripts (batch replacements, data migrations, diagnostics):
- Place them in `.tmp/` (gitignored) — never commit throwaway scripts
- Prefix with `_` (e.g., `_fix_colors.py`, `_update_examples.py`)
- Delete after use or leave in `.tmp/` for reference
