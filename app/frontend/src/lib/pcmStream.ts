/**
 * Reads streamed 16-bit little-endian PCM and hands over whole samples as they arrive.
 * Returns false when `isCurrent` turns false (the answer was interrupted); the stream is then cancelled.
 */
export async function readPcmStream(body: ReadableStream<Uint8Array>, onSamples: (samples: Int16Array) => Promise<void>, isCurrent: () => boolean) {
    const reader = body.getReader();
    // Network chunks can split a sample: an odd trailing byte waits for the next chunk.
    let carry: Uint8Array | null = null;
    for (;;) {
        const { done, value } = await reader.read();
        if (!isCurrent()) {
            await reader.cancel();
            return false;
        }
        if (done) return true;
        let bytes = value;
        if (carry) {
            bytes = new Uint8Array(carry.length + value.length);
            bytes.set(carry);
            bytes.set(value, carry.length);
        }
        const even = bytes.length - (bytes.length % 2);
        carry = even < bytes.length ? bytes.slice(even) : null;
        if (!even) continue;
        const samples = new Int16Array(even / 2);
        new Uint8Array(samples.buffer).set(bytes.subarray(0, even));
        await onSamples(samples);
    }
}

/** Wraps mono 16-bit PCM chunks in a WAV file. */
export function pcmToWav(chunks: Int16Array[], sampleRate: number) {
    const dataBytes = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
    const wav = new Uint8Array(44 + dataBytes);
    const view = new DataView(wav.buffer);
    const ascii = (offset: number, text: string) => [...text].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
    ascii(0, "RIFF");
    view.setUint32(4, 36 + dataBytes, true);
    ascii(8, "WAVE");
    ascii(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    ascii(36, "data");
    view.setUint32(40, dataBytes, true);
    let offset = 44;
    for (const chunk of chunks) {
        wav.set(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength), offset);
        offset += chunk.byteLength;
    }
    return wav;
}
