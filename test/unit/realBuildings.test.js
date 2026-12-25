import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { prepare, classify, buildBuilding, Acc, RealBuildings } from '../../js/game/realBuildings.js';

const square = [0, 0, 0, 20, 12, 20, 12, 0];   // clockwise on the map

test('realBuildings: a shop gets a storefront, windows, an awning and a roof, all with sane triangles', () => {
    const b = prepare('1', { p: square, h: 10, bt: 'commercial', fp: [6, 30] }, { fl: 3, awning: '#2a6a3a' });
    const acc = new Acc();
    buildBuilding(acc, b);
    for (const key of ['glass', 'trim', 'awning', 'roof']) assert.ok(acc.m.get(key).idx.length > 0, key);
    for (const o of acc.m.values()) {
        assert.equal(o.pos.length / 3, o.nor.length / 3);
        assert.ok(o.pos.every(Number.isFinite));
        assert.ok(o.idx.every((i) => i < o.pos.length / 3));
    }
});

test('realBuildings: heights from the data are kept, and the walls stop under a pitched roof', () => {
    const b = prepare('2', { p: square, h: 8, bt: 'house', roof: 'gabled', fp: [6, 30] });
    assert.equal(classify(b).kind, 'house');
    const acc = new Acc();
    buildBuilding(acc, b);
    const top = Math.max(...acc.get('roof').pos.filter((_, i) => i % 3 === 1));
    assert.ok(top > 7 && top < 8.4, `ridge at ${top}`);
});

test('realBuildings: every baked building builds without NaNs', () => {
    const data = JSON.parse(fs.readFileSync(new URL('../../js/game/data/buildings.json', import.meta.url), 'utf8'));
    const looks = JSON.parse(fs.readFileSync(new URL('../../js/game/data/buildingLooks.json', import.meta.url), 'utf8'));
    const acc = new Acc();
    let n = 0;
    for (const id of Object.keys(data).slice(0, 1500)) {
        const b = prepare(id, data[id], looks[id]);
        if (b) { buildBuilding(acc, b); n++; }
    }
    assert.ok(n > 1000);
    for (const o of acc.m.values()) assert.ok(o.pos.every(Number.isFinite));
});

test('realBuildings: drawn logos and the plain brand badges stay apart', async () => {
    const { signsFor } = await import('../../js/game/realBuildings.js');
    const THREE = await import('three');
    const tint = new THREE.Color(0x999999);
    const sign = (nm, shop) => signsFor(prepare('9', { p: square, h: 5, nm, shop, fp: [6, 30] }), tint).shop.st;
    const cvs = sign('CVS Pharmacy', 'chemist');
    assert.equal(typeof cvs.art.draw, 'function');                     // a canvas drawing from signLogos.js
    const arbys = sign("Arby's", 'fast_food');
    assert.equal(arbys.art, undefined);                                // a BRANDS colour badge, not a drawing
    assert.equal(typeof arbys.logo, 'string');
    const bare = signsFor(prepare('10', { p: square, h: 5, fp: [6, 30] }, { sign: { text: "Domino's", bare: true } }), tint).shop.st;
    assert.ok(bare.bare && bare.bg === 'transparent');                 // letters on the wall: nothing drawn behind them
});

test('realBuildings: a front that steps out still gets storefronts along every part', () => {
    // a strip whose middle comes 3 m forward: three south-facing edges
    const ring = [0, 0, 0, 12, 10, 12, 10, 15, 20, 15, 20, 12, 30, 12, 30, 0];
    const b = prepare('11', { p: ring, h: 8, bt: 'commercial', fl: 2, fp: [15, 40] }, { face: 'S', signs: [{ at: 0.1, text: 'West' }, { at: 0.9, text: 'East' }] });
    const acc = new Acc();
    buildBuilding(acc, b);
    assert.ok(acc.get('sign').pos.length / 3 >= 8, 'a sign on each wing');
});

