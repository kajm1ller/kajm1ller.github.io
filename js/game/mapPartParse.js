/**
 * js/game/mapPartParse.js
 *
 * One /mapfinal OBJ part turned into what AnothermapoLoader needs, with no three.js and no game state, so the same
 * code runs in the browser's worker pool (mapPartWorker.js), on the page as a fallback, and in server.js, which
 * bakes every part into the binary form below once (.cache/mapfinal-bin) so a load reads arrays instead of text.
 *
 * parseMapPart(text, opts) -> part:
 *   slotNames          the part's usemtl names; chunk.slot indexes them
 *   chunks             [{ ix, iz, slot, pos: Float32Array, nrm: Int16Array, uv: Float32Array, idx: Uint32Array }]:
 *                      the triangles of one material in one world tile, corners de-duplicated (as the loader built them)
 *   trees              Float64Array, 7 per tree billboard triangle: minX, maxX, minY, maxY, minZ, maxZ, conifer (0 / 1)
 *   blocks             Float64Array, 6 per OBJ object block (non-terrain parts): minX, minY, minZ, maxX, maxY, maxZ;
 *                      blockMats[i] its first material (upper case), blockTree[i] 1 for an OSM2World 'Tree' object
 *   edit               map editor blocks [{ ord, name, box }] (only with opts.edit)
 *   terrainBounds      { minX, maxX, minZ, maxZ } of a terrain part's vertices, else null
 *   triangles          triangles kept as surface geometry
 *
 * With opts.terrain (terrain.js Terrain) the flat OSM2World map is put on the real ground: ground-like objects
 * (DRAPE_GROUPS, and everything in the terrain parts) are draped, each vertex raised by the ground under it, their big
 * triangles split where the ground bends (an edge is split by its own two ends only, so neighbours agree and nothing
 * cracks) and their up-facing normals turned to the slope; every other object (buildings, poles, lamps, benches...)
 * is raised whole onto the lowest ground under its base, so its walls stay plumb.
 */

/** OSM2World object groups ('g' lines) that lie on the ground and follow it vertex by vertex. */
export const DRAPE_GROUPS = new Set(['', 'SurfaceArea', 'Road', 'RoadJunction', 'RoadConnector', 'RoadArea', 'RoadCrossingAtConnector', 'SurfaceParking',
    'Water', 'Waterway', 'Forest', 'Rail', 'Green', 'Fairway', 'Tee', 'Bunker', 'SoccerPitch', 'TennisPitch', 'BeachVolleyballPitch', 'Taxiway', 'Runway',
    'Hedge', 'PoleFence', 'ChainLinkFence', 'Wall', 'RetainingWall', 'Guardrail', 'PowerLine', 'PowerMinorLine', 'Cliff', 'TreeRow', 'DenseShrubbery',
    'PhotovoltaicPlant', 'BicycleStandsArea', 'InvisibleEleArea', 'InvisibleEleNode', 'InvisibleEleWaySegment', 'ChainRow']);
// (the town is where you walk and drive: tight there; the farmland round it only needs its shape. Each 4 m of DEM detail
// costs triangles: these keep the map's ~0.3 M ground triangles to ~1.5 M)
const DRAPE_TOL_FINE = 0.25;      // m: an edge in town is split when the ground strays this far from the straight line along it
const DRAPE_TOL = 1.0;            // m: ...and outside it
const DRAPE_MAX_FINE = 28;        // m: ...or when it's longer than this in town (the terrain's fine level)
const DRAPE_MAX = 128;            // m: ...and this outside it
const DRAPE_MIN = 4;              // m: never split shorter than this
// Roads, car parks and paved / grassed areas carry things laid on them (road markings, kerbs, sidewalks, grass, cars'
// wheels), which sit at terrain.js heights: in town they follow the ground much more closely than the open ground does
// Objects the game draws itself: powerLines.js the poles and wires, streetLamps.js the lamps, landmarks.js the wind turbines (they turn)
export const DROP_GROUPS = new Set(['Powerpole', 'PowerMinorLine', 'PowerLine', 'StreetLamp', 'WindTurbine']);
/** The groups that are the road itself (laid on a graded road's surface, terrain.js roadDeckAt). */
const ROAD_GROUPS = new Set(['Road', 'RoadJunction', 'RoadConnector', 'RoadArea', 'RoadCrossingAtConnector']);
const ROAD_VERGE = 6;   // m: terrain.js ROAD_VERGE (how far past a graded road's edge the ground eases to meet it)
export const DRAPE_TIGHT = new Set(['Road', 'RoadJunction', 'RoadConnector', 'RoadArea', 'RoadCrossingAtConnector', 'SurfaceParking', 'SurfaceArea', 'Rail']);
const DRAPE_TOL_TIGHT = 0.04, DRAPE_MAX_TIGHT = 12, DRAPE_MIN_TIGHT = 2;

export const MAP_PART_DEFAULTS = Object.freeze({
    offset: Object.freeze({ x: -2324.73, y: 0.0, z: -748.02 }),
    tileSize: 400,
    trees: true,
    // part0706 .. part0732 are the flat TERRAIN_DEFAULT ground strips
    terrainFirst: 706,
    terrainLast: 732
});

/** Road markings and '_1' overlays sit 12 mm up so they don't fight the asphalt (terrain and '_0' surfaces stay flush). */
export function materialLift(name, isTerrain) {
    const m = name.toUpperCase();
    return (!isTerrain && !m.endsWith('_0') && (m.includes('ROAD_MARKING') || m.endsWith('_1'))) ? 0.012 : 0;
}

