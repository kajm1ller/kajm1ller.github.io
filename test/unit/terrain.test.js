import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Terrain, encodeTerrain, TERRAIN_DATUM } from '../../js/game/terrain.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('terrain: encode / decode round trip, bilinear in between', () => {
    // a plane tilting 1 m per 10 m along x, 210 m at x = 0
    const L = { x0: -50, z0: -50, cell: 10, nx: 10, nz: 10, heights: new Float32Array(100) };
    for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) L.heights[j * 10 + i] = 210 + ((L.x0 + (i + 0.5) * L.cell) / 10);
    const t = Terrain.decode(encodeTerrain([L]));
    // sample centres are exact (to the cm)
    assert.ok(Math.abs(t.smoothHeightAt(5, 5) - (210.5 - TERRAIN_DATUM)) < 0.011);
    // in between: linear
    assert.ok(Math.abs(t.smoothHeightAt(10, 0) - (211 - TERRAIN_DATUM)) < 0.011);
    // the drawn ground (piecewise linear on its grid) is exact on a plane
    assert.ok(Math.abs(t.heightAt(0, 0) - t.smoothHeightAt(0, 0)) < 0.02);   // (a grid corner)
    // the normal leans back against the slope (uphill is +x, so the normal points -x)
    const n = t.normalAt(0, 0);
    assert.ok(n.x < -0.09 && n.y > 0.99);
    assert.ok(Math.abs(t.slopeAt(0, 0) - 0.1) < 0.002);
});

test('terrain: the fine level fades into the coarse one at its edge', () => {
    const coarse = { x0: -600, z0: -600, cell: 50, nx: 24, nz: 24, heights: new Float32Array(576).fill(TERRAIN_DATUM) };
    const fine = { x0: -300, z0: -300, cell: 10, nx: 60, nz: 60, heights: new Float32Array(3600).fill(TERRAIN_DATUM + 2) };
    const t = Terrain.decode(encodeTerrain([coarse, fine]));
    assert.ok(Math.abs(t.heightAt(-450, 0)) < 0.02, 'outside the fine level: coarse');
    assert.ok(Math.abs(t.heightAt(0, 0) - 2) < 0.02, 'deep inside: fine');
    const edge = t.heightAt(-300 + 30, 0);
    assert.ok(edge > 0.1 && edge < 1.9, `blending near the edge (${edge})`);
});

test('terrain: flat terrain is y = 0 everywhere', () => {
    const t = Terrain.flat();
    assert.equal(t.heightAt(123, -456), 0);
    assert.deepEqual(t.normalAt(1, 2), { x: -0, y: 1, z: -0 });
});

test('terrain: the baked Bowling Green data looks like Bowling Green', { skip: !fs.existsSync(path.join(ROOT, 'js/game/data/terrain.bin')) }, () => {
    const t = Terrain.decode(fs.readFileSync(path.join(ROOT, 'js/game/data/terrain.bin')));
    // downtown Main St is ~205-213 m: the street rises gently to the south
    const north = t.heightAt(-1829, -2500) + TERRAIN_DATUM, south = t.heightAt(-1826, 1500) + TERRAIN_DATUM;
    assert.ok(north > 200 && north < 210, `north Main St ${north.toFixed(1)} m`);
    assert.ok(south > north + 3, `south end is higher (${south.toFixed(1)} vs ${north.toFixed(1)})`);
    const r = t.rangeOver(-4000, -3000, 500, 1800, 40);
    assert.ok(r.hi - r.lo > 8 && r.hi - r.lo < 25, `the town's relief (${(r.hi - r.lo).toFixed(1)} m)`);
    // nowhere in town is it a cliff
    for (let x = -4000; x < 500; x += 97) for (let z = -3000; z < 1800; z += 97) assert.ok(t.slopeAt(x, z) < 0.6, `slope at ${x}, ${z}`);
});

test('terrain: the drawn ground is piecewise linear on its grid, and continuous across the town edge', async () => {
    const { PL_FINE, PL_COARSE } = await import('../../js/game/terrain.js');
    const coarse = { x0: -1000, z0: -1000, cell: 16, nx: 125, nz: 125, heights: new Float32Array(125 * 125) };
    for (let j = 0; j < 125; j++) for (let i = 0; i < 125; i++) { const x = -1000 + (i + 0.5) * 16, z = -1000 + (j + 0.5) * 16; coarse.heights[j * 125 + i] = TERRAIN_DATUM + 3 * Math.sin(x / 90) * Math.cos(z / 70); }
    const fine = { x0: -300, z0: -300, cell: 4, nx: 150, nz: 150, heights: new Float32Array(150 * 150) };
    for (let j = 0; j < 150; j++) for (let i = 0; i < 150; i++) { const x = -300 + (i + 0.5) * 4, z = -300 + (j + 0.5) * 4; fine.heights[j * 150 + i] = TERRAIN_DATUM + 3 * Math.sin(x / 90) * Math.cos(z / 70) + 0.4 * Math.sin(x / 7); }
    const t = Terrain.decode(encodeTerrain([coarse, fine]));
    const P = t.plInfo();
    assert.equal(P.fine.s, PL_FINE); assert.equal(P.coarse.s, PL_COARSE);
    // linear inside a grid triangle: the midpoint of two points in one is the mean of their heights
    const a = [P.fine.x0 + 20, P.fine.z0 + 22], b = [P.fine.x0 + 22, P.fine.z0 + 30];   // (one grid triangle)
    const m = t.heightAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    assert.ok(Math.abs(m - (t.heightAt(...a) + t.heightAt(...b)) / 2) < 1e-4);
    // across the fine grid's edge: no step
    for (let z = P.fine.z0 + 5; z < P.fine.z1; z += 37) {
        const e = P.fine.x0;
        assert.ok(Math.abs(t.heightAt(e - 1e-6, z) - t.heightAt(e + 1e-6, z)) < 1e-3, `continuous at x ${e}, z ${z}`);
    }
});
