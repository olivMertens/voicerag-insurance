# Customizing the VoiceRAG deployment

This guide shows you how to customize the [VoiceRAG](../README.md#deploying-the-app) deployment to specify different options.
If your goal is to reuse existing services (OpenAI or Search), see the [existing services guide](./existing_services.md) instead.

## Customizing the real-time voice choice

Run this command to set the voice choice for the real-time deployment:

```bash
azd env set AZURE_OPENAI_REALTIME_VOICE_CHOICE <voice>
```

Available voices for the Realtime models:
- **alloy** — Neutral, balanced
- **ash** — Warm, friendly
- **ballad** — Storytelling, expressive
- **cedar** — Calm, steady
- **coral** — Bright, energetic
- **echo** — Clear, professional
- **marin** — Sophisticated, elegant
- **sage** — Wise, mature
- **shimmer** — Light, pleasant
- **verse** — Poetic, rhythmic

The default voice is `alloy`. For French-language demos, `marin` or `verse` are recommended.

## Customizing the realtime model

`azd up` deploys `gpt-realtime-2.1` (version 2026-07-07) as the Realtime fallback's default, plus
`gpt-realtime-2.1-mini` and `gpt-realtime-1.5` (Bicep parameter `extraRealtimeModels`), in East US 2 or
Sweden Central. Technical settings switch between these deployments (`AZURE_OPENAI_REALTIME_DEPLOYMENTS`)
for new Realtime connections. To deploy another model as the default:

```bash
azd env set AZURE_OPENAI_REALTIME_MODEL_TYPE gpt-realtime-2.1
azd env set AZURE_OPENAI_REALTIME_MODEL_VERSION 2026-07-07
```

The backend always connects to the GA endpoint `/openai/v1/realtime`: the preview path
(`/openai/realtime?api-version=...`) was retired on April 30, 2026.

## Customizing the Voice Live model and API version

Voice Live hosts its models, so they need no deployment. The default is `gpt-realtime-2.1`; technical
settings also offer `gpt-realtime-2.1-mini` and `gpt-realtime-1.5` for new voice sessions.
`gpt-realtime-1.5` is kept for comparison only: it opens most spoken replies with a stray token, audible
in about 6–8 % of them (a digit or a label that the avatar reads aloud), so the settings show a warning
when it is selected.

```bash
azd env set AZURE_VOICELIVE_MODEL gpt-realtime-2.1
azd env set AZURE_VOICELIVE_API_VERSION 2026-07-15
```

### API versions: GA vs preview, and what changes

| Engine | Versions offered | What you get |
|---|---|---|
| Voice Live (`/voice-live`, `/voice-live-rtc`) | [`2026-07-15`](https://learn.microsoft.com/azure/ai-services/speech-service/voice-live-api-reference-2026-07-15) **GA, default** | Newest version: everything `2026-06-01-preview` added, plus `expires_at` on the session (SDK default of `azure-ai-voicelive` 1.3.1). Smart end-of-turn detection and WebRTC are still preview features of the service. |
| | [`2026-04-10`](https://learn.microsoft.com/azure/ai-services/speech-service/voice-live-api-reference-2026-04-10) GA | Previous stable contract: proactive messages, auto-truncation, MCP and agent integration. |
| | [`2026-06-01-preview`](https://learn.microsoft.com/azure/ai-services/speech-service/voice-live-api-reference-2026-06-01-preview) preview | Added smart end-of-turn detection, `parallel_tool_calls`, azure-realtime-native voices, client echo-cancellation reference, `input_text.delta/done`, hosted-agent and WebRTC events. All of them are also in the newer GA `2026-07-15`, so the preview is offered for comparison only; it may change without notice. |
| Realtime relay (`/realtime`) | GA v1 only | `/openai/v1/realtime?model=<deployment>`, no `api-version`. The preview API was retired on 2026-04-30 (`realtime_beta_access_required`), so there is nothing to choose. |
| Text chat (`/api/chat/stream`) | `AZURE_OPENAI_AUDIO_API_VERSION` (default `2025-04-01-preview`) | Dated preview on the Azure OpenAI client. Azure OpenAI GA v1 (`/openai/v1/`, no `api-version`) is the long-term target; the app uses it only with an API key. |

Changing the Voice Live version affects the **next** voice session only, for every user of the server
(operator setting, kept in process memory). The settings link each version to its Microsoft Learn
reference, which opens with its "What's new" section. The backend log line
`Voice Live websocket|webrtc session: model=… api-version=…` shows which version served a session.

**No code change is needed to switch versions.** Measured against the deployed resource:

- the app's session (model, voice, tools, `mai-transcribe-2.5`, `parallel_tool_calls=false`) is
  acknowledged on every version offered with all three models, and a real WebRTC session opened on each
  version;
- a real tool turn (two tools, one question needing both) produces the same 15 event types on all three
  versions;
- `parallel_tool_calls` is applied on all three, `2026-04-10` included although it is documented from
  `2026-06-01-preview`: `false` gives one call per response, `true` gives both calls in one response.
  `voice_live.py` handles several calls in one response anyway (`asyncio.gather`).

The new features are opt-in, so the app runs unchanged but uses none of them. Using one needs code, on
`2026-07-15` as well as on the preview:

| Feature | Change needed | Worth it here? |
|---|---|---|
| Smart end-of-turn detection | `end_of_utterance_detection={"model": "smart_end_of_turn_detection", "threshold_level": …, "timeout_ms": …}` in `AzureSemanticVadMultilingual` (`build_session`, `voice_live.py`). The installed SDK 1.3.1 has no typed class for it, so a raw dict or a preview SDK is needed. | Possibly: it could cut false end-of-turns; still preview, to measure first. |
| azure-realtime-native voices | Only with the `azure-realtime` model, not the `gpt-realtime-*` models used here. | No, unless the model changes. |
| Client echo-cancellation reference | Feature flag `features=client_ec_reference:true`, stereo PCM16 (mic + played audio) on the WebSocket bridge. | No: WebRTC is the default path and the server reference works. |
| `input_text.delta/done` | Stream typed text into a voice session. | No: text mode uses GPT-Audio. |
| Hosted-agent events | Hosted Foundry agents. | No: tools run in this backend. |
| `expires_at` (`2026-07-15` only) | Read it to reconnect before the session expires. | Not needed for demo sessions. |

`2025-10-01` is not offered: its `/voice-live/realtime/calls` route answers 404, so there is no WebRTC.
`2026-01-01-preview` is not offered either: `2026-06-01-preview` supersedes it.

## Customizing the text chat model

```bash
azd env set AZURE_OPENAI_AUDIO_DEPLOYMENT gpt-audio-1.5
```

Once you have set the options, run `azd up` to apply the changes.
If you've already run `azd up` and want to preview locally, update your `.env` file by running `./scripts/write_env.sh` or `pwsh ./scripts/write_env.ps1`, then restart the development server.
