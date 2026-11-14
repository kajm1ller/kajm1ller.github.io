/**
 * Walmart's shopping carts and mobility scooters (walmart.js runs them).
 *
 * Carts: one instanced mesh per material (frame, the blue handle and bumper, the wire basket) for all of them. A cart is
 * { x, z, yaw, vx, vz, by (null | 'player' | a person), items: [product ids] }. Loose ones slide when walked into and stop
 * at whatever's solid; the one you hold (E) rolls ahead of you, its handle in your hands; people push theirs about. What's
 * in a cart is drawn in its basket (instanced boxes in the products' colours).
 * Scooters: a few by each entrance; E sits you on one (walmart.js `ride`), W / S drive (it beeps backing up), A / D steer;
 * what you take goes in its front basket.
 */
import * as THREE from 'three';
import { PRODUCT_BY_ID } from './walmartCatalog.js';

export const CART = { L: 0.98, W: 0.56, HANDLE: 0.5, SPEED: 1.9, FRICTION: 2.2, SCOOTER_SPEED: 2.3, SCOOTER_BACK: 0.8 };

// ---- the cart's shape, built in its own frame: +z forward (the nose), the handle at -z, wheels at y 0
function cartGeometries() {
    const parts = { metal: [], blue: [], wire: [] };
    const add = (k, g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); parts[k].push(g); };
    const L = CART.L, W = CART.W;
    // basket: a tapering box (narrower at the back's bottom), floor at 0.42
    add('wire', new THREE.BoxGeometry(W, 0.5, L - 0.1), 0, 0.68, 0.02);
    // its top rim and corners
    for (const s of [-1, 1]) {
        add('metal', new THREE.BoxGeometry(0.025, 0.025, L - 0.1), s * W / 2, 0.93, 0.02);
        add('metal', new THREE.BoxGeometry(0.025, 0.5, 0.025), s * W / 2, 0.68, L / 2 - 0.03);
        add('metal', new THREE.BoxGeometry(0.025, 0.5, 0.025), s * W / 2, 0.68, -L / 2 + 0.07);
        // the chassis: two rails low down, legs to the casters
        add('metal', new THREE.BoxGeometry(0.03, 0.03, L), s * (W / 2 - 0.06), 0.14, 0);
        add('metal', new THREE.BoxGeometry(0.025, 0.3, 0.025), s * (W / 2 - 0.06), 0.28, -L / 2 + 0.1);
        add('metal', new THREE.BoxGeometry(0.025, 0.3, 0.025), s * (W / 2 - 0.06), 0.28, L / 2 - 0.1);
        for (const e of [-1, 1]) add('blue', new THREE.CylinderGeometry(0.055, 0.055, 0.04, 10), s * (W / 2 - 0.06), 0.055, e * (L / 2 - 0.1), 0, 0, Math.PI / 2);
        // the handle's side arms
        add('metal', new THREE.BoxGeometry(0.025, 0.025, 0.2), s * (W / 2 - 0.02), 0.97, -L / 2 - 0.04, -0.35);
    }
    add('metal', new THREE.BoxGeometry(W, 0.025, 0.025), 0, 0.93, L / 2 - 0.03);
    add('metal', new THREE.BoxGeometry(W - 0.1, 0.02, L - 0.2), 0, 0.12, 0);            // the bottom rack
    add('blue', new THREE.CylinderGeometry(0.022, 0.022, W + 0.02, 10), 0, 1.03, -L / 2 - 0.12, 0, 0, Math.PI / 2);   // the handle
    add('blue', new THREE.BoxGeometry(W + 0.02, 0.06, 0.04), 0, 0.82, L / 2 + 0.02);     // the bumper
    add('wire', new THREE.BoxGeometry(W - 0.04, 0.2, 0.28), 0, 0.98, -L / 2 + 0.2);       // the child seat's flap
    const out = {};
    for (const [k, list] of Object.entries(parts)) {
        const geos = list.map((g) => (g.index ? g.toNonIndexed() : g));
        let n = 0;
        for (const g of geos) n += g.attributes.position.count;
        const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
        let o = 0;
        for (const g of geos) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); uv.set(g.attributes.uv.array, o * 2); o += g.attributes.position.count; }
        const merged = new THREE.BufferGeometry();
        merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        out[k] = merged;
    }
    return out;
}
function wireTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 64, 64);
    g.strokeStyle = 'rgba(200,205,210,1)';
    g.lineWidth = 2;
    for (let k = 0; k <= 64; k += 8) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 64); g.stroke(); }
    for (let k = 0; k <= 64; k += 16) { g.beginPath(); g.moveTo(0, k); g.lineTo(64, k); g.stroke(); }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 2);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0), _c = new THREE.Color();
