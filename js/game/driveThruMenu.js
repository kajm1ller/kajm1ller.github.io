/**
 * Kaj Simulator - the drive-thru menu boards (no three.js; canvas only when painting).
 *
 *  - `DT_MENUS`: McDonald's ('mcd', after references/mcdonaldsscreen.webp: two portrait panels, Under $3 tiles and the
 *    numbered Extra Value Meals on the left; Drinks, McValue, Happy Meal, Sweets & Treats, Sides & More on the right) and
 *    Taco Bell ('tb', after references/tacobellscreen.jpeg: purple-headed Combos, Cantina Chicken Meals, two promos on
 *    the left; Tacos, Cantina Chicken, Burritos, Specialties, Drinks & Sweets, the Cravings Value Menu and YOUR ORDER on
 *    the right). Each item: { key, name, say (what you say ordering it), price, art, shape, color }.
 *  - `menuHot(id)`: where each item is on its board, [{ key, x, y, w, h }] in canvas pixels (laid out by the same code
 *    that paints, run once against a stub context). `itemAt(id, px, py)`: the item under a point.
 *  - `paintMenu(id, canvas, { hover, order })`: the board, the item under the crosshair outlined, the order so far in
 *    YOUR ORDER (Taco Bell) / on the order screen (`paintOrderScreen`, McDonald's).
 *  - `orderTotals(id, order)`: { sub, tax, total } (Wood County, Ohio: 6.75 %).
 *  - `DT_FOODS`: every item as a food for drugs.js (eaten, heals), id `dt_<menu>_<key>`.
 */
export const TAX = 0.0675;

// ---------------------------------------------------------------- the menus
// [key, name, price, art, say?]: art picks the picture (and the inventory model), say what's said ordering it
const MCD = [
    ['nug4', '4 pc. Chicken McNuggets', 2.99, 'nuggets', 'a four piece McNuggets'],
    ['mcdouble', 'McDouble', 2.99, 'double', 'a McDouble'],
    ['mcchicken', 'McChicken', 2.00, 'chicken', 'a McChicken'],
    ['caesar', 'Bacon Caesar McCrispy Meal', 13.19, 'crispy', 'a Bacon Caesar McCrispy meal'],
    ['m1', 'Big Mac Meal', 11.79, 'bigmac', 'a number one, Big Mac meal'],
    ['m2a', 'Quarter Pounder with Cheese Meal', 11.89, 'qpc', 'a number two, Quarter Pounder with Cheese meal'],
    ['m2b', 'Quarter Pounder with Cheese & Bacon Meal', 12.39, 'qpc', 'a number two with cheese and bacon'],
    ['m2c', 'Quarter Pounder Deluxe Meal', 12.19, 'qpc', 'a number two, the Deluxe'],
    ['m3', 'Double Quarter Pounder with Cheese Meal', 14.39, 'dqpc', 'a number three, Double Quarter Pounder with Cheese'],
    ['m4a', 'McCrispy Meal', 10.89, 'crispy', 'a number four, original McCrispy'],
    ['m4b', 'Spicy McCrispy Meal', 11.09, 'crispy', 'a number four, spicy'],
    ['m4c', 'Deluxe McCrispy Meal', 11.89, 'crispy', 'a number four, deluxe'],
    ['m4d', 'Spicy Deluxe McCrispy Meal', 11.99, 'crispy', 'a number four, spicy deluxe'],
    ['m5a', '4 pc. McCrispy Strips Meal', 13.89, 'strips', 'a number five, four piece strips'],
    ['m5b', '3 pc. McCrispy Strips Meal', 13.09, 'strips', 'a number five, three piece strips'],
    ['m6a', '2 Ranch Snack Wraps Meal', 11.69, 'wrap', 'a number six, ranch snack wraps'],
    ['m6b', '2 Spicy Snack Wraps Meal', 11.69, 'wrap', 'a number six, spicy snack wraps'],
    ['m6c', 'Ranch & Spicy Snack Wraps Meal', 11.69, 'wrap', 'a number six, one ranch one spicy'],
    ['m7', '10 pc. Chicken McNuggets Meal', 11.69, 'nuggets', 'a number seven, ten piece McNuggets meal'],
    ['m8', 'Filet-O-Fish Meal', 11.79, 'fish', 'a number eight, Filet-O-Fish meal'],
    ['m9', '2 Cheeseburgers Meal', 11.79, 'cheeseburger', 'a number nine, two cheeseburgers'],
    ['sprite', 'Sprite Berry Blast', 3.79, 'cup:#2f8fe0', 'a Sprite Berry Blast'],
    ['swr', 'Strawberry Watermelon Refresher', 4.19, 'cup:#e0353d', 'a Strawberry Watermelon Refresher'],
    ['ddp', 'Dirty Dr Pepper', 3.79, 'cup:#4a1418', 'a Dirty Doctor Pepper'],
    ['mpr', 'Mango Pineapple Refresher', 4.19, 'cup:#f39a2a', 'a Mango Pineapple Refresher'],
    ['bpr', 'Blackberry Passion Fruit Refresher', 4.19, 'cup:#5b1e5e', 'a Blackberry Passion Fruit Refresher'],
    ['odream', 'Orange Dream', 3.79, 'cup:#f6a54a', 'an Orange Dream'],
    ['frappe', 'Caramel Frappé', 4.49, 'frappe', 'a caramel frappe'],
    ['icedcoffee', 'Iced Coffee', 3.49, 'cup:#b9875a', 'an iced coffee'],
    ['tea', 'Sweet Tea', 2.29, 'cup:#b5661c', 'a sweet tea'],
    ['smallfries', 'Small Fries', 2.89, 'fries', 'a small fry'],
    ['soda', 'Soft Drink', 2.49, 'cup:#c8102e', 'a medium Coke'],
    ['coffee', 'Premium Roast Coffee', 2.49, 'coffee', 'a coffee'],
    ['mcdmeal', 'McDouble Meal', 7.00, 'double', 'a McDouble meal'],
    ['mcchmeal', 'McChicken Meal', 6.00, 'chicken', 'a McChicken meal'],
    ['hm4', '4 pc. McNuggets Happy Meal', 4.79, 'happy', 'a four piece Happy Meal'],
    ['hm6', '6 pc. McNuggets Happy Meal', 5.59, 'happy', 'a six piece Happy Meal'],
    ['hmham', 'Hamburger Happy Meal', 4.29, 'happy', 'a hamburger Happy Meal'],
    ['shake', 'Chocolate Shake', 4.39, 'shake', 'a chocolate shake'],
    ['mcflurry', 'McFlurry with OREO', 4.99, 'mcflurry', 'an Oreo McFlurry'],
    ['cone', 'Vanilla Cone', 2.99, 'cone', 'a vanilla cone'],
    ['sundae', 'Hot Fudge Sundae', 3.39, 'sundae', 'a hot fudge sundae'],
    ['dblcheese', 'Double Cheeseburger', 3.99, 'double', 'a double cheeseburger'],
    ['nug6', '6 pc. Chicken McNuggets', 4.99, 'nuggets', 'a six piece McNuggets'],
    ['pie', 'Baked Apple Pie', 1.79, 'pie', 'an apple pie']
];
const TB = [
    ['c1', '3 Crunchy Tacos Supreme Combo', 9.79, 'combo:taco', 'a number one'],
    ['c2', '3 Soft Tacos Supreme Combo', 9.79, 'combo:soft', 'a number two'],
    ['c3', 'Burrito Supreme Combo', 9.29, 'combo:burrito', 'a number three'],
    ['c4', 'Crunchwrap Supreme Combo', 9.19, 'combo:crunchwrap', 'a number four'],
    ['c5', 'Nachos BellGrande Combo', 10.19, 'combo:nachos', 'a number five'],
    ['c6', '2 Chicken Chalupas Supreme Combo', 11.49, 'combo:chalupa', 'a number six'],
    ['c7', 'Chicken Quesadilla Combo', 10.29, 'combo:quesadilla', 'a number seven'],
    ['c8', '3 Doritos Locos Tacos Supreme Combo', 10.19, 'combo:dorito', 'a number eight'],
    ['c9', 'Mexican Pizza Combo', 9.99, 'combo:pizza', 'a number nine'],
    ['c10', 'Steak Grilled Cheese Burrito Combo', 10.89, 'combo:burrito', 'a number ten'],
    ['c11', 'Cantina Chicken Crispy Taco Meal', 9.99, 'combo:taco', 'a number eleven'],
    ['c12', 'Cantina Chicken Burrito Meal', 10.49, 'combo:burrito', 'a number twelve'],
    ['c13', 'Cantina Chicken Quesadilla Meal', 10.99, 'combo:quesadilla', 'a number thirteen'],
    ['dlt', 'Doritos Locos Tacos Supreme', 3.39, 'dorito', 'a Doritos Locos Tacos Supreme'],
    ['crunchy', 'Crunchy Taco', 2.19, 'taco', 'a crunchy taco'],
    ['soft', 'Soft Taco', 2.19, 'soft', 'a soft taco'],
    ['chalupa', 'Chalupa Supreme', 5.49, 'chalupa', 'a Chalupa Supreme'],
    ['cgc', 'Cheesy Gordita Crunch', 4.89, 'gordita', 'a Cheesy Gordita Crunch'],
    ['cct', 'Cantina Chicken Crispy Taco', 3.89, 'taco', 'a Cantina Chicken crispy taco'],
    ['ccst', 'Cantina Chicken Soft Taco', 3.29, 'soft', 'a Cantina Chicken soft taco'],
    ['ccb', 'Cantina Chicken Burrito', 5.99, 'burrito', 'a Cantina Chicken burrito'],
    ['ccq', 'Cantina Chicken Quesadilla', 6.49, 'quesadilla', 'a Cantina Chicken quesadilla'],
    ['ccbowl', 'Cantina Chicken Bowl', 7.39, 'bowl', 'a Cantina Chicken bowl'],
    ['bean', 'Bean Burrito', 2.39, 'burrito', 'a bean burrito'],
    ['bsup', 'Burrito Supreme', 5.19, 'burrito', 'a Burrito Supreme'],
    ['b5l', 'Beefy 5-Layer Burrito', 3.89, 'burrito', 'a Beefy Five Layer Burrito'],
    ['gcb', 'Grilled Cheese Burrito', 5.29, 'burrito', 'a Grilled Cheese Burrito'],
    ['cws', 'Crunchwrap Supreme', 5.69, 'crunchwrap', 'a Crunchwrap Supreme'],
    ['quesa', 'Quesadilla', 5.49, 'quesadilla', 'a chicken quesadilla'],
    ['mpizza', 'Mexican Pizza', 5.79, 'pizza', 'a Mexican Pizza'],
    ['chips', 'Chips and Nacho Cheese Sauce', 2.49, 'chips', 'chips and cheese'],
    ['nbg', 'Nachos BellGrande', 6.29, 'nachos', 'a Nachos BellGrande'],
    ['fzsl', 'Strawberry Limonada Freeze', 3.29, 'freeze:#e8344e', 'a strawberry limonada freeze'],
    ['fzl', 'Limonada Freeze', 3.29, 'freeze:#f4e04d', 'a limonada freeze'],
    ['fzws', 'Wild Strawberry Freeze', 3.29, 'freeze:#d81b60', 'a wild strawberry freeze'],
    ['fzbb', 'Baja Blast Freeze', 3.29, 'freeze:#1ec8c8', 'a Baja Blast freeze'],
    ['fountain', 'Large Fountain Drink', 2.29, 'fountain', 'a large Baja Blast'],
    ['twists', 'Cinnamon Twists', 1.29, 'twists', 'cinnamon twists'],
    ['cd2', 'Cinnabon Delights 2 Pack', 2.49, 'cinnabon', 'a two pack of Cinnabon Delights'],
    ['cdcoffee', 'Cinnabon Delights Coffee', 2.29, 'coffee', 'a Cinnabon Delights coffee'],
    ['nfries', 'Nacho Fries', 2.29, 'nachofries', 'nacho fries'],
    ['rollup', 'Cheesy Roll Up', 1.29, 'burrito', 'a cheesy roll up'],
    ['spst', 'Spicy Potato Soft Taco', 1.29, 'soft', 'a spicy potato soft taco'],
    ['cbrb', 'Cheesy Bean and Rice Burrito', 1.29, 'burrito', 'a cheesy bean and rice burrito'],
    ['dst', 'Double Stacked Taco', 1.99, 'taco', 'a double stacked taco'],
    ['flatbread', '3-Cheese Chicken Flatbread Melt', 2.79, 'quesadilla', 'a three cheese chicken flatbread melt'],
    ['ceb', 'Chicken Enchilada Burrito', 2.99, 'burrito', 'a chicken enchilada burrito'],
    ['cdbb', 'Cheesy Double Beef Burrito', 2.99, 'burrito', 'a cheesy double beef burrito'],
    ['lbn', 'Loaded Beef Nachos', 2.79, 'nachos', 'loaded beef nachos'],
    ['luxe', 'Luxe Cravings Box', 7.00, 'box', 'a Luxe Cravings Box'],
    ['street', 'Cheesy Street Chalupas Combo', 9.29, 'combo:chalupa', 'the Cheesy Street Chalupas combo'],
    ['jrnf', 'Jalapeño Ranch Nacho Fries', 4.49, 'nachofries', 'jalapeno ranch nacho fries'],
    ['nfcs', 'Nacho Fries with Nacho Cheese Sauce', 3.19, 'nachofries', 'nacho fries with cheese']
];

