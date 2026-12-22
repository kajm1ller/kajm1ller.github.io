/**
 * js/game/drugs.js
 *
 * Drugs: inventory items (they never spawn in the world) that the player holds like any other
 * item and uses with a click. Each one has
 * - an item definition (kind 'drug', a stack of doses / hits) and an inventory icon,
 * - a first-person model and a use animation that fits how it's taken: lighting and smoking a
 *   cigarette or joint, pulling on a vape or dab pen, hitting a bong, snorting a line or a key
 *   bump, heating a crack stem or a meth bulb with a torch, chasing fentanyl on foil, injecting
 *   heroin, dropping an LSD tab, eating mushrooms, sipping lean from a double cup,
 * - an effect profile: how fast it comes on, how long it peaks and fades (and for stimulants, the
 *   crash after), and what it does while it's in your system. Effects stack and mix.
 *
 * DrugEffects turns the doses in your system into one effect state each frame: screen channels for
 * the post-processing pass (drugFx.js: colour, blur, warping, trails, double vision, kaleidoscope,
 * tunnel vision, nodding off, paranoid shadows...), camera channels (sway, roll, shake, FOV), and
 * gameplay channels (walking speed, mouse sensitivity / lag, damage taken, health regen or drain,
 * music speed). Too many opioids or stimulants at once is an overdose that drains health.
 */

import { registerItem, getItemDef } from './items.js';
import { DT_FOODS } from './driveThruMenu.js';
import { WM_FOODS } from './walmart/walmartCatalog.js';
import { SUBWAY_FOODS } from './walmart/subwayMenu.js';
import { RX_FOODS } from './walmart/pharmacyRx.js';
import { FRESH_FOODS } from './walmart/freshFoods.js';
import { LOOSE_FOODS } from './looseFoods.js';
import { buildDrugModel, stripForWorld, restPose, DrugUse, idleDrugViewmodel } from './drugModels.js';

// ================================================================================================
// Definitions
// ================================================================================================
// Effect channels per unit of intensity. Colours are [r, g, b] tints.
const WEED = { sat: 0.35, tint: [1.0, 0.92, 0.72], tintAmt: 0.12, blur: 0.5, wave: 0.12, breathe: 0.08, chroma: 0.15, trail: 0.15,
    fovAdd: 4, moveScale: -0.12, mouseScale: -0.25, sway: 0.15, musicRate: -0.2 };
const OPIOID = { tint: [1.0, 0.78, 0.55], tintAmt: 0.22, sat: -0.15, blur: 1.1, vignette: 0.45, sway: 0.45, moveScale: -0.4,
    mouseScale: -0.35, damageScale: -0.5, regen: 0.5, nod: 1, muffle: 0.7, fovAdd: -3, musicRate: -0.45 };
const STIM = { contrast: 0.25, bright: 0.05, sat: 0.15, shake: 0.45, moveScale: 0.3, mouseScale: 0.3, damageScale: -0.25,
    heartbeat: 1, vignette: 0.08, fovAdd: -4, musicRate: -0.1 };
const CRASH = { sat: -0.35, bright: -0.07, vignette: 0.25, moveScale: -0.2, mouseScale: -0.1, blur: 0.25, musicRate: -0.25 };

/**
 * method: how it's taken (picks the model and the animation)
 * doses: how many come in the stack you start with (max stack)
 * onset / peak / fade / crash: seconds
 * fx / crashFx: channels at full intensity
 * opioid / stim: overdose load per dose at full intensity
 */
