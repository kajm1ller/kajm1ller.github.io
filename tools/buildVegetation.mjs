/**
 * Bakes js/game/data/vegetation.bin: Bowling Green's real trees and ground cover.
 *
 *   node tools/buildVegetation.mjs            (downloads ~400 MB once into .cache/veg)
 *
 * Sources (all free / open):
 *   - Meta & WRI High Resolution Canopy Height (1 m, EPSG:3857 zoom-9 quadkey COGs on AWS open data):
 *     every tree crown is a local maximum of canopy height; its height and crown radius come from there.
 *   - USDA NASS Cropland Data Layer 2025 (30 m): corn / soybeans / wheat / hay / pasture / forest / wetland per field.
 *   - ESA WorldCover 2021 (10 m): trees / shrub / grass / crop / built / wetland where the CDL is coarse.
 *   - The OSM extract (newmap2/.../map.osm): landuse / leisure / natural / golf polygons override the rasters,
 *     building footprints and roads keep trunks off roofs and asphalt, waterways mark riparian strips,
 *     natural=tree leaf_type picks conifers.
 * Species per tree come from where it stands (street, yard, campus, cemetery, park, woods, riparian, fencerow,
 * farmstead windbreak, wetland), weighted by what grows there in Wood County (see SPECIES_BY_ZONE).
 *
 * Output (little endian):
 *   'VEG1' | u32 nTrees | u32 gridW | u32 gridH | f32 gx0 | f32 gz0 | f32 cell | u32 deflatedClassBytes
 *   trees: nTrees x { i16 x*2, i16 z*2, u8 h*5, u8 r*10, u8 species, u8 seed }
 *   ground classes: zlib(u8 gridW*gridH) (rows along +z; bit 7 = crop rows run along x)
 */
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache/veg');
const OUT = path.join(ROOT, 'js/game/data/vegetation.bin');
const OSM_FILE = path.join(ROOT, 'newmap2/OSM2World-latest-bin/map.osm');
fs.mkdirSync(CACHE, { recursive: true });

// ---- projection (as tools/buildTerrain.mjs / buildCityNav.mjs) ----
const B = { minLat: 41.3023, minLon: -83.7549, maxLat: 41.4497, maxLon: -83.5579 };
const R = 6378137, D2R = Math.PI / 180;
const LAT0 = (B.minLat + B.maxLat) / 2, LON0 = (B.minLon + B.maxLon) / 2, COSL = Math.cos(LAT0 * D2R);
const OX = -2324.73, OZ = -748.02;
const X0 = LON0 * D2R * R, Y0 = R * Math.log(Math.tan(Math.PI / 4 + LAT0 * D2R / 2));
const toWorld = (lat, lon) => [(lon * D2R * R - X0) * COSL + OX, -(R * Math.log(Math.tan(Math.PI / 4 + lat * D2R / 2)) - Y0) * COSL + OZ];
const mercOf = (x, z) => [X0 + (x - OX) / COSL, Y0 - (z - OZ) / COSL];
const latLonOf = (x, z) => { const [mx, my] = mercOf(x, z); return [(2 * Math.atan(Math.exp(my / R)) - Math.PI / 2) / D2R, mx / R / D2R]; };

const WORLD = { x0: -10000, z0: -9000, x1: 6000, z1: 7500 };
const CW = WORLD.x1 - WORLD.x0, CH = WORLD.z1 - WORLD.z0;     // 1 m canopy grid
const GC = 4, GW = CW / GC, GH = CH / GC;                      // 4 m ground class grid

// ---- ground classes (keep in step with js/game/vegetation.js GROUND) ----
const G = { NONE: 0, LAWN: 1, ROUGH: 2, MEADOW: 3, CORN: 4, SOY: 5, WHEAT: 6, HAY: 7, WETLAND: 8, FAIRWAY: 9, WOODS: 10, SCRUB: 11, PASTURE: 12 };
// ---- tree species (keep in step with js/game/vegetation.js SPECIES) ----
const S = {
    silverMaple: 0, redMaple: 1, sugarMaple: 2, norwayMaple: 3, pinOak: 4, burOak: 5, swampWhiteOak: 6, honeyLocust: 7,
    calleryPear: 8, linden: 9, crabapple: 10, hackberry: 11, elm: 12, cottonwood: 13, willow: 14, sycamore: 15,
    blueSpruce: 16, norwaySpruce: 17, whitePine: 18, arborvitae: 19, redCedar: 20, walnut: 21, shagbark: 22, boxelder: 23,
    redOak: 24, ginkgo: 25, serviceberry: 26, mulberry: 27,
    yew: 28, boxwood: 29, hydrangea: 30, burningBush: 31, honeysuckle: 32, dogwood: 33, sumac: 34
};
const CONIFERS = [S.blueSpruce, S.norwaySpruce, S.whitePine, S.arborvitae, S.redCedar];
// Weights per zone: Bowling Green's street tree mix (maples, honey locust, pin oak, pear, linden), Black Swamp woodlots
// (pin / swamp white / bur oak, shagbark hickory, silver maple, elm, hackberry), ditch banks (cottonwood, willow, box elder,
// sycamore), farmstead windbreaks (Norway / blue spruce, white pine), fencerows (hackberry, elm, mulberry, box elder, ash regrowth)
const SPECIES_BY_ZONE = {
    street: { silverMaple: 14, redMaple: 16, norwayMaple: 10, sugarMaple: 8, honeyLocust: 14, pinOak: 9, calleryPear: 10, linden: 8, crabapple: 4, hackberry: 3, ginkgo: 2, serviceberry: 2 },
    yard: { silverMaple: 18, redMaple: 10, sugarMaple: 8, norwayMaple: 6, pinOak: 6, blueSpruce: 8, norwaySpruce: 5, whitePine: 6, arborvitae: 5, crabapple: 6, calleryPear: 5, honeyLocust: 4, mulberry: 4, boxelder: 2, walnut: 3, redCedar: 2 },
    campus: { pinOak: 14, redOak: 10, sugarMaple: 12, redMaple: 12, honeyLocust: 12, linden: 10, ginkgo: 6, blueSpruce: 6, whitePine: 6, calleryPear: 6, serviceberry: 4, sycamore: 4 },
    cemetery: { burOak: 14, pinOak: 12, whitePine: 12, norwaySpruce: 12, blueSpruce: 8, sugarMaple: 12, redCedar: 8, arborvitae: 6, silverMaple: 8, redOak: 6 },
    park: { silverMaple: 12, sugarMaple: 10, pinOak: 12, burOak: 8, redOak: 6, honeyLocust: 8, sycamore: 6, whitePine: 8, norwaySpruce: 6, hackberry: 6, cottonwood: 4, linden: 6, crabapple: 4 },
    woods: { pinOak: 16, swampWhiteOak: 10, burOak: 8, redOak: 8, shagbark: 10, silverMaple: 10, elm: 8, hackberry: 8, walnut: 6, sugarMaple: 6, cottonwood: 4, boxelder: 4 },
    riparian: { cottonwood: 22, silverMaple: 18, willow: 14, sycamore: 12, boxelder: 14, elm: 8, hackberry: 6, swampWhiteOak: 6 },
    fencerow: { hackberry: 18, elm: 16, mulberry: 12, boxelder: 12, cottonwood: 8, walnut: 8, silverMaple: 8, redCedar: 6, shagbark: 4, burOak: 4 },
    farmstead: { norwaySpruce: 20, blueSpruce: 12, whitePine: 16, silverMaple: 14, sugarMaple: 8, walnut: 6, cottonwood: 6, arborvitae: 6, burOak: 6, mulberry: 6 },
    wetland: { willow: 30, cottonwood: 25, silverMaple: 25, boxelder: 10, swampWhiteOak: 10 }
};
const ZONE_TABLES = Object.fromEntries(Object.entries(SPECIES_BY_ZONE).map(([z, w]) => {
    const list = Object.entries(w).map(([k, v]) => [S[k], v]); const sum = list.reduce((s, e) => s + e[1], 0);
    return [z, { list, sum }];
}));
function pickSpecies(zone, r, conifer) {
    const t = ZONE_TABLES[zone];
    const list = conifer === true ? t.list.filter((e) => CONIFERS.includes(e[0])) : conifer === false ? t.list.filter((e) => !CONIFERS.includes(e[0])) : t.list;
    const use = list.length ? list : t.list, sum = use.reduce((s, e) => s + e[1], 0);
    let x = r * sum;
    for (const [sp, w] of use) { if ((x -= w) <= 0) return sp; }
    return use[use.length - 1][0];
}
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hash2 = (x, z) => { let h = Math.imul(x | 0, 73856093) ^ Math.imul(z | 0, 19349663); h = Math.imul(h ^ (h >>> 13), 0x5bd1e995); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };

