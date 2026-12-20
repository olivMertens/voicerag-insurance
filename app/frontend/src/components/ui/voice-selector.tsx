import { useState } from "react";
import { Volume2, Mic } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./button";

interface VoiceSelectorProps {
    selectedVoice: string;
    onVoiceChange: (voice: string) => void;
    disabled?: boolean;
    mode?: "text" | "realtime";
    title?: string;
}

const AVAILABLE_VOICES = [
    { id: "alloy", name: "Alloy" },
    { id: "ash", name: "Ash" },
    { id: "ballad", name: "Ballad" },
    { id: "cedar", name: "Cedar" },
    { id: "coral", name: "Coral" },
    { id: "echo", name: "Echo" },
    { id: "marin", name: "Marin" },
    { id: "sage", name: "Sage" },
    { id: "shimmer", name: "Shimmer" },
    { id: "verse", name: "Verse" }
] as const;

export function VoiceSelector({ selectedVoice, onVoiceChange, disabled = false, mode = "text", title }: VoiceSelectorProps) {
    const [isOpen, setIsOpen] = useState(false);
    const { t } = useTranslation();

    const selectedVoiceData = AVAILABLE_VOICES.find(voice => voice.id === selectedVoice) || AVAILABLE_VOICES[0];

    const modeIcon = mode === "realtime" ? <Mic className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />;
    const modeLabel = mode === "realtime" ? t("voiceSelector.realtimeVoice") : t("voiceSelector.textChatVoice");
    const displayTitle = title || modeLabel;

    return (
        <div className="relative">
            <div className="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
                {modeIcon}
                <span>{displayTitle}</span>
            </div>

            <Button
                onClick={() => setIsOpen(!isOpen)}
                disabled={disabled}
                variant="outline"
                size="sm"
                className="flex w-full items-center justify-between gap-2 border-border bg-card text-foreground hover:bg-muted"
            >
                <div className="flex items-center gap-2">
                    {modeIcon}
                    <span className="capitalize">{selectedVoiceData.name}</span>
                </div>
                <span className="text-xs opacity-70">▼</span>
            </Button>

            {isOpen && (
                <>
                    {/* Backdrop */}
                    <div className="fixed inset-0 z-popover bg-black/20 backdrop-blur-sm" onClick={() => setIsOpen(false)} />

                    {/* Voice Selection Panel */}
                    <div className="absolute left-0 top-full z-popover mt-2 w-80 overflow-hidden rounded-2xl border border-white/20 bg-white/95 shadow-2xl backdrop-blur-md">
                        <div className="bg-gradient-to-r from-blue-600/20 to-blue-500/20 p-4">
                            <div className="flex items-center gap-2 text-gray-800">
                                {modeIcon}
                                <h3 className="font-semibold">{displayTitle}</h3>
                            </div>
                            <p className="mt-1 text-sm text-gray-600">{t("voiceSelector.selectVoice")}</p>
                        </div>

                        <div className="max-h-64 overflow-y-auto">
                            {AVAILABLE_VOICES.map(voice => (
                                <button
                                    key={voice.id}
                                    onClick={() => {
                                        onVoiceChange(voice.id);
                                        setIsOpen(false);
                                    }}
                                    disabled={disabled}
                                    className={`w-full border-b border-gray-100/50 p-3 text-left transition-colors hover:bg-blue-50/80 disabled:cursor-not-allowed disabled:opacity-50 ${
                                        selectedVoice === voice.id ? "border-l-4 border-l-blue-500 bg-blue-100/60" : ""
                                    }`}
                                >
                                    <div className="flex items-start justify-between">
                                        <div>
                                            <div className="font-medium capitalize text-gray-800">
                                                {voice.name}
                                                {selectedVoice === voice.id && (
                                                    <span className="ml-2 rounded-full bg-blue-500 px-2 py-0.5 text-xs text-white">
                                                        {t("voiceSelector.selected")}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="mt-0.5 text-sm text-gray-600">{t(`voiceSelector.voices.${voice.id}`)}</div>
                                        </div>
                                        <div className="text-xs uppercase tracking-wide text-gray-400">{voice.id}</div>
                                    </div>
                                </button>
                            ))}
                        </div>

                        <div className="bg-gray-50/80 p-3 text-center text-xs text-gray-500">{t("voiceSelector.footerNote")}</div>
                    </div>
                </>
            )}
        </div>
    );
}
