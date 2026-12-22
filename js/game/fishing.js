/**
 * js/game/fishing.js
 *
 * Fishing (the Fishing Rod item): cast from the bank into any of the town's water (water.js), wait for a bite, strike,
 * play the fish and land it; 2000 species to find (fishSpecies.js), a journal of what you've caught and records, a creel
 * of fish to sell. This file is the rod, the line, the float and the flow; the fight itself is fishFight.js (FishFight)
 * and everything on screen fishingUI.js (FishingUI).
 *
 *   hold click      the rod comes back and a ring on the water shows where the float will land (red: that's the bank)
 *   release         cast
 *   (waiting)       the float rides the waves; a twitch is a nibble (strike at one and it's gone); when it goes under a
 *                   ring closes over it: click before it has. While the ring's still green it's a clean strike
 *                   (a wider band and a fish already a bit tired)
 *   (the fight)     the gauge is the line's tension: hold click to reel, let go to ease, keep the needle in the green.
 *                   The cue under it says what the fish is doing: REEL IN, LET GO! (a surge or a jump is coming),
 *                   A / D lean the rod against a run, KEEP IT IN THE GREEN. Too long over 100 and the line snaps (the
 *                   red arc fills first); slack too long and it throws the hook; all the line out and it's gone
 *   caught          the card: left click keeps it (the creel), right click lets it go
 *   R               next bait (what bites depends on it, the depth where the float is and the time of day)
 *   J               the tackle box: Journal, Creel, Tackle, Stats (1-4)
 * Each part of the water has its own mix of species (fishSpecies.js pondPool by 200 m cell), so it pays to explore.
 * Progress is saved in localStorage (`kajsim.fishing.v1`).
 */
import * as THREE from 'three';
import { buildHoldingHand } from './vmArms.js';
import { registerItem } from './items.js';
import { FISH, BAITS, BAIT_NAMES, pondPool, pickBite, biteWeight, rollCatch, drawFish, timeOfDay } from './fishSpecies.js';
import { FishFight, feelOf } from './fishFight.js';
import { FishingUI } from './fishingUI.js';
import { FishingWorld } from './fishingWorld.js';

export const FISHING_ROD_ID = 'fishing_rod';
registerItem({ id: FISHING_ROD_ID, name: 'Fishing Rod', kind: 'tool', type: 'rod', damage: 0, fireRate: 300, range: 30, spread: 0, projectileSpeed: 0, sound: null });

export const FISHING_CONFIG = Object.freeze({
    MAX_CAST: 28,           // m at full power
    MIN_CAST: 4,
    CHARGE_TIME: 1.25,      // s of drawing back for the full cast
    WAIT: [3.5, 14],        // s before a fish comes (shortened by how keen the fish here are on the bait)
    REACT: 1.05,            // s to strike after the float goes under (less for rarer fish)
    PERFECT: 0.38,          // struck within this much of that: a clean strike
    POOL_CELL: 200,         // m: each cell of water has its own mix of species
    SAVE_KEY: 'kajsim.fishing.v1'
});

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _fwd = new THREE.Vector3(), _right = new THREE.Vector3();

function loadSave() {
    try {
        const s = JSON.parse(localStorage.getItem(FISHING_CONFIG.SAVE_KEY) || 'null');
        if (s && s.caught) return { caught: s.caught, creel: s.creel || [], total: s.total || 0, earned: s.earned || 0, lost: s.lost || 0, bait: s.bait || 'worm' };
    } catch (e) { /* private window, blocked storage */ }
    return { caught: {}, creel: [], total: 0, earned: 0, lost: 0, bait: 'worm' };
}

const STYLE_TEXT = { runner: 'makes long runs', diver: 'dives deep', jumper: 'jumps', stubborn: 'digs in', thrasher: 'thrashes about' };

export class FishingGame {
    /**
     * @param {Object} o { scene, camera, viewmodelCamera: () => Camera, water: () => WaterSystem|null, wallet,
     *   toast(text, ms), audio: () => AudioContext|null, hour: () => number, keys: { a, d } }
     */
    constructor(o) {
        this.o = o;
        this.save = loadSave();
        this.bait = BAITS.includes(this.save.bait) ? this.save.bait : 'worm';
        this.state = 'idle';
        this.t = 0;
        this.fight = null;          // the FishFight while one's on
        this.nibbleT = 0;
        this.autoSteer = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
        this._buildViewmodel();
        this._buildWorld();
        this.ui = new FishingUI(this);
        // the strike rings, the fish under the water, the line's strain: in the world, not on a HUD (fishingWorld.js)
        this.world = new FishingWorld(o.scene, () => (o.audio ? o.audio() : null));
    }

    /** The tackle box is open (the mouse is its). */
    get uiOpen() { return this.ui.open; }

    get busy() { return this.state !== 'idle'; }
    /** While playing a fish (or holding one up) the angler stands still. */
    get locksMovement() { return this.state === 'fighting' || this.state === 'landing' || this.state === 'caught' || this.state === 'charging'; }

