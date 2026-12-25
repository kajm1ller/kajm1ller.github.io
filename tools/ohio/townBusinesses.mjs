/**
 * tools/ohio/townBusinesses.mjs
 *
 * Shops, bars and places to eat for towns that have few or none on the map (OSM lists hardly any of a village's): made-up
 * ones, in real buildings downtown, among the bars and along the shopping streets. Used by buildOhioTowns.mjs; the names
 * are invented and mean no real business.
 */
const hash = (n, salt) => { let h = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 0x632be5ab, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15; return (h >>> 0) / 4294967296; };
const LAST = ['Weaver', 'Kessler', 'Hoffman', 'Baird', 'Lindqvist', 'Moyer', 'Tackett', 'Schroeder', 'Dugan', 'Yost', 'Harmon', 'Pruitt', 'Gable', 'Stover', 'Mabry', 'Ruhl', 'Colley', 'Novak', 'Brandt', 'Fenwick', 'Ogle', 'Teagarden', 'Wirtz', 'Hazlett'];
const FIRST = ['Dottie', 'Earl', 'Marge', 'Junior', 'Lou', 'Peg', 'Hank', 'Sal', 'Bev', 'Gus', 'Rosie', 'Walt', 'Tillie', 'Red', 'Norm', 'Fern'];
/** kind: [tag, value, weight, name patterns]. {L} a surname, {F} a first name, {T} the town. */
export const KINDS = {
    bar: [
        ['amenity', 'bar', 3, ['The Rusty Nail', 'The Corner Tap', '{F}\'s Place', 'The Tin Rooster', 'The Lucky Horseshoe', 'Last Call Lounge', 'The Broken Spoke', '{L}\'s Tavern', 'The Blue Heron Bar', 'The Whistle Stop', 'The Back Forty', '{T} Taproom']],
        ['amenity', 'pub', 2, ['The Brass Lantern', 'The Old Mill Pub', '{L} & Sons Pub', 'The Copper Kettle Pub', 'The Buckeye Inn', 'The Plow & Anchor', 'The Three Crows']],
        ['amenity', 'nightclub', 0.5, ['Neon Moon', 'The Silo', 'Club Meridian', 'The Boiler Room']]
    ],
    food: [
        ['amenity', 'restaurant', 3, ['{F}\'s Diner', '{T} Family Restaurant', 'The Skillet', '{L}\'s Kitchen', 'The Blue Plate', 'Main Street Grill', 'Papa {L}\'s Pizza', 'The Fish Fry']],
        ['amenity', 'cafe', 1.4, ['The Daily Grind', 'Second Cup', '{F}\'s Coffee', 'The Morning Table', 'Steam & Bean']],
        ['amenity', 'ice_cream', 0.6, ['The Frosty Cow', 'Sweet {F}\'s', 'Scoops on Main']]
    ],
    shop: [
        ['shop', 'convenience', 2, ['{T} General Store', 'Quick Corner', '{L}\'s Market', 'The Stop & Go']],
        ['shop', 'hardware', 1.6, ['{L} Hardware', '{T} Hardware & Feed', 'Nuts & Bolts']],
        ['shop', 'antiques', 1.6, ['{T} Antiques', 'Yesterday\'s Treasures', 'The Dusty Attic', '{L}\'s Antiques']],
        ['shop', 'clothes', 1.4, ['{F}\'s Closet', '{L}\'s Clothing', 'Thread & Button', 'The Denim Barn']],
        ['shop', 'gift', 1.2, ['The Gift Horse', '{T} Gifts', 'Little Things']],
        ['shop', 'books', 1, ['The Dog-Eared Page', '{T} Books', 'Second Story Books']],
        ['shop', 'florist', 0.9, ['{F}\'s Flowers', 'Petal & Stem', '{T} Floral']],
        ['shop', 'bakery', 1, ['{L}\'s Bakery', 'Rise & Shine Bakery', 'The Flour Sack']],
        ['shop', 'sports', 0.9, ['{T} Sporting Goods', 'Bait & Tackle', 'Home Team Sports']],
        ['shop', 'music', 0.7, ['Vinyl Resting Place', '{L} Music', 'B-Side Records']],
        ['shop', 'electronics', 0.8, ['{L} Electronics', 'Fix-It Phones', 'The Loose Wire']],
        ['shop', 'toys', 0.7, ['The Toy Box', '{F}\'s Toys', 'Marbles & Kites']]
    ]
};
/** How many of each a town of `pop` should have. */
export function quota(pop) {
    const s = Math.sqrt(Math.max(0, pop));
    return { bar: Math.min(12, 1 + Math.floor(s / 45)), food: Math.min(12, 1 + Math.floor(s / 40)), shop: Math.min(24, (pop < 250 ? 1 : 3) + Math.floor(s / 22)) };
}
/** What kind a real record already is, or null. */
export function kindOf(r) {
    if (/^(bar|pub|nightclub|biergarten)$/.test(r.amenity || '')) return 'bar';
    if (/^(restaurant|cafe|ice_cream|fast_food)$/.test(r.amenity || '')) return 'food';
    return r.shop ? 'shop' : null;
}
/** A building that could be one: { ok, score } (higher first). */
export function fits(r, area) {
    if (r.nm || r.amenity || r.shop || r.office || r.tourism || area < 85 || area > 900) return -1;
    const bt = r.bt || '';
    if (/^(retail|commercial)$/.test(bt)) return 3;
    if (bt && bt !== 'yes') return -1;
    return area > 130 && area < 600 ? 1 : 0.4;
}
/**
 * Businesses for one town. have: { bar, food, shop } counts it already has; spots: [{ id, region, score, near (m from
 * downtown's middle) }] buildings that fit. Returns { id: [tag, value, name] }.
 */
export function fill(town, have, spots) {
    const want = quota(town.pop), out = {}, used = new Set(), names = new Set();
    const REG = { bar: [1, 0], food: [0, 1, 4], shop: [0, 4] };
    let n = 0;
    for (const kind of ['bar', 'shop', 'food']) {
        let need = want[kind] - have[kind];
        if (need <= 0) continue;
        const list = spots.filter((s) => REG[kind].includes(s.region)).map((s) => ({ s, v: s.score * 2 - s.near / 400 - REG[kind].indexOf(s.region) * 1.5 + hash(s.h, 5) * 0.6 })).sort((a, b) => b.v - a.v);
        for (const { s } of list) {
            if (need <= 0) break;
            if (used.has(s.id)) continue;
            const opts = KINDS[kind], tot = opts.reduce((a, o) => a + o[2], 0);
            let u = hash(s.h, 11 + n) * tot, k = opts[0];
            for (const o of opts) { if ((u -= o[2]) < 0) { k = o; break; } }
            let name = '';
            for (let t = 0; t < 12; t++) {
                name = k[3][Math.floor(hash(s.h, 23 + n + t) * k[3].length)].replace('{L}', LAST[Math.floor(hash(s.h, 31 + t) * LAST.length)]).replace('{F}', FIRST[Math.floor(hash(s.h, 37 + t) * FIRST.length)]).replace('{T}', town.name);
                if (!names.has(name)) break;
            }
            if (names.has(name)) continue;
            names.add(name); used.add(s.id);
            out[s.id] = [k[0], k[1], name];
            need--; n++;
        }
    }
    return out;
}
