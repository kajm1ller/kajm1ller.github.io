/**
 * The hand editor (F8 in the driver's seat; the values it sets are handEditor.js HAND_TWEAK, applied by carInterior.js).
 * The mouse is freed and balls are put on the driver's arms: yellow on each hand, blue on every finger joint, orange on
 * the elbows and shoulders. Click one and a 3D gizmo appears on it: drag its arrows / planes to move it, its rings to
 * turn it (hands: Move / Rotate; finger joints only turn; elbows and shoulders only move). Drag empty space to orbit the
 * camera round the cabin, right-drag to pan, scroll to zoom; "Driver's view" goes back to the seat. The panel shows the
 * values (type them in, or copy them all out).
 */
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { HAND_TWEAK, FINGER_NAMES, blankHand, phoneHand, handOf, armBones, setEditorOpen, saveTweak, tweakJSON, mirrorFrom } from './handEditor.js';

const KIND_INFO = {
    hand: { move: 'pos', turn: true },
    bone: { move: null, turn: true },
    elbow: { move: 'elbow', turn: false },
    shoulder: { move: 'shoulder', turn: false },
};

export class HandEditor {
    /** opts: scene, camera, canvas, getInterior() -> the CarInterior in the driver's view (or null), onOpen(), onClose() */
    constructor({ scene, camera, canvas, getInterior, onOpen, onClose }) {
        Object.assign(this, { scene, camera, canvas, getInterior, onOpen, onClose });
        this.open = false;
        this.handles = [];
        this.sel = null;
        this.mode = 'translate';
        this.interior = null;
        this.orbit = null;          // { target (cabin space), yaw, pitch, dist } while the camera's free
        this.drag = null;           // orbiting / panning with the mouse
        // the gizmo works on a stand-in that's put on the selected thing; its moves are turned into tweak values
        this.proxy = new THREE.Object3D();
        this.proxy.name = 'hand_editor_proxy';
        this.tc = new TransformControls(camera, canvas);
        this.tc.setSize(0.6);
        this.tc.enabled = false;
        this.tcHelper = this.tc.getHelper ? this.tc.getHelper() : this.tc;   // (three r169+ splits the helper off)
        this.tc.addEventListener('dragging-changed', (e) => {
            if (e.value) { this._last = { p: this.proxy.position.clone(), q: this.proxy.quaternion.clone() }; }
            else this._sync();
        });
        this.tc.addEventListener('objectChange', () => this._gizmoMoved());
        this._buildPanel();
        window.addEventListener('keydown', (e) => this._key(e), true);
        for (const t of ['mousedown', 'mousemove', 'mouseup', 'click', 'contextmenu', 'wheel']) {
            window.addEventListener(t, (e) => this._mouse(e), { capture: true, passive: false });
        }
    }

    toggle(on = !this.open) {
        const it = on && this.getInterior();
        if (on && !it) return;
        this.open = on;
        setEditorOpen(on);
        this.panel.style.display = on ? 'block' : 'none';
        if (on) {
            this.onOpen && this.onOpen();
            // the phone's hand lives in the viewmodel scene, seen by its own camera
            this.vs = it.scene || this.scene;
            this.vc = it.camera || this.camera;
            this.tc.camera = this.vc;
            this._attach(it);
            this.vs.add(this.proxy, this.tcHelper);
            this.tc.enabled = true;
        } else {
            this._select(null);
            this._detach();
            this.vs.remove(this.proxy, this.tcHelper);
            this.tc.enabled = false;
            this._orbitOff();
            this.onClose && this.onClose();
        }
        this._draw();
    }

    /** Each simulation step: follow the interior (leaving the driver's view closes the editor), colour the balls. */
    update() {
        if (!this.open) return;
        const it = this.getInterior();
        if (!it) { this.toggle(false); return; }
        if (it !== this.interior) { this.toggle(false); this.toggle(true); return; }   // (car <-> phone: another scene)
        for (const h of this.handles) {
            h.mesh.material = h === this.sel ? MAT.sel : MAT[h.kind];
            h.mesh.visible = isShown(h.obj);
        }
    }

    /** Each frame, just before it's drawn: the free camera, and the gizmo onto what's selected. */
    beforeRender() {
        if (!this.open) return;
        if (this.orbit && this.interior) {
            const R = this.interior.root, O = this.orbit, c = Math.cos(O.pitch);
            _v.set(Math.sin(O.yaw) * c, Math.sin(O.pitch), Math.cos(O.yaw) * c).multiplyScalar(O.dist).add(O.target);
            R.updateMatrixWorld();
            this.vc.position.copy(R.localToWorld(_v));
            this.vc.up.set(0, 1, 0);
            this.vc.lookAt(R.localToWorld(_t.copy(O.target)));
            this.vc.updateMatrixWorld();
        }
        if (!this.tc.dragging) this._sync();
    }

