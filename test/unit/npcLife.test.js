import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import * as THREE from 'three';
import { CityNav } from '../../js/game/cityNav.js';
import { PedestrianSystem } from '../../js/game/pedestrians.js';
import { TROUPES } from '../../js/game/pedestrianScenes.js';
import { DISTRICTS, DISTRICT_TYPES } from '../../js/game/districts.js';
import { NpcLife, pickConversation } from '../../js/game/npcLife.js';
import { BARKS, CONVERSATIONS } from '../../js/game/npcLines.js';
import { NOTICES, WALK_THROUGH, MOMENT_LINES } from '../../js/game/npcNotices.js';
import { NpcVoices } from '../../js/game/npcVoice.js';

const nav = new CityNav(JSON.parse(fs.readFileSync(new URL('../../js/game/data/cityNav.json', import.meta.url), 'utf8')));

function setup() {
    const sys = new PedestrianSystem({ scene: new THREE.Scene(), nav, pedestrians: [] });
    const node = nav.nearestWalkNode(0, 0, 500);
    const x = nav.nodeX[node], z = nav.nodeZ[node];
    const said = [], cuts = [], screams = [];
    let speaking = null;
    const life = new NpcLife({
        sys,
        say: (ped, text, o) => { said.push({ ped, text, o }); speaking = ped; },
        cut: (ped) => { cuts.push(ped); const was = speaking === ped; if (was) speaking = null; return was; },
        scream: (ped) => screams.push(ped)
    });
    const lifeCtx = { player: { x: x + 2, z }, onFoot: true, gun: false, aim: null, night: 0, districtType: () => 'PARK', stunt: false, quiet: false };
    const ctx = { center: { x, z }, playerPos: { x: x + 2, z }, playerOnFoot: true, vehicles: [] };
    life.momentT = 1e9;      // (a random sneeze mid-test; the one test about moments turns them on)
    const step = (sec) => { for (let i = 0; i < sec * 60; i++) { sys.update(1 / 60, ctx); life.update(1 / 60, lifeCtx); } };
    return { sys, life, x, z, node, said, cuts, screams, ctx, lifeCtx, step };
}

test('every bark list and conversation has something to say, and every conversation is a back-and-forth', () => {
    for (const [k, list] of Object.entries(BARKS)) assert.ok(list.length >= 3, k);
    for (const c of CONVERSATIONS) { assert.ok(c.l.length >= 2, c.l[0]); assert.ok(c.t.length); }
    assert.ok(CONVERSATIONS.length >= 60);
});

test('conversations suit who has them and when', () => {
    for (let i = 0; i < 200; i++) {
        const c = pickConversation(['bars'], 0);
        assert.notEqual(c.w, 'night');
    }
    let downtown = 0;
    for (let i = 0; i < 200; i++) if (pickConversation(['bars'], 1).t.includes('bars')) downtown++;
    assert.ok(downtown > 100, `${downtown}`);
});

test('every activity in the district tables exists, and every district has something new by day', () => {
    const known = new Set([...Object.keys(TROUPES), 'hang', 'picnic', 'sunbathe', 'sleepGrass', 'study', 'beerPong', 'party', 'yardwork', 'smoke', 'drink', 'vomit', 'passedOut', 'queue', 'fight', 'arrest']);
    for (const d of DISTRICTS) {
        for (const t of [d.def.day, d.def.night]) for (const k of [...Object.keys(t.spots), ...Object.keys(t.street)]) assert.ok(known.has(k), `${d.type}: ${k}`);
        assert.ok([...Object.keys(d.def.day.spots), ...Object.keys(d.def.day.street)].some((k) => TROUPES[k]), d.type);
    }
    assert.ok(Object.keys(DISTRICT_TYPES).length > 5);
});

test('every activity spawns, runs, draws its props and poses without error, and ends cleanly', () => {
    for (const key of Object.keys(TROUPES)) {
        const { sys, x, z, node, step, ctx } = setup();
        const def = TROUPES[key];
        const night = def.only === 'night' ? 1 : 0;
        ctx.night = night;
        const n = def.where === 'spot'
            ? sys.scenes._spawnTroupe(key, x, z, 0.4, 0, 'adult')
            : sys.scenes.spawnStreet(key, node, 'adult');
        assert.ok(n > 0, key);
        const s = [...sys.scenes.scenes].find((q) => q.key === key);
        assert.ok(s, key);
        step(8);
        assert.ok(!Number.isNaN(s.members[0].mesh.userData.rig.shoulderR.rotation.x), key);
        // nothing unknown to the renderer
        for (const m of s.members) for (const b of m.mesh.userData.rig.bindings) assert.ok(sys.renderer.meshes[b.part], `${key}: ${b.part}`);
        for (const pr of s.props) for (const b of pr.mesh.userData.rig.bindings) assert.ok(sys.renderer.meshes[b.part], `${key}: ${b.part}`);
        for (const m of s.members.slice()) if (m.state === 'activity') assert.notEqual(m.ai.pose, undefined);
        sys.scenes._end(s);
        assert.ok(!sys.scenes.scenes.has(s));
    }
});

