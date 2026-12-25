/**
 * js/game/townLooks.js
 *
 * How the regions of Ohio's other towns look (towns.js says which is where):
 *   regionLook   a building's front by the region it's in, where the map says nothing about it (streamBuildings.js): brick
 *                and painted shopfronts with awnings downtown and among the bars, painted houses in the old town, plain
 *                block and stucco along the strip, tin in the industrial park
 *   isPaved      whether the ground there is pavement rather than lawn (mapStream.js, the grass): between the shops downtown
 *   regionThings what stands along the kerb there besides what every street has (ohioStreetFurniture.js), and
 *                regionKinds() its models
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const hash = (n, salt) => { let h = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((salt | 0) + 0x632be5ab, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15; return (h >>> 0) / 4294967296; };
const of = (l, u) => l[Math.min(l.length - 1, Math.floor(u * l.length))];
const BRICK = ['#9c4a36', '#b5603f', '#7d3a2c', '#a36b52', '#8a4b3a', '#c08a63', '#6f3327', '#b98e6a'];
const PAINTED = ['#e6dcc0', '#5f7a86', '#8c9a78', '#c7a24f', '#a8553f', '#d9d2bf', '#3f4f5e', '#b7c2ae', '#e9e4d6', '#7b5c72'];
const HERITAGE = ['#f1f0ea', '#d8c06a', '#7f9aa8', '#9db08a', '#b5674f', '#c9b9d6', '#e6dcc0', '#6f7d8a', '#efe6c8', '#a7bfb5'];
const STUCCO = ['#d8cfbd', '#c9c2b4', '#e4ddcd', '#b9a894', '#cfd2cf'];
const TIN = ['#e4e5e2', '#c9ccce', '#8d9296', '#9fb0b8', '#b7a78c'];
const AWNING = ['#7a1f22', '#1f4a36', '#243f6b', '#2a2a2c', '#b5762a', '#5a2c54'];

/** The look (buildingLooks.json fields) for a building in region 0..6 with nothing said about it, or null to leave it be. */
export function regionLook(id, rec, area, region) {
    if (rec.model || area < 60) return null;
    const n = parseInt(String(id).replace(/\D/g, ''), 10) | 0, u = (k) => hash(n, k), told = rec.wc || rec.wm;
    const house = /^(house|detached|residential|semidetached_house|bungalow|static_caravan)$/.test(rec.bt || '') || (!rec.bt && area < 330 && !(rec.fl > 2) && !rec.shop && !rec.amenity && !rec.office);
    if (region <= 1) {
        if (area > 4500 || /^(church|cathedral|chapel|school|hospital|university|college|garage|garages|shed)$/.test(rec.bt || '') || rec.amenity === 'place_of_worship') return null;
        // (a house on the square is still a house, painted)
        if (house) return told ? null : { wc: of(HERITAGE, u(1)), trim: '#f4f2ec' };
        const painted = u(2) < 0.3, l = { trim: of(['#efede6', '#2f3236', '#d8cba8', '#4a5f52'], u(3)) };
        if (!told) { l.style = painted ? 'concrete' : 'brick'; l.wc = of(painted ? PAINTED : BRICK, u(4)); }
        if (area < 1600 && !(rec.fl > 6)) { l.kind = 'shop'; if (u(5) < 0.6) l.awning = of(AWNING, u(6)); if (!rec.fl) l.fl = u(7) < 0.35 ? 1 : u(7) < 0.85 ? 2 : 3; }
        return l;
    }
    if (told) return null;
    if (region === 2 && house) return { wc: of(HERITAGE, u(8)), trim: u(9) < 0.8 ? '#f4f2ec' : '#3a3d40' };
    if (region === 4 && !house && area < 6000) return { style: u(10) < 0.45 ? 'brick' : 'concrete', wc: of(u(10) < 0.45 ? BRICK : STUCCO, u(11)), trim: '#4a4c50' };
    if (region === 6 && area > 250) return { style: 'metal', wc: of(TIN, u(12)), trim: '#7b8085' };
    return null;
}

const HOUSEY = (b) => { if (b._housey === undefined) { const a = b.a; b._housey = !a.shop && !a.amenity && !a.office && a.kind !== 'shop' && (/^(house|detached|residential|semidetached_house|bungalow|garage|garages|shed)$/.test(a.bt || '') || (!a.bt && b.area < 330)); } return b._housey; };
/**
 * Is the ground at (x, z) paved? Downtown and among the bars, within reach of a shop or an office and not in a house's yard.
 * `near(x, z, r, fn)` calls fn(building, distance to its box).
 */
