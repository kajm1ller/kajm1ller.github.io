/**
 * Bakes media/drums/ (the kit in drumSamples.js) from Virtuosity Drums, a real sampled kit by Versilian Studios and
 * Karoryfer Lecords (CC0): https://github.com/sfzinstruments/virtuosity_drums
 *
 * Each hit is that take's microphones mixed down (close mic, overheads, room: MIX) into one short stereo mp3, a few
 * velocities of each piece, a few takes of each velocity. Downloads ~300 FLACs once into .cache/drums. Needs ffmpeg.
 *   node tools/buildDrumSamples.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const RAW = 'https://raw.githubusercontent.com/sfzinstruments/virtuosity_drums/master/';
const TREE = 'https://api.github.com/repos/sfzinstruments/virtuosity_drums/git/trees/master?recursive=1';
const CACHE = '.cache/drums', OUT = 'media/drums';

// each kind of piece's microphones. Punch comes from the close mics; there's no close mic on the toms or cymbals
const MIX = {
    kick: { kickmic: 1, oh: 0.12, room: 0.1 },
    snare: { snaremic: 1, oh: 0.4, room: 0.3 },
    tom: { kickmic: 0.35, snaremic: 0.45, mid: 0.7, oh: 0.8, room: 0.3 },
    hat: { oh: 1, mid: 0.5, snaremic: 0.2 },
    cymbal: { oh: 1, mid: 0.5, room: 0.25 }
};
// (a jazz kick rings at 84 Hz like a tom: pitched down a third-ish, its overtones cut, the ring damped as a pillow in the drum would)
const KICK_FX = "asetrate=48000*0.8,aresample=48000,equalizer=f=58:t=q:w=1:g=6,equalizer=f=125:t=q:w=1:g=-5,equalizer=f=350:t=q:w=1.2:g=-6,lowpass=f=5000,acompressor=threshold=0.2:ratio=3:attack=10:release=120,aeval='val(ch)*if(lt(t\,0.05)\,1\,exp(-(t-0.05)/0.05))':c=same,atrim=0:0.5";
const SNARE_FX = 'equalizer=f=200:t=q:w=1:g=2,acompressor=threshold=0.25:ratio=2.5:attack=12:release=140';

// id, the samples' folder and name, how many velocities, how many takes of each, seconds kept
const PIECES = [
    ['kick', 'kick', 'kick_snoff', 4, 3, 0.9, 'kick', KICK_FX],
    ['snare', 'snare', 'snare_center', 5, 3, 1.3, 'snare', SNARE_FX],
    ['rim', 'snare', 'snare_rimshot', 3, 2, 1.3, 'snare', SNARE_FX],
    ['stick', 'snare', 'snare_crossstick', 2, 2, 0.5, 'snare'],
    ['ltom', 'ltom', 'ltom_center', 3, 2, 1.8, 'tom'],
    ['htom', 'htom', 'htom_center', 3, 2, 1.5, 'tom'],
    ['hatC', 'hh', 'hh_closed', 3, 3, 0.5, 'hat'],
    ['hatH', 'hh', 'hh_half', 2, 2, 1.2, 'hat'],
    ['hatO', 'hh', 'hh_open', 2, 2, 2.8, 'hat'],
    ['hatP', 'hh', 'hh_pedal', 1, 3, 0.7, 'hat'],
    ['crash', 'crash', 'crash_crash', 3, 2, 4.5, 'cymbal'],
    ['crash2', 'crash', 'crash_sizzle', 2, 2, 4.5, 'cymbal'],
    ['splash', 'flatride', 'flatride_crash', 2, 2, 3.5, 'cymbal'],
    ['ride', 'ride', 'ride_ride', 3, 2, 3.5, 'cymbal'],
    ['bell', 'ride', 'ride_bell', 2, 2, 3, 'cymbal']
];
// close-miked percussion, recorded alone
const PERC = [['cowbell', /Samples\/perc\/close\/cowbell\/Cowbell1_Normal_v(\d+)_rr(\d+)_Close\.wav$/, 2, 2, 0.6], ['tamb', /Samples\/perc\/close\/tambourine\/Tamb1_Shake()_rr(\d+)_Close\.wav$/, 1, 3, 0.5]];

async function fetchTo(url, file) {
    if (fs.existsSync(file)) return;
    const res = await fetch(url, { headers: { 'User-Agent': 'kaj-simulator-build' } });
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}
async function inBatches(list, n, fn) { for (let i = 0; i < list.length; i += n) await Promise.all(list.slice(i, i + n).map(fn)); }
const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-nostdin', '-y', ...a], { stdio: ['ignore', 'pipe', 'pipe'] });

/** `tiers` velocities (sets of up to `takes` names) out of what exists: [vl, rr] -> file part. Soft ends are for ghosts. */
export function chooseTakes(found, tiers, takes) {
    const vls = [...new Set(found.map((f) => f.vl))].sort((a, b) => a - b);
    const hasRR = found.some((f) => f.rr);
    const low = !hasRR && vls.length > 8 ? Math.floor(vls.length * 0.25) : 0;
    const out = [];
    for (let t = 0; t < tiers; t++) {
        const at = tiers === 1 ? vls.length - 1 : Math.round(low + (vls.length - 1 - low) * t / (tiers - 1));
        // (no round robins: the neighbouring velocity layers are the other takes, as the kit's own mapping uses them)
        if (hasRR) out.push(found.filter((f) => f.vl === vls[at]).sort((a, b) => a.rr - b.rr).slice(0, takes));
        else out.push(Array.from({ length: Math.min(takes, at + 1) }, (_, k) => found.find((f) => f.vl === vls[at - k])));
    }
    return out;
}

