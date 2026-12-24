/**
 * js/game/ohioChunks.js
 *
 * Streams baked Ohio data laid out as mapohio/<set>/<bx>_<bz>.json (32 km blocks of 800 m chunks:
 * { chunks: { "<cx>_<cz>": data } }, + index.json { block, chunk, blocks }) round the player: each chunk within `load`
 * whose `ready(cx, cz)` says so is made (`make(data, origin, key)` -> { root, dispose(), update?(camPos, viewDistance) },
 * its vertices round `origin`, the chunk's centre: precise far out), one a frame, nearest first; dropped past `drop`.
 * `make` can be a generator that yields now and then: it's then worked on for STEP_MS a frame until it's done.
 * Used by sidewalks.js OhioSidewalks and roadMarkings.js OhioRoadMarkings.
 */
import * as THREE from 'three';

const STEP_MS = 2;

export class OhioChunks {
    constructor({ baseUrl, load, drop, name = 'ohioChunks' }) {
        Object.assign(this, { baseUrl, load, drop });
        this.root = new THREE.Group();
        this.root.name = name;
        this.root.matrixAutoUpdate = false;
        this.have = new Set();
        this.block = 32000;
        this.chunk = 800;
        this.built = new Map();      // "cx,cz" -> made object (null: nothing there)
        this._blocks = new Map();    // block key -> { data } (data null while loading)
        this.stats = { chunks: 0, built: 0 };
    }

    async init() {
        try {
            const r = await fetch(this.baseUrl + 'index.json', { cache: 'no-cache' });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const idx = await r.json();
            this.block = idx.block || this.block;
            this.chunk = idx.chunk || this.chunk;
            for (const k of Object.keys(idx.blocks)) this.have.add(k);
        } catch (e) {
            console.info(`[${this.root.name}] none:`, e.message);
        }
        return this;
    }

    /** Override: can chunk (cx, cz) be made now (its ground / map here)? */
    ready() { return true; }
    /** Override: build a chunk's data round `origin`. */
    make() { return null; }
    /** Override: a chunk was dropped. */
    dropped() {}

    _blockData(key) {
        let b = this._blocks.get(key);
        if (!b) {
            b = { data: null };
            this._blocks.set(key, b);
            if (!this.have.has(key)) b.data = { chunks: {} };
            else fetch(this.baseUrl + key + '.json').then((r) => (r.ok ? r.json() : null)).then((d) => { b.data = d || { chunks: {} }; }).catch(() => { b.data = { chunks: {} }; });
            if (this._blocks.size > 6) this._blocks.delete(this._blocks.keys().next().value);
        }
        return b.data;
    }

    _add(k, o) {
        if (o) { this.root.add(o.root); this.stats.built++; }
        this.built.set(k, o || null);
    }

    /** Works on the chunk being made. True while there's one. */
    _step() {
        const j = this._making;
        if (!j) return false;
        const t0 = performance.now();
        do {
            const r = j.it.next();
            if (r.done) { this._making = null; this._add(j.k, r.value); break; }
        } while (performance.now() - t0 < STEP_MS);
        return true;
    }

    update(x, z, camPos, viewDistance) {
        if (!this.have.size) return;
        const C = this.chunk, B = this.block, L = this.load;
        for (const [k, o] of this.built) {
            const [cx, cz] = k.split(',').map(Number);
            if (Math.hypot((cx + 0.5) * C - x, (cz + 0.5) * C - z) <= this.drop) continue;
            if (o) { o.dispose(); this.dropped(k, o); }
            this.built.delete(k);
        }
        const want = [];
        for (let cx = Math.floor((x - L) / C); cx <= Math.floor((x + L) / C); cx++) {
            for (let cz = Math.floor((z - L) / C); cz <= Math.floor((z + L) / C); cz++) {
                if (this.built.has(cx + ',' + cz)) continue;
                const d = Math.hypot(Math.max(0, Math.abs((cx + 0.5) * C - x) - C / 2), Math.max(0, Math.abs((cz + 0.5) * C - z) - C / 2));
                if (d < L) want.push([d, cx, cz]);
            }
        }
        want.sort((a, b) => a[0] - b[0]);
        if (!this._step()) for (const [, cx, cz] of want) {
            const bd = this._blockData(Math.floor((cx * C) / B) + '_' + Math.floor((cz * C) / B));
            if (!bd) continue;
            const data = bd.chunks[cx + '_' + cz], k = cx + ',' + cz;
            if (!data) { this.built.set(k, null); continue; }   // (nothing there: costs nothing, look on)
            if (!this.ready(cx, cz)) continue;
            const o = this.make(data, { x: (cx + 0.5) * C, z: (cz + 0.5) * C }, k);
            if (o && typeof o.next === 'function') this._making = { k, it: o };
            else this._add(k, o);
            break;
        }
        this.stats.chunks = this.built.size;
        for (const o of this.built.values()) if (o && o.update) o.update(camPos, viewDistance);
    }
}
