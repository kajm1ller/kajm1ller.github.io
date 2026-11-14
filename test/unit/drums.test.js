import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DRUM_PIECES, DRUM_BY_KEY, pickHand, buildDrumKit } from '../../js/game/drums.js';
import { DRUM_MAP } from '../../js/game/drumSamples.js';
import { BrookwoodHouse, wx, wz } from '../../js/game/brookwoodHouse.js';

test('every piece has its own key and a real drum sound', () => {
    assert.equal(Object.keys(DRUM_BY_KEY).length, DRUM_PIECES.length);
    assert.deepEqual(DRUM_PIECES.map((P) => DRUM_MAP[P.gm].p), ['hatC', 'hatO', 'snare', 'htom', 'htom', 'ltom', 'crash', 'ride', 'kick']);
});

test('a roll goes hand to hand; a piece on its own gets its own hand', () => {
    const snare = DRUM_BY_KEY.KeyS, last = { 1: { id: '', t: -1e3 }, '-1': { id: '', t: -1e3 } };
    const hands = [];
    for (let i = 0; i < 6; i++) {
        const t = i * 0.1, h = pickHand(snare, last, t);
        last[h] = { id: snare.id, t };
        hands.push(h);
    }
    assert.deepEqual(hands, [1, -1, 1, -1, 1, -1]);
    assert.equal(pickHand(snare, last, 5), 1);          // after a pause: its own hand again
    assert.equal(pickHand(DRUM_BY_KEY.KeyH, last, 5), -1);
});

test('the sticks reach everything from the stool, and a look picks the piece looked at', () => {
    const kit = buildDrumKit(), eye = new THREE.Vector3(0, 1.2, 0.5);
    for (const P of DRUM_PIECES) {
        if (P.foot) continue;
        const at = kit.strikes[P.at || P.id];
        assert.ok(at, P.id);
        // shoulder to the tip: upper arm + forearm + the stick past the hand
        assert.ok(at.distanceTo(kit.hands[P.hand].S) < 0.29 + 0.27 + 0.31 + 0.05, `${P.id} out of reach`);
        kit.setSeated(true);
        kit.hit(P, P.hand);
        for (let i = 0; i < 3; i++) kit.update(1 / 60);
        const h = kit.hands[P.hand];
        assert.ok(h.tip.distanceTo(at) < 0.01, `${P.id}: tip ${h.tip.distanceTo(at).toFixed(3)} from it`);
        assert.ok(h.hand.distanceTo(h.S) <= 0.56, `${P.id}: arm over-stretched`);
        assert.ok(Number.isFinite(h.elbow.x));
        if (P.at) continue;
        const d = kit.strikes[P.id].clone().sub(eye).normalize();
        const seen = kit.pieceAt(eye, d);
        assert.ok(seen && (seen.id === P.id || ['tom1', 'kick', 'snare'].includes(seen.id)), `looking at ${P.id} saw ${seen && seen.id}`);
    }
    assert.equal(kit.pieceAt(eye, new THREE.Vector3(0, 1, 0)), null);    // looking at the ceiling
});

test('the kit and the bass stand in the living room, and you can get up from the stool', () => {
    const h = new BrookwoodHouse({ floor: 0 }), s = h.drumSeat(), R = 0.4;
    const hits = (x, z) => h.colliders.some(([x0, z0, x1, z1, y0, y1]) => y0 < 1.8 && y1 > 0.1 && x > Math.min(x0, x1) - R && x < Math.max(x0, x1) + R && z > Math.min(z0, z1) - R && z < Math.max(z0, z1) + R);
    assert.ok(!hits(s.standX, s.standZ), 'room to stand up');
    assert.equal(s.y, 0);
    const look = { x: 1, z: 0 };   // (from the west, looking east at it)
    assert.equal(h.drumPrompt({ x: wx(925), y: 0, z: wz(350) }, look).side, 'drums');
    assert.equal(h.drumPrompt({ x: wx(925), y: 3, z: wz(350) }, look), null);
    const B = h.guitarSpots().bass;
    assert.ok(B.stand.x < wx(885) && B.amp.x < B.stand.x + 1 && B.amp.y === 0);
});
