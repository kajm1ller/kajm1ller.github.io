/**
 * js/game/gunFx.js
 *
 * What a gun throws off when it's used, for the player's own guns (game.html GUN EFFECTS):
 * - spent cases (`eject`): brass (pistol / rifle / big calibre), red shotgun shells, 40 mm cases. Each starts in the
 *   viewmodel scene at the gun's ejection port (so it comes out of the gun in front of everything, `VM_TIME` s), then
 *   is handed to the world at the same spot on screen and falls, bounces (a clink, or a plastic tock for shells),
 *   rolls and lies where it lands for `LIFE` s. Drawn as one InstancedMesh per kind in each scene.
 * - dropped magazines (`dropMag`): a copy of the gun's own magazine falls out of the gun the same way and stays on the
 *   ground for a while.
 * - the muzzle's light (`flash`): a point light at the muzzle in the world (lights the street at night) and one in the
 *   viewmodel scene (lights the gun and hands), both a few frames long.
 * - barrel smoke (`smoke`): soft puffs from the muzzle in the viewmodel after a shot, more after a long burst (`heat`).
 *
 * Local to each game (nothing is sent over the network).
 */
import * as THREE from 'three';
import { anchorInstances } from './renderAnchor.js';

export const GUN_FX = {
    VM_TIME: 0.11,          // s a case stays in the viewmodel scene before it's handed to the world
    LIFE: 45,               // s a case lies on the ground (the oldest go first past MAX)
    MAX: 220,               // cases per kind in the world
    MAG_LIFE: 60,
    MAG_MAX: 10,
    GRAVITY: 9.81,
    BOUNCE: 0.32,
    FRICTION: 0.55
};

const KINDS = ['pistol', 'rifle', 'big', 'shell', 'grenade'];

/** A case lying along +y (base at y = 0): lathed profiles; shells red plastic on a brass base (vertex colours). */
function caseGeometry(kind) {
    const brass = new THREE.Color(0xc9a24a), red = new THREE.Color(0xa8231a), alu = new THREE.Color(0x9da3a6);
    let pts, col = brass, base = 0;
    if (kind === 'pistol') pts = [[0, 0], [0.0049, 0], [0.0049, 0.0012], [0.0046, 0.0016], [0.0047, 0.019], [0.0042, 0.019], [0, 0.017]];
    else if (kind === 'rifle') pts = [[0, 0], [0.0048, 0], [0.0048, 0.0012], [0.0042, 0.0018], [0.0048, 0.0024], [0.0047, 0.034], [0.0031, 0.038], [0.003, 0.045], [0.0025, 0.045], [0, 0.04]];
    else if (kind === 'big') pts = [[0, 0], [0.0082, 0], [0.0082, 0.002], [0.0072, 0.003], [0.008, 0.004], [0.0078, 0.07], [0.0045, 0.078], [0.0042, 0.093], [0.0035, 0.093], [0, 0.088]];
    else if (kind === 'shell') { pts = [[0, 0], [0.0112, 0], [0.0112, 0.0015], [0.0105, 0.002], [0.0105, 0.016], [0.0104, 0.065], [0.0094, 0.067], [0, 0.066]]; base = 0.016; col = red; }
    else pts = [[0, 0], [0.021, 0], [0.021, 0.004], [0.02, 0.005], [0.02, 0.05], [0.017, 0.05], [0, 0.046]];
    const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 12);
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
        const y = g.attributes.position.getY(i);
        const k = kind === 'grenade' ? alu : (base && y > base ? col : brass);
        c[i * 3] = k.r; c[i * 3 + 1] = k.g; c[i * 3 + 2] = k.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    // (centred on its middle, lying along x: the spin axis of a tumbling case)
    const h = pts.reduce((m, p) => Math.max(m, p[1]), 0);
    g.translate(0, -h / 2, 0);
    g.rotateZ(Math.PI / 2);
    g.userData.half = h / 2;
    g.userData.radius = pts.reduce((m, p) => Math.max(m, p[0]), 0);
    return g;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _e = new THREE.Euler();

