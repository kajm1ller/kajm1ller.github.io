/**
 * js/game/imogenFishing.js
 *
 * Imogen fishing with you. When you start fishing (the rod out and a cast made, fishing.js) with her standing near,
 * she says something about it (one of media/Fish1-8.mp3), and fishes too: her own rod held out at her side, a cast
 * that drops her bobber into the water a few metres along from yours, nibbles that bob it, a bite that pulls it under,
 * a short fight (the line twitching, splashes), and up comes a fish out of the same pond's stock (fishSpecies.js: the
 * pool where her bobber is, the hour, the depth) on the end of her line, painted like the fish card. What she caught
 * goes up in the message at the top. Then she casts again, for as long as you keep fishing; put the rod away (or walk
 * off) and she reels in.
 *
 *   const angler = new ImogenAngler({ scene, imogen, fishing, water: () => waterSystem, hour: () => h, toast, audioCtx });
 *   angler.update(dt, playerPos, rodOut);
 */

import * as THREE from 'three';
import { FISH, RARITIES, pondPool, pickBite, rollCatch, drawFish } from './fishSpecies.js';

export const IMOGEN_FISH_CONFIG = Object.freeze({
    // (spelled as the files are)
    LINES: ['./media/FIsh1.mp3', './media/Fish2.mp3', './media/Fish3.mp3', './media/Fish4.mp3', './media/Fish5.mp3', './media/Fish6.mp3', './media/Fish7.mp3', './media/Fish8.mp3'],
    NEAR: 30,               // m: she has to be this close to you to join in
    WAIT: [7, 20],          // s for a bite
    FIGHT: [1.6, 3.6],      // s of fight
    GET_AWAY: 0.15,         // chance one gets off the hook
    RECAST: [2.5, 5],       // s between landing one and casting again
    POOL_CELL: 24           // = fishing.js FISHING_CONFIG.POOL_CELL (which fish live where)
});
const K = IMOGEN_FISH_CONFIG;
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

export class ImogenAngler {
    constructor(ctx) {
        this.ctx = ctx;
        this.state = 'off';          // off | cast | wait | bite | fight | land | rest
        this.t = 0;
        this.session = false;        // you're fishing (her line said for it)
        this._lineDeck = [];
        this._lastLine = -1;
        this.stats = { caught: 0, lost: 0, last: null };
        this._build();
    }

