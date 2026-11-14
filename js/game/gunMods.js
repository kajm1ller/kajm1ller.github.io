/**
 * js/game/gunMods.js
 *
 * Gun attachments and finishes (no three.js; test test/unit/gunMods.test.js). A gun stack keeps what's fitted in its data:
 * `data.att` { slot: attachment id } and `data.finish` (a guns.js FINISH key). `effectiveGun(def, data)` is the gun as it
 * shoots with them: the definition with its numbers changed and its model blueprint (`model`) changed to show them, cached
 * per fit, prototype-linked to the definition so everything else reads through.
 *
 * Every attachment says which guns take it (`fits`) and what it does to them (`mul` / `add` / `set`, and `look`, blueprint
 * fields guns.js buildGunModel draws: sight, suppressor, extMag, mag, foregrip, vgrip, laser, bipod, brake, stock, barrel).
 * The same kind of part does different things on different guns: a suppressor costs a pistol less than a rifle, a long
 * barrel helps a rifle more than an SMG, shotguns have chokes and slugs, snipers their own scopes, the heavy weapons their
 * own parts, and a few guns have parts nobody else takes.
 */

export const SLOTS = Object.freeze(['optic', 'muzzle', 'barrel', 'under', 'mag', 'stock', 'ammo']);
export const SLOT_NAMES = Object.freeze({ optic: 'Optic', muzzle: 'Muzzle', barrel: 'Barrel', under: 'Underbarrel', mag: 'Magazine', stock: 'Stock', ammo: 'Rounds' });

// ---- which guns
const cat = (...c) => (g) => c.includes(g.category);
const fam = (...f) => (g) => f.includes(g.model && g.model.family);
const id = (...i) => (g) => i.includes(g.id);
const not = (f) => (g) => !f(g);
const and = (...fs) => (g) => fs.every((f) => f(g));
const or = (...fs) => (g) => fs.some((f) => f(g));
const BULLETS = (g) => !g.explosive && g.ammo !== '12ga' && g.category !== 'Heavy';
const MAG_FED = (g) => !g.reloadOne && !g.explosive && g.model.family !== 'revolver' && g.model.family !== 'minigun' && !(g.model.family === 'shotgun');
const RAILED = or(fam('rifle', 'smg', 'bullpup'), id('deagle', 'pistol', 'm1911', 'autopistol', 'silenced'));
const PUMP = and(fam('shotgun'), (g) => g.mode === 'pump');

/**
 * The attachments: { id, slot, name, price, desc, fits(gun), mul, add, set, look, per(gun) (overrides by gun) }.
 * `per` lets one part act differently on different guns.
 */
