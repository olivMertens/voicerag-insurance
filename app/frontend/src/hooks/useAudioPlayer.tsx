import { useRef } from "react";

import { Player } from "@/components/audio/player";
import { base64ToBytes } from "@/lib/base64";

const SAMPLE_RATE = 24000;

export default function useAudioPlayer() {
    const audioPlayer = useRef<Player | undefined>(undefined);
    const initPromise = useRef<Promise<void> | undefined>(undefined);

    const reset = async () => {
        audioPlayer.current?.close();
        audioPlayer.current = new Player();
        initPromise.current = audioPlayer.current.init(SAMPLE_RATE);
        await initPromise.current;
    };

    /** Plays 24 kHz samples; the buffer is transferred to the worklet, so the caller must not reuse it. */
    const playPcm = async (samples: Int16Array) => {
        if (initPromise.current) {
            await initPromise.current;
            initPromise.current = undefined;
        }
        await audioPlayer.current?.play(samples);
    };

    const play = (base64Audio: string) => playPcm(new Int16Array(base64ToBytes(base64Audio).buffer));

    const stop = () => {
        audioPlayer.current?.stop();
    };

    const close = () => {
        audioPlayer.current?.close();
    };

    return { reset, play, playPcm, stop, close, sampleRate: SAMPLE_RATE };
}
