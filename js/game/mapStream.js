/**
 * js/game/mapStream.js
 *
 * Streams Toledo's map (/mapohio, baked by tools/toledo/buildToledoParts.mjs) in around the camera. Bowling Green's
 * /mapfinal is loaded whole up front (mapLoader.js); Toledo is several times bigger, so it comes in 800 m cell by cell:
 * cells within `radius` of the camera are fetched, parsed by a couple of workers (mapPartWorker.js, the same parser and
 * server bake as /mapfinal) and built into tiles under the loader's map root with the loader's own materials; cells
 * past `radius + hysteresis` are dropped again (meshes, colliders).
 *
 * Every streamed cell outside Bowling Green's ground also gets a bare-ground sheet: OSM2World's export of Toledo leaves
 * the empty ground out (tools/toledo/toledo.properties), so the cell lays the terrain material along the terrain's own
 * drawn grid (terrain.js plInfo / heightAt) with a polygon offset, under everything else that lies on the ground.
 *
 *   const stream = new MapStreamer({ loader, spatialGrid, prepare: (mesh) => renderer.compileAsync(mesh, camera, scene) });
 *   await stream.init();            // reads /mapohio/index.json (no index: stays empty)
 *   stream.update(camera.position)  // every frame (cheap: it only looks again every few metres)
 *
 * Debug: window.__MAPSTREAM__ (stats(), cells).
 */
import * as THREE from 'three';
import { parseMapPart, terrainKey } from './mapPartParse.js';
import { ROAD_VERGE as VERGE } from './terrain.js';

export const STREAM_DEFAULTS = Object.freeze({
    baseUrl: '/mapohio/',
    radius: 2200,        // m from the camera to a cell's edge: cells this close are loaded (the fog ends ~1.5-2.5 km out)
    hysteresis: 600,     // ...and dropped only past radius + this
    workers: 3,
    maxLoading: 2,       // cells loading at once
});

export class MapStreamer {
    constructor(options = {}) {
        this.loader = options.loader;
        this.spatialGrid = options.spatialGrid || null;
        this.prepare = options.prepare || null;
        this.baseUrl = options.baseUrl || STREAM_DEFAULTS.baseUrl;
        this.radius = options.radius || STREAM_DEFAULTS.radius;
        this.hysteresis = options.hysteresis !== undefined ? options.hysteresis : STREAM_DEFAULTS.hysteresis;
        this.workerCount = options.workers || STREAM_DEFAULTS.workers;
        this.maxLoading = options.maxLoading || STREAM_DEFAULTS.maxLoading;
        // the world rectangle the bare ground covers (CONFIG.WORLD.SAFE_BOUNDS), less Bowling Green's own
        this.groundBounds = options.groundBounds || null;
        this.cellSize = 800;
        this.index = new Map();     // "cx,cz" -> { cx, cz, parts, bytes }
        this.cells = new Map();     // "cx,cz" -> { state: 'loading' | 'loaded', meshes, colliders, dropped }
        this.enabled = true;
        this._pool = null;
        this._useBin = true;
        this._loading = 0;
        this._at = new THREE.Vector3(1e9, 0, 0);
        this._ground = null;        // { material, info }
        this.loadedBytes = 0;
        this.timing = {};           // worst synchronous ms per step (finding hitches)
    }

    _tm(name, t0) { const d = performance.now() - t0; if (!(this.timing[name] >= d)) this.timing[name] = Math.round(d); }

    async init() {
        try {
            const r = await fetch(this.baseUrl + 'index.json', { cache: 'no-cache' });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const idx = await r.json();
            this.cellSize = idx.cellSize || 800;
            if (idx.version >= 2) {
                // all of Ohio: the cells' list in blocks (index/<bx>_<bz>.json, 32 km), fetched as they're needed
                this.blockCells = idx.blockCells;
                this.blocks = new Map(idx.blocks.map((k) => [k, null]));   // key -> null | 'loading' | 'loaded'
            } else for (const c of idx.cells) this.index.set(c.cx + ',' + c.cz, c);
        } catch (e) {
            console.info('[MapStream] no streamed map:', e.message);
        }
        return this;
    }

