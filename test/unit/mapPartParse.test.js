import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMapPart, encodeMapPart, decodeMapPart, materialLift } from '../../js/game/mapPartParse.js';

const ZERO = { x: 0, y: 0, z: 0 };
const OBJ = [
    'o Building1',
    'v 0 0 0', 'v 10 0 0', 'v 10 5 0', 'v 0 5 0',
    'vt 0 0', 'vt 1 0', 'vt 1 1', 'vt 0 1', 'vn 0 0 1',
    'usemtl WALL_0',
    'f 1/1/1 2/2/1 3/3/1 4/4/1',               // a quad: two triangles sharing two corners
    'o Tree1',
    'v 500 0 0', 'v 504 0 0', 'v 502 7 0',
    'usemtl TREE_BILLBOARD_BROAD_LEAVED',
    'f 5 6 7',
    'o Marking',
    'v 500 0 10', 'v 501 0 10', 'v 500 0 11',
    'usemtl ROAD_MARKING_DASHED_1',
    'f 8 9 10'
].join('\n');

test('triangles go to their tile and material, corners de-duplicated', () => {
    const p = parseMapPart(OBJ, { offset: ZERO, tileSize: 400 });
    assert.equal(p.triangles, 3);
    const wall = p.chunks.find((c) => p.slotNames[c.slot] === 'WALL_0');
    assert.deepEqual([wall.ix, wall.iz], [0, 0]);
    assert.equal(wall.pos.length / 3, 4);       // 4 corners for the 2 triangles
    assert.equal(wall.idx.length, 6);
    const mark = p.chunks.find((c) => p.slotNames[c.slot] === 'ROAD_MARKING_DASHED_1');
    assert.equal(mark.ix, 1);                   // x 500 is the second 400 m tile
    assert.ok(Math.abs(mark.pos[1] - 0.012) < 1e-6, 'road markings sit 12 mm up');
});

test('tree billboards come out as bounds, not geometry; object blocks are recorded', () => {
    const p = parseMapPart(OBJ, { offset: ZERO });
    assert.equal(p.trees.length, 7);
    assert.deepEqual([...p.trees], [500, 504, 0, 7, 0, 0, 0]);
    assert.ok(!p.chunks.some((c) => p.slotNames[c.slot].includes('TREE')));
    assert.equal(p.blockTree.length, 3);
    assert.deepEqual([...p.blockTree], [0, 1, 0]);
    assert.equal(p.blockMats[0], 'WALL_0');
    assert.deepEqual([...p.blocks.slice(0, 6)], [0, 0, 0, 10, 5, 0]);
});

test('the map offset is applied and terrain parts record their bounds', () => {
    const p = parseMapPart(OBJ, { offset: { x: -100, y: 0, z: 50 }, isTerrain: true });
    assert.deepEqual(p.terrainBounds, { minX: -100, maxX: 404, minZ: 50, maxZ: 61 });
    assert.equal(p.blockTree.length, 0, 'no colliders from terrain');
});

test('binary round trip gives the same part; a cache made with other options is refused', () => {
    const opts = { offset: ZERO, tileSize: 400, trees: true };
    const p = parseMapPart(OBJ, opts);
    const bytes = encodeMapPart(p, opts);
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const q = decodeMapPart(buf, opts);
    assert.deepEqual(q.slotNames, p.slotNames);
    assert.equal(q.triangles, p.triangles);
    assert.deepEqual([...q.trees], [...p.trees]);
    assert.deepEqual([...q.blocks], [...p.blocks]);
    assert.deepEqual([...q.blockTree], [...p.blockTree]);
    assert.deepEqual(q.blockMats, p.blockMats);
    assert.equal(q.chunks.length, p.chunks.length);
    p.chunks.forEach((c, i) => {
        const d = q.chunks[i];
        assert.deepEqual([d.ix, d.iz, d.slot], [c.ix, c.iz, c.slot]);
        for (const k of ['pos', 'nrm', 'uv', 'idx']) assert.deepEqual([...d[k]], [...c[k]], k);
    });
    assert.equal(decodeMapPart(buf, { ...opts, tileSize: 200 }), null);
    assert.equal(decodeMapPart(buf, { ...opts, offset: { x: 1, y: 0, z: 0 } }), null);
    assert.equal(decodeMapPart(buf, { ...opts, isTerrain: true }), null);
    assert.equal(decodeMapPart(new ArrayBuffer(16), opts), null);
});

test('lift rule', () => {
    assert.equal(materialLift('ROAD_MARKING_DASHED_1', false), 0.012);
    assert.equal(materialLift('asphalt_1', false), 0.012);
    assert.equal(materialLift('ROAD_MARKING_0', false), 0);
    assert.equal(materialLift('ROAD_MARKING_DASHED_1', true), 0);
});
