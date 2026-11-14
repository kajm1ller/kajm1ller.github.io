/** What the Walmart Bakery and Deli sell (no three.js: drugs.js spreads FRESH_FOODS into DRUGS; walmartFresh.js sells them). */
// [id, name, price, shape, colour, heal, doses]
export const DELI_SLICED = [
    ['deli_ham', 'Black Forest Ham', 7.48, 0xe79a9a], ['deli_turkey', 'Oven Roasted Turkey', 7.98, 0xeedcc0], ['deli_beef', 'Roast Beef', 9.98, 0x8a3b2e],
    ['deli_salami', 'Genoa Salami', 8.48, 0xb3404a], ['deli_bologna', 'Bologna', 4.98, 0xe8a6a0], ['deli_swiss', 'Swiss Cheese', 6.98, 0xf3e7b0],
    ['deli_cheddar', 'Sharp Cheddar', 6.48, 0xf0a030], ['deli_provolone', 'Provolone', 6.98, 0xf6eccd],
];
export const DELI_HOT = [
    ['deli_chicken8', '8 pc Fried Chicken', 9.97, 0xb8742e], ['deli_rotisserie', 'Rotisserie Chicken', 4.98, 0xc98a3a], ['deli_wedges', 'Potato Wedges', 3.48, 0xd9a24a],
];
export const BAKERY_CASE = [
    ['bake_donuts', 'Glazed Donuts (12 ct)', 5.98, 0xe0b070], ['bake_cookies', 'Chocolate Chip Cookies (12 ct)', 3.98, 0xc58a4a],
    ['bake_cupcakes', 'Iced Cupcakes (12 ct)', 7.98, 0xf2a7c4], ['bake_croissants', 'Butter Croissants (6 ct)', 4.98, 0xd99b42],
    ['bake_muffins', 'Blueberry Muffins (4 ct)', 4.48, 0x7a5fae], ['bake_bread', 'French Bread', 1.98, 0xd8a25a],
];
export const CUSTOM_CAKE = ['bake_cake', 'Custom Sheet Cake', 24.98, 0xffffff];
// the custom cake's choices (walmartFresh.js asks; the cake's stack keeps them in its data: { text, size, flavor, icing })
export const CAKE_SIZES = [['Quarter Sheet', 24.98], ['Half Sheet', 34.98]];
export const CAKE_FLAVORS = ['Vanilla', 'Chocolate', 'Marble'];
export const CAKE_ICINGS = [['White', '#fbf8f1', '#2f7fd8'], ['Blue', '#8fc9f2', '#ffffff'], ['Pink', '#f6b7cf', '#c2185b'], ['Green', '#a8dba0', '#2e7d32'],
    ['Yellow', '#f8e38a', '#e65100'], ['Purple', '#c9b2ec', '#ffffff']];

/**
 * Paints a sheet cake's top into a 2D canvas context (w x h): the icing, a piped shell border, rosettes in the corners and
 * the message in script, wrapped and sized to fit. `d` is the cake's data ({ text, icing }).
 */
export function paintCake(g, w, h, d = {}) {
    const ic = CAKE_ICINGS.find((q) => q[0] === d.icing) || CAKE_ICINGS[0];
    g.fillStyle = ic[1];
    g.fillRect(0, 0, w, h);
    // the shell border, piped all the way round
    const pipe = ic[2], r = Math.min(w, h) * 0.03;
    g.fillStyle = pipe;
    for (let x = r * 2; x < w - r; x += r * 1.6) for (const y of [r * 1.6, h - r * 1.6]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    for (let y = r * 3; y < h - r * 2; y += r * 1.6) for (const x of [r * 1.6, w - r * 1.6]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    // rosettes in the corners: a flower of dots, a green leaf
    for (const [x, y] of [[r * 5, r * 5], [w - r * 5, r * 5], [r * 5, h - r * 5], [w - r * 5, h - r * 5]]) {
        g.fillStyle = '#4caf50'; g.beginPath(); g.ellipse(x + r * 1.6, y + r * 0.6, r * 1.3, r * 0.6, 0.6, 0, 7); g.fill();
        g.fillStyle = pipe; for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; g.beginPath(); g.arc(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9, r * 0.75, 0, 7); g.fill(); }
        g.fillStyle = '#fff59d'; g.beginPath(); g.arc(x, y, r * 0.55, 0, 7); g.fill();
    }
    // the message: words wrapped onto up to three lines, as big as fits
    const text = String(d.text || 'Happy Birthday').slice(0, 60);
    const maxW = w * 0.78, words = text.split(/\s+/);
    let size = h * 0.22, lines = [];
    for (; size > h * 0.06; size *= 0.92) {
        g.font = `italic bold ${Math.round(size)}px "Brush Script MT", "Segoe Script", cursive`;
        lines = [];
        let cur = '';
        for (const wd of words) { const t = cur ? `${cur} ${wd}` : wd; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = wd; } else cur = t; }
        if (cur) lines.push(cur);
        if (lines.length <= 3 && lines.every((l) => g.measureText(l).width <= maxW) && lines.length * size * 1.1 < h * 0.7) break;
    }
    g.fillStyle = pipe;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    lines.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.1));
}

export const FRESH_FOODS = Object.fromEntries([
    ...DELI_SLICED.map(([id, name, price, color]) => [id, { name: `${name} (1 lb, sliced)`, method: 'food', shape: 'burrito', doses: 8, color, food: true, fresh: true, heal: 6, desc: `Sliced at the Walmart Deli. $${price.toFixed(2)}/lb.` }]),
    ...DELI_HOT.map(([id, name, price, color]) => [id, { name, method: 'food', shape: id === 'deli_wedges' ? 'fries' : 'bag', doses: 8, color, food: true, fresh: true, heal: 14, desc: `Hot from the Walmart Deli. $${price.toFixed(2)}.` }]),
    ...BAKERY_CASE.map(([id, name, price, color]) => [id, { name, method: 'food', shape: id === 'bake_bread' ? 'burrito' : id === 'bake_cookies' ? 'bar' : 'pizzabox', doses: 6, color, food: true, fresh: true, heal: 8, desc: `From the Walmart Bakery. $${price.toFixed(2)}.` }]),
    [CUSTOM_CAKE[0], { name: CUSTOM_CAKE[1], method: 'food', shape: 'cake', doses: 12, color: 0xffffff, food: true, fresh: true, heal: 10, desc: 'Decorated for you at the Walmart Bakery, with your message on it.' }],
]);
