import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

type Props = {
    children: ReactNode;
    /** Hide the dock below `lg` while the transcript drawer is open: both would compete for the same width. */
    hideBelowLg?: boolean;
};

const KEEP_VISIBLE = "[data-keep-visible]";
const OPEN_SHEETS = "[data-sheet=open]";

type Box = { left: number; right: number; top: number; bottom: number };

const clip = (box: Box, within: Box): Box => ({
    left: Math.max(box.left, within.left),
    right: Math.min(box.right, within.right),
    top: Math.max(box.top, within.top),
    bottom: Math.min(box.bottom, within.bottom)
});

/**
 * One column for every floating panel on the right (customer card, telemetry, sources, debug, latency).
 * Panels stack bottom-up and keep their own size; when they do not all fit, the dock scrolls (and
 * jumps to the newest panel) instead of squeezing or covering them. Below `xl` it is a bottom sheet
 * capped at 50% of the screen, and below `md` it shows one panel at a time (see `useOverlay`); from
 * `md` it sits right of the icon rail; from `lg` it leaves 32rem on the left free for the transcript
 * drawer; from `xl` it is a full-height column.
 *
 * Below `xl` the page gets room for the dock at its bottom (`--dock-inset`) and scrolls so that the
 * element marked `data-keep-visible` (the microphone, or the text field) is never under a panel. On
 * a phone the transcript drawer (`data-sheet="open"`) is kept clear of it the same way.
 */
export function OverlayDock({ children, hideBelowLg = false }: Props) {
    const dock = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const element = dock.current;
        if (!element) return;
        const root = document.documentElement;
        const narrow = window.matchMedia("(max-width: 1279px)");
        const phone = window.matchMedia("(max-width: 767px)");

        const keepMicVisible = () => {
            const blockers: Box[] = [];
            if (narrow.matches && element.offsetHeight > 0) {
                const dockBox = element.getBoundingClientRect();
                for (const panel of Array.from(element.children)) {
                    if (getComputedStyle(panel).display !== "none") blockers.push(clip(panel.getBoundingClientRect(), dockBox));
                }
            }
            if (phone.matches) {
                for (const sheet of Array.from(document.querySelectorAll(OPEN_SHEETS))) {
                    const { top, bottom } = sheet.getBoundingClientRect();
                    blockers.push({ left: 0, right: window.innerWidth, top, bottom });
                }
            }
            const highest = Math.min(...blockers.map(box => box.top));
            root.style.setProperty("--dock-inset", blockers.length > 0 ? `${Math.max(window.innerHeight - highest, 0) + 8}px` : "0px");

            const keep = document.querySelector(KEEP_VISIBLE)?.getBoundingClientRect();
            if (!keep) return;
            const covering = blockers.filter(box => box.left < keep.right && box.right > keep.left && box.top < keep.bottom && box.bottom > keep.top);
            if (covering.length === 0) return;
            const needed = keep.bottom - Math.min(...covering.map(box => box.top)) + 8;
            window.scrollBy({ top: Math.min(needed, Math.max(keep.top - 8, 0)) });
        };

        const changed = new MutationObserver(records => {
            if (records.some(record => record.target === element && record.type === "childList")) element.scrollTop = element.scrollHeight;
            keepMicVisible();
        });
        changed.observe(element, { childList: true, attributes: true, attributeFilter: ["class"] });
        const sheets = new MutationObserver(keepMicVisible);
        sheets.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-sheet"] });
        const resized = new ResizeObserver(keepMicVisible);
        resized.observe(element);
        window.addEventListener("resize", keepMicVisible);
        keepMicVisible();

        return () => {
            changed.disconnect();
            sheets.disconnect();
            resized.disconnect();
            window.removeEventListener("resize", keepMicVisible);
            root.style.removeProperty("--dock-inset");
        };
    }, []);

    return (
        <div
            ref={dock}
            data-overlay-dock
            className={`pointer-events-none fixed inset-x-0 bottom-0 z-dock flex max-h-[50svh] flex-col gap-2 overflow-y-auto overscroll-contain p-2 empty:hidden md:bottom-2 md:left-24 md:right-2 md:items-end md:gap-3 lg:left-auto lg:max-w-[calc(100vw-32rem)] xl:max-h-[calc(100svh-1rem)] [&>*:first-child]:mt-auto [&>*]:pointer-events-auto [&>*]:max-w-full [&>*]:shrink-0 ${
                hideBelowLg ? "max-lg:hidden" : ""
            }`}
        >
            {children}
        </div>
    );
}
