# VoiceRAG — Insurance AI Assistant

> After `azd up`, run `azd env get-value BACKEND_URI` to get the app URL.<br>
> No sign-in required. Use Chrome or Edge and allow the microphone.

[![Voice + Text + Avatar](https://img.shields.io/badge/Voice%20%2B%20Text%20%2B%20Avatar-RAG%20Demo-00A651?style=for-the-badge&logo=microsoftazure&logoColor=white)](#architecture)
[![Voice Live](https://img.shields.io/badge/Voice%20Live-WebRTC-0078D4?style=flat-square&logo=microsoftazure)](https://learn.microsoft.com/azure/ai-services/speech-service/voice-live)
[![gpt-realtime](https://img.shields.io/badge/gpt--realtime-2.1-0078D4?style=flat-square)](https://learn.microsoft.com/azure/foundry/openai/how-to/realtime-audio)
[![GPT-Audio](https://img.shields.io/badge/GPT--Audio%201.5-Text%20Chat-6B21A8?style=flat-square)](https://learn.microsoft.com/azure/foundry/openai/audio-completions-quickstart)
[![Speech Avatar](https://img.shields.io/badge/Speech%20Avatar-WebRTC-E67E22?style=flat-square)](https://learn.microsoft.com/azure/ai-services/speech-service/text-to-speech-avatar/what-is-text-to-speech-avatar)
[![MAI Transcribe](https://img.shields.io/badge/MAI--Transcribe-2.5-0078D4?style=flat-square)](https://learn.microsoft.com/azure/ai-services/speech-service/mai-transcribe)
[![MAI Voice](https://img.shields.io/badge/MAI--Voice--2-Premium%20TTS-00A651?style=flat-square)](https://learn.microsoft.com/azure/ai-services/speech-service/mai-voices)
[![MCP](https://img.shields.io/badge/MCP-Insurance%20tools-374151?style=flat-square)](https://modelcontextprotocol.io/)

Hybrid **voice + text + avatar** RAG demo for insurance. The assistant answers questions about Contoso,
a fictitious insurer, by voice, text or video avatar. Each answer is grounded in Azure AI Search and in
demo customer data served through MCP. Every stage of a turn is traced with OpenTelemetry, so slow
stages are visible directly in the app.

## Table of Contents

- [Architecture](#architecture)
- [User Interface](#user-interface)
- [Features](#features)
- [Observability](#observability)
- [Insurance API and MCP](#insurance-api-and-mcp)
- [Agent Tools](#agent-tools)
- [Getting Started](#getting-started)
- [Deployment](#deployment)
- [Configuration](#configuration)
- [Settings](#settings)
- [Costs and Security](#costs-and-security)
- [Resources](#resources)

---

## Architecture

![VoiceRAG architecture](docs/architecture/voicerag-architecture.png)

Editable source: [`docs/architecture/voicerag-architecture.drawio`](docs/architecture/voicerag-architecture.drawio)
(SVG export alongside).

- **Voice (default)**: Microsoft Voice Live over **WebRTC**. The browser sends its SDP offer to
  `/voice-live-rtc`, and the backend exchanges it on `/voice-live/realtime/calls` (API `2026-07-15`)
  while keeping the key or Entra identity. Audio then flows directly between the browser and Azure.
  Tool calls stay on the backend control channel. If WebRTC fails (for example, UDP is blocked),
  the app falls back automatically to the `/voice-live` WebSocket bridge.
- **Realtime / text**: Azure OpenAI Realtime (WebSocket relay, `rtmt.py`, GA endpoint
  `/openai/v1/realtime`; `gpt-realtime-2.1` by default, `gpt-realtime-2.1-mini` also deployed)
  stays available as a fallback engine under **Settings → Voice engine (advanced)**; each `/realtime`
  connection gets its own response state machine. `gpt-audio-1.5` serves text mode, which streams the
  answer (`/api/chat/stream`, SSE): text and audio arrive as they are generated.
- **Shared agent profile**: Voice Live, Realtime and text chat read instructions and tools from one
  `AgentProfile` (`app/backend/agent_profile.py`), so the voice engines do not depend on each other.
  The proactive persona (Cerise) is chosen in each browser and sent with each session
  (`?persona=proactive` or the `persona` chat field), so one user never changes another user's assistant.
- **Tools**: `search` (hybrid + semantic Azure AI Search), `report_grounding`, and five insurance
  tools served by an MCP server (official `mcp` SDK `2.3.0`, streamable HTTP, `/mcp` on the API app).
  When `WEBIQ_API_KEY` is set, the agent can look up official public weather and flood
  sources in voice and text modes. Results appear in a contextual popup and do not determine policy coverage.
- **Avatar**: Azure Speech TTS avatar over WebRTC, driven by the transcript. The Speech SDK is a
  separate chunk loaded only when the avatar connects (40% less JavaScript on first load).
  Voice Live's built-in avatar is not used, because it is not supported with a server-side control channel.

### Components

```mermaid
graph LR
  subgraph Browser["Browser — React 19 / Vite / Tailwind"]
    Voice["useRealtime.tsx<br/>voice: WebRTC or WebSocket"]
    Text["useChatWithAudio.tsx<br/>text: SSE stream"]
    Avatar["useAvatar.ts<br/>Speech SDK, loaded on demand"]
  end

  subgraph Backend["Backend — aiohttp on Azure Container Apps"]
    App["app.py<br/>routes, tokens, runtime config"]
    Profile["agent_profile.py<br/>instructions + tools"]
    VL["voice_live.py<br/>Voice Live sessions"]
    RTMT["rtmt.py<br/>Realtime relay, fallback"]
    Chat["chat_handler.py<br/>text chat"]
    Tools["tools/<br/>search, MCP client, Web IQ"]
    Telem["telemetry.py<br/>OpenTelemetry stages"]
  end

  subgraph API["API — FastAPI on Azure Container Apps"]
    REST["REST /api/policies, /api/claims, ..."]
    MCP["/mcp<br/>MCP server, 5 tools"]
  end

  subgraph Foundry["Microsoft Foundry"]
    VLAPI["Voice Live API<br/>gpt-realtime-2.1<br/>MAI-Transcribe 2.5"]
    AOAI["Models<br/>gpt-realtime-2.1, gpt-audio-1.5<br/>text-embedding-3-large"]
    Speech["Azure Speech<br/>avatar, Dragon HD<br/>MAI-Voice-2"]
  end

  Search["Azure AI Search<br/>hybrid + semantic"]
  AppIns["Application Insights"]
  WebIQ["Web IQ<br/>optional, public sources"]

  Voice -- "SDP offer /voice-live-rtc" --> VL
  Voice -. "WebRTC media + events" .-> VLAPI
  Voice -- "/realtime WebSocket, advanced" --> RTMT
  Text -- "POST /api/chat/stream" --> Chat
  Avatar -. "WebRTC" .-> Speech
  VL -- "control WebSocket" --> VLAPI
  RTMT --> AOAI
  Chat --> AOAI
  VL --> Profile
  RTMT --> Profile
  Chat --> Profile
  Profile --> Tools
  Tools --> Search
  Tools -- "MCP streamable HTTP" --> MCP
  Tools --> WebIQ
  App -- "tokens, TTS, STT" --> Speech
  Telem --> AppIns

  style Browser fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
  style Backend fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
  style API fill:#fff3e0,stroke:#e65100,color:#bf360c
  style Foundry fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
```

### Voice turn (Voice Live over WebRTC)

```mermaid
sequenceDiagram
  participant User
  participant Browser
  participant Backend as voice_live.py
  participant VL as Voice Live API
  participant Tools as Search + MCP

  Browser->>Backend: SDP offer on WebSocket /voice-live-rtc
  Backend->>VL: rtc.call.sdp.create on the control WebSocket
  VL-->>Backend: rtc.call.sdp.created with the SDP answer
  Backend-->>Browser: SDP answer
  Browser->>VL: WebRTC audio and data channel, direct
  User->>Browser: Speaks a question
  VL-->>Browser: Short spoken acknowledgment
  VL->>Backend: Function call arguments on the control channel
  par Search
    Backend->>Tools: search, hybrid + semantic
  and Customer data
    Backend->>Tools: MCP tools/call, for example get_policies
  end
  Tools-->>Backend: Results
  Backend->>VL: Function output + response.create
  VL-->>Browser: Grounded answer, audio + transcript
  Backend-->>Browser: extension.trace with stage timings for the latency toast
  Note over Browser,VL: If WebRTC fails, useRealtime.tsx falls back to the /voice-live WebSocket bridge
```

### Project Structure

```
app/
├── backend/                # aiohttp server: voice, text, avatar tokens, tools, telemetry
│   ├── app.py              # Routes, token endpoints, runtime config
│   ├── agent_profile.py    # Instructions, persona and tools shared by every engine
│   ├── voice_live.py       # Voice Live sessions: WebRTC signaling + WebSocket bridge
│   ├── rtmt.py             # Azure OpenAI Realtime relay (fallback engine)
│   ├── chat_handler.py     # Text chat with GPT-Audio, streamed over SSE
│   ├── speech_auth.py      # Speech key or Microsoft Entra ID tokens
│   ├── tools/              # search, report_grounding, MCP client, Web IQ (demo_lab.py)
│   └── telemetry.py        # OpenTelemetry stage spans → Application Insights
├── api/                    # FastAPI: demo insurance data
│   ├── main.py             # REST endpoints + /mcp mount
│   └── mcp_server.py       # MCP server with 5 read-only tools
├── frontend/               # React 19 + Vite + Tailwind
│   ├── src/hooks/          # useRealtime, useChatWithAudio, useAvatar, useVoiceTurnTiming, useOverlay
│   ├── src/components/ui/  # Glass UI, overlay dock, latency toast, settings dialog
│   └── src/locales/        # i18n: fr, en, de, es, ja
└── Dockerfile              # Multi-stage: Node build → Python serve (one gunicorn worker)
infra/                      # Bicep: Foundry, AI Search, Storage, Container Apps, App Insights
docs/architecture/          # voicerag-architecture.drawio + SVG/PNG exports
compose.yaml                # Local containers (Docker Compose or Podman)
```

---

## User Interface

| Voice mode | Answer with sources and latency toast |
| --- | --- |
| ![Voice mode](docs/screenshots/voice.png) | ![Answer and latency toast](docs/screenshots/answer-latency.png) |

| Video avatar and customization | Photo avatar (VASA-1) |
| --- | --- |
| ![Avatar panel](docs/screenshots/avatar-customize.png) | ![Photo avatar](docs/screenshots/avatar-photo.png) |

| Settings: Essentials | Settings: Advanced | Mobile |
| --- | --- | --- |
| ![Settings, Essentials tab](docs/screenshots/settings.png) | ![Settings, Advanced tab](docs/screenshots/settings-advanced.png) | <img src="docs/screenshots/mobile.png" alt="Mobile" width="220"> |

The UI ships with three themes (Glass, White, Black) driven by CSS variables, and five languages.
Voice and avatar settings are locked while a voice session is starting or running. In text mode, start
a new conversation to change them after sending a message. Photo previews load from Microsoft Learn and
fall back to initials if unavailable.

---

## Features

| Feature | Details |
| --- | --- |
| Voice Live WebRTC | Direct media path, multilingual semantic VAD, MAI-Transcribe 2.5 (preview) with an insurance phrase list, deep noise suppression, server echo cancellation, Dragon HD voice (Vivienne), automatic WebSocket fallback |
| Grounded answers | A short acknowledgment is spoken before tools run (first audio about 0.75 s), then the answer; sources are cited without an extra model turn |
| MCP client data | `get_policies`, `get_claims`, `get_real_policies`, `get_agencies`, `get_contact_info` |
| Text mode | GPT-Audio 1.5 streamed over SSE: text and audio arrive as they are generated |
| Avatar | Video avatar or VASA-1 photo avatar with preview portraits, face/body framing, Dragon HD voices, readable error messages |
| Premium voices | Dragon HD and MAI-Voice-2 for audio-only playback |
| Proactive persona | Cerise, a per-browser proactive selling persona with an editable prompt |
| Public context | Optional Web IQ lookup of official weather and flood sources |
| Latency toast | Per-turn stage durations against budgets, slowest stage highlighted, copyable trace ID |
| UI | One microphone button, a 4-action rail (new conversation, transcript, help, settings), 3 themes, 5 languages. Floating panels (sources, latency toast, debug, customer card, public sources) stack in one bottom-right dock, so they never overlap each other, the rail or the microphone. Below 1280 px the dock is capped at 50% of the screen and the page scrolls to keep the microphone clear; on a phone it is a bottom sheet showing one panel at a time. The transcript drawer sits right of the rail. One shared z-index scale (`tailwind.config.js`), and Escape closes the topmost window first (`useOverlay`) |
| Language | French by default in every template (voice, Realtime, text): the assistant switches only when the customer clearly speaks another language. The interface also opens in French for unsupported browser languages |
| Settings | Tabbed dialog (Essentials, Display, Diagnostics, Advanced) with only live options: conversation model (`gpt-realtime-2.1` or `-mini`), vector search, premium voice style, Voice Live transcription and an editable Cerise prompt |

---

## Observability

Each voice session and each text turn is one OpenTelemetry trace exported to Application Insights. Stage spans:

| Span | Budget | Measures |
| --- | --- | --- |
| `voice_live.connect` / `voice_live.negotiate` | 1.5 s | WebSocket connection / WebRTC SDP exchange |
| `voice_live.tool.<name>` | 1 s | Tool execution (search, MCP tools, Web IQ) |
| `chat.first_text` | 2.5 s | Text mode: question to first streamed words |
| `chat.turn` / `chat.model` | 10 s / 4 s | Text mode: full turn / each GPT-Audio call |
| `chat.tool.<name>` | 1 s | Text mode: tool execution (same tools as voice) |
| `mcp.tools/call` | 0.6 s | MCP round trip to the API app |
| `voice_live.first_audio` | 1.5 s | End of user speech to first answer audio (measured in the browser for WebRTC) |

Each span records `myrtille.duration_ms`, `myrtille.budget_ms` and `myrtille.slow`, and feeds the
`myrtille.stage.duration` histogram (dimensions `stage` and `status`). The backend also sends each
timing to the browser (an `extension.trace` event in voice mode, the final `done` event of the text
stream), which the latency toast displays (it can be turned off under Settings, Observability). The
toast's trace ID matches `operation_Id` in Application Insights. The session span also carries
`voice_live.session_id`, which Azure support asks for when you report an issue.

```kusto
customMetrics
| where name == "myrtille.stage.duration"
| summarize p50 = percentile(value, 50), p95 = percentile(value, 95) by stage = tostring(customDimensions.stage)
| order by p95 desc
```

Measured on Azure (France Central apps, Sweden Central models): WebRTC negotiation about 0.7 s,
search about 0.7 to 1.4 s, and first audio after the question about 0.75 s (median of 5 runs) for a
turn with a tool call, because the model acknowledges the question before searching (about 2.7 s before).
In text mode, the answer streams: the first words appear about 0.7 s after a greeting and 2.3 to 3.5 s
after a question that needs a tool (median of 5 runs), compared with 2.2 s and 6.5 to 8.5 s before, when
the full answer arrived at once. Text mode skips `report_grounding`, which the text UI does not display,
saving one GPT-Audio round (about 1.5 s).
Tools start as soon as Voice Live finalizes their arguments, while the acknowledgment is still playing,
and the calls of one response run in parallel: the grounded answer starts about 2.5 s after the question,
with about 0.35 s of silence after the acknowledgment (about 1 s before).
Query embeddings use a cached async client and an in-memory cache.
The assistant calls a tool only when it adds information: greetings, thanks, rephrasing and follow-ups
already answered get a direct reply with no search.

---

## Insurance API and MCP

The API app (`app/api/main.py`) runs on port 8765 and serves fictitious Contoso demo data, both as
REST endpoints and as an MCP server mounted on `/mcp` (`app/api/mcp_server.py`, streamable HTTP).

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/health` | Health check |
| `GET` | `/api/policies` | List policies (filter by `holder_name`, `first_name`, `last_name`, `policy_number`, `policy_type`) |
| `GET` | `/api/policies/{id}` | Get single policy by ID |
| `GET` | `/api/claims` | List claims (filter by `holder_name`, `first_name`, `last_name`, `claim_number`, `policy_number`, `claim_type`) |
| `GET` | `/api/claims/{id}` | Get single claim by ID |
| `GET` | `/api/realtime/policies` | Demo policy list with status and coverage (filter by `holder_name`, `first_name`, `last_name`, `policy_type`, `status`) |
| `GET` | `/api/agencies` | List agencies (filter by `city`, `agent_name`) |
| `GET` | `/api/contact` | Contact info (filter by `service_type`, `company`) |
| `POST` | `/mcp` | MCP server: `get_policies`, `get_claims`, `get_real_policies`, `get_agencies`, `get_contact_info` (read-only) |

```bash
# Policies for Jean Dupont
curl "http://localhost:8765/api/policies?holder_name=Jean%20Dupont"

# Claims for a policy
curl "http://localhost:8765/api/claims?policy_number=CONTOSO-AUTO-001"

# Agencies in Lyon
curl "http://localhost:8765/api/agencies?city=Lyon"
```

The backend reaches the MCP server at `INSURANCE_MCP_URL`, or `AZURE_API_ENDPOINT` + `/mcp` when unset.
The MCP server keeps DNS-rebinding protection on: localhost and its Container Apps host names are always
allowed, and `MCP_ALLOWED_HOSTS` adds other host names (comma-separated).

---

## Agent Tools

Voice Live, Realtime and text chat share the same tools through `AgentProfile.tools`
(`attach_rag_tools()` in `app/backend/tools/registry.py`).

| Tool | Backed by | Description |
|---|---|---|
| `search` | Azure AI Search | Hybrid vector + keyword search with semantic ranking on the FAQ index |
| `report_grounding` | Azure AI Search | Cites the sources used; shown in the Sources panel (skipped in text mode) |
| `agentic_search` | Azure AI Search knowledge agent | Optional multi-step retrieval (`AZURE_SEARCH_USE_AGENTIC=true`) |
| `get_policies`, `get_claims`, `get_real_policies` | MCP server | Fictitious customers, policies and claims |
| `get_agencies`, `get_contact_info` | MCP server | Contoso demo agencies and phone numbers |
| `search_public_context` | Web IQ | Optional (`WEBIQ_API_KEY`): official public weather and flood sources |

---

## Getting Started

Prerequisites: Python 3.11+, Node.js 24+, [Azure Developer CLI](https://aka.ms/azure-dev/install), Docker or Podman.

Local run, with a `.env` that contains the variables in [Configuration](#configuration):

```bash
git clone https://github.com/olivMertens/voicerag-insurance.git
cd voicerag-insurance
python -m venv .venv && .venv/Scripts/activate   # Linux/Mac: source .venv/bin/activate
pip install -r app/backend/requirements.txt -r app/api/requirements.txt
pwsh scripts/start.ps1                           # Linux/Mac: ./scripts/start.sh
```

The app runs at http://localhost:8000, and the API and MCP server at http://localhost:8765 (`/mcp`).

To run both apps in local containers instead (Docker Compose or Podman), copy `app/backend/.env.example`
to `app/backend/.env`, then run `pwsh scripts/docker-local.ps1` (add `logs` or `down` as needed).
Containers have no `az` login, so use API keys or a service principal (`AZURE_TENANT_ID`,
`AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`); the avatar needs `SPEECH_KEY`. The script reuses your npm/pip
mirrors as build arguments (`-PublicRegistries` ignores them) and forwards ports for Podman on Windows.

---

## Deployment

```bash
azd auth login
azd up        # Foundry (AIServices), Search, Container Apps, App Insights, managed identity
azd deploy    # after code changes
```

`azd up` provisions a Foundry resource that serves the models, Voice Live and Speech through
Microsoft Entra ID (no keys). It also sets `AZURE_VOICELIVE_ENDPOINT` and `INSURANCE_MCP_URL`.
Foundry runs in East US 2 or Sweden Central (the regions that also serve the avatar over WebRTC);
set `AZURE_CONTAINER_APPS_LOCATION` to host the apps in another region.

Two container apps are deployed:

- **backend**: aiohttp server serving the React frontend, Voice Live signaling and the Realtime relay
- **api**: FastAPI service for the demo insurance data and the MCP server

Pushing to `main` does not deploy. The **Deploy to Azure with azd** workflow runs only when triggered
manually from the Actions tab, after `azd pipeline config` has set its variables.

To reuse existing services, see [docs/existing_services.md](docs/existing_services.md). For voice and
model options, see [docs/customizing_deploy.md](docs/customizing_deploy.md).

---

## Configuration

| Variable | Purpose |
| --- | --- |
| `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_REALTIME_DEPLOYMENT`, `AZURE_OPENAI_AUDIO_DEPLOYMENT` | Realtime and text models |
| `AZURE_OPENAI_REALTIME_DEPLOYMENTS` | Other Realtime deployments offered in the settings, comma-separated (set by `azd`: `gpt-realtime-2.1-mini,gpt-realtime-1.5`) |
| `AZURE_VOICELIVE_ENDPOINT`, `AZURE_VOICELIVE_MODEL`, `AZURE_VOICELIVE_API_VERSION`, `AZURE_VOICELIVE_VOICE` | Voice Live; when the endpoint is unset, the default engine is Realtime. The model defaults to `gpt-realtime-2.1`, the API version to `2026-07-15` (GA; see [GA vs preview](docs/customizing_deploy.md#api-versions-ga-vs-preview-and-what-changes)) and the voice to `fr-FR-Vivienne:DragonHDLatestNeural` |
| `AZURE_SEARCH_ENDPOINT`, `AZURE_SEARCH_INDEX` | Knowledge base |
| `AZURE_API_ENDPOINT`, `INSURANCE_MCP_URL`, `MCP_ALLOWED_HOSTS` | Demo API and MCP server |
| `SPEECH_KEY` / `AZURE_SPEECH_SERVICE_REGION` | Optional overrides (key, or a separate Speech resource); Entra ID on the Foundry resource is used by default |
| `AZURE_REALTIME_TRANSCRIPTION_MODEL` | Realtime STT: `whisper-1`, `gpt-4o-transcribe`, `gpt-4o-mini-transcribe` (not MAI) |
| `AZURE_SPEECH_TRANSCRIBE_MODEL` | Default model of the `/api/speech/transcribe` API (no UI): `mai-transcribe-1.5` (default), `mai-transcribe-1`, `whisper-1` |
| `WEBIQ_API_KEY` | Optional agent tool for official public sources (Météo-France, Vigicrues, Géorisques). Sends only a locally validated French commune and department, a fixed topic and, when relevant, a date; never customer identifiers, addresses or contract details. Lookups queue (3 at a time, 12 s timeout); when nothing official is found, the assistant says its searches found nothing. |
| `APPLICATIONINSIGHTS_CONNECTION_STRING` | Traces and metrics (set by `azd`) |

Web IQ commune validation uses the locally bundled [Code officiel géographique 2026](https://www.insee.fr/fr/information/8740222),
updated 24 February 2026. **Source: Insee**, Licence Ouverte / Open Licence 2.0. Homonymous communes
require a department; update the reference when the geography changes.

### Data Sources

- **`data/faq.json`**: generic, insurer-neutral French home-insurance FAQ (`category`, `title`, `chunk`), indexed in Azure AI Search by the `azd up` post-provision hook (`scripts/setup_intvect.*`). It holds no insurer-specific terms such as an assistance number or declaration deadlines: add your own entries and run `azd up` again to re-index
- **`app/api/data/load_data.py`**: Demo policy and claims data
- **`app/frontend/src/locales/`**: UI translations (fr, en, de, es, ja)

---

## Settings

The **Advanced** tab holds the operator settings, shared by all users of the backend:

- **Conversation model** of the active engine: `gpt-realtime-2.1` (default), `gpt-realtime-2.1-mini`
  (Standard tier, cheaper) or `gpt-realtime-1.5`. Voice Live hosts them without a deployment; the Realtime
  fallback lists its Azure OpenAI deployments. `gpt-realtime-1.5` is kept for comparison only: it opens
  most replies to spoken questions with a stray token, audible in about 6–8 % of them (the settings show a
  warning; see `docs/expert_realtime_python.md`).
- **API version** (Voice Live): `2026-07-15` (GA, default), `2026-04-10` (GA) or `2026-06-01-preview`
  (older than the GA, which includes everything it added; kept for comparison). Switching needs no code
  change: the app gets the same events on all three (measured). Each option links to its Microsoft Learn
  "What's new". The Realtime fallback is GA v1 only (the preview API was retired on 2026-04-30). Details:
  [docs/customizing_deploy.md](docs/customizing_deploy.md#api-versions-ga-vs-preview-and-what-changes).
- **Voice Live transcription**: `mai-transcribe-2.5` (preview, default) or `mai-transcribe-2`, plus an
  insurance phrase list (one phrase per line, 50 characters maximum, no commas; 200 phrases for 2 or
  10,000 for 2.5; older deployments may limit it to 50; request limit 1 MiB).
- **Cerise prompt**: the proactive persona's instructions are editable (up to 12,000 characters) and
  restorable to the default. They apply to new voice sessions and to text chat.

These settings apply to new sessions and live in the memory of the single backend process (one gunicorn
worker): they reset on restart, and with several replicas each keeps its own copy. They do not affect the
standalone Speech transcription endpoint. Interface toggles and the persona choice stay in the browser.

For implementation details (GA endpoint, event names, avatar regions, voices), see
[docs/expert_realtime_python.md](docs/expert_realtime_python.md).

---

## Costs and Security

| Service | Billing |
| --- | --- |
| Voice Live, Azure OpenAI Realtime, GPT-Audio | Per use |
| Azure Speech (avatar, premium voices, transcription) | Per use |
| Web IQ (optional) | Per use |
| Azure AI Search | Standard tier |
| Azure Container Apps | Consumption |

Remove everything with `azd down --purge`. Services authenticate with managed identity and Microsoft
Entra ID; optional keys are stored as Container Apps secrets. Restrict access to demo deployments and
enable [GitHub secret scanning](https://docs.github.com/code-security/secret-scanning/about-secret-scanning)
on your fork.

---

## Resources

- [VoiceRAG Blog Post](https://aka.ms/voicerag) · [Demo Video](https://youtu.be/vXJka8xZ9Ko)
- [Voice Live API](https://learn.microsoft.com/azure/ai-services/speech-service/voice-live) · [Voice Live with WebRTC](https://learn.microsoft.com/azure/ai-services/speech-service/voice-live-webrtc)
- [Azure OpenAI Realtime API](https://learn.microsoft.com/azure/foundry/openai/how-to/realtime-audio)
- [Azure OpenAI audio generation (GPT-Audio)](https://learn.microsoft.com/azure/foundry/openai/audio-completions-quickstart)
- [Azure Speech TTS Avatar](https://learn.microsoft.com/azure/ai-services/speech-service/text-to-speech-avatar/what-is-text-to-speech-avatar) · [Standard avatars](https://learn.microsoft.com/azure/ai-services/speech-service/text-to-speech-avatar/standard-avatars) · [Supported regions](https://learn.microsoft.com/azure/ai-services/speech-service/regions?tabs=ttsavatar)
- [MAI-Voice](https://learn.microsoft.com/azure/ai-services/speech-service/mai-voices) · [MAI-Transcribe](https://learn.microsoft.com/azure/ai-services/speech-service/mai-transcribe)
- [Azure AI Search](https://learn.microsoft.com/azure/search/) · [Azure Container Apps](https://learn.microsoft.com/azure/container-apps/)
- [Model Context Protocol](https://modelcontextprotocol.io/)
- [Foundry model and region availability](https://learn.microsoft.com/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure)
