/**
 * Kaj Simulator - drive-thrus you can go through (McDonald's on East Wooster, Taco Bell): the menu board and speaker,
 * a window to pay at and a window to get the food from, each with someone working it.
 *
 * You drive up the restaurant's OSM drive-thru lane (cityNav.json, the one parkedCars.js queues cars on). Stopped at
 * the speaker, they ask for your order; you look at the board (driver's seat) and left click what you want, and you say
 * it (`say('you', ...)`). Drive on and they tell you the total. At the first window the worker leans out with the card
 * reader: a click pays (`pay(total)`). At the second, a moment later, the bag comes out and the food goes in your
 * inventory (`give(ids)`, DT_FOODS in driveThruMenu.js).
 *
 *  - `planDriveThru(lane, ring)` (pure, tested): where everything goes, from the lane and the building's footprint.
 *    The windows are on the walls the lane runs along on the driver's side: the middle of the first two such walls
 *    (the McDonald's model has its pay and food windows there), or 30 % / 72 % along one wall.
 *  - `DriveThrus`: builds the boards, windows and workers, runs each visit (`visit.state`: idle -> order -> toPay -> pay
 *    -> toPick -> cooking -> handing -> done), the hover / click on the board and a small HUD. Local only.
 */
import * as THREE from 'three';
import { DT_MENUS, paintMenu, paintOrderScreen, itemAt, orderTotals, orderLines } from './driveThruMenu.js';

export const DRIVE_THRUS = [
    { menu: 'mcd', osm: '182150769', shirt: 0x2a2a2c, base: 0xb89a78, side: 0xe9e7e1, trim: 0xb6babd, voice: 3101 },
    { menu: 'tb', osm: '321550265', shirt: 0x5b2ddb, base: 0xe6dcc8, side: 0xe6dcc8, trim: 0x5c2a86, voice: 7207 }
];
export const DT_CFG = Object.freeze({
    ORDER_R: 4.5,        // m from the speaker spot that counts as at it
    LEAVE_R: 7,          // further than this from it and you've driven on
    STOP_SPEED: 1.6,     // m/s: slower than this is stopped
    WIN_ALONG: 2.8,      // m either side of a window along the wall
    WIN_OUT: [0.5, 9],   // m out from the wall
    NEAR: 70,            // m from the lane: the queue stops taking new cars while you're this close
    BOARD_REACH: 12,     // m: further from the board than this and clicks don't order
    MAX_ITEMS: 24,
    COOK: [2.5, 5]       // s at the second window before the bag comes out
});

// ---------------------------------------------------------------- the plan
function laneGeom(lane) {
    const pts = lane.pts, n = pts.length / 2, cum = lane.cum || (() => { const c = new Float32Array(n); for (let i = 1; i < n; i++) c[i] = c[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]); return c; })();
    const len = cum[n - 1];
    const at = (s) => {
        s = Math.max(0, Math.min(len, s));
        let i = 1;
        while (i < n - 1 && cum[i] < s) i++;
        const ax = pts[i * 2 - 2], az = pts[i * 2 - 1], bx = pts[i * 2], bz = pts[i * 2 + 1], L = Math.max(1e-6, cum[i] - cum[i - 1]), t = (s - cum[i - 1]) / L;
        return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, tx: (bx - ax) / L, tz: (bz - az) / L, s };
    };
    const project = (x, z) => {
        let best = null;
        for (let i = 1; i < n; i++) {
            const ax = pts[i * 2 - 2], az = pts[i * 2 - 1], ex = pts[i * 2] - ax, ez = pts[i * 2 + 1] - az, l2 = ex * ex + ez * ez || 1e-9;
            const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)), px = ax + ex * t, pz = az + ez * t, d = Math.hypot(x - px, z - pz);
            if (!best || d < best.d) { const L = Math.sqrt(l2); best = { d, x: px, z: pz, s: cum[i - 1] + t * L, tx: ex / L, tz: ez / L }; }
        }
        return best;
    };
    return { len, at, project };
}