export const DRUGS = {
    cigarettes: {
        name: 'Cigarettes', method: 'cigarette', doses: 20, color: 0xf2f2f2,
        desc: 'Nicotine buzz, steadier nerves',
        onset: 3, peak: 15, fade: 45,
        fx: { vignette: 0.12, sway: 0.05, bright: -0.02, damageScale: -0.05, musicRate: -0.05, label: 'Buzzed' }
    },
    vape: {
        name: 'Vape', method: 'vape', doses: 60, color: 0x29b6f6,
        desc: 'Quick nicotine head rush',
        onset: 1, peak: 6, fade: 25,
        fx: { vignette: 0.1, sway: 0.06, fovAdd: 1.5, musicRate: -0.08, label: 'Head rush' }
    },
    dabpen: {
        name: 'Weed (Dab Pen)', method: 'dabpen', doses: 40, color: 0x43a047,
        desc: 'Fast-hitting concentrate high',
        onset: 4, peak: 70, fade: 90, strength: 0.9,
        fx: Object.assign({}, WEED, { label: 'High' })
    },
    joint: {
        name: 'Weed (Joint)', method: 'joint', doses: 6, color: 0x7cb342,
        desc: 'Mellow, giggly, hungry',
        onset: 8, peak: 90, fade: 110, strength: 0.85,
        fx: Object.assign({}, WEED, { label: 'High' })
    },
    bong: {
        name: 'Weed (Bong)', method: 'bong', doses: 10, color: 0x26a69a,
        desc: 'Big rip. Cough. Couch-locked.',
        onset: 3, peak: 110, fade: 130, strength: 1.3,
        fx: Object.assign({}, WEED, { label: 'Baked' })
    },
    cocaine: {
        name: 'Cocaine', method: 'line', doses: 10, color: 0xf5f5f5,
        desc: 'Fast, confident, wired; then the comedown',
        onset: 4, peak: 70, fade: 45, crash: 70,
        fx: Object.assign({}, STIM, { label: 'Wired' }), crashFx: Object.assign({}, CRASH, { label: 'Comedown' }),
        stim: 0.6
    },
    crack: {
        name: 'Crack Cocaine', method: 'stem', doses: 10, color: 0xe8dcc0,
        desc: 'A huge, short rush and a hard crash',
        onset: 1, peak: 22, fade: 25, crash: 80, strength: 1.4,
        fx: Object.assign({}, STIM, { shake: 0.8, chroma: 0.35, flash: 1, label: 'Rushing' }),
        crashFx: Object.assign({}, CRASH, { sat: -0.5, label: 'Crashing' }),
        stim: 0.85
    },
    heroin: {
        name: 'Heroin', method: 'syringe', doses: 5, color: 0x8d6e63,
        desc: 'Warm, numb, nodding off',
        onset: 6, peak: 130, fade: 100,
        fx: Object.assign({}, OPIOID, { label: 'Nodding' }),
        opioid: 0.7
    },
    fentanyl: {
        name: 'Fentanyl', method: 'foil', doses: 5, color: 0x90caf9,
        desc: 'Far stronger than heroin. Two is an overdose.',
        onset: 3, peak: 100, fade: 90, strength: 1.5,
        fx: Object.assign({}, OPIOID, { label: 'Sedated' }),
        opioid: 0.95
    },
    meth: {
        name: 'Crystal Meth', method: 'bulb', doses: 10, color: 0xb3e5fc,
        desc: 'Hours awake, twitchy, paranoid',
        onset: 2, peak: 240, fade: 120, crash: 140,
        fx: Object.assign({}, STIM, { contrast: 0.32, shake: 0.6, grain: 0.35, paranoia: 1, label: 'Tweaking' }),
        crashFx: Object.assign({}, CRASH, { label: 'Crashing' }),
        stim: 0.7
    },
    ketamine: {
        name: 'Ketamine', method: 'key', doses: 10, color: 0xeeeeee,
        desc: 'Detached, slow, the world far away',
        onset: 3, peak: 70, fade: 60, strength: 1,
        fx: { ghost: 1, fovAdd: 16, wave: 0.22, mouseLag: 0.85, moveScale: -0.45, muffle: 0.6, ring: 0.5, sat: -0.25,
            trail: 0.45, vignette: 0.3, roll: 0.35, sway: 0.3, musicRate: -0.55, label: 'In a K-hole' }
    },
    lsd: {
        name: 'LSD', method: 'tab', doses: 5, color: 0xff7043,
        desc: 'The colours start to change... then you go somewhere else entirely',
        // The colours shift and then stop; the trip itself is Mermaid World (game.html startLsdTrip)
        onset: 3, peak: 8, fade: 3, trip: 'mermaid',
        fx: { hueCycle: 1.4, sat: 0.7, wave: 0.2, breathe: 0.25, trail: 0.3, kaleido: 0.15, chroma: 0.3, contrast: 0.1, musicRate: -0.3, label: 'Colours shifting' }
    },
    psilocybin: {
        name: 'Psilocybin', method: 'mushrooms', doses: 5, color: 0xa1887f,
        desc: 'Breathing walls, crawling patterns, the giggles. Too many and the patterns are all there is.',
        // The visuals (drift, patterns, edges, snow, glow, takeover) grow with how much is in you,
        // and not in a straight line: DrugEffects.update (SHROOMS)
        onset: 30, peak: 200, fade: 150, shroom: 1,
        fx: { sat: 0.4, tint: [1.0, 0.95, 0.82], tintAmt: 0.08, breathe: 0.3, trail: 0.22, hueCycle: 0.12, contrast: 0.06,
            sway: 0.18, musicRate: -0.3, label: 'Shrooming' },
        comeUpFx: { vignette: 0.18, sway: 0.25, blur: 0.15, bright: 0.02 }
    },
    dmt: {
        name: 'DMT', method: 'bulb', doses: 3, color: 0xffb74d,
        desc: 'One hit. The world speckles, smears, bursts, and you are somewhere else entirely for a few minutes.',
        // A fixed timeline (DMT_TRIP): the visuals are dmtChannels below, drugFx.js and dmtHyperspace.js,
        // the sound dmtSound.js. The curve is only for the HUD.
        onset: 27, peak: 127, fade: 50, dmt: true,
        fx: { label: 'Breakthrough' }
    },
    salvia: {
        name: 'Salvia', method: 'bong', doses: 5, color: 0x2e7d32,
        desc: 'Reality peels away like a page. You become something else, somewhere else, for what feels like forever.',
        // The pull while it peels away; the trip itself is js/game/salvia/ (game.html startSalviaTrip)
        onset: 3, peak: 7, fade: 3, trip: 'salvia',
        fx: { sway: 1.4, roll: 2, wave: 0.9, ghost: 0.8, fovAdd: 25, chroma: 0.9, sat: 0.8, trail: 0.7, mouseLag: 0.8,
            kaleido: 0.5, hueCycle: 2.5, breathe: 0.6, drift: 0.7, edges: 0.6, glow: 0.5, shake: 0.3, label: 'Peeling' }
    },
    // Alcohol: no fixed curve; each drink adds `alcohol` units to your blood (DrugEffects.drink).
    // A beer is one unit, a shot of whiskey a bit more, a shot of vodka more again.
    beer: {
        name: 'Beer', method: 'bottle', doses: 6, color: 0xc8892a, alcohol: 1.0,
        desc: 'A cold one. Takes the edge off.', onset: 1, peak: 1, fade: 1
    },
    whiskey: {
        name: 'Whiskey', method: 'shot', doses: 5, color: 0xb5651d, alcohol: 1.6, liquid: 0xc07a28,
        desc: 'A shot of whiskey. Warm all the way down.', onset: 1, peak: 1, fade: 1
    },
    vodka: {
        name: 'Vodka', method: 'shot', doses: 5, color: 0xdfe9f2, alcohol: 2.1, liquid: 0xeef6ff,
        desc: 'A shot of vodka. Hits harder than it tastes.', onset: 1, peak: 1, fade: 1
    },
    lean: {
        name: 'Lean', method: 'cup', doses: 4, color: 0x8e24aa,
        desc: 'Purple, slow, everything chopped and screwed',
        onset: 8, peak: 150, fade: 120,
        fx: { tint: [0.72, 0.45, 1.0], tintAmt: 0.55, sat: -0.1, blur: 0.7, sway: 0.55, roll: 0.3, moveScale: -0.3, mouseScale: -0.3,
            musicRate: -0.5, muffle: 0.35, damageScale: -0.15, vignette: 0.25, label: 'Leaned' },
        opioid: 0.35
    },
    // Food, candy and soft drinks (Snag delivers them): eaten / drunk like the rest, but nothing goes into your system:
    // `heal` health back (game.html at the dose), `food` keeps them out of DrugEffects
    // (Snag only does frozen food)
    frozenpizza: { name: 'Frozen Pizza', method: 'food', shape: 'pizzabox', doses: 6, color: 0x1e5aa8, food: true, heal: 15, desc: 'Pepperoni, frozen solid. Eaten anyway.' },
    burrito: { name: 'Frozen Burrito', method: 'food', shape: 'burrito', doses: 3, color: 0xc0392b, food: true, heal: 20, desc: 'Bean and cheese. Icy in the middle.' },
    nuggets: { name: 'Frozen Chicken Nuggets', method: 'food', shape: 'bag', doses: 8, color: 0xf2a33a, food: true, heal: 6, desc: 'A bag of them. Crunchy, cold.' },
    icecream: { name: 'Pint of Ice Cream', method: 'food', shape: 'pint', doses: 5, color: 0x7b4a2e, food: true, heal: 5, desc: 'Cookie dough. Straight out of the tub.' },
    candybar: { name: 'Candy Bar', method: 'food', shape: 'bar', doses: 3, color: 0x5d3a1a, food: true, heal: 6, desc: 'Chocolate, caramel, peanuts.' },
    gummies: { name: 'Gummy Bears', method: 'food', shape: 'gummies', doses: 8, color: 0xff5252, food: true, heal: 3, desc: 'A handful of sugar.' },
    lollipop: { name: 'Lollipop', method: 'food', shape: 'lolly', doses: 4, color: 0xe040fb, food: true, heal: 2, desc: 'Cherry. Lasts a while.' },
    soda: { name: 'Soda', method: 'can', doses: 3, color: 0xd32f2f, food: true, heal: 5, desc: 'Cold, fizzy, sweet.' },
    energy: { name: 'Energy Drink', method: 'can', doses: 3, color: 0x2e7d32, food: true, heal: 5, desc: 'Tastes like a battery. Works.',
        onset: 5, peak: 90, fade: 60, fx: { moveScale: 0.08, shake: 0.08, label: 'Wired' } },
    // everything on the McDonald's and Taco Bell drive-thru menus (driveThruMenu.js)
    ...DT_FOODS,
    // the groceries, snacks, drinks and liquor on Walmart's shelves (walmart/walmartCatalog.js; bought or stolen, never in the kit)
    ...WM_FOODS,
    // subs, chips, cookies and fountain drinks from the Subway in Walmart (walmart/subwayMenu.js)
    ...SUBWAY_FOODS,
    ...RX_FOODS,
    ...FRESH_FOODS,
    // food and drink left about the world, and in people's hands (looseFoods.js, placed by looseThings.js)
    ...LOOSE_FOODS,
    // Galaxy gas: flavoured nitrous in a big canister, breathed straight from its nozzle. A floaty, dissociated rush:
    // sound goes far away and wah-wahs, tunnel vision, a slow spin, and it's over in 5 seconds
    ...Object.fromEntries([
        ['blueraz', 'Blue Raspberry', 0x2979ff], ['watermelon', 'Watermelon', 0xff4f6d], ['strawberry', 'Strawberry', 0xe53935],
        ['cottoncandy', 'Cotton Candy', 0xf48fb1], ['mango', 'Mango', 0xffa726]
    ].map(([k, flavour, color]) => [`gas_${k}`, {
        name: `Galaxy Gas (${flavour})`, method: 'tank', doses: 10, color, flavour,
        desc: 'A big canister of flavoured nitrous. One hit, a few seconds somewhere else.',
        onset: 0.4, peak: 2.6, fade: 2, strength: 1,
        fx: { muffle: 0.75, musicRate: -0.35, ring: 0.35, wave: 0.25, vignette: 0.55, fovAdd: -8, blur: 0.35, roll: 0.25, sway: 0.35,
            trail: 0.35, ghost: 0.4, mouseLag: 0.5, moveScale: -0.35, label: 'Floating' }
    }]))
};
export const DRUG_IDS = Object.keys(DRUGS);
export const ALCOHOL_IDS = DRUG_IDS.filter((id) => DRUGS[id].alcohol);

