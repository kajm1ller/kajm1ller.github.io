/**
 * tools/ohio/towns/newKnoxville.mjs
 *
 * New Knoxville, Ohio (Auglaize County, ~900 people), modelled from Google Maps (satellite and Street View, Nov 2026)
 * over the statewide data. Writes into js/game/data/towns/:
 *   newKnoxville.nav.json    its streets and sidewalks for traffic and pedestrians (buildCityNav.mjs on the town's own
 *                            extract, which gets every Overture footprint as a building (so every house has a door, a
 *                            yard) and the traffic signal at Main and Spring that OSM lacks)
 *   newKnoxville.looks.json  a look for every building (id -> buildingLooks fields, as BG's buildingLooks.json): the
 *                            landmarks by hand from the photos, the rest by the rules below, which follow what the
 *                            streets show (white / cream / grey siding with dark grey shingle gables, red brick ranches
 *                            and foursquares, two-storey farmhouses in the old blocks round Main and Spring, ranches
 *                            further out, white garages and sheds with tin roofs on the alleys, barns out of town)
 *   index.json               the towns the game knows (box, files, the water tower, the signal)
 *
 *   node tools/ohio/towns/newKnoxville.mjs      (after the Ohio map and building bakes; ~10 s, the extract ~2 min once)
 */
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const BOX = [40.478, -84.342, 40.512, -84.288];   // minlat, minlon, maxlat, maxlon
const CACHE = path.join(ROOT, '.cache/nk');
const RAW = path.join(CACHE, 'newKnoxville.osm');
const NAV_OSM = path.join(CACHE, 'newKnoxville.nav.osm');
const OUT = path.join(ROOT, 'js/game/data/towns');

// the map's projection (buildCityNav.mjs / the Ohio bakes: Mercator scaled at BG's latitude, then the /mapfinal offset)
const D2R = Math.PI / 180, LAT0 = 41.376, LON0 = -83.6564, K = 6378137 * Math.cos(LAT0 * D2R);
const mY = (l) => Math.log(Math.tan(Math.PI / 4 + (l * D2R) / 2)), Y0 = mY(LAT0), OX = -2324.73, OZ = -748.02;
export const toXZ = (la, lo) => [(lo - LON0) * D2R * K + OX, -(mY(la) - Y0) * K + OZ];
export const toLL = (x, z) => [(2 * Math.atan(Math.exp(-(z - OZ) / K + Y0))) / D2R - 90, (x - OX) / (D2R * K) + LON0];

