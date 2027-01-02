/**
 * Kaj Simulator - Bowling Green's real vegetation (data/vegetation.bin, baked by tools/buildVegetation.mjs)
 *
 *  - loadVegetation(): every tree the 1 m canopy height map shows (position, height, crown) with a species picked for
 *    where it stands, the foundation shrubs round the houses, and the ground cover grid (lawn, rough, meadow, corn,
 *    soybeans, wheat, hay, wetland, fairway, woods floor, scrub, pasture) the grass reads.
 *  - TreeSystem: species-shaped trees (instanced per crown shape, coloured per species) near the camera, tinted
 *    crossed-quad billboards further out.
 *
 * A crown is leaves, not a solid: each mass of foliage is a dark middle (what you see between the leaves) with
 * leaf cards all over its outside: quads that open out facing the camera, cut out with a spray of foliage from
 * vegetationArt.js's painted sheet (broad leaves, compound leaves, conifer boughs, willow strands, small dense
 * leaves), lit with normals that point outwards from the crown as a whole, so the crown shades as one soft round
 * mass with a ragged, leafy edge. The species' colour tints the foliage; the light coming through it from behind
 * warms it. Everything moves in the wind the grass moves in (vegetationWind.js): the tree leans and rocks with each
 * gust, its boughs shift, its leaves flutter.
 */
import * as THREE from 'three';
import { WET } from './wetGround.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WIND, WIND_GLSL } from './vegetationWind.js';
import { seasonUniforms, SEASON_VERT_HEAD, SEASON_VERT, SEASON_FRAG_HEAD, SEASON_COLOR, SEASON_DEPTH, SEASON_BILLBOARD } from './treeSeasons.js';

/**
 * Cherry blossom (Chinese Mode): uBlossom 0..1 repaints every crown's foliage pink and white, keeping the leaf
 * sheet's own light and shade (each tree its own shade of pink), the far billboards too. One uniform, shared.
 */
export const BLOSSOM = { uBlossom: { value: 0 }, uSnow: WET.uSnow };
const BLOSSOM_FRAG_HEAD = /* glsl */`
uniform float uBlossom, uSnow;
varying float vBlossom;
varying vec3 vBlossomCol;
`;
// (after the colour: the species' green tint is multiplied in there, and the blossom replaces it)
const BLOSSOM_FRAG = /* glsl */`
#include <color_fragment>
#ifdef USE_MAP
{
    float bl = dot(sampledDiffuseColor.rgb, vec3(0.3, 0.55, 0.15));
    diffuseColor.rgb = mix(diffuseColor.rgb, vBlossomCol * (0.62 + 1.6 * bl), vBlossom * uBlossom);
}
#endif
// snow on what faces up
if (uSnow > 0.01) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.85, 0.92), uSnow * (0.22 + 0.5 * smoothstep(-0.1, 0.75, (vec4(vNormal, 0.0) * viewMatrix).y)));
`;
import { leafAtlas, LEAF_CELLS, LEAF_GRID } from './vegetationArt.js';

/** Ground cover classes (the bake's G); bit 7 of a cell = crop rows run along x. */
export const GROUND = Object.freeze({ NONE: 0, LAWN: 1, ROUGH: 2, MEADOW: 3, CORN: 4, SOY: 5, WHEAT: 6, HAY: 7, WETLAND: 8, FAIRWAY: 9, WOODS: 10, SCRUB: 11, PASTURE: 12 });

/** Species in the bake's order: crown shape and summer leaf colour. */
export const SPECIES = [
    ['silverMaple', 'spreading', 0x6f9a4e], ['redMaple', 'oval', 0x4f7f36], ['sugarMaple', 'round', 0x4a7a2e], ['norwayMaple', 'round', 0x2f5a24],
    ['pinOak', 'pyramid', 0x3d6a2a], ['burOak', 'spreading', 0x4a6f2f], ['swampWhiteOak', 'spreading', 0x4d6e33], ['honeyLocust', 'airy', 0x8aa845],
    ['calleryPear', 'oval', 0x3f6f2c], ['linden', 'pyramid', 0x4a7a33], ['crabapple', 'small', 0x4f7a35], ['hackberry', 'vase', 0x5a7f3a],
    ['elm', 'vase', 0x557d36], ['cottonwood', 'tall', 0x5e8a3c], ['willow', 'weeping', 0x86a352], ['sycamore', 'tall', 0x5f8840],
    ['blueSpruce', 'cone', 0x5f8078], ['norwaySpruce', 'cone', 0x27442a], ['whitePine', 'pine', 0x4f7651], ['arborvitae', 'column', 0x3d6232],
    ['redCedar', 'column', 0x34522d], ['walnut', 'airy', 0x63893f], ['shagbark', 'oval', 0x58803a], ['boxelder', 'round', 0x6c9548],
    ['redOak', 'round', 0x3f6b2b], ['ginkgo', 'oval', 0x7a9c45], ['serviceberry', 'small', 0x5a8240], ['mulberry', 'round', 0x4f7e34],
    ['yew', 'shrubLow', 0x1f3d22], ['boxwood', 'shrub', 0x3a6430], ['hydrangea', 'shrubBloom', 0x5a8a45], ['burningBush', 'shrub', 0x3f6e30],
    ['honeysuckle', 'shrubTall', 0x4a7a35], ['dogwood', 'shrubTall', 0x3f6e35], ['sumac', 'shrubSumac', 0x4f7f2a]
].map(([name, shape, color]) => ({ name, shape, color, conifer: ['cone', 'pine', 'column'].includes(shape) }));

