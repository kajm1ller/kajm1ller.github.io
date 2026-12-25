/**
 * js/game/streamBuildings.js
 *
 * Detailed buildings for the streamed map (Toledo and the rest of Ohio), drawn exactly as Bowling Green's are
 * (realBuildings.js: real heights and floors, roofs, windows lit at night, storefronts, porches, garages, signs), from
 * mapohio/bld/<cx>_<cz>.json (tools/ohio/buildOhioBuildingAttrs.py), one 800 m map cell at a time as mapStream.js loads
 * it. Per cell:
 *   - its buildings and its neighbours' (party walls and carving across the cell's edges) through a RealBuildings
 *   - carved out of the cell's map tiles (OSM2World's plain boxes; their colliders stay)
 *   - built a few milliseconds at a time (a dense downtown cell is thousands of buildings), in the town's own materials
 *   - each at the highest ground under it with its base brought down to the ground under each corner (as the map's
 *     rigid objects: mapPartParse.js), so none is buried on a slope and none floats
 *   - vertices round the cell's centre and texture coordinates near zero (precise 300 km out: renderAnchor.js)
 *   - its signs in an atlas of its own, sized to them and freed with the cell (the town's 4096 px one would fill up)
 *
 *   const sb = new StreamBuildings({ town: realBuildings, ground: (x, z) => terrain.heightAt(x, z) }); await sb.init();
 *   const meshes = await sb.build(cx, cz, cellTileMeshes, () => cell.dropped);   // added and dropped with the cell
 */
import * as THREE from 'three';
import { RealBuildings, Acc, buildBuilding, toGeometry, SignAtlas, useSignAtlas, prepare, markPartyWalls } from './realBuildings.js';
import { shiftUvs } from './mapLoader.js';
import { regionLook } from './townLooks.js';

const SLICE_MS = 6;
const ATLAS_TALL = 16384;   // laid-out px: the sheet a cell's signs go on before it's cropped

export class StreamBuildings {
    constructor({ town, ground, baseUrl = '/mapohio/bld/', cellSize = 800, townsUrl = '/js/game/data/towns/index.json', bizUrl = '/mapohio/towns/', towns = null } = {}) {
        this.town = town;
        this.ground = ground;
        this.baseUrl = baseUrl;
        this.cellSize = cellSize;
        this.have = new Set();
        this.townsUrl = townsUrl;
        this.bizUrl = bizUrl;
        this.towns = towns;       // towns.js: what region a building's in (its front, where the map says nothing: townLooks.js)
        this._towns = [];         // modelled towns (tools/ohio/towns/): { box, looks: Promise<id -> look> }
        this.live = new Map();    // cell key -> its buildings while it's loaded (doors to go in by: interiors.js)
        this._grid = new Map();   // the same, by 40 m square (as RealBuildings': raycast, doors)
        this._G = 40;
        this._biz = new Map();    // 32 km block -> Promise<{ id: [tag, value, name] }> (tools/ohio/townBusinesses.mjs)
        this._bizHave = null;
        this._data = new Map();   // key -> Promise<records | null> (a few dozen kept)
        this.stats = { cells: 0, buildings: 0, triangles: 0 };
        this.timing = {};   // worst synchronous ms per step
    }

    async init() {
        try {
            const r = await fetch(this.baseUrl + 'index.json', { cache: 'no-cache' });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const idx = await r.json();
            this.cellSize = idx.cellSize || this.cellSize;
            for (const keys of Object.values(idx.blocks)) for (const k of keys) this.have.add(k);
        } catch (e) {
            console.info('[StreamBuildings] none:', e.message);
        }
        try {
            const r = await fetch(this.bizUrl + 'index.json', { cache: 'no-cache' });
            if (r.ok) this._bizHave = new Set((await r.json()).biz || []);
        } catch (e) { /* (none) */ }
        try {
            const r = await fetch(this.townsUrl, { cache: 'no-cache' });
            if (r.ok) for (const t of (await r.json()).towns || []) if (t.looks) this._towns.push({ box: t.box, url: this.townsUrl.replace(/[^/]*$/, '') + t.looks, looks: null });
        } catch (e) { /* (no towns) */ }
        return this;
    }

