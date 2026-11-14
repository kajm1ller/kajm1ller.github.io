/**
 * js/game/fishSpecies.js
 *
 * The 2000 kinds of fish there are to catch (fishing.js), made deterministically from ~35 real freshwater families
 * (bass, sunfish, catfish, carp, pike, trout, gar, sturgeon...): every species has its family's build (body depth,
 * tail, fins, mouth, whiskers / snout) and its own name, colours and pattern, size range (cm) and weight (the
 * family's length-weight law), the depth and time of day it bites, the baits it takes, how it fights (strength,
 * stamina, style: runner / diver / jumper / stubborn / thrasher), how rare it is and what it's worth.
 *
 *   FISH            the 2000 species (index = id)
 *   pondPool(key)   the species living in one water body (so different ponds hold different fish)
 *   pickBite(...)   which fish takes the bait, given the pool, bait, depth and hour
 *   rollCatch(sp)   a caught fish's length / weight / value
 *   drawFish(g, sp, x, y, w)   paints a species side-on into a 2D canvas context
 * No three.js; tested in test/unit/fishSpecies.test.js.
 */

export const FISH_COUNT = 2000;
export const BAITS = Object.freeze(['worm', 'minnow', 'lure', 'corn', 'fly', 'stinkbait']);
export const BAIT_NAMES = Object.freeze({ worm: 'Nightcrawler', minnow: 'Live minnow', lure: 'Spinner lure', corn: 'Sweet corn', fly: 'Dry fly', stinkbait: 'Stinkbait' });
export const RARITIES = Object.freeze([
    { id: 'common', name: 'Common', color: '#c9d1d9', weight: 1, value: 1 },
    { id: 'uncommon', name: 'Uncommon', color: '#5fd068', weight: 0.42, value: 2.2 },
    { id: 'rare', name: 'Rare', color: '#4aa3ff', weight: 0.14, value: 5 },
    { id: 'epic', name: 'Epic', color: '#b46cff', weight: 0.045, value: 14 },
    { id: 'legendary', name: 'Legendary', color: '#ffb02e', weight: 0.012, value: 45 }
]);
export const TIMES = Object.freeze(['any', 'day', 'dawn', 'dusk', 'night']);

