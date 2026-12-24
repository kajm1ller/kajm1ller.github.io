/**
 * js/game/terrain.js
 *
 * The ground's real height (data/terrain.bin, baked by tools/buildTerrain.mjs from the USGS 3DEP bare-earth lidar
 * DEM): Bowling Green rises and falls gently, ~14 m across the town (202..217 m), with sharp little banks at ponds,
 * ditches and embankments.
 *
 * Game height y = (elevation - TERRAIN_DATUM) * exaggeration. Two levels: the whole map every 16 m and the town
 * every 4 m; heightAt reads the fine one inside the town (blending into the coarse one over its outer EDGE_BLEND m)
 * and the coarse one elsewhere, bilinear between samples.
 *
 *   const terrain = Terrain.decode(arrayBuffer);   // or await loadTerrain(url)
 *   terrain.heightAt(x, z)        game y of the ground
 *   terrain.normalAt(x, z, out)   unit up-facing normal {x, y, z}
 *   terrain.slopeAt(x, z)         grade (rise / run)
 * No three.js; tested in test/unit/terrain.test.js.
 *
 * The rest of Ohio comes in 16 km tiles (terrain/ohio/<tx>_<tz>.bin, tools/buildOhioTerrain.mjs) outside the base
 * levels' box: attachTiles(index, get) with a synchronous get(key) -> bytes | null (server.js reads the file; the page
 * and the map workers fetch ahead with attachTileUrl / ensureTiles). Each tile's drawn grid (PL_COARSE) is worked out
 * from its own samples (with an overlap past its edge, so neighbours agree along it) and, on the base box's edge, from
 * the base's own grid, so the two meet without a crack and Bowling Green / Toledo stay exactly as they were. Where a
 * tile isn't here (yet), the ground is the base's nearest edge.
 */

export const TERRAIN_DATUM = 206;          // m above sea level that is game y = 0 (about the town's median)
export const TERRAIN_BASE = 150;           // stored heights are centimetres above this
const MAGIC = 0x5245544b;                  // 'KTER'
const EDGE_BLEND = 120;                    // m: the fine level fades into the coarse one this far in from its edge
// The ground everything stands on is piecewise linear on a square grid (each cell split along its x = z diagonal):
// PL_FINE m in the town, PL_COARSE m outside. The map's ground-like surfaces are cut along exactly these lines
// (mapPartParse.js putOnTerrain), so every surface lying on the ground is exactly coplanar with every other one where
// they overlap (roads over verges, lawns over the ground sheet: the map's small fixed lifts decide which shows, as on
// the old flat map), and cars, people, kerbs and grass standing on heightAt are exactly on the drawn ground.
export const PL_FINE = 16, PL_COARSE = 64;
const ROAD_CELL = 32;          // m: road surface buckets (roadDeckAt)
export const ROAD_VERGE = 6;   // m past a graded road's edge the drawn ground is eased to meet it (drawnAt)
const ROAD_MARGIN = 19;        // m past a road's edge its buckets reach (the verge, and mapStream asking round a 16 m quad)
// A bridge's approach: the deck's ends sit on the embankment tops (full-detail lidar); the drawn grid smooths those
// away, so past each end the road ramps down at this grade (retaining walls each side) until it meets the drawn ground
const BRIDGE_GRADE = 0.05, BRIDGE_RAMP_MAX = 90;
// A long deck stays this far above the ground under it (where the ground rises mid-span), eased in over EASE m
const DECK_CLEAR = 1.2, EASE = 30;

/**
 * Packs levels ({ x0, z0, cell, nx, nz, heights: Float32Array of metres }) into the terrain.bin format:
 * u32 magic, u32 header length, header JSON (padded to 4 bytes), then each level's Uint16 cm above TERRAIN_BASE.
 */
export function encodeTerrain(levels, meta = {}) {
    // (meta.base: another base for the stored centimetres: Ohio's tiles go below TERRAIN_BASE, down to the Ohio River)
    const base = meta.base !== undefined ? meta.base : TERRAIN_BASE;
    const head = {
        version: 1, datum: TERRAIN_DATUM, base: TERRAIN_BASE, scale: 0.01, ...meta,
        levels: levels.map((l) => ({ x0: l.x0, z0: l.z0, cell: l.cell, nx: l.nx, nz: l.nz }))
    };
    let json = JSON.stringify(head);
    while ((8 + json.length) % 4) json += ' ';
    const jsonBytes = new TextEncoder().encode(json);
    const total = 8 + jsonBytes.length + levels.reduce((s, l) => s + l.nx * l.nz * 2 + ((l.nx * l.nz * 2) % 4), 0);
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, MAGIC, true);
    dv.setUint32(4, jsonBytes.length, true);
    out.set(jsonBytes, 8);
    let off = 8 + jsonBytes.length;
    for (const l of levels) {
        for (let i = 0; i < l.nx * l.nz; i++) {
            const v = Math.round((l.heights[i] - base) * 100);
            dv.setUint16(off + i * 2, Math.max(0, Math.min(65535, Number.isFinite(v) ? v : 0)), true);
        }
        off += l.nx * l.nz * 2 + ((l.nx * l.nz * 2) % 4);
    }
    return out;
}

