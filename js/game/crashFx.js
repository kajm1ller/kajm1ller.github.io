/**
 * js/game/crashFx.js
 *
 * What a crash throws about: sparks (white-hot streaks that bounce and cool), glass and plastic and paint in bits, whole
 * parts (a bumper, a mirror) tumbling off and lying where they stop, skid marks from dragged tyres, and what runs out of
 * a burst radiator. Everything lands on the real ground (`ground(x, z, y)`), and all of it is a handful of instanced
 * meshes whose shaders are compiled at load. Positions are kept near an anchor so they don't shake far out in Ohio.
 */
import * as THREE from 'three';

const SPARKS = 340, BITS = 620, MARKS = 520, PARTS = 26, STAINS = 7;
const R = (a, b) => a + Math.random() * (b - a);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _e = new THREE.Euler(), _c = new THREE.Color();
const Z = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0);
const NONE = new THREE.Matrix4().makeScale(0, 0, 0);

const GLASS = 0xbfd6d8, PLASTIC = 0x141416;

function pool(scene, geo, mat, n, name, order = 0) {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.name = name;
    m.frustumCulled = false;
    m.renderOrder = order;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < n; i++) { m.setMatrixAt(i, NONE); m.setColorAt(i, _c.setHex(0xffffff)); }
    m.count = 1;                 // (always one, drawn as nothing: its shader's compiled at load)
    scene.add(m);
    return m;
}

