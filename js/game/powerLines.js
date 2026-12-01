/**
 * js/game/powerLines.js
 *
 * Bowling Green's overhead power lines (data/powerLines.json, baked by tools/buildPowerLines.mjs from OSM; the map's
 * own OSM2World stick poles and straight tube wires are dropped by mapPartParse.js DROP_GROUPS):
 *   - distribution poles (minor_line): a weathered, creosoted wooden pole with a crossarm and braces, two pin
 *     insulators on the arm and one on the pole top, the neutral and a phone / cable line lower down, a pole tag;
 *     some carry a transformer can; end and corner poles are guyed to an anchor in the ground
 *   - sub-transmission poles (power=line on poles): taller, a longer arm with post insulators, and a distribution
 *     underbuild arm below it
 *   - wires sag between poles (a parabola, longer spans sag more), each pole's arm turned square to its line
 *   - OSM2World's towers stay in the map; their wires are drawn from here
 *
 * Poles are a poles.js PoleSet: a car over BREAK m/s takes one down. It falls the way it was hit, sometimes held up
 * by its wires at a lean, with a big arc of sparks off the top as the lines short; the wires go slack and drape to
 * the ground, and some snap: their loose ends lie on the ground spitting sparks and buzzing for LIVE_TIME seconds
 * (`shockAt` tells game.html whether you've walked into one). Local to each game.
 *
 * Debug: window.__POWER__ (game.html): stats(), knockNearest(lamp), lines.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PoleSet } from './poles.js';
import { ParticlePool, softDotTexture } from './impacts.js';

export const POWER_CONFIG = Object.freeze({
    BREAK: 15,              // m/s closing speed that snaps a pole (~34 mph); slower, the car stops dead against it
    SLOW: 0.45,             // of the car's speed lost going through one
    DRAW: 480,              // poles further than this aren't drawn
    WIRE_DRAW: 620,         // wire cells further than this are hidden
    REBUILD_MOVE: 24,
    WIRE_SEG: 8,
    CELL: 256,              // wire cells (m)
    LIVE_TIME: 30,          // s a snapped live wire sparks on the ground
    SHOCK_R: 1.4,           // m from a live end that hurts
    HANG_CHANCE: 0.35       // a fallen pole left hanging off its wires at a lean
});
const P = POWER_CONFIG;

// Each kind's height and where its wires attach: [x along the arm, y] (local frame: the line runs along +Z)
const H_DIST = 10.4, H_LINE = 13.6;
const MINOR_DIST = [[-1.05, 9.78], [1.05, 9.78], [0, H_DIST + 0.27], [0, 8.6], [0, 6.1]];
const MINOR_LINE = [[-1.05, 10.38], [1.05, 10.38], [0, 10.9], [0, 9.3], [0, 6.3]];
const LINE_LINE = [[-1.4, 13.35], [1.4, 13.35], [0, H_LINE + 0.45]];
const TOWER_LINE = [[-4.2, 20.6], [4.2, 20.6], [0, 23.6]];
const TOWER_MINOR = [[-1.05, 9.8], [1.05, 9.8], [0, 10.6], [0, 8.6], [0, 6.1]];
const attachOf = (kind, line) => (kind === 2 ? (line ? TOWER_LINE : TOWER_MINOR) : kind === 1 ? (line ? LINE_LINE : MINOR_LINE) : (line ? LINE_LINE : MINOR_DIST));
const GUY_AT = 8.4, GUY_OUT = 4.2;

function hash01(n) {
    let h = (n | 0) ^ 0x9e3779b9;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ------------------------------------------------------------------------------------------------
// Geometry (vertex coloured; base at the origin, the line along +Z, the arm along X)
// ------------------------------------------------------------------------------------------------
function paint(geo, hex, jitter = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const c = new THREE.Color(hex), n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
        const k = 1 + (jitter ? (hash01(i * 31 + 7) - 0.5) * jitter : 0);
        col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (g.attributes.uv) g.deleteAttribute('uv');
    return g;
}
const at = (geo, x, y, z) => { geo.translate(x, y, z); return geo; };

function woodPole(h, rBot, rTop) {
    const parts = [];
    // creosote-dark butt, weathered grey-brown above (split into bands so it isn't one flat colour)
    const bands = [[0, 1.3, 0x3a2c22], [1.3, 0.38 * h, 0x5c4b3c], [0.38 * h, 0.62 * h, 0x6b5a49], [0.62 * h, h, 0x726252]];
    for (const [y0, y1, c] of bands) {
        const r0 = rBot + (rTop - rBot) * (y0 / h), r1 = rBot + (rTop - rBot) * (y1 / h);
        parts.push(paint(at(new THREE.CylinderGeometry(r1, r0, y1 - y0, 9, 1), 0, (y0 + y1) / 2, 0), c, 0.12));
    }
    // the pole tag and a few climbing-step bolts
    parts.push(paint(at(new THREE.BoxGeometry(0.09, 0.13, 0.01), 0, 1.75, rBot - 0.01), 0xb8bcc0));
    parts.push(paint(at(new THREE.BoxGeometry(0.025, 0.16, 0.012), 0.0, 2.05, rBot - 0.012), 0x2c2c2c));
    return parts;
}

function insulator(x, y, z, tall = false) {
    const parts = [];
    const h = tall ? 0.42 : 0.2;
    parts.push(paint(at(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 5), x, y - 0.04, z), 0x555a5e));
    parts.push(paint(at(new THREE.CylinderGeometry(0.035, 0.05, h, 8), x, y + h / 2, z), 0x8f9a94));
    for (let k = 0; k < (tall ? 4 : 2); k++) parts.push(paint(at(new THREE.CylinderGeometry(0.075, 0.08, 0.028, 10), x, y + 0.05 + k * (h - 0.06) / Math.max(1, (tall ? 3 : 1)), z), 0xa2ada6));
    return parts;
}

function crossarm(y, len, z = 0.17) {
    const parts = [];
    parts.push(paint(at(new THREE.BoxGeometry(len, 0.095, 0.12), 0, y, z), 0x5d4c3c, 0.1));
    // flat braces from under the arm down to the pole
    for (const s of [-1, 1]) {
        const b = new THREE.BoxGeometry(0.04, 0.95, 0.012);
        b.rotateZ(s * 0.62);
        parts.push(paint(at(b, s * 0.3, y - 0.42, z - 0.05), 0x6a6e70));
    }
    parts.push(paint(at(new THREE.CylinderGeometry(0.02, 0.02, 0.36, 6).rotateX(Math.PI / 2), 0, y, z - 0.05), 0x444444));
    return parts;
}

function bracket(y, w = 0.08) {
    return [paint(at(new THREE.BoxGeometry(w, 0.1, 0.22), 0, y, 0), 0x3d4043), paint(at(new THREE.CylinderGeometry(0.03, 0.03, 0.06, 8).rotateZ(Math.PI / 2), 0, y + 0.06, 0), 0x1c1c1c)];
}

function buildDistGeometry() {
    const parts = [...woodPole(H_DIST, 0.17, 0.12)];
    parts.push(...crossarm(9.55, 2.44));
    parts.push(...insulator(-1.05, 9.6, 0.17), ...insulator(1.05, 9.6, 0.17));
    parts.push(paint(at(new THREE.BoxGeometry(0.06, 0.32, 0.06), 0, H_DIST - 0.05, 0), 0x55595c));
    parts.push(...insulator(0, H_DIST + 0.07, 0));
    parts.push(...bracket(8.55), ...bracket(6.05, 0.06));
    // the ground wire stapled down the pole
    parts.push(paint(at(new THREE.BoxGeometry(0.012, H_DIST - 0.6, 0.012), 0.12, (H_DIST - 0.6) / 2 + 0.3, -0.1), 0x4b3d2f));
    return mergeGeometries(parts, false);
}

function buildLineGeometry() {
    const parts = [...woodPole(H_LINE, 0.22, 0.14)];
    parts.push(...crossarm(13.0, 3.1, 0.2));
    parts.push(...insulator(-1.4, 13.06, 0.2, true), ...insulator(1.4, 13.06, 0.2, true));
    parts.push(...insulator(0, H_LINE + 0.02, 0, true));
    parts.push(...crossarm(10.15, 2.44));
    parts.push(...insulator(-1.05, 10.2, 0.17), ...insulator(1.05, 10.2, 0.17), ...insulator(0, 10.7, 0.17));
    parts.push(...bracket(9.25), ...bracket(6.25, 0.06));
    return mergeGeometries(parts, false);
}

function buildTransformerGeometry() {
    const parts = [];
    parts.push(paint(at(new THREE.CylinderGeometry(0.28, 0.28, 0.85, 14), 0, 7.45, -0.5), 0x8d9497, 0.04));
    parts.push(paint(at(new THREE.CylinderGeometry(0.3, 0.29, 0.06, 14), 0, 7.9, -0.5), 0x7d8487));
    parts.push(paint(at(new THREE.CylinderGeometry(0.29, 0.29, 0.04, 14), 0, 7.02, -0.5), 0x6f7679));
    for (const x of [-0.12, 0.12]) parts.push(...insulator(x, 7.92, -0.5));
    parts.push(paint(at(new THREE.BoxGeometry(0.1, 0.9, 0.24), 0, 7.45, -0.22), 0x4a4e51));
    // the cutout and its arrester up on the pole
    parts.push(paint(at(new THREE.CylinderGeometry(0.03, 0.03, 0.36, 6), 0.2, 8.95, -0.2), 0x9aa49e));
    parts.push(paint(at(new THREE.BoxGeometry(0.4, 0.05, 0.05), 0.1, 8.75, -0.17), 0x55595c));
    return mergeGeometries(parts, false);
}

// ------------------------------------------------------------------------------------------------
// Sound: the bang of the lines shorting, and a live wire's buzz and crackle
// ------------------------------------------------------------------------------------------------
class ArcAudio {
    constructor(getCtx) { this.getCtx = getCtx; this.ctx = null; this.hum = null; }
    _ok() {
        const c = this.getCtx ? this.getCtx() : null;
        if (c && c !== this.ctx) { this.ctx = c; this._noise = null; }
        return this.ctx && this.ctx.state === 'running';
    }
    _noiseBuf() {
        if (this._noise) return this._noise;
        const c = this.ctx, n = c.sampleRate;
        const b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
        return (this._noise = b);
    }
    _out(dist, g) {
        const c = this.ctx, o = c.createGain();
        o.gain.value = g / (1 + (dist / 14) ** 2);
        o.connect(c.destination);
        return o;
    }
    /** The short: a crack, a fizzing roar and a 120 Hz buzz dying away. */
    bang(dist, k = 1) {
        if (!this._ok() || dist > 260) return;
        const c = this.ctx, t = c.currentTime, out = this._out(dist, 1.1 * k);
        const src = c.createBufferSource(); src.buffer = this._noiseBuf(); src.loop = true;
        const bp = c.createBiquadFilter(); bp.type = 'highpass'; bp.frequency.value = 900;
        const g = c.createGain();
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.25, t + 0.12);
        g.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
        src.connect(bp).connect(g).connect(out);
        src.start(t); src.stop(t + 1.5);
        const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 120;
        const og = c.createGain();
        og.gain.setValueAtTime(0.35, t); og.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
        o.connect(og).connect(out); o.start(t); o.stop(t + 1.2);
        const thump = c.createOscillator(); thump.frequency.setValueAtTime(90, t); thump.frequency.exponentialRampToValueAtTime(30, t + 0.3);
        const tg = c.createGain(); tg.gain.setValueAtTime(0.8, t); tg.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
        thump.connect(tg).connect(out); thump.start(t); thump.stop(t + 0.4);
    }
    /** One crackle of a live wire on the ground. */
    crackle(dist) {
        if (!this._ok() || dist > 70) return;
        const c = this.ctx, t = c.currentTime, out = this._out(dist, 0.5);
        const src = c.createBufferSource(); src.buffer = this._noiseBuf();
        const hp = c.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 2500 + Math.random() * 3000; hp.Q.value = 0.7;
        const g = c.createGain(), d = 0.03 + Math.random() * 0.12;
        g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
        src.connect(hp).connect(g).connect(out);
        src.start(t, Math.random() * 0.5); src.stop(t + d + 0.02);
    }
    /** The buzz of the nearest live wire (0 = silent). */
    buzz(level) {
        if (!this._ok()) return;
        if (!this.hum) {
            if (level <= 0.001) return;
            const c = this.ctx, o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain();
            o.type = 'sawtooth'; o.frequency.value = 120; o2.type = 'square'; o2.frequency.value = 240;
            const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
            g.gain.value = 0;
            o.connect(lp); o2.connect(lp); lp.connect(g).connect(c.destination);
            o.start(); o2.start();
            this.hum = { o, o2, g };
        }
        this.hum.g.gain.setTargetAtTime(Math.min(0.22, level * 0.22), this.ctx.currentTime, 0.08);
        if (level <= 0.001) {
            const h = this.hum; this.hum = null;
            setTimeout(() => { try { h.o.stop(); h.o2.stop(); } catch (e) {} }, 400);
        }
    }
}

