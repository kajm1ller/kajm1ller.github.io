/**
 * Kaj Simulator - the drum kit in the living room: the model (kick, snare, two rack toms, a floor tom, hi-hats, crash,
 * ride, stool, stands, pedals, two sticks), the sound (band.js's kit, played live) and the arms that play it.
 *
 * Kit space: metres, y up, the floor at y 0, the drummer on the stool at z +0.5 looking along -z, their right hand on +x.
 *  - `DRUM_PIECES`: what can be hit: the General MIDI number, the key, which hand prefers it.
 *  - `pickHand`: which hand hits next (a piece's own, and hands taking turns on repeats, so rolls alternate).
 *  - `buildDrumKit()`: { group, hit(piece, hand), setSeated(on), pieceAt(origin, dir), strike(id), update(dt) }.
 *  - `DrumRig`: the sound, out of a panner at the kit.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildArm, orient, HAND_POSES, ARM_LOOK, tieDyeTexture } from './vmArms.js';
import { DrumVoice, loadDrumSamples } from './drumSamples.js';

// (played open-handed, the left on the hat and the right on the snare: the arms don't cross in front of your eyes)
export const DRUM_PIECES = Object.freeze([
    { id: 'hat', gm: 42, key: 'KeyA', name: 'Hi-hat', letter: 'A', hand: -1, alt: true },
    { id: 'hatO', gm: 46, key: 'KeyQ', name: 'Open hat', letter: 'Q', hand: -1, alt: true, at: 'hat' },
    { id: 'snare', gm: 38, key: 'KeyS', name: 'Snare', letter: 'S', hand: 1, alt: true },
    { id: 'tom1', gm: 50, key: 'KeyD', name: 'High tom', letter: 'D', hand: -1, alt: true },
    { id: 'tom2', gm: 47, key: 'KeyF', name: 'Mid tom', letter: 'F', hand: 1, alt: true },
    { id: 'floor', gm: 43, key: 'KeyG', name: 'Floor tom', letter: 'G', hand: 1, alt: true },
    { id: 'crash', gm: 49, key: 'KeyH', name: 'Crash', letter: 'H', hand: -1 },
    { id: 'ride', gm: 51, key: 'KeyJ', name: 'Ride', letter: 'J', hand: 1 },
    { id: 'kick', gm: 36, key: 'Space', name: 'Kick', letter: 'Space', foot: true }
]);
export const DRUM_BY_KEY = Object.freeze(Object.fromEntries(DRUM_PIECES.map((P) => [P.key, P])));

/**
 * The hand (1 right, -1 left) for piece P at time `now` (s), given `last` { 1: { id, t }, '-1': { id, t } }: its own,
 * unless that hand was the last to hit this same piece a moment ago (then the other, so a roll goes hand to hand).
 */
export function pickHand(P, last, now) {
    let h = P.hand;
    if (P.alt && last[h].id === P.id && now - last[h].t < 0.35 && last[h].t >= last[-h].t) h = -h;
    return h;
}

// where everything stands (kit space): p the middle, r the radius, h a drum's depth, tilt towards the drummer
const SPOTS = {
    snare: { p: [-0.16, 0.62, 0.1], r: 0.178, h: 0.14, tilt: 0.05 },
    tom1: { p: [-0.17, 0.87, -0.2], r: 0.152, h: 0.2, tilt: 0.35 },
    tom2: { p: [0.18, 0.87, -0.2], r: 0.165, h: 0.22, tilt: 0.35 },
    floor: { p: [0.52, 0.44, 0.06], r: 0.2, h: 0.4, tilt: 0 },
    kick: { p: [0, 0.28, -0.25], r: 0.28, h: 0.4 },
    hat: { p: [-0.5, 0.86, 0.06], r: 0.18, tilt: 0.1, cym: true },
    crash: { p: [-0.5, 1.26, -0.28], r: 0.23, tilt: 0.28, cym: true },
    ride: { p: [0.62, 1.12, -0.2], r: 0.27, tilt: 0.22, cym: true }
};
const STOOL_Z = 0.5, STICK = 0.4, GRIP = 0.09;     // the stick's length, and how far up it the hand holds it
const SHOULDER = (side) => new THREE.Vector3(side * 0.24, 0.88, STOOL_Z - 0.02);
const UPPER = 0.29, FORE = 0.27;
const _up = new THREE.Vector3(0, 1, 0);

