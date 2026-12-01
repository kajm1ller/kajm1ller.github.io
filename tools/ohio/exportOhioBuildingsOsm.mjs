#!/usr/bin/env node
/**
 * tools/ohio/exportOhioBuildingsOsm.mjs
 *
 * The OSM half of Ohio's detailed buildings (realBuildings.js, streamed by mapStream.js), for
 * tools/ohio/buildOhioBuildingAttrs.py, as newline-delimited JSON in .cache/ohio/ (lon / lat):
 *   bld_osm.ndjson    every building outside Bowling Green (BG has its own data/buildings.json): ways, and each outer
 *                     ring of building multipolygons ({ id, r: [lon, lat, ...] closed, t: {tags it uses} })
 *   bld_poi.ndjson    named shops / amenities / offices / tourism points ({ x: lon, y: lat, t }): most of Ohio's businesses
 *                     are mapped as a point inside their building, which then gets its name and sign
 *   bld_roads.ndjson  the streets (each building faces the nearest)
 *
 *   node --max-old-space-size=16000 tools/ohio/exportOhioBuildingsOsm.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scanPbf } from '../toledo/pbf.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PBF = path.join(ROOT, '.cache/toledo/geofabrik/ohio-latest.osm.pbf');
const OUT = path.join(ROOT, '.cache/ohio');
const BOX = { minLat: 38.33, maxLat: 42.33, minLon: -84.9, maxLon: -80.45 };
const ROADS = new Set(['residential', 'tertiary', 'secondary', 'primary', 'unclassified', 'living_street', 'trunk', 'tertiary_link', 'secondary_link', 'primary_link']);
const KEEP = ['building', 'height', 'building:levels', 'roof:shape', 'roof:colour', 'building:colour', 'building:material', 'roof:material', 'shop', 'amenity', 'office', 'tourism', 'name', 'brand'];
const POI_AMENITY = /^(restaurant|fast_food|cafe|bar|pub|bank|pharmacy|cinema|theatre|library|post_office|clinic|dentist|doctors|ice_cream|nightclub|fuel|car_wash|veterinary|school|place_of_worship|townhall|police|fire_station|community_centre|hospital|marketplace|bicycle_rental|car_rental)$/;
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);

// BG's own (data/buildings.json keys are its OSM way ids)
const bg = new Set(Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, 'js/game/data/buildings.json'), 'utf8'))).map(Number));
const file = fs.readFileSync(PBF);
/** Sorted ids (Float64Array, binary search): tens of millions, past what a Set holds. */
class IdList {
    constructor() { this.a = new Float64Array(1 << 22); this.n = 0; }
    add(id) { if (this.n === this.a.length) { const b = new Float64Array(this.n * 2); b.set(this.a); this.a = b; } this.a[this.n++] = id; }
    finish() { const a = this.a.subarray(0, this.n).sort(); let w = 0; for (let i = 0; i < a.length; i++) if (i === 0 || a[i] !== a[w - 1]) a[w++] = a[i]; this.a = a.slice(0, w); this.n = w; return this; }
    indexOf(id) { let lo = 0, hi = this.n - 1; const a = this.a; while (lo <= hi) { const m = (lo + hi) >> 1, v = a[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; } return -1; }
}
const pick = (t) => { const o = {}; for (const k of KEEP) if (t[k] !== undefined) o[k] = t[k]; return o; };

// building multipolygons: their member ways
const rels = [], member = new Map();
scanPbf(file, {
    relation(id, members, t) {
        if (t.type !== 'multipolygon' || !t.building || t.building === 'no') return;
        const outer = members.filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => m.ref);
        rels.push({ id, outer, t: pick(t) });
        for (const w of outer) member.set(w, null);
    },
});
// ways: buildings, roads, multipolygon members
const ways = [], roads = [];
const need = new IdList();
scanPbf(file, {
    way(id, refs, t) {
        if (member.has(id)) { member.set(id, refs); for (const r of refs) need.add(r); }
        if (t.building && t.building !== 'no' && !bg.has(id) && refs.length >= 4 && refs[0] === refs[refs.length - 1]) {
            ways.push({ id, refs, t: pick(t) }); for (const r of refs) need.add(r);
        } else if (t.highway && ROADS.has(t.highway)) { roads.push(refs); for (const r of refs) need.add(r); }
    },
});
need.finish();
log(`${ways.length} building ways, ${rels.length} building multipolygons, ${roads.length} streets; ${need.n} nodes`);
// node coordinates (only those needed) and POIs
const LON = new Float64Array(need.n).fill(NaN), LAT = new Float64Array(need.n);
const poi = fs.createWriteStream(path.join(OUT, 'bld_poi.ndjson'));
let nPoi = 0;
scanPbf(file, {
    node(id, la, lo, t) {
        const i = need.indexOf(id);
        if (i >= 0) { LON[i] = lo; LAT[i] = la; }
        if (t && t.name && la > BOX.minLat && la < BOX.maxLat && lo > BOX.minLon && lo < BOX.maxLon && (t.shop || t.office || t.tourism || (t.amenity && POI_AMENITY.test(t.amenity)))) {
            poi.write(JSON.stringify({ x: +lo.toFixed(7), y: +la.toFixed(7), t: pick(t) }) + '\n'); nPoi++;
        }
    },
});
poi.end();
const coords = (refs) => { const o = []; for (const r of refs) { const i = need.indexOf(r); if (i < 0 || Number.isNaN(LON[i])) return null; o.push(+LON[i].toFixed(7), +LAT[i].toFixed(7)); } return o; };
const inBox = (r) => r[1] > BOX.minLat && r[1] < BOX.maxLat && r[0] > BOX.minLon && r[0] < BOX.maxLon;
const bo = fs.createWriteStream(path.join(OUT, 'bld_osm.ndjson'));
let nb = 0;
for (const w of ways) { const r = coords(w.refs); if (!r || !inBox(r)) continue; bo.write(JSON.stringify({ id: String(w.id), r, t: w.t }) + '\n'); nb++; }
// multipolygon outer rings (chained ways), each a building of its own: r<rel id>_<k>
for (const rel of rels) {
    const parts = rel.outer.map((w) => member.get(w)).filter(Boolean).map((r) => r.slice());
    const rings = [];
    while (parts.length) {
        let c = parts.pop(), grew = true;
        while (grew && c[0] !== c[c.length - 1]) {
            grew = false;
            for (let i = 0; i < parts.length; i++) {
                const d = parts[i];
                if (d[0] === c[c.length - 1]) c = c.concat(d.slice(1));
                else if (d[d.length - 1] === c[c.length - 1]) c = c.concat(d.slice(0, -1).reverse());
                else if (d[d.length - 1] === c[0]) c = d.concat(c.slice(1));
                else if (d[0] === c[0]) c = d.slice().reverse().concat(c.slice(1));
                else continue;
                parts.splice(i, 1); grew = true; break;
            }
        }
        if (c[0] === c[c.length - 1] && c.length >= 4) rings.push(c);
    }
    rings.forEach((refs, k) => { const r = coords(refs); if (!r || !inBox(r)) return; bo.write(JSON.stringify({ id: `r${rel.id}_${k}`, r, t: rel.t }) + '\n'); nb++; });
}
bo.end();
const ro = fs.createWriteStream(path.join(OUT, 'bld_roads.ndjson'));
let nr = 0;
for (const refs of roads) { const r = coords(refs); if (!r) continue; ro.write(JSON.stringify(r) + '\n'); nr++; }
ro.end();
await new Promise((res) => ro.on('finish', res));
log(`wrote ${nb} buildings, ${nPoi} business points, ${nr} streets to ${OUT}`);