const MAX_ITEMS = 900;

export class Carts {
    /**
     * @param {THREE.Scene} scene
     * @param {Object} o { blocked(x, z, r) -> bool, ground(x, z) -> y, max }
     */
    constructor(scene, o) {
        this.o = o;
        this.list = [];
        this.max = o.max || 160;
        const geo = cartGeometries();
        const metal = new THREE.MeshStandardMaterial({ color: 0xb9bfc4, roughness: 0.35, metalness: 0.7 });
        const blue = new THREE.MeshStandardMaterial({ color: 0x1f5fb8, roughness: 0.5 });
        const wire = new THREE.MeshStandardMaterial({ color: 0xc8cdd2, map: wireTexture(), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.4, metalness: 0.6 });
        this.meshes = [new THREE.InstancedMesh(geo.metal, metal, this.max), new THREE.InstancedMesh(geo.blue, blue, this.max), new THREE.InstancedMesh(geo.wire, wire, this.max)];
        for (const m of this.meshes) { m.count = 0; m.frustumCulled = false; m.castShadow = true; m.name = 'wm_carts'; scene.add(m); }
        // what's in the baskets
        const itemGeo = new THREE.BoxGeometry(1, 1, 1);
        itemGeo.translate(0, 0.5, 0);
        this.items = new THREE.InstancedMesh(itemGeo, new THREE.MeshStandardMaterial({ roughness: 0.7 }), MAX_ITEMS);
        this.items.count = 0;
        this.items.frustumCulled = false;
        this.items.name = 'wm_cart_items';
        this.items.setColorAt(0, _c.set(0xffffff));
        scene.add(this.items);
    }

    add(x, z, yaw, extra = {}) {
        if (this.list.length >= this.max) return null;
        const c = { x, z, yaw, vx: 0, vz: 0, by: null, items: [], home: { x, z, yaw }, ...extra };
        this.list.push(c);
        return c;
    }

    /** The point where a cart's handle is (where you stand to take it). */
    handle(c, out = {}) {
        out.x = c.x - Math.sin(c.yaw) * (CART.L / 2 + 0.55);
        out.z = c.z - Math.cos(c.yaw) * (CART.L / 2 + 0.55);
        return out;
    }

    /** The loose cart whose handle you're near and facing (within 1.5 m), or null. */
    near(x, z, fx, fz) {
        let best = null, bd = 1.5;
        for (const c of this.list) {
            if (c.by) continue;
            const d = Math.hypot(c.x - x, c.z - z);
            if (d > 2.2) continue;
            const dot = ((c.x - x) * fx + (c.z - z) * fz) / (d || 1);
            if (dot < 0.5) continue;
            if (d < bd + 0.6) { bd = d; best = c; }
        }
        return best;
    }

    /** Whether a cart standing at (x, z, yaw) would be inside something solid. */
    _hits(x, z, yaw) {
        const s = Math.sin(yaw), co = Math.cos(yaw);
        for (const t of [-0.42, 0, 0.42]) {
            if (this.o.blocked(x + s * t, z + co * t, 0.3)) return true;
        }
        return false;
    }

    /**
     * Your cart, pushed: it goes `ahead` m in front of (px, pz) along yaw. Returns false (and leaves it) if it can't go there:
     * the caller holds you back.
     */
    pushTo(c, px, pz, yaw, dt) {
        let dy = yaw - c.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        const ny = c.yaw + dy * Math.min(1, dt * 7);
        const ahead = CART.L / 2 + 0.55;
        const nx = px + Math.sin(ny) * ahead, nz = pz + Math.cos(ny) * ahead;
        if (this._hits(nx, nz, ny)) return false;
        c.vx = (nx - c.x) / Math.max(dt, 1e-3);
        c.vz = (nz - c.z) / Math.max(dt, 1e-3);
        c.x = nx; c.z = nz; c.yaw = ny;
        return true;
    }

