/**
 * The Subway inside Walmart: its nook (the bump-out beside the Grocery entrance, where the SUBWAY sign is on the real
 * front) and the sandwich line. Built from walmart.js (`buildInterior`); the menu and prices are subwayMenu.js.
 *
 * The nook, after Subway's current look: green walls with the S-arrow logo, the white sandwich line with its sneeze
 * guard over the bins of fixings, a bread rack and the toasting oven behind, digital menu boards (dark green, the subs,
 * 6" / Footlong prices, the deals) over it, a drinks fountain and a chips rack out front, a soffit carrying the SUBWAY sign.
 *
 * Ordering (`SubwayLine`) is done there, as at the drive-thru: E at the line starts it, then you look at things and click.
 * A sub's 6" or Footlong price on a menu board orders it; a loaf on the bread rack is the bread; the oven, toasted; a bin
 * under the glass adds that meat / cheese / veggie (again: more, extra, light, off); a bottle a sauce, a shaker a
 * seasoning; a bag on the chips rack or a fountain button makes it a combo; the card reader pays. E says "that's it" (on
 * to the next thing), Backspace takes the last thing off. You say each pick (Kaj's voice); the sandwich artist (one of the
 * two behind the counter) asks each question out loud, reaches into the bins, carries the sandwich down the line, into the
 * oven if it's toasted, and wraps it at the register. Walk away and the order's off.
 */
import * as THREE from 'three';
import { mat, canvasTex } from '../barKit.js';
import { SANDWICHES, SANDWICH, CATEGORIES, COLORS, sizePrice, newOrder, price, describe, orderItems, BREADS, CHEESES, VEGGIES, AMOUNTS, SAUCES, SEASONINGS, CHIPS, DRINKS, ADDONS, meatsOf, extraPrice, BURNT } from './subwayMenu.js';
import { SUBWAY_NOOK as NOOK, SUBWAY_LINE as LINE, SUBWAY_STAFF_Z as STAFF_Z, SUBWAY_CUSTOMER_Z as CUSTOMER_Z } from './walmartLayout.js';
// along the line: where the sandwich is at each stage (x)
const AT = { bread: LINE.x0 + 0.7, meat: LINE.x0 + 3.2, cheese: LINE.x0 + 2.0, veg: LINE.x0 + 5.0, sauce: LINE.x0 + 8.5, wrap: LINE.x1 - 1.0 };
const OVEN = { x: -2027.6, z: 1628.4, y: 1.25 };
// the bins under the glass: meats (and the add-ons) in the back row, cheeses then veggies in the front; sauces, shakers after
const ROW_BACK = LINE.zb + 0.22, ROW_FRONT = LINE.zb + 0.6, BIN_STEP = 0.42, BIN_X0 = LINE.x0 + 1.4;
const MEATS = ['Pepperoni', 'Genoa Salami', 'Black Forest Ham', 'Turkey', 'Roast Beef', 'Steak', 'Rotisserie-Style Chicken', 'Teriyaki-Glazed Chicken', 'Meatballs', 'Tuna', 'Bacon', 'Smashed Avocado'];

const GREEN = '#008938', DARK = '#0b3b24', YELLOW = '#ffc20e';

// ---- textures
function logoTex() {
    return canvasTex('sw_logo', 512, 512, (g) => {
        g.fillStyle = '#7cc242';
        g.fillRect(0, 0, 512, 512);
        g.lineCap = 'round';
        // the two arrows: white out of the top, yellow out of the bottom, the S between
        g.strokeStyle = '#ffffff'; g.lineWidth = 46;
        g.beginPath(); g.moveTo(130, 180); g.lineTo(380, 180); g.stroke();
        g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(370, 120); g.lineTo(450, 180); g.lineTo(370, 240); g.fill();
        g.strokeStyle = YELLOW; g.beginPath(); g.moveTo(382, 332); g.lineTo(132, 332); g.stroke();
        g.fillStyle = YELLOW; g.beginPath(); g.moveTo(142, 272); g.lineTo(62, 332); g.lineTo(142, 392); g.fill();
        g.fillStyle = '#ffffff';
        g.font = '900 300px Arial, sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('S', 256, 262);
    }, { repeat: false });
}
function wordmarkTex() {
    return canvasTex('sw_wordmark', 1024, 256, (g) => {
        g.fillStyle = DARK;
        g.fillRect(0, 0, 1024, 256);
        g.font = 'bold italic 170px Arial, sans-serif';
        g.textBaseline = 'middle';
        g.fillStyle = '#ffffff';
        g.fillText('SUB', 170, 132);
        g.fillStyle = YELLOW;
        g.fillText('WAY', 520, 132);
        g.fillStyle = '#7cc242';
        g.fillRect(170, 214, 680, 12);
    }, { repeat: false });
}
/** A little sub, drawn: bread round its fillings (for the menu boards). */
function drawSub(g, x, y, w, s) {
    const fill = s.proteins.slice(0, 3).map((p) => '#' + (COLORS[p] || 0xcc6644).toString(16).padStart(6, '0'));
    g.fillStyle = '#d9a75a';
    g.beginPath(); g.ellipse(x + w / 2, y + 22, w / 2, 13, 0, 0, 7); g.fill();
    g.fillStyle = '#8fd14f'; g.fillRect(x + 6, y + 6, w - 12, 6);
    fill.forEach((c, i) => { g.fillStyle = c; g.fillRect(x + 8, y + 9 + i * 4, w - 16, 5); });
    g.fillStyle = '#e23b2a'; for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(x + 14 + k * (w - 28) / 3, y + 8, 5, 0, 7); g.fill(); }
    g.fillStyle = '#e8b770';
    g.beginPath(); g.ellipse(x + w / 2, y + 2, w / 2, 9, 0, Math.PI, 0); g.fill();
}
/** One digital menu board: a category's subs with their 6" and Footlong prices, or the deals. */
function boardTex(kind) {
    return canvasTex(`sw_board_${kind}`, 768, 432, (g) => {
        g.fillStyle = DARK;
        g.fillRect(0, 0, 768, 432);
        g.fillStyle = '#0f4d2f'; g.fillRect(0, 0, 768, 64);
        g.fillStyle = YELLOW;
        g.font = 'bold 40px Arial, sans-serif';
        if (kind === 'deals') {
            g.fillText('TODAY’S DEALS', 24, 46);
            const rows = [['$4.99', 'SUB OF THE DAY', 'Spicy Italian 6"'], ['$6.99', 'MEAL OF THE DAY', 'Sub, chips & a drink'], ['+$3.60', 'MAKE IT A COMBO', 'Any sub: chips + fountain drink'], ['$0.99', 'FRESH-BAKED COOKIES', 'Chocolate Chip, Raspberry Cheesecake...']];
            rows.forEach(([p, t, d], i) => {
                const y = 96 + i * 82;
                g.fillStyle = '#ffffff'; g.font = 'bold 30px Arial, sans-serif'; g.fillText(t, 200, y + 20);
                g.fillStyle = '#b7d9a8'; g.font = '22px Arial, sans-serif'; g.fillText(d, 200, y + 50);
                g.fillStyle = YELLOW; g.font = 'bold 46px Arial, sans-serif'; g.fillText(p, 24, y + 42);
            });
            return;
        }
        g.fillText(kind.toUpperCase(), 24, 46);
        g.fillStyle = '#b7d9a8'; g.font = '20px Arial, sans-serif';
        g.textAlign = 'right'; g.fillText('6"        FOOTLONG', 744, 42); g.textAlign = 'left';
        const subs = SANDWICHES.filter((s) => (kind === 'Steak & Chicken' ? s.cat === 'Steak' || s.cat === 'Chicken' : kind === 'Clubs & Favorites' ? s.cat === 'Clubs' || s.cat === 'Local Favorites' : s.cat === kind)).slice(0, 7);
        subs.forEach((s, i) => {
            const y = 78 + i * 50;
            drawSub(g, 20, y + 4, 92, s);
            g.fillStyle = '#ffffff'; g.font = 'bold 26px Arial, sans-serif';
            g.fillText(s.name.length > 26 ? s.name.slice(0, 25) + '.' : s.name, 128, y + 30);
            g.textAlign = 'right';
            g.fillStyle = YELLOW; g.font = 'bold 26px Arial, sans-serif';
            g.fillText(`$${s.price.toFixed(2)}`, 610, y + 30);
            g.fillText(`$${sizePrice(s, true).toFixed(2)}`, 744, y + 30);
            g.textAlign = 'left';
        });
    }, { repeat: false });
}

