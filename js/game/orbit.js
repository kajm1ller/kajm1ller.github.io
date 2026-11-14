/**
 * js/game/orbit.js
 *
 * The physics of going to space (spaceWorld.js is the look and the controls). Real numbers: the Earth (radius, mass,
 * a sidereal day's spin, an exponential atmosphere), the Moon (radius, mass, a circular orbit 384,400 km out, 27.32
 * days round, tilted 5.1 degrees to the equator, always the same face to the Earth), Newtonian gravity from both (the
 * Earth-centred frame isn't inertial: the Earth's own pull towards the Moon comes off). No three.js: unit tested
 * (test/unit/orbit.test.js).
 *
 * Frame: Earth-centred inertial (ECI), metres and m/s, z through the north pole, x through longitude 0 at t = 0.
 *
 *   moonPos(t), moonVel(t)            where the Moon is
 *   accel(r, t, out)                  gravity at r (Earth + Moon)
 *   step(s, h, thrust)                one RK4 step of a state { r: [x,y,z], v: [x,y,z], t } (thrust: an acceleration)
 *   safeStep(s)                       the step size the integrator can take there
 *   propagate(s, T, o)                coasts T seconds in adaptive steps (stops on hitting a body: returns 'earth' / 'moon')
 *   elements(r, v, mu)                the orbit about a body: a, e, apoapsis / periapsis radii, inclination, period
 *   dominant(s)                       'earth' or 'moon' (inside the Moon's sphere of influence)
 *   predict(s, o)                     the path ahead (sampled points, relative to the focus body at that time), the
 *                                     closest pass of the Moon and whether it hits something
 *   density(h), drag(...), heatFlux(rho, v)
 *   cityToEci / eciToCity             the city map's metres (x east, z south, y up, its origin at ORIGIN_LAT / LON)
 *                                     to and from the globe, positions and velocities (the ground turns with the Earth)
 */

export const EARTH = Object.freeze({ MU: 3.986004418e14, R: 6.371e6, OMEGA: 7.2921159e-5, SOI: 9.25e8 });
export const MOON = Object.freeze({ MU: 4.9048695e12, R: 1.7374e6, A: 3.844e8, PERIOD: 27.321661 * 86400, INC: 5.14 * Math.PI / 180, SOI: 6.61e7 });
export const ATMO = Object.freeze({ RHO0: 1.225, H: 8500, TOP: 140000, KDRAG: 0.0005 });   // (KDRAG: Cd·A / mass of a car with the drive's fairing and a heat shield)
export const ORIGIN = Object.freeze({ LAT: 41.36928, LON: -83.62857 });   // (mapLoader.js ANOTHERMAPO_CONFIG.PROJECTION)
export const MOON_N = 2 * Math.PI / MOON.PERIOD;

const ci = Math.cos(MOON.INC), si = Math.sin(MOON.INC);
/** The Moon's position at time t (s), its phase starting at `phase0` (radians; set by spaceWorld.js from the date). */
export let MOON_PHASE0 = 0;
export function setMoonPhase(p) { MOON_PHASE0 = p; }
export function moonPos(t, out = [0, 0, 0]) {
    const a = MOON_PHASE0 + MOON_N * t, c = Math.cos(a), s = Math.sin(a);
    out[0] = MOON.A * c; out[1] = MOON.A * s * ci; out[2] = MOON.A * s * si;
    return out;
}
export function moonVel(t, out = [0, 0, 0]) {
    const a = MOON_PHASE0 + MOON_N * t, c = Math.cos(a), s = Math.sin(a), k = MOON.A * MOON_N;
    out[0] = -k * s; out[1] = k * c * ci; out[2] = k * c * si;
    return out;
}
/** The Moon's turn about its own axis (it keeps one face to the Earth): its orbital angle. */
export const moonAngle = (t) => MOON_PHASE0 + MOON_N * t;

const _m = [0, 0, 0];
export function accel(r, t, out = [0, 0, 0]) {
    const x = r[0], y = r[1], z = r[2];
    const r2 = x * x + y * y + z * z, rr = Math.sqrt(r2), ke = -EARTH.MU / (r2 * rr);
    moonPos(t, _m);
    const dx = x - _m[0], dy = y - _m[1], dz = z - _m[2];
    const d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2), km = -MOON.MU / (d2 * d);
    const ki = -MOON.MU / (MOON.A * MOON.A * MOON.A);   // (the Earth falls towards the Moon too: that comes off)
    out[0] = ke * x + km * dx + ki * _m[0];
    out[1] = ke * y + km * dy + ki * _m[1];
    out[2] = ke * z + km * dz + ki * _m[2];
    return out;
}

