/**
 * Walmart's meshes (walmart.js builds them; walmartLayout.js says where everything goes):
 *   buildExterior   the shell after references/WalmartReference.png: charcoal / grey / light-grey wall panels with a dark
 *                   base, the blue gabled "Home & Pharmacy" and "Grocery" bays over their glass vestibules, the blue
 *                   spark sign box, SUBWAY, the tall light-grey "Pharmacy Drive-Thru" end, the Garden Center's fence and
 *                   canopy, the Auto Care bays, flat roof with parapets, a flag pole
 *   buildInterior   polished floor, the deck and joists overhead with strip lights, walls, every fixture (gondolas,
 *                   wall shelving, coolers and freezers with glass doors, produce tables, clothes racks, pallets,
 *                   jewelry cases), the checkouts, the counters, department signs and aisle markers
 *   ProductMeshes   every product facing on every shelf: instanced per shape family and 30 m tile, two colours each
 * All in world coordinates; y0 is the store's floor.
 */
import * as THREE from 'three';
import { mat, labelTex, canvasTex } from '../barKit.js';
import { FIX, STORE, ENTRANCES, GARDEN, AUTO_CARE, STOCKROOM, W } from './walmartLayout.js';
import { PRODUCT_BY_ID } from './walmartCatalog.js';
import { buildSubway } from './subway.js';
import { buildServices } from './walmartServices.js';
import { buildFresh } from './walmartFresh.js';
import { buildGunCounter } from './walmartGuns.js';

export const WM_COLORS = {
    blue: 0x0071ce, darkBlue: 0x004c91, yellow: 0xffc220, charcoal: 0x6d7075, grey: 0x8d9094, lightGrey: 0xc9cacb,
    panel: 0xd9d8d4, base: 0x3a3b3d, glass: 0x1d2b36, floor: 0xe9e7e2, deck: 0xf2f2f0, joist: 0xdedede,
};
const C = WM_COLORS;
const STORE_H = 7.4;          // the sales floor's ceiling (the deck)

