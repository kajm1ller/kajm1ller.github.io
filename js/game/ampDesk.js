/**
 * js/game/ampDesk.js
 *
 * Setting the amp and the pedals by hand, in the room (E at the amp): you crouch in front of the combo, and the
 * crosshair is your hand. Whatever it's on lifts a little and gets a small tag with its name and setting:
 *  - the amp's knobs (gain, bass, mid, treble, presence, reverb, master): scroll, or hold click and drag up / down; the
 *    channel knob clicks round clean / crunch / lead / metal
 *  - the pilot light: click to switch the amp on / off; the input jack: click to plug the guitar in / pull it out
 *  - the grille: scroll through the cabinets; the logo plate: scroll through the presets, click to load one
 *  - look down to the pedal board: each pedal's knobs turn the same way, a click on its footswitch (or body) stomps it
 *    (the looper's: record / play / overdub)
 * F opens the full panel (the mic and the rest); E, Esc or right click stands back up. No DOM but the tag's canvas.
 *
 *   const desk = new AmpDesk(scene); desk.enter({ room, settings, act }) ...
 *   each frame: desk.update(dt, camera) (what's pointed at), desk.view(camera) after the game's camera (the lean in)
 */
import * as THREE from 'three';

const LOOK_YAW = 0.75, LOOK_PITCH = [-1.05, 0.35];   // how far you can look round from the panel (rad)
const MOUSE = 0.0022;                                 // rad of look per pixel
const DRAG = 1 / 170;                                 // of a knob's turn per pixel dragged
const AMP_LABELS = { channel: 'Channel', gain: 'Gain', bass: 'Bass', mid: 'Middle', treble: 'Treble', presence: 'Presence', reverb: 'Reverb', master: 'Master' };