for (const id of DRUG_IDS) {
    const d = DRUGS[id];
    registerItem({
        id, name: d.name, kind: 'drug', type: 'drug', method: d.method,
        stackable: true, maxStack: d.doses, hotbar: true, desc: d.desc, iconColor: d.color,
        damage: 0, fireRate: 0, range: 0, spread: 0, projectileSpeed: 0, sound: null
    });
}

export function isDrug(def) {
    return !!def && def.kind === 'drug';
}

// ================================================================================================
// Inventory icons
// ================================================================================================
function rr(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
}

/** Draws a drug's inventory icon onto a 2D canvas context of w x h. */
export function drawDrugIcon(g, def, w, h) {
    const m = def.method;
    const cx = w / 2, cy = h / 2, s = Math.min(w / 120, h / 48);
    g.save();
    g.translate(cx, cy);
    g.scale(s, s);
    const fill = (c) => { g.fillStyle = c; };
    switch (m) {
        case 'cigarette':
            fill('#c62828'); rr(g, -30, -16, 40, 32, 4); g.fill();          // pack
            fill('#fafafa'); rr(g, -30, -16, 40, 10, 3); g.fill();
            fill('#f5f5f5'); g.fillRect(14, -4, 34, 7);                       // a cigarette
            fill('#e0a060'); g.fillRect(14, -4, 10, 7);
            fill('#ff7043'); g.fillRect(46, -4, 3, 7);
            break;
        case 'vape':
            fill('#263238'); rr(g, -36, -10, 62, 20, 6); g.fill();
            fill('#29b6f6'); rr(g, -30, -6, 22, 12, 3); g.fill();
            fill('#111'); rr(g, 24, -5, 14, 10, 3); g.fill();
            break;
        case 'dabpen':
            fill('#212121'); rr(g, -42, -5, 70, 10, 5); g.fill();
            fill('#ffb300'); rr(g, 24, -5, 18, 10, 3); g.fill();
            fill('#43a047'); g.beginPath(); g.arc(-30, 0, 2.5, 0, Math.PI * 2); g.fill();
            break;
        case 'joint':
            fill('#f1ead2'); g.beginPath(); g.moveTo(-40, -4); g.lineTo(28, -9); g.lineTo(28, 9); g.lineTo(-40, 4); g.closePath(); g.fill();
            fill('#c8b88a'); g.fillRect(-44, -4, 8, 8);
            fill('#7cb342'); g.fillRect(28, -6, 6, 12);
            break;
        case 'bong':
            fill('rgba(150,220,210,0.85)'); rr(g, -8, -22, 16, 34, 5); g.fill();
            g.beginPath(); g.arc(0, 14, 13, 0, Math.PI * 2); g.fill();
            fill('rgba(70,140,200,0.9)'); g.beginPath(); g.arc(0, 16, 9, 0, Math.PI); g.fill();
            fill('#90a4ae'); g.save(); g.rotate(-0.8); g.fillRect(8, 6, 18, 4); g.restore();
            break;
        case 'line':
            fill('#90a4ae'); rr(g, -42, -14, 84, 28, 3); g.fill();
            fill('#fafafa'); g.fillRect(-30, -6, 44, 4); g.fillRect(-26, 3, 40, 4);
            fill('#eceff1'); rr(g, 22, -10, 10, 22, 2); g.fill();
            break;
        case 'stem':
            fill('rgba(220,235,240,0.9)'); rr(g, -42, -4, 72, 8, 4); g.fill();
            fill('#e8dcc0'); g.beginPath(); g.arc(36, 0, 6, 0, Math.PI * 2); g.fill();
            fill('#d7ccc8'); g.beginPath(); g.arc(46, 6, 4, 0, Math.PI * 2); g.fill();
            break;
        case 'syringe':
            fill('#eceff1'); rr(g, -26, -6, 50, 12, 2); g.fill();
            fill('#8d6e63'); g.fillRect(-10, -4, 30, 8);
            fill('#b0bec5'); g.fillRect(24, -1, 22, 2);
            fill('#607d8b'); g.fillRect(-40, -2, 14, 4); g.fillRect(-44, -8, 4, 16);
            break;
        case 'foil':
            fill('#cfd8dc'); g.beginPath(); g.moveTo(-44, -8); g.lineTo(40, -14); g.lineTo(44, 6); g.lineTo(-40, 12); g.closePath(); g.fill();
            fill('#4e342e'); g.fillRect(-10, -3, 26, 3);
            fill('#90caf9'); g.beginPath(); g.arc(-28, 0, 6, 0, Math.PI * 2); g.fill();
            break;
        case 'bulb':
            fill('rgba(225,245,254,0.9)'); g.fillRect(-44, -3, 54, 6);
            g.beginPath(); g.arc(22, 0, 14, 0, Math.PI * 2); g.fill();
            fill('#b3e5fc'); g.beginPath(); g.arc(24, 6, 5, 0, Math.PI * 2); g.fill();
            break;
        case 'key':
            fill('#bdbdbd'); g.beginPath(); g.arc(-26, 0, 12, 0, Math.PI * 2); g.fill();
            fill('#424242'); g.beginPath(); g.arc(-26, 0, 4, 0, Math.PI * 2); g.fill();
            fill('#bdbdbd'); g.fillRect(-16, -4, 50, 8); g.fillRect(22, 4, 4, 6); g.fillRect(30, 4, 4, 5);
            fill('#fafafa'); g.beginPath(); g.ellipse(26, -6, 7, 3, 0, 0, Math.PI * 2); g.fill();
            break;
        case 'tab': {
            fill('#fff3e0'); g.fillRect(-18, -18, 36, 36);
            const cols = ['#ff7043', '#ab47bc', '#29b6f6', '#66bb6a', '#ffee58'];
            for (let i = 0; i < 5; i++) { fill(cols[i]); g.beginPath(); g.arc(0, 0, 16 - i * 3, 0, Math.PI * 2); g.fill(); }
            g.strokeStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.moveTo(0, -18); g.lineTo(0, 18); g.moveTo(-18, 0); g.lineTo(18, 0); g.stroke();
            break;
        }
        case 'mushrooms':
            for (const [x, y, r] of [[-16, 2, 13], [12, -2, 11]]) {
                fill('#efe6d8'); g.fillRect(x - 3, y, 6, 16);
                fill('#a1887f'); g.beginPath(); g.ellipse(x, y, r, r * 0.6, 0, Math.PI, 0); g.fill();
            }
            break;
        case 'cup':
            fill('#fafafa'); g.beginPath(); g.moveTo(-16, -20); g.lineTo(16, -20); g.lineTo(12, 22); g.lineTo(-12, 22); g.closePath(); g.fill();
            fill('#eeeeee'); g.beginPath(); g.moveTo(-17, -14); g.lineTo(17, -14); g.lineTo(13, 22); g.lineTo(-13, 22); g.closePath(); g.fill();
            fill('#8e24aa'); g.beginPath(); g.ellipse(0, -18, 14, 3, 0, 0, Math.PI * 2); g.fill();
            break;
        case 'food': {
            const d = DRUGS[def.id] || {}, hex = '#' + (d.color || 0xe8a33d).toString(16).padStart(6, '0');
            if (d.shape === 'pizzabox') { fill(hex); rr(g, -22, -16, 44, 32, 3); g.fill(); fill('#ffffff'); g.fillRect(-22, -16, 44, 8); fill('#f2c14e'); g.beginPath(); g.arc(4, 4, 9, 0, 7); g.fill(); fill('#c0392b'); for (const [x, y] of [[0, 1], [7, 6], [3, 8]]) { g.beginPath(); g.arc(x, y, 2, 0, 7); g.fill(); } fill('#9ed8ff'); g.fillRect(-18, 2, 10, 2); g.fillRect(-18, 7, 7, 2); }
            else if (d.shape === 'burrito') { fill('#d7d9db'); rr(g, -22, -10, 44, 20, 9); g.fill(); fill(hex); g.fillRect(-8, -10, 16, 20); fill('#ffffff'); g.fillRect(-6, -2, 12, 3); }
            else if (d.shape === 'bag') { fill(hex); g.beginPath(); g.moveTo(-16, -20); g.lineTo(16, -20); g.lineTo(19, 22); g.lineTo(-19, 22); g.closePath(); g.fill(); fill('#ffffff'); g.fillRect(-16, -20, 32, 5); fill('#c98a2b'); for (const [x, y] of [[-6, 6], [5, 9], [0, -2]]) { g.beginPath(); g.ellipse(x, y, 6, 4, 0.3, 0, 7); g.fill(); } }
            else if (d.shape === 'pint') { fill('#f4efe6'); g.beginPath(); g.moveTo(-15, -14); g.lineTo(15, -14); g.lineTo(12, 22); g.lineTo(-12, 22); g.closePath(); g.fill(); fill(hex); g.fillRect(-15, -2, 30, 10); fill('#4a2c1a'); rr(g, -17, -20, 34, 7, 3); g.fill(); }
            else if (d.shape === 'slice') { fill('#f6d27a'); g.beginPath(); g.moveTo(-20, -14); g.lineTo(20, -14); g.lineTo(0, 22); g.closePath(); g.fill(); fill('#c0392b'); for (const [x, y] of [[-8, -6], [6, -4], [0, 6]]) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); } fill('#b9772b'); g.fillRect(-21, -19, 42, 6); }
            else if (d.shape === 'burger') { fill('#d9963a'); g.beginPath(); g.ellipse(0, -6, 20, 11, 0, Math.PI, 0); g.fill(); fill('#4caf50'); g.fillRect(-21, -6, 42, 4); fill('#6d3b1e'); g.fillRect(-20, -2, 40, 8); fill('#d9963a'); rr(g, -19, 6, 38, 8, 3); g.fill(); }
            else if (d.shape === 'fries') { fill('#f2c94c'); for (let i = -12; i <= 12; i += 5) g.fillRect(i, -22, 4, 22); fill('#d32f2f'); g.beginPath(); g.moveTo(-17, -6); g.lineTo(17, -6); g.lineTo(13, 22); g.lineTo(-13, 22); g.closePath(); g.fill(); }
            else if (d.shape === 'bar') { fill('#5d3a1a'); rr(g, -22, -9, 44, 18, 3); g.fill(); fill('#f2f2f2'); g.fillRect(-8, -9, 16, 18); }
            else if (d.shape === 'lolly') { fill('#eeeeee'); g.fillRect(-2, 0, 4, 24); fill(hex); g.beginPath(); g.arc(0, -8, 13, 0, 7); g.fill(); }
            else if (d.shape === 'drinkcup') { fill('#f4f4f4'); g.beginPath(); g.moveTo(-14, -14); g.lineTo(14, -14); g.lineTo(10, 22); g.lineTo(-10, 22); g.closePath(); g.fill(); fill(hex); g.fillRect(-13, -2, 26, 12); fill('#dddddd'); rr(g, -16, -19, 32, 6, 3); g.fill(); fill('#e23b3b'); g.fillRect(2, -30, 3, 12); }
            else if (d.shape === 'taco') { fill('#6cc04a'); g.fillRect(-16, -10, 32, 5); fill('#5a3218'); g.fillRect(-14, -7, 28, 4); fill(hex); g.beginPath(); g.ellipse(0, 8, 21, 16, 0, Math.PI, 0); g.fill(); }
            else { for (const [x, y, c] of [[-10, -6, '#ff5252'], [8, -8, '#ffd740'], [-4, 8, '#69f0ae'], [11, 8, '#40c4ff']]) { fill(c); g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); } }
            break;
        }
        case 'can': {
            const hex = '#' + ((DRUGS[def.id] && DRUGS[def.id].color) || 0xd32f2f).toString(16).padStart(6, '0');
            fill('#cfd8dc'); rr(g, -12, -22, 24, 44, 5); g.fill();
            fill(hex); g.fillRect(-12, -14, 24, 30);
            fill('rgba(255,255,255,0.7)'); g.fillRect(-12, -2, 24, 4);
            break;
        }
        case 'tank': {
            const hex = '#' + ((DRUGS[def.id] && DRUGS[def.id].color) || 0x2979ff).toString(16).padStart(6, '0');
            // a big canister: a starry body, a band of the flavour's colour, a silver shoulder, valve and nozzle
            const body = g.createLinearGradient(-14, 0, 14, 0);
            body.addColorStop(0, '#1a1036'); body.addColorStop(0.5, '#3b2a7a'); body.addColorStop(1, '#120a26');
            g.fillStyle = body; rr(g, -14, -14, 28, 38, 6); g.fill();
            fill('#ffffff'); for (const [x, y] of [[-8, -8], [6, -4], [-3, 6], [8, 14], [-9, 17], [2, 19]]) g.fillRect(x, y, 2, 2);
            fill(hex); g.fillRect(-14, 0, 28, 7);
            fill('#cfd8dc'); g.beginPath(); g.ellipse(0, -14, 14, 6, 0, Math.PI, 0); g.fill();
            fill('#b0bec5'); g.fillRect(-4, -26, 8, 8);
            fill('#eceff1'); g.fillRect(-2, -30, 12, 3);
            break;
        }
        case 'bottle':
            fill('#5d3a12'); rr(g, -9, -6, 18, 30, 4); g.fill();                 // brown glass
            fill('#5d3a12'); g.fillRect(-4, -22, 8, 18);                         // neck
            fill('#cfd8dc'); g.fillRect(-5, -25, 10, 4);                         // cap
            fill('#f2e3b3'); g.fillRect(-9, 2, 18, 11);                          // label
            fill('#c62828'); g.fillRect(-9, 6, 18, 3);
            break;
        case 'shot': {
            const liq = '#' + ((DRUGS[def.id] && DRUGS[def.id].liquid) || 0xc07a28).toString(16).padStart(6, '0');
            fill('rgba(220,240,245,0.55)'); g.beginPath(); g.moveTo(-13, -18); g.lineTo(13, -18); g.lineTo(10, 18); g.lineTo(-10, 18); g.closePath(); g.fill();
            fill(liq); g.beginPath(); g.moveTo(-12, -6); g.lineTo(12, -6); g.lineTo(10, 14); g.lineTo(-10, 14); g.closePath(); g.fill();
            fill('rgba(255,255,255,0.8)'); g.fillRect(-10, 14, 20, 4);          // thick base
            break;
        }
        default:
            fill('#' + def.iconColor.toString(16).padStart(6, '0')); g.beginPath(); g.arc(0, 0, 14, 0, Math.PI * 2); g.fill();
    }
    g.restore();
}

