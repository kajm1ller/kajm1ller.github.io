/**
 * Walmart Supercenter, 131 W Gypsy Lane Rd (OSM 192325877): the whole store (debug `__WALMART__` in game.html).
 *
 *   walmartLayout.js   the floor plan in the real footprint: departments, fixtures, shelves' products, lanes, walls, grid
 *   walmartCatalog.js  the ~2000 products (goods items registered here; foods are drugs.js DRUGS entries via WM_FOODS)
 *   walmartBuild.js    the building outside and in, and the products on the shelves (instanced)
 *   walmartLot.js      the parking lot redone round CityNav's stalls
 *   walmartCarts.js    shopping carts and mobility scooters
 *   walmartPeople.js   shoppers and the staff (who hate it here)
 *
 * The store stands on one level floor (`y0`, the highest ground under it); the old map building is carved out and the
 * town's generic one skipped (realBuildings). Inside, collision is the layout's solid boxes (`blocked`), which game.html's
 * checkCollision hands over to near the store; outside walls are also boxes in the spatial grid (cars). E takes what you
 * look at on a shelf (into the cart you're pushing, or your hands), E at a lane with a cashier or a self-checkout pays for
 * it all (into the inventory); walking out with anything unpaid sets off the alarm (it's yours, and it's theft).
 */
import * as THREE from 'three';
import { Kit } from '../barKit.js';
import { registerItem } from '../items.js';
import { buildLayout, FOOTPRINT, insideFootprint, STORE, ENTRANCES, GARDEN, nearestOpen, gridOpen } from './walmartLayout.js';
import { PRODUCTS, PRODUCT_BY_ID, DEPTS, WM_FOODS, ringUp } from './walmartCatalog.js';
import { buildExterior, buildInterior, ProductMeshes, roofMaterial, floorMaterial, productModel } from './walmartBuild.js';
import { storeLit } from './walmartLight.js';
import { buildLot, LOT } from './walmartLot.js';
import { Carts, Scooters, CART } from './walmartCarts.js';
import { WalmartPeople } from './walmartPeople.js';
import { SubwayLine } from './subway.js';
import { Checkout } from './walmartCheckout.js';
import { Services } from './walmartServices.js';
import { Fresh } from './walmartFresh.js';
import { GunCounter } from './walmartGuns.js';
import { SlidingDoors } from './walmartDoors.js';
import { WalmartRadio } from './walmartRadio.js';

// the top of the hour: every TOP.EVERY ms (real time), things shaken off within FALL_NEAR m at FALL_RATE a second
// (AUTO false: it no longer goes off on its own; the code's kept, __WALMART__.topOfHour() still sets it off)
export const TOP = { AUTO: false, EVERY: 10 * 60 * 1000, FALL_RATE: 26, FALL_NEAR: 22, MAX_FALLING: 420, LITTER: 240 };
const TOP_LINES = ['MAKE IT STOP!', 'OH MY GOD!', 'WHAT THE FUCK?!', 'NOT AGAIN!', 'Every hour. EVERY HOUR.', "I can't do this anymore!", '*sobbing*',
    'My ears! MY EARS!', 'Jesus Christ!', 'I want my mom!', 'TURN IT OFF!', 'FUCK FUCK FUCK', 'Why is it so LOUD?!', "I'm quitting. I'm quitting!", 'AAAAAAAAHHH',
    'Somebody unplug it!', '*crying*', 'God, please!', 'Shit shit shit!', 'Is this the end?!'];
const AFTER_LINES = ["...is it over?", "I can't hear anything.", 'Every. Single. Hour.', 'I think I peed.', 'Same time next hour, guys.', 'My ears are bleeding.', 'I hate this place.'];

export const WM = { ID: '192325877', NEAR: 160, PEOPLE_NEAR: 70, REACH: 2.4, TAKE_GAP: 0.22, FAR: 260, PLAYER_SCOOTER: 3.2, LAMP_CLEAR: 10 };   // (yours does ~7 m/s; the shoppers' crawl along)

// ---- every product that isn't food or drink is an inventory item of its own (stacks of 20, in the backpack)
const ICON_SHAPE = (g, p, w, h) => {
    const hex = (c) => '#' + c.toString(16).padStart(6, '0');
    const bw = Math.min(w * 0.6, h * 0.9 * Math.max(0.5, Math.min(1.6, p.size[0] / p.size[1]))), bh = Math.min(h * 0.86, bw / Math.max(0.5, Math.min(1.6, p.size[0] / p.size[1])));
    const x = (w - bw) / 2, y = (h - bh) / 2;
    g.fillStyle = hex(p.color);
    if (p.shape === 'can' || p.shape === 'bottle' || p.shape === 'jug' || p.shape === 'jar' || p.shape === 'bucket' || p.shape === 'pint') {
        g.beginPath(); g.roundRect ? g.roundRect(x, y, bw, bh, bw * 0.25) : g.rect(x, y, bw, bh); g.fill();
    } else if (p.shape === 'ball' || p.shape === 'produce' || p.shape === 'pot') {
        g.beginPath(); g.ellipse(w / 2, h / 2, bw / 2, bh / 2, 0, 0, 7); g.fill();
    } else g.fillRect(x, y, bw, bh);
    g.fillStyle = hex(p.accent);
    g.fillRect(x + bw * 0.1, y + bh * 0.38, bw * 0.8, bh * 0.24);
};
for (const p of PRODUCTS) {
    if (WM_FOODS[p.id]) continue;
    registerItem({ id: p.id, name: p.name, kind: 'goods', type: 'goods', stackable: true, maxStack: 20, hotbar: false, droppable: true,
        desc: `${DEPTS[p.dept].name}. $${p.price.toFixed(2)} at Walmart.`, iconColor: p.color, product: p.id,
        drawIcon: (g, w, h) => ICON_SHAPE(g, p, w, h) });
}

const _ray = new THREE.Vector3(), _hit = new THREE.Vector3();
const BUCKET = 3;

export class Walmart {
    /**
     * @param {Object} o { scene, spatialGrid, pedestrians, ground(x, z), hooks: { say(ped, text, secs), speak(ped, text),
     *   toast(text, ms), wallet, give(ids) -> left over, crime(type, pos), audio() -> AudioContext | null, prepare(root) } }
     */
    constructor(o) {
        this.o = o;
        this.hooks = o.hooks || {};
        this.scene = o.scene;
        this.L = buildLayout();
        this.y0 = 0;
        this.built = false;
        this.interiorBuilt = false;
        this.lot = null;
        this.basket = [];             // what you're holding (not in a cart), unpaid
        this.pushing = null;          // the cart you're pushing
        this.ride = null;             // the scooter you're on
        this.inside = false;
        this.empties = [];            // facings that ran out (the stockers' list)
        this.bx = { x0: -2086.5, x1: -1884.5, z0: 1626.5, z1: 1756 };
        this._takeT = 0;
        this._sayT = 0;
        this.stats = { taken: 0, paid: 0, stolen: 0 };
        // the solid boxes bucketed for quick lookups
        this._index(this.L.solids, (this._solidB = new Map()));
    }

