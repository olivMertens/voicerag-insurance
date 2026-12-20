import React from "react";
import { Palette, Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useTheme, Theme } from "../../contexts/ThemeContext";

const ThemeSelector: React.FC = () => {
    const { theme, setTheme } = useTheme();
    const { t } = useTranslation();

    const handleThemeChange = (newTheme: Theme) => {
        console.log(`🎨 Theme change clicked: ${theme} -> ${newTheme}`);
        setTheme(newTheme);
    };

    const themes: { key: Theme; nameKey: string; preview: string; descriptionKey: string }[] = [
        {
            key: "glass",
            nameKey: "theme.contoso",
            preview: "linear-gradient(135deg, #ffffff 0%, #e8f5ec 100%)",
            descriptionKey: "theme.contosoDesc"
        },
        {
            key: "white",
            nameKey: "theme.white",
            preview: "linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%)",
            descriptionKey: "theme.whiteDesc"
        },
        {
            key: "black",
            nameKey: "theme.black",
            preview: "linear-gradient(135deg, #0f172a 0%, #1e293b 100%)",
            descriptionKey: "theme.blackDesc"
        }
    ];

    return (
        <div className="glass-card w-80 rounded-2xl p-4">
            <div className="mb-4 flex items-center gap-2">
                <Palette className="h-5 w-5 text-[var(--brand-primary)]" />
                <h3 className="font-semibold text-foreground">{t("theme.title")}</h3>
            </div>

            <div className="space-y-3">
                {themes.map(themeOption => (
                    <button
                        key={themeOption.key}
                        onClick={() => handleThemeChange(themeOption.key)}
                        className={`floating-button w-full cursor-pointer rounded-xl border-2 p-3 transition-all duration-200 ${
                            theme === themeOption.key
                                ? "bg-[var(--brand-primary)]/5 border-[var(--brand-primary)]"
                                : "hover:border-[var(--brand-primary)]/30 border-border hover:bg-muted"
                        }`}
                        style={{ pointerEvents: "auto" }}
                    >
                        <div className="flex items-center gap-3">
                            {/* Theme preview circle */}
                            <div
                                className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-border"
                                style={{
                                    background: themeOption.preview,
                                    backdropFilter: themeOption.key === "glass" ? "blur(10px)" : "none"
                                }}
                            >
                                {theme === themeOption.key && <Check className="h-4 w-4 font-bold text-[var(--brand-primary)]" />}
                            </div>

                            <div className="flex-1 text-left">
                                <div className="font-medium text-foreground">{t(themeOption.nameKey)}</div>
                                <div className="text-sm text-muted-foreground">{t(themeOption.descriptionKey)}</div>
                            </div>
                        </div>
                    </button>
                ))}
            </div>

            <div className="mt-4 border-t border-border pt-3">
                <p className="text-center text-xs text-muted-foreground">{t("theme.saved")}</p>
            </div>
        </div>
    );
};

export default ThemeSelector;