// ---- families: build, size (cm), weight law (g = a * cm^b), habitat, baits, fight ----
// shape: h = body depth / length, tail: fork|round|square|lunate|eel|heterocercal, dorsal: spiny|soft|long|back|none
const FAMILIES = [
    { id: 'bass', base: ['Bass'], h: 0.3, tail: 'square', dorsal: 'spiny', mouth: 1.3, size: [20, 68], a: 0.012, b: 3.05, depth: [0.6, 3], time: 'dawn', baits: ['lure', 'minnow'], fight: [0.65, 0.6, 'jumper'], hues: [80, 110] },
    { id: 'sunfish', base: ['Sunfish', 'Bluegill', 'Pumpkinseed', 'Redear'], h: 0.55, tail: 'square', dorsal: 'spiny', mouth: 0.6, size: [8, 28], a: 0.028, b: 3.1, depth: [0.4, 2], time: 'day', baits: ['worm', 'fly'], fight: [0.3, 0.4, 'thrasher'], hues: [30, 200] },
    { id: 'crappie', base: ['Crappie'], h: 0.45, tail: 'fork', dorsal: 'spiny', mouth: 1, size: [14, 42], a: 0.011, b: 3.15, depth: [1, 4], time: 'dusk', baits: ['minnow', 'lure'], fight: [0.35, 0.4, 'runner'], hues: [60, 90] },
    { id: 'perch', base: ['Perch'], h: 0.28, tail: 'fork', dorsal: 'spiny', mouth: 0.9, size: [12, 40], a: 0.009, b: 3.15, depth: [1, 4.5], time: 'day', baits: ['worm', 'minnow'], fight: [0.35, 0.45, 'runner'], hues: [45, 75], pattern: 'bars' },
    { id: 'walleye', base: ['Walleye', 'Sauger'], h: 0.22, tail: 'fork', dorsal: 'spiny', mouth: 1.1, size: [30, 80], a: 0.007, b: 3.1, depth: [2, 4.5], time: 'night', baits: ['minnow', 'lure'], fight: [0.55, 0.6, 'diver'], hues: [40, 60] },
    { id: 'pike', base: ['Pike', 'Pickerel'], h: 0.16, tail: 'fork', dorsal: 'back', mouth: 1.5, snout: 0.5, size: [40, 120], a: 0.004, b: 3.1, depth: [0.6, 3], time: 'day', baits: ['lure', 'minnow'], fight: [0.8, 0.55, 'runner'], hues: [85, 120], pattern: 'spots' },
    { id: 'musky', base: ['Muskellunge', 'Musky'], h: 0.17, tail: 'fork', dorsal: 'back', mouth: 1.5, snout: 0.5, size: [70, 150], a: 0.0035, b: 3.15, depth: [1.5, 4.5], time: 'dusk', baits: ['lure'], fight: [0.95, 0.85, 'jumper'], hues: [60, 100], pattern: 'bars', rare: 2 },
    { id: 'catfish', base: ['Catfish'], h: 0.2, tail: 'fork', dorsal: 'soft', mouth: 1.2, whiskers: 1, scaleless: 1, size: [30, 130], a: 0.0075, b: 3.1, depth: [1.5, 4.5], time: 'night', baits: ['stinkbait', 'worm'], fight: [0.75, 0.8, 'stubborn'], hues: [200, 230] },
    { id: 'bullhead', base: ['Bullhead'], h: 0.24, tail: 'square', dorsal: 'soft', mouth: 1, whiskers: 1, scaleless: 1, size: [15, 45], a: 0.012, b: 3.05, depth: [0.8, 3], time: 'night', baits: ['stinkbait', 'worm'], fight: [0.4, 0.55, 'stubborn'], hues: [30, 50] },
    { id: 'carp', base: ['Carp'], h: 0.32, tail: 'fork', dorsal: 'long', mouth: 0.6, whiskers: 0.4, size: [30, 100], a: 0.018, b: 3.0, depth: [0.8, 3.5], time: 'day', baits: ['corn', 'worm'], fight: [0.8, 0.9, 'stubborn'], hues: [35, 50], pattern: 'scales' },
    { id: 'koi', base: ['Koi'], h: 0.3, tail: 'fork', dorsal: 'long', mouth: 0.6, whiskers: 0.4, size: [30, 90], a: 0.017, b: 3.0, depth: [0.5, 2.5], time: 'day', baits: ['corn'], fight: [0.6, 0.7, 'stubborn'], hues: [0, 40], pattern: 'calico', rare: 2.5 },
    { id: 'goldfish', base: ['Goldfish'], h: 0.4, tail: 'fork', dorsal: 'long', mouth: 0.5, size: [10, 40], a: 0.022, b: 3.0, depth: [0.4, 2], time: 'day', baits: ['corn', 'worm'], fight: [0.25, 0.35, 'thrasher'], hues: [20, 40], rare: 1.5 },
    { id: 'buffalo', base: ['Buffalo'], h: 0.36, tail: 'fork', dorsal: 'long', mouth: 0.5, size: [40, 110], a: 0.014, b: 3.05, depth: [1.5, 4], time: 'day', baits: ['corn', 'worm'], fight: [0.75, 0.85, 'stubborn'], hues: [30, 45] },
    { id: 'sucker', base: ['Sucker', 'Redhorse'], h: 0.22, tail: 'fork', dorsal: 'soft', mouth: 0.4, size: [25, 70], a: 0.01, b: 3.05, depth: [0.6, 3], time: 'day', baits: ['worm', 'corn'], fight: [0.45, 0.6, 'stubborn'], hues: [20, 45] },
    { id: 'drum', base: ['Drum', 'Sheepshead'], h: 0.32, tail: 'round', dorsal: 'spiny', mouth: 0.7, size: [25, 80], a: 0.012, b: 3.05, depth: [1.5, 4.5], time: 'any', baits: ['worm', 'minnow'], fight: [0.6, 0.65, 'diver'], hues: [200, 220] },
    { id: 'gar', base: ['Gar'], h: 0.1, tail: 'round', dorsal: 'back', mouth: 2, snout: 1.6, size: [50, 160], a: 0.002, b: 3.1, depth: [0.4, 2.5], time: 'day', baits: ['minnow', 'lure'], fight: [0.7, 0.6, 'jumper'], hues: [70, 100], pattern: 'spots', rare: 1.5 },
    { id: 'bowfin', base: ['Bowfin', 'Dogfish'], h: 0.2, tail: 'round', dorsal: 'long', mouth: 1.2, size: [35, 90], a: 0.009, b: 3.05, depth: [0.6, 2.5], time: 'dusk', baits: ['minnow', 'stinkbait'], fight: [0.85, 0.75, 'thrasher'], hues: [80, 110], rare: 1.5 },
    { id: 'trout', base: ['Trout'], h: 0.24, tail: 'square', dorsal: 'soft', mouth: 1, adipose: 1, size: [20, 75], a: 0.01, b: 3.05, depth: [0.6, 3], time: 'dawn', baits: ['fly', 'worm'], fight: [0.6, 0.6, 'jumper'], hues: [80, 140], pattern: 'spots' },
    { id: 'salmon', base: ['Salmon'], h: 0.25, tail: 'fork', dorsal: 'soft', mouth: 1.1, adipose: 1, size: [45, 110], a: 0.009, b: 3.05, depth: [1.5, 4.5], time: 'dawn', baits: ['lure', 'fly'], fight: [0.85, 0.8, 'jumper'], hues: [0, 20], rare: 2 },
    { id: 'char', base: ['Char', 'Brook Trout'], h: 0.25, tail: 'square', dorsal: 'soft', mouth: 1, adipose: 1, size: [20, 70], a: 0.01, b: 3.05, depth: [1, 4], time: 'dawn', baits: ['fly', 'lure'], fight: [0.6, 0.6, 'runner'], hues: [100, 160], pattern: 'speckles', rare: 1.3 },
    { id: 'shad', base: ['Shad', 'Herring', 'Alewife'], h: 0.3, tail: 'fork', dorsal: 'soft', mouth: 0.6, size: [10, 45], a: 0.01, b: 3.0, depth: [0.6, 3], time: 'day', baits: ['fly', 'lure'], fight: [0.35, 0.35, 'runner'], hues: [190, 215] },
    { id: 'minnow', base: ['Minnow', 'Shiner', 'Chub', 'Dace'], h: 0.24, tail: 'fork', dorsal: 'soft', mouth: 0.5, size: [4, 22], a: 0.011, b: 3.0, depth: [0.3, 2], time: 'any', baits: ['worm', 'fly', 'corn'], fight: [0.15, 0.2, 'runner'], hues: [0, 360] },
    { id: 'darter', base: ['Darter', 'Logperch'], h: 0.2, tail: 'square', dorsal: 'spiny', mouth: 0.5, size: [4, 14], a: 0.01, b: 3.0, depth: [0.3, 1.5], time: 'day', baits: ['worm', 'fly'], fight: [0.12, 0.2, 'thrasher'], hues: [0, 360], pattern: 'bars' },
    { id: 'sculpin', base: ['Sculpin', 'Madtom'], h: 0.22, tail: 'round', dorsal: 'spiny', mouth: 1.2, size: [5, 18], a: 0.013, b: 3.0, depth: [0.5, 3], time: 'night', baits: ['worm'], fight: [0.15, 0.25, 'stubborn'], hues: [25, 45], pattern: 'blotches' },
    { id: 'eel', base: ['Eel'], h: 0.06, tail: 'eel', dorsal: 'long', mouth: 0.8, scaleless: 1, size: [40, 120], a: 0.0011, b: 3.1, depth: [1.5, 4.5], time: 'night', baits: ['worm', 'stinkbait'], fight: [0.7, 0.75, 'thrasher'], hues: [40, 80], rare: 1.6 },
    { id: 'burbot', base: ['Burbot', 'Lawyer'], h: 0.14, tail: 'round', dorsal: 'long', mouth: 1, whiskers: 0.5, scaleless: 1, size: [30, 85], a: 0.004, b: 3.1, depth: [2.5, 4.5], time: 'night', baits: ['minnow', 'stinkbait'], fight: [0.55, 0.6, 'diver'], hues: [40, 70], pattern: 'blotches', rare: 1.6 },
    { id: 'sturgeon', base: ['Sturgeon'], h: 0.13, tail: 'heterocercal', dorsal: 'back', mouth: 0.5, snout: 0.9, whiskers: 0.8, scutes: 1, size: [80, 220], a: 0.003, b: 3.15, depth: [3, 4.5], time: 'any', baits: ['worm', 'stinkbait'], fight: [1, 1, 'diver'], hues: [190, 220], rare: 4 },
    { id: 'paddlefish', base: ['Paddlefish', 'Spoonbill'], h: 0.16, tail: 'heterocercal', dorsal: 'back', mouth: 1, snout: 2.2, paddle: 1, scaleless: 1, size: [70, 180], a: 0.003, b: 3.15, depth: [2.5, 4.5], time: 'any', baits: ['lure'], fight: [0.95, 0.95, 'runner'], hues: [200, 220], rare: 4 },
    { id: 'goby', base: ['Goby'], h: 0.2, tail: 'round', dorsal: 'spiny', mouth: 0.8, size: [5, 20], a: 0.012, b: 3.0, depth: [0.5, 3], time: 'any', baits: ['worm'], fight: [0.15, 0.25, 'stubborn'], hues: [30, 60], pattern: 'blotches' },
    { id: 'tilapia', base: ['Tilapia', 'Cichlid'], h: 0.45, tail: 'square', dorsal: 'spiny', mouth: 0.7, size: [12, 45], a: 0.022, b: 3.05, depth: [0.5, 2.5], time: 'day', baits: ['corn', 'worm'], fight: [0.4, 0.45, 'thrasher'], hues: [180, 330], rare: 1.3 },
    { id: 'mooneye', base: ['Mooneye', 'Goldeye'], h: 0.3, tail: 'fork', dorsal: 'soft', mouth: 0.8, bigEye: 1, size: [20, 45], a: 0.01, b: 3.0, depth: [1, 4], time: 'dusk', baits: ['fly', 'minnow'], fight: [0.45, 0.4, 'jumper'], hues: [200, 50], rare: 1.3 },
    { id: 'whitefish', base: ['Whitefish', 'Cisco'], h: 0.26, tail: 'fork', dorsal: 'soft', mouth: 0.5, adipose: 1, size: [25, 65], a: 0.009, b: 3.05, depth: [2.5, 4.5], time: 'day', baits: ['fly', 'worm'], fight: [0.45, 0.5, 'runner'], hues: [190, 215] },
    { id: 'bowtie', base: ['Tetra', 'Danio'], h: 0.34, tail: 'fork', dorsal: 'soft', mouth: 0.4, size: [3, 10], a: 0.015, b: 3.0, depth: [0.3, 1.2], time: 'day', baits: ['fly'], fight: [0.1, 0.15, 'runner'], hues: [0, 360], pattern: 'stripes', rare: 2 },
    { id: 'arowana', base: ['Arowana', 'Bonytongue'], h: 0.2, tail: 'round', dorsal: 'back', mouth: 1.4, whiskers: 0.3, size: [40, 100], a: 0.006, b: 3.05, depth: [0.4, 1.5], time: 'dusk', baits: ['lure', 'minnow'], fight: [0.8, 0.7, 'jumper'], hues: [0, 50], pattern: 'scales', rare: 4 }
];

