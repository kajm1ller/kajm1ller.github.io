/**
 * js/game/streetBits.js
 *
 * The street itself: manholes that steam in the cold, drains gulping in the rain, a stretch dug up behind barrels, flyers on
 * the poles, trainers over the wires, boughs down after a storm, chalk on the pavement, flags outside the public buildings
 * with the rope knocking, kitchens letting off steam, crossings that chirp, school bells, the siren test at noon on a
 * Saturday, a neighbour's mower. And people who notice: the sky, a siren going by, the cold, the heat, the thunder, the rain.
 *
 *   const bits = new StreetBits(scene, sounds, { ground(x, z, y), lanes(x, z, r), town(x, z), downtown(x, z), trees(x, z, r), homes: () => [...], lines: [PowerLines, ...], posts: [StreetLamps, ...], signals: () => [{ x, z, green }],
 *       publics: () => [{ x, z, nx, nz, school }], kitchens(x, z, r) -> [{ x, y, z }], soft(x, z), clear(x, z, r), skyEvent() -> string | null, say(ped, line, loud), emote(ped, what, s) });
 *   bits.update(dt, { eye, you, people, sirens, hour, day, month, temp, darkness, light, rain, storm (0..1), snow, wet, wind, windK, inside })
 *   bits.thunder(metres)   bits.bang(x, z)
 */
import * as THREE from 'three';
import { Copies, Sprites, clamp, R, ease, hash, hash2, hours } from './lifeKit.js';
import { Clutter, Bits, Cloth, usFlag, lettering, boards, box, tube, ball, rod, model } from './clutter.js';

export const STREET = { RANGE: 130, BELLS: [8, 11.5, 12.25, 15], TEST_DAY: 6, WORKS: 1 / 40 };
/** School bells between these two hours of a school day? */
export const bellBetween = (day, month, a, b) => day % 7 < 5 && (month < 5 || month > 7) && STREET.BELLS.some((t) => a < t && b >= t && b - a < 1);
/** Is it the siren test? (noon on a Saturday) */
export const sirenTest = (day, a, b) => day % 7 === STREET.TEST_DAY && a < 12 && b >= 12 && b - a < 1;
/** What somebody down the road is out with: 'mower' | 'blower' | 'snowblower' | null. */
export function outWith(o) {
    if (o.hour < 9 || o.hour > 18.5 || o.rain > 0.05) return null;
    if (o.snow > 0.3) return 'snowblower';
    if (o.month === 9 || o.month === 10) return 'blower';
    return o.month >= 3 && o.month <= 8 && o.temp > 50 ? 'mower' : null;
}
/** What the weather makes people do with themselves. */
export function manner(temp, rain, wind) {
    if (temp < 34) return ['shiver', 'shiver', 'crossArms'];
    if (temp > 84) return ['fan', 'fan', 'handsHips'];
    return rain < 0.02 && wind > 0.55 ? ['crossArms'] : null;
}

