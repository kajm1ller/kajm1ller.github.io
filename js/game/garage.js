/**
 * js/game/garage.js
 *
 * Kaj's garage: the west wing of 1473 Brookwood Dr (the spawn house), where a car is worked on by hand.
 *
 * The room: a concrete floor, block walls, strip lights (unlit materials with the shading baked in, like the house's
 * rooms), a roll-up door (the switch by it: E), a two-post lift (the button on its post: E raises the car 1.75 m so you
 * can walk under it), a workbench with a laptop (E: the parts website, garageShop.js), a parts shelf (E: take a part
 * from your stock into your hands, or put the one you hold back), jugs of oil / coolant / brake fluid and a jerry can,
 * boxes on the floor when a delivery comes (E: unpack them onto the shelf).
 *
 * The car in the bay (whatever's parked inside, or the project car the save keeps there) gets a carSim.js build
 * (`vehicle.mech`, which vehicle.js runs while you drive it) and its insides drawn by carBay.js. You work on it in
 * first person, looking at things:
 *   - the bonnet: E opens / shuts it (hinged, the engine bay under it)
 *   - a part: hold the left button to undo its bolts (a ratchet in your hand turns on each one in turn), and once
 *     they're all out the next pull takes it out (it comes up to you and onto the shelf); hold the right button to do
 *     the bolts of a fitted part up; scroll to turn what can be set there (the carburettor's mixture screw, the
 *     distributor, the wastegate, a tunable ECU, the brake bias, the tyre valves, camber, damping...), R for the next
 *     setting there; a part has to have what covers it taken off first
 *   - a part you're holding: aim at where it goes (a see-through copy shows) and click to put it in, then do it up
 *   - the caps: E pours in oil / coolant / brake fluid from the shelf's jugs, the filler takes the jerry can, the
 *     dipstick shows the oil; an electric car's port charges it while it's in here
 * The car drives out with whatever you did to it.
 *
 * Saved in localStorage `kajsim.garage.v1`: the car in the garage (model, colour, build), your parts and fluids,
 * orders on their way. Debug handle __GARAGE__ (game.html).
 */
import * as THREE from 'three';
import { CarBuild, ADJUST } from './carSim.js';
import { CarBay } from './carBay.js';
import { PART, SLOT, SLOTS, fits, CONSUMABLES } from './carParts.js';
import { buildHoldingHand } from './vmArms.js';
import { GarageShop } from './garageShop.js';

export const GARAGE = Object.freeze({
    HEIGHT: 2.7,
    LIFT_H: 1.75,
    REACH: 2.8,
    BOLT_TIME: 0.3,           // s per bolt
    DELIVERY_S: 45,           // s from ordering to the box at the door
    PROJECT: { model: 'classic', color: 0x7a2a22, wear: 0.62 },
    SAVE_KEY: 'kajsim.garage.v1'
});

const _ray = new THREE.Raycaster(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);

/** The garage's box from the house's footprint ring: its west wing (the part well west of the rest). */
export function garageBox(ring) {
    // the house's west wall (its two westernmost corners) is the wing's side: it gives the wing's depth; the wing's back
    // wall runs east from there to the corner where the house steps back
    const byX = ring.slice().sort((a, b) => a[0] - b[0]);
    const [a, b] = byX;
    const minX = Math.min(a[0], b[0]), z0 = Math.min(a[1], b[1]), z1 = Math.max(a[1], b[1]);
    let x1 = minX + 3.5;
    for (const [x, z] of ring) if (Math.abs(z - z0) < 0.45 && x > x1 && x < minX + 8) x1 = x;
    const box = { x0: minX + 0.2, x1: x1 - 0.2, z0: z0 + 0.2, z1: z1 - 0.15 };
    // the door: 3.1 m wide in the front (street) wall, near its west end where the driveway comes in
    box.doorX0 = box.x0 + 0.2; box.doorX1 = box.doorX0 + 3.1;
    box.cx = (box.doorX0 + box.doorX1) / 2;
    box.cz = (box.z0 + box.z1) / 2 - 0.2;
    return box;
}

export class Garage {
    constructor({ scene, camera, renderer, spatialGrid, groundY, wallet, hooks = {} }) {
        this.scene = scene;
        this.camera = camera;
        this.renderer = renderer;
        this.grid = spatialGrid;
        this.groundY = groundY;
        this.wallet = wallet;
        this.hooks = hooks;
        if (renderer) renderer.localClippingEnabled = true;   // (the bonnet's cut-away)
        this.built = false;
        this.car = null;
        this.bay = null;
        this.hoodK = 0; this.hoodT = 0;
        this.lift = 0; this.liftT = 0;
        this.doorK = 1; this.doorT = 1;   // (open: the car can drive in)
        this.held = null;          // { inst, mesh }
        this.hover = null;
        this.job = null;
        this.anims = [];
        this.stock = [];           // parts you have: { id, cond }
        this.cons = { oil: 1, coolant: 1, brakeFluid: 1, fuel: 1 };
        this.orders = [];          // { items: [{ id } | { cons }], due } (Date.now ms)
        this.boxes = [];           // delivered: { items, mesh }
        this.adjIdx = 0;
        this.charging = false;
        this._dirty = false;
        this._saveT = 0;
        this.project = null;
        this.shop = new GarageShop(this);
        this._hud();
    }

