/**
 * kokoroTts.js: everyone's voices in Kaj Simulator, made here (server.js /api/tts, js/game/tts.js on the other end).
 * Two engines, each in a worker (kokoroWorker.mjs), one line at a time: Kitten TTS micro (kitten-tts-js, ~8x faster than
 * it's spoken; its voices have capitalised names, Leo, Bruno...) and Kokoro-82M (kokoro-js, ~3x; af_heart, bm_george...).
 * Lines said to you go first, passing remarks after, and a line nobody's waiting for any more is never made. Every line is
 * kept (memory, and .cache/tts on disk: <key>.mp3 baked ahead by tools/bakeVoices.mjs, <key>.wav made here), so it's only
 * made once per voice and pace.
 *
 *   start()                       loads both models in the background (KAJSIM_TTS=0: never; KAJSIM_KOKORO=0: Kitten only)
 *   status()                      { ready, failed, loading, voices, queued, made, hits, kokoro }
 *   speak(text, voice, speed, { priority, isGone }) -> Promise<{ data: Buffer, type } | null>
 *   normText(text), normSpeed(speed), cacheKey(text, voice, speed)   (shared with the bake)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Worker } = require('worker_threads');

const CACHE_DIR = path.join(__dirname, '.cache', 'tts');
const MEM_MAX = 600;
const QUEUE_MAX = 24;
const JOB_TIMEOUT = 20000;

const normText = (t) => String(t || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
const normSpeed = (s) => Math.round(Math.max(0.8, Math.min(1.25, +s || 1)) * 20) / 20;
const cacheKey = (text, voice, speed) => crypto.createHash('sha1').update(`${voice}|${speed}|${text}`).digest('hex');
/** Which engine says it: Kokoro's voices are af_heart-style ids, Kitten's capitalised names. */
const engineOf = (voice) => (/^[ab][fm]_[a-z]+$/.test(voice) ? 'kokoro' : 'kitten');

const mem = new Map(), inflight = new Map(), stats = { made: 0, hits: 0, ms: 0 };
const engines = { kitten: makeEngine('kitten'), kokoro: makeEngine('kokoro') };
let jobId = 0;

function makeEngine(name) {
    return { name, worker: null, ready: false, failed: null, voices: [], queue: [], busy: null };
}

function start() {
    if (process.env.KAJSIM_TTS === '0') { engines.kitten.failed = engines.kokoro.failed = 'turned off'; return; }
    try { fs.mkdirSync(CACHE_DIR, { recursive: true }); } catch (e) { /* */ }
    startEngine(engines.kitten);
    if (process.env.KAJSIM_KOKORO === '0') engines.kokoro.failed = 'turned off';
    else startEngine(engines.kokoro);
}

function startEngine(E) {
    if (E.worker || E.failed) return;
    const t0 = Date.now();
    try { E.worker = new Worker(path.join(__dirname, 'kokoroWorker.mjs'), { workerData: { engine: E.name } }); } catch (e) { E.failed = String(e.message || e); return; }
    E.worker.on('message', (m) => {
        if (m.type === 'ready') { E.ready = true; E.voices = m.voices; console.log(`[TTS] ${E.name} ready in ${((Date.now() - t0) / 1000).toFixed(1)} s (${m.voices.length} voices)`); return pump(E); }
        if (m.type === 'failed') { fail(E, m.error); return; }
        const job = E.busy;
        if (!job || job.id !== m.id) return;
        clearTimeout(job.timer);
        E.busy = null;
        if (m.wav) {
            const buf = Buffer.from(m.wav.buffer, m.wav.byteOffset, m.wav.byteLength);
            stats.made++; stats.ms += Date.now() - job.started;
            const clip = { data: buf, type: 'audio/wav' };
            remember(job.key, clip);
            fs.writeFile(path.join(CACHE_DIR, job.key + '.wav'), buf, () => {});
            job.done(clip);
        } else job.done(null);
        pump(E);
    });
    E.worker.on('error', (e) => fail(E, String(e.message || e)));
    E.worker.on('exit', () => { if (!E.failed) fail(E, 'worker exited'); });
}