    _index(list, map) {
        for (const s of list) {
            for (let i = Math.floor(s.x0 / BUCKET); i <= Math.floor(s.x1 / BUCKET); i++) for (let j = Math.floor(s.z0 / BUCKET); j <= Math.floor(s.z1 / BUCKET); j++) {
                const k = i * 100003 + j;
                if (!map.has(k)) map.set(k, []);
                map.get(k).push(s);
            }
        }
    }
    _near(map, x, z, r, out) {
        out.length = 0;
        for (let i = Math.floor((x - r) / BUCKET); i <= Math.floor((x + r) / BUCKET); i++) for (let j = Math.floor((z - r) / BUCKET); j <= Math.floor((z + r) / BUCKET); j++) {
            const l = map.get(i * 100003 + j);
            if (l) for (const s of l) if (!out.includes(s)) out.push(s);
        }
        return out;
    }

    // ------------------------------------------------------------------------------------------- building
    /** Builds the outside (and works out the floor's height). `ground(x, z)` must be the real terrain by now. */
    build() {
        if (this.built) return;
        this.built = true;
        const G = this.o.ground;
        // the floor: level, a kerb's height over the ground at the entrances (ground higher than it under the store is
        // pressed down under the floor by carve)
        let top = -Infinity;
        for (const e of ENTRANCES) for (const dx of [-6, 0, 6]) top = Math.max(top, G((e.x0 + e.x1) / 2 + dx, e.zOut - 4));
        this.y0 = (isFinite(top) ? top : G(-1985, 1690)) + 0.12;
        const kit = new Kit();
        buildExterior(kit, FOOTPRINT, this.y0);
        this.exterior = new THREE.Group();
        this.exterior.name = 'walmart_exterior';
        const roof = roofMaterial();
        kit.build(this.exterior, { castShadow: (m) => !m.transparent && m !== roof });
        this.scene.add(this.exterior);
        this.doors = new SlidingDoors(this.y0);
        this.scene.add(this.doors.group);
        this.radio = new WalmartRadio();
        this.radio.onChime = (where) => { if (this.hooks.chime) this.hooks.chime(where); };
        // the outer walls in the spatial grid (cars stop at them; the player outside too)
        const grid = this.o.spatialGrid;
        if (grid && grid.insertStatic) {
            this.L.walls.forEach((w, i) => {
                const box = new THREE.Box3(new THREE.Vector3(w.x0, this.y0 - 1, w.z0), new THREE.Vector3(w.x1, this.y0 + 7.5, w.z1));
                grid.insertStatic(`walmart_wall_${i}`, box, { type: 'building', isBuilding: true, height: this.y0 + 7.5, worldBox: box });
            });
        }
        this.carts = new Carts(this.scene, { blocked: (x, z, r) => this.blocked(x, z, this.y0, r, true), ground: (x, z) => this.floorAt(x, z, 0, true), max: 170 });
        this.scooters = new Scooters(this.scene, { blocked: (x, z, r) => this.blocked(x, z, this.y0, r, true), ground: (x, z) => this.floorAt(x, z, 0, true) });
        this.scooter_remove = (s) => { if (s.mesh.parent) s.mesh.parent.remove(s.mesh); };
        this.people = new WalmartPeople(this);
        this._placeCarts();
    }

    /** Is (x, z) inside the store (its footprint)? game.html lights the people in there by the store's light. */
    contains(x, z) { return !!this.built && insideFootprint(x, z); }

