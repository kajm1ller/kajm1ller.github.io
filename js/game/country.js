/**
 * js/game/country.js
 *
 * Farm country, past the edge of the towns: cattle and horses in fenced pastures, round bales, a combine taking the corn in
 * and a tractor turning the ground over with gulls behind it, a crop duster, wind pumps, scarecrows, hives, farm stands,
 * crosses by the road, hawks on the poles, a cockerel at dawn and coyotes at night; and in Ohio's Amish country, buggies.
 *   The land's in squares of CELL metres; what's in each comes from where it is (`farmOf`), once the ground there has loaded.
 *
 *   const country = new Country(scene, sounds, { ground(x, z), ready(x, z), field(x, z, r) (open farmland), lane(x, z), net() (highwayTraffic.net), poles: [PowerLines, ...], amish(x, z) -> bool, cover(x, z) (vegetation.js GROUND class, -1 unknown) });
 *   country.update(dt, { eye, you: { x, z, speed, car }, cars, hour, month, temp, darkness, light, rain, snow, wind, windK, inside, open (in the country), fog })
 */
import * as THREE from 'three';
import { Sprites, Copies, Birds, clamp, R, ease, hash, hours } from './lifeKit.js';
import { Clutter, Bits, box, tube, ball, ring, rod, model, paint, lettering, boards } from './clutter.js';
import { perched } from './critters.js';

export const COUNTRY = { CELL: 220, RANGE: 520, HERD: 8, BUGGY: 3.7 };
/** What's on the square of land (i, j). */
export function farmOf(i, j) {
    const s = hash(i * 12.71 + j * 311.7), h = (k) => hash(s * 991 + k * 7.31), r = h(1);
    return { kind: r < 0.14 ? 'cows' : r < 0.21 ? 'horses' : r < 0.42 ? 'bales' : r < 0.58 ? 'crop' : null, pump: h(2) < 0.06, scare: h(3) < 0.06, hives: h(4) < 0.07, stand: h(5) < 0.07, cross: h(6) < 0.05, n: 4 + Math.floor(h(7) * 5), yaw: h(8) * Math.PI, dx: (h(9) - 0.5) * 90, dz: (h(10) - 0.5) * 90, seed: s };
}
/** Grazed down, or mown for hay: inside a pasture's fence and among the bales (grass.js draws PASTURE there, whatever the land's cover). */
export function grazed(x, z) {
    const C = COUNTRY.CELL, i = Math.floor(x / C), j = Math.floor(z / C);
    for (const [a, b] of [[i, j], [x - i * C < 45 ? i - 1 : x - i * C > C - 45 ? i + 1 : i, j], [i, z - j * C < 45 ? j - 1 : z - j * C > C - 45 ? j + 1 : j]]) {
        const F = farmOf(a, b), bales = F.kind === 'bales';
        if (!bales && F.kind !== 'cows' && F.kind !== 'horses') continue;
        const dx = x - ((a + 0.5) * C + F.dx), dz = z - ((b + 0.5) * C + F.dz), c = Math.cos(F.yaw), s = Math.sin(F.yaw);
        if (Math.abs(dx * c - dz * s) < (bales ? 42 : 21) && Math.abs(dx * s + dz * c) < (bales ? 38 : 15)) return true;
    }
    return false;
}
/** What goes on in the fields: 0..1 each. */
export function farmWork(o) {
    const dry = o.rain < 0.05 && o.snow < 0.1 ? 1 : 0;
    return { combine: (o.month === 8 && dry) || o.month === 9 || (o.month === 10 && dry) ? dry * (hours(o.hour, 9, 22)) : 0, tractor: o.month === 3 || o.month === 4 ? dry * hours(o.hour, 7, 20) : 0, bales: o.month >= 5 && o.month <= 10 ? 1 : 0, duster: o.month >= 5 && o.month <= 7 ? dry * clamp(1.3 - o.windK * 3) * Math.max(hours(o.hour, 6, 11), hours(o.hour, 17, 20)) : 0 };
}
/** The big settlements: Holmes and Wayne, Geauga, Hardin (metres from the origin, radius). */
const AMISH = [[144000, 90000, 30000], [215000, -9600, 16000], [-4000, 86000, 14000]];
export const amishAt = (x, z) => AMISH.some(([a, b, r]) => Math.hypot(x - a, z - b) < r);