// Allocation-free OBJ line readers (the map is ~1 GB of text, so split(/\s+/) per line is the load time)
const _num3 = [0, 0, 0];
function readNumbers(line) {
    const len = line.length;
    let i = 0, n = 0;
    while (i < len && line.charCodeAt(i) > 32) i++;
    while (n < 3) {
        while (i < len && line.charCodeAt(i) <= 32) i++;
        if (i >= len) break;
        const start = i;
        while (i < len && line.charCodeAt(i) > 32) i++;
        _num3[n++] = parseFloat(line.substring(start, i));
    }
    for (; n < 3; n++) _num3[n] = NaN;
}
function readObjIndex(line, a, b, count) {
    if (a >= b) return -1;
    let neg = false;
    if (line.charCodeAt(a) === 45) { neg = true; a++; }
    let n = 0, digits = 0;
    for (; a < b; a++, digits++) {
        const d = line.charCodeAt(a) - 48;
        if (d < 0 || d > 9) break;
        n = n * 10 + d;
    }
    if (digits === 0 || n === 0) return -1;
    return neg ? count - n : n - 1;
}
const _face = [];
function readFace(line, vCount, tCount, nCount) {
    const len = line.length;
    let i = 1, corners = 0;
    for (;;) {
        while (i < len && line.charCodeAt(i) <= 32) i++;
        if (i >= len) break;
        const start = i;
        while (i < len && line.charCodeAt(i) > 32) i++;
        const s1 = line.indexOf('/', start);
        let vEnd = i, vtA = -1, vtB = -1, vnA = -1, vnB = -1;
        if (s1 >= 0 && s1 < i) {
            vEnd = s1;
            const s2 = line.indexOf('/', s1 + 1);
            if (s2 >= 0 && s2 < i) { vtA = s1 + 1; vtB = s2; vnA = s2 + 1; vnB = i; }
            else { vtA = s1 + 1; vtB = i; }
        }
        const o = corners * 3;
        _face[o] = readObjIndex(line, start, vEnd, vCount);
        _face[o + 1] = vtA < 0 ? -1 : readObjIndex(line, vtA, vtB, tCount);
        _face[o + 2] = vnA < 0 ? -1 : readObjIndex(line, vnA, vnB, nCount);
        corners++;
    }
    return corners;
}

/**
 * @param {string} text the OBJ part
 * @param {{ offset?, tileSize?, trees?, isTerrain?, blocks?, edit? }} opts trees: pull tree billboards out of the
 *   geometry; blocks: record object blocks for colliders; edit: record map editor blocks
 */
