/**
 * js/game/carThings.js
 *
 * What makes one car different from the next: a pizza sign on the roof, a learner being taken slowly, skis, kayaks, bikes,
 * a mattress held on with string, the Christmas tree in December, tin cans behind the newly-weds, snow nobody brushed off,
 * the plough with its amber lamp, the one with the stereo, the one burning oil. And what your own car does as it gets
 * older, colder, wetter and dirtier (`_mine`).
 *
 *   const things = new CarThings(scene, sounds, { ground(x, z, y), soft(x, z), trees(x, z, r), wires(x, z) -> bool, warmth(v) 0..1, bump(k), toast(text) });
 *   things.update(dt, { eye, cars, mine (the car you're in), own (your car, in it or not), lamps (its headlights are on), seat, hour, day, month, date, temp, darkness, light, rain, snow, snowing, wet, wind, windK, inside, people })
 */
import * as THREE from 'three';
import { Sprites, Copies, clamp, R, ease, hash } from './lifeKit.js';
import { Bits, box, tube, ball, ring, rod, model, paint, lettering, Cloth } from './clutter.js';
import { CAR_MODELS, getModelGeometry } from './carModels.js';

export const CAR_THINGS = { RANGE: 95, LEARNER: 0.66, SHED: 11 };
const RACKS = new Set(['civic', 'hatch', 'sedan', 'wagon', 'crossover', 'minivan', 'suv', 'bigsuv', 'ev', 'hothatch', 'micro', 'offroader']), TRUCKS = new Set(['pickup', 'lifted', 'minitruck']), VANS = new Set(['van', 'panelvan']), OLD = new Set(['classic', 'lowrider', 'muscle', 'fastback', 'minitruck', 'wagon', 'hearse']);
/** What a car might be carrying or doing, and how likely: o = { month, date, day, hour, snow }. */
export const ROLES = {
    plough: { p: (o) => (o.snow > 0.25 ? 0.5 : 0), on: (id) => TRUCKS.has(id) },
    ladder: { p: () => 0.45, on: (id) => VANS.has(id) },
    tree: { p: (o) => (o.month === 11 && o.date <= 24 ? 0.14 : 0), on: (id) => RACKS.has(id) },
    flags: { p: (o) => (o.month >= 8 && o.month <= 10 && o.day % 7 >= 5 ? 0.16 : 0), on: (id) => RACKS.has(id) || TRUCKS.has(id) },
    pizza: { p: (o) => (o.hour > 11 || o.hour < 2 ? 0.05 : 0), on: (id) => RACKS.has(id), moving: true },
    learner: { p: (o) => (o.hour > 9 && o.hour < 18 ? 0.035 : 0), on: (id) => RACKS.has(id), moving: true },
    married: { p: (o) => (o.day % 7 === 6 && o.month >= 4 && o.month <= 9 && o.hour > 13 && o.hour < 20 ? 0.03 : 0.0015), on: () => true, moving: true },
    kayaks: { p: (o) => (o.month >= 4 && o.month <= 8 ? 0.05 : 0), on: (id) => RACKS.has(id) },
    bikes: { p: (o) => (o.month >= 3 && o.month <= 9 ? 0.05 : 0.005), on: (id) => RACKS.has(id) },
    box: { p: () => 0.05, on: (id) => RACKS.has(id) },
    mattress: { p: () => 0.014, on: (id) => RACKS.has(id) },
    bass: { p: () => 0.05, on: () => true, moving: true },
    smoker: { p: () => 0.35, on: (id) => OLD.has(id), moving: true },
    brakes: { p: () => 0.1, on: () => true, moving: true }
};
export function roleFor(id, moving, o, rnd = Math.random) {
    for (const k in ROLES) { const S = ROLES[k]; if (S.on(id) && (moving || !S.moving) && rnd() < S.p(o)) return k; }
    return null;
}
/** Where a model's roof is: { y, z (its middle), len, half (its half width) }, and its bonnet: { y, z, len, pitch }. */
export function roofOf(id) {
    const M = CAR_MODELS[id] || CAR_MODELS.civic, c = M.cabin, z0 = c.front + c.rakeF, z1 = c.rear - c.rakeR, n = M.nose, a = n[Math.max(0, n.length - 4)];
    return { y: c.roof, z: (z0 + z1) / 2, len: Math.max(0.5, z1 - z0), half: c.halfW - c.tumble, hood: { y: (a[1] + c.belt) / 2, z: (a[0] + c.front) / 2, len: c.front - a[0], pitch: Math.atan2(c.belt - a[1], c.front - a[0]), half: c.halfW * 0.8 }, nose: n.reduce((m, p) => Math.min(m, p[0]), 0), tail: M.tail.reduce((m, p) => Math.max(m, p[0]), 0) };
}

