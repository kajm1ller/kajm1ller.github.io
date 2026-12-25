import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Towns, TOWN_REGIONS, TOWN_LIFE, SPECIALS, townScale, specialsOf, regionDef } from '../../js/game/towns.js';
import { districtAt, setTownRegions, districtProfile } from '../../js/game/districts.js';
import { DistrictStreamer } from '../../js/game/districtStreaming.js';
import { CityNav } from '../../js/game/cityNav.js';
import { TROUPES } from '../../js/game/pedestrianScenes.js';
import { STOCK, PRICES, MENUS, menuPrice, shopGoods } from '../../js/game/shopGoods.js';
import { THINGS, interiorPlacements } from '../../js/game/looseThings.js';
import { DRUGS } from '../../js/game/drugs.js';
import { prepare, classify, plainDoorSpot } from '../../js/game/realBuildings.js';
import { buildPlan } from '../../js/game/interiorPlan.js';
import { localWords } from '../../js/game/towns.js';
import { openingLine, chatReply } from '../../js/game/npcTalk.js';
import { regionLook, isPaved, regionThings, regionKinds } from '../../js/game/townLooks.js';
import { getItemDef } from '../../js/game/items.js';
import { divide, REGIONS } from '../../tools/ohio/buildOhioTowns.mjs';
import { cut, join } from '../../tools/ohio/buildOhioNav.mjs';
import { fill, quota, KINDS } from '../../tools/ohio/townBusinesses.mjs';

const T = { id: 0, name: 'Testville', place: 'village', pop: 900, x: 100500, z: 50500, box: [100000, 50000, 101000, 51000], n: [], c: [] };
function world() {
    const t = new Towns();
    t.setIndex({ cell: 100, block: 32000, blocks: ['3_1'], regions: REGIONS, towns: [{ ...T }, { ...T, id: 1, name: 'Bigtown', pop: 800000 }] });
    // block 3_1 starts at (96000, 32000): one row of each town's seven regions
    const runs = [], P = 320, row = 185;
    runs.push(0, row * P + 40);
    for (let r = 0; r < 14; r++) runs.push(1 + r, 1);
    t.setBlock('3_1', runs);
    return t;
}

test('a town cut up always has all seven regions, downtown in the thick of the shops', () => {
    for (const side of [4, 9, 30]) {
        const cells = [];
        for (let x = 0; x < side; x++) for (let z = 0; z < side; z++) cells.push({ i: 0, x, z, biz: x === 1 && z === 2 ? 5 : 0, bar: x === 2 && z === 2 ? 3 : 0, shop: 0, house: 3, works: 0, civic: 0, green: 0 });
        divide(cells, side / 2, side / 2, side * side * 30);
        const n = new Array(7).fill(0);
        for (const c of cells) n[c.r]++;
        assert.ok(n.every((v) => v > 0), `${side}x${side}: ${n}`);
        if (side < 10) assert.equal(cells.find((c) => c.x === 1 && c.z === 2).r, 0, 'the shops are downtown');
    }
});

test('regions are districts: found by place, scaled to the town, each with its own life', () => {
    const t = world();
    setTownRegions((x, z) => t.regionAt(x, z));
    try {
        const at = (k) => districtAt(100050 + k * 100, 50550);
        for (let r = 0; r < 7; r++) {
            assert.equal(at(r).type, TOWN_REGIONS[r].type);
            assert.equal(at(r).town.name, 'Testville');
            assert.equal(at(r), at(r), 'the same one every time');
            assert.ok(districtProfile(at(r + 7), 0).peds > districtProfile(at(r), 0).peds * 1.5, 'a big city is busier');
        }
        assert.equal(districtAt(100050 + 1500, 50550).type, 'OUTSKIRTS');
        assert.equal(districtAt(-1822, -760).type, 'BARS');
        assert.equal(districtAt(-1822, -760).town, undefined, "BG's own come first");
        // walking from one region to the next, and out of town, clears nobody away
        const s = new DistrictStreamer();
        s.update(100050, 50550);
        const n = s.changes;
        for (const x of [100150, 100350, 101700, 100450]) assert.equal(s.update(x, 50550), false);
        assert.equal(s.changes, n);
        assert.ok(s.contains(100900, 50550) && s.contains(103000, 50550));
        assert.equal(s.update(-1822, -760), true, 'back to BG');
        assert.equal(s.contains(100050, 50550), false);
        assert.equal(s.update(100050, 50550), true);
    } finally { setTownRegions(null); }
});

