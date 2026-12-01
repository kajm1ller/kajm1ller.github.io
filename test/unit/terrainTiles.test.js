import test from 'node:test';
import assert from 'node:assert/strict';
import { Terrain, encodeTerrain, TERRAIN_DATUM } from '../../js/game/terrain.js';

// One smooth hill field sampled for both the base terrain.bin and the Ohio tiles, on the same 16 m lattice
const f = (x, z) => TERRAIN_DATUM + 10 * Math.sin(x / 300) + 5 * Math.cos(z / 200);
function level(x0, z0, n, cell = 16) {
    const heights = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) heights[j * n + i] = f(x0 + (i + 0.5) * cell, z0 + (j + 0.5) * cell);
    return { x0, z0, cell, nx: n, nz: n, heights };
}
const SIZE = 1024, OV = 2;
const base = () => Terrain.decode(encodeTerrain([level(0, 0, 64)]));   // x, z 0..1024
const tileBytes = (tx, tz) => encodeTerrain([level(tx * SIZE - OV * 16, tz * SIZE - OV * 16, SIZE / 16 + 2 * OV)], { base: 100 });
const index = { size: SIZE, cell: 16, overlap: OV, tiles: ['1_0', '2_0', '1_1'] };

test('tiles leave the base ground exactly as it was', () => {
    const a = base(), b = base();
    b.attachTiles(index, (k) => tileBytes(...k.split('_').map(Number)));
    for (let i = 0; i < 500; i++) {
        const x = Math.random() * 1024, z = Math.random() * 1024;
        assert.equal(b.heightAt(x, z), a.heightAt(x, z));
    }
});

test('the ground is continuous across the base / tile edge and between tiles, and follows the tiles out there', () => {
    const t = base();
    t.attachTiles(index, (k) => tileBytes(...k.split('_').map(Number)));
    const C = t.plInfo().coarse.s;
    for (const [x, z] of [[1024, 300], [1024, 777], [2048, 500], [1500, 1024]]) {
        for (let d = 0; d < 1; d += 0.25) {
            const a = t.heightAt(x - 0.001, z + d * C), b = t.heightAt(x + 0.001, z + d * C);
            assert.ok(Math.abs(a - b) < 0.02, `step at ${x},${z + d * C}: ${a} vs ${b}`);
        }
    }
    // out on a tile the ground follows the field (within the 64 m grid's sag)
    for (const [x, z] of [[1300, 400], [1900, 900], [1600, 1500]]) assert.ok(Math.abs(t.heightAt(x, z) - (f(x, z) - TERRAIN_DATUM)) < 0.6, `${x},${z}`);
    assert.ok(t.groundReadyAt(1300, 400));
    assert.ok(!t.groundReadyAt(5000, 400), 'no tile there');
});

test('without its tile the ground is the base edge, and the tile is used once it arrives', () => {
    const t = base();
    const have = new Map();
    t.attachTiles(index, (k) => have.get(k) || null);
    const before = t.heightAt(1500, 500);
    assert.equal(before, t.heightAt(1024, 500), 'base edge');
    assert.ok(!t.groundReadyAt(1500, 500));
    have.set('1_0', tileBytes(1, 0));
    assert.ok(t.groundReadyAt(1500, 500));
    assert.ok(Math.abs(t.heightAt(1500, 500) - (f(1500, 500) - TERRAIN_DATUM)) < 0.6);
});

test('with a coarse box: inside unchanged, outside on the 16 m grid (closer to the lidar), continuous across its edge', () => {
    // a rougher field, so 16 m vs 64 m shows
    const g = (x, z) => TERRAIN_DATUM + 6 * Math.sin(x / 40) + 4 * Math.cos(z / 35);
    const lv = (x0, z0, n) => { const heights = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) heights[j * n + i] = g(x0 + (i + 0.5) * 16, z0 + (j + 0.5) * 16); return { x0, z0, cell: 16, nx: n, nz: n, heights }; };
    const plain = Terrain.decode(encodeTerrain([lv(0, 0, 128)]));                                        // x, z 0..2048
    const boxed = Terrain.decode(encodeTerrain([lv(0, 0, 128)], { coarseBox: { x0: 0, x1: 1024, z0: 0, z1: 2048 } }));
    // inside the box: exactly as before
    for (let i = 0; i < 300; i++) { const x = 20 + Math.random() * 1000, z = 20 + Math.random() * 2000; assert.equal(boxed.heightAt(x, z), plain.heightAt(x, z)); }
    // outside: much nearer the real ground than the 64 m grid
    let e16 = 0, e64 = 0, n = 0;
    for (let x = 1100; x < 2000; x += 7.3) for (let z = 100; z < 1900; z += 9.1) { const r = g(x, z) - TERRAIN_DATUM; e16 += Math.abs(boxed.heightAt(x, z) - r); e64 += Math.abs(plain.heightAt(x, z) - r); n++; }
    assert.ok(e16 / n < 0.25 * (e64 / n), `16 m error ${(e16 / n).toFixed(3)} vs 64 m ${(e64 / n).toFixed(3)}`);
    // no step across the box's edge
    for (let z = 3; z < 2040; z += 13.7) assert.ok(Math.abs(boxed.heightAt(1024 - 1e-4, z) - boxed.heightAt(1024 + 1e-4, z)) < 0.01, `step at z ${z}`);
    assert.equal(boxed.plInfo().outer.s, 16);
});