/** Fetches and decodes vegetation.bin; null if it isn't there. */
export async function loadVegetation(url = './js/game/data/vegetation.bin') {
    const res = await fetch(url).catch(() => null);
    if (!res || !res.ok) return null;
    const buf = await res.arrayBuffer(), dv = new DataView(buf);
    if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'VEG1') return null;
    const n = dv.getUint32(4, true), w = dv.getUint32(8, true), h = dv.getUint32(12, true);
    const x0 = dv.getFloat32(16, true), z0 = dv.getFloat32(20, true), cell = dv.getFloat32(24, true), clsLen = dv.getUint32(28, true);
    const trees = new Array(n);
    for (let k = 0, o = 32; k < n; k++, o += 8) {
        trees[k] = { x: dv.getInt16(o, true) / 2, y: 0, z: dv.getInt16(o + 2, true) / 2, h: dv.getUint8(o + 4) / 5, r: dv.getUint8(o + 5) / 10, sp: dv.getUint8(o + 6), seed: dv.getUint8(o + 7) };
    }
    const packed = new Uint8Array(buf, 32 + n * 8, clsLen);
    const data = new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
    const cover = { w, h, x0, z0, cell, data };
    cover.at = (x, z) => {
        const i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell);
        return i < 0 || j < 0 || i >= w || j >= h ? GROUND.ROUGH : data[j * w + i];
    };
    return { trees, cover };
}