export class GunFx {
    /**
     * @param {object} o
     * @param {THREE.Scene} o.scene the world
     * @param {THREE.Scene} o.vmScene the viewmodel scene
     * @param {THREE.Camera} o.camera the world camera
     * @param {THREE.PerspectiveCamera} o.vmCamera
     * @param {(x: number, z: number, y: number) => number} o.groundAt what something at height y falls onto
     * @param {() => AudioContext|null} [o.audio]
     * @param {boolean} [o.lowSpec]
     */
    constructor(o) {
        this.scene = o.scene;
        this.vmScene = o.vmScene;
        this.camera = o.camera;
        this.vmCamera = o.vmCamera;
        this.groundAt = o.groundAt;
        this.audio = o.audio || (() => null);
        this.lowSpec = !!o.lowSpec;
        const max = this.lowSpec ? 60 : GUN_FX.MAX;
        this.max = max;
        this.kinds = {};
        const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.85 });
        for (const k of KINDS) {
            const geo = caseGeometry(k);
            const world = new THREE.InstancedMesh(geo, mat, max);
            world.name = `cases_${k}`;
            world.frustumCulled = false;
            world.count = 0;
            world.castShadow = false;
            world.receiveShadow = true;
            world.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            anchorInstances(world);   // (precise far from the origin: renderAnchor.js; the viewmodel copies stay put)
            this.scene.add(world);
            const vm = new THREE.InstancedMesh(geo, mat, 24);
            vm.name = `vm_cases_${k}`;
            vm.frustumCulled = false;
            vm.count = 0;
            vm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            this.vmScene.add(vm);
            this.kinds[k] = { geo, world, vm, list: [], half: geo.userData.half, radius: geo.userData.radius };
        }
        this.mags = [];
        // the muzzle's light: in the world, and on the gun and hands (both always in their scenes: a light added or
        // removed later would recompile every lit material)
        this.light = o.light || new THREE.PointLight(0xffb066, 0, 14, 2);
        if (!o.light) { this.light.position.set(0, -1000, 0); this.scene.add(this.light); }
        this.vmLight = new THREE.PointLight(0xffb066, 0, 1.6, 2);
        this.vmScene.add(this.vmLight);
        this._flash = 0;
        this._flashPower = 0;
        // barrel smoke (viewmodel)
        this.puffs = [];
        const tex = (() => {
            if (typeof document === 'undefined') return null;
            const c = document.createElement('canvas');
            c.width = c.height = 64;
            const g = c.getContext('2d');
            const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
            gr.addColorStop(0, 'rgba(255,255,255,0.55)');
            gr.addColorStop(0.5, 'rgba(255,255,255,0.22)');
            gr.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = gr;
            g.fillRect(0, 0, 64, 64);
            const t = new THREE.CanvasTexture(c);
            t.colorSpace = THREE.SRGBColorSpace;
            return t;
        })();
        this.puffMat = tex ? new THREE.SpriteMaterial({ map: tex, color: 0xc8c8c8, transparent: true, depthWrite: false, opacity: 0 }) : null;
        this.heat = 0;           // 0..1 how hot the barrel is (sustained fire)
        this._clinkAt = 0;
        this.stats = { cases: 0, mags: 0 };
    }

    /**
     * A spent case out of the ejection port.
     * @param {string} kind 'pistol' | 'rifle' | 'big' | 'shell' | 'grenade'
     * @param {THREE.Vector3} pos the port, in the viewmodel scene
     * @param {THREE.Vector3} dir which way it's thrown, in the viewmodel scene (unit)
     * @param {THREE.Vector3} [carry] the player's own velocity (world m/s): the case keeps it
     * @param {number} [speed] m/s it leaves at
     */
    eject(kind, pos, dir, carry = null, speed = 0) {
        const K = this.kinds[kind];
        if (!K) return;
        const v = speed || (kind === 'shell' ? 1.5 : kind === 'big' ? 1.7 : kind === 'grenade' ? 0.9 : kind === 'pistol' ? 1.7 : 2.0);
        const c = {
            vm: true, t: 0,
            p: pos.clone(),
            v: dir.clone().multiplyScalar(v * (0.85 + Math.random() * 0.3)).add(new THREE.Vector3((Math.random() - 0.5) * 0.4, Math.random() * 0.5, (Math.random() - 0.5) * 0.4)),
            q: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6)),
            w: new THREE.Vector3((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 30),
            carry: carry ? carry.clone() : new THREE.Vector3(),
            bounces: 0, rest: false
        };
        K.list.push(c);
        // the oldest one on the ground goes when there are too many
        if (K.list.length > this.max) K.list.splice(K.list.findIndex((x) => !x.vm), 1);
    }

    /** The gun's magazine part (an Object3D in the viewmodel) let go of: a copy of it falls from where it is. */
    dropMag(part, carry = null) {
        if (!part) return;
        part.updateWorldMatrix(true, true);
        const copy = new THREE.Group();
        part.traverse((o) => {
            if (!o.isMesh) return;
            const m = new THREE.Mesh(o.geometry, o.material);
            // relative to the part
            _m.copy(part.matrixWorld).invert().multiply(o.matrixWorld);
            _m.decompose(m.position, m.quaternion, m.scale);
            m.castShadow = true;
            m.receiveShadow = true;
            copy.add(m);
        });
        if (!copy.children.length) return;
        const vmMat = part.matrixWorld.clone();
        const vmPos = new THREE.Vector3().setFromMatrixPosition(vmMat);
        // into the world at the same spot on screen, turned the same way relative to the view
        const world = this._toWorld(vmPos, new THREE.Vector3());
        const rq = new THREE.Quaternion(), sc = new THREE.Vector3();
        vmMat.decompose(new THREE.Vector3(), rq, sc);
        copy.position.copy(world);
        copy.quaternion.copy(this.camera.quaternion).multiply(rq);
        copy.scale.copy(sc);
        this.scene.add(copy);
        const down = new THREE.Vector3(0, -1.2, 0.3).applyQuaternion(this.camera.quaternion);
        this.mags.push({
            obj: copy, t: 0, rest: false,
            v: down.add(carry || new THREE.Vector3()),
            w: new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6),
            half: 0.05
        });
        if (this.mags.length > GUN_FX.MAG_MAX) this._removeMag(0);
    }

    _removeMag(i) {
        const m = this.mags[i];
        this.scene.remove(m.obj);
        this.mags.splice(i, 1);
    }

    /** The shot's light: at `worldPos` (the muzzle in the world) and `vmPos` (in the viewmodel scene). */
    flash(worldPos, vmPos, power = 1) {
        this._flash = 0.055;
        this._flashPower = power;
        this.light.position.copy(worldPos);
        if (vmPos) this.vmLight.position.copy(vmPos);
        this.heat = Math.min(1, this.heat + 0.05 * power);
    }

    /** Smoke from the muzzle (viewmodel scene position), `amount` 0..1. */
    smoke(vmPos, amount = 1) {
        if (!this.puffMat) return;
        const n = amount > 0.6 ? 2 : 1;
        for (let i = 0; i < n; i++) {
            let p = this.puffs.find((x) => x.life <= 0);
            if (!p) {
                if (this.puffs.length >= 40) break;
                const s = new THREE.Sprite(this.puffMat.clone());
                s.renderOrder = 5;
                this.vmScene.add(s);
                p = { s, life: 0 };
                this.puffs.push(p);
            }
            p.life = p.max = 0.7 + Math.random() * 0.6 + amount * 0.5;
            p.s.position.copy(vmPos);
            p.v = new THREE.Vector3((Math.random() - 0.5) * 0.05, 0.05 + Math.random() * 0.05, -0.05 - Math.random() * 0.1);
            p.size = 0.03 + amount * 0.03;
            p.alpha = 0.18 + amount * 0.22;
            p.s.visible = true;
        }
    }

    /** Where a point in the viewmodel scene shows in the world (the same spot on screen, at the same depth). */
    _toWorld(vmPos, out) {
        // (the viewmodel camera sits at the origin looking down -z with its own field of view: scale x / y so the
        // point projects where it did through the world camera)
        const kv = Math.tan(THREE.MathUtils.degToRad(this.vmCamera.fov) / 2);
        const kw = Math.tan(THREE.MathUtils.degToRad(this.camera.fov || 75) / 2);
        out.set(vmPos.x * kw / kv, vmPos.y * kw / kv, vmPos.z);
        return out.applyMatrix4(this.camera.matrixWorld);
    }

    _clink(kind, speed, pos) {
        const ctx = this.audio();
        if (!ctx || ctx.state !== 'running') return;
        const now = ctx.currentTime;
        if (now < this._clinkAt) return;
        this._clinkAt = now + 0.025;
        const dist = pos ? pos.distanceTo(this.camera.position) : 1;
        const gain = Math.min(0.22, 0.05 + speed * 0.05) / (1 + dist * 0.35);
        if (gain < 0.004) return;
        const out = ctx.createGain();
        out.gain.value = gain;
        out.connect(ctx.destination);
        if (kind === 'shell' || kind === 'grenade') {
            // a hollow plastic / aluminium tock
            const o = ctx.createOscillator();
            o.type = 'triangle';
            o.frequency.value = (kind === 'shell' ? 520 : 380) * (0.9 + Math.random() * 0.2);
            const e = ctx.createGain();
            e.gain.setValueAtTime(1, now);
            e.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
            o.connect(e).connect(out);
            o.start(now);
            o.stop(now + 0.08);
            return;
        }
        // brass: a few inharmonic partials that ring briefly
        const base = (kind === 'pistol' ? 3900 : kind === 'rifle' ? 3200 : 2300) * (0.92 + Math.random() * 0.16);
        for (const [r, a, d] of [[1, 1, 0.09], [1.71, 0.6, 0.06], [2.43, 0.35, 0.045], [3.1, 0.2, 0.03]]) {
            const o = ctx.createOscillator();
            o.frequency.value = base * r;
            const e = ctx.createGain();
            e.gain.setValueAtTime(a, now);
            e.gain.exponentialRampToValueAtTime(0.0008, now + d * (0.7 + Math.random() * 0.6));
            o.connect(e).connect(out);
            o.start(now);
            o.stop(now + d + 0.05);
        }
    }

    /** Steps a body (case or magazine) through the air and onto the ground. */
    _stepBody(b, dt, half, kind) {
        if (b.rest) return;
        b.v.y -= GUN_FX.GRAVITY * dt;
        b.p.addScaledVector(b.v, dt);
        _q2.setFromEuler(_e.set(b.w.x * dt, b.w.y * dt, b.w.z * dt));
        b.q.multiply(_q2);
        const gy = this.groundAt(b.p.x, b.p.z, b.p.y + 0.3);
        const floor = (Number.isFinite(gy) ? gy : -1e9) + half * 0.4;
        if (b.p.y < floor) {
            b.p.y = floor;
            const impact = -b.v.y;
            if (impact > 0.4 && b.bounces < 4 && kind) this._clink(kind, impact, b.p);
            b.bounces++;
            b.v.y = impact * GUN_FX.BOUNCE * (0.7 + Math.random() * 0.4);
            b.v.x *= GUN_FX.FRICTION;
            b.v.z *= GUN_FX.FRICTION;
            b.w.multiplyScalar(0.55);
            // a case lands rolling about its own axis
            if (b.v.y < 0.35) {
                b.v.y = 0;
                const hs = Math.hypot(b.v.x, b.v.z);
                if (hs < 0.08) {
                    b.rest = true;
                    // lie flat: keep the heading, the axis level
                    _v.set(1, 0, 0).applyQuaternion(b.q);
                    const yaw = Math.atan2(-_v.z, _v.x);
                    b.q.setFromEuler(_e.set(Math.random() * 6, yaw, 0, 'YXZ'));
                }
            }
        }
    }

    update(dt) {
        dt = Math.min(0.05, dt);
        // ---- cases
        let total = 0;
        for (const k of KINDS) {
            const K = this.kinds[k];
            let nw = 0, nv = 0;
            for (let i = K.list.length - 1; i >= 0; i--) {
                const c = K.list[i];
                c.t += dt;
                if (c.vm) {
                    // in the viewmodel scene: thrown out of the port, no ground yet
                    c.v.y -= GUN_FX.GRAVITY * 0.5 * dt;
                    c.p.addScaledVector(c.v, dt);
                    _q2.setFromEuler(_e.set(c.w.x * dt, c.w.y * dt, c.w.z * dt));
                    c.q.multiply(_q2);
                    if (c.t >= GUN_FX.VM_TIME) {
                        // into the world at the same spot on screen, its speed turned with the view
                        c.vm = false;
                        this._toWorld(c.p, c.p);
                        c.v.applyQuaternion(this.camera.quaternion).add(c.carry);
                        c.q.premultiply(this.camera.quaternion);
                    }
                } else {
                    this._stepBody(c, dt, K.radius * 2.5, k);
                    if (c.t > GUN_FX.LIFE) { K.list.splice(i, 1); continue; }
                }
            }
            for (const c of K.list) {
                if (c.vm) { if (nv < 24) K.vm.setMatrixAt(nv++, _m.compose(c.p, c.q, _s)); }
                else K.world.setMatrixAt(nw++, _m.compose(c.p, c.q, _s));
            }
            K.world.count = nw;
            K.vm.count = nv;
            if (nw) { K.world.instanceMatrix.clearUpdateRanges(); K.world.instanceMatrix.addUpdateRange(0, nw * 16); K.world.instanceMatrix.needsUpdate = true; }
            if (nv) K.vm.instanceMatrix.needsUpdate = true;
            total += K.list.length;
        }
        this.stats.cases = total;
        // ---- magazines
        for (let i = this.mags.length - 1; i >= 0; i--) {
            const m = this.mags[i];
            m.t += dt;
            if (!m.p) { m.p = m.obj.position; m.q = m.obj.quaternion; m.bounces = 0; }
            this._stepBody(m, dt, 0.03, m.bounces < 1 ? 'grenade' : null);
            if (m.t > GUN_FX.MAG_LIFE) this._removeMag(i);
        }
        this.stats.mags = this.mags.length;
        // ---- the muzzle's light
        if (this._flash > 0) {
            this._flash -= dt;
            const k = Math.max(0, this._flash / 0.055);
            this.light.intensity = 6 * this._flashPower * k * (0.8 + Math.random() * 0.4);
            this.vmLight.intensity = 1.6 * this._flashPower * k;
        } else if (this.light.intensity !== 0) {
            this.light.intensity = 0;
            this.vmLight.intensity = 0;
        }
        this.heat = Math.max(0, this.heat - dt * 0.12);
        // ---- smoke
        for (const p of this.puffs) {
            if (p.life <= 0) continue;
            p.life -= dt;
            if (p.life <= 0) { p.s.visible = false; continue; }
            const age = 1 - p.life / p.max;
            p.v.y += dt * 0.04;
            p.s.position.addScaledVector(p.v, dt);
            p.s.scale.setScalar(p.size * (1 + age * 3));
            p.s.material.opacity = p.alpha * Math.sin(Math.min(1, age * 4) * Math.PI / 2) * (1 - age);
        }
    }
}
