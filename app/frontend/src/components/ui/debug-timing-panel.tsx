import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { X, Trash2, ChevronDown, ChevronRight, Bug, Clock, Zap, AlertTriangle, Maximize2, Minimize2 } from "lucide-react";
import type { PipelineRun, TimingEvent } from "@/hooks/useDebugTiming";
import { useOverlay } from "@/hooks/useOverlay";

interface Props {
    runs: PipelineRun[];
    onClear: () => void;
    onClose: () => void;
}

type PanelSize = "compact" | "normal" | "wide";

const SIZE_CLASSES: Record<PanelSize, string> = {
    compact: "w-full md:w-[360px] max-h-[calc(50svh-1rem)] md:max-h-[40svh]",
    normal: "w-full md:w-[520px] max-h-[calc(50svh-1rem)] xl:max-h-[60svh]",
    wide: "w-full md:w-[720px] max-h-[calc(50svh-1rem)] xl:max-h-[85svh]"
};

function formatDuration(ms: number): string {
    return ms >= 1000 ? `${(ms / 1000).toFixed(ms >= 10_000 ? 0 : 1)}s` : `${ms}ms`;
}

function severityColor(deltaMs: number): string {
    if (deltaMs < 200) return "text-green-600 dark:text-green-400";
    if (deltaMs < 1000) return "text-yellow-600 dark:text-yellow-400";
    if (deltaMs < 3000) return "text-orange-600 dark:text-orange-400";
    return "text-red-600 dark:text-red-400";
}

function severityBg(deltaMs: number): string {
    if (deltaMs < 200) return "bg-green-500/15";
    if (deltaMs < 1000) return "bg-yellow-500/15";
    if (deltaMs < 3000) return "bg-orange-500/15";
    return "bg-red-500/15";
}

function BarSegment({ event, maxMs }: { event: TimingEvent; maxMs: number }) {
    const widthPct = maxMs > 0 ? Math.max(1, (event.delta / maxMs) * 100) : 1;
    return (
        <div
            className={`h-3 rounded-sm ${event.delta >= 3000 ? "bg-red-500" : event.delta >= 1000 ? "bg-orange-400" : event.delta >= 200 ? "bg-yellow-400" : "bg-green-400"}`}
            style={{ width: `${widthPct}%`, minWidth: "2px" }}
            title={`${event.label}: +${event.delta}ms`}
        />
    );
}