// ---------------------------------------------------------------------------------------------
// GeoTIFF reading (classic + BigTIFF, strips / tiles, none / deflate / LZW, horizontal predictor, 8-bit)
// ---------------------------------------------------------------------------------------------
function openTiff(file) {
    const fd = fs.openSync(file, 'r');
    const read = (off, len) => { const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, off); return b; };
    const h = read(0, 16), big = h.readUInt16LE(2) === 43;
    const ifd = big ? Number(h.readBigUInt64LE(8)) : h.readUInt32LE(4);
    const cnt = big ? Number(read(ifd, 8).readBigUInt64LE(0)) : read(ifd, 2).readUInt16LE(0);
    const es = big ? 20 : 12, ents = read(ifd + (big ? 8 : 2), cnt * es), tags = {};
    for (let i = 0; i < cnt; i++) {
        const e = i * es, tag = ents.readUInt16LE(e), type = ents.readUInt16LE(e + 2);
        const n = big ? Number(ents.readBigUInt64LE(e + 4)) : ents.readUInt32LE(e + 4);
        const size = { 1: 1, 2: 1, 3: 2, 4: 4, 12: 8, 16: 8 }[type] || 4, inl = big ? 8 : 4, total = n * size;
        const buf = total <= inl ? ents.subarray(e + (big ? 12 : 8), e + (big ? 12 : 8) + total) : read(big ? Number(ents.readBigUInt64LE(e + 12)) : ents.readUInt32LE(e + 8), total);
        const v = [];
        for (let k = 0; k < n; k++) v.push(size === 1 ? buf[k] : size === 2 ? buf.readUInt16LE(k * 2) : type === 12 ? buf.readDoubleLE(k * 8) : size === 8 ? Number(buf.readBigUInt64LE(k * 8)) : buf.readUInt32LE(k * 4));
        tags[tag] = v;
    }
    const W = tags[256][0], H = tags[257][0], comp = (tags[259] || [1])[0], pred = (tags[317] || [1])[0];
    const tiled = !!tags[324], bw = tiled ? tags[322][0] : W, bh = tiled ? tags[323][0] : (tags[278] || [H])[0];
    const offs = tiled ? tags[324] : tags[273], lens = tiled ? tags[325] : tags[279];
    const cache = new Map();
    function block(i) {
        let b = cache.get(i);
        if (b) return b;
        const raw = read(offs[i], lens[i]);
        b = comp === 1 ? raw : comp === 8 || comp === 32946 ? zlib.inflateSync(raw) : comp === 5 ? lzw(raw, bw * bh) : null;
        if (!b) throw new Error('compression ' + comp);
        if (pred === 2) for (let y = 0; y < bh; y++) for (let x = 1; x < bw; x++) b[y * bw + x] = (b[y * bw + x] + b[y * bw + x - 1]) & 255;
        if (cache.size > 4096) cache.clear();
        cache.set(i, b);
        return b;
    }
    const across = Math.ceil(W / bw);
    return {
        W, H, tags,
        scale: tags[33550], tie: tags[33922],
        at(x, y) {
            if (x < 0 || y < 0 || x >= W || y >= H) return 0;
            const bx = Math.floor(x / bw), by = Math.floor(y / bh);
            return block(by * across + bx)[(y - by * bh) * bw + (x - bx * bw)];
        },
        close() { fs.closeSync(fd); cache.clear(); }
    };
}
function lzw(src, outLen) {
    const out = Buffer.alloc(outLen); let op = 0, bitPos = 0, width = 9;
    let dict = [], prev = null;
    const reset = () => { dict = []; for (let i = 0; i < 256; i++) dict.push([i]); dict.push(null, null); width = 9; };
    reset();
    const next = () => { let v = 0; for (let i = 0; i < width; i++) { const byte = src[(bitPos + i) >> 3]; v = (v << 1) | ((byte >> (7 - ((bitPos + i) & 7))) & 1); } bitPos += width; return v; };
    while ((bitPos + width) <= src.length * 8) {
        const code = next();
        if (code === 257) break;
        if (code === 256) { reset(); prev = null; continue; }
        let entry = dict[code];
        if (!entry) entry = prev.concat([prev[0]]);
        for (const v of entry) if (op < outLen) out[op++] = v;
        if (prev) dict.push(prev.concat([entry[0]]));
        prev = entry;
        if (dict.length + 1 >= (1 << width) && width < 12) width++;
    }
    return out;
}

async function download(url, file) {
    if (fs.existsSync(file)) return;
    console.log('downloading', url);
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}
/** Range-reads just the tiles of a remote COG we need into a sparse local copy (header + those tiles). */
async function sparseCog(url, file, needTile) {
    if (fs.existsSync(file)) return;
    const get = async (a, b) => Buffer.from(await (await fetch(url, { headers: { Range: `bytes=${a}-${b}` } })).arrayBuffer());
    const head = await get(0, 65535);
    fs.writeFileSync(file + '.head', head);
    const t = openTiff(file + '.head');   // offsets live in the first 64 KB for these COGs
    const bw = t.tags[322][0], across = Math.ceil(t.W / bw), offs = t.tags[324], lens = t.tags[325];
    const end = Math.max(...offs.map((o, i) => (needTile(i % across, Math.floor(i / across), bw) ? o + lens[i] : 0)));
    const out = Buffer.alloc(end);
    head.copy(out, 0);
    for (let i = 0; i < offs.length; i++) {
        if (!needTile(i % across, Math.floor(i / across), bw)) continue;
        (await get(offs[i], offs[i] + lens[i] - 1)).copy(out, offs[i]);
    }
    t.close(); fs.unlinkSync(file + '.head');
    fs.writeFileSync(file, out);
}