// ---------------------------------------------------------------------------------------------
// Crown shapes. Unit height (y 0..1), crown radius ~0.5 (instances scale x / z by the crown's diameter).
//   color   shading only on the foliage (aLeaf 1: tinted by the species' instance colour); bark on the trunk, and the
//           blossom / fruit cards' own colour (aLeaf 0)
//   normal  trunk: its own; foliage: outwards from the mass it's on and from the crown's middle
//   uv      its cell of the foliage sheet (the plain white one for trunks and the masses' middles)
//   aCard   a leaf card's corner, from its middle (x, y: unit crown sizes, opened out in the view plane by the
//           shader) and the angle it's turned by; 0 on everything else
// ---------------------------------------------------------------------------------------------
function mulberry32(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const BARK = new THREE.Color(0x6e5443);
const CROWN_MID = [0, 0.6, 0];      // where a crown's light "comes out from"
const cellUv = (cell) => { const cx = cell % LEAF_GRID[0], cy = Math.floor(cell / LEAF_GRID[0]); return [cx / LEAF_GRID[0], (LEAF_GRID[1] - 1 - cy) / LEAF_GRID[1], 1 / LEAF_GRID[0], 1 / LEAF_GRID[1]]; };

/** What's being built: the foliage cell and how many cards a mass gets (set per shape by buildShape). */
const STYLE = { cell: LEAF_CELLS.broad, cards: 1 };

/** A solid part (trunk, a mass's dark middle): colours from colorFn, the plain white cell, no card. */
function solid(g, leaf, colorFn, normalFn = null) {
    g = g.index ? g.toNonIndexed() : g;
    const pos = g.getAttribute('position'), n = pos.count;
    const col = new Float32Array(n * 3), lf = new Float32Array(n).fill(leaf), uv = new Float32Array(n * 2), card = new Float32Array(n * 3);
    const [u0, v0, du, dv] = cellUv(LEAF_CELLS.plain);
    const c = new THREE.Color();
    if (normalFn) {
        const nor = new Float32Array(n * 3), v = new THREE.Vector3();
        for (let i = 0; i < n; i++) { normalFn(v, pos.getX(i), pos.getY(i), pos.getZ(i)); v.normalize(); nor[i * 3] = v.x; nor[i * 3 + 1] = v.y; nor[i * 3 + 2] = v.z; }
        g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    } else if (!g.getAttribute('normal')) g.computeVertexNormals();
    for (let i = 0; i < n; i++) {
        colorFn(c, pos.getX(i), pos.getY(i), pos.getZ(i));
        col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
        uv[i * 2] = u0 + du * 0.5; uv[i * 2 + 1] = v0 + dv * 0.5;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aLeaf', new THREE.BufferAttribute(lf, 1));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aCard', new THREE.BufferAttribute(card, 3));
    return g;
}

/**
 * Leaf cards: each { p: [x, y, z] its middle, n: [x, y, z] its normal, size, v its shade (or color: [r, g, b] its
 * own colour, untinted), cell, rot the angle it's turned by (0 keeps it upright: hanging strands, fruit) }.
 */
function cardsGeometry(list) {
    const n = list.length;
    const pos = new Float32Array(n * 18), nor = new Float32Array(n * 18), col = new Float32Array(n * 18), lf = new Float32Array(n * 6), uv = new Float32Array(n * 12), card = new Float32Array(n * 18);
    const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
    list.forEach((c, k) => {
        const [u0, v0, du, dv] = cellUv(c.cell);
        const len = Math.hypot(c.n[0], c.n[1], c.n[2]) || 1;
        const rgb = c.color || [c.v, c.v, c.v];
        corners.forEach(([cx, cy], j) => {
            const i = k * 6 + j;
            pos.set(c.p, i * 3);
            nor.set([c.n[0] / len, c.n[1] / len, c.n[2] / len], i * 3);
            col.set(rgb, i * 3);
            lf[i] = c.color ? 0 : 1;
            uv[i * 2] = u0 + du * (0.012 + (cx + 0.5) * 0.976);
            uv[i * 2 + 1] = v0 + dv * (0.012 + (cy + 0.5) * 0.976);
            card.set([cx * c.size, cy * c.size, c.rot], i * 3);
        });
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aLeaf', new THREE.BufferAttribute(lf, 1));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aCard', new THREE.BufferAttribute(card, 3));
    return g;
}

function trunk(parts, h, r0, r1, bark = BARK, x = 0, z = 0, tiltX = 0, tiltZ = 0, y0 = 0) {
    // (flared at the foot when it stands on the ground)
    const g = new THREE.CylinderGeometry(r1, r0, h, 7, 2, true);
    const p = g.getAttribute('position');
    if (!y0) for (let i = 0; i < p.count; i++) if (p.getY(i) < -h * 0.49) p.setXYZ(i, p.getX(i) * 1.55, p.getY(i), p.getZ(i) * 1.55);
    g.translate(0, h / 2, 0);
    if (tiltX || tiltZ) { g.rotateZ(-tiltX); g.rotateX(tiltZ); }
    g.translate(x, y0, z);
    g.computeVertexNormals();
    parts.push(solid(g, 0, (c, px, py, pz) => c.copy(bark).multiplyScalar(0.72 + py * 0.5 + (Math.sin(px * 400 + pz * 370) * 0.5 + 0.5) * 0.22)));
}

/**
 * A mass of foliage at (x, y, z), radius r (sy: taller or flatter): its dark middle and the leaf cards over its
 * outside (not on the side that faces into the crown). `top` / `bottom`: the crown's extent, for the shading (pale
 * on top, dark underneath).
 */
function blob(parts, rand, x, y, z, r, sy = 0.85, detail = 1, top = 1, bottom = 0.25, opts = {}) {
    const g = new THREE.IcosahedronGeometry(r * 0.6 * (opts.core ?? 1), r > 0.2 && detail ? 1 : 0);
    g.scale(1, sy, 1);
    g.rotateY(rand() * 6.28);
    g.translate(x, y, z);
    const shade = (py, px, pz) => {
        const t = THREE.MathUtils.clamp((py - bottom) / Math.max(0.05, top - bottom), 0, 1);
        return 0.62 + t * 0.5 + Math.min(1, Math.hypot(px, pz) * 2) * 0.08;
    };
    parts.push(solid(g, 1, (c, px, py, pz) => { const v = shade(py, px, pz) * 0.56; c.setRGB(v, v, v); },
        (v, px, py, pz) => v.set(px - x, (py - y) / sy, pz - z).normalize().add(new THREE.Vector3(px - CROWN_MID[0], py - CROWN_MID[1], pz - CROWN_MID[2]).normalize().multiplyScalar(0.6)).add(new THREE.Vector3(0, 0.7, 0))));
    // the cards: spread evenly over the sphere, jittered
    const n = Math.max(6, Math.min(26, Math.round((r / 0.25) * (r / 0.25) * 16 * STYLE.cards * (opts.cards || 1))));
    const inward = new THREE.Vector3(x - CROWN_MID[0], (y - CROWN_MID[1]) * 0.6, z - CROWN_MID[2]);
    const off = inward.length() > 0.1;
    inward.normalize();
    const list = [], d = new THREE.Vector3(), cn = new THREE.Vector3();
    const phase = rand() * 6.28;
    for (let i = 0; i < n; i++) {
        const yy = 1 - (i + 0.5) / n * 1.75;                     // (down to a little under the middle: the underside's in shade anyway)
        const rad = Math.sqrt(Math.max(0, 1 - yy * yy)), a = i * 2.399963 + phase + (rand() - 0.5) * 0.5;
        d.set(Math.cos(a) * rad, yy, Math.sin(a) * rad);
        if (off && d.dot(inward) < -0.3) continue;
        const px = x + d.x * r * 0.84, py = y + d.y * r * 0.84 * sy, pz = z + d.z * r * 0.84;
        cn.set(px - CROWN_MID[0], py - CROWN_MID[1], pz - CROWN_MID[2]).normalize().multiplyScalar(0.7).add(d).add(new THREE.Vector3(0, 0.9, 0));
        list.push({ p: [px, py, pz], n: [cn.x, cn.y, cn.z], size: r * (1.1 + rand() * 0.5) * (opts.size || 1), v: shade(py, px, pz) + (rand() - 0.5) * 0.16, cell: opts.cell ?? STYLE.cell, rot: opts.upright ? 0 : 0.3 + rand() * 6 });
    }
    parts.push(cardsGeometry(list));
}
function ring(parts, rand, n, y, rad, r, sy, opts = {}) {
    for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rand() * 0.6, d = rad * (0.75 + rand() * 0.3);
        blob(parts, rand, Math.cos(a) * d, y + (rand() - 0.5) * (opts.dy || 0.06), Math.sin(a) * d, r * (0.85 + rand() * 0.3), sy, opts.detail ?? 1, opts.top, opts.bottom, opts);
    }
}
/** A conifer's tiers: a dark cone up the middle, boughs (cards) round each tier, drooping a little. */
function cone(parts, rand, y0, y1, r, tiers, dark, droop = 0) {
    const core = new THREE.ConeGeometry(r * 0.5, (y1 - y0) * 0.97, 8, 3, true);
    core.translate(0, y0 + (y1 - y0) * 0.485, 0);
    parts.push(solid(core, 1, (c, px, py) => { const v = (dark + (py - y0) / (y1 - y0) * 0.3) * 0.5; c.setRGB(v, v, v); }, (v, px, py, pz) => v.set(px, 0.35 * Math.hypot(px, pz) + 0.02, pz)));
    const list = [];
    for (let t = 0; t < tiers; t++) {
        const f = t / tiers, yb = y0 + (y1 - y0) * (f * 0.92 + 0.04), rr = r * (1 - f * 0.86);
        const n = Math.max(4, Math.round(rr * 30 * STYLE.cards));
        for (let i = 0; i < n; i++) {
            const a = i / n * 6.283 + rand() * 0.7 + t * 0.9, d = rr * (0.62 + rand() * 0.2), size = Math.max(0.075, rr * (0.75 + rand() * 0.3));
            const v = dark + (yb - y0) / (y1 - y0) * 0.4 + 0.25 + (rand() - 0.5) * 0.16;
            list.push({ p: [Math.cos(a) * d, yb - droop * 0.05 + (rand() - 0.5) * 0.03, Math.sin(a) * d], n: [Math.cos(a), 1.0, Math.sin(a)], size, v, cell: STYLE.cell, rot: (rand() - 0.5) * 0.9 });
        }
    }
    list.push({ p: [0, y1 - 0.03, 0], n: [0, 1, 0], size: 0.1, v: dark + 0.7, cell: STYLE.cell, rot: rand() * 6 });
    parts.push(cardsGeometry(list));
}

/** Which spray of foliage each shape wears, and how thickly. */
const SHAPE_LEAF = {
    round: ['broad', 1], oval: ['broad', 1], spreading: ['broad', 1], vase: ['broad', 0.9], airy: ['fine', 2.2], pyramid: ['broad', 0.9], tall: ['broad', 1],
    weeping: ['willow', 1], cone: ['needle', 1], pine: ['needle', 1.2], column: ['small', 1], small: ['broad', 1],
    shrub: ['small', 1], shrubLow: ['needle', 1], shrubTall: ['broad', 1], shrubBloom: ['broad', 0.8], shrubSumac: ['fine', 1.2]
};

const SHAPES = {
    // (open-grown trees here carry leaves from about a third of their height up)
    round(rand, parts) {
        trunk(parts, 0.34, 0.03, 0.02);
        blob(parts, rand, 0, 0.6, 0, 0.3, 1.3, 1, 1, 0.25);
        ring(parts, rand, 6, 0.5, 0.25, 0.22, 1.1, { top: 1, bottom: 0.25, dy: 0.2 });
        ring(parts, rand, 4, 0.76, 0.16, 0.2, 1, { top: 1, bottom: 0.25 });
        blob(parts, rand, 0, 0.88, 0, 0.15, 1, 1, 1, 0.25);
    },
    oval(rand, parts) {
        trunk(parts, 0.3, 0.028, 0.018);
        for (const y of [0.38, 0.52, 0.66, 0.8]) ring(parts, rand, 4, y, 0.2 * (1.15 - Math.abs(y - 0.6) * 1.3), 0.16, 1.1, { top: 1, bottom: 0.25 });
        blob(parts, rand, 0, 0.62, 0, 0.24, 1.6, 1, 1, 0.25);
        blob(parts, rand, 0, 0.9, 0, 0.13, 1.1, 1, 1, 0.25);
    },
    spreading(rand, parts) {
        trunk(parts, 0.3, 0.035, 0.026);
        for (let i = 0; i < 4; i++) { const a = i * 1.57 + rand(); trunk(parts, 0.26, 0.018, 0.01, BARK, 0, 0, Math.cos(a) * 0.8, Math.sin(a) * 0.8, 0.26); }
        ring(parts, rand, 8, 0.5, 0.3, 0.24, 1, { top: 1, bottom: 0.28, dy: 0.15 });
        ring(parts, rand, 5, 0.72, 0.2, 0.22, 0.95, { top: 1, bottom: 0.28 });
        blob(parts, rand, 0, 0.84, 0, 0.22, 0.9, 1, 1, 0.28);
    },
    vase(rand, parts) {
        trunk(parts, 0.26, 0.03, 0.024);
        for (let i = 0; i < 4; i++) { const a = i * 1.57 + rand(); trunk(parts, 0.4, 0.016, 0.01, BARK, 0, 0, Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0.24); }
        ring(parts, rand, 4, 0.48, 0.2, 0.17, 1, { top: 1, bottom: 0.3 });
        ring(parts, rand, 7, 0.68, 0.3, 0.22, 1.1, { top: 1, bottom: 0.3, dy: 0.16 });
        blob(parts, rand, 0, 0.86, 0, 0.2, 0.8, 1, 1, 0.3);
    },
    airy(rand, parts) {
        trunk(parts, 0.34, 0.028, 0.018);
        for (let i = 0; i < 3; i++) { const a = i * 2.1 + rand(); trunk(parts, 0.36, 0.014, 0.008, BARK, 0, 0, Math.cos(a) * 0.6, Math.sin(a) * 0.6, 0.3); }
        // fine leaves, light shade: small separate puffs with sky between them
        for (let i = 0; i < 16; i++) {
            const a = rand() * 6.28, d = Math.sqrt(rand()) * 0.36, y = 0.4 + rand() * 0.54;
            blob(parts, rand, Math.cos(a) * d, y, Math.sin(a) * d, 0.1 + rand() * 0.06, 0.8, 0, 1, 0.35, { size: 1.15, core: 0.45 });
        }
    },
    pyramid(rand, parts) {
        trunk(parts, 0.95, 0.028, 0.008);
        const layers = [[0.26, 0.38, 0.17], [0.4, 0.33, 0.17], [0.54, 0.26, 0.16], [0.68, 0.18, 0.14], [0.82, 0.1, 0.12]];
        for (const [y, rad, r] of layers) ring(parts, rand, Math.max(3, Math.round(rad * 18)), y, rad, r, 0.8, { top: 1, bottom: 0.15 });
        blob(parts, rand, 0, 0.93, 0, 0.08, 1.3, 1, 1, 0.15);
    },
    tall(rand, parts) {
        trunk(parts, 0.6, 0.03, 0.016, new THREE.Color(0x8a8070));
        for (let i = 0; i < 11; i++) {
            const a = rand() * 6.28, d = 0.1 + rand() * 0.24, y = 0.38 + rand() * 0.52;
            blob(parts, rand, Math.cos(a) * d, y, Math.sin(a) * d, 0.14 + rand() * 0.09, 0.8, 1, 1, 0.4);
        }
    },
    weeping(rand, parts) {
        trunk(parts, 0.55, 0.035, 0.022);
        blob(parts, rand, 0, 0.78, 0, 0.34, 0.6, 1, 1, 0.3, { size: 0.85, cards: 1.4 });
        // the curtain of hanging shoots: strands all over the dome, further out and longer the lower they hang
        const list = [];
        for (let i = 0; i < 46; i++) {
            const f = (i + rand()) / 46, y = 0.82 - f * 0.5, a = i * 2.399963 + rand() * 0.5, d = (0.14 + 0.3 * Math.sqrt(f)) * (0.85 + rand() * 0.3);
            list.push({ p: [Math.cos(a) * d, y, Math.sin(a) * d], n: [Math.cos(a), 0.9, Math.sin(a)], size: (0.26 + f * 0.1) * (0.85 + rand() * 0.3), v: Math.min(1.05, 0.74 + (y - 0.3) * 0.6 + (rand() - 0.5) * 0.14), cell: LEAF_CELLS.willow, rot: (rand() - 0.5) * 0.24 });
        }
        parts.push(cardsGeometry(list));
    },
    cone(rand, parts) {
        trunk(parts, 0.3, 0.025, 0.012);
        cone(parts, rand, 0.06, 1, 0.5, 8, 0.5, 0.25);
    },
    pine(rand, parts) {
        trunk(parts, 0.9, 0.028, 0.01);
        // white pine: horizontal tufts in tiers, gappy and lopsided
        for (let i = 0; i < 7; i++) {
            const y = 0.3 + i * 0.1, a = rand() * 6.28, d = 0.08 + rand() * 0.18 * (1 - i / 9);
            blob(parts, rand, Math.cos(a) * d, y, Math.sin(a) * d, 0.2 * (1 - i / 10), 0.4, 1, 1, 0.25);
        }
        blob(parts, rand, 0, 0.98, 0, 0.07, 1.2, 1, 1, 0.25);
    },
    column(rand, parts) {
        trunk(parts, 0.1, 0.03, 0.02);
        cone(parts, rand, 0.03, 1, 0.5, 6, 0.55, 0);
        blob(parts, rand, 0, 0.36, 0, 0.4, 1.0, 1, 1, 0);
    },
    small(rand, parts) {
        trunk(parts, 0.3, 0.04, 0.025);
        ring(parts, rand, 6, 0.52, 0.26, 0.22, 0.9, { top: 1, bottom: 0.25, dy: 0.14 });
        blob(parts, rand, 0, 0.7, 0, 0.27, 0.9, 1, 1, 0.25);
    },
    // a clipped or rounded bush (boxwood, burning bush)
    shrub(rand, parts) {
        ring(parts, rand, 4, 0.42, 0.24, 0.3, 0.9, { top: 1, bottom: 0 });
        blob(parts, rand, 0, 0.55, 0, 0.36, 0.9, 1, 1, 0);
    },
    // low and spreading (yew): wider than it's tall
    shrubLow(rand, parts) {
        ring(parts, rand, 6, 0.36, 0.3, 0.26, 0.75, { top: 0.8, bottom: 0, dy: 0.1 });
        blob(parts, rand, 0, 0.5, 0, 0.32, 0.8, 1, 0.8, 0);
    },
    // upright and arching on many stems (honeysuckle, dogwood)
    shrubTall(rand, parts) {
        for (let i = 0; i < 5; i++) { const a = i * 1.257 + rand(); trunk(parts, 0.62, 0.014, 0.008, new THREE.Color(i % 2 ? 0x6a3a30 : 0x5a4030), Math.cos(a) * 0.04, Math.sin(a) * 0.04, Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0); }
        ring(parts, rand, 6, 0.6, 0.3, 0.2, 1, { top: 1, bottom: 0.2, dy: 0.2 });
        ring(parts, rand, 3, 0.4, 0.16, 0.16, 1, { top: 1, bottom: 0.2 });
        blob(parts, rand, 0, 0.8, 0, 0.2, 0.9, 1, 1, 0.2);
    },
    // a hydrangea: a round bush with mopheads of flowers all over the top (blue, pink or cream by the model)
    shrubBloom(rand, parts, variant = 0) {
        ring(parts, rand, 4, 0.4, 0.22, 0.3, 0.9, { top: 1, bottom: 0 });
        blob(parts, rand, 0, 0.52, 0, 0.36, 0.9, 1, 1, 0);
        const tint = [[0.5, 0.58, 1.0], [1.0, 0.62, 0.8], [0.98, 0.95, 0.82]][variant % 3];
        const list = [];
        for (let i = 0; i < 15; i++) {
            const yy = 1 - (i + 0.5) / 15 * 1.05, rad = Math.sqrt(1 - yy * yy), a = i * 2.399963 + rand();
            const k = 0.85 + rand() * 0.3;
            list.push({ p: [Math.cos(a) * rad * 0.44, 0.5 + yy * 0.38, Math.sin(a) * rad * 0.44], n: [Math.cos(a) * rad, yy + 0.4, Math.sin(a) * rad], size: 0.2 + rand() * 0.08, color: tint.map((c) => c * k), cell: LEAF_CELLS.blossom, rot: rand() * 6 });
        }
        parts.push(cardsGeometry(list));
    },
    // staghorn sumac: bare forking stems, a flat umbrella of compound leaves, red fruit cones standing up out of it
    shrubSumac(rand, parts) {
        for (let i = 0; i < 4; i++) { const a = i * 1.57 + rand(); trunk(parts, 0.7, 0.016, 0.009, new THREE.Color(0x6a5446), Math.cos(a) * 0.03, Math.sin(a) * 0.03, Math.cos(a) * 0.38, Math.sin(a) * 0.38, 0); }
        ring(parts, rand, 7, 0.72, 0.32, 0.2, 0.6, { top: 1, bottom: 0.5, dy: 0.08, size: 1.3 });
        ring(parts, rand, 5, 0.56, 0.2, 0.17, 0.7, { top: 1, bottom: 0.4, dy: 0.08, size: 1.2 });
        blob(parts, rand, 0, 0.8, 0, 0.24, 0.6, 1, 1, 0.5, { size: 1.3 });
        const list = [];
        for (let i = 0; i < 7; i++) {
            const a = i * 0.9 + rand(), d = 0.1 + rand() * 0.26;
            list.push({ p: [Math.cos(a) * d, 0.9 + rand() * 0.05, Math.sin(a) * d], n: [0, 1, 0], size: 0.22, color: [0.8, 0.8, 0.8], cell: LEAF_CELLS.drupe, rot: 0 });
        }
        parts.push(cardsGeometry(list));
    }
};
export const SHAPE_NAMES = Object.keys(SHAPES);
/** Crowns that keep their leaves through the winter. */
export const EVERGREEN = new Set(['cone', 'pine', 'column', 'shrub', 'shrubLow']);
const isShrub = (shape) => shape.startsWith('shrub');

function buildShape(name, seed, variant = 0, cards = 1) {
    const parts = [];
    const [cell, thick] = SHAPE_LEAF[name] || ['broad', 1];
    STYLE.cell = LEAF_CELLS[cell];
    STYLE.cards = thick * cards;
    SHAPES[name](mulberry32(seed), parts, variant);
    const g = mergeGeometries(parts, false);
    // (the cards open out past their middles, and the wind moves it all: room for that when it's culled)
    g.computeBoundingSphere();
    g.boundingSphere.radius += 0.5;
    return g;
}

function buildBillboardGeometry() {
    const a = new THREE.PlaneGeometry(1, 1);
    a.translate(0, 0.5, 0);
    const b = a.clone();
    b.rotateY(Math.PI / 2);
    return mergeGeometries([a, b], false);
}

// What the crowns' vertex shaders do: the wind, and the leaf cards opened out towards the camera
const TREE_VERTEX_HEADER = /* glsl */`
attribute float aLeaf;
attribute vec3 aCard;
uniform float uBlossom;
varying float vBlossom;
varying vec3 vBlossomCol;
${WIND_GLSL}
`;
const TREE_PROJECT = /* glsl */`
vec4 mvPosition = vec4(transformed, 1.0);
float treeH = 1.0;
float treeW = 1.0;
vec3 treeBase = vec3(0.0);
#ifdef USE_INSTANCING
    mvPosition = instanceMatrix * mvPosition;
    treeH = length(instanceMatrix[1].xyz);
    treeW = length(instanceMatrix[0].xyz);
    treeBase = instanceMatrix[3].xyz;
#endif
float treeCard = step(0.0001, abs(aCard.x) + abs(aCard.y));
float treeFol = max(aLeaf, treeCard);
// the wind: the whole tree leans with the gust and rocks (more the higher up), its boughs shift on their own
float treeGust = windGust(treeBase.xz);
float treePh = treeBase.x * 0.37 + treeBase.z * 0.23;
float treeSway = (0.16 + 0.84 * treeGust) * uWindStrength;
float treeUp = transformed.y;
vec2 treeBend = uWindDir * (0.62 + 0.38 * sin(uWindTime * 1.25 + treePh)) * treeSway * treeUp * treeUp * treeH * 0.02;
vec3 treeJig = vec3(sin(uWindTime * 2.1 + transformed.x * 23.0 + treePh), sin(uWindTime * 1.7 + transformed.z * 19.0 + treePh * 1.3) * 0.5, sin(uWindTime * 2.6 + transformed.y * 29.0 + treePh))
    * treeFol * treeSway * 0.008 * treeH;
mvPosition.xyz += vec3(treeBend.x, -dot(treeBend, treeBend) * 0.03, treeBend.y) + treeJig;
mvPosition = modelViewMatrix * mvPosition;
// a leaf card: opened out in the view plane round its middle, turned by its own angle, fluttering
float treeAng = aCard.z + sin(uWindTime * 2.3 + aCard.z * 9.0 + transformed.x * 31.0 + treePh) * 0.16 * min(treeSway, 1.6) * treeCard;
vec2 treeOff = aCard.xy * sqrt(treeH * treeW);
mvPosition.xy += vec2(cos(treeAng) * treeOff.x - sin(treeAng) * treeOff.y, sin(treeAng) * treeOff.x + cos(treeAng) * treeOff.y);
gl_Position = projectionMatrix * mvPosition;
`;
const TREE_COLOR = /* glsl */`
vColor = vec3(1.0);
#ifdef USE_COLOR
    vColor *= color;
#endif
#ifdef USE_INSTANCING_COLOR
    vColor *= mix(vec3(1.0), instanceColor, aLeaf);
#endif
`;
// (after the position: the light that comes through a crown from behind)
const TREE_BACKLIGHT = /* glsl */`
{
    vec3 treeV = normalize(cameraPosition - (treeBase + vec3(0.0, treeH * 0.6, 0.0)));
    float treeBack = pow(max(dot(-treeV, uSunDir), 0.0), 2.5) * uSunUp;
    vColor *= mix(vec3(1.0), vec3(1.55, 1.42, 0.78), aLeaf * treeBack * 0.6);
    // cherry blossom: each tree its own pink, paler towards the tips
    float blH = fract(sin(dot(treeBase.xz, vec2(12.9898, 78.233))) * 43758.5453);
    vBlossom = treeFol;
    vBlossomCol = mix(mix(vec3(0.98, 0.52, 0.68), vec3(1.0, 0.78, 0.86), blH), vec3(1.0, 0.94, 0.97), clamp(transformed.y * 0.9 - 0.2, 0.0, 0.6));
}
`;
function patchTreeShader(shader, colour, evergreen = false) {
    Object.assign(shader.uniforms, WIND, seasonUniforms(evergreen));
    let v = SEASON_VERT_HEAD + TREE_VERTEX_HEADER + shader.vertexShader.replace('#include <project_vertex>', TREE_PROJECT + SEASON_VERT + (colour ? TREE_BACKLIGHT : ''));
    if (colour) v = v.replace('#include <color_vertex>', TREE_COLOR);
    shader.vertexShader = v;
    // (foliage takes more of the sky's light than a solid would: it comes through and between the leaves)
    if (colour) {
        Object.assign(shader.uniforms, BLOSSOM);
        shader.fragmentShader = BLOSSOM_FRAG_HEAD + SEASON_FRAG_HEAD + shader.fragmentShader
            .replace('#include <color_fragment>', BLOSSOM_FRAG.replace('#include <color_fragment>', '#include <color_fragment>\n' + SEASON_COLOR))
            .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= 1.9;');
    } else {
        shader.vertexShader = shader.vertexShader.replace(/^varying float vBlossom;\nvarying vec3 vBlossomCol;\n/m, '');
        shader.fragmentShader = SEASON_FRAG_HEAD + shader.fragmentShader.replace('#include <alphatest_fragment>', SEASON_DEPTH + '#include <alphatest_fragment>');
    }
}

const TREE_TEXTURE_DIR = '/newmap2/OSM2World-latest-bin/textures/';
const _hsl = {};
const BILLBOARD_GREEN = new THREE.Color(0x4a7a30);

export class TreeSystem {
    /**
     * @param {Array<{x,y,z,h,r,sp,seed}>} trees from loadVegetation (y = ground under the trunk)
     * @param {object} options
     *   cellSize      m per LOD cell (default 160)
     *   lod0Distance  cells closer than this get 3D trees (default 240)
     *   shrubDistance shrubs past this aren't drawn (default 140)
     *   castShadows   3D trees cast shadows (default true)
     *   variants      models per crown shape (default 2)
     *   cards         how thickly the crowns are leaved (default 1; less on slow machines)
     */
    constructor(trees, options = {}) {
        this.cellSize = options.cellSize || 160;
        this.lod0Distance = options.lod0Distance ?? 240;
        this.shrubDistance = options.shrubDistance ?? 140;
        this.castShadows = options.castShadows !== false;
        this.variants = Math.max(1, options.variants || 2);
        this.root = new THREE.Group();
        this.root.name = 'tree_system_root';
        this.cells = [];
        // instances are kept relative to this (out in Ohio: ohioNature.js; precise far from the world's origin)
        this.origin = options.origin || { x: 0, z: 0 };
        this.treeCount = trees.length;

        const tex = (file) => {
            const t = new THREE.TextureLoader().load(TREE_TEXTURE_DIR + file);
            t.colorSpace = THREE.SRGBColorSpace;
            t.anisotropy = options.anisotropy || 4;
            return t;
        };
        this.geometries = {};
        for (const s of SHAPE_NAMES) this.geometries[s] = Array.from({ length: this.variants }, (_, i) => buildShape(s, 1000 + SHAPE_NAMES.indexOf(s) * 131 + i * 7919, i, options.cards ?? 1));
        this.billboard = buildBillboardGeometry();
        const leaves = leafAtlas(options.anisotropy || 4);
        // (the species colour tints only the foliage, never the bark: TREE_COLOR)
        const solid = new THREE.MeshLambertMaterial({ vertexColors: true, map: leaves, alphaTest: 0.5, shadowSide: THREE.DoubleSide });
        solid.name = 'TreeCrowns';
        solid.onBeforeCompile = (shader) => patchTreeShader(shader, true);
        solid.customProgramCacheKey = () => 'kaj-trees-cards-v7';
        // the shadow pass needs the same cards and the same wind (there they open out towards the sun)
        const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leaves, alphaTest: 0.5 });
        depth.onBeforeCompile = (shader) => patchTreeShader(shader, false);
        depth.customProgramCacheKey = () => 'kaj-trees-cards-depth-v3';
        // (evergreens: the same shaders, but the seasons pass them by: treeSeasons.js)
        const green = solid.clone(), greenDepth = depth.clone();
        green.name = 'TreeCrownsEvergreen';
        green.onBeforeCompile = (shader) => patchTreeShader(shader, true, true);
        green.customProgramCacheKey = solid.customProgramCacheKey;
        greenDepth.onBeforeCompile = (shader) => patchTreeShader(shader, false, true);
        greenDepth.customProgramCacheKey = depth.customProgramCacheKey;
        this.materials = {
            solid,
            depth,
            green,
            greenDepth,
            broadBillboard: new THREE.MeshLambertMaterial({ map: tex('arbaro_tree_broad_leaved.png'), alphaTest: 0.5, side: THREE.DoubleSide }),
            coniferBillboard: new THREE.MeshLambertMaterial({ map: tex('arbaro_tree_coniferous.png'), alphaTest: 0.5, side: THREE.DoubleSide })
        };
        // the far billboards blossom too
        for (const m of [this.materials.broadBillboard, this.materials.coniferBillboard]) {
            m.onBeforeCompile = (shader) => {
                Object.assign(shader.uniforms, BLOSSOM, seasonUniforms(m === this.materials.coniferBillboard));
                shader.vertexShader = SEASON_VERT_HEAD + 'varying float vBlossom;\nvarying vec3 vBlossomCol;\n' + shader.vertexShader.replace('#include <project_vertex>',
                    '#include <project_vertex>\nvBlossom = 1.0;\n#ifdef USE_INSTANCING\nvec3 blP = instanceMatrix[3].xyz;\n#else\nvec3 blP = modelMatrix[3].xyz;\n#endif\nvSeason = vec3(fract(sin(dot(floor(blP.xz * 2.0), vec2(39.3467, 11.135))) * 24634.6345), 1.0, 0.0);\nvBlossomCol = mix(vec3(0.98, 0.55, 0.7), vec3(1.0, 0.82, 0.88), fract(sin(dot(blP.xz, vec2(12.9898, 78.233))) * 43758.5453));');
                shader.fragmentShader = BLOSSOM_FRAG_HEAD + SEASON_FRAG_HEAD + shader.fragmentShader.replace('#include <color_fragment>', BLOSSOM_FRAG.replace('#include <color_fragment>', '#include <color_fragment>\n' + SEASON_BILLBOARD));
            };
            m.customProgramCacheKey = () => 'kaj-tree-billboard-blossom-v4';
        }
        this._build(trees);
    }

    _bucket(trees, size) {
        const buckets = new Map();
        for (const t of trees) {
            if (!Number.isFinite(t.x) || !Number.isFinite(t.z) || !(t.h > 0.3)) continue;
            const ix = Math.floor(t.x / size), iz = Math.floor(t.z / size), key = ix * 100003 + iz;
            let b = buckets.get(key);
            if (!b) buckets.set(key, (b = { ix, iz, trees: [] }));
            b.trees.push(t);
        }
        return buckets.values();
    }

    /** Per tree: its yaw, stretch, model variant and colour, decided from its seed so every LOD agrees. */
    _look(t, color) {
        const r = mulberry32(t.seed * 2654435761 + Math.round(t.x * 7) + Math.round(t.z * 13));
        const s = SPECIES[t.sp] || SPECIES[2];
        // (each tree its own shade of its species: a little yellower or bluer, fuller or duller, lighter or darker)
        color.set(s.color).offsetHSL((r() - 0.5) * 0.05, (r() - 0.5) * 0.16, (r() - 0.5) * 0.09);
        // (never so dark that a spruce stands there as a black cut-out)
        color.getHSL(_hsl); if (_hsl.l < 0.25) color.setHSL(_hsl.h, _hsl.s, 0.2 + _hsl.l * 0.2);
        // (the cards' shading and the foliage sheet's greys average about half: lift the species colour so the crown averages it)
        color.multiplyScalar(1.9);
        return { yaw: r() * Math.PI * 2, stretch: 0.9 + r() * 0.2, variant: Math.floor(r() * this.variants), shape: s.shape, conifer: s.conifer };
    }

    /**
     * Each tree's instance matrix and colour, kept per cell and per mesh (crown shape + variant for the 3D trees, 'bb0' /
     * 'bb1' for the broad / conifer billboards). update() copies the cells in range into one pooled InstancedMesh per kind,
     * so the whole forest is ~40 draw calls however many cells are in view.
     */
    _build(trees) {
        const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), color = new THREE.Color();
        const size = this.cellSize, ox = this.origin.x, oz = this.origin.z;
        for (const b of this._bucket(trees, size)) {
            const cell = { minX: b.ix * size, minZ: b.iz * size, maxX: (b.ix + 1) * size, maxZ: (b.iz + 1) * size, groups: new Map() };
            const add = (key, list, fill) => {
                if (!list.length) return;
                const mats = new Float32Array(list.length * 16), cols = new Float32Array(list.length * 3);
                list.forEach((d, i) => { fill(d); m.toArray(mats, i * 16); color.toArray(cols, i * 3); });
                cell.groups.set(key, { mats, cols, n: list.length });
            };
            const looks = b.trees.map((t) => ({ t, look: this._look(t, color), c: color.clone() }));
            const byKey = new Map();
            for (const d of looks) { const key = d.look.shape + ':' + d.look.variant; (byKey.get(key) || byKey.set(key, []).get(key)).push(d); }
            for (const [key, list] of byKey) add(key, list, (d) => {
                const w = Math.max(d.t.r * 2, 0.6);
                m.compose(p.set(d.t.x - ox, d.t.y, d.t.z - oz), q.setFromAxisAngle(up, d.look.yaw), sc.set(w * d.look.stretch, d.t.h, w / d.look.stretch));
                color.copy(d.c);
            });
            // far: crossed quads (no shrubs), tinted towards each species' colour
            for (const conifer of [false, true]) {
                add('bb' + (+conifer), looks.filter((d) => !isShrub(d.look.shape) && d.look.conifer === conifer), (d) => {
                    const w = Math.max(d.t.r * 2.2, d.t.h * 0.35);
                    m.compose(p.set(d.t.x - ox, d.t.y, d.t.z - oz), q.setFromAxisAngle(up, d.look.yaw), sc.set(w, d.t.h, w));
                    const c = d.c.clone().multiplyScalar(1.15 / 1.9);   // (a touch lighter: the leaf texture is darker than the 3D crowns)
                    color.setRGB(THREE.MathUtils.clamp(c.r / BILLBOARD_GREEN.r, 0.5, 1.7), THREE.MathUtils.clamp(c.g / BILLBOARD_GREEN.g, 0.5, 1.4), THREE.MathUtils.clamp(c.b / BILLBOARD_GREEN.b, 0.5, 2.2));
                });
            }
            this.cells.push(cell);
        }
        if (this.pools) return;
        this.pools = new Map();
        for (const shape of SHAPE_NAMES) for (let v = 0; v < this.variants; v++) this._pool(shape + ':' + v, this.geometries[shape][v], EVERGREEN.has(shape) ? this.materials.green : this.materials.solid, this.castShadows && !isShrub(shape));
        this._pool('bb0', this.billboard, this.materials.broadBillboard, false);
        this._pool('bb1', this.billboard, this.materials.coniferBillboard, false);
        this._state = '';
    }

    _pool(key, geometry, material, shadow, capacity = 256) {
        const old = this.pools.get(key);
        const mesh = new THREE.InstancedMesh(geometry, material, capacity);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.setColorAt(0, new THREE.Color());
        mesh.castShadow = shadow;
        mesh.receiveShadow = !key.startsWith('bb');
        mesh.name = key.startsWith('bb') ? 'trees_far' : key.startsWith('shrub') ? 'shrubs' : 'trees_near';
        if (material === this.materials.solid) mesh.customDepthMaterial = this.materials.depth;
        else if (material === this.materials.green) mesh.customDepthMaterial = this.materials.greenDepth;
        mesh.count = 0;
        mesh.matrixAutoUpdate = false;
        mesh.position.set(this.origin.x, 0, this.origin.z);
        mesh.updateMatrix();
        mesh.updateMatrixWorld(true);
        if (old) { this.root.remove(old); old.dispose(); }
        this.root.add(mesh);
        this.pools.set(key, mesh);
        return mesh;
    }

    /**
     * Fills the pools from the cells in range of the camera: 3D trees within lod0Distance (shrubs within shrubDistance),
     * billboards out to viewDistance. Only redone when the camera enters another cell or the view distance changes.
     */
    update(cameraPosition, viewDistance) {
        const cx = cameraPosition.x, cz = cameraPosition.z, size = this.cellSize;
        const state = Math.floor(cx / size) + ',' + Math.floor(cz / size) + ',' + Math.round(viewDistance / 40);
        if (state === this._state) return;
        this._state = state;
        const take = new Map();
        for (const cell of this.cells) {
            const d = Math.hypot(Math.max(cell.minX - cx, 0, cx - cell.maxX), Math.max(cell.minZ - cz, 0, cz - cell.maxZ));
            if (d >= viewDistance) continue;
            for (const [key, g] of cell.groups) {
                const bb = key.startsWith('bb');
                if (bb ? d < this.lod0Distance : d >= (key.startsWith('shrub') ? this.shrubDistance : this.lod0Distance)) continue;
                (take.get(key) || take.set(key, []).get(key)).push(g);
            }
        }
        for (const [key, mesh0] of this.pools) {
            const list = take.get(key) || [];
            const n = list.reduce((s, g) => s + g.n, 0);
            let mesh = mesh0;
            if (n > mesh.instanceMatrix.count) mesh = this._pool(key, mesh.geometry, mesh.material, mesh.castShadow, Math.ceil(n * 1.3));
            let o = 0;
            for (const g of list) { mesh.instanceMatrix.array.set(g.mats, o * 16); mesh.instanceColor.array.set(g.cols, o * 3); o += g.n; }
            mesh.count = n;
            mesh.instanceMatrix.needsUpdate = true;
            mesh.instanceColor.needsUpdate = true;
            if (n) mesh.computeBoundingSphere();
            mesh.visible = n > 0;
        }
    }

    /** Swaps the trees for another set (Ohio's round the player: ohioNature.js), relative to `origin`; meshes kept. */
    setTrees(trees, origin = this.origin) {
        this.cells.length = 0;
        this.origin = origin;
        this.treeCount = trees.length;
        this._build(trees);
        for (const mesh of this.pools.values()) { mesh.position.set(origin.x, 0, origin.z); mesh.updateMatrix(); mesh.updateMatrixWorld(true); }
        this._state = '';
    }

    /** (the crowns are matte now and take no reflections; kept for the caller) */
    setEnvironmentMap() {}

    dispose() {
        for (const list of Object.values(this.geometries)) list.forEach((g) => g.dispose());
        this.billboard.dispose();
        for (const mat of [this.materials.broadBillboard, this.materials.coniferBillboard]) { if (mat.map) mat.map.dispose(); mat.dispose(); }
        this.materials.solid.dispose();
        this.materials.depth.dispose();
        for (const mesh of this.pools.values()) mesh.dispose();
        this.root.clear();
        this.cells.length = 0;
    }
}
