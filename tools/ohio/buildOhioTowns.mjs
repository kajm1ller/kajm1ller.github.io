#!/usr/bin/env node
/**
 * tools/ohio/buildOhioTowns.mjs
 *
 * Every city, town and village in Ohio outside Bowling Green, divided into seven regions as BG is into districts
 * (js/game/districts.js, js/game/towns.js), from the Geofabrik Ohio .osm.pbf (where the towns, parks, schools and
 * industrial land are) and mapohio/bld (what each building is). Writes mapohio/towns/:
 *   index.json          { version, cell, block, regions: [type, ...], towns: [{ id, name, place, pop, x, z, box, n: [cells per region], c: [[x, z] per region] }] }
 *   <bx>_<bz>.json      a 32 km block's 100 m cells, row by row, as runs [value, count, ...]; value 0 is no town,
 *                       else 1 + town * 7 + region
 *
 *   biz_<bx>_<bz>.json  { building id: [tag, value, name] }: made-up shops, bars and diners for towns with hardly any mapped
 *                       (townBusinesses.mjs), put on their buildings by streamBuildings.js
 *
 * A town is the built-up cells nearer it than any other (distances weighed by population: a city reaches further than
 * the village beside it). Its regions, in the order they're handed out:
 *   0 DOWNTOWN    round the thickest of its shops, offices and restaurants near the middle
 *   1 BARS        the bars and restaurants beside it
 *   2 OLDER       the half of its houses nearest downtown
 *   3 SUBURB      the other half
 *   4 COMMERCIAL  shops anywhere else (the strip, the plaza)
 *   5 PARK        parks, schools, ball fields, golf
 *   6 INDUSTRIAL  factories, warehouses, industrial land
 * Every town gets all seven: one with nothing of a kind gives up the few cells most like it.
 *
 *   node --max-old-space-size=12000 tools/ohio/buildOhioTowns.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scanPbf } from '../toledo/pbf.mjs';
import { O2W_ORIGIN } from '../toledo/toledoConfig.mjs';
import { fill, fits, kindOf } from './townBusinesses.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PBF = path.join(ROOT, '.cache/toledo/geofabrik/ohio-latest.osm.pbf');
const BLD = path.join(ROOT, 'mapohio/bld'), OUT = path.join(ROOT, 'mapohio/towns');
export const CELL = 100, BLOCK = 32000, PER = BLOCK / CELL;
export const REGIONS = ['DOWNTOWN', 'BARS', 'OLDER', 'SUBURB', 'COMMERCIAL', 'PARK', 'INDUSTRIAL'];
const [DOWNTOWN, BARS, OLDER, SUBURB, COMMERCIAL, PARK, INDUSTRIAL] = [0, 1, 2, 3, 4, 5, 6];
const BG_BOX = [-4800, -3450, 2300, 2200];   // (districts.js's boxes: BG has its own)
const MIN_CELLS = 14;                        // smaller places stay countryside

const MAP_OFFSET = { x: -2324.73, z: -748.02 };
const R = 6378137, D2R = Math.PI / 180, K = R * Math.cos(O2W_ORIGIN.lat * D2R);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2));
const Y0 = mercY(O2W_ORIGIN.lat);
const projX = (lon) => (lon - O2W_ORIGIN.lon) * D2R * K + MAP_OFFSET.x;
const projZ = (lat) => -(mercY(lat) - Y0) * K + MAP_OFFSET.z;

const FOOD = new Set(['restaurant', 'fast_food', 'cafe', 'ice_cream', 'food_court']);
const DRINK = new Set(['bar', 'pub', 'nightclub', 'biergarten']);
const HOUSE = new Set(['house', 'detached', 'residential', 'semidetached_house', 'bungalow', 'terrace', 'apartments', 'dormitory', 'static_caravan']);
const WORKS = new Set(['industrial', 'warehouse', 'factory', 'manufacture', 'silo', 'storage_tank', 'hangar']);

/** What a building adds to its cell: { biz, bar, shop, house, works, civic }. */
export function weigh(r, area) {
    const o = { biz: 0, bar: 0, shop: 0, house: 0, works: 0, civic: 0 }, bt = r.bt || '';
    if (DRINK.has(r.amenity)) { o.bar = 3; o.biz = 1.5; }
    else if (FOOD.has(r.amenity)) { o.bar = r.amenity === 'restaurant' ? 1 : 0.2; o.biz = 1.2; o.shop = 0.8; }
    else if (r.amenity === 'school' || r.amenity === 'college' || r.amenity === 'university' || bt === 'school' || bt === 'university' || bt === 'college' || bt === 'stadium') o.civic = 2;
    else if (r.shop) { o.biz = 1; o.shop = 1 + Math.min(4, area / 1500); }
    else if (r.office || (r.amenity && r.amenity !== 'parking' && r.amenity !== 'shelter')) o.biz = 1;
    else if (bt === 'retail' || bt === 'commercial' || bt === 'supermarket') { o.biz = 0.6; o.shop = 0.6 + Math.min(3, area / 2000); }
    else if (WORKS.has(bt)) o.works = 1 + Math.min(6, area / 1500);
    else if (HOUSE.has(bt) || !bt || bt === 'yes') { if (area > 2500) o.works = 1.5; else if (area > 45) o.house = 1; }
    return o;
}