export const ATTACHMENTS = Object.freeze([
    // ---------------- optics
    { id: 'reddot', slot: 'optic', name: 'Red Dot Sight', price: 89, desc: 'A dot to put on the target. Faster to aim, a little steadier.',
        fits: and(RAILED, not(cat('Sniper', 'Heavy'))), set: { adsZoom: 1.5 }, mul: { spread: 0.9 }, look: { sight: 'reddot' },
        per: (g) => (g.category === 'Pistol' ? { set: { adsZoom: 1.3 } } : null) },
    { id: 'holo', slot: 'optic', name: 'Holographic Sight', price: 149, desc: 'A wide window: a touch more zoom and the kick is easier to track.',
        fits: and(fam('rifle', 'smg', 'bullpup'), not(cat('Sniper'))), set: { adsZoom: 1.4 }, mul: { recoil: 0.9, spread: 0.92 }, look: { sight: 'reddot' } },
    { id: 'acog', slot: 'optic', name: '4x Combat Scope', price: 349, desc: 'Four times magnification for a rifle. Reaches out; no good up close.',
        fits: and(fam('rifle', 'bullpup'), cat('Rifle', 'Heavy', 'Sniper')), set: { adsZoom: 3.2, scope: false }, mul: { spread: 0.7, range: 1.25 }, look: { sight: 'scope' } },
    { id: 'scope8', slot: 'optic', name: '8x Long-Range Scope', price: 599, desc: 'Eight times. You can count the buttons on their shirt.',
        fits: cat('Sniper'), set: { adsZoom: 8, scope: true }, mul: { spread: 0.8, range: 1.3 }, look: { sight: 'bigscope' } },
    { id: 'scope2', slot: 'optic', name: '2x Low-Power Scope', price: 249, desc: 'For a sniper rifle at street range: no tunnel, quick on target.',
        fits: cat('Sniper'), set: { adsZoom: 2, scope: false }, mul: { spread: 1.1 }, look: { sight: 'scope' } },

    // ---------------- muzzle
    { id: 'suppressor', slot: 'muzzle', name: 'Suppressor', price: 399, desc: 'Quiet: people nearby don\'t scatter and the flash is gone. Costs some punch and reach.',
        fits: and(not(cat('Heavy', 'Shotgun')), not(fam('revolver'))), set: { suppressed: true }, mul: { damage: 0.88, range: 0.8, projectileSpeed: 0.9 },
        look: { suppressor: 0.16 },
        per: (g) => (g.category === 'Pistol' ? { mul: { damage: 0.95, range: 0.9 }, look: { suppressor: 0.13 } }
            : g.category === 'Sniper' ? { mul: { damage: 0.92, range: 0.92 }, look: { suppressor: 0.2 } } : null) },
    { id: 'comp', slot: 'muzzle', name: 'Compensator', price: 129, desc: 'Ports the gas up: much less muzzle climb.',
        fits: or(cat('Pistol', 'SMG'), and(cat('Rifle'), fam('rifle', 'smg', 'bullpup'))), mul: { recoil: 0.7, spread: 1.05 },
        per: (g) => (g.id === 'deagle' ? { mul: { recoil: 0.55 } } : null) },
    { id: 'brake', slot: 'muzzle', name: 'Muzzle Brake', price: 179, desc: 'Big side ports. The heaviest rounds stop kicking you in the face.',
        fits: or(cat('Sniper'), id('lmg', 'dmr', 'scar', 'ak47', 'barrett')), mul: { recoil: 0.55 }, look: { brake: true } },
    { id: 'fullchoke', slot: 'muzzle', name: 'Full Choke', price: 59, desc: 'Squeezes the shot together: a tighter pattern that carries further.',
        fits: cat('Shotgun'), mul: { spread: 0.6, range: 1.35 } },
    { id: 'duckbill', slot: 'muzzle', name: 'Duckbill Spreader', price: 79, desc: 'Flattens the pattern sideways and adds pellets. Clears a doorway.',
        fits: and(cat('Shotgun'), not(id('aa12'))), mul: { spread: 1.5, range: 0.8 }, add: { pellets: 3 } },
    { id: 'cutts', slot: 'muzzle', name: 'Cutts Compensator', price: 99, desc: 'The Tommy gun\'s own: slots across the top keep it down on full auto.',
        fits: id('tommy'), mul: { recoil: 0.55, spread: 0.85 } },

    // ---------------- barrel
    { id: 'longbarrel', slot: 'barrel', name: 'Long Barrel', price: 229, desc: 'More barrel: faster rounds, further and tighter.',
        fits: or(fam('rifle', 'smg', 'sniper'), id('revolver')), mul: { range: 1.3, spread: 0.82, projectileSpeed: 1.15, damage: 1.05 }, look: { barrelMul: 1.45 },
        per: (g) => (g.category === 'SMG' ? { mul: { range: 1.4, spread: 0.85, damage: 1.08 } } : g.category === 'Sniper' ? { mul: { range: 1.2, damage: 1.08 } } : null) },
    { id: 'shortbarrel', slot: 'barrel', name: 'Short Barrel', price: 149, desc: 'Chopped down: handier and quicker to cycle, but looser and shorter-ranged.',
        fits: or(fam('rifle', 'smg'), PUMP), mul: { spread: 1.2, range: 0.78, fireRate: 0.9, recoil: 0.9 }, look: { barrelMul: 0.6 } },
    { id: 'slug', slot: 'barrel', name: 'Rifled Slug Barrel', price: 189, desc: 'One heavy slug instead of buckshot: a shotgun that hits at rifle distances.',
        fits: cat('Shotgun'), set: { pellets: 1, spread: 0.006 }, mul: { range: 3.2, projectileSpeed: 1.2 }, slugDamage: 0.85 },
    { id: 'longslide', slot: 'barrel', name: 'Long Slide', price: 299, desc: 'The Desert Eagle\'s 10-inch slide. Even louder, even further.',
        fits: id('deagle'), mul: { damage: 1.15, range: 1.3, recoil: 1.1, spread: 0.85 }, look: { lenMul: 1.25 } },

    // ---------------- underbarrel
    { id: 'vgrip', slot: 'under', name: 'Vertical Foregrip', price: 69, desc: 'Something to hold on to: steadies full auto.',
        fits: and(fam('rifle', 'smg'), not(id('tommy'))), mul: { recoil: 0.7, spread: 0.9 }, look: { vgrip: true },
        per: (g) => (g.mode === 'auto' && g.fireRate <= 60 ? { mul: { recoil: 0.6 } } : null) },
    { id: 'laser', slot: 'under', name: 'Laser Sight', price: 119, desc: 'Shows where it\'ll go without aiming: much tighter from the hip.',
        fits: and(not(cat('Heavy', 'Sniper')), not(fam('revolver'))), mul: { spread: 0.7 }, look: { laser: true } },
    { id: 'bipod', slot: 'under', name: 'Bipod', price: 99, desc: 'Legs: barely any kick, a steady sight picture.',
        fits: or(cat('Sniper'), id('lmg', 'dmr', 'm16', 'scar')), mul: { recoil: 0.55, spread: 0.8 }, look: { bipod: true } },
    { id: 'spinmotor', slot: 'under', name: 'High-Torque Spin Motor', price: 1499, desc: 'Winds the barrels up in half the time.',
        fits: id('minigun'), mul: { spinUp: 0.45 } },

    // ---------------- magazine
    { id: 'extmag', slot: 'mag', name: 'Extended Magazine', price: 49, desc: 'Half as many rounds again. A little slower to change.',
        fits: MAG_FED, mul: { magSize: 1.5, reloadTime: 1.1 }, look: { extMag: true } },
    { id: 'drum', slot: 'mag', name: 'Drum Magazine', price: 189, desc: 'Two and a half times the rounds. Heavy and slow to reload.',
        fits: and(fam('rifle', 'smg'), (g) => g.model.mag !== 'grip' && g.model.mag !== 'boxbelt' && g.model.mag !== 'drum'), mul: { magSize: 2.5, reloadTime: 1.35, recoil: 0.95 }, look: { mag: 'drum' } },
    { id: 'fastmag', slot: 'mag', name: 'Speed Mag', price: 79, desc: 'Flared well, pull tab: reloads in two thirds of the time.',
        fits: MAG_FED, mul: { reloadTime: 0.65 } },
    { id: 'speedloader', slot: 'mag', name: 'Speed Loader', price: 39, desc: 'Six at once: a revolver reload in half the time.',
        fits: fam('revolver'), mul: { reloadTime: 0.5 } },
    { id: 'sidesaddle', slot: 'mag', name: 'Side Saddle', price: 45, desc: 'Shells on the receiver: each one goes in much quicker.',
        fits: or(PUMP, id('hunting', 'gl')), mul: { reloadOne: 0.6 } },
    { id: 'beltbox', slot: 'mag', name: 'Big Belt Box', price: 899, desc: 'A bigger can: half again as many rounds before you reload.',
        fits: id('minigun', 'lmg'), mul: { magSize: 1.5, reloadTime: 1.2 } },

    // ---------------- stock
    { id: 'tacstock', slot: 'stock', name: 'Tactical Stock', price: 119, desc: 'Adjustable, padded: less kick into the shoulder.',
        fits: or(fam('rifle', 'smg', 'sniper'), PUMP), mul: { recoil: 0.8 }, look: { stock: 'fixed' } },
    { id: 'skelstock', slot: 'stock', name: 'Skeleton Stock', price: 99, desc: 'Light: steadier from the hip, less help with the kick.',
        fits: fam('rifle', 'smg', 'sniper'), mul: { spread: 0.85, recoil: 1.05 }, look: { stock: 'skeleton' } },
    { id: 'woodstock', slot: 'stock', name: 'Walnut Stock', price: 159, desc: 'Heavy wood: the gun sits still when it fires.',
        fits: or(fam('rifle', 'sniper'), PUMP), mul: { recoil: 0.75, spread: 0.95 }, look: { stock: 'wood' } },

    // ---------------- rounds
    { id: 'hollow', slot: 'ammo', name: 'Hollow Points', price: 59, desc: 'Expand on impact: hit much harder, carry less far.',
        fits: BULLETS, mul: { damage: 1.25, range: 0.85 } },
    { id: 'ap', slot: 'ammo', name: 'Armor-Piercing Rounds', price: 89, desc: 'Steel core: faster, flatter, a bit more damage.',
        fits: BULLETS, mul: { damage: 1.1, projectileSpeed: 1.3, range: 1.2 } },
    { id: 'match', slot: 'ammo', name: 'Match-Grade Rounds', price: 69, desc: 'Every round the same: noticeably more accurate.',
        fits: BULLETS, mul: { spread: 0.7 } },
    { id: 'magnum', slot: 'ammo', name: 'Magnum Buckshot', price: 49, desc: 'Heavier shells: every pellet hits harder, the gun kicks harder.',
        fits: cat('Shotgun'), mul: { damage: 1.3, recoil: 1.25 } },
    { id: 'tandem', slot: 'ammo', name: 'Tandem Warheads', price: 1999, desc: 'Two charges: a bigger blast and more of it.',
        fits: id('rpg', 'gl'), mul: { blastRadius: 1.4, damage: 1.25 } },
]);
export const ATTACHMENT_BY_ID = new Map(ATTACHMENTS.map((a) => [a.id, a]));

