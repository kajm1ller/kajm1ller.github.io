/**
 * kokoroWorker.mjs: a speech model in its own thread (kokoroTts.js starts one per engine, tools/bakeVoices.mjs too) so a line
 * being made never holds up the game server. workerData.engine:
 *   'kitten'  Kitten TTS micro (kitten-tts-js; ~8x faster than it's spoken on the CPU; ~40 MB into ~/.cache/kitten-tts)
 *   'kokoro'  Kokoro-82M (kokoro-js, fp32; ~3x; ~330 MB into node_modules/@huggingface/transformers/.cache)
 * Loads the model once, then makes one line at a time: { id, text, voice, speed } -> { id, wav } (16-bit mono WAV, 24 kHz,
 * the silence at both ends trimmed) or { id, error }.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const ENGINE = (workerData && workerData.engine) || 'kitten';

async function loadKitten() {
    const ort = await import('onnxruntime-node');
    const { KittenTTS } = await import('kitten-tts-js');
    // shortcut: kitten-tts-js 0.1.2's from_pretrained asks onnxruntime-node for the wasm backend (it sees ort.env.wasm) and
    // fails, so the session is made here from its own loaders; go back to from_pretrained once that's fixed upstream
    const src = path.dirname(createRequire(import.meta.url).resolve('kitten-tts-js'));
    const { downloadModel } = await import(pathToFileURL(path.join(src, 'model-loader.js')).href);
    const { loadNpz } = await import(pathToFileURL(path.join(src, 'npz-loader.js')).href);
    const { modelBuffer, voicesBuffer, config } = await downloadModel('KittenML/kitten-tts-micro-0.8', {});
    const tts = new KittenTTS(await ort.InferenceSession.create(modelBuffer), await loadNpz(voicesBuffer), config);
    return { voices: tts.list_voices(), make: async (text, voice, speed) => { const o = await tts.generate(text, { voice, speed }); return [o.data, o.sampling_rate]; } };
}

async function loadKokoro() {
    const { KokoroTTS } = await import('kokoro-js');
    const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32', device: 'cpu' });
    return { voices: Object.keys(tts.voices), make: async (text, voice, speed) => { const o = await tts.generate(text, { voice, speed }); return [o.audio, o.sampling_rate]; } };
}

let tts = null;
try {
    tts = await (ENGINE === 'kokoro' ? loadKokoro() : loadKitten());
    parentPort.postMessage({ type: 'ready', voices: tts.voices });
} catch (e) {
    parentPort.postMessage({ type: 'failed', error: String((e && e.message) || e) });
}

/** Float samples -> a 16-bit WAV, with the quiet before and after the words cut to a few ms (it's heard sooner). */
function wav(samples, rate) {
    const th = 0.004, pad = Math.round(rate * 0.025);
    let a = 0, b = samples.length - 1;
    while (a < b && Math.abs(samples[a]) < th) a++;
    while (b > a && Math.abs(samples[b]) < th) b--;
    a = Math.max(0, a - pad); b = Math.min(samples.length - 1, b + pad * 3);
    const n = Math.max(0, b - a + 1), buf = Buffer.alloc(44 + n * 2);
    buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
    buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
    buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
    buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[a + i])) * 32767), 44 + i * 2);
    return buf;
}

parentPort.on('message', async ({ id, text, voice, speed }) => {
    if (!tts) return parentPort.postMessage({ id, error: 'no model' });
    try {
        const w = wav(...(await tts.make(text, voice, speed)));
        parentPort.postMessage({ id, wav: w }, [w.buffer]);
    } catch (e) {
        parentPort.postMessage({ id, error: String((e && e.message) || e) });
    }
});