    // ---- the balls
    _attach(interior) {
        this._detach();
        this.interior = interior;
        for (const A of this._arms(interior)) {
            const add = (obj, kind, index) => {
                const mesh = new THREE.Mesh(kind === 'bone' ? GEO.joint : GEO.hand, MAT[kind]);
                mesh.renderOrder = 9998;
                mesh.frustumCulled = false;
                obj.add(mesh);
                this.handles.push({ mesh, side: A.side, kind, index, obj });
            };
            add(A.arm.root, 'hand', 0);
            armBones(A.arm).forEach((b, i) => add(b, 'bone', i));
            if (A.elbow) add(A.elbow, 'elbow', 0);
            if (A.shoulder) add(A.shoulder, 'shoulder', 0);
        }
    }
    _arms(it) { return it.arms || [it.armL, it.armR]; }
    _detach() {
        for (const h of this.handles) h.obj.remove(h.mesh);
        this.handles = [];
        this.interior = null;
    }
    _pick(x, y) {
        const rect = this.canvas.getBoundingClientRect();
        let best = null, bd = 16 * 16;
        for (const h of this.handles) {
            if (!h.mesh.visible) continue;
            h.mesh.getWorldPosition(_v).project(this.vc);
            if (_v.z > 1 || _v.z < -1) continue;
            const sx = rect.left + (_v.x + 1) / 2 * rect.width, sy = rect.top + (1 - _v.y) / 2 * rect.height;
            const d = (sx - x) ** 2 + (sy - y) ** 2 + (h.kind === 'hand' ? 20 : 0);   // (joints win ties with the hand's ball)
            if (d < bd) { bd = d; best = h; }
        }
        return best;
    }
    _select(h) {
        this.sel = h;
        if (!h) { this.tc.detach(); this._draw(); return; }
        const K = KIND_INFO[h.kind];
        if (!K.move) this.mode = 'rotate';
        else if (!K.turn) this.mode = 'translate';
        this.tc.setMode(this.mode);
        this._sync();
        this.tc.attach(this.proxy);
        this._draw();
    }

    // the stand-in on the selected thing: moving goes along the frame the offset is kept in (a hand's grip: z towards
    // you; elbows / shoulders: the car's), turning round the thing's own axes
    _sync() {
        const h = this.sel;
        if (!h) return;
        h.obj.updateWorldMatrix(true, false);
        h.obj.getWorldPosition(this.proxy.position);
        if (this.mode === 'rotate') h.obj.getWorldQuaternion(this.proxy.quaternion);
        else h.obj.parent.getWorldQuaternion(this.proxy.quaternion);
        this.tc.setSpace('local');
        this.proxy.updateMatrixWorld();
    }