export function isPaved(region, x, z, near) {
    if (region > 1) return false;
    let shop = false, yard = false;
    near(x, z, 30, (b, d) => { if (HOUSEY(b)) { if (d < 13) yard = true; } else if (b.area > 60) shop = true; });
    return shop && !yard;
}

// ---- along the kerb ----
/** [kind, every m, how far off the kerb, how much it varies, salt, share of kerbs that have it] by region 0..6. */
export const regionThings = Object.freeze([
    [['planter', 17, 1.9, 0.2, 201, 1], ['streetTree', 19, 1.25, 0.15, 211, 0.85], ['bannerPole', 38, 0.7, 0.05, 221, 1], ['cafeTable', 47, 2.7, 0.4, 231, 0.6], ['sandwichBoard', 41, 2.1, 0.5, 241, 0.7]],
    [['lightString', 9, 1.0, 0, 251, 0.75], ['cafeTable', 21, 2.8, 0.4, 261, 0.9], ['planter', 26, 2.0, 0.3, 271, 1], ['sandwichBoard', 33, 2.1, 0.5, 281, 0.9], ['barrelTable', 36, 2.4, 0.5, 291, 0.6]],
    [['flagPole', 95, 5.2, 0.5, 301, 0.5], ['birdBath', 80, 5.6, 0.5, 311, 0.4]],
    [['kidsBike', 90, 5.0, 0.6, 321, 0.4]],
    [['sandwichBoard', 60, 2.1, 0.5, 331, 0.6], ['flagPole', 85, 3.4, 0.4, 341, 0.6], ['planter', 45, 2.2, 0.3, 351, 0.5]],
    [['picnicTable', 45, 5.0, 0.5, 361, 0.8], ['flagPole', 110, 4.2, 0.4, 371, 0.5]],
    [['palletStack', 48, 4.0, 0.6, 381, 0.7], ['oilDrums', 60, 3.6, 0.6, 391, 0.7], ['dumpster', 75, 4.0, 0.5, 401, 0.6]]
]);

const _c = new THREE.Color();
function part(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    geo = geo.index ? geo.toNonIndexed() : geo;
    geo.deleteAttribute('uv');
    if (rx || ry || rz) geo.rotateX(rx).rotateY(ry).rotateZ(rz);
    geo.translate(x, y, z);
    _c.set(color).convertSRGBToLinear();
    const n = geo.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
}
const box = (w, h, d, c, x = 0, y = 0, z = 0, rx, ry, rz) => part(new THREE.BoxGeometry(w, h, d), c, x, y + h / 2, z, rx, ry, rz);
const cyl = (a, b, h, c, x = 0, y = 0, z = 0, s = 10, rx, ry, rz) => part(new THREE.CylinderGeometry(a, b, h, s), c, x, y, z, rx, ry, rz);
const sph = (r, c, x, y, z, sy = 1, s = 8) => part(new THREE.SphereGeometry(r, s, Math.max(4, s - 2)).scale(1, sy, 1), c, x, y, z);
const G = mergeGeometries;

