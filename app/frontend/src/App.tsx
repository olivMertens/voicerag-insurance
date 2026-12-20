import { useState, useRef, useEffect, useMemo } from "react";
import { ChevronDown, LoaderCircle, Mic, MicOff, Send, MessageSquare, SlidersHorizontal, Volume2, Video, Headphones } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { GroundingFiles } from "@/components/ui/grounding-files";
import GroundingFileView from "@/components/ui/grounding-file-view";
import StatusMessage from "@/components/ui/status-message";
import { TelemetryPanel } from "@/components/ui/telemetry-panel";
import TranscriptPanel from "@/components/ui/transcript-panel";
import FloatingIconsBar from "@/components/ui/floating-icons-bar";
import RagSourceDisplay from "@/components/ui/rag-source-display";
import { EnhancedGroundingDisplay } from "@/components/ui/enhanced-grounding-display";
import { CallHistoryPopup } from "@/components/ui/call-history-popup";
import { AudioPlayer } from "@/components/ui/audio-player";
import { AvatarView } from "@/components/ui/avatar-view";
import { PhotoAvatarGallery } from "@/components/ui/photo-avatar-gallery";
import { CustomAvatarConfig } from "@/components/ui/custom-avatar-config";
import { CompactVoiceSelector } from "@/components/ui/compact-voice-selector";
import ContentSafetyPopup from "@/components/ui/content-safety-popup";
import { HelpDialog } from "@/components/ui/help-dialog";
import { DebugTimingPanel } from "@/components/ui/debug-timing-panel";
import { LatencyToast } from "@/components/ui/latency-toast";
import { OverlayDock } from "@/components/ui/overlay-dock";
import { PublicSourcesPopup, LivePublicSources, useDemoLabAvailability } from "@/components/ui/demo-lab";

import { ThemeProvider } from "@/contexts/ThemeContext";
import useRealTime from "@/hooks/useRealtime";
import useAudioRecorder from "@/hooks/useAudioRecorder";
import useAudioPlayer from "@/hooks/useAudioPlayer";
import { useChatWithAudio } from "@/hooks/useChatWithAudio";
import { useVoiceSettings } from "@/hooks/useVoiceSettings";
import { useAvatar } from "@/hooks/useAvatar";
import { useDebugTiming } from "@/hooks/useDebugTiming";
import { useVoiceTurnTiming } from "@/hooks/useVoiceTurnTiming";
import { useTurnLatency } from "@/hooks/useTurnLatency";

import { useAvatarState } from "@/hooks/useAvatarState";
import { useGroundingState } from "@/hooks/useGroundingState";

import { featureFlags } from "@/featureFlags";
import { bytesToBase64 } from "@/lib/base64";
import { pcmToWav, readPcmStream } from "@/lib/pcmStream";
import { useFeatureToggles, SettingsPanel } from "@/components/ui/settings-panel";

import { GroundingFile, ToolResult, EnhancedToolResult, CallHistoryMetadata } from "./types";

import {
    detectNameMentions,
    VIDEO_AVATARS,
    PREMIUM_SPEECH_VOICES,
    PremiumVoiceFamily,
    getAvatarVoiceGroups,
    getDefaultAvatarVoice,
    getDefaultPremiumVoice,
    getHdLocale,
    getPremiumVoiceGroups,
    voiceForCharacter,
    PHOTO_AVATARS
} from "./lib/avatarCatalog";

type HdVoiceOption = (typeof PREMIUM_SPEECH_VOICES)[string]["voices"][number];

const formatVoiceOptionLabel = (voice: HdVoiceOption) => `${voice.name} (${voice.gender})${voice.family ? ` - ${voice.family}` : ""}`;