/** Paint jobs (guns.js FINISH keys) and what each costs. */
export const FINISHES = Object.freeze([
    { id: 'black', name: 'Matte Black', price: 0 }, { id: 'polymer', name: 'Polymer', price: 0 }, { id: 'tan', name: 'Flat Dark Earth', price: 79 },
    { id: 'od', name: 'OD Green', price: 79 }, { id: 'green', name: 'Forest Green', price: 79 }, { id: 'wood', name: 'Walnut', price: 149 },
    { id: 'blued', name: 'Blued Steel', price: 129 }, { id: 'stainless', name: 'Stainless', price: 199 }, { id: 'chrome', name: 'Chrome', price: 299 },
    { id: 'gold', name: '24k Gold', price: 2499 }
]);

/** What each gun sells for. */
export const GUN_PRICES = Object.freeze({
    pistol: 449, m1911: 699, deagle: 1899, revolver: 849, autopistol: 999, silenced: 749,
    mp5: 1999, uzi: 1499, mac10: 1199, p90: 2499, vector: 2299,
    rifle: 1299, ak47: 999, scar: 3499, famas: 2199, g36: 2399, m16: 1599, tommy: 2899,
    shotgun: 449, doublebarrel: 699, aa12: 3999, sawedoff: 399,
    hunting: 799, sniper: 4999, barrett: 9999, dmr: 2799,
    minigun: 19999, lmg: 7999, rpg: 14999, gl: 8999
});
/** Boxes of ammunition: rounds a box and its price. */
export const AMMO_BOXES = Object.freeze({
    '9mm': [50, 17.97], '45acp': [50, 27.97], '50ae': [20, 34.97], '357': [50, 32.97], '57mm': [50, 39.97], '556': [20, 12.97],
    '762': [20, 14.97], '12ga': [25, 18.97], '3006': [20, 29.97], '338': [10, 54.97], '50bmg': [10, 69.97], rocket: [1, 499], '40mm': [6, 249]
});

