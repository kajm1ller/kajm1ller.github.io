/**
 * js/game/townScenes.js
 *
 * What goes on in Ohio's other towns that doesn't in Bowling Green (towns.js TOWN_LIFE, SPECIALS): farmers markets, polka,
 * a blacksmith at the anvil, marching bands, line dancing outside the bars... Data for pedestrianScenes.js, in its own
 * formats: TOWN_TROUPES (TROUPES entries), townParts() (PROP_PARTS entries), TOWN_POSES (name -> (rig, t, seed, ped) =>
 * how far the head's bowed). Everyone in a TOGETHER pose keeps the same time, so a band marches and a line steps as one.
 * More a troupe can have than BG's: `float` (its prop swings about up in the air: a kite), `glow` (its last prop is red hot,
 * or with `flash` a welder's arc), a crowd in `rows`, `alt` (every so many of them are someone else), `under` (what each sits on).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const box = (w, h, d, x = 0, y = 0, z = 0, rx = 0, rz = 0, ry = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); if (ry) g.rotateY(ry); return g.translate(x, y, z); };
const cyl = (rt, rb, h, x = 0, y = 0, z = 0, seg = 12, rx = 0, rz = 0) => { const g = new THREE.CylinderGeometry(rt, rb, h, seg); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); return g.translate(x, y, z); };
const ring = (R, r, x = 0, y = 0, z = 0, rx = 0, seg = 20) => { const g = new THREE.TorusGeometry(R, r, 6, seg); if (rx) g.rotateX(rx); return g.translate(x, y, z); };
const ball = (r, x, y, z) => new THREE.SphereGeometry(r, 8, 6).translate(x, y, z);
const hand = (g) => g.rotateZ(Math.PI);     // (+Y on past the fingers: pedestrianScenes.js pastHand)
const chest = (g) => g.rotateX(-0.8);       // (undoes the chest joint's tilt: chestGeo)
const M = (l) => mergeGeometries(l);
const legs4 = (x, z, h, w = 0.05) => [[-x, -z], [x, -z], [-x, z], [x, z]].map(([a, b]) => box(w, h, w, a, h / 2, b));

export const townParts = () => ({
    // a market stall: a counter on trestles, four posts and a pitched awning
    stall: { slots: 0.04, geo: () => M([box(2.2, 0.06, 0.9, 0, 0.86, 0), box(2.2, 0.5, 0.03, 0, 0.6, 0.44), ...legs4(1.05, 0.4, 2.2, 0.06), box(2.5, 0.04, 0.85, 0, 2.32, 0.36, 0.42), box(2.5, 0.04, 0.85, 0, 2.32, -0.36, -0.42)]) },
    stallStripes: { slots: 0.04, geo: () => M([-1, -0.5, 0, 0.5, 1].flatMap((x) => [box(0.24, 0.02, 0.86, x, 2.345, 0.36, 0.42), box(0.24, 0.02, 0.86, x, 2.345, -0.36, -0.42), box(0.24, 0.16, 0.02, x, 2.1, 0.74)])) },
    produce: { slots: 0.12, geo: () => { const l = [box(0.44, 0.14, 0.34, 0, 0.07, 0)]; for (let i = 0; i < 12; i++) l.push(ball(0.055, -0.15 + (i % 4) * 0.1, 0.16 + (i % 3) * 0.015, -0.1 + Math.floor(i / 4) * 0.1)); return M(l); } },
    accordion: { slots: 0.03, geo: () => chest(M([box(0.13, 0.36, 0.17, -0.2, -0.12, 0.14), box(0.13, 0.36, 0.17, 0.2, -0.12, 0.14), ...[-0.1, -0.05, 0, 0.05, 0.1].map((x) => box(0.018, 0.33, 0.15, x, -0.12, 0.14)), box(0.02, 0.3, 0.05, 0.27, -0.12, 0.2)])) },
    anvil: { slots: 0.02, geo: () => M([cyl(0.24, 0.27, 0.52, 0, 0.26, 0), box(0.24, 0.07, 0.2, 0, 0.555, 0), box(0.12, 0.1, 0.13, 0, 0.64, 0), box(0.42, 0.1, 0.17, 0, 0.74, 0), cyl(0.075, 0.01, 0.22, 0.31, 0.75, 0, 8, 0, -Math.PI / 2)]) },
    hotIron: { slots: 0.02, geo: () => box(0.3, 0.03, 0.05) },
    hammer: { slots: 0.04, geo: () => hand(M([box(0.03, 0.34, 0.03, 0, 0.12, 0.03), box(0.06, 0.07, 0.17, 0, 0.3, 0.03)])) },
    tongs: { slots: 0.02, geo: () => hand(M([box(0.02, 0.46, 0.02, 0.02, 0.18, 0.03), box(0.02, 0.46, 0.02, -0.02, 0.18, 0.03)])) },
    axe: { slots: 0.03, geo: () => hand(M([box(0.03, 0.78, 0.035, 0, 0.26, 0.03), box(0.025, 0.12, 0.2, 0, 0.6, 0.1)])) },
    stump: { slots: 0.03, geo: () => cyl(0.26, 0.29, 0.42, 0, 0.21, 0) },
    logPile: { slots: 0.03, geo: () => M([[0, 0.12], [0.26, 0.12], [-0.26, 0.12], [0.13, 0.34], [-0.13, 0.34], [0, 0.56]].map(([x, y]) => cyl(0.12, 0.12, 0.6, x, y, 0, 9, Math.PI / 2))) },
    tractorBody: {
        slots: 0.02,
        geo: () => M([
            box(0.7, 0.62, 1.7, 0, 1.12, 0.75), box(0.62, 0.05, 1.5, 0, 1.46, 0.75), box(0.95, 0.5, 0.9, 0, 0.95, -0.5), box(0.5, 0.08, 0.42, 0, 1.42, -0.72), box(0.5, 0.42, 0.07, 0, 1.62, -0.94),
            box(0.36, 0.1, 1.0, 0.72, 1.62, -0.72), box(0.36, 0.1, 1.0, -0.72, 1.62, -0.72)
        ])
    },
    tractorDark: {
        slots: 0.02,
        geo: () => M([
            ...[-0.82, 0.82].flatMap((x) => [cyl(0.78, 0.78, 0.36, x, 0.78, -0.72, 18, 0, Math.PI / 2), cyl(0.42, 0.42, 0.22, x * 0.78, 0.42, 1.25, 14, 0, Math.PI / 2)]),
            cyl(0.05, 0.05, 0.75, 0.2, 1.8, 0.9, 8), cyl(0.03, 0.03, 0.6, 0, 1.55, -0.18, 6, -0.5), cyl(0.2, 0.2, 0.03, 0, 1.8, -0.32, 14, -0.3), box(0.5, 0.42, 0.04, 0, 1.12, 1.61)
        ])
    },
    tractorWheel: { slots: 0.02, geo: () => M([-1.01, 1.01].flatMap((x) => [cyl(0.42, 0.42, 0.03, x, 0.78, -0.72, 16, 0, Math.PI / 2), cyl(0.2, 0.2, 0.03, x * 0.75, 0.42, 1.25, 12, 0, Math.PI / 2)])) },
    rag: { slots: 0.03, geo: () => box(0.2, 0.03, 0.16, 0, 0, 0.05) },
    kite: { slots: 0.03, geo: () => M([box(0.75, 0.75, 0.015, 0, 0, 0, 0, Math.PI / 4), ...[0, 1, 2, 3, 4].map((i) => box(0.16, 0.05, 0.02, Math.sin(i * 1.3) * 0.08, -0.7 - i * 0.3, 0, 0, i % 2 ? 0.5 : -0.5))]) },
    hulaRing: { slots: 0.04, geo: () => chest(ring(0.46, 0.014, 0, -0.36, -0.16, Math.PI / 2, 28)) },
    // (hangs from the chest joint, which `skip` spins: half a loop, out past the feet)
    skipRope: { slots: 0.04, geo: () => new THREE.TorusGeometry(1, 0.011, 5, 26, Math.PI).scale(0.55, 1.25, 1) },
    pompom: { slots: 0.1, geo: () => { const l = []; for (let i = 0; i < 9; i++) l.push(box(0.035, 0.3, 0.035, 0, -0.04, 0.03, i * 0.7, i * 1.1)); return M(l); } },
    snare: { slots: 0.03, geo: () => chest(M([cyl(0.18, 0.18, 0.17, 0, -0.34, 0.16, 16), cyl(0.186, 0.186, 0.02, 0, -0.26, 0.16, 16), cyl(0.186, 0.186, 0.02, 0, -0.42, 0.16, 16)])) },
    drumstick: { slots: 0.06, geo: () => hand(box(0.016, 0.34, 0.016, 0, 0.14, 0.03)) },
    trumpet: { slots: 0.05, geo: () => chest(M([cyl(0.012, 0.012, 0.5, 0, 0.16, 0.3, 8, Math.PI / 2), cyl(0.065, 0.012, 0.11, 0, 0.16, 0.6, 12, Math.PI / 2), ring(0.05, 0.011, 0, 0.13, 0.3), box(0.02, 0.09, 0.08, 0, 0.2, 0.28)])) },
    mace: { slots: 0.02, geo: () => hand(M([cyl(0.012, 0.012, 1.15, 0, 0.1, 0.03, 8), ball(0.055, 0, 0.7, 0.03)])) },
    barrel: { slots: 0.03, geo: () => M([cyl(0.31, 0.26, 0.46, 0, 0.23, 0, 14), cyl(0.26, 0.31, 0.46, 0, 0.69, 0, 14), cyl(0.315, 0.315, 0.05, 0, 0.46, 0, 14), cyl(0.42, 0.42, 0.045, 0, 0.945, 0, 16)]) },
    quiltFrame: { slots: 0.03, geo: () => M([box(1.7, 0.03, 1.1, 0, 0.72, 0), box(1.8, 0.05, 0.05, 0, 0.74, 0.58), box(1.8, 0.05, 0.05, 0, 0.74, -0.58), ...legs4(0.8, 0.5, 0.72)]) },
    quiltPatch: { slots: 0.03, geo: () => { const l = []; for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) l.push(box(0.26, 0.012, 0.25, -0.7 + i * 0.28, 0.742, -0.41 + j * 0.27)); return M(l); } },
    corn: { slots: 0.06, geo: () => cyl(0.028, 0.02, 0.19, 0, -0.01, 0.07, 8, 0, Math.PI / 2) },
    cobs: { slots: 0.03, geo: () => M([0, 1, 2, 3, 4, 5, 6].map((i) => cyl(0.026, 0.02, 0.18, -0.7 + i * 0.23, 0.79, (i % 3) * 0.12 - 0.12, 7, Math.PI / 2, 0.4 * (i % 3 - 1)))) },
    steelFrame: { slots: 0.03, geo: () => M([box(1.4, 0.08, 0.08, 0, 0.72, 0), box(1.4, 0.08, 0.08, 0, 0.72, -0.6), ...legs4(0.66, 0.3, 0.72, 0.08).map((g) => g.translate(0, 0, -0.3)), box(0.08, 0.08, 0.6, 0.2, 0.72, -0.3)]) },
    torch: { slots: 0.03, geo: () => hand(M([box(0.035, 0.2, 0.04, 0, 0.05, 0.03), box(0.018, 0.16, 0.018, 0, 0.2, 0.07, 0.6)])) },
    weldMask: { slots: 0.03, geo: () => chest(M([box(0.27, 0.32, 0.035, 0, 0.36, 0.05), box(0.035, 0.3, 0.16, 0.13, 0.36, -0.03), box(0.035, 0.3, 0.16, -0.13, 0.36, -0.03)])) },
    spark: { slots: 0.04, geo: () => ball(0.045, 0, 0, 0) },
    knife: { slots: 0.03, geo: () => hand(box(0.012, 0.15, 0.024, 0, 0.09, 0.03)) },
    carving: { slots: 0.03, geo: () => box(0.04, 0.17, 0.04, 0, 0.02, 0.05) },
    woodChair: { slots: 0.06, geo: () => M([box(0.46, 0.05, 0.44, 0, 0.45, 0), box(0.46, 0.55, 0.04, 0, 0.75, -0.21), ...legs4(0.2, 0.19, 0.45, 0.04)]) }
});

const { sin, cos, abs, max, min, PI, floor } = Math;
const set = (j, x, y = 0, z = 0) => j.rotation.set(x, y, z);
/** Marching on the spot: knees high, to the beat. */
function march(rig, b) {
    const l = max(0, sin(b)), r = max(0, -sin(b));
    rig.body.position.y = abs(cos(b)) * 0.025;
    rig.legL.rotation.x = -l * 0.95; rig.kneeL.rotation.x = l * 1.35;
    rig.legR.rotation.x = -r * 0.95; rig.kneeR.rotation.x = r * 1.35;
}
/** Sat on something h high. */
function sat(rig, h) {
    rig.body.position.y = h - 0.92;
    set(rig.legL, -1.45, 0, 0.12); set(rig.legR, -1.45, 0, -0.12);
    rig.kneeL.rotation.x = 1.5; rig.kneeR.rotation.x = 1.5;
}

