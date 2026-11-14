/**
 * js/game/autoShop.js
 *
 * Redline Auto & Speed: a drive-in auto shop across the main road east of Kaj's house. Drive into its bay and stop (or
 * park there and walk up), press E, and pick what you want done: any part from both catalogues (carParts.js: the 200
 * base parts and the 200 racing parts: rims, paint, spoilers, splitters, nitrous, cages and seats, flight modules,
 * control surfaces, rocket boosters, race engine parts...), parts off your garage shelf, or the service menu (worn
 * parts, fluids, a dyno tune, refills and recharges).
 *
 * The work order (shopPlan.js planWork) adds everything else the car needs for what you asked for, each with why (a
 * big turbo brings forged pistons, an MLS gasket, a tunable ECU, an intercooler, injectors, a pump, a clutch...), and
 * the labour. Pay, and the mechanics do it while you wait (the car up on their lift, the jobs ticking off), then it's
 * tuned on the dyno and handed back. The old parts can go to your garage shelf.
 *
 * Debug handle __AUTOSHOP__ (game.html): .goTo() puts you (and the car you're in) in the bay.
 */
import * as THREE from 'three';
import { PARTS, PART, SLOT, SLOTS, fits, shopOnly } from './carParts.js';
import { CarBuild } from './carSim.js';
import { planWork, applyPlan, serviceItems, doService, slotsOfKind, labourFor, SHOP } from './shopPlan.js';
import { ShopView, OUTSIDE_KINDS } from './shopView.js';

export const AUTO_SHOP = Object.freeze({
    // the building (world axes): the door in the west wall, onto the main road
    X0: -43, X1: -29, Z0: 59.5, Z1: 74.5, H: 5.4,
    DOOR: [63, 71], DOOR_H: 4.2,
    BAY: { x0: -42.5, x1: -30.5, z0: 63.2, z1: 70.8 },     // where a car's being worked on
    APRON_X: -57,                                          // the concrete out to the road
    WORK_S: 1.1,                                           // s per job (at least 3.5 s, at most 12)
    NAME: 'Redline Auto & Speed'
});

const CATS = [
    ['service', 'Service & repairs', null],
    ['power', 'Turbo, nitrous & fuel', ['turbo', 'intercooler', 'nitrous', 'fuelDelivery', 'fuelPump', 'ecu']],
    ['engine', 'Engine internals', ['pistons', 'head', 'headGasket', 'camshaft', 'intake', 'header', 'timing', 'sparkPlugs', 'ignition', 'oilFilter', 'airFilter']],
    ['exhaust', 'Exhaust', ['catalytic', 'muffler', 'exhaustPipe']],
    ['drive', 'Drivetrain', ['clutch', 'flywheel', 'gearbox', 'driveshaft', 'axles', 'differential']],
    ['chassis', 'Brakes & suspension', ['pads', 'discs', 'brakeMaster', 'shocks', 'springs', 'swaybar']],
    ['wheels', 'Wheels & tyres', ['wheel', 'tyre']],
    ['paint', 'Paint booth', ['paint']],
    ['aero', 'Spoilers & aero', ['spoiler', 'aero']],
    ['weight', 'Seats, panels & cages', ['seats', 'panels', 'cage']],
    ['flight', 'Flight & rockets', ['liftFans', 'flightCore', 'flightComp', 'wings', 'thrusters', 'glideKit', 'rockets']],
    ['space', 'Space program', ['spaceDrive', 'lifeSupport', 'heatShield']],
    ['cooling', 'Cooling & electrics', ['radiator', 'waterPump', 'thermostat', 'hoses', 'fanBelt', 'battery', 'alternator', 'starter']],
    ['ev', 'Electric drive', ['motor', 'inverter', 'pack']],
    ['yours', 'Your parts (garage shelf)', null]
];

export class AutoShop {
    /**
     * @param {Object} o { scene, spatialGrid, groundY(x, z), wallet, hooks: { toast, audio() -> AudioContext, garage() -> Garage,
     *   playerVehicle() -> the car you're in or null, cars() -> parked cars, uiOpen(open), myPos() -> {x,y,z} } }
     */
    constructor(o) {
        this.scene = o.scene; this.grid = o.spatialGrid; this.groundY = o.groundY; this.wallet = o.wallet; this.hooks = o.hooks || {};
        this.built = false;
        this.car = null;              // the car in the bay
        this.order = [];              // part ids asked for
        this.own = [];                // garage shelf indices asked for
        this.services = new Set();
        this.keepOld = true;
        this.cat = 'power';
        this.el = null;
        this.work = null;             // { t, T, jobs, plan, ... } while they're at it
        this._keys = (e) => {
            if (!this.el) return;
            e.stopImmediatePropagation();
            e.preventDefault();
            this._onKey(e);
        };
    }

