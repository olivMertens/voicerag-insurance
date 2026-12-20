import { useEffect, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useOverlay } from "@/hooks/useOverlay";

type Source = { url: string; host: string; title: string; excerpt: string };
export type LivePublicSources = { city: string; topic: "weather" | "flood"; date: string | null; sources: Source[] };
type Availability = { web: boolean; voice: boolean };

export function useDemoLabAvailability() {
    const [available, setAvailable] = useState<Availability>();
    useEffect(() => {
        const controller = new AbortController();
        fetch("/api/demo-lab", { signal: controller.signal })
            .then(response => {
                if (!response.ok) throw new Error(`Demo Lab: HTTP ${response.status}`);
                return response.json() as Promise<Availability>;
            })
            .then(setAvailable)
            .catch(error => {
                if (!controller.signal.aborted) console.warn("Demo Lab availability could not be loaded", error);
            });
        return () => controller.abort();
    }, []);
    return available;
}

export function PublicSourcesPopup({ result, onClose }: { result: LivePublicSources; onClose: () => void }) {
    const { t } = useTranslation();
    const { isFront } = useOverlay(true, "window", onClose);
    return (
        <aside
            aria-label={t("publicContext.title")}
            aria-live="polite"
            className={`glass-card max-h-[calc(50svh-1rem)] w-full overflow-y-auto rounded-2xl p-4 text-left text-foreground shadow-xl xl:max-h-[60svh] md:w-96 ${isFront ? "" : "max-md:hidden"}`}
        >
            <header className="flex items-start justify-between gap-3">
                <div>
                    <h2 className="font-semibold">{t("publicContext.title")}</h2>
                    <p className="text-sm text-muted-foreground">
                        {t(`publicContext.${result.topic}`)} · {result.city}{result.date ? ` · ${result.date}` : ""}
                    </p>
                </div>
                <button type="button" onClick={onClose} aria-label={t("publicContext.close")} className="rounded p-1 hover:bg-muted">
                    <X aria-hidden="true" className="h-5 w-5" />
                </button>
            </header>
            <p className="mt-3 text-sm text-muted-foreground">
                {t(result.sources.length ? "publicContext.notice" : "publicContext.empty")}
            </p>
            {result.sources.length > 0 && (
                <ul className="mt-2 divide-y divide-border">
                    {result.sources.map(source => (
                        <li key={source.url} className="py-2">
                            <a href={source.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-baseline gap-1 break-words text-sm font-medium underline underline-offset-4">
                                {source.title}<ExternalLink aria-hidden="true" className="h-3 w-3 shrink-0" />
                            </a>
                            <div className="break-all text-xs text-muted-foreground">{source.host}</div>
                            {source.excerpt && <p className="mt-1 break-words text-sm text-muted-foreground">{source.excerpt}</p>}
                        </li>
                    ))}
                </ul>
            )}
        </aside>
    );
}
