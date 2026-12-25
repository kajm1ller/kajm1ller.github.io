#!/usr/bin/env node
/**
 * tools/ohio/buildOhioNav.mjs
 *
 * What people outside Bowling Green walk on, sit on, live and shop in, for every town in mapohio/towns: BG's own nav
 * bake (tools/buildCityNav.mjs) run on each of Ohio's region extracts (.cache/ohio/regions, .cache/toledo/regions, with
 * the buildings of mapohio/bld that OSM lacks), cut into 1600 m tiles round the player (js/game/townNav.js):
 *   mapohio/nav/<tx>_<tz>.json   { walk, furniture, seats, hangouts, doors, parking, driveThrus } as cityNav.json's, plus
 *                                `links`: [node, x, z] of a walk that carries on in the next tile (joined by its place)
 *   mapohio/nav/index.json       { version, tile, tiles: [key, ...] }
 * Streets aren't in it: the statewide traffic has its own (mapohio/roads). BG's box and the modelled towns with a nav of
 * their own (js/game/data/towns/index.json) are left out.
 *
 *   node --max-old-space-size=8000 tools/ohio/buildOhioNav.mjs [jobs=6]     (~5 min; after buildOhioTowns.mjs)
 */
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'mapohio/nav'), TMP = path.join(ROOT, '.cache/ohio/nav'), TOWNS = path.join(ROOT, 'mapohio/towns');
export const TILE = 1600;
const BG = [-9984, -9088, 6016, 7552];   // config.js BG_BOUNDS

/** Cuts a baked nav (decimetres) into tiles: Map key -> tile. keep(x, z) in metres: whether anything there is wanted. */
export function cut(nav, keep, size = TILE) {
    const tiles = new Map(), D = size * 10;
    const keyOf = (x, z) => Math.floor(x / D) + '_' + Math.floor(z / D);
    const tileOf = (k) => { let t = tiles.get(k); if (!t) tiles.set(k, (t = { walk: { x: [], z: [], e: [] }, furniture: [], seats: [], hangouts: [], doors: [], parking: [], driveThrus: [], links: [], _n: new Map(), _c: new Map() })); return t; };
    const X = nav.walk.x, Z = nav.walk.z, n = X.length;
    const home = new Array(n);
    for (let i = 0; i < n; i++) home[i] = keep(X[i] / 10, Z[i] / 10) ? keyOf(X[i], Z[i]) : null;
    const node = (t, i) => { let k = t._n.get(i); if (k === undefined) { k = t.walk.x.length; t._n.set(i, k); t.walk.x.push(X[i]); t.walk.z.push(Z[i]); } return k; };
    for (let i = 0; i < n; i++) if (home[i]) node(tileOf(home[i]), i);
    const linked = new Set();
    const link = (k, i) => { const id = k + '/' + i; if (linked.has(id)) return; linked.add(id); const t = tiles.get(k); t.links.push(t._n.get(i), X[i], Z[i]); };
    const E = nav.walk.e;
    for (let q = 0; q < E.length; q += 3) {
        const a = E[q], b = E[q + 1], k = home[a];
        if (!k || !home[b]) continue;
        const t = tileOf(k);
        t.walk.e.push(node(t, a), node(t, b), E[q + 2]);
        // (across an edge: the far end is in both tiles, and joined up when both are here)
        if (home[b] !== k) { link(k, b); link(home[b], b); }
    }
    for (let i = 0; i < nav.furniture.length; i += 4) { const [ty, x, z, y] = nav.furniture.slice(i, i + 4); if (keep(x / 10, z / 10)) tileOf(keyOf(x, z)).furniture.push(ty, x, z, y); }
    // (what's reached from a walk node goes in that node's tile, so its access is always here)
    for (let i = 0; i < nav.seats.length; i += 6) {
        const s = nav.seats.slice(i, i + 6), k = home[s[3]];
        if (!k) continue;
        const t = tiles.get(k);
        if (!t._c.has(s[4])) t._c.set(s[4], t._c.size);
        t.seats.push(s[0], s[1], s[2], t._n.get(s[3]), t._c.get(s[4]), s[5]);
    }
    for (let i = 0; i < nav.hangouts.length; i += 3) { const k = home[nav.hangouts[i + 2]]; if (k) { const t = tiles.get(k); t.hangouts.push(nav.hangouts[i], nav.hangouts[i + 1], t._n.get(nav.hangouts[i + 2])); } }
    for (let i = 0; i < nav.doors.length; i += 4) { const k = home[nav.doors[i + 2]]; if (k) { const t = tiles.get(k); t.doors.push(nav.doors[i], nav.doors[i + 1], t._n.get(nav.doors[i + 2]), nav.doors[i + 3]); } }
    for (let i = 0; i < nav.parking.length; i += 3) { const x = nav.parking[i], z = nav.parking[i + 1]; if (keep(x / 10, z / 10)) tileOf(keyOf(x, z)).parking.push(x, z, nav.parking[i + 2]); }
    for (const l of nav.driveThrus) if (keep(l[0] / 10, l[1] / 10)) tileOf(keyOf(l[0], l[1])).driveThrus.push(l);
    for (const t of tiles.values()) { delete t._n; delete t._c; }
    return tiles;
}

