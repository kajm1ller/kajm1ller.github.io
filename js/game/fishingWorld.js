/**
 * js/game/fishingWorld.js
 *
 * What fishing shows in the world in place of a HUD (fishing.js drives it):
 *  - the strike: rings spreading on the water round the float as it goes under, fast and bright while there's time to
 *    strike, fading as the chance goes (they're the reaction window: `strike(pos, k)`)
 *  - the fish in the fight: its dark shape just under the surface where it is, turned the way it's going, fainter as it
 *    dives (`fight(...)`); fishing.js trails ripples behind it on a run and boils the water on a surge
 *  - the line's tension: the line goes from a slack grey to a taut white and quivers, and sings (a thin hum through the
 *    reel, rising in pitch and loudness with the strain, harsh past breaking point): `quiver`, `lineColor`
 *  - a landed fish: a paper tag on a string beside it (its name, rarity, length, weight, what it fetches, and how big it
 *    is for its kind) and a tape measure hanging by it, to scale, clipped at its length (`showCatch`, `catchFrame`,
 *    `endCatch`; in place of a card on the screen)
 * No DOM. Its meshes stay in the scene far below the world while unused (so the load's compile covers them).
 */
import * as THREE from 'three';
import { RARITIES } from './fishSpecies.js';

const PARK_Y = -5000;
const TAPE_M = 3.05;            // the tape's canvas: 0 .. 120 in (3.05 m), top to bottom
const TAG_W = 0.15, TAG_H = 0.21;

