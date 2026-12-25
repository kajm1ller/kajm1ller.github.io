/**
 * js/game/looseThings.js
 *
 * Things lying about that you can pick up (E), carry, and drop or throw (Q, or hold click with one in your hand): tools,
 * glasses and mugs, food and drink (looseFoods.js: eaten with a click like any food), balls, phones, laptops and tablets.
 *
 * - THINGS: the catalogue (non-food). Each is an inventory item (kind 'thing', type 'thing') with a small model built
 *   resting on y = 0 from a few vertex-coloured parts (one draw call; glass parts a second), how it flies (`ball`: a round
 *   collider and its bounce), how much a hit with it hurts (`hit`), and whether it breaks (`breaks`: 'shatter' is gone
 *   in pieces, 'crack' is broken but still there).
 * - Where they are: placementsNear (the street, from cityNav: café tables, benches, lawn chairs, house yards, bar and
 *   restaurant doors, campus doors, park hangouts) and interiorPlacements (inside, from interiorFurnish.js's `tops`:
 *   desks, tables, kitchen counters, coffee tables, bars, workbenches). Both are deterministic (hashed from what's there),
 *   so a café table has the same coffee on it every time you pass; whatever you've taken stays taken (`taken`).
 * - HAND_ITEMS: what people hold (pedestrianScenes.js PROP_PARTS) that you can snatch out of their hands.
 * - Whose it is: the person sitting at it, standing over it, or holding it (and at home, whoever lives there). LooseThings
 *   remembers (`owned`) and they react: they come after you for it (pedestrians.js `confront`), want it back, thank you
 *   if you drop it at their feet, and lose it if you eat it, drink it, throw it, break it or hit them with it (they
 *   square up to you, or storm off). Lines in OWNER_LINES.
 *
 * Local only (not shared in multiplayer), like dropped things.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { registerItem } from './items.js';
import { FURNITURE } from './cityNav.js';
import { DOOR_KIND } from './districts.js';
import { LOOSE_FOODS } from './looseFoods.js';
import { GOODS, shopGoods, PRICES } from './shopGoods.js';

export const THINGS_CONFIG = Object.freeze({
    RADIUS: 46,           // things are placed within this of you (the nearest MAX)
    RESCAN: 7,           // metres walked before looking again
    MAX: 140,             // placed at once (nearest first)
    REACH: 2.2,           // how far you can pick one up from
    OWNER_NEAR: 1.7,      // someone this close to it (sitting at it, standing over it) is whose it is
    HOME_NEAR: 9,         // at home: whoever lives there, this near
    GIVE_BACK: 2.6,       // drop it this near them and they take it back
    CHASE: 16,            // seconds they come after you
    DEMAND_GAP: [4, 6.5], // seconds between "give it back"s
    CARE: 35,             // past this far they don't see what you do with it
    FAR: 9                // m: a phone thrown this far is broken, however it landed (or if it hit hard enough: THINGS brk)
});

// ------------------------------------------------------------------------------------------------ models ----------
const _c = new THREE.Color();
function paint(g, hex) {
    const n = g.attributes.position.count, a = new Float32Array(n * 3);
    _c.setHex(hex);
    for (let i = 0; i < n; i++) { a[i * 3] = _c.r; a[i * 3 + 1] = _c.g; a[i * 3 + 2] = _c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
}
function place(g, x, y, z, rx = 0, ry = 0, rz = 0) {
    if (rx) g.rotateX(rx);
    if (rz) g.rotateZ(rz);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    return g;
}
const bx = (w, h, d, x, y, z, hex, rx, ry, rz) => paint(place(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz), hex);
const cy = (rt, rb, h, x, y, z, hex, seg = 12, rx, ry, rz) => paint(place(new THREE.CylinderGeometry(rt, rb, h, seg), x, y, z, rx, ry, rz), hex);
const sp = (r, x, y, z, hex, sx = 1, sy = 1, sz = 1, seg = 14) => paint(new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7))).scale(sx, sy, sz).translate(x, y, z), hex);
const tor = (R, r, x, y, z, hex, ry = 0) => paint(place(new THREE.TorusGeometry(R, r, 6, 12), x, y, z, 0, ry, 0), hex);
const glassOf = (g) => paint(g, 0xffffff);

const WOOD = 0x8a5a35, STEEL = 0x60656b, CHROME = 0xb8bcc0, BLACK = 0x18181b, SCREEN = 0x1b2430, YELLOW = 0xf2b200, RED = 0xc62828;

/**
 * The non-food things. cat: tool | glass | ball | tech. short: what their owner calls it. hit: damage factor of a hit
 * with it (1 = a brick). ball: { r, bounce } (a round collider). breaks: 'shatter' | 'crack', at `brk` m/s into a surface.
 * build(): { solid: [geometries], glass: [geometries] }, resting on y = 0.
 */