/** The nook's static parts into `kit` (world coordinates, floor y0). (Its solid boxes are the layout's.) */
export function buildSubway(kit, y0) {
    const N = NOOK, L = LINE;
    const green = mat('sw_green', { color: 0x1f8a3b, glow: 0.45, rough: 0.8 }), lime = mat('sw_lime', { color: 0x7cc242, glow: 0.45, rough: 0.8 });
    const wood = mat('sw_wood', { color: 0xc89b6a, glow: 0.45, rough: 0.8 }), white = mat('sw_white', { color: 0xf3f2ee, glow: 0.5, rough: 0.5 });
    const steel = mat('sw_steel', { color: 0xc9cdd1, glow: 0.45, rough: 0.3, metal: 0.7 }), black = mat('sw_black', { color: 0x1a1b1c, glow: 0.3, rough: 0.6 });
    const glass = mat('sw_glass', { color: 0xdff2fb, glow: 0.4, rough: 0.05, transparent: true, opacity: 0.25 });
    const dark = mat('sw_dark', { color: 0x0b3b24, glow: 0.4, rough: 0.7 });
    // walls: green up top, wood wainscot; the back wall (the store's front) and both sides
    kit.block(wood, N.x0, y0, N.z0, N.x1, y0 + 1.3, N.z0 + 0.06);
    kit.block(green, N.x0, y0 + 1.3, N.z0, N.x1, y0 + 4.2, N.z0 + 0.06);
    for (const [x, d] of [[N.x0, 1], [N.x1, -1]]) {
        kit.block(wood, x - 0.06 * (d < 0 ? 1 : 0), y0, N.z0, x + 0.06 * (d > 0 ? 1 : 0), y0 + 1.3, N.z1);
        kit.block(d > 0 ? green : lime, x - 0.06 * (d < 0 ? 1 : 0), y0 + 1.3, N.z0, x + 0.06 * (d > 0 ? 1 : 0), y0 + 4.2, N.z1);
    }
    // the S logo big on the east wall, the wordmark over the door on the soffit, the soffit itself
    kit.plane(mat('sw_logo_m', { color: 0xffffff, map: logoTex(), glow: 0.55 }), 2.4, 2.4, N.x1 - 0.08, y0 + 2.6, (N.z0 + N.z1) / 2 + 1.2, { ry: -Math.PI / 2 });
    kit.flat(white, N.x0, N.z0, N.x1, N.z1, y0 + 4.2, { up: false });
    kit.block(dark, N.x0, y0 + 4.2, N.z1 - 0.1, N.x1, y0 + 5.4, N.z1 + 0.05);
    kit.plane(mat('sw_word_m', { color: 0xffffff, map: wordmarkTex(), glow: 0.7 }), 6.4, 1.1, (N.x0 + N.x1) / 2, y0 + 4.8, N.z1 + 0.07);
    for (let x = N.x0 + 1.5; x < N.x1; x += 2.6) kit.cyl(mat('sw_can', { color: 0xfff4d8, basic: true }), 0.1, 0.1, 0.02, x, y0 + 4.19, (N.z0 + N.z1) / 2, { seg: 10 });
    // the line: white counter, steel top, the sneeze guard over the fixings bins, the register at the end
    kit.block(white, L.x0, y0, L.zb, L.x1, y0 + L.h - 0.04, L.zf);
    kit.block(steel, L.x0 - 0.02, y0 + L.h - 0.04, L.zb - 0.05, L.x1 + 0.02, y0 + L.h, L.zf + 0.05);
    kit.block(lime, L.x0, y0 + 0.1, L.zf, L.x1, y0 + 0.3, L.zf + 0.02);
    kit.block(glass, L.x0 + 1.15, y0 + L.h + 0.32, L.zf - 0.05, L.x0 + 7.15, y0 + L.h + 0.34, L.zf + 0.3);
    kit.block(glass, L.x0 + 1.15, y0 + L.h + 0.0, L.zf + 0.28, L.x0 + 7.15, y0 + L.h + 0.34, L.zf + 0.3);
    for (let x = L.x0 + 1.15; x <= L.x0 + 7.2; x += 2.0) kit.block(steel, x - 0.015, y0 + L.h, L.zf + 0.27, x + 0.015, y0 + L.h + 0.35, L.zf + 0.31);
    kit.block(black, L.x1 - 0.75, y0 + L.h, L.zb + 0.1, L.x1 - 0.35, y0 + L.h + 0.12, L.zb + 0.45);
    kit.block(mat('sw_screen', { color: 0x2a9a4a, basic: true }), L.x1 - 0.7, y0 + L.h + 0.14, L.zb + 0.32, L.x1 - 0.4, y0 + L.h + 0.36, L.zb + 0.35);
    kit.plane(mat('sw_start', { color: 0xffffff, map: canvasTex('sw_start_t', 256, 64, (g) => { g.fillStyle = YELLOW; g.fillRect(0, 0, 256, 64); g.fillStyle = DARK; g.font = 'bold 34px Arial, sans-serif'; g.textAlign = 'center'; g.fillText('ORDER HERE', 128, 44); }, { repeat: false }), glow: 0.6 }),
        0.9, 0.22, L.x0 + 0.6, y0 + L.h - 0.2, L.zf + 0.035);
    kit.plane(mat('sw_pay', { color: 0xffffff, map: canvasTex('sw_pay_t', 256, 64, (g) => { g.fillStyle = YELLOW; g.fillRect(0, 0, 256, 64); g.fillStyle = DARK; g.font = 'bold 34px Arial, sans-serif'; g.textAlign = 'center'; g.fillText('PAY HERE', 128, 44); }, { repeat: false }), glow: 0.6 }),
        0.9, 0.22, L.x1 - 0.5, y0 + L.h - 0.2, L.zf + 0.035);
    // behind: the back counter, the bread rack (loaves of each bread), the toasting oven, the cutting board
    kit.block(steel, N.x0 + 0.3, y0, N.z0 + 0.1, N.x1 - 0.3, y0 + 0.9, N.z0 + 0.75);
    for (let k = 0; k < 5; k++) kit.block(steel, N.x0 + 0.4, y0 + 0.95 + k * 0.3, N.z0 + 0.1, N.x0 + 2.4, y0 + 0.97 + k * 0.3, N.z0 + 0.6);   // (the bread rack: a shelf a bread)
    kit.block(black, OVEN.x - 0.4, y0 + 0.9, OVEN.z - 0.35, OVEN.x + 0.4, y0 + 1.5, OVEN.z + 0.3);
    kit.block(mat('sw_ovenglow', { color: 0xff8a3a, basic: true }), OVEN.x - 0.3, y0 + 1.05, OVEN.z + 0.31, OVEN.x + 0.3, y0 + 1.3, OVEN.z + 0.32);
    // out front: a fountain against the west wall, a chips and cookies rack, a table
    kit.block(black, N.x0 + 0.1, y0, CUSTOMER_Z + 1.2, N.x0 + 0.75, y0 + 1.0, CUSTOMER_Z + 2.6);
    kit.block(mat('sw_fountain', { color: 0x1a5fb4, glow: 0.5 }), N.x0 + 0.1, y0 + 1.0, CUSTOMER_Z + 1.2, N.x0 + 0.7, y0 + 1.8, CUSTOMER_Z + 2.6);
    kit.block(steel, N.x1 - 0.7, y0, CUSTOMER_Z + 0.4, N.x1 - 0.1, y0 + 1.5, CUSTOMER_Z + 1.4);
    kit.box(wood, 0.8, 0.05, 0.8, N.x0 + 2.2, y0 + 0.75, N.z1 - 1.2);
    kit.cyl(black, 0.04, 0.04, 0.75, N.x0 + 2.2, y0 + 0.37, N.z1 - 1.2, { seg: 6 });
}