/** Models as ohioStreetFurniture.js's kinds (metres, base at y = 0, +z to the road; `lit`: drawn glowing). */
export function regionKinds() {
    const flowers = ['#d1453b', '#f4d03f', '#e06a9a', '#ffffff', '#8e5bd0'];
    const planter = [box(1.1, 0.5, 0.5, '#8d8a82'), box(1.02, 0.06, 0.42, '#3c2f25', 0, 0.48, 0)];
    for (let i = 0; i < 11; i++) { const x = -0.45 + (i % 6) * 0.18, z = i < 6 ? -0.1 : 0.1; planter.push(sph(0.1, '#3f7a3a', x, 0.58, z, 0.8, 6), sph(0.05, flowers[(i * 3) % 5], x + 0.03, 0.68 + (i % 3) * 0.03, z, 1, 5)); }
    const tree = [box(1.1, 0.02, 1.1, '#3a3b3e'), cyl(0.06, 0.09, 2.3, '#5b4635', 0, 1.15, 0, 8), cyl(0.03, 0.05, 0.9, '#5b4635', 0.22, 2.4, 0, 6, 0, 0, -0.5), cyl(0.03, 0.05, 0.9, '#5b4635', -0.22, 2.4, 0.05, 6, 0, 0, 0.5)];
    for (const [x, y, z, r, c] of [[0, 3.3, 0, 0.95, '#3f7d38'], [0.55, 2.95, 0.2, 0.65, '#4a8a40'], [-0.5, 3.0, -0.25, 0.7, '#376f33'], [0.1, 2.85, -0.5, 0.6, '#44833b'], [-0.1, 3.9, 0.15, 0.6, '#4f9145']]) tree.push(sph(r, c, x, y, z, 0.85, 9));
    const banner = [cyl(0.045, 0.06, 4.4, '#23262a', 0, 2.2, 0, 8), sph(0.09, '#c9a94e', 0, 4.45, 0)];
    for (const s of [-1, 1]) banner.push(box(0.6, 0.03, 0.03, '#23262a', s * 0.33, 4.1, 0), box(0.5, 1.25, 0.015, s < 0 ? '#a3282c' : '#1f4a7a', s * 0.36, 2.83, 0), box(0.5, 0.12, 0.02, '#f0c23b', s * 0.36, 3.2, 0), box(0.24, 0.24, 0.02, '#f2f2f2', s * 0.36, 3.5, 0, 0, 0, 0));
    const cafe = [cyl(0.36, 0.36, 0.03, '#2b2d30', 0, 0.73, 0, 14), cyl(0.03, 0.03, 0.72, '#2b2d30', 0, 0.36, 0, 6), cyl(0.22, 0.24, 0.03, '#2b2d30', 0, 0.02, 0, 12), cyl(0.02, 0.02, 1.7, '#d8d4c8', 0, 1.55, 0, 6), part(new THREE.ConeGeometry(1.15, 0.42, 8), '#a3322c', 0, 2.42, 0)];
    for (const s of [-1, 1]) cafe.push(box(0.4, 0.03, 0.4, '#3b3e42', s * 0.72, 0.44, 0), box(0.03, 0.45, 0.4, '#3b3e42', s * 0.92, 0.46, 0), ...[[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]].map(([a, b]) => box(0.025, 0.44, 0.025, '#3b3e42', s * 0.72 + a, 0, b)));
    // a post, nine metres of wire sagging to the next one, and the bulbs along it (their own, glowing, model)
    const wire = [cyl(0.045, 0.06, 3.9, '#2a2c2f', 0, 1.95, 0, 8)], bulbs = [], sag = (t) => 3.8 - Math.sin(t * Math.PI) * 0.55;
    for (let i = 0; i < 12; i++) {
        const a = i / 12, b = (i + 1) / 12, y0 = sag(a), y1 = sag(b), L = Math.hypot(0.75, y1 - y0);
        wire.push(part(new THREE.BoxGeometry(L, 0.012, 0.012), '#1a1a1a', (a + b) / 2 * 9, (y0 + y1) / 2, 0, 0, 0, Math.atan2(y1 - y0, 0.75)));
        bulbs.push(sph(0.05, ['#ffd890', '#ffcf7a', '#ffe2ae'][i % 3], (a + b) / 2 * 9, (y0 + y1) / 2 - 0.06, 0, 1.2, 6));
    }
    const flag = [cyl(0.03, 0.045, 5.6, '#c9ccd0', 0, 2.8, 0, 8), sph(0.07, '#d4a93a', 0, 5.65, 0), box(1.2, 0.7, 0.015, '#f2f2f2', 0.62, 4.8, 0), box(0.5, 0.38, 0.02, '#23386b', 0.28, 5.12, 0)];
    for (let k = 0; k < 4; k++) flag.push(box(1.2, 0.1, 0.018, '#b3232c', 0.62, 4.8 + k * 0.2, 0));
    const barrel = [cyl(0.3, 0.25, 0.45, '#7a5230', 0, 0.225, 0, 12), cyl(0.25, 0.3, 0.45, '#7a5230', 0, 0.675, 0, 12), cyl(0.305, 0.305, 0.05, '#2c2c2e', 0, 0.45, 0, 12), cyl(0.45, 0.45, 0.04, '#5a3a22', 0, 0.94, 0, 14), cyl(0.04, 0.035, 0.13, '#d99a2b', 0.15, 1.03, 0.1, 8), cyl(0.04, 0.035, 0.13, '#d99a2b', -0.18, 1.03, -0.05, 8)];
    const picnic = [box(1.8, 0.05, 0.75, '#8a6240', 0, 0.72, 0), box(1.8, 0.05, 0.28, '#8a6240', 0, 0.42, 0.72), box(1.8, 0.05, 0.28, '#8a6240', 0, 0.42, -0.72)];
    for (const x of [-0.65, 0.65]) picnic.push(box(0.08, 0.06, 1.7, '#6e4c30', x, 0.36, 0), part(new THREE.BoxGeometry(0.08, 0.95, 0.06), '#6e4c30', x, 0.37, 0.4, 0.55), part(new THREE.BoxGeometry(0.08, 0.95, 0.06), '#6e4c30', x, 0.37, -0.4, -0.55));
    const pallets = [];
    for (let k = 0; k < 5; k++) { pallets.push(box(1.2, 0.03, 1.0, '#a07c4f', (k % 2) * 0.04, 0.12 + k * 0.15, 0, 0, k * 0.05)); for (const z of [-0.42, 0, 0.42]) pallets.push(box(1.2, 0.1, 0.09, '#8d6c43', (k % 2) * 0.04, 0.02 + k * 0.15, z)); }
    const drums = [];
    for (const [x, z, c] of [[-0.33, 0, '#2b5f9c'], [0.33, 0.05, '#a83a2a'], [0, -0.55, '#3f4347']]) drums.push(cyl(0.29, 0.29, 0.86, c, x, 0.43, z, 14), cyl(0.3, 0.3, 0.03, '#26282b', x, 0.3, z, 14), cyl(0.3, 0.3, 0.03, '#26282b', x, 0.58, z, 14));
    const bike = [];
    for (const x of [-0.36, 0.36]) bike.push(part(new THREE.TorusGeometry(0.2, 0.02, 6, 16), '#1c1c1e', x, 0.22, 0));
    bike.push(box(0.5, 0.03, 0.03, '#d13b7a', 0, 0.4, 0), box(0.03, 0.34, 0.03, '#d13b7a', 0.32, 0.25, 0, 0, 0, 0.25), box(0.03, 0.3, 0.03, '#d13b7a', -0.18, 0.28, 0), box(0.2, 0.05, 0.1, '#222222', -0.18, 0.56, 0), box(0.04, 0.03, 0.4, '#c9ccd0', 0.26, 0.6, 0));
    return {
        planter: { geo: G(planter), solid: [0.55, 0.6, 0.25] },
        streetTree: { geo: G(tree), solid: [0.1, 2.4, 0.1] },
        bannerPole: { geo: G(banner), solid: [0.06, 4.4, 0.06] },
        cafeTable: { geo: G(cafe), solid: [0.38, 0.75, 0.38] },
        sandwichBoard: { geo: G([part(new THREE.BoxGeometry(0.6, 0.95, 0.03), '#3a2a1e', 0, 0.47, 0.14, -0.28), part(new THREE.BoxGeometry(0.6, 0.95, 0.03), '#3a2a1e', 0, 0.47, -0.14, 0.28), part(new THREE.BoxGeometry(0.5, 0.75, 0.01), '#20332b', 0, 0.5, 0.155, -0.28), part(new THREE.BoxGeometry(0.34, 0.05, 0.012), '#f2f2f2', 0, 0.7, 0.105, -0.28), part(new THREE.BoxGeometry(0.4, 0.035, 0.012), '#f4d03f', 0, 0.55, 0.148, -0.28), part(new THREE.BoxGeometry(0.28, 0.035, 0.012), '#e6e6e6', 0, 0.42, 0.185, -0.28)]), solid: null },
        lightString: { geo: G(wire), solid: [0.06, 3.9, 0.06], lit: G(bulbs) },
        barrelTable: { geo: G(barrel), solid: [0.4, 0.95, 0.4] },
        flagPole: { geo: G(flag), solid: [0.05, 5.6, 0.05] },
        birdBath: { geo: G([cyl(0.16, 0.2, 0.08, '#a9a69c', 0, 0.04, 0, 12), cyl(0.07, 0.1, 0.6, '#a9a69c', 0, 0.36, 0, 10), cyl(0.32, 0.12, 0.12, '#a9a69c', 0, 0.7, 0, 16), cyl(0.27, 0.27, 0.02, '#5f8fa8', 0, 0.765, 0, 16)]), solid: [0.2, 0.75, 0.2] },
        kidsBike: { geo: G(bike), solid: null },
        picnicTable: { geo: G(picnic), solid: [0.9, 0.75, 0.8] },
        palletStack: { geo: G(pallets), solid: [0.6, 0.8, 0.5] },
        oilDrums: { geo: G(drums), solid: [0.6, 0.86, 0.6] },
        dumpster: { geo: G([box(1.8, 1.1, 1.2, '#2f5f45', 0, 0.12, 0), box(1.86, 0.06, 1.26, '#1d1f21', 0, 1.22, 0), box(1.9, 0.12, 0.1, '#274f3a', 0, 0.8, 0.62), ...[-0.75, 0.75].flatMap((x) => [-0.45, 0.45].map((z) => cyl(0.07, 0.07, 0.06, '#18181a', x, 0.07, z, 8, 0, 0, Math.PI / 2)))]), solid: [0.9, 1.25, 0.62] }
    };
}
