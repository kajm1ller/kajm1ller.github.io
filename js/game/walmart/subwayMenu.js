/**
 * The Subway inside Walmart (store 28589, 131 W Gypsy Lane): its menu and how an order's put together, as on
 * subway.com's ordering for that store (Nov 2026). No three.js / DOM: walmart/subway.js builds the place and runs the
 * line, subwayUI.js is the ordering panel.
 *
 * An order goes the way the line does: sandwich -> size (6" / Footlong) -> bread (toasted or not) -> protein portion and
 * add-ons -> cheese -> veggies (light / regular / extra each) -> sauces -> seasonings -> combo (chips + a drink) -> pay.
 */

// 6" prices at this store; a Footlong is about 1.55x (the B.M.T.: $6.59 / $10.19)
export const SANDWICHES = [
    // [key, name, category, 6" price, proteins, cheese, veggies, sauces]
    ['philly', 'Steak Philly', 'Steak', 7.39, ['Steak'], 'American', ['Green Peppers', 'Red Onions'], ['Regular Mayonnaise']],
    ['chipotlephilly', 'Chipotle Philly', 'Steak', 7.39, ['Steak'], 'Pepper Jack', ['Green Peppers', 'Red Onions'], ['Baja Chipotle']],
    ['enchilada', 'Fritos® Chicken Enchilada', 'Chicken', 8.19, ['Rotisserie-Style Chicken'], 'Monterey Cheddar', ['Lettuce', 'Tomatoes', 'Red Onions'], ['Baja Chipotle']],
    ['cbr', 'Chicken & Bacon Ranch', 'Chicken', 12.69, ['Rotisserie-Style Chicken', 'Bacon'], 'Monterey Cheddar', ['Lettuce', 'Tomatoes', 'Red Onions'], ['Peppercorn Ranch']],
    ['honeymustard', 'Honey Mustard', 'Chicken', 7.09, ['Rotisserie-Style Chicken'], 'Provolone', ['Lettuce', 'Tomatoes', 'Red Onions'], ['Honey Mustard']],
    ['teriyaki', 'Sweet Onion Chicken Teriyaki®', 'Chicken', 7.09, ['Teriyaki-Glazed Chicken'], null, ['Lettuce', 'Tomatoes', 'Red Onions', 'Green Peppers'], ['Sweet Onion Teriyaki']],
    ['grilled', 'Grilled Chicken', 'Chicken', 10.89, ['Grilled Chicken'], 'American', ['Lettuce', 'Tomatoes'], ['Regular Mayonnaise']],
    ['bmt', 'B.M.T.®', 'Italians', 6.59, ['Pepperoni', 'Genoa Salami', 'Black Forest Ham'], 'Provolone', ['Lettuce', 'Tomatoes', 'Red Onions'], ['Regular Mayonnaise']],
    ['spicyitalian', 'Spicy Italian', 'Italians', 4.99, ['Pepperoni', 'Genoa Salami'], 'Pepper Jack', ['Lettuce', 'Tomatoes', 'Red Onions'], ['Regular Mayonnaise']],
    ['fivemeat', '5 Meat Italian', 'Italians', 8.59, ['Pepperoni', 'Genoa Salami', 'Black Forest Ham', 'Capicola', 'Spicy Pepperoni'], 'Provolone', ['Lettuce', 'Tomatoes', 'Red Onions', 'Banana Peppers'], ['MVP Parmesan Vinaigrette™']],
    ['meatballpep', 'Meatball Pepperoni', 'Italians', 7.19, ['Meatballs', 'Pepperoni'], 'Provolone', [], []],
    ['meatball', 'Meatball', 'Italians', 6.19, ['Meatballs'], 'Provolone', [], []],
    ['coldcut', 'Cold Cut Combo®', 'Deli Classics', 3.99, ['Turkey', 'Bologna', 'Salami'], 'American', ['Lettuce', 'Tomatoes', 'Red Onions'], ['Regular Mayonnaise']],
    ['hamsalami', 'Ham & Salami', 'Deli Classics', 3.99, ['Black Forest Ham', 'Genoa Salami'], 'Provolone', ['Lettuce', 'Tomatoes'], ['Yellow Mustard']],
    ['blt', 'B.L.T.', 'Deli Classics', 3.99, ['Bacon'], null, ['Lettuce', 'Tomatoes'], ['Regular Mayonnaise']],
    ['spicypep', 'Spicy Pepperoni', 'Deli Classics', 3.99, ['Spicy Pepperoni'], 'Pepper Jack', ['Lettuce', 'Banana Peppers'], ['Oil', 'Red Wine Vinegar']],
    ['turkey', 'Oven-Roasted Turkey', 'Deli Classics', 6.89, ['Turkey'], 'American', ['Lettuce', 'Tomatoes', 'Cucumbers'], ['Regular Mayonnaise']],
    ['ham', 'Black Forest Ham', 'Deli Classics', 6.19, ['Black Forest Ham'], 'American', ['Lettuce', 'Tomatoes', 'Pickles'], ['Yellow Mustard']],
    ['roastbeef', 'Roast Beef', 'Deli Classics', 8.09, ['Roast Beef'], 'Provolone', ['Lettuce', 'Tomatoes', 'Red Onions'], ['Roasted Garlic Aioli']],
    ['tuna', 'Tuna', 'Deli Classics', 6.69, ['Tuna'], 'American', ['Lettuce', 'Cucumbers', 'Pickles'], []],
    ['veggie', 'Veggie Delite®', 'Deli Classics', 5.79, [], 'American', ['Lettuce', 'Spinach', 'Tomatoes', 'Cucumbers', 'Green Peppers', 'Red Onions', 'Black Olives'], ['Oil', 'Red Wine Vinegar']],
    ['allamerican', 'All American Club®', 'Clubs', 11.59, ['Turkey', 'Black Forest Ham', 'Bacon'], 'American', ['Lettuce', 'Tomatoes', 'Red Onions'], ['Regular Mayonnaise']],
    ['club', 'Subway Club®', 'Clubs', 8.19, ['Turkey', 'Black Forest Ham', 'Roast Beef'], 'American', ['Lettuce', 'Tomatoes', 'Red Onions'], ['Regular Mayonnaise']],
    ['turkeyham', 'Turkey & Ham', 'Local Favorites', 6.79, ['Turkey', 'Black Forest Ham'], 'American', ['Lettuce', 'Tomatoes'], ['Yellow Mustard']],
    ['pizzasub', 'Pizza Sub', 'Local Favorites', 6.09, ['Pepperoni'], 'Provolone', [], []],
].map(([key, name, cat, price, proteins, cheese, veggies, sauces]) => ({ key, name, cat, price, proteins, cheese, veggies, sauces }));
export const SANDWICH = Object.fromEntries(SANDWICHES.map((s) => [s.key, s]));
export const CATEGORIES = [...new Set(SANDWICHES.map((s) => s.cat))];