const PI2 = Math.PI / 2;
function slab() {
    // (a metre each way, rounded over the edges, lumpy on top)
    const g = new THREE.BoxGeometry(1, 1, 1, 10, 2, 12), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
        const x = P.getX(i), y = P.getY(i) + 0.5, z = P.getZ(i), e = Math.max(Math.abs(x), Math.abs(z)) * 2, k = 1 - ease(0.72, 1, e) * 0.75;
        P.setXYZ(i, x * (1 - y * 0.06), y * k * (0.9 + 0.1 * Math.sin(x * 11 + 1) * Math.sin(z * 9)), z * (1 - y * 0.06));
    }
    g.computeVertexNormals();
    return g;
}
function bikeOnRoof(c, x) {
    const P = [];
    for (const z of [-0.5, 0.5]) P.push(ring(0.33, 0.017, x, 0.4, z, 0x17171a, 0, PI2, 0, 18));
    P.push(rod([x, 0.4, -0.5], [x, 0.95, -0.36], 0.018, c), rod([x, 0.82, -0.4], [x, 0.4, 0.05], 0.02, c), rod([x, 0.85, -0.4], [x, 0.84, 0.2], 0.018, c), rod([x, 0.4, 0.05], [x, 0.95, 0.24], 0.018, c), rod([x, 0.4, 0.05], [x, 0.4, 0.5], 0.014, c), rod([x, 0.84, 0.2], [x, 0.4, 0.5], 0.012, c), box(0.1, 0.05, 0.24, x, 0.97, 0.24, 0x1b1b1b), rod([x - 0.22, 0.98, -0.42], [x + 0.22, 0.98, -0.42], 0.013, 0x1b1b1b));
    return P;
}
const bars = (w = 1.2) => [-0.45, 0.45].map((z) => box(w, 0.035, 0.05, 0, 0.06, z, 0x26282b));
function models() {
    const M = {};
    M.pizza = model([box(0.72, 0.05, 0.3, 0, 0.03, 0, 0x1c1c1e)]);
    M.learner = model([box(0.8, 0.04, 0.2, 0, 0.02, 0, 0x1c1c1e)]);
    M.box = model([...bars(), ball(0.5, 0, 0.27, 0, 0x1d2023, 0.78, 0.38, 1.75, 14), box(0.74, 0.02, 1.68, 0, 0.27, 0, 0x3a3e42)]);
    const boat = (x, c) => [ball(0.5, x, 0.27, 0, c, 0.52, 0.32, 3.1, 14), ball(0.2, x, 0.37, 0.12, 0x141516, 0.8, 0.35, 1.5, 10)];
    M.kayaks = model([...bars(1.5), ...boat(-0.33, 0xd8402a), ...boat(0.33, 0xe2b52a)]);
    M.bikes = model([...bars(), ...bikeOnRoof(0x2a62b4, -0.28), ...bikeOnRoof(0xb0301e, 0.3)]);
    {
        const P = []; // a fir on its side, netted, its trunk forwards
        for (let i = 0; i < 7; i++) P.push(tube(0.05 + 0.055 * (6 - i), 0.2 + 0.05 * (6 - i), 0.42, 0, 0.3, -0.85 + i * 0.3, i % 2 ? 0x21472a : 0x29563a, 9, PI2));
        for (let i = 0; i < 46; i++) { const a = hash(i) * 6.28, z = -1 + hash(i * 3) * 2, r = 0.4 - (z + 1) * 0.14; P.push(rod([Math.cos(a) * r * 0.6, 0.32 + Math.sin(a) * r * 0.5, z], [Math.cos(a) * r, 0.32 + Math.sin(a) * r * 0.75, z + 0.22], 0.012, 0x2f6340, 3)); }
        P.push(tube(0.05, 0.05, 0.3, 0, 0.3, -1.2, 0x6a4a30, 7, PI2)); for (const z of [-0.5, 0.35]) P.push(ring(0.43, 0.008, 0, 0.22, z, 0xd8d2c0, 0, 0, 0, 16));
        M.tree = model(P);
    }
    M.mattress = model([box(1.38, 0.24, 1.95, 0, 0.16, 0, 0xe9e6dd, 0.02), box(1.39, 0.03, 1.96, 0, 0.27, 0, 0xc8cdd8, 0.02), ...[-0.55, 0.5].map((z) => box(1.44, 0.27, 0.025, 0, 0.16, z, 0xc8a02a))]);
    M.ladder = model([...bars(1.5), ...[-0.2, 0.2].map((x) => box(0.045, 0.08, 3.3, x + 0.25, 0.13, 0, 0xc8742a)), ...Array.from({ length: 11 }, (_, i) => rod([0.05, 0.13, -1.5 + i * 0.3], [0.45, 0.13, -1.5 + i * 0.3], 0.014, 0xaeb2b4)), tube(0.05, 0.05, 2.6, -0.35, 0.13, 0, 0xe4e2da, 8, PI2), tube(0.05, 0.05, 2.6, -0.48, 0.13, 0, 0xe4e2da, 8, PI2)]);
    {
        // (its own z = 0 at the front of the truck)
        const P = [];
        for (let i = 0; i < 5; i++) { const a = -0.7 + i * 0.32; P.push(box(2.5, 0.2, 0.03, 0, 0.16 + i * 0.16, -0.62 + Math.abs(i - 1.6) * -0.055, 0xd8a01c, a * 0.5)); }
        P.push(box(2.52, 0.07, 0.05, 0, 0.06, -0.66, 0x33363a), ...[-0.9, -0.3, 0.3, 0.9].map((x) => box(0.05, 0.75, 0.08, x, 0.46, -0.56, 0x22252a)), rod([-0.45, 0.35, -0.05], [-0.45, 0.35, -0.55], 0.05, 0x22252a), rod([0.45, 0.35, -0.05], [0.45, 0.35, -0.55], 0.05, 0x22252a), rod([0, 0.75, -0.05], [0, 0.4, -0.55], 0.04, 0x22252a), rod([-1.15, 0.8, -0.6], [-1.15, 1.35, -0.6], 0.012, 0xe0581c), rod([1.15, 0.8, -0.6], [1.15, 1.35, -0.6], 0.012, 0xe0581c));
        M.plough = model(P);
    }
    M.beacon = model([tube(0.085, 0.1, 0.05, 0, 0.025, 0, 0x1a1a1c, 10), tube(0.065, 0.08, 0.13, 0, 0.11, 0, 0xe08a14, 10)]);
    M.can = model([tube(0.033, 0.033, 0.11, 0, 0.033, 0, 0xb9bec2, 8, 0, 0, PI2)]);
    M.staff = model([rod([0, 0, 0], [0, 0.42, 0.05], 0.007, 0xe8e8e8)]);
    return M;
}
const CHIP = () => { const P = []; for (let i = 0; i < 9; i++) { const a = i * 0.698 + hash(i) * 0.4, l = 0.008 + hash(i * 3) * 0.02; P.push(rod([0, 0, 0], [Math.cos(a) * l, Math.sin(a) * l, 0], 0.0006, 0xdfe8ec, 3)); } P.push(ball(0.0035, 0, 0, 0, 0xf4f8fa, 1, 1, 0.3, 6)); return model(P); };
const SPLAT = () => { const P = [ball(0.02, 0, 0, 0, 0xe9e8e0, 1, 0.12, 1.5, 8), ball(0.009, 0.004, 0.002, -0.004, 0x3c3a30, 1, 0.3, 1.2, 6)]; for (let i = 0; i < 6; i++) P.push(ball(0.006, (hash(i) - 0.5) * 0.07, 0, (hash(i * 7) - 0.5) * 0.09, 0xe9e8e0, 1, 0.15, 1, 5)); return model(P); };

