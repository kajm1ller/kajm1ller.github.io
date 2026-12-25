import { TOWN_LIFE, SPECIALS } from '../../js/game/towns.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import * as THREE from 'three';
import { CityNav } from '../../js/game/cityNav.js';
import { PedestrianSystem, EMOTE_TYPES } from '../../js/game/pedestrians.js';
import { TROUPES } from '../../js/game/pedestrianScenes.js';
import { DISTRICTS, districtAt } from '../../js/game/districts.js';

// every district's tables, the outskirts (outside every box) too
const DEFS = Object.fromEntries([...DISTRICTS.map((d) => [d.type, d.def]), ['OUTSKIRTS', districtAt(1e9, 1e9).def]]);
import { NpcLife, LIFE_CFG } from '../../js/game/npcLife.js';
import { BARKS } from '../../js/game/npcLines.js';
import { WALK_THROUGH } from '../../js/game/npcNotices.js';
import { PAIR_ACTS, SOLO_ACTS } from '../../js/game/npcActs.js';

const nav = new CityNav(JSON.parse(fs.readFileSync(new URL('../../js/game/data/cityNav.json', import.meta.url), 'utf8')));

function setup() {
    const sys = new PedestrianSystem({ scene: new THREE.Scene(), nav, pedestrians: [] });
    const node = nav.nearestWalkNode(0, 0, 500);
    const x = nav.nodeX[node], z = nav.nodeZ[node];
    const said = [];
    const life = new NpcLife({ sys, say: (ped, text, o) => said.push({ ped, text, o }) });
    life.momentT = 1e9;
    life.pairT = 1e9;
    const lifeCtx = { player: { x: x + 2, z }, onFoot: true, night: 0, districtType: () => 'PARK' };
    const ctx = { center: { x, z }, playerPos: { x: x + 2, z }, playerOnFoot: true, vehicles: [] };
    const step = (sec) => { for (let i = 0; i < sec * 60; i++) { sys.update(1 / 60, ctx); life.update(1 / 60, lifeCtx); } };
    return { sys, life, x, z, said, step, lifeCtx };
}

test('every pair and solo act is well formed, with gestures that exist', () => {
    assert.ok(PAIR_ACTS.length >= 70, `${PAIR_ACTS.length} pair acts`);
    assert.ok(SOLO_ACTS.length >= 50, `${SOLO_ACTS.length} solo acts`);
    const ids = new Set();
    for (const A of PAIR_ACTS) {
        assert.ok(!ids.has(A.id), A.id); ids.add(A.id);
        assert.ok(['friends', 'strangers', 'any'].includes(A.rel), A.id);
        assert.ok(A.steps.length >= 2, A.id);
        for (const [who, emote, lines] of A.steps) {
            assert.ok(['a', 'b', 'both'].includes(who), A.id);
            assert.ok(!emote || EMOTE_TYPES.has(emote), `${A.id}: ${emote}`);
            assert.ok(lines.length >= 1 && lines.every((l) => typeof l === 'string' && l.length), A.id);
        }
    }
    for (const S of SOLO_ACTS) {
        assert.ok(!ids.has(S.id), S.id); ids.add(S.id);
        assert.ok(EMOTE_TYPES.has(S.emote), `${S.id}: ${S.emote}`);
        assert.ok(S.lines.length >= 1, S.id);
        if (S.then) assert.ok(EMOTE_TYPES.has(S.then[0]) && S.then[1].length, S.id);
    }
});