export function parseMapPart(text, opts = {}) {
    const off = opts.offset || MAP_PART_DEFAULTS.offset, ox = off.x, oy = off.y, oz = off.z;
    const tileSize = opts.tileSize || MAP_PART_DEFAULTS.tileSize;
    const isTerrain = !!opts.isTerrain;
    const extractTrees = opts.trees !== undefined ? !!opts.trees : MAP_PART_DEFAULTS.trees;
    const collectBlocks = !isTerrain && opts.blocks !== false;
    const edit = !!opts.edit && !isTerrain;

    const positions = [], uvs = [], normals = [];
    const corners = [];          // 9 ints per triangle: (v, vt, vn) x 3, 0-based, -1 when absent
    const triangleSlots = [];
    const terrain = opts.terrain && opts.terrain.levels && opts.terrain.levels.length ? opts.terrain : null;
    const triangleObj = [];      // the object ('o' / 'g' block) each triangle belongs to (with a terrain)
    const objGroup = [''];       // each object's group ('g' line)
    let curGroup = '', curObj = 0, dropping = false;
    const blockObj = [];
    const slotNames = [], slotByName = new Map();
    let currentSlot = -1;
    const tb = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };

    // per 'o' / 'g' block bounds (colliders)
    const blocks = [], blockMats = [], blockTree = [];
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let blockVertexCount = 0, blockMatName = '', blockIsTree = false;
    const flushBlock = () => {
        if (blockVertexCount >= 3) {
            blocks.push(minX, minY, minZ, maxX, maxY, maxZ);
            blockMats.push(blockMatName);
            blockTree.push(blockIsTree ? 1 : 0);
            blockObj.push(curObj);
        }
        minX = minY = minZ = Infinity; maxX = maxY = maxZ = -Infinity;
        blockVertexCount = 0; blockMatName = ''; blockIsTree = false;
    };
    const editBlocks = edit ? [] : null;
    let eOrd = -1, eCount = 0, eName = '';
    let eb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    const flushEdit = () => {
        if (eOrd >= 0 && eb[0] <= eb[3] && eb[3] - eb[0] <= 200 && eb[5] - eb[2] <= 200) editBlocks.push({ ord: eOrd, name: eName, box: eb });
        eb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    };

    const lines = text.split('\n');
    for (let li = 0, len = lines.length; li < len; li++) {
        const line = lines[li];
        const c0 = line.charCodeAt(0), c1 = line.charCodeAt(1);
        if (c0 === 118) {
            if (c1 === 32) {
                readNumbers(line);
                const vx = _num3[0] + ox, vy = _num3[1] + oy, vz = _num3[2] + oz;
                positions.push(vx, vy, vz);
                if (isTerrain) {
                    if (vx < tb.minX) tb.minX = vx;
                    if (vx > tb.maxX) tb.maxX = vx;
                    if (vz < tb.minZ) tb.minZ = vz;
                    if (vz > tb.maxZ) tb.maxZ = vz;
                }
                if (collectBlocks) {
                    if (vx < minX) minX = vx;
                    if (vx > maxX) maxX = vx;
                    if (vy < minY) minY = vy;
                    if (vy > maxY) maxY = vy;
                    if (vz < minZ) minZ = vz;
                    if (vz > maxZ) maxZ = vz;
                    blockVertexCount++;
                }
            } else if (c1 === 116) {
                readNumbers(line);
                uvs.push(_num3[0] || 0, _num3[1] || 0);
            } else if (c1 === 110) {
                readNumbers(line);
                normals.push(_num3[0] || 0, _num3[1] || 0, _num3[2] || 0);
            }
        } else if (c0 === 102 && c1 === 32) {
            // 'f ' - triangulated as a fan (OSM2World only emits triangles)
            if (dropping) continue;
            const cornerCount = readFace(line, positions.length / 3, uvs.length / 2, normals.length / 3);
            if (cornerCount < 3) continue;
            if (edit && eOrd >= 0) {
                for (let k = 0; k < cornerCount; k++) {
                    const vi = _face[k * 3] * 3;
                    const x = positions[vi], y = positions[vi + 1], z = positions[vi + 2];
                    if (x < eb[0]) eb[0] = x;
                    if (y < eb[1]) eb[1] = y;
                    if (z < eb[2]) eb[2] = z;
                    if (x > eb[3]) eb[3] = x;
                    if (y > eb[4]) eb[4] = y;
                    if (z > eb[5]) eb[5] = z;
                }
            }
            if (currentSlot < 0) {
                currentSlot = slotNames.length;
                slotNames.push('');
                slotByName.set('', currentSlot);
            }
            for (let k = 1; k < cornerCount - 1; k++) {
                corners.push(_face[0], _face[1], _face[2], _face[k * 3], _face[k * 3 + 1], _face[k * 3 + 2], _face[(k + 1) * 3], _face[(k + 1) * 3 + 1], _face[(k + 1) * 3 + 2]);
                triangleSlots.push(currentSlot);
                if (terrain) triangleObj.push(curObj);
            }
        } else if (c0 === 117 && line.startsWith('usemtl ')) {
            const name = line.slice(7).trim();
            let slot = slotByName.get(name);
            if (slot === undefined) {
                slot = slotNames.length;
                slotNames.push(name);
                slotByName.set(name, slot);
            }
            currentSlot = slot;
            if (!blockMatName) blockMatName = name.toUpperCase();
        } else if ((c0 === 111 || c0 === 103) && c1 === 32) {
            // 'o ' / 'g ' starts a new object block
            if (edit) {
                flushEdit();
                if (c0 === 111) { eOrd = eCount++; eName = line.slice(2).trim(); } else eOrd = -1;
            }
            if (collectBlocks) {
                flushBlock();
                blockIsTree = c0 === 111 && /^Tree\d/.test(line.slice(2));
            }
            if (c0 === 103) { curGroup = line.slice(2).trim(); dropping = DROP_GROUPS.has(curGroup); }
            if (collectBlocks && dropping) blockIsTree = true;   // (no collider either: theirs are the game's)
            curObj = objGroup.length;
            objGroup.push(curGroup);
        }
    }
    if (edit) flushEdit();
    if (collectBlocks) flushBlock();

    if (terrain) putOnTerrain(terrain, isTerrain, positions, uvs, normals, corners, triangleSlots, triangleObj, objGroup, blocks, blockObj);

    // Bucket every triangle by the world tile its centroid falls in, de-duplicating shared corners per material
    const slotLift = slotNames.map((n) => materialLift(n, isTerrain));
    // 0 = ordinary surface, 1 = broad-leaved tree billboard, 2 = coniferous tree billboard
    const slotTreeKind = slotNames.map((n) => {
        if (!extractTrees) return 0;
        const u = n.toUpperCase();
        return u.includes('TREE_BILLBOARD') ? (u.includes('CONIFER') ? 2 : 1) : 0;
    });
    const posCount = positions.length / 3, uvCount = uvs.length / 2, normalCount = normals.length / 3;
    const accumulators = new Map();
    const uvSpan = uvCount + 1, nrmSpan = normalCount + 1;
    const numericKeys = (posCount + 1) * uvSpan * nrmSpan < 9e15;
    const trees = [];
    let lastAcc = null, triangles = 0;

    for (let t = 0, triCount = triangleSlots.length; t < triCount; t++) {
        const base = t * 9;
        const v0 = corners[base], v1 = corners[base + 3], v2 = corners[base + 6];
        if (v0 < 0 || v1 < 0 || v2 < 0 || v0 >= posCount || v1 >= posCount || v2 >= posCount) continue;
        const slot = triangleSlots[t];
        const treeKind = slotTreeKind[slot];
        if (treeKind !== 0) {
            const x0 = positions[v0 * 3], x1 = positions[v1 * 3], x2 = positions[v2 * 3];
            const y0 = positions[v0 * 3 + 1], y1 = positions[v1 * 3 + 1], y2 = positions[v2 * 3 + 1];
            const z0 = positions[v0 * 3 + 2], z1 = positions[v1 * 3 + 2], z2 = positions[v2 * 3 + 2];
            trees.push(Math.min(x0, x1, x2), Math.max(x0, x1, x2), Math.min(y0, y1, y2), Math.max(y0, y1, y2), Math.min(z0, z1, z2), Math.max(z0, z1, z2), treeKind === 2 ? 1 : 0);
            continue;
        }
        const cx = (positions[v0 * 3] + positions[v1 * 3] + positions[v2 * 3]) / 3;
        const cz = (positions[v0 * 3 + 2] + positions[v1 * 3 + 2] + positions[v2 * 3 + 2]) / 3;
        const ix = Math.floor(cx / tileSize), iz = Math.floor(cz / tileSize);
        // (the last accumulator is reused while consecutive triangles share a tile and material)
        let acc = lastAcc && lastAcc.ix === ix && lastAcc.iz === iz && lastAcc.slot === slot ? lastAcc : null;
        if (!acc) {
            const accKey = ix + ',' + iz + '|' + slot;
            acc = accumulators.get(accKey);
            if (!acc) {
                acc = { ix, iz, slot, lift: slotLift[slot], pos: [], nrm: [], uv: [], idx: [], lookup: new Map() };
                accumulators.set(accKey, acc);
            }
        }
        lastAcc = acc;

        // Flat face normal, only used for corners without a 'vn'
        let fnx = 0, fny = 1, fnz = 0, hasFaceNormal = false;
        for (let c = 0; c < 3; c++) {
            const vi = corners[base + c * 3], ti = corners[base + c * 3 + 1], ni = corners[base + c * 3 + 2];
            const hasNormal = ni >= 0 && ni < normalCount;
            const key = hasNormal
                ? (numericKeys ? (vi * uvSpan + ti + 1) * nrmSpan + ni : vi + '/' + ti + '/' + ni)
                : (vi + '/' + ti + '/f' + t);
            let index = acc.lookup.get(key);
            if (index === undefined) {
                index = acc.pos.length / 3;
                acc.lookup.set(key, index);
                acc.pos.push(positions[vi * 3], positions[vi * 3 + 1] + acc.lift, positions[vi * 3 + 2]);
                if (ti >= 0 && ti < uvCount) acc.uv.push(uvs[ti * 2], uvs[ti * 2 + 1]);
                else acc.uv.push(0, 0);
                let nx, ny, nz;
                if (hasNormal) {
                    nx = normals[ni * 3]; ny = normals[ni * 3 + 1]; nz = normals[ni * 3 + 2];
                } else {
                    if (!hasFaceNormal) {
                        const ax = positions[v1 * 3] - positions[v0 * 3], ay = positions[v1 * 3 + 1] - positions[v0 * 3 + 1], az = positions[v1 * 3 + 2] - positions[v0 * 3 + 2];
                        const bx = positions[v2 * 3] - positions[v0 * 3], by = positions[v2 * 3 + 1] - positions[v0 * 3 + 1], bz = positions[v2 * 3 + 2] - positions[v0 * 3 + 2];
                        fnx = ay * bz - az * by; fny = az * bx - ax * bz; fnz = ax * by - ay * bx;
                        hasFaceNormal = true;
                    }
                    nx = fnx; ny = fny; nz = fnz;
                }
                const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz);
                if (nLen > 1e-12) acc.nrm.push(nx / nLen, ny / nLen, nz / nLen);
                else acc.nrm.push(0, 1, 0);
            }
            acc.idx.push(index);
        }
        triangles++;
    }

    const chunks = [];
    for (const acc of accumulators.values()) {
        const nrm = new Int16Array(acc.nrm.length);
        for (let i = 0; i < acc.nrm.length; i++) nrm[i] = Math.round(acc.nrm[i] * 32767);
        chunks.push({ ix: acc.ix, iz: acc.iz, slot: acc.slot, pos: new Float32Array(acc.pos), nrm, uv: new Float32Array(acc.uv), idx: new Uint32Array(acc.idx) });
    }
    return {
        slotNames, chunks,
        trees: new Float64Array(trees),
        blocks: new Float64Array(blocks), blockMats, blockTree: new Uint8Array(blockTree),
        edit: editBlocks,
        terrainBounds: isTerrain && Number.isFinite(tb.minX) ? tb : null,
        triangles
    };
}

