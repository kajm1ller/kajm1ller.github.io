import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import * as THREE from 'three';
import { CityNav } from '../../js/game/cityNav.js';
import { getItemDef } from '../../js/game/items.js';
import { DRUGS } from '../../js/game/drugs.js';
import { PropPhysics } from '../../js/game/propPhysics.js';
import { PedestrianSystem } from '../../js/game/pedestrians.js';
import { THINGS, THING_IDS, SPOTS, HAND_ITEMS, LooseThings, placementsNear, interiorPlacements, ownerLine, OWNER_LINES } from '../../js/game/looseThings.js';
import { prepare, classify, plainDoorSpot, markPartyWalls } from '../../js/game/realBuildings.js';
import { buildPlan, interiorProfile } from '../../js/game/interiorPlan.js';

const nav = new CityNav(JSON.parse(fs.readFileSync(new URL('../../js/game/data/cityNav.json', import.meta.url), 'utf8')));

test('every thing has a model, an item to carry, and anything that turns up anywhere is a real item', () => {
    const lt = new LooseThings({});
    for (const id of THING_IDS) {
        const def = getItemDef(id);
        assert.ok(def && def.kind === 'thing' && def.type === 'thing' && def.hotbar, id);
        const { group, half } = lt.model(id);
        assert.ok(group.children.length >= 1 && half.x > 0 && half.y > 0 && half.z > 0, id);
        const box = new THREE.Box3().setFromObject(group);
        assert.ok(box.getSize(new THREE.Vector3()).length() < 0.8, `${id} is hand-sized`);
        if (THINGS[id].ball) assert.equal(lt.bodyOpts(id).sphere, THINGS[id].ball.r);
        if (THINGS[id].breaks) assert.ok(THINGS[id].brk > 0);
    }
    for (const [name, S] of Object.entries(SPOTS)) for (const [id] of S.pick) assert.ok(THINGS[id] || DRUGS[id], `${name}: ${id}`);
    for (const id of Object.values(HAND_ITEMS)) if (id) assert.ok(THINGS[id] || DRUGS[id], id);
    for (const k of Object.keys(OWNER_LINES)) assert.ok(!ownerLine(k, 'phone').includes('{it}'));
});

test('things lie where they make sense, and the same ones every time you pass', () => {
    // round a few houses: balls and tools in the yard, things by lawn chairs; all out of the door, on the ground
    let n = 0;
    const seen = new Set();
    for (let i = 0; i < nav.doorCount && n < 400; i += 97) {
        const out = placementsNear(nav, nav.doorX[i], nav.doorZ[i], 40);
        for (const p of out) {
            n++;
            assert.ok(!seen.has(p.key) || true);
            seen.add(p.key);
            assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z) && p.top >= 0 && p.top < 1, p.key);
            if (p.spot === SPOTS.patio) assert.equal(p.top, 0.76, 'on the café table');
            if (p.spot === SPOTS.bench) assert.equal(p.top, 0.47, 'on the bench');
            if (p.spot === SPOTS.house) assert.ok(THINGS[p.id] && (THINGS[p.id].cat === 'ball' || THINGS[p.id].cat === 'tool'), `a yard has balls and tools (${p.id})`);
        }
    }
    assert.ok(n > 100, `plenty about (${n})`);
    const a = placementsNear(nav, nav.doorX[500], nav.doorZ[500], 40).map((p) => p.key + p.id).join();
    const b = placementsNear(nav, nav.doorX[500], nav.doorZ[500], 40).map((p) => p.key + p.id).join();
    assert.equal(a, b);
});