/** A rod's geometry from a to b. */
function rod(a, b, r) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), len = A.distanceTo(B);
    const g = new THREE.CylinderGeometry(r, r, len, 8, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_up, B.clone().sub(A).normalize()));
    g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
    return g;
}
/** A tripod's legs and post at (x, z), up to height y. */
function tripod(x, z, y, spread = 0.2) {
    const out = [rod([x, 0.14, z], [x, y, z], 0.0085)];
    for (let i = 0; i < 3; i++) {
        const a = i * 2.094 + 0.5, fx = x + Math.cos(a) * spread, fz = z + Math.sin(a) * spread;
        out.push(rod([x, 0.16, z], [fx, 0.008, fz], 0.0065));
    }
    return out;
}

function kitMats() {
    const M = (o) => new THREE.MeshStandardMaterial(o);
    const head = M({ color: 0xe9e6dc, roughness: 0.75 });
    let face = M({ color: 0x101012, roughness: 0.6 });
    if (typeof document !== 'undefined') {
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        const g = c.getContext('2d');
        g.fillStyle = '#101012'; g.fillRect(0, 0, 256, 256);
        g.strokeStyle = '#c9ccd2'; g.lineWidth = 4; g.beginPath(); g.arc(128, 128, 76, 0, 7); g.stroke();
        g.fillStyle = '#e9e6dc'; g.font = 'bold italic 52px Georgia, serif'; g.textAlign = 'center'; g.fillText('Kaj', 128, 146);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        face = M({ map: t, roughness: 0.6 });
    }
    return {
        shell: M({ color: 0x17294f, roughness: 0.22, metalness: 0.25 }),     // midnight blue lacquer
        head, face,
        chrome: M({ color: 0xc4c8ce, roughness: 0.25, metalness: 0.75 }),
        snare: M({ color: 0xb4b8bd, roughness: 0.28, metalness: 0.7 }),      // a steel snare shell
        bronze: M({ color: 0xb58a3c, roughness: 0.34, metalness: 0.55, side: THREE.DoubleSide }),
        black: M({ color: 0x141416, roughness: 0.7 }),
        wood: M({ color: 0xd8b67c, roughness: 0.5 }),
        sleeve: M({ color: ARM_LOOK.sleeve, roughness: 0.9 }),
        skin: M({ color: ARM_LOOK.skin, roughness: 0.75 }),
        tee: (() => { const t = tieDyeTexture(); return t ? M({ color: 0xffffff, map: t, roughness: 0.9 }) : M({ color: ARM_LOOK.sleeve, roughness: 0.9 }); })()
    };
}

/** A drum, its axis y (batter head up): shell, two heads, hoops and lugs. */
function drum(S, M, shellMat) {
    const g = new THREE.Group(), { r, h } = S;
    const add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); g.add(m); return m; };
    add(new THREE.CylinderGeometry(r, r, h, 40, 1, true), shellMat);
    add(new THREE.CircleGeometry(r, 40).rotateX(-Math.PI / 2).translate(0, h / 2 + 0.002, 0), M.head);
    add(new THREE.CircleGeometry(r, 40).rotateX(Math.PI / 2).translate(0, -h / 2 - 0.002, 0), M.head);
    const metal = [];
    for (const y of [h / 2, -h / 2]) metal.push(new THREE.TorusGeometry(r + 0.002, 0.0055, 6, 40).rotateX(Math.PI / 2).translate(0, y, 0));
    for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2, x = Math.cos(a) * (r + 0.005), z = Math.sin(a) * (r + 0.005);
        metal.push(new THREE.BoxGeometry(0.014, h * 0.62, 0.012).rotateY(-a).translate(x, 0, z));
    }
    add(mergeGeometries(metal), M.chrome);
    return g;
}

/** A cymbal lying flat: bell, bow and thin edge. */
function cymbal(r, mat) {
    const pts = [[0.0001, 0.03], [0.02, 0.029], [0.045, 0.018], [0.06, 0.01], [r * 0.6, 0.004], [r, -0.012]].map(([x, y]) => new THREE.Vector2(x, y));
    return new THREE.Mesh(new THREE.LatheGeometry(pts, 36), mat);
}

