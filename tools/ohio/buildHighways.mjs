#!/usr/bin/env node
/**
 * tools/ohio/buildHighways.mjs
 *
 * Every motorway and trunk road in Ohio (Bowling Green's I-75 and US-6 too), for js/game/highwayTraffic.js, from the
 * Geofabrik Ohio .osm.pbf into mapohio/highways.json:
 *   { ways: [[flags, lanesFwd, lanesBack, speed (dm/s), width (dm), a, b, x0, z0, x1, z1, ...], ...] }   (decimetres)
 *   flags: 1 one way, 2 on a bridge (or layer > 0), 4 motorway (else trunk). A one-way way reversed by oneway=-1 is
 *   stored in its travel direction. a / b: its end nodes (small integers shared by the ways that meet there), so the
 *   cars can carry on from one way to the next. Width: the tag, else tools/usRoadWidths.mjs (what OSM2World drew).
 *
 *   node --max-old-space-size=12000 tools/ohio/buildHighways.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scanPbf } from '../toledo/pbf.mjs';
import { O2W_ORIGIN } from '../toledo/toledoConfig.mjs';
import { usRoadWidth } from '../usRoadWidths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PBF = path.join(ROOT, '.cache/toledo/geofabrik/ohio-latest.osm.pbf');
const OUT = path.join(ROOT, 'mapohio/highways.json');
const OHIO_BOX = { minLat: 38.33, maxLat: 42.33, minLon: -84.9, maxLon: -80.45 };
const MAP_OFFSET = { x: -2324.73, z: -748.02 };
const MPH = 0.44704;

const R = 6378137, D2R = Math.PI / 180, K = R * Math.cos(O2W_ORIGIN.lat * D2R);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const Y0 = mercY(O2W_ORIGIN.lat);
const projX = (lon) => (lon - O2W_ORIGIN.lon) * D2R * K + MAP_OFFSET.x;
const projZ = (lat) => -(mercY(lat) - Y0) * K + MAP_OFFSET.z;
const dm = (v) => Math.round(v * 10);

/** "65 mph" / "100" (km/h) -> m/s, or null */
export function parseSpeed(v) {
    if (!v) return null;
    const m = /^(\d+(?:\.\d+)?)\s*(mph)?/.exec(String(v).trim());
    if (!m) return null;
    return parseFloat(m[1]) * (m[2] ? MPH : 1 / 3.6);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
    const file = fs.readFileSync(PBF);
    // ways first (the nodes they use), then the nodes' positions
    const ways = [];
    const need = new Set();
    scanPbf(file, {
        way(id, refs, t) {
            if (t.highway !== 'motorway' && t.highway !== 'trunk') return;
            if (t.area === 'yes') return;
            if (refs.length < 2) return;
            ways.push({ refs, t });
            for (const r of refs) need.add(r);
        },
    });
    const pos = new Map();
    scanPbf(file, {
        node(id, la, lo) {
            if (!need.has(id)) return;
            if (la < OHIO_BOX.minLat - 0.2 || la > OHIO_BOX.maxLat + 0.2 || lo < OHIO_BOX.minLon - 0.2 || lo > OHIO_BOX.maxLon + 0.2) return;
            pos.set(id, [projX(lo), projZ(la)]);
        },
    });
    const nodeIdx = new Map();
    const ni = (id) => { let k = nodeIdx.get(id); if (k === undefined) nodeIdx.set(id, (k = nodeIdx.size)); return k; };
    const out = [];
    let km = 0;
    for (const { refs: r0, t } of ways) {
        const motorway = t.highway === 'motorway';
        const oneway = ['yes', '1', 'true', '-1'].includes(t.oneway) || (motorway && t.oneway !== 'no');
        let refs = r0.filter((r) => pos.has(r));
        if (refs.length < 2) continue;
        if (t.oneway === '-1') refs = refs.slice().reverse();
        const lanes = parseInt(t.lanes, 10) || (oneway ? 2 : 4);
        let fwd = parseInt(t['lanes:forward'], 10), back = parseInt(t['lanes:backward'], 10);
        if (oneway) { fwd = lanes; back = 0; } else if (!(fwd > 0 && back > 0)) { fwd = Math.max(1, Math.ceil(lanes / 2)); back = Math.max(1, lanes - fwd); }
        const speed = parseSpeed(t.maxspeed) || (motorway ? 65 * MPH : 55 * MPH);
        const width = parseFloat(t.width) || usRoadWidth({ ...t, highway: t.highway }) || (3.6 * (fwd + back) + 4.2);
        const flags = (oneway ? 1 : 0) | ((t.bridge && t.bridge !== 'no') || parseInt(t.layer, 10) > 0 ? 2 : 0) | (motorway ? 4 : 0);
        const row = [flags, fwd, back, dm(speed), dm(width), ni(refs[0]), ni(refs[refs.length - 1])];
        let px = null, pz = null;
        for (const r of refs) {
            const [x, z] = pos.get(r);
            if (px !== null) km += Math.hypot(x - px, z - pz) / 1000;
            row.push(dm(x), dm(z));
            px = x; pz = z;
        }
        out.push(row);
    }
    fs.writeFileSync(OUT, JSON.stringify({ version: 1, ways: out }));
    console.log(`${out.length} ways, ${km.toFixed(0)} km of motorway / trunk, ${nodeIdx.size} end nodes -> ${path.relative(ROOT, OUT)} (${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB)`);
}
