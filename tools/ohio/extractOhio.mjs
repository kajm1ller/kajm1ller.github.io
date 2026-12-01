#!/usr/bin/env node
/**
 * tools/ohio/extractOhio.mjs
 *
 * Cuts the rest of Ohio (everything Bowling Green's /mapfinal and Toledo's parts don't already draw) out of Geofabrik's
 * Ohio extract into OSM2World region files, .cache/ohio/regions/oNNN.osm, for tools/ohio/bakeOhio.mjs:
 *  - regions are rectangles of a 0.05 deg grid split k-d style until each holds at most MAX_NODES nodes (dense cities get
 *    small regions, farmland big ones), numbered nearest Bowling Green first
 *  - each way / multipolygon / tagged node is in exactly one region (the one its first node inside the box is in), as in
 *    tools/toledo/extractToledo.mjs; a region also carries the untagged nodes and tag-less member ways it needs
 *  - left out: what BG's map.osm has, and what Toledo's regions drew (its tagged ways, relations and tagged nodes)
 *  - each file's <bounds> is centred on BG's OSM2World origin (the projection centre), so it lands in /mapfinal's frame
 * Done in batches of regions so memory stays bounded (44 M nodes, 5 M ways).
 *
 *   node --max-old-space-size=16000 tools/ohio/extractOhio.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scanPbf } from '../toledo/pbf.mjs';
import { O2W_ORIGIN } from '../toledo/toledoConfig.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PBF = path.join(ROOT, '.cache/toledo/geofabrik/ohio-latest.osm.pbf');
const BG_OSM = path.join(ROOT, 'newmap2/OSM2World-latest-bin/map.osm');
const TOLEDO_REGIONS = path.join(ROOT, '.cache/toledo/regions');
const OUT_DIR = path.join(ROOT, '.cache/ohio/regions');
// Ohio's box (as tools/buildOhioMap.mjs CLIP)
export const OHIO_BOX = { minLat: 38.33, maxLat: 42.33, minLon: -84.9, maxLon: -80.45 };
const BIN = 0.05, MAX_NODES = 450000, BATCH_NODES = 6e6;
const AREA_RELATIONS = new Set(['multipolygon', 'building']);

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);

/**
 * <bounds> centred on BG's OSM2World origin (its projection centre), and small: OSM2World tiles the whole of the bounds
 * with empty-terrain squares in memory even with createTerrain = false (EmptyTerrainBuilder), which ran out of heap with
 * bounds the size of Ohio. It doesn't crop the data to them (checked: a region 97 km out came through whole, its vertices
 * where the projection puts them to the 0.4 mm).
 */
function fakeBounds() {
    const hl = 0.01, ho = 0.01;
    const f = (v) => v.toFixed(7);
    return `<bounds minlat="${f(O2W_ORIGIN.lat - hl)}" minlon="${f(O2W_ORIGIN.lon - ho)}" maxlat="${f(O2W_ORIGIN.lat + hl)}" maxlon="${f(O2W_ORIGIN.lon + ho)}"/>`;
}

// --- what's already drawn -------------------------------------------------------------------------------------
log('reading what BG and Toledo already draw');
const exWays = new Set(), exRels = new Set(), exTagged = new Set();
function readExclusions(text, tagsOnly) {
    for (const m of text.matchAll(/<way id="(\d+)">([\s\S]*?)<\/way>/g)) if (!tagsOnly || m[2].includes('<tag ')) exWays.add(+m[1]);
    for (const m of text.matchAll(/<relation id="(\d+)"/g)) exRels.add(+m[1]);
    for (const m of text.matchAll(/<node id="(\d+)"[^>]*[^/]>\s*<tag/g)) exTagged.add(+m[1]);
}
{
    const bg = fs.readFileSync(BG_OSM, 'utf8');
    for (const m of bg.matchAll(/<way id="(\d+)"/g)) exWays.add(+m[1]);
    for (const m of bg.matchAll(/<relation id="(\d+)"/g)) exRels.add(+m[1]);
    for (const m of bg.matchAll(/<node id="(\d+)"[^>]*[^/]>\s*<tag/g)) exTagged.add(+m[1]);
    // Toledo's regions: a way it drew has its tags there (member-only ways were written without)
    for (const f of fs.readdirSync(TOLEDO_REGIONS).filter((n) => n.endsWith('.osm'))) readExclusions(fs.readFileSync(path.join(TOLEDO_REGIONS, f), 'utf8'), true);
}
log(`left out: ${exWays.size} ways, ${exRels.size} relations, ${exTagged.size} tagged nodes`);

const file = fs.readFileSync(PBF);
const { minLat, maxLat, minLon, maxLon } = OHIO_BOX;
const NBX = Math.ceil((maxLon - minLon) / BIN), NBZ = Math.ceil((maxLat - minLat) / BIN);
const inBox = (la, lo) => la > minLat && la <= maxLat && lo >= minLon && lo <= maxLon;
const binOf = (la, lo) => Math.min(NBZ - 1, Math.floor((la - minLat) / BIN)) * NBX + Math.min(NBX - 1, Math.floor((lo - minLon) / BIN));

