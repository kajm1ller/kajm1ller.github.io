/**
 * js/game/mapLoader.js
 *
 * High-Performance /mapfinal 3D Map Loader & Aligned OSM Road Network for Kaj Simulator.
 *
 * Key Capabilities:
 * 1. Fast Asynchronous Loading:
 *    - Loads /mapfinal/materials.mtl and every part (part0000.obj .. part0620.obj).
 *    - Concurrency-controlled chunked pipeline (6 concurrent workers).
 * 2. Spatial Hash Grid Collision Optimization:
 *    - Parses building, wall, fence, and obstacle geometry during loading.
 *    - Computes static AABB bounds and registers them into SpatialGrid.insertStatic()
 *      for O(1) broadphase collision queries with zero heap allocation during gameplay.
 * 3. 60 FPS Performance Pipeline:
 *    - Re-buckets all part geometry into square world tiles (one indexed mesh per tile),
 *      so frustum culling and view-distance culling skip everything off screen.
 *    - Collapses the ~2100 OSM2World materials into a few dozen shared batch materials
 *      (per-material Kd colour is baked into a vertex colour attribute).
 *    - Static matrix freeze (child.matrixAutoUpdate = false; child.updateMatrix()).
 */

import * as THREE from 'three';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { wetMaterial } from './wetGround.js';
import { parseMapPart, materialLift, MAP_PART_DEFAULTS, terrainKey } from './mapPartParse.js';

export const ANOTHERMAPO_CONFIG = Object.freeze({
    // Game world projection (world origin sits in Kaj's neighbourhood)
    PROJECTION: Object.freeze({
        ORIGIN_LAT: 41.36928,
        ORIGIN_LON: -83.62857,
        ORIGIN_ELE: 0,
        EARTH_RADIUS: 6378137,
        NORTH_VECTOR: [0.0, 0.0, -1.0],
        EAST_VECTOR: [1.0, 0.0, 0.0],
        UNITS_PER_METER: 1.0
    }),

    PATHS: Object.freeze({
        MAP_DIR: '/mapfinal/',
        MTL_FILE: 'materials.mtl',
        PART_PREFIX: 'part',
        PART_EXT: '.obj'
    }),

    // /mapfinal was exported by OSM2World around lat 41.376, lon -83.6564 rather than the game
    // world origin above. Translating its geometry by this offset keeps the world origin, spawn
    // points, road waypoints and boundary walls where they were. Measured by matching identical
    // building vertices in both exports (Building25 by Kaj's house, Frickers downtown).
    MAP_OFFSET: MAP_PART_DEFAULTS.offset,   // (x -2324.73, z -748.02; kept in mapPartParse.js, which server.js bakes the parts with)

    LOADING: Object.freeze({
        PART_COUNT: MAP_PART_DEFAULTS.terrainLast + 1,
        // the last parts (terrainFirst .. terrainLast) are the flat TERRAIN_DEFAULT ground strips (mapPartParse.js; tools/exportBg.mjs sets them)
        TERRAIN_PART_START: MAP_PART_DEFAULTS.terrainFirst,
        TERRAIN_PART_END: MAP_PART_DEFAULTS.terrainLast,
        CONCURRENT_CHUNKS: 6,
        TIMEOUT_MS: 30000
    }),

    RENDER: Object.freeze({
        TILE_SIZE: MAP_PART_DEFAULTS.tileSize   // 400 m
    }),

    SPAWN: Object.freeze({
        PLAYER_START: Object.freeze({ x: -120.1, y: 0.0, z: 64.0 }),
        CIVIC_START: Object.freeze({ x: -118.0, y: 0.0, z: 66.0, yaw: Math.PI }),
        KAJ_HOUSE_CENTER: Object.freeze({ x: -124.0, y: 0.0, z: 52.0 })
    }),

    COLLISION: Object.freeze({
        MIN_OBSTACLE_HEIGHT: 1.5,
        MIN_PLANAR_SIZE: 0.3,
        IGNORED_MATERIALS: ['ASPHALT', 'ROAD_MARKING', 'GRAVEL', 'GRASS', 'PAVING_STONE', 'GROUND', 'WATER', 'TERRAIN', 'TREE_BILLBOARD', 'EARTH', 'SCRUB']
    })
});

export function latLonToWorld(lat, lon) {
    const { ORIGIN_LAT, ORIGIN_LON, EARTH_RADIUS } = ANOTHERMAPO_CONFIG.PROJECTION;
    const lat0Rad = (ORIGIN_LAT * Math.PI) / 180;
    const dLat = ((lat - ORIGIN_LAT) * Math.PI) / 180;
    const dLon = ((lon - ORIGIN_LON) * Math.PI) / 180;

    const x = dLon * EARTH_RADIUS * Math.cos(lat0Rad);
    const z = -dLat * EARTH_RADIUS;
    return { x, z };
}

export function worldToLatLon(x, z) {
    const { ORIGIN_LAT, ORIGIN_LON, EARTH_RADIUS } = ANOTHERMAPO_CONFIG.PROJECTION;
    const lat0Rad = (ORIGIN_LAT * Math.PI) / 180;

    const lat = ORIGIN_LAT - (z / EARTH_RADIUS) * (180 / Math.PI);
    const lon = ORIGIN_LON + (x / (EARTH_RADIUS * Math.cos(lat0Rad))) * (180 / Math.PI);
    return { lat, lon };
}

export const OSM_NEIGHBORHOOD_ROADS = [
    {
        id: '160270260',
        name: 'Brookwood Drive',
        type: 'residential',
        speedLimit: 11.0,
        nodes: [
            { id: '1723187164', x: -59.1, z: 79.6 },
            { id: '1723187166', x: -74.8, z: 79.1 },
            { id: '1723187168', x: -89.4, z: 78.9 },
            { id: '1723187171', x: -102.6, z: 78.7 },
            { id: '1723187173', x: -114.1, z: 78.5 },
            { id: '1723187175', x: -123.4, z: 78.3 },
            { id: '1723187177', x: -141.9, z: 77.9 },
            { id: '1723187179', x: -150.5, z: 77.8 },
            { id: '1723187181', x: -160.0, z: 77.6 },
            { id: '1723187183', x: -169.0, z: 77.4 },
            { id: '1723187185', x: -178.0, z: 77.2 },
            { id: '1723187187', x: -198.5, z: 76.8 },
            { id: '1723187189', x: -217.3, z: 76.4 }
        ]
    },
    {
        id: '19309797',
        name: 'Burrwood Drive',
        type: 'residential',
        speedLimit: 11.0,
        nodes: [
            { id: '200610426', x: -215.7, z: -23.4 },
            { id: '200610428', x: -195.0, z: -23.1 },
            { id: '200610430', x: -175.0, z: -22.8 },
            { id: '200610432', x: -155.0, z: -22.5 },
            { id: '200610434', x: -135.0, z: -22.2 },
            { id: '200610436', x: -115.0, z: -21.9 },
            { id: '200610438', x: -95.0, z: -21.6 },
            { id: '200610440', x: -75.0, z: -21.3 },
            { id: '200610442', x: -57.1, z: -21.0 }
        ]
    },
    {
        id: '160270259',
        name: 'Briarwood Drive',
        type: 'residential',
        speedLimit: 11.0,
        nodes: [
            { id: '1723187190', x: -219.9, z: 175.5 },
            { id: '1723187192', x: -195.0, z: 175.9 },
            { id: '1723187194', x: -165.0, z: 176.4 },
            { id: '1723187196', x: -135.0, z: 176.9 },
            { id: '1723187198', x: -105.0, z: 177.4 },
            { id: '1723187200', x: -75.0, z: 177.9 },
            { id: '1723187202', x: -59.3, z: 178.2 }
        ]
    },
    {
        id: '19309747',
        name: 'Scott Hamilton Drive',
        type: 'residential',
        speedLimit: 11.0,
        nodes: [
            { id: '200609874', x: -215.2, z: -123.3 },
            { id: '200609876', x: -180.0, z: -122.7 },
            { id: '200609878', x: -140.0, z: -122.0 },
            { id: '200609880', x: -100.0, z: -121.2 },
            { id: '200609882', x: -59.5, z: -120.4 }
        ]
    },
    {
        id: '160270262_s',
        name: 'Bentwood Lane South',
        type: 'residential',
        speedLimit: 11.0,
        nodes: [
            { id: '200609874', x: -215.2, z: -123.3 },
            { id: '1723187204', x: -215.4, z: -70.0 },
            { id: '200610426', x: -215.7, z: -23.4 }
        ]
    },
    {
        id: '160270262_m',
        name: 'Bentwood Lane Central',
        type: 'residential',
        speedLimit: 11.0,
        nodes: [
            { id: '200610426', x: -215.7, z: -23.4 },
            { id: '1723187206', x: -216.2, z: 25.0 },
            { id: '1723187189', x: -217.3, z: 76.4 }
        ]
    },
    {
        id: '160270262_n',
        name: 'Bentwood Lane North',
        type: 'residential',
        speedLimit: 11.0,
        nodes: [
            { id: '1723187189', x: -217.3, z: 76.4 },
            { id: '1723187208', x: -218.4, z: 125.0 },
            { id: '1723187190', x: -219.9, z: 175.5 }
        ]
    },
    {
        id: '160270261_s',
        name: 'South Mercer Road South',
        type: 'residential',
        speedLimit: 11.0,
        nodes: [
            { id: '200609882', x: -59.5, z: -120.4 },
            { id: '1723187210', x: -58.2, z: -70.0 },
            { id: '200610442', x: -57.1, z: -21.0 }
        ]
    },
    {
        id: '160270261_m',
        name: 'South Mercer Road Central',
        type: 'residential',
        speedLimit: 11.0,
        nodes: [
            { id: '200610442', x: -57.1, z: -21.0 },
            { id: '1723187212', x: -58.0, z: 30.0 },
            { id: '1723187164', x: -59.1, z: 79.6 }
        ]
    },
    {
        id: '160270261_n',
        name: 'South Mercer Road North',
        type: 'residential',
        speedLimit: 11.0,
        nodes: [
            { id: '1723187164', x: -59.1, z: 79.6 },
            { id: '1723187214', x: -59.2, z: 130.0 },
            { id: '1723187202', x: -59.3, z: 178.2 }
        ]
    }
];