    _records(key) {
        if (!this.have.has(key)) return Promise.resolve(null);
        let p = this._data.get(key);
        if (!p) {
            p = Promise.all([fetch(this.baseUrl + key + '.json').then((r) => (r.ok ? r.json() : null)).catch(() => null), this._businesses(key)]).then(([data, biz]) => {
                // (a shop, bar or diner a town was short of: its use and name, so it gets the front, the sign and the inside)
                if (data && biz) for (const id in data) if (biz[id]) { data[id][biz[id][0]] = biz[id][1]; data[id].nm = biz[id][2]; }
                return data;
            });
            this._data.set(key, p);
            if (this._data.size > 64) this._data.delete(this._data.keys().next().value);
        } else { this._data.delete(key); this._data.set(key, p); }   // (most recently used last)
        return p;
    }

    _businesses(key) {
        const [cx, cz] = key.split('_').map(Number), S = this.cellSize / 32000, k = Math.floor(cx * S) + '_' + Math.floor(cz * S);
        if (!this._bizHave || !this._bizHave.has(k)) return null;
        let p = this._biz.get(k);
        if (!p) this._biz.set(k, (p = fetch(this.bizUrl + 'biz_' + k + '.json').then((r) => (r.ok ? r.json() : null)).catch(() => null)));
        return p;
    }

    /** The cell's in the scene: its buildings can be gone into, and stop bullets. */
    _file(key, list) {
        this.unfile(key);
        this.live.set(key, list);
        for (const b of list) this._squares(b, (k) => { const l = this._grid.get(k); if (l) l.push(b); else this._grid.set(k, [b]); });
    }

    /** The cell's gone (mapStream.js). */
    unfile(key) {
        const list = this.live.get(key);
        if (!list) return;
        this.live.delete(key);
        const gone = new Set(list);
        for (const b of list) this._squares(b, (k) => {
            const l = this._grid.get(k);
            if (!l) return;
            const keep = l.filter((o) => !gone.has(o));
            if (keep.length) this._grid.set(k, keep); else this._grid.delete(k);
        });
    }

    _squares(b, fn) {
        const G = this._G;
        for (let gz = Math.floor(b.minZ / G); gz <= Math.floor(b.maxZ / G); gz++) for (let gx = Math.floor(b.minX / G); gx <= Math.floor(b.maxX / G); gx++) fn(gx * 100003 + gz);
    }

    _regionLook(id, r) {
        if (!this.towns) return null;
        const p = r.p, n = p.length;
        let a = 0;
        for (let i = 0; i < n; i += 2) a += p[i] * p[(i + 3) % n] - p[(i + 2) % n] * p[i + 1];
        const d = this.towns.regionAt(p[0], p[1]);
        return d ? regionLook(id, r, Math.abs(a) / 2, d.region) : null;
    }

    /** Calls fn(building, metres to its box) for each loaded within r of (x, z). */
    near(x, z, r, fn) {
        const G = this._G, seen = new Set();
        for (let gz = Math.floor((z - r) / G); gz <= Math.floor((z + r) / G); gz++) for (let gx = Math.floor((x - r) / G); gx <= Math.floor((x + r) / G); gx++) {
            const l = this._grid.get(gx * 100003 + gz);
            if (l) for (const b of l) {
                if (seen.has(b)) continue;
                seen.add(b);
                const d = Math.hypot(Math.max(b.minX - x, 0, x - b.maxX), Math.max(b.minZ - z, 0, z - b.maxZ));
                if (d <= r) fn(b, d);
            }
        }
    }

    /** Every building loaded round you. */
    get buildings() { return [...this.live.values()].flat(); }

    /** (realBuildings.js: the nearest wall or roof a shot hits) */
    raycast(o, d, far, skip = null) { return RealBuildings.prototype.raycast.call(this, o, d, far, skip); }
    _inside(b, x, z, m) { return RealBuildings.prototype._inside.call(this, b, x, z, m); }

    /**
     * The cell's buildings, built: meshes (each placed at the cell's centre) to add with the cell's map, its tiles
     * (tileMeshes) carved. null when it has none. dropped(): the cell was let go meanwhile (stop). collide(x0, y0, z0,
     * x1, y1, z1): a box to collide with, for each building OSM2World has no box for (Overture's alone: record `ov`).
     */
    /** The hand-made looks (id -> buildingLooks fields) of the modelled towns over cell (cx, cz): {} if none. */
    async _looks(cx, cz) {
        const S = this.cellSize, out = {};
        for (const t of this._towns) {
            const [x0, z0, x1, z1] = t.box;
            if ((cx + 2) * S < x0 || (cx - 1) * S > x1 || (cz + 2) * S < z0 || (cz - 1) * S > z1) continue;
            if (!t.looks) t.looks = fetch(t.url).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
            Object.assign(out, await t.looks);
        }
        return out;
    }