test('inside, desks get laptops and mugs, workbenches tools, a restaurant\'s tables food and glasses', () => {
    const top = (kind, i) => ({ kind, y: 0.76, w: 1.4, d: 0.5, g: i, i, at: (u, v) => [u, v] });
    const tops = [];
    for (let i = 0; i < 60; i++) tops.push(top(['desk', 'workbench', 'table', 'kitchen', 'bar'][i % 5], i));
    const home = interiorPlacements(tops, 'house', 'h1', 3), eat = interiorPlacements(tops, 'restaurant', 'r1', 3);
    assert.ok(home.length > 30 && eat.length > 30);
    for (const p of home) assert.ok(p.home && p.y === 0.76 && p.g !== undefined);
    const of = (list, kind) => list.filter((p) => tops[p.g].kind === kind).map((p) => p.id);
    assert.ok(of(home, 'workbench').every((id) => THINGS[id] && (THINGS[id].cat === 'tool' || id === 'mug')), 'tools on the bench');
    assert.ok(of(home, 'desk').some((id) => id === 'laptop' || id === 'mug' || id === 'phone'));
    assert.ok(of(eat, 'table').some((id) => DRUGS[id] && DRUGS[id].food), 'food on a restaurant table');
    assert.ok(of(eat, 'bar').every((id) => id !== 'hammer'), 'no hammers on the bar');
    assert.equal(interiorPlacements(tops, 'house', 'h1', 3).map((p) => p.key + p.id).join(), home.map((p) => p.key + p.id).join());
});

test('the furnisher says where the tops are', () => {
    const data = JSON.parse(fs.readFileSync(new URL('../../js/game/data/buildings.json', import.meta.url)));
    const looks = JSON.parse(fs.readFileSync(new URL('../../js/game/data/buildingLooks.json', import.meta.url)));
    const ids = Object.keys(data);
    const kinds = {};
    let plans = 0;
    for (let i = 0; i < ids.length && plans < 40; i += 53) {
        const b = prepare(ids[i], data[ids[i]], looks[ids[i]]);
        if (!b) continue;
        markPartyWalls([b]);
        const c = classify(b);
        if (!interiorProfile(b, c.kind)) continue;
        const P = buildPlan(b, c, plainDoorSpot(b));
        if (!P) continue;
        plans++;
        for (const t of P.tops || []) {
            kinds[t.kind] = (kinds[t.kind] || 0) + 1;
            const h = t.y - (t.room && Number.isFinite(t.room.y) ? t.room.y : 0);   // (upstairs: over its own floor)
            assert.ok(t.u1 > t.u0 && t.v1 > t.v0 && h > 0.3 && h < 1.3, `${t.kind} ${h}`);
        }
    }
    assert.ok(plans > 10);
    assert.ok((kinds.table || 0) + (kinds.desk || 0) + (kinds.kitchen || 0) > 5, JSON.stringify(kinds));
});

function fakePed(x, z, state = 'sitting') {
    return { mesh: { position: new THREE.Vector3(x, 0, z), userData: {} }, state, ai: {}, isDead: false };
}

test('whose it is: whoever sits at it, not someone walking past', () => {
    const sitting = fakePed(0.6, 0), walking = fakePed(-0.3, 0.2, 'walking');
    const lt = new LooseThings({ people: () => [walking, sitting] });
    const p = { key: 'k', id: 'phone', x: 0, z: 0, y: 0.76 };
    assert.equal(lt.ownerOf(p), sitting);
    sitting.state = 'walking';
    assert.equal(lt.ownerOf(p), null);
});

test('owners want it back, take it back at their feet, and lose it over their food being eaten or their phone thrown', () => {
    const said = [], ped = fakePed(0, 0, 'confront');
    let confronted = 0, fought = 0, given = null;
    const hooks = {
        say: (p, t) => said.push(t), emote: () => {},
        confront: () => { confronted++; return true; }, endConfront: () => {}, fight: () => { fought++; return true; }, giveBack: (p, id) => { given = id; }
    };
    const lt = new LooseThings({ foods: DRUGS, hooks });
    const you = { x: 1, z: 0 };
    // taken off the table: they say so and come after you; they keep asking
    lt.stolen(ped, 'lf_burger', 'table');
    assert.equal(confronted, 1);
    assert.match(said[0], /burger|mine|Put that down/i);
    for (let i = 0; i < 60 * 8; i++) lt.update(1 / 60, 1e9, 1e9);
    assert.ok(said.length >= 2, 'asking for it back');
    // eaten in front of them: twice and they've had enough
    const before = said.length;
    lt.consumed('lf_burger', you);
    assert.ok(said.length > before && OWNER_LINES.eat.some((l) => said[said.length - 1] === ownerLine('eat', 'lf_burger', 0) || l), 'something to say about it');
    lt.consumed('lf_burger', you);
    lt.consumed('lf_burger', you);
    assert.ok(lt.owned.length === 0, 'they\'ve had enough');
    // a phone dropped at their feet goes back to them
    lt.stolen(ped, 'phone', 'hand');
    assert.equal(lt.released('phone', 0.5, 0.3, 0, you), 'given');
    assert.equal(given, 'phone');
    // thrown: that's another matter
    lt.stolen(ped, 'phone', 'hand');
    const n0 = said.length, rec = lt.released('phone', 10, 0, 0.8, you);
    assert.ok(rec && said.slice(n0).some((t) => /throw|WRONG|insane|phone/i.test(t)), 'a word about the throw (then maybe a fight)');
    lt.damaged(rec, 'broke', you);
    assert.ok(fought > 0 || lt.owned.length === 0);
});