// --- pass 1: nodes in the box (ids, in id order) and their bins ----------------------------------------------------
let ids = new Float64Array(1 << 24), bins = new Int32Array(1 << 24), n = 0;
const binCount = new Float64Array(NBX * NBZ);
scanPbf(file, {
    node(id, la, lo) {
        if (!inBox(la, lo)) return;
        if (n === ids.length) { const a = new Float64Array(n * 2); a.set(ids); ids = a; const b = new Int32Array(n * 2); b.set(bins); bins = b; }
        const b = binOf(la, lo);
        ids[n] = id; bins[n] = b; n++;
        binCount[b]++;
    },
});
ids = ids.subarray(0, n); bins = bins.subarray(0, n);
for (let i = 1; i < n; i++) if (ids[i] <= ids[i - 1]) throw new Error('PBF nodes not sorted by id');
const idx = (id) => { let lo = 0, hi = n - 1; while (lo <= hi) { const m = (lo + hi) >> 1, v = ids[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; } return -1; };
log(`pass 1: ${n} nodes in Ohio's box`);

// --- regions: k-d split of the bin grid -----------------------------------------------------------------------------------
const rects = [];
(function split(i0, j0, i1, j1) {
    let c = 0;
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) c += binCount[j * NBX + i];
    if (!c) return;
    if (c <= MAX_NODES || (i1 - i0 === 1 && j1 - j0 === 1)) { rects.push({ i0, j0, i1, j1, nodes: c }); return; }
    if (i1 - i0 >= j1 - j0) { const m = (i0 + i1) >> 1; split(i0, j0, m, j1); split(m, j0, i1, j1); } else { const m = (j0 + j1) >> 1; split(i0, j0, i1, m); split(i0, m, i1, j1); }
})(0, 0, NBX, NBZ);
// nearest BG first (its origin), so what you can reach soonest is baked first
const dist = (r) => Math.hypot(minLon + ((r.i0 + r.i1) / 2) * BIN - O2W_ORIGIN.lon, minLat + ((r.j0 + r.j1) / 2) * BIN - O2W_ORIGIN.lat);
rects.sort((a, b) => dist(a) - dist(b));
const regionOfBin = new Int16Array(NBX * NBZ).fill(-1);
rects.forEach((r, k) => { for (let j = r.j0; j < r.j1; j++) for (let i = r.i0; i < r.i1; i++) regionOfBin[j * NBX + i] = k; });
const regionOfNode = (k) => regionOfBin[bins[k]];
const regionOfLatLon = (la, lo) => regionOfBin[binOf(la, lo)];
log(`${rects.length} regions (largest ${Math.max(...rects.map((r) => r.nodes))} nodes)`);
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, 'regions.json'), JSON.stringify(rects.map((r, k) => ({
    name: 'o' + String(k).padStart(3, '0'), nodes: r.nodes,
    lat: [minLat + r.j0 * BIN, minLat + r.j1 * BIN].map((v) => +v.toFixed(3)), lon: [minLon + r.i0 * BIN, minLon + r.i1 * BIN].map((v) => +v.toFixed(3)),
}))));
const firstRegion = (refs) => { for (const r of refs) { const k = idx(r); if (k >= 0) return regionOfNode(k); } return -1; };

// --- relations (all, once) and the regions of their member ways -----------------------------------------------------------
const rels = [];
const memberWays = new Map();   // way id -> region (-1 outside the box)
scanPbf(file, {
    relation(id, members, tags) {
        if (exRels.has(id) || !AREA_RELATIONS.has(tags.type)) return;
        rels.push({ id, members: members.filter((m) => m.type !== 'relation'), tags, reg: -1 });
        for (const m of members) if (m.type === 'way') memberWays.set(m.ref, -1);
    },
});
scanPbf(file, { way(id, refs) { if (memberWays.has(id)) memberWays.set(id, firstRegion(refs)); } });
for (const rel of rels) {
    for (const m of rel.members) {
        if (m.type === 'way' && memberWays.get(m.ref) >= 0) { rel.reg = memberWays.get(m.ref); break; }
        if (m.type === 'node') { const k = idx(m.ref); if (k >= 0) { rel.reg = regionOfNode(k); break; } }
    }
}
log(`${rels.length} multipolygons, ${rels.filter((r) => r.reg >= 0).length} in the box`);