    /** Loose carts roll on, slow down, stop at walls; walking into one shoves it. */
    update(dt, player) {
        for (const c of this.list) {
            if (c.by) continue;
            // shoved by you (or anyone in `player.bodies`)
            if (player) {
                const dx = c.x - player.x, dz = c.z - player.z, d = Math.hypot(dx, dz);
                if (d < 0.85 && d > 1e-3) {
                    const push = (0.85 - d) / dt * 0.5;
                    c.vx += dx / d * Math.min(4, push);
                    c.vz += dz / d * Math.min(4, push);
                }
            }
            const sp = Math.hypot(c.vx, c.vz);
            if (sp < 0.02) { c.vx = c.vz = 0; continue; }
            const k = Math.max(0, 1 - CART.FRICTION * dt);
            c.vx *= k; c.vz *= k;
            const nx = c.x + c.vx * dt, nz = c.z + c.vz * dt;
            // it turns to roll the way it's going (casters)
            const want = Math.atan2(c.vx, c.vz);
            let dy = want - c.yaw;
            dy = Math.atan2(Math.sin(dy), Math.cos(dy));
            if (Math.abs(dy) > Math.PI / 2) dy = Math.atan2(Math.sin(dy + Math.PI), Math.cos(dy + Math.PI));   // (rolling backwards is fine)
            const ny = c.yaw + dy * Math.min(1, dt * 2);
            if (this._hits(nx, nz, ny)) { c.vx *= -0.25; c.vz *= -0.25; continue; }
            c.x = nx; c.z = nz; c.yaw = ny;
        }
    }

    /** Draws every cart near `eye` (and what's in it). */
    draw(eye, range = 90) {
        let n = 0, it = 0;
        const G = this.o.ground;
        for (const c of this.list) {
            if (Math.abs(c.x - eye.x) > range || Math.abs(c.z - eye.z) > range) continue;
            const y = c.y !== undefined ? c.y : G(c.x, c.z);
            _q.setFromAxisAngle(_up, c.yaw);
            _m.compose(_p.set(c.x, y, c.z), _q, _s.set(1, 1, 1));
            for (const m of this.meshes) m.setMatrixAt(n, _m);
            n++;
            // the basket's contents: in rows from the back, up to two layers
            const s = Math.sin(c.yaw), co = Math.cos(c.yaw);
            for (let i = 0; i < c.items.length && it < MAX_ITEMS && i < 24; i++) {
                const p = PRODUCT_BY_ID.get(c.items[i]);
                const col = i % 3, row = Math.floor(i / 3) % 4, layer = Math.floor(i / 12);
                const lx = (col - 1) * 0.16, lz = -0.3 + row * 0.2;
                const sx = Math.min(0.17, p ? p.size[0] : 0.15), sy = Math.min(0.24, p ? p.size[1] * 0.7 : 0.15), sz = Math.min(0.18, p ? Math.max(0.06, p.size[2]) : 0.12);
                _m.compose(_p.set(c.x + co * lx + s * lz, y + 0.44 + layer * 0.2, c.z - s * lx + co * lz), _q, _s.set(sx, sy, sz));
                this.items.setMatrixAt(it, _m);
                this.items.setColorAt(it, _c.setHex(p ? p.color : 0x999999));
                it++;
            }
        }
        for (const m of this.meshes) { m.count = n; m.instanceMatrix.needsUpdate = true; }
        this.items.count = it;
        this.items.instanceMatrix.needsUpdate = true;
        if (this.items.instanceColor) this.items.instanceColor.needsUpdate = true;
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// Mobility scooters
// ---------------------------------------------------------------------------------------------------------------------
function scooterMesh() {
    const g = new THREE.Group();
    const grey = new THREE.MeshStandardMaterial({ color: 0x3c4146, roughness: 0.6 });
    const blue = new THREE.MeshStandardMaterial({ color: 0x0071ce, roughness: 0.45 });
    const black = new THREE.MeshStandardMaterial({ color: 0x18191a, roughness: 0.8 });
    const metal = new THREE.MeshStandardMaterial({ color: 0xb9bfc4, roughness: 0.35, metalness: 0.7 });
    const box = (m, w, h, d, x, y, z, rx = 0) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); mesh.position.set(x, y, z); mesh.rotation.x = rx; mesh.castShadow = true; g.add(mesh); return mesh; };
    box(grey, 0.62, 0.16, 1.25, 0, 0.2, 0);                    // the deck
    box(blue, 0.64, 0.22, 0.42, 0, 0.32, 0.45);                 // the front shroud
    box(blue, 0.56, 0.3, 0.36, 0, 0.36, -0.45);                 // the battery box under the seat
    box(black, 0.52, 0.12, 0.5, 0, 0.62, -0.42);                // the seat
    box(black, 0.5, 0.5, 0.1, 0, 0.92, -0.68, -0.15);           // its back
    box(grey, 0.06, 0.06, 0.4, -0.27, 0.78, -0.4);              // arm rests
    box(grey, 0.06, 0.06, 0.4, 0.27, 0.78, -0.4);
    box(grey, 0.07, 0.7, 0.07, 0, 0.62, 0.52, 0.35);            // the tiller
    box(black, 0.46, 0.05, 0.08, 0, 0.98, 0.66);                // the handlebar
    box(blue, 0.18, 0.08, 0.14, 0, 1.0, 0.6);                   // its dash
    box(metal, 0.48, 0.3, 0.34, 0, 0.82, 0.82);                 // the basket out front
    for (const [x, z] of [[-0.28, 0.48], [0.28, 0.48], [-0.28, -0.48], [0.28, -0.48]]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 12), black);
        w.rotation.z = Math.PI / 2;
        w.position.set(x, 0.13, z);
        g.add(w);
    }
    // a little flag on a whip
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.0, 4), metal);
    pole.position.set(0.25, 1.35, -0.7);
    g.add(pole);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.14), new THREE.MeshStandardMaterial({ color: 0xff7a1a, side: THREE.DoubleSide }));
    flag.position.set(0.36, 1.78, -0.7);
    g.add(flag);
    return g;
}