/**
 * Puts a parsed part on the ground (see the header): drapes the ground-like objects (splitting their triangles where the
 * ground bends; arrays grow in place), raises the rest whole, and moves the collider blocks with them.
 */
export function putOnTerrain(terrain, isTerrain, positions, uvs, normals, corners, triangleSlots, triangleObj, objGroup, blocks, blockObj) {
    const H = (x, z) => terrain.heightAt(x, z);
    const fine = terrain.levels[terrain.levels.length - 1];   // (a one-level terrain counts as all town)
    // (outside the coarse box, Toledo and the rest of Ohio, is drawn at the town's detail too: terrain.js coarseBox)
    const OB = terrain.plInfo ? (terrain.plInfo() || {}).outer : null;
    const inFine = (x, z) => (!!fine && x > fine.x0 && z > fine.z0 && x < fine.x0 + fine.nx * fine.cell && z < fine.z0 + fine.nz * fine.cell)
        || (!!OB && (x < OB.x0 || x > OB.x1 || z < OB.z0 || z > OB.z1));
    const drapeObj = objGroup.map((g) => isTerrain || DRAPE_GROUPS.has(g));
    const waterObj = objGroup.map((g) => g === 'Water' || g === 'Waterway');
    const triCount0 = triangleSlots.length;
    const nV0 = positions.length / 3;
    const origY = new Float64Array(nV0);
    for (let v = 0; v < nV0; v++) origY[v] = positions[v * 3 + 1];
    // (how high OSM2World raised each object off its flat ground: a bridge's road is ~0.1 m up; step 3)
    const hasBridges = !isTerrain && terrain.bridgeData && terrain.bridgeData.length > 0;
    const objFlatMax = new Float64Array(objGroup.length).fill(-Infinity);
    if (hasBridges) for (let t = 0; t < triCount0; t++) for (let c = 0; c < 3; c++) { const v = corners[t * 9 + c * 3]; if (v >= 0 && v < nV0) objFlatMax[triangleObj[t]] = Math.max(objFlatMax[triangleObj[t]], origY[v]); }
    const groundAt = [];            // ground height under each corner (old and new), as it's needed
    const G = (v) => { let g = groundAt[v]; if (g === undefined) { g = H(positions[v * 3], positions[v * 3 + 2]); groundAt[v] = g; } return g; };
    const midY0 = [];               // flat heights of the corners made by splitting (index v - nV0)
    const yFlat = (v) => (v < nV0 ? origY[v] : midY0[v - nV0]);

    // 1. Rigid objects (buildings, benches...): at the HIGHEST ground under their base (the vertices within 0.3 m of their
    // lowest point), so no part of one is buried on a slope, with those base vertices each brought down to the ground
    // under it: the walls reach down to the ground on the low side (a foundation), stay plumb, and the roof stays flat.
    // (Set on the lowest ground, as it was, a building on a slope sank into the hill on its high side.) Objects raised by
    // design (their lowest point well off the flat ground: signs, canopies) stay rigid.
    const objMinY = new Float64Array(objGroup.length).fill(Infinity);
    for (let t = 0; t < triCount0; t++) {
        const o = triangleObj[t];
        if (drapeObj[o]) continue;
        for (let c = 0; c < 3; c++) { const v = corners[t * 9 + c * 3]; if (v >= 0 && v < nV0 && origY[v] < objMinY[o]) objMinY[o] = origY[v]; }
    }
    const objShift = new Float64Array(objGroup.length).fill(-Infinity), objLow = new Float64Array(objGroup.length).fill(Infinity);
    const baseV = new Uint8Array(nV0);
    for (let t = 0; t < triCount0; t++) {
        const o = triangleObj[t];
        if (drapeObj[o]) continue;
        for (let c = 0; c < 3; c++) {
            const v = corners[t * 9 + c * 3];
            if (v < 0 || v >= nV0 || origY[v] > objMinY[o] + 0.3) continue;
            const g = G(v);
            if (g > objShift[o]) objShift[o] = g;
            if (g < objLow[o]) objLow[o] = g;
            if (objMinY[o] < 0.5) baseV[v] = 1;
        }
    }
    for (let o = 0; o < objShift.length; o++) if (!Number.isFinite(objShift[o])) { objShift[o] = 0; objLow[o] = 0; }

    // 2. Draped objects: split their triangles where the ground bends
    const edgeMid = new Map();
    let tightObj = false;   // the object being split is a road / car park / area (set per triangle below)
    const needSplit = (a, b) => {
        const ax = positions[a * 3], az = positions[a * 3 + 2], bx = positions[b * 3], bz = positions[b * 3 + 2];
        const len = Math.hypot(bx - ax, bz - az);
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        const town = inFine(mx, mz);
        const tight = tightObj && town;
        if (len < (tight ? DRAPE_MIN_TIGHT : DRAPE_MIN)) return false;
        if (len > (tight ? DRAPE_MAX_TIGHT : town ? DRAPE_MAX_FINE : DRAPE_MAX)) return true;
        return Math.abs(H(mx, mz) - (G(a) + G(b)) / 2) > (tight ? DRAPE_TOL_TIGHT : town ? DRAPE_TOL_FINE : DRAPE_TOL);
    };
    // the corner at the middle of edge (a, b) (with its texture coordinate), made once per edge
    const mid = (a, ta, b, tb) => {
        const key = a < b ? `${a}_${b}_${ta}_${tb}` : `${b}_${a}_${tb}_${ta}`;
        let m = edgeMid.get(key);
        if (m) return m;
        const v = positions.length / 3;
        positions.push((positions[a * 3] + positions[b * 3]) / 2, NaN, (positions[a * 3 + 2] + positions[b * 3 + 2]) / 2);
        // (the flat height it would have had, raised by the ground there: below)
        m = { v, t: -1 };
        midY0[v - nV0] = (yFlat(a) + yFlat(b)) / 2;
        if (ta >= 0 && tb >= 0) { m.t = uvs.length / 2; uvs.push((uvs[ta * 2] + uvs[tb * 2]) / 2, (uvs[ta * 2 + 1] + uvs[tb * 2 + 1]) / 2); }
        edgeMid.set(key, m);
        return m;
    };
    const outCorners = [], outSlots = [], outObj = [];
    const emit = (c, slot, o) => { for (let i = 0; i < 9; i++) outCorners.push(c[i]); outSlots.push(slot); outObj.push(o); };
    const split = (c, slot, o, depth) => {
        const [a, ta, na, b, tb, nb, d, td, nd] = c;
        if (depth >= 8) { emit(c, slot, o); return; }
        const sAB = needSplit(a, b), sBD = needSplit(b, d), sDA = needSplit(d, a);
        if (!sAB && !sBD && !sDA) { emit(c, slot, o); return; }
        const M = (p, tp, q, tq) => mid(p, tp, q, tq);
        const ab = sAB ? M(a, ta, b, tb) : null, bd = sBD ? M(b, tb, d, td) : null, da = sDA ? M(d, td, a, ta) : null;
        const nab = na === nb ? na : -1, nbd = nb === nd ? nb : -1, nda = nd === na ? nd : -1;
        const T = (p, q, r) => split([p[0], p[1], p[2], q[0], q[1], q[2], r[0], r[1], r[2]], slot, o, depth + 1);
        const A = [a, ta, na], B = [b, tb, nb], D = [d, td, nd];
        const AB = ab && [ab.v, ab.t, nab], BD = bd && [bd.v, bd.t, nbd], DA = da && [da.v, da.t, nda];
        if (ab && bd && da) { T(A, AB, DA); T(AB, B, BD); T(DA, BD, D); T(AB, BD, DA); }
        else if (ab && bd) { T(A, AB, D); T(AB, BD, D); T(AB, B, BD); }
        else if (bd && da) { T(A, B, BD); T(A, BD, DA); T(DA, BD, D); }
        else if (da && ab) { T(A, AB, DA); T(AB, B, D); T(AB, D, DA); }
        else if (ab) { T(A, AB, D); T(AB, B, D); }
        else if (bd) { T(A, B, BD); T(A, BD, D); }
        else { T(A, B, DA); T(DA, B, D); }
    };
    // Lying-down triangles are cut exactly along the ground's grid (terrain.js PL_FINE / PL_COARSE: x = k s, z = k s and
    // the cells' x - z = k s diagonals): every piece lies inside one grid triangle, so with its corners on the ground it
    // IS the ground there, and every overlapping surface is exactly coplanar with it. Standing ones (fences, walls,
    // hedges' sides) keep the split above.
    const PLI = terrain.plInfo();
    const FB = PLI && PLI.fine, sC = PLI ? PLI.coarse.s : 32;
    const fOf = (kind, P) => (kind === 0 ? P.x : kind === 1 ? P.z : P.x - P.z);
    const cross = (kind, P, Q, c) => {
        // (canonical order, so the two triangles either side of an edge make bit-identical points on it)
        const swap = P.x > Q.x || (P.x === Q.x && P.z > Q.z);
        const A = swap ? Q : P, B = swap ? P : Q;
        const fa = fOf(kind, A), t = (c - fa) / (fOf(kind, B) - fa);
        let x = A.x + (B.x - A.x) * t, z = A.z + (B.z - A.z) * t;
        if (kind === 0) x = c; else if (kind === 1) z = c; else x = z + c;
        return { x, z, w: [A.w[0] + (B.w[0] - A.w[0]) * t, A.w[1] + (B.w[1] - A.w[1]) * t, A.w[2] + (B.w[2] - A.w[2]) * t] };
    };
    const cutPoly = (poly, kind, c) => {
        const lo = [], hi = [];
        for (let i = 0; i < poly.length; i++) {
            const P = poly[i], Q = poly[(i + 1) % poly.length];
            const dp = fOf(kind, P) - c, dq = fOf(kind, Q) - c;
            if (dp <= 0) lo.push(P);
            if (dp >= 0) hi.push(P);
            if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) { const I = cross(kind, P, Q, c); lo.push(I); hi.push(I); }
        }
        return [lo, hi];
    };
    const span = (poly, kind) => { let a = Infinity, b = -Infinity; for (const P of poly) { const f = fOf(kind, P); if (f < a) a = f; if (f > b) b = f; } return [a, b]; };
    const cutFamily = (poly, kind, step) => {
        const [a, b] = span(poly, kind), out = [];
        let rest = poly;
        for (let k = Math.floor(a / step) + 1; k * step < b; k++) {
            if (k * step <= a) continue;
            const [lo, hi] = cutPoly(rest, kind, k * step);
            if (lo.length >= 3) out.push(lo);
            rest = hi;
            if (rest.length < 3) break;
        }
        if (rest.length >= 3) out.push(rest);
        return out;
    };
    const cutAt = (poly, kind, c) => { const [a, b] = span(poly, kind); if (!(a < c && b > c)) return [poly]; return cutPoly(poly, kind, c).filter((q) => q.length >= 3); };
    const clipToGrid = (c, slot, o) => {
        const V = [c[0], c[3], c[6]], T = [c[1], c[4], c[7]], N = [c[2], c[5], c[8]];
        let polys = [[0, 1, 2].map((k) => ({ x: positions[V[k] * 3], z: positions[V[k] * 3 + 2], w: [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0] }))];
        if (FB) for (const [kind, val] of [[0, FB.x0], [0, FB.x1], [1, FB.z0], [1, FB.z1]]) polys = polys.flatMap((q) => cutAt(q, kind, val));
        const OBX = PLI && PLI.outer;
        if (OBX) for (const [kind, val] of [[0, OBX.x0], [0, OBX.x1], [1, OBX.z0], [1, OBX.z1]]) polys = polys.flatMap((q) => cutAt(q, kind, val));
        const pieces = [];
        for (const q of polys) {
            let cx = 0, cz = 0;
            for (const P of q) { cx += P.x; cz += P.z; }
            cx /= q.length; cz /= q.length;
            const step = FB && cx > FB.x0 && cx < FB.x1 && cz > FB.z0 && cz < FB.z1 ? FB.s
                : OBX && (cx < OBX.x0 || cx > OBX.x1 || cz < OBX.z0 || cz > OBX.z1) ? OBX.s : sC;
            let ps = [q];
            for (const kind of [0, 1, 2]) ps = ps.flatMap((r) => cutFamily(r, kind, step));
            for (const r of ps) pieces.push(r);
        }
        if (pieces.length === 1 && pieces[0].length === 3) { emit(c, slot, o); return; }
        const nSame = N[0] === N[1] && N[1] === N[2] ? N[0] : -1;
        const uvOk = T[0] >= 0 && T[1] >= 0 && T[2] >= 0;
        const made = new Map();
        const corner = (P) => {
            for (let k = 0; k < 3; k++) if (P.w[k] > 0.999999) return [V[k], T[k], N[k]];
            const key = P.x + ',' + P.z;
            let m = made.get(key);
            if (m) return m;
            const v = positions.length / 3;
            positions.push(P.x, NaN, P.z);
            midY0[v - nV0] = P.w[0] * yFlat(V[0]) + P.w[1] * yFlat(V[1]) + P.w[2] * yFlat(V[2]);
            let t = -1;
            if (uvOk) {
                t = uvs.length / 2;
                uvs.push(P.w[0] * uvs[T[0] * 2] + P.w[1] * uvs[T[1] * 2] + P.w[2] * uvs[T[2] * 2],
                    P.w[0] * uvs[T[0] * 2 + 1] + P.w[1] * uvs[T[1] * 2 + 1] + P.w[2] * uvs[T[2] * 2 + 1]);
            }
            m = [v, t, nSame];
            made.set(key, m);
            return m;
        };
        for (const r of pieces) {
            const cs = r.map(corner);
            for (let i = 1; i + 1 < r.length; i++) {
                const A = r[0], B = r[i], C = r[i + 1];
                if (Math.abs((B.x - A.x) * (C.z - A.z) - (C.x - A.x) * (B.z - A.z)) < 1e-7) continue;   // (a sliver along a line)
                const a = cs[0], b = cs[i], d = cs[i + 1];
                emit([a[0], a[1], a[2], b[0], b[1], b[2], d[0], d[1], d[2]], slot, o);
            }
        }
    };
    for (let t = 0; t < triCount0; t++) {
        const o = triangleObj[t];
        const c = corners.slice(t * 9, t * 9 + 9);
        if (drapeObj[o] && c[0] >= 0 && c[3] >= 0 && c[6] >= 0 && c[0] < nV0 && c[3] < nV0 && c[6] < nV0) {
            // lying down or standing up?
            const a = c[0] * 3, b = c[3] * 3, d = c[6] * 3;
            const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
            const vx = positions[d] - positions[a], vy = positions[d + 1] - positions[a + 1], vz = positions[d + 2] - positions[a + 2];
            const ny = uz * vx - ux * vz, len = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx);
            if (PLI && len > 1e-9 && Math.abs(ny) / len > 0.2) clipToGrid(c, triangleSlots[t], o);
            else {
                tightObj = !isTerrain && DRAPE_TIGHT.has(objGroup[o]);
                split(c, triangleSlots[t], o, 0);
            }
        }
        else emit(c, triangleSlots[t], o);
    }
    corners.length = 0; for (const x of outCorners) corners.push(x);
    triangleSlots.length = 0; for (const x of outSlots) triangleSlots.push(x);
    triangleObj.length = 0; for (const x of outObj) triangleObj.push(x);

    // 3. Heights: draped corners take the ground under them, rigid ones their object's lift. Bridges (terrain.js
    // deckAt): OSM2World drew a bridge's road just raised off the flat ground (its layer, ~0.1 m); that road follows
    // the deck over the span, and roads on an approach follow its ramp where that's above the ground.
    const bridgeY = (v, o) => {
        const elevated = objFlatMax[o] >= 0.05;
        const x = positions[v * 3], z = positions[v * 3 + 2];
        const d = terrain.deckAt(x, z, elevated ? 3 : 1.5);
        if (!d) return null;
        if (!d.ext) return elevated ? d.y + Math.max(0, yFlat(v) - 0.1) : null;
        return DRAPE_TIGHT.has(objGroup[o]) && d.y > G(v) ? d.y + yFlat(v) : null;
    };
    // Graded motorways / trunks / ramps (terrain.js roadDeckAt): the road lies on its own smooth profile, not the 16 m
    // grid (which drew a ramp climbing beside the motorway as a sawtooth); everything else draped near one (the verge,
    // the ground under it) is on terrain.js drawnAt: eased to meet its edge over ROAD_VERGE m, just under it on it
    const hasRoads = !isTerrain && typeof terrain.roadDeckAt === 'function' && !!terrain._roadGrid;
    // (the flat ground strips under all of BG's map: near a graded road a few cm under the lower of the grid and the eased
    // ground, every road and lawn there over it; on the grid itself they tied with the road and showed through it)
    const sinkNearDecks = isTerrain && typeof terrain.roadDeckAt === 'function' && !!terrain._roadGrid;
    const roadY = (v, o) => {
        const x = positions[v * 3], z = positions[v * 3 + 2];
        if (ROAD_GROUPS.has(objGroup[o])) { const r = terrain.roadDeckAt(x, z, 0.6); if (r) return r.y + yFlat(v); }
        // (the ground near a graded road, and the streets there, the same: a street on the plain grid under ground eased up
        // to meet a ramp was buried where they met)
        return terrain.roadDeckAt(x, z, ROAD_VERGE) ? terrain.drawnAt(x, z) + yFlat(v) : null;
    };
    const onDeck = new Uint8Array(positions.length / 3);
    const nV = positions.length / 3;
    const done = new Uint8Array(nV);
    const terrNormal = new Int32Array(nV).fill(-1);
    const nrm = { x: 0, y: 1, z: 0 };
    for (let t = 0; t < triangleSlots.length; t++) {
        const o = triangleObj[t], drape = drapeObj[o];
        for (let c = 0; c < 3; c++) {
            const k = t * 9 + c * 3, v = corners[k];
            if (v < 0 || v >= nV) continue;
            if (!done[v]) {
                done[v] = 1;
                let by = drape && hasBridges ? bridgeY(v, o) : null;
                if (by !== null) onDeck[v] = 1;
                else if (drape && hasRoads && !waterObj[o]) by = roadY(v, o);
                else if (sinkNearDecks) {
                    const x = positions[v * 3], z = positions[v * 3 + 2];
                    if (terrain.roadDeckAt(x, z, ROAD_VERGE)) by = Math.min(G(v), terrain.drawnAt(x, z)) - 0.06 + yFlat(v);
                }
                // (OSM2World sinks a river's channel 1 m into its flat ground; the lidar already has the river at its water
                // level, so it would sit under the ground: water and its banks lie on the ground, which they win)
                positions[v * 3 + 1] = by !== null ? by : drape ? (waterObj[o] ? Math.max(0, yFlat(v)) : yFlat(v)) + G(v)
                    : v < nV0 && baseV[v] ? G(v) + yFlat(v) - objMinY[o]   // (a base vertex: down to the ground under it)
                        : yFlat(v) + objShift[o];
            }
            // a draped surface facing up takes the slope's normal (lit as the ground lies; not up on a deck)
            if (drape && !onDeck[v]) {
                const ni = corners[k + 2];
                const up = ni < 0 || normals[ni * 3 + 1] > 0.85;
                if (up) {
                    if (terrNormal[v] < 0) {
                        terrain.normalAt(positions[v * 3], positions[v * 3 + 2], nrm);
                        terrNormal[v] = normals.length / 3;
                        normals.push(nrm.x, nrm.y, nrm.z);
                    }
                    corners[k + 2] = terrNormal[v];
                }
            }
        }
    }
    // (any vertex no triangle used: as it was)
    for (let v = 0; v < nV; v++) if (!done[v] && Number.isNaN(positions[v * 3 + 1])) positions[v * 3 + 1] = yFlat(v);

    // 4. Collider blocks move with their objects
    for (let b = 0; b < blockObj.length; b++) {
        const o = blockObj[b];
        const dy = drapeObj[o] ? H((blocks[b * 6] + blocks[b * 6 + 3]) / 2, (blocks[b * 6 + 2] + blocks[b * 6 + 5]) / 2) : objShift[o];
        // (a rigid object's collider reaches down to the lowest ground under it: its foundation)
        blocks[b * 6 + 1] += drapeObj[o] ? dy : Math.min(objLow[o], dy);
        blocks[b * 6 + 4] += dy;
    }
}