const WOODEN = 0x8f7350, IRON = 0x8d9296, PI2 = Math.PI / 2;
const cowBody = () => model([ball(0.5, 0, 1.02, 0.05, 0xece8df, 0.72, 0.74, 1.72, 12), ball(0.36, 0.14, 1.16, -0.2, 0x18161a, 0.72, 0.6, 1.0, 9), ball(0.36, -0.13, 1.1, 0.45, 0x18161a, 0.78, 0.72, 0.95, 9), ball(0.2, -0.24, 1.0, -0.4, 0x18161a, 0.6, 0.8, 0.9, 8), ball(0.13, 0, 0.68, 0.42, 0xe2a8a0, 1, 0.8, 1), rod([0, 1.3, 0.88], [0, 0.62, 0.98], 0.02, 0xd8d2c8), ball(0.05, 0, 0.58, 0.98, 0x18161a, 1, 1.6, 1, 6)]);
// (from the shoulder; the neck forwards)
const cowHead = () => model([rod([0, 0, 0.05], [0, 0.1, -0.42], 0.17, 0x18161a, 8), ball(0.17, 0, 0.12, -0.55, 0x18161a, 0.85, 0.9, 1.3, 9), box(0.07, 0.2, 0.12, 0, 0.2, -0.68, 0xece8df, 0.5), ball(0.1, 0, 0.03, -0.78, 0xd9a49a, 1, 0.8, 0.7, 8), ball(0.08, 0.2, 0.19, -0.44, 0x18161a, 1.5, 0.5, 0.6, 6), ball(0.08, -0.2, 0.19, -0.44, 0x18161a, 1.5, 0.5, 0.6, 6), box(0.03, 0.05, 0.005, 0.24, 0.16, -0.48, 0xe0c02a)]);
const horseBody = () => model([ball(0.5, 0, 1.22, 0.05, 0xffffff, 0.56, 0.62, 1.5, 12), ball(0.33, 0, 1.28, 0.55, 0xffffff, 0.84, 0.9, 1, 10), ball(0.3, 0, 1.25, -0.5, 0xffffff, 0.78, 1, 0.95, 10), rod([0, 1.42, 0.82], [0, 0.72, 1.02], 0.055, 0x2a2018, 6)]);
const horseHead = () => model([rod([0, -0.1, 0.08], [0, 0.48, -0.42], 0.15, 0xffffff, 8), ball(0.13, 0, 0.56, -0.5, 0xffffff, 0.8, 1, 1.15, 8), rod([0, 0.55, -0.55], [0, 0.32, -0.86], 0.085, 0xffffff, 7), ball(0.085, 0, 0.3, -0.88, 0x5a4a42, 1, 0.9, 0.8, 7), box(0.04, 0.55, 0.16, 0, 0.32, -0.12, 0x2a2018, -0.72), tube(0.005, 0.035, 0.13, 0.06, 0.73, -0.46, 0xffffff, 5), tube(0.005, 0.035, 0.13, -0.06, 0.73, -0.46, 0xffffff, 5)]);
const leg = () => model([tube(0.095, 0.05, 0.55, 0, -0.27, 0, 0xffffff, 7), tube(0.045, 0.04, 0.42, 0, -0.74, 0, 0xffffff, 6), tube(0.05, 0.065, 0.08, 0, -0.97, 0, 0x241d18, 7)]);
const LEGS = [[0.2, -0.52, 0], [-0.2, -0.52, Math.PI], [0.2, 0.6, Math.PI], [-0.2, 0.6, 0]];
function fence(w, d) {
    const P = [], run = (x0, z0, x1, z1) => { const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 3); for (let i = 0; i < n; i++) { const u = i / n; P.push(box(0.1, 1.3, 0.1, x0 + (x1 - x0) * u, 0.55, z0 + (z1 - z0) * u, i % 5 ? 0x7c6a52 : 0x93806a)); } for (const y of [0.35, 0.7, 1.08]) P.push(rod([x0, y, z0], [x1, y, z1], 0.007, 0xa9adb0, 3)); };
    run(-w, -d, w, -d); run(w, -d, w, d); run(w, d, -w, d); run(-w, d, -w, -d);
    return model(P);
}
function still() {
    const M = {};
    M.fence = fence(21, 15);
    M.trough = model([tube(0.9, 0.85, 0.6, 0, 0.3, 0, IRON, 16), tube(0.82, 0.82, 0.02, 0, 0.56, 0, 0x3f5560, 16)]);
    M.bale = model([tube(0.78, 0.78, 1.5, 0, 0.77, 0, 0xc9a95c, 18, 0, 0, PI2), ...[-0.45, 0, 0.45].map((x) => ring(0.785, 0.012, x, 0.77, 0, 0xe6dcc0, 0, PI2, 0, 18)), ...[0.25, 0.48].flatMap((r) => [-0.755, 0.755].map((x) => ring(r, 0.02, x, 0.77, 0, 0xa98a45, 0, PI2, 0, 14)))]);
    {
        const P = [];
        for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) P.push(rod([x * 1.1, 0, z * 1.1], [x * 0.16, 9, z * 0.16], 0.035, IRON, 4));
        for (let k = 0; k < 5; k++) { const y0 = k * 1.8, y1 = y0 + 1.8, r0 = 1.1 - 0.94 * y0 / 9, r1 = 1.1 - 0.94 * y1 / 9; for (const [a, b] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) P.push(rod([a[0] * r0, y0, a[1] * r0], [b[0] * r1, y1, b[1] * r1], 0.014, IRON, 3), rod([a[0] * r1, y1, a[1] * r1], [b[0] * r1, y1, b[1] * r1], 0.014, IRON, 3)); }
        M.pump = model(P);
    }
    M.scare = model([rod([0, 0, 0], [0, 1.9, 0], 0.03, WOODEN), rod([-0.75, 1.42, 0], [0.75, 1.42, 0], 0.025, WOODEN), box(0.52, 0.66, 0.24, 0, 1.15, 0, 0x8e3526), box(0.5, 0.17, 0.2, 0.42, 1.42, 0, 0x8e3526), box(0.5, 0.17, 0.2, -0.42, 1.42, 0, 0x8e3526), box(0.2, 0.62, 0.2, 0.13, 0.54, 0, 0x34486a), box(0.2, 0.62, 0.2, -0.13, 0.54, 0, 0x34486a), ball(0.16, 0, 1.72, 0, 0xcdb583, 1, 1.15, 1), tube(0.3, 0.3, 0.02, 0, 1.84, 0, 0xb08c48, 14), tube(0.11, 0.17, 0.2, 0, 1.94, 0, 0xb08c48, 12), ...[-0.78, 0.78].flatMap((x) => [0, 1, 2, 3].map((i) => rod([x * 0.86, 1.42, 0], [x * 1.1, 1.3 + i * 0.07, (i - 1.5) * 0.08], 0.008, 0xd8bc6a, 3)))]);
    M.hives = model([0, 1, 2, 3].flatMap((i) => { const x = (i - 1.5) * 0.95, c = [0xf0eee6, 0xdfe6ea, 0xf3ecd2, 0xe8efe2][i], n = 2 + (i % 2), P = [box(0.5, 0.16, 0.6, x, 0.08, 0, 0x7c6a52), box(0.47, 0.05, 0.56, x, 0.2 + n * 0.25, 0, 0xb9bec2), box(0.3, 0.02, 0.03, x, 0.2, -0.27, 0x1a1712)]; for (let k = 0; k < n; k++) P.push(box(0.42, 0.24, 0.5, x, 0.28 + k * 0.25, 0, c)); return P; }));
    {
        const P = [box(2.6, 0.06, 1.1, 0, 0.8, 0, WOODEN), box(2.6, 0.06, 0.5, 0, 1.12, 0.42, WOODEN), box(3, 0.05, 1.8, 0, 2.2, 0.1, 0xb8402a, -0.12)];
        for (const x of [-1.25, 1.25]) for (const z of [-0.5, 0.6]) P.push(box(0.08, 2.15, 0.08, x, 1.07, z, WOODEN));
        for (let i = 0; i < 16; i++) P.push(ball(0.085, -1.15 + (i % 8) * 0.14, 0.9, -0.28 + Math.floor(i / 8) * 0.2, 0xc62a1e, 1, 0.9, 1, 7)); for (let i = 0; i < 12; i++) P.push(ball(0.05, 0.2 + (i % 6) * 0.13, 0.87, -0.3 + Math.floor(i / 6) * 0.14, 0xe6c84a, 0.9, 0.8, 2.3, 7), ball(0.055, 0.2 + (i % 6) * 0.13, 0.87, -0.2 + Math.floor(i / 6) * 0.14, 0x6f9a3c, 0.9, 0.8, 1.6, 6));
        for (let i = 0; i < 7; i++) P.push(ball(0.2, -1.1 + i * 0.37, 0.16, -0.85 - (i % 2) * 0.25, i % 3 ? 0xdb7420 : 0x7f9a4a, 1, 0.82, 1, 9)); for (let i = 0; i < 8; i++) P.push(tube(0.04, 0.04, 0.12, -1.1 + i * 0.3, 1.21, 0.4, i % 2 ? 0xc8882a : 0x8a2436, 8));
        M.stand = model(P);
    }
    M.cross = model([box(0.07, 0.95, 0.05, 0, 0.47, 0, 0xf2f1ec), box(0.5, 0.07, 0.05, 0, 0.68, 0, 0xf2f1ec), ...Array.from({ length: 12 }, (_, i) => ball(0.045, Math.cos(i * 0.52) * 0.15, 0.68 + Math.sin(i * 0.52) * 0.15, -0.04, [0xd8406a, 0xf0e8e0, 0x8a4ab0, 0xe8c030][i % 4], 1, 1, 0.7, 5)), ...Array.from({ length: 7 }, (_, i) => ball(0.04, (i - 3) * 0.09, 0.12 + (i % 2) * 0.05, -0.1, [0xd03a3a, 0xf2c83a, 0xffffff][i % 3], 1, 1, 1, 5)), ball(0.07, 0.24, 0.07, -0.06, 0x9a6a44, 1, 1, 1), ball(0.05, 0.24, 0.17, -0.07, 0x9a6a44)]);
    return M;
}
const combine = () => model([box(2.5, 1.7, 4.2, 0, 2.05, 0.9, 0x2f7a34), box(2.3, 0.7, 2.6, 0, 3.2, 1.3, 0x2f7a34), box(1.9, 1.5, 1.5, 0, 2.7, -1.6, 0x26343c), box(2.0, 0.12, 1.7, 0, 3.5, -1.55, 0xe6c92a), box(1.0, 0.8, 2.2, 0, 1.25, -2.2, 0x2f7a34, 0.25), box(6, 0.75, 0.9, 0, 0.62, -3.5, 0x2f7a34), ...Array.from({ length: 8 }, (_, i) => tube(0.02, 0.17, 1.2, -2.63 + i * 0.75, 0.38, -4.2, 0xe6c92a, 8, -PI2 - 0.12)), ...[-1, 1].flatMap((s) => [tube(0.95, 0.95, 0.65, s * 1.55, 0.95, -0.7, 0x17181a, 18, 0, 0, PI2), tube(0.45, 0.45, 0.68, s * 1.55, 0.95, -0.7, 0xe6c92a, 12, 0, 0, PI2), tube(0.6, 0.6, 0.45, s * 1.35, 0.6, 2.7, 0x17181a, 16, 0, 0, PI2), tube(0.28, 0.28, 0.47, s * 1.35, 0.6, 2.7, 0xe6c92a, 10, 0, 0, PI2)]), tube(0.16, 0.16, 4.6, 1.5, 3.5, 1.4, 0x2f7a34, 9, PI2), tube(0.07, 0.07, 0.8, -0.9, 3.9, 2.1, 0x3a3d40, 8)]);
const tractor = () => model([box(0.95, 0.75, 2.1, 0, 1.35, -1.1, 0xb3261c), box(0.9, 0.35, 0.08, 0, 1.3, -2.17, 0x1a1a1c), box(1.5, 1.45, 1.3, 0, 2.15, 0.65, 0x26343c), box(1.6, 0.1, 1.45, 0, 2.92, 0.62, 0xb3261c), box(1.9, 0.12, 1.1, 0, 1.55, 0.95, 0xb3261c), tube(0.05, 0.05, 1.1, 0.35, 2.1, -1.3, 0x2b2b2d, 8), ...[-1, 1].flatMap((s) => [tube(0.88, 0.88, 0.5, s * 0.95, 0.88, 0.95, 0x17181a, 18, 0, 0, PI2), tube(0.42, 0.42, 0.53, s * 0.95, 0.88, 0.95, 0xe2dccb, 12, 0, 0, PI2), tube(0.5, 0.5, 0.35, s * 0.8, 0.5, -1.6, 0x17181a, 16, 0, 0, PI2), tube(0.24, 0.24, 0.37, s * 0.8, 0.5, -1.6, 0xe2dccb, 10, 0, 0, PI2)]),
    box(0.14, 0.14, 3.2, 0, 0.75, 3.1, 0x2a4f8c), box(3.6, 0.14, 0.14, 0, 0.75, 3.2, 0x2a4f8c), box(3.6, 0.14, 0.14, 0, 0.75, 4.4, 0x2a4f8c), ...Array.from({ length: 12 }, (_, i) => tube(0.3, 0.3, 0.03, -1.65 + i * 0.3, 0.3, i % 2 ? 3.2 : 4.4, 0x9aa0a4, 12, 0, 0.3, PI2))]);