export const THINGS = {
    // ---- tools
    hammer: { name: 'Hammer', short: 'hammer', cat: 'tool', color: WOOD, hit: 1.3, build: () => ({ solid: [bx(0.3, 0.028, 0.032, 0, 0.017, 0, WOOD), bx(0.1, 0.03, 0.036, -0.1, 0.017, 0, BLACK), bx(0.034, 0.034, 0.115, 0.15, 0.017, 0, STEEL)] }) },
    wrench: { name: 'Wrench', short: 'wrench', cat: 'tool', color: CHROME, hit: 1.1, build: () => ({ solid: [bx(0.2, 0.01, 0.024, 0, 0.005, 0, CHROME), bx(0.03, 0.01, 0.055, 0.11, 0.005, 0, CHROME), cy(0.022, 0.022, 0.01, -0.11, 0.005, 0, CHROME)] }) },
    screwdriver: { name: 'Screwdriver', short: 'screwdriver', cat: 'tool', color: RED, hit: 0.6, build: () => ({ solid: [cy(0.016, 0.014, 0.1, -0.05, 0.016, 0, RED, 8, 0, 0, Math.PI / 2), cy(0.004, 0.004, 0.12, 0.06, 0.016, 0, CHROME, 6, 0, 0, Math.PI / 2)] }) },
    drill: { name: 'Cordless Drill', short: 'drill', cat: 'tool', color: YELLOW, hit: 1.4, build: () => ({ solid: [bx(0.09, 0.05, 0.075, 0, 0.025, 0, BLACK), bx(0.042, 0.13, 0.05, 0, 0.115, 0, YELLOW), bx(0.19, 0.07, 0.062, 0.03, 0.21, 0, YELLOW), cy(0.018, 0.021, 0.05, 0.145, 0.21, 0, BLACK, 10, 0, 0, Math.PI / 2), cy(0.004, 0.004, 0.06, 0.2, 0.21, 0, CHROME, 6, 0, 0, Math.PI / 2)] }) },
    tape: { name: 'Tape Measure', short: 'tape measure', cat: 'tool', color: YELLOW, hit: 0.7, build: () => ({ solid: [bx(0.075, 0.07, 0.04, 0, 0.035, 0, YELLOW), bx(0.02, 0.006, 0.03, 0.045, 0.003, 0, CHROME), cy(0.018, 0.018, 0.042, 0, 0.035, 0, BLACK, 10, Math.PI / 2)] }) },
    pliers: { name: 'Pliers', short: 'pliers', cat: 'tool', color: RED, hit: 0.8, build: () => ({ solid: [bx(0.13, 0.012, 0.016, -0.04, 0.006, 0.012, RED, 0, 0.12), bx(0.13, 0.012, 0.016, -0.04, 0.006, -0.012, RED, 0, -0.12), bx(0.06, 0.014, 0.022, 0.06, 0.007, 0, STEEL)] }) },
    // ---- glasses and mugs
    pint: {
        name: 'Pint Glass', short: 'beer', cat: 'glass', color: 0xd99a2b, hit: 0.8, breaks: 'shatter', brk: 4.5,
        build: () => ({ solid: [cy(0.039, 0.03, 0.11, 0, 0.058, 0, 0xd99a2b, 12), cy(0.04, 0.04, 0.016, 0, 0.12, 0, 0xf3ecd8, 12)], glass: [glassOf(cy(0.043, 0.033, 0.15, 0, 0.075, 0, 0, 14))] })
    },
    wineGlass: {
        name: 'Wine Glass', short: 'wine', cat: 'glass', color: 0x6a0d1a, hit: 0.5, breaks: 'shatter', brk: 3.5,
        build: () => ({ solid: [sp(0.033, 0, 0.12, 0, 0x6a0d1a, 1, 0.6, 1, 12)], glass: [glassOf(cy(0.035, 0.035, 0.004, 0, 0.002, 0, 0, 14)), glassOf(cy(0.004, 0.004, 0.09, 0, 0.047, 0, 0, 6)), glassOf(sp(0.04, 0, 0.13, 0, 0, 1, 1.2, 1, 14))] })
    },
    waterGlass: {
        name: 'Glass of Water', short: 'water', cat: 'glass', color: 0x9fcde2, hit: 0.6, breaks: 'shatter', brk: 4,
        build: () => ({ solid: [cy(0.032, 0.028, 0.075, 0, 0.042, 0, 0x9fcde2, 12)], glass: [glassOf(cy(0.036, 0.031, 0.11, 0, 0.055, 0, 0, 14))] })
    },
    mug: {
        name: 'Coffee Mug', short: 'mug', cat: 'glass', color: 0xe8e2d4, hit: 0.8, breaks: 'shatter', brk: 5.5,
        build: () => ({ solid: [cy(0.04, 0.038, 0.095, 0, 0.0475, 0, 0xe8e2d4, 14), tor(0.026, 0.008, 0.046, 0.05, 0, 0xe8e2d4), cy(0.036, 0.036, 0.004, 0, 0.088, 0, 0x3b2314, 12)] })
    },
    // ---- balls
    basketball: { name: 'Basketball', short: 'ball', cat: 'ball', color: 0xd9662b, hit: 0.35, ball: { r: 0.12, bounce: 0.78 }, build: () => ({ solid: [sp(0.12, 0, 0.12, 0, 0xd9662b, 1, 1, 1, 16), tor(0.121, 0.003, 0, 0.12, 0, BLACK)] }) },
    soccer: { name: 'Soccer Ball', short: 'ball', cat: 'ball', color: 0xf2f2f2, hit: 0.3, ball: { r: 0.11, bounce: 0.65 }, build: () => ({ solid: [sp(0.11, 0, 0.11, 0, 0xf2f2f2, 1, 1, 1, 16), ...[[0, 1, 0], [0.9, 0.3, 0.3], [-0.6, 0.3, 0.7], [-0.4, 0.2, -0.85], [0.3, -0.9, 0.2], [0.5, 0.1, -0.85]].map(([a, b, c]) => { const l = Math.hypot(a, b, c); return sp(0.035, a / l * 0.1, 0.11 + b / l * 0.1, c / l * 0.1, BLACK, 1, 1, 1, 8); })] }) },
    football: { name: 'Football', short: 'football', cat: 'ball', color: 0x7a3f1d, hit: 0.35, ball: { r: 0.085, bounce: 0.45 }, build: () => ({ solid: [sp(0.085, 0, 0.085, 0, 0x7a3f1d, 1, 1, 1.75, 14), bx(0.01, 0.006, 0.08, 0, 0.17, 0, 0xf4f4f4)] }) },
    baseball: { name: 'Baseball', short: 'ball', cat: 'ball', color: 0xf4f1e6, hit: 0.9, ball: { r: 0.037, bounce: 0.5 }, build: () => ({ solid: [sp(0.037, 0, 0.037, 0, 0xf4f1e6, 1, 1, 1, 12), tor(0.037, 0.002, 0, 0.037, 0, 0xc62828, 0.6)] }) },
    tennis: { name: 'Tennis Ball', short: 'ball', cat: 'ball', color: 0xd4e157, hit: 0.15, ball: { r: 0.033, bounce: 0.75 }, build: () => ({ solid: [sp(0.033, 0, 0.033, 0, 0xd4e157, 1, 1, 1, 12)] }) },
    volleyball: { name: 'Volleyball', short: 'ball', cat: 'ball', color: 0xf5f0d8, hit: 0.25, ball: { r: 0.105, bounce: 0.68 }, build: () => ({ solid: [sp(0.105, 0, 0.105, 0, 0xf5f0d8, 1, 1, 1, 16), tor(0.106, 0.012, 0, 0.105, 0, 0x2b5fb0), tor(0.106, 0.012, 0, 0.105, 0, 0xf2c230, Math.PI / 2)] }) },
    // ---- phones and computers
    phone: { name: 'Phone', short: 'phone', cat: 'tech', color: BLACK, hit: 0.5, breaks: 'crack', brk: 7, build: () => ({ solid: [bx(0.072, 0.008, 0.15, 0, 0.004, 0, BLACK), bx(0.066, 0.001, 0.14, 0, 0.0085, 0, SCREEN)] }) },
    laptop: { name: 'Laptop', short: 'laptop', cat: 'tech', color: 0xa9adb3, hit: 1.4, breaks: 'crack', brk: 6, build: () => ({ solid: [bx(0.32, 0.012, 0.22, 0, 0.006, 0, 0x9ea2a8), bx(0.32, 0.008, 0.22, 0, 0.016, 0, 0xb7bbc0), cy(0.018, 0.018, 0.001, 0, 0.0205, 0, 0xe8e8ea, 12)] }) },
    tablet: { name: 'Tablet', short: 'tablet', cat: 'tech', color: 0x2a2a2e, hit: 0.8, breaks: 'crack', brk: 6.5, build: () => ({ solid: [bx(0.245, 0.007, 0.17, 0, 0.0035, 0, 0x2a2a2e), bx(0.23, 0.001, 0.155, 0, 0.0075, 0, SCREEN)] }) },
    controller: { name: 'Game Controller', short: 'controller', cat: 'tech', color: 0x1c1c1f, hit: 0.5, breaks: 'crack', brk: 9, build: () => ({ solid: [bx(0.11, 0.028, 0.06, 0, 0.018, 0, 0x1c1c1f), sp(0.03, 0.05, 0.02, 0.018, 0x1c1c1f, 1, 0.7, 1.3, 10), sp(0.03, -0.05, 0.02, 0.018, 0x1c1c1f, 1, 0.7, 1.3, 10), cy(0.008, 0.008, 0.01, 0.03, 0.035, -0.008, 0x3a6fd8, 8), cy(0.008, 0.008, 0.01, -0.025, 0.035, -0.008, 0x444444, 8)] }) },
    ...GOODS({ bx, cy, sp, tor, glassOf }),     // (what shops sell: shopGoods.js)
    keyboard: { name: 'Keyboard', short: 'keyboard', cat: 'tech', color: 0x2b2b2f, hit: 0.8, breaks: 'crack', brk: 8, build: () => ({ solid: [bx(0.44, 0.02, 0.14, 0, 0.01, 0, 0x2b2b2f), bx(0.42, 0.006, 0.12, 0, 0.023, 0, 0x45454c)] }) }
};
export const THING_IDS = Object.keys(THINGS);

/** Everything that can be lying about: the things, and the foods (drugs.js DRUGS entries). */
export const isThing = (id) => !!THINGS[id];
export const isLooseFood = (id) => !!LOOSE_FOODS[id];