export class AmpDesk {
    constructor(scene) {
        this.active = null;
        this.blend = 0;
        this.yaw = 0; this.pitch = 0;
        this.hover = null;
        this.drag = null;
        this._ray = new THREE.Raycaster();
        this._ray.far = 2.5;
        const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
        if (c) { c.width = 320; c.height = 96; }
        this._tagCanvas = c;
        this._tagTex = c ? new THREE.CanvasTexture(c) : null;
        if (this._tagTex) this._tagTex.colorSpace = THREE.SRGBColorSpace;
        this.tag = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.03), new THREE.MeshBasicMaterial({ map: this._tagTex, transparent: true, depthTest: false, depthWrite: false }));
        this.tag.name = 'amp_desk_tag';
        this.tag.renderOrder = 20;
        this.tag.visible = false;
        scene.add(this.tag);
        this._tagText = '';
        this._lens = null;
        this._hitAt = new THREE.Vector3();
    }

    /**
     * Crouch at the amp. `o`: { room (game.html's instrument corner: amp, board, sp), settings: () => rig.s,
     * act(kind, ...) } where act is called with ('amp', patch), ('pedal', id, patch), ('power'), ('plug'),
     * ('stomp', id), ('preset', name), ('cab', name), ('panel'); `presets` / `cabs`: their names in order.
     */
    enter(o) {
        this.active = o;
        this.yaw = 0; this.pitch = -0.12;
        this.hover = null; this.drag = null;
        const amp = o.room.amp, A = amp.group;
        A.updateMatrixWorld(true);
        // where you are: kneeling 0.8 m out in front of the panel, eyes a little over it
        const s = A.scale.x || 1;
        this._eye = A.localToWorld(new THREE.Vector3(0, 0, 0.13 + 0.56 / s));
        this._eye.y = A.getWorldPosition(new THREE.Vector3()).y + 0.48 * s * 0.87 + 0.2;
        this._at = A.localToWorld(new THREE.Vector3(0, 0.48 * 0.87, 0.13));
        this._base = new THREE.Vector3().subVectors(this._at, this._eye).normalize();
        // what can be pointed at
        const T = this._targets = [];
        for (const [k, g] of Object.entries(amp.knobs)) T.push({ obj: g, kind: k === 'channel' ? 'channel' : 'ampKnob', key: k });
        if (amp.pilot) T.push({ obj: amp.pilot, kind: 'power' });
        if (amp.parts) {
            T.push({ obj: amp.parts.jack, kind: 'plug' });
            T.push({ obj: amp.parts.grille, kind: 'cab' });
            T.push({ obj: amp.parts.logo, kind: 'preset' });
        }
        const B = o.room.board;
        if (B && B.knobs) {
            for (const k of B.knobs) T.push({ obj: k.mesh, kind: 'pedalKnob', pedal: k.pedal, key: k.key });
            for (const sw of B.switches) { T.push({ obj: sw.mesh, kind: 'stomp', pedal: sw.pedal }); T.push({ obj: sw.body, kind: 'stomp', pedal: sw.pedal }); }
        }
        this._meshes = [];
        for (const t of T) t.obj.traverse((m) => { if (m.isMesh) { m.userData._desk = t; this._meshes.push(m); } });
        this._presetAt = 0;
        this._sync();
    }

    leave() {
        if (!this.active) return;
        this._unlift();
        this.active = null;
        this.hover = null; this.drag = null;
        this.tag.visible = false;
    }

    /** Mouse movement (pointer locked): looks round, or turns the knob being dragged. */
    mouse(dx, dy) {
        if (!this.active) return;
        if (this.drag) { this._turn(this.drag, -dy * DRAG); return; }
        this.yaw = Math.max(-LOOK_YAW, Math.min(LOOK_YAW, this.yaw - dx * MOUSE));
        this.pitch = Math.max(LOOK_PITCH[0], Math.min(LOOK_PITCH[1], this.pitch - dy * MOUSE));
    }

    /** Left button down: a knob to drag, else whatever the thing does when clicked. */
    press() {
        const h = this.hover;
        if (!this.active || !h) return false;
        if (h.kind === 'ampKnob' || h.kind === 'pedalKnob') { this.drag = h; return true; }
        const o = this.active;
        if (h.kind === 'channel') { const CH = ['clean', 'crunch', 'lead', 'metal']; o.act('amp', { channel: CH[(CH.indexOf(o.settings().amp.channel) + 1) % 4] }); }
        else if (h.kind === 'power') o.act('power');
        else if (h.kind === 'plug') o.act('plug');
        else if (h.kind === 'stomp') o.act('stomp', h.pedal);
        else if (h.kind === 'preset') o.act('preset', (o.presets || [])[this._presetAt]);
        else if (h.kind === 'cab') this.wheel(1);
        this._sync();
        this._tagText = '';
        return true;
    }
    release() { this.drag = null; }

    /** The scroll wheel on what's pointed at. */
    wheel(deltaY) {
        const h = this.hover, o = this.active;
        if (!o || !h) return false;
        const dir = deltaY > 0 ? -1 : 1;
        if (h.kind === 'ampKnob' || h.kind === 'pedalKnob') this._turn(h, dir * 0.05);
        else if (h.kind === 'channel') { const CH = ['clean', 'crunch', 'lead', 'metal']; o.act('amp', { channel: CH[Math.max(0, Math.min(3, CH.indexOf(o.settings().amp.channel) + dir))] }); }
        else if (h.kind === 'cab') { const L = o.cabs || []; if (L.length) o.act('cab', L[(L.indexOf(o.settings().amp.cab) + (dir > 0 ? 1 : L.length - 1)) % L.length]); }
        else if (h.kind === 'preset') { const L = o.presets || []; if (L.length) this._presetAt = (this._presetAt + (dir > 0 ? 1 : L.length - 1)) % L.length; }
        this._sync();
        this._tagText = '';
        return true;
    }

    _turn(h, by) {
        const o = this.active, s = o.settings();
        if (h.kind === 'ampKnob') o.act('amp', { [h.key]: clamp01(s.amp[h.key] + by) });
        else if (h.kind === 'pedalKnob') { const p = s.pedals[h.pedal]; o.act('pedal', h.pedal, { k: { [h.key]: clamp01(((p && p.k) ? p.k[h.key] : 0.5) + by) } }); }
        this._sync();
        this._tagText = '';
    }

    /** The models turned to the settings. */
    _sync() {
        const o = this.active;
        if (!o) return;
        const s = o.settings();
        o.room.amp.setKnobs(s.amp);
        if (o.room.board && o.room.board.setKnobs) o.room.board.setKnobs(s.pedals);
    }

    /** What the tag says for target h. */
    _text(h) {
        const s = this.active.settings(), num = (v) => (v * 10).toFixed(1);
        switch (h.kind) {
            case 'ampKnob': return `${AMP_LABELS[h.key] || h.key}  ${num(s.amp[h.key])}`;
            case 'channel': return `Channel: ${s.amp.channel}`;
            case 'power': return s.amp.on ? 'On  (click: off)' : 'Off  (click: on)';
            case 'plug': return this.active.plugged() ? 'Input: plugged in' : 'Input: plug in';
            case 'cab': return `Cab: ${s.amp.cab}`;
            case 'preset': return `Preset: ${(this.active.presets || [])[this._presetAt] || '-'}  (click)`;
            case 'pedalKnob': { const p = s.pedals[h.pedal], P = (this.active.pedalDefs || []).find((d) => d.id === h.pedal), K = P && P.knobs.find((k) => k[0] === h.key); return `${P ? P.name : h.pedal} ${K ? K[1] : h.key}  ${num(p && p.k ? p.k[h.key] : 0.5)}`; }
            case 'stomp': { const p = s.pedals[h.pedal], P = (this.active.pedalDefs || []).find((d) => d.id === h.pedal); return `${P ? P.name : h.pedal}: ${p && p.on ? 'on' : 'off'}`; }
        }
        return '';
    }

    _paintTag(text) {
        if (!this._tagCanvas || text === this._tagText) return;
        this._tagText = text;
        const g = this._tagCanvas.getContext('2d'), W = 320, H = 96;
        g.clearRect(0, 0, W, H);
        g.font = '700 34px system-ui,sans-serif';
        const w = Math.min(W - 4, g.measureText(text).width + 36);
        g.fillStyle = 'rgba(14,12,10,0.86)';
        g.beginPath(); g.roundRect((W - w) / 2, 14, w, 64, 14); g.fill();
        g.strokeStyle = '#d9b47a'; g.lineWidth = 2; g.stroke();
        g.fillStyle = '#f3ead8'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(text, W / 2, 47);
        this._tagTex.needsUpdate = true;
    }

    _unlift() {
        const h = this._lifted;
        if (h) { h.obj.scale.copy(h.s0); this._lifted = null; }
    }

    /** Each frame: what the crosshair's on (unless a knob's being dragged), its tag. */
    update(dt, camera) {
        const o = this.active;
        this.blend = Math.max(0, Math.min(1, this.blend + (o ? dt : -dt) * 3.2));
        if (!o) return;
        if (!this.drag && this.blend > 0.6) {
            this._ray.setFromCamera({ x: 0, y: 0 }, camera);
            const hit = this._ray.intersectObjects(this._meshes, false)[0];
            const h = hit ? hit.object.userData._desk : null;
            if (hit) this._hitAt.copy(hit.point);
            if (h !== this.hover) {
                this._unlift();
                this.hover = h;
                if (h && h.kind !== 'cab' && h.kind !== 'preset' && h.kind !== 'stomp') { this._lifted = { obj: h.obj, s0: h.obj.scale.clone() }; h.obj.scale.multiplyScalar(1.18); }
                this._tagText = '';
            }
        }
        const h = this.hover;
        this.tag.visible = !!h;
        if (!h) return;
        this._paintTag(this._text(h));
        // the tag just above the thing, towards you
        const big = h.kind === 'cab' || h.kind === 'preset';
        const p = big ? _p.copy(this._hitAt) : h.obj.getWorldPosition(_p);   // (on a big thing: where you're pointing)
        if (big) { _q.copy(camera.position).sub(p).normalize(); p.addScaledVector(_q, 0.05); }
        p.y += big ? 0.035 : h.kind === 'stomp' || h.kind === 'pedalKnob' ? 0.045 : 0.035;
        this.tag.position.copy(p);
        this.tag.quaternion.copy(camera.quaternion);
        const d = camera.position.distanceTo(p);
        this.tag.scale.setScalar(Math.max(0.8, d / 0.4));
        this.tag.updateMatrix(); this.tag.updateMatrixWorld();
        for (const t of [h.obj]) { t.updateMatrix(); t.updateMatrixWorld(true); }
    }

    /** After the game's camera: lean in to the amp (eased), looking where the mouse has turned you. */
    view(camera) {
        const k = this.blend * this.blend * (3 - 2 * this.blend);
        if (k <= 0) {
            if (this._lens) { camera.near = this._lens.near; camera.fov = this._lens.fov; camera.updateProjectionMatrix(); this._lens = null; }
            return;
        }
        if (!this._eye) return;
        if (!this._lens) this._lens = { near: camera.near, fov: camera.fov };
        camera.near = this._lens.near + (0.03 - this._lens.near) * k;
        camera.fov = this._lens.fov + (58 - this._lens.fov) * k;
        camera.updateProjectionMatrix();
        // the panel straight ahead, turned by yaw / pitch
        const b = this._base, by = Math.atan2(b.x, b.z), bp = Math.asin(Math.max(-1, Math.min(1, b.y)));
        const yaw = by + this.yaw, pitch = bp + this.pitch;
        _look.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).add(this._eye);
        _fwd.copy(camera.position).add(_dir.set(0, 0, -1).applyQuaternion(camera.quaternion));
        camera.position.lerp(this._eye, k);
        _fwd.lerp(_look, k);
        camera.up.set(0, 1, 0);
        camera.lookAt(_fwd);
        camera.updateMatrixWorld();
    }
}
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const _p = new THREE.Vector3(), _q = new THREE.Vector3(), _look = new THREE.Vector3(), _fwd = new THREE.Vector3(), _dir = new THREE.Vector3();