// ================================================================================================
// First-person models and use animations: drugModels.js
// ================================================================================================
/**
 * The first-person model for a drug: { group, main, aux, parts, ... } where `main` is what the lead
 * hand holds and `aux` the other hand's thing (lighter, torch, bottle, the other forearm) if any.
 */
export function buildDrugViewmodel(id) {
    return buildDrugModel(id, DRUGS[id]);
}

/** The drug on its own, without the hand holding it (lying on the ground). */
export function buildDrugWorldModel(id) {
    return stripForWorld(buildDrugModel(id, DRUGS[id]));
}

/** One item of every kind of model (all the shader programs they use), for game.html to build and compile at load. */
export const DRUG_WARM_IDS = (() => {
    const seen = new Set(), out = [];
    for (const id of DRUG_IDS) {
        const k = DRUGS[id].method + '|' + (DRUGS[id].shape || '');
        if (!seen.has(k)) { seen.add(k); out.push(id); }
    }
    return out;
})();

export { restPose, DrugUse, idleDrugViewmodel };

// ================================================================================================
// Effects in your system
// ================================================================================================
const smooth = (x) => x * x * (3 - 2 * x);
const SCALAR = ['hueCycle', 'sat', 'contrast', 'bright', 'vignette', 'blur', 'wave', 'breathe', 'chroma', 'ghost', 'trail',
    'kaleido', 'flash', 'grain', 'paranoia', 'sway', 'roll', 'shake', 'fovAdd', 'mouseLag', 'regen', 'muffle', 'heartbeat', 'ring', 'nod',
    'stumble', 'spins', 'drunk', 'drift', 'pattern', 'edges', 'snow', 'glow', 'takeover', 'shroom', 'tracer',
    'dmt', 'dmtT', 'dmtBreak', 'dmtSmear', 'dmtFlash', 'reverb', 'echo', 'pulse', 'pulseRate', 'hum'];