const ICON_DRAW = {
    ball: (g, w, h, c) => { g.fillStyle = c; g.beginPath(); g.arc(w / 2, h / 2, h * 0.36, 0, 7); g.fill(); },
    glass: (g, w, h, c) => { g.fillStyle = 'rgba(220,240,250,0.5)'; g.fillRect(w / 2 - h * 0.2, h * 0.14, h * 0.4, h * 0.72); g.fillStyle = c; g.fillRect(w / 2 - h * 0.18, h * 0.36, h * 0.36, h * 0.48); },
    tech: (g, w, h, c) => { g.fillStyle = c; g.fillRect(w / 2 - h * 0.42, h * 0.2, h * 0.84, h * 0.6); g.fillStyle = '#3a5a7a'; g.fillRect(w / 2 - h * 0.36, h * 0.26, h * 0.72, h * 0.48); },
    goods: (g, w, h, c) => { g.fillStyle = c; g.fillRect(w / 2 - h * 0.34, h * 0.22, h * 0.68, h * 0.62); g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillRect(w / 2 + h * 0.08, h * 0.12, h * 0.2, h * 0.3); },     // (with its price tag)
    tool: (g, w, h, c) => { g.fillStyle = '#8a5a35'; g.fillRect(w / 2 - h * 0.4, h * 0.45, h * 0.8, h * 0.12); g.fillStyle = c; g.fillRect(w / 2 + h * 0.25, h * 0.22, h * 0.16, h * 0.56); }
};
for (const id of THING_IDS) {
    const T = THINGS[id], css = '#' + T.color.toString(16).padStart(6, '0');
    registerItem({ id, name: T.name, kind: 'thing', type: 'thing', stackable: false, maxStack: 1, hotbar: true, droppable: true,
        desc: `${T.cat === 'ball' ? 'Throw it, kick it.' : T.breaks === 'shatter' ? 'Breaks if you throw it.' : T.breaks === 'crack' ? 'Fragile.' : 'Heavy enough to hurt.'} Hold Q or click to throw.`,
        iconColor: T.color, damage: 0, fireRate: 0, range: 0, spread: 0, projectileSpeed: 0, sound: null,
        drawIcon: (g, w, h) => ICON_DRAW[T.cat](g, w, h, css) });
}

/** What someone's holding (pedestrianScenes.js PROP_PARTS) that you can take off them: the item it is. */
export const HAND_ITEMS = { phone: 'phone', cup: 'lf_redcup', bottle: 'beer', notebook: null };

