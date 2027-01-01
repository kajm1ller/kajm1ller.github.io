/**
 * js/game/carInterior.js
 *
 * First-person cockpit for every car model:
 * - Detailed interior built into whichever car the player drives, laid out to fit that model's
 *   cabin (seat position, raked windshield, roof line, rear bench if one fits) and styled by its
 *   theme: dashboard with a binnacle, working speedometer, tachometer and gear indicator, centre
 *   stack with an infotainment screen and vents, console with an automatic, manual or column
 *   shifter, seats (standard or sports buckets) with headrests and belts, door cards, headliner,
 *   pillars, sun visors, rear-view and side mirrors, pedals, and the driver's arms on a steering
 *   wheel (modern, sport, classic wood or truck) that turns with the front wheels. Extras per theme:
 *   wood or carbon trim, LED ambient strips, a taxi meter, a muscle car's gauge pod, police laptop.
 * - The car body is hollow around the cabin (carModels.js), so nothing has to be hidden while in
 *   the driver's seat.
 * - Windows that shatter (shards, jagged edges, synthesized glass sound), following each model's
 *   raked glass.
 *
 * Car local space: -Z is the front, -X the driver's (left) side, y = 0 at road level.
 */

import * as THREE from 'three';
import { SteeringHands, HANDS } from './steeringHands.js';
import { buildArm, orient, HAND_POSES, lerpPose, ARM_LOOK, FINGERS, THUMB, tieDyeTexture } from './vmArms.js';
import { applyHandTweak, handOffset, fingersTweaked, applyFingerTweak, armOffsets, armBones, tweakVersion } from './handEditor.js';
import { getCarModel, cabinShape, getWindowFrames, polySpanAt, pointInPoly, mergeGeometries } from './carModels.js';

// the hand round the steering wheel's rim (vmArms.js pose)
// Drumming on the rim (_stepTapping): `per` steps a beat; each step is the fingers that land on it, [hand, finger]
// with fingers 0 index .. 3 pinky, 4 the thumb; an empty step is a rest
export const TAP_PATTERNS = [
    { per: 1, steps: [[['R', 0]], [['R', 1]], [['R', 2]], [['R', 1]]] },                                     // across and back
    { per: 2, steps: [[['R', 3]], [['R', 2]], [['R', 1]], [['R', 0]], [['R', 3]], [['R', 2]], [['R', 1]], [['R', 0]]] },  // a roll, pinky to index
    { per: 1, steps: [[['R', 0]], [['L', 0]], [['R', 1]], [['L', 1]]] },                                     // hands taking turns
    { per: 1, steps: [[['L', 4], ['R', 4]], [['R', 0], ['R', 1]], [['L', 4], ['R', 4]], [['R', 1], ['R', 2]]] },     // thumbs on the beat, fingers between
    { per: 2, steps: [[['R', 0]], [['R', 1]], [['R', 0]], [], [['R', 0]], [['R', 1]], [['R', 2]], []] },           // a gallop
    { per: 1, steps: [[['L', 0]], [['L', 1]], [['L', 2]], [['L', 3]]] },                                     // the left hand across
    { per: 2, steps: [[['R', 0]], [], [['L', 0]], [], [['R', 1]], [['R', 0]], [['L', 1]], []] },              // a little fill
    { per: 1, steps: [[['R', 4]], [['R', 0]], [['R', 1]], [['R', 2]], [['R', 3]], [['R', 2]], [['R', 1]], [['R', 0]]] },  // thumb, then the fingers up and down
    { per: 1, steps: [[['L', 1], ['R', 1]], [], [['L', 1], ['R', 1]], [['R', 0]]] }                           // both middles on 1 and 3
];
/** The rim grip with each finger (lifts[0..3], the thumb lifts[4]) up off the rim by its own amount, all of them by `open`. */
const BIRD_TILT = 1.25;

function rimPose(lifts, open) {
    const R0 = RIM_POSE, R1 = HAND_POSES.relaxed, m = (a, c, k) => a + (c - a) * k;
    const ks = lifts.map((l) => Math.max(open, l * 0.9));
    return { ...R0, f: R0.f.map((v, i) => m(v, R1.f[i] - 0.25, ks[i])), mid: R0.mid.map((v, i) => m(v, R1.f[i] - 0.2, ks[i])),
        thumb: R0.thumb.map((v, i) => m(v, R1.thumb[i], ks[4])) };
}
const RIM_POSE = { f: [1.15, 1.2, 1.25, 1.3], mid: [1.1, 1.15, 1.2, 1.25], tip: 0.75, spread: 0.04, thumb: [-0.35, 0.4, 0.3, 0.9] };

// Driver eye point of the Civic in car space; other models use vehicle.driverEye (cabinShape().eye)
export const DRIVER_EYE = Object.freeze(Object.assign({}, cabinShape('civic').eye));

const STEERING_RATIO = 12; // steering wheel turns per radian of front-wheel angle (~1.1 turns to full lock, as a road car)

// ================================================================================================
// Themes
// ================================================================================================

const CLUSTER_STYLES = {
    modern: { bg: '#050607', face: '#0c0f12', ring: '#3a4a55', tick: '#e8f4ff', num: '#e8f4ff', label: '#7fd3ff', red: '#ff3b30', info: 'ECON', infoColor: '#2ecc71' },
    city: { bg: '#0a0c0e', face: '#11151a', ring: '#58b4ae', tick: '#e8fffd', num: '#e8fffd', label: '#58b4ae', red: '#ff5a4f', info: 'ECO', infoColor: '#8fdc5a' },
    sport: { bg: '#020202', face: '#0a0a0a', ring: '#c81d25', tick: '#ffffff', num: '#ffffff', label: '#ff3b30', red: '#ff1a1a', info: 'SPORT+', infoColor: '#ff3b30', ringWidth: 5 },
    chrome: { bg: '#0d0c0a', face: '#efe6cf', ring: '#d9dde2', tick: '#1a1a1a', num: '#1a1a1a', label: '#7a1f1f', red: '#c21d1d', info: 'S/C', infoColor: '#ffb703', ringWidth: 7 },
    white: { bg: '#07090b', face: '#f2f4f5', ring: '#9aa3ab', tick: '#111418', num: '#111418', label: '#2c5d8f', red: '#d0021b', info: '4x4', infoColor: '#f5a623' },
    amber: { bg: '#060504', face: '#0f0c08', ring: '#5a4a32', tick: '#ffb347', num: '#ffb347', label: '#ffb347', red: '#ff5a1f', info: 'CRUISE', infoColor: '#ffb347' },
    luxury: { bg: '#0a0806', face: '#120e0a', ring: '#c9a96e', tick: '#f4e6c8', num: '#f4e6c8', label: '#c9a96e', red: '#d0402a', info: 'COMFORT', infoColor: '#c9a96e' },
    retro: { bg: '#0d0c0a', face: '#f2e8d0', ring: '#3a3a3a', tick: '#2a2420', num: '#2a2420', label: '#8a2a1a', red: '#c21d1d', info: 'OD', infoColor: '#2a7a3a', ringWidth: 4 },
    ev: { bg: '#f4f6f8', face: '#ffffff', ring: '#cfd6dd', tick: '#1a2028', num: '#1a2028', label: '#2a6df4', red: '#ff3b30', info: 'READY', infoColor: '#2a6df4' },
    rally: { bg: '#050505', face: '#0c0c0c', ring: '#f2c200', tick: '#ffffff', num: '#ffffff', label: '#f2c200', red: '#ff3b30', info: 'GRAVEL', infoColor: '#f2c200', ringWidth: 5 },
    super: { bg: '#020202', face: '#080808', ring: '#ff7a00', tick: '#ffffff', num: '#ffffff', label: '#ff7a00', red: '#ff1a1a', info: 'CORSA', infoColor: '#ff7a00', ringWidth: 6 }
};

const SCREEN_STYLES = {
    blue: { top: '#0d1b2a', bottom: '#03070c', text: '#9fb3c8', title: '#ffffff', dim: '#6c7a89', bar: '#26323f', accent: '#4ea8de', btn: '#24384d', btnHover: '#3d6d96', btnPress: '#7fd3ff', edge: '#5b7894' },
    teal: { top: '#0f2a2a', bottom: '#041010', text: '#a7d8d4', title: '#ffffff', dim: '#5f8a87', bar: '#1f3b3a', accent: '#58b4ae', btn: '#1d3d3b', btnHover: '#2f6b67', btnPress: '#8fe3dc', edge: '#4f8f8a' },
    red: { top: '#1c0b0c', bottom: '#060202', text: '#d6a3a3', title: '#ffffff', dim: '#7a5454', bar: '#3a1d1f', accent: '#ff3b30', btn: '#3a1517', btnHover: '#6b2427', btnPress: '#ff8a80', edge: '#8f4a4d' },
    amber: { top: '#1d1305', bottom: '#080500', text: '#e8b766', title: '#ffd27a', dim: '#8a6a33', bar: '#3a2a10', accent: '#ffb347', btn: '#33240c', btnHover: '#5c4116', btnPress: '#ffd27a', edge: '#8a6a33' },
    green: { top: '#0c1a10', bottom: '#030805', text: '#a6cfa9', title: '#ffffff', dim: '#5f7f62', bar: '#1d3322', accent: '#5fd16e', btn: '#1a3320', btnHover: '#2c5a35', btnPress: '#9ff0a8', edge: '#4f7f56' },
    white: { top: '#f4f6f8', bottom: '#dfe4ea', text: '#3a4250', title: '#111418', dim: '#8a94a0', bar: '#cfd6dd', accent: '#2a6df4', btn: '#e4e9ef', btnHover: '#c8d6ee', btnPress: '#2a6df4', edge: '#aab4c0' },
    purple: { top: '#1e0d2a', bottom: '#08030c', text: '#cfa6e8', title: '#ffffff', dim: '#7a5a8f', bar: '#341a48', accent: '#c060ff', btn: '#2e1640', btnHover: '#552a75', btnPress: '#e0a8ff', edge: '#7f4fa0' }
};

/**
 * Interior themes. Colours: dash, dashTop, trim, accent (trim strip), seat, seatInsert, headliner,
 * carpet, doorCard, belt; styles: wheel, shifter, seats, cluster, screen; extras list.
 */