function PipelineRunCard({ run, now }: { run: PipelineRun; now: number }) {
    const [expanded, setExpanded] = useState(true);
    const { t } = useTranslation();
    const bottleneck = run.events.reduce<TimingEvent | undefined>((worst, event) => (!worst || event.delta > worst.delta ? event : worst), undefined);
    const hasFailed = run.events.some(event => event.stage.toLowerCase() === "error");
    const cancelled = run.events.some(event => event.stage === "cancelled");
    const isRunning = run.totalMs === undefined && !hasFailed && !cancelled;
    const totalMs = run.totalMs ?? Math.max(0, Math.round(now - run.startTime));

    return (
        <div className="rounded-xl border border-border/60 bg-muted/40">
            {/* Header */}
            <button onClick={() => setExpanded(!expanded)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/60">
                {expanded ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />}
                <span className="min-w-0 truncate font-medium text-foreground">{run.name}</span>
                <span
                    className={`ml-auto shrink-0 font-mono text-xs ${hasFailed ? "text-red-500" : isRunning ? "animate-pulse text-blue-500 motion-reduce:animate-none" : totalMs > 5000 ? "text-red-500" : totalMs > 2000 ? "text-orange-500" : "text-green-500"}`}
                >
                    {formatDuration(totalMs)}
                </span>
                <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${hasFailed ? "bg-red-500/15 text-red-600 dark:text-red-400" : cancelled ? "bg-muted text-muted-foreground" : isRunning ? "bg-blue-500/15 text-blue-600 dark:text-blue-400" : "bg-green-500/15 text-green-600 dark:text-green-400"}`}
                >
                    {hasFailed ? t("debugTiming.failed") : cancelled ? t("debugTiming.cancelled", { defaultValue: "Interrupted" }) : isRunning ? t("debugTiming.running") : t("debugTiming.completed")}
                </span>
                {bottleneck && bottleneck.delta > 500 && !isRunning && (
                    <span className="flex items-center gap-1 rounded bg-red-500/15 px-1.5 py-0.5 text-xs text-red-600 dark:text-red-400">
                        <AlertTriangle className="h-3 w-3" /> {bottleneck.label}
                    </span>
                )}
            </button>

            {expanded && (
                <div className="border-t border-border/40 px-3 pb-3 pt-2">
                    {/* Waterfall bar */}
                    <div className="mb-3 flex h-3 gap-px overflow-hidden rounded-full bg-muted/60">
                        {run.events.map(e => (
                            <BarSegment key={e.id} event={e} maxMs={totalMs} />
                        ))}
                    </div>

                    {/* Event table */}
                    <div className="space-y-0.5">
                        {run.events.map((event, i) => (
                            <div
                                key={event.id}
                                className={`flex items-center gap-2 rounded px-2 py-1 text-xs ${event.id === bottleneck?.id && event.delta > 500 ? "bg-red-500/10 ring-1 ring-red-500/30" : "hover:bg-muted/50"}`}
                            >
                                <span className="w-5 text-right text-muted-foreground">{i + 1}</span>
                                <span className={`w-16 text-right font-mono ${severityColor(event.delta)}`}>
                                    {i === 0 ? "—" : `+${formatDuration(event.delta)}`}
                                </span>
                                <span className="w-16 text-right font-mono text-muted-foreground">{formatDuration(event.elapsed)}</span>
                                <div className="flex-1">
                                    <span
                                        className={`inline-block rounded px-1.5 py-0.5 text-xs font-medium ${severityBg(event.delta)} ${severityColor(event.delta)}`}
                                    >
                                        {event.stage}
                                    </span>
                                    <span className="ml-2 text-foreground">{event.label}</span>
                                </div>
                                {event.meta && (
                                    <span className="max-w-32 truncate text-muted-foreground" title={JSON.stringify(event.meta)}>
                                        {Object.entries(event.meta)
                                            .map(([k, v]) => `${k}=${String(v).substring(0, 20)}`)
                                            .join(" ")}
                                    </span>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

export function DebugTimingPanel({ runs, onClear, onClose }: Props) {
    const [size, setSize] = useState<PanelSize>("normal");
    const [now, setNow] = useState(() => performance.now());
    const { t } = useTranslation();
    const { isFront } = useOverlay(true, "window", onClose);
    const hasRunningRuns = runs.some(run => run.totalMs === undefined && !run.events.some(event => event.stage.toLowerCase() === "error"));

    useEffect(() => {
        if (!hasRunningRuns) return;
        const timer = window.setInterval(() => setNow(performance.now()), 250);
        return () => window.clearInterval(timer);
    }, [hasRunningRuns]);

    const cycleSize = () => {
        const order: PanelSize[] = ["compact", "normal", "wide"];
        setSize(order[(order.indexOf(size) + 1) % order.length]);
    };

    return (
        <aside
            aria-label={t("debugTiming.title")}
            className={`glass-card flex flex-col overflow-hidden rounded-2xl shadow-2xl transition-all duration-200 motion-reduce:transition-none ${SIZE_CLASSES[size]} ${isFront ? "" : "max-md:hidden"}`}
        >
            {/* Title bar */}
            <div className="flex min-w-0 items-center gap-2 border-b border-border/40 px-3 py-2.5 sm:px-4">
                <Bug className="h-4 w-4 text-[var(--brand-accent)]" />
                <span className="truncate text-sm font-semibold text-foreground">{t("debugTiming.title")}</span>
                <span className="shrink-0 rounded bg-muted/60 px-1.5 py-0.5 text-xs text-muted-foreground">
                    {t("debugTiming.runCount", { count: runs.length })}
                </span>
                <div className="ml-auto flex shrink-0 items-center gap-1">
                    <button
                        type="button"
                        onClick={cycleSize}
                        className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]"
                        title={t("debugTiming.resize", { size: t(`debugTiming.size.${size}`) })}
                        aria-label={t("debugTiming.resize", { size: t(`debugTiming.size.${size}`) })}
                    >
                        {size === "wide" ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                    </button>
                    <button
                        type="button"
                        onClick={onClear}
                        disabled={runs.length === 0}
                        className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                        title={t("debugTiming.clear")}
                        aria-label={t("debugTiming.clear")}
                    >
                        <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]"
                        title={t("debugTiming.close")}
                        aria-label={t("debugTiming.close")}
                    >
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
            </div>

            {/* Legend */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/30 px-4 py-1.5 text-[10px] text-muted-foreground">
                <span>{t("debugTiming.clientIntervals", { defaultValue: "Time between browser events (not server processing time)" })}</span>
                <span className="flex items-center gap-1">
                    <Zap className="h-3 w-3 text-green-500" /> &lt;200ms
                </span>
                <span className="flex items-center gap-1">
                    <Clock className="h-3 w-3 text-yellow-500" /> 200ms–1s
                </span>
                <span className="flex items-center gap-1">
                    <Clock className="h-3 w-3 text-orange-500" /> 1s–3s
                </span>
                <span className="flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3 text-red-500" /> ≥3s
                </span>
            </div>

            {/* Runs list */}
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
                {runs.length === 0 && (
                    <div className="py-8 text-center text-sm text-muted-foreground">
                        <p className="font-medium text-foreground">{t("debugTiming.emptyTitle")}</p>
                        <p className="mt-1 text-xs">{t("debugTiming.emptyHint")}</p>
                    </div>
                )}
                {runs.map(run => (
                    <PipelineRunCard key={run.id} run={run} now={now} />
                ))}
            </div>
        </aside>
    );
}