    // =========================================================================================== models
    _buildViewmodel() {
        const g = new THREE.Group();
        g.name = 'viewmodel_fishing_rod';
        const cork = new THREE.MeshStandardMaterial({ color: 0xb08a5a, roughness: 0.9 });
        const blank = new THREE.MeshStandardMaterial({ color: 0x1f2f4a, roughness: 0.35, metalness: 0.3 });
        const metal = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, roughness: 0.3, metalness: 0.9 });
        // the rod pivots at the hand; it points up and out along -z
        const rod = new THREE.Group();
        const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.26, 10), cork);
        handle.rotation.x = Math.PI / 2;
        handle.position.z = 0.02;
        rod.add(handle);
        // the blank in four sections so it can bend under a fish
        this.rodSegs = [];
        let parent = rod, z = -0.11;
        const segLen = 0.42;
        for (let i = 0; i < 4; i++) {
            const seg = new THREE.Group();
            seg.position.z = i === 0 ? z : -segLen;
            const r0 = 0.011 - i * 0.0023, r1 = 0.011 - (i + 1) * 0.0023;
            const m = new THREE.Mesh(new THREE.CylinderGeometry(Math.max(0.0018, r1), Math.max(0.002, r0), segLen, 8), blank);
            m.rotation.x = Math.PI / 2;
            m.position.z = -segLen / 2;
            seg.add(m);
            const guide = new THREE.Mesh(new THREE.TorusGeometry(0.008 - i * 0.0012, 0.0012, 4, 10), metal);
            guide.position.set(0, -0.012, -segLen * 0.85);
            seg.add(guide);
            parent.add(seg);
            this.rodSegs.push(seg);
            parent = seg;
        }
        this.rodTip = new THREE.Object3D();
        this.rodTip.position.z = -segLen;
        parent.add(this.rodTip);
        // the reel under the handle, its crank turning as you reel
        const reel = new THREE.Group();
        reel.position.set(0, -0.045, -0.04);
        const spool = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.03, 16), metal);
        spool.rotation.z = Math.PI / 2;
        reel.add(spool);
        const crank = new THREE.Group();
        crank.position.x = 0.022;
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.05, 0.006), metal);
        arm.position.y = 0.022;
        const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.018, 8), cork);
        knob.rotation.z = Math.PI / 2;
        knob.position.set(0.01, 0.045, 0);
        crank.add(arm, knob);
        reel.add(crank);
        rod.add(reel);
        this.crank = crank;
        // the hand on the handle and the sleeve back out of view
        // (vmArms.js: a hand closed round an upright thing, laid along the handle, the forearm down and back)
        const held = buildHoldingHand({ side: 1, pose: 'hold', scale: 1.0 });
        const hand = new THREE.Group();
        hand.add(held.group);
        hand.quaternion.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, Math.PI, 'ZXY'));
        hand.position.set(0, 0, 0.07);
        rod.add(hand);
        g.add(rod);
        this.rod = rod;
        g.visible = false;
        this.viewmodel = g;
        this._vm = { swing: 0, bend: 0, crank: 0, shake: 0 };
    }

    _buildWorld() {
        const scene = this.o.scene;
        // bobber: red top, white bottom
        const b = new THREE.Group();
        const top = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd8262b, roughness: 0.4 }));
        const bot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.4 }));
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.05, 6), new THREE.MeshStandardMaterial({ color: 0xd8262b }));
        stem.position.y = 0.05;
        b.add(top, bot, stem);
        b.visible = false;
        b.name = 'fishing_bobber';
        scene.add(b);
        this.bobber = b;
        // the line: a sagging curve from the rod tip
        this.LINE_N = 24;
        const lg = new THREE.BufferGeometry();
        lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.LINE_N * 3), 3).setUsage(THREE.DynamicDrawUsage));
        this.line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0xe8eef2, transparent: true, opacity: 0.75 }));
        this.line.frustumCulled = false;
        this.line.visible = false;
        scene.add(this.line);
        // where the cast will come down, while the rod's drawn back
        this.marker = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.46, 28), new THREE.MeshBasicMaterial({ color: 0x37c8c3, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
        this.marker.rotation.x = -Math.PI / 2;
        this.marker.visible = false;
        this.marker.name = 'fishing_cast_marker';
        scene.add(this.marker);
        // a fish held up / jumping: a card painted from the species drawing
        this.fishCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
        if (this.fishCanvas) { this.fishCanvas.width = 512; this.fishCanvas.height = 256; }
        this.fishTex = this.fishCanvas ? new THREE.CanvasTexture(this.fishCanvas) : null;
        if (this.fishTex) this.fishTex.colorSpace = THREE.SRGBColorSpace;
        this.fishMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.5), new THREE.MeshStandardMaterial({ map: this.fishTex, transparent: true, alphaTest: 0.05, side: THREE.DoubleSide, roughness: 0.35, metalness: 0.15 }));
        this.fishMesh.visible = false;
        this.fishMesh.name = 'fishing_fish';
        scene.add(this.fishMesh);
    }

    _paintFish(sp) {
        if (!this.fishCanvas) return;
        const g = this.fishCanvas.getContext('2d');
        g.clearRect(0, 0, 512, 256);
        drawFish(g, sp, 256, 128, 440);
        this.fishTex.needsUpdate = true;
    }

    // =========================================================================================== sounds
    _sound(kind) {
        const ctx = this.o.audio ? this.o.audio() : null;
        if (!ctx) return;
        try {
            const t = ctx.currentTime + 0.01;
            const out = ctx.destination;
            if (kind === 'reel') {
                // a ratchet click
                const o = ctx.createOscillator(), g = ctx.createGain();
                o.type = 'square'; o.frequency.value = 2400 + Math.random() * 400;
                g.gain.setValueAtTime(0.025, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.015);
                o.connect(g).connect(out); o.start(t); o.stop(t + 0.02);
            } else if (kind === 'whoosh') {
                const len = Math.floor(ctx.sampleRate * 0.35), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
                for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / len);
                const s = ctx.createBufferSource(); s.buffer = buf;
                const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(600, t); f.frequency.linearRampToValueAtTime(2500, t + 0.3); f.Q.value = 1.5;
                const g = ctx.createGain(); g.gain.value = 0.12;
                s.connect(f).connect(g).connect(out); s.start(t);
                // and the line paying off the spool
                for (let i = 0; i < 14; i++) { const o = ctx.createOscillator(), gg = ctx.createGain(); o.frequency.value = 3000; gg.gain.setValueAtTime(0.01, t + i * 0.03); gg.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.03 + 0.01); o.connect(gg).connect(out); o.start(t + i * 0.03); o.stop(t + i * 0.03 + 0.012); }
            } else if (kind === 'snap') {
                const o = ctx.createOscillator(), g = ctx.createGain();
                o.type = 'sawtooth'; o.frequency.setValueAtTime(900, t); o.frequency.exponentialRampToValueAtTime(120, t + 0.25);
                g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
                o.connect(g).connect(out); o.start(t); o.stop(t + 0.32);
            } else if (kind === 'drag') {
                // the drag screaming as the fish takes line
                const o = ctx.createOscillator(), g = ctx.createGain();
                o.type = 'square'; o.frequency.value = 1700 + Math.random() * 300;
                g.gain.setValueAtTime(0.018, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
                o.connect(g).connect(out); o.start(t); o.stop(t + 0.035);
            } else if (kind === 'caught') {
                [523, 659, 784, 1046].forEach((f, i) => {
                    const o = ctx.createOscillator(), g = ctx.createGain();
                    o.type = 'triangle'; o.frequency.value = f;
                    g.gain.setValueAtTime(0.0001, t + i * 0.09); g.gain.linearRampToValueAtTime(0.09, t + i * 0.09 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.09 + 0.5);
                    o.connect(g).connect(out); o.start(t + i * 0.09); o.stop(t + i * 0.09 + 0.55);
                });
            } else if (kind === 'nibble') {
                const o = ctx.createOscillator(), g = ctx.createGain();
                o.type = 'sine'; o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(300, t + 0.08);
                g.gain.setValueAtTime(0.03, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
                o.connect(g).connect(out); o.start(t); o.stop(t + 0.11);
            } else if (kind === 'warn') {
                // it's about to go: two quick ticks
                for (let i = 0; i < 2; i++) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.value = 1500; g.gain.setValueAtTime(0.05, t + i * 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.07); o.connect(g).connect(out); o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.08); }
            } else if (kind === 'perfect') {
                [988, 1319].forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + i * 0.07); g.gain.linearRampToValueAtTime(0.07, t + i * 0.07 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.07 + 0.3); o.connect(g).connect(out); o.start(t + i * 0.07); o.stop(t + i * 0.07 + 0.32); });
            } else if (kind === 'bite') {
                const o = ctx.createOscillator(), g = ctx.createGain();
                o.type = 'sine'; o.frequency.setValueAtTime(880, t); o.frequency.setValueAtTime(1320, t + 0.08);
                g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
                o.connect(g).connect(out); o.start(t); o.stop(t + 0.26);
            }
        } catch (e) { /* audio is optional */ }
    }

    // =========================================================================================== input
    /** Mouse down with the rod out (button 0 left, 2 right). */
    press(button = 0) {
        if (this.uiOpen) return;
        if (this.state === 'caught') { if (this.t > 0.5) this._resolveCatch(button === 2 ? 'release' : 'keep'); return; }
        if (button !== 0) return;
        if (this.state === 'idle') { this.state = 'charging'; this.t = 0; this.power = 0; return; }
        if (this.state === 'waiting') {
            // a twitch isn't a bite: strike at one and whatever was mouthing it is off
            if (this.nibbleT > 0) {
                this.nibbleT = 0;
                this.waitFor = this.t + 3 + Math.random() * 4;
                this.nextNibble = this.t + 1.5 + Math.random() * 2;
                this.o.toast('Too soon: that was only a nibble.', 1500);
                this._vm.swing = 0.35;
                return;
            }
            this._reelIn('You reel in.');
            return;
        }
        if (this.state === 'bite') { this._hook(); return; }
        if (this.state === 'fighting') this.reeling = true;
    }

    release(button = 0) {
        if (button !== 0) return;
        if (this.state === 'charging') this._cast();
        this.reeling = false;
    }

    setBait(id) {
        if (!BAITS.includes(id) || id === this.bait) return;
        this.bait = id;
        this.save.bait = id;
        this._persist();
        this.o.toast(`Bait: ${BAIT_NAMES[id]}`, 1400);
        // (a line already out is brought in to change it)
        if (this.state === 'waiting') this._reelIn(null);
    }
    cycleBait() { this.setBait(BAITS[(BAITS.indexOf(this.bait) + 1) % BAITS.length]); }

    /** Put the rod away mid-cast / mid-fight: everything comes back. */
    cancel() {
        if (this.state === 'caught') this._resolveCatch('keep');
        this.state = 'idle';
        this.reeling = false;
        this.fight = null;
        this.bobber.visible = this.line.visible = this.fishMesh.visible = this.marker.visible = false;
        this.world.endCatch();
        this.ui.hideHud();
        this.world.endStrike();
        this.world.endFight();
    }

    // =========================================================================================== flow
    /** Where a cast of this power comes down, and the water's surface there (null: the bank). */
    _aim(power) {
        const cam = this.o.camera, C = FISHING_CONFIG, water = this.o.water();
        cam.getWorldDirection(_fwd);
        _fwd.y = 0;
        _fwd.normalize();
        const dist = C.MIN_CAST + (C.MAX_CAST - C.MIN_CAST) * power;
        const x = cam.position.x + _fwd.x * dist, z = cam.position.z + _fwd.z * dist;
        return { dist, x, z, surface: water ? water.surfaceAt(x, z) : null };
    }

    _cast() {
        const a = this._aim(this.power || 0);
        // a ballistic arc from the rod tip that comes down on the mark
        this._tipWorld(_v);
        const flight = 0.6 + a.dist * 0.035, y1 = a.surface !== null ? a.surface : _v.y - 1.5;
        this.cast = {
            p: _v.clone(),
            v: new THREE.Vector3((a.x - _v.x) / flight, (y1 - _v.y + 0.5 * 9.81 * flight * flight) / flight, (a.z - _v.z) / flight),
            dist: a.dist, floor: y1 - 0.5
        };
        this.state = 'casting';
        this.t = 0;
        this._vm.swing = 1;
        this.marker.visible = false;
        this.bobber.visible = this.line.visible = true;
        this.bobber.position.copy(_v);
        this._sound('whoosh');
        this.ui.hideHud();
    }

    _reelIn(msg) {
        this.state = 'retrieve';
        this.t = 0;
        if (msg) this.o.toast(msg, 1200);
        this.ui.hideHud();
    }

    _land(onWater, surface) {
        const water = this.o.water();
        const p = this.bobber.position;
        if (!onWater) {
            this.o.toast('That’s the bank. Cast into the water.', 1600);
            this._reelIn(null);
            return;
        }
        p.y = surface;
        water.splash(p.x, surface, p.z, 0.25, true);
        this.state = 'waiting';
        this.t = 0;
        this.surface = surface;
        this.depth = water.depthAt(p.x, p.z);
        const cell = FISHING_CONFIG.POOL_CELL;
        this.poolKey = Math.floor(p.x / cell) * 7919 + Math.floor(p.z / cell);
        this.pool = pondPool(this.poolKey);
        // how keen the fish here are on this bait at this depth and hour: keener, sooner
        const hour = this.o.hour();
        let keen = 0;
        for (const id of this.pool) keen += biteWeight(FISH[id], this.bait, this.depth, hour);
        this.keen = Math.min(1, keen / 8);
        const [w0, w1] = FISHING_CONFIG.WAIT;
        this.waitFor = (w0 + Math.random() * (w1 - w0)) * (1.6 - 0.9 * this.keen);
        this.nibbleT = 0;
        this.nextNibble = this.waitFor * (0.25 + Math.random() * 0.3);
    }

    _bite() {
        const fish = pickBite(this.pool, this.bait, this.depth, this.o.hour());
        if (!fish) { this.waitFor += 5; return; }
        this.fish = fish;
        this.state = 'bite';
        this.t = 0;
        this.reactWindow = Math.max(0.5, FISHING_CONFIG.REACT - fish.tier * 0.09);
        const p = this.bobber.position;
        this.o.water().splash(p.x, this.surface, p.z, 0.3 + fish.fight.strength * 0.4, true);
        this._sound('bite');
    }

    _hook() {
        const f = this.fish, p = this.bobber.position, me = this.o.camera.position;
        // struck while the ring's still green: a clean hook-set
        const perfect = this.t <= this.reactWindow * FISHING_CONFIG.PERFECT;
        this.catchRoll = rollCatch(f);
        this.fight = new FishFight(f, this.catchRoll, Math.hypot(p.x - me.x, p.z - me.z), { perfect });
        this.fishPos = p.clone();
        this.state = 'fighting';
        this.t = 0;
        this.reeling = false;
        this._jumps = 0; this._jumpT = -1; this._dragT = 0; this._wasMode = '';
        this.bobber.visible = false;
        this._vm.swing = 0.5;
        if (perfect) { this._sound('perfect'); this.o.toast('Clean strike!', 1200); }
        void feelOf;
        this.world.endStrike();
    }

    _lose(result) {
        const snap = result === 'snap' || result === 'spooled';
        if (snap) this._sound('snap');
        this.o.toast({ snap: 'The line snapped!', slack: 'Too much slack: it threw the hook.', spooled: 'It ran off with all your line!' }[result] || 'It got away.', 2200);
        this.save.lost = (this.save.lost || 0) + 1;
        this._persist();
        this.ui.hideHud();
        this.fishMesh.visible = false;
        this.fish = null;
        this.fight = null;
        this.state = snap ? 'idle' : 'retrieve';
        if (snap) this.bobber.visible = this.line.visible = false;
        else { this.bobber.visible = true; this.bobber.position.copy(this.fishPos); }
        this.t = 0;
    }

    _showFish() {
        this._paintFish(this.fish);
        const sc = Math.max(0.18, this.catchRoll.cm / 100);
        this.fishMesh.scale.set(sc / 0.88, sc / 0.88, 1);
    }

    _caught() {
        const f = this.fish, c = this.catchRoll;
        this.state = 'caught';
        this.t = 0;
        this._showFish();
        this.fishMesh.visible = true;
        this._sound('caught');
        // the journal
        const rec = this.save.caught[f.id];
        const isNew = !rec, isRecord = !!rec && c.kg > rec.kg;
        this.save.total++;
        this.save.caught[f.id] = { n: (rec ? rec.n : 0) + 1, cm: Math.max(rec ? rec.cm : 0, c.cm), kg: Math.max(rec ? rec.kg : 0, c.kg), first: rec ? rec.first : Date.now(), last: Date.now() };
        this._persist();
        // held up with a tag on it and a tape beside it (fishingWorld.js), no card on the screen
        this.world.showCatch({ sp: f, roll: c, isNew, isRecord, best: rec || null, perfect: !!(this.fight && this.fight.perfect) });
        if (isNew) this.o.toast(`New species! ${Object.keys(this.save.caught).length} in the journal (J)`, 2200);
    }

    _resolveCatch(how) {
        const f = this.fish, c = this.catchRoll;
        if (how === 'keep' && f) {
            this.save.creel.push({ id: f.id, cm: c.cm, kg: c.kg, value: c.value });
            this.o.toast(`Kept: ${f.name} ($${c.value.toFixed(2)}). ${this.save.creel.length} in the creel.`, 2000);
        } else if (f) {
            const p = this.fishMesh.position;
            const w = this.o.water();
            if (w && w.surfaceAt(p.x + _fwd.x * 2, p.z + _fwd.z * 2) !== null) w.splash(p.x + _fwd.x * 2, this.surface || 0, p.z + _fwd.z * 2, 0.4, true);
            this.o.toast(`Let go: ${f.name}`, 1500);
        }
        this._persist();
        this.ui.hideCard();
        this.world.endCatch();
        this.fishMesh.visible = false;
        this.line.visible = false;
        this.fish = null;
        this.fight = null;
        this.state = 'idle';
    }

    _persist() {
        try { localStorage.setItem(FISHING_CONFIG.SAVE_KEY, JSON.stringify(this.save)); } catch (e) { /* storage blocked */ }
    }

    /** Sells the creel (or just fish `i` of it). Returns what it fetched. */
    sellCreel(i) {
        const creel = this.save.creel;
        if (!creel.length) { this.o.toast('The creel’s empty.', 1400); return 0; }
        const sold = i === undefined ? creel.splice(0) : creel.splice(i, 1);
        const total = sold.reduce((s, f) => s + f.value, 0);
        if (this.o.wallet) this.o.wallet.add(Math.round(total * 100) / 100, 'fish');
        this.save.earned = (this.save.earned || 0) + total;
        this._persist();
        this.o.toast(sold.length === 1 ? `Sold the ${FISH[sold[0].id].name} for $${total.toFixed(2)}` : `Sold ${sold.length} fish for $${total.toFixed(2)}`, 2200);
        return total;
    }
    /** Tips fish `i` of the creel back in. */
    releaseCreel(i) {
        const [c] = this.save.creel.splice(i, 1);
        if (!c) return;
        this._persist();
        this.o.toast(`Let go: ${FISH[c.id].name}`, 1500);
    }

    /** The tackle box: journal, creel, baits, stats. */
    toggleLog(open = !this.uiOpen) { this.ui.toggle(open); }

    // =========================================================================================== frame
    /** World position of the rod tip as you see it (the viewmodel tip, carried into the world at its screen spot). */
    _tipWorld(out) {
        const vmc = this.o.viewmodelCamera ? this.o.viewmodelCamera() : null;
        const cam = this.o.camera;
        if (vmc && this.rodTip) {
            this.viewmodel.updateMatrixWorld(true);
            this.rodTip.getWorldPosition(out);
            out.project(vmc);
            // back out into the world, 2.2 m along that screen ray
            out.z = 0.5;
            out.unproject(cam);
            _v2.copy(out).sub(cam.position).normalize();
            return out.copy(cam.position).addScaledVector(_v2, 2.2);
        }
        cam.getWorldDirection(_fwd);
        _right.crossVectors(_fwd, cam.up).normalize();
        return out.copy(cam.position).addScaledVector(_fwd, 1.8).addScaledVector(_right, -0.4).add(_v2.set(0, 0.6, 0));
    }

    /** Where a world point is on the screen, in CSS pixels (the middle if it's behind you). */
    _screen(p) {
        _v2.copy(p).project(this.o.camera);
        const w = typeof innerWidth !== 'undefined' ? innerWidth : 1280, h = typeof innerHeight !== 'undefined' ? innerHeight : 720;
        if (_v2.z > 1) return [w / 2, h / 2];
        return [Math.max(80, Math.min(w - 80, (_v2.x * 0.5 + 0.5) * w)), Math.max(120, Math.min(h - 80, (-_v2.y * 0.5 + 0.5) * h))];
    }

    /** Called every frame. `ctx`: { held (the rod's in hand), onFoot }. */
    update(dt, ctx) {
        const held = !!ctx.held && !!ctx.onFoot;
        if (!held && this.state !== 'idle') this.cancel();
        // put away: the rod's viewmodel goes (game.html only hides its own viewmodels), except while it's
        // being lowered out of view by the switch
        if (!ctx.held && !ctx.lowering) this.viewmodel.visible = false;
        if (!held) { if (this._shown) { this.ui.hideHud(); this._shown = false; } return; }
        this._shown = true;
        const water = this.o.water();
        this.t += dt;
        const C = FISHING_CONFIG;
        switch (this.state) {
            case 'idle':
                this.ui.hideHud();
                break;
            case 'charging': {
                // the rod comes back: the longer it's held the further it'll go, to the full cast
                const k = Math.min(1, this.t / C.CHARGE_TIME);
                this.power = 1 - (1 - k) * (1 - k);
                const a = this._aim(this.power);
                this.marker.visible = true;
                this.marker.position.set(a.x, (a.surface !== null ? a.surface : this.o.camera.position.y - 1.6) + 0.04, a.z);
                this.marker.material.color.setHex(a.surface !== null ? 0x37c8c3 : 0xff6b5a);
                const pulse = 1 + Math.sin(this.t * 9) * 0.08;
                this.marker.scale.set(pulse, pulse, pulse);
                break;
            }
            case 'casting': {
                const c = this.cast;
                c.v.y -= 9.81 * dt;
                c.p.addScaledVector(c.v, dt);
                this.bobber.position.copy(c.p);
                const s = water ? water.surfaceAt(c.p.x, c.p.z) : null;
                if (s !== null ? c.p.y <= s : c.p.y <= c.floor) this._land(s !== null, s !== null ? s : c.floor);
                break;
            }
            case 'waiting': {
                const p = this.bobber.position;
                // riding the waves
                p.y = this.surface + Math.sin(this.t * 2.1) * 0.012 + Math.sin(this.t * 3.3 + 1) * 0.006;
                if (this.t >= this.nextNibble && this.t < this.waitFor - 0.8) {
                    this.nibbleT = 0.3;
                    this.nextNibble = this.t + 0.9 + Math.random() * 2.4;
                    water.ripple(p.x, p.z, 0.02);
                    this._sound('nibble');
                }
                if (this.nibbleT > 0) { this.nibbleT -= dt; p.y -= Math.sin((0.3 - this.nibbleT) / 0.3 * Math.PI) * 0.04; }
                if (this.t >= this.waitFor) this._bite();
                break;
            }
            case 'bite': {
                const p = this.bobber.position;
                p.y = this.surface - 0.12 - Math.sin(this.t * 30) * 0.02;
                _v.copy(p); _v.y = this.surface;
                // rings spreading round where it went under: quick and bright while there's time to strike
                this.world.strike(_v, Math.max(0, 1 - this.t / this.reactWindow), dt, this.o.camera.position.distanceTo(_v));
                // and it thrashes at the float: spray thrown up now and then (seen from the bank, where flat rings aren't)
                this._splashT = (this._splashT || 0) - dt;
                if (water && this._splashT <= 0 && this.t < this.reactWindow) { this._splashT = 0.22 + Math.random() * 0.18; water.splash(p.x, this.surface, p.z, 0.35 + 0.4 * Math.max(0, 1 - this.t / this.reactWindow), false); }
                if (this.t > this.reactWindow) {
                    // missed it: half the time it takes the bait
                    const stole = Math.random() < 0.5;
                    this.state = 'waiting';
                    this.t = 0;
                    this.waitFor = 4 + Math.random() * 8;
                    this.nibbleT = 0;
                    this.nextNibble = this.waitFor * 0.4;
                    this.fish = null;
                    this.o.toast(stole ? 'Too slow. It stole the bait.' : 'Too slow. It let go.', 1500);
                    if (stole) this._reelIn(null);
                }
                break;
            }
            case 'fighting': this._stepFight(dt, water); break;
            case 'landing': {
                // hauled up out of the water to you
                const k = Math.min(1, this.t / 0.6);
                this._tipWorld(_v);
                this.fishMesh.position.lerpVectors(this.fishPos, _v.clone().add(_v2.set(0, -0.35, 0)), k);
                if (k >= 1) this._caught();
                break;
            }
            case 'caught': {
                // dangling from the line in front of you
                this._tipWorld(_v);
                // brought in close to look at: in front of you, a little below the eye, further for a big one
                const cam = this.o.camera, len = this.catchRoll ? this.catchRoll.cm / 100 : 0.4;
                cam.getWorldDirection(_v2); _v2.y = 0;
                if (_v2.lengthSq() < 1e-6) _v2.set(0, 0, -1);
                _v2.normalize().multiplyScalar(0.5 + len * 0.6);
                _v.copy(cam.position).add(_v2);
                _v.y = cam.position.y - 0.1 - len * 0.15;
                this.fishMesh.position.lerp(_v, Math.min(1, dt * 7));
                (this._catchFrame || (this._catchFrame = new THREE.Vector3())).copy(this.fishMesh.position).y += len * 0.45;   // (its mouth, where the line's tied)
                break;
            }
            case 'retrieve': {
                // the bobber skims back to the tip
                this._tipWorld(_v);
                const p = this.bobber.position;
                _v2.subVectors(_v, p);
                const d = _v2.length();
                if (d < 0.6) { this.state = 'idle'; this.bobber.visible = this.line.visible = false; break; }
                p.addScaledVector(_v2.normalize(), Math.min(d, (6 + d) * dt));
                const s = water ? water.surfaceAt(p.x, p.z) : null;
                if (s !== null && p.y < s + 0.02) p.y = s + 0.02;
                this._vm.crank += dt * 14;
                if (Math.random() < dt * 8) this._sound('reel');
                break;
            }
        }
        if (this.state !== 'charging') this.marker.visible = false;
        if (this.state !== 'bite') this.world.endStrike();
        if (this.state !== 'fighting') this.world.endFight();
        // the fish card faces you
        if (this.fishMesh.visible) {
            const cam = this.o.camera;
            this.fishMesh.lookAt(cam.position.x, this.fishMesh.position.y, cam.position.z);
            this.fishMesh.rotateZ(Math.sin(this.t * 3) * 0.12 + (this.state === 'caught' ? 1.25 : 0));   // (held up by the mouth)
            if (this.state === 'caught' && this._catchFrame) {
                this.fishMesh.updateMatrixWorld();
                this.world.catchFrame(dt, this.fishMesh, this.o.camera, this._catchFrame, this.catchRoll ? this.catchRoll.cm / 100 : 0.4);
            }
        }
        this._updateLine();
    }

    _stepFight(dt, water) {
        const m = this.fight, keys = this.o.keys || {};
        // the rod against the run (touch screens have no A / D: the rod follows the cue by itself)
        let steer = (keys.a ? -1 : 0) + (keys.d ? 1 : 0);
        if (this.autoSteer && !steer) steer = m.cue === 'steerL' ? -1 : m.cue === 'steerR' ? 1 : 0;
        this.steer = steer;
        const before = m.dist, result = m.step(Math.min(dt, 0.05), { reel: this.reeling, steer });
        // sounds: the ratchet coming in, the drag going out, a warning before it surges, the line singing near its limit
        if (this.reeling) { this._vm.crank += dt * 18; if (Math.random() < dt * 14) this._sound('reel'); }
        if (m.dist > before + 1e-4 || m.tension > 100) { this._dragT -= dt; if (this._dragT <= 0) { this._dragT = m.tension > 100 ? 0.03 : 0.05; this._sound('drag'); } }
        if (m.mode !== this._wasMode) { if (m.mode === 'warn') this._sound('warn'); this._wasMode = m.mode; }
        // where it is: out along where you're looking, swinging with its runs
        const cam = this.o.camera;
        cam.getWorldDirection(_fwd);
        _fwd.y = 0; _fwd.normalize();
        _right.set(-_fwd.z, 0, _fwd.x);
        const tx = cam.position.x + _fwd.x * m.dist + _right.x * m.side * m.dist;
        const tz = cam.position.z + _fwd.z * m.dist + _right.z * m.side * m.dist;
        const s = water ? water.surfaceAt(tx, tz) : null;
        const surf = s !== null ? s : (this.surface || 0);
        this.fishPos.set(tx, surf - (m.mode === 'dive' ? 0.8 : 0.15), tz);
        if (water) {
            if (Math.random() < dt * (m.mode === 'thrash' || m.mode === 'surge' ? 10 : 3)) water.ripple(tx, tz, 0.03 + m.pull * 0.03);
            if ((m.mode === 'thrash' || m.mode === 'surge') && Math.random() < dt * 5) water.splash(tx, surf, tz, 0.25, false);
        }
        // a jump: it shows itself
        if (m.jumped !== this._jumps) { this._jumps = m.jumped; this._jumpT = 0; this._showFish(); if (water) water.splash(tx, surf, tz, 0.6, true); }
        if (this._jumpT >= 0) {
            this._jumpT += dt;
            const k = this._jumpT / 0.9;
            this.fishMesh.visible = k < 1;
            this.fishMesh.position.set(tx, surf + Math.sin(Math.PI * Math.min(1, k)) * (0.6 + m.pull * 0.6), tz);
            if (k >= 1) { this._jumpT = -1; if (water) water.splash(tx, surf, tz, 0.5, true); }
        } else this.fishMesh.visible = false;
        this._vm.bend = Math.min(1, m.tension / 100);
        this._vm.shake = m.tension > 100 ? 1.4 : m.mode === 'thrash' || m.mode === 'surge' ? 1 : m.mode === 'run' ? 0.5 : 0.2;
        this.world.fight(dt, this.fishPos, surf, m, this._jumpT >= 0, this.catchRoll && this.catchRoll.cm);
        // its wake on a run: ripples trailing behind it
        if (water && this.world.speed > 0.9 && m.mode !== 'dive') { this._wakeT = (this._wakeT || 0) - dt; if (this._wakeT <= 0) { this._wakeT = 0.11; water.ripple(this.fishPos.x, this.fishPos.z, 0.02 + Math.min(0.04, this.world.speed * 0.01)); } }
        if (result === 'landed') {
            this.state = 'landing'; this.t = 0;
            this._showFish();
            this.fishMesh.visible = true;
            this.ui.hideHud();
            if (water) water.splash(this.fishPos.x, surf, this.fishPos.z, 0.5, true);
        } else if (result) this._lose(result);
    }

    _updateLine() {
        const showLine = this.state !== 'idle' && this.state !== 'charging';
        this.line.visible = showLine;
        if (!showLine) return;
        this._tipWorld(_v);
        let end;
        if (this.state === 'fighting') end = this._jumpT >= 0 ? this.fishMesh.position : this.fishPos;
        else if (this.state === 'landing' || this.state === 'caught') end = this.fishMesh.position;
        else end = this.bobber.position;
        const a = this.line.geometry.attributes.position, N = this.LINE_N;
        const tension = this.state === 'fighting' ? Math.min(1, this.fight.tension / 100) : this.state === 'casting' ? 0.6 : 0.15;
        const sag = Math.max(0, 1 - tension) * Math.min(2.5, _v.distanceTo(end) * 0.12);
        // strained, it quivers across (side to side, a few waves along it) and goes from slack grey to taut white
        const q = this.state === 'fighting' ? this.world.quiver : 0, ph = performance.now() * 0.06;
        const lx = end.x - _v.x, lz = end.z - _v.z, ll = Math.hypot(lx, lz) || 1, px = -lz / ll, pz = lx / ll;
        for (let i = 0; i < N; i++) {
            const t = i / (N - 1), w = q ? Math.sin(Math.PI * t) * Math.sin(ph + t * 9) * q : 0;
            a.setXYZ(i, _v.x + (end.x - _v.x) * t + px * w, _v.y + (end.y - _v.y) * t - Math.sin(Math.PI * t) * sag, _v.z + (end.z - _v.z) * t + pz * w);
        }
        a.needsUpdate = true;
        this.world.lineColor(this.line.material.color, this.state === 'fighting' ? this.world.taut : tension);
        this.line.material.opacity = this.state === 'fighting' ? 0.7 + 0.3 * Math.min(1, this.world.taut) : 0.75;
    }

    /** Poses the rod viewmodel (called from game.html's updateViewmodel while the rod's held). */
    poseViewmodel(vm, bobX, bobY, dt) {
        const V = this._vm;
        V.swing = Math.max(0, V.swing - dt * 2.6);
        // charging: the rod goes back over the shoulder; the cast whips it forward
        const back = this.state === 'charging' ? 0.55 + 0.35 * (this.power || 0) : 0;
        const whip = V.swing > 0 ? Math.sin(V.swing * Math.PI) * 0.7 : 0;
        const fighting = this.state === 'fighting' && !!this.fight;
        const dip = this.state === 'bite' ? -0.12 : this.state === 'waiting' && this.nibbleT > 0 ? -0.04 : 0;
        const lift = fighting ? 0.35 + V.bend * 0.25 : this.state === 'caught' ? 0.5 : 0;
        const shake = fighting ? (Math.random() - 0.5) * 0.02 * V.shake : 0;
        // the rod leans the way you steer it, and is dragged the way the fish runs
        const lean = fighting ? -this.fight.side * 0.4 + (this.steer || 0) * 0.22 : 0;
        V.lean = (V.lean || 0) + (lean - (V.lean || 0)) * Math.min(1, dt * 8);
        vm.position.set(0.24 + bobX + shake, -0.3 + bobY + shake, -0.36);
        vm.rotation.set(0, 0, 0);
        this.rod.rotation.set(0.42 + back - whip * 0.9 + lift + dip, -0.2 - V.lean * 0.5, 0.12 + V.lean);
        // the blank bends under the fish (each section a bit more)
        const bend = fighting || this.state === 'landing' ? V.bend : this.state === 'caught' ? 0.35 : this.state === 'bite' ? 0.3 : back * 0.15;
        this.rodSegs.forEach((s, i) => { s.rotation.x = -bend * (0.08 + i * 0.07) + (V.swing > 0 ? Math.sin(V.swing * Math.PI * 2) * 0.05 * i : 0); });
        this.crank.rotation.x = V.crank;
        vm.visible = true;
    }
}
