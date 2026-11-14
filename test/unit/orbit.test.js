import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EARTH, MOON, accel, step, propagate, elements, predict, density, cityToEci, eciToCity, moonPos, setMoonPhase, safeStep } from '../../js/game/orbit.js';

const circ = (alt) => { const r = EARTH.R + alt, v = Math.sqrt(EARTH.MU / r); return { r: [r, 0, 0], v: [0, v * Math.cos(0.5), v * Math.sin(0.5)], t: 0 }; };

test('gravity: 9.8 at the Earth\'s surface, 1.62 at the Moon\'s', () => {
    setMoonPhase(0);
    const g = accel([EARTH.R, 0, 0], 0);
    assert.ok(Math.abs(Math.hypot(...g) - 9.82) < 0.05, Math.hypot(...g));
    const m = moonPos(0), a = accel([m[0] + MOON.R, m[1], m[2]], 0);
    assert.ok(Math.abs(Math.hypot(...a) - 1.62) < 0.03, Math.hypot(...a));
});

test('a circular low orbit: 7.8 km/s, about 90 minutes round, and it stays put for a day', () => {
    setMoonPhase(2);
    const s = circ(300e3);
    const el = elements(s.r, s.v, EARTH.MU);
    assert.ok(Math.abs(Math.hypot(...s.v) - 7726) < 5);
    assert.ok(el.period > 5300 && el.period < 5500, el.period);
    assert.ok(Math.abs(el.inc - 0.5) < 1e-6);
    assert.equal(propagate(s, 86400), '', 'no crash');
    const e2 = elements(s.r, s.v, EARTH.MU);
    assert.ok(Math.abs(e2.rp - el.rp) < 8000 && Math.abs(e2.ra - el.ra) < 8000, `${(e2.rp - EARTH.R) / 1e3}..${(e2.ra - EARTH.R) / 1e3} km`);
});

test('too slow, it comes down', () => {
    const s = circ(200e3); s.v = s.v.map((x) => x * 0.9);
    assert.equal(propagate(s, 7000), 'earth');
});

test('a Hohmann burn of ~3.1 km/s from low orbit, at the right time, reaches the Moon', () => {
    // the Moon 180° round from where the transfer's apoapsis will be, less how far it moves in the ~5 days out
    const alt = 200e3, r = EARTH.R + alt, vc = Math.sqrt(EARTH.MU / r);
    const a = (r + MOON.A) / 2, tof = Math.PI * Math.sqrt(a * a * a / EARTH.MU), vp = Math.sqrt(EARTH.MU * (2 / r - 1 / a));
    setMoonPhase(Math.PI - (2 * Math.PI / MOON.PERIOD) * tof);
    const s = { r: [r, 0, 0], v: [0, vp, 0], t: 0 };
    assert.ok(vp - vc > 3000 && vp - vc < 3250, `${vp - vc} m/s`);
    const p = predict(s, { T: 7 * 86400 });
    assert.ok(p.entersMoon, 'into the Moon\'s sphere of influence');
    assert.ok(p.moon.d < 3e7, `passes ${Math.round(p.moon.d / 1e3)} km from the Moon`);
});

test('the prediction samples the path and finds what it hits', () => {
    setMoonPhase(1);
    const s = circ(250e3);
    const p = predict(s);
    assert.ok(p.pts.length > 30 && p.hits === '');
    const sub = circ(150e3); sub.v = sub.v.map((x) => x * 0.95);
    assert.equal(predict(sub).hits, 'earth');
    assert.ok(safeStep(s) > 1 && safeStep(s) < 60);
});

test('the air thins out: sea level 1.225, nothing above 140 km', () => {
    assert.equal(density(0), 1.225);
    assert.ok(density(8500) < 0.52 && density(8500) > 0.44);
    assert.ok(density(100e3) < 1e-6 && density(100e3) > 3e-7, 'thin at 100 km');
    assert.equal(density(200e3), 0);
});