// ---------------------------------------------------------------------------------------------------------------------
// The line: a sandwich being made, and the artist making it
// ---------------------------------------------------------------------------------------------------------------------
const LINES = {
    hi: ['Hi, welcome to Subway! What can I get started for you?', 'Welcome to Subway. What are we making today?', 'Hey, welcome in. What can I get you?'],
    size: ['Six inch or footlong?', 'Is that a six inch or a footlong?'],
    bread: ['What kind of bread would you like?', 'And what bread?'],
    toast: ['Do you want that toasted?', 'Toasted?'],
    cheese: ['What kind of cheese?', 'Any cheese on that?'],
    veg: ['What veggies would you like on it?', 'Alright, what veggies?'],
    sauce: ['Any sauces?', 'What sauce would you like?'],
    season: ['Salt and pepper? Oregano?', 'Any seasonings?'],
    combo: ['Do you want to make it a meal? Chips and a drink?', 'Would you like to make that a combo?'],
    total: ['Alright, your total is {total}.', 'That comes to {total}.'],
    thanks: ['Thank you! Have a good one.', 'Here you go. Enjoy your sub!', 'Thanks, come back soon!'],
    cancel: ['Okay... I\'ll just throw this out then.', 'Alright. Never mind, I guess.'],
    declined: ['Your card declined. Do you want to try another one?', 'Sorry, it says declined.'],
    noOn: ['That doesn\x27t come on this one. It\x27d be an add-on.', 'That\x27s not an add-on, sorry.'],
    three: ['Only three sauces, sorry.', 'Three sauces max.'],
};
const pick = (k, fill = {}) => { const l = LINES[k]; let s = l[Math.floor(Math.random() * l.length)]; for (const [a, b] of Object.entries(fill)) s = s.replace(`{${a}}`, b); return s; };


const MORE_LINES = {
    build: ['Alright, what would you like on it?', 'What do you want on it?'],
    toastAgain: ['Again? Okay...', 'Back in it goes.', 'It\'s getting pretty dark.'],
    burnt: ['That\'s... completely black. You sure about this?', 'I mean, it\'s your sandwich.'],
    closed: ['We\'re closed.'],
};
Object.assign(LINES, MORE_LINES);

// ---------------------------------------------------------------------------------------------------------------------
// The ingredients, as things: the same pieces fill the bins under the glass and pile up on your sandwich.
//   geo: disc (slices), ring, shred, leaf, fold (a folded deli slice), strip, chunk, ball, mound, tri (a cheese triangle)
// ---------------------------------------------------------------------------------------------------------------------
const ING = {
    Lettuce: { geo: 'shred', s: [0.035, 0.004, 0.007], n: 60 }, Spinach: { geo: 'leaf', s: [0.03, 0.002, 0.022], n: 40 },
    Tomatoes: { geo: 'disc', s: [0.035, 0.006], n: 18, inner: 0xf26a50 }, Cucumbers: { geo: 'disc', s: [0.02, 0.005], n: 26, inner: 0xd8efb0 },
    Pickles: { geo: 'disc', s: [0.016, 0.004], n: 30, inner: 0xc8d27a }, 'Green Peppers': { geo: 'strip', s: [0.05, 0.006, 0.01], n: 30 },
    'Black Olives': { geo: 'ring', s: [0.008, 0.003], n: 40 }, 'Red Onions': { geo: 'ring', s: [0.02, 0.003], n: 24 },
    'Jalapeños': { geo: 'ring', s: [0.011, 0.004], n: 34 }, 'Banana Peppers': { geo: 'ring', s: [0.013, 0.004], n: 34 },
    Pepperoni: { geo: 'disc', s: [0.02, 0.003], n: 34, inner: 0xc8482c }, 'Genoa Salami': { geo: 'disc', s: [0.032, 0.003], n: 20, inner: 0xc05868 },
    'Black Forest Ham': { geo: 'fold', s: [0.07, 0.012, 0.045], n: 12 }, Turkey: { geo: 'fold', s: [0.07, 0.012, 0.045], n: 12 },
    'Roast Beef': { geo: 'fold', s: [0.07, 0.012, 0.045], n: 12 }, Capicola: { geo: 'disc', s: [0.03, 0.003], n: 18 }, 'Spicy Pepperoni': { geo: 'disc', s: [0.02, 0.003], n: 30 },
    Bologna: { geo: 'disc', s: [0.04, 0.003], n: 12 }, Salami: { geo: 'disc', s: [0.03, 0.003], n: 18 },
    Steak: { geo: 'strip', s: [0.04, 0.008, 0.012], n: 34 }, 'Rotisserie-Style Chicken': { geo: 'chunk', s: [0.02, 0.014, 0.018], n: 30 },
    'Teriyaki-Glazed Chicken': { geo: 'chunk', s: [0.02, 0.014, 0.018], n: 30 }, 'Grilled Chicken': { geo: 'strip', s: [0.05, 0.01, 0.018], n: 22 },
    Meatballs: { geo: 'ball', s: [0.018], n: 16, base: 0xb0281c }, Tuna: { geo: 'mound', s: [0.12, 0.04, 0.1], n: 2 },
    Bacon: { geo: 'strip', s: [0.075, 0.004, 0.016], n: 18 }, 'Smashed Avocado': { geo: 'mound', s: [0.13, 0.035, 0.11], n: 2 },
    American: { geo: 'tri', s: [0.045, 0.003], n: 24 }, 'Pepper Jack': { geo: 'tri', s: [0.045, 0.003], n: 24 }, Provolone: { geo: 'tri', s: [0.045, 0.003], n: 24 },
    'Monterey Cheddar': { geo: 'tri', s: [0.045, 0.003], n: 24 },
};
const GEO = {};
function geoOf(kind) {
    if (GEO[kind]) return GEO[kind];
    let g;
    if (kind === 'disc') g = new THREE.CylinderGeometry(1, 1, 1, 12);
    else if (kind === 'ring') { g = new THREE.TorusGeometry(1, 0.32, 5, 10); g.rotateX(Math.PI / 2); }
    else if (kind === 'tri') g = new THREE.CylinderGeometry(1, 1, 1, 3);
    else if (kind === 'ball' || kind === 'mound') g = new THREE.SphereGeometry(1, 10, 7);
    else if (kind === 'fold') { g = new THREE.BoxGeometry(1, 1, 1, 4, 1, 1); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + Math.sin((p.getX(i) + 0.5) * Math.PI) * 0.6); g.computeVertexNormals(); }
    else g = new THREE.BoxGeometry(1, 1, 1);
    return (GEO[kind] = g);
}
/** A piece's scale for its kind (geometries are unit sized). */
function pieceScale(I, k = 1) {
    const s = I.s;
    if (I.geo === 'disc' || I.geo === 'tri') return [s[0] * k, s[1] * k, s[0] * k];
    if (I.geo === 'ring') return [s[0] * k, s[1] * k * 3, s[0] * k];
    if (I.geo === 'ball') return [s[0] * k, s[0] * k, s[0] * k];
    if (I.geo === 'mound') return [s[0] / 2 * k, s[1] * k, s[2] / 2 * k];
    return [s[0] * k, s[1] * k, s[2] * k];
}
const rnd = (i) => { const r = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return r - Math.floor(r); };