// what each picture is as something in your hand (drugs.js 'food' shapes), and its wrapper colour
const SHAPE = {
    nuggets: ['bag', 0xf2a33a], double: ['burger', 0xd9963a], chicken: ['burger', 0xd9963a], crispy: ['burger', 0xd9963a],
    bigmac: ['burger', 0xd9963a], qpc: ['burger', 0xd9963a], dqpc: ['burger', 0xd9963a], fish: ['burger', 0xd9963a],
    cheeseburger: ['burger', 0xd9963a], strips: ['bag', 0xd9963a], wrap: ['burrito', 0xe9e2cf], fries: ['fries', 0xd32f2f],
    frappe: ['drinkcup', 0x8a5a3a], coffee: ['drinkcup', 0x5b3a26], happy: ['bag', 0xda291c], shake: ['drinkcup', 0x6b3b22],
    mcflurry: ['pint', 0xf4f4f4], cone: ['pint', 0xf7f2e6], sundae: ['pint', 0x5b2e16], pie: ['bar', 0xd99a3c],
    taco: ['taco', 0xf2c94c], dorito: ['taco', 0xff7a1a], soft: ['taco', 0xf1dfb4], chalupa: ['taco', 0xd9a441], gordita: ['taco', 0xe7c98e],
    burrito: ['burrito', 0x6d2ee0], crunchwrap: ['burrito', 0xd9a441], quesadilla: ['slice', 0xe9c46a], pizza: ['slice', 0xc0392b],
    chips: ['bag', 0xf2c94c], nachos: ['slice', 0xf2c94c], bowl: ['pint', 0x222222], twists: ['bar', 0xe2b26b], cinnabon: ['bag', 0x6d2ee0],
    nachofries: ['fries', 0x6d2ee0], fountain: ['drinkcup', 0x1ec8c8], box: ['bag', 0x6d2ee0]
};

function mkItems(menu, rows) {
    const out = {};
    for (const [key, name, price, art, say] of rows) {
        const base = art.split(':')[0], arg = art.split(':')[1];
        const [shape, color] = base === 'cup' || base === 'freeze' ? ['drinkcup', parseInt(arg.slice(1), 16)] : base === 'combo' ? SHAPE[arg] : SHAPE[base];
        out[key] = { key, name, price, art, say: say || name, shape, color, meal: /meal|combo/i.test(name), id: `dt_${menu}_${key}` };
    }
    return out;
}

export const DT_MENUS = {
    mcd: { id: 'mcd', name: "McDonald's", W: 1800, H: 1300, items: mkItems('mcd', MCD), accent: '#ffbc0d', ink: '#27251f',
        greet: ["Welcome to McDonald's, what can I get for you today?", "Hi, welcome to McDonald's. Go ahead when you're ready."],
        bye: ['Here you go. Have a great day!', 'Here you are, enjoy your meal!'] },
    tb: { id: 'tb', name: 'Taco Bell', W: 1600, H: 1420, items: mkItems('tb', TB), accent: '#e4007c', ink: '#1d1d1f',
        greet: ["Welcome to Taco Bell, order whenever you're ready.", 'Hi, welcome to Taco Bell. What can I get started for you?'],
        bye: ["Here's your order. Thanks for choosing Taco Bell!", 'Here you go, have a good one!'] }
};

/** Every menu item as a food (drugs.js spreads these into DRUGS). */
export const DT_FOODS = Object.fromEntries(Object.values(DT_MENUS).flatMap((m) => Object.values(m.items).map((it) => [it.id, {
    name: `${it.name} (${m.name})`, method: 'food', shape: it.shape, color: it.color, food: true,
    doses: it.meal ? 5 : it.price > 4 ? 3 : 2, heal: Math.round(Math.min(45, 6 + it.price * 3)),
    desc: `From the ${m.name} drive-thru. $${it.price.toFixed(2)}.`
}])));

export function orderTotals(id, order) {
    const items = DT_MENUS[id].items;
    let sub = 0;
    for (const k of order) sub += items[k] ? items[k].price : 0;
    sub = Math.round(sub * 100) / 100;
    const tax = Math.round(sub * TAX * 100) / 100;
    return { sub, tax, total: Math.round((sub + tax) * 100) / 100 };
}

/** The order as lines: [[name, count, line price]] in the order first asked for. */
export function orderLines(id, order) {
    const items = DT_MENUS[id].items, m = new Map();
    for (const k of order) m.set(k, (m.get(k) || 0) + 1);
    return [...m].map(([k, n]) => [items[k].name, n, items[k].price * n]);
}

// ---------------------------------------------------------------- painting helpers
const TAU = Math.PI * 2;
function rr(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
    g.closePath();
}
function lin(g, x0, y0, x1, y1, stops) { const k = g.createLinearGradient(x0, y0, x1, y1); for (const [o, c] of stops) k.addColorStop(o, c); return k; }
function rad(g, x, y, r, stops) { const k = g.createRadialGradient(x, y, 0, x, y, r); for (const [o, c] of stops) k.addColorStop(o, c); return k; }
function ell(g, x, y, rx, ry, fill, rot = 0) { g.beginPath(); g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, TAU); g.fillStyle = fill; g.fill(); }
function text(g, s, x, y, font, color, align = 'left', maxW) {
    g.font = font; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic';
    if (maxW) g.fillText(s, x, y, maxW); else g.fillText(s, x, y);
}
// a fixed pseudo-random sequence, so the pictures come out the same every time
function seq(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 10000) / 10000; }; }

