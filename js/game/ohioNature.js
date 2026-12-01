/**
 * js/game/ohioNature.js
 *
 * Trees out in Ohio (Bowling Green has its own, from vegetation.bin), grown round the player from
 * mapohio/cover/<bx>_<bz>.bin (tools/ohio/buildOhioCover.mjs: per 10 m cell the ground class, how wooded it is, no-tree
 * cells on roads / buildings / water, conifers). Each cell's trees come from a hash of where it is, so the same woods
 * grow back the same; woods ~2 a cell (tall, an Ohio hardwood mix, pines / spruce / cedar in evergreen stands), open
 * space and parks fewer, yards a few (street-tree species), none where the cell's blocked. They go to a TreeSystem of
 * their own (vegetation.js, relative to an origin near the player: precise far out), refilled every REFRESH m.
 *
 *   const nature = new OhioNature({ trees, terrain, ground }); await nature.init(); nature.update(x, z);
 */
const RADIUS = 750, REFRESH = 320, RETRY_MS = 5000;
// SPECIES indices (vegetation.js)
const WOODS = [2, 24, 22, 21, 5, 12, 11, 2, 24, 1, 27, 23];
const WET = [13, 15, 14, 1, 0, 6];
const CONIFER = [18, 17, 20, 18];
const YARD = [0, 1, 3, 4, 7, 8, 9, 10, 16, 1, 2, 24, 19];

const hash = (a, b, c = 0) => { let h = Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(c | 0, 83492791); h = Math.imul(h ^ (h >>> 13), 0x5bd1e995); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };

/**
 * The trees of one cover block (Uint8Array N x N, res m, block corner X0, Z0) within r of (x, z):
 * [{ x, z, h, r, sp, seed }] (y from the caller). ready(x, z): the ground's here.
 */
export function growTrees(grid, N, res, X0, Z0, x, z, r, ready = () => true, out = []) {
    const i0 = Math.max(0, Math.floor((x - r - X0) / res)), i1 = Math.min(N - 1, Math.floor((x + r - X0) / res));
    const j0 = Math.max(0, Math.floor((z - r - Z0) / res)), j1 = Math.min(N - 1, Math.floor((z + r - Z0) / res));
    let skipped = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const c = grid[j * N + i];
        const lvl = (c >> 4) & 3;
        if (!lvl || c & 64) continue;
        const cx = X0 + i * res, cz = Z0 + j * res;
        if ((cx + res / 2 - x) ** 2 + (cz + res / 2 - z) ** 2 > r * r) continue;
        const gi = Math.floor(cx / res), gj = Math.floor(cz / res);
        const want = lvl === 3 ? 2 + (hash(gi, gj, 1) < 0.3 ? 1 : 0) : lvl === 2 ? (hash(gi, gj, 1) < 0.55 ? 1 : 0) : (hash(gi, gj, 1) < 0.22 ? 1 : 0);
        if (!want) continue;
        if (!ready(cx + res / 2, cz + res / 2)) { skipped++; continue; }
        const g = c & 15, con = c & 128;
        for (let k = 0; k < want; k++) {
            const u = hash(gi, gj, 10 + k), v = hash(gi, gj, 20 + k), s = hash(gi, gj, 30 + k);
            const list = con ? CONIFER : g === 8 ? WET : lvl === 3 ? WOODS : YARD;
            const sp = list[Math.floor(hash(gi, gj, 40 + k) * list.length)];
            const h = lvl === 3 ? 13 + s * 12 : lvl === 2 ? 8 + s * 9 : 6 + s * 8;
            out.push({ x: cx + 1 + u * (res - 2), z: cz + 1 + v * (res - 2), h, r: h * (con ? 0.2 : 0.3) * (0.85 + 0.3 * hash(gi, gj, 50 + k)), sp, seed: Math.floor(hash(gi, gj, 60 + k) * 1e6) });
        }
    }
    return { trees: out, skipped };
}

async function inflate(buf) {
    const ds = new DecompressionStream('deflate');
    return new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(ds)).arrayBuffer());
}

export class OhioNature {
    /** addCollider(tree) -> entry, removeCollider(entry): trunks (over 4 m) block, swapped with each fill. */
    constructor({ trees, terrain, ground, addCollider = null, removeCollider = null, baseUrl = '/mapohio/cover/' }) {
        Object.assign(this, { trees, terrain, ground, addCollider, removeCollider, baseUrl });
        this._colliders = [];
        this.have = new Set();
        this.radius = RADIUS;   // (game.html widens it while flying)
        this.res = 10; this.block = 32000;
        this._cache = new Map();
        this._at = null; this._busy = false; this._retryAt = 0; this._skipped = 0;
        this.stats = { trees: 0, fills: 0, ms: 0 };
    }