// what you say when you pick something (Kaj's voice)
const SAY = {
    sub: (s, foot) => `Can I get a ${foot ? 'footlong' : 'six inch'} ${s.name.replace(/®|™/g, '')}?`,
    loaf: (b, foot) => `Can I get a ${foot ? 'footlong' : 'six inch'} on ${b}?`, bread: (b) => `${b}, please.`,
    toast: 'Can you toast it?', toastAgain: 'Toast it again.', more: (m) => `Could I get more ${m.toLowerCase()}?`, regular: (m) => `Just the regular ${m.toLowerCase()}.`,
    add: (m) => `Add some ${m.toLowerCase()}.`, noadd: (m) => `Actually, no ${m.toLowerCase()}.`,
    cheese: (c) => `${c} cheese.`, extra: (c) => `Extra ${c.toLowerCase()}.`, nocheese: 'No cheese, actually.',
    veg: (v, a) => (a === undefined ? `No ${v.toLowerCase()}.` : a === 1 ? `${v}.` : `${AMOUNTS[a]} ${v.toLowerCase()}.`),
    sauce: (s, on) => (on ? `${s.replace(/™/g, '')}.` : `No ${s.replace(/™/g, '').toLowerCase()}.`), season: (s, on) => (on ? `A little ${s.toLowerCase()}.` : `No ${s.toLowerCase()}.`),
    chips: (c) => `I'll take the ${c.replace(/®/g, '')}.`, drink: (d) => `And a ${d.replace(/®/g, '')}.`, done: "That's it.", pay: 'Here you go.',
};
// the order: 'start' (point at a loaf or a sub on the menu) -> 'bread' (a menu sub: which bread) -> 'build' (point at anything
// to put on it, in any order; the oven toasts it, again and again) -> 'combo' -> 'review' (the card reader)
const STAGES = ['start', 'bread', 'build', 'combo', 'review'];
const DO = {
    start: 'Point at a loaf on the rack (short 6", long Footlong) to build your own, or at a sub\'s price on a menu board',
    bread: 'Point at the loaf you want it on',
    build: 'Point at meats, cheese, veggies, sauces, shakers; the oven toasts it (again for darker). E: that\'s it',
    combo: 'Point at chips and a fountain button for a combo (E: no thanks)', review: 'Point at the card reader to pay',
};
const _ray = new THREE.Raycaster(), _v = new THREE.Vector3(), _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const STATION = { meat: AT.meat, addon: AT.meat, cheese: AT.cheese, veg: AT.veg, sauce: AT.sauce, season: AT.sauce + 1.2 };