// ---------------------------------------------------------------------------------------------- integrating -----
const k1v = [0, 0, 0], k2v = [0, 0, 0], k3v = [0, 0, 0], k4v = [0, 0, 0], tr = [0, 0, 0];
/** One RK4 step of h seconds. thrust: [ax, ay, az] (constant over the step) or null. */
export function step(s, h, thrust = null) {
    const r = s.r, v = s.v, t = s.t, T = thrust || [0, 0, 0];
    accel(r, t, k1v);
    for (let i = 0; i < 3; i++) { k1v[i] += T[i]; tr[i] = r[i] + v[i] * h / 2; }
    accel(tr, t + h / 2, k2v);
    for (let i = 0; i < 3; i++) { k2v[i] += T[i]; tr[i] = r[i] + (v[i] + k1v[i] * h / 2) * h / 2; }
    accel(tr, t + h / 2, k3v);
    for (let i = 0; i < 3; i++) { k3v[i] += T[i]; tr[i] = r[i] + (v[i] + k2v[i] * h / 2) * h; }
    accel(tr, t + h, k4v);
    for (let i = 0; i < 3; i++) {
        k4v[i] += T[i];
        const v1 = v[i], v2 = v[i] + k1v[i] * h / 2, v3 = v[i] + k2v[i] * h / 2, v4 = v[i] + k3v[i] * h;
        r[i] += (v1 + 2 * v2 + 2 * v3 + v4) * h / 6;
        v[i] += (k1v[i] + 2 * k2v[i] + 2 * k3v[i] + k4v[i]) * h / 6;
    }
    s.t = t + h;
    return s;
}
/** The step it can take here: a small slice of the time it takes to fall round whichever body is nearer. */
export function safeStep(s, k = 0.008) {
    const r = Math.hypot(s.r[0], s.r[1], s.r[2]);
    moonPos(s.t, _m);
    const d = Math.hypot(s.r[0] - _m[0], s.r[1] - _m[1], s.r[2] - _m[2]);
    return k * Math.min(Math.sqrt(r * r * r / EARTH.MU), Math.sqrt(d * d * d / MOON.MU));
}
/** Hit something? 'earth', 'moon' or ''. */
export function hit(s) {
    if (Math.hypot(s.r[0], s.r[1], s.r[2]) < EARTH.R) return 'earth';
    moonPos(s.t, _m);
    if (Math.hypot(s.r[0] - _m[0], s.r[1] - _m[1], s.r[2] - _m[2]) < MOON.R) return 'moon';
    return '';
}
/** Coasts T seconds (no thrust, no air). Returns '' or what it hit. */
export function propagate(s, T, o = {}) {
    let left = T;
    const hmax = o.hmax || Infinity;
    while (left > 1e-9) {
        const h = Math.min(left, safeStep(s, o.k || 0.008), hmax);
        step(s, h);
        left -= h;
        const x = hit(s);
        if (x) return x;
    }
    return '';
}

// ---------------------------------------------------------------------------------------------- orbits -----
/** The Kepler orbit about a body of gravity mu: r, v relative to it. */
export function elements(r, v, mu) {
    const rr = Math.hypot(r[0], r[1], r[2]), vv = Math.hypot(v[0], v[1], v[2]);
    const h = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]], hh = Math.hypot(h[0], h[1], h[2]);
    const en = vv * vv / 2 - mu / rr;
    const a = -mu / (2 * en);
    const rv = r[0] * v[0] + r[1] * v[1] + r[2] * v[2];
    const ev = [0, 1, 2].map((i) => ((vv * vv - mu / rr) * r[i] - rv * v[i]) / mu);
    const e = Math.hypot(ev[0], ev[1], ev[2]);
    const rp = hh * hh / mu / (1 + e);
    const ra = e < 1 ? a * (1 + e) : Infinity;
    return { a, e, rp, ra, inc: Math.acos(Math.max(-1, Math.min(1, h[2] / (hh || 1)))), period: e < 1 ? 2 * Math.PI * Math.sqrt(a * a * a / mu) : Infinity, energy: en, h };
}
/** Which body's pull it's mostly in. */
export function dominant(s) {
    moonPos(s.t, _m);
    return Math.hypot(s.r[0] - _m[0], s.r[1] - _m[1], s.r[2] - _m[2]) < MOON.SOI ? 'moon' : 'earth';
}
/** Position and velocity relative to a body. */
export function relative(s, body) {
    if (body !== 'moon') return { r: s.r.slice(), v: s.v.slice() };
    const p = moonPos(s.t), q = moonVel(s.t);
    return { r: [s.r[0] - p[0], s.r[1] - p[1], s.r[2] - p[2]], v: [s.v[0] - q[0], s.v[1] - q[1], s.v[2] - q[2]] };
}

