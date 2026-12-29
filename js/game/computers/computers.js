/**
 * js/game/computers/computers.js
 *
 * The computers in the game: puts the lab (models.js) in the world, runs its machines and network (lab.js), draws each
 * screen (desktop.js) onto its monitor, and sits you down at one: E at a desk leans the camera in until the monitor fills
 * the view, the mouse is the computer's mouse and the keyboard its keyboard, until Esc. No part of it is an overlay.
 *
 *   const pcs = new Computers({ scene, x, z, insert, audio, clock, lowSpec, send, isOwner, online })
 *   pcs.prompt(pos, look), pcs.use(station), pcs.leave(), pcs.using
 *   pcs.key(event) (true: taken, 'paste': let the browser send its paste event, then pcs.paste(text)), pcs.move / press / release / wheel; pcs.step(dt); pcs.render(dt, camera); pcs.view(camera)
 *   pcs.net(msg): a message from another player (kinds pc, pcSum, pcSit, pcNeed, pcCopy)
 */
import * as THREE from 'three';
import { Lab } from './lab.js';
import { Desk, W, H } from './desktop.js';
import { LabModel, SCREEN } from './models.js';
import { Web } from './web.js';
import { APPS } from './apps.js';

const SAVE = 'kajsim.computers', PART = 9000;
const FOV = 40;
const _eye = new THREE.Vector3(), _at = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _up = new THREE.Vector3(0, 1, 0);

export class Computers {
    constructor(o) {
        this.o = Object.assign({ audio: () => null, clock: () => '', send: () => {}, isOwner: () => true, online: () => false, lowSpec: false }, o);
        this.lab = new Lab();
        this.lab.who = Math.random().toString(36).slice(2, 7);
        this.model = new LabModel(this.lab);
        this.lab.pulses = this.model.pulses;
        this.model.group.position.set(o.x, 0, o.z);
        this.model.group.updateMatrixWorld(true);
        o.scene.add(this.model.group);
        if (o.insert) this.model.boxes.forEach((b, i) => o.insert(`computer_${i}`, new THREE.Box3(new THREE.Vector3(o.x + b[0], b[1], o.z + b[2]), new THREE.Vector3(o.x + b[3], b[4], o.z + b[5]))));
        this.using = null;
        this.blend = 0;
        this.taken = new Map();              // player id -> machine id
        this.stats = { draws: 0, ms: 0 };
        this._lens = null;
        this._saveT = 5; this._saved = -1;
        this._sumT = 8; this._off = 0; this._peer = false; this._copy = null;
        this._turn = 0;

        this.lab.net.onHop = (l, from, kind) => { this.model.hop(l, from, kind); this.lab.pulses = this.model.pulses; };
        this.lab.onAct = (a) => { if (this.o.online()) this.o.send({ type: 'rel', kind: 'pc', a }); };
        try { if (!this.o.fresh) { const s = localStorage.getItem(SAVE); if (s) this.lab.load(JSON.parse(s)); } } catch (e) { /* (nothing kept) */ }
        this.web = new Web({
            scale: this.o.lowSpec ? 1 : 1.5,
            changed: () => { for (const st of this.model.stations) if (st === this.using || st === this._from) st.desk.dirty = true; },
            notice: (title, text) => { const st = this.using || this._from; if (st) st.desk.notice(title, text); }
        });
        for (const st of this.model.stations) {
            st.desk = new Desk(this.lab, st.m, { sound: (n) => this._sound(n, st), clock: this.o.clock, web: this.web });
            // each has a small picture of its own; the one you use gets the big shared one
            st.small = this._canvas(0.4, true);
            st.screen.material.map = st.small.tex;
        }
        this.big = this._canvas(this.o.lowSpec ? 1 : 1.5, false);
        this.lab.onEvent = (kind, d, m) => { const st = this.station(m.id); if (st) st.desk.event(kind, d); };
        for (const st of this.model.stations) this._draw(st, st.small);
    }

    _canvas(scale, mips) {
        const c = document.createElement('canvas');
        c.width = Math.round(W * scale); c.height = Math.round(H * scale);
        // (kept in ordinary memory: it goes up as a texture each time it changes, and reading it back off the GPU stalls)
        const ctx = c.getContext('2d', { alpha: false, willReadFrequently: true }), tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.generateMipmaps = mips;
        tex.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
        tex.anisotropy = mips ? 4 : 1;
        return { c, ctx, tex, scale };
    }
    _draw(st, to) {
        const t0 = performance.now();
        st.desk.draw(to.ctx, to.scale);
        to.tex.needsUpdate = true;
        this.stats.draws++; this.stats.ms = performance.now() - t0;
    }
    station(id) { return this.model.stations.find((s) => s.m.id === id) || null; }

