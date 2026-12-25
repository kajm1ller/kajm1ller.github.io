/**
 * js/game/shopGoods.js
 *
 * What the shops you can walk into sell (every retail building's inside: interiorFurnish.js `aisles` leaves a shelf at hand
 * height for it, looseThings.js interiorPlacements puts it there, game.html SHOPS takes the money). GOODS are looseThings.js
 * THINGS like any other (picked up, carried, thrown, broken); STOCK says which shop has what, PRICES what it costs.
 */

/** The models, from looseThings.js's own box / cylinder / sphere / ring helpers. */
export const GOODS = ({ bx, cy, sp, tor, glassOf }) => {
    const cover = (c, w = 0.13, h = 0.03, d = 0.19) => ({ solid: [bx(w, h - 0.008, d - 0.006, 0, h / 2, 0, 0xf1ead8), bx(w + 0.006, 0.004, d, 0, 0.002, 0, c), bx(w + 0.006, 0.004, d, 0, h - 0.002, 0, c), bx(0.006, h, d, -w / 2 - 0.002, h / 2, 0, c)] });
    return {
        book: { name: 'Paperback', short: 'book', cat: 'goods', color: 0x7a2f3a, hit: 0.5, build: () => cover(0x7a2f3a) },
        cookbook: { name: 'Church Cookbook', short: 'cookbook', cat: 'goods', color: 0x2f6a5a, hit: 0.8, build: () => cover(0x2f6a5a, 0.19, 0.035, 0.25) },
        record: { name: 'Vinyl Record', short: 'record', cat: 'goods', color: 0x2b3f73, hit: 0.3, breaks: 'crack', brk: 6, build: () => ({ solid: [bx(0.3, 0.006, 0.3, 0, 0.003, 0, 0x2b3f73), bx(0.18, 0.001, 0.18, 0.02, 0.0065, 0.02, 0xe0a33c), cy(0.145, 0.145, 0.003, 0.05, 0.003, 0, 0x111113, 24)] }) },
        teddy: { name: 'Teddy Bear', short: 'teddy bear', cat: 'goods', color: 0xa9743f, hit: 0.1, build: () => ({ solid: [sp(0.075, 0, 0.085, 0, 0xa9743f, 1, 1.1, 0.9), sp(0.055, 0, 0.205, 0, 0xa9743f), sp(0.02, 0.045, 0.255, 0, 0x8a5a2e), sp(0.02, -0.045, 0.255, 0, 0x8a5a2e), sp(0.022, 0, 0.19, 0.048, 0xe2c39a), sp(0.028, 0.08, 0.12, 0.02, 0xa9743f, 1.5, 1, 1), sp(0.028, -0.08, 0.12, 0.02, 0xa9743f, 1.5, 1, 1), sp(0.032, 0.05, 0.03, 0.06, 0xa9743f, 1, 1, 1.6), sp(0.032, -0.05, 0.03, 0.06, 0xa9743f, 1, 1, 1.6)] }) },
        toyTruck: { name: 'Toy Truck', short: 'truck', cat: 'goods', color: 0xd13b2e, hit: 0.7, build: () => ({ solid: [bx(0.09, 0.07, 0.07, 0.085, 0.07, 0, 0xd13b2e), bx(0.17, 0.06, 0.09, -0.04, 0.07, 0, 0xf1c232), bx(0.27, 0.015, 0.08, 0.0, 0.034, 0, 0x26262a), ...[[0.085, 0.045], [0.085, -0.045], [-0.075, 0.045], [-0.075, -0.045]].map(([x, z]) => cy(0.026, 0.026, 0.018, x, 0.026, z, 0x141416, 12, Math.PI / 2))] }) },
        candle: { name: 'Scented Candle', short: 'candle', cat: 'goods', color: 0xc77fae, hit: 0.7, breaks: 'shatter', brk: 5, build: () => ({ solid: [cy(0.036, 0.036, 0.06, 0, 0.034, 0, 0xc77fae, 16), cy(0.002, 0.002, 0.014, 0, 0.07, 0, 0x222222, 5)], glass: [glassOf(cy(0.04, 0.04, 0.09, 0, 0.045, 0, 0, 18))] }) },
        flowers: { name: 'Bouquet', short: 'flowers', cat: 'goods', color: 0xe06a9a, hit: 0.1, build: () => ({ solid: [cy(0.06, 0.02, 0.2, 0, 0.1, 0, 0xe8dcc2, 12), ...[[0, 0], [0.045, 0.02], [-0.045, 0.02], [0.02, -0.045], [-0.025, -0.04], [0, 0.05], [0.06, -0.02]].map(([x, z], i) => sp(0.028, x, 0.225 + (i % 3) * 0.016, z, [0xe06a9a, 0xf4d03f, 0xffffff, 0xd1453b][i % 4], 1, 0.8, 1, 9)), ...[[0.05, 0.05], [-0.06, -0.01], [0.0, -0.07]].map(([x, z]) => bx(0.012, 0.07, 0.03, x, 0.205, z, 0x3f7a3a))] }) },
        tshirt: { name: 'Ohio T-Shirt', short: 'shirt', cat: 'goods', color: 0xb3312c, hit: 0.05, build: () => ({ solid: [bx(0.25, 0.022, 0.31, 0, 0.011, 0, 0xb3312c), bx(0.24, 0.012, 0.15, 0, 0.028, -0.07, 0xa42b27), tor(0.05, 0.007, 0, 0.026, -0.13, 0x8e2420), bx(0.12, 0.002, 0.05, 0, 0.0235, 0.075, 0xf2f2f2)] }) },
        cap: { name: 'Ball Cap', short: 'cap', cat: 'goods', color: 0x24406e, hit: 0.05, build: () => ({ solid: [sp(0.09, 0, 0.0, 0, 0x24406e, 1, 0.95, 1.08, 16), bx(0.13, 0.008, 0.09, 0, 0.012, 0.13, 0x1b3056), sp(0.01, 0, 0.086, 0, 0x1b3056), bx(0.05, 0.035, 0.006, 0, 0.045, 0.09, 0xf2f2f2, -0.3)] }) },
        boots: { name: 'Work Boots', short: 'boots', cat: 'goods', color: 0x8a5a2b, hit: 0.9, build: () => ({ solid: [-0.065, 0.065].flatMap((x) => [bx(0.095, 0.03, 0.27, x, 0.015, 0, 0x2a211a), bx(0.09, 0.07, 0.25, x, 0.06, 0, 0x8a5a2b), bx(0.09, 0.13, 0.11, x, 0.155, -0.065, 0x8a5a2b), bx(0.094, 0.02, 0.115, x, 0.215, -0.065, 0x5e3c1c)]) }) },
        paint: { name: 'Can of Paint', short: 'paint', cat: 'goods', color: 0x3f7fb5, hit: 1.5, build: () => ({ solid: [cy(0.085, 0.085, 0.19, 0, 0.095, 0, 0xb9bdc1, 20), cy(0.0865, 0.0865, 0.11, 0, 0.09, 0, 0x3f7fb5, 20), cy(0.088, 0.088, 0.01, 0, 0.19, 0, 0x8d9195, 20)] }) },
        lantern: { name: 'Lantern', short: 'lantern', cat: 'goods', color: 0x355a3a, hit: 1.0, breaks: 'shatter', brk: 5, build: () => ({ solid: [cy(0.06, 0.075, 0.06, 0, 0.03, 0, 0x355a3a, 16), cy(0.045, 0.065, 0.045, 0, 0.215, 0, 0x355a3a, 16), cy(0.016, 0.02, 0.1, 0, 0.11, 0, 0xf6e6a8, 10), bx(0.006, 0.15, 0.006, 0.066, 0.125, 0, 0x355a3a), bx(0.006, 0.15, 0.006, -0.066, 0.125, 0, 0x355a3a), tor(0.06, 0.004, 0, 0.25, 0, 0x8d9195)], glass: [glassOf(cy(0.052, 0.058, 0.13, 0, 0.125, 0, 0, 16))] }) },
        vase: { name: 'Old Vase', short: 'vase', cat: 'goods', color: 0x3d6f8e, hit: 1.0, breaks: 'shatter', brk: 3.5, build: () => ({ solid: [cy(0.04, 0.05, 0.02, 0, 0.01, 0, 0x2f566f, 18), sp(0.08, 0, 0.1, 0, 0x3d6f8e, 1, 1.05, 1, 18), cy(0.03, 0.045, 0.07, 0, 0.205, 0, 0x3d6f8e, 18), tor(0.032, 0.007, 0, 0.21, 0, 0xe8e2d4), cy(0.079, 0.079, 0.012, 0, 0.11, 0, 0xe8e2d4, 20)] }) },
        clock: { name: 'Mantel Clock', short: 'clock', cat: 'goods', color: 0x5e3a20, hit: 1.3, breaks: 'crack', brk: 5, build: () => ({ solid: [bx(0.26, 0.03, 0.1, 0, 0.015, 0, 0x4a2c17), bx(0.21, 0.17, 0.08, 0, 0.115, 0, 0x5e3a20), cy(0.105, 0.105, 0.08, 0, 0.19, 0, 0x5e3a20, 22, Math.PI / 2), cy(0.068, 0.068, 0.006, 0, 0.15, 0.042, 0xf3ecd8, 22, Math.PI / 2), bx(0.004, 0.05, 0.003, 0, 0.17, 0.047, 0x111111), bx(0.036, 0.004, 0.003, 0.016, 0.15, 0.047, 0x111111)] }) },
        radio: { name: 'Old Radio', short: 'radio', cat: 'goods', color: 0x7b4a2a, hit: 1.4, breaks: 'crack', brk: 6, build: () => ({ solid: [bx(0.28, 0.17, 0.12, 0, 0.088, 0, 0x7b4a2a), bx(0.13, 0.11, 0.004, -0.06, 0.095, 0.061, 0xcbb489), bx(0.09, 0.05, 0.004, 0.075, 0.12, 0.061, 0xf0e2b0), cy(0.014, 0.014, 0.014, 0.05, 0.055, 0.066, 0xe2cf9a, 12, Math.PI / 2), cy(0.014, 0.014, 0.014, 0.1, 0.055, 0.066, 0xe2cf9a, 12, Math.PI / 2)] }) },
        headphones: { name: 'Headphones', short: 'headphones', cat: 'goods', color: 0x202024, hit: 0.4, breaks: 'crack', brk: 8, build: () => ({ solid: [...[0, 1, 2, 3, 4, 5, 6].map((i) => { const a = Math.PI * i / 6; return bx(0.045, 0.014, 0.02, Math.cos(a) * 0.08, 0.05 + Math.sin(a) * 0.09, 0, 0x202024, 0, 0, a + Math.PI / 2); }), cy(0.036, 0.036, 0.03, 0.08, 0.038, 0, 0xb8bcc0, 16, 0, 0, Math.PI / 2), cy(0.036, 0.036, 0.03, -0.08, 0.038, 0, 0xb8bcc0, 16, 0, 0, Math.PI / 2)] }) },
        jam: { name: 'Jar of Jam', short: 'jam', cat: 'goods', color: 0x8e1d3a, hit: 0.9, breaks: 'shatter', brk: 4.5, build: () => ({ solid: [cy(0.034, 0.034, 0.075, 0, 0.04, 0, 0x8e1d3a, 16), cy(0.039, 0.039, 0.016, 0, 0.098, 0, 0xc9a94e, 16), bx(0.045, 0.034, 0.002, 0, 0.045, 0.0375, 0xf6f0df)], glass: [glassOf(cy(0.038, 0.038, 0.09, 0, 0.045, 0, 0, 16))] }) },
        snowglobe: { name: 'Ohio Snow Globe', short: 'snow globe', cat: 'goods', color: 0xb23b3b, hit: 0.9, breaks: 'shatter', brk: 4, build: () => ({ solid: [cy(0.045, 0.055, 0.035, 0, 0.0175, 0, 0xb23b3b, 18), sp(0.042, 0, 0.045, 0, 0xffffff, 1, 0.3, 1, 14), bx(0.022, 0.026, 0.02, -0.01, 0.066, 0, 0x9c3b2c), cy(0.0, 0.018, 0.045, 0.02, 0.075, 0.006, 0x2f6b3c, 8)], glass: [glassOf(sp(0.05, 0, 0.078, 0, 0, 1, 1, 1, 20))] }) },
        tackle: { name: 'Fishing Lure', short: 'lure', cat: 'goods', color: 0xe0522d, hit: 0.2, build: () => ({ solid: [bx(0.09, 0.002, 0.14, 0, 0.001, 0, 0xf2f2f2), sp(0.018, 0, 0.018, 0.01, 0xe0522d, 0.8, 0.8, 2.2, 10), sp(0.005, 0.012, 0.024, 0.036, 0x111111), tor(0.01, 0.0018, 0, 0.012, -0.036, 0x8d9195)] }) }
    };
};