/** Tile b added onto tile a (two regions meet in it), in place. */
export function join(a, b) {
    const wn = a.walk.x.length;
    let cl = 0;
    for (let i = 4; i < a.seats.length; i += 6) cl = Math.max(cl, a.seats[i] + 1);
    for (const v of b.walk.x) a.walk.x.push(v);
    for (const v of b.walk.z) a.walk.z.push(v);
    for (let i = 0; i < b.walk.e.length; i += 3) a.walk.e.push(b.walk.e[i] + wn, b.walk.e[i + 1] + wn, b.walk.e[i + 2]);
    for (const v of b.furniture) a.furniture.push(v);
    for (let i = 0; i < b.seats.length; i += 6) a.seats.push(b.seats[i], b.seats[i + 1], b.seats[i + 2], b.seats[i + 3] + wn, b.seats[i + 4] + cl, b.seats[i + 5]);
    for (let i = 0; i < b.hangouts.length; i += 3) a.hangouts.push(b.hangouts[i], b.hangouts[i + 1], b.hangouts[i + 2] + wn);
    for (let i = 0; i < b.doors.length; i += 4) a.doors.push(b.doors[i], b.doors[i + 1], b.doors[i + 2] + wn, b.doors[i + 3]);
    for (const v of b.parking) a.parking.push(v);
    for (const v of b.driveThrus) a.driveThrus.push(v);
    for (let i = 0; i < b.links.length; i += 3) a.links.push(b.links[i] + wn, b.links[i + 1], b.links[i + 2]);
    return a;
}

/** The towns' 100 m cells, grown by one all round: (x, z) => bool. */
function townMask() {
    const idx = JSON.parse(fs.readFileSync(path.join(TOWNS, 'index.json'), 'utf8')), PER = idx.block / idx.cell, set = new Set();
    for (const key of idx.blocks) {
        const [bx, bz] = key.split('_').map(Number), runs = JSON.parse(fs.readFileSync(path.join(TOWNS, key + '.json'), 'utf8'));
        let i = 0;
        for (let k = 0; k < runs.length; k += 2) {
            if (runs[k]) for (let j = i; j < i + runs[k + 1]; j++) {
                const x = bx * PER + j % PER, z = bz * PER + Math.floor(j / PER);
                for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) set.add((x + a) * 100003 + z + b);
            }
            i += runs[k + 1];
        }
    }
    return (x, z) => set.has(Math.floor(x / idx.cell) * 100003 + Math.floor(z / idx.cell));
}

const bake = (osm, out) => new Promise((resolve) => {
    const p = spawn(process.execPath, ['--max-old-space-size=9000', path.join(ROOT, 'tools/buildCityNav.mjs')], { env: { ...process.env, CITYNAV_OSM: osm, CITYNAV_OBJS: '-', CITYNAV_BLD: path.join(ROOT, 'mapohio/bld'), CITYNAV_OUT: out }, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => resolve(code === 0 ? null : err.slice(-600) || `exit ${code}`));
});

async function main() {
    const t0 = Date.now(), log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
    const jobs = parseInt(process.argv[2], 10) || 6;
    const inTown = townMask();
    const own = JSON.parse(fs.readFileSync(path.join(ROOT, 'js/game/data/towns/index.json'), 'utf8')).towns.filter((t) => t.nav).map((t) => t.box);
    const inBox = (b, x, z) => x > b[0] && x < b[2] && z > b[1] && z < b[3];
    const keep = (x, z) => inTown(x, z) && !inBox(BG, x, z) && !own.some((b) => inBox(b, x, z));
    const list = ['.cache/ohio/regions', '.cache/toledo/regions'].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith('.osm')).map((f) => path.join(ROOT, d, f)));
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });
    fs.mkdirSync(TMP, { recursive: true });
    const done = new Set();
    let next = 0, bytes = 0, bad = 0;
    const tot = { nodes: 0, doors: 0, seats: 0, hangouts: 0, stalls: 0 };
    const worker = async () => {
        while (next < list.length) {
            const f = list[next++], tmp = path.join(TMP, path.basename(f, '.osm') + '.json');
            const err = await bake(f, tmp);
            if (err) { bad++; log(path.basename(f), 'FAILED', err); continue; }
            const tiles = cut(JSON.parse(fs.readFileSync(tmp, 'utf8')), keep);
            fs.unlinkSync(tmp);
            for (const [k, t] of tiles) {
                const file = path.join(OUT, k + '.json');
                const one = done.has(k) ? join(JSON.parse(fs.readFileSync(file, 'utf8')), t) : t;
                done.add(k);
                fs.writeFileSync(file, JSON.stringify(one));
                tot.nodes += t.walk.x.length; tot.doors += t.doors.length / 4; tot.seats += t.seats.length / 6; tot.hangouts += t.hangouts.length / 3; tot.stalls += t.parking.length / 3;
            }
            if (next % 20 === 0) log(next, 'of', list.length, 'regions,', done.size, 'tiles');
        }
    };
    await Promise.all(Array.from({ length: jobs }, worker));
    for (const k of done) bytes += fs.statSync(path.join(OUT, k + '.json')).size;
    fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: 1, tile: TILE, tiles: [...done] }));
    log(done.size, 'tiles,', (bytes / 1048576).toFixed(0), 'MB,', JSON.stringify(tot), bad ? `${bad} regions failed` : '');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