test('a game of catch gets thrown and caught', () => {
    const { sys, x, z, step } = setup();
    sys.scenes._spawnTroupe('frisbee', x, z, 0.4, 0, 'adult');
    const s = [...sys.scenes.scenes][0];
    let flown = false;
    for (let i = 0; i < 40 && !flown; i++) { step(0.25); flown = s.ball.visible; }
    assert.ok(flown, 'the disc got thrown');
    const turn = s.turn;
    step(3);
    assert.ok(s.turn > turn, 'and it went round');
});

test('people together talk in turns, facing whoever has the floor', () => {
    const { sys, life, x, z, said, step } = setup();
    sys.scenes._spawnTroupe('neighbors', x, z, 0.4, undefined, 'adult');
    const s = [...sys.scenes.scenes][0];
    step(12);
    const lines = said.filter((q) => s.members.includes(q.ped) && CONVERSATIONS.some((c) => c.l.includes(q.text)));   // (not a phone call one of them was on)
    assert.ok(lines.length >= 2, `${lines.length} lines`);
    assert.notEqual(lines[0].ped, lines[1].ped, 'they take turns');
    assert.ok(life.spoke > 0);
});

test('dying cuts them off: a line in progress stops, a head shot says nothing, a friend goes to them', () => {
    const { sys, life, x, z, said, cuts, step } = setup();
    sys.scenes._spawnTroupe('neighbors', x, z, 0.4, undefined, 'adult');
    const [a, b] = [...sys.scenes.scenes][0].members;
    life.rand = () => 0.1;      // (a friend doesn't always go to them)
    step(0.2);
    a.ai.talk.speaker = a;
    life.sayFn(a, 'I was just saying', { secs: 3 });
    const cv = a.ai.talk;
    sys.startShotDeath(a, { x, y: 1, z, dirX: 1, dirY: 0, dirZ: 0 });     // (the hook isn't wired up here; game.html's onDeath calls this)
    life.died(a, {});
    assert.ok(cuts.includes(a), 'cut off');
    assert.equal(said.filter((q) => q.ped === a && BARKS.deathCut.includes(q.text)).length, 0, 'no last words on top of what they were saying');
    assert.ok(!life.convos.has(cv));
    assert.equal(b.state, 'fleeing');
    assert.equal(b.ai.react.kind, 'help');
    step(0.5);
    assert.ok(said.some((q) => q.ped === b && BARKS.mourn.includes(q.text)), 'and they cry out');

    const c = sys.spawnPersonAt(x + 1, z);
    life.died(c, {});
    assert.ok(said.some((q) => q.ped === c && BARKS.deathCut.includes(q.text)), 'a last line');
    const n = cuts.length;
    step(1.1);
    assert.ok(cuts.length > n, 'and it gets cut off');

    const d = sys.spawnPersonAt(x - 1, z);
    life.died(d, { head: true });
    assert.equal(said.filter((q) => q.ped === d).length, 0, 'not a word');
});

test('a Snag driver only ever says "Snag!", hurt or dying', () => {
    const { sys, life, x, z, said } = setup();
    const a = sys.spawnPersonAt(x + 1, z), b = sys.spawnPersonAt(x - 1, z);
    a.style = b.style = 'snag';
    life.hurt(a, 'shot');
    life.died(b, { impact: true });
    assert.deepEqual(said.filter((q) => q.ped === a || q.ped === b).map((q) => q.text), ['Snag!', 'Snag!']);
});

test('startled people do not all do the same thing, and all run in the end', () => {
    const { sys, x, z, step } = setup();
    const kinds = new Set(), people = [];
    for (let i = 0; i < 60; i++) {
        const p = sys.spawnPersonAt(x + 14 + (i % 8), z + (i >> 3));
        sys.startle(p, x, z);
        if (p.ai.react) kinds.add(p.ai.react.kind);
        people.push(p);
    }
    assert.ok(kinds.has('flinch') && kinds.size >= 3, [...kinds].join());
    step(25);
    assert.ok(people.every((p) => !p.ai.react), 'nobody stays frozen');
});

