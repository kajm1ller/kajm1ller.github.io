/**
 * The people in Walmart (walmart.js runs this while you're in or near the store): shoppers and the staff, all town
 * pedestrians made by PedestrianSystem.spawnControlled (state 'bar', so they can be talked to, punched, shot, killed;
 * this is their `barCtl`: updatePed moves and poses them).
 *
 * Shoppers come in through the vestibules (most pushing a cart, a few on a scooter), shop a few departments (they stand
 * at the shelf, reach, and the stock really goes), queue at an open lane or a self-checkout and pay, then walk out to
 * the lot (now and then leaving the cart in a parking space) and are gone. Staff wear the blue vest: cashiers at the
 * open lanes, greeters at both doors, stockers refilling empty shelves, floor walkers, and people behind the deli,
 * bakery, pharmacy, service desk, vision center, jewelry counter and Subway. They all hate it here and say so
 * (walmartLines.js).
 */
import { resetRig, poseWalk, poseIdle, poseSeated } from '../avatarPose.js';
import { findPath, nearestOpen, lineClear } from './walmartLayout.js';
import { WORKER_LINES, SHOPPER_LINES, LineDeck } from './walmartLines.js';
import { PRODUCT_BY_ID } from './walmartCatalog.js';

export const PEOPLE = { SHOPPERS: 34, STAFFED_LANES: 9, STOCKERS: 5, WALKERS: 4, SPAWN_EVERY: 3.5, BARK_GAP: 9, PATHS_PER_FRAME: 2 };
const STYLES = ['adult', 'adult', 'adult', 'older', 'student', 'athlete', 'adult', 'older'];
const VEST = 0x0071ce;

export class WalmartPeople {
    /** `store` is the Walmart (layout L, y0, carts, scooters, takeFrom, restock, hooks). */
    constructor(store) {
        this.s = store;
        this.list = [];
        this.active = false;
        this.spawnT = 0;
        this.barkT = 4;
        this.pathQueue = [];
        this.decks = {};
        for (const k of Object.keys(WORKER_LINES)) this.decks[k] = new LineDeck(WORKER_LINES[k]);
        this.shopperDeck = new LineDeck(SHOPPER_LINES);
        // something scared one of ours (pedestrians.js set them 'fleeing'): take them back, so they run out by a
        // door on the store's grid rather than through the walls as an ordinary pedestrian
        this.onPanic = (ped) => {
            const p = ped.wmPerson;
            if (!p || ped.isDead || ped.barCtl !== this) return;
            p.panic = true;
            ped.state = 'bar';
            if (ped.ai) ped.ai.lastState = 'bar';
        };
    }

    line(kind, fill = {}) { return this.decks[kind].next({ hours: String(2 + Math.floor(Math.random() * 6)), aisle: String(1 + Math.floor(Math.random() * 60)), ...fill }); }

    // ------------------------------------------------------------------------------------------- population
    /** Fills the store (staff first, shoppers already about the floor). */
    start() {
        if (this.active) return;
        this.active = true;
        const L = this.s.L;
        // cashiers at the open lanes (the first few lanes), greeters, counter staff, stockers, floor walkers
        let staffed = 0;
        for (const ln of L.lanes) {
            ln.staff = null;
            ln.queue = [];
            ln.busy = null;
            if (ln.self) continue;
            ln.open = staffed < PEOPLE.STAFFED_LANES && ln.n % 3 !== 0;
            if (ln.open) { staffed++; ln.staff = this._worker('cashier', ln.cashier.x, ln.cashier.z, -Math.PI / 2, { lane: ln }); }
        }
        L.spots.greeters.forEach((g) => this._worker('greeter', g.x, g.z, Math.atan2(g.look[0] - g.x, g.look[1] - g.z), {}));
        for (const c of L.counters) {
            if (c.kind === 'subway' && this.s.subwayClosed) continue;   // (you shot them: nobody works there any more)
            const n = c.kind === 'pharmacy' || c.kind === 'subway' || c.kind === 'vision' ? 2 : 1;
            for (let k = 0; k < n; k++) {
                const x = c.x0 + (k + 1) * (c.x1 - c.x0) / (n + 1), z = c.staffZ !== undefined ? c.staffZ : c.z1 + 0.7;
                this._worker('counter', x, z, c.staffYaw !== undefined ? c.staffYaw : Math.PI, { counter: c });
            }
        }
        const jewel = L.fixtures.filter((f) => f.type === 'case');
        if (jewel.length) {
            const xs = jewel.map((f) => (f.x0 + f.x1) / 2), zs = jewel.map((f) => (f.z0 + f.z1) / 2);
            this._worker('counter', xs.reduce((a, b) => a + b) / xs.length, zs.reduce((a, b) => a + b) / zs.length + 0.3, 0, {});
        }
        for (let k = 0; k < PEOPLE.STOCKERS; k++) { const sp = this._randomShop(); if (sp) this._worker('stocker', sp.x, sp.z, 0, {}); }
        for (let k = 0; k < PEOPLE.WALKERS; k++) { const sp = this._randomShop(); if (sp) this._worker('walker', sp.x, sp.z, 0, {}); }
        // shoppers already in the aisles
        for (let k = 0; k < PEOPLE.SHOPPERS * 0.75; k++) this._shopper(true);
    }

