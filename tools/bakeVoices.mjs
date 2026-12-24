/**
 * tools/bakeVoices.mjs: bakes people's street talk and small talk ahead of time (js/game/streetTalk.js, npcSmallTalk.js),
 * so the voices are there the moment a line is said instead of being made while you wait. Every line people say, in every
 * voice people can have (js/game/tts.js TTS_VOICES); every line you say, in Kaj's. Pieced the way the game asks for them
 * (npcVoice.js speakable, tts.js splitLine) and named the way the server looks for them (kokoroTts.js cacheKey), as MP3s
 * in .cache/tts/. Kitten's voices and Kokoro's are made side by side, one worker each (kokoroWorker.mjs). Resumable: what's
 * there is skipped. Needs ffmpeg. Run it on the live server too (or copy .cache/tts over).
 *
 *   node tools/bakeVoices.mjs [--dry] [--only=kitten|kokoro]
 */
import { Worker } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOPICS, DRIVER_TOPICS, YOU, THEY } from '../js/game/streetTalk.js';
import { SMALL_TALK } from '../js/game/npcSmallTalk.js';
import { WM_TALK } from '../js/game/walmart/walmartTalk.js';
import { TTS_VOICES, ttsVoiceFor, splitLine, KAJ_SEED } from '../js/game/tts.js';
import { speakable } from '../js/game/npcVoice.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tts = createRequire(import.meta.url)(path.join(ROOT, 'kokoroTts.js'));
const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').slice(7) || null;
const VOICE = (args.find((a) => a.startsWith('--voice=')) || '').slice(8) || null;      // (just this one: --voice=Leo is Kaj)

const strings = (v, out) => { if (typeof v === 'string') out.push(v); else if (Array.isArray(v)) v.forEach((x) => strings(x, out)); else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out)); return out; };
const theirs = strings(THEY, []), yours = strings(YOU, []);
for (const t of [...Object.values(TOPICS), ...Object.values(DRIVER_TOPICS)]) { strings([t.tough, t.normal, t.timid], theirs); strings([t.you, t.press, t.sorry], yours); }
strings(WM_TALK.you, yours); strings([WM_TALK.worker, WM_TALK.shopper], theirs);   // (Walmart's people: walmartTalk.js)
for (const [open, ...answers] of SMALL_TALK) { theirs.push(open); for (const [say, reply] of answers) { yours.push(say); theirs.push(reply); } }
/** The pieces the game asks for, as the server sees them. */
const pieces = (lines) => [...new Set(lines.flatMap((l) => splitLine(speakable(l)).map(tts.normText)).filter(Boolean))];

const jobs = { kitten: [], kokoro: [] };
const add = (texts, voice, speed) => {
    const engine = tts.engineOf(voice);
    if (ONLY && engine !== ONLY) return;
    if (VOICE && voice !== VOICE) return;
    for (const text of texts) {
        const key = tts.cacheKey(text, voice, tts.normSpeed(speed));
        if (fs.existsSync(path.join(tts.CACHE_DIR, key + '.mp3')) || fs.existsSync(path.join(tts.CACHE_DIR, key + '.wav'))) continue;
        jobs[engine].push({ text, voice, speed: tts.normSpeed(speed), key });
    }
};
const theirPieces = pieces(theirs), yourPieces = pieces(yours);
for (const voice of [...TTS_VOICES.f, ...TTS_VOICES.m]) add(theirPieces, voice, 1);
const kaj = ttsVoiceFor(KAJ_SEED, false);
add(yourPieces, kaj.voice, kaj.speed);
console.log(`${theirPieces.length} pieces people say x ${TTS_VOICES.f.length + TTS_VOICES.m.length} voices, ${yourPieces.length} Kaj says (${kaj.voice}); ` +
    `to make: ${jobs.kitten.length} Kitten, ${jobs.kokoro.length} Kokoro`);
if (DRY) process.exit(0);
fs.mkdirSync(tts.CACHE_DIR, { recursive: true });

/** WAV -> MP3 (48 kbit/s mono: a few KB a line) next to where the server looks. */
function toMp3(wav, file) {
    return new Promise((resolve, reject) => {
        const tmp = file + '.part';
        const ff = spawn('ffmpeg', ['-loglevel', 'error', '-f', 'wav', '-i', 'pipe:0', '-ac', '1', '-b:a', '48k', '-f', 'mp3', '-y', tmp]);
        let err = '';
        ff.stderr.on('data', (d) => { err += d; });
        ff.on('error', reject);
        ff.on('close', (code) => { if (code) return reject(new Error(err || `ffmpeg ${code}`)); fs.renameSync(tmp, file); resolve(); });
        ff.stdin.end(wav);
    });
}

const t0 = Date.now();
let done = 0, failed = 0;
const total = jobs.kitten.length + jobs.kokoro.length;
function progress() {
    done++;
    if (done % 100 && done !== total) return;
    const s = (Date.now() - t0) / 1000, left = (s / done) * (total - done);
    console.log(`${done}/${total} (${failed} failed), ${(s / 60).toFixed(1)} min in, ~${(left / 60).toFixed(0)} min left`);
}

async function run(engine, list) {
    if (!list.length) return;
    const w = new Worker(path.join(ROOT, 'kokoroWorker.mjs'), { workerData: { engine } });
    const ready = await new Promise((resolve) => w.once('message', (m) => resolve(m)));
    if (ready.type !== 'ready') { console.error(`${engine}: ${ready.error}`); failed += list.length; return w.terminate(); }
    const writes = [];
    for (let i = 0; i < list.length; i++) {
        const j = list[i];
        const m = await new Promise((resolve) => { w.once('message', resolve); w.postMessage({ id: i, text: j.text, voice: j.voice, speed: j.speed }); });
        if (!m.wav) { failed++; console.warn(`${j.voice} "${j.text}": ${m.error}`); progress(); continue; }
        writes.push(toMp3(Buffer.from(m.wav.buffer, m.wav.byteOffset, m.wav.byteLength), path.join(tts.CACHE_DIR, j.key + '.mp3'))
            .catch((e) => { failed++; console.warn(`mp3 ${j.key}: ${e.message}`); }));
        if (writes.length > 8) await writes.shift();
        progress();
    }
    await Promise.all(writes);
    await w.terminate();
}

await Promise.all([run('kitten', jobs.kitten), run('kokoro', jobs.kokoro)]);
console.log(`done: ${total - failed} baked, ${failed} failed, ${((Date.now() - t0) / 60000).toFixed(1)} min`);
process.exit(failed ? 1 : 0);