test('being held or knocked down is not interrupted by a fright', () => {
    const { sys, x, z } = setup();
    const p = sys.spawnPersonAt(x + 1, z);
    sys.knockDown(p, 1, 0, 2);
    assert.equal(sys.startle(p, x, z), false);
    assert.equal(p.state, 'downed');
});

test('a gun aimed at someone: hands up, a word, then they go', () => {
    const { sys, x, z, said, lifeCtx, step } = setup();
    const p = sys.spawnPersonAt(x + 10, z);
    p.state = 'idle';
    p.ai.timer = 20;
    lifeCtx.player = { x, z };
    lifeCtx.gun = true;
    lifeCtx.aim = { x: 1, z: 0 };
    let up = false;
    for (let i = 0; i < 12 && !up; i++) { lifeCtx.aim = { x: (p.mesh.position.x - x) / Math.hypot(p.mesh.position.x - x, p.mesh.position.z - z), z: (p.mesh.position.z - z) / Math.hypot(p.mesh.position.x - x, p.mesh.position.z - z) }; step(0.2); up = !!(p.ai.react && p.ai.react.kind === 'surrender'); }
    assert.ok(up, 'hands up');
    assert.ok(said.some((q) => q.ped === p && BARKS.aimedAt.includes(q.text)));
    step(8);
    assert.ok(!p.ai.react);
});

test('walked into three times, a fighter squares up', () => {
    const { sys, life, x, z, said, step } = setup();
    const p = sys.spawnPersonAt(x + 1, z);
    p.ai.fighter = true;
    for (let i = 0; i < 3; i++) { life.bumped(p); step(2.6); }
    assert.ok(said.filter((q) => q.ped === p).length >= 2);
    assert.equal(p.state, 'fighting');
});

test('the crowd stops to watch a fight, and no one gets told twice in a breath', () => {
    const { sys, life, x, z, said, step } = setup();
    const p = sys.spawnPersonAt(x + 3, z);
    p.state = 'idle';
    p.ai.timer = 10;
    life.event('fight', x, z);
    life.event('fight', x, z);
    assert.ok(p.ai.emote, 'a gesture');
    assert.ok(p.ai.gazeT > 0, 'staring');
    step(1.5);
    assert.ok(said.length <= 2);
});

test('a panicking crowd takes turns: only the hurt and dying talk over it', () => {
    const { sys, life, x, z, said } = setup();
    const a = sys.spawnPersonAt(x + 1, z), b = sys.spawnPersonAt(x + 2, z), c = sys.spawnPersonAt(x + 3, z);
    assert.ok(life.bark(a, 'scared'));
    assert.equal(life.bark(b, 'scared'), false);
    life.hurt(c, 'shot');
    assert.ok(said.some((q) => q.ped === c && q.o.urgent));
});

test('a pose change blends instead of snapping', () => {
    const { sys, x, z, step } = setup();
    const p = sys.spawnPersonAt(x + 8, z);
    p.state = 'idle';
    p.ai.timer = 20;
    step(1);
    const rig = p.mesh.userData.rig, before = rig.shoulderR.rotation.x;
    p.ai.emote = null;
    p.state = 'fleeing';
    p.ai.react = { kind: 'surrender', pose: 'handsUp', t: 5, x, z };
    step(1 / 60);
    const first = rig.shoulderR.rotation.x;
    assert.ok(Math.abs(first - before) < 0.4, `${before} -> ${first}`);
    step(0.5);
    assert.ok(rig.shoulderR.rotation.x < -2.1, `${rig.shoulderR.rotation.x}`);
});

test('gestures finish, and leave the arms as they were', () => {
    const { sys, x, z, step } = setup();
    const p = sys.spawnPersonAt(x + 8, z);
    p.state = 'idle';
    p.ai.timer = 20;
    p.ai.fidgetT = 100;
    p.ai.phone = false;       // (stood idle, a phone holds that arm up)
    for (const type of ['wave', 'nod', 'shake', 'laugh', 'shrug', 'facepalm', 'handsHead', 'coverMouth', 'point', 'fist', 'clap', 'cheer', 'handsUp', 'film', 'crossArms', 'scratch', 'watch', 'stretchUp', 'handsHips', 'lookBack', 'phoneCheck', 'yawn']) {
        sys.emote(p, type, 0.6);
        step(0.3);
        assert.ok(p.ai.emote, type);
        step(0.4);
        assert.equal(p.ai.emote, null, type);
        assert.ok(Math.abs(p.mesh.userData.rig.shoulderR.rotation.x) < 0.9, type);      // (hanging, or on a hip, or folded)
    }
});