    stop() {
        if (!this.active) return;
        this.active = false;
        for (const p of this.list.slice()) this._remove(p);
        this.list.length = 0;
        for (const ln of this.s.L.lanes) { ln.queue = []; ln.busy = null; ln.staff = null; }
    }

    _spawn(x, z, yaw, style) {
        const peds = this.s.o.pedestrians;
        const ped = peds.spawnControlled(x, z, this.s.y0, yaw, style, this);
        ped.floorY = this.s.y0;
        return ped;
    }

    _worker(role, x, z, yaw, extra) {
        const ped = this._spawn(x, z, yaw, 'worker');
        const rig = ped.mesh.userData.rig;
        // the blue Walmart vest (Subway's people in black)
        // (the pharmacists in white coats)
        const sub = extra.counter && extra.counter.kind === 'subway', rx = extra.counter && extra.counter.kind === 'pharmacy';
        if (rig) for (const b of rig.bindings) if (b.part === 'torso' || ((sub || rx) && b.part === 'upperArm')) { b.color = b.color.clone(); b.color.setHex(sub ? 0x1b1c1d : rx ? 0xf4f5f2 : VEST); }
        const p = { ped, role, staff: true, x, z, yaw, home: { x, z, yaw }, phase: 'post', timer: 2 + Math.random() * 6, t: Math.random() * 10, path: null, pi: 0, speed: 1.05 + Math.random() * 0.2, ...extra };
        ped.wmPerson = p;
        this.list.push(p);
        return p;
    }

    /** A shopper standing in a line (Customer Service): walks straight to `home` and waits there; walmartServices.js moves them up. */
    queuer(x, z, yaw) {
        const style = STYLES[Math.floor(Math.random() * STYLES.length)];
        const ped = this._spawn(x, z, yaw, style);
        const p = { ped, role: 'queue', staff: false, x, z, yaw, home: { x, z, yaw }, phase: 'post', timer: 0, t: Math.random() * 10, path: null, pi: 0, speed: 1.2, items: [], stops: 0 };
        ped.wmPerson = p;
        this.list.push(p);
        return p;
    }
    /** Done waiting: off they go, out of the store. */
    leaveQueue(p) { p.role = 'shopper'; p.stops = 0; this._toExit(p); }

    _randomShop() {
        const sh = this.s.L.spots.shop;
        return sh.length ? sh[Math.floor(Math.random() * sh.length)] : null;
    }

    /** A shopper: in the aisles already (`inside`) or coming in at a door. */
    _shopper(inside = false) {
        const L = this.s.L;
        let x, z;
        const e = L.entrances[Math.floor(Math.random() * L.entrances.length)];
        if (inside) { const sp = this._randomShop(); if (!sp) return null; x = sp.x; z = sp.z; }
        else { x = (e.x0 + e.x1) / 2 + (Math.random() - 0.5) * 6; z = e.zOut - 6 - Math.random() * 3; }
        const style = STYLES[Math.floor(Math.random() * STYLES.length)];
        const ped = this._spawn(x, z, Math.PI, style);
        const p = { ped, role: 'shopper', staff: false, phase: 'shop', timer: 0, t: Math.random() * 10, path: null, pi: 0, speed: 1.2 + Math.random() * 0.35, items: [],
            stops: 2 + Math.floor(Math.random() * 5), cart: null, scooter: null, entrance: e };
        const r = Math.random();
        if (style === 'older' && r < 0.35 && this.s.scooters) {
            p.scooter = this.s.scooters.add(x, z, Math.PI);
            p.scooter.by = p;
            p.scooter.npc = true;
            p.speed = 1.6;
        } else if (r < 0.7 && this.s.carts) {
            p.cart = this.s.carts.add(x, z + 1, Math.PI);
            if (p.cart) p.cart.by = p;
        }
        ped.wmPerson = p;
        this.list.push(p);
        this._nextStop(p);
        return p;
    }