    _build() {
        const C = this.ctx;
        this.group = new THREE.Group();
        this.group.name = 'imogen_fishing';
        this.group.visible = false;
        // the rod: a tapered dark pole
        const rodGeo = new THREE.CylinderGeometry(0.008, 0.02, 1, 6);
        rodGeo.translate(0, 0.5, 0);
        this.rod = new THREE.Mesh(rodGeo, new THREE.MeshStandardMaterial({ color: 0x2a1d14, roughness: 0.6, metalness: 0.2 }));
        this.group.add(this.rod);
        // the line (a sagging curve of a few points)
        this.linePts = new Float32Array(12 * 3);
        const lg = new THREE.BufferGeometry();
        lg.setAttribute('position', new THREE.BufferAttribute(this.linePts, 3));
        this.line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0xe8e8e8, transparent: true, opacity: 0.8 }));
        this.line.frustumCulled = false;
        this.group.add(this.line);
        // the bobber: red over white
        this.bobber = new THREE.Group();
        const top = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd8261f, roughness: 0.4 }));
        const bot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4 }));
        this.bobber.add(top, bot);
        this.group.add(this.bobber);
        // the fish on the end of the line, painted
        this.fishCanvas = document.createElement('canvas');
        this.fishCanvas.width = 256; this.fishCanvas.height = 128;
        this.fishTex = new THREE.CanvasTexture(this.fishCanvas);
        this.fishTex.colorSpace = THREE.SRGBColorSpace;
        this.fishMesh = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fishTex, transparent: true, alphaTest: 0.1 }));
        this.fishMesh.visible = false;
        this.group.add(this.fishMesh);
        C.scene.add(this.group);
        this.tip = new THREE.Vector3();
        this.spot = new THREE.Vector3();     // where her bobber floats
        this.castFrom = new THREE.Vector3();
    }

    /** Her hand (where the rod's held) and the rod tip, out towards her bobber. */
    _rodPose() {
        const im = this.ctx.imogen, p = im.pos;
        const dx = this.spot.x - p.x, dz = this.spot.z - p.z, l = Math.hypot(dx, dz) || 1;
        const ux = dx / l, uz = dz / l;
        // held at her side, a bit in front, at waist height
        const hand = _v.set(p.x + ux * 0.25 - uz * 0.28, p.y + 1.0, p.z + uz * 0.25 + ux * 0.28);
        const bend = this.state === 'fight' ? 0.25 + 0.15 * Math.sin(this.t * 17) : 0;
        const tip = this.tip.set(hand.x + ux * 1.6, hand.y + 1.15 - bend, hand.z + uz * 1.6);
        this.rod.position.copy(hand);
        _w.subVectors(tip, hand);
        const len = _w.length();
        this.rod.scale.set(1, len, 1);
        this.rod.quaternion.setFromUnitVectors(_up, _w.divideScalar(len));
        return tip;
    }

    _drawLine(from, to, sag) {
        const n = 12, P = this.linePts;
        for (let i = 0; i < n; i++) {
            const u = i / (n - 1);
            P[i * 3] = from.x + (to.x - from.x) * u;
            P[i * 3 + 1] = from.y + (to.y - from.y) * u - Math.sin(u * Math.PI) * sag;
            P[i * 3 + 2] = from.z + (to.z - from.z) * u;
        }
        this.line.geometry.attributes.position.needsUpdate = true;
        this.line.geometry.computeBoundingSphere();
    }

    /** Somewhere in the water a few metres along from your bobber (and not on top of it). */
    _pickSpot(player, bob) {
        const W = this.ctx.water();
        if (!W) return false;
        const dx = bob.x - player.x, dz = bob.z - player.z, l = Math.hypot(dx, dz) || 1;
        const ux = dx / l, uz = dz / l;
        for (const side of [3.5, -3.5, 5, -5, 2.5, -2.5, 7, -7]) {
            for (const along of [0, 1.5, -1.5]) {
                const x = bob.x - uz * side + ux * along, z = bob.z + ux * side + uz * along;
                const s = W.surfaceAt(x, z);
                if (Number.isFinite(s) && W.depthAt(x, z) > 0.4) { this.spot.set(x, s, z); return true; }
            }
        }
        return false;
    }

    /** Beside you on the bank (dry ground, a couple of metres to one side, looking the way you cast). */
    _station(player, bob) {
        const W = this.ctx.water();
        const dx = bob.x - player.x, dz = bob.z - player.z, l = Math.hypot(dx, dz);
        if (!W || l < 0.5) return null;
        const ux = dx / l, uz = dz / l;
        for (const side of [2, -2, 2.8, -2.8, 1.5, -1.5]) {
            const x = player.x - uz * side, z = player.z + ux * side;
            if (!Number.isFinite(W.surfaceAt(x, z))) return { x, z };
        }
        return null;
    }

    _say() {
        let deck = this._lineDeck;
        if (!deck.length) {
            deck = K.LINES.map((_, i) => i);
            for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
            if (deck[deck.length - 1] === this._lastLine) [deck[0], deck[deck.length - 1]] = [deck[deck.length - 1], deck[0]];
            this._lineDeck = deck;
        }
        const i = deck.pop();
        this._lastLine = i;
        const im = this.ctx.imogen;
        try {
            if (im.voice) im.voice.pause();
            const a = new Audio(K.LINES[i]);
            im.voice = a;
            const p = a.play();
            if (p && p.catch) p.catch(() => {});
        } catch (e) { /* no audio */ }
    }

    _stop() {
        this.state = 'off';
        this.group.visible = false;
        this.fishMesh.visible = false;
    }

    /**
     * @param {number} dt
     * @param {{x,y,z}} player where you are
     * @param {boolean} rodOut your rod's in your hands
     */
    update(dt, player, rodOut) {
        if (!(dt > 0)) return;
        dt = Math.min(dt, 0.1);
        const C = this.ctx, im = C.imogen, F = C.fishing;
        const near = im.active && !im.seated && Math.hypot(im.pos.x - player.x, im.pos.z - player.z) < K.NEAR;
        // you fishing: rod out and a line in the water (or on its way)
        const fishing = rodOut && F && F.state !== 'idle' && F.state !== 'charging';
        if (!rodOut || !near) {
            this.session = false;
            im.holdAt = null;
            if (this.state !== 'off') this._stop();
            return;
        }
        // (stand beside you on the bank while you fish)
        if (this.session && !im.holdAt && F.bobber && F.bobber.visible) im.holdAt = this._station(player, F.bobber.position);
        if (fishing && !this.session) {
            this.session = true;
            this._say();
            this.state = 'rest';
            this.t = 1.2;          // (she says her bit, then casts)
        }
        if (!this.session) return;
        const W = C.water();
        if (!W) return;
        this.t -= dt;
        const time = performance.now() / 1000;
        switch (this.state) {
            case 'rest':
                this.group.visible = true;
                this.bobber.visible = false;
                this.line.visible = false;
                this.fishMesh.visible = this.t > 0 && this._dangle;
                if (this._dangle) { this._rodPose(); this.fishMesh.position.set(this.tip.x, this.tip.y - 0.55 + Math.sin(time * 9) * 0.05, this.tip.z); }
                if (this.t <= 0) {
                    this._dangle = false;
                    this.fishMesh.visible = false;
                    const bob = F.bobber && F.bobber.visible ? F.bobber.position : player;
                    // (beside your bobber; if that's no good right now (you're reeling one in to the bank), her last spot)
                    if (!this._pickSpot(player, bob) && !this._hasSpot) { this.t = 1.5; break; }
                    this._hasSpot = true;
                    this.state = 'cast';
                    this.t = 0.9;
                    this._rodPose();
                    this.castFrom.copy(this.tip);
                }
                break;
            case 'cast': {
                // the bobber flies out on an arc and plops in
                const tip = this._rodPose();
                const u = 1 - Math.max(0, this.t) / 0.9;
                this.bobber.visible = this.line.visible = true;
                this.bobber.position.set(this.castFrom.x + (this.spot.x - this.castFrom.x) * u, this.castFrom.y + (this.spot.y - this.castFrom.y) * u + Math.sin(u * Math.PI) * 2.2, this.castFrom.z + (this.spot.z - this.castFrom.z) * u);
                this._drawLine(tip, this.bobber.position, 0.2);
                if (this.t <= 0) {
                    W.splash(this.spot.x, this.spot.y, this.spot.z, 0.22, true);
                    this.state = 'wait';
                    this.t = K.WAIT[0] + Math.random() * (K.WAIT[1] - K.WAIT[0]);
                    this._nibble = this.t * (0.3 + Math.random() * 0.4);
                }
                break;
            }
            case 'wait': {
                const tip = this._rodPose();
                let dip = 0;
                if (this.t < this._nibble && this.t > this._nibble - 0.35) dip = Math.sin((this._nibble - this.t) / 0.35 * Math.PI) * 0.05;   // a nibble
                else if (this.t <= this._nibble - 0.35 && Math.random() < dt * 0.25) this._nibble = this.t - 0.05 + 0.4;
                this.bobber.position.set(this.spot.x, this.spot.y + 0.01 + Math.sin(time * 2.2) * 0.012 - dip, this.spot.z);
                this._drawLine(tip, this.bobber.position, 0.35);
                if (this.t <= 0) {
                    const depth = W.depthAt(this.spot.x, this.spot.z);
                    const key = Math.floor(this.spot.x / K.POOL_CELL) * 7919 + Math.floor(this.spot.z / K.POOL_CELL);
                    this.fish = pickBite(pondPool(key), 'worm', depth, C.hour());
                    if (!this.fish) { this.t = 6; break; }
                    W.splash(this.spot.x, this.spot.y, this.spot.z, 0.3, true);
                    this.state = 'fight';
                    this.t = K.FIGHT[0] + Math.random() * (K.FIGHT[1] - K.FIGHT[0]) * (1 + this.fish.tier * 0.3);
                }
                break;
            }
            case 'fight': {
                // under it goes, the line taut and jerking, a splash now and then
                const tip = this._rodPose();
                const jerk = Math.sin(time * 13) * 0.25 + Math.sin(time * 7.3) * 0.2;
                this.bobber.position.set(this.spot.x + jerk * 0.3, this.spot.y - 0.08, this.spot.z + Math.cos(time * 9) * 0.25);
                this._drawLine(tip, this.bobber.position, 0.02);
                if (Math.random() < dt * 2.5) W.splash(this.bobber.position.x, this.spot.y, this.bobber.position.z, 0.2 + Math.random() * 0.2, Math.random() < 0.5);
                if (this.t <= 0) {
                    if (Math.random() < K.GET_AWAY) {
                        this.stats.lost++;
                        this._dangle = false;
                        this.state = 'rest';
                        this.t = K.RECAST[0];
                        C.toast(`Imogen's fish got away`, 1800);
                        break;
                    }
                    this._landFish();
                }
                break;
            }
            case 'land': {
                // out of the water and up onto the end of her line
                const tip = this._rodPose();
                const u = 1 - Math.max(0, this.t) / 0.8;
                this.fishMesh.visible = true;
                this.fishMesh.position.set(this.spot.x + (tip.x - this.spot.x) * u, this.spot.y + (tip.y - 0.55 - this.spot.y) * u + Math.sin(u * Math.PI) * 1.2, this.spot.z + (tip.z - this.spot.z) * u);
                this.bobber.position.copy(this.fishMesh.position).y += 0.15;
                this._drawLine(tip, this.bobber.position, 0.02);
                if (this.t <= 0) {
                    this.state = 'rest';
                    this._dangle = true;
                    this.t = K.RECAST[0] + Math.random() * (K.RECAST[1] - K.RECAST[0]);
                }
                break;
            }
        }
    }

    _landFish() {
        const C = this.ctx, f = this.fish, c = rollCatch(f);
        W_splash(C, this.spot, 0.45);
        // paint it (the fish card's drawing)
        const g = this.fishCanvas.getContext('2d');
        g.clearRect(0, 0, 256, 128);
        drawFish(g, f, 128, 64, 220);
        this.fishTex.needsUpdate = true;
        const s = Math.max(0.2, c.cm / 100) * 1.2;
        this.fishMesh.scale.set(s, s / 2, 1);
        this.state = 'land';
        this.t = 0.8;
        this.stats.caught++;
        this.stats.last = { name: f.name, cm: c.cm, kg: c.kg };
        const rar = RARITIES[f.tier];
        const lbs = (c.kg * 2.20462).toFixed(c.kg < 0.5 ? 2 : 1), inch = (c.cm / 2.54).toFixed(1);
        C.toast(`🎣 Imogen caught a ${f.name}! ${inch}" · ${lbs} lb (${rar.name})`, 3800);
    }
}

function W_splash(C, p, k) {
    const W = C.water();
    if (W) W.splash(p.x, p.y, p.z, k, true);
}

const _up = new THREE.Vector3(0, 1, 0);
