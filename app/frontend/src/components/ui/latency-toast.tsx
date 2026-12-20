import { memo, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Activity, Copy, X } from "lucide-react";
import { useOverlay } from "@/hooks/useOverlay";

/** One backend span, as sent by `extension.trace` (see telemetry.StageTiming.event). */
export type StageTrace = {
    stage: string;
    duration_ms: number;
    budget_ms: number;
    status: "ok" | "error" | "cancelled";
    trace_id: string;
};

type Level = "ok" | "slow" | "critical";

const LEVEL_COLOR: Record<Level, string> = {
    ok: "var(--semantic-success)",
    slow: "var(--semantic-warning)",
    critical: "var(--semantic-danger)"
};

export function levelOf(trace: StageTrace): Level {
    if (trace.status === "error" || trace.duration_ms > 2 * trace.budget_ms) return "critical";
    return trace.duration_ms > trace.budget_ms ? "slow" : "ok";
}

const formatMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`);

type Props = {
    traces: StageTrace[];
    onClose: () => void;
};

/** Per-turn latency breakdown with the trace ID to search in Application Insights. */
export const LatencyToast = memo(function LatencyToast({ traces, onClose }: Props) {
    const { t } = useTranslation();
    const [copied, setCopied] = useState(false);
    const { isFront } = useOverlay(traces.length > 0, "toast", onClose);
    useEffect(() => setCopied(false), [traces]);
    if (traces.length === 0) return null;

    const traceId = traces.find(trace => trace.trace_id)?.trace_id ?? "";
    const slowest = traces.reduce((worst, trace) => (trace.duration_ms / trace.budget_ms > worst.duration_ms / worst.budget_ms ? trace : worst));
    const label = (stage: string) => {
        const tool = stage.match(/^(?:voice_live|chat)\.tool\.(.+)$/);
        return tool ? t("latency.tool", { name: tool[1] }) : t(`latency.stage.${stage.replace("voice_live.", "")}`, { defaultValue: stage });
    };
    const copy = () => {
        void navigator.clipboard?.writeText(traceId).then(() => setCopied(true));
    };

    return (
        <section
            role="status"
            aria-live="polite"
            aria-label={t("latency.title")}
            className={`glass-card max-h-[calc(50svh-1rem)] w-full overflow-y-auto rounded-2xl p-4 text-sm text-foreground shadow-xl md:w-[22rem] xl:max-h-none ${isFront ? "" : "max-md:hidden"}`}
        >
            <header className="mb-3 flex items-center gap-2">
                <Activity className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                <h2 className="font-semibold">{t("latency.title")}</h2>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label={t("latency.close")}
                    className="ml-auto rounded-lg p-1 hover:bg-black/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]"
                >
                    <X className="h-4 w-4" aria-hidden="true" />
                </button>
            </header>
            <ul className="space-y-1.5">
                {traces.map((trace, index) => {
                    const level = levelOf(trace);
                    return (
                        <li key={`${trace.stage}-${index}`} className="flex items-center gap-2">
                            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: LEVEL_COLOR[level] }} aria-hidden="true" />
                            <span className="truncate">{label(trace.stage)}</span>
                            <span className="ml-auto tabular-nums" style={{ color: level === "ok" ? undefined : LEVEL_COLOR[level] }}>
                                {trace.status === "error" ? t("latency.failed") : formatMs(trace.duration_ms)}
                            </span>
                        </li>
                    );
                })}
            </ul>
            {levelOf(slowest) !== "ok" && (
                <p className="mt-3 hidden text-xs md:block">{t("latency.slowestHint", { stage: label(slowest.stage), budget: formatMs(slowest.budget_ms) })}</p>
            )}
            {traceId && (
                <button
                    type="button"
                    onClick={copy}
                    title={traceId}
                    className="mt-3 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-black/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]"
                >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{copied ? t("latency.copied") : t("latency.copyTrace")}</span>
                    <span className="ml-auto font-mono opacity-70">{traceId.slice(0, 8)}</span>
                </button>
            )}
        </section>
    );
});
