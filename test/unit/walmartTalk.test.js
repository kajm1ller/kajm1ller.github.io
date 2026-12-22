import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WalmartTalk, WM_TALK, allWalmartLines } from '../../js/game/walmart/walmartTalk.js';

const seq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };

test('greeting a worker goes hello, a bit of talk, goodbye, in the worker\'s lines', () => {
    const t = new WalmartTalk({ staff: true, temper: 'normal', rng: seq([0.9]) });
    const a = t.move('greet'), b = t.move('greet'), c = t.move('greet');
    assert.ok(WM_TALK.you.helloWorker.includes(a.you) && WM_TALK.worker.hello.includes(a.they));
    assert.ok(WM_TALK.you.followWorker.includes(b.you) && WM_TALK.worker.small.includes(b.they));
    assert.equal(c.act, 'walkoff');
    assert.deepEqual(a.parts, { you: [a.you], they: [a.they] });
});

test('shoppers get their own lines', () => {
    const t = new WalmartTalk({ staff: false, temper: 'normal', rng: seq([0.9]) });
    const a = t.move('greet');
    assert.ok(WM_TALK.you.helloShopper.includes(a.you) && WM_TALK.shopper.hello.includes(a.they));
    const b = t.move('anger');
    assert.ok(!WM_TALK.you.kysWorker.includes(b.you), 'never "kill yourself" to a shopper');
});

test('anger at a worker is sometimes "kill yourself", and they react to it', () => {
    let kys = 0, angry = 0;
    for (let i = 0; i < 400; i++) {
        const t = new WalmartTalk({ staff: true, temper: ['tough', 'normal', 'timid'][i % 3] });
        const r = t.move('anger');
        if (WM_TALK.you.kysWorker.includes(r.you)) {
            kys++;
            assert.ok(Object.values(WM_TALK.worker.kys).flat().includes(r.they));
            assert.ok(t.kys);
        } else angry++;
    }
    assert.ok(kys > 60 && angry > 150, `sometimes, not always (${kys} / ${angry})`);
});

test('heat climbs to a walk off, a run or a fight; sorry can calm it', () => {
    const tough = new WalmartTalk({ staff: false, temper: 'tough', rng: seq([0.95]) });
    const acts = [1, 2, 3].map(() => tough.move('anger').act);
    assert.equal(acts[acts.length - 1], 'fight');
    const timid = new WalmartTalk({ staff: true, temper: 'timid', rng: seq([0.95]) });
    timid.move('anger');
    assert.ok(['flee', 'walkoff'].includes(timid.move('anger').act));
    const calm = new WalmartTalk({ staff: true, temper: 'timid', rng: seq([0.95, 0.95, 0.01]) });
    calm.move('anger');
    const sorry = calm.move('greet');
    assert.equal(sorry.act, 'chat');
    assert.equal(calm.heat, 0);
});

test('lines are plain non-empty strings', () => {
    const all = allWalmartLines();
    assert.ok(all.length > 150);
    for (const l of all) assert.ok(typeof l === 'string' && l.trim().length > 1);
});