// ---------------------------------------------------------------- food pictures (x, y: centre; s: about the width)
function bunTop(g, x, y, w, h, seeds = true) {
    g.beginPath(); g.ellipse(x, y, w / 2, h, 0, Math.PI, 0); g.closePath();
    g.fillStyle = rad(g, x - w * 0.15, y - h * 0.7, w * 0.7, [[0, '#f0b45e'], [0.6, '#d48a36'], [1, '#a9601f']]); g.fill();
    if (seeds) { const r = seq(7); for (let i = 0; i < 16; i++) { const a = Math.PI + r() * Math.PI, d = 0.25 + r() * 0.6; ell(g, x + Math.cos(a) * w / 2 * d, y + Math.sin(a) * h * d * 0.9, w * 0.018, w * 0.009, '#f6e7c3', r()); } }
}
function bunBase(g, x, y, w, h) { rr(g, x - w / 2, y, w, h, h * 0.45); g.fillStyle = lin(g, 0, y, 0, y + h, [[0, '#e3a24f'], [1, '#a9601f']]); g.fill(); }
function patty(g, x, y, w, h) {
    rr(g, x - w / 2, y, w, h, h * 0.45); g.fillStyle = lin(g, 0, y, 0, y + h, [[0, '#6b3a1c'], [1, '#3a1c0c']]); g.fill();
    const r = seq(11); for (let i = 0; i < 10; i++) ell(g, x - w / 2 + r() * w, y + r() * h, w * 0.03, h * 0.12, 'rgba(30,12,4,0.5)');
}
function cheese(g, x, y, w) {
    g.beginPath(); g.moveTo(x - w / 2, y); g.lineTo(x + w / 2, y); g.lineTo(x + w / 2 - w * 0.05, y + w * 0.05);
    g.lineTo(x + w * 0.15, y + w * 0.04); g.lineTo(x + w * 0.1, y + w * 0.11); g.lineTo(x + w * 0.04, y + w * 0.04);
    g.lineTo(x - w * 0.3, y + w * 0.05); g.lineTo(x - w * 0.36, y + w * 0.1); g.lineTo(x - w * 0.42, y + w * 0.04); g.closePath();
    g.fillStyle = '#f7b82a'; g.fill();
}
function lettuce(g, x, y, w) {
    g.beginPath(); g.moveTo(x - w / 2 - w * 0.03, y + w * 0.03);
    for (let i = 0; i <= 12; i++) g.lineTo(x - w / 2 + (i / 12) * w * 1.04, y + (i % 2 ? -w * 0.025 : w * 0.035));
    g.lineTo(x + w / 2, y + w * 0.06); g.lineTo(x - w / 2, y + w * 0.06); g.closePath();
    g.fillStyle = '#5cb83a'; g.fill();
}
function burger(g, x, y, s, o = {}) {
    const w = s * 0.9;
    let yy = y + s * 0.3;
    const put = (h, fn) => { yy -= h; fn(yy, h); };
    put(s * 0.1, (y0, h) => bunBase(g, x, y0, w, h));
    const meat = (k = 1) => put(s * 0.1 * k, (y0, h) => patty(g, x, y0, w * 1.02, h));
    const chick = () => put(s * 0.16, (y0, h) => { ell(g, x, y0 + h / 2, w * 0.56, h * 0.62, lin(g, 0, y0, 0, y0 + h, [[0, '#e8a94a'], [1, '#a8641f']])); const r = seq(5); for (let i = 0; i < 14; i++) ell(g, x - w / 2 + r() * w, y0 + r() * h, w * 0.04, h * 0.12, 'rgba(120,60,10,0.35)'); });
    const ch = () => put(s * 0.02, (y0) => cheese(g, x, y0, w * 1.02));
    const let_ = () => put(s * 0.045, (y0) => lettuce(g, x, y0, w));
    if (o.kind === 'bigmac') { meat(); ch(); let_(); put(s * 0.07, (y0, h) => bunBase(g, x, y0, w * 0.98, h)); meat(); let_(); }
    else if (o.kind === 'double' || o.kind === 'dqpc') { meat(o.kind === 'dqpc' ? 1.3 : 1); ch(); meat(o.kind === 'dqpc' ? 1.3 : 1); ch(); }
    else if (o.kind === 'qpc') { meat(1.4); ch(); put(s * 0.02, (y0) => { for (let i = 0; i < 5; i++) ell(g, x - w * 0.3 + i * w * 0.15, y0 + 2, w * 0.05, s * 0.012, '#7fae3f'); }); }
    else if (o.kind === 'chicken' || o.kind === 'crispy') { chick(); let_(); if (o.kind === 'crispy') put(s * 0.02, (y0) => { for (let i = 0; i < 4; i++) ell(g, x - w * 0.3 + i * w * 0.2, y0 + 2, w * 0.06, s * 0.012, '#6aa83a'); }); }
    else if (o.kind === 'fish') { put(s * 0.13, (y0, h) => { rr(g, x - w * 0.42, y0, w * 0.84, h, 4); g.fillStyle = lin(g, 0, y0, 0, y0 + h, [[0, '#f0c76a'], [1, '#b8822e']]); g.fill(); }); ch(); }
    else { meat(); ch(); }
    bunTop(g, x, yy + 1, w * 1.02, s * 0.26, o.kind !== 'fish');
}
function fries(g, x, y, s, box = '#da291c', logo = '#ffbc0d') {
    const r = seq(3);
    for (let i = 0; i < 13; i++) {
        const fx = x - s * 0.28 + (i / 12) * s * 0.56, top = y - s * 0.3 - r() * s * 0.18;
        g.save(); g.translate(fx, top); g.rotate((r() - 0.5) * 0.35);
        g.fillStyle = lin(g, -4, 0, 4, 0, [[0, '#f9d65c'], [1, '#e2a92c']]); g.fillRect(-s * 0.03, 0, s * 0.06, s * 0.45); g.restore();
    }
    g.beginPath(); g.moveTo(x - s * 0.36, y - s * 0.12); g.quadraticCurveTo(x, y - s * 0.02, x + s * 0.36, y - s * 0.12);
    g.lineTo(x + s * 0.28, y + s * 0.38); g.lineTo(x - s * 0.28, y + s * 0.38); g.closePath();
    g.fillStyle = lin(g, x - s * 0.3, 0, x + s * 0.3, 0, [[0, box], [0.5, shade(box, 1.15)], [1, shade(box, 0.8)]]); g.fill();
    if (logo) arches(g, x, y + s * 0.17, s * 0.28, logo);
}
function arches(g, x, y, w, color) {
    g.strokeStyle = color; g.lineWidth = w * 0.16; g.lineCap = 'butt';
    g.beginPath(); g.moveTo(x - w / 2, y + w * 0.35); g.quadraticCurveTo(x - w / 4, y - w * 0.75, x, y + w * 0.1);
    g.quadraticCurveTo(x + w / 4, y - w * 0.75, x + w / 2, y + w * 0.35); g.stroke();
}
function shade(hex, k) {
    const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * k))));
    return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}
