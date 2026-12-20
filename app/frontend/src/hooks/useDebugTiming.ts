import { useCallback, useRef, useState } from "react";

export interface TimingEvent {
    id: string;
    stage: string;
    label: string;
    /** ms since the start of the current pipeline run */
    elapsed: number;
    /** ms since previous event in same pipeline */
    delta: number;
    meta?: Record<string, unknown>;
}

export interface PipelineRun {
    id: string;
    name: string;
    startTime: number;
    events: TimingEvent[];
    totalMs?: number;
}

export interface DebugTimingHook {
    /** Start a new pipeline run (e.g. "voice-response", "avatar-connect") */
    startPipeline: (name: string) => string;
    /** Record an event in the current pipeline */
    mark: (pipelineId: string, stage: string, label: string, meta?: Record<string, unknown>) => void;
    /** End a pipeline and compute total */
    endPipeline: (pipelineId: string) => void;
    /** All completed + in-progress pipeline runs (most recent first) */
    runs: PipelineRun[];
    /** Clear all runs */
    clear: () => void;
}

let _idCounter = 0;

export function useDebugTiming(): DebugTimingHook {
    const [runs, setRuns] = useState<PipelineRun[]>([]);
    const runsRef = useRef<PipelineRun[]>([]);

    const startPipeline = useCallback((name: string): string => {
        const id = `p-${++_idCounter}-${Date.now()}`;
        const run: PipelineRun = { id, name, startTime: performance.now(), events: [] };
        runsRef.current = [run, ...runsRef.current.slice(0, 19)]; // keep last 20
        setRuns([...runsRef.current]);
        return id;
    }, []);

    const mark = useCallback((pipelineId: string, stage: string, label: string, meta?: Record<string, unknown>) => {
        const run = runsRef.current.find(r => r.id === pipelineId);
        if (!run) return;
        const now = performance.now();
        const elapsed = now - run.startTime;
        const prevEvent = run.events[run.events.length - 1];
        const delta = prevEvent ? now - (run.startTime + prevEvent.elapsed) : 0;
        run.events.push({
            id: `e-${++_idCounter}`,
            stage,
            label,
            elapsed: Math.round(elapsed),
            delta: Math.round(delta),
            meta
        });
        setRuns([...runsRef.current]);
    }, []);

    const endPipeline = useCallback((pipelineId: string) => {
        const run = runsRef.current.find(r => r.id === pipelineId);
        if (!run) return;
        run.totalMs = Math.round(performance.now() - run.startTime);
        setRuns([...runsRef.current]);
    }, []);

    const clear = useCallback(() => {
        runsRef.current = [];
        setRuns([]);
    }, []);

    return { startPipeline, mark, endPipeline, runs, clear };
}