test('notices: every one has words and a known gesture for everyone, and every walk-through belongs to a scene', () => {
    const { sys, x, z } = setup();
    const p = sys.spawnPersonAt(x + 8, z);
    p.state = 'idle'; p.ai.timer = 500; p.ai.fidgetT = 1e4; p.ai.phone = false;
    const rig = p.mesh.userData.rig;
    for (const [id, N] of Object.entries(NOTICES)) {
        assert.ok(N.lines.any && N.lines.any.length >= 2, id);
        assert.ok(N.emote.any, id);
        assert.ok(N.range > 0 && N.gap > 0 && N.who > 0, id);
        for (const type of Object.values(N.emote)) {
            // A gesture that isn't drawn would be a person standing there saying it with a straight face
            const before = rig.neck.rotation.x + rig.shoulderR.rotation.x + rig.shoulderL.rotation.x + rig.body.position.y + rig.torso.rotation.x;
            sys.emote(p, type, 2);
            const moved = [];
            for (let i = 0; i < 40; i++) { sys._animate(p, 1 / 60); moved.push(rig.neck.rotation.x + rig.neck.rotation.y + rig.shoulderR.rotation.x + rig.shoulderL.rotation.x + rig.body.position.y + rig.torso.rotation.x); }
            assert.ok(Math.max(...moved.map((m) => Math.abs(m - before))) > 0.03, `${id}: ${type}`);
            p.ai.emote = null;
        }
    }
    const known = new Set([...Object.keys(TROUPES), 'picnic', 'sunbathe', 'sleepGrass', 'study', 'beerPong', 'party', 'yardwork', 'loiter', 'queue', 'passedOut']);
    for (const k of Object.keys(WALK_THROUGH)) assert.ok(known.has(k), k);
    for (const [k, l] of Object.entries(MOMENT_LINES)) assert.ok(l.length >= 2, k);
});

test('notice: each kind of person takes it their own way, and it does not repeat straight away', () => {
    const { sys, life, x, z, said, lifeCtx, step } = setup();
    lifeCtx.player = { x, z };
    const old = sys.spawnPersonAt(x + 3, z, 'older'), party = sys.spawnPersonAt(x + 5, z, 'partier');
    for (const q of [old, party]) { q.state = 'idle'; q.ai.timer = 100; }
    step(0.1);
    life.rand = () => 0.5;
    said.length = 0;      // (a hello from before doesn't count)
    assert.equal(life.notice('stunt'), 2);
    assert.equal(life.notice('stunt'), 0, 'cooling down');
    step(0.7);
    const line = said.find((q) => q.ped === old);
    assert.ok(line && NOTICES.stunt.lines.older.includes(line.text), 'the nearest, an older person, tells you off');
    assert.equal(old.ai.emote.type, 'fist');
    assert.equal(party.ai.emote.type, 'cheer');
});

test('notice: nobody there, nobody says anything, and it comes up again when someone is', () => {
    const { life, lifeCtx, step, x, z, sys } = setup();
    lifeCtx.player = { x, z };
    step(0.05);
    for (const q of [...sys.pedestrians]) sys.removePed(q);
    assert.equal(life.notice('horn'), 0);
    const p = sys.spawnPersonAt(x + 2, z);
    p.state = 'idle'; p.ai.timer = 50;
    assert.equal(life.notice('horn'), 1);
});

test('things you keep doing come up one at a time', () => {
    const { life, x, z, sys, lifeCtx, step, said } = setup();
    lifeCtx.player = { x, z };
    const p = sys.spawnPersonAt(x + 2, z);
    p.state = 'idle'; p.ai.timer = 50;
    lifeCtx.doing = () => ['shovel', 'sprint'];
    step(1);
    assert.equal(said.filter((q) => NOTICES.shovel.lines.any.includes(q.text) || NOTICES.sprint.lines.any.includes(q.text)).length, 1);
    assert.ok(life.noticeAt.shovel > life.time);
});

test('stared at: a word, then they have had enough', () => {
    const { x, z, sys, lifeCtx, step, said } = setup();
    lifeCtx.player = { x, z };
    lifeCtx.view = { x: 1, z: 0 };
    lifeCtx.speed = 0;
    const p = sys.spawnPersonAt(x + 3, z);
    p.state = 'idle'; p.ai.timer = 500; p.ai.phone = false;
    step(3.6);
    assert.ok(said.some((q) => q.ped === p && NOTICES.staring.lines.any.concat(NOTICES.staring.lines[p.style] || []).includes(q.text)), 'can I help you?');
    step(4);
    assert.equal(p.state, 'fleeing', 'walks off');
    assert.ok(p.ai.fleeSpeed > 0 && p.ai.fleeSpeed < 4, 'not running');
});

