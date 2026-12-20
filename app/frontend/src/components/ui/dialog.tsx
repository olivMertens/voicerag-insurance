import * as React from "react";
import { cn } from "@/lib/utils";
import { useOverlay } from "@/hooks/useOverlay";

interface DialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    children: React.ReactNode;
}

const Dialog: React.FC<DialogProps> = ({ open, onOpenChange, children }) => {
    useOverlay(open, "modal", () => onOpenChange(false));

    React.useEffect(() => {
        if (!open) return;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.body.style.overflow = previousOverflow;
        };
    }, [open]);

    if (!open) return null;

    return (
        <div className="fixed inset-0 z-modal" role="dialog" aria-modal="true">
            <div className="fixed inset-0 bg-black/80 backdrop-blur-sm" onClick={() => onOpenChange(false)} />
            {children}
        </div>
    );
};

interface DialogContentProps {
    className?: string;
    children: React.ReactNode;
}

const DialogContent: React.FC<DialogContentProps> = ({ className, children }) => (
    <div
        className={cn(
            "fixed left-[50%] top-[50%] grid max-h-[90vh] w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 overflow-hidden rounded-lg border border-border bg-card p-6 shadow-lg",
            className
        )}
    >
        {children}
    </div>
);

const DialogHeader: React.FC<{ className?: string; children: React.ReactNode }> = ({ className, children }) => (
    <div className={cn("flex flex-col space-y-1.5 text-center sm:text-left", className)}>{children}</div>
);

const DialogTitle: React.FC<{ className?: string; children: React.ReactNode }> = ({ className, children }) => (
    <h2 className={cn("text-lg font-semibold leading-none tracking-tight", className)}>{children}</h2>
);

export { Dialog, DialogContent, DialogHeader, DialogTitle };