// ---------------------------------------------------------------------------------------------
// 1. OSM
// ---------------------------------------------------------------------------------------------
console.time('osm');
const osm = fs.readFileSync(OSM_FILE, 'utf8');
const parseTags = (body) => { const t = {}; const re = /<tag k="([^"]*)" v="([^"]*)"\s*\/>/g; let m; while ((m = re.exec(body || ''))) t[m[1]] = m[2]; return t; };
const nodeIdx = new Map(), NX = [], NZ = [], osmTrees = [];
{
    const re = /<node id="(\d+)" lat="([-\d.]+)" lon="([-\d.]+)"[^>]*?(\/>|>([\s\S]*?)<\/node>)/g; let m;
    while ((m = re.exec(osm))) {
        const [x, z] = toWorld(+m[2], +m[3]); nodeIdx.set(m[1], NX.length); NX.push(x); NZ.push(z);
        if (m[5] && m[5].includes('"tree"')) { const t = parseTags(m[5]); if (t.natural === 'tree') osmTrees.push({ x, z, conifer: t.leaf_type === 'needleleaved' ? true : t.leaf_type === 'broadleaved' ? false : null }); }
    }
}
const wayById = new Map(), ways = [];
{
    const re = /<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g; let m;
    while ((m = re.exec(osm))) {
        const refs = []; const nre = /<nd ref="(\d+)"\/>/g; let n;
        while ((n = nre.exec(m[2]))) { const i = nodeIdx.get(n[1]); if (i !== undefined) refs.push(i); }
        const w = { id: m[1], refs, tags: parseTags(m[2]) }; wayById.set(m[1], w); ways.push(w);
    }
}
// areas: [{ tags, rings: [[x,z,x,z...]] }] (closed ways + multipolygon relations; holes come out of the even-odd fill)
const areas = [];
for (const w of ways) if (w.refs.length > 3 && w.refs[0] === w.refs[w.refs.length - 1]) areas.push({ tags: w.tags, rings: [w.refs.flatMap((i) => [NX[i], NZ[i]])] });
{
    const re = /<relation id="\d+"[^>]*>([\s\S]*?)<\/relation>/g; let m;
    while ((m = re.exec(osm))) {
        const tags = parseTags(m[1]); if (tags.type !== 'multipolygon') continue;
        const segs = []; const mre = /<member type="way" ref="(\d+)" role="([^"]*)"\/>/g; let k;
        while ((k = mre.exec(m[1]))) { const w = wayById.get(k[1]); if (w && w.refs.length > 1) segs.push(w.refs.slice()); }
        // stitch member ways into rings
        const rings = [];
        while (segs.length) {
            let ring = segs.shift(), grew = true;
            while (ring[0] !== ring[ring.length - 1] && grew) {
                grew = false;
                for (let i = 0; i < segs.length; i++) {
                    const s = segs[i], end = ring[ring.length - 1];
                    if (s[0] === end) ring = ring.concat(s.slice(1)); else if (s[s.length - 1] === end) ring = ring.concat(s.slice(0, -1).reverse()); else continue;
                    segs.splice(i, 1); grew = true; break;
                }
            }
            if (ring.length > 3) rings.push(ring.flatMap((i) => [NX[i], NZ[i]]));
        }
        if (rings.length) areas.push({ tags, rings });
    }
}
console.timeEnd('osm');
console.log(`osm: ${areas.length} areas, ${osmTrees.length} tree nodes`);

/** Even-odd scanline fill of rings into a grid (cell size c, origin x0/z0, w x h); calls set(i, j). */
function fillRings(rings, x0, z0, c, w, h, set) {
    let minZ = Infinity, maxZ = -Infinity;
    for (const r of rings) for (let k = 1; k < r.length; k += 2) { minZ = Math.min(minZ, r[k]); maxZ = Math.max(maxZ, r[k]); }
    const j0 = Math.max(0, Math.floor((minZ - z0) / c)), j1 = Math.min(h - 1, Math.ceil((maxZ - z0) / c));
    const xs = [];
    for (let j = j0; j <= j1; j++) {
        const pz = z0 + (j + 0.5) * c; xs.length = 0;
        for (const r of rings) {
            const n = r.length / 2;
            for (let a = 0, b = n - 1; a < n; b = a++) {
                const za = r[a * 2 + 1], zb = r[b * 2 + 1];
                if ((za > pz) !== (zb > pz)) xs.push(r[a * 2] + (pz - za) / (zb - za) * (r[b * 2] - r[a * 2]));
            }
        }
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) {
            const i0 = Math.max(0, Math.ceil((xs[k] - x0) / c - 0.5)), i1 = Math.min(w - 1, Math.floor((xs[k + 1] - x0) / c - 0.5));
            for (let i = i0; i <= i1; i++) set(i, j);
        }
    }
}
/** Stamps a polyline of half width hw into a grid. */
function strokeLine(p, hw, x0, z0, c, w, h, set) {
    for (let k = 0; k + 3 < p.length; k += 2) {
        const ax = p[k], az = p[k + 1], bx = p[k + 2], bz = p[k + 3];
        const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - hw - x0) / c)), i1 = Math.min(w - 1, Math.ceil((Math.max(ax, bx) + hw - x0) / c));
        const j0 = Math.max(0, Math.floor((Math.min(az, bz) - hw - z0) / c)), j1 = Math.min(h - 1, Math.ceil((Math.max(az, bz) + hw - z0) / c));
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
            const px = x0 + (i + 0.5) * c, pz = z0 + (j + 0.5) * c;
            const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2));
            const ex = ax + dx * t - px, ez = az + dz * t - pz;
            if (ex * ex + ez * ez <= hw * hw) set(i, j);
        }
    }
}