/** The footprint with edges that carry straight on (within 3 degrees) joined, as realBuildings.js does. */
function joinedEdges(ring) {
    const pts = ring.slice();
    for (let changed = true; changed && pts.length > 3;) {
        changed = false;
        for (let i = 0; i < pts.length; i++) {
            const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
            const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]), a2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
            if (Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1))) < 0.0524) { pts.splice(i, 1); changed = true; break; }
        }
    }
    return pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);
}

/**
 * Where a drive-thru's pieces go. lane: { pts (flat x, z in driving order), cum? }; ring: the restaurant's footprint.
 * @returns {{ order, board, windows: Array, len }|null} order: the speaker spot {x, z, s}; board {x, z, yaw} (its
 * face turned to the car); windows [pay, food]: {x, z (on the wall), nx, nz (out from it), tx, tz (along it, the way
 * you drive), stopX, stopZ, s}.
 */
export function planDriveThru(lane, ring) {
    const G = laneGeom(lane), walls = [];
    for (const [[ax, az], [bx, bz]] of joinedEdges(ring)) {
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 5) continue;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2, p = G.project(mx, mz);
        if (!p || p.d > 10) continue;
        const ex = (bx - ax) / L, ez = (bz - az) / L, along = ex * p.tx + ez * p.tz;
        if (Math.abs(along) < 0.8) continue;
        // on the driver's side (left of the way you drive)
        if ((mx - p.x) * p.tz + (mz - p.z) * -p.tx <= 0) continue;
        walls.push({ ax, az, bx, bz, L, s: p.s, fwd: along > 0 });
    }
    if (!walls.length) return null;
    walls.sort((a, b) => a.s - b.s);
    const spot = (w, f) => {
        const [sx, sz, ex, ez] = w.fwd ? [w.ax, w.az, w.bx, w.bz] : [w.bx, w.bz, w.ax, w.az];
        const x = sx + (ex - sx) * f, z = sz + (ez - sz) * f, tx = (ex - sx) / w.L, tz = (ez - sz) / w.L;
        const p = G.project(x, z);
        let nx = -tz, nz = tx;
        if ((p.x - x) * nx + (p.z - z) * nz < 0) { nx = -nx; nz = -nz; }
        // you stop on the lane beside it (the building's collider keeps cars off anything nearer); the window's bay
        // reaches out from the wall to just short of the car (laneOut: wall to the lane's middle)
        return { x, z, nx, nz, tx, tz, stopX: p.x, stopZ: p.z, laneOut: p.d, s: p.s };
    };
    const windows = walls.length >= 2 ? [spot(walls[0], 0.5), spot(walls[1], 0.5)] : [spot(walls[0], 0.3), spot(walls[0], 0.72)];
    const o = G.at(Math.max(3, windows[0].s - 15));
    const b = G.at(o.s + 1.2), lx = b.tz, lz = -b.tx;
    // the board stands left of the lane, its face turned to the car (to your right, a little back towards you)
    let fx = -lx - 0.35 * b.tx, fz = -lz - 0.35 * b.tz;
    const fl = Math.hypot(fx, fz); fx /= fl; fz /= fl;
    return { order: { x: o.x, z: o.z, s: o.s }, board: { x: b.x + lx * 2.7, z: b.z + lz * 2.7, yaw: Math.atan2(fx, fz) }, windows, len: G.len };
}

/** Whether a car at (x, z) is at window w (along the wall, a few metres out). */
export function atWindow(w, x, z) {
    const rx = x - w.x, rz = z - w.z, along = rx * w.tx + rz * w.tz, out = rx * w.nx + rz * w.nz;
    return Math.abs(along) < DT_CFG.WIN_ALONG && out > DT_CFG.WIN_OUT[0] && out < DT_CFG.WIN_OUT[1];
}

// ---------------------------------------------------------------- one visit (no three.js: tested on its own)
export class DriveThruVisit {
    /** @param {object} o { menu (id), plan, say(who 'crew'|'you', text), pay(total, label) -> bool, give(ids), rand } */
    constructor(o) {
        this.o = o;
        this.menu = DT_MENUS[o.menu];
        this.plan = o.plan;
        this.rand = o.rand || Math.random;
        this.reset();
    }

