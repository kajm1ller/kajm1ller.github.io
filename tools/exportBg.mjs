#!/usr/bin/env node
/**
 * tools/exportBg.mjs
 *
 * Re-exports Bowling Green's map (/mapfinal) from newmap2/OSM2World-latest-bin/map.osm with US road widths (and its
 * motorways, ramps and roundabouts curved: tools/smoothRoads.mjs)
 * (tools/usRoadWidths.mjs), as it was first made: one OSM2World export (standard.properties: its flat ground strips
 * on), split in file order into ~1 MB parts part0000.obj ..., the ground strips (SurfaceArea objects all in
 * TERRAIN_DEFAULT) last. Writes their range into mapPartParse.js (terrainFirst / terrainLast; the loader's part count
 * follows). Materials: /mapfinal/materials.mtl keeps every name it has (mapohio's parts use them too); an exported
 * material takes the existing name with the same definition, else a new name appended.
 *
 *   node --max-old-space-size=12000 tools/exportBg.mjs [--skip-export]
 *
 * The original map.osm is kept once in .cache/bg/map.orig.osm. Then re-run what's baked from the map (see CLAUDE.md:
 * build:nav, sidewalks, road markings, street signs / lamps, power lines, vegetation, bars) and restart the server.
 */
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { widenOsmFile } from './usRoadWidths.mjs';
import { smoothOsmFile } from './smoothRoads.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const O2W = path.join(ROOT, 'newmap2/OSM2World-latest-bin');
const OSM = path.join(O2W, 'map.osm');
const WORK = path.join(ROOT, '.cache/bg');
const RAW = path.join(WORK, 'bg.obj');
const OUT = path.join(ROOT, 'mapfinal');
const PARTS_TMP = path.join(WORK, 'parts');
const PART_BYTES = 1e6;
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
fs.mkdirSync(WORK, { recursive: true });

// 1. US widths onto map.osm (the bakes read it too), the original kept
if (!process.argv.includes('--skip-export')) {
    const orig = path.join(WORK, 'map.orig.osm');
    if (!fs.existsSync(orig)) fs.copyFileSync(OSM, orig);
    log('widened', widenOsmFile(OSM), 'roads in map.osm');
    { const r = smoothOsmFile(OSM); log('smoothed', r.ways, 'roads (motorways, links, roundabouts),', r.nodes, 'nodes added'); }
    // 2. OSM2World
    const res = spawnSync('java', ['-Xmx10g',
        '--add-exports', 'java.base/java.lang=ALL-UNNAMED', '--add-exports', 'java.desktop/sun.awt=ALL-UNNAMED', '--add-exports', 'java.desktop/sun.java2d=ALL-UNNAMED',
        '-jar', 'OSM2World.jar', 'convert', '--config=standard.properties', '-i', OSM, '-o', RAW], { cwd: O2W, stdio: 'inherit' });
    if (res.status !== 0 || !fs.existsSync(RAW)) { console.error('OSM2World failed'); process.exit(1); }
    log('exported', (fs.statSync(RAW).size / 1e6).toFixed(0), 'MB');
}