// ------------------------------------------------------------------------------------------------
export class PowerLines {
    /**
     * @param {THREE.Scene} scene
     * @param {object} data powerLines.json
     * @param {object} o { castShadow, audioCtx: () => AudioContext }
     */
    constructor(scene, data, o = {}) {
        this.scene = scene;
        this.drawScale = 1;   // (game.html widens it while flying)
        this.wireMat = new THREE.LineBasicMaterial({ name: 'PowerWire', color: 0x1d1d1f });
        this.cells = new Map();
        this._setData(data);
        this._makeMeshes(scene, o);
    }

    /**
     * Swaps the poles for another set (the Ohio ones round the player: ohioProps.js), keeping meshes, sparks and sound.
     * Their colliders come out of spatialGrid; call setGround again after.
     */
    setData(data, spatialGrid = null) {
        if (spatialGrid && this.poles.entries) for (const e of this.poles.entries) if (e) spatialGrid.removeStatic(e);
        for (const c of this.cells.values()) if (c.mesh) { this.scene.remove(c.mesh); c.mesh.geometry.dispose(); }
        this.cells.clear();
        this.live.length = 0;
        this._setData(data);
        for (const m of this.meshes) m.count = 0;
        this._last.x = Infinity;
    }

    _setData(data) {
        const pl = data.poles || [], sp = data.spans || [];
        const n = pl.length / 3;
        this.n = n;
        const xs = new Float32Array(n), zs = new Float32Array(n);
        this.kind = new Uint8Array(n);
        for (let i = 0; i < n; i++) { xs[i] = pl[i * 3] / 10; zs[i] = pl[i * 3 + 1] / 10; this.kind[i] = pl[i * 3 + 2]; }
        this.poles = new PoleSet(xs, zs, {
            radius: 0.19, height: 11.5, breakSpeed: P.BREAK, slow: P.SLOW,
            lean: (i) => (hash01(i * 13 + 5) < P.HANG_CHANCE && this.spansOf[i].length ? 0.55 + hash01(i * 3 + 1) * 0.5 : Math.PI / 2 - 0.05)
        });
        for (let i = 0; i < n; i++) if (this.kind[i] === 2) this.poles.state[i] = 3;   // towers: not ours to knock down

        // spans and each pole's
        const ns = sp.length / 3;
        this.spanA = new Int32Array(ns); this.spanB = new Int32Array(ns); this.spanLine = new Uint8Array(ns);
        this.spansOf = Array.from({ length: n }, () => []);
        for (let s = 0; s < ns; s++) {
            this.spanA[s] = sp[s * 3]; this.spanB[s] = sp[s * 3 + 1]; this.spanLine[s] = sp[s * 3 + 2];
            this.spansOf[sp[s * 3]].push(s); this.spansOf[sp[s * 3 + 1]].push(s);
        }
        // each pole's arm square to its line (the mean of its spans' directions), guys on ends and corners
        this.yaw = new Float32Array(n);
        this.guy = new Float32Array(n * 2);   // unit direction of the guy's anchor, (0, 0) = none
        this.transformer = new Uint8Array(n);
        for (let i = 0; i < n; i++) {
            let ax = 0, az = 0, ux = 0, uz = 0, first = true, sx = 0, sz = 0;
            for (const s of this.spansOf[i]) {
                const j = this.spanA[s] === i ? this.spanB[s] : this.spanA[s];
                let dx = xs[j] - xs[i], dz = zs[j] - zs[i];
                const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
                sx += dx; sz += dz;
                if (first) { ux = dx; uz = dz; first = false; }
                if (dx * ux + dz * uz < 0) { dx = -dx; dz = -dz; }
                ax += dx; az += dz;
            }
            this.yaw[i] = first ? hash01(i) * Math.PI : Math.atan2(ax, az);
            const deg = this.spansOf[i].length, pull = Math.hypot(sx, sz);
            if (this.kind[i] !== 2 && deg > 0 && (deg === 1 || pull > 0.6)) { this.guy[i * 2] = -sx / pull; this.guy[i * 2 + 1] = -sz / pull; }
            this.transformer[i] = this.kind[i] === 0 && deg > 0 && hash01(i * 7 + 11) < 0.18 ? 1 : 0;
        }
        this.slot = new Int32Array(n).fill(-1);      // pole -> instance in its kind's mesh
        this.tSlot = new Int32Array(n).fill(-1);     // pole -> transformer instance
        this.spanCell = []; this.spanOff = new Int32Array(ns); this.spanLen0 = new Float32Array(ns);
        this.guyCell = new Array(n).fill(null); this.guyOff = new Int32Array(n);
        this.snapped = new Map();    // span -> { wire, x, y, z }  a wire broken at its fallen pole, lying on the ground
        this.built = false;
        if (this.poles && this.stats) this.poles.onKnock = (i, speed) => this._knocked(i, speed);
        if (this.poles && this.stats) this.poles.onLand = (i, hit) => { if (this.onLand) this.onLand(i, hit); };
    }