// ---- names ----
const COLOR_WORDS = ['Golden', 'Silver', 'Bronze', 'Copper', 'Ruby', 'Emerald', 'Sapphire', 'Obsidian', 'Ivory', 'Amber', 'Jade', 'Crimson', 'Azure', 'Olive', 'Slate', 'Rusty', 'Dusky', 'Pale', 'Ghost', 'Ink', 'Rose', 'Violet', 'Lemon', 'Smoky', 'Pearl', 'Iron', 'Ember', 'Frost', 'Mossy', 'Tawny', 'Cobalt', 'Marbled', 'Painted', 'Speckled', 'Spotted', 'Banded', 'Striped', 'Freckled', 'Mottled', 'Blotched', 'Barred', 'Flame', 'Sunset', 'Midnight', 'Dawn'];
const PLACE_WORDS = ['Maumee', 'Portage', 'Wood County', 'Black Swamp', 'Erie', 'Sandusky', 'Wintergarden', 'Slippery Elm', 'Poe Ditch', 'Falcon', 'Toledo', 'Perrysburg', 'Haskins', 'Tontogany', 'Weston', 'Bradner', 'Pemberville', 'Grand Rapids', 'Otsego', 'Napoleon', 'Findlay', 'Fostoria', 'Rossford', 'Walbridge', 'Luckey', 'Cygnet', 'Rudolph', 'Custar', 'Jerry City', 'Wayne', 'Kelleys Island', 'Put-in-Bay', 'Oak Openings', 'Mud Creek', 'Beaver Creek', 'Toussaint', 'Ottawa', 'Huron', 'Vermilion', 'Auglaize'];
const TRAIT_WORDS = ['Lesser', 'Greater', 'Northern', 'Southern', 'Eastern', 'Western', 'Pygmy', 'Dwarf', 'Giant', 'Longjaw', 'Bigmouth', 'Smallmouth', 'Hooknose', 'Razorback', 'Humpback', 'Bigeye', 'Bluntnose', 'Longear', 'Shortfin', 'Longfin', 'Whiskered', 'Thicklip', 'Spinyback', 'Flathead', 'Roundnose', 'Sharpnose', 'Leopard', 'Tiger', 'Zebra', 'Bandit', 'Thunder', 'Phantom', 'Swamp', 'River', 'Creek', 'Pond', 'Quarry', 'Mud', 'Reed', 'Lily', 'Cave', 'Ditch', 'Culvert', 'Rapids', 'Backwater'];
const LEGEND_WORDS = ['Ancient', 'Royal', 'Emperor', 'King', 'Queen', 'Celestial', 'Mythic', 'Prismatic', 'Spectral', 'Eternal', 'Leviathan', 'Elder', 'Sovereign', 'Titan', 'Primeval'];