function nuggets(g, x, y, s, n = 5, long = false) {
    const r = seq(n * 13 + (long ? 3 : 0));
    for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + r(), d = i ? s * 0.18 : 0, nx = x + Math.cos(a) * d, ny = y + Math.sin(a) * d * 0.6;
        const rx = s * (long ? 0.24 : 0.15) * (0.85 + r() * 0.3), ry = s * 0.1 * (0.85 + r() * 0.3);
        ell(g, nx, ny, rx, ry, rad(g, nx - rx * 0.3, ny - ry * 0.4, rx * 1.3, [[0, '#f2c069'], [0.7, '#cf8a32'], [1, '#9e5b18']]), r() - 0.5);
        for (let k = 0; k < 5; k++) ell(g, nx + (r() - 0.5) * rx * 1.4, ny + (r() - 0.5) * ry, rx * 0.12, ry * 0.15, 'rgba(110,55,10,0.35)');
    }
}
function wrap(g, x, y, s) {
    g.save(); g.translate(x, y); g.rotate(-0.4);
    rr(g, -s * 0.42, -s * 0.13, s * 0.84, s * 0.26, s * 0.12); g.fillStyle = lin(g, 0, -s * 0.13, 0, s * 0.13, [[0, '#f6ead0'], [0.5, '#e8d6ad'], [1, '#c9b07c']]); g.fill();
    ell(g, s * 0.4, 0, s * 0.07, s * 0.13, '#e9c06a');
    ell(g, s * 0.42, -s * 0.04, s * 0.05, s * 0.05, '#5cb83a'); ell(g, s * 0.43, s * 0.05, s * 0.05, s * 0.04, '#f7b82a');
    g.restore();
}
function cup(g, x, y, s, liquid, o = {}) {
    const w = s * 0.5, h = s * 0.85, top = y - h / 2;
    g.beginPath(); g.moveTo(x - w / 2, top); g.lineTo(x + w / 2, top); g.lineTo(x + w * 0.38, top + h); g.lineTo(x - w * 0.38, top + h); g.closePath();
    if (o.paper) { g.fillStyle = lin(g, x - w / 2, 0, x + w / 2, 0, [[0, '#d9d9d9'], [0.4, '#ffffff'], [1, '#c4c4c4']]); g.fill(); g.fillStyle = o.band || '#c8102e'; g.fillRect(x - w * 0.43, top + h * 0.3, w * 0.86, h * 0.32); if (o.label) text(g, o.label, x, top + h * 0.52, `bold ${Math.round(s * 0.09)}px Arial`, '#fff', 'center'); }
    else {
        g.fillStyle = lin(g, 0, top, 0, top + h, [[0, shade(liquid, 1.25)], [1, shade(liquid, 0.75)]]); g.fill();
        const r = seq(9); for (let i = 0; i < 5; i++) { rr(g, x - w * 0.3 + r() * w * 0.45, top + h * 0.08 + r() * h * 0.45, w * 0.17, w * 0.15, w * 0.05); g.fillStyle = 'rgba(255,255,255,0.16)'; g.fill(); }
        g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(x - w * 0.36, top + h * 0.05, w * 0.08, h * 0.85);
        if (o.label) text(g, o.label, x, top + h * 0.55, `italic bold ${Math.round(s * 0.11)}px Georgia`, 'rgba(255,255,255,0.85)', 'center');
    }
    if (o.dome) { g.beginPath(); g.ellipse(x, top, w * 0.52, h * 0.22, 0, Math.PI, 0); g.closePath(); g.fillStyle = o.whip ? '#fbf6ec' : 'rgba(235,245,255,0.6)'; g.fill(); if (o.whip) { g.strokeStyle = '#b06a2a'; g.lineWidth = 2; g.beginPath(); for (let i = 0; i < 4; i++) g.arc(x - w * 0.3 + i * w * 0.2, top - h * 0.08, w * 0.08, Math.PI, 0); g.stroke(); } }
    else { g.fillStyle = '#e8e8e8'; g.fillRect(x - w * 0.54, top - h * 0.04, w * 1.08, h * 0.05); }
    g.fillStyle = o.straw || '#e23b3b'; g.fillRect(x + w * 0.05, top - h * 0.38, w * 0.07, h * 0.4);
}
function cone(g, x, y, s) {
    g.beginPath(); g.moveTo(x - s * 0.17, y); g.lineTo(x + s * 0.17, y); g.lineTo(x, y + s * 0.45); g.closePath(); g.fillStyle = '#d99a4a'; g.fill();
    g.strokeStyle = '#b5762e'; g.lineWidth = 1.5; for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(x + i * s * 0.07, y); g.lineTo(x + i * s * 0.02, y + s * 0.3); g.stroke(); }
    for (let i = 0; i < 4; i++) ell(g, x, y - s * 0.05 - i * s * 0.08, s * (0.2 - i * 0.04), s * 0.06, i % 2 ? '#fffdf5' : '#f3eee0');
}
function sundae(g, x, y, s, fudge = '#4a1f0c') {
    cup(g, x, y + s * 0.1, s * 0.7, '#f8f5ec', { dome: false });
    ell(g, x, y - s * 0.18, s * 0.2, s * 0.08, '#fffdf5'); ell(g, x, y - s * 0.22, s * 0.14, s * 0.06, fudge);
}
function pie(g, x, y, s) {
    rr(g, x - s * 0.4, y - s * 0.14, s * 0.8, s * 0.28, s * 0.06); g.fillStyle = lin(g, 0, y - s * 0.14, 0, y + s * 0.14, [[0, '#f0b45e'], [1, '#b8702a']]); g.fill();
    g.strokeStyle = '#8d4f18'; g.lineWidth = 2; for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(x + i * s * 0.13 - s * 0.03, y - s * 0.06); g.lineTo(x + i * s * 0.13 + s * 0.03, y + s * 0.06); g.stroke(); }
}
function happy(g, x, y, s) {
    g.beginPath(); g.moveTo(x - s * 0.32, y - s * 0.12); g.lineTo(x + s * 0.32, y - s * 0.12); g.lineTo(x + s * 0.28, y + s * 0.3); g.lineTo(x - s * 0.28, y + s * 0.3); g.closePath();
    g.fillStyle = '#da291c'; g.fill();
    g.strokeStyle = '#ffbc0d'; g.lineWidth = s * 0.05; g.beginPath(); g.arc(x - s * 0.12, y - s * 0.12, s * 0.12, Math.PI, 0); g.arc(x + s * 0.12, y - s * 0.12, s * 0.12, Math.PI, 0); g.stroke();
    g.beginPath(); g.arc(x, y + s * 0.05, s * 0.12, 0.2, Math.PI - 0.2); g.stroke();
    ell(g, x - s * 0.08, y - s * 0.02, s * 0.025, s * 0.035, '#ffbc0d'); ell(g, x + s * 0.08, y - s * 0.02, s * 0.025, s * 0.035, '#ffbc0d');
}
function mcflurry(g, x, y, s) {
    cup(g, x, y + s * 0.05, s * 0.7, '#f4f2ee', { dome: false, paper: true, band: '#2a5db0', label: 'McFlurry' });
    ell(g, x, y - s * 0.24, s * 0.18, s * 0.07, '#fbfaf6'); const r = seq(4); for (let i = 0; i < 9; i++) ell(g, x + (r() - 0.5) * s * 0.3, y - s * 0.26 + (r() - 0.5) * s * 0.08, s * 0.02, s * 0.015, '#2a1d17');
    g.fillStyle = '#c8c8c8'; g.fillRect(x + s * 0.02, y - s * 0.5, s * 0.03, s * 0.28);
}
// --- Taco Bell
function shell(g, x, y, s, color, dust) {
    g.beginPath(); g.ellipse(x, y, s * 0.45, s * 0.34, 0, Math.PI, 0); g.closePath();
    g.fillStyle = lin(g, 0, y - s * 0.34, 0, y, [[0, shade(color, 1.1)], [1, shade(color, 0.8)]]); g.fill();
    if (dust) { const r = seq(2); for (let i = 0; i < 30; i++) { const a = Math.PI + r() * Math.PI, d = r(); ell(g, x + Math.cos(a) * s * 0.42 * d, y + Math.sin(a) * s * 0.3 * d, 1.6, 1.6, '#e0430e'); } }
}
function filling(g, x, y, s) {
    const r = seq(8);
    for (let i = 0; i < 9; i++) ell(g, x - s * 0.36 + i * s * 0.09, y - s * 0.02, s * 0.06, s * 0.035, '#5a3218');
    for (let i = 0; i < 12; i++) ell(g, x - s * 0.38 + r() * s * 0.76, y - s * 0.05 - r() * s * 0.04, s * 0.05, s * 0.02, '#6cc04a', r());
    for (let i = 0; i < 9; i++) ell(g, x - s * 0.34 + r() * s * 0.68, y - s * 0.06 - r() * s * 0.03, s * 0.02, s * 0.01, '#f7a823', r());
    for (let i = 0; i < 4; i++) ell(g, x - s * 0.3 + r() * s * 0.6, y - s * 0.08, s * 0.025, s * 0.02, '#e5322d');
}
function taco(g, x, y, s, kind) {
    if (kind === 'soft' || kind === 'gordita' || kind === 'chalupa') {
        const col = kind === 'chalupa' ? '#d9a441' : kind === 'gordita' ? '#ecd3a0' : '#f1dfb4';
        g.beginPath(); g.ellipse(x, y + s * 0.02, s * 0.46, s * 0.3, 0, Math.PI * 0.95, Math.PI * 2.05); g.closePath(); g.fillStyle = col; g.fill();
        filling(g, x, y - s * 0.08, s);
        if (kind === 'chalupa') { const r = seq(6); for (let i = 0; i < 12; i++) ell(g, x - s * 0.35 + r() * s * 0.7, y - s * 0.02 + r() * s * 0.2, s * 0.025, s * 0.012, 'rgba(150,90,20,0.5)'); }
        if (kind !== 'soft') ell(g, x, y + s * 0.1, s * 0.38, s * 0.05, 'rgba(255,255,255,0.0)');
        return;
    }
    filling(g, x, y - s * 0.31, s * 0.9);
    shell(g, x, y + s * 0.02, s, kind === 'dorito' ? '#ff7a1a' : '#f2c94c', kind === 'dorito');
}
function burrito(g, x, y, s) {
    g.save(); g.translate(x, y); g.rotate(-0.25);
    rr(g, -s * 0.44, -s * 0.16, s * 0.88, s * 0.32, s * 0.15); g.fillStyle = lin(g, 0, -s * 0.16, 0, s * 0.16, [[0, '#f5e7c6'], [0.6, '#e5cf9c'], [1, '#b99659']]); g.fill();
    g.strokeStyle = 'rgba(120,80,30,0.45)'; g.lineWidth = 2; for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(i * s * 0.14 - s * 0.05, -s * 0.15); g.lineTo(i * s * 0.14 + s * 0.05, s * 0.15); g.stroke(); }
    ell(g, s * 0.42, 0, s * 0.09, s * 0.16, '#e7d2a2'); ell(g, s * 0.43, 0, s * 0.065, s * 0.12, '#7a4a22');
    ell(g, s * 0.44, -s * 0.04, s * 0.03, s * 0.03, '#f4f0e0'); ell(g, s * 0.44, s * 0.05, s * 0.03, s * 0.03, '#f7a823');
    g.restore();
}
function crunchwrap(g, x, y, s) {
    g.beginPath(); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + Math.PI / 6; g.lineTo(x + Math.cos(a) * s * 0.42, y + Math.sin(a) * s * 0.3); } g.closePath();
    g.fillStyle = lin(g, 0, y - s * 0.3, 0, y + s * 0.3, [[0, '#f0d29a'], [1, '#c99a52']]); g.fill();
    g.strokeStyle = 'rgba(110,60,20,0.55)'; g.lineWidth = 3; for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(x + i * s * 0.12 - s * 0.08, y - s * 0.2); g.lineTo(x + i * s * 0.12 + s * 0.08, y + s * 0.2); g.stroke(); }
}
function quesadilla(g, x, y, s) {
    // wedges, cut ends towards you, the cheese oozing out of them
    for (const [dx, dy] of [[-s * 0.1, -s * 0.08], [s * 0.06, s * 0.06]]) {
        g.save(); g.translate(x + dx, y + dy);
        g.beginPath(); g.moveTo(-s * 0.32, -s * 0.15); g.lineTo(s * 0.3, -s * 0.02); g.lineTo(-s * 0.32, s * 0.12); g.closePath();
        g.fillStyle = lin(g, 0, -s * 0.15, 0, s * 0.12, [[0, '#f2d79e'], [1, '#c99a52']]); g.fill();
        g.strokeStyle = 'rgba(120,70,20,0.5)'; g.lineWidth = 2; for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(-s * 0.2 + i * s * 0.14, -s * 0.11); g.lineTo(-s * 0.16 + i * s * 0.14, s * 0.07); g.stroke(); }
        g.fillStyle = '#f7c531'; g.fillRect(-s * 0.33, -s * 0.14, s * 0.04, s * 0.25);
        g.restore();
    }
}
function pizza(g, x, y, s) {
    ell(g, x, y, s * 0.44, s * 0.3, '#d6a861'); ell(g, x, y - s * 0.02, s * 0.4, s * 0.26, '#c2381f'); ell(g, x, y - s * 0.03, s * 0.36, s * 0.23, '#f2b632');
    const r = seq(12); for (let i = 0; i < 10; i++) ell(g, x + (r() - 0.5) * s * 0.6, y + (r() - 0.5) * s * 0.36, s * 0.035, s * 0.025, '#e5322d');
}
function nachos(g, x, y, s) {
    const r = seq(14);
    for (let i = 0; i < 14; i++) {
        const cx = x + (r() - 0.5) * s * 0.7, cy = y + (r() - 0.3) * s * 0.36, a = r() * TAU, k = s * 0.14;
        g.beginPath(); for (let j = 0; j < 3; j++) g.lineTo(cx + Math.cos(a + j * 2.1) * k, cy + Math.sin(a + j * 2.1) * k * 0.7); g.closePath();
        g.fillStyle = r() < 0.5 ? '#f6c34b' : '#eab53d'; g.fill();
    }
    ell(g, x, y - s * 0.05, s * 0.26, s * 0.08, 'rgba(247,168,35,0.9)'); ell(g, x + s * 0.05, y - s * 0.1, s * 0.09, s * 0.05, '#fbf7ee');
    for (let i = 0; i < 6; i++) ell(g, x + (r() - 0.5) * s * 0.4, y - s * 0.06 + (r() - 0.5) * s * 0.1, s * 0.02, s * 0.015, '#e5322d');
}
function cheeseCup(g, x, y, s) { ell(g, x, y, s * 0.13, s * 0.06, '#f7a823'); rr(g, x - s * 0.13, y, s * 0.26, s * 0.14, 3); g.fillStyle = '#efefef'; g.fill(); }
function bowl(g, x, y, s) {
    g.beginPath(); g.ellipse(x, y, s * 0.42, s * 0.24, 0, 0, Math.PI); g.closePath(); g.fillStyle = '#1d1d1f'; g.fill();
    ell(g, x, y, s * 0.42, s * 0.11, '#f3efe4');
    const cols = ['#c98a3e', '#6cc04a', '#e5322d', '#f7a823', '#3d2b1f'];
    for (let i = 0; i < 5; i++) ell(g, x - s * 0.28 + i * s * 0.14, y - s * 0.02, s * 0.08, s * 0.05, cols[i]);
}
function twists(g, x, y, s) {
    for (let i = 0; i < 4; i++) {
        g.save(); g.translate(x - s * 0.18 + i * s * 0.12, y); g.rotate(-0.5 + i * 0.12);
        for (let k = 0; k < 6; k++) ell(g, 0, -s * 0.2 + k * s * 0.08, s * 0.05, s * 0.035, k % 2 ? '#f0d29a' : '#e2b26b', 0.6);
        g.restore();
    }
}
function cinnabon(g, x, y, s) {
    for (const [dx, dy] of [[-0.14, 0.04], [0.14, 0.04], [0, -0.1]]) {
        const cx = x + dx * s, cy = y + dy * s;
        ell(g, cx, cy, s * 0.15, s * 0.13, rad(g, cx - 4, cy - 4, s * 0.16, [[0, '#d8954a'], [1, '#8a4a18']]));
        ell(g, cx, cy - s * 0.05, s * 0.09, s * 0.04, '#fdf8ef');
    }
}
function luxeBox(g, x, y, s) {
    g.beginPath(); g.moveTo(x - s * 0.4, y - s * 0.05); g.lineTo(x + s * 0.4, y - s * 0.05); g.lineTo(x + s * 0.35, y + s * 0.28); g.lineTo(x - s * 0.35, y + s * 0.28); g.closePath();
    g.fillStyle = '#6d2ee0'; g.fill();
    burrito(g, x - s * 0.12, y - s * 0.12, s * 0.45); taco(g, x + s * 0.18, y - s * 0.06, s * 0.36, 'taco'); cheeseCup(g, x + s * 0.02, y - s * 0.02, s * 0.6);
}

