/**
 * js/game/landmarks.js
 *
 * Things you see (and hear) from a long way off: Ohio's wind farms, every turbine where it really stands and turned into the
 * wind; the radio masts, with their red lights; the lights and the roar of a home game at the stadium; church bells on the
 * hour. And two signs that know something: a radar sign showing your speed, a bank's time and temperature.
 *   Where they are: data/skyline.json (tools/ohio/buildTurbines.mjs), the town's buildings.
 *
 *   const marks = new Landmarks(scene, sounds, { ground(x, z), ready(x, z), lane(x, z) -> { x, z, yaw } | null, solid(id, x, z, r, h), lamps: lampField, power(x, z), bells: [{ x, z, h }], stadium: { x, z } });
 *   marks.load(await json);   marks.update(dt, { eye, hour, day, month, darkness, light, temp, wind (0..1), windAt, fogFar, cars, mine, clock: '5:04', inside })
 */
import * as THREE from 'three';
import { Sprites, Copies, clamp, R, ease, hash, hours } from './lifeKit.js';
import { mergeGeometries } from './carModels.js';

export const MARKS = { TURBINES: 9000, MASTS: 4200, LIMIT: 35, RADAR: 75 };
/** How fast a turbine goes round (rad/s) in this wind (0..1): still in a calm, feathered in a storm. */
export const rotorSpeed = (wind) => (wind < 0.04 ? 0.05 : wind > 0.92 ? 0.03 : 0.35 + 1.25 * ease(0.04, 0.45, wind));
/** Bell strokes at hour `h` (0..23): by day, the hour; none at night. */
export const strokes = (h) => (h < 8 || h > 21 ? 0 : h % 12 || 12);
/** Is there a home game tonight? One evening a week in autumn. */
export const gameNight = (day, month, hour) => (month >= 8 && month <= 10 && day % 7 === 5 ? hours(hour, 18.5, 22.3, 0.3) : 0);

// (by ear, the partials of a tower bell: hum, prime, minor third, fifth, nominal)
const BELL = [['sine', 0, 110, 109.8, 7, 0.16], ['sine', 0, 220, 219.5, 5.5, 0.2], ['sine', 0, 262, 261.5, 4, 0.15], ['sine', 0, 330, 329, 3, 0.09], ['sine', 0, 440, 439, 2.6, 0.12], ['sine', 0, 660, 658, 1.5, 0.05], ['n', 0, 1700, 900, 0.06, 0.18, 2]];
const WHISTLE = [['square', 0, 2850, 2850, 0.35, 0.03], ['square', 0, 2930, 2930, 0.35, 0.03]], HORN = [['sawtooth', 0, 233, 231, 1.5, 0.12], ['sawtooth', 0, 294, 292, 1.5, 0.1], ['sawtooth', 0, 349, 347, 1.5, 0.08]];
const DRUM = [['n', 0, 130, 80, 0.16, 0.9, 1], ['sine', 0, 92, 55, 0.18, 0.4]], SNARE = [['n', 0, 2200, 1500, 0.07, 0.35, 0.8]];