// ------------------------------------------------------------------------------------------------ where ----------
/** A hash of (i, salt) in [0, 1). */
export function hash01(i, salt) {
    let h = Math.imul((i | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((salt | 0) + 0x632be5ab, 0xc2b2ae35);
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
}
/** A whole number from a string (a building's key), for hash01. */
export function keySeed(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return (h >>> 0) % 1000003;
}
/** A weighted pick from [[id, weight], ...] with u in [0, 1). */
export function pickWeighted(table, u) {
    let tot = 0;
    for (const [, w] of table) tot += w;
    let x = u * tot;
    for (const [id, w] of table) { if ((x -= w) < 0) return id; }
    return table[table.length - 1][0];
}

/**
 * What turns up where: `chance` of anything, up to `n`, from `pick`. On the street (from cityNav) and inside (from
 * interiorFurnish.js tops, by what the top is and what kind of building it's in).
 */
export const SPOTS = {
    patio: { chance: 0.85, n: 3, pick: [['lf_coffee', 4], ['lf_iced', 2], ['mug', 2.5], ['pint', 2], ['wineGlass', 1.2], ['waterGlass', 2], ['lf_burger', 1.5], ['lf_fries', 1.5], ['lf_slice', 1], ['lf_sandwich', 1], ['lf_cookie', 0.6], ['phone', 2], ['laptop', 1.2], ['tablet', 0.8]] },
    bench: { chance: 0.45, n: 2, pick: [['phone', 2.5], ['lf_coffee', 3], ['soda', 2], ['lf_chips', 1.5], ['lf_sandwich', 1], ['tablet', 0.6], ['tennis', 0.6], ['waterGlass', 0.3]] },
    lawn: { chance: 0.5, n: 2, pick: [['beer', 3], ['soda', 2], ['pint', 0.8], ['phone', 1], ['football', 1], ['lf_chips', 1.2], ['lf_redcup', 1]] },
    house: { chance: 0.5, n: 3, pick: [['basketball', 3], ['football', 2], ['soccer', 3], ['baseball', 1], ['tennis', 1], ['volleyball', 0.8], ['hammer', 0.7], ['wrench', 0.7], ['screwdriver', 0.5], ['tape', 0.5], ['drill', 0.3], ['pliers', 0.4]] },
    apartment: { chance: 0.35, n: 2, pick: [['basketball', 1], ['soccer', 1], ['beer', 0.8], ['soda', 0.8], ['lf_chips', 0.5], ['lf_redcup', 0.6]] },
    bar: { chance: 0.85, n: 3, pick: [['pint', 4], ['beer', 3], ['lf_redcup', 1], ['waterGlass', 0.8], ['wineGlass', 0.5], ['phone', 0.5]] },
    food: { chance: 0.6, n: 2, pick: [['lf_coffee', 2], ['soda', 2], ['lf_fries', 1.5], ['lf_burger', 1], ['lf_iced', 1], ['lf_slice', 1]] },
    shop: { chance: 0.3, n: 1, pick: [['lf_coffee', 1], ['soda', 1], ['phone', 0.3]] },
    campus: { chance: 0.5, n: 2, pick: [['laptop', 1], ['tablet', 1], ['lf_coffee', 2], ['soccer', 1], ['tennis', 0.5], ['phone', 0.5], ['lf_iced', 1]] },
    work: { chance: 0.3, n: 2, pick: [['wrench', 1], ['hammer', 1], ['drill', 0.6], ['screwdriver', 0.8], ['tape', 0.6], ['lf_coffee', 1]] },
    // dropped on the sidewalk (nobody's: a lost phone is a lost phone)
    walk: { chance: 0.035, n: 1, pick: [['soda', 3], ['beer', 2], ['lf_coffee', 2], ['lf_redcup', 1.5], ['lf_chips', 1.5], ['lf_fries', 0.8], ['tennis', 0.8], ['phone', 0.4], ['screwdriver', 0.3], ['waterGlass', 0.3]] },
    park: { chance: 0.55, n: 2, pick: [['soccer', 3], ['football', 2], ['volleyball', 1], ['tennis', 1], ['baseball', 1.5], ['basketball', 1], ['phone', 0.3], ['lf_chips', 0.5], ['soda', 0.5], ['beer', 0.4]] },
    // inside (interiorFurnish.js top kinds), `home` / `food` / `work` by the building
    desk: { chance: 0.85, n: 2, pick: [['laptop', 3], ['phone', 2], ['mug', 3], ['tablet', 1], ['lf_coffee', 1.5], ['waterGlass', 1], ['controller', 0.6]] },
    deskHome: { chance: 0.85, n: 2, pick: [['laptop', 3], ['phone', 2], ['mug', 2], ['controller', 1.5], ['tablet', 1], ['soda', 1], ['lf_chips', 0.8], ['waterGlass', 1]] },
    table: { chance: 0.55, n: 2, pick: [['mug', 2], ['waterGlass', 2], ['phone', 1.5], ['laptop', 1], ['lf_slice', 1], ['lf_sandwich', 1], ['tablet', 0.6]] },
    tableFood: { chance: 0.7, n: 3, pick: [['waterGlass', 3], ['wineGlass', 1.2], ['pint', 1], ['lf_burger', 2], ['lf_fries', 2], ['lf_slice', 1.5], ['lf_sandwich', 1], ['mug', 1], ['soda', 1], ['phone', 1]] },
    coffee: { chance: 0.85, n: 2, pick: [['controller', 3], ['phone', 2], ['mug', 2], ['tablet', 1], ['beer', 1], ['soda', 1], ['lf_chips', 1.5], ['lf_slice', 0.6]] },
    side: { chance: 0.5, n: 1, pick: [['phone', 2], ['mug', 2], ['waterGlass', 1], ['tablet', 0.5]] },
    kitchen: { chance: 0.85, n: 3, pick: [['mug', 2], ['waterGlass', 2], ['wineGlass', 0.6], ['lf_sandwich', 1], ['soda', 1], ['beer', 0.6], ['lf_cookie', 0.8], ['phone', 0.6], ['lf_slice', 0.6]] },
    counter: { chance: 0.5, n: 1, pick: [['phone', 1], ['lf_coffee', 2], ['mug', 1], ['waterGlass', 0.5]] },
    bartop: { chance: 0.95, n: 4, pick: [['pint', 4], ['wineGlass', 1.2], ['waterGlass', 1], ['lf_redcup', 0.5], ['phone', 0.6]] },
    bench_work: { chance: 0.95, n: 4, pick: [['hammer', 3], ['wrench', 3], ['screwdriver', 2], ['drill', 2], ['tape', 2], ['pliers', 2], ['mug', 0.5]] }
};
const DOOR_SPOTS = { [DOOR_KIND.HOUSE]: 'house', [DOOR_KIND.APARTMENT]: 'apartment', [DOOR_KIND.SHOP]: 'shop', [DOOR_KIND.FOOD]: 'food', [DOOR_KIND.BAR]: 'bar', [DOOR_KIND.CAMPUS]: 'campus', [DOOR_KIND.OTHER]: 'work' };

const _list = [];
/**
 * Where things lie within r of (x, z), from the city's street furniture, doors and park spots: [{ key, id, x, z, top (height
 * above the ground: on a table, a bench), yaw, spot }]. The same every time for the same place.
 */
export function placementsNear(nav, x, z, r, out = []) {
    out.length = 0;
    if (!nav) return out;
    const add = (key, id, px, pz, top, yaw, spot) => out.push({ key, id, x: px, z: pz, top, yaw, spot });
    const fill = (S, i, salt, keyBase, at) => {
        if (hash01(i, salt) >= S.chance) return;
        const n = 1 + Math.floor(hash01(i, salt + 1) * S.n);
        for (let k = 0; k < n; k++) {
            const u = hash01(i, salt + 10 + k * 7), v = hash01(i, salt + 11 + k * 7), w = hash01(i, salt + 12 + k * 7);
            const id = pickWeighted(S.pick, hash01(i, salt + 13 + k * 7));
            const p = at(u, v, k);
            if (p) add(`${keyBase}${i}:${k}`, id, p[0], p[1], p[2], w * Math.PI * 2, S);
        }
    };
    // café tables, benches, lawn chairs
    if (nav.furnitureNear) {
        nav.furnitureNear(x, z, r, _list);
        for (const i of _list) {
            const t = nav.furnType[i], fx = nav.furnX[i], fz = nav.furnZ[i], yaw = nav.furnYaw[i], c = Math.cos(yaw), s = Math.sin(yaw);
            if (t === FURNITURE.PATIO_TABLE) {
                // round the umbrella pole, on the top (0.76 m)
                fill(SPOTS.patio, i, 101, 'f', (u, v) => { const a = u * Math.PI * 2, d = 0.12 + v * 0.2; return [fx + Math.cos(a) * d, fz + Math.sin(a) * d, 0.76]; });
            } else if (t === FURNITURE.BENCH) {
                // along the seat (0.47 m), 1.6 m long across its local x
                fill(SPOTS.bench, i, 202, 'f', (u) => { const a = (u - 0.5) * 1.3; return [fx + c * a, fz - s * a, 0.47]; });
            } else if (t === FURNITURE.LAWN_CHAIR) {
                // on the grass beside it
                fill(SPOTS.lawn, i, 303, 'f', (u, v) => { const side = u < 0.5 ? -1 : 1, a = side * (0.42 + v * 0.25); return [fx + c * a, fz - s * a, 0]; });
            }
        }
    }
    // outside doors: a yard's balls and tools, glasses on a bar's step, a coffee left at a café
    if (nav.doorsInRing && nav.doorCount) {
        nav.doorsInRing(x, z, 0, r, _list);
        for (const i of _list) {
            const S = SPOTS[DOOR_SPOTS[nav.doorKind[i]]];
            if (!S) continue;
            const dx0 = nav.doorX[i], dz0 = nav.doorZ[i], a = nav.doorAccess[i];
            let ox = 0, oz = 1, len = 0;
            if (a >= 0 && nav.nodeX) { ox = nav.nodeX[a] - dx0; oz = nav.nodeZ[a] - dz0; len = Math.hypot(ox, oz); }
            if (len > 0.3) { ox /= len; oz /= len; } else { ox = 0; oz = 1; len = 4; }
            const yard = S === SPOTS.house;
            fill(S, i, 404 + nav.doorKind[i] * 31, 'd', (u, v) => {
                // out from the door towards the sidewalk (never past it), off to one side
                const out = Math.min(len * (yard ? 0.75 : 0.5), (yard ? 2 : 0.9) + u * (yard ? 3.5 : 1.4)), side = (v - 0.5) * (yard ? 4 : 1.8);
                return [dx0 + ox * out - oz * side, dz0 + oz * out + ox * side, 0];
            });
        }
    }
    // grassy spots in parks: a ball someone left
    if (nav.hangoutsInRing && nav.hangoutCount) {
        nav.hangoutsInRing(x, z, 0, r, _list);
        for (const i of _list) fill(SPOTS.park, i, 505, 'h', (u, v) => { const a = u * Math.PI * 2, d = v * 3; return [nav.hangX[i] + Math.cos(a) * d, nav.hangZ[i] + Math.sin(a) * d, 0]; });
    }
    // the sidewalks: something someone dropped, at the edge of the path (not on a crossing)
    if (nav.walkNodesInRing && nav.adjStart) {
        nav.walkNodesInRing(x, z, 0, r, _list);
        for (const i of _list) {
            const k0 = nav.adjStart[i], k1 = nav.adjEnd ? nav.adjEnd[i] : nav.adjStart[i + 1];
            if (k1 <= k0) continue;
            let cross = false;
            for (let k = k0; k < k1; k++) if (nav.adjKind[k]) cross = true;
            if (cross) continue;
            const j = nav.adjNode[k0];
            fill(SPOTS.walk, i, 707, 'w', (u, v) => {
                let ex = nav.nodeX[j] - nav.nodeX[i], ez = nav.nodeZ[j] - nav.nodeZ[i];
                const l = Math.hypot(ex, ez) || 1;
                ex /= l; ez /= l;
                const along = u * Math.min(l, 4), side = (v < 0.5 ? -1 : 1) * 0.7;
                return [nav.nodeX[i] + ex * along - ez * side, nav.nodeZ[i] + ez * along + ex * side, 0];
            });
        }
    }
    return out;
}

/**
 * Inside a building (interiors.js): what's on each top. tops: [{ kind, y (world), at(fu, fv) -> [x, z] (fractions of the
 * top), w, d, g, i }], prof: the building's profile, key: the building's (or flat's) key, seed. Returns placements as
 * placementsNear's, with `y` (world) instead of `top`, `g` (the furniture group: whoever sits at it owns it).
 */
export function interiorPlacements(tops, prof, key, seed = 0, shop = null) {
    const out = [];
    // a shop's shelves: what it sells, side by side, each with its price (`price`: it's the shop's till you pay)
    const stock = tops.filter((T) => T.kind === 'stock');
    if (stock.length) {
        const goods = shopGoods(shop, seed), per = Math.max(1, stock.length / 60), n = Math.min(60, stock.length);     // (60 shelves' worth: a few big shops have more)
        for (let q = 0; q < n; q++) {
            const T = stock[Math.floor(q * per)], i = (T.i | 0) + (seed | 0) * 7919, long = Math.max(T.w, T.d), many = Math.max(1, Math.min(4, Math.floor(long / 0.3)));
            const run = goods[Math.floor(hash01(i, 640) * goods.length)];     // (a stretch of shelf is mostly one thing)
            for (let k = 0; k < many; k++) {
                const id = hash01(i, 641 + k) < 0.7 ? run : goods[Math.floor(hash01(i, 651 + k) * goods.length)], f = (k + 0.5) / many;
                const [px, pz] = T.w >= T.d ? T.at(f, 0.5) : T.at(0.5, f);
                out.push({ key: `${key}|${T.i}:s${k}`, id, x: px, z: pz, y: T.y, yaw: (T.w >= T.d ? 0 : Math.PI / 2) + (hash01(i, 661 + k) - 0.5) * 0.3, spot: null, g: T.g, price: PRICES[id] || 5 });
            }
        }
    }
    const home = prof === 'house' || prof === 'apartment';
    const food = prof === 'restaurant' || prof === 'bar' || prof === 'cafe' || prof === 'fastfood';
    for (const T of tops) {
        const S = T.kind === 'desk' ? (home ? SPOTS.deskHome : SPOTS.desk)
            : T.kind === 'table' ? (food ? SPOTS.tableFood : SPOTS.table)
                : T.kind === 'bar' ? SPOTS.bartop : T.kind === 'workbench' ? SPOTS.bench_work : SPOTS[T.kind];
        if (!S) continue;
        const i = (T.i | 0) + (seed | 0) * 7919;
        if (hash01(i, 601) >= S.chance) continue;
        // (a longer top holds more: a bar, a kitchen run)
        const n = 1 + Math.floor(hash01(i, 602) * S.n) + Math.min(2, Math.floor(Math.max(T.w, T.d) / 2));
        for (let k = 0; k < n; k++) {
            const u = 0.12 + 0.76 * hash01(i, 610 + k * 5), v = 0.2 + 0.6 * hash01(i, 611 + k * 5);
            const [px, pz] = T.at(u, v);
            out.push({ key: `${key}|${T.i}:${k}`, id: pickWeighted(S.pick, hash01(i, 612 + k * 5)), x: px, z: pz, y: T.y, yaw: hash01(i, 613 + k * 5) * Math.PI * 2, spot: S, g: T.g, home });
        }
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ owners ----------
/** What owners say. {it} is the thing (`short`). */
export const OWNER_LINES = {
    take: ['Hey! That\'s my {it}!', 'Uh, excuse me? My {it}?', 'Did you just take my {it}?', 'Whoa, whoa. Give me back my {it}.', 'Are you serious right now? That\'s mine!', 'Hey! Put that down!'],
    takeHome: ['Put that down. That\'s not yours.', 'Excuse me, that\'s my {it}!', 'What are you doing with my {it}?', 'Hey! Don\'t touch my stuff!'],
    snatch: ['Hey! Give that back!', 'Did you just grab my {it}?!', 'What the hell? My {it}!', 'Dude! I was using that!'],
    demand: ['Give it back.', 'I\'m not kidding. Give me my {it}.', 'Seriously, hand it over.', 'Come on, just give it back.', 'I will call the cops. Give it back.', 'You think this is funny?'],
    thanks: ['...Thanks. Weirdo.', 'Don\'t do that again.', 'Thank you. Freak.', 'Okay. We\'re good. Just go.', 'What is wrong with you?'],
    eat: ['Are you EATING my {it}?!', 'Dude! That was my {it}!', 'You\'re actually eating it. Wow.', 'I was gonna finish that!', 'Unbelievable. My {it}!'],
    drink: ['Did you just drink my {it}?!', 'That\'s my drink, man!', 'Gross! I\'m not drinking that now.', 'Hey! That was mine!'],
    throw: ['Why would you throw my {it}?!', 'What is WRONG with you?!', 'Hey! That\'s my {it}!', 'Are you insane?!'],
    throwPhone: ['Oh my god, no!', 'Oh my God, no no no!', 'No no no no! My phone!', 'Oh my god! NO!', 'Noooo! Oh my god!', 'Oh my god, my phone!'],
    lookBroke: ['It\'s broken! The whole screen\'s shattered!', 'You broke it! It won\'t even turn on!', 'It\'s dead. You killed my {it}!', 'Look at this! It\'s cracked to hell!', 'It\'s broken. You broke my {it}!'],
    lookFine: ['It still works. You\'re lucky.', 'Not a scratch. You got lucky, asshole.', 'Okay. It\'s okay. It still turns on.', 'It\'s fine. No thanks to you.'],
    stuck: ['How am I supposed to get that?!', 'Great. It\'s gone. You owe me a {it}!'],
    ranOff: ['Yeah, you better run!', 'You owe me a new {it}!', 'I\'m gonna find you!'],
    broke: ['You broke my {it}! You\'re paying for that!', 'That was a brand new {it}!', 'Oh my God. My {it}. It\'s ruined.', 'You\'re gonna pay for that!'],
    shatter: ['Real mature.', 'You owe me a drink!', 'Great. Glass everywhere.', 'Are you kidding me?!'],
    hitWith: ['You threw my own {it} at me?!', 'Ow! With my own {it}?!'],
    dropped: ['You\'re just gonna drop it there? Pick it up!', 'Wow. Okay. Nice.', 'Don\'t just leave it on the ground!'],
    gaveUp: ['Fine! Keep it, you freak!', 'Unbelievable.', 'Thief! Somebody stop them!', 'Enjoy my {it}, jerk!'],
    letGo: ['Whatever. Keep it.', 'Freak.', 'I\'m too tired for this.'],
    fight: ['That\'s it.', 'Alright, you asked for it.', 'Oh, you\'re done.', 'Okay. Now you\'re getting hit.']
};
export function ownerLine(kind, it, u = Math.random()) {
    const L = OWNER_LINES[kind];
    return L[Math.floor(u * L.length) % L.length].replace(/\{it\}/g, it);
}
/** What someone calls one of their things. */
export function shortName(id, defs = null) {
    if (THINGS[id]) return THINGS[id].short;
    if (LOOSE_FOODS[id]) return LOOSE_FOODS[id].short;
    if (id === 'beer') return 'beer';
    if (id === 'soda') return 'soda';
    const d = defs && defs[id];
    return d ? (d.alcohol ? 'drink' : 'food') : 'stuff';
}
const DRINKY = (id, defs) => !!(defs && defs[id] && (defs[id].alcohol || defs[id].method === 'can' || defs[id].method === 'bottle' || defs[id].shape === 'drinkcup'));

// ------------------------------------------------------------------------------------------------ sound ----------
/**
 * A thing hitting something, made up on the spot (Web Audio `ac`): 'shatter' (glass going: a crack, then tinkling bits),
 * 'crack' (a screen or a case cracking), 'bounce' (a ball), 'knock' (anything else landing). `gain` 0..1.
 */
export function thingSound(ac, kind, gain = 1) {
    if (!ac) return;
    try {
        const t = ac.currentTime + 0.005, out = ac.createGain();
        out.gain.value = Math.min(1, gain);
        out.connect(ac.destination);
        const noise = (at, dur, f, q, peak, type = 'highpass') => {
            const n = Math.ceil(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
            for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
            const s = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain();
            s.buffer = buf; fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = peak;
            s.connect(fl).connect(g).connect(out);
            s.start(at);
        };
        const ping = (at, f, dur, peak) => {
            const o = ac.createOscillator(), g = ac.createGain();
            o.type = 'sine'; o.frequency.value = f;
            g.gain.setValueAtTime(peak, at); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
            o.connect(g).connect(out);
            o.start(at); o.stop(at + dur + 0.02);
        };
        if (kind === 'shatter') {
            noise(t, 0.18, 2500, 0.7, 0.9);
            for (let i = 0; i < 9; i++) ping(t + 0.03 + Math.random() * 0.4, 3000 + Math.random() * 4500, 0.05 + Math.random() * 0.12, 0.05 + Math.random() * 0.06);
        } else if (kind === 'crack') {
            noise(t, 0.08, 1800, 1.2, 0.8);
            noise(t + 0.02, 0.15, 600, 0.8, 0.35, 'bandpass');
        } else if (kind === 'bounce') {
            const o = ac.createOscillator(), g = ac.createGain();
            o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.12);
            g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
            o.connect(g).connect(out); o.start(t); o.stop(t + 0.2);
            noise(t, 0.04, 900, 0.7, 0.25, 'bandpass');
        } else {
            noise(t, 0.07, 700, 0.9, 0.6, 'bandpass');
        }
    } catch (e) { /* (no audio) */ }
}

// ------------------------------------------------------------------------------------------------ the system ----------
const GONE = new Set(['ragdoll', 'dying', 'dead', 'carjacked', 'held', 'downed']);
const _v = new THREE.Vector3();

export class LooseThings {
    /**
     * @param {Object} o { scene, nav, groundAt(x, z), foods: drugs.js DRUGS (for names), buildFood(id) -> Object3D,
     *   people() -> peds, hooks: { say(ped, text), emote(ped, type, secs), confront(ped, secs, onEnd) -> bool,
     *   endConfront(ped, then), fight(ped) -> bool, giveBack(ped, id), fetch(ped, h) -> bool (they go after it:
     *   pedestrians.js fetchThing), inHand(ped, on) (the broken phone in it, or put away) } }
     */
    constructor(o = {}) {
        this.o = o;
        this.nav = o.nav || null;
        this.hooks = o.hooks || {};
        this.foods = o.foods || null;
        this.root = new THREE.Group();
        this.root.name = 'loose_things';
        if (o.scene) o.scene.add(this.root);
        this.placed = new Map();       // key -> placement (+ group, half)
        this.taken = new Set();        // keys picked up / knocked away (they don't come back)
        this.inside = [];              // interiors.js placements (and their plan)
        this.owned = [];               // { id, ped, short, mood, t }
        this._at = { x: Infinity, z: Infinity };
        this._geo = new Map();
        this._foods = new Map();   // food id -> { model, half }: built once (a drug model is a few ms), cloned per placement
        this._mats = null;
        this._scan = [];
        this.time = 0;
    }

    _materials() {
        if (!this._mats) {
            this._mats = {
                solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.08 }),
                glass: new THREE.MeshStandardMaterial({ color: 0xe6f2f7, transparent: true, opacity: 0.32, roughness: 0.05, metalness: 0.1, depthWrite: false })
            };
        }
        return this._mats;
    }

    _geometry(id) {
        let G = this._geo.get(id);
        if (G) return G;
        const B = THINGS[id].build();
        const solid = mergeGeometries(B.solid);
        const glass = B.glass && B.glass.length ? mergeGeometries(B.glass) : null;
        // centred on its box (a physics body's origin), resting on y = 0 before that
        const box = new THREE.Box3().setFromBufferAttribute(solid.attributes.position);
        if (glass) box.union(new THREE.Box3().setFromBufferAttribute(glass.attributes.position));
        const c = box.getCenter(new THREE.Vector3());
        solid.translate(-c.x, -c.y, -c.z);
        if (glass) glass.translate(-c.x, -c.y, -c.z);
        G = { solid, glass, half: box.getSize(new THREE.Vector3()).multiplyScalar(0.5).max(new THREE.Vector3(0.01, 0.01, 0.01)) };
        this._geo.set(id, G);
        return G;
    }

    /** A model of `id` (a thing or a food), centred on its box: { group, half }. */
    model(id) {
        if (THINGS[id]) {
            const G = this._geometry(id), M = this._materials(), group = new THREE.Group();
            const m = new THREE.Mesh(G.solid, M.solid);
            m.castShadow = true;
            group.add(m);
            if (G.glass) { const g = new THREE.Mesh(G.glass, M.glass); g.renderOrder = 2; group.add(g); }
            group.userData.thing = id;
            return { group, half: G.half.clone() };
        }
        let F = this._foods.get(id);
        if (!F) {
            const model = this.o.buildFood ? this.o.buildFood(id) : new THREE.Group();
            model.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(model);
            if (box.isEmpty()) box.set(new THREE.Vector3(-0.05, -0.05, -0.05), new THREE.Vector3(0.05, 0.05, 0.05));
            model.position.sub(box.getCenter(new THREE.Vector3()));
            model.traverse((m) => { if (m.isMesh) m.castShadow = true; });
            F = { model, half: box.getSize(new THREE.Vector3()).multiplyScalar(0.5).max(new THREE.Vector3(0.01, 0.01, 0.01)) };
            this._foods.set(id, F);
        }
        const group = new THREE.Group();
        group.add(F.model.clone());
        return { group, half: F.half.clone() };
    }

    /** How it flies (propPhysics.add opts). */
    bodyOpts(id) {
        const T = THINGS[id];
        if (T && T.ball) return { sphere: T.ball.r, bounce: T.ball.bounce, friction: 0.4 };
        return {};
    }

    /** One of every material, for game.html to compile at load. */
    warmRoot() {
        const g = new THREE.Group();
        for (const id of ['pint', 'phone']) g.add(this.model(id).group);
        this.shards(new THREE.Vector3(), new THREE.Vector3(), false, -1e3);
        this.shards(new THREE.Vector3(), new THREE.Vector3(), true, -1e3);
        for (const b of this._bits.splice(0)) { this.root.remove(b.m); g.add(b.m); }
        return g;
    }

    name(id) { return THINGS[id] ? THINGS[id].name : (this.foods && this.foods[id] ? this.foods[id].name : id); }
    short(id) { return shortName(id, this.foods); }

    // ---- broken glass
    /** Bits of glass (or a mug) flying from (pos), on with `vel`, lying where they land for a while. */
    shards(pos, vel, ceramic = false, floorY = null) {
        if (!this.o.scene) return;
        if (!this._shardGeo) {
            this._shardGeo = new THREE.BufferGeometry();
            this._shardGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.022, 0.004, 0.008, 0.006, 0.002, 0.026], 3));
            this._shardGeo.computeVertexNormals();
            this._shardMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1, metalness: 0.2, side: THREE.DoubleSide, transparent: true, opacity: 0.75 });
            this._chipMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.4, side: THREE.DoubleSide });
        }
        this._bits = this._bits || [];
        const g = floorY ?? (this.o.groundAt ? this.o.groundAt(pos.x, pos.z) : pos.y - 0.1);
        const mat = ceramic ? this._chipMat : this._shardMat;
        for (let i = 0; i < 12; i++) {
            const m = new THREE.Mesh(this._shardGeo, mat);
            m.position.copy(pos);
            m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
            const s = 0.6 + Math.random() * 1.2;
            m.scale.setScalar(s);
            this.root.add(m);
            this._bits.push({ m, v: new THREE.Vector3(vel.x * 0.3 + (Math.random() - 0.5) * 2.4, 0.6 + Math.random() * 1.8, vel.z * 0.3 + (Math.random() - 0.5) * 2.4), floor: g + 0.004, life: 25 + Math.random() * 10 });
        }
        while (this._bits.length > 120) { const b = this._bits.shift(); this.root.remove(b.m); }
    }

    _updateBits(dt) {
        if (!this._bits || !this._bits.length) return;
        for (let i = this._bits.length - 1; i >= 0; i--) {
            const b = this._bits[i];
            if ((b.life -= dt) <= 0) { this.root.remove(b.m); this._bits.splice(i, 1); continue; }
            if (b.v) {
                b.v.y -= 9.8 * dt;
                b.m.position.addScaledVector(b.v, dt);
                b.m.rotation.x += dt * 9; b.m.rotation.z += dt * 7;
                if (b.m.position.y <= b.floor) { b.m.position.y = b.floor; b.m.rotation.set(-Math.PI / 2, 0, Math.random() * 6); b.v = null; }
            }
        }
    }

    // ---- placing
    /** Per frame: keeps what's lying near (x, z) in the scene. y: your height (for what's indoors). */
    update(dt, x, z) {
        this.time += dt;
        this._updateOwners(dt);
        this._updateBits(dt);
        if (Math.hypot(x - this._at.x, z - this._at.z) < THINGS_CONFIG.RESCAN) return;
        this._at.x = x;
        this._at.z = z;
        const C = THINGS_CONFIG, want = placementsNear(this.nav, x, z, C.RADIUS, this._scan);
        want.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
        const keep = new Set();
        for (const p of want) {
            if (keep.size >= C.MAX) break;
            if (this.taken.has(p.key)) continue;
            keep.add(p.key);
            if (!this.placed.has(p.key)) this._put(p, this.o.groundAt ? this.o.groundAt(p.x, p.z) + p.top : p.top);
        }
        // (what's no longer among the nearest goes; it comes back the same when you do)
        for (const [k, p] of this.placed) if (!p.inside && !keep.has(k)) this._remove(p);
    }

    _put(p, y) {
        if (!this.o.scene) { this.placed.set(p.key, p); return p; }
        const { group, half } = this.model(p.id);
        group.position.set(p.x, y + half.y, p.z);
        group.rotation.set(0, p.yaw, 0);
        p.group = group;
        p.half = half;
        p.y = y;
        this.root.add(group);
        this.placed.set(p.key, p);
        return p;
    }

    _remove(p) {
        if (p.group) this.root.remove(p.group);
        this.placed.delete(p.key);
    }

    /** interiors.js built a building's rooms: what's on its tops. `plan` identifies them for `clearInside`. */
    addInside(list, plan) {
        for (const p of list) {
            if (this.taken.has(p.key) || this.placed.has(p.key)) continue;
            p.inside = plan;
            this._put(p, p.y);
        }
    }

    /** interiors.js threw rooms away (`plan`, or all of them). */
    clearInside(plan = null) {
        for (const p of [...this.placed.values()]) if (p.inside && (!plan || p.inside === plan)) this._remove(p);
    }

    /** The placed thing you're looking at within reach: eye, look direction (unit). */
    lookAt(eye, dir, reach = THINGS_CONFIG.REACH) {
        let best = null, bs = -Infinity;
        for (const p of this.placed.values()) {
            if (!p.group) continue;
            const q = p.group.position, dx = q.x - eye.x, dy = q.y - eye.y, dz = q.z - eye.z, h = Math.hypot(dx, dz);
            if (h > reach || dy > 0.6 || dy < -2.1) continue;
            const d = Math.hypot(h, dy) || 0.01, dot = (dx * dir.x + dy * dir.y + dz * dir.z) / d;
            if (dot < 0.72) continue;
            const s = dot * 2 - d * 0.35;
            if (s > bs) { bs = s; best = p; }
        }
        return best;
    }

    /** A ball lying within r of (x, z) at about height y (to kick it). */
    ballAt(x, y, z, r = 0.5) {
        for (const p of this.placed.values()) {
            if (!p.group || !THINGS[p.id] || !THINGS[p.id].ball) continue;
            const q = p.group.position;
            if (Math.abs(q.y - y) < 0.6 && Math.hypot(q.x - x, q.z - z) < r + THINGS[p.id].ball.r) return p;
        }
        return null;
    }

    /** Takes it out of the world for good (picked up, or kicked loose: game.html makes it a dropped thing). */
    take(p) {
        this.taken.add(p.key);
        this._remove(p);
    }

    /** Whose it is: someone sitting at it or standing over it (at home, whoever lives there). */
    ownerOf(p) {
        if (p.price !== undefined) return null;     // (the shop's: you pay at the till)
        const people = this.o.people ? this.o.people() : [];
        const q = p.group ? p.group.position : { x: p.x, y: p.y || 0, z: p.z };
        let best = null, bd = Infinity;
        for (const ped of people) {
            if (!ped || !ped.mesh || ped.isDead || GONE.has(ped.state) || ped.isPoliceOfficer || ped.style === 'snag') continue;
            const m = ped.mesh.position, h = Math.hypot(m.x - q.x, m.z - q.z);
            if (Math.abs(m.y - q.y) > 2.2) continue;
            const ip = ped.intPerson;
            // at the same desk / table (interiors.js: the spot's furniture group)
            if (p.g !== undefined && ip && ip.spot && ip.spot.g === p.g && h < 3) return ped;
            const lim = p.home && ip && ip.role === 'resident' ? THINGS_CONFIG.HOME_NEAR : THINGS_CONFIG.OWNER_NEAR;
            const still = ped.state === 'sitting' || ped.state === 'hanging_out' || ped.state === 'talking' || ped.state === 'activity' || ped.state === 'idle' || ped.state === 'bar' || ped.state === 'confront';
            if (!still && !(p.home && ip)) continue;
            if (h < lim && h < bd) { bd = h; best = ped; }
        }
        return best;
    }

    /** Someone in front of you (eye, unit look dir) holding something you can take: { ped, slot, id } or null. */
    handAt(eye, dir, reach = 1.5) {
        const people = this.o.people ? this.o.people() : [];
        let best = null, bs = -Infinity;
        for (const ped of people) {
            if (!ped || !ped.mesh || ped.isDead || GONE.has(ped.state) || ped.isPoliceOfficer || ped.net || ped.state === 'fighting') continue;
            const rig = ped.mesh.userData.rig;
            if (!rig || !rig.props) continue;
            const m = ped.mesh.position, dx = m.x - eye.x, dz = m.z - eye.z, h = Math.hypot(dx, dz);
            if (h > reach || h < 0.05 || Math.abs(m.y + 1.2 - eye.y) > 1.2) continue;
            const dot = (dx * dir.x + dz * dir.z) / (h * Math.hypot(dir.x, dir.z) || 1);
            if (dot < 0.8) continue;
            for (const slot of ['R', 'L']) {
                const b = rig.props[slot], id = b && HAND_ITEMS[b.part];
                if (!id) continue;
                const s = dot - h * 0.2;
                if (s > bs) { bs = s; best = { ped, slot, id }; }
            }
        }
        return best;
    }

    // ---- owners
    _rec(id) {
        for (let i = this.owned.length - 1; i >= 0; i--) if (this.owned[i].id === id) return this.owned[i];
        return null;
    }
    _alive(ped) { return ped && ped.mesh && !ped.isDead && !GONE.has(ped.state); }
    _say(ped, kind, it) { if (this.hooks.say && this._alive(ped)) this.hooks.say(ped, ownerLine(kind, it)); }
    _near(ped, who, r = THINGS_CONFIG.CARE) {
        if (!who || !this._alive(ped)) return false;
        const m = ped.mesh.position;
        return Math.hypot(m.x - who.x, m.z - who.z) < r;
    }

    /** You've taken `id`, which was `ped`'s (`how`: 'table', 'home', 'hand'). They want it back. */
    stolen(ped, id, how = 'table') {
        if (!this._alive(ped)) return null;
        const rec = { id, ped, short: this.short(id), mood: 0, t: 0, demandT: 2.5 + Math.random() * 1.5 };
        this.owned.push(rec);
        if (this.owned.length > 24) this.owned.shift();
        this._say(ped, how === 'hand' ? 'snatch' : how === 'home' ? 'takeHome' : 'take', rec.short);
        if (this.hooks.emote) this.hooks.emote(ped, Math.random() < 0.5 ? 'point' : 'handsHead', 1.6);
        this._chase(rec);
        return rec;
    }

    _chase(rec) {
        const ped = rec.ped;
        if (!this.hooks.confront) return;
        rec.chasing = this.hooks.confront(ped, THINGS_CONFIG.CHASE, (p, why) => {
            rec.chasing = false;
            if (why === 'far') this._say(p, 'gaveUp', rec.short);
            else if (why === 'time') { this._say(p, 'letGo', rec.short); if (this.hooks.emote) this.hooks.emote(p, 'facepalm', 1.5); }
        });
    }

    _updateOwners(dt) {
        const C = THINGS_CONFIG;
        for (let i = this.owned.length - 1; i >= 0; i--) {
            const r = this.owned[i];
            r.t += dt;
            if (!this._alive(r.ped) || r.t > 600) { this.owned.splice(i, 1); continue; }
            // something else came up on the way to it (a car, a shot): they go back for it once it's over
            if (r.fetching && r.ped.state !== 'fetch') { r.fetching = false; if (this.hooks.inHand) this.hooks.inHand(r.ped, false); }
            if (r.thing && !r.fetching && r.goes < 3 && r.ped.state === 'walking' && r.thing.pos()) this._fetch(r);
            if (r.chasing && r.ped.state === 'confront' && (r.demandT -= dt) <= 0) {
                r.demandT = C.DEMAND_GAP[0] + Math.random() * (C.DEMAND_GAP[1] - C.DEMAND_GAP[0]);
                this._say(r.ped, 'demand', r.short);
                if (this.hooks.emote) this.hooks.emote(r.ped, Math.random() < 0.5 ? 'handsHips' : 'point', 1.4);
            }
        }
    }

    /** Losing their temper: they square up to you, or storm off. */
    _escalate(rec, who) {
        rec.mood++;
        const ped = rec.ped;
        if (rec.mood < 2 && Math.random() < 0.6) return;
        const angry = (ped.ai && ped.ai.fighter) || ped.style === 'partier' || Math.random() < 0.4;
        if (angry && this._near(ped, who, 20) && this.hooks.fight && this.hooks.fight(ped)) {
            this._say(ped, 'fight', rec.short);
        } else {
            if (this.hooks.endConfront) this.hooks.endConfront(ped, 'walk');
            if (this.hooks.emote) this.hooks.emote(ped, 'facepalm', 1.8);
        }
        rec.chasing = false;
        this.owned.splice(this.owned.indexOf(rec), 1);
    }

    /** You ate or drank some of `id` (game.html, at the dose). `who`: where you are. */
    consumed(id, who) {
        const rec = this._rec(id);
        if (!rec || !this._near(rec.ped, who)) return null;
        this._say(rec.ped, DRINKY(id, this.foods) ? 'drink' : 'eat', rec.short);
        if (this.hooks.emote) this.hooks.emote(rec.ped, Math.random() < 0.5 ? 'handsHead' : 'point', 1.8);
        this._escalate(rec, who);
        return rec;
    }

    /**
     * You let go of `id` at (x, z) (`power` 0: put down, else thrown). Dropped at its owner's feet they take it back:
     * returns 'given' (game.html takes it out of the world; hooks.giveBack puts it back in their hand). Else the record.
     */
    released(id, x, z, power, who) {
        const rec = this._rec(id);
        if (!rec || !this._alive(rec.ped)) return null;
        const m = rec.ped.mesh.position, d = Math.hypot(m.x - x, m.z - z);
        if (!power && d < THINGS_CONFIG.GIVE_BACK) {
            this.owned.splice(this.owned.indexOf(rec), 1);
            this._say(rec.ped, 'thanks', rec.short);
            if (this.hooks.endConfront) this.hooks.endConfront(rec.ped, 'walk');
            if (this.hooks.giveBack) this.hooks.giveBack(rec.ped, id);
            return 'given';
        }
        if (!this._near(rec.ped, who)) return rec;
        if (power) {
            const go = id === 'phone' && !!this.hooks.fetch;
            this._say(rec.ped, go ? 'throwPhone' : 'throw', rec.short);
            if (go) return rec;         // (they go and get it: threw)
            this._escalate(rec, who);
        } else this._say(rec.ped, 'dropped', rec.short);
        return rec;
    }

    /**
     * Their phone's in the air (game.html, once it is): they stare at it, run after it and pick it up. Broken (it landed hard,
     * or went FAR), they say so and come and fight you; if not, you're lucky. `thing`: { pos() (null once it's gone from the
     * world), speed(), broken(), take() (out of the world), clear(a, b) }. Whoever can't go after it just loses their temper.
     */
    threw(rec, thing, from, who) {
        if (!rec || !this.owned.includes(rec) || !this._near(rec.ped, who)) return false;
        rec.thing = thing;
        rec.from = { x: from.x, z: from.z };
        rec.goes = 0;
        if (this._fetch(rec)) return true;
        this._escalate(rec, who);
        return false;
    }
    _fetch(rec) {
        const T = rec.thing, ped = rec.ped, done = () => { const i = this.owned.indexOf(rec); if (i >= 0) this.owned.splice(i, 1); };
        rec.goes++;
        rec.chasing = false;
        rec.fetching = this.hooks.fetch(ped, {
            pos: T.pos, speed: T.speed, clear: T.clear,
            grab: () => {
                const p = T.pos(), far = p ? Math.hypot(p.x - rec.from.x, p.z - rec.from.z) : 0, broken = !!T.broken() || far >= THINGS_CONFIG.FAR;
                T.take();
                if (this.hooks.inHand) this.hooks.inHand(ped, true);
                return { broken };
            },
            look: ({ broken }) => this._say(ped, broken ? 'lookBroke' : 'lookFine', rec.short),
            end: (why) => {
                rec.fetching = false;
                if (this.hooks.inHand) this.hooks.inHand(ped, false);
                if (why === 'gone') { this._say(ped, 'snatch', rec.short); rec.thing = null; this._chase(rec); return; }     // (you got to it first)
                done();
                if (why === 'kept') { if (this.hooks.giveBack) this.hooks.giveBack(ped, rec.id); }
                else if (why === 'lost') { this._say(ped, 'ranOff', rec.short); if (this.hooks.emote) this.hooks.emote(ped, 'fist', 2); }
                else {
                    if (why === 'stuck') this._say(ped, 'stuck', rec.short);
                    if (this.hooks.fight && this.hooks.fight(ped) && why !== 'stuck') this._say(ped, 'fight', rec.short);
                }
            }
        });
        return rec.fetching;
    }

    /** A thrown thing of theirs broke ('shatter' / 'crack') or hit them. */
    damaged(rec, how, who) {
        if (!rec || !this._alive(rec.ped) || !this._near(rec.ped, who)) return;
        if (rec.thing && how !== 'hit') return;         // (they'll see when they've picked it up)
        this._say(rec.ped, how === 'hit' ? 'hitWith' : how === 'shatter' ? 'shatter' : 'broke', rec.short);
        if (this.owned.includes(rec)) this._escalate(rec, who);
    }

    stats() {
        let inside = 0;
        for (const p of this.placed.values()) if (p.inside) inside++;
        return { placed: this.placed.size, inside, taken: this.taken.size, owned: this.owned.length };
    }
}