export class Scooters {
    constructor(scene, o) {
        this.o = o;
        this.scene = scene;
        this.list = [];
    }
    add(x, z, yaw) {
        const mesh = scooterMesh();
        mesh.name = 'wm_scooter';
        this.scene.add(mesh);
        const s = { x, z, yaw, speed: 0, by: null, items: [], mesh, home: { x, z, yaw } };
        this.list.push(s);
        this._place(s);
        return s;
    }
    _place(s) {
        s.mesh.position.set(s.x, s.y !== undefined ? s.y : this.o.ground(s.x, s.z), s.z);
        s.mesh.rotation.set(0, s.yaw, 0);
    }
    /** A free scooter within 1.6 m, or null. */
    near(x, z) {
        let best = null, bd = 1.6;
        for (const s of this.list) {
            if (s.by) continue;
            const d = Math.hypot(s.x - x, s.z - z);
            if (d < bd) { bd = d; best = s; }
        }
        return best;
    }
    /**
     * Drives a scooter one step: `fwd` -1..1 (backwards is slower and beeps), `turn` -1..1. Returns true if it moved.
     */
    drive(s, dt, fwd, turn, k = 1) {   // (k: the player's scooter goes k times as fast)
        const want = (fwd > 0 ? fwd * CART.SCOOTER_SPEED : fwd * CART.SCOOTER_BACK) * k;
        s.speed += (want - s.speed) * Math.min(1, dt * (Math.abs(want) > Math.abs(s.speed) ? 1.6 : 3));
        if (Math.abs(s.speed) < 0.02 && !fwd) s.speed = 0;
        s.yaw += turn * dt * 1.5 * (s.speed < -0.05 ? -1 : 1) * Math.min(1, 0.4 + Math.abs(s.speed));
        const nx = s.x + Math.sin(s.yaw) * s.speed * dt, nz = s.z + Math.cos(s.yaw) * s.speed * dt;
        // the scooter's front and back must stay clear
        const f = Math.sin(s.yaw), c = Math.cos(s.yaw);
        if (this.o.blocked(nx + f * 0.55, nz + c * 0.55, 0.35) || this.o.blocked(nx - f * 0.55, nz - c * 0.55, 0.35)) { s.speed *= -0.2; this._place(s); return false; }
        s.x = nx; s.z = nz;
        this._place(s);
        return true;
    }
    update() { for (const s of this.list) if (!s.by) this._place(s); }
}
