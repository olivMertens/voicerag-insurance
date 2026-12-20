export class Player {
    private playbackNode: AudioWorkletNode | null = null;
    private audioContext: AudioContext | null = null;

    async init(sampleRate: number) {
        this.audioContext = new AudioContext({ sampleRate, latencyHint: "interactive" });
        await this.audioContext.audioWorklet.addModule("audio-playback-worklet.js");

        this.playbackNode = new AudioWorkletNode(this.audioContext, "audio-playback-worklet");
        this.playbackNode.connect(this.audioContext.destination);
    }

    async play(buffer: Int16Array) {
        // Resume AudioContext on first play — browser autoplay policy suspends it until user gesture
        if (this.audioContext && this.audioContext.state === "suspended") {
            await this.audioContext.resume();
        }
        if (this.playbackNode) {
            // Transfer the samples instead of copying them; the caller does not reuse the buffer.
            this.playbackNode.port.postMessage(buffer, [buffer.buffer]);
        }
    }

    stop() {
        if (this.playbackNode) {
            this.playbackNode.port.postMessage(null);
        }
    }

    close() {
        this.stop();
        if (this.audioContext) {
            this.audioContext.close();
            this.audioContext = null;
        }
        this.playbackNode = null;
    }
}
