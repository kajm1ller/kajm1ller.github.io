import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepare, classify, plainDoorSpot, markPartyWalls, buildBuilding, Acc } from '../../js/game/realBuildings.js';
import { buildPlan, buildUnit, interiorProfile, toLocal } from '../../js/game/interiorPlan.js';

const data = JSON.parse(readFileSync(new URL('../../js/game/data/buildings.json', import.meta.url)));
const looks = JSON.parse(readFileSync(new URL('../../js/game/data/buildingLooks.json', import.meta.url)));
const all = Object.keys(data).map((id) => prepare(id, data[id], looks[id])).filter(Boolean);
markPartyWalls(all);

/** Walks a plan from its door with a 0.8 m wide body: which rooms can be reached without going through anything. */
function walk(P) {
    if (P.b.area > 700) {
        const got = new Set([P.portals.find((o) => o.out).room]);
        for (let more = true; more;) { more = false; for (const d of P.doors) if (got.has(d.a) !== got.has(d.b)) { got.add(d.a); got.add(d.b); more = true; } }
        return got;
    }
    const S = 0.15, seen = new Set(), key = (i, j, y) => `${i},${j},${y.toFixed(1)}`;
    const q = [[0, 0, P.entry.y]];
    seen.add(key(...q[0]));
    const reached = new Set();
    let n = 0;
    while (q.length && n++ < 200000) {
        const [i, j, y] = q.pop(), u = P.entry.u + i * S, v = P.entry.v + j * S;
        for (const r of P.rooms) if (u >= r.u0 && u <= r.u1 && v >= r.v0 && v <= r.v1 && y >= r.y - 0.3 && y <= r.y + r.h) reached.add(r);
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const a = u + di * S, b = v + dj * S, f = P.floorAt(a, b, y);
            if (f === null || Math.abs(f - y) > 0.7 || P.blocked(a, b, f)) continue;
            const k = key(i + di, j + dj, f);
            if (!seen.has(k)) { seen.add(k); q.push([i + di, j + dj, f]); }
        }
    }
    return reached;
}
const planOf = (b) => buildPlan(b, classify(b), plainDoorSpot(b));

test('every building that should have an inside gets one, and you can reach all of it', () => {
    const counts = {}, bad = [], step = process.env.INTERIORS_ALL ? 1 : 37;
    let none = 0;
    all.forEach((b, i) => {
        const c = classify(b), p = interiorProfile(b, c.kind);
        if (!p) return;
        counts[p] = (counts[p] || 0) + 1;
        if (i % step) return;
        let P;
        try { P = planOf(b); } catch (e) { bad.push(`${b.id} ${p} threw ${e.message}`); return; }
        if (!P) { none++; return; }
        if (P.blocked(P.entry.u, P.entry.v, P.entry.y)) bad.push(`${b.id} ${p}: the door opens into something`);
        const got = walk(P);
        const lost = P.rooms.filter((r) => !got.has(r));
        if (lost.length) bad.push(`${b.id} ${p} ${Math.round(b.area)}m2: can't reach ${lost.map((r) => r.kind + '@' + r.f).join(' ')}`);
        for (const pt of P.portals.filter((o) => o.unit)) {
            const U = buildUnit(P, pt);
            if (walk(U).size !== U.rooms.length) bad.push(`${b.id} flat ${pt.unit.label}: rooms cut off`);
            if (!U.rooms.some((r) => r.kind === 'bedroom')) bad.push(`${b.id} flat ${pt.unit.label}: no bedroom`);
        }
    });
    console.log(counts, 'no rooms', none, 'problems', bad.length);
    assert.deepEqual(bad.slice(0, 25), []);
});

test('every door you can see leads somewhere: built, reachable from outside, into rooms', () => {
    const acc = new Acc(), inside = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
    const blocked = [], noRooms = [];
    for (const b of all) {
        buildBuilding(acc, b);
        acc.m.clear();
        if (!interiorProfile(b, classify(b).kind)) continue;
        assert.ok(b.door, `${b.id} has no door`);
        const x = b.door.x + b.door.nx * 0.9, z = b.door.z + b.door.nz * 0.9;
        if (b.blockedAt(b, x, z)) blocked.push(b.id);
        if (b.area < 14 && !buildPlan(b, classify(b), b.door)) noRooms.push(b.id);
        assert.ok(!inside(b.ring, x, z) || b.ring.length > 4, `${b.id}: the door faces into its own building`);
    }
    assert.deepEqual(blocked, []);
    assert.deepEqual(noRooms, []);
});

