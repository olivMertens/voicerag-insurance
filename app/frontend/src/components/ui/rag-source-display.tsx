import React from "react";
import { Card } from "./card";

interface RagSource {
    id: string;
    content: string;
    title: string;
    category: string;
    excerpt: string;
}

interface RagSourceDisplayProps {
    sources: RagSource[];
    className?: string;
}

export const RagSourceDisplay: React.FC<RagSourceDisplayProps> = ({ sources, className = "" }) => {
    if (!sources || sources.length === 0) {
        return null;
    }

    return (
        <div className={`space-y-3 ${className}`}>
            <h4 className="mb-2 text-sm font-semibold text-foreground">📚 Sources consultées</h4>
            {sources.map((source, index) => (
                <Card key={`${source.id}-${index}`} className="border-blue-200/50 bg-blue-50/80 p-3 dark:border-blue-800/50 dark:bg-blue-950/20">
                    <div className="space-y-2">
                        {/* Category and Title */}
                        <div className="flex items-start justify-between gap-2">
                            <div>
                                {source.category && (
                                    <span className="mb-1 inline-block rounded-full bg-blue-100 px-2 py-1 text-xs font-medium text-blue-800 dark:bg-blue-900/50 dark:text-blue-200">
                                        {source.category}
                                    </span>
                                )}
                                {source.title && <h5 className="text-sm font-medium leading-tight text-foreground">{source.title}</h5>}
                            </div>
                            <span className="flex-shrink-0 text-xs text-muted-foreground">#{source.id}</span>
                        </div>

                        {/* Excerpt */}
                        <div className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{source.excerpt}</div>

                        {/* Expand button for full content if needed */}
                        {source.content.length > 200 && (
                            <button
                                className="text-xs font-medium text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-200"
                                onClick={() => {
                                    // Toggle full content display (could be implemented with state)
                                    console.log("Full content:", source.content);
                                }}
                            >
                                Voir le contenu complet →
                            </button>
                        )}
                    </div>
                </Card>
            ))}
        </div>
    );
};

export default RagSourceDisplay;
