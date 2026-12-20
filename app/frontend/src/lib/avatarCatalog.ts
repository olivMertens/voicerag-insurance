// Avatars + premium Azure Speech voices catalog + French name detection helpers.
// Extracted from App.tsx (Phase C — split monolith).

export type PremiumVoiceFamily = "dragon-hd" | "mai-voice-2";
export type PremiumVoiceOption = {
    value: string;
    name: string;
    gender: string;
    family: "Dragon HD" | "MAI-Voice-2" | "MAI-Voice-1";
    avatarSupported?: boolean;
};

export type PremiumVoiceGroup = {
    label: string;
    voices: PremiumVoiceOption[];
};

export const FRENCH_NAMES: readonly string[] = [
    "pierre", "jean", "marie", "paul", "michel", "anne", "françois", "christian",
    "philippe", "jacques", "alain", "bernard", "claude", "daniel", "didier", "eric",
    "fabrice", "gérard", "henri", "jerome", "jérôme", "julien", "laurent", "marc",
    "olivier", "patrick", "robert", "stéphane", "thierry", "vincent", "yves",
    "sophie", "nathalie", "isabelle", "catherine", "françoise", "monique", "sylvie",
    "patricia", "martine", "nicole", "véronique", "chantal", "dominique", "brigitte",
    "christine", "corinne", "céline", "sandrine", "valérie", "karine", "laure",
    "caroline", "aurélie", "ludovic", "frédéric"
];

const INTRO_PATTERNS: RegExp[] = [
    /je suis ([a-z]+)/g,
    /je m['']appelle ([a-z]+)/g,
    /mon nom est ([a-z]+)/g,
    /c['']est ([a-z]+)/g,
    /moi c['']est ([a-z]+)/g,
    /je me présente[,]? ([a-z]+)/g
];

export function detectNameMentions(text: string): { hasNameMention: boolean; detectedNames: string[] } {
    const lowerText = text.toLowerCase();
    const detectedNames: string[] = [];
    for (const pattern of INTRO_PATTERNS) {
        for (const match of Array.from(lowerText.matchAll(pattern))) {
            const name = match[1];
            if (FRENCH_NAMES.includes(name)) detectedNames.push(name);
        }
    }
    for (const word of lowerText.split(/\s+/)) {
        const cleaned = word.replace(/[.,!?;:]/g, "");
        if (FRENCH_NAMES.includes(cleaned)) detectedNames.push(cleaned);
    }
    return { hasNameMention: detectedNames.length > 0, detectedNames: [...new Set(detectedNames)] };
}

export const VIDEO_AVATARS: Record<string, string[]> = {
    lisa: ["casual-sitting", "graceful-sitting", "graceful-standing", "technical-sitting", "technical-standing"],
    harry: ["business", "casual", "youthful"],
    jeff: ["business", "formal"],
    lori: ["casual", "graceful", "formal"],
    max: ["business", "casual", "formal"],
    meg: ["formal", "casual", "business"]
};

export const AVATAR_GENDER: Record<string, "m" | "f"> = {
    lisa: "f", harry: "m", jeff: "m", lori: "f", max: "m", meg: "f",
    Adrian: "m", Amara: "f", Amira: "f", Anika: "f", Bianca: "f", Camila: "f",
    Carlos: "m", Clara: "f", Darius: "m", Diego: "m", Elise: "f", Farhan: "m",
    Faris: "m", Gabrielle: "f", Hyejin: "f", Imran: "m", Isabella: "f", Layla: "f",
    Liwei: "m", Ling: "f", Marcus: "m", Matteo: "m", Rahul: "m", Rana: "f",
    Ren: "m", Riya: "f", Sakura: "f", Simone: "f", Zayd: "m", Zoe: "f"
};