export function buildDrumKit() {
    const M = kitMats(), group = new THREE.Group();
    group.name = 'drum_kit';
    const hw = [];                  // the stands and the rest of the fixed hardware: one mesh
    const blk = [];                 // rubber feet, the seat's base: one mesh
    const parts = {};               // id -> { node (what shakes), base (its rest rotation.x), amp, t, kind }
    const shake = (id, node, kind, base = 0) => { parts[id] = { node, base, amp: 0, t: 0, kind, y: node.position.y }; };
    const at = (node, S) => { node.position.set(...S.p); group.add(node); return node; };

    // the drums
    for (const id of ['snare', 'tom1', 'tom2', 'floor']) {
        const S = SPOTS[id], d = at(drum(S, M, id === 'snare' ? M.snare : M.shell), S);
        d.rotation.x = S.tilt;
        shake(id, d, 'drum', S.tilt);
    }
    const snareStand = SPOTS.snare.p;
    hw.push(...tripod(snareStand[0], snareStand[2], snareStand[1] - 0.07));
    for (const a of [0.6, 2.7, 4.8]) hw.push(rod([0.52 + Math.cos(a) * 0.205, 0.44, 0.06 + Math.sin(a) * 0.205], [0.52 + Math.cos(a) * 0.23, 0, 0.06 + Math.sin(a) * 0.23], 0.0065));   // the floor tom's legs

    // the kick on its side, the batter head to the drummer, the front head with the name on; its spurs; the rack toms on it
    const K = SPOTS.kick, kick = at(drum(K, M, M.shell), K);
    kick.rotation.x = Math.PI / 2;
    kick.add(new THREE.Mesh(new THREE.CircleGeometry(K.r, 40).rotateX(Math.PI / 2).translate(0, -K.h / 2 - 0.004, 0).rotateY(Math.PI), M.face));
    shake('kick', kick, 'drum', Math.PI / 2);
    for (const s of [-1, 1]) hw.push(rod([s * 0.2, 0.2, -0.33], [s * 0.36, 0, -0.27], 0.007));
    for (const id of ['tom1', 'tom2']) {
        const p = SPOTS[id].p;
        hw.push(rod([p[0] * 0.5, K.p[1] + K.r, -0.25], [p[0], p[1] - 0.09, p[2]], 0.0095));
    }

    // the kick pedal: its plate and footboard, and the beater that swings at the head
    blk.push(new THREE.BoxGeometry(0.09, 0.012, 0.24).translate(0, 0.006, 0.08));
    hw.push(new THREE.BoxGeometry(0.075, 0.008, 0.2).rotateX(-0.28).translate(0, 0.055, 0.1));
    hw.push(rod([-0.05, 0, 0], [-0.05, 0.15, 0.0], 0.005), rod([0.05, 0, 0], [0.05, 0.15, 0.0], 0.005), rod([-0.05, 0.15, 0], [0.05, 0.15, 0], 0.005));
    const beater = new THREE.Group();
    beater.position.set(0, 0.15, 0);
    beater.add(new THREE.Mesh(rod([0, 0, 0], [0, 0.15, 0], 0.003), M.chrome));
    beater.add(new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 8).translate(0, 0.15, 0), M.black));
    group.add(beater);

    // the cymbals, on their stands
    for (const id of ['crash', 'ride']) {
        const S = SPOTS[id], c = at(cymbal(S.r, M.bronze), S);
        c.rotation.x = S.tilt;
        shake(id, c, 'cym', S.tilt);
        hw.push(...tripod(S.p[0], S.p[2] - 0.02, S.p[1] - 0.005, 0.24));
    }
    // the hi-hats: the bottom one fixed, the top one (which lifts when open) on the rod; the pedal
    const H = SPOTS.hat;
    const hatLo = cymbal(H.r, M.bronze);
    hatLo.scale.y = -1;                     // (the bottom cymbal faces up at the top one)
    hatLo.position.set(H.p[0], H.p[1] - 0.012, H.p[2]);
    group.add(hatLo);
    const hatTop = at(cymbal(H.r, M.bronze), H);
    shake('hat', hatTop, 'hat', 0);
    hw.push(...tripod(H.p[0], H.p[2], H.p[1] + 0.13, 0.2));
    blk.push(new THREE.BoxGeometry(0.08, 0.012, 0.22).rotateX(-0.2).translate(H.p[0], 0.05, H.p[2] + 0.16));

    // the stool
    blk.push(new THREE.CylinderGeometry(0.165, 0.17, 0.08, 24).translate(0, 0.52, STOOL_Z));
    hw.push(...tripod(0, STOOL_Z, 0.48, 0.22));

    const merged = (list, mat) => { const m = new THREE.Mesh(mergeGeometries(list), mat); group.add(m); return m; };
    merged(hw, M.chrome);
    merged(blk, M.black);

    // where a stick lands on each: on the drummer's side of the middle, on top of the head or the cymbal's bow
    const strikes = {}, _q = new THREE.Quaternion();
    for (const id of ['snare', 'tom1', 'tom2', 'floor', 'hat', 'crash', 'ride']) {
        const S = SPOTS[id], top = S.cym ? 0.012 : S.h / 2 + 0.004;
        const v = new THREE.Vector3(0, top, S.r * (S.cym ? 0.72 : 0.22));
        v.applyQuaternion(_q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), S.tilt || 0));
        strikes[id] = new THREE.Vector3(...S.p).add(v);
    }

    // the player's arms: the hand round the stick, the tie-dye sleeve on the upper arm, the forearm bare (Kaj's T-shirt)
    const sleeve = (m = M.tee, r0 = 0.03, r1 = 0.04) => { const s = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, 1, 12).rotateX(Math.PI / 2), m); s.frustumCulled = false; return s; };
    const stickGeo = new THREE.CylinderGeometry(0.0055, 0.0075, STICK, 8).translate(0, STICK / 2 - GRIP, 0);
    const hands = {};
    for (const side of [1, -1]) {
        const arm = buildArm({ side, forearm: false });
        arm.setPose(HAND_POSES.grip);
        const stick = new THREE.Mesh(stickGeo, M.wood);
        const upper = sleeve(), fore = sleeve(M.skin, 0.024, 0.032);
        const rig = new THREE.Group();
        rig.add(arm.root, upper, fore);
        rig.visible = false;
        group.add(rig, stick);
        const rest = strikes[side > 0 ? 'snare' : 'hat'].clone().add(new THREE.Vector3(0, 0.1, 0.02));
        hands[side] = { side, arm, stick, upper, fore, rig, rest, aim: rest, t: -1e3, tip: rest.clone(), S: SHOULDER(side), hand: new THREE.Vector3(), elbow: new THREE.Vector3() };
    }
    const placeSleeve = (m, a, b) => { m.position.copy(a).add(b).multiplyScalar(0.5); m.scale.set(1, 1, a.distanceTo(b)); m.quaternion.setFromUnitVectors(_zAxis, _v.copy(b).sub(a).normalize()); };
    const _zAxis = new THREE.Vector3(0, 0, 1), _v = new THREE.Vector3(), _a = new THREE.Vector3(), _n = new THREE.Vector3(), _w = new THREE.Vector3();

    let seated = false, now = 0, beat = 0;
    /** One arm this frame: the tip towards where it's aimed, the hand behind it along the stick, the elbow bent out and down. */
    function poseHand(h, dt) {
        const since = now - h.t, aim = since > 0.9 ? h.rest : h.aim;
        const lift = since < 0.05 ? 0 : since < 0.2 ? 0.12 * Math.sin(((since - 0.05) / 0.15) * Math.PI / 2) : since > 0.9 ? 0 : 0.12;
        _a.copy(aim); _a.y += lift;
        h.tip.lerp(_a, 1 - Math.exp(-dt * (since < 0.05 ? 130 : 26)));
        // the hand: back from the tip towards just below the shoulder, as far as the arm reaches
        _n.copy(h.S); _n.y -= 0.24;
        _n.sub(h.tip).normalize();
        h.hand.copy(h.tip).addScaledVector(_n, STICK - GRIP);
        _a.copy(h.hand).sub(h.S);
        const reach = _a.length(), max = UPPER + FORE - 0.01;
        if (reach > max) h.hand.copy(h.S).addScaledVector(_a, max / reach);
        const d = Math.min(max, reach), x = (UPPER * UPPER - FORE * FORE + d * d) / (2 * d), y = Math.sqrt(Math.max(0, UPPER * UPPER - x * x));
        _a.copy(h.hand).sub(h.S).normalize();
        _w.set(h.side * 0.6, -0.8, -0.05);
        _w.addScaledVector(_a, -_w.dot(_a)).normalize();
        h.elbow.copy(h.S).addScaledVector(_a, x).addScaledVector(_w, y);
        // the stick lies across the palm towards the thumb: the fingers wrap round it pointing out from it, palm down
        _n.copy(h.tip).sub(h.hand).normalize().applyAxisAngle(_up, -h.side * 0.5);
        orient(h.arm.root, [_n.x, _n.y * 0.3, _n.z], [0, -1, 0]);
        _w.set(0, -0.03, -0.065).applyQuaternion(h.arm.root.quaternion);
        h.arm.root.position.copy(h.hand).sub(_w);
        _w.set(0, 0.004, 0.062).applyQuaternion(h.arm.root.quaternion).add(h.arm.root.position);
        placeSleeve(h.upper, h.S, h.elbow);
        placeSleeve(h.fore, h.elbow, _w);
        // the stick from the palm through to the tip
        h.stick.position.copy(h.hand);
        h.stick.quaternion.setFromUnitVectors(_up, _n.copy(h.tip).sub(h.hand).normalize());
    }
    /** The sticks lying across the snare while nobody's playing. */
    function restSticks() {
        const p = SPOTS.snare.p, y = p[1] + SPOTS.snare.h / 2 + 0.012;
        hands[1].stick.position.set(p[0] - 0.02, y, p[2] + 0.015);
        hands[-1].stick.position.set(p[0] + 0.02, y, p[2] - 0.03);
        for (const s of [1, -1]) hands[s].stick.quaternion.setFromAxisAngle(_v.set(0, 0, 1), s > 0 ? -1.45 : -1.65);
    }
    restSticks();

    return {
        group, strikes, hands,
        spots: SPOTS,
        /** Sets piece P going; `side` is the hand that hits it (none for the kick). */
        hit(P, side) {
            const id = P.at || P.id, part = parts[id];
            if (part) { part.amp = 1; part.t = 0; }
            if (id === 'hat') part.open = P.id === 'hatO';
            if (P.foot) beat = 1;
            else if (side) { const h = hands[side]; h.aim = strikes[id]; h.t = now; }
        },
        setSeated(on) {
            seated = !!on;
            for (const s of [1, -1]) { hands[s].rig.visible = seated; hands[s].t = -1e3; hands[s].tip.copy(hands[s].rest); }
            if (!seated) restSticks();
        },
        /** What a ray (kit-space origin and unit direction) is on, or null: the piece whose middle it passes closest to. */
        pieceAt(o, d) {
            let best = null, bestK = 1.6;
            for (const P of DRUM_PIECES) {
                if (P.at) continue;
                const S = SPOTS[P.id], v = new THREE.Vector3(...S.p).sub(o), t = v.dot(d);
                if (t <= 0) continue;
                const k = v.addScaledVector(d, -t).length() / S.r;
                if (k < bestK) { bestK = k; best = P; }
            }
            return best;
        },
        update(dt) {
            now += dt;
            for (const id in parts) {
                const p = parts[id];
                if (p.amp < 0.002 && !(p.kind === 'hat')) continue;
                p.t += dt;
                p.amp *= Math.exp(-dt * (p.kind === 'cym' ? 2.2 : p.kind === 'hat' ? 8 : 16));
                const w = Math.sin(p.t * (p.kind === 'drum' ? 70 : 19)) * p.amp;
                if (p.kind === 'drum') { p.node.rotation.x = p.base + w * 0.012; p.node.position.y = p.y - p.amp * 0.003; }
                else {
                    p.node.rotation.x = p.base + w * (p.kind === 'hat' ? 0.05 : 0.16);
                    p.node.rotation.z = Math.cos(p.t * 15) * p.amp * (p.kind === 'hat' ? 0.03 : 0.1);
                    if (p.kind === 'hat') p.node.position.y = p.y + (p.open ? 0.028 : 0.0);
                }
            }
            beat = Math.max(0, beat - dt * 7);
            beater.rotation.x = 0.35 - 0.92 * Math.min(1, beat * 1.3);
            if (seated) { poseHand(hands[1], dt); poseHand(hands[-1], dt); }
        }
    };
}