const THEMES = {
    modern: {
        dash: 0x18191b, dashTop: 0x101113, trim: 0x2a2c30, accent: 0x0b0b0c, seat: 0x2b2e34, seatInsert: 0x3a3e46,
        headliner: 0x77736c, carpet: 0x161616, doorCard: 0x232529, glow: 0x7fd3ff,
        wheel: 'modern', shifter: 'auto', seats: 'standard', cluster: 'modern', screen: 'blue', brand: 'KAJ RADIO', maxMph: 140, extras: []
    },
    city: {
        dash: 0x2a2d31, dashTop: 0x1a1c1f, trim: 0x8f969c, accent: 0x58b4ae, seat: 0x33363a, seatInsert: 0x2f7f79,
        headliner: 0x9a978f, carpet: 0x1c1c1c, doorCard: 0x3a3e43, glow: 0x58b4ae,
        wheel: 'modern', shifter: 'auto', seats: 'standard', cluster: 'city', screen: 'teal', brand: 'VOLTA AUDIO', maxMph: 120, extras: ['colorPanel']
    },
    sport: {
        dash: 0x101010, dashTop: 0x0a0a0a, trim: 0x1e1e20, accent: 0x2b2b2e, seat: 0x141414, seatInsert: 0x8f1018,
        headliner: 0x1d1d1f, carpet: 0x0e0e0e, doorCard: 0x161618, glow: 0xff2a2a,
        wheel: 'sport', shifter: 'manual', seats: 'bucket', cluster: 'sport', screen: 'red', brand: 'KAZE SOUND', maxMph: 200, extras: ['carbon', 'ambient', 'clutch']
    },
    muscle: {
        dash: 0x151515, dashTop: 0x0f0f0f, trim: 0x2a2a2a, accent: 0xb8bcc2, seat: 0x4a1212, seatInsert: 0x5e1a1a,
        headliner: 0x1b1b1b, carpet: 0x1a1210, doorCard: 0x3a1010, glow: 0xffb703,
        wheel: 'classic', shifter: 'manual', seats: 'standard', cluster: 'chrome', screen: 'amber', brand: 'STALLION AM/FM', maxMph: 180, extras: ['gaugePod', 'clutch', 'brushed']
    },
    suv: {
        dash: 0x1f1c19, dashTop: 0x141210, trim: 0x3b352f, accent: 0x5a3b22, seat: 0xb9a88a, seatInsert: 0xa8977a,
        headliner: 0xc9c2b4, carpet: 0x2a241e, doorCard: 0x8f826c, glow: 0xffd8a0,
        wheel: 'modern', shifter: 'auto', seats: 'standard', cluster: 'white', screen: 'green', brand: 'RIDGELINE NAV', maxMph: 140, extras: ['wood', 'ambient']
    },
    truck: {
        dash: 0x26282a, dashTop: 0x1c1d1f, trim: 0x45484c, accent: 0x9aa0a6, seat: 0x55585c, seatInsert: 0x4a4d51,
        headliner: 0x8d8a84, carpet: 0x202020, doorCard: 0x3c3f43, glow: 0xffb347,
        wheel: 'truck', shifter: 'column', seats: 'standard', cluster: 'white', screen: 'amber', brand: 'RAM-TOUGH', maxMph: 120, extras: ['grabHandles']
    },
    van: {
        dash: 0x5d6166, dashTop: 0x3e4246, trim: 0x8a8f95, accent: 0x6d7278, seat: 0x3e4248, seatInsert: 0x4f555c,
        headliner: 0xa8a6a0, carpet: 0x2a2a2a, doorCard: 0x6a6e73, glow: 0x9fd3ff,
        wheel: 'truck', shifter: 'column', seats: 'standard', cluster: 'modern', screen: 'blue', brand: 'COURIER', maxMph: 110, extras: ['clipboard']
    },
    cruiser: {
        dash: 0x141516, dashTop: 0x0d0e0f, trim: 0x26282b, accent: 0x0b0b0c, seat: 0x1f2124, seatInsert: 0x2a2d31,
        headliner: 0x5c5a56, carpet: 0x121212, doorCard: 0x1c1e21, glow: 0x9fd3ff,
        wheel: 'truck', shifter: 'column', seats: 'standard', cluster: 'white', screen: 'blue', brand: 'INTERCEPTOR', maxMph: 160, extras: ['policeGear']
    },
    taxi: {
        dash: 0x18191b, dashTop: 0x101113, trim: 0x2a2c30, accent: 0x0b0b0c, seat: 0x9a8a6a, seatInsert: 0x8a7a5c,
        headliner: 0x8a867e, carpet: 0x161616, doorCard: 0x2d2a26, glow: 0xffd84d,
        wheel: 'modern', shifter: 'auto', seats: 'standard', cluster: 'amber', screen: 'amber', brand: 'KAJ CAB', maxMph: 120, extras: ['taxiMeter', 'beads']
    },
    wagon: {
        dash: 0x1d1e20, dashTop: 0x141516, trim: 0x6a5a48, accent: 0x8a6a48, seat: 0x7a6550, seatInsert: 0x8c7660,
        headliner: 0xb8b2a6, carpet: 0x221d18, doorCard: 0x4a3f34, glow: 0xffc87a,
        wheel: 'modern', shifter: 'auto', seats: 'standard', cluster: 'white', screen: 'green', brand: 'AURORA AUDIO', maxMph: 130, extras: ['wood']
    },
    roadster: {
        dash: 0x1a1a1a, dashTop: 0x111111, trim: 0x2c2c2c, accent: 0xb8bcc2, seat: 0xa0522d, seatInsert: 0xb8683f,
        headliner: 0x1e1e1e, carpet: 0x15100c, doorCard: 0x8a4524, glow: 0xffd27a,
        wheel: 'sport', shifter: 'manual', seats: 'bucket', cluster: 'retro', screen: 'amber', brand: 'BRISA', maxMph: 150, extras: ['brushed', 'clutch']
    },
    supercar: {
        dash: 0x0c0c0c, dashTop: 0x080808, trim: 0x1a1a1a, accent: 0xff7a00, seat: 0x101010, seatInsert: 0xff7a00,
        headliner: 0x141414, carpet: 0x0a0a0a, doorCard: 0x121212, glow: 0xff8c1a,
        wheel: 'sport', shifter: 'manual', seats: 'bucket', cluster: 'super', screen: 'amber', brand: 'VORTICE', maxMph: 230, extras: ['carbon', 'ambient']
    },
    luxury: {
        dash: 0x2a1d14, dashTop: 0x1c130d, trim: 0x6b4a2f, accent: 0xc9a96e, seat: 0xd9cbb0, seatInsert: 0xcbbb9c,
        headliner: 0xe6dfd2, carpet: 0x3a2a20, doorCard: 0xc8b89a, glow: 0xffe0a8,
        wheel: 'modern', shifter: 'auto', seats: 'standard', cluster: 'luxury', screen: 'white', brand: 'REGENT', maxMph: 160, extras: ['wood', 'ambient', 'brushed']
    },
    crossover: {
        dash: 0x202326, dashTop: 0x16181a, trim: 0x4a5058, accent: 0x3e8ed0, seat: 0x3a3d42, seatInsert: 0x2f5f8f,
        headliner: 0x9b978f, carpet: 0x1a1a1a, doorCard: 0x33373c, glow: 0x3e8ed0,
        wheel: 'modern', shifter: 'auto', seats: 'standard', cluster: 'modern', screen: 'blue', brand: 'TRAILFOX', maxMph: 130, extras: ['colorPanel', 'grabHandles']
    },
    minivan: {
        dash: 0x3a3833, dashTop: 0x2b2925, trim: 0x8a857c, accent: 0x6a655c, seat: 0x7d786e, seatInsert: 0x6a665d,
        headliner: 0xbab5ab, carpet: 0x2e2c28, doorCard: 0x8f8a80, glow: 0x9fd3ff,
        wheel: 'modern', shifter: 'auto', seats: 'standard', cluster: 'white', screen: 'blue', brand: 'FAMILIA', maxMph: 120, extras: ['grabHandles']
    },
    offroad: {
        dash: 0x2f2a22, dashTop: 0x221e18, trim: 0x55503f, accent: 0xd17a22, seat: 0x5b5340, seatInsert: 0x4a4434,
        headliner: 0x6a645a, carpet: 0x1e1b16, doorCard: 0x4a4536, glow: 0xffa040,
        wheel: 'truck', shifter: 'manual', seats: 'standard', cluster: 'white', screen: 'amber', brand: 'BULLDOG', maxMph: 100, extras: ['grabHandles', 'clutch']
    },
    micro: {
        dash: 0xe8e2d4, dashTop: 0xd0c8b8, trim: 0xf2b8c6, accent: 0xff7aa2, seat: 0xf0eadc, seatInsert: 0xff9ab8,
        headliner: 0xf2efe8, carpet: 0x3a3a3a, doorCard: 0xe0d8c8, glow: 0xff7aa2,
        wheel: 'modern', shifter: 'auto', seats: 'standard', cluster: 'city', screen: 'purple', brand: 'PIP RADIO', maxMph: 90, extras: ['colorPanel']
    },
    ev: {
        dash: 0xeceef0, dashTop: 0xd8dbde, trim: 0xffffff, accent: 0x2a6df4, seat: 0xf2f2f2, seatInsert: 0xe2e4e6,
        headliner: 0xdedede, carpet: 0x2a2c30, doorCard: 0xe8eaec, glow: 0x4ea8ff,
        wheel: 'modern', shifter: 'auto', seats: 'standard', cluster: 'ev', screen: 'white', brand: 'ION OS', maxMph: 160, extras: ['ambient']
    },
    hothatch: {
        dash: 0x121212, dashTop: 0x0b0b0b, trim: 0x232323, accent: 0xc81d25, seat: 0x1a1a1a, seatInsert: 0xa0161d,
        headliner: 0x1d1d1f, carpet: 0x0e0e0e, doorCard: 0x1a1a1a, glow: 0xff2a2a,
        wheel: 'sport', shifter: 'manual', seats: 'bucket', cluster: 'sport', screen: 'red', brand: 'VOLTA R', maxMph: 170, extras: ['clutch', 'carbon']
    },
    classic: {
        dash: 0x7fc8c0, dashTop: 0x6ab4ac, trim: 0xe8e8e8, accent: 0xd9dde2, seat: 0xf2e3c6, seatInsert: 0x7fc8c0,
        headliner: 0xf0ead8, carpet: 0x2f6f6a, doorCard: 0xe8dcc0, glow: 0xffd27a,
        wheel: 'classic', shifter: 'column', seats: 'standard', cluster: 'retro', screen: 'amber', brand: 'BELLAIRE', maxMph: 120, extras: ['brushed']
    },
    rally: {
        dash: 0x1b1b1b, dashTop: 0x121212, trim: 0x2a2a2a, accent: 0x1d4ed8, seat: 0x1a1a1a, seatInsert: 0x1d4ed8,
        headliner: 0x2a2a2a, carpet: 0x101010, doorCard: 0x202020, glow: 0xf2c200,
        wheel: 'sport', shifter: 'manual', seats: 'bucket', cluster: 'rally', screen: 'blue', brand: 'KAZE RALLY', maxMph: 160, extras: ['clutch', 'carbon', 'grabHandles']
    },
    gt: {
        dash: 0x2b1a12, dashTop: 0x1d110b, trim: 0x3a2a20, accent: 0xb8bcc2, seat: 0x6b2f1a, seatInsert: 0x7d3a22,
        headliner: 0x2a2420, carpet: 0x1e1612, doorCard: 0x5a2816, glow: 0xffd8a0,
        wheel: 'sport', shifter: 'auto', seats: 'bucket', cluster: 'luxury', screen: 'amber', brand: 'MARQUIS', maxMph: 200, extras: ['wood', 'brushed']
    },
    minitruck: {
        dash: 0x3a3d40, dashTop: 0x2a2c2f, trim: 0x5a5e62, accent: 0x8a9096, seat: 0x4a5a3a, seatInsert: 0x56663f,
        headliner: 0x8a867e, carpet: 0x2a2a2a, doorCard: 0x45494d, glow: 0x8fdc5a,
        wheel: 'truck', shifter: 'manual', seats: 'standard', cluster: 'modern', screen: 'green', brand: 'SCOUT', maxMph: 110, extras: ['clutch']
    },
    panelvan: {
        dash: 0x45484c, dashTop: 0x34373a, trim: 0x6a6e73, accent: 0xff8c1a, seat: 0x2f3236, seatInsert: 0x3a3d41,
        headliner: 0x9a9890, carpet: 0x1e1e1e, doorCard: 0x55595e, glow: 0xffb347,
        wheel: 'truck', shifter: 'column', seats: 'standard', cluster: 'amber', screen: 'amber', brand: 'HAULER', maxMph: 100, extras: ['clipboard', 'grabHandles']
    },
    lowrider: {
        dash: 0x5a1078, dashTop: 0x430c5a, trim: 0xe8e8e8, accent: 0xd9dde2, seat: 0x7a1fa2, seatInsert: 0x9a3fc2,
        headliner: 0x6a1a8a, carpet: 0x2a0a3a, doorCard: 0x7a1fa2, glow: 0xd060ff,
        wheel: 'classic', shifter: 'column', seats: 'standard', cluster: 'chrome', screen: 'purple', brand: 'BELLAIRE', maxMph: 120, extras: ['brushed', 'beads', 'ambient']
    },
    hearse: {
        dash: 0x101010, dashTop: 0x0a0a0a, trim: 0x1a1a1a, accent: 0x5a0f12, seat: 0x2a0a0c, seatInsert: 0x3a0e12,
        headliner: 0x1a1a1a, carpet: 0x0a0a0a, doorCard: 0x1c0a0b, glow: 0xb03040,
        wheel: 'modern', shifter: 'column', seats: 'standard', cluster: 'luxury', screen: 'red', brand: 'ETERNAL REST', maxMph: 110, extras: ['wood']
    },
    fastback: {
        dash: 0x101820, dashTop: 0x0a1016, trim: 0x22303c, accent: 0xb8bcc2, seat: 0x1c2a3a, seatInsert: 0x24384e,
        headliner: 0x141c24, carpet: 0x0e141a, doorCard: 0x1c2a3a, glow: 0x7fd3ff,
        wheel: 'classic', shifter: 'manual', seats: 'bucket', cluster: 'chrome', screen: 'blue', brand: 'STALLION 69', maxMph: 160, extras: ['gaugePod', 'clutch', 'brushed']
    },
    family: {
        dash: 0x2a2b2d, dashTop: 0x1c1d1f, trim: 0x5a5d61, accent: 0x9aa0a6, seat: 0x8a8f96, seatInsert: 0x7a7f86,
        headliner: 0xb0aca4, carpet: 0x252525, doorCard: 0x55585c, glow: 0x7fd3ff,
        wheel: 'modern', shifter: 'auto', seats: 'standard', cluster: 'modern', screen: 'blue', brand: 'MERIDIAN', maxMph: 130, extras: ['brushed']
    },
    fullsize: {
        dash: 0x2a1f18, dashTop: 0x1c1510, trim: 0x4a3a2c, accent: 0xc8ccd0, seat: 0x3a2a1e, seatInsert: 0x4a3626,
        headliner: 0xa8a094, carpet: 0x241c16, doorCard: 0x3a2c22, glow: 0xffb870,
        wheel: 'truck', shifter: 'column', seats: 'standard', cluster: 'white', screen: 'green', brand: 'GOLIATH', maxMph: 120, extras: ['wood', 'grabHandles', 'ambient']
    }
};

const _themeMats = new Map();
function themeMaterials(themeId) {
    if (_themeMats.has(themeId)) return _themeMats.get(themeId);
    const T = THEMES[themeId] || THEMES.modern;
    const std = (color, roughness = 0.8, metalness = 0.0, extra = {}) =>
        new THREE.MeshStandardMaterial(Object.assign({ color, roughness, metalness }, extra));
    const M = {
        dash: std(T.dash, 0.85),
        dashTop: std(T.dashTop, 0.95),
        trim: std(T.trim, 0.7),
        accent: std(T.accent, 0.3, T.accent > 0x888888 ? 0.8 : 0.2),
        piano: std(0x0b0b0c, 0.25, 0.1),
        chrome: std(0xb8bcc2, 0.25, 0.9),
        seat: std(T.seat, 0.95),
        seatInsert: std(T.seatInsert, 0.95),
        headliner: std(T.headliner, 0.95),
        carpet: std(T.carpet, 1.0),
        doorCard: std(T.doorCard, 0.85),
        speaker: std(0x0e0e0f, 0.9),
        vent: std(0x0a0a0a, 0.6),
        wheel: std(0x121212, 0.6),
        wood: std(0x5a3418, 0.45, 0.05),
        carbon: std(0x1c1d20, 0.3, 0.6),
        skin: std(ARM_LOOK.skin, 0.75),
        sleeve: std(ARM_LOOK.sleeve, 0.95),
        tee: (() => { const m = std(0xffffff, 0.95), t = tieDyeTexture(); if (t) m.map = t; else m.color.setHex(ARM_LOOK.sleeve); return m; })(),
        belt: std(0x1e1f22, 0.9),
        mirror: std(0xcfd8de, 0.05, 1.0),
        red: new THREE.MeshBasicMaterial({ color: 0xc81e1e }),
        glow: new THREE.MeshBasicMaterial({ color: T.glow }),
        needle: new THREE.MeshBasicMaterial({ color: 0xff3b1f })
    };
    _themeMats.set(themeId, M);
    return M;
}

// Interior geometry helpers. Every box gets its own geometry (interiors are built once per car)
function box(parent, mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0, name = '') {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    if (name) m.name = name;
    parent.add(m);
    return m;
}

function cyl(parent, mat, rt, rb, h, x, y, z, rx = 0, ry = 0, rz = 0, seg = 16) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    parent.add(m);
    return m;
}

/** Box running from a to b ([x, y, z]) with a w x d cross-section. */
function beam(parent, mat, a, b, w, d = w) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, A.distanceTo(B), d), mat);
    m.position.addVectors(A, B).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.sub(A).normalize());
    parent.add(m);
    return m;
}

// ================================================================================================
// Instrument cluster and infotainment screen
// ================================================================================================

/** A bullet hole in a screen's glass: a dark hole, a ring of crazing and long cracks running off it. */
function drawBulletCracks(g, w, h, seed) {
    let s = seed;
    const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const cx = w * (0.3 + r() * 0.4), cy = h * (0.3 + r() * 0.4), R = Math.min(w, h);
    g.strokeStyle = 'rgba(220,230,240,0.75)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 14; i++) {
        let a = r() * Math.PI * 2, x = cx, y = cy;
        g.beginPath();
        g.moveTo(x, y);
        const n = 3 + (r() * 4) | 0;
        for (let k = 0; k < n; k++) {
            a += (r() - 0.5) * 0.7;
            const L = R * (0.06 + r() * 0.18);
            x += Math.cos(a) * L; y += Math.sin(a) * L;
            g.lineTo(x, y);
        }
        g.stroke();
    }
    for (const rad of [R * 0.05, R * 0.09]) {
        g.beginPath();
        for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI * 2; const q = rad * (0.8 + r() * 0.4); i ? g.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q) : g.moveTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); }
        g.stroke();
    }
    g.fillStyle = '#000';
    g.beginPath(); g.arc(cx, cy, R * 0.022, 0, Math.PI * 2); g.fill();
}

/** Dial faces (speedometer left, tachometer right) with a gear indicator between them. */
class Cluster {
    constructor(theme, engine, modelName) {
        this.style = CLUSTER_STYLES[theme.cluster] || CLUSTER_STYLES.modern;
        this.maxMph = theme.maxMph;
        this.maxRpm = Math.ceil((engine.redline + 900) / 1000) * 1000;
        this.redline = engine.redline;
        this.modelName = modelName;
        this.canvas = document.createElement('canvas');
        this.canvas.width = 512;
        this.canvas.height = 200;
        this.ctx = this.canvas.getContext('2d');
        this.bg = this._drawBackground();
        this.texture = new THREE.CanvasTexture(this.canvas);
        this.texture.colorSpace = THREE.SRGBColorSpace;
        this.lastKey = '';
        this.draw('P');
    }

    _drawBackground() {
        const S = this.style;
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 200;
        const g = c.getContext('2d');
        g.fillStyle = S.bg;
        g.fillRect(0, 0, 512, 200);
        const dial = (cx, cy, r, max, step, label, redFrom, div) => {
            g.fillStyle = S.face;
            g.beginPath();
            g.arc(cx, cy, r + 6, 0, Math.PI * 2);
            g.fill();
            g.strokeStyle = S.ring;
            g.lineWidth = S.ringWidth || 3;
            g.stroke();
            const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
            if (redFrom !== null) {
                g.strokeStyle = S.red;
                g.lineWidth = 6;
                g.beginPath();
                g.arc(cx, cy, r * 0.93, a0 + (redFrom / max) * (a1 - a0), a1);
                g.stroke();
            }
            for (let v = 0; v <= max + 1e-6; v += step / 2) {
                const major = Math.abs(v % step) < 1e-6;
                const a = a0 + (v / max) * (a1 - a0);
                g.strokeStyle = redFrom !== null && v >= redFrom ? S.red : S.tick;
                g.lineWidth = major ? 3 : 1.5;
                g.beginPath();
                g.moveTo(cx + Math.cos(a) * r * (major ? 0.8 : 0.88), cy + Math.sin(a) * r * (major ? 0.8 : 0.88));
                g.lineTo(cx + Math.cos(a) * r * 0.97, cy + Math.sin(a) * r * 0.97);
                g.stroke();
                if (major) {
                    g.fillStyle = S.num;
                    g.font = 'bold 15px Arial';
                    g.textAlign = 'center';
                    g.textBaseline = 'middle';
                    g.fillText(String(Math.round(v / div)), cx + Math.cos(a) * r * 0.64, cy + Math.sin(a) * r * 0.64);
                }
            }
            g.fillStyle = S.label;
            g.font = '13px Arial';
            g.textAlign = 'center';
            g.fillText(label, cx, cy + r * 0.45);
        };
        const speedStep = this.maxMph > 150 ? 20 : this.maxMph > 120 ? 20 : 10;
        dial(128, 100, 88, this.maxMph, speedStep, 'MPH', null, 1);
        dial(384, 100, 88, this.maxRpm, 1000, 'x1000 r/min', Math.floor(this.redline / 500) * 500, 1000);
        g.fillStyle = S.infoColor;
        g.font = 'bold 14px Arial';
        g.textAlign = 'center';
        g.fillText(S.info, 256, 30);
        g.fillStyle = S.label;
        g.font = '10px Arial';
        g.fillText(this.modelName.toUpperCase(), 256, 192);
        return c;
    }