    // ------------------------------------------------------------------------------------------- the room -----
    /** Builds the room in the house's garage wing (footprint ring, floor height). Returns the shell gap to leave open. */
    build(ring, floorY) {
        if (this.built) return this.gap;
        this.built = true;
        const G = this.box = garageBox(ring);
        // the ground isn't level in here (cars and you stand on it): the floor follows it; walls go down to its lowest
        // point and the ceiling sits over its highest
        const gy = (x, z) => this.groundY(x, z);
        let gMin = Infinity, gMax = -Infinity;
        for (let z = G.z0; z <= G.z1 + 0.01; z += 0.5) for (let x = G.x0; x <= G.x1 + 0.01; x += 0.5) { const y = gy(x, z); gMin = Math.min(gMin, y); gMax = Math.max(gMax, y); }
        if (!Number.isFinite(gMin)) { gMin = gMax = floorY; }
        this.floor = gMax;
        this.gy = gy;
        const H = GARAGE.HEIGHT, F = gMax, W0 = gMin - 0.06;
        const root = this.root = new THREE.Group();
        root.name = 'garage';
        const pos = [], col = [];
        const C = (h) => new THREE.Color(h);
        const quad = (a, b, c, d, color, shade = [1, 1, 1, 1]) => {
            for (const [p, s] of [[a, shade[0]], [b, shade[1]], [c, shade[2]], [a, shade[0]], [c, shade[2]], [d, shade[3]]]) { pos.push(...p); col.push(color.r * s, color.g * s, color.b * s); }
        };
        const boxQ = (x0, x1, y0, y1, z0, z1, color) => {
            quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color);                       // top
            quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, [0.8, 0.8, 0.9, 0.9]);  // +z
            quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, [0.8, 0.8, 0.9, 0.9]);  // -z
            quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, [0.72, 0.72, 0.82, 0.82]);
            quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, [0.72, 0.72, 0.82, 0.82]);
        };
        const conc = C(0x9a9890), wall = C(0xd9d6cc), ceil = C(0xe8e6df), dark = C(0x3a3b3e), wood = C(0x8a6a44), red = C(0xa52a24), steel = C(0x8d9399), yellow = C(0xe0b21e);
        // floor, walls (seen from inside), ceiling
        {
            const nx = Math.max(2, Math.ceil((G.x1 - G.x0) / 0.5)), nz = Math.max(2, Math.ceil((G.z1 - G.z0) / 0.5));
            const P = (i, j) => { const x = G.x0 + (G.x1 - G.x0) * i / nx, z = G.z0 + (G.z1 - G.z0) * j / nz; return [x, gy(x, z) + 0.015, z]; };
            for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
                const sh = 0.9 + 0.08 * Math.sin(i * 1.7 + j * 2.3);
                quad(P(i, j + 1), P(i + 1, j + 1), P(i + 1, j), P(i, j), conc, [sh, sh, sh, sh]);
            }
        }
        quad([G.x0, F + H, G.z0], [G.x1, F + H, G.z0], [G.x1, F + H, G.z1], [G.x0, F + H, G.z1], ceil, [0.85, 0.85, 0.85, 0.85]);
        quad([G.x0, W0, G.z0], [G.x1, W0, G.z0], [G.x1, F + H, G.z0], [G.x0, F + H, G.z0], wall, [0.8, 0.8, 1, 1]);            // back
        quad([G.x0, W0, G.z1], [G.x0, W0, G.z0], [G.x0, F + H, G.z0], [G.x0, F + H, G.z1], wall, [0.75, 0.75, 0.95, 0.95]);     // west
        quad([G.x1, W0, G.z0], [G.x1, W0, G.z1], [G.x1, F + H, G.z1], [G.x1, F + H, G.z0], wall, [0.75, 0.75, 0.95, 0.95]);     // east
        // the front wall either side of the door, and over it
        const Fd = gy(G.cx, G.z1), dTop = Fd + 2.35;
        this.doorFloor = Fd;
        quad([G.x1, W0, G.z1], [G.doorX1, W0, G.z1], [G.doorX1, F + H, G.z1], [G.x1, F + H, G.z1], wall);
        quad([G.doorX0, W0, G.z1], [G.x0, W0, G.z1], [G.x0, F + H, G.z1], [G.doorX0, F + H, G.z1], wall);
        quad([G.doorX1, dTop, G.z1], [G.doorX0, dTop, G.z1], [G.doorX0, F + H, G.z1], [G.doorX1, F + H, G.z1], wall);
        // oil stains, a drain, the lift's yellow floor lines
        for (const [dx, dz, r] of [[0.3, -0.6, 0.35], [-0.4, 0.4, 0.22], [0.1, 1.1, 0.18]]) {
            const cx = G.cx + dx, cz = G.cz + dz, y = gy(cx, cz) + 0.03;
            for (let i = 0; i < 10; i++) { const a0 = i / 10 * Math.PI * 2, a1 = (i + 1) / 10 * Math.PI * 2; quad([cx, y, cz], [cx + Math.cos(a1) * r, y, cz + Math.sin(a1) * r], [cx + Math.cos(a0) * r, y, cz + Math.sin(a0) * r], [cx, y, cz], C(0x5c5a55)); }
        }
        void yellow;
        // strip lights
        for (const dz of [-1.8, 0, 1.8]) boxQ(G.cx - 0.7, G.cx + 0.7, F + H - 0.06, F + H - 0.01, G.cz + dz - 0.08, G.cz + dz + 0.08, C(0xffffff));
        // the lift: two posts and their arms (the arms move: separate)
        this.liftPosts = [];
        for (const s of [-1, 1]) {
            const x = G.cx + s * 1.6, Fp = gy(x, G.cz);
            boxQ(x - 0.14, x + 0.14, Fp - 0.05, Fp + 2.55, G.cz - 0.18, G.cz + 0.18, red);
            boxQ(x - 0.22, x + 0.22, Fp - 0.05, Fp + 0.05, G.cz - 0.3, G.cz + 0.3, dark);
            this.liftPosts.push(x);
            this._solid(x - 0.15, G.cz - 0.2, x + 0.15, G.cz + 0.2);
        }
        // the lift's button box on the west post, the door switch by the door
        const bx = G.cx - 1.6 + 0.16, Fb0 = gy(bx, G.cz);
        boxQ(bx, bx + 0.06, Fb0 + 1.1, Fb0 + 1.32, G.cz + 0.2, G.cz + 0.32, C(0x222222));
        this.liftButton = this._hot(new THREE.BoxGeometry(0.1, 0.26, 0.16), bx + 0.04, Fb0 + 1.21, G.cz + 0.26, { lift: true });
        const sx = G.doorX1 + 0.25, Fs0 = gy(sx, G.z1);
        boxQ(sx - 0.05, sx + 0.05, Fs0 + 1.15, Fs0 + 1.32, G.z1 - 0.04, G.z1, C(0xeeeeee));
        this.doorSwitch = this._hot(new THREE.BoxGeometry(0.14, 0.22, 0.1), sx, Fs0 + 1.235, G.z1 - 0.05, { door: true });
        // workbench and the laptop along the east wall, the parts shelf along the back wall
        const wx0 = G.x1 - 0.7, wz0 = G.cz - 1.4, wz1 = G.cz + 0.6, Fb = gy(wx0, (wz0 + wz1) / 2);
        boxQ(wx0, G.x1, Fb + 0.88, Fb + 0.94, wz0, wz1, wood);
        for (const z of [wz0 + 0.05, wz1 - 0.1]) boxQ(wx0 + 0.05, wx0 + 0.12, Fb - 0.1, Fb + 0.88, z, z + 0.05, steel);
        boxQ(G.x1 - 0.04, G.x1, Fb + 1.1, Fb + 2.0, wz0, wz1, C(0xb08a5a));                                           // pegboard
        for (let i = 0; i < 9; i++) boxQ(G.x1 - 0.08, G.x1 - 0.04, Fb + 1.3 + (i % 3) * 0.22, Fb + 1.36 + (i % 3) * 0.22, wz0 + 0.2 + Math.floor(i / 3) * 0.6, wz0 + 0.5 + Math.floor(i / 3) * 0.6, i % 2 ? red : steel);
        this._solid(wx0, wz0, G.x1, wz1);
        // the laptop (its screen is a canvas)
        const lx = wx0 + 0.3, lz = (wz0 + wz1) / 2 + 0.3;
        boxQ(lx - 0.17, lx + 0.17, Fb + 0.94, Fb + 0.96, lz - 0.12, lz + 0.12, C(0x2a2b2e));
        const scr = document.createElement('canvas'); scr.width = 256; scr.height = 160;
        const g = scr.getContext('2d');
        g.fillStyle = '#0f3d2e'; g.fillRect(0, 0, 256, 160); g.fillStyle = '#ffd34d'; g.font = 'bold 26px Arial'; g.fillText('PartsHound', 20, 50);
        g.fillStyle = '#e8f5ee'; g.font = '15px Arial'; g.fillText('Car parts, delivered', 20, 80); g.fillText('to your garage.', 20, 100); g.fillStyle = '#9fd3b8'; g.fillText('(E) Open the shop', 20, 140);
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(scr) }));
        screen.position.set(lx + 0.1, Fb + 1.06, lz); screen.rotation.y = -Math.PI / 2; screen.rotation.x = 0; screen.rotateX(-0.25);
        screen.userData = { laptop: true };
        root.add(screen);
        this.laptop = screen;
        // the parts shelf: a steel rack along the back wall, behind the car
        const sx0 = G.x0 + 0.3, sx1 = Math.min(G.x1 - 0.8, sx0 + 2.6), sz0 = G.z0, sz1 = G.z0 + 0.45, Fsh = gy((sx0 + sx1) / 2, (sz0 + sz1) / 2);
        if (sx1 > sx0 + 0.6) {
            for (const y of [0.1, 0.6, 1.1, 1.6]) boxQ(sx0, sx1, Fsh + y, Fsh + y + 0.03, sz0, sz1, steel);
            for (const x of [sx0, sx1 - 0.04]) for (const z of [sz0, sz1 - 0.04]) boxQ(x, x + 0.04, Fsh - 0.1, Fsh + 1.9, z, z + 0.04, steel);
            this._solid(sx0, sz0, sx1, sz1);
        }
        this.shelf = this._hot(new THREE.BoxGeometry(Math.max(0.6, sx1 - sx0), 1.6, 0.5), (sx0 + sx1) / 2, Fsh + 0.9, (sz0 + sz1) / 2, { shelf: true });
        this.shelfAt = { x0: sx0, x1: sx1, z: sz0 + 0.25 };
        // jugs on the bench (they show while you have some)
        this.jugs = {};
        const jugMat = { oil: 0xd8b02a, coolant: 0x3fbf6a, brakeFluid: 0xe9e2c8, fuel: 0xc0302a };
        let jz = wz0 + 0.15;
        for (const k of ['oil', 'coolant', 'brakeFluid', 'fuel']) {
            const m = new THREE.Mesh(k === 'fuel' ? new THREE.BoxGeometry(0.18, 0.32, 0.26) : new THREE.BoxGeometry(0.12, 0.24, 0.16), new THREE.MeshLambertMaterial({ color: jugMat[k] }));
            m.position.set(k === 'fuel' ? G.x1 - 0.5 : wx0 + 0.15, k === 'fuel' ? gy(G.x1 - 0.5, wz1 + 0.35) + 0.16 : Fb + 1.06, k === 'fuel' ? wz1 + 0.35 : jz);
            jz += 0.2;
            root.add(m);
            this.jugs[k] = m;
        }
        // the roll-up door: a panel that slides up under the ceiling
        const dg = new THREE.BoxGeometry(G.doorX1 - G.doorX0, 2.35, 0.05);
        const dc = document.createElement('canvas'); dc.width = 64; dc.height = 128;
        const dg2 = dc.getContext('2d'); dg2.fillStyle = '#ecece6'; dg2.fillRect(0, 0, 64, 128); dg2.fillStyle = '#c9c9c2'; for (let i = 0; i < 8; i++) dg2.fillRect(0, i * 16 + 13, 64, 3);
        this.doorMesh = new THREE.Mesh(dg, new THREE.MeshLambertMaterial({ map: new THREE.CanvasTexture(dc) }));
        this.doorMesh.name = 'garage_door';
        root.add(this.doorMesh);
        this.doorBox = new THREE.Box3(new THREE.Vector3(G.doorX0, Fd - 0.3, G.z1 - 0.2), new THREE.Vector3(G.doorX1, Fd + 2.4, G.z1 + 0.2));
        this.doorEntry = this.grid && this.grid.insertStatic ? this.grid.insertStatic('garage_door', this.doorBox.clone(), { type: 'building', isBuilding: true, worldBox: this.doorBox.clone() }) : null;

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        const room = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
        room.name = 'garage_room';
        root.add(room);
        this.scene.add(root);
        this._setDoor(this.doorK);
        // the lift's arms (under the car's sills)
        this.arms = new THREE.Group();
        for (const s of [-1, 1]) for (const dz of [-1, 1]) {
            const a = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.06, 0.1), new THREE.MeshLambertMaterial({ color: 0x2b2c2f }));
            a.position.set(G.cx + s * 1.2, 0, G.cz + dz * 0.9);
            this.arms.add(a);
        }
        root.add(this.arms);
        this.gap = [G.doorX0 - 0.2, G.z1 - 1.2, G.doorX1 + 0.2, G.z1 + 1.2];
        this.load();
        return this.gap;
    }

    _hot(geo, x, y, z, data) {
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ visible: false }));
        m.position.set(x, y, z);
        m.userData = data;
        this.root.add(m);
        return m;
    }
    _solid(x0, z0, x1, z1) {
        if (!this.grid || !this.grid.insertStatic) return;
        const b = new THREE.Box3(new THREE.Vector3(x0, this.floor - 0.6, z0), new THREE.Vector3(x1, this.floor + 2.5, z1));
        this.grid.insertStatic('garage_' + (this._n = (this._n || 0) + 1), b, { type: 'building', isBuilding: true, worldBox: b });
    }
    _setDoor(k) {
        const G = this.box, F = this.doorFloor;
        this.doorK = k;
        // it runs up its tracks and back under the ceiling: upright and shut at 0, flat overhead at 1
        const a = k * Math.PI / 2, half = 1.175;
        this.doorMesh.rotation.x = -a;
        this.doorMesh.position.set((G.doorX0 + G.doorX1) / 2, F + half + k * (GARAGE.HEIGHT - 0.08 - half), G.z1 - 0.06 - Math.sin(a) * half);
        if (this.doorEntry) {
            const e = this.doorEntry;
            if (k > 0.85) { e.box.makeEmpty(); e.minX = e.minZ = Infinity; e.maxX = e.maxZ = -Infinity; }
            else { e.box.copy(this.doorBox); e.minX = this.doorBox.min.x; e.minZ = this.doorBox.min.z; e.maxX = this.doorBox.max.x; e.maxZ = this.doorBox.max.z; }
        }
    }

    /** Is (x, z) inside the garage? */
    contains(x, z, m = 0) { const G = this.box; return !!G && x > G.x0 - m && x < G.x1 + m && z > G.z0 - m && z < G.z1 + m; }

    // ------------------------------------------------------------------------------------------- saving -----
    load() {
        let s = null;
        try { s = JSON.parse(localStorage.getItem(GARAGE.SAVE_KEY) || 'null'); } catch (e) { s = null; }
        if (s) {
            this.stock = (s.stock || []).filter((p) => PART[p.id]);
            Object.assign(this.cons, s.cons || {});
            this.orders = s.orders || [];
            for (const b of s.boxes || []) this._dropBox(b.items);
        }
        // the car in here: the saved one, or the project car the garage starts with
        const car = s && s.car && s.car.build ? s.car : null;
        try {
            const build = car ? CarBuild.from(car.build) : new CarBuild(GARAGE.PROJECT.model, { wear: GARAGE.PROJECT.wear, seed: 11 });
            const v = this.hooks.spawnCar && this.hooks.spawnCar(build.model, car ? car.color : GARAGE.PROJECT.color, this.box.cx, this.box.cz, 0);
            if (v) { v.mech = build; v.isProject = true; v.engineOn = false; this.project = v; }
        } catch (e) { console.warn('[Garage] could not bring the car in:', e); }
    }
    save() {
        const v = this.project;
        const data = {
            car: v && v.mech && !v.wrecked ? { model: v.mech.model, color: v.paintColor !== undefined ? v.paintColor : (v.color !== undefined ? v.color : 0x777777), build: v.mech.toJSON() } : null,
            stock: this.stock, cons: this.cons, orders: this.orders, boxes: this.boxes.map((b) => ({ items: b.items }))
        };
        try { localStorage.setItem(GARAGE.SAVE_KEY, JSON.stringify(data)); } catch (e) { /* no storage */ }
        this._dirty = false;
    }
    dirty() { this._dirty = true; }

    // ------------------------------------------------------------------------------------------- ordering -----
    /** Takes an order (garageShop.js): items [{ id } | { cons }], total already paid. */
    order(items) {
        this.orders.push({ items, due: Date.now() + GARAGE.DELIVERY_S * 1000 });
        this.dirty();
    }
    _dropBox(items) {
        const G = this.box, n = this.boxes.length;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.36, 0.42), new THREE.MeshLambertMaterial({ color: 0xb8925c }));
        // inside, by the door on the east side (out of the car's way)
        const bxp = Math.min(G.x1 - 0.3, G.doorX1 + 0.45 + (n % 3) * 0.5) - (n % 3 === 2 && G.x1 - G.doorX1 < 1.6 ? 1.2 : 0), bzp = G.z1 - 0.5 - (n % 3 === 2 && G.x1 - G.doorX1 < 1.6 ? 0.5 : 0);
        mesh.position.set(bxp, this.gy(bxp, bzp) + 0.18 + Math.floor(n / 3) * 0.37, bzp);
        mesh.rotation.y = (n * 0.37) % 0.5 - 0.25;
        mesh.userData = { box: true };
        const tape = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.002, 0.43), new THREE.MeshBasicMaterial({ color: 0x2f6bd8 }));
        tape.position.y = 0.181;
        mesh.add(tape);
        this.root.add(mesh);
        const b = { items, mesh };
        mesh.userData.ref = b;
        this.boxes.push(b);
        return b;
    }

    // ------------------------------------------------------------------------------------------- per frame -----
    update(dt, onFoot) {
        if (!this.built) return;
        const cam = this.camera.position;
        // deliveries
        if (this.orders.length) {
            const now = Date.now(), due = this.orders.filter((o) => o.due <= now);
            if (due.length) {
                this.orders = this.orders.filter((o) => o.due > now);
                for (const o of due) this._dropBox(o.items);
                this._say(`📦 Your PartsHound order was delivered to the garage (${due.reduce((n, o) => n + o.items.length, 0)} items)`);
                this.dirty();
            }
        }
        // no grass through the floor (once there's grass)
        if (!this._grassed && this.hooks.grass && this.hooks.grass()) { const G = this.box; this.hooks.grass().addBlocker(G.x0 - 0.3, G.z0 - 0.3, G.x1 + 0.3, G.z1 + 0.2); this._grassed = true; }
        // which car is in the bay
        const car = this._carInBay();
        if (car !== this.car) this._setCar(car);
        // the door, the bonnet, the lift ease to where they're going
        if (this.doorK !== this.doorT) this._setDoor(this.doorK + Math.sign(this.doorT - this.doorK) * Math.min(Math.abs(this.doorT - this.doorK), dt / 2.2));
        if (this.bay) {
            if (this.hoodK !== this.hoodT) { this.hoodK += Math.sign(this.hoodT - this.hoodK) * Math.min(Math.abs(this.hoodT - this.hoodK), dt / 0.7); this.bay.setHood(easeIO(this.hoodK)); }
            this.bay.sync();
            if (this.hoodK > 0) this.bay.updateClip();
        }
        if (this.lift !== this.liftT) this.lift += Math.sign(this.liftT - this.lift) * Math.min(Math.abs(this.liftT - this.lift), dt / 6);
        if (this.bay) this.bay.setUnder(this.lift > 0.05);
        this._placeCar();
        // the car's insides keep going (cooling down, an electric car charging)
        if (this.car && this.car.mech && this.car !== this.hooks.playerVehicle()) {
            this.car.mech.step(dt, { engineOn: !!this.car.engineOn, rpm: this.car.rpm || 800, throttle: 0, speed: 0 });
            if (this.charging) { this.car.mech.fluids.pack = Math.min(1, this.car.mech.fluids.pack + dt * 0.006); if (this.car.mech.fluids.pack >= 1) this.charging = false; }
            this.car.mech.takeEvents();
        }
        // the inside's lighting (game.html) while you're in here
        this.inside = this.contains(cam.x, cam.z) && cam.y < this.floor + GARAGE.HEIGHT + 0.3;
        // looking at things, working on them
        const near = onFoot && this.contains(cam.x, cam.z, 1.5);
        this.hover = near ? this._look() : null;
        this._work(dt);
        this._animate(dt);
        this._heldUpdate();
        this._ghost();
        this._hudUpdate();
        for (const k of Object.keys(this.jugs)) this.jugs[k].visible = (this.cons[k] || 0) > 0;
        this._saveT += dt;
        if (this._saveT > 4) { this._saveT = 0; if (this._dirty || (this.project && this.project.mech && this.project.mech.version !== this._savedVer)) { this._savedVer = this.project && this.project.mech ? this.project.mech.version : 0; this.save(); } }
    }

    _carInBay() {
        const list = this.hooks.cars ? this.hooks.cars() : [];
        let best = null;
        for (const v of list) {
            if (!v || v.isPlane || !v.position || v.wrecked) continue;
            // in here, or near enough the lift to be snapped onto it (half in the doorway)
            if (!this.contains(v.position.x, v.position.z, v === this.car ? 1.6 : -0.3) && Math.hypot(v.position.x - this.box.cx, v.position.z - this.box.cz) > 5) continue;
            if (this.hooks.playerVehicle() === v && Math.abs(v.speed || 0) > 0.6) continue;
            if (!best || v === this.car) best = v;
        }
        return best;
    }

    _setCar(v) {
        if (this.bay) { this.bay.dispose(); this.bay = null; }
        if (this.car) { this.car.garageHold = false; }
        this.car = v;
        this.hoodK = this.hoodT = 0;
        this.lift = this.liftT = 0;
        this.onLift = false; this.snap = null;
        this.job = null;
        this.charging = false;
        if (!v) return;
        if (!v.mech) {
            try { v.mech = new CarBuild(v.modelId || (v.model && v.model.id) || 'civic', { wear: 0.15 + Math.random() * 0.3, seed: (Math.random() * 1e9) | 0 }); }
            catch (e) { v.mech = null; return; }
            v.mech.state.running = !!v.engineOn;
        }
        try { this.bay = new CarBay(v, v.mech); } catch (e) { console.warn('[Garage] bay failed:', e); this.bay = null; }
    }

    /** The lift: the car goes up with it (held, not simulated: game.html skips vehicles with garageHold). */
    _placeCar() {
        const v = this.car;
        const h = easeIO(this.lift) * GARAGE.LIFT_H;
        if (this.arms) for (const a of this.arms.children) a.position.y = (v && v._liftBase !== undefined ? v._liftBase : this.gy(this.box.cx, this.box.cz)) + 0.12 + h;
        if (!v) return;
        const m = v.getMesh();
        if (this.snap && this.snap.v === v) return;     // (sliding onto the lift: _snapStep places it)
        if (this.lift > 0 || this.liftT > 0 || v.garageHold) {
            if (!v.garageHold) { v.garageHold = true; v._liftBase = m.position.y; v.speed = 0; if (v.velocity) { v.velocity.x = 0; v.velocity.y = 0; } }
            m.position.y = v._liftBase + h;
            m.updateMatrixWorld(true);
            if (this.lift === 0 && this.liftT === 0) { m.position.y = v._liftBase; v.garageHold = false; this.onLift = false; }
        }
    }

    /**
     * The lift's button: the car near it slides square onto the lift and goes up; pressed again it comes down and
     * the lift lets it go.
     */
    toggleLift() {
        if (this.snap) return;
        if (this.onLift) {
            this.liftT = 0;
            this._sound('lift');
            this._say('Lowering the car off the lift');
            return;
        }
        const v = this.car;
        if (!v) { this._say('No car near the lift'); return; }
        if (v === this.hooks.playerVehicle()) { this._say('Get out of the car first'); return; }
        // square it up: the way it's mostly facing, nose in or nose out
        const G = this.box, m = v.getMesh();
        const yaw0 = v.yaw, turns = Math.round(yaw0 / Math.PI), yaw1 = turns * Math.PI;
        const x0 = v.position.x, z0 = v.position.z, x1 = G.cx, z1 = G.cz;
        v.garageHold = true; v.speed = 0; if (v.velocity) { v.velocity.x = 0; v.velocity.y = 0; }
        v.engineOn = false; if (v.mech) v.mech.stop();
        const y1 = this.gy(x1, z1) + (m.position.y - (v.position.y || 0));
        const yA = m.position.y;
        this.snap = { v };
        this.hoodT = 0;
        this._sound('clunk');
        this._anim(Math.max(0.6, Math.min(1.6, Math.hypot(x1 - x0, z1 - z0) * 0.35 + Math.abs(yaw1 - yaw0) * 0.5)), (k) => {
            const e = easeIO(k);
            v.position.x = x0 + (x1 - x0) * e; v.position.z = z0 + (z1 - z0) * e; v.yaw = yaw0 + (yaw1 - yaw0) * e;
            m.position.set(v.position.x, yA + (y1 - yA) * e, v.position.z);
            m.rotation.y = v.yaw;
            m.updateMatrixWorld(true);
        }, () => {
            v._liftBase = m.position.y;
            if (v._syncCollisionCircles) v._syncCollisionCircles();
            if (this.hooks.moved) this.hooks.moved(v);
            this.snap = null;
            this.onLift = true;
            this.liftT = 1;
            this._sound('lift');
            this._say('On the lift: going up');
        });
    }

    // ------------------------------------------------------------------------------------------- looking -----
    _look() {
        const cam = this.camera;
        cam.getWorldDirection(_v);
        _ray.set(cam.position, _v);
        _ray.far = GARAGE.REACH;
        const objs = [this.laptop, this.shelf, this.liftButton, this.doorSwitch, ...this.boxes.map((b) => b.mesh)];
        if (this.bay) {
            objs.push(this.bay.hoodHit, this.bay.hoodPanel);
            for (const s of this.bay.slots.values()) objs.push(...s.meshes);
            if (this.hoodK > 0.6) for (const f of this.bay.fills) if (f.id !== 'fuel' && f.id !== 'charge') objs.push(f.mesh);
            for (const f of this.bay.fills) if (f.id === 'fuel' || f.id === 'charge') objs.push(f.mesh);
            if (this.held) for (const e of this.bay.empties.values()) if (e.visible) objs.push(e);
            // the car's own wheels and tyres are their slots
            for (const c of ['fl', 'fr', 'rl', 'rr']) { for (const n of ['wheel_tire_', 'wheel_hubcap_']) { const o = this.car.getMesh().getObjectByName(n + c); if (o && o.visible) { o.userData.slot = o.userData.slot || ((n === 'wheel_tire_' ? 'tyre' : 'wheel') + c.toUpperCase()); objs.push(o); } } }
        }
        const hits = _ray.intersectObjects(objs.filter(Boolean), false);
        for (const h of hits) {
            const d = h.object.userData || {};
            // under the shut bonnet, the bay's insides can't be reached
            if (d.slot && this.bay && this.hoodK < 0.6 && SLOT[d.slot] && SLOT[d.slot].at === 'bay' && !d.empty) continue;
            if (d.slot && d.empty && !this.held) continue;
            return Object.assign({ point: h.point, object: h.object, dist: h.distance }, d);
        }
        return null;
    }

    // ------------------------------------------------------------------------------------------- input -----
    /** What E would do here (for game.html's prompt), or null. */
    prompt() {
        const h = this.hover;
        if (!h) return null;
        if (h.laptop) return { text: 'Order parts (PartsHound)' };
        if (h.shelf) return { text: this.held ? 'Put the part back on the shelf' : `Parts shelf (${this.stock.length} parts)` };
        if (h.lift) return { text: this.onLift || this.snap ? 'Take the car off the lift (click / E)' : this.car ? 'Put the car on the lift (click / E)' : 'Lift (no car near it)' };
        if (h.door) return { text: this.doorT > 0.5 ? 'Close the garage door' : 'Open the garage door' };
        if (h.box) return { text: 'Unpack the delivery' };
        if (h.hood) return { text: this.hoodT > 0 ? 'Shut the bonnet' : 'Open the bonnet' };
        if (h.fill) return { text: this._fillText(h.fill) };
        if (h.slot === 'nitrous' && this.car && this.car.mech && this.car.mech.parts.nitrous) return { text: (this.cons.nos || 0) > 0 ? `Refill the nitrous (${Math.round(this.car.mech.fluids.nos * 100)}%)` : `Nitrous ${Math.round(this.car.mech.fluids.nos * 100)}% (no refill bottle: order one)` };
        return null;
    }

    /** E: true if the garage used it. */
    e() {
        const h = this.hover;
        if (!h) return false;
        if (h.laptop) { this.shop.open(); return true; }
        if (h.shelf) { if (this.held) this._stash(); else this.shop.openShelf(); return true; }
        if (h.lift) { this.toggleLift(); return true; }
        if (h.door) { this.doorT = this.doorT > 0.5 ? 0 : 1; this._sound('door'); return true; }
        if (h.box) { this._unpack(h.ref); return true; }
        if (h.hood) { this.hoodT = this.hoodT > 0 ? 0 : 1; this._sound('hood'); return true; }
        if (h.fill) { this._fill(h.fill); return true; }
        if (h.slot === 'nitrous' && this.car && this.car.mech && this.car.mech.parts.nitrous) {
            if (!((this.cons.nos || 0) > 0)) { this._say('No nitrous refill on the shelf: order one on the laptop'); return true; }
            if (this.car.mech.fluids.nos > 0.98) { this._say('The bottle\'s full'); return true; }
            this.cons.nos--; this.car.mech.fluids.nos = 1; this._sound('clunk'); this._say('Nitrous bottle refilled'); this.dirty();
            return true;
        }
        return false;
    }

    mouseDown(button) {
        const h = this.hover;
        if (h && h.lift && button === 0) { this.toggleLift(); return true; }   // (the lift's button clicks too)
        if (!h || !this.bay) return false;
        if (this.held) {
            if (button !== 0) return true;
            const slot = this._target;
            if (!slot) { this._say(this._targetWhy || 'That doesn\'t go there'); return true; }
            this._install(slot);
            return true;
        }
        if (!h.slot || h.empty) return false;
        if (button === 0 || button === 2) { this.job = { kind: button === 0 ? 'loosen' : 'tighten', slot: h.slot, t: 0, spin: 0 }; return true; }
        return false;
    }
    mouseUp(button) {
        if (this.job && ((button === 0 && this.job.kind === 'loosen') || (button === 2 && this.job.kind === 'tighten'))) { this._endTool(); this.job = null; return true; }
        return false;
    }
    /** Scroll: turns what can be set at the part you look at. */
    wheel(dy) {
        const h = this.hover;
        if (!h || !h.slot || !this.car || !this.car.mech) return false;
        const adj = this.car.mech.adjustments(h.slot);
        if (!adj.length) return false;
        const a = adj[this.adjIdx % adj.length];
        const v = this.car.mech.adjustBy(a.key, dy > 0 ? -1 : 1);
        this._tweak(h.slot, a.key, dy > 0 ? -1 : 1);
        this.dirty();
        void v;
        return true;
    }
    /** R: the next setting at this part. */
    nextAdjust() { if (this.hover && this.hover.slot) { this.adjIdx++; return true; } return false; }

    // ------------------------------------------------------------------------------------------- working -----
    _work(dt) {
        const j = this.job;
        if (!j || !this.car || !this.car.mech) return;
        const b = this.car.mech, inst = b.parts[j.slot];
        if (!this.hover || this.hover.slot !== j.slot) { this._endTool(); this.job = null; return; }
        if (!inst) { this._endTool(); this.job = null; return; }
        if (j.kind === 'loosen') {
            const can = b.canRemove(j.slot);
            if (!can.ok) { this._say(can.why); this._endTool(); this.job = null; return; }
        }
        const need = b.boltsNeeded(j.slot);
        if (need === 0 || (j.kind === 'loosen' && inst.bolts === 0)) {
            // nothing to undo: it comes out (or, doing up, it's already on)
            if (j.kind === 'loosen') this._takeOut(j.slot);
            this._endTool(); this.job = null; return;
        }
        if (j.kind === 'tighten' && inst.bolts >= need) { this._say('It\'s all done up'); this._endTool(); this.job = null; return; }
        // the ratchet on the bolt that's next
        const s = this.bay.slots.get(j.slot);
        const idx = j.kind === 'loosen' ? inst.bolts - 1 : inst.bolts;
        const bolt = s && s.bolts.length ? s.bolts[Math.min(idx, s.bolts.length - 1)] : (s ? s.centre : null);
        j.t += dt; j.spin += dt;
        this._showTool(bolt, s ? s.axis : _up, j);
        if (j.t >= GARAGE.BOLT_TIME) {
            j.t = 0;
            if (j.kind === 'loosen') b.loosen(j.slot); else b.tighten(j.slot);
            this._sound('bolt');
            this.dirty();
        }
    }

    /** Takes the part in the job's slot out: it comes up to you and goes onto the shelf. */
    _takeOut(slot) {
        const b = this.car.mech;
        const s = this.bay.slots.get(slot);
        const inst = b.remove(slot);
        if (!inst) { this._say(b.canRemove(slot).why || 'It won\'t come out'); return; }
        this.stock.push({ id: inst.id, cond: inst.cond });
        this._say(`${PART[inst.id].name} out (${Math.round(inst.cond * 100)}%) → the shelf`);
        this._sound('clunk');
        if (s) {
            const loose = this.bay.partMesh(inst.id, slot);
            const from = s.centre.clone().applyMatrix4(this.car.getMesh().matrixWorld);
            loose.position.copy(from);
            this.scene.add(loose);
            this._anim(0.7, (k) => {
                this.camera.getWorldDirection(_v);
                _w.copy(this.camera.position).addScaledVector(_v, 0.5);
                loose.position.lerpVectors(from, _w, easeIO(k));
                loose.position.y += Math.sin(k * Math.PI) * 0.3;
                loose.scale.setScalar(1 - k * 0.8);
            }, () => { this.scene.remove(loose); loose.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); });
        }
        this.dirty();
    }

    /** Puts the part you're holding into `slot` (loose: do it up after). */
    _install(slot) {
        const b = this.car.mech, inst = this.held.inst;
        const ok = b.canInstall(slot, inst);
        if (!ok.ok) { this._say(ok.why); return; }
        const s0 = this.bay;
        const to = this._slotCentre(slot);
        const mesh = this.held.mesh;
        this.held = null;
        const from = mesh.position.clone();
        this._anim(0.45, (k) => { mesh.position.lerpVectors(from, to, easeIO(k)); }, () => {
            this.scene.remove(mesh);
            if (this.car && this.car.mech === b && s0 === this.bay) {
                b.install(slot, inst);
                this._sound('clunk');
                const need = b.boltsNeeded(slot);
                this._say(need ? `${PART[inst.id].name} in: now do up its ${need} bolts (hold right click)` : `${PART[inst.id].name} on`);
                this.dirty();
            } else this.stock.push(inst);
        });
    }
    _slotCentre(slot) {
        const s = this.bay.slots.get(slot), e = this.bay.empties.get(slot);
        const p = s ? s.centre.clone() : e ? e.position.clone() : new THREE.Vector3();
        return p.applyMatrix4(this.car.getMesh().matrixWorld);
    }

    /** Takes a part off the shelf into your hands (garageShop.js picker). */
    take(i) {
        const inst = this.stock[i];
        if (!inst || this.held) return false;
        this.stock.splice(i, 1);
        const slot = (SLOTS.find((s) => s.kind === PART[inst.id].kind) || {}).id;
        let mesh;
        if (this.bay && slot) {
            const real = Object.keys(this.car.mech.parts).find((k) => SLOT[k].kind === PART[inst.id].kind) || slot;
            mesh = this.bay.partMesh(inst.id, real);
            if (!mesh.children.length) mesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.25), new THREE.MeshLambertMaterial({ color: 0xb8925c }));   // (a shop-only part: in its box)
        } else mesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.25), new THREE.MeshLambertMaterial({ color: 0xb8925c }));
        // scale it to carry
        const bb = new THREE.Box3().setFromObject(mesh), sz = bb.getSize(_w).length();
        mesh.scale.setScalar(sz > 0.5 ? 0.5 / sz : 1);
        this.scene.add(mesh);
        this.held = { inst, mesh };
        this._say(`Holding: ${PART[inst.id].name}. Aim where it goes and click.`);
        this.dirty();
        return true;
    }
    _stash() {
        if (!this.held) return;
        this.stock.push(this.held.inst);
        this.scene.remove(this.held.mesh);
        this.held = null;
        this.dirty();
    }

    _heldUpdate() {
        const h = this.held;
        if (!h) return;
        if (this._installing) return;
        const cam = this.camera;
        cam.getWorldDirection(_v);
        const right = _w.crossVectors(_v, _up).normalize();
        h.mesh.position.copy(cam.position).addScaledVector(_v, 0.6).addScaledVector(right, 0.22).add(new THREE.Vector3(0, -0.24, 0));
        h.mesh.quaternion.copy(cam.quaternion);
        h.mesh.rotateY(0.6);
    }

    /** While holding a part: which slot you're aiming it at, and its see-through copy there. */
    _ghost() {
        this._target = null; this._targetWhy = '';
        const h = this.held;
        if (!h || !this.bay || !this.hover || !this.car || !this.car.mech) { this._clearGhost(); return; }
        const b = this.car.mech, kind = PART[h.inst.id].kind;
        // the slot of this kind nearest where you look
        let best = null, bd = Infinity;
        for (const s of Object.keys(b.parts)) {
            if (SLOT[s].kind !== kind || b.parts[s]) continue;
            const c = this._slotCentre(s), d = c.distanceTo(this.hover.point);
            if (d < bd) { bd = d; best = s; }
        }
        if (!best) { this._targetWhy = Object.keys(b.parts).some((s) => SLOT[s].kind === kind) ? 'There\'s one on already: take it off first' : 'This car has nowhere for that'; this._clearGhost(); return; }
        if (bd > 1.2) { this._clearGhost(); this._targetWhy = 'Aim at where it goes'; return; }
        const ok = b.canInstall(best, h.inst);
        if (!ok.ok) { this._targetWhy = ok.why; this._clearGhost(); return; }
        this._target = best;
        if (!this._ghostMesh || this._ghostMesh.userData.k !== best + h.inst.id) {
            this._clearGhost();
            const g = this.bay.ghost(h.inst.id, best);
            g.userData.k = best + h.inst.id;
            this.car.getMesh().add(g);
            this._ghostMesh = g;
        }
    }
    _clearGhost() { if (this._ghostMesh) { this._ghostMesh.parent && this._ghostMesh.parent.remove(this._ghostMesh); this._ghostMesh.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); this._ghostMesh = null; } }

    // ---- fluids ----
    _fillText(id) {
        const b = this.car && this.car.mech, g = b ? b.gauges() : null;
        if (!g) return '';
        const n = (k) => this.cons[k] || 0;
        if (id === 'dipstick') return 'Pull the dipstick';
        if (id === 'oil') return n('oil') ? `Pour in oil (level ${Math.round(g.oil * 100)}%, ${n('oil')} jug)` : 'Oil filler (no oil on the shelf)';
        if (id === 'coolant') return n('coolant') ? `Top up coolant (${Math.round(g.coolant * 100)}%)` : `Coolant ${Math.round(g.coolant * 100)}% (no coolant on the shelf)`;
        if (id === 'brakeFluid') return n('brakeFluid') ? `Top up brake fluid (${Math.round(g.brakeFluid * 100)}%)` : `Brake fluid ${Math.round(g.brakeFluid * 100)}%`;
        if (id === 'fuel') return n('fuel') ? `Fill up from the jerry can (${g.fuel.toFixed(0)} / ${g.tank} L)` : `Fuel ${g.fuel.toFixed(0)} / ${g.tank} L (no jerry can)`;
        if (id === 'charge') return this.charging ? 'Unplug the charger' : `Plug in the charger (${Math.round(g.pack * 100)}%)`;
        return '';
    }
    _fill(id) {
        const b = this.car && this.car.mech;
        if (!b) return;
        const g = b.gauges();
        if (id === 'dipstick') {
            const q = g.oilQ > 0.7 ? 'clean and golden' : g.oilQ > 0.35 ? 'brown: due a change' : 'black sludge: change it';
            this._say(`Dipstick: oil ${Math.round(g.oil * 100)}% of full, ${q}. Coolant ${g.coolantT.toFixed(0)} °C.`);
            this._pullDipstick();
            return;
        }
        if (id === 'charge') { this.charging = !this.charging; this._say(this.charging ? 'Charging' : 'Unplugged'); return; }
        const key = id;
        if (!(this.cons[key] > 0)) { this._say(`No ${CONSUMABLES[key].name.toLowerCase()} on the shelf: order some on the laptop`); return; }
        const amount = key === 'fuel' ? 20 : key === 'oil' ? 0.55 : key === 'coolant' ? 0.6 : 0.8;
        const f = this.bay.fills.find((x) => x.id === id);
        this._pour(f ? f.at.clone().applyMatrix4(this.car.getMesh().matrixWorld) : this.camera.position.clone(), key, () => {
            const put = b.fill(key, amount);
            if (put <= 0.001) { this._say('It\'s full'); return; }
            this.cons[key]--;
            this._say(key === 'fuel' ? `+${put.toFixed(0)} L of fuel` : `Topped up: ${Math.round(b.fluids[key] * 100)}%`);
            this.dirty();
        });
    }

    _unpack(box) {
        if (!box) return;
        for (const it of box.items) {
            if (it.cons) this.cons[it.cons] = (this.cons[it.cons] || 0) + 1;
            else if (PART[it.id]) this.stock.push({ id: it.id, cond: 1 });
        }
        this.root.remove(box.mesh);
        this.boxes = this.boxes.filter((b) => b !== box);
        this._say(`Unpacked: ${box.items.map((it) => it.cons ? CONSUMABLES[it.cons].name : PART[it.id].name).join(', ')} → the shelf`);
        this._sound('box');
        this.dirty();
    }

    // ------------------------------------------------------------------------------------------- animation -----
    _anim(dur, step, done) { this.anims.push({ t: 0, dur, step, done }); }
    _animate(dt) {
        for (let i = this.anims.length - 1; i >= 0; i--) {
            const a = this.anims[i];
            a.t += dt;
            const k = Math.min(1, a.t / a.dur);
            a.step(k);
            if (k >= 1) { this.anims.splice(i, 1); if (a.done) a.done(); }
        }
    }

    /** The ratchet and your hand on a bolt (car space point, axis), turning. */
    _showTool(bolt, axis, j) {
        if (!bolt) return;
        if (!this.tool) this.tool = makeRatchet();
        const t = this.tool;
        if (!t.parent) this.scene.add(t);
        const m = this.car.getMesh();
        _v.copy(bolt).applyMatrix4(m.matrixWorld);
        _w.copy(axis).transformDirection(m.matrixWorld);
        t.position.copy(_v);
        _q.setFromUnitVectors(_up, _w);
        t.quaternion.copy(_q);
        // the ratchet's swing: out and back, a click each way; the bolt comes up (or goes down) a little
        const ph = (j.t / GARAGE.BOLT_TIME);
        t.rotateY((j.kind === 'loosen' ? 1 : -1) * Math.sin(ph * Math.PI * 2) * 0.9 + j.spin * 0.2);
        t.translateY(j.kind === 'loosen' ? ph * 0.012 : (1 - ph) * 0.012);
    }
    _endTool() { if (this.tool && this.tool.parent) this.tool.parent.remove(this.tool); }

    /** A screwdriver / your fingers turning what you set (a quarter turn per notch). */
    _tweak(slot, key, dir) {
        const s = this.bay && this.bay.slots.get(slot);
        if (!s) return;
        if (!this.driver) this.driver = makeDriver();
        const d = this.driver, m = this.car.getMesh();
        const at = (s.bolts[0] || s.centre).clone().applyMatrix4(m.matrixWorld);
        if (!d.parent) this.scene.add(d);
        d.position.copy(at);
        _w.copy(s.axis).transformDirection(m.matrixWorld);
        d.quaternion.setFromUnitVectors(_up, _w);
        const base = d.quaternion.clone();
        this._sound('click');
        if (this._tweakAnim) this._tweakAnim.t = this._tweakAnim.dur;
        this._tweakAnim = { t: 0, dur: 0.5 };
        this.anims.push(Object.assign(this._tweakAnim, {
            step: (k) => { d.quaternion.copy(base); d.rotateY(dir * k * Math.PI / 2); },
            done: () => { if (this._tweakAnim && this._tweakAnim.t >= this._tweakAnim.dur) { setTimeout(() => { if (d.parent && !this.anims.some((a) => a === this._tweakAnim && a.t < a.dur)) d.parent.remove(d); }, 900); } }
        }));
        void key;
    }

    _pour(at, key, done) {
        const jug = new THREE.Mesh(key === 'fuel' ? new THREE.BoxGeometry(0.18, 0.32, 0.26) : new THREE.BoxGeometry(0.12, 0.24, 0.16), this.jugs[key] ? this.jugs[key].material : new THREE.MeshLambertMaterial({ color: 0xcccccc }));
        const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 6), new THREE.MeshBasicMaterial({ color: { oil: 0xc9a227, coolant: 0x45d07a, brakeFluid: 0xe9e2b0, fuel: 0xd8c27a }[key] }));
        const g = new THREE.Group();
        g.add(jug); jug.position.set(0.08, 0.2, 0);
        g.add(stream); stream.position.set(0, 0.09, 0);
        g.position.copy(at);
        this.scene.add(g);
        this._sound('pour');
        this._anim(1.5, (k) => { jug.rotation.z = Math.min(1, k * 4) * 1.9 * (k < 0.85 ? 1 : (1 - k) / 0.15); stream.visible = k > 0.2 && k < 0.85; }, () => { this.scene.remove(g); done(); });
    }
    _pullDipstick() {
        const f = this.bay.fills.find((x) => x.id === 'dipstick');
        if (!f) return;
        const m = f.mesh, y0 = m.position.y;
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.45, 5), new THREE.MeshLambertMaterial({ color: 0xc8c8c8 }));
        stick.position.y = -0.24;
        m.add(stick);
        this._anim(1.6, (k) => { const u = k < 0.5 ? k / 0.5 : 1 - (k - 0.5) / 0.5; m.position.y = y0 + easeIO(u) * 0.42; }, () => { m.position.y = y0; m.remove(stick); });
    }

    // ------------------------------------------------------------------------------------------- the HUD -----
    _hud() {
        const el = document.createElement('div');
        el.id = 'garage-hud';
        el.style.cssText = 'position:fixed;left:50%;top:calc(50% + 34px);transform:translateX(-50%);max-width:420px;padding:8px 12px;border-radius:8px;background:rgba(10,14,18,0.72);color:#eef;font:13px/1.35 system-ui,Arial,sans-serif;pointer-events:none;display:none;z-index:40;text-align:center;';
        document.body.appendChild(el);
        this.hud = el;
        const g = document.createElement('div');
        g.id = 'garage-gauges';
        g.style.cssText = 'position:fixed;right:14px;top:160px;width:190px;padding:8px 10px;border-radius:8px;background:rgba(10,14,18,0.66);color:#dfe;font:12px/1.5 system-ui,Arial,sans-serif;pointer-events:none;display:none;z-index:40;';
        document.body.appendChild(g);
        this.gaugesEl = g;
    }
    _hudUpdate() {
        const h = this.hover, b = this.car && this.car.mech;
        let html = '';
        if (h && h.slot && b && !h.empty) {
            const inst = b.parts[h.slot], p = inst ? PART[inst.id] : null;
            if (p) {
                const need = b.boltsNeeded(h.slot);
                const cond = Math.round(inst.cond * 100), cc = cond > 60 ? '#7f7' : cond > 25 ? '#fd6' : '#f77';
                html = `<b>${p.name}</b> <span style="opacity:.7">${p.brand}</span><br><span style="color:${cc}">${cond}%</span>${need ? ` · bolts ${inst.bolts}/${need}` : ''}`;
                const blk = b.canRemove(h.slot);
                html += `<br><span style="opacity:.75">${blk.ok ? (inst.bolts > 0 ? 'Hold left: undo bolts' : 'Hold left: take it out') : blk.why}${need && inst.bolts < need ? ' · Hold right: do up' : ''}</span>`;
                const adj = b.adjustments(h.slot);
                if (adj.length) {
                    const cur = adj[this.adjIdx % adj.length];
                    html += `<br><span style="color:#9cf">Scroll: ${cur.label} ${fmt(cur)}${adj.length > 1 ? ' · R: next' : ''}</span>`;
                }
            }
        } else if (this.held) {
            html = `<b>${PART[this.held.inst.id].name}</b><br><span style="opacity:.8">${this._target ? 'Click: put it in' : this._targetWhy || 'Aim at where it goes'} · E at the shelf: put it back</span>`;
        }
        this.hud.style.display = html ? 'block' : 'none';
        if (html && html !== this._hudHtml) { this.hud.innerHTML = html; this._hudHtml = html; }
        // the gauges, while you're in here with a car
        const show = this.inside && b;
        this.gaugesEl.style.display = show ? 'block' : 'none';
        if (show) {
            const g = b.gauges(), P = b.platform;
            const bar = (k, c) => `<span style="display:inline-block;width:70px;height:6px;background:#334;border-radius:3px;vertical-align:middle"><span style="display:block;height:100%;width:${Math.round(Math.max(0, Math.min(1, k)) * 100)}%;background:${c};border-radius:3px"></span></span>`;
            const rows = [`<b>${P.name}</b> <span style="opacity:.7">${P.family.toUpperCase()} ${P.layout}</span>`];
            if (P.family !== 'ev') {
                rows.push(`Oil ${bar(g.oil, g.oil > 0.4 ? '#7d7' : '#e55')} ${Math.round(g.oil * 100)}%`);
                rows.push(`Fuel ${bar(g.fuel / g.tank, '#dc5')} ${g.fuel.toFixed(0)} L`);
                rows.push(`Battery ${bar(g.charge, '#6be')} ${Math.round(g.charge * 100)}%`);
            } else rows.push(`Charge ${bar(g.pack, '#6be')} ${Math.round(g.pack * 100)}%${this.charging ? ' ⚡' : ''}`);
            rows.push(`Coolant ${bar(g.coolant, '#5c8')} ${g.coolantT.toFixed(0)} °C`);
            rows.push(`Brake fluid ${bar(g.brakeFluid, '#ccb')}`);
            rows.push(`<span style="opacity:.7">${g.odo.toFixed(1)} km · ${this.stock.length} parts on the shelf</span>`);
            const s = rows.join('<br>');
            if (s !== this._gHtml) { this.gaugesEl.innerHTML = s; this._gHtml = s; }
        }
    }

    _say(t) { if (this.hooks.toast) this.hooks.toast(t); }

    // ------------------------------------------------------------------------------------------- sounds -----
    _sound(kind) {
        const ctx = this.hooks.audio && this.hooks.audio();
        if (!ctx) return;
        const t0 = ctx.currentTime, out = ctx.destination;
        const noise = (dur, f, q, gain) => {
            const len = Math.max(1, Math.floor(ctx.sampleRate * dur)), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
            for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
            const src = ctx.createBufferSource(); src.buffer = buf;
            const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
            const g = ctx.createGain(); g.gain.value = gain;
            src.connect(bp); bp.connect(g); g.connect(out); src.start(t0);
        };
        const tone = (f, dur, gain, type = 'triangle') => {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = type; o.frequency.value = f;
            g.gain.setValueAtTime(gain, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
            o.connect(g); g.connect(out); o.start(t0); o.stop(t0 + dur);
        };
        if (kind === 'bolt') { noise(0.05, 3200, 3, 0.25); tone(2400 + Math.random() * 400, 0.06, 0.05, 'square'); }
        else if (kind === 'click') noise(0.03, 4200, 5, 0.18);
        else if (kind === 'clunk') { noise(0.18, 300, 1.2, 0.5); tone(140, 0.2, 0.15); }
        else if (kind === 'hood') { noise(0.3, 600, 0.8, 0.3); tone(90, 0.25, 0.1); }
        else if (kind === 'door') { noise(1.6, 900, 0.6, 0.18); }
        else if (kind === 'lift') { tone(70, 1.5, 0.08, 'sawtooth'); noise(1.5, 500, 0.5, 0.06); }
        else if (kind === 'pour') noise(1.1, 1500, 0.4, 0.12);
        else if (kind === 'box') noise(0.25, 1200, 0.7, 0.3);
        else if (kind === 'buy') { tone(880, 0.12, 0.08); }
    }
}