export const PREMIUM_SPEECH_VOICES: Record<string, PremiumVoiceGroup> = {
    "fr-FR": {
        label: "Français",
        voices: [
            { value: "fr-FR-Vivienne:DragonHDLatestNeural", name: "Vivienne", gender: "F", family: "Dragon HD", avatarSupported: true },
            { value: "fr-FR-Remy:DragonHDLatestNeural", name: "Remy", gender: "M", family: "Dragon HD", avatarSupported: true },
            { value: "fr-FR-Soleil:MAI-Voice-2", name: "Soleil", gender: "F", family: "MAI-Voice-2" },
            { value: "fr-FR-Marc:MAI-Voice-2", name: "Marc", gender: "M", family: "MAI-Voice-2" }
        ]
    },
    "en-US": {
        label: "English (US)",
        voices: [
            { value: "en-US-Ava:DragonHDLatestNeural", name: "Ava", gender: "F", family: "Dragon HD", avatarSupported: true },
            { value: "en-US-Andrew:DragonHDLatestNeural", name: "Andrew", gender: "M", family: "Dragon HD", avatarSupported: true },
            { value: "en-US-Harper:MAI-Voice-2", name: "Harper", gender: "F", family: "MAI-Voice-2" },
            { value: "en-US-Olivia:MAI-Voice-2", name: "Olivia", gender: "F", family: "MAI-Voice-2" },
            { value: "en-US-Ethan:MAI-Voice-2", name: "Ethan", gender: "M", family: "MAI-Voice-2" },
            { value: "en-US-Grant:MAI-Voice-2", name: "Grant", gender: "M", family: "MAI-Voice-2" },
            { value: "en-US-Iris:MAI-Voice-2", name: "Iris", gender: "F", family: "MAI-Voice-2" },
            { value: "en-US-Jasper:MAI-Voice-2", name: "Jasper", gender: "M", family: "MAI-Voice-2" },
            { value: "en-US-Iris:MAI-Voice-1", name: "Iris", gender: "F", family: "MAI-Voice-1" },
            { value: "en-US-June:MAI-Voice-1", name: "June", gender: "F", family: "MAI-Voice-1" },
            { value: "en-US-Joy:MAI-Voice-1", name: "Joy", gender: "F", family: "MAI-Voice-1" },
            { value: "en-US-Grant:MAI-Voice-1", name: "Grant", gender: "M", family: "MAI-Voice-1" },
            { value: "en-US-Jasper:MAI-Voice-1", name: "Jasper", gender: "M", family: "MAI-Voice-1" },
            { value: "en-US-Reed:MAI-Voice-1", name: "Reed", gender: "M", family: "MAI-Voice-1" }
        ]
    },
    "en-GB": {
        label: "English (UK)",
        voices: [
            { value: "en-GB-Ada:DragonHDLatestNeural", name: "Ada", gender: "F", family: "Dragon HD" },
            { value: "en-GB-Ollie:DragonHDLatestNeural", name: "Ollie", gender: "M", family: "Dragon HD" }
        ]
    },
    "en-AU": {
        label: "English (Australia)",
        voices: [
            { value: "en-AU-Lisa:MAI-Voice-2", name: "Lisa", gender: "F", family: "MAI-Voice-2" }
        ]
    },
    "es-ES": {
        label: "Español",
        voices: [
            { value: "es-ES-Abril:DragonHDLatestNeural", name: "Abril", gender: "F", family: "Dragon HD" },
            { value: "es-ES-Alvaro:DragonHDLatestNeural", name: "Alvaro", gender: "M", family: "Dragon HD" },
            { value: "es-ES-Marta:MAI-Voice-2", name: "Marta", gender: "F", family: "MAI-Voice-2" }
        ]
    },
    "es-MX": {
        label: "Español (México)",
        voices: [
            { value: "es-MX-Valeria:MAI-Voice-2", name: "Valeria", gender: "F", family: "MAI-Voice-2" },
            { value: "es-MX-Alejo:MAI-Voice-2", name: "Alejo", gender: "M", family: "MAI-Voice-2" }
        ]
    },
    "de-DE": {
        label: "Deutsch",
        voices: [
            { value: "de-DE-Seraphina:DragonHDLatestNeural", name: "Seraphina", gender: "F", family: "Dragon HD" },
            { value: "de-DE-Florian:DragonHDLatestNeural", name: "Florian", gender: "M", family: "Dragon HD" },
            { value: "de-DE-Klaus:MAI-Voice-2", name: "Klaus", gender: "M", family: "MAI-Voice-2" },
            { value: "de-DE-Mia:MAI-Voice-2", name: "Mia", gender: "F", family: "MAI-Voice-2" }
        ]
    },
    "it-IT": {
        label: "Italiano",
        voices: [
            { value: "it-IT-Luca:MAI-Voice-2", name: "Luca", gender: "M", family: "MAI-Voice-2" },
            { value: "it-IT-Rosa:MAI-Voice-2", name: "Rosa", gender: "F", family: "MAI-Voice-2" }
        ]
    },
    "pt-BR": {
        label: "Português (Brasil)",
        voices: [
            { value: "pt-BR-Luana:MAI-Voice-2", name: "Luana", gender: "F", family: "MAI-Voice-2" },
            { value: "pt-BR-Caio:MAI-Voice-2", name: "Caio", gender: "M", family: "MAI-Voice-2" },
            { value: "pt-BR-Pedro:MAI-Voice-2", name: "Pedro", gender: "M", family: "MAI-Voice-2" },
            { value: "pt-BR-Rafael:MAI-Voice-2", name: "Rafael", gender: "M", family: "MAI-Voice-2" }
        ]
    },
    "pt-PT": {
        label: "Português (Portugal)",
        voices: [
            { value: "pt-PT-Rui:MAI-Voice-2", name: "Rui", gender: "M", family: "MAI-Voice-2" }
        ]
    },
    "ja-JP": {
        label: "日本語",
        voices: [
            { value: "ja-JP-Nanami:DragonHDLatestNeural", name: "Nanami", gender: "F", family: "Dragon HD" },
            { value: "ja-JP-Keita:DragonHDLatestNeural", name: "Keita", gender: "M", family: "Dragon HD" }
        ]
    },
    "zh-CN": {
        label: "中文（普通话）",
        voices: [
            { value: "zh-CN-Mei:MAI-Voice-2", name: "Mei", gender: "F", family: "MAI-Voice-2" },
            { value: "zh-CN-Lan:MAI-Voice-2", name: "Lan", gender: "F", family: "MAI-Voice-2" },
            { value: "zh-CN-Bo:MAI-Voice-2", name: "Bo", gender: "M", family: "MAI-Voice-2" }
        ]
    },
    "hi-IN": {
        label: "हिन्दी",
        voices: [
            { value: "hi-IN-Arjun:MAI-Voice-2", name: "Arjun", gender: "M", family: "MAI-Voice-2" },
            { value: "hi-IN-Dhruv:MAI-Voice-2", name: "Dhruv", gender: "M", family: "MAI-Voice-2" },
            { value: "hi-IN-Kavya:MAI-Voice-2", name: "Kavya", gender: "F", family: "MAI-Voice-2" },
            { value: "hi-IN-Priya:MAI-Voice-2", name: "Priya", gender: "F", family: "MAI-Voice-2" }
        ]
    },
    "hu-HU": {
        label: "Magyar",
        voices: [
            { value: "hu-HU-Bence:MAI-Voice-2", name: "Bence", gender: "M", family: "MAI-Voice-2" },
            { value: "hu-HU-Levente:MAI-Voice-2", name: "Levente", gender: "M", family: "MAI-Voice-2" },
            { value: "hu-HU-Lilla:MAI-Voice-2", name: "Lilla", gender: "F", family: "MAI-Voice-2" },
            { value: "hu-HU-Réka:MAI-Voice-2", name: "Réka", gender: "F", family: "MAI-Voice-2" }
        ]
    },
    "ko-KR": {
        label: "한국어",
        voices: [
            { value: "ko-KR-Hana:MAI-Voice-2", name: "Hana", gender: "F", family: "MAI-Voice-2" },
            { value: "ko-KR-Junho:MAI-Voice-2", name: "Junho", gender: "M", family: "MAI-Voice-2" }
        ]
    },
    "nl-NL": {
        label: "Nederlands",
        voices: [
            { value: "nl-NL-Fleur:MAI-Voice-2", name: "Fleur", gender: "F", family: "MAI-Voice-2" },
            { value: "nl-NL-Sander:MAI-Voice-2", name: "Sander", gender: "M", family: "MAI-Voice-2" }
        ]
    },
    "ro-RO": {
        label: "Română",
        voices: [
            { value: "ro-RO-Andrei:MAI-Voice-2", name: "Andrei", gender: "M", family: "MAI-Voice-2" },
            { value: "ro-RO-Elena:MAI-Voice-2", name: "Elena", gender: "F", family: "MAI-Voice-2" },
            { value: "ro-RO-Ioana:MAI-Voice-2", name: "Ioana", gender: "F", family: "MAI-Voice-2" },
            { value: "ro-RO-Radu:MAI-Voice-2", name: "Radu", gender: "M", family: "MAI-Voice-2" }
        ]
    },
    "ru-RU": {
        label: "Русский",
        voices: [
            { value: "ru-RU-Lev:MAI-Voice-2", name: "Lev", gender: "M", family: "MAI-Voice-2" },
            { value: "ru-RU-Masha:MAI-Voice-2", name: "Masha", gender: "F", family: "MAI-Voice-2" }
        ]
    },
    "th-TH": {
        label: "ไทย",
        voices: [
            { value: "th-TH-Krit:MAI-Voice-2", name: "Krit", gender: "M", family: "MAI-Voice-2" },
            { value: "th-TH-Nattapong:MAI-Voice-2", name: "Nattapong", gender: "M", family: "MAI-Voice-2" }
        ]
    },
    "tr-TR": {
        label: "Türkçe",
        voices: [
            { value: "tr-TR-Aydin:MAI-Voice-2", name: "Aydin", gender: "M", family: "MAI-Voice-2" },
            { value: "tr-TR-Elif:MAI-Voice-2", name: "Elif", gender: "F", family: "MAI-Voice-2" }
        ]
    }
};