    /** The inside's lit materials take the store's own light, not the sun's (walmartLight.js); again for anything new. */
    _storeLight() {
        if (!this.interior) return;
        if (!this._outsideMats) {
            this._outsideMats = new Set();
            for (const g of [this.exterior, this.lotGroup]) if (g) g.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material || [])) this._outsideMats.add(m); });
        }
        storeLit(this.interior, { y0: this.y0, exclude: this._outsideMats, floor: floorMaterial() });
    }

    /** The inside: floor, ceiling, fixtures, lanes, counters, and the products. Built the first time you come near. */
    buildInterior() {
        if (this.interiorBuilt || !this.built) return;
        this.interiorBuilt = true;
        const t0 = performance.now();
        const kit = new Kit();
        buildInterior(kit, this.L, this.y0);
        this.interior = new THREE.Group();
        this.interior.name = 'walmart_interior';
        kit.build(this.interior);
        this.products = new ProductMeshes(this.L, this.y0);
        this.interior.add(this.products.group);
        this.subway = new SubwayLine(this);
        this.interior.add(this.subway.group, this.subway.targets);
        this.checkout = new Checkout(this, (id, max) => productModel(PRODUCT_BY_ID.get(id), max));
        this.interior.add(this.checkout.group);
        this.services = new Services(this);
        this.interior.add(this.services.targets);
        this.fresh = new Fresh(this);
        this.interior.add(this.fresh.targets);
        this.guns = new GunCounter(this);
        this.interior.add(this.guns.targets);
        this.scene.add(this.interior);
        this._storeLight();
        if (this.hooks.prepare) this.hooks.prepare(this.interior);
        this.buildMs = Math.round(performance.now() - t0);
    }

    /** The parking lot, once the walking nav (its stalls) is in. */
    buildLot(nav) {
        if (this.lot || !this.built || !nav) return;
        const kit = new Kit();
        this.lot = buildLot(kit, nav, (x, z) => this.o.ground(x, z), this.y0);
        this.lotGroup = new THREE.Group();
        this.lotGroup.name = 'walmart_lot';
        kit.build(this.lotGroup, { castShadow: (m) => !m.transparent });
        this.scene.add(this.lotGroup);
        this._outsideMats = null;   // (walmartLight.js leaves the lot's materials to the sun: counted afresh)
        // the lot has its own light poles: game.html takes the street lamps (the map's baked ones and the generated ones) out of it
        if (this.hooks.lotBuilt) this.hooks.lotBuilt(this);
        // poles and corrals are solid; carts wait in the corrals
        this._lotSolids = [];
        for (const p of this.lot.poles) this._lotSolids.push({ x0: p.x - 0.3, x1: p.x + 0.3, z0: p.z - 0.3, z1: p.z + 0.3 });
        for (const c of this.lot.corrals) {
            if (c.axis === 'z') { this._lotSolids.push({ x0: c.x - 0.85, x1: c.x - 0.75, z0: c.z0, z1: c.z1 }, { x0: c.x + 0.75, x1: c.x + 0.85, z0: c.z0, z1: c.z1 }); }
            else { this._lotSolids.push({ x0: c.x0, x1: c.x1, z0: c.z - 0.85, z1: c.z - 0.75 }, { x0: c.x0, x1: c.x1, z0: c.z + 0.75, z1: c.z + 0.85 }); }
            for (let k = 0; k < 5; k++) {
                const a = -1.4 + k * 0.33;
                const cart = c.axis === 'z' ? this.carts.add(c.x, c.z + a, Math.PI) : this.carts.add(c.x + a, c.z, -Math.PI / 2);
                if (cart) cart.corral = true;
            }
        }
        this._lotB = new Map();
        this._index(this._lotSolids, this._lotB);
        // a few strays left in parking spaces
        for (let k = 0; k < 10 && this.lot.stalls.length; k++) {
            const s = this.lot.stalls[Math.floor(Math.random() * this.lot.stalls.length)];
            this.carts.add(s.x + (Math.random() - 0.5) * 2, s.z + (Math.random() - 0.5) * 1.5, Math.random() * 6.28);
        }
    }

    _placeCarts() {
        for (const e of ENTRANCES) {
            // two nested lines of carts down the vestibule's sides, two scooters on charge just inside
            for (const side of [-1, 1]) {
                const x = side < 0 ? e.x0 + 1.0 : e.x1 - 1.0;
                for (let k = 0; k < 7; k++) this.carts.add(x, e.zOut + 1.6 + k * 0.34, 0);
            }
            this.scooters.add(e.x0 + 3.0, e.zIn + 2.2, Math.PI);
            this.scooters.add(e.x0 + 4.0, e.zIn + 2.2, Math.PI);
        }
    }

    /**
     * Cuts the old map building out (tile triangles above head height inside the footprint, and its colliders), and
     * presses any ground (map tiles, the terrain filler sheet) that rises above the store's floor inside it down under it.
     */
    /** Within LAMP_CLEAR m of one of the lot's stalls (it has its own poles). */
    inLot(x, z) {
        if (!this.lot || x < LOT.x0 || x > LOT.x1 || z < LOT.z0 || z > LOT.z1) return false;
        const R = WM.LAMP_CLEAR;
        if (!this._stallB) { this._stallB = new Map(); this._index(this.lot.stalls.map((s) => ({ x0: s.x - R, x1: s.x + R, z0: s.z - R, z1: s.z + R })), this._stallB); }
        return this._near(this._stallB, x, z, 0.1, this._tmp3 || (this._tmp3 = [])).some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1);
    }
    /** Drops the map's own (OSM2World) poles in the lot: standing triangles within 0.8 m of one of `spots` ([x, z]), or any
     * thin tall one (under a metre across, reaching over 1.5 m up: a pole or its lamp head) over the lot. */
    dropLampPoles(tiles, spots) {
        if (!Array.isArray(tiles) || !this.lot) return 0;
        const here = spots.filter(([x, z]) => this.inLot(x, z));
        const v = new THREE.Vector3(), box = new THREE.Box3(), G = this.o.ground;
        const near = (x, z) => here.some(([a, b]) => (a - x) ** 2 + (b - z) ** 2 < 0.64);
        const xs = [0, 0, 0], zs = [0, 0, 0];
        let dropped = 0;
        for (const mesh of tiles) {
            const geo = mesh.geometry;
            if (!geo || !geo.index || !geo.attributes.position) continue;
            if (!geo.boundingBox) geo.computeBoundingBox();
            mesh.updateWorldMatrix(true, false);
            box.copy(geo.boundingBox).applyMatrix4(mesh.matrixWorld);
            if (box.max.x < LOT.x0 || box.min.x > LOT.x1 || box.max.z < LOT.z0 || box.min.z > LOT.z1) continue;
            const pos = geo.attributes.position, idx = geo.index.array;
            const ranges = geo.groups.length ? geo.groups.map((g) => ({ start: g.start, count: g.count, materialIndex: g.materialIndex })) : [{ start: 0, count: idx.length, materialIndex: 0 }];
            const out = new idx.constructor(idx.length);
            let n = 0, changed = false;
            const groups = [];
            for (const rg of ranges) {
                const from = n;
                for (let t = rg.start; t < rg.start + rg.count; t += 3) {
                    let all = true, top = -Infinity;
                    for (let k = 0; k < 3; k++) {
                        v.fromBufferAttribute(pos, idx[t + k]).applyMatrix4(mesh.matrixWorld);
                        top = Math.max(top, v.y - G(v.x, v.z));
                        xs[k] = v.x; zs[k] = v.z;
                        if (all && !near(v.x, v.z)) all = false;
                    }
                    const thin = Math.max(...xs) - Math.min(...xs) < 1 && Math.max(...zs) - Math.min(...zs) < 1 && top > 1.5;
                    const cx = (xs[0] + xs[1] + xs[2]) / 3, cz = (zs[0] + zs[1] + zs[2]) / 3;
                    if (((all && top > 0.15) || thin) && !insideFootprint(cx, cz) && this.inLot(cx, cz)) { changed = true; dropped++; continue; }
                    out[n++] = idx[t]; out[n++] = idx[t + 1]; out[n++] = idx[t + 2];
                }
                groups.push({ start: from, count: n - from, materialIndex: rg.materialIndex });
            }
            if (!changed) continue;
            geo.boundsTree = null;
            geo.setIndex(new THREE.BufferAttribute(out.slice(0, n), 1));
            if (geo.groups.length) { geo.clearGroups(); for (const g of groups) geo.addGroup(g.start, g.count, g.materialIndex); }
        }
        this.lampPolesDropped = dropped;
        return dropped;
    }

    carve(tiles, filler = null) {
        if (this._carved || !Array.isArray(tiles) || !tiles.length) return;
        this._carved = true;
        const B = this.bx, M = 0.6;
        const v = new THREE.Vector3(), box = new THREE.Box3(), inv = new THREE.Matrix4();
        const G = this.o.ground;
        const inside = (x, z) => insideFootprint(x, z) || insideFootprint(x + M, z) || insideFootprint(x - M, z) || insideFootprint(x, z + M) || insideFootprint(x, z - M);
        let dropped = 0, pressed = 0;
        const press = (mesh, below) => {
            const pos = mesh.geometry.attributes.position;
            inv.copy(mesh.matrixWorld).invert();
            let any = false;
            for (let i = 0; i < pos.count; i++) {
                v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
                if (v.x < B.x0 - 1 || v.x > B.x1 + 1 || v.z < B.z0 - 1 || v.z > B.z1 + 1) continue;
                if (!inside(v.x, v.z) || v.y <= this.y0 - below || v.y - G(v.x, v.z) > 0.6) continue;
                v.y = this.y0 - below;
                v.applyMatrix4(inv);
                pos.setXYZ(i, v.x, v.y, v.z);
                any = true;
                pressed++;
            }
            if (any) { pos.needsUpdate = true; mesh.geometry.computeBoundingSphere(); mesh.geometry.boundsTree = null; }
        };
        if (filler && filler.geometry) { filler.updateWorldMatrix(true, false); press(filler, 0.35); }
        for (const mesh of tiles) {
            const geo = mesh.geometry;
            if (!geo || !geo.index || !geo.attributes.position) continue;
            if (!geo.boundingBox) geo.computeBoundingBox();
            mesh.updateWorldMatrix(true, false);
            box.copy(geo.boundingBox).applyMatrix4(mesh.matrixWorld);
            if (box.max.x < B.x0 || box.min.x > B.x1 || box.max.z < B.z0 || box.min.z > B.z1) continue;
            press(mesh, 0.06);
            const pos = geo.attributes.position, idx = geo.index.array;
            const ranges = geo.groups.length ? geo.groups.map((g) => ({ start: g.start, count: g.count, materialIndex: g.materialIndex })) : [{ start: 0, count: idx.length, materialIndex: 0 }];
            const out = new idx.constructor(idx.length);
            let n = 0, changed = false;
            const groups = [];
            for (const rg of ranges) {
                const from = n;
                for (let t = rg.start; t < rg.start + rg.count; t += 3) {
                    let all = true, top = -Infinity;
                    for (let k = 0; k < 3; k++) {
                        v.fromBufferAttribute(pos, idx[t + k]).applyMatrix4(mesh.matrixWorld);
                        top = Math.max(top, v.y - G(v.x, v.z));
                        if (!inside(v.x, v.z)) all = false;
                    }
                    if (all && top > 0.4) { changed = true; dropped++; continue; }
                    out[n++] = idx[t]; out[n++] = idx[t + 1]; out[n++] = idx[t + 2];
                }
                groups.push({ start: from, count: n - from, materialIndex: rg.materialIndex });
            }
            if (!changed) continue;
            geo.boundsTree = null;
            geo.setIndex(new THREE.BufferAttribute(out.slice(0, n), 1));
            if (geo.groups.length) { geo.clearGroups(); for (const g of groups) geo.addGroup(g.start, g.count, g.materialIndex); }
        }
        // the old building's colliders
        const grid = this.o.spatialGrid;
        if (grid && grid.cells) {
            for (let row = grid._getRow(B.z0); row <= grid._getRow(B.z1); row++) {
                for (let col = grid._getCol(B.x0); col <= grid._getCol(B.x1); col++) {
                    const cell = grid.cells[row * grid.cols + col];
                    if (!cell || !cell.staticItems) continue;
                    cell.staticItems = cell.staticItems.filter((e) => !(typeof e.id === 'string' && e.id.startsWith('building_') && insideFootprint(e.x, e.z)));
                }
            }
        }
        this.carved = dropped;
        this.pressed = pressed;
    }

    // ------------------------------------------------------------------------------------------- the world asks
    /** Near enough the store that its own collision applies. */
    covers(x, z) { return x > this.bx.x0 - 1 && x < this.bx.x1 + 1 && z > this.bx.z0 - 1 && z < this.bx.z1 + 1; }
    /** Something solid at (x, z) for a body of radius r (at height y: above the walls nothing is). */
    blocked(x, z, y = this.y0, r = 0.4, carts = false) {
        if (!this.built || y > this.y0 + 7.5) return false;
        const near = this._near(this._solidB, x, z, r + 0.5, this._tmp || (this._tmp = []));
        for (const s of near) {
            const cx = Math.max(s.x0, Math.min(x, s.x1)), cz = Math.max(s.z0, Math.min(z, s.z1));
            if ((cx - x) ** 2 + (cz - z) ** 2 < r * r) return true;
        }
        if (this._lotB && this.lotBlocked(x, z, r)) return true;
        if (this.doors && this.doors.blocked(x, z, r)) return true;   // (a sliding door that's still shut)
        return false;
    }
    lotBlocked(x, z, r = 0.4) {
        if (!this._lotB) return false;
        const near = this._near(this._lotB, x, z, r + 0.5, this._tmp2 || (this._tmp2 = []));
        for (const s of near) {
            const cx = Math.max(s.x0, Math.min(x, s.x1)), cz = Math.max(s.z0, Math.min(z, s.z1));
            if ((cx - x) ** 2 + (cz - z) ** 2 < r * r) return true;
        }
        return false;
    }
    /** The floor under (x, z): the store's (inside, in a vestibule, on the front sidewalk), else -Infinity (or the ground, `orGround`). */
    floorAt(x, z, y = 0, orGround = false) {
        if (this.built) {
            if (insideFootprint(x, z)) return this.y0;
            if (this.lot) for (const s of this.lot.sidewalk) if (x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1) return this.y0;
        }
        return orGround ? this.o.ground(x, z) : -Infinity;
    }

    // ------------------------------------------------------------------------------------------- shelves
    /**
     * What's on the shelf you're looking at: ray from `eye` along `dir` (unit) within reach. Returns { fa, product } or null.
     */
    lookAt(eye, dir) {
        if (!this.products) return null;
        let best = null, bt = WM.REACH;
        const near = this._near(this._solidB, eye.x, eye.z, WM.REACH + 1.5, this._tmp3 || (this._tmp3 = []));
        for (const s of near) {
            if (!s.kind || s.kind === 'wall' || s.kind === 'belt' || s.kind === 'kiosk' || s.kind === 'counter') continue;
            const f = this._fixtureOf(s);
            if (!f) continue;
            const t = rayBox(eye, dir, f.x0, this.y0, f.z0, f.x1, this.y0 + f.h + 0.3, f.z1);
            if (t !== null && t < bt) { bt = t; best = f; }
        }
        if (!best) return null;
        const f = best, fi = this.L.fixtures.indexOf(f);
        _hit.copy(eye).addScaledVector(dir, bt + 0.08);
        const h = _hit.y - this.y0;
        let fc = 0;
        if (f.faces.length > 1) fc = f.axis === 'x' ? (eye.z > (f.z0 + f.z1) / 2 ? f.faces.findIndex((q) => q.dir > 0) : f.faces.findIndex((q) => q.dir < 0))
            : (eye.x > (f.x0 + f.x1) / 2 ? f.faces.findIndex((q) => q.dir > 0) : f.faces.findIndex((q) => q.dir < 0));
        const face = f.faces[fc];
        if (!face) return null;
        let s;
        if (f.type === 'rack') {
            const a = Math.atan2(_hit.x - f.cx, _hit.z - f.cz);
            s = ((a + Math.PI * 2) % (Math.PI * 2)) * 0.62;
        } else s = f.axis === 'x' ? _hit.x - f.x0 : _hit.z - f.z0;
        // the shelf: the highest one at or under where you're looking
        let li = 0;
        for (let k = 0; k < face.levels.length; k++) if (face.levels[k].y <= h + 0.06) li = k;
        const lv = face.levels[li];
        const bi = lv.blocks.findIndex((b) => s >= b.s0 - 0.03 && s <= b.s1 + 0.03);
        if (bi < 0) return null;
        const list = this.products.byBlock.get(`${fi}|${fc}|${li}|${bi}`);
        if (!list) return null;
        const b = lv.blocks[bi];
        const k = Math.max(0, Math.min(list.length - 1, Math.floor((s - b.s0) / b.w)));
        // that facing, or the nearest one of this product with any left
        let fa = list[k];
        if (fa.stock <= 0) fa = list.slice().sort((p, q) => Math.abs(p.k - k) - Math.abs(q.k - k)).find((q) => q.stock > 0) || null;
        if (!fa) return { fa: null, product: PRODUCT_BY_ID.get(b.id), empty: true };
        return { fa, product: PRODUCT_BY_ID.get(fa.id) };
    }
    _fixtureOf(s) {
        if (!this._fixMap) { this._fixMap = new Map(); this.L.fixtures.forEach((f) => this._fixMap.set(`${f.x0}|${f.z0}`, f)); }
        return this._fixMap.get(`${s.x0}|${s.z0}`) || null;
    }

    /** One off a facing (it's hidden when the last goes); remembered for the stockers. */
    _takeOne(fa) {
        fa.stock--;
        if (fa.stock <= 0) { this.products.setVisible(fa, false); this.empties.push(fa); }
    }
    /** You take what you're looking at. Returns the product, or null. */
    take(eye, dir) {
        if (this._takeT > 0) return null;
        const hit = this.lookAt(eye, dir);
        if (!hit || !hit.fa) return null;
        this._takeT = WM.TAKE_GAP;
        this._takeOne(hit.fa);
        const into = this.ride ? this.ride.items : this.pushing ? this.pushing.items : this.basket;
        into.push(hit.product.id);
        this.stats.taken++;
        // (game.html's hand reaches for it: kept in the hand, or put in the cart / the scooter's basket)
        this.grab = { id: hit.product.id, n: (this.grab ? this.grab.n : 0) + 1, hands: into === this.basket };
        return hit.product;
    }
    /** The product's model, for holding it (base at y 0; `userData.h` its height). */
    heldModel(id) { const p = PRODUCT_BY_ID.get(id); return p ? productModel(p, 0.17) : null; }
    /** Someone shopping takes one from the shelf in front of their spot (walmartPeople.js). */
    takeFrom(spot) {
        if (!this.products) return null;
        const f = this.L.fixtures[spot.fi];
        const face = f && f.faces[spot.face];
        if (!face) return null;
        const li = Math.floor(Math.random() * face.levels.length);
        const lv = face.levels[li];
        const s = spot.s !== undefined ? spot.s : Math.random() * 1.5;
        const cand = lv.blocks.map((b, bi) => [b, bi]).filter(([b]) => Math.abs((b.s0 + b.s1) / 2 - s) < 1.2);
        for (const [, bi] of cand) {
            const list = this.products.byBlock.get(`${spot.fi}|${spot.face}|${li}|${bi}`);
            const fa = list && list.find((q) => q.stock > 0);
            if (fa) { this._takeOne(fa); return fa.id; }
        }
        return null;
    }
    /** A stocker fills the shelf in front of their spot back up. */
    restock(spot) {
        if (!this.products) return;
        for (let i = this.empties.length - 1; i >= 0; i--) {
            const fa = this.empties[i];
            if (Math.hypot(fa.x - spot.x, fa.z - spot.z) > 3.5) continue;
            fa.stock = 3;
            this.products.setVisible(fa, true);
            this.empties.splice(i, 1);
        }
    }
    /** Where a stocker should go next: in the aisle in front of an empty facing (or null). */
    emptySpot() {
        const fa = this.empties[Math.floor(Math.random() * this.empties.length)];
        if (!fa) return null;
        const p = nearestOpen(this.L.grid, fa.x, fa.z, 2.5);
        return p ? { x: p[0], z: p[1], look: [fa.x, fa.z], fi: fa.fi, face: fa.fc } : null;
    }

    // ------------------------------------------------------------------------------------------- you
    /** Unpaid: what's in your hands and the cart you're pushing / the scooter you're on. */
    unpaid() { return this.basket.concat(this.pushing ? this.pushing.items : [], this.ride ? this.ride.items : []); }

    /** The checkout you're standing at (a staffed lane's pay spot or a self-checkout), or null. */
    checkoutAt(x, z) {
        for (const ln of this.L.lanes) {
            if (!ln.open) continue;
            if (!ln.self && !(ln.staff && ln.staff.ped && !ln.staff.ped.isDead && ln.staff.ped.state === 'bar')) continue;
            if (ln.self ? Math.hypot(ln.kiosk.x - x, ln.kiosk.z - z) < 1.3 || Math.hypot(ln.pay.x - x, ln.pay.z - z) < 1.1 : Math.hypot(ln.pay.x - x, ln.pay.z - z) < 1.4) return ln;
            // (anywhere along the customer's side of the belt)
            if (!ln.self && x > ln.belt.x0 - 1.4 && x < ln.belt.x0 + 0.05 && z > ln.belt.z0 - 0.3 && z < ln.belt.z1 + 1.0) return ln;
        }
        return null;
    }

    /** What E does here, for the prompt: { text, act } or null. `look` is { eye, dir }. */
    prompt(pos, look, onFoot) {
        if (!this.built || !onFoot) return null;
        if (!this.ride && !insideFootprint(pos.x, pos.z) && !this.covers(pos.x, pos.z) && !this._nearLot(pos)) return null;
        // paying, taking off a shelf (from a scooter too: into its basket); else off the scooter
        const items = this.unpaid();
        // checking out: each thing onto the belt / over the scanner, then (all scanned) pay
        const co = this.checkout;
        const ln = co && (items.length || co.lane) ? this.checkoutAt(pos.x, pos.z) : null;
        if (ln && (items.length || co.lane === ln)) {
            if (items.length) {
                const p = PRODUCT_BY_ID.get(items[items.length - 1]);
                return { text: `${ln.self ? 'Scan' : 'Put on the belt:'} ${p ? p.name : 'it'} (${items.length} left)`, act: 'belt', lane: ln };
            }
            if (co.waiting()) return { text: ln.self ? 'Scanning...' : 'The cashier is scanning it...', act: null };
            const t = co.total();
            return { text: `Pay $${t.total.toFixed(2)} (${co.scanned.length} item${co.scanned.length === 1 ? '' : 's'})`, act: 'pay', lane: ln };
        }
        // Customer Service, the Vision Center, the Pharmacy
        if (!this.ride && this.services) { const sv = this.services.prompt(pos); if (sv) return sv; }
        if (!this.ride && this.fresh) { const fr = this.fresh.prompt(pos, look); if (fr) return fr; }
        if (!this.ride && this.guns) { const gn = this.guns.prompt(pos); if (gn) return gn; }
        if (!this.ride && this.subway && this.subway.at(pos.x, pos.z)) {
            const st = this.subway.stage;
            if (this.subway.closed) return { text: 'Subway is closed', act: null };
            return { text: !st ? 'Order at Subway' : st === 'combo' ? 'No thanks' : st === 'build' ? 'That\x27s it' : '(point and click)', act: 'subway' };
        }
        if (look && insideFootprint(pos.x, pos.z)) {
            const hit = this.lookAt(look.eye, look.dir);
            if (hit && hit.product) return hit.fa ? { text: `Take ${hit.product.name}  $${hit.product.price.toFixed(2)}`, act: 'take' } : { text: `${hit.product.name}: out of stock`, act: null };
        }
        if (this.ride) return { text: `Get off the scooter${items.length ? ` (${items.length} in the basket)` : ''}`, act: 'unride' };
        if (this.pushing) return { text: 'Let go of the cart', act: 'release' };
        const fx = look ? look.dir.x : 0, fz = look ? look.dir.z : 1, fl = Math.hypot(fx, fz) || 1;
        const sc = this.scooters.near(pos.x, pos.z);
        if (sc) return { text: 'Ride the scooter', act: 'ride', scooter: sc };
        const cart = this.carts.near(pos.x, pos.z, fx / fl, fz / fl);
        if (cart) return { text: cart.items.length ? `Take the cart (${cart.items.length} in it)` : 'Take a cart', act: 'cart', cart };
        return null;
    }
    _nearLot(pos) { return pos.x > LOT.x0 && pos.x < LOT.x1 && pos.z > LOT.z0 && pos.z < LOT.z1; }

    /** E: does what the prompt said. Returns true if it did something. */
    interact(pos, look, onFoot, yaw) {
        const pr = this.prompt(pos, look, onFoot);
        if (!pr || !pr.act) return !!pr;
        if (pr.act === 'take') {
            const p = this.take(look.eye, look.dir);
            if (p) this._sound('pick');
            return true;
        }
        if (pr.act === 'belt') {
            // the last thing in: off the scooter's basket / out of the cart / out of your hands, your hand bringing it over
            const from = this.ride ? this.ride.items : this.pushing ? this.pushing.items : this.basket;
            const id = from.pop();
            if (id) { this.checkout.put(pr.lane, id); this.grab = { id, n: (this.grab ? this.grab.n : 0) + 1, hands: false }; }
            return true;
        }
        if (pr.act === 'pay') { this.pay(pr.lane); return true; }
        if (pr.act === 'svc') return this.services.interact(pr);
        if (pr.act === 'guns') return this.guns.interact(pr);
        if (pr.act === 'subway') { if (this.subway.stage) this.subway.done(); else this.subway.start(); return true; }
        if (pr.act === 'release') { this.pushing.by = null; this.pushing.vx = this.pushing.vz = 0; this.pushing = null; return true; }
        if (pr.act === 'cart') {
            pr.cart.by = 'player';
            this.pushing = pr.cart;
            // into your hands' basket stuff goes into it
            if (this.basket.length) { pr.cart.items.push(...this.basket); this.basket.length = 0; }
            return true;
        }
        if (pr.act === 'ride') { this.startRide(pr.scooter); return true; }
        if (pr.act === 'unride') { this.stopRide(); return true; }
        return false;
    }

    /** Paying at a lane: the cashier (or the kiosk) rings it up, the wallet's charged, it all goes in the inventory. */
    pay(ln) {
        const co = this.checkout;
        const items = co && co.lane === ln ? co.scanned.map((q) => q.id) : this.unpaid();
        if (!items.length) return;
        const t = ringUp(items);
        const w = this.hooks.wallet;
        const speaker = ln.self ? null : ln.staff && ln.staff.ped;
        const P = this.people;
        if (w && w.balance < t.total) {
            if (speaker) this.say(speaker, P.line('declined'), true, 5, true);
            else this.hooks.toast && this.hooks.toast('Card declined. (Self-checkout: "Please seek assistance.")', 3000);
            this._sound('declined');
            return;
        }
        if (w) w.charge(t.total, 'Walmart');
        const pick = PRODUCT_BY_ID.get(items[Math.floor(Math.random() * items.length)]);
        const fill = { total: `$${t.total.toFixed(2)}`, item: pick ? pick.name : 'stuff' };
        if (speaker) this.say(speaker, P.line('cashier', fill), true, 6, true);
        else this.hooks.toast && this.hooks.toast(P.line('kiosk', fill), 3000);
        this._sound('scan', co && co.lane === ln ? 1 : Math.min(12, items.length));
        const left = this.hooks.give ? this.hooks.give(items) : 0;
        if (co && co.lane === ln) co.clear();    // (what's still in the cart stays unpaid in it)
        else {
            this.basket.length = 0;
            if (this.pushing) this.pushing.items.length = 0;
            if (this.ride) this.ride.items.length = 0;
        }
        this.stats.paid += items.length;
        if (this.hooks.toast) this.hooks.toast(`Paid $${t.total.toFixed(2)} (tax $${t.tax.toFixed(2)})${left ? `: no room for ${left} of it` : ''}`, 3500);
    }

    startRide(s) {
        this.ride = s;
        s.by = 'player';
        s.speed = 0;
        if (this.pushing) { this.pushing.by = null; this.pushing = null; }
        if (this.basket.length) { s.items.push(...this.basket); this.basket.length = 0; }
        if (this.hooks.onRide) this.hooks.onRide(s);
    }
    stopRide() {
        const s = this.ride;
        if (!s) return;
        this.ride = null;
        s.by = null;
        s.speed = 0;
        // what's in its basket comes with you (in your hands)
        this.basket.push(...s.items);
        s.items.length = 0;
        if (this.hooks.onUnride) this.hooks.onUnride(s);
    }
    /** One step on the scooter: returns { x, z, yaw, moved }. */
    rideStep(dt, fwd, turn) {
        const s = this.ride;
        if (!s) return null;
        this.scooters.drive(s, dt, fwd, turn, WM.PLAYER_SCOOTER);
        if (s.speed < -0.1) { this._beepT = (this._beepT || 0) - dt; if (this._beepT <= 0) { this._beepT = 0.55; this._sound('beep'); } }
        return { x: s.x, z: s.z, yaw: s.yaw };
    }

    /** After you've moved (on foot): your cart rolls ahead of you; if it can't, you can't either (returns false). */
    playerMoved(pos, yaw, dt) {
        if (!this.pushing) return true;
        return this.carts.pushTo(this.pushing, pos.x, pos.z, yaw, dt);
    }

    /** Someone says something: a bubble, and their voice (TTS). `toYou` lines (talk, greeting, the till, theft) always get said
     * out loud (they cut in); the rest only near you when nobody else is talking. */
    say(ped, text, staff = true, secs = 4, toYou = false) {
        if (!ped || !text) return;
        if (this.hooks.say) this.hooks.say(ped, text, secs);
        if (this.hooks.speak && (staff || Math.random() < 0.5)) this.hooks.speak(ped, text, toYou);
    }

    /** E on a worker: they tell you what they think of their job. True if there was one. */
    talk(pos, text = null) {
        if (!this.people || !this.people.active) return false;
        const p = this.people.nearestStaff(pos.x, pos.z, 3.2);
        if (!p) return false;
        const keys = Object.keys(DEPTS);
        const d = DEPTS[keys[Math.floor(Math.random() * keys.length)]].name;
        // (`text`: something about the state you're in, said instead)
        this.say(p.ped, text || this.people.line('talk', { dept: d }), true, 5, true);
        p.ped.ai.yaw = Math.atan2(pos.x - p.ped.position.x, pos.z - p.ped.position.z);
        p.ped.mesh.rotation.set(0, p.ped.ai.yaw, 0);
        return true;
    }

    /** Something violent happened at (x, z): if it's in the store, everyone runs (and the staff say so). */
    trouble(x, z) {
        if (!this.people || !this.people.active) return;
        if (!this.covers(x, z) && Math.hypot(x - (this.bx.x0 + this.bx.x1) / 2, z - (this.bx.z0 + this.bx.z1) / 2) > 140) return;
        this.people.panicAll();
    }

    // ------------------------------------------------------------------------------------------- each frame
    /** ctx: { player: { x, y, z }, eye: Vector3, onFoot, nav } */
    update(dt, ctx) {
        if (!this.built) return;
        const pl = ctx.player;
        this._takeT = Math.max(0, this._takeT - dt);
        const cx = Math.max(this.bx.x0, Math.min(pl.x, this.bx.x1)), cz = Math.max(this.bx.z0, Math.min(pl.z, this.bx.z1));
        const dist = Math.hypot(pl.x - cx, pl.z - cz);
        if (dist < WM.NEAR) this.buildInterior();
        if (!this.lot && ctx.nav) this.buildLot(ctx.nav);
        if (this.interior) {
            this.interior.visible = dist < WM.NEAR;
            this._cullT = (this._cullT || 0) - dt;
            if (this._cullT <= 0 && this.interior.visible) { this._cullT = 0.4; this.products.cull(ctx.eye, insideFootprint(pl.x, pl.z) ? 70 : 45); }
            // (things added to the inside since: store-lit too)
            if (this.interior.visible && (this._lightT = (this._lightT || 0) - dt) <= 0) { this._lightT = 2; this._storeLight(); }
        }
        // people while you're in or near it
        if (this.people) {
            if (dist < WM.PEOPLE_NEAR && this.interiorBuilt) this.people.start();
            else if (dist > WM.PEOPLE_NEAR + 40) this.people.stop();
            this.people.update(dt, pl);
        }
        // the sliding doors open for you and for the store's people; Walmart Radio in the store and over the lot
        {
            const bodies = this._bodies || (this._bodies = []);
            bodies.length = 0;
            bodies.push(pl);
            if (this.people && this.people.active) for (const p of this.people.list) if (p.ped && !p.ped.isDead) bodies.push(p.ped.position);
            if (dist < 30) this.doors.update(dt, bodies);
            const where = insideFootprint(pl.x, pl.z) ? 'in' : this._nearLot(pl) || dist < 25 ? 'lot' : null;
            this.radio.update(dt, where);
            // every ten real minutes (on the clock's :00, :10, ...): the top of the hour, if you're where you'd hear it.
            // Switched off (TOP.AUTO): it's only set off by hand now, __WALMART__.topOfHour()
            if (TOP.AUTO) {
                const slot = Math.floor(Date.now() / TOP.EVERY);
                if (this._slot === undefined) this._slot = slot;
                if (slot !== this._slot && where) this._slot = this.topOfHour(where) ? slot : this._slot;
                else if (slot !== this._slot) this._slot = slot;
            }
            if (this.quake) this._quakeStep(dt, pl);
        }
        // carts: loose ones roll (and get shoved by you), the drawing
        const onFoot = ctx.onFoot && !this.ride;
        if (this.subway) this.subway.update(dt, ctx);
        if (this.checkout) this.checkout.update(dt, pl);
        if (this.services) this.services.update(dt, ctx);
        if (this.fresh) this.fresh.update(dt, ctx);
        if (this.guns) this.guns.update(dt, ctx);
        this.carts.update(dt, onFoot && !this.pushing && dist < 40 ? pl : null);
        if (this.pushing && !ctx.onFoot) { this.pushing.by = null; this.pushing = null; }
        if (dist < WM.FAR) this.carts.draw(ctx.eye);
        else { for (const m of this.carts.meshes) m.count = 0; this.carts.items.count = 0; }
        // the doors: greeted coming in, the alarm going out with anything unpaid
        const wasInside = this.inside;
        this.inside = insideFootprint(pl.x, pl.z);
        if (this.inside && !wasInside && this.people && this.people.active) {
            const g = this.people.nearestStaff(pl.x, pl.z, 14);
            if (g && g.role === 'greeter') this.say(g.ped, this.people.line('greet'), true, 4, true);
        }
        if (!this.inside && wasInside) {
            const items = this.unpaid();
            if (items.length) this._stolen(items, pl);
            else if (this.people && this.people.active) {
                const g = this.people.nearestStaff(pl.x, pl.z, 14);
                if (g && g.role === 'greeter' && Math.random() < 0.6) this.say(g.ped, this.people.line('bye'), true, 4, true);
            }
        }
    }

    // ------------------------------------------------------------------------------------------- the top of the hour
    /** WalmartTopOfHour, blown out over every speaker (game.html plays it: hooks.blast): the store shakes, things fall off
     * the shelves, everyone screams, cries and swears. True if it started (false: not decoded yet, try again). */
    topOfHour(where = 'in') {
        if (this.quake) return true;
        const dur = this.hooks.blast ? this.hooks.blast(where) : 0;
        if (!dur) return false;
        this.radio.hold(dur + 0.5);
        this.quake = { t: 0, dur, where, falling: [], said: 0 };
        if (this.people && this.people.active) for (const p of this.people.list) p.quakeT = Math.random() * 1.5;
        return true;
    }
    _quakeStep(dt, pl) {
        const q = this.quake;
        q.t += dt;
        const on = q.t < q.dur, k = on ? Math.min(1, q.t / 1.5) * (q.t > q.dur - 1.5 ? (q.dur - q.t) / 1.5 : 1) : 0;
        // things shaken off the shelves near you
        if (on && this.products && q.where === 'in') {
            q.drop = (q.drop || 0) + dt * TOP.FALL_RATE * k;
            while (q.drop >= 1) {
                q.drop -= 1;
                const fa = this._randomFacingNear(pl.x, pl.z, TOP.FALL_NEAR);
                if (fa) this._knockOff(fa);
            }
        }
        for (let i = q.falling.length - 1; i >= 0; i--) {
            const f = q.falling[i];
            if (f.rest) continue;
            f.vy -= 9.8 * dt;
            f.m.position.x += f.vx * dt; f.m.position.y += f.vy * dt; f.m.position.z += f.vz * dt;
            f.m.rotation.x += f.wx * dt; f.m.rotation.z += f.wz * dt;
            if (f.m.position.y <= this.y0 + 0.01) {
                f.m.position.y = this.y0 + 0.01;
                if (Math.abs(f.vy) < 1.2) { f.rest = true; f.m.rotation.x = Math.round(f.m.rotation.x / (Math.PI / 2)) * Math.PI / 2; f.m.rotation.z = Math.round(f.m.rotation.z / (Math.PI / 2)) * Math.PI / 2; }
                f.vy *= -0.3; f.vx *= 0.5; f.vz *= 0.5; f.wx *= 0.4; f.wz *= 0.4;
            }
        }
        // people: down on the floor or hands over their heads, screaming, crying, swearing
        const P = this.people, peds = this.o.pedestrians;
        if (on && P && P.active) {
            for (const p of P.list) {
                if (!p.ped || p.ped.isDead || p.ped.state !== 'bar') continue;
                if ((p.quakeT -= dt) > 0) continue;
                p.quakeT = 1.2 + Math.random() * 2.5;
                if (peds && peds.emote) peds.emote(p.ped, ['handsHead', 'duck', 'coverMouth', 'handsHead'][Math.floor(Math.random() * 4)], p.quakeT + 0.3);
                if (Math.random() < 0.45) this.say(p.ped, TOP_LINES[Math.floor(Math.random() * TOP_LINES.length)], false, 2.5, false);
                if (Math.random() < 0.35 && this.hooks.scream) this.hooks.scream(p.ped.position);
            }
        }
        if (!on && q.t > q.dur + 0.1 && !q.over) {
            q.over = true;
            if (this.hooks.blastOver) this.hooks.blastOver(q.where);
            if (P && P.active) for (const p of P.list) if (p.ped && !p.ped.isDead && Math.random() < 0.4 && p.ped.state === 'bar') this.say(p.ped, AFTER_LINES[Math.floor(Math.random() * AFTER_LINES.length)], false, 4, false);
        }
        // (what fell stays on the floor a while, then it's gone: the facings are empty for the stockers)
        if (q.over && q.t > q.dur + TOP.LITTER) { for (const f of q.falling) { f.m.parent && f.m.parent.remove(f.m); f.m.geometry.dispose(); } this.quake = null; }
    }
    _randomFacingNear(x, z, r) {
        const F = this.products.facings;
        for (let n = 0; n < 40; n++) {
            const fa = F[Math.floor(Math.random() * F.length)];
            if (fa.stock > 0 && Math.abs(fa.x - x) < r && Math.abs(fa.z - z) < r) return fa;
        }
        return null;
    }
    _knockOff(fa) {
        const p = PRODUCT_BY_ID.get(fa.id);
        if (!p || this.quake.falling.length >= TOP.MAX_FALLING) return;
        fa.stock = 0;
        this.products.setVisible(fa, false);
        this.empties.push(fa);
        const f = this.L.fixtures[fa.fi];
        const cx = f ? (f.x0 + f.x1) / 2 : fa.x, cz = f ? (f.z0 + f.z1) / 2 : fa.z;
        let dx = fa.x - cx, dz = fa.z - cz;
        if (f && f.axis === 'x') dx = 0; else if (f) dz = 0;
        const l = Math.hypot(dx, dz) || 1, sp = 0.8 + Math.random() * 1.6;
        const m = productModel(p, 0.6);
        m.position.set(fa.x, fa.y + 0.02, fa.z);
        this.interior.add(m);
        this.quake.falling.push({ m, vx: dx / l * sp + (Math.random() - 0.5) * 0.6, vy: Math.random() * 1.5, vz: dz / l * sp + (Math.random() - 0.5) * 0.6,
            wx: (Math.random() - 0.5) * 9, wz: (Math.random() - 0.5) * 9, rest: false });
    }

    _stolen(items, pl) {
        this._sound('alarm');
        const g = this.people && this.people.nearestStaff(pl.x, pl.z, 25);
        if (g) this.say(g.ped, this.people.line('stolen'), true, 5, true);
        const left = this.hooks.give ? this.hooks.give(items) : 0;
        this.basket.length = 0;
        if (this.pushing) this.pushing.items.length = 0;
        if (this.ride) this.ride.items.length = 0;
        this.stats.stolen += items.length;
        const t = ringUp(items);
        if (this.hooks.toast) this.hooks.toast(`The alarm goes off. You walked out with $${t.total.toFixed(2)} of stuff${left ? ` (no room for ${left})` : ''}.`, 4000);
        if (this.hooks.crime) this.hooks.crime('shoplifting', { x: pl.x, y: pl.y, z: pl.z });
    }

    // ------------------------------------------------------------------------------------------- sound (synthesized)
    _sound(kind, n = 1) {
        const ac = this.hooks.audio && this.hooks.audio();
        if (!ac) return;
        try {
            const t = ac.currentTime + 0.01;
            const tone = (f, at, len, vol = 0.12, type = 'square') => {
                const o = ac.createOscillator(), g = ac.createGain();
                o.type = type;
                o.frequency.value = f;
                g.gain.setValueAtTime(0.0001, at);
                g.gain.exponentialRampToValueAtTime(vol, at + 0.01);
                g.gain.exponentialRampToValueAtTime(0.0001, at + len);
                o.connect(g).connect(ac.destination);
                o.start(at);
                o.stop(at + len + 0.02);
            };
            if (kind === 'beep') tone(1400, t, 0.28, 0.08);
            else if (kind === 'pick') tone(520, t, 0.06, 0.05, 'triangle');
            else if (kind === 'scan') for (let i = 0; i < n; i++) tone(1850, t + i * 0.22, 0.08, 0.07);
            else if (kind === 'declined') { tone(400, t, 0.25, 0.1); tone(300, t + 0.28, 0.35, 0.1); }
            else if (kind === 'alarm') for (let i = 0; i < 10; i++) tone(i % 2 ? 1100 : 880, t + i * 0.25, 0.22, 0.14);
        } catch (e) { /* no audio */ }
    }

    /** For the debug handle. */
    statsNow() {
        return {
            built: this.built, interior: this.interiorBuilt, buildMs: this.buildMs, y0: +this.y0.toFixed(2), carved: this.carved,
            fixtures: this.L.fixtures.length, facings: this.products ? this.products.facings.length : 0, empties: this.empties.length,
            carts: this.carts ? this.carts.list.length : 0, people: this.people ? this.people.list.length : 0,
            lot: this.lot ? { stalls: this.lot.stalls.length, rows: this.lot.rows.length, poles: this.lot.poles.length, corrals: this.lot.corrals.length } : null,
            basket: this.unpaid().length, ...this.stats,
        };
    }
}

/** Ray (origin o, unit dir d) against a box: the distance in, or null. */
function rayBox(o, d, x0, y0, z0, x1, y1, z1) {
    let t0 = 0, t1 = Infinity;
    for (const [oo, dd, a, b] of [[o.x, d.x, x0, x1], [o.y, d.y, y0, y1], [o.z, d.z, z0, z1]]) {
        if (Math.abs(dd) < 1e-9) { if (oo < a || oo > b) return null; continue; }
        let ta = (a - oo) / dd, tb = (b - oo) / dd;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
        if (t0 > t1) return null;
    }
    return t0;
}

export { insideFootprint, STORE, GARDEN, gridOpen, CART };
