/**
 * js/game/guns.js
 *
 * The gun arsenal for Kaj Simulator: 30 guns and their ammunition, registered as items
 * (items.js), with:
 * - stats: damage, rate of fire, magazine, ammo type, reload, spread, range, recoil, fire mode
 *   (semi, auto, burst, pump / bolt action, minigun spin-up), pellets, scopes, explosives
 * - procedural 3D models (one builder, a blueprint per gun) used both in the player's hands and
 *   lying in the world as pickups
 * - side-profile icons for the hotbar, drawn from the same blueprints
 * - sound: each gun picks a recorded shot from /media and plays it pitched and layered with a
 *   synthesized body (deep boom for big calibres, sharp crack for rifles, a muffled pfft when
 *   suppressed); reload, dry-fire and bolt sounds are synthesized
 *
 * Gun local space: -Z is the muzzle direction, +Y up, origin at the grip where the hand holds it.
 */

import * as THREE from 'three';
import { registerItem, getItemDef, allItemDefs } from './items.js';
import { drawDrugIcon } from './drugs.js';
import { claimVoice } from './soundFx.js';

// ================================================================================================
// Ammunition
// ================================================================================================

export const AMMO = Object.freeze({
    '9mm': { casing: 'pistol', name: '9mm', maxStack: 300, color: '#d9b45a' },
    '45acp': { casing: 'pistol', name: '.45 ACP', maxStack: 250, color: '#c99a3c' },
    '50ae': { casing: 'pistol', name: '.50 AE', maxStack: 100, color: '#e0c060' },
    '357': { casing: 'pistol', name: '.357 Magnum', maxStack: 120, color: '#cfa64a' },
    '57mm': { casing: 'rifle', name: '5.7mm', maxStack: 300, color: '#b8b8b8' },
    '556': { casing: 'rifle', name: '5.56mm', maxStack: 360, color: '#c8a050' },
    '762': { casing: 'rifle', name: '7.62mm', maxStack: 400, color: '#b88a3a' },
    '12ga': { casing: 'shell', name: '12 Gauge', maxStack: 100, color: '#c0392b' },
    '3006': { casing: 'rifle', name: '.30-06', maxStack: 80, color: '#d4a84a' },
    '338': { casing: 'big', name: '.338 Lapua', maxStack: 60, color: '#a8a8a8' },
    '50bmg': { casing: 'big', name: '.50 BMG', maxStack: 60, color: '#8d8d8d' },
    rocket: { casing: null, name: 'Rocket', maxStack: 10, color: '#5a6b3b' },
    '40mm': { casing: 'grenade', name: '40mm Grenade', maxStack: 24, color: '#6b7b3b' }
});

for (const [id, a] of Object.entries(AMMO)) {
    registerItem({ id: `ammo_${id}`, name: `${a.name} Ammo`, kind: 'ammo', ammoType: id, stackable: true, maxStack: a.maxStack, hotbar: false, iconColor: a.color });
}

// ================================================================================================
// Guns
// ================================================================================================

/**
 * Gun fields (old weapon fields kept so the rest of the game reads them unchanged):
 * name, type: 'gun', damage (per pellet), fireRate (ms between shots), range (m), spread, pellets,
 * projectileSpeed (tracer m per 60 Hz frame), automatic, explosive, sound (recorded shot path)
 * plus: category, mode ('semi'|'auto'|'burst'|'pump'|'bolt'|'spin'), burst, magSize, ammo,
 * reloadTime (s), reloadOne (s per round for shell-by-shell reloads), recoil (rad), adsZoom,
 * scope, suppressed, blastRadius, gravity, spinUp (s), voice (sound character), model (blueprint).
 */
const S = {
    pistol: '/media/mp3/pistol_fire3.mp3',
    smg: '/media/hl2-smg-shot.mp3',
    shotgun: '/media/mp3/shotgun.mp3',
    rifle: '/media/mp3/Gunshot Sound Effect Single Shot.mp3',
    gun: '/media/mp3/gun.mp3',
    boom: '/media/explosion.mp3',   // "Chunky Explosion" by joth, CC0 (media/EXPLOSION_CREDITS.txt)
    // media/shotgun-pumping.mp3 cut in two: pulling the pump back, pushing it forward
    pumpBack: '/media/shotgun-pump-back.mp3',
    pumpFwd: '/media/shotgun-pump-forward.mp3'
};

// Finishes: main body, accent (grips, furniture), metal (barrel / slide)
const FINISH = {
    black: [0x1d1e20, 0x2b2c2f, 0x3a3c40],
    polymer: [0x232427, 0x1a1b1d, 0x4a4d52],
    tan: [0xb59a6c, 0x2b2b2b, 0x3a3c40],
    od: [0x4b5232, 0x2b2b2b, 0x3a3c40],
    wood: [0x2a2b2e, 0x6b3f1d, 0x3d3f43],
    blued: [0x22262e, 0x5a3418, 0x2c3038],
    chrome: [0xb9bcc0, 0x1f1f1f, 0xd0d3d6],
    gold: [0xc9a43a, 0x1f1f1f, 0xd8b44a],
    stainless: [0x9ea2a6, 0x24201c, 0xb4b8bc],
    green: [0x3b4d2b, 0x4a2f18, 0x4a5d3b]
};