const SQUEAL = [['sine', 0, 2350, 2180, 0.7, 0.05], ['sine', 0, 4720, 4380, 0.6, 0.02], ['n', 0, 2400, 2200, 0.6, 0.06, 6]], GRIND = [['n', 0, 480, 340, 0.55, 0.3, 1.5], ['n', 0, 1500, 1100, 0.5, 0.14, 1.2]], BANG = [['n', 0, 420, 120, 0.13, 1.3, 0.7], ['sine', 0, 110, 50, 0.11, 0.5], ['n', 0.02, 2200, 900, 0.05, 0.4, 0.8]];
const KICK = [['sine', 0, 74, 38, 0.3, 0.9], ['n', 0, 90, 60, 0.2, 0.4, 1]], CAN = [['n', 0, 3100, 2400, 0.05, 0.22, 4], ['triangle', 0, 2300, 2100, 0.04, 0.05]], PING = [['n', 0, 2900, 1900, 0.025, 0.3, 3], ['sine', 0, 2100, 1700, 0.03, 0.04]], CRACK = [['n', 0, 4200, 2200, 0.05, 0.9, 1], ['sine', 0, 2600, 1500, 0.03, 0.2]];
const BELT = [['sawtooth', 0, 1480, 1720, 1.1, 0.03], ['sine', 0, 2960, 3400, 1.1, 0.03], ['sawtooth', 1.0, 1700, 1200, 0.7, 0.018]], POPS = [['n', 0, 900, 300, 0.05, 0.6, 0.9], ['sine', 0, 130, 70, 0.05, 0.25]], CHIME = [0, 0.55, 1.1, 1.65].flatMap((t) => [['sine', t, 880, 880, 0.45, 0.06], ['sine', t, 1320, 1320, 0.3, 0.02]]), GROAN = [['sawtooth', 0, 118, 104, 0.5, 0.05], ['n', 0, 320, 260, 0.5, 0.14, 2]], CREAK = [['sawtooth', 0, 310, 240, 0.11, 0.022], ['n', 0, 800, 500, 0.1, 0.08, 5]];
const _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _q2 = new THREE.Quaternion();