test('the city to the globe and back: positions, the ground turning with the Earth', () => {
    const pos = { x: 1200, y: 2500, z: -800 }, vel = { x: 30, y: 50, z: -10 };
    for (const t of [0, 5000, 40000]) {
        const s = cityToEci(pos, vel, t);
        s.t = t;
        assert.ok(Math.abs(Math.hypot(...s.r) - (EARTH.R + 2500)) < 1);
        const back = eciToCity(s);
        for (const [a, b] of [[back.x, 1200], [back.y, 2500], [back.z, -800], [back.vx, 30], [back.vy, 50], [back.vz, -10]]) assert.ok(Math.abs(a - b) < 0.5, `${a} vs ${b}`);
    }
    // standing still in the city, it's going east at ~350 m/s
    const s0 = cityToEci({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 0);
    assert.ok(Math.abs(Math.hypot(...s0.v) - 349) < 3, Math.hypot(...s0.v));
});

test('RK4 steps keep an orbit\'s energy', () => {
    setMoonPhase(0.3);
    const s = circ(400e3), e0 = elements(s.r, s.v, EARTH.MU).energy;
    for (let i = 0; i < 2000; i++) step(s, 5);
    assert.ok(Math.abs(elements(s.r, s.v, EARTH.MU).energy - e0) / Math.abs(e0) < 2e-3);
});

test('time to apoapsis / periapsis, and the Moon-fixed frame', async () => {
    const { timeToApsis, moonToEci, eciToMoon } = await import('../../js/game/orbit.js');
    const r = EARTH.R + 300e3, s = { r: [r, 0, 0], v: [0, Math.sqrt(EARTH.MU / r) * 1.05, 0] };
    const el = elements(s.r, s.v, EARTH.MU), t = timeToApsis(s.r, s.v, EARTH.MU);
    assert.ok(t.toPe < 1 || t.toPe > el.period - 1, 'at periapsis now');
    assert.ok(Math.abs(t.toAp - el.period / 2) < 1, `${t.toAp} vs ${el.period / 2}`);
    setMoonPhase(0.7);
    const p = [1, 2, 3], q = eciToMoon(moonToEci(p, 5000), 5000);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(p[i] - q[i]) < 1e-9);
    // the near side faces the Earth
    const m = moonPos(1234), x = moonToEci([1, 0, 0], 1234), d = Math.hypot(...m);
    assert.ok(Math.abs(x[0] + m[0] / d) < 1e-9 && Math.abs(x[1] + m[1] / d) < 1e-9);
});

test('a car with the methalox drive (30 m/s², 13 km/s) can fly a gravity turn from the city to orbit, with ~3 km/s left for the Moon', async () => {
    const O = await import('../../js/game/orbit.js');
    const st = O.cityToEci({ x: 0, y: 2000, z: 0 }, { x: 0, y: 250, z: 0 }, 0), s = { r: st.r, v: st.v, t: 0 };
    let used = 0, phase = 1, t = 0, ok = false;
    while (t < 3000) {
        const r = Math.hypot(...s.r), u = s.r.map((x) => x / r), alt = r - EARTH.R;
        let e = [-u[1], u[0], 0]; const el = Math.hypot(...e); e = e.map((x) => x / el);
        const E = elements(s.r, s.v, EARTH.MU), ta = O.timeToApsis(s.r, s.v, EARTH.MU);
        let nose = null;
        if (phase === 1) { const p = Math.max(0, 90 - 90 * Math.min(1, Math.sqrt(alt / 110000))) * Math.PI / 180; nose = u.map((x, i) => x * Math.sin(p) + e[i] * Math.cos(p)); if (E.ra - EARTH.R > 200000) phase = 2; }
        if (phase === 2 && (ta.toAp < 20 || ta.toAp > E.period / 2)) phase = 3;
        if (phase === 3) { const vv = Math.hypot(...s.v); nose = s.v.map((x) => x / vv); if (E.rp - EARTH.R > 180000) { ok = true; break; } }
        const acc = [0, 0, 0];
        if (nose && used < 13000) { for (let i = 0; i < 3; i++) acc[i] = nose[i] * 30; used += 30 * 0.05; }
        O.drag(s.r, s.v, acc);
        step(s, 0.05, acc); t += 0.05;
        assert.equal(O.hit(s), '', 'no crash');
    }
    assert.ok(ok, 'in orbit');
    assert.ok(used > 8800 && used < 10200, `${used} m/s to orbit`);
    assert.ok(13000 - used > 2800, 'enough left to head for the Moon');
});