    _remove(p) {
        const i = this.list.indexOf(p);
        if (i >= 0) this.list.splice(i, 1);
        if (p.cart) {
            if (p.leaveCart) { p.cart.by = null; p.cart.vx = p.cart.vz = 0; }
            else { const k = this.s.carts.list.indexOf(p.cart); if (k >= 0) this.s.carts.list.splice(k, 1); }
            p.cart = null;
        }
        if (p.scooter) {
            const k = this.s.scooters.list.indexOf(p.scooter);
            if (k >= 0) { this.s.scooters.list.splice(k, 1); this.s.scooter_remove(p.scooter); }
            p.scooter = null;
        }
        if (p.lane) this._leaveLane(p);
        const ped = p.ped;
        if (ped && ped.state === 'bar' && !ped.isDead) this.s.o.pedestrians.removePed(ped);
        if (ped) ped.wmPerson = null;
    }

    // ------------------------------------------------------------------------------------------- planning
    _goTo(p, x, z, then) {
        p.goal = { x, z };
        p.tail = null;
        p.then = then;
        p.phase = 'wait_path';
        p.path = null;
        this.pathQueue.push(p);
    }
    _nextStop(p) {
        if (p.stops > 0) {
            p.stops--;
            // somewhere nearby next (one of the dozen nearest of a few dozen picked at random), not across the store
            const pos = p.ped.position;
            const pick = [];
            for (let k = 0; k < 40; k++) { const s = this._randomShop(); if (s) pick.push(s); }
            pick.sort((a, b) => Math.hypot(a.x - pos.x, a.z - pos.z) - Math.hypot(b.x - pos.x, b.z - pos.z));
            const sp = pick[Math.floor(Math.random() * Math.min(6, pick.length))];
            if (!sp) { this._toCheckout(p); return; }
            p.stop = sp;
            this._goTo(p, sp.x, sp.z, 'browse');
        } else this._toCheckout(p);
    }
    _toCheckout(p) {
        const lanes = this.s.L.lanes.filter((l) => l.open && (l.self || l.staff));
        if (!lanes.length || !p.items.length) { this._toExit(p); return; }
        // the shortest queue (a scooter's too wide for self-checkout)
        lanes.sort((a, b) => (a.queue.length + (a.busy ? 1 : 0) + (a.self ? 0.5 : 0)) - (b.queue.length + (b.busy ? 1 : 0) + (b.self ? 0.5 : 0)));
        const ln = lanes.find((l) => !(l.self && p.scooter)) || lanes[0];
        p.lane = ln;
        ln.queue.push(p);
        const at = this._queueSpot(ln, ln.queue.length - 1);
        this._goTo(p, at.x, at.z, 'queue');
    }
    /** Where the i-th in a lane's queue stands: back from the lane into the store. */
    _queueSpot(ln, i) {
        return { x: ln.queueAt.x, z: ln.queueAt.z + i * 1.35 };
    }
    _leaveLane(p) {
        const ln = p.lane;
        if (!ln) return;
        const i = ln.queue.indexOf(p);
        if (i >= 0) ln.queue.splice(i, 1);
        if (ln.busy === p) ln.busy = null;
        p.lane = null;
    }
    _toExit(p) {
        // the nearer door when running, else the one they came in by
        const pos = p.ped.position, ents = this.s.L.entrances;
        const near = ents.reduce((a, b) => (Math.abs((b.x0 + b.x1) / 2 - pos.x) < Math.abs((a.x0 + a.x1) / 2 - pos.x) ? b : a));
        const e = p.panic ? near : p.entrance || near;
        const c = (e.x0 + e.x1) / 2 + (Math.random() - 0.5) * 3;
        p.leaveCart = !!p.cart && Math.random() < 0.3;
        // the grid only reaches a strip of sidewalk outside the doors: path to just outside the door, then on
        // into the lot in a straight line (a goal off the grid found no path, and they walked straight at it,
        // through the wall)
        this._goTo(p, c, e.zOut - 4, 'gone');
        p.tail = [c + (Math.random() - 0.5) * 6, e.zOut - 14 - Math.random() * 20];
    }

