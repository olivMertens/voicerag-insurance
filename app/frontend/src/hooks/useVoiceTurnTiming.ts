import { useCallback, useEffect, useRef } from "react";

import type { DebugTimingHook } from "@/hooks/useDebugTiming";
import type { ResponseDone } from "@/types";

type TurnEnd = "completed" | "error" | "cancelled";

/**
 * Follows one voice turn (user speech → final answer) in the debug timing panel.
 * Voice Live ends a turn with `extension.turn_complete` once tools have run;
 * Realtime ends it with the last `response.done` that has no pending tool.
 */
export function useVoiceTurnTiming(debugTiming: DebugTimingHook, { active, voiceLive }: { active: boolean; voiceLive: boolean }) {
    const { startPipeline, mark: markRun, endPipeline } = debugTiming;
    const pipelineRef = useRef<string | null>(null);
    const responseIdsRef = useRef(new Set<string>());

    const finish = useCallback(
        (stage: TurnEnd, label: string) => {
            const id = pipelineRef.current;
            if (!id) return;
            markRun(id, stage, label);
            endPipeline(id);
            pipelineRef.current = null;
            responseIdsRef.current.clear();
        },
        [markRun, endPipeline]
    );

    useEffect(() => {
        if (!active) finish("cancelled", "Voice session ended");
    }, [active, finish]);

    const start = () => {
        finish("cancelled", "Interrupted by a new utterance");
        const id = startPipeline("voice-response");
        pipelineRef.current = id;
        markRun(id, "speech-start", "User started speaking");
    };

    const mark = (stage: string, label: string, meta?: Record<string, unknown>) => {
        if (pipelineRef.current) markRun(pipelineRef.current, stage, label, meta);
    };

    /** Backend events that are not part of the typed Realtime callbacks. */
    const onServerMessage = (message: { type?: string; [key: string]: any }) => {
        if (message.type === "response.done" && message.response?.id && pipelineRef.current) {
            responseIdsRef.current.add(message.response.id);
        } else if (message.type === "extension.turn_complete" && voiceLive && responseIdsRef.current.has(message.response_id)) {
            finish(message.status === "completed" ? "completed" : "error", `Voice Live: ${message.status}`);
        } else if (message.type === "extension.debug_timing") {
            mark(message.stage, message.label, message.meta);
        }
    };

    const onResponseDone = ({ response }: ResponseDone) => {
        if (voiceLive || !pipelineRef.current) return;
        mark("response-done", "Model response complete");
        if (!response.status) finish("cancelled", "Realtime response status unavailable");
        else if (response.status !== "completed") finish("error", `Realtime: ${response.status}`);
        else if (!response.extension_tool_pending) finish("completed", "Realtime response complete");
    };

    return { start, finish, mark, onServerMessage, onResponseDone };
}