const duster = () => model([ball(0.55, 0, 0, 0, 0xe8c21e, 0.85, 0.95, 5.2, 12), box(12, 0.13, 1.6, 0, -0.35, -0.3, 0xe8c21e), box(3.8, 0.09, 0.85, 0, 0.15, 2.7, 0xe8c21e), box(0.09, 1.35, 1, 0, 0.75, 2.7, 0x2a4f8c), box(0.62, 0.55, 1.2, 0, 0.65, 0.2, 0x26343c), box(9.5, 0.05, 0.06, 0, -0.62, 0.55, 0x8d9296), tube(0.33, 0.38, 0.5, 0, -1.05, -1.2, 0x17181a, 10, 0, 0, PI2), tube(0.05, 0.16, 0.4, 0, 0, -3.0, 0x2b2b2d, 9, -PI2), rod([0.9, -0.4, -1.2], [0, -1, -1.2], 0.05, 0x2b2b2d), rod([-0.9, -0.4, -1.2], [0, -1, -1.2], 0.05, 0x2b2b2d)]);
const buggy = () => model([box(1.25, 1.15, 1.5, 0, 1.5, 0.35, 0x17171a), box(1.35, 0.06, 1.75, 0, 2.1, 0.3, 0x202024), box(1.15, 0.6, 0.04, 0, 1.6, -0.42, 0x3a4248), box(0.5, 0.35, 0.02, 0, 1.72, 1.115, 0x3a4248), box(1.2, 0.1, 2.2, 0, 0.88, 0.1, 0x17171a), tube(0.001, 0.2, 0.02, 0, 1.25, 1.13, 0xff6a14, 3, PI2, 0, Math.PI), rod([0.42, 0.85, -0.8], [0.42, 1.05, -3.2], 0.025, 0x3a2c20), rod([-0.42, 0.85, -0.8], [-0.42, 1.05, -3.2], 0.025, 0x3a2c20), ball(0.16, 0.2, 1.72, 0.1, 0xe0b090), tube(0.24, 0.24, 0.02, 0.2, 1.83, 0.1, 0x15151a, 12), tube(0.13, 0.14, 0.13, 0.2, 1.9, 0.1, 0x15151a, 12)]);
const wheel = () => model([ring(1, 0.035, 0, 0, 0, 0x1c1a18, 0, PI2, 0, 22), tube(0.09, 0.09, 0.14, 0, 0, 0, 0x1c1a18, 8, 0, 0, PI2), ...[0, 1, 2, 3, 4, 5].map((i) => rod([0, Math.cos(i * 0.5236), Math.sin(i * 0.5236)], [0, -Math.cos(i * 0.5236), -Math.sin(i * 0.5236)], 0.02, 0x2a2420, 4))]);
const fan = () => model([...Array.from({ length: 14 }, (_, i) => { const a = i * 0.4488; return box(0.27, 0.95, 0.02, Math.sin(a) * 0.85, Math.cos(a) * 0.85, 0, 0xb9bec2, 0, 0, -a); }), ring(0.95, 0.015, 0, 0, 0, IRON, 0, 0, 0, 20), tube(0.09, 0.09, 0.2, 0, 0, 0.08, IRON, 8, PI2)]);
const tail = () => model([rod([0, 0, 0], [0, 0, 1.5], 0.025, IRON), box(0.02, 0.7, 0.9, 0, 0, 1.75, 0xb03a2a)]);

