/**
 * Kaj Simulator - 3D grass and wild plants
 *
 * Grass is drawn with three GPU-instanced meshes that follow the camera:
 *   - a dense near field of seven-bladed clumps (its own clumps thin out over nearFadeOut)
 *   - a mid field of wider five-bladed tufts (out to farFadeOut)
 *   - a distant field of broad seven-bladed tufts that carries the grass out to ~145 m
 * The fields are nested: each coarser field's tufts stand exactly where one clump of the finer field would, so
 * together they draw one set of plants and going away from the camera only thins it out. Each clump has its own
 * distance to die at (spread over the field's fade band), so the grass thins evenly with distance instead of
 * stopping at a ring, and what's left gets wider as it gets sparser. Every clump's position, rotation, height and
 * tint come from a hash of its finest grid cell, so the field never "swims" or regrows as the camera moves.
 *
 * How it looks (the vertex shader):
 *   - patches: slow noise over the ground makes some stretches lusher, some drier and strawier, some taller, some
 *     thinner; mown classes get the mower's stripes
 *   - wind: gusts (vegetationWind.js) roll across it, bending the blades over and lightening their tips as they pass,
 *     with each blade fluttering on its own; the blades part round the player's feet
 *   - light: dark down in the sward, light at the tips, glowing when the sun's behind it, paler at grazing angles
 *   - flowers: some clumps carry a real flower head on their tallest blade (dandelions and clover in lawns, goldenrod,
 *     coneflower, chicory, Queen Anne's lace... in meadows, tassels on corn, ears on wheat, cattail heads), in drifts
 *
 * A fourth field scatters wild plants (crossed quads from vegetationArt.js's painted sheet): ferns and mayapples on
 * the woods floor, cattails in wetland, goldenrod, milkweed, coneflower, thistles... in meadow, rough and scrub,
 * dandelions and clover in lawns, each in drifts of its own kind (PLANT_CLASSES).
 *
 * Where grass may grow is decided by a small mask texture centred on the camera. It is rebuilt on the
 * CPU from the already-loaded map tile geometry whenever the camera has moved far enough:
 *   - hard ground surfaces (roads, pavements, gravel, water, dirt, courts) clear grass
 *   - any upward-facing surface above the ground (roofs, canopies, bridges) clears the ground below it
 * Everything else, i.e. the terrain, lawns, parks and fields, gets grass.
 *
 * What grows there comes from the baked ground cover (vegetation.js loadVegetation().cover, options.cover): a class
 * per 4 m cell (mown lawn, rough verge, meadow with flowers, corn and soybeans in 30 in rows, wheat, hay, cattails,
 * fairway, sparse woods floor, scrub, pasture) sampled round the camera into a second window texture; GRASS_CLASSES
 * gives each its height, density, blade width, rows and colours.
 */
import * as THREE from 'three';
import { WET } from './wetGround.js';
import { WIND, WIND_GLSL } from './vegetationWind.js';
import { plantAtlas, PLANTS, PLANT_ID, PLANT_GRID } from './vegetationArt.js';

/** Per ground class (vegetation.js GROUND order): [height m, density, width, row spacing m (0 none), height variance, base, tip, flowers] */
export const GRASS_CLASSES = [
    [0, 0, 1, 0, 0, 0x2c4a1c, 0x6f9a3c, 0],               // NONE
    [0.15, 1, 0.75, 0, 0.45, 0x437224, 0x7fae3e, 0.012],   // LAWN: mown (dandelions, clover)
    [0.5, 0.95, 1.1, 0, 0.9, 0x34501f, 0x9aa055, 0.03],   // ROUGH: verges, ditch banks
    [0.85, 0.92, 1, 0, 0.9, 0x34561f, 0x8a9648, 0.09],    // MEADOW: goldenrod, coneflower, Queen Anne's lace
    [2.3, 0.45, 3.4, 0.76, 0.25, 0x1f4214, 0x3d7224, 0.35], // CORN (tassels)
    [0.7, 0.8, 2.8, 0.76, 0.3, 0x23441a, 0x4f7a2a, 0],    // SOY
    [0.9, 1, 0.8, 0, 0.2, 0x8a7a3a, 0xd8b860, 0.5],       // WHEAT (ears)
    [0.45, 1, 1.2, 0, 0.5, 0x2d5020, 0x5f8a45, 0.07],     // HAY (alfalfa flowers)
    [1.7, 0.8, 1.5, 0, 0.5, 0x2d4a20, 0x6a7a3a, 0.2],     // WETLAND: cattails (brown heads)
    [0.05, 1, 0.9, 0, 0.2, 0x3c6c24, 0x62983a, 0],        // FAIRWAY
    [0.24, 0.8, 1.0, 0, 0.8, 0x33562a, 0x6a9446, 0],      // WOODS floor (the understory shrubs are vegetation.js shrubs)
    [0.7, 0.6, 1.3, 0, 0.9, 0x2a4a1c, 0x58803a, 0.04],    // SCRUB (between the baked bushes)
    [0.22, 1, 0.9, 0, 0.7, 0x3a5a22, 0x86944a, 0.03]      // PASTURE
];
const CLASS_COUNT = GRASS_CLASSES.length;

/**
 * Per ground class, the look beyond the blades: [flower head width m, head height m, how strawy its dry patches get
 * (0..1), share of plant spots that carry a wild plant, the eight plants that grow there (vegetationArt.js PLANTS;
 * repeats make one commoner)].
 */
const P = PLANT_ID;
export const PLANT_CLASSES = [
    [0, 0, 0, 0, []],                                                                                   // NONE
    [0.045, 0.03, 0.22, 0.012, [P.dandelion, P.clover, P.dandelion, P.clover, P.clover, P.dandelion, P.daisy, P.clover]],   // LAWN
    [0.06, 0.05, 1, 0.3, [P.seedGrass, P.burdock, P.queenAnnesLace, P.chicory, P.daisy, P.thistle, P.goldenrod, P.seedGrass]],   // ROUGH
    [0.055, 0.045, 0.8, 0.55, [P.goldenrod, P.coneflower, P.queenAnnesLace, P.blackEyedSusan, P.milkweed, P.seedGrass, P.chicory, P.daisy]],   // MEADOW
    [0.07, 0.3, 0.3, 0.004, [P.burdock, P.milkweed, P.burdock, P.thistle, P.burdock, P.milkweed, P.burdock, P.thistle]],   // CORN (the odd weed in the rows)
    [0, 0, 0.3, 0.004, [P.burdock, P.milkweed, P.thistle, P.burdock, P.milkweed, P.thistle, P.burdock, P.milkweed]],     // SOY
    [0.035, 0.11, 0.2, 0, []],                                                                          // WHEAT
    [0.05, 0.05, 0.4, 0.05, [P.daisy, P.burdock, P.clover, P.daisy, P.chicory, P.clover, P.burdock, P.daisy]],            // HAY
    [0.06, 0.2, 0.5, 0.6, [P.cattail, P.cattail, P.seedGrass, P.cattail, P.milkweed, P.cattail, P.seedGrass, P.cattail]],  // WETLAND
    [0, 0, 0.1, 0, []],                                                                                 // FAIRWAY
    [0, 0, 0.5, 0.5, [P.fern, P.mayapple, P.fern, P.sapling, P.fern, P.mayapple, P.burdock, P.fern]],                     // WOODS
    [0.07, 0.06, 0.9, 0.5, [P.sapling, P.goldenrod, P.seedGrass, P.thistle, P.burdock, P.milkweed, P.sapling, P.queenAnnesLace]],   // SCRUB
    [0.05, 0.03, 0.6, 0.06, [P.thistle, P.burdock, P.daisy, P.clover, P.thistle, P.dandelion, P.clover, P.burdock]]        // PASTURE
];

const HEIGHT_RES = 1;   // m per texel of the ground height window (the drawn ground is flat per triangle: linear between texels is close enough)

const DEFAULTS = Object.freeze({
    // Near field
    // (Grass in the near field is gone beyond nearFadeOut, so its half size only needs to reach that
    // far, plus a margin: when you're driving fast the field must not run out ahead of the fade.)
    // The fields are nested: every mid-field tuft stands exactly where one near-field clump would (one
    // in FAR_RATIO^2) and every distant tuft where one mid-field tuft would (one in DISTANT_RATIO^2), so
    // the three draw one set of plants between them and only the extra ones of a finer field fade out
    // with distance. Nothing is swapped or regrown as you drive towards it (separate grids, crossfaded
    // by height, made rings of grass grow and shrink round the car).
    // Each fade band is wide and every clump dies at its own distance inside it: the density falls off
    // evenly from the camera outwards, so there's no ring where the thick grass stops.
    nearSpacing: 0.2,
    nearHalfSize: 20,
    nearFadeOut: [4, 19],
    // Mid field (spacing = nearSpacing * FAR_RATIO)
    farHalfSize: 60,
    farFadeOut: [19, 57],
    // Distant field (spacing = mid spacing * DISTANT_RATIO): carries the grass out to ~145 m
    distantHalfSize: 154,
    distantFadeOut: [60, 148],
    // Wild plants (crossed quads): one spot every plantSpacing m, a share of them planted (PLANT_CLASSES)
    plantSpacing: 1.15,
    plantHalfSize: 66,
    plantFadeOut: [34, 64],
    // Mask window around the camera
    maskResolution: 0.5,      // metres per mask texel
    maskSize: 400,            // window width in metres (must exceed 2 * distantHalfSize + 2 * refreshDistance)
    refreshDistance: 28,      // rebuild the mask once the camera moves this far from the window centre
    maxCameraHeight: 70,      // above this the grass is hidden entirely
});