const hash = (s, k = 0) => { let h = 2166136261 ^ k; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h = Math.imul(h ^ (h >>> 13), 0x5bd1e995); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
const pick = (list, u) => { let t = 0; for (const [w] of list) t += w; let a = u * t; for (const [w, v] of list) { a -= w; if (a <= 0) return v; } return list[list.length - 1][1]; };

// ---- what the streets show (weights from the Street View walk) ----
const HOUSE_SIDING = [[34, '#f1f0ea'], [10, '#efe6c8'], [7, '#e6dcc0'], [6, '#d9d2bf'], [7, '#9aa3a8'], [5, '#6f7d8a'], [4, '#c8cdc9'], [3, '#b7c2ae'], [3, '#8f9a8c'], [2, '#d8c7a4']];
const HOUSE_BRICK = [[6, '#9c4a36'], [3, '#b5603f'], [2, '#7d3a2c'], [1, '#a36b52']];
const ROOF = [[48, '#4c4f54'], [18, '#5d5650'], [12, '#2f3134'], [8, '#6d655c'], [6, '#57606a'], [3, '#7a3b30']];
const TIN = [[6, '#a9adb0'], [2, '#8e9397'], [1, '#7c3a33'], [1, '#4f5a63']];
const BARN = [[5, '#f0efe9'], [3, '#9b3127'], [1, '#d8d6cf'], [1, '#8a8f93']];

// ---- landmarks, by hand from the photos ----
const LANDMARKS = {
    // First United Church of Christ (W Bremen at St Marys; references/church1-4.png): hand-built, buildingModels.js nkFirstUcc
    471171411: { kind: 'civic', style: 'brick', wc: '#c66a45', trim: '#eeede6', roof: 'gabled', rc: '#565b60', fl: 1, h: 46, model: 'nkFirstUcc', face: 'W', lot: { out: 50, side: 14 } },   // (its parking lot to the west, out to West St: church1-3.png)
    // its north wing across the drive (church1-2.png): the same brick, a slate hipped roof, a chimney
    v1814749: { kind: 'civic', style: 'brick', wc: '#c66a45', trim: '#eeede6', roof: 'hipped', rc: '#565b60', fl: 2, h: 9.5, plate: 'First United Church of Christ' },
    // New Knoxville United Methodist Church (Main at German): dark red brick, gable to the street, arched windows
    // (references/methchurch.png): hand-built, buildingModels.js nkMethodist
    v1814812: { kind: 'civic', style: 'brick', wc: '#7c3a2d', trim: '#f0efe9', roof: 'hipped', rc: '#5f6367', fl: 1, h: 17.6, face: 'E', model: 'nkMethodist' },
    v1814813: { kind: 'civic', style: 'brick', wc: '#a5543d', trim: '#e6e1d4', roof: 'hipped', rc: '#4f5155', fl: 1, h: 5, plate: 'New Knoxville Post Office' },
    // the brick office across Main from the church: brick, brown hipped roof, its own lot
    707537556: { kind: 'civic', style: 'brick', wc: '#a24a33', trim: '#d9d2c2', roof: 'hipped', rc: '#6a5442', fl: 1, h: 5.2, plate: 'New Knoxville Heritage Center', face: 'W' },
    // the schools: three storeys of brown-red brick, flat roofs
    1517265572: { kind: 'civic', style: 'brick', wc: '#c27a4f', trim: '#dcd0b8', roof: 'flat', fl: 3, h: 12.6, model: 'nkSchool' },
    // the library storefront on S Main: painted block, a dark standing-seam metal mansard
    v1814824: { kind: 'shop', style: 'concrete', wc: '#ebe7dc', trim: '#4a4c50', roof: 'flat', rc: '#4a4c50', fl: 1, h: 4.6, awning: '#4a4c50', plate: 'New Knoxville Community Library', face: 'E' },
    // the gas station on S Main: white store under the red / blue canopy
    v1814837: { kind: 'shop', style: 'metal', wc: '#d3d6d8', trim: '#e4e6e7', roof: 'flat', fl: 1, h: 4.6, face: 'E', model: 'nkMarathonStore' },
    // its canopy (Overture's 0.9 m roof): references/marathon.png
    v1814834: { kind: 'shop', style: 'concrete', wc: '#f4f4f2', roof: 'flat', fl: 1, h: 5.8, model: 'nkMarathonCanopy' },
    // Main St. Restaurant (references/mainstreet1-4.png): the painted block diner with the drive-thru
    v1814732: { kind: 'shop', style: 'concrete', wc: '#a3aeb8', trim: '#eeeeea', roof: 'flat', fl: 1, h: 3.9, face: 'E', model: 'nkMainStRest' },
    // Katterheinrich Chevrolet (references/chevrolet.png), across Main from the school
    v1814864: { kind: 'shop', style: 'concrete', wc: '#eef0f0', trim: '#1f56a8', roof: 'flat', fl: 1, h: 7.4, face: 'W', model: 'nkChevy' },
    // Main and Spring, NW corner: red brick with a grey standing-seam roof
    // the restaurant's neighbour (mainstreet1 / 3.png): a two-storey red brick Italianate, dark hipped roof, a one-storey brick gable wing behind
    v1814731: { kind: 'house', style: 'brick', wc: '#bd6342', trim: '#efede6', roof: 'hipped', rc: '#4c4f54', fl: 2, h: 9.4, pitch: 0.4, face: 'E' },
    v1814735: { kind: 'house', style: 'siding', wc: '#f0ece0', trim: '#f4f2ec', roof: 'gabled', rc: '#5d4a40', fl: 2, h: 8.5, crossGable: true }
};

// ---- the town's own data ----
function records() {
    const out = {};
    const [x0, z1] = toXZ(BOX[0], BOX[1]), [x1, z0] = toXZ(BOX[2], BOX[3]);
    for (let cx = Math.floor(x0 / 800); cx <= Math.floor(x1 / 800); cx++) for (let cz = Math.floor(z0 / 800); cz <= Math.floor(z1 / 800); cz++) {
        const f = path.join(ROOT, `mapohio/bld/${cx}_${cz}.json`);
        if (!fs.existsSync(f)) continue;
        for (const [id, r] of Object.entries(JSON.parse(fs.readFileSync(f, 'utf8')))) {
            const p = r.p;
            let x = 0, z = 0, a = 0;
            for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; const j = (i + 2) % p.length; a += p[i] * p[j + 1] - p[j] * p[i + 1]; }
            x /= p.length / 2; z /= p.length / 2;
            if (x < x0 || x > x1 || z < z0 || z > z1) continue;
            out[id] = { r, x, z, area: Math.abs(a) / 2 };
        }
    }
    return out;
}