// ---------------------------------------------------------------------------------------------------------------------
// Textures
// ---------------------------------------------------------------------------------------------------------------------
function floorTex() {
    return canvasTex('wm_floor', 256, 256, (g) => {
        g.fillStyle = '#e8e6e1';
        g.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${150 + Math.random() * 60},${150 + Math.random() * 60},${150 + Math.random() * 60},0.18)`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
        g.strokeStyle = 'rgba(120,120,115,0.35)';
        g.lineWidth = 1.5;
        for (let k = 0; k <= 256; k += 128) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 256); g.stroke(); g.beginPath(); g.moveTo(0, k); g.lineTo(256, k); g.stroke(); }
    });
}
/** Polished, stained concrete (#a07e62): mottled, with saw-cut joints every tile. */
function concreteTex() {
    return canvasTex('wm_concrete_tan', 512, 512, (g) => {
        g.fillStyle = '#a07e62';
        g.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 2600; i++) {
            const v = -18 + Math.random() * 36, a = 0.05 + Math.random() * 0.08, r = 2 + Math.random() * 14;
            g.fillStyle = `rgba(${160 + v},${126 + v},${98 + v},${a})`;
            g.beginPath(); g.arc(Math.random() * 512, Math.random() * 512, r, 0, 7); g.fill();
        }
        g.strokeStyle = 'rgba(70,52,38,0.45)';
        g.lineWidth = 2;
        g.strokeRect(1, 1, 510, 510);
    });
}
/** One open-web steel joist (the video's ceiling): top and bottom chords and a zig-zag of webs, transparent between. */
function trussTex() {
    return canvasTex('wm_truss', 512, 64, (g) => {
        g.clearRect(0, 0, 512, 64);
        g.fillStyle = '#f2f2f0';
        g.fillRect(0, 0, 512, 7);
        g.fillRect(0, 57, 512, 7);
        g.strokeStyle = '#ecebe8';
        g.lineWidth = 5;
        g.beginPath();
        for (let x = 0; x <= 512; x += 32) { g.lineTo(x, (x / 32) % 2 ? 60 : 4); }
        g.stroke();
    }, { transparent: true });
}
/**
 * A department's name on the wall over it, as in the video: 'fresh' is tall blue letters on a tan wood band (dairy, meat,
 * deli, bakery...), 'gm' blue letters on white ribbed panelling (ELECTRONICS, TOYS...).
 */
function wallSignTex(text, style) {
    // (no text: the band alone, tiling; with text: the letters alone on clear, fitted to the canvas)
    if (text) {
        return canvasTex(`wm_wallletters_${text}`, 1024, 256, (g) => {
            g.clearRect(0, 0, 1024, 256);
            let size = 190;
            g.font = `900 ${size}px "Arial Narrow", "Roboto Condensed", Arial, sans-serif`;
            const w = g.measureText(text).width;
            if (w > 960) { size = Math.floor(size * 960 / w); g.font = `900 ${size}px "Arial Narrow", "Roboto Condensed", Arial, sans-serif`; }
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillStyle = 'rgba(0,30,80,0.35)';
            g.fillText(text, 518, 136);              // (a shadow: the letters stand off the wall)
            g.fillStyle = '#0a63c9';
            g.fillText(text, 512, 130);
        }, { repeat: false, transparent: true });
    }
    return canvasTex(`wm_wallsign_${style}_${text}`, 1024, 256, (g) => {
        if (style === 'fresh') {
            g.fillStyle = '#c9a77c';
            g.fillRect(0, 0, 1024, 256);
            for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(${120 + Math.random() * 40},${90 + Math.random() * 30},${60},0.12)`; g.fillRect(0, Math.random() * 256, 1024, 1 + Math.random() * 3); }
        } else {
            g.fillStyle = '#f1f1ef';
            g.fillRect(0, 0, 1024, 256);
            g.fillStyle = 'rgba(0,0,0,0.07)';
            for (let x = 0; x < 1024; x += 16) g.fillRect(x, 0, 3, 256);
        }
        const size = Math.min(170, 1900 / Math.max(4, text.length));
        g.font = `900 ${size}px "Arial Narrow", "Roboto Condensed", Arial, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = 'rgba(0,30,80,0.35)';
        g.fillText(text, 518, 138);              // (a shadow: the letters stand off the wall)
        g.fillStyle = '#0a63c9';
        g.fillText(text, 512, 132);
    });
}
/** The black price header on an endcap: "Everyday Low Price" on a blue strip (or Rollback on red), a big price. */
function priceTex(k) {
    const roll = k % 4 === 3;
    const dollars = [1, 2, 3, 4, 5, 6, 7, 9, 10, 12, 14, 19, 24, 27, 39, 57][k % 16], cents = ['98', '97', '88', '48', '94', '47', '00', '78'][k % 8];
    return canvasTex(`wm_price_${k}`, 256, 160, (g) => {
        g.fillStyle = '#1d1e20';
        g.fillRect(0, 0, 256, 160);
        g.fillStyle = roll ? '#d8262c' : '#0071ce';
        g.fillRect(0, 0, 256, 38);
        g.fillStyle = '#ffffff';
        g.font = 'bold 22px Arial, sans-serif';
        g.textAlign = 'center';
        g.fillText(roll ? 'Rollback' : 'Everyday Low Price', 128, 27);
        g.font = 'bold 34px Arial, sans-serif';
        g.textAlign = 'right';
        g.fillText('$', 78, 92);
        g.font = 'bold 92px Arial, sans-serif';
        g.textAlign = 'left';
        g.fillText(String(dollars), 80, 136);
        const w = g.measureText(String(dollars)).width;
        g.font = 'bold 40px Arial, sans-serif';
        g.fillText(cents, 84 + w, 98);
    }, { repeat: false });
}
/** The tower on a gondola's end: the aisle code on blue over a white card (and a hanging blade sign: the code and what's in it). */
function aisleTex(code, lines) {
    return canvasTex(`wm_aisle_${code}_${lines.join('|')}`, 256, 256, (g) => {
        g.fillStyle = '#0071ce';
        g.fillRect(0, 0, 256, 74);
        g.fillStyle = '#ffffff';
        g.fillRect(0, 74, 256, 182);
        g.font = 'bold 54px Arial, sans-serif';
        g.textAlign = 'center';
        g.fillText(code, 128, 56);
        g.fillStyle = '#2b3a4a';
        g.font = '24px Arial, sans-serif';
        lines.slice(0, 5).forEach((t, i) => g.fillText(t.length > 18 ? t.slice(0, 17) + '.' : t, 128, 112 + i * 32));
    }, { repeat: false });
}
function rollbackTex() {
    return canvasTex('wm_rollback', 128, 512, (g) => {
        g.fillStyle = '#d8262c';
        g.fillRect(0, 0, 128, 512);
        g.save();
        g.translate(64, 256);
        g.rotate(-Math.PI / 2);
        g.fillStyle = '#ffffff';
        g.font = 'bold 76px Arial, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('ROLLBACK', 0, 0);
        g.restore();
        g.fillStyle = '#ffffff';
        g.beginPath(); g.moveTo(44, 460); g.lineTo(84, 460); g.lineTo(64, 496); g.closePath(); g.fill();
    }, { repeat: false });
}
function panelTex(color, ribs = 6) {
    const hex = '#' + new THREE.Color(color).getHexString();
    return canvasTex(`wm_panel_${color}_${ribs}`, 128, 128, (g) => {
        g.fillStyle = hex;
        g.fillRect(0, 0, 128, 128);
        g.fillStyle = 'rgba(0,0,0,0.10)';
        for (let i = 0; i < ribs; i++) g.fillRect(i * 128 / ribs, 0, 2, 128);
        g.fillStyle = 'rgba(255,255,255,0.05)';
        g.fillRect(0, 64, 128, 1);
    });
}
/** The Walmart spark (six yellow petals) with "Walmart" under it, on blue. */
function sparkTex(word = 'Walmart', wordOnly = false) {
    return canvasTex(`wm_spark_${word}_${wordOnly}`, 512, 512, (g) => {
        g.fillStyle = '#0071ce';
        g.fillRect(0, 0, 512, 512);
        if (!wordOnly) {
            g.fillStyle = '#ffc220';
            for (let k = 0; k < 6; k++) {
                g.save();
                g.translate(256, 200);
                g.rotate(k * Math.PI / 3);
                g.beginPath();
                g.ellipse(0, -70, 22, 52, 0, 0, Math.PI * 2);
                g.fill();
                g.restore();
            }
        }
        g.fillStyle = '#ffffff';
        g.font = 'bold 84px "Segoe UI", Arial, sans-serif';
        g.textAlign = 'center';
        g.fillText(word, 256, wordOnly ? 290 : 420);
    }, { repeat: false });
}
function wordTex(text, fg = '#ffffff', bg = null, w = 512, h = 128, font = 'bold 74px "Segoe UI", Arial, sans-serif') {
    return canvasTex(`wm_word_${text}_${fg}_${bg}_${w}`, w, h, (g) => {
        if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); } else g.clearRect(0, 0, w, h);
        g.fillStyle = fg;
        g.font = font;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        const lines = String(text).split('\n');
        lines.forEach((ln, i) => g.fillText(ln, w / 2, h / 2 + (i - (lines.length - 1) / 2) * h / (lines.length + 0.4)));
    }, { repeat: false, transparent: !bg });
}
function subwayTex() {
    return canvasTex('wm_subway', 512, 128, (g) => {
        g.clearRect(0, 0, 512, 128);
        g.font = 'bold italic 92px Arial, sans-serif';
        g.textBaseline = 'middle';
        g.fillStyle = '#ffffff';
        g.fillText('SUB', 40, 66);
        g.fillStyle = '#ffc20e';
        g.fillText('WAY', 236, 66);
        g.fillStyle = '#008938';
        g.fillRect(40, 108, 420, 6);
    }, { repeat: false, transparent: true });
}
function flagTex() {
    return canvasTex('wm_flag', 256, 136, (g) => {
        for (let i = 0; i < 13; i++) { g.fillStyle = i % 2 ? '#ffffff' : '#b22234'; g.fillRect(0, i * 136 / 13, 256, 136 / 13 + 1); }
        g.fillStyle = '#3c3b6e';
        g.fillRect(0, 0, 104, 73);
        g.fillStyle = '#ffffff';
        for (let r = 0; r < 9; r++) for (let c = 0; c < (r % 2 ? 5 : 6); c++) g.fillRect(6 + c * 17 + (r % 2 ? 8 : 0), 4 + r * 7.6, 3, 3);
    }, { repeat: false });
}

// ---------------------------------------------------------------------------------------------------------------------
// Exterior
// ---------------------------------------------------------------------------------------------------------------------
const M = {};
function mats() {
    if (M.ready) return M;
    M.ready = true;
    // (the panel textures are painted in their colour already: tinting them by it again squared it, the charcoal to near black)
    M.charcoal = mat('wm_charcoal', { color: 0xffffff, map: panelTex(C.charcoal), glow: 0, rough: 0.85 });
    M.grey = mat('wm_grey', { color: 0xffffff, map: panelTex(C.grey), glow: 0, rough: 0.85 });
    M.light = mat('wm_light', { color: 0xffffff, map: panelTex(C.lightGrey, 8), glow: 0, rough: 0.8 });
    M.panel = mat('wm_panelwhite', { color: 0xffffff, map: panelTex(C.panel, 4), glow: 0, rough: 0.8 });
    M.base = mat('wm_base', { color: C.base, glow: 0, rough: 0.9 });
    M.blue = mat('wm_blue', { color: C.blue, glow: 0.05, rough: 0.6 });
    M.trim = mat('wm_trim', { color: 0xe8e8e6, glow: 0, rough: 0.6 });
    M.roof = mat('wm_roof', { color: 0xdcdcd8, glow: 0, rough: 0.95 });
    M.glass = mat('wm_glass', { color: C.glass, glow: 0.05, rough: 0.1, metal: 0.5, transparent: true, opacity: 0.3 });
    M.frame = mat('wm_frame', { color: 0x9aa0a4, glow: 0, rough: 0.4, metal: 0.6 });
    M.yellow = mat('wm_bollard', { color: C.yellow, glow: 0.05, rough: 0.5 });
    M.fence = mat('wm_fence', { color: 0x202224, glow: 0, rough: 0.7, metal: 0.4 });
    M.canopy = mat('wm_canopy', { color: 0xf0efea, glow: 0.05, rough: 0.8 });
    M.door = mat('wm_door', { color: 0xb8bcbf, glow: 0, rough: 0.5, metal: 0.4 });
    M.pole = mat('wm_pole', { color: 0x8c9093, glow: 0, rough: 0.5, metal: 0.5 });
    // insides (lit as if by the store's lights)
    // (the texture's colour, a shade under for the polish's sheen on top: walmartLight.js lights it and adds the LED rows' reflections)
    M.floor = mat('wm_floor', { color: 0xd8d8d8, map: concreteTex(), glow: 0, rough: 0.14, metal: 0 });
    M.deck = mat('wm_deck', { color: 0xe4e4e2, glow: 0.42, rough: 0.9 });
    M.joist = mat('wm_joist', { color: 0xcfcfcf, glow: 0.4, rough: 0.8 });
    M.lamp = mat('wm_lamp', { color: 0xffffff, basic: true });
    M.wallIn = mat('wm_wallin', { color: 0xdedcd6, glow: 0.4, rough: 0.9 });
    M.wallBlue = mat('wm_wallblue', { color: C.blue, glow: 0.55, rough: 0.8 });
    M.shelf = mat('wm_shelf', { color: 0x9da1a5, glow: 0.36, rough: 0.45, metal: 0.35 });
    M.peg = mat('wm_peg', { color: 0x5f6367, glow: 0.34, rough: 0.6, metal: 0.3 });
    M.kick = mat('wm_kick', { color: 0x3c3f42, glow: 0.3, rough: 0.6 });
    M.truss = mat('wm_truss', { color: 0xffffff, map: trussTex(), glow: 0.5, transparent: true, side: THREE.DoubleSide });
    M.charcoalIn = mat('wm_charcoalin', { color: 0x3f4246, glow: 0.35, rough: 0.8 });
    M.upperIn = mat('wm_upperin', { color: 0xd9d8d4, glow: 0.4, rough: 0.9 });
    M.fin = mat('wm_fin', { color: 0x1a6fd0, glow: 0.4, rough: 0.6 });
    M.skylight = mat('wm_skylight', { color: 0xf6fbff, basic: true });
    M.duct = mat('wm_duct', { color: 0xe9e9e7, glow: 0.45, rough: 0.5, metal: 0.4 });
    M.soffit = mat('wm_soffit', { color: 0xf4f3f0, glow: 0.55, rough: 0.9 });
    M.track = mat('wm_track', { color: 0x1b1c1e, glow: 0.2, rough: 0.6 });
    M.tag = mat('wm_tag', { color: 0xffffff, glow: 0.6, rough: 0.8 });
    M.cooler = mat('wm_cooler', { color: 0xeeeeee, glow: 0.55, rough: 0.5 });
    M.coolerIn = mat('wm_coolerin', { color: 0xffffff, basic: true });
    M.coolerGlass = mat('wm_coolerglass', { color: 0xbfd8e6, glow: 0.4, rough: 0.05, transparent: true, opacity: 0.22 });
    M.chrome = mat('wm_chrome', { color: 0xc8cdd0, glow: 0.4, rough: 0.25, metal: 0.8 });
    M.wood = mat('wm_wood', { color: 0xb08a5a, glow: 0.45, rough: 0.9 });
    M.produceT = mat('wm_producetable', { color: 0x4d3a28, glow: 0.45, rough: 0.8 });
    M.belt = mat('wm_belt', { color: 0x1b1c1d, glow: 0.3, rough: 0.6 });
    M.counterBody = mat('wm_counterbody', { color: 0x3d4f63, glow: 0.45, rough: 0.6 });
    M.counterTop = mat('wm_countertop', { color: 0xd8d6cf, glow: 0.5, rough: 0.4 });
    M.screen = mat('wm_screen', { color: 0x2a7fd4, basic: true });
    M.black = mat('wm_black', { color: 0x161718, glow: 0.35, rough: 0.6 });
    M.caseGlass = mat('wm_caseglass', { color: 0xd8eef8, glow: 0.4, rough: 0.05, transparent: true, opacity: 0.3 });
    M.green = mat('wm_green', { color: 0x2e7d32, glow: 0.45, rough: 0.8 });
    M.subwayGreen = mat('wm_subwaygreen', { color: 0x00843d, glow: 0.45, rough: 0.6 });
    return M;
}

/** The roof's material (it mustn't shadow the inside: the store's lit as if by its own lights). */
export function roofMaterial() { return mats().roof; }
/** The sales floor's material (walmartLight.js gives it the LED rows' reflections). */
export function floorMaterial() { return mats().floor; }

/** A sign plane with a texture (transparent where the texture is). */
function signMat(key, tex, basic = false) {
    return mat(`wm_sign_${key}`, { color: 0xffffff, map: tex, glow: basic ? 0 : 0.6, transparent: true, basic });
}

/**
 * A flat sheet over the footprint `ring` at height y, facing up or down, `tile` m a texture repeat. A box round the
 * footprint (as the roof and the deck once were) hangs ~10 m out over the set-back stretches of the front, the spark
 * sign's included, and shades the walls under it black. The Garden Center's front 6 m is open to the sky (its canopy
 * starts there), so it's left out.
 */
function footprintFlat(kit, material, ring, y, up, tile) {
    const gOpen = GARDEN.z0 + 6;
    const pts = ring.map(([x, z]) => new THREE.Vector2(x, x >= GARDEN.x0 - 0.2 && z < gOpen ? gOpen : z));
    const pos = [], uv = [];
    for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) {
        let [a, b, c] = t.map((i) => pts[i]);
        // (counter-clockwise seen from above faces up)
        const ccw = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 0;
        if (ccw !== up) [b, c] = [c, b];
        for (const p of [a, b, c]) { pos.push(p.x, y, p.y); uv.push(p.x / tile, p.y / tile); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    kit._add(material, geo, 0, 0, 0);
}

/**
 * The building outside. `ring` is the footprint (x, z), `y0` the floor height, `ground(x, z)` the terrain.
 */
export function buildExterior(kit, ring, y0) {
    const m = mats();
    const H = 7.6;                // the wall's top (parapet over the roof)
    // which stretch of front gets which look, east to west (the photo's right to left): the walls are panels of the
    // colour of the part of the front they're in, a dark base under all of them
    const frontLook = (x) => {
        if (x > -1926.6) return m.charcoal;                    // Garden Center (behind its fence)
        if (x > -1952) return m.light;                         // light grey between the garden and Home & Pharmacy
        if (x > -1977) return null;                            // the Home & Pharmacy bay (its own)
        if (x > -1993) return m.charcoal;
        if (x > -2010) return m.light;                         // the spark sign's tall box
        if (x > -2021) return m.charcoal;                      // SUBWAY
        if (x > -2035) return m.grey;
        if (x > -2059) return null;                            // the Grocery bay
        return m.light;                                        // the tall west end: Pharmacy Drive-Thru
    };
    const heightAt = (x) => (x > -2010 && x < -1993 ? 9.2 : x < -2059 ? 9.0 : H);
    for (let i = 0; i < ring.length; i++) {
        const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.3) continue;
        const ux = (bx - ax) / len, uz = (bz - az) / len, nx = uz, nz = -ux;   // outward normal (the ring runs clockwise seen from above)
        const front = Math.abs(nz + 1) < 0.2;                                    // faces north (the lot)
        const mx = (ax + bx) / 2;
        let wall = front ? frontLook(mx) : (mx > -1926 ? m.charcoal : m.panel);
        if (front && !wall) continue;                                            // a bay builds its own front
        // break long walls into the look's runs (fronts change colour along them)
        const steps = front ? Math.max(1, Math.ceil(len / 2)) : 1;
        for (let k = 0; k < steps; k++) {
            const t0 = k / steps, t1 = (k + 1) / steps;
            const sx = ax + (bx - ax) * t0, sz = az + (bz - az) * t0, ex = ax + (bx - ax) * t1, ez = az + (bz - az) * t1;
            const cx = (sx + ex) / 2, cz = (sz + ez) / 2, seg = len / steps;
            const w = front ? frontLook(cx) || m.light : wall;
            const h = front ? heightAt(cx) : (cx < -2059 && cz < 1660 ? 9.0 : H);
            const ry = Math.atan2(ux, uz) - Math.PI / 2;
            kit.box(w, seg + 0.02, h - 1.2, 0.3, cx - nx * 0.15, y0 + 1.2 + (h - 1.2) / 2, cz - nz * 0.15, { ry, tile: [4, 4] });
            kit.box(m.base, seg + 0.02, 3.2, 0.34, cx - nx * 0.15, y0 - 0.4, cz - nz * 0.15, { ry });   // (down into the ground: it falls away round the back)
            kit.box(m.trim, seg + 0.04, 0.25, 0.4, cx - nx * 0.15, y0 + h + 0.12, cz - nz * 0.15, { ry });
        }
    }
    // the roof: the footprint itself at the parapet's foot, flat
    footprintFlat(kit, m.roof, ring, y0 + 7.0, true, 10);

    // ---- the two gabled bays: blue, a peak over a glass vestibule with sliding doors, white letters
    const bay = (e, label) => {
        const x0 = e.x0 - 1.2, x1 = e.x1 + 1.2, cx = (x0 + x1) / 2, wdt = x1 - x0, z = e.zOut;
        const top = 10.6, peak = 12.6;
        // (blue only above the canopy: below it is the glass front and its doors)
        kit.box(m.blue, wdt, top - 4.2, 0.5, cx, y0 + 4.2 + (top - 4.2) / 2, z - 0.25, { tile: [4, 4] });
        // the gable's triangle: stacked boxes stepping in
        for (let s = 0; s < 8; s++) {
            const f = s / 8, w = wdt * (1 - f) + 0.6;
            kit.box(m.blue, w, (peak - top) / 8 + 0.02, 0.5, cx, y0 + top + (s + 0.5) * (peak - top) / 8, z - 0.25);
        }
        kit.box(m.trim, wdt + 0.3, 0.3, 0.7, cx, y0 + top, z - 0.3);
        // a white canopy over the doors, the glass front under it
        kit.box(m.canopy, wdt - 2, 0.35, 2.4, cx, y0 + 4.6, z - 1.2);
        kit.box(m.base, wdt, 2.0, 0.55, cx, y0 - 1.0, z - 0.25);   // (below the floor: nothing across the doorways)
        // glass either side of and between the two pairs of sliding doors (open: the doorways at c +- 3.4..6.2)
        const c = (e.x0 + e.x1) / 2;
        for (const [a, b] of [[x0 + 1.7, c - 6.2], [c - 3.4, c + 3.4], [c + 6.2, x1 - 1.7]]) {
            kit.box(m.glass, b - a, 3.6, 0.1, (a + b) / 2, y0 + 2.4, z - 0.55);
            kit.box(m.frame, 0.12, 3.8, 0.18, a, y0 + 2.3, z - 0.55);
            kit.box(m.frame, 0.12, 3.8, 0.18, b, y0 + 2.3, z - 0.55);
        }
        for (const dx of [-4.8, 4.8]) kit.box(m.glass, 2.8, 1.2, 0.1, c + dx, y0 + 3.6, z - 0.55);   // (glass over the doorways)
        kit.box(m.frame, wdt - 3.4, 0.15, 0.2, cx, y0 + 4.2, z - 0.55);
        const sign = signMat(`bay_${label}`, wordTex(label, '#ffffff', null, 1024, 160, 'bold 96px "Segoe UI", Arial, sans-serif'));
        kit.plane(sign, Math.min(wdt - 2, 11), 1.7, cx, y0 + 8.4, z - 0.52, { ry: Math.PI });
        // the vestibule's sides back to the store
        for (const x of [e.x0, e.x1]) kit.box(m.light, 0.3, 7, e.zIn - e.zOut, x, y0 + 3.5, (e.zIn + e.zOut) / 2);
        kit.flat(m.roof, e.x0, e.zOut, e.x1, e.zIn, y0 + 7.01, { tile: [10, 10] });
    };
    bay(ENTRANCES[0], 'Home & Pharmacy');
    bay(ENTRANCES[1], 'Grocery');

    // ---- signs on the front: the spark box, SUBWAY, the west end's "Pharmacy Drive-Thru", the store number
    kit.plane(signMat('spark', sparkTex(), false), 4.4, 4.4, -2001.5, y0 + 6.2, 1636.6, { ry: Math.PI });
    kit.box(m.blue, 4.8, 4.8, 0.2, -2001.5, y0 + 6.2, 1636.95);
    kit.plane(signMat('subway', subwayTex()), 5.0, 1.25, -2015.5, y0 + 6.1, 1636.75, { ry: Math.PI });
    kit.plane(signMat('rx', wordTex('Pharmacy\nDrive-Thru', '#5a5c5e', null, 512, 256, 'bold 64px "Segoe UI", Arial, sans-serif')), 4.6, 2.3, -2069, y0 + 7.3, 1637.0, { ry: Math.PI });
    kit.plane(signMat('num', wordTex('331', '#4a4c4f', null, 256, 128)), 1.2, 0.6, -2050, y0 + 8.8, 1637.0, { ry: Math.PI });
    // dark glass storefront windows along the grocery side (the photo's right of the Grocery bay)
    for (let x = -2034; x > -2058; x -= 2.4) { /* (inside the bay) */ }
    for (let x = -2061; x > -2077; x -= 2.2) kit.box(m.glass, 2.0, 2.2, 0.08, x, y0 + 2.6, 1637.0);

    // ---- the Garden Center: a black fence round its open front, a white canopy over half, a blue gable sign
    const G = GARDEN;
    kit.flat(m.canopy, G.x0, G.z0 + 6, G.x1, G.z1, y0 + 5.2, { up: false });
    kit.flat(m.roof, G.x0, G.z0 + 6, G.x1, G.z1, y0 + 5.21);
    for (let x = G.x0; x <= G.x1; x += 2.5) {
        if (Math.abs(x - G.gateX) < 2) continue;
        kit.box(m.fence, 0.08, 4.2, 0.08, x, y0 + 2.1, G.z0);
    }
    for (const [a, b] of [[G.x0, G.gateX - 2], [G.gateX + 2, G.x1]]) {
        for (let y = 0.3; y < 4.2; y += 0.12) kit.box(m.fence, b - a, 0.02, 0.02, (a + b) / 2, y0 + y, G.z0);
        kit.box(m.fence, b - a, 0.08, 0.1, (a + b) / 2, y0 + 4.2, G.z0);
    }
    kit.box(m.blue, 8, 2.2, 0.3, G.gateX, y0 + 6.3, G.z0 + 6);
    kit.plane(signMat('garden', wordTex('Garden Center', '#ffffff', null, 1024, 160, 'bold 92px "Segoe UI", Arial, sans-serif')), 7.6, 1.2, G.gateX, y0 + 6.3, G.z0 + 5.83, { ry: Math.PI });

    // ---- Auto Care Center: three roll-up bay doors on its east side, a sign
    for (let k = 0; k < 3; k++) kit.box(m.door, 0.12, 3.6, 3.0, AUTO_CARE.x1 + 0.12, y0 + 1.8, AUTO_CARE.z0 + 2.2 + k * 3.4, {});
    kit.plane(signMat('tle', wordTex('Auto Care Center', '#0071ce', '#ffffff', 1024, 160, 'bold 84px "Segoe UI", Arial, sans-serif')), 6, 0.95, AUTO_CARE.x1 + 0.2, y0 + 5.2, (AUTO_CARE.z0 + AUTO_CARE.z1) / 2, { ry: Math.PI / 2 });

    // ---- flag pole on the lawn by the Home & Pharmacy bay (the photo's flag)
    kit.cyl(m.pole, 0.06, 0.1, 12, -1990, y0 + 6, 1624, { seg: 8 });
    kit.sphere(m.yellow, 0.14, -1990, y0 + 12.1, 1624, 8);
    kit.plane(mat('wm_flagm', { color: 0xffffff, map: flagTex(), glow: 0.1, side: THREE.DoubleSide }), 2.6, 1.4, -1988.6, y0 + 11.1, 1624);

    // ---- bollards along the front of each vestibule and the garden gate, cart corral roofs by the doors
    for (const e of ENTRANCES) {
        for (let x = e.x0 - 1; x <= e.x1 + 1; x += 2.4) {
            kit.cyl(m.yellow, 0.13, 0.13, 1.0, x, y0 + 0.5, e.zOut - 3.6, { seg: 10 });
            kit.sphere(m.yellow, 0.13, x, y0 + 1.0, e.zOut - 3.6, 8);
        }
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// Interior
// ---------------------------------------------------------------------------------------------------------------------
/** What a product is, for an aisle sign (its line: "Cereal", "Pain Reliever"...). */
const lineName = (p) => p.line;
const DEPT_SIGN = new Map();
function deptSign(text) {
    if (!DEPT_SIGN.has(text)) DEPT_SIGN.set(text, signMat(`dept_${text}`, wordTex(text, '#ffffff', '#0071ce', 768, 160, 'bold 86px "Segoe UI", Arial, sans-serif')));
    return DEPT_SIGN.get(text);
}

/** Floor, deck and joists, lights, the inside faces of the walls, the vestibules' doors, the back rooms' doors. */
export function buildInterior(kit, L, y0) {
    const m = mats();
    const S = STORE;
    // floor: the sales floor, the vestibules, the garden center
    // polished concrete, saw-cut every 6 m
    // (the store's box less the set-back front between Home & Pharmacy and the Garden Center, which is outside, and
    // the Garden Center, which has its own floor)
    const NOTCH = { x0: -1949.5, x1: GARDEN.x0, z1: 1643.4 };
    kit.flat(m.floor, S.x0, S.z0, NOTCH.x0, S.z1, y0 + 0.01, { tile: [6, 6] });
    kit.flat(m.floor, NOTCH.x0, NOTCH.z1, NOTCH.x1, S.z1, y0 + 0.01, { tile: [6, 6] });
    kit.flat(m.floor, NOTCH.x1, GARDEN.z1, S.x1, S.z1, y0 + 0.01, { tile: [6, 6] });
    for (const e of ENTRANCES) kit.flat(m.floor, e.x0, e.zOut, e.x1, e.zIn, y0 + 0.01, { tile: [6, 6] });
    kit.flat(m.floor, -2085.8, 1677.6, S.x0, 1713.2, y0 + 0.01, { tile: [6, 6] });
    kit.flat(mat('wm_gardenfloor', { color: 0xa9a49a, glow: 0.2, rough: 1 }), GARDEN.x0, GARDEN.z0, GARDEN.x1, GARDEN.z1, y0 + 0.01, { tile: [4, 4] });
    // overhead, as in the video: the white deck, open-web joists every 1.8 m across it, deep girders every 12 m the
    // other way, skylights, long rows of LED strips hung below, ducts
    const top = y0 + STORE_H;
    footprintFlat(kit, m.deck, L.footprint, top, false, 6);
    for (let x = S.x0 + 0.9; x < S.x1; x += 1.8) {
        kit.plane(m.truss, S.z1 - S.z0, 0.75, x, top - 0.4, (S.z0 + S.z1) / 2, { ry: Math.PI / 2, tile: [8, 0.75] });
    }
    for (let z = S.z0 + 6; z < S.z1; z += 12) {
        kit.plane(m.truss, S.x1 - S.x0, 1.4, (S.x0 + S.x1) / 2, top - 0.75, z, { tile: [6, 1.4] });
        kit.box(m.joist, S.x1 - S.x0, 0.08, 0.25, (S.x0 + S.x1) / 2, top - 1.45, z);
    }
    for (let x = S.x0 + 9; x < S.x1 - 4; x += 18) for (let z = S.z0 + 12; z < S.z1 - 4; z += 24) kit.box(m.skylight, 2.2, 0.05, 2.2, x, top - 0.02, z);
    for (let z = S.z0 + 3; z < S.z1 - 1; z += 4.5) kit.box(m.lamp, S.x1 - S.x0 - 6, 0.05, 0.12, (S.x0 + S.x1) / 2, top - 1.9, z);
    for (const z of [S.z0 + 22, S.z0 + 58, S.z0 + 88]) kit.cyl(m.duct, 0.5, 0.5, S.x1 - S.x0 - 10, (S.x0 + S.x1) / 2, top - 1.1, z, { seg: 10, rz: Math.PI / 2 });
    // the walls' insides (the shell's own boxes are dark outside: a pale face just inside them)
    const inner = (x0, z0, x1, z1) => kit.block(m.wallIn, x0, y0, z0, x1, y0 + STORE_H, z1);
    inner(S.x0 - 0.01, S.z0, S.x0 + 0.05, S.z1);
    inner(S.x1 - 0.05, 1643.5, S.x1 + 0.01, S.z1);
    inner(S.x0, S.z1 - 0.05, S.x1, S.z1 + 0.01);
    // ---- the outer walls' graphics over the wall shelving (the video): a charcoal band, each department's name in big
    // letters under it (tan wood for the fresh departments, white ribbed for the rest), blue slat fins over the fresh ones,
    // light grey up to the deck
    const walls = { back: { z: S.z1 - 0.07, ry: Math.PI }, west: { x: S.x0 + 0.07, ry: Math.PI / 2 }, east: { x: S.x1 - 0.07, ry: -Math.PI / 2 } };
    const wallPlane = (mtl, wall, a0, a1, yA, yB, off = 0, tile = null) => {
        const w = walls[wall], c = (a0 + a1) / 2, len = a1 - a0, y = y0 + (yA + yB) / 2, h = yB - yA;
        if (wall === 'back') kit.plane(mtl, len, h, c, y, w.z - off, { ry: w.ry, tile });
        else kit.plane(mtl, len, h, w.x + (wall === 'west' ? off : -off), y, c, { ry: w.ry, tile });
    };
    wallPlane(m.upperIn, 'back', S.x0, S.x1, 2.7, STORE_H - 0.05, -0.01);
    wallPlane(m.upperIn, 'west', S.z0, S.z1, 2.7, STORE_H - 0.05, -0.01);
    wallPlane(m.upperIn, 'east', 1643.5, S.z1, 2.7, STORE_H - 0.05, -0.01);
    for (const sg of L.wallSigns || []) {
        const fresh = sg.style === 'fresh';
        wallPlane(m.charcoalIn, sg.wall, sg.a0, sg.a1, 4.65, 5.35, 0.005);
        // the band the length of the department, its name in the middle at its own proportions (1.6 m letters, 4:1)
        const len = sg.a1 - sg.a0, h = 1.75;
        wallPlane(mat(`wm_wband_${sg.style}`, { color: 0xffffff, map: wallSignTex('', sg.style), glow: 0.5, rough: 0.8 }), sg.wall, sg.a0, sg.a1, 4.6 - h, 4.6, 0.01, [4, h]);
        const lw = Math.min(len * 0.94, h * 4), mid = (sg.a0 + sg.a1) / 2;
        wallPlane(mat(`wm_wletters_${sg.text}`, { color: 0xffffff, map: wallSignTex(sg.text, sg.style), glow: 0.6, transparent: true }), sg.wall, mid - lw / 2, mid + lw / 2, 4.6 - h, 4.6, 0.03);
        if (fresh) {
            // the slat fins along the top
            for (let a = sg.a0 + 0.2; a < sg.a1; a += 0.42) {
                if (sg.wall === 'back') kit.box(m.fin, 0.06, 1.0, 0.18, a, y0 + 5.95, walls.back.z - 0.1);
                else kit.box(m.fin, 0.18, 1.0, 0.06, walls[sg.wall].x + (sg.wall === 'west' ? 0.1 : -0.1), y0 + 5.95, a);
            }
        }
    }

    // the front wall's inside, blue up high: solid between the vestibules, the vestibules' inner walls with their door gaps
    // (and open where the Grocery bump-out carries on past its vestibule)
    const solid = [[S.x0, ENTRANCES[1].x0], [-2020.8, ENTRANCES[0].x0], [ENTRANCES[0].x1, S.x1]];
    for (const [a, b] of solid) {
        kit.block(m.wallIn, a, y0, S.z0 - 0.01, b, y0 + 3.6, S.z0 + 0.05);
        kit.block(m.wallBlue, a, y0 + 3.6, S.z0 - 0.01, b, y0 + STORE_H, S.z0 + 0.05);
    }
    for (const e of ENTRANCES) {
        const c = (e.x0 + e.x1) / 2;
        // (glass, as the front is: the store's seen through the vestibule)
        for (const [a, b] of [[e.x0, c - 6.2], [c - 3.4, c + 3.4], [c + 6.2, e.x1]]) {
            kit.block(m.glass, a, y0, e.zIn - 0.03, b, y0 + 3.0, e.zIn + 0.03);
            for (const x of [a, b]) kit.block(m.frame, x - 0.06, y0, e.zIn - 0.08, x + 0.06, y0 + 3.0, e.zIn + 0.08);
        }
        kit.block(m.wallBlue, e.x0, y0 + 3.0, e.zIn - 0.05, e.x1, y0 + STORE_H, e.zIn + 0.05);
    }
    // the vestibules: inner and outer sliding doors (glass panes in frames, open in their gaps), a "Welcome" banner
    for (const e of ENTRANCES) {
        const c = (e.x0 + e.x1) / 2;
        for (const z of [e.zOut, e.zIn]) {
            for (const dx of [-4.8, 4.8]) {
                kit.box(m.frame, 3.0, 0.15, 0.2, c + dx, y0 + 2.6, z);
                kit.box(m.glass, 0.6, 2.5, 0.06, c + dx - 1.5 - 0.3, y0 + 1.3, z);
                kit.box(m.glass, 0.6, 2.5, 0.06, c + dx + 1.5 + 0.3, y0 + 1.3, z);
            }
        }
        kit.plane(deptSign('Welcome'), 4, 0.8, c, y0 + 3.6, e.zIn + 0.08);
    }
    // employees-only doors to the back rooms
    const doorM = mat('wm_backdoor', { color: 0x8c8f91, glow: 0.45, rough: 0.6 });
    kit.box(doorM, 2.4, 2.6, 0.1, -2010, y0 + 1.3, S.z1 - 0.1);
    kit.plane(signMat('emponly', wordTex('EMPLOYEES ONLY', '#ffffff', '#b71c1c', 512, 96, 'bold 52px Arial, sans-serif')), 1.8, 0.34, -2010, y0 + 2.9, S.z1 - 0.2, { ry: Math.PI });
    kit.box(doorM, 2.4, 2.6, 0.1, -1906, y0 + 1.3, S.z1 - 0.1);
    kit.plane(signMat('autodoor', wordTex('Auto Care Center', '#ffffff', '#0071ce', 512, 96, 'bold 48px Arial, sans-serif')), 1.8, 0.34, -1906, y0 + 2.9, S.z1 - 0.2, { ry: Math.PI });

    // ---- every fixture
    for (const f of L.fixtures) buildFixture(kit, f, y0, m);

    // ---- signage as in the video. Departments in the middle of the floor (the ones whose name isn't on a wall): a blue
    // square flag hung over them; every gondola: an aisle code ("A12" grocery, "H33" home, "L9" toys...) on a tower at
    // its end and on a blade sign hung over the aisle listing what's in it
    const walled = new Set((L.wallSigns || []).map((s) => s.dept));
    const seen = new Set();
    for (const a of L.areas) {
        if (walled.has(a.dept) || seen.has(a.dept)) continue;
        seen.add(a.dept);
        const cx = (a.x0 + a.x1) / 2, cz = (a.z0 + a.z1) / 2;
        const flag = mat(`wm_flag_${a.dept}`, { color: 0xffffff, map: wordTex(a.name.replace(' & ', ' &\n'), '#ffffff', '#0071ce', 256, 256, 'bold 40px "Segoe UI", Arial, sans-serif'), glow: 0.55 });
        kit.box(m.chrome, 0.02, 1.6, 0.02, cx, top - 0.8, cz);
        kit.plane(flag, 1.4, 1.4, cx, y0 + 5.2, cz + 0.01);
        kit.plane(flag, 1.4, 1.4, cx, y0 + 5.2, cz - 0.01, { ry: Math.PI });
    }
    const LETTER = { grocery: 'A', snacks: 'A', paper: 'A', cleaning: 'A', alcohol: 'A', frozen: 'A', bakery: 'B', health: 'E', personal: 'E', beauty: 'E', clearance: 'E',
        home: 'H', kitchen: 'H', bath: 'H', bedding: 'H', laundry: 'H', furniture: 'H', toys: 'L', sports: 'K', electronics: 'J', office: 'J', crafts: 'J', pets: 'P',
        hardware: 'F', paint: 'F', auto: 'F', garden: 'G', party: 'S', seasonal: 'S', books: 'S', baby: 'C', shoes: 'C' };
    const count = {};
    const towerMat = mat('wm_tower', { color: 0x2c2f33, glow: 0.3, rough: 0.6 });
    for (const f of L.fixtures) {
        if (f.type !== 'gondola' && f.type !== 'freezer') continue;
        const ch = LETTER[f.dept] || 'M';
        count[ch] = (count[ch] || 0) + 1;
        f.aisle = `${ch}${count[ch]}`;
        const lines = [...new Set(f.faces.flatMap((fc) => fc.levels.flatMap((lv) => lv.blocks.map((b) => { const p = PRODUCT_BY_ID.get(b.id); return p ? lineName(p) : ''; }))))].filter(Boolean);
        const sign = mat(`wm_aisle_${f.aisle}`, { color: 0xffffff, map: aisleTex(f.aisle, lines), glow: 0.6 });
        const ax = f.axis === 'x';
        // the towers, on top of both ends
        for (const e of [-1, 1]) {
            const [x, z, ry] = ax ? [e < 0 ? f.x0 : f.x1, (f.z0 + f.z1) / 2, e < 0 ? -Math.PI / 2 : Math.PI / 2] : [(f.x0 + f.x1) / 2, e < 0 ? f.z0 : f.z1, e < 0 ? Math.PI : 0];
            kit.box(towerMat, ax ? 0.25 : 1.1, 0.9, ax ? 1.1 : 0.25, x, y0 + f.h + 0.45, z);
            kit.plane(sign, 1.0, 1.0, x + (ax ? e * 0.13 : 0), y0 + f.h + 0.5, z + (ax ? 0 : e * 0.13), { ry });
        }
        // the blade sign over the aisle beside it (hung across the aisle, read from either end)
        const [bx, bz] = ax ? [(f.x0 + f.x1) / 2 + (f.x1 - f.x0) * 0.35, f.z1 + 0.95] : [f.x1 + 0.95, (f.z0 + f.z1) / 2 + (f.z1 - f.z0) * 0.35];
        kit.box(m.chrome, 0.02, 2.4, 0.02, bx, top - 1.2, bz);
        kit.plane(sign, 1.1, 1.1, bx, y0 + 4.4, bz, { ry: ax ? Math.PI / 2 : 0 });
        kit.plane(sign, 1.1, 1.1, bx, y0 + 4.4, bz, { ry: ax ? -Math.PI / 2 : Math.PI });
    }
    // red ROLLBACK banners and US flags hung down the main aisles; beach balls over seasonal and sports
    const roll = mat('wm_rollbackm', { color: 0xffffff, map: rollbackTex(), glow: 0.5, side: THREE.DoubleSide });
    const usFlag = mat('wm_usflag_in', { color: 0xffffff, map: flagTex(), glow: 0.5, side: THREE.DoubleSide });
    let k = 0;
    for (const z of [(W.z(334) + W.z(368)) / 2, (W.z(640) + W.z(652)) / 2]) {
        for (let x = S.x0 + 12; x < S.x1 - 8; x += 11) {
            if (k++ % 2) kit.plane(roll, 0.7, 2.8, x, y0 + 5.3, z, { ry: Math.PI / 2 });
            else kit.plane(usFlag, 1.9, 1.0, x, y0 + 5.9, z);
        }
    }
    const ballM = [0xe53935, 0xfdd835, 0x1e88e5, 0x43a047].map((c, i) => mat(`wm_ball_${i}`, { color: c, glow: 0.4, rough: 0.4 }));
    for (const a of L.areas) {
        if (a.dept !== 'seasonal' && a.dept !== 'sports' && a.dept !== 'toys') continue;
        for (let i = 0; i < 4; i++) kit.sphere(ballM[i], 0.32, a.x0 + (a.x1 - a.x0) * (0.2 + 0.2 * i), y0 + 4.6 + (i % 2) * 0.5, (a.z0 + a.z1) / 2 + (i - 1.5) * 1.2, 10);
    }
    // black track-light frames over the apparel (spots on them)
    for (const a of L.areas) {
        if (!['mens', 'womens', 'boys', 'girls', 'intimates'].includes(a.dept) || a.x1 - a.x0 < 6) continue;
        const cx = (a.x0 + a.x1) / 2, cz = (a.z0 + a.z1) / 2, w = Math.min(10, a.x1 - a.x0 - 2), d = Math.min(8, a.z1 - a.z0 - 2);
        for (const [x0, z0, x1, z1] of [[cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2 + 0.06], [cx - w / 2, cz + d / 2 - 0.06, cx + w / 2, cz + d / 2], [cx - w / 2, cz - d / 2, cx - w / 2 + 0.06, cz + d / 2], [cx + w / 2 - 0.06, cz - d / 2, cx + w / 2, cz + d / 2]]) {
            kit.block(m.track, x0, y0 + 4.2, z0, x1, y0 + 4.27, z1);
        }
        for (let x = cx - w / 2 + 1; x < cx + w / 2; x += 2) kit.cyl(m.track, 0.06, 0.08, 0.2, x, y0 + 4.1, cz - d / 2, { seg: 6 });
    }
    // (the bakery and the deli: their own nooks, with a lowered ceiling over each: walmartFresh.js)

    // ---- checkouts
    for (const ln of L.lanes) buildLane(kit, ln, y0, m);
    const coSign = signMat('checkout', wordTex('Checkout', '#ffffff', '#0071ce', 768, 160, 'bold 86px "Segoe UI", Arial, sans-serif'));
    kit.plane(coSign, 6, 1.2, W.x(780), y0 + 5.4, W.z(688));
    kit.plane(coSign, 6, 1.2, W.x(780), y0 + 5.4, W.z(688) + 0.02, { ry: Math.PI });
    kit.plane(signMat('selfco', wordTex('Self-Checkout', '#ffffff', '#004c91', 768, 160, 'bold 80px "Segoe UI", Arial, sans-serif')), 4.4, 0.9, W.x(572), y0 + 4.4, W.z(688), { ry: Math.PI });

    // ---- counters: the body, the top, a sign over each
    buildSubway(kit, y0);   // (its own nook and line: subway.js)
    buildServices(kit, y0); // (Customer Service, the Vision Center, the Pharmacy: walmartServices.js)
    buildFresh(kit, y0);    // (the Bakery and the Deli: walmartFresh.js)
    buildGunCounter(kit, y0);   // (the gun counter in Sporting Goods: walmartGuns.js)
    for (const c of L.counters) {
        if (c.own) continue;
        kit.block(c.kind === 'subway' ? m.subwayGreen : m.counterBody, c.x0, y0, c.z0, c.x1, y0 + 1.0, c.z1);
        kit.block(m.counterTop, c.x0 - 0.05, y0 + 1.0, c.z0 - 0.05, c.x1 + 0.05, y0 + 1.06, c.z1 + 0.05);
        const sign = c.kind === 'subway' ? signMat('subway_in', subwayTex()) : deptSign(c.label);
        const cx = (c.x0 + c.x1) / 2;
        kit.box(c.kind === 'subway' ? m.black : m.wallBlue, Math.min(c.x1 - c.x0, 7), 1.2, 0.15, cx, y0 + 3.6, c.z1 + 1.2);
        kit.plane(sign, Math.min(c.x1 - c.x0, 6.6), 1.0, cx, y0 + 3.6, c.z1 + 1.1, { ry: Math.PI });
        kit.plane(sign, Math.min(c.x1 - c.x0, 6.6), 1.0, cx, y0 + 3.6, c.z1 + 1.3);
        if (c.kind === 'pharmacy') {
            // the pharmacy's back shelves of bottles behind the counter
            kit.block(m.shelf, c.x0, y0, c.z1 + 2.4, c.x1, y0 + 2.2, c.z1 + 2.9);
        }
        if (c.kind === 'deli' || c.kind === 'bakery') {
            // a glass case on the counter
            kit.block(m.caseGlass, c.x0 + 0.2, y0 + 1.06, c.z0 + 0.1, c.x1 - 0.2, y0 + 1.5, c.z1 - 0.1);
        }
    }
    // the restrooms' box
    const R = L.restrooms;
    kit.block(m.wallIn, R.x0, y0, R.z0, R.x1, y0 + 3.2, R.z0 + 0.1);
    kit.plane(signMat('restrooms', wordTex('Restrooms', '#ffffff', '#0071ce', 512, 128, 'bold 64px Arial, sans-serif')), 2.2, 0.55, R.door.x, y0 + 2.8, R.z0 - 0.02, { ry: Math.PI });
    kit.block(m.black, R.door.x - 0.7, y0, R.z0 - 0.01, R.door.x + 0.7, y0 + 2.3, R.z0 + 0.12);
}

/** The structure of one fixture (its products are ProductMeshes'). */
function buildFixture(kit, f, y0, m) {
    const ax = f.axis === 'x';
    const len = ax ? f.x1 - f.x0 : f.z1 - f.z0;
    const cx = (f.x0 + f.x1) / 2, cz = (f.z0 + f.z1) / 2;
    const ry = ax ? 0 : Math.PI / 2;
    const depth = ax ? f.z1 - f.z0 : f.x1 - f.x0;
    if (f.type === 'gondola' || f.type === 'wall' || f.type === 'endcap') {
        // kick plate, the pegboard spine (at the back for one-sided shelving), shelves each side, end panels
        const single = f.faces.length === 1;
        kit.box(m.kick, len, 0.12, depth, cx, y0 + 0.06, cz, { ry });
        const spine = single ? (f.faces[0].dir > 0 ? -depth / 2 + 0.03 : depth / 2 - 0.03) : 0;
        if (f.type === 'endcap') {
            // the price header over it (black, "Everyday Low Price" or Rollback): its top just under the aisle tower on
            // the gondola behind (2.3 m), its foot lapping the endcap's top edge
            const k = Math.abs(Math.round(cx * 7 + cz * 13)) % 16;
            const pm = mat(`wm_pricem_${k}`, { color: 0xffffff, map: priceTex(k), glow: 0.6 });
            const d = f.faces[0].dir;
            const px = ax ? cx : cx + d * (depth / 2 + 0.02), pz = ax ? cz + d * (depth / 2 + 0.02) : cz;
            kit.box(m.black, ax ? 1.0 : 0.05, 0.62, ax ? 0.05 : 1.0, ax ? cx : cx + d * (depth / 2 - 0.02), y0 + f.h + 0.2, ax ? cz + d * (depth / 2 - 0.02) : cz);
            kit.plane(pm, 0.95, 0.6, px, y0 + f.h + 0.2, pz, { ry: ax ? (d > 0 ? 0 : Math.PI) : (d > 0 ? Math.PI / 2 : -Math.PI / 2) });
        }
        const sx = ax ? cx : cx + spine, sz = ax ? cz + spine : cz;
        kit.box(m.peg, len, f.h, 0.05, sx, y0 + f.h / 2, sz, { ry });
        for (const face of f.faces) {
            const off = single ? 0 : face.dir * depth / 4;
            for (const lv of face.levels) {
                const d = single ? depth - 0.06 : depth / 2 - 0.03;
                const ox = ax ? cx : cx + off, oz = ax ? cz + off : cz;
                kit.box(m.shelf, len, 0.03, d, ox, y0 + lv.y - 0.015, oz, { ry });
                // the price strip on the shelf's edge
                const ex = ax ? cx : cx + face.dir * depth / 2, ez = ax ? cz + face.dir * depth / 2 : cz;
                kit.box(m.tag, len, 0.035, 0.012, ex, y0 + lv.y - 0.03, ez, { ry });
            }
        }
        for (const e of [-1, 1]) {
            const px = ax ? cx + e * len / 2 : cx, pz = ax ? cz : cz + e * len / 2;
            kit.box(m.peg, 0.04, f.h + 0.02, depth, px, y0 + (f.h + 0.02) / 2, pz, { ry });
        }
    } else if (f.type === 'cooler' || f.type === 'freezer') {
        // a white cabinet, lit inside, glass doors every 0.75 m on each face
        kit.box(m.cooler, len, 0.2, depth, cx, y0 + 0.1, cz, { ry });
        kit.box(m.cooler, len, 0.3, depth, cx, y0 + f.h + 0.15, cz, { ry });
        for (const e of [-1, 1]) {
            const px = ax ? cx + e * len / 2 : cx, pz = ax ? cz : cz + e * len / 2;
            kit.box(m.cooler, 0.06, f.h + 0.3, depth, px, y0 + (f.h + 0.3) / 2, pz, { ry });
        }
        for (const face of f.faces) {
            const half = f.type === 'freezer' ? depth / 2 : depth;
            const backOff = f.type === 'freezer' ? 0 : -face.dir * (depth / 2 - 0.03);
            const bx = ax ? cx : cx + backOff, bz = ax ? cz + backOff : cz;
            kit.box(m.coolerIn, len, f.h - 0.2, 0.04, bx, y0 + f.h / 2, bz, { ry });
            for (const lv of face.levels) {
                const off = f.type === 'freezer' ? face.dir * depth / 4 : 0;
                kit.box(m.shelf, len, 0.025, half - 0.1, ax ? cx : cx + off, y0 + lv.y - 0.012, ax ? cz + off : cz, { ry });
            }
            const gx = ax ? cx : cx + face.dir * (depth / 2 + 0.01), gz = ax ? cz + face.dir * (depth / 2 + 0.01) : cz;
            kit.box(m.coolerGlass, len, f.h - 0.15, 0.02, gx, y0 + f.h / 2 + 0.05, gz, { ry });
            for (let s = -len / 2; s <= len / 2 + 0.01; s += 0.76) {
                const px = ax ? cx + s : gx, pz = ax ? gz : cz + s;
                kit.box(m.chrome, 0.05, f.h - 0.15, 0.05, px, y0 + f.h / 2 + 0.05, pz);
                // the door handle
                const hx = ax ? cx + s + 0.6 : gx + face.dir * 0.04, hz = ax ? gz + face.dir * 0.04 : cz + s + 0.6;
                if (s + 0.6 < len / 2) kit.box(m.chrome, 0.025, 0.9, 0.025, hx, y0 + 1.15, hz);
            }
        }
    } else if (f.type === 'produce') {
        // a dark wooden table, its top tipped towards each side
        kit.box(m.produceT, len, 0.55, depth * 0.7, cx, y0 + 0.28, cz, { ry });
        for (const face of f.faces) {
            const off = face.dir * depth / 4;
            kit.box(m.produceT, len, 0.06, depth / 2 + 0.05, ax ? cx : cx + off, y0 + 0.6, ax ? cz + off : cz, { ry, rx: ax ? -face.dir * 0.22 : 0, rz: ax ? 0 : face.dir * 0.22 });
        }
    } else if (f.type === 'island') {
        // a low open case in front of the meat wall: white sides, a glass lip, chilled and lit inside
        kit.box(m.cooler, len, 0.55, depth, cx, y0 + 0.28, cz, { ry });
        kit.box(m.coolerIn, len - 0.1, 0.02, depth - 0.1, cx, y0 + 0.54, cz, { ry });
        for (const e of [-1, 1]) kit.box(m.coolerGlass, ax ? len : 0.02, 0.35, ax ? 0.02 : len, ax ? cx : cx + e * depth / 2, y0 + 0.75, ax ? cz + e * depth / 2 : cz);
    } else if (f.type === 'rack') {
        // a chrome ring on a pole and a round base
        kit.cyl(m.chrome, 0.45, 0.45, 0.05, f.cx, y0 + 0.03, f.cz, { seg: 14 });
        kit.cyl(m.chrome, 0.025, 0.025, 1.5, f.cx, y0 + 0.75, f.cz, { seg: 6 });
        kit.torus(m.chrome, 0.62, 0.015, f.cx, y0 + 1.48, f.cz, { rx: Math.PI / 2, seg: 20 });
    } else if (f.type === 'table') {
        kit.box(m.wood, len, 0.05, depth, cx, y0 + 0.78, cz);
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) kit.box(m.black, 0.05, 0.78, 0.05, cx + a * (len / 2 - 0.08), y0 + 0.39, cz + b * (depth / 2 - 0.08));
    } else if (f.type === 'pallet') {
        kit.box(m.wood, len, 0.14, depth, cx, y0 + 0.07, cz);
    } else if (f.type === 'case') {
        kit.box(m.counterBody, len, 0.5, depth, cx, y0 + 0.25, cz, { ry });
        kit.box(m.caseGlass, len, 0.5, depth, cx, y0 + 0.75, cz, { ry });
        kit.box(m.counterTop, len + 0.02, 0.03, depth + 0.02, cx, y0 + 1.01, cz, { ry });
    }
}

/** A checkout lane: the counter body with its belt, register and screen, the bagging carousel, the number light; or a kiosk. */
function buildLane(kit, ln, y0, m) {
    if (ln.self) {
        const k = ln.kiosk;
        kit.box(m.counterBody, 0.6, 0.95, 0.55, k.x, y0 + 0.47, k.z);
        kit.box(m.screen, 0.38, 0.28, 0.03, k.x - 0.12, y0 + 1.25, k.z, { ry: -Math.PI / 2 });
        kit.box(m.black, 0.05, 0.4, 0.05, k.x, y0 + 1.15, k.z);
        kit.box(m.counterTop, 0.5, 0.04, 0.6, k.x - 0.55, y0 + 0.8, k.z);
        return;
    }
    const b = ln.belt, cx = (b.x0 + b.x1) / 2, len = b.z1 - b.z0, cz = (b.z0 + b.z1) / 2;
    kit.box(m.counterBody, 0.8, 0.85, len, cx, y0 + 0.43, cz);
    kit.box(m.belt, 0.55, 0.04, len - 0.3, cx, y0 + 0.87, cz + 0.1);
    kit.box(m.counterTop, 0.85, 0.03, 0.5, cx, y0 + 0.87, b.z0 + 0.25);
    // register and its screen on the cashier's side, the card reader on the customer's
    const r = ln.register;
    kit.box(m.black, 0.35, 0.12, 0.35, r.x, y0 + 0.95, r.z);
    kit.box(m.screen, 0.32, 0.24, 0.03, r.x, y0 + 1.2, r.z - 0.1, { rx: 0.3 });
    kit.box(m.black, 0.1, 0.18, 0.08, ln.pay.x + 0.25, y0 + 1.0, ln.pay.z);
    // bagging carousel at the front end, the lane's number on a pole
    kit.cyl(m.chrome, 0.35, 0.35, 0.02, cx - 0.1, y0 + 0.92, b.z0 - 0.4, { seg: 10 });
    kit.box(m.chrome, 0.04, 2.2, 0.04, cx - 0.4, y0 + 1.1 + 0.85, b.z1);
    const lbl = mat(`wm_lane_${ln.n}`, { color: 0xffffff, map: labelTex(String(ln.n), ln.open ? 0x0071ce : 0x555555, 0xffffff, 128, 128), glow: ln.open ? 0.9 : 0.4 });
    kit.box(lbl, 0.45, 0.45, 0.08, cx - 0.4, y0 + 2.6, b.z1);
}

// ---------------------------------------------------------------------------------------------------------------------
// Products: one InstancedMesh per shape family and tile. Each facing's instance has the product's colour and its accent in
// the label band; ProductMeshes.setVisible hides a facing (stock gone) or shows it again (restocked).
// ---------------------------------------------------------------------------------------------------------------------
const FAMILY = {
    box: 'box', tallbox: 'box', flatbox: 'box', carton: 'box', shoebox: 'box', bigbox: 'box', case: 'box', pack: 'box', tray: 'box',
    loaf: 'box', blister: 'box', folded: 'box', can: 'can', bucket: 'can', jar: 'can', pint: 'can', roll: 'can', pot: 'can',
    tube: 'can', bottle: 'bottle', jug: 'bottle', bag: 'bag', produce: 'pile', ball: 'ball', hanging: 'hanging', tire: 'tire',
};
/** A unit geometry for each family (1 m in each axis before the instance's scale; base at y 0; front +z), with `color` the
 * face shading and `aBand` 1 on the label band. */
function familyGeometry(fam) {
    let g;
    if (fam === 'box') g = new THREE.BoxGeometry(1, 1, 1, 1, 3, 1);
    else if (fam === 'can') g = new THREE.CylinderGeometry(0.5, 0.5, 1, 9, 3);
    else if (fam === 'bottle') g = new THREE.LatheGeometry([[0.001, 0], [0.48, 0], [0.5, 0.05], [0.5, 0.33], [0.5, 0.62], [0.42, 0.74], [0.2, 0.86], [0.18, 1]].map(([r, y]) => new THREE.Vector2(r, y - 0.5)), 8);
    else if (fam === 'bag') { g = new THREE.BoxGeometry(1, 1, 1, 2, 3, 2); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setZ(i, p.getZ(i) * (0.7 + 0.3 * Math.cos(y * 2.6))); p.setX(i, p.getX(i) * (y > 0.4 ? 0.92 : 1)); } }
    else if (fam === 'pile') { g = new THREE.SphereGeometry(0.5, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2); g.translate(0, -0.5, 0); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, (p.getY(i) + 0.5) * 2 - 0.5); }
    else if (fam === 'ball') g = new THREE.SphereGeometry(0.5, 9, 6);
    else if (fam === 'hanging') { g = new THREE.BoxGeometry(1, 1, 1, 1, 3, 1); const p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.4) p.setX(i, p.getX(i) * 0.75); }
    else if (fam === 'tire') { g = new THREE.CylinderGeometry(0.5, 0.5, 1, 12, 1); g.rotateX(Math.PI / 2); }
    g.translate(0, 0.5, 0);
    if (g.index) g = g.toNonIndexed();
    g.computeVertexNormals();
    const pos = g.attributes.position, nor = g.attributes.normal, n = pos.count;
    const col = new Float32Array(n * 3), band = new Float32Array(n);
    for (let i = 0; i < n; i += 3) {
        // per face: shade by which way it faces, the band by the triangle's middle height (sides only)
        let ny = 0, nz = 0, nx = 0, my = 0;
        for (let k = 0; k < 3; k++) { nx += nor.getX(i + k); ny += nor.getY(i + k); nz += nor.getZ(i + k); my += pos.getY(i + k) / 3; }
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        const shade = Math.min(1, 0.58 + 0.42 * Math.max(0, nz * 0.75 + ny * 0.55 + nx * 0.2) + (ny > 0.8 ? 0.12 : 0));
        const b = fam === 'pile' || fam === 'tire' || fam === 'ball' ? 0 : (Math.abs(ny) < 0.5 && my > 0.33 && my < 0.67 ? 1 : 0);
        for (let k = 0; k < 3; k++) { col[(i + k) * 3] = col[(i + k) * 3 + 1] = col[(i + k) * 3 + 2] = shade; band[i + k] = b; }
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aBand', new THREE.BufferAttribute(band, 1));
    return g;
}
let PRODUCT_MAT = null;
function productMaterial() {
    if (PRODUCT_MAT) return PRODUCT_MAT;
    PRODUCT_MAT = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: true });
    PRODUCT_MAT.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nattribute float aBand;\nattribute vec3 iAccent;')
            .replace('#include <color_vertex>', 'vColor = color * mix(instanceColor, iAccent, aBand);');
    };
    PRODUCT_MAT.customProgramCacheKey = () => 'wm_products_v1';
    return PRODUCT_MAT;
}

const _oneGeos = {};
/** One product on its own (the one in your hand): its shelf model, base at y 0, real size up to `max` m on its longest side. */
export function productModel(p, max = 0.32) {
    const fam = FAMILY[p.shape] || 'box';
    if (!_oneGeos[fam]) {
        const g = familyGeometry(fam);
        g.setAttribute('iAccent', new THREE.InstancedBufferAttribute(new Float32Array(3), 3));
        _oneGeos[fam] = g;
    }
    const g = _oneGeos[fam].clone();
    _c.setHex(p.accent);
    g.attributes.iAccent.array.set([_c.r, _c.g, _c.b]);
    const mesh = new THREE.InstancedMesh(g, productMaterial(), 1);
    const k = Math.min(1, max / Math.max(...p.size));
    _m4.compose(_p.set(0, 0, 0), _q.identity(), _s.set(p.size[0] * k, p.size[1] * k, p.size[2] * k));
    mesh.setMatrixAt(0, _m4);
    mesh.setColorAt(0, _c.setHex(p.color));
    mesh.frustumCulled = false;
    mesh.userData.h = p.size[1] * k;
    return mesh;
}

const TILE = 30;
const _m4 =new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color(), _up = new THREE.Vector3(0, 1, 0);

export class ProductMeshes {
    /**
     * Lays out every facing (L.fixtures' blocks) as instances. `facings` comes out as a flat list, each { fi, face, li, bi, k,
     * mesh, index, x, y, z, stock } so the store can find, hide and restock them.
     */
    constructor(L, y0) {
        this.group = new THREE.Group();
        this.group.name = 'walmart_products';
        this.group.matrixAutoUpdate = false;
        this.facings = [];
        const geos = {};
        const plan = new Map();     // `${fam}|${tile}` -> [instances]
        const add = (fam, x, z, rec) => {
            const key = `${fam}|${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
            if (!plan.has(key)) plan.set(key, []);
            plan.get(key).push(rec);
        };
        L.fixtures.forEach((f, fi) => {
            const ax = f.axis === 'x';
            const len = ax ? f.x1 - f.x0 : f.z1 - f.z0, depth = ax ? f.z1 - f.z0 : f.x1 - f.x0;
            f.faces.forEach((face, fc) => face.levels.forEach((lv, li) => lv.blocks.forEach((b, bi) => {
                const p = PRODUCT_BY_ID.get(b.id);
                if (!p) return;
                const fam = FAMILY[p.shape] || 'box';
                for (let k = 0; k < b.facings; k++) {
                    const s = b.s0 + (k + 0.5) * b.w;
                    let x, z, yaw, sx = p.size[0] * b.fit, sy = p.size[1] * b.fit, sz = p.size[2] * b.fit;
                    if (f.type === 'rack') {
                        // round the ring: three garments a facing, each hanging straight out from it (side on to the next)
                        for (let g = 0; g < 3; g++) {
                            const a = ((s + (g - 1) * b.w / 3) / (Math.PI * 2 * 0.62)) * Math.PI * 2;
                            x = f.cx + Math.sin(a) * 0.66; z = f.cz + Math.cos(a) * 0.66;
                            add(fam, x, z, { x, y: y0 + lv.y - 0.78, z, yaw: a - Math.PI / 2, sx: 0.4, sy: 0.74, sz: 0.035, p, fi, fc, li, bi, k });
                        }
                        continue;
                    }
                    // along the run, out on this face's half of the shelf, front facing the aisle
                    const half = f.type === 'gondola' || f.type === 'freezer' || f.type === 'produce' || f.type === 'island' ? depth / 2 : depth;
                    const box = fam === 'box' || fam === 'bag' || fam === 'hanging';
                    if (box && f.type !== 'table') sz = Math.max(sz, (half - 0.08) * 0.8);
                    sz = Math.min(sz, half - 0.06);
                    const fromFront = sz / 2 + 0.04;
                    const edge = face.dir * (f.type === 'wall' || f.type === 'cooler' || f.type === 'case' ? depth / 2 : depth / 2);
                    const out = f.type === 'pallet' ? 0 : f.type === 'table' ? (Math.random() - 0.5) * 0.4 : edge - face.dir * fromFront;
                    const along = (ax ? f.x0 : f.z0) + s;
                    if (ax) { x = along; z = (f.z0 + f.z1) / 2 + out; yaw = face.dir > 0 ? 0 : Math.PI; }
                    else { z = along; x = (f.x0 + f.x1) / 2 + out; yaw = face.dir > 0 ? Math.PI / 2 : -Math.PI / 2; }
                    let y = y0 + lv.y;
                    if (f.type === 'produce') y += 0.02;
                    if (fam === 'tire') { sx = p.size[0]; sy = p.size[1]; sz = p.size[2]; }
                    add(fam, x, z, { x, y, z, yaw, sx, sy, sz, p, fi, fc, li, bi, k });
                }
            })));
        });
        this.meshes = [];
        for (const [key, list] of plan) {
            const fam = key.split('|')[0];
            if (!geos[fam]) geos[fam] = familyGeometry(fam);
            // (the family's geometry is shared by its tiles, but the accent colours are per instance: each tile its own copy)
            const geo = geos[fam].clone();
            const accent = new Float32Array(list.length * 3);
            geo.setAttribute('iAccent', new THREE.InstancedBufferAttribute(accent, 3));
            const mesh = new THREE.InstancedMesh(geo, productMaterial(), list.length);
            mesh.name = `wm_products_${key}`;
            mesh.matrixAutoUpdate = false;
            mesh.frustumCulled = true;
            list.forEach((r, i) => {
                _q.setFromAxisAngle(_up, r.yaw);
                _m4.compose(_p.set(r.x, r.y, r.z), _q, _s.set(r.sx, r.sy, r.sz));
                mesh.setMatrixAt(i, _m4);
                // a little variation so a run of one product doesn't look flat
                _c.setHex(r.p.color).multiplyScalar(0.94 + ((r.k * 37 + r.bi * 11) % 7) * 0.012);
                mesh.setColorAt(i, _c);
                _c.setHex(r.p.accent);
                accent[i * 3] = _c.r; accent[i * 3 + 1] = _c.g; accent[i * 3 + 2] = _c.b;
                this.facings.push({ fi: r.fi, fc: r.fc, li: r.li, bi: r.bi, k: r.k, id: r.p.id, mesh, index: i, x: r.x, y: r.y, z: r.z, stock: 3,
                    matrix: _m4.clone() });
            });
            geo.attributes.iAccent.needsUpdate = true;
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
            mesh.computeBoundingSphere();
            mesh.updateMatrix();
            // the same instances (sharing the matrices, colours and accents) as plain boxes: drawn instead past NEAR_LOD
            if (!geos.__far) geos.__far = farBoxGeometry();
            const fg = geos.__far.clone();
            fg.setAttribute('iAccent', geo.attributes.iAccent);
            const far = new THREE.InstancedMesh(fg, productMaterial(), list.length);
            far.instanceMatrix = mesh.instanceMatrix;
            far.instanceColor = mesh.instanceColor;
            far.boundingSphere = mesh.boundingSphere;
            far.name = `wm_products_far_${key}`;
            far.matrixAutoUpdate = false;
            far.visible = false;
            mesh.userData.far = far;
            this.meshes.push(mesh);
            this.group.add(mesh, far);
        }
        // each block's facings, for picking
        this.byBlock = new Map();
        for (const fa of this.facings) {
            const k = `${fa.fi}|${fa.fc}|${fa.li}|${fa.bi}`;
            if (!this.byBlock.has(k)) this.byBlock.set(k, []);
            this.byBlock.get(k).push(fa);
        }
    }

    /** Hides (stock gone) or shows a facing. */
    setVisible(fa, on) {
        if (on) fa.mesh.setMatrixAt(fa.index, fa.matrix);
        else fa.mesh.setMatrixAt(fa.index, _m4.makeScale(0, 0, 0));
        fa.mesh.instanceMatrix.needsUpdate = true;
    }

    /** Tiles within NEAR_LOD of `eye` drawn in full, out to `r` as plain boxes, the rest not at all. */
    cull(eye, r = 75) {
        for (const mesh of this.meshes) {
            const s = mesh.boundingSphere;
            const d = s ? Math.hypot(s.center.x - eye.x, s.center.z - eye.z) - s.radius : 0;
            mesh.visible = d < NEAR_LOD;
            mesh.userData.far.visible = !mesh.visible && d < r;
        }
    }
}
const NEAR_LOD = 16;

/** The far stand-in for every family: a plain box (12 triangles), shaded like the rest, no label band. */
function farBoxGeometry() {
    let g = new THREE.BoxGeometry(1, 1, 1);
    g.translate(0, 0.5, 0);
    g = g.toNonIndexed();
    const nor = g.attributes.normal, n = nor.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
        const shade = Math.min(1, 0.58 + 0.42 * Math.max(0, nor.getZ(i) * 0.75 + nor.getY(i) * 0.55 + nor.getX(i) * 0.2) + (nor.getY(i) > 0.8 ? 0.12 : 0));
        col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = shade;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aBand', new THREE.BufferAttribute(new Float32Array(n), 1));
    return g;
}