function ledSign(scene, { w, h, pole, top = null, tw = 192, th = 96 }) {
    const c = document.createElement('canvas'); c.width = tw; c.height = th;
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const g = new THREE.Group(), dark = new THREE.MeshLambertMaterial({ color: 0x1c1e20 }), steel = new THREE.MeshLambertMaterial({ color: 0x8d9296 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, h + 0.12, 0.16), dark), face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, toneMapped: false })), post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, pole, 8), steel);
    post.position.y = pole / 2; box.position.y = pole + h / 2; face.position.set(0, pole + h / 2, -0.085); face.rotation.y = Math.PI;
    g.add(post, box, face);
    if (top) { const cap = new THREE.Mesh(new THREE.PlaneGeometry(top.w, top.h), new THREE.MeshLambertMaterial({ map: top.map, side: THREE.DoubleSide })); cap.position.set(0, pole + h + top.h / 2 + 0.1, -0.09); cap.rotation.y = Math.PI; g.add(cap); const back = new THREE.Mesh(new THREE.BoxGeometry(top.w, top.h, 0.04), steel); back.position.set(0, cap.position.y, -0.06); g.add(back); }
    g.name = 'led_sign'; scene.add(g);
    return { g, ctx: c.getContext('2d'), tex: t, tw, th, was: '', face };
}
function plate(lines, w = 128, h = 128) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#f4f4ee'; g.fillRect(0, 0, w, h); g.strokeStyle = '#111'; g.lineWidth = 5; g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = '#111'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const [text, y, size] of lines) { g.font = `bold ${size}px Arial, sans-serif`; g.fillText(text, w / 2, y); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
}
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', F: 'aefg' };
/** Digits as rows of lamps. */
function led(S, text, color) {
    if (S.was === text + color) return;
    S.was = text + color;
    const g = S.ctx, n = [...text].reduce((m, c) => m + (c === ':' ? 0.45 : c === ' ' ? 0.5 : 1), 0), H = S.th * 0.72, W = Math.min(H * 0.56, S.tw * 0.9 / n * 0.78), gap = W * 0.28, y0 = (S.th - H) / 2;
    let x = (S.tw - n * (W + gap) + gap) / 2;
    g.fillStyle = '#070707'; g.fillRect(0, 0, S.tw, S.th);
    const dots = (ax, ay, bx, by) => { const L = Math.hypot(bx - ax, by - ay), k = Math.max(3, Math.round(L / 6.5)); for (let i = 0; i <= k; i++) { g.beginPath(); g.arc(ax + (bx - ax) * i / k, ay + (by - ay) * i / k, 2.7, 0, 7); g.fill(); } };
    g.fillStyle = color;
    for (const c of text) {
        if (c === ':') { for (const q of [0.32, 0.68]) { g.beginPath(); g.arc(x + W * 0.2, y0 + H * q, 4, 0, 7); g.fill(); } x += (W + gap) * 0.45; continue; }
        if (c === ' ') { x += (W + gap) * 0.5; continue; }
        const m = H / 2, s = { a: [0, 0, W, 0], b: [W, 0, W, m], c: [W, m, W, H], d: [0, H, W, H], e: [0, m, 0, H], f: [0, 0, 0, m], g: [0, m, W, m] };
        if (c === '-') dots(x, y0 + m, x + W, y0 + m);
        else for (const k of SEG[c] || '') { const [ax, ay, bx, by] = s[k]; dots(x + ax, y0 + ay, x + bx, y0 + by); }
        x += W + gap;
    }
    S.tex.needsUpdate = true;
}

function mastGeometry() {
    // three legs and their bracing, a metre tall and a metre across: stretched to each mast's size
    const parts = [], cols = [], N = 14, leg = (i) => [Math.cos(i * 2.0944) * 0.5, Math.sin(i * 2.0944) * 0.5];
    const rod = (a, b, r, c) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B), g = new THREE.BoxGeometry(r, L, r); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.sub(A).normalize())); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); parts.push(g); cols.push(c); };
    for (let k = 0; k < N; k++) {
        const y0 = k / N, y1 = (k + 1) / N, c = Math.floor(k / 2) % 2 ? 0xe8e6e0 : 0xc8502a;
        for (let i = 0; i < 3; i++) { const [x, z] = leg(i), [u, v] = leg((i + 1) % 3); rod([x, y0, z], [x, y1, z], 0.11, c); rod(k % 2 ? [x, y0, z] : [u, y0, v], k % 2 ? [u, y1, v] : [x, y1, z], 0.05, c); }
    }
    return mergeGeometries(parts, cols);
}
function bladeGeometry() {
    // one blade up +y from the hub, a unit long: broad near the root, twisting to the tip
    const g = new THREE.BoxGeometry(1, 1, 1, 1, 12, 1).translate(0, 0.5, 0), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
        const y = P.getY(i), w = y < 0.06 ? 0.024 : 0.024 + 0.05 * ease(0.06, 0.2, y) * (1 - ease(0.18, 1, y) * 0.86), th = 0.02 * (1 - y * 0.85), tw = (1 - y) * 0.35, x = P.getX(i) * w, z = P.getZ(i) * th;
        P.setXYZ(i, x * Math.cos(tw) - z * Math.sin(tw), 0.015 + y * 0.985, x * Math.sin(tw) + z * Math.cos(tw));
    }
    g.computeVertexNormals();
    const blades = [0, 1, 2].map((k) => g.clone().rotateZ(k * 2.0944));
    return mergeGeometries([...blades, new THREE.SphereGeometry(0.036, 12, 8).scale(1, 1, 1.4)], [0xf1f2f0, 0xf1f2f0, 0xf1f2f0, 0xe4e6e4]);
}

