import { Check, ChevronDown, Search, User, X } from "lucide-react";
import { useState, useRef, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { AVATAR_GENDER } from "@/lib/avatarCatalog";
import { useOverlay } from "@/hooks/useOverlay";

type PhotoAvatarGalleryProps = {
    characters: string[];
    selected: string;
    onSelect: (character: string) => void;
};

// Microsoft Learn's standard avatar previews use a different suffix for some characters.
const AVATAR_IMAGE_SUFFIX = new Set(["amira", "anika", "farhan", "faris", "hyejin", "imran", "liwei", "rahul", "ren", "riya", "sakura", "zayd"]);
const AVATAR_IMAGE_BASE = "https://learn.microsoft.com/azure/ai-services/speech-service/text-to-speech-avatar/media";

const GRADIENTS = [
    "from-rose-400 to-pink-500",
    "from-amber-400 to-orange-500",
    "from-emerald-400 to-teal-500",
    "from-sky-400 to-blue-500",
    "from-violet-400 to-purple-500",
    "from-fuchsia-400 to-pink-500",
    "from-lime-400 to-green-500",
    "from-cyan-400 to-blue-500",
    "from-indigo-400 to-purple-500",
    "from-yellow-400 to-amber-500",
];

function gradientFor(name: string): string {
    const code = name.toLowerCase().charCodeAt(0) - 97;
    return GRADIENTS[((code % GRADIENTS.length) + GRADIENTS.length) % GRADIENTS.length];
}

function AvatarTile({ name, size = "md", selected = false }: { name: string; size?: "sm" | "md" | "lg"; selected?: boolean }) {
    const [imageFailed, setImageFailed] = useState(false);
    const imageName = name.toLowerCase();
    const imageUrl = `${AVATAR_IMAGE_BASE}/${imageName}${AVATAR_IMAGE_SUFFIX.has(imageName) ? "-avatar" : ""}.png`;
    const gender = AVATAR_GENDER[name] ?? "f";
    const initial = name.charAt(0).toUpperCase();
    const dims =
        size === "lg" ? "h-16 w-16 text-2xl" :
        size === "md" ? "h-12 w-12 text-lg" :
                        "h-9 w-9 text-sm";
    const grad = gradientFor(name);
    return (
        <div className="relative">
            <div
                className={`${dims} flex items-center justify-center rounded-full bg-gradient-to-br ${grad} font-semibold text-white shadow ${
                    selected ? "ring-2 ring-[var(--brand-primary)] ring-offset-2 ring-offset-background" : ""
                }`}
                aria-label={`${name} avatar`}
            >
                {!imageFailed ? (
                    <img
                        src={imageUrl}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() => setImageFailed(true)}
                        className="h-full w-full rounded-full object-cover object-top"
                    />
                ) : initial}
            </div>
            <span
                className={`absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold text-white shadow ${
                    gender === "m" ? "bg-blue-500" : "bg-pink-500"
                }`}
                title={gender === "m" ? "Male" : "Female"}
            >
                {gender === "m" ? "♂" : "♀"}
            </span>
        </div>
    );
}