/** Draws an item's picture. */
function art(g, kind, x, y, s) {
    const [k, arg] = kind.split(':');
    switch (k) {
        case 'nuggets': return nuggets(g, x, y, s, 5);
        case 'strips': return nuggets(g, x, y, s, 4, true);
        case 'double': case 'chicken': case 'crispy': case 'bigmac': case 'qpc': case 'dqpc': case 'fish': return burger(g, x, y, s, { kind: k });
        case 'cheeseburger': burger(g, x - s * 0.2, y + s * 0.05, s * 0.7, {}); return burger(g, x + s * 0.2, y - s * 0.02, s * 0.7, {});
        case 'wrap': wrap(g, x, y - s * 0.08, s * 0.8); return wrap(g, x + s * 0.05, y + s * 0.12, s * 0.8);
        case 'fries': return fries(g, x, y, s);
        case 'cup': return cup(g, x, y, s, arg, { dome: false });
        case 'frappe': return cup(g, x, y, s, '#c49464', { dome: true, whip: true });
        case 'coffee': return cup(g, x, y, s, '#ffffff', { paper: true, band: '#6b3a1c', label: 'COFFEE' });
        case 'happy': return happy(g, x, y, s);
        case 'shake': return cup(g, x, y, s, '#7a4428', { dome: true, whip: true, straw: '#ffbc0d' });
        case 'mcflurry': return mcflurry(g, x, y, s);
        case 'cone': return cone(g, x, y, s);
        case 'sundae': return sundae(g, x, y, s);
        case 'pie': return pie(g, x, y, s);
        case 'taco': case 'dorito': case 'soft': case 'chalupa': case 'gordita': return taco(g, x, y, s, k);
        case 'burrito': return burrito(g, x, y, s);
        case 'crunchwrap': return crunchwrap(g, x, y, s);
        case 'quesadilla': return quesadilla(g, x, y, s);
        case 'pizza': return pizza(g, x, y, s);
        case 'nachos': return nachos(g, x, y, s);
        case 'chips': nachos(g, x - s * 0.1, y, s * 0.8); return cheeseCup(g, x + s * 0.28, y + s * 0.02, s * 0.8);
        case 'nachofries': fries(g, x - s * 0.08, y, s * 0.9, '#6d2ee0', null); return cheeseCup(g, x + s * 0.32, y + s * 0.15, s * 0.8);
        case 'bowl': return bowl(g, x, y, s);
        case 'freeze': return cup(g, x, y, s, arg, { dome: true });
        case 'fountain': return cup(g, x, y, s, '#ffffff', { paper: true, band: '#1b4fb0', label: 'PEPSI' });
        case 'twists': return twists(g, x, y, s);
        case 'cinnabon': return cinnabon(g, x, y, s);
        case 'box': return luxeBox(g, x, y, s);
        case 'combo': art(g, arg, x - s * 0.12, y + s * 0.05, s * 0.75); return cup(g, x + s * 0.3, y - s * 0.05, s * 0.55, '#ffffff', { paper: true, band: '#c8102e' });
    }
}