    // ------------------------------------------------------------------------------------------- each frame
    update(dt, player) {
        if (!this.active) return;
        // a couple of path searches a frame (the grid's A*)
        for (let k = 0; k < PEOPLE.PATHS_PER_FRAME && this.pathQueue.length; k++) {
            const p = this.pathQueue.shift();
            if (!this.list.includes(p) || p.phase !== 'wait_path') continue;
            const pos = p.ped.position;
            p.path = findPath(this.s.L.grid, pos.x, pos.z, p.goal.x, p.goal.z, 40000) || [[p.goal.x, p.goal.z]];
            if (p.tail) { p.path.push(p.tail); p.tail = null; }
            p.pi = 0;
            p.phase = 'walk';
        }
        // more shoppers coming in now and then
        this.spawnT -= dt;
        const shoppers = this.list.filter((p) => p.role === 'shopper').length;
        if (this.spawnT <= 0 && shoppers < PEOPLE.SHOPPERS) { this.spawnT = PEOPLE.SPAWN_EVERY * (0.5 + Math.random()); this._shopper(false); }
        // people who were made into ordinary pedestrians (fled, fought, died): ours no more
        for (const p of this.list.slice()) {
            const ped = p.ped;
            if (!ped || ped.isDead || ped.state !== 'bar' || ped.barCtl !== this) {
                const i = this.list.indexOf(p);
                if (i >= 0) this.list.splice(i, 1);
                if (p.lane) this._leaveLane(p);
                if (p.cart) { p.cart.by = null; p.cart = null; }
                if (p.scooter) { p.scooter.by = null; p.scooter = null; }
                if (p.lane && p.lane.staff === p) p.lane.staff = null;
                for (const ln of this.s.L.lanes) if (ln.staff === p) ln.staff = null;
            }
        }
        // the staff speak up when you're near (and someone isn't already)
        this.barkT -= dt;
        if (this.barkT <= 0 && player) {
            this.barkT = PEOPLE.BARK_GAP * (0.6 + Math.random() * 0.8);
            let best = null, bd = 9;
            for (const p of this.list) {
                const d = Math.hypot(p.ped.position.x - player.x, p.ped.position.z - player.z);
                if (d < bd && (p.staff || Math.random() < 0.25)) { bd = d; best = p; }
            }
            if (best) this.s.say(best.ped, best.staff ? this.line(best.role === 'stocker' && Math.random() < 0.4 ? 'stock' : 'idle', { item: 'stuff' }) : this.shopperDeck.next(), best.staff);
        }
    }

    /** PedestrianSystem calls this for each of ours every frame (state 'bar'). */
    updatePed(ped, dt) {
        const p = ped.wmPerson;
        if (!p) { ped.barCtl = null; ped.state = 'walking'; return; }
        p.t += dt;
        const rig = ped.mesh.userData.rig;
        if (p.panic && !p.fled) {
            // someone shot / popped / fought in here: everyone heads for the doors
            p.fled = true;
            if (p.staff) this.s.say(ped, this.line('panic'), true);
            if (p.lane) this._leaveLane(p);
            p.stops = 0;
            p.items = [];
            p.speed = 2.6;
            if (p.cart) { p.cart.by = null; p.cart = null; }
            if (p.role !== 'shopper') { p.role = 'shopper'; p.staff = false; }
            this._toExit(p);
        }
        // someone's talking to them (STREET TALK, walmartTalk.js): they stop where they are, turn to you and gesture
        if (p.hold) {
            const h = p.hold;
            h.t -= dt;
            if (h.t <= 0 || p.panic) p.hold = null;
            else {
                this._face(p, Math.atan2(h.x - ped.position.x, h.z - ped.position.z), dt * 6);
                this._pose(p, rig, 0);
                if (h.gesture && h.gt > 0) { h.gt -= dt; this._gesture(rig, h.gesture, p.t); }
                return;
            }
        }
        if (p.phase === 'wait_path') { this._pose(p, rig, 0); return; }
        if (p.phase === 'walk') { this._walk(p, dt, rig); return; }
        // ---- arrived / at work
        if (p.role === 'shopper') this._shopperStep(p, dt, rig);
        else this._staffStep(p, dt, rig);
    }