export const TOWN_POSES = {
    /** Calling the prices out over a stall: a hand cupped to the mouth, then an arm swept over what's on it. */
    hawk(rig, t) {
        const call = sin(t * 0.7) > 0;
        rig.torso.rotation.x = 0.08;
        if (call) { set(rig.shoulderR, -2.1, 0, 0.35); rig.elbowR.rotation.x = -1.9; set(rig.shoulderL, -0.35, 0, -0.2); rig.elbowL.rotation.x = -0.7; }
        else { set(rig.shoulderR, -1.1, 0, -0.3 + sin(t * 2.2) * 0.45); rig.elbowR.rotation.x = -0.35; set(rig.shoulderL, -0.5, 0, 0.1); rig.elbowL.rotation.x = -1.1; }
        rig.body.rotation.y = sin(t * 0.45) * 0.35;
        return call ? -0.12 : 0.2;
    },
    /** Picking something over: up to the nose, turned about, put back. */
    browse(rig, t, seed) {
        const p = (t * 0.32 + seed) % 1, up = p > 0.4 && p < 0.8 ? sin((p - 0.4) / 0.4 * PI) : 0;
        rig.torso.rotation.x = 0.26 - up * 0.16;
        set(rig.shoulderR, -0.95 - up * 0.45, 0, 0.12); rig.elbowR.rotation.x = -0.45 - up * 1.35;
        set(rig.shoulderL, -0.5, 0, -0.1); rig.elbowL.rotation.x = -1.15;
        return 0.42 - up * 0.25;
    },
    /** The squeezebox: arms drawing in and out against each other, a foot tapping. */
    accordion(rig, t) {
        const s = sin(t * 2.6);
        set(rig.shoulderL, -0.55, 0, 0.35 + s * 0.2); rig.elbowL.rotation.x = -1.6 + s * 0.12;
        set(rig.shoulderR, -0.55, 0, -0.35 - s * 0.2); rig.elbowR.rotation.x = -1.6 + s * 0.12;
        rig.torso.rotation.z = s * 0.05; rig.body.rotation.y = sin(t * 0.65) * 0.3;
        const tap = max(0, sin(t * 10.4));
        rig.legR.rotation.x = -tap * 0.12; rig.kneeR.rotation.x = tap * 0.16;
        return 0.12 + sin(t * 5.2) * 0.06;
    },
    /** A polka: hop-step-close-step, turning all the while. */
    polka(rig, t, seed) {
        const b = t * 8.2, hop = abs(sin(b / 2)), s = sin(b);
        rig.body.position.y = hop * 0.09;
        rig.legL.rotation.x = -max(0, s) * 0.75; rig.kneeL.rotation.x = 0.12 + max(0, s);
        rig.legR.rotation.x = -max(0, -s) * 0.75; rig.kneeR.rotation.x = 0.12 + max(0, -s);
        rig.body.rotation.y = (t * 2.05 * (seed % 1 < 0.5 ? 1 : -1)) % (PI * 2);
        set(rig.shoulderL, -1.45, 0, -0.35); rig.elbowL.rotation.x = -0.75;
        set(rig.shoulderR, -1.2, 0, 0.45 + s * 0.08); rig.elbowR.rotation.x = -1.0;
        return -0.08;
    },
    /** At the anvil: the hammer lifted, brought down hard, a little bounce, and the iron turned every fourth blow. */
    smith(rig, t) {
        const p = (t * 1.35) % 1, k = p < 0.55 ? sin(p / 0.55 * PI / 2) : max(0, 1 - (p - 0.55) / 0.14), kick = p > 0.69 && p < 0.8 ? sin((p - 0.69) / 0.11 * PI) * 0.12 : 0;
        rig.torso.rotation.x = 0.38 - k * 0.2;
        set(rig.shoulderR, -0.85 - k * 1.55 - kick, 0, 0.05); rig.elbowR.rotation.x = -0.4 - k * 1.05;
        set(rig.shoulderL, -0.95, floor(t * 1.35 / 4) % 2 ? 0.3 : 0, 0.2); rig.elbowL.rotation.x = -0.45;
        set(rig.legL, -0.22, 0, 0.1); rig.kneeL.rotation.x = 0.2; set(rig.legR, 0.14, 0, -0.1);
        return 0.35;
    },
    /** An axe over the head and down through a log; a breather, a look at it. */
    chop(rig, t, seed) {
        const p = (t * 0.42 + seed) % 1, up = p < 0.4 ? sin(p / 0.4 * PI / 2) : p < 0.5 ? 1 - (p - 0.4) / 0.1 : 0, rest = p > 0.72 ? sin((p - 0.72) / 0.28 * PI) : 0;
        rig.torso.rotation.x = 0.5 - up * 0.68 - rest * 0.35;
        const a = -0.55 - up * 2.35 - rest * 0.1, bend = p >= 0.45 && p < 0.72 ? 0.35 : 0.1;
        set(rig.shoulderR, a, 0, 0.32); set(rig.shoulderL, a, 0, -0.32);
        rig.elbowR.rotation.x = rig.elbowL.rotation.x = -0.25 - up * 0.75;
        set(rig.legL, -bend, 0, 0.16); set(rig.legR, -bend, 0, -0.16);
        rig.kneeL.rotation.x = rig.kneeR.rotation.x = bend * 2;
        rig.body.position.y = -bend * 0.18;
        return 0.3 - rest * 0.2;
    },
    /** Buffing a fender: round and round, then hands on hips to admire it. */
    polish(rig, t) {
        if (sin(t * 0.35) > 0.72) {
            set(rig.shoulderL, -0.1, 0, 0.62); set(rig.shoulderR, -0.1, 0, -0.62);
            rig.elbowL.rotation.x = rig.elbowR.rotation.x = -1.5; rig.torso.rotation.x = -0.06;
            return -0.05 + sin(t * 3) * 0.1;
        }
        rig.torso.rotation.x = 0.3;
        set(rig.shoulderR, -1.35 + sin(t * 6) * 0.22, 0, cos(t * 6) * 0.26); rig.elbowR.rotation.x = -0.45 + sin(t * 6) * 0.15;
        set(rig.shoulderL, -0.6, 0, -0.1); rig.elbowL.rotation.x = -0.3;
        rig.body.rotation.y = sin(t * 0.5) * 0.3;
        return 0.22;
    },
    /** Kite string: leaning back, one hand high, the other paying out line. */
    kiteString(rig, t) {
        const tug = max(0, sin(t * 1.7)) ** 4;
        rig.torso.rotation.x = -0.16 - tug * 0.1;
        set(rig.shoulderR, -2.2 + tug * 0.55 + sin(t * 0.8) * 0.12, 0, sin(t * 0.6) * 0.2); rig.elbowR.rotation.x = -0.4 - tug * 0.6;
        set(rig.shoulderL, -0.9, 0, 0.1); rig.elbowL.rotation.x = -1.2 + sin(t * 5) * 0.22;
        set(rig.legL, -0.18, 0, 0.08); set(rig.legR, 0.2, 0, -0.08);
        return -0.55;
    },
    /** A hoop round the waist: hips in circles, arms out of the way. */
    hula(rig, t, seed) {
        const w = t * 7.6 + seed;
        rig.torso.rotation.z = -sin(w) * 0.15; rig.torso.rotation.x = cos(w) * 0.13;
        rig.body.rotation.z = sin(w) * 0.05; rig.body.rotation.x = -cos(w) * 0.05;
        rig.legL.rotation.x = rig.legR.rotation.x = -cos(w) * 0.07;
        rig.legL.rotation.z = sin(w) * 0.07 + 0.08; rig.legR.rotation.z = sin(w) * 0.07 - 0.08;
        set(rig.shoulderL, -0.75, 0, 0.95); set(rig.shoulderR, -0.75, 0, -0.95);
        rig.elbowL.rotation.x = rig.elbowR.rotation.x = -1.5;
        return 0.08;
    },
    /** Skipping: wrists turning the rope, a hop as it comes under. */
    skip(rig, t, seed) {
        const w = t * 9 + seed * 6, hop = max(0, sin(w));
        rig.body.position.y = hop * 0.13;
        rig.kneeL.rotation.x = rig.kneeR.rotation.x = 0.12 + (1 - hop) * 0.25;
        rig.legL.rotation.x = rig.legR.rotation.x = -rig.kneeL.rotation.x * 0.5;
        set(rig.shoulderL, -0.15, 0, 0.42); set(rig.shoulderR, -0.15, 0, -0.42);
        rig.elbowL.rotation.x = rig.elbowR.rotation.x = -1.15 + sin(w) * 0.14;
        // (the rope goes right round them: at their feet at the top of the hop)
        if (rig.chest) rig.chest.rotation.x = w + PI / 2;
        return 0.02;
    },
    /** A cheer: high V, low V, T, straight up, a kick, all together. */
    cheerRoutine(rig, t) {
        const b = t * 2.1, k = floor(b) % 8, e = min(1, (b % 1) * 5), pop = abs(sin(b * PI));
        const A = [[-2.7, 0.55], [-0.35, -0.6], [-0.1, -1.45], [-2.95, 0.1], [-2.7, 0.55], [-1.4, -0.35], [-2.95, 0.1], [-2.7, 0.7]], [x, z] = A[k], [px, pz] = A[(k + 7) % 8];
        const ax = px + (x - px) * e, az = pz + (z - pz) * e;
        rig.body.position.y = pop * 0.05;
        set(rig.shoulderL, ax, 0, -az); set(rig.shoulderR, ax, 0, az);
        if (k === 7) rig.legR.rotation.x = -1.7 * sin((b % 1) * PI);
        else { rig.kneeL.rotation.x = rig.kneeR.rotation.x = 0.3 * (1 - pop); rig.legL.rotation.x = rig.legR.rotation.x = -0.15 * (1 - pop); }
        return -0.1;
    },
    marchDrum(rig, t) {
        march(rig, t * 6.3);
        const roll = sin(t * 0.8) > 0.5 ? 24 : 12.6;
        set(rig.shoulderL, -0.45, 0, 0.25); set(rig.shoulderR, -0.45, 0, -0.25);
        rig.elbowL.rotation.x = -1.05 - max(0, sin(t * roll)) * 0.45; rig.elbowR.rotation.x = -1.05 - max(0, -sin(t * roll)) * 0.45;
        return 0.05;
    },
    marchHorn(rig, t) {
        march(rig, t * 6.3);
        const lift = sin(t * 0.4) > 0.8 ? 0.25 : 0;
        set(rig.shoulderR, -1.35 - lift, 0, 0.3); rig.elbowR.rotation.x = -1.3 + sin(t * 17) * 0.03;
        set(rig.shoulderL, -1.3 - lift, 0, -0.3); rig.elbowL.rotation.x = -1.35;
        rig.torso.rotation.x = -lift * 0.5;
        return -0.06 - lift * 0.6;
    },
    /** The drum major: knees higher than anyone's, the mace pumped up and down, now and then thrust at the sky. */
    drumMajor(rig, t) {
        march(rig, t * 6.3);
        const sky = sin(t * 0.55) > 0.7;
        set(rig.shoulderR, sky ? -2.95 : -1.5 - max(0, sin(t * 6.3)) * 0.9, 0, -0.1); rig.elbowR.rotation.x = sky ? -0.1 : -0.7;
        set(rig.shoulderL, 0, 0, 0.6); rig.elbowL.rotation.x = -1.7;
        rig.torso.rotation.x = -0.14;
        return -0.22;
    },
    /** A line dance, everyone on the same foot: grapevine out and back, a heel, a stomp, a clap and a quarter turn; thumbs in the belt. */
    lineDance(rig, t) {
        const b = t * 2.15, bar = floor(b / 8), k = b % 8, s = sin((k % 1) * PI), odd = floor(k) % 2;
        const side = k < 3 ? k / 3 : k < 4 ? 1 : k < 7 ? 1 - (k - 4) / 3 : 0;
        rig.body.position.x = (side - 0.5) * 0.7;
        rig.body.position.y = s * 0.03;
        if (k >= 3 && k < 4) rig.legR.rotation.x = -0.55 * s;
        else if (k >= 7) { rig.legL.rotation.x = -0.6 * s; rig.kneeL.rotation.x = 1.1 * s; }
        else { set(rig.legL, 0, 0, odd ? 0.2 * s : -0.12 * s); set(rig.legR, 0, 0, odd ? 0.12 * s : -0.2 * s); (odd ? rig.kneeL : rig.kneeR).rotation.x = 0.35 * s; }
        rig.body.rotation.y = ((bar % 4) + max(0, (k - 7.4) / 0.6)) * PI / 2;
        if (k >= 7) { set(rig.shoulderL, -1.2, 0, 0.05 - s * 0.4); set(rig.shoulderR, -1.2, 0, -0.05 + s * 0.4); rig.elbowL.rotation.x = rig.elbowR.rotation.x = -0.9; }
        else { set(rig.shoulderL, 0.15, 0, 0.42); set(rig.shoulderR, 0.15, 0, -0.42); rig.elbowL.rotation.x = rig.elbowR.rotation.x = -1.25; }
        return 0.12;
    },
    /** Elbows on the barrel, hands locked: over towards one, back towards the other, everything shaking. */
    armWrestle(rig, t, seed, ped) {
        const act = ped && ped.ai && ped.ai.act, way = act && act.idx % 2 ? -1 : 1, lean = sin(t * 0.8) * 0.5 + sin(t * 2.3) * 0.18, tremor = sin(t * 41) * 0.018;
        rig.torso.rotation.x = 0.42; rig.torso.rotation.z = lean * way * 0.25;
        set(rig.shoulderR, -1.2 + tremor, 0, 0.32 + lean * way * 0.55); rig.elbowR.rotation.x = -1.0 + tremor * 2;
        set(rig.shoulderL, -1.05, 0, 0.35); rig.elbowL.rotation.x = -0.75;
        set(rig.legL, -0.3, 0, 0.18); set(rig.legR, 0.28, 0, -0.18); rig.kneeL.rotation.x = 0.35;
        rig.body.position.y = -0.05;
        return 0.1 + tremor * 3;
    },
    /** Needle and thread: down through, drawn up the length of an arm. */
    stitch(rig, t, seed) {
        const p = (t * 0.55 + seed) % 1, up = p < 0.5 ? 0 : sin((p - 0.5) * 2 * PI);
        sat(rig, 0.48);
        rig.torso.rotation.x = 0.24;
        set(rig.shoulderR, -0.85 - up * 0.9, 0, -0.1 - up * 0.35); rig.elbowR.rotation.x = -0.85 - up * 0.5;
        set(rig.shoulderL, -0.85, 0, 0.12); rig.elbowL.rotation.x = -0.8;
        return 0.4 - up * 0.12;
    },
    /** Sat with a knife and a bit of wood: short strokes away from the thumb, then hold it up and look at it. */
    whittle(rig, t) {
        const look = sin(t * 0.5) > 0.75;
        sat(rig, 0.48);
        rig.torso.rotation.x = 0.2;
        set(rig.shoulderL, look ? -1.05 : -0.55, 0, -0.25); rig.elbowL.rotation.x = -1.5;
        set(rig.shoulderR, -0.5, 0, 0.3); rig.elbowR.rotation.x = -1.45 + (look ? -0.1 : max(0, sin(t * 5.5)) * 0.4);
        return look ? 0.12 : 0.45;
    },
    /** Corn on the cob against the clock: along, along, turn, along. */
    cornEat(rig, t, seed) {
        const along = sin(t * 5 + seed * 5) * 0.13;
        rig.torso.rotation.x = 0.4;
        set(rig.shoulderL, -1.05, 0, -0.25 + along); set(rig.shoulderR, -1.05, 0, 0.25 + along);
        rig.elbowL.rotation.x = rig.elbowR.rotation.x = -2.0;
        return 0.22 + abs(sin(t * 14)) * 0.09;
    },
    /** Bent to the arc, dead still but for the torch creeping along; now and then the mask goes up for a look. */
    weld(rig, t) {
        const up = sin(t * 0.33) > 0.85;
        rig.torso.rotation.x = up ? 0.08 : 0.55;
        set(rig.shoulderR, up ? -0.4 : -0.95, 0, 0.08 + sin(t * 0.4) * 0.18); rig.elbowR.rotation.x = -0.65;
        set(rig.shoulderL, up ? -2.1 : -0.85, 0, up ? -0.3 : -0.2); rig.elbowL.rotation.x = up ? -1.9 : -0.6;
        set(rig.legL, -0.25, 0, 0.1); rig.kneeL.rotation.x = 0.3; set(rig.legR, 0.15, 0, -0.1);
        return 0.35;
    }
};
/** Poses where everybody keeps the same time. */
export const TOGETHER = new Set(['lineDance', 'cheerRoutine', 'marchDrum', 'marchHorn', 'drumMajor']);