function mulberry32(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * One tuft for a field (0 near, 1 mid, 2 distant): blades fanned round the middle, more of them over a wider
 * patch the further out the field draws (near: 7 blades, the two tallest curved, two quads and a tip, the rest one
 * quad and a tip; mid: 5 of one quad and a tip; distant: 7 single triangles), so sparse far grass still covers its
 * ground.
 *   position  the blade's shape in the tuft: x / z in metres at width 1, y 0..1 up the blade (x the per-clump height)
 *   color     r: this blade's own random, g: which edge (0 / 1, the tip 0.5), b: 1 on the flower head
 *   aOff      where the blade stands in the tuft (x / z, m): short turf spreads its blades wider, into one sward
 *   aHead     the flower head's shape round the tallest blade's tip (x / z +-0.5 across, y 0..1 up), 0 on blades
 */
function buildTuftGeometry(level) {
    const positions = [], colors = [], heads = [], offs = [], indices = [];
    const rand = mulberry32(4177 + level * 311);
    const cfg = [
        { blades: 7, spread: 0.11, width: 0.026, rows: [[0.0, 1.0], [0.38, 0.86], [0.72, 0.56]], simple: [[0.0, 1.0], [0.55, 0.78]] },
        { blades: 5, spread: 0.2, width: 0.034, rows: [[0.0, 1.0], [0.5, 0.8]] },
        { blades: 7, spread: 0.42, width: 0.04, rows: [[0.0, 1.0]] }
    ][level];
    let tip0 = null;
    for (let b = 0; b < cfg.blades; b++) {
        const angle = (b / cfg.blades) * Math.PI * 2 + rand() * 0.9;
        const off = b === 0 ? 0 : cfg.spread * (0.45 + 0.55 * rand()), oa = rand() * Math.PI * 2;
        const ox = Math.cos(oa) * off, oz = Math.sin(oa) * off;
        const lean = 0.13 + rand() * 0.14, hgt = b === 0 ? 1 : 0.62 + rand() * 0.36, br = rand();
        const width = cfg.width * (0.85 + rand() * 0.3);
        const ca = Math.cos(angle), sa = Math.sin(angle);
        // Blade plane faces direction (ca, sa); it leans outwards along that direction
        const along = [-sa, ca];
        const start = positions.length / 3;
        const rows = cfg.simple && b > 1 ? cfg.simple : cfg.rows;
        for (const [y, w] of rows) {
            const l = lean * y * y;
            for (const side of [-1, 1]) {
                positions.push(ox + along[0] * side * width * w + ca * l, y * hgt, oz + along[1] * side * width * w + sa * l);
                colors.push(br, side < 0 ? 0 : 1, 0);
                heads.push(0, 0, 0);
                offs.push(ox, oz);
            }
        }
        positions.push(ox + ca * lean, hgt, oz + sa * lean);
        colors.push(br, 0.5, 0);
        heads.push(0, 0, 0);
        offs.push(ox, oz);
        const n = rows.length;
        for (let r = 0; r < n - 1; r++) {
            const a = start + r * 2;
            indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
        indices.push(start + (n - 1) * 2, start + (n - 1) * 2 + 1, start + n * 2);
        if (b === 0) tip0 = [ox + ca * lean, 1, oz + sa * lean];
    }
    // The flower head on the tallest blade's tip (nothing on the distant field: its tips are tinted instead)
    const quad = (pts) => {
        const start = positions.length / 3;
        for (const p of pts) { positions.push(tip0[0], tip0[1], tip0[2]); colors.push(0.5, 0.5, 1); heads.push(p[0], p[1], p[2]); }
        indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
    };
    const hex = (y, tilt) => Array.from({ length: 6 }, (_, i) => [Math.cos(i * 1.0472) * 0.5, y + Math.cos(i * 1.0472) * tilt, Math.sin(i * 1.0472) * 0.5]);
    const fan = (pts) => {
        const start = positions.length / 3;
        for (const p of pts) { positions.push(tip0[0], tip0[1], tip0[2]); colors.push(0.5, 0.5, 1); heads.push(p[0], p[1], p[2]); }
        for (let i = 1; i < pts.length - 1; i++) indices.push(start, start + i, start + i + 1);
    };
    if (level === 0) {
        fan(hex(0.7, 0.35));
        quad([[-0.5, 0.5, 0], [0, 0, 0], [0.5, 0.5, 0], [0, 1, 0]]);
    } else if (level === 1) {
        fan(hex(0.7, 0.35));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    while (offs.length < positions.length / 3 * 2) offs.push(0, 0);   // (flower heads: on the middle blade)
    g.setAttribute('aHead', new THREE.Float32BufferAttribute(heads, 3));
    g.setAttribute('aOff', new THREE.Float32BufferAttribute(offs, 2));
    g.setIndex(indices);
    return g;
}

/** A wild plant: two crossed upright quads, unit size (x / z +-0.5 across, y 0..1 up), uv over its atlas cell. */
function buildPlantGeometry() {
    const positions = [], uvs = [], colors = [], indices = [];
    for (const [ax, az] of [[1, 0], [0, 1]]) {
        const start = positions.length / 3;
        for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
            positions.push((u - 0.5) * ax, v, (u - 0.5) * az);
            uvs.push(u, v);
            colors.push(1, 1, 1);
        }
        indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setIndex(indices);
    return g;
}

// How many finer cells across one cell of the next field out (see DEFAULTS)
export const FAR_RATIO = 3;
const EXTRA_CELL = 100;          // m: addBlockerTriangles buckets
export const DISTANT_RATIO = 2;

// What every field's vertex shader starts with: the windows round the camera (where grass may grow, the ground's
// height, what grows there), the classes' looks and the wind
const FIELD_HEADER = /* glsl */`
attribute vec2 aCell;
uniform vec2 uCamCell;
uniform float uSpacing;
uniform float uFineSpacing;
uniform float uLevel;
uniform vec3 uCamPos;
uniform vec3 uPlayerPos;
uniform vec4 uCars[4];          // cars standing on the grass: centre x / z, cos / sin of their yaw
uniform vec4 uCarSize[4];       // half width, half length, ground height, 1 if in use
uniform vec2 uMaskOrigin;
uniform float uMaskSize;
uniform sampler2D uMask;
uniform sampler2D uHeight;     // the drawn ground's height over the mask window (HEIGHT_RES m texels)
uniform vec2 uFadeOut;
uniform sampler2D uClass;      // ground class window (nearest; bit 7 = rows along x)
uniform vec2 uClassOrigin;
uniform float uClassSize;
uniform float uClassCell;
uniform vec4 uClsShape[${CLASS_COUNT}];  // height, density, width, row spacing
uniform vec4 uClsA[${CLASS_COUNT}];      // base colour, height variance
uniform vec4 uClsB[${CLASS_COUNT}];      // tip colour, flower share
uniform vec4 uClsLook[${CLASS_COUNT}];   // flower head width, height, dryness, wild plant share
uniform vec4 uPlantA[${CLASS_COUNT}];    // the class's eight plants (atlas cells)
uniform vec4 uPlantB[${CLASS_COUNT}];
uniform vec2 uPlantSize[${PLANTS.length}];   // height, width (m)
${WIND_GLSL}
float grassHash(vec2 p) { return windHash(p); }
// 0 under a car's body (a little past it), 1 clear of every car: grass under a car is flattened, not poking through
float grassUnderCars(vec2 p, float y) {
    float k = 1.0;
    for (int i = 0; i < 4; i++) {
        vec4 c = uCars[i], s = uCarSize[i];
        if (s.w < 0.5 || abs(y - s.z) > 2.0) continue;
        vec2 d = p - c.xy;
        vec2 l = vec2(d.x * c.z - d.y * c.w, d.x * c.w + d.y * c.z);
        vec2 o = abs(l) - s.xy;
        k = min(k, smoothstep(-0.05, 0.25, max(o.x, o.y)));
    }
    return k;
}
// Which of the r x r child cells of cell p carries the clump that the coarser field draws
vec2 grassPick(vec2 p, float r) {
    return floor(vec2(grassHash(p + 91.7), grassHash(p + 53.1)) * r * 0.9999);
}
vec2 grassParent(vec2 c, float r) { return floor((c + 0.5) / r); }
// The colour of a flower head: by class, and by k (0..1: neighbours share a k, so they come in drifts)
vec3 grassFlower(int cls, float k) {
    if (cls == 8) return vec3(0.17, 0.085, 0.035);                                   // cattail heads
    if (cls == 4) return vec3(0.6, 0.5, 0.24);                                       // corn tassels
    if (cls == 6) return vec3(0.82, 0.66, 0.3);                                      // wheat ears
    if (cls == 7) return mix(vec3(0.46, 0.3, 0.7), vec3(0.62, 0.44, 0.8), k);        // alfalfa
    if (cls == 1 || cls == 12) return k < 0.5 ? vec3(0.96, 0.8, 0.08) : vec3(0.94, 0.93, 0.88);   // dandelion, white clover
    return k < 0.28 ? vec3(0.95, 0.74, 0.07)       // goldenrod
         : k < 0.46 ? vec3(0.66, 0.27, 0.6)        // coneflower, ironweed
         : k < 0.66 ? vec3(0.95, 0.95, 0.9)        // Queen Anne's lace, fleabane
         : k < 0.82 ? vec3(0.36, 0.47, 0.92)       // chicory
         : vec3(0.96, 0.52, 0.08);                 // black-eyed Susan
}
`;

// Runs where beginnormal_vertex was (after color_vertex, before begin_vertex)
const grassVertexBody = () => /* glsl */`
// This field's cell, and the finest (near-field) cell its clump stands in: a coarser field's clump is
// the one its picked child cell would hold, so all three fields share one set of clump positions
vec2 grassCell = uCamCell + aCell;
vec2 grassFine = grassCell;
float grassOwn = 1.0;       // 0: a coarser field draws this clump
if (uLevel > 1.5) {
    vec2 mid = grassCell * ${DISTANT_RATIO.toFixed(1)} + grassPick(grassCell, ${DISTANT_RATIO.toFixed(1)});
    grassFine = mid * ${FAR_RATIO.toFixed(1)} + grassPick(mid, ${FAR_RATIO.toFixed(1)});
} else if (uLevel > 0.5) {
    grassFine = grassCell * ${FAR_RATIO.toFixed(1)} + grassPick(grassCell, ${FAR_RATIO.toFixed(1)});
    vec2 up = grassParent(grassCell, ${DISTANT_RATIO.toFixed(1)});
    vec2 d = grassCell - (up * ${DISTANT_RATIO.toFixed(1)} + grassPick(up, ${DISTANT_RATIO.toFixed(1)}));
    grassOwn = step(0.5, abs(d.x) + abs(d.y));
} else {
    vec2 up = grassParent(grassCell, ${FAR_RATIO.toFixed(1)});
    vec2 d = grassCell - (up * ${FAR_RATIO.toFixed(1)} + grassPick(up, ${FAR_RATIO.toFixed(1)}));
    grassOwn = step(0.5, abs(d.x) + abs(d.y));
}
float gr1 = grassHash(grassFine);
float gr2 = grassHash(grassFine + 17.31);
float gr3 = grassHash(grassFine + 41.73);
float gr4 = grassHash(grassFine + 73.19);
vec2 grassBase = (grassFine + vec2(gr1, gr2)) * uFineSpacing;
float gr5 = grassHash(grassFine + 91.37);
// What grows here (sampled a little off the clump, so class edges are dithered rather than 4 m steps)
vec2 grassCuv = (grassBase + (vec2(gr3, gr5) - 0.5) * uClassCell - uClassOrigin) / uClassSize;
float grassCv = texture2D(uClass, grassCuv).r * 255.0 + 0.5;
int grassCls = int(mod(floor(grassCv), 128.0));
vec4 grassShape = uClsShape[grassCls];
vec4 grassCA = uClsA[grassCls];
vec4 grassCB = uClsB[grassCls];
vec4 grassLook = uClsLook[grassCls];
// Crops stand in rows
if (grassShape.w > 0.0) {
    if (grassCv >= 128.0) grassBase.y = (floor(grassBase.y / grassShape.w) + 0.5) * grassShape.w + (gr1 - 0.5) * 0.05;
    else grassBase.x = (floor(grassBase.x / grassShape.w) + 0.5) * grassShape.w + (gr2 - 0.5) * 0.05;
}
float grassDist = distance(grassBase, uCamPos.xz);

vec2 grassUv = (grassBase - uMaskOrigin) / uMaskSize;
float grassMask = 0.0;
float grassY = 0.0;
if (grassUv.x > 0.0 && grassUv.y > 0.0 && grassUv.x < 1.0 && grassUv.y < 1.0) {
    grassMask = texture2D(uMask, grassUv).r;
    grassY = texture2D(uHeight, grassUv).r;
}

// Patches: stretches of ground tens of metres across that are lusher or taller, smaller ones that are thinner,
// others gone dry and strawy; flowers come in drifts of one kind
float grassPatch = windNoise(grassBase * 0.045);
float grassPatch2 = windNoise(grassBase * 0.21 + 31.7);
float grassDry = smoothstep(0.42, 0.85, windNoise(grassBase * 0.028 + 71.3) * 0.7 + grassPatch2 * 0.3);
float grassDrift = windNoise(grassBase * 0.07 + 113.9);

// Only a finer field's own extra clumps thin out with distance, each at its own distance in the field's band;
// size depends on distance alone (the same clump looks the same whichever field draws it), so the sparser
// grass far off is wider and a little taller to cover the ground
float grassDie = mix(uFadeOut.x, uFadeOut.y, grassHash(grassFine + 23.57));
float grassFade = 1.0 - smoothstep(grassDie * 0.82, grassDie, grassDist);
float grassHS = grassShape.x * mix(0.9, 1.18, smoothstep(8.0, 70.0, grassDist));
float grassWS = grassShape.z * (1.0 + 0.75 * smoothstep(4.0, 19.0, grassDist)) * (1.0 + 0.45 * smoothstep(22.0, 57.0, grassDist)) * (1.0 + 0.4 * smoothstep(65.0, 140.0, grassDist));
float grassVar = grassCA.w;
float grassThin = grassShape.y < 0.99 ? 0.55 + 0.9 * grassPatch2 : 1.0;
float grassH = (1.0 - grassVar * 0.45 + gr3 * grassVar * 0.9) * (1.0 + (grassPatch - 0.5) * grassVar * 1.1)
    * grassHS * grassFade * grassOwn * step(0.6, grassMask) * step(gr5, grassShape.y * grassThin);

float grassAng = gr4 * 6.2831853;
float gc = cos(grassAng);
float gs = sin(grassAng);
float grassBend = position.y * position.y;

// (short turf is one sward, not tufts: its blades stand further apart, in among the next clump's)
float grassTurf = 1.0 - smoothstep(0.12, 0.3, grassShape.x);
vec3 grassP = vec3(position.x * grassWS, position.y, position.z * grassWS);
grassP.xz += aOff * (0.85 * grassTurf + max(0.0, 1.0 - grassWS));
grassP = vec3(gc * grassP.x - gs * grassP.z, grassP.y * grassH, gs * grassP.x + gc * grassP.z);
// (mown turf lies half flat: its blades splay out over the ground instead of standing up out of it)
grassP.xz += normalize(grassP.xz + vec2(0.0001)) * grassBend * 0.035 * (1.0 - smoothstep(0.1, 0.3, grassShape.x)) * step(color.b, 0.5);

// Wind: the gust passing over, each blade fluttering in it; tall grass moves more, and bends over rather than stretching
float grassGust = windGust(grassBase);
float grassFlex = clamp(grassH / 0.45, 0.4, 1.7);
float grassSway = (0.2 + 0.95 * grassGust) * uWindStrength;
float grassFlutter = sin(uWindTime * (3.6 + gr1 * 3.2) + gr2 * 6.2831853 + color.r * 5.0) * (0.3 + 0.7 * grassGust) * min(uWindStrength, 2.0);
vec2 grassLean = uWindDir * (grassSway * 0.36 + grassFlutter * 0.06) * grassFlex;
grassLean += vec2(-uWindDir.y, uWindDir.x) * grassFlutter * 0.035 * grassFlex;
grassP.xz += grassLean * grassBend * grassH;
grassP.y -= dot(grassLean, grassLean) * grassBend * grassH * 0.45;

// Blades part around the player's feet
vec2 grassAway = grassBase - uPlayerPos.xz;
float grassPd = length(grassAway);
float grassPush = (1.0 - smoothstep(0.25, 1.3, grassPd)) * (1.0 - step(1.2, abs(uPlayerPos.y - grassY)));
grassP.xz += (grassAway / max(grassPd, 0.001)) * grassPush * 0.5 * grassBend * grassH;
grassP.y *= 1.0 - grassPush * 0.45;
// crushed flat under a car
float grassCar = grassUnderCars(grassBase, grassY);
grassP.y *= mix(0.08, 1.0, grassCar);

// The flower head on the tallest blade, where this clump flowers (in drifts: far more in some patches than others)
float grassBloom = step(grassHash(grassFine + 7.7), grassCB.w * mix(0.25, 2.2, smoothstep(0.3, 0.72, grassDrift)));
float grassKind = fract(grassHash(grassFine + 3.3) * 0.3 + grassDrift * 2.7);
grassP += aHead * vec3(grassLook.x, grassLook.y, grassLook.x) * grassBloom * (1.0 + 0.9 * smoothstep(6.0, 45.0, grassDist));

// Culled clumps collapse to a single point so they produce no pixels at all
grassP *= step(0.001, grassH);
vec3 grassWorld = vec3(grassBase.x, grassY, grassBase.y) + grassP;

#ifdef USE_COLOR
    // (far off what shows of a tuft is its top: the wide far blades don't get dark feet)
    float grassT = mix(position.y, 0.45 + 0.55 * position.y, smoothstep(10.0, 45.0, grassDist));
    vec3 grassCol = mix(grassCA.rgb, grassCB.rgb, smoothstep(0.0, 1.0, grassT));
    // lush or dry by the patch it's in, and every clump a little its own shade
    float grassD = clamp(grassDry * grassLook.z + (gr2 - 0.5) * 0.3, 0.0, 1.0);
    grassCol *= mix(vec3(0.82, 1.02, 0.74), vec3(1.3, 1.14, 0.62), grassD) * (0.86 + gr1 * 0.28) * mix(0.88, 1.1, grassPatch);
    // the mower's stripes (a fairway's are wide and clear, a lawn's faint)
    if (grassCls == 9) grassCol *= 1.0 + 0.09 * sign(sin(dot(grassBase, vec2(0.7071, 0.7071)) * 0.9));
    if (grassCls == 1) grassCol *= 1.0 + 0.03 * sign(sin(dot(grassBase, vec2(0.7071, 0.7071)) * 5.7));
    // dark down in the sward, less so far off (where what shows is mostly tips)
    // (short turf hardly shades itself)
    grassCol *= mix(mix(mix(0.86, 0.5, clamp(grassShape.x / 0.5, 0.0, 1.0)), 1.0, grassT), 1.0, 0.65 * smoothstep(12.0, 70.0, grassDist));
    // the gust's passing shows: bent blades catch the light
    grassCol *= 1.0 + (grassGust - 0.35) * 0.3 * grassT * min(uWindStrength, 1.5);
    // light coming through from behind, and the paler look of grass seen at a grazing angle
    vec3 grassV = normalize(uCamPos - vec3(grassBase.x, grassY + grassH * 0.5, grassBase.y));
    float grassBack = pow(max(dot(-grassV, uSunDir), 0.0), 3.0) * uSunUp;
    grassCol += grassCB.rgb * vec3(1.25, 1.15, 0.45) * grassBack * grassT * 0.5;
    grassCol *= 1.0 + pow(1.0 - abs(grassV.y), 4.0) * 0.16 * grassT;
    // flower heads keep their own colour (the distant field has none: its flowering tufts' tips are tinted)
    vec3 grassFl = grassFlower(grassCls, grassKind);
    if (color.b > 0.5) grassCol = grassFl * (0.85 + gr1 * 0.3);
    else if (uLevel > 1.5 && grassT > 0.9 && grassBloom > 0.5) grassCol = mix(grassCol, grassFl, 0.75);
    // (gone to straw for the winter, in patches)
    grassCol = mix(grassCol, dot(grassCol, vec3(0.3, 0.6, 0.1)) * vec3(1.5, 1.2, 0.68), uDormant * (0.5 + 0.35 * gr1));
    vColor.rgb = mix(grassCol, vec3(0.82, 0.87, 0.94), uSnow * (0.5 + 0.45 * clamp(position.y, 0.0, 1.0)));
#endif

// Mostly upward normal so the field is lit evenly instead of flickering blade by blade (each blade tips it its own way a little)
float grassNa = grassAng + color.r * 6.2831853;
vec3 objectNormal = normalize(vec3(cos(grassNa) * 0.38, 1.0, sin(grassNa) * 0.38));
#ifdef USE_TANGENT
    vec3 objectTangent = vec3(1.0, 0.0, 0.0);
#endif
`;

// The wild plants: one spot per cell of their own grid, a share of them planted by what the ground is
const plantVertexBody = () => /* glsl */`
vec2 plantCell = uCamCell + aCell;
float ph1 = grassHash(plantCell + 5.13);
float ph2 = grassHash(plantCell + 29.71);
float ph3 = grassHash(plantCell + 61.37);
float ph4 = grassHash(plantCell + 83.59);
float ph5 = grassHash(plantCell + 107.23);
float ph6 = grassHash(plantCell + 131.87);
vec2 plantBase = (plantCell + vec2(ph1, ph2)) * uSpacing;
vec2 plantCuv = (plantBase - uClassOrigin) / uClassSize;
int plantCls = int(mod(floor(texture2D(uClass, plantCuv).r * 255.0 + 0.5), 128.0));
float plantDist = distance(plantBase, uCamPos.xz);
vec2 plantUv = (plantBase - uMaskOrigin) / uMaskSize;
float plantMask = 0.0;
float plantY = 0.0;
if (plantUv.x > 0.0 && plantUv.y > 0.0 && plantUv.x < 1.0 && plantUv.y < 1.0) {
    plantMask = texture2D(uMask, plantUv).r;
    plantY = texture2D(uHeight, plantUv).r;
}
// thick with them in some stretches, hardly any in others; neighbours are mostly the same kind
float plantThick = mix(0.3, 2.0, smoothstep(0.3, 0.75, windNoise(plantBase * 0.085 + 47.0)));
float plantDrift = windNoise(plantBase * 0.06 + 13.1);
float plantDie = mix(uFadeOut.x, uFadeOut.y, ph5);
float plantOn = step(ph3, uClsLook[plantCls].w * plantThick) * step(0.6, plantMask) * (1.0 - smoothstep(plantDie * 0.85, plantDie, plantDist));
float plantSlot = floor(fract(ph4 * 0.4 + plantDrift * 2.6) * 7.999);
vec4 plantSet = plantSlot < 4.0 ? uPlantA[plantCls] : uPlantB[plantCls];
float plantSi = mod(plantSlot, 4.0);
float plantId = plantSi < 0.5 ? plantSet.x : plantSi < 1.5 ? plantSet.y : plantSi < 2.5 ? plantSet.z : plantSet.w;
vec2 plantSize = uPlantSize[int(plantId + 0.5)] * (0.72 + ph6 * 0.56) * plantOn;
// (most die right back in the winter; what's left stands brown)
plantSize *= 1.0 - step(0.18, ph1) * smoothstep(ph1 * 0.5, ph1 * 0.5 + 0.35, uDormant);

float plantAng = ph4 * 6.2831853;
float pc = cos(plantAng);
float ps = sin(plantAng);
vec3 plantP = vec3(position.x * plantSize.y, position.y * plantSize.x, position.z * plantSize.y);
plantP = vec3(pc * plantP.x - ps * plantP.z, plantP.y, ps * plantP.x + pc * plantP.z);
// the wind: the whole plant leans with the gust and nods
float plantGust = windGust(plantBase);
float plantNod = sin(uWindTime * (2.2 + ph1 * 1.8) + ph2 * 6.2831853) * (0.3 + 0.7 * plantGust);
vec2 plantLean = uWindDir * ((0.15 + 0.85 * plantGust) * 0.2 + plantNod * 0.05) * uWindStrength;
plantP.xz += plantLean * position.y * position.y * plantSize.x;
// pushed aside by the player
vec2 plantAway = plantBase - uPlayerPos.xz;
float plantPd = length(plantAway);
float plantPush = (1.0 - smoothstep(0.3, 1.1, plantPd)) * (1.0 - step(1.6, abs(uPlayerPos.y - plantY)));
plantP.xz += (plantAway / max(plantPd, 0.001)) * plantPush * 0.45 * position.y * plantSize.x;
plantP.y *= mix(0.05, 1.0, grassUnderCars(plantBase, plantY));
vec3 grassWorld = vec3(plantBase.x, plantY, plantBase.y) + plantP;

#ifdef USE_MAP
    // its cell of the painted sheet (a hair inside, so the next plant never shows at the edge)
    vec2 plantCellUv = vec2(mod(plantId + 0.5, ${PLANT_GRID.toFixed(1)}) - 0.5, ${(PLANT_GRID - 1).toFixed(1)} - floor((plantId + 0.5) / ${PLANT_GRID.toFixed(1)}));
    vMapUv = (plantCellUv + clamp(uv, 0.012, 0.988)) / ${PLANT_GRID.toFixed(1)};
#endif
#ifdef USE_COLOR
    // darker at the foot, each plant its own shade, strawier in the dry patches
    float plantDry = smoothstep(0.42, 0.85, windNoise(plantBase * 0.028 + 71.3) * 0.7 + windNoise(plantBase * 0.21 + 31.7) * 0.3) * uClsLook[plantCls].z;
    vColor.rgb = mix(vec3(1.0), vec3(1.22, 1.08, 0.7), plantDry * 0.5) * (0.8 + ph1 * 0.34) * mix(0.62, 1.0, smoothstep(0.0, 0.5, position.y));
    vColor.rgb = mix(vColor.rgb, vec3(1.5, 1.05, 0.62) * 0.8, uDormant * 0.75);
    vColor.rgb = mix(vColor.rgb, vec3(1.5, 1.6, 1.75), uSnow * 0.5 * clamp(position.y, 0.0, 1.0));
    vec3 plantV = normalize(uCamPos - vec3(plantBase.x, plantY + plantSize.x * 0.5, plantBase.y));
    vColor.rgb *= 1.0 + pow(max(dot(-plantV, uSunDir), 0.0), 3.0) * uSunUp * 0.55 * position.y;
#endif
vec3 objectNormal = normalize(vec3(pc * 0.3, 1.0, ps * 0.3));
#ifdef USE_TANGENT
    vec3 objectTangent = vec3(1.0, 0.0, 0.0);
#endif
`;

// Keep the upward normal on both faces (the default flips it for back faces, turning them black)
const UP_NORMAL_FRAGMENT = 'float faceDirection = gl_FrontFacing ? 1.0 : -1.0;\nvec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;';

function createGrassMaterial(uniforms) {
    const material = new THREE.MeshLambertMaterial({
        vertexColors: true,
        side: THREE.DoubleSide
    });
    material.name = 'GrassMaterial';
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.uniforms.uSnow = WET.uSnow; shader.uniforms.uDormant = WET.uDormant;
        shader.vertexShader = 'uniform float uSnow, uDormant;\nattribute vec2 aOff;\nattribute vec3 aHead;\n' + FIELD_HEADER + shader.vertexShader
            .replace('#include <beginnormal_vertex>', grassVertexBody())
            .replace('#include <begin_vertex>', 'vec3 transformed = grassWorld;');
        shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', UP_NORMAL_FRAGMENT);
    };
    material.customProgramCacheKey = () => 'kaj-grass-v11';
    return material;
}

function createPlantMaterial(uniforms, map) {
    const material = new THREE.MeshLambertMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        map,
        alphaTest: 0.5
    });
    material.name = 'WildPlantMaterial';
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.uniforms.uSnow = WET.uSnow; shader.uniforms.uDormant = WET.uDormant;
        shader.vertexShader = 'uniform float uSnow, uDormant;\n' + FIELD_HEADER + shader.vertexShader
            .replace('#include <beginnormal_vertex>', plantVertexBody())
            .replace('#include <begin_vertex>', 'vec3 transformed = grassWorld;');
        shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', UP_NORMAL_FRAGMENT);
    };
    material.customProgramCacheKey = () => 'kaj-wildplants-v5';
    return material;
}

