import { AlertTriangle, CalendarDays, CheckCircle2, MessageCircle, Phone, X, ArrowRightCircle } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import { useOverlay } from "@/hooks/useOverlay";

interface CallHistoryItem {
    date: string;
    type?: string;
    reason?: string;
    outcome?: string;
    agent?: string;
    duration?: string;
    notes?: string;

    // Compatibility with claim call history payloads from the API layer
    time?: string;
    summary?: string;
    decisions?: string[];
    next_actions?: string;
    call_id?: string;
}

interface CustomerInfo {
    name: string;
    first_name?: string;
    last_name?: string;
    policy_number?: string;
    customer_id?: string;
}

interface CallHistoryPopupProps {
    isVisible: boolean;
    onClose: () => void;
    customer: CustomerInfo;
    callHistory: CallHistoryItem[];
}

type Kind = "claim" | "info" | "emergency" | "other";

const kindOf = (type?: string): Kind => {
    const value = (type || "claim").toLowerCase();
    if (value.includes("claim") || value.includes("réclamation") || value.includes("sinistre")) return "claim";
    if (value.startsWith("info")) return "info";
    if (value.includes("urgence") || value.includes("emergency")) return "emergency";
    return "other";
};

const KIND_ICON = { claim: AlertTriangle, info: MessageCircle, emergency: Phone, other: Phone };

/** Customer card shown beside the conversation when the assistant recognizes a customer; it never blocks the demo. */
export function CallHistoryPopup({ isVisible, onClose, customer, callHistory }: CallHistoryPopupProps) {
    const { t, i18n } = useTranslation();
    const { isFront } = useOverlay(isVisible, "window", onClose);

    const name = customer.first_name && customer.last_name ? `${customer.first_name} ${customer.last_name}` : customer.name;
    const initials = name
        .split(/\s+/)
        .map(part => part[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();
    const formatDate = (value: string, time?: string) => {
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return value;
        const day = date.toLocaleDateString(i18n.language, { day: "numeric", month: "long", year: "numeric" });
        return time ? `${day}, ${time}` : day;
    };
    const nextAction = callHistory.find(call => call.next_actions)?.next_actions;

    return (
        <AnimatePresence>
            {isVisible && (
                <motion.aside
                    key="customer-card"
                    aria-label={t("customerCard.label", { defaultValue: "Customer recognized" })}
                    initial={{ opacity: 0, x: 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 24 }}
                    transition={{ type: "spring", damping: 28, stiffness: 320 }}
                    className={`glass-card flex max-h-[calc(50svh-1rem)] w-full flex-col overflow-hidden rounded-2xl text-left text-foreground shadow-xl md:w-[22rem] xl:max-h-[60svh] ${isFront ? "" : "max-md:hidden"}`}
                >
                    <header className="flex items-center gap-3 border-b border-border p-4">
                        <div
                            aria-hidden="true"
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--brand-primary)] text-sm font-semibold text-white"
                        >
                            {initials}
                        </div>
                        <div className="min-w-0 flex-1">
                            <p className="text-xs text-[var(--brand-primary)]">{t("customerCard.recognized", { defaultValue: "Customer recognized" })}</p>
                            <h2 className="truncate text-base font-semibold">{name}</h2>
                            {customer.policy_number && (
                                <p className="truncate text-xs text-muted-foreground">
                                    {t("customerCard.policy", { defaultValue: "Policy {{number}}", number: customer.policy_number })}
                                </p>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
                            aria-label={t("customerCard.close", { defaultValue: "Close" })}
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </header>

                    {nextAction && (
                        <p className="bg-[var(--brand-primary)]/10 flex gap-2 border-b border-border px-4 py-3 text-sm">
                            <ArrowRightCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
                            <span>
                                <span className="font-medium">{t("customerCard.nextAction", { defaultValue: "Next step" })}</span> {nextAction}
                            </span>
                        </p>
                    )}

                    <div className="min-h-0 flex-1 overflow-y-auto p-4">
                        <h3 className="mb-3 text-sm font-medium text-muted-foreground">
                            {t("customerCard.history", { count: callHistory.length, defaultValue: "{{count}} previous contacts" })}
                        </h3>
                        {callHistory.length === 0 ? (
                            <p className="text-sm text-muted-foreground">
                                {t("customerCard.firstContact", { defaultValue: "First contact with this customer." })}
                            </p>
                        ) : (
                            <ol className="space-y-4 border-l border-border pl-4">
                                {callHistory.map((call, index) => {
                                    const kind = kindOf(call.type);
                                    const Icon = KIND_ICON[kind];
                                    const outcome = call.outcome || call.decisions?.[0];
                                    const extraDecisions = call.decisions?.slice(call.outcome ? 0 : 1) ?? [];
                                    return (
                                        <li key={call.call_id ?? index} className="relative">
                                            <span
                                                aria-hidden="true"
                                                className={`absolute -left-[1.6rem] top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-card ring-1 ring-border ${
                                                    kind === "claim" || kind === "emergency" ? "text-[var(--brand-accent)]" : "text-[var(--brand-primary)]"
                                                }`}
                                            >
                                                <Icon className="h-3 w-3" />
                                            </span>
                                            <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                                                <span className="font-medium text-foreground">
                                                    {t(`customerCard.kind.${kind}`, { defaultValue: call.type || kind })}
                                                </span>
                                                <span className="inline-flex items-center gap-1">
                                                    <CalendarDays aria-hidden="true" className="h-3 w-3" />
                                                    {formatDate(call.date, call.time)}
                                                </span>
                                                {call.duration && <span>{call.duration}</span>}
                                            </p>
                                            <p className="mt-1 text-sm leading-relaxed">{call.reason || call.summary}</p>
                                            {outcome && (
                                                <p className="mt-1 flex items-center gap-1.5 text-sm text-[var(--brand-primary)]">
                                                    <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                                                    {outcome}
                                                </p>
                                            )}
                                            {(extraDecisions.length > 0 || call.notes || call.agent) && (
                                                <p className="mt-1 text-xs text-muted-foreground">
                                                    {[
                                                        call.notes,
                                                        ...extraDecisions,
                                                        call.agent && t("customerCard.agent", { defaultValue: "Advisor: {{name}}", name: call.agent })
                                                    ]
                                                        .filter(Boolean)
                                                        .join(". ")}
                                                </p>
                                            )}
                                        </li>
                                    );
                                })}
                            </ol>
                        )}
                    </div>
                </motion.aside>
            )}
        </AnimatePresence>
    );
}
