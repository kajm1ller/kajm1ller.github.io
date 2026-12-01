/**
 * The driver's hand / arm adjustments that carInterior.js applies on top of its own placement, set with the hand
 * editor (handEditorUI.js, F8 in the driver's seat) and saved in localStorage.
 *
 * HAND_TWEAK holds them per hand (L / R, starting from the defaults below), each in that hand's own frame:
 *   rot      the hand turned (Euler XYZ, radians) after it's aimed along the forearm (_aimHand)
 *   pos      the hand moved (metres) in the grip's frame: x right, y up the rim, z towards the driver
 *   fingers  15 bones (index, middle, ring, pinky x 3 joints, then the thumb x 3), each Euler XYZ on top of the pose
 *   shoulder the shoulder moved (metres) in the cabin's frame: x right, y up, z back
 *   elbow    where the elbow is pulled towards (metres, cabin frame); it stays where the arm's lengths allow
 * With mirror on, editing one hand sets the other to its mirror image.
 */
import * as THREE from 'three';

export const FINGER_NAMES = ['index', 'middle', 'ring', 'pinky', 'thumb'];
const STORE = 'kajsim.handTweak.v3';   // (v3: the grip worked out from the rim; older saves were for the old grip)

// adjustments on top of the grip carInterior.js works out from the rim (the hand along the rim and the forearm, the
// fingers closed round it); the left hand is the mirror image of this right hand
const DEFAULT_RIGHT = { rot: [0, 0, 0], pos: [0, 0, 0], fingers: {} };
// the phone hand's grip, set with the hand editor
const DEFAULT_PHONE = {
    rot: [0, 0, 0], pos: [0, 0, 0],
    fingers: { pinky3: [-0.269, 0, 0], thumb1: [-1.323, 0, 0], thumb2: [2.029, 0.218, 3.001], thumb3: [0.506, 0, 0] },
};
/** A hand at the default grip (side -1 left, 1 right). */
export function blankHand(side = 1, D = DEFAULT_RIGHT) {
    const m = side < 0 ? (a) => [a[0], -a[1], -a[2]] : (a) => [...a];
    const fingers = Array.from({ length: 15 }, () => [0, 0, 0]);
    for (const [k, v] of Object.entries(D.fingers)) {
        fingers[FINGER_NAMES.indexOf(k.slice(0, -1)) * 3 + (+k.slice(-1) - 1)] = m(v);
    }
    const pos = side < 0 ? [-D.pos[0], D.pos[1], D.pos[2]] : [...D.pos];
    return { rot: m(D.rot), pos, fingers, shoulder: [0, 0, 0], elbow: [0, 0, 0] };
}
// P: the hand holding the phone (side 'phone'; pos in the phone's frame, never mirrored)
export const phoneHand = () => blankHand(1, DEFAULT_PHONE);
export const HAND_TWEAK = { mirror: true, L: blankHand(-1), R: blankHand(1), P: phoneHand() };
try {
    const s = typeof localStorage !== 'undefined' && JSON.parse(localStorage.getItem(STORE) || 'null');
    if (s && s.L && s.R) {
        HAND_TWEAK.mirror = s.mirror !== false;
        HAND_TWEAK.L = Object.assign(blankHand(-1), s.L);
        HAND_TWEAK.R = Object.assign(blankHand(1), s.R);
        if (s.P) HAND_TWEAK.P = Object.assign(phoneHand(), s.P);
    }
} catch (e) { /* no storage */ }
if (typeof window !== 'undefined') window.__handtweak__ = window.__HANDTWEAK__ = HAND_TWEAK;

const _q = new THREE.Quaternion(), _e = new THREE.Euler();
export const handOf = (side) => (side === 'phone' ? HAND_TWEAK.P : side < 0 ? HAND_TWEAK.L : HAND_TWEAK.R);
const anyNonZero = (a) => a[0] !== 0 || a[1] !== 0 || a[2] !== 0;

let editorOpen = false;
export function setEditorOpen(on) { editorOpen = on; }

/** The arm's bones in tweak order (fingers' three joints, then the thumb's). */
export function armBones(arm) {
    return [...arm.fingers.flat(), ...arm.thumb];
}
/** Turns the hand's root (after orient() in carInterior.js _aimHand). */
export function applyHandTweak(root, side) {
    const T = handOf(side);
    if (anyNonZero(T.rot)) root.quaternion.multiply(_q.setFromEuler(_e.set(T.rot[0], T.rot[1], T.rot[2])));
}
export function handOffset(side) { return handOf(side).pos; }
export function armOffsets(side) { return handOf(side); }
/** True when the fingers need re-posing every frame (anything set, or the editor open). */
export function fingersTweaked(side) {
    return editorOpen || handOf(side).fingers.some(anyNonZero);
}
/** Bends each finger bone by its tweak (after arm.setPose). */
export function applyFingerTweak(arm, side) {
    const F = handOf(side).fingers, bones = armBones(arm);
    for (let i = 0; i < bones.length; i++) {
        if (anyNonZero(F[i])) bones[i].quaternion.multiply(_q.setFromEuler(_e.set(F[i][0], F[i][1], F[i][2])));
    }
}

let version = 0;
/** Goes up whenever the values change (carInterior.js works the grip out again then). */
export function tweakVersion() { return version; }
export function saveTweak() {
    version++;
    try { localStorage.setItem(STORE, JSON.stringify(HAND_TWEAK)); } catch (e) { /* no storage */ }
}
const r3 = (a) => a.map((v) => Math.round(v * 1000) / 1000);
/** The values as one line of JSON (leaving out what wasn't changed). */
export function tweakJSON() {
    const hand = (T) => {
        const o = {};
        for (const k of ['rot', 'pos', 'shoulder', 'elbow']) if (anyNonZero(T[k])) o[k] = r3(T[k]);
        const fingers = {};
        T.fingers.forEach((f, i) => { if (anyNonZero(f)) fingers[`${FINGER_NAMES[Math.floor(i / 3)]}${i % 3 + 1}`] = r3(f); });
        if (Object.keys(fingers).length) o.fingers = fingers;
        return o;
    };
    return JSON.stringify({ L: hand(HAND_TWEAK.L), R: hand(HAND_TWEAK.R), P: hand(HAND_TWEAK.P) });
}

/** With mirror on, copies one value of a hand to the other as its mirror image: rotations (x, -y, -z), places (-x, y, z). */
export function mirrorFrom(side, key, index) {
    if (!HAND_TWEAK.mirror || side === 'phone') return;
    const A = handOf(side), B = handOf(-side);
    const rot = (a) => [a[0], -a[1], -a[2]], place = (a) => [-a[0], a[1], a[2]];
    if (key === 'fingers') B.fingers[index] = rot(A.fingers[index]);
    else B[key] = key === 'rot' ? rot(A[key]) : place(A[key]);
}