    _walk(p, dt, rig) {
        const ped = p.ped, pos = ped.position;
        const pt = p.path[p.pi];
        if (!pt) { this._arrive(p); return; }
        const dx = pt[0] - pos.x, dz = pt[1] - pos.z, d = Math.hypot(dx, dz);
        if (d < 0.18) { p.pi++; if (p.pi >= p.path.length) this._arrive(p); return; }
        // slower round the corners, a little slower pushing a cart
        const sp = p.speed * (p.cart ? 0.9 : 1);
        const step = Math.min(d, sp * dt);
        pos.x += dx / d * step;
        pos.z += dz / d * step;
        pos.y = this.s.floorAt(pos.x, pos.z, 0, true);
        ped.floorY = pos.y;
        this._face(p, Math.atan2(dx, dz), dt * 6);
        this._pose(p, rig, sp);
        this._carry(p);
    }
    _arrive(p) {
        p.path = null;
        p.phase = p.then || 'idle';
        p.timer = 0;
    }

    _face(p, want, k = 1) {
        const ai = p.ped.ai;
        let dy = want - (ai.yaw || 0);
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        ai.yaw = (ai.yaw || 0) + dy * Math.min(1, k);
        p.ped.mesh.rotation.set(0, ai.yaw, 0);
    }

    /** Walking / standing pose; pushing a cart the arms are out in front on its handle; on a scooter seated. */
    _pose(p, rig, speed, reach = 0) {
        if (!rig) return;
        if (p.scooter) {
            poseSeated(rig, 0.62, p.ped.mesh.scale ? p.ped.mesh.scale.y : 1, 'drive', p.t);
            return;
        }
        if (speed > 0.1) poseWalk(rig, (p.t * speed * 4.6) % (Math.PI * 2), speed);
        else poseIdle(rig, p.t);
        if (p.cart) {
            rig.shoulderL.rotation.set(-1.05, 0, -0.08);
            rig.shoulderR.rotation.set(-1.05, 0, 0.08);
            rig.elbowL.rotation.x = rig.elbowR.rotation.x = -0.35;
            rig.torso.rotation.x = 0.08;
        }
        if (reach > 0) {
            // an arm out to the shelf, at the height of what they're taking
            rig.shoulderR.rotation.set(-1.2 - reach * 0.5, 0, 0.12);
            rig.elbowR.rotation.x = -0.15;
            rig.neck.rotation.x = reach * 0.25 - 0.1;
        }
    }

    /** Their cart (rolled ahead of them) or scooter (under them). */
    _carry(p) {
        const pos = p.ped.position, yaw = p.ped.ai.yaw || 0;
        if (p.cart) {
            const c = p.cart;
            c.x = pos.x + Math.sin(yaw) * 1.05;
            c.z = pos.z + Math.cos(yaw) * 1.05;
            c.yaw = yaw;
            c.y = pos.y;
        }
        if (p.scooter) {
            const s = p.scooter;
            s.x = pos.x; s.z = pos.z; s.yaw = yaw; s.y = pos.y;
            this.s.scooters._place(s);
        }
    }