test('what towns are known for is theirs for good, exists, and happens where it says', () => {
    const seen = new Set();
    for (const name of ['Lima', 'Findlay', 'Haskins', 'Toledo', 'Yellow Springs', 'Napoleon', 'Kent', 'Xenia', 'Gnadenhutten', 'Marion', 'Troy', 'Ada']) {
        const k = specialsOf({ name });
        assert.equal(new Set(k).size, 3);
        assert.deepEqual(k, specialsOf({ name }));
        for (const s of k) seen.add(s.key);
        const town = { name, pop: 5000, known: k };
        for (const s of k) assert.ok(TOWN_REGIONS.some((r, i) => s.where.includes(r.type) && regionDef(town, i).day[s.on][s.key] >= s.w));
    }
    assert.ok(seen.size >= 8, 'towns differ');
    for (const s of SPECIALS) { assert.ok(TROUPES[s.key], s.key); assert.equal(TROUPES[s.key].where, s.on === 'spots' ? 'spot' : 'street', s.key); }
    for (const [type, l] of Object.entries(TOWN_LIFE)) for (const when of ['day', 'night']) for (const [on, table] of Object.entries(l[when])) for (const k in table) assert.equal(TROUPES[k] && TROUPES[k].where, on === 'spots' ? 'spot' : 'street', `${type} ${k}`);
    assert.ok(townScale(100) < 0.5 && townScale(30000) > 0.9 && townScale(900000) <= 1.4001);
});

test('a nav cut into tiles and added back on joins up across their edges', () => {
    const base = () => ({ roadNodes: [], roads: [], walk: { x: [0, 100], z: [0, 0], e: [0, 1, 0] }, furniture: [], seats: [0, 0, 0, 0, 0, 0], hangouts: [], doors: [0, 0, 1, 2], parking: [], driveThrus: [] });
    // a street of 40 nodes, 100 m apart, over three tiles
    const n = 40, X = Array.from({ length: n }, (_, i) => 1000000 + i * 1000), nav = { walk: { x: X, z: X.map(() => 5000), e: X.slice(1).flatMap((_, i) => [i, i + 1, i % 5 === 0 ? 1 : 0]) },
        furniture: [3, 1005000, 5000, 0], seats: [1005000, 5000, 0, 5, 7, 3, 1030000, 5000, 0, 30, 9, 3], hangouts: [1031000, 5020, 31], doors: [1002000, 5010, 2, 4, 1035000, 5010, 35, 0], parking: [1010000, 5000, 0], driveThrus: [[1012000, 5000, 1012100, 5000]] };
    const tiles = cut(nav, () => true);
    assert.ok(tiles.size >= 3);
    const c = new CityNav(base());
    const got = [...tiles.values()].reverse().map((t) => c.append(JSON.parse(JSON.stringify(t))));
    assert.equal(c.nodeCount, 2 + n, 'a node on an edge is one node');
    const a = c.nearestWalkNode(100000, 500, 5), b = c.nearestWalkNode(100000 + 3900, 500, 5), path = c.findPath(a, b);
    assert.ok(path && path.length === n, 'you can walk from one end to the other');
    assert.equal(c.edgeKind(c.nearestWalkNode(100500, 500, 5), c.nearestWalkNode(100600, 500, 5)), 1);
    assert.equal(c.doorsInRing(100200, 501, 0, 5, []).length, 1);
    const s = c.seatsInRing(103000, 500, 0, 5, [])[0];
    assert.ok(Math.hypot(c.nodeX[c.seatAccess[s]] - 103000, c.nodeZ[c.seatAccess[s]] - 500) < 0.1, 'a seat is reached from its own node');
    assert.equal(c.driveThrus.length, 1);
    assert.equal(got.reduce((k, g) => k + g.stalls[1] - g.stalls[0], 0), 1);
    assert.deepEqual(c.findPath(0, 1), [0, 1], "the city's own still works");
    c.reset();
    assert.equal(c.nodeCount, 2);
    assert.equal(c.nearestWalkNode(100000, 500, 50), -1);
    assert.deepEqual(c.findPath(0, 1), [0, 1]);
    for (const t of tiles.values()) c.append(t);
    assert.equal(c.nodeCount, 2 + n, 'and it can all come back');
    // two regions meeting in one tile
    const [p, q] = [...tiles.values()], m = join(JSON.parse(JSON.stringify(p)), q);
    assert.equal(m.walk.x.length, p.walk.x.length + q.walk.x.length);
    assert.ok(Math.max(...m.walk.e.filter((_, i) => i % 3 < 2)) < m.walk.x.length);
});

test('a town with nothing gets a bar, somewhere to eat and shops, each in its own building under its own name', () => {
    const spots = Array.from({ length: 60 }, (_, i) => ({ id: 'v' + i, h: i, region: [0, 1, 4][i % 3], score: 1, near: i * 10 }));
    const got = fill({ name: 'Testville', pop: 900 }, { bar: 0, food: 0, shop: 1 }, spots), l = Object.values(got), q = quota(900);
    assert.equal(l.length, q.bar + q.food + q.shop - 1);
    assert.equal(new Set(l.map((b) => b[2])).size, l.length);
    assert.ok(l.every((b) => !/[{}]/.test(b[2])));
    assert.deepEqual(fill({ name: 'Testville', pop: 900 }, { bar: 20, food: 20, shop: 40 }, spots), {});
    for (const k of KINDS.shop) assert.ok(STOCK[k[1]], `${k[1]} has something to sell`);
});