export const DRAGON_HD_VOICES = PREMIUM_SPEECH_VOICES;

export const I18N_TO_HD_LOCALE: Record<string, string> = {
    fr: "fr-FR", en: "en-US", es: "es-ES", de: "de-DE", it: "it-IT", pt: "pt-BR", ja: "ja-JP", zh: "zh-CN"
};

export const getHdLocale = (lang: string) => I18N_TO_HD_LOCALE[lang] || "fr-FR";

export const voiceBelongsToFamily = (voice: PremiumVoiceOption, family: PremiumVoiceFamily) => {
    if (family === "mai-voice-2") return voice.family === "MAI-Voice-2";
    return voice.family === "Dragon HD";
};

export const isAvatarSupportedVoice = (voice: PremiumVoiceOption) => voice.avatarSupported === true;

export const getPremiumVoiceGroups = (family: PremiumVoiceFamily): Record<string, PremiumVoiceGroup> =>
    Object.fromEntries(
        Object.entries(PREMIUM_SPEECH_VOICES)
            .map(([locale, group]) => [locale, { ...group, voices: group.voices.filter(voice => voiceBelongsToFamily(voice, family)) }] as const)
            .filter(([, group]) => group.voices.length > 0)
    );

export const getAvatarVoiceGroups = (): Record<string, PremiumVoiceGroup> =>
    Object.fromEntries(
        Object.entries(PREMIUM_SPEECH_VOICES)
            .map(([locale, group]) => [locale, { ...group, voices: group.voices.filter(isAvatarSupportedVoice) }] as const)
            .filter(([, group]) => group.voices.length > 0)
    );