    reset() { this.state = 'idle'; this.order = []; this.timer = 0; this.nag = 0; this.warned = false; this.paidTotal = 0; }
    get total() { return orderTotals(this.menu.id, this.order).total; }
    _pick(list) { return list[Math.floor(this.rand() * list.length)]; }

    /** Each frame. car: { x, z, speed } (the car you're driving) or null. */
    step(dt, car) {
        const P = this.plan, st = this.state;
        const slow = car && Math.abs(car.speed) < DT_CFG.STOP_SPEED;
        const dOrder = car ? Math.hypot(car.x - P.order.x, car.z - P.order.z) : Infinity;
        const atPay = car && atWindow(P.windows[0], car.x, car.z), atPick = car && atWindow(P.windows[1], car.x, car.z);
        if (st === 'idle' || st === 'done') {
            if (st === 'done' && !atPick) this.state = 'idle';
            if (dOrder < DT_CFG.ORDER_R && slow && this.state === 'idle') {
                this.state = 'order'; this.order = []; this.nag = 0;
                this.o.say('crew', this._pick(this.menu.greet));
            }
        } else if (st === 'order') {
            if (this.nag > 0 && (this.nag -= dt) <= 0) this.o.say('crew', this._pick(['Anything else?', 'Will that complete your order?', 'Okay. Anything else for you?']));
            if (dOrder > DT_CFG.LEAVE_R) {
                if (!this.order.length) { this.reset(); return; }
                this.state = 'toPay';
                this.o.say('crew', `Your total is ${money(this.total)}. Please pull up to the first window.`);
            }
        } else if (st === 'toPay' || st === 'pay') {
            if (atPay && slow && st === 'toPay') { this.state = 'pay'; this.o.say('crew', `Hi there, that'll be ${money(this.total)}.`); }
            else if (st === 'pay' && !atPay) this.state = 'toPay';
            if (atPick && slow && !this.warned) { this.warned = true; this.o.say('crew', "You'll need to pay at the first window first."); }
            if (!car || dOrder > 90) this.reset();
        } else if (st === 'toPick') {
            if (atPick && slow) { this.state = 'cooking'; this.timer = DT_CFG.COOK[0] + this.rand() * (DT_CFG.COOK[1] - DT_CFG.COOK[0]); this.o.say('crew', this._pick(["Hi, it'll be just a moment.", "Hey, your food's coming right up.", 'One second, almost ready.'])); }
        } else if (st === 'cooking') {
            if (!atPick) { this.state = 'toPick'; return; }
            if ((this.timer -= dt) <= 0) { this.state = 'handing'; this.timer = 1.1; }
        } else if (st === 'handing') {
            if ((this.timer -= dt) <= 0) {
                const ids = this.order.map((k) => this.menu.items[k].id);
                this.o.give(ids, orderLines(this.menu.id, this.order));
                this.o.say('crew', this._pick(this.menu.bye));
                this.order = []; this.state = 'done';
            }
        }
    }

    /** You clicked what's under the crosshair (an item key or null). @returns {boolean} whether the click was taken */
    click(key) {
        if (this.state === 'order') {
            if (!key) return false;
            if (this.order.length >= DT_CFG.MAX_ITEMS) { this.o.say('crew', "I think that's all we can fit in one order."); return true; }
            this.order.push(key);
            this.o.say('you', this.order.length === 1 ? `Can I get ${this.menu.items[key].say}` : `and ${this.menu.items[key].say}`);
            this.nag = 3.2;
            return true;
        }
        if (this.state === 'pay') {
            const total = this.total;
            if (this.o.pay(total, `${this.menu.name} drive-thru`)) {
                this.paidTotal = total; this.state = 'toPick';
                this.o.say('crew', this._pick(['Thank you! Your order will be at the next window.', 'Thanks, pull up to the next window please.']));
            } else this.o.say('crew', "Sorry, it's saying your card was declined.");
            return true;
        }
        return false;
    }

