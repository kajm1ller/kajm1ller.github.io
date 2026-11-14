import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { planDriveThru, DriveThruVisit, DRIVE_THRUS, atWindow } from '../../js/game/driveThru.js';
import { DT_MENUS, DT_FOODS, menuHot, itemAt, orderTotals, TAX } from '../../js/game/driveThruMenu.js';
import { DRUGS } from '../../js/game/drugs.js';

const B = JSON.parse(fs.readFileSync(new URL('../../js/game/data/buildings.json', import.meta.url), 'utf8'));
const nav = JSON.parse(fs.readFileSync(new URL('../../js/game/data/cityNav.json', import.meta.url), 'utf8'));
const ringOf = (id) => { const p = B[id].p, r = []; for (let i = 0; i + 1 < p.length; i += 2) r.push([p[i], p[i + 1]]); return r; };
const lanes = nav.driveThrus.map((f) => ({ pts: Float32Array.from(f, (v) => v / 10) }));
const inside = (ring, x, z) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const nearestLane = (ring) => { let best = null, bd = Infinity; for (const L of lanes) for (let i = 0; i < L.pts.length; i += 2) for (const [x, z] of ring) { const d = Math.hypot(L.pts[i] - x, L.pts[i + 1] - z); if (d < bd) { bd = d; best = L; } } return best; };

test('each drive-thru: two windows on the driver\'s side along the lane, pay first, the board outside the building before them', () => {
    for (const def of DRIVE_THRUS) {
        const ring = ringOf(def.osm), P = planDriveThru(nearestLane(ring), ring);
        assert.ok(P, def.menu);
        const [pay, pick] = P.windows;
        assert.ok(P.order.s < pay.s && pay.s < pick.s, `${def.menu}: order ${P.order.s} pay ${pay.s} pick ${pick.s}`);
        for (const w of P.windows) {
            assert.ok(!inside(ring, w.stopX, w.stopZ), `${def.menu}: the stop's outside`);
            assert.ok(atWindow(w, w.stopX, w.stopZ));
        }
        assert.ok(!inside(ring, P.board.x, P.board.z), `${def.menu}: the board's outside`);
        assert.ok(Math.hypot(P.board.x - P.order.x, P.board.z - P.order.z) < 5, `${def.menu}: the board's by the speaker`);
    }
    // McDonald's: the model's pay and food windows are mid-wall on the two walls the lane runs along
    const mcd = planDriveThru(nearestLane(ringOf('182150769')), ringOf('182150769'));
    assert.ok(Math.abs(mcd.windows[0].z - -531.35) < 0.5 && Math.abs(mcd.windows[1].z - -549.5) < 0.5);
});

test('a visit: greeted at the speaker, what you click is said and ordered, the total, paid at the first window, the food at the second', () => {
    const def = DRIVE_THRUS[1], ring = ringOf(def.osm), plan = planDriveThru(nearestLane(ring), ring);
    const said = [], paid = [], got = [];
    let money = 50;
    const V = new DriveThruVisit({ menu: 'tb', plan, rand: () => 0, say: (who, t) => said.push([who, t]), pay: (t) => { if (t > money) return false; money -= t; paid.push(t); return true; }, give: (ids) => got.push(...ids) });
    const car = { x: plan.order.x, z: plan.order.z, speed: 0 };
    V.step(0.1, car);
    assert.equal(V.state, 'order');
    assert.equal(said.pop()[0], 'crew');
    assert.equal(V.click(null), false);                   // (nothing under the crosshair: the click's not ours)
    assert.ok(V.click('cws') && V.click('dlt') && V.click('dlt'));
    assert.deepEqual(said.slice(-3).map((s) => s[0]), ['you', 'you', 'you']);
    assert.match(said[said.length - 3][1], /Crunchwrap Supreme/);
    assert.ok(V.undo());
    assert.deepEqual(V.order, ['cws', 'dlt']);
    // drive on: the total
    Object.assign(car, { x: plan.order.x + 20, z: plan.order.z, speed: 5 });
    V.step(0.1, car);
    assert.equal(V.state, 'toPay');
    const total = orderTotals('tb', ['cws', 'dlt']).total;
    assert.equal(total, Math.round((5.69 + 3.39) * (1 + TAX) * 100) / 100);
    // the first window
    Object.assign(car, { x: plan.windows[0].stopX, z: plan.windows[0].stopZ, speed: 0 });
    V.step(0.1, car);
    assert.equal(V.state, 'pay');
    assert.ok(V.click(null));
    assert.deepEqual(paid, [total]);
    assert.equal(V.state, 'toPick');
    // the second: a moment, the bag, the food
    Object.assign(car, { x: plan.windows[1].stopX, z: plan.windows[1].stopZ });
    for (let t = 0; t < 10 && V.state !== 'done'; t += 0.1) V.step(0.1, car);
    assert.equal(V.state, 'done');
    assert.deepEqual(got, ['dt_tb_cws', 'dt_tb_dlt']);
    for (const id of got) assert.ok(DRUGS[id] && DRUGS[id].food);
});

test('no money, no food: the card is declined and you stay at the window; skipping it, the second window sends you back', () => {
    const def = DRIVE_THRUS[0], ring = ringOf(def.osm), plan = planDriveThru(nearestLane(ring), ring);
    const said = [];
    const V = new DriveThruVisit({ menu: 'mcd', plan, rand: () => 0, say: (w, t) => said.push(t), pay: () => false, give: () => assert.fail('no food') });
    const car = { x: plan.order.x, z: plan.order.z, speed: 0 };
    V.step(0.1, car); V.click('m1');
    Object.assign(car, { x: plan.windows[1].stopX, z: plan.windows[1].stopZ });
    V.step(0.1, car);                 // (driven on from the speaker: the total)
    V.step(0.1, car);                 // (stopped at the second window)
    assert.equal(V.state, 'toPay');
    assert.match(said.pop(), /pay at the first window/);
    Object.assign(car, { x: plan.windows[0].stopX, z: plan.windows[0].stopZ });
    V.step(0.1, car);
    V.click(null);
    assert.equal(V.state, 'pay');
    assert.match(said.pop(), /declined/);
});

test('the boards: every item can be clicked, each spot finds its item, and every item is a food you can carry', () => {
    for (const id of Object.keys(DT_MENUS)) {
        const items = DT_MENUS[id].items, hot = menuHot(id);
        for (const k of Object.keys(items)) assert.ok(hot.some((h) => h.key === k), `${id} ${k} has a spot`);
        for (const h of hot) {
            assert.ok(h.x >= 0 && h.y >= 0 && h.x + h.w <= DT_MENUS[id].W + 1 && h.y + h.h <= DT_MENUS[id].H + 1, `${id} ${h.key} on the board`);
            assert.ok(items[itemAt(id, h.x + h.w / 2, h.y + h.h / 2)], `${id} ${h.key}`);
        }
        for (const it of Object.values(items)) assert.ok(DT_FOODS[it.id] && DT_FOODS[it.id].heal > 0 && DT_FOODS[it.id].shape, it.id);
    }
});