    _shopperStep(p, dt, rig) {
        const ped = p.ped;
        if (p.phase === 'browse') {
            const sp = p.stop;
            if (p.timer === 0) p.browseFor = 3 + Math.random() * 6;
            p.timer += dt;
            this._face(p, Math.atan2(sp.look[0] - ped.position.x, sp.look[1] - ped.position.z), dt * 5);
            const reach = p.timer > p.browseFor * 0.5 && p.timer < p.browseFor * 0.5 + 1.0 ? Math.sin((p.timer - p.browseFor * 0.5) * Math.PI) : 0;
            this._pose(p, rig, 0, reach);
            this._carry(p);
            if (!p.took && p.timer > p.browseFor * 0.5 + 0.5) {
                p.took = true;
                const id = Math.random() < 0.8 ? this.s.takeFrom(sp) : null;
                if (id) { p.items.push(id); if (p.cart) p.cart.items.push(id); }
                if (Math.random() < 0.06) this.s.say(ped, this.shopperDeck.next(), false);
            }
            if (p.timer > p.browseFor) { p.took = false; this._nextStop(p); }
            return;
        }
        if (p.phase === 'queue') {
            const ln = p.lane;
            if (!ln) { this._toExit(p); return; }
            const i = ln.queue.indexOf(p);
            this._pose(p, rig, 0);
            this._carry(p);
            if (i === 0 && !ln.busy) {
                // up to the register
                ln.busy = p;
                ln.queue.shift();
                this._goTo(p, ln.pay.x, ln.pay.z, 'pay');
                // the rest shuffle up
                ln.queue.forEach((q, k) => { if (q.phase === 'queue') { const at = this._queueSpot(ln, k); this._goTo(q, at.x, at.z, 'queue'); } });
                return;
            }
            this._face(p, Math.PI, dt * 4);
            if (p.timer === 0) p.timer = 0.001;
            p.timer += dt;
            if (p.timer > 120) { this._leaveLane(p); this._toExit(p); }   // (gave up)
            return;
        }
        if (p.phase === 'pay') {
            const ln = p.lane;
            p.timer += dt;
            // facing the register, or the kiosk's screen
            this._face(p, ln && ln.self ? Math.atan2(ln.kiosk.x - ped.position.x, ln.kiosk.z - ped.position.z) : Math.PI / 2, dt * 4);
            this._pose(p, rig, 0, p.timer % 2 < 0.6 ? 0.4 : 0);
            this._carry(p);
            if (p.timer > 4 + Math.min(10, p.items.length * 1.2)) {
                p.paid = true;
                if (ln) { ln.busy = null; p.lane = null; }
                this._toExit(p);
            }
            return;
        }
        if (p.phase === 'gone') {
            this._remove(p);
            return;
        }
        this._pose(p, rig, 0);
    }

    _staffStep(p, dt, rig) {
        const ped = p.ped;
        p.timer -= dt;
        if (p.role === 'cashier') {
            const ln = p.lane;
            // back to their post if they were moved, scanning while someone's paying
            const busy = ln && ((ln.busy && ln.busy.phase === 'pay') || ln.playerScan > 0);   // (playerScan: scanning your things, walmartCheckout.js)
            this._face(p, -Math.PI / 2, dt * 4);
            this._pose(p, rig, 0, busy ? 0.5 + 0.5 * Math.sin(p.t * 5) : 0);
            if (busy && ln.busy && ln.busy.timer < dt * 1.5 && ln.busy.timer > 0) this.s.say(ped, this.line('cashier', { total: `$${(ln.busy.items.length * 6.4 + 3).toFixed(2)}`, item: this._itemName(ln.busy) }), true, 7);
            return;
        }
        if (p.role === 'greeter' || p.role === 'counter' || p.role === 'queue') {
            // back to (or along to) their spot behind the counter: the Subway artist follows the sandwich down the line
            const pos = ped.position, dx = p.home.x - pos.x, dz = p.home.z - pos.z, d = Math.hypot(dx, dz);
            if (d > 0.08) {
                const step = Math.min(d, 1.4 * dt);
                pos.x += dx / d * step; pos.z += dz / d * step;
                this._face(p, Math.atan2(dx, dz), dt * 8);
                this._pose(p, rig, 1.2);
                return;
            }
            this._face(p, p.home.yaw, dt * 3);
            // (reaching into a bin for something you picked: subway.js sets reachT)
            if (p.reachT > 0) p.reachT -= dt;
            this._pose(p, rig, 0, p.reachT > 0 ? 0.35 + 0.4 * Math.sin((0.9 - p.reachT) / 0.9 * Math.PI) : 0);
            return;
        }
        if (p.role === 'stocker') {
            if (p.phase === 'stock') {
                this._pose(p, rig, 0, 0.6 + 0.3 * Math.sin(p.t * 3));
                if (p.stop) this._face(p, Math.atan2(p.stop.look[0] - ped.position.x, p.stop.look[1] - ped.position.z), dt * 5);
                if (p.timer <= 0) {
                    if (p.stop) this.s.restock(p.stop);
                    p.phase = 'post';
                    p.timer = 1 + Math.random() * 3;
                }
                return;
            }
            if (p.phase === 'post' && p.timer <= 0) {
                // the nearest-ish empty shelf, else anywhere
                const sp = this.s.emptySpot() || this._randomShop();
                if (sp) { p.stop = sp; this._goTo(p, sp.x, sp.z, 'stock'); p.timer = 6 + Math.random() * 6; }
                return;
            }
            this._pose(p, rig, 0);
            return;
        }
        if (p.role === 'walker') {
            if (p.timer <= 0 && p.phase !== 'walk') {
                const sp = this._randomShop();
                if (sp) this._goTo(p, sp.x, sp.z, 'post');
                p.timer = 8 + Math.random() * 20;
            }
            this._pose(p, rig, 0);
        }
    }

