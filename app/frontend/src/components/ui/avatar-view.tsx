import React from "react";
import { LoaderCircle } from "lucide-react";
import { useTranslation } from "react-i18next";

export type AvatarCropMode = "visage" | "entier";

export type AvatarViewProps = {
    videoRef: React.RefObject<HTMLVideoElement | null>;
    isConnecting?: boolean;
    isConnected?: boolean;
    error?: string | null;
    cropMode?: AvatarCropMode;
    onCropModeChange?: (mode: AvatarCropMode) => void;
    avatarCharacter?: string;
    avatarStyle?: string;
    avatarType?: "video" | "photo" | "custom";
};

// Character preview — always shows a styled initial-based avatar
// (Azure doesn't host public preview image URLs for avatar characters)
function getCharacterColor(name: string): string {
    const colors = [
        "var(--brand-primary)",
        "var(--brand-accent)",
        "var(--semantic-info)",
        "#8B5CF6",
        "#EC4899",
        "#14B8A6",
        "var(--semantic-warning)",
        "var(--semantic-danger)"
    ];
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
    return colors[Math.abs(hash) % colors.length];
}

export function AvatarView({
    videoRef,
    isConnecting,
    isConnected,
    error,
    cropMode = "entier",
    onCropModeChange,
    avatarCharacter = "lisa",
    avatarStyle = "casual-sitting",
    avatarType = "video"
}: AvatarViewProps) {
    const { t } = useTranslation();
    const charColor = getCharacterColor(avatarCharacter);
    const portrait = avatarType !== "video" || cropMode === "visage";
    return (
        <div className={`mx-auto w-full min-w-0 ${portrait ? "max-w-[clamp(10rem,25svh,14rem)] sm:max-w-[clamp(12rem,32svh,18rem)]" : "max-w-md"}`}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-sm text-muted-foreground">
                <span className="font-medium capitalize text-foreground">{avatarType === "custom" ? t("avatar.title") : avatarCharacter}</span>
                <div className="flex flex-wrap items-center gap-2" role="status">
                    {onCropModeChange && (
                        <div className="flex rounded-full bg-muted p-0.5">
                            <button
                                onClick={() => onCropModeChange("visage")}
                                className={`rounded-full px-3 py-1 text-xs font-medium transition-all duration-200 ${
                                    cropMode === "visage" ? "bg-[var(--brand-primary)] text-white shadow" : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                {t("avatar.face")}
                            </button>
                            <button
                                onClick={() => onCropModeChange("entier")}
                                className={`rounded-full px-3 py-1 text-xs font-medium transition-all duration-200 ${
                                    cropMode === "entier" ? "bg-[var(--brand-primary)] text-white shadow" : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                {t("avatar.person")}
                            </button>
                        </div>
                    )}
                    {isConnecting && <span className="text-[var(--semantic-info)]">{t("avatar.connecting")}</span>}
                    {!isConnecting && isConnected && <span className="text-[var(--semantic-success)]">{t("avatar.connected")}</span>}
                    {!isConnecting && !isConnected && <span className="text-muted-foreground">{t("avatar.disconnected")}</span>}
                </div>
            </div>
            <div className={`relative w-full overflow-hidden rounded-2xl bg-muted ${portrait ? "aspect-square" : "aspect-video"}`}>
                {/* Live video stream — shown when connected */}
                <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    aria-label={t("avatar.title")}
                    className={`absolute inset-0 h-full w-full object-contain ${isConnected ? "" : "hidden"}`}
                />
                {/* Preview thumbnail — shown before connection */}
                {isConnecting ? (
                    <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-muted px-3 text-balance text-sm text-foreground">
                        <LoaderCircle aria-hidden="true" className="h-6 w-6 shrink-0 text-[var(--brand-primary)] motion-safe:animate-spin" />
                        {t("avatar.starting")}
                    </div>
                ) : !isConnected && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-2">
                        <div
                            className="flex aspect-square h-1/2 max-h-20 items-center justify-center rounded-full text-3xl font-bold text-white"
                            style={{ backgroundColor: charColor }}
                        >
                            {avatarCharacter.charAt(0).toUpperCase()}
                        </div>
                        <span className="text-xs text-muted-foreground">
                            {avatarType === "custom"
                                ? "Custom Photo Avatar"
                                : avatarType === "photo"
                                  ? "Photo Avatar (VASA-1)"
                                  : avatarStyle.replace(/-/g, " ")}
                        </span>
                    </div>
                )}
            </div>
            {!isConnecting && error && (
                <div role="alert" title={error} className="mt-2 max-w-full break-words text-xs text-[var(--semantic-danger)]">
                    {t("avatar.unavailable")}
                </div>
            )}
        </div>
    );
}