export const BREADS = ['Artisan Italian', 'Flatbread', 'Hearty Multigrain', 'Italian Herbs & Cheese', 'Jalapeño Cheddar'];
export const CHEESES = ['American', 'Pepper Jack', 'Provolone', 'Monterey Cheddar'];
export const PORTIONS = [['Regular', 0], ['50% More Protein', 1.65], ['Double Protein', 3.30]];
export const ADDONS = [['Bacon', 2.00], ['Smashed Avocado', 1.90], ['Pepperoni', 2.00]];
export const EXTRA_CHEESE = 1.20;
export const VEGGIES = ['Lettuce', 'Spinach', 'Tomatoes', 'Cucumbers', 'Pickles', 'Green Peppers', 'Black Olives', 'Red Onions', 'Jalapeños', 'Banana Peppers'];
export const AMOUNTS = ['Light', 'Regular', 'Extra'];
export const SAUCES = ['Hot Honey', 'Oil', 'Red Wine Vinegar', 'Regular Mayonnaise', 'Yellow Mustard', 'Honey Mustard', 'Creamy Sriracha', 'Sweet Onion Teriyaki',
    'Peppercorn Ranch', 'Baja Chipotle', 'MVP Parmesan Vinaigrette™', 'Roasted Garlic Aioli'];
export const SEASONINGS = ['Black Pepper', 'Salt', 'Oregano', 'Parmesan Cheese'];
export const COMBO = 3.60;
export const CHIPS = ['Lays® Classic', 'Doritos® Nacho Cheese', 'Doritos® Cool Ranch®', 'SunChips® Harvest Cheddar®', 'Miss Vickie’s® Jalapeño', "Lay's® BBQ", 'Lays® Baked Original', 'Chocolate Chip Cookie'];
export const DRINKS = ['Pepsi®', 'Pepsi® Zero Sugar', 'Starry®', 'Mountain Dew®', 'Dr Pepper®', 'Tropicana® Lemonade'];
export const TAX = 0.0675;     // (Wood County: prepared food is taxed)