    /** `trip`: { left, right, high, cruise (mph or 0), odo (miles), temp (deg F), abs } */
    draw(gear, beltLamp = false, broken = false, trip = null) {
        const key = broken ? 'broken' : gear + (beltLamp ? '+belt' : '') + (trip ? `${+trip.left}${+trip.right}${+trip.high}${+trip.abs}|${trip.cruise}|${trip.odo.toFixed(1)}|${trip.temp}` : '');
        if (key === this.lastKey) return;
        this.lastKey = key;
        const g = this.ctx;
        g.drawImage(this.bg, 0, 0);
        if (broken) {
            // shot (game.html shootDash): dead, dark, a bullet hole in the glass
            g.fillStyle = 'rgba(0,0,0,0.72)';
            g.fillRect(0, 0, 512, 200);
            drawBulletCracks(g, 512, 200, 7);
            this.texture.needsUpdate = true;
            return;
        }
        if (beltLamp) {
            // Seatbelt warning lamp: a seated person with the belt across them
            g.strokeStyle = g.fillStyle = '#ff3b30';
            g.lineWidth = 4;
            g.lineCap = 'round';
            g.beginPath();
            g.arc(250, 72, 7, 0, Math.PI * 2);
            g.fill();
            g.beginPath();
            g.moveTo(248, 84); g.lineTo(246, 110); g.lineTo(268, 112); g.lineTo(270, 128);
            g.moveTo(240, 86); g.lineTo(262, 108);
            g.stroke();
        }
        if (trip) {
            // turn signals, high beams, what it's holding, the miles on it and the cold outside (between the dials, where the
            // rim doesn't hide them; the belt lamp takes the middle while it's on)
            const arrow = (x, d) => { const P = [[11, 0], [-1, -9], [-1, -3.5], [-10, -3.5], [-10, 3.5], [-1, 3.5], [-1, 9]]; g.beginPath(); for (const [u, w] of P) g.lineTo(x + d * u, 78 + w); g.closePath(); g.fill(); };
            g.fillStyle = '#35e06a';
            if (trip.left) arrow(231, -1);
            if (trip.right) arrow(281, 1);
            if (trip.high) {
                g.fillStyle = g.strokeStyle = '#4d96ff';
                g.lineWidth = 2;
                g.beginPath(); g.arc(282, 101, 7, -Math.PI / 2, Math.PI / 2); g.closePath(); g.fill();
                for (const y of [95, 99, 103, 107]) { g.beginPath(); g.moveTo(270, y); g.lineTo(279, y); g.stroke(); }
            }
            g.textAlign = 'center'; g.textBaseline = 'middle';
            if (trip.abs) { g.fillStyle = '#ffb02e'; g.font = 'bold 11px Arial'; g.fillText('ABS', 232, 101); }
            if (!beltLamp) {
                g.fillStyle = this.style.label;
                g.font = 'bold 13px Arial';
                g.fillText(`${trip.temp}\u00B0`, 257, 80);
                if (trip.cruise) { g.fillStyle = '#35e06a'; g.fillText('SET ' + trip.cruise, 256, 121); }
                else { g.fillStyle = '#d9dde0'; g.font = '12px monospace'; g.fillText(trip.odo.toFixed(1), 256, 121); }
            }
        }
        g.fillStyle = '#000000';
        g.fillRect(232, 150, 48, 30);
        g.fillStyle = gear === 'R' ? '#ff3b30' : this.style.label;
        g.font = 'bold 24px Arial';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(gear, 256, 166);
        this.texture.needsUpdate = true;
    }
}

// Touch buttons along the bottom of the screen, in canvas pixels (canvas is 256 x 160)
export const SCREEN_BUTTONS = Object.freeze([
    { id: 'rewind', x0: 14, x1: 82 },
    { id: 'playpause', x0: 94, x1: 162 },
    { id: 'skip', x0: 174, x1: 242 }
]);
const BUTTON_Y0 = 108, BUTTON_Y1 = 150;

/** Infotainment screen: radio track, clock, and rewind / play-pause / skip touch buttons. */
class InfoScreen {
    constructor(style = SCREEN_STYLES.blue, brand = 'KAJ RADIO') {
        this.style = style;
        this.brand = brand;
        this.canvas = document.createElement('canvas');
        this.canvas.width = 256;
        this.canvas.height = 160;
        this.ctx = this.canvas.getContext('2d');
        this.texture = new THREE.CanvasTexture(this.canvas);
        this.texture.colorSpace = THREE.SRGBColorSpace;
        this.lastKey = '';
        this.draw('', false, -1, -1);
    }

    draw(title, playing, hover = -1, pressed = -1, broken = false) {
        if (broken) {
            if (this.lastKey === 'broken') return;
            this.lastKey = 'broken';
            const g = this.ctx;
            g.fillStyle = '#050506';
            g.fillRect(0, 0, 256, 160);
            drawBulletCracks(g, 256, 160, 3);
            this.texture.needsUpdate = true;
            return;
        }
        const now = new Date();
        const clock = `${((now.getHours() + 11) % 12) + 1}:${String(now.getMinutes()).padStart(2, '0')}`;
        const key = `${title}|${playing}|${clock}|${hover}|${pressed}|${playing ? now.getSeconds() : 0}`;
        if (key === this.lastKey) return;
        this.lastKey = key;
        const S = this.style;
        const g = this.ctx;
        const grd = g.createLinearGradient(0, 0, 0, 160);
        grd.addColorStop(0, S.top);
        grd.addColorStop(1, S.bottom);
        g.fillStyle = grd;
        g.fillRect(0, 0, 256, 160);
        g.fillStyle = S.text;
        g.font = '14px Arial';
        g.textAlign = 'right';
        g.fillText(clock, 246, 20);
        g.textAlign = 'left';
        g.fillText(this.brand, 10, 20);
        g.fillStyle = playing ? S.title : S.dim;
        g.font = 'bold 18px Arial';
        const text = title || 'Radio off';
        g.fillText(text.length > 22 ? text.slice(0, 21) + '…' : text, 10, 62);
        g.fillStyle = S.bar;
        g.fillRect(10, 82, 236, 3);
        g.fillStyle = S.accent;
        g.fillRect(10, 82, playing ? 236 * ((now.getSeconds() % 60) / 60) : 0, 3);

        // Buttons
        SCREEN_BUTTONS.forEach((btn, i) => {
            const w = btn.x1 - btn.x0, h = BUTTON_Y1 - BUTTON_Y0;
            g.fillStyle = i === pressed ? S.btnPress : i === hover ? S.btnHover : S.btn;
            g.fillRect(btn.x0, BUTTON_Y0, w, h);
            g.strokeStyle = i === hover ? '#ffffff' : S.edge;
            g.lineWidth = 2;
            g.strokeRect(btn.x0 + 1, BUTTON_Y0 + 1, w - 2, h - 2);
            g.fillStyle = '#ffffff';
            const cx = (btn.x0 + btn.x1) / 2, cy = (BUTTON_Y0 + BUTTON_Y1) / 2;
            const tri = (x, dir) => {
                g.beginPath();
                g.moveTo(x, cy - 9);
                g.lineTo(x + dir * 13, cy);
                g.lineTo(x, cy + 9);
                g.closePath();
                g.fill();
            };
            if (btn.id === 'rewind') {
                g.fillRect(cx - 14, cy - 9, 3, 18);
                tri(cx + 1, -1);
                tri(cx + 13, -1);
            } else if (btn.id === 'skip') {
                tri(cx - 13, 1);
                tri(cx - 1, 1);
                g.fillRect(cx + 11, cy - 9, 3, 18);
            } else if (playing) {
                g.fillRect(cx - 8, cy - 10, 5, 20);
                g.fillRect(cx + 3, cy - 10, 5, 20);
            } else {
                tri(cx - 5, 1);
            }
        });
        this.texture.needsUpdate = true;
    }
}

/** Red LED taxi meter: the fare runs up with the distance driven. */
class TaxiMeter {
    constructor() {
        this.canvas = document.createElement('canvas');
        this.canvas.width = 128;
        this.canvas.height = 48;
        this.ctx = this.canvas.getContext('2d');
        this.texture = new THREE.CanvasTexture(this.canvas);
        this.texture.colorSpace = THREE.SRGBColorSpace;
        this.metres = 0;
        this.shown = -1;
        this.draw();
    }

    add(metres) {
        this.metres += metres;
        this.draw();
    }

    draw() {
        // $3.00 flag fall plus $0.50 every 200 m
        const cents = 300 + Math.floor(this.metres / 200) * 50;
        if (cents === this.shown) return;
        this.shown = cents;
        const g = this.ctx;
        g.fillStyle = '#120202';
        g.fillRect(0, 0, 128, 48);
        g.fillStyle = '#ff2a1a';
        g.font = 'bold 26px monospace';
        g.textAlign = 'right';
        g.textBaseline = 'middle';
        g.fillText(`$${(cents / 100).toFixed(2)}`, 122, 28);
        g.font = '9px Arial';
        g.textAlign = 'left';
        g.fillText('FARE', 6, 10);
        this.texture.needsUpdate = true;
    }
}

const _v1 = new THREE.Vector3();
const _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _q4 = new THREE.Quaternion();
const _zAxis = new THREE.Vector3(0, 0, 1);
const _v2 = new THREE.Vector3();
const _s = new THREE.Vector3(), _h = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Vector3();
const _pull = new THREE.Vector3();   // (where the elbow is pulled towards: _solveArm)
const _wrapInv = new THREE.Matrix4(), _wp = new THREE.Vector3(), _wt = new THREE.Vector3();   // (_solveGrip)
// where the rim's centre line sits in the hand (its canonical frame: palm -y, fingers -z): under the palm, just behind the knuckles
const RIM_IN_HAND = new THREE.Vector3(0, -0.034, -0.05);
const _ax = new THREE.Vector3(), _ay = new THREE.Vector3(), _az = new THREE.Vector3(), _aw = new THREE.Vector3(), _av = new THREE.Vector3(), _mb = new THREE.Matrix4();
// the rim hand (_handFrame): where the elbow hangs from the shoulder (interior space, x towards the hand's own side),
// which the wrist points back at, and how far the rim crosses the palm off square to the forearm
const ELBOW_HANG = new THREE.Vector3(0.07, -0.3, -0.06);
const GRIP_DIAG = 0.55;
// a hand resting on the thigh, from the eye (x towards its own side)
const REST_AT = new THREE.Vector3(0.17, -0.56, -0.3);
const _rp = new THREE.Vector3(), _sp = new THREE.Vector3(), _rq = new THREE.Quaternion(), _sq = new THREE.Quaternion(), _re = new THREE.Euler();
const _foreEnd = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);
const _fa = [0, 0, 0], _pa = [0, 0, 0];
const _rimUp = new THREE.Vector3(0, 0.5, -0.87);

/**
 * Interior for one car. Built once per vehicle and reused whenever the player gets back in.
 */
export class CarInterior {
    constructor(vehicle) {
        this.vehicle = vehicle;
        this.model = getCarModel(vehicle.model || 'civic');
        this.themeId = THEMES[this.model.interior] ? this.model.interior : 'modern';
        this.theme = THEMES[this.themeId];
        this.shape = cabinShape(this.model);
        this.eye = this.shape.eye;
        const root = new THREE.Group();
        root.name = 'civic_interior';
        this.root = root;
        this._build();
        this._mergeStatic(root);
        if (this.doorTrim) this._mergeStatic(this.doorTrim);
        for (const group of [root, this.doorTrim]) {
            if (!group) continue;
            group.traverse((o) => {
                if (o.isMesh) {
                    o.castShadow = false;
                    o.receiveShadow = true;
                }
            });
        }
        vehicle.mesh.add(root);
        this.cockpitActive = false;
        this.cabinExposed = false;
        this.setOccupied(false);
        this.updateVisibility();
    }

    /**
     * Merges the fixed parts of the cabin (dash, seats, trim, pillars...) into one mesh per
     * material: a hundred-odd boxes become a handful of draw calls. Parts that move or are picked
     * (gauges, screen, steering wheel, arms, textured faces) stay as they are.
     */
    _mergeStatic(group) {
        const keep = new Set([this.cluster, this.screenMesh]);
        for (const arm of [this.armL, this.armR]) if (arm) keep.add(arm.fore).add(arm.upper).add(arm.upper.userData.elbow);
        const byMat = new Map();
        for (const o of group.children) {
            if (!o.isMesh || keep.has(o) || o.children.length || !o.material || o.material.map) continue;
            if (!byMat.has(o.material)) byMat.set(o.material, []);
            byMat.get(o.material).push(o);
        }
        for (const [mat, list] of byMat) {
            if (list.length < 2) continue;
            const geos = list.map((o) => {
                o.updateMatrix();
                return o.geometry.clone().applyMatrix4(o.matrix);
            });
            const merged = new THREE.Mesh(mergeGeometries(geos), mat);
            merged.name = 'interior_static';
            for (const o of list) {
                group.remove(o);
                o.geometry.dispose();
            }
            group.add(merged);
        }
    }

    /** The glass is see-through, so the cabin always shows; the car's plain seats give way to it. */
    updateVisibility() {
        this.root.visible = true;
        const plain = this.vehicle.mesh.getObjectByName('cabin_furniture');
        if (plain) plain.visible = false;
    }