// ---------------------------------------------------------------- McDonald's (1800 x 1300: two panels and the gap)
function drawMcd(g, hot) {
    const M = DT_MENUS.mcd, I = M.items, ink = M.ink, red = '#da291c', yel = '#ffbc0d';
    const price = (k) => I[k].price.toFixed(2);
    g.fillStyle = '#0d0d0f'; g.fillRect(0, 0, M.W, M.H);
    for (const x0 of [0, 910]) { g.fillStyle = lin(g, x0, 0, x0 + 890, 1300, [[0, '#f7f5fa'], [1, '#ece8f2']]); g.fillRect(x0, 0, 890, 1300); }
    // -- left panel: Under $3 tiles
    text(g, 'Under', 18, 80, 'italic 900 40px "Arial Black", Arial', ink);
    ell(g, 214, 62, 38, 38, red); text(g, '$3', 214, 78, '900 40px "Arial Black", Arial', '#fff', 'center'); text(g, 'ea.', 244, 104, 'bold 18px Arial', ink);
    [['nug4', '4pc.', 'Chicken', 'McNuggets®'], ['mcdouble', 'McDouble®'], ['mcchicken', 'McChicken®']].forEach(([k, ...lines], i) => {
        const y0 = 122 + i * 212;
        rr(g, 14, y0, 242, 202, 10); g.fillStyle = lin(g, 0, y0, 0, y0 + 202, [[0, '#e3342a'], [1, '#c41f16']]); g.fill();
        art(g, I[k].art, i === 0 ? 90 : 140, y0 + (i === 0 ? 150 : 120), i === 0 ? 130 : 150);
        lines.forEach((l, j) => text(g, l, i === 0 ? 248 : 26, y0 + 32 + j * 24, 'bold 22px Arial', '#fff', i === 0 ? 'right' : 'left'));
        text(g, `${price(k)}  ${['170', '390', '390'][i]} Cal.`, i === 0 ? 248 : 26, y0 + 32 + lines.length * 24, '18px Arial', '#fff', i === 0 ? 'right' : 'left');
        hot(k, 14, y0, 242, 202);
    });
    rr(g, 120, 762, 132, 34, 6); g.fillStyle = yel; g.fill(); text(g, 'McValue', 186, 788, 'italic 900 22px Arial', red, 'center');
    // the promo
    g.fillStyle = '#ffffff'; g.fillRect(14, 812, 242, 360);
    text(g, 'dressed in', 135, 850, 'bold 24px Arial', ink, 'center');
    text(g, 'Caesar', 135, 905, '900 56px "Arial Black", Arial', ink, 'center'); text(g, 'sauce', 135, 955, '900 56px "Arial Black", Arial', ink, 'center');
    cup(g, 70, 1060, 120, '#2a1410', { label: 'Coke' }); burger(g, 170, 1080, 150, { kind: 'crispy' });
    text(g, 'Bacon Caesar McCrispy', 24, 1150, 'bold 15px Arial', ink); text(g, `meal ${price('caesar')}  1070 - 1370 Cal.`, 24, 1166, '13px Arial', ink);
    hot('caesar', 14, 812, 242, 360);
    // Extra Value Meals
    text(g, 'Extra Value Meals', 280, 72, '900 48px "Arial Black", Arial', ink);
    text(g, 'Meals include medium fries and medium soft drink. Pick a different drink for an additional charge.', 282, 96, '15px Arial', ink, 'left', 590);
    const rows = [
        [1, null, [['m1', 'Big Mac®', '910 - 1150 Cal.']]],
        [2, 'Quarter Pounder®††', [['m2a', 'Cheese', '840 - 1080 Cal.'], ['m2b', 'Cheese & Bacon', '950 - 1190 Cal.'], ['m2c', 'Deluxe', '950 - 1190 Cal.']]],
        [3, null, [['m3', 'Double Quarter Pounder®†† with Cheese', '1060 - 1300 Cal.']]],
        [4, 'McCrispy®', [['m4a', 'Original', '790 - 1030 Cal.'], ['m4b', 'Spicy', '850 - 1090 Cal.'], ['m4c', 'Deluxe', '850 - 1090 Cal.'], ['m4d', 'Spicy Deluxe', '860 - 1100 Cal.']]],
        [5, 'McCrispy® Strips', [['m5a', '4 pc.†', '780 - 1080 Cal.'], ['m5b', '3 pc.†', '670 - 970 Cal.']]],
        [6, '2 Snack Wrap®', [['m6a', 'Ranch', '1100 - 1400 Cal.'], ['m6b', 'Spicy', '1080 - 1380 Cal.'], ['m6c', 'Ranch & Spicy', '1090 - 1390 Cal.']]],
        [7, null, [['m7', '10 pc. Chicken McNuggets®†', '740 - 980 Cal.']]],
        [8, null, [['m8', 'Filet-O-Fish®', '700 - 940 Cal.']]],
        [9, null, [['m9', '2 Cheeseburgers', '920 - 1160 Cal.']]]
    ];
    rows.forEach(([n, title, opts], i) => {
        const y0 = 112 + i * 118;
        text(g, String(n), 300, y0 + 78, '900 62px "Arial Black", Arial', ink, 'center');
        art(g, I[opts[0][0]].art, 780, y0 + 62, 150);
        if (!title) {
            const [k, name, cal] = opts[0];
            text(g, name, 340, y0 + 50, 'bold 24px Arial', ink, 'left', 330); text(g, `${price(k)}  ${cal}`, 340, y0 + 76, '19px Arial', ink);
            hot(k, 270, y0 + 6, 610, 112);
            return;
        }
        text(g, title, 340, y0 + 22, 'bold 17px Arial', '#555');
        const lh = (112 - 28) / opts.length;
        opts.forEach(([k, name, cal], j) => {
            const ly = y0 + 28 + j * lh;
            const my = ly + lh / 2;
            ell(g, 352, my, 10, 10, yel); text(g, 'abcd'[j], 352, my + 5, 'bold 14px Arial', ink, 'center');
            text(g, name, 370, my + 6, 'bold 18px Arial', ink, 'left', 150); text(g, `${price(k)}  ${cal}`, 526, my + 6, '15px Arial', ink, 'left', 150);
            hot(k, 335, ly, 340, lh);
        });
        hot(opts[0][0], 690, y0 + 6, 190, 112);
    });
    rr(g, 272, 1180, 606, 56, 8); g.fillStyle = yel; g.fill();
    ell(g, 300, 1208, 18, 18, '#fff'); text(g, '+', 300, 1217, 'bold 26px Arial', ink, 'center');
    text(g, 'Get an EXTRA VALUE MEAL and SAVE', 330, 1218, '900 26px Arial', ink);
    g.fillStyle = '#2c2a30'; g.fillRect(0, 1244, 890, 56);
    for (let l = 0; l < 3; l++) text(g, '2,000 calories a day is used for general nutrition advice, but calorie needs vary. Additional nutrition information available upon request.', 10, 1262 + l * 14, '11px Arial', '#c9c6cf', 'left', 870);
    // -- right panel: Drinks
    const X = 910;
    text(g, 'Drinks', X + 20, 58, '900 40px "Arial Black", Arial', ink);
    g.fillStyle = '#f2a33a'; g.fillRect(X + 170, 44, 270, 3);
    const drinks = [['sprite', 'Sprite® Berry Blast'], ['swr', 'Strawberry Watermelon Refresher'], ['ddp', 'Dirty Dr Pepper®'], ['mpr', 'Mango Pineapple Refresher'], ['bpr', 'Blackberry Passion Fruit Refresher'], ['odream', 'Orange Dream'], ['frappe', 'Frappé'], ['icedcoffee', 'Iced Coffee'], ['tea', 'Sweet Tea']];
    const cals = ['320', '210', '330', '250', '230', '340', '490', '200', '130'];
    drinks.forEach(([k, name], i) => {
        const cx = X + 90 + (i % 3) * 145, y0 = 80 + Math.floor(i / 3) * 245;
        art(g, I[k].art, cx, y0 + 95, 130);
        const words = name.split(' '), l1 = words.slice(0, Math.ceil(words.length / 2)).join(' '), l2 = words.slice(Math.ceil(words.length / 2)).join(' ');
        text(g, l1, cx, y0 + 186, 'bold 16px Arial', ink, 'center', 140); if (l2) text(g, l2, cx, y0 + 204, 'bold 16px Arial', ink, 'center', 140);
        text(g, `${price(k)}  ${cals[i]} Cal.`, cx, y0 + (l2 ? 222 : 204), '14px Arial', ink, 'center');
        hot(k, cx - 70, y0, 140, 235);
    });
    // McValue
    text(g, 'McValue', X + 870, 62, 'italic 900 40px Arial', ink, 'right');
    rr(g, X + 470, 82, 108, 26, 6); g.fillStyle = red; g.fill(); text(g, 'Under $3', X + 524, 101, 'bold 17px Arial', '#fff', 'center');
    [['mcchicken', 'McChicken®', '390'], ['mcdouble', 'McDouble®', '390'], ['smallfries', 'Small Fries', '230'], ['nug4', '4 pc. Chicken McNuggets®', '170'], ['soda', 'Soft Drinks', '230'], ['coffee', 'Premium Roast Coffee', '10']].forEach(([k, name, cal], i) => {
        const y0 = 118 + i * 50;
        text(g, name, X + 470, y0 + 24, 'bold 21px Arial', red, 'left', 400); text(g, `${price(k)}  ${cal} Cal.`, X + 470, y0 + 44, '17px Arial', ink);
        hot(k, X + 462, y0, 420, 50);
    });
    rr(g, X + 470, 428, 112, 26, 6); g.fillStyle = ink; g.fill(); text(g, 'Meal Deals', X + 526, 447, 'bold 16px Arial', '#fff', 'center');
    text(g, 'Includes 4pc Chicken McNuggets, Small Fries and Small Soft Drink.', X + 470, 472, '13px Arial', ink, 'left', 400);
    [['mcdmeal', 'McDouble® Meal', '800 - 1030'], ['mcchmeal', 'McChicken® Meal', '800 - 970']].forEach(([k, name, cal], i) => {
        const y0 = 482 + i * 52;
        text(g, name, X + 470, y0 + 24, 'bold 21px Arial', red); text(g, `${price(k)}  ${cal} Cal.`, X + 470, y0 + 44, '17px Arial', ink);
        hot(k, X + 462, y0, 420, 52);
    });
    burger(g, X + 690, 740, 120, { kind: 'double' }); burger(g, X + 800, 735, 110, { kind: 'chicken' });
    // Happy Meal, Sweets & Treats, Sides & More
    const cols = [
        ['Happy Meal', X + 20, [['hm4', '4 pc. Chicken McNuggets®', '300 - 430'], ['hm6', '6 pc. Chicken McNuggets®', '430 - 530'], ['hmham', 'Hamburger', '380 - 510']], 'happy'],
        ['Sweets & Treats', X + 315, [['shake', 'Shakes', '650'], ['mcflurry', 'McFlurry®', '410'], ['cone', 'Cone', '200'], ['sundae', 'Sundae', '330']], 'shake'],
        ['Sides & More', X + 600, [['dblcheese', 'Double Cheeseburger', '440'], ['nug6', '6 pc. Chicken McNuggets®', '250'], ['pie', 'Pies', '230']], 'pie']
    ];
    for (const [title, x0, list, pic] of cols) {
        const words = title.split(' ');
        text(g, words.length > 2 ? words.slice(0, 2).join(' ') : title, x0, 862, '900 32px "Arial Black", Arial', ink);
        if (words.length > 2) text(g, words.slice(2).join(' '), x0, 896, '900 32px "Arial Black", Arial', ink);
        g.fillStyle = '#f2a33a'; g.fillRect(x0, words.length > 2 ? 904 : 872, 260, 3);
        list.forEach(([k, name, cal], i) => {
            const y0 = 912 + i * 52;
            text(g, name, x0, y0 + 22, 'bold 18px Arial', ink, 'left', 270); text(g, `${price(k)}  ${cal} Cal.`, x0, y0 + 41, '16px Arial', ink);
            hot(k, x0 - 6, y0, 285, 52);
        });
        art(g, pic, x0 + 210, 1120, 100);
    }
    g.fillStyle = '#2c2a30'; g.fillRect(X, 1244, 890, 56);
    for (let l = 0; l < 3; l++) text(g, 'Beverages that contain caffeine are not recommended for children, pregnant or nursing women, and persons sensitive to caffeine.', X + 10, 1262 + l * 14, '11px Arial', '#c9c6cf', 'left', 870);
}