// Avatar ids such as "casual-sitting" become "Casual sitting" for display.
const readableAvatarName = (id: string) => {
    const words = id.replace(/-/g, " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
};

function App() {
    return (
        <ThemeProvider>
            <AppContent />
        </ThemeProvider>
    );
}

function AppContent() {
    const [isRecording, setIsRecording] = useState(false);
    const [voiceEngineOverride, setVoiceEngineOverride] = useState<"live" | "realtime">();
    const [avatarSettingsOpen, setAvatarSettingsOpen] = useState(false);
    const [preparingAudio, setPreparingAudio] = useState(false);
    const [microphoneReady, setMicrophoneReady] = useState(false);
    const [voiceError, setVoiceError] = useState<"connection" | "microphone">();
    const [livePublicSources, setLivePublicSources] = useState<LivePublicSources>();
    const labAvailability = useDemoLabAvailability();
    const [activeVoiceEngine, setActiveVoiceEngine] = useState<"live" | "realtime">("realtime");
    const preferredVoiceEngine = voiceEngineOverride ?? (labAvailability?.voice ? "live" : "realtime");
    const voiceLive = (isRecording ? activeVoiceEngine : preferredVoiceEngine) === "live";
    const debugTiming = useDebugTiming();
    const turnLatency = useTurnLatency();
    const {
        groundingFiles,
        setGroundingFiles,
        selectedFile,
        setSelectedFile,
        ragSources,
        setRagSources,
        enhancedGrounding,
        setEnhancedGrounding,
        isGroundingVisible,
        setIsGroundingVisible,
        clearGrounding
    } = useGroundingState();
    const [currentUserTranscript, setCurrentUserTranscript] = useState("");
    const [currentAssistantTranscript, setCurrentAssistantTranscript] = useState("");
    const [completedUserMessages, setCompletedUserMessages] = useState<string[]>([]);
    const [completedAssistantMessages, setCompletedAssistantMessages] = useState<string[]>([]);
    const [isTelemetryVisible, setIsTelemetryVisible] = useState(false);
    const [isTranscriptVisible, setIsTranscriptVisible] = useState(false);
    const [isHelpOpen, setIsHelpOpen] = useState(false);
    const [textMessage, setTextMessage] = useState("");
    const [showTextChat, setShowTextChat] = useState(!featureFlags.voiceMode && featureFlags.textMode ? true : false);
    const [callHistoryMetadata, setCallHistoryMetadata] = useState<CallHistoryMetadata | null>(null);
    const [isCallHistoryVisible, setIsCallHistoryVisible] = useState(false);
    const [avatarEnabled, setAvatarEnabled] = useState(false);
    const [hdVoiceEnabled, setHdVoiceEnabled] = useState(false);
    const [hdVoice, setHdVoice] = useState("fr-FR-Vivienne:DragonHDLatestNeural");
    const [premiumVoiceFamily, setPremiumVoiceFamily] = useState<PremiumVoiceFamily>("dragon-hd");
    const hdTextBufferRef = useRef("");
    const hdChainRef = useRef<Promise<void>>(Promise.resolve());
    const hdGenerationRef = useRef(0);
    const hdTimedGenerationRef = useRef(-1);
    const hdAnswerAudioRef = useRef<Int16Array[]>([]);
    const chatMessagesEndRef = useRef<HTMLDivElement>(null);
    const {
        avatarVoice,
        setAvatarVoice,
        avatarCharacter,
        setAvatarCharacter,
        avatarStyle,
        setAvatarStyle,
        avatarCrop,
        setAvatarCrop,
        avatarType,
        setAvatarType,
        customAvatarId,
        setCustomAvatarId
    } = useAvatarState();
    const [isContentSafetyVisible, setIsContentSafetyVisible] = useState(false);
    const [regionSuggestion, setRegionSuggestion] = useState<{ current: string; suggested: string; latency: number } | null>(null);
    const [contentSafetyDetails, setContentSafetyDetails] = useState<{
        message: string;
        reason?: string;
        action?: string;
        documentation?: string;
    } | null>(null);

    // Feature toggles (persisted in localStorage)
    const { toggles: ft, update: updateFt } = useFeatureToggles();
    const [showSettings, setShowSettings] = useState(false);

    // Audio and voice settings hooks
    const { selectedTextVoice, selectedRealtimeVoice, updateTextVoice, updateRealtimeVoice } = useVoiceSettings();
    const {
        sendMessage: sendMessageWithAudio,
        isLoading: isTextLoading,
        isGeneratingAudio,
        lastAudioData,
        lastAudioFormat,
        lastVoice,
        lastAudioTranscript,
        clearMessages: clearChatMessages,
        messages: chatMessages,
        setLastAudioData,
        setLastAudioFormat,
        setLastAudioTranscript,
        setLastVoice
    } = useChatWithAudio({
        proactiveSelling: ft.proactiveSelling,
        onPublicSources: setLivePublicSources,
        onTraces: traces => {
            if (!ft.latencyToast) return;
            turnLatency.startTurn();
            traces.forEach(turnLatency.add);
        },
        onContentSafetyError: errorDetails => {
            console.log("🚫 Content safety violation:", errorDetails);
            setContentSafetyDetails(errorDetails);
            setIsContentSafetyVisible(true);
        },
        // The answer streams: the avatar and HD voice speak sentence by sentence, GPT-Audio plays as it arrives.
        onTextDelta: delta => {
            if (avatarEnabled) handleAvatarTextDelta(delta);
            else if (hdVoiceEnabled) handleHdTextDelta(delta);
        },
        onAudioDelta: chunk => {
            if (!avatarEnabled && !hdVoiceEnabled) void playAudio(chunk);
        },
        onNewMessage: message => {
            if (message.role !== "assistant") return;
            if (avatarEnabled) flushAvatarBuffer();
            else if (hdVoiceEnabled) {
                flushHdBuffer();
                publishHdReplay(message.content);
            }
        }
    });

    const avatar = useAvatar({ voiceName: "fr-FR-Vivienne:DragonHDLatestNeural", avatarCharacter: "lisa", avatarStyle: "casual-sitting" }, debugTiming.mark);
    const avatarName = avatarType === "custom" ? customAvatarId : avatarCharacter;
    const avatarKey = `${avatarName}|${avatarStyle}|${avatarCrop}|${avatarType}|${avatarVoice}`;
    const [pendingAvatar, setPendingAvatar] = useState(false);

    useEffect(() => {
        setPendingAvatar(false);
        if (!avatarEnabled) {
            // Avatar was disabled — disconnect only if actually connected
            if (avatar.isConnected || avatar.isConnecting) {
                avatar.disconnect().catch(() => {});
            }
            return;
        }
        if (!avatarName) return;
        if (avatar.connectionKey === avatarKey && avatar.isConnected) {
            return; // Already connected with same settings — no flicker
        }
        setPendingAvatar(true);
        const connectOpts = {
            voiceName: avatarVoice,
            avatarCharacter: avatarName,
            avatarStyle,
            cropMode: avatarCrop,
            avatarType
        };
        const timer = setTimeout(
            async () => {
                const pipelineId = debugTiming.startPipeline("avatar-connect");
                debugTiming.mark(pipelineId, "settings", "Settings changed, reconnecting", { character: avatarName, style: avatarStyle, type: avatarType });
                if (avatar.isConnected) {
                    debugTiming.mark(pipelineId, "disconnect", "Disconnecting previous session");
                    await avatar.disconnect().catch(() => {});
                }
                setPendingAvatar(false);
                avatar
                    .connect(connectOpts, pipelineId)
                    .then(() => {
                        debugTiming.endPipeline(pipelineId);
                    })
                    .catch(e => {
                        debugTiming.mark(pipelineId, "error", `Connect failed: ${e?.message || e}`);
                        debugTiming.endPipeline(pipelineId);
                    });
            },
            avatar.isConnected ? 800 : 300
        );
        return () => clearTimeout(timer);
    }, [avatarEnabled, avatarKey]);

    const avatarTextBufferRef = useRef("");

    // Auto-scroll chat messages to bottom
    useEffect(() => {
        chatMessagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [chatMessages]);

    // Premium voice: each sentence is synthesized as soon as it is complete and its 24 kHz PCM plays while
    // it streams. Requests start at once; sentences are read one after another, so they play in order.
    const hdSpeakSentence = (text: string) => {
        if (!text.trim()) return;
        const generation = hdGenerationRef.current;
        const keepForReplay = showTextChat;
        const response = fetch("/api/speech/synthesize", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text, voice: hdVoice, format: "pcm" })
        });
        response.catch(() => undefined); // Awaited below, once the previous sentence has been read.
        hdChainRef.current = hdChainRef.current.then(async () => {
            try {
                const res = await response;
                if (!res.ok || !res.body) throw new Error(`HD TTS failed: ${res.status}`);
                // Interrupted (barge-in or new turn): the stream of the previous answer is cancelled.
                await readPcmStream(
                    res.body,
                    samples => {
                        if (hdTimedGenerationRef.current !== generation) {
                            hdTimedGenerationRef.current = generation;
                            voiceTurn.mark("premium-voice", "Premium voice: first audio");
                        }
                        if (keepForReplay) hdAnswerAudioRef.current.push(samples.slice());
                        return playPcm(samples);
                    },
                    () => generation === hdGenerationRef.current
                );
            } catch (error) {
                console.error(error);
            }
        });
    };
    // Text chat: the replay player gets the whole spoken answer once its last sentence has been read.
    const publishHdReplay = (transcript: string) => {
        const generation = hdGenerationRef.current;
        hdChainRef.current = hdChainRef.current.then(() => {
            const chunks = hdAnswerAudioRef.current;
            hdAnswerAudioRef.current = [];
            if (generation !== hdGenerationRef.current || !chunks.length) return;
            setLastAudioData(bytesToBase64(pcmToWav(chunks, audioSampleRate)));
            setLastAudioFormat("wav");
            setLastAudioTranscript(transcript);
            setLastVoice(hdVoice);
        });
    };
    // Strip internal model tokens like <|audio_text|>, <|caption_quality_9|>, <|hbr_audio|>
    // that gpt-realtime-1.5 sometimes emits in audio_transcript.delta
    // IMPORTANT: Do NOT .trim() — leading spaces in deltas are word separators
    const stripModelTokens = (text: string) => text.replace(/<\|[^|]*\|>/g, "");

    const handleHdTextDelta = (delta: string) => {
        hdTextBufferRef.current += delta;
        if (/[.!?]/.test(delta) && hdTextBufferRef.current.trim().length > 5) {
            const sentence = hdTextBufferRef.current.trim();
            hdTextBufferRef.current = "";
            hdSpeakSentence(sentence);
        }
    };
    const flushHdBuffer = () => {
        const text = hdTextBufferRef.current.trim();
        hdTextBufferRef.current = "";
        if (text) hdSpeakSentence(text);
    };
    const stopHdAudio = () => {
        hdGenerationRef.current += 1;
        hdTextBufferRef.current = "";
        hdAnswerAudioRef.current = [];
        hdChainRef.current = Promise.resolve();
        stopAudioPlayer();
    };

    const handleAvatarTextDelta = (delta: string) => {
        avatarTextBufferRef.current += delta;
        if (/[\.!?]/.test(delta) && avatarTextBufferRef.current.trim().length > 1) {
            const text = avatarTextBufferRef.current;
            avatarTextBufferRef.current = "";
            avatar.speak(text.trim());
        }
    };
    const flushAvatarBuffer = () => {
        const text = avatarTextBufferRef.current.trim();
        avatarTextBufferRef.current = "";
        if (text) avatar.speak(text);
    };

    const voiceConnectionRequested = useRef(false);
    const endVoiceSession = (error?: "connection" | "microphone") => {
        voiceConnectionRequested.current = false;
        setMicrophoneReady(false);
        setVoiceError(error);
        setIsRecording(false);
        void stopAudioRecording();
        stopHdAudio();
    };
    const handleMicrophoneError = (error: unknown) => {
        console.error("Could not start the microphone:", error);
        if (voiceConnectionRequested.current) endVoiceSession("microphone");
    };
    const openMicrophone = async () => {
        if (!voiceConnectionRequested.current) return;
        try {
            if (await startAudioRecording()) setMicrophoneReady(true);
        } catch (error) {
            handleMicrophoneError(error);
        }
    };
    const voiceTurn = useVoiceTurnTiming(debugTiming, { active: isRecording, voiceLive });

    const avatarSpeaks = avatarEnabled && avatar.isConnected;
    // The premium voice also speaks while an enabled avatar is still connecting, so the answer is never silent.
    const hdSpeaks = !avatarSpeaks && hdVoiceEnabled;
    const showAssistantText = (text: string) => {
        setCurrentAssistantTranscript(prev => prev + text);
        if (avatarSpeaks) handleAvatarTextDelta(text);
        else if (hdSpeaks) handleHdTextDelta(text);
    };
    const { addUserAudio, inputAudioBufferClear, sendSessionUpdate, voiceLiveTransport, sessionReady } = useRealTime({
        hdVoiceEnabled,
        avatarEnabled,
        voiceLive,
        proactiveSelling: ft.proactiveSelling,
        // The service's own audio plays unless the avatar or the premium voice speaks the transcript.
        remoteAudioMuted: avatarSpeaks || hdSpeaks,
        connected: isRecording,
        onWebSocketOpen: () => {
            console.log("WebSocket connection opened");
            if (!voiceLive) void openMicrophone();
        },
        onSessionReady: transport => {
            // WebRTC already streams the microphone track; only the WebSocket bridge needs PCM capture.
            if (transport === "websocket") void openMicrophone();
        },
        onMicrophoneError: error => {
            voiceTurn.finish("error", "Microphone error");
            handleMicrophoneError(error);
        },
        onWebSocketClose: () => {
            voiceTurn.finish("cancelled", "Voice connection closed");
            if (!voiceConnectionRequested.current) return;
            if (voiceLive) endVoiceSession("connection");
            else {
                setMicrophoneReady(false);
                void stopAudioRecording();
            }
        },
        onReconnectStop: () => {
            if (voiceConnectionRequested.current) endVoiceSession("connection");
        },
        onWebSocketError: event => {
            console.error("WebSocket error:", event);
            voiceTurn.finish("error", "Voice connection error");
        },
        onReceivedError: message => {
            console.error("error", message);
            voiceTurn.finish("error", "Voice service error");
            if (!sessionReady && voiceConnectionRequested.current) endVoiceSession("connection");
        },
        onWebSocketMessage: event => {
            try {
                voiceTurn.onServerMessage(JSON.parse(event.data));
            } catch (_) {}
        },
        onReceivedResponseAudioDelta: message => {
            if (!avatarSpeaks && !hdSpeaks) {
                playAudio(message.delta);
            }
        },
        onReceivedResponseAudioTranscriptDelta: message => {
            const text = stripModelTokens(message.delta || "");
            if (text) showAssistantText(text);
        },
        onReceivedResponseTextDelta: _message => {
            // text.delta is not used for TTS — audio_transcript.delta is always preferred
        },
        onReceivedTrace: trace => {
            if (ft.latencyToast) turnLatency.add(trace);
            voiceTurn.mark(trace.stage, `${trace.stage} ${trace.duration_ms}ms`, { ...trace });
        },
        onReceivedRegionSlow: message => {
            console.warn(`Region slow: ${message.current_region} took ${message.latency_ms}ms, suggesting ${message.suggested_region}`);
            setRegionSuggestion({ current: message.current_region, suggested: message.suggested_region, latency: message.latency_ms });
        },
        onReceivedInputAudioTranscriptionCompleted: message => {
            if (message.transcript) {
                setCompletedUserMessages(prev => [...prev, message.transcript]);
                setCurrentUserTranscript("");

                const nameDetection = detectNameMentions(message.transcript);
                if (nameDetection.hasNameMention) {
                    console.log("👤 Name mentioned in transcript:", nameDetection.detectedNames);
                }
            }
        },
        onReceivedInputAudioBufferSpeechStarted: () => {
            turnLatency.startTurn();
            voiceTurn.start();
            // Clear current user transcript when starting new speech and stop audio player
            setCurrentUserTranscript("");
            stopHdAudio();
            avatarTextBufferRef.current = "";
            avatar.stopSpeaking();
        },
        onReceivedResponseDone: message => {
            console.log(`📨 Response done (hdVoice=${hdVoiceEnabled}, avatar=${avatarEnabled})`);
            if (avatarSpeaks) flushAvatarBuffer();
            else if (hdSpeaks) flushHdBuffer();
            voiceTurn.onResponseDone(message);
            // Assistant response completed - add to completed messages
            setCompletedAssistantMessages(prev => {
                if (currentAssistantTranscript && !prev.includes(currentAssistantTranscript)) {
                    return [...prev, currentAssistantTranscript];
                }
                return prev;
            });
            setCurrentAssistantTranscript("");
        },
        onReceivedExtensionMiddleTierToolResponse: message => {
            console.log("🔧 Tool Response Received:", message.tool_name, message.tool_result);

            try {
                if (message.tool_name === "search_public_context") {
                    setLivePublicSources(JSON.parse(message.tool_result));
                    return;
                }
                const result: ToolResult = JSON.parse(message.tool_result);
                console.log("📋 Parsed Tool Result:", result);

                // Handle enhanced grounding format
                if ("grounding_info" in result && result.grounding_info) {
                    console.log("✅ Enhanced grounding detected:", result);
                    setEnhancedGrounding(result as EnhancedToolResult);
                    setIsGroundingVisible(true);

                    // Convert enhanced sources to legacy format for backward compatibility
                    if (result.sources) {
                        const files: GroundingFile[] = result.sources.map(x => ({
                            id: x.chunk_id,
                            name: x.title || "Document sans titre",
                            content: x.chunk
                        }));
                        setGroundingFiles(prev => [...prev, ...files]);
                    }
                }
                // Handle legacy grounding format
                else if (result.sources && Array.isArray(result.sources)) {
                    console.log("📄 Legacy grounding format:", result.sources.length, "sources");
                    const files: GroundingFile[] = result.sources.map(x => {
                        return { id: x.chunk_id, name: x.title, content: x.chunk };
                    });
                    setGroundingFiles(prev => [...prev, ...files]);
                }

                // Extract RAG sources from tool response if available
                try {
                    // Check if tool response contains call history metadata
                    if (featureFlags.callHistory && "__CALL_HISTORY_METADATA__" in result && result.__CALL_HISTORY_METADATA__) {
                        const callHistoryData = result.__CALL_HISTORY_METADATA__ as CallHistoryMetadata[];
                        console.log("📞 Call history metadata detected:", callHistoryData);

                        // Show the first customer's call history in popup
                        if (callHistoryData.length > 0) {
                            setCallHistoryMetadata(callHistoryData[0]);
                            setIsCallHistoryVisible(true);
                            console.log("📋 Displaying call history for:", callHistoryData[0].customer);
                        }
                    }

                    // Check if tool response contains metadata for RAG sources
                    const toolResponseText = message.tool_result;
                    const metadataMatch = toolResponseText.match(/__METADATA__: (.+)$/);

                    if (metadataMatch) {
                        const metadata = JSON.parse(metadataMatch[1]);
                        if (Array.isArray(metadata)) {
                            setRagSources(metadata);
                            console.log("📚 Extracted RAG sources:", metadata);
                        }
                    }
                } catch (error) {
                    console.warn("Failed to extract RAG metadata:", error);
                }
            } catch (parseError) {
                console.error("❌ Failed to parse tool result:", parseError);
            }
        },
        enableInputAudioTranscription: true // Enable transcription
    });

    const { reset: resetAudioPlayer, play: playAudio, playPcm, stop: stopAudioPlayer, sampleRate: audioSampleRate } = useAudioPlayer();
    const { start: startAudioRecording, stop: stopAudioRecording } = useAudioRecorder({ onAudioRecorded: addUserAudio });
    const voiceStarting = preparingAudio || (isRecording && (!sessionReady || (voiceLiveTransport === "websocket" && !microphoneReady)));
    const settingsLocked = preparingAudio || isRecording || isTextLoading || (showTextChat && chatMessages.length > 0);

    useEffect(() => {
        if (settingsLocked) setShowSettings(false);
    }, [settingsLocked]);

    // Text chat: GPT-Audio chunks and the premium voice both play through the PCM player.
    const sendTextMessage = () => {
        stopHdAudio();
        avatar.stopSpeaking();
        const generateAudio = !hdVoiceEnabled && !avatarEnabled;
        void resetAudioPlayer();
        void sendMessageWithAudio(textMessage, generateAudio, selectedTextVoice);
    };

    // When HD voice toggles during an active session, update modalities on the fly
    useEffect(() => {
        if (isRecording) {
            sendSessionUpdate();
        }
    }, [hdVoiceEnabled, avatarEnabled]);

    const onToggleListening = async () => {
        if (!isRecording) {
            setVoiceError(undefined);
            setPreparingAudio(true);
            try {
                await resetAudioPlayer();
                setActiveVoiceEngine(preferredVoiceEngine);
                voiceConnectionRequested.current = true;
                setIsRecording(true);
            } catch (error) {
                console.error("Could not initialize audio:", error);
                setVoiceError("connection");
            } finally {
                setPreparingAudio(false);
            }
        } else {
            inputAudioBufferClear();
            endVoiceSession();
        }
    };

    // Function to restart/refresh conversation
    const handleRestartConversation = () => {
        // Add confirmation dialog
        if (chatMessages.length > 0 || completedUserMessages.length > 0 || completedAssistantMessages.length > 0) {
            if (!confirm(t("app.confirmReset"))) {
                return;
            }
        }

        // Clear chat messages from text mode
        clearChatMessages();

        // Clear realtime conversation transcripts
        setCompletedUserMessages([]);
        setCompletedAssistantMessages([]);
        setCurrentUserTranscript("");
        setCurrentAssistantTranscript("");

        // Clear text input
        setTextMessage("");

        // Clear grounding and metadata
        clearGrounding();
        setLivePublicSources(undefined);
        setCallHistoryMetadata(null);
        setIsCallHistoryVisible(false);

        // Stop current recording if active
        if (isRecording) {
            onToggleListening();
        }

        console.log("🔄 Conversation restarted");
    };

    const toggleAvatar = async () => {
        if (!avatarEnabled) {
            // Enable avatar — show the panel immediately with connecting spinner.
            // The settings useEffect will handle the actual connect.
            setAvatarEnabled(true);
            setHdVoiceEnabled(false);
        } else {
            // Disable avatar — disconnect and hide the panel.
            setAvatarEnabled(false);
            await avatar.disconnect().catch(() => {});
        }
    };

    const { t, i18n } = useTranslation();
    const micLabel = isRecording ? (voiceStarting ? t("status.cancelStart") : t("app.stopRecording")) : t("app.startRecording");
    const premiumVoiceGroups = useMemo(() => getPremiumVoiceGroups(premiumVoiceFamily), [premiumVoiceFamily]);
    const avatarVoiceGroups = useMemo(() => getAvatarVoiceGroups(), []);

    // Auto-select HD voice when i18n language changes
    useEffect(() => {
        const locale = getHdLocale(i18n.language);
        const currentLocale = hdVoice.split("-").slice(0, 2).join("-");
        if (currentLocale !== locale) {
            const defaultPremiumVoice = getDefaultPremiumVoice(locale, premiumVoiceFamily);
            const defaultAvatarVoice = getDefaultAvatarVoice(locale);
            if (defaultPremiumVoice) setHdVoice(defaultPremiumVoice);
            if (defaultAvatarVoice) setAvatarVoice(defaultAvatarVoice);
        }
    }, [i18n.language, premiumVoiceFamily]);

    useEffect(() => {
        const voiceStillInFamily = Object.values(premiumVoiceGroups).some(group => group.voices.some(voice => voice.value === hdVoice));
        if (!voiceStillInFamily) {
            const locale = getHdLocale(i18n.language);
            const nextVoice = getDefaultPremiumVoice(locale, premiumVoiceFamily);
            if (nextVoice) setHdVoice(nextVoice);
        }
    }, [hdVoice, i18n.language, premiumVoiceFamily, premiumVoiceGroups]);

    useEffect(() => {
        const voiceStillAvatarSafe = Object.values(avatarVoiceGroups).some(group => group.voices.some(voice => voice.value === avatarVoice));
        if (!voiceStillAvatarSafe) {
            const nextVoice = getDefaultAvatarVoice(getHdLocale(i18n.language));
            if (nextVoice) setAvatarVoice(nextVoice);
        }
    }, [avatarVoice, avatarVoiceGroups, i18n.language]);

    const segmentGroup = "flex min-h-11 flex-wrap rounded-xl bg-muted p-1";
    const segmentClass =
        "flex min-h-9 flex-1 items-center justify-center gap-2 rounded-lg px-2 py-1 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm focus-visible:outline-[var(--brand-primary)] [&>svg]:aria-pressed:text-[var(--brand-primary)]";
    const optionClass =
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted aria-pressed:border-[var(--brand-primary)] aria-pressed:bg-muted focus-visible:outline-[var(--brand-primary)] [&>svg]:aria-pressed:text-[var(--brand-primary)]";
    const selectClass =
        "h-11 min-w-0 max-w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-[var(--brand-primary)]";

    const selectAvatarType = (type: "video" | "photo" | "custom") => {
        setAvatarType(type);
        if (type === "video") {
            setAvatarCharacter("lisa");
            setAvatarStyle("casual-sitting");
        } else if (type === "photo") {
            setAvatarCharacter("Camila");
            setAvatarStyle("default");
        } else {
            setAvatarStyle("default");
        }
    };

    const mode = showTextChat ? "text" : "voice";
    const renderConversationToolbar = () => {
        const usesTranscriptVoice = hdVoiceEnabled || avatarEnabled;
        return (
            <>
                <fieldset disabled={settingsLocked} className="min-w-0 disabled:opacity-60">
                    <div className="flex flex-col items-center gap-3 border-b border-border pb-3 lg:flex-row lg:justify-between">
                        {featureFlags.voiceMode && featureFlags.textMode && (
                            <div className={`${segmentGroup} w-full shrink-0 sm:w-64`} role="group" aria-label={t("mode.label")}>
                                <button
                                    type="button"
                                    onClick={() => setShowTextChat(false)}
                                    aria-pressed={!showTextChat}
                                    title={t("mode.voiceHelp")}
                                    className={segmentClass}
                                >
                                    <Mic className="h-4 w-4" /> {t("mode.voice")}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowTextChat(true)}
                                    aria-pressed={showTextChat}
                                    title={t("mode.textHelp")}
                                    className={segmentClass}
                                >
                                    <MessageSquare className="h-4 w-4" /> {t("mode.text")}
                                </button>
                            </div>
                        )}
                        <div className="flex flex-wrap items-center justify-center gap-2 empty:hidden">
                            {featureFlags.voiceSelector &&
                                !usesTranscriptVoice &&
                                (mode === "voice" && voiceLive ? (
                                    <span className="w-full text-sm text-muted-foreground sm:w-auto sm:pr-2">{t("voiceEngine.liveVoice")}</span>
                                ) : mode === "voice" ? (
                                    <CompactVoiceSelector
                                        key="realtime"
                                        selectedVoice={selectedRealtimeVoice}
                                        onVoiceChange={updateRealtimeVoice}
                                        mode="realtime"
                                    />
                                ) : (
                                    <CompactVoiceSelector key="text" selectedVoice={selectedTextVoice} onVoiceChange={updateTextVoice} mode="text" />
                                ))}
                            {ft.hdVoice && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setHdVoiceEnabled(!hdVoiceEnabled);
                                        if (avatarEnabled) {
                                            setAvatarEnabled(false);
                                            avatar.disconnect().catch(() => {});
                                        }
                                    }}
                                    aria-pressed={hdVoiceEnabled}
                                    aria-label={hdVoiceEnabled ? t("voice.disableNaturalVoice") : t("voice.enableNaturalVoice")}
                                    className={optionClass}
                                >
                                    <Headphones className="h-4 w-4" /> {t("voice.naturalVoice")}
                                </button>
                            )}
                            {featureFlags.avatar && ft.avatar && (
                                <button
                                    type="button"
                                    onClick={toggleAvatar}
                                    aria-pressed={avatarEnabled}
                                    aria-label={avatarEnabled ? t("voice.disableAvatar") : t("voice.enableAvatar")}
                                    className={optionClass}
                                >
                                    <Video className="h-4 w-4" /> {t("voice.avatar")}
                                </button>
                            )}
                        </div>
                    </div>

                    {hdVoiceEnabled && !avatarEnabled && (
                        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                            <div className={`${segmentGroup} w-full sm:w-64`} role="group" aria-label={t("voice.familyLabel")}>
                                {(["dragon-hd", "mai-voice-2"] as const).map(family => (
                                    <button
                                        key={family}
                                        type="button"
                                        onClick={() => setPremiumVoiceFamily(family)}
                                        aria-pressed={premiumVoiceFamily === family}
                                        className={segmentClass}
                                    >
                                        {t(`voice.family.${family}`)}
                                    </button>
                                ))}
                            </div>
                            <select
                                aria-label={t("voice.naturalVoiceLabel")}
                                className={`${selectClass} w-full sm:w-72`}
                                value={hdVoice}
                                onChange={e => setHdVoice(e.target.value)}
                            >
                                {Object.entries(premiumVoiceGroups).map(([locale, { label, voices }]) => (
                                    <optgroup key={locale} label={label}>
                                        {voices.map(v => (
                                            <option key={v.value} value={v.value}>
                                                {formatVoiceOptionLabel(v)}
                                            </option>
                                        ))}
                                    </optgroup>
                                ))}
                            </select>
                        </div>
                    )}
                </fieldset>
                {settingsLocked && (
                    <p className="mt-2 text-xs text-muted-foreground" role="status">
                        {t("voice.settingsLocked")}
                    </p>
                )}
            </>
        );
    };

    const renderAvatarSettings = () => (
        <fieldset disabled={settingsLocked} className="min-w-0 border-t border-border pt-2 disabled:opacity-60">
            <button
                type="button"
                onClick={() => setAvatarSettingsOpen(open => !open)}
                aria-expanded={avatarSettingsOpen}
                aria-controls={`avatar-settings-${mode}`}
                className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm font-semibold text-foreground hover:bg-muted focus-visible:outline-[var(--brand-primary)]"
            >
                <SlidersHorizontal className="h-4 w-4 shrink-0" />
                {avatarSettingsOpen ? t("voice.hideAvatarSettings") : t("voice.customizeAvatar")}
                <ChevronDown className={`ml-auto h-4 w-4 shrink-0 ${avatarSettingsOpen ? "rotate-180" : ""}`} />
            </button>
            {avatarSettingsOpen && (
                <div id={`avatar-settings-${mode}`} className="mt-2 text-left">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
                        <label className="min-w-0 text-xs font-medium text-foreground lg:col-span-3">
                            {t("voice.avatarVoiceLabel")}
                            <select className={`${selectClass} mt-1 w-full`} value={avatarVoice} onChange={e => setAvatarVoice(e.target.value)}>
                                {Object.entries(avatarVoiceGroups).map(([locale, { label, voices }]) => (
                                    <optgroup key={locale} label={label}>
                                        {voices.map(v => (
                                            <option key={v.value} value={v.value}>
                                                {formatVoiceOptionLabel(v)}
                                            </option>
                                        ))}
                                    </optgroup>
                                ))}
                            </select>
                        </label>
                        <div className="text-xs font-medium text-foreground lg:col-span-3">
                            <span id={`avatar-type-${mode}`}>{t("voice.avatarTypeLabel")}</span>
                            <div className={`${segmentGroup} mt-1`} role="group" aria-labelledby={`avatar-type-${mode}`}>
                                <button type="button" onClick={() => selectAvatarType("video")} aria-pressed={avatarType === "video"} className={segmentClass}>
                                    {t("avatar.video")}
                                </button>
                                <button type="button" onClick={() => selectAvatarType("photo")} aria-pressed={avatarType === "photo"} className={segmentClass}>
                                    {t("avatar.photo")}
                                </button>
                                {ft.customAvatar && (
                                    <button
                                        type="button"
                                        onClick={() => selectAvatarType("custom")}
                                        aria-pressed={avatarType === "custom"}
                                        className={segmentClass}
                                    >
                                        {t("avatar.custom")}
                                    </button>
                                )}
                            </div>
                        </div>
                        {avatarType === "video" && (
                            <>
                                <div className="text-xs font-medium text-foreground sm:col-span-2">
                                    <span id={`avatar-framing-${mode}`}>{t("avatar.framingLabel")}</span>
                                    <div className={`${segmentGroup} mt-1`} role="group" aria-labelledby={`avatar-framing-${mode}`}>
                                        {(["visage", "entier"] as const).map(crop => (
                                            <button
                                                key={crop}
                                                type="button"
                                                onClick={() => setAvatarCrop(crop)}
                                                aria-pressed={avatarCrop === crop}
                                                className={segmentClass}
                                            >
                                                {t(crop === "visage" ? "avatar.face" : "avatar.person")}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <label className="min-w-0 text-xs font-medium text-foreground lg:col-span-2">
                                    {t("voice.avatarCharacterLabel")}
                                    <select
                                        className={`${selectClass} mt-1 w-full`}
                                        value={avatarCharacter}
                                        onChange={e => {
                                            const char = e.target.value;
                                            setAvatarCharacter(char);
                                            setAvatarStyle(VIDEO_AVATARS[char]?.[0] || "casual-sitting");
                                            setAvatarVoice(voiceForCharacter(char, getHdLocale(i18n.language)));
                                        }}
                                    >
                                        {Object.keys(VIDEO_AVATARS).map(c => (
                                            <option key={c} value={c}>
                                                {readableAvatarName(c)}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <label className="min-w-0 text-xs font-medium text-foreground lg:col-span-2">
                                    {t("voice.avatarStyleLabel")}
                                    <select className={`${selectClass} mt-1 w-full`} value={avatarStyle} onChange={e => setAvatarStyle(e.target.value)}>
                                        {(VIDEO_AVATARS[avatarCharacter] || []).map(style => (
                                            <option key={style} value={style}>
                                                {readableAvatarName(style)}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            </>
                        )}
                    </div>
                    {avatarType === "custom" && (
                        <div className="mt-3">
                            <CustomAvatarConfig value={customAvatarId} onChange={setCustomAvatarId} />
                        </div>
                    )}
                    {avatarType === "photo" && (
                        <div className="mt-3">
                            <PhotoAvatarGallery
                                characters={PHOTO_AVATARS}
                                selected={avatarCharacter}
                                onSelect={c => {
                                    setAvatarCharacter(c);
                                    setAvatarStyle("default");
                                    setAvatarVoice(voiceForCharacter(c, getHdLocale(i18n.language)));
                                }}
                            />
                        </div>
                    )}
                    <p className="mt-3 text-xs text-muted-foreground">{t("voice.avatarVoiceHint")}</p>
                </div>
            )}
        </fieldset>
    );

    return (
        <div className="relative flex min-h-screen flex-col overflow-hidden">
            {/* Floating background elements */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
                <div className="floating-element bg-[var(--brand-primary)]/5 pointer-events-none absolute left-10 top-20 h-64 w-64 rounded-full blur-3xl"></div>
                <div className="floating-element bg-[var(--brand-accent)]/5 pointer-events-none absolute right-16 top-40 h-96 w-96 rounded-full blur-3xl [animation-delay:2s]"></div>
                <div className="floating-element bg-[var(--brand-primary)]/5 pointer-events-none absolute bottom-20 left-1/3 h-80 w-80 rounded-full blur-3xl [animation-delay:4s]"></div>
            </div>

            {featureFlags.help && <HelpDialog open={isHelpOpen} onOpenChange={setIsHelpOpen} />}

            {/* Region slow suggestion toast */}
            {regionSuggestion && (
                <div className="border-[var(--semantic-warning)]/50 fixed left-1/2 top-4 z-banner flex -translate-x-1/2 items-center gap-3 rounded-xl border bg-[var(--semantic-warning-bg)] px-4 py-3 shadow-lg">
                    <span className="text-sm text-[var(--semantic-warning-fg)]">
                        {t("region.slow", { latency: regionSuggestion.latency, region: regionSuggestion.current })}
                    </span>
                    <button
                        onClick={() => {
                            fetch("/api/realtime-region", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ region: regionSuggestion.suggested })
                            }).then(() => {
                                setRegionSuggestion(null);
                                endVoiceSession();
                                setTimeout(() => {
                                    voiceConnectionRequested.current = true;
                                    setIsRecording(true);
                                }, 500);
                            });
                        }}
                        className="rounded-lg bg-[var(--brand-primary)] px-3 py-1 text-xs font-medium text-white"
                    >
                        {t("region.switchTo", { region: regionSuggestion.suggested })}
                    </button>
                    <button onClick={() => setRegionSuggestion(null)} className="text-xs text-[var(--semantic-warning-fg)] hover:underline">
                        {t("common.dismiss")}
                    </button>
                </div>
            )}

            <main className="relative z-content flex flex-1 flex-col items-center px-3 pt-5 sm:px-6 md:px-20 md:pt-[clamp(1.5rem,6svh,5rem)]">
                <div className="mb-4 max-w-4xl text-balance text-center">
                    <h1 className="text-xl font-bold text-[var(--brand-title)] sm:text-2xl lg:text-4xl">{t("app.title")}</h1>
                    <p className="mt-1 hidden font-medium text-muted-foreground sm:block lg:text-lg">{t("app.subtitle")}</p>
                </div>

                <div className="glass-card mb-4 w-full max-w-4xl rounded-3xl p-4 text-center sm:px-6">
                    {(featureFlags.voiceMode || featureFlags.textMode) && renderConversationToolbar()}
                    <div className={`grid grid-cols-1 items-center gap-4 py-4 sm:py-5 ${featureFlags.avatar && avatarEnabled ? "sm:grid-cols-2" : ""}`}>
                        {/* Voice Mode */}
                        {!showTextChat && featureFlags.voiceMode && (
                            <div className="mx-auto flex max-w-sm flex-col items-center gap-2 pt-1 sm:gap-3 sm:py-3">
                                <Button
                                    id="mic-button"
                                    data-keep-visible
                                    onClick={onToggleListening}
                                    disabled={preparingAudio}
                                    className={`h-16 w-16 rounded-full text-white motion-safe:hover:scale-105 motion-reduce:animate-none sm:h-20 sm:w-20 ${
                                        isRecording && !voiceStarting
                                            ? "recording-pulse bg-red-500 hover:bg-red-600"
                                            : "bg-[var(--brand-primary)] shadow-md hover:bg-[var(--brand-primary-hover)]"
                                    }`}
                                    aria-label={micLabel}
                                >
                                    {voiceStarting ? (
                                        <LoaderCircle aria-hidden="true" className="h-8 w-8 motion-safe:animate-spin" />
                                    ) : isRecording ? (
                                        <MicOff className="h-8 w-8" />
                                    ) : (
                                        <Mic className="h-8 w-8" />
                                    )}
                                </Button>
                                <p className="font-semibold text-foreground">{micLabel}</p>

                                {voiceError ? (
                                    <p role="alert" className="text-sm text-[var(--semantic-danger)]">
                                        {t(
                                            voiceError === "microphone"
                                                ? "demoLab.microphoneError"
                                                : voiceLive
                                                  ? "demoLab.connectionError"
                                                  : "status.connectionError"
                                        )}
                                    </p>
                                ) : voiceStarting ? (
                                    <p role="status" className="text-balance text-sm text-foreground">
                                        {t("status.starting")}
                                    </p>
                                ) : (
                                    <StatusMessage isRecording={isRecording} />
                                )}
                                <p className="text-xs text-muted-foreground" aria-live="polite">
                                    {voiceLive
                                        ? t("voiceEngine.statusLive", { transport: voiceLiveTransport === "webrtc" ? "WebRTC" : "WebSocket" })
                                        : t("voiceEngine.statusRealtime")}
                                </p>
                            </div>
                        )}

                        {/* Text Mode */}
                        {showTextChat && featureFlags.textMode && (
                            <div className="min-w-0 space-y-4">
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        data-keep-visible
                                        value={textMessage}
                                        onChange={e => setTextMessage(e.target.value)}
                                        onKeyPress={e => {
                                            if (e.key === "Enter" && !e.shiftKey && textMessage.trim() && !isTextLoading) {
                                                e.preventDefault();
                                                sendTextMessage();
                                                setTextMessage("");
                                            }
                                        }}
                                        placeholder={t("app.textPlaceholder")}
                                        aria-label={t("app.textPlaceholder")}
                                        disabled={isTextLoading}
                                        className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-card px-3 text-foreground placeholder-muted-foreground focus-visible:outline-[var(--brand-primary)]"
                                    />
                                    <Button
                                        onClick={() => {
                                            if (textMessage.trim() && !isTextLoading) {
                                                sendTextMessage();
                                                setTextMessage("");
                                            }
                                        }}
                                        disabled={!textMessage.trim() || isTextLoading}
                                        aria-label={t("app.sendMessage")}
                                        className="h-11 w-11 shrink-0 rounded-xl bg-[var(--brand-primary)] p-0 text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
                                    >
                                        {isGeneratingAudio ? (
                                            <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                        ) : (
                                            <Send className="h-5 w-5" />
                                        )}
                                    </Button>
                                </div>

                                {/* Chat Messages Display */}
                                {chatMessages.length > 0 && (
                                    <div className="max-h-[50vh] space-y-2 overflow-y-auto rounded-2xl bg-muted/30 p-3 [overflow-wrap:anywhere]">
                                        {chatMessages.map((message, index) => (
                                            <div key={index} className="w-full">
                                                <div
                                                    className={`w-full rounded-2xl px-3 py-2 ${
                                                        message.role === "user"
                                                            ? "bg-[var(--chat-user-bg)] text-right text-white shadow-sm"
                                                            : "border border-border bg-card text-left text-foreground shadow-sm"
                                                    }`}
                                                >
                                                    <div
                                                        className={`mb-1 flex items-center gap-2 text-xs font-medium ${
                                                            message.role === "user" ? "text-white" : "text-[var(--brand-text)]"
                                                        }`}
                                                    >
                                                        <span>{message.role === "user" ? t("app.you") : t("app.assistant")}</span>
                                                        {message.role === "assistant" && message.audio && (
                                                            <div className="bg-[var(--brand-primary)]/10 flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-[var(--brand-text)]">
                                                                <Volume2 className="h-3 w-3" />
                                                                <span>Audio</span>
                                                            </div>
                                                        )}
                                                    </div>
                                                    <div className="whitespace-pre-wrap text-sm leading-relaxed">{message.content}</div>
                                                    {message.role === "assistant" && message.audioTranscript && (
                                                        <div className="mt-1 border-l-2 border-border pl-2 text-xs italic text-muted-foreground">
                                                            {t("audio.transcriptLabel")}: "{message.audioTranscript}"
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                        <div ref={chatMessagesEndRef} />
                                    </div>
                                )}

                                {/* Audio Player */}
                                {(lastAudioData || isGeneratingAudio) && (
                                    <AudioPlayer
                                        audioData={lastAudioData || undefined}
                                        audioFormat={lastAudioFormat || "mp3"}
                                        voice={lastVoice || selectedTextVoice}
                                        transcript={lastAudioTranscript || undefined}
                                        isLoading={isGeneratingAudio && !lastAudioData}
                                    />
                                )}

                                <p className="text-sm text-muted-foreground">{t("app.chatHint")}</p>
                            </div>
                        )}
                        {featureFlags.avatar && avatarEnabled && (
                            <AvatarView
                                videoRef={avatar.videoElementRef}
                                isConnecting={pendingAvatar || avatar.isConnecting}
                                isConnected={avatar.isConnected}
                                error={avatar.error}
                                cropMode={avatarCrop}
                                avatarCharacter={avatarCharacter}
                                avatarStyle={avatarStyle}
                                avatarType={avatarType}
                            />
                        )}
                    </div>
                    {avatarEnabled && renderAvatarSettings()}
                </div>

                <FloatingIconsBar
                    onNewConversationClick={handleRestartConversation}
                    onTranscriptClick={() => setIsTranscriptVisible(!isTranscriptVisible)}
                    onHelpClick={() => setIsHelpOpen(true)}
                    onSettingsClick={() => setShowSettings(!showSettings)}
                    isTranscriptActive={isTranscriptVisible}
                    isHelpActive={isHelpOpen}
                    isSettingsActive={showSettings}
                    settingsDisabled={settingsLocked}
                    newConversationDisabled={isTextLoading || preparingAudio}
                    showHelpButton={featureFlags.help && ft.help}
                    showTranscriptButton={featureFlags.transcript && ft.transcript}
                />

                {/* Grounding files section */}
                {featureFlags.grounding && (
                    <div className="w-full max-w-4xl">
                        <GroundingFiles files={groundingFiles} onSelected={setSelectedFile} onDismiss={() => setGroundingFiles([])} />
                    </div>
                )}

                {/* RAG Sources Display */}
                {featureFlags.grounding && ragSources.length > 0 && (
                    <div className="w-full max-w-4xl">
                        <RagSourceDisplay sources={ragSources} className="glass-card rounded-2xl p-4" />
                    </div>
                )}
            </main>

            {/* Footer */}
            <footer className="relative z-0 text-balance px-3 py-4 text-center text-sm text-muted-foreground md:px-20">
                {t("app.footer", { engine: voiceLive ? "Voice Live" : "GPT Realtime" })}
            </footer>

            {/* File viewer */}
            {featureFlags.grounding && <GroundingFileView groundingFile={selectedFile} onClosed={() => setSelectedFile(null)} />}

            <SettingsPanel
                toggles={ft}
                onUpdate={(key, value) => {
                    updateFt(key, value);
                    if (!value && key === "avatar") setAvatarEnabled(false);
                    if (!value && key === "hdVoice") setHdVoiceEnabled(false);
                    if (!value && key === "customAvatar" && avatarType === "custom") setAvatarType("video");
                    if (!value && key === "transcript") setIsTranscriptVisible(false);
                    if (!value && key === "help") setIsHelpOpen(false);
                }}
                open={showSettings && !settingsLocked}
                onClose={() => setShowSettings(false)}
                voiceEngine={
                    labAvailability?.voice
                        ? {
                              value: voiceLive ? "live" : "realtime",
                              disabled: settingsLocked,
                              onChange: engine => {
                                  setVoiceEngineOverride(engine);
                                  setVoiceError(undefined);
                              }
                          }
                        : undefined
                }
                onOpenTelemetry={
                    featureFlags.telemetry
                        ? () => {
                              setShowSettings(false);
                              setIsTelemetryVisible(true);
                          }
                        : undefined
                }
            />

            {/* Floating panels share one dock so they stack instead of overlapping */}
            <OverlayDock hideBelowLg={isTranscriptVisible}>
                {featureFlags.callHistory && callHistoryMetadata && (
                    <CallHistoryPopup
                        isVisible={isCallHistoryVisible}
                        onClose={() => setIsCallHistoryVisible(false)}
                        customer={callHistoryMetadata.customer}
                        callHistory={callHistoryMetadata.call_history}
                    />
                )}
                {featureFlags.telemetry && <TelemetryPanel isVisible={isTelemetryVisible} onToggle={() => setIsTelemetryVisible(false)} />}
                {featureFlags.grounding && enhancedGrounding && (
                    <EnhancedGroundingDisplay
                        sources={enhancedGrounding.sources}
                        grounding_info={enhancedGrounding.grounding_info}
                        isVisible={isGroundingVisible}
                        onToggle={() => setIsGroundingVisible(false)}
                    />
                )}
                {livePublicSources && <PublicSourcesPopup result={livePublicSources} onClose={() => setLivePublicSources(undefined)} />}
                {ft.debugPanel && <DebugTimingPanel runs={debugTiming.runs} onClear={debugTiming.clear} onClose={() => updateFt("debugPanel", false)} />}
                {ft.latencyToast && <LatencyToast traces={turnLatency.traces} onClose={turnLatency.dismiss} />}
            </OverlayDock>

            {/* Transcript drawer, next to the icon rail */}
            {featureFlags.transcript && (
                <TranscriptPanel
                    isRecording={isRecording}
                    currentUserInput={currentUserTranscript}
                    currentAssistantResponse={currentAssistantTranscript}
                    userMessages={completedUserMessages}
                    assistantMessages={completedAssistantMessages}
                    isVisible={isTranscriptVisible}
                    onToggle={() => setIsTranscriptVisible(false)}
                />
            )}

            {/* Content Safety Popup */}
            {featureFlags.contentSafety && (
                <ContentSafetyPopup
                    isVisible={isContentSafetyVisible}
                    onClose={() => setIsContentSafetyVisible(false)}
                    errorDetails={contentSafetyDetails || undefined}
                />
            )}
        </div>
    );
}

export default App;