    _gizmoMoved() {
        const h = this.sel, L = this._last;
        if (!h || !L) return;
        const T = handOf(h.side), K = KIND_INFO[h.kind];
        if (this.mode === 'translate' && K.move) {
            // (the whole inverse, not just the turn: the phone's viewmodel is mirrored)
            const d = _d.subVectors(this.proxy.position, L.p);
            h.obj.parent.updateWorldMatrix(true, false);
            d.applyMatrix3(_m3.setFromMatrix4(h.obj.parent.matrixWorld).invert());
            const v = T[K.move];
            v[0] += d.x; v[1] += d.y; v[2] += d.z;
            mirrorFrom(h.side, K.move);
        } else if (this.mode === 'rotate' && K.turn) {
            // the turn since last time, in the world, brought into the tweak's frame
            _qb.copy(L.q).invert();
            const dq = _qa.copy(this.proxy.quaternion).multiply(_qb);
            if (dq.w < 0) { dq.x = -dq.x; dq.y = -dq.y; dq.z = -dq.z; dq.w = -dq.w; }
            const ang = 2 * Math.acos(Math.min(1, dq.w)), s = Math.sqrt(Math.max(0, 1 - dq.w * dq.w));
            if (ang > 1e-6 && s > 1e-6) this._rotateWorld(h, _axis.set(dq.x / s, dq.y / s, dq.z / s), ang);
            if (h.kind === 'hand') mirrorFrom(h.side, 'rot'); else mirrorFrom(h.side, 'fingers', h.index);
        }
        L.p.copy(this.proxy.position);
        L.q.copy(this.proxy.quaternion);
        saveTweak();
        this._draw();
    }
    _rotArray(h) {
        const T = handOf(h.side);
        return h.kind === 'hand' ? T.rot : T.fingers[h.index];
    }
    _rotateWorld(h, axisWorld, ang) {
        // the thing's world turn is W = (parent * base) * t; turning the world by R makes t' = R(a) t, with a the axis in
        // (parent * base)'s frame = W t^-1. Mirrored (the phone's viewmodel), W's matrix is Q * diag(-1, 1, 1): the axis
        // flips in x and the turn goes the other way.
        const a = this._rotArray(h);
        _qt.setFromEuler(_e.set(a[0], a[1], a[2]));
        h.obj.updateWorldMatrix(true, false);
        const neg = h.obj.matrixWorld.determinant() < 0;
        h.obj.getWorldQuaternion(_qc).invert();
        _axis2.copy(axisWorld).applyQuaternion(_qc);
        if (neg) _axis2.x = -_axis2.x;
        _axis2.applyQuaternion(_qt).normalize();
        _qt.premultiply(_qd.setFromAxisAngle(_axis2, neg ? -ang : ang));
        _e.setFromQuaternion(_qt, 'XYZ');
        a[0] = _e.x; a[1] = _e.y; a[2] = _e.z;
    }

    // ---- the free camera (kept in the cabin's space, so it rides with the car)
    _orbitOn() {
        if (this.orbit || !this.interior) return;
        const R = this.interior.root;
        R.updateMatrixWorld();
        let target;
        if (this.sel) target = this.sel.obj.getWorldPosition(new THREE.Vector3());
        else {
            const arms = this._arms(this.interior);
            target = new THREE.Vector3();
            for (const A of arms) target.add(A.arm.root.getWorldPosition(_t));
            target.multiplyScalar(1 / arms.length);
        }
        R.worldToLocal(target);
        const cam = R.worldToLocal(this.vc.position.clone()).sub(target);
        const dist = Math.max(this.interior.camera ? 0.15 : 0.3, cam.length());
        this.orbit = { target, dist, yaw: Math.atan2(cam.x, cam.z), pitch: Math.asin(THREE.MathUtils.clamp(cam.y / dist, -1, 1)) };
        // (the game sets the main camera every frame, but never moves the viewmodel's: put it back after)
        this._home = { p: this.vc.position.clone(), q: this.vc.quaternion.clone(), up: this.vc.up.clone() };
        this._near = this.vc.near;
        this.vc.near = Math.min(this._near, 0.1);   // (any nearer and the depth the post pass reads gets too coarse)
        this.vc.updateProjectionMatrix();
        this._draw();
    }
    _orbitOff() {
        if (!this.orbit) return;
        this.orbit = null;
        this.vc.position.copy(this._home.p);
        this.vc.quaternion.copy(this._home.q);
        this.vc.up.copy(this._home.up);
        this.vc.updateMatrixWorld();
        this.vc.near = this._near;
        this.vc.updateProjectionMatrix();
        this._draw();
    }