/** The tape measure's face: yellow, inch ticks and numbers down the left, cm ticks down the right. */
function tapeTexture() {
    const W = 64, H = 4096, ppm = H / TAPE_M;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#f2c81e'; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, 0, 3, H); g.fillRect(W - 3, 0, 3, H);
    g.fillStyle = '#16120a';
    for (let q = 0; q <= 120 * 8; q++) {                     // eighths of an inch
        const y = q / 8 * 0.0254 * ppm, inch = q % 8 === 0, half = q % 4 === 0;
        g.fillRect(3, y - (inch ? 1.5 : 0.6), inch ? 22 : half ? 14 : 8, inch ? 3 : 1.2);
        if (inch && q) { g.font = 'bold 15px system-ui,sans-serif'; g.textAlign = 'left'; g.fillText(String(q / 8), 27, y + 5); }
    }
    g.fillStyle = '#b3261e';
    for (let mm = 0; mm <= TAPE_M * 1000; mm += 10) {       // cm on the right, red every 10
        const y = mm / 1000 * ppm, ten = mm % 100 === 0;
        g.fillRect(W - 3 - (ten ? 12 : 6), y - 0.6, ten ? 12 : 6, 1.2);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}

const lbs = (kg) => (kg * 2.20462).toFixed(kg < 0.5 ? 2 : 1);
const inches = (cm) => (cm / 2.54).toFixed(1);

/** The tag's face for a catch: `d` as fishing.js has it ({ sp, roll, isNew, isRecord, best, perfect }). */
export function paintCatchTag(g, d, W = 300, H = 420) {
    const { sp, roll } = d, rar = RARITIES[sp.tier] || RARITIES[0];
    g.clearRect(0, 0, W, H);
    // the card: manila with a clipped top corners, a punched hole with its ring
    g.fillStyle = '#e8d6a4';
    g.beginPath();
    g.moveTo(40, 0); g.lineTo(W - 40, 0); g.lineTo(W, 40); g.lineTo(W, H); g.lineTo(0, H); g.lineTo(0, 40); g.closePath();
    g.fill();
    g.fillStyle = 'rgba(120,90,40,0.10)';
    for (let i = 0; i < 160; i++) g.fillRect((i * 97) % W, (i * 61) % H, 2, 2);   // (the paper's fibres)
    g.fillStyle = rar.color; g.fillRect(0, 74, W, 34);
    g.fillStyle = '#d7c08a'; g.beginPath(); g.arc(W / 2, 32, 17, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(W / 2, 32, 9, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#10161c'; g.textAlign = 'center';
    g.font = '800 17px system-ui,sans-serif';
    g.fillText(`${rar.name.toUpperCase()}  ·  #${sp.id + 1}`, W / 2, 97);
    // the name, wrapped
    g.fillStyle = '#1d1a14';
    g.font = '800 27px system-ui,sans-serif';
    const words = String(sp.name).split(' '), rows = [];
    let row = '';
    for (const w of words) { const t = row ? row + ' ' + w : w; if (g.measureText(t).width > W - 30 && row) { rows.push(row); row = w; } else row = t; }
    rows.push(row);
    let y = 140;
    for (const r of rows.slice(0, 2)) { g.fillText(r, W / 2, y); y += 30; }
    g.font = '600 15px system-ui,sans-serif'; g.fillStyle = '#5b5141';
    g.fillText(sp.familyName || '', W / 2, y - 4); y += 22;
    // badges
    const tags = [d.isNew && ['NEW SPECIES', '#ffb02e'], d.isRecord && ['PERSONAL BEST', '#4aa3ff'], d.perfect && ['CLEAN STRIKE', '#5fd068']].filter(Boolean);
    if (tags.length) {
        g.font = '800 13px system-ui,sans-serif';
        const ws = tags.map(([t]) => g.measureText(t).width + 16), tot = ws.reduce((a, b) => a + b, 0) + (tags.length - 1) * 6;
        let x = (W - tot) / 2;
        tags.forEach(([t, col], i) => { g.fillStyle = col; g.fillRect(x, y - 15, ws[i], 22); g.fillStyle = '#10161c'; g.fillText(t, x + ws[i] / 2, y + 1); x += ws[i] + 6; });
        y += 26;
    }
    // length / weight / value, as written in pen
    g.textAlign = 'left';
    const line = (k, v, sub) => {
        g.fillStyle = '#5b5141'; g.font = '600 15px system-ui,sans-serif'; g.fillText(k, 20, y);
        g.fillStyle = '#1c2f6b'; g.font = 'italic 700 24px Georgia,serif'; g.fillText(v, 104, y + 1);
        if (sub) { g.fillStyle = '#5b5141'; g.font = '600 13px system-ui,sans-serif'; g.textAlign = 'right'; g.fillText(sub, W - 18, y); g.textAlign = 'left'; }
        g.fillStyle = 'rgba(60,50,30,0.25)'; g.fillRect(100, y + 7, W - 118, 1);
        y += 36;
    };
    line('Length', `${inches(roll.cm)}"`, `${roll.cm} cm`);
    line('Weight', `${lbs(roll.kg)} lb`, `${roll.kg} kg`);
    line('Worth', `$${roll.value.toFixed(2)}`, 'at market');
    // how big for its kind: a bar from the smallest to the biggest, this one and your best marked
    const span = Math.max(0.1, sp.cm[1] - sp.cm[0]);
    const pct = Math.max(0, Math.min(1, (roll.cm - sp.cm[0]) / span));
    const bx = 20, bw = W - 40, by = y - 6;
    g.fillStyle = 'rgba(60,50,30,0.18)'; g.fillRect(bx, by, bw, 8);
    g.fillStyle = rar.color; g.fillRect(bx, by, bw * pct, 8);
    if (d.best) { const r = Math.max(0, Math.min(1, (d.best.cm - sp.cm[0]) / span)); g.fillStyle = '#4aa3ff'; g.fillRect(bx + bw * r - 1, by - 4, 3, 16); }
    g.fillStyle = '#1d1a14'; g.fillRect(bx + bw * pct - 2, by - 6, 4, 20);
    g.font = '600 12px system-ui,sans-serif'; g.fillStyle = '#5b5141';
    g.fillText(`${inches(sp.cm[0])}"`, bx, by + 24); g.textAlign = 'right'; g.fillText(`${inches(sp.cm[1])}"`, bx + bw, by + 24);
    g.textAlign = 'center'; g.font = '700 13px system-ui,sans-serif'; g.fillStyle = '#1d1a14';
    g.fillText(pct > 0.85 ? 'A giant of its kind' : pct > 0.6 ? 'A big one' : pct > 0.3 ? 'A fair size' : pct > 0.1 ? 'On the small side' : 'A tiddler', W / 2, by + 24);
    // what to do with it, small at the foot
    g.font = '700 13px system-ui,sans-serif'; g.fillStyle = '#5b5141';
    g.fillText('click: keep it  ·  right click: let it go', W / 2, H - 14);
}

function fishShadowTexture() {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(52, 32, 4, 52, 32, 46);
    grad.addColorStop(0, 'rgba(0,0,0,1)'); grad.addColorStop(0.6, 'rgba(0,0,0,0.75)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.beginPath(); g.ellipse(54, 32, 44, 15, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.beginPath(); g.moveTo(96, 32); g.lineTo(124, 16); g.lineTo(118, 32); g.lineTo(124, 48); g.closePath(); g.fill();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

export class FishingWorld {
    /** @param {THREE.Scene} scene @param {() => ?AudioContext} audio */
    constructor(scene, audio) {
        this.audio = audio;
        this.rings = [];
        const ringGeo = new THREE.RingGeometry(0.55, 1, 48).rotateX(-Math.PI / 2);
        for (let i = 0; i < 3; i++) {
            const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xf4fbff, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
            m.name = 'fishing_strike_ring';
            m.position.y = PARK_Y;
            m.renderOrder = 2;
            scene.add(m);
            this.rings.push(m);
        }
        const tex = typeof document !== 'undefined' ? fishShadowTexture() : null;
        this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x06100c, map: tex, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }));
        this.shadow.name = 'fishing_fish_shadow';
        this.shadow.position.y = PARK_Y;
        this.shadow.renderOrder = 1;
        scene.add(this.shadow);
        this._t = 0;
        this._strikeOn = false;
        this._fishOn = false;
        this._last = new THREE.Vector3();
        this._heading = 0;
        this.speed = 0;            // m/s the fish is going (fishing.js trails a wake on it)
        this.quiver = 0;           // m: how far the line shakes across
        this.taut = 0;             // 0 slack .. 1 taut .. >1 past breaking point
        this._hum = null;
        this._scene = scene;
        this._catch = null;
    }

    /** A fish landed: its tag and the tape to hang beside it (`d`: { sp, roll, isNew, isRecord, best, perfect }). */
    showCatch(d) {
        if (typeof document === 'undefined') return;
        this.endCatch();
        if (!this._tagCanvas) {
            this._tagCanvas = document.createElement('canvas');
            this._tagCanvas.width = 300; this._tagCanvas.height = 420;
            this._tagTex = new THREE.CanvasTexture(this._tagCanvas);
            this._tagTex.colorSpace = THREE.SRGBColorSpace;
            this._tagTex.anisotropy = 4;
            this.tag = new THREE.Mesh(new THREE.PlaneGeometry(TAG_W, TAG_H), new THREE.MeshStandardMaterial({ map: this._tagTex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.9 }));
            this.tag.name = 'fishing_catch_tag';
            this._tapeTex = tapeTexture();
            this.tape = new THREE.Mesh(new THREE.PlaneGeometry(0.026, 1), new THREE.MeshStandardMaterial({ map: this._tapeTex, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.2 }));
            this.tape.name = 'fishing_tape';
            this._clip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.01, 0.012), new THREE.MeshStandardMaterial({ color: 0xc0261c, roughness: 0.4 }));
            this._case = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 0.022), new THREE.MeshStandardMaterial({ color: 0x2b2b2e, roughness: 0.6 }));
            this._string = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xd9d2c0 }));
            this._string.frustumCulled = false;
            for (const m of [this.tag, this.tape, this._clip, this._case, this._string]) this._scene.add(m);
        }
        paintCatchTag(this._tagCanvas.getContext('2d'), d);
        this._tagTex.needsUpdate = true;
        // the tape: a strip of it as long as the fish and a hand more, zero at the top by the case
        const L = Math.min(TAPE_M - 0.05, d.roll.cm / 100 + 0.12);
        this._tapeTex.repeat.set(1, L / TAPE_M);
        this._tapeTex.offset.set(0, 1 - L / TAPE_M);
        this.tape.scale.set(1, L, 1);
        this._catch = { L, cm: d.roll.cm, t: 0 };
        for (const m of [this.tag, this.tape, this._clip, this._case, this._string]) m.visible = true;
    }

    /**
     * Each frame while it's held up: `fish` the fish's mesh (facing `cam`, its length `len` m), `hook` where the line
     * comes down to it.
     */
    catchFrame(dt, fish, cam, hook, len) {
        const C = this._catch;
        if (!C) return;
        C.t += dt;
        const p = fish.position;
        const rx = cam.position.z - p.z, rz = -(cam.position.x - p.x), rl = Math.hypot(rx, rz) || 1;
        const ux = rx / rl, uz = rz / rl;                         // your right, across in front of you
        const yaw = Math.atan2(cam.position.x - p.x, cam.position.z - p.z);
        const half = len * 0.45;                                  // (it hangs nose up, a little tilted)
        // the tag swings on its string off the hook, on your right of the fish
        const sw = Math.sin(C.t * 2.1) * 0.08 + Math.sin(C.t * 3.7) * 0.03;
        const ts = 1 + len * 0.8;                                 // (a big fish is held further out: a bigger tag reads the same)
        const side = Math.max(0.12, len * 0.22) + TAG_W * ts / 2;
        const tx = p.x + ux * side, tz = p.z + uz * side, ty = hook.y - 0.03 - TAG_H * ts / 2;
        this.tag.position.set(tx, ty, tz);
        this.tag.scale.setScalar(ts);
        this.tag.rotation.set(0, yaw, sw);
        // the tape hangs down on your left from its case, the fish's top level with its zero; the clip at its length
        const lx = p.x - ux * (Math.max(0.1, len * 0.18) + 0.05), lz = p.z - uz * (Math.max(0.1, len * 0.18) + 0.05);
        const top = p.y + half;
        this._case.position.set(lx, top + 0.022, lz);
        this._case.rotation.set(0, yaw, 0);
        this.tape.position.set(lx, top - C.L / 2, lz);
        this.tape.rotation.set(0, yaw, 0);
        this._clip.position.set(lx, top - C.cm / 100, lz);
        this._clip.rotation.set(0, yaw, 0);
        const sp = this._string.geometry.attributes.position;
        sp.setXYZ(0, hook.x, hook.y, hook.z);
        sp.setXYZ(1, tx, ty + (TAG_H / 2 - 0.022) * ts, tz);   // (to the hole)
        sp.needsUpdate = true;
        for (const m of [this.tag, this.tape, this._clip, this._case, this._string]) { m.updateMatrix(); m.updateMatrixWorld(); }
    }

    endCatch() {
        if (!this._catch) return;
        this._catch = null;
        for (const m of [this.tag, this.tape, this._clip, this._case, this._string]) {
            m.visible = false;
            m.position.y = PARK_Y;
            m.updateMatrix(); m.updateMatrixWorld();
        }
    }

    /** The float's gone under at `pos` (on the surface), `dist` m from you; `k` 1 just bitten .. 0 the chance gone. */
    strike(pos, k, dt, dist = 10) {
        this._strikeOn = true;
        this._t += dt;
        for (let i = 0; i < this.rings.length; i++) {
            const r = this.rings[i], ph = (this._t * 1.6 + i / this.rings.length) % 1;
            // (bigger further out: from the bank they're seen nearly edge on)
            const rad = (0.15 + ph * (1.3 + 0.7 * k)) * Math.max(1, dist / 11);
            r.position.set(pos.x, pos.y + 0.06, pos.z);   // (over the waves' crests)
            r.scale.set(rad, 1, rad);
            r.material.opacity = (1 - ph) * (0.55 + 0.45 * k);
            r.updateMatrix(); r.updateMatrixWorld();   // (the scene doesn't do it for us)
        }
    }

    endStrike() {
        if (!this._strikeOn) return;
        this._strikeOn = false;
        for (const r of this.rings) { r.position.y = PARK_Y; r.material.opacity = 0; r.updateMatrix(); r.updateMatrixWorld(); }
    }

    /**
     * The fight, each frame. `fishPos` where it is (under the surface), `surf` the water's height there, `m` the fight's
     * state (fishFight.js: tension, mode, pull), `jumping` while it's out of the water, `cm` its length.
     */
    fight(dt, fishPos, surf, m, jumping, cm) {
        if (!this._fishOn) { this._fishOn = true; this._last.copy(fishPos); this.speed = 0; }
        const dx = fishPos.x - this._last.x, dz = fishPos.z - this._last.z, d = Math.hypot(dx, dz);
        this.speed += ((dt > 0 ? d / dt : 0) - this.speed) * Math.min(1, dt * 6);
        if (d > 0.002) this._heading = Math.atan2(dx, dz);
        this._last.copy(fishPos);
        const L = Math.max(0.22, (cm || 40) / 100) * 1.15;
        const deep = m.mode === 'dive' ? 0.12 : m.mode === 'rest' || m.mode === 'spent' ? 0.5 : 0.38;
        this.shadow.visible = true;
        this.shadow.position.set(fishPos.x, surf + 0.05, fishPos.z);
        this.shadow.rotation.set(0, this._heading + Math.PI / 2, 0);
        this.shadow.scale.set(L, 1, L);
        this.shadow.updateMatrix(); this.shadow.updateMatrixWorld();
        const o = jumping ? 0 : deep;
        this.shadow.material.opacity += (o - this.shadow.material.opacity) * Math.min(1, dt * 5);
        // the line: how taut, how much it shakes, and its song
        this.taut = m.tension / 100;
        const over = Math.max(0, this.taut - 0.6);
        this.quiver = Math.min(0.035, over * over * 0.06 + (m.mode === 'thrash' ? 0.006 : 0));
        this._song(Math.max(0, Math.min(1.4, (this.taut - 0.55) / 0.45)), this.taut > 1);
    }

    endFight() {
        if (!this._fishOn) return;
        this._fishOn = false;
        this.shadow.position.y = PARK_Y;
        this.shadow.material.opacity = 0;
        this.shadow.updateMatrix(); this.shadow.updateMatrixWorld();
        this.quiver = 0; this.taut = 0; this.speed = 0;
        this._song(0, false);
    }

    /** The line's colour for its tension: a slack grey-blue to a taut near-white. */
    lineColor(out, taut) {
        const k = Math.max(0, Math.min(1, taut));
        return out.setRGB(0.55 + 0.42 * k, 0.6 + 0.37 * k, 0.64 + 0.34 * k);
    }

    /** The hum of a strained line through the rod: 0 silent .. 1 at breaking point (`harsh` past it). */
    _song(level, harsh) {
        const ctx = this.audio ? this.audio() : null;
        if (!ctx) return;
        try {
            if (!this._hum && level > 0.01) {
                const o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
                o.type = 'sawtooth'; o2.type = 'triangle';
                f.type = 'bandpass'; f.Q.value = 6;
                g.gain.value = 0;
                o.connect(f); o2.connect(f); f.connect(g).connect(ctx.destination);
                o.start(); o2.start();
                this._hum = { o, o2, f, g };
            }
            if (!this._hum) return;
            const H = this._hum, t = ctx.currentTime;
            const fq = 170 + level * 520 + (harsh ? 140 : 0);
            H.o.frequency.setTargetAtTime(fq, t, 0.05);
            H.o2.frequency.setTargetAtTime(fq * 1.503, t, 0.05);
            H.f.frequency.setTargetAtTime(fq * 2.2, t, 0.05);
            H.g.gain.setTargetAtTime(level > 0.01 ? Math.min(0.06, level * level * 0.035 + (harsh ? 0.02 : 0)) : 0, t, 0.06);
            if (level <= 0.01 && H.g.gain.value < 0.001) { H.o.stop(); H.o2.stop(); this._hum = null; }
        } catch (e) { this._hum = null; }
    }
}