export function PhotoAvatarGallery({ characters, selected, onSelect }: PhotoAvatarGalleryProps) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    useOverlay(open, "popover", () => setOpen(false));
    const [query, setQuery] = useState("");
    const [filter, setFilter] = useState<"all" | "f" | "m">("all");
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("mousedown", handler);
        return () => document.removeEventListener("mousedown", handler);
    }, []);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return characters.filter(c => {
            if (filter !== "all" && (AVATAR_GENDER[c] ?? "f") !== filter) return false;
            if (q && !c.toLowerCase().includes(q)) return false;
            return true;
        });
    }, [characters, query, filter]);

    return (
        <div className="relative w-full" ref={ref}>
            {/* Selected preview button */}
            <button
                type="button"
                onClick={() => setOpen(o => !o)}
                aria-haspopup="dialog"
                aria-expanded={open}
                className="flex w-full items-center gap-3 rounded-xl border border-border bg-card px-3 py-2 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted"
            >
                {selected ? (
                    <AvatarTile key={selected} name={selected} size="sm" />
                ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
                        <User className="h-6 w-6" />
                    </div>
                )}
                <span className="min-w-0 flex-1 truncate capitalize">{selected || t("voice.avatarCharacterLabel")}</span>
                <ChevronDown className={`h-4 w-4 ${open ? "rotate-180" : ""}`} />
            </button>

            {/* Gallery panel */}
            {open && (
                <div
                    role="dialog"
                    aria-label="Photo avatar gallery"
                    className="mt-2 w-full rounded-xl border border-border bg-card p-3"
                >
                    {/* Search + close */}
                    <div className="mb-2 flex items-center gap-2">
                        <div className="relative min-w-0 flex-1">
                            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                            <input
                                autoFocus
                                type="text"
                                value={query}
                                onChange={e => setQuery(e.target.value)}
                                placeholder={t("avatar.searchPlaceholder", { defaultValue: "Rechercher..." })}
                                className="w-full rounded-lg border border-border bg-background py-1.5 pl-7 pr-2 text-xs text-foreground placeholder-muted-foreground focus:border-[var(--brand-primary)] focus:outline-none"
                            />
                        </div>
                        <button
                            onClick={() => setOpen(false)}
                            className="rounded-full p-1 text-muted-foreground hover:bg-muted"
                            aria-label="Close"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>

                    {/* Gender filter chips */}
                    <div className="mb-2 flex flex-wrap gap-1">
                        {([
                            ["all", t("avatar.all", { defaultValue: "Tous" }), filtered.length === characters.length ? characters.length : characters.length],
                            ["f", "♀", characters.filter(c => (AVATAR_GENDER[c] ?? "f") === "f").length],
                            ["m", "♂", characters.filter(c => AVATAR_GENDER[c] === "m").length],
                        ] as const).map(([val, label, count]) => (
                            <button
                                key={val}
                                onClick={() => setFilter(val as "all" | "f" | "m")}
                                className={`rounded-full px-3 py-1 text-[10px] font-medium transition-colors ${
                                    filter === val
                                        ? "bg-[var(--brand-primary)] text-white"
                                        : "bg-muted text-muted-foreground hover:bg-muted/70"
                                }`}
                            >
                                {label} <span className="opacity-70">({count})</span>
                            </button>
                        ))}
                    </div>

                    {/* Grid */}
                    <div className="grid max-h-72 grid-cols-[repeat(auto-fit,minmax(4rem,1fr))] gap-2 overflow-y-auto pr-1">
                        {filtered.length === 0 ? (
                            <div className="col-span-full py-8 text-center text-xs text-muted-foreground">
                                {t("avatar.noResults", { defaultValue: "Aucun avatar trouvé" })}
                            </div>
                        ) : (
                            filtered.map(name => (
                                <button
                                    key={name}
                                    type="button"
                                    onClick={() => {
                                        onSelect(name);
                                        setOpen(false);
                                    }}
                                    className={`group flex flex-col items-center gap-1 rounded-lg p-2 transition-all hover:bg-muted ${
                                        name === selected ? "bg-[var(--brand-primary)]/10" : ""
                                    }`}
                                    aria-pressed={name === selected}
                                >
                                    <div className="relative">
                                        <AvatarTile name={name} size="md" selected={name === selected} />
                                        {name === selected && (
                                            <Check className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-[var(--brand-primary)] p-0.5 text-white shadow" />
                                        )}
                                    </div>
                                    <span className={`max-w-full truncate text-[10px] ${name === selected ? "font-medium text-[var(--brand-primary)]" : "text-foreground"}`}>
                                        {name}
                                    </span>
                                </button>
                            ))
                        )}
                    </div>

                    {/* Footer info */}
                    <div className="mt-2 border-t border-border pt-2 text-center text-[10px] text-muted-foreground">
                        {filtered.length} / {characters.length} · {t("avatar.galleryHint", { defaultValue: "Photoréaliste Azure Speech" })}
                    </div>
                </div>
            )}
        </div>
    );
}