/** The transferable buffers of a part (for postMessage). */
export function partBuffers(part) {
    const out = new Set([part.trees.buffer, part.blocks.buffer, part.blockTree.buffer]);
    for (const c of part.chunks) for (const a of [c.pos, c.nrm, c.uv, c.idx]) out.add(a.buffer);
    return [...out];
}

// ---- binary form (server.js bakes it, the workers read it) --------------------------------------------------------
// 'KMP1', u32 header length, header JSON (padded to 8 bytes), then blocks f64, trees f64, and per chunk pos f32,
// uv f32, idx u32, nrm i16 (each padded to 4), then blockTree u8.
const MAGIC = 0x31504d4b;   // 'KMP1' little-endian
export const MAP_BIN_VERSION = 2;
/** What a terrain (or none) makes a part look like: recorded in a baked part so a part made on other ground isn't used. */
export function terrainKey(t) {
    if (!t || !t.levels || !t.levels.length) return 'flat';
    const m = t.meta || {};
    const pl = t.plInfo ? t.plInfo() : null;
    return `${m.fetched || '?'}|${t.levels.map((l) => `${l.nx}x${l.nz}@${l.cell}`).join(',')}|x${t.exaggeration || 1}|pl${pl && pl.fine ? pl.fine.s : '-'}/${pl ? pl.coarse.s : '-'}${pl && pl.outer ? '/o' + pl.outer.s : ''}|b${(t.bridgeData || []).length}|rd1`;   // (rd1: graded roads laid on their own surface)
}
const pad = (n, a) => (n + a - 1) & ~(a - 1);