// 3. materials: existing names kept, new definitions appended
function parseMtl(text) {
    const out = new Map();
    let name = null, body = [];
    const flush = () => { if (name) out.set(name, body.join('\n')); };
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (line.startsWith('newmtl ')) { flush(); name = line.slice(7).trim(); body = []; } else if (line && !line.startsWith('#')) body.push(line);
    }
    flush();
    return out;
}
const lc = (s) => s.toLowerCase().replace(/\\/g, '/');
function normalise(body) {
    return body.split('\n').map((line) => {
        const m = /^(map_\w+)\s+(.*)$/.exec(line);
        if (!m) return line;
        let rest = m[2];
        while (/^-\w+\s+\S+\s/.test(rest)) rest = rest.replace(/^-\w+\s+\S+\s+/, '');   // ('-clamp on': three.js reads it as the file name)
        let p = rest.trim().replace(/\\/g, '/');
        if (lc(p).startsWith(lc(ROOT) + '/')) p = '../' + p.slice(ROOT.length + 1);
        else if (/^bg\.obj_textures\//.test(p)) {
            const file = p.split('/').pop();
            fs.mkdirSync(path.join(OUT, 'part_obj_textures'), { recursive: true });
            fs.copyFileSync(path.join(WORK, 'bg.obj_textures', file), path.join(OUT, 'part_obj_textures', file));
            p = 'part_obj_textures/' + file;
        }
        return `${m[1]} ${p}`;
    }).join('\n');
}
const bgMtlFile = path.join(OUT, 'materials.mtl');
const bgMats = parseMtl(fs.readFileSync(bgMtlFile, 'utf8'));
const byBody = new Map();
for (const [n, b] of bgMats) if (!byBody.has(b)) byBody.set(b, n);
const suffixOf = (n) => (/_(\d+)$/.exec(n) || [null, ''])[1];
const added = new Map();
let tag = 0;
const matMap = new Map();
for (const [n, raw] of parseMtl(fs.readFileSync(RAW + '.mtl', 'utf8'))) {
    const body = normalise(raw);
    if (bgMats.get(n) === body) { matMap.set(n, n); continue; }
    const same = byBody.get(body);
    // (another name only where it means the same to the game: mapLoader.js classifies by name and the _0 / _1 suffix)
    if (same && suffixOf(same) === suffixOf(n) && same.replace(/_B\d+(?=_|$)/, '').replace(/\d+/g, '#') === n.replace(/\d+/g, '#')) { matMap.set(n, same); continue; }
    let name = n;
    if (bgMats.has(n) || added.has(n)) { const suf = suffixOf(n); const base = suf ? n.slice(0, -(suf.length + 1)) : n; name = `${base}_B${tag++}${suf ? '_' + suf : ''}`; }
    added.set(name, body); byBody.set(body, name); matMap.set(n, name);
}
log(matMap.size, 'materials,', added.size, 'new');

