/**
 * js/game/towns.js
 *
 * Every other town in Ohio, as seven regions each: what Bowling Green has as districts. Baked by
 * tools/ohio/buildOhioTowns.mjs (mapohio/towns/): which town and which of its regions each 100 m square belongs to.
 * districts.js asks regionAt(x, z) for anywhere outside BG, so everything that reads districts (people, parked cars, what
 * people do and talk about, the sounds) knows whether it's in Lima's bars or on a back street in Haskins.
 *
 * A region is BG's district of that kind (districts.js TYPES) made this town's:
 *   - scaled by how big the town is (`townScale`): a village's Main Street has a handful of people, Columbus's a crowd
 *   - with what towns do that BG doesn't (TOWN_LIFE, scenes in pedestrianScenes.js)
 *   - and, for three of its regions, something this town is known for (SPECIALS, from its name: the same every time)
 *
 *   const towns = new Towns(); await towns.init(); setTownRegions((x, z) => towns.regionAt(x, z));
 *   towns.update(x, z)     loads the blocks round you
 *   towns.townAt(x, z)     -> { id, name, place, pop, x, z, box, c, ... } or null
 */
import { districtDef } from './districts.js';

/** The seven, in the bake's order: BG's district type, and what a town calls it. */
export const TOWN_REGIONS = Object.freeze([
    { type: 'DOWNTOWN', label: 'Downtown' },
    { type: 'BARS', label: 'Bar District' },
    { type: 'OLDER', label: 'Old Town' },
    { type: 'SUBURB', label: 'Suburbs' },
    { type: 'COMMERCIAL', label: 'Shopping District' },
    { type: 'PARK', label: 'Parks & Schools' },
    { type: 'INDUSTRIAL', label: 'Industrial Park' }
]);

/** What goes on in every town's regions besides what BG's have: scene -> weight. */
export const TOWN_LIFE = {
    DOWNTOWN: { day: { street: { farmersMarket: 1.4, whittler: 0.6, polka: 0.5 } }, night: { street: { polka: 0.4 } } },
    BARS: { day: { street: { whittler: 0.4 } }, night: { street: { lineDance: 1.8, armWrestle: 1.6 } } },
    OLDER: { day: { spots: { quilting: 0.8, woodChop: 1 }, street: { whittler: 0.8 } }, night: {} },
    SUBURB: { day: { spots: { hulaHoop: 1, jumpRope: 1.2, kite: 0.4 } }, night: {} },
    COMMERCIAL: { day: { street: { farmersMarket: 0.4, tractorShow: 0.4 } }, night: {} },
    PARK: { day: { spots: { kite: 1.6, cheerSquad: 1.4, marchingBand: 1.2, jumpRope: 0.6, hulaHoop: 0.6 } }, night: {} },
    INDUSTRIAL: { day: { street: { welder: 1.8, blacksmith: 0.6 } }, night: { street: { welder: 0.5 } } }
};

/** What a town can be known for: its scene, where it goes on, how much of it. Each town has three. */
export const SPECIALS = Object.freeze([
    { key: 'farmersMarket', name: 'farmers market', where: ['DOWNTOWN', 'COMMERCIAL'], on: 'street', w: 6 },
    { key: 'polka', name: 'polka', where: ['DOWNTOWN', 'BARS'], on: 'street', w: 5, night: true },
    { key: 'marchingBand', name: 'marching band', where: ['PARK', 'SUBURB'], on: 'spots', w: 6 },
    { key: 'cornEating', name: 'corn eating contest', where: ['DOWNTOWN', 'PARK'], on: 'street', w: 5 },
    { key: 'blacksmith', name: 'blacksmith', where: ['DOWNTOWN', 'INDUSTRIAL', 'OLDER'], on: 'street', w: 5 },
    { key: 'tractorShow', name: 'tractor show', where: ['DOWNTOWN', 'COMMERCIAL', 'INDUSTRIAL'], on: 'street', w: 5 },
    { key: 'lineDance', name: 'line dancing', where: ['BARS', 'DOWNTOWN'], on: 'street', w: 6, night: true },
    { key: 'armWrestle', name: 'arm wrestling', where: ['BARS'], on: 'street', w: 6, night: true },
    { key: 'quilting', name: 'quilting bee', where: ['OLDER', 'SUBURB'], on: 'spots', w: 5 },
    { key: 'kite', name: 'kite flying', where: ['PARK', 'SUBURB'], on: 'spots', w: 6 },
    { key: 'cheerSquad', name: 'cheer squad', where: ['PARK', 'DOWNTOWN'], on: 'spots', w: 5 },
    { key: 'woodChop', name: 'wood chopping', where: ['OLDER', 'INDUSTRIAL'], on: 'spots', w: 5 }
]);

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function nameHash(s, salt = 0) {
    let h = 2166136261 ^ salt;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
}