test('walking through a game: someone says so, once in a while', () => {
    const { x, z, sys, lifeCtx, step, said } = setup();
    sys.scenes._spawnTroupe('cornhole', x, z, 0.4, 0, 'adult');
    const s = [...sys.scenes.scenes][0], m = s.members[0];
    step(0.5);
    lifeCtx.player = { x: m.mesh.position.x + 1, z: m.mesh.position.z };
    step(1);
    const n = said.filter((q) => WALK_THROUGH.cornhole.includes(q.text)).length;
    assert.equal(n, 1);
    step(2);
    assert.equal(said.filter((q) => WALK_THROUGH.cornhole.includes(q.text)).length, 1, 'once');
});

test('head on, two walkers do the sidewalk dance and carry on', () => {
    const { life, x, z, sys, said, lifeCtx, step } = setup();
    lifeCtx.player = { x, z };
    const a = sys.spawnPersonAt(x + 6, z), b = sys.spawnPersonAt(x + 7, z);
    a.ai.yaw = Math.PI / 2; b.ai.yaw = -Math.PI / 2;
    life.rand = () => 0.1;
    life._meet([a, b]);
    assert.ok(a.ai.sidestep && b.ai.sidestep, 'both step');
    assert.equal(a.ai.sidestep.ex, b.ai.sidestep.ex, 'the same way');
    step(0.5);
    assert.ok(said.some((q) => MOMENT_LINES.excuse.includes(q.text)));
    step(3);
    assert.ok(!a.ai.sidestep);
    assert.notEqual(a.state, 'idle', 'and they carry on');
});

test('little moments only ever happen to someone near, and everyone gets over them', () => {
    const { life, x, z, sys, lifeCtx, step, said } = setup();
    lifeCtx.player = { x, z };
    // (seeded from the start, the people's own randomness too: unseeded, one run in three or so never drew one of the three)
    let seed = 12345;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    life.rand = rnd;
    const mathRandom = Math.random;
    Math.random = rnd;
    const people = [];
    try {
        for (let i = 0; i < 10; i++) { const p = sys.spawnPersonAt(x + 3 + i, z + (i % 3)); people.push(p); }
        // (until each of the three has come up, at most 400 rounds: ~90 is typical)
        const seen = (key) => said.some((q) => MOMENT_LINES[key].includes(q.text));
        // (you stay among them: left where they started, they wander out of range and nothing more can happen)
        const keepNear = () => {
            const live = people.filter((p) => !p.isDead);
            if (!live.length) return;
            lifeCtx.player.x = live.reduce((a, p) => a + p.mesh.position.x, 0) / live.length;
            lifeCtx.player.z = live.reduce((a, p) => a + p.mesh.position.z, 0) / live.length;
        };
        for (let i = 0; i < 400 && !(i >= 90 && ['sneeze', 'keys', 'watch'].every(seen)); i++) { keepNear(); life.momentT = 0; step(0.4); }
    } finally { Math.random = mathRandom; }
    const texts = said.map((q) => q.text);
    for (const key of ['sneeze', 'keys', 'watch']) assert.ok(MOMENT_LINES[key].some((t) => texts.includes(t)), key);
    step(5);
    assert.ok(people.every((p) => p.isDead || p.state !== 'idle' || p.ai.timer < 40));
});

test('voice: a clip that failed to load, or speech that never reports its end, does not silence everyone after it', () => {
    let now = 1000;
    const clip = { ended: false, paused: false, error: { code: 4 } };
    const v = new NpcVoices({ synth: null, Utterance: null, AudioCtor: null, storage: null, now: () => now });
    v.audio = clip;
    assert.equal(v.speaking, false, 'failed clip');
    clip.error = null;
    v.sayAt = now;
    assert.equal(v.speaking, true);
    now += 20000;
    assert.equal(v.speaking, false, 'stuck');
});

test('voice: a line is only stopped by cutting its own speaker', () => {
    let cancelled = 0, on = false;
    const synth = { speaking: false, pending: false, cancel() { cancelled++; on = false; this.speaking = false; }, getVoices: () => [{ name: 'Zira', lang: 'en-US' }], speak() { on = true; this.speaking = true; } };
    class U { constructor(t) { this.text = t; } }
    const v = new NpcVoices({ synth, Utterance: U, AudioCtor: null, storage: null });
    const a = {}, b = {};
    v.say('hello there', { seed: 1, who: a });
    assert.equal(v.cut(b), false);
    assert.equal(cancelled, 0);
    assert.equal(v.cut(a), true);
    assert.equal(cancelled, 1);
    assert.equal(on, false);
    assert.equal(v.cut(a), false);
});
