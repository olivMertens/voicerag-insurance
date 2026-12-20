import { useState } from "react";
import { Volume2, Mic, ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./button";
import { useOverlay } from "@/hooks/useOverlay";

interface CompactVoiceSelectorProps {
    selectedVoice: string;
    onVoiceChange: (voice: string) => void;
    disabled?: boolean;
    mode?: "text" | "realtime";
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
];

export function CompactVoiceSelector({ selectedVoice, onVoiceChange, disabled = false, mode = "text" }: CompactVoiceSelectorProps) {
    const [isOpen, setIsOpen] = useState(false);
    const { t } = useTranslation();
    useOverlay(isOpen, "popover", () => setIsOpen(false));

    const selectedVoiceData = AVAILABLE_VOICES.find(voice => voice.id === selectedVoice) || AVAILABLE_VOICES[0];
    const modeIcon = mode === "realtime" ? <Mic className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />;

    return (
        <div className="relative w-full sm:w-auto">
            <Button
                onClick={() => setIsOpen(!isOpen)}
                disabled={disabled}
                aria-label={mode === "realtime" ? t("voiceSelector.realtimeVoice") : t("voiceSelector.textChatVoice")}
                aria-expanded={isOpen}
                aria-haspopup="listbox"
                variant="outline"
                className="h-11 w-full gap-2 rounded-xl border-border bg-card px-3 text-foreground hover:bg-muted hover:text-foreground"
            >
                {modeIcon}
                <span className="capitalize">{selectedVoiceData.name}</span>
                <ChevronDown className={`ml-auto h-4 w-4 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
            </Button>

            {isOpen && (
                <>
                    {/* Backdrop */}
                    <div className="fixed inset-0 z-popover" onClick={() => setIsOpen(false)} />

                    {/* Voice Selection Dropdown */}
                    <div className="absolute left-0 top-full z-popover mt-2 w-full overflow-hidden rounded-xl border border-border bg-card shadow-2xl sm:w-64" role="listbox">
                        <div className="border-b border-border bg-[var(--brand-primary)] p-3">
                            <div className="flex items-center gap-2 text-white">
                                {modeIcon}
                                <h3 className="text-sm font-medium">
                                    {mode === "realtime" ? t("voiceSelector.realtimeVoice") : t("voiceSelector.textChatVoice")}
                                </h3>
                            </div>
                        </div>

                        <div className="max-h-48 overflow-y-auto">
                            {AVAILABLE_VOICES.map(voice => (
                                <button
                                    key={voice.id}
                                    onClick={() => {
                                        onVoiceChange(voice.id);
                                        setIsOpen(false);
                                    }}
                                    disabled={disabled}
                                    role="option"
                                    aria-selected={voice.id === selectedVoice}
                                    className={`w-full px-3 py-2 text-left text-sm transition-colors hover:bg-muted ${
                                        voice.id === selectedVoice ? "bg-[var(--brand-primary)]/10 text-foreground" : "text-muted-foreground"
                                    }`}
                                >
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <div className="font-medium text-foreground">{voice.name}</div>
                                            <div className="mt-0.5 text-xs text-muted-foreground">{t(`voiceSelector.voices.${voice.id}`)}</div>
                                        </div>
                                        {voice.id === selectedVoice && <div className="text-sm text-[var(--brand-primary)]">✓</div>}
                                    </div>
                                </button>
                            ))}
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}