const MOO = (k) => [['sawtooth', 0, 118 * k, 165 * k, 0.5, 0.16], ['sawtooth', 0.45, 165 * k, 128 * k, 0.9, 0.15], ['n', 0, 330 * k, 260 * k, 1.3, 0.14, 2.5]], NEIGH = [['sawtooth', 0, 900, 1150, 0.18, 0.06], ...[0, 1, 2, 3, 4, 5].map((i) => ['sawtooth', 0.16 + i * 0.1, 1080 - i * 90, 980 - i * 90, 0.09, 0.055]), ['n', 0.7, 700, 400, 0.3, 0.2, 1]];
const COCK = [['sawtooth', 0, 520, 640, 0.16, 0.09], ['sawtooth', 0.2, 660, 700, 0.14, 0.09], ['sawtooth', 0.37, 760, 980, 0.3, 0.11], ['sawtooth', 0.66, 980, 560, 0.75, 0.1], ['n', 0.37, 1900, 1400, 0.9, 0.06, 2]];
const YIP = () => { const P = []; for (let i = 0; i < 22; i++) { const t = R(0, 4.2), f = R(620, 1050); P.push(['triangle', t, f, f * R(1.1, 1.5), R(0.08, 0.25), 0.07]); } for (let i = 0; i < 4; i++) { const t = R(0, 2.5), f = R(480, 700); P.push(['triangle', t, f, f * 1.5, 0.5, 0.08], ['triangle', t + 0.45, f * 1.5, f * 1.15, 1.3, 0.08]); } return P; };
const CLOP = [['n', 0, 1100, 700, 0.03, 0.5, 2.5], ['triangle', 0, 620, 380, 0.03, 0.14]], SCREECH = [['sawtooth', 0, 2500, 2700, 0.12, 0.03], ['sawtooth', 0.1, 2700, 1750, 0.95, 0.03], ['n', 0.05, 3000, 2000, 0.9, 0.06, 4]];
const COATS = [0x5a4434, 0x3a302a, 0x75604c, 0xb5aea4, 0x25211f].map((h) => new THREE.Color(h)), COW = [0xffffff, 0xffffff, 0xffffff, 0xe8d8c8].map((h) => new THREE.Color(h)), HAWK = new THREE.Color(0x7a5a40), PALE = new THREE.Color(0xe9e4da);

export class Country {
    constructor(scene, sounds, env) {
        this.env = env; this.sounds = sounds; this.M = still();
        this.things = new Clutter(scene, 'farm_things', { verts: 150000 });
        const P = paint({ name: 'Farm' }), C = (g, n, name, o = {}) => new Copies(scene, g, P, n, name, { shadow: true, ...o });
        this.cow = C(cowBody(), 50, 'cows', { color: true }); this.cowHead = C(cowHead(), 50, 'cow_heads', { color: true }); this.horse = C(horseBody(), 24, 'horses', { color: true }); this.horseHead = C(horseHead(), 24, 'horse_heads', { color: true }); this.legs = C(leg(), 300, 'farm_legs', { color: true });
        this.combines = C(combine(), 3, 'combines'); this.tractors = C(tractor(), 3, 'tractors'); this.plane = C(duster(), 1, 'crop_duster'); this.buggies = C(buggy(), 4, 'buggies'); this.wheels = C(wheel(), 16, 'buggy_wheels');
        this.fans = C(fan(), 8, 'wind_pumps'); this.tails = C(tail(), 8, 'wind_pump_tails'); this.hawks = C(perched(), 8, 'hawks', { color: true });
        this.sign = boards(scene, lettering([['FRESH', 0.2, 40, '#2c5a24'], ['SWEET CORN', 0.48, 44, '#2c5a24'], ['TOMATOES · EGGS', 0.77, 30, '#8a2a1c']], { back: '#f0e6cc' }), 1.1, 0.7, 8, 'farm_stand_signs');
        this.sets = [this.cow, this.cowHead, this.horse, this.horseHead, this.legs, this.combines, this.tractors, this.plane, this.buggies, this.wheels, this.fans, this.tails, this.hawks, this.sign];
        this.birds = new Birds(scene, 40, 'gulls_and_hawks'); this.lights = new Sprites(scene, { capacity: 40, name: 'farm_lights', far: 900 });
        this.dust = new Bits(scene, 'farm_dust', { capacity: 420, puff: true, far: 600 });
        this.cells = new Map(); this.t = 0; this.scanT = 0; this.was = ''; this.list = []; this.cart = []; this.cartT = 3; this.hawk = null; this.hawkT = 5; this.crow = 20; this.yip = 40; this.fly = null; this.flyT = 15;
        this.count = { farms: 0, cows: 0, horses: 0, buggies: 0, flights: 0, hawks: 0, yips: 0 };
    }