async function main() {
    fs.mkdirSync(CACHE, { recursive: true });
    const treeFile = path.join(CACHE, 'tree.json');
    await fetchTo(TREE, treeFile);
    const files = JSON.parse(fs.readFileSync(treeFile, 'utf8')).tree.map((x) => x.path);
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });
    const kit = {}, tmp = path.join(CACHE, 'tmp');
    fs.mkdirSync(tmp, { recursive: true });

    const bake = async (id, layers, sec, inputsOf, fx) => {
        const needed = layers.flat().flatMap(inputsOf).map(([p]) => p);
        await inBatches([...new Set(needed)], 8, (p) => fetchTo(RAW + encodeURI(p), path.join(CACHE, p)));
        const wavs = layers.map((takes, t) => takes.map((take, k) => {
            const inp = inputsOf(take), wav = path.join(tmp, `${id}_${t}_${k}.wav`);
            const sum = inp.map(([, gain], i) => `[${i}]aresample=48000,aformat=channel_layouts=stereo,volume=${gain}[m${i}]`).join(';') + ';'
                + inp.map((_, i) => `[m${i}]`).join('') + `amix=inputs=${inp.length}:normalize=0:duration=longest,atrim=0:${sec},afade=t=out:st=${(sec * 0.6).toFixed(3)}:d=${(sec * 0.4).toFixed(3)}${fx ? ',' + fx : ''}`;
            ff(...inp.flatMap(([p]) => ['-i', path.join(CACHE, p)]), '-filter_complex', sum, '-ar', '48000', '-c:a', 'pcm_f32le', wav);
            return wav;
        }));
        // one gain for the whole piece (so its velocities keep their own loudness): its loudest take at -1 dB
        let peak = -200;
        for (const w of wavs.flat()) {
            const r = spawnPeak(w);
            if (r > peak) peak = r;
        }
        const gain = (-1 - peak).toFixed(2);
        kit[id] = wavs.map((takes) => takes.map((w) => {
            const name = path.basename(w, '.wav') + '.mp3';
            ff('-i', w, '-af', `volume=${gain}dB`, '-c:a', 'libmp3lame', '-b:a', '160k', path.join(OUT, name));
            fs.rmSync(w);
            return name;
        }));
        console.log(id.padEnd(8), kit[id].map((x) => x.length).join('+'), 'takes, gain', gain, 'dB');
    };

    for (const [id, dir, name, tiers, takes, sec, mix, fx] of PIECES) {
        const re = new RegExp(`^Samples/mid/${dir}/mid_${name}_vl(\\d+)(?:_rr(\\d+))?\\.flac$`);
        const found = files.map((p) => p.match(re)).filter(Boolean).map((m) => ({ vl: +m[1], rr: +(m[2] || 0) }));
        if (!found.length) throw new Error('no samples for ' + id);
        const inputsOf = (t) => Object.entries(MIX[mix]).map(([mic, g]) => [`Samples/${mic}/${dir}/${mic}_${name}_vl${t.vl}${t.rr ? '_rr' + t.rr : ''}.flac`, g]);
        await bake(id, chooseTakes(found, tiers, takes), sec, inputsOf, fx);
    }
    for (const [id, re, tiers, takes, sec] of PERC) {
        const found = files.map((p) => { const m = p.match(re); return m && { vl: +(m[1] || 1), rr: +m[2], p }; }).filter(Boolean);
        if (!found.length) throw new Error('no samples for ' + id);
        await bake(id, chooseTakes(found, tiers, takes), sec, (t) => [[t.p, 1]]);
    }
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.writeFileSync(path.join(OUT, 'kit.json'), JSON.stringify(kit));
    fs.writeFileSync(path.join(OUT, 'CREDITS.txt'), 'Drum samples mixed down from Virtuosity Drums by Versilian Studios LLC and Karoryfer Lecords.\nLicence: CC0 1.0 (public domain dedication).\nhttps://github.com/sfzinstruments/virtuosity_drums\nBaked by tools/buildDrumSamples.mjs.\n');
}

/** A file's peak in dB (ffmpeg writes volumedetect to stderr). */
function spawnPeak(file) {
    const err = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    const m = err.match(/max_volume: (-?[\d.]+) dB/);
    if (!m) throw new Error('no peak for ' + file);
    return +m[1];
}

await main();