// ---------------------------------------------------------------- Taco Bell (1600 x 1420: two screens)
function drawTb(g, hot) {
    const M = DT_MENUS.tb, I = M.items, ink = M.ink, pur = '#5b2ddb', pink = '#e4007c';
    const price = (k) => I[k].price.toFixed(2);
    g.fillStyle = '#050507'; g.fillRect(0, 0, M.W, M.H);
    g.fillStyle = '#f6f6fa'; g.fillRect(0, 0, 790, 860); g.fillRect(810, 0, 790, 1420);
    const bar = (x, y, w, h, title, sub, newBadge) => {
        g.fillStyle = lin(g, x, y, x + w, y, [[0, '#4f22d0'], [1, '#7a3cf0']]); g.fillRect(x, y, w, h);
        let tx = x + 12;
        if (newBadge) { rr(g, tx, y + h / 2 - 11, 44, 22, 11); g.fillStyle = pink; g.fill(); text(g, 'NEW', tx + 22, y + h / 2 + 6, 'bold 15px Arial', '#fff', 'center'); tx += 54; }
        text(g, title, tx, y + h * 0.72, `bold ${Math.round(h * 0.62)}px "Arial Narrow", Arial`, '#fff');
        if (sub) text(g, sub, x + w - 10, y + h * 0.7, 'bold 13px Arial', 'rgba(255,255,255,0.85)', 'right');
    };
    // -- Combos
    bar(0, 0, 790, 46, 'Combos', 'All Combos Include a Large Drink*');
    const combos = [['c1', '3 Crunchy Tacos', 'Supreme®'], ['c2', '3 Soft Tacos', 'Supreme®'], ['c3', 'Burrito', 'Supreme®'], ['c4', 'Crunchwrap', 'Supreme®'], ['c5', 'Nachos', 'BellGrande®'],
        ['c6', '2 Chicken', 'Chalupas Supreme'], ['c7', 'Chicken', 'Quesadilla'], ['c8', '3 Doritos® Locos', 'Tacos Supreme'], ['c9', 'Mexican', 'Pizza'], ['c10', 'Steak Grilled', 'Cheese Burrito']];
    combos.forEach(([k, l1, l2], i) => {
        const x0 = i < 5 ? 0 : 395, y0 = 50 + (i % 5) * 126;
        g.fillStyle = (i % 2) ? '#fbfbfd' : '#f1f0f6'; g.fillRect(x0, y0, 395, 124);
        const tx = x0 + (i === 9 ? 66 : 52);
        text(g, String(i + 1), x0 + (i === 9 ? 32 : 26), y0 + 60, '900 44px "Arial Narrow", Arial', ink, 'center');
        text(g, l1, tx, y0 + 32, 'bold 19px "Arial Narrow", Arial', ink); text(g, l2, tx, y0 + 53, 'bold 19px "Arial Narrow", Arial', ink);
        text(g, `${['570-880', '630-1050', '590-1010', '710-1130', '830-1050', '840-1260', '880-1100', '560-1000', '930-1040', '870-1290'][i]} Cal | $${price(k)}`, tx, y0 + 76, '14px Arial', '#444');
        art(g, I[k].art, x0 + 290, y0 + 66, 150);
        hot(k, x0, y0, 395, 124);
    });
    bar(0, 684, 790, 40, 'Cantina Chicken Meals', 'Chips & Nacho Cheese Sauce + a Medium Drink', true);
    [['c11', 'Cantina Chicken', 'CrispyTaco Meal'], ['c12', 'Cantina Chicken', 'Burrito Meal'], ['c13', 'Cantina Chicken', 'Quesadilla Meal']].forEach(([k, l1, l2], i) => {
        const x0 = i * 263.3, y0 = 726;
        g.fillStyle = lin(g, x0, y0, x0, y0 + 134, [[0, '#fff3e0'], [1, '#f6d6a6']]); g.fillRect(x0 + 2, y0, 259, 134);
        art(g, I[k].art, x0 + 150, y0 + 52, 140);
        text(g, String(11 + i), x0 + 28, y0 + 118, '900 42px "Arial Narrow", Arial', pink, 'center');
        text(g, l1, x0 + 64, y0 + 104, 'bold 15px Arial', ink); text(g, `${l2}  $${price(k)}`, x0 + 64, y0 + 122, 'bold 15px Arial', ink, 'left', 192);
        hot(k, x0, y0, 263, 134);
    });
    // -- the two promos
    g.fillStyle = lin(g, 0, 866, 0, 1420, [[0, '#f9dc5c'], [1, '#efe3b0']]); g.fillRect(0, 866, 393, 554);
    rr(g, 290, 880, 90, 40, 20); g.fillStyle = '#e6007e'; g.fill(); text(g, 'Starry', 335, 908, 'italic bold 20px Arial', '#fff', 'center');
    ['CHEESY', 'STREET', 'CHALUPAS', 'COMBO'].forEach((w, i) => text(g, w, 22, 930 + i * (i === 1 ? 62 : 52) + (i > 1 ? 14 : 0), i === 1 ? '900 66px "Arial Narrow", Arial' : '900 46px "Arial Narrow", Arial', i === 1 ? '#7a5b10' : '#3b3b3b'));
    taco(g, 130, 1260, 190, 'chalupa'); taco(g, 270, 1300, 170, 'chalupa'); cheeseCup(g, 320, 1200, 160);
    text(g, `Includes: 2 Cheesy Street Chalupas, Chips & Nacho Cheese Sauce, Large Drink  $${price('street')}`, 16, 1405, 'bold 13px Arial', ink, 'left', 365);
    hot('street', 0, 866, 393, 554);
    g.fillStyle = lin(g, 397, 866, 790, 1420, [[0, '#f0702c'], [1, '#b8361b']]); g.fillRect(397, 866, 393, 554);
    text(g, 'JALAPEÑO RANCH', 775, 905, '900 28px "Arial Narrow", Arial', '#ffe14d', 'right');
    text(g, 'NACHO', 775, 975, '900 72px "Arial Narrow", Arial', '#fff', 'right'); text(g, 'FRIES', 775, 1045, '900 72px "Arial Narrow", Arial', '#fff', 'right');
    nachos(g, 560, 1170, 230); art(g, 'nachofries', 470, 1110, 150);
    text(g, 'Jalapeño Ranch', 410, 1330, 'bold 17px Arial', '#fff'); text(g, `Nacho Fries  $${price('jrnf')}`, 410, 1350, 'bold 17px Arial', '#fff');
    hot('jrnf', 397, 1300, 196, 100); hot('jrnf', 397, 866, 393, 300);
    text(g, 'Nacho Fries with', 610, 1330, 'bold 17px Arial', '#fff'); text(g, `Nacho Cheese Sauce  $${price('nfcs')}`, 610, 1350, 'bold 17px Arial', '#fff', 'left', 175);
    hot('nfcs', 597, 1300, 193, 100);
    // -- right screen: Tacos | Cantina Chicken Menu
    const list = (x0, y0, w, h, rows, picX, picS, small) => rows.forEach(([k, name, sub, cal], i) => {
        const y = y0 + i * h;
        g.fillStyle = i % 2 ? '#fbfbfd' : '#f0eff6'; g.fillRect(x0, y, w, h - 2);
        text(g, name, x0 + 10, y + (small ? 20 : 22), `bold ${small ? 15 : 17}px "Arial Narrow", Arial`, ink, 'left', picX - x0 - 60);
        text(g, `${sub ? sub + '  ' : ''}${cal} Cal | $${price(k)}`, x0 + 10, y + (small ? 38 : 42), '13px Arial', '#444', 'left', picX - x0 - 50);
        if (picS) art(g, I[k].art, picX, y + h / 2, picS);
        hot(k, x0, y, w, h - 2);
    });
    bar(810, 0, 390, 46, 'Tacos'); bar(1200, 0, 400, 46, 'Cantina Chicken Menu', null, true);
    list(810, 48, 390, 57, [['dlt', 'Doritos® Locos Tacos Supreme', 'Supreme', '190'], ['crunchy', 'Crunchy Taco', 'Supreme', '190'], ['soft', 'Soft Taco', 'Supreme', '210'], ['chalupa', 'Chalupa Supreme', 'Chicken', '340'], ['cgc', 'Cheesy Gordita Crunch', '', '450']], 1140, 74);
    list(1200, 48, 400, 57, [['cct', 'NEW! Cantina Chicken Crispy Taco', '', '340'], ['ccst', 'NEW! Cantina Chicken Soft Taco', '', '280'], ['ccb', 'NEW! Cantina Chicken Burrito', '', '590'], ['ccq', 'NEW! Cantina Chicken Quesadilla', '', '570'], ['ccbowl', 'NEW! Cantina Chicken Bowl', '', '540']], 1545, 72);
    bar(810, 336, 390, 42, 'Burritos'); bar(1200, 336, 400, 42, 'Specialties');
    list(810, 380, 390, 60, [['bean', 'Bean Burrito', '', '360'], ['bsup', 'Burrito Supreme®', '', '400'], ['b5l', 'Beefy 5-Layer Burrito', '', '500'], ['gcb', 'Grilled Cheese Burrito', 'Steak', '700']], 1140, 80);
    list(1200, 380, 400, 48, [['cws', 'Crunchwrap Supreme®', '', '540'], ['quesa', 'Quesadilla', 'Chicken', '520'], ['mpizza', 'Mexican Pizza', '', '540'], ['chips', 'Chips & Nacho Cheese Sauce', '', '220'], ['nbg', 'Nachos BellGrande®', '', '740']], 1545, 62, true);
    bar(810, 626, 790, 40, 'Drinks & Sweets', 'Happier Hour  2PM - 5PM Daily');
    text(g, 'Freezes   Regular | Large', 820, 690, 'bold 15px Arial', ink);
    [['fzsl', 'Strawberry Limonada'], ['fzl', 'Limonada Freeze'], ['fzws', 'Wild Strawberry'], ['fzbb', 'Mtn Dew® Baja Blast®']].forEach(([k, name], i) => {
        const y = 696 + i * 30;
        g.fillStyle = i % 2 ? '#fbfbfd' : '#f0eff6'; g.fillRect(812, y, 230, 28);
        text(g, name, 820, y + 20, 'bold 15px "Arial Narrow", Arial', ink); text(g, `$${price(k)}`, 1036, y + 20, '14px Arial', '#444', 'right');
        hot(k, 812, y, 230, 28);
    });
    g.fillStyle = lin(g, 1046, 672, 1046, 820, [[0, '#ffd23f'], [1, '#ff8a3d']]); g.fillRect(1046, 672, 130, 148);
    text(g, 'LIMONADA', 1111, 700, '900 19px "Arial Narrow", Arial', '#fff', 'center'); text(g, 'FREEZES', 1111, 720, '900 19px "Arial Narrow", Arial', '#fff', 'center');
    cup(g, 1086, 780, 80, '#e8344e', { dome: true }); cup(g, 1136, 780, 80, '#f4e04d', { dome: true });
    hot('fzsl', 1046, 672, 130, 148);
    [['fountain', 'Fountain Drinks', 'Large'], ['twists', 'Cinnamon Twists', ''], ['cd2', 'Cinnabon Delights®', '2 Pack'], ['cdcoffee', 'Cinnabon Delights® Coffee', 'Iced']].forEach(([k, name, sub], i) => {
        const y = 674 + i * 36;
        g.fillStyle = i % 2 ? '#fbfbfd' : '#f0eff6'; g.fillRect(1182, y, 416, 34);
        text(g, name, 1192, y + 23, 'bold 16px "Arial Narrow", Arial', ink); text(g, `${sub}  $${price(k)}`, 1590, y + 23, '14px Arial', '#444', 'right');
        hot(k, 1182, y, 416, 34);
    });
    g.fillStyle = '#ececf2'; g.fillRect(810, 822, 790, 26);
    text(g, '2,000 calories a day is used for general nutrition advice, but calorie needs vary. Additional nutrition information available upon request.', 816, 840, '11px Arial', '#666', 'left', 780);
    bar(810, 852, 392, 42, 'Cravings Value Menu');
    g.fillStyle = '#1b1b1d'; g.fillRect(1206, 852, 394, 42); text(g, '→  YOUR ORDER', 1222, 882, 'bold 26px "Arial Narrow", Arial', '#fff');
    rr(g, 816, 900, 46, 30, 4); g.fillStyle = pur; g.fill(); text(g, '$3', 839, 923, '900 22px Arial', '#fff', 'center');
    text(g, 'OR LESS', 870, 924, 'bold 20px "Arial Narrow", Arial', pur);
    [['nfries', 'Regular Nacho Fries with Nacho Cheese Sauce', '330'], ['rollup', 'Cheesy Roll Up', '180'], ['spst', 'Spicy Potato Soft Taco', '240'], ['cbrb', 'Cheesy Bean & Rice Burrito', '420'], ['dst', 'Double Stacked Taco', '330'],
        ['flatbread', '3-Cheese Chicken Flatbread Melt', '330'], ['ceb', 'Chicken Enchilada Burrito', '390'], ['cdbb', 'Cheesy Double Beef Burrito', '570'], ['lbn', 'Loaded Beef Nachos', '450']].forEach(([k, name, cal], i) => {
        const y = 936 + i * 21;
        text(g, name, 820, y + 16, 'bold 14px "Arial Narrow", Arial', ink, 'left', 280); text(g, `${cal} Cal | $${price(k)}`, 1196, y + 16, '13px Arial', '#444', 'right');
        hot(k, 812, y, 390, 21);
    });
    g.fillStyle = '#f0eff6'; g.fillRect(810, 1130, 392, 290);
    rr(g, 816, 1140, 46, 34, 4); g.fillStyle = pur; g.fill(); text(g, '$7', 839, 1165, '900 24px Arial', '#fff', 'center');
    text(g, 'LUXE', 870, 1158, 'bold 18px Arial', pur); text(g, 'CRAVINGS BOX', 870, 1176, 'bold 18px Arial', pur);
    ['Includes', '- Seasoned Beef Chalupa Supreme', '- Beefy 5-Layer Burrito', '- Chips & Nacho Cheese Sauce', '- Medium Drink'].forEach((l, i) => text(g, l, 822, 1206 + i * 18, (i ? '' : 'bold ') + '13px Arial', ink));
    art(g, 'box', 1110, 1260, 150);
    hot('luxe', 810, 1130, 392, 290);
}