const COL = { steel: 0x6d6f73, wood: 0x8d6e43, red: 0xc0392b, white: 0xf2f2f2, black: 0x1c1c1c, yellow: 0xf4c430, brass: 0xd4a93a };
const crates = [[0xc0392b, -0.75], [0xe67e22, -0.25], [0x5d8a2f, 0.25], [0xe8c93a, 0.75]].map(([c, x]) => ['produce', c, x, 0.89, 0.2]);
const drummer = { pose: 'marchDrum', T: ['snare', COL.white], R: ['drumstick', COL.wood], L: ['drumstick', COL.wood] };
export const TOWN_TROUPES = {
    farmersMarket: {
        where: 'street', only: 'day', time: [300, 700], props: [['stall', 0xe9e2d0, 0, 0, 0.2], ['stallStripes', COL.red, 0, 0, 0.2], ...crates],
        lead: { pose: 'hawk', style: 'older', behind: true, bark: 'farmersMarket', barkGap: [7, 15] }, crowd: { n: [2, 4], r: 1.35, arc: 1.4, pose: 'browse', talk: true, style: 'shopper', emotes: ['nod', 'laugh'] }
    },
    polka: { where: 'street', time: [240, 560], music: true, lead: { pose: 'accordion', T: ['accordion', COL.red], style: 'older', bark: 'polka', barkGap: [9, 20] }, crowd: { n: [3, 6], r: 2.6, arc: 2.8, pose: 'polka', emotes: ['laugh'] } },
    blacksmith: {
        where: 'street', only: 'day', time: [240, 560], glow: true, props: [['anvil', 0x3a3d42, 0, 0, 0.55], ['hotIron', 0xff7a1e, 0, 0.8, 0.55]],
        lead: { pose: 'smith', R: ['hammer', COL.steel], L: ['tongs', COL.black], style: 'worker', bark: 'blacksmith', barkGap: [10, 22] }, crowd: { n: [1, 4], r: 2.6, arc: 1.8, pose: 'stand', emotes: ['nod', 'film', 'clap'] }
    },
    woodChop: { where: 'spot', only: 'day', time: [180, 420], props: [['stump', 0x9a7446, 0, 0, 0.75], ['logPile', 0x7a5632, 1.3, 0, 0.3]], lead: { pose: 'chop', R: ['axe', COL.steel], style: 'adult', bark: 'woodChop', barkGap: [12, 26] } },
    tractorShow: {
        where: 'street', only: 'day', time: [300, 700], props: [['tractorBody', 0xb3261e, 0, 0, 1.9, PI / 2], ['tractorDark', 0x1d1d1f, 0, 0, 1.9, PI / 2], ['tractorWheel', 0xe8c93a, 0, 0, 1.9, PI / 2]],
        lead: { pose: 'polish', R: ['rag', COL.white], style: 'older', bark: 'tractorShow', barkGap: [8, 18] }, crowd: { n: [1, 3], r: 1.7, arc: 2.6, back: true, pose: 'talk', talk: true, style: 'older', emotes: ['nod', 'point'] }
    },
    kite: { where: 'spot', only: 'day', time: [180, 460], float: true, props: [['kite', 0xe0483e, 2, 9.5, 7]], lead: { pose: 'kiteString', bark: 'kite', barkGap: [10, 24] }, crowd: { n: [0, 2], r: 1.4, arc: 2.6, back: true, pose: 'stand', style: 'student', emotes: ['point', 'laugh'] } },
    hulaHoop: { where: 'spot', only: 'day', time: [120, 300], crowd: { n: [2, 3], r: 1.5, pose: 'hula', T: ['hulaRing', 0xf062b0], style: 'student', bark: 'hulaHoop' } },
    jumpRope: { where: 'spot', only: 'day', time: [120, 300], crowd: { n: [2, 3], r: 1.6, pose: 'skip', T: ['skipRope', COL.yellow], style: 'athlete', bark: 'jumpRope' } },
    cheerSquad: { where: 'spot', only: 'day', time: [180, 420], music: true, crowd: { n: [4, 6], rows: true, pose: 'cheerRoutine', R: ['pompom', COL.yellow], L: ['pompom', COL.yellow], style: 'student', bark: 'cheerSquad' } },
    marchingBand: {
        where: 'spot', only: 'day', time: [200, 460], lead: { pose: 'drumMajor', R: ['mace', COL.brass], style: 'student', bark: 'marchingBand', barkGap: [9, 20], front: 1.9 },
        crowd: { n: [5, 7], rows: true, pose: 'marchHorn', T: ['trumpet', COL.brass], every: 3, alt: drummer, style: 'student' }
    },
    lineDance: { where: 'street', only: 'night', time: [180, 420], music: true, props: [['speaker', 0x151515, 0, 0, 2.6, PI]], crowd: { n: [4, 6], rows: true, pose: 'lineDance', bark: 'lineDance', style: 'adult' } },
    armWrestle: { where: 'street', time: [90, 240], props: [['barrel', COL.wood]], crowd: { n: [2, 2], r: 0.66, pose: 'armWrestle', bark: 'armWrestle', style: 'adult' } },
    quilting: {
        where: 'spot', only: 'day', time: [240, 560], props: [['quiltFrame', 0xefe6d2], ['quiltPatch', 0x7a3b6e]],
        crowd: { n: [2, 4], r: 1.0, pose: 'stitch', talk: true, style: 'older', bark: 'quilting', under: ['woodChair', COL.wood] }
    },
    whittler: { where: 'street', only: 'day', time: [200, 460], props: [['woodChair', COL.wood]], lead: { pose: 'whittle', R: ['knife', COL.steel], L: ['carving', 0xd8b98a], style: 'older', bark: 'whittler', barkGap: [12, 28] } },
    cornEating: {
        where: 'street', only: 'day', time: [120, 300], props: [['foldTable', COL.white], ['cobs', COL.yellow]], lead: { pose: 'preach', style: 'older', bark: 'cornEating', barkGap: [4, 9], front: 1.6 },
        crowd: { n: [3, 4], rows: true, one: -0.62, pose: 'cornEat', R: ['corn', COL.yellow] }
    },
    welder: {
        where: 'street', time: [160, 420], glow: true, flash: true, props: [['steelFrame', 0x55595f, 0, 0, 0.75], ['spark', 0xcfe4ff, 0.1, 0.78, 0.72]],
        lead: { pose: 'weld', R: ['torch', COL.black], T: ['weldMask', COL.black], style: 'worker', bark: 'welder', barkGap: [14, 30] }
    }
};