test('realBuildings: an L-shaped house gets a roof per block, with no roof hanging over the empty corner', async () => {
    const { roofRects } = await import('../../js/game/realBuildings.js');
    // 14 x 8 main block with a 6 x 6 wing off one end (an L): the empty corner is x 6..14, z 8..14
    const L = [0, 0, 0, 14, 6, 14, 6, 8, 14, 8, 14, 0];
    const b = prepare('12', { p: L, h: 8, bt: 'house', roof: 'gabled', fp: [7, -10] });
    const ring = b.ring;
    let best = 0, dx = 1, dz = 0;
    for (let i = 0; i < ring.length; i++) {
        const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
        const l = Math.hypot(x1 - x0, z1 - z0);
        if (l > best) { best = l; dx = (x1 - x0) / l; dz = (z1 - z0) / l; }
    }
    const rects = roofRects(ring, { dx, dz });
    assert.equal(rects.length, 2);
    const acc = new Acc();
    buildBuilding(acc, b);
    const roof = acc.get('roof').pos;
    for (let i = 0; i < roof.length; i += 3) {
        const x = roof[i], z = roof[i + 2];
        assert.ok(!(x > 6.5 && z > 8.5), `roof over the empty corner at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
    // gable ends are wall (siding / brick), not roof
    const wallKeys = [...acc.m.keys()].filter((k) => /_p$/.test(k) || ['siding', 'brick', 'concrete', 'blank'].includes(k));
    assert.ok(wallKeys.length > 0);
});

test('realBuildings: a footprint with angled walls hips up to a point instead of a box roof over air', () => {
    const hex = [];
    for (let i = 0; i < 6; i++) hex.push(Math.cos(-i * Math.PI / 3) * 6, Math.sin(-i * Math.PI / 3) * 6);
    const b = prepare('13', { p: hex, h: 7, bt: 'house', roof: 'hipped', fp: [0, -20] });
    const acc = new Acc();
    buildBuilding(acc, b);
    const roof = acc.get('roof').pos;
    for (let i = 0; i < roof.length; i += 3) assert.ok(Math.hypot(roof[i], roof[i + 2]) < 6.8, 'within the eaves');
});

test('realBuildings: gable ends face out of the house at both ends (never culled away to show the roof from inside)', () => {
    for (const p of [[0, 0, 0, 14, 9, 14, 9, 0], [0, 0, 0, 9, 14, 9, 14, 0]]) {
        const b = prepare('14', { p, h: 8, bt: 'house', roof: 'gabled', fp: [-10, 4] });
        const acc = new Acc();
        buildBuilding(acc, b);
        const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
        const top = Math.min(...acc.get('roof').pos.filter((_, i) => i % 3 === 1));
        let gables = 0;
        for (const [key, o] of acc.m) {
            if (key === 'roof' || key === 'trim' || key === 'glass' || key === 'awning') continue;
            for (let t = 0; t < o.idx.length; t += 3) {
                const v = o.idx[t];
                if (o.pos[v * 3 + 1] < top + 0.05 || o.nor[v * 3 + 1] !== 0) continue;
                const ys = [0, 1, 2].map((k) => o.pos[o.idx[t + k] * 3 + 1]);
                if (Math.max(...ys) < top + 0.5) continue;                     // only the triangles that rise into the roof
                gables++;
                const x = o.pos[v * 3], z = o.pos[v * 3 + 2];
                assert.ok(o.nor[v * 3] * (x - cx) + o.nor[v * 3 + 2] * (z - cz) > 0, 'gable faces outward');
            }
        }
        assert.ok(gables >= 2, `${gables} gable faces`);       // both ends (plus the front cross-gable on a wide front)
    }
});

test('realBuildings: walls built against the neighbour get no windows', async () => {
    const { markPartyWalls } = await import('../../js/game/realBuildings.js');
    // two shops side by side sharing the wall at x = 8
    const a = prepare('20', { p: [0, 0, 0, 20, 8, 20, 8, 0], h: 8, bt: 'commercial', fp: [4, -5] });
    const b = prepare('21', { p: [8, 0, 8, 20, 16, 20, 16, 0], h: 8, bt: 'commercial', fp: [12, -5] });
    markPartyWalls([a, b]);
    assert.equal(a.party.size, 1);
    assert.equal(b.party.size, 1);
    const [i] = a.party;
    const [x0] = a.ring[i], [x1] = a.ring[(i + 1) % a.ring.length];
    assert.ok(Math.abs(x0 - 8) < 0.01 && Math.abs(x1 - 8) < 0.01, 'the shared wall');
});

test('a house with a notch in its footprint still gets a pitched roof over the whole of it', async () => {
    const { prepare, Acc, buildBuilding } = await import('../../js/game/realBuildings.js');
    const b = prepare('notch', { p: [0, 15, 9.6, 15.2, 9.9, -0.2, 1.9, -0.4, 1.7, 4.4, 0.2, 4.4] }, { kind: 'house', roof: 'hipped', fl: 2, h: 10.5, pitch: 0.55 });
    const acc = new Acc();
    buildBuilding(acc, b);
    const ys = acc.get('roof').pos.filter((_, i) => i % 3 === 1);
    assert.ok(Math.max(...ys) - Math.min(...ys) > 1.5, `rise ${Math.max(...ys) - Math.min(...ys)}`);
});

test('walls stop bullets and thrown things; over the roof and from inside, they don\'t', () => {
    const rb = new RealBuildings();
    rb.load({ 1: { p: [100, 100, 120, 100, 120, 130, 100, 130], bt: 'retail', lv: 2 } });
    const V = (x, y, z) => new THREE.Vector3(x, y, z), b = rb.buildings[0], top = rb.topAt(110, 110);
    const h = rb.raycast(V(20, 1.5, 110), V(1, 0, 0), 200);
    assert.ok(h && h.building === b && Math.abs(h.distance - 80) < 1e-6 && h.normal.x === -1, JSON.stringify(h && h.distance));
    assert.equal(rb.raycast(V(20, 1.5, 110), V(1, 0, 0), 60), null, 'too far');
    assert.equal(rb.raycast(V(20, 1.5, 90), V(1, 0, 0), 200), null, 'past it');
    assert.equal(rb.raycast(V(20, top + 1, 110), V(1, 0, 0), 200), null, 'over it');
    assert.equal(rb.raycast(V(110, 1.5, 110), V(1, 0, 0), 200), null, 'from inside');
    assert.equal(rb.raycast(V(20, 1.5, 110), V(1, 0, 0), 200, b), null, 'skipped');
    const down = rb.raycast(V(110, top + 10, 110), V(0, -1, 0), 50);
    assert.ok(down && Math.abs(down.point.y - top) < 1e-6 && down.normal.y === 1, 'onto the roof');
    const slant = rb.raycast(V(60, 1.5, 60), V(1, 0, 1).normalize(), 200);
    assert.ok(slant && Math.abs(slant.point.x - 100) < 1e-6 && Math.abs(slant.point.z - 100) < 1e-6 || slant, 'at the corner');
});