/**
 * Hands a town's cells out to the seven regions. cells: [{ i, x, z (cell units), biz, bar, shop, house, works, civic, green }],
 * (x, z) the town's middle in cell units, pop its people. Sets each cell's `r`.
 */
export function divide(cells, x, z, pop) {
    const by = new Map(cells.map((c) => [c.x + '_' + c.z, c]));
    const FEATS = ['biz', 'bar', 'shop', 'house', 'works', 'civic', 'green'];
    for (const c of cells) {   // (each with a share of its neighbours')
        c.s = {};
        for (const f of FEATS) c.s[f] = 0;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
            const o = by.get((c.x + a) + '_' + (c.z + b));
            if (o) for (const f of FEATS) c.s[f] += o[f] * (a || b ? 0.4 : 1);
        }
        c.r = -1;
    }
    const reach = Math.max(4, Math.sqrt(cells.length) * 0.35);
    // downtown: the thickest of the shops, near where the town is marked
    let core = cells[0], best = -Infinity;
    for (const c of cells) {
        const d = Math.hypot(c.x - x, c.z - z), v = (c.s.biz * 2 + c.s.bar + c.s.house * 0.05 + 0.5) * Math.exp(-((d / reach) ** 2));
        if (v > best) { best = v; core = c; }
    }
    const from = (c, o = core) => Math.hypot(c.x - o.x, c.z - o.z);
    const rd = Math.max(1.2, Math.min(6, 0.9 + Math.sqrt(pop) * 0.009));
    const give = (r, seed, n, ok = () => true) => {
        const list = cells.filter((c) => ok(c)).sort((p, q) => from(p, seed) - from(q, seed)).slice(0, n);
        for (const c of list) c.r = r;
        return list.length;
    };
    const dn = Math.max(2, Math.min(Math.floor(cells.length * 0.14), Math.round(Math.PI * rd * rd)));
    give(DOWNTOWN, core, dn);
    // the bars: beside it, where most of them are
    let bar = null;
    best = -Infinity;
    for (const c of cells) {
        const d = from(c);
        if (d < rd * 0.55 || d > rd * 1.9 + 1) continue;
        const v = c.s.bar * 2 + c.s.biz * 0.3 - d * 0.05;
        if (v > best) { best = v; bar = c; }
    }
    bar = bar || cells.reduce((p, q) => (q !== core && (p === core || from(q) < from(p)) ? q : p), core);
    give(BARS, bar, Math.max(1, Math.round(dn * 0.45)), (c) => c !== core && from(c, bar) <= rd * 0.75 + 0.5);
    const rest = () => cells.filter((c) => c.r < 0);
    for (const c of rest()) {
        const s = c.s;
        if (s.works > 1.6 && s.works > s.house * 0.35 && s.works > s.shop) c.r = INDUSTRIAL;
        else if (s.green + s.civic * 0.5 > 1.6 && c.house < 4 && s.house < 12) c.r = PARK;
        else if (s.shop > 1.4 && s.shop > s.house * 0.22) c.r = COMMERCIAL;
    }
    // houses: the nearer half of them the old part of town
    const homes = rest().sort((p, q) => from(p) - from(q));
    let total = 0, acc = 0;
    for (const c of homes) total += c.house + 0.2;
    for (const c of homes) { acc += c.house + 0.2; c.r = acc < total * 0.5 ? OLDER : SUBURB; }
    // a lone cell of something in the middle of something else goes over to it
    for (const c of cells) {
        if (c.r === DOWNTOWN || c.r === BARS) continue;
        const n = new Array(7).fill(0);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const o = (a || b) && by.get((c.x + a) + '_' + (c.z + b)); if (o) n[o.r]++; }
        if (n[c.r]) continue;
        let k = c.r, m = 4;
        for (const r of [OLDER, SUBURB, COMMERCIAL, PARK, INDUSTRIAL]) if (n[r] > m) { m = n[r]; k = r; }
        c.r = k;
    }
    // all seven, whatever the town's like
    const like = {
        [OLDER]: (c) => c.s.house - from(c) * 0.3, [SUBURB]: (c) => c.s.house * 0.3 + from(c),
        [COMMERCIAL]: (c) => c.s.shop * 3 + c.s.biz * 2 - Math.abs(from(c) - rd * 2) * 0.3,
        [PARK]: (c) => (c.s.green + c.s.civic) * 3 - c.s.house * 0.2 - Math.abs(from(c) - rd * 2.5) * 0.15,
        [INDUSTRIAL]: (c) => c.s.works * 3 - c.s.house * 0.15 + from(c) * 0.2
    };
    const want = Math.max(1, Math.min(12, Math.round(cells.length / 14)));
    for (const r of [PARK, COMMERCIAL, INDUSTRIAL, OLDER, SUBURB]) {
        const n = new Array(7).fill(0);
        for (const c of cells) n[c.r]++;
        if (n[r] >= Math.min(2, want)) continue;
        // (only from a region that can spare them)
        const spare = cells.filter((c) => c.r !== r && c.r !== DOWNTOWN && c.r !== BARS && n[c.r] > want + 1);
        if (!spare.length) { const o = cells.find((c) => c.r !== r && n[c.r] > 1 && c !== core); if (o) o.r = r; continue; }
        const seed = spare.reduce((p, q) => (like[r](q) > like[r](p) ? q : p));
        for (const c of spare.sort((p, q) => from(p, seed) - from(q, seed)).slice(0, want)) { if (n[c.r] > 1) { n[c.r]--; c.r = r; } }
    }
    return cells;
}

