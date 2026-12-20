import { useState, useRef, useEffect } from "react";
import { Play, Pause, Square, Volume2, Loader2, Download } from "lucide-react";
import * as Slider from "@radix-ui/react-slider";
import { useTranslation } from "react-i18next";
import { base64ToBytes } from "@/lib/base64";
import { Button } from "./button";

interface AudioPlayerProps {
    audioData?: string; // Base64 encoded MP3 data
    audioFormat?: string; // Format (mp3, wav)
    isLoading?: boolean;
    onPlayStart?: () => void;
    onPlayEnd?: () => void;
    onError?: (error: string) => void;
    autoPlay?: boolean;
    voice?: string;
    transcript?: string;
}

export function AudioPlayer({
    audioData,
    audioFormat = "mp3",
    isLoading = false,
    onPlayStart,
    onPlayEnd,
    onError,
    autoPlay = false,
    voice = "alloy",
    transcript
}: AudioPlayerProps) {
    const { t } = useTranslation();
    const [isPlaying, setIsPlaying] = useState(false);
    const [duration, setDuration] = useState(0);
    const [currentTime, setCurrentTime] = useState(0);
    const [volume, setVolume] = useState(1.0);
    const [isReady, setIsReady] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const audioRef = useRef<HTMLAudioElement>(null);
    const progressInterval = useRef<number | null>(null);

    // Create audio blob URL from base64 data
    useEffect(() => {
        // Reset state on any new audio/load cycle so stale UI (incl. error) doesn't stick around
        setIsReady(false);
        setDuration(0);
        setCurrentTime(0);
        setIsPlaying(false);
        setError(null);
        if (progressInterval.current) {
            clearInterval(progressInterval.current);
            progressInterval.current = null;
        }

        if (!audioData || isLoading) {
            return;
        }

        try {
            const audioBlob = new Blob([base64ToBytes(audioData)], { type: `audio/${audioFormat}` });
            const audioUrl = URL.createObjectURL(audioBlob);

            if (audioRef.current) {
                audioRef.current.src = audioUrl;
                audioRef.current.load();
                setError(null);
            }

            // Cleanup URL when component unmounts
            return () => {
                URL.revokeObjectURL(audioUrl);
            };
        } catch (err) {
            const errorMsg = `Failed to decode audio data: ${err instanceof Error ? err.message : "Unknown error"}`;
            setError(errorMsg);
            onError?.(errorMsg);
        }
    }, [audioData, audioFormat, isLoading, onError]);

    // Auto-play when audio is ready
    useEffect(() => {
        if (isReady && autoPlay && !isPlaying && audioData) {
            handlePlay();
        }
    }, [isReady, autoPlay, audioData]);

    const handlePlay = async () => {
        if (!audioRef.current || isLoading) return;

        try {
            await audioRef.current.play();
            setIsPlaying(true);
            onPlayStart?.();

            // Start progress tracking
            if (progressInterval.current) {
                clearInterval(progressInterval.current);
                progressInterval.current = null;
            }
            progressInterval.current = window.setInterval(() => {
                if (audioRef.current) {
                    setCurrentTime(audioRef.current.currentTime);
                }
            }, 100);
        } catch (err) {
            const errorMsg = `Playback failed: ${err instanceof Error ? err.message : "Unknown error"}`;
            setError(errorMsg);
            onError?.(errorMsg);
        }
    };

    const handlePause = () => {
        if (!audioRef.current) return;

        audioRef.current.pause();
        setIsPlaying(false);

        if (progressInterval.current) {
            clearInterval(progressInterval.current);
            progressInterval.current = null;
        }
    };

    const handleStop = () => {
        if (!audioRef.current) return;

        audioRef.current.pause();
        audioRef.current.currentTime = 0;
        setIsPlaying(false);
        setCurrentTime(0);

        if (progressInterval.current) {
            clearInterval(progressInterval.current);
            progressInterval.current = null;
        }

        onPlayEnd?.();
    };

    const handleVolumeChange = (newVolume: number) => {
        setVolume(newVolume);
        if (audioRef.current) {
            audioRef.current.volume = newVolume;
        }
    };

    const handleSeek = (seekTime: number) => {
        if (!audioRef.current) return;

        audioRef.current.currentTime = seekTime;
        setCurrentTime(seekTime);
    };

    const handleDownload = () => {
        if (!audioData || isLoading) return;

        try {
            const audioBlob = new Blob([base64ToBytes(audioData)], { type: `audio/${audioFormat}` });
            const downloadUrl = URL.createObjectURL(audioBlob);

            // Create download link and trigger download
            const downloadLink = document.createElement("a");
            downloadLink.href = downloadUrl;
            downloadLink.download = `ai-audio-${voice}-${Date.now()}.${audioFormat}`;
            document.body.appendChild(downloadLink);
            downloadLink.click();
            document.body.removeChild(downloadLink);

            // Clean up
            setTimeout(() => URL.revokeObjectURL(downloadUrl), 100);

            console.log("🎵 Audio file downloaded:", downloadLink.download);
        } catch (err) {
            const errorMsg = `Download failed: ${err instanceof Error ? err.message : "Unknown error"}`;
            setError(errorMsg);
            onError?.(errorMsg);
        }
    };

    const formatTime = (time: number): string => {
        const minutes = Math.floor(time / 60);
        const seconds = Math.floor(time % 60);
        return `${minutes}:${seconds.toString().padStart(2, "0")}`;
    };

    return (
        <div className="rounded-2xl border border-border bg-card/60 p-4 backdrop-blur-sm">
            {/* Hidden HTML5 Audio Element */}
            <audio
                ref={audioRef}
                onLoadedMetadata={() => {
                    if (audioRef.current) {
                        setDuration(audioRef.current.duration);
                        setIsReady(true);
                        setError(null);
                    }
                }}
                onEnded={() => {
                    setIsPlaying(false);
                    setCurrentTime(0);
                    if (progressInterval.current) {
                        clearInterval(progressInterval.current);
                        progressInterval.current = null;
                    }
                    onPlayEnd?.();
                }}
                onError={() => {
                    const errorMsg = "Audio playback error occurred";
                    setError(errorMsg);
                    setIsPlaying(false);
                    setIsReady(false);
                    if (progressInterval.current) {
                        clearInterval(progressInterval.current);
                        progressInterval.current = null;
                    }
                    onError?.(errorMsg);
                }}
            />

            {/* Audio Player Header */}
            <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <Volume2 className="h-5 w-5 text-[var(--semantic-info)]" />
                    <div>
                        <h3 className="text-sm font-semibold text-foreground">{t("audio.responseTitle")}</h3>
                        <p className="text-xs capitalize text-muted-foreground">{t("audio.voiceLabel", { voice })}</p>
                    </div>
                </div>

                {/* Loading Indicator */}
                {isLoading && (
                    <div className="flex items-center gap-2 text-[var(--semantic-info)]">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span className="text-xs">{t("audio.generating")}</span>
                    </div>
                )}
            </div>

            {/* Error Display */}
            {error && (
                <div className="mb-3 rounded-lg border border-destructive/30 bg-destructive/15 p-2">
                    <p className="text-xs text-destructive">{error}</p>
                </div>
            )}

            {/* Progress Bar */}
            {isReady && duration > 0 && (
                <div className="mb-4">
                    <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">{formatTime(currentTime)}</span>
                        <span className="text-xs text-muted-foreground">{formatTime(duration)}</span>
                    </div>
                    <Slider.Root
                        className="relative flex w-full touch-none select-none items-center"
                        value={[currentTime]}
                        min={0}
                        max={duration}
                        step={0.1}
                        onValueChange={([value]) => handleSeek(value ?? 0)}
                        disabled={!isReady || isLoading}
                        aria-label={t("audio.seek")}
                    >
                        <Slider.Track className="relative h-2 w-full grow overflow-hidden rounded-full bg-muted/50">
                            <Slider.Range className="absolute h-full bg-[var(--brand-primary)]" />
                        </Slider.Track>
                        <Slider.Thumb className="block h-4 w-4 rounded-full border border-border bg-card shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:pointer-events-none" />
                    </Slider.Root>
                </div>
            )}

            {/* Control Buttons */}
            <div className="mb-3 flex items-center justify-center gap-2">
                <Button
                    onClick={isPlaying ? handlePause : handlePlay}
                    disabled={!isReady || isLoading}
                    size="sm"
                    className="bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"
                    aria-label={isPlaying ? t("audio.pause") : t("audio.play")}
                >
                    {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </Button>

                <Button
                    onClick={handleStop}
                    disabled={!isReady || isLoading}
                    size="sm"
                    variant="outline"
                    className="border-border text-foreground hover:bg-muted/40"
                    aria-label={t("audio.stop")}
                >
                    <Square className="h-4 w-4" />
                </Button>

                <Button
                    onClick={handleDownload}
                    disabled={!audioData || isLoading}
                    size="sm"
                    variant="outline"
                    className="border-[var(--semantic-success)]/50 text-[var(--semantic-success)] hover:bg-[var(--semantic-success-bg)]"
                    title={t("audio.download")}
                    aria-label={t("audio.download")}
                >
                    <Download className="h-4 w-4" />
                </Button>
            </div>

            {/* Volume Control */}
            {isReady && (
                <div className="flex items-center gap-2">
                    <Volume2 className="h-3 w-3 text-muted-foreground" />
                    <Slider.Root
                        className="relative flex w-full flex-1 touch-none select-none items-center"
                        value={[volume]}
                        min={0}
                        max={1}
                        step={0.1}
                        onValueChange={([value]) => handleVolumeChange(value ?? 1)}
                        aria-label={t("audio.volume")}
                    >
                        <Slider.Track className="relative h-1 w-full grow overflow-hidden rounded-full bg-muted/50">
                            <Slider.Range className="absolute h-full bg-[var(--brand-primary)]" />
                        </Slider.Track>
                        <Slider.Thumb className="block h-3 w-3 rounded-full border border-border bg-card shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
                    </Slider.Root>
                    <span className="w-8 text-xs text-muted-foreground">{Math.round(volume * 100)}%</span>
                </div>
            )}

            {/* Transcript */}
            {transcript && (
                <div className="mt-3 border-t border-border pt-3">
                    <p className="text-xs italic text-muted-foreground">"{transcript}"</p>
                </div>
            )}

            {/* Audio Status */}
            <div className="mt-2 text-center">
                <p className="text-xs text-muted-foreground">
                    {isLoading
                        ? t("audio.statusGenerating")
                        : !audioData
                          ? t("audio.statusNoAudio")
                          : !isReady
                            ? t("audio.statusLoading")
                            : isPlaying
                              ? t("audio.statusPlaying")
                              : t("audio.statusReady")}
                </p>
            </div>
        </div>
    );
}