test('the door you leave by is where the door outside is', () => {
    const acc = new Acc();
    let n = 0, off = 0;
    all.forEach((b, i) => {
        buildBuilding(acc, b);
        acc.m.clear();
        if (i % 7 || !interiorProfile(b, classify(b).kind)) return;
        const P = buildPlan(b, classify(b), b.door), o = P.portals.find((q) => q.out), [eu, ev] = toLocal(P.frame, b.door.x, b.door.z);
        n++;
        if (o.side !== 'v0' || Math.abs(o.at - ev) > 1.2 || Math.abs(o.c - eu) > 0.85) off++;
    });
    // (what's left: blocks with their stairwell between the door and the end of the corridor, which get a dark lobby)
    assert.ok(off / n < 0.025, `${off} of ${n} not lined up`);
});

test('a flat opens straight off its corridor', () => {
    const P = planOf(all.find((b) => b.a.bt === 'apartments' && b.area > 400));
    for (const o of P.portals.filter((q) => q.unit)) {
        const U = buildUnit(P, o), back = U.portals.find((q) => q.toHall);
        assert.ok(Math.abs(back.at - o.at) < 0.2, `${o.unit.label}: its door's ${Math.abs(back.at - o.at).toFixed(1)} m from the corridor's`);
        assert.ok(Math.abs(back.c - o.c) < 0.3, `${o.unit.label}: along the wall`);
        assert.equal(back.nu, -o.nu);
        assert.equal(back.nv, -o.nv);
        assert.ok(!U.blocked(U.entry.u, U.entry.v, U.entry.y));
    }
});

test('wings of an L or U shaped block get corridors too, all joined up', () => {
    const P = planOf(all.find((b) => b.id === '182150745'));   // University Courts: a long block with wings
    const halls = P.rooms.filter((r) => r.kind === 'hall' && r.f === 0);
    assert.ok(halls.some((h) => h.u1 - h.u0 > h.v1 - h.v0) && halls.some((h) => h.v1 - h.v0 > h.u1 - h.u0), 'corridors both ways');
    const got = new Set([P.portals.find((o) => o.out).room]);
    for (let more = true; more;) { more = false; for (const d of P.doors) if (got.has(d.a) !== got.has(d.b)) { got.add(d.a); got.add(d.b); more = true; } }
    assert.equal(P.rooms.filter((r) => !got.has(r)).length, 0);
    // no flat's door stands in a passage to a wing, and no two rooms on a floor overlap
    for (const a of P.rooms) for (const b of P.rooms) {
        if (a === b || a.f !== b.f || a.stair || b.stair) continue;
        assert.ok(!(a.u0 < b.u1 - 0.2 && a.u1 > b.u0 + 0.2 && a.v0 < b.v1 - 0.2 && a.v1 > b.v0 + 0.2), `${a.kind} and ${b.kind} overlap`);
    }
});

test('corridors have people in them, and a big house stops at four bedrooms upstairs', () => {
    const H = planOf(all.find((b) => b.id === '417745074'));
    assert.ok(H.rooms.filter((r) => r.kind === 'bedroom' && r.f === 1).length <= 4);
    const A = planOf(all.find((b) => b.a.bt === 'apartments' && b.area > 400));
    assert.ok(A.spots.some((s) => s.room.kind === 'hall'), 'nowhere to stand in the corridor');
});

test('the university, fast food, hand-built models and open structures are left alone', () => {
    const profile = (b) => interiorProfile(b, classify(b).kind);
    for (const b of all) {
        if (b.a.amenity === 'fast_food' || b.a.bt === 'university' || b.a.model || b.a.bt === 'roof') assert.equal(profile(b), null, b.id);
    }
    assert.equal(profile(all.find((b) => /Taco Bell/.test(b.a.nm || ''))), null);
});

test('houses have a couch, a bed and a kitchen and at most two floors', () => {
    let n = 0;
    for (const b of all.filter((o) => o.a.bt === 'house' && o.area > 110).slice(0, 60)) {
        const P = planOf(b);
        if (!P || P.profile !== 'house') continue;
        n++;
        assert.ok(Math.max(...P.rooms.map((r) => r.f)) <= 1, b.id);
        for (const k of ['living', 'kitchen', 'bedroom', 'bath']) assert.ok(P.rooms.some((r) => r.kind === k), `${b.id} no ${k}: ${P.rooms.map((r) => r.kind)}`);
        assert.ok(P.spots.some((s) => s.kind === 'sit'), `${b.id} nowhere to sit`);
    }
    assert.ok(n > 30, `only ${n}`);
});

test('apartment blocks are corridors of doors, each flat one bedroom and a larger living room', () => {
    const P = planOf(all.find((b) => b.a.bt === 'apartments' && b.area > 400));
    const doors = P.portals.filter((o) => o.unit);
    assert.ok(doors.length >= 6, `${doors.length} doors`);
    const U = buildUnit(P, doors[0]), area = (r) => (r.u1 - r.u0) * (r.v1 - r.v0);
    assert.equal(U.rooms.filter((r) => r.kind === 'bedroom').length, 1);
    assert.ok(area(U.rooms.find((r) => r.kind === 'living')) > area(U.rooms.find((r) => r.kind === 'bedroom')));
});
