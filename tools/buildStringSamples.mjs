/**
 * Bakes media/guitar/ and media/bass/ (the recorded strings stringSamples.js plays) from two CC0 libraries:
 *  - guitar: FreePats "Electric Guitar FSBS Direct", a Fender recorded straight off its bridge pickup (no amp):
 *    https://github.com/freepats/electric-guitar-FSBS-direct (a few notes per string, soft and hard, 4 takes)
 *  - bass: Karoryfer "Black And Blue Basses", the solid body ("darkblack"), plucked, DI:
 *    https://github.com/sfzinstruments/karoryfer.black-and-blue-basses (every semitone, p / mp / mf / f, 4 takes;
 *    its file names are written an octave up: darkblack_e2 is the open E string, MIDI 28)
 * Each kept take is trimmed, faded and written as a mono mp3; one gain per instrument, so the layers keep their own
 * loudness. Downloads ~200 MB of WAVs once into .cache/strings. Needs ffmpeg.
 *   node tools/buildStringSamples.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const CACHE = '.cache/strings';
const NOTE = { c: 0, 'c#': 1, db: 1, d: 2, 'd#': 3, eb: 3, e: 4, f: 5, 'f#': 6, gb: 6, g: 7, 'g#': 8, ab: 8, a: 9, 'a#': 10, bb: 10, b: 11 };
const midiOf = (name, oct) => 12 * (+oct + 1) + NOTE[name.toLowerCase()];

const LIBS = [
    {
        id: 'guitar',
        tree: 'https://api.github.com/repos/freepats/electric-guitar-FSBS-direct/git/trees/HEAD?recursive=1',
        raw: 'https://raw.githubusercontent.com/freepats/electric-guitar-FSBS-direct/HEAD/',
        // samples/bridge/A2_s2_soft_01.wav: note, string (1 = low E), layer (soft, else hard), take
        parse: (p) => { const m = p.match(/^samples\/bridge\/([A-G]#?)(\d)_s(\d)(_soft)?_(\d+)\.wav$/); return m && { midi: midiOf(m[1], m[2]), string: +m[3] - 1, layer: m[4] ? 0 : 1, take: +m[5] }; },
        layers: 2, takes: 2, every: 1,
        sec: (midi) => Math.max(4, Math.min(8, 8 - (midi - 40) / 8))
    },
    {
        id: 'bass',
        tree: 'https://api.github.com/repos/sfzinstruments/karoryfer.black-and-blue-basses/git/trees/main?recursive=1',
        raw: 'https://raw.githubusercontent.com/sfzinstruments/karoryfer.black-and-blue-basses/main/',
        // Samples/darkblack/reg/darkblack_e2_f_rr1.wav: mp -> soft, f -> hard (p is near silent, mf close to f)
        parse: (p) => { const m = p.match(/^Samples\/darkblack\/reg\/darkblack_([a-g]b?)(\d)_(mp|f)_rr(\d)\.wav$/); return m && { midi: midiOf(m[1], m[2]) - 12, string: -1, layer: m[3] === 'mp' ? 0 : 1, take: +m[4] }; },
        layers: 2, takes: 2, every: 3,     // (every third semitone: a sample is never pitched more than one away)
        sec: (midi) => Math.max(3, Math.min(5, 5 - (midi - 28) / 14))
    }
];

async function fetchTo(url, file) {
    if (fs.existsSync(file)) return;
    const res = await fetch(url, { headers: { 'User-Agent': 'kaj-simulator-build' } });
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}
async function inBatches(list, n, fn) { for (let i = 0; i < list.length; i += n) await Promise.all(list.slice(i, i + n).map(fn)); }
const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-nostdin', '-y', ...a], { stdio: ['ignore', 'pipe', 'pipe'] });
function peakDb(file) {
    const err = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    const m = err.match(/max_volume: (-?[\d.]+) dB/);
    if (!m) throw new Error('no peak for ' + file);
    return +m[1];
}

/** The kept notes: [{ midi, string, layers: [[take paths]...] }], every `every`th sampled pitch, `takes` takes per layer. */
export function chooseNotes(found, { layers, takes, every }) {
    const key = (f) => f.midi * 10 + f.string;
    const pitches = [...new Set(found.map(key))].sort((a, b) => a - b);
    const kept = every > 1 ? pitches.filter((_, i) => i % every === 0 || i === pitches.length - 1) : pitches;
    return kept.map((k) => {
        const here = found.filter((f) => key(f) === k);
        const L = [];
        for (let l = 0; l < layers; l++) {
            let t = here.filter((f) => f.layer === l);
            if (!t.length) t = here.filter((f) => f.layer === 1);      // (some high notes were only sampled hard)
            L.push(t.sort((a, b) => a.take - b.take).slice(0, takes));
        }
        return { midi: here[0].midi, string: here[0].string, layers: L };
    });
}

