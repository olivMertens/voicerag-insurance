import { useEffect, useRef, useState } from "react";
import useWebSocket from "react-use-websocket";

import type { StageTrace } from "@/components/ui/latency-toast";
import {
    InputAudioBufferAppendCommand,
    InputAudioBufferClearCommand,
    Message,
    ResponseAudioDelta,
    ResponseAudioTranscriptDelta,
    ResponseTextDelta,
    ResponseDone,
    SessionUpdateCommand,
    ExtensionMiddleTierToolResponse,
    ResponseInputAudioTranscriptionCompleted
} from "@/types";

export type VoiceLiveTransport = "webrtc" | "websocket";

// Data-channel events the backend needs to follow turns and run tools.
const RTC_BACKEND_EVENTS = new Set(["input_audio_buffer.speech_started", "response.created", "response.done"]);
const FIRST_AUDIO_EVENTS = new Set(["output_audio_buffer.started", "response.audio.delta", "response.output_audio.delta"]);
const RTC_ICE_GATHERING_MS = 2000;
const RTC_SETUP_TIMEOUT_MS = 10000;

type RtcCall = {
    pc: RTCPeerConnection;
    stream: MediaStream;
    audio: HTMLAudioElement;
    timer?: ReturnType<typeof setTimeout>;
    ready: boolean;
};

const waitForIceGathering = (pc: RTCPeerConnection) =>
    new Promise<void>(resolve => {
        if (pc.iceGatheringState === "complete") return resolve();
        const done = () => {
            if (pc.iceGatheringState === "complete") resolve();
        };
        pc.addEventListener("icegatheringstatechange", done);
        setTimeout(resolve, RTC_ICE_GATHERING_MS);
    });

type Parameters = {
    useDirectAoaiApi?: boolean; // If true, the middle tier will be skipped and the AOAI ws API will be called directly
    aoaiEndpointOverride?: string;
    aoaiApiKeyOverride?: string;
    aoaiModelOverride?: string;

    enableInputAudioTranscription?: boolean;
    hdVoiceEnabled?: boolean;
    avatarEnabled?: boolean;
    connected?: boolean; // Only connect WebSocket when true (e.g. when recording)
    voiceLive?: boolean;
    // Persona chosen by this user, sent with the connection instead of a shared server setting.
    proactiveSelling?: boolean;
    // Avatar and HD voice speak the transcript, so WebRTC audio stays muted.
    remoteAudioMuted?: boolean;
    onWebSocketOpen?: () => void;
    onSessionReady?: (transport: VoiceLiveTransport) => void;
    onMicrophoneError?: (error: unknown) => void;
    onWebSocketClose?: () => void;
    onReconnectStop?: () => void;
    onWebSocketError?: (event: Event) => void;
    onWebSocketMessage?: (event: MessageEvent<any>) => void;

    onReceivedResponseAudioDelta?: (message: ResponseAudioDelta) => void;
    onReceivedInputAudioBufferSpeechStarted?: (message: Message) => void;
    onReceivedResponseDone?: (message: ResponseDone) => void;
    onReceivedExtensionMiddleTierToolResponse?: (message: ExtensionMiddleTierToolResponse) => void;
    onReceivedResponseAudioTranscriptDelta?: (message: ResponseAudioTranscriptDelta) => void;
    onReceivedResponseTextDelta?: (message: ResponseTextDelta) => void;
    onReceivedInputAudioTranscriptionCompleted?: (message: ResponseInputAudioTranscriptionCompleted) => void;
    onReceivedRegionSlow?: (message: { latency_ms: number; current_region: string; suggested_region: string }) => void;
    onReceivedTrace?: (trace: StageTrace) => void;
    onReceivedError?: (message: Message) => void;
};