    /** Takes the last thing off the order (while ordering). */
    undo() {
        if (this.state !== 'order' || !this.order.length) return false;
        const k = this.order.pop();
        this.o.say('you', `Actually, no ${this.menu.items[k].say.replace(/^(a|an|the) /, '')}`);
        return true;
    }
}
const money = (v) => {
    const d = Math.floor(v), c = Math.round((v - d) * 100);
    return `${d} dollars${c ? ` and ${c} cents` : ''}`;
};

// ---------------------------------------------------------------- the world
export class DriveThrus {
    /**
     * @param {object} o { scene, peds (PedestrianSystem: rigs for the workers), Person (salviaKit.js), parked (ParkedCars:
     *   its lanes), ground(x, z), say(who, text, restaurant), pay(total, label) -> bool, give(ids, lines, restaurant) }
     */
    constructor(o) {
        this.o = o;
        this.list = [];
        this.ray = new THREE.Raycaster();
        this.active = null;        // the restaurant whose visit is going on
        this.hover = null;
        this.line = null;          // { who, text, at }: the last thing said
        this._hud = null;
    }

    /** Finds the restaurants and their lanes and builds what's there (once the real buildings are in). */
    build(buildings) {
        for (const def of DRIVE_THRUS) {
            const b = buildings.find((x) => String(x.id) === def.osm);
            if (!b) { console.warn('[DriveThru] no building', def.osm); continue; }
            const lane = this._laneFor(b.ring);
            if (!lane) { console.warn('[DriveThru] no lane for', def.menu); continue; }
            const plan = planDriveThru(lane, b.ring);
            if (!plan) { console.warn('[DriveThru] no walls along the lane at', def.menu); continue; }
            const R = { def, b, lane, plan, menu: DT_MENUS[def.menu], hover: null, painted: '' };
            R.visit = new DriveThruVisit({
                menu: def.menu, plan,
                say: (who, text) => { this.line = { who, text, at: Date.now() }; this.o.say(who, text, R); },
                pay: (total, label) => this.o.pay(total, label),
                give: (ids, lines) => this.o.give(ids, lines, R)
            });
            this._buildBoard(R);
            R.windows = plan.windows.map((w, i) => this._buildWindow(R, w, i));
            this.list.push(R);
        }
        return this.list.length;
    }