// OSM2World material naming decides depth offset, culling side and alpha handling for each surface type
function classifyMapMaterial(mName, isTerrainPart) {
    if (isTerrainPart || mName.includes('TERRAIN')) return 'TERRAIN';
    if (
        mName.includes('GRASS') ||
        mName.includes('EARTH') ||
        mName.includes('GROUND') ||
        mName.includes('SCRUB') ||
        mName.includes('WATER')
    ) return 'GROUND';
    if (mName.includes('CONCRETE') || mName.includes('PAVING_STONE')) return 'PAVEMENT';
    if (mName.includes('ASPHALT') || mName.includes('GRAVEL') || mName.endsWith('_0')) return 'ROAD';
    if (!mName.endsWith('_0') && (mName.includes('ROAD_MARKING') || mName.endsWith('_1'))) return 'MARKING';
    if (mName.includes('TREE_BILLBOARD') || mName.includes('FENCE') || mName.includes('HEDGE')) return 'CUTOUT';
    return 'SOLID';
}

// How each kind of surface reacts to light when PBR materials are enabled
const SURFACE_LOOKS = Object.freeze({
    default:  { roughness: 0.9,  metalness: 0.0, roughnessWithMap: 1.0, metalnessWithMap: 1.0, normalScale: 0.8, envMapIntensity: 0.45 },
    ground:   { roughness: 1.0,  metalness: 0.0, roughnessWithMap: 1.0, metalnessWithMap: 0.0, normalScale: 1.0, envMapIntensity: 0.3 },
    road:     { roughness: 0.85, metalness: 0.0, roughnessWithMap: 1.0, metalnessWithMap: 0.0, normalScale: 0.7, envMapIntensity: 0.45 },
    glass:    { roughness: 0.12, metalness: 0.25, roughnessWithMap: 0.4, metalnessWithMap: 0.3, normalScale: 0.3, envMapIntensity: 1.2 },
    metal:    { roughness: 0.45, metalness: 0.7, roughnessWithMap: 1.0, metalnessWithMap: 1.0, normalScale: 0.6, envMapIntensity: 1.0 },
    water:    { roughness: 0.08, metalness: 0.0, roughnessWithMap: 0.08, metalnessWithMap: 0.0, normalScale: 0.4, envMapIntensity: 1.4 },
    foliage:  { roughness: 0.95, metalness: 0.0, roughnessWithMap: 1.0, metalnessWithMap: 0.0, normalScale: 0.5, envMapIntensity: 0.35 },
    marking:  { roughness: 0.7,  metalness: 0.0, roughnessWithMap: 0.7, metalnessWithMap: 0.0, normalScale: 0.0, envMapIntensity: 0.4 }
});

// Ground surfaces that never grow grass (roads, pavements, gravel, water, dirt, sand, courts, markings)
const GRASS_BLOCKER_TEXTURES = /Asphalt|Concrete|PavingStones|Gravel|Water|Ground042|Ground033|Rocks|Rock034|Tiles036|Marble|KnerrKerb|road_marking|road_arrow|runway|helipad|pitchTennis\.png|pitchTennisSingles|pitchBeach|ManholeCover|Snow|Ice003/;
const GRASS_BLOCKER_NAMES = /ASPHALT|CONCRETE|PAVING|GRAVEL|WATER|EARTH|SAND|KERB|RAIL_BALLAST|PEBBLE|ROAD_MARKING|PARKING/;

function colorNear(color, r, g, b, tolerance = 0.03) {
    return Math.abs(color.r - r) <= tolerance && Math.abs(color.g - g) <= tolerance && Math.abs(color.b - b) <= tolerance;
}

/**
 * OSM2World falls back to a few stock colours wherever OpenStreetMap has no colour tag: khaki plaster
 * walls and a saturated blood-red roof. Nudge those defaults (and only those) towards a friendlier palette.
 */
function restyleDefaultColor(color, map, mName, materialClass) {
    const url = map && map.userData ? (map.userData.sourceUrl || '') : '';
    if (url.includes('Plaster002') && colorNear(color, 1.0, 0.902, 0.549)) {
        // Default building wall: khaki -> warm cream
        color.setRGB(0.96, 0.92, 0.82);
    } else if (url.includes('RoofingTiles') && colorNear(color, 0.8, 0.0, 0.0)) {
        // Default roof: pure dark red -> terracotta
        color.setRGB(0.70, 0.27, 0.19);
    } else if (url.includes('RoofingTiles') && colorNear(color, 0.392, 0.392, 0.392, 0.02)) {
        // Grey tile roofs are rendered far too dark against the bright sky
        color.setRGB(0.55, 0.55, 0.57);
    } else if (url.includes('RoofingTiles') && colorNear(color, 0.298, 0.298, 0.298, 0.02)) {
        color.setRGB(0.42, 0.42, 0.45);
    } else if ((materialClass === 'TERRAIN' || url.includes('Ground003')) && colorNear(color, 1.0, 1.0, 1.0)) {
        // Lawns and fields: lift the green a little over the dirt-brown ground photo
        color.setRGB(0.90, 1.0, 0.80);
    }
}

function classifySurfaceLook(mName, materialClass) {
    if (mName.includes('WATER')) return 'water';
    if (mName.includes('GLASS')) return 'glass';
    if (mName.includes('STEEL') || mName.includes('METAL') || mName.includes('CHROME')) return 'metal';
    if (mName.includes('HEDGE') || mName.includes('TREE') || mName.includes('SCRUB')) return 'foliage';
    if (materialClass === 'TERRAIN' || materialClass === 'GROUND') return 'ground';
    if (materialClass === 'ROAD' || materialClass === 'PAVEMENT') return 'road';
    if (materialClass === 'MARKING') return 'marking';
    return 'default';
}

function applyMapMaterialClass(material, materialClass) {
    switch (materialClass) {
        case 'TERRAIN':
            material.side = THREE.DoubleSide;
            material.polygonOffset = true;
            material.polygonOffsetFactor = 2;
            material.polygonOffsetUnits = 2;
            break;
        case 'GROUND':
            material.side = THREE.DoubleSide;
            material.polygonOffset = true;
            material.polygonOffsetFactor = 1;
            material.polygonOffsetUnits = 1;
            break;
        case 'PAVEMENT':
            material.side = THREE.DoubleSide;
            material.polygonOffset = true;
            material.polygonOffsetFactor = -1;
            material.polygonOffsetUnits = -1;
            break;
        case 'ROAD':
            material.side = THREE.DoubleSide;
            break;
        case 'MARKING':
            material.side = THREE.DoubleSide;
            material.transparent = true;
            material.alphaTest = 0.1;
            material.depthWrite = false;
            material.polygonOffset = true;
            material.polygonOffsetFactor = -2;
            material.polygonOffsetUnits = -2;
            break;
        case 'CUTOUT':
            material.side = THREE.DoubleSide;
            material.alphaTest = 0.5;
            material.transparent = true;
            break;
        default:
            material.side = THREE.FrontSide;
            break;
    }
    // three.js draws transparent double-sided materials twice (back, then front), flagging needsUpdate each time: a full
    // program re-derive on every draw. These are alpha-tested flat cutouts, so one pass looks the same.
    if (material.transparent && material.side === THREE.DoubleSide) material.forceSinglePass = true;
}

/**
 * OSM2World's texture coordinates are world-scale (metres): ~300000 at the far end of Ohio, where a float32 UV holds only
 * 1/32 of a texture repeat (blocky, swimming textures). A whole-number shift of a chunk's UVs leaves a repeating texture
 * exactly as it was, so far-out chunks are moved next to zero; small (0..1, clamped) UVs are left alone.
 */
export function shiftUvs(uv, start, count) {
    let su = 0, sv = 0, big = false;
    for (let i = start; i < start + count; i += 2) {
        su += uv[i]; sv += uv[i + 1];
        if (!big && (Math.abs(uv[i]) > 2048 || Math.abs(uv[i + 1]) > 2048)) big = true;
    }
    if (!big) return;
    const n = count / 2, du = Math.round(su / n), dv = Math.round(sv / n);
    for (let i = start; i < start + count; i += 2) { uv[i] -= du; uv[i + 1] -= dv; }
}

export class AnothermapoLoader {
    constructor(options = {}) {
        this.basePath = options.basePath || ANOTHERMAPO_CONFIG.PATHS.MAP_DIR;
        this.partCount = options.partCount !== undefined ? options.partCount : ANOTHERMAPO_CONFIG.LOADING.PART_COUNT;
        this.batchSize = options.batchSize || ANOTHERMAPO_CONFIG.LOADING.CONCURRENT_CHUNKS;
        this.tileSize = options.tileSize || ANOTHERMAPO_CONFIG.RENDER.TILE_SIZE;
        this.offset = options.offset || ANOTHERMAPO_CONFIG.MAP_OFFSET;
        this.freezeTransforms = options.freezeTransforms !== false;
        this.registerColliders = options.registerColliders !== false;
        // Map editor: every object's bounds, from the vertices its faces use (see mapEditor.js)
        this.editBlocks = options.editIndex ? [] : null;
        this.reloadParts = options.reloadParts || null; // parts the editor rewrote: skip the browser cache
        this.roadNetwork = options.roadNetwork || null;
        this.collisionMeshes = options.collisionMeshes || null;
        // Cap on texture width/height in px (0 = full size). Mobile GPUs/tabs cannot hold the ~680MB of decoded 2048px textures.
        this.maxTextureSize = options.maxTextureSize || 0;
        // Physically based surfaces: MeshStandardMaterial with the cc0textures normal / ORM maps that sit next to each colour map
        this.pbr = options.pbr !== undefined ? !!options.pbr : false;
        this.anisotropy = options.anisotropy || 1;
        // (texture) => void that puts a decoded map texture on the GPU (renderer.initTexture). With it each decoded image
        // is uploaded and its CPU copy closed as it arrives, instead of every texture sitting decoded in memory (1.4 GB at
        // full size) until the first frame uploads them all next to it: that pile-up killed phone tabs at 97%.
        this.uploadTexture = options.uploadTexture || null;
        // A KTX2Loader (set up for the renderer) to load the GPU-compressed copies of the map textures that
        // tools/buildMapKtx2.mjs bakes (listed in <basePath>ktx2.json): the same 2048 px textures in a quarter of the
        // GPU memory (~0.5 GB instead of ~1.9), which is what lets a phone hold High. Without the list, the originals.
        this.ktx2Loader = options.ktx2Loader || null;
        // Leave out OSM2World's road_marking_dash overlay (white European lane dashes on every road, no yellow: every
        // street read as one-way); roadMarkings.js draws US markings instead
        this.dropDashes = options.dropDashes !== false;
        // Material libraries read along with materials.mtl (Toledo's, for the parts mapStream.js streams in)
        this.extraMtl = options.extraMtl || [];
        this._ktx2 = null;
        this._decoding = 0;
        this._decodeQueue = [];
        // Pull OSM2World's crossed-quad tree billboards out of the tile geometry so TreeSystem can draw real trees instead
        this.extractTrees = options.extractTrees !== undefined ? !!options.extractTrees : false;
        // The real ground (terrain.js Terrain, or a promise of one): parts are draped over it as they're parsed
        // (mapPartParse.js putOnTerrain). terrainUrl lets the workers load it themselves.
        this.terrainSource = options.terrain || null;
        this.terrainUrl = options.terrainUrl || null;
        this.terrain = null;
        this.treeInstances = [];
        this._treeKeys = new Map();
        this._pbrTextureCache = new Map();
        this._texLoader = null;

        this.materials = null;
        this.materialInfoCache = new Map();
        this.batchMaterials = new Map();
        this.tileBuckets = new Map();
        this.texturePromises = [];
        this.textureFailures = [];
        this.terrainBounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };

        this.mapRoot = new THREE.Group();
        this.mapRoot.name = 'anothermapo_world_root';
        this.mapRoot.userData.isMap = true;

        this.parts = [];
        this.failedParts = [];
        this.tiles = [];
        this.isLoaded = false;
        this.loadedCount = 0;
        this.totalParts = this.partCount;
        this.obstacleCount = 0;
        this.totalTriangles = 0;
    }

    /**
     * Module workers running mapPartWorker.js, one per spare core (2..8): { size, run(msg) -> Promise<reply>, close() }.
     * Null where workers can't start (the parts are then parsed on the page). A worker that dies fails only the parts
     * it held; the rest carry on with the others.
     */
    _startPartWorkers(count = 0) {
        if (typeof Worker === 'undefined') return null;
        const n = count || Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
        const idle = [], queue = [], pending = new Map();
        let nextId = 1, alive = 0;
        const pump = () => {
            while (idle.length && queue.length) {
                const w = idle.pop(), job = queue.shift();
                pending.set(job.id, { ...job, w });
                w.postMessage({ id: job.id, ...job.msg });
            }
        };
        const spawn = () => {
            let w;
            try { w = new Worker(new URL('./mapPartWorker.js', import.meta.url), { type: 'module' }); } catch (e) { return; }
            alive++;
            w.onmessage = (e) => {
                const job = pending.get(e.data.id);
                pending.delete(e.data.id);
                idle.push(w);
                if (job) { if (e.data.error) job.reject(new Error(e.data.error)); else job.resolve(e.data); }
                pump();
            };
            w.onerror = (e) => {
                // the worker can't run (no module workers here, or it crashed): its jobs and new ones go back to the page
                e.preventDefault();
                alive--;
                for (const [id, job] of pending) if (job.w === w) { pending.delete(id); job.reject(Object.assign(new Error('worker failed'), { workerDied: true })); }
                if (!alive) while (queue.length) queue.shift().reject(Object.assign(new Error('no workers'), { workerDied: true }));
                w.terminate();
            };
            idle.push(w);
        };
        for (let i = 0; i < n; i++) spawn();
        if (!alive) return null;
        return {
            size: n,
            run: (msg) => new Promise((resolve, reject) => {
                if (!alive) { reject(Object.assign(new Error('no workers'), { workerDied: true })); return; }
                queue.push({ id: nextId++, msg, resolve, reject });
                pump();
            }),
            close: () => { for (const w of idle) w.terminate(); }
        };
    }

    _partName(partIndex) {
        const { PART_PREFIX, PART_EXT } = ANOTHERMAPO_CONFIG.PATHS;
        return `${PART_PREFIX}${String(partIndex).padStart(4, '0')}${PART_EXT}`;
    }

    _isTerrainPart(partIndex) {
        const { TERRAIN_PART_START, TERRAIN_PART_END } = ANOTHERMAPO_CONFIG.LOADING;
        return partIndex >= TERRAIN_PART_START && partIndex <= TERRAIN_PART_END;
    }

    async load(scene, spatialGrid = null, onProgress = null) {
        const report = (percent, statusText, extra = null) => {
            if (typeof onProgress === 'function') {
                onProgress(Object.assign({
                    percent: Math.min(100, Math.max(0, Math.round(percent))),
                    loadedCount: this.loadedCount,
                    totalParts: this.totalParts,
                    statusText
                }, extra));
            }
        };

        report(5, 'Loading materials.mtl...');

        if (this.ktx2Loader) {
            try {
                const r = await fetch(this.basePath + 'ktx2.json');
                if (r.ok) this._ktx2 = new Set((await r.json()).files);
            } catch (e) { /* none baked: the originals */ }
        }

        const mtlLoader = new MTLLoader();
        mtlLoader.setPath(this.basePath);

        try {
            // (more material libraries, e.g. Toledo's mapohio/materials.mtl, are read as part of this one: their paths
            // are relative to basePath and they share its textures)
            const mtlUrls = [this.basePath + ANOTHERMAPO_CONFIG.PATHS.MTL_FILE, ...this.extraMtl];
            const mtlTexts = await Promise.all(mtlUrls.map((u, i) => fetch(u).then((r) => {
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                return r.text();
            }).catch((err) => { if (i === 0) throw err; console.warn(`[AnothermapoLoader] ${u} skipped:`, err); return ''; })));
            this.materials = await new Promise((resolve) => {
                const parsed = (materials) => {
                        // Share a single Texture instance per texture URL across all materials to avoid thousands of duplicate HTTP requests,
                        // and track every texture so load() only resolves once they have all arrived
                        const texCache = new Map();
                        const texLoader = new THREE.TextureLoader(materials.manager);
                        this._texLoader = { load: (url, onLoad, onProgress, onError) => {
                            const resolved = materials.manager.resolveURL(url);
                            return this._ktx2 && this._ktx2.has(new URL(resolved, location.href).pathname)
                                ? this._loadKtx2(texLoader, resolved, onLoad, onProgress, onError)
                                : this._loadTex(texLoader, resolved, onLoad, onProgress, onError);
                        } };
                        materials.loadTexture = (url, mapping, onLoad, onProgress, onError) => {
                            if (texCache.has(url)) {
                                return texCache.get(url);
                            }
                            let settle;
                            this.texturePromises.push(new Promise((r) => { settle = r; }));
                            const texture = this._texLoader.load(
                                url,
                                (tex) => {
                                    this._downscaleTexture(tex);
                                    settle();
                                    if (onLoad) onLoad(tex);
                                },
                                onProgress,
                                (err) => {
                                    this.textureFailures.push(url);
                                    console.warn(`[AnothermapoLoader] Warning: texture ${url} failed to load:`, err);
                                    settle();
                                    if (onError) onError(err);
                                }
                            );
                            if (mapping !== undefined) texture.mapping = mapping;
                            texture.wrapS = THREE.RepeatWrapping;
                            texture.wrapT = THREE.RepeatWrapping;
                            texture.anisotropy = this.anisotropy;
                            texture.userData.sourceUrl = url;
                            texCache.set(url, texture);
                            return texture;
                        };
                        resolve(materials);
                };
                parsed(mtlLoader.parse(mtlTexts.join('\n'), this.basePath));
            });
        } catch (e) {
            console.warn('[AnothermapoLoader] Warning: materials.mtl failed to load:', e);
            this.materials = null;
        }

        // the ground has to be known before the first part is parsed
        this.terrain = this.terrainSource ? await Promise.resolve(this.terrainSource).catch(() => null) : null;
        const groundKey = terrainKey(this.terrain);
        const terrainUrl = this.terrain && this.terrain.levels && this.terrain.levels.length ? this.terrainUrl : null;
        report(15, `Loaded materials. Loading ${this.totalParts} map parts...`);

        // Parts are fetched and parsed by a pool of workers (mapPartWorker.js), one per spare core, off the page; each
        // takes the server's baked binary when there is one (server.js) and the OBJ text otherwise
        const pool = this._startPartWorkers();
        let useBin = true;   // off after the first part without a binary (a static host): no point asking again
        const parsePart = async (partName, isTerrain, reload) => {
            const objUrl = new URL(this.basePath + partName, location.href).href;
            // (a coarser ground grid (phones, terrain.js plSteps) has its own bake on the server)
            const pl = this.terrain && this.terrain.plSteps ? this.terrain.plSteps : null;
            const binUrl = useBin && !this.editBlocks ? objUrl.replace(/\.obj$/, '.bin') + (pl ? `?pl=${pl[0]}-${pl[1]}` : '') : null;
            const opts = { offset: this.offset, tileSize: this.tileSize, trees: this.extractTrees, isTerrain, blocks: this.registerColliders && !!spatialGrid, edit: !!this.editBlocks,
                groundKey, terrainUrl, exaggeration: this.terrain ? this.terrain.exaggeration : 1, pl };
            const onPage = async () => {
                const resp = await fetch(objUrl, reload ? { cache: 'reload' } : undefined);
                if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
                return parseMapPart(await resp.text(), { ...opts, terrain: this.terrain });
            };
            if (!pool) return onPage();
            let msg;
            try { msg = await pool.run({ objUrl, binUrl, opts, reload }); } catch (err) { if (err.workerDied) return onPage(); throw err; }
            if (binUrl && !msg.bin) useBin = false;
            return msg.part;
        };

        let currentIndex = 0;
        const loadPartWorker = async () => {
            while (currentIndex < this.partCount) {
                const partIndex = currentIndex++;
                const partName = this._partName(partIndex);

                let partFailed = false;
                try {
                    const isTerrain = this._isTerrainPart(partIndex);
                    const part = await parsePart(partName, isTerrain, !!(this.reloadParts && this.reloadParts.has(partName)));
                    this._ingestPart(part, partName, isTerrain, spatialGrid);
                    this.parts.push(partName);
                } catch (err) {
                    partFailed = true;
                    this.failedParts.push(partName);
                    console.warn(`[AnothermapoLoader] Warning: part ${partName} skipped:`, err);
                } finally {
                    this.loadedCount++;
                    const pct = 15 + ((this.loadedCount / this.totalParts) * 75);
                    report(pct, `Loaded ${this.loadedCount}/${this.totalParts} map parts...`, { partName, partFailed });
                }
                // Yield briefly to keep main thread responsive
                await new Promise((r) => setTimeout(r, 0));
            }
        };

        const workers = [];
        for (let w = 0; w < (pool ? pool.size * 2 : this.batchSize); w++) {   // two parts queued per worker keeps each busy
            workers.push(loadPartWorker());
        }
        try { await Promise.all(workers); } finally { if (pool) pool.close(); }

        report(90, 'Building map tiles...');
        await this._buildTileMeshes((built, total) => {
            report(90 + ((built / total) * 7), `Building map tiles ${built}/${total}...`);
        });

        report(97, `Loading ${this.texturePromises.length} map textures...`);
        await Promise.all(this.texturePromises);

        const terrainFiller = this._buildTerrainFiller();
        if (terrainFiller) {
            this.mapRoot.add(terrainFiller);
        }

        if (scene) {
            scene.add(this.mapRoot);
        }
        this.isLoaded = true;

        if (this.failedParts.length > 0 || this.textureFailures.length > 0) {
            console.warn(
                `[AnothermapoLoader] Map loaded with ${this.failedParts.length} failed parts and ${this.textureFailures.length} failed textures.`,
                this.failedParts,
                this.textureFailures
            );
        }

        report(100, `Map ready! ${this.parts.length}/${this.totalParts} parts loaded (${this.obstacleCount} colliders registered).`);
        this._treeKeys.clear();

        return {
            isLoaded: true,
            mapRoot: this.mapRoot,
            parts: this.parts,
            tiles: this.tiles,
            failedParts: this.failedParts,
            textureFailures: this.textureFailures,
            loadedPartsCount: this.parts.length,
            loadedCount: this.loadedCount,
            obstacleCount: this.obstacleCount,
            totalTriangles: this.totalTriangles,
            treeInstances: this.treeInstances,
            editBlocks: this.editBlocks
        };
    }

    /**
     * The OSM2World export has a few genuine holes where no surface was generated. Fill them with a
     * ground sheet just below the terrain that uses the terrain's own batch material, colour and
     * world-scale texture mapping (vt = source x, -source z), so wherever it overlaps the terrain it
     * renders identical pixels and never shows as a separate, stretched texture.
     */
    _buildTerrainFiller() {
        const tb = this.terrainBounds;
        const terrainInfo = this.materialInfoCache.get('TERRAIN_DEFAULT_0|T');
        if (!terrainInfo || !Number.isFinite(tb.minX) || !Number.isFinite(tb.minZ)) return null;

        // On the real ground (terrain.js) the sheet follows the ground's drawn grid, FILLER_DROP below it, so it fills a
        // hole without ever coming up through a road (a flat sheet at y = -0.05 covered every road lower than that)
        const t = this.terrain && this.terrain.levels && this.terrain.levels.length ? this.terrain : null;
        const PL = t ? t.plInfo() : null;
        const FILLER_DROP = 0.3;
        const quads = [];   // [x0, z0, x1, z1] grid cells (each its own 2 triangles, split as terrain.js splits them)
        if (PL) {
            const F = PL.fine, sc = PL.coarse.s;
            const gx0 = Math.floor(tb.minX / sc) * sc, gz0 = Math.floor(tb.minZ / sc) * sc;
            for (let x = gx0; x < tb.maxX; x += sc) for (let z = gz0; z < tb.maxZ; z += sc) {
                if (F && x >= F.x0 && x + sc <= F.x1 && z >= F.z0 && z + sc <= F.z1) continue;
                quads.push([x, z, x + sc, z + sc]);
            }
            if (F) for (let x = F.x0; x < F.x1; x += F.s) for (let z = F.z0; z < F.z1; z += F.s) quads.push([x, z, x + F.s, z + F.s]);
        } else quads.push([tb.minX, tb.minZ, tb.maxX, tb.maxZ]);
        const nq = quads.length;
        const pos = new Float32Array(nq * 12);
        const nrm = new Int16Array(nq * 12);
        const uv = new Float32Array(nq * 8);
        const col = new Uint16Array(nq * 12);
        const index = new Uint32Array(nq * 6);
        const hAt = (x, z) => (t ? t.heightAt(x, z) - FILLER_DROP : -0.05);
        quads.forEach(([x0, z0, x1, z1], q) => {
            // corners (x0, z0), (x0, z1), (x1, z1), (x1, z0); split along (x0, z0)-(x1, z1) like the ground's cells
            const cs = [[x0, z0], [x0, z1], [x1, z1], [x1, z0]];
            for (let i = 0; i < 4; i++) {
                const [x, z] = cs[i], k = q * 4 + i;
                pos[k * 3] = x;
                pos[k * 3 + 1] = hAt(x, z);
                pos[k * 3 + 2] = z;
                nrm[k * 3 + 1] = 32767;
                uv[k * 2] = x - this.offset.x;
                uv[k * 2 + 1] = -(z - this.offset.z);
                col[k * 3] = terrainInfo.r;
                col[k * 3 + 1] = terrainInfo.g;
                col[k * 3 + 2] = terrainInfo.b;
            }
            // Counter-clockwise when seen from above so the face normal points up
            const b = q * 4;
            index.set([b, b + 1, b + 2, b, b + 2, b + 3], q * 6);
        });

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geometry.setAttribute('normal', new THREE.BufferAttribute(nrm, 3, true));
        geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        geometry.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
        geometry.setIndex(new THREE.BufferAttribute(index, 1));
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();

        const mesh = new THREE.Mesh(geometry, this.batchMaterials.get(terrainInfo.batchKey));
        mesh.name = 'anothermapo_terrain_filler';
        mesh.userData.isMapPart = true;
        mesh.userData.isTerrainFiller = true;
        mesh.frustumCulled = false;
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        return mesh;
    }

    /**
     * Hide tiles that are entirely beyond viewDistance (e.g. past the fog's far plane).
     * Tiles live at the world origin, so their geometry bounding spheres are already in world space.
     */
    updateVisibility(cameraPosition, viewDistance) {
        for (let i = 0, len = this.tiles.length; i < len; i++) {
            const tile = this.tiles[i];
            const sphere = tile.geometry.boundingSphere, at = tile.position;   // (streamed tiles sit at their own anchor)
            const dx = sphere.center.x + at.x - cameraPosition.x;
            const dy = sphere.center.y + at.y - cameraPosition.y;
            const dz = sphere.center.z + at.z - cameraPosition.z;
            tile.visible = Math.sqrt(dx * dx + dy * dy + dz * dz) - sphere.radius <= viewDistance;
        }
    }

    _getMaterialInfo(name, isTerrainPart) {
        const cacheKey = name + (isTerrainPart ? '|T' : '|M');
        const cached = this.materialInfoCache.get(cacheKey);
        if (cached) return cached;

        const mName = name.toUpperCase();
        const materialClass = classifyMapMaterial(mName, isTerrainPart);

        let color = new THREE.Color(0x888888);
        let map = null;
        let alphaMap = null;
        let transparent = false;
        let opacity = 1.0;
        if (this.materials) {
            const source = this.materials.create(name);
            if (source) {
                if (source.color) color = source.color.clone();
                map = source.map || null;
                alphaMap = source.alphaMap || null;
                transparent = !!source.transparent;
                opacity = source.opacity !== undefined ? source.opacity : 1.0;
            }
        }
        // OSM2World writes half of the surface colour into Ka and half into Kd (illum 2 adds them back together).
        // Three.js only reads Kd, so without this everything renders at half brightness and plaster walls go olive.
        // MTLLoader has already converted Kd from sRGB to linear, so go back to sRGB, double, restyle, and return.
        color.convertLinearToSRGB();
        color.r = Math.min(1, color.r * 2);
        color.g = Math.min(1, color.g * 2);
        color.b = Math.min(1, color.b * 2);
        restyleDefaultColor(color, map, mName, materialClass);
        color.convertSRGBToLinear();

        const surface = classifySurfaceLook(mName, materialClass);

        // Materials that only differ by Kd colour share one batch material; the colour moves into the vertex colour attribute
        const batchKey = [
            materialClass,
            surface,
            map ? map.uuid : '-',
            alphaMap ? alphaMap.uuid : '-',
            transparent ? 1 : 0,
            opacity
        ].join('|');

        if (!this.batchMaterials.has(batchKey)) {
            let batchMaterial;
            if (this.pbr) {
                const pbrMaps = map ? this._loadPbrSiblings(map) : null;
                const look = SURFACE_LOOKS[surface] || SURFACE_LOOKS.default;
                batchMaterial = new THREE.MeshStandardMaterial({
                    name: name,
                    color: 0xffffff,
                    vertexColors: true,
                    map,
                    alphaMap,
                    transparent,
                    opacity,
                    normalMap: pbrMaps ? pbrMaps.normalMap : null,
                    normalScale: new THREE.Vector2(look.normalScale, look.normalScale),
                    roughnessMap: pbrMaps ? pbrMaps.ormMap : null,
                    metalnessMap: pbrMaps ? pbrMaps.ormMap : null,
                    roughness: pbrMaps && pbrMaps.ormMap ? look.roughnessWithMap : look.roughness,
                    metalness: pbrMaps && pbrMaps.ormMap ? look.metalnessWithMap : look.metalness,
                    envMapIntensity: look.envMapIntensity
                });
            } else {
                batchMaterial = new THREE.MeshLambertMaterial({
                    name: name,
                    color: 0xffffff,
                    vertexColors: true,
                    map,
                    alphaMap,
                    transparent,
                    opacity
                });
            }
            if (batchMaterial.map) {
                batchMaterial.map.wrapS = THREE.RepeatWrapping;
                batchMaterial.map.wrapT = THREE.RepeatWrapping;
            }
            applyMapMaterialClass(batchMaterial, materialClass);
            batchMaterial.userData.batchKey = batchKey;
            // rain: wet roads and pavements with puddles, darker earth (wetGround.js)
            if (surface !== 'water' && ['ROAD', 'PAVEMENT', 'MARKING', 'TERRAIN', 'GROUND'].includes(materialClass)) {
                const asphalt = materialClass === 'ROAD' && /ASPHALT/.test(mName + (map && map.userData && map.userData.sourceUrl || '').toUpperCase());
                wetMaterial(batchMaterial, { puddles: materialClass === 'ROAD' || materialClass === 'PAVEMENT', worn: asphalt ? 'road' : null });
            }
            // Tags for GrassSystem: hard ground surfaces clear grass, natural ground keeps it
            const texUrl = map && map.userData ? (map.userData.sourceUrl || '') : '';
            batchMaterial.userData.grassBlocker = GRASS_BLOCKER_TEXTURES.test(texUrl) ||
                (!texUrl && GRASS_BLOCKER_NAMES.test(mName));
            batchMaterial.userData.grassFriendly = !batchMaterial.userData.grassBlocker &&
                (materialClass === 'TERRAIN' || materialClass === 'GROUND' || /Grass-2048|Ground003/.test(texUrl));
            this.batchMaterials.set(batchKey, batchMaterial);
        }

        const toUnorm16 = (v) => Math.max(0, Math.min(65535, Math.round(v * 65535)));
        const info = {
            skip: this.dropDashes && /road_marking_dash\.png$/i.test(map && map.userData ? map.userData.sourceUrl || '' : ''),
            batchKey,
            // Lift road markings slightly above the asphalt; terrain, grass, sidewalks and roads stay flush at y = 0
            lift: materialLift(name, isTerrainPart),
            r: toUnorm16(color.r),
            g: toUnorm16(color.g),
            b: toUnorm16(color.b)
        };
        this.materialInfoCache.set(cacheKey, info);
        return info;
    }

    /**
     * cc0textures ship <Name>_Color, <Name>_Normal and <Name>_ORM (occlusion / roughness / metalness) side by side.
     * Load the normal and ORM maps that belong to a colour map, sharing one texture per URL across every material.
     */
    _loadPbrSiblings(colorMap) {
        const url = colorMap && colorMap.userData ? colorMap.userData.sourceUrl : null;
        if (!url || !this._texLoader || !/_Color\.(png|jpe?g)$/i.test(url)) return null;
        const cached = this._pbrTextureCache.get(url);
        if (cached) return cached;

        const loadLinear = (siblingUrl) => {
            let settle;
            this.texturePromises.push(new Promise((r) => { settle = r; }));
            const tex = this._texLoader.load(
                siblingUrl,
                (t) => { this._downscaleTexture(t); settle(); },
                undefined,
                () => {
                    // A missing normal / ORM map just means the surface stays flat; never fail the map load for it
                    settle();
                }
            );
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
            tex.anisotropy = this.anisotropy;
            tex.colorSpace = THREE.NoColorSpace;
            return tex;
        };

        const result = {
            normalMap: loadLinear(url.replace(/_Color\.(png|jpe?g)$/i, '_Normal.jpg')),
            ormMap: loadLinear(url.replace(/_Color\.(png|jpe?g)$/i, '_ORM.jpg'))
        };
        this._pbrTextureCache.set(url, result);
        return result;
    }

    /**
     * Record one OSM2World tree billboard triangle. Every tree is two vertical quads that share a centre
     * (x, z), so the XZ centre of any of its triangles' bounding boxes identifies the tree.
     */
    _collectTreeTriangle(minX, maxX, minY, maxY, minZ, maxZ, isConifer) {
        const cx = (minX + maxX) * 0.5;
        const cz = (minZ + maxZ) * 0.5;
        const key = (Math.round(cx * 20) / 20) + ',' + (Math.round(cz * 20) / 20);
        let tree = this._treeKeys.get(key);
        if (!tree) {
            tree = { x: cx, y: minY, z: cz, h: maxY - minY, w: Math.max(maxX - minX, maxZ - minZ), type: isConifer ? 1 : 0 };
            this._treeKeys.set(key, tree);
            this.treeInstances.push(tree);
        } else {
            if (minY < tree.y) tree.y = minY;
            if (maxY - tree.y > tree.h) tree.h = maxY - tree.y;
            const w = Math.max(maxX - minX, maxZ - minZ);
            if (w > tree.w) tree.w = w;
        }
    }

    /**
     * TextureLoader.load, but the image is decoded off the main thread (createImageBitmap) and flipped / downscaled
     * there too: a 2048 px JPEG decoded on the page cost its first frame 50-100 ms, ~4 s over the map's textures.
     */
    _loadTex(fallback, url, onLoad, onProgress, onError, tex = null) {
        if (typeof createImageBitmap !== 'function' && !tex) return fallback.load(url, onLoad, onProgress, onError);
        tex = tex || new THREE.Texture();
        tex.flipY = false;   // flipped as it's decoded: an ImageBitmap ignores UNPACK_FLIP_Y
        const max = this.maxTextureSize;
        fetch(url)
            .then((r) => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.blob(); })
            // a few decodes at a time: a full-size decode is 16 MB before any downscale, and a hundred at once is a phone's whole budget
            .then((blob) => this._decodeSlot(() => createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
                .then((bmp) => {
                    if (!max || (bmp.width <= max && bmp.height <= max)) return bmp;
                    const k = max / Math.max(bmp.width, bmp.height);
                    return createImageBitmap(bmp, { resizeWidth: Math.max(1, Math.round(bmp.width * k)), resizeHeight: Math.max(1, Math.round(bmp.height * k)), resizeQuality: 'high' })
                        .finally(() => bmp.close());
                })
                .then((bmp) => {
                    tex.image = bmp;
                    tex.needsUpdate = true;
                    if (onLoad) onLoad(tex);
                    if (this.uploadTexture && tex.image === bmp) {
                        // once it's on the GPU the decoded copy is only dead weight
                        tex.onUpdate = () => { tex.onUpdate = null; bmp.close(); };
                        this.uploadTexture(tex);
                    }
                })))
            .catch((err) => { if (onError) onError(err); });
        return tex;
    }

    /**
     * The baked .ktx2 next to a texture (GPU-compressed, its own mipmaps, already flipped), into a Texture handed out
     * now (the materials take it before it has loaded) and made a compressed one when it arrives. Falls back to the original.
     */
    _loadKtx2(fallback, url, onLoad, onProgress, onError) {
        const tex = new THREE.Texture();
        tex.flipY = false;
        this.ktx2Loader.loadAsync(url.replace(/\.[^./]+$/, '.ktx2'))
            .then((ct) => {
                tex.isCompressedTexture = true;     // (what WebGLTextures checks to upload it compressed)
                tex.image = ct.image;
                tex.mipmaps = ct.mipmaps;
                tex.format = ct.format;
                tex.type = ct.type;
                tex.generateMipmaps = false;
                tex.minFilter = ct.mipmaps.length > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
                tex.needsUpdate = true;
                if (onLoad) onLoad(tex);
                if (this.uploadTexture) {
                    tex.onUpdate = () => { tex.onUpdate = null; tex.mipmaps = []; };   // on the GPU: drop the CPU copy
                    this.uploadTexture(tex);
                }
            }, (err) => {
                console.warn(`[AnothermapoLoader] ${url}: no usable .ktx2, loading the original`, err);
                this._loadTex(fallback, url, onLoad, onProgress, onError, tex);
            });
        return tex;
    }

    _decodeSlot(job) {
        const run = () => {
            this._decoding++;
            return job().finally(() => {
                this._decoding--;
                const next = this._decodeQueue.shift();
                if (next) next();
            });
        };
        if (this._decoding < 4) return run();
        return new Promise((resolve, reject) => this._decodeQueue.push(() => run().then(resolve, reject)));
    }

    _downscaleTexture(tex) {
        const max = this.maxTextureSize;
        const img = tex.image;
        if (!max || !img || !img.width || (img.width <= max && img.height <= max)) return;
        const scale = max / Math.max(img.width, img.height);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        tex.image = canvas;
        tex.needsUpdate = true;
    }

    /**
     * Take in one parsed part (mapPartParse.js): register its obstacle colliders, its trees and its editor blocks,
     * and add its triangles (already in world space, bucketed per tile and material) to the per-tile, per-batch-
     * material vertex buckets.
     */
    /**
     * Takes one parsed part in: its colliders into the grid, its trees, its triangles into the tile buckets.
     * target ({ tileBuckets: Map, colliders: [] }, mapStream.js) collects a streamed cell's own tiles and colliders
     * instead, so they can be built and dropped together.
     */
    _ingestPart(part, partName, isTerrainPart, spatialGrid, target = null) {
        if (part.terrainBounds && !target) {
            const tb = this.terrainBounds, pb = part.terrainBounds;
            tb.minX = Math.min(tb.minX, pb.minX); tb.maxX = Math.max(tb.maxX, pb.maxX);
            tb.minZ = Math.min(tb.minZ, pb.minZ); tb.maxZ = Math.max(tb.maxZ, pb.maxZ);
        }
        if (this.editBlocks && part.edit) for (const e of part.edit) this.editBlocks.push({ part: partName, ord: e.ord, name: e.name, box: e.box });

        // Obstacle colliders from each OBJ object's bounds
        if (!isTerrainPart && this.registerColliders && spatialGrid) {
            const ignoredMaterials = ANOTHERMAPO_CONFIG.COLLISION.IGNORED_MATERIALS;
            const minHeight = ANOTHERMAPO_CONFIG.COLLISION.MIN_OBSTACLE_HEIGHT;
            const minPlanar = ANOTHERMAPO_CONFIG.COLLISION.MIN_PLANAR_SIZE;
            const bl = part.blocks;
            for (let k = 0, n = part.blockTree.length; k < n; k++) {
                let minX = bl[k * 6], maxX = bl[k * 6 + 3], minZ = bl[k * 6 + 2], maxZ = bl[k * 6 + 5];
                const minY = bl[k * 6 + 1], maxY = bl[k * 6 + 4];
                const height = maxY - minY, width = maxX - minX, depth = maxZ - minZ;
                if (height < minHeight || (width < minPlanar && depth < minPlanar) || width > 60.0 || depth > 60.0) continue;
                const matName = part.blockMats[k];
                if (ignoredMaterials.some((m) => matName.includes(m))) continue;
                // OSM2World's trees aren't drawn (vegetation.js plants the real ones, with their own trunks)
                if (part.blockTree[k]) continue;
                const entry = this._registerWorldBoundsCollider(minX, minY, minZ, maxX, maxY, maxZ, height, spatialGrid, partName, null, !target);
                if (target && entry) target.colliders.push(entry);
            }
        }

        const tr = part.trees;
        if (!target) for (let k = 0; k < tr.length; k += 7) this._collectTreeTriangle(tr[k], tr[k + 1], tr[k + 2], tr[k + 3], tr[k + 4], tr[k + 5], tr[k + 6] === 1);
        const buckets = target ? target.tileBuckets : this.tileBuckets;

        const slotInfo = part.slotNames.map((name) => this._getMaterialInfo(name, isTerrainPart));
        const tilePrefix = isTerrainPart ? 'T' : 'M';
        for (const c of part.chunks) {
            const info = slotInfo[c.slot];
            if (info.skip) continue;
            const tileKey = tilePrefix + c.ix + ',' + c.iz;
            let tile = buckets.get(tileKey);
            if (!tile) {
                tile = { key: tileKey, ix: c.ix, iz: c.iz, isTerrain: isTerrainPart, batches: new Map() };
                buckets.set(tileKey, tile);
            }
            let batch = tile.batches.get(info.batchKey);
            if (!batch) {
                batch = { batchKey: info.batchKey, chunks: [], vertexCount: 0, indexCount: 0 };
                tile.batches.set(info.batchKey, batch);
            }
            const vertexCount = c.pos.length / 3;
            batch.chunks.push({ pos: c.pos, nrm: c.nrm, uv: c.uv, idx: c.idx, r: info.r, g: info.g, b: info.b, vertexCount });
            batch.vertexCount += vertexCount;
            batch.indexCount += c.idx.length;
        }
        this.totalTriangles += part.triangles;
    }

    async _buildTileMeshes(onTileBuilt) {
        const tiles = Array.from(this.tileBuckets.values());
        tiles.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
        // yield to the page every ~12 ms of work (yielding every 8 tiles waited out a whole frame each time: three
        // quarters of this phase was waiting)
        let slice = performance.now();
        for (let i = 0; i < tiles.length; i++) {
            const mesh = this._buildTileMesh(tiles[i]);
            // Release the source chunks as soon as the tile geometry owns the data (this array held them too, so
            // every part's chunks and every merged tile were in memory together at the end)
            this.tileBuckets.delete(tiles[i].key);
            tiles[i] = null;
            if (mesh) {
                this.mapRoot.add(mesh);
                this.tiles.push(mesh);
            }
            if (typeof onTileBuilt === 'function') {
                onTileBuilt(i + 1, tiles.length);
            }
            if (performance.now() - slice > 12) {
                await new Promise((r) => setTimeout(r, 0));
                slice = performance.now();
            }
        }
    }

    /**
     * One tile's triangles merged into a mesh. local: the vertices relative to the tile's centre and the mesh placed
     * there (mapStream.js's tiles, which can be 300 km out: float32 vertices that far hold only ~3 cm and visibly step as
     * the camera moves; three.js puts each mesh's position into the view in doubles). Bowling Green's stay in world
     * coordinates (grass.js reads their vertices).
     */
    _buildTileMesh(tile, local = false) {
        const batches = Array.from(tile.batches.values());
        batches.sort((a, b) => (a.batchKey < b.batchKey ? -1 : a.batchKey > b.batchKey ? 1 : 0));

        let vertexTotal = 0;
        let indexTotal = 0;
        for (let i = 0; i < batches.length; i++) {
            vertexTotal += batches[i].vertexCount;
            indexTotal += batches[i].indexCount;
        }
        if (indexTotal === 0) return null;

        const pos = new Float32Array(vertexTotal * 3);
        const nrm = new Int16Array(vertexTotal * 3);
        const uv = new Float32Array(vertexTotal * 2);
        const col = new Uint16Array(vertexTotal * 3);
        const idx = vertexTotal > 65535 ? new Uint32Array(indexTotal) : new Uint16Array(indexTotal);

        const geometry = new THREE.BufferGeometry();
        const materials = [];
        let vBase = 0;
        let iBase = 0;
        for (let b = 0; b < batches.length; b++) {
            const batch = batches[b];
            const groupStart = iBase;
            for (let c = 0; c < batch.chunks.length; c++) {
                const chunk = batch.chunks[c];
                pos.set(chunk.pos, vBase * 3);
                nrm.set(chunk.nrm, vBase * 3);
                uv.set(chunk.uv, vBase * 2);
                if (local) shiftUvs(uv, vBase * 2, chunk.vertexCount * 2);
                for (let v = 0; v < chunk.vertexCount; v++) {
                    const o = (vBase + v) * 3;
                    col[o] = chunk.r;
                    col[o + 1] = chunk.g;
                    col[o + 2] = chunk.b;
                }
                const chunkIdx = chunk.idx;
                for (let k = 0; k < chunkIdx.length; k++) {
                    idx[iBase + k] = chunkIdx[k] + vBase;
                }
                vBase += chunk.vertexCount;
                iBase += chunkIdx.length;
            }
            geometry.addGroup(groupStart, iBase - groupStart, materials.length);
            materials.push(this.batchMaterials.get(batch.batchKey));
        }

        geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geometry.setAttribute('normal', new THREE.BufferAttribute(nrm, 3, true));
        geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        geometry.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
        geometry.setIndex(new THREE.BufferAttribute(idx, 1));
        // bounds straight off the array (three's computeBounding* read it a vertex at a time: half of building a tile)
        let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
        for (let i = 0; i < pos.length; i += 3) {
            const x = pos[i], y = pos[i + 1], z = pos[i + 2];
            if (x < x0) x0 = x; if (x > x1) x1 = x;
            if (y < y0) y0 = y; if (y > y1) y1 = y;
            if (z < z0) z0 = z; if (z > z1) z1 = z;
        }
        geometry.boundingBox = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
        const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
        let r2 = 0;
        for (let i = 0; i < pos.length; i += 3) {
            const dx = pos[i] - cx, dy = pos[i + 1] - cy, dz = pos[i + 2] - cz, d = dx * dx + dy * dy + dz * dz;
            if (d > r2) r2 = d;
        }
        geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), Math.sqrt(r2));
        let anchor = null;
        if (local) {
            // (whole metres: the anchor itself is exact in the float32 the GPU gets)
            anchor = new THREE.Vector3(Math.round(cx), 0, Math.round(cz));
            for (let i = 0; i < pos.length; i += 3) { pos[i] -= anchor.x; pos[i + 2] -= anchor.z; }
            geometry.boundingBox.translate(new THREE.Vector3(-anchor.x, 0, -anchor.z));
            geometry.boundingSphere.center.sub(anchor);
        }

        const mesh = new THREE.Mesh(geometry, materials);
        if (anchor) mesh.position.copy(anchor);
        mesh.name = `${tile.isTerrain ? 'terrain' : 'map'}_tile_${tile.ix}_${tile.iz}`;
        mesh.userData.isMapPart = true;
        mesh.userData.isMapTile = true;
        mesh.userData.isTerrainTile = tile.isTerrain;
        mesh.frustumCulled = true;
        mesh.receiveShadow = true;
        // Ground strips only receive shadows; everything else (buildings, trees, poles) casts
        mesh.castShadow = !tile.isTerrain;
        if (this.freezeTransforms) {
            mesh.matrixAutoUpdate = false;
            mesh.updateMatrix();
        }
        return mesh;
    }

    /** Returns the grid entry (null when skipped); keep: false leaves it out of collisionMeshes (streamed colliders). */
    _registerWorldBoundsCollider(minX, minY, minZ, maxX, maxY, maxZ, height, spatialGrid, partName, meshRef = null, keep = true) {
        if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minZ) || !Number.isFinite(maxZ)) {
            return null;
        }

        const cx = (minX + maxX) * 0.5;
        const cz = (minZ + maxZ) * 0.5;

        // Keep player & Civic spawn driveway and origin clear of overhanging roof/tree AABBs
        const spawnP = ANOTHERMAPO_CONFIG.SPAWN.PLAYER_START;
        const civicP = ANOTHERMAPO_CONFIG.SPAWN.CIVIC_START;
        if (Math.hypot(cx - spawnP.x, cz - spawnP.z) < 16.0) return null;
        if (Math.hypot(cx - civicP.x, cz - civicP.z) < 22.0) return null;
        if (Math.abs(cx) < 15.0 && Math.abs(cz) < 15.0) return null;

        if (this.roadNetwork && typeof this.roadNetwork.isNearRoad === 'function') {
            if (this.roadNetwork.isNearRoad(cx, cz, 6.0)) return null;
            // A box round a slanted or overhanging building can reach across the street: cars hit it out of nowhere
            // shortcut: drops the whole collider (you can drive into those ~70 buildings), fit a rotated box if that matters
            if (typeof this.roadNetwork.crossesBox === 'function' && this.roadNetwork.crossesBox(minX - 1, minZ - 1, maxX + 1, maxZ + 1)) return null;
        }

        const worldBox = new THREE.Box3(
            new THREE.Vector3(minX, minY, minZ),
            new THREE.Vector3(maxX, maxY, maxZ)
        );

        const obstacleId = `building_${partName}_${++this.obstacleCount}`;
        const userData = {
            type: 'building',
            isBuilding: true,
            height,
            worldBox,
            partName,
            mesh: meshRef
        };

        if (meshRef) {
            meshRef.userData.worldBox = worldBox;
            meshRef.userData.height = height;
            meshRef.userData.isBuilding = true;
        }

        if (keep && Array.isArray(this.collisionMeshes)) {
            this.collisionMeshes.push(meshRef || { userData });
        }

        if (typeof spatialGrid.insertStatic === 'function') {
            return spatialGrid.insertStatic(obstacleId, worldBox, userData);
        }
        return null;
    }
}