    /** The square (i, j), once everything round it has loaded; null if it's built on, wet or a road. */
    _cell(i, j) {
        const C = COUNTRY.CELL, F = farmOf(i, j), E = this.env, x = (i + 0.5) * C + F.dx, z = (j + 0.5) * C + F.dz;
        if (!F.kind && !F.pump && !F.scare && !F.hives && !F.stand && !F.cross) return null;
        if (!E.ready(x, z)) return undefined;
        const Q = { F, x, z, still: [], herd: [], i, j }, c = Math.cos(F.yaw), s = Math.sin(F.yaw), at = (a, b) => ({ x: x + a * c + b * s, z: z - a * s + b * c }), G = (p) => E.ground(p.x, p.z), put = (m, p, yaw = 0, k = 1, o = {}) => { const y = G(p); if (Number.isFinite(y)) Q.still.push({ geo: this.M[m], x: p.x, y, z: p.z, yaw, s: k, ...o }); return y; };
        const open = E.field(x, z, 26);
        if (open && (F.kind === 'cows' || F.kind === 'horses')) {
            // (level enough for a fence in one piece)
            const ys = [[-21, -15], [21, -15], [21, 15], [-21, 15], [0, 0]].map(([a, b]) => G(at(a, b)));
            if (ys.every(Number.isFinite) && Math.max(...ys) - Math.min(...ys) < 1) {
                put('fence', { x, z }, F.yaw); put('trough', at(-17, 11));
                for (let n = 0; n < (F.kind === 'cows' ? F.n : Math.min(4, F.n - 2)); n++) { const a = hash(F.seed * 77 + n) * 36 - 18, b = hash(F.seed * 177 + n) * 26 - 13, p = at(a, b); Q.herd.push({ a, b, x: p.x, z: p.z, y: G(p), yaw: hash(n + F.seed) * 6.28, way: 0, walk: 0, t: R(0, 20), down: Math.random() < 0.7 ? 1 : 0, dip: 0.5, step: 0, c: F.kind === 'cows' ? COW[n % 4] : COATS[Math.floor(hash(F.seed * 9 + n) * 5)], s: 0.9 + hash(n * 3 + F.seed) * 0.2 }); }
                Q.at = at; Q.kind = F.kind;
            }
        } else if (open && F.kind === 'bales') { for (let n = 0; n < 7 + F.n; n++) { const p = at((n % 4 - 1.5) * 17 + hash(n + F.seed) * 7, (Math.floor(n / 4) - 1.5) * 15 + hash(n * 3 + F.seed) * 6); if (E.field(p.x, p.z, 3)) { put('bale', p, F.yaw + (hash(n) - 0.5) * 0.5, 1, { bale: true }); } } } else if (open && F.kind === 'crop' && [4, 5, 6, -1].includes(E.cover(x, z)) && E.field(at(45, 0).x, at(45, 0).z, 9) && E.field(at(-45, 0).x, at(-45, 0).z, 9)) { Q.work = { a: R(-40, 40), b: -18, dir: 1, turn: 0 }; Q.at = at; }
        const side = at(34, 30);
        if (F.pump && E.field(side.x, side.z, 5)) { const y = put('pump', side); Q.pump = { ...side, y: y + 9.15, r: R(0, 6) }; put('trough', { x: side.x + 2.6, z: side.z }); }
        const p2 = at(-34, 28);
        if (F.scare && E.field(p2.x, p2.z, 4)) put('scare', p2, F.yaw * 2);
        const p3 = at(30, -32);
        if (F.hives && E.field(p3.x, p3.z, 4)) { put('hives', p3, F.yaw); Q.hives = p3; }
        if (F.stand || F.cross) {
            const q = E.lane(x, z) || E.lane(x + 60, z) || E.lane(x - 60, z) || E.lane(x, z + 60) || E.lane(x, z - 60);
            if (q) { const off = F.stand ? 7 : 4.6, p = { x: q.x + Math.cos(q.yaw) * off, z: q.z - Math.sin(q.yaw) * off }; if (E.field(p.x, p.z, 2)) { const yaw = q.yaw + PI2; if (F.stand) { const y = put('stand', p, yaw, 1, { stand: true }); Q.sign = { x: p.x + Math.sin(q.yaw) * 2.6 - Math.cos(q.yaw) * 1.2, y, z: p.z + Math.cos(q.yaw) * 2.6 + Math.sin(q.yaw) * 1.2, yaw: q.yaw + Math.PI }; } else put('cross', p, yaw); } }
        }
        return Q;
    }