export default function useRealTime({
    useDirectAoaiApi,
    aoaiEndpointOverride,
    aoaiApiKeyOverride,
    aoaiModelOverride,
    enableInputAudioTranscription,
    hdVoiceEnabled,
    avatarEnabled,
    connected = false,
    voiceLive = false,
    proactiveSelling = false,
    remoteAudioMuted = false,
    onWebSocketOpen,
    onSessionReady,
    onMicrophoneError,
    onWebSocketClose,
    onReconnectStop,
    onWebSocketError,
    onWebSocketMessage,
    onReceivedResponseDone,
    onReceivedResponseAudioDelta,
    onReceivedResponseAudioTranscriptDelta,
    onReceivedInputAudioBufferSpeechStarted,
    onReceivedExtensionMiddleTierToolResponse,
    onReceivedInputAudioTranscriptionCompleted,
    onReceivedResponseTextDelta,
    onReceivedRegionSlow,
    onReceivedTrace,
    onReceivedError
}: Parameters) {
    // WebRTC audio bypasses the backend, so the browser measures end of speech -> first audio.
    const speechStoppedAt = useRef<number | null>(null);
    const [sessionReady, setSessionReady] = useState(false);
    // WebRTC is preferred for Voice Live; after one failure (e.g. UDP blocked) the
    // page keeps the WebSocket bridge so later sessions start without a retry delay.
    const [rtcUnavailable, setRtcUnavailable] = useState(() => typeof RTCPeerConnection === "undefined");
    const useRtc = voiceLive && !useDirectAoaiApi && !rtcUnavailable;
    const backendPath = voiceLive ? (useRtc ? "/voice-live-rtc" : "/voice-live") : "/realtime";
    const wsEndpoint = useDirectAoaiApi
        ? `${aoaiEndpointOverride}/openai/v1/realtime?api-key=${aoaiApiKeyOverride}&deployment=${aoaiModelOverride}`
        : proactiveSelling
          ? `${backendPath}?persona=proactive`
          : backendPath;

    // Track connected ref so shouldReconnect uses the latest value
    const connectedRef = useRef(connected);
    connectedRef.current = connected;
    const backendPathRef = useRef(backendPath);
    backendPathRef.current = backendPath;
    const remoteAudioMutedRef = useRef(remoteAudioMuted);
    remoteAudioMutedRef.current = remoteAudioMuted;
    const rtcRef = useRef<RtcCall | null>(null);

    const closeRtc = () => {
        const call = rtcRef.current;
        rtcRef.current = null;
        if (!call) return;
        clearTimeout(call.timer);
        call.stream.getTracks().forEach(track => track.stop());
        call.pc.close();
        call.audio.srcObject = null;
        call.audio.remove();
    };

    const fallbackToWebSocket = (reason: string) => {
        console.warn(`Voice Live WebRTC unavailable (${reason}); using the WebSocket bridge.`);
        setSessionReady(false);
        closeRtc();
        setRtcUnavailable(true);
    };

    useEffect(() => {
        if (!connected) {
            setSessionReady(false);
            closeRtc();
        }
    }, [connected]);
    useEffect(() => closeRtc, []);
    useEffect(() => {
        if (rtcRef.current) rtcRef.current.audio.muted = remoteAudioMuted;
    }, [remoteAudioMuted]);

    const { sendJsonMessage } = useWebSocket(connected ? wsEndpoint : null, {
        onOpen: () => {
            onWebSocketOpen?.();
            // Auto-send session.update when WebSocket opens
            if (!voiceLive) startSession();
            else if (useRtc) void startRtc();
        },
        onClose: event => {
            // Ignore the socket being replaced when WebRTC falls back to WebSocket.
            const closed = (event.target as WebSocket | null)?.url;
            if (voiceLive && closed && new URL(closed).pathname !== backendPathRef.current) return;
            setSessionReady(false);
            if (useRtc && connectedRef.current && !rtcRef.current?.ready) {
                fallbackToWebSocket("signaling closed");
                return;
            }
            onWebSocketClose?.();
        },
        onError: event => onWebSocketError?.(event),
        onMessage: event => onMessageReceived(event),
        shouldReconnect: () => !voiceLive && connectedRef.current,
        onReconnectStop,
        reconnectAttempts: 3,
        reconnectInterval: 2000
    });

    const startRtc = async () => {
        closeRtc();
        let stream: MediaStream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
            });
        } catch (error) {
            onMicrophoneError?.(error);
            return;
        }
        if (!connectedRef.current) {
            stream.getTracks().forEach(track => track.stop());
            return;
        }
        try {
            const pc = new RTCPeerConnection();
            const audio = document.createElement("audio");
            audio.autoplay = true;
            audio.muted = remoteAudioMutedRef.current;
            audio.hidden = true;
            document.body.appendChild(audio);
            const call: RtcCall = { pc, stream, audio, ready: false };
            rtcRef.current = call;

            stream.getTracks().forEach(track => pc.addTrack(track, stream));
            pc.ontrack = event => {
                audio.srcObject = event.streams[0];
                void audio.play().catch(() => undefined);
            };
            pc.onconnectionstatechange = () => {
                if (pc.connectionState === "failed" && rtcRef.current === call) fallbackToWebSocket("connection failed");
            };
            // The data channel must exist before the offer so it is negotiated.
            const channel = pc.createDataChannel("voice-live-events");
            channel.onopen = () => {
                if (rtcRef.current !== call) return;
                clearTimeout(call.timer);
                call.ready = true;
                setSessionReady(true);
                onSessionReady?.("webrtc");
            };
            channel.onmessage = event => onDataChannelMessage(event);

            await pc.setLocalDescription(await pc.createOffer());
            await waitForIceGathering(pc);
            if (rtcRef.current !== call) return;
            call.timer = setTimeout(() => {
                if (rtcRef.current === call && !call.ready) fallbackToWebSocket("timeout");
            }, RTC_SETUP_TIMEOUT_MS);
            sendJsonMessage({ type: "rtc.offer", sdp: pc.localDescription?.sdp });
        } catch (error) {
            console.error("WebRTC setup failed:", error);
            fallbackToWebSocket("setup error");
        }
    };

    const onDataChannelMessage = (event: MessageEvent<string>) => {
        let message: Message;
        try {
            message = JSON.parse(event.data);
        } catch {
            return;
        }
        if (RTC_BACKEND_EVENTS.has(message.type)) {
            sendJsonMessage({ type: "rtc.event", event: message });
        }
        if (message.type === "input_audio_buffer.speech_stopped") {
            speechStoppedAt.current = performance.now();
        } else if (FIRST_AUDIO_EVENTS.has(message.type) && speechStoppedAt.current !== null) {
            sendJsonMessage({ type: "rtc.metrics", first_audio_ms: Math.round(performance.now() - speechStoppedAt.current) });
            speechStoppedAt.current = null;
        }
        onMessageReceived(event);
    };

    const startSession = () => {
        const command: SessionUpdateCommand = {
            type: "session.update",
            session: {
                turn_detection: {
                    type: "server_vad"
                },
                // Always use text+audio modality — text-only mode produces
                // internal tokens like <|audio_text|> on gpt-realtime-1.5.
                // For HD voice / avatar, audio data is discarded but audio_transcript
                // provides clean natural speech text for TTS.
                modalities: ["text", "audio"]
            }
        };

        if (enableInputAudioTranscription) {
            command.session.input_audio_transcription = {
                model: "whisper-1"
            };
        }

        console.log(`🔧 Session update: modalities=${JSON.stringify(command.session.modalities)}, hdVoice=${hdVoiceEnabled}, avatar=${avatarEnabled}`);
        sendJsonMessage(command);
    };

    const sendSessionUpdate = () => {
        if (voiceLive) return; // Server-owned, stable Voice Live session settings.
        const command: SessionUpdateCommand = {
            type: "session.update",
            session: {
                modalities: ["text", "audio"]
            }
        };
        console.log(`🔧 Session modality update: ${JSON.stringify(command.session.modalities)}, hdVoice=${hdVoiceEnabled}, avatar=${avatarEnabled}`);
        sendJsonMessage(command);
    };

    const addUserAudio = (base64Audio: string) => {
        if (useRtc) return; // WebRTC sends the microphone track directly.
        const command: InputAudioBufferAppendCommand = {
            type: "input_audio_buffer.append",
            audio: base64Audio
        };

        sendJsonMessage(command);
    };

    const inputAudioBufferClear = () => {
        const command: InputAudioBufferClearCommand = {
            type: "input_audio_buffer.clear"
        };

        sendJsonMessage(command);
    };

    const onMessageReceived = (event: MessageEvent<any>) => {
        onWebSocketMessage?.(event);

        let message: Message;
        try {
            message = JSON.parse(event.data);
        } catch (e) {
            console.error("Failed to parse JSON message:", e);
            throw e;
        }

        switch (message.type) {
            case "rtc.answer": {
                const call = rtcRef.current;
                const sdp = (message as Message & { sdp?: string }).sdp;
                if (call && sdp) {
                    call.pc.setRemoteDescription({ type: "answer", sdp }).catch(() => fallbackToWebSocket("invalid answer"));
                }
                break;
            }
            case "session.updated":
                if (!useRtc) setSessionReady(true);
                if (voiceLive && !useRtc) onSessionReady?.("websocket");
                break;
            case "response.done":
                onReceivedResponseDone?.(message as ResponseDone);
                break;
            case "response.audio.delta":
            case "response.output_audio.delta":
                onReceivedResponseAudioDelta?.(message as ResponseAudioDelta);
                break;
            case "response.audio_transcript.delta":
            case "response.output_audio_transcript.delta":
                onReceivedResponseAudioTranscriptDelta?.(message as ResponseAudioTranscriptDelta);
                break;
            case "response.text.delta":
            case "response.output_text.delta":
                onReceivedResponseTextDelta?.(message as ResponseTextDelta);
                break;
            case "input_audio_buffer.speech_started":
                onReceivedInputAudioBufferSpeechStarted?.(message);
                break;
            case "conversation.item.input_audio_transcription.completed":
                onReceivedInputAudioTranscriptionCompleted?.(message as ResponseInputAudioTranscriptionCompleted);
                break;
            case "extension.middle_tier_tool_response":
                onReceivedExtensionMiddleTierToolResponse?.(message as ExtensionMiddleTierToolResponse);
                break;
            case "extension.trace":
                onReceivedTrace?.(message as unknown as StageTrace);
                break;
            case "extension.region_slow":
                onReceivedRegionSlow?.(message as any);
                break;
            case "error":
                onReceivedError?.(message);
                break;
        }
    };

    return {
        sessionReady,
        startSession,
        addUserAudio,
        inputAudioBufferClear,
        sendSessionUpdate,
        voiceLiveTransport: (useRtc ? "webrtc" : "websocket") as VoiceLiveTransport
    };
}