/** The attachments a gun takes, by slot: { slot: [att, ...] } (empty slots left out). */
export function attachmentsFor(gun) {
    const out = {};
    for (const a of ATTACHMENTS) if (a.fits(gun)) (out[a.slot] = out[a.slot] || []).push(a);
    return out;
}
/** An attachment as it acts on this gun (its `per` overrides merged in). */
export function modsOf(att, gun) {
    const p = att.per ? att.per(gun) : null;
    if (!p) return att;
    return { ...att, mul: { ...att.mul, ...p.mul }, add: { ...att.add, ...p.add }, set: { ...att.set, ...p.set }, look: { ...att.look, ...p.look } };
}

const _cache = new Map();
/** A short key for what's fitted ('' when nothing). */
export function fitKey(data) {
    if (!data) return '';
    const att = data.att || {}, parts = SLOTS.filter((s) => att[s]).map((s) => `${s}:${att[s]}`);
    if (data.finish) parts.push(`finish:${data.finish}`);
    return parts.join(',');
}

/** The gun as it shoots with what's fitted: `def` itself when nothing is. */
export function effectiveGun(def, data) {
    if (!def || def.kind !== 'gun') return def;
    const key = fitKey(data);
    if (!key) return def;
    const ck = `${def.id}|${key}`;
    if (_cache.has(ck)) return _cache.get(ck);
    const g = Object.create(def), look = {};
    const atts = SLOTS.map((s) => data.att && data.att[s]).filter(Boolean).map((i) => ATTACHMENT_BY_ID.get(i)).filter((a) => a && a.fits(def));
    for (const raw of atts) {
        const a = modsOf(raw, def);
        for (const [k, v] of Object.entries(a.set || {})) g[k] = v;
        if (a.slugDamage) g.damage = def.damage * (def.pellets || 1) * a.slugDamage;
        for (const [k, v] of Object.entries(a.mul || {})) if (typeof g[k] === 'number') g[k] = g[k] * v;
        for (const [k, v] of Object.entries(a.add || {})) g[k] = (g[k] || 0) + v;
        Object.assign(look, a.look || {});
    }
    g.magSize = Math.max(1, Math.round(g.magSize));
    if (g.pellets) g.pellets = Math.max(1, Math.round(g.pellets));
    if (g.suppressed && def.voice) g.voice = { ...def.voice, body: 'suppressed', gain: def.voice.gain * 0.45 };
    const m = { ...def.model };
    if (look.barrelMul && m.barrel) m.barrel = m.barrel * look.barrelMul;
    if (look.lenMul) m.len = m.len * look.lenMul;
    for (const [k, v] of Object.entries(look)) if (k !== 'barrelMul' && k !== 'lenMul') m[k] = v;
    if (data.finish) m.finish = data.finish;
    g.model = m;
    g.fitted = atts.map((a) => a.id);
    g.fitKey = key;
    g.automatic = g.mode === 'auto' || g.mode === 'spin';
    _cache.set(ck, g);
    return g;
}