/** A tile's vertex positions in the world (offset by its position when it has one; doubles, precise far out). */
function worldPositions(tile, a) {
    const o = tile.position;
    if (!o.x && !o.y && !o.z) return a;
    const w = new Float64Array(a.length);
    for (let i = 0; i < a.length; i += 3) { w[i] = a[i] + o.x; w[i + 1] = a[i + 1] + o.y; w[i + 2] = a[i + 2] + o.z; }
    return w;
}

export class GrassSystem {
    /**
     * @param {THREE.Mesh[]} mapTiles AnothermapoLoader tile meshes (CPU geometry is read to build the mask)
     * @param {object} options see DEFAULTS; lowSpec picks lighter defaults
     */
    constructor(mapTiles, options = {}) {
        const low = !!options.lowSpec;
        const lowDefaults = low ? {
            nearSpacing: 0.36, nearHalfSize: 14, nearFadeOut: [4, 13],
            farHalfSize: 37, farFadeOut: [13, 35],
            distantHalfSize: 75, distantFadeOut: [36, 71],
            plantSpacing: 1.7, plantHalfSize: 40, plantFadeOut: [22, 38],
            maskSize: 210, refreshDistance: 22
        } : {};
        this.opts = Object.assign({}, DEFAULTS, lowDefaults, options);
        // (the loader's own list, read at each rebuild: streamed map cells (mapStream.js) come and go in it)
        this._src = mapTiles || [];
        // The ground the grass stands on: the drawn terrain sheets + grassy map surfaces, rasterised round the camera
        // (heights for the shader, so blades sit on the hills). options.ground (terrain.js) fills any gap and sets what
        // counts as "above the ground" for roofs.
        this.ground = options.ground || null;

        this._groundCache = new Map();
        this._blockerCache = new Map();  // tile uuid -> Float32Array of blocker triangles (x0,z0,x1,z1,x2,z2)
        this._prefetchQueue = [];

        const o = this.opts;
        this.maskTexels = Math.round(o.maskSize / o.maskResolution);
        this.maskData = new Uint8Array(this.maskTexels * this.maskTexels);
        this.maskTexture = new THREE.DataTexture(this.maskData, this.maskTexels, this.maskTexels, THREE.RedFormat, THREE.UnsignedByteType);
        this.maskTexture.magFilter = THREE.LinearFilter;
        this.maskTexture.minFilter = THREE.LinearFilter;
        this.maskTexture.generateMipmaps = false;
        // (rows of these window textures aren't padded to 4 bytes: read them as they are, or every row lands a little
        // further off than the last and the grass far from the camera comes from the wrong place, jumping at each rebuild)
        this.maskTexture.unpackAlignment = 1;
        this.maskTexture.needsUpdate = true;
        this.heightTexels = Math.round(o.maskSize / HEIGHT_RES);
        this.heightF = new Float32Array(this.heightTexels * this.heightTexels);
        this.heightData = new Uint16Array(this.heightTexels * this.heightTexels);
        this.heightTexture = new THREE.DataTexture(this.heightData, this.heightTexels, this.heightTexels, THREE.RedFormat, THREE.HalfFloatType);
        this.heightTexture.magFilter = THREE.LinearFilter;   // (half floats filter in WebGL2 everywhere; full floats don't)
        this.heightTexture.minFilter = THREE.LinearFilter;
        this.heightTexture.generateMipmaps = false;
        this.heightTexture.unpackAlignment = 1;
        this.heightTexture.needsUpdate = true;
        // (a rebuild fills these over a few frames (update), then swaps them in: no hitch every refreshDistance)
        this._maskBack = new Uint8Array(this.maskData.length);
        this._heightFBack = new Float32Array(this.heightF.length);
        this._heightDataBack = new Uint16Array(this.heightData.length);
        this._job = null;
        // Extra rectangles where nothing grows (buildings the game adds itself)
        this.blockRects = [];
        this._extraTris = new Map();     // EXTRA_CELL cell -> blocker triangles (kerbs, sidewalks)
        this._blockerSets = new Map();   // key -> blocker triangles that come and go (Ohio's sidewalk chunks)
        this.maskOrigin = new THREE.Vector2(Infinity, Infinity);
        this.maskCentre = new THREE.Vector2(Infinity, Infinity);

        this.camPos = { value: new THREE.Vector3() };
        this.playerPos = { value: new THREE.Vector3(0, -100, 0) };
        this.carsU = { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) };
        this.carSizeU = { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) };
        // Ground cover window (vegetation.js cover): a class per cover cell, aligned to the cover's grid
        this.cover = options.cover || null;
        this.coverAt = options.coverAt || null;   // (x, z) -> cover bits outside the cover's grid (Ohio), -1 unknown
        this.groundReady = options.groundReady || null;   // (x, z) -> the terrain's here (terrain.js groundReadyAt)
        this._stale = false; this._srcLen = -1; this._staleAt = 0;
        const cell = this.cover ? this.cover.cell : 4;
        this.classTexels = Math.ceil(o.maskSize / cell) + 2;
        this.classData = new Uint8Array(this.classTexels * this.classTexels).fill(2);
        this.classTexture = new THREE.DataTexture(this.classData, this.classTexels, this.classTexels, THREE.RedFormat, THREE.UnsignedByteType);
        this.classTexture.magFilter = this.classTexture.minFilter = THREE.NearestFilter;
        this.classTexture.generateMipmaps = false;
        this.classTexture.unpackAlignment = 1;
        this.classTexture.needsUpdate = true;
        this._classBack = new Uint8Array(this.classData.length).fill(2);
        this.classOrigin = new THREE.Vector2();
        const col = (hex) => new THREE.Color(hex);
        const set = (k, from) => new THREE.Vector4(...[0, 1, 2, 3].map((i) => PLANT_CLASSES[k][4][from + i] || 0));
        this.maskUniforms = Object.assign({
            uClass: { value: this.classTexture },
            uClassOrigin: { value: this.classOrigin },
            uClassSize: { value: this.classTexels * cell },
            uClassCell: { value: cell },
            uClsShape: { value: GRASS_CLASSES.map(([h, d, w, rows]) => new THREE.Vector4(h, d, w, rows)) },
            uClsA: { value: GRASS_CLASSES.map((c) => { const k = col(c[5]); return new THREE.Vector4(k.r, k.g, k.b, c[4]); }) },
            uClsB: { value: GRASS_CLASSES.map((c) => { const k = col(c[6]); return new THREE.Vector4(k.r, k.g, k.b, c[7]); }) },
            uClsLook: { value: PLANT_CLASSES.map(([hw, hh, dry, share]) => new THREE.Vector4(hw, hh, dry, share)) },
            uPlantA: { value: PLANT_CLASSES.map((c, k) => set(k, 0)) },
            uPlantB: { value: PLANT_CLASSES.map((c, k) => set(k, 4)) },
            uPlantSize: { value: PLANTS.map(([, h, w]) => new THREE.Vector2(h, w)) },
            uMask: { value: this.maskTexture },
            uHeight: { value: this.heightTexture },
            uMaskOrigin: { value: this.maskOrigin },
            uMaskSize: { value: o.maskSize }
        }, WIND);

        this.root = new THREE.Group();
        this.root.name = 'grass_root';
        const fine = o.nearSpacing;
        this.near = this._buildField(buildTuftGeometry(0), 0, fine, fine, o.nearHalfSize, o.nearFadeOut);
        this.far = this._buildField(buildTuftGeometry(1), 1, fine, fine * FAR_RATIO, o.farHalfSize, o.farFadeOut);
        this.distant = this._buildField(buildTuftGeometry(2), 2, fine, fine * FAR_RATIO * DISTANT_RATIO, o.distantHalfSize, o.distantFadeOut);
        this.fields = [this.near, this.far, this.distant];
        // the wild plants (not where there's no canvas to paint them on, nor with plants: false)
        const atlas = options.plants === false ? null : plantAtlas(options.anisotropy || 4);
        this.plants = atlas ? this._buildField(buildPlantGeometry(), 0, o.plantSpacing, o.plantSpacing, o.plantHalfSize, o.plantFadeOut, atlas) : null;
        if (this.plants) this.fields.push(this.plants);
        this.root.add(...this.fields.map((f) => f.mesh));
        this.instanceCount = this.fields.reduce((n, f) => n + f.count, 0);
        this.maxTriangles = this.fields.reduce((n, f) => n + f.count * f.triangles, 0);
        this.lastRebuildMs = 0;
        this.rebuilds = 0;
    }

    _buildField(shape, level, fineSpacing, spacing, halfSize, fadeOut, plantMap = null) {
        const n = Math.ceil(halfSize / spacing);
        const side = n * 2 + 1;
        const cells = new Float32Array(side * side * 2);
        let k = 0;
        // Order instances by distance so the near ones are drawn first (better early-z rejection)
        const list = [];
        for (let z = -n; z <= n; z++) {
            for (let x = -n; x <= n; x++) list.push([x, z, x * x + z * z]);
        }
        list.sort((a, b) => a[2] - b[2]);
        for (const [x, z] of list) {
            cells[k++] = x;
            cells[k++] = z;
        }
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.index = shape.index;
        for (const name of Object.keys(shape.attributes)) geometry.setAttribute(name, shape.getAttribute(name));
        geometry.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 2));
        geometry.instanceCount = list.length;

        const uniforms = Object.assign({
            uCamCell: { value: new THREE.Vector2() },
            uSpacing: { value: spacing },
            uFineSpacing: { value: fineSpacing },
            uLevel: { value: level },
            uCamPos: this.camPos,
            uPlayerPos: this.playerPos,
            uCars: this.carsU,
            uCarSize: this.carSizeU,
            uFadeOut: { value: new THREE.Vector2(fadeOut[0], fadeOut[1]) }
        }, this.maskUniforms);
        const material = plantMap ? createPlantMaterial(uniforms, plantMap) : createGrassMaterial(uniforms);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = 'grass_field';
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        mesh.visible = false;
        return { mesh, uniforms, spacing, count: list.length, triangles: shape.index.count / 3 };
    }

    /** Collect the triangles of one map tile that clear grass, as flat XZ triples */
    /** Map tiles with materials (what blocks or grows grass). */
    get tiles() { return this._src.filter((m) => m && m.isMesh && m.geometry && !m.userData.isTerrainTile && Array.isArray(m.material)); }
    /** Every tile the ground's drawn by. */
    get groundTiles() { return this._src.filter((m) => m && m.isMesh && m.geometry); }

    /** A tile's bounds in the world (streamed tiles keep their vertices round their own position: renderAnchor.js). */
    _bounds(tile) {
        const bb = tile.geometry.boundingBox;
        if (!bb) return null;
        const o = tile.position;
        return { minX: bb.min.x + o.x, maxX: bb.max.x + o.x, minZ: bb.min.z + o.z, maxZ: bb.max.z + o.z };
    }

    /** Drops the cached triangles of tiles no longer in the loader's list (streamed out). */
    _pruneCaches() {
        if (this._blockerCache.size + this._groundCache.size < 3000) return;
        const live = new Set(this._src.map((m) => m && m.uuid));
        for (const c of [this._blockerCache, this._groundCache]) for (const k of c.keys()) if (!live.has(k)) c.delete(k);
    }

    /** (a job, as _groundFor: a dense downtown tile is up to 0.1 s of sorting, a few hundred triangles at a time) */
    *_extractBlockers(tile) {
        const geometry = tile.geometry;
        const pos = geometry.getAttribute('position');
        const index = geometry.index;
        if (!pos || !index) return new Float32Array(0);
        const p = worldPositions(tile, pos.array);
        const idx = index.array;
        const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: idx.length, materialIndex: 0 }];
        const out = [];
        let steps = 0;
        const G = this.ground || (() => 0);
        for (const group of groups) {
            const mat = tile.material[group.materialIndex];
            if (!mat) continue;
            const hard = !!mat.userData.grassBlocker;
            const friendly = !!mat.userData.grassFriendly;
            if (!hard && friendly) continue;
            const end = group.start + group.count;
            for (let i = group.start; i < end; i += 3) {
                if (++steps % 250 === 0) yield;
                const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
                // (heights above the ground under each corner)
                const ay = p[a + 1] - G(p[a], p[a + 2]), by = p[b + 1] - G(p[b], p[b + 2]), cy = p[c + 1] - G(p[c], p[c + 2]);
                const minY = Math.min(ay, by, cy);
                if (hard) {
                    if (Math.max(ay, by, cy) > 2.0) continue;
                } else {
                    // Roof-like: above the ground and facing up (or down; winding is not reliable)
                    if (minY < 0.4) continue;
                    const ux = p[b] - p[a], uy = by - ay, uz = p[b + 2] - p[a + 2];
                    const vx = p[c] - p[a], vy = cy - ay, vz = p[c + 2] - p[a + 2];
                    const nx = uy * vz - uz * vy;
                    const ny = uz * vx - ux * vz;
                    const nz = ux * vy - uy * vx;
                    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
                    if (len < 0.02 || Math.abs(ny) / len < 0.3) continue;
                }
                out.push(p[a], p[a + 2], p[b], p[b + 2], p[c], p[c + 2]);
            }
        }
        return new Float32Array(out);
    }

    /** The up-facing triangles of a tile lying on the ground (x, y, z per corner): what grass stands on. */
    *_groundFor(tile) {
        let out = this._groundCache.get(tile.uuid);
        if (out) return out;
        const geometry = tile.geometry, pos = geometry.getAttribute('position'), index = geometry.index;
        const list = [];
        let steps = 0;
        if (pos && index) {
            const p = worldPositions(tile, pos.array), idx = index.array, G = this.ground || (() => 0);
            const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: idx.length, materialIndex: 0 }];
            const terrain = !!tile.userData.isTerrainTile;
            for (const group of groups) {
                const mat = Array.isArray(tile.material) ? tile.material[group.materialIndex] : tile.material;
                if (!mat || (!terrain && !mat.userData.grassFriendly)) continue;
                for (let i = group.start, end = group.start + group.count; i < end; i += 3) {
                    if (++steps % 250 === 0) yield;
                    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
                    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
                    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
                    const ny = uz * vx - ux * vz, len = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx);
                    if (len < 1e-6 || Math.abs(ny) / len < 0.5) continue;                     // walls, banks steeper than 60 degrees
                    if (Math.abs(p[a + 1] - G(p[a], p[a + 2])) > 1.2) continue;              // a roof, a deck: not the ground
                    list.push(p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2]);
                }
            }
        }
        out = new Float32Array(list);
        this._groundCache.set(tile.uuid, out);
        return out;
    }

    /** Rasterises the ground's height over the window at (ox, oz) into the back height buffers (a job: yields between tiles). */
    *_heightsJob(ox, oz) {
        const res = HEIGHT_RES, n = this.heightTexels, size = n * res, H = this._heightFBack, HD = this._heightDataBack;
        H.fill(-1e9);
        for (const tile of this.groundTiles) {
            const bb = this._bounds(tile);
            if (!bb || bb.maxX < ox || bb.minX > ox + size || bb.maxZ < oz || bb.minZ > oz + size) continue;
            const t = yield* this._groundFor(tile);
            yield;
            for (let i = 0; i < t.length; i += 9) {
                const x0 = t[i], y0 = t[i + 1], z0 = t[i + 2], x1 = t[i + 3], y1 = t[i + 4], z1 = t[i + 5], x2 = t[i + 6], y2 = t[i + 7], z2 = t[i + 8];
                const ix0 = Math.max(0, Math.floor((Math.min(x0, x1, x2) - ox) / res - 0.5)), ix1 = Math.min(n - 1, Math.ceil((Math.max(x0, x1, x2) - ox) / res - 0.5));
                if (ix0 > ix1) continue;
                const iz0 = Math.max(0, Math.floor((Math.min(z0, z1, z2) - oz) / res - 0.5)), iz1 = Math.min(n - 1, Math.ceil((Math.max(z0, z1, z2) - oz) / res - 0.5));
                if (iz0 > iz1) continue;
                const d = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
                if (Math.abs(d) < 1e-9) continue;
                const e = -0.02;   // (a hair outside, so texels on shared edges are never missed)
                for (let iz = iz0; iz <= iz1; iz++) {
                    const pz = oz + (iz + 0.5) * res;
                    for (let ix = ix0; ix <= ix1; ix++) {
                        const px = ox + (ix + 0.5) * res;
                        const w0 = ((z1 - z2) * (px - x2) + (x2 - x1) * (pz - z2)) / d;
                        if (w0 < e) continue;
                        const w1 = ((z2 - z0) * (px - x2) + (x0 - x2) * (pz - z2)) / d;
                        if (w1 < e) continue;
                        const w2 = 1 - w0 - w1;
                        if (w2 < e) continue;
                        const y = w0 * y0 + w1 * y1 + w2 * y2, k = iz * n + ix;
                        if (y > H[k]) H[k] = y;
                    }
                }
            }
            yield;
        }
        const G = this.ground, toHalf = THREE.DataUtils.toHalfFloat;
        for (let iz = 0, k = 0; iz < n; iz++) {
            for (let ix = 0; ix < n; ix++, k++) {
                if (H[k] < -1e8) H[k] = G ? G(ox + (ix + 0.5) * res, oz + (iz + 0.5) * res) : 0;
                HD[k] = toHalf(H[k]);
            }
            if ((iz & 31) === 31) yield;
        }
    }

    /** The ground's height under (x, z) as the grass sees it (the last rasterised window), or the terrain's. */
    heightAt(x, z) {
        const n = this.heightTexels, ix = Math.floor((x - this.maskOrigin.x) / HEIGHT_RES), iz = Math.floor((z - this.maskOrigin.y) / HEIGHT_RES);
        if (ix >= 0 && iz >= 0 && ix < n && iz < n) return this.heightF[iz * n + ix];
        return this.ground ? this.ground(x, z) : 0;
    }

    *_blockersFor(tile) {
        let cached = this._blockerCache.get(tile.uuid);
        if (!cached) {
            cached = yield* this._extractBlockers(tile);
            this._blockerCache.set(tile.uuid, cached);
        }
        return cached;
    }

    _tilesOverlapping(minX, minZ, maxX, maxZ) {
        const out = [];
        for (const tile of this.tiles) {
            const bb = this._bounds(tile);
            if (!bb) continue;
            if (bb.maxX < minX || bb.minX > maxX || bb.maxZ < minZ || bb.minZ > maxZ) continue;
            out.push(tile);
        }
        return out;
    }

    /** Rebuild the mask window centred on (cx, cz) now. */
    _rebuildMask(cx, cz) {
        this._job = this._rebuildJob(cx, cz);
        this._runJob(Infinity);
    }

    /** Whether (x, z) is grass or earth rather than something paved over it (false outside the window round the camera). */
    softAt(x, z) {
        const o = this.opts, i = Math.floor((x - this.maskOrigin.x) / o.maskResolution), j = Math.floor((z - this.maskOrigin.y) / o.maskResolution), n = this.maskTexels;
        return this.rebuilds > 0 && i >= 0 && j >= 0 && i < n && j < n && this.maskData[j * n + i] > 127;
    }

    /** Steps the rebuild job for up to `budgetMs`. */
    _runJob(budgetMs) {
        const t0 = performance.now();
        while (this._job && !this._job.next().done) if (performance.now() - t0 > budgetMs) break;
        this.lastRebuildMs += performance.now() - t0;
    }

    /** Rebuilds the mask window centred on (cx, cz) into the back buffers, yielding now and then; swaps them in at the end. */
    *_rebuildJob(cx, cz) {
        this.lastRebuildMs = 0;
        this._pruneCaches();
        const o = this.opts;
        const res = o.maskResolution;
        const n = this.maskTexels;
        const half = o.maskSize / 2;
        const ox = Math.floor((cx - half) / res) * res;
        const oz = Math.floor((cz - half) / res) * res;
        const maxX = ox + o.maskSize, maxZ = oz + o.maskSize;
        const data = this._maskBack;
        data.fill(255);

        const tiles = this._tilesOverlapping(ox, oz, maxX, maxZ);
        const lists = [];
        for (const t of tiles) {
            const had = this._blockerCache.has(t.uuid);
            lists.push(yield* this._blockersFor(t));
            if (!had) yield;   // (a tile not seen before is a few ms to sort through)
        }
        if (this._insideTris) lists.push(this._insideTris);
        for (const tris of this._blockerSets.values()) lists.push(tris);
        for (const [k, tris] of this._extraTris) {
            const cx = Math.floor(k / 100003), cz = k - cx * 100003 - 50000;
            const E = EXTRA_CELL;
            if ((cx + 1) * E < ox || cx * E > maxX || (cz + 1) * E < oz || cz * E > maxZ) continue;
            lists.push(tris);
        }
        yield;
        for (const tris of lists) {
            yield;
            for (let i = 0, len = tris.length; i < len; i += 6) {
                const x0 = tris[i], z0 = tris[i + 1], x1 = tris[i + 2], z1 = tris[i + 3], x2 = tris[i + 4], z2 = tris[i + 5];
                let tminX = x0 < x1 ? x0 : x1; if (x2 < tminX) tminX = x2;
                let tmaxX = x0 > x1 ? x0 : x1; if (x2 > tmaxX) tmaxX = x2;
                if (tmaxX < ox || tminX > maxX) continue;
                let tminZ = z0 < z1 ? z0 : z1; if (z2 < tminZ) tminZ = z2;
                let tmaxZ = z0 > z1 ? z0 : z1; if (z2 > tmaxZ) tmaxZ = z2;
                if (tmaxZ < oz || tminZ > maxZ) continue;

                const area = (x1 - x0) * (z2 - z0) - (x2 - x0) * (z1 - z0);
                if (Math.abs(area) < 1e-6) continue;
                const sign = area > 0 ? 1 : -1;
                // Texel range (texel centres), expanded by one texel so thin kerbs and sidewalks are not missed
                const ix0 = Math.max(0, Math.floor((tminX - ox) / res) - 1);
                const ix1 = Math.min(n - 1, Math.ceil((tmaxX - ox) / res));
                const iz0 = Math.max(0, Math.floor((tminZ - oz) / res) - 1);
                const iz1 = Math.min(n - 1, Math.ceil((tmaxZ - oz) / res));
                // Edge functions, inflated by ~half a texel
                const pad = res * 0.5;
                const e0l = Math.hypot(x2 - x1, z2 - z1), e1l = Math.hypot(x0 - x2, z0 - z2), e2l = Math.hypot(x1 - x0, z1 - z0);
                for (let iz = iz0; iz <= iz1; iz++) {
                    const pz = oz + (iz + 0.5) * res;
                    const row = iz * n;
                    for (let ix = ix0; ix <= ix1; ix++) {
                        const px = ox + (ix + 0.5) * res;
                        const w0 = sign * ((x2 - x1) * (pz - z1) - (z2 - z1) * (px - x1));
                        if (w0 < -pad * e0l) continue;
                        const w1 = sign * ((x0 - x2) * (pz - z2) - (z0 - z2) * (px - x2));
                        if (w1 < -pad * e1l) continue;
                        const w2 = sign * ((x1 - x0) * (pz - z0) - (z1 - z0) * (px - x0));
                        if (w2 < -pad * e2l) continue;
                        data[row + ix] = 0;
                    }
                }
            }
        }

        for (const [rx0, rz0, rx1, rz1] of this.blockRects) {
            const ix0 = Math.max(0, Math.floor((rx0 - ox) / res)), ix1 = Math.min(n - 1, Math.ceil((rx1 - ox) / res));
            if (ix1 < ix0) continue;   // (off to one side: a negative end below would count from the array's end and clear every blade)
            const iz0 = Math.max(0, Math.floor((rz0 - oz) / res)), iz1 = Math.min(n - 1, Math.ceil((rz1 - oz) / res));
            for (let iz = iz0; iz <= iz1; iz++) data.fill(0, iz * n + ix0, iz * n + ix1 + 1);
        }

        let classO = null;
        if (this.cover) {
            const cv = this.cover, cs = cv.cell, m = this.classTexels, far = this.coverAt;
            const ci0 = Math.floor((ox - cv.x0) / cs) - 1, cj0 = Math.floor((oz - cv.z0) / cs) - 1;
            classO = [cv.x0 + ci0 * cs, cv.z0 + cj0 * cs];
            for (let j = 0; j < m; j++) {
                const J = cj0 + j;
                for (let i = 0; i < m; i++) {
                    const I = ci0 + i;
                    let c = 2;
                    if (!(I < 0 || J < 0 || I >= cv.w || J >= cv.h)) c = cv.data[J * cv.w + I];
                    else if (far) { const v = far(cv.x0 + (I + 0.5) * cs, cv.z0 + (J + 0.5) * cs); if (v >= 0) c = v & 15; }   // (out in Ohio: ohioNature.js)
                    this._classBack[j * m + i] = c;
                }
            }
        }
        // (the height window shares the mask's origin and size: the shader reads both with one uv)
        if (this.ground) yield* this._heightsJob(ox, oz);
        // swap the new window in, all at once
        const swap = (tex, front, backKey) => { const b = this[backKey]; this[backKey] = this[front]; this[front] = b; tex.image.data = b; tex.needsUpdate = true; };
        swap(this.maskTexture, 'maskData', '_maskBack');
        if (this.cover) {
            swap(this.classTexture, 'classData', '_classBack');
            this.classOrigin.set(classO[0], classO[1]);
        }
        if (this.ground) {
            swap(this.heightTexture, 'heightData', '_heightDataBack');
            const f = this.heightF; this.heightF = this._heightFBack; this._heightFBack = f;
        }
        this.maskOrigin.set(ox, oz);
        this.maskCentre.set(cx, cz);
        this._job = null;
        this._srcLen = this._src.length;
        this._stale = !!(this.groundReady && !(this.groundReady(cx, cz) && this.groundReady(ox, oz) && this.groundReady(maxX, maxZ)));
        this.rebuilds++;

        // Warm the blocker cache for tiles just outside this window, a little each frame
        const ring = o.maskSize;
        this._prefetchQueue = this._tilesOverlapping(ox - ring, oz - ring, maxX + ring, maxZ + ring)
            .filter((t) => !this._blockerCache.has(t.uuid));
    }

    /**
     * Keeps grass off these flat triangles (x0, z0, x1, z1, x2, z2, ...: kerbs and sidewalks the game adds);
     * takes effect at the next mask rebuild.
     */
    addBlockerTriangles(tris) {
        const E = EXTRA_CELL, buckets = new Map();
        for (let i = 0; i + 5 < tris.length; i += 6) {
            const cx = Math.floor(tris[i] / E), cz = Math.floor(tris[i + 1] / E);
            const k = cx * 100003 + cz + 50000;
            let b = buckets.get(k);
            if (!b) buckets.set(k, (b = []));
            for (let j = 0; j < 6; j++) b.push(tris[i + j]);
        }
        for (const [k, b] of buckets) {
            const prev = this._extraTris.get(k);
            this._extraTris.set(k, prev ? Float32Array.from([...prev, ...b]) : Float32Array.from(b));
        }
        this.maskCentre.set(Infinity, Infinity);
        this._job = null;
    }

    hasBlockerSet(key) { return this._blockerSets.has(key); }

    /** Blocker triangles (as addBlockerTriangles) under `key`, replacing its last; null takes them away. */
    setBlockerSet(key, tris) {
        if (tris && tris.length) this._blockerSets.set(key, tris); else this._blockerSets.delete(key);
        this.maskCentre.set(Infinity, Infinity);
        this._job = null;
    }

    /** The footprint of the building you've gone into (flat triangles as addBlockerTriangles, or null): no grass through its floors. */
    setInsideBlock(tris) {
        this._insideTris = tris;
        this.maskCentre.set(Infinity, Infinity);
        this._job = null;
    }

    /** Keeps grass out of the rectangle (world x / z); takes effect at the next mask rebuild. */
    addBlocker(minX, minZ, maxX, maxZ) {
        this.blockRects.push([minX, minZ, maxX, maxZ]);
        this.maskCentre.set(Infinity, Infinity);
        this._job = null;
    }

    /**
     * @param {THREE.Vector3} cameraPosition
     * @param {THREE.Vector3} playerPosition feet position of the player on foot (pushes blades aside)
     * @param {number} timeSeconds
     */
    update(cameraPosition, playerPosition, timeSeconds) {
        const o = this.opts;
        const visible = cameraPosition.y - (this.ground ? this.ground(cameraPosition.x, cameraPosition.z) : 0) < o.maxCameraHeight;
        for (const field of this.fields) field.mesh.visible = visible;
        if (!visible) return;

        const dx = cameraPosition.x - this.maskCentre.x;
        const dz = cameraPosition.z - this.maskCentre.y;
        // (out in Ohio the map's tiles and the ground stream in after the window was made: built again, at most each second)
        const now = performance.now();
        const changed = (this._stale || this._src.length !== this._srcLen) && now - this._staleAt > 1000;
        if (!this._job && (!(dx * dx + dz * dz < o.refreshDistance * o.refreshDistance) || changed)) {
            this._staleAt = now;
            this._job = this._rebuildJob(cameraPosition.x, cameraPosition.z);
        }
        if (this._job) {
            // a slice a frame while the window drawn still covers the grass round the camera; all of it now if not
            const h = o.maskSize / 2, reach = h - o.distantHalfSize;
            const covered = Math.abs(cameraPosition.x - this.maskOrigin.x - h) < reach && Math.abs(cameraPosition.z - this.maskOrigin.y - h) < reach;
            this._runJob(covered ? 2 : Infinity);
        } else if (this._prefetch || this._prefetchQueue.length > 0) {
            const t0 = performance.now();
            this._prefetch = this._prefetch || this._blockersFor(this._prefetchQueue.pop());
            while (this._prefetch && performance.now() - t0 < 1.5) if (this._prefetch.next().done) this._prefetch = null;
        }

        // (the wind's clock is vegetationWind.js updateWind's; kept going here too for a GrassSystem on its own)
        if (timeSeconds !== undefined && WIND.uWindTime.value < timeSeconds) WIND.uWindTime.value = timeSeconds;
        this.camPos.value.copy(cameraPosition);
        if (playerPosition) this.playerPos.value.copy(playerPosition);
        else this.playerPos.value.set(0, -100, 0);
        for (const field of this.fields) {
            field.uniforms.uCamCell.value.set(
                Math.floor(cameraPosition.x / field.spacing),
                Math.floor(cameraPosition.z / field.spacing)
            );
        }
    }

    /**
     * The cars whose bodies flatten the grass under them (up to four: the player's and the nearest): each
     * { position {x, y, z}, yaw, width, length }. Cars face -z at yaw 0.
     */
    setCars(cars) {
        for (let i = 0; i < 4; i++) {
            const v = cars && cars[i], s = this.carSizeU.value[i];
            if (!v || !v.position) { s.w = 0; continue; }
            const yaw = v.yaw || 0;
            // local = R(-yaw) * world offset: x across, z along
            this.carsU.value[i].set(v.position.x, v.position.z, Math.cos(yaw), -Math.sin(yaw));
            s.set((v.width || 1.9) / 2, (v.length || 4.5) / 2, v.position.y || 0, 1);
        }
    }

    getStats() {
        return {
            instances: this.instanceCount,
            maxTriangles: this.maxTriangles,
            lastRebuildMs: +this.lastRebuildMs.toFixed(2),
            rebuilds: this.rebuilds,
            cachedTiles: this._blockerCache.size,
            maxTileExtractMs: +(this.maxExtractMs || 0).toFixed(2),
            visible: this.near.mesh.visible
        };
    }

    dispose() {
        for (const field of this.fields) {
            field.mesh.geometry.dispose();
            field.mesh.material.dispose();
        }
        this.maskTexture.dispose();
        this.heightTexture.dispose();
        this.classTexture.dispose();
        this._blockerCache.clear();
        this.root.clear();
    }
}