    _makeMeshes(scene, o) {
        // ---- poles: instanced, the ones near the camera ----
        const mat = new THREE.MeshStandardMaterial({ name: 'PowerPole', vertexColors: true, roughness: 0.88, metalness: 0.05 });
        const MAXV = 4000;   // (room for the poles out to DRAW * drawScale while flying)
        this.meshes = [buildDistGeometry(), buildLineGeometry(), buildTransformerGeometry()].map((g, k) => {
            const m = new THREE.InstancedMesh(g, mat, MAXV);
            m.name = ['power_poles', 'power_poles_line', 'power_transformers'][k];
            m.castShadow = o.castShadow !== false;
            m.receiveShadow = true;
            m.frustumCulled = false;
            m.matrixAutoUpdate = false;
            m.count = 0;
            m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            scene.add(m);
            return m;
        });
        this._last = new THREE.Vector3(Infinity, 0, Infinity);
        this._m = new THREE.Matrix4();

        // ---- wires: LineSegments per cell (this.cells, built by setGround) ----
        this.live = [];              // { x, y, z, t, next }  loose live ends
        this.ground = () => 0;

        // ---- sparks ----
        const dot = softDotTexture();
        this.sparks = new ParticlePool(scene, dot, { capacity: 900, additive: true, gravity: 9.8, drag: 0.6 });
        this.glow = new ParticlePool(scene, dot, { capacity: 80, additive: true, gravity: 0, drag: 2, grow: 6 });
        this.smoke = new ParticlePool(scene, dot, { capacity: 120, additive: false, gravity: -0.6, drag: 0.8, grow: 1.2 });
        this.audio = new ArcAudio(o.audioCtx);
        this.onFlash = null;         // (x, y, z, k) => void: a light for the arc (game.html)
        this.onKnock = null;         // (i) => void
        this.poles.onKnock = (i, speed) => this._knocked(i, speed);
        this.poles.onLand = (i, hit) => { if (this.onLand) this.onLand(i, hit); };
        this.onLand = null;
        this.stats = { knocked: 0 };
    }

