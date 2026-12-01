/**
 * tools/buildRadioStations.mjs
 *
 * Bakes js/game/data/radioStations.json: every licensed FM and AM station in Ohio (and the strong ones next door that
 * reach into it), where its transmitter really stands, how strong it is, and the live internet stream of its real feed
 * (radioTuner.js plays it through server.js /api/radio/:id; see docs/FEATURES.md **The car radio (real Ohio stations)**).
 *
 *   node tools/buildRadioStations.mjs [--refresh]
 *
 * Station data: the FCC's FM / AM query (transition.fcc.gov fmq / amq), cached in .cache/radio. Streams, first that
 * plays: a hand-set override (OVERRIDES below), iHeart's live-station API, StreamTheWorld (Triton) mounts by call sign,
 * then the Radio Browser directory matched on the call sign. Every candidate is opened and has to send audio bytes;
 * stations with none that plays are left out (the log lists them). --refresh re-downloads the FCC and directory lists.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache', 'radio');
const OUT = path.join(ROOT, 'js', 'game', 'data', 'radioStations.json');
const REFRESH = process.argv.includes('--refresh');
const UA = 'Mozilla/5.0 (KajSim radio bake)';

// The world projection (mapLoader.js latLonToWorld; copied: that module imports three)
const ORIGIN_LAT = 41.36928, ORIGIN_LON = -83.62857, R_EARTH = 6378137;
const toWorld = (lat, lon) => ({
    x: ((lon - ORIGIN_LON) * Math.PI / 180) * R_EARTH * Math.cos(ORIGIN_LAT * Math.PI / 180),
    z: -((lat - ORIGIN_LAT) * Math.PI / 180) * R_EARTH
});
// Ohio's box (a station next door is kept when its reach comes into it)
const OHIO = { s: 38.40, n: 41.98, w: -84.82, e: -80.52 };
const NEIGHBOURS = ['MI', 'IN', 'PA', 'WV', 'KY'];

/** Hand-set streams (call -> url) for stations the lookups miss or get wrong; null drops a station. */
const OVERRIDES = {
};

fs.mkdirSync(CACHE, { recursive: true });

async function cached(name, url, parse = (t) => t) {
    const file = path.join(CACHE, name);
    if (!REFRESH && fs.existsSync(file)) return parse(fs.readFileSync(file, 'utf8'));
    const r = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    const t = await r.text();
    fs.writeFileSync(file, t);
    return parse(t);
}

const num = (s) => parseFloat(String(s).replace(/[^\d.\-]/g, '')) || 0;
const dms = (d, m, s, hemi) => (num(d) + num(m) / 60 + num(s) / 3600) * (hemi === 'S' || hemi === 'W' ? -1 : 1);

/**
 * FM reach in km: the 60 dBu (city-grade) contour, from the ERP (kW) and the antenna's height above average terrain (m),
 * fitted to the FCC's class distances (A 6 kW / 100 m: 28 km, B 50 kW / 150 m: 52 km, C 100 kW / 600 m: 92 km).
 */
export const fmReach = (erp, haat) => 3.9 * Math.pow(Math.max(0.01, erp), 0.2) * Math.pow(Math.max(30, haat), 0.35);
/** AM groundwave reach in km (good-listening, day): grows with power, shrinks with frequency (Ohio's middling soil). */
export const amReach = (kw, khz) => 48 * Math.pow(Math.max(0.05, kw), 0.36) * Math.pow(1000 / khz, 0.7);

function parseFm(text) {
    const out = [];
    for (const line of text.split('\n')) {
        const f = line.split('|').map((s) => s.trim());
        if (f.length < 27 || !/^[KW]/.test(f[1])) continue;
        if (f[9] !== 'LIC') continue;
        const erp = Math.max(num(f[14]), num(f[15])), haat = Math.max(num(f[16]), num(f[17]));
        if (!erp) continue;
        out.push({
            call: f[1].replace(/-FM$/, ''), band: 'FM', freq: num(f[2]), cls: f[7], city: f[10], state: f[11], fac: f[18],
            lat: dms(f[20], f[21], f[22], f[19]), lon: dms(f[24], f[25], f[26], f[23]), erp, haat
        });
    }
    // one record per station: the main (strongest) facility
    const by = new Map();
    for (const s of out) { const o = by.get(s.call); if (!o || s.erp > o.erp) by.set(s.call, s); }
    return [...by.values()];
}