export class SubwayLine {
    /** `store` is the Walmart (people, say, hooks, y0). Its `group` (the sandwich) and `targets` go in the store's interior. */
    constructor(store) {
        this.s = store;
        this.order = null;
        this.stage = null;
        this.closed = false;
        this.undoStack = [];
        this.group = new THREE.Group();
        this.group.name = 'subway_sandwich';
        this.group.visible = false;
        this.pos = { x: AT.bread, z: (LINE.zb + LINE.zf) / 2, y: LINE.h };
        this.station = AT.bread;
        this.toastT = 0;
        this._mats = new Map();
        this.targets = new THREE.Group();
        this.targets.name = 'subway_targets';
        this.hits = [];
        this._buildTargets(store.y0);
        this.hover = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xffc20e, depthTest: false }));
        this.hover.renderOrder = 999;
        this.hover.visible = false;
        this.targets.add(this.hover);
        this.hud = null;
    }

    _m(c) {
        if (!this._mats.has(c)) this._mats.set(c, new THREE.MeshLambertMaterial({ color: c, emissive: new THREE.Color(c), emissiveIntensity: 0.32 }));
        return this._mats.get(c);
    }
    _target(mesh, t) { mesh.userData.t = t; this.targets.add(mesh); this.hits.push(mesh); return mesh; }

    // ------------------------------------------------------------------------------------------- the line, modelled
    _buildTargets(y0) {
        const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
        const top = y0 + LINE.h;
        // each bin: a steel pan sunk in the counter, filled with its ingredient (instanced pieces, heaped)
        const bin = (name, x, z, kind) => {
            const pan = new THREE.Mesh(B(0.38, 0.06, 0.3), mat('sw_pan', { color: 0xc9cdd1, glow: 0.45, metal: 0.7, rough: 0.3 }));
            pan.position.set(x, top + 0.0, z);
            this.targets.add(pan);
            const I = ING[name];
            const color = COLORS[name] || 0xcccccc;
            if (I && I.base) { const b = new THREE.Mesh(B(0.35, 0.02, 0.27), this._m(I.base)); b.position.set(x, top + 0.03, z); this.targets.add(b); }
            if (I) {
                const n = I.n;
                const im = new THREE.InstancedMesh(geoOf(I.geo), this._m(color), n);
                for (let i = 0; i < n; i++) {
                    const k = name.length * 31 + i;
                    const layer = Math.floor(i / Math.max(1, n / 3));
                    _p.set(x + (rnd(k) - 0.5) * 0.3, top + 0.035 + layer * Math.max(0.006, I.s[1] * 0.9) + rnd(k + 7) * 0.006, z + (rnd(k + 3) - 0.5) * 0.22);
                    _e.set((rnd(k + 5) - 0.5) * 0.6, rnd(k + 9) * 6.28, (rnd(k + 11) - 0.5) * 0.6);
                    _q.setFromEuler(_e);
                    const sc = pieceScale(I);
                    _m4.compose(_p, _q, _s.set(sc[0], sc[1], sc[2]));
                    im.setMatrixAt(i, _m4);
                }
                im.instanceMatrix.needsUpdate = true;
                this.targets.add(im);
            }
            const hit = new THREE.Mesh(B(0.4, 0.1, 0.28), new THREE.MeshBasicMaterial({ visible: false }));   // (low, so the front row doesn't catch a look at the back one)
            hit.position.set(x, top + 0.05, z);
            this._target(hit, { kind, value: name, label: name, x });
        };
        MEATS.forEach((m, i) => bin(m, BIN_X0 + i * BIN_STEP, ROW_BACK, ADDONS.some((a) => a[0] === m) ? 'addon' : 'meat'));
        [...CHEESES, ...VEGGIES].forEach((c, i) => bin(c, BIN_X0 + i * BIN_STEP, ROW_FRONT, i < CHEESES.length ? 'cheese' : 'veg'));
        // little cards on the glass naming the bins
        // sauce bottles (squeeze bottles: body, label band, a nozzle) and the shakers
        SAUCES.forEach((sa, i) => {
            const x = LINE.x0 + 7.45 + i * 0.2, z = LINE.zb + 0.45;
            const body = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.2, 12), mat(`sw_sauce_${sa}`, { color: COLORS[sa] || 0xdddddd, glow: 0.5, rough: 0.4 }));
            body.position.set(x, top + 0.1, z);
            const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0405, 0.0405, 0.06, 12), mat('sw_label', { color: 0xf6f4ee, glow: 0.5 }));
            band.position.set(x, top + 0.1, z);
            const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.03, 0.06, 8), mat('sw_cap', { color: 0x1a1b1c, glow: 0.4 }));
            cap.position.set(x, top + 0.23, z);
            this.targets.add(band, cap);
            this._target(body, { kind: 'sauce', value: sa, label: sa, x });
        });
        SEASONINGS.forEach((se, i) => {
            const x = LINE.x0 + 9.95 + i * 0.13, z = LINE.zb + 0.5;
            const m = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.11, 10), mat(`sw_shaker_${i}`, { color: [0x222222, 0xf2f2f2, 0x6a8a3a, 0xe8d8a0][i], glow: 0.5 }));
            m.position.set(x, top + 0.055, z);
            const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 10), mat('sw_chrome', { color: 0xc8cdd0, glow: 0.4, metal: 0.8, rough: 0.25 }));
            lid.position.set(x, top + 0.12, z);
            this.targets.add(lid);
            this._target(m, { kind: 'season', value: se, label: se, x });
        });
        const reader = new THREE.Mesh(B(0.09, 0.14, 0.06), mat('sw_reader', { color: 0x1a1b1c, glow: 0.4 }));
        reader.position.set(LINE.x1 - 0.25, top + 0.07, LINE.zf - 0.12);
        reader.rotation.x = -0.4;
        this._target(reader, { kind: 'reader', label: 'Card reader' });
        // the bread rack: a shelf of each bread, short 6" loaves on the left, Footlongs on the right
        BREADS.forEach((b, k) => {
            const y = y0 + 0.99 + (4 - k) * 0.3, flat = b === 'Flatbread';
            for (const foot of [false, true]) {
                const L = foot ? 0.32 : 0.16, x0 = NOOK.x0 + (foot ? 1.35 : 0.5);
                for (let i = 0; i < (foot ? 3 : 4); i++) {
                    const loaf = new THREE.Mesh(flat ? B(L, 0.025, 0.12) : new THREE.CapsuleGeometry(0.035, L - 0.07, 4, 8).rotateZ(Math.PI / 2), mat(`sw_bread_${b}`, { color: COLORS[b], glow: 0.45, rough: 0.9 }));
                    loaf.position.set(x0 + (i % 2) * (L + 0.04) + L / 2, y + (flat ? 0.015 : 0.04), NOOK.z0 + 0.22 + Math.floor(i / 2) * 0.2);
                    this.targets.add(loaf);
                }
                const hit = new THREE.Mesh(B(foot ? 0.75 : 0.75, 0.2, 0.5), new THREE.MeshBasicMaterial({ visible: false }));
                hit.position.set(NOOK.x0 + (foot ? 1.75 : 0.85), y + 0.06, NOOK.z0 + 0.35);
                this._target(hit, { kind: 'loaf', value: b, foot, label: `${b} (${foot ? 'Footlong' : '6"'})` });
            }
        });
        const oven = new THREE.Mesh(B(0.8, 0.6, 0.65), new THREE.MeshBasicMaterial({ visible: false }));
        oven.position.set(OVEN.x, y0 + 1.2, OVEN.z);
        this._target(oven, { kind: 'oven', label: 'The oven' });
        CHIPS.forEach((c, i) => {
            const m = new THREE.Mesh(B(0.12, 0.2, 0.4), mat(`sw_chip_${i}`, { color: [0xe23b2a, 0xe86a1a, 0x1a7ad8, 0x2aa84a, 0x7a3ab8, 0x8a5a2a, 0xf2b81a, 0x6a3a1a][i], glow: 0.5 }));
            m.position.set(NOOK.x1 - 0.42, y0 + 0.25 + i * 0.16, CUSTOMER_Z + 0.9);
            this._target(m, { kind: 'chips', value: c, label: c });
        });
        DRINKS.forEach((d, i) => {
            const m = new THREE.Mesh(B(0.04, 0.12, 0.16), mat(`sw_tap_${i}`, { color: [0x1a4fb4, 0x111111, 0x2aa84a, 0x8ad43a, 0x7a1a2a, 0xf2d24a][i], glow: 0.55 }));
            m.position.set(NOOK.x0 + 0.72, y0 + 1.45, CUSTOMER_Z + 1.35 + i * 0.2);
            this._target(m, { kind: 'drink', value: d, label: d });
        });
        const boards = ['Steak & Chicken', 'Italians', 'Deli Classics', 'Clubs & Favorites', 'deals'];
        const bw = (NOOK.x1 - NOOK.x0 - 1.2) / boards.length, bh = (bw - 0.16) * 432 / 768;
        boards.forEach((k, i) => {
            const cx = NOOK.x0 + 0.6 + (i + 0.5) * bw;
            const frame = new THREE.Mesh(B(bw - 0.08, 1.4, 0.06), mat('sw_frame', { color: 0x1a1b1c, glow: 0.3 }));
            frame.position.set(cx, y0 + 2.85, NOOK.z0 + 0.09);
            this.targets.add(frame);
            const m = new THREE.Mesh(new THREE.PlaneGeometry(bw - 0.16, bh), mat(`sw_boardm_${i}`, { color: 0xffffff, map: boardTex(k), basic: true }));
            m.position.set(cx, y0 + 2.85, NOOK.z0 + 0.125);
            const subs = k === 'deals' ? null : SANDWICHES.filter((s) => (k === 'Steak & Chicken' ? s.cat === 'Steak' || s.cat === 'Chicken' : k === 'Clubs & Favorites' ? s.cat === 'Clubs' || s.cat === 'Local Favorites' : s.cat === k)).slice(0, 7);
            this._target(m, { kind: 'board', board: k, subs, label: k });
        });
        // the CLOSED sign (shown once you've shot the staff)
        this.closedSign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.7), mat('sw_closed', { color: 0xffffff, basic: true, map: canvasTex('sw_closed_t', 512, 160, (g) => {
            g.fillStyle = '#b71c1c'; g.fillRect(0, 0, 512, 160); g.fillStyle = '#ffffff'; g.font = 'bold 100px Arial, sans-serif'; g.textAlign = 'center'; g.fillText('CLOSED', 256, 120);
        }, { repeat: false }) }));
        this.closedSign.position.set((LINE.x0 + LINE.x1) / 2, y0 + LINE.h + 0.9, LINE.zf + 0.32);
        this.closedSign.visible = false;
        this.targets.add(this.closedSign);
    }

    _pick(eye, dir) {
        _ray.set(eye, dir);
        _ray.far = 10;   // (the bread rack and the boards are across the counter)
        const hit = _ray.intersectObjects(this.hits, false)[0];
        if (!hit) return null;
        const t = hit.object.userData.t;
        if (t.kind !== 'board') return { mesh: hit.object, t };
        const px = hit.uv.x * 768, py = (1 - hit.uv.y) * 432;
        if (!t.subs) {
            const row = Math.floor((py - 96) / 82);
            return row === 0 || row === 1 ? { mesh: hit.object, t, sub: SANDWICH.spicyitalian, foot: false, combo: row === 1 } : { mesh: hit.object, t };
        }
        const row = Math.floor((py - 78) / 50);
        const sub = t.subs[row];
        return sub ? { mesh: hit.object, t, sub, foot: px > 640 } : { mesh: hit.object, t };
    }
    _hint(p) {
        if (!p) return '';
        const o = this.order, t = p.t;
        if (t.kind === 'board') return p.sub ? `${p.sub.name} ${p.foot ? 'Footlong' : '6"'}  $${sizePrice(p.sub, p.foot).toFixed(2)}${p.combo ? ' (meal)' : ''}` : 'Menu board';
        if (t.kind === 'veg' && o) { const a = o.veggies[t.value]; return `${t.value}: ${a === undefined ? 'add' : a === 1 ? 'extra' : a === 2 ? 'light' : 'take off'}`; }
        if ((t.kind === 'meat' || t.kind === 'addon') && o) {
            const base = SANDWICH[o.key].proteins.includes(t.value), on = o.extras.includes(t.value);
            return base ? `${t.value}: more` : `${t.value}: ${on ? 'take off' : `add +$${(extraPrice(o, t.value) * (o.foot ? 2 : 1)).toFixed(2)}`}`;
        }
        if (t.kind === 'oven' && o) return o.toast ? `Toast it again (${o.toast}x so far)` : 'Toast it';
        return t.label;
    }

    // ------------------------------------------------------------------------------------------- the order
    /** The Subway staff still on (standing, unhurt, at work). */
    staff() {
        const P = this.s.people;
        return P ? P.list.filter((p) => p.counter && p.counter.kind === 'subway' && p.role === 'counter') : [];
    }
    artist() { return this.staff().find((p) => p.ped && !p.ped.isDead && p.ped.state === 'bar') || null; }
    say(kind, fill) {
        const a = this.artist();
        const text = pick(kind, fill);
        this.asked = text;
        if (a) this.s.say(a.ped, text, true, 4, true);
        return text;
    }
    you(text) { this.said = text; if (this.s.hooks.speakYou) this.s.hooks.speakYou(text); }
    _reach(x) {
        const a = this.artist();
        if (a) a.reachT = 0.9;
        this.reachX = x;
        this.reachT = 0.9;
        if (this.s._sound) this.s._sound('pick');
    }
    at(x, z) { return x > NOOK.x0 && x < NOOK.x1 && z > LINE.zf && z < NOOK.z1 + 1.5; }

    start() {
        if (this.closed) return;
        this.order = null;
        this.stage = 'start';
        this.undoStack = [];
        this.station = AT.bread;
        this.say('hi');
        this.rebuild();
    }
    _go(stage) {
        this.stage = stage;
        if (stage === 'bread') this.say('bread');
        if (stage === 'build') this.say('build');
        if (stage === 'combo') { this.say('combo'); this.station = AT.wrap; }
        if (stage === 'review') { this.say('total', { total: `$${price(this.order).total.toFixed(2)}` }); this.station = AT.wrap; }
        this.rebuild();
    }
    /** E at the line: start, or "that's it" (on to the next thing). */
    done() {
        if (this.closed) return;
        if (!this.stage) { this.start(); return; }
        if (this.stage === 'build') { this.you(SAY.done); this._go('combo'); }
        else if (this.stage === 'combo') { this.you(this.order.combo ? SAY.done : 'No thanks.'); this._go('review'); }
    }
    undo() {
        const u = this.undoStack.pop();
        if (!u) return;
        u();
        this.you('Actually, never mind that.');
        this.rebuild();
    }
    cancel(say = true) {
        if (!this.stage) return;
        if (say && this.order && !this.closed) this.say('cancel');
        this.order = null;
        this.stage = null;
        this.group.visible = false;
        this.toastT = 0;
    }

    /** A click at the line: whatever you're pointing at. True if it was taken as part of ordering (never a punch then). */
    click(eye, dir) {
        if (this.closed) return false;
        const p = this._pick(eye, dir);
        if (!this.stage) {
            // pointing at a loaf or a sub on the menu starts an order by itself
            if (!p || !(p.t.kind === 'loaf' || (p.t.kind === 'board' && p.sub))) return false;
            this.start();
        }
        if (!p) return true;
        const t = p.t, st = this.stage;
        const undo = (f) => this.undoStack.push(f);
        if (st === 'start') {
            if (t.kind === 'board' && p.sub) {
                this.order = newOrder(p.sub.key, 'Artisan Italian', p.foot);
                if (p.combo) this.order.combo = true;
                this.you(SAY.sub(p.sub, p.foot));
                this._go('bread');
            } else if (t.kind === 'loaf') {
                this.order = newOrder('custom', t.value, t.foot);
                this.you(SAY.loaf(t.value, t.foot));
                this._reach(AT.bread);
                this._go('build');
            }
            return true;
        }
        const o = this.order;
        if (!o) return true;
        if (st === 'bread') {
            if (t.kind === 'loaf') { o.bread = t.value; this.you(SAY.bread(t.value)); this._reach(AT.bread); this._go('build'); }
            return true;
        }
        if (st === 'build') {
            if (t.kind === 'oven') {
                // into the oven, as often as you ask: darker each time, black in the end
                if (this.toastT > 0) return true;
                o.toast++;
                this.toastT = 3.2;
                undo(() => { o.toast = Math.max(0, o.toast - 1); });
                this.you(o.toast > 1 ? SAY.toastAgain : SAY.toast);
                if (o.toast >= BURNT) this.say('burnt'); else if (o.toast > 1) this.say('toastAgain');
                return true;
            }
            if (t.kind === 'meat' || t.kind === 'addon') {
                const s = SANDWICH[o.key];
                if (s.proteins.includes(t.value)) {
                    const was = o.portion;
                    o.portion = (o.portion + 1) % 3;
                    undo(() => { o.portion = was; });
                    this.you(o.portion ? SAY.more(t.value) : SAY.regular(t.value));
                } else {
                    const on = o.extras.includes(t.value);
                    if (on) o.extras.splice(o.extras.indexOf(t.value), 1); else o.extras.push(t.value);
                    undo(() => { const i = o.extras.indexOf(t.value); if (on && i < 0) o.extras.push(t.value); else if (!on && i >= 0) o.extras.splice(i, 1); });
                    this.you(on ? SAY.noadd(t.value) : SAY.add(t.value));
                }
            } else if (t.kind === 'cheese') {
                const was = [o.cheese, o.extraCheese];
                if (o.cheese !== t.value) { o.cheese = t.value; o.extraCheese = false; this.you(SAY.cheese(t.value)); }
                else if (!o.extraCheese) { o.extraCheese = true; this.you(SAY.extra(t.value)); }
                else { o.cheese = null; o.extraCheese = false; this.you(SAY.nocheese); }
                undo(() => { [o.cheese, o.extraCheese] = was; });
            } else if (t.kind === 'veg') {
                const was = o.veggies[t.value];
                const nv = was === undefined ? 1 : was === 1 ? 2 : was === 2 ? 0 : undefined;
                if (nv === undefined) delete o.veggies[t.value]; else o.veggies[t.value] = nv;
                undo(() => { if (was === undefined) delete o.veggies[t.value]; else o.veggies[t.value] = was; });
                this.you(SAY.veg(t.value, nv));
            } else if (t.kind === 'sauce' || t.kind === 'season') {
                const list = t.kind === 'sauce' ? o.sauces : o.seasonings;
                const on = list.includes(t.value);
                if (!on && t.kind === 'sauce' && list.length >= 3) { this.you(`And ${t.value.toLowerCase()}?`); this.say('three'); return true; }
                if (on) list.splice(list.indexOf(t.value), 1); else list.push(t.value);
                undo(() => { const i = list.indexOf(t.value); if (on && i < 0) list.push(t.value); else if (!on && i >= 0) list.splice(i, 1); });
                this.you(t.kind === 'sauce' ? SAY.sauce(t.value, !on) : SAY.season(t.value, !on));
            } else return true;
            // the sandwich goes to that station, the artist reaches into the bin, it's piled on
            this.station = STATION[t.kind] || this.station;
            this._reach(t.x !== undefined ? t.x : this.station);
            this.rebuild();
            return true;
        }
        if (st === 'combo' && (t.kind === 'chips' || t.kind === 'drink')) {
            const was = [o.combo, o.chips, o.drink];
            o.combo = true;
            if (t.kind === 'chips') o.chips = t.value; else o.drink = t.value;
            undo(() => { [o.combo, o.chips, o.drink] = was; });
            this.you(t.kind === 'chips' ? SAY.chips(t.value) : SAY.drink(t.value));
            return true;
        }
        if (st === 'review' && t.kind === 'reader') { this.you(SAY.pay); this.pay(); }
        return true;
    }

    pay() {
        const o = this.order;
        if (!o) return 'No order';
        const t = price(o);
        const w = this.s.hooks.wallet;
        if (w && w.balance < t.total) { this.say('declined'); return 'Declined'; }
        if (w) w.charge(t.total, 'Subway');
        const left = this.s.hooks.give ? this.s.hooks.give(orderItems(o)) : 0;
        this.say('thanks');
        if (this.s.hooks.toast) this.s.hooks.toast(`Subway: ${describe(o)}. $${t.total.toFixed(2)}${left ? ` (no room for ${left} of it)` : ''}`, 5000);
        if (this.s._sound) this.s._sound('scan', 2);
        this.order = null;
        this.stage = null;
        this.group.visible = false;
        return null;
    }

    // ------------------------------------------------------------------------------------------- the sandwich, piled up
    /** One ingredient piece on the sandwich (local to the group). */
    _piece(name, x, y, z, k, seed) {
        const I = ING[name];
        const c = COLORS[name] || 0xcccccc;
        const m = new THREE.Mesh(geoOf(I ? I.geo : 'box'), this._m(c));
        const sc = I ? pieceScale(I, k) : [0.02 * k, 0.005 * k, 0.02 * k];
        m.scale.set(sc[0], sc[1], sc[2]);
        m.position.set(x, y + sc[1] / 2, z);
        m.rotation.set((rnd(seed) - 0.5) * 0.3, rnd(seed + 1) * 6.28, (rnd(seed + 2) - 0.5) * 0.3);
        this.group.add(m);
        return sc[1];
    }
    _slab(c, w, h, d, x, y, z) {
        const m = new THREE.Mesh(geoOf('box'), this._m(c));
        m.scale.set(w, h, d);
        m.position.set(x, y + h / 2, z);
        this.group.add(m);
        return m;
    }
    rebuild() {
        const g = this.group;
        while (g.children.length) g.remove(g.children[0]);
        const o = this.order;
        if (!o) { g.visible = false; return; }
        g.visible = true;
        const k = 1.6;                          // (a bit bigger than life, so you can see it from your side of the glass)
        const L = (o.foot ? 0.32 : 0.16) * k, W = 0.075 * k;
        // the bread darkens with every time in the oven, black at BURNT
        const bc = new THREE.Color(COLORS[o.bread] || 0xe8c486).lerp(new THREE.Color(0x0d0907), Math.min(1, o.toast / BURNT)).getHex();
        if (this.stage === 'review' || this.stage === 'combo') {
            this._slab(0xf4f1e6, L * 1.05, 0.07 * k, W * 1.15, 0, 0, 0);        // wrapped
            this._slab(0x008938, L * 0.6, 0.071 * k, W * 0.3, 0, 0, 0);
            return;
        }
        this._slab(bc, L, 0.022 * k, W, 0, 0, 0);
        const lid = this._slab(bc, L, 0.018 * k, W * 0.92, 0, 0, -W * 0.95);
        lid.rotation.x = -0.4;
        let h = 0.022 * k, seed = 1;
        const along = (i, n) => ((i + 0.5) / n - 0.5) * L * 0.92;
        const across = (i) => (rnd(i * 3.1) - 0.5) * W * 0.6;
        // meats: each laid along the bread (more of the sub's own for 50% more / double)
        const meats = meatsOf(o);
        meats.forEach((m, j) => {
            const I = ING[m], reps = 1 + (SANDWICH[o.key].proteins.includes(m) ? o.portion : 0);
            const per = I && (I.geo === 'fold' || I.geo === 'mound') ? (o.foot ? 3 : 2) : (o.foot ? 7 : 4);
            let top = 0;
            for (let r = 0; r < reps; r++) for (let i = 0; i < per; i++) top = Math.max(top, this._piece(m, along(i, per), h + r * 0.004 * k, across(seed), k * (I && I.geo === 'mound' ? 0.6 : 1), seed++));
            h += Math.max(0.004 * k, top * 0.5);
        });
        if (o.cheese) {
            const n = (o.foot ? 4 : 2) * (o.extraCheese ? 2 : 1);
            for (let i = 0; i < n; i++) this._piece(o.cheese, along(i % (n / (o.extraCheese ? 2 : 1)), n / (o.extraCheese ? 2 : 1)), h + (i >= n / 2 && o.extraCheese ? 0.004 : 0), 0, k, seed++);
            h += 0.004 * k * (o.extraCheese ? 2 : 1);
        }
        for (const [v, amt] of Object.entries(o.veggies)) {
            const I = ING[v];
            const n = Math.round((o.foot ? 2 : 1) * (I && I.geo === 'shred' ? 14 : 6) * [0.5, 1, 1.7][amt]);
            for (let i = 0; i < n; i++) this._piece(v, (rnd(seed * 1.7) - 0.5) * L * 0.9, h + rnd(seed * 2.3) * 0.006 * k, across(seed), k, seed++);
            h += 0.004 * k;
        }
        o.sauces.forEach((sa, j) => {
            for (let i = 0; i < 6; i++) {
                const m = this._slab(COLORS[sa] || 0xffffff, L * 0.17, 0.003 * k, 0.004 * k, along(i, 6), h, (i % 2 ? 1 : -1) * 0.012 * k + j * 0.006 * k);
                m.rotation.y = i % 2 ? 0.5 : -0.5;
            }
        });
        if (o.sauces.length) h += 0.003 * k;
        for (let i = 0; i < 6 * o.seasonings.length; i++) this._slab(0x3a3a2a, 0.003 * k, 0.002 * k, 0.003 * k, (rnd(seed * 5.1) - 0.5) * L, h, across(seed++));
    }

    /** Each frame: the sandwich along the line (into the oven while it toasts), the artist with it; closing if the staff were shot. */
    update(dt, ctx) {
        const pl = ctx && ctx.player;
        // shot (or hurt, or killed) one of the Subway staff: it's closed, for good
        if (!this.closed && this.s.people && this.s.people.active) {
            for (const p of this.staff()) {
                const ped = p.ped;
                if (ped && (ped.isDead || (ped.maxHp && ped.hp < ped.maxHp) || (ped.state !== 'bar' && ped.state !== 'talking'))) { this.close(); break; }
            }
        }
        if (this.stage && pl && !(pl.x > NOOK.x0 - 2 && pl.x < NOOK.x1 + 2 && pl.z > LINE.zf && pl.z < NOOK.z1 + 4)) this.cancel(true);
        const p = !this.closed && ctx && ctx.look && pl && this.at(pl.x, pl.z) ? this._pick(ctx.look.eye, ctx.look.dir) : null;
        this.hovered = p && (this.stage || p.t.kind === 'loaf' || (p.t.kind === 'board' && p.sub)) ? p : null;
        if (this.hovered && this.hovered.t.kind !== 'board') {
            const b = new THREE.Box3().setFromObject(this.hovered.mesh);
            b.getCenter(this.hover.position);
            b.getSize(_v);
            this.hover.scale.set(_v.x + 0.03, _v.y + 0.03, _v.z + 0.03);
            this.hover.visible = true;
        } else this.hover.visible = false;
        this._drawHud(pl);
        if (!this.order) return;
        const y0 = this.s.y0;
        let tx = this.station, tz = (LINE.zb + LINE.zf) / 2, ty = LINE.h;
        if (this.toastT > 0) {
            this.toastT -= dt;
            tx = OVEN.x; tz = OVEN.z; ty = 1.06;
            if (this.toastT <= 0) this.rebuild();    // (out of the oven: darker)
        }
        const kk = Math.min(1, dt * 3);
        this.pos.x += (tx - this.pos.x) * kk;
        this.pos.z += (tz - this.pos.z) * kk;
        this.pos.y += (ty - this.pos.y) * kk;
        this.group.position.set(this.pos.x, y0 + this.pos.y, this.pos.z);
        const a = this.artist();
        if (a) {
            this.reachT = Math.max(0, (this.reachT || 0) - dt);
            const x = this.reachT > 0 ? this.reachX : this.pos.x;
            a.home.x = Math.max(LINE.x0 + 0.4, Math.min(LINE.x1 - 0.4, x));
            a.home.z = this.toastT > 0 ? OVEN.z + 0.9 : STAFF_Z;
            a.home.yaw = this.toastT > 0 ? Math.PI : 0;
        }
    }
    close() {
        if (this.closed) return;
        this.closed = true;
        this.s.subwayClosed = true;
        this.cancel(false);
        this.closedSign.visible = true;
        if (this.s.hooks.toast) this.s.hooks.toast('Subway is closed. (You shot the staff.)', 3500);
    }

    _drawHud(pl) {
        if (typeof document === 'undefined') return;
        if (!this.hud) {
            this.hud = document.createElement('div');
            this.hud.style.cssText = 'position:fixed;left:16px;top:230px;width:330px;z-index:60;pointer-events:none;background:rgba(11,59,36,0.88);color:#fff;'
                + 'border-radius:10px;padding:10px 12px;font:13px/1.4 "Segoe UI",Roboto,Arial,sans-serif;display:none';
            document.body.appendChild(this.hud);
        }
        const near = pl && this.at(pl.x, pl.z) && !this.closed;
        if (!this.stage && !(near && this.hovered)) { if (this.hud.style.display !== 'none') this.hud.style.display = 'none'; return; }
        const o = this.order, t = o ? price(o) : null;
        const html = '<div style="font:italic 900 18px Arial,sans-serif"><span>SUB</span><span style="color:#ffc20e">WAY</span></div>'
            + (this.stage && this.asked ? `<div style="margin-top:4px">“${this.asked}”</div>` : '')
            + (this.stage && this.said ? `<div style="opacity:0.75">You: “${this.said}”</div>` : '')
            + `<div style="margin-top:6px;color:#ffc20e">${DO[this.stage || 'start']}</div>`
            + (this.hovered ? `<div style="margin-top:4px">▸ ${this._hint(this.hovered)}</div>` : '')
            + (o ? `<div style="margin-top:6px;font-size:12px;opacity:0.85">${describe(o)}${o.combo ? `; ${o.chips}, ${o.drink}` : ''}</div><div style="margin-top:2px;font-weight:700">$${t.total.toFixed(2)}</div>` : '')
            + '<div style="margin-top:6px;font-size:11px;opacity:0.6">Point + click · E: that\'s it · Backspace: take it off · walk away: cancel</div>';
        if (html !== this._hudHtml) { this.hud.innerHTML = html; this._hudHtml = html; }
        if (this.hud.style.display !== 'block') this.hud.style.display = 'block';
    }
}

export { SANDWICHES, CATEGORIES, price, describe, STAGES };