const GUN_LIST = [
    // ---------------- Pistols ----------------
    { id: 'pistol', name: 'Pistol', category: 'Pistol', ammo: '9mm', damage: 100, fireRate: 350, magSize: 17, reloadTime: 1.3, spread: 0.015, range: 120, projectileSpeed: 2.2, recoil: 0.035, mode: 'semi', sound: S.pistol, voice: { rate: 1.0, gain: 0.6, body: 'pistol' },
        model: { family: 'pistol', len: 0.19, h: 0.035, finish: 'polymer' } },
    { id: 'm1911', name: 'M1911', category: 'Pistol', ammo: '45acp', damage: 110, fireRate: 300, magSize: 7, reloadTime: 1.4, spread: 0.014, range: 110, projectileSpeed: 2.2, recoil: 0.045, mode: 'semi', sound: S.pistol, voice: { rate: 0.88, gain: 0.65, body: 'pistol' },
        model: { family: 'pistol', len: 0.21, h: 0.033, finish: 'blued', woodGrip: true } },
    { id: 'deagle', name: 'Desert Eagle', category: 'Pistol', ammo: '50ae', damage: 190, fireRate: 450, magSize: 7, reloadTime: 1.6, spread: 0.012, range: 140, projectileSpeed: 2.6, recoil: 0.09, mode: 'semi', sound: S.gun, voice: { rate: 0.7, gain: 0.8, body: 'boom' },
        model: { family: 'pistol', len: 0.26, h: 0.045, finish: 'gold', triangular: true } },
    { id: 'revolver', name: '.357 Revolver', category: 'Pistol', ammo: '357', damage: 170, fireRate: 420, magSize: 6, reloadTime: 2.2, spread: 0.01, range: 130, projectileSpeed: 2.5, recoil: 0.08, mode: 'semi', sound: S.gun, voice: { rate: 0.82, gain: 0.75, body: 'boom' },
        model: { family: 'revolver', len: 0.24, finish: 'stainless' } },
    { id: 'autopistol', name: 'Auto Pistol', category: 'Pistol', ammo: '9mm', damage: 45, fireRate: 55, magSize: 20, reloadTime: 1.4, spread: 0.05, range: 90, projectileSpeed: 2.2, recoil: 0.02, mode: 'auto', sound: S.pistol, voice: { rate: 1.15, gain: 0.5, body: 'pistol' },
        model: { family: 'pistol', len: 0.19, h: 0.035, finish: 'polymer', extMag: true, selector: true } },
    { id: 'silenced', name: 'Silenced Pistol', category: 'Pistol', ammo: '9mm', damage: 90, fireRate: 320, magSize: 15, reloadTime: 1.3, spread: 0.015, range: 110, projectileSpeed: 2.2, recoil: 0.025, mode: 'semi', suppressed: true, sound: S.pistol, voice: { rate: 1.3, gain: 0.25, body: 'suppressed' },
        model: { family: 'pistol', len: 0.2, h: 0.034, finish: 'black', suppressor: 0.14 } },

    // ---------------- SMGs ----------------
    { id: 'mp5', name: 'MP5', category: 'SMG', ammo: '9mm', damage: 55, fireRate: 75, magSize: 30, reloadTime: 1.8, spread: 0.028, range: 120, projectileSpeed: 2.4, recoil: 0.018, mode: 'auto', sound: S.smg, voice: { rate: 1.05, gain: 0.5, body: 'smg' },
        model: { family: 'smg', len: 0.3, finish: 'black', mag: 'curved', stock: 'fixed', barrel: 0.06, handguard: 0.12 } },
    { id: 'uzi', name: 'Uzi', category: 'SMG', ammo: '9mm', damage: 50, fireRate: 60, magSize: 32, reloadTime: 1.7, spread: 0.04, range: 100, projectileSpeed: 2.3, recoil: 0.02, mode: 'auto', sound: S.smg, voice: { rate: 1.15, gain: 0.5, body: 'smg' },
        model: { family: 'smg', len: 0.26, finish: 'blued', mag: 'grip', stock: 'folding', barrel: 0.05, boxy: true } },
    { id: 'mac10', name: 'MAC-10', category: 'SMG', ammo: '45acp', damage: 55, fireRate: 50, magSize: 30, reloadTime: 1.6, spread: 0.06, range: 80, projectileSpeed: 2.2, recoil: 0.025, mode: 'auto', sound: S.smg, voice: { rate: 1.25, gain: 0.5, body: 'smg' },
        model: { family: 'smg', len: 0.2, finish: 'black', mag: 'grip', stock: 'none', barrel: 0.04, boxy: true, suppressor: 0 } },
    { id: 'p90', name: 'P90', category: 'SMG', ammo: '57mm', damage: 50, fireRate: 67, magSize: 50, reloadTime: 2.2, spread: 0.025, range: 130, projectileSpeed: 2.6, recoil: 0.014, mode: 'auto', sound: S.smg, voice: { rate: 1.2, gain: 0.48, body: 'smg' },
        model: { family: 'bullpup', len: 0.36, finish: 'tan', mag: 'top', sight: 'reddot' } },
    { id: 'vector', name: 'Vector', category: 'SMG', ammo: '45acp', damage: 52, fireRate: 50, magSize: 25, reloadTime: 1.9, spread: 0.022, range: 110, projectileSpeed: 2.3, recoil: 0.012, mode: 'auto', sound: S.smg, voice: { rate: 1.1, gain: 0.5, body: 'smg' },
        model: { family: 'smg', len: 0.32, finish: 'black', mag: 'box', stock: 'skeleton', barrel: 0.07, sight: 'reddot', angular: true } },

    // ---------------- Rifles ----------------
    { id: 'rifle', name: 'Rifle', category: 'Rifle', ammo: '556', damage: 80, fireRate: 85, magSize: 30, reloadTime: 2.0, spread: 0.012, range: 220, projectileSpeed: 3.0, recoil: 0.02, mode: 'auto', automatic: true, sound: S.smg, voice: { rate: 0.95, gain: 0.55, body: 'rifle' },
        model: { family: 'rifle', len: 0.42, finish: 'black', mag: 'box', stock: 'fixed', barrel: 0.16, handguard: 0.22, sight: 'reddot', carry: false } },
    { id: 'ak47', name: 'AK-47', category: 'Rifle', ammo: '762', damage: 95, fireRate: 100, magSize: 30, reloadTime: 2.3, spread: 0.02, range: 220, projectileSpeed: 3.0, recoil: 0.03, mode: 'auto', sound: S.rifle, voice: { rate: 0.9, gain: 0.6, body: 'rifle' },
        model: { family: 'rifle', len: 0.44, finish: 'wood', mag: 'curved', stock: 'wood', barrel: 0.2, handguard: 0.18, woodGuard: true } },
    { id: 'scar', name: 'SCAR-H', category: 'Rifle', ammo: '762', damage: 100, fireRate: 100, magSize: 20, reloadTime: 2.3, spread: 0.014, range: 240, projectileSpeed: 3.1, recoil: 0.032, mode: 'auto', sound: S.rifle, voice: { rate: 0.85, gain: 0.62, body: 'rifle' },
        model: { family: 'rifle', len: 0.45, finish: 'tan', mag: 'box', stock: 'folding', barrel: 0.17, handguard: 0.24, sight: 'reddot' } },
    { id: 'famas', name: 'FAMAS', category: 'Rifle', ammo: '556', damage: 72, fireRate: 60, burst: 3, burstDelay: 330, magSize: 25, reloadTime: 2.1, spread: 0.012, range: 210, projectileSpeed: 3.0, recoil: 0.018, mode: 'burst', sound: S.rifle, voice: { rate: 1.05, gain: 0.55, body: 'rifle' },
        model: { family: 'bullpup', len: 0.46, finish: 'black', mag: 'box', carry: true } },
    { id: 'g36', name: 'G36C', category: 'Rifle', ammo: '556', damage: 74, fireRate: 80, magSize: 30, reloadTime: 2.0, spread: 0.016, range: 200, projectileSpeed: 3.0, recoil: 0.018, mode: 'auto', sound: S.smg, voice: { rate: 0.98, gain: 0.55, body: 'rifle' },
        model: { family: 'rifle', len: 0.38, finish: 'od', mag: 'box', stock: 'skeleton', barrel: 0.1, handguard: 0.16, carry: true } },
    { id: 'm16', name: 'M16A4', category: 'Rifle', ammo: '556', damage: 82, fireRate: 70, burst: 3, burstDelay: 300, magSize: 30, reloadTime: 2.1, spread: 0.009, range: 260, projectileSpeed: 3.2, recoil: 0.02, mode: 'burst', sound: S.rifle, voice: { rate: 1.0, gain: 0.58, body: 'rifle' },
        model: { family: 'rifle', len: 0.48, finish: 'black', mag: 'box', stock: 'fixed', barrel: 0.24, handguard: 0.22, carry: true } },
    { id: 'tommy', name: 'Tommy Gun', category: 'Rifle', ammo: '45acp', damage: 62, fireRate: 80, magSize: 50, reloadTime: 3.0, spread: 0.035, range: 120, projectileSpeed: 2.3, recoil: 0.022, mode: 'auto', sound: S.smg, voice: { rate: 0.8, gain: 0.6, body: 'smg' },
        model: { family: 'rifle', len: 0.4, finish: 'blued', mag: 'drum', stock: 'wood', barrel: 0.14, handguard: 0.08, woodGuard: true, foregrip: true, fins: true } },

    // ---------------- Shotguns ----------------
    { id: 'shotgun', name: 'Shotgun', category: 'Shotgun', ammo: '12ga', damage: 45, pellets: 8, fireRate: 750, magSize: 8, reloadOne: 0.45, spread: 0.07, range: 70, projectileSpeed: 2.5, recoil: 0.09, mode: 'pump', sound: S.shotgun, voice: { rate: 1.0, gain: 0.65, body: 'shotgun' },
        model: { family: 'shotgun', len: 0.34, finish: 'wood', barrel: 0.3, tube: true, pump: true, stock: 'wood' } },
    { id: 'doublebarrel', name: 'Double Barrel', category: 'Shotgun', ammo: '12ga', damage: 45, pellets: 9, fireRate: 180, magSize: 2, reloadTime: 1.8, spread: 0.09, range: 60, projectileSpeed: 2.5, recoil: 0.12, mode: 'semi', sound: S.shotgun, voice: { rate: 0.9, gain: 0.7, body: 'shotgun' },
        model: { family: 'shotgun', len: 0.26, finish: 'wood', barrel: 0.4, double: true, stock: 'wood' } },
    { id: 'aa12', name: 'Auto Shotgun', category: 'Shotgun', ammo: '12ga', damage: 32, pellets: 7, fireRate: 200, magSize: 20, reloadTime: 3.0, spread: 0.085, range: 60, projectileSpeed: 2.5, recoil: 0.07, mode: 'auto', sound: S.shotgun, voice: { rate: 1.1, gain: 0.62, body: 'shotgun' },
        model: { family: 'rifle', len: 0.42, finish: 'black', mag: 'drum', stock: 'fixed', barrel: 0.14, handguard: 0.2, carry: true, fat: true } },
    { id: 'sawedoff', name: 'Sawed-Off', category: 'Shotgun', ammo: '12ga', damage: 40, pellets: 10, fireRate: 150, magSize: 2, reloadTime: 1.6, spread: 0.16, range: 35, projectileSpeed: 2.4, recoil: 0.15, mode: 'semi', sound: S.shotgun, voice: { rate: 0.85, gain: 0.75, body: 'shotgun' },
        model: { family: 'shotgun', len: 0.2, finish: 'blued', barrel: 0.18, double: true, stock: 'pistol' } },

    // ---------------- Marksman & sniper ----------------
    { id: 'hunting', name: 'Hunting Rifle', category: 'Sniper', ammo: '3006', damage: 160, fireRate: 1100, magSize: 5, reloadOne: 0.5, spread: 0.003, range: 400, projectileSpeed: 4.5, recoil: 0.1, mode: 'bolt', adsZoom: 3, scope: true, sound: S.rifle, voice: { rate: 0.8, gain: 0.7, body: 'crack' },
        model: { family: 'sniper', len: 0.36, finish: 'wood', barrel: 0.36, stock: 'wood', sight: 'scope', bolt: true } },
    { id: 'sniper', name: 'Sniper Rifle', category: 'Sniper', ammo: '338', damage: 250, fireRate: 1400, magSize: 5, reloadTime: 2.8, spread: 0.001, range: 600, projectileSpeed: 6.0, recoil: 0.14, mode: 'bolt', adsZoom: 6, scope: true, sound: S.rifle, voice: { rate: 0.7, gain: 0.8, body: 'crack' },
        model: { family: 'sniper', len: 0.42, finish: 'od', barrel: 0.42, stock: 'skeleton', sight: 'bigscope', bolt: true, bipod: true, brake: true } },
    { id: 'barrett', name: 'Barrett .50', category: 'Sniper', ammo: '50bmg', damage: 400, fireRate: 600, magSize: 10, reloadTime: 3.2, spread: 0.002, range: 700, projectileSpeed: 6.5, recoil: 0.22, mode: 'semi', adsZoom: 5, scope: true, sound: S.gun, voice: { rate: 0.55, gain: 0.9, body: 'boom' },
        model: { family: 'sniper', len: 0.5, finish: 'black', barrel: 0.48, stock: 'fixed', sight: 'bigscope', mag: 'box', bipod: true, brake: true, fat: true } },
    { id: 'dmr', name: 'Marksman Rifle', category: 'Sniper', ammo: '762', damage: 120, fireRate: 250, magSize: 10, reloadTime: 2.4, spread: 0.004, range: 400, projectileSpeed: 4.0, recoil: 0.05, mode: 'semi', adsZoom: 3, scope: true, sound: S.rifle, voice: { rate: 0.88, gain: 0.65, body: 'crack' },
        model: { family: 'rifle', len: 0.46, finish: 'tan', mag: 'box', stock: 'fixed', barrel: 0.26, handguard: 0.26, sight: 'scope' } },

    // ---------------- Heavy ----------------
    { id: 'minigun', name: 'Minigun', category: 'Heavy', ammo: '762', damage: 55, fireRate: 25, magSize: 200, reloadTime: 5.0, spread: 0.04, range: 220, projectileSpeed: 3.0, recoil: 0.012, mode: 'spin', spinUp: 0.6, sound: S.smg, voice: { rate: 1.35, gain: 0.45, body: 'rifle' },
        model: { family: 'minigun', len: 0.55, finish: 'black' } },
    { id: 'lmg', name: 'M249 SAW', category: 'Heavy', ammo: '556', damage: 72, fireRate: 70, magSize: 100, reloadTime: 4.5, spread: 0.03, range: 220, projectileSpeed: 3.0, recoil: 0.02, mode: 'auto', sound: S.rifle, voice: { rate: 1.05, gain: 0.58, body: 'rifle' },
        model: { family: 'rifle', len: 0.5, finish: 'od', mag: 'boxbelt', stock: 'fixed', barrel: 0.24, handguard: 0.16, carry: true, bipod: true, fat: true } },
    { id: 'rpg', name: 'RPG', category: 'Heavy', ammo: 'rocket', damage: 250, fireRate: 1600, magSize: 1, reloadTime: 2.5, spread: 0, range: 300, projectileSpeed: 1.2, recoil: 0.1, mode: 'semi', explosive: true, blastRadius: 6, sound: S.shotgun, voice: { rate: 0.5, gain: 0.35, body: 'launch' },
        model: { family: 'launcher', len: 0.6, finish: 'green' } },
    { id: 'gl', name: 'Grenade Launcher', category: 'Heavy', ammo: '40mm', damage: 200, fireRate: 700, magSize: 6, reloadOne: 0.6, spread: 0.004, range: 200, projectileSpeed: 1.0, recoil: 0.09, mode: 'semi', explosive: true, blastRadius: 5, gravity: 0.011, sound: S.shotgun, voice: { rate: 0.7, gain: 0.25, body: 'thunk' },
        model: { family: 'grenadelauncher', len: 0.4, finish: 'od' } }
];

export const GUNS = {};
for (const g of GUN_LIST) {
    const def = Object.assign({
        kind: 'gun',
        type: 'gun',
        pellets: 1,
        burst: 1,
        burstDelay: 0,
        reloadTime: 0,
        reloadOne: 0,
        adsZoom: g.category === 'Pistol' ? 1.15 : 1.35,
        stackable: false,
        hotbar: true
    }, g);
    def.automatic = def.mode === 'auto' || def.mode === 'spin';
    def.ammoItem = `ammo_${def.ammo}`;
    def.createData = () => ({ mag: def.magSize, chambered: true });
    GUNS[def.id] = registerItem(def);
}
export const GUN_IDS = Object.freeze(GUN_LIST.map((g) => g.id));

// Non-gun held items
registerItem({ id: 'hands', name: 'Hands', kind: 'hands', type: 'hands', damage: 0, fireRate: 350, range: 1.5, spread: 0, projectileSpeed: 0, sound: null, droppable: false });
registerItem({ id: 'spraycan', name: 'Spray Can', kind: 'tool', type: 'spray', damage: 0, fireRate: 50, range: 20, spread: 0, projectileSpeed: 0, sound: null });

export function getGun(id) {
    return GUNS[id] || null;
}

/** Every held weapon definition: hands, spray can and the 30 guns. */
export function allWeaponDefs() {
    return [getItemDef('hands'), getItemDef('spraycan'), ...GUN_IDS.map((id) => GUNS[id])];
}

/** Rounds a full reload from empty would load (ammo the gun can use). */
export function ammoDef(gun) {
    return getItemDef(gun.ammoItem);
}

// ================================================================================================
// 3D models
// ================================================================================================
//
// Every gun is built from a blueprint (`model` in GUN_LIST) by one builder per family, out of rounded and plain boxes,
// cylinders and a few lathed / extruded shapes: receivers with ejection ports and rails, slides with serrations, real
// sights (posts and notches, red dots with a glowing dot, scopes with turrets and rings), triggers in their guards,
// ribbed magazines with base plates, muzzle devices, stocks with butt pads. When it's built the parts are merged per
// material (a gun is a handful of draw calls), apart from the ones that move on their own in the viewmodel
// (gunMotion.js / game.html), each a named group with its pivot where it hinges or slides:
//   gun_mag (top of the magazine), gun_slide (slide / charging handle / bolt carrier), gun_bolt (bolt-action handle,
//   pivot on the bolt's axis: it lifts by rotation.z and draws back along z), gun_rocket, shotgun_pump, gun_barrels
//   (double barrels, pivot at the hinge: rotation.x opens them), gun_cylinder (revolver, pivot at the crane),
//   minigun_barrels.
// Wood, grips and metal get small procedural textures (grain, stippling, brushing) mapped by box projection.

const _mats = new Map();
let _tex = null;
/** The procedural textures (browser only: none under Node, where the materials are plain). */
function gunTextures() {
    if (_tex !== null) return _tex;
    if (typeof document === 'undefined') { _tex = false; return _tex; }
    const make = (w, h, draw, srgb = false) => {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        draw(c.getContext('2d'), w, h);
        const t = new THREE.CanvasTexture(c);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
        return t;
    };
    let seed = 9;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    _tex = {
        // wood grain: long streaks along u (the gun's length), a few darker rings
        grain: make(256, 256, (g, w, h) => {
            g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, w, h);
            for (let y = 0; y < h; y++) {
                const v = 200 + 40 * Math.sin(y * 0.21 + Math.sin(y * 0.05) * 3) + (rnd() - 0.5) * 30;
                g.fillStyle = `rgb(${v | 0},${v | 0},${v | 0})`;
                g.fillRect(0, y, w, 1);
            }
            for (let i = 0; i < 40; i++) {
                g.strokeStyle = `rgba(60,40,20,${0.08 + rnd() * 0.12})`;
                g.lineWidth = 1 + rnd() * 2;
                g.beginPath();
                const y = rnd() * h;
                g.moveTo(0, y);
                for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x * 0.03 + i) * 4);
                g.stroke();
            }
        }, true),
        // stippling on grips and polymer: a bump / roughness noise
        stipple: make(128, 128, (g, w, h) => {
            const img = g.createImageData(w, h);
            for (let i = 0; i < w * h; i++) {
                const v = 110 + rnd() * 145;
                img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
                img.data[i * 4 + 3] = 255;
            }
            g.putImageData(img, 0, 0);
        }),
        // brushed metal: fine streaks along the length (roughness)
        brushed: make(128, 128, (g, w, h) => {
            g.fillStyle = '#8c8c8c'; g.fillRect(0, 0, w, h);
            for (let y = 0; y < h; y++) {
                const v = 120 + (rnd() - 0.5) * 70;
                g.fillStyle = `rgb(${v | 0},${v | 0},${v | 0})`;
                g.fillRect(0, y, w, 1);
            }
        })
    };
    return _tex;
}