/** The baked bytes of a part parsed with `opts` (recorded in the header so a mismatched cache is never used). */
export function encodeMapPart(part, opts = {}) {
    const off = opts.offset || MAP_PART_DEFAULTS.offset;
    const header = {
        v: MAP_BIN_VERSION, offset: [off.x, off.y, off.z], tileSize: opts.tileSize || MAP_PART_DEFAULTS.tileSize,
        trees: opts.trees !== undefined ? !!opts.trees : MAP_PART_DEFAULTS.trees, terrain: !!opts.isTerrain, ground: terrainKey(opts.terrain),
        slotNames: part.slotNames, blockMats: part.blockMats, terrainBounds: part.terrainBounds, triangles: part.triangles,
        nBlocks: part.blockTree.length, nTrees: part.trees.length / 7,
        chunks: part.chunks.map((c) => [c.ix, c.iz, c.slot, c.pos.length / 3, c.idx.length])
    };
    const hj = new TextEncoder().encode(JSON.stringify(header));
    let size = pad(8 + hj.length, 8) + part.blocks.byteLength + part.trees.byteLength;
    for (const c of part.chunks) size += c.pos.byteLength + c.uv.byteLength + c.idx.byteLength + pad(c.nrm.byteLength, 4);
    size += part.blockTree.byteLength;
    const buf = new ArrayBuffer(size), u8 = new Uint8Array(buf), dv = new DataView(buf);
    dv.setUint32(0, MAGIC, true);
    dv.setUint32(4, hj.length, true);
    u8.set(hj, 8);
    let o = pad(8 + hj.length, 8);
    const put = (a) => { u8.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), o); o = pad(o + a.byteLength, 4); };
    put(part.blocks); put(part.trees);
    for (const c of part.chunks) { put(c.pos); put(c.uv); put(c.idx); put(c.nrm); }
    put(part.blockTree);
    return u8;
}