    _itemName(p) {
        const id = p.items[Math.floor(Math.random() * p.items.length)];
        const pr = id && PRODUCT_BY_ID.get(id);
        return pr ? pr.name : 'nothing';
    }

    /** The worker nearest (x, z) within r, or null. */
    /** Stop and face (x, z) for `secs` (being talked to); `gesture` for a moment: point, fist, shake, shrug, wave, crossArms, facepalm, handsUp. */
    hold(ped, secs, x, z, gesture = null) {
        const p = ped && ped.wmPerson;
        if (!p || ped.barCtl !== this) return false;
        if (!p.hold) p.hold = { t: 0, x, z, gesture: null, gt: 0 };
        p.hold.t = Math.max(p.hold.t, secs);
        p.hold.x = x; p.hold.z = z;
        if (gesture) { p.hold.gesture = gesture; p.hold.gt = 1.8; }
        return true;
    }
    release(ped) { const p = ped && ped.wmPerson; if (p) p.hold = null; }
    held(ped) { return !!(ped && ped.wmPerson && ped.wmPerson.hold && ped.barCtl === this); }

    _gesture(rig, g, t) {
        if (!rig) return;
        if (g === 'point' || g === 'fist') {
            rig.shoulderR.rotation.set(-1.45, 0, 0.1);
            rig.elbowR.rotation.x = g === 'fist' ? -0.6 + 0.25 * Math.sin(t * 9) : -0.05;
        } else if (g === 'wave') {
            rig.shoulderR.rotation.set(-0.3, 0, 2.5 + 0.25 * Math.sin(t * 10));
            rig.elbowR.rotation.x = -0.4;
        } else if (g === 'shrug') {
            rig.shoulderL.rotation.set(-0.35, 0, -0.45);
            rig.shoulderR.rotation.set(-0.35, 0, 0.45);
            rig.elbowL.rotation.x = rig.elbowR.rotation.x = -1.2;
        } else if (g === 'crossArms') {
            rig.shoulderL.rotation.set(-0.75, 0, -0.35);
            rig.shoulderR.rotation.set(-0.75, 0, 0.35);
            rig.elbowL.rotation.x = rig.elbowR.rotation.x = -1.9;
        } else if (g === 'shake') {
            rig.neck.rotation.y = 0.35 * Math.sin(t * 11);
        } else if (g === 'facepalm') {
            rig.shoulderR.rotation.set(-2.2, 0, 0.5);
            rig.elbowR.rotation.x = -2.0;
            rig.neck.rotation.x = 0.3;
        } else if (g === 'handsUp') {
            rig.shoulderL.rotation.set(-2.6, 0, -0.3);
            rig.shoulderR.rotation.set(-2.6, 0, 0.3);
            rig.elbowL.rotation.x = rig.elbowR.rotation.x = -0.4;
        } else if (g === 'nod') {
            rig.neck.rotation.x = 0.2 * Math.max(0, Math.sin(t * 9));
        }
    }

    nearestStaff(x, z, r = 4) {
        let best = null, bd = r;
        for (const p of this.list) {
            if (!p.staff) continue;
            const d = Math.hypot(p.ped.position.x - x, p.ped.position.z - z);
            if (d < bd) { bd = d; best = p; }
        }
        return best;
    }
    /** Everyone panics (a gunshot, an explosion, a head popping in the store). */
    panicAll() { for (const p of this.list) p.panic = true; }
}

export { nearestOpen, lineClear };