    _laneFor(ring) {
        let best = null, bd = 12;
        for (const lane of this.o.parked.lanes) {
            for (let i = 0; i < lane.pts.length; i += 2) {
                const x = lane.pts[i], z = lane.pts[i + 1];
                for (let k = 0; k < ring.length; k++) {
                    const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % ring.length], ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1;
                    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)), d = Math.hypot(x - ax - ex * t, z - az - ez * t);
                    if (d < bd) { bd = d; best = lane; }
                }
            }
        }
        return best;
    }

    _buildBoard(R) {
        const M = R.menu, P = R.plan.board, y = this.o.ground(P.x, P.z);
        const g = R.boardGroup = new THREE.Group();
        g.position.set(P.x, y, P.z);
        g.rotation.y = P.yaw;
        const W = M.id === 'mcd' ? 2.5 : 2.0, H = W * M.H / M.W, y0 = M.id === 'mcd' ? 0.95 : 0.75;
        const dark = new THREE.MeshStandardMaterial({ color: 0x26272b, roughness: 0.6, metalness: 0.3 });
        const add = (geo, mat, x, yy, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, yy, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
        add(new THREE.BoxGeometry(W + 0.14, H + 0.14, 0.2), dark, 0, y0 + H / 2, -0.1);
        add(new THREE.BoxGeometry(0.18, y0, 0.18), dark, 0, y0 / 2, -0.1);
        if (M.id === 'mcd') add(new THREE.BoxGeometry(0.06, H + 0.14, 0.22), dark, 0, y0 + H / 2, -0.09);   // (the bezel between the two panels)
        const c = R.canvas = document.createElement('canvas');
        c.width = M.W; c.height = M.H;
        R.tex = new THREE.CanvasTexture(c);
        R.tex.colorSpace = THREE.SRGBColorSpace;
        R.tex.anisotropy = 4;
        R.screen = add(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: R.tex, toneMapped: false }), 0, y0 + H / 2, 0.002);
        R.screen.castShadow = false;
        R.screenSize = { W, H };
        // the speaker: a post nearer the car, at the driver's window, and McDonald's little order screen on it
        const sp = new THREE.Group();
        sp.position.set(0.9, 0, 0.9);
        g.add(sp);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.25, 0.22), dark); post.position.y = 0.62; sp.add(post);
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.42, 0.16), new THREE.MeshStandardMaterial({ color: M.id === 'mcd' ? 0xd8202a : 0x5b2ddb, roughness: 0.5 }));
        box.position.set(0, 1.25, 0.04); sp.add(box);
        const grille = new THREE.Mesh(new THREE.CircleGeometry(0.11, 18), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 }));
        grille.position.set(0, 1.27, 0.125); sp.add(grille);
        if (M.id === 'mcd') {
            const oc = R.ocCanvas = document.createElement('canvas');
            oc.width = 512; oc.height = 400;
            R.ocTex = new THREE.CanvasTexture(oc);
            R.ocTex.colorSpace = THREE.SRGBColorSpace;
            const frame = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.5, 0.1), dark); frame.position.set(0, 1.78, 0); sp.add(frame);
            const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.44), new THREE.MeshBasicMaterial({ map: R.ocTex, toneMapped: false }));
            scr.position.set(0, 1.78, 0.052); sp.add(scr);
            post.scale.y = 1.25; post.position.y = 0.78;
        }
        this.o.scene.add(g);
        g.updateMatrixWorld(true);
        this._paint(R, true);
    }

    _buildWindow(R, w, i) {
        const def = R.def, y = Math.min(...R.b.ring.map(([x, z]) => this.o.ground(x, z)));
        const g = new THREE.Group();
        g.position.set(w.x, y, w.z);
        g.rotation.y = Math.atan2(w.nx, w.nz);     // local +z out of the wall, +x along it
        const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o });
        const add = (geo, mat, x, yy, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, yy, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
        // a bay out from the wall to about a metre short of the car's door: its front is the window
        const D = Math.max(0.62, Math.min(4.5, (w.laneOut || 2.6) - 2.1)), Wd = 1.8, wallC = std(def.base);
        add(new THREE.BoxGeometry(Wd, 1.0, D), wallC, 0, 0.5, D / 2);                                           // the base, legs hidden behind it
        add(new THREE.BoxGeometry(Wd + 0.1, 0.06, 0.3), std(def.trim), 0, 1.03, D + 0.1);                       // the counter
        add(new THREE.BoxGeometry(Wd + 0.1, 0.12, D + 0.04), std(def.trim), 0, 2.33, D / 2);                    // the roof (under McDonald's own canopy)
        for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.1, 1.3, D), std(def.side), sx * (Wd / 2 - 0.05), 1.65, D / 2);   // its sides
        const back = add(new THREE.PlaneGeometry(Wd - 0.2, 1.3), new THREE.MeshBasicMaterial({ color: 0xe9dcc0 }), 0, 1.65, Math.max(0.03, D - 1.0));   // the lit kitchen behind them
        back.castShadow = false;
        const glassMat = new THREE.MeshStandardMaterial({ color: 0xbfd8e6, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.2, depthWrite: false });
        add(new THREE.PlaneGeometry(Wd / 2 - 0.06, 1.28), glassMat, -Wd / 4, 1.7, D - 0.04).castShadow = false;
        const slide = add(new THREE.PlaneGeometry(Wd / 2 - 0.06, 1.28), glassMat, Wd / 4, 1.7, D - 0.02);
        slide.castShadow = false;
        this.o.scene.add(g);
        // the worker, standing in the window (the base hides their legs)
        let person = null;
        if (this.o.Person && this.o.peds) {
            person = new this.o.Person(this.o.peds, this.o.scene, (def.voice * 7 + i * 131) | 0, 'adult', def.shirt);
            const px = w.x + w.nx * (D - 0.32), pz = w.z + w.nz * (D - 0.32);
            person.place(px, pz, Math.atan2(w.nx, w.nz));
            person.mesh.position.y = y;
            person.bag = this._bag(def);
            person.reader = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, 0.15), std(0x111111));
        }
        return { w, group: g, slide, slideX: Wd / 4, person, reach: 0 };
    }

    _bag(def) {
        const g = new THREE.Group(), paper = new THREE.MeshStandardMaterial({ color: def.menu === 'mcd' ? 0xc49a63 : 0x6d2ee0, roughness: 0.9 });
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.32, 0.16), paper); m.position.y = -0.14; g.add(m);
        const band = new THREE.Mesh(new THREE.BoxGeometry(0.262, 0.08, 0.162), new THREE.MeshStandardMaterial({ color: def.menu === 'mcd' ? 0xffbc0d : 0xffffff })); band.position.y = -0.1; g.add(band);
        return g;
    }

    _paint(R, force = false) {
        const V = R.visit, key = `${R.hover}|${V.order.join(',')}`;
        if (!force && key === R.painted) return;
        R.painted = key;
        paintMenu(R.menu.id, R.canvas, { hover: R.hover, order: V.order });
        R.tex.needsUpdate = true;
        if (R.ocCanvas) { paintOrderScreen(R.menu.id, R.ocCanvas, V.order); R.ocTex.needsUpdate = true; }
    }

    /** Each frame. car: the vehicle you're driving (or null); camera: the view (for what's under the crosshair). */
    update(dt, car, camera) {
        const c = car ? { x: car.position.x, z: car.position.z, speed: car.speed } : null;
        this.active = null;
        for (const R of this.list) {
            // (the queue's cars hold off while you're using it: parkedCars.js `lane.player`)
            const near = !!c && Math.hypot(c.x - R.plan.order.x, c.z - R.plan.order.z) < DT_CFG.NEAR;
            R.lane.player = near;
            if (!near && R.visit.state === 'idle') { this._workers(R, dt); continue; }
            R.visit.step(dt, c);
            if (R.visit.state !== 'idle') this.active = R;
            // what's under the crosshair on the board, while ordering
            R.hover = null;
            if (R.visit.state === 'order' && camera && camera.position.distanceTo(R.screen.getWorldPosition(_v)) < DT_CFG.BOARD_REACH) {
                this.ray.setFromCamera(_center, camera);
                const hit = this.ray.intersectObject(R.screen, false)[0];
                if (hit && hit.uv) R.hover = itemAt(R.menu.id, hit.uv.x * R.menu.W, (1 - hit.uv.y) * R.menu.H);
            }
            this._paint(R);
            this._workers(R, dt);
        }
        this._updateHud();
    }

    _workers(R, dt) {
        const st = R.visit.state;
        (R.windows || []).forEach((W, i) => {
            const P = W.person;
            const busy = i === 0 ? st === 'pay' : st === 'handing' || st === 'cooking';
            const reachTo = i === 0 ? (st === 'pay' ? 1 : 0) : (st === 'handing' ? 1 : 0);
            W.reach += (reachTo - W.reach) * Math.min(1, dt * 4);
            // the window slides open while they're serving you
            W.slide.position.x += ((busy ? -W.slideX + 0.1 : W.slideX) - W.slide.position.x) * Math.min(1, dt * 3);
            if (!P) return;
            const want = i === 0 ? (st === 'pay' ? P.reader : null) : (st === 'handing' ? P.bag : null);
            if (P.held !== want) P.hold(want);
            P.reach = W.reach;
            P.update(dt);
        });
    }

    /** A left click (in a car). @returns {boolean} whether the drive-thru took it */
    click() {
        const R = this.active;
        if (!R) return false;
        if (R.visit.state === 'order') return R.visit.click(R.hover);
        if (R.visit.state === 'pay') return R.visit.click(null);
        return false;
    }

    undo() { return !!this.active && this.active.visit.undo(); }

    // ---------------------------------------------------------------- the HUD: what's going on, the order, a crosshair
    _updateHud() {
        if (typeof document === 'undefined') return;
        if (!this._hud) {
            const el = (css) => { const d = document.createElement('div'); d.style.cssText = css; document.body.appendChild(d); return d; };
            this._hud = {
                panel: el('position:fixed;right:18px;top:120px;width:300px;padding:12px 14px;border-radius:10px;background:rgba(12,12,16,0.82);color:#f2f2f2;font:14px/1.35 Arial,sans-serif;z-index:40;display:none;pointer-events:none;box-shadow:0 4px 18px rgba(0,0,0,0.4)'),
                dot: el('position:fixed;left:50%;top:50%;width:8px;height:8px;margin:-4px 0 0 -4px;border-radius:50%;background:#fff;box-shadow:0 0 0 2px rgba(0,0,0,0.6);z-index:40;display:none;pointer-events:none'),
                tip: el('position:fixed;left:50%;top:50%;transform:translate(-50%,16px);padding:3px 8px;border-radius:6px;background:rgba(0,0,0,0.75);color:#fff;font:bold 14px Arial,sans-serif;z-index:40;display:none;pointer-events:none;white-space:nowrap'),
                html: ''
            };
        }
        const H = this._hud, R = this.active;
        const st = R ? R.visit.state : 'idle';
        H.dot.style.display = st === 'order' ? 'block' : 'none';
        const it = R && R.hover ? R.menu.items[R.hover] : null;
        H.tip.style.display = it ? 'block' : 'none';
        if (it) H.tip.textContent = `${it.name}  $${it.price.toFixed(2)}`;
        if (!R) { H.panel.style.display = 'none'; H.html = ''; return; }
        const V = R.visit, t = orderTotals(R.menu.id, V.order);
        const hint = {
            order: V.order.length ? 'Click more items, or drive on to pay. Backspace: take the last one off.' : 'Look at the menu board and click what you want.',
            toPay: `Pull up to the first window to pay $${t.total.toFixed(2)}.`,
            pay: `Click to pay $${t.total.toFixed(2)}.`,
            toPick: 'Pull up to the next window for your food.',
            cooking: 'Wait at the window...', handing: 'Here it comes.', done: 'Enjoy!'
        }[st] || '';
        const lines = orderLines(R.menu.id, V.order).map(([n, c, p]) => `<div style="display:flex;justify-content:space-between;gap:8px"><span>${c > 1 ? c + '× ' : ''}${esc(n)}</span><span>$${p.toFixed(2)}</span></div>`).join('');
        // the last thing said (the voices can be off), for a few seconds
        const L = this.line && Date.now() - this.line.at < 6000 ? this.line : null;
        const said = L ? `<div style="margin-bottom:8px;font-style:italic;color:${L.who === 'you' ? '#9fd3ff' : '#ffe9a8'}">${L.who === 'you' ? 'You' : 'Crew'}: “${esc(L.text)}”</div>` : '';
        const html = `<div style="font-weight:bold;font-size:16px;color:${R.menu.accent};margin-bottom:6px">${esc(R.menu.name)} drive-thru</div>${said}${lines}`
            + (V.order.length ? `<div style="border-top:1px solid #555;margin-top:6px;padding-top:4px;display:flex;justify-content:space-between"><span>Total (with tax)</span><b>$${t.total.toFixed(2)}</b></div>` : '')
            + `<div style="margin-top:8px;color:#bbb">${esc(hint)}</div>`;
        if (html !== H.html) { H.panel.innerHTML = html; H.html = html; }
        H.panel.style.display = 'block';
    }

    stats() { return this.list.map((R) => ({ menu: R.menu.id, lane: R.lane.id, state: R.visit.state, order: R.visit.order.slice(), plan: R.plan })); }
}
const _v = new THREE.Vector3(), _center = new THREE.Vector2(0, 0);
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