function main() {
    const t0 = Date.now(), log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
    const X0 = Math.floor(projX(-84.9) / BLOCK) * PER, Z0 = Math.floor(projZ(42.33) / BLOCK) * PER;
    const W = Math.ceil(projX(-80.4) / BLOCK) * PER - X0, H = Math.ceil(projZ(38.3) / BLOCK) * PER - Z0;
    const feat = {};
    for (const k of ['biz', 'bar', 'shop', 'house', 'works', 'civic', 'green']) feat[k] = new Float32Array(W * H);
    const count = new Uint16Array(W * H);

    // ---- places, and what the land's used for ----
    const file = fs.readFileSync(PBF);
    const places = [];
    let ids = new Float64Array(1 << 24), XS = new Float32Array(1 << 24), ZS = new Float32Array(1 << 24), n = 0;
    scanPbf(file, {
        node(id, la, lo, t) {
            if (n === ids.length) { const a = new Float64Array(n * 2); a.set(ids); ids = a; const b = new Float32Array(n * 2); b.set(XS); XS = b; const c = new Float32Array(n * 2); c.set(ZS); ZS = c; }
            ids[n] = id; XS[n] = projX(lo); ZS[n] = projZ(la); n++;
            if (t && t.name && /^(city|town|village|hamlet)$/.test(t.place || '')) places.push({ name: t.name, place: t.place, pop: parseInt(String(t.population || '').replace(/\D/g, ''), 10) || 0, x: projX(lo), z: projZ(la) });
        }
    });
    log(n, 'nodes,', places.length, 'places');
    const idx = (id) => { let lo = 0, hi = n - 1; while (lo <= hi) { const m = (lo + hi) >> 1, v = ids[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; } return -1; };
    scanPbf(file, {
        way(id, refs, t) {
            if (refs[0] !== refs[refs.length - 1] || refs.length < 4) return;
            const green = /^(park|playground|recreation_ground|pitch|golf_course|sports_centre|stadium|track|nature_reserve|dog_park|swimming_pool)$/.test(t.leisure || '') || /^(school|college|university)$/.test(t.amenity || '') || /^(cemetery|recreation_ground|village_green)$/.test(t.landuse || '');
            const works = /^(industrial|railway|quarry)$/.test(t.landuse || ''), shop = /^(retail|commercial)$/.test(t.landuse || '');
            if (!green && !works && !shop) return;
            const xs = [], zs = [];
            for (const q of refs) { const k = idx(q); if (k >= 0) { xs.push(XS[k] / CELL - X0); zs.push(ZS[k] / CELL - Z0); } }
            if (xs.length < 4) return;
            const x0 = Math.floor(Math.min(...xs)), x1 = Math.floor(Math.max(...xs)), z0 = Math.floor(Math.min(...zs)), z1 = Math.floor(Math.max(...zs));
            if ((x1 - x0) * (z1 - z0) > 4000) return;
            const f = green ? feat.green : works ? feat.works : feat.shop;
            for (let z = Math.max(0, z0); z <= Math.min(H - 1, z1); z++) for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) {
                let hit = 0;
                for (const [ox, oz] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
                    let c = false;
                    for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) if ((zs[i] > z + oz) !== (zs[j] > z + oz) && x + ox < (xs[j] - xs[i]) * (z + oz - zs[i]) / (zs[j] - zs[i]) + xs[i]) c = !c;
                    if (c) hit += 0.25;
                }
                const q = z * W + x;
                f[q] = Math.min(f === feat.green ? 1 : 3, f[q] + hit * (f === feat.green ? 1 : 0.8));
            }
        }
    });
    // ---- buildings ----
    let nb = 0;
    // (and BG's own map's, which takes in the villages round it: Portage, Rudolph)
    const files = fs.readdirSync(BLD).filter((f) => /^-?\d+_-?\d+\.json$/.test(f)).map((f) => path.join(BLD, f)).concat(path.join(ROOT, 'js/game/data/buildings.json'));
    for (const f of files) {
        for (const r of Object.values(JSON.parse(fs.readFileSync(f, 'utf8')))) {
            if (!r.p) continue;
            const p = r.p, m = p.length;
            let x = 0, z = 0, a = 0;
            for (let i = 0; i < m; i += 2) { x += p[i]; z += p[i + 1]; a += p[i] * p[(i + 3) % m] - p[(i + 2) % m] * p[i + 1]; }
            x /= m / 2; z /= m / 2; a = Math.abs(a) / 2;
            const cx = Math.floor(x / CELL) - X0, cz = Math.floor(z / CELL) - Z0;
            if (cx < 0 || cz < 0 || cx >= W || cz >= H) continue;
            if (x > BG_BOX[0] && x < BG_BOX[2] && z > BG_BOX[1] && z < BG_BOX[3]) continue;
            const q = cz * W + cx, w = weigh(r, a);
            for (const k in w) if (w[k]) feat[k][q] += w[k];
            if (a > 30) { count[q]++; nb++; }
        }
    }
    log(nb, 'buildings');

    // ---- whose is each cell ----
    const DEF = { city: 9000, town: 3000, village: 700, hamlet: 120 };
    const towns = places.filter((p) => !(p.x > BG_BOX[0] && p.x < BG_BOX[2] && p.z > BG_BOX[1] && p.z < BG_BOX[3]) && p.name !== 'Bowling Green')
        .map((p) => ({ ...p, pop: p.pop || DEF[p.place] })).filter((p) => p.pop > 0).sort((p, q) => q.pop - p.pop);
    const owner = new Int32Array(W * H).fill(-1), near = new Float32Array(W * H).fill(Infinity);
    towns.forEach((t, i) => {
        const r = Math.max(6, Math.min(150, Math.sqrt(t.pop) * 0.24 + 4)), cx = t.x / CELL - X0, cz = t.z / CELL - Z0;
        for (let z = Math.max(0, Math.floor(cz - r)); z <= Math.min(H - 1, cz + r); z++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(W - 1, cx + r); x++) {
            const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz) / r, q = z * W + x;
            if (d < 1 && d < near[q]) { near[q] = d; owner[q] = i; }
        }
    });
    const built = new Uint8Array(W * H);
    for (let z = 2; z < H - 2; z++) for (let x = 2; x < W - 2; x++) {   // (a street's worth of buildings round it: not a farm)
        const q = z * W + x;
        if (owner[q] < 0) continue;
        let c = 0;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) c += count[q + a * W + b];
        if (c >= 6 || (c >= 1 && feat.green[q] > 0.4) || feat.works[q] > 3) built[q] = 1;
    }
    const cellsOf = towns.map(() => []);
    for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
        const q = z * W + x;
        if (built[q]) { const c = { i: q, x, z }; for (const k in feat) c[k] = feat[k][q]; cellsOf[owner[q]].push(c); }
    }
    // ---- the seven regions of each ----
    const val = new Int32Array(W * H), out = [];
    let short = 0;
    towns.forEach((t, i) => {
        const cells = cellsOf[i];
        if (cells.length < MIN_CELLS) return;
        divide(cells, t.x / CELL - X0, t.z / CELL - Z0, t.pop);
        const k = out.length, n7 = new Array(7).fill(0), c7 = Array.from({ length: 7 }, () => [0, 0]);
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
        for (const c of cells) {
            val[c.i] = 1 + k * 7 + c.r;
            n7[c.r]++; c7[c.r][0] += c.x; c7[c.r][1] += c.z;
            x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x + 1); z0 = Math.min(z0, c.z); z1 = Math.max(z1, c.z + 1);
        }
        if (n7.some((v) => !v)) short++;
        const at = (r) => {   // (the region's cell nearest its middle)
            const mx = c7[r][0] / n7[r], mz = c7[r][1] / n7[r], c = cells.filter((q) => q.r === r).reduce((p, q) => (Math.hypot(q.x - mx, q.z - mz) < Math.hypot(p.x - mx, p.z - mz) ? q : p));
            return [Math.round((c.x + X0 + 0.5) * CELL), Math.round((c.z + Z0 + 0.5) * CELL)];
        };
        out.push({ id: k, name: t.name, place: t.place, pop: t.pop, x: Math.round(t.x), z: Math.round(t.z), box: [(x0 + X0) * CELL, (z0 + Z0) * CELL, (x1 + X0) * CELL, (z1 + Z0) * CELL], n: n7, c: n7.map((v, r) => (v ? at(r) : null)) });
    });
    log(out.length, 'towns,', short, 'without all seven');
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });
    // ---- shops, bars and diners for those with hardly any on the map (townBusinesses.mjs) ----
    const have = out.map(() => ({ bar: 0, food: 0, shop: 0 })), spots = out.map(() => []);
    for (const f of files) {
        const m0 = /(-?\d+)_(-?\d+)\.json$/.exec(f);
        if (!m0) continue;   // (BG's own buildings are BG's)
        for (const [id, r] of Object.entries(JSON.parse(fs.readFileSync(f, 'utf8')))) {
            const p = r.p, m = p.length;
            let x = 0, z = 0, a = 0;
            for (let i = 0; i < m; i += 2) { x += p[i]; z += p[i + 1]; a += p[i] * p[(i + 3) % m] - p[(i + 2) % m] * p[i + 1]; }
            x /= m / 2; z /= m / 2; a = Math.abs(a) / 2;
            const cx = Math.floor(x / CELL) - X0, cz = Math.floor(z / CELL) - Z0;
            if (cx < 0 || cz < 0 || cx >= W || cz >= H) continue;
            const v = val[cz * W + cx];
            if (!v) continue;
            const region = (v - 1) % 7, k = (v - 1 - region) / 7, kind = kindOf(r);
            if (kind) { have[k][kind]++; continue; }
            if (region !== DOWNTOWN && region !== BARS && region !== COMMERCIAL) continue;
            const score = fits(r, a);
            if (score < 0) continue;
            const c = out[k].c[DOWNTOWN];
            spots[k].push({ id, region, score, near: Math.hypot(x - c[0], z - c[1]), h: parseInt(id.replace(/\D/g, ''), 10) | 0, block: Math.floor(+m0[1] * 800 / BLOCK) + '_' + Math.floor(+m0[2] * 800 / BLOCK) });
        }
    }
    const biz = {}, made = { bar: 0, food: 0, shop: 0 };
    let dry = 0;
    out.forEach((t, k) => {
        const got = fill(t, have[k], spots[k]), at = new Map(spots[k].map((s) => [s.id, s.block]));
        for (const [id, b] of Object.entries(got)) { (biz[at.get(id)] = biz[at.get(id)] || {})[id] = b; const kind = kindOf({ [b[0]]: b[1] }); made[kind]++; have[k][kind]++; }
        t.biz = [have[k].bar, have[k].food, have[k].shop];
        if (!have[k].bar) dry++;
    });
    for (const [k, l] of Object.entries(biz)) fs.writeFileSync(path.join(OUT, 'biz_' + k + '.json'), JSON.stringify(l));
    log('made up', JSON.stringify(made), 'businesses;', dry, 'towns still without a bar');
    const blocks = [];
    for (let bz = 0; bz < H / PER; bz++) for (let bx = 0; bx < W / PER; bx++) {
        const runs = [];
        let any = false;
        for (let z = 0; z < PER; z++) for (let x = 0; x < PER; x++) {
            const v = val[(bz * PER + z) * W + bx * PER + x];
            if (v) any = true;
            if (runs.length && runs[runs.length - 2] === v) runs[runs.length - 1]++; else runs.push(v, 1);
        }
        if (!any) continue;
        const key = `${bx + X0 / PER}_${bz + Z0 / PER}`;
        blocks.push(key);
        fs.writeFileSync(path.join(OUT, key + '.json'), JSON.stringify(runs));
    }
    fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: 1, cell: CELL, block: BLOCK, regions: REGIONS, blocks, biz: Object.keys(biz), towns: out }));
    log('wrote', blocks.length, 'blocks');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
