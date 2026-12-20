import { useState, useEffect, useRef, useCallback, type ReactNode } from "react";
import {
    Activity,
    AudioLines,
    BarChart3,
    Bot,
    Bug,
    ChevronDown,
    CircleHelp,
    ExternalLink,
    FileText,
    Headphones,
    Mic,
    Monitor,
    Paintbrush,
    Search,
    Settings,
    SlidersHorizontal,
    Sparkles,
    Target,
    Timer,
    Video,
    X,
    type LucideIcon
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { useTheme, type Theme } from "@/contexts/ThemeContext";
import { useOverlay } from "@/hooks/useOverlay";
import { supportedLngs } from "@/i18n/config";

export type FeatureToggles = {
    hdVoice: boolean;
    avatar: boolean;
    customAvatar: boolean;
    transcript: boolean;
    help: boolean;
    debugPanel: boolean;
    latencyToast: boolean;
    proactiveSelling: boolean;
};

const STORAGE_KEY = "voicerag-feature-toggles";

const defaults: FeatureToggles = {
    hdVoice: true,
    avatar: true,
    customAvatar: false,
    transcript: true,
    help: true,
    debugPanel: false,
    latencyToast: true,
    proactiveSelling: false
};

function load(): FeatureToggles {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? { ...defaults, ...JSON.parse(raw) } : defaults;
    } catch {
        return defaults;
    }
}

function save(t: FeatureToggles) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(t));
}

export function useFeatureToggles() {
    const [toggles, setToggles] = useState<FeatureToggles>(load);

    const update = (key: keyof FeatureToggles, value: boolean) => {
        setToggles(prev => {
            const next = { ...prev, [key]: value };
            save(next);
            return next;
        });
    };

    return { toggles, update };
}

export type VoiceEngine = "live" | "realtime";

interface SettingsPanelProps {
    toggles: FeatureToggles;
    onUpdate: (key: keyof FeatureToggles, value: boolean) => void;
    open: boolean;
    onClose: () => void;
    // Present only when Voice Live is configured on the backend.
    voiceEngine?: { value: VoiceEngine; disabled: boolean; onChange: (engine: VoiceEngine) => void };
    onOpenTelemetry?: () => void;
}

type ToggleGroup = "demo" | "observability" | "expert";
type SettingsTab = "demo" | "display" | "observability" | "advanced";

const SETTINGS_TABS: { id: SettingsTab; labelKey: string; icon: LucideIcon }[] = [
    { id: "demo", labelKey: "settings.tabs.demo", icon: Sparkles },
    { id: "display", labelKey: "settings.tabs.display", icon: Monitor },
    { id: "observability", labelKey: "settings.tabs.observability", icon: Activity },
    { id: "advanced", labelKey: "settings.tabs.advanced", icon: SlidersHorizontal }
];

const TOGGLE_ITEMS: { key: keyof FeatureToggles; labelKey: string; descriptionKey: string; icon: LucideIcon; group: ToggleGroup }[] = [
    { key: "hdVoice", labelKey: "settings.hdVoice", descriptionKey: "settings.hdVoiceDesc", icon: Headphones, group: "demo" },
    { key: "avatar", labelKey: "settings.avatar", descriptionKey: "settings.avatarDesc", icon: Video, group: "demo" },
    { key: "transcript", labelKey: "settings.transcript", descriptionKey: "settings.transcriptDesc", icon: FileText, group: "demo" },
    { key: "help", labelKey: "settings.help", descriptionKey: "settings.helpDesc", icon: CircleHelp, group: "demo" },
    { key: "proactiveSelling", labelKey: "settings.proactiveSelling", descriptionKey: "settings.proactiveSellingDesc", icon: Target, group: "demo" },
    { key: "latencyToast", labelKey: "settings.latencyToast", descriptionKey: "settings.latencyToastDesc", icon: Timer, group: "observability" },
    { key: "debugPanel", labelKey: "settings.debugPanel", descriptionKey: "settings.debugPanelDesc", icon: Bug, group: "observability" },
    { key: "customAvatar", labelKey: "settings.customAvatar", descriptionKey: "settings.customAvatarDesc", icon: Paintbrush, group: "expert" }
];

const FIELD_CLASS =
    "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] disabled:cursor-not-allowed disabled:opacity-50";

const THEMES: { key: Theme; labelKey: string }[] = [
    { key: "glass", labelKey: "theme.contoso" },
    { key: "white", labelKey: "theme.white" },
    { key: "black", labelKey: "theme.black" }
];

