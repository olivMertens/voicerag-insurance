import { CircleHelp, MessageSquare, RotateCcw, Settings } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

interface FloatingIconsBarProps {
    onNewConversationClick: () => void;
    onTranscriptClick: () => void;
    onHelpClick: () => void;
    onSettingsClick: () => void;
    isTranscriptActive: boolean;
    isHelpActive?: boolean;
    isSettingsActive?: boolean;
    settingsDisabled?: boolean;
    newConversationDisabled?: boolean;
    showHelpButton?: boolean;
    showTranscriptButton?: boolean;
}

// A narrow vertical rail at the screen edge, so it never covers the centered microphone.
export const FloatingIconsBar = ({
    onNewConversationClick,
    onTranscriptClick,
    onHelpClick,
    onSettingsClick,
    isTranscriptActive,
    isHelpActive,
    isSettingsActive,
    settingsDisabled = false,
    newConversationDisabled = false,
    showHelpButton = true,
    showTranscriptButton = true
}: FloatingIconsBarProps) => {
    const { t } = useTranslation();
    const actions: { key: string; label: string; icon: LucideIcon; onClick: () => void; active?: boolean; visible: boolean; disabled?: boolean }[] = [
        { key: "new", label: t("controls.newConversation"), icon: RotateCcw, onClick: onNewConversationClick, visible: true, disabled: newConversationDisabled },
        {
            key: "transcript",
            label: t("controls.toggleTranscript"),
            icon: MessageSquare,
            onClick: onTranscriptClick,
            active: isTranscriptActive,
            visible: showTranscriptButton
        },
        { key: "help", label: t("help.open"), icon: CircleHelp, onClick: onHelpClick, active: isHelpActive, visible: showHelpButton },
        { key: "settings", label: t("settings.title"), icon: Settings, onClick: onSettingsClick, active: isSettingsActive, visible: true, disabled: settingsDisabled }
    ];

    return (
        <nav
            aria-label={t("controls.toolbar")}
            className="glass-card z-rail flex gap-1 rounded-2xl p-1.5 md:fixed md:bottom-6 md:left-4 md:flex-col"
        >
            {actions
                .filter(action => action.visible)
                .map(({ key, label, icon: Icon, onClick, active, disabled }) => (
                    <button
                        key={key}
                        type="button"
                        onClick={onClick}
                        disabled={disabled}
                        title={label}
                        aria-label={label}
                        aria-pressed={active === undefined ? undefined : active}
                        className={`hover:bg-[var(--brand-primary)]/10 rounded-xl p-2.5 text-foreground transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] disabled:cursor-not-allowed disabled:opacity-40 ${
                            active ? "bg-[var(--brand-primary)]/15 text-[var(--brand-primary)]" : ""
                        }`}
                    >
                        <Icon className="h-5 w-5" aria-hidden="true" />
                    </button>
                ))}
        </nav>
    );
};

export default FloatingIconsBar;