/** Fits (or with `attId` null takes off) a slot's attachment on a gun stack; clamps its magazine. Returns false if it doesn't fit. */
export function fitAttachment(def, stack, slot, attId) {
    const a = attId ? ATTACHMENT_BY_ID.get(attId) : null;
    if (attId && (!a || a.slot !== slot || !a.fits(def))) return false;
    stack.data.att = { ...(stack.data.att || {}) };
    if (attId) stack.data.att[slot] = attId; else delete stack.data.att[slot];
    const g = effectiveGun(def, stack.data);
    if (typeof stack.data.mag === 'number') stack.data.mag = Math.min(stack.data.mag, g.magSize);
    return true;
}

/** The numbers a buyer compares: 0..1 bars and the raw values. */
export function statLine(g) {
    const dmg = g.damage * (g.pellets || 1), rate = 60000 / Math.max(25, g.fireRate);
    return {
        damage: Math.min(1, dmg / 420), rate: Math.min(1, rate / 1200), accuracy: Math.max(0, Math.min(1, 1 - g.spread / 0.17)),
        range: Math.min(1, g.range / 700), control: Math.max(0, Math.min(1, 1 - g.recoil / 0.22)), mag: Math.min(1, g.magSize / 150),
        raw: { dmg: Math.round(dmg), rate: Math.round(rate), mag: g.magSize, range: Math.round(g.range) }
    };
}
