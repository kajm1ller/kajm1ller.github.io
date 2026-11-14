import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PSY_IDS, PSY_POWERS, boltPaths, isPsychic } from '../../js/game/psychic.js';
import { getItemDef } from '../../js/game/items.js';
import { WHEEL_SEGMENTS } from '../../js/game/weaponWheel.js';

test('Psychic: the three powers are held items with their own wheel segment', () => {
    const seg = WHEEL_SEGMENTS.find((s) => s.label === 'Psychic');
    assert.ok(seg);
    for (const id of PSY_IDS) {
        const def = getItemDef(id);
        assert.ok(isPsychic(def) && def.type === 'psychic' && def.droppable === false);
        assert.equal(def.power, PSY_POWERS[id].power);
        assert.ok(seg.match(def));
        assert.equal(WHEEL_SEGMENTS.filter((s) => s.match(def)).length, 1, 'only in the Psychic segment');
    }
});

test('Psychic: a bolt has the same shape on every screen and ends where it struck', () => {
    const to = new THREE.Vector3(10, 0, -20);
    const a = boltPaths(to, 1234), b = boltPaths(to, 1234), c = boltPaths(to, 99);
    assert.deepEqual(a.map((p) => p.map((v) => v.toArray())), b.map((p) => p.map((v) => v.toArray())));
    assert.notDeepEqual(a[0][0].toArray(), c[0][0].toArray());
    assert.ok(a[0][a[0].length - 1].distanceTo(to) < 1e-9);
    assert.ok(a[0][0].y > 200);
    assert.ok(a.length >= 3, 'a branch or two');
});