// ---------------------------------------------------------------------------------------------
// 2. Ground classes (4 m)
// ---------------------------------------------------------------------------------------------
console.time('ground');
// CDL 2025 (EPSG:5070, 30 m)
const CDL_FILE = path.join(CACHE, 'cdl_2025.tif');
if (!fs.existsSync(CDL_FILE)) {
    const r = await (await fetch('https://nassgeodata.gmu.edu/axis2/services/CDLService/GetCDLFile?year=2025&bbox=1012186,2097993,1031136,2117071')).text();
    await download(/<returnURL>(.*?)<\/returnURL>/.exec(r)[1], CDL_FILE);
}
const cdl = openTiff(CDL_FILE);
const albers = (() => {
    const a = 6378137, f = 1 / 298.257222101, e2 = 2 * f - f * f, e = Math.sqrt(e2);
    const q = (p) => { const s = Math.sin(p); return (1 - e2) * (s / (1 - e2 * s * s) - (1 / (2 * e)) * Math.log((1 - e * s) / (1 + e * s))); };
    const m = (p) => Math.cos(p) / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
    const p1 = 29.5 * D2R, p2 = 45.5 * D2R, p0 = 23 * D2R, l0 = -96 * D2R;
    const n = (m(p1) ** 2 - m(p2) ** 2) / (q(p2) - q(p1)), C = m(p1) ** 2 + n * q(p1), r0 = a * Math.sqrt(C - n * q(p0)) / n;
    return (lat, lon) => { const r = a * Math.sqrt(C - n * q(lat * D2R)) / n, t = n * (lon * D2R - l0); return [r * Math.sin(t), r0 - r * Math.cos(t)]; };
})();
const cdlAt = (lat, lon) => { const [ax, ay] = albers(lat, lon); return cdl.at(Math.floor((ax - cdl.tie[3]) / cdl.scale[0]), Math.floor((cdl.tie[4] - ay) / cdl.scale[1])); };
// WorldCover 2021 N39W084 (EPSG:4326, 1/12000 deg), only the tiles over the map
const WC_FILE = path.join(CACHE, 'worldcover_N39W084.tif');
const wcCol = (lon) => (lon + 84) * 12000, wcRow = (lat) => (42 - lat) * 12000;
await sparseCog('https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N39W084_Map.tif', WC_FILE,
    (tx, ty, bw) => (tx + 1) * bw > wcCol(B.minLon - 0.03) && tx * bw < wcCol(B.maxLon + 0.03) && (ty + 1) * bw > wcRow(B.maxLat + 0.03) && ty * bw < wcRow(B.minLat - 0.03));
const wc = openTiff(WC_FILE);
const wcAt = (lat, lon) => wc.at(Math.floor(wcCol(lon)), Math.floor(wcRow(lat)));

const ground = new Uint8Array(GW * GH);
const CDL_CLASS = (v) => {
    if (v === 1 || v === 12 || v === 13) return G.CORN;
    if (v === 5 || v === 26 || v === 241) return G.SOY;
    if (v === 24 || v === 23 || v === 21 || v === 27 || v === 28 || v === 205) return G.WHEAT;
    if (v === 36 || v === 37 || v === 58) return G.HAY;
    if (v === 176 || v === 59 || v === 61) return G.PASTURE;
    if (v >= 141 && v <= 143) return G.WOODS;
    if (v === 152) return G.SCRUB;
    if (v === 190) return G.WOODS;
    if (v === 195) return G.WETLAND;
    if (v === 121 || v === 122) return G.LAWN;
    if (v === 123 || v === 124) return G.LAWN;     // high-intensity developed: the grass mask keeps it off hard ground
    if (v === 111) return G.NONE;
    return 0;
};
const WC_CLASS = { 10: G.WOODS, 20: G.SCRUB, 30: G.ROUGH, 40: G.SOY, 50: G.LAWN, 60: G.ROUGH, 80: G.NONE, 90: G.WETLAND, 95: G.WETLAND };
for (let j = 0; j < GH; j++) {
    for (let i = 0; i < GW; i++) {
        const [lat, lon] = latLonOf(WORLD.x0 + (i + 0.5) * GC, WORLD.z0 + (j + 0.5) * GC);
        const w = wcAt(lat, lon), c = CDL_CLASS(cdlAt(lat, lon));
        let g = WC_CLASS[w] ?? G.ROUGH;
        // the CDL says which crop (30 m); WorldCover (10 m) has the sharper edges between field, woods and town
        if (w === 40) g = c >= G.CORN && c <= G.HAY ? c : c === G.PASTURE ? G.PASTURE : G.SOY;
        else if (w === 30) g = c >= G.CORN && c <= G.HAY ? c : c === G.LAWN ? G.LAWN : c === G.PASTURE ? G.PASTURE : G.ROUGH;
        else if (w === 50 && c === G.NONE) g = G.NONE;
        ground[j * GW + i] = g;
    }
}
// OSM areas, broad first, specific last
const AREA_RULES = [
    [(t) => ['residential', 'commercial', 'retail', 'industrial', 'farmyard', 'recreation_ground', 'religious', 'railway'].includes(t.landuse) || t.amenity === 'university' || t.amenity === 'school' || t.amenity === 'college' || t.amenity === 'hospital', G.LAWN, 'keepWild'],
    [(t) => t.landuse === 'farmland', null, 'farm'],
    [(t) => t.landuse === 'meadow' || t.natural === 'grassland', G.MEADOW],
    [(t) => t.landuse === 'grass' || t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'cemetery' || t.landuse === 'village_green' || t.leisure === 'pitch' || t.leisure === 'playground', G.LAWN, 'keepWild'],
    [(t) => t.leisure === 'golf_course', G.LAWN, 'keepWild'],
    [(t) => t.golf === 'rough', G.ROUGH],
    [(t) => t.golf === 'fairway' || t.golf === 'green' || t.golf === 'tee' || t.golf === 'driving_range', G.FAIRWAY],
    [(t) => t.golf === 'bunker' || t.natural === 'sand' || t.natural === 'water' || t.landuse === 'basin' || t.landuse === 'reservoir' || t.amenity === 'parking', G.NONE],
    [(t) => t.natural === 'wood' || t.landuse === 'forest', G.WOODS],
    [(t) => t.natural === 'scrub', G.SCRUB],
    [(t) => t.natural === 'wetland', G.WETLAND],
    [(t) => t.landuse === 'orchard', G.LAWN]
];
const farmDir = new Uint8Array(GW * GH);   // 1 = rows along x
for (const [test, cls, mode] of AREA_RULES) {
    for (const a of areas) {
        if (!test(a.tags)) continue;
        let dirBit = 0;
        if (mode === 'farm') {
            // rows follow the field's longest side (the section grid, mostly)
            let best = 0; const r = a.rings[0];
            for (let k = 0; k + 3 < r.length; k += 2) { const dx = r[k + 2] - r[k], dz = r[k + 3] - r[k + 1], L = Math.hypot(dx, dz); if (L > best) { best = L; dirBit = Math.abs(dx) > Math.abs(dz) ? 1 : 0; } }
        }
        fillRings(a.rings, WORLD.x0, WORLD.z0, GC, GW, GH, (i, j) => {
            const k = j * GW + i, cur = ground[k];
            if (mode === 'farm') { farmDir[k] = dirBit | 2; if (!(cur >= G.CORN && cur <= G.HAY) && cur !== G.PASTURE && cur !== G.WOODS && cur !== G.WETLAND) ground[k] = G.SOY; return; }
            // in town, woods / wetland / scrub the rasters see stay (a lot left wild behind the houses)
            if (mode === 'keepWild' && (cur === G.WOODS || cur === G.WETLAND || cur === G.SCRUB)) return;
            ground[k] = cls;
        });
    }
}
// Crop rows: per field from OSM, else by the 400 m block (fields here are square to the section roads)
for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const k = j * GW + i, g = ground[k];
    if (g < G.CORN || g > G.HAY) continue;
    const along = farmDir[k] & 2 ? farmDir[k] & 1 : hash2(Math.floor(i / 100), Math.floor(j / 100)) < 0.5 ? 1 : 0;
    ground[k] = g | (along << 7);
}
// Mown verges along every road out of town: ROUGH / MEADOW / crops within ~6 m of the edge are mown grass
const sm = JSON.parse(fs.readFileSync(path.join(ROOT, 'js/game/data/streetMap.json'), 'utf8'));
const ROAD_HALF = [7.5, 6.5, 5.5, 5, 4.5, 3.5, 3.8, 3, 2.5];
for (const r of sm.roads) {
    const hw = ROAD_HALF[r.c] ?? 3;
    strokeLine(r.p, hw + 6, WORLD.x0, WORLD.z0, GC, GW, GH, (i, j) => { const k = j * GW + i, g = ground[k] & 127; if (g === G.ROUGH || g === G.MEADOW || g === G.PASTURE || (g >= G.CORN && g <= G.HAY)) ground[k] = G.LAWN; });
}
// Ditches and streams: tall rough grass and reeds down the banks
for (const w of ways) {
    const ww = w.tags.waterway; if (!ww || w.refs.length < 2) continue;
    const p = w.refs.flatMap((i) => [NX[i], NZ[i]]);
    strokeLine(p, ww === 'river' ? 14 : ww === 'stream' ? 6 : 3.5, WORLD.x0, WORLD.z0, GC, GW, GH, (i, j) => {
        const k = j * GW + i, g = ground[k] & 127;
        if (g === G.WOODS || g === G.NONE || g === G.FAIRWAY) return;
        ground[k] = hash2(i, j) < 0.35 ? G.WETLAND : G.ROUGH;
    });
}
cdl.close(); wc.close();
console.timeEnd('ground');