/** kind: 'paint' (anodised / polymer body), 'metal', 'wood', 'grip', 'dark', 'glass', 'rubber' */
function mat(color, roughness = 0.45, metalness = 0.55, kind = 'paint') {
    const key = `${color}|${roughness}|${metalness}|${kind}`;
    if (_mats.has(key)) return _mats.get(key);
    const T = gunTextures();
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
    if (T) {
        if (kind === 'wood') { m.map = T.grain; m.bumpMap = T.grain; m.bumpScale = 0.4; }
        else if (kind === 'grip' || kind === 'rubber') { m.bumpMap = T.stipple; m.bumpScale = 0.6; m.roughnessMap = T.stipple; }
        else if (kind === 'metal') { m.roughnessMap = T.brushed; }
        else if (kind === 'paint') { m.roughnessMap = T.stipple; }
    }
    if (kind === 'glass') { m.transparent = true; m.opacity = 0.55; m.envMapIntensity = 1.6; }
    _mats.set(key, m);
    return m;
}
const _glow = new Map();
function glowMat(color) {
    if (!_glow.has(color)) _glow.set(color, new THREE.MeshBasicMaterial({ color, toneMapped: false }));
    return _glow.get(color);
}

// ---- Geometry helpers (all in gun space: -Z forward) ----
const _rr = new Map();
/** A box with its four long (z) edges rounded, ends lightly chamfered. Centred. */
function roundBoxGeo(w, h, d, r) {
    r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4);
    const key = `${w.toFixed(4)}|${h.toFixed(4)}|${d.toFixed(4)}|${r.toFixed(4)}`;
    if (_rr.has(key)) return _rr.get(key);
    const s = new THREE.Shape();
    const x0 = -w / 2, y0 = -h / 2;
    s.moveTo(x0 + r, y0);
    s.lineTo(x0 + w - r, y0); s.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + r);
    s.lineTo(x0 + w, y0 + h - r); s.quadraticCurveTo(x0 + w, y0 + h, x0 + w - r, y0 + h);
    s.lineTo(x0 + r, y0 + h); s.quadraticCurveTo(x0, y0 + h, x0, y0 + h - r);
    s.lineTo(x0, y0 + r); s.quadraticCurveTo(x0, y0, x0 + r, y0);
    const bev = Math.min(r * 0.6, d * 0.2);
    const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-4, d - 2 * bev), bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev * 0.7, bevelSegments: 1, curveSegments: 3 });
    g.translate(0, 0, -(d - 2 * bev) / 2);
    _rr.set(key, g);
    return g;
}

/** Merges one group's direct meshes per material (positions, normals, box-projected uvs) into single meshes. */
function mergeByMaterial(group) {
    const byMat = new Map();
    for (const o of [...group.children]) {
        if (!o.isMesh || o.userData.keep) continue;
        o.updateMatrix();
        if (!byMat.has(o.material)) byMat.set(o.material, []);
        byMat.get(o.material).push(o);
        group.remove(o);
    }
    const nm = new THREE.Matrix3();
    for (const [material, list] of byMat) {
        let n = 0;
        const geos = list.map((o) => { const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); g.applyMatrix4(o.matrix); n += g.attributes.position.count; return g; });
        const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
        let k = 0;
        for (const g of geos) {
            if (!g.attributes.normal) g.computeVertexNormals();
            const P = g.attributes.position.array, N = g.attributes.normal.array;
            pos.set(P, k * 3);
            nor.set(N, k * 3);
            for (let i = 0; i < g.attributes.position.count; i++) {
                const ax = Math.abs(N[i * 3]), ay = Math.abs(N[i * 3 + 1]), az = Math.abs(N[i * 3 + 2]);
                const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
                // (box projection: the grain and the brushing run along the gun, ~7 repeats a metre)
                let u, v;
                if (ax >= ay && ax >= az) { u = z; v = y; } else if (ay >= az) { u = z; v = x; } else { u = x; v = y; }
                uv[(k + i) * 2] = u * 7;
                uv[(k + i) * 2 + 1] = v * 7;
            }
            k += g.attributes.position.count;
            g.dispose();
        }
        const out = new THREE.BufferGeometry();
        out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        out.computeBoundingSphere();
        const mesh = new THREE.Mesh(out, material);
        group.add(mesh);
    }
    void nm;
}

/**
 * Builds a gun. Returns { group, muzzle (local point), length, eject: { pos, dir } | null (where spent cases come out
 * and which way they fly, gun space) }.
 */
