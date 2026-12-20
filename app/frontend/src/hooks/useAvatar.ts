import { useCallback, useRef, useState } from "react";
import type * as SpeechSDKTypes from "microsoft-cognitiveservices-speech-sdk";

type SpeechSDKModule = typeof SpeechSDKTypes;

// The Speech SDK is only needed by the avatar, so it is downloaded on first use instead of with the app.
let speechSdkPromise: Promise<SpeechSDKModule> | null = null;
export function loadSpeechSDK(): Promise<SpeechSDKModule> {
    speechSdkPromise ??= import("microsoft-cognitiveservices-speech-sdk").catch(error => {
        speechSdkPromise = null;
        throw error;
    });
    return speechSdkPromise;
}

export type AvatarOptions = {
    voiceName?: string;
    avatarCharacter?: string;
    avatarStyle?: string;
    cropMode?: "visage" | "entier";
    avatarType?: "video" | "photo" | "custom";
};

/** Callback to record debug timing events */
export type TimingMark = (pipelineId: string, stage: string, label: string, meta?: Record<string, unknown>) => void;

export type AvatarHook = {
    connect: (opts?: AvatarOptions, pipelineId?: string) => Promise<void>;
    disconnect: () => Promise<void>;
    speak: (text: string, pipelineId?: string) => Promise<void>;
    stopSpeaking: () => void;
    listVoices: () => Promise<SpeechSDKTypes.VoiceInfo[]>;
    listAvatars: () => Promise<any[]>;
    isConnecting: boolean;
    isConnected: boolean;
    error: string | null;
    videoElementRef: React.RefObject<HTMLVideoElement | null>;
    /** Key representing the current connection params — changes when reconnection is needed */
    connectionKey: string;
};

async function fetchSpeechToken() {
    const res = await fetch("/api/speech/token");
    if (!res.ok) throw new Error(`Speech token error: ${res.status}`);
    return res.json() as Promise<{ token: string; region: string }>;
}

async function fetchAvatarRelayToken() {
    const res = await fetch("/api/avatar/token");
    if (!res.ok) throw new Error(`Avatar token error: ${res.status}`);
    return res.json();
}