// ---------------------------------------------------------------------------------------------
// 3. Canopy height (1 m world grid) -> trees
// ---------------------------------------------------------------------------------------------
console.time('canopy');
const QK = ['030223222', '030223223'];
const T = 40075016.68557849 / 512, PX = T / 65536, HALF = 20037508.342789244;
const chm = QK.map((q) => {
    const file = path.join(CACHE, `chm_${q}.tif`);
    let tx = 0, ty = 0;
    for (const d of q) { tx = tx * 2 + (+d & 1); ty = ty * 2 + (+d >> 1); }
    return { file, mx0: tx * T - HALF, my0: HALF - ty * T };
});
for (const [k, c] of chm.entries()) await download(`https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/${QK[k]}.tif`, c.file);
for (const c of chm) c.tif = openTiff(c.file);
const canopy = new Uint8Array(CW * CH);
for (let j = 0; j < CH; j++) {
    const my = Y0 - (WORLD.z0 + j + 0.5 - OZ) / COSL;
    for (let i = 0; i < CW; i++) {
        const mx = X0 + (WORLD.x0 + i + 0.5 - OX) / COSL;
        for (const c of chm) {
            const px = Math.floor((mx - c.mx0) / PX); if (px < 0 || px >= 65536) continue;
            const v = c.tif.at(px, Math.floor((c.my0 - my) / PX));
            canopy[j * CW + i] = v > 60 ? 0 : v;   // (255 = no data)
            break;
        }
    }
    if (j % 2000 === 0) process.stdout.write(`canopy row ${j}/${CH}\r`);
}
for (const c of chm) c.tif.close();
// Nothing grows out of a roof, the asphalt or the water: clear those so crowns peak beside them
const zero = (i, j) => { canopy[j * CW + i] = 0; };
const bld = JSON.parse(fs.readFileSync(path.join(ROOT, 'js/game/data/buildings.json'), 'utf8'));
for (const id in bld) if (bld[id].p) fillRings([bld[id].p], WORLD.x0, WORLD.z0, 1, CW, CH, zero);
for (const r of sm.roads) strokeLine(r.p, (ROAD_HALF[r.c] ?? 3) + 0.5, WORLD.x0, WORLD.z0, 1, CW, CH, zero);
for (const a of areas) if (a.tags.natural === 'water' || a.tags.landuse === 'basin' || a.tags.landuse === 'reservoir') fillRings(a.rings, WORLD.x0, WORLD.z0, 1, CW, CH, zero);
console.timeEnd('canopy');

console.time('trees');
// light 3x3 smoothing in place (row-buffered), so speckle doesn't become trees
{
    const prev = new Uint8Array(CW), cur = new Uint8Array(CW);
    prev.set(canopy.subarray(0, CW));
    for (let j = 1; j < CH - 1; j++) {
        cur.set(canopy.subarray(j * CW, j * CW + CW));
        for (let i = 1; i < CW - 1; i++) {
            const n = canopy[(j + 1) * CW + i - 1] + canopy[(j + 1) * CW + i] + canopy[(j + 1) * CW + i + 1];
            const s = prev[i - 1] + prev[i] + prev[i + 1] + cur[i - 1] + cur[i] * 2 + cur[i + 1] + n;
            canopy[j * CW + i] = cur[i] === 0 ? 0 : Math.round(s / 10);
        }
        prev.set(cur);
    }
}
// building / farmstead proximity (8 m cells), waterway proximity, campus / cemetery / park areas (4 m)
const NB = 8, NBW = CW / NB, NBH = CH / NB;
const nearHouse = new Uint8Array(NBW * NBH), nearWater = new Uint8Array(NBW * NBH);
for (const id in bld) { const [fx, fz] = bld[id].p ? [bld[id].p[0], bld[id].p[1]] : [0, 0]; for (let dz = -7; dz <= 7; dz++) for (let dx = -7; dx <= 7; dx++) { const i = Math.floor((fx - WORLD.x0) / NB) + dx, j = Math.floor((fz - WORLD.z0) / NB) + dz; if (i >= 0 && j >= 0 && i < NBW && j < NBH) nearHouse[j * NBW + i] = 1; } }
for (const w of ways) if (w.tags.waterway || w.tags.natural === 'water') strokeLine(w.refs.flatMap((i) => [NX[i], NZ[i]]), 30, WORLD.x0, WORLD.z0, NB, NBW, NBH, (i, j) => { nearWater[j * NBW + i] = 1; });
for (const r of sm.water) strokeLine(r, 30, WORLD.x0, WORLD.z0, NB, NBW, NBH, (i, j) => { nearWater[j * NBW + i] = 1; });
const ZONE = { street: 1, yard: 2, campus: 3, cemetery: 4, park: 5 };
const zoneGrid = new Uint8Array(GW * GH);
const zoneOf = (t) => t.amenity === 'university' || t.amenity === 'college' || t.amenity === 'school' ? ZONE.campus : t.landuse === 'cemetery' || t.amenity === 'grave_yard' ? ZONE.cemetery
    : t.leisure === 'park' || t.leisure === 'golf_course' || t.leisure === 'nature_reserve' || t.landuse === 'recreation_ground' ? ZONE.park
    : ['residential', 'commercial', 'retail', 'industrial'].includes(t.landuse) ? ZONE.yard : 0;