export class Terrain {
    /** @param {{ x0, z0, cell, nx, nz, h: Float32Array }[]} levels coarse first, finer after; heights in game y */
    constructor(levels, meta = {}) {
        this.levels = levels;
        this.meta = meta;
        this.exaggeration = 1;
        // Where the PL_COARSE grid still applies (terrain.bin's header: Bowling Green's own map, all loaded up front, its
        // farmland on the 64 m grid it was baked on). Everywhere outside it (Toledo, the corridor, the rest of Ohio) the
        // ground is drawn on the PL_FINE grid, the lidar's own 16 m, from the base level or the tiles. Without one (a
        // synthetic terrain): the coarse grid over the base, tiles outside it.
        this.coarseBox = meta.coarseBox || null;
    }

    /** From the terrain.bin bytes. */
    static decode(buffer, { exaggeration = 1, pl = null } = {}) {
        const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if (dv.getUint32(0, true) !== MAGIC) throw new Error('not a terrain.bin');
        const n = dv.getUint32(4, true);
        const head = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + n)));
        let off = 8 + n;
        const levels = head.levels.map((L) => {
            const count = L.nx * L.nz;
            const h = new Float32Array(count);
            const base = head.base - head.datum;
            for (let i = 0; i < count; i++) h[i] = (base + dv.getUint16(off + i * 2, true) * head.scale) * exaggeration;
            off += count * 2 + ((count * 2) % 4);
            return { ...L, h };
        });
        const t = new Terrain(levels, head);
        t.exaggeration = exaggeration;
        // (a coarser grid for phones: fewer cuts in the map's ground, so far less geometry; the coarse step a multiple of the fine)
        if (pl && pl[0] > 0 && pl[1] >= pl[0] && pl[1] % pl[0] === 0) t.plSteps = [pl[0], pl[1]];
        t.bridgeData = (head.bridges || []).concat(head.bridgesMore || []);   // (BG's, then Toledo's / the corridor's)
        t._addRoadDecks(head.roadDecks);
        return t;
    }

    /** A flat terrain (everything at y = 0): what the game had before, and the fallback when there's no data. */
    static flat() {
        return new Terrain([], { flat: true });
    }

    _sample(L, x, z) {
        const fx = (x - L.x0) / L.cell - 0.5, fz = (z - L.z0) / L.cell - 0.5;
        const i = Math.max(0, Math.min(L.nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(L.nz - 2, Math.floor(fz)));
        const u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fz - j));
        const r = j * L.nx + i, h = L.h;
        return (h[r] * (1 - u) + h[r + 1] * u) * (1 - v) + (h[r + L.nx] * (1 - u) + h[r + L.nx + 1] * u) * v;
    }

    /** How far inside level L's footprint (x, z) is (m; negative outside). */
    _inside(L, x, z) {
        return Math.min(x - L.x0, L.x0 + L.nx * L.cell - x, z - L.z0, L.z0 + L.nz * L.cell - z);
    }

    /** Ground height (game y) at (x, z): the piecewise-linear surface the map is drawn on (see PL_FINE). */
    heightAt(x, z) {
        if (!this.levels.length) return 0;
        const P = this._pl || this._buildPL();
        const F = P.fine, C = P.coarse;
        if (F && x >= F.x0 && x <= F.x1 && z >= F.z0 && z <= F.z1) return plEval(F, x, z);
        if (this._outside(x, z)) {
            const g = this._tilePL(x, z);
            if (g) return plEval(g, x, z);
        }
        return plEval(C, x, z);
    }

    /** Whether (x, z) is drawn on the outer grid (tiles / PL_FINE), not the base's coarse one. */
    _outside(x, z) {
        const B = this.coarseBox;
        if (B) return x < B.x0 || x > B.x1 || z < B.z0 || z > B.z1;
        if (!this._tiles) return false;
        const C = (this._pl || this._buildPL()).coarse;
        return x < C.x0 || x > C.x1 || z < C.z0 || z > C.z1;
    }

    // ---- the rest of Ohio, in tiles -------------------------------------------------------------------------------

    /**
     * index: terrain/ohio/index.json ({ size, cell, overlap, tiles: [keys] }); get(key): the tile's bytes now, or null.
     * maxTiles: how many decoded tiles to keep (each ~4 MB).
     */
    attachTiles(index, get, maxTiles = 24) {
        this._tiles = { size: index.size, have: new Set(index.tiles), get, levels: new Map(), max: maxTiles, stamp: 0, version: 0 };
        this._outerPL = null;   // (grids made before the tiles came from the base alone)
        this._tileIndex = index;
        return this;
    }

    /** Page / worker: the index and tiles from a URL (fetched by ensureTiles; heightAt reads what's here). */
    async attachTileUrl(baseUrl, maxTiles = 24) {
        const index = await fetch(baseUrl + 'index.json').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
        const bytes = new Map();
        this._tileFetch = { baseUrl, bytes, pending: new Map() };
        return this.attachTiles(index, (k) => bytes.get(k) || null, maxTiles);
    }

    /** Fetches the tiles over a box that aren't here (page / worker). Resolves when they are. */
    ensureTiles(x0, z0, x1, z1) {
        const T = this._tiles, F = this._tileFetch;
        if (!T || !F) return Promise.resolve();
        const want = [];
        for (let tx = Math.floor(x0 / T.size); tx <= Math.floor(x1 / T.size); tx++) for (let tz = Math.floor(z0 / T.size); tz <= Math.floor(z1 / T.size); tz++) {
            const k = tx + '_' + tz;
            if (!T.have.has(k) || F.bytes.has(k)) continue;
            let p = F.pending.get(k);
            if (!p) {
                p = fetch(F.baseUrl + k + '.bin').then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => { if (b) F.bytes.set(k, new Uint8Array(b)); })
                    .catch(() => {}).finally(() => F.pending.delete(k));
                F.pending.set(k, p);
            }
            want.push(p);
        }
        // (the bytes of tiles far from this box go once there are more than the decoded cache holds)
        if (F.bytes.size > T.max) {
            const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
            const far = [...F.bytes.keys()].map((k) => { const [a, b] = k.split('_').map(Number); return [k, Math.hypot((a + 0.5) * T.size - cx, (b + 0.5) * T.size - cz)]; })
                .sort((a, b) => b[1] - a[1]);
            for (const [k] of far.slice(0, F.bytes.size - T.max)) { F.bytes.delete(k); T.levels.delete(k); if (this._outerPL) this._outerPL.delete(k); }
        }
        return Promise.all(want).then(() => { this._takeTileBridges(); });
    }

    /** Whether the ground at (x, z) is known (inside the base, or its tile is here). */
    groundReadyAt(x, z) {
        if (!this.levels.length) return true;
        if (!this._outside(x, z)) return true;
        return !!this._tilePL(x, z);
    }

    _tileLevel(k) {
        const T = this._tiles;
        let L = T.levels.get(k);
        if (L) { L.used = ++T.stamp; return L; }
        if (!T.have.has(k)) return null;
        const bytes = T.get(k);
        if (!bytes) return null;
        const dt = Terrain.decode(bytes, { exaggeration: this.exaggeration });
        L = dt.levels[0];
        L.used = ++T.stamp;
        T.levels.set(k, L);
        T.version++;
        this._addRoadDecks(dt.meta && dt.meta.roadDecks);
        // its bridges, made once all the tiles they touch are here (_takeTileBridges)
        if (dt.bridgeData.length) {
            if (!this._pendingBridges) this._pendingBridges = new Map();
            const S = T.size;
            for (const b of dt.bridgeData) {
                if (b.i === undefined || (this._bridgeIds && this._bridgeIds.has(b.i)) || this._pendingBridges.has(b.i)) continue;
                const keys = new Set();
                for (let i = 0; i < b.p.length; i += 2) {
                    const px = b.p[i] / 10, pz = b.p[i + 1] / 10;
                    // (100 m round each point: the embankment tops and ramps past the ends)
                    for (const [dx, dz] of [[0, 0], [100, 0], [-100, 0], [0, 100], [0, -100]]) {
                        const kk = Math.floor((px + dx) / S) + '_' + Math.floor((pz + dz) / S);
                        if (T.have.has(kk)) keys.add(kk);
                    }
                }
                this._pendingBridges.set(b.i, { data: b, keys: [...keys] });
            }
        }
        if (T.levels.size > T.max) {
            let oldK = null, oldU = Infinity;
            for (const [kk, v] of T.levels) if (v.used < oldU) { oldU = v.used; oldK = kk; }
            T.levels.delete(oldK);
            if (this._outerPL) this._outerPL.delete(oldK);
        }
        return L;
    }

    /**
     * The outer drawn grid over the 16 km square (x, z) is in (TILE size; null when its ground isn't here). Its nodes:
     * on or in the coarse box, the coarse grid's surface (so the two meet exactly); in the base level's data, the base
     * (Toledo, the corridor); else the Ohio tile's.
     */
    _tilePL(x, z) {
        const S = this._tiles ? this._tiles.size : 16000;
        const tx = Math.floor(x / S), tz = Math.floor(z / S), k = tx + '_' + tz;
        const cache = this._outerPL || (this._outerPL = new Map());
        let g = cache.get(k);
        if (g) { g.used = ++this._outerStamp || (this._outerStamp = 1); return g; }
        const P = this._pl || this._buildPL(), C = P.coarse, L0 = this.levels[0];
        const B = this.coarseBox || C;
        const s = this.coarseBox ? (this.plSteps ? this.plSteps[0] : PL_FINE) : C.s;
        const x0 = tx * S, z0 = tz * S, n = Math.round(S / s) + 1;
        // (half a sample in: the base level's bilinear is exact there)
        const inL0 = (px, pz) => !!this.coarseBox && px >= L0.x0 + L0.cell / 2 && px <= L0.x0 + (L0.nx - 0.5) * L0.cell && pz >= L0.z0 + L0.cell / 2 && pz <= L0.z0 + (L0.nz - 0.5) * L0.cell;
        let L = null;
        if (!(inL0(x0, z0) && inL0(x0 + S, z0 + S))) {
            L = this._tiles ? this._tileLevel(k) : null;
            // its tile exists but isn't here yet: not known (with no tile for it, or no tiles at all: the base, clamped)
            if (!L && (this._tiles ? this._tiles.have.has(k) || !this.coarseBox : !this.coarseBox)) return null;
        }
        const v = new Float32Array(n * n);
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
            const nx = x0 + i * s, nz = z0 + j * s;
            v[j * n + i] = nx >= B.x0 && nx <= B.x1 && nz >= B.z0 && nz <= B.z1 ? plEval(C, nx, nz)
                : inL0(nx, nz) || !L ? this._sample(L0, nx, nz) : this._sample(L, nx, nz);
        }
        g = { x0, z0, x1: x0 + S, z1: z0 + S, s, nx: n, nz: n, v, used: ++this._outerStamp || (this._outerStamp = 1) };
        cache.set(k, g);
        // (each is 4 MB at 16 m: a few round you)
        const max = this._tiles ? this._tiles.max : 8;
        if (cache.size > max) {
            let oldK = null, oldU = Infinity;
            for (const [kk, gg] of cache) if (gg.used < oldU) { oldU = gg.used; oldK = kk; }
            cache.delete(oldK);
        }
        return g;
    }

    /**
     * The bridges (tools/buildBridges.mjs), with their deck heights: each deck runs straight from the ground at one end
     * (the top of its embankment) to the ground at the other, never closer than BRIDGE_CLEAR to the ground under it.
     * [{ kind, w, layer, name, x: [], z: [], s: [] (distance along), y0, y1, len }]
     */
    get bridges() {
        if (!this._bridges) {
            this._bridges = [];
            this._bridgeGrid = new Map();
            this._bridgeIds = new Set();
            this._addBridges(this.bridgeData || []);
        }
        return this._bridges;
    }

    /**
     * Makes bridges from their data ({ i?, k, w, l, n, p, u? }) and adds them (once each, by id): each end on the top of
     * its embankment, the deck straight between, ramps past each end. Returns the ones added (and tells onBridges).
     */
    _addBridges(list) {
        if (!this._bridges) { this._bridges = []; this._bridgeGrid = new Map(); this._bridgeIds = new Set(); }
        const out = [];
        for (const b of list) {
            if (b.i !== undefined) { if (this._bridgeIds.has(b.i)) continue; this._bridgeIds.add(b.i); }
            const x = [], z = [], s = [0];
            for (let i = 0; i < b.p.length; i += 2) { x.push(b.p[i] / 10); z.push(b.p[i + 1] / 10); }
            for (let i = 1; i < x.length; i++) s.push(s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]));
            const len = s[s.length - 1];
            if (len < 1) continue;
            // each end: the top of its embankment (the highest of the full-detail lidar up to 15 m out beyond it), and
            // how far out the drawn (gridded) ground takes to come up to it: the deck carries on level that far over
            // its abutment (wingwalls each side), so the approach road meets it with no dip
            const endOf = (i, j) => {
                const dx = x[i] - x[j], dz = z[i] - z[j], l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
                let y = -Infinity;
                for (let d = 0; d <= 15; d++) y = Math.max(y, this.smoothHeightAt(x[i] + ux * d, z[i] + uz * d));
                let ext = 0;
                while (ext < BRIDGE_RAMP_MAX && this.heightAt(x[i] + ux * ext, z[i] + uz * ext) < y - BRIDGE_GRADE * ext - 0.05) ext += 1;
                return { y, ext, ux, uz };
            };
            const n = x.length;
            const A = endOf(0, 1), B = endOf(n - 1, n - 2);
            const under = b.u && b.u.length ? b.u.map((q) => q.map((v) => v / 10)) : null;
            const br = { id: b.i, kind: b.k, w: b.w, layer: b.l, name: b.n, x, z, s, len, y0: A.y, y1: B.y, extA: A.ext, extB: B.ext, endA: A, endB: B, under };
            // over the span straight from end to end; past each end the approach ramps down at BRIDGE_GRADE
            const lin = (q) => br.y0 + ((br.y1 - br.y0) * q) / br.len;
            // a long one (a viaduct) over ground that rises mid-span: never below the ground under it (+ DECK_CLEAR),
            // eased in over EASE m so it doesn't kink
            let prof = null;
            if (len > 40) {
                const step = 6, ys = [];
                let need = false;
                for (let q = 0; q <= len + 1e-6; q += step) {
                    let k = 1;
                    while (k < s.length - 1 && s[k] < q) k++;
                    const t = Math.max(0, Math.min(1, (q - s[k - 1]) / ((s[k] - s[k - 1]) || 1)));
                    const px = x[k - 1] + (x[k] - x[k - 1]) * t, pz = z[k - 1] + (z[k] - z[k - 1]) * t;
                    const want = this.smoothHeightAt(px, pz) + DECK_CLEAR;
                    const y = lin(q);
                    if (want > y) need = true;
                    ys.push(Math.max(y, want));
                }
                if (need) {
                    // (a running max over EASE each way, then a light smoothing, ends held at the embankments)
                    const E = Math.round(EASE / step), m = ys.map((_, i) => Math.max(...ys.slice(Math.max(0, i - E), i + E + 1)));
                    const sm = m.map((v, i) => (i === 0 || i === m.length - 1 ? ys[i] : (m[i - 1] + 2 * v + m[i + 1]) / 4));
                    sm[0] = br.y0; sm[sm.length - 1] = Math.max(sm[sm.length - 1], br.y1);
                    prof = { step, ys: sm };
                }
            }
            const inner = prof ? (q) => { const f = q / prof.step, i = Math.min(prof.ys.length - 2, Math.floor(f)), u = Math.min(1, f - i); return prof.ys[i] + (prof.ys[i + 1] - prof.ys[i]) * u; } : lin;
            br.deck = (q) => (q < 0 ? br.y0 + BRIDGE_GRADE * q : q > br.len ? br.y1 - BRIDGE_GRADE * (q - br.len) : inner(q));
            const bi = this._bridges.length;
            this._bridges.push(br);
            out.push(br);
            // spatial buckets of its segments (deckAt)
            const C = 32, grid = this._bridgeGrid;
            for (let i = 1; i < x.length; i++) {
                const r = br.w / 2 + 1;
                const x0 = Math.min(x[i - 1], x[i]) - r, x1 = Math.max(x[i - 1], x[i]) + r;
                const z0 = Math.min(z[i - 1], z[i]) - r, z1 = Math.max(z[i - 1], z[i]) + r;
                for (let gx = Math.floor(x0 / C); gx <= Math.floor(x1 / C); gx++) for (let gz = Math.floor(z0 / C); gz <= Math.floor(z1 / C); gz++) {
                    const k = gx * 100003 + gz;
                    let l = grid.get(k);
                    if (!l) grid.set(k, (l = []));
                    l.push(bi, i);
                }
            }
        }
        if (out.length && this.onBridges) this.onBridges(out);
        return out;
    }

    /**
     * Bridges from the tiles (their headers): each made once every tile it touches is here (its ends' heights come
     * from the ground there). Called as tiles arrive.
     */
    _takeTileBridges() {
        const T = this._tiles;
        if (!T || !this._pendingBridges || !this._pendingBridges.size) return;
        // (only when the tiles here have changed since the last look: there can be thousands waiting)
        if (this._bridgesSeen === T.version) return;
        this._bridgesSeen = T.version;
        const ready = [];
        for (const [id, b] of this._pendingBridges) {
            let ok = true;
            for (const k of b.keys) if (!T.levels.has(k)) { ok = false; break; }   // (looks only: doesn't load)
            if (ok) { ready.push(b.data); this._pendingBridges.delete(id); }
        }
        if (ready.length) { void this.bridges; this._addBridges(ready); }
    }

    /** Out in Ohio: the tiles round (x, z) (those that can be had now: the server reads them), and their bridges. */
    _bridgesAround(x, z) {
        const T = this._tiles, S = T.size, tx = Math.floor(x / S), tz = Math.floor(z / S);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) this._tileLevel((tx + a) + '_' + (tz + b));
        this._takeTileBridges();
    }

    /**
     * The bridge deck over (x, z) if there is one: { y, b, s, off } (off: metres from the centre line), else null.
     * `margin` widens the decks (m each side).
     */
    deckAt(x, z, margin = 0.6) {
        if (!this.levels.length) return null;
        // (out in Ohio: the tile here, and with it its bridges, if it can be had now)
        if (this._tiles && this._outside(x, z)) {
            const k = Math.floor(x / this._tiles.size) * 100003 + Math.floor(z / this._tiles.size);
            if (k !== this._bridgesAt) { this._bridgesAt = k; this._bridgesAround(x, z); }
            else this._takeTileBridges();
        }
        const bs = this.bridges;
        const l = this._bridgeGrid.get(Math.floor(x / 32) * 100003 + Math.floor(z / 32));
        if (!l) return null;
        let best = null;
        for (let k = 0; k < l.length; k += 2) {
            const b = bs[l[k]], i = l[k + 1], last = i === b.x.length - 1;
            const ax = b.x[i - 1], az = b.z[i - 1], dx = b.x[i] - ax, dz = b.z[i] - az, L2 = dx * dx + dz * dz, L = Math.sqrt(L2);
            if (L < 1e-6) continue;
            const t = ((x - ax) * dx + (z - az) * dz) / L2;
            // (the first and last segments carry on over the abutments)
            const tMin = i === 1 ? -b.extA / L : -0.001, tMax = last ? 1 + b.extB / L : 1.001;
            if (t < tMin || t > tMax) continue;
            const off = Math.abs((x - ax) * dz - (z - az) * dx) / L;
            if (off > b.w / 2 + margin) continue;
            const s = b.s[i - 1] + t * (b.s[i] - b.s[i - 1]);
            const y = b.deck(s);
            const ext = s < 0 || s > b.len;
            if (!best || y > best.y) best = { y, b, s, off, ext };
        }
        return best;
    }

    /**
     * What something at height `y` stands on at (x, z): a bridge deck it's up on (within DECK_CATCH below it, or above
     * it: coming up the approach), else the ground. With no `y`, the ground.
     */
    surfaceAt(x, z, y) {
        // (on a graded motorway / ramp: its own smooth surface is the ground there, roadDeckAt)
        const g = this._roadGrid && this._roadHit(x, z, 0.3) ? this._hitY : this.drawnAt(x, z);
        const d = this.deckAt(x, z);
        if (!d || d.y <= g) return g;
        if (d.ext) return d.y;                                     // on an approach ramp: that's the road there
        if (y === undefined || y === null) return g;
        return d.y > g + 0.5 && y > d.y - 2.2 ? d.y : g;
    }

    // ---- road surfaces (tools/ohio/gradeRoads.mjs `roadDecks` in the tiles' / terrain.bin's header) --------------
    // Motorways, trunks and ramps outside Bowling Green follow their own smooth profile rather than the 16 m grid the
    // ground is drawn on (which can't hold a ramp a few metres wide climbing beside the motorway: it came out as a
    // sawtooth). Each is a centre line with heights every ~6 m and a half width.

    /** Adds road surfaces ({ i, w: half width dm, p: [x, z] dm, h: game y cm }), once each by id. */
    _addRoadDecks(list) {
        if (!list || !list.length) return;
        const G = this._roadGrid || (this._roadGrid = new Map()), ids = this._roadIds || (this._roadIds = new Set());
        const ex = this.exaggeration || 1;
        for (const d of list) {
            if (d.i !== undefined) { if (ids.has(d.i)) continue; ids.add(d.i); }
            const half = d.w / 10, n = d.p.length / 2, R = half + ROAD_MARGIN;
            for (let i = 0; i + 1 < n; i++) {
                const seg = { ax: d.p[i * 2] / 10, az: d.p[i * 2 + 1] / 10, bx: d.p[i * 2 + 2] / 10, bz: d.p[i * 2 + 3] / 10,
                    ya: d.h[i] / 100 * ex, yb: d.h[i + 1] / 100 * ex, half };
                const c0 = Math.floor((Math.min(seg.ax, seg.bx) - R) / ROAD_CELL), c1 = Math.floor((Math.max(seg.ax, seg.bx) + R) / ROAD_CELL);
                const r0 = Math.floor((Math.min(seg.az, seg.bz) - R) / ROAD_CELL), r1 = Math.floor((Math.max(seg.az, seg.bz) + R) / ROAD_CELL);
                for (let cx = c0; cx <= c1; cx++) for (let cz = r0; cz <= r1; cz++) {
                    const key = (cx + 20000) * 40000 + (cz + 20000);
                    let b = G.get(key);
                    if (!b) G.set(key, (b = []));
                    b.push(seg);
                }
            }
        }
    }

    /**
     * The graded road surface at (x, z), if a motorway / trunk / ramp is there (within its half width + `margin`):
     * { y, d (m from its centre line), half }; the nearest one's where two overlap. null elsewhere.
     */
    roadDeckAt(x, z, margin = 0.3) {
        return this._roadHit(x, z, margin) ? { y: this._hitY, d: this._hitD, half: this._hitHalf } : null;
    }

    /**
     * roadDeckAt without making anything (the answer's in _hitY, _hitD, _hitHalf): every car's wheels ask several times a
     * frame, and the garbage that made (1.5 GB a minute) was collected in 40-80 ms stutters. Whole numbers (| 0) for the
     * grid's key, and no Math.hypot: both make garbage too.
     */
    _roadHit(x, z, margin) {
        const G = this._roadGrid;
        if (!G) return false;
        const b = G.get((((Math.floor(x / ROAD_CELL) | 0) + 20000) * 40000 + (Math.floor(z / ROAD_CELL) | 0) + 20000) | 0);
        if (!b) return false;
        let hit = null, bestE = Infinity, bestT = 0, bestD = 0;
        for (let i = 0; i < b.length; i++) {
            const s = b[i], ex = s.bx - s.ax, ez = s.bz - s.az, l2 = ex * ex + ez * ez || 1;
            const t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / l2));
            const u = x - s.ax - ex * t, v = z - s.az - ez * t, most = s.half + margin, d2 = u * u + v * v;
            if (d2 > most * most) continue;
            const d = Math.sqrt(d2), e = d - s.half;
            if (e >= bestE) continue;
            bestE = e; bestT = t; bestD = d; hit = s;
        }
        if (!hit) return false;
        this._hitY = hit.ya + (hit.yb - hit.ya) * bestT;
        this._hitD = bestD;
        this._hitHalf = hit.half;
        return true;
    }

    /**
     * The ground as it's drawn: the grid (heightAt), eased over ROAD_VERGE m to meet a graded road's edge (its
     * embankment or its cut) and just under the road on it. mapStream.js draws the ground near graded roads from this.
     */
    drawnAt(x, z) {
        const g = this.heightAt(x, z);
        if (!this._roadGrid || !this._roadHit(x, z, ROAD_VERGE)) return g;
        const e = this._hitD - this._hitHalf, y = this._hitY - 0.05;
        if (e <= 0) return y;
        const k = 1 - e / ROAD_VERGE, w = k * k * (3 - 2 * k);
        return g + (y - g) * w;
    }

    /** The grid the ground is drawn on: { fine: {x0, z0, x1, z1, s}, coarse: {s} } (null on the flat world). */
    plInfo() {
        if (!this.levels.length) return null;
        const P = this._pl || this._buildPL();
        const B = this.coarseBox;
        return {
            fine: P.fine ? { x0: P.fine.x0, z0: P.fine.z0, x1: P.fine.x1, z1: P.fine.z1, s: P.fine.s } : null, coarse: { s: P.coarse.s },
            // outside this box the ground is on the outer grid, step s (null: the coarse one everywhere)
            outer: B ? { x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1, s: this.plSteps ? this.plSteps[0] : PL_FINE } : null
        };
    }

    _buildPL() {
        const Ls = this.levels, L0 = Ls[0];
        const grid = (x0, z0, x1, z1, s, at) => {
            const nx = Math.round((x1 - x0) / s) + 1, nz = Math.round((z1 - z0) / s) + 1;
            const v = new Float32Array(nx * nz);
            for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) v[j * nx + i] = at(x0 + i * s, z0 + j * s, i, j, nx, nz);
            return { x0, z0, x1: x0 + (nx - 1) * s, z1: z0 + (nz - 1) * s, s, nx, nz, v };
        };
        const [F, C] = this.plSteps || [PL_FINE, PL_COARSE];
        const coarse = grid(Math.floor(L0.x0 / C) * C, Math.floor(L0.z0 / C) * C,
            Math.ceil((L0.x0 + L0.nx * L0.cell) / C) * C, Math.ceil((L0.z0 + L0.nz * L0.cell) / C) * C, C, (x, z) => this.smoothHeightAt(x, z));
        let fine = null;
        if (Ls.length > 1) {
            const L = Ls[Ls.length - 1];
            // (inside the fine level, on coarse grid lines, so its edge lies along coarse cell edges; there its corners
            // take the coarse surface's heights and the two meet without a crack)
            const fx0 = Math.ceil(L.x0 / C) * C, fz0 = Math.ceil(L.z0 / C) * C;
            const fx1 = Math.floor((L.x0 + L.nx * L.cell) / C) * C, fz1 = Math.floor((L.z0 + L.nz * L.cell) / C) * C;
            if (fx1 > fx0 && fz1 > fz0) {
                fine = grid(fx0, fz0, fx1, fz1, F, (x, z, i, j, nx, nz) =>
                    (i === 0 || j === 0 || i === nx - 1 || j === nz - 1 ? plEval(coarse, x, z) : this.smoothHeightAt(x, z)));
            }
        }
        this._pl = { coarse, fine };
        return this._pl;
    }

    /** The smooth (bilinear) ground at (x, z), between the DEM's samples: what the drawn grid is sampled from. */
    smoothHeightAt(x, z) {
        const Ls = this.levels;
        if (!Ls.length) return 0;
        if (this._tiles && this._inside(Ls[0], x, z) < 0) {
            const L = this._tileLevel(Math.floor(x / this._tiles.size) + '_' + Math.floor(z / this._tiles.size));
            if (L) return this._sample(L, x, z);
        }
        let h = this._sample(Ls[0], x, z);
        for (let k = 1; k < Ls.length; k++) {
            const d = this._inside(Ls[k], x, z);
            if (d <= 0) continue;
            const f = this._sample(Ls[k], x, z);
            const w = Math.min(1, d / EDGE_BLEND);
            h = h + (f - h) * w;
        }
        return h;
    }

    /** Unit normal of the ground at (x, z) (written into `out` if given; from the smooth ground, so lighting has no facets). */
    normalAt(x, z, out = { x: 0, y: 1, z: 0 }, step = 3) {
        const dx = (this.smoothHeightAt(x + step, z) - this.smoothHeightAt(x - step, z)) / (2 * step);
        const dz = (this.smoothHeightAt(x, z + step) - this.smoothHeightAt(x, z - step)) / (2 * step);
        const l = Math.hypot(dx, 1, dz);
        out.x = -dx / l; out.y = 1 / l; out.z = -dz / l;
        return out;
    }

    /** The grade (rise over run) at (x, z). */
    slopeAt(x, z, step = 2) {
        const dx = (this.smoothHeightAt(x + step, z) - this.smoothHeightAt(x - step, z)) / (2 * step);
        const dz = (this.smoothHeightAt(x, z + step) - this.smoothHeightAt(x, z - step)) / (2 * step);
        return Math.hypot(dx, dz);
    }

    /** Lowest and highest ground over a box (sampled every `step` m). */
    rangeOver(x0, z0, x1, z1, step = 4) {
        let lo = Infinity, hi = -Infinity;
        for (let x = x0; x <= x1; x += step) for (let z = z0; z <= z1; z += step) { const h = this.heightAt(x, z); if (h < lo) lo = h; if (h > hi) hi = h; }
        return { lo, hi };
    }
}

/** A grid's piecewise-linear height at (x, z) (cells split along the diagonal from (x0, z0) to (x0 + s, z0 + s)). */
export function plEval(g, x, z) {
    const fx = (x - g.x0) / g.s, fz = (z - g.z0) / g.s;
    const i = Math.max(0, Math.min(g.nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(g.nz - 2, Math.floor(fz)));
    const u = Math.max(0, Math.min(1, fx - i)), w = Math.max(0, Math.min(1, fz - j));
    const r = j * g.nx + i, v = g.v;
    const h00 = v[r], h10 = v[r + 1], h01 = v[r + g.nx], h11 = v[r + g.nx + 1];
    return u >= w ? h00 + u * (h10 - h00) + w * (h11 - h10) : h00 + w * (h01 - h00) + u * (h11 - h01);
}

/** Fetches and decodes data/terrain.bin; a flat terrain if it can't be had. */
export async function loadTerrain(url = './js/game/data/terrain.bin', opts = {}) {
    try {
        const r = await fetch(url);
        if (!r.ok) throw new Error(r.status);
        return Terrain.decode(await r.arrayBuffer(), opts);
    } catch (e) {
        return Terrain.flat();
    }
}
