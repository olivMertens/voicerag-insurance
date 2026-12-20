import { useRef } from "react";
import { Recorder } from "@/components/audio/recorder";

const BUFFER_SIZE = 2400; // 50ms at 24kHz (was 4800/100ms)

type Parameters = {
    onAudioRecorded: (base64: string) => void;
};

// Chunk-based base64 encoding — avoids spread operator stack overflow on large buffers
function fastBase64(bytes: Uint8Array): string {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 1024) {
        binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, Math.min(i + 1024, bytes.length))));
    }
    return btoa(binary);
}

export default function useAudioRecorder({ onAudioRecorded }: Parameters) {
    const audioRecorder = useRef<Recorder | undefined>(undefined);

    let buffer = new Uint8Array();

    const appendToBuffer = (newData: Uint8Array) => {
        const newBuffer = new Uint8Array(buffer.length + newData.length);
        newBuffer.set(buffer);
        newBuffer.set(newData, buffer.length);
        buffer = newBuffer;
    };

    const handleAudioData = (data: Iterable<number>) => {
        const uint8Array = new Uint8Array(data);
        appendToBuffer(uint8Array);

        if (buffer.length >= BUFFER_SIZE) {
            const toSend = new Uint8Array(buffer.slice(0, BUFFER_SIZE));
            buffer = new Uint8Array(buffer.slice(BUFFER_SIZE));

            const base64 = fastBase64(toSend);

            onAudioRecorded(base64);
        }
    };

    const start = async () => {
        if (audioRecorder.current) return false;
        const recorder = new Recorder(handleAudioData);
        audioRecorder.current = recorder;
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (audioRecorder.current !== recorder) {
                stream.getTracks().forEach(track => track.stop());
                return false;
            }
            await recorder.start(stream);
            return audioRecorder.current === recorder;
        } catch (error) {
            if (audioRecorder.current !== recorder) return false;
            audioRecorder.current = undefined;
            throw error;
        }
    };

    const stop = async () => {
        const recorder = audioRecorder.current;
        audioRecorder.current = undefined;
        await recorder?.stop();
    };

    return { start, stop };
}
