/**
 * js/game/imogen.js
 *
 * Imogen: a flat cut-out (imogen.png) that glides over the ground towards you like a Garry's Mod nextbot, always
 * turned to face the camera, never walking, never bobbing. Called from the phone (Contacts → Imogen, game.html):
 * she appears a way off behind you, slides over to you at whatever speed it takes to catch up (even with a car), and
 * says hello (media/imogenIntro.mp3) the first time she reaches you. After that she keeps to your side, a couple of
 * metres off. Buildings: she slides along their walls, and if she's been stuck behind one for a moment she goes
 * through it (as nextbots do).
 *
 * When you get in a car she glides to its passenger door and sits in the passenger seat: the top half of her picture,
 * a child of the car's mesh (so it rides along, seen from the driver's seat and from outside), still turned to the
 * camera. She gets out at the passenger door when you do.
 *
 * Shoot or punch her and she cries out (media/ImogenHurt1-3.mp3). Bullets leave a hole and blood on the picture
 * itself (painted into a canvas copy of it, so it stays on her, sitting or standing): `raycast` hits only where the
 * picture isn't transparent. The tenth bullet is one too many: she says so (media/ImogenKillsYou.mp3) and when she's
 * done saying it, `onKillYou` (game.html pops your head).
 *
 *   const imogen = new Imogen(scene, { ground: (x, z, y) => y, blocked: (x, z) => bool });
 *   imogen.summon(player, cameraYaw);   imogen.update(dt, player, camera, car);   (player: { x, y, z }; car: the
 *   one you're driving, or null)
 */

import * as THREE from 'three';

export const IMOGEN_CONFIG = Object.freeze({
    IMAGE: './imogen.png',
    INTRO: './media/imogenIntro.mp3',
    HURT: ['./media/ImogenHurt1.mp3', './media/ImogenHurt2.mp3', './media/ImogenHurt3.mp3'],
    KILLS_YOU: './media/ImogenKillsYou.mp3',
    // (spelled as the files are: 1-13 "Smalltalk", 14 on "SmallTalk"; a server on Linux minds the case)
    SMALL_TALK: [
        ...Array.from({ length: 13 }, (_, i) => `./media/ImogenSmalltalk${i + 1}.mp3`),
        ...Array.from({ length: 5 }, (_, i) => `./media/ImogenSmallTalk${i + 14}.mp3`)
    ],
    TALK_DIST: 4,           // m: close enough to talk to (E), as with anyone
    // What she says about what you just did (react()): run someone over with her in the car, shoot someone, punch
    // someone who fights back / runs off
    REACTIONS: {
        vehicle: ['./media/VehicleReaction1.mp3', './media/VehicleReaction2.mp3', './media/VehicleReaction3.mp3', './media/VehicleReaction4.mp3'],
        shot: ['./media/ShotReaction1.mp3', './media/ShotReaction2.mp3', './media/ShotReaction3.mp3'],
        fight: ['./media/FightReaction1.mp3', './media/FightReaction2.mp3'],
        runaway: ['./media/FightRunaway.mp3']
    },
    REACT_HOLD: 3,          // s after one starts (or for as long as it's playing) that the same thing again says nothing
    REACT_RANGE: 45,        // m: she has to be with you to see it
    SHOTS_TO_KILL: 10,      // bullets she takes before she kills you
    KILL_MAX_WAIT: 9,       // s: the kill happens by then even if the clip never ends (blocked audio)
    HEIGHT: 2.1,            // m: a touch taller than life, as nextbots are
    SPAWN_DIST: 45,         // m behind you when she's called
    STOP_DIST: 2.3,         // m: how close she comes
    ARRIVE_DIST: 4,         // m: close enough to say hello
    SPEED: 8.5,             // m/s gliding at you on foot (a little quicker than a jog)
    CATCH_UP: 0.9,          // + this much per metre away (so she keeps up with a car)
    MAX_SPEED: 45,
    ACCEL: 14,              // m/s^2
    STUCK_PHASE: 1.2,       // s blocked by a wall before she glides through it
    TELEPORT_DIST: 320,     // m: further than this and she's put back behind you
    VOICE_RANGE: 45,        // m: the hello fades out by this far
    SEAT_SHOWN: 0.5,        // the top this much of the picture shows when she sits (the rest is "in the car")
    SEAT_H: 1.0,            // m from the bottom of what shows (the cabin floor) to the top of her head
    BOARD_DIST: 1.6,        // m from the passenger door (or the car within 3.5 m of her) and she's in
    WALK_SPEED: 3.4,        // m/s walking out of her crater to you (striding)
    WALK_MAX: 30            // s of walking before she gives up and glides
});
const C = IMOGEN_CONFIG;