/** Colours for drawing what goes on (subway.js): breads, proteins, cheeses, veggies, sauces. */
export const COLORS = {
    'Artisan Italian': 0xe8c486, 'Flatbread': 0xf2dfb4, 'Hearty Multigrain': 0xa8743c, 'Italian Herbs & Cheese': 0xe5b968, 'Jalapeño Cheddar': 0xd9a640,
    'Steak': 0x6b3a26, 'Rotisserie-Style Chicken': 0xe2c39c, 'Teriyaki-Glazed Chicken': 0x9a5a2a, 'Grilled Chicken': 0xd6b07e, 'Pepperoni': 0xb5321f,
    'Genoa Salami': 0xa8394a, 'Black Forest Ham': 0xe79aa0, 'Capicola': 0xb04a4e, 'Spicy Pepperoni': 0xc23a20, 'Meatballs': 0x7a3a24, 'Turkey': 0xf0d9c0,
    'Bologna': 0xe8a8a8, 'Salami': 0x9c3446, 'Bacon': 0xa8452a, 'Roast Beef': 0x7c3a32, 'Tuna': 0xe0d3b0, 'Smashed Avocado': 0x8db84a,
    'American': 0xf4b22c, 'Pepper Jack': 0xf3ecd2, 'Provolone': 0xf6efd8, 'Monterey Cheddar': 0xf0a830,
    'Lettuce': 0x8fd14f, 'Spinach': 0x2f7a2a, 'Tomatoes': 0xe23b2a, 'Cucumbers': 0x6faa3a, 'Pickles': 0x8d9a2a, 'Green Peppers': 0x3c9a2e,
    'Black Olives': 0x2a2420, 'Red Onions': 0xb05a9a, 'Jalapeños': 0x2f8a2a, 'Banana Peppers': 0xe8d23a,
    'Hot Honey': 0xd9871a, 'Oil': 0xd9c95a, 'Red Wine Vinegar': 0x8a2a3a, 'Regular Mayonnaise': 0xf6f2e2, 'Yellow Mustard': 0xf2c81a, 'Honey Mustard': 0xe8b02a,
    'Creamy Sriracha': 0xe8602a, 'Sweet Onion Teriyaki': 0x6a3a1a, 'Peppercorn Ranch': 0xf2efe6, 'Baja Chipotle': 0xd9682a, 'MVP Parmesan Vinaigrette™': 0xe6d9a2,
    'Roasted Garlic Aioli': 0xf2ead2,
};

/** Price of the 6" or Footlong, to x.x9 like theirs. */
export function sizePrice(s, foot) {
    if (!foot) return s.price;
    return Math.floor(s.price * 1.546) + 0.19 + (Math.round(s.price * 1.546 * 10) % 10 >= 5 ? 0.5 : 0);
}

/** Build your own: the bread first (a loaf off the rack), then whatever meats you point at, each one priced. */
export const CUSTOM = { key: 'custom', name: 'Build Your Own', cat: 'Custom', price: 5.29, proteins: [], cheese: null, veggies: [], sauces: [] };
SANDWICH.custom = CUSTOM;
export const CUSTOM_MEAT = 1.50;          // (6"; each meat on a build-your-own)
export const EXTRA_MEAT = 2.00;           // (6"; a meat a menu sub doesn't come with)
export const BURNT = 5;                   // times in the oven till it's black

/** A fresh order of a sandwich (or a build-your-own on a bread), with its usual fixings already on it. */
export function newOrder(key, bread = 'Artisan Italian', foot = false) {
    const s = SANDWICH[key];
    return {
        key, foot, bread, toast: 0, portion: 0, extras: [], cheese: s.cheese, extraCheese: false,
        veggies: Object.fromEntries(s.veggies.map((v) => [v, 1])), sauces: s.sauces.slice(), seasonings: [], combo: false,
        chips: CHIPS[0], drink: DRINKS[0],
    };
}
/** The meats on it (the sub's own, then any you asked for). */
export const meatsOf = (o) => SANDWICH[o.key].proteins.concat(o.extras);
/** What an extra meat costs (6"). */
export function extraPrice(o, m) {
    if (o.key === 'custom') return CUSTOM_MEAT;
    const a = ADDONS.find((x) => x[0] === m);
    return a ? a[1] : EXTRA_MEAT;
}
export const toastWord = (n) => (n <= 0 ? '' : n === 1 ? 'toasted ' : n < 3 ? 'well toasted ' : n < BURNT ? 'very dark toasted ' : 'burnt black ');

