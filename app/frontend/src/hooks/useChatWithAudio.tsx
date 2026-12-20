import { useState, useCallback } from "react";

import type { LivePublicSources } from "@/components/ui/demo-lab";
import type { StageTrace } from "@/components/ui/latency-toast";

interface ChatMessage {
    role: "user" | "assistant";
    content: string;
    timestamp: Date;
    audio?: string; // base64 encoded audio data
    audioFormat?: string; // mp3, wav
    audioTranscript?: string;
    audioId?: string;
    voice?: string;
}

interface UseChatWithAudioParams {
    onNewMessage?: (message: ChatMessage) => void;
    onAudioReceived?: (audioData: string, format: string, transcript?: string) => void;
    onError?: (error: string) => void;
    onContentSafetyError?: (errorDetails: { message: string; reason?: string; action?: string; documentation?: string }) => void;
    onPublicSources?: (sources: LivePublicSources) => void;
    onTraces?: (traces: StageTrace[]) => void;
    /** Text as it streams in, for the avatar or HD voice sentence buffers. */
    onTextDelta?: (delta: string) => void;
    /** 24 kHz PCM16 chunk (base64) to play while the answer streams. */
    onAudioDelta?: (base64Pcm: string) => void;
    /** Persona chosen by this user; sent with each request. */
    proactiveSelling?: boolean;
}

interface ChatStreamEvent {
    type: "text" | "audio" | "public_sources" | "done" | "error";
    delta?: string;
    data?: string | LivePublicSources;
}

interface ChatApiResponse {
    message: string;
    audio?: string; // base64 encoded audio
    audio_format?: string; // mp3, wav
    audio_transcript?: string;
    audio_id?: string;
    public_sources?: LivePublicSources;
    traces?: StageTrace[];
    role: string;
    tokens_used?: number;
    model: string;
    error?: string;
    error_type?: string;
    details?: {
        reason?: string;
        action?: string;
        documentation?: string;
    };
}

interface UseChatWithAudioReturn {
    messages: ChatMessage[];
    isLoading: boolean;
    isGeneratingAudio: boolean;
    sendMessage: (message: string, generateAudio?: boolean, voice?: string) => Promise<ChatMessage | null>;
    clearMessages: () => void;
    lastAudioData: string | null;
    lastAudioFormat: string | null;
    lastAudioTranscript: string | null;
    lastVoice: string | null;
    setLastAudioData: (data: string | null) => void;
    setLastAudioFormat: (format: string | null) => void;
    setLastAudioTranscript: (transcript: string | null) => void;
    setLastVoice: (voice: string | null) => void;
}