    /** A cell's entry: { parts, bytes } | null (no map there) | undefined (its block's list is still coming). */
    _entry(cx, cz) {
        const key = cx + ',' + cz;
        if (!this.blocks) return this.index.get(key) || null;
        const bk = Math.floor(cx / this.blockCells) + '_' + Math.floor(cz / this.blockCells);
        if (!this.blocks.has(bk)) return null;
        const st = this.blocks.get(bk);
        if (st === 'loaded') return this.index.get(key) || null;
        if (st === null) {
            this.blocks.set(bk, 'loading');
            fetch(`${this.baseUrl}index/${bk}.json`, { cache: 'no-cache' }).then((r) => r.json()).then((b) => {
                for (const c of b.cells) this.index.set(c.cx + ',' + c.cz, c);
                this.blocks.set(bk, 'loaded');
                this._at.set(1e9, 0, 0);   // (look again)
            }).catch(() => this.blocks.set(bk, null));
        }
        return undefined;
    }

    /** Cells to have loaded: map cells and bare-ground cells within the radius of (x, z). */
    _wanted(x, z, r) {
        const s = this.cellSize, out = [];
        const c0 = Math.floor((x - r) / s), c1 = Math.floor((x + r) / s);
        const r0 = Math.floor((z - r) / s), r1 = Math.floor((z + r) / s);
        for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) {
            const dx = Math.max(cx * s - x, 0, x - (cx + 1) * s), dz = Math.max(cz * s - z, 0, z - (cz + 1) * s);
            const d = Math.hypot(dx, dz);
            if (d > r) continue;
            const key = cx + ',' + cz;
            const e = this._entry(cx, cz);
            if (e === undefined) continue;   // (its block's list is on its way)
            if (e || this._needsGround(cx, cz)) out.push({ key, cx, cz, d });
        }
        return out.sort((a, b) => a.d - b.d);
    }

    _needsGround(cx, cz) {
        const g = this.groundBounds, s = this.cellSize, T = this.loader.terrain;
        if (!g || !T || !T.levels || !T.levels.length) return false;
        if ((cx + 1) * s < g.minX || cx * s > g.maxX || (cz + 1) * s < g.minZ || cz * s > g.maxZ) return false;
        // only where the ground is known: the base terrain, or an Ohio tile there is (terrain.js)
        if (T._tiles && !this._inBase(cx, cz)) {
            const S = T._tiles.size, k = Math.floor((cx + 0.5) * s / S) + '_' + Math.floor((cz + 0.5) * s / S);
            if (!T._tiles.have.has(k)) return false;
        }
        // all of the cell inside Bowling Green's own ground: nothing to add
        const tb = this.loader.terrainBounds;
        return !(cx * s >= tb.minX && (cx + 1) * s <= tb.maxX && cz * s >= tb.minZ && (cz + 1) * s <= tb.maxZ);
    }

    _inBase(cx, cz) {
        const T = this.loader.terrain, s = this.cellSize;
        if (T.plInfo) T.plInfo();   // (builds the base's grid if it isn't yet)
        const C = T._pl ? T._pl.coarse : null;
        return !!C && (cx + 0.5) * s >= C.x0 && (cx + 0.5) * s <= C.x1 && (cz + 0.5) * s >= C.z0 && (cz + 0.5) * s <= C.z1;
    }

    update(position) {
        if (!this.enabled || !this.loader || !this.loader.isLoaded) return;
        if (this._at.distanceToSquared(position) < 400 && this._loading >= this.maxLoading) return;
        const moved = this._at.distanceToSquared(position) > 400;
        if (moved) this._at.set(position.x, 0, position.z);
        const x = this._at.x, z = this._at.z;
        // the ground's tiles round you, ahead of the map (terrain.js: cars and people stand on it right away)
        const T = this.loader.terrain;
        if (moved && T && T.ensureTiles) { const r = this.radius + 1500; T.ensureTiles(x - r, z - r, x + r, z + r); }
        if (moved) {
            // drop what's far away
            const far = this.radius + this.hysteresis, s = this.cellSize;
            for (const [key, cell] of this.cells) {
                const dx = Math.max(cell.cx * s - x, 0, x - (cell.cx + 1) * s), dz = Math.max(cell.cz * s - z, 0, z - (cell.cz + 1) * s);
                if (Math.hypot(dx, dz) > far) this._unload(key, cell);
            }
        }
        if (this._loading >= this.maxLoading) return;
        const now = performance.now();
        for (const [k, c] of this.cells) if (c.state === 'failed' && now > c.retryAt) this.cells.delete(k);
        for (const w of this._wanted(x, z, this.radius)) {
            if (this._loading >= this.maxLoading) break;
            if (this.cells.has(w.key)) continue;
            this._load(w);
        }
    }

    _startPool() {
        if (this._pool === null) this._pool = this.loader._startPartWorkers(this.workerCount) || false;
        return this._pool || null;
    }

    _parseOpts() {
        const L = this.loader, t = L.terrain;
        return {
            tileUrl: t && t._tileFetch ? t._tileFetch.baseUrl : null,   // (a worker parsing a part out in Ohio fetches its ground's tiles)
            // (trees: true as server.js bakes the parts, else its bins don't match; _ingestPart ignores a streamed cell's trees)
            offset: L.offset, tileSize: L.tileSize, trees: true, isTerrain: false, blocks: L.registerColliders && !!this.spatialGrid, edit: false,
            groundKey: terrainKey(t), terrainUrl: t && t.levels && t.levels.length ? L.terrainUrl : null,
            exaggeration: t ? t.exaggeration : 1, pl: t && t.plSteps ? t.plSteps : null,
        };
    }

    async _parse(partName) {
        const objUrl = new URL(this.baseUrl + partName, location.href).href;
        const opts = this._parseOpts();
        const m = /^c_(-?d+)_(-?d+)_/.exec(partName);
        if (m) { const s = this.cellSize, M = 300; opts.tileArea = [+m[1] * s - M, +m[2] * s - M, (+m[1] + 1) * s + M, (+m[2] + 1) * s + M]; }
        const binUrl = this._useBin ? objUrl.replace(/\.obj$/, '.bin') + (opts.pl ? `?pl=${opts.pl[0]}-${opts.pl[1]}` : '') : null;
        const onPage = async () => {
            const resp = await fetch(objUrl);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            return parseMapPart(await resp.text(), { ...opts, terrain: this.loader.terrain });
        };
        const pool = this._startPool();
        if (!pool) return onPage();
        let msg;
        try { msg = await pool.run({ objUrl, binUrl, opts, reload: false }); } catch (err) { if (err.workerDied) return onPage(); throw err; }
        if (binUrl && !msg.bin) this._useBin = false;
        return msg.part;
    }

    async _load({ key, cx, cz }) {
        const cell = { cx, cz, state: 'loading', meshes: [], colliders: [], dropped: false, bytes: 0 };
        this.cells.set(key, cell);
        this._loading++;
        try {
            const entry = this._entry(cx, cz) || null;
            const target = { tileBuckets: new Map(), colliders: cell.colliders };
            // its ground first: the sheet and anything placed on it read heights from it (out in Ohio that's the tiles:
            // wait for them to be attached, then fetched; nothing is placed on ground that isn't here)
            const T = this.loader.terrain, s = this.cellSize;
            if (T && this.tilesReady) await this.tilesReady;
            if (T && T.ensureTiles) await T.ensureTiles(cx * s - 300, cz * s - 300, (cx + 1) * s + 300, (cz + 1) * s + 300);
            if (T && T.groundReadyAt && !T.groundReadyAt((cx + 0.5) * s, (cz + 0.5) * s)) throw new Error('no ground here yet');
            if (entry) {
                const parts = await Promise.all(entry.parts.map((p) => this._parse(p).catch((err) => { console.warn('[MapStream]', p, err.message); return null; })));
                if (cell.dropped) return;
                for (let i = 0; i < parts.length; i++) {
                    if (!parts[i]) continue;
                    const t0 = performance.now();
                    this.loader._ingestPart(parts[i], entry.parts[i], false, this.spatialGrid, target);
                    this._tm('ingestPart', t0);
                    await new Promise((r) => setTimeout(r, 0));
                    if (cell.dropped) { this._dropColliders(cell); return; }
                }
                cell.bytes = entry.bytes;
            }
            if (cell.dropped) { this._dropColliders(cell); return; }
            const meshes = [];
            for (const tile of target.tileBuckets.values()) {
                const t0 = performance.now();
                const mesh = this.loader._buildTileMesh(tile, true);   // (vertices round the tile's own anchor: precise far out)
                this._tm('tileMesh', t0);
                if (mesh) { mesh.userData.streamCell = key; meshes.push(mesh); }
                await new Promise((r) => setTimeout(r, 0));   // (a tile at a time: building one takes a few ms)
                if (cell.dropped) { this._dropColliders(cell); for (const m of meshes) this._dispose(m); return; }
            }
            // its detailed buildings (streamBuildings.js: as Bowling Green's), OSM2World's boxes carved out of its tiles
            // first, all before it shows
            if (this.buildings) {
                const tiles = meshes.filter((m) => m.userData.isMapTile && !m.userData.isTerrainTile);
                let extra = null;
                // (Overture's buildings OSM2World never made: colliders of their own, dropped with the cell's)
                const L = this.loader, collide = this.spatialGrid && L.registerColliders ? (x0, y0, z0, x1, y1, z1) => {
                    const e = L._registerWorldBoundsCollider(x0, y0, z0, x1, y1, z1, y1 - y0, this.spatialGrid, 'bld_' + key, null, false);
                    if (e) cell.colliders.push(e);
                } : null;
                try { extra = await this.buildings.build(cx, cz, tiles, () => cell.dropped, collide); } catch (e) { console.warn('[MapStream] buildings', key, e); }
                if (extra) for (const m of extra) meshes.push(m);
                if (cell.dropped) { this._dropColliders(cell); for (const m of meshes) this._dispose(m); return; }
            }
            const ground = this._needsGround(cx, cz) ? this._buildGround(cx, cz) : null;
            if (ground) for (const m of ground) meshes.push(m);
            const group = new THREE.Group();
            for (const m of meshes) group.add(m);
            if (this.prepare && meshes.length) { const tp = performance.now(); try { await this.prepare(group); } catch (e) { /* compiles on first draw */ } this._tm('prepare', tp); }
            if (cell.dropped) { this._dropColliders(cell); for (const m of meshes) this._dispose(m); return; }
            const root = this.loader.mapRoot;
            const tAdd = performance.now();
            for (const m of meshes) {
                root.add(m);
                m.updateMatrixWorld(true);   // (the map root is frozen: matrixWorldAutoUpdate off)
                if (m.userData.isMapTile) this.loader.tiles.push(m);
            }
            this._tm('addToScene', tAdd);
            cell.meshes = meshes;
            cell.state = 'loaded';
            this.loadedBytes += cell.bytes;
            if (this.onCellLoaded) this.onCellLoaded(cell);
        } catch (err) {
            console.warn('[MapStream] cell', key, 'failed:', err.message || err);
            // (asked for again in a few seconds: e.g. once its ground has come)
            this._dropColliders(cell);
            cell.state = 'failed';
            cell.retryAt = performance.now() + 5000;
        } finally {
            this._loading--;
        }
    }

    _dispose(m) {
        m.geometry.dispose();
        if (m.userData.dispose) m.userData.dispose();   // (a streamed cell's own sign atlas)
    }

    /** Lets every loaded cell go (they come back as they're wanted): e.g. once the detailed buildings can be drawn. */
    reloadAll() {
        for (const [key, cell] of [...this.cells]) this._unload(key, cell);
        this._at.set(1e9, 0, 0);
    }

    _dropColliders(cell) {
        if (this.spatialGrid && this.spatialGrid.removeStatic) for (const e of cell.colliders) this.spatialGrid.removeStatic(e);
        cell.colliders.length = 0;
    }

    _unload(key, cell) {
        this.cells.delete(key);
        cell.dropped = true;
        if (this.buildings && this.buildings.unfile) this.buildings.unfile(key);
        if (this.onPaved) this.onPaved(key, null);
        if (cell.state !== 'loaded') return;   // (a loading cell drops itself when it finishes)
        this._dropColliders(cell);
        const tiles = this.loader.tiles;
        for (const m of cell.meshes) {
            m.removeFromParent();
            this._dispose(m);
            const i = tiles.indexOf(m);
            if (i >= 0) { tiles[i] = tiles[tiles.length - 1]; tiles.pop(); }
        }
        cell.meshes = [];
        this.loadedBytes -= cell.bytes;
    }

    /** The terrain material (TERRAIN_DEFAULT, as Bowling Green's empty ground), pushed back behind coplanar surfaces. */
    _groundMaterial() {
        if (this._ground) return this._ground;
        const L = this.loader;
        const info = L._getMaterialInfo('TERRAIN_DEFAULT_0', true);
        const material = info && L.batchMaterials.get(info.batchKey);
        if (!material) return null;
        // Roads, lawns and car parks lie exactly on the same ground grid: they win. (BG's own empty ground is cut
        // round them, and its hole filler sits 0.3 m down, so the offset changes nothing there.)
        for (const m of Array.isArray(material) ? material : [material]) {
            m.polygonOffset = true;
            m.polygonOffsetFactor = 1;
            m.polygonOffsetUnits = 4;
        }
        this._ground = { material, info };
        return this._ground;
    }

    /** Quads of the terrain's drawn grid whose centres are in the cell (and outside BG's own ground), at its heights. */
    _buildGround(cx, cz) {
        const g = this._groundMaterial();
        const t = this.loader.terrain;
        const PL = t && t.plInfo ? t.plInfo() : null;
        if (!g || !PL) return null;
        const s = this.cellSize, x0 = cx * s, z0 = cz * s;
        const tb = this.loader.terrainBounds, gb = this.groundBounds;
        const F = PL.fine;
        const quads = [];
        const add = (step, inside) => {
            for (let x = Math.floor(x0 / step) * step; x < x0 + s; x += step) for (let z = Math.floor(z0 / step) * step; z < z0 + s; z += step) {
                const mx = x + step / 2, mz = z + step / 2;
                if (mx < x0 || mx >= x0 + s || mz < z0 || mz >= z0 + s) continue;
                if (!inside(x, z, step)) continue;
                if (mx >= tb.minX && mx <= tb.maxX && mz >= tb.minZ && mz <= tb.maxZ) continue;   // BG's own ground
                if (mx < gb.minX - step || mx > gb.maxX + step || mz < gb.minZ - step || mz > gb.maxZ + step) continue;
                quads.push([x, z, x + step, z + step]);
            }
        };
        const inFine = (x, z, st) => F && x >= F.x0 && x + st <= F.x1 && z >= F.z0 && z + st <= F.z1;
        // (outside the coarse box, the rest of Ohio: the lidar's 16 m grid, as the map's ground was cut there; terrain.js)
        const OB = PL.outer;
        const outer = (x, z, st) => !!OB && (x + st / 2 < OB.x0 || x + st / 2 > OB.x1 || z + st / 2 < OB.z0 || z + st / 2 > OB.z1);
        add(PL.coarse.s, (x, z, st) => !inFine(x, z, st) && !outer(x, z, st));
        if (F) add(F.s, inFine);
        if (OB) add(OB.s, outer);
        if (!quads.length) return null;
        // Downtown (`paved(x, z)`: townLooks.js) the ground between the shops is pavement: those quads, cut to 8 m, go in a
        // sheet of their own (flat pieces of the same surface, so nothing cracks), and the grass is told
        const pads = [];
        if (this.paved && this.paved.any(x0, z0, s)) for (let i = quads.length - 1; i >= 0; i--) {
            const [qx0, qz0, qx1, qz1] = quads[i], k = Math.max(1, Math.round((qx1 - qx0) / 8)), f = (qx1 - qx0) / k, on = [], off = [];
            for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) { const q = [qx0 + a * f, qz0 + b * f, qx0 + (a + 1) * f, qz0 + (b + 1) * f]; (this.paved(q[0] + f / 2, q[1] + f / 2) ? on : off).push(q); }
            if (!on.length) continue;
            pads.push(...on);
            quads.splice(i, 1, ...off);
        }
        if (this.onPaved) this.onPaved(cx + '_' + cz, pads.length ? pads : null);
        const out = [];
        if (pads.length) out.push(this._sheet(cx, cz, pads, this._padMaterial(), 'pave', t));
        // Near a graded road (terrain.js roadDeckAt: motorways, trunks, ramps on their own smooth surface) the grid's 16 m
        // can't meet the road's edge: those quads are drawn as 4 m ones on drawnAt (eased into the road's embankment or
        // cut). Only quads whose centre is within the verge + half a quad's diagonal: their outer edges are past the
        // verge, where drawnAt is the grid itself, so they meet the 16 m quads round them with no crack.
        const roads = !!t._roadGrid && typeof t.drawnAt === 'function';
        if (roads) {
            const fine = [];
            for (let i = quads.length - 1; i >= 0; i--) {
                const [qx0, qz0, qx1, qz1] = quads[i], st = qx1 - qx0;
                if (st < 8 || !t.roadDeckAt((qx0 + qx1) / 2, (qz0 + qz1) / 2, VERGE + st * 0.71)) continue;
                const k = Math.max(1, Math.round(st / 4)), f = st / k;
                for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) fine.push([qx0 + a * f, qz0 + b * f, qx0 + (a + 1) * f, qz0 + (b + 1) * f, 1]);
                quads.splice(i, 1);
            }
            for (const q of fine) quads.push(q);
        }
        // Streets and junctions near a graded road lie on drawnAt too, but as long triangles: where the eased ground bends,
        // their chords dip under these 4 m quads and grass shows through the asphalt. Sink the quads a little there, by
        // nothing at the verge's outer edge (so they meet the 16 m quads round them).
        const sunk = (x, z) => {
            const y = t.drawnAt(x, z), r = t.roadDeckAt(x, z, VERGE);
            if (!r) return y;
            const k = Math.max(0, Math.min(1, (r.half + VERGE - r.d) / (VERGE * 0.5)));
            return y - 0.15 * k;
        };
        if (quads.length) out.push(this._sheet(cx, cz, quads, g, 'ground', t, sunk));
        return out;
    }

    /** What downtown's paved with: concrete slabs, stained and patched (its own texture, 6 m to a repeat). */
    _padMaterial() {
        if (this._pad) return this._pad;
        const S = 512, cv = document.createElement('canvas');
        cv.width = cv.height = S;
        const c = cv.getContext('2d'), rnd = (() => { let q = 7; return () => { q = Math.imul(q ^ (q >>> 13), 1597334677) + 1013904223 | 0; return ((q ^ (q >>> 16)) >>> 0) / 4294967296; }; })();
        const slabs = 4, w = S / slabs;
        for (let i = 0; i < slabs; i++) for (let j = 0; j < slabs; j++) { const v = 96 + rnd() * 16 | 0; c.fillStyle = `rgb(${v},${v - 3},${v - 9})`; c.fillRect(i * w, j * w, w, w); }
        for (let i = 0; i < 9000; i++) { const v = rnd() < 0.5 ? 0 : 255; c.fillStyle = `rgba(${v},${v},${v},${rnd() * 0.07})`; c.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2, 1 + rnd() * 2); }
        for (let i = 0; i < 26; i++) { c.fillStyle = `rgba(40,38,34,${0.03 + rnd() * 0.06})`; c.beginPath(); c.ellipse(rnd() * S, rnd() * S, 6 + rnd() * 30, 5 + rnd() * 18, rnd() * 3, 0, 7); c.fill(); }
        c.strokeStyle = 'rgba(52,50,46,0.75)'; c.lineWidth = 2.5;
        for (let i = 0; i < slabs; i++) { c.beginPath(); c.moveTo(i * w + 1, 0); c.lineTo(i * w + 1, S); c.moveTo(0, i * w + 1); c.lineTo(S, i * w + 1); c.stroke(); }
        const map = new THREE.CanvasTexture(cv);
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.repeat.set(1 / 6, 1 / 6);
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = 8;
        this._pad = { material: new THREE.MeshStandardMaterial({ map, roughness: 0.93, metalness: 0, vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 }), info: { r: 65535, g: 65535, b: 65535 } };
        this._pad.material.name = 'town_pavement';
        return this._pad;
    }

    /** One sheet of ground quads [x0, z0, x1, z1, near a road] in a material, its vertices round the cell's centre. */
    _sheet(cx, cz, quads, g, name, t, sunk = null) {
        const s = this.cellSize, x0 = cx * s, z0 = cz * s;
        const n = quads.length, info = g.info;
        const pos = new Float32Array(n * 12), nrm = new Int16Array(n * 12), uv = new Float32Array(n * 8), col = new Uint16Array(n * 12);
        const index = new Uint32Array(n * 6);
        const off = this.loader.offset;
        const ax = x0 + s / 2, az = z0 + s / 2;   // the sheet's vertices round the cell's centre (precise far out)
        const su = Math.round(ax - off.x), sv = Math.round(-(az - off.z));   // (and its texture coordinates near 0: whole repeats)
        quads.forEach(([qx0, qz0, qx1, qz1, nearRoad], q) => {
            const cs = [[qx0, qz0], [qx0, qz1], [qx1, qz1], [qx1, qz0]];
            for (let i = 0; i < 4; i++) {
                const [x, z] = cs[i], k = q * 4 + i;
                pos[k * 3] = x - ax; pos[k * 3 + 1] = nearRoad ? sunk(x, z) : t.heightAt(x, z); pos[k * 3 + 2] = z - az;
                nrm[k * 3 + 1] = 32767;
                uv[k * 2] = x - off.x - su; uv[k * 2 + 1] = -(z - off.z) - sv;
                col[k * 3] = info.r; col[k * 3 + 1] = info.g; col[k * 3 + 2] = info.b;
            }
            const b = q * 4;
            index.set([b, b + 1, b + 2, b, b + 2, b + 3], q * 6);   // (split along x0,z0 - x1,z1, as the ground's cells)
        });
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geometry.setAttribute('normal', new THREE.BufferAttribute(nrm, 3, true));
        geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        geometry.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
        geometry.setIndex(new THREE.BufferAttribute(index, 1));
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        const mesh = new THREE.Mesh(geometry, g.material);
        mesh.position.set(ax, 0, az);
        mesh.name = `stream_${name}_${cx}_${cz}`;
        mesh.userData.isMapPart = true;
        mesh.userData.isMapTile = true;
        mesh.userData.isTerrainTile = true;
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        return mesh;
    }

    stats() {
        let loaded = 0, loading = 0, meshes = 0, colliders = 0;
        for (const c of this.cells.values()) {
            if (c.state === 'loaded') loaded++; else if (c.state === 'loading') loading++;
            meshes += c.meshes.length; colliders += c.colliders.length;
        }
        return { indexCells: this.index.size, loaded, loading, meshes, colliders, mb: +(this.loadedBytes / 1e6).toFixed(1), useBin: this._useBin };
    }

    dispose() {
        for (const [key, cell] of [...this.cells]) this._unload(key, cell);
        if (this._pool) this._pool.close();
        this._pool = null;
    }
}
