import { useState } from "react";
import { GroundingFile, EnhancedToolResult } from "@/types";

interface RagSource {
    id: string;
    content: string;
    title: string;
    category: string;
    excerpt: string;
}

export function useGroundingState() {
    const [groundingFiles, setGroundingFiles] = useState<GroundingFile[]>([]);
    const [selectedFile, setSelectedFile] = useState<GroundingFile | null>(null);
    const [ragSources, setRagSources] = useState<RagSource[]>([]);
    const [enhancedGrounding, setEnhancedGrounding] = useState<EnhancedToolResult | null>(null);
    const [isGroundingVisible, setIsGroundingVisible] = useState(false);

    const clearGrounding = () => {
        setGroundingFiles([]);
        setSelectedFile(null);
        setRagSources([]);
        setEnhancedGrounding(null);
        setIsGroundingVisible(false);
    };

    return {
        groundingFiles,
        setGroundingFiles,
        selectedFile,
        setSelectedFile,
        ragSources,
        setRagSources,
        enhancedGrounding,
        setEnhancedGrounding,
        isGroundingVisible,
        setIsGroundingVisible,
        clearGrounding
    };
}
