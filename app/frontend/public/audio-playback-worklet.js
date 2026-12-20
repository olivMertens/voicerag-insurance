class AudioPlaybackWorklet extends AudioWorkletProcessor {
    constructor() {
        super();
        // Int16 chunks in arrival order; `offset` is the read position in the first one.
        // Azure streams audio several times faster than real time, so process() must
        // read in place instead of copying the whole queue every 128 samples.
        this.chunks = [];
        this.offset = 0;
        this.port.onmessage = this.handleMessage.bind(this);
    }

    handleMessage(event) {
        if (event.data === null) {
            this.chunks = [];
            this.offset = 0;
            return;
        }
        this.chunks.push(event.data);
    }

    process(inputs, outputs, parameters) {
        const channel = outputs[0][0];
        let written = 0;

        while (written < channel.length && this.chunks.length > 0) {
            const chunk = this.chunks[0];
            const count = Math.min(channel.length - written, chunk.length - this.offset);
            for (let i = 0; i < count; i++) {
                channel[written + i] = chunk[this.offset + i] / 32768;
            }
            written += count;
            this.offset += count;
            if (this.offset === chunk.length) {
                this.chunks.shift();
                this.offset = 0;
            }
        }
        channel.fill(0, written);

        return true;
    }
}

registerProcessor("audio-playback-worklet", AudioPlaybackWorklet);
