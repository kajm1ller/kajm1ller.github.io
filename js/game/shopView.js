/**
 * js/game/shopView.js
 *
 * What you see on the auto shop's mod screen (autoShop.js): the game's camera taken off you and flown round the car in
 * the bay (an orbit you can drag and zoom, swinging to whatever the highlighted mod is: the rims, the wing, the nose,
 * the roof), and for the parts inside the car an exploded view like a CAD drawing: the body goes to a see-through
 * blueprint shell and every part under it (carBay.js partGeometry, the same meshes the garage draws) floats apart along
 * the way it comes out (its bolt axis), with dashed lines back to where it sits. The ones being changed are lit up,
 * labelled, and drawn as the part you'd be buying; the rest go pale.
 *
 *   const sv = new ShopView(vehicle, { bounds })
 *   sv.focus({ mode: 'car' | 'exploded', kind, slots, labels })   what to look at
 *   sv.setBuild(build)                                             the build drawn in the exploded view (the preview)
 *   sv.update(dt) / sv.placeCamera(camera, dt) / sv.drag(dx, dy) / sv.zoom(k) / sv.dispose()
 */
import * as THREE from 'three';
import { SLOT, PART } from './carParts.js';
import { layoutOf, partGeometry } from './carBay.js';

/** Kinds shown on the car itself (the rest come out in the exploded view). */
export const OUTSIDE_KINDS = new Set(['paint', 'wheel', 'tyre', 'spoiler', 'aero', 'wings', 'thrusters', 'glideKit', 'rockets', 'spaceDrive', 'liftFans', 'seats', 'panels', 'cage', 'lifeSupport']);
const NO_GEOMETRY = new Set(['paint', 'wheel', 'tyre', 'seats', 'panels', 'cage', 'lifeSupport']);

const ghostMat = new THREE.MeshBasicMaterial({ color: 0x7fb6ff, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide });
const edgeMat = new THREE.LineBasicMaterial({ color: 0x8fc4ff, transparent: true, opacity: 0.55, depthWrite: false });
const paleMat = new THREE.MeshBasicMaterial({ color: 0xb8c8d8, transparent: true, opacity: 0.22, depthWrite: false });
const leadMat = new THREE.LineDashedMaterial({ color: 0x8fc4ff, dashSize: 0.04, gapSize: 0.03, transparent: true, opacity: 0.7, depthWrite: false });
const leadHot = new THREE.LineDashedMaterial({ color: 0xffa040, dashSize: 0.05, gapSize: 0.03, transparent: true, opacity: 0.95, depthWrite: false });

const ease = (k) => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
const damp = (a, b, r, dt) => a + (b - a) * (1 - Math.exp(-r * dt));

export class ShopView {
    /** @param {Object} o { bounds: { x0, x1, z0, z1, y0, y1 } (world: the camera stays in the room), labelsEl } */
    constructor(vehicle, o = {}) {
        this.v = vehicle;
        this.root = vehicle.getMesh();
        this.bounds = o.bounds || null;
        this.labelsEl = o.labelsEl || null;
        this.mode = 'car';
        this.kind = null;
        this.slots = [];
        this.build = vehicle.mech;
        this.k = 0;                       // the explosion, 0 .. 1
        this.t = 0;
        this.yawOff = 0; this.pitchOff = 0; this.zoomK = 1;
        this.auto = 0;                    // a slow turn (while they work)
        this.cam = null;                  // { az, el, dist, target } eased
        this.ghosted = new Map();         // mesh -> { material, castShadow }
        this.edges = null;
        this.group = new THREE.Group();
        this.group.name = 'shop_exploded';
        this.root.add(this.group);
        this.parts = [];                  // { slot, group, home, off, hot, line }
        this._ver = -1;
        this.L = layoutOf(vehicle, vehicle.mech);
        const W = this.L.W;
        this.fwd = Math.sign(W.fl.z - W.rl.z) || -1;     // which way along the car's z its nose is
        this.left = W.fl.x < 0 ? W.fl : W.fr;
    }