function rng(seed) {
    let s = (seed * 2654435761 + 12345) >>> 0 || 1;
    return () => {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];
const hsl = (h, s, l) => `hsl(${Math.round(((h % 360) + 360) % 360)}, ${Math.round(s)}%, ${Math.round(l)}%)`;

const PATTERNS = ['none', 'spots', 'stripes', 'bars', 'blotches', 'speckles', 'gradient', 'scales'];
const STYLES = ['runner', 'diver', 'jumper', 'stubborn', 'thrasher'];

function makeSpecies(id, used) {
    const r = rng(id * 7919 + 17);
    // rarer species are fewer: tier from a roll weighted to the family's own rarity
    const fam = FAMILIES[Math.floor(r() * FAMILIES.length)];
    let roll = r() / (fam.rare || 1);
    const tier = roll < 0.012 ? 4 : roll < 0.06 ? 3 : roll < 0.19 ? 2 : roll < 0.47 ? 1 : 0;
    const base = pick(r, fam.base);
    // a unique name
    let name = '';
    for (let tries = 0; tries < 40; tries++) {
        const kind = r();
        if (tier === 4) name = `${pick(r, LEGEND_WORDS)} ${pick(r, COLOR_WORDS)} ${base}`;
        else if (kind < 0.35) name = `${pick(r, COLOR_WORDS)} ${base}`;
        else if (kind < 0.6) name = `${pick(r, TRAIT_WORDS)} ${base}`;
        else if (kind < 0.8) name = `${pick(r, COLOR_WORDS)} ${pick(r, TRAIT_WORDS)} ${base}`;
        else name = `${pick(r, PLACE_WORDS)} ${pick(r, r() < 0.5 ? COLOR_WORDS : TRAIT_WORDS)} ${base}`;
        if (!used.has(name)) break;
    }
    if (used.has(name)) name = `${name} ${['II', 'III', 'IV', 'V', 'VI'][id % 5]}`;
    used.add(name);

    // looks: the family's hue range, the name's colour word nudging it
    const hueRange = fam.hues;
    let hue = hueRange[0] + r() * (((hueRange[1] - hueRange[0]) + 360) % 360 || 360);
    const colorHint = { Golden: 45, Silver: 210, Bronze: 30, Copper: 20, Ruby: 350, Emerald: 140, Sapphire: 220, Amber: 38, Jade: 150, Crimson: 355, Azure: 205, Olive: 75, Rose: 340, Violet: 275, Lemon: 55, Cobalt: 225, Flame: 15, Sunset: 25, Midnight: 235, Ember: 10, Frost: 195 };
    const word = name.split(' ').find((w) => colorHint[w] !== undefined);
    if (word) hue = colorHint[word] + (r() - 0.5) * 16;
    const sat = (word === 'Silver' || word === 'Ghost' || word === 'Pale' || word === 'Ivory' || word === 'Pearl' || word === 'Slate' || word === 'Iron' || word === 'Smoky') ? 8 + r() * 12 : 25 + r() * 45 + tier * 6;
    const light = word === 'Obsidian' || word === 'Midnight' || word === 'Ink' ? 14 + r() * 8 : word === 'Ghost' || word === 'Ivory' || word === 'Pearl' || word === 'Pale' ? 72 + r() * 12 : 30 + r() * 25;
    const patWords = { Spotted: 'spots', Speckled: 'speckles', Freckled: 'speckles', Striped: 'stripes', Banded: 'bars', Barred: 'bars', Mottled: 'blotches', Blotched: 'blotches', Marbled: 'blotches', Painted: 'calico', Leopard: 'spots', Tiger: 'bars', Zebra: 'stripes' };
    const pw = name.split(' ').find((w) => patWords[w]);
    const pattern = pw ? patWords[pw] : fam.pattern && r() < 0.65 ? fam.pattern : pick(r, PATTERNS);
    const look = {
        body: hsl(hue, sat, light),
        back: hsl(hue + (r() - 0.5) * 30, Math.min(90, sat + 10), Math.max(8, light - 14)),
        belly: hsl(hue + 20, sat * 0.4, Math.min(92, light + 32)),
        mark: hsl(hue + (r() < 0.3 ? 180 : (r() - 0.5) * 60), Math.min(95, sat + 20), r() < 0.5 ? Math.max(8, light - 22) : Math.min(90, light + 25)),
        fin: hsl(hue + (r() - 0.5) * 50, sat * (0.6 + r() * 0.6), Math.max(12, light - 6 + (r() - 0.5) * 20)),
        eye: r() < 0.15 ? hsl(r() * 360, 80, 50) : '#e8c34a',
        pattern,
        shine: tier >= 3 ? 1 : r() * 0.6
    };
    // size: the family's range scaled, the giants and pygmies by their names
    let sizeK = 0.7 + r() * 0.6;
    if (/Giant|Titan|Leviathan|Greater/.test(name)) sizeK *= 1.35;
    if (/Pygmy|Dwarf|Lesser/.test(name)) sizeK *= 0.6;
    if (tier === 4) sizeK *= 1.25;
    const minCm = Math.max(2, fam.size[0] * sizeK), maxCm = Math.max(minCm + 2, fam.size[1] * sizeK);
    const depth = [Math.max(0.3, fam.depth[0] + (r() - 0.5) * 0.6), Math.min(4.5, fam.depth[1] + (r() - 0.5) * 0.6)];
    if (depth[1] < depth[0] + 0.5) depth[1] = Math.min(4.5, depth[0] + 0.8);
    const time = r() < 0.6 ? fam.time : pick(r, TIMES);
    const baits = [...new Set([fam.baits[0], r() < 0.6 ? fam.baits[fam.baits.length - 1] : pick(r, BAITS)])];
    const strength = Math.min(1, fam.fight[0] * (0.8 + r() * 0.4) + tier * 0.05);
    const stamina = Math.min(1, fam.fight[1] * (0.8 + r() * 0.4) + tier * 0.06);
    const style = r() < 0.75 ? fam.fight[2] : pick(r, STYLES);
    const rar = RARITIES[tier];
    return {
        id, name, family: fam.id, familyName: fam.base[0], base,
        rarity: rar.id, tier,
        shape: { h: fam.h * (0.85 + r() * 0.3), tail: fam.tail, dorsal: fam.dorsal, mouth: fam.mouth, snout: fam.snout || 0, whiskers: fam.whiskers || 0, adipose: fam.adipose || 0, scutes: fam.scutes || 0, paddle: fam.paddle || 0, bigEye: fam.bigEye || 0, scaleless: fam.scaleless || 0 },
        look,
        cm: [Math.round(minCm * 10) / 10, Math.round(maxCm * 10) / 10],
        wa: fam.a, wb: fam.b,
        depth, time, baits,
        fight: { strength, stamina, style },
        // price per kg, more for the rare ones
        pricePerKg: Math.round((3 + r() * 4) * rar.value * 100) / 100,
        minPrice: Math.round((1 + tier * 4) * rar.value)
    };
}

/** The 2000 species, id = index. */
export const FISH = (() => {
    const used = new Set();
    const list = [];
    for (let i = 0; i < FISH_COUNT; i++) list.push(makeSpecies(i, used));
    return Object.freeze(list);
})();

/**
 * The species living in one water body (key: any stable number for the body, e.g. its first cell): ~110 of them,
 * mostly common, a few rare, and a legendary or two in the bigger waters.
 */
const _pools = new Map();
export function pondPool(key, size = 110) {
    const k = `${key}|${size}`;
    if (_pools.has(k)) return _pools.get(k);
    const r = rng(Math.abs(Math.floor(key)) * 31 + 7);
    const pool = new Set();
    const byTier = [[], [], [], [], []];
    for (const f of FISH) byTier[f.tier].push(f.id);
    const want = [Math.round(size * 0.5), Math.round(size * 0.28), Math.round(size * 0.14), Math.round(size * 0.06), Math.max(1, Math.round(size * 0.02))];
    for (let t = 0; t < 5; t++) {
        for (let i = 0; i < want[t] && pool.size < size + 5; i++) pool.add(byTier[t][Math.floor(r() * byTier[t].length)]);
    }
    const out = [...pool];
    _pools.set(k, out);
    return out;
}

/** 'day' | 'dawn' | 'dusk' | 'night' for an hour 0..24 */
export function timeOfDay(hour) {
    const h = ((hour % 24) + 24) % 24;
    if (h >= 5 && h < 8) return 'dawn';
    if (h >= 8 && h < 18) return 'day';
    if (h >= 18 && h < 21) return 'dusk';
    return 'night';
}

/** How much a species wants to bite here and now (0 none .. ~1). */
export function biteWeight(sp, bait, depth, hour) {
    const rar = RARITIES[sp.tier].weight;
    const baitK = sp.baits.includes(bait) ? 1 : 0.12;
    const t = timeOfDay(hour);
    const timeK = sp.time === 'any' || sp.time === t ? 1 : (sp.time === 'night' && t !== 'night') || (t === 'night' && sp.time !== 'night') ? 0.15 : 0.45;
    const depthK = depth >= sp.depth[0] && depth <= sp.depth[1] ? 1 : Math.max(0.05, 1 - Math.min(Math.abs(depth - sp.depth[0]), Math.abs(depth - sp.depth[1])) * 0.9);
    return rar * baitK * timeK * depthK;
}

/** Which species takes the bait (null: nothing bites). `rand` 0..1. */
export function pickBite(pool, bait, depth, hour, rand = Math.random) {
    let total = 0;
    const w = pool.map((id) => { const x = biteWeight(FISH[id], bait, depth, hour); total += x; return x; });
    if (!(total > 0)) return null;
    let x = rand() * total;
    for (let i = 0; i < pool.length; i++) { x -= w[i]; if (x <= 0) return FISH[pool[i]]; }
    return FISH[pool[pool.length - 1]];
}

/** A caught one's measurements: { cm, kg, value }, bigger ones rarer (skewed towards the small end). */
export function rollCatch(sp, rand = Math.random) {
    const u = Math.pow(rand(), 1.8);
    const cm = sp.cm[0] + (sp.cm[1] - sp.cm[0]) * u;
    const kg = Math.max(0.002, sp.wa * Math.pow(cm, sp.wb) / 1000 * (0.9 + rand() * 0.2));
    const value = Math.max(sp.minPrice, Math.round(kg * sp.pricePerKg * 100) / 100);
    return { cm: Math.round(cm * 10) / 10, kg: Math.round(kg * 1000) / 1000, value: Math.round(value * 100) / 100 };
}

/**
 * Paints species `sp` side-on, nose to the left... no, nose to the right, into 2D context `g`: the body (`w` px long,
 * centred on x, y), tail, fins, pattern, eye, and the family's extras (whiskers, a gar's snout, a paddle, scutes).
 * `silhouette` draws it flat dark (a fish not caught yet).
 */
export function drawFish(g, sp, x, y, w, silhouette = false) {
    const S = sp.shape, L = sp.look;
    const len = w * (S.snout ? 0.86 : 0.8);
    const h = Math.max(w * 0.05, len * S.h);
    const x0 = x - w / 2 + (S.tail === 'eel' ? 0 : w * 0.16), x1 = x0 + len;
    g.save();
    const dark = '#1b2027';
    const fill = (c) => { g.fillStyle = silhouette ? dark : c; };
    // tail
    const tx = x0, ty = y;
    fill(L.fin);
    g.beginPath();
    const th = h * 0.9;
    switch (S.tail) {
        case 'fork': g.moveTo(tx + h * 0.15, ty); g.lineTo(tx - w * 0.14, ty - th * 0.7); g.lineTo(tx - w * 0.07, ty); g.lineTo(tx - w * 0.14, ty + th * 0.7); break;
        case 'lunate': g.moveTo(tx + h * 0.1, ty); g.quadraticCurveTo(tx - w * 0.2, ty - th, tx - w * 0.12, ty); g.quadraticCurveTo(tx - w * 0.2, ty + th, tx + h * 0.1, ty); break;
        case 'round': g.ellipse(tx - w * 0.05, ty, w * 0.09, th * 0.55, 0, 0, Math.PI * 2); break;
        case 'heterocercal': g.moveTo(tx + h * 0.1, ty); g.lineTo(tx - w * 0.16, ty - th * 0.9); g.lineTo(tx - w * 0.05, ty + th * 0.25); break;
        case 'eel': break;
        default: g.moveTo(tx + h * 0.15, ty); g.lineTo(tx - w * 0.12, ty - th * 0.6); g.lineTo(tx - w * 0.12, ty + th * 0.6);
    }
    g.closePath();
    g.fill();
    // dorsal and anal fins
    g.beginPath();
    const dx0 = x0 + len * (S.dorsal === 'long' ? 0.18 : S.dorsal === 'back' ? 0.18 : 0.35), dx1 = x0 + len * (S.dorsal === 'long' ? 0.82 : S.dorsal === 'back' ? 0.32 : 0.75);
    if (S.dorsal !== 'none') {
        g.moveTo(dx0, y - h * 0.42);
        g.quadraticCurveTo((dx0 + dx1) / 2, y - h * (S.dorsal === 'spiny' ? 1.05 : 0.85), dx1, y - h * 0.4);
        g.closePath();
        g.fill();
    }
    g.beginPath();
    g.moveTo(x0 + len * 0.22, y + h * 0.4);
    g.quadraticCurveTo(x0 + len * 0.3, y + h * 0.75, x0 + len * 0.42, y + h * 0.38);
    g.fill();
    if (S.adipose) { g.beginPath(); g.ellipse(x0 + len * 0.18, y - h * 0.45, len * 0.03, h * 0.12, 0, 0, Math.PI * 2); g.fill(); }
    // body: a teardrop, deepest a third of the way back from the head
    g.beginPath();
    g.moveTo(x0, y);
    g.bezierCurveTo(x0 + len * 0.25, y - h * 0.62, x0 + len * 0.72, y - h * 0.62, x1, y - h * 0.05);
    g.bezierCurveTo(x0 + len * 0.72, y + h * 0.62, x0 + len * 0.25, y + h * 0.62, x0, y);
    g.closePath();
    if (silhouette) { fill(dark); g.fill(); g.restore(); return; }
    const grd = g.createLinearGradient(0, y - h / 2, 0, y + h / 2);
    grd.addColorStop(0, L.back);
    grd.addColorStop(0.45, L.body);
    grd.addColorStop(1, L.belly);
    g.fillStyle = grd;
    g.fill();
    // pattern, clipped to the body
    g.save();
    g.clip();
    const r = rng(sp.id * 13 + 5);
    g.fillStyle = L.mark;
    g.strokeStyle = L.mark;
    switch (L.pattern) {
        case 'spots': for (let i = 0; i < 26; i++) { g.beginPath(); g.arc(x0 + r() * len * 0.9, y - h / 2 + r() * h * 0.75, h * (0.04 + r() * 0.05), 0, Math.PI * 2); g.fill(); } break;
        case 'speckles': for (let i = 0; i < 90; i++) g.fillRect(x0 + r() * len, y - h / 2 + r() * h * 0.8, Math.max(1, h * 0.03), Math.max(1, h * 0.03)); break;
        case 'stripes': g.lineWidth = Math.max(1, h * 0.07); for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(x0, y - h * 0.25 + k * h * 0.2); g.lineTo(x1, y - h * 0.25 + k * h * 0.2); g.stroke(); } break;
        case 'bars': for (let k = 0; k < 7; k++) { g.globalAlpha = 0.7; g.fillRect(x0 + len * (0.15 + k * 0.11), y - h / 2, len * 0.04, h * 0.7); } g.globalAlpha = 1; break;
        case 'blotches': for (let i = 0; i < 12; i++) { g.globalAlpha = 0.55; g.beginPath(); g.ellipse(x0 + r() * len, y - h * 0.2 + r() * h * 0.4, h * (0.1 + r() * 0.15), h * (0.07 + r() * 0.1), r() * 3, 0, Math.PI * 2); g.fill(); } g.globalAlpha = 1; break;
        case 'calico': for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? L.mark : '#f4f1ea'; g.beginPath(); g.ellipse(x0 + r() * len, y - h * 0.2 + r() * h * 0.4, h * (0.15 + r() * 0.2), h * (0.1 + r() * 0.14), r() * 3, 0, Math.PI * 2); g.fill(); } break;
        case 'gradient': { const gg = g.createLinearGradient(x0, 0, x1, 0); gg.addColorStop(0, 'rgba(0,0,0,0)'); gg.addColorStop(1, L.mark); g.globalAlpha = 0.6; g.fillStyle = gg; g.fillRect(x0, y - h, len, h * 2); g.globalAlpha = 1; break; }
        case 'scales': g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1; for (let sx = x0; sx < x1; sx += h * 0.16) for (let sy = y - h / 2; sy < y + h / 2; sy += h * 0.16) { g.beginPath(); g.arc(sx, sy, h * 0.09, -0.3, Math.PI + 0.3); g.stroke(); } break;
        default: break;
    }
    // lateral line and a sheen
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.lineWidth = Math.max(1, h * 0.02);
    g.beginPath(); g.moveTo(x0 + len * 0.1, y - h * 0.05); g.quadraticCurveTo(x0 + len * 0.5, y - h * 0.18, x1 - len * 0.12, y - h * 0.12); g.stroke();
    if (L.shine > 0.5) { const sh = g.createLinearGradient(x0, y - h / 2, x1, y + h / 2); sh.addColorStop(0, 'rgba(255,255,255,0)'); sh.addColorStop(0.5, 'rgba(255,255,255,0.28)'); sh.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = sh; g.fillRect(x0, y - h, len, h * 2); }
    if (S.scutes) { g.fillStyle = 'rgba(230,230,220,0.8)'; for (let k = 0; k < 10; k++) { g.beginPath(); g.moveTo(x0 + len * (0.15 + k * 0.07), y - h * 0.32); g.lineTo(x0 + len * (0.18 + k * 0.07), y - h * 0.42); g.lineTo(x0 + len * (0.21 + k * 0.07), y - h * 0.32); g.fill(); } }
    g.restore();
    // gill line
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.lineWidth = Math.max(1, h * 0.03);
    g.beginPath(); g.arc(x1 - len * 0.2, y, h * 0.32, -1.1, 1.1); g.stroke();
    // snout / paddle
    if (S.snout) {
        g.fillStyle = L.back;
        g.beginPath();
        if (S.paddle) { g.moveTo(x1 - len * 0.02, y - h * 0.08); g.lineTo(x1 + w * 0.2, y - h * 0.2); g.lineTo(x1 + w * 0.22, y + h * 0.05); g.lineTo(x1 - len * 0.02, y + h * 0.06); }
        else { g.moveTo(x1 - len * 0.03, y - h * 0.1); g.lineTo(x1 + w * 0.12 * S.snout, y - h * 0.02); g.lineTo(x1 - len * 0.03, y + h * 0.08); }
        g.closePath();
        g.fill();
    }
    // mouth
    g.strokeStyle = 'rgba(0,0,0,0.5)';
    g.lineWidth = Math.max(1, h * 0.025);
    g.beginPath(); g.moveTo(x1, y + h * 0.02); g.lineTo(x1 - len * 0.05 * S.mouth, y + h * 0.08); g.stroke();
    // whiskers
    if (S.whiskers) {
        g.strokeStyle = silhouette ? dark : '#2b2b2b';
        g.lineWidth = Math.max(1, h * 0.02);
        for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(x1 - len * 0.03, y + h * 0.05); g.quadraticCurveTo(x1 + w * 0.05, y + h * (0.1 + k * 0.12), x1 + w * 0.02 * S.whiskers, y + h * (0.3 + k * 0.15)); g.stroke(); }
    }
    // eye
    const er = h * (S.bigEye ? 0.13 : 0.085);
    g.fillStyle = L.eye;
    g.beginPath(); g.arc(x1 - len * 0.1, y - h * 0.12, er, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#0a0a0a';
    g.beginPath(); g.arc(x1 - len * 0.1 + er * 0.15, y - h * 0.12, er * 0.55, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.beginPath(); g.arc(x1 - len * 0.1 + er * 0.35, y - h * 0.12 - er * 0.3, er * 0.2, 0, Math.PI * 2); g.fill();
    g.restore();
}
