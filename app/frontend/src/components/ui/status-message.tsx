import "./status-message.css";
import { useTranslation } from "react-i18next";

type Properties = {
    isRecording: boolean;
};

export default function StatusMessage({ isRecording }: Properties) {
    const { t } = useTranslation();
    if (!isRecording) {
        return <p className="whitespace-pre-line text-balance text-sm text-muted-foreground">{t("status.notRecordingMessage")}</p>;
    }

    return (
        <div role="status" className="flex items-center justify-center">
            <div className="relative mr-3 h-6 w-6 overflow-hidden">
                <div className="absolute inset-0 flex items-end justify-around">
                    {[...Array(4)].map((_, i) => (
                        <div
                            key={i}
                            className="h-full w-1 translate-y-full rounded-full bg-foreground opacity-90 drop-shadow-lg"
                            style={{
                                animation: `barHeight${(i % 3) + 1} 1s ease-in-out infinite`,
                                animationDelay: `${i * 0.1}s`
                            }}
                        />
                    ))}
                </div>
            </div>
            <p className="text-sm font-medium text-foreground">{t("status.conversationInProgress")}</p>
        </div>
    );
}
