/**
 * js/game/highwayTraffic.js
 *
 * Cars on Ohio's motorways and trunk roads (Bowling Green's I-75 and US-6 too), from mapohio/highways.json
 * (tools/ohio/buildHighways.mjs): a pool of real Vehicles (vehicle.js) that join the traffic list game.html shares
 * (trafficVehicles: drawn by the traffic fleet; they collide, crash, take bullets and can be stolen like any car), kept
 * on the highways round the player and driven along their lanes here:
 *   - car following: the Intelligent Driver Model per lane (each driver their own speed and headway), the player's car
 *     (or the player on foot) and wrecks in the lane count as cars ahead
 *   - lane changes: overtaking a slower car on the left when there's room, drifting back right when the right lane is
 *     clear, moving over before a lane ends, and making room for you: a car in the right lane with you merging alongside
 *     (on the ramp or the shoulder) moves left if it can, else eases off to let you in
 *   - drivers: most steady, some fast and pushy (short headway, more lane changes), some slow ones keeping right, and
 *     distracted ones: every so often their attention's elsewhere (on the phone): they wander in the lane, sometimes over
 *     the line, slow down, react late to the car ahead and brake hard when they notice, then jerk back into the lane;
 *     anyone now and then taps the brakes, which ripples back down the lane
 *   - a car the player knocks (or crashes, kills the driver of, steals) is let go: the crash system has it, it stays where
 *     it ends up as something the others go round, and goes once it's far away
 * Out in Ohio the same cars drive every road round the player (loadBlocks: mapohio/roads, tools/ohio/buildOhioProps.mjs,
 * streamed in 4 km blocks, the net rebuilt as the player moves): at a junction they turn (straight on most often), slow
 * for the corner, stop at a stop sign and go when the junction's clear, give way at a yield sign, wait at a red light
 * (ohioSignals.js's clock and phases, as drawn) and take turns through it (one car in a junction at a time). Town
 * streets have their own, nearer spawn ring (TOWN) and a car density by how built-up they are.
 * Lanes are counted from the inside (lane 0 next to the median: lanes are added and dropped on the right), each 3.6 m,
 * placed as tools/usRoadWidths.mjs widened the asphalt (one way: 1.2 m inside shoulder; two-way: from the centre line).
 *
 *   const hw = new HighwayTraffic({ list: trafficVehicles, makeVehicle, ground, pool: 200 });  await hw.load(url);
 *   hw.update(dt, { x, z, vehicle, speed, yaw })   each step
 */

import { signalLamp } from './ohioSignals.js';
import { sirenNear } from './sirens.js';

export const HW_CONFIG = {
    LANE: 3.6,
    SPAWN_MIN: 320, SPAWN_MAX: 1300, DROP: 1700,   // m from the player
    PER_LANE_KM: 13,          // cars per km of lane round the player (capped by the pool)
    LOOK: 170,                // m: how far ahead a driver looks for the car in front
    LEN: 4.8,                 // m: a car's length (gaps are bumper to bumper)
    S0: 3.0, DELTA: 4,        // IDM: jam distance, free-road exponent
    MAX_BRAKE: 8.5,
    CHANGE_RATE: 0.55,        // lanes per second while changing lane
    CELL: 250,                // m: way lookup grid
    POSE_NEAR: 250, POSE_MID: 700   // m: cars' models (ground, mesh) updated every frame within NEAR, every 2nd to MID, every 3rd beyond
};
const C = HW_CONFIG;
/** Town streets: a nearer ring (buildings hide the pop-in), cars stopping short of the junction's middle. */
export const TOWN = { SPAWN_MIN: 220, SPAWN_MAX: 700, DROP: 950, STOP_BACK: 6, TURN_SPEED: 6, WAIT: 1.0, CLEAR_ETA: 3.5, HOLD_MAX: 12 };