export class Landmarks {
    constructor(scene, sounds, env) {
        this.scene = scene; this.sounds = sounds; this.env = env;
        const paint = new THREE.MeshLambertMaterial({ name: 'Turbine', vertexColors: true });
        this.towers = new Copies(scene, mergeGeometries([new THREE.CylinderGeometry(0.014, 0.026, 1, 20).translate(0, 0.5, 0)], [0xeef0ee]), paint, 90, 'turbine_towers');
        this.boxes = new Copies(scene, mergeGeometries([new THREE.BoxGeometry(0.045, 0.045, 0.13).translate(0, 0.008, 0.02), new THREE.CylinderGeometry(0.018, 0.022, 0.05, 12).rotateX(Math.PI / 2).translate(0, 0.008, -0.055)], [0xe9ebe9, 0xdfe2df]), paint, 90, 'turbine_nacelles');
        this.rotors = new Copies(scene, bladeGeometry(), paint, 90, 'turbine_rotors');
        this.masts = new Copies(scene, mastGeometry(), new THREE.MeshLambertMaterial({ name: 'Mast', vertexColors: true }), 130, 'radio_masts');
        this.lights = new Sprites(scene, { capacity: 420, name: 'skyline_lights', far: 9500, max: 260 });
        this.near = { t: [], m: [] }; this.at = { x: 1e9, z: 1e9 }; this.yaw = null; this.turn = 0; this.t = 0;
        this.data = null; this.rung = null; this.toll = []; this.game = { k: 0, cheer: 0, next: 5, beat: 0, drums: 0 };
        this.signs = []; this.count = { turbines: 0, masts: 0, tolls: 0, cheers: 0 };
    }
    load(d) { this.data = d; this.at.x = 1e9; }

    /** The radar signs: where a street comes into town, by the schools. */
    placeSigns(radar, bank) {
        const cap = plate([['YOUR', 34, 30], ['SPEED', 68, 30], [`LIMIT ${MARKS.LIMIT}`, 104, 20]]);
        for (const [x, z] of radar) { const q = this.env.lane(x, z); if (!q) continue; const S = ledSign(this.scene, { w: 0.78, h: 0.5, pole: 1.9, top: { w: 0.78, h: 0.78, map: cap } }); this._stand(S, q, 2.5, 0); S.radar = q; this.signs.push(S); }
        for (const [x, z] of bank) { const q = this.env.lane(x, z); if (!q) continue; const S = ledSign(this.scene, { w: 2.1, h: 0.8, pole: 3.1, tw: 256 }); this._stand(S, q, 5.2, 0.35); S.bank = true; this.signs.push(S); }
    }
    _stand(S, q, off, turn) {
        const rx = Math.cos(q.yaw), rz = -Math.sin(q.yaw), x = q.x + rx * off, z = q.z + rz * off;
        S.x = x; S.z = z;
        S.g.position.set(x, this.env.ground(x, z) || 0, z);
        // (its face, at -z, back the way the cars are coming from)
        S.g.rotation.y = q.yaw + Math.PI + turn;
        S.g.traverse((m) => m.updateMatrix()); S.g.updateMatrixWorld(true);
        if (this.env.solid) this.env.solid(`led_sign_${Math.round(x)}_${Math.round(z)}`, x, z, 0.12, 3);
    }