    _build() {
        const M = themeMaterials(this.themeId);
        const T = this.theme;
        const S = this.shape;
        const R = this.root;
        const extras = new Set(T.extras);
        if (this.vehicle.isPolice) extras.add('policeGear');
        else extras.delete('policeGear');

        // The layout below is the Civic's (cabin floor 0.36, driver's seat at z -0.02), moved to this
        // cabin: heights follow the floor, depths follow the driver's seat, widths the cabin
        const dy = S.floor - 0.36;
        const Y = (y) => y + dy;
        const Z = (z) => z + S.seatZ + 0.02;
        const sx = S.halfW / 0.95;
        const X = (x) => x * sx;
        const hw = S.halfW;
        const F = S.front, RR = S.rear;
        const ex = this.eye.x;
        // Keeps dash items behind the (raked) windshield
        const fz = (z, y, m = 0.03) => Math.max(z, S.frontGlassZ(y) + m);

        // ---------- Floor, firewall, sills ----------
        const cabinLen = RR - F;
        box(R, M.carpet, 2 * hw - 0.1, 0.04, cabinLen - 0.1, 0, S.floor, (F + RR) / 2);
        box(R, M.carpet, 2 * hw - 0.1, 0.5, 0.05, 0, Y(0.6), F + 0.12, -0.5);       // firewall / footwell
        for (const s of [-1, 1]) box(R, M.trim, 0.12, 0.12, cabinLen - 0.1, s * (hw - 0.07), Y(0.42), (F + RR) / 2); // sills

        // ---------- Dashboard ----------
        const dashBack = Z(-0.87);
        const padFront = S.frontGlassZ(Y(0.95)) + 0.02;
        const padDepth = Math.max(0.12, dashBack - padFront);
        box(R, M.dashTop, 2 * hw - 0.04, 0.06, padDepth, 0, Y(0.95), dashBack - padDepth / 2, 0.08);   // dash top pad
        box(R, M.dash, 2 * hw - 0.04, 0.26, 0.18, 0, Y(0.82), Z(-0.92));                                 // dash face
        const lowFront = F + 0.08;
        const lowDepth = Math.max(0.2, Z(-0.92) - lowFront);
        box(R, M.dash, 2 * hw - 0.04, 0.12, lowDepth, 0, Y(0.7), Z(-0.92) - lowDepth / 2);               // lower dash
        const stripMat = extras.has('wood') ? M.wood : extras.has('carbon') ? M.carbon : extras.has('brushed') ? M.chrome : M.piano;
        box(R, stripMat, X(1.5), 0.025, 0.012, X(0.15), Y(0.9), Z(-0.83));                            // trim strip
        if (extras.has('wood') || extras.has('carbon') || extras.has('colorPanel')) {
            box(R, extras.has('colorPanel') ? M.accent : stripMat, X(0.7), 0.06, 0.012, X(0.48), Y(0.86), Z(-0.828));  // passenger trim panel
        }
        // Instrument binnacle and cluster
        const binZ = fz(Z(-0.95), Y(1.09), 0.12);
        box(R, M.dashTop, 0.52, 0.05, 0.22, ex, Y(1.07), binZ, -0.25);                                   // hood over gauges
        box(R, M.dash, 0.04, 0.14, 0.18, ex - 0.24, Y(0.99), binZ);
        box(R, M.dash, 0.04, 0.14, 0.18, ex + 0.24, Y(0.99), binZ);
        this.clusterTex = new Cluster(T, this.model.engine, this.model.name);
        const cluster = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.17), new THREE.MeshBasicMaterial({ map: this.clusterTex.texture }));
        cluster.position.set(ex, Y(1.0), binZ - 0.04);
        cluster.rotation.x = -0.12;
        R.add(cluster);
        this.cluster = cluster;
        // Needles pivot at each dial centre (dial centres sit at 25% / 75% across the face)
        const needleGeo = new THREE.BoxGeometry(0.004, 0.064, 0.002);
        needleGeo.translate(0, 0.028, 0.002);
        const mkNeedle = (u) => {
            const pivot = new THREE.Group();
            pivot.position.set((u - 0.5) * 0.44, 0.005, 0.002);
            pivot.add(new THREE.Mesh(needleGeo, M.needle));
            const cap = new THREE.Mesh(new THREE.CircleGeometry(0.008, 12), M.trim);
            cap.position.z = 0.004;
            pivot.add(cap);
            cluster.add(pivot);
            return pivot;
        };
        this.speedNeedle = mkNeedle(0.25);
        this.tachNeedle = mkNeedle(0.75);

        // Vents (driver side, centre pair, passenger side)
        const vent = (x, w) => {
            box(R, M.vent, w, 0.07, 0.03, x, Y(0.85), Z(-0.83));
            for (let i = 0; i < 4; i++) box(R, M.trim, w - 0.01, 0.006, 0.035, x, Y(0.825 + i * 0.016), Z(-0.82));
        };
        vent(X(-0.82), 0.12);
        vent(-0.08, 0.1);
        vent(0.08, 0.1);
        vent(X(0.82), 0.12);
        // Centre stack with infotainment screen, hazard button and climate knobs
        box(R, M.dash, 0.38, 0.36, 0.12, 0, Y(0.72), Z(-0.86), -0.12);
        // The screen stands proud of the dash: any lower and the dash top hides its button row
        this.screen = new InfoScreen(SCREEN_STYLES[T.screen] || SCREEN_STYLES.blue, T.brand);
        const screenZ = fz(Z(-0.85), Y(1.17), 0.05);
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.1875), new THREE.MeshBasicMaterial({ map: this.screen.texture }));
        screen.name = 'infotainment_screen';
        screen.position.set(0, Y(1.07), screenZ);
        screen.rotation.x = -0.18;
        R.add(screen);
        this.screenMesh = screen;
        this.hoverButton = -1;
        this.pressedButton = -1;
        this._pressTimer = 0;
        box(R, M.piano, 0.33, 0.21, 0.015, 0, Y(1.07), screenZ - 0.01, -0.18);                          // screen bezel
        box(R, M.red, 0.03, 0.02, 0.01, 0, Y(0.84), Z(-0.795));                                          // hazard button
        for (const kx of [-0.09, 0.09]) cyl(R, M.chrome, 0.022, 0.022, 0.025, kx, Y(0.74), Z(-0.79), Math.PI / 2 - 0.12);
        box(R, M.piano, 0.22, 0.03, 0.01, 0, Y(0.66), Z(-0.79), -0.12);                                 // climate display strip
        // Glovebox outline and passenger dash
        box(R, M.trim, 0.42, 0.005, 0.01, X(0.48), Y(0.79), Z(-0.83));
        box(R, M.trim, 0.005, 0.12, 0.01, X(0.27), Y(0.73), Z(-0.83));
        box(R, M.trim, 0.005, 0.12, 0.01, X(0.69), Y(0.73), Z(-0.83));

        // ---------- Steering column and wheel ----------
        cyl(R, M.trim, 0.045, 0.06, 0.3, ex, Y(0.87), Z(-0.82), Math.PI / 2 - 0.42);
        const wheelMount = new THREE.Group();
        wheelMount.position.set(ex, Y(0.92), Z(-0.64));
        wheelMount.rotation.x = -0.42; // top of the wheel leans away from the driver
        R.add(wheelMount);
        const wheel = new THREE.Group();
        wheel.name = 'steering_wheel';
        wheelMount.add(wheel);
        this.wheelR = this._buildSteeringWheel(wheel, T.wheel, M);
        this.wheel = wheel;
        this.wheelMount = wheelMount;
        // the rim's thickness (its tube radius), for the fingers to close round (_solveGrip)
        this.rimTube = 0.02;
        wheel.traverse((o) => {
            const P = o.geometry && o.geometry.type === 'TorusGeometry' && o.geometry.parameters;
            if (P && Math.abs(P.radius - this.wheelR) < 0.002) this.rimTube = P.tube;
        });
        // Hands grip at roughly 10 and 2 o'clock; they ride on the rim as the wheel turns
        const gr = this.wheelR;
        this.gripL = new THREE.Object3D();
        this.gripL.position.set(-Math.sin(1.0) * gr, Math.cos(1.0) * gr, 0.0);
        this.gripR = new THREE.Object3D();
        this.gripR.position.set(Math.sin(1.0) * gr, Math.cos(1.0) * gr, 0.0);
        wheelMount.add(this.gripL, this.gripR);
        // what the hands are doing on the rim: holding, going hand over hand, letting it slide back (steeringHands.js)
        this.hands = new SteeringHands();
        if (T.shifter === 'column') {
            // Column shifter stalk on the right of the column
            const stalk = beam(R, M.trim, [ex + 0.05, Y(0.88), Z(-0.74)], [ex + 0.2, Y(0.84), Z(-0.68)], 0.018);
            stalk.name = 'column_shifter';
            box(R, M.piano, 0.04, 0.03, 0.03, ex + 0.21, Y(0.84), Z(-0.68));
        }

        // Driver's arms (hand on the grip, forearm + upper arm back to the shoulder)
        const arm = (side) => {
            const g = new THREE.Group();
            // Kaj's hand (vmArms.js) round the rim, the wrist straight: _aimHand turns it along the forearm every frame
            const hand = buildArm({ side, forearm: false });
            hand.root.scale.setScalar(1.08);
            hand.setPose(RIM_POSE);
            g.add(hand.root);
            // where the sleeve meets the hand (in g's space): the forearm tube ends there (set by _aimHand)
            g.userData.wrist = new THREE.Vector3(0, 0, 0.065);
            g.userData.handZ = new THREE.Vector3(0, 0, 1);
            g.userData.foreDir = new THREE.Vector3(0, 0, 1);
            // tapered sleeves (the +z end, the elbow / wrist, is the thin one) and a ball at the elbow
            const tube = (rTip, rBase) => new THREE.Mesh(new THREE.CylinderGeometry(rTip, rBase, 1, 10).rotateX(Math.PI / 2), M.sleeve);
            // (Kaj's in a T-shirt: bare forearms and elbows, the tie-dye sleeve over the upper arm)
            const fore = tube(0.03, 0.04);
            fore.material = M.skin;
            const upper = tube(0.046, 0.056);
            upper.material = M.tee;
            const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.041, 12, 10), M.skin);
            upper.userData.elbow = elbow;
            // where the shoulder is (set by _solveArm; the hand editor's handle sits on it)
            const shoulder = new THREE.Object3D();
            R.add(g, fore, upper, elbow, shoulder);
            // (crash dents leave the driver's arms alone: carCrash.js _dent)
            g.userData.noDent = fore.userData.noDent = upper.userData.noDent = elbow.userData.noDent = true;
            // Pointing (index finger out, fingertip 5 cm ahead of the group), used when reaching for the screen
            const point = new THREE.Group();
            const pointer = buildArm({ side, forearm: false });
            pointer.setPose(HAND_POSES.point);
            pointer.root.position.z = 0.097;
            point.userData.arm = pointer;
            point.userData.pose = 'point';
            point.add(pointer.root);
            point.userData.wrist = new THREE.Vector3(0, 0, 0.097 + 0.065);
            point.visible = false;
            point.userData.noDent = true;
            R.add(point);
            return { side, hand: g, arm: hand, fore, upper, elbow, shoulder, point, pose: -1 };
        };
        this.armL = arm(-1);
        this.armR = arm(1);

        // ---------- Pedals ----------
        const pz = (z) => Math.max(Z(z), F + 0.1);
        box(R, M.chrome, 0.07, 0.11, 0.02, ex + 0.12, Y(0.47), pz(-1.2), -0.5);                          // accelerator
        box(R, M.trim, 0.11, 0.08, 0.02, ex - 0.04, Y(0.5), pz(-1.18), -0.5);                            // brake
        if (extras.has('clutch')) box(R, M.trim, 0.09, 0.08, 0.02, ex - 0.2, Y(0.5), pz(-1.18), -0.5);    // clutch

        // ---------- Centre console ----------
        box(R, M.trim, 0.26, 0.22, 0.9, 0, Y(0.52), Z(-0.32));
        box(R, M.dash, 0.24, 0.03, 0.88, 0, Y(0.64), Z(-0.32));
        this._buildShifter(T.shifter, M, Y, Z);
        if (T.shifter !== 'column') {
            // handbrake lever, hinged at its front end: the right hand pulls it up while the handbrake is on
            const lever = new THREE.Group();
            lever.name = 'handbrake_lever';
            lever.position.set(0.0, Y(0.663), Z(-0.29));
            lever.rotation.x = -0.25;
            box(lever, M.trim, 0.045, 0.035, 0.22, 0, 0, 0.11);
            box(lever, M.red, 0.012, 0.012, 0.012, 0, 0.022, 0.2);                                       // release button
            const grip = new THREE.Object3D();
            grip.position.set(0, 0.03, 0.17);
            lever.add(grip);
            R.add(lever);
            this.handbrake = { lever, grip, rest: -0.25, pulled: -0.72, k: 0 };
        }
        // Ignition barrel in the dash just right of the wheel (where you can see it past the rim); the key goes in
        // the first time the engine's started
        {
            const ign = new THREE.Group();
            ign.name = 'ignition';
            ign.position.set(ex + 0.3, Y(0.795), Z(-0.8));
            ign.rotation.set(-0.12, -0.45, 0);           // its +z faces the driver
            const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.021, 0.012, 18), M.chrome);
            bezel.rotation.x = Math.PI / 2;
            ign.add(bezel);
            const slot = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.012, 0.002), M.piano);
            slot.position.z = 0.007;
            ign.add(slot);
            // the key turns round its own length (+z); `turn` 0 off, ON, START
            const key = new THREE.Group();
            key.name = 'ignition_key';
            const blade = new THREE.Mesh(new THREE.BoxGeometry(0.0025, 0.007, 0.03), M.chrome);
            blade.position.z = -0.008;
            const head = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.032, 0.006), M.piano);
            head.position.z = 0.012;
            const ring = new THREE.Mesh(new THREE.TorusGeometry(0.008, 0.0015, 6, 14), M.chrome);
            ring.position.set(0, -0.02, 0.012);
            const fobPivot = new THREE.Group();          // the fob swings on the ring
            fobPivot.position.set(0, -0.026, 0.012);
            const fob = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.045, 0.012), M.piano);
            fob.position.y = -0.024;
            const fobBtn = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.008, 0.003), M.red);
            fobBtn.position.set(0, -0.016, 0.007);
            fobPivot.add(fob, fobBtn);
            key.add(blade, head, ring, fobPivot);
            key.visible = false;
            ign.add(key);
            R.add(ign);
            this.ignition = { ign, key, fobPivot, inserted: false, turn: 0, out: 0.05, swing: 0, swingVel: 0, job: null };
        }
        for (const cz of [0.08, 0.2]) cyl(R, M.piano, 0.038, 0.034, 0.01, 0.0, Y(0.655), Z(cz));          // cupholders
        box(R, M.seat, 0.24, 0.08, 0.3, 0, Y(0.7), Z(0.22));                                              // armrest

        // ---------- Seats ----------
        this._buildSeat(ex, S.seatZ, T.seats, M, Y);
        this._buildSeat(-ex, S.seatZ, T.seats, M, Y);
        // Rear bench, if the roof line leaves room for heads behind the front seats
        let rearZ = null;
        if (S.rearSeats) {
            rearZ = Math.min(S.seatZ + 0.75, S.rearGlassZ(Y(1.31)) - 0.25);
            if (rearZ < S.seatZ + 0.5) rearZ = null;
        }
        if (rearZ !== null) {
            const bw = X(1.6);
            box(R, M.seat, bw, 0.13, 0.38, 0, Y(0.58), rearZ);                                           // cushion
            box(R, M.seatInsert, bw - 0.04, 0.02, 0.3, 0, Y(0.655), rearZ - 0.02);
            box(R, M.seat, bw, 0.6, 0.1, 0, Y(0.94), rearZ + 0.2, 0.12);                                  // back
            for (const hx of [-0.55, 0, 0.55]) box(R, M.seat, 0.26, 0.14, 0.08, X(hx), Y(1.28), rearZ + 0.23, 0.12); // headrests
            // Cargo floor / parcel shelf behind the bench
            const cargo = RR - (rearZ + 0.3);
            if (cargo > 0.15) box(R, M.carpet, 2 * hw - 0.12, 0.03, cargo - 0.05, 0, Y(0.62), rearZ + 0.3 + cargo / 2);
        } else {
            // Two-seater: parcel shelf behind the seats
            const z0 = S.seatZ + 0.42;
            if (RR - z0 > 0.1) box(R, M.carpet, 2 * hw - 0.12, 0.03, RR - z0 - 0.05, 0, Y(0.72), (z0 + RR) / 2);
        }
        // Seat belts (B-pillar anchor diagonally across the seats)
        box(R, M.belt, 0.05, 0.75, 0.01, X(-0.62), Y(1.0), Z(0.24), 0, 0, -0.55);
        box(R, M.belt, 0.05, 0.75, 0.01, X(0.62), Y(1.0), Z(0.24), 0, 0, 0.55);

        // ---------- Door cards ----------
        const frontDoor0 = Math.max(F + 0.25, Z(-1.15));
        const frontDoor1 = S.bPillar - 0.04;
        const rearDoor1 = rearZ !== null ? Math.min(RR - 0.08, rearZ + 0.3) : RR - 0.08;
        // The driver's door card hangs on the door, so it swings open with it
        const pivot = this.vehicle.leftDoorPivot;
        if (pivot) {
            this.doorTrim = new THREE.Group();
            this.doorTrim.name = 'driver_door_trim';
            this.doorTrim.position.copy(pivot.position).negate();
            pivot.add(this.doorTrim);
        }
        for (const s of [-1, 1]) {
            const D = s < 0 && this.doorTrim ? this.doorTrim : R;
            const x = s * (hw - 0.03);
            const len = frontDoor1 - frontDoor0;
            const zc = (frontDoor0 + frontDoor1) / 2;
            box(D, M.doorCard, 0.05, 0.5, len, x, Y(0.66), zc);
            box(D, M.trim, 0.1, 0.05, Math.min(0.5, len * 0.45), x - s * 0.03, Y(0.79), Z(-0.42));      // armrest
            box(D, M.dashTop, 0.06, 0.06, len, x, S.belt + 0.03, zc);                                     // window sill
            box(D, M.chrome, 0.02, 0.03, 0.09, x - s * 0.04, Y(0.88), Math.max(frontDoor0 + 0.06, Z(-0.78))); // door handle
            box(D, M.piano, 0.05, 0.015, 0.12, x - s * 0.05, Y(0.82), Z(-0.4));                          // window switches
            const spk = new THREE.Mesh(new THREE.CircleGeometry(0.07, 18), M.speaker);
            spk.position.set(x - s * 0.026, Y(0.52), Math.max(frontDoor0 + 0.1, Z(-0.85)));
            spk.rotation.y = -s * Math.PI / 2;
            D.add(spk);
            if (extras.has('ambient')) box(D, M.glow, 0.008, 0.008, len * 0.8, x - s * 0.03, Y(0.84), zc);
            const rl = rearDoor1 - (S.bPillar + 0.04);
            if (rl > 0.1) {
                box(R, M.doorCard, 0.05, 0.45, rl, x, Y(0.66), S.bPillar + 0.04 + rl / 2);              // rear door card
                box(R, M.dashTop, 0.06, 0.06, rl, x, S.belt + 0.03, S.bPillar + 0.04 + rl / 2);
            }
        }

        // ---------- Pillars, headliner, visors, mirrors ----------
        const roofY = S.roof;
        const hlF = S.frontGlassZ(roofY) + 0.02, hlR = S.rearGlassZ(roofY) - 0.02;
        box(R, M.headliner, 2 * S.sideX(roofY) - 0.04, 0.03, Math.max(0.2, hlR - hlF), 0, roofY - 0.03, (hlF + hlR) / 2);
        for (const s of [-1, 1]) {
            const xb = s * (S.sideX(S.belt) - 0.04), xt = s * (S.sideX(roofY) - 0.04);
            beam(R, M.headliner, [xb, S.belt, S.frontGlassZ(S.belt) + 0.05], [xt, roofY - 0.02, S.frontGlassZ(roofY) + 0.05], 0.07, 0.08); // A-pillar
            beam(R, M.headliner, [xb, S.belt, S.bPillar], [xt, roofY - 0.02, S.bPillar], 0.08, 0.12);    // B-pillar
            beam(R, M.headliner, [xb, S.belt, S.rearGlassZ(S.belt) - 0.05], [xt, roofY - 0.02, S.rearGlassZ(roofY) - 0.05], 0.08, 0.1); // C-pillar
            const visY = roofY - 0.06;
            box(R, M.headliner, X(0.36), 0.02, 0.16, s * X(0.42), visY, S.frontGlassZ(visY) + 0.12, 0.12); // sun visor
            if (extras.has('grabHandles')) box(R, M.trim, 0.03, 0.03, 0.2, s * (S.sideX(roofY) - 0.07), roofY - 0.08, S.seatZ - 0.05);
            // Glass of the door mirrors on the outside of the car
            const sm = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.09), M.mirror);
            sm.position.set(s * (hw + 0.2), S.belt + 0.1, F + 0.22 + 0.075);
            R.add(sm);
        }
        const mirY = roofY - 0.12;
        const mirZ = S.frontGlassZ(mirY) + 0.08;
        box(R, M.dash, 0.02, 0.1, 0.02, 0, roofY - 0.06, mirZ - 0.02);                                  // mirror stem
        box(R, M.dash, 0.26, 0.075, 0.03, 0, mirY, mirZ);                                               // rear-view mirror
        const rv = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.06), M.mirror);
        rv.position.set(0, mirY, mirZ + 0.016);
        R.add(rv);
        // Something hanging off the rear-view mirror that swings with the car (update: _stepDangle): a little
        // pine-tree air freshener, or the theme's bead strand
        const dangle = new THREE.Group();
        dangle.position.set(0.04, mirY - 0.04, mirZ + 0.012);
        R.add(dangle);
        const strMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d0, roughness: 0.9 });
        if (extras.has('beads')) {
            for (let i = 0; i < 6; i++) {
                const b = new THREE.Mesh(new THREE.SphereGeometry(0.009, 6, 4), i % 2 ? M.red : M.glow);
                b.position.set(0, -0.01 - i * 0.022, 0);
                dangle.add(b);
            }
            box(dangle, strMat, 0.0015, 0.13, 0.0015, 0, -0.06, 0);
        } else {
            box(dangle, strMat, 0.0015, 0.07, 0.0015, 0, -0.035, 0);
            const tint = [0x2f8f3a, 0xc23b3b, 0xe0b32a, 0x2a6fd1, 0x111111][(Math.random() * 5) | 0];
            const tree = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.85, side: THREE.DoubleSide });
            box(dangle, tree, 0.05, 0.03, 0.003, 0, -0.118, 0);
            box(dangle, tree, 0.038, 0.026, 0.003, 0, -0.094, 0);
            box(dangle, tree, 0.024, 0.022, 0.003, 0, -0.074, 0);
            box(dangle, tree, 0.008, 0.012, 0.003, 0, -0.139, 0);
        }
        this.dangle = { g: dangle, ax: 0, vx: 0, az: 0, vz: 0, t: Math.random() * 10 };
        box(R, M.trim, 0.12, 0.03, 0.06, 0, roofY - 0.045, hlF + 0.28);                                 // dome light
        box(R, M.glow, 0.08, 0.005, 0.03, 0, roofY - 0.061, hlF + 0.28);

        // ---------- Theme extras ----------
        if (extras.has('ambient')) box(R, M.glow, X(1.4), 0.006, 0.006, 0, Y(0.875), Z(-0.822));
        if (extras.has('carbon')) {
            box(R, M.carbon, 0.2, 0.012, 0.6, 0, Y(0.66), Z(-0.3));                                     // console top
            box(R, M.accent, 0.012, 0.012, 0.6, 0.11, Y(0.665), Z(-0.3));
        }
        if (extras.has('gaugePod')) {
            // Oil pressure / volts / water under the centre stack, chrome-ringed
            for (let i = -1; i <= 1; i++) {
                const gx = i * 0.085;
                cyl(R, M.chrome, 0.036, 0.036, 0.03, gx, Y(0.58), Z(-0.78), Math.PI / 2 - 0.3);
                const face = new THREE.Mesh(new THREE.CircleGeometry(0.03, 16), new THREE.MeshBasicMaterial({ color: 0xefe6cf }));
                face.position.set(gx, Y(0.582), Z(-0.763));
                face.rotation.x = -0.3;
                R.add(face);
                box(R, M.needle, 0.003, 0.024, 0.002, gx, Y(0.586), Z(-0.758), -0.3, 0, 0.6 - i * 0.5);
            }
        }
        if (extras.has('taxiMeter')) {
            this.taxiMeter = new TaxiMeter();
            const mz = fz(Z(-0.9), Y(1.04), 0.08);
            box(R, M.piano, 0.2, 0.08, 0.1, X(0.3), Y(1.01), mz);
            const face = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.066), new THREE.MeshBasicMaterial({ map: this.taxiMeter.texture }));
            face.position.set(X(0.3), Y(1.01), mz + 0.051);
            R.add(face);
        }
        if (extras.has('clipboard')) box(R, M.trim, 0.22, 0.01, 0.3, X(0.45), Y(0.98), Z(-1.0), 0.08, 0.3);
        if (extras.has('policeGear')) {
            // Mobile data terminal on a pole mount over the console, radio head under the stack
            cyl(R, M.trim, 0.012, 0.012, 0.3, 0.12, Y(0.78), Z(-0.55));
            const lap = new THREE.Group();
            lap.position.set(0.12, Y(0.95), Z(-0.55));
            lap.rotation.set(-0.35, -0.5, 0);
            box(lap, M.piano, 0.3, 0.02, 0.22, 0, 0, 0);
            box(lap, M.piano, 0.3, 0.2, 0.015, 0, 0.1, -0.11, 0.3);
            box(lap, M.glow, 0.27, 0.17, 0.002, 0, 0.1, -0.1, 0.3);
            R.add(lap);
            box(R, M.piano, 0.2, 0.06, 0.1, 0, Y(0.6), Z(-0.62));
            box(R, M.red, 0.04, 0.012, 0.004, -0.05, Y(0.6), Z(-0.569));
        }
    }

    /** Builds the steering wheel into `wheel` and returns its rim radius. */
    _buildSteeringWheel(wheel, style, M) {
        if (style === 'sport') {
            // Small, thick, flat-bottomed rim with a red top marker
            const r = 0.172;
            const gap = 1.1;
            const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.024, 10, 40, Math.PI * 2 - gap), M.wheel);
            rim.rotation.z = -Math.PI / 2 + gap / 2;
            wheel.add(rim);
            const half = Math.sin(gap / 2) * r;
            box(wheel, M.wheel, half * 2, 0.04, 0.035, 0, -Math.cos(gap / 2) * r, 0);
            box(wheel, M.red, 0.02, 0.03, 0.05, 0, r, 0);
            const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.05, 20), M.carbon);
            hub.rotation.x = Math.PI / 2;
            hub.position.z = 0.02;
            wheel.add(hub);
            for (const a of [0, Math.PI]) {
                const sp = box(wheel, M.wheel, 0.12, 0.04, 0.018, Math.cos(a) * 0.11, Math.sin(a) * 0.11, 0.01);
                sp.rotation.z = a;
            }
            box(wheel, M.chrome, 0.03, 0.09, 0.016, 0, -0.1, 0.012);
            box(wheel, M.red, 0.025, 0.025, 0.006, -0.1, 0.0, 0.022);
            box(wheel, M.trim, 0.025, 0.025, 0.006, 0.1, 0.0, 0.022);
            return r;
        }
        if (style === 'classic') {
            // Thin wood rim, three drilled chrome spokes, horn button
            const r = 0.2;
            const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.014, 10, 44), M.wood);
            wheel.add(rim);
            for (const a of [Math.PI * 1.5, 0, Math.PI]) {
                const sp = box(wheel, M.chrome, r - 0.04, 0.03, 0.006, Math.cos(a) * (r / 2), Math.sin(a) * (r / 2), 0.01);
                sp.rotation.z = a;
            }
            const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.04, 20), M.wheel);
            hub.rotation.x = Math.PI / 2;
            hub.position.z = 0.02;
            wheel.add(hub);
            const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.006, 18), M.red);
            horn.rotation.x = Math.PI / 2;
            horn.position.z = 0.042;
            wheel.add(horn);
            return r;
        }
        if (style === 'truck') {
            // Big four-spoke wheel with a boxy airbag hub
            const r = 0.205;
            const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.021, 10, 44), M.wheel);
            wheel.add(rim);
            for (const a of [-0.45, Math.PI + 0.45, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5]) {
                const sp = box(wheel, M.wheel, 0.13, 0.04, 0.018, Math.cos(a) * 0.13, Math.sin(a) * 0.13, 0.01);
                sp.rotation.z = a;
            }
            box(wheel, M.wheel, 0.15, 0.11, 0.05, 0, 0, 0.02);
            box(wheel, M.chrome, 0.05, 0.02, 0.005, 0, 0.01, 0.047);
            return r;
        }
        // Modern three-spoke
        const r = 0.185;
        const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.019, 10, 40), M.wheel);
        wheel.add(rim);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.05, 20), M.wheel);
        hub.rotation.x = Math.PI / 2;
        hub.position.z = 0.02;
        wheel.add(hub);
        const logo = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.005, 16), M.chrome);
        logo.rotation.x = Math.PI / 2;
        logo.position.z = 0.047;
        wheel.add(logo);
        for (const a of [Math.PI / 2 + Math.PI, 0, Math.PI]) { // bottom, right, left spokes
            const sp = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.035, 0.018), M.wheel);
            sp.position.set(Math.cos(a) * 0.12, Math.sin(a) * 0.12, 0.01);
            sp.rotation.z = a;
            wheel.add(sp);
        }
        // Buttons on the spokes
        box(wheel, M.trim, 0.03, 0.02, 0.006, -0.1, 0.0, 0.022);
        box(wheel, M.trim, 0.03, 0.02, 0.006, 0.1, 0.0, 0.022);
        return r;
    }

    _buildShifter(style, M, Y, Z) {
        const R = this.root;
        if (style === 'column') {
            // Flat console with a storage bin instead of a shifter
            box(R, M.piano, 0.16, 0.012, 0.22, 0, Y(0.66), Z(-0.52));
            return;
        }
        if (style === 'manual') {
            // Leather boot, short stick, round knob with the shift pattern on top
            cyl(R, M.seat, 0.02, 0.06, 0.08, 0, Y(0.69), Z(-0.55));
            cyl(R, M.chrome, 0.009, 0.009, 0.14, 0, Y(0.78), Z(-0.55), 0.1);
            const knob = new THREE.Mesh(new THREE.SphereGeometry(0.033, 16, 12), this.themeId === 'muscle' ? M.chrome : M.piano);
            knob.position.set(0, Y(0.86), Z(-0.545));
            R.add(knob);
            const pat = new THREE.Mesh(new THREE.CircleGeometry(0.018, 14), M.glow);
            pat.rotation.x = -Math.PI / 2;
            pat.position.set(0, Y(0.892), Z(-0.545));
            R.add(pat);
            return;
        }
        box(R, M.piano, 0.12, 0.01, 0.16, 0, Y(0.66), Z(-0.55));                 // shifter surround
        cyl(R, M.trim, 0.012, 0.014, 0.16, 0, Y(0.73), Z(-0.55), 0.15);          // shift lever
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 14, 10), M.piano);
        knob.position.set(0, Y(0.82), Z(-0.54));
        knob.scale.set(1, 0.85, 1.15);
        this.root.add(knob);
        box(R, M.chrome, 0.018, 0.006, 0.06, 0, Y(0.84), Z(-0.54));
    }

    _buildSeat(x, z, style, M, Y) {
        const R = this.root;
        if (style === 'bucket') {
            // Sports bucket: deep bolsters, integrated headrest with harness slots
            box(R, M.seat, 0.52, 0.12, 0.52, x, Y(0.56), z);
            box(R, M.seatInsert, 0.26, 0.02, 0.42, x, Y(0.63), z - 0.02);
            box(R, M.seat, 0.1, 0.24, 0.52, x - 0.23, Y(0.66), z, 0, 0, 0.12);
            box(R, M.seat, 0.1, 0.24, 0.52, x + 0.23, Y(0.66), z, 0, 0, -0.12);
            box(R, M.seat, 0.5, 0.7, 0.13, x, Y(0.97), z + 0.3, 0.18);
            box(R, M.seatInsert, 0.26, 0.46, 0.02, x, Y(0.92), z + 0.225, 0.18);
            for (const s of [-1, 1]) box(R, M.seat, 0.09, 0.56, 0.16, x + s * 0.22, Y(0.95), z + 0.29, 0.18, 0, -s * 0.15);
            for (const s of [-1, 1]) box(R, M.vent, 0.06, 0.03, 0.14, x + s * 0.08, Y(1.2), z + 0.35, 0.18);
            return;
        }
        box(R, M.seat, 0.52, 0.13, 0.52, x, Y(0.58), z);                         // cushion
        box(R, M.seatInsert, 0.31, 0.02, 0.4, x, Y(0.655), z - 0.02);
        box(R, M.seat, 0.08, 0.16, 0.5, x - 0.24, Y(0.66), z);                   // side bolsters
        box(R, M.seat, 0.08, 0.16, 0.5, x + 0.24, Y(0.66), z);
        box(R, M.seat, 0.52, 0.62, 0.13, x, Y(0.94), z + 0.3, 0.2);              // back
        box(R, M.seatInsert, 0.31, 0.5, 0.02, x, Y(0.93), z + 0.23, 0.2);
        box(R, M.seat, 0.26, 0.16, 0.1, x, Y(1.25), z + 0.37, 0.12);             // headrest
        cyl(R, M.chrome, 0.008, 0.008, 0.06, x - 0.07, Y(1.16), z + 0.36);
        cyl(R, M.chrome, 0.008, 0.008, 0.06, x + 0.07, Y(1.16), z + 0.36);
    }

    /** Kept for the game loop; the car body is hollow around the cabin so nothing is hidden. */
    setCockpitActive(active) {
        this.cockpitActive = !!active;
        this.updateVisibility();
    }

    /** Shows the driver's arms on the wheel while the player is in this car, hides them otherwise. */
    setOccupied(occupied) {
        if (occupied && !this.occupied && this.hands) this.hands.reset((this.vehicle.steerAngle || 0) * STEERING_RATIO);
        this.occupied = occupied;
        if (this.root) this.updateVisibility();
        for (const arm of [this.armL, this.armR]) {
            arm.hand.visible = arm.fore.visible = arm.upper.visible = arm.upper.userData.elbow.visible = occupied;
            arm.point.visible = false;
        }
    }

    /** Marks the cabin as shot into (the glass is see-through anyway, so nothing to uncover). */
    exposeCabin() {
        this.cabinExposed = true;
    }

    /**
     * @param {number} dt
     * @param {Object} info { aiming: 0..1 (right hand leaves the wheel), radioTitle, radioPlaying }
     */
    update(dt, info = {}) {
        const v = this.vehicle;
        const wheelRot = (v.steerAngle || 0) * STEERING_RATIO;
        // The rim buzzes in your hands with speed, chatters when the tyres slide, kicks over a bump
        this._wt = (this._wt || 0) + dt;
        const spd = Math.abs(v.speed || 0);
        const buzz = (spd > 0.5 ? 0.0012 + Math.min(40, spd) * 0.00012 : (v.engineOn !== false ? 0.0006 : 0)) +
            Math.min(1, v.tyreSlip || 0) * 0.018 + Math.min(0.05, Math.abs(v._bumpVel || 0) * 0.02);
        const jit = (Math.sin(this._wt * 97) + Math.sin(this._wt * 61.7 + 1) * 0.7) * buzz;
        this.wheel.rotation.z = wheelRot + jit;
        this._stepDangle(dt);
        // The right hand leaves the wheel to reach for the screen or the horn, or holds the seatbelt; the left
        // holds the gun (Kaj is left-handed)
        const reachTarget = info.reach ? 1 : 0;
        this._reach = (this._reach || 0) + (reachTarget - (this._reach || 0)) * Math.min(1, dt * 12);
        // flipping someone off (info.flip, at info.flipPoint): the right hand up at them, middle finger out
        this._flip = (this._flip || 0) + ((info.flip ? 1 : 0) - (this._flip || 0)) * Math.min(1, dt * (info.flip ? 11 : 7));
        const honkTarget = info.honk ? 1 : 0;
        this._honk = (this._honk || 0) + (honkTarget - (this._honk || 0)) * Math.min(1, dt * (honkTarget ? 16 : 9));
        // a radio hotkey: the right hand goes to that button on the screen and presses it (pressButton)
        const press = this._stepPress(dt);
        // the key in the ignition (startIgnition / stopIgnition) and the handbrake lever also take the right hand
        const ign = this._stepIgnition(dt);
        const hbOn = !!info.handbrake && !!this.handbrake;
        if (this.handbrake) {
            const HB = this.handbrake;
            HB.hand = Math.max(0, Math.min(1, (HB.hand || 0) + (hbOn ? dt / 0.12 : -dt / 0.22)));
            // the lever comes up once the hand's on it, and drops (button pressed) as it lets go
            HB.k += ((hbOn && HB.hand > 0.7 ? 1 : 0) - HB.k) * Math.min(1, dt * (hbOn ? 16 : 12));
            HB.lever.rotation.x = HB.rest + (HB.pulled - HB.rest) * HB.k;
        }
        const hbHand = this.handbrake ? this.handbrake.hand : 0;
        // The driver glances at what the hand's doing: down at the key while starting it, down at the lever when
        // pulling it while slow (parking; never mid-slide). game.html turns the cockpit camera by glanceYaw / glancePitch
        let gy = 0, gp = 0;
        if (ign && ign.amount > 0.001) { gy = -0.42 * ign.amount; gp = -0.32 * ign.amount; }
        else if (hbHand > 0.01 && Math.abs(v.speed || 0) < 3) { gy = -0.2 * hbHand; gp = -0.62 * hbHand; }
        // Backing up: a look back over the right shoulder (not if you're already looking round with the mouse)
        this._revT = (v.speed || 0) < -1.2 ? (this._revT || 0) + dt : 0;
        const backing = this._revT > 0.45 && !info.lookingAround && !(info.aiming > 0.2);
        if (backing && !(ign && ign.amount > 0.001)) { gy = -2.6; gp = -0.1; }
        const gk = Math.min(1, dt * (backing || Math.abs(this.glanceYaw || 0) > 1 ? 3.2 : 7));
        this.glanceYaw = (this.glanceYaw || 0) + (gy - (this.glanceYaw || 0)) * gk;
        this.glancePitch = (this.glancePitch || 0) + (gp - (this.glancePitch || 0)) * gk;
        const leftFree = !info.leftHandOff;
        const rightFree = !info.rightHandOff && this._reach <= 0.02 && this._flip <= 0.02 && this._honk <= 0.02 && !press && !ign && hbHand <= 0.01;
        // Hands on the rim: holding, hand over hand, sliding (steeringHands.js); a moving hand comes off the rim
        // towards the driver, and further when it crosses over the other arm
        // calm driving (no hard braking or speeding up, no handbrake) lets the hands relax: low on the wheel, then
        // the right one on the thigh (steeringHands.js, after references/DrivingReference.mp4)
        const sp = v.speed || 0;
        this._acc = (this._acc || 0) + (((sp - (this._lastSp ?? sp)) / dt) - (this._acc || 0)) * Math.min(1, dt * 4);
        this._lastSp = sp;
        const calm = !v.inputHandbrake && !(v.inputBrake > 0.3) && !v.inputFloor && Math.abs(this._acc) < 2.2;
        this.hands.update(dt, wheelRot, leftFree, rightFree, calm);
        this._dt = dt;
        const gr = this.wheelR;
        for (const [grip, h] of [[this.gripL, this.hands.left], [this.gripR, this.hands.right]]) {
            const rr = gr * (1 - 0.1 * h.cross) + 0.03 * h.lift;
            grip.position.set(-Math.sin(h.phi) * rr, Math.cos(h.phi) * rr, 0.06 * h.lift + 0.07 * h.cross);
            grip.userData.phi = h.phi;
            grip.userData.rest = h.mode === 'rest';
            grip.userData.open = h.open;
            grip.userData.loose = h.loose;
        }

        // Gauges: speedometer and tachometer read the car's gearbox (vehicle.rpm)
        const mph = Math.abs(v.speed || 0) * 2.23694;
        const sweep = Math.PI * 1.5;
        // Dials start at 7:30 and sweep 270 degrees clockwise
        // (the needles sweep the dials and back as the key goes to ON, like a real cluster's self-test)
        const selfTest = this._selfTest > 0 ? Math.sin(Math.PI * Math.min(1, 1 - this._selfTest / 0.9)) : 0;
        if (this._selfTest > 0) this._selfTest -= dt;
        const dash = v.dashBroken || null;   // (shot: game.html shootDash) the needles drop and stay there
        const clusterDead = !!(dash && dash.cluster) || !!(v.mech && v.mech.parts.battery && v.mech.parts.battery.cond <= 0);
        this.speedNeedle.rotation.z = -Math.PI * 1.25 - (clusterDead ? 0 : Math.max(selfTest, Math.min(1, mph / this.clusterTex.maxMph))) * sweep;
        const running = v.engineOn !== false;
        let rpm = Number.isFinite(v.rpm) ? v.rpm : (running ? 800 : 0);
        if (!running) rpm = 0;
        this._rpm = this._rpm === undefined ? rpm : this._rpm + (rpm - this._rpm) * Math.min(1, dt * 12);
        this.tachNeedle.rotation.z = -Math.PI * 1.25 - (clusterDead ? 0 : Math.max(selfTest, Math.min(1.02, this._rpm / this.clusterTex.maxRpm))) * sweep;
        this.clusterTex.draw(v.gearLabel || (running ? 'D' : 'P'), running && !!v.beltWarning, !!(dash && dash.cluster), running ? v.trip || null : null);
        if (this.taxiMeter && running) this.taxiMeter.add(Math.abs(v.speed || 0) * dt);

        // Screen (redraws only when something on it changes)
        if (this._pressTimer > 0) {
            this._pressTimer -= dt;
            if (this._pressTimer <= 0) this.pressedButton = -1;
        }
        this.screen.draw(info.radioTitle || '', !!info.radioPlaying, this.hoverButton, this.pressedButton, !!(dash && dash.screen));

        // Arms. Kaj is left-handed: the left hand leaves the wheel to hold the gun, the right hand
        // stays on the wheel unless it reaches out to press something
        this.root.updateMatrixWorld(true);
        this._placeArm(this.armL, this.gripL);
        this._placeArm(this.armR, this.gripR);
        const leftOff = !!info.leftHandOff;
        this.armL.hand.visible = this.armL.fore.visible = !leftOff;
        this.armR.fore.visible = true;

        if (press && press.amount >= this._reach) this._placeReach(this.armR, press.point, press.amount);
        else if (this._flip > 0.01 && info.flipPoint && !(this._reach > this._flip)) this._placeReach(this.armR, info.flipPoint, this._flip, true);
        else if (this._reach > 0.01 && info.reachPoint) this._placeReach(this.armR, info.reachPoint, this._reach);
        else this.armR.point.visible = false;
        if (this._reach <= 0.01 && this._flip <= 0.01 && !press) this.armR.hand.visible = true;
        // Fingers: open as a hand comes off the rim; now and then tapping along to the radio's beat
        const tap = this._stepTapping(dt, info, !!press);
        for (const [arm, grip, lifts] of [[this.armL, this.gripL, tap.L], [this.armR, this.gripR, tap.R]]) {
            const open = grip.userData.open || 0;
            // the right hand makes a fist on the horn pad and pinches the key
            const busy = arm !== this.armR ? null : this._honk > 0.3 && this._reach <= 0.01 ? HAND_POSES.fist
                : ign && ign.amount > 0.3 ? HAND_POSES.pinch : null;
            let key = busy ? (busy === HAND_POSES.fist ? -2 : -3) : Math.round(open * 20);
            if (!busy) for (let i = 0; i < 5; i++) key = key * 21 + Math.round(Math.max(open, lifts[i]) * 20);
            // (posed afresh every frame: the grip's wrap goes on top of it)
            arm.pose = key;
            const restK = arm.restK || 0;
            arm.arm.setPose(busy || (restK > 0.002 ? lerpPose(rimPose(lifts, open), HAND_POSES.relaxed, restK) : rimPose(lifts, open)));
            if (fingersTweaked(arm.side)) applyFingerTweak(arm.arm, arm.side);   // (the hand editor, F8: handEditor.js)
            // closed round the rim (_solveGrip), easing off as a finger lifts to tap or the hand opens
            if (!busy && arm.wrapX) {
                const B = armBones(arm.arm), W = arm.wrapX;
                for (let i = 0; i < 5; i++) {
                    const w = (1 - Math.min(1, Math.max(open, lifts[i]) * 1.4)) * (1 - (arm.restK || 0));
                    if (w <= 0) continue;
                    for (let j = 0; j < 3; j++) if (W[i * 3 + j]) B[i * 3 + j].rotateX(W[i * 3 + j] * w);
                }
            }
            // a tap is a little flick of the wrist too (from the seat you see the back of the hand)
            const f = Math.max(lifts[0], lifts[1], lifts[2], lifts[3]);
            if (f > 0.001 && arm.hand.visible) {
                arm.hand.rotateX(-0.12 * f);
                arm.hand.translateZ(0.005 * f);
            }
        }
        // The key: the right hand on the ignition (it brings the key, turns it, lets it spring back)
        if (ign && ign.amount > 0.001) this._placeOnto(this.armR, ign.point, ign.quat, ign.amount, ign.twist);
        // The handbrake: the right hand comes down onto the lever's grip and pulls it with it
        if (hbHand > 0.001) {
            const HB = this.handbrake;
            HB.lever.updateMatrixWorld(true);
            HB.grip.getWorldPosition(_v3);
            HB.lever.getWorldQuaternion(_q1);
            const e = hbHand * hbHand * (3 - 2 * hbHand);
            this._placeOnto(this.armR, _v3, _q1, e, -Math.PI / 2);
        }
        // The horn: the right hand comes off the rim and leans on the middle of the wheel while it's held
        if (this._honk > 0.01 && this._reach <= 0.01) this._placeHonk(this.armR, this._honk);
        // The right hand has the seatbelt tongue: off the wheel (its sleeve would hide the buckle by your hip)
        if (info.rightHandOff) this.armR.hand.visible = this.armR.fore.visible = this.armR.point.visible = false;
        // Seen from outside (chase camera) there is no body attached to the arms
        if (info.showArms === false) {
            for (const arm of [this.armL, this.armR]) arm.hand.visible = arm.fore.visible = arm.point.visible = false;
        }
        for (const arm of [this.armL, this.armR]) arm.upper.visible = arm.upper.userData.elbow.visible = arm.fore.visible;
    }

    /**
     * The air freshener / beads under the rear-view mirror: a pendulum the car's accelerations swing (forward and back
     * under braking and acceleration, out in a corner), jiggled by the road.
     */
    _stepDangle(dt) {
        const D = this.dangle;
        if (!D) return;
        const v = this.vehicle;
        const d = Math.min(0.04, Math.max(1e-3, dt));
        D.t += d;
        const g = 9.81, L = 0.09, c = 1.6;
        const aLong = Number.isFinite(v.accelLong) ? v.accelLong : 0, aLat = Number.isFinite(v.accelLat) ? v.accelLat : 0;
        const spd = Math.abs(v.speed || 0);
        const shake = (spd > 0.5 ? Math.min(30, spd) * 0.6 : 0) * (Math.sin(D.t * 37) + Math.sin(D.t * 23.3));
        // (rotation.x > 0 swings it forward; accelerating throws it back. rotation.z > 0 swings it to +x)
        D.vx += (-(g / L) * Math.sin(D.ax) - c * D.vx - aLong / L * 0.9 + shake * 0.3 - (v._bumpVel || 0) * 4) * d;
        D.vz += (-(g / L) * Math.sin(D.az) - c * D.vz - aLat / L * 0.9 + shake * 0.2) * d;
        D.ax = Math.max(-1.3, Math.min(1.3, D.ax + D.vx * d));
        D.az = Math.max(-1.3, Math.min(1.3, D.az + D.vz * d));
        D.g.rotation.set(D.ax, Math.sin(D.t * 0.7) * 0.4, D.az);
    }

    /** True while the hand is starting or stopping the engine with the key. */
    get ignitionBusy() { return !!(this.ignition && this.ignition.job); }

    /**
     * Starting the engine: the right hand brings the key to the ignition (puts it in the first time), turns it to
     * ON (the dials sweep), then to START and holds it there while the starter cranks: `onCrank()` is called then
     * and returns how long the crank lasts (s); when it's done `onCatch()` runs (the engine's running) and the
     * key springs back to ON. Returns false if it's already busy.
     */
    startIgnition({ onCrank = null, onCatch = null } = {}) {
        const I = this.ignition;
        if (!I || I.job) return false;
        I.job = { kind: 'start', t: 0, phase: 0, onCrank, onCatch, crank: 0.8 };
        return true;
    }

    /** Stopping the engine: the hand turns the key back to off; `onOff()` runs as it gets there. */
    stopIgnition(onOff = null) {
        const I = this.ignition;
        if (!I || I.job) return false;
        if (!I.inserted) { if (onOff) onOff(); return true; }
        I.job = { kind: 'stop', t: 0, phase: 0, onOff };
        return true;
    }

    /**
     * Steps the key's job: moves the key and returns where the right hand goes ({ point, quat, amount, twist }),
     * or null when the hand isn't needed.
     */
    _stepIgnition(dt) {
        const I = this.ignition;
        if (!I) return null;
        const ON = -0.85, START = -1.35;
        const ease = (x) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
        const J = I.job;
        let amount = 0;
        if (J) {
            J.t += dt;
            // phases: [name, duration]
            const plan = J.kind === 'start'
                ? [['reach', I.inserted ? 0.28 : 0.34], ['insert', I.inserted ? 0 : 0.16], ['on', 0.2], ['pause', 0.18], ['start', 0.12], ['crank', J.crank], ['release', 0.1], ['back', 0.3]]
                : [['reach', 0.28], ['off', 0.18], ['back', 0.3]];
            let t = J.t, i = 0;
            while (i < plan.length && t >= plan[i][1]) { t -= plan[i][1]; i++; }
            const name = i < plan.length ? plan[i][0] : 'done';
            const k = i < plan.length && plan[i][1] > 0 ? t / plan[i][1] : 1;
            // things that happen as a phase begins
            while (J.phase < i) {
                const done = plan[J.phase][0];
                J.phase++;
                const next = J.phase < plan.length ? plan[J.phase][0] : 'done';
                if (done === 'insert') I.inserted = true;
                if (done === 'on') this._selfTest = 0.9;
                if (next === 'crank' && J.onCrank) {
                    const c = J.onCrank();
                    if (Number.isFinite(c) && c > 0) { J.crank = c; plan[J.phase][1] = c; }
                }
                if (done === 'crank' && J.onCatch) J.onCatch();
                if (done === 'off' && J.onOff) J.onOff();
            }
            switch (name) {
                case 'reach': amount = ease(k); break;
                case 'back': amount = 1 - ease(k); break;
                case 'done': amount = 0; I.job = null; break;
                default: amount = 1;
            }
            // the key: in the hand on the way, into the slot, turned
            if (J.kind === 'start') {
                if (!I.inserted) {
                    I.key.visible = name !== 'reach' || k > 0.35;
                    I.out = name === 'insert' ? 0.03 * (1 - ease(k)) : 0.03 + 0.03 * (1 - ease(k));
                } else I.out = 0;
                if (name === 'on') I.turn = ON * ease(k);
                else if (name === 'pause') I.turn = ON;
                else if (name === 'start' || name === 'crank') I.turn = name === 'start' ? ON + (START - ON) * ease(k) : START;
                else if (name === 'release') I.turn = START + (ON - START) * ease(k);
                else if (name === 'back' || name === 'done') I.turn = ON;
            } else {
                if (name === 'off') I.turn = ON * (1 - ease(k));
                else if (name === 'back' || name === 'done') I.turn = 0;
            }
            if (name === 'crank') I.swingVel += (Math.random() - 0.5) * 30 * dt;   // the column shakes as it cranks
        }
        // the key and its swinging fob
        I.key.position.z = I.out;
        I.key.rotation.z = I.turn;
        if (I.inserted) I.key.visible = true;
        I.swingVel += (-40 * I.swing - 2.5 * I.swingVel) * dt + (I._lastTurn !== undefined ? (I.turn - I._lastTurn) * 6 : 0);
        I.swing += I.swingVel * dt;
        I._lastTurn = I.turn;
        I.fobPivot.rotation.z = -I.turn + I.swing * 0.6;            // hangs down whatever the key's turned to
        if (!J || amount <= 0.001) return J ? { amount: 0.001, point: this._keyPoint(_v4), quat: this._keyQuat(_q2), twist: I.turn } : null;
        return { amount, point: this._keyPoint(_v4), quat: this._keyQuat(_q2), twist: I.turn };
    }

    /** Where the fingers pinch the key (world): its head, a little out towards the driver. */
    _keyPoint(out) {
        const I = this.ignition;
        I.ign.updateMatrixWorld(true);
        out.set(0, 0, I.out + 0.024);
        return I.ign.localToWorld(out);
    }

    _keyQuat(out) {
        return this.ignition.ign.getWorldQuaternion(out);
    }

    /**
     * Right hand from its place on the rim (already set) to `point` (world), turned like `quat` (world) plus `twist`
     * round its own z, by `amount` 0..1.
     */
    _placeOnto(arm, point, quat, amount, twist = 0) {
        const R = this.root;
        _v1.copy(point);
        R.worldToLocal(_v1);
        const g = arm.hand.position;
        const e = amount;
        const hx = g.x + (_v1.x - g.x) * e, hy = g.y + (_v1.y - g.y) * e, hz = g.z + (_v1.z - g.z) * e;
        arm.hand.position.set(hx, hy, hz);
        // turn from the rim grip to the target's orientation (in the cabin's frame)
        R.getWorldQuaternion(_q3).invert();
        _q3.multiply(quat);
        _q3.multiply(_q4.setFromAxisAngle(_zAxis, twist));
        arm.hand.quaternion.slerp(_q3, e);
        arm.hand.visible = true;
        arm.point.visible = false;
        this._solveArm(arm, arm.hand);
    }

    /**
     * The right hand reaches over and presses screen button `index` (a radio hotkey); `onPress` runs as the
     * fingertip pushes the button in. Another press while one is under way queues behind it.
     */
    pressButton(index, onPress = null) {
        const job = { index, onPress, t: 0, fired: false };
        if (this._press) { (this._pressQueue = this._pressQueue || []).push(job); return; }
        this._press = job;
    }

    /** Where button `index`'s middle is (world), pushed `push` m into the screen. */
    _buttonPoint(index, push, out) {
        const b = SCREEN_BUTTONS[index];
        const u = (b.x0 + b.x1) / 2 / 256, vv = (BUTTON_Y0 + BUTTON_Y1) / 2 / 160;
        out.set((u - 0.5) * 0.3, (0.5 - vv) * 0.1875, 0.002 - push);
        return this.screenMesh.localToWorld(out);
    }

    /** Steps a hotkey press: { amount (0..1 of the reach), point (fingertip target) } while under way, else null. */
    _stepPress(dt) {
        const P = this._press;
        if (!P) return null;
        const IN = 0.22, PUSH = 0.07, HOLD = 0.06, OUT = 0.3;
        P.t += dt;
        const t = P.t;
        let amount, push = 0;
        const ease = (x) => x * x * (3 - 2 * x);
        if (t < IN) amount = ease(t / IN);
        else if (t < IN + PUSH) { amount = 1; push = 0.012 * ease((t - IN) / PUSH); }
        else if (t < IN + PUSH + HOLD) { amount = 1; push = 0.012 * (1 - ease((t - IN - PUSH) / HOLD)); }
        else amount = 1 - ease(Math.min(1, (t - IN - PUSH - HOLD) / OUT));
        if (!P.fired && t >= IN + PUSH * 0.8) {
            P.fired = true;
            this.flashButton(P.index);
            if (P.onPress) P.onPress();
        }
        if (t >= IN + PUSH + HOLD + OUT) {
            this._press = this._pressQueue && this._pressQueue.length ? this._pressQueue.shift() : null;
            return this._press ? { amount: 0.001, point: this._buttonPoint(this._press.index, 0, _v3) } : null;
        }
        return { amount: Math.max(0.001, amount), point: this._buttonPoint(P.index, push, _v3) };
    }

    /**
     * While the radio plays and both hands hold a steady wheel, the driver drums on the rim to the song's beat (info.beat:
     * { beat, frac } in its beat grid, beatTracker.js): one finger (or thumb) lands on each beat (or half beat) and the
     * next one takes the next, in a pattern from TAP_PATTERNS, changed for another every couple of bars.
     * Returns how far each finger is lifted (0..1): { L: [index, middle, ring, pinky, thumb], R: [...] }.
     */
    _stepTapping(dt, info, busy) {
        const T = this._tap || (this._tap = { amp: 0, pat: TAP_PATTERNS[0], end: -1 });
        const out = this._tapOut || (this._tapOut = { L: [0, 0, 0, 0, 0], R: [0, 0, 0, 0, 0] });
        out.L.fill(0); out.R.fill(0);
        const b = info.beat;
        const H = this.hands;
        const steady = !!b && !!info.radioPlaying && !busy && this._reach <= 0.02 && this._honk <= 0.02 &&
            H.left.mode === 'hold' && H.right.mode === 'hold' && H.left.loose < 0.1 && H.right.loose < 0.1 &&
            Math.abs(H._wheelVel) < 1.2 && !info.leftHandOff && !info.rightHandOff;
        T.amp += ((steady ? 1 : 0) - T.amp) * Math.min(1, dt * 6);
        if (T.amp < 0.01 || !b) return out;
        // a new pattern every 8 or 16 beats, on the bar (never the same one twice running)
        if (b.beat >= T.end && b.frac < 0.5) {
            let next = T.pat;
            while (next === T.pat) next = TAP_PATTERNS[Math.floor(Math.random() * TAP_PATTERNS.length)];
            T.pat = next;
            T.end = (Math.floor(b.beat / 4) + (Math.random() < 0.5 ? 2 : 4)) * 4;
        }
        const P = T.pat, n = P.per, len = P.steps.length;
        // step k lands on its own beat: the finger for step k + 1 comes up through step k and smacks down on the next
        const pos = (b.beat + b.frac) * n, k = Math.floor(pos), frac = pos - k;
        const u = (frac - 0.4) / 0.6;
        if (u <= 0) return out;
        const lift = T.amp * (u < 0.7 ? Math.sin((u / 0.7) * Math.PI / 2) : Math.cos(((u - 0.7) / 0.3) * Math.PI / 2));
        for (const tap of P.steps[((k + 1) % len + len) % len]) out[tap[0]][tap[1]] = lift;
        return out;
    }

    /**
     * The touch-screen button under a ray (e.g. from the camera through the crosshair), or null.
     * @returns {{index: number, id: string, point: THREE.Vector3}|null}
     */
    pickScreenButton(raycaster) {
        const hit = raycaster.intersectObject(this.screenMesh, false)[0];
        if (!hit || !hit.uv) return null;
        const px = hit.uv.x * 256, py = (1 - hit.uv.y) * 160;
        if (py < BUTTON_Y0 || py > BUTTON_Y1) return null;
        for (let i = 0; i < SCREEN_BUTTONS.length; i++) {
            const b = SCREEN_BUTTONS[i];
            if (px >= b.x0 && px <= b.x1) return { index: i, id: b.id, point: hit.point.clone() };
        }
        return null;
    }

    setHoverButton(index) {
        this.hoverButton = index;
    }

    /** Lights a button up briefly as it is pressed. */
    flashButton(index) {
        this.pressedButton = index;
        this._pressTimer = 0.25;
    }

    /** Right hand leaves the wheel and points at (world) `point`, limited by arm length; `bird`: flipping it off instead. */
    _placeReach(arm, point, amount, bird = false) {
        const P = arm.point.userData, want = bird ? 'bird' : 'point';
        if (P.arm && P.pose !== want) { P.arm.setPose(HAND_POSES[want]); P.pose = want; }
        const R = this.root;
        const E = this.eye;
        _v1.copy(point);
        R.worldToLocal(_v1);
        const sx = E.x + 0.2, sy = E.y - 0.3, sz = E.z + 0.05;
        let dx = _v1.x - sx, dy = _v1.y - sy, dz = _v1.z - sz;
        const dl = Math.hypot(dx, dy, dz) || 1;
        const reachLen = Math.min(dl, 0.68) - 0.05; // fingertip lands on the target
        dx /= dl; dy /= dl; dz /= dl;
        const tx = sx + dx * reachLen, ty = sy + dy * reachLen, tz = sz + dz * reachLen;
        // Blend from the wheel grip to the reach pose
        const gx = arm.hand.position.x, gy = arm.hand.position.y, gz = arm.hand.position.z;
        const hx = gx + (tx - gx) * amount, hy = gy + (ty - gy) * amount, hz = gz + (tz - gz) * amount;
        arm.point.position.set(hx, hy, hz);
        _v2.set(hx + dx, hy + dy, hz + dz).applyMatrix4(R.matrixWorld);
        arm.point.lookAt(_v2);
        arm.point.rotateY(Math.PI); // finger along -Z of the fist faces the target
        if (bird) arm.point.rotateX(BIRD_TILT * amount);   // (the finger up, the back of the hand to them)
        arm.point.visible = true;
        arm.hand.visible = false;
        this._solveArm(arm, arm.point);
    }

    /** Right hand from its grip on the rim (already placed) to the horn pad in the wheel's middle, pressing it in at the end. */
    _placeHonk(arm, k) {
        const R = this.root, mount = this.wheel.parent;
        const press = Math.max(0, (k - 0.65) / 0.35);
        _v1.set(0.01, -0.012, 0.08 - press * 0.035);            // over the hub, then pushed into it
        this.wheel.localToWorld(_v1);
        R.worldToLocal(_v1);
        _v2.set(0, 0, 1).applyQuaternion(mount.quaternion);      // off the wheel, towards the driver
        const e = k * k * (3 - 2 * k), lift = Math.sin(Math.PI * e) * 0.06;
        const g = arm.hand.position;
        const hx = g.x + (_v1.x - g.x) * e + _v2.x * lift, hy = g.y + (_v1.y - g.y) * e + _v2.y * lift, hz = g.z + (_v1.z - g.z) * e + _v2.z * lift;
        arm.hand.position.set(hx, hy, hz);
        arm.hand.quaternion.copy(mount.quaternion);
        arm.hand.rotateZ(-1.45 * e);                                // the fist turns on its side, thumb across the pad
        arm.hand.rotateX(0.35 * e);
        this._solveArm(arm, arm.hand);
    }

    _placeArm(arm, grip) {
        const R = this.root;
        // the hand on the grip point (interior space), in the wheel mount's frame; its turn comes from where on the
        // rim it is (_aimHand)
        grip.getWorldPosition(_v1);
        R.worldToLocal(_v1);
        arm.hand.position.copy(_v1);
        arm.hand.quaternion.copy(grip.parent.quaternion);
        // how the fingers close round this rim: again only when the rim or the hand editor's values change
        const gk = this.rimTube * 1000 + tweakVersion() * 7;
        if (arm.wrapKey !== gk) { arm.wrapKey = gk; this._solveGrip(arm); }
        const phi = grip.userData.phi ?? -arm.side * HANDS.HOME;
        this._aimHand(arm, phi, arm.hand.position);
        // the palm opens as the hand comes off the rim, and a loose grip (the rim sliding through) eases off it
        const open = grip.userData.open || 0, loose = grip.userData.loose || 0;
        if (open > 0.001 || loose > 0.001) arm.arm.root.rotateX(-0.5 * open - 0.2 * loose);
        // resting on the thigh (calm driving: steeringHands.js 'rest'), easing there and back
        const want = grip.userData.rest ? 1 : 0;
        arm.restK = (arm.restK || 0) + (want - (arm.restK || 0)) * Math.min(1, (this._dt || 0.016) * 3.2);
        if (arm.restK > 0.002) this._restBlend(arm, arm.restK);
        this._solveArm(arm, arm.hand);
    }

    /**
     * Moves the hand from where _aimHand put it towards resting on the thigh by k (0..1): palm down, fingers forward
     * and a little in, lifted over on the way so it doesn't drag through the rim. Leaves the hand's root at the group's
     * origin, unturned.
     */
    _restBlend(arm, k) {
        const g = arm.hand, root = arm.arm.root, U = g.userData, E = this.eye, s = arm.side;
        // where the hand is on the rim (interior space)
        _rp.copy(root.position).applyQuaternion(g.quaternion).add(g.position);
        _rq.copy(g.quaternion).multiply(root.quaternion);
        // on the thigh
        _sp.set(E.x + s * REST_AT.x, E.y + REST_AT.y, E.z + REST_AT.z);
        _sq.setFromEuler(_re.set(-0.2, s * 0.35, 0, 'YXZ'));
        const e = k * k * (3 - 2 * k), arc = Math.sin(Math.PI * e);
        g.position.copy(_rp).lerp(_sp, e);
        g.position.y += 0.06 * arc;
        g.position.z += 0.07 * arc;
        g.quaternion.copy(_rq).slerp(_sq, e);
        root.position.set(0, 0, 0);
        root.quaternion.identity();
        const kk = root.scale.x;
        U.wrist.set(0, 0, 0.06 * kk);
        U.handZ.set(0, 0, 1);
        U.foreDir.set(0, 0, 1);
    }

    /**
     * The hand's turn on the rim at angle phi (steeringHands.js: from 12 o'clock, + to the left), in the wheel
     * mount's frame (x right, y up the wheel's face, +z to the driver), after references/DrivingReference.mp4: the
     * knuckles run along the rim (thumbs towards the top at nine and three) and the wrist points back at the elbow
     * (ELBOW_HANG under the shoulder), with the rim crossing the palm diagonally (GRIP_DIAG) and its centre line at
     * RIM_IN_HAND. That one rule gives each grip the video shows: wrapped round the rim from outside at nine and
     * three, palm down over the top at twelve (turning, hand over hand), hanging under the rim low down (relaxed).
     * Nothing here depends on the arm, so it can't feed back and jitter. `at` is the grip in interior space.
     */
    _handFrame(arm, phi, at, out) {
        const s = arm.side, M = this.wheelMount;
        // round the rim anticlockwise (as the driver sees it); the thumb runs that way on the right hand, the other
        // way on the left: the little finger's way is u
        const u = _ax.set(Math.cos(phi), Math.sin(phi), 0).multiplyScalar(s);
        // to the elbow, in the mount's frame, square to the rim
        const E = this.eye, tw = armOffsets(s);
        const v = _az.set(E.x + s * (0.21 + ELBOW_HANG.x) + tw.shoulder[0], E.y - 0.24 + ELBOW_HANG.y + tw.shoulder[1],
            E.z + 0.14 + ELBOW_HANG.z + tw.shoulder[2]).sub(at).applyQuaternion(_q3.copy(M.quaternion).invert());
        v.addScaledVector(u, -v.dot(u)).normalize();
        const ca = Math.cos(GRIP_DIAG), sa = Math.sin(GRIP_DIAG);
        const X = _ay.copy(u).multiplyScalar(ca).addScaledVector(v, -sa).multiplyScalar(s);
        const Z = _aw.copy(u).multiplyScalar(sa).addScaledVector(v, ca);
        const Y = _av.crossVectors(Z, X);
        return out.setFromRotationMatrix(_mb.makeBasis(X, Y, Z));
    }

    /** Puts the hand on the rim at phi (see _handFrame), plus the hand editor's turn and offset. */
    _aimHand(arm, phi, at) {
        const g = arm.hand, root = arm.arm.root, U = g.userData, s = arm.side;
        this._handFrame(arm, phi, at, root.quaternion);
        // the rim (the grip's origin) in the hand
        root.position.copy(RIM_IN_HAND).applyQuaternion(root.quaternion).negate();
        applyHandTweak(root, s);   // (the hand editor, F8: handEditor.js)
        const off = handOffset(s);
        root.position.x += off[0]; root.position.y += off[1]; root.position.z += off[2];
        // the hand's own wrist (the forearm ends there) and the way its forearm runs
        const k = root.scale.x;
        U.wrist.set(0, 0, 0.06 * k).applyQuaternion(root.quaternion).add(root.position);
        U.handZ.set(0, 0, 1).applyQuaternion(root.quaternion);
        U.foreDir.copy(U.handZ);
    }

    /**
     * Where the elbow goes for a shoulder S and wrist H (upper arm 0.37, forearm 0.36): on the circle the two bones
     * allow, low and a little out (side -1 left, 1 right), or the point of it nearest `pull` when given. Written into `out`.
     */
    _elbowAt(S, H, pull, out, side) {
        const L1 = 0.37, L2 = 0.36;
        const dir = _d.subVectors(H, S);
        const d = Math.min(dir.length(), L1 + L2 - 0.005) || 0.01;
        dir.normalize();
        const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
        const hh = Math.sqrt(Math.max(0, L1 * L1 - a * a));
        _p.set(side * 0.12, -1, 0.3);
        if (pull) _p.subVectors(pull, S).addScaledVector(dir, -a);
        _p.addScaledVector(dir, -_p.dot(dir));
        if (_p.lengthSq() < 1e-10) _p.set(0, -1, 0).addScaledVector(dir, -dir.y);
        return out.copy(S).addScaledVector(dir, a).addScaledVector(_p.normalize(), hh);
    }

    /**
     * How far each finger joint (and the thumb's last two) closes round the rim from RIM_POSE, into arm.wrapX: every
     * segment curls until it rests on the rim, opening out if it's in it. Worked out in the grip's frame, where the rim
     * is the same circle whatever the hand is doing (wheelR round its centre, rimTube thick), so the answer only changes
     * with the car's rim or the hand editor's values: it's done again only then (_placeArm), never per frame.
     */
    _solveGrip(arm) {
        const A = arm.arm, g = arm.hand, s = arm.side, R = this.wheelR, tube = this.rimTube, k = A.root.scale.x;
        // the hand at its usual spot (the rim's tube is round, so the grip comes out the same anywhere on it)
        const phi = -s * HANDS.HOME;
        const cx = Math.sin(phi) * R, cy = -Math.cos(phi) * R;        // the wheel's centre, from the grip
        _v1.set(-Math.sin(phi) * R, Math.cos(phi) * R, 0).applyQuaternion(this.wheelMount.quaternion).add(this.wheelMount.position);
        this._aimHand(arm, phi, _v1);
        A.setPose(RIM_POSE);
        applyFingerTweak(A, s);
        g.updateMatrixWorld(true);
        _wrapInv.copy(g.matrixWorld).invert();
        const gap = (bone, tip) => {
            _wp.copy(tip).applyMatrix4(bone.matrixWorld).applyMatrix4(_wrapInv);
            return Math.hypot(Math.hypot(_wp.x - cx, _wp.y - cy) - R, _wp.z) - tube;
        };
        const settle = (bone, tip, r) => {
            let d = gap(bone, tip);
            const dirn = d > r ? -1 : 1;              // (-1 curls in, towards the palm)
            const max = dirn < 0 ? 1.6 : 0.6, done = (x) => (dirn < 0 ? x <= r : x >= r);
            let step = 0.08, turned = 0;
            while (step > 0.004 && Math.abs(turned) < max) {
                bone.rotateX(step * dirn);
                bone.updateMatrixWorld(true);
                const nd = gap(bone, tip);
                // turning this way only takes it further off: put it back and stop
                if (dirn < 0 ? nd > d + 1e-6 : nd < d - 1e-6) { bone.rotateX(-step * dirn); bone.updateMatrixWorld(true); break; }
                // would touch (or come out): back off and go on in smaller steps
                if (done(nd)) { bone.rotateX(-step * dirn); bone.updateMatrixWorld(true); step *= 0.5; continue; }
                d = nd;
                turned += step * dirn;
            }
            return turned;
        };
        const W = arm.wrapX || (arm.wrapX = new Float32Array(15));
        for (let i = 0; i < 4; i++) {
            const [b1, b2, b3] = A.fingers[i], F = FINGERS[i];
            W[i * 3] = settle(b1, b2.position, F.r[0] * k);
            W[i * 3 + 1] = settle(b2, b3.position, F.r[1] * k);
            W[i * 3 + 2] = settle(b3, _wt.set(0, 0, -F.len[2] * 0.85), F.r[2] * k);
        }
        const [, t2, t3] = A.thumb;
        W[12] = 0;
        W[13] = settle(t2, t3.position, THUMB.r[1] * k);
        W[14] = settle(t3, _wt.set(0, 0, -THUMB.len[2] * 0.85), THUMB.r[2] * k);
    }

    /** Two-bone arm from the body's shoulder to the hand, elbow low and a little out (matches the body in seatbelt.js). */
    _solveArm(arm, obj) {
        const E = this.eye;
        const L1 = 0.37, L2 = 0.36;
        const tw = armOffsets(arm.side);     // (the hand editor, F8: handEditor.js)
        const S = _s.set(E.x + arm.side * 0.21 + tw.shoulder[0], E.y - 0.24 + tw.shoulder[1], E.z + 0.14 + tw.shoulder[2]);
        arm.shoulder.position.copy(S);
        const U = obj.userData;
        // (to the wrist of the hand that's showing, not its middle)
        const H = _h.copy(U.wrist).applyQuaternion(obj.quaternion).add(obj.position);
        // the elbow hangs at its spot under the shoulder (ELBOW_HANG, which the hand's wrist points at: _handFrame) as
        // near as the arm's lengths allow, so even a hand over the top of the wheel has its forearm coming up from below
        // (references/DrivingReference.mp4); moved on by the hand editor's offset
        const eo = tw.elbow, moved = eo[0] !== 0 || eo[1] !== 0 || eo[2] !== 0;
        let pull = null;
        if (U.foreDir) pull = _pull.set(S.x + arm.side * ELBOW_HANG.x, S.y + ELBOW_HANG.y, S.z + ELBOW_HANG.z);
        else if (moved) pull = this._elbowAt(S, H, null, _pull, arm.side);
        if (pull && moved) { pull.x += eo[0]; pull.y += eo[1]; pull.z += eo[2]; }
        this._elbowAt(S, H, pull, _e, arm.side);
        const bone = (m, A, B) => {
            _d.subVectors(B, A);
            const len = _d.length();
            m.position.addVectors(A, B).multiplyScalar(0.5);
            m.quaternion.setFromUnitVectors(_z, _d.divideScalar(len || 1));
            m.scale.set(1, 1, len);
        };
        arm.upper.userData.elbow.position.copy(_e);
        bone(arm.upper, S, _e);
        // the sleeve stops just short of the hand (the hand's own wrist shows between), so where the wrist bends the
        // cuff doesn't cut into the back of the hand
        if (U.handZ) bone(arm.fore, _e, _foreEnd.subVectors(_e, H).setLength(0.022).add(H));
        else bone(arm.fore, _e, H);
    }
}