    // ---------------------------------------------------------------------------------------- the building -----
    build() {
        if (this.built) return;
        this.built = true;
        const A = AUTO_SHOP, gy = (x, z) => this.groundY(x, z);
        let gMax = -Infinity, gMin = Infinity;
        for (let x = A.APRON_X; x <= A.X1; x += 1) for (let z = A.Z0; z <= A.Z1; z += 1) { const y = gy(x, z); gMax = Math.max(gMax, y); gMin = Math.min(gMin, y); }
        if (!Number.isFinite(gMax)) gMax = gMin = 1;
        const F = this.floor = gMax + 0.03;
        const root = this.root = new THREE.Group();
        root.name = 'auto_shop';
        // walls, roof, floor: vertex-coloured, unlit (the shading baked in), like the garage
        const pos = [], col = [];
        const C = (h) => new THREE.Color(h);
        const quad = (a, b, c, d, color, sh = [1, 1, 1, 1]) => { for (const [p, s] of [[a, sh[0]], [b, sh[1]], [c, sh[2]], [a, sh[0]], [c, sh[2]], [d, sh[3]]]) { pos.push(...p); col.push(color.r * s, color.g * s, color.b * s); } };
        const boxQ = (x0, x1, y0, y1, z0, z1, color, top = 1, side = 0.82) => {
            quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], color, [top, top, top, top]);
            quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, [side, side, 1, 1]);
            quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, [side, side, 1, 1]);
            quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, [side * 0.9, side * 0.9, 0.92, 0.92]);
            quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, [side * 0.9, side * 0.9, 0.92, 0.92]);
        };
        const wall = C(0xd9d4c8), trim = C(0xb3261e), floorC = C(0x9a9a96), roof = C(0x4a4d52), apron = C(0x8d8d88), stripe = C(0xf2c200);
        const T = 0.25, Hh = A.H, W0 = gMin - 0.3;
        // the floor inside, the apron out to the road (stepping down the terrain), bay lines
        boxQ(A.X0, A.X1, W0, F, A.Z0, A.Z1, floorC, 0.95);
        for (let x = A.APRON_X; x < A.X0; x += 2) { const x1 = Math.min(A.X0, x + 2); const y = Math.max(gy(x, (A.DOOR[0] + A.DOOR[1]) / 2), gy(x1, (A.DOOR[0] + A.DOOR[1]) / 2)) + 0.03; boxQ(x, x1, W0, Math.min(y, F), A.DOOR[0] - 1.5, A.DOOR[1] + 1.5, apron, 0.9); }
        for (const z of [A.BAY.z0, A.BAY.z1]) boxQ(A.BAY.x0, A.BAY.x1, F, F + 0.004, z - 0.06, z + 0.06, stripe);
        // walls (the door gap in the west one), a red band round the top, the roof
        boxQ(A.X1 - T, A.X1, W0, F + Hh, A.Z0, A.Z1, wall);
        boxQ(A.X0, A.X1, W0, F + Hh, A.Z0, A.Z0 + T, wall);
        boxQ(A.X0, A.X1, W0, F + Hh, A.Z1 - T, A.Z1, wall);
        boxQ(A.X0, A.X0 + T, W0, F + Hh, A.Z0, A.DOOR[0], wall);
        boxQ(A.X0, A.X0 + T, W0, F + Hh, A.DOOR[1], A.Z1, wall);
        boxQ(A.X0, A.X0 + T, F + A.DOOR_H, F + Hh, A.DOOR[0], A.DOOR[1], wall);
        boxQ(A.X0 - 0.05, A.X1 + 0.05, F + Hh - 0.7, F + Hh - 0.2, A.Z0 - 0.05, A.Z1 + 0.05, trim);
        boxQ(A.X0 - 0.3, A.X1 + 0.3, F + Hh, F + Hh + 0.25, A.Z0 - 0.3, A.Z1 + 0.3, roof, 0.75);
        // inside: tool chests, a workbench, the counter, tyre racks
        boxQ(A.X1 - 0.9, A.X1 - T, F, F + 1.05, A.Z0 + 1, A.Z0 + 2.8, C(0xc0281f));
        boxQ(A.X1 - 0.9, A.X1 - T, F, F + 1.05, A.Z0 + 3.1, A.Z0 + 4.9, C(0x1d4fb8));
        boxQ(A.X1 - 0.8, A.X1 - T, F, F + 0.95, A.Z1 - 4.5, A.Z1 - 1, C(0x6b4a2a));
        boxQ(A.X0 + 1, A.X0 + 4, F, F + 1.05, A.Z1 - 1.6, A.Z1 - T, C(0x2c2f33));
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        geo.computeVertexNormals();
        const shell = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
        shell.name = 'auto_shop_shell';
        shell.receiveShadow = false; shell.castShadow = true;
        root.add(shell);
        // tyres stacked by the back wall, a lift's two posts at the bay
        const tyreG = new THREE.CylinderGeometry(0.34, 0.34, 0.22, 16), tyreM = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
        const tyres = new THREE.InstancedMesh(tyreG, tyreM, 24);
        let n = 0;
        for (let s = 0; s < 4; s++) for (let i = 0; i < 6; i++) tyres.setMatrixAt(n++, new THREE.Matrix4().makeTranslation(A.X1 - 0.6, F + 0.11 + i * 0.23, A.Z0 + 6 + s * 0.8));
        root.add(tyres);
        const postM = new THREE.MeshBasicMaterial({ color: 0x2f62c8 });
        for (const z of [A.BAY.z0 - 0.35, A.BAY.z1 + 0.35]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.6, 0.3), postM); p.position.set((A.BAY.x0 + A.BAY.x1) / 2, F + 1.8, z); root.add(p); this._solid((A.BAY.x0 + A.BAY.x1) / 2 - 0.15, z - 0.15, (A.BAY.x0 + A.BAY.x1) / 2 + 0.15, z + 0.15); }
        // strip lights
        const lightM = new THREE.MeshBasicMaterial({ color: 0xfafaf0 });
        for (const z of [62, 67, 72]) { const l = new THREE.Mesh(new THREE.BoxGeometry(8, 0.06, 0.25), lightM); l.position.set((A.X0 + A.X1) / 2, F + Hh - 0.05, z); root.add(l); }
        // the sign over the door
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.5), new THREE.MeshBasicMaterial({ map: signTexture(), transparent: false }));
        sign.position.set(A.X0 - 0.08, F + A.DOOR_H + 0.62, (A.DOOR[0] + A.DOOR[1]) / 2);
        sign.rotation.y = -Math.PI / 2;
        root.add(sign);
        this.scene.add(root);
        // colliders: the walls (not the doorway)
        this._solid(A.X1 - T, A.Z0, A.X1, A.Z1);
        this._solid(A.X0, A.Z0, A.X1, A.Z0 + T);
        this._solid(A.X0, A.Z1 - T, A.X1, A.Z1);
        this._solid(A.X0, A.Z0, A.X0 + T, A.DOOR[0]);
        this._solid(A.X0, A.DOOR[1], A.X0 + T, A.Z1);
        this._solid(A.X1 - 0.9, A.Z0 + 1, A.X1 - T, A.Z0 + 4.9);
        this._solid(A.X0 + 1, A.Z1 - 1.6, A.X0 + 4, A.Z1 - T);
        if (this.hooks.grass && this.hooks.grass()) this.hooks.grass().addBlocker(A.APRON_X, A.Z0 - 0.5, A.X1 + 0.5, A.Z1 + 0.5);
    }
    _solid(x0, z0, x1, z1) {
        if (!this.grid || !this.grid.insertStatic) return;
        const b = new THREE.Box3(new THREE.Vector3(x0, this.floor - 0.6, z0), new THREE.Vector3(x1, this.floor + AUTO_SHOP.H, z1));
        this.grid.insertStatic('autoshop_' + (this._n = (this._n || 0) + 1), b, { type: 'building', isBuilding: true, worldBox: b });
    }
    /** Inside the building (the roofed part)? */
    contains(x, z, m = 0) { const A = AUTO_SHOP; return x > A.X0 - m && x < A.X1 + m && z > A.Z0 - m && z < A.Z1 + m; }
    inBay(x, z) { const B = AUTO_SHOP.BAY; return x > B.x0 - 1 && x < B.x1 && z > B.z0 && z < B.z1; }

    // ---------------------------------------------------------------------------------------- per frame -----
    update(dt) {
        if (!this.built) return;
        const pv = this.hooks.playerVehicle ? this.hooks.playerVehicle() : null;
        let car = null;
        if (pv && !pv.isPlane && this.inBay(pv.position.x, pv.position.z)) car = pv;
        else if (!pv && this.hooks.cars) {
            const me = this.hooks.myPos();
            if (me && this.contains(me.x, me.z, 3)) for (const v of this.hooks.cars()) if (v && !v.isPlane && !v.wrecked && this.inBay(v.position.x, v.position.z)) { car = v; break; }
        }
        this.car = car;
        // drive in and stop: the mod screen comes up by itself (once; drive out and back in for it again, or E)
        if (car && car === pv && !this.el && !this.work) {
            this._still = Math.abs(pv.speed || 0) < 0.4 ? (this._still || 0) + dt : 0;
            if (!this._shut && this._still > 0.6) this.open();
        } else if (!this.el) this._still = 0;
        if (!car && !this.el && !this.work) this._shut = false;
        if (car && !this._hinted && car !== pv) { this._hinted = true; this._say(`🔧 ${AUTO_SHOP.NAME}: press E for upgrades, paint and repairs`); }
        // the car stays put on the bay while you look
        if (this.el && this.held) { const h = this.held, v = h.v; v.position.x = h.x; v.position.z = h.z; v.yaw = h.yaw; v.speed = 0; if (v.velocity) { v.velocity.x = 0; v.velocity.y = 0; } }
        if (this.work) this._working(dt);
    }

    prompt() {
        if (this.work || this.el || !this.car) return null;
        const pv = this.hooks.playerVehicle ? this.hooks.playerVehicle() : null;
        if (pv && Math.abs(pv.speed || 0) > 0.8) return { text: `${AUTO_SHOP.NAME}: stop in the bay` };
        return { text: `${AUTO_SHOP.NAME}: upgrades, paint & repairs` };
    }
    /** E: true if the shop used it. */
    e() {
        if (!this.prompt() || (this.hooks.playerVehicle() && Math.abs(this.hooks.playerVehicle().speed || 0) > 0.8)) return false;
        this.open();
        return true;
    }

    _build() {
        const v = this.car;
        if (!v) return null;
        if (!v.mech) {
            try { v.mech = new CarBuild(v.modelId || (v.model && v.model.id) || 'civic', { wear: 0.15 + Math.random() * 0.3, seed: (Math.random() * 1e9) | 0 }); v.mech.state.running = !!v.engineOn; }
            catch (e) { return null; }
        }
        return v.mech;
    }

    // ---------------------------------------------------------------------------------------- the screen -----
    // Like a game's mod shop: the camera goes round the car in the bay, a menu down the left (sections, then the mods
    // in one), and whatever's highlighted is put on the car to look at before you buy it (carStyle.js draws a preview
    // build, `vehicle._styleBuild`); parts inside the car are shown in an exploded view (shopView.js). Picking a mod
    // puts it on the work order (and whatever else it needs); "Pay and do the work" has them fit the lot.
    get isOpen() { return !!this.el; }
    /** The game's camera while the mod screen (or the work) has it: true if placed. */
    placeCamera(camera, dt) {
        if (!this.view) return false;
        this.view.update(dt);
        this.view.placeCamera(camera, dt);
        return true;
    }
    open() {
        const b = this._build();
        if (!b) { this._say('They can\'t work on that'); return; }
        this.close();
        this.order = []; this.own = []; this.services = new Set();
        this.stack = [{ type: 'root', sel: 0 }];
        this.previewId = null;
        const v = this.car;
        this.held = { v, x: v.position.x, z: v.position.z, yaw: v.yaw };
        if (v.velocity) { v.velocity.x = 0; v.velocity.y = 0; } v.speed = 0;
        const el = document.createElement('div');
        el.id = 'auto-shop';
        el.style.cssText = 'position:fixed;inset:0;z-index:3000;font:15px/1.25 system-ui,Segoe UI,Arial,sans-serif;color:#fff;user-select:none;cursor:grab';
        el.innerHTML = `<div id="as-labels" style="position:absolute;inset:0;pointer-events:none;overflow:hidden"></div>
            <div id="as-menu" style="position:absolute;left:4vw;top:6vh;width:min(430px,88vw);cursor:default">
              <div style="height:86px;background:linear-gradient(100deg,#7d140f,#c3261c 45%,#ea5a1b);display:flex;align-items:center;justify-content:center;position:relative;overflow:hidden">
                <div style="position:absolute;inset:0;background:repeating-linear-gradient(115deg,rgba(255,255,255,.06) 0 14px,transparent 14px 28px)"></div>
                <div style="font:italic 900 40px Arial Black,Arial,sans-serif;letter-spacing:1px;text-shadow:0 3px 0 rgba(0,0,0,.35);position:relative">REDLINE</div>
                <div style="font:700 13px Arial,sans-serif;letter-spacing:4px;position:relative;margin:18px 0 0 8px">AUTO&nbsp;&amp;&nbsp;SPEED</div></div>
              <div style="display:flex;justify-content:space-between;align-items:center;background:#000;padding:9px 12px;font-weight:700;font-size:14px;letter-spacing:.5px">
                <span id="as-title"></span><span id="as-count" style="opacity:.85"></span></div>
              <div id="as-rows" style="max-height:min(52vh,456px);overflow:auto;scrollbar-width:none"></div>
              <div id="as-desc" style="margin-top:6px;background:rgba(0,0,0,.72);padding:10px 12px;font-size:13px;line-height:1.4;display:none"></div>
            </div>
            <div id="as-cart" style="position:absolute;right:3vw;bottom:5vh;width:min(330px,60vw);background:rgba(0,0,0,.72);padding:10px 12px;font-size:13px;cursor:default"></div>
            <div id="as-help" style="position:absolute;left:50%;bottom:2.2vh;transform:translateX(-50%);background:rgba(0,0,0,.55);padding:6px 12px;border-radius:4px;font-size:12px;white-space:nowrap;opacity:.9">
              ↑ ↓ / W S select · Enter pick · Backspace / Esc back · drag or ← → to turn the car · scroll to zoom</div>
            <div id="as-money" style="position:absolute;right:3vw;top:4vh;font:700 22px Arial,sans-serif;color:#9fe39f;text-shadow:0 2px 3px #000"></div>`;
        document.body.appendChild(el);
        this.el = el;
        for (const t of ['keydown', 'keyup']) window.addEventListener(t, this._keys, true);
        if (document.exitPointerLock) document.exitPointerLock();
        if (this.hooks.uiOpen) this.hooks.uiOpen(true);
        if (this.hooks.shopCam) this.hooks.shopCam(true);
        const A = AUTO_SHOP;
        this.view = new ShopView(v, { labelsEl: el.querySelector('#as-labels'), bounds: { x0: A.X0 + 0.6, x1: A.X1 - 0.6, z0: A.Z0 + 0.6, z1: A.Z1 - 0.6, y0: this.floor + 0.35, y1: this.floor + A.H - 0.4 } });
        // the mouse: drag the car round, scroll to zoom (over the menu it scrolls the menu), rows by hover and click
        let drag = null;
        el.addEventListener('mousedown', (e) => { e.stopPropagation(); if (!e.target.closest('#as-menu,#as-cart')) { drag = { x: e.clientX, y: e.clientY }; el.style.cursor = 'grabbing'; } });
        el.addEventListener('mousemove', (e) => { if (drag && this.view) { this.view.drag(e.clientX - drag.x, e.clientY - drag.y); drag = { x: e.clientX, y: e.clientY }; } });
        const up = () => { drag = null; if (this.el) this.el.style.cursor = 'grab'; };
        el.addEventListener('mouseup', up); el.addEventListener('mouseleave', up);
        el.addEventListener('wheel', (e) => { e.stopPropagation(); if (!e.target.closest('#as-rows') && this.view) this.view.zoom(e.deltaY > 0 ? 1.1 : 1 / 1.1); }, { passive: true });
        el.addEventListener('contextmenu', (e) => e.preventDefault());
        const rowsEl = el.querySelector('#as-rows');
        rowsEl.addEventListener('mousemove', (e) => { const r = e.target.closest('[data-i]'); if (r && +r.dataset.i !== this._top().sel) this._select(+r.dataset.i, false); });
        rowsEl.addEventListener('click', (e) => { const r = e.target.closest('[data-i]'); if (r) { this._select(+r.dataset.i, false); this._pick(); } });
        el.querySelector('#as-cart').addEventListener('click', (e) => { const r = e.target.closest('[data-rm]'); if (r) { this.order = this.order.filter((x) => x !== r.dataset.rm); this._refresh(); } });
        this._money();
        this._refresh();
        this._sound('menu');
    }
    close() {
        if (!this.el) return;
        this.el.remove();
        this.el = null;
        for (const t of ['keydown', 'keyup']) window.removeEventListener(t, this._keys, true);
        this._previewOff();
        if (!this.work) this._viewOff();
        if (this.hooks.uiOpen && !this.work) this.hooks.uiOpen(false);
        this._shut = true;                // (not again till the car's driven out and back in)
    }
    _viewOff() {
        if (this.view) { this.view.dispose(); this.view = null; }
        if (this.hooks.shopCam) this.hooks.shopCam(false);
    }
    _money() { const m = this.el && this.el.querySelector('#as-money'); if (m && this.wallet) m.textContent = '$' + this.wallet.balance.toFixed(2); }
    _stock() { const g = this.hooks.garage && this.hooks.garage(); return g ? g.stock : []; }
    /**
     * The body shop's job on this car: dents and parts knocked off (carCrash.js), broken glass, bullet holes and a
     * smoking engine (hook bodyDamage -> { dents 0.., windows, shot, fire }). null when there's nothing to fix.
     */
    _body() {
        const v = this.car, D = v && this.hooks.bodyDamage ? this.hooks.bodyDamage(v) : null;
        if (!D || (D.dents < 0.01 && !D.windows && !D.shot && !D.fire)) return null;
        const price = Math.round(180 + Math.min(4, D.dents) * 950 + D.windows * 240 + Math.min(900, D.shot / 6) + (D.fire ? 600 : 0));
        const why = [D.dents >= 0.01 && (D.dents > 1 ? 'heavy body damage' : D.dents > 0.35 ? 'dented panels' : 'a few dents'), D.windows && `${D.windows} broken window${D.windows > 1 ? 's' : ''}`, D.shot && 'bullet holes', D.fire && 'the engine fire'].filter(Boolean).join(', ');
        return { key: 'body', name: 'Body work and glass: fix the crash damage', price, why };
    }

    // ------------------------------------------------------------------------------------------ the keys -----
    _onKey(e) {
        if (e.type !== 'keydown' || this.work) return;
        const k = e.key;
        if (k === 'ArrowUp' || k === 'w' || k === 'W') this._select(this._top().sel - 1, true);
        else if (k === 'ArrowDown' || k === 's' || k === 'S') this._select(this._top().sel + 1, true);
        else if (k === 'PageUp') this._select(this._top().sel - 8, true);
        else if (k === 'PageDown') this._select(this._top().sel + 8, true);
        else if (k === 'Enter' || k === ' ') this._pick();
        else if (k === 'Backspace' || k === 'Escape' || k === 'q' || k === 'Q') this._back();
        else if (k === 'ArrowLeft' || k === 'a' || k === 'A') this.view && this.view.drag(-40, 0);
        else if (k === 'ArrowRight' || k === 'd' || k === 'D') this.view && this.view.drag(40, 0);
        else if (k === '+' || k === '=') this.view && this.view.zoom(1 / 1.12);
        else if (k === '-') this.view && this.view.zoom(1.12);
    }
    _top() { return this.stack[this.stack.length - 1]; }
    _back() {
        if (this.stack.length > 1) { this.stack.pop(); this._sound('back'); this._refresh(); }
        else this.close();
    }
    _select(i, scroll) {
        const n = this._rowsCache ? this._rowsCache.length : 0;
        if (!n) return;
        i = (i + n) % n;
        if (i === this._top().sel) return;
        this._top().sel = i;
        this._sound('tick');
        this._draw(scroll);
        this._hover();
    }
    _pick() {
        const r = this._rowsCache && this._rowsCache[this._top().sel];
        if (!r || r.dim) { this._sound('no'); return; }
        if (r.go) { r.go(); this._sound('pick'); }
        if (this.el) this._refresh();
    }

    // ------------------------------------------------------------------------------------------ the menus -----
    /** The rows of the menu on top: { label, right, tick (✓ fitted), cart (on the order), dim, go(), focus: { kind, id } }. */
    _rows() {
        const b = this.car && this.car.mech, top = this._top();
        if (!b) return [];
        const P = b.platform;
        const fitsHere = (kind) => PARTS.some((p) => p.kind === kind && fits(p, P).ok) && slotsOfKind(b, kind).length;
        if (top.type === 'root') {
            const rows = [];
            for (const [id, name, kinds] of CATS) {
                if (kinds && !kinds.some(fitsHere)) continue;
                const n = kinds ? this.order.filter((x) => kinds.includes(PART[x].kind)).length : id === 'service' ? this.services.size : this.own.length;
                rows.push({ label: name, right: n ? `🛒 ${n}` : '›', go: () => this._push(id, kinds), focus: { kind: kinds ? kinds.find(fitsHere) : null, cat: kinds } });
            }
            // crash damage: the body shop first, like a game's "Repair" row
            const body = this._body();
            if (body) { const on = this.services.has('body'); rows.unshift({ label: on ? 'Repair crash damage (on the order)' : 'Repair crash damage', sub: body.why, right: on ? '🛒' : '$' + body.price.toFixed(0), cart: on, go: () => { if (on) this.services.delete('body'); else this.services.add('body'); } }); }
            const plan = this._plan();
            if (plan && (plan.items.length || plan.svc.length)) rows.unshift({ label: 'Pay and do the work', right: '$' + plan.total.toFixed(0), hot: true, go: () => this._pay() });
            rows.push({ label: 'Leave', right: '', go: () => this.close() });
            return rows;
        }
        if (top.type === 'cat') {
            return top.kinds.filter(fitsHere).map((kind) => {
                const slots = slotsOfKind(b, kind), inst = b.parts[slots[0]];
                const ordered = this.order.find((x) => PART[x].kind === kind);
                return { label: kindName(kind), right: ordered ? '🛒' : inst ? '' : 'none', sub: ordered ? PART[ordered].name : inst ? PART[inst.id].name : 'nothing fitted', go: () => this.stack.push({ type: 'kind', kind, sel: 0 }), focus: { kind } };
            });
        }
        if (top.type === 'service') {
            const body = this._body();
            const rows = (body ? [body] : []).concat(serviceItems(b)).map((s) => {
                const on = this.services.has(s.key), price = s.key === 'worn' ? planWork(b, [], { worn: true }).total : s.price;
                return { label: s.name, sub: s.why, right: on ? '🛒' : '$' + price.toFixed(0), cart: on, go: () => { if (on) this.services.delete(s.key); else this.services.add(s.key); } };
            });
            return rows.length ? rows : [{ label: 'Nothing needs doing', dim: true }];
        }
        if (top.type === 'yours') {
            const st = this._stock();
            const rows = st.map((s, i) => {
                const p = PART[s.id], f = fits(p, P), on = this.own.includes(i);
                return f.ok ? { label: p.name, sub: `${Math.round(s.cond * 100)}% · labour only`, right: on ? '🛒' : 'labour', cart: on, go: () => { const k = this.own.indexOf(i); if (k >= 0) this.own.splice(k, 1); else this.own.push(i); }, focus: { kind: p.kind, id: p.id } }
                    : { label: p.name, sub: `doesn't fit: ${f.why}`, dim: true };
            });
            return rows.length ? rows : [{ label: 'Your garage shelf is empty', dim: true }];
        }
        // one kind's mods: what's fitted first, then everything that fits, cheapest first
        const kind = top.kind, slots = slotsOfKind(b, kind), n = slots.length;
        const fitted = b.parts[slots[0]] ? b.parts[slots[0]].id : null;
        const list = PARTS.filter((p) => p.kind === kind && fits(p, P).ok).sort((a, c) => a.price - c.price);
        const rows = [{ label: fitted ? 'Keep: ' + PART[fitted].name : 'Leave it empty', right: this.order.some((x) => PART[x].kind === kind) ? '' : '✓', tick: true, go: () => { this.order = this.order.filter((x) => PART[x].kind !== kind); }, focus: { kind, id: null } }];
        for (const p of list) {
            const all = slots.every((s) => b.parts[s] && b.parts[s].id === p.id), on = this.order.includes(p.id);
            if (all) continue;            // (that's the "Keep" row)
            const lab = slots.reduce((s, x) => s + labourFor(b, x, p.id), 0);
            rows.push({ label: p.name, sub: p.brand + (p.racing ? ' · racing' : ''), right: all ? '✓' : on ? '🛒' : '$' + (p.price * n + lab).toFixed(0), tick: all, cart: on, swatch: kind === 'paint' ? p.stats.color : null,
                go: all ? null : () => { if (on) this.order = this.order.filter((x) => x !== p.id); else { this.order = this.order.filter((x) => PART[x].kind !== kind); this.order.push(p.id); } }, focus: { kind, id: p.id } });
        }
        return rows;
    }
    _push(id, kinds) {
        if (id === 'service' || id === 'yours') { this.stack.push({ type: id, sel: 0 }); return; }
        const b = this.car.mech, live = kinds.filter((k) => slotsOfKind(b, k).length && PARTS.some((p) => p.kind === k && fits(p, b.platform).ok));
        if (live.length === 1) this.stack.push({ type: 'kind', kind: live[0], sel: 0 });
        else this.stack.push({ type: 'cat', kinds: live, name: (CATS.find((c) => c[0] === id) || [])[1], sel: 0 });
    }
    _title() {
        const t = this._top();
        if (t.type === 'root') return 'MOD SHOP';
        if (t.type === 'cat') return (t.name || '').toUpperCase();
        if (t.type === 'service') return 'SERVICE & REPAIRS';
        if (t.type === 'yours') return 'YOUR PARTS';
        return kindName(t.kind).toUpperCase();
    }
    _refresh() {
        if (!this.el) return;
        this._rowsCache = this._rows();
        const t = this._top();
        t.sel = Math.max(0, Math.min(this._rowsCache.length - 1, t.sel));
        this._draw(true);
        this._hover();
        this._cart();
        this._money();
    }
    _draw(scroll) {
        const rows = this._rowsCache, t = this._top(), box = this.el.querySelector('#as-rows');
        this.el.querySelector('#as-title').textContent = this._title();
        this.el.querySelector('#as-count').textContent = rows.length ? `${t.sel + 1} / ${rows.length}` : '';
        box.innerHTML = rows.map((r, i) => {
            const on = i === t.sel;
            const bg = on ? '#f1f1f1' : r.hot ? 'rgba(120,20,10,.82)' : 'rgba(0,0,0,.66)';
            const fg = on ? '#111' : r.dim ? 'rgba(255,255,255,.4)' : '#fff';
            const right = r.tick && r.right === '✓' ? `<span style="color:${on ? '#1f7a1f' : '#8fd18f'};font-weight:900">✓</span>` : r.right === '🛒' ? `<span style="color:${on ? '#b45300' : '#f2a900'};font-weight:700">ON ORDER</span>` : `<span style="font-weight:700">${r.right || ''}</span>`;
            const sw = r.swatch !== null && r.swatch !== undefined ? `<span style="width:14px;height:14px;border-radius:3px;background:#${r.swatch.toString(16).padStart(6, '0')};border:1px solid ${on ? '#555' : '#888'};flex:none;margin-right:8px"></span>` : '';
            return `<div data-i="${i}" style="display:flex;align-items:center;gap:6px;padding:${r.sub && on ? '6px' : '9px'} 12px;background:${bg};color:${fg};cursor:pointer;border-bottom:1px solid rgba(255,255,255,.04)">
                ${sw}<div style="flex:1;min-width:0"><div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:${on ? 700 : 500}">${r.label}</div>${r.sub && on ? `<div style="font-size:11px;opacity:.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${r.sub}</div>` : ''}</div>${right}</div>`;
        }).join('');
        if (scroll) { const r = box.querySelector(`[data-i="${t.sel}"]`); if (r) r.scrollIntoView({ block: 'nearest' }); }
    }

    /** The highlighted row: the camera to it, the mod put on the car to see, what it is and what else it needs. */
    _hover() {
        const r = this._rowsCache && this._rowsCache[this._top().sel], f = (r && r.focus) || {};
        const b = this.car && this.car.mech;
        if (!b || !this.view) return;
        this.previewId = f.id || null;
        this._previewOn();
        const kind = f.kind || null;
        const slots = kind ? slotsOfKind(b, kind) : [];
        let mode = kind && !OUTSIDE_KINDS.has(kind) ? 'exploded' : 'car';
        if (f.cat) {
            // a whole section: the exploded view if it's mostly inside the car, all of its parts lit
            const inside = f.cat.filter((k) => !OUTSIDE_KINDS.has(k)).length;
            mode = inside > f.cat.length / 2 ? 'exploded' : 'car';
            if (mode === 'exploded') { slots.length = 0; for (const k of f.cat) if (!OUTSIDE_KINDS.has(k)) slots.push(...slotsOfKind(b, k)); }
        }
        this.view.focus({ mode, kind: f.cat && mode === 'exploded' ? null : kind, slots });
        // the description
        const d = this.el.querySelector('#as-desc');
        const p = f.id ? PART[f.id] : null;
        if (!p) { d.style.display = r && r.sub && !f.cat ? 'block' : 'none'; if (r && r.sub) d.innerHTML = `<div style="opacity:.85">${r.sub}</div>`; return; }
        const n = slots.length, lab = slots.reduce((s, x) => s + labourFor(b, x, p.id), 0);
        const need = planWork(b, [p.id]).items.filter((x) => !x.asked), seen = new Set(), needs = [];
        for (const x of need) { if (seen.has(x.id)) continue; seen.add(x.id); needs.push(`<div style="color:#f2c76a">+ ${PART[x.id].name} <span style="opacity:.7">(${x.why})</span></div>`); }
        const bits = statBits(p);
        d.style.display = 'block';
        d.innerHTML = `<div style="font-weight:700">${p.name}</div>
            <div style="opacity:.75">${p.brand}${p.racing ? ' · RACING' : ''}${n > 1 ? ` · set of ${n}` : ''} · $${(p.price * n).toFixed(0)} + $${lab} labour</div>
            ${bits ? `<div style="color:#9cc3ff;margin-top:3px">${bits}</div>` : ''}
            ${needs.length ? `<div style="margin-top:5px;font-weight:700;color:#f2a900">Also needs</div>${needs.slice(0, 6).join('')}${needs.length > 6 ? `<div style="opacity:.6">+${needs.length - 6} more</div>` : ''}` : ''}`;
    }

    /** The car as it would be: what's on the order and the highlighted mod (carStyle.js draws it; the real build's untouched). */
    _previewOn() {
        const v = this.car, real = v && v.mech;
        if (!real) return;
        const ids = [...this.order];
        const st = this._stock();
        for (const i of this.own) if (st[i]) ids.push(st[i].id);
        const row = this._rowsCache && this._rowsCache[this._top().sel];
        const top = this._top();
        if (top.type === 'kind') { ids.splice(0, ids.length, ...ids.filter((x) => PART[x].kind !== top.kind)); if (this.previewId) ids.push(this.previewId); }
        else if (this.previewId) ids.push(this.previewId);
        void row;
        const key = ids.join(',');
        if (key === this._pvKey && v._styleBuild) return;
        this._pvKey = key;
        let pb = real;
        if (ids.length) {
            pb = CarBuild.from(JSON.parse(JSON.stringify(real.toJSON())));
            for (const id of ids) for (const s of slotsOfKind(pb, PART[id].kind)) pb.shopFit(s, id);
        }
        v._styleBuild = pb === real ? null : pb;
        if (this.view) this.view.setBuild(pb);
    }
    _previewOff() {
        const v = this.held && this.held.v;
        if (v && v._styleBuild) { v._styleBuild = null; v._styleKey = null; }
        this._pvKey = null;
    }

    _cart() {
        if (!this.el) return;
        const plan = this._plan(), box = this.el.querySelector('#as-cart');
        if (!plan || (!plan.items.length && !plan.svc.length)) { box.innerHTML = '<div style="font-weight:700;margin-bottom:2px">WORK ORDER</div><div style="opacity:.6">Nothing yet. Pick mods on the left: anything else they need is added here.</div>'; return; }
        const by = new Map();
        for (const it of plan.items) { const k = it.id; if (!by.has(k)) by.set(k, { id: k, n: 0, cost: 0, asked: it.asked, why: it.why, own: it.own }); const g = by.get(k); g.n++; g.cost += it.price + it.labour; }
        const rows = [];
        for (const g of by.values()) rows.push(`<div style="display:flex;justify-content:space-between;gap:8px;padding:2px 0;${g.asked ? '' : 'color:#f2c76a'}"><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${g.asked ? '' : '+ '}${PART[g.id].name}${g.n > 1 ? ' ×' + g.n : ''}</span><span style="white-space:nowrap">$${g.cost.toFixed(0)}${g.asked && !g.own ? ` <a data-rm="${g.id}" style="cursor:pointer;color:#f66;margin-left:4px">✕</a>` : ''}</span></div>`);
        for (const s of plan.svc) rows.push(`<div style="display:flex;justify-content:space-between;padding:2px 0"><span>${s.name}</span><span>$${s.price.toFixed(0)}</span></div>`);
        if (plan.tune) rows.push('<div style="color:#8fd18f;padding:2px 0">Dyno tune included</div>');
        for (const n of plan.notes) rows.push(`<div style="color:#f66;padding:2px 0">${n}</div>`);
        box.innerHTML = `<div style="font-weight:700;margin-bottom:4px">WORK ORDER</div><div style="max-height:30vh;overflow:auto">${rows.join('')}</div>
            <div style="border-top:1px solid rgba(255,255,255,.2);margin-top:6px;padding-top:6px;display:flex;justify-content:space-between;font-weight:700"><span>Parts $${plan.parts.toFixed(0)} · labour $${plan.labour.toFixed(0)}</span><span>$${plan.total.toFixed(0)}</span></div>
            <div style="opacity:.6;font-size:11px;margin-top:3px">"Pay and do the work" is at the top of the menu</div>`;
    }

    /** The plan for what's on the order (parts asked for, shelf parts, worn-part replacement). */
    _plan() {
        const b = this.car && this.car.mech;
        if (!b) return null;
        const st = this._stock(), ownIds = this.own.map((i) => st[i] && st[i].id).filter(Boolean);
        const plan = planWork(b, [...this.order, ...ownIds], { worn: this.services.has('worn') });
        // shelf parts: no part price (one slot each)
        const left = ownIds.slice();
        for (const it of plan.items) { const k = left.indexOf(it.id); if (k >= 0 && it.asked) { left.splice(k, 1); it.price = 0; it.own = true; } }
        plan.parts = plan.items.reduce((s, x) => s + x.price, 0);
        plan.svc = serviceItems(b).filter((s) => s.key !== 'worn' && this.services.has(s.key) && !(s.key === 'tune' && plan.tune));
        const body = this.services.has('body') ? this._body() : null;
        if (body) plan.svc.unshift(body);
        plan.total = plan.parts + plan.labour + plan.svc.reduce((s, x) => s + x.price, 0);
        return plan;
    }

    _pay() {
        const plan = this._plan();
        if (!plan || (!plan.items.length && !plan.svc.length)) return;
        if (plan.total > 0 && (!this.wallet || !this.wallet.spend(plan.total, AUTO_SHOP.NAME))) { this._flash('Card declined: not enough money', '#b33'); return; }
        // the shelf parts they've used come off your shelf
        const st = this._stock();
        for (const i of this.own.slice().sort((a, b) => b - a)) st.splice(i, 1);
        const g = this.hooks.garage && this.hooks.garage();
        if (g && this.own.length) g.dirty();
        this._previewOff();
        this._start(plan);
        this.close();
    }
    _flash(t, c) {
        const d = document.createElement('div');
        d.textContent = t;
        d.style.cssText = `position:absolute;left:50%;top:70px;transform:translateX(-50%);background:${c};color:#fff;padding:8px 14px;border-radius:6px;font-weight:600;z-index:2`;
        this.el.appendChild(d);
        setTimeout(() => d.remove(), 2500);
    }

    // ---------------------------------------------------------------------------------------- doing it -----
    _start(plan) {
        const v = this.car;
        const jobs = [];
        const seen = new Set();
        for (const it of plan.items) { const k = it.id; if (seen.has(k)) continue; seen.add(k); jobs.push((SLOT[it.slot].kind === 'paint' ? 'Painting: ' : 'Fitting: ') + PART[it.id].name); }
        for (const s of plan.svc) jobs.push(s.name);
        if (plan.tune) jobs.push('Dyno tune');
        const T = Math.max(3.5, Math.min(12, jobs.length * AUTO_SHOP.WORK_S));
        v.engineOn = false; if (v.mech) v.mech.stop();
        if (v.velocity) { v.velocity.x = 0; v.velocity.y = 0; } v.speed = 0;
        this.work = { v, plan, jobs, t: 0, T, x: v.position.x, z: v.position.z, yaw: v.yaw, sndT: 0 };
        if (this.hooks.uiOpen) this.hooks.uiOpen(true);
        // the camera stays on the car, turning slowly round it, the jobs ticking off in the corner
        if (this.view) { this.view.focus({ mode: 'car' }); this.view.auto = 0.22; this.view.zoomK = 1.1; }
        const ov = this.ov = document.createElement('div');
        ov.style.cssText = 'position:fixed;left:4vw;top:6vh;width:min(430px,88vw);z-index:2999;font:14px system-ui,Segoe UI,Arial,sans-serif;color:#eee;pointer-events:none';
        ov.innerHTML = `<div style="height:60px;background:linear-gradient(100deg,#7d140f,#c3261c 45%,#ea5a1b);display:flex;align-items:center;padding:0 14px;font:italic 900 26px Arial Black,Arial,sans-serif">REDLINE <span style="font:700 13px Arial,sans-serif;letter-spacing:2px;margin-left:10px">IS ON IT</span></div>
            <div style="background:rgba(0,0,0,.72);padding:10px 12px"><div id="as-jobs" style="max-height:46vh;overflow:hidden"></div>
            <div style="height:6px;background:#2c3036;margin-top:8px;overflow:hidden"><div id="as-bar" style="height:100%;width:0;background:#f2a900"></div></div></div>`;
        document.body.appendChild(ov);
        this._jobsView(0);
    }
    _jobsView(k) {
        const w = this.work, el = this.ov && this.ov.querySelector('#as-jobs');
        if (!w || !el) return;
        const done = Math.floor(k * w.jobs.length);
        el.innerHTML = w.jobs.map((j, i) => `<div style="padding:3px 0;${i < done ? 'color:#8fd18f' : i === done ? 'color:#fff' : 'opacity:.45'}">${i < done ? '✓' : i === done ? '🔧' : '·'} ${j}</div>`).join('');
        this.ov.querySelector('#as-bar').style.width = Math.round(k * 100) + '%';
    }
    _working(dt) {
        const w = this.work;
        w.t += dt;
        const v = w.v;
        // the car stays put on the bay while they work
        v.position.x = w.x; v.position.z = w.z; v.yaw = w.yaw; v.speed = 0; if (v.velocity) { v.velocity.x = 0; v.velocity.y = 0; }
        const k = Math.min(1, w.t / w.T);
        this._jobsView(k);
        w.sndT -= dt;
        if (w.sndT <= 0) { w.sndT = 0.35 + Math.random() * 0.6; this._sound(Math.random() < 0.7 ? 'gun' : 'clank'); }
        if (k < 1) return;
        // done
        const b = v.mech, res = applyPlan(b, w.plan);
        for (const s of w.plan.svc) { if (s.key === 'body') { if (this.hooks.repairBody) this.hooks.repairBody(v); } else doService(b, s.key); }
        const g = this.hooks.garage && this.hooks.garage();
        if (this.keepOld && g && res.off.length) { for (const o of res.off) g.stock.push(o); g.dirty(); }
        this.work = null;
        if (this.ov) { this.ov.remove(); this.ov = null; }
        this._viewOff();
        if (this.hooks.uiOpen) this.hooks.uiOpen(false);
        const bits = [];
        if (w.plan.items.length) bits.push(`${new Set(w.plan.items.map((x) => x.id)).size} parts fitted`);
        if (res.tuned && Object.keys(res.tuned).length) bits.push('tuned' + (res.tuned.boost ? ` (${res.tuned.boost} bar)` : ''));
        if (this.keepOld && res.off.length) bits.push(`${res.off.length} old parts sent to your garage`);
        if (b.flightSpec && b.flightSpec()) bits.push('K to fly');
        if (b.parts.spaceDrive) bits.push('fly up and hold O / Alt to fire the orbital drive');
        if (b.parts.nitrous || b.parts.rockets) bits.push('O / Alt: ' + [b.parts.nitrous && 'nitrous', b.parts.rockets && 'rockets'].filter(Boolean).join(' + '));
        this._say('✅ All done: ' + (bits.join(', ') || 'serviced'), 5500);
        this._sound('done');
    }

    _say(t, ms = 3500) { if (this.hooks.toast) this.hooks.toast(t, ms); }
    _sound(kind) {
        const ctx = this.hooks.audio && this.hooks.audio();
        if (!ctx) return;
        const t = ctx.currentTime, g = ctx.createGain();
        g.connect(ctx.destination);
        if (kind === 'gun' || kind === 'clank') {
            // an impact gun's rattle / a spanner dropped: noise through a band-pass, in bursts
            const len = Math.floor(ctx.sampleRate * (kind === 'gun' ? 0.45 : 0.15)), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
            for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (kind === 'gun' ? (Math.sin(i / ctx.sampleRate * 2 * Math.PI * 28) > 0 ? 1 : 0.25) : Math.exp(-i / (len * 0.2)));
            const src = ctx.createBufferSource(); src.buffer = buf;
            const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = kind === 'gun' ? 1400 : 3200; f.Q.value = kind === 'gun' ? 2 : 8;
            src.connect(f); f.connect(g);
            g.gain.setValueAtTime(kind === 'gun' ? 0.16 : 0.12, t);
            g.gain.exponentialRampToValueAtTime(0.001, t + len / ctx.sampleRate);
            src.start(t);
        } else if (kind === 'tick' || kind === 'pick' || kind === 'back' || kind === 'no' || kind === 'menu') {
            // the menu's clicks
            const o = ctx.createOscillator(); o.type = kind === 'no' ? 'square' : 'triangle'; o.connect(g);
            const f = { tick: 1250, pick: 880, back: 520, no: 180, menu: 660 }[kind];
            o.frequency.setValueAtTime(f, t);
            if (kind === 'pick' || kind === 'menu') o.frequency.setValueAtTime(f * 1.5, t + 0.06);
            const len = kind === 'tick' ? 0.04 : 0.14;
            g.gain.setValueAtTime(kind === 'tick' ? 0.035 : 0.06, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
            o.start(t); o.stop(t + len + 0.02);
        } else if (kind === 'done') {
            const o = ctx.createOscillator(); o.type = 'triangle'; o.connect(g);
            o.frequency.setValueAtTime(660, t); o.frequency.setValueAtTime(990, t + 0.12);
            g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
            o.start(t); o.stop(t + 0.45);
        }
    }

    /** Debug: you (and the car you're in) into the bay, facing in. */
    goTo(setPos) {
        const B = AUTO_SHOP.BAY, x = (B.x0 + B.x1) / 2, z = (B.z0 + B.z1) / 2;
        if (setPos) setPos(x, z, -Math.PI / 2);
        return { x, z };
    }
}