/** The kit's sound: band.js's drums, played live, out of a panner at the kit. */
export class DrumRig {
    constructor(o) { this.o = o; this.pos = { x: 0, y: 0, z: 0 }; this.ctx = null; }
    place(x, y, z) { this.pos = { x, y, z }; this._place(); }
    _place() {
        const p = this.panner, a = this.pos;
        if (!p) return;
        if (p.positionX) { p.positionX.value = a.x; p.positionY.value = a.y; p.positionZ.value = a.z; } else p.setPosition(a.x, a.y, a.z);
    }
    _ensure() {
        const ctx = this.o.audio ? this.o.audio() : null;
        if (!ctx) return null;
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        if (this.ctx === ctx) return ctx;
        this.ctx = ctx;
        loadDrumSamples();
        this.bus = ctx.createGain();
        this.bus.gain.value = 0.85;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -10; comp.ratio.value = 4;
        this.panner = ctx.createPanner();
        this.panner.panningModel = 'equalpower';
        this.panner.distanceModel = 'inverse';
        this.panner.refDistance = 2.5;
        this.panner.rolloffFactor = 1.1;
        this.bus.connect(comp).connect(this.panner).connect(ctx.destination);
        this.voice = new DrumVoice(this.bus);
        this._place();
        return ctx;
    }
    /** Hits piece P. */
    hit(P, vel = 0.9) {
        const ctx = this._ensure();
        if (ctx) this.voice.hit(P.gm, vel, ctx.currentTime);
    }
    /** Hits a drum by its number at audio time t (default now). */
    hitNote(note, vel = 0.85, t = null) {
        const ctx = this._ensure();
        if (ctx) this.voice.hit(note, vel, t === null ? ctx.currentTime : t);
    }
}
