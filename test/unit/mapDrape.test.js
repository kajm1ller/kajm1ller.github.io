import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMapPart, encodeMapPart, decodeMapPart, terrainKey } from '../../js/game/mapPartParse.js';
import { Terrain, encodeTerrain, TERRAIN_DATUM } from '../../js/game/terrain.js';

// A terrain that tilts 2 % along x with a 3 m bump round (40, 40); 2 m samples over -100..100
function testTerrain() {
    const cell = 2, nx = 100, nz = 100, x0 = -100, z0 = -100;
    const heights = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell;
        heights[j * nx + i] = TERRAIN_DATUM + 0.02 * x + 3 * Math.exp(-((x - 40) ** 2 + (z - 40) ** 2) / 300);
    }
    return Terrain.decode(encodeTerrain([{ x0, z0, cell, nx, nz, heights }], { fetched: 'test' }));
}

// Two big ground triangles sharing the edge (-80,-80)-(80,80), then a 4 x 4 x 6 m building at (40, 40) (on the bump)
const OBJ = [
    'v -80 0 -80', 'v 80 0 -80', 'v 80 0 80', 'v -80 0 80',
    'vn 0 1 0', 'vt 0 0', 'vt 1 0', 'vt 1 1', 'vt 0 1',
    'usemtl GRASS_0',
    'g SurfaceArea', 'o SurfaceArea0',
    'f 1/1/1 2/2/1 3/3/1', 'f 1/1/1 3/3/1 4/4/1',
    'g Building', 'o Building1', 'usemtl BUILDING_DEFAULT_0',
    'v 38 0 38', 'v 42 0 38', 'v 42 0 42', 'v 38 0 42', 'v 38 6 38', 'v 42 6 38', 'v 42 6 42', 'v 38 6 42',
    'f 5 6 10', 'f 5 10 9', 'f 6 7 11', 'f 6 11 10', 'f 7 8 12', 'f 7 12 11', 'f 8 5 9', 'f 8 9 12', 'f 9 10 11', 'f 9 11 12'
].join('\n');
const opts = (terrain) => ({ offset: { x: 0, y: 0, z: 0 }, tileSize: 1000, trees: false, terrain });

test('drape: ground follows the terrain, split where it bends, with no cracks', () => {
    const t = testTerrain();
    const part = parseMapPart(OBJ, opts(t));
    const ground = part.chunks.filter((c) => part.slotNames[c.slot] === 'GRASS_0');
    let verts = 0, tris = 0;
    for (const c of ground) {
        for (let i = 0; i < c.pos.length; i += 3) {
            verts++;
            assert.ok(Math.abs(c.pos[i + 1] - t.heightAt(c.pos[i], c.pos[i + 2])) < 1e-3, `ground corner on the terrain at ${c.pos[i]}, ${c.pos[i + 2]}`);
        }
        tris += c.idx.length / 3;
    }
    assert.ok(tris > 20, `big triangles cut along the ground's grid (${tris} now)`);
    // every point along the shared diagonal is a corner of triangles on both sides: no T-junctions
    const onDiag = new Map();
    for (const c of ground) for (let k = 0; k < c.idx.length; k += 3) {
        const P = [0, 1, 2].map((q) => c.idx[k + q] * 3).map((i) => [c.pos[i], c.pos[i + 2]]);
        const side = Math.sign(P.reduce((s, p) => s + (p[0] - p[1]), 0));
        for (const p of P) if (Math.abs(p[0] - p[1]) < 1e-6) { const key = p[0].toFixed(3); onDiag.set(key, (onDiag.get(key) || 0) | (side > 0 ? 1 : 2)); }
    }
    for (const [k, v] of onDiag) if (Math.abs(+k) < 79.9) assert.equal(v, 3, `diagonal corner ${k} used from both sides`);
    // up-facing ground takes the slope's normal: it leans back against the 2 % tilt
    const c0 = ground[0];
    assert.ok(c0.nrm[0] / 32767 < -0.01, 'normal leans with the slope');
});