    // ---- sitting down ----------------------------------------------------------------------------------------------------
    /** Where you stand to use a station (world x, z). */
    seat(st, back = 0.62) { return { x: this.o.x + st.x + Math.sin(st.yaw) * back, z: this.o.z + st.z + Math.cos(st.yaw) * back }; }
    /** The computer you're at and looking towards: { st, text }, or null. */
    prompt(pos, look) {
        if (this.using) return null;
        let best = null, d0 = 1.5;
        for (const st of this.model.stations) {
            const s = this.seat(st), d = Math.hypot(s.x - pos.x, s.z - pos.z);
            if (d > d0) continue;
            const tx = this.o.x + st.x - pos.x, tz = this.o.z + st.z - pos.z, l = Math.hypot(tx, tz) || 1;
            if ((tx * look.x + tz * look.z) / l < 0.5) continue;
            d0 = d; best = st;
        }
        if (!best) return null;
        const who = [...this.taken.values()].includes(best.m.id);
        return { st: best, taken: who, text: who ? `${best.m.name} (someone's using it)` : best.m.state === 'off' ? `Switch on ${best.m.name}` : `Use ${best.m.name}` };
    }
    use(st) {
        if (this.using) this.leave();
        if (st.m.state === 'off') this.lab.act({ m: st.m.id, op: 'power' });
        this.using = st;
        st.desk.used = true;
        st.desk.dirty = true;
        st.screen.add(this.model.cursor);
        this._draw(st, this.big);
        st.screen.material.map = this.big.tex;
        if (this.o.online()) this.o.send({ type: 'rel', kind: 'pcSit', m: st.m.id });
    }
    leave() {
        const st = this.using;
        if (!st) return;
        st.desk.release();
        st.desk.mods = 0;
        st.desk.used = false;
        this._draw(st, st.small);
        st.screen.material.map = st.small.tex;
        this.using = null;
        this.model.cursor.visible = false;
        this._from = st;
        if (this.o.online()) this.o.send({ type: 'rel', kind: 'pcSit', m: null });
    }

    // ---- the mouse and keyboard ----------------------------------------------------------------------------------------------
    move(dx, dy) { const k = 0.9 * (this.o.sense ? this.o.sense() : 1); this.using.desk.move(dx * k, dy * k); }
    press(button) { if (button < 2) this.using.desk.press(button); }
    release() { if (this.using) this.using.desk.release(); }
    wheel(d) { this.using.desk.wheel(d); }
    /** A key pressed while you're at one: everything but the browser's own (F keys, Alt, Ctrl+R...) is typed there. */
    key(e) {
        if (!this.using) return false;
        // (the web browser takes those as well, bar the ones that are the real browser's: F11, F12)
        const desk = this.using.desk, raw = desk.raw, gr = !!(e.getModifierState && e.getModifierState('AltGraph'));
        if (e.metaKey || (raw ? /^F1\d$/.test(e.key) || (e.altKey && e.key === 'Tab') : (e.altKey && !gr) || /^F\d+$/.test(e.key))) return false;
        if (e.key === 'Escape') { this.leave(); return true; }
        const ctrl = e.ctrlKey && !gr, k = ctrl ? e.key.toLowerCase() : e.key;
        desk.mods = (e.altKey && !gr ? 1 : 0) | (ctrl ? 2 : 0) | (e.shiftKey ? 8 : 0);
        if (ctrl && k === 'v') return 'paste';
        if (raw) {
            if (!/^(Control|Shift|Alt|AltGraph)$/.test(k)) this.model.press(this.using, k);
            desk.key({ key: k, code: e.code, vk: e.keyCode, ctrl, alt: e.altKey && !gr, shift: e.shiftKey, repeat: e.repeat });
            return true;
        }
        if (ctrl && !/^[aceluls]$/.test(k)) return false;
        if (k.length > 1 && !/^(Enter|Tab|Backspace|Delete|Home|End|Arrow)/.test(k)) return true;
        this.model.press(this.using, k);
        this.using.desk.key({ key: k, ctrl });
        return true;
    }

    keyUp(e) {
        if (!this.using) return;
        const desk = this.using.desk;
        desk.mods = (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.shiftKey ? 8 : 0);
        if (desk.raw) desk.key({ up: true, key: e.key, code: e.code, vk: e.keyCode, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey });
    }
    paste(text) { if (this.using && text) this.using.desk.paste(String(text)); }