// ================================================================================================
// Window shattering
// ================================================================================================
const SHARD_COUNT = 90;
const MAX_SHARDS = 640;
const _zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

// Window panes come from the car model (carModels.js getWindowFrames): each lies in a plane through
// `origin` spanned by U (across) and V (up the glass), with N pointing out of the car, and `poly`
// is the pane outline in (u, v). The door glass and the rear quarter glass behind the B-pillar break
// separately. `floor` is where shards that fall inside come to rest.
function windowPoint(w, u, v, target) {
    return target.copy(w.origin).addScaledVector(w.U, u).addScaledVector(w.V, v);
}

/** Random (u, v) inside the pane outline. */
function randomInPane(w, out) {
    for (let tries = 0; tries < 12; tries++) {
        out[0] = w.u0 + Math.random() * (w.u1 - w.u0);
        out[1] = w.v0 + Math.random() * (w.v1 - w.v0);
        if (pointInPoly(w.poly, out[0], out[1])) return out;
    }
    out[0] = (w.u0 + w.u1) / 2;
    out[1] = (w.v0 + w.v1) / 2;
    return out;
}

/**
 * Glass shards flying out of broken windows, plus the jagged edges left in the frames, all one
 * instanced mesh: breaking a window adds no objects (and compiles no shaders) mid-game.
 */