// --- batches of regions ---------------------------------------------------------------------------------------------------
const batches = [];
{
    let cur = [], sum = 0;
    rects.forEach((r, k) => { if (sum + r.nodes > BATCH_NODES && cur.length) { batches.push(cur); cur = []; sum = 0; } cur.push(k); sum += r.nodes; });
    if (cur.length) batches.push(cur);
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const tagXml = (tags) => Object.entries(tags).map(([k, v]) => `\n    <tag k="${esc(k)}" v="${esc(v)}"/>`).join('');
const nodeXml = (id, la, lo, tags) => tags
    ? `  <node id="${id}" lat="${la.toFixed(7)}" lon="${lo.toFixed(7)}">${tagXml(tags)}\n  </node>\n`
    : `  <node id="${id}" lat="${la.toFixed(7)}" lon="${lo.toFixed(7)}"/>\n`;
const wayXml = (id, w, withTags) => `  <way id="${id}">` + w.refs.map((r) => `\n    <nd ref="${r}"/>`).join('') + (withTags ? tagXml(w.tags) : '') + '\n  </way>\n';
const relXml = (rel) => `  <relation id="${rel.id}">` + rel.members.map((m) => `\n    <member type="${m.type}" ref="${m.ref}" role="${esc(m.role)}"/>`).join('') + tagXml(rel.tags) + '\n  </relation>\n';
const head = `<?xml version="1.0" encoding="UTF-8"?>\n<osm version="0.6" generator="kajsim extractOhio">\n  ${fakeBounds()}\n`;

let written = 0;
for (const [bi, batch] of batches.entries()) {
    const inBatch = new Set(batch);
    const ways = new Map();
    scanPbf(file, {
        way(id, refs, tags) {
            if (exWays.has(id)) return;
            const r = firstRegion(refs);
            if (r >= 0 && inBatch.has(r)) ways.set(id, { refs, tags, reg: r });
        },
    });
    const brels = rels.filter((r) => inBatch.has(r.reg));
    const missing = new Set();
    for (const rel of brels) for (const m of rel.members) if (m.type === 'way' && !ways.has(m.ref)) missing.add(m.ref);
    if (missing.size) scanPbf(file, { way(id, refs) { if (missing.has(id)) ways.set(id, { refs, tags: {}, reg: -1 }); } });
    const regWays = new Map(batch.map((k) => [k, new Set()]));
    for (const [id, w] of ways) if (w.reg >= 0) regWays.get(w.reg).add(id);
    for (const rel of brels) for (const m of rel.members) if (m.type === 'way' && ways.has(m.ref)) regWays.get(rel.reg).add(m.ref);
    // the nodes these need, and the batch's standalone tagged nodes
    const need = new Map();   // id -> [lat, lon, tags | null]
    for (const w of ways.values()) for (const r of w.refs) need.set(r, null);
    for (const rel of brels) for (const m of rel.members) if (m.type === 'node') need.set(m.ref, null);
    const standalone = new Map(batch.map((k) => [k, []]));
    scanPbf(file, {
        node(id, la, lo, tags) {
            const wanted = need.has(id);
            if (wanted) need.set(id, [la, lo, tags && !exTagged.has(id) && inBox(la, lo) ? tags : null]);
            else if (tags && !exTagged.has(id) && inBox(la, lo)) {
                const r = regionOfLatLon(la, lo);
                if (inBatch.has(r)) standalone.get(r).push([id, la, lo, tags]);
            }
        },
    });
    // a needed node's tags go with the region of the first way that owns it
    const owner = new Map();
    for (const w of ways.values()) if (w.reg >= 0) for (const r of w.refs) { const v = need.get(r); if (v && v[2] && !owner.has(r)) owner.set(r, w.reg); }
    for (const k of batch) {
        const name = 'o' + String(k).padStart(3, '0');
        const ids2 = new Set();
        for (const wid of regWays.get(k)) for (const r of ways.get(wid).refs) ids2.add(r);
        for (const rel of brels) if (rel.reg === k) for (const m of rel.members) if (m.type === 'node') ids2.add(m.ref);
        const fd = fs.openSync(path.join(OUT_DIR, name + '.osm'), 'w');
        let buf = head;
        const flush = (force) => { if (buf.length > (force ? 0 : 1 << 22)) { fs.writeSync(fd, buf); buf = ''; } };
        for (const id of [...ids2].sort((a, b) => a - b)) {
            const v = need.get(id);
            if (!v) continue;   // (a node the extract doesn't have)
            buf += nodeXml(id, v[0], v[1], owner.get(id) === k ? v[2] : null); flush();
        }
        for (const [id, la, lo, tags] of standalone.get(k)) { buf += nodeXml(id, la, lo, tags); flush(); }
        for (const wid of [...regWays.get(k)].sort((a, b) => a - b)) {
            const w = ways.get(wid);
            // (a way whose nodes the extract lacks would break OSM2World: only its nodes that exist)
            const refs = w.refs.filter((r) => need.get(r));
            if (refs.length < 2) continue;
            buf += wayXml(wid, { refs, tags: w.tags }, w.reg === k); flush();
        }
        for (const rel of brels) if (rel.reg === k) { buf += relXml(rel); flush(); }
        buf += '</osm>\n';
        flush(true);
        fs.closeSync(fd);
        written++;
    }
    log(`batch ${bi + 1}/${batches.length}: ${batch.length} regions, ${ways.size} ways (${written}/${rects.length} written)`);
}
log('done:', OUT_DIR);