    _gather(E) {
        this.at = { x: E.x, z: E.z };
        const D = this.data, pick = (a, n, far, most) => {
            const out = [];
            for (let i = 0; i < a.length; i += n) { const d = Math.hypot(a[i] - E.x, a[i + 1] - E.z); if (d < far) out.push([d, i]); }
            return out.sort((p, q) => p[0] - q[0]).slice(0, most);
        };
        this.near.t = pick(D.turbines, 4, MARKS.TURBINES, 90).map(([d, i]) => ({ x: D.turbines[i], z: D.turbines[i + 1], hub: D.turbines[i + 2], r: D.turbines[i + 3] / 2, p: hash(i), d }));
        const seen = [];
        this.near.m = pick(D.masts, 3, MARKS.MASTS, 260).map(([d, i]) => ({ x: D.masts[i], z: D.masts[i + 1], h: D.masts[i + 2] || 38 + Math.round(hash(i * 1.7) * 50), p: hash(i), d }))
            // (a cluster of aerials on one roof or round one mast: the one mast)
            .filter((m) => { if (seen.some((s) => Math.hypot(s.x - m.x, s.z - m.z) < 30)) return false; seen.push(m); return true; }).slice(0, 130);
        this.count.turbines = this.near.t.length; this.count.masts = this.near.m.length;
        this.fresh = true;
    }

    update(dt, o) {
        this.t += dt;
        const E = o.eye;
        this.lights.begin(E);
        if (this.data) {
            if (Math.hypot(E.x - this.at.x, E.z - this.at.z) > 120) this._gather(E);
            this._turbines(dt, o, E);
            this._masts(o, E);
        }
        this._game(dt, o, E);
        this.lights.end();
        this._bells(dt, o);
        this._signs(o);
    }