export const getDefaultPremiumVoice = (locale: string, family: PremiumVoiceFamily) => {
    const groups = getPremiumVoiceGroups(family);
    return groups[locale]?.voices[0]?.value || groups["fr-FR"]?.voices[0]?.value || Object.values(groups)[0]?.voices[0]?.value;
};

export const getDefaultAvatarVoice = (locale: string) => {
    const groups = getAvatarVoiceGroups();
    return groups[locale]?.voices[0]?.value || groups["fr-FR"]?.voices[0]?.value || Object.values(groups)[0]?.voices[0]?.value;
};

export const VOICE_FOR_GENDER_BY_LOCALE = (locale: string, gender: "m" | "f", family: PremiumVoiceFamily = "dragon-hd") => {
    const group = getPremiumVoiceGroups(family)[locale] || getPremiumVoiceGroups(family)["fr-FR"];
    const target = gender === "m" ? "M" : "F";
    return group.voices.find(v => v.gender === target)?.value || group.voices[0].value;
};

export const voiceForCharacter = (name: string, locale = "fr-FR") =>
    VOICE_FOR_GENDER_BY_LOCALE(locale, AVATAR_GENDER[name] ?? "f");

export const PHOTO_AVATARS = [
    "Adrian", "Amara", "Amira", "Anika", "Bianca", "Camila", "Carlos", "Clara",
    "Darius", "Diego", "Elise", "Farhan", "Faris", "Gabrielle", "Hyejin", "Imran",
    "Isabella", "Layla", "Liwei", "Ling", "Marcus", "Matteo", "Rahul", "Rana",
    "Ren", "Riya", "Sakura", "Simone", "Zayd", "Zoe"
];