function parseAm(text) {
    const by = new Map();
    for (const line of text.split('\n')) {
        const f = line.split('|').map((s) => s.trim());
        if (f.length < 27 || !/^[KW]/.test(f[1]) || f[9] !== 'LIC') continue;
        const call = f[1].replace(/-AM$/, ''), kw = num(f[14]), mode = f[5];
        let s = by.get(call);
        if (!s) {
            s = { call, band: 'AM', freq: num(f[2]), cls: f[7], city: f[10], state: f[11], fac: f[18],
                lat: dms(f[20], f[21], f[22], f[19]), lon: dms(f[24], f[25], f[26], f[23]), day: 0, night: 0 };
            by.set(call, s);
        }
        if (mode === 'DAY' || mode === 'UNL' || mode === 'CH') s.day = Math.max(s.day, kw);
        if (mode === 'NIG' || mode === 'UNL') s.night = Math.max(s.night, kw);
        if (mode === 'CH' && !s.night) s.night = 0;
    }
    return [...by.values()].filter((s) => s.day > 0);
}

/** Shortest distance in km from a point to Ohio's box (0 inside). */
function kmToOhio(lat, lon) {
    const clat = Math.min(OHIO.n, Math.max(OHIO.s, lat)), clon = Math.min(OHIO.e, Math.max(OHIO.w, lon));
    const dy = (lat - clat) * 111.2, dx = (lon - clon) * 111.2 * Math.cos(lat * Math.PI / 180);
    return Math.hypot(dx, dy);
}

// ---- stream lookups ----

async function iheart(call, band) {
    try {
        const r = await fetch(`https://api.iheart.com/api/v2/content/liveStations?callLetters=${call}-${band}`, { headers: { 'User-Agent': UA } });
        if (!r.ok) return null;
        const j = await r.json();
        const h = (j.hits || []).find((x) => x.callLetters === `${call}-${band}`);
        if (!h || !h.streams) return null;
        const url = h.streams.secure_shoutcast_stream || h.streams.shoutcast_stream;
        return url ? { url, name: h.name, desc: h.description, genre: h.genres && h.genres[0] && h.genres[0].name } : null;
    } catch { return null; }
}

function stwMounts(call, band) {
    const b = band, m = [`${call}${b}`, `${call}${b}AAC`, `${call}_${b}`, `${call}${b}_SC`, `${call}${b}AAC_SC`];
    return m.map((x) => `https://playerservices.streamtheworld.com/api/livestream-redirect/${x}.mp3`);
}

/** Radio Browser entries whose name has this call sign (as a word), best first. */
function directoryFor(call, band, freq, dir) {
    const re = new RegExp(`\\b${call}(?:[- ]?${band})?\\b`, 'i');
    const f = band === 'FM' ? freq.toFixed(1) : String(Math.round(freq));
    const STATES = /^(ohio|michigan|indiana|pennsylvania|west virginia|kentucky|oh|mi|in|pa|wv|ky)$/i;
    return dir.filter((e) => re.test(e.name) && (STATES.test(e.state || '') || e.name.includes(f)))
        .sort((a, b) => (b.clickcount || 0) - (a.clickcount || 0))
        .map((e) => ({ url: e.url_resolved || e.url, name: e.name, genre: (e.tags || '').split(',')[0] }));
}

/** Opens the URL and waits for audio bytes: the final URL (after redirects, playlists followed) or null. */
async function probe(url, depth = 0) {
    if (!url || depth > 2) return null;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 9000);
    try {
        const r = await fetch(url, { headers: { 'User-Agent': UA, 'Icy-MetaData': '0' }, signal: ac.signal, redirect: 'follow' });
        if (!r.ok) return null;
        const type = (r.headers.get('content-type') || '').toLowerCase();
        const final = r.url || url;
        if (/mpegurl|x-scpls|audio\/x-mpegurl|text\//.test(type) || /\.(m3u8?|pls)(\?|$)/i.test(final)) {
            if (/\.m3u8(\?|$)/i.test(final) || /vnd\.apple\.mpegurl|application\/x-mpegurl/.test(type)) return null; // HLS: not an <audio> everywhere
            const t = (await r.text()).slice(0, 4000);
            const next = (t.match(/^(?:File\d+=)?(https?:\/\/\S+)/m) || [])[1];
            return next ? probe(next.trim(), depth + 1) : null;
        }
        if (!/audio|aac|mpeg|ogg|octet-stream/.test(type)) return null;
        const reader = r.body.getReader();
        let got = 0;
        while (got < 4096) {
            const { value, done } = await reader.read();
            if (done) break;
            got += value.length;
        }
        ac.abort();
        return got >= 4096 ? { url, type } : null;
    } catch { return null; } finally { clearTimeout(timer); }
}