    update(dt, o) {
        this.t += dt;
        const E = o.eye, W = this.now = farmWork(o), near = o.open || this.any;
        if (this.all) for (const k in W) W[k] = 1;
        if ((this.scanT -= dt) < 0) {
            this.scanT = 0.6;
            const C = COUNTRY.CELL, r = COUNTRY.RANGE, list = [];
            let made = 0;
            for (let i = Math.floor((E.x - r) / C); i <= Math.floor((E.x + r) / C); i++) for (let j = Math.floor((E.z - r) / C); j <= Math.floor((E.z + r) / C); j++) {
                const key = i * 100003 + j;
                let Q = this.cells.get(key);
                if (Q === undefined && made < 2) { made++; Q = this._cell(i, j); if (Q !== undefined) this.cells.set(key, Q); }
                if (Q && Math.hypot(Q.x - E.x, Q.z - E.z) < r + 60) list.push(Q);
            }
            if (this.cells.size > 400) this.cells.clear();
            this.list = list; this.count.farms = list.length;
            const stand = o.month >= 5 && o.month <= 9, key = list.map((Q) => Q.i * 7 + Q.j).join() + (W.bales ? 1 : 0) + (stand ? 1 : 0);
            if (key !== this.was && !this.things.todo) { this.was = key; this.stand = stand || this.all; this.things.fill(list.flatMap((Q) => Q.still.filter((e) => (!e.bale || W.bales) && (!e.stand || this.stand))), E); }
        }
        this.things.step();
        for (const s of this.sets) s.begin(E);
        this.birds.begin(E, 0.25 + 0.75 * o.light, o.fog); this.lights.begin(E);
        let noise = null, nd = 260;
        for (const Q of this.list) {
            if (Q.herd.length) this._herd(dt, o, Q);
            if (Q.work) { const d = this._machine(dt, o, Q, W); if (d < nd) { nd = d; noise = Q.work; } }
            if (Q.pump) { const P = Q.pump, yaw = Math.atan2(-o.wind.x, -o.wind.z) + Math.PI, sp = o.windK < 0.03 ? 0 : 0.5 + o.windK * 7; P.r += sp * dt; P.yaw = P.yaw === undefined ? yaw : P.yaw + (((yaw - P.yaw + Math.PI * 5) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 0.3); this.fans.put(P.x - Math.sin(P.yaw) * 0.3, P.y, P.z - Math.cos(P.yaw) * 0.3, P.yaw, 0, P.r); this.tails.put(P.x, P.y, P.z, P.yaw); }
            if (Q.sign && this.stand) this.sign.put(Q.sign.x, Q.sign.y + 0.45, Q.sign.z, Q.sign.yaw);
            if (Q.hives && o.temp > 55 && o.rain < 0.05 && o.light > 0.6) { const d = Math.hypot(Q.hives.x - E.x, Q.hives.z - E.z); if (d < 40) for (let i = 0; i < 26; i++) { const a = this.t * (1.3 + hash(i) * 2) + i * 2.4, r = 0.5 + hash(i * 3) * 2.2; this.lights.add(Q.hives.x + Math.cos(a) * r, this.env.ground(Q.hives.x, Q.hives.z) + 0.5 + Math.sin(a * 1.7 + i) * 0.5, Q.hives.z + Math.sin(a * 1.1) * r, 0.03, 0.22, 0.15, 0.03, 0.8); } }
        }
        const P = noise && !o.inside ? this.sounds.place(noise.x, noise.z, 260) : null;
        this.sounds.loop('farmengine', { f: 95, q: 1.4 }).set(P ? P.gain * 1.1 : 0, P ? P.pan : 0);
        this._carts(dt, o);
        this._hawk(dt, o, near);
        this._duster(dt, o, W, near);
        for (const s of this.sets) s.end();
        this.birds.end(); this.lights.end(); this.dust.update(dt, o);
        // ---- what you hear: a cockerel somewhere at first light, coyotes setting each other off after dark ----
        if (near && !o.inside) {
            if ((this.crow -= dt * (hours(o.hour, 4.8, 8.2) > 0.5 ? 1 : 0)) < 0) { this.crow = R(9, 30); const a = R(0, 6.28), d = R(60, 190); this.sounds.play('cockerel', COCK, { x: E.x + Math.cos(a) * d, z: E.z + Math.sin(a) * d, range: 420, level: 0.7, rate: R(0.9, 1.1), late: true }); }
            if ((this.yip -= dt * (o.darkness > 0.8 && o.rain < 0.1 ? 1 : 0)) < 0) { this.yip = R(70, 190); this.count.yips++; const a = R(0, 6.28), d = R(220, 420); this.sounds.play('coyotes', YIP(), { x: E.x + Math.cos(a) * d, z: E.z + Math.sin(a) * d, range: 900, level: 0.8, late: true }); }
        }
    }

    _herd(dt, o, Q) {
        const cows = Q.kind === 'cows', B = cows ? this.cow : this.horse, H = cows ? this.cowHead : this.horseHead, hip = cows ? 0.86 : 1.02, E = o.eye, far = Math.hypot(Q.x - E.x, Q.z - E.z);
        this.count[cows ? 'cows' : 'horses'] = Q.herd.length;
        for (const h of Q.herd) {
            const scared = Math.hypot(h.x - o.you.x, h.z - o.you.z) < (o.you.car ? 9 : o.you.speed > 3 ? 8 : 3) && o.you.speed > 0.5;
            if (scared && h.walk <= 0) { h.walk = R(2, 4); h.way = Math.atan2(o.you.x - h.x, o.you.z - h.z) + R(-0.4, 0.4); h.fast = cows ? 2.2 : 5; }
            if ((h.t -= dt) < 0) { h.t = R(5, 24); if (Math.random() < 0.45) { h.walk = R(2, 7); h.way = h.yaw + R(-1.4, 1.4); h.fast = 0.6; } h.down = Math.random() < (o.snow > 0.4 ? 0.3 : 0.72) ? 1 : 0; if (far < 220 && Math.random() < 0.14) this.sounds.play('moo', cows ? MOO(0.85 + hash(h.a) * 0.4) : NEIGH, { x: h.x, z: h.z, range: 240, level: 0.55 }); }
            let sp = 0;
            if (h.walk > 0) {
                h.walk -= dt; sp = h.fast;
                h.yaw += (((h.way - h.yaw + Math.PI * 5) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 1.6);
                // (in its own square of field: a along, b across)
                const dx = -Math.sin(h.yaw) * sp * dt, dz = -Math.cos(h.yaw) * sp * dt, c = Math.cos(Q.F.yaw), s = Math.sin(Q.F.yaw), a = h.a + dx * c - dz * s, b = h.b + dx * s + dz * c;
                if (Math.abs(a) < 19 && Math.abs(b) < 13) { h.a = a; h.b = b; h.x += dx; h.z += dz; const y = this.env.ground(h.x, h.z); if (Number.isFinite(y)) h.y = y; } else { h.way += Math.PI * 0.7; sp = 0; }
            }
            h.step += dt * (sp > 0 ? 2.5 + sp * 2 : 0);
            h.dip += ((h.walk > 0 ? 0.15 : h.down) - h.dip) * Math.min(1, dt * 1.3);
            const S = h.s, s = Math.sin(h.yaw), c = Math.cos(h.yaw), amp = sp > 0 ? 0.28 + sp * 0.06 : 0, P = (x, y, z) => [h.x + (x * c + z * s) * S, h.y + y * S, h.z + (-x * s + z * c) * S];
            B.put(h.x, h.y + Math.abs(Math.sin(h.step)) * amp * 0.08, h.z, h.yaw, 0, 0, S, S, S, h.c);
            const n = P(0, cows ? 1.18 : 1.36, cows ? -0.72 : -0.66), chew = h.down && h.walk <= 0 ? Math.sin(this.t * 3 + h.a) * 0.04 : 0;
            H.put(n[0], n[1], n[2], h.yaw + Math.sin(this.t * 0.35 + h.b) * 0.25, -(cows ? 1.02 : 1.75) * h.dip + 0.12 + chew, 0, S, S, S, h.c);
            for (const [x, z, p] of LEGS) { const q = P(x * (cows ? 1 : 0.85), hip, z); this.legs.put(q[0], q[1], q[2], h.yaw, Math.sin(h.step + p) * amp, 0, S, S * hip, S, cows ? PALE : h.c); }
        }
    }

    /** The combine or the tractor, up and down its field. */
    _machine(dt, o, Q, W) {
        const k = W.combine > 0.3 ? 'combine' : W.tractor > 0.3 ? 'tractor' : null, J = Q.work;
        if (!k) return 1e9;
        const w = k === 'combine' ? 6 : 3.6, v = k === 'combine' ? 2.3 : 2.9;
        if (J.turn > 0) { J.turn -= dt; if (J.turn <= 0) { J.dir *= -1; J.b += w; if (J.b > 19) J.b = -18; } } else { J.a += J.dir * v * dt; if (Math.abs(J.a) > 44) { J.a = 44 * Math.sign(J.a); J.turn = 4; } }
        // (round at the end of the row in an arc)
        const u = J.turn > 0 ? 1 - J.turn / 4 : 0, a = J.a + J.dir * Math.sin(u * Math.PI) * w, b = J.b + w * u, p = Q.at(a, b), y = this.env.ground(p.x, p.z), ahead = J.dir > 0 ? u * Math.PI : Math.PI - u * Math.PI;
        if (!Number.isFinite(y)) return 1e9;
        // (heading ahead = 0 is along +a: turned by the field's own yaw)
        const fx = Math.cos(ahead), fz = Math.sin(ahead), c = Math.cos(Q.F.yaw), s = Math.sin(Q.F.yaw), dx = fx * c + fz * s, dz = -fx * s + fz * c, yaw = Math.atan2(-dx, -dz);
        J.x = p.x; J.z = p.z;
        (k === 'combine' ? this.combines : this.tractors).put(p.x, y + Math.sin(this.t * 9) * 0.01, p.z, yaw, Math.sin(this.t * 1.3) * 0.01);
        const d = Math.hypot(p.x - o.eye.x, p.z - o.eye.z), back = k === 'combine' ? 3.2 : 4.6;
        if (d < 480 && J.turn <= 0 && (J.d = (J.d || 0) - dt) < 0) { J.d = 0.09; const dry = o.wet > 0.2 ? 0.35 : 1; this.dust.spawn({ x: p.x - dx * back + R(-1.5, 1.5), y: y + 0.8, z: p.z - dz * back + R(-1.5, 1.5), vx: R(-0.6, 0.6), vy: R(0.4, 1.3), vz: R(-0.6, 0.6), T: R(3, 6), s: 1.3, grow: 0.9, drag: 0.5, sail: 0.6, c: k === 'combine' ? [0.78, 0.7, 0.5] : [0.5, 0.42, 0.34], a: 0.26 * dry }); }
        if (o.darkness > 0.3) for (const q of [-0.8, 0.8]) { this.lights.add(p.x + dx * 2.4 - dz * q, y + 3.3, p.z + dz * 2.4 + dx * q, 2.2, 1, 0.95, 0.8, 0.5 * o.darkness); this.lights.add(p.x + dx * 2.4 - dz * q, y + 3.3, p.z + dz * 2.4 + dx * q, 0.3, 1, 0.97, 0.9, o.darkness); }
        // gulls after what the plough turns up
        if (k === 'tractor' && d < 320 && o.light > 0.5) for (let i = 0; i < 12; i++) { const t = this.t * (0.5 + hash(i) * 0.4) + i * 1.9, r = 2.5 + hash(i * 5) * 6, x = p.x - dx * (8 + hash(i * 3) * 7) + Math.cos(t) * r, z = p.z - dz * (8 + hash(i * 3) * 7) + Math.sin(t) * r; this.birds.put(x, y + 1.5 + hash(i * 7) * 4 + Math.sin(t * 1.7) * 1.1, z, -t + Math.PI, 0, 0.35, 1.25, this.t * 9 + i, 0.1, 0.55, 0.92, 0.94, 0.95); }
        return d;
    }

    /** A hawk on a power pole, watching the verge. */
    _hawk(dt, o, near) {
        const E = o.eye, H = this.hawk;
        if (!H) {
            if ((this.hawkT -= dt) > 0 || !near || o.light < 0.5 || o.rain > 0.3) return;
            this.hawkT = R(6, 15);
            for (const S of this.env.poles) { const L = S.poles; if (!L) continue; const l = L.near(E.x + R(-140, 140), E.z + R(-140, 140), 70, []).filter((i) => !L.state[i] && Math.hypot(L.x[i] - E.x, L.z[i] - E.z) > 55); if (l.length) { const i = l[Math.floor(Math.random() * l.length)]; this.hawk = { x: L.x[i], y: L.y[i] + L.height, z: L.z[i], yaw: R(0, 6), up: 0, L, i }; this.count.hawks++; return; } }
            return;
        }
        const d = Math.hypot(H.x - E.x, H.z - E.z);
        if (!H.up) {
            this.hawks.put(H.x, H.y, H.z, H.yaw + Math.sin(this.t * 0.4) * 0.5, 0, 0, 2.3, 2.3, 2.3, HAWK);
            if (d > 300 || H.L.state[H.i]) { this.hawk = null; return; }
            if (d < 26 || (d < 80 && Math.random() < dt / 50)) { H.up = 0.01; H.way = Math.atan2(H.z - E.z, H.x - E.x) + R(-0.5, 0.5); this.sounds.play('hawk', SCREECH, { x: H.x, z: H.z, range: 260, level: 0.5 }); }
            return;
        }
        // away low, then round and up on the air
        H.up += dt; const sp = 11; H.way += dt * (H.up > 3 ? 0.42 : 0);
        H.x += Math.cos(H.way) * sp * dt; H.z += Math.sin(H.way) * sp * dt; H.y += (H.up < 1.2 ? -2.2 : H.up < 3 ? 2 : 2.6) * dt;
        this.birds.put(H.x, H.y, H.z, Math.atan2(-Math.cos(H.way), -Math.sin(H.way)), 0, H.up > 3 ? -0.3 : 0, 1.3, this.t * (H.up < 3 ? 16 : 1), 0.12, H.up < 3 ? 0.7 : 0.04, 0.42, 0.3, 0.2);
        if (H.up > 34) { this.hawk = null; this.hawkT = R(20, 60); }
    }

    /** Down over a field, spraying, up over the trees and round for the next one. */
    _duster(dt, o, W, near) {
        const E = o.eye, loop = this.sounds.loop('duster', { f: 190, q: 2.2 });
        if (!this.fly) {
            loop.set(0);
            if (!near || W.duster < 0.5 || (this.flyT -= dt) > 0) return;
            const a = R(0, 6.28), d = R(120, 300), x = E.x + Math.cos(a) * d, z = E.z + Math.sin(a) * d;
            this.flyT = 5;
            if (!this.env.field(x, z, 20)) return;
            this.fly = { x, z, y: this.env.ground(x, z), way: R(0, 6.28), t: -12, n: 3 + Math.floor(R(0, 3)), side: Math.random() < 0.5 ? 1 : -1, spray: 0 }; this.count.flights++;
        }
        const F = this.fly, sp = 46, u = F.t * sp, fx = Math.cos(F.way), fz = Math.sin(F.way);
        F.t += dt;
        // (level over the field for 4 s, and up either side of it)
        const h = 5 + 60 * ease(110, 420, Math.abs(u)), x = F.x + fx * u, z = F.z + fz * u, y = F.y + h, pitch = ease(110, 260, Math.abs(u)) * (1 - ease(260, 420, Math.abs(u))) * 0.32 * Math.sign(u), yaw = Math.atan2(-fx, -fz), d = Math.hypot(x - E.x, z - E.z);
        this.plane.put(x, y, z, yaw, pitch, Math.sin(this.t * 1.3) * 0.04);
        this.lights.add(x + fx * 3.3, y, z + fz * 3.3, 1.9, 0.5, 0.5, 0.5, 0.12);
        if (Math.abs(u) < 105) for (let i = 0; i < 3; i++) { const q = R(-4.7, 4.7), b = R(0, sp * dt); this.dust.spawn({ x: x - fx * (1 + b) - fz * q, y: y - 0.7, z: z - fz * (1 + b) + fx * q, vx: fx * 6, vy: -1.3, vz: fz * 6, T: 4.5, s: 0.9, grow: 1, drag: 1.2, sail: 0.35, c: [0.92, 0.95, 0.98], a: 0.3, floor: F.y }); }
        const P = this.sounds.place(x, z, 900), to = ((x - E.x) * fx + (z - E.z) * fz) / Math.max(1, d);
        loop.set(o.inside ? 0 : P.gain * 1.3, P.pan, 190 / (1 + to * sp / 343));
        if (F.t > 12) { if (--F.n <= 0) { this.fly = null; this.flyT = R(60, 160); return; } F.way += Math.PI; F.x += -Math.sin(F.way) * 11 * F.side; F.z += Math.cos(F.way) * 11 * F.side; F.side *= -1; F.t = -12; }
    }

    /** Buggies, on the shoulder at a trot. */
    _carts(dt, o) {
        const E = o.eye, N = this.env.net();
        if ((this.cartT -= dt) < 0) {
            this.cartT = R(4, 12);
            if (N && this.cart.length < 3 && (this.env.amish(E.x, E.z) || this.amish) && hours(o.hour, 6, 21) > 0.5) {
                const l = N.waysNear(E.x, E.z, 420).filter((w) => !w.big && !w.oneway && w.len > 120);
                if (l.length) { const w = l[Math.floor(Math.random() * l.length)], dir = Math.random() < 0.5 ? 1 : -1, s = R(0, w.len), q = N.sample(w, dir, s), d = Math.hypot(q.x - E.x, q.z - E.z); if (d > (this.amish ? 10 : 150) && d < 420) { this.cart.push({ w, dir, s, roll: 0, step: 0, c: COATS[Math.floor(R(0, 3))], clop: 0 }); this.count.buggies++; } }
            }
        }
        for (let i = this.cart.length - 1; i >= 0; i--) {
            const B = this.cart[i], v = 3.6;
            B.s += v * dt; B.roll += v * dt; B.step += dt * 9;
            if (B.s > B.w.len) { const n = N.next(B.w, B.dir); if (!n || n.w.big) { this.cart.splice(i, 1); continue; } B.s -= B.w.len; B.w = n.w; B.dir = n.dir; }
            const q = N.sample(B.w, B.dir, B.s, _a), ax = q.x, az = q.z, off = Math.min(COUNTRY.BUGGY, (B.w.width || 7) / 2 + 0.3);
            // (round a corner gently, not all at once)
            B.hx = B.hx === undefined ? q.dx : B.hx + (q.dx - B.hx) * Math.min(1, dt * 2.5); B.hz = B.hz === undefined ? q.dz : B.hz + (q.dz - B.hz) * Math.min(1, dt * 2.5);
            const l = Math.hypot(B.hx, B.hz) || 1, fx = B.hx / l, fz = B.hz / l, x = ax - fz * off, z = az + fx * off, y = this.env.ground(x, z), d = Math.hypot(x - E.x, z - E.z), yaw = Math.atan2(-fx, -fz);
            if (d > 560 || !Number.isFinite(y)) { this.cart.splice(i, 1); continue; }
            const bob = Math.sin(B.step * 2) * 0.012;
            this.buggies.put(x, y + bob, z, yaw);
            for (const [a, b, r] of [[0.68, 0.95, 0.62], [-0.68, 0.95, 0.62], [0.62, -0.75, 0.52], [-0.62, -0.75, 0.52]]) this.wheels.put(x - fz * a - fx * b, y + r, z + fx * a - fz * b, yaw, -B.roll / r, 0, 1, r, r);
            const hx = x + fx * 2.5, hz = z + fz * 2.5, hy = this.env.ground(hx, hz), Y = (Number.isFinite(hy) ? hy : y) + Math.abs(Math.sin(B.step)) * 0.05;
            this.horse.put(hx, Y, hz, yaw, 0, 0, 1, 1, 1, B.c); this.horseHead.put(hx + fx * 0.66, Y + 1.36, hz + fz * 0.66, yaw, Math.sin(B.step * 2) * 0.05, 0, 1, 1, 1, B.c);
            for (const [a, b, p] of LEGS) this.legs.put(hx - fz * a * 0.85 - fx * b, Y + 1.02, hz + fx * a * 0.85 - fz * b, yaw, Math.sin(B.step + p) * 0.5, 0, 1, 1.02, 1, B.c);
            if (o.darkness > 0.3) { this.lights.add(x - fx * 1.15 + fz * 0.55, y + 1.5, z - fz * 1.15 - fx * 0.55, 0.4, 1, 0.12, 0.05, 0.9); this.lights.add(x + fx * 0.5 + fz * 0.68, y + 1.5, z + fz * 0.5 - fx * 0.68, 0.45, 1, 0.8, 0.5, 0.9); }
            if (d < 120 && (B.clop -= dt) < 0) { B.clop = 0.175; this.sounds.play('clop', CLOP, { x: hx, z: hz, range: 120, level: R(0.45, 0.7), rate: R(0.9, 1.1) }); }
        }
    }
}
const _a = {};