/**
 * A part back from its baked bytes (views into `buffer`), or null when the bytes aren't a cache made with these
 * options (an old version, another map offset / tile size / tree setting).
 */
export function decodeMapPart(buffer, opts = {}) {
    if (buffer.byteLength < 8) return null;
    const dv = new DataView(buffer);
    if (dv.getUint32(0, true) !== MAGIC) return null;
    const hl = dv.getUint32(4, true);
    const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, hl)));
    const off = opts.offset || MAP_PART_DEFAULTS.offset;
    const trees = opts.trees !== undefined ? !!opts.trees : MAP_PART_DEFAULTS.trees;
    if (h.v !== MAP_BIN_VERSION || h.tileSize !== (opts.tileSize || MAP_PART_DEFAULTS.tileSize) || h.trees !== trees || h.terrain !== !!opts.isTerrain ||
        h.ground !== (opts.groundKey || terrainKey(opts.terrain)) ||
        h.offset[0] !== off.x || h.offset[1] !== off.y || h.offset[2] !== off.z) return null;
    let o = pad(8 + hl, 8);
    const take = (Type, n) => { const a = new Type(buffer, o, n); o = pad(o + a.byteLength, 4); return a; };
    const blocks = take(Float64Array, h.nBlocks * 6);
    const treeArr = take(Float64Array, h.nTrees * 7);
    const chunks = h.chunks.map(([ix, iz, slot, vc, ic]) => {
        const pos = take(Float32Array, vc * 3), uv = take(Float32Array, vc * 2), idx = take(Uint32Array, ic), nrm = take(Int16Array, vc * 3);
        return { ix, iz, slot, pos, nrm, uv, idx };
    });
    const blockTree = take(Uint8Array, h.nBlocks);
    return { slotNames: h.slotNames, chunks, trees: treeArr, blocks, blockMats: h.blockMats, blockTree, edit: null, terrainBounds: h.terrainBounds, triangles: h.triangles };
}