export class Imogen {
    constructor(scene, { ground = null, blocked = null } = {}) {
        this.scene = scene;
        this.ground = ground;
        this.blocked = blocked;
        this.active = false;
        this.arrived = false;
        this.pos = new THREE.Vector3();
        this.speed = 0;
        this.stuck = 0;
        this.voice = null;
        this.mesh = null;
        this.seatMesh = null;
        this.seated = null;      // the car she's sitting in
        this._aspect = 0.5;
        this._ready = false;
        this._alpha = null;      // the picture's alpha, for hits
        this._ctx = null;        // the canvas the picture (and what's been done to it) is drawn in
        this._hurtAt = 0;
        this._hurtLast = -1;
        this.castT = 0;          // > 0 while she's using a power (the picture swells and shudders)
        this.walking = 0;        // > 0: walking (not gliding) over to you, after she lands (s so far)
        this.holdAt = null;      // { x, z }: stand here instead of following you (beside you on the bank, fishing)
        this.shots = 0;          // bullets taken (SHOTS_TO_KILL and you're dead)
        this._talkLast = -1;
        this._talkDeck = [];     // her small talk, shuffled: every line once before any comes round again
        this._reactDecks = {};   // the same for each kind of reaction
        this._reactLast = {};
        this._reactUntil = 0;    // (performance.now) no new reaction before this
        this._reactVoice = null;
        this.onKillYou = null;   // () => void
        this._killing = false;
        this._build();
    }

