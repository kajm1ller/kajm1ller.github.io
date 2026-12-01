#!/usr/bin/env node
/**
 * Cuts Toledo (toledoConfig.mjs TOLEDO_BBOX) out of Geofabrik's Ohio extract into OSM2World region files,
 * .cache/toledo/regions/rRC.osm, plus one combined .cache/toledo/toledo.osm for the data bakes.
 *
 *  - Everything Bowling Green's extract (newmap2/.../map.osm) already has is left out (its ways and
 *    relations; its tagged nodes lose their tags), so nothing along the seam is drawn twice.
 *  - Every way / multipolygon / tagged node is in exactly one region (the one its first node inside the
 *    box falls in); a region also carries the untagged nodes and tag-less member ways its things need.
 *  - Each file's <bounds> is centred on BG's OSM2World origin, so the export lands in /mapfinal's frame.
 *
 *   curl -L -o .cache/toledo/geofabrik/ohio-latest.osm.pbf https://download.geofabrik.de/north-america/us/ohio-latest.osm.pbf
 *   node --max-old-space-size=12000 tools/toledo/extractToledo.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scanPbf } from './pbf.mjs';
import { TOLEDO_BBOX, REGION_GRID, fakeBoundsXml } from './toledoConfig.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PBF = path.join(ROOT, '.cache/toledo/geofabrik/ohio-latest.osm.pbf');
const BG_OSM = path.join(ROOT, 'newmap2/OSM2World-latest-bin/map.osm');
const OUT_DIR = path.join(ROOT, '.cache/toledo/regions');
const COMBINED = path.join(ROOT, '.cache/toledo/toledo.osm');
// relation types OSM2World draws (route / boundary / network relations would drag in hundreds of km)
const AREA_RELATIONS = new Set(['multipolygon', 'building']);

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);

/** Sorted set of ids in a Float64Array (binary search): millions of ids without a Map's overhead. */
class IdList {
    constructor() { this.a = new Float64Array(1 << 16); this.n = 0; this.sorted = true; }
    add(id) {
        if (this.n === this.a.length) { const b = new Float64Array(this.a.length * 2); b.set(this.a); this.a = b; }
        if (this.n && id < this.a[this.n - 1]) this.sorted = false;
        this.a[this.n++] = id;
    }
    finish() {
        this.a = this.a.subarray(0, this.n);
        if (!this.sorted) this.a.sort();
        // dedupe
        let w = 0;
        for (let i = 0; i < this.n; i++) if (i === 0 || this.a[i] !== this.a[w - 1]) this.a[w++] = this.a[i];
        this.a = this.a.slice(0, w); this.n = w; this.sorted = true;
        return this;
    }
    indexOf(id) {
        let lo = 0, hi = this.n - 1;
        const a = this.a;
        while (lo <= hi) { const m = (lo + hi) >> 1; const v = a[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; }
        return -1;
    }
    has(id) { return this.indexOf(id) >= 0; }
}

// --- Bowling Green's extract: what it already draws -------------------------------------------------
log('reading BG extract');
const bgWays = new Set(), bgRels = new Set(), bgTagged = new Set();
{
    const s = fs.readFileSync(BG_OSM, 'utf8');
    for (const m of s.matchAll(/<way id="(\d+)"/g)) bgWays.add(+m[1]);
    for (const m of s.matchAll(/<relation id="(\d+)"/g)) bgRels.add(+m[1]);
    for (const m of s.matchAll(/<node id="(\d+)"[^>]*[^/]>\s*<tag/g)) bgTagged.add(+m[1]);
}
log(`BG: ${bgWays.size} ways, ${bgRels.size} relations, ${bgTagged.size} tagged nodes`);

const { minLat, minLon, maxLat, maxLon } = TOLEDO_BBOX;
const inBox = (la, lo) => la > minLat && la <= maxLat && lo >= minLon && lo <= maxLon;
const regionOf = (la, lo) => {
    const r = Math.min(REGION_GRID.rows - 1, Math.max(0, Math.floor((la - minLat) / (maxLat - minLat) * REGION_GRID.rows)));
    const c = Math.min(REGION_GRID.cols - 1, Math.max(0, Math.floor((lo - minLon) / (maxLon - minLon) * REGION_GRID.cols)));
    return r * REGION_GRID.cols + c;
};
const NREG = REGION_GRID.rows * REGION_GRID.cols;

log('reading', PBF);
const file = fs.readFileSync(PBF);

// --- pass 1: nodes inside the box (id order, so the list stays sorted) -----------------------------
const boxIds = new IdList();
let boxReg = new Uint8Array(1 << 20);
scanPbf(file, {
    node(id, la, lo) {
        if (!inBox(la, lo)) return;
        if (boxIds.n === boxReg.length) { const b = new Uint8Array(boxReg.length * 2); b.set(boxReg); boxReg = b; }
        boxReg[boxIds.n] = regionOf(la, lo);
        boxIds.add(id);
    },
});
boxIds.finish();
log(`pass 1: ${boxIds.n} nodes in the box`);

// --- pass 2: ways touching the box ------------------------------------------------------------------
const ways = new Map();   // id -> { refs, tags, reg }   (reg -1: only a member of a multipolygon, tags dropped)
scanPbf(file, {
    way(id, refs, tags) {
        if (bgWays.has(id)) return;
        for (const r of refs) {
            const i = boxIds.indexOf(r);
            if (i >= 0) { ways.set(id, { refs, tags, reg: boxReg[i] }); return; }
        }
    },
});
log(`pass 2: ${ways.size} ways`);

// --- pass 3: multipolygons with a member in the box ---------------------------------------------------
const rels = [];
const missingWays = new Set();
scanPbf(file, {
    relation(id, members, tags) {
        if (bgRels.has(id) || !AREA_RELATIONS.has(tags.type)) return;
        let reg = -1;
        for (const m of members) {
            if (m.type === 'way' && ways.has(m.ref)) { reg = ways.get(m.ref).reg; break; }
            if (m.type === 'node') { const i = boxIds.indexOf(m.ref); if (i >= 0) { reg = boxReg[i]; break; } }
        }
        if (reg < 0) return;
        rels.push({ id, members: members.filter((m) => m.type !== 'relation'), tags, reg });
        for (const m of members) if (m.type === 'way' && !ways.has(m.ref)) missingWays.add(m.ref);
    },
});
log(`pass 3: ${rels.length} multipolygons, ${missingWays.size} member ways outside`);

// --- pass 4: those member ways (geometry only: BG or outside the box, so never drawn as themselves) ---
scanPbf(file, {
    way(id, refs) { if (missingWays.has(id)) ways.set(id, { refs, tags: {}, reg: -1 }); },
});

// which regions need which ways / nodes
const regWays = Array.from({ length: NREG }, () => new Set());
for (const [id, w] of ways) if (w.reg >= 0) regWays[w.reg].add(id);
for (const rel of rels) for (const m of rel.members) if (m.type === 'way' && ways.has(m.ref)) regWays[rel.reg].add(m.ref);
const neededIds = new IdList();
for (const w of ways.values()) for (const r of w.refs) neededIds.add(r);
for (const rel of rels) for (const m of rel.members) if (m.type === 'node') neededIds.add(m.ref);
neededIds.finish();
log(`${neededIds.n} nodes needed by ways`);

// --- pass 5: node coordinates and tags ----------------------------------------------------------------
const nLat = new Float64Array(neededIds.n), nLon = new Float64Array(neededIds.n);
const nodeTags = new Map();   // id -> tags (needed nodes)
const taggedOwn = Array.from({ length: NREG }, () => []);   // [id, lat, lon, tags] of standalone tagged nodes per region
scanPbf(file, {
    node(id, la, lo, tags) {
        const i = neededIds.indexOf(id);
        if (i >= 0) { nLat[i] = la; nLon[i] = lo; }
        if (tags && !bgTagged.has(id) && inBox(la, lo)) {
            if (i >= 0) nodeTags.set(id, tags);
            else taggedOwn[regionOf(la, lo)].push([id, la, lo, tags]);
        }
    },
});
log('pass 5 done');

// --- write ------------------------------------------------------------------------------------------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const tagXml = (tags) => Object.entries(tags).map(([k, v]) => `\n    <tag k="${esc(k)}" v="${esc(v)}"/>`).join('');
const nodeXml = (id, la, lo, tags) => tags
    ? `  <node id="${id}" lat="${la.toFixed(7)}" lon="${lo.toFixed(7)}">${tagXml(tags)}\n  </node>\n`
    : `  <node id="${id}" lat="${la.toFixed(7)}" lon="${lo.toFixed(7)}"/>\n`;
const wayXml = (id, w, withTags) => `  <way id="${id}">` + w.refs.map((r) => `\n    <nd ref="${r}"/>`).join('') + (withTags ? tagXml(w.tags) : '') + '\n  </way>\n';
const relXml = (rel) => `  <relation id="${rel.id}">` + rel.members.map((m) => `\n    <member type="${m.type}" ref="${m.ref}" role="${esc(m.role)}"/>`).join('') + tagXml(rel.tags) + '\n  </relation>\n';

// the region that owns a needed node's tags: the region of its first owning way
const nodeOwner = new Map();
for (const [id, w] of ways) if (w.reg >= 0) for (const r of w.refs) if (nodeTags.has(r) && !nodeOwner.has(r)) nodeOwner.set(r, w.reg);

fs.mkdirSync(OUT_DIR, { recursive: true });
const head = `<?xml version="1.0" encoding="UTF-8"?>\n<osm version="0.6" generator="kajsim extractToledo">\n  ${fakeBoundsXml()}\n`;
const combined = fs.openSync(COMBINED, 'w');
fs.writeSync(combined, head.replace('kajsim extractToledo', 'kajsim extractToledo (combined)'));
const combinedNodes = new Set();
const summary = [];
for (let reg = 0; reg < NREG; reg++) {
    const r = Math.floor(reg / REGION_GRID.cols), c = reg % REGION_GRID.cols;
    const name = `r${r}${c}.osm`;
    const fd = fs.openSync(path.join(OUT_DIR, name), 'w');
    fs.writeSync(fd, head);
    const ids = new Set();
    for (const wid of regWays[reg]) for (const n of ways.get(wid).refs) ids.add(n);
    for (const rel of rels) if (rel.reg === reg) for (const m of rel.members) if (m.type === 'node') ids.add(m.ref);
    const sortedIds = [...ids].sort((a, b) => a - b);
    let buf = '';
    const flush = (f, force) => { if (buf.length > (force ? 0 : 1 << 22)) { fs.writeSync(f, buf); buf = ''; } };
    for (const id of sortedIds) {
        const i = neededIds.indexOf(id);
        const tags = nodeOwner.get(id) === reg ? nodeTags.get(id) : null;
        buf += nodeXml(id, nLat[i], nLon[i], tags);
        flush(fd);
    }
    for (const [id, la, lo, tags] of taggedOwn[reg]) { buf += nodeXml(id, la, lo, tags); flush(fd); }
    let nw = 0;
    for (const wid of [...regWays[reg]].sort((a, b) => a - b)) { const w = ways.get(wid); buf += wayXml(wid, w, w.reg === reg); nw++; flush(fd); }
    let nr = 0;
    for (const rel of rels) if (rel.reg === reg) { buf += relXml(rel); nr++; flush(fd); }
    buf += '</osm>\n';
    flush(fd, true);
    fs.closeSync(fd);
    summary.push(`${name}: ${sortedIds.length + taggedOwn[reg].length} nodes, ${nw} ways, ${nr} relations, ${(fs.statSync(path.join(OUT_DIR, name)).size / 1e6).toFixed(0)} MB`);
}
// combined file (for the data bakes): every node once, with its tags
{
    let buf = '';
    const flush = (force) => { if (buf.length > (force ? 0 : 1 << 22)) { fs.writeSync(combined, buf); buf = ''; } };
    const all = [];
    for (let i = 0; i < neededIds.n; i++) all.push([neededIds.a[i], nLat[i], nLon[i], nodeTags.get(neededIds.a[i]) || null]);
    for (const list of taggedOwn) for (const n of list) all.push(n);
    all.sort((a, b) => a[0] - b[0]);
    for (const [id, la, lo, tags] of all) { if (combinedNodes.has(id)) continue; buf += nodeXml(id, la, lo, tags); flush(); }
    for (const [id, w] of [...ways].sort((a, b) => a[0] - b[0])) { buf += wayXml(id, w, w.reg >= 0); flush(); }
    for (const rel of rels) { buf += relXml(rel); flush(); }
    buf += '</osm>\n';
    flush(true);
    fs.closeSync(combined);
}
log('regions:\n  ' + summary.join('\n  '));
log(`combined: ${COMBINED} (${(fs.statSync(COMBINED).size / 1e6).toFixed(0)} MB)`);