/**
 * The path ahead with no thrust. o: { focus: 'earth' | 'moon', T: seconds to look ahead, maxPts }. Returns
 * { pts: [x,y,z, ...] relative to the focus body at each point's own time, moon: { d, t, r } its closest pass
 * (distance from the Moon's centre, when, where relative to the Earth), hits: '' | 'earth' | 'moon', hitT, entersMoon }
 */
export function predict(s0, o = {}) {
    const s = { r: s0.r.slice(), v: s0.v.slice(), t: s0.t };
    const focus = o.focus || 'earth', maxPts = o.maxPts || 1500;
    let T = o.T;
    if (!T) {
        const rel = relative(s, dominant(s)), el = elements(rel.r, rel.v, dominant(s) === 'moon' ? MOON.MU : EARTH.MU);
        T = el.e < 1 && el.ra < MOON.A * 0.8 ? el.period * 1.02 : 14 * 86400;
        T = Math.min(T, 20 * 86400);
    }
    const out = { pts: [], moon: { d: Infinity, t: 0, r: null }, hits: '', hitT: 0, entersMoon: false };
    const sample = Math.max(1, T / maxPts);
    let next = 0, el = 0;
    const p = [0, 0, 0];
    const push = () => {
        moonPos(s.t, p);
        if (focus === 'moon') out.pts.push(s.r[0] - p[0], s.r[1] - p[1], s.r[2] - p[2]);
        else out.pts.push(s.r[0], s.r[1], s.r[2]);
    };
    push();
    let n = 0;
    while (el < T && n++ < 60000) {
        const h = Math.min(safeStep(s, 0.01), T - el, sample);
        step(s, h);
        el += h;
        moonPos(s.t, p);
        const d = Math.hypot(s.r[0] - p[0], s.r[1] - p[1], s.r[2] - p[2]);
        if (d < out.moon.d) { out.moon.d = d; out.moon.t = s.t; out.moon.r = s.r.slice(); }
        if (d < MOON.SOI) out.entersMoon = true;
        if (el >= next) { push(); next += sample; }
        const x = hit(s);
        if (x) { out.hits = x; out.hitT = s.t; push(); break; }
        if (Math.hypot(s.r[0], s.r[1], s.r[2]) > EARTH.SOI * 1.2) break;
    }
    return out;
}

// ---------------------------------------------------------------------------------------------- air -----
// the US Standard Atmosphere's density every 10 km (kg/m³), interpolated in its logarithm
const RHO = [1.225, 0.4135, 0.08891, 0.01841, 0.003996, 0.001027, 3.097e-4, 8.283e-5, 1.846e-5, 3.416e-6, 5.604e-7, 9.708e-8, 2.222e-8, 8.152e-9, 3.831e-9].map(Math.log);
/** Air density (kg/m³) at h metres. */
export function density(h) {
    if (h >= ATMO.TOP) return 0;
    const x = Math.max(0, h) / 10000, i = Math.min(RHO.length - 2, Math.floor(x)), f = x - i;
    return Math.exp(RHO[i] + (RHO[i + 1] - RHO[i]) * f);
}
/** The air moves with the ground: the velocity through it. */
export function airVelocity(r, v, out = [0, 0, 0]) {
    out[0] = v[0] + EARTH.OMEGA * r[1]; out[1] = v[1] - EARTH.OMEGA * r[0]; out[2] = v[2];
    return out;
}
/** Drag deceleration (adds into out). */
export function drag(r, v, out, k = ATMO.KDRAG) {
    const h = Math.hypot(r[0], r[1], r[2]) - EARTH.R, rho = density(h);
    if (!rho) return 0;
    const va = airVelocity(r, v), s = Math.hypot(va[0], va[1], va[2]);
    const f = -0.5 * rho * s * k;
    out[0] += f * va[0]; out[1] += f * va[1]; out[2] += f * va[2];
    return rho;
}
/** Re-entry heating at the nose (W/m², Sutton-Graves). */
export const heatFlux = (rho, v) => 1.74e-4 * Math.sqrt(rho) * v * v * v;