export class GlassShatterSystem {
    constructor(scene) {
        this.scene = scene;
        const shardGeo = new THREE.BufferGeometry();
        shardGeo.setAttribute('position', new THREE.Float32BufferAttribute([
            -0.5, -0.4, 0, 0.55, -0.2, 0, -0.1, 0.6, 0
        ], 3));
        shardGeo.computeVertexNormals();
        this.material = new THREE.MeshStandardMaterial({
            color: 0xa9c4c6, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.42,
            side: THREE.DoubleSide, envMapIntensity: 1.5, depthWrite: false
        });
        this.mesh = new THREE.InstancedMesh(shardGeo, this.material, MAX_SHARDS);
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mesh.frustumCulled = false;
        // One invisible instance is always drawn, so the shader is compiled at load, not on the first break
        this.mesh.setMatrixAt(0, _zeroMatrix);
        this.mesh.count = 1;
        this.mesh.name = 'glass_shards';
        scene.add(this.mesh);
        this.shards = [];
        this._m = new THREE.Matrix4();
        this._m2 = new THREE.Matrix4();
        this._q = new THREE.Quaternion();
        this._e = new THREE.Euler();
        this._s = new THREE.Vector3();
        this._p = new THREE.Vector3();
        this._uv = [0, 0];
    }