export function useChatWithAudio({
    onNewMessage,
    onAudioReceived,
    onError,
    onContentSafetyError,
    onPublicSources,
    onTraces,
    onTextDelta,
    onAudioDelta,
    proactiveSelling = false
}: UseChatWithAudioParams = {}): UseChatWithAudioReturn {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
    const [lastAudioData, setLastAudioData] = useState<string | null>(null);
    const [lastAudioFormat, setLastAudioFormat] = useState<string | null>(null);
    const [lastAudioTranscript, setLastAudioTranscript] = useState<string | null>(null);
    const [lastVoice, setLastVoice] = useState<string | null>(null);

    const sendMessage = useCallback(
        async (message: string, generateAudio: boolean = true, voice: string = "alloy"): Promise<ChatMessage | null> => {
            if (!message.trim() || isLoading) return null;

            const userMessage: ChatMessage = {
                role: "user",
                content: message.trim(),
                timestamp: new Date()
            };

            // Add user message to state
            setMessages(prev => [...prev, userMessage]);
            onNewMessage?.(userMessage);

            setIsLoading(true);
            if (generateAudio) {
                setIsGeneratingAudio(true);
            }

            try {
                // Prepare conversation history for API
                const conversationHistory = messages.map(msg => ({
                    role: msg.role,
                    content: msg.content
                }));

                const response = await fetch("/api/chat/stream", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        message: message.trim(),
                        history: conversationHistory,
                        generate_audio: generateAudio,
                        voice: voice,
                        persona: proactiveSelling ? "proactive" : "standard"
                    })
                });

                if (!response.ok || !response.body) {
                    throw new Error(`HTTP error! status: ${response.status}`);
                }

                // Show the answer as it streams: one assistant message, updated in place.
                let streamed = "";
                const streamStart = new Date();
                const upsert = (assistant: ChatMessage) =>
                    setMessages(prev => (prev[prev.length - 1]?.timestamp === streamStart ? [...prev.slice(0, -1), assistant] : [...prev, assistant]));

                let data: ChatApiResponse | null = null;
                const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
                let buffer = "";
                while (!data) {
                    const { value, done } = await reader.read();
                    if (done) break;
                    buffer += value;
                    let boundary = buffer.indexOf("\n\n");
                    while (boundary !== -1) {
                        const line = buffer.slice(0, boundary).replace(/^data: /, "");
                        buffer = buffer.slice(boundary + 2);
                        boundary = buffer.indexOf("\n\n");
                        const event = JSON.parse(line) as ChatStreamEvent & ChatApiResponse;
                        if (event.type === "text" && event.delta) {
                            streamed += event.delta;
                            upsert({ role: "assistant", content: streamed, timestamp: streamStart, voice });
                            onTextDelta?.(event.delta);
                        } else if (event.type === "audio" && typeof event.data === "string") {
                            onAudioDelta?.(event.data);
                        } else if (event.type === "public_sources" && event.data && typeof event.data !== "string") {
                            onPublicSources?.(event.data);
                        } else if (event.type === "done" || event.type === "error") {
                            data = event;
                        }
                    }
                }
                if (!data) {
                    throw new Error("Chat stream ended without a response");
                }
                if (data.traces?.length) {
                    onTraces?.(data.traces);
                }
                if (data.error) {
                    setMessages(prev => (prev[prev.length - 1]?.timestamp === streamStart ? prev.slice(0, -1) : prev));
                }

                // Check for content safety violations first
                if (data.error === "content_safety_violation" || data.error_type === "content_filter") {
                    onContentSafetyError?.({
                        message: data.message || "Contenu non autorisé détecté",
                        reason: data.details?.reason,
                        action: data.details?.action,
                        documentation: data.details?.documentation
                    });
                    return null;
                }

                if (data.error) {
                    throw new Error(data.error);
                }

                const assistantMessage: ChatMessage = {
                    role: "assistant",
                    content: data.message || (data.audio ? data.audio_transcript || "Réponse audio générée" : "No response received"),
                    timestamp: streamStart,
                    audio: data.audio,
                    audioFormat: data.audio_format || "mp3",
                    audioTranscript: data.audio_transcript,
                    audioId: data.audio_id,
                    voice: voice
                };

                upsert(assistantMessage);
                onNewMessage?.(assistantMessage);

                // Handle audio data if available
                if (data.audio && generateAudio) {
                    setLastAudioData(data.audio);
                    setLastAudioFormat(data.audio_format || "mp3");
                    setLastAudioTranscript(data.audio_transcript || null);
                    setLastVoice(voice);

                    onAudioReceived?.(data.audio, data.audio_format || "mp3", data.audio_transcript);

                    console.log("🎵 Audio received:", {
                        format: data.audio_format || "mp3",
                        voice: voice,
                        transcript: data.audio_transcript,
                        size: data.audio.length
                    });
                }

                return assistantMessage;
            } catch (error) {
                console.error("Chat error:", error);

                const errorMessage = error instanceof Error ? error.message : "Unknown error";
                onError?.(errorMessage);

                const errorResponse: ChatMessage = {
                    role: "assistant",
                    content: `Sorry, I encountered an error: ${errorMessage}`,
                    timestamp: new Date()
                };

                setMessages(prev => [...prev, errorResponse]);
                onNewMessage?.(errorResponse);

                return null;
            } finally {
                setIsLoading(false);
                setIsGeneratingAudio(false);
            }
        },
        [messages, isLoading, proactiveSelling, onNewMessage, onAudioReceived, onError, onContentSafetyError, onPublicSources, onTraces, onTextDelta, onAudioDelta]
    );

    const clearMessages = useCallback(() => {
        setMessages([]);
        setLastAudioData(null);
        setLastAudioFormat(null);
        setLastAudioTranscript(null);
        setLastVoice(null);
    }, []);

    return {
        messages,
        isLoading,
        isGeneratingAudio,
        sendMessage,
        clearMessages,
        lastAudioData,
        lastAudioFormat,
        lastAudioTranscript,
        lastVoice,
        setLastAudioData,
        setLastAudioFormat,
        setLastAudioTranscript,
        setLastVoice
    };
}