/** What it all comes to: { lines: [[label, price]], sub, tax, total }. */
export function price(o) {
    const s = SANDWICH[o.key], k = o.foot ? 2 : 1;
    const lines = [[`${s.name} ${o.foot ? 'Footlong' : '6"'}`, sizePrice(s, o.foot)]];
    if (o.portion) lines.push([PORTIONS[o.portion][0], PORTIONS[o.portion][1] * k]);
    for (const m of o.extras) lines.push([`+ ${m}`, extraPrice(o, m) * k]);
    if (o.extraCheese && o.cheese) lines.push(['Extra Cheese', EXTRA_CHEESE * k]);
    if (o.combo) lines.push([`Combo: ${o.chips}, ${o.drink}`, COMBO]);
    const sub = Math.round(lines.reduce((a, l) => a + l[1], 0) * 100) / 100;
    const tax = Math.round(sub * TAX * 100) / 100;
    return { lines, sub, tax, total: Math.round((sub + tax) * 100) / 100 };
}

/** The whole thing in words (for the receipt). */
export function describe(o) {
    const s = SANDWICH[o.key];
    const parts = [`${o.foot ? 'Footlong' : '6"'} ${s.name} on ${toastWord(o.toast)}${o.bread}`];
    const meats = meatsOf(o);
    if (o.key === 'custom' || o.extras.length) parts.push(meats.length ? meats.join(', ') : 'no meat');
    if (o.cheese) parts.push(`${o.extraCheese ? 'extra ' : ''}${o.cheese}`);
    const v = Object.entries(o.veggies).map(([n, a]) => (a === 1 ? n : `${AMOUNTS[a].toLowerCase()} ${n}`));
    if (v.length) parts.push(v.join(', '));
    if (o.sauces.length) parts.push(o.sauces.join(', '));
    if (o.seasonings.length) parts.push(o.seasonings.join(', '));
    return parts.join('; ');
}

/** The sandwiches, chips, cookies and drinks as drugs.js DRUGS food entries (spread there, as Walmart's are). */
export const SUBWAY_FOODS = Object.fromEntries([
    ...SANDWICHES.flatMap((s) => [
        [`sub_${s.key}_6`, { name: `Subway ${s.name} 6"`, method: 'food', shape: 'burrito', doses: 3, color: 0xe8c486, food: true, heal: 10, desc: 'A 6" sub from the Subway in Walmart.', subway: true }],
        [`sub_${s.key}_12`, { name: `Subway ${s.name} Footlong`, method: 'food', shape: 'burrito', doses: 6, color: 0xe8c486, food: true, heal: 10, desc: 'A Footlong from the Subway in Walmart.', subway: true }],
    ]),
    ['sub_custom_6', { name: 'Subway Build Your Own 6"', method: 'food', shape: 'burrito', doses: 3, color: 0xe8c486, food: true, heal: 10, desc: 'Your own 6" from the Subway in Walmart.', subway: true }],
    ['sub_custom_12', { name: 'Subway Build Your Own Footlong', method: 'food', shape: 'burrito', doses: 6, color: 0xe8c486, food: true, heal: 10, desc: 'Your own Footlong from the Subway in Walmart.', subway: true }],
    ['sub_burnt_6', { name: 'Burnt Subway Sub 6"', method: 'food', shape: 'burrito', doses: 3, color: 0x1a1210, food: true, heal: 1, desc: 'Toasted until it was black. It crunches.', subway: true }],
    ['sub_burnt_12', { name: 'Burnt Subway Footlong', method: 'food', shape: 'burrito', doses: 6, color: 0x1a1210, food: true, heal: 1, desc: 'A footlong of charcoal.', subway: true }],
    ...CHIPS.map((c, i) => [`sub_chips_${i}`, c.includes('Cookie')
        ? { name: c, method: 'food', shape: 'bar', doses: 2, color: 0x8a5a2a, food: true, heal: 5, desc: 'From Subway.', subway: true }
        : { name: `${c} Chips`, method: 'food', shape: 'bag', doses: 4, color: 0xe8b02a, food: true, heal: 3, desc: 'From Subway.', subway: true }]),
    ...DRINKS.map((d, i) => [`sub_drink_${i}`, { name: `${d} (Subway cup)`, method: 'food', shape: 'drinkcup', doses: 4, color: 0x1a5fb4, food: true, heal: 4, desc: 'A fountain drink from Subway.', subway: true }]),
]);
/** The inventory items an order turns into. */
export function orderItems(o) {
    const out = [`sub_${o.toast >= BURNT ? 'burnt' : o.key}_${o.foot ? 12 : 6}`];
    if (o.combo) { out.push(`sub_chips_${Math.max(0, CHIPS.indexOf(o.chips))}`, `sub_drink_${Math.max(0, DRINKS.indexOf(o.drink))}`); }
    return out;
}