export function buildGunModel(gunOrId) {
    const gun = typeof gunOrId === 'string' ? GUNS[gunOrId] : gunOrId;
    const m = gun.model;
    const [cMain, cAccent, cMetal] = FINISH[m.finish] || FINISH.black;
    const shiny = m.finish === 'chrome' || m.finish === 'gold' || m.finish === 'stainless';
    const plastic = m.finish === 'polymer' || m.finish === 'tan' || m.finish === 'od' || m.finish === 'green';
    const body = mat(cMain, shiny ? 0.22 : plastic ? 0.62 : 0.42, plastic ? 0.08 : 0.7, shiny ? 'metal' : 'paint');
    const woodAccent = m.finish === 'wood' || m.finish === 'blued' || m.finish === 'green' || m.woodGrip || m.woodGuard || m.stock === 'wood';
    const accentIsWood = (cAccent === 0x6b3f1d || cAccent === 0x5a3418 || cAccent === 0x4a2f18 || cAccent === 0x24201c);
    const accent = accentIsWood ? mat(cAccent, 0.55, 0.0, 'wood') : mat(cAccent, 0.75, 0.05, 'grip');
    const wood = mat(accentIsWood ? cAccent : 0x6b3f1d, 0.55, 0.0, 'wood');
    const grip = mat(m.finish === 'gold' || shiny ? 0x1c1c1e : (accentIsWood ? cAccent : cAccent), 0.8, 0.05, accentIsWood && m.woodGrip ? 'wood' : 'grip');
    const metal = mat(cMetal, 0.32, 0.85, 'metal');
    const steel = mat(0x55595f, 0.3, 0.9, 'metal');
    const dark = mat(0x141517, 0.55, 0.45, 'paint');
    const black = mat(0x0b0b0c, 0.7, 0.2, 'paint');
    const rubber = mat(0x101010, 0.9, 0.0, 'rubber');
    const brass = mat(0xc8a048, 0.3, 0.9, 'metal');
    const glass = mat(0x3a5570, 0.05, 0.6, 'glass');
    const dot = glowMat(0xff2a1a);
    const tritium = glowMat(0x7dff7a);
    void woodAccent;

    const g = new THREE.Group();
    g.name = `gun_${gun.id}`;
    let cur = g;   // where new parts go (a named part while one is being built)
    const place = (o, x, y, z, rx = 0, ry = 0, rz = 0) => { o.position.set(x, y, z); o.rotation.set(rx, ry, rz); cur.add(o); return o; };
    const box = (w, h, d, x, y, z, mt, rx = 0, ry = 0, rz = 0) => place(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mt), x, y, z, rx, ry, rz);
    const rbox = (w, h, d, r, x, y, z, mt, rx = 0, ry = 0, rz = 0) => place(new THREE.Mesh(roundBoxGeo(w, h, d, r), mt), x, y, z, rx, ry, rz);
    // along z (r front, r2 back)
    const cyl = (r, len, x, y, z, mt, seg = 14, r2 = r) => place(new THREE.Mesh(new THREE.CylinderGeometry(r, r2, len, seg), mt), x, y, z, Math.PI / 2);
    const tube = (r, len, x, y, z, mt, seg = 16) => {     // a hollow end: a cylinder with a dark bore
        cyl(r, len, x, y, z, mt, seg);
        cyl(r * 0.5, 0.004, x, y, z - len / 2 - 0.0015, black, 10);
    };
    // A part drawn as its side silhouette: pts [[z, y], ...] (gun space) extruded `thick` across x, edges rounded by `bev`.
    // holes: more point lists cut through (a trigger guard's loop, a thumbhole)
    const side = (pts, thick, mt, x = 0, bev = 0.002, holes = []) => {
        const sh = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
        for (const h of holes) sh.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
        bev = Math.min(bev, thick * 0.3);
        const geo = new THREE.ExtrudeGeometry(sh, { depth: Math.max(1e-4, thick - 2 * bev), bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev, bevelSegments: 2, curveSegments: 4 });
        geo.translate(0, 0, -(thick - 2 * bev) / 2);
        geo.rotateY(-Math.PI / 2);      // shape x -> gun z, extrusion -> gun x
        return place(new THREE.Mesh(geo, mt), x, 0, 0);
    };
    // points round an arc (for smooth silhouettes): centre (z, y), radius, from / to angle (rad), n steps
    const arc = (cz, cy, r, a0, a1, n = 6) => Array.from({ length: n + 1 }, (_, i) => { const a = n > 0 ? a0 + (a1 - a0) * i / n : a0; return [cz + Math.cos(a) * r, cy + Math.sin(a) * r]; });
    const named = (name, fn, px = 0, py = 0, pz = 0) => {
        const part = new THREE.Group();
        part.name = name;
        part.position.set(px, py, pz);
        g.add(part);
        const prev = cur;
        // children are placed in gun space: the part's own origin is the pivot, so they're shifted by it
        const holder = new THREE.Group();
        holder.position.set(-px, -py, -pz);
        part.add(holder);
        cur = holder;
        const r = fn();
        cur = prev;
        return r;
    };

    // ---- Shared parts ----
    const picatinny = (len, y, z, w = 0.022) => {
        box(w, 0.006, len, 0, y + 0.003, z, dark);
        const n = Math.max(2, Math.floor(len / 0.01));
        for (let i = 0; i < n; i++) box(w + 0.002, 0.004, 0.005, 0, y + 0.008, z - len / 2 + (i + 0.5) * (len / n), dark);
    };
    const trigger = (y, z, w = 0.024, long = 0.05) => {
        // the guard: a loop from the frame round the trigger; the blade curves back
        const z0 = z - long / 2, z1 = z + long / 2, b = y - 0.03;
        side([[z1, y + 0.002], [z1, b + 0.006], ...arc(z1 - 0.008, b + 0.008, 0.008, 0, -Math.PI / 2, 3), [z0 + 0.012, b], ...arc(z0 + 0.012, b + 0.014, 0.014, -Math.PI / 2, -Math.PI, 4), [z0 - 0.002, y + 0.002]],
            w * 0.6, body, 0, 0.0015, [[[z1 - 0.004, y - 0.002], [z1 - 0.004, b + 0.005], [z0 + 0.012, b + 0.004], ...arc(z0 + 0.012, b + 0.014, 0.01, -Math.PI / 2, -Math.PI, 3), [z0 + 0.003, y - 0.002]]]);
        side([[z - 0.002, y], [z + 0.003, y], ...arc(z + 0.012, y - 0.016, 0.012, Math.PI * 0.85, Math.PI * 1.2, 3), [z + 0.006, y - 0.023], ...arc(z + 0.012, y - 0.016, 0.007, Math.PI * 1.2, Math.PI * 0.85, 3)], 0.005, steel, 0, 0.001);
    };
    const ironSights = (yTop, zFront, zRear, glowDots = false) => {
        // front post (with a dot), rear notch (two ears)
        box(0.004, 0.009, 0.006, 0, yTop + 0.0045, zFront, black);
        if (glowDots) box(0.0025, 0.0025, 0.001, 0, yTop + 0.007, zFront + 0.0032, tritium);
        box(0.005, 0.008, 0.007, -0.0055, yTop + 0.004, zRear, black);
        box(0.005, 0.008, 0.007, 0.0055, yTop + 0.004, zRear, black);
        box(0.016, 0.004, 0.008, 0, yTop + 0.002, zRear, black);
        if (glowDots) {
            box(0.0022, 0.0022, 0.001, -0.0055, yTop + 0.006, zRear + 0.0037, tritium);
            box(0.0022, 0.0022, 0.001, 0.0055, yTop + 0.006, zRear + 0.0037, tritium);
        }
    };
    const redDot = (y, z) => {
        rbox(0.03, 0.028, 0.05, 0.006, 0, y + 0.022, z, dark);
        box(0.032, 0.008, 0.036, 0, y + 0.006, z, dark);           // mount
        box(0.008, 0.008, 0.012, 0.018, y + 0.024, z + 0.004, dark); // brightness knob
        const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.022, 0.018), glass);
        lens.userData.keep = true;
        place(lens, 0, y + 0.024, z + 0.022, 0, Math.PI, 0);
        const d = place(new THREE.Mesh(new THREE.CircleGeometry(0.0016, 8), dot), 0, y + 0.024, z - 0.02, 0, Math.PI, 0);
        d.userData.keep = true;
    };
    const scope = (y, z, len, big) => {
        const r = big ? 0.022 : 0.017;
        const cy = y + r + 0.018;
        // rings and base
        for (const s of [-1, 1]) {
            box(0.018, 0.016, 0.014, 0, y + 0.008, z + s * len * 0.28, dark);
            cyl(r + 0.0035, 0.012, 0, cy, z + s * len * 0.28, dark, 16);
        }
        cyl(r * 0.85, len, 0, cy, z, dark, 20);
        cyl(r * 1.25, len * 0.22, 0, cy, z - len / 2 - len * 0.08, dark, 20, r * 0.85);   // objective bell
        cyl(r * 1.05, len * 0.18, 0, cy, z + len / 2 + len * 0.06, dark, 20, r * 0.85);   // eyepiece
        cyl(r * 1.1, 0.012, 0, cy, z + len / 2 + len * 0.15, rubber, 20);
        // turrets: elevation on top, windage on the right
        cyl(0.009, 0.016, 0, cy + r + 0.004, z, dark, 14).rotation.set(0, 0, 0);
        box(0.008, 0.016, 0.016, r + 0.004, cy, z, dark);
        const front = place(new THREE.Mesh(new THREE.CircleGeometry(r * 1.15, 20), glass), 0, cy, z - len / 2 - len * 0.19 - 0.0005, 0, Math.PI, 0);
        front.userData.keep = true;
        const back = place(new THREE.Mesh(new THREE.CircleGeometry(r * 0.9, 20), glass), 0, cy, z + len / 2 + len * 0.16);
        back.userData.keep = true;
    };
    const sight = (type, y, z, len = 0.12) => {
        if (type === 'reddot') redDot(y, z);
        else if (type === 'scope' || type === 'bigscope') scope(y, z, len, type === 'bigscope');
    };
    const flashHider = (r, z, y) => {
        // birdcage: a ring of prongs round the bore
        cyl(r * 1.25, 0.012, 0, y, z - 0.006, steel, 14);
        for (let i = 0; i < 4; i++) {
            const a = i * Math.PI / 2 + Math.PI / 4;
            box(0.004, 0.004, 0.03, Math.cos(a) * r * 1.15, y + Math.sin(a) * r * 1.15, z - 0.027, steel);
        }
        cyl(r * 1.25, 0.008, 0, y, z - 0.046, steel, 14);
        cyl(r * 0.55, 0.004, 0, y, z - 0.051, black, 10);
        return z - 0.05;
    };
    const brakeDev = (r, z, y) => {
        rbox(r * 3.4, r * 2.4, 0.06, 0.005, 0, y, z - 0.03, steel);
        for (let i = 0; i < 3; i++) {
            box(r * 3.6, r * 1.2, 0.007, 0, y, z - 0.012 - i * 0.016, black);
        }
        return z - 0.06;
    };
    const suppressorDev = (r, len, z, y) => {
        cyl(r, len, 0, y, z - len / 2, black, 20);
        cyl(r * 0.92, 0.006, 0, y, z - len - 0.003, dark, 20);
        cyl(r * 0.3, 0.003, 0, y, z - len - 0.006, black, 10);
        return z - len;
    };
    const ribbedBox = (w, h, d, x, y, z, rx, mt) => {
        // a box magazine: body, ribs down its sides, a base plate
        box(w, h, d, x, y, z, mt, rx);
        const c = Math.cos(rx), s = Math.sin(rx);
        for (const f of [-0.25, 0.1, 0.4]) {
            box(w + 0.002, h * 0.7, 0.003, x, y + s * (d * f), z + c * (d * f), mt, rx);
        }
        box(w + 0.004, 0.008, d + 0.006, x, y - c * (h / 2), z + s * (h / 2), black, rx);
    };

    // Magazine variants, built with their top at (0, y, z) of the mag well (the pivot of gun_mag)
    const magParts = (type, z, y) => {
        if (type === 'curved') {
            // banana: two arcs sweeping forward, a rib down each side, the base plate
            const R = 0.2, cz = z - R - 0.02, cy = y + 0.01;
            const outer = arc(cz, cy, R + 0.02, -0.06, -0.85, 8), inner = arc(cz, cy, R - 0.02, -0.85, -0.06, 8);
            side([...outer, ...inner], 0.024, dark, 0, 0.003);
            side([...arc(cz, cy, R + 0.004, -0.12, -0.8, 8), ...arc(cz, cy, R - 0.004, -0.8, -0.12, 8)], 0.026, black, 0, 0.001);
            const e = arc(cz, cy, R + 0.024, -0.86, -0.86, 0)[0], f = arc(cz, cy, R - 0.024, -0.86, -0.86, 0)[0];
            const ang = -0.86 + Math.PI / 2;
            const ex = [e[0] + Math.cos(ang) * 0.008, e[1] + Math.sin(ang) * 0.008], fx = [f[0] + Math.cos(ang) * 0.008, f[1] + Math.sin(ang) * 0.008];
            side([e, f, fx, ex], 0.028, black, 0, 0.002);
        } else if (type === 'box') {
            ribbedBox(0.022, 0.11, 0.034, 0, y - 0.055, z, 0, dark);
            // the top round showing
            box(0.008, 0.006, 0.026, 0, y + 0.001, z, brass);
        } else if (type === 'drum') {
            const d = place(new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.04, 24), dark), 0, y - 0.072, z, 0, 0, Math.PI / 2);
            void d;
            cyl(0.015, 0.012, 0.024, y - 0.072, z, steel, 12).rotation.set(0, 0, Math.PI / 2);
            box(0.018, 0.03, 0.028, 0, y - 0.012, z, dark);
            for (let i = 0; i < 8; i++) {
                const a = (i / 8) * Math.PI * 2;
                box(0.044, 0.004, 0.012, 0, y - 0.072 + Math.sin(a) * 0.052, z + Math.cos(a) * 0.052, black, -a);
            }
        } else if (type === 'boxbelt') {
            const can = mat(0x3d4430, 0.75, 0.1, 'grip');
            rbox(0.06, 0.08, 0.075, 0.006, 0.03, y - 0.05, z, can);
            box(0.064, 0.006, 0.079, 0.03, y - 0.008, z, black);
            for (let i = 0; i < 6; i++) box(0.012, 0.012, 0.006, 0.0, y + 0.005, z - 0.03 + i * 0.012, brass);
        } else if (type === 'grip') {
            box(0.022, 0.012, 0.032, 0, y - 0.006, z, black);
        } else if (type === 'pistol') {
            box(0.021, 0.08, 0.029, 0, y - 0.04, z, black);
            box(0.026, 0.009, 0.035, 0, y - 0.083, z + 0.002, black);
        } else if (type === 'pistolext') {
            box(0.021, 0.13, 0.029, 0, y - 0.065, z, black);
            box(0.026, 0.01, 0.035, 0, y - 0.132, z + 0.002, black);
        }
    };
    // A magazine as gun_mag: pivot at the top of the mag well, built in its own frame there, tilted by `rx` inside
    const magAt = (type, z, y, rx = 0) => {
        const part = new THREE.Group();
        part.name = 'gun_mag';
        part.position.set(0, y, z);
        g.add(part);
        const inner = new THREE.Group();
        inner.rotation.x = rx;
        part.add(inner);
        const prev = cur;
        cur = inner;
        magParts(type, 0, 0);
        cur = prev;
        return part;
    };

    const stock = (type, y, z0, h) => {
        if (type === 'wood') {
            // a wrist from the receiver sweeping down into the butt, a comb along the top, the butt plate
            const t = y + h * 0.45, b = y - h * 0.45, L = 0.24;
            side([[z0 - 0.01, t], [z0 + 0.05, t - 0.004], [z0 + L, t - 0.012], [z0 + L, b - 0.07], [z0 + L * 0.78, b - 0.062], [z0 + 0.07, b - 0.012], [z0 + 0.03, b], [z0 - 0.01, b]], 0.038, wood, 0, 0.009);
            side([[z0 + L - 0.001, t - 0.012], [z0 + L + 0.012, t - 0.013], [z0 + L + 0.012, b - 0.071], [z0 + L - 0.001, b - 0.07]], 0.04, rubber, 0, 0.004);
        } else if (type === 'fixed') {
            // an A2-style stock: tapering tube to a tall butt, a trap door, the pad
            const t = y + h * 0.42, b = y - h * 0.42, L = 0.2;
            side([[z0 - 0.01, t], [z0 + L, t + 0.004], [z0 + L, b - 0.05], [z0 + L * 0.55, b - 0.034], [z0 + 0.02, b], [z0 - 0.01, b]], 0.034, body, 0, 0.007);
            side([[z0 + L - 0.001, t + 0.004], [z0 + L + 0.014, t + 0.004], [z0 + L + 0.014, b - 0.05], [z0 + L - 0.001, b - 0.05]], 0.036, rubber, 0, 0.004);
            box(0.0345, 0.003, 0.05, 0, b - 0.03, z0 + L - 0.04, black, -0.25);
        } else if (type === 'folding' || type === 'skeleton') {
            // a frame: two struts and a butt plate (skeleton: with an open middle)
            box(0.008, 0.008, 0.17, -0.014, y + 0.012, z0 + 0.085, steel);
            box(0.008, 0.008, 0.17, -0.014, y - 0.03, z0 + 0.085, steel, -0.08);
            box(0.008, 0.05, 0.008, -0.014, y - 0.01, z0 + 0.02, steel);
            rbox(0.03, h * 1.25, 0.016, 0.006, -0.01, y - 0.014, z0 + 0.175, rubber);
            if (type === 'skeleton') box(0.012, 0.012, 0.05, -0.014, y + 0.02, z0 + 0.15, body);
        } else if (type === 'pistol') {
            rbox(0.028, 0.08, 0.04, 0.01, 0, y - 0.05, z0 + 0.03, wood, 0.5);
        }
    };
    const pistolGrip = (y, z, rx = -0.25, mt = grip, h = 0.09, w = 0.03) => {
        // side silhouette: front strap with finger grooves, the back strap, raked back by -rx
        const k = Math.tan(-rx);
        const at = (dz, dy) => [z + dz + (y - (y + dy)) * k, y + dy];
        const front = [];
        for (let i = 0; i <= 9; i++) { const t = i / 9; front.push(at(-0.017 + 0.0025 * Math.sin(t * Math.PI * 3) ** 2, -t * (h - 0.006))); }
        const pts = [at(0.02, 0.004), at(-0.018, 0.004), ...front, at(-0.016, -h), at(0.014, -h), at(0.021, -h + 0.01), at(0.019, -h * 0.5), at(0.022, -0.01)];
        side(pts, w, mt, 0, 0.006);
        side([at(-0.017, -h + 0.002), at(0.016, -h + 0.002), at(0.017, -h - 0.006), at(-0.018, -h - 0.006)], w + 0.002, black, 0, 0.0015);
    };

    let muzzleZ = 0, muzzleY = 0.03, length = 0.2;
    let eject = null;
    const ejectAt = (x, y, z) => { eject = { pos: new THREE.Vector3(x, y, z), dir: new THREE.Vector3(1, 0.55, 0.25).normalize() }; };

    switch (m.family) {
        case 'pistol': {
            const L = m.len, H = m.h;
            const top = 0.035 + H / 2;
            // slide: rounded, serrations at the back, ejection port, front and rear sights
            named('gun_slide', () => {
                rbox(0.027, H, L, 0.006, 0, 0.035, -L / 2 + 0.03, m.finish === 'polymer' ? metal : body);
                if (m.triangular) {
                    rbox(0.022, 0.012, L * 0.95, 0.004, 0, top + 0.002, -L / 2 + 0.03, body);
                    picatinny(L * 0.3, top + 0.006, -L * 0.2);
                }
                for (let i = 0; i < 7; i++) box(0.0285, H * 0.6, 0.0022, 0, 0.033, 0.016 - i * 0.0055, black);
                box(0.0015, H * 0.45, 0.034, 0.0135, 0.039, -0.045, black);      // ejection port
                box(0.003, H * 0.3, 0.03, 0.012, 0.039, -0.045, brass);         // the case showing in the port
                ironSights(top, -L + 0.045, 0.012, true);
                // barrel crown in the slide's nose
                cyl(0.0075, 0.006, 0, 0.037, -L + 0.028, metal);
                cyl(0.004, 0.004, 0, 0.037, -L + 0.025, black, 10);
            }, 0, 0.035, 0);
            // frame with a rail under the dust cover, the grip with stippling, beavertail, mag release
            rbox(0.026, 0.024, L * 0.78, 0.006, 0, 0.006, -L * 0.37 + 0.02, body);
            box(0.022, 0.006, L * 0.25, 0, -0.008, -L * 0.62, body);                   // accessory rail under the dust cover
            for (let i = 0; i < 3; i++) box(0.023, 0.003, 0.004, 0, -0.011, -L * 0.62 - L * 0.08 + i * L * 0.08, black);
            rbox(0.024, 0.01, 0.03, 0.004, 0, 0.016, 0.022, body, -0.3);      // beavertail
            pistolGrip(0.012, 0.006, -0.22, m.woodGrip ? wood : grip, 0.09, 0.028);
            box(0.026, 0.007, 0.007, 0, 0.0, -0.016, steel);                  // mag release
            box(0.004, 0.006, 0.02, 0.014, 0.018, -0.02, steel);              // slide stop
            if (m.woodGrip) box(0.012, 0.012, 0.006, 0, 0.055, 0.035, steel, 0.5);   // hammer (1911)
            if (m.selector) box(0.006, 0.012, 0.008, 0.014, 0.012, 0.01, mat(0xb0281e, 0.5, 0.3));
            trigger(0.006, -0.028);
            magAt(m.extMag ? 'pistolext' : 'pistol', 0.004, 0.02, -0.25);
            muzzleZ = -L + 0.025;
            muzzleY = 0.037;
            if (m.suppressor) muzzleZ = suppressorDev(0.016, m.suppressor, muzzleZ, muzzleY);
            if (m.sight === 'reddot') redDot(top - 0.002, -L * 0.42);   // (a slide-mounted dot, gunMods.js)
            ejectAt(0.016, 0.042, -0.045);
            break;
        }
        case 'revolver': {
            const L = m.len;
            // frame, barrel with a full lug and a rib, front blade, the cylinder on its crane, hammer, wood grips
            rbox(0.022, 0.05, 0.03, 0.006, 0, 0.032, 0.004, body);                            // frame behind the cylinder
            rbox(0.022, 0.014, 0.06, 0.004, 0, 0.064, -0.03, body);                           // top strap
            rbox(0.022, 0.012, 0.06, 0.004, 0, 0.008, -0.03, body);                           // under the cylinder
            cyl(0.0105, L * 0.55, 0, 0.044, -0.058 - L * 0.275, metal, 16);
            rbox(0.012, 0.022, L * 0.55, 0.004, 0, 0.03, -0.058 - L * 0.275, metal);    // underlug
            box(0.008, 0.008, L * 0.55, 0, 0.057, -0.058 - L * 0.275, metal);            // vent rib
            box(0.004, 0.012, 0.012, 0, 0.065, -0.058 - L * 0.52, black);
            box(0.012, 0.006, 0.016, 0, 0.064, 0.01, black);                             // rear notch
            named('gun_cylinder', () => {
                const cz = -0.035;
                cyl(0.025, 0.044, 0, 0.038, cz, metal, 18);
                for (let i = 0; i < 6; i++) {
                    const a = (i / 6) * Math.PI * 2;
                    box(0.0025, 0.007, 0.032, Math.cos(a) * 0.0245, 0.038 + Math.sin(a) * 0.0245, cz, steel, 0, 0, a);     // flutes
                    cyl(0.0055, 0.003, Math.cos(a + 0.52) * 0.015, 0.038 + Math.sin(a + 0.52) * 0.015, cz - 0.022, black, 8);   // chambers
                }
                cyl(0.003, 0.05, 0, 0.022, cz - 0.04, steel, 8);                         // ejector rod
            }, 0, 0.02, -0.01);
            box(0.008, 0.016, 0.016, 0, 0.063, 0.024, steel, 0.5);                       // hammer
            rbox(0.028, 0.095, 0.038, 0.012, 0, -0.035, 0.03, wood, -0.35);
            trigger(0.01, -0.012, 0.02, 0.04);
            muzzleZ = -0.058 - L * 0.55;
            muzzleY = 0.044;
            break;
        }
        case 'smg':
        case 'rifle': {
            const L = m.len;
            const H = m.fat ? 0.068 : (m.boxy ? 0.056 : 0.048);
            const isAK = m.woodGuard && m.mag === 'curved';
            const isTommy = m.fins;
            const topY = 0.03 + H / 2;
            const magZ = m.mag === 'drum' ? -0.1 : -Math.min(0.1, 0.055 + L * 0.06);   // the mag well, just ahead of the trigger
            // upper and lower receiver
            rbox(m.boxy ? 0.042 : 0.032, H * 0.55, L, 0.006, 0, 0.03 + H * 0.22, -L / 2 + 0.06, body);
            rbox(m.boxy ? 0.044 : 0.034, H * 0.5, L * 0.6, 0.006, 0, 0.03 - H * 0.24, -L * 0.3 + 0.06, body);
            if (m.angular) rbox(0.034, 0.034, L * 0.38, 0.008, 0, -0.004, -L * 0.26, body, 0.4);
            // ejection port on the right, a forward assist / dust cover
            box(0.0015, H * 0.28, 0.05, (m.boxy ? 0.021 : 0.016) + 0.0005, 0.03 + H * 0.1, -0.03, black);
            if (!isAK && !isTommy && !m.boxy) box(0.008, 0.012, 0.016, 0.019, 0.03 + H * 0.15, 0.005, body);
            // the charging handle / bolt (gun_slide): racked after an empty magazine
            named('gun_slide', () => {
                if (isAK || m.boxy || isTommy) {
                    box(0.016, 0.008, 0.012, (m.boxy ? 0.025 : 0.022), 0.03 + H * 0.2, -0.025, steel);     // side knob
                    box(0.002, H * 0.22, 0.035, (m.boxy ? 0.0215 : 0.0165), 0.03 + H * 0.12, -0.03, metal); // carrier in the port
                } else {
                    box(0.024, 0.008, 0.03, 0, topY + 0.001, 0.045, dark);                                 // T handle at the back
                    box(0.034, 0.006, 0.008, 0, topY + 0.001, 0.058, dark);
                    box(0.002, H * 0.22, 0.035, 0.0165, 0.03 + H * 0.1, -0.03, metal);
                }
            }, 0, topY, 0);
            if (isAK) rbox(0.036, 0.012, L * 0.5, 0.005, 0, topY + 0.003, -L * 0.22 + 0.04, body);        // dust cover ridge
            // pistol grip, trigger, safety
            pistolGrip(0.008, 0.032, -0.22, isAK ? wood : grip);
            trigger(0.008, -0.012);
            box(0.003, 0.006, 0.012, 0.018, 0.02, 0.012, steel);
            // handguard: wood (AK, Tommy) or a vented / railed tube
            const hg = m.handguard || 0;
            const hz = -L + 0.06 - hg / 2;
            if (hg) {
                if (m.woodGuard) {
                    rbox(0.036, H * 0.75, hg, 0.012, 0, 0.022, hz, wood);
                    if (isAK) rbox(0.024, 0.016, hg * 0.85, 0.007, 0, 0.022 + H * 0.45, hz, wood);          // upper guard round the gas tube
                } else {
                    rbox(0.036, H * 0.78, hg, 0.014, 0, 0.026, hz, body);
                    for (let i = 0; i < Math.floor(hg / 0.03); i++) {
                        const z = hz - hg / 2 + 0.02 + i * 0.03;
                        box(0.0375, 0.008, 0.014, 0, 0.022, z, black);                                       // M-LOK slots
                    }
                    picatinny(hg * 0.95, 0.026 + H * 0.39, hz);
                }
            }
            if (!m.woodGuard && !m.boxy) picatinny(L * 0.5, topY, -L * 0.2);
            // barrel, gas block / front sight post, muzzle device
            const bLen = m.barrel || 0.1;
            const bz = -L + 0.06 - hg;
            const br = m.fat ? 0.01 : 0.0075;
            cyl(br, bLen, 0, 0.032, bz - bLen / 2, metal, 14);
            if (isAK) {
                cyl(0.006, hg + 0.04, 0, 0.032 + H * 0.45, bz + hg / 2 - 0.02, metal, 10);                   // gas tube
                box(0.014, 0.03, 0.018, 0, 0.042, bz - bLen * 0.75, metal);                                   // front sight block
                box(0.003, 0.012, 0.003, 0, 0.063, bz - bLen * 0.75, black);
            } else if (!m.boxy && !isTommy) {
                box(0.016, 0.022, 0.016, 0, 0.038, bz - 0.02, dark);                                          // gas block
                if (!m.sight && !m.carry) box(0.004, 0.03, 0.006, 0, 0.06, bz - 0.02, black);               // front post
            }
            muzzleZ = bz - bLen;
            muzzleY = 0.032;
            if (isTommy) {
                for (let i = 0; i < 7; i++) cyl(0.014, 0.004, 0, 0.032, bz - 0.01 - i * 0.01, metal, 16);    // cooling fins
                rbox(0.032, 0.012, 0.03, 0.006, 0, 0.044, muzzleZ - 0.015, metal);                            // compensator
                muzzleZ -= 0.03;
            } else if (!m.boxy || m.barrel > 0.045) {
                muzzleZ = m.fat ? brakeDev(br, muzzleZ, muzzleY) : flashHider(br, muzzleZ, muzzleY);
            } else {
                cyl(br * 1.5, 0.012, 0, 0.032, muzzleZ - 0.006, steel, 12);
                muzzleZ -= 0.012;
            }
            if (m.foregrip) {
                rbox(0.026, 0.06, 0.034, 0.012, 0, -0.012, -L + 0.06 - 0.045, wood, 0.15);
                for (let i = 0; i < 3; i++) box(0.028, 0.004, 0.03, 0, -0.0 - i * 0.016, -L + 0.06 - 0.045, black, 0.15);
            }
            if (m.mag === 'grip') magAt('grip', 0.04, -0.075, -0.22);
            else magAt(m.mag, magZ, -0.008, m.mag === 'box' ? 0.08 : 0);
            if (m.mag !== 'grip') rbox(0.03, 0.022, 0.044, 0.005, 0, 0.002, magZ, body);   // mag well
            stock(m.stock, 0.03, 0.06, H);
            if (m.carry) {
                rbox(0.016, 0.024, L * 0.42, 0.004, 0, topY + 0.016, -L * 0.18, body);
                box(0.012, 0.016, 0.02, 0, topY + 0.004, -L * 0.02, body);
                box(0.012, 0.016, 0.02, 0, topY + 0.004, -L * 0.36, body);
                box(0.004, 0.036, 0.006, 0, 0.068, bz - 0.02, black);
            }
            if (m.sight) sight(m.sight, topY + 0.008 + (m.carry ? 0.024 : 0), -L * 0.28, 0.14);
            else if (!m.carry && (isAK || m.boxy || isTommy)) ironSights(topY, bz - bLen * 0.75, -0.01);
            if (m.bipod) {
                for (const s of [-1, 1]) box(0.006, 0.1, 0.006, s * 0.018, -0.02, bz + 0.03, steel, 0.5, 0, -s * 0.2);
                box(0.03, 0.012, 0.016, 0, 0.022, bz + 0.03, dark);
            }
            if (m.mag === 'boxbelt') for (let i = 0; i < 5; i++) box(0.01, 0.012, 0.005, 0.02, 0.02 + i * 0.004, magZ - 0.01 + i * 0.006, brass);
            ejectAt((m.boxy ? 0.024 : 0.019), 0.03 + H * 0.12, -0.03);
            break;
        }
        case 'bullpup': {
            const L = m.len;
            const isP90 = m.mag === 'top';
            const shell = isP90 ? mat(cMain, 0.6, 0.08, 'grip') : body;
            rbox(0.046, 0.072, L, 0.014, 0, 0.022, -L / 2 + 0.15, shell);
            rbox(0.05, 0.03, L * 0.35, 0.012, 0, -0.012, 0.15 - L * 0.17, shell);            // stock / butt
            box(0.052, 0.08, 0.014, 0, 0.014, 0.15 + 0.006, rubber);
            pistolGrip(-0.005, -0.03, -0.2, grip);
            trigger(-0.005, -0.065, 0.026, 0.07);
            if (isP90) {
                // the thumbhole frame round the grip and the clear magazine on top
                rbox(0.04, 0.016, 0.12, 0.006, 0, -0.078, -0.04, shell);
                box(0.04, 0.09, 0.016, 0, -0.035, 0.02, shell, 0.3);
                named('gun_mag', () => {
                    box(0.034, 0.016, L * 0.62, 0, 0.066, -L / 2 + 0.17, mat(0x2b2f33, 0.15, 0.3, 'glass'));
                    for (let i = 0; i < 10; i++) box(0.01, 0.008, 0.012, 0, 0.064, -L / 2 + 0.17 - L * 0.28 + i * L * 0.056, brass);
                }, 0, 0.066, -L / 2 + 0.17);
            } else {
                magAt(m.mag, 0.09, -0.012, 0.05);
            }
            if (m.carry) {
                rbox(0.016, 0.04, L * 0.56, 0.005, 0, 0.078, -L / 2 + 0.12, shell);
                box(0.004, 0.02, 0.006, 0, 0.1, -L + 0.18, black);
                box(0.012, 0.012, 0.012, 0, 0.1, 0.02, black);
            }
            if (m.sight) sight(m.sight, 0.06, -0.06, 0.1);
            named('gun_slide', () => box(0.014, 0.008, 0.012, 0.025, 0.04, -L * 0.45, steel), 0, 0.04, 0);
            cyl(0.008, 0.07, 0, 0.03, -L + 0.11, metal);
            muzzleZ = flashHider(0.008, -L + 0.075, 0.03);
            muzzleY = 0.03;
            ejectAt(0.025, 0.03, 0.07);
            break;
        }
        case 'shotgun': {
            const L = m.len;
            const bl = m.barrel;
            if (m.double) {
                // break action: receiver, top lever, two triggers; the barrels hinge open (gun_barrels)
                rbox(0.04, 0.048, 0.08, 0.01, 0, 0.026, -0.05, metal);
                box(0.008, 0.006, 0.03, 0.008, 0.052, -0.02, steel, 0, 0.4);
                box(0.005, 0.02, 0.006, 0, -0.004, -0.04, steel, 0.35);
                box(0.005, 0.02, 0.006, 0, -0.004, -0.026, steel, 0.35);
                box(0.024, 0.005, 0.05, 0, -0.02, -0.035, metal);
                named('gun_barrels', () => {
                    cyl(0.0115, bl, -0.0115, 0.036, -0.09 - bl / 2, metal, 16);
                    cyl(0.0115, bl, 0.0115, 0.036, -0.09 - bl / 2, metal, 16);
                    cyl(0.0065, 0.004, -0.0115, 0.036, -0.09 - bl - 0.001, black, 10);
                    cyl(0.0065, 0.004, 0.0115, 0.036, -0.09 - bl - 0.001, black, 10);
                    box(0.006, 0.006, bl, 0, 0.05, -0.09 - bl / 2, metal);                         // rib
                    box(0.003, 0.003, 0.003, 0, 0.055, -0.09 - bl + 0.005, brass);                  // bead
                    rbox(0.034, 0.024, Math.min(0.16, bl * 0.5), 0.01, 0, 0.012, -0.09 - 0.08, wood); // fore-end
                    // the shells in the chambers (show when it's broken open)
                    cyl(0.0105, 0.012, -0.0115, 0.036, -0.088, mat(0xb02a20, 0.5, 0.1), 12);
                    cyl(0.0105, 0.012, 0.0115, 0.036, -0.088, mat(0xb02a20, 0.5, 0.1), 12);
                    cyl(0.011, 0.003, -0.0115, 0.036, -0.0815, brass, 12);
                    cyl(0.011, 0.003, 0.0115, 0.036, -0.0815, brass, 12);
                }, 0, 0.012, -0.08);
                muzzleZ = -0.09 - bl;
                muzzleY = 0.036;
            } else {
                // pump: receiver with its loading port, barrel and tube, the pump (shotgun_pump), bead sight
                rbox(0.038, 0.052, 0.15, 0.01, 0, 0.026, -0.04, body);
                box(0.0015, 0.018, 0.05, 0.0195, 0.03, -0.05, black);           // ejection port
                box(0.026, 0.0015, 0.06, 0, 0.0, -0.05, black);                 // loading port
                cyl(0.011, bl, 0, 0.042, -0.115 - bl / 2, metal, 16);
                cyl(0.0068, 0.004, 0, 0.042, -0.115 - bl - 0.001, black, 10);
                box(0.005, 0.004, bl * 0.95, 0, 0.055, -0.115 - bl / 2, metal);  // vent rib
                box(0.003, 0.003, 0.003, 0, 0.059, -0.115 - bl + 0.006, brass);
                if (m.tube) {
                    cyl(0.0095, bl * 0.82, 0, 0.017, -0.115 - bl * 0.41, metal, 14);
                    cyl(0.0105, 0.012, 0, 0.017, -0.115 - bl * 0.82, steel, 14);  // cap
                }
                if (m.pump) {
                    const pz = -0.115 - bl * 0.32;
                    const pump = new THREE.Group();
                    pump.name = 'shotgun_pump';
                    pump.position.set(0, 0.02, pz);
                    g.add(pump);
                    const pm = new THREE.Mesh(roundBoxGeo(0.036, 0.032, 0.11, 0.012), wood);
                    pump.add(pm);
                    for (let i = 0; i < 6; i++) {
                        const r = new THREE.Mesh(new THREE.BoxGeometry(0.0375, 0.026, 0.004), black);
                        r.position.z = -0.04 + i * 0.016;
                        pump.add(r);
                    }
                }
                trigger(0.006, -0.0, 0.024, 0.05);
                muzzleZ = -0.115 - bl;
                muzzleY = 0.042;
            }
            stock(m.stock, 0.02, 0.03, 0.06);
            if (m.stock === 'wood') rbox(0.028, 0.075, 0.04, 0.012, 0, -0.022, 0.045, wood, -0.35);   // wrist
            if (!m.double) ejectAt(0.02, 0.03, -0.05);
            break;
        }
        case 'sniper': {
            const L = m.len;
            const H = m.fat ? 0.062 : 0.042;
            const woodStock = m.stock === 'wood';
            // stock / chassis, receiver, fluted heavy barrel, bolt (gun_bolt), muzzle brake, scope, bipod
            if (woodStock) {
                rbox(0.04, H * 1.05, L + 0.05, 0.014, 0, 0.018, -L / 2 + 0.07, wood);
                rbox(0.04, 0.07, 0.24, 0.014, 0, 0.0, 0.17, wood, -0.06);
                box(0.042, 0.075, 0.014, 0, -0.005, 0.29, rubber, -0.06);
            } else {
                rbox(0.036, H, L, 0.008, 0, 0.028, -L / 2 + 0.06, body);
                stock(m.stock, 0.03, 0.06, H);
                picatinny(L * 0.6, 0.028 + H / 2, -L * 0.25);
            }
            rbox(0.03, 0.03, 0.14, 0.012, 0, 0.044 + (woodStock ? 0.004 : 0), -0.03, metal);          // receiver
            box(0.0015, 0.014, 0.05, 0.0155, 0.048, -0.02, black);
            pistolGrip(0.005, 0.03, -0.25, woodStock ? wood : grip);
            trigger(0.005, -0.01);
            const bl = m.barrel;
            const bz = -L + 0.06;
            const br = m.fat ? 0.012 : 0.0095;
            cyl(br, bl, 0, 0.04, bz - bl / 2, metal, 16);
            if (!woodStock) for (let i = 0; i < 6; i++) {
                const a = (i / 6) * Math.PI * 2;
                box(0.002, 0.002, bl * 0.6, Math.cos(a) * br, 0.04 + Math.sin(a) * br, bz - bl * 0.45, black);      // flutes
            }
            muzzleZ = bz - bl;
            muzzleY = 0.04;
            if (m.brake) muzzleZ = brakeDev(br, muzzleZ, muzzleY);
            else { cyl(br * 1.2, 0.01, 0, 0.04, muzzleZ - 0.005, steel); cyl(br * 0.5, 0.003, 0, 0.04, muzzleZ - 0.011, black, 10); muzzleZ -= 0.01; }
            if (m.bolt) named('gun_bolt', () => {
                cyl(0.009, 0.06, 0, 0.044, -0.02, steel, 12);
                box(0.034, 0.006, 0.006, 0.02, 0.044, 0.004, steel, 0, 0, -0.25);
                place(new THREE.Mesh(new THREE.SphereGeometry(0.0095, 10, 8), black), 0.038, 0.039, 0.004);
            }, 0, 0.044, 0);
            if (m.mag) magAt(m.mag, -0.07, 0.015);
            sight(m.sight, 0.044 + (woodStock ? 0.004 : 0) + 0.012, -0.03, m.sight === 'bigscope' ? 0.22 : 0.17);
            if (m.bipod) {
                for (const s of [-1, 1]) {
                    box(0.006, 0.11, 0.006, s * 0.02, -0.025, bz + 0.035, steel, 0.45, 0, -s * 0.18);
                    box(0.01, 0.01, 0.014, s * 0.03, -0.07, bz + 0.005, rubber);
                }
                box(0.034, 0.014, 0.018, 0, 0.02, bz + 0.04, dark);
            }
            ejectAt(0.017, 0.048, -0.02);
            break;
        }
        case 'minigun': {
            const L = m.len;
            // motor housing, the barrel cluster (spins: minigun_barrels), clamps, grips, feed chute, ammo can
            rbox(0.09, 0.09, 0.2, 0.02, 0, 0.02, 0.02, body);
            cyl(0.04, 0.05, 0, 0.02, -0.1, dark, 18);
            const barrels = new THREE.Group();
            barrels.name = 'minigun_barrels';
            barrels.position.set(0, 0.02, -0.12);
            g.add(barrels);
            for (let i = 0; i < 6; i++) {
                const a = (i / 6) * Math.PI * 2;
                const b = new THREE.Mesh(new THREE.CylinderGeometry(0.0068, 0.0068, L * 0.75, 10), metal);
                b.rotation.x = Math.PI / 2;
                b.position.set(Math.cos(a) * 0.024, Math.sin(a) * 0.024, -L * 0.375);
                barrels.add(b);
                const bore = new THREE.Mesh(new THREE.CircleGeometry(0.0035, 8), black);
                bore.position.set(Math.cos(a) * 0.024, Math.sin(a) * 0.024, -L * 0.75 - 0.0005);
                bore.rotation.y = Math.PI;
                barrels.add(bore);
            }
            for (const z of [-0.02, -L * 0.4, -L * 0.72]) {
                const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.014, 18), dark);
                ring.rotation.x = Math.PI / 2;
                ring.position.z = z;
                barrels.add(ring);
            }
            const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, L * 0.75, 8), steel);
            spindle.rotation.x = Math.PI / 2;
            spindle.position.z = -L * 0.375;
            barrels.add(spindle);
            pistolGrip(-0.02, 0.06, -0.15, grip, 0.1);
            trigger(-0.022, 0.025);
            rbox(0.03, 0.03, 0.14, 0.01, 0, 0.085, 0.0, dark);                                // carry handle
            box(0.012, 0.03, 0.012, 0, 0.068, -0.05, dark);
            box(0.012, 0.03, 0.012, 0, 0.068, 0.05, dark);
            const can = mat(0x3d4430, 0.75, 0.1, 'grip');
            rbox(0.07, 0.09, 0.1, 0.008, 0.075, -0.03, 0.05, can);
            box(0.03, 0.02, 0.06, 0.04, 0.01, -0.02, dark, 0, 0, -0.5);                       // feed chute
            for (let i = 0; i < 4; i++) box(0.014, 0.008, 0.006, 0.05 - i * 0.008, 0.03 + i * 0.004, -0.04 + i * 0.01, brass);
            muzzleZ = -0.12 - L * 0.75;
            muzzleY = 0.02;
            ejectAt(-0.04, -0.02, -0.02);
            if (eject) eject.dir.set(-0.3, -1, 0.2).normalize();
            break;
        }
        case 'launcher': {
            // RPG-7: tube with the venturi flare behind, wooden heat guards, two grips, the optic, the warhead
            cyl(0.026, 0.62, 0, 0.02, -0.06, body, 18);
            cyl(0.045, 0.1, 0, 0.02, 0.27, body, 18, 0.028);                                   // flared exhaust
            cyl(0.02, 0.004, 0, 0.02, 0.322, black, 14);
            rbox(0.06, 0.06, 0.16, 0.026, 0, 0.02, -0.02, wood);                               // heat shield
            box(0.03, 0.08, 0.035, 0, -0.04, -0.02, grip, 0.2);
            box(0.03, 0.08, 0.035, 0, -0.04, 0.1, grip, 0.2);
            trigger(-0.005, -0.05);
            rbox(0.02, 0.04, 0.07, 0.006, -0.035, 0.06, -0.04, dark);                          // PGO-7 optic
            box(0.004, 0.03, 0.004, 0, 0.06, -0.32, black);
            named('gun_rocket', () => {
                const head = mat(0x4a5d3b, 0.45, 0.4, 'paint');
                cyl(0.016, 0.08, 0, 0.02, -0.39, head, 12);
                place(new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.1, 16), head), 0, 0.02, -0.48, -Math.PI / 2);
                cyl(0.045, 0.06, 0, 0.02, -0.405, head, 16, 0.025);
                place(new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.03, 10), steel), 0, 0.02, -0.545, -Math.PI / 2);
            });
            muzzleZ = -0.37;
            muzzleY = 0.02;
            break;
        }
        case 'grenadelauncher': {
            // M32-style: the revolving cylinder with six chambers, barrel with its rail, folding stock
            cyl(0.06, 0.12, 0, 0.02, -0.08, body, 18);
            for (let i = 0; i < 6; i++) {
                const a = (i / 6) * Math.PI * 2;
                cyl(0.017, 0.004, Math.cos(a) * 0.036, 0.02 + Math.sin(a) * 0.036, -0.141, brass, 12);
                box(0.006, 0.012, 0.11, Math.cos(a + 0.52) * 0.06, 0.02 + Math.sin(a + 0.52) * 0.06, -0.08, dark, 0, 0, a + 0.52);
            }
            tube(0.024, 0.2, 0, 0.056, -0.24, metal);
            picatinny(0.16, 0.08, -0.22);
            box(0.03, 0.012, 0.2, 0, 0.032, -0.22, body);
            pistolGrip(0.0, 0.03, -0.22);
            rbox(0.028, 0.06, 0.034, 0.01, 0, -0.035, -0.22, grip, 0.25);
            trigger(0.0, -0.01);
            stock('folding', 0.02, 0.05, 0.05);
            redDot(0.09, -0.15);
            muzzleZ = -0.34;
            muzzleY = 0.056;
            break;
        }
        default:
            box(0.03, 0.05, 0.25, 0, 0.03, -0.1, body);
            muzzleZ = -0.23;
    }
    // attachments any family can carry (gunMods.js sets these on the blueprint): a can on the muzzle, a vertical grip and a
    // laser module under the barrel
    if (m.suppressor && m.family !== 'pistol') muzzleZ = suppressorDev(m.family === 'sniper' ? 0.018 : 0.016, m.suppressor, muzzleZ, muzzleY);
    if (m.vgrip) {
        const z = muzzleZ * 0.6;
        rbox(0.024, 0.068, 0.03, 0.01, 0, muzzleY - 0.062, z, grip, 0.08);
        box(0.02, 0.008, 0.04, 0, muzzleY - 0.026, z, dark);
    }
    if (m.laser) {
        const pistolish = m.family === 'pistol' || m.family === 'revolver';
        const y = pistolish ? -0.021 : muzzleY - 0.034, z = pistolish ? muzzleZ + 0.045 : Math.max(muzzleZ * 0.75, muzzleZ + 0.08);
        rbox(0.02, 0.016, 0.046, 0.004, 0, y, z, dark);
        place(new THREE.Mesh(new THREE.CircleGeometry(0.0022, 8), dot), 0.004, y, z - 0.0235, 0, Math.PI, 0).userData.keep = true;
    }
    // merge what doesn't move per material: the main body and each moving part's own meshes
    mergeByMaterial(g);
    g.traverse((o) => { if (o.isGroup && o !== g && o.children.some((c) => c.isMesh)) mergeByMaterial(o); });
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const bbox = new THREE.Box3().setFromObject(g);
    length = bbox.max.z - bbox.min.z;
    return { group: g, muzzle: new THREE.Vector3(0, muzzleY, muzzleZ), length, eject };
}