for (const pass of [ZONE.yard, ZONE.park, ZONE.campus, ZONE.cemetery]) for (const a of areas) if (zoneOf(a.tags) === pass) fillRings(a.rings, WORLD.x0, WORLD.z0, GC, GW, GH, (i, j) => { zoneGrid[j * GW + i] = pass; });
for (const r of sm.roads) if (r.c >= 2 && r.c <= 7) strokeLine(r.p, (ROAD_HALF[r.c] ?? 3) + 5, WORLD.x0, WORLD.z0, GC, GW, GH, (i, j) => { if (zoneGrid[j * GW + i] === ZONE.yard) zoneGrid[j * GW + i] = ZONE.street; });
// OSM tree nodes: their leaf type for the crown found under them
const OSMC = 16, osmCells = new Map();
for (const t of osmTrees) { if (t.conifer === null) continue; const k = Math.floor(t.x / OSMC) + ',' + Math.floor(t.z / OSMC); (osmCells.get(k) || osmCells.set(k, []).get(k)).push(t); }
function osmLeaf(x, z) {
    let best = null, bd = 16;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const t of osmCells.get((Math.floor(x / OSMC) + dx) + ',' + (Math.floor(z / OSMC) + dz)) || []) { const d = (t.x - x) ** 2 + (t.z - z) ** 2; if (d < bd) { bd = d; best = t; } }
    return best ? best.conifer : null;
}

const trees = [];
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.707, 0.707], [-0.707, 0.707], [0.707, -0.707], [-0.707, -0.707]];
const zoneCount = {};
for (let j = 8; j < CH - 8; j++) {
    const row = j * CW;
    for (let i = 8; i < CW - 8; i++) {
        const v = canopy[row + i];
        if (v < 3) continue;
        // cheap 3x3 test first, then the full window (wider for taller crowns), ties broken by scan order
        if (v < canopy[row + i - 1] || v < canopy[row + i + 1] || v < canopy[row - CW + i] || v < canopy[row + CW + i]) continue;
        let ok = true;
        const rw = Math.min(7, Math.max(2, Math.round(v * 0.22)));
        for (let dz = -rw; dz <= rw && ok; dz++) {
            const rr = (j + dz) * CW;
            for (let dx = -rw; dx <= rw; dx++) {
                if (dx * dx + dz * dz > rw * rw) continue;
                const u = canopy[rr + i + dx];
                if (u > v || (u === v && (dz < 0 || (dz === 0 && dx < 0)))) { ok = false; break; }
            }
        }
        if (!ok) continue;
        // crown radius: how far out each way before the canopy drops under half the height or climbs into another crown
        let sum = 0;
        const maxR = Math.min(14, 2 + v * 0.55);
        for (const [ux, uz] of DIRS) {
            let r = 1, last = v;
            for (; r < maxR; r++) {
                const u = canopy[Math.round(j + uz * r) * CW + Math.round(i + ux * r)];
                if (u < v * 0.5 || u > last + 1) break;
                last = u;
            }
            sum += r;
        }
        // (the edge walk runs short in closed canopy: no crown narrower than its height allows)
        const crown = Math.min(Math.max(sum / DIRS.length, 1 + v * 0.2), 2 + v * 0.45);
        const x = WORLD.x0 + i + 0.5, z = WORLD.z0 + j + 0.5;
        const gi = Math.floor((x - WORLD.x0) / GC), gj = Math.floor((z - WORLD.z0) / GC);
        const g = ground[gj * GW + gi] & 127, zg = zoneGrid[gj * GW + gi];
        const bi = Math.floor(i / NB), bj = Math.floor(j / NB), house = nearHouse[bj * NBW + bi], wet = nearWater[bj * NBW + bi];
        let zone;
        if (g === G.WETLAND) zone = 'wetland';
        else if (zg === ZONE.campus) zone = 'campus';
        else if (zg === ZONE.cemetery) zone = 'cemetery';
        else if (zg === ZONE.park) zone = wet ? 'riparian' : 'park';
        else if (g === G.WOODS || g === G.SCRUB) zone = wet ? 'riparian' : 'woods';
        else if (zg === ZONE.street) zone = 'street';
        else if (zg === ZONE.yard) zone = 'yard';
        else if (wet) zone = 'riparian';
        else if (house) zone = 'farmstead';
        else zone = 'fencerow';
        zoneCount[zone] = (zoneCount[zone] || 0) + 1;
        const r = rng(i * 7919 + j * 104729);
        // a tall narrow crown is more often a conifer; OSM's leaf_type wins where it's tagged
        let conifer = osmLeaf(x, z);
        if (conifer === null && crown < v * 0.18 && v > 6 && zone !== 'street') conifer = r() < 0.75 ? true : null;
        const sp = pickSpecies(zone, r(), conifer);
        trees.push([x + (r() - 0.5) * 0.8, z + (r() - 0.5) * 0.8, v, crown, sp, (r() * 256) | 0]);
    }
}
console.timeEnd('trees');
console.log(`${trees.length} trees`, zoneCount);

// Foundation plantings: yews, boxwoods, hydrangeas and burning bushes along each house's street side, an arborvitae
// at a corner now and then (the way nearly every house in town is planted)
{
    let n = 0;
    for (const id in bld) {
        const b = bld[id], p = b.p; if (!p || !b.fp || p.length < 8) continue;
        let area = 0, cx = 0, cz = 0; const m = p.length / 2;
        for (let a = 0, c = m - 1; a < m; c = a++) { area += p[c * 2] * p[a * 2 + 1] - p[a * 2] * p[c * 2 + 1]; cx += p[a * 2] / m; cz += p[a * 2 + 1] / m; }
        area = Math.abs(area) / 2;
        if (area < 50 || area > 450) continue;
        const zg = zoneGrid[Math.floor((cz - WORLD.z0) / GC) * GW + Math.floor((cx - WORLD.x0) / GC)];
        if (zg !== ZONE.yard && zg !== ZONE.street) continue;
        // the wall nearest the street point
        let best = -1, bd = Infinity;
        for (let a = 0; a < m; a++) { const c = (a + 1) % m, mx = (p[a * 2] + p[c * 2]) / 2, mz = (p[a * 2 + 1] + p[c * 2 + 1]) / 2, d = (mx - b.fp[0]) ** 2 + (mz - b.fp[1]) ** 2; if (d < bd) { bd = d; best = a; } }
        const c = (best + 1) % m, ax = p[best * 2], az = p[best * 2 + 1], ex = p[c * 2] - ax, ez = p[c * 2 + 1] - az, L = Math.hypot(ex, ez);
        if (L < 4) continue;
        let nx = -ez / L, nz = ex / L;
        if ((ax + ex / 2 + nx - cx) ** 2 + (az + ez / 2 + nz - cz) ** 2 < (ax + ex / 2 - cx) ** 2 + (az + ez / 2 - cz) ** 2) { nx = -nx; nz = -nz; }
        const r = rng(+id), kind = [S.yew, S.boxwood, S.hydrangea, S.burningBush][(r() * 4) | 0], count = Math.min(6, Math.floor(L / 2.2));
        for (let k = 0; k < count; k++) {
            const t = (k + 0.5) / count;
            if (r() < 0.25) continue;   // the door, a gap
            const sz = 0.8 + r() * 0.7;
            trees.push([ax + ex * t + nx * 1.0, az + ez * t + nz * 1.0, sz, sz * 0.55, r() < 0.8 ? kind : S.yew, (r() * 256) | 0]);
            n++;
        }
        if (r() < 0.3) { const e = r() < 0.5 ? 0 : 1; trees.push([ax + ex * e + nx * 1.2 + (e ? -ex : ex) / L * 0.8, az + ez * e + nz * 1.2 + (e ? -ez : ez) / L * 0.8, 2.5 + r() * 2, 0.6 + r() * 0.3, S.arborvitae, (r() * 256) | 0]); n++; }
    }
    console.log(`${n} foundation shrubs`);
}