// ---------------------------------------------------------------------------------------------- the city -----
const D2R = Math.PI / 180;
/** Earth-fixed (ECEF) from latitude / longitude (degrees) and radius. */
export function ecef(lat, lon, rad) {
    const a = lat * D2R, b = lon * D2R;
    return [rad * Math.cos(a) * Math.cos(b), rad * Math.cos(a) * Math.sin(b), rad * Math.sin(a)];
}
/** Turns an Earth-fixed vector into the inertial frame at time t (the Earth has turned OMEGA t). */
export function toEci(p, t) { const c = Math.cos(EARTH.OMEGA * t), s = Math.sin(EARTH.OMEGA * t); return [c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]]; }
export function toEcef(p, t) { const c = Math.cos(EARTH.OMEGA * t), s = Math.sin(EARTH.OMEGA * t); return [c * p[0] + s * p[1], -s * p[0] + c * p[1], p[2]]; }
/** East, north, up at a latitude / longitude (Earth-fixed unit vectors). */
export function enu(lat, lon) {
    const a = lat * D2R, b = lon * D2R, sa = Math.sin(a), ca = Math.cos(a), sb = Math.sin(b), cb = Math.cos(b);
    return { e: [-sb, cb, 0], n: [-sa * cb, -sa * sb, ca], u: [ca * cb, ca * sb, sa] };
}
const R_MAP = 6378137;   // (the map's projection radius)
export function cityLatLon(x, z) {
    return { lat: ORIGIN.LAT - (z / R_MAP) / D2R, lon: ORIGIN.LON + (x / (R_MAP * Math.cos(ORIGIN.LAT * D2R))) / D2R };
}
/**
 * The city's metres (x east, y up, z south; velocity likewise) at time t to an inertial state { r, v }. The ground
 * turns with the Earth, so a car standing still in the city is moving east with it.
 */
export function cityToEci(pos, vel, t) {
    const { lat, lon } = cityLatLon(pos.x, pos.z);
    const B = enu(lat, lon), rr = EARTH.R + pos.y;
    const p = ecef(lat, lon, rr);
    const ve = [0, 1, 2].map((i) => B.e[i] * vel.x + B.n[i] * -vel.z + B.u[i] * vel.y);
    // the ground's own speed (OMEGA x r) on top
    ve[0] += -EARTH.OMEGA * p[1]; ve[1] += EARTH.OMEGA * p[0];
    return { r: toEci(p, t), v: toEci(ve, t), lat, lon };
}
/** Back: an inertial state to the city's metres, its velocity over the ground, how far it is from the city's origin. */
export function eciToCity(s) {
    const p = toEcef(s.r, s.t), v = toEcef(s.v, s.t);
    v[0] -= -EARTH.OMEGA * p[1]; v[1] -= EARTH.OMEGA * p[0];
    const rr = Math.hypot(p[0], p[1], p[2]);
    const lat = Math.asin(p[2] / rr) / D2R, lon = Math.atan2(p[1], p[0]) / D2R;
    const B = enu(lat, lon), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let dLon = lon - ORIGIN.LON; if (dLon > 180) dLon -= 360; if (dLon < -180) dLon += 360;
    const x = dLon * D2R * R_MAP * Math.cos(ORIGIN.LAT * D2R), z = -(lat - ORIGIN.LAT) * D2R * R_MAP;
    return { x, y: rr - EARTH.R, z, vx: dot(v, B.e), vy: dot(v, B.u), vz: -dot(v, B.n), lat, lon, dist: Math.hypot(x, z), basis: B };
}

/** Seconds until apoapsis and periapsis (an ellipse; Infinity / time to periapsis on an escape path). */
export function timeToApsis(r, v, mu) {
    const el = elements(r, v, mu), rr = Math.hypot(r[0], r[1], r[2]);
    const rv = r[0] * v[0] + r[1] * v[1] + r[2] * v[2];
    if (el.e < 1e-6) return { toAp: 0, toPe: 0 };
    if (el.e < 1) {
        const n = Math.sqrt(mu / (el.a * el.a * el.a));
        let E = Math.acos(Math.max(-1, Math.min(1, (1 - rr / el.a) / el.e)));
        if (rv < 0) E = 2 * Math.PI - E;
        const M = E - el.e * Math.sin(E), P = 2 * Math.PI / n;
        return { toAp: (((Math.PI - M) / n) % P + P) % P, toPe: (((2 * Math.PI - M) / n) % P + P) % P };
    }
    const a = -el.a, n = Math.sqrt(mu / (a * a * a));
    const H = Math.acosh(Math.max(1, (1 + rr / a) / el.e)) * (rv < 0 ? -1 : 1);
    const M = el.e * Math.sinh(H) - H;
    return { toAp: Infinity, toPe: M < 0 ? -M / n : Infinity };
}

/** The Moon's own frame (it turns once an orbit, one face to the Earth): Moon-fixed <-> inertial (vectors). */
export function moonToEci(p, t) {
    const a = moonAngle(t) + Math.PI, c = Math.cos(a), s = Math.sin(a);
    const x = c * p[0] - s * p[1], y = s * p[0] + c * p[1], z = p[2];
    return [x, y * ci - z * si, y * si + z * ci];
}
export function eciToMoon(p, t) {
    const y0 = p[1] * ci + p[2] * si, z0 = -p[1] * si + p[2] * ci;
    const a = moonAngle(t) + Math.PI, c = Math.cos(a), s = Math.sin(a);
    return [c * p[0] + s * y0, -s * p[0] + c * y0, z0];
}
/** The Moon's spin (rad/s about its orbit's normal, inertial). */
export const moonSpin = () => [0, -MOON_N * si, MOON_N * ci];