    _build() {
        // The picture goes into a canvas (bullet holes and blood are painted onto it). The texture is made once the
        // picture is in: a GPU texture can't change size after its first upload (three.js allocates it immutable)
        const mat = new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.08, side: THREE.DoubleSide, depthWrite: true, toneMapped: false, fog: true, visible: false });
        this._mat = mat;
        this._tex = null;
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0);
            this._ctx = ctx;
            try { this._alpha = ctx.getImageData(0, 0, canvas.width, canvas.height).data; } catch (e) { this._alpha = null; }
            const tex = new THREE.CanvasTexture(canvas);
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = 4;
            this._tex = tex;
            mat.map = tex;
            mat.visible = true;
            mat.needsUpdate = true;
            // (the plane takes the picture's shape)
            this._aspect = img.naturalWidth / img.naturalHeight;
            this.mesh.scale.set(C.HEIGHT * this._aspect, C.HEIGHT, 1);
            this._scaleSeat();
            this._ready = true;
        };
        img.src = C.IMAGE;
        const geo = new THREE.PlaneGeometry(1, 1);
        geo.translate(0, 0.5, 0);   // (origin at her feet)
        this.mesh = new THREE.Mesh(geo, mat);
        this.mesh.name = 'imogen';
        this.mesh.scale.set(C.HEIGHT * 0.5, C.HEIGHT, 1);
        this.mesh.visible = false;
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 2;
        // Sitting: only the top of the picture (its uvs cropped), feet at the bottom edge of what shows
        const sg = new THREE.PlaneGeometry(1, 1);
        sg.translate(0, 0.5, 0);
        const uv = sg.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - C.SEAT_SHOWN + uv.getY(i) * C.SEAT_SHOWN);
        this.seatMesh = new THREE.Mesh(sg, mat);
        this.seatMesh.name = 'imogen_seated';
        this.seatMesh.frustumCulled = false;
        this.seatMesh.visible = false;
        this._scaleSeat();
    }

    _scaleSeat() {
        if (this.seatMesh) this.seatMesh.scale.set(C.SEAT_H / C.SEAT_SHOWN * this._aspect, C.SEAT_H, 1);
    }

    /** Car-space points: the passenger seat (her feet's spot) and just outside the passenger door. */
    _seatLocal(car, out) {
        const e = car.driverEye || { x: -0.4, y: 1.1, z: 0 };
        return out.set(-e.x, e.y + 0.18 - C.SEAT_H, e.z + 0.05);
    }

    _doorWorld(car, out) {
        const e = car.driverEye || { x: -0.4, y: 1.1, z: 0 };
        car.mesh.updateMatrixWorld(true);
        return car.mesh.localToWorld(out.set((car.width || 1.9) / 2 + 0.7, 0, e.z + 0.2));
    }

    /** The picture's alpha (0..1) at uv. */
    _alphaAt(u, v) {
        if (!this._alpha || !this._ctx) return 1;
        const w = this._ctx.canvas.width, h = this._ctx.canvas.height;
        const x = Math.max(0, Math.min(w - 1, Math.floor(u * w))), y = Math.max(0, Math.min(h - 1, Math.floor((1 - v) * h)));
        return this._alpha[(y * w + x) * 4 + 3] / 255;
    }

    /**
     * A shot along (origin, dir) up to `far`: { distance, point, uv } where it meets her (not the see-through parts of
     * the picture), or null.
     */
    raycast(origin, dir, far = 1000) {
        if (!this.active) return null;
        const m = this.seated ? this.seatMesh : this.mesh;
        if (!m.visible || !m.parent) return null;
        _ray.set(origin, dir);
        _ray.near = 0;
        _ray.far = far;
        m.updateWorldMatrix(true, false);
        const hits = _ray.intersectObject(m, false);
        for (const h of hits) if (h.uv && this._alphaAt(h.uv.x, h.uv.y) > 0.3) return { distance: h.distance, point: h.point.clone(), uv: h.uv.clone() };
        return null;
    }

    /** Within `reach` in front of (pos, flat unit fwd), on foot: how far she is, or null. */
    inReach(pos, fwd, reach) {
        if (!this.active || this.seated || !this.mesh.visible) return null;
        const dx = this.pos.x - pos.x, dz = this.pos.z - pos.z, d = Math.hypot(dx, dz);
        if (d > reach || d < 0.05 || (dx * fwd.x + dz * fwd.z) / d < 0.5) return null;
        return d;
    }

    /**
     * She's hurt: a cry (one of the three, never the same twice running, not over the last), and from a bullet (`hit`
     * from raycast) a hole and blood where it went in. A punch (`dir` flat) shoves her back a little.
     */
    hurt(hit, dir, kind = 'shot') {
        const now = performance.now();
        if (kind === 'shot' && hit && hit.uv) this._paintWound(hit.uv.x, hit.uv.y);
        if (this._killing) return;
        if (kind === 'shot' && ++this.shots >= C.SHOTS_TO_KILL) { this._killYou(); return; }
        if (now - this._hurtAt > 450) {
            this._hurtAt = now;
            let i = Math.floor(Math.random() * C.HURT.length);
            if (i === this._hurtLast) i = (i + 1) % C.HURT.length;
            this._hurtLast = i;
            try {
                if (this.voice) this.voice.pause();
                const a = new Audio(C.HURT[i]);
                const p = a.play();
                if (p && p.catch) p.catch(() => {});
                this.voice = a;
                a.addEventListener('ended', () => { if (this.voice === a) this.voice = null; });
            } catch (e) { /* no audio */ }
        }
        if (kind === 'punch' && dir && !this.seated) {
            // knocked back a step (unless there's a wall there)
            const nx = this.pos.x + dir.x * 0.9, nz = this.pos.z + dir.z * 0.9;
            if (!this._isBlocked(nx, nz)) { this.pos.x = nx; this.pos.z = nz; }
            this.speed = 0;
        }
    }

    /** Enough: she tells you, then (when the clip's over) you're dead. */
    _killYou() {
        this._killing = true;
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            this._killing = false;
            this.shots = 0;
            if (this.onKillYou) this.onKillYou();
        };
        const timer = setTimeout(finish, C.KILL_MAX_WAIT * 1000);
        try {
            if (this.voice) this.voice.pause();
            const a = new Audio(C.KILLS_YOU);
            this.voice = a;
            a.addEventListener('ended', () => { if (this.voice === a) this.voice = null; finish(); });
            a.addEventListener('error', finish);
            const p = a.play();
            if (p && p.catch) p.catch(() => setTimeout(finish, 1500));
        } catch (e) { setTimeout(finish, 1500); }
    }

    /** A bullet hole with blood round it and running down from it, painted onto her picture (only where she is). */
    _paintWound(u, v) {
        const ctx = this._ctx;
        if (!ctx) return;
        const w = ctx.canvas.width, h = ctx.canvas.height;
        const x = u * w, y = (1 - v) * h, r = w * 0.022;
        ctx.save();
        ctx.globalCompositeOperation = 'source-atop';   // (on her, not the transparent background)
        // the stain
        for (let k = 0; k < 9; k++) {
            const a = Math.random() * Math.PI * 2, d = r * (0.4 + Math.random() * 1.6);
            ctx.fillStyle = 'rgba(' + (110 + Math.random() * 40 | 0) + ', 0, ' + (Math.random() * 12 | 0) + ', ' + (0.55 + Math.random() * 0.35).toFixed(2) + ')';
            ctx.beginPath();
            ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8, r * (0.35 + Math.random() * 0.8), 0, Math.PI * 2);
            ctx.fill();
        }
        // running down
        for (let k = 0; k < 3; k++) {
            const dx = (Math.random() - 0.5) * r * 1.6, len = r * (2 + Math.random() * 5), wd = r * (0.18 + Math.random() * 0.22);
            ctx.fillStyle = 'rgba(120, 0, 4, 0.85)';
            ctx.fillRect(x + dx - wd / 2, y, wd, len);
            ctx.beginPath();
            ctx.arc(x + dx, y + len, wd * 0.8, 0, Math.PI * 2);
            ctx.fill();
        }
        // the hole
        const g = ctx.createRadialGradient(x, y, 0, x, y, r * 0.75);
        g.addColorStop(0, 'rgba(10, 0, 0, 1)');
        g.addColorStop(0.55, 'rgba(45, 0, 0, 0.95)');
        g.addColorStop(1, 'rgba(90, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r * 0.75, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        if (this._tex) this._tex.needsUpdate = true;
    }

    static canRide(car) {
        return !!(car && car.mesh && !car.isPlane && car.driverEye);
    }

    _sit(car) {
        this.seated = car;
        this.mesh.visible = false;
        this._seatLocal(car, this.seatMesh.position);
        car.mesh.add(this.seatMesh);
        this.seatMesh.visible = true;
        this.speed = 0;
        this.stuck = 0;
    }

    _standUp() {
        const car = this.seated;
        this.seated = null;
        if (this.seatMesh.parent) this.seatMesh.parent.remove(this.seatMesh);
        this.seatMesh.visible = false;
        if (car && car.mesh) {
            this._doorWorld(car, _v);
            this.pos.set(_v.x, this._groundAt(_v.x, _v.z, car.position.y + 1), _v.z);
        }
        this.mesh.visible = this.active;
        this.mesh.position.copy(this.pos);
    }

    _groundAt(x, z, y) {
        const g = this.ground ? this.ground(x, z, y) : 0;
        return Number.isFinite(g) ? g : (y || 0);
    }

    _isBlocked(x, z) {
        return !!(this.blocked && this.blocked(x, z));
    }

    /** She's on her way: appears SPAWN_DIST behind where you're looking (somewhere open) and glides over. */
    summon(player, yaw = 0) {
        if (this.seated) this._standUp();
        // behind the camera: forward is (-sin yaw, -cos yaw)
        const bx = Math.sin(yaw), bz = Math.cos(yaw);
        let sx = player.x + bx * C.SPAWN_DIST, sz = player.z + bz * C.SPAWN_DIST;
        for (let i = 0; i < 12; i++) {
            const a = Math.atan2(bx, bz) + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.45;
            const x = player.x + Math.sin(a) * C.SPAWN_DIST, z = player.z + Math.cos(a) * C.SPAWN_DIST;
            if (!this._isBlocked(x, z)) { sx = x; sz = z; break; }
        }
        this.pos.set(sx, this._groundAt(sx, sz, player.y), sz);
        this.active = true;
        this.arrived = false;
        this.speed = 0;
        this.stuck = 0;
        if (!this.mesh.parent) this.scene.add(this.mesh);
        this.mesh.visible = true;
        this.mesh.position.copy(this.pos);
        if (this.voice) { this.voice.pause(); this.voice = null; }
    }

    /** She uses a power: the picture swells and shudders for a moment. */
    cast() {
        this.castT = 0.6;
    }

    /** Where her eyes are (world), for who she can see. */
    eyes(out) {
        if (this.seated && this.seatMesh.parent) {
            this.seatMesh.updateWorldMatrix(true, false);
            return out.set(0, 0.9, 0).applyMatrix4(this.seatMesh.matrixWorld);
        }
        return out.set(this.pos.x, this.pos.y + C.HEIGHT * 0.9, this.pos.z);
    }

    /** She's landed (the comet, game.html) at `point`: out of the blast she walks over to you. */
    arriveAt(point) {
        if (this.seated) this._standUp();
        this.pos.copy(point);
        this.active = true;
        this.arrived = false;
        this.speed = 0;
        this.stuck = 0;
        this.walking = 0.001;
        if (!this.mesh.parent) this.scene.add(this.mesh);
        this.mesh.visible = true;
        this.mesh.position.copy(this.pos);
        if (this.voice) { this.voice.pause(); this.voice = null; }
    }

    /** How far she is from (x, z) if you could talk to her there (on her feet, with you, not busy killing you), else Infinity. */
    talkDistance(x, z) {
        if (!this.active || this.seated || this._killing || !this.mesh.visible) return Infinity;
        const d = Math.hypot(this.pos.x - x, this.pos.z - z);
        return d <= C.TALK_DIST ? d : Infinity;
    }

    /** The next small-talk line: dealt from a shuffled deck, reshuffled once they've all been said (not starting on the last one). */
    _nextTalk() {
        if (!this._talkDeck.length) {
            const deck = C.SMALL_TALK.map((_, i) => i);
            for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
            if (deck.length > 1 && deck[deck.length - 1] === this._talkLast) [deck[0], deck[deck.length - 1]] = [deck[deck.length - 1], deck[0]];
            this._talkDeck = deck;
        }
        return (this._talkLast = this._talkDeck.pop());
    }

    /** You talk to her: the next of her small-talk lines (all of them before any repeats). Resolves with its length (s). */
    talk() {
        const i = this._nextTalk();
        return new Promise((resolve) => {
            try {
                if (this.voice) this.voice.pause();
                const a = new Audio(C.SMALL_TALK[i]);
                this.voice = a;
                a.addEventListener('loadedmetadata', () => resolve(Number.isFinite(a.duration) ? a.duration : 4), { once: true });
                a.addEventListener('error', () => resolve(0), { once: true });
                a.addEventListener('ended', () => { if (this.voice === a) this.voice = null; });
                const p = a.play();
                if (p && p.catch) p.catch(() => resolve(0));
            } catch (e) { resolve(0); }
        });
    }

    /** Is she here to see what you do (with you, or in your car)? */
    sees(x, z) {
        if (!this.active || this._killing) return false;
        if (this.seated) return true;
        return Math.hypot(this.pos.x - x, this.pos.z - z) < C.REACT_RANGE;
    }

    /**
     * She reacts to what you just did ('vehicle' | 'shot' | 'fight' | 'runaway'): one clip of that kind, dealt from its
     * own shuffled deck (all of them before any repeats). A group run over or shot at once is one reaction: nothing new
     * starts while one is playing or for REACT_HOLD after it began. Returns whether she said something.
     */
    react(kind) {
        const list = C.REACTIONS[kind];
        if (!list || !this.active || this._killing) return false;
        const now = performance.now();
        if (now < this._reactUntil) return false;
        if (this._reactVoice && !this._reactVoice.paused && !this._reactVoice.ended) return false;
        let deck = this._reactDecks[kind];
        if (!deck || !deck.length) {
            deck = list.map((_, i) => i);
            for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
            if (deck.length > 1 && deck[deck.length - 1] === this._reactLast[kind]) [deck[0], deck[deck.length - 1]] = [deck[deck.length - 1], deck[0]];
            this._reactDecks[kind] = deck;
        }
        const i = deck.pop();
        this._reactLast[kind] = i;
        this._reactUntil = now + C.REACT_HOLD * 1000;
        try {
            if (this.voice) this.voice.pause();
            const a = new Audio(list[i]);
            this.voice = this._reactVoice = a;
            a.addEventListener('ended', () => { if (this.voice === a) this.voice = null; });
            const p = a.play();
            if (p && p.catch) p.catch(() => {});
        } catch (e) { return false; }
        return true;
    }

    /** Sends her home. */
    dismiss() {
        if (this.seated) this._standUp();
        this.active = false;
        this.mesh.visible = false;
        if (this.voice) { this.voice.pause(); this.voice = null; }
    }

    _sayHello() {
        try {
            const a = new Audio(C.INTRO);
            a.volume = 1;
            const p = a.play();
            if (p && p.catch) p.catch(() => { /* not allowed yet (no tap since load) */ });
            this.voice = a;
            a.addEventListener('ended', () => { if (this.voice === a) this.voice = null; });
        } catch (e) { /* no audio */ }
    }

    update(dt, player, camera, car = null) {
        if (!this.active || !(dt > 0)) return;
        dt = Math.min(dt, 0.1);
        if (!Imogen.canRide(car)) car = null;
        // riding along: out at the passenger door when you get out (or into another car)
        if (this.seated && this.seated !== car) this._standUp();
        this.castT = Math.max(0, this.castT - dt);
        const cast = this.castT > 0 ? Math.sin(Math.min(1, this.castT / 0.6) * Math.PI) : 0;
        if (this.seated) {
            this._scaleSeat();
            if (cast) this.seatMesh.scale.multiplyScalar(1 + 0.12 * cast);
            if (camera) {
                // turned to the camera about the car's vertical
                _v.copy(camera.position);
                this.seated.mesh.worldToLocal(_v);
                const sp = this.seatMesh.position;
                this._seatLocal(this.seated, sp);
                const dx = _v.x - sp.x, dz = _v.z - sp.z, h = Math.hypot(dx, dz) || 1;
                // (seen from behind, her seat's back would hide her: the cut-out slides back past it, towards the camera)
                if (dz > 0) { const k = dz / h; sp.z += k * 0.75; sp.y += k * 0.14; }
                this.seatMesh.rotation.set(0, Math.atan2(dx, dz), 0);
            }
            if (!this.arrived) { this.arrived = true; this._sayHello(); }
            if (this.voice) this.voice.volume = 1;
            return;
        }
        const p = this.pos;
        // the target: you, or the passenger door of the car you're in
        let tx = player.x, tz = player.z, stopDist = C.STOP_DIST;
        if (this.holdAt && !car) { tx = this.holdAt.x; tz = this.holdAt.z; stopDist = 0.15; }
        if (car) {
            this._doorWorld(car, _door);
            tx = _door.x; tz = _door.z; stopDist = 0;
            const toDoor = Math.hypot(tx - p.x, tz - p.z), toCar = Math.hypot(car.position.x - p.x, car.position.z - p.z);
            if (toDoor < C.BOARD_DIST || toCar < 3.5) { this._sit(car); return; }
        }
        let dx = tx - p.x, dz = tz - p.z;
        let d = Math.hypot(dx, dz);
        if (d > C.TELEPORT_DIST) {
            // left far behind (a fast car, a teleport): she turns up behind you again
            const yaw = camera ? Math.atan2(-(camera.getWorldDirection(_dir).x), -_dir.z) : 0;
            const wasArrived = this.arrived;
            this.summon(player, yaw);
            this.arrived = wasArrived;
            return;
        }
        // speed: straight at you, faster the further away, easing to a stop beside you
        if (this.walking) {
            this.walking += dt;
            if (this.arrived || this.walking > C.WALK_MAX) this.walking = 0;
        }
        let want = d > stopDist ? Math.max(car ? 4 : 0, Math.min(C.MAX_SPEED, C.SPEED + Math.max(0, d - 10) * C.CATCH_UP, (d - stopDist) * 3)) : 0;
        if (this.walking) want = Math.min(want, C.WALK_SPEED);
        this.speed += Math.max(-C.ACCEL * 2.5 * dt, Math.min(C.ACCEL * dt, want - this.speed));
        if (this.speed > 0.01 && d > 1e-3) {
            const step = Math.min(this.speed * dt, Math.max(0, d - stopDist * 0.9));
            const ux = dx / d, uz = dz / d;
            let nx = p.x + ux * step, nz = p.z + uz * step;
            const inside = this._isBlocked(p.x, p.z);   // (already in one: no point stopping her getting out)
            if (!inside && this.stuck < C.STUCK_PHASE && this._isBlocked(nx, nz)) {
                // slide along the wall: whichever axis is free, else the side step
                if (!this._isBlocked(nx, p.z)) nz = p.z;
                else if (!this._isBlocked(p.x, nz)) nx = p.x;
                else {
                    const side = (Math.floor(performance.now() / 2000) % 2) ? 1 : -1;
                    const tx = p.x - uz * side * step, tz = p.z + ux * side * step;
                    if (!this._isBlocked(tx, tz)) { nx = tx; nz = tz; } else { nx = p.x; nz = p.z; }
                }
                this.stuck += dt;
            } else if (!this._isBlocked(nx, nz) || inside) {
                this.stuck = Math.max(0, this.stuck - dt * 2);
            }
            if (this.stuck >= C.STUCK_PHASE && !this._isBlocked(nx, nz)) this.stuck = 0;   // (through it and out the other side)
            p.x = nx; p.z = nz;
        }
        // the ground under her (a bridge deck or a bar's floor when that's where you are)
        const g = this._groundAt(p.x, p.z, p.y + 1);
        d = Math.hypot(player.x - p.x, player.z - p.z);
        const targetY = d < 8 && Math.abs(player.y - g) < 6 ? player.y + (g - player.y) * Math.min(1, (d - C.STOP_DIST) / 6) : g;
        p.y += (targetY - p.y) * Math.min(1, dt * 12);
        this.mesh.position.copy(p);
        this.mesh.scale.set(C.HEIGHT * this._aspect * (1 + 0.15 * cast), C.HEIGHT * (1 + 0.15 * cast), 1);
        if (cast) { this.mesh.position.x += (Math.random() - 0.5) * 0.08 * cast; this.mesh.position.z += (Math.random() - 0.5) * 0.08 * cast; }
        // walking: a step's bob and sway
        let sway = 0;
        if (this.walking && this.speed > 0.3) {
            const ph = this.walking * 7.5;
            this.mesh.position.y += Math.abs(Math.sin(ph)) * 0.07;
            sway = Math.sin(ph) * 0.045;
        }
        // flat to the camera, upright (turned about the vertical only)
        if (camera) this.mesh.rotation.set(0, Math.atan2(camera.position.x - p.x, camera.position.z - p.z), sway);
        this.mesh.updateMatrix();
        this.mesh.updateMatrixWorld(true);
        // hello, the first time she gets to you
        if (!this.arrived && d < C.ARRIVE_DIST) {
            this.arrived = true;
            this._sayHello();
        }
        if (this.voice) this.voice.volume = Math.max(0, Math.min(1, 1 - d / C.VOICE_RANGE));
    }
}

const _ray = new THREE.Raycaster();
const _dir = new THREE.Vector3(), _v = new THREE.Vector3(), _door = new THREE.Vector3();