const TRANSCRIPTION_LANG_OPTIONS = [
    { value: "fr", labelKey: "settings.langFrench" },
    { value: "en", labelKey: "settings.langEnglish" },
    { value: "de", labelKey: "settings.langGerman" },
    { value: "es", labelKey: "settings.langSpanish" },
    { value: "ja", labelKey: "settings.langJapanese" },
    { value: "auto", labelKey: "settings.langAuto" }
] as const;

export function SettingsPanel({ toggles, onUpdate, open, onClose, voiceEngine, onOpenTelemetry }: SettingsPanelProps) {
    const { t, i18n } = useTranslation();
    const { theme, setTheme } = useTheme();
    const uiLanguage = i18n.language?.substring(0, 2) ?? "fr";
    const previousUiLanguage = useRef(uiLanguage);
    const [regions, setRegions] = useState<{ id: string; active: boolean; last_latency_ms: number | null }[]>([]);
    const [activeRegion, setActiveRegion] = useState("");
    const [activeTab, setActiveTab] = useState<SettingsTab>("demo");
    const [settingsError, setSettingsError] = useState("");
    const dialogRef = useRef<HTMLDialogElement>(null);
    useOverlay(open, "modal", onClose);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (open && !dialog.open) {
            setActiveTab("demo");
            dialog.showModal();
        } else if (!open && dialog.open) {
            dialog.close();
        }
    }, [open]);

    useEffect(() => {
        if (!open) return;
        fetch("/api/realtime-regions")
            .then(r => {
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                return r.json();
            })
            .then(data => {
                setRegions(data.regions || []);
                setActiveRegion(data.active || "");
            })
            .catch(error => {
                console.error("Could not load Realtime regions:", error);
                setSettingsError(t("settings.requestFailed", { defaultValue: "Could not update settings. Please try again." }));
            });
    }, [open, t]);

    // Transcription follows the interface language when the user switches it (Realtime only:
    // Voice Live uses the transcription model's automatic language detection).
    useEffect(() => {
        if (previousUiLanguage.current === uiLanguage) return;
        previousUiLanguage.current = uiLanguage;
        if (voiceEngine?.value === "live") return;
        if (!TRANSCRIPTION_LANG_OPTIONS.some(option => option.value === uiLanguage)) return;
        fetch("/api/runtime-config", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ transcription_lang: uiLanguage })
        })
            .then(response => {
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
            })
            .catch(error => {
                console.error("Could not update transcription language:", error);
                setSettingsError(t("settings.requestFailed", { defaultValue: "Could not update settings. Please try again." }));
            });
    }, [uiLanguage, voiceEngine?.value, t]);

    const switchRegion = (region: string) => {
        fetch("/api/realtime-region", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ region })
        })
            .then(response => {
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                setActiveRegion(region);
                localStorage.setItem("voicerag-rt-region", region);
                setSettingsError("");
            })
            .catch(error => {
                console.error("Could not switch Realtime region:", error);
                setSettingsError(t("settings.requestFailed", { defaultValue: "Could not update settings. Please try again." }));
            });
    };

    const REGION_LABELS: Record<string, string> = {
        francecentral: "France Central \uD83C\uDDEB\uD83C\uDDF7",
        eastus2: "East US 2 \uD83C\uDDFA\uD83C\uDDF8",
        swedencentral: "Sweden Central \uD83C\uDDF8\uD83C\uDDEA"
    };

    const toggleRows = (group: ToggleGroup) =>
        TOGGLE_ITEMS.filter(item => item.group === group).map(({ key, labelKey, descriptionKey, icon }) => (
            <ToggleRow
                key={key}
                icon={icon}
                label={t(labelKey)}
                description={t(descriptionKey)}
                checked={toggles[key]}
                onToggle={() => onUpdate(key, !toggles[key])}
            />
        ));
    const selectClass = `min-h-11 ${FIELD_CLASS}`;

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby="settings-title"
            onCancel={event => {
                event.preventDefault();
                onClose();
            }}
            onClick={event => {
                if (event.target === event.currentTarget) onClose();
            }}
            className="glass-card m-auto h-[min(35rem,85dvh)] max-h-[85dvh] w-[min(42rem,94vw)] max-w-none overflow-hidden rounded-2xl border border-border p-0 text-foreground shadow-2xl backdrop:bg-black/40 backdrop:backdrop-blur-sm"
        >
            {open && (
                <div className="flex h-full flex-col">
                    <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-4 sm:px-6">
                        <div className="flex items-center gap-3">
                            <span className="bg-[var(--brand-primary)]/10 flex h-10 w-10 items-center justify-center rounded-xl text-[var(--brand-primary)]">
                                <Settings className="h-5 w-5" aria-hidden="true" />
                            </span>
                            <h2 id="settings-title" className="text-lg font-semibold text-foreground">
                                {t("settings.title")}
                            </h2>
                        </div>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={onClose}
                            className="rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground"
                            aria-label={t("common.close")}
                        >
                            <X className="h-5 w-5 text-muted-foreground" />
                        </Button>
                    </div>

                    <div
                        role="tablist"
                        aria-label={t("settings.title")}
                        className="flex shrink-0 gap-1 overflow-x-auto border-b border-border px-4 py-2 sm:px-5"
                        onKeyDown={event => {
                            const index = SETTINGS_TABS.findIndex(tab => tab.id === activeTab);
                            let next = index;
                            if (event.key === "ArrowRight") next = (index + 1) % SETTINGS_TABS.length;
                            else if (event.key === "ArrowLeft") next = (index - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
                            else if (event.key === "Home") next = 0;
                            else if (event.key === "End") next = SETTINGS_TABS.length - 1;
                            else return;
                            event.preventDefault();
                            const id = SETTINGS_TABS[next].id;
                            setActiveTab(id);
                            document.getElementById(`settings-tab-${id}`)?.focus();
                        }}
                    >
                        {SETTINGS_TABS.map(({ icon: Icon, ...tab }) => (
                            <button
                                key={tab.id}
                                id={`settings-tab-${tab.id}`}
                                type="button"
                                role="tab"
                                aria-selected={activeTab === tab.id}
                                aria-controls={`settings-panel-${tab.id}`}
                                tabIndex={activeTab === tab.id ? 0 : -1}
                                onClick={() => setActiveTab(tab.id)}
                                className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] ${activeTab === tab.id ? "bg-[var(--brand-primary)]/10 font-semibold text-[var(--brand-primary)]" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
                            >
                                <Icon className="h-4 w-4" aria-hidden="true" />
                                {t(tab.labelKey)}
                            </button>
                        ))}
                    </div>

                    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5">
                        <div id="settings-panel-demo" role="tabpanel" aria-labelledby="settings-tab-demo" hidden={activeTab !== "demo"} tabIndex={0}>
                            <SettingsSection title={t("settings.demoFeatures")} columns>
                                {toggleRows("demo")}
                            </SettingsSection>
                        </div>

                        <div
                            id="settings-panel-advanced"
                            role="tabpanel"
                            aria-labelledby="settings-tab-advanced"
                            hidden={activeTab !== "advanced"}
                            tabIndex={0}
                        >
                            {settingsError && (
                                <p role="alert" className="px-1 pb-2 text-xs text-red-600 dark:text-red-400">
                                    {settingsError}
                                </p>
                            )}
                            {(voiceEngine || regions.length > 1) && (
                                <SettingsSection title={t("settings.voiceExpert", { defaultValue: "Voice engine (advanced)" })}>
                                    {voiceEngine && (
                                        <div className="px-3 py-1">
                                            <label htmlFor="voice-engine" className="mb-1 block text-xs font-medium text-foreground">
                                                {t("voiceEngine.label")}
                                            </label>
                                            <select
                                                id="voice-engine"
                                                className={selectClass}
                                                disabled={voiceEngine.disabled}
                                                value={voiceEngine.value}
                                                onChange={event => voiceEngine.onChange(event.target.value === "live" ? "live" : "realtime")}
                                            >
                                                <option value="live">{t("voiceEngine.live")}</option>
                                                <option value="realtime">{t("voiceEngine.realtime")}</option>
                                            </select>
                                            <p className="mt-1 text-[10px] text-muted-foreground">
                                                {t(voiceEngine.disabled ? "voiceEngine.lockedHint" : "voiceEngine.hint")}
                                            </p>
                                        </div>
                                    )}
                                    {voiceEngine?.value !== "live" && regions.length > 1 && (
                                        <div className="px-3 py-1">
                                            <p className="mb-1 text-xs font-medium text-foreground">{t("settings.region")}</p>
                                            <div className="space-y-1">
                                                {regions.map(r => (
                                                    <button
                                                        key={r.id}
                                                        onClick={() => switchRegion(r.id)}
                                                        aria-pressed={r.id === activeRegion}
                                                        className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm transition-colors ${r.id === activeRegion ? "bg-[var(--brand-primary)]/10 font-medium text-[var(--brand-primary)]" : "text-foreground hover:bg-muted"}`}
                                                    >
                                                        <span>{REGION_LABELS[r.id] || r.id}</span>
                                                        <span className="text-xs text-muted-foreground">
                                                            {r.id === activeRegion && r.last_latency_ms != null ? `${r.last_latency_ms}ms` : ""}
                                                        </span>
                                                    </button>
                                                ))}
                                            </div>
                                            <p className="mt-1 text-[10px] text-muted-foreground">{t("settings.regionHint")}</p>
                                        </div>
                                    )}
                                </SettingsSection>
                            )}

                            <SettingsSection title={t("settings.expertFeatures")}>
                                {toggleRows("expert")}
                                <AdvancedSection realtime={voiceEngine?.value !== "live"} />
                            </SettingsSection>
                        </div>

                        <div id="settings-panel-display" role="tabpanel" aria-labelledby="settings-tab-display" hidden={activeTab !== "display"} tabIndex={0}>
                            <SettingsSection title={t("settings.displaySection")}>
                                <div className="grid grid-cols-2 gap-2 px-3 py-1">
                                    <label className="text-xs font-medium text-foreground">
                                        {t("settings.language")}
                                        <select
                                            className={`${selectClass} mt-1`}
                                            value={uiLanguage}
                                            onChange={event => i18n.changeLanguage(event.target.value)}
                                        >
                                            {Object.entries(supportedLngs).map(([code, { name }]) => (
                                                <option key={code} value={code}>
                                                    {name}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                    <label className="text-xs font-medium text-foreground">
                                        {t("theme.title")}
                                        <select className={`${selectClass} mt-1`} value={theme} onChange={event => setTheme(event.target.value as Theme)}>
                                            {THEMES.map(option => (
                                                <option key={option.key} value={option.key}>
                                                    {t(option.labelKey)}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                </div>
                            </SettingsSection>
                        </div>

                        <div
                            id="settings-panel-observability"
                            role="tabpanel"
                            aria-labelledby="settings-tab-observability"
                            hidden={activeTab !== "observability"}
                            tabIndex={0}
                        >
                            <SettingsSection title={t("settings.observabilitySection")}>
                                {onOpenTelemetry && (
                                    <button
                                        type="button"
                                        onClick={onOpenTelemetry}
                                        className="flex w-full items-center gap-3 rounded-xl border border-border bg-card px-3 py-3 text-left text-sm text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]"
                                    >
                                        <span className="bg-[var(--brand-primary)]/10 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--brand-primary)]">
                                            <BarChart3 className="h-4 w-4" aria-hidden="true" />
                                        </span>
                                        <span>
                                            <span className="block font-medium">{t("settings.openTelemetry")}</span>
                                            <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{t("settings.telemetryDesc")}</span>
                                        </span>
                                    </button>
                                )}
                                {toggleRows("observability")}
                            </SettingsSection>
                        </div>
                    </div>
                    <div className="flex shrink-0 justify-end border-t border-border px-5 py-3 sm:px-6">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={onClose}
                            className="rounded-xl border-border bg-card text-foreground hover:bg-muted hover:text-foreground"
                        >
                            {t("common.close")}
                        </Button>
                    </div>
                </div>
            )}
        </dialog>
    );
}

function SettingsSection({ title, children, columns = false }: { title: string; children: ReactNode; columns?: boolean }) {
    return (
        <section className="border-t border-border py-3 first-of-type:border-t-0">
            <h3 className="px-1 pb-3 text-sm font-semibold text-foreground">{title}</h3>
            <div className={columns ? "grid gap-2 sm:grid-cols-2" : "space-y-2"}>{children}</div>
        </section>
    );
}

// ───────────────────── Pro Mode (Advanced) ─────────────────────

type RuntimeConfig = {
    model: string;
    model_options: string[];
    voice_live_model: string;
    voice_live_model_options: string[];
    voice_live_api_version: string;
    voice_live_api_version_options: string[];
    transcription_lang: string;
    transcription_model: string;
    transcription_model_options: string[];
    voice_live_transcription_model: string;
    voice_live_transcription_model_options: string[];
    voice_live_phrase_list: string[];
    hd_style: string;
    hd_style_degree: number;
    use_vector_query: boolean;
    proactive_selling_prompt: string;
    proactive_selling_prompt_default: string;
};

const HD_STYLES = ["neutral", "cheerful", "empathetic", "serious", "friendly", "calm", "excited", "whispering"] as const;
const MAX_PROACTIVE_SELLING_PROMPT_LENGTH = 12000;
// Each Voice Live API version has its own reference page, which opens with its "What's new" section.
const VOICE_LIVE_API_DOCS = "https://learn.microsoft.com/azure/ai-services/speech-service/voice-live-api-reference-";

function VoiceLiveTranscriptionSettings({ cfg, onSaved }: { cfg: RuntimeConfig; onSaved: (model: string, phrases: string[]) => void }) {
    const { t } = useTranslation();
    const [model, setModel] = useState(cfg.voice_live_transcription_model);
    const [phrases, setPhrases] = useState(cfg.voice_live_phrase_list.join("\n"));
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    const save = async () => {
        setSaving(true);
        setError("");
        try {
            const response = await fetch("/api/runtime-config", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    voice_live_transcription_model: model,
                    voice_live_phrase_list: phrases.split("\n")
                })
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || response.statusText);
            onSaved(result.config.voice_live_transcription_model, result.config.voice_live_phrase_list);
            setPhrases(result.config.voice_live_phrase_list.join("\n"));
        } catch (e) {
            setError(e instanceof Error ? e.message : t("settings.voiceLiveSaveError", { defaultValue: "Could not save Voice Live settings." }));
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="space-y-2">
            <label className="block text-xs font-medium text-foreground" htmlFor="voice-live-transcription">
                {t("settings.voiceLiveTranscription", { defaultValue: "Voice Live transcription model" })}
            </label>
            <select id="voice-live-transcription" value={model} onChange={e => setModel(e.target.value)} className={FIELD_CLASS}>
                {cfg.voice_live_transcription_model_options.map(option => (
                    <option key={option} value={option}>
                        {option}
                        {option === "mai-transcribe-2.5" ? " (preview)" : ""}
                    </option>
                ))}
            </select>
            <label className="block text-xs font-medium text-foreground" htmlFor="voice-live-phrases">
                {t("settings.voiceLivePhrases", { defaultValue: "Voice Live vocabulary (one phrase per line)" })}
            </label>
            <textarea id="voice-live-phrases" value={phrases} onChange={e => setPhrases(e.target.value)} rows={4} className={FIELD_CLASS} />
            <p className="text-[10px] text-muted-foreground">
                {t("settings.voiceLiveHint", {
                    defaultValue:
                        "Shared by all users and applied to new Voice Live sessions. Up to 50 characters per phrase, no commas; 200 phrases for 2, 10,000 for 2.5 (preview), within the 1 MiB request limit. Older deployments may allow only 50. Settings reset on server restart."
                })}
            </p>
            <Button
                type="button"
                size="sm"
                disabled={saving}
                onClick={save}
                className="rounded-xl bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"
            >
                {t("settings.voiceLiveSave", { defaultValue: "Apply Voice Live settings" })}
            </Button>
            {error && (
                <p role="alert" className="text-xs text-destructive">
                    {error}
                </p>
            )}
        </div>
    );
}

function ToggleRow({
    icon: Icon,
    label,
    description,
    checked,
    onToggle
}: {
    icon: LucideIcon;
    label: string;
    description?: string;
    checked: boolean;
    onToggle: () => void;
}) {
    return (
        <button
            type="button"
            role="switch"
            aria-label={label}
            aria-checked={checked}
            onClick={onToggle}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-card px-3 py-3 text-left text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]"
        >
            <span className="flex min-w-0 items-center gap-3 text-sm">
                <span className="bg-[var(--brand-primary)]/10 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--brand-primary)]">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 text-left">
                    <span className="block font-medium">{label}</span>
                    {description && <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{description}</span>}
                </span>
            </span>
            <span
                aria-hidden="true"
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    checked ? "bg-[var(--brand-primary)]" : "bg-muted-foreground/30"
                }`}
            >
                <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        checked ? "translate-x-[22px]" : "translate-x-0.5"
                    }`}
                />
            </span>
        </button>
    );
}

function AdvancedSection({ realtime }: { realtime: boolean }) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [cfg, setCfg] = useState<RuntimeConfig | null>(null);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [promptDraft, setPromptDraft] = useState("");
    const [promptSaving, setPromptSaving] = useState(false);
    const [promptError, setPromptError] = useState("");
    const inFlightRef = useRef(false);
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pendingRef = useRef<Partial<RuntimeConfig>>({});

    // Eager prefetch on mount so config is ready the moment the user expands
    useEffect(() => {
        const ctrl = new AbortController();
        setLoading(true);
        fetch("/api/runtime-config", { signal: ctrl.signal })
            .then(r => {
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                return r.json();
            })
            .then((data: RuntimeConfig) => {
                setCfg(data);
                setPromptDraft(data.proactive_selling_prompt);
            })
            .catch(error => {
                if (error.name === "AbortError") return;
                console.error("Could not load runtime settings:", error);
                setError(t("settings.requestFailed", { defaultValue: "Could not update settings. Please try again." }));
            })
            .finally(() => setLoading(false));
        return () => ctrl.abort();
    }, [t]);

    const flush = useCallback(async () => {
        if (inFlightRef.current || !Object.keys(pendingRef.current).length) return;
        inFlightRef.current = true;
        setSaving(true);
        try {
            while (Object.keys(pendingRef.current).length) {
                const partial = pendingRef.current;
                pendingRef.current = {};
                const response = await fetch("/api/runtime-config", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(partial)
                });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
            }
            setError("");
        } catch (e) {
            console.error("runtime-config update failed", e);
            pendingRef.current = {};
            setError(t("settings.requestFailed", { defaultValue: "Could not update settings. Please try again." }));
            try {
                const response = await fetch("/api/runtime-config");
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                setCfg(await response.json());
            } catch (reloadError) {
                console.error("Could not reload runtime settings:", reloadError);
                setCfg(null);
            }
        } finally {
            inFlightRef.current = false;
            setSaving(false);
        }
    }, [t]);

    const patch = useCallback(
        (partial: Partial<RuntimeConfig>, opts?: { debounce?: number }) => {
            setCfg(prev => (prev ? { ...prev, ...partial } : prev));
            pendingRef.current = { ...pendingRef.current, ...partial };
            if (debounceRef.current) clearTimeout(debounceRef.current);
            debounceRef.current = setTimeout(flush, opts?.debounce ?? 0);
        },
        [flush]
    );

    const savePrompt = async () => {
        setPromptSaving(true);
        setPromptError("");
        try {
            const response = await fetch("/api/runtime-config", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ proactive_selling_prompt: promptDraft }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || response.statusText);
            setCfg(prev => prev ? { ...prev, ...result.config } : prev);
            setPromptDraft(result.config.proactive_selling_prompt);
        } catch (e) {
            setPromptError(e instanceof Error ? e.message : t("settings.cerisePromptSaveError"));
        } finally {
            setPromptSaving(false);
        }
    };

    // Flush pending writes on unmount
    useEffect(
        () => () => {
            if (debounceRef.current) clearTimeout(debounceRef.current);
            if (Object.keys(pendingRef.current).length) flush();
        },
        [flush]
    );

    return (
        <div className="pt-1">
            <button
                type="button"
                onClick={() => setOpen(o => !o)}
                aria-expanded={open}
                aria-controls="advanced-settings"
                className="flex w-full items-center justify-between rounded-xl border border-border bg-card px-3 py-3 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]"
            >
                <span className="flex items-center gap-3">
                    <span className="bg-[var(--brand-primary)]/10 flex h-9 w-9 items-center justify-center rounded-xl text-[var(--brand-primary)]">
                        <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span>{t("settings.advanced")}</span>
                </span>
                <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>

            {open && !cfg && loading && (
                <div className="mt-2 space-y-2 px-3 pb-1" aria-busy="true" aria-live="polite">
                    {[0, 1, 2, 3, 4].map(i => (
                        <div
                            key={i}
                            className="h-7 w-full animate-pulse rounded-lg bg-muted motion-reduce:animate-none"
                            style={{ animationDelay: `${i * 80}ms` }}
                        />
                    ))}
                    <p className="text-[10px] text-muted-foreground">{t("common.loading", { defaultValue: "Chargement..." })}</p>
                </div>
            )}
            {open && error && (
                <p role="alert" className="px-3 pt-2 text-xs text-red-600 dark:text-red-400">
                    {error}
                </p>
            )}

            {open && cfg && (
                <div id="advanced-settings" className="mt-2 space-y-3 px-3 pb-1 animate-in fade-in slide-in-from-top-1 motion-reduce:animate-none">
                    <p className="text-[10px] text-muted-foreground">
                        {t("settings.runtimeScope", {
                            defaultValue: "Technical settings are shared by users of this server. Voice changes may require reconnecting."
                        })}
                    </p>

                    {/* Conversation model of the active voice engine */}
                    <div>
                        <label htmlFor="conversation-model" className="mb-1 flex items-center gap-2 text-xs font-medium text-foreground">
                            <Bot className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                            {realtime
                                ? t("settings.realtimeModel", { defaultValue: "Realtime model" })
                                : t("settings.voiceLiveModel", { defaultValue: "Voice Live model" })}
                        </label>
                        <select
                            id="conversation-model"
                            value={realtime ? cfg.model : cfg.voice_live_model}
                            onChange={e => patch(realtime ? { model: e.target.value } : { voice_live_model: e.target.value })}
                            className={FIELD_CLASS}
                        >
                            {(realtime ? cfg.model_options : cfg.voice_live_model_options).map(model => (
                                <option key={model} value={model}>
                                    {model}
                                </option>
                            ))}
                        </select>
                        <p className="mt-1 text-[10px] text-muted-foreground">
                            {realtime
                                ? t("settings.realtimeModelHint", {
                                      defaultValue: "Azure OpenAI deployment used by the next Realtime connection."
                                  })
                                : t("settings.voiceLiveModelHint", {
                                      defaultValue: "Hosted by Voice Live, no deployment needed. Applies to the next voice session. Mini is the cheaper Standard tier."
                                  })}
                        </p>
                        {(realtime ? cfg.model : cfg.voice_live_model) === "gpt-realtime-1.5" && (
                            <p className="mt-1 text-[10px] text-amber-700 dark:text-amber-400">
                                {t("settings.model15Hint", {
                                    defaultValue:
                                        "Kept for comparison: gpt-realtime-1.5 can start a reply with a stray token (a digit or a label). gpt-realtime-2.1 is the recommended default."
                                })}
                            </p>
                        )}
                    </div>

                    {/* API version: selectable on Voice Live, fixed on the Realtime relay */}
                    <div>
                        <label htmlFor="api-version" className="mb-1 flex items-center gap-2 text-xs font-medium text-foreground">
                            <Settings className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                            {t("settings.apiVersion", { defaultValue: "API version" })}
                        </label>
                        {realtime ? (
                            <p className="text-[10px] text-muted-foreground">
                                {t("settings.apiVersionRealtime", {
                                    defaultValue:
                                        "Realtime relay: GA v1 only (/openai/v1/realtime). The preview API was retired on April 30, 2026, so there is nothing to choose; switch to Voice Live to pick a version."
                                })}
                            </p>
                        ) : (
                            <>
                                <select
                                    id="api-version"
                                    value={cfg.voice_live_api_version}
                                    onChange={e => patch({ voice_live_api_version: e.target.value })}
                                    className={FIELD_CLASS}
                                >
                                    {cfg.voice_live_api_version_options.map(version => (
                                        <option key={version} value={version}>
                                            {version} ·{" "}
                                            {version.endsWith("-preview")
                                                ? t("settings.apiVersionPreview", { defaultValue: "preview" })
                                                : t("settings.apiVersionGa", { defaultValue: "GA" })}
                                        </option>
                                    ))}
                                </select>
                                <p className="mt-1 text-[10px] text-muted-foreground">
                                    {cfg.voice_live_api_version.endsWith("-preview")
                                        ? t("settings.apiVersionHintPreview", {
                                              defaultValue:
                                                  "June 2026 preview: everything it adds is also in GA 2026-07-15, which is newer. Useful only for comparison; it may change without notice."
                                          })
                                        : t("settings.apiVersionHintGa", {
                                              defaultValue: "GA: stable contract, recommended. WebRTC is still a preview feature of the service."
                                          })}{" "}
                                    {t("settings.apiVersionSameCode", {
                                        defaultValue:
                                            "No code change: on every version offered, the app receives the same events and calls its tools one at a time (measured). Applies to the next voice session."
                                    })}
                                </p>
                                <a
                                    href={`${VOICE_LIVE_API_DOCS}${encodeURIComponent(cfg.voice_live_api_version)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-[var(--brand-primary)] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]"
                                >
                                    {t("settings.apiVersionDocs", {
                                        version: cfg.voice_live_api_version,
                                        defaultValue: "What's new in {{version}} (Microsoft Learn)"
                                    })}
                                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                                </a>
                            </>
                        )}
                    </div>

                    <ToggleRow
                        icon={Search}
                        label={t("settings.useVectorQuery")}
                        checked={cfg.use_vector_query}
                        onToggle={() => patch({ use_vector_query: !cfg.use_vector_query })}
                    />

                    {/* HD voice style */}
                    <div>
                        <label htmlFor="hd-style" className="mb-1 flex items-center gap-2 text-xs font-medium text-foreground">
                            <AudioLines className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                            {t("settings.hdStyle")}
                        </label>
                        <select id="hd-style" value={cfg.hd_style} onChange={e => patch({ hd_style: e.target.value })} className={FIELD_CLASS}>
                            {HD_STYLES.map(s => (
                                <option key={s} value={s}>
                                    {s}
                                </option>
                            ))}
                        </select>
                        <p className="mt-1 text-[10px] text-muted-foreground">{t("settings.hdStyleHint")}</p>
                        <p className="mt-1 text-[10px] text-muted-foreground">
                            {t("settings.premiumPath", { defaultValue: "Applies to standalone premium Speech synthesis, not the Voice Live voice." })}
                        </p>
                    </div>

                    {/* HD style intensity */}
                    <div>
                        <label htmlFor="hd-style-degree" className="mb-1 flex items-center gap-2 text-xs font-medium text-foreground">
                            <Sparkles className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                            {t("settings.hdStyleDegree")}: <span className="text-muted-foreground">{cfg.hd_style_degree.toFixed(2)}</span>
                        </label>
                        <input
                            id="hd-style-degree"
                            type="range"
                            min={0.1}
                            max={2.0}
                            step={0.1}
                            value={cfg.hd_style_degree}
                            onChange={e => patch({ hd_style_degree: parseFloat(e.target.value) }, { debounce: 300 })}
                            className="w-full accent-[var(--brand-primary)]"
                        />
                    </div>

                    {/* Transcription language (Realtime only) */}
                    {realtime && (
                        <div>
                            <label htmlFor="transcription-lang" className="mb-1 flex items-center gap-2 text-xs font-medium text-foreground">
                                <FileText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                {t("settings.transcriptionLang")}
                            </label>
                            <select
                                id="transcription-lang"
                                value={cfg.transcription_lang}
                                onChange={e => patch({ transcription_lang: e.target.value })}
                                className={FIELD_CLASS}
                            >
                                {TRANSCRIPTION_LANG_OPTIONS.map(({ value, labelKey }) => (
                                    <option key={value} value={value}>
                                        {t(labelKey)}
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}

                    {/* Voice Live transcription model and vocabulary */}
                    {!realtime && (
                        <VoiceLiveTranscriptionSettings
                            cfg={cfg}
                            onSaved={(model, phrases) =>
                                setCfg(prev => (prev ? { ...prev, voice_live_transcription_model: model, voice_live_phrase_list: phrases } : prev))
                            }
                        />
                    )}

                    <div className="space-y-2 border-t border-border pt-3">
                        <label htmlFor="cerise-prompt" className="flex items-center gap-2 text-xs font-medium text-foreground">
                            <Target className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                            {t("settings.cerisePrompt")}
                        </label>
                        <textarea
                            id="cerise-prompt"
                            value={promptDraft}
                            onChange={event => setPromptDraft(event.target.value)}
                            maxLength={MAX_PROACTIVE_SELLING_PROMPT_LENGTH}
                            rows={8}
                            className={`${FIELD_CLASS} resize-y text-xs`}
                        />
                        <p className="text-[10px] text-muted-foreground">
                            {t("settings.cerisePromptHint")} {promptDraft.length}/{MAX_PROACTIVE_SELLING_PROMPT_LENGTH}
                        </p>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                disabled={promptSaving || promptDraft === cfg.proactive_selling_prompt}
                                onClick={() => void savePrompt()}
                                className="rounded-lg bg-[var(--brand-primary)] px-3 py-1 text-xs text-white disabled:opacity-50"
                            >
                                {promptSaving ? t("common.saving", { defaultValue: "Enregistrement..." }) : t("settings.cerisePromptSave")}
                            </button>
                            <button
                                type="button"
                                disabled={promptSaving || promptDraft === cfg.proactive_selling_prompt_default}
                                onClick={() => setPromptDraft(cfg.proactive_selling_prompt_default)}
                                className="rounded-lg border border-border px-3 py-1 text-xs text-foreground disabled:opacity-50"
                            >
                                {t("settings.cerisePromptReset")}
                            </button>
                        </div>
                        {promptError && <p role="alert" className="text-xs text-destructive">{promptError}</p>}
                    </div>

                    {/* Realtime transcription model (Realtime only; MAI-Transcribe is not accepted here) */}
                    {realtime && (
                        <div>
                            <label htmlFor="realtime-transcription-model" className="mb-1 flex items-center gap-2 text-xs font-medium text-foreground">
                                <Mic className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                {t("settings.realtimeTranscriptionModel")}
                            </label>
                            <select
                                id="realtime-transcription-model"
                                value={cfg.transcription_model}
                                onChange={e => patch({ transcription_model: e.target.value })}
                                className={FIELD_CLASS}
                            >
                                {cfg.transcription_model_options.map(model => (
                                    <option key={model} value={model}>
                                        {model}
                                    </option>
                                ))}
                            </select>
                            <p className="mt-1 text-[10px] text-muted-foreground">{t("settings.realtimeTranscriptionHint")}</p>
                        </div>
                    )}

                    {saving && <p className="text-[10px] text-muted-foreground">⏳ {t("common.saving", { defaultValue: "Enregistrement..." })}</p>}
                </div>
            )}
        </div>
    );
}
