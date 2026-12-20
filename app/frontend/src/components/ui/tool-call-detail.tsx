import React, { useState } from "react";
import { ChevronDown, ChevronRight, Copy, Eye, EyeOff } from "lucide-react";

interface ToolCallDetailProps {
    call: {
        id: string;
        tool_name: string;
        args: Record<string, any>;
        response_preview?: string;
        timestamp: number;
        duration?: number;
        status: string;
    };
}

export const ToolCallDetail: React.FC<ToolCallDetailProps> = ({ call }) => {
    const [isExpanded, setIsExpanded] = useState(false);
    const [showResponse, setShowResponse] = useState(false);

    const formatTimestamp = (timestamp: number) => {
        return new Date(timestamp * 1000).toLocaleTimeString();
    };

    const copyToClipboard = (text: string) => {
        navigator.clipboard.writeText(text);
    };

    const formatArgs = (args: Record<string, any>) => {
        return JSON.stringify(args, null, 2);
    };

    return (
        <div className="glass-dark rounded-lg border-l-4 border-blue-500/50 p-3">
            {/* Header */}
            <div className="mb-2 flex items-center justify-between">
                <button
                    onClick={() => setIsExpanded(!isExpanded)}
                    className="flex items-center gap-2 text-sm font-medium text-white transition-colors hover:text-blue-400"
                >
                    {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    <span className="rounded bg-blue-600 px-2 py-1 font-mono text-xs text-white">{call.tool_name}</span>
                </button>

                <div className="flex items-center gap-2 text-xs text-white/60">
                    <span>{formatTimestamp(call.timestamp)}</span>
                    {call.duration && <span className="rounded bg-emerald-600 px-2 py-1 text-white">{(call.duration * 1000).toFixed(0)}ms</span>}
                    <span
                        className={`rounded px-2 py-1 ${
                            call.status === "completed"
                                ? "bg-emerald-600 text-white"
                                : call.status === "running"
                                  ? "bg-amber-500 text-white"
                                  : "bg-red-600 text-white"
                        }`}
                    >
                        {call.status}
                    </span>
                </div>
            </div>

            {/* Expanded Content */}
            {isExpanded && (
                <div className="mt-3 space-y-3 border-t border-border pt-3">
                    {/* Input Arguments */}
                    <div>
                        <div className="mb-2 flex items-center justify-between">
                            <h5 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Input Arguments</h5>
                            <button onClick={() => copyToClipboard(formatArgs(call.args))} className="rounded p-1 hover:bg-muted" title="Copy arguments">
                                <Copy className="h-3 w-3 text-muted-foreground" />
                            </button>
                        </div>
                        <div className="max-h-32 overflow-auto rounded bg-muted p-2 font-mono text-xs text-green-600">
                            <pre>{formatArgs(call.args)}</pre>
                        </div>
                    </div>

                    {/* Response */}
                    {call.response_preview && (
                        <div>
                            <div className="mb-2 flex items-center justify-between">
                                <h5 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Response</h5>
                                <div className="flex items-center gap-1">
                                    <button
                                        onClick={() => setShowResponse(!showResponse)}
                                        className="rounded p-1 hover:bg-muted"
                                        title={showResponse ? "Hide response" : "Show response"}
                                    >
                                        {showResponse ? (
                                            <EyeOff className="h-3 w-3 text-muted-foreground" />
                                        ) : (
                                            <Eye className="h-3 w-3 text-muted-foreground" />
                                        )}
                                    </button>
                                    <button
                                        onClick={() => copyToClipboard(call.response_preview || "")}
                                        className="rounded p-1 hover:bg-muted"
                                        title="Copy response"
                                    >
                                        <Copy className="h-3 w-3 text-muted-foreground" />
                                    </button>
                                </div>
                            </div>

                            {showResponse && (
                                <div className="max-h-32 overflow-auto rounded bg-muted p-2 font-mono text-xs text-blue-600">
                                    <pre>{call.response_preview}</pre>
                                </div>
                            )}

                            {!showResponse && (
                                <div className="rounded bg-muted p-2 text-xs italic text-muted-foreground">Click the eye icon to view response content</div>
                            )}
                        </div>
                    )}

                    {/* Trace Info */}
                    <div className="flex items-center justify-between text-xs text-white/50">
                        <span>Trace ID: {call.id}</span>
                        <span>Tool Execution</span>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ToolCallDetail;