// Understory: Amur honeysuckle (everywhere in Wood County's woodlots), grey / red-osier dogwood, sumac on the edges;
// thick in scrub, scattered under the woods' canopy
{
    let n = 0;
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
        const g = ground[j * GW + i] & 127;
        const per = g === G.SCRUB ? 4 : g === G.WOODS ? 25 : g === G.WETLAND ? 60 : 0;   // one per this many cells
        if (!per || hash2(i * 3 + 1, j * 5 + 2) * per >= 1) continue;
        const r = rng(i * 92821 + j * 68917), x = WORLD.x0 + (i + r()) * GC, z = WORLD.z0 + (j + r()) * GC;
        if (canopy[Math.floor(z - WORLD.z0) * CW + Math.floor(x - WORLD.x0)] === 0 && g === G.WOODS && r() < 0.5) continue;
        const sp = g === G.WETLAND ? S.dogwood : r() < 0.6 ? S.honeysuckle : r() < 0.6 ? S.dogwood : S.sumac, h = 1.4 + r() * 2.2;
        trees.push([x, z, h, h * (0.4 + r() * 0.2), sp, (r() * 256) | 0]);
        n++;
    }
    console.log(`${n} understory shrubs`);
}

// ---------------------------------------------------------------------------------------------
// 3b. Settle: no trunk in a building, on a road, kerb, sidewalk, downtown paving, driveway, parking lot or the rails.
// A trunk that is moves to the nearest free spot within MOVE m (shrubs need their whole radius clear), else it's dropped;
// crowns are kept from swallowing the houses beside them.
// ---------------------------------------------------------------------------------------------
console.time('settle');
{
    const BLD = 1, HARD = 2, MOVE = 3;
    const mask = new Uint8Array(CW * CH);
    const put = (v) => (i, j) => { mask[j * CW + i] |= v; };
    for (const id in bld) if (bld[id].p) { fillRings([bld[id].p], WORLD.x0, WORLD.z0, 1, CW, CH, put(BLD)); strokeLine(bld[id].p.concat(bld[id].p.slice(0, 2)), 0.6, WORLD.x0, WORLD.z0, 1, CW, CH, put(BLD)); }
    const bars = JSON.parse(fs.readFileSync(path.join(ROOT, 'js/game/data/bars.json'), 'utf8'));
    for (const b of [...bars.buildings, ...(bars.bars || []), ...(bars.fillers || [])]) {
        if (!(b.minX < b.maxX)) continue;
        fillRings([[b.minX - 1, b.minZ - 1, b.maxX + 1, b.minZ - 1, b.maxX + 1, b.maxZ + 1, b.minX - 1, b.maxZ + 1]], WORLD.x0, WORLD.z0, 1, CW, CH, put(BLD));
    }
    for (const g of JSON.parse(fs.readFileSync(path.join(ROOT, 'js/game/data/gasStations.json'), 'utf8'))) {
        // store + pump canopy + forecourt
        const c = Math.cos(g.yaw), s = Math.sin(g.yaw), hw = g.w * 0.8 + 3, hd = g.d * 0.8 + 3, ring = [];
        for (const [a, b] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) ring.push(g.x + a * c - b * s, g.z + a * s + b * c);
        fillRings([ring], WORLD.x0, WORLD.z0, 1, CW, CH, put(BLD));
    }
    for (const r of sm.roads) strokeLine(r.p, Math.max(2, (ROAD_HALF[r.c] ?? 3) - 0.5), WORLD.x0, WORLD.z0, 1, CW, CH, put(HARD));
    // What the map actually draws: its asphalt, concrete, paving, gravel, ballast, kerbs and water on the ground, and
    // every roof-like (up-facing, raised) surface (buildings OSM2World drew that buildings.json doesn't know)
    const OBJ_DIR = path.join(ROOT, 'mapfinal'), HARD_MAT = /^(ASPHALT|CONCRETE|PAVING_STONE|GRAVEL|RAIL_BALLAST|KERB|WATER|ROAD_MARKING)/, SKIP_MAT = /^(TREE_|POWER_|CHAIN_LINK|HEDGE|TERRAIN|GRASS|EARTH)/;
    let objTris = 0;
    const tri = (ax, az, bx, bz, cx, cz, v) => {
        const i0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) - WORLD.x0)), i1 = Math.min(CW - 1, Math.floor(Math.max(ax, bx, cx) - WORLD.x0));
        const j0 = Math.max(0, Math.floor(Math.min(az, bz, cz) - WORLD.z0)), j1 = Math.min(CH - 1, Math.floor(Math.max(az, bz, cz) - WORLD.z0));
        if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4e6) return;
        const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (Math.abs(d) < 1e-9) return;
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
            const px = WORLD.x0 + i + 0.5, pz = WORLD.z0 + j + 0.5;
            const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / d, l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / d;
            if (l1 >= -0.3 && l2 >= -0.3 && 1 - l1 - l2 >= -0.3) mask[j * CW + i] |= v;
        }
    };
    for (const f of fs.existsSync(OBJ_DIR) ? fs.readdirSync(OBJ_DIR).filter((f) => f.endsWith('.obj')) : []) {
        const V = [];
        let mode = 0;   // 0 skip, 1 hard ground, 2 maybe a roof
        for (const L of fs.readFileSync(path.join(OBJ_DIR, f), 'utf8').split('\n')) {
            if (L.charCodeAt(0) === 118 && L.charCodeAt(1) === 32) { const p = L.split(/\s+/); V.push(+p[1] + OX, +p[2], +p[3] + OZ); }
            else if (L.startsWith('usemtl')) { const m = L.slice(7).trim(); mode = HARD_MAT.test(m) ? 1 : SKIP_MAT.test(m) ? 0 : 2; }
            else if (mode && L.startsWith('f ')) {
                const p = L.trim().split(/\s+/).slice(1).map((t) => { const i = parseInt(t, 10); return (i < 0 ? V.length / 3 + i : i - 1) * 3; });
                for (let k = 1; k + 1 < p.length; k++) {
                    const a = p[0], b = p[k], c = p[k + 1];
                    const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2];
                    const ny = uz * vx - ux * vz, len = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx);
                    if (len < 1e-6 || Math.abs(ny) / len < 0.3) continue;   // walls
                    const minY = Math.min(V[a + 1], V[b + 1], V[c + 1]);
                    if (mode === 1 ? minY > 1.5 : minY < 2) continue;      // (the OBJ is flat: ground at ~0)
                    tri(V[a], V[a + 2], V[b], V[b + 2], V[c], V[c + 2], mode === 1 ? HARD : BLD);
                    objTris++;
                }
            }
        }
    }
    console.log(`map surfaces rasterised: ${objTris} triangles`);
    for (const r of sm.rails) strokeLine(r, 3, WORLD.x0, WORLD.z0, 1, CW, CH, put(HARD));
    const swk = JSON.parse(fs.readFileSync(path.join(ROOT, 'js/game/data/sidewalks.json'), 'utf8'));
    const dm = (p) => p.map((v) => v / 10);
    for (const c of swk.curbs) strokeLine(dm(c), 0.6, WORLD.x0, WORLD.z0, 1, CW, CH, put(HARD));
    for (const w of swk.walks) strokeLine(dm(w), 1.1, WORLD.x0, WORLD.z0, 1, CW, CH, put(HARD));
    for (const p of swk.plazas) { const ring = []; for (let k = 0; k + 2 < p.length; k += 3) ring.push(p[k] / 10, p[k + 1] / 10); fillRings([ring], WORLD.x0, WORLD.z0, 1, CW, CH, put(HARD)); }
    for (const w of ways) {
        const t = w.tags;
        if (t.highway === 'service' || t.highway === 'footway' || t.highway === 'path' || t.highway === 'cycleway' || t.highway === 'pedestrian') strokeLine(w.refs.flatMap((i) => [NX[i], NZ[i]]), t.highway === 'service' ? 2.2 : 1.2, WORLD.x0, WORLD.z0, 1, CW, CH, put(HARD));
    }
    for (const a of areas) {
        const t = a.tags;
        if (t.amenity === 'parking' || t.highway === 'pedestrian' || t.leisure === 'pitch' && t.surface && t.surface !== 'grass' || t.natural === 'water' || t.building) fillRings(a.rings, WORLD.x0, WORLD.z0, 1, CW, CH, put(t.building ? BLD : HARD));
    }
    // Two-pass chamfer distance (half metres, capped) to anything forbidden, and to buildings alone
    const chamfer = (bit) => {
        const d = new Uint8Array(CW * CH).fill(255);
        for (let k = 0; k < d.length; k++) if (mask[k] & bit) d[k] = 0;
        for (let j = 1; j < CH; j++) for (let i = 1; i < CW - 1; i++) {
            const k = j * CW + i; let v = d[k];
            v = Math.min(v, d[k - 1] + 2, d[k - CW] + 2, d[k - CW - 1] + 3, d[k - CW + 1] + 3);
            d[k] = v > 255 ? 255 : v;
        }
        for (let j = CH - 2; j >= 0; j--) for (let i = CW - 2; i >= 1; i--) {
            const k = j * CW + i; let v = d[k];
            v = Math.min(v, d[k + 1] + 2, d[k + CW] + 2, d[k + CW + 1] + 3, d[k + CW - 1] + 3);
            d[k] = v > 255 ? 255 : v;
        }
        return d;
    };
    const dAll = chamfer(BLD | HARD), dBld = chamfer(BLD);
    const at = (d, x, z) => { const i = Math.floor(x - WORLD.x0), j = Math.floor(z - WORLD.z0); return i < 0 || j < 0 || i >= CW || j >= CH ? 255 : d[j * CW + i] / 2; };
    const SHRUBS = new Set([S.yew, S.boxwood, S.hydrangea, S.burningBush, S.honeysuckle, S.dogwood, S.sumac]);
    let moved = 0, dropped = 0;
    const kept = [];
    for (const t of trees) {
        const need = SHRUBS.has(t[4]) ? Math.max(0.5, t[3] * 0.8) : 0.8;
        if (at(dAll, t[0], t[1]) < need) {
            // nearest clear cell, ring by ring
            let best = null;
            for (let r = 1; r <= MOVE && !best; r++) {
                let bd = Infinity;
                for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
                    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
                    const x = t[0] + dx, z = t[1] + dz;
                    if (at(dAll, x, z) >= need && dx * dx + dz * dz < bd) { bd = dx * dx + dz * dz; best = [x, z]; }
                }
            }
            if (!best) { dropped++; continue; }
            t[0] = best[0]; t[1] = best[1]; moved++;
        }
        // a crown can overhang a roof a little, not grow through the house
        if (!SHRUBS.has(t[4])) t[3] = Math.max(1, Math.min(t[3], at(dBld, t[0], t[1]) + 1.5));
        kept.push(t);
    }
    trees.length = 0;
    for (const t of kept) trees.push(t);
    console.log(`settled: ${moved} moved, ${dropped} dropped, ${trees.length} left`);
}
console.timeEnd('settle');