test('every shop sells things that exist, at a price', () => {
    const pen = new Proxy({}, { get: () => () => {}, set: () => true });
    for (const id of Object.keys(THINGS)) getItemDef(id).drawIcon(pen, 60, 40);
    for (const [shop, l] of Object.entries(STOCK)) for (const id of l) { assert.ok(THINGS[id] || DRUGS[id], `${shop}: ${id}`); assert.ok(PRICES[id] > 0, `${id} has a price`); }
    for (const l of Object.values(MENUS)) for (const id of l) { assert.ok(DRUGS[id], id); assert.ok(menuPrice(id) > 0); }
    for (let i = 0; i < 20; i++) assert.ok(shopGoods('nothing like it', i).length);
});

test('a shop has goods on its shelves and a till; a bar has a counter, a jukebox and room to dance', () => {
    const shell = (id, extra, w, d) => prepare(id, { h: 5, p: [0, 0, w, 0, w, d, 0, d], fp: [w / 2, -8], ...extra }, null);
    const plan = (b) => buildPlan(b, classify(b), plainDoorSpot(b));
    let jukes = 0, dances = 0;
    for (let k = 0; k < 8; k++) {
        const id = String(7001 + k * 13), s = plan(shell(id, { shop: 'hardware', nm: 'X' }, 12 + k, 16 + k));
        const stock = s.tops.filter((t) => t.kind === 'stock');
        assert.ok(stock.length > 0, 'something for sale');
        assert.ok(s.counters.some((c) => c.kind === 'till'));
        const goods = interiorPlacements(stock.map((t, i) => ({ kind: t.kind, y: t.y, w: t.u1 - t.u0, d: t.v1 - t.v0, g: t.g, i, at: (u, v) => [t.u0 + (t.u1 - t.u0) * u, t.v0 + (t.v1 - t.v0) * v] })), 'retail', id, 5, 'hardware');
        assert.ok(goods.length >= 6 && goods.length <= 180, `${goods.length} things`);
        assert.ok(goods.every((g) => g.price > 0 && STOCK.hardware.includes(g.id)));
        const b = plan(shell(id, { amenity: 'bar', nm: 'Y' }, 13 + k, 18 + k));
        assert.equal(b.profile, 'bar');
        assert.ok(b.counters.some((c) => c.kind === 'order'));
        for (const c of [...s.counters]) assert.ok(!s.blocked(c.u, c.v, c.y, 0.25), 'you can stand at the till');
        for (const c of b.counters.filter((q) => q.kind === 'jukebox')) assert.ok(!b.blocked(c.u, c.v, c.y, 0.25));
        jukes += b.counters.some((c) => c.kind === 'jukebox') ? 1 : 0;
        dances += b.spots.some((q) => q.kind === 'dance') ? 1 : 0;
    }
    assert.ok(jukes >= 6 && dances >= 5, `${jukes} jukeboxes, ${dances} dance floors`);
});

let real = null;
try { real = JSON.parse(readFileSync(new URL('../../mapohio/towns/index.json', import.meta.url))); } catch { /* (not baked here) */ }
test('the baked towns', { skip: !real }, () => {
    assert.ok(real.towns.length > 1000);
    for (const t of real.towns) { assert.ok(t.n.every((v) => v > 0), t.name); assert.equal(t.c.filter(Boolean).length, 7); }
    for (const n of ['Lima', 'Findlay', 'Toledo', 'Columbus', 'Cleveland', 'Cincinnati', 'Haskins', 'New Knoxville']) assert.ok(real.towns.some((t) => t.name === n), n);
    assert.ok(real.towns.filter((t) => t.biz[0] > 0).length > real.towns.length * 0.95, 'nearly everywhere has a bar');
});

test("talk about Bowling Green comes out as the town you're in", () => {
    assert.equal(localWords('Woo! Honk if you love Bowling Green!', { name: 'Lima' }), 'Woo! Honk if you love Lima!');
    assert.equal(localWords('Which way is Wooster Street?', { name: 'Lima' }), 'Which way is Main Street?');
    assert.equal(localWords('I am on Wooster', null), 'I am on Wooster');
    for (let i = 0; i < 60; i++) for (const t of [openingLine({ town: { name: 'Lima', known: ['polka'] }, hour: 12 }), chatReply('where', { town: { name: 'Lima', known: ['polka'] } }).text]) assert.ok(!/[{}]/.test(t), t);
});

test('downtown looks like one: shopfronts, pavement by the shops and not in the yards', () => {
    const l = regionLook('v123', {}, 420, 0);
    assert.ok(l.kind === 'shop' && l.wc);
    assert.equal(regionLook('v124', { bt: 'church' }, 420, 0), null);
    assert.equal(regionLook('v125', { wc: 'red', wm: 'brick' }, 420, 4), null, 'what the map says stands');
    const shop = { a: { shop: 'books' }, area: 200 }, house = { a: {}, area: 120 };
    assert.equal(isPaved(0, 0, 0, (x, z, r, fn) => fn(shop, 10)), true);
    assert.equal(isPaved(0, 0, 0, (x, z, r, fn) => { fn(shop, 10); fn(house, 5); }), false);
    assert.equal(isPaved(3, 0, 0, (x, z, r, fn) => fn(shop, 10)), false);
    const K = regionKinds();
    for (const list of regionThings) for (const [k] of list) assert.ok(K[k] && K[k].geo.attributes.position.count > 0, k);
});