export function useAvatar(defaults?: AvatarOptions, timingMark?: TimingMark): AvatarHook {
    const envDefaults: AvatarOptions = {
        voiceName: (import.meta as any).env?.VITE_AVATAR_VOICE,
        avatarCharacter: (import.meta as any).env?.VITE_AVATAR_CHARACTER,
        avatarStyle: (import.meta as any).env?.VITE_AVATAR_STYLE
    };
    const speechEndpoint = (import.meta as any).env?.VITE_SPEECH_ENDPOINT as string | undefined;

    const getSpeechConfig = async (voiceName: string) => {
        const [{ token, region }, SpeechSDK] = await Promise.all([fetchSpeechToken(), loadSpeechSDK()]);
        const speechConfig = SpeechSDK.SpeechConfig.fromAuthorizationToken(token, region);
        speechConfig.speechSynthesisVoiceName = voiceName;
        if (speechEndpoint) {
            speechConfig.setProperty(SpeechSDK.PropertyId.SpeechServiceConnection_Host, speechEndpoint);
        }
        return { speechConfig, region, SpeechSDK };
    };
    const [isConnecting, setIsConnecting] = useState(false);
    const [isConnected, setIsConnected] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const videoElementRef = useRef<HTMLVideoElement>(null);

    const pcRef = useRef<RTCPeerConnection | null>(null);
    const avatarSynthRef = useRef<SpeechSDKTypes.AvatarSynthesizer | null>(null);
    const speakQueueRef = useRef<Promise<void>>(Promise.resolve());
    const speakGenerationRef = useRef(0);
    const connectingRef = useRef(false);
    // Latest settings requested while a connection was in progress
    const pendingConnectRef = useRef<{ opts?: AvatarOptions; pipelineId?: string } | null>(null);
    const disconnectingRef = useRef(false);
    /** Tracks what options produced the current connection */
    const [connectionKey, setConnectionKey] = useState("");

    const disconnect = useCallback(async () => {
        if (disconnectingRef.current) return;
        disconnectingRef.current = true;
        try {
            // Capture refs to local vars and null immediately to prevent
            // concurrent disconnect calls from accessing the same objects
            const synth = avatarSynthRef.current;
            avatarSynthRef.current = null;
            if (synth) {
                try {
                    await synth.stopAvatarAsync();
                } catch (_) {}
                try {
                    synth.close();
                } catch (_) {}
            }
            const pc = pcRef.current;
            pcRef.current = null;
            if (pc) {
                pc.getSenders().forEach(s => s.track?.stop());
                pc.getReceivers().forEach(r => r.track?.stop());
                try {
                    pc.close();
                } catch (_) {}
            }
            if (videoElementRef.current) {
                videoElementRef.current.srcObject = null;
            }
            const audioEl = document.getElementById("avatar-audio-player");
            if (audioEl) audioEl.remove();
        } finally {
            disconnectingRef.current = false;
            setIsConnected(false);
        }
    }, []);

    const listVoices = useCallback(async () => {
        const { speechConfig, SpeechSDK } = await getSpeechConfig(envDefaults.voiceName || defaults?.voiceName || "fr-FR-DeniseNeural");
        const result = await (SpeechSDK as any).SpeechSynthesizer.getVoicesAsync(speechConfig);
        return result?.voices || [];
    }, [defaults?.voiceName, envDefaults.voiceName]);

    const listAvatars = useCallback(async () => {
        const { speechConfig, SpeechSDK } = await getSpeechConfig(envDefaults.voiceName || defaults?.voiceName || "fr-FR-DeniseNeural");
        const result: any = await (SpeechSDK as any).AvatarService.getAvailableAvatarsAsync?.(speechConfig);
        return result?.assets || result || [];
    }, [defaults?.voiceName, envDefaults.voiceName]);

    const connect = useCallback(
        async (opts?: AvatarOptions, pipelineId?: string) => {
            if (connectingRef.current) {
                pendingConnectRef.current = { opts, pipelineId };
                return;
            }
            connectingRef.current = true;
            setIsConnecting(true);
            let request: { opts?: AvatarOptions; pipelineId?: string } | null = { opts, pipelineId };
            try {
                while (request) {
                    let throttled = await connectOnce(request.opts, request.pipelineId);
                    // A just-closed session can still count against the concurrency limit
                    for (let attempt = 0; throttled && attempt < 3 && !pendingConnectRef.current; attempt++) {
                        await new Promise(resolve => setTimeout(resolve, 2000 * 2 ** attempt));
                        if (!pendingConnectRef.current) throttled = await connectOnce(request.opts, request.pipelineId);
                    }
                    if (throttled && !pendingConnectRef.current) setError("Avatar session limit reached after retries.");
                    request = pendingConnectRef.current;
                    pendingConnectRef.current = null;
                    if (request) await disconnect().catch(() => {});
                }
            } finally {
                connectingRef.current = false;
                setIsConnecting(false);
            }
        },
        [defaults, disconnect]
    );

    // Returns true when Azure rejected the session because of the concurrency limit
    const connectOnce = async (opts?: AvatarOptions, pipelineId?: string): Promise<boolean> => {
        // Never keep two avatar sessions: both would speak at the same time.
        if (avatarSynthRef.current || pcRef.current) await disconnect().catch(() => {});
        let pc: RTCPeerConnection | null = null;
        let avatarSynthesizer: any = null;
        {
            setError(null);
            const mark = (stage: string, label: string, meta?: Record<string, unknown>) => {
                if (pipelineId && timingMark) timingMark(pipelineId, stage, label, meta);
            };
            try {
                const voiceName = opts?.voiceName ?? defaults?.voiceName ?? envDefaults.voiceName ?? "fr-FR-DeniseNeural";
                const avatarCharacter = opts?.avatarCharacter ?? defaults?.avatarCharacter ?? envDefaults.avatarCharacter ?? "lisa";
                const avatarStyle = opts?.avatarStyle ?? defaults?.avatarStyle ?? envDefaults.avatarStyle ?? "casual-sitting";

                mark("fetch-tokens", "Fetching speech + relay tokens");
                const [{ token, region }, relay, SpeechSDK] = await Promise.all([fetchSpeechToken(), fetchAvatarRelayToken(), loadSpeechSDK()]);
                mark("tokens-ok", "Tokens received", { region });

                const speechConfig = SpeechSDK.SpeechConfig.fromAuthorizationToken(token, region);
                speechConfig.speechSynthesisVoiceName = voiceName;
                // speakTextAsync declares xml:lang, en-US by default: a short fragment such as "7"
                // was then read in English ("seven") by the multilingual French voice.
                speechConfig.speechSynthesisLanguage = /^[a-z]{2}-[A-Z]{2}(?=-)/.exec(voiceName)?.[0] ?? "fr-FR";

                const cropMode = opts?.cropMode ?? defaults?.cropMode ?? "entier";
                const avatarType = opts?.avatarType ?? defaults?.avatarType ?? "video";

                const videoFormat = new SpeechSDK.AvatarVideoFormat();
                // Crop coordinates target the 1920x1080 video avatar; photo avatars are 512x512
                if (cropMode === "visage" && avatarType === "video") {
                    try {
                        const topLeft = new (SpeechSDK as any).Coordinate(640, 0);
                        const bottomRight = new (SpeechSDK as any).Coordinate(1320, 1080);
                        (videoFormat as any).setCropRange(topLeft, bottomRight);
                    } catch (e) {
                        console.warn("SDK crop not available:", e);
                    }
                }

                // Photo avatars don't use styles — pass empty string
                const effectiveStyle = avatarType === "photo" || avatarType === "custom" ? "" : avatarStyle;
                const avatarConfig = new SpeechSDK.AvatarConfig(avatarCharacter, effectiveStyle, videoFormat);
                if (avatarType === "photo" || avatarType === "custom") {
                    (avatarConfig as any).photoAvatarBaseModel = "vasa-1";
                }
                if (avatarType === "custom") {
                    (avatarConfig as any).customized = true;
                }
                // White background for Contoso branding
                avatarConfig.backgroundColor = "#FFFFFFFF";

                // Parse ICE servers from Azure relay token
                // Only use 'turn:' URLs, not 'stun:' (per Azure docs)
                let iceServers: RTCIceServer[] = [];
                const rawServers = relay?.IceServers || relay?.iceServers;

                if (Array.isArray(rawServers)) {
                    iceServers = rawServers
                        .map((s: any) => {
                            const urls = (s.Urls || s.urls || []).filter((u: string) => u.startsWith("turn:"));
                            return {
                                urls,
                                username: s.Username || s.username,
                                credential: s.Password || s.password || s.credential
                            };
                        })
                        .filter(s => s.urls.length > 0);
                } else if (relay?.Urls) {
                    const urls = relay.Urls.filter((u: string) => u.startsWith("turn:"));
                    if (urls.length > 0) {
                        iceServers = [{ urls, username: relay.Username, credential: relay.Password }];
                    }
                }

                console.log("Avatar ICE servers:", iceServers.length);

                mark("ice-setup", "Creating RTCPeerConnection", { iceServerCount: iceServers.length });
                const peer = new RTCPeerConnection({ iceServers });
                pc = peer;

                // Per Azure docs: offer to receive one video track and one audio track
                pc.addTransceiver("video", { direction: "sendrecv" });
                pc.addTransceiver("audio", { direction: "sendrecv" });

                // Handle video AND audio tracks separately (official Azure pattern)
                pc.ontrack = evt => {
                    console.log("Track received:", evt.track.kind, "streams:", evt.streams.length);
                    if (evt.track.kind === "video" && videoElementRef.current) {
                        videoElementRef.current.srcObject = evt.streams[0];
                        videoElementRef.current.play().catch(e => console.warn("Video play (before gesture):", e));
                    }
                    if (evt.track.kind === "audio") {
                        // Separate audio element for playback (official Azure pattern)
                        const prev = document.getElementById("avatar-audio-player");
                        if (prev) prev.remove();
                        const audioElement = document.createElement("audio");
                        audioElement.id = "avatar-audio-player";
                        audioElement.srcObject = evt.streams[0];
                        audioElement.autoplay = true;
                        document.body.appendChild(audioElement);
                    }
                };

                pc.oniceconnectionstatechange = () => {
                    console.log("ICE Connection State:", peer.iceConnectionState);
                    if (peer.iceConnectionState === "failed" || peer.iceConnectionState === "disconnected") {
                        setError("ICE Connection failed. Check network/firewall.");
                    }
                };

                avatarSynthesizer = new (SpeechSDK as any).AvatarSynthesizer(speechConfig, avatarConfig);
                mark("start-avatar", "Calling startAvatarAsync (WebRTC handshake)");
                const result = await avatarSynthesizer.startAvatarAsync(pc);
                console.log("Avatar start result:", result);

                if (result.reason === SpeechSDK.ResultReason.SynthesizingAudioCompleted) {
                    console.log("Avatar started successfully");
                    mark("avatar-ready", "Avatar video stream active");
                } else {
                    const cancellation = SpeechSDK.CancellationDetails.fromResult(result);
                    console.error("Avatar failed:", cancellation.reason, cancellation.errorDetails);
                    throw new Error(`Avatar failed: ${cancellation.errorDetails || cancellation.reason}`);
                }

                avatarSynthRef.current = avatarSynthesizer;
                pcRef.current = pc;
                setConnectionKey(`${avatarCharacter}|${avatarStyle}|${opts?.cropMode ?? "entier"}|${opts?.avatarType ?? "video"}|${voiceName}`);
                setIsConnected(true);
                return false;
            } catch (e: any) {
                console.error("Avatar connect error", e);
                // Release a session that was created but never stored
                if (avatarSynthesizer && avatarSynthRef.current !== avatarSynthesizer) {
                    try {
                        avatarSynthesizer.close();
                    } catch (_) {}
                }
                if (pc && pcRef.current !== pc) pc.close();
                await disconnect().catch(() => {});
                const message = e?.message || String(e);
                const throttled = /4429|throttled/i.test(message);
                if (!throttled) setError(message);
                return throttled;
            }
        }
    };

    const speak = useCallback(
        (text: string, pipelineId?: string) => {
            if (!text) return Promise.resolve();
            const generation = speakGenerationRef.current;
            const speakOnce = async () => {
                const synth = avatarSynthRef.current;
                // Skip sentences queued before an interruption, or while the avatar is reconnecting.
                if (generation !== speakGenerationRef.current || !synth) return;
                if (pipelineId && timingMark)
                    timingMark(pipelineId, "tts-speak", `speakTextAsync (${text.length} chars)`, { textPreview: text.substring(0, 40) });
                const startMs = performance.now();
                try {
                    // AvatarSynthesizer.speakTextAsync returns a promise (it takes no callbacks, unlike SpeechSynthesizer).
                    const result = await synth.speakTextAsync(text);
                    const SpeechSDK = await loadSpeechSDK();
                    if (result.reason === SpeechSDK.ResultReason.Canceled && generation === speakGenerationRef.current) {
                        const details = SpeechSDK.CancellationDetails.fromResult(result as SpeechSDKTypes.SpeechSynthesisResult).errorDetails;
                        console.error("Avatar speak canceled", details);
                        setError(details || "Avatar speech canceled");
                    } else if (pipelineId && timingMark) {
                        timingMark(pipelineId, "tts-done", `TTS completed in ${Math.round(performance.now() - startMs)}ms`);
                    }
                } catch (err: any) {
                    console.error("Avatar speak error", err);
                    setError(err?.message || String(err));
                }
            };
            // speakOnce never rejects, so one failed sentence cannot silence the following ones.
            speakQueueRef.current = speakQueueRef.current.then(speakOnce);
            return speakQueueRef.current;
        },
        [timingMark]
    );

    /** Barge-in: drop queued sentences and cut the current one. */
    const stopSpeaking = useCallback(() => {
        speakGenerationRef.current += 1;
        speakQueueRef.current = Promise.resolve();
        (avatarSynthRef.current as any)?.stopSpeakingAsync?.().catch?.(() => {});
    }, []);

    return { connect, disconnect, speak, stopSpeaking, listVoices, listAvatars, isConnecting, isConnected, error, videoElementRef, connectionKey };
}