// ---------------------------------------------------------------------------------------------
// 4. Write
// ---------------------------------------------------------------------------------------------
const cls = zlib.deflateSync(ground, { level: 9 });
const head = Buffer.alloc(32);
head.write('VEG1', 0); head.writeUInt32LE(trees.length, 4); head.writeUInt32LE(GW, 8); head.writeUInt32LE(GH, 12);
head.writeFloatLE(WORLD.x0, 16); head.writeFloatLE(WORLD.z0, 20); head.writeFloatLE(GC, 24); head.writeUInt32LE(cls.length, 28);
const tb = Buffer.alloc(trees.length * 8);
trees.forEach(([x, z, h, r, sp, seed], k) => {
    const o = k * 8;
    tb.writeInt16LE(Math.round(x * 2), o); tb.writeInt16LE(Math.round(z * 2), o + 2);
    tb[o + 4] = Math.min(255, Math.round(h * 5)); tb[o + 5] = Math.min(255, Math.round(r * 10)); tb[o + 6] = sp; tb[o + 7] = seed;
});
fs.writeFileSync(OUT, Buffer.concat([head, tb, cls]));
const counts = new Array(13).fill(0); for (const g of ground) counts[g & 127]++;
console.log(`wrote ${OUT} (${((32 + tb.length + cls.length) / 1e6).toFixed(2)} MB); ground cells per class`, Object.fromEntries(Object.entries(G).map(([k, v]) => [k, counts[v]])));

// VEG_DEBUG=x,z writes a 600 m crop of the canopy (grey) with the trees found (red) to .cache/veg/debug.ppm
if (process.env.VEG_DEBUG) {
    const [cx, cz] = process.env.VEG_DEBUG.split(',').map(Number), N = 600, img = Buffer.alloc(N * N * 3);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const i = Math.round(cx - N / 2 + x - WORLD.x0), j = Math.round(cz - N / 2 + y - WORLD.z0), v = Math.min(255, canopy[j * CW + i] * 9);
        const g = ground[Math.floor(j / GC) * GW + Math.floor(i / GC)] & 127, o = (y * N + x) * 3;
        img[o] = v; img[o + 1] = Math.max(v, g === G.LAWN ? 40 : 0); img[o + 2] = v;
    }
    for (const [x, z, , r] of trees) {
        const px = Math.round(x - cx + N / 2), py = Math.round(z - cz + N / 2);
        for (let a = 0; a < 24; a++) { const qx = Math.round(px + Math.cos(a / 3.82) * r), qy = Math.round(py + Math.sin(a / 3.82) * r); if (qx >= 0 && qy >= 0 && qx < N && qy < N) { const o = (qy * N + qx) * 3; img[o] = 255; img[o + 1] = 0; img[o + 2] = 0; } }
    }
    fs.writeFileSync(path.join(CACHE, 'debug.ppm'), Buffer.concat([Buffer.from(`P6 ${N} ${N} 255\n`), img]));
}