/** How many people are about, against Bowling Green's (30,000): 0.4 in a hamlet, 1 at BG's size, 1.4 in Columbus. */
export const townScale = (pop) => 0.4 + 0.6 * smooth(2, 4.45, Math.log10(Math.max(100, pop))) + 0.4 * smooth(4.45, 5.8, Math.log10(Math.max(100, pop)));

/** The three things a town's known for. */
export function specialsOf(town) {
    const list = SPECIALS.map((s, i) => [nameHash(town.name, i * 31 + 7), s]).sort((a, b) => a[0] - b[0]);
    return list.slice(0, 3).map((q) => q[1]);
}

const mix = (a, b) => { const o = { ...a }; for (const k in b || {}) o[k] = (o[k] || 0) + b[k]; return o; };

/** A region's day / night tables: BG's of that kind, scaled to the town, with its own life in them. */
export function regionDef(town, region) {
    const { type } = TOWN_REGIONS[region], base = districtDef(type), k = townScale(town.pop), life = TOWN_LIFE[type] || {};
    const table = (when) => {
        const t = base[when], more = life[when] || {}, out = { ...t };
        out.peds = t.peds * k;
        out.cars = Math.min(1, t.cars * (0.5 + 0.5 * k));
        out.parked = Math.min(0.95, t.parked * (0.7 + 0.3 * k));
        out.spots = mix(t.spots, more.spots);
        out.street = mix(t.street, more.street);
        for (const s of town.known) if (s.where.includes(type) && (when === 'day' || s.night)) out[s.on][s.key] = (out[s.on][s.key] || 0) + s.w * (when === 'night' ? 0.7 : 1);
        return out;
    };
    return { name: `${TOWN_REGIONS[region].label}, ${town.name}`, day: table('day'), night: table('night') };
}

/** Talk written about Bowling Green, said in another town: its name and streets put right. */
export function localWords(text, town) {
    if (!town || !text) return text;
    return text.replace(/Bowling Green, (Ohio|Kentucky)/g, town.name + ', Ohio').replace(/Bowling Green/g, town.name).replace(/\bWooster Street\b/g, 'Main Street').replace(/\bWooster\b/g, 'Main').replace(/\bBGSU\b/g, 'the college').replace(/\bBG\b/g, town.name);
}

export class Towns {
    constructor({ baseUrl = '/mapohio/towns/' } = {}) {
        this.baseUrl = baseUrl;
        this.towns = [];
        this.cell = 100;
        this.block = 32000;
        this.per = 320;
        this.have = new Set();
        this.blocks = new Map();    // key -> Uint16Array of the block's cells (or a Promise while it's coming)
        this._districts = new Map();
        this.ready = false;
    }

    async init() {
        const r = await fetch(this.baseUrl + 'index.json', { cache: 'no-cache' });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        this.setIndex(await r.json());
        return this;
    }