    /** Smashes the driver's window outward (the driver leaning out to shoot). */
    breakDriverWindow(vehicle, audioCtx = null) {
        return this.breakWindow(vehicle, 'left', audioCtx, true);
    }

    isBroken(vehicle, which) {
        return !!(vehicle && vehicle.brokenWindows && vehicle.brokenWindows[which]);
    }

    /** New glass in every broken window (the auto shop): the jagged edges gone. @returns how many */
    repairWindows(vehicle) {
        if (!vehicle || !vehicle.mesh || !vehicle.brokenWindows) return 0;
        let n = 0;
        for (const which of Object.keys(vehicle.brokenWindows)) {
            if (!vehicle.brokenWindows[which]) continue;
            const w = getWindowFrames(vehicle.model || 'civic')[which];
            const glass = w && vehicle.mesh.getObjectByName(w.glass);
            if (glass) glass.visible = true;
            n++;
        }
        vehicle.brokenWindows = {};
        vehicle.driverWindowBroken = false;
        vehicle.glassHits = {};
        this.shards = this.shards.filter((s) => !(s.vehicle === vehicle && s.edge));
        return n;
    }

    /**
     * Breaks one window of `vehicle` ('front', 'back', 'left' or 'right'): hides the glass, leaves
     * jagged edges in the frame, throws shards and plays the sound. Struck from outside, most of
     * the shards fall into the car; from inside, most fly out.
     */
    breakWindow(vehicle, which, audioCtx = null, fromInside = false) {
        if (!vehicle || !vehicle.mesh || this.isBroken(vehicle, which)) return false;
        const w = getWindowFrames(vehicle.model || 'civic')[which];
        if (!w) return false;
        const glass = vehicle.mesh.getObjectByName(w.glass);
        if (!glass) return false;
        vehicle.brokenWindows = vehicle.brokenWindows || {};
        vehicle.brokenWindows[which] = true;
        if (which === 'left') vehicle.driverWindowBroken = true;
        glass.visible = false;
        const root = vehicle.mesh;
        const P = this._p;
        const shape = cabinShape(vehicle.model || 'civic');

        // Jagged remains along the bottom and up both sides of the frame, lying in the glass plane.
        // The driver's door glass hangs on the door, so its broken edges do too.
        const doorPivot = which === 'left' && vehicle.leftDoorPivot && glass.parent === vehicle.leftDoorPivot ? vehicle.leftDoorPivot : null;
        const frame = doorPivot || root;
        const basis = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(w.U, w.V, w.N));
        const zAxis = new THREE.Vector3(0, 0, 1);
        const addShard = (u, v, sw, sh, rot) => {
            const pos = windowPoint(w, u, v, new THREE.Vector3());
            if (doorPivot) pos.sub(doorPivot.position);
            this.shards.push({
                vehicle, frame, edge: true, life: 1e9,
                pos, quat: basis.clone().multiply(new THREE.Quaternion().setFromAxisAngle(zAxis, rot)),
                scale: new THREE.Vector3(sw, sh, 1)
            });
        };
        const vb = w.v0 + 0.03;
        const bottom = polySpanAt(w.poly, vb) || [w.u0, w.u1];
        const span = bottom[1] - bottom[0];
        const bottomCount = Math.max(3, Math.round(9 * span / 1.37));
        for (let i = 0; i < bottomCount; i++) {
            const u = bottom[0] + 0.06 + Math.random() * Math.max(0, span - 0.12);
            addShard(u, vb, 0.03 + Math.random() * 0.05, 0.03 + Math.random() * 0.06, (Math.random() - 0.5) * 0.6);
        }
        for (let i = 0; i < 4; i++) {
            const v = w.v0 + 0.05 + Math.random() * (w.v1 - w.v0) * 0.6;
            const sp = polySpanAt(w.poly, v);
            if (!sp) continue;
            addShard(sp[0] + 0.03, v, 0.05 + Math.random() * 0.05, 0.05 + Math.random() * 0.09, Math.PI / 2 + (Math.random() - 0.5));
            addShard(sp[1] - 0.03, v, 0.05 + Math.random() * 0.05, 0.05 + Math.random() * 0.09, -Math.PI / 2 + (Math.random() - 0.5));
        }