// ---------------------------------------------------------------------------------------------- helpers -----
function statBits(p) {
    const st = p.stats, b = [];
    if (st.power && st.power !== 1) b.push(`+${Math.round((st.power - 1) * 100)}% power`);
    if (st.boostMax && p.kind === 'turbo') b.push(`${st.boostMax} bar`);
    if (st.shot) b.push(`+${Math.round(st.shot * 100)}% power on the button${st.wet ? '' : ' (dry)'}`);
    if (st.flow && p.kind !== 'waterPump') b.push(`flow ${st.flow}x`);
    if (st.cap && p.kind !== 'flightCore') b.push(`holds ${Math.round(st.cap)} Nm`);
    if (st.grip && st.grip !== 1) b.push(`grip ${st.grip > 1 ? '+' : ''}${Math.round((st.grip - 1) * 100)}%`);
    if (st.kg) b.push(`${st.kg > 0 ? '+' : ''}${Math.round(st.kg * (p.kind === 'wheel' ? 4 : 1))} kg`);
    if (st.df) b.push(`downforce +${Math.round(st.df * 100)}%`);
    if (st.drag) b.push(`drag ${Math.round(st.drag * 100)}%`);
    if (st.mu && st.mu !== 1) b.push(`bite ${st.mu}x`);
    if (st.cool && st.cool !== 1) b.push(`cooling ${st.cool}x`);
    if (st.tunable) b.push('tunable');
    if (st.launch) b.push('launch control');
    if (st.climb) b.push(`climbs ${st.climb} m/s`);
    if (p.kind === 'flightCore') b.push(st.cap ? `${st.cap} min of flight` : 'never runs out');
    if (st.max) b.push(`flies ${Math.round(st.max * 3.6)} km/h, to ${st.ceiling} m`);
    if (st.wing) b.push(`+${Math.round((st.wing - 1) * 100)}% air speed`);
    if (st.thrust) b.push(`+${Math.round(st.thrust * 3.6)} km/h in the air`);
    if (st.glide) b.push('bank & glide like a plane (needs wings)');
    if (st.push) b.push(`+${Math.round(st.push * 3.6)} km/h for ${st.burn} s`);
    if (p.kind === 'spaceDrive') b.push(`${st.accel} m/s² thrust · Δv ${(st.dv / 1000).toFixed(0)} km/s ${st.dv >= 30000 ? '(the Moon and back)' : '(orbit, or the Moon one way)'}`);
    if (p.kind === 'heatShield') b.push(`takes ${(st.flux / 1e6).toFixed(1)} MW/m² ${st.ablate > 0.5 ? '(burns away: reline it)' : '(reusable)'}`);
    if (p.kind === 'lifeSupport') b.push(`${st.hours} h of air`);
    if (st.finish) b.push(st.finish);
    if (st.style) b.push(st.finish + ' finish');
    return b.join(' · ');
}