/** A look for one building that isn't a landmark. */
export function lookFor(id, { r, x, z, area }, center) {
    const u = (k) => hash(String(id), k);
    const d = Math.hypot(x - center[0], z - center[1]);
    const core = d < 420;                      // the old blocks round Main and Spring
    const town = d < 900;
    const bt = r.bt || '';
    if (bt === 'industrial' || area > 900) {   // Crown's plant, the industrial park, the airport hangars
        return { kind: 'factory', style: 'metal', wc: pick([[5, '#e4e5e2'], [2, '#c9ccce'], [1, '#8d9296']], u(1)), rc: '#9da2a6', roof: 'flat', trim: '#7b8085' };
    }
    if (area < 45 || (area < 95 && (r.h || 9) < 3.8)) {   // garages, sheds
        const brick = u(2) < 0.08;
        return { kind: 'small', style: brick ? 'brick' : 'siding', wc: brick ? pick(HOUSE_BRICK, u(3)) : pick([[7, '#f1f0ea'], [2, '#e6dcc0'], [1, '#9b3127'], [1, '#9aa3a8']], u(3)), rc: pick(TIN, u(4)), roof: 'gabled' };
    }
    if (!town && area > 160) {                 // out of town: barns, machine sheds
        return { kind: 'factory', style: 'metal', wc: pick(BARN, u(5)), rc: pick(TIN, u(6)), roof: 'gabled', trim: '#f0efe9', fl: 1 };
    }
    // the big ones in town: one-storey pole buildings (the feed / lumber / shop sheds) and a few brick ones
    if (area > 380) {
        const metal = u(7) < 0.6;
        return { kind: 'factory', style: metal ? 'metal' : 'brick', wc: metal ? pick(BARN, u(8)) : pick(HOUSE_BRICK, u(8)), rc: pick(TIN, u(19)), roof: area < 700 ? 'gabled' : 'flat', fl: 1, h: 6 + u(20) * 1.5, trim: '#e9e7e0' };
    }
    // houses: two-storey farmhouses and foursquares in the old blocks, ranches round the edge
    const brick = u(9) < (core ? 0.17 : 0.26);
    const twoStorey = core ? (r.h ? r.h > 5.2 : u(10) < 0.5) || u(10) < 0.35 : (r.h || 0) > 6.6;
    const look = {
        kind: 'house',
        style: brick ? 'brick' : 'siding',
        wc: brick ? pick(HOUSE_BRICK, u(11)) : pick(HOUSE_SIDING, u(11)),
        trim: brick ? '#efede6' : pick([[6, '#f4f2ec'], [2, '#2f3236'], [1, '#6b4a38']], u(12)),
        rc: pick(ROOF, u(13)),
        roof: brick && !twoStorey ? (u(14) < 0.6 ? 'hipped' : 'gabled') : twoStorey && brick ? 'hipped' : u(14) < 0.82 ? 'gabled' : 'hipped',
        fl: twoStorey ? 2 : 1,
        // (heights take in the roof: a farmhouse is ~5.6 m of walls under a steep gable, a ranch ~2.8 m under a low one)
        h: twoStorey ? Math.max(r.h || 0, 9.2 + u(15) * 1.6) : Math.max(r.h || 0, 5 + u(15) * 0.8),
        pitch: twoStorey ? (brick ? 0.55 : 0.8) : 0.45,
        chimney: u(16) < (core ? 0.55 : 0.3) ? 0.4 : 0
    };
    if (twoStorey && !brick && u(17) < 0.35) look.crossGable = true;
    return look;
}

