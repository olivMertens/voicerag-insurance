import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Clock, FileText, Target, AlertCircle, CheckCircle, XCircle, Maximize2, Minimize2 } from "lucide-react";
import { useOverlay } from "@/hooks/useOverlay";

interface EnhancedGroundingSource {
    chunk_id: string;
    title: string;
    chunk: string;
    category: string;
    excerpt: string;
    word_count: number;
    relevance: "high" | "medium" | "low";
}

interface GroundingInfo {
    total_sources: number;
    requested_sources: number;
    found_sources: number;
    missing_sources: string[];
    confidence_level: "high" | "medium" | "low";
    summary: string;
    status: "success" | "not_found" | "error" | "no_sources";
    categories: string[];
    total_words: number;
    timestamp: number;
    error_details?: string;
}

interface EnhancedGroundingDisplayProps {
    sources: EnhancedGroundingSource[];
    grounding_info: GroundingInfo;
    isVisible: boolean;
    onToggle: () => void;
}

const getConfidenceColor = (level: string) => {
    switch (level) {
        case "high":
            return "text-green-400 bg-green-500/20";
        case "medium":
            return "text-yellow-400 bg-yellow-500/20";
        case "low":
            return "text-red-400 bg-red-500/20";
        default:
            return "text-muted-foreground bg-muted";
    }
};

const getRelevanceIcon = (relevance: string) => {
    switch (relevance) {
        case "high":
            return <Target className="h-4 w-4 text-green-400" />;
        case "medium":
            return <FileText className="h-4 w-4 text-yellow-400" />;
        case "low":
            return <Clock className="h-4 w-4 text-muted-foreground" />;
        default:
            return <FileText className="h-4 w-4" />;
    }
};

const getStatusIcon = (status: string) => {
    switch (status) {
        case "success":
            return <CheckCircle className="h-5 w-5 text-green-400" />;
        case "error":
            return <XCircle className="h-5 w-5 text-red-400" />;
        case "not_found":
            return <AlertCircle className="h-5 w-5 text-yellow-400" />;
        default:
            return <FileText className="h-5 w-5 text-muted-foreground" />;
    }
};