/**
 * Alcohol, in units in the blood (a beer is about one). It soaks in over half a minute or so and
 * leaves at ELIM a second. Past VOMIT you throw up; keep drinking after that and you pass out.
 */
export const ALCOHOL = Object.freeze({
    ABSORB: 22,          // seconds for most of a drink to reach the blood
    ELIM: 1 / 75,        // units a second the liver clears
    TIPSY: 1, DRUNK: 2.5, HAMMERED: 4.5, VOMIT: 6.5, PASS_OUT: 7.5,
    HANGOVER: 150        // seconds of hangover after you come round
});
/** Which kind of high each drug is, for DrugEffects.buzz (tobacco, food and drinks: none). */
export const BUZZ_KIND = Object.freeze({
    joint: 'weed', bong: 'weed', dabpen: 'weed', cocaine: 'stim', crack: 'stim', meth: 'meth',
    heroin: 'opioid', fentanyl: 'opioid', lean: 'opioid', ketamine: 'ketamine',
    lsd: 'psych', psilocybin: 'psych', dmt: 'psych', salvia: 'psych'
});
const SCALED = ['moveScale', 'mouseScale', 'damageScale', 'musicRate']; // 1 + sum

/**
 * Psilocybin by how much is in you (`shroom`: doses at full strength). One: colours richer, surfaces
 * breathe and crawl, haloes and rainbow fringes on edges, tracers (`tracer`: afterimages that trail
 * behind anything moving, the world included as you look round), faint visual snow. Two: geometry
 * grows over textured surfaces, the world flows. TAKEOVER_FROM and up: the patterns spread until
 * they're all you can see (TAKEOVER_FULL), slow and heavy, sound far away.
 */
export const SHROOMS = Object.freeze({ TAKEOVER_FROM: 2.4, TAKEOVER_FULL: 3.6 });
function shroomChannels(s, k) {
    const ramp = (a, b) => Math.max(0, Math.min(1, (k - a) / (b - a)));
    s.shroom = k;
    s.drift += 0.55 * ramp(0.1, 1) + 0.6 * ramp(1, 2.5);
    s.edges += 0.35 * ramp(0.3, 1) + 0.5 * ramp(1, 2.2);
    s.glow += 0.5 * ramp(0.2, 1) + 0.6 * ramp(1, 2.5);
    s.snow += 0.25 * ramp(0.2, 1) + 0.35 * ramp(1, 3);
    s.pattern += 0.22 * ramp(0.5, 1) + 0.6 * ramp(1, 2.2) + 0.2 * ramp(2.2, 3);
    s.kaleido += 0.12 * ramp(1.5, 3);
    s.chroma += 0.15 * ramp(0.3, 1) + 0.25 * ramp(1, 2.5);
    // Tracers: seconds an afterimage takes to fade, so whatever moves (or the world, as you look round) ghosts
    s.tracer += 0.12 * ramp(0.1, 0.6) + 0.14 * ramp(0.6, 1.2) + 0.16 * ramp(1.2, 2.5);
    const take = ramp(SHROOMS.TAKEOVER_FROM, SHROOMS.TAKEOVER_FULL);
    s.takeover += take;
    s.moveScale -= 0.45 * take;
    s.mouseLag += 0.5 * take;
    s.muffle += 0.6 * take;
    s.sway += 0.3 * take;
}

/**
 * A DMT hit, second by second (t: seconds since the hit): speckles creep into the world, which starts to
 * crawl, breathe, grow patterns and fold into a kaleidoscope (to SPECKLE), the colours wash out and it all
 * rushes inwards (SMEAR), the BURST, hyperspace until OUT (`dmtT` drives dmtHyperspace.js's stages), dark,
 * BACK to the world still sparkling, over at END. The sound is dmtSound.js, on the same clock.
 */