export class CrashFx {
    constructor(scene, { ground = null } = {}) {
        this.scene = scene;
        this.ground = ground;
        this.anchor = new THREE.Vector3();
        // a splinter: flat, pointed, not a brick
        const chip = new THREE.BufferGeometry();
        chip.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, -0.3, 0.6, 0.12, -0.1, -0.1, 0, 0.55, 0.6, 0.12, -0.1, -0.5, 0, -0.3, 0.1, -0.1, -0.5], 3));
        chip.computeVertexNormals();
        this.sparkMesh = pool(scene, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), SPARKS, 'crash_sparks', 4);
        this.bitMesh = pool(scene, chip, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.25, side: THREE.DoubleSide }), BITS, 'crash_bits');
        const quad = new THREE.PlaneGeometry(1, 1);
        quad.rotateX(-Math.PI / 2);
        this.markMesh = pool(scene, quad, new THREE.MeshBasicMaterial({ color: 0x0b0b0c, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), MARKS, 'crash_marks', 1);
        this.sparks = []; this.bits = []; this.marks = 0; this.parts = []; this.stains = [];
        this._bitAt = 0;
        this.stainMat = new THREE.MeshStandardMaterial({ name: 'CrashFluid', color: 0x0c0e0c, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
        this.partMat = new THREE.MeshStandardMaterial({ color: 0xd8d8d4, roughness: 0.5, metalness: 0.1 });
        // a puddle's ragged edge
        const shape = new THREE.Shape();
        for (let i = 0; i <= 28; i++) { const a = i / 28 * Math.PI * 2, r = 0.8 + 0.13 * Math.sin(a * 3 + 1) + 0.08 * Math.sin(a * 5 + 2) + 0.05 * Math.sin(a * 9); if (i) shape.lineTo(Math.cos(a) * r, Math.sin(a) * r); else shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
        this.stainGeo = new THREE.ShapeGeometry(shape);
        this.stainGeo.rotateX(-Math.PI / 2);
        for (let i = 0; i < STAINS; i++) {
            const m = new THREE.Mesh(this.stainGeo, this.stainMat);
            m.name = 'crash_stain';
            m.scale.setScalar(0.0001);
            m.position.y = -400;
            m.updateMatrixWorld(true);
            scene.add(m);
            this.stains.push({ mesh: m, owner: null, r: 0, want: 0, at: 0 });
        }
        this.onLand = null;           // (x, y, z, how hard 0..1) a part hit the road
        this.time = 0;
    }

    _groundAt(x, z, y) { const g = this.ground ? this.ground(x, z, y) : 0; return Number.isFinite(g) ? g : 0; }

    /** Keeps the instances' numbers small: everything's told off from a point near you. */
    _anchorTo(at) {
        if (Math.abs(at.x - this.anchor.x) < 700 && Math.abs(at.z - this.anchor.z) < 700) return;
        const ox = this.anchor.x, oz = this.anchor.z;
        this.anchor.set(Math.round(at.x / 100) * 100, 0, Math.round(at.z / 100) * 100);
        const dx = ox - this.anchor.x, dz = oz - this.anchor.z;
        for (const m of [this.sparkMesh, this.bitMesh, this.markMesh]) {
            m.position.copy(this.anchor);
            m.updateMatrix(); m.updateMatrixWorld(true);
            const a = m.instanceMatrix.array;
            for (let i = 0; i < m.count; i++) { a[i * 16 + 12] += dx; a[i * 16 + 14] += dz; }
            m.instanceMatrix.needsUpdate = true;
        }
    }

    // ------------------------------------------------------------------------------------------ throwing things
    /** A shower along (dx, dz) from a spot; `low`: a stream off the road from metal dragged on it. */
    spark(x, y, z, dx, dz, n, { speed = 6, low = false, vx = 0, vz = 0 } = {}) {
        const g = this._groundAt(x, z, y + 1);
        for (let i = 0; i < n; i++) {
            if (this.sparks.length >= SPARKS) this.sparks.shift();
            const a = Math.random() * Math.PI * 2, sp = speed * R(0.25, 1.25) * (Math.random() < 0.15 ? 1.6 : 1), side = R(-1, 1);
            this.sparks.push(low
                ? { x: x + R(-0.1, 0.1), y: g + 0.04, z: z + R(-0.1, 0.1), vx: dx * sp - dz * side * 1.6, vy: R(0.3, 2.3), vz: dz * sp + dx * side * 1.6, g, life: R(0.12, 0.5), max: 0.5, w: R(0.005, 0.011) }
                : { x: x + R(-0.12, 0.12), y: y + R(-0.2, 0.25), z: z + R(-0.12, 0.12), vx: vx * 0.4 + Math.cos(a) * sp * 0.55 - dz * side * sp, vy: R(0.2, 1) * sp * 0.62, vz: vz * 0.4 + Math.sin(a) * sp * 0.55 + dx * side * sp, g, life: R(0.2, 0.95), max: 0.95, w: R(0.006, 0.014) });
        }
    }

    /**
     * Bits of the car: `glass` crumbs, `plastic` splinters and flakes of `paint`, thrown on with the car's own speed.
     */
    scatter(x, y, z, vx, vz, { glass = 0, plastic = 0, paint = 0, color = 0x888888, force = 1 } = {}) {
        const g = this._groundAt(x, z, y + 1);
        const put = (n, size, col, up, spread) => {
            for (let i = 0; i < n; i++) {
                const a = Math.random() * Math.PI * 2, sp = R(0.3, spread) * force, share = R(0.15, 0.85);
                const b = { x: x + R(-0.35, 0.35), y: y + R(-0.25, 0.3), z: z + R(-0.35, 0.35), vx: vx * share + Math.cos(a) * sp, vy: R(0.3, up) * Math.sqrt(force), vz: vz * share + Math.sin(a) * sp, g,
                    rx: R(0, 6), ry: R(0, 6), rz: R(0, 6), wx: R(-16, 16), wy: R(-16, 16), wz: R(-16, 16), size: size * R(0.5, 1.4), sz: R(0.45, 1), rest: false, end: this.time + R(45, 80), i: 0 };
                const slot = this.bits.length < BITS ? this.bits.length : (this._bitAt = (this._bitAt + 1) % BITS);
                b.i = slot;
                this.bits[slot] = b;
                this.bitMesh.setColorAt(slot, _c.setHex(col).multiplyScalar(R(0.75, 1.15)));
            }
        };
        put(glass, 0.022, GLASS, 3.4, 4.2);
        put(plastic, 0.06, PLASTIC, 3, 4.6);
        put(paint, 0.032, color, 3, 3.6);
        this.bitMesh.count = Math.max(1, this.bits.length);
        if (this.bitMesh.instanceColor) this.bitMesh.instanceColor.needsUpdate = true;
    }

    /** A part that's come off a car (carDeform.js), in the world, with the speed it left at. */
    part(geometry, material, pos, quat, vel, size) {
        while (this.parts.length >= PARTS) this._dropPart(0);
        const m = new THREE.Mesh(geometry, material || this.partMat);
        m.name = 'crash_part';
        m.castShadow = m.receiveShadow = true;
        m.position.copy(pos);
        m.quaternion.copy(quat);
        m.updateMatrix(); m.updateMatrixWorld(true);
        this.scene.add(m);
        const big = Math.max(...size);
        this.parts.push({ m, v: vel.clone(), w: new THREE.Vector3(R(-7, 7), R(-6, 6), R(-7, 7)).divideScalar(0.6 + big * 0.7), half: size.map((s) => Math.max(0.012, s / 2)), rest: 0, end: this.time + 150, hits: 0 });
    }

    _dropPart(i) {
        const p = this.parts[i];
        this.scene.remove(p.m);
        p.m.geometry.dispose();
        this.parts.splice(i, 1);
    }

    /** A length of rubber on the road, from (x0, z0) to (x1, z1). */
    mark(x0, z0, x1, z1, y, width = 0.17) {
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 0.02 || len > 3) return;
        const i = this.marks++ % MARKS, ga = this._groundAt(x0, z0, y), gb = this._groundAt(x1, z1, y);
        _v.set(x1 - x0, gb - ga, z1 - z0);
        _p.set((x0 + x1) / 2 - this.anchor.x, (ga + gb) / 2 + 0.012, (z0 + z1) / 2 - this.anchor.z);
        _e.set(-Math.asin(Math.max(-1, Math.min(1, _v.y / _v.length()))), Math.atan2(_v.x, _v.z), 0, 'YXZ');
        _m.compose(_p, _q.setFromEuler(_e), _s.set(width, 1, len));
        this.markMesh.setMatrixAt(i, _m);
        this.markMesh.count = Math.max(1, Math.min(MARKS, this.marks));
        this.markMesh.instanceMatrix.needsUpdate = true;
    }

    /** Fluid running out under `owner` at (x, z): the puddle grows to `r` metres. */
    leak(owner, x, z, y, r) {
        let s = this.stains.find((q) => q.owner === owner);
        if (!s) {
            s = this.stains.reduce((a, b) => (a.at <= b.at ? a : b));
            s.owner = owner; s.r = 0.03;
            s.mesh.rotation.y = R(0, 6);
        }
        s.at = this.time;
        s.want = r;
        s.mesh.position.set(x, this._groundAt(x, z, y + 1) + 0.014, z);
    }

    // ------------------------------------------------------------------------------------------ each step
    step(dt, at) {
        this.time += dt;
        if (at) this._anchorTo(at);
        const ax = this.anchor.x, az = this.anchor.z;
        // sparks: streaks as long as they're fast, from white through orange to nothing
        const S = this.sparks, SM = this.sparkMesh;
        let n = 0;
        for (let i = 0; i < S.length; i++) {
            const p = S[i];
            p.life -= dt;
            if (p.life <= 0) continue;
            S[n++] = p;
            p.vy -= 9.81 * dt;
            const drag = 1 - 1.1 * dt;
            p.vx *= drag; p.vz *= drag;
            p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
            if (p.y < p.g + 0.015) { p.y = p.g + 0.015; p.vy = Math.abs(p.vy) * 0.42; p.vx *= 0.7; p.vz *= 0.7; }
            _v.set(p.vx, p.vy, p.vz);
            const sp = _v.length() || 1, k = Math.min(1, p.life / 0.4);
            _q.setFromUnitVectors(Z, _v.divideScalar(sp));
            _m.compose(_p.set(p.x - ax, p.y, p.z - az), _q, _s.set(p.w, p.w, Math.min(0.5, 0.03 + sp * 0.022)));
            SM.setMatrixAt(n - 1, _m);
            SM.setColorAt(n - 1, _c.setRGB(1.5 * k + 0.3, (1.05 * k * k + 0.12) * k, 0.5 * k * k * k));
        }
        if (n || SM.count > 1) {
            S.length = n;
            if (!n) SM.setMatrixAt(0, NONE);
            SM.count = Math.max(1, n);
            SM.instanceMatrix.needsUpdate = true;
            if (SM.instanceColor) SM.instanceColor.needsUpdate = true;
        }
        // bits: fly, skip, lie there, shrink away in the end
        let moved = false;
        for (const b of this.bits) {
            if (b.gone) continue;
            if (b.rest) {
                if (this.time < b.end) continue;
                b.gone = true; moved = true;
                this.bitMesh.setMatrixAt(b.i, NONE);
                continue;
            }
            moved = true;
            b.vy -= 9.81 * dt;
            b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
            b.rx += b.wx * dt; b.ry += b.wy * dt; b.rz += b.wz * dt;
            if (b.y < b.g + 0.012) {
                b.y = b.g + 0.012;
                if (b.vy < -0.9) { b.vy *= -0.32; b.vx *= 0.62; b.vz *= 0.62; b.wx *= 0.6; b.wz *= 0.6; } else {
                    b.vy = 0;
                    const f = Math.exp(-6 * dt);
                    b.vx *= f; b.vz *= f; b.wy *= f;
                    b.rx = 0; b.rz = 0; b.wx = b.wz = 0;
                    if (Math.abs(b.vx) + Math.abs(b.vz) < 0.06) { b.rest = true; b.g = this._groundAt(b.x, b.z, b.y + 0.5); b.y = b.g + 0.012; }
                }
            }
            _m.compose(_p.set(b.x - ax, b.y, b.z - az), _q.setFromEuler(_e.set(b.rx, b.ry, b.rz)), _s.set(b.size, b.size, b.size * b.sz));
            this.bitMesh.setMatrixAt(b.i, _m);
        }
        if (moved) this.bitMesh.instanceMatrix.needsUpdate = true;
        // parts
        for (let i = this.parts.length - 1; i >= 0; i--) {
            const p = this.parts[i], m = p.m;
            if (this.time > p.end) { this._dropPart(i); continue; }
            if (p.rest > 0.5) continue;
            p.v.y -= 9.81 * dt;
            m.position.addScaledVector(p.v, dt);
            const w = p.w.length();
            if (w > 1e-3) m.quaternion.premultiply(_q.setFromAxisAngle(_v.copy(p.w).divideScalar(w), w * dt)).normalize();
            // how far its lowest corner is below its middle
            let low = 0, thin = 0;
            for (let a = 0; a < 3; a++) { _v.set(a === 0 ? 1 : 0, a === 1 ? 1 : 0, a === 2 ? 1 : 0).applyQuaternion(m.quaternion); low += Math.abs(_v.y) * p.half[a]; if (p.half[a] < p.half[thin]) thin = a; }
            const g = this._groundAt(m.position.x, m.position.z, m.position.y + 0.6);
            if (m.position.y - low < g) {
                m.position.y = g + low;
                const hit = -p.v.y;
                if (hit > 0.8) {
                    p.v.y = hit * 0.28;
                    p.w.multiplyScalar(0.62).add(_v.set(R(-1, 1), R(-0.6, 0.6), R(-1, 1)).multiplyScalar(Math.min(3, hit) * 0.7));
                    if (p.hits++ < 2 && Math.max(...p.half) > 0.12 && this.onLand) this.onLand(m.position.x, m.position.y, m.position.z, Math.min(1, hit / 7) * Math.min(1, 0.3 + Math.max(...p.half)));
                } else p.v.y = 0;
                const f = Math.exp(-4.2 * dt);
                p.v.x *= f; p.v.z *= f;
                // it topples onto its flat side
                _v.set(thin === 0 ? 1 : 0, thin === 1 ? 1 : 0, thin === 2 ? 1 : 0).applyQuaternion(m.quaternion);
                const up = _v.y < 0 ? -1 : 1;
                _q2.setFromUnitVectors(_v.multiplyScalar(up), UP);
                m.quaternion.premultiply(_q.identity().slerp(_q2, Math.min(1, 9 * dt)));
                p.w.multiplyScalar(Math.exp(-5 * dt));
                p.rest = p.v.lengthSq() < 0.02 && p.w.lengthSq() < 0.05 ? p.rest + dt : 0;
            }
            m.updateMatrix(); m.updateMatrixWorld(true);
        }
        for (const s of this.stains) {
            if (!s.owner || s.r >= s.want) continue;
            s.r = Math.min(s.want, s.r + dt * (0.035 + (s.want - s.r) * 0.03));
            s.mesh.scale.set(s.r, 1, s.r);
            s.mesh.updateMatrix(); s.mesh.updateMatrixWorld(true);
        }
    }

    stats() { return { sparks: this.sparks.length, bits: this.bits.length, parts: this.parts.length, marks: Math.min(MARKS, this.marks) }; }
}