    /** Stands every pole on the ground (x, z) -> y, adds their colliders, and (re)builds the wires. */
    setGround(ground, spatialGrid = null) {
        this.ground = ground;
        this.poles.setGround(ground);
        if (spatialGrid && !this.poles.entries) this.poles.addColliders(spatialGrid, 'power_pole_');
        this._buildWires();
        this._last.x = Infinity;
    }

    // ---- wires ----
    _wireCount(s) { return this.spanLine[s] ? LINE_LINE.length : MINOR_DIST.length; }

    _cellFor(x, z) {
        const key = Math.floor(x / P.CELL) * 100003 + Math.floor(z / P.CELL);
        let c = this.cells.get(key);
        if (!c) this.cells.set(key, (c = { key, cx: (Math.floor(x / P.CELL) + 0.5) * P.CELL, cz: (Math.floor(z / P.CELL) + 0.5) * P.CELL, verts: 0, mesh: null, arr: null }));
        return c;
    }

    _buildWires() {
        for (const c of this.cells.values()) if (c.mesh) { this.scene.remove(c.mesh); c.mesh.geometry.dispose(); }
        this.cells.clear();
        const X = this.poles.x, Z = this.poles.z, seg = P.WIRE_SEG;
        // lay out: which cell each span / guy goes in and where its vertices start
        for (let s = 0; s < this.spanA.length; s++) {
            const a = this.spanA[s], b = this.spanB[s];
            const c = this._cellFor((X[a] + X[b]) / 2, (Z[a] + Z[b]) / 2);
            this.spanCell[s] = c;
            this.spanOff[s] = c.verts;
            c.verts += this._wireCount(s) * seg * 2;
        }
        for (let i = 0; i < this.n; i++) {
            if (!this.guy[i * 2] && !this.guy[i * 2 + 1]) continue;
            const c = this._cellFor(X[i], Z[i]);
            this.guyCell[i] = c; this.guyOff[i] = c.verts; c.verts += 2;
        }
        for (const c of this.cells.values()) {
            c.arr = new Float32Array(c.verts * 3);
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.BufferAttribute(c.arr, 3).setUsage(THREE.DynamicDrawUsage));
            c.mesh = new THREE.LineSegments(g, this.wireMat);
            c.mesh.name = 'power_wires';
            c.mesh.frustumCulled = false;
            c.mesh.matrixAutoUpdate = false;
            c.mesh.position.set(c.cx, 0, c.cz);
            c.mesh.updateMatrix();
            c.mesh.updateMatrixWorld(true);
            this.scene.add(c.mesh);
        }
        for (let s = 0; s < this.spanA.length; s++) this._writeSpan(s, true);
        for (let i = 0; i < this.n; i++) if (this.guyCell[i]) this._writeGuy(i);
        for (const c of this.cells.values()) c.mesh.geometry.attributes.position.needsUpdate = true;
        this.built = true;
    }

    /** Where wire w of span s attaches at its end on pole i (world), into out. */
    _attach(s, i, w, out) {
        const a = this.spanA[s], b = this.spanB[s];
        const pts = attachOf(this.kind[i], this.spanLine[s]);
        const [lx, ly] = pts[Math.min(w, pts.length - 1)];
        // keep the same side of the span at both ends: the arm's x is flipped where the pole faces the other way
        const px = -(this.poles.z[b] - this.poles.z[a]), pz = this.poles.x[b] - this.poles.x[a];
        const yw = this.yaw[i];
        const side = Math.cos(yw) * px - Math.sin(yw) * pz >= 0 ? 1 : -1;
        return this.poles.point(i, yw, lx * side, ly, lx ? 0.17 : 0, out);
    }

    _writeSpan(s, first = false) {
        const c = this.spanCell[s], arr = c.arr, seg = P.WIRE_SEG;
        const a = this.spanA[s], b = this.spanB[s];
        const A = _a, B = _b, Q = _q3;
        const G = this.ground;
        const snap = this.snapped.get(s);
        let o = this.spanOff[s] * 3;
        for (let w = 0, nw = this._wireCount(s); w < nw; w++) {
            this._attach(s, a, w, A);
            this._attach(s, b, w, B);
            if (snap && snap.wire === w) { if (snap.at === a) A.set(snap.x, snap.y, snap.z); else B.set(snap.x, snap.y, snap.z); }
            const chord = A.distanceTo(B);
            if (first && w === 0) this.spanLen0[s] = chord;
            // the wire's length doesn't change: a pole coming down slackens it (parabola: L ~ c + 8 s^2 / 3 c)
            const c0 = this.spanLen0[s] || chord;
            const sag0 = 0.12 + c0 * 0.022 * (w === 4 ? 1.3 : 1);
            const len = c0 + (8 * sag0 * sag0) / (3 * c0);
            const sag = len > chord ? Math.sqrt(((len - chord) * 3 * chord) / 8) : sag0;
            for (let k = 0; k < seg; k++) {
                for (let e = 0; e < 2; e++) {
                    const t = (k + e) / seg;
                    Q.lerpVectors(A, B, t);
                    Q.y -= 4 * sag * t * (1 - t);
                    const gy = G(Q.x, Q.z) + 0.04;
                    if (Q.y < gy) Q.y = gy;
                    arr[o++] = Q.x - c.cx; arr[o++] = Q.y; arr[o++] = Q.z - c.cz;   // (round the cell's centre: precise far out)
                }
            }
        }
    }

    _writeGuy(i) {
        const c = this.guyCell[i], o = this.guyOff[i] * 3;
        const gx = this.guy[i * 2], gz = this.guy[i * 2 + 1];
        const ax = this.poles.x[i] + gx * GUY_OUT, az = this.poles.z[i] + gz * GUY_OUT;
        const ay = this.ground(ax, az) + 0.05;
        if (this.poles.state[i] !== 0) {
            // the guy's let go: it lies on the ground by its anchor
            c.arr.set([ax - c.cx, ay, az - c.cz, ax - gx * 2.5 - c.cx, this.ground(ax - gx * 2.5, az - gz * 2.5) + 0.04, az - gz * 2.5 - c.cz], o);
            return;
        }
        this.poles.point(i, 0, 0, GUY_AT, 0, _a);
        c.arr.set([_a.x - c.cx, _a.y, _a.z - c.cz, ax - c.cx, ay, az - c.cz], o);
    }

    // ---- knocking down ----
    _knocked(i, speed) {
        this.stats.knocked++;
        // wires that break at this pole: their loose end lies on the ground near it, live
        const G = this.ground;
        for (const s of this.spansOf[i]) {
            if (this.snapped.has(s) || hash01(s * 17 + this.stats.knocked) > 0.6) continue;
            const w = Math.floor(hash01(s * 5 + 3) * 3);
            const j = this.spanA[s] === i ? this.spanB[s] : this.spanA[s];
            const dx = this.poles.x[j] - this.poles.x[i], dz = this.poles.z[j] - this.poles.z[i];
            const l = Math.hypot(dx, dz) || 1, d = 1.5 + Math.random() * 3.5, side = (Math.random() - 0.5) * 4;
            const x = this.poles.x[i] + (dx / l) * d - (dz / l) * side, z = this.poles.z[i] + (dz / l) * d + (dx / l) * side;
            const y = G(x, z) + 0.05;
            this.snapped.set(s, { wire: w, at: i, x, y, z });
            this.live.push({ x, y, z, t: P.LIVE_TIME * (0.7 + Math.random() * 0.6), next: 0 });
        }
        if (this.guyCell[i]) { this._writeGuy(i); this.guyCell[i].mesh.geometry.attributes.position.needsUpdate = true; }
        // the short, off the top of the pole
        const top = this.poles.point(i, this.yaw[i], 0, this.kind[i] === 1 ? H_LINE : H_DIST, 0, new THREE.Vector3());
        this._arc(top.x, top.y, top.z, 1);
        this._pendingArc = { i, t: 0.35 + Math.random() * 0.3 };   // and again as the lines touch on the way down
        if (this.onKnock) this.onKnock(i, speed);
    }

    /** A burst of sparks, a flash and the bang at (x, y, z); k 0..1 how big. */
    _arc(x, y, z, k, listener = this._listener) {
        for (let n = 0; n < 160 * k; n++) {
            const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, s = 4 + Math.random() * 12 * k;
            const r = Math.sqrt(1 - u * u);
            const hot = Math.random();
            _col.setRGB(1, 0.75 + hot * 0.25, 0.35 + hot * 0.6).multiplyScalar(2.2);
            this.sparks.emit(x, y, z, Math.cos(a) * r * s, u * s + 2, Math.sin(a) * r * s, 0.12 + Math.random() * 0.14, 0.5 + Math.random() * 1.1, 1, _col);
        }
        _col.setRGB(0.75, 0.85, 1).multiplyScalar(3);
        for (let n = 0; n < 6 * k; n++) this.glow.emit(x + (Math.random() - 0.5) * 0.6, y, z + (Math.random() - 0.5) * 0.6, 0, 0, 0, 3 + 5 * k, 0.25 + Math.random() * 0.15, 1, _col);
        _col.setRGB(0.22, 0.22, 0.24);
        for (let n = 0; n < 10 * k; n++) this.smoke.emit(x, y, z, (Math.random() - 0.5) * 1.5, Math.random(), (Math.random() - 0.5) * 1.5, 0.8, 2.5 + Math.random() * 2, 0.5, _col);
        if (this.onFlash) this.onFlash(x, y, z, k);
        const d = listener ? Math.hypot(listener.x - x, listener.y - y, listener.z - z) : 30;
        this.audio.bang(d, k);
    }

    /** Is (x, y, z) touching a live wire end on the ground? (game.html: you, on foot) */
    shockAt(x, y, z) {
        for (const e of this.live) if ((e.x - x) ** 2 + (e.z - z) ** 2 < P.SHOCK_R * P.SHOCK_R && Math.abs(e.y - y) < 2) return true;
        return false;
    }

    // ---- per frame ----
    update(dt, cam) {
        if (!this.built) return;
        this._listener = cam;
        if (this._gScale !== this.drawScale) this._last.set(1e9, 0, 1e9);   // (drawScale changed: gather again)
        const dx = cam.x - this._last.x, dz = cam.z - this._last.z;
        if (dx * dx + dz * dz > P.REBUILD_MOVE * P.REBUILD_MOVE) this._gather(cam);

        // falling poles: their instance and their wires
        if (this.poles.moving.size) {
            const touched = new Set();
            this.poles.step(dt, (i) => {
                this._place(i);
                for (const s of this.spansOf[i]) { this._writeSpan(s); touched.add(this.spanCell[s]); }
            });
            for (const c of touched) c.mesh.geometry.attributes.position.needsUpdate = true;
            for (const m of this.meshes) m.instanceMatrix.needsUpdate = true;
        }
        if (this._pendingArc && (this._pendingArc.t -= dt) <= 0) {
            const i = this._pendingArc.i;
            this._pendingArc = null;
            const top = this.poles.point(i, this.yaw[i], 0, (this.kind[i] === 1 ? H_LINE : H_DIST) * 0.9, 0, _a);
            this._arc(top.x, top.y, top.z, 0.7);
        }

        // live wires on the ground: spitting sparks, crackling, buzzing
        let buzz = 0;
        for (let k = this.live.length - 1; k >= 0; k--) {
            const e = this.live[k];
            e.t -= dt;
            if (e.t <= 0) { this.live.splice(k, 1); continue; }
            const d = Math.hypot(cam.x - e.x, cam.z - e.z);
            buzz = Math.max(buzz, Math.max(0, 1 - d / 35) * Math.min(1, e.t / 3));
            if ((e.next -= dt) > 0 || d > 400) continue;
            e.next = 0.05 + Math.random() * (Math.random() < 0.2 ? 0.8 : 0.25);
            const big = Math.random() < 0.12;
            for (let n = 0; n < (big ? 40 : 8); n++) {
                const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * (big ? 7 : 3.5);
                _col.setRGB(1, 0.85, 0.6 + Math.random() * 0.4).multiplyScalar(2);
                this.sparks.emit(e.x, e.y + 0.05, e.z, Math.cos(a) * s, 1 + Math.random() * s, Math.sin(a) * s, 0.05 + Math.random() * 0.05, 0.25 + Math.random() * 0.5, 1, _col);
            }
            _col.setRGB(0.7, 0.82, 1).multiplyScalar(2.5);
            this.glow.emit(e.x, e.y + 0.1, e.z, 0, 0, 0, big ? 1.6 : 0.6, 0.08 + Math.random() * 0.08, 1, _col);
            if (big && this.onFlash) this.onFlash(e.x, e.y + 0.3, e.z, 0.25);
            this.audio.crackle(d);
        }
        this.audio.buzz(buzz);
        this.sparks.update(dt); this.glow.update(dt); this.smoke.update(dt);
        for (const c of this.cells.values()) c.mesh.visible = Math.hypot(c.cx - cam.x, c.cz - cam.z) < P.WIRE_DRAW * this.drawScale + P.CELL * 0.71;
    }

    _place(i) {
        const k = this.kind[i];
        if (k === 2) return;
        const sl = this.slot[i];
        if (sl < 0) return;
        this.poles.matrix(i, this.yaw[i], this._m);
        this.meshes[k].setMatrixAt(sl, this._m);
        if (this.tSlot[i] >= 0) this.meshes[2].setMatrixAt(this.tSlot[i], this._m);
    }

    _gather(cam) {
        this._gScale = this.drawScale;
        const near = this.poles.near(cam.x, cam.z, P.DRAW * this.drawScale, this._near || (this._near = []));
        const cnt = [0, 0, 0];
        this.slot.fill(-1); this.tSlot.fill(-1);
        for (const i of near) {
            const k = this.kind[i];
            if (k === 2 || cnt[k] >= this.meshes[k].instanceMatrix.count) continue;
            this.slot[i] = cnt[k]++;
            if (this.transformer[i] && cnt[2] < this.meshes[2].instanceMatrix.count) this.tSlot[i] = cnt[2]++;
            this._place(i);
        }
        for (let k = 0; k < 3; k++) { this.meshes[k].count = cnt[k]; this.meshes[k].instanceMatrix.needsUpdate = true; }
        this._last.set(cam.x, 0, cam.z);
    }
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q3 = new THREE.Vector3(), _col = new THREE.Color();

export async function loadPowerLines(scene, url = './js/game/data/powerLines.json', o = {}) {
    try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return new PowerLines(scene, await res.json(), o);
    } catch (err) {
        console.warn('[PowerLines] data unavailable:', err);
        return new PowerLines(scene, { poles: [], spans: [] }, o);
    }
}