    async init() {
        try {
            const r = await fetch(this.baseUrl + 'index.json', { cache: 'no-cache' });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const idx = await r.json();
            this.res = idx.res; this.block = idx.block;
            for (const k of idx.blocks) this.have.add(k);
        } catch (e) {
            console.info('[OhioNature] none:', e.message);
        }
        return this;
    }

    _get(key) {
        if (!this.have.has(key)) return Promise.resolve(null);
        let p = this._cache.get(key);
        if (!p) {
            p = fetch(this.baseUrl + key + '.bin').then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? inflate(b) : null)).catch(() => null);
            this._cache.set(key, p);
            if (this._cache.size > 4) this._cache.delete(this._cache.keys().next().value);
        }
        return p;
    }

    /** The cover class at (x, z) (bits as buildOhioCover.mjs), or -1 if its block isn't loaded. */
    coverAt(x, z) {
        const B = this.block, key = Math.floor(x / B) + '_' + Math.floor(z / B), g = this._grids && this._grids.get(key);
        if (!g) return -1;
        const N = B / this.res;
        return g[Math.floor((z - Math.floor(z / B) * B) / this.res) * N + Math.floor((x - Math.floor(x / B) * B) / this.res)];
    }

    update(x, z) {
        if (this._busy || !this.have.size) return;
        const moved = !this._at || Math.hypot(x - this._at.x, z - this._at.z) > REFRESH || this._radius !== this.radius;
        // (and again when more parking lots have come in to keep clear: game.html ohioLots)
        const lots = this.blockers ? this.blockers.length : 0;
        if (moved || lots !== (this._lotsSeen || 0) || (this._skipped && performance.now() > this._retryAt)) { this._lotsSeen = lots; this._fill(x, z); }
    }

    async _fill(x, z) {
        this._busy = true;
        try {
            const RADIUS = this._radius = this.radius, B = this.block, N = B / this.res, keys = [];
            for (let bx = Math.floor((x - RADIUS) / B); bx <= Math.floor((x + RADIUS) / B); bx++) for (let bz = Math.floor((z - RADIUS) / B); bz <= Math.floor((z + RADIUS) / B); bz++) keys.push(bx + '_' + bz);
            const grids = await Promise.all(keys.map((k) => this._get(k)));
            this._grids = new Map(keys.map((k, i) => [k, grids[i]]).filter(([, g]) => g));
            const t0 = performance.now();
            const T = this.terrain, ready = T && T.groundReadyAt ? (px, pz) => T.groundReadyAt(px, pz) : undefined;
            const out = [];
            let skipped = 0;
            keys.forEach((k, i) => {
                if (!grids[i]) return;
                const [bx, bz] = k.split('_').map(Number);
                skipped += growTrees(grids[i], N, this.res, bx * B, bz * B, x, z, RADIUS, ready, out).skipped;
            });
            // (none in a parking lot: streamBuildings.js onLots, game.html)
            if (this.blockers && this.blockers.length) {
                const kept = out.filter((t) => !this.blockers.some(([x0, z0, x1, z1]) => t.x > x0 - 2 && t.x < x1 + 2 && t.z > z0 - 2 && t.z < z1 + 2));
                out.length = 0;
                out.push(...kept);
            }
            for (const t of out) t.y = this.ground(t.x, t.z);
            if (this.removeCollider) for (const e of this._colliders) this.removeCollider(e);
            this._colliders.length = 0;
            if (this.addCollider) for (const t of out) if (t.h >= 4) { const e = this.addCollider(t); if (e) this._colliders.push(e); }
            this.trees.setTrees(out, { x: Math.round(x / 256) * 256, z: Math.round(z / 256) * 256 });
            this._at = { x, z };
            this._skipped = skipped;
            this._retryAt = performance.now() + RETRY_MS;
            Object.assign(this.stats, { trees: out.length, fills: this.stats.fills + 1, ms: Math.round(performance.now() - t0), skipped });
        } catch (e) {
            console.warn('[OhioNature]', e);
        } finally {
            this._busy = false;
        }
    }
}