    /** The web page you can see: the browser window in front, on the computer you're at or have just got up from. */
    _web(camera) {
        const W = this.web, st = this.using || this._from;
        W.flush();
        if (!W.pages.size) return;
        let p = null;
        if (st && st.m.up) for (let i = st.desk.windows.length - 1; i >= 0 && !p; i--) { const w = st.desk.windows[i], A = APPS[w.app]; if (!w.min && A.page) p = A.page(w); }
        // (left playing while you're about the room; out of earshot it waits for you)
        const far = !this.using && (!st || !camera || Math.hypot(camera.position.x - this.o.x - st.x, camera.position.z - this.o.z - st.z) > 9);
        W.slow = !this.using;
        W.show(far ? null : p);
        for (const q of W.pages.values()) if (!!q.quiet !== far) { q.quiet = far; W.tell(q, 'quiet', { on: far }); }
    }

    // ---- each step, each frame -------------------------------------------------------------------------------------------------
    step(dt) {
        const lab = this.lab, online = this.o.online();
        lab.master = !online || this.o.isOwner();
        lab.step(dt);
        for (const st of this.model.stations) st.desk.step(dt);
        // joined, or no longer the one who runs the region: what the owner has is what counts
        const peer = online && !lab.master;
        if (peer && !this._peer) this.o.send({ type: 'cmd', kind: 'pcNeed' });
        this._peer = peer;
        if (online && lab.master && (this._sumT -= dt) <= 0) { this._sumT = 8; this.o.send({ type: 'rel', kind: 'pcSum', s: lab.sum() }); }
        if (!online) this.taken.clear();
        if (!online && (this._saveT -= dt) <= 0) {
            this._saveT = 5;
            const r = lab.rev;
            if (r !== this._saved) { this._saved = r; try { localStorage.setItem(SAVE, JSON.stringify(lab.save())); } catch (e) { /* (full, or not allowed) */ } }
        }
    }
    render(dt, camera) {
        this.model.update(dt);
        this.lab.pulses = this.model.pulses;
        this._web(camera);
        this.blend = Math.max(0, Math.min(1, this.blend + (this.using ? dt : -dt) / 0.45));
        const u = this.using;
        if (u) {
            const M = u.desk.mouse, c = this.model.cursor;
            if (u.desk.wants()) this._draw(u, this.big);
            c.visible = u.m.up;
            const P = this.model.point(u.desk.pointer());
            c.position.set((M.x / W - 0.5) * SCREEN.w + P.x, (0.5 - M.y / H) * SCREEN.h + P.y, 0.001);
            u.mouse.position.set(0.27 + (M.x / W - 0.5) * 0.09, u.mouse.position.y, 0.17 + (M.y / H - 0.5) * 0.06);
        }
        // the others: one a frame at the most, twice a second, only near enough to make anything out
        const L = this.model.stations, st = L[this._turn = (this._turn + 1) % L.length];
        if (st !== u && camera) {
            const d = Math.hypot(camera.position.x - this.o.x - st.x, camera.position.z - this.o.z - st.z);
            if (d < 25 && st.desk.t - st.desk._drawn > (d < 6 ? 0.25 : 1) && st.desk.wants()) this._draw(st, st.small);
        }
        this._hum(camera);
    }
    /** Over the game's camera, after it: leaning in to the screen. */
    view(camera) {
        const k = this.blend * this.blend * (3 - 2 * this.blend), st = this.using || this._from;
        if (k <= 0 || !st) { if (this._lens) { camera.near = this._lens.near; camera.fov = this._lens.fov; camera.updateProjectionMatrix(); this._lens = null; } return; }
        if (!this._lens) this._lens = { near: camera.near, fov: camera.fov };
        camera.near = this._lens.near + (0.05 - this._lens.near) * k;
        camera.fov = this._lens.fov + (FOV - this._lens.fov) * k;
        camera.updateProjectionMatrix();
        // straight in front, as far off as it takes to fit (its height, or its width in a narrow window)
        const t = Math.tan(FOV * Math.PI / 360), far = Math.max(SCREEN.h / 2 / t, SCREEN.w / 2 / (t * camera.aspect)) * 1.09;
        st.screen.updateWorldMatrix(true, false);
        _at.setFromMatrixPosition(st.screen.matrixWorld);
        _eye.set(0, 0, far).applyMatrix4(st.screen.matrixWorld);
        _q.setFromRotationMatrix(_m.lookAt(_eye, _at, _up));
        camera.position.lerp(_eye, k);
        camera.quaternion.slerp(_q, k);
        camera.updateMatrixWorld();
    }