function easeIO(k) { return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; }
function fmt(a) { const v = a.value; return (Math.abs(v) >= 100 ? v.toFixed(0) : a.step < 0.1 ? v.toFixed(2) : a.step < 1 ? v.toFixed(1) : v.toFixed(0)) + a.unit; }

/** A ratchet with your hand on it: socket on the bolt (along -Y from the origin), handle out along +X. */
function makeRatchet() {
    const g = new THREE.Group();
    g.name = 'garage_ratchet';
    const steel = new THREE.MeshLambertMaterial({ color: 0xc4c9ce, emissive: 0x1a1a1a }), grip = new THREE.MeshLambertMaterial({ color: 0x1d1d1f });
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.045, 10), steel); socket.position.y = 0.022; g.add(socket);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.022, 14), steel); head.position.y = 0.055; g.add(head);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.009, 0.16, 8), steel); bar.rotation.z = Math.PI / 2; bar.position.set(0.09, 0.055, 0); g.add(bar);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.11, 10), grip); handle.rotation.z = Math.PI / 2; handle.position.set(0.21, 0.055, 0); g.add(handle);
    const hand = buildHoldingHand({ side: 1, pose: 'hold' });
    hand.group.position.set(0.21, 0.055, 0);
    hand.group.rotation.z = -Math.PI / 2;
    hand.group.rotation.y = Math.PI;
    g.add(hand.group);
    return g;
}
/** A screwdriver with your hand on it (tip on the screw at the origin, along +Y). */
function makeDriver() {
    const g = new THREE.Group();
    g.name = 'garage_screwdriver';
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.12, 6), new THREE.MeshLambertMaterial({ color: 0xd0d4d8 })); shaft.position.y = 0.06; g.add(shaft);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.012, 0.1, 10), new THREE.MeshLambertMaterial({ color: 0xd8262a })); grip.position.y = 0.17; g.add(grip);
    const hand = buildHoldingHand({ side: 1, pose: 'hold' });
    hand.group.position.set(0, 0.17, 0);
    g.add(hand.group);
    return g;
}
export { ADJUST };