export class CarThings {
    constructor(scene, sounds, env) {
        this.env = env; this.sounds = sounds;
        const P = paint({ name: 'CarThings' }), M = models();
        this.draw = {};
        for (const [k, n] of Object.entries({ box: 12, kayaks: 8, bikes: 8, tree: 10, mattress: 4, ladder: 14, plough: 6, beacon: 6, can: 40, staff: 24, pizza: 8, learner: 8 })) this.draw[k] = new Copies(scene, M[k], P, n, `car_${k}`, { shadow: true });
        // the lit signs: two faces and a skin that glows at night
        const sign = (tex, w, h, name) => { const g = new THREE.PlaneGeometry(w, h), back = g.clone().rotateY(Math.PI), m = new THREE.MeshLambertMaterial({ name: 'RoofSign', map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0 }); return { mat: m, a: new Copies(scene, g.translate(0, h / 2 + 0.05, 0.1), m, 8, name), b: new Copies(scene, back.translate(0, h / 2 + 0.05, -0.1), m, 8, name + '_back') }; };
        this.pizza = sign(lettering([['PIZZA', 0.4, 76, '#fff'], ['HOT · DELIVERED', 0.8, 26, '#ffe08a']], { w: 256, h: 128, back: '#c22318' }), 0.66, 0.33, 'pizza_sign');
        this.learner = sign(lettering([['STUDENT', 0.34, 52], ['DRIVER', 0.74, 52]], { w: 256, h: 128, back: '#f5d21e', edge: '#111' }), 0.72, 0.36, 'student_sign');
        this.married = new Copies(scene, new THREE.PlaneGeometry(0.9, 0.3), new THREE.MeshLambertMaterial({ name: 'RoofSign', map: lettering([['JUST', 0.3, 40, '#fff'], ['MARRIED', 0.72, 46, '#fff']], { w: 256, h: 96, back: '#b0486a' }), side: THREE.DoubleSide }), 4, 'just_married');
        this.flag = new Cloth(scene, 24, 'car_flags');
        const snow = new THREE.MeshLambertMaterial({ name: 'CarSnow', color: 0xeef3f9, emissive: 0x1a1e24 });
        this.caps = new Copies(scene, slab(), snow, 150, 'car_snow', { shadow: false });
        this.chips = new Copies(scene, CHIP(), new THREE.MeshBasicMaterial({ name: 'StoneChip', vertexColors: true }), 12, 'stone_chips', { order: 4 }); this.dirt = new Copies(scene, SPLAT(), paint({ name: 'Droppings' }), 24, 'droppings');
        this.leaf = new Copies(scene, new THREE.PlaneGeometry(0.085, 0.07).rotateX(-PI2), new THREE.MeshLambertMaterial({ name: 'CarLeaf', side: THREE.DoubleSide }), 40, 'car_leaves', { color: true });
        this.lamps = new Sprites(scene, { capacity: 60, name: 'car_beacons', far: 420 });
        this.puffs = new Bits(scene, 'car_smoke', { capacity: 300, puff: true }); this.powder = new Bits(scene, 'car_powder', { capacity: 500, far: 160 });
        this.info = new WeakMap(); this.t = 0; this.beat = 0; this.me = { leaves: [], chips: [], dirt: [], parked: 0, rust: 0, sat: 0, fan: 0, stopT: 0, lift: 0, wasThrottle: 0, was: null, pingT: 0, steamT: 0, creakT: 0, groanT: 0, chipT: 40, startWas: true };
        this.count = { roles: 0, bangs: 0, pings: 0, chips: 0, pops: 0, squeals: 0, dirt: 0 };
    }
    /** A place on the car to the world: (x right, y up, z back). */
    _on(v, x, y, z) { _e.set(v.groundPitch || 0, v.yaw, v.groundRoll || 0); return _p.set(x, y, z).applyEuler(_e).add(_s.set(v.position.x, v.position.y || 0, v.position.z)); }
    _put(set, v, x, y, z, sx = 1, sy = sx, sz = sx, color = null, pitch = 0) { const p = this._on(v, x, y, z); set.put(p.x, p.y, p.z, v.yaw, (v.groundPitch || 0) + pitch, v.groundRoll || 0, sx, sy, sz, color); }

    _look(v, o) {
        let T = this.info.get(v);
        if (T && Math.hypot(T.x - v.position.x, T.z - v.position.z) < 60) { T.x = v.position.x; T.z = v.position.z; return T; }
        const moving = Math.abs(v.speed || 0) > 1 || !v.isParked, role = v === o.own || v.isPolice || v.hasSiren || v.modelId === 'cruiser' || v.modelId === 'taxi' ? null : this.only && ROLES[this.only].on(v.modelId) ? this.only : roleFor(v.modelId, moving, o);
        if (role) this.count.roles++;
        // (most of those parked outside have what fell; people brush it off before they set off, or don't)
        T = { role, x: v.position.x, z: v.position.z, snow: v === o.own ? 0 : moving ? (Math.random() < 0.3 ? 0.55 : 0.08) : Math.random() < 0.85 ? 1 : 0.1, seed: Math.random(), t: 0, was: 0, roof: roofOf(v.modelId) };
        v.timid = role === 'learner' ? CAR_THINGS.LEARNER : 1;
        this.info.set(v, T);
        return T;
    }

