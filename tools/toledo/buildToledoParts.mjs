#!/usr/bin/env node
/**
 * Turns the OSM2World region exports (.cache/toledo/obj/rRC.obj, from exportToledo.mjs) into the streamed Toledo
 * map in /mapohio, the form js/game/mapPartParse.js reads for /mapfinal:
 *
 *   mapohio/c_<cx>_<cz>_<region>_<k>.obj   the objects of one 800 m streaming cell (game coords: cx = floor(x / 800)),
 *                                            ~2 MB each, numbers rounded to the mm like /mapfinal
 *   mapohio/materials.mtl                  only the materials /mapfinal/materials.mtl doesn't already have, with paths
 *                                            relative to /mapfinal/ (the loader parses it appended to that file)
 *   mapohio/textures/                      OSM2World's generated textures
 *   mapohio/index.json                     { cellSize, cells: [{ cx, cz, parts, bytes }] } for mapStream.js
 *
 * Ground-hugging objects (mapPartParse.js DRAPE_GROUPS: roads, areas, rails...) are split triangle by triangle into
 * the cell each triangle's centre is in, so a long highway streams in with the ground around it; everything else
 * (buildings, poles, benches) goes whole to the cell its centre is in, so it is raised onto the ground in one piece.
 * Rail sleepers keep only their top face (Toledo's rail yards were ~90% of some regions' triangles).
 *
 *   node --max-old-space-size=16000 tools/toledo/buildToledoParts.mjs [r21 ...]
 */
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';
import { DRAPE_GROUPS, MAP_PART_DEFAULTS } from '../../js/game/mapPartParse.js';
import { O2W_ORIGIN } from './toledoConfig.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ARG = (k) => { const a = process.argv.find((s) => s.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : null; };
// the OSM2World exports: Toledo's (tools/toledo/exportToledo.mjs) by default, the rest of Ohio's with --obj=.cache/ohio/obj
const OBJ_DIR = ARG('obj') ? path.resolve(ROOT, ARG('obj')) : path.join(ROOT, '.cache/toledo/obj');
const DELETE_RAW = process.argv.includes('--delete-raw');   // (an export is ~3x its parts: gone once they're written)
const NO_INDEX = process.argv.includes('--no-index'), INDEX_ONLY = process.argv.includes('--index-only');
// the cell index is split into blocks of BLOCK x BLOCK cells (32 km), fetched as the streamer needs them
export const BLOCK = 40;
const OUT = path.join(ROOT, 'mapohio');
const TEX_OUT = path.join(OUT, 'textures');
const BG_MTL = path.join(ROOT, 'mapfinal/materials.mtl');
export const CELL = 800;
const PART_BYTES = 2 << 20;
const OFF = MAP_PART_DEFAULTS.offset;
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);

