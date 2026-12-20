import { useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore } from "react";

/** Escape closes the highest rank first, then the most recently opened. Same order as the `z-*` scale in tailwind.config.js. */
const RANK = { toast: 0, drawer: 1, window: 2, popover: 3, modal: 4 } as const;

export type OverlayLayer = keyof typeof RANK;

type Entry = { key: string; order: number; layer: OverlayLayer; close: () => void };

let entries: Entry[] = [];
let counter = 0;
const listeners = new Set<() => void>();

const isInDock = (entry: Entry) => entry.layer === "toast" || entry.layer === "window";

const above = (a: Entry, b: Entry) => (RANK[a.layer] !== RANK[b.layer] ? RANK[a.layer] > RANK[b.layer] : a.order > b.order);

const front = (list: Entry[]) => list.reduce<Entry | undefined>((top, entry) => (!top || above(entry, top) ? entry : top), undefined);

const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    const top = front(entries);
    if (!top) return;
    event.preventDefault();
    top.close();
};

const publish = (next: Entry[]) => {
    const wasEmpty = entries.length === 0;
    entries = next;
    if (wasEmpty && next.length > 0) window.addEventListener("keydown", onKeyDown);
    if (!wasEmpty && next.length === 0) window.removeEventListener("keydown", onKeyDown);
    listeners.forEach(listener => listener());
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

/**
 * Registers a floating surface while `open`, so Escape closes the one on top and nothing underneath.
 * `isFront` tells a dock panel (`toast` or `window`) whether it is the one to show when the screen
 * only has room for a single panel: the newest window, or the toast when no window is open.
 */
export function useOverlay(open: boolean, layer: OverlayLayer, onClose: () => void) {
    const key = useId();
    const close = useRef(onClose);
    const snapshot = useSyncExternalStore(subscribe, () => entries);

    useEffect(() => {
        close.current = onClose;
    }, [onClose]);

    useLayoutEffect(() => {
        if (!open) return;
        publish([...entries, { key, order: counter++, layer, close: () => close.current() }]);
        return () => publish(entries.filter(entry => entry.key !== key));
    }, [open, layer, key]);

    return { isFront: front(snapshot.filter(isInDock))?.key === key };
}