    _base(m) { if (m.y === undefined) { const y = this.env.ready(m.x, m.z) ? this.env.ground(m.x, m.z) : NaN; if (Number.isFinite(y)) m.y = y; else return null; } return m.y; }
    _turbines(dt, o, E) {
        const W = o.windAt, sp = Math.hypot(W.x, W.z), to = sp > 0.5 ? Math.atan2(W.x, W.z) : this.yaw ?? 0.7;
        // (facing into the wind, and slow to follow it round)
        if (this.yaw === null) this.yaw = to;
        this.yaw += (((to - this.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 0.06);
        const S = this.spin = (this.spin ?? 0.8) + (rotorSpeed(o.wind) - (this.spin ?? 0.8)) * Math.min(1, dt * 0.2);
        this.turn = (this.turn + S * dt) % (Math.PI * 2);
        this.towers.begin(E); this.boxes.begin(E); this.rotors.begin(E);
        const blink = this.t % 2.4 < 0.55 ? ease(0.35, 0.7, o.darkness) : 0;
        let loud = 0, pan = 0;
        for (const T of this.near.t) {
            const y = this._base(T) ?? 0, yaw = this.yaw + (T.p - 0.5) * 0.12, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
            this.towers.put(T.x, y - 1, T.z, 0, 0, 0, T.hub);
            this.boxes.put(T.x, y + T.hub, T.z, yaw, 0, 0, T.hub);
            this.rotors.put(T.x + fx * T.hub * 0.085, y + T.hub * 1.008, T.z + fz * T.hub * 0.085, yaw, 0, this.turn * (T.r < 10 ? 3 : 1) * (0.94 + T.p * 0.12) + T.p * 6, T.r);
            if (blink && T.hub > 50) this.lights.add(T.x, y + T.hub * 1.06, T.z, 11, 1, 0.07, 0.04, blink);
            const P = this.sounds.place(T.x, T.z, 420);
            if (P.gain > loud) { loud = P.gain; pan = P.pan; }
        }
        for (const c of [this.towers, this.boxes, this.rotors]) c.end();
        // a swish for each blade going by
        const beat = Math.sin(this.turn * 3);
        if (loud > 0.01 || this.swish) { this.swish = loud > 0.01; this.sounds.loop('turbine', { f: 420, q: 0.6 }).set(loud * 0.16 * clamp(S) * (0.45 + 0.55 * beat * beat), pan, 340 + 160 * beat); }
    }
    _masts(o, E) {
        const need = this.fresh; this.fresh = false;
        const redo = need || (this.mastT = (this.mastT || 0) + 1) % 240 === 0;
        if (redo) { this.masts.begin(E); for (const m of this.near.m) { const y = this._base(m); if (y === null) continue; const w = clamp(m.h * 0.018, 0.5, 1.5); this.masts.put(m.x, y, m.z, m.p * 6, 0, 0, w, m.h, w); } this.masts.end(); }
        const night = ease(0.3, 0.65, o.darkness);
        if (night > 0.02) for (const m of this.near.m) {
            if (m.h < 45 || m.y === undefined) continue;
            const u = (this.t * 0.55 + m.p) % 1, k = Math.max(0.05, Math.sin(Math.PI * u) ** 2);
            this.lights.add(m.x, m.y + m.h + 0.6, m.z, 6.5, 1, 0.06, 0.03, night * k);
            if (m.h > 75) { this.lights.add(m.x, m.y + m.h * 0.5, m.z, 3, 1, 0.05, 0.03, night * 0.7); }
        }
    }

    // ---- a game at the stadium ----
    _game(dt, o, E) {
        const St = this.env.stadium, G = this.game;
        if (!St) return;
        const want = this.gameHeld ?? gameNight(o.day, o.month, o.hour), d = Math.hypot(St.x - E.x, St.z - E.z);
        G.k += (want - G.k) * Math.min(1, dt * 0.5);
        if (G.k < 0.02) { if (this.lit) { this.lit = false; this.env.lamps.setLamps(this, [], E); this.sounds.loop('crowd').set(0); this.sounds.loop('crowdHi').set(0); } return; }
        const y0 = St.y ?? (St.y = this.env.ground(St.x, St.z) || 0), towers = [[-62, -52], [62, -52], [-62, 52], [62, 52]];
        for (const [x, z] of towers) {
            for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) this.lights.add(St.x + x + (c - 2) * 1.1, y0 + 33 + r * 1.1, St.z + z, 2.6, 1, 0.98, 0.9, 0.9 * G.k * (0.3 + 0.7 * o.darkness));
            this.lights.add(St.x + x, y0 + 34, St.z + z, 46, 0.85, 0.92, 1, 0.16 * G.k * o.darkness);
        }
        if (!this.lit && d < 900 && o.darkness > 0.2) { this.lit = true; this.env.lamps.setLamps(this, towers.map(([x, z]) => { const l = Math.hypot(x, z); return { x: St.x + x, y: y0 + 33, z: St.z + z, r: 620, g: 620, b: 600, range: 150, decay: 1.5, dx: -x / l * 0.85, dz: -z / l * 0.85, cone: 0.45, soft: 0.8, flat: 130 }; }), E); }
        if (this.lit && d > 1100) this.lit = false;
        // ---- what you hear of it, near or a mile off ----
        const P = this.sounds.place(St.x, St.z, 2200);
        G.next -= dt;
        if (G.next < 0) {
            const big = Math.random() < 0.3;
            G.next = R(12, 40); G.want = big ? 1 : R(0.35, 0.7); G.hold = big ? R(5, 8) : R(1.5, 3); this.count.cheers++;
            this.sounds.play('whistle', WHISTLE, { x: St.x, z: St.z, range: 900, level: 0.6, late: true });
            if (big) { this.sounds.play('horn', HORN, { x: St.x, z: St.z, range: 2600, level: 1.1, late: true }); G.drums = 14; }
            else if (Math.random() < 0.4) G.drums = 7;
        }
        G.hold -= dt; if (G.hold < 0) G.want = 0.12;
        G.cheer += ((G.want || 0.12) - G.cheer) * Math.min(1, dt * (G.want > G.cheer ? 1.8 : 0.5));
        const v = P.gain * G.k * (o.inside ? 0.25 : 1), wob = 1 + 0.2 * Math.sin(this.t * 1.7) + 0.12 * Math.sin(this.t * 4.3);
        this.sounds.loop('crowd', { f: 620, q: 0.5 }).set(v * (0.1 + 0.9 * G.cheer) * 0.5 * wob, P.pan, 480 + 420 * G.cheer);
        this.sounds.loop('crowdHi', { f: 1500, q: 0.7 }).set(v * G.cheer * 0.22 * wob, P.pan, 1300 + 500 * G.cheer);
        // the drumline
        if (G.drums > 0) {
            G.drums -= dt;
            if ((G.beat -= dt) < 0) { const k = G.step = ((G.step || 0) + 1) % 16; G.beat = 0.125; if ([0, 6, 8, 10].includes(k)) this.sounds.play('bass', DRUM, { x: St.x, z: St.z, range: 1500, level: 0.8 }); if (k % 2 === 0 || k > 12) this.sounds.play('snare', SNARE, { x: St.x, z: St.z, range: 900, level: k % 4 ? 0.3 : 0.6 }); }
        }
    }

    _bells(dt, o) {
        const h = Math.floor(o.hour);
        if (this.rung === null) this.rung = h;
        if (h !== this.rung) {
            this.rung = h;
            const n = strokes(h), E = o.eye;
            if (n) this.env.bells.map((b) => [Math.hypot(b.x - E.x, b.z - E.z), b]).filter(([d]) => d < 1100).sort((a, b) => a[0] - b[0]).slice(0, 2)
                .forEach(([, b], i) => { for (let k = 0; k < n; k++) this.toll.push({ b, t: 0.5 + i * 2.1 + k * 2.3, rate: 0.85 + hash(b.x) * 0.4 }); });
        }
        for (let i = this.toll.length - 1; i >= 0; i--) {
            const T = this.toll[i];
            if ((T.t -= dt) > 0) continue;
            this.toll.splice(i, 1); this.count.tolls++;
            this.sounds.play('bell', BELL, { x: T.b.x, z: T.b.z, range: 1150, level: 0.9, rate: T.rate, late: true });
        }
    }

    _signs(o) {
        for (const S of this.signs) {
            const d = Math.hypot(S.x - o.eye.x, S.z - o.eye.z);
            S.g.visible = d < 420;
            if (d > 200) continue;
            if (this.env.power(S.x, S.z) < 0.5) { led(S, '', '#000'); continue; }
            if (S.bank) { led(S, this.t % 8 < 4 ? o.clock : `${Math.round(o.temp)} F`, '#ffa51e'); continue; }
            // the nearest car coming at it
            const q = S.radar, fx = -Math.sin(q.yaw), fz = -Math.cos(q.yaw);
            let best = MARKS.RADAR, mph = 0;
            for (const v of o.cars) {
                const dx = S.x - v.position.x, dz = S.z - v.position.z, al = dx * fx + dz * fz, across = Math.abs(dx * -fz + dz * fx);
                if (al < 2 || al > best || across > 9 || v.speed < 2 || -Math.sin(v.yaw) * fx - Math.cos(v.yaw) * fz < 0.8) continue;
                best = al; mph = Math.round(v.speed * 2.23694);
                S.seen = v;
            }
            const fast = mph > MARKS.LIMIT + 2;
            led(S, mph ? (fast && this.t % 0.7 > 0.45 ? '' : String(mph)) : '', fast ? '#ff3a1c' : '#ffb01e');
            S.mph = mph;
        }
    }
}