/** What each kind of shop has on its shelves (OSM's shop= values): ids of THINGS and of drugs.js foods. */
export const STOCK = {
    general: ['jam', 'lf_chips', 'soda', 'candybar', 'candle', 'cap', 'tshirt', 'mug', 'lantern', 'tennis', 'snowglobe'],
    convenience: ['lf_chips', 'soda', 'energy', 'candybar', 'gummies', 'lf_cookie', 'cigarettes', 'lollipop', 'jam', 'cap', 'phone'],
    supermarket: ['lf_chips', 'soda', 'jam', 'candybar', 'gummies', 'icecream', 'burrito', 'nuggets', 'frozenpizza', 'lf_cookie', 'flowers', 'candle'],
    alcohol: ['beer', 'whiskey', 'vodka', 'wineGlass', 'pint', 'lf_chips'],
    hardware: ['hammer', 'wrench', 'screwdriver', 'drill', 'tape', 'pliers', 'paint', 'lantern', 'boots'],
    antiques: ['vase', 'clock', 'radio', 'lantern', 'record', 'teddy', 'wineGlass', 'mug', 'book', 'baseball'],
    clothes: ['tshirt', 'cap', 'boots', 'tshirt', 'cap'],
    gift: ['snowglobe', 'candle', 'teddy', 'mug', 'tshirt', 'vase', 'jam', 'flowers'],
    books: ['book', 'cookbook', 'book', 'mug', 'tablet'],
    florist: ['flowers', 'vase', 'candle', 'flowers', 'teddy'],
    bakery: ['lf_cookie', 'lf_sandwich', 'lf_coffee', 'lf_slice', 'jam', 'lf_cookie'],
    sports: ['basketball', 'football', 'soccer', 'baseball', 'tennis', 'volleyball', 'tackle', 'cap', 'boots', 'lantern'],
    music: ['record', 'headphones', 'record', 'radio', 'tshirt', 'record'],
    electronics: ['phone', 'laptop', 'tablet', 'headphones', 'controller', 'keyboard', 'radio'],
    toys: ['teddy', 'toyTruck', 'soccer', 'basketball', 'toyTruck', 'controller', 'snowglobe']
};
const SAME = {
    doityourself: 'hardware', trade: 'hardware', agrarian: 'hardware', paint: 'hardware', garden_centre: 'florist', second_hand: 'antiques', charity: 'antiques', art: 'antiques', furniture: 'antiques', shoes: 'clothes', fashion: 'clothes', boutique: 'clothes', department_store: 'gift',
    variety_store: 'general', gift: 'gift', jewelry: 'gift', craft: 'gift', wine: 'alcohol', beverages: 'alcohol', greengrocer: 'supermarket', deli: 'bakery', pastry: 'bakery', confectionery: 'convenience', kiosk: 'convenience', newsagent: 'books', stationery: 'books',
    outdoor: 'sports', bicycle: 'sports', fishing: 'sports', hunting: 'sports', musical_instrument: 'music', computer: 'electronics', video_games: 'electronics', mobile_phone: 'electronics', hifi: 'electronics', chemist: 'supermarket', car_parts: 'hardware', car: 'hardware', truck: 'hardware', junk_yard: 'hardware', motorcycle: 'hardware', pet: 'general', printing: 'books', frame: 'antiques', hearing_aids: 'electronics', swimming_pool: 'sports'
};
const SOME = ['general', 'gift', 'antiques', 'clothes', 'hardware', 'books', 'general'];
/** What a shop of this kind sells (its shop= tag; a shop the map only calls retail is one of a few, by its seed). */
export function shopGoods(shop, seed = 0) { return STOCK[shop] || STOCK[SAME[shop]] || STOCK[SOME[Math.abs(seed | 0) % SOME.length]]; }