// ================================================================================================
// Icons
// ================================================================================================

const _icons = new Map();

/** Icon (data URL) for an item: a gun's own outline from the side, ammo as rounds, tools as line drawings. */
export function itemIcon(id, w = 120, h = 48) {
    const key = `${id}|${w}|${h}`;
    if (_icons.has(key)) return _icons.get(key);
    if (typeof document === 'undefined') return '';
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    const def = getItemDef(id);
    if (def && def.kind === 'gun') drawGunIcon(g, def, w, h);
    else if (def && def.kind === 'ammo') drawAmmoIcon(g, def, w, h);
    else if (def && def.kind === 'drug') drawDrugIcon(g, def, w, h);
    else if (TOOL_ICONS[id]) drawToolIcon(g, id, w, h);
    else if (def && def.drawIcon) def.drawIcon(g, w, h);
    const url = c.toDataURL();
    _icons.set(key, url);
    return url;
}

function hex(c) {
    return '#' + c.toString(16).padStart(6, '0');
}

const ICON_INK = '#e9ebed';

/** A gun's outline, seen from the left, every triangle of its model filled in one colour (kept: each size is drawn from it). */
const _outlines = new Map();
function gunOutline(gun) {
    if (_outlines.has(gun.id)) return _outlines.get(gun.id);
    const { group } = buildGunModel(gun);
    group.updateMatrixWorld(true);
    const tris = [], v = new THREE.Vector3();
    let z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    group.traverseVisible((o) => {
        if (!o.isMesh || !o.geometry || !o.geometry.attributes.position || (o.material && o.material.opacity < 0.5)) return;
        const pos = o.geometry.attributes.position, idx = o.geometry.index, n = idx ? idx.count : pos.count;
        for (let i = 0; i < n; i++) {
            v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(o.matrixWorld);
            tris.push(v.z, v.y);
            z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
        }
    });
    const W = 400, H = 160, s = Math.min((W - 8) / (z1 - z0), (H - 8) / (y1 - y0));
    const ox = (W - (z1 - z0) * s) / 2, oy = (H - (y1 - y0) * s) / 2;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = g.strokeStyle = ICON_INK;
    g.lineWidth = 1.2; g.lineJoin = 'round';
    g.beginPath();
    for (let i = 0; i < tris.length; i += 6) {
        const p = [0, 2, 4].map((k) => [ox + (z1 - tris[i + k]) * s, oy + (y1 - tris[i + k + 1]) * s]);
        const area = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]);
        if (Math.abs(area) < 0.3) continue;
        // (all wound the same way, so what overlaps adds up instead of cutting holes)
        const [a, b, d] = area > 0 ? p : [p[0], p[2], p[1]];
        g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(d[0], d[1]); g.closePath();
    }
    g.fill(); g.stroke();
    _outlines.set(gun.id, c);
    return c;
}