const DRAW = { mcd: drawMcd, tb: drawTb };

// a context that does nothing: running a menu's drawing against it lays out where everything is
const STUB = new Proxy(function () {}, { get: () => STUB, apply: () => STUB, set: () => true });
const HOT = {};
export function menuHot(id) {
    if (!HOT[id]) { const list = []; DRAW[id](STUB, (key, x, y, w, h) => list.push({ key, x, y, w, h })); HOT[id] = list; }
    return HOT[id];
}
export function itemAt(id, px, py) {
    for (const h of menuHot(id)) if (px >= h.x && px < h.x + h.w && py >= h.y && py < h.y + h.h) return h.key;
    return null;
}

/** The order as it'd be shown: lines, then the total. */
function drawOrder(g, x, y, w, h, id, order, dark) {
    const t = orderTotals(id, order), lines = orderLines(id, order), fg = dark ? '#f2f2f2' : '#1d1d1f';
    g.fillStyle = dark ? '#0f1013' : '#ffffff'; g.fillRect(x, y, w, h);
    let yy = y + 30;
    const rows = Math.floor((h - 100) / 26), shown = lines.slice(-rows);
    if (lines.length > rows) { text(g, `+ ${lines.length - rows} more`, x + 14, yy, 'italic 16px Arial', '#888'); yy += 26; }
    for (const [name, n, p] of shown) {
        text(g, `${n > 1 ? n + '  ' : '1  '}${name}`, x + 14, yy, 'bold 18px Arial', fg, 'left', w - 110);
        text(g, `$${p.toFixed(2)}`, x + w - 14, yy, '18px Arial', fg, 'right');
        yy += 26;
    }
    if (!order.length) text(g, 'Your order will appear here', x + w / 2, y + h / 2, 'italic 18px Arial', '#999', 'center');
    g.fillStyle = dark ? '#2b2c31' : '#e6e6ee'; g.fillRect(x, y + h - 64, w, 64);
    text(g, `Subtotal $${t.sub.toFixed(2)}   Tax $${t.tax.toFixed(2)}`, x + 14, y + h - 40, '15px Arial', fg);
    text(g, `TOTAL  $${t.total.toFixed(2)}`, x + w - 14, y + h - 16, 'bold 24px Arial', fg, 'right');
}

const BASE = {};
/** Paints a menu board onto `canvas` (its size: DT_MENUS[id].W x H): the board, `hover` outlined, the order in YOUR ORDER. */
export function paintMenu(id, canvas, { hover = null, order = [] } = {}) {
    const M = DT_MENUS[id], g = canvas.getContext('2d');
    if (!BASE[id]) {
        const c = document.createElement('canvas'); c.width = M.W; c.height = M.H;
        DRAW[id](c.getContext('2d'), () => {});
        BASE[id] = c;
    }
    g.drawImage(BASE[id], 0, 0);
    if (id === 'tb') drawOrder(g, 1206, 894, 394, 526, id, order, false);
    // what's been ordered: a count badge on each (first) place it's shown
    const counts = new Map();
    for (const k of order) counts.set(k, (counts.get(k) || 0) + 1);
    const done = new Set();
    for (const h of menuHot(id)) {
        if (h.key === hover) { rr(g, h.x + 2, h.y + 2, h.w - 4, h.h - 4, 10); g.fillStyle = 'rgba(255,255,255,0.18)'; g.fill(); g.lineWidth = 6; g.strokeStyle = M.accent; g.stroke(); }
        if (counts.has(h.key) && !done.has(h.key)) {
            done.add(h.key);
            ell(g, h.x + h.w - 20, h.y + 20, 17, 17, M.accent); text(g, String(counts.get(h.key)), h.x + h.w - 20, h.y + 27, 'bold 19px Arial', id === 'mcd' ? '#27251f' : '#fff', 'center');
        }
    }
}

/** McDonald's order confirmation screen (a small screen by the speaker): 512 x 400. */
export function paintOrderScreen(id, canvas, order) {
    const g = canvas.getContext('2d');
    g.fillStyle = '#0f1013'; g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#da291c'; g.fillRect(0, 0, canvas.width, 50);
    arches(g, 34, 22, 34, '#ffbc0d');
    text(g, 'Please check your order', 64, 34, 'bold 22px Arial', '#fff');
    drawOrder(g, 0, 50, canvas.width, canvas.height - 50, id, order, true);
}