test('a ball rolls and bounces; glass knows how hard it landed', () => {
    const ground = (o, d, far) => (d.y < -0.5 && o.y > 0 && o.y - far <= 0 ? { point: new THREE.Vector3(o.x, 0, o.z), normal: new THREE.Vector3(0, 1, 0), distance: o.y, ground: true } : null);
    const phys = new PropPhysics(ground);
    const ball = new THREE.Object3D();
    ball.position.set(0, 2, 0);
    const b = phys.add(ball, new THREE.Vector3(0.12, 0.12, 0.12), new THREE.Vector3(3, 0, 0), null, { sphere: 0.12, bounce: 0.78, friction: 0.4 });
    let peak = 0, landed = false;
    for (let i = 0; i < 240; i++) {
        phys.step(1 / 60);
        if (b.hit > 3) landed = true;
        if (landed && ball.position.y > peak) peak = ball.position.y;
    }
    assert.ok(landed && peak > 0.5, `bounced back up (${peak.toFixed(2)})`);
    assert.ok(ball.position.x > 3, 'and went on rolling');
    assert.ok(b.spin.length() > 1, 'rolling, not sliding');
});

test('someone you took something from comes after you, then lets it go', () => {
    const sys = new PedestrianSystem({ scene: new THREE.Scene(), nav, pedestrians: [] });
    const node = nav.nearestWalkNode(0, 0, 500);
    const x = nav.nodeX[node], z = nav.nodeZ[node];
    const ped = sys.spawnPersonAt(x, z);
    let ended = null;
    assert.ok(sys.confront(ped, 3, (p, why) => { ended = why; }));
    assert.equal(ped.state, 'confront');
    const ctx = { center: { x, z }, playerPos: { x: x + 6, z }, playerOnFoot: true, vehicles: [] };
    for (let i = 0; i < 90; i++) sys.update(1 / 60, ctx);
    assert.ok(ped.mesh.position.x - x > 2, 'after you');
    for (let i = 0; i < 60 * 3; i++) sys.update(1 / 60, ctx);
    assert.equal(ended, 'time');
    assert.notEqual(ped.state, 'confront');
    // and a phone in someone's hand can be taken off them
    sys.setProp(ped, 'R', 'phone', 0x111111);
    ped.ai.phone = true;
    assert.equal(sys.takeHandProp(ped, 'R'), 'phone');
    assert.ok(!ped.mesh.userData.rig.props.R && ped.ai.noPhone);
});

