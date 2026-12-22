import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../js/game/forecast.js';

const D0 = Math.floor(F.gameHours(Date.UTC(2026, 6, 1)) / 24);   // a summer day

test("a day's spells cover it end to end, the same every time", () => {
    for (let d = D0; d < D0 + 30; d++) {
        const s = F.daySpells(d);
        assert.equal(s[0].start, d * 24);
        assert.equal(s[s.length - 1].end, (d + 1) * 24);
        for (let i = 1; i < s.length; i++) assert.equal(s[i].start, s[i - 1].end);
    }
    assert.deepEqual(F.weatherAt(D0 * 24 + 7.3), F.weatherAt(D0 * 24 + 7.3));
});

test('a tornado comes out of a thunderstorm and goes back to one, with a warning while it is down', () => {
    let found = 0;
    for (let d = D0; d < D0 + 400 && found < 5; d++) {
        const s = F.daySpells(d);
        for (let i = 1; i < s.length; i++) {
            if (s[i].kind !== 'tornado') continue;
            found++;
            assert.equal(s[i - 1].kind, 'thunderstorm');
            if (i + 1 < s.length) assert.equal(s[i + 1].kind, 'thunderstorm');
            const a = F.alerts(s[i].start + 0.5);
            assert.ok(a.some((x) => x.kind === 'tornado' && x.level === 'warning'));
            assert.ok(F.alerts(s[i].start - 1).some((x) => x.kind === 'tornado' && x.level === 'watch'));
        }
    }
    assert.ok(found > 0, 'tornadoes happen');
});

test('the app: hourly and daily numbers are sane', () => {
    const h = D0 * 24 + 9.5;
    const hr = F.hourly(h, 12);
    assert.equal(hr.length, 12);
    for (const x of hr) {
        assert.ok(x.precip >= 0 && x.precip <= 100);
        assert.ok(x.temp > 20 && x.temp < 120, 'July in Ohio');
        assert.ok(F.KIND_LABEL[x.kind]);
    }
    const dd = F.daily(h, 5);
    assert.equal(dd.length, 5);
    for (const x of dd) assert.ok(x.hi >= x.lo);
    // wet hours say so
    for (let t = h; t < h + 48; t += 1) if (['rain', 'thunderstorm'].includes(F.weatherAt(t + 0.5).kind)) assert.ok(F.precipChance(t + 0.5, h) >= 50);
});