function fail(E, why) {
    if (!E.failed) console.warn(`[TTS] ${E.name} unavailable (${why})${E.name === 'kitten' ? ': browsers use their own voices' : ': only its baked lines are heard'}`);
    E.failed = why; E.ready = false; E.worker = null;
    if (E.busy) { clearTimeout(E.busy.timer); E.busy.done(null); E.busy = null; }
    for (const j of E.queue.splice(0)) j.done(null);
}

function remember(key, clip) {
    mem.delete(key);
    mem.set(key, clip);
    if (mem.size > MEM_MAX) mem.delete(mem.keys().next().value);
}

function pump(E) {
    if (!E.ready || E.busy) return;
    while (E.queue.length) {
        const job = E.queue.shift();
        if (job.isGone()) { job.done(null); continue; }
        E.busy = job;
        job.started = Date.now();
        job.timer = setTimeout(() => { if (E.busy === job) { E.busy = null; job.done(null); pump(E); } }, JOB_TIMEOUT);
        E.worker.postMessage({ id: job.id, text: job.text, voice: job.voice, speed: job.speed });
        return;
    }
}

function status() {
    const K = engines.kitten, O = engines.kokoro;
    return { ready: K.ready, failed: K.failed, loading: !K.ready && !K.failed && !!K.worker, voices: [...K.voices, ...O.voices],
        queued: K.queue.length + O.queue.length + (K.busy ? 1 : 0) + (O.busy ? 1 : 0),
        made: stats.made, hits: stats.hits, avgMs: stats.made ? Math.round(stats.ms / stats.made) : 0,
        kokoro: { ready: O.ready, failed: O.failed } };
}

/** A line on disk: baked (.mp3) or made here before (.wav). */
function readCached(key, cb) {
    fs.readFile(path.join(CACHE_DIR, key + '.mp3'), (err, mp3) => {
        if (!err && mp3.length > 64) return cb({ data: mp3, type: 'audio/mpeg' });
        fs.readFile(path.join(CACHE_DIR, key + '.wav'), (err2, wav) => cb(!err2 && wav.length > 44 ? { data: wav, type: 'audio/wav' } : null));
    });
}

function speak(text, voice, speed = 1, { priority = false, isGone = () => false } = {}) {
    const E = engines[engineOf(voice)];
    if (E.ready && !E.voices.includes(voice)) return Promise.resolve(null);
    const key = cacheKey(text, voice, speed);
    const hit = mem.get(key);
    if (hit) { stats.hits++; remember(key, hit); return Promise.resolve(hit); }
    const same = inflight.get(key);
    if (same) {
        // (someone else asked for this line too: one job, kept while either still wants it, first if either's priority)
        same.gones.push(isGone);
        same.prio = same.prio || priority;
        if (priority && same.job && !same.job.priority) { same.job.priority = true; const i = E.queue.indexOf(same.job); if (i >= 0) { E.queue.splice(i, 1); insert(E, same.job); } }
        return same.promise;
    }
    const entry = { gones: [isGone], prio: priority, job: null, promise: null };
    entry.promise = new Promise((resolve) => {
        readCached(key, (disk) => {
            if (disk) { stats.hits++; remember(key, disk); return resolve(disk); }
            if (E.failed || !E.worker) return resolve(null);
            const job = entry.job = { id: ++jobId, key, text, voice, speed, priority: entry.prio, isGone: () => entry.gones.every((g) => g()), done: resolve };
            insert(E, job);
            while (E.queue.length > QUEUE_MAX) {
                let i = E.queue.findIndex((j) => !j.priority);
                if (i < 0) i = 0;
                E.queue.splice(i, 1)[0].done(null);
            }
            pump(E);
        });
    }).finally(() => inflight.delete(key));
    inflight.set(key, entry);
    return entry.promise;
}

/** Into the queue: said to you, ahead of every remark (in the order they came). */
function insert(E, job) {
    if (!job.priority) return E.queue.push(job);
    const i = E.queue.findIndex((j) => !j.priority);
    E.queue.splice(i < 0 ? E.queue.length : i, 0, job);
}

module.exports = { start, status, speak, normText, normSpeed, cacheKey, engineOf, CACHE_DIR };
