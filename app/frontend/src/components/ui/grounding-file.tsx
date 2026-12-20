import { File } from "lucide-react";

import { GroundingFile as GroundingFileType } from "@/types";

type Properties = {
    value: GroundingFileType;
    onClick: () => void;
};

export default function GroundingFile({ value, onClick }: Properties) {
    return (
        <button
            className="glass-button flex items-center gap-2 rounded-2xl px-4 py-2 text-sm font-medium text-foreground/90 transition-all duration-300 hover:text-foreground"
            onClick={onClick}
        >
            <File className="h-4 w-4" />
            {value.name}
        </button>
    );
}
