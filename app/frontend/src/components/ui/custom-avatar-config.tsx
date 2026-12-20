import { AlertCircle, Check, ExternalLink, HelpCircle } from "lucide-react";
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";

type CustomAvatarConfigProps = {
    value: string;
    onChange: (id: string) => void;
};

// Azure Speech custom avatar model IDs are typically:
// - GUID format (e.g. "12345678-1234-1234-1234-123456789012")
// - or short alphanumeric IDs assigned by Speech Studio
// We accept any non-empty trimmed string of reasonable length.
const VALID_PATTERN = /^[a-zA-Z0-9_-]{3,80}$/;
const GUID_PATTERN = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export function CustomAvatarConfig({ value, onChange }: CustomAvatarConfigProps) {
    const { t } = useTranslation();
    const [draft, setDraft] = useState(value);
    const [showHelp, setShowHelp] = useState(false);

    useEffect(() => {
        setDraft(value);
    }, [value]);

    const trimmed = draft.trim();
    const valid = trimmed.length === 0 || VALID_PATTERN.test(trimmed);
    const isGuid = GUID_PATTERN.test(trimmed);
    const dirty = trimmed !== value;

    return (
        <div className="space-y-2 rounded-xl border border-[var(--brand-accent)]/30 bg-[var(--brand-accent)]/5 p-3">
            <div className="flex items-center justify-between gap-2">
                <label htmlFor="custom-avatar-id" className="flex items-center gap-2 text-xs font-medium text-foreground">
                    <span>🎨 {t("avatar.customTitle", { defaultValue: "Custom Avatar Model" })}</span>
                    <button
                        type="button"
                        onClick={() => setShowHelp(s => !s)}
                        aria-label="Help"
                        className="rounded-full p-0.5 text-muted-foreground hover:text-foreground"
                    >
                        <HelpCircle className="h-3.5 w-3.5" />
                    </button>
                </label>
                {value && (
                    <span className="flex items-center gap-1 rounded-full bg-[var(--brand-primary)]/10 px-2 py-0.5 text-[9px] font-medium text-[var(--brand-primary)]">
                        <Check className="h-2.5 w-2.5" />
                        {t("avatar.active", { defaultValue: "Actif" })}
                    </span>
                )}
            </div>

            {showHelp && (
                <div className="rounded-lg bg-muted/50 p-2 text-[10px] leading-relaxed text-muted-foreground animate-in fade-in slide-in-from-top-1 motion-reduce:animate-none">
                    <p className="mb-1">
                        {t("avatar.customHelp", {
                            defaultValue: "Saisissez l'identifiant du modèle d'avatar personnalisé créé dans Azure Speech Studio."
                        })}
                    </p>
                    <a
                        href="https://speech.microsoft.com/portal/customavatar"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[var(--brand-primary)] hover:underline"
                    >
                        <span>{t("avatar.openSpeechStudio", { defaultValue: "Ouvrir Speech Studio" })}</span>
                        <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                </div>
            )}

            <div className="space-y-1">
                <div className="relative">
                    <input
                        id="custom-avatar-id"
                        type="text"
                        className={`w-full rounded-lg border bg-card px-2 py-1.5 pr-16 text-xs text-foreground placeholder-muted-foreground transition-colors focus:outline-none ${
                            !valid
                                ? "border-red-500 focus:border-red-500"
                                : "border-border focus:border-[var(--brand-accent)]"
                        }`}
                        placeholder={t("avatar.customPlaceholder", {
                            defaultValue: "ex: my-avatar-prod ou GUID..."
                        })}
                        value={draft}
                        onChange={e => setDraft(e.target.value)}
                        onBlur={() => {
                            if (valid && trimmed !== value) onChange(trimmed);
                        }}
                        onKeyDown={e => {
                            if (e.key === "Enter" && valid && trimmed !== value) {
                                onChange(trimmed);
                                (e.target as HTMLInputElement).blur();
                            }
                            if (e.key === "Escape") {
                                e.preventDefault();
                                setDraft(value);
                                (e.target as HTMLInputElement).blur();
                            }
                        }}
                        aria-invalid={!valid}
                        aria-describedby="custom-avatar-status"
                    />
                    {trimmed && isGuid && (
                        <span className="absolute right-2 top-1/2 -translate-y-1/2 rounded bg-blue-500/10 px-1.5 py-0.5 text-[9px] font-medium text-blue-500">
                            GUID
                        </span>
                    )}
                </div>

                {/* Status line */}
                <div id="custom-avatar-status" className="flex items-center justify-between text-[9px]">
                    <span className="flex items-center gap-1">
                        {!valid ? (
                            <span className="flex items-center gap-1 text-red-500">
                                <AlertCircle className="h-3 w-3" />
                                {t("avatar.invalidId", {
                                    defaultValue: "ID invalide (3-80 caractères alphanumériques)"
                                })}
                            </span>
                        ) : trimmed.length > 0 ? (
                            <span className="text-muted-foreground">
                                {trimmed.length} {t("avatar.chars", { defaultValue: "caractères" })}
                                {dirty && (
                                    <span className="ml-2 font-medium text-[var(--brand-accent)]">
                                        · {t("avatar.unsavedHint", { defaultValue: "Entrée pour valider" })}
                                    </span>
                                )}
                            </span>
                        ) : (
                            <span className="text-muted-foreground">
                                {t("avatar.customHint", {
                                    defaultValue: "Speech Studio → Custom Avatar → Model ID"
                                })}
                            </span>
                        )}
                    </span>
                    {value && (
                        <button
                            type="button"
                            onClick={() => {
                                setDraft("");
                                onChange("");
                            }}
                            className="text-muted-foreground hover:text-red-500"
                        >
                            {t("common.clear", { defaultValue: "Effacer" })}
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