export const DMT_TRIP = Object.freeze({ SPECKLE: 20, SMEAR: 25, BURST: 27, OUT: 154, BACK: 158, END: 204 });
function dmtChannels(s, t) {
    const T = DMT_TRIP;
    const r = (a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
    const comeUp = r(2, T.SPECKLE) * (1 - r(T.BURST, T.BURST + 1));
    s.dmtBreak += comeUp;
    s.sat += 0.6 * comeUp;
    s.edges += 0.4 * comeUp;
    s.chroma += 0.4 * comeUp;
    s.drift += 0.9 * comeUp;
    s.breathe += 1.4 * comeUp;
    s.glow += 0.6 * comeUp;
    s.tracer += 0.45 * comeUp;
    s.pattern += 0.8 * r(8, T.SPECKLE) * comeUp;
    s.wave += 0.7 * r(12, T.BURST) * comeUp;
    s.kaleido += r(15, T.SMEAR) * (1 - r(T.BURST, T.BURST + 1));
    s.dmtSmear += r(T.SPECKLE, T.BURST) * (1 - r(T.BURST, T.BURST + 1.5));
    s.dmtFlash += Math.sin(Math.PI * r(T.SMEAR, T.BURST + 1.5));
    s.dmt += r(T.BURST - 0.5, T.BURST + 1.5) * (1 - r(T.OUT - 3, T.OUT));
    s.dmtT = Math.max(s.dmtT, t - T.BURST);
    // Out: black, then the world fading back in, still sparkling for a while
    s.dark += 0.92 * r(T.OUT - 3, T.OUT) * (1 - r(T.OUT + 1, T.BACK + 2));
    const after = r(T.OUT, T.BACK) * (1 - r(T.BACK, T.END));
    s.dmtBreak += 0.55 * after;
    s.drift += 0.5 * after;
    s.glow += 0.5 * after;
    s.snow += 0.4 * after;
    s.sat += 0.35 * after;
    // Coming up, the world's own sound (the music, the street) rings out and starts to throb, faster
    // and faster, the pitch sagging, under dmtSound.js's rising whine; it all cuts out at the burst
    const cut = 1 - r(T.BURST - 0.3, T.BURST + 0.3);
    s.reverb += r(1, 16) * cut + 0.35 * after;
    s.echo += 0.85 * r(6, 22) * cut;
    s.pulse += 0.8 * r(7, 23) * cut;
    s.pulseRate = Math.max(s.pulseRate, 3 + 13 * r(5, T.BURST) * r(5, T.BURST));
    s.hum += r(9, T.BURST) * cut;
    s.musicRate -= 0.15 * r(10, T.SMEAR) * cut;
    // In there you can barely move, and the world's sounds are far away
    const deep = r(T.SMEAR, T.BURST) * (1 - r(T.OUT, T.BACK));
    s.moveScale -= 0.75 * deep;
    s.mouseLag += 0.6 * deep;
    s.muffle += 0.95 * deep;
}

function emptyState() {
    const s = { hue: 0, tint: [1, 1, 1], tintAmt: 0, dark: 0, drain: 0, figureX: 0, figureA: 0, overdose: 0, active: false };
    for (const k of SCALAR) s[k] = 0;
    for (const k of SCALED) s[k] = 1;
    return s;
}

export class DrugEffects {
    constructor() {
        this.doses = [];
        this.time = 0;
        this.stomach = 0;           // alcohol drunk but not in the blood yet
        this.bac = 0;               // units in the blood
        this.vomited = false;       // thrown up this session (one more drink and you're out)
        this.hangover = 0;          // seconds left
        this.events = [];           // 'hiccup', 'vomit', 'passout' for the game to act on
        this._hiccupT = 10;
        this._blinkT = 0;
        this.state = emptyState();
        this._hue = 0;
        this._figureT = 5;
        this._lagX = 0;
        this._lagY = 0;
    }

    dose(id) {
        const d = DRUGS[id];
        if (!d) return;
        if (d.alcohol) { this.drink(d.alcohol); return; }
        if (d.food && !d.fx) return;          // (food and soft drinks: nothing goes into your system)
        this.doses.push({ id, t: 0, strength: d.strength || 1 });
    }

    /** A drink goes down. Already sick and still drinking: that's the night over. */
    drink(units) {
        this.stomach += units;
        if (this.vomited && this.bac + this.stomach * 0.5 >= ALCOHOL.HAMMERED) this.events.push('passout');
    }

    /** After passing out: you come round on the pavement, still a little drunk and hungover. */
    wakeUp() {
        this.stomach = 0;
        this.bac = Math.min(this.bac, 1.2);
        this.vomited = false;
        this.hangover = ALCOHOL.HANGOVER;
    }

    clear() {
        this.stomach = this.bac = this.hangover = 0;
        this.vomited = false;
        this.doses.length = 0;
        this.state = emptyState();
        this._lagX = this._lagY = 0;
    }

    /** { main, crash } intensities (0..1) of a dose at its current age. */
    _curve(dose) {
        const d = DRUGS[dose.id];
        const t = dose.t;
        let main;
        if (t < d.onset) main = smooth(t / d.onset);
        else if (t < d.onset + d.peak) main = 1;
        else main = Math.max(0, 1 - (t - d.onset - d.peak) / d.fade);
        let crash = 0;
        if (d.crash) {
            const end = d.onset + d.peak;
            if (t > end) {
                const ct = t - end;
                crash = ct < d.fade ? smooth(ct / d.fade) : Math.max(0, 1 - (ct - d.fade) / d.crash);
            }
        }
        return { main, crash };
    }

    _length(dose) {
        const d = DRUGS[dose.id];
        return d.onset + d.peak + d.fade + (d.crash || 0);
    }

    update(dt) {
        this.time += dt;
        const s = emptyState();
        let tintW = 0;
        const tint = [0, 0, 0];
        let opioid = 0, stim = 0, shroom = 0;
        const apply = (fx, k) => {
            if (!fx || k <= 0) return;
            for (const key in fx) {
                if (key === 'tint' || key === 'label') continue;
                const v = fx[key] * k;
                if (key === 'tintAmt') {
                    const c = fx.tint || [1, 1, 1];
                    tint[0] += c[0] * v;
                    tint[1] += c[1] * v;
                    tint[2] += c[2] * v;
                    tintW += v;
                } else {
                    s[key] += v;
                }
            }
        };
        for (let i = this.doses.length - 1; i >= 0; i--) {
            const dose = this.doses[i];
            dose.t += dt;
            if (dose.t > this._length(dose)) {
                this.doses.splice(i, 1);
                continue;
            }
            const d = DRUGS[dose.id];
            const { main, crash } = this._curve(dose);
            const k = main * dose.strength;
            const fx = d.fx;
            // A crack hit is a white-out that fades in a few seconds
            if (fx.flash) s.flash += Math.max(0, 1 - dose.t / 3) * fx.flash;
            apply(Object.assign({}, fx, { flash: 0 }), k);
            apply(d.crashFx, crash * dose.strength);
            if (d.opioid) opioid += d.opioid * k;
            if (d.stim) stim += d.stim * k;
            if (d.shroom) shroom += d.shroom * k;
            if (d.dmt) dmtChannels(s, dose.t);
            // Coming up: a little queasy and yawny before it starts
            if (d.comeUpFx && dose.t < d.onset) apply(d.comeUpFx, Math.sin(Math.PI * dose.t / d.onset) * dose.strength);
        }
        if (shroom > 0.01) shroomChannels(s, shroom);
        // ---- Alcohol ----
        const soak = Math.min(this.stomach, this.stomach * dt * 3 / ALCOHOL.ABSORB + dt * 0.01);
        this.stomach -= soak;
        this.bac = Math.max(0, this.bac + soak - ALCOHOL.ELIM * dt);
        const bac = this.bac;
        if (bac > 0.05) {
            const d = Math.min(1, bac / 7);                     // 0 sober .. 1 legless
            const over = (a, b) => Math.max(0, Math.min(1, (bac - a) / (b - a)));
            apply({ sway: 1.4, roll: 1.1, blur: 0.9, vignette: 0.4, tintAmt: 0.18, tint: [1.0, 0.86, 0.66], sat: 0.12,
                mouseLag: 0.45, moveScale: -0.28, mouseScale: -0.15, damageScale: -0.25, muffle: 0.28, musicRate: -0.06,
                stumble: 1, fovAdd: 3 }, d);
            s.ghost += 0.95 * over(ALCOHOL.TIPSY + 0.8, ALCOHOL.HAMMERED + 1);          // double vision
            s.spins += over(ALCOHOL.HAMMERED - 0.5, ALCOHOL.VOMIT + 0.5);                // the room turning
            s.wave += 0.12 * over(ALCOHOL.DRUNK, ALCOHOL.VOMIT);
            // Blackout blinks: the screen drops out for a moment when you're properly gone
            if (bac > ALCOHOL.HAMMERED) {
                this._blinkT -= dt;
                if (this._blinkT <= 0) this._blinkT = 5 + Math.random() * 9 - over(ALCOHOL.HAMMERED, ALCOHOL.PASS_OUT) * 3;
                if (this._blinkT < 0.6) s.dark += Math.sin((this._blinkT / 0.6) * Math.PI) * (0.55 + 0.4 * over(ALCOHOL.HAMMERED, ALCOHOL.PASS_OUT));
            }
            // Hiccups when you're merry
            if (bac > ALCOHOL.TIPSY && bac < ALCOHOL.VOMIT) {
                this._hiccupT -= dt;
                if (this._hiccupT <= 0) { this._hiccupT = 5 + Math.random() * 16; this.events.push('hiccup'); }
            }
            // Too much: it comes back up (once; more drink after that puts you on the floor)
            if (bac >= ALCOHOL.VOMIT && !this.vomited) {
                this.vomited = true;
                this.stomach = 0;
                this.bac -= 0.6;
                this.events.push('vomit');
            } else if (bac >= ALCOHOL.PASS_OUT + 1) this.events.push('passout');
            s.drunk = bac;
        }
        if (bac < ALCOHOL.DRUNK && this.vomited && this.stomach < 0.5) this.vomited = false;
        if (this.hangover > 0) {
            this.hangover = Math.max(0, this.hangover - dt);
            const h = Math.min(1, this.hangover / 40);
            apply({ sat: -0.35, bright: -0.06, blur: 0.45, vignette: 0.35, moveScale: -0.15, heartbeat: 0.3, sway: 0.25 }, h);
        }

        s.active = this.doses.length > 0 || bac > 0.05 || this.hangover > 0;
        if (tintW > 0) {
            s.tint = [tint[0] / tintW, tint[1] / tintW, tint[2] / tintW];
            s.tintAmt = Math.min(0.6, tintW);
        }

        // Nodding off: the screen sags to black now and then
        if (s.nod > 0) s.dark += Math.min(0.85, s.nod * 0.85) * Math.pow(Math.max(0, Math.sin(this.time * 0.45)), 14);

        // Overdose: too much opioid (breathing slows, the world goes dark) or too much stimulant
        // (heart racing out of control). Both drain health while they last.
        const odOpioid = Math.max(0, Math.min(1, (opioid - 1.15) / 0.5));
        const odStim = Math.max(0, Math.min(1, (stim - 1.4) / 0.6));
        s.overdose = Math.max(odOpioid, odStim);
        if (odOpioid > 0) {
            s.dark += 0.6 * odOpioid;
            s.drain += 7 * odOpioid;
            s.moveScale -= 0.5 * odOpioid;
            s.blur += 1.5 * odOpioid;
        }
        if (odStim > 0) {
            s.drain += 5 * odStim;
            s.heartbeat += 1.5 * odStim;
            s.shake += odStim;
            s.chroma += 0.5 * odStim;
        }

        // Paranoia: a shadowy figure at the edge of your eye, gone when you look
        if (s.paranoia > 0) {
            this._figureT -= dt;
            if (this._figureT <= 0) {
                this._figureT = 6 + Math.random() * 10;
                this._figure = { x: Math.random() < 0.5 ? 0.06 + Math.random() * 0.1 : 0.84 + Math.random() * 0.1, t: 0 };
            }
            if (this._figure) {
                this._figure.t += dt;
                const ft = this._figure.t;
                s.figureX = this._figure.x;
                s.figureA = Math.min(1, s.paranoia) * (ft < 1.2 ? ft / 1.2 : Math.max(0, 1 - (ft - 1.2) / 0.5)) * 0.85;
                if (ft > 1.7) this._figure = null;
            }
        }

        // Hue drifts round the colour wheel on psychedelics
        this._hue += dt * s.hueCycle * 0.7;
        s.hue = this._hue;

        // Clamp the gameplay channels
        s.moveScale = Math.max(0.3, Math.min(1.6, s.moveScale));
        s.mouseScale = Math.max(0.35, Math.min(1.6, s.mouseScale));
        s.damageScale = Math.max(0.3, Math.min(1.2, s.damageScale));
        // The speed of every sound (soundRate.js). Only heroin and crack drag it below 75%
        const dragsSound = this.doses.some((d) => d.id === 'heroin' || d.id === 'crack');
        s.musicRate = Math.max(dragsSound ? 0.4 : 0.75, Math.min(1.2, s.musicRate));
        s.mouseLag = Math.min(0.92, s.mouseLag);
        s.flash = Math.min(1, s.flash);
        s.dark = Math.min(0.97, s.dark);
        this.state = s;
        return s;
    }

    /** Mouse movement through the drugs: slower or faster, and laggy on ketamine. */
    filterMouse(dx, dy) {
        const s = this.state;
        dx *= s.mouseScale;
        dy *= s.mouseScale;
        if (s.mouseLag > 0) {
            this._lagX += dx * s.mouseLag;
            this._lagY += dy * s.mouseLag;
            dx *= 1 - s.mouseLag;
            dy *= 1 - s.mouseLag;
        }
        return [dx, dy];
    }

    /** Lagged mouse movement catching up this frame. */
    takeLaggedMouse(dt) {
        const k = Math.min(1, dt * 2.2);
        const x = this._lagX * k, y = this._lagY * k;
        this._lagX -= x;
        this._lagY -= y;
        return [x, y];
    }

    /** Involuntary drift of where you're looking (yaw, pitch), radians this frame. */
    aimDrift(dt) {
        const s = this.state;
        const t = this.time;
        const sway = s.sway * 0.06;
        const shake = s.shake * 0.004;
        // The spins: the room keeps slowly turning one way, then the other
        const spin = s.spins * 0.22 * Math.sin(t * 0.12) * dt;
        return [
            (Math.sin(t * 0.7) * 0.6 + Math.sin(t * 1.9) * 0.4) * sway * dt + (Math.random() - 0.5) * shake + spin,
            (Math.sin(t * 0.53 + 1) * 0.5 + Math.sin(t * 1.3) * 0.3) * sway * 0.6 * dt + (Math.random() - 0.5) * shake
        ];
    }

    /**
     * Drunk walking: a sideways lurch (metres a second, along your right) that wanders, with the
     * odd bigger stagger.
     */
    stumble() {
        const s = this.state;
        if (!(s.stumble > 0)) return 0;
        const t = this.time;
        const wander = Math.sin(t * 0.9) * 0.6 + Math.sin(t * 2.3 + 1) * 0.4;
        const stagger = Math.max(0, Math.sin(t * 0.37)) ** 16 * Math.sign(Math.sin(t * 0.11));
        return (wander * 0.9 + stagger * 2.2) * s.stumble;
    }

    /** Camera roll / jitter at render time (visual only), radians. */
    cameraOffsets() {
        const s = this.state;
        const t = this.time;
        return {
            roll: Math.sin(t * 0.6) * 0.05 * s.roll + Math.sin(t * 0.37) * 0.02 * s.sway + (Math.random() - 0.5) * 0.004 * s.shake,
            pitch: (Math.random() - 0.5) * 0.004 * s.shake
        };
    }

    /** Degrees added to the field of view (tunnel vision, a K-hole's stretch, breathing). */
    fovOffset() {
        const s = this.state;
        return s.fovAdd + Math.sin(this.time * 0.8) * s.breathe * 4;
    }

    /**
     * How out of it you look to other people: { drunk, high } each 0..1 (drunk 1 = hammered,
     * high = the strongest drug you're on; tobacco doesn't count), and `od` while overdosing.
     */
    intoxication() {
        let high = 0;
        for (const dose of this.doses) {
            if (dose.id === 'cigarettes' || dose.id === 'vape') continue;
            const { main, crash } = this._curve(dose);
            high = Math.max(high, main, crash * 0.6);
        }
        const drunk = Math.min(1, Math.max(0, this.bac / ALCOHOL.HAMMERED));
        return { drunk, high: Math.min(1, high), od: this.state.overdose || 0 };
    }

    /**
     * What you're most on, for what people (and you, vlogging) say about it: { kind, tier, level } or null when sober.
     * kind: weed / stim / meth / opioid / ketamine / psych / drunk; tier 1 = feeling it, 2 = gone (level 0.6 and up).
     */
    buzz() {
        let kind = null, level = 0.25;
        for (const dose of this.doses) {
            const k = BUZZ_KIND[dose.id];
            if (!k) continue;
            const { main, crash } = this._curve(dose);
            const v = Math.max(main, crash * 0.6);
            if (v > level) { level = v; kind = k; }
        }
        const drunk = this.bac / ALCOHOL.HAMMERED;
        if (drunk > level) { level = Math.min(1, drunk); kind = 'drunk'; }
        return kind ? { kind, tier: level >= 0.6 ? 2 : 1, level } : null;
    }

    /** What's in your system for the HUD: [{ name, label, phase, left }] */
    summary() {
        const out = [];
        for (const dose of this.doses) {
            const d = DRUGS[dose.id];
            const { main, crash } = this._curve(dose);
            let phase;
            if (dose.t < d.onset) phase = 'coming up';
            else if (dose.t < d.onset + d.peak) phase = d.fx.label;
            else if (crash > main) phase = (d.crashFx && d.crashFx.label) || 'coming down';
            else phase = 'coming down';
            out.push({ id: dose.id, name: d.name, phase, left: Math.max(0, this._length(dose) - dose.t), level: Math.max(main, crash) });
        }
        const bac = this.bac + this.stomach * 0.7;
        if (bac > 0.1) {
            const A = ALCOHOL;
            const phase = this.bac >= A.VOMIT || (this.vomited && bac > A.DRUNK) ? 'Wasted' : this.bac >= A.HAMMERED ? 'Hammered' : this.bac >= A.DRUNK ? 'Drunk' : this.bac >= A.TIPSY ? 'Tipsy' : 'Buzzed';
            out.push({ id: 'alcohol', name: `Alcohol (${this.bac.toFixed(1)} units)`, phase, left: this.bac / A.ELIM, level: Math.min(1, this.bac / 7) });
        }
        if (this.hangover > 0) out.push({ id: 'hangover', name: 'Hangover', phase: 'head pounding', left: this.hangover, level: Math.min(1, this.hangover / 40) });
        if (this.state.overdose > 0) out.unshift({ id: 'od', name: 'OVERDOSE', phase: 'get help', left: 0, level: this.state.overdose });
        return out;
    }
}

// ================================================================================================
// Sounds (procedural): lighter, torch, inhale, exhale, cough, bubbling, snort, sips, chewing; and
// the body's own: heartbeat on stimulants, ringing on ketamine, whispers when paranoid
// ================================================================================================
export class DrugAudio {
    constructor() {
        this.ctx = null;
        this.out = null;
        this._noise = null;
        this._beatT = 0;
        this._whisperT = 4;
        this._ring = null;
    }

    setContext(ctx) {
        if (this.ctx || !ctx) return;
        this.ctx = ctx;
        this.out = ctx.createGain();
        this.out.gain.value = 0.9;
        this.out.connect(ctx.destination);
        const len = ctx.sampleRate * 2;
        this._noise = ctx.createBuffer(1, len, ctx.sampleRate);
        const ch = this._noise.getChannelData(0);
        let b = 0;
        for (let i = 0; i < len; i++) {
            b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); // soft (brownish) noise
            ch[i] = b * 6;
        }
    }

    _ok() {
        return this.ctx && this.ctx.state === 'running';
    }

    _noiseBurst(t, dur, f0, f1, gain, q = 0.8, type = 'bandpass') {
        const c = this.ctx;
        const src = c.createBufferSource();
        src.buffer = this._noise;
        src.loop = true;
        const f = c.createBiquadFilter();
        f.type = type;
        f.Q.value = q;
        f.frequency.setValueAtTime(f0, t);
        f.frequency.linearRampToValueAtTime(f1, t + dur);
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(gain, t + Math.min(0.15, dur * 0.3));
        g.gain.setValueAtTime(gain, t + dur * 0.7);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(f);
        f.connect(g);
        g.connect(this.out);
        src.start(t, Math.random());
        src.stop(t + dur + 0.05);
    }

    _tone(t, freq, dur, gain, type = 'sine', toFreq = null) {
        const c = this.ctx;
        const o = c.createOscillator();
        o.type = type;
        o.frequency.setValueAtTime(freq, t);
        if (toFreq) o.frequency.exponentialRampToValueAtTime(toFreq, t + dur);
        const g = c.createGain();
        g.gain.setValueAtTime(gain, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g);
        g.connect(this.out);
        o.start(t);
        o.stop(t + dur + 0.02);
    }

    play(ev) {
        if (!this._ok()) return;
        const t = this.ctx.currentTime;
        switch (ev) {
            case 'flick':
                this._noiseBurst(t, 0.06, 3000, 2000, 0.5, 2);
                this._noiseBurst(t + 0.05, 0.5, 900, 700, 0.12, 0.6);
                break;
            case 'torch':
                this._noiseBurst(t, 0.05, 3500, 3000, 0.4, 2);
                this._noiseBurst(t + 0.04, 2.5, 1600, 1500, 0.1, 0.5);
                break;
            case 'inhale':
                this._noiseBurst(t, 1.3, 600, 1400, 0.16, 0.7);
                break;
            case 'exhale':
                this._noiseBurst(t, 1.2, 900, 400, 0.14, 0.6);
                break;
            case 'exhaleBig':
                this._noiseBurst(t, 1.8, 1000, 350, 0.2, 0.5);
                break;
            case 'cough':
                for (let i = 0; i < 4; i++) {
                    this._noiseBurst(t + i * 0.32 + Math.random() * 0.08, 0.22, 500, 300, 0.45, 1.2);
                    this._tone(t + i * 0.32, 160, 0.16, 0.08, 'sawtooth', 110);
                }
                break;
            case 'bubble':
                for (let i = 0; i < 26; i++) this._tone(t + i * 0.09 + Math.random() * 0.05, 120 + Math.random() * 160, 0.07, 0.12, 'sine', 300 + Math.random() * 200);
                break;
            case 'snort':
                this._noiseBurst(t, 0.55, 2500, 4000, 0.3, 1.5, 'highpass');
                break;
            case 'sniff':
                this._noiseBurst(t, 0.18, 3000, 3500, 0.2, 1.5, 'highpass');
                this._noiseBurst(t + 0.25, 0.15, 3000, 3500, 0.15, 1.5, 'highpass');
                break;
            case 'sip':
                this._noiseBurst(t, 0.45, 1200, 2200, 0.12, 3);
                this._tone(t + 0.4, 220, 0.12, 0.05, 'sine', 160);
                break;
            case 'ahh':
                this._tone(t, 180, 0.6, 0.06, 'triangle', 130);
                break;
            case 'chew':
                for (let i = 0; i < 7; i++) this._noiseBurst(t + i * 0.28, 0.08, 1500, 1200, 0.18, 2);
                break;
            case 'gulp':
                this._tone(t, 160, 0.14, 0.09, 'sine', 90);
                this._noiseBurst(t + 0.05, 0.12, 700, 400, 0.1, 2);
                this._noiseBurst(t + 0.35, 0.5, 1800, 900, 0.08, 1);     // the burn: a rasp out
                break;
            case 'hiccup':
                this._tone(t, 420, 0.07, 0.12, 'triangle', 260);
                this._noiseBurst(t, 0.06, 1400, 900, 0.12, 2);
                break;
            case 'retch':
                // Heaves, then it comes up
                for (let i = 0; i < 3; i++) this._tone(t + i * 0.55, 120, 0.35, 0.12, 'sawtooth', 70);
                this._noiseBurst(t + 1.7, 1.4, 500, 250, 0.35, 0.6, 'lowpass');
                this._noiseBurst(t + 3.3, 0.8, 600, 300, 0.25, 0.6, 'lowpass');
                break;
            case 'sizzle':
                // something melting and bubbling over a flame
                for (let i = 0; i < 14; i++) this._noiseBurst(t + i * 0.11 + Math.random() * 0.05, 0.05 + Math.random() * 0.05, 4500 + Math.random() * 2500, 3500, 0.07, 3, 'highpass');
                break;
            case 'swallow':
                this._tone(t, 150, 0.12, 0.07, 'sine', 95);
                this._noiseBurst(t + 0.04, 0.1, 650, 380, 0.07, 2);
                break;
            case 'pour':
                // glug, glug into the glass, the pitch rising as it fills
                this._noiseBurst(t, 0.75, 900, 2100, 0.1, 1.2);
                for (let i = 0; i < 5; i++) this._tone(t + i * 0.14, 240 + i * 45, 0.09, 0.07, 'sine', 330 + i * 55);
                break;
            case 'clear':
                this._noiseBurst(t, 0.6, 500, 1600, 0.22, 0.8);
                break;
            case 'pierce':
                this._tone(t, 1800, 0.05, 0.03, 'triangle');
                break;
            case 'sigh':
                this._noiseBurst(t, 1.6, 700, 300, 0.12, 0.5);
                break;
            default:
                break;
        }
    }

    /** Continuous body sounds from the effect state. */
    update(dt, s) {
        if (!this._ok()) return;
        const t = this.ctx.currentTime;
        // Heartbeat: lub-dub, faster and louder the more wired you are
        if (s.heartbeat > 0.05) {
            this._beatT -= dt;
            if (this._beatT <= 0) {
                const bpm = 70 + 70 * Math.min(1.5, s.heartbeat);
                this._beatT = 60 / bpm;
                const g = Math.min(0.5, 0.18 + 0.2 * s.heartbeat);
                this._tone(t, 62, 0.14, g, 'sine', 40);
                this._tone(t + 0.16, 55, 0.12, g * 0.7, 'sine', 38);
            }
        }
        // Ringing ears in a K-hole
        if (s.ring > 0.05 && !this._ring) {
            const o = this.ctx.createOscillator();
            o.frequency.value = 5200;
            const g = this.ctx.createGain();
            g.gain.value = 0;
            o.connect(g);
            g.connect(this.out);
            o.start();
            this._ring = { o, g };
        }
        if (this._ring) {
            this._ring.g.gain.setTargetAtTime(Math.min(0.02, s.ring * 0.025), t, 0.5);
            if (s.ring <= 0.01) {
                this._ring.o.stop(t + 1);
                this._ring = null;
            }
        }
        // Whispers when paranoid
        if (s.paranoia > 0.3) {
            this._whisperT -= dt;
            if (this._whisperT <= 0) {
                this._whisperT = 5 + Math.random() * 9;
                for (let i = 0; i < 5; i++) this._noiseBurst(t + i * 0.18, 0.15, 3000 + Math.random() * 2000, 2500, 0.05 * s.paranoia, 4);
            }
        }
    }
}

export function drugDef(id) {
    return getItemDef(id);
}