// --- materials --------------------------------------------------------------------------------------
function parseMtl(text) {
    const out = new Map();
    let name = null, body = [];
    const flush = () => { if (name) out.set(name, body.join('\n')); };
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (line.startsWith('newmtl ')) { flush(); name = line.slice(7).trim(); body = []; } else if (line) body.push(line);
    }
    flush();
    return out;
}
const REPO_WIN = ROOT.replace(/\//g, '\\');
/** OSM2World's absolute texture paths -> relative to /mapfinal/ (the generated ones copied into mapohio/textures). */
function normaliseBody(body, region) {
    return body.split('\n').map((line) => {
        const m = /^(map_\w+)\s+(.*)$/.exec(line);
        if (!m) return line;
        let rest = m[2];
        // options such as '-clamp on' come before the path: dropped (three.js's MTLLoader reads them as part of the
        // file name, and /mapfinal's materials.mtl has them stripped too)
        while (/^-\w+\s+\S+\s/.test(rest)) { const k = /^(-\w+\s+\S+)\s+/.exec(rest); rest = rest.slice(k[0].length); }
        let p = rest.trim();
        if (p.toLowerCase().startsWith(REPO_WIN.toLowerCase()) || p.toLowerCase().startsWith(ROOT.toLowerCase())) {
            p = '../' + p.slice(ROOT.length + 1).replace(/\\/g, '/');
        } else if (p.startsWith(region + '.obj_textures')) {
            const file = p.replace(/\\/g, '/').split('/').pop();
            const src = path.join(OBJ_DIR, region + '.obj_textures', file);
            fs.mkdirSync(TEX_OUT, { recursive: true });
            const dst = path.join(TEX_OUT, file);
            if (!fs.existsSync(dst)) fs.copyFileSync(src, dst);
            p = '../mapohio/textures/' + file;
        }
        return [m[1], p].join(' ');
    }).join('\n');
}

const bgMats = parseMtl(fs.readFileSync(BG_MTL, 'utf8'));
const newMats = new Map();   // final name -> body (written to mapohio/materials.mtl)
{
    // keep the materials earlier runs added (other regions)
    const prev = path.join(OUT, 'materials.mtl');
    if (fs.existsSync(prev)) for (const [n, b] of parseMtl(fs.readFileSync(prev, 'utf8'))) newMats.set(n, b);
}
const bodyToName = new Map();
for (const [n, b] of bgMats) if (!bodyToName.has(b)) bodyToName.set(b, n);
for (const [n, b] of newMats) if (!bodyToName.has(b)) bodyToName.set(b, n);
const suffixOf = (n) => (/_(\d+)$/.exec(n) || [null, ''])[1];
let tagCounter = 0;
for (const n of newMats.keys()) { const m = /_T(\d+)_\d+$/.exec(n); if (m) tagCounter = Math.max(tagCounter, +m[1] + 1); }

/** Region material name -> the name used in the parts (BG's where the definition is identical). */
function materialMap(region) {
    const mats = parseMtl(fs.readFileSync(path.join(OBJ_DIR, region + '.obj.mtl'), 'utf8'));
    const map = new Map();
    for (const [n, raw] of mats) {
        const body = normaliseBody(raw, region);
        if (bgMats.get(n) === body || newMats.get(n) === body) { map.set(n, n); continue; }
        const same = bodyToName.get(body);
        // reuse another name with this definition only where the name means the same to the game (mapLoader.js
        // classifies by name: keywords and the _0 / _1 layer suffix)
        if (same && suffixOf(same) === suffixOf(n) && same.replace(/\d+/g, '#').replace(/_T#/, '') === n.replace(/\d+/g, '#')) { map.set(n, same); continue; }
        if (!bgMats.has(n) && !newMats.has(n)) { newMats.set(n, body); bodyToName.set(body, n); map.set(n, n); continue; }
        const suf = suffixOf(n);
        const base = suf ? n.slice(0, -(suf.length + 1)) : n;
        const name = `${base}_T${tagCounter++}${suf ? '_' + suf : ''}`;
        newMats.set(name, body);
        bodyToName.set(body, name);
        map.set(n, name);
    }
    return map;
}

// --- geometry -----------------------------------------------------------------------------------------
class F64 {
    constructor() { this.a = new Float64Array(1 << 20); this.n = 0; }
    push3(x, y, z) {
        if (this.n + 3 > this.a.length) { const b = new Float64Array(this.a.length * 2); b.set(this.a); this.a = b; }
        this.a[this.n++] = x; this.a[this.n++] = y; this.a[this.n++] = z;
    }
}
const r3 = (v) => String(Math.round(v * 1000) / 1000);
const r5 = (v) => String(Math.round(v * 100000) / 100000);
const r4 = (v) => String(Math.round(v * 10000) / 10000);

const cells = new Map();   // "cx,cz" -> { cx, cz, buf, k, files: [] }  (per region run)
const HEADER = `# Toledo map part (tools/toledo/buildToledoParts.mjs)\n# Coordinate origin (0,0,0): lat ${O2W_ORIGIN.lat}, lon ${O2W_ORIGIN.lon}, ele 0\nmtllib materials.mtl\n`;

function cellFor(cx, cz) {
    const key = cx + ',' + cz;
    let c = cells.get(key);
    if (!c) { c = { cx, cz, chunks: [], bytes: 0, k: 0, vBase: 0, vtBase: 0, vnBase: 0 }; cells.set(key, c); }
    return c;
}
function flushCell(c, region) {
    if (!c.chunks.length) return;
    const name = `c_${c.cx}_${c.cz}_${region}_${c.k++}.obj`;
    fs.writeFileSync(path.join(OUT, name), HEADER + c.chunks.join(''));
    c.chunks = []; c.bytes = 0; c.vBase = 0; c.vtBase = 0; c.vnBase = 0;
}

/**
 * Writes one object's faces (indices into the region's global arrays) into a cell's current part, with the
 * object's own v / vt / vn lines (so its collider bounds, from the v lines after its 'o', are its own).
 */
function emit(c, region, group, name, faces, V, VT, VN) {
    if (c.bytes > PART_BYTES) flushCell(c, region);
    const vMap = new Map(), vtMap = new Map(), vnMap = new Map();
    const out = [];
    let curMat = null;
    const lines = [];
    for (const f of faces) {
        const fc = [];
        for (let k = 0; k < f.c.length; k += 3) {
            const gv = f.c[k], gt = f.c[k + 1], gn = f.c[k + 2];
            let lv = vMap.get(gv);
            if (lv === undefined) { lv = c.vBase + vMap.size + 1; vMap.set(gv, lv); out.push(`v  ${r3(V[gv * 3])} ${r3(V[gv * 3 + 1])} ${r3(V[gv * 3 + 2])}\n`); }
            let s = String(lv);
            if (gt >= 0 || gn >= 0) {
                let lt = '';
                if (gt >= 0) {
                    let t = vtMap.get(gt);
                    if (t === undefined) { t = c.vtBase + vtMap.size + 1; vtMap.set(gt, t); out.push(`vt  ${r5(VT[gt * 2])} ${r5(VT[gt * 2 + 1])}\n`); }
                    lt = String(t);
                }
                s += '/' + lt;
                if (gn >= 0) {
                    let nn = vnMap.get(gn);
                    if (nn === undefined) { nn = c.vnBase + vnMap.size + 1; vnMap.set(gn, nn); out.push(`vn  ${r4(VN[gn * 3])} ${r4(VN[gn * 3 + 1])} ${r4(VN[gn * 3 + 2])}\n`); }
                    s += '/' + nn;
                }
            }
            fc.push(s);
        }
        if (f.m !== curMat) { lines.push(`usemtl ${f.m}\n`); curMat = f.m; }
        lines.push(`f ${fc.join(' ')}\n`);
    }
    // vertices first, then the faces (OBJ indices are absolute, so this is the order the parser sees)
    const text = `g ${group}\no ${name}\n` + out.join('') + lines.join('');
    c.vBase += vMap.size; c.vtBase += vtMap.size; c.vnBase += vnMap.size;
    c.chunks.push(text);
    c.bytes += text.length;
}

async function processRegion(region) {
    const matMap = materialMap(region);
    const V = new F64(), VT = new F64(), VN = new F64();
    let group = '', name = '', faces = [], curMat = '';
    let objects = 0, droppedSleeperFaces = 0, faceCount = 0;
    const finish = () => {
        if (!faces.length) return;
        objects++;
        const va = V.a;
        const drape = DRAPE_GROUPS.has(group);
        if (drape) {
            // each triangle to the cell its centre is in
            const byCell = new Map();
            for (const f of faces) {
                let sx = 0, sz = 0;
                const n = f.c.length / 3;
                for (let k = 0; k < f.c.length; k += 3) { sx += va[f.c[k] * 3]; sz += va[f.c[k] * 3 + 2]; }
                const cx = Math.floor((sx / n + OFF.x) / CELL), cz = Math.floor((sz / n + OFF.z) / CELL);
                const key = cx + ',' + cz;
                let list = byCell.get(key);
                if (!list) { list = { cx, cz, faces: [] }; byCell.set(key, list); }
                list.faces.push(f);
            }
            for (const { cx, cz, faces: fs2 } of byCell.values()) emit(cellFor(cx, cz), region, group, name, fs2, va, VT.a, VN.a);
        } else {
            let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
            for (const f of faces) for (let k = 0; k < f.c.length; k += 3) {
                const x = va[f.c[k] * 3], z = va[f.c[k] * 3 + 2];
                if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
            }
            const cx = Math.floor(((x0 + x1) / 2 + OFF.x) / CELL), cz = Math.floor(((z0 + z1) / 2 + OFF.z) / CELL);
            emit(cellFor(cx, cz), region, group, name, faces, va, VT.a, VN.a);
        }
        faces = [];
    };
    const rl = readline.createInterface({ input: fs.createReadStream(path.join(OBJ_DIR, region + '.obj'), { highWaterMark: 1 << 22 }), crlfDelay: Infinity });
    for await (const line of rl) {
        const c0 = line.charCodeAt(0), c1 = line.charCodeAt(1);
        if (c0 === 118) {   // v
            const p = line.trim().split(/\s+/);
            if (c1 === 32) V.push3(+p[1], +p[2], +p[3]);
            else if (c1 === 116) VT.push3(+p[1], +p[2], 0), VT.n--;   // (2 per vt: undo the third)
            else if (c1 === 110) VN.push3(+p[1], +p[2], +p[3]);
        } else if (c0 === 102 && c1 === 32) {   // f
            const p = line.trim().split(/\s+/);
            const cs = [];
            for (let k = 1; k < p.length; k++) {
                const [a, b, n] = p[k].split('/');
                cs.push(+a - 1, b ? +b - 1 : -1, n ? +n - 1 : -1);
            }
            faceCount++;
            if (group === 'Rail' && curMat === 'WOOD_0' && cs.length >= 9) {
                // sleepers: only the face looking up
                const va = V.a, i0 = cs[0] * 3, i1 = cs[3] * 3, i2 = cs[6] * 3;
                const ax = va[i1] - va[i0], ay = va[i1 + 1] - va[i0 + 1], az = va[i1 + 2] - va[i0 + 2];
                const bx = va[i2] - va[i0], by = va[i2 + 1] - va[i0 + 1], bz = va[i2 + 2] - va[i0 + 2];
                const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
                if (ny <= 0.7 * Math.hypot(nx, ny, nz)) { droppedSleeperFaces++; continue; }
            }
            faces.push({ m: matMap.get(curMat) || curMat, c: cs });
        } else if (c0 === 117 && line.startsWith('usemtl ')) {
            curMat = line.slice(7).trim();
        } else if (c0 === 103 && c1 === 32) {
            finish();
            group = line.slice(2).trim();
        } else if (c0 === 111 && c1 === 32) {
            finish();
            name = line.slice(2).trim();
        }
    }
    finish();
    for (const c of cells.values()) flushCell(c, region);
    cells.clear();
    log(`${region}: ${objects} objects, ${faceCount} faces (${droppedSleeperFaces} sleeper faces dropped), ${(V.n / 3) | 0} vertices`);
}

// --- run ------------------------------------------------------------------------------------------------
fs.mkdirSync(OUT, { recursive: true });
const regions = INDEX_ONLY ? [] : fs.readdirSync(OBJ_DIR).filter((f) => f.endsWith('.done')).map((f) => f.slice(0, -5))
    .filter((r) => !only.length || only.includes(r)).filter((r) => fs.existsSync(path.join(OBJ_DIR, r + '.obj'))).sort();
const existing = regions.length ? fs.readdirSync(OUT) : [];
for (const region of regions) {
    // a region's old parts go first (re-runs)
    const re = new RegExp(`^c_-?\\d+_-?\\d+_${region}_\\d+\\.obj$`);
    for (const f of existing) if (re.test(f)) fs.rmSync(path.join(OUT, f), { force: true });
    await processRegion(region);
    fs.writeFileSync(path.join(OUT, 'materials.mtl'),
        '# Ohio materials /mapfinal/materials.mtl does not have (tools/toledo/buildToledoParts.mjs); paths relative to /mapfinal/\n\n' +
        [...newMats].map(([n, b]) => `newmtl ${n}\n${b}\n`).join('\n'));
    fs.writeFileSync(path.join(OBJ_DIR, region + '.parts'), new Date().toISOString());
    if (DELETE_RAW) {
        fs.rmSync(path.join(OBJ_DIR, region + '.obj'), { force: true });
        fs.rmSync(path.join(OBJ_DIR, region + '.obj_textures'), { recursive: true, force: true });
    }
}
if (NO_INDEX) process.exit(0);

// index of every cell's parts, in blocks: index.json lists the blocks, index/<bx>_<bz>.json their cells
const index = new Map();
let total = 0;
for (const f of fs.readdirSync(OUT)) {
    const m = /^c_(-?\d+)_(-?\d+)_[a-z]+\d+_\d+\.obj$/.exec(f);
    if (!m) continue;
    const key = m[1] + ',' + m[2];
    let c = index.get(key);
    if (!c) { c = { cx: +m[1], cz: +m[2], parts: [], bytes: 0 }; index.set(key, c); }
    const size = fs.statSync(path.join(OUT, f)).size;
    c.parts.push(f); c.bytes += size; total += size;
}
const cellList = [...index.values()].sort((a, b) => a.cz - b.cz || a.cx - b.cx);
for (const c of cellList) c.parts.sort();
const blocks = new Map();
for (const c of cellList) {
    const k = Math.floor(c.cx / BLOCK) + '_' + Math.floor(c.cz / BLOCK);
    if (!blocks.has(k)) blocks.set(k, []);
    blocks.get(k).push(c);
}
fs.rmSync(path.join(OUT, 'index'), { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'index'), { recursive: true });
for (const [k, cells] of blocks) fs.writeFileSync(path.join(OUT, 'index', k + '.json'), JSON.stringify({ cells }));
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: 2, cellSize: CELL, blockCells: BLOCK, built: new Date().toISOString(), blocks: [...blocks.keys()].sort() }));
log(`${cellList.length} cells, ${cellList.reduce((s, c) => s + c.parts.length, 0)} parts, ${(total / 1e6).toFixed(0)} MB; ${newMats.size} new materials`);
