import { useCallback, useEffect, useRef, useState } from "react";

import type { StageTrace } from "@/components/ui/latency-toast";

const MAX_STAGES = 8;

/** Collects backend stage traces per user turn and auto-hides the toast when the turn goes quiet. */
export function useTurnLatency(hideAfterMs = 10_000) {
    const [traces, setTraces] = useState<StageTrace[]>([]);
    const [visible, setVisible] = useState(false);
    const newTurn = useRef(false);

    const add = useCallback((trace: StageTrace) => {
        const reset = newTurn.current;
        newTurn.current = false;
        setTraces(previous => (reset ? [trace] : [...previous, trace].slice(-MAX_STAGES)));
        setVisible(true);
    }, []);

    // Keep the session setup stage visible until the next turn reports its own stages.
    const startTurn = useCallback(() => {
        newTurn.current = true;
    }, []);

    const dismiss = useCallback(() => setVisible(false), []);

    useEffect(() => {
        if (!visible) return;
        const timer = window.setTimeout(() => setVisible(false), hideAfterMs);
        return () => window.clearTimeout(timer);
    }, [visible, traces, hideAfterMs]);

    return { traces: visible ? traces : [], add, startTurn, dismiss };
}