let _seed = 1;
const rnd = () => ((_seed = (Math.imul(_seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const between = (a, b) => a + (b - a) * rnd();

/** The road network: ways with their polylines, lanes and the ways they carry on into. */
export class HighwayNet {
    /**
     * @param data { version, ways: rows }: version 1 (highways.json) [flags, fwd, back, speed, width, a, b, x0, z0, ...];
     *   version 2 (mapohio/roads) [id, flags, fwd, back, speed, width, a, b, ctl, density, x0, z0, ...], a road in
     *   several blocks given once (by id)
     */
    constructor(data) {
        this.ways = [];
        this.byId = new Map();
        this.degree = new Map();     // node -> how many way ends meet there (3+: a junction)
        const starts = new Map();   // node -> [{ w, dir }] that start there
        const v2 = data.version === 2, H = v2 ? 10 : 7, o = v2 ? 1 : 0;
        for (const row of data.ways || []) {
            const n = (row.length - H) / 2;
            if (n < 2) continue;
            const id = v2 ? row[0] : this.ways.length;
            if (v2 && this.byId.has(id)) continue;
            const x = new Float64Array(n), z = new Float64Array(n), cum = new Float64Array(n);
            for (let i = 0; i < n; i++) {
                x[i] = row[H + i * 2] / 10; z[i] = row[H + 1 + i * 2] / 10;
                if (i) cum[i] = cum[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
            }
            const f = row[o], dens = v2 ? row[9] / 10 : 0;
            const w = { i: this.ways.length, id, oneway: !!(f & 1), bridge: !!(f & 2), motorway: !!(f & 4), nF: row[o + 1], nB: row[o + 2],
                speed: row[o + 3] / 10, width: row[o + 4] / 10, a: row[o + 5], b: row[o + 6], ctl: v2 ? row[8] : 0, dens,
                big: !v2 || !!(f & 4) || dens >= 13, x, z, cum, len: cum[n - 1] };
            if (w.len < 1) continue;
            this.ways.push(w);
            this.byId.set(id, w);
            const add = (node, dir) => { let l = starts.get(node); if (!l) starts.set(node, (l = [])); l.push({ w, dir }); };
            add(w.a, 1);
            if (!w.oneway) add(w.b, -1);
            for (const k of [w.a, w.b]) this.degree.set(k, (this.degree.get(k) || 0) + 1);
        }
        this.starts = starts;
        // segment grid for finding ways near a point
        this.grid = new Map();
        for (const w of this.ways) {
            for (let i = 0; i + 1 < w.x.length; i++) {
                const x0 = Math.min(w.x[i], w.x[i + 1]), x1 = Math.max(w.x[i], w.x[i + 1]), z0 = Math.min(w.z[i], w.z[i + 1]), z1 = Math.max(w.z[i], w.z[i + 1]);
                for (let cx = Math.floor(x0 / C.CELL); cx <= Math.floor(x1 / C.CELL); cx++) for (let cz = Math.floor(z0 / C.CELL); cz <= Math.floor(z1 / C.CELL); cz++) {
                    const k = cx * 1e6 + cz;
                    let l = this.grid.get(k);
                    if (!l) this.grid.set(k, (l = []));
                    if (l[l.length - 1] !== w || l.length === 0) l.push(w);
                }
            }
        }
    }

    lanes(w, dir) { return dir > 0 ? w.nF : w.nB; }

    /** What a driver along w (dir) finds at its end: 0 nothing, 1 stop sign, 2 / 3 signal phase 0 / 1, 4 yield. */
    endCtl(w, dir) { return dir > 0 ? w.ctl & 7 : (w.ctl >> 3) & 7; }

    /** The node at the end of w (dir), and whether it's a junction (3+ ways). */
    endNode(w, dir) { return dir > 0 ? w.b : w.a; }
    isJunction(node) { return (this.degree.get(node) || 0) >= 3; }

    /** Point and heading at s (metres along the travel direction). */
    sample(w, dir, s, out = {}) {
        const L = w.len;
        let t = Math.max(0, Math.min(L, dir > 0 ? s : L - s));
        // binary search the segment
        let lo = 0, hi = w.cum.length - 1;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (w.cum[m] <= t) lo = m; else hi = m; }
        const sl = w.cum[hi] - w.cum[lo] || 1, f = (t - w.cum[lo]) / sl;
        out.x = w.x[lo] + (w.x[hi] - w.x[lo]) * f;
        out.z = w.z[lo] + (w.z[hi] - w.z[lo]) * f;
        let dx = (w.x[hi] - w.x[lo]) / sl, dz = (w.z[hi] - w.z[lo]) / sl;
        if (dir < 0) { dx = -dx; dz = -dz; }
        out.dx = dx; out.dz = dz;
        return out;
    }

    /** Lane j's (counted from the inside) offset to the right of the travel direction's centre line, m. */
    laneOffset(w, dir, j) {
        if (w.oneway) {
            const n = w.nF, inside = Math.max(0, (w.width - n * C.LANE) * (1.2 / 4.2));
            return -w.width / 2 + inside + (j + 0.5) * C.LANE;
        }
        return (j + 0.5) * C.LANE;
    }

    /** The way the road carries on into at its end (the straightest; a fork picked at random, leaning straight). */
    next(w, dir) {
        const node = dir > 0 ? w.b : w.a;
        const list = this.starts.get(node);
        if (!list) return null;
        const end = this.sample(w, dir, w.len - 0.5);
        let best = null, bestScore = -Infinity;
        // (a town street at a junction: any way on but back, straight on most often)
        const town = !w.big && this.isJunction(node);
        for (const c of list) {
            if (c.w === w) continue;
            if (c.w.motorway && !w.motorway) continue;   // (no ramps: a street doesn't run onto a motorway)
            const h = this.sample(c.w, c.dir, 0.5);
            const straight = h.dx * end.dx + h.dz * end.dz;
            if (straight < (town ? -0.6 : 0.2)) continue;
            const score = town ? (straight > 0.75 ? 1 : 0.45) * (0.2 + rnd()) : straight + (c.w.motorway === w.motorway ? 0.3 : 0) + rnd() * 0.35;
            if (score > bestScore) { bestScore = score; best = c; }
        }
        if (best) best.turn = (() => { const h = this.sample(best.w, best.dir, 0.5); return h.dx * end.dx + h.dz * end.dz; })();
        // (side: which way the corner goes, -1 left, 1 right)
        const side = best ? (() => { const h = this.sample(best.w, best.dir, 0.5); return Math.sign(end.dx * h.dz - end.dz * h.dx); })() : 0;
        return best ? { w: best.w, dir: best.dir, turn: best.turn, side } : null;
    }

    /** The nearest way to (x, z) within maxDist: { w, dir (by heading, if given), s, lat (m right of its centre line), d }. */
    project(x, z, maxDist = 30, hx = 0, hz = 0) {
        const cx = Math.floor(x / C.CELL), cz = Math.floor(z / C.CELL);
        let best = null;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
            for (const w of this.grid.get((cx + a) * 1e6 + cz + b) || []) {
                for (let i = 0; i + 1 < w.x.length; i++) {
                    const ax = w.x[i], az = w.z[i], ex = w.x[i + 1] - ax, ez = w.z[i + 1] - az, l2 = ex * ex + ez * ez;
                    if (!l2) continue;
                    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
                    const px = ax + ex * t, pz = az + ez * t, d = Math.hypot(x - px, z - pz);
                    if (d > maxDist || (best && d >= best.d)) continue;
                    const l = Math.sqrt(l2), ux = ex / l, uz = ez / l;
                    const lat = (x - ax) * -uz + (z - az) * ux;   // right of travel is (-dz, dx)
                    best = { w, s: w.cum[i] + t * l, lat, d, ux, uz };
                }
            }
        }
        if (!best) return null;
        // which way along it: by heading on a two-way road (one way: always forward)
        let dir = 1;
        if (!best.w.oneway && (hx || hz) && hx * best.ux + hz * best.uz < 0) dir = -1;
        if (dir < 0) { best.s = best.w.len - best.s; best.lat = -best.lat; }
        best.dir = dir;
        return best;
    }

    /** Ways with a stretch within r of (x, z). */
    waysNear(x, z, r) {
        const out = new Set();
        for (let cx = Math.floor((x - r) / C.CELL); cx <= Math.floor((x + r) / C.CELL); cx++) {
            for (let cz = Math.floor((z - r) / C.CELL); cz <= Math.floor((z + r) / C.CELL); cz++) for (const w of this.grid.get(cx * 1e6 + cz) || []) out.add(w);
        }
        return [...out];
    }
}

/** IDM acceleration for speed v, wish speed v0, gap s (bumper to bumper) to a car at speed vl. */
export function idm(v, v0, s, vl, T, a, b) {
    const free = 1 - Math.pow(Math.max(0, v) / Math.max(0.1, v0), C.DELTA);
    if (!(s < 1e4)) return a * free;
    const sStar = C.S0 + Math.max(0, v * T + (v * (v - vl)) / (2 * Math.sqrt(a * b)));
    return a * (free - (sStar / Math.max(0.5, s)) ** 2);
}

const _p = {}, _q = {};
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class HighwayTraffic {
    /**
     * @param {object} o
     * @param {object[]} o.list the shared traffic vehicle list (cars join it while they're out)
     * @param {(i: number) => object} o.makeVehicle a new Vehicle for the pool (vehicle.js)
     * @param {(x: number, z: number, y?: number) => number} [o.ground]
     * @param {number} [o.pool]
     * @param {(v, pattern) => void} [o.onHonk]
     * @param {(x: number, z: number) => boolean} [o.ready] whether the ground's here (terrain.groundReadyAt): no cars before
     * @param {() => number} [o.clock] seconds, for the signals (ohioSignals.js runs on performance.now() / 1000)
     */
    constructor({ list, makeVehicle, ground = null, pool = 200, onHonk = null, ready = null, clock = null }) {
        Object.assign(this, { list, makeVehicle, ground, poolSize: pool, onHonk, ready });
        this.clock = clock || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000);
        this._res = new Map();     // junction node -> { a, t, w, next }: the car going through it (from w onto next)
        this._arrive = new Map();  // junction node -> cars nearing it this step: { a, eta, free }
        this._blocks = null;       // streamed: { url, size, have: Set, cache: Map, keys: '' }
        this._t = 0;
        this.net = null;
        this.agents = [];
        this.free = [];         // idle vehicles
        this._made = 0;          // vehicles out of the pool (live)
        this._ids = 0;           // (ids never repeat: a stolen car keeps its own)
        this._lanes = new Map(); // way index * 2 + (dir > 0) -> agents (and the player) on it, by s
        this._targetT = 0;
        this.target = 0;
        this.stats = { cars: 0, target: 0, wrecks: 0, distracted: 0, changes: 0, merges: 0, town: 0, stops: 0, waiting: 0, ways: 0, builds: 0 };
    }

    /** Streams the net from mapohio/roads (index.json: { block, blocks }) round the player, instead of one file. */
    async loadBlocks(url) {
        try {
            const r = await fetch(url + 'index.json');
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const idx = await r.json();
            this._blocks = { url, size: idx.block, have: new Set(idx.blocks), cache: new Map(), keys: '', busy: false };
        } catch (e) {
            console.info('[Roads] none:', e.message);
        }
        return this;
    }

    /** The blocks round (x, z) loaded and the net rebuilt from them when the set changes (agents moved over by way id). */
    _stream(x, z) {
        const B = this._blocks;
        if (!B || B.busy) return;
        const r = C.DROP + 400, keys = [];
        for (let bx = Math.floor((x - r) / B.size); bx <= Math.floor((x + r) / B.size); bx++) {
            for (let bz = Math.floor((z - r) / B.size); bz <= Math.floor((z + r) / B.size); bz++) if (B.have.has(bx + '_' + bz)) keys.push(bx + '_' + bz);
        }
        const key = keys.join(',');
        if (key === B.keys) return;
        B.busy = true;
        const get = (k) => {
            let p = B.cache.get(k);
            if (!p) {
                p = fetch(B.url + k + '.json').then((res) => (res.ok ? res.json() : null)).catch(() => null);
                B.cache.set(k, p);
                if (B.cache.size > 16) B.cache.delete(B.cache.keys().next().value);
            }
            return p;
        };
        Promise.all(keys.map(get)).then((bs) => {
            const ways = [];
            for (const b of bs) if (b) for (const w of b.ways) ways.push(w);
            const t0 = Date.now();
            this._setNet(new HighwayNet({ version: 2, ways }));
            this.stats.buildMs = Date.now() - t0;
            B.keys = key;
        }).catch((e) => console.warn('[Roads]', e)).finally(() => { B.busy = false; });
    }

    /** A new net: every car onto its way in it (by id), or off the road. */
    _setNet(net) {
        this.net = net;
        for (const a of this.agents.slice()) {
            const w = net.byId.get(a.w.id);
            if (!w) { this._remove(a); continue; }
            a.w = w;
            a.next = net.next(w, a.dir);
        }
        this._near = null;
        this._targetT = 0;
        this._lanes.clear();
        this._res.clear();   // (its entries hold the old net's ways)
        this.stats.ways = net.ways.length;
        this.stats.builds++;
    }

    async load(url) {
        try {
            const r = await fetch(url);
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            this.net = new HighwayNet(await r.json());
        } catch (e) {
            console.info('[Highways] none:', e.message);
        }
        return this;
    }

    _vehicle() {
        if (this.free.length) return this.free.pop();
        if (this._made >= this.poolSize) return null;
        this._made++;
        return this.makeVehicle(this._ids++);
    }

    /** A new driver on way w (dir) at s in lane j. */
    _spawn(w, dir, s, j) {
        const v = this._vehicle();
        if (!v) return null;
        const r = rnd();
        const kind = r < 0.1 ? 'distracted' : r < 0.22 ? 'aggressive' : r < 0.32 ? 'slow' : 'normal';
        const lim = w.speed;
        const v0 = lim * (kind === 'aggressive' ? between(1.1, 1.25) : kind === 'slow' ? between(0.86, 0.95) : kind === 'distracted' ? between(0.95, 1.05) : between(0.98, 1.12));
        const a = {
            v, w, dir, s, lane: j, laneF: j, target: j, kind,
            v0, T: kind === 'aggressive' ? between(0.7, 1.0) : kind === 'slow' ? between(1.6, 2.1) : between(1.2, 1.6),
            amax: kind === 'aggressive' ? 2.2 : kind === 'slow' ? 1.1 : 1.5, b: 2.2,
            speed: v0 * between(0.85, 1.0), next: null,
            decideT: rnd() * 2, changeCool: 2,
            distractT: kind === 'distracted' ? between(6, 25) : between(60, 240), distracted: 0, drift: 0, driftV: 0, seenGap: 1e9, seenVl: 0, seenT: 0,
            tapT: between(40, 200), tap: 0,
            wreck: false, lastX: NaN, lastZ: NaN, y: undefined
        };
        a.next = this.net.next(w, dir);
        v.speed = a.speed;
        v.driverGone = false; v.driverDead = false;
        v.highway = a;
        // (on a bridge: start up on the deck; elsewhere on the ground: vehicle.js keeps it at whichever after that)
        this.net.sample(w, dir, s, _p);
        const g = this.ground;
        v.position.y = g ? (w.bridge ? g(_p.x, _p.z, 1e4) : g(_p.x, _p.z, -1e4)) : 0;
        this._pose(a, 0);
        if (this.list.indexOf(v) < 0) this.list.push(v);
        this.agents.push(a);
        return a;
    }

    _remove(a, keepVehicle = true) {
        const i = this.agents.indexOf(a);
        if (i >= 0) this.agents.splice(i, 1);
        const v = a.v;
        if (v.highway === a) v.highway = null;
        if (!keepVehicle) { this._made--; return; }   // (the player has it now: the pool makes another)
        const j = this.list.indexOf(v);
        if (j >= 0) this.list.splice(j, 1);
        // a clean car goes back in the pool; a wreck (dented: its own mesh, out of the fleet) is let go
        if (!a.wreck && !(v.mesh && v.mesh.parent) && !v.damage) this.free.push(v);
        else {
            // a wreck far behind: gone (its own dented mesh too)
            if (v.mesh && v.mesh.parent) v.mesh.parent.remove(v.mesh);
            this._made--;
        }
    }

    /** Puts the car at its place in its lane (and, if `mesh`, its model there: on the ground, wheels turning). */
    _pose(a, dt, mesh = true) {
        const n = this.net, v = a.v;
        n.sample(a.w, a.dir, a.s, _p);
        // (a two-metre look ahead and behind for the heading: smooth over the polyline's corners)
        n.sample(a.w, a.dir, Math.min(a.w.len, a.s + 2), _q);
        const fx = _q.x, fz = _q.z;
        n.sample(a.w, a.dir, Math.max(0, a.s - 2), _q);
        let dx = fx - _q.x, dz = fz - _q.z;
        const dl = Math.hypot(dx, dz) || 1;
        dx /= dl; dz /= dl;
        const off = n.laneOffset(a.w, a.dir, a.laneF + a.drift + (a.aside || 0));
        let x = _p.x - dz * off, z = _p.z + dx * off;
        // (changing lane: the car points a little across)
        let yaw = Math.atan2(-dx, -dz) - (a.laneVel || 0) * 0.06;
        // round a junction's corner: from where it was onto the new way, the difference eased out over a second or so
        if (a.blend && Number.isFinite(a.lastX)) { a.bx = a.lastX - x; a.bz = a.lastZ - z; a.byaw = wrapPi(v.yaw - yaw); }
        a.blend = false;
        if (a.bx || a.bz || a.byaw) {
            const k = Math.exp(-Math.max(dt, 0) * 3.5);
            a.bx *= k; a.bz *= k; a.byaw *= k;
            if (Math.abs(a.bx) + Math.abs(a.bz) + Math.abs(a.byaw) < 0.01) a.bx = a.bz = a.byaw = 0;
            x += a.bx; z += a.bz; yaw += a.byaw;
        }
        v.position.x = x; v.position.z = z;
        v.yaw = yaw;
        v.speed = a.speed;
        if (v.velocity) v.velocity.set(-Math.sin(yaw) * a.speed, -Math.cos(yaw) * a.speed);
        if (dt > 0) v.steerAngle = (v.steerAngle || 0) + ((-(a.laneVel || 0) * 0.08) - (v.steerAngle || 0)) * Math.min(1, dt * 6);
        if (v.lastSafePosition) v.lastSafePosition.set(x, 0, z);
        v.lastSafeYaw = yaw;
        if (v._syncCollisionCircles) v._syncCollisionCircles();
        if (mesh) {
            if (v._updateMeshTransform) v._updateMeshTransform(a.meshDt !== undefined ? a.meshDt : dt);
            a.meshDt = 0;
        }
        a.lastX = v.position.x; a.lastZ = v.position.z;
    }

    _key(w, dir) { return w.i * 2 + (dir > 0 ? 1 : 0); }

    /** The nearest car ahead overlapping lane position lf, within LOOK (this way, then the next): { gap, speed, who }. */
    _ahead(a, lf, look = C.LOOK) {
        let best = null, bestGap = look;
        const scan = (list, base) => {
            if (!list) return;
            for (const o of list) {
                if (o === a) continue;
                const ds = o.s + base - a.s;
                if (ds <= 0 || ds - C.LEN >= bestGap) continue;
                if (Math.abs(o.laneF + (o.drift || 0) - lf) > 0.75) continue;
                bestGap = ds - C.LEN; best = o;
            }
        };
        scan(this._lanes.get(this._key(a.w, a.dir)), 0);
        if (a.next && a.w.len - a.s < look) scan(this._lanes.get(this._key(a.next.w, a.next.dir)), a.w.len);
        return best ? { gap: bestGap, speed: best.speed, who: best } : null;
    }

    /** The nearest car behind in lane position lf on this way: { gap, speed }. */
    _behind(a, lf, look = 80) {
        let best = null, bestGap = look;
        for (const o of this._lanes.get(this._key(a.w, a.dir)) || []) {
            if (o === a) continue;
            const ds = a.s - o.s;
            if (ds <= 0 || ds - C.LEN >= bestGap) continue;
            if (Math.abs(o.laneF + (o.drift || 0) - lf) > 0.75) continue;
            bestGap = ds - C.LEN; best = o;
        }
        return best ? { gap: bestGap, speed: best.speed } : null;
    }

    /** Is lane j clear enough to move into (front and back gaps for these speeds; `urgent` takes less)? */
    _safe(a, j, urgent = false) {
        const n = this.net.lanes(a.w, a.dir);
        if (j < 0 || j >= n) return false;
        const f = this._ahead(a, j, 120), bk = this._behind(a, j);
        const k = urgent ? 0.5 : 1;
        if (f && f.gap < Math.max(8, a.speed * 0.8 * k) + Math.max(0, a.speed - f.speed) * 2 * k) return false;
        if (bk && bk.gap < Math.max(7, bk.speed * 0.6 * k) + Math.max(0, bk.speed - a.speed) * 2.5 * k) return false;
        return true;
    }

    _player(p) {
        if (!p || !this.net) return null;
        const hx = p.yaw !== undefined ? -Math.sin(p.yaw) : 0, hz = p.yaw !== undefined ? -Math.cos(p.yaw) : 0;
        const pr = this.net.project(p.x, p.z, 25, hx, hz);
        if (!pr) return null;
        const n = this.net.lanes(pr.w, pr.dir);
        // lane position from the offset (beyond the outside lane: on the shoulder or a ramp alongside)
        const off0 = this.net.laneOffset(pr.w, pr.dir, 0);
        const lf = (pr.lat - off0) / C.LANE;
        return { s: pr.s, w: pr.w, dir: pr.dir, laneF: Math.max(-0.5, lf), drift: 0, speed: Math.max(0, p.speed || 0), isPlayer: true, n, merging: pr.w.big && lf > n - 0.6 };
    }

    update(dt, player) {
        if (this._blocks) this._stream(player.x, player.z);
        if (!this.net || !(dt > 0)) return;
        const net = this.net;
        const px = player.x, pz = player.z;
        this._t = this.clock();

        // ---- let go of cars the world has taken over ----
        for (const a of this.agents.slice()) {
            const v = a.v;
            if (v.isPlayer) { this._remove(a, false); continue; }   // stolen: the player's car now
            const shoved = Number.isFinite(a.lastX) && Math.hypot(v.position.x - a.lastX, v.position.z - a.lastZ) > 0.25;
            if (!a.wreck && (shoved || v.driverGone || v.driverDead || (v.mesh && v.mesh.parent) || v.psyFly || v.psyQuat)) {
                a.wreck = true;
                a.speed = 0;
                this.stats.wrecks++;
                if (this.onHonk) for (const o of this.agents) if (o !== a && o.w === a.w && Math.abs(o.s - a.s) < 40) { this.onHonk(o.v, 'long'); break; }
            }
            if (a.wreck) {
                // (it lies where it ended up: keep its place on the road for the others to go round)
                const pr = net.project(v.position.x, v.position.z, 20);
                if (pr && pr.w === a.w) { a.s = pr.dir === a.dir ? pr.s : a.w.len - pr.s; a.laneF = Math.max(-0.5, (pr.lat * (pr.dir === a.dir ? 1 : -1) - net.laneOffset(a.w, a.dir, 0)) / C.LANE); }
                a.drift = 0;
            }
            if (Math.hypot(v.position.x - px, v.position.z - pz) > (a.w.big ? C.DROP : TOWN.DROP)) this._remove(a);
        }

        // ---- who is where, by way and direction (the player as one more car) ----
        for (const l of this._lanes.values()) l.length = 0;
        const put = (o) => { const k = this._key(o.w, o.dir); let l = this._lanes.get(k); if (!l) this._lanes.set(k, (l = [])); l.push(o); };
        for (const a of this.agents) put(a);
        const me = this._player(player);
        if (me) put(me);
        // junctions free again: their car through and 10 m on (or gone)
        for (const [node, e] of this._res) {
            const a = e.a;
            if (a.wreck || !this.agents.includes(a) || (a.w !== e.w && (a.w !== e.next || a.s > 10))) this._res.delete(node);
        }
        // who's nearing which junction (for giving way)
        for (const l of this._arrive.values()) l.length = 0;
        for (const a of this.agents) {
            if (a.wreck || a.w.big) continue;
            const toEnd = a.w.len - a.s, node = net.endNode(a.w, a.dir);
            if (toEnd > 60 || !net.isJunction(node)) continue;
            const c = net.endCtl(a.w, a.dir);
            const free = c === 0 || ((c === 2 || c === 3) && signalLamp(c - 2, this._t) === 2);
            let l = this._arrive.get(node);
            if (!l) this._arrive.set(node, (l = []));
            l.push({ a, eta: toEnd / Math.max(0.5, a.speed), free: free && a.speed > 2 });
        }

        // ---- how many cars round here ----
        this._targetT -= dt;
        if (this._targetT <= 0) {
            this._targetT = 2;
            this._near = net.waysNear(px, pz, C.SPAWN_MAX).filter((w) => w.big || (net.sample(w, 1, w.len / 2, _p), Math.hypot(_p.x - px, _p.z - pz) < TOWN.SPAWN_MAX + w.len / 2));
            let laneKm = 0, cars = 0;
            for (const w of this._near) {
                const lanes = w.nF + (w.oneway ? 0 : w.nB);
                if (w.big) { laneKm += (Math.min(w.len, 2 * C.SPAWN_MAX) / 1000) * lanes; continue; }
                // (a street: only its stretch inside the ring)
                let inside = 0;
                for (let i = 0; i + 1 < w.x.length; i++) if (Math.hypot((w.x[i] + w.x[i + 1]) / 2 - px, (w.z[i] + w.z[i + 1]) / 2 - pz) < TOWN.SPAWN_MAX) inside += w.cum[i + 1] - w.cum[i];
                cars += (inside / 1000) * lanes * w.dens;
            }
            // (only the stretch within the circle counts, roughly: a way's length is capped at the circle's width)
            this.target = Math.min(this.poolSize, Math.round(Math.min(laneKm, (2 * C.SPAWN_MAX / 1000) * 8) * C.PER_LANE_KM + cars));
        }
        // ---- new cars out of sight, in the ring round the player ----
        const first = this.agents.length < this.target * 0.3;
        for (let tries = 0; tries < (first ? 30 : 4) && this.agents.length < this.target && this._near && this._near.length; tries++) {
            const w = this._near[Math.floor(rnd() * this._near.length)];
            if (!w.big && rnd() * 5 > w.dens) continue;   // (quiet streets picked less)
            const dir = w.oneway || rnd() < 0.5 ? 1 : -1;
            const n = net.lanes(w, dir);
            if (!n) continue;
            const s = rnd() * w.len;
            net.sample(w, dir, s, _p);
            const d = Math.hypot(_p.x - px, _p.z - pz);
            const R = w.big ? C : TOWN;
            if (d > R.SPAWN_MAX || d < (first ? 140 : R.SPAWN_MIN)) continue;
            if (this.ready && !this.ready(_p.x, _p.z)) continue;
            const j = Math.floor(rnd() * n);
            // room in that lane
            let ok = true;
            for (const o of this._lanes.get(this._key(w, dir)) || []) if (Math.abs(o.s - s) < 35 && Math.abs(o.laneF - j) < 0.8) { ok = false; break; }
            if (!ok) continue;
            const a = this._spawn(w, dir, s, j);
            if (a) put(a);
        }
        for (const l of this._lanes.values()) l.sort((p, q) => p.s - q.s);

        // ---- drive ----
        let distracted = 0;
        for (const a of this.agents) {
            if (a.wreck) continue;
            const n = net.lanes(a.w, a.dir);
            // attention: an episode every so often (often, for the distracted kind)
            a.distractT -= dt;
            if (a.distracted > 0) {
                a.distracted -= dt;
                distracted++;
                // wandering in the lane (sometimes over the line)
                a.driftV += (rnd() - 0.5) * 0.25 * dt;
                a.driftV = Math.max(-0.12, Math.min(0.12, a.driftV));
                a.drift = Math.max(-0.42, Math.min(0.42, a.drift + a.driftV * dt));
                if (a.distracted <= 0) a.snap = true;   // eyes back on the road
            } else if (a.distractT <= 0) {
                a.distracted = a.kind === 'distracted' ? between(3, 8) : between(1.5, 3.5);
                a.distractT = a.kind === 'distracted' ? between(12, 40) : between(90, 300);
                a.driftV = (rnd() - 0.5) * 0.18;
            }
            if (a.distracted <= 0 && a.drift) {
                // back to the middle of the lane, quickly after a jerk
                const k = a.snap ? 3.5 : 1.2;
                a.drift -= a.drift * Math.min(1, dt * k);
                if (Math.abs(a.drift) < 0.01) { a.drift = 0; a.snap = false; }
            }
            // brake taps that ripple back
            a.tapT -= dt;
            if (a.tapT <= 0) { a.tap = between(1.5, 3.5); a.tapT = between(40, 200); }
            if (a.tap > 0) a.tap -= dt;

            // the car ahead: seen as it is, or (distracted) as it was a second or two ago
            const lead = this._ahead(a, a.laneF);
            const lf2 = a.target !== a.lane ? this._ahead(a, a.target) : null;   // (changing: both lanes)
            let gap = lead ? lead.gap : 1e9, vl = lead ? lead.speed : a.v0;
            if (lf2 && lf2.gap < gap) { gap = lf2.gap; vl = lf2.speed; }
            if (a.distracted > 0) {
                a.seenT -= dt;
                if (gap < Math.max(8, a.seenGap * 0.35)) {
                    // they look up: the gap has closed far more than they'd noticed (hard on the brakes: the real gap from now)
                    a.distracted = 0; a.snap = true; a.seenGap = gap; a.seenVl = vl;
                    if (this.onHonk && lead && lead.who && lead.who.isPlayer) this.onHonk(a.v, 'tap');
                } else if (a.seenT <= 0) { a.seenT = between(1.2, 2.2); a.seenGap = gap; a.seenVl = vl; }   // a glance up
                else { gap = a.seenGap; vl = a.seenVl; }   // (driving on what they last saw)
            } else { a.seenGap = gap; a.seenVl = vl; }

            // a town junction ahead: stop sign, signal, giving way, the corner
            if (!a.w.big) {
                const hold = this._junction(a, dt);
                if (hold !== null && hold < gap) { gap = hold; vl = 0; }
            }
            // wish speed: the limit as this driver takes it, less while distracted or tapping the brakes
            let v0 = Math.min(a.v0, a.w.speed * 1.3) * (this.care ?? 1) * ((a.v && a.v.timid) || 1);      // (slower in the wet, the snow and the mist)
            if (a.next && a.next.turn < 0.8 && !a.w.big) v0 = Math.min(v0, Math.sqrt(TOWN.TURN_SPEED ** 2 + 2 * 2.0 * Math.max(0, a.w.len - a.s - 4)));
            if (a.distracted > 0) v0 *= 0.9;
            if (a.tap > 0) v0 *= 0.72;

            // making room for the player merging alongside (from a ramp or the shoulder), in the outside lane
            if (me && me.merging && me.w === a.w && me.dir === a.dir && a.lane === n - 1 && me.speed > 4) {
                const ds = me.s - a.s;
                if (ds > -12 && ds < 70) {
                    if (a.changeCool <= 0 && a.target === a.lane && this._safe(a, a.lane - 1)) { a.target = a.lane - 1; a.changeCool = 5; this.stats.merges++; }
                    else if (ds > -6) { gap = Math.min(gap, Math.max(1, ds - C.LEN - 4)); vl = Math.min(vl, me.speed); }   // ease off behind them
                }
            }

            // a siren coming up behind (this.sirens): off to the right of the lane and slow
            const siren = sirenNear(a.v, this.sirens);
            a.aside = (a.aside || 0) + Math.max(-dt * 0.3, Math.min(dt * 0.3, (siren ? 0.36 : 0) - (a.aside || 0))) * Math.min(1, a.speed / 3 + 0.02);
            if (siren) v0 = Math.min(v0, Math.max(a.speed * 0.85, a.w.big ? a.w.speed * 0.45 : 1));
            // the turn signal: changing lane, or the corner coming up
            {
                let sig = 0;
                if (siren) sig = 1;
                else if (a.target !== a.lane) sig = Math.sign(a.target - a.lane);
                else if (a.next && a.next.turn < 0.8 && !a.w.big && a.w.len - a.s < 45) sig = a.next.side || 0;
                else if (a.sigHold > 0) { a.sigHold -= dt; sig = a.v.signal || 0; }
                if (sig && a.target === a.lane && a.next && a.next.side && !(a.sigHold > 0)) a.sigHold = a.w.len - a.s < 3 ? 1.6 : 0;
                if (a.lazy === undefined) a.lazy = rnd() < (a.w.big ? 0.3 : 0.12);
                a.v.signal = a.lazy && !siren ? 0 : sig;
            }

            const acc = idm(a.speed, v0, gap, vl, a.T * (a.distracted > 0 ? 1.4 : 1) * (1 + 1.6 * (1 - (this.care ?? 1))), a.amax, a.b);
            a.speed = Math.max(0, a.speed + Math.max(-C.MAX_BRAKE, acc) * dt);

            // ---- lane decisions (a few times a second) ----
            a.changeCool -= dt;
            a.decideT -= dt;
            if (a.decideT <= 0 && a.target === a.lane && a.distracted <= 0) {
                a.decideT = between(0.4, 1.0);
                const toEnd = a.w.len - a.s;
                const nextLanes = a.next ? net.lanes(a.next.w, a.next.dir) : n;
                if (a.lane >= nextLanes && toEnd < 350) {
                    // the lane ends ahead: over to the left, more pushily the closer it gets
                    if (this._safe(a, a.lane - 1, toEnd < 150)) { a.target = a.lane - 1; this.stats.changes++; }
                } else if (a.changeCool <= 0) {
                    const slowLead = lead && lead.gap < Math.max(40, a.speed * 2.5) && lead.speed < v0 - (a.kind === 'aggressive' ? 1 : 2.5);
                    if (slowLead && this._safe(a, a.lane - 1)) {
                        const l2 = this._ahead(a, a.lane - 1, 120);
                        if (!l2 || l2.speed > lead.speed + 1.5) { a.target = a.lane - 1; this.stats.changes++; }
                    } else if (slowLead && (a.kind === 'aggressive' || lead.speed < 2) && a.lane + 1 < Math.min(n, nextLanes) && this._safe(a, a.lane + 1)) {
                        const l2 = this._ahead(a, a.lane + 1, 120);
                        if (!l2 || l2.speed > lead.speed + 3) { a.target = a.lane + 1; this.stats.changes++; }   // undertaking
                    } else if (a.lane + 1 < Math.min(n, nextLanes) && a.kind !== 'aggressive' && rnd() < (a.kind === 'slow' ? 0.7 : 0.25)) {
                        // keep right when the right lane's clear a good way ahead
                        const r2 = this._ahead(a, a.lane + 1, 150);
                        if ((!r2 || (r2.gap > 90 && r2.speed > a.speed - 1)) && this._safe(a, a.lane + 1)) { a.target = a.lane + 1; this.stats.changes++; }
                    }
                    if (a.target !== a.lane) a.changeCool = a.kind === 'aggressive' ? between(2, 4) : between(5, 10);
                }
            }
            // ---- moving across ----
            if (a.target !== a.lane || Math.abs(a.laneF - a.lane) > 1e-3) {
                const goal = a.target;
                const step = C.CHANGE_RATE * (a.kind === 'aggressive' ? 1.4 : 1) * dt;
                const d = goal - a.laneF;
                a.laneVel = Math.sign(d) * Math.min(Math.abs(d), step) / dt;
                a.laneF += Math.sign(d) * Math.min(Math.abs(d), step);
                if (Math.abs(goal - a.laneF) < 1e-3) { a.laneF = goal; a.lane = goal; a.laneVel = 0; }
            } else a.laneVel = 0;

            // ---- along, and on into the next way ----
            a.s += a.speed * dt;
            while (a.s >= a.w.len) {
                if (!a.next) {
                    // a dead end (or the edge of what's loaded): near the player a two-way street turns round, else the car goes
                    const v = a.v;
                    if (!a.w.big && !a.w.oneway && Math.hypot(v.position.x - px, v.position.z - pz) < 400) {
                        a.dir = -a.dir; a.s = 0; a.lane = a.target = a.laneF = 0; a.blend = true; a.next = net.next(a.w, a.dir);
                        a.stopDone = false; a.stopWait = 0;
                        continue;
                    }
                    a.gone = true; break;
                }
                a.s -= a.w.len;
                a.blend = true;
                a.stopDone = false; a.stopWait = 0;
                a.w = a.next.w; a.dir = a.next.dir;
                const nn = net.lanes(a.w, a.dir);
                if (a.lane > nn - 1) { a.lane = a.target = nn - 1; a.laneF = Math.min(a.laneF, nn - 1); }
                if (a.target > nn - 1) a.target = nn - 1;
                a.next = net.next(a.w, a.dir);
            }
        }
        // (posing a car is most of this: three samples of its way and its mesh's transform. The far ones are a few
        // pixels in the haze: posed every 2nd / 3rd frame, staggered, with the time since their last)
        this._frame = (this._frame || 0) + 1;
        for (const a of this.agents.slice()) {
            if (a.gone) { this._remove(a); continue; }
            if (a.wreck) continue;
            a.meshDt = (a.meshDt || 0) + dt;
            if (a._k === undefined) a._k = this._kN = (this._kN || 0) + 1;
            const v = a.v, d2 = (v.position.x - px) ** 2 + (v.position.z - pz) ** 2;
            const every = d2 < C.POSE_NEAR * C.POSE_NEAR ? 1 : d2 < C.POSE_MID * C.POSE_MID ? 2 : 3;
            const mesh = every === 1 || (this._frame + a._k) % every === 0;
            this._pose(a, dt, mesh);
        }
        let town = 0, waiting = 0;
        for (const a of this.agents) { if (!a.w.big) town++; if (a.holding) waiting++; }
        Object.assign(this.stats, { cars: this.agents.length, target: this.target, distracted, town, waiting });
    }

    /**
     * The gap to where car a has to stop for the junction ahead (its stop line), or null to go on: a red (or a yellow it
     * can stop for), a stop sign until it has stood a moment there, giving way (at a stop or yield sign) to cars coming
     * through freely, and anyone else in the junction. Going in, it takes the junction till it's through.
     */
    _junction(a, dt) {
        const net = this.net, w = a.w, toEnd = w.len - a.s;
        a.holding = false;
        if (toEnd > 70) return null;
        const node = net.endNode(w, a.dir);
        if (!net.isJunction(node) || this._res.get(node)?.a === a) return null;
        const ctl = net.endCtl(w, a.dir), line = toEnd - TOWN.STOP_BACK;   // (centre to stop line)
        const gapAt = Math.max(0.1, line + C.S0 - C.LEN / 2);
        let hold = false;
        if (ctl === 2 || ctl === 3) {
            const lamp = signalLamp(ctl - 2, this._t);
            if (lamp === 0 || (lamp === 1 && line > (a.speed * a.speed) / (2 * 3.5))) hold = true;   // red; yellow if it can stop
            else return null;   // (green: the lights keep the crossing traffic apart, every lane goes)
        } else if (ctl === 1 && !a.stopDone) {
            if (a.speed < 0.05 && line < 4) { a.stopWait = (a.stopWait || 0) + dt; if (a.stopWait > TOWN.WAIT) { a.stopDone = true; this.stats.stops++; } }
            hold = !a.stopDone;
        }
        // (at the line: brake to a standstill, not the car-following model's creep)
        if (hold && line < 4 && a.speed < 2) a.speed = Math.max(0, a.speed - 4 * dt);
        if (!hold && line < Math.max(5, a.speed * 1.6)) {
            const r = this._res.get(node);
            // (a holder stuck short of its line for long is passed over: a deadlock broken; one already in, never)
            if (r && (this._t - r.t < TOWN.HOLD_MAX || r.a.w !== r.w || r.w.len - r.a.s < TOWN.STOP_BACK + 0.5)) hold = true;
            else if (ctl === 1 || ctl === 4) {
                for (const o of this._arrive.get(node) || []) if (o.a !== a && o.free && o.eta < TOWN.CLEAR_ETA) { hold = true; break; }
            }
            if (!hold) { this._res.set(node, { a, t: this._t, w, next: a.next && a.next.w }); return null; }
        }
        a.holding = hold;
        return hold ? gapAt : null;
    }

    /** Every car off the road (and out of the shared list). */
    clear() { for (const a of this.agents.slice()) this._remove(a); }
}
