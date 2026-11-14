import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadVegetation, SPECIES, GROUND, SHAPE_NAMES } from '../../js/game/vegetation.js';
import { GRASS_CLASSES } from '../../js/game/grass.js';

const DATA = new URL('../../js/game/data/', import.meta.url);

async function load() {
    const bin = fs.readFileSync(new URL('vegetation.bin', DATA));
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(bin);
    try { return await loadVegetation(); } finally { globalThis.fetch = realFetch; }
}

test('vegetation.bin decodes: trees with known species and sane sizes, a ground class per cell', async () => {
    const veg = await load();
    assert.ok(veg && veg.trees.length > 100000, 'Bowling Green has well over 100k trees and shrubs');
    for (const t of veg.trees) {
        assert.ok(SPECIES[t.sp], `species ${t.sp}`);
        assert.ok(SHAPE_NAMES.includes(SPECIES[t.sp].shape));
        assert.ok(t.h > 0 && t.h < 52 && t.r > 0);
    }
    assert.equal(veg.cover.data.length, veg.cover.w * veg.cover.h);
    for (let k = 0; k < veg.cover.data.length; k += 997) assert.ok((veg.cover.data[k] & 127) < GRASS_CLASSES.length);
    assert.equal(GRASS_CLASSES.length, Object.keys(GROUND).length);
});

test('no trunk stands inside a building footprint', async () => {
    const veg = await load();
    const bld = JSON.parse(fs.readFileSync(new URL('buildings.json', DATA), 'utf8'));
    const C = 50, grid = new Map();
    for (const id in bld) {
        const p = bld[id].p; if (!p) continue;
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (let k = 0; k < p.length; k += 2) { x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]); z0 = Math.min(z0, p[k + 1]); z1 = Math.max(z1, p[k + 1]); }
        for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++) for (let j = Math.floor(z0 / C); j <= Math.floor(z1 / C); j++) {
            const key = i + ',' + j; (grid.get(key) || grid.set(key, []).get(key)).push(p);
        }
    }
    const inside = (p, x, z) => { let c = false; for (let a = 0, m = p.length / 2, b = m - 1; a < m; b = a++) { const za = p[a * 2 + 1], zb = p[b * 2 + 1]; if ((za > z) !== (zb > z) && x < p[a * 2] + (z - za) / (zb - za) * (p[b * 2] - p[a * 2])) c = !c; } return c; };
    const bad = veg.trees.filter((t) => (grid.get(Math.floor(t.x / C) + ',' + Math.floor(t.z / C)) || []).some((p) => inside(p, t.x, t.z)));
    assert.equal(bad.length, 0, `trunks in buildings: ${bad.slice(0, 5).map((t) => `${SPECIES[t.sp].name} @ ${t.x},${t.z}`).join('; ')}`);
});