const AMBER = 0xe8641a, PI2 = Math.PI / 2;
function still() {
    const M = {};
    M.cover = model([tube(0.36, 0.36, 0.012, 0, 0.004, 0, 0x2b2a29, 18), ...Array.from({ length: 12 }, (_, i) => box(0.05, 0.004, 0.05, Math.cos(i * 0.5236) * (i % 2 ? 0.25 : 0.14), 0.012, Math.sin(i * 0.5236) * (i % 2 ? 0.25 : 0.14), 0x3a3836))]);
    M.barrel = model([tube(0.24, 0.3, 0.95, 0, 0.5, 0, AMBER, 14), tube(0.262, 0.272, 0.13, 0, 0.72, 0, 0xf0eee8, 14), tube(0.282, 0.292, 0.13, 0, 0.42, 0, 0xf0eee8, 14), tube(0.38, 0.4, 0.07, 0, 0.035, 0, 0x1b1b1c, 14), box(0.15, 0.13, 0.07, 0, 1.06, 0, 0x2a2a2a)]);
    M.cone = model([tube(0.03, 0.15, 0.68, 0, 0.36, 0, AMBER, 10), tube(0.075, 0.1, 0.12, 0, 0.44, 0, 0xf0eee8, 10), box(0.36, 0.035, 0.36, 0, 0.018, 0, 0x1b1b1c)]);
    M.signPost = model([rod([-0.45, 0, 0.3], [0, 1.05, 0], 0.02, 0x8d9296), rod([0.45, 0, 0.3], [0, 1.05, 0], 0.02, 0x8d9296), rod([0, 0, -0.45], [0, 1.05, 0], 0.02, 0x8d9296), rod([0, 1, 0], [0, 2.1, 0], 0.02, 0x8d9296)]);
    {
        const P = [ball(1, 0, 0, 0, 0x7a6a58, 1.5, 0.75, 1.3, 12), ball(0.7, 1.1, 0, 0.4, 0x6e5f50, 1.2, 0.6, 1.2, 10)];
        for (let i = 0; i < 22; i++) P.push(ball(0.06 + hash(i) * 0.1, Math.cos(i * 2.4) * (1 + hash(i * 3)), 0.08 + hash(i * 5) * 0.35, Math.sin(i * 2.4) * (0.8 + hash(i * 7)), 0x85786a, 1, 0.7, 1, 5));
        M.heap = model(P);
    }
    M.digger = model([...[-0.72, 0.72].flatMap((x) => [box(0.38, 0.5, 2.3, x, 0.38, 0, 0x1d1d1f), tube(0.25, 0.25, 0.4, x, 0.3, -1.1, 0x1d1d1f, 12, 0, 0, PI2), tube(0.25, 0.25, 0.4, x, 0.3, 1.1, 0x1d1d1f, 12, 0, 0, PI2)]), box(1.7, 0.75, 1.9, 0, 1.15, 0.25, 0xe0a81c), box(0.85, 1.25, 1.1, -0.42, 2.05, -0.1, 0x26343c), box(0.9, 0.07, 1.2, -0.42, 2.7, -0.1, 0xe0a81c), rod([0.42, 1.4, -0.5], [0.42, 3.1, -2.1], 0.14, 0xe0a81c, 6), rod([0.42, 3.1, -2.1], [0.42, 1.4, -3.6], 0.11, 0xe0a81c, 6), rod([0.42, 2.0, -0.9], [0.42, 2.75, -1.7], 0.05, 0xc8ccd0, 6), box(0.7, 0.55, 0.5, 0.42, 1.05, -3.55, 0x3a3c3f, 0.4)]);
    {
        const P = [rod([-1.5, 0.12, 0], [0.4, 0.16, 0.12], 0.07, 0x5a4636, 7), rod([0.4, 0.16, 0.12], [1.7, 0.3, -0.2], 0.045, 0x5a4636, 6)];
        for (let i = 0; i < 15; i++) { const x = -0.9 + i * 0.18, s = i % 2 ? 1 : -1, l = 0.5 + hash(i) * 0.8; P.push(rod([x, 0.14, 0.05], [x + l * 0.7, 0.12 + hash(i * 3) * 0.55, s * l * 0.7], 0.016, 0x5f4a39, 4)); }
        M.bough = model(P);
        M.boughLeaves = model([...P.slice(0, 2), ...Array.from({ length: 30 }, (_, i) => ball(0.13, -0.6 + hash(i) * 2.3, 0.15 + hash(i * 3) * 0.5, (hash(i * 5) - 0.5) * 1.7, i % 3 ? 0x46742f : 0x5a8a3a, 1.2, 0.5, 1, 5))]);
    }
    M.flagpole = model([tube(0.045, 0.075, 8, 0, 4, 0, 0xc8ccd0, 10), ball(0.1, 0, 8.06, 0, 0xd8b23a), tube(0.28, 0.34, 0.25, 0, 0.12, 0, 0xa9a69e, 14), rod([0.07, 1.2, 0], [0.07, 7.9, 0], 0.006, 0xe8e6e0, 3)]);
    M.shoes = model([-1, 1].flatMap((s) => [rod([0, 0, 0], [s * 0.07, -0.5 - (s > 0 ? 0.12 : 0), 0], 0.005, 0xeeeeee, 3), ball(0.05, s * 0.07, -0.56 - (s > 0 ? 0.12 : 0), 0, s > 0 ? 0xd8d6d0 : 0xcfccc6, 0.85, 0.8, 1, 7), box(0.09, 0.07, 0.24, s * 0.07, -0.63 - (s > 0 ? 0.12 : 0), 0.05, 0xb5302a, 1.1), box(0.095, 0.02, 0.25, s * 0.07, -0.66 - (s > 0 ? 0.12 : 0), 0.02, 0xf0f0ee, 1.1)]));
    return M;
}
function flyer(title, lines, draw, back) {
    const t = lettering([[title, 0.13, 34, '#b01818'], ...lines], { w: 192, h: 256, back }), g = t.image.getContext('2d');
    draw(g); g.strokeStyle = 'rgba(0,0,0,0.25)'; for (let i = 0; i < 7; i++) { g.beginPath(); g.moveTo(14 + i * 27, 226); g.lineTo(14 + i * 27, 256); g.stroke(); }
    return t;
}
const catFace = (g) => { g.fillStyle = '#8a8580'; g.beginPath(); g.arc(96, 108, 36, 0, 7); g.fill(); for (const s of [-1, 1]) { g.beginPath(); g.moveTo(96 + s * 34, 96); g.lineTo(96 + s * 30, 56); g.lineTo(96 + s * 8, 78); g.fill(); } g.fillStyle = '#d8c83a'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(96 + s * 14, 102, 7, 8, 0, 0, 7); g.fill(); } g.fillStyle = '#111'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(96 + s * 14, 102, 2, 7, 0, 0, 7); g.fill(); } g.fillStyle = '#d98a8a'; g.fillRect(92, 117, 8, 5); };
const guitarPic = (g) => { g.fillStyle = '#9a4a1c'; g.beginPath(); g.arc(80, 128, 26, 0, 7); g.arc(100, 104, 19, 0, 7); g.fill(); g.strokeStyle = '#3a2412'; g.lineWidth = 8; g.beginPath(); g.moveTo(98, 106); g.lineTo(138, 58); g.stroke(); g.fillStyle = '#1a0e06'; g.beginPath(); g.arc(90, 116, 9, 0, 7); g.fill(); };
const couch = (g) => { g.fillStyle = '#4a6a8a'; g.fillRect(40, 92, 112, 34); g.fillRect(34, 104, 16, 34); g.fillRect(142, 104, 16, 34); g.fillStyle = '#5a7c9e'; g.fillRect(52, 112, 42, 20); g.fillRect(98, 112, 42, 20); };
function chalk() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 256;
    const g = c.getContext('2d'); g.lineCap = 'round'; g.lineWidth = 5; g.font = 'bold 30px Comic Sans MS, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const cols = ['#f6b8d0', '#b8e0f6', '#f6eeb0', '#c8f0c0'];
    [[64, 232, '1'], [64, 200, '2'], [44, 168, '3'], [84, 168, '4'], [64, 136, '5'], [44, 104, '6'], [84, 104, '7'], [64, 72, '8']].forEach(([x, y, t], i) => { g.strokeStyle = g.fillStyle = cols[i % 4]; g.strokeRect(x - 18, y - 15, 36, 30); g.fillText(t, x, y + 1); });
    g.strokeStyle = '#f6eeb0'; g.beginPath(); g.arc(64, 30, 15, 0, 7); g.stroke(); for (let i = 0; i < 8; i++) { const a = i * 0.785; g.beginPath(); g.moveTo(64 + Math.cos(a) * 19, 30 + Math.sin(a) * 19); g.lineTo(64 + Math.cos(a) * 27, 30 + Math.sin(a) * 27); g.stroke(); }
    // (rubbed, and the concrete showing through)
    g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.7})`; g.fillRect(Math.random() * 128, Math.random() * 256, 2, 2); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

const GULP = [['sine', 0, 180, 420, 0.09, 0.14], ['sine', 0.11, 240, 520, 0.07, 0.1], ['n', 0, 700, 500, 0.3, 0.1, 1]], CLANK = [['triangle', 0, 2100, 2050, 0.14, 0.08], ['n', 0, 3400, 2600, 0.03, 0.2, 3]], BELL = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23].flatMap((i) => [['triangle', i * 0.075, 1480, 1480, 0.1, 0.07], ['sine', i * 0.075, 2960, 2950, 0.08, 0.035]]);
const SIREN = [['sawtooth', 0, 180, 520, 7, 0.1], ['sawtooth', 0, 270, 780, 7, 0.05], ['sawtooth', 6.6, 520, 528, 9, 0.11], ['sawtooth', 6.6, 780, 792, 9, 0.05], ['sawtooth', 15, 524, 150, 10, 0.1], ['sawtooth', 15, 786, 225, 10, 0.04]];
const LINES = {
    sky: ['Oh, look at that!', 'Look! Up there!', 'Are you seeing this?', 'That is so pretty.'], low: ['Whoa, he is LOW.', 'Is he allowed to do that?'], siren: ['God, that\'s loud.', 'Somebody\'s having a bad day.', 'Hope everybody\'s okay.'],
    cold: ['I cannot feel my face.', 'Why do I live here?', 'It is too cold for this.', 'I can see my breath.', 'Should have worn the other coat.'], hot: ['It is a swamp out here.', 'I\'m melting.', 'It\'s not the heat, it\'s the humidity.', 'I need some shade.'],
    thunder: ['Whoa! That was close!', 'Okay, time to go inside.', 'Jeez! Did you hear that?', 'One Mississippi, two... nope, close.'], rain: ['Oh, great. Rain.', 'Of course. No umbrella.', 'It was sunny five minutes ago!', 'The app said ten percent!'], bang: ['What was THAT?', 'Was that a gun?', 'It\'s just a car. It\'s just a car.'], stink: ['Oh my GOD. What IS that?', 'Did you get SKUNKED?', 'Please stay over there.', 'Tomato juice. Like, a bathtub of it.'], test: ['It\'s just the test. Noon on Saturday.', 'Every Saturday. Scares me every time.']
};
const pick = (l) => l[Math.floor(Math.random() * l.length)];

export class StreetBits {
    constructor(scene, sounds, env) {
        this.env = env; this.sounds = sounds; this.M = still();
        this.things = new Clutter(scene, 'street_things', { verts: 130000 });
        this.ads = [flyer('LOST CAT', [['"Pickles"', 0.63, 22], ['very friendly', 0.73, 19], ['REWARD', 0.83, 26, '#b01818']], catFace, '#f6f4ea'), flyer('GUITAR', [['LESSONS', 0.24, 28, '#b01818'], ['all ages · $20', 0.72, 20], ['ask for Dave', 0.82, 19]], guitarPic, '#e8f0c8'), flyer('FREE', [['COUCH', 0.25, 30, '#b01818'], ['smells fine', 0.68, 20], ['you haul', 0.79, 20]], couch, '#cfe4f2')].map((t, i) => boards(scene, t, 0.22, 0.29, 30, `flyers_${i}`));
        this.works = boards(scene, lettering([['ROAD', 0.32, 50], ['WORK', 0.52, 50], ['AHEAD', 0.72, 44]], { w: 256, h: 256, back: '#f08a1c', edge: '#111' }), 0.95, 0.95, 4, 'road_work');
        this.chalk = new Copies(scene, new THREE.PlaneGeometry(1.1, 2.2).rotateX(-PI2), this.chalkMat = new THREE.MeshLambertMaterial({ name: 'Chalk', map: chalk(), transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }), 10, 'chalk', { order: 1 });
        this.flags = new Cloth(scene, 10, 'public_flags', { map: usFlag() });
        this.lamps = new Sprites(scene, { capacity: 40, name: 'barrel_lamps', far: 260 }); this.steam = new Bits(scene, 'street_steam', { capacity: 320, puff: true, far: 220 });
        this.at = { x: 1e9, z: 1e9 }; this.list = []; this.covers = []; this.posters = []; this.sites = []; this.boughs = []; this.poles = []; this.chalks = []; this.vents = []; this.t = 0; this.pT = 0; this.stormK = 0; this.hourWas = null; this.chirpT = 0; this.gulpT = 2; this.machine = null; this.machineT = 10; this.wasRain = 0; this.fade = 1;
        this.count = { covers: 0, posters: 0, sites: 0, boughs: 0, flags: 0, chalk: 0, vents: 0, shoes: 0, remarks: 0 };
    }

    _scan(o) {
        const E = o.eye, V = this.env, out = [], T = STREET.RANGE, G = (x, z) => V.ground(x, z);
        this.at = { x: E.x, z: E.z }; this.covers = []; this.posters = []; this.sites = []; this.poles = []; this.shoes = [];
        const town = V.town(E.x, E.z);
        // ---- manholes down the middle of a lane, and one stretch in forty dug up ----
        if (town) for (const L of V.lanes(E.x, E.z, T)) {
            const k = hash2(L.x + 3, L.z - 7), y = G(L.x, L.z);
            if (!Number.isFinite(y)) continue;
            if (k < 0.4) { this.covers.push({ x: L.x, y, z: L.z, hot: hash(k * 91) < 0.4 }); out.push({ geo: this.M.cover, x: L.x, y: y + 0.012, z: L.z, yaw: k * 9 }); }
            if (k > 1 - STREET.WORKS) this._works(L, out);
        }
        // ---- what's stuck to the power poles and the street lamps, and over the wires ----
        const stick = (P, x, z, k) => {
            const q = V.lane(x, z), y = G(x, z);
            if (!q || !Number.isFinite(y)) return;
            const a = Math.atan2(x - q.x, z - q.z), r = (P.radius || 0.15) + 0.012;
            for (let n = 0; n < (k < 0.1 ? 2 : 1); n++) this.posters.push({ x: x - Math.sin(a) * r, y: y + 1.55 - n * 0.33, z: z - Math.cos(a) * r, yaw: a, roll: (hash(k * 33 + n) - 0.5) * 0.14, n: Math.floor(hash(k * 57 + n) * 3) });
        };
        if (town) for (const L of V.posts) { const P = L && L.knock; if (P) for (const i of P.near(E.x, E.z, 80, [])) { const k = hash2(P.x[i], P.z[i]); if (P.standing(i) && k < 0.2) stick(P, P.x[i], P.z[i], k); } }
        if (town) for (const S of V.lines) {
            if (!S || !S.poles) continue;
            for (const i of S.poles.near(E.x, E.z, 90, [])) {
                const x = S.poles.x[i], z = S.poles.z[i], k = hash2(x, z);
                if (S.poles.state[i]) continue;
                if (k < 0.45) stick(S.poles, x, z, k);
                if (k > 0.975 && S.spansOf && S.spansOf[i].length && S._attach) { const s = S.spansOf[i][0], A = S._attach(s, S.spanA[s], 0, new THREE.Vector3()).clone(), B = S._attach(s, S.spanB[s], 0, new THREE.Vector3()).clone(), c = A.distanceTo(B), u = 0.4, sag = 0.12 + c * 0.022; if (c > 12 && c < 90) out.push({ geo: this.M.shoes, x: A.x + (B.x - A.x) * u, y: A.y + (B.y - A.y) * u - 4 * sag * u * (1 - u), z: A.z + (B.z - A.z) * u, yaw: k * 99 }); }
            }
        }
        // ---- flags ----
        for (const p of V.publics()) if (Math.hypot(p.x - E.x, p.z - E.z) < 260) for (const [f, s] of [[7, 4], [9, 0], [6, -5], [4, 7], [4, -7], [12, 5], [12, -5], [3, 11], [3, -11], [16, 0]]) { const x = p.x + p.nx * f - p.nz * s, z = p.z + p.nz * f + p.nx * s, y = G(x, z); if (Number.isFinite(y) && V.clear(x, z, 0.5) && V.soft(x, z)) { this.poles.push({ x, y, z }); out.push({ geo: this.M.flagpole, x, y, z }); break; } }
        this.vents = V.kitchens(E.x, E.z, T);
        for (const b of this.boughs) out.push(b);
        this.things.fill(out, E);
        Object.assign(this.count, { covers: this.covers.length, posters: this.posters.length, sites: this.sites.length, flags: this.poles.length, vents: this.vents.length, boughs: this.boughs.length });
    }
    /** Barrels in a taper along the edge of the lane, a sign before them, a digger and its heap on the verge. */
    _works(L, out) {
        const fx = -Math.sin(L.yaw), fz = -Math.cos(L.yaw), rx = -fz, rz = fx, P = (a, r) => ({ x: L.x + fx * a + rx * r, z: L.z + fz * a + rz * r }), put = (m, a, r, yaw = 0) => { const q = P(a, r), y = this.env.ground(q.x, q.z); if (Number.isFinite(y)) out.push({ geo: this.M[m], x: q.x, y, z: q.z, yaw }); return { ...q, y }; };
        const verge = [4, 5, 6, 7.5].find((r) => [-3, 0, 3].every((a) => { const q = P(a, r); return this.env.soft(q.x, q.z) && this.env.clear(q.x, q.z, 1.2); }));
        if (!verge || this.sites.length > 1) return;
        const S = { lamps: [], sign: null };
        for (let i = 0; i < 8; i++) { const q = put('barrel', -14 + i * 4, 1.75 + Math.max(0, 2 - i) * 0.35); if (i % 2 === 0) S.lamps.push(q); }
        for (let i = 0; i < 4; i++) put('cone', -4 + i * 2.4, verge - 1.6);
        put('digger', 1, verge + 0.6, L.yaw + 0.5); put('heap', -4.5, verge + 0.8, 1);
        const s = put('signPost', -34, 3.1, L.yaw); S.sign = { ...s, yaw: L.yaw + Math.PI };
        this.sites.push(S);
    }

    update(dt, o) {
        this.t += dt;
        const E = o.eye, V = this.env, t = this.t;
        this.things.step();
        if (Math.hypot(E.x - this.at.x, E.z - this.at.z) > 32 || this.dirty) { if (!this.things.todo) { this.dirty = false; this._scan(o); } }
        // ---- a storm brings boughs down under the trees round about, and they lie there ----
        if (o.storm > 0.6) this.stormK += dt * o.storm; else if (this.stormK > 0 && o.rain < 0.05) this.stormK = Math.max(0, this.stormK - dt / 30);
        if (this.stormK > 18 && this.boughs.length < 9 && Math.random() < dt * 0.25) {
            const T = V.trees(E.x, E.z, 70).filter((q) => q.h > 7 && Math.hypot(q.x - E.x, q.z - E.z) > 12);
            if (T.length) { const q = T[Math.floor(Math.random() * T.length)], a = R(0, 6.28), d = q.r * R(0.5, 1.1), x = q.x + Math.cos(a) * d, z = q.z + Math.sin(a) * d, y = V.ground(x, z); if (Number.isFinite(y) && V.clear(x, z, 1)) { this.boughs.push({ geo: o.month >= 4 && o.month <= 9 ? this.M.boughLeaves : this.M.bough, x, y, z, yaw: R(0, 6.28), s: R(0.7, 1.25) }); this.dirty = true; this.sounds.play('snap', [['n', 0, 1500, 300, 0.09, 1, 0.9], ['n', 0.08, 700, 200, 0.2, 0.7, 0.8], ['n', 0.7, 300, 120, 0.25, 0.9, 0.7], ['n', 0.72, 2600, 1500, 0.4, 0.3, 0.7]], { x, z, range: 110, level: 0.8 }); } }
        }
        if (this.boughs.length && !this.dirty) { const n = this.boughs.length; this.boughs = this.boughs.filter((b) => Math.hypot(b.x - E.x, b.z - E.z) < 420); if (this.boughs.length !== n) this.dirty = true; }
        // ---- drawn each frame ----
        const sets = [...this.ads, this.works, this.chalk, this.flags];
        for (const s of sets) s.begin(E);
        this.lamps.begin(E); this.flags.blow(t, o.windK);
        for (const p of this.posters) this.ads[p.n].put(p.x, p.y, p.z, p.yaw, 0, p.roll);
        this.sites.forEach((S, k) => { if (S.sign) this.works.put(S.sign.x, S.sign.y + 1.75, S.sign.z, S.sign.yaw - Math.PI, 0, Math.PI / 4); S.lamps.forEach((l, i) => { if ((t * 0.8 + i * 0.25 + k) % 1 < 0.3) { this.lamps.add(l.x, l.y + 1.07, l.z, 0.95, 1, 0.55, 0.08, 0.25 + 0.4 * o.darkness); this.lamps.add(l.x, l.y + 1.07, l.z, 0.17, 1, 0.75, 0.3, 1); } }); });
        const aim = Math.atan2(-o.wind.z, o.wind.x);
        for (const p of this.poles) { this.flags.put(p.x + 0.07 * Math.cos(aim), p.y + 7.8, p.z - 0.07 * Math.sin(aim), aim, 0, 0, 2.6, 1.45, 1, WHITE); if (o.windK > 0.12 && !o.inside && Math.hypot(p.x - E.x, p.z - E.z) < 55 && Math.random() < dt * (0.5 + o.windK * 4)) this.sounds.play('halyard', CLANK, { x: p.x, z: p.z, range: 55, level: 0.12 + 0.3 * o.windK, rate: R(0.95, 1.08) }); }
        this._chalk(dt, o);
        for (const s of sets) s.end();
        this.lamps.end();
        if (!o.inside) this._steam(dt, o);
        this.steam.update(dt, o);
        this._clock(dt, o);
        this._people(dt, o);
        this.wasRain = o.rain;
    }

    /** On a front walk or a drive, till it rains. */
    _chalk(dt, o) {
        if (o.wet > 0.15 || o.snow > 0.1) this.fade = Math.max(0, this.fade - dt / 12); else if (o.hour < 9 && o.hour > 6) this.fade = 1;
        this.count.chalk = 0;
        if (!((o.month >= 4 && o.month <= 8) || this.all) || this.fade < 0.03) return;
        this.chalkMat.opacity = 0.8 * this.fade;
        for (const H of this.env.homes()) {
            if (H.d > 60 || hash(H.k.seed * 431) > 0.12 || !H.b.door) continue;
            if (H.chalk === undefined) { const D = H.b.door; H.chalk = null; for (const d of [3, 4.5, 6, 8]) for (const s of [0, 1.5, -1.5, 4, -4]) { if (H.chalk) break; const x = D.x + D.nx * d - D.nz * s, z = D.z + D.nz * d + D.nx * s, y = this.env.ground(x, z); if (Number.isFinite(y) && [[0, 0], [0.5, 0.8], [-0.5, -0.8]].every(([a, b]) => !this.env.soft(x + a, z + b)) && this.env.clear(x, z, 0.8)) H.chalk = { x, y, z, yaw: Math.atan2(-D.nx, -D.nz) + (H.k.seed - 0.5) * 0.5 }; } }
            if (H.chalk) { this.count.chalk++; this.chalk.put(H.chalk.x, H.chalk.y + 0.02, H.chalk.z, H.chalk.yaw); }
        }
    }

    _steam(dt, o) {
        const E = o.eye, cold = ease(48, 24, o.temp) || 0;
        if (o.temp < 46) for (const c of this.covers) {
            const d = Math.hypot(c.x - E.x, c.z - E.z);
            if (!c.hot || d > 110 || !this.env.downtown(c.x, c.z) || (c.w = (c.w || 0) - dt) > 0) continue;
            c.w = R(0.16, 0.34) / (0.4 + cold);
            this.steam.spawn({ x: c.x + R(-0.2, 0.2), y: c.y + 0.1, z: c.z + R(-0.2, 0.2), vx: 0, vy: R(0.7, 1.2), vz: 0, T: R(3, 5), s: 0.4, grow: 0.55, drag: 0.6, sail: 0.4, c: [0.88, 0.9, 0.94], a: 0.2 + 0.12 * cold });
        }
        const open = Math.max(hours(o.hour, 11, 14.5), hours(o.hour, 16.5, 22.5));
        if (open > 0.3) for (const v of this.vents) if (Math.hypot(v.x - E.x, v.z - E.z) < 100 && (v.w = (v.w || R(0, 0.5)) - dt) < 0) { v.w = R(0.3, 0.6); this.steam.spawn({ x: v.x, y: v.y + 0.5, z: v.z, vx: 0, vy: 1.3, vz: 0, T: 4, s: 0.45, grow: 0.5, drag: 0.6, c: [0.8, 0.82, 0.86], a: 0.16 + 0.1 * cold }); }
        // ---- drains, in the rain ----
        if (o.rain > 0.2 && this.covers.length && (this.gulpT -= dt) < 0) { this.gulpT = R(0.3, 1.5); const c = this.covers.reduce((a, b) => (Math.hypot(b.x - E.x, b.z - E.z) < Math.hypot(a.x - E.x, a.z - E.z) ? b : a)); this.sounds.play('drain', GULP, { x: c.x, z: c.z, range: 26, level: 0.5 * o.rain, rate: R(0.7, 1.3) }); }
    }

    /** What happens by the clock: bells, the siren test, the crossings, whoever's out with a machine. */
    _clock(dt, o) {
        const E = o.eye, was = this.hourWas, h = o.hour; this.hourWas = h;
        if (was !== null && h > was) {
            if (bellBetween(o.day, o.month, was, h)) for (const p of this.env.publics()) if (p.school && Math.hypot(p.x - E.x, p.z - E.z) < 320) this.sounds.play('schoolbell', BELL, { x: p.x, z: p.z, range: 320, level: 0.5, late: true });
            if (sirenTest(o.day, was, h) && !o.warned && this.env.town(E.x, E.z)) this.test(o);
        }
        if (o.inside) { this.sounds.loop('neighbour').set(0); return; }
        if ((this.chirpT -= dt) < 0) { this.chirpT = 1.1; let best = null, bd = 30; for (const s of this.env.signals()) { const d = Math.hypot(s.x - E.x, s.z - E.z); if (d < bd) { bd = d; best = s; } } if (best && best.green !== null) this.sounds.play('crossing', best.green ? [['sine', 0, 2400, 1750, 0.11, 0.05]] : [['sine', 0, 1200, 1180, 0.14, 0.04], ['sine', 0.17, 980, 960, 0.2, 0.04]], { x: best.x, z: best.z, range: 30, level: 0.55 }); }
        // (round the back of a house two or three along)
        const k = outWith(o), loop = this.sounds.loop('neighbour', { f: 260, q: 1.6 });
        if (!this.machine && k && (this.machineT -= dt) < 0) { this.machineT = R(40, 130); const l = this.env.homes().filter((H) => H.d > 45); if (l.length) { const H = l[Math.floor(Math.random() * l.length)]; this.machine = { x: H.x, z: H.z, k, t: R(25, 70) }; } }
        const M = this.machine;
        if (M && (M.t -= dt) < 0) this.machine = null;
        const P = M ? this.sounds.place(M.x, M.z, 190) : null, rev = M ? (M.k === 'blower' ? 640 + 260 * Math.sin(this.t * 0.9) * Math.sin(this.t * 2.1) : M.k === 'mower' ? 235 + 30 * Math.sin(this.t * 0.35) : 170 + 25 * Math.sin(this.t * 0.6)) : 260;
        loop.set(M ? P.gain * 0.5 * clamp(M.t / 3) : 0, P ? P.pan : 0, rev);
    }
    test(o) { this.sounds.play('sirentest', SIREN, { x: o.eye.x + 300, z: o.eye.z - 260, range: 2400, level: 0.3, late: true }); this.testing = 26; }

    /** One or two people at a time notice whatever there is to notice. */
    _people(dt, o) {
        if (this.testing > 0) this.testing -= dt;
        if ((this.pT -= dt) > 0 || o.inside) return;
        this.pT = R(0.5, 1.1);
        const E = o.eye, V = this.env, near = o.people.filter((p) => p.mesh && !p.isDead && p.state !== 'fleeing' && p.state !== 'downed' && p.state !== 'ragdoll' && Math.abs(p.mesh.position.x - E.x) < 38 && Math.abs(p.mesh.position.z - E.z) < 38);
        if (!near.length) return;
        const p = near[Math.floor(Math.random() * near.length)], q = p.mesh.position, now = this.t, mind = (kind, emote, lines, odds, gap) => { if ((p._mind || 0) > now || Math.random() > odds) return false; p._mind = now + gap; V.emote(p, emote, R(1.6, 2.8)); this.count.remarks++; if (lines && Math.random() < 0.5 && now > (this.quiet || 0)) { this.quiet = now + 5; V.say(p, pick(LINES[lines]), false); } return true; };
        const sky = V.skyEvent();
        if (V.stink && V.stink() > 0 && Math.hypot(q.x - E.x, q.z - E.z) < 9 && mind('stink', 'coverMouth', 'stink', 0.9, 12)) return;
        if (o.sirens.some((s) => Math.hypot(s.x - q.x, s.z - q.z) < 42) && mind('siren', 'handsHead', 'siren', 0.8, 15)) return;
        if (sky && mind('sky', Math.random() < 0.3 ? 'film' : Math.random() < 0.4 ? 'point' : 'lookUp', sky === 'plane' ? 'low' : 'sky', 0.6, 20)) return;
        if (this.testing > 0 && mind('test', 'lookUp', 'test', 0.4, 30)) return;
        if (o.rain > 0.15 && this.dry > 20) { if (mind('rain', 'handsHead', 'rain', 0.9, 40)) return; }
        this.dry = o.rain > 0.15 ? Math.max(0, (this.dry || 0) - 1) : Math.min(60, (this.dry || 0) + 1);
        const M = manner(o.temp, o.rain, o.windK);
        if (M) mind('weather', pick(M), o.temp < 34 ? 'cold' : o.temp > 84 ? 'hot' : null, 0.35, 45);
    }
    _startle(x, z, r, lines, odds, people) { let said = false; for (const p of people) { if (!p.mesh || p.isDead || p.state === 'downed' || Math.hypot(p.mesh.position.x - x, p.mesh.position.z - z) > r || Math.random() > odds) continue; setTimeout(() => this.env.emote(p, 'duck', 0.9), R(60, 350)); if (!said) { said = true; setTimeout(() => this.env.say(p, pick(LINES[lines]), true), 900); } } }
    thunder(d, eye, people) { if (d < 500) this._startle(eye.x, eye.z, 40, 'thunder', 0.75 * (1 - d / 700), people); }
    bang(x, z, people) { this._startle(x, z, 32, 'bang', 0.6, people); }
}
const WHITE = new THREE.Color(0xffffff);