        // Flying shards: outward ones in world space, inward ones in car space so they settle on the
        // seats / dash and ride along with the car
        root.updateMatrixWorld(true);
        const yaw = vehicle.yaw || 0;
        const cos = Math.cos(yaw), sin = Math.sin(yaw);
        const onX = w.N.x, onY = w.N.y, onZ = w.N.z;                                // outward, car space
        const outX = onX * cos + onZ * sin, outZ = -onX * sin + onZ * cos;          // outward, world space
        const vx = vehicle.velocity ? vehicle.velocity.x : 0, vz = vehicle.velocity ? vehicle.velocity.y : 0;
        const inwardShare = fromInside ? 0.2 : 0.75;
        const bounds = { x: shape.halfW - 0.12, z0: shape.front + 0.12, z1: shape.rear - 0.25 };
        for (let i = 0; i < SHARD_COUNT; i++) {
            const [u, v] = randomInPane(w, this._uv);
            const inward = i < SHARD_COUNT * inwardShare;
            const shard = {
                rx: Math.random() * 6, ry: Math.random() * 6, rz: Math.random() * 6,
                sx: (Math.random() - 0.5) * 30, sy: (Math.random() - 0.5) * 30, sz: (Math.random() - 0.5) * 30,
                size: 0.01 + Math.random() * 0.022,
                resting: false
            };
            if (inward) {
                windowPoint(w, u, v, P);
                const push = 0.4 + Math.random() * 1.2;
                shard.vehicle = vehicle;
                shard.floor = w.floor;
                shard.bounds = bounds;
                // Shards in the player's lap stay; ones shot into other cars are cleared after a minute
                shard.life = fromInside ? 1e9 : 60 + Math.random() * 10;
                shard.local = {
                    x: P.x, y: P.y, z: P.z,
                    vx: -onX * push + (Math.random() - 0.5) * 0.4,
                    vy: -onY * push * 0.5 + Math.random() * 0.8 - 0.1,
                    vz: -onZ * push + (Math.random() - 0.5) * 0.4
                };
            } else {
                windowPoint(w, u, v, P).applyMatrix4(root.matrixWorld);
                const out = 1.2 + Math.random() * 3.5;
                Object.assign(shard, {
                    x: P.x, y: P.y, z: P.z,
                    vx: vx + outX * out + (Math.random() - 0.5) * 1.4,
                    vy: Math.random() * 1.6 - 0.2 + onY * out * 0.5,
                    vz: vz + outZ * out + (Math.random() - 0.5) * 1.4,
                    vehicle: null,
                    floor: (vehicle.position ? vehicle.position.y || 0 : 0) + 0.015,   // the road under the car, not y = 0
                    life: 8 + Math.random() * 4
                });
            }
            this.shards.push(shard);
        }
        if (this.shards.length > MAX_SHARDS) this.shards.splice(0, this.shards.length - MAX_SHARDS);
        playGlassShatter(audioCtx);
        return true;
    }

    /** Physics (each simulation step); `place` draws them. */
    update(dt) {
        const list = this.shards;
        for (let i = list.length - 1; i >= 0; i--) {
            const s = list[i];
            s.life -= dt;
            // Shards riding a car go with it when it leaves the scene (traffic going dormant)
            if (s.life <= 0 || (s.vehicle && !s.vehicle.mesh.parent)) {
                list.splice(i, 1);
                continue;
            }
            if (s.edge || s.resting) continue;
            if (s.vehicle) {
                // Inward shards: simulate in car space so they land inside as the car drives
                const L = s.local;
                const B = s.bounds;
                L.vy -= 9.8 * dt;
                L.x += L.vx * dt; L.y += L.vy * dt; L.z += L.vz * dt;
                // Stay inside the cabin
                if (Math.abs(L.x) > B.x) { L.x = Math.sign(L.x) * B.x; L.vx = 0; }
                if (L.z < B.z0 || L.z > B.z1) { L.z = Math.max(B.z0, Math.min(B.z1, L.z)); L.vz = 0; }
                s.rx += s.sx * dt; s.ry += s.sy * dt;
                if (L.y <= s.floor) { L.y = s.floor; s.resting = true; s.rx = Math.PI / 2; }
            } else {
                s.vy -= 9.8 * dt;
                s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
                s.rx += s.sx * dt; s.ry += s.sy * dt; s.rz += s.sz * dt;
                if (s.y <= s.floor) {
                    s.y = s.floor;
                    if (Math.abs(s.vy) > 1.2) {
                        s.vy = -s.vy * 0.25;
                        s.vx *= 0.5; s.vz *= 0.5;
                    } else {
                        s.resting = true;
                        s.rx = Math.PI / 2;
                        s.ry = 0;
                    }
                }
            }
        }
    }

    /**
     * Writes the shards' matrices from the cars as they're drawn this frame (each render, after the
     * render-rate interpolation has moved them): glass on a car placed from the last simulation step
     * lagged the interpolated car and shimmered along the window edges.
     */
    place() {
        const list = this.shards;
        const synced = this._synced || (this._synced = new Set());
        synced.clear();
        let n = 0;
        for (let i = 0; i < list.length; i++) {
            const s = list[i];
            if (s.vehicle && !synced.has(s.vehicle)) { s.vehicle.mesh.updateMatrixWorld(true); synced.add(s.vehicle); }
            if (s.edge) {
                this._m.compose(s.pos, s.quat, s.scale).premultiply(s.frame.matrixWorld);
                this.mesh.setMatrixAt(n++, this._m);
                continue;
            }
            if (s.vehicle) {
                const L = s.local;
                this._p.set(L.x, L.y, L.z).applyMatrix4(s.vehicle.mesh.matrixWorld);
            } else {
                this._p.set(s.x, s.y, s.z);
            }
            const fade = Math.min(1, s.life / 1.5);
            this._q.setFromEuler(this._e.set(s.rx, s.ry, s.rz));
            this._s.setScalar(s.size * fade);
            this._m.compose(this._p, this._q, this._s);
            this.mesh.setMatrixAt(n++, this._m);
        }
        if (n === 0) {
            if (this.mesh.count === 1 && this._idle) return;
            this.mesh.setMatrixAt(n++, _zeroMatrix);
            this._idle = true;
        } else {
            this._idle = false;
        }
        this.mesh.count = n;
        this.mesh.instanceMatrix.needsUpdate = true;
    }
}

let _shatterNoise = null;

/** Synthesized safety-glass shatter: a crack, a noisy crunch and a spray of tinkles. */
export function playGlassShatter(ctx) {
    if (!ctx) return;
    try {
        if (ctx.state === 'suspended') ctx.resume();
        const t0 = ctx.currentTime + 0.01;
        const out = ctx.createGain();
        out.gain.value = 0.9;
        out.connect(ctx.destination);

        // Noise burst through a high-pass for the crunch (the buffer is made once per context)
        if (!_shatterNoise || _shatterNoise.ctx !== ctx) {
            const len = Math.floor(ctx.sampleRate * 0.5);
            const buf = ctx.createBuffer(1, len, ctx.sampleRate);
            const d = buf.getChannelData(0);
            for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
            _shatterNoise = { ctx, buf };
        }
        const noise = ctx.createBufferSource();
        noise.buffer = _shatterNoise.buf;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 2200;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(1.0, t0);
        ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.45);
        noise.connect(hp).connect(ng).connect(out);
        noise.start(t0);

        // Initial crack (low thump)
        const thump = ctx.createOscillator();
        thump.type = 'triangle';
        thump.frequency.setValueAtTime(180, t0);
        thump.frequency.exponentialRampToValueAtTime(60, t0 + 0.08);
        const tg = ctx.createGain();
        tg.gain.setValueAtTime(0.6, t0);
        tg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);
        thump.connect(tg).connect(out);
        thump.start(t0);
        thump.stop(t0 + 0.15);

        // Tinkling pieces landing
        for (let i = 0; i < 12; i++) {
            const t = t0 + 0.03 + Math.random() * 0.9;
            const o = ctx.createOscillator();
            o.type = 'sine';
            o.frequency.value = 2500 + Math.random() * 6000;
            const g = ctx.createGain();
            const a = 0.05 + Math.random() * 0.12;
            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(a, t + 0.003);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05 + Math.random() * 0.12);
            o.connect(g).connect(out);
            o.start(t);
            o.stop(t + 0.2);
        }
    } catch (e) {
        // Audio is optional
    }
}