    update(dt, o) {
        this.t += dt;
        const E = o.eye, D = this.draw, all = [...Object.values(D), this.pizza.a, this.pizza.b, this.learner.a, this.learner.b, this.married, this.flag, this.caps];
        for (const s of all) s.begin(E);
        this.lamps.begin(E); this.flag.blow(this.t, 1);
        this.pizza.mat.emissiveIntensity = this.learner.mat.emissiveIntensity = 0.1 + 0.75 * ease(0.3, 0.7, o.darkness);
        let bass = null, bd = 60;
        if (!o.inside) for (const v of o.cars) {
            const d = Math.hypot(v.position.x - E.x, v.position.z - E.z);
            if (d > CAR_THINGS.RANGE || v.burnt || v.isPlane || v.modelId === 'skimmer') continue;
            const T = this._look(v, o), F = T.roof, sp = Math.abs(v.speed || 0);
            this._snow(dt, o, v, T, F, sp, d);
            if (!T.role || v.wrecked) { T.was = sp; continue; }
            const drop = (T.was - sp) / Math.max(dt, 1e-3);
            switch (T.role) {
                case 'pizza': case 'learner': { const S = this[T.role]; this._put(D[T.role], v, 0, F.y, F.z); this._put(S.a, v, 0, F.y, F.z); this._put(S.b, v, 0, F.y, F.z); break; }
                case 'box': case 'kayaks': case 'bikes': case 'tree': case 'mattress': case 'ladder': this._put(D[T.role], v, 0, F.y, F.z); break;
                case 'flags': for (const s of [-1, 1]) { this._put(D.staff, v, s * (F.half + 0.1), F.y - 0.16, F.z - 0.2); const p = this._on(v, s * (F.half + 0.1), F.y + 0.24, F.z - 0.16); this.flag.put(p.x, p.y, p.z, v.yaw - PI2, 0, 0, 0.42, 0.27, 1, ORANGE); } break;
                case 'plough': this._plough(dt, o, v, T, F, sp, d); break;
                case 'married': {
                    this._put(this.married, v, 0, F.y - 0.32, F.tail + 0.06);
                    for (let i = 0; i < 6; i++) { const k = Math.min(1, sp / 4), hop = sp > 1 ? Math.abs(Math.sin(this.t * (9 + i * 2.3) + i)) * 0.07 * k : 0, x = (i - 2.5) * 0.16 + Math.sin(this.t * (3 + i) + i * 2) * 0.1 * k, p = this._on(v, x, 0, F.tail + 0.35 + (i % 3) * 0.3); D.can.put(p.x, (this.env.ground(p.x, p.z, (v.position.y || 0) + 0.5) || p.y) + hop, p.z, v.yaw + this.t * i * k, this.t * 12 * k, 0); }
                    if (sp > 1.5 && d < 50 && (T.t -= dt) < 0) { T.t = R(0.05, 0.16); this.sounds.play('can', CAN, { x: v.position.x, z: v.position.z, range: 45, level: R(0.1, 0.4), rate: R(0.7, 1.4) }); }
                    break;
                }
                case 'bass': if (d < bd) { bd = d; bass = v; } break;
                case 'smoker':
                    if (v.engineOn !== false && (T.t -= dt) < 0) { T.t = R(0.09, 0.2); const p = this._on(v, 0.5, 0.3, F.tail + 0.1); this.puffs.spawn({ x: p.x, y: p.y, z: p.z, vx: 0, vy: 0.35, vz: 0, T: R(1.6, 3), s: 0.22, grow: 0.5, drag: 0.8, c: [0.62, 0.68, 0.8], a: 0.3 }); }
                    if (sp > 2 && Math.random() < dt / 26 && d < 90) this._backfire(o, v, F);
                    break;
                case 'brakes': if (drop > 1.1 && sp < 6 && sp > 0.4 && d < 60 && this.t > (T.quiet || 0)) { T.quiet = this.t + 2.5; this.count.squeals++; this.sounds.play('squeal', SQUEAL, { x: v.position.x, z: v.position.z, range: 60, level: 0.55, rate: 0.85 + T.seed * 0.35 }); } break;
            }
            T.was = sp;
        }
        for (const s of all) s.end();
        // ---- the one you hear before you see: 96 to the minute ----
        if (bass) { const b = Math.floor(this.t / 0.3125); if (b !== this.beat) { this.beat = b; const n = b % 16; if ([0, 3, 6, 8, 11, 14].includes(n)) this.sounds.play('bass', KICK, { x: bass.position.x, z: bass.position.z, range: 60, level: 0.75, rate: [1, 1, 0.84, 1.12][Math.floor(b / 16) % 4], inside: 1 }); } }
        this._mine(dt, o);
        this.lamps.end();
        this.puffs.update(dt, o); this.powder.update(dt, o);
    }
    _backfire(o, v, F) {
        this.count.bangs++;
        const p = this._on(v, 0.5, 0.3, F.tail + 0.1);
        this.sounds.play('backfire', BANG, { x: p.x, z: p.z, range: 140, level: 0.9 });
        this.puffs.spawn({ x: p.x, y: p.y, z: p.z, vx: 0, vy: 0.4, vz: 0, T: 1.6, s: 0.5, grow: 1, drag: 0.8, c: [0.2, 0.2, 0.22], a: 0.6 });
        if (this.onBang) this.onBang(v);
    }
    _snow(dt, o, v, T, F, sp, d) {
        const own = v === o.own;
        // settles on it while it stands; goes in the thaw, and off the back of it on the road
        if (o.snowing > 0.05 && sp < 1) T.snow = Math.min(1, T.snow + dt * o.snowing / 70);
        const lying = own ? T.snow : T.snow * clamp(o.snow * 1.6);
        if (sp > CAR_THINGS.SHED && T.snow > 0.05) {
            T.snow = Math.max(0, T.snow - dt * 0.045 * (sp / 15));
            if (lying > 0.1 && d < 80) for (let n = dt * 45 * lying; n > Math.random(); n--) { const p = this._on(v, R(-F.half, F.half), F.y + 0.1, F.z + F.len * 0.4); this.powder.spawn({ x: p.x, y: p.y, z: p.z, vx: -Math.sin(v.yaw) * sp * 0.45 + R(-0.6, 0.6), vy: R(0.3, 1.4), vz: -Math.cos(v.yaw) * sp * 0.45 + R(-0.6, 0.6), T: R(0.5, 1.3), s: R(0.04, 0.16), drag: 1.5, g: 1.6, c: [0.95, 0.97, 1], a: 0.7 }); }
        }
        if (own && o.temp > 34) T.snow = Math.max(0, T.snow - dt * (o.temp - 33) / 900);
        if (lying < 0.06 || T.role === 'plough') return;
        const th = 0.03 + 0.11 * lying, H = F.hood;
        if (!T.role || !this.draw[T.role]) this._put(this.caps, v, 0, F.y - 0.01, F.z, F.half * 1.96, th, F.len * 1.06);
        // (the bonnet's warm once it's been running)
        const k = clamp(1 - 1.5 * this.env.warmth(v));
        if (k > 0.1 && H.len > 0.4) this._put(this.caps, v, 0, H.y - 0.02, H.z, H.half * 1.9, th * 0.8 * k, H.len * 1.02, null, -H.pitch);
    }
    _plough(dt, o, v, T, F, sp, d) {
        const up = sp > 0.5 && o.snow > 0.1 ? 0 : 0.28; T.up = (T.up ?? 0.28) + (up - (T.up ?? 0.28)) * Math.min(1, dt * 2);
        this._put(this.draw.plough, v, 0, 0.02 + T.up, F.nose); this._put(this.draw.beacon, v, 0, F.y, F.z - F.len * 0.3);
        // (the lamp goes round: a flash as it faces you)
        const p = this._on(v, 0, F.y + 0.11, F.z - F.len * 0.3).clone(), f = Math.pow(Math.max(0, Math.cos(this.t * 8 + T.seed * 6 - Math.atan2(o.eye.x - p.x, o.eye.z - p.z))), 6), n = 0.35 + 0.65 * o.darkness;
        this.lamps.add(p.x, p.y, p.z, 0.3, 1, 0.55, 0.08, 0.5); this.lamps.add(p.x, p.y, p.z, 0.6 + 2.6 * f * n, 1, 0.5, 0.06, 0.25 + 0.55 * f * n);
        if (sp < 1.5 || d > 90 || T.up > 0.1) return;
        for (let i = dt * 55; i > Math.random(); i--) { const a = this._on(v, R(0.9, 1.35), 0.12, F.nose - 0.5), s = v.yaw; this.powder.spawn({ x: a.x, y: a.y, z: a.z, vx: Math.cos(s) * R(1.5, 3.6) - Math.sin(s) * sp * 0.5, vy: R(0.5, 2.2), vz: -Math.sin(s) * R(1.5, 3.6) - Math.cos(s) * sp * 0.5, T: 0.9, s: R(0.07, 0.24), g: 5, c: [0.93, 0.95, 1], a: 0.8 }); }
        for (let i = dt * 30; i > Math.random(); i--) { const a = this._on(v, R(-0.3, 0.3), 0.45, F.tail + 0.15); this.powder.spawn({ x: a.x, y: a.y, z: a.z, vx: R(-3, 3), vy: R(0, 0.8), vz: R(-3, 3), T: 0.6, s: 0.03, g: 9, c: [0.9, 0.9, 0.88], a: 1 }); }
    }