    // ---- sounds: small ones, made here -------------------------------------------------------------------------------------------
    _sound(name, st) {
        const ctx = this.o.audio();
        if (!ctx || ctx.state !== 'running') return;
        const near = this.using === st ? 1 : this._near && this._near.st === st ? Math.max(0, 1 - this._near.d / 8) * 0.6 : 0;
        if (near <= 0 || ((name === 'click' || name === 'key') && this.using !== st)) return;
        const t = ctx.currentTime, tone = (f, at, len, v, type = 'sine') => {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = type; o.frequency.value = f;
            g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(v * near, t + at + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + at + len);
            o.connect(g).connect(ctx.destination); o.start(t + at); o.stop(t + at + len + 0.02);
        };
        if (name === 'click' || name === 'key') {
            const b = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
            b.buffer = this._noise(ctx);
            f.type = 'bandpass'; f.frequency.value = name === 'key' ? 1700 + Math.random() * 900 : 3200; f.Q.value = 1.4;
            g.gain.setValueAtTime(name === 'key' ? 0.22 : 0.13, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
            b.connect(f).connect(g).connect(ctx.destination); b.start(t, Math.random() * 1.5, 0.06);
        } else if (name === 'ding') { tone(880, 0, 0.35, 0.09); tone(1318, 0.09, 0.5, 0.08); }
        else if (name === 'warn') { tone(330, 0, 0.18, 0.1, 'triangle'); tone(262, 0.17, 0.3, 0.1, 'triangle'); }
        else if (name === 'pop') tone(620, 0, 0.09, 0.05, 'square');
        else if (name === 'start') [392, 523, 659, 784].forEach((f, i) => tone(f, i * 0.12, 0.8, 0.06));
    }
    _noise(ctx) {
        if (this._nb) return this._nb;
        const b = this._nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        return b;
    }
    /** The nearest machine's fan. */
    _hum(camera) {
        let best = null;
        if (camera) for (const st of this.model.stations) { const d = Math.hypot(camera.position.x - this.o.x - st.x, camera.position.z - this.o.z - st.z); if (!best || d < best.d) best = { st, d }; }
        this._near = best;
        const ctx = this.o.audio();
        if (!ctx || ctx.state !== 'running' || !best) return;
        if (!this._fan) {
            if (best.d > 8) return;
            const b = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
            b.buffer = this._noise(ctx); b.loop = true; f.type = 'bandpass'; f.Q.value = 0.7; g.gain.value = 0;
            b.connect(f).connect(g).connect(ctx.destination); b.start();
            this._fan = { f, g };
        }
        const m = best.st.m, on = m.state === 'off' || m.state === 'crash' ? 0 : 1, near = Math.max(0, 1 - best.d / 8);
        this._fan.g.gain.setTargetAtTime(this.o.quiet && this.o.quiet() ? 0 : on * near * near * (0.012 + m.cpu * 0.0007), ctx.currentTime, 0.2);
        this._fan.f.frequency.setTargetAtTime(230 + m.cpu * 5, ctx.currentTime, 0.5);
    }

    // ---- other players -----------------------------------------------------------------------------------------------------------
    net(msg) {
        const lab = this.lab;
        if (msg.kind === 'pc') {
            if (!lab.act(msg.a, true)) return;
            const st = msg.a.m && this.station(msg.a.m);
            if (st && msg.a.line !== undefined && /^t-/.test(msg.a.sh || '')) st.desk.mirror(msg.a.sh);
        } else if (msg.kind === 'pcSit') {
            if (msg.m) this.taken.set(msg.from, String(msg.m)); else this.taken.delete(msg.from);
        } else if (msg.kind === 'pcSum') {
            // (things on their way make them differ for a moment: only a difference that stays is one)
            this._off = this._peer && msg.s !== lab.sum() ? this._off + 1 : 0;
            if (this._off >= 2) { this._off = 0; this.o.send({ type: 'cmd', kind: 'pcNeed' }); }
        } else if (msg.kind === 'pcNeed') {
            if (!this.o.isOwner()) return;
            const s = JSON.stringify(lab.save()), n = Math.ceil(s.length / PART), id = Math.random();
            for (let i = 0; i < n; i++) this.o.send({ type: 'direct', to: msg.from, kind: 'pcCopy', id, i, n, s: s.slice(i * PART, (i + 1) * PART) });
            if (this.using) this.o.send({ type: 'rel', kind: 'pcSit', m: this.using.m.id });
        } else if (msg.kind === 'pcCopy') {
            if (!this._peer) return;
            if (!this._copy || this._copy.id !== msg.id) this._copy = { id: msg.id, parts: [], got: 0 };
            const c = this._copy;
            if (typeof msg.s !== 'string' || c.parts[msg.i] !== undefined) return;
            c.parts[msg.i] = msg.s; c.got++;
            if (c.got === msg.n) { this._copy = null; try { lab.load(JSON.parse(c.parts.join(''))); } catch (e) { console.warn('[Computers] bad copy:', e); } }
        }
    }
    /** Players who are still about (ids): whoever's gone has got up. */
    present(ids) { for (const id of [...this.taken.keys()]) if (!ids.has(id)) this.taken.delete(id); }
}