const KIND_NAMES = {
    turbo: 'Turbo', intercooler: 'Intercooler', nitrous: 'Nitrous', fuelDelivery: 'Injectors / carburettor', fuelPump: 'Fuel pump', ecu: 'ECU',
    pistons: 'Pistons & rods', head: 'Cylinder head', headGasket: 'Head gasket', camshaft: 'Camshaft', intake: 'Intake manifold', header: 'Exhaust manifold',
    timing: 'Timing belt', sparkPlugs: 'Spark plugs', ignition: 'Ignition', oilFilter: 'Oil filter', airFilter: 'Air filter',
    catalytic: 'Catalytic converter', muffler: 'Muffler', exhaustPipe: 'Exhaust pipe',
    clutch: 'Clutch', flywheel: 'Flywheel', gearbox: 'Gearbox', driveshaft: 'Driveshaft', axles: 'Axles', differential: 'Differential',
    pads: 'Brake pads', discs: 'Brake discs', brakeMaster: 'Brake master cylinder', shocks: 'Shocks', springs: 'Springs', swaybar: 'Anti-roll bars',
    wheel: 'Rims', tyre: 'Tyres', paint: 'Respray', spoiler: 'Spoiler', aero: 'Front splitter', seats: 'Seats', panels: 'Body panels', cage: 'Roll cage',
    liftFans: 'Lift fans', flightCore: 'Flight core', flightComp: 'Flight computer', wings: 'Wings', thrusters: 'Thrusters', glideKit: 'Control surfaces', rockets: 'Rocket boosters',
    spaceDrive: 'Orbital drive', lifeSupport: 'Life support', heatShield: 'Heat shield',
    radiator: 'Radiator', waterPump: 'Water pump', thermostat: 'Thermostat', hoses: 'Hoses', fanBelt: 'Fan belt', battery: 'Battery', alternator: 'Alternator', starter: 'Starter motor',
    motor: 'Motor', inverter: 'Inverter', pack: 'Battery pack'
};
function kindName(kind) { return KIND_NAMES[kind] || (SLOTS.find((s) => s.kind === kind) || { name: kind }).name.replace(/ \(.*\)$/, ''); }

function signTexture() {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 170;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 1024, 0);
    grad.addColorStop(0, '#b3261e'); grad.addColorStop(1, '#e2521a');
    g.fillStyle = grad; g.fillRect(0, 0, 1024, 170);
    g.fillStyle = '#111'; g.fillRect(0, 150, 1024, 20);
    g.fillStyle = '#fff'; g.font = 'italic 900 92px Arial Black, Arial, sans-serif'; g.textBaseline = 'middle';
    g.fillText('REDLINE', 40, 80);
    g.font = 'bold 54px Arial, sans-serif';
    g.fillText('AUTO & SPEED', 520, 82);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

export { CATS as AUTO_SHOP_CATS, shopOnly };
void SHOP;
