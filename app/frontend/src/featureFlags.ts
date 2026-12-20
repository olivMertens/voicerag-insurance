type EnvValue = string | boolean | undefined;

function parseBool(value: EnvValue, defaultValue: boolean): boolean {
    if (value === undefined) return defaultValue;
    if (typeof value === "boolean") return value;

    const normalized = String(value).trim().toLowerCase();
    if (["1", "true", "yes", "y", "on"].includes(normalized)) return true;
    if (["0", "false", "no", "n", "off"].includes(normalized)) return false;

    return defaultValue;
}

export type FeatureFlags = {
    help: boolean;
    telemetry: boolean;
    transcript: boolean;
    themes: boolean;
    voiceSelector: boolean;
    callHistory: boolean;
    contentSafety: boolean;
    grounding: boolean;
    textMode: boolean;
    voiceMode: boolean;
    avatar: boolean;
};

export const featureFlags: FeatureFlags = {
    help: parseBool(import.meta.env.VITE_FEATURE_HELP, true),
    telemetry: parseBool(import.meta.env.VITE_FEATURE_TELEMETRY, true),
    transcript: parseBool(import.meta.env.VITE_FEATURE_TRANSCRIPT, true),
    themes: parseBool(import.meta.env.VITE_FEATURE_THEMES, true),
    voiceSelector: parseBool(import.meta.env.VITE_FEATURE_VOICE_SELECTOR, true),
    callHistory: parseBool(import.meta.env.VITE_FEATURE_CALL_HISTORY, true),
    contentSafety: parseBool(import.meta.env.VITE_FEATURE_CONTENT_SAFETY, true),
    grounding: parseBool(import.meta.env.VITE_FEATURE_GROUNDING, true),
    textMode: parseBool(import.meta.env.VITE_FEATURE_TEXT_MODE, true),
    voiceMode: parseBool(import.meta.env.VITE_FEATURE_VOICE_MODE, true),
    avatar: parseBool(import.meta.env.VITE_FEATURE_AVATAR, true)
};