// 4. split in file order (vertices re-indexed per part), the ground strips last
const V = [], VT = [], VN = [];
let part = null, partNo = 0;
fs.rmSync(PARTS_TMP, { recursive: true, force: true });
fs.mkdirSync(PARTS_TMP, { recursive: true });
const HEADER = `# Bowling Green map part (tools/exportBg.mjs from OSM2World)\n# Coordinate origin (0,0,0): lat 41.376, lon -83.6564, ele 0\n\nmtllib materials.mtl\n\n`;
function newPart() { part = { out: [HEADER], bytes: 0, v: new Map(), vt: new Map(), vn: new Map(), nv: 0, nvt: 0, nvn: 0, g: null }; }
function flushPart() {
    if (!part || part.bytes === 0) return;
    fs.writeFileSync(path.join(PARTS_TMP, `part${String(partNo++).padStart(4, '0')}.obj`), part.out.join(''));
    part = null;
}
function emit(o) {
    if (!part) newPart();
    const P = part, out = [];
    if (o.g !== P.g) { out.push(`g ${o.g}\n`); P.g = o.g; }
    out.push(`o ${o.name}\n`);
    const ref = (map, arr, key, i, tagName) => {
        let k = map.get(i);
        if (k === undefined) { k = ++P[key]; map.set(i, k); out.push(`${tagName} ${arr[i - 1]}\n`); }
        return k;
    };
    for (const l of o.lines) {
        if (l.charCodeAt(0) !== 102) { out.push(l + '\n'); continue; }   // (not 'f')
        const vs = l.slice(2).trim().split(/\s+/).map((c) => {
            const [a, b, n] = c.split('/');
            return [ref(P.v, V, 'nv', +a, 'v'), b ? ref(P.vt, VT, 'nvt', +b, 'vt') : '', n ? ref(P.vn, VN, 'nvn', +n, 'vn') : ''];
        });
        out.push('f ' + vs.map(([a, b, n]) => (n !== '' ? `${a}/${b}/${n}` : b !== '' ? `${a}/${b}` : `${a}`)).join(' ') + '\n');
    }
    const s = out.join('');
    P.out.push(s);
    P.bytes += s.length;
    if (P.bytes >= PART_BYTES) flushPart();
}
const ground = [];
let cur = null, g = '', mats = new Set(), lastMat = null;   // an OBJ's usemtl carries on into the objects after it
const done = () => {
    if (!cur) return;
    if (cur.lines.some((l) => l.charCodeAt(0) === 102)) {
        if (/^SurfaceArea/.test(cur.name) && mats.size === 1 && /^TERRAIN_DEFAULT/.test([...mats][0])) ground.push(cur); else emit(cur);
    }
    cur = null; mats = new Set();
};
const rl = readline.createInterface({ input: fs.createReadStream(RAW), crlfDelay: Infinity });
for await (const line of rl) {
    const c = line.charCodeAt(0);
    if (c === 118) {   // v
        if (line.startsWith('v ')) V.push(line.slice(2).trim());
        else if (line.startsWith('vt ')) VT.push(line.slice(3).trim());
        else if (line.startsWith('vn ')) VN.push(line.slice(3).trim());
    } else if (line.startsWith('o ')) { done(); cur = { g, name: line.slice(2).trim(), lines: lastMat ? ['usemtl ' + lastMat] : [] }; if (lastMat) mats.add(lastMat); }
    else if (line.startsWith('g ')) { done(); g = line.slice(2).trim(); }
    else if (cur && line.startsWith('usemtl ')) { const m = matMap.get(line.slice(7).trim()) || line.slice(7).trim(); lastMat = m; if (cur.lines.length === 1 && cur.lines[0].startsWith('usemtl ')) { cur.lines.length = 0; mats.clear(); } mats.add(m); cur.lines.push('usemtl ' + m); }
    else if (cur && (c === 102 || line.startsWith('s '))) cur.lines.push(line);
}
done();
flushPart();
const terrainFirst = partNo;
for (const o of ground) emit(o);
flushPart();
if (!ground.length) {
    // (this OSM2World writes no ground strips: the ones /mapfinal has carry over; they're flat grass under the town,
    // the roads drawn over them)
    const pp0 = fs.readFileSync(path.join(ROOT, 'js/game/mapPartParse.js'), 'utf8');
    const a = +/terrainFirst: (\d+)/.exec(pp0)[1], b = +/terrainLast: (\d+)/.exec(pp0)[1];
    for (let i = a; i <= b; i++) fs.copyFileSync(path.join(OUT, `part${String(i).padStart(4, '0')}.obj`), path.join(PARTS_TMP, `part${String(partNo++).padStart(4, '0')}.obj`));
    log('ground strips carried over from /mapfinal', a, '..', b);
}
const terrainLast = partNo - 1;
log(partNo, 'parts; ground strips', terrainFirst, '..', terrainLast);

// 5. into /mapfinal: the new materials appended, the old parts replaced, the range in mapPartParse.js
if (added.size) fs.appendFileSync(bgMtlFile, '\n# added by tools/exportBg.mjs\n\n' + [...added].map(([n, b]) => `newmtl ${n}\n${b}\n`).join('\n'));
for (const f of fs.readdirSync(OUT)) if (/^part\d{4}\.obj$/.test(f)) fs.rmSync(path.join(OUT, f));
for (const f of fs.readdirSync(PARTS_TMP)) fs.renameSync(path.join(PARTS_TMP, f), path.join(OUT, f));
const pp = path.join(ROOT, 'js/game/mapPartParse.js');
let src = fs.readFileSync(pp, 'utf8');
src = src.replace(/terrainFirst: \d+/, `terrainFirst: ${terrainFirst}`).replace(/terrainLast: \d+/, `terrainLast: ${terrainLast}`)
    .replace(/part\d{4} \.\. part\d{4} are the flat TERRAIN_DEFAULT ground strips/, `part${String(terrainFirst).padStart(4, '0')} .. part${String(terrainLast).padStart(4, '0')} are the flat TERRAIN_DEFAULT ground strips`);
fs.writeFileSync(pp, src);
log('done: /mapfinal rewritten; now re-run the map bakes (see the header)');