    // ---- input (window capture: the game never sees the mouse or keys while the editor is open)
    _key(e) {
        if (e.code === 'F8') { e.preventDefault(); e.stopImmediatePropagation(); this.toggle(); return; }
        if (!this.open) return;
        if (e.code === 'Escape') { e.preventDefault(); this.toggle(false); }
        else if (e.target && e.target.tagName === 'INPUT') { /* typing a value */ }
        else if (e.code === 'Digit1') this._setMode('translate');
        else if (e.code === 'Digit2') this._setMode('rotate');
        else if (e.code === 'KeyV') this._orbitOff();
        e.stopImmediatePropagation();       // (no driving off while you edit)
    }
    _setMode(m) {
        const h = this.sel;
        if (h && !(m === 'translate' ? KIND_INFO[h.kind].move : KIND_INFO[h.kind].turn)) return;
        this.mode = m;
        this.tc.setMode(m);
        this._sync();
        this._draw();
    }
    _mouse(e) {
        if (!this.open) return;
        if (this.panel.contains(e.target)) return;      // (the panel's own buttons and boxes)
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.type === 'mousedown') {
            if (this.tc.dragging || this.tc.axis) return;     // (on the gizmo)
            const h = this._pick(e.clientX, e.clientY);
            if (h && e.button === 0) { this._select(h); return; }
            this.drag = { button: e.button, x: e.clientX, y: e.clientY };
        } else if (e.type === 'mousemove' && this.drag) {
            const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
            this.drag.x = e.clientX; this.drag.y = e.clientY;
            this._orbitOn();
            const O = this.orbit;
            if (!O) return;
            if (this.drag.button === 0) {
                O.yaw -= dx * 0.006;
                O.pitch = THREE.MathUtils.clamp(O.pitch + dy * 0.006, -1.45, 1.45);
            } else {
                // pan: the target slides in the view's plane (cabin space)
                const R = this.interior.root, k = O.dist * 0.0015;
                _m3.setFromMatrix4(R.matrixWorld).invert();
                _right.setFromMatrixColumn(this.vc.matrixWorld, 0).applyMatrix3(_m3);
                _up.setFromMatrixColumn(this.vc.matrixWorld, 1).applyMatrix3(_m3);
                O.target.addScaledVector(_right, -dx * k).addScaledVector(_up, dy * k);
            }
        } else if (e.type === 'mouseup') {
            this.drag = null;
        } else if (e.type === 'wheel') {
            this._orbitOn();
            if (this.orbit) this.orbit.dist = THREE.MathUtils.clamp(this.orbit.dist * Math.exp(e.deltaY * 0.001), 0.2, 4);
        }
    }

    // ---- panel
    _buildPanel() {
        const P = document.createElement('div');
        P.style.cssText = 'position:fixed;top:12px;right:12px;z-index:99999;background:rgba(10,10,14,.88);color:#fff;'
            + 'font:12px/1.5 monospace;padding:10px 12px;border-radius:8px;width:330px;display:none';
        P.innerHTML = `<div style="font-weight:bold">HAND EDITOR (F8 / Esc closes; driver's seat, or the phone out)</div>
<div style="opacity:.75">Click a ball: <span style="color:#ffd400">hand</span>, <span style="color:#33ddff">finger joint</span>,
<span style="color:#ff9933">elbow / shoulder</span>. Drag the gizmo's arrows to move, its rings to turn.<br>
Drag empty space: orbit &middot; right-drag: pan &middot; scroll: zoom</div>
<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px">
<button data-a="translate">Move (1)</button><button data-a="rotate">Rotate (2)</button><button data-a="seat">Driver's view (V)</button>
<button data-a="mirror"></button></div>
<div data-k="sel" style="margin:8px 0"></div>
<div style="display:flex;flex-wrap:wrap;gap:4px">
<button data-a="resetSel">Default selected</button><button data-a="resetHand">Default arm</button>
<button data-a="resetAll">Default all</button><button data-a="copy">Copy values</button></div>
<textarea data-k="json" readonly style="margin-top:8px;width:100%;height:80px;font:11px monospace;background:#000;color:#9f9;border:1px solid #444"></textarea>
<div data-k="msg" style="color:#fc6;min-height:1em"></div>`;
        for (const b of P.querySelectorAll('button')) b.style.cssText = 'font:11px monospace;padding:3px 6px;cursor:pointer';
        for (const t of ['mousedown', 'mouseup', 'click', 'wheel', 'contextmenu', 'keydown']) P.addEventListener(t, (e) => e.stopPropagation());
        P.addEventListener('click', (e) => this._button(e.target.dataset && e.target.dataset.a));
        P.addEventListener('change', (e) => this._typed(e.target));
        document.body.appendChild(P);
        this.panel = P;
    }
    _button(a) {
        if (!a) return;
        const h = this.sel;
        if (a === 'translate' || a === 'rotate') return this._setMode(a);
        if (a === 'seat') return this._orbitOff();
        if (a === 'mirror') HAND_TWEAK.mirror = !HAND_TWEAK.mirror;
        else if (a === 'resetAll') {
            if (h && h.side === 'phone') HAND_TWEAK.P = phoneHand();   // (the phone's and the car's hands apart)
            else { HAND_TWEAK.L = blankHand(-1); HAND_TWEAK.R = blankHand(1); }
        }
        else if (a === 'copy') {
            const txt = tweakJSON();
            (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(
                () => this._flash('Copied'), () => { this.panel.querySelector('[data-k=json]').select(); this._flash('Press Ctrl+C'); });
        } else if (!h) { this._flash('Click a ball first'); return; }
        else if (h.side === 'phone' && a === 'resetHand') HAND_TWEAK.P = phoneHand();
        else if (a === 'resetHand') {
            HAND_TWEAK[h.side < 0 ? 'L' : 'R'] = blankHand(h.side);
            if (HAND_TWEAK.mirror) HAND_TWEAK[h.side < 0 ? 'R' : 'L'] = blankHand(-h.side);
        } else if (a === 'resetSel') {
            const T = handOf(h.side), K = KIND_INFO[h.kind], D = h.side === 'phone' ? phoneHand() : blankHand(h.side);
            if (K.move) { T[K.move] = D[K.move]; mirrorFrom(h.side, K.move); }
            if (h.kind === 'hand') { T.rot = D.rot; mirrorFrom(h.side, 'rot'); }
            if (h.kind === 'bone') { T.fingers[h.index] = D.fingers[h.index]; mirrorFrom(h.side, 'fingers', h.index); }
        }
        saveTweak();
        this._draw();
    }
    _typed(el) {
        const h = this.sel, k = el.dataset && el.dataset.v;
        if (!h || !k) return;
        const [key, i] = k.split(':');
        const v = parseFloat(el.value);
        if (!isFinite(v)) return;
        const T = handOf(h.side);
        const arr = key === 'fingers' ? T.fingers[h.index] : T[key];
        arr[+i] = v;
        mirrorFrom(h.side, key, h.index);
        saveTweak();
        this._draw();
    }
    _flash(m) {
        const el = this.panel.querySelector('[data-k=msg]');
        el.textContent = m;
        clearTimeout(this._msgT);
        this._msgT = setTimeout(() => { el.textContent = ''; }, 2000);
    }
    _draw() {
        if (!this.open) return;
        const P = this.panel, h = this.sel;
        P.querySelector('[data-a=mirror]').textContent = `Mirror: ${HAND_TWEAK.mirror ? 'on' : 'off'}`;
        for (const m of ['translate', 'rotate']) P.querySelector(`[data-a=${m}]`).style.outline = this.mode === m ? '2px solid #ff33cc' : '';
        P.querySelector('[data-a=seat]').disabled = !this.orbit;
        const box = P.querySelector('[data-k=sel]');
        // (don't redraw the boxes while one's being typed in)
        if (!box.contains(document.activeElement)) {
            if (!h) box.innerHTML = 'Nothing selected';
            else {
                const T = handOf(h.side), side = h.side === 'phone' ? 'Phone' : h.side < 0 ? 'Left' : 'Right';
                const name = h.kind === 'bone' ? `${FINGER_NAMES[Math.floor(h.index / 3)]}, joint ${h.index % 3 + 1}` : h.kind;
                const row = (label, key, arr, step) => `<div>${label.padEnd(9, ' ')}` + arr.map((v, i) =>
                    `<input data-v="${key}:${i}" type="number" step="${step}" value="${v.toFixed(3)}" style="width:68px;font:11px monospace;margin-left:4px">`).join('') + '</div>';
                const K = KIND_INFO[h.kind];
                box.innerHTML = `<b>${side} ${name}</b>`
                    + (K.move ? row('move xyz', K.move, T[K.move], 0.005) : '')
                    + (h.kind === 'hand' ? row('turn xyz', 'rot', T.rot, 0.05) : '')
                    + (h.kind === 'bone' ? row('turn xyz', 'fingers', T.fingers[h.index], 0.05) : '');
            }
        }
        P.querySelector('[data-k=json]').value = tweakJSON();
    }
}

function isShown(o) {
    for (let p = o; p; p = p.parent) if (!p.visible) return false;
    return true;
}

const GEO = { hand: new THREE.SphereGeometry(0.011, 14, 10), joint: new THREE.SphereGeometry(0.0055, 10, 8) };
const mat = (c) => new THREE.MeshBasicMaterial({ color: c, depthTest: false, depthWrite: false, transparent: true, opacity: 0.9, fog: false });
const MAT = { hand: mat(0xffd400), bone: mat(0x33ddff), elbow: mat(0xff9933), shoulder: mat(0xff9933), sel: mat(0xff33cc) };
const _v = new THREE.Vector3(), _t = new THREE.Vector3(), _d = new THREE.Vector3();
const _right = new THREE.Vector3(), _up = new THREE.Vector3(), _axis = new THREE.Vector3(), _axis2 = new THREE.Vector3();
const _m3 = new THREE.Matrix3();
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion(), _qd = new THREE.Quaternion(), _qt = new THREE.Quaternion();
const _e = new THREE.Euler();