export class OSMRoadNetwork {
    constructor(config = {}) {
        this.laneWidth = config.laneWidth || 3.6;
        this.shoulderWidth = config.shoulderWidth || 0.4;
        this.waypointStep = config.waypointStep || 2.5;
        this.halfRoadWidth = this.laneWidth + this.shoulderWidth;

        this.lanes = [];
        this.lanesById = new Map();
        this.waypoints = [];
        this.segments = [];
        this.nodes = new Map();

        // Spatial index over waypoints for nearest/spawn lookups on the city-wide network
        this._wpCell = 32;
        this._wpGrid = new Map();

        if (config.cityNav && config.cityNav.roads && config.cityNav.roads.length > 0) {
            this.waypointStep = config.waypointStep || 10.0;
            this.cityNav = config.cityNav;
            this._buildNetworkFromCityNav(config.cityNav);
        } else {
            this._buildNetworkFromOSM();
        }
        this._indexWaypoints();
    }

    /**
     * Builds traffic lanes for every street on the map from the baked city navigation graph.
     * Two-way streets get one lane per direction in the right-hand half; one-way streets drive
     * in their rightmost lane. Lanes link to every lane leaving their end junction (U-turns only
     * at dead ends), so cars can wander the whole city.
     */
    _buildNetworkFromCityNav(nav) {
        const maxStep = this.waypointStep;
        const lanesFrom = new Map();

        const makeLane = (id, road, startNode, endNode) => {
            const lane = {
                id,
                roadId: `road_${road.id}`,
                name: '',
                speedLimit: road.speedLimit,
                spawnWeight: road.spawnWeight,
                waypoints: [],
                nextLanes: [],
                prevLanes: [],
                length: 0,
                startNode,
                endNode,
                endX: nav.roadNodeX[endNode],
                endZ: nav.roadNodeZ[endNode],
                endDegree: nav.roadNodeDegree[endNode],
                startDegree: nav.roadNodeDegree[startNode],
                roadIndex: road.id,
                oneway: road.oneway,
                halfWidth: road.halfWidth,
                offset: 0 // distance of the lane centre right of the street centreline
            };
            if (!lanesFrom.has(startNode)) lanesFrom.set(startNode, []);
            lanesFrom.get(startNode).push(lane);
            return lane;
        };

        // Offset a polyline to the right of its direction of travel (mitred joins), resampled to <= maxStep
        const buildWaypoints = (lane, pts, reverse, offset) => {
            const n = pts.length / 2;
            const px = (i) => pts[(reverse ? n - 1 - i : i) * 2];
            const pz = (i) => pts[(reverse ? n - 1 - i : i) * 2 + 1];
            const off = [];
            for (let i = 0; i < n; i++) {
                let r1x = 0, r1z = 0, r2x = 0, r2z = 0;
                if (i > 0) {
                    const L = Math.hypot(px(i) - px(i - 1), pz(i) - pz(i - 1)) || 1;
                    // Right of travel direction u is (-uz, ux)
                    r1x = -(pz(i) - pz(i - 1)) / L;
                    r1z = (px(i) - px(i - 1)) / L;
                }
                if (i < n - 1) {
                    const L = Math.hypot(px(i + 1) - px(i), pz(i + 1) - pz(i)) || 1;
                    r2x = -(pz(i + 1) - pz(i)) / L;
                    r2z = (px(i + 1) - px(i)) / L;
                }
                if (i === 0) { r1x = r2x; r1z = r2z; }
                if (i === n - 1) { r2x = r1x; r2z = r1z; }
                let mx = r1x + r2x, mz = r1z + r2z;
                const ml = Math.hypot(mx, mz) || 1;
                mx /= ml; mz /= ml;
                const cosA = Math.max(0.5, mx * r1x + mz * r1z);
                off.push(px(i) + (mx * offset) / cosA, pz(i) + (mz * offset) / cosA);
            }
            const wps = lane.waypoints;
            for (let i = 0; i < n - 1; i++) {
                const ax = off[i * 2], az = off[i * 2 + 1], bx = off[i * 2 + 2], bz = off[i * 2 + 3];
                const dx = bx - ax, dz = bz - az;
                const segLen = Math.hypot(dx, dz);
                if (segLen < 0.05) continue;
                const yaw = Math.atan2(-dx, -dz);
                const steps = Math.max(1, Math.ceil(segLen / maxStep));
                for (let s = (wps.length === 0 ? 0 : 1); s <= steps; s++) {
                    const t = s / steps;
                    const wp = {
                        x: ax + dx * t,
                        z: az + dz * t,
                        yaw,
                        laneId: lane.id,
                        index: wps.length,
                        speedLimit: lane.speedLimit
                    };
                    wps.push(wp);
                    this.waypoints.push(wp);
                }
                lane.length += segLen;
            }
        };

        for (const road of nav.roads) {
            if (road.pts.length < 4) continue;
            const lanesPerDir = road.oneway ? Math.max(1, road.lanes) : Math.max(1, Math.floor(road.lanes / 2));
            const laneWidth = road.oneway ? (road.halfWidth * 2) / lanesPerDir : road.halfWidth / lanesPerDir;
            const offset = road.oneway ? road.halfWidth - laneWidth * 0.5 : Math.max(1.2, road.halfWidth - laneWidth * 0.5);

            const fwd = makeLane(`lane_fwd_${road.id}`, road, road.a, road.b);
            fwd.offset = offset;
            buildWaypoints(fwd, road.pts, false, offset);
            const created = [fwd];
            if (!road.oneway) {
                const rev = makeLane(`lane_rev_${road.id}`, road, road.b, road.a);
                rev.offset = offset;
                buildWaypoints(rev, road.pts, true, offset);
                created.push(rev);
            }
            for (const lane of created) {
                if (lane.waypoints.length < 2) continue;
                this.lanes.push(lane);
                this.lanesById.set(lane.id, lane);
            }
            for (let i = 0; i + 3 < road.pts.length; i += 2) {
                const p0 = { x: road.pts[i], z: road.pts[i + 1] };
                const p1 = { x: road.pts[i + 2], z: road.pts[i + 3] };
                this.segments.push({
                    roadId: `road_${road.id}`,
                    p0, p1,
                    halfWidth: road.halfWidth,
                    minX: Math.min(p0.x, p1.x),
                    maxX: Math.max(p0.x, p1.x),
                    minZ: Math.min(p0.z, p1.z),
                    maxZ: Math.max(p0.z, p1.z)
                });
            }
        }

        for (const lane of this.lanes) {
            const outs = (lanesFrom.get(lane.endNode) || []).filter((l) => this.lanesById.has(l.id));
            const nonUturn = outs.filter((l) => l.roadId !== lane.roadId);
            const chosen = nonUturn.length > 0 ? nonUturn : outs;
            for (const next of chosen) {
                lane.nextLanes.push(next.id);
                next.prevLanes.push(lane.id);
            }
        }
    }