function main() {
    fs.mkdirSync(CACHE, { recursive: true });
    fs.mkdirSync(OUT, { recursive: true });
    if (!fs.existsSync(RAW)) execFileSync(process.execPath, ['--max-old-space-size=8000', path.join(ROOT, 'tools/ohio/extractTown.mjs'), ...BOX.map(String), RAW], { stdio: 'inherit' });
    const recs = records();
    const center = toXZ(40.49553, -84.31662);   // Main and Spring

    // ---- the nav extract: + every Overture footprint as a building, + the signal at Main and Spring ----
    let osm = fs.readFileSync(RAW, 'utf8');
    const extra = [];
    let nid = 9e12, wid = 9e12;   // (ids past OSM's: the bake reads only digits)
    for (const [id, { r }] of Object.entries(recs)) {
        if (!String(id).startsWith('v')) continue;   // (OSM's own buildings are in the extract already)
        const refs = [];
        for (let i = 0; i < r.p.length; i += 2) {
            const [la, lo] = toLL(r.p[i], r.p[i + 1]);
            extra.push(`  <node id="${nid}" lat="${la.toFixed(7)}" lon="${lo.toFixed(7)}"/>`);
            refs.push(nid++);
        }
        refs.push(refs[0]);
        const area = recs[id].area;
        const bt = area < 45 ? 'garage' : area > 900 ? 'industrial' : 'house';
        extra.push(`  <way id="${wid++}">${refs.map((n) => `<nd ref="${n}"/>`).join('')}<tag k="building" v="${bt}"/></way>`);
    }
    // Main and Spring: the junction node shared by Main Street and Spring Street
    const N = new Map();
    for (const m of osm.matchAll(/<node id="(\d+)" lat="([-\d.]+)" lon="([-\d.]+)"/g)) N.set(m[1], [+m[2], +m[3]]);
    const waysOf = (re) => [...osm.matchAll(/<way id="\d+"[^>]*>([\s\S]*?)<\/way>/g)].filter((m) => re.test(m[1])).map((m) => [...m[1].matchAll(/<nd ref="(\d+)"\/>/g)].map((x) => x[1]));
    const main = new Set(waysOf(/k="name" v="(North |South )?Main Street"/).flat());
    const spring = waysOf(/k="name" v="(East |West )?Spring Street"/).flat().filter((n) => main.has(n));
    const sig = spring.sort((a, b) => Math.hypot(N.get(a)[0] - 40.49553, N.get(a)[1] + 84.31662) - Math.hypot(N.get(b)[0] - 40.49553, N.get(b)[1] + 84.31662))[0];
    if (!sig) throw new Error('Main and Spring junction not found');
    osm = osm.replace(new RegExp(`<node id="${sig}" (lat="[-\\d.]+" lon="[-\\d.]+")[^>]*?(/>|>([\\s\\S]*?)</node>)`), (m, ll, end, body) => `<node id="${sig}" ${ll}>${body || ''}<tag k="highway" v="traffic_signals"/></node>`);
    osm = osm.replace('</osm>', extra.join('\n') + '\n</osm>');
    fs.writeFileSync(NAV_OSM, osm);
    const [sx, sz] = toXZ(...N.get(sig));
    console.log(`nav extract: + ${wid - 9e12} Overture buildings, signal at node ${sig} (${sx.toFixed(1)}, ${sz.toFixed(1)})`);

    // ---- nav ----
    const objs = [];
    const [ax0, az1] = toXZ(BOX[0], BOX[1]), [ax1, az0] = toXZ(BOX[2], BOX[3]);
    for (const f of fs.readdirSync(path.join(ROOT, 'mapohio'))) {
        const m = /^c_(-?\d+)_(-?\d+)_/.exec(f);
        if (m && f.endsWith('.obj') && +m[1] * 800 <= ax1 && (+m[1] + 1) * 800 >= ax0 && +m[2] * 800 <= az1 && (+m[2] + 1) * 800 >= az0) objs.push(path.join(ROOT, 'mapohio', f));
    }
    execFileSync(process.execPath, ['--max-old-space-size=8000', path.join(ROOT, 'tools/buildCityNav.mjs')], {
        stdio: 'inherit', env: { ...process.env, CITYNAV_OSM: NAV_OSM, CITYNAV_OBJS: objs.join(','), CITYNAV_OUT: path.join(OUT, 'newKnoxville.nav.json') }
    });

    // ---- looks ----
    const looks = {};
    const kinds = {};
    for (const [id, rec] of Object.entries(recs)) {
        const l = LANDMARKS[id] || lookFor(id, rec, center);
        looks[id] = l;
        kinds[l.kind] = (kinds[l.kind] || 0) + 1;
    }
    for (const id of Object.keys(LANDMARKS)) if (!recs[id]) console.warn('landmark not in the data:', id);
    fs.writeFileSync(path.join(OUT, 'newKnoxville.looks.json'), JSON.stringify(looks));
    console.log(`looks: ${Object.keys(looks).length} buildings`, kinds);

    // ---- index ----
    const idxFile = path.join(OUT, 'index.json');
    const idx = fs.existsSync(idxFile) ? JSON.parse(fs.readFileSync(idxFile, 'utf8')) : { towns: [] };
    const [tx, tz] = toXZ(40.4993204, -84.3089665);
    const town = {
        id: 'newKnoxville', name: 'New Knoxville',
        box: [ax0, az0, ax1, az1].map((v) => Math.round(v)),
        nav: 'newKnoxville.nav.json', looks: 'newKnoxville.looks.json',
        // the water tower in the industrial park: a white spheroid on one pedestal (~40 m)
        waterTowers: [{ x: +tx.toFixed(1), z: +tz.toFixed(1), h: 40, r: 7.5, color: '#f2f3f1', text: 'NEW KNOXVILLE' }],
        // Main and Spring's signals as mapohio/props stores them (ohioSignals.js: [x, z (dm), yaw (mrad), arm (dm), heads,
        // phase]): a mast on each corner, its arm over the lanes coming in (phase 0 Main, 1 Spring; +z is south)
        signals: [[8, 8, -Math.PI / 2, 0], [-8, -8, Math.PI / 2, 0], [8, -8, 0, 1], [-8, 8, Math.PI, 1]]
            .flatMap(([ox, oz, yaw, ph]) => [Math.round((sx + ox) * 10), Math.round((sz + oz) * 10), Math.round(yaw * 1000), 65, 2, ph])
    };
    idx.towns = idx.towns.filter((t) => t.id !== town.id).concat(town);
    fs.writeFileSync(idxFile, JSON.stringify(idx, null, 1));
    console.log('wrote', path.relative(ROOT, OUT));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