function drawGunIcon(g, gun, w, h) {
    const o = gunOutline(gun), s = Math.min(w / o.width, h / o.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(o, (w - o.width * s) / 2, (h - o.height * s) / 2, o.width * s, o.height * s);
}
/** Draws every gun's outline ahead of time, one at a time when the browser's idle: the first look at the wheel doesn't wait. */
export function warmGunIcons() {
    if (typeof document === 'undefined') return;
    const left = GUN_IDS.slice(), later = window.requestIdleCallback ? (f) => window.requestIdleCallback(f, { timeout: 4000 }) : (f) => setTimeout(f, 200);
    const next = () => { const id = left.shift(); if (!id) return; try { gunOutline(GUNS[id]); } catch (e) { /* drawn when it's wanted */ } later(next); };
    later(next);
}

/** Tools and hands: [line paths, filled paths] on a 60 x 24 grid. */
const TOOL_ICONS = {
    hands: [['M24 12V6.6a1.7 1.7 0 0 1 3.4 0V11M27.400 7V5a1.7 1.7 0 0 1 3.400 0v6M30.800 6.600a1.7 1.7 0 0 1 3.400 0V11M34.200 8.600a1.7 1.7 0 0 1 3.300 0V14a7.500 7.500 0 0 1-7.500 7.500h-1.500a6.500 6.500 0 0 1-6.500-6.500v-1.500a2 2 0 0 1 2-2h4a2 2 0 0 1 0 4h-2'], []],
    spraycan: [['M26 9.500a4 4 0 0 1 8 0V21h-8zM28.500 5.500V3h3v2.500M36 3.500l2.500-1M36.500 5.500H39M36 7.500l2.500 1', 'M26 13h8M26 17.500h8'], []],
    fishing_rod: [['M6 20L50 4M50 4c4 3 4 8 3 14M53 18a1.800 1.800 0 1 1-3.400.4', 'M16 19.500a2.600 2.600 0 1 0 .1 0'], ['M4 21.600l12-4.400-.8-2-12 4.400z']],
    shovel: [['M20 12h22M42 9.500h4.500v5H42z'], ['M20 7.500h-6C10 8 7 10 5 12c2 2 5 4 9 4.500h6z']],
    lockpick: [['M8 9h38c3 0 4-1 5-3M8 15h34l3 2.500h7'], ['M4 7.500h12v3H4zM4 13.500h12v3H4z']],
    stratocaster: [['M28 12h22'], ['M26 9c-3-3-5-1-8-2-5-2-11 0-11 5s6 7 11 5c3-1 5 1 8-2l3-1v-4zM49 9.500h7v5h-7z']],
    pbass: [['M26 12h24'], ['M24 9c-3-3-5-1-8-2-5-2-10 0-10 5s5 7 10 5c3-1 5 1 8-2l3-1v-4zM49 9h8v6h-8z']]
};
function drawToolIcon(g, id, w, h) {
    const [lines, fills] = TOOL_ICONS[id], s = Math.min(w / 60, h / 24);
    g.translate((w - 60 * s) / 2, (h - 24 * s) / 2);
    g.scale(s, s);
    g.fillStyle = g.strokeStyle = ICON_INK;
    g.lineWidth = 1.7; g.lineCap = g.lineJoin = 'round';
    for (const p of lines) g.stroke(new Path2D(p));
    for (const p of fills) g.fill(new Path2D(p));
}

function drawAmmoIcon(g, def, w, h) {
    const n = 5;
    for (let i = 0; i < n; i++) {
        const x = w / 2 - n * 7 + i * 14;
        g.fillStyle = def.iconColor || '#c8a050';
        g.fillRect(x, h * 0.3, 9, h * 0.5);
        g.fillStyle = '#8a6a2a';
        g.beginPath();
        g.moveTo(x, h * 0.3);
        g.lineTo(x + 4.5, h * 0.12);
        g.lineTo(x + 9, h * 0.3);
        g.fill();
    }
}

// ================================================================================================
// Sound
// ================================================================================================

/**
 * How far up or down this shot is pitched, as a playback rate: up to a semitone and a bit either way, and never near the
 * last one from the same `who` (two alike in a row is what makes a burst sound like a recording).
 */
const PITCH_SPAN = 1.3, PITCH_APART = 0.35;      // semitones
const _lastPitch = new Map();
export function shotPitch(who = 'own', random = Math.random) {
    const last = _lastPitch.get(who);
    let st = (random() * 2 - 1) * PITCH_SPAN;
    if (last !== undefined && Math.abs(st - last) < PITCH_APART) {
        st = last + (st >= last ? 1 : -1) * PITCH_APART;
        if (Math.abs(st) > PITCH_SPAN) st = last - Math.sign(st) * PITCH_APART;
    }
    _lastPitch.set(who, st);
    return Math.pow(2, st / 12);
}
/** Plays an <audio> at `rate` with its pitch following (left alone, a browser changes the speed and keeps the pitch). */
export function pitchElement(audio, rate) {
    audio.preservesPitch = audio.mozPreservesPitch = audio.webkitPreservesPitch = false;
    audio.playbackRate = rate;
}

/**
 * Gun sounds through Web Audio: recorded shots (decoded once) pitched per gun, layered with a
 * synthesized body, plus reload / dry-fire / bolt mechanics. Plays at a distance for other
 * players' shots.
 */
export class GunAudio {
    constructor(ctx) {
        this.ctx = ctx;
        this.buffers = new Map();
        this.onsets = new Map();
        this.out = ctx.createGain();
        this.out.gain.value = 0.9;
        this.out.connect(ctx.destination);
        const len = ctx.sampleRate;
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noise = buf;
        for (const path of new Set(Object.values(S))) this._load(path);
    }

    _load(path) {
        if (this.buffers.has(path)) return;
        this.buffers.set(path, null);
        fetch(encodeURI(path)).then((r) => r.arrayBuffer()).then((a) => this.ctx.decodeAudioData(a))
            .then((b) => {
                this.onsets.set(path, GunAudio.onset(b));
                this.buffers.set(path, b);
            }).catch(() => {});
    }

    /**
     * Seconds of silence before the sound starts (MP3 encoder padding, and some recordings have
     * ~0.2 s of dead air): playback skips it so the bang lands on the trigger pull.
     */
    static onset(buf) {
        const d = buf.getChannelData(0);
        let peak = 0;
        for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
        const threshold = peak * 0.03;
        for (let i = 0; i < d.length; i++) {
            if (Math.abs(d[i]) > threshold) return Math.max(0, i / buf.sampleRate - 0.002);
        }
        return 0;
    }

    /**
     * Reverb of a hard-walled room (a bar, a store): a convolver on a made-up impulse, a burst of
     * early reflections off the walls and then a dense tail dying away over ~1.3 s. Made once.
     */
    _roomVerb() {
        if (this._verb) return this._verb;
        const ctx = this.ctx;
        const rate = ctx.sampleRate;
        const len = Math.floor(rate * 1.6);
        const ir = ctx.createBuffer(2, len, rate);
        for (let c = 0; c < 2; c++) {
            const d = ir.getChannelData(c);
            let lp = 0;
            for (let i = 0; i < len; i++) {
                const t = i / rate;
                // Darker as it decays (each bounce eats the highs): a one-pole low-pass on the noise
                const k = 0.55 + 0.4 * Math.min(1, t / 1.2);
                lp = lp * k + (Math.random() * 2 - 1) * (1 - k);
                d[i] = lp * Math.pow(1 - t / 1.6, 3) * 2.2;
            }
            // Early reflections: the walls, ceiling and floor of a small room
            for (const [ms, g] of [[7, 0.7], [11, 0.55], [17, 0.5], [23, 0.4], [31, 0.35], [43, 0.28], [58, 0.2]]) {
                const i = Math.floor((ms + c * 1.7 + Math.random() * 2) * rate / 1000);
                if (i < len) d[i] += (Math.random() < 0.5 ? -1 : 1) * g;
            }
        }
        const conv = ctx.createConvolver();
        conv.buffer = ir;
        const wet = ctx.createGain();
        wet.gain.value = 0.8;
        conv.connect(wet).connect(this.out);
        this._verb = conv;
        return conv;
    }

    /**
     * A shot of `gun`. `distance` (m) muffles and quietens it (other players' shots). `room` 0..1
     * is how much it rings round the room it was fired in (0 outdoors). `echoes`: [[seconds, level], ...] back off the
     * buildings round about (echoes.js). One fired far off gets to you as late as sound would.
     * @returns {boolean} false if the recording isn't loaded yet (the caller can fall back)
     */
    shot(gun, distance = 0, room = 0, echoes = null) {
        const ctx = this.ctx;
        const v = gun.voice || { rate: 1, gain: 0.6, body: 'pistol' };
        const t0 = ctx.currentTime + 0.002 + Math.min(3, distance / 343);
        // (this shot's own pitch: the recording and the synthesized body under it move together)
        const pitch = this.lastPitch = shotPitch(distance > 0 ? 'others' : 'own');
        const far = Math.max(0, Math.min(1, distance / 250));
        const bus = ctx.createGain();
        bus.gain.value = (1 - far * 0.9) * (0.94 + Math.random() * 0.1);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = v.body === 'suppressed' ? 1800 : 16000 - far * 14000;
        bus.connect(lp).connect(this.out);
        if (room > 0) {
            const send = ctx.createGain();
            send.gain.value = room * (v.body === 'suppressed' ? 0.4 : 1);
            lp.connect(send).connect(this._roomVerb());
        }
        if (echoes && v.body !== 'suppressed') for (const [late, level] of echoes) {
            const d = ctx.createDelay(1), g = ctx.createGain(), f = ctx.createBiquadFilter();
            d.delayTime.value = Math.min(0.95, late);
            g.gain.value = level;
            f.type = 'lowpass'; f.frequency.value = 2600 - 1900 * Math.min(1, late * 1.6);      // (the top's gone by the time it's back)
            lp.connect(d).connect(f).connect(g).connect(this.out);
        }
        const buf = this.buffers.get(gun.sound);
        let played = false, src = null, len = 1;
        if (buf) {
            src = ctx.createBufferSource();
            src.buffer = buf;
            src.playbackRate.value = v.rate * pitch;
            const g = ctx.createGain();
            g.gain.value = v.gain;
            src.connect(g).connect(bus);
            const offset = this.onsets.get(gun.sound) || 0;
            len = Math.min((buf.duration - offset) / src.playbackRate.value, 2.5);
            src.start(t0, offset);
            src.stop(t0 + len);
            played = true;
        }
        this._body(v.body, bus, t0, v.gain, pitch);
        // automatic fire (yours, the police's, other players') cuts the oldest tails rather than stacking them
        claimVoice(ctx, 'shot', 14, len, (t) => { bus.gain.cancelScheduledValues(t); bus.gain.setTargetAtTime(0, t, 0.015); if (src) src.stop(t + 0.08); });
        return played;
    }

    _noise(dest, t0, dur, type, freq, q, peak) {
        const ctx = this.ctx;
        const src = ctx.createBufferSource();
        src.buffer = this.noise;
        const f = ctx.createBiquadFilter();
        f.type = type;
        f.frequency.value = freq;
        f.Q.value = q;
        const g = ctx.createGain();
        g.gain.setValueAtTime(peak, t0);
        g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
        src.connect(f).connect(g).connect(dest);
        src.start(t0, Math.random() * 0.5);
        src.stop(t0 + dur + 0.02);
    }

    _tone(dest, t0, f0, f1, dur, peak, type = 'sine') {
        const ctx = this.ctx;
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.setValueAtTime(f0, t0);
        o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(peak, t0);
        g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
        o.connect(g).connect(dest);
        o.start(t0);
        o.stop(t0 + dur + 0.02);
    }

    _body(kind, dest, t0, gain, k = 1) {
        switch (kind) {
            case 'boom':
                this._tone(dest, t0, 120 * k, 38 * k, 0.35, 0.55 * gain);
                this._noise(dest, t0, 0.25, 'lowpass', 900 * k, 0.7, 0.4 * gain);
                break;
            case 'crack':
                this._noise(dest, t0, 0.06, 'highpass', 2500 * k, 0.7, 0.5 * gain);
                this._tone(dest, t0, 95 * k, 40 * k, 0.4, 0.4 * gain);
                this._noise(dest, t0 + 0.05, 0.9, 'lowpass', 500 * k, 0.5, 0.12 * gain);   // echo tail
                break;
            case 'rifle':
                this._noise(dest, t0, 0.05, 'highpass', 2000 * k, 0.7, 0.25 * gain);
                this._tone(dest, t0, 140 * k, 55 * k, 0.14, 0.25 * gain);
                break;
            case 'shotgun':
                this._tone(dest, t0, 90 * k, 35 * k, 0.3, 0.45 * gain);
                break;
            case 'suppressed':
                this._noise(dest, t0, 0.07, 'bandpass', 900 * k, 1.2, 0.5);
                this._tone(dest, t0, 180 * k, 80 * k, 0.05, 0.15);
                break;
            case 'launch':
                this._noise(dest, t0, 0.8, 'bandpass', 600 * k, 0.5, 0.35);
                this._tone(dest, t0, 70 * k, 30 * k, 0.4, 0.4);
                break;
            case 'thunk':
                this._tone(dest, t0, 160 * k, 60 * k, 0.12, 0.6);
                this._noise(dest, t0, 0.1, 'lowpass', 700 * k, 0.8, 0.3);
                break;
            case 'smg':
                this._tone(dest, t0, 160 * k, 70 * k, 0.08, 0.18 * gain);
                break;
            default:
                this._tone(dest, t0, 150 * k, 60 * k, 0.1, 0.2 * gain);
        }
    }

    /** Magazine out / in, slide or bolt, single shell, dry fire, minigun spin. */
    mechanic(kind) {
        const ctx = this.ctx;
        const t0 = ctx.currentTime + 0.002;
        const d = this.out;
        const click = (t, f, peak = 0.25) => this._noise(d, t, 0.03, 'bandpass', f, 3, peak);
        // The recorded shotgun pump (synthesized clicks until it has loaded)
        const sample = (path, t, f) => {
            const buf = this.buffers.get(path);
            if (!buf) { click(t, f, 0.35); return; }
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.connect(d);
            src.start(t);
        };
        switch (kind) {
            case 'pumpBack': sample(S.pumpBack, t0, 900); return;
            case 'pumpFwd': sample(S.pumpFwd, t0, 1300); return;
            case 'pump': sample(S.pumpBack, t0, 900); sample(S.pumpFwd, t0 + 0.25, 1300); return;
            case 'magOut': click(t0, 1400, 0.3); this._tone(d, t0, 400, 300, 0.05, 0.08, 'square'); break;
            case 'magIn': click(t0, 1100, 0.35); click(t0 + 0.05, 2400, 0.2); break;
            case 'slide': click(t0, 2000, 0.25); click(t0 + 0.09, 2800, 0.3); break;
            case 'shell': click(t0, 1700, 0.25); this._tone(d, t0, 600, 350, 0.04, 0.06, 'triangle'); break;
            case 'bolt': click(t0, 1600, 0.3); click(t0 + 0.1, 1100, 0.25); click(t0 + 0.22, 2200, 0.3); break;
            case 'dry': click(t0, 3200, 0.3); break;
            case 'mode': click(t0, 2600, 0.2); break;
            case 'pickup': click(t0, 1200, 0.25); click(t0 + 0.06, 1800, 0.2); break;
            case 'spin': this._tone(d, t0, 60, 300, 0.6, 0.12, 'sawtooth'); break;
            default: click(t0, 1500);
        }
    }

    /** A body against a car: a dull thump (heavier = harder hit), with a crunch when run over. */
    thud(strength = 1, distance = 0, crunch = false) {
        const t0 = this.ctx.currentTime + 0.002;
        const far = Math.max(0, Math.min(1, distance / 120));
        const g = Math.min(1.2, strength) * (1 - far * 0.9);
        if (g <= 0.01) return;
        this._tone(this.out, t0, 85, 38, 0.16, 0.5 * g);
        this._noise(this.out, t0, 0.09, 'lowpass', 520, 0.8, 0.45 * g);
        if (crunch) {
            this._noise(this.out, t0 + 0.01, 0.05, 'bandpass', 1900, 2.5, 0.22 * g);
            this._noise(this.out, t0 + 0.05, 0.04, 'bandpass', 1300, 3, 0.18 * g);
        }
    }

    /** Rocket / grenade blast at a distance. */
    explosion(distance = 0) {
        const ctx = this.ctx;
        const t0 = ctx.currentTime + 0.002;
        const loud = explosionLoudness(distance);
        if (loud < 0.005) return;
        const far = Math.max(0, Math.min(1, distance / 300));
        const bus = ctx.createGain();
        bus.gain.value = loud;
        // far off, only the rumble carries
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 14000 - far * 13000;
        bus.connect(lp).connect(this.out);
        const buf = this.buffers.get(S.boom);
        // a soft sub thump under the recording (all there is until it has loaded)
        this._tone(bus, t0, 60, 28, 0.7, buf ? 0.35 : 0.6);
        if (!buf) this._noise(bus, t0, 1.0, 'lowpass', 900 - far * 600, 0.6, 0.45);
        if (buf) {
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.playbackRate.value = 0.94 + Math.random() * 0.1;   // no two the same
            const g = ctx.createGain();
            g.gain.value = 0.85;
            src.connect(g).connect(bus);
            src.start(t0, this.onsets.get(S.boom) || 0);
        }
        claimVoice(ctx, 'boom', 5, buf ? buf.duration : 1, (t) => { bus.gain.cancelScheduledValues(t); bus.gain.setTargetAtTime(0, t, 0.03); });
    }
}

/**
 * How loud (0..1) an explosion is `distance` m away: full within EXPLOSION_NEAR, then falling off with distance
 * like a real point source (half as loud at twice the distance), silent past EXPLOSION_FAR.
 */
export const EXPLOSION_NEAR = 12, EXPLOSION_FAR = 800;
export function explosionLoudness(distance) {
    const d = Math.max(0, distance || 0);
    if (d <= EXPLOSION_NEAR) return 1;
    if (d >= EXPLOSION_FAR) return 0;
    return (EXPLOSION_NEAR / d) * (1 - d / EXPLOSION_FAR);   // (the last factor fades it out to nothing at EXPLOSION_FAR)
}

export { allItemDefs };