    // ---- your own car ----
    _mine(dt, o) {
        const me = this.me, v = o.mine, own = o.own, S = this.sounds;
        this.chips.begin(o.eye); this.dirt.begin(o.eye); this.leaf.begin(o.eye);
        if (me.car !== own) { me.car = own; me.leaves.length = me.dirt.length = me.chips.length = 0; me.rust = 0; me.parked = 0; }
        if (v) {
            const sp = Math.abs(v.speed || 0), rpm = v.rpm || 0, E = (v.model && v.model.engine) || (CAR_MODELS[v.modelId] || {}).engine || {}, warm = this.env.warmth(v), on = v.engineOn !== false, loud = o.seat ? 1 : 0.6, electric = v.modelId === 'ev', soft = this.env.soft(v.position.x, v.position.z);
            me.parked = 0;
            // stones in the wheel arches, off the grass and the gravel of a broken edge
            if (soft && sp > 5 && (me.pingT -= dt) < 0) { me.pingT = R(0.05, 0.5) * 12 / sp; this.count.pings++; S.play('ping', PING, { level: R(0.1, 0.4) * loud, rate: R(0.6, 1.4), inside: 0 }); }
            // one thrown up by whoever's in front, now and then, into the glass
            if ((me.chipT -= dt) < 0) { me.chipT = 1; if (sp > 20 && me.chips.length < 6 && Math.random() < (this.chipOdds || 0.006) && o.cars.some((c) => { const dx = c.position.x - v.position.x, dz = c.position.z - v.position.z, a = -dx * Math.sin(v.yaw) - dz * Math.cos(v.yaw); return c !== v && a > 5 && a < 32 && Math.abs(dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw)) < 2; })) this.chip(v); }
            // rust on the discs after a wet night: a stop or two's grinding, and it's gone
            const braking = v.inputBrake > 0.2 && sp > 1.5;
            if (braking && me.rust > 0.05) { if (this.t > me.stopT) { me.stopT = this.t + 0.5; S.play('grind', GRIND, { level: 0.5 * me.rust * loud, inside: 0 }); } me.rust = Math.max(0, me.rust - dt * 0.3); }
            // the belt, cold and damp
            if (on && !me.startWas && !electric && (o.wet > 0.3 || o.temp < 38) && warm < 0.3) S.play('belt', BELT, { level: 0.5 * loud, rate: R(0.9, 1.1), inside: 0 });
            me.startWas = on;
            // lifting off at high revs: something with a loud exhaust answers
            const throttle = v.inputThrottle || 0;
            if (me.wasThrottle > 0.7 && throttle < 0.2 && rpm > (E.redline || 7000) * 0.62 && !electric && ['coupe', 'muscle', 'supercar', 'rally', 'hothatch', 'gt', 'fastback', 'roadster', 'classic'].includes(v.modelId)) me.lift = 3 + Math.floor(R(0, 5));
            me.wasThrottle = throttle;
            if (me.lift > 0 && (me.popT = (me.popT || 0) - dt) < 0) { me.lift--; me.popT = R(0.04, 0.16); this.count.pops++; S.play('pop', POPS, { level: R(0.25, 0.7) * loud, rate: R(0.8, 1.3), inside: 0 }); }
            // the wind finding a door seal, fast or from the side
            const side = Math.abs(o.wind.x * Math.cos(v.yaw) - o.wind.z * Math.sin(v.yaw)), whistle = ease(27, 40, sp + side * 0.5) * (1 - (v.windowsDown || 0));
            S.loop('seal', { f: 1900, q: 14 }).set(o.seat ? whistle * 0.05 : 0, 0.5, 1750 + 260 * Math.sin(this.t * 1.7) + sp * 9);
            // the steering pump, hard over at a standstill
            if (on && !electric && sp < 1.2 && Math.abs(v.inputSteer || 0) > 0.95 && (me.groanT -= dt) < 0) { me.groanT = 0.5; S.play('groan', GROAN, { level: 0.35 * loud, inside: 0 }); }
            // stiff joints, in the cold or in something old
            const jolt = Math.abs((v.groundPitch || 0) - (me.pitch || 0)) / Math.max(dt, 1e-3); me.pitch = v.groundPitch || 0;
            if (sp > 1 && sp < 14 && jolt > 0.09 && (o.temp < 30 || OLD.has(v.modelId)) && (me.creakT -= dt) < 0) { me.creakT = R(0.3, 1.2); S.play('creak', CREAK, { level: R(0.3, 0.8) * loud, rate: R(0.7, 1.3), inside: 0 }); }
            // packed snow under the tyres
            S.loop('snowtyres', { f: 620, q: 1.1 }).set(o.snow > 0.15 ? Math.min(1, sp / 9) * 0.085 * clamp(o.snow * 1.5) * loud : 0, 0, 380 + sp * 26);
            me.fan = warm; me.was = v; me.lampsOn = o.lamps;
        } else {
            S.loop('seal').set(0); S.loop('snowtyres').set(0);
            if (me.was) { if (me.lampsOn && o.lampsLeft) { S.play('lightsleft', CHIME, { x: me.was.position.x, z: me.was.position.z, range: 18, level: 0.8 }); } me.fanT = me.fan > 0.75 && o.temp > 40 ? 9 + 22 * (me.fan - 0.75) * 4 : 0; me.was = null; }
        }
        // the fan, running on after a hard drive
        let fan = 0, pan = 0;
        if (me.fanT > 0 && own) { me.fanT -= dt; const q = S.place(own.position.x, own.position.z, 22); fan = q.gain * 0.22 * clamp(me.fanT); pan = q.pan; if (v) fan = me.fanT = 0; }
        S.loop('fan', { f: 310, q: 1.6 }).set(fan, pan);
        if (own && !own.burnt) {
            const F = roofOf(own.modelId), H = F.hood, sp = Math.abs(own.speed || 0), near = Math.hypot(own.position.x - o.eye.x, own.position.z - o.eye.z) < 70, leafy = o.month === 9 || o.month === 10;
            if (!v || v !== own) {
                me.parked += dt;
                me.rust = Math.min(1, me.rust + dt * (o.wet > 0.2 ? 1 / 90 : 1 / 900));
                if (me.parked > 12 && (me.sat -= dt) < 0) {
                    me.sat = R(7, 22);
                    const T = this.env.trees(own.position.x, own.position.z, 7), under = T.length > 0;
                    const spot = () => (Math.random() < 0.5 ? { x: R(-F.half, F.half) * 0.8, y: F.y + 0.006, z: F.z + R(-0.45, 0.45) * F.len, p: 0 } : (() => { const u = R(-0.45, 0.45) * H.len; return { x: R(-H.half, H.half) * 0.8, y: H.y + 0.012 + u * Math.tan(H.pitch), z: H.z + u, p: -H.pitch }; })());
                    if (under && leafy && me.leaves.length < 30) me.leaves.push({ ...spot(), yaw: R(0, 6), c: LEAVES[Math.floor(Math.random() * 4)] });
                    if ((under || this.env.wires(own.position.x, own.position.z)) && o.rain < 0.05 && o.month > 1 && Math.random() < 0.22 && me.dirt.length < 16) { me.dirt.push({ ...spot(), yaw: R(0, 6), s: R(0.8, 1.9) }); this.count.dirt++; }
                }
            } else {
                // off they go as you pull away
                if (sp > 6 && me.leaves.length && Math.random() < dt * sp * 0.25) { const l = me.leaves.pop(), p = this._on(own, l.x, l.y + 0.05, l.z); this.powder.spawn({ x: p.x, y: p.y, z: p.z, vx: -Math.sin(own.yaw) * sp * 0.5, vy: R(1, 2.4), vz: -Math.cos(own.yaw) * sp * 0.5, T: 2, s: 0.1, g: 2, drag: 1.5, c: [l.c.r, l.c.g, l.c.b], a: 1 }); }
                // rain on a hot bonnet
                if (o.rain > 0.1 && sp < 5 && this.env.warmth(own) > 0.6 && (me.steamT -= dt) < 0) { me.steamT = R(0.25, 0.6); const p = this._on(own, R(-0.5, 0.5), H.y + 0.05, H.z + R(-0.3, 0.3)); this.puffs.spawn({ x: p.x, y: p.y, z: p.z, vx: 0, vy: 0.5, vz: 0, T: 2, s: 0.25, grow: 0.4, drag: 0.9, c: [0.85, 0.87, 0.9], a: 0.16 }); }
            }
            // (a good wash)
            if (o.rain > 0.25 && me.dirt.length && Math.random() < dt / 25) me.dirt.pop();
            if (near) {
                for (const l of me.leaves) { const p = this._on(own, l.x, l.y, l.z); this.leaf.put(p.x, p.y, p.z, own.yaw + l.yaw, (own.groundPitch || 0) + l.p * Math.cos(l.yaw), 0.06, 1, 1, 1, l.c); }
                for (const l of me.dirt) { const p = this._on(own, l.x, l.y, l.z); this.dirt.put(p.x, p.y, p.z, own.yaw, (own.groundPitch || 0) + l.p, own.groundRoll || 0, l.s); }
                if (me.chips.length) this._chips(own);
            }
        }
        this.chips.end(); this.dirt.end(); this.leaf.end();
    }
    /** A stone into the windscreen. */
    chip(v) {
        this.count.chips++;
        this.me.chips.push({ u: R(0.12, 0.88), w: R(0.15, 0.85), a: R(0, 6), s: R(0.8, 1.7) });
        this.sounds.play('chip', CRACK, { level: 0.9, inside: 0 });
        if (this.env.bump) this.env.bump(0.014);
        if (this.me.chips.length === 1 && this.env.toast) this.env.toast('A stone chipped the windscreen');
    }
    _chips(v) {
        const W = getModelGeometry(v.modelId).windows.front;
        if (!W) return;
        _e.set(v.groundPitch || 0, v.yaw, v.groundRoll || 0);
        const Q = _q.setFromEuler(_e), N = _q2.setFromUnitVectors(_z, W.N);
        for (const c of this.me.chips) {
            const x = W.u0 + (W.u1 - W.u0) * c.u, y = W.v0 + (W.v1 - W.v0) * c.w;
            _p.copy(W.origin).addScaledVector(W.U, x).addScaledVector(W.V, y).addScaledVector(W.N, 0.004).applyQuaternion(Q);
            _p.x += v.position.x; _p.y += v.position.y || 0; _p.z += v.position.z;
            this.chips.add(_m.compose(_p, _q3.copy(Q).multiply(N), _s.setScalar(c.s)));
        }
    }
}
const _z = new THREE.Vector3(0, 0, 1), _q3 = new THREE.Quaternion(), ORANGE = new THREE.Color(0xe0581c), LEAVES = [0xc8641e, 0xd98a24, 0xb5341c, 0xe0b030].map((h) => new THREE.Color(h));