export function EnhancedGroundingDisplay({ sources, grounding_info, isVisible, onToggle }: EnhancedGroundingDisplayProps) {
    const [expanded, setExpanded] = useState(false);
    const { isFront } = useOverlay(isVisible, "window", onToggle);
    if (!isVisible) return null;

    const formatTimestamp = (timestamp: number) => {
        return new Date(timestamp * 1000).toLocaleTimeString();
    };

    const panelWidth = expanded ? "w-full md:w-[480px] xl:w-[720px]" : "w-full md:w-[480px]";

    return (
        <AnimatePresence>
            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className={`glass-card flex max-h-[calc(50svh-1rem)] flex-col overflow-hidden rounded-xl shadow-2xl transition-all duration-300 xl:max-h-[60svh] ${panelWidth} ${isFront ? "" : "max-md:hidden"}`}
            >
                {/* Header */}
                <div className="bg-gradient-to-r from-blue-600 to-blue-500 p-4">
                    <div className="flex items-center justify-between">
                        <div className="flex min-w-0 items-center gap-2">
                            {getStatusIcon(grounding_info.status)}
                            <h3 className="truncate font-semibold text-white">Sources référencées</h3>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                            <Badge className={`${getConfidenceColor(grounding_info.confidence_level)} text-xs`}>
                                {grounding_info.confidence_level} confiance
                            </Badge>
                            <button
                                onClick={() => setExpanded(e => !e)}
                                className="rounded p-1 text-white/80 transition-colors hover:bg-white/20 hover:text-white"
                                title={expanded ? "Réduire" : "Agrandir"}
                            >
                                {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                            </button>
                            <button onClick={onToggle} className="rounded p-1 text-white/80 transition-colors hover:bg-white/20 hover:text-white">
                                ×
                            </button>
                        </div>
                    </div>

                    {/* Summary */}
                    {grounding_info.summary && <p className="mt-2 text-sm leading-relaxed text-white/90">{grounding_info.summary}</p>}
                </div>

                {/* Stats Overview */}
                <div className="border-b border-border bg-muted p-3">
                    <div className="grid grid-cols-3 gap-4 text-center">
                        <div>
                            <div className="text-lg font-bold text-blue-400">{grounding_info.found_sources}</div>
                            <div className="text-xs text-muted-foreground">Sources trouvées</div>
                        </div>
                        <div>
                            <div className="text-lg font-bold text-blue-400">{grounding_info.categories.length}</div>
                            <div className="text-xs text-muted-foreground">Catégories</div>
                        </div>
                        <div>
                            <div className="text-lg font-bold text-green-400">{grounding_info.total_words}</div>
                            <div className="text-xs text-muted-foreground">Mots total</div>
                        </div>
                    </div>
                </div>

                {/* Sources List */}
                <div className="min-h-0 flex-1 overflow-y-auto">
                    {sources.length > 0 ? (
                        <div className="space-y-3 p-4">
                            {sources.map((source, index) => (
                                <motion.div
                                    key={source.chunk_id}
                                    initial={{ opacity: 0, x: -20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    transition={{ delay: index * 0.1 }}
                                    className="glass-card rounded-lg p-3 transition-shadow hover:shadow-md"
                                >
                                    {/* Source Header */}
                                    <div className="mb-2 flex flex-wrap items-start gap-2">
                                        <div className="flex min-w-0 flex-1 items-center gap-2">
                                            {getRelevanceIcon(source.relevance)}
                                            <h4 className="line-clamp-2 text-sm font-medium text-foreground">{source.title || "Document sans titre"}</h4>
                                        </div>
                                        <div className="flex shrink-0 gap-1">
                                            <Badge variant="outline" className="text-xs">
                                                {source.category}
                                            </Badge>
                                            <Badge variant={source.relevance === "high" ? "default" : "secondary"} className="text-xs">
                                                {source.relevance}
                                            </Badge>
                                        </div>
                                    </div>

                                    {/* Source Content */}
                                    <p className="mb-2 break-words text-xs leading-relaxed text-muted-foreground">{source.excerpt}</p>

                                    {/* Source Metadata */}
                                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                                        <span>{source.word_count} mots</span>
                                        <span className="font-mono">ID: {source.chunk_id.substring(0, 8)}...</span>
                                    </div>
                                </motion.div>
                            ))}
                        </div>
                    ) : (
                        <div className="p-8 text-center text-muted-foreground">
                            <FileText className="mx-auto mb-3 h-12 w-12 opacity-50" />
                            <p className="text-sm">Aucune source trouvée</p>
                            {grounding_info.error_details && <p className="mt-2 text-xs text-red-600">{grounding_info.error_details}</p>}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="border-t border-border bg-muted px-4 py-2 text-center text-xs text-muted-foreground">
                    Mis à jour à {formatTimestamp(grounding_info.timestamp)}
                    {grounding_info.missing_sources.length > 0 && (
                        <div className="mt-1 text-yellow-600">⚠️ {grounding_info.missing_sources.length} source(s) non trouvée(s)</div>
                    )}
                </div>
            </motion.div>
        </AnimatePresence>
    );
}

// Badge component (if not already available)
const Badge: React.FC<{
    children: React.ReactNode;
    variant?: "default" | "secondary" | "outline";
    className?: string;
}> = ({ children, variant = "default", className = "" }) => {
    const baseClasses = "inline-flex items-center rounded-full px-2 py-1 text-xs font-medium";
    const variantClasses = {
        default: "bg-blue-500/20 text-blue-400",
        secondary: "bg-muted text-muted-foreground",
        outline: "border border-border text-foreground"
    };

    return <span className={`${baseClasses} ${variantClasses[variant]} ${className}`}>{children}</span>;
};