    async build(cx, cz, tileMeshes, dropped = () => false, collide = null) {
        const town = this.town;
        if (!town || !town.mats) return null;
        const key = cx + '_' + cz;
        const own = await this._records(key);
        if (!own || dropped()) return null;
        const around = [];
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a || b) around.push(this._records((cx + a) + '_' + (cz + b)));
        const all = {};
        for (const d of await Promise.all(around)) if (d) Object.assign(all, d);
        Object.assign(all, own);
        const looks = await this._looks(cx, cz);
        if (this.towns) await this.towns.around((cx + 0.5) * this.cellSize, (cz + 0.5) * this.cellSize, this.cellSize * 1.5);
        if (dropped()) return null;
        let t = performance.now();
        const slice = async () => { if (performance.now() - t > SLICE_MS) { await new Promise((r) => setTimeout(r, 0)); t = performance.now(); } };
        // its buildings (with the neighbours': party walls, and their footprints carve this cell's tiles too)
        const tm = (n, t0) => { const d = performance.now() - t0; if (!(this.timing[n] >= d)) this.timing[n] = Math.round(d); };
        let q = performance.now();
        const rb = new RealBuildings();
        // (RealBuildings.load, a few hundred at a time: a dense cell and its neighbours are thousands)
        const ids = Object.keys(all), prepped = [];
        for (let i = 0; i < ids.length; i++) {
            const b = prepare(ids[i], all[ids[i]], looks[ids[i]] || this._regionLook(ids[i], all[ids[i]]));
            if (b) prepped.push(b);
            if (performance.now() - q > SLICE_MS) { tm('load', q); await slice(); if (dropped()) return null; q = performance.now(); }
        }
        rb.load({});
        rb.buildings = prepped;
        q = performance.now();
        markPartyWalls(prepped);
        tm('partyWalls', q);
        await slice();
        rb._G = 40; rb._grid = new Map();
        for (const b of prepped) {
            for (let gz = Math.floor(b.minZ / 40); gz <= Math.floor(b.maxZ / 40); gz++) for (let gx = Math.floor(b.minX / 40); gx <= Math.floor(b.maxX / 40); gx++) {
                const k = gx * 100003 + gz;
                let l = rb._grid.get(k);
                if (!l) rb._grid.set(k, (l = []));
                l.push(b);
            }
        }
        rb.ground = this.ground;
        tm('load', q);
        t = performance.now();
        q = performance.now();
        for (const _ of rb.carveSteps(tileMeshes)) { tm('carveTile', q); await slice(); if (dropped()) return null; q = performance.now(); }
        const mine = rb.buildings.filter((b) => Object.prototype.hasOwnProperty.call(own, b.id));
        if (!mine.length) return null;
        // its signs: an atlas of its own, sized for them (a band is 512 x 96, a cabinet 192 tall, a logo 320 / 512)
        const signy = mine.filter((b) => b.a.nm || b.a.shop || b.a.amenity || b.a.office || b.a.tourism).length;
        // (laid out on a tall sheet, drawn at half size; cropped to what's used once the cell is built, so every sign fits
        // and the cell keeps only the texture it needs)
        // (its canvas only made if a sign is drawn: signy is a guess; it starts small and doubles as signs come)
        const atlas = new SignAtlas(2048, 512, 0.5, { uvH: ATLAS_TALL, maxH: ATLAS_TALL });
        const acc = new Acc();
        {
            for (const b of mine) {
                const mark = new Map();
                for (const [k, o] of acc.m) mark.set(k, o.pos.length);
                const q1 = performance.now();
                // (the cell's sign sheet only round the building itself: cells build interleaved, and one that yielded with
                // its sheet set had the next cell's signs drawn on it, wrong words on both)
                const prev = useSignAtlas(atlas);
                try { buildBuilding(acc, b); } catch (e) { /* one bad footprint mustn't take the cell with it */ } finally { useSignAtlas(prev); }
                this._stand(acc, mark, b);
                if (collide && b.a.ov) this._collide(acc, mark, collide);
                const d1 = performance.now() - q1;
                if (!(this.timing.oneBuilding >= d1)) { this.timing.oneBuilding = Math.round(d1); this.timing.slowest = { id: b.id, pts: b.ring.length, nm: b.a.nm || null, shop: b.a.shop || b.a.amenity || null }; }
                await slice();
                if (dropped()) return null;
            }
        }
        // their parking lots ([x0, z0, x1, z1] each, buildLot's b.lot): the grass and the trees keep off them
        const lots = mine.filter((b) => b.lot).map((b) => b.lot);
        if (lots.length && this.onLots) this.onLots(lots);
        // the sign sheet cropped to what's used (its texture coordinates moved to match)
        let signTex = null;
        if (atlas && atlas.canvas && atlas.nextY > 0) {
            const used = 1 << Math.ceil(Math.log2(Math.max(64, atlas.nextY)));
            const cv = document.createElement('canvas');
            cv.width = atlas.canvas.width; cv.height = Math.ceil(used * atlas.scale);
            cv.getContext('2d').drawImage(atlas.canvas, 0, 0);
            atlas.canvas.width = atlas.canvas.height = 0;   // (frees the tall sheet)
            if (atlas.tex) atlas.tex.dispose();
            signTex = new THREE.CanvasTexture(cv);
            signTex.colorSpace = THREE.SRGBColorSpace;
            signTex.anisotropy = 4;
            const o = acc.m.get('sign');
            if (o) for (let i = 1; i < o.uv.length; i += 2) o.uv[i] = 1 - (1 - o.uv[i]) * (ATLAS_TALL / used);
        }
        // meshes round the cell's centre
        const ax = (cx + 0.5) * this.cellSize, az = (cz + 0.5) * this.cellSize;
        const out = [];
        let signMat = null;
        let qg = performance.now();
        for (const [k, o] of acc.m) {
            if (!o.idx.length) continue;
            for (let i = 0; i < o.pos.length; i += 3) { o.pos[i] -= ax; o.pos[i + 2] -= az; }
            if (o.uv && o.uv.length && k !== 'sign') shiftUvs(o.uv, 0, o.uv.length);
            let mat = town.mats[k];
            if (k === 'sign') {
                if (!signTex) continue;
                signMat = town.mats.sign.clone();
                signMat.map = signTex;
                signMat.emissiveMap = signTex;
                mat = signMat;
            }
            if (!mat) continue;
            const mesh = new THREE.Mesh(toGeometry(o), mat);
            mesh.position.set(ax, 0, az);
            mesh.castShadow = k !== 'sign' && k !== 'glass';
            mesh.receiveShadow = true;
            mesh.matrixAutoUpdate = false;
            mesh.updateMatrix();
            mesh.userData.isStreamBuilding = true;
            if (mat === signMat) {
                // (glows at night with the town's signs; freed with the cell)
                mesh.onBeforeRender = () => { if (town._signMat) signMat.emissiveIntensity = town._signMat.emissiveIntensity; };
                const sm = signMat, st = signTex;
                mesh.userData.dispose = () => { sm.dispose(); st.dispose(); };
            }
            this.stats.triangles += o.idx.length / 3;
            out.push(mesh);
            tm('meshes', qg);
            await slice();
            if (dropped()) { for (const m of out) { m.geometry.dispose(); if (m.userData.dispose) m.userData.dispose(); } return null; }
            qg = performance.now();
        }
        this._file(key, mine);
        this.stats.cells++;
        this.stats.buildings += mine.length;
        return out;
    }

    /**
     * What was added since `mark` stands on the ground: at the highest ground under the footprint, with the base (the
     * vertices within 0.3 m of the bottom) brought down to the ground under each (walls plumb, a foundation on the low
     * side). As the map's buildings (mapPartParse.js putOnTerrain).
     */
    /** The box round what was added since `mark` (as the map's colliders: none over 60 m across, as mapLoader.js). */
    _collide(acc, mark, collide) {
        let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
        for (const [k, o] of acc.m) {
            const p = o.pos;
            for (let i = mark.get(k) || 0; i < p.length; i += 3) {
                if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i];
                if (p[i + 1] < y0) y0 = p[i + 1]; if (p[i + 1] > y1) y1 = p[i + 1];
                if (p[i + 2] < z0) z0 = p[i + 2]; if (p[i + 2] > z1) z1 = p[i + 2];
            }
        }
        if (x1 > x0 && x1 - x0 <= 60 && z1 - z0 <= 60 && y1 - y0 > 1) collide(x0, y0, z0, x1, y1, z1);
    }

    _stand(acc, mark, b) {
        const G = this.ground;
        let hi = -Infinity;
        for (const [x, z] of b.ring) hi = Math.max(hi, G(x, z));
        if (!Number.isFinite(hi)) return;
        b.groundY = hi;
        for (const [k, o] of acc.m) {
            const p = o.pos;
            for (let i = mark.get(k) || 0; i < p.length; i += 3) {
                const y = p[i + 1];
                // (what's within 0.3 m of the ground follows it: wall feet go under, a lot or a kerb keeps its few cm above)
                p[i + 1] = y < 0.3 ? G(p[i], p[i + 2]) + y : y + hi;
            }
        }
    }
}