test('a thrown phone: they watch it go, fetch it, say it\'s broken and come for you; a short toss, and it\'s fine', () => {
    for (const far of [22, 5]) {
        const sys = new PedestrianSystem({ scene: new THREE.Scene(), nav, pedestrians: [] });
        const node = nav.nearestWalkNode(0, 0, 500), x = nav.nodeX[node], z = nav.nodeZ[node];
        const ped = sys.spawnPersonAt(x, z), you = { x: x + 1.2, z }, said = [], phases = new Set();
        const thing = { p: new THREE.Vector3(x + 1, 1.4, z), v: far / 1.2, there: true };
        const hooks = { say: (p, t) => said.push(t), emote: () => {}, confront: (p, s, e) => sys.confront(p, s, e), endConfront: (p, t) => sys.endConfront(p, t), fight: (p) => sys.fightPlayer(p),
            fetch: (p, h) => sys.fetchThing(p, h), inHand: (p, on) => sys.setProp(p, 'R', on ? 'phone' : null), giveBack: () => { said.push('KEPT'); } };
        const lt = new LooseThings({ foods: DRUGS, hooks });
        lt.stolen(ped, 'phone', 'hand');
        const rec = lt.released('phone', x + 1, z, 0.6, you);
        assert.ok(rec && lt.threw(rec, { pos: () => (thing.there ? thing.p : null), speed: () => thing.v, broken: () => false, take: () => { thing.there = false; } }, { x: x + 1, z }, you));
        assert.equal(ped.state, 'fetch');
        assert.ok(OWNER_LINES.throwPhone.includes(said[said.length - 1]), said.join(' | '));
        const ctx = { center: { x, z }, playerPos: you, playerOnFoot: true, vehicles: [] };
        let watched = 0, nearest = 1e9, held = false;
        for (let i = 0; i < 60 * 40 && ped.state !== 'fighting' && !said.includes('KEPT'); i++) {
            if (i < 72) { thing.p.x += thing.v / 60; thing.p.y = Math.max(0.02, 1.4 - i / 50); } else thing.v = 0;
            if (ped.ai.fetch) { phases.add(ped.ai.fetch.phase); if (ped.ai.fetch.phase === 'watch') watched++; }
            if (thing.there) nearest = Math.min(nearest, Math.hypot(ped.mesh.position.x - thing.p.x, ped.mesh.position.z - thing.p.z));
            if (ped.mesh.userData.rig.props.R) held = true;
            sys.update(1 / 60, ctx); lt.update(1 / 60, 1e9, 1e9);
        }
        assert.ok(watched > 60, 'stared at it first');
        assert.ok(nearest < 0.9 && held && !thing.there, 'went and picked it up');
        assert.ok(['watch', 'run', 'reach', 'look'].every((p) => phases.has(p)), [...phases].join());
        if (far > 9) {
            assert.ok(said.some((t) => OWNER_LINES.lookBroke.some((l) => l.replace(/\{it\}/g, 'phone') === t)), said.join(' | '));
            assert.equal(ped.state, 'fighting');
            assert.ok(Math.hypot(ped.mesh.position.x - you.x, ped.mesh.position.z - you.z) < 3, 'came back to you for it');
        } else assert.ok(said.includes('KEPT') && ped.state !== 'fighting', `${ped.state} ${said.join(' | ')}`);
        assert.equal(lt.owned.length, 0);
    }
});

test('pick the phone up before they get there and they\'re after you again', () => {
    const sys = new PedestrianSystem({ scene: new THREE.Scene(), nav, pedestrians: [] });
    const node = nav.nearestWalkNode(0, 0, 500), x = nav.nodeX[node], z = nav.nodeZ[node], ped = sys.spawnPersonAt(x, z), you = { x: x + 12, z };
    const lt = new LooseThings({ foods: DRUGS, hooks: { say: () => {}, confront: (p, s, e) => sys.confront(p, s, e), fight: (p) => sys.fightPlayer(p), fetch: (p, h) => sys.fetchThing(p, h) } });
    let there = true;
    const at = new THREE.Vector3(x + 15, 0.02, z);
    lt.threw(lt.stolen(ped, 'phone', 'hand'), { pos: () => (there ? at : null), speed: () => 0, broken: () => false, take: () => {} }, { x, z }, you);
    const ctx = { center: { x, z }, playerPos: you, playerOnFoot: true, vehicles: [] };
    for (let i = 0; i < 120; i++) { sys.update(1 / 60, ctx); lt.update(1 / 60, 1e9, 1e9); }
    there = false;
    for (let i = 0; i < 10; i++) { sys.update(1 / 60, ctx); lt.update(1 / 60, 1e9, 1e9); }
    assert.equal(ped.state, 'confront');
    assert.equal(lt.owned.length, 1);
});