async function bake(lib) {
    const cache = path.join(CACHE, lib.id), out = path.join('media', lib.id), tmp = path.join(cache, 'tmp');
    fs.mkdirSync(tmp, { recursive: true });
    const treeFile = path.join(cache, 'tree.json');
    await fetchTo(lib.tree, treeFile);
    const found = JSON.parse(fs.readFileSync(treeFile, 'utf8')).tree.map((x) => { const f = lib.parse(x.path); return f && { ...f, p: x.path }; }).filter(Boolean);
    if (!found.length) throw new Error('no samples for ' + lib.id);
    const notes = chooseNotes(found, lib);
    const all = notes.flatMap((n) => n.layers.flat());
    await inBatches(all, 6, (f) => fetchTo(lib.raw + f.p.split('/').map(encodeURIComponent).join('/'), path.join(cache, f.p)));
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    // trimmed and faded, mono 48 kHz floats first (to find the one gain), then mp3
    for (const f of all) {
        const sec = lib.sec(f.midi);
        f.wav = path.join(tmp, path.basename(f.p));
        ff('-i', path.join(cache, f.p), '-af', `aformat=channel_layouts=mono,aresample=48000,highpass=f=20,atrim=0:${sec},afade=t=out:st=${(sec * 0.55).toFixed(2)}:d=${(sec * 0.45).toFixed(2)}`, '-c:a', 'pcm_f32le', f.wav);
    }
    const gain = (-1 - Math.max(...all.map((f) => peakDb(f.wav)))).toFixed(2);
    const map = notes.map((n) => ({
        midi: n.midi, string: n.string,
        layers: n.layers.map((takes, l) => takes.map((f) => {
            const name = `${n.midi}${n.string >= 0 ? 's' + n.string : ''}_${l ? 'hard' : 'soft'}_${f.take}.mp3`;
            ff('-i', f.wav, '-af', `volume=${gain}dB`, '-c:a', 'libmp3lame', '-b:a', '112k', path.join(out, name));
            return name;
        }))
    }));
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.writeFileSync(path.join(out, 'map.json'), JSON.stringify(map));
    const bytes = fs.readdirSync(out).reduce((s, n) => s + fs.statSync(path.join(out, n)).size, 0);
    console.log(lib.id.padEnd(7), map.length, 'pitches,', all.length, 'files,', (bytes / 1e6).toFixed(1), 'MB, gain', gain, 'dB');
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
    for (const lib of LIBS) await bake(lib);
    fs.writeFileSync('media/guitar/CREDITS.txt', 'Electric guitar samples from FreePats "Electric Guitar FSBS Direct" (a Fender, bridge pickup, recorded direct).\nLicence: CC0 1.0 (public domain dedication).\nhttps://freepats.zenvoid.org/ElectricGuitar/clean-electric-guitar.html\nBaked by tools/buildStringSamples.mjs.\n');
    fs.writeFileSync('media/bass/CREDITS.txt', 'Bass guitar samples from Black And Blue Basses by Karoryfer Lecords (the solid body, plucked, recorded direct).\nLicence: CC0 1.0 (public domain dedication).\nhttps://github.com/sfzinstruments/karoryfer.black-and-blue-basses\nBaked by tools/buildStringSamples.mjs.\n');
}