async function resolve(st, dir) {
    if (st.call in OVERRIDES) {
        const o = OVERRIDES[st.call];
        return o ? { url: o, via: 'override' } : null;
    }
    const tries = [];
    const ih = await iheart(st.call, st.band);
    if (ih) tries.push({ url: ih.url, via: 'iheart', name: ih.name, desc: ih.desc, genre: ih.genre });
    for (const u of stwMounts(st.call, st.band)) tries.push({ url: u, via: 'triton' });
    for (const d of directoryFor(st.call, st.band, st.freq, dir).slice(0, 4)) tries.push({ ...d, via: 'radio-browser' });
    for (const t of tries) {
        const ok = await probe(t.url);
        if (ok) return { ...t, type: ok.type };
    }
    return null;
}

async function pool(items, n, fn) {
    const out = new Array(items.length);
    let i = 0, done = 0;
    await Promise.all(Array.from({ length: n }, async () => {
        while (i < items.length) {
            const k = i++;
            out[k] = await fn(items[k]);
            if (++done % 25 === 0) console.log(`  ${done}/${items.length}`);
        }
    }));
    return out;
}

async function main() {
    const fcc = 'https://transition.fcc.gov/fcc-bin';
    let stations = [];
    for (const st of ['OH', ...NEIGHBOURS]) {
        const fm = await cached(`fm_${st}.txt`, `${fcc}/fmq?state=${st}&serv=FM&status=LIC&list=4&size=9`, parseFm);
        const am = await cached(`am_${st}.txt`, `${fcc}/amq?state=${st}&status=LIC&list=4&size=9`, parseAm);
        stations.push(...fm, ...am);
    }
    // reach; next door only the ones that reach well into Ohio
    for (const s of stations) {
        s.reach = s.band === 'FM' ? fmReach(s.erp, s.haat) : amReach(s.day, s.freq);
        s.nightReach = s.band === 'AM' ? (s.cls === 'A' ? 1200 : s.night ? amReach(s.night, s.freq) * 0.7 : 0) : s.reach;
    }
    stations = stations.filter((s) => s.state === 'OH' || kmToOhio(s.lat, s.lon) < s.reach * 0.9 || (s.band === 'AM' && s.cls === 'A' && kmToOhio(s.lat, s.lon) < 700));
    console.log(`${stations.length} stations (${stations.filter((s) => s.state === 'OH').length} in Ohio)`);

    const dir = await cached('radiobrowser_us.json',
        'https://de1.api.radio-browser.info/json/stations/search?countrycode=US&hidebroken=true&limit=100000', JSON.parse);
    console.log(`${dir.length} directory entries; probing streams...`);

    const found = await pool(stations, 10, (s) => resolve(s, dir));
    const out = [], missing = [];
    stations.forEach((s, i) => {
        const f = found[i];
        if (!f) { missing.push(`${s.call} ${s.freq} ${s.band} ${s.city}, ${s.state}`); return; }
        const w = toWorld(s.lat, s.lon);
        out.push({
            id: `${s.call}-${s.band}`.toLowerCase(), call: s.call, band: s.band, freq: s.freq, cls: s.cls,
            city: s.city.replace(/\b\w+/g, (t) => t[0] + t.slice(1).toLowerCase()), state: s.state,
            lat: +s.lat.toFixed(5), lon: +s.lon.toFixed(5), x: Math.round(w.x), z: Math.round(w.z),
            ...(s.band === 'FM' ? { erp: s.erp, haat: s.haat } : { day: s.day, night: s.night }),
            reach: Math.round(s.reach * 10) / 10, nightReach: Math.round(s.nightReach * 10) / 10,
            name: f.name || '', desc: f.desc || '', genre: f.genre || '', stream: f.url, via: f.via
        });
    });
    out.sort((a, b) => (a.band === b.band ? a.freq - b.freq : a.band === 'FM' ? -1 : 1));
    fs.writeFileSync(OUT, JSON.stringify({ baked: new Date().toISOString(), stations: out }, null, 0).replace(/\},\{/g, '},\n{'));
    fs.writeFileSync(path.join(CACHE, 'missing.txt'), missing.join('\n'));
    console.log(`${out.length} stations with a live stream -> ${path.relative(ROOT, OUT)}; ${missing.length} without (.cache/radio/missing.txt)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