    // ------------------------------------------------------------------------------------------ what to show -----
    focus({ mode = 'car', kind = null, slots = [], labels = null } = {}) {
        const changed = mode !== this.mode || kind !== this.kind || slots.join() !== this.slots.join();
        this.mode = mode; this.kind = kind; this.slots = slots.slice(); this.labelText = labels;
        if (changed) { this.yawOff *= 0.3; this.pitchOff *= 0.3; this._ver = -1; }
    }
    setBuild(build) { if (build !== this.build) { this.build = build; this._ver = -1; } }

    drag(dx, dy) { this.yawOff -= dx * 0.006; this.pitchOff = Math.max(-0.5, Math.min(0.9, this.pitchOff + dy * 0.004)); }
    zoom(f) { this.zoomK = Math.max(0.55, Math.min(1.8, this.zoomK * f)); }

    // ------------------------------------------------------------------------------------------ the exploded parts -----
    _dropParts() {
        for (const p of this.parts) { this.group.remove(p.group); this.group.remove(p.line); p.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); p.line.geometry.dispose(); for (const m of p.mats || []) m.dispose(); }
        this.parts = [];
        this._ver = -1;
    }
    _rebuild() {
        this._dropParts();
        const b = this.build, L = Object.assign({}, this.L, { build: b });
        const hot = new Set(this.slots);
        const list = [];
        for (const [slot, inst] of Object.entries(b.parts)) {
            if (!inst || !PART[inst.id]) continue;
            const kind = SLOT[slot].kind;
            if (OUTSIDE_KINDS.has(kind) || NO_GEOMETRY.has(kind)) continue;
            let g;
            try { g = partGeometry(slot, inst.id, L); } catch (e) { continue; }
            const grp = g.kit.build('ex_' + slot);
            if (!grp.children.length) continue;
            list.push({ slot, kind, grp, centre: new THREE.Vector3(...g.centre), axis: new THREE.Vector3(...g.axis).normalize(), hot: hot.has(slot) });
        }
        // which way each comes apart: along the way it comes out, further for the ones stacked on the same spot (the
        // head off the gasket off the block...), and out from the middle of the car a little
        const C0 = new THREE.Vector3();
        for (const p of list) C0.add(p.centre);
        if (list.length) C0.multiplyScalar(1 / list.length);
        for (const p of list) {
            const along = p.centre.dot(p.axis);
            let rank = 0;
            for (const q of list) {
                if (q === p || q.axis.dot(p.axis) < 0.8) continue;
                const dx = q.centre.x - p.centre.x, dz = q.centre.z - p.centre.z, dy = q.centre.y - p.centre.y;
                const lateral = Math.hypot(dx, dy, dz) ** 2 - (q.centre.dot(p.axis) - along) ** 2;
                if (lateral < 0.3 * 0.3 && q.centre.dot(p.axis) < along) rank++;
            }
            const radial = p.centre.clone().sub(C0); radial.y *= 0.4;
            const off = p.axis.clone().multiplyScalar(0.16 + rank * 0.15).add(radial.multiplyScalar(0.45));
            if (p.hot) off.multiplyScalar(1.35).add(p.axis.clone().multiplyScalar(0.12));
            off.y += 0.35;                // (it all floats up off the floor a little)
            // the look: the ones being changed in their own colours, lit; the rest pale
            const mats = [];
            p.grp.traverse((o) => {
                if (!o.isMesh) return;
                o.castShadow = false;
                if (p.hot) { const m = o.material.clone(); if (m.emissive) m.emissive.set(0x331a00); mats.push(m); o.material = m; }
                else o.material = paleMat;
                o.renderOrder = p.hot ? 3 : 2;
            });
            const lg = new THREE.BufferGeometry().setFromPoints([p.centre, p.centre.clone().add(off)]);
            const line = new THREE.Line(lg, p.hot ? leadHot : leadMat);
            line.computeLineDistances();
            line.renderOrder = 4;
            this.group.add(p.grp, line);
            this.parts.push({ slot: p.slot, kind: p.kind, group: p.grp, home: p.centre, off, hot: p.hot, line, mats });
        }
        this._ver = b.version;
    }

    // ------------------------------------------------------------------------------------------ the shell -----
    _ghost(on) {
        if (on) {
            this.root.traverse((o) => {
                if (!(o.isMesh || o.isSkinnedMesh || o.isInstancedMesh) || this._mine(o)) return;
                if (o.material === ghostMat) return;
                this.ghosted.set(o, { material: o.material, castShadow: o.castShadow });
                o.material = ghostMat; o.castShadow = false;
            });
            if (!this.edges) {
                const body = this.root.getObjectByName('sedan_body');
                if (body && body.geometry) {
                    this.edges = new THREE.LineSegments(new THREE.EdgesGeometry(body.geometry, 28), edgeMat);
                    this.edges.name = 'shop_edges';
                    this.edges.renderOrder = 1;
                    body.add(this.edges);
                }
            }
        } else if (this.ghosted.size || this.edges) {
            for (const [o, s] of this.ghosted) { if (o.material === ghostMat) o.material = s.material; o.castShadow = s.castShadow; }
            this.ghosted.clear();
            if (this.edges) { this.edges.parent && this.edges.parent.remove(this.edges); this.edges.geometry.dispose(); this.edges = null; }
            this.v._styleKey = null;      // (carStyle.js puts the paint back on)
        }
    }
    _mine(o) { for (let p = o; p; p = p.parent) { if (p === this.group || p === this.edges) return true; if (p === this.root) return false; } return false; }

    // ------------------------------------------------------------------------------------------ per frame -----
    update(dt) {
        this.t += dt;
        const ex = this.mode === 'exploded';
        this.k = Math.max(0, Math.min(1, this.k + (ex ? dt : -dt) / 0.55));
        if (ex && this._ver !== this.build.version) this._rebuild();
        if (!ex && this.k <= 0 && this.parts.length) this._dropParts();
        const e = ease(this.k);
        this.group.visible = this.k > 0.001;
        for (const p of this.parts) {
            p.group.position.copy(p.off).multiplyScalar(e);
            p.line.visible = e > 0.05;
            p.line.scale.setScalar(1);
            if (p.hot && p.mats) for (const m of p.mats) if (m.emissive) m.emissive.setRGB(0.25 + 0.15 * Math.sin(this.t * 4), 0.12 + 0.07 * Math.sin(this.t * 4), 0);
        }
        this._ghost(this.k > 0.02);
        if (this.auto) this.yawOff += dt * this.auto;
    }

    /** Where to look from, in the car's space: { target, dir (towards the camera), dist }. */
    _shot() {
        const f = this.fwd, L = this.L, sx = Math.sign(this.left.x) || -1;
        const V = (x, y, z) => new THREE.Vector3(x, y, z);
        const kind = this.kind;
        if (this.mode === 'exploded' && this.parts.length) {
            const hot = this.parts.filter((p) => p.hot);
            const use = hot.length ? hot : this.parts;
            const c = new THREE.Vector3(), box = new THREE.Box3();
            for (const p of use) { const at = p.home.clone().add(p.off); c.add(at); box.expandByPoint(at); }
            c.multiplyScalar(1 / use.length);
            const r = Math.max(0.35, box.getSize(new THREE.Vector3()).length() / 2);
            // from the side it's on (brakes at a corner, the exhaust at the back), else three-quarters from the front
            const side = Math.abs(c.x) > 0.35 ? Math.sign(c.x) : sx;
            const endish = (c.z - (L.W.fl.z + L.W.rl.z) / 2) * f;
            const dir = V(side * 0.75, 0.62, f * (endish < -0.6 ? -0.65 : 0.65));
            return { target: c, dir, dist: Math.max(1.7, Math.min(5.2, r * 3.4 + 0.9)) };
        }
        const mid = V(0, 0.65, (L.W.fl.z + L.W.rl.z) / 2);
        switch (kind) {
            case 'wheel': case 'tyre': return { target: this.left.clone(), dir: V(sx, 0.18, f * 0.35), dist: 2.3 };
            case 'spoiler': return { target: V(0, L.rear.y, L.rear.z), dir: V(sx * 0.55, 0.5, -f * 0.8), dist: 3.4 };
            case 'aero': return { target: V(0, 0.4, L.W.fl.z + f * 0.7), dir: V(sx * 0.45, 0.22, f * 0.9), dist: 3.1 };
            case 'wings': case 'glideKit': case 'thrusters': case 'liftFans': return { target: mid, dir: V(sx * 0.6, 0.75, -f * 0.45), dist: 5.6 };
            case 'rockets': case 'spaceDrive': return { target: V(0, 0.6, L.tailEnd), dir: V(sx * 0.6, 0.35, -f * 0.8), dist: 4 };
            case 'seats': case 'panels': case 'cage': case 'lifeSupport': return { target: V(0, L.m.cabin.belt, (L.m.cabin.front + L.m.cabin.rear) / 2), dir: V(sx, 0.35, f * 0.15), dist: 2.6 };
            case 'paint': return { target: mid, dir: V(sx * 0.7, 0.3, f * 0.7), dist: 5 };
            default: return { target: mid, dir: V(sx * 0.72, 0.32, f * 0.7), dist: 5.3 };
        }
    }

    /** Puts the game's camera where the shot is (eased; your drag and zoom on top). */
    placeCamera(camera, dt) {
        this.root.updateMatrixWorld(true);
        const s = this._shot();
        const M = this.root.matrixWorld;
        const target = s.target.clone().applyMatrix4(M);
        const dir = s.dir.clone().transformDirection(M);
        const want = { az: Math.atan2(dir.x, dir.z) + this.yawOff, el: Math.max(-0.05, Math.min(1.35, Math.asin(Math.max(-1, Math.min(1, dir.y))) + this.pitchOff)), dist: s.dist * this.zoomK, target };
        if (!this.cam) this.cam = { az: want.az, el: want.el, dist: want.dist + 1.5, target: target.clone() };
        const c = this.cam;
        let da = want.az - c.az; da = Math.atan2(Math.sin(da), Math.cos(da));
        c.az += da * (1 - Math.exp(-5 * dt));
        c.el = damp(c.el, want.el, 5, dt);
        c.dist = damp(c.dist, want.dist, 4, dt);
        c.target.lerp(target, 1 - Math.exp(-5 * dt));
        const p = new THREE.Vector3(Math.sin(c.az) * Math.cos(c.el), Math.sin(c.el), Math.cos(c.az) * Math.cos(c.el)).multiplyScalar(c.dist).add(c.target);
        const B = this.bounds;
        if (B) { p.x = Math.max(B.x0, Math.min(B.x1, p.x)); p.z = Math.max(B.z0, Math.min(B.z1, p.z)); p.y = Math.max(B.y0, Math.min(B.y1, p.y)); }
        camera.position.copy(p);
        camera.up.set(0, 1, 0);
        camera.lookAt(c.target);
        camera.updateMatrixWorld(true);
        this._labels(camera);
    }

    /** The CAD callouts: the parts being changed, named next to where they've floated to. */
    _labels(camera) {
        const el = this.labelsEl;
        if (!el) return;
        const want = this.mode === 'exploded' && this.k > 0.6 ? this.parts.filter((p) => p.hot) : [];
        const seen = new Set(), rows = [];
        const w = el.clientWidth || innerWidth, h = el.clientHeight || innerHeight;
        for (const p of want) {
            const name = (this.labelText && this.labelText[p.slot]) || (PART[this.build.parts[p.slot].id] || {}).name;
            if (!name || seen.has(name)) continue;
            seen.add(name);
            const at = p.home.clone().add(p.off).applyMatrix4(this.root.matrixWorld).project(camera);
            if (at.z > 1) continue;
            rows.push([((at.x + 1) / 2) * w, ((1 - at.y) / 2) * h, name]);
            if (rows.length >= 6) break;
        }
        const key = rows.map((r) => r[2] + Math.round(r[0] / 3) + ',' + Math.round(r[1] / 3)).join('|');
        if (key === this._lk) return;
        this._lk = key;
        el.innerHTML = rows.map(([x, y, n]) => `<div style="position:absolute;left:${x}px;top:${y}px;transform:translate(14px,-50%);white-space:nowrap;font:600 12px Consolas,monospace;color:#ffb35a;text-shadow:0 0 3px #000,0 0 6px #000;pointer-events:none"><span style="display:inline-block;width:18px;border-top:1px dashed #ffb35a;vertical-align:middle;margin-right:5px;margin-left:-22px"></span>${n}</div>`).join('');
    }

    dispose() {
        this._ghost(false);
        this._dropParts();
        this.root.remove(this.group);
        if (this.labelsEl) this.labelsEl.innerHTML = '';
    }
}