test('every activity has its lines, something to say when you walk through it, and somewhere to happen', () => {
    const used = new Set();
    for (const d of Object.values(DEFS)) for (const t of [d.day, d.night]) for (const k of [...Object.keys(t.spots), ...Object.keys(t.street)]) used.add(k);
    for (const l of Object.values(TOWN_LIFE)) for (const t of [l.day, l.night]) for (const k of [...Object.keys(t.spots || {}), ...Object.keys(t.street || {})]) used.add(k);     // (the other towns')
    for (const s of SPECIALS) used.add(s.key);
    for (const [key, def] of Object.entries(TROUPES)) {
        assert.ok(used.has(key), `${key} is in no district`);
        assert.ok(WALK_THROUGH[key], `${key} has no walk-through lines`);
        for (const b of [def.lead && def.lead.bark, def.crowd && def.crowd.bark]) if (b) assert.ok(BARKS[b], `${key}: ${b}`);
        if (def.lead && def.lead.bark) assert.ok(def.lead.barkGap, key);
        for (const e of (def.crowd && def.crowd.emotes) || []) assert.ok(EMOTE_TYPES.has(e), `${key}: ${e}`);
    }
    // day-only activities never in a night table, and the other way round
    for (const [type, d] of Object.entries(DEFS)) {
        for (const [when, t] of [['day', d.day], ['night', d.night]]) {
            for (const k of [...Object.keys(t.spots), ...Object.keys(t.street)]) {
                const only = TROUPES[k] && TROUPES[k].only;
                assert.ok(!only || only === when, `${type} ${when}: ${k} is ${only}-only`);
            }
        }
    }
});

test('two strangers passing stop, face each other and go through an act, line by line', () => {
    const { sys, life, x, z, said, step } = setup();
    const a = sys.spawnPersonAt(x, z), b = sys.spawnPersonAt(x + 1.5, z);
    life.ctx = { player: { x, z }, night: 0 };
    const id = life.pairAct(a, b, 'strangers');
    assert.ok(id);
    const A = PAIR_ACTS.find((p) => p.id === id);
    assert.equal(a.state, 'idle');
    assert.equal(a.ai.chatWith, b);
    assert.equal(b.ai.chatWith, a);
    step(A.steps.length * LIFE_CFG.STEP_GAP + 0.6);
    for (let i = 0; i < A.steps.length; i++) {
        const [who, , lines] = A.steps[i];
        const p = who === 'b' ? b : a;
        assert.ok(said.some((q) => q.ped === p && lines.includes(q.text)), `${id} step ${i}`);
    }
});

test('acts keep to their time of day and who they are for', () => {
    const { sys, life, x, z } = setup();
    const a = sys.spawnPersonAt(x, z, 'older'), b = sys.spawnPersonAt(x + 1, z, 'older');
    for (let i = 0; i < 200; i++) {
        const id = life.pairAct(a, b, 'friends', { night: 1 });
        const A = PAIR_ACTS.find((p) => p.id === id);
        assert.notEqual(A.w, 'day', id);
        assert.ok(!A.who || A.who.includes('older'), id);
    }
});

test('groups and passers-by near you do things together on their own, and people do little things alone', () => {
    const { sys, life, x, z, said, step, lifeCtx } = setup();
    const people = [];
    for (let i = 0; i < 6; i++) { const p = sys.spawnPersonAt(x + (i % 3), z + (i < 3 ? 0 : 1.5)); p.state = 'walking'; people.push(p); }
    life.pairT = 0;
    life.momentT = 0;
    const solo = new Set(SOLO_ACTS.flatMap((S) => [...S.lines, ...(S.then ? S.then[1] : [])]));
    const pair = new Set(PAIR_ACTS.flatMap((P) => P.steps.flatMap((s) => s[2])));
    for (let t = 0; t < 60 && !(said.some((q) => pair.has(q.text)) && said.some((q) => solo.has(q.text))); t++) {
        if (t % 4 === 0) { life.pairT = 0; life.momentT = 0; }
        // (you walk along with them: left where they started, they wander out of range and nothing more can happen)
        lifeCtx.player.x = people.reduce((a, p) => a + p.mesh.position.x, 0) / people.length;
        lifeCtx.player.z = people.reduce((a, p) => a + p.mesh.position.z, 0) / people.length;
        step(1);
    }
    assert.ok(said.some((q) => pair.has(q.text)), 'a pair act');
    assert.ok(said.some((q) => solo.has(q.text)), 'a solo act');
    assert.ok(life.stats().acted >= 2);
});
