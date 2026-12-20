import { useState } from "react";
import { AvatarCropMode } from "@/components/ui/avatar-view";

export function useAvatarState() {
    const [avatarEnabled, setAvatarEnabled] = useState(false);
    const [avatarVoice, setAvatarVoice] = useState(
        (import.meta as any).env?.VITE_AVATAR_VOICE || "fr-FR-Vivienne:DragonHDLatestNeural"
    );
    const [avatarCharacter, setAvatarCharacter] = useState(
        (import.meta as any).env?.VITE_AVATAR_CHARACTER || "lisa"
    );
    const [avatarStyle, setAvatarStyle] = useState(
        (import.meta as any).env?.VITE_AVATAR_STYLE || "casual-sitting"
    );
    const [avatarCrop, setAvatarCrop] = useState<AvatarCropMode>("visage");
    const [avatarType, setAvatarType] = useState<"video" | "photo" | "custom">("video");
    const [customAvatarId, setCustomAvatarId] = useState("");

    return {
        avatarEnabled,
        setAvatarEnabled,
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
    };
}