    _indexWaypoints() {
        const c = this._wpCell;
        this._wpGrid.clear();
        for (let i = 0; i < this.waypoints.length; i++) {
            const wp = this.waypoints[i];
            const k = Math.floor(wp.x / c) * 73856093 + Math.floor(wp.z / c);
            let arr = this._wpGrid.get(k);
            if (!arr) {
                arr = [];
                this._wpGrid.set(k, arr);
            }
            arr.push(wp);
        }
    }

    /** Visits waypoints in grid cells overlapping the square of half-size r around (x, z). */
    _forEachWaypointNear(x, z, r, fn) {
        const c = this._wpCell;
        const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c);
        const z0 = Math.floor((z - r) / c), z1 = Math.floor((z + r) / c);
        for (let cx = x0; cx <= x1; cx++) {
            for (let cz = z0; cz <= z1; cz++) {
                const arr = this._wpGrid.get(cx * 73856093 + cz);
                if (!arr) continue;
                for (let i = 0; i < arr.length; i++) fn(arr[i]);
            }
        }
    }

    /**
     * Traffic spawn points on lanes in a ring around (cx, cz), weighted towards busier streets,
     * at least minSpacing apart from each other and from any position in `avoid`. `accept(wp)`
     * can veto candidates (e.g. ones in plain view of the camera).
     */
    getSpawnPointsNear(cx, cz, minR, maxR, count, minSpacing = 12.0, avoid = null, accept = null) {
        const cands = [];
        let totalW = 0;
        const min2 = minR * minR, max2 = maxR * maxR;
        this._forEachWaypointNear(cx, cz, maxR, (wp) => {
            const dx = wp.x - cx, dz = wp.z - cz;
            const d = dx * dx + dz * dz;
            if (d < min2 || d > max2) return;
            const lane = this.lanesById.get(wp.laneId);
            if (!lane || wp.index < 1 || wp.index >= lane.waypoints.length - 2) return;
            if (accept && !accept(wp)) return;
            const w = lane.spawnWeight || 1;
            totalW += w;
            cands.push(wp, w);
        });
        const spawns = [];
        if (cands.length === 0) return spawns;
        const sp2 = minSpacing * minSpacing;
        const tooClose = (x, z, list) => {
            if (!list) return false;
            for (let i = 0; i < list.length; i++) {
                const p = list[i].position || list[i];
                const dx = p.x - x, dz = p.z - z;
                if (dx * dx + dz * dz < sp2) return true;
            }
            return false;
        };
        for (let attempt = 0; attempt < count * 12 && spawns.length < count; attempt++) {
            let r = Math.random() * totalW;
            let wp = cands[0];
            for (let i = 0; i < cands.length; i += 2) {
                r -= cands[i + 1];
                if (r <= 0) {
                    wp = cands[i];
                    break;
                }
            }
            if (tooClose(wp.x, wp.z, spawns) || tooClose(wp.x, wp.z, avoid)) continue;
            spawns.push({ x: wp.x, z: wp.z, yaw: wp.yaw, laneId: wp.laneId, index: wp.index });
        }
        return spawns;
    }

    _buildNetworkFromOSM() {
        let laneIdCounter = 0;
        const halfLane = this.laneWidth * 0.5;

        for (const road of OSM_NEIGHBORHOOD_ROADS) {
            const pts = road.nodes;
            if (pts.length < 2) continue;

            for (const pt of pts) {
                if (!this.nodes.has(pt.id)) {
                    this.nodes.set(pt.id, { id: pt.id, x: pt.x, z: pt.z, degree: 0, isIntersection: false });
                }
                const nodeObj = this.nodes.get(pt.id);
                nodeObj.degree++;
                if (nodeObj.degree >= 2) nodeObj.isIntersection = true;
            }

            const fwdLaneId = `lane_fwd_${road.id}_${laneIdCounter++}`;
            const revLaneId = `lane_rev_${road.id}_${laneIdCounter++}`;

            const fwdLane = {
                id: fwdLaneId,
                roadId: road.id,
                name: road.name,
                speedLimit: road.speedLimit,
                waypoints: [],
                nextLanes: [],
                prevLanes: [],
                length: 0
            };

            const revLane = {
                id: revLaneId,
                roadId: road.id,
                name: road.name,
                speedLimit: road.speedLimit,
                waypoints: [],
                nextLanes: [],
                prevLanes: [],
                length: 0
            };

            for (let i = 0; i < pts.length - 1; i++) {
                const p0 = pts[i];
                const p1 = pts[i + 1];

                const dx = p1.x - p0.x;
                const dz = p1.z - p0.z;
                const segLen = Math.hypot(dx, dz);
                if (segLen < 0.1) continue;

                const ux = dx / segLen;
                const uz = dz / segLen;
                const nx = -uz;
                const nz = ux;

                this.segments.push({
                    roadId: road.id,
                    p0, p1,
                    ux, uz, nx, nz,
                    len: segLen,
                    minX: Math.min(p0.x, p1.x),
                    maxX: Math.max(p0.x, p1.x),
                    minZ: Math.min(p0.z, p1.z),
                    maxZ: Math.max(p0.z, p1.z)
                });

                const fwdYaw = Math.atan2(-ux, -uz);
                const revYaw = Math.atan2(ux, uz);

                const steps = Math.max(1, Math.ceil(segLen / this.waypointStep));
                for (let s = 0; s <= steps; s++) {
                    const t = s / steps;
                    const cx = p0.x + t * dx;
                    const cz = p0.z + t * dz;

                    const fwdWp = {
                        x: cx + nx * halfLane,
                        z: cz + nz * halfLane,
                        yaw: fwdYaw,
                        laneId: fwdLane.id,
                        index: fwdLane.waypoints.length,
                        speedLimit: road.speedLimit
                    };
                    fwdLane.waypoints.push(fwdWp);
                    this.waypoints.push(fwdWp);

                    const revWp = {
                        x: cx - nx * halfLane,
                        z: cz - nz * halfLane,
                        yaw: revYaw,
                        laneId: revLane.id,
                        index: 0,
                        speedLimit: road.speedLimit
                    };
                    revLane.waypoints.unshift(revWp);
                    this.waypoints.push(revWp);
                }
            }

            for (let idx = 0; idx < revLane.waypoints.length; idx++) {
                revLane.waypoints[idx].index = idx;
            }

            this.lanes.push(fwdLane);
            this.lanes.push(revLane);
            this.lanesById.set(fwdLane.id, fwdLane);
            this.lanesById.set(revLane.id, revLane);
        }

        this._connectIntersections();
    }

    _connectIntersections() {
        for (const laneIn of this.lanes) {
            if (laneIn.waypoints.length === 0) continue;
            const endWp = laneIn.waypoints[laneIn.waypoints.length - 1];

            for (const laneOut of this.lanes) {
                if (laneOut.id === laneIn.id || laneOut.roadId === laneIn.roadId) continue;
                if (laneOut.waypoints.length === 0) continue;
                const startWp = laneOut.waypoints[0];

                const dist = Math.hypot(startWp.x - endWp.x, startWp.z - endWp.z);
                if (dist < 15.0) {
                    laneIn.nextLanes.push(laneOut.id);
                    laneOut.prevLanes.push(laneIn.id);
                }
            }

            // Fallback: if a lane ends at an outer map boundary (cul-de-sac), connect to its reverse lane
            if (laneIn.nextLanes.length === 0) {
                for (const laneOut of this.lanes) {
                    if (laneOut.id !== laneIn.id && laneOut.roadId === laneIn.roadId) {
                        laneIn.nextLanes.push(laneOut.id);
                        laneOut.prevLanes.push(laneIn.id);
                    }
                }
            }
        }
    }

    /**
     * The segments whose bounds come within the box (x/z), from a grid over them built on first use (rebuilt if
     * segments were added since): the map's thousands of colliders each asked about every road in town.
     */
    _segmentsNear(minX, minZ, maxX, maxZ) {
        const C = 64;
        if (!this._segGrid || this._segGridN !== this.segments.length) {
            this._segGrid = new Map();
            this._segGridN = this.segments.length;
            for (const seg of this.segments) {
                for (let ix = Math.floor(seg.minX / C); ix <= Math.floor(seg.maxX / C); ix++) {
                    for (let iz = Math.floor(seg.minZ / C); iz <= Math.floor(seg.maxZ / C); iz++) {
                        const k = ix * 100003 + iz;
                        let l = this._segGrid.get(k);
                        if (!l) this._segGrid.set(k, (l = []));
                        l.push(seg);
                    }
                }
            }
            this._segStamp = 0;
        }
        const stamp = ++this._segStamp, out = this._segOut || (this._segOut = []);
        out.length = 0;
        for (let ix = Math.floor(minX / C); ix <= Math.floor(maxX / C); ix++) {
            for (let iz = Math.floor(minZ / C); iz <= Math.floor(maxZ / C); iz++) {
                const l = this._segGrid.get(ix * 100003 + iz);
                if (l) for (const seg of l) if (seg._near !== stamp) { seg._near = stamp; out.push(seg); }
            }
        }
        return out;
    }

    /** Whether any road centreline runs through the box (x/z). */
    crossesBox(minX, minZ, maxX, maxZ) {
        const near = this._segmentsNear(minX, minZ, maxX, maxZ);
        for (let i = 0; i < near.length; i++) {
            const seg = near[i];
            if (seg.maxX < minX || seg.minX > maxX || seg.maxZ < minZ || seg.minZ > maxZ) continue;
            // Clip the segment to the box (slab test)
            const ax = seg.p0.x, az = seg.p0.z;
            const dx = seg.p1.x - ax, dz = seg.p1.z - az;
            let t0 = 0, t1 = 1;
            for (const [d, a, lo, hi] of [[dx, ax, minX, maxX], [dz, az, minZ, maxZ]]) {
                if (Math.abs(d) < 1e-9) { if (a < lo || a > hi) { t0 = 2; break; } continue; }
                let u0 = (lo - a) / d, u1 = (hi - a) / d;
                if (u0 > u1) [u0, u1] = [u1, u0];
                t0 = Math.max(t0, u0);
                t1 = Math.min(t1, u1);
            }
            if (t0 <= t1) return true;
        }
        return false;
    }

    isNearRoad(x, z, clearance = 5.0) {
        const threshold = this.halfRoadWidth + clearance;
        const thresholdSq = threshold * threshold;

        const near = this._segmentsNear(x - threshold, z - threshold, x + threshold, z + threshold);
        for (let i = 0; i < near.length; i++) {
            const seg = near[i];
            if (x < seg.minX - threshold || x > seg.maxX + threshold ||
                z < seg.minZ - threshold || z > seg.maxZ + threshold) {
                continue;
            }

            const ax = seg.p0.x;
            const az = seg.p0.z;
            const bx = seg.p1.x;
            const bz = seg.p1.z;

            const dx = bx - ax;
            const dz = bz - az;
            const segLenSq = dx * dx + dz * dz;
            if (segLenSq === 0) continue;

            let t = ((x - ax) * dx + (z - az) * dz) / segLenSq;
            t = Math.max(0, Math.min(1, t));

            const projX = ax + t * dx;
            const projZ = az + t * dz;

            const dSq = (x - projX) * (x - projX) + (z - projZ) * (z - projZ);
            if (dSq <= thresholdSq) return true;
        }

        return false;
    }

    getNearestWaypoint(x, z) {
        let nearest = null;
        let minDistSq = Infinity;
        const visit = (wp) => {
            const dx = wp.x - x;
            const dz = wp.z - z;
            const dSq = dx * dx + dz * dz;
            if (dSq < minDistSq) {
                minDistSq = dSq;
                nearest = wp;
            }
        };

        // Grow the search square until the best hit is provably the closest
        for (let r = this._wpCell; r <= 1024 && (!nearest || Math.sqrt(minDistSq) > r); r *= 2) {
            this._forEachWaypointNear(x, z, r, visit);
        }
        if (!nearest) {
            for (let i = 0; i < this.waypoints.length; i++) visit(this.waypoints[i]);
        }

        if (!nearest) {
            return { x: -120.1, z: 78.5, yaw: 0, laneId: '', index: 0, distance: 0 };
        }

        return {
            x: nearest.x,
            z: nearest.z,
            yaw: nearest.yaw,
            laneId: nearest.laneId,
            index: nearest.index,
            distance: Math.sqrt(minDistSq)
        };
    }

    getLookaheadWaypoint(laneId, currentIndex, lookaheadDist = 8.0) {
        let lane = this.lanesById.get(laneId);
        if (!lane || lane.waypoints.length === 0) {
            return this.getNearestWaypoint(0, 0);
        }

        let currIdx = Math.max(0, Math.min(lane.waypoints.length - 1, currentIndex));
        let accumulated = 0;
        let safety = 0;

        while (accumulated < lookaheadDist && safety++ < 40) {
            if (currIdx + 1 < lane.waypoints.length) {
                const p1 = lane.waypoints[currIdx];
                const p2 = lane.waypoints[currIdx + 1];
                const segDist = Math.hypot(p2.x - p1.x, p2.z - p1.z);

                if (accumulated + segDist >= lookaheadDist) {
                    const alpha = (lookaheadDist - accumulated) / (segDist || 1);
                    return {
                        x: p1.x + alpha * (p2.x - p1.x),
                        z: p1.z + alpha * (p2.z - p1.z),
                        yaw: p2.yaw,
                        laneId: lane.id,
                        index: currIdx + 1
                    };
                }
                accumulated += segDist;
                currIdx++;
            } else {
                if (lane.nextLanes && lane.nextLanes.length > 0) {
                    const nextLane = this.lanesById.get(lane.nextLanes[0]);
                    if (nextLane && nextLane.waypoints.length > 0) {
                        lane = nextLane;
                        currIdx = 0;
                        continue;
                    }
                }
                const lastWp = lane.waypoints[lane.waypoints.length - 1];
                return { x: lastWp.x, z: lastWp.z, yaw: lastWp.yaw, laneId: lane.id, index: currIdx };
            }
        }

        const wp = lane.waypoints[currIdx];
        return { x: wp.x, z: wp.z, yaw: wp.yaw, laneId: lane.id, index: currIdx };
    }

    getSpawnPoints(count = 50, minSpacing = 12.0) {
        const spawns = [];
        const minSpacingSq = minSpacing * minSpacing;

        const candidates = [];
        for (const lane of this.lanes) {
            const start = Math.min(2, Math.floor(lane.waypoints.length * 0.1));
            const end = Math.max(start + 1, Math.floor(lane.waypoints.length * 0.9));
            for (let i = start; i < end; i++) {
                candidates.push(lane.waypoints[i]);
            }
        }

        const stride = 5;
        for (let iter = 0; iter < candidates.length * 2 && spawns.length < count; iter++) {
            const idx = (iter * stride) % candidates.length;
            const cand = candidates[idx];

            let tooClose = false;
            for (let s = 0; s < spawns.length; s++) {
                const sp = spawns[s];
                const dSq = (cand.x - sp.x) * (cand.x - sp.x) + (cand.z - sp.z) * (cand.z - sp.z);
                if (dSq < minSpacingSq) {
                    tooClose = true;
                    break;
                }
            }

            if (!tooClose) {
                spawns.push({
                    x: cand.x,
                    z: cand.z,
                    yaw: cand.yaw,
                    laneId: cand.laneId,
                    index: cand.index
                });
            }
        }

        return spawns;
    }

    getAllLanes() {
        return this.lanes;
    }

    getLane(laneId) {
        return this.lanesById.get(laneId) || null;
    }

    init(scene, threeInstance = THREE) {
        return this;
    }
}