    setIndex(idx) {
        this.cell = idx.cell; this.block = idx.block; this.per = idx.block / idx.cell;
        this.have = new Set(idx.blocks);
        this.towns = idx.towns;
        for (const t of this.towns) t.known = specialsOf(t);
        this.ready = true;
    }

    /** A block's cells from its runs [value, count, ...]. */
    setBlock(key, runs) {
        const a = new Uint16Array(this.per * this.per);
        let i = 0;
        for (let k = 0; k < runs.length; k += 2) { if (runs[k]) a.fill(runs[k], i, i + runs[k + 1]); i += runs[k + 1]; }
        this.blocks.set(key, a);
        return a;
    }

    /** Loads the blocks within 4 km of (x, z). */
    update(x, z) {
        if (!this.ready) return;
        const B = this.block, M = 4000;
        for (let bx = Math.floor((x - M) / B); bx <= Math.floor((x + M) / B); bx++) for (let bz = Math.floor((z - M) / B); bz <= Math.floor((z + M) / B); bz++) this.load(bx + '_' + bz);
    }

    /** Is it known what's at (x, z)? (Its block's here, or there's none.) */
    known(x, z) {
        const key = Math.floor(x / this.block) + '_' + Math.floor(z / this.block);
        if (!this.have.has(key)) return this.ready;
        const b = this.blocks.get(key);
        if (!b) this.load(key);
        return !!b && !(b instanceof Promise);
    }

    /** Resolves once the blocks within r of (x, z) are here. */
    around(x, z, r) {
        const B = this.block, l = [];
        for (let bx = Math.floor((x - r) / B); bx <= Math.floor((x + r) / B); bx++) for (let bz = Math.floor((z - r) / B); bz <= Math.floor((z + r) / B); bz++) l.push(this.load(bx + '_' + bz));
        return Promise.all(l);
    }

    load(key) {
        const b = this.blocks.get(key);
        if (b) return b instanceof Promise ? b : Promise.resolve(b);
        if (!this.have.has(key)) return Promise.resolve(null);
        const p = fetch(this.baseUrl + key + '.json').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
            .then((runs) => this.setBlock(key, runs))
            .catch((e) => { this.blocks.delete(key); console.warn('[Towns] block', key, e.message); return null; });
        this.blocks.set(key, p);
        return p;
    }

    _value(x, z) {
        const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell), P = this.per, bx = Math.floor(cx / P), bz = Math.floor(cz / P);
        if (bx !== this._bx || bz !== this._bz || !this._b) {   // (asked for hundreds of places near each other)
            const b = this.blocks.get(bx + '_' + bz);
            if (!b || b instanceof Promise) return 0;
            this._bx = bx; this._bz = bz; this._b = b;
        }
        return this._b[(cz - bz * P) * P + cx - bx * P];
    }

    /** The region at (x, z) as a district (districts.js), or null out in the country (or not loaded yet). */
    regionAt(x, z) {
        const v = this._value(x, z);
        if (!v) return null;
        let d = this._districts.get(v);
        if (!d) {
            const region = (v - 1) % 7, town = this.towns[(v - 1 - region) / 7];
            d = { type: TOWN_REGIONS[region].type, def: regionDef(town, region), town, region, label: TOWN_REGIONS[region].label, minX: town.box[0], minZ: town.box[1], maxX: town.box[2], maxZ: town.box[3] };
            this._districts.set(v, d);
        }
        return d;
    }

    townAt(x, z) { const d = this.regionAt(x, z); return d ? d.town : null; }

    /** Towns with a cell within r of (x, z), biggest first (for the map). */
    near(x, z, r) { return this.towns.filter((t) => x > t.box[0] - r && x < t.box[2] + r && z > t.box[1] - r && z < t.box[3] + r); }

    find(name) { const q = name.toLowerCase(); return this.towns.find((t) => t.name.toLowerCase() === q) || this.towns.find((t) => t.name.toLowerCase().includes(q)) || null; }
}