export const PRICES = {
    book: 9, cookbook: 14, record: 22, teddy: 18, toyTruck: 12, candle: 11, flowers: 16, tshirt: 20, cap: 17, boots: 85, paint: 24, lantern: 28, vase: 45, clock: 120, radio: 60, headphones: 49, jam: 6, snowglobe: 13, tackle: 5,
    hammer: 18, wrench: 14, screwdriver: 8, drill: 79, tape: 10, pliers: 12, pint: 6, wineGlass: 8, waterGlass: 4, mug: 9,
    basketball: 25, soccer: 22, football: 24, baseball: 7, tennis: 3, volleyball: 20, phone: 299, laptop: 649, tablet: 329, controller: 55, keyboard: 45,
    lf_chips: 3, lf_cookie: 2, lf_sandwich: 7, lf_coffee: 3, lf_iced: 5, lf_slice: 4, lf_burger: 9, lf_fries: 4, soda: 2, energy: 4, candybar: 2, gummies: 3, lollipop: 1, icecream: 6, burrito: 4, nuggets: 9, frozenpizza: 8,
    cigarettes: 9, beer: 3, whiskey: 28, vodka: 22
};

/** What you can order at a counter, by what the place is. */
export const MENUS = {
    bar: ['beer', 'whiskey', 'vodka', 'lf_chips', 'soda'],
    restaurant: ['lf_burger', 'lf_fries', 'lf_sandwich', 'lf_slice', 'soda', 'lf_coffee'],
    cafe: ['lf_coffee', 'lf_iced', 'lf_cookie', 'lf_sandwich'],
    ice_cream: ['icecream', 'lollipop', 'lf_cookie', 'soda']
};
export const MENU_PRICES = { beer: 5, whiskey: 7, vodka: 8, icecream: 5 };
export const menuPrice = (id) => MENU_PRICES[id] || PRICES[id] || 5;