test('drape: a building rides at the highest ground under it, its base down to the ground at each corner (none of it buried, none floating), its collider from the lowest ground up', () => {
    const t = testTerrain();
    const part = parseMapPart(OBJ, { ...opts(t), blocks: true });
    const bld = part.chunks.filter((c) => part.slotNames[c.slot] === 'BUILDING_DEFAULT_0');
    let lo = Infinity, hiG = -Infinity;
    for (const [x, z] of [[38, 38], [42, 38], [42, 42], [38, 42]]) { lo = Math.min(lo, t.heightAt(x, z)); hiG = Math.max(hiG, t.heightAt(x, z)); }
    assert.ok(hiG - lo > 0.05, 'the test ground slopes under the building');
    let top = -Infinity, buried = 0, floating = 0;
    for (const c of bld) for (let i = 0; i < c.pos.length; i += 3) {
        const x = c.pos[i], y = c.pos[i + 1], z = c.pos[i + 2], g = t.heightAt(x, z);
        top = Math.max(top, y);
        if (y < g - 1e-3) buried++;
        // a base corner (low ones): exactly on the ground under it
        if (y < hiG + 3 && Math.abs(y - g) > 1e-3) floating++;
    }
    assert.equal(buried, 0, 'no vertex below the ground');
    assert.equal(floating, 0, 'every base vertex on the ground under it');
    assert.ok(Math.abs(top - (hiG + 6)) < 1e-3, `the roof 6 m over the highest corner's ground (${top} vs ${hiG + 6})`);
    let found = false;
    for (let b = 0; b < part.blocks.length; b += 6) {
        if (part.blocks[b] > 37 && part.blocks[b + 3] < 43) {
            found = true;
            assert.ok(Math.abs(part.blocks[b + 1] - lo) < 1e-3, 'collider down to the lowest ground');
            assert.ok(Math.abs(part.blocks[b + 4] - (hiG + 6)) < 1e-3, 'collider up to the roof');
        }
    }
    assert.ok(found, 'building collider block');
});

test('drape: without a terrain nothing moves; a baked part remembers the ground it was made on', () => {
    const flat = parseMapPart(OBJ, opts(null));
    for (const c of flat.chunks) for (let i = 1; i < c.pos.length; i += 3) assert.ok(c.pos[i] === 0 || c.pos[i] === 6);
    const t = testTerrain();
    const o = opts(t);
    const bytes = encodeMapPart(parseMapPart(OBJ, o), o);
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    assert.ok(decodeMapPart(ab, o), 'same ground: the cache is used');
    assert.equal(decodeMapPart(ab, opts(null)), null, 'flat ground: the cache is refused');
    assert.equal(terrainKey(null), 'flat');
});

test('drape: two surfaces lying one over the other come out exactly coplanar (the map lifts decide which shows)', () => {
    const t = testTerrain();
    const obj = [
        'v -70 0 -60', 'v 75 0 -55', 'v 10 0 70', 'v -50 0 -40', 'v 60 0 -45', 'v 0 0 50',
        'usemtl GRASS_0', 'g SurfaceArea', 'o SurfaceArea0', 'f 1 2 3',
        'usemtl ASPHALT_0', 'g Road', 'o Road1', 'f 4 5 6'
    ].join(String.fromCharCode(10));
    const part = parseMapPart(obj, opts(t));
    const tris = (name) => {
        const out = [];
        for (const c of part.chunks) if (part.slotNames[c.slot] === name) for (let k = 0; k < c.idx.length; k += 3) out.push([0, 1, 2].map((q) => { const i = c.idx[k + q] * 3; return [c.pos[i], c.pos[i + 1], c.pos[i + 2]]; }));
        return out;
    };
    const at = (list, x, z) => {
        for (const [A, B, C] of list) {
            const d = (B[2] - C[2]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[2] - C[2]);
            const u = ((B[2] - C[2]) * (x - C[0]) + (C[0] - B[0]) * (z - C[2])) / d, v = ((C[2] - A[2]) * (x - C[0]) + (A[0] - C[0]) * (z - C[2])) / d;
            if (u >= -1e-9 && v >= -1e-9 && 1 - u - v >= -1e-9) return u * A[1] + v * B[1] + (1 - u - v) * C[1];
        }
        return null;
    };
    const grass = tris('GRASS_0'), road = tris('ASPHALT_0');
    let n = 0;
    for (let x = -40; x <= 50; x += 3.7) for (let z = -38; z <= 40; z += 4.1) {
        const r = at(road, x, z), g = at(grass, x, z);
        if (r === null || g === null) continue;
        n++;
        assert.ok(Math.abs(r - g) < 1e-3, `coplanar at ${x.toFixed(1)}, ${z.toFixed(1)}: road ${r} grass ${g}`);
    }
    assert.ok(n > 50);
});
