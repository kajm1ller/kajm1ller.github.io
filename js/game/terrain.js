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
// A bridge's approach: the deck's ends sit on the embankment tops (full-detail lidar); the drawn grid smooths those
// away, so past each end the road ramps down at this grade (retaining walls each side) until it meets the drawn ground
const BRIDGE_GRADE = 0.05, BRIDGE_RAMP_MAX = 90;

/**
 * Packs levels ({ x0, z0, cell, nx, nz, heights: Float32Array of metres }) into the terrain.bin format:
 * u32 magic, u32 header length, header JSON (padded to 4 bytes), then each level's Uint16 cm above TERRAIN_BASE.
 */
export function encodeTerrain(levels, meta = {}) {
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
            const v = Math.round((l.heights[i] - TERRAIN_BASE) * 100);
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
        t.bridgeData = head.bridges || [];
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
        const F = P.fine;
        return plEval(F && x >= F.x0 && x <= F.x1 && z >= F.z0 && z <= F.z1 ? F : P.coarse, x, z);
    }

    /**
     * The bridges (tools/buildBridges.mjs), with their deck heights: each deck runs straight from the ground at one end
     * (the top of its embankment) to the ground at the other, never closer than BRIDGE_CLEAR to the ground under it.
     * [{ kind, w, layer, name, x: [], z: [], s: [] (distance along), y0, y1, len }]
     */
    get bridges() {
        if (this._bridges) return this._bridges;
        const out = [];
        for (const b of this.bridgeData || []) {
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
            out.push({ kind: b.k, w: b.w, layer: b.l, name: b.n, x, z, s, len, y0: A.y, y1: B.y, extA: A.ext, extB: B.ext, endA: A, endB: B });
        }
        // spatial buckets of segments
        const C = 32, grid = new Map();
        out.forEach((b, bi) => {
            for (let i = 1; i < b.x.length; i++) {
                const r = b.w / 2 + 1;
                const x0 = Math.min(b.x[i - 1], b.x[i]) - r, x1 = Math.max(b.x[i - 1], b.x[i]) + r;
                const z0 = Math.min(b.z[i - 1], b.z[i]) - r, z1 = Math.max(b.z[i - 1], b.z[i]) + r;
                for (let gx = Math.floor(x0 / C); gx <= Math.floor(x1 / C); gx++) for (let gz = Math.floor(z0 / C); gz <= Math.floor(z1 / C); gz++) {
                    const k = gx * 100003 + gz;
                    let l = grid.get(k);
                    if (!l) grid.set(k, (l = []));
                    l.push(bi, i);
                }
            }
        });
        this._bridgeGrid = grid;
        this._bridges = out;
        // (deck heights need the list, so they're worked out once it's set)
        for (const b of out) {
            // over the span straight from end to end; past each end the approach ramps down at BRIDGE_GRADE
            b.deck = (s) => (s < 0 ? b.y0 + BRIDGE_GRADE * s : s > b.len ? b.y1 - BRIDGE_GRADE * (s - b.len) : b.y0 + ((b.y1 - b.y0) * s) / b.len);
        }
        return out;
    }

    /**
     * The bridge deck over (x, z) if there is one: { y, b, s, off } (off: metres from the centre line), else null.
     * `margin` widens the decks (m each side).
     */
    deckAt(x, z, margin = 0.6) {
        if (!this.bridgeData || !this.bridgeData.length || !this.levels.length) return null;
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
        const g = this.heightAt(x, z);
        const d = this.deckAt(x, z);
        if (!d || d.y <= g) return g;
        if (d.ext) return d.y;                                     // on an approach ramp: that's the road there
        if (y === undefined || y === null) return g;
        return d.y > g + 0.5 && y > d.y - 2.2 ? d.y : g;
    }

    /** The grid the ground is drawn on: { fine: {x0, z0, x1, z1, s}, coarse: {s} } (null on the flat world). */
    plInfo() {
        if (!this.levels.length) return null;
        const P = this._pl || this._buildPL();
        return { fine: P.fine ? { x0: P.fine.x0, z0: P.fine.z0, x1: P.fine.x1, z1: P.fine.z1, s: P.fine.s } : null, coarse: { s: P.coarse.s } };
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
