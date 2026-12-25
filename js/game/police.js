import * as THREE from 'three';
import { Vehicle } from './vehicle.js';
import { cabinShape } from './carModels.js';

/*
 * Police: crimes, wanted stars and the chase.
 *
 * A chase comes in waves, one tier at a time (POLICE_TIERS): the POLICE (pistols and shotguns,
 * cruisers, roadblocks with spike strips), S.W.A.T. (black gear, SMGs and rifles, armoured trucks,
 * flashbangs), the MILITARY (camo, rifles / LMGs / RPGs / snipers / grenades, army trucks, tanks,
 * attack helicopters) and the FBI (windbreakers, pistols and futuristic weapons: ray guns, plasma
 * rifles, cancer rays, displacers that teleport you to them; they teleport about and fly UFOs).
 * Reinforcements keep coming while you're wanted. Killing a wave's quota clears it: the rest pull
 * out, you get BREAK_TIME to get out of the area and hide, then the next tier comes for you.
 *
 * Hiding: the police only know where you are while one of them can see you (sight range and a
 * clear line of sight, `losCheck`) or hears you shoot. Out of sight they search outward from where
 * you were last seen, and the evade clock only runs while nobody sees you. Lose them and the area
 * stays a wanted zone (`heatZone`, saved): patrols of that tier cruise it, and if one of them (or a
 * beat cop) sees you there, the chase picks up where it left off.
 */

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _down = new THREE.Vector3(0, -1, 0);

// Distance (m) within which a plain officer can see the player (with a clear line of sight)
export const POLICE_SIGHT_RANGE = 60.0;

// The first cruiser of every chase rolls out from this spot (snapped to the nearest road).
export const POLICE_STATION = { x: 0, z: 0 };
const STATION_MIN_PLAYER_DIST = 120.0;
const STATION_MAX_PLAYER_DIST = 700.0;

// s between one agency breaking off and the next arriving: the survivors hold a perimeter far out while
// the next one is called in and stages (the radio says who's coming and roughly when)
export const BREAK_TIME = 75;

/**
 * The chase's tiers (agencies), in order. A wave is one agency's response, and it doesn't end on a kill count:
 * units are dispatched a few at a time (`dispatch`: the first ETA and the gap between units, s) up to the agency's
 * `force` (people on foot it'll commit, vehicles bring them), and the wave breaks when it has lost `quota` of them
 * (aircraft and tanks count 3) or, still holding, after `escalate` s of fighting, when the next agency's called in
 * anyway. `evade`: s out of sight to lose them. `air` at the police tier is the police helicopter (it only watches).
 */
export const POLICE_TIERS = [
    { id: 'police', name: 'POLICE', unit: 'police', quota: 14, force: 22, evade: 40, maxFoot: 10, escalate: 330,
        dispatch: [0, 16, 30], ground: [['cruiser', 1]], air: 'police', maxAir: [0, 0, 0, 1, 1, 1], roadblocks: true },
    { id: 'swat', name: 'S.W.A.T.', unit: 'swat', quota: 18, force: 28, evade: 55, maxFoot: 12, escalate: 360,
        dispatch: [0, 14, 26], ground: [['swat', 3], ['cruiser', 1]], air: 'police', maxAir: [0, 1, 1, 1, 1, 1], roadblocks: true },
    { id: 'military', name: 'MILITARY', unit: 'soldier', quota: 22, force: 34, evade: 65, maxFoot: 14, escalate: 420,
        dispatch: [0, 14, 24], ground: [['army', 3], ['tank', 1.2]], air: 'heli', maxAir: [0, 1, 1, 1, 2, 2], maxTanks: 2 },
    { id: 'fbi', name: 'FBI', unit: 'agent', quota: 24, force: 36, evade: 75, maxFoot: 14, escalate: 420,
        dispatch: [0, 12, 22], ground: [], air: 'ufo', maxAir: [0, 1, 1, 2, 2, 3], teleportIns: true }
];

/** What the radio says, by situation ({tier}, {next}, {eta}, {street} filled in). */
export const RADIO_LINES = {
    dispatch: ['All units, {crime} reported{street}. Suspect last seen on foot.', 'Units in the area, respond to a {crime}{street}.'],
    dispatchCar: ['All units, {crime}{street}. Suspect is mobile.', 'Units respond, {crime}{street}. Suspect fled in a vehicle.'],
    enRoute: ['Copy, en route.', 'Show me responding.', 'Two minutes out.', 'On my way, lights and siren.', 'Copy that, responding.'],
    onScene: ['On scene.', 'Arriving on scene.', 'I\'m out with the suspect.', 'Out of the car.'],
    shotsFired: ['Shots fired! Shots fired!', '10-33, shots fired, need backup!', 'Taking fire, send everybody!'],
    officerDown: ['Officer down! Officer down!', 'We have an officer down!', 'Man down, need EMS!'],
    backup: ['Requesting additional units.', 'Need more units here.', 'Send me another car.'],
    lostSight: ['Lost visual on the suspect.', 'Suspect\'s out of sight.', 'I don\'t have eyes on him.'],
    spotted: ['I\'ve got eyes on the suspect!', 'There he is!', 'Suspect sighted!'],
    perimeter: ['Set up a perimeter, nobody goes in alone.', 'Hold the perimeter. Wait for the team.', 'Pull back and contain.'],
    escalate: ['We\'re outgunned. Requesting {next}.', 'Dispatch, we need {next} out here now.', 'This is beyond us. Get {next} rolling.'],
    nextEta: ['{next} is staging, ETA {eta}.', '{next} rolling, about {eta} out.', 'Copy. {next} en route, {eta}.'],
    nextArrive: ['{tier} on scene, taking over.', '{tier} is here. Everybody else hold the perimeter.', '{tier} moving in.'],
    air: ['Air One overhead.', 'Air support on station.', 'Air One has the area.'],
    lost: ['All units, we\'ve lost him. Keep the area locked down.', 'Suspect\'s gone. Patrols, keep an eye out.'],
    resumed: ['That\'s him! Suspect spotted in the area!', 'I\'ve got the suspect again, all units!'],
    busted: ['Suspect in custody.', 'One in custody, show us clear.']
};

/** What officers shout (game.html shows / voices them). */
export const OFFICER_LINES = {
    stop: ['Police! Stop right there!', 'Stop! Police!', 'Don\'t move!', 'Hey! Stop!'],
    hands: ['Show me your hands!', 'Hands where I can see them!', 'Get on the ground! Now!', 'On your knees!'],
    drop: ['Drop the weapon!', 'Drop it! Drop the gun!', 'Put the gun down! Now!', 'Gun! He\'s got a gun!'],
    shots: ['Shots fired!', 'Contact!', 'He\'s shooting!', 'Get down!'],
    cover: ['Get to cover!', 'Behind the car!', 'Taking cover!', 'Covering!'],
    moving: ['Moving!', 'Moving up!', 'Cover me!', 'I\'m moving!'],
    reload: ['Reloading!', 'Changing mags!', 'I\'m out!'],
    hit: ['I\'m hit!', 'Agh! I\'m hit!', 'I\'m hit, I\'m hit!'],
    down: ['Officer down!', 'Man down!', 'We lost one!'],
    lost: ['Where\'d he go?', 'Lost him!', 'Anyone have eyes?'],
    search: ['Clear!', 'Check that corner.', 'Watch the windows.', 'Stay together.'],
    spot: ['There he is!', 'Got him!', 'Over there!'],
    flee: ['Fall back!', 'Pull back!', 'Get out of there!']
};

/** Foot units: health, run speed (m/s), sight (m), preferred distance band, tactics, weapons (weighted). */
// react: s from first seeing the player to the first shot; settle: s of steady aim to full accuracy; nerve: how
// much incoming fire it takes to pin them down (higher shrugs it off)
export const POLICE_UNITS = {
    police: { hp: 100, run: 6.3, sight: 60, standoff: [9, 24], tactic: 'rush', react: [0.55, 1.2], settle: 2.4, nerve: 0.8,
        weapons: [['pistol', 3], ['shotgun', 1]] },
    swat: { hp: 220, run: 5.8, sight: 65, standoff: [9, 17], tactic: 'squad', throws: 'flashbang', react: [0.35, 0.7], settle: 1.5, nerve: 1.6,
        weapons: [['smg', 3], ['rifle', 2], ['shotgun', 1]] },
    soldier: { hp: 200, run: 5.6, sight: 80, standoff: [13, 28], tactic: 'squad', throws: 'grenade', react: [0.3, 0.65], settle: 1.3, nerve: 2,
        weapons: [['rifle', 5], ['lmg', 1.5], ['smg', 1], ['shotgun', 1], ['pistol', 0.4], ['rpg', 1.5], ['sniper', 1]] },
    agent: { hp: 170, run: 6.2, sight: 70, standoff: [8, 15], tactic: 'squad', teleport: true, react: [0.3, 0.6], settle: 1.2, nerve: 1.8,
        weapons: [['raygun', 4], ['plasma', 3], ['pistol', 1.5], ['cancer', 2], ['displacer', 1.2]] }
};

/** Rounds per magazine and s to reload, per weapon (anything not listed never runs dry). */
export const POLICE_MAGS = {
    pistol: [15, 2.1], civilian: [8, 2.6], shotgun: [6, 4.2], smg: [30, 2.6], rifle: [30, 2.9], lmg: [100, 6.5],
    sniper: [5, 3.6], rpg: [1, 4.5], raygun: [12, 2.2], plasma: [24, 2.4], cancer: [3, 3], displacer: [2, 3]
};

/**
 * What the police shoot. kind: bullet (tracer), bolt (glowing energy ball), rocket (explodes),
 * beam (continuous, `dps` while it's on you). dmg is per hit against the player's 100 hp.
 */
export const POLICE_WEAPONS = {
    pistol: { kind: 'bullet', dmg: 3, burst: 2, gap: 0.3, cd: [1.1, 1.9], spread: 0.035, speed: 75, range: 50, color: 0xffd060, pose: 'pistol', sound: 'pistol' },
    civilian: { kind: 'bullet', dmg: 7, cd: [0.6, 1.5], spread: 0.06, speed: 75, range: 50, color: 0xffd060, pose: 'pistol', sound: 'pistol' },   // (somebody's own gun: worse aim, but they mean it)
    shotgun: { kind: 'bullet', dmg: 1.6, pellets: 6, cd: [1.6, 2.4], spread: 0.09, speed: 65, range: 28, color: 0xffc040, pose: 'shotgun', sound: 'shotgun' },
    smg: { kind: 'bullet', dmg: 1.3, burst: 6, gap: 0.07, cd: [1.0, 1.5], spread: 0.06, speed: 80, range: 45, color: 0xffd060, pose: 'smg', sound: 'smg' },
    rifle: { kind: 'bullet', dmg: 2.2, burst: 3, gap: 0.1, cd: [0.9, 1.5], spread: 0.03, speed: 95, range: 85, color: 0xfff0a0, pose: 'rifle', sound: 'rifle' },
    lmg: { kind: 'bullet', dmg: 1.6, burst: 10, gap: 0.08, cd: [1.8, 2.6], spread: 0.06, speed: 90, range: 85, color: 0xff9a40, pose: 'rifle', sound: 'rifle' },
    sniper: { kind: 'bullet', dmg: 16, cd: [4.0, 6.0], spread: 0.004, speed: 240, range: 190, color: 0xffffff, pose: 'rifle', sound: 'rifle', charge: 1.4, laser: 0xff2020 },
    rpg: { kind: 'rocket', dmg: 30, blast: 5, cd: [6, 9], spread: 0.025, speed: 34, range: 150, color: 0xff7a20, pose: 'tube', sound: 'launch' },
    cannon: { kind: 'rocket', dmg: 45, blast: 6.5, cd: [4.5, 6.5], spread: 0.015, speed: 75, range: 220, color: 0xffb040, shell: true, sound: 'cannon' },
    minigun: { kind: 'bullet', dmg: 1.4, burst: 18, gap: 0.045, cd: [2.0, 3.0], spread: 0.07, speed: 110, range: 140, color: 0xff9a40, sound: 'rifle' },
    heliRocket: { kind: 'rocket', dmg: 30, blast: 5, cd: [5, 8], spread: 0.03, speed: 45, range: 170, color: 0xff7a20, sound: 'launch' },
    raygun: { kind: 'bolt', dmg: 5, cd: [0.9, 1.4], spread: 0.03, speed: 44, range: 60, color: 0x39ff14, pose: 'ray-green', sound: 'zap' },
    plasma: { kind: 'bolt', dmg: 3.5, burst: 3, gap: 0.16, cd: [1.2, 1.8], spread: 0.035, speed: 58, range: 65, color: 0x33aaff, pose: 'ray-blue', sound: 'plasma' },
    cancer: { kind: 'beam', dps: 7, dur: 2.2, cd: [4, 6], range: 36, color: 0xc8ff2a, radiation: 0.45, charge: 0.5, pose: 'ray-lime', sound: 'beam' },
    displacer: { kind: 'bolt', dmg: 2, cd: [7, 10], spread: 0.02, speed: 27, range: 55, color: 0xc040ff, size: 2.4, teleport: true, pose: 'ray-violet', sound: 'displacer' },
    disintegrator: { kind: 'beam', dps: 12, dur: 2.5, cd: [5, 7], range: 150, color: 0xff3af0, charge: 0.9, width: 0.45, sound: 'beam' }
};

const CRIME_WORDS = {
    shooting: 'shots fired', armed_robbery: 'an armed robbery', assault: 'an assault in progress', drug_use: 'a drug complaint',
    officer_killed: 'an officer shot', public_masturbation: 'an indecent exposure', stolen_vehicle: 'a stolen vehicle',
    vehicular_homicide: 'a hit and run with a fatality', spotted: 'the suspect sighted'
};
const setTimeoutSafe = (fn, ms) => { if (typeof setTimeout === 'function') { const t = setTimeout(fn, ms); if (t && t.unref) t.unref(); } };
const rand = (a, b) => a + Math.random() * (b - a);
const pickWeighted = (list) => {
    let total = 0;
    for (const [, w] of list) total += w;
    let r = Math.random() * total;
    for (const [k, w] of list) { r -= w; if (r <= 0) return k; }
    return list[list.length - 1][0];
};

// ------------------------------------------------------------------------------------------------
// Shared meshes
// ------------------------------------------------------------------------------------------------
const officerBodyGeo = new THREE.BoxGeometry(0.5, 1.4, 0.3);
const officerHeadGeo = new THREE.BoxGeometry(0.35, 0.35, 0.35);
const officerHatCrownGeo = new THREE.BoxGeometry(0.38, 0.14, 0.38);
const officerHatBrimGeo = new THREE.BoxGeometry(0.40, 0.03, 0.16);
const officerBadgeGeo = new THREE.BoxGeometry(0.12, 0.12, 0.04);
const officerLegGeo = new THREE.BoxGeometry(0.2, 0.65, 0.22);
const officerArmGeo = new THREE.BoxGeometry(0.12, 0.12, 0.45);
const officerGunGeo = new THREE.BoxGeometry(0.08, 0.12, 0.26);
const tracerGeo = new THREE.BoxGeometry(0.045, 0.045, 1.3);
const boltGeo = new THREE.SphereGeometry(0.17, 10, 8);
const rocketGeo = new THREE.BoxGeometry(0.13, 0.13, 0.7);
const grenadeGeo = new THREE.SphereGeometry(0.09, 8, 6);
// Unit cylinder spanning y 0..1 (beams, lasers) and an open cone with its apex at the origin pointing -y
const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).translate(0, 0.5, 0);
const coneGeo = new THREE.ConeGeometry(1, 1, 18, 1, true).translate(0, -0.5, 0);
const ringGeo = new THREE.CylinderGeometry(1, 1, 1, 18, 1, true).translate(0, 0.5, 0);

const officerNavyUniformMat = new THREE.MeshLambertMaterial({ color: 0x142542 });
const officerPantsMat = new THREE.MeshLambertMaterial({ color: 0x0f1828 });
const officerGoldBadgeMat = new THREE.MeshLambertMaterial({ color: 0xffd700 });
const officerSkinMat = new THREE.MeshLambertMaterial({ color: 0xf1c27d });
const officerBrimMat = new THREE.MeshLambertMaterial({ color: 0x111111 });
const officerGunMat = new THREE.MeshLambertMaterial({ color: 0x222222 });
const UNIT_TINT = { police: 0x142542, swat: 0x17191d, soldier: 0x56613b, agent: 0x161d33 };

const _matCache = new Map();
/** A glowing material (additive for energy, plain for tracers), shared per colour. */
function glowMat(color, additive = true, opacity = 1) {
    const key = `${color}_${additive}_${opacity}`;
    let m = _matCache.get(key);
    if (!m) {
        m = new THREE.MeshBasicMaterial({
            color, transparent: additive || opacity < 1, opacity, depthWrite: !additive,
            blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, side: THREE.DoubleSide, fog: false
        });
        _matCache.set(key, m);
    }
    return m;
}
const rocketMat = new THREE.MeshLambertMaterial({ color: 0x3d4224 });
const grenadeMat = new THREE.MeshLambertMaterial({ color: 0x3f4a2a });
const flashbangMat = new THREE.MeshLambertMaterial({ color: 0x8c8f94 });

// ------------------------------------------------------------------------------------------------
// Sound
// ------------------------------------------------------------------------------------------------
/** Procedural Web Audio siren (`mode` 'wail' for police / SWAT). */
export class PoliceSirenAudio {
    constructor(audioContext = null) {
        this.ctx = audioContext;
        this.osc = null;
        this.gainNode = null;
        this.filterNode = null;
        this.isActive = false;
        this.phase = 0;
    }

    setContext(ctx) {
        if (!this.ctx && ctx) this.ctx = ctx;
    }

    ensureNodes() {
        if (!this.ctx || this.osc) return;
        try {
            this.osc = this.ctx.createOscillator();
            this.osc.type = 'sawtooth';
            this.osc.frequency.setValueAtTime(700, this.ctx.currentTime);
            this.filterNode = this.ctx.createBiquadFilter();
            this.filterNode.type = 'lowpass';
            this.filterNode.frequency.setValueAtTime(2200, this.ctx.currentTime);
            this.gainNode = this.ctx.createGain();
            this.gainNode.gain.setValueAtTime(0, this.ctx.currentTime);
            this.osc.connect(this.filterNode);
            this.filterNode.connect(this.gainNode);
            this.gainNode.connect(this.ctx.destination);
            this.osc.start();
        } catch (e) {
            this.osc = null;
            this.gainNode = null;
        }
    }

    update(dt, isSirenActive, minDistanceToCamera) {
        if (!isSirenActive) {
            if (this.gainNode && this.ctx) this.gainNode.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
            this.isActive = false;
            return;
        }
        if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        this.ensureNodes();
        if (!this.gainNode || !this.osc || !this.ctx) return;
        this.isActive = true;
        this.phase += dt * 3.8;
        const freq = 850 + Math.sin(this.phase) * 200;
        this.osc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.04);
        const maxDist = 85.0;
        const distRatio = Math.max(0, Math.min(1.0, 1.0 - (minDistanceToCamera / maxDist)));
        this.gainNode.gain.setTargetAtTime(0.14 * Math.pow(distRatio, 1.4), this.ctx.currentTime, 0.05);
    }

    stop() {
        if (this.gainNode && this.ctx) this.gainNode.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
        this.isActive = false;
    }
}

/** Synthesized one-shots (energy weapons, teleports, flashbangs) and loops (rotors, UFO hum, beams). */
class PoliceSfx {
    constructor() {
        this.ctx = null;
        this.loops = {};
        this._noise = null;
    }

    setContext(ctx) {
        if (!this.ctx && ctx) this.ctx = ctx;
    }

    _noiseBuf() {
        if (!this._noise) {
            const n = this.ctx.sampleRate;
            this._noise = this.ctx.createBuffer(1, n, n);
            const d = this._noise.getChannelData(0);
            for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
        }
        return this._noise;
    }

    /** A one-shot at volume `vol` (0..1, already scaled by distance). */
    play(kind, vol = 1) {
        const ctx = this.ctx;
        if (!ctx || vol < 0.02 || ctx.state !== 'running') return;
        const t = ctx.currentTime;
        const out = ctx.createGain();
        out.connect(ctx.destination);
        const env = (g, peak, dur, attack = 0.005) => {
            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * vol), t + attack);
            g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        };
        const osc = (type, f0, f1, dur, peak) => {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = type;
            o.frequency.setValueAtTime(f0, t);
            o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
            env(g, peak, dur);
            o.connect(g); g.connect(out);
            o.start(t); o.stop(t + dur + 0.05);
        };
        const noise = (dur, peak, freq, q = 0.8, type = 'bandpass') => {
            const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
            s.buffer = this._noiseBuf();
            f.type = type; f.frequency.value = freq; f.Q.value = q;
            env(g, peak, dur);
            s.connect(f); f.connect(g); g.connect(out);
            s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
        };
        switch (kind) {
            case 'zap': osc('square', 1900, 160, 0.22, 0.12); osc('sine', 3200, 400, 0.15, 0.08); break;
            case 'plasma': osc('sawtooth', 900, 110, 0.2, 0.1); noise(0.12, 0.15, 2400); break;
            case 'displacer': osc('sine', 180, 1500, 0.55, 0.16); osc('triangle', 90, 700, 0.55, 0.1); break;
            case 'teleport': osc('sine', 260, 2600, 0.38, 0.14); noise(0.4, 0.2, 5000, 2); break;
            case 'charge': osc('sawtooth', 120, 900, 0.6, 0.06); break;
            case 'launch': noise(0.45, 0.4, 900, 0.6); osc('sawtooth', 220, 70, 0.4, 0.08); break;
            case 'flash': noise(0.35, 1.2, 1800, 0.3, 'lowpass'); osc('sine', 3900, 3700, 2.8, 0.09); break;
            case 'spikes': noise(0.5, 0.5, 600, 0.5); break;
            case 'radio': noise(0.16, 0.16, 2600, 1.2); osc('square', 1450, 1440, 0.07, 0.03); break;     // (squelch and chirp)
            default: break;
        }
    }

    /** A running loop's level (0 stops it): 'rotor', 'ufo', 'beam'. */
    loop(name, vol) {
        const ctx = this.ctx;
        if (!ctx) return;
        let L = this.loops[name];
        if (!L) {
            if (vol <= 0.01) return;
            try {
                const g = ctx.createGain();
                g.gain.value = 0;
                g.connect(ctx.destination);
                const nodes = [];
                if (name === 'rotor') {
                    // A thumping blade rate on filtered noise
                    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), am = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
                    s.buffer = this._noiseBuf(); s.loop = true;
                    f.type = 'lowpass'; f.frequency.value = 380;
                    lfo.frequency.value = 13; lg.gain.value = 0.5; am.gain.value = 0.5;
                    lfo.connect(lg); lg.connect(am.gain);
                    s.connect(f); f.connect(am); am.connect(g);
                    s.start(); lfo.start();
                    nodes.push(s, lfo);
                } else if (name === 'ufo') {
                    // Two detuned sines with a slow vibrato: the theremin hum
                    const lfo = ctx.createOscillator(), lg = ctx.createGain();
                    lfo.frequency.value = 5.5; lg.gain.value = 14;
                    lfo.connect(lg);
                    for (const f of [196, 199.5, 392]) {
                        const o = ctx.createOscillator(), og = ctx.createGain();
                        o.type = f > 300 ? 'triangle' : 'sine';
                        o.frequency.value = f; og.gain.value = f > 300 ? 0.25 : 0.5;
                        lg.connect(o.frequency);
                        o.connect(og); og.connect(g); o.start();
                        nodes.push(o);
                    }
                    lfo.start();
                    nodes.push(lfo);
                } else {
                    const f = ctx.createBiquadFilter();
                    f.type = 'lowpass'; f.frequency.value = 1100;
                    for (const fr of [110, 166, 331]) {
                        const o = ctx.createOscillator();
                        o.type = 'sawtooth'; o.frequency.value = fr;
                        o.connect(f); o.start();
                        nodes.push(o);
                    }
                    f.connect(g);
                }
                L = this.loops[name] = { g, nodes };
            } catch (e) {
                return;
            }
        }
        L.g.gain.setTargetAtTime(Math.max(0, vol), ctx.currentTime, 0.12);
    }

    stopLoops() {
        for (const k in this.loops) this.loop(k, 0);
    }
}

// ------------------------------------------------------------------------------------------------
// Officers on foot
// ------------------------------------------------------------------------------------------------
/** The simple box officer (used when the game gives no rig factory, e.g. in tests). */
export function createPoliceOfficerMesh(id, unit = 'police') {
    const group = new THREE.Group();
    group.name = `police_officer_${id}`;
    group.userData.isPoliceOfficer = true;
    const uniform = unit === 'police' ? officerNavyUniformMat : new THREE.MeshLambertMaterial({ color: UNIT_TINT[unit] || 0x142542 });

    const body = new THREE.Mesh(officerBodyGeo, uniform);
    body.position.y = 0.95;
    group.add(body);
    const badge = new THREE.Mesh(officerBadgeGeo, officerGoldBadgeMat);
    badge.position.set(0.12, 1.25, 0.16);
    group.add(badge);
    const head = new THREE.Mesh(officerHeadGeo, officerSkinMat);
    head.position.y = 1.82;
    group.add(head);
    const hatCrown = new THREE.Mesh(officerHatCrownGeo, uniform);
    hatCrown.position.set(0, 2.05, 0);
    group.add(hatCrown);
    const hatBrim = new THREE.Mesh(officerHatBrimGeo, officerBrimMat);
    hatBrim.position.set(0, 1.99, -0.22);
    group.add(hatBrim);
    const leftLeg = new THREE.Mesh(officerLegGeo, officerPantsMat);
    leftLeg.position.set(-0.13, 0.32, 0);
    group.add(leftLeg);
    const rightLeg = new THREE.Mesh(officerLegGeo, officerPantsMat);
    rightLeg.position.set(0.13, 0.32, 0);
    group.add(rightLeg);
    const rightArm = new THREE.Mesh(officerArmGeo, uniform);
    rightArm.position.set(0.32, 1.25, -0.2);
    group.add(rightArm);
    const pistol = new THREE.Mesh(officerGunGeo, officerGunMat);
    pistol.name = 'officer_pistol';
    pistol.position.set(0.32, 1.25, -0.48);
    group.add(pistol);
    const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.55, 0.12), uniform);
    leftArm.position.set(-0.32, 0.95, 0);
    group.add(leftArm);
    group.traverse((c) => {
        if (c.isMesh) {
            c.castShadow = true;
            c.receiveShadow = true;
        }
    });
    group.userData.leftLeg = leftLeg;
    group.userData.rightLeg = rightLeg;
    group.userData.pistol = pistol;
    return group;
}

const DEFAULT_RULES = { weaponsFree: true, arrest: false };
const WALK_SPEED = 1.8;             // m/s searching, gun at the low ready

/**
 * An armed unit on foot (police officer, SWAT operator, soldier or FBI agent). It behaves like a person with a
 * gun, not a turret: seeing the player it takes a moment to react, its aim settles the longer it holds still on
 * them and goes to pieces while it moves or is being shot at, it runs for cover (`rules.cover`, picked by the
 * PoliceSystem: the far side of a cruiser, round a corner) and fights from it, rising to fire and ducking back,
 * reloads its magazine, walks a search at the low ready, holds a perimeter, and calls things out (`say`).
 * Without weapons free (nobody's fired on them) police hold the player at gunpoint instead.
 */
export class PoliceOfficer {
    /**
     * @param {Function} [meshFactory] Builds the body (the game passes the jointed NPC rig from pedestrians.js)
     * @param {string} [kind] POLICE_UNITS key
     * @param {string} [weaponId] POLICE_WEAPONS key (else picked from the unit's weapons)
     */
    constructor(id, x, z, yaw, scene = null, meshFactory = null, kind = 'police', weaponId = null) {
        this.id = id;
        this.kind = POLICE_UNITS[kind] ? kind : 'police';
        this.cfg = POLICE_UNITS[this.kind];
        this.weaponId = weaponId && POLICE_WEAPONS[weaponId] ? weaponId
            : (this.kind === 'police' && !weaponId ? (Math.random() < 0.75 ? 'pistol' : 'shotgun') : pickWeighted(this.cfg.weapons));
        const w = POLICE_WEAPONS[this.weaponId];
        this.mesh = meshFactory ? meshFactory(id, this.kind, w.pose || 'pistol') : createPoliceOfficerMesh(id, this.kind);
        this.position = this.mesh.position;
        this.position.set(x, 0, z);
        this.mesh.rotation.y = yaw || 0;

        this.hp = this.cfg.hp;
        this.maxHp = this.cfg.hp;
        this.isPoliceOfficer = true;
        this.isDead = false;
        this.state = 'pursuing'; // 'pursuing' | 'ragdoll' | 'dead' (and the game's 'dying')

        this.speed = this.cfg.run / 60;   // (per 60 Hz step; kept for old callers)
        this.runSpeed = this.cfg.run * rand(0.92, 1.06);
        this.walkPhase = Math.random() * 2.0;
        this.shootCooldown = 0.6 + Math.random() * 0.8;
        this.burstLeft = 0;
        this.burstTimer = 0;
        this.strafeDir = Math.random() < 0.5 ? -1 : 1;
        this.strafeTimer = rand(1.2, 3);
        this.throwCd = rand(6, 12);
        this.wantsThrow = null;
        this.teleportCd = rand(2, 5);
        this.timeUnseen = 0;
        this.reachedGoal = false;

        // How they fight
        const mag = POLICE_MAGS[this.weaponId];
        this.magSize = mag ? mag[0] : Infinity;
        this.mag = this.magSize;
        this.reloadT = 0;
        this.reactT = null;         // s left before they can fire on someone they've just seen
        this.everSeen = false;
        this.settle = 0;            // 0..1 how steady their aim is
        this.suppress = 0;          // 0..1 how pinned down they are
        this.aimMul = 1.6;          // spread multiplier the PoliceSystem uses
        this.ducked = false;        // down behind cover
        this.peekT = rand(0.4, 1.2);
        this.holdT = rand(1.5, 4);  // s before moving to a new spot in the open
        this.reposition = null;
        this.kneeler = Math.random() < (this.kind === 'police' ? 0.3 : 0.65);   // kneels to shoot when holding
        this.stance = 'stand';      // 'stand' | 'kneel' | 'walk' | 'run' (pedestrians.js poses the rig by it)
        this.crouched = false;
        this.aiming = false;
        this.say = null;            // a callout key for the PoliceSystem (OFFICER_LINES)
        this.sayCd = rand(1, 3);
        this.wasHit = false;

        this.ragdollVel = new THREE.Vector3();
        this.ragdollAngVel = new THREE.Vector3();
        this.ragdollDisplacement = 0;
        this.mesh.userData.pedestrian = this;
        if (scene) scene.add(this.mesh);
    }

    get weapon() {
        return POLICE_WEAPONS[this.weaponId];
    }

    /** A callout (kept only if nothing else is waiting and they haven't just spoken). */
    callout(key, force = false) {
        if (!force && (this.say || this.sayCd > 0)) return;
        this.say = key;
        this.sayCd = rand(3, 6);
    }

    /** Rounds snapping past / into cover near them: `k` 0..1. */
    suppressBy(k) {
        const before = this.suppress;
        this.suppress = Math.min(1, this.suppress + k / (this.cfg.nerve || 1));
        this.settle *= 0.6;
        if (k / (this.cfg.nerve || 1) >= 0.3) this._flinch = true;   // (a round that close: down at once, not after the next shot)
        if (before < 0.45 && this.suppress >= 0.45 && Math.random() < 0.5) this.callout('cover');
    }

    /**
     * @param {Object} [rules] { weaponsFree, arrest (this one walks in to cuff them), canSee (has a clear line to the
     *   player; default true), target (where to go when they can't: {x, z}), retreat (pull out), blocked(x, z) (a
     *   wall there), cover ({x, z} to fight from, or null), searching (walk it, gun low), hold (a perimeter post:
     *   stay at `target` and only fire if they come close) }
     */
    update(dt, playerPos, isPlayerInVehicle, scene, onShootCallback, rules = DEFAULT_RULES) {
        if (this.isDead) return;

        if (this.state === 'ragdoll') {
            if (this.ragdollCom) return; // stepped by the game's shared ragdoll solver
            this.mesh.position.x += this.ragdollVel.x * dt;
            this.mesh.position.y += this.ragdollVel.y * dt;
            this.mesh.position.z += this.ragdollVel.z * dt;
            this.ragdollDisplacement += Math.hypot(this.ragdollVel.x * dt, this.ragdollVel.z * dt);
            this.ragdollVel.y -= 24.0 * dt;
            this.mesh.rotation.x += this.ragdollAngVel.x * dt;
            this.mesh.rotation.y += this.ragdollAngVel.y * dt;
            const rest = (this.groundAt ? this.groundAt(this.mesh.position.x, this.mesh.position.z) : 0) + 0.25;
            if (this.mesh.position.y <= rest) {
                this.mesh.position.y = rest;
                this.mesh.rotation.x = Math.PI / 2;
                this.ragdollVel.set(0, 0, 0);
                this.state = 'dead';
                this.isDead = true;
            }
            return;
        }
        if (this.state === 'dying') return;

        const r = rules || DEFAULT_RULES;
        const canSee = r.canSee !== false;
        const cfg = this.cfg;
        const w = this.weapon;
        this.timeUnseen = canSee ? 0 : this.timeUnseen + dt;
        this.throwCd -= dt;
        this.teleportCd -= dt;
        this.sayCd -= dt;
        this.shootCooldown -= dt * (this.suppress > 0.6 ? 0.55 : 1);    // (ready again by the time they come up)
        this.suppress = Math.max(0, this.suppress - dt * 0.28 * (cfg.nerve || 1));
        if (this.hp < this.maxHp * 0.45 && !this.wasHit) {
            this.wasHit = true;
            this.callout('hit', true);
        }

        // Seeing them: a moment to take it in before the first shot (less to pick them up again)
        if (canSee) {
            if (this.reactT === null) {
                const re = cfg.react || [0.5, 1];
                this.reactT = this.everSeen && this.timeUnseenLast < 6 ? rand(0.15, 0.4) : rand(re[0], re[1]);
                if (!this.everSeen && r.weaponsFree) this.callout('spot');
                this.everSeen = true;
            }
            this.reactT -= dt;
        } else if (this.reactT !== null) {
            this.reactT = null;
            this.timeUnseenLast = 0;
            this.settle = 0;
        } else {
            this.timeUnseenLast = (this.timeUnseenLast || 0) + dt;
        }
        if (this.reloadT > 0) {
            this.reloadT -= dt;
            if (this.reloadT <= 0) this.mag = this.magSize;
        }

        const px = this.position.x, pz = this.position.z;
        const pdx = playerPos.x - px, pdz = playerPos.z - pz;
        const pdist = Math.hypot(pdx, pdz) || 0.0001;

        let mvx = 0, mvz = 0, speed = this.runSpeed;
        let faceX = pdx, faceZ = pdz;
        let stance = 'stand';
        let exposed = true;         // up and able to shoot
        let sprinting = false;
        const steer = (tx, tz) => {
            const dx = tx - px, dz = tz - pz, d = Math.hypot(dx, dz) || 1;
            mvx = dx / d; mvz = dz / d;
            return d;
        };

        if (r.retreat) {
            mvx = -pdx / pdist; mvz = -pdz / pdist;
            faceX = mvx; faceZ = mvz;
            stance = 'run';
            sprinting = true;
        } else if (r.hold) {
            // A perimeter post: get there, then wait and watch, kneeling behind what's there
            const t = r.target || playerPos;
            const d = Math.hypot(t.x - px, t.z - pz);
            if (d > 1.5) {
                steer(t.x, t.z);
                speed = canSee ? this.runSpeed * 0.8 : this.runSpeed * 0.65;
                stance = 'run';
                if (!canSee) { faceX = mvx; faceZ = mvz; }
                sprinting = true;
            } else {
                stance = this.kneeler || r.cover ? 'kneel' : 'stand';
                if (!canSee && r.watch) { faceX = r.watch.x - px; faceZ = r.watch.z - pz; }
            }
        } else if (canSee) {
            let lo = cfg.standoff[0], hi = cfg.standoff[1];
            if (this.weaponId === 'sniper') {
                lo = 35; hi = 75;
            } else if (this.weaponId === 'rpg' || this.weaponId === 'cancer') {
                lo = Math.max(lo, this.weaponId === 'rpg' ? 18 : 10);
                hi = Math.min(Math.max(hi, lo + 6), w.range * 0.8);
            }
            if (isPlayerInVehicle) hi = Math.max(hi, 12);
            if (r.weaponsFree === false && cfg.tactic === 'rush') {
                // Nobody's fired: guns on them, closing in carefully, one walks up to cuff them
                if (r.arrest) {
                    if (pdist > 1.8) steer(playerPos.x, playerPos.z);
                    speed = WALK_SPEED * 0.9;
                    stance = 'walk';
                } else if (pdist > 10) {
                    steer(playerPos.x, playerPos.z);
                    speed = pdist > 22 ? this.runSpeed * 0.8 : WALK_SPEED * 1.3;
                    stance = pdist > 22 ? 'run' : 'walk';
                    if (pdist > 22) sprinting = true;
                } else if (pdist < 5.5) {
                    mvx = -pdx / pdist; mvz = -pdz / pdist;
                    speed = WALK_SPEED;
                    stance = 'walk';
                }
                this.ducked = false;
            } else if (r.cover) {
                const c = r.cover;
                const dc = Math.hypot(c.x - px, c.z - pz);
                if (dc > 0.9) {
                    // Into cover: running, gun up only once they're there
                    steer(c.x, c.z);
                    speed = this.runSpeed * (this.suppress > 0.5 ? 1.05 : 0.95);
                    stance = 'run';
                    sprinting = true;
                    if (dc > 3) { faceX = mvx; faceZ = mvz; }
                    if (!this._toCover) { this._toCover = true; if (Math.random() < 0.35) this.callout('moving'); }
                } else {
                    // Behind it: up to shoot for a few seconds, down again, longer when it's getting hot
                    this._toCover = false;
                    this.peekT -= dt;
                    if (this.ducked) {
                        if (this.peekT <= 0 && this.suppress < 0.55 && this.reloadT <= 0) {
                            this.ducked = false;
                            this.peekT = rand(1.8, 4);
                            this.settle *= 0.5;
                            this.shootCooldown = Math.max(this.shootCooldown, rand(0.25, 0.55));   // (finding them again over the top)
                        }
                    } else if (this.peekT <= 0 || this.suppress > 0.75 || (this._flinch && this.suppress >= 0.45) || (this.mag <= 0 && this.reloadT <= 0)) {
                        this.ducked = true;
                        this.peekT = rand(0.9, 2.2) + this.suppress * 2.5;
                        if (this.mag < this.magSize * 0.4 && this.reloadT <= 0) this._startReload();
                    }
                    this._flinch = false;
                    stance = this.ducked ? 'kneel' : (c.low ? 'kneel' : 'stand');
                    exposed = !this.ducked;
                }
            } else {
                this.ducked = false;
                this._toCover = false;
                if (pdist > hi) {
                    steer(playerPos.x, playerPos.z);
                    if (cfg.tactic !== 'rush') {
                        // Spread out on the way in (flanking)
                        mvx += -pdz / pdist * 0.45 * this.strafeDir;
                        mvz += pdx / pdist * 0.45 * this.strafeDir;
                    }
                    // Far off they run in; closing the last stretch it's a walk with the gun up
                    if (pdist > hi + 15) { speed = this.runSpeed * 0.85; stance = 'run'; sprinting = true; } else { speed = WALK_SPEED * 1.35; stance = 'walk'; }
                } else if (pdist < lo) {
                    mvx = -pdx / pdist; mvz = -pdz / pdist;
                    speed = WALK_SPEED * 1.2;
                    stance = 'walk';
                } else if (this.reposition) {
                    // Moving to a new spot: a few quick steps, not a dance
                    const d = steer(this.reposition.x, this.reposition.z);
                    speed = this.runSpeed * 0.7;
                    stance = 'run';
                    sprinting = true;
                    if (d < 0.7 || (this.repositionT -= dt) <= 0) this.reposition = null;
                } else {
                    this.holdT -= dt * (1 + this.suppress * 2);
                    stance = this.kneeler || this.suppress > 0.6 ? 'kneel' : 'stand';
                    if (this.holdT <= 0 && this.weaponId !== 'sniper') {
                        this.holdT = rand(3, 7);
                        const side = Math.random() < 0.5 ? -1 : 1, step = rand(3, 7);
                        let tx = px + (-pdz / pdist) * side * step, tz = pz + (pdx / pdist) * side * step;
                        if (!r.blocked || !r.blocked(tx, tz)) {
                            this.reposition = { x: tx, z: tz };
                            this.repositionT = 3;
                            if (Math.random() < 0.3) this.callout('moving');
                        }
                    }
                }
            }
        } else {
            // Searching: the last place they were seen, then outwards; walked with the gun low unless it's fresh
            this.ducked = false;
            this.reposition = null;
            const t = r.target || playerPos;
            const tdx = t.x - px, tdz = t.z - pz;
            const td = Math.hypot(tdx, tdz);
            if (td > 1.6) {
                mvx = tdx / td; mvz = tdz / td;
                faceX = mvx; faceZ = mvz;
                const hurry = !r.searching || td > 45;
                speed = hurry ? this.runSpeed * 0.78 : WALK_SPEED;
                stance = hurry ? 'run' : 'walk';
                sprinting = hurry;
                this.reachedGoal = false;
            } else {
                this.reachedGoal = true;
                faceX = Math.sin(this.walkPhase * 0.3 + this.timeUnseen * 0.6); faceZ = Math.cos(this.walkPhase * 0.3 + this.timeUnseen * 0.6);   // looking about
                if (Math.random() < dt * 0.08) this.callout('search');
            }
        }
        this.mesh.rotation.y = Math.atan2(faceX, faceZ);

        const ml = Math.hypot(mvx, mvz);
        let moved = false;
        if (ml > 0.001) {
            mvx /= ml; mvz /= ml;
            const step = speed * dt;
            let nx = px + mvx * step, nz = pz + mvz * step;
            if (r.blocked && r.blocked(nx, nz)) {
                let ok = false;
                for (const a of [0.8, -0.8, 1.6, -1.6, 2.4, -2.4]) {
                    const c = Math.cos(a), s = Math.sin(a);
                    const ax = mvx * c - mvz * s, az = mvx * s + mvz * c;
                    const tx = px + ax * step, tz = pz + az * step;
                    if (!r.blocked(tx, tz)) { nx = tx; nz = tz; ok = true; break; }
                }
                if (!ok) { nx = px; nz = pz; this.reposition = null; }
            }
            moved = nx !== px || nz !== pz;
            this.position.x = nx;
            this.position.z = nz;
            this.walkPhase += 0.24;
            if (this.mesh.userData.leftLeg && this.mesh.userData.rightLeg && !this.mesh.userData.rig) {
                this.mesh.userData.leftLeg.rotation.x = Math.sin(this.walkPhase) * 0.5;
                this.mesh.userData.rightLeg.rotation.x = -Math.sin(this.walkPhase) * 0.5;
            }
        } else if (this.mesh.userData.leftLeg && this.mesh.userData.rightLeg && !this.mesh.userData.rig) {
            this.mesh.userData.leftLeg.rotation.x = 0;
            this.mesh.userData.rightLeg.rotation.x = 0;
        }
        if (!moved && (stance === 'walk' || stance === 'run')) stance = 'stand';
        this.stance = stance;
        this.crouched = stance === 'kneel';
        this.aiming = canSee && pdist < w.range && exposed && !sprinting && this.reloadT <= 0;

        // How well they can shoot right now
        if (this.aiming && !moved) this.settle = Math.min(1, this.settle + dt / (cfg.settle || 2));
        else if (moved) this.settle = Math.max(0, this.settle - dt * 0.8);
        this.aimMul = (1.9 - this.settle) * (1 + this.suppress * 1.3) * (moved ? 1.5 : 1) * (this.crouched ? 0.85 : 1);

        const holdingFire = r.hold && pdist > 38;
        if (r.retreat || !canSee || r.weaponsFree === false || holdingFire || !exposed || sprinting) {
            this.burstLeft = 0;
            return;
        }
        // Grenades / flashbangs: from a held position, not on the run
        if (cfg.throws && this.throwCd <= 0 && pdist > 7 && pdist < 28 && !moved) {
            this.throwCd = rand(12, 20);
            this.wantsThrow = cfg.throws;
        }
        if (pdist >= w.range || this.reloadT > 0 || (this.reactT !== null && this.reactT > 0)) return;
        if (this.burstLeft > 0) {
            this.burstTimer -= dt;
            if (this.burstTimer <= 0) {
                this.burstLeft--;
                this.burstTimer = w.gap || 0.1;
                this._shot(onShootCallback, playerPos);
            }
            return;
        }
        if (this.shootCooldown <= 0) {
            if (this.mag <= 0) {
                this._startReload();
                return;
            }
            this.shootCooldown = rand(w.cd[0], w.cd[1]) * (moved ? 1.4 : 1);
            this.burstLeft = Math.min(this.mag, (w.burst || 1)) - 1;
            this.burstTimer = w.gap || 0.1;
            this._shot(onShootCallback, playerPos);
        }
    }

    _shot(cb, playerPos) {
        if (this.mag <= 0) { this.burstLeft = 0; return; }
        this.mag--;
        if (typeof cb === 'function') cb(this, playerPos);
        if (this.mag <= 0) this._startReload();
    }

    _startReload() {
        if (this.reloadT > 0 || this.magSize === Infinity) return;
        const m = POLICE_MAGS[this.weaponId];
        this.reloadT = (m ? m[1] : 2.5) * rand(0.9, 1.15);
        this.burstLeft = 0;
        if (Math.random() < 0.45) this.callout('reload');
    }
}

// ------------------------------------------------------------------------------------------------
// Ground vehicles
// ------------------------------------------------------------------------------------------------
/** A text decal (canvas texture) for vehicle sides; null without a DOM (tests). */
export function textDecal(text, w, h, fg = '#ffffff', bg = null, font = '900 150px Impact, Arial Black, sans-serif') {
    if (typeof document === 'undefined') return null;
    try {
        const cv = document.createElement('canvas');
        cv.width = 512; cv.height = 192;
        const g = cv.getContext('2d');
        if (!g) return null;
        if (bg) { g.fillStyle = bg; g.fillRect(0, 0, 512, 192); }
        g.fillStyle = fg;
        g.font = font;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(text, 256, 100, 490);
        const tex = new THREE.CanvasTexture(cv);
        tex.anisotropy = 4;
        const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: !bg, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
        return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    } catch (e) {
        return null;
    }
}

const VEHICLE_KINDS = {
    cruiser: { model: 'cruiser', color: 0x0f1423, crew: 2, unit: 'police', siren: true, maxSpeed: 26, accel: 11.5, armor: 1 },
    swat: { model: 'panelvan', color: 0x101114, crew: 4, unit: 'swat', siren: true, maxSpeed: 24, accel: 9, armor: 0.35 },
    army: { model: 'pickup', color: 0x4b5320, crew: 4, unit: 'soldier', siren: false, maxSpeed: 23, accel: 8.5, armor: 0.55 },
    tank: { model: 'bigsuv', color: 0x4b5320, crew: 0, unit: 'soldier', siren: false, maxSpeed: 12, accel: 5, armor: 0.06, blastHp: 3 }
};

/**
 * A police ground vehicle: the cruiser (livery, lightbar, push bumper), the SWAT armoured truck,
 * the army transport, or the tank (the car's own body hidden under a hull, tracks and a turret).
 */
export class PoliceVehicle extends Vehicle {
    constructor(id, x, z, yaw, scene, kind = 'cruiser') {
        const k = VEHICLE_KINDS[kind] ? kind : 'cruiser';
        const spec = VEHICLE_KINDS[k];
        super(id, x, z, yaw, spec.color, false, spec.model);
        this.isPolice = true;
        this.isPlayer = false;
        this.policeKind = k;
        this.spec = spec;
        this.armor = spec.armor;
        if (spec.blastHp) this.blastHp = spec.blastHp;
        this.hasSiren = spec.siren;

        this.maxForwardSpeed = spec.maxSpeed;
        this.baseAccel = spec.accel;
        this.stuckTimer = 0;
        this.reverseTimer = 0;
        this.holdDist = 0;          // stop this far from a target on foot (tanks keep their distance)
        this.hasDeployedOfficers = false;
        this.spawnAge = 0;

        if (k === 'cruiser') {
            this._buildPoliceAesthetics();
            this._buildLightbar();
        } else if (k === 'swat') {
            this._buildSwat();
            this._buildLightbar();
        } else if (k === 'army') {
            this._buildArmy();
        } else if (k === 'tank') {
            this._buildTank();
        }
        if (scene) scene.add(this.getMesh());
    }

    _buildPoliceAesthetics() {
        const root = this.getMesh();
        const m = this.model;
        const c = m.cabin;
        const half = m.width / 2;
        const doorZ = cabinShape(m).bPillar;
        const roofF = c.front + c.rakeF, roofR = c.rear - c.rakeR;
        const whiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.45, envMapIntensity: 1.1 });
        const blackMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.32, metalness: 0.45, envMapIntensity: 1.1 });
        const doorH = c.belt - m.ground - 0.3;
        const doorY = m.ground + 0.2 + doorH / 2;
        const leftDoor = new THREE.Mesh(new THREE.BoxGeometry(0.04, doorH, 1.9), whiteMat);
        leftDoor.name = 'police_door_left';
        leftDoor.position.set(-half - 0.005, doorY, doorZ);
        root.add(leftDoor);
        const rightDoor = new THREE.Mesh(new THREE.BoxGeometry(0.04, doorH, 1.9), whiteMat);
        rightDoor.name = 'police_door_right';
        rightDoor.position.set(half + 0.005, doorY, doorZ);
        root.add(rightDoor);
        const roofPanel = new THREE.Mesh(new THREE.BoxGeometry((c.halfW - c.tumble) * 2 - 0.12, 0.012, roofR - roofF - 0.12), whiteMat);
        roofPanel.name = 'police_roof_panel';
        roofPanel.position.set(0, c.roof + 0.04, (roofF + roofR) / 2);
        root.add(roofPanel);
        const pushBumper = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.28, 0.12), blackMat);
        pushBumper.name = 'police_push_bumper';
        pushBumper.position.set(0, 0.42, -m.length / 2 - 0.1);
        root.add(pushBumper);
    }

    _buildSwat() {
        const root = this.getMesh();
        const m = this.model, c = m.cabin, half = m.width / 2;
        const armorMat = new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.6, metalness: 0.5 });
        const steelMat = new THREE.MeshStandardMaterial({ color: 0x2b2f35, roughness: 0.45, metalness: 0.7 });
        // Bolted plates down both flanks, a heavy ram on the nose, grilles over the windscreen
        for (const s of [-1, 1]) {
            const plate = new THREE.Mesh(new THREE.BoxGeometry(0.07, c.belt - m.ground - 0.15, m.length * 0.84), armorMat);
            plate.position.set(s * (half + 0.03), m.ground + (c.belt - m.ground) / 2 + 0.05, 0.05);
            root.add(plate);
            const decal = textDecal('SWAT', 1.9, 0.62);
            if (decal) {
                decal.position.set(s * (half + 0.075), m.ground + (c.belt - m.ground) * 0.6, 0.6);
                decal.rotation.y = s * Math.PI / 2;
                root.add(decal);
            }
        }
        const ram = new THREE.Mesh(new THREE.BoxGeometry(m.width * 0.95, 0.5, 0.25), steelMat);
        ram.position.set(0, 0.6, -m.length / 2 - 0.15);
        root.add(ram);
        for (let i = -3; i <= 3; i++) {
            const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.55, 0.05), steelMat);
            bar.position.set(i * 0.22, c.belt + 0.3, c.front + c.rakeF * 0.5 - 0.05);
            bar.rotation.x = -0.35;
            root.add(bar);
        }
        const roofRack = new THREE.Mesh(new THREE.BoxGeometry(m.width * 0.8, 0.1, m.length * 0.5), steelMat);
        roofRack.position.set(0, c.roof + 0.06, 0.3);
        root.add(roofRack);
    }

    _buildArmy() {
        const root = this.getMesh();
        const m = this.model, c = m.cabin;
        const tarpMat = new THREE.MeshStandardMaterial({ color: 0x5b6339, roughness: 0.95, metalness: 0 });
        const frameMat = new THREE.MeshStandardMaterial({ color: 0x3c4223, roughness: 0.7, metalness: 0.3 });
        const bedLen = Math.max(1.6, m.length / 2 - c.rear + 0.2);
        const tarp = new THREE.Mesh(new THREE.BoxGeometry(m.width * 0.98, 1.35, bedLen), tarpMat);
        tarp.position.set(0, c.belt + 0.6, m.length / 2 - bedLen / 2 - 0.05);
        root.add(tarp);
        const bumper = new THREE.Mesh(new THREE.BoxGeometry(m.width, 0.3, 0.2), frameMat);
        bumper.position.set(0, 0.5, -m.length / 2 - 0.1);
        root.add(bumper);
        for (const s of [-1, 1]) {
            const decal = textDecal('★ U.S. ARMY', 2.1, 0.55, '#e8e4d0');
            if (decal) {
                decal.position.set(s * (m.width * 0.49 + 0.01), c.belt + 0.7, m.length / 2 - bedLen / 2);
                decal.rotation.y = s * Math.PI / 2;
                root.add(decal);
            }
        }
    }

    _buildTank() {
        const root = this.getMesh();
        for (const ch of root.children) ch.visible = false;   // the car under it
        const olive = new THREE.MeshStandardMaterial({ color: 0x4f5a2c, roughness: 0.8, metalness: 0.25 });
        const dark = new THREE.MeshStandardMaterial({ color: 0x23251c, roughness: 0.9, metalness: 0.2 });
        const tank = new THREE.Group();
        tank.name = 'tank_body';
        const hull = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.95, 6.6), olive);
        hull.position.y = 0.95;
        tank.add(hull);
        const glacis = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.5, 1.2), olive);
        glacis.position.set(0, 1.05, -3.3);
        glacis.rotation.x = 0.6;
        tank.add(glacis);
        for (const s of [-1, 1]) {
            const track = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.95, 7.0), dark);
            track.position.set(s * 1.6, 0.5, 0);
            tank.add(track);
            const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 6.6), olive);
            skirt.position.set(s * 2.0, 0.85, 0);
            tank.add(skirt);
            for (let i = 0; i < 6; i++) {
                const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.2, 12), dark);
                wheel.rotation.z = Math.PI / 2;
                wheel.position.set(s * 1.98, 0.42, -2.6 + i * 1.04);
                tank.add(wheel);
            }
        }
        const turret = new THREE.Group();
        turret.position.set(0, 1.45, 0.4);
        const tBody = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.75, 2.9), olive);
        tBody.position.y = 0.38;
        turret.add(tBody);
        const mantlet = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 0.5), olive);
        mantlet.position.set(0, 0.38, -1.6);
        turret.add(mantlet);
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 4.2, 10), dark);
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(0, 0.4, -3.8);
        turret.add(barrel);
        const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.15, 12), olive);
        hatch.position.set(0.5, 0.82, 0.4);
        turret.add(hatch);
        const mg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.9), dark);
        mg.position.set(0.5, 1.05, -0.1);
        turret.add(mg);
        const star = textDecal('★', 0.9, 0.34, '#e8e4d0', null, '900 170px Arial, sans-serif');
        if (star) {
            star.position.set(1.16, 0.4, 0.2);
            star.rotation.y = Math.PI / 2;
            turret.add(star);
        }
        tank.add(turret);
        tank.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });
        root.add(tank);
        this.turret = turret;
        this.turretYaw = 0;
        this.fireCd = rand(2, 4);
        this.mgCd = rand(1, 2);
        this.mgBurst = 0;
        this.mgTimer = 0;
        this.noWindows = true;
        // Collide like what it looks like
        this.length = 6.8;
        this.width = 3.4;
        this.height = 2.4;
        this.radius = 3.8;
        this.circleRadius = 1.7;
        const off = this.length / 2 - this.circleRadius + 0.2;
        this._circleOffsets = [off, 0, -off];
        if (this.collisionCircles) for (const cc of this.collisionCircles) cc.radius = this.circleRadius;
        if (typeof this._syncCollisionCircles === 'function') this._syncCollisionCircles();
    }

    _buildLightbar() {
        const root = this.getMesh();
        const lightbarGroup = new THREE.Group();
        lightbarGroup.name = 'police_lightbar';
        const c = this.model.cabin;
        lightbarGroup.position.set(0, c.roof + 0.08, (c.front + c.rakeF + c.rear - c.rakeR) / 2 - 0.15);
        const mountMat = new THREE.MeshLambertMaterial({ color: 0x222222 });
        const mount = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.26), mountMat);
        mount.name = 'lightbar_mount';
        lightbarGroup.add(mount);
        this.redMat = new THREE.MeshBasicMaterial({ color: 0xff1122 });
        this.redBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.22), this.redMat);
        this.redBeacon.name = 'lightbar_red';
        this.redBeacon.position.set(-0.24, 0.09, 0);
        lightbarGroup.add(this.redBeacon);
        this.blueMat = new THREE.MeshBasicMaterial({ color: 0x1144ff });
        this.blueBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.22), this.blueMat);
        this.blueBeacon.name = 'lightbar_blue';
        this.blueBeacon.position.set(0.24, 0.09, 0);
        lightbarGroup.add(this.blueBeacon);
        root.add(lightbarGroup);
        this.lightbarGroup = lightbarGroup;
        this.strobeTime = 0;
    }

    updateStrobes(dt) {
        if (!this.redMat) return;
        if (this.patrol) {
            this.redMat.color.setHex(0x400505);
            this.blueMat.color.setHex(0x051540);
            return;
        }
        this.strobeTime += dt;
        const phase = Math.floor((this.strobeTime * 1000) / 140) % 4;
        if (phase === 0 || phase === 1) {
            this.redMat.color.setHex(0xff0000);
            this.blueMat.color.setHex(0x051540);
        } else {
            this.redMat.color.setHex(0x400505);
            this.blueMat.color.setHex(0x0066ff);
        }
    }

    updateAI(dt, targetPos, isTargetInVehicle, spatialGrid, roadNetwork) {
        this.updateStrobes(dt);

        if (this.driverDead || this.holdPosition) {
            // Dead driver (or a roadblock): hold the handbrake and pin the car once it has stopped
            this.reverseTimer = 0;
            this.stuckTimer = 0;
            this.setInputs(0, 0, 0, true);
            if (Math.abs(this.speed) < 0.5) {
                this.speed = 0;
                this.velocity.x = 0;
                this.velocity.y = 0;
            }
            this.update(dt, spatialGrid, roadNetwork);
            return;
        }

        const dx = targetPos.x - this.position.x;
        const dz = targetPos.z - this.position.z;
        const dist = Math.hypot(dx, dz);
        const yaw = this.yaw || 0;
        const cosYaw = Math.cos(yaw);
        const sinYaw = Math.sin(yaw);
        const targetForward = -dx * sinYaw - dz * cosYaw;
        const targetRight = dx * cosYaw - dz * sinYaw;
        const angleToTarget = Math.atan2(targetRight, targetForward);

        if (this.reverseTimer > 0) {
            this.reverseTimer -= dt;
            this.setInputs(0, targetRight > 0 ? 1 : -1, 1.0, false);
            this.update(dt, spatialGrid, roadNetwork);
            return;
        }

        const absSpeed = Math.abs(this.speed);
        if (absSpeed < 0.35 && dist > Math.max(3.0, this.holdDist + 2)) {
            this.stuckTimer += dt;
            if (this.stuckTimer > 1.2) {
                this.reverseTimer = 1.0;
                this.stuckTimer = 0;
            }
        } else {
            this.stuckTimer = Math.max(0, this.stuckTimer - dt);
        }

        let steerDemand = Math.max(-1.0, Math.min(1.0, -angleToTarget * 1.8));
        let throttle = 1.0;
        let brake = 0;
        let handbrake = false;

        if (this.holdDist > 0 && dist < this.holdDist) {
            // Far enough: stop here (a tank firing)
            throttle = 0;
            brake = 1;
            handbrake = absSpeed < 1;
            this.stuckTimer = 0;
        } else if (isTargetInVehicle) {
            if (Math.abs(angleToTarget) > 1.0 && absSpeed > 10.0) handbrake = true;
        } else if (dist < (this.stopDist || 22.0)) {
            // On foot: pull up well short of them, angled across the road so the car's cover to get out behind
            // (a felony stop), and never drive at them
            throttle = 0;
            brake = 1.0;
            handbrake = absSpeed < 1.5;
            if (absSpeed > 2 && targetForward > 0) steerDemand = (this.stopSide || (targetRight > 0 ? -1 : 1)) * 0.8;
            this.stuckTimer = 0;
        } else if (dist < 48.0) {
            throttle = absSpeed > 8 ? 0 : 0.4;
            brake = absSpeed > 10 ? 0.6 : 0;
        }
        // Searching: cruising slowly, looking
        if (this.cruise && absSpeed > this.cruise) {
            throttle = 0;
            brake = Math.max(brake, absSpeed > this.cruise + 3 ? 0.5 : 0.15);
        }

        this.setInputs(throttle, steerDemand, brake, handbrake);
        this.update(dt, spatialGrid, roadNetwork);
    }
}

// ------------------------------------------------------------------------------------------------
// Aircraft (attack helicopter, FBI UFO)
// ------------------------------------------------------------------------------------------------
let _buildAircraft = null;
if (typeof window !== 'undefined') {
    import('./aircraft.js').then((m) => { _buildAircraft = m.buildAircraft; }).catch(() => {});
}

function buildHeliMesh(id) {
    if (_buildAircraft) {
        try {
            const a = _buildAircraft('military', 0x39432a, id);
            if (a.interior && a.interior.root) a.interior.root.visible = false;
            return { root: a.root, spinners: a.spinners || [] };
        } catch (e) { /* fall through to the simple one */ }
    }
    const root = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x39432a, roughness: 0.7, metalness: 0.3 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.7, 5.2), mat);
    body.position.y = 1.2;
    root.add(body);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.4, 5), mat);
    tail.position.set(0, 1.6, 4.6);
    root.add(tail);
    const rotor = new THREE.Group();
    rotor.position.y = 2.3;
    for (let i = 0; i < 4; i++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 7.5), mat);
        blade.rotation.y = i * Math.PI / 4;
        rotor.add(blade);
    }
    root.add(rotor);
    return { root, spinners: [{ obj: rotor, axis: 'y', k: 45 }] };
}

function buildUfoMesh() {
    const root = new THREE.Group();
    root.name = 'fbi_ufo';
    const hullMat = new THREE.MeshStandardMaterial({ color: 0xb9c2cf, metalness: 0.92, roughness: 0.22, envMapIntensity: 1.4 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x2c3038, metalness: 0.8, roughness: 0.35 });
    const pts = [
        new THREE.Vector2(0.01, -1.0), new THREE.Vector2(2.4, -0.9), new THREE.Vector2(4.8, -0.45),
        new THREE.Vector2(6.6, 0.0), new THREE.Vector2(4.8, 0.45), new THREE.Vector2(2.6, 0.75), new THREE.Vector2(0.01, 0.8)
    ];
    const saucer = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), hullMat);
    root.add(saucer);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(6.62, 6.62, 0.14, 40, 1, true), darkMat);
    root.add(band);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(2.3, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0x7fe6ff, emissive: 0x1a6070, transparent: true, opacity: 0.55, metalness: 0.1, roughness: 0.05 }));
    dome.position.y = 0.7;
    root.add(dome);
    // The pilot: grey head, big black eyes
    const alienMat = new THREE.MeshLambertMaterial({ color: 0x9aa59a });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), alienMat);
    head.scale.set(1, 1.25, 1);
    head.position.set(0, 1.4, 0);
    root.add(head);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x050505 });
    for (const s of [-1, 1]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), eyeMat);
        eye.scale.set(1.5, 0.8, 0.6);
        eye.position.set(s * 0.17, 1.45, -0.36);
        eye.rotation.z = s * 0.4;
        root.add(eye);
    }
    // Running lights round the rim and the glow underneath
    const lights = [];
    for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const m = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
        const l = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), m);
        l.position.set(Math.cos(a) * 6.0, 0.05, Math.sin(a) * 6.0);
        root.add(l);
        lights.push(m);
    }
    const glow = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.28, 8, 32), glowMat(0x4dff9a, true, 0.9));
    glow.rotation.x = Math.PI / 2;
    glow.position.y = -0.95;
    root.add(glow);
    root.traverse((c) => { if (c.isMesh && c !== glow) c.castShadow = true; });
    return { root, lights, spinners: [] };
}

/** The police helicopter: a light helicopter in the department's colours (it only watches). */
function buildPoliceHeliMesh(id) {
    if (_buildAircraft) {
        try {
            const a = _buildAircraft('light', 0x16233f, id);
            if (a.interior && a.interior.root) a.interior.root.visible = false;
            return { root: a.root, spinners: a.spinners || [] };
        } catch (e) { /* fall through */ }
    }
    const built = buildHeliMesh(id);
    built.root.traverse((c) => { if (c.isMesh && c.material && c.material.color) { c.material = c.material.clone(); c.material.color.setHex(0x16233f); } });
    return built;
}

/** A police aircraft: the police helicopter (watches, lights you up), the military's attack helicopter or the FBI's UFO. */
export class PoliceAircraft {
    constructor(id, kind, x, y, z, scene) {
        this.id = id;
        this.kind = kind === 'ufo' ? 'ufo' : kind === 'police' ? 'police' : 'heli';
        this.unarmed = this.kind === 'police';
        this.isPoliceAircraft = true;
        this.position = new THREE.Vector3(x, y, z);
        this.vel = new THREE.Vector3();
        this.ufo = this.kind === 'ufo';
        this.hp = this.maxHp = this.ufo ? 4500 : this.unarmed ? 1400 : 3000;
        this.radius = this.ufo ? 6.5 : this.unarmed ? 4 : 4.5;
        this.sight = this.ufo ? 170 : this.unarmed ? 170 : 150;
        this.maxSpeed = this.ufo ? 44 : 30;
        this.altitude = this.ufo ? rand(24, 32) : this.unarmed ? rand(55, 70) : rand(30, 38);
        this.alive = true;
        this.dying = false;
        this.yaw = 0;
        this.spin = 0;
        this.orbitA = Math.random() * Math.PI * 2;
        this.orbitDir = Math.random() < 0.5 ? -1 : 1;
        this.fireCd = rand(2, 4);
        this.altCd = rand(4, 7);
        this.dropCd = rand(4, 8);
        this.burstLeft = 0;
        this.burstTimer = 0;
        this.time = Math.random() * 10;
        const built = this.ufo ? buildUfoMesh() : this.unarmed ? buildPoliceHeliMesh(id) : buildHeliMesh(id);
        this.mesh = built.root;
        this.mesh.rotation.order = 'YXZ';
        this.lights = built.lights || null;
        this.spinners = built.spinners || [];
        this.mesh.position.copy(this.position);
        this.mesh.userData.policeAircraft = this;
        // Searchlight / scanner cone down to where it's looking
        this.cone = new THREE.Mesh(coneGeo, glowMat(this.ufo ? 0x7dffb0 : 0xfff2c0, true, this.ufo ? 0.06 : this.unarmed ? 0.075 : 0.05));
        this.cone.renderOrder = 5;
        this.cone.frustumCulled = false;
        this.beam = null;
        this.scene = scene;
        if (scene) {
            scene.add(this.mesh);
            scene.add(this.cone);
        }
    }

    /** ctx: { target, seen, ground(x, z), leaving } */
    update(dt, ctx) {
        this.time += dt;
        const p = this.position;
        const ground = ctx.ground || (() => 0);
        if (this.dying) {
            this.vel.y -= 9.8 * dt;
            this.vel.x *= 0.995; this.vel.z *= 0.995;
            p.addScaledVector(this.vel, dt);
            this.spin += (this.ufo ? 2 : 5) * dt;
            this.mesh.position.copy(p);
            this.mesh.rotation.set(this.ufo ? 0.5 : 0.3, this.yaw + this.spin, this.ufo ? Math.sin(this.time * 4) * 0.4 : 0.2);
            for (const s of this.spinners) s.obj.rotation[s.axis] += s.k * dt * 0.3;
            this.cone.visible = false;
            if (p.y <= ground(p.x, p.z) + 0.8) this.crashed = true;
            return;
        }
        const t = ctx.target;
        let dest;
        if (ctx.leaving) {
            const ax = p.x - t.x, az = p.z - t.z, al = Math.hypot(ax, az) || 1;
            dest = _v1.set(p.x + ax / al * 200, 0, p.z + az / al * 200);
            this.altitude += dt * 6;
        } else {
            const R = ctx.seen ? (this.ufo ? 22 : this.unarmed ? 60 : 40) : (this.ufo ? Math.min(220, 40 + ctx.unseen * 4) : Math.min(160, 30 + ctx.unseen * 2.5));
            this.orbitA += dt * this.orbitDir * (ctx.seen ? (this.ufo ? 0.5 : this.unarmed ? 0.16 : 0.28) : (this.ufo ? 0.35 : 0.18));
            const wob = this.ufo ? Math.sin(this.time * 0.7) * 8 : 0;
            dest = _v1.set(t.x + Math.cos(this.orbitA) * (R + wob), 0, t.z + Math.sin(this.orbitA) * (R + wob));
            this.altCd -= dt;
            if (this.altCd <= 0) {
                this.altCd = rand(4, 8);
                this.altitude = this.ufo ? rand(20, 34) : this.unarmed ? rand(55, 72) : rand(26, 42);
            }
        }
        const gy = Math.max(ground(p.x, p.z), ground(dest.x, dest.z));
        dest.y = gy + this.altitude + (this.ufo ? Math.sin(this.time * 1.7) * 1.2 : 0);
        _v2.subVectors(dest, p).multiplyScalar(0.8);
        if (_v2.length() > this.maxSpeed) _v2.setLength(this.maxSpeed);
        const k = Math.min(1, dt * (this.ufo ? 2.2 : 1.1));
        this.vel.lerp(_v2, k);
        p.addScaledVector(this.vel, dt);
        this.mesh.position.copy(p);

        if (this.ufo) {
            this.spin += dt * 0.9;
            this.mesh.rotation.set(Math.sin(this.time * 1.3) * 0.06 + this.vel.z * 0.004, this.spin, Math.cos(this.time * 1.1) * 0.06 - this.vel.x * 0.004);
            if (this.lights) {
                for (let i = 0; i < this.lights.length; i++) {
                    const on = ((Math.floor(this.time * 10) + i) % 4) === 0;
                    this.lights[i].color.setHSL(((i / this.lights.length) + this.time * 0.15) % 1, 1, on ? 0.75 : 0.35);
                }
            }
        } else {
            // Nose at the player while shooting, else into the wind
            let fx = this.vel.x, fz = this.vel.z;
            if (ctx.seen && !ctx.leaving) { fx = ctx.playerPos.x - p.x; fz = ctx.playerPos.z - p.z; }
            if (Math.hypot(fx, fz) > 0.5) {
                const want = Math.atan2(-fx, -fz);
                let d = want - this.yaw;
                d = Math.atan2(Math.sin(d), Math.cos(d));
                this.yaw += d * Math.min(1, dt * 2);
            }
            const fwd = -(this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw));
            const side = this.vel.x * Math.cos(this.yaw) - this.vel.z * Math.sin(this.yaw);
            this.mesh.rotation.set(-Math.max(-0.35, Math.min(0.35, fwd * 0.012)), this.yaw, -Math.max(-0.3, Math.min(0.3, side * 0.015)));
            for (const s of this.spinners) s.obj.rotation[s.axis] += s.k * dt * 0.5;
        }

        // The searchlight: on the player while they're seen, sweeping where it's searching otherwise
        const aim = ctx.seen && !ctx.leaving ? ctx.playerPos : _v2.set(dest.x - this.vel.x * 0.5, 0, dest.z - this.vel.z * 0.5);
        const ay = ground(aim.x, aim.z);
        const dir = _v2.set(aim.x - p.x, ay - p.y, aim.z - p.z);
        const len = dir.length();
        if (len > 1 && !ctx.leaving) {
            dir.divideScalar(len);
            this.cone.visible = true;
            this.cone.position.copy(p);
            this.cone.position.y -= this.ufo ? 0.9 : 0.6;
            this.cone.quaternion.setFromUnitVectors(_down, dir);
            const spread = this.ufo ? 0.16 : this.unarmed ? 0.06 : 0.1;
            this.cone.scale.set(len * spread, len, len * spread);
        } else {
            this.cone.visible = false;
        }
    }

    dispose() {
        if (this.scene) {
            this.scene.remove(this.mesh);
            this.scene.remove(this.cone);
        }
    }
}

// ------------------------------------------------------------------------------------------------
// The system
// ------------------------------------------------------------------------------------------------
const ZONE_KEY = 'kajsim.heatZone.v1';

export class PoliceSystem {
    constructor(scene, spatialGrid, roadNetwork, audioContext = null) {
        this.scene = scene;
        this.spatialGrid = spatialGrid;
        this.roadNetwork = roadNetwork;

        this.disabled = false;
        this.wantedLevel = 0;
        this.policeCars = [];
        this.officers = [];
        this.aircraft = [];
        this.policeProjectiles = [];
        this.beams = [];
        this.fx = [];
        this.spikeStrips = [];
        this.pendingShots = [];

        this.wantedCooldown = 0;
        this.spawnTimer = 0;
        this.airTimer = 0;
        this.teleportTimer = 0;
        this.roadblockTimer = 20;
        this.chaseTime = 0;
        this.stationDispatched = false;
        this.policeHaveArrived = false;
        this.isEvading = false;
        this.canSeePlayer = false;
        this.isBusted = false;
        this.bustedTimer = 0;
        this.bustedOverlayTimer = 0;
        this.lastCrimeType = null;
        this.crimeHistory = [];

        // Waves
        this.tier = 0;
        this.waveNumber = 1;
        this.waveKills = 0;
        this.fbiCycle = 0;
        this.phase = 'active';      // 'active' | 'break' (the survivors hold a perimeter, the next agency's coming)
        this.breakTimer = 0;
        this.waveTime = 0;          // s of this agency's fight since it got there
        this.waveCommitted = 0;     // people on foot it has sent so far (POLICE_TIERS force)
        this.dispatchT = 0;         // s to the next unit sent
        this.dispatchBurst = 0;     // units still to go out in the first call's burst
        this.radioLog = [];
        this.lastRadio = '';
        this.onRadio = null;                  // (who, text) a radio line
        this.onOfficerSay = null;             // (officer, text, key) a shout
        this.playerArmed = false;             // the game sets these each frame: a gun out,
        this.playerAimDir = null;             // and where it's pointing (a unit vector)
        this._aimedAtT = 0;
        this._sayGap = 0;
        this._coverBudget = 0;
        // Where the police think the player is
        this.lastKnown = new THREE.Vector3();
        this.lastKnownStamp = 0;
        this.unseenTime = 0;
        this.radiation = 0;
        this.heatZone = this._loadZone();
        this.inHeatZone = false;
        this.zoneTimer = 0;

        // Crimes the police didn't see get reported by a caller first: game.html's witnesses (witnesses.js) when
        // `onWitnessed(type, pos)` is set (it says whether anyone saw it; the call reports it with reportCrime), else
        // the old fixed delay (reportDelay)
        this.reportDelay = null;
        this.pendingReport = null;
        this.onCrimeReported = null;
        this.onWitnessed = null;
        this.onFlushWitnessed = null;
        this.carIdCounter = 1;
        this.officerIdCounter = 1;

        // Hooks set by the game
        this.onDamagePlayer = null;
        this.createBloodPoolCallback = null;
        this.createOfficerMesh = null;        // (seed, unit, gun) -> rig
        this.onOfficerKilled = null;
        this.onPlayOfficerGunSound = null;    // (sound, distance)
        this.bulletRaycast = null;            // (from, dir, len) -> hit | null
        this.onBulletImpact = null;
        this.losCheck = null;                 // (from, to) -> true when nothing's in between
        this.blocked = null;                  // (x, z) -> a wall there
        this.groundAt = null;                 // (x, z) -> ground height
        this.onExplosion = null;              // (x, y, z, radius, damage)
        this.onFlash = null;                  // (strength 0..1)
        this.onRadiation = null;              // (level 0..1), every frame
        this.onTeleportPlayer = null;         // (x, z) -> moved them (on foot)
        this.onEmp = null;                    // (vehicle) their car's knocked out
        this.onSpikes = null;                 // (vehicle) tyres shredded
        this.watchers = null;                 // () -> [{x, y, z}] beat cops who'd recognise them
        this.onBusted = null;

        this.sirenAudio = new PoliceSirenAudio(audioContext);
        this.sfx = new PoliceSfx();
        if (audioContext) this.sfx.setContext(audioContext);

        this._time = 0;
        this._playerEye = new THREE.Vector3();
        this._lastPlayer = null;
        this._playerVel = new THREE.Vector3();
        this._playerInVehicle = false;
        this._losBudget = 0;
        this.hudElements = this._findHUDElements();
        this.updateHUD();
    }

    // --------------------------------------------------------------------------------------------
    // HUD
    // --------------------------------------------------------------------------------------------
    _findHUDElements() {
        if (typeof document === 'undefined') return null;
        return {
            container: document.getElementById('wanted-hud'),
            title: document.getElementById('wanted-title'),
            stars: document.querySelectorAll('.wanted-star'),
            busted: document.getElementById('busted-overlay')
        };
    }

    // The police radio: what dispatch and the units say, a few lines under the wanted stars (no big banners).
    _radioEls() {
        if (typeof document === 'undefined' || !document.body) return null;
        if (this._radioBox) return this._radioBox;
        const box = document.createElement('div');
        box.id = 'police-radio';
        box.style.cssText = 'display:none;box-sizing:border-box;max-width:min(340px,42vw);padding:6px 10px;border-radius:var(--ui-radius,6px);' +
            'background:var(--ui-bg,rgba(0,0,0,0.6));color:var(--ui-fg,#fff);font:12px/1.35 var(--ui-font,system-ui,sans-serif);pointer-events:none;text-align:left;';
        const parent = document.getElementById('hud-tr');
        const anchor = document.getElementById('wanted-hud');
        if (parent && anchor && anchor.parentNode === parent) parent.insertBefore(box, anchor.nextSibling);
        else {
            box.style.position = 'fixed'; box.style.top = '120px'; box.style.right = '14px'; box.style.zIndex = '60';
            document.body.appendChild(box);
        }
        this._radioBox = box;
        return box;
    }

    /** A line on the radio: `who` (DISPATCH, a unit's call sign) and the words; {next} etc. filled in. */
    radio(who, text) {
        if (!text) return;
        const line = { who, text, t: 9 };
        this.lastRadio = `${who}: ${text}`;
        this.lastBanner = this.lastRadio;
        this.radioLog.push(line);
        if (this.radioLog.length > 4) this.radioLog.shift();
        this._radioDirty = true;
        if (this._time - (this._radioSfxAt || -9) > 0.6) {
            this._radioSfxAt = this._time;
            this.sfx.play('radio', 0.7);
        }
        if (typeof this.onRadio === 'function') this.onRadio(who, text);
    }

    /** A line from RADIO_LINES[key]. */
    radioSay(who, key, vars = {}) {
        const list = RADIO_LINES[key];
        if (!list) return;
        let s = list[(Math.random() * list.length) | 0];
        s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : ''));
        this.radio(who, s);
    }

    _unitCall() {
        const n = 10 + ((this.carIdCounter * 7) % 40);
        return this.tier === 1 ? `SWAT ${1 + (this.carIdCounter % 4)}` : this.tier === 2 ? `GUARD ${2 + (this.carIdCounter % 6)}-${1 + (this.carIdCounter % 3)}`
            : this.tier === 3 ? `AGENT ${n}` : `UNIT ${n}`;
    }

    _updateRadio(dt) {
        let changed = this._radioDirty;
        for (let i = this.radioLog.length - 1; i >= 0; i--) {
            const l = this.radioLog[i];
            l.t -= dt;
            if (l.t <= 0) { this.radioLog.splice(i, 1); changed = true; }
        }
        if (!changed) return;
        this._radioDirty = false;
        const box = this._radioEls();
        if (!box) return;
        if (!this.radioLog.length) { box.style.display = 'none'; return; }
        box.style.display = 'block';
        box.innerHTML = '';
        for (const l of this.radioLog) {
            const row = document.createElement('div');
            const who = document.createElement('b');
            who.textContent = `${l.who}: `;
            who.style.cssText = 'font-size:10px;letter-spacing:1px;opacity:0.7;';
            row.appendChild(who);
            row.appendChild(document.createTextNode(l.text));
            box.appendChild(row);
        }
    }

    /** (Kept for old callers: big text is now a radio line.) */
    showBanner(text, sub = '') {
        this.radio('DISPATCH', sub ? `${text} ${sub}` : text);
    }

    updateHUD() {
        if (!this.hudElements) this.hudElements = this._findHUDElements();
        const h = this.hudElements;
        if (!h || !h.container) return;
        const zoneOnly = this.wantedLevel <= 0 && this.heatZone && this.inHeatZone;
        if (this.wantedLevel <= 0 && !zoneOnly) {
            h.container.style.display = 'none';
            return;
        }
        h.container.style.display = 'block';
        h.container.style.opacity = zoneOnly ? '0.6' : '1';
        const stars = zoneOnly ? this.heatZone.stars : this.wantedLevel;
        if (h.stars) {
            for (let s = 0; s < h.stars.length; s++) h.stars[s].classList.toggle('active', s + 1 <= stars);
        }
        if (h.title) {
            const tier = POLICE_TIERS[zoneOnly ? this.heatZone.tier : this.tier];
            let text;
            if (zoneOnly) text = `WANTED ZONE · ${tier.name} · STAY OUT OF SIGHT`;
            else if (this.phase === 'break') text = `PERIMETER · ${this._nextTierName()} STAGING`;
            else if (this.isEvading) text = `${tier.name} SEARCHING · HIDE ${Math.ceil(this.wantedCooldown)}s`;
            else if (!this.policeHaveArrived) text = `${tier.name} RESPONDING`;
            else text = `${tier.name} · ${this._liveFoot()} ON SCENE`;
            if (h.title.textContent !== text) h.title.textContent = text;
        }
    }

    setAudioContext(ctx) {
        this.sirenAudio.setContext(ctx);
        this.sfx.setContext(ctx);
    }

    isSirenActive() {
        return this.sirenAudio.isActive;
    }

    // --------------------------------------------------------------------------------------------
    // Crimes and the wanted level
    // --------------------------------------------------------------------------------------------
    /** The player fired a gun: police around may shoot back, and anyone in earshot knows where they are. */
    playerFired(origin = null, dir = null) {
        if ((this.wantedLevel > 0 || this.officers.length) && !this.weaponsFree) {
            this.weaponsFree = true;
            const o = this._nearestOfficer();
            if (o) { o.callout('shots', true); this.radioSay(this._unitCall(), 'shotsFired'); }
        }
        // Rounds going past or near them: officers duck and their aim goes
        if (origin && dir) {
            for (const o of this.officers) {
                if (o.isDead || o.state === 'ragdoll' || o.state === 'dying') continue;
                const ox = o.position.x - origin.x, oy = (o.position.y + 1.1) - origin.y, oz = o.position.z - origin.z;
                const t = ox * dir.x + oy * dir.y + oz * dir.z;
                if (t < 0 || t > 160) continue;
                const miss = Math.hypot(ox - dir.x * t, oy - dir.y * t, oz - dir.z * t);
                if (miss < 3.5) o.suppressBy((1 - miss / 3.5) * 0.45 + 0.08);
            }
        }
        if (this.wantedLevel > 0 && this._lastPlayer && this.phase === 'active') {
            const p = this._lastPlayer;
            const heard = (q) => Math.hypot(q.x - p.x, q.z - p.z) < 110;
            if (this.officers.some((o) => !o.isDead && heard(o.position)) || this.policeCars.some((c) => !c.driverDead && heard(c.position)) ||
                this.aircraft.some((a) => a.alive && heard(a.position))) {
                this._setLastKnown(p);
                this.wantedCooldown = Math.min(this._evadeTime(), this.wantedCooldown + 8);
            }
        }
    }

    pardon(ms) {
        this.pardonUntil = Math.max(this.pardonUntil || 0, Date.now() + ms);
    }

    get pardoned() {
        return Date.now() < (this.pardonUntil || 0);
    }

    triggerCrime(type, pos = null) {
        if (this.disabled || this.pardoned || this._selfInflicted) return;
        const crime = { type, pos: pos ? { x: pos.x, y: pos.y, z: pos.z } : null, time: Date.now() };
        this.crimeHistory.push(crime);
        if (this.crimeHistory.length > 200) this.crimeHistory.splice(0, 100);

        if (this.wantedLevel === 0 && this.onWitnessed && type !== 'officer_killed') {
            // nobody official saw it: whoever did may call it in (nobody, and it's never reported)
            if (this.onWitnessed(type, crime.pos)) {
                const p = this.pendingReport;
                if (p) p.level = Math.min(5, p.level + 1);
                else this.pendingReport = { type, pos: crime.pos, level: 1, timer: 0, callAt: Infinity, dispatchAt: Infinity, called: false, witnessed: true };
            }
            return;
        }
        if (this.wantedLevel === 0 && this.reportDelay && type !== 'officer_killed') {
            const p = this.pendingReport;
            if (p) {
                p.level = Math.min(5, p.level + 1);
            } else {
                const d = this.reportDelay;
                const callAt = d.callMin + Math.random() * (d.callMax - d.callMin);
                this.pendingReport = { type, pos: crime.pos, level: 1, timer: 0, callAt, dispatchAt: callAt + d.dispatchAfterCall, called: false };
            }
            return;
        }

        this.lastCrimeType = type;
        const fresh = this.wantedLevel === 0;
        if (fresh) {
            this._startChase(pos, type === 'officer_killed' ? 2 : 1);
        } else {
            const before = this.wantedLevel;
            this.wantedLevel = Math.min(5, this.wantedLevel + 1);
            this.wantedCooldown = this._evadeTime();
            this.isEvading = false;
            if (pos) this._setLastKnown(pos);
            if (this.wantedLevel > before) this._requestBackup();
        }
        this.isBusted = false;
        this._syncPoliceFleet(pos);
        this.updateHUD();
    }

    /** A witness's call got through (witnesses.js): the police are sent. */
    reportCrime(type, pos, level = 1) {
        if (this.disabled) return;
        const p = this.pendingReport;
        this.pendingReport = { type, pos, level: Math.max(level, p ? p.level : 1), timer: 0, callAt: 0, dispatchAt: 0, called: true };
        this._dispatchReport(pos);
    }
    /** Nobody's left to call it in. */
    dropReport() { this.pendingReport = null; }

    _updatePendingReport(dt, playerPos) {
        const p = this.pendingReport;
        if (p.witnessed) return;          // (the witnesses' calls decide)
        p.timer += dt;
        if (!p.called && p.timer >= p.callAt) {
            p.called = true;
            if (typeof this.onCrimeReported === 'function') this.onCrimeReported(p.type, p.pos);
        }
        if (p.timer >= p.dispatchAt) this._dispatchReport(playerPos);
    }

    flushPendingReport(playerPos = null) {
        const p = this.pendingReport;
        if (!p) return false;
        if (p.witnessed && typeof this.onFlushWitnessed === 'function') this.onFlushWitnessed();
        if (!p.called && !p.witnessed && typeof this.onCrimeReported === 'function') this.onCrimeReported(p.type, p.pos);
        p.called = true;
        this._dispatchReport(playerPos || p.pos);
        return true;
    }

    _dispatchReport(playerPos) {
        const p = this.pendingReport;
        this.pendingReport = null;
        this.lastCrimeType = p.type;
        const pos = playerPos || p.pos;
        if (this.wantedLevel === 0) this._startChase(pos, p.level);
        else this.wantedLevel = Math.min(5, Math.max(this.wantedLevel, p.level));
        this.wantedCooldown = this._evadeTime();
        this.isEvading = false;
        this.isBusted = false;
        this._syncPoliceFleet(pos);
        this.updateHUD();
    }

    /** A new chase from nothing: the police tier, wave 1. */
    _startChase(pos, stars) {
        this.wantedLevel = Math.max(1, Math.min(5, stars));
        this.tier = 0;
        this.waveNumber = 1;
        this.waveKills = 0;
        this.fbiCycle = 0;
        this.phase = 'active';
        this.chaseTime = 0;
        this.unseenTime = 0;
        this.policeHaveArrived = false;
        this.isEvading = false;
        if (pos) this._setLastKnown(pos);
        this.wantedCooldown = this._evadeTime();
        this._beginWave();
        const crime = CRIME_WORDS[this.lastCrimeType] || 'disturbance';
        this.radioSay('DISPATCH', this._playerInVehicle ? 'dispatchCar' : 'dispatch', { crime, street: '' });
        setTimeoutSafe(() => { if (this.wantedLevel > 0 && this.tier === 0) this.radioSay(this._unitCall(), 'enRoute'); }, 2200);
    }

    /** A wave's numbers back to the start; the first call sends a few units close together. */
    _beginWave() {
        const tier = this._tierCfg();
        this.waveTime = 0;
        this.waveCommitted = 0;
        this.waveKills = 0;
        this.dispatchT = tier.dispatch ? tier.dispatch[0] : 0;
        this.dispatchBurst = (this.tier === 0 ? 2 : 2) + Math.floor(this.wantedLevel / 2);
    }

    setWantedLevel(level, pos = null) {
        if (this.disabled) level = 0;
        if (this.pardoned && level > this.wantedLevel) return;
        const lv = Math.max(0, Math.min(5, Math.floor(level)));
        if (lv === 0) {
            this.clearWantedLevel();
            return;
        }
        if (this.wantedLevel === 0) this._startChase(pos || this._lastPlayer, lv);
        else if (lv > this.wantedLevel) this._requestBackup(lv - this.wantedLevel);
        this.wantedLevel = lv;
        this.wantedCooldown = this._evadeTime();
        this.isEvading = false;
        this._syncPoliceFleet(pos || this._lastPlayer);
        this.updateHUD();
    }

    setDisabled(disabled) {
        this.disabled = !!disabled;
        if (this.disabled) {
            // (a 911 call being made about you ends there: witnesses.js)
            if (typeof this.onFlushWitnessed === 'function') this.onFlushWitnessed();
            this.clearWantedLevel();
            this.clearHeatZone();
        }
    }

    /** Ends the chase and takes every unit away (the wanted zone, if any, stays). */
    clearWantedLevel() {
        this.pendingReport = null;
        this.weaponsFree = false;
        this.gunpointTime = 0;
        this.wantedLevel = 0;
        this.wantedCooldown = 0;
        this.spawnTimer = 0;
        this.airTimer = 0;
        this.chaseTime = 0;
        this.stationDispatched = false;
        this.policeHaveArrived = false;
        this.isEvading = false;
        this.canSeePlayer = false;
        this.bustedTimer = 0;
        this.tier = 0;
        this.waveNumber = 1;
        this.waveKills = 0;
        this.phase = 'active';
        this.breakTimer = 0;
        this.unseenTime = 0;
        this._removeAllUnits();
        this.sirenAudio.stop();
        this.sfx.stopLoops();
        this.updateHUD();
    }

    _removeAllUnits() {
        for (const pc of this.policeCars) if (this.scene) this.scene.remove(pc.getMesh());
        this.policeCars = [];
        for (const off of this.officers) if (this.scene) this.scene.remove(off.mesh);
        this.officers = [];
        for (const a of this.aircraft) a.dispose();
        this.aircraft = [];
        for (const p of this.policeProjectiles) if (this.scene) this.scene.remove(p.mesh);
        this.policeProjectiles = [];
        for (const b of this.beams) if (this.scene) this.scene.remove(b.mesh);
        this.beams = [];
        for (const s of this.spikeStrips) if (this.scene) this.scene.remove(s.mesh);
        this.spikeStrips = [];
        for (const f of this.fx) if (this.scene) this.scene.remove(f.mesh);
        this.fx = [];
        this.pendingShots = [];
    }

    /** Things got worse: more units sent out soon (if the agency has any left to send). */
    _requestBackup(n = 1) {
        if (this.phase !== 'active') return;
        this.dispatchBurst = Math.min(4, this.dispatchBurst + n);
        this.dispatchT = Math.min(this.dispatchT, rand(2, 5));
        if (this.policeHaveArrived && this._time - (this._backupSaid || -99) > 25) {
            this._backupSaid = this._time;
            this.radioSay(this._unitCall(), 'backup');
        }
    }

    _nearestOfficer(maxD = Infinity) {
        const p = this._lastPlayer;
        if (!p) return null;
        let best = null, bd = maxD;
        for (const o of this.officers) {
            if (o.isDead || o.state === 'ragdoll' || o.state === 'dying' || o.leaving) continue;
            const d = Math.hypot(o.position.x - p.x, o.position.z - p.z);
            if (d < bd) { bd = d; best = o; }
        }
        return best;
    }

    // --------------------------------------------------------------------------------------------
    // Waves
    // --------------------------------------------------------------------------------------------
    _tierCfg() {
        return POLICE_TIERS[Math.max(0, Math.min(POLICE_TIERS.length - 1, this.tier))];
    }

    _quota() {
        return this._tierCfg().quota + this.fbiCycle * 6;
    }

    _evadeTime() {
        return this._tierCfg().evade + Math.max(0, this.wantedLevel - 1) * 4;
    }

    _nextTierName() {
        return POLICE_TIERS[Math.min(POLICE_TIERS.length - 1, this.tier + 1)].name;
    }

    /** A kill (or `n` for a vehicle) towards clearing the wave. */
    _countKill(unitTier, n = 1) {
        if (this.wantedLevel <= 0 || this.phase !== 'active') return;
        if (unitTier !== undefined && unitTier !== this.tier) return;
        this.waveKills += n;
        if (this.waveKills >= this._quota()) this._waveCleared();
    }

    /**
     * This agency's done (it lost too many, or it's been going too long): the survivors fall back and hold a
     * perimeter well out from the last sighting while the next agency is called in and stages (`reason`
     * 'broken' | 'escalate').
     */
    _waveCleared(reason = 'broken') {
        if (this.phase === 'break') return;
        this.phase = 'break';
        this.breakTimer = reason === 'escalate' ? BREAK_TIME * 0.6 : BREAK_TIME;
        this.isEvading = false;
        this.weaponsFree = this.tier > 0 || this.weaponsFree;
        const next = this._nextTierName();
        const who = this._unitCall();
        this.radioSay(who, reason === 'broken' ? 'perimeter' : 'escalate', { next });
        const eta = this.breakTimer > 60 ? 'about a minute' : `${Math.round(this.breakTimer / 5) * 5} seconds`;
        setTimeoutSafe(() => { if (this.phase === 'break' && this.wantedLevel > 0) this.radioSay('DISPATCH', 'nextEta', { next, eta }); }, 3500);
        this._toPerimeter();
        for (const b of this.beams) b.t = b.dur;
        this.pendingShots = [];
    }

    /** Everyone still standing pulls back to a post round the last sighting (armed aircraft leave). */
    _toPerimeter() {
        const lk = this.lastKnown;
        let k = 0;
        const live = this.officers.filter((o) => !o.isDead && !o.leaving && o.state !== 'ragdoll' && o.state !== 'dying');
        for (const o of live) {
            if (k >= 6) { o.leaving = true; o.leaveT = 0; continue; }
            const ax = o.position.x - lk.x, az = o.position.z - lk.z;
            const a = Math.atan2(az, ax) + rand(-0.25, 0.25), R = rand(55, 80);
            const post = this._freeSpot(lk.x + Math.cos(a) * R, lk.z + Math.sin(a) * R, 0, 6);
            o.perimeter = { x: post.x, z: post.z };
            o.cover = null;
            k++;
        }
        let cars = 0;
        for (const c of this.policeCars) {
            if (c.driverDead || c.leaving) continue;
            if (cars >= 3 || c.policeKind === 'tank') { c.leaving = true; c.leaveT = 0; c.holdPosition = false; continue; }
            const ax = c.position.x - lk.x, az = c.position.z - lk.z;
            const a = Math.atan2(az, ax), R = rand(80, 110);
            let x = lk.x + Math.cos(a) * R, z = lk.z + Math.sin(a) * R;
            if (this.roadNetwork && typeof this.roadNetwork.getNearestWaypoint === 'function') {
                const wp = this.roadNetwork.getNearestWaypoint(x, z);
                if (wp) { x = wp.x; z = wp.z; }
            }
            c.perimeter = { x, z };
            c.holdPosition = false;
            c.roadblock = false;
            cars++;
        }
        for (const a of this.aircraft) if (a.alive && !a.dying && !a.unarmed) { a.leaving = true; a.leaveT = 0; }
    }

    /** The break's over: the next agency arrives (from where the player was last seen) and takes over. */
    _startNextWave() {
        if (this.tier < POLICE_TIERS.length - 1) this.tier++;
        else this.fbiCycle++;
        this.waveNumber++;
        this.phase = 'active';
        this.wantedLevel = Math.min(5, Math.max(this.wantedLevel, this.tier + 2));
        this.weaponsFree = this.tier > 0 || this.weaponsFree;
        this._beginWave();
        this.airTimer = 1e9;
        this.teleportTimer = 0;
        this.policeHaveArrived = true;
        this.unseenTime = 0;
        this.wantedCooldown = this._evadeTime();
        // The old agency keeps its perimeter (a few of them); the rest go home
        let keep = 0;
        for (const o of this.officers) {
            if (o.isDead || o.leaving) continue;
            if (o.perimeter && keep < 4) { keep++; o.patrolOnly = false; continue; }
            if (o.tier !== this.tier) { o.leaving = true; o.leaveT = 0; }
        }
        const tier = this._tierCfg();
        this.radioSay('DISPATCH', 'nextArrive', { tier: tier.name });
    }

    // --------------------------------------------------------------------------------------------
    // The wanted zone (where they lost you)
    // --------------------------------------------------------------------------------------------
    _loadZone() {
        try {
            if (typeof localStorage === 'undefined') return null;
            const z = JSON.parse(localStorage.getItem(ZONE_KEY) || 'null');
            if (z && isFinite(z.x) && isFinite(z.z) && isFinite(z.r)) return z;
        } catch (e) { /* none */ }
        return null;
    }

    _saveZone() {
        try {
            if (typeof localStorage === 'undefined') return;
            if (this.heatZone) localStorage.setItem(ZONE_KEY, JSON.stringify(this.heatZone));
            else localStorage.removeItem(ZONE_KEY);
        } catch (e) { /* private window */ }
    }

    clearHeatZone() {
        this.heatZone = null;
        this.inHeatZone = false;
        this._saveZone();
        this.updateHUD();
    }

    _evaded() {
        const lk = this.lastKnown;
        this.heatZone = {
            x: lk.x, z: lk.z, r: 150 + this.tier * 35,
            tier: this.tier, stars: this.wantedLevel, kills: this.phase === 'active' ? this.waveKills : 0,
            wave: this.waveNumber, fbiCycle: this.fbiCycle, time: Date.now()
        };
        this._saveZone();
        this.zoneTimer = 0;
        this.clearWantedLevel();
        this.radioSay('DISPATCH', 'lost');
    }

    /** Spotted in the wanted zone: the chase picks up where it was. */
    _reactivateZone(playerPos) {
        const z = this.heatZone;
        const patrols = { cars: this.policeCars.slice(), air: this.aircraft.slice() };
        this.heatZone = null;
        this._saveZone();
        this.wantedLevel = Math.max(1, Math.min(5, z.stars));
        this.tier = Math.max(0, Math.min(POLICE_TIERS.length - 1, z.tier));
        this.fbiCycle = z.fbiCycle || 0;
        this.waveNumber = z.wave || this.tier + 1;
        this.waveKills = z.kills || 0;
        this.phase = 'active';
        this.chaseTime = 0;
        this.policeHaveArrived = true;
        this.weaponsFree = this.tier > 0;
        this.unseenTime = 0;
        this._setLastKnown(playerPos);
        this.wantedCooldown = this._evadeTime();
        for (const c of patrols.cars) { c.patrol = false; c.maxForwardSpeed = c.spec.maxSpeed; }
        for (const a of patrols.air) a.patrol = false;
        this.spawnTimer = 0;
        this._beginWave();
        this.waveKills = z.kills || 0;
        this.radioSay(this._unitCall(), 'resumed');
        this.lastCrimeType = 'spotted';
        this.updateHUD();
    }

    _updateZone(dt, playerPos, inVeh, spatialGrid, roadNetwork) {
        const z = this.heatZone;
        if (!z) {
            this.inHeatZone = false;
            return;
        }
        const d = Math.hypot(playerPos.x - z.x, playerPos.z - z.z);
        this.inHeatZone = d < z.r;
        if (d > z.r + 300) {
            if (this.policeCars.length || this.aircraft.length) this._removeAllUnits();
            this.zoneTimer = 0;
            return;
        }
        this.zoneTimer += dt;
        // Patrols of the zone's tier cruise it, lights off
        const tierCfg = POLICE_TIERS[z.tier] || POLICE_TIERS[0];
        const wantCars = tierCfg.ground.length ? 2 : 0;
        const wantAir = tierCfg.air ? 1 : 0;
        if (this.zoneTimer > 12) {
            if (this.policeCars.filter((c) => !c.driverDead).length < wantCars && Math.random() < dt * 0.3) {
                const pt = this._zonePoint(z, playerPos, 90);
                const kind = pickWeighted(tierCfg.ground.filter(([k]) => k !== 'tank'));
                const car = this._spawnVehicleAt(pt.x, pt.z, Math.random() * Math.PI * 2, kind);
                car.patrol = true;
                car.hasDeployedOfficers = true;
                car.maxForwardSpeed = 13;
            }
            if (this.aircraft.length < wantAir && Math.random() < dt * 0.15) {
                const pt = this._zonePoint(z, playerPos, 120);
                const a = this._spawnAircraftAt(pt.x, pt.z, tierCfg.air);
                a.patrol = true;
            }
        }
        const eye = this._playerEye;
        let spotted = false;
        for (const c of this.policeCars) {
            if (c.driverDead) continue;
            if (!c.roam || Math.hypot(c.position.x - c.roam.x, c.position.z - c.roam.z) < 14 || (c.roamT = (c.roamT || 0) + dt) > 40) {
                c.roam = this._zonePoint(z, null, 0);
                c.roamT = 0;
            }
            c.updateAI(dt, c.roam, true, spatialGrid, roadNetwork);
            if (this.inHeatZone && this._unitSees(c, _v1.set(c.position.x, c.position.y + 1.5, c.position.z), 55, dt)) spotted = true;
        }
        for (const a of this.aircraft) {
            if (!a.roam || Math.hypot(a.position.x - a.roam.x, a.position.z - a.roam.z) < 20) a.roam = this._zonePoint(z, null, 0);
            a.update(dt, { target: a.roam, seen: false, unseen: 20, ground: this._ground, playerPos });
            if (this.inHeatZone && this._unitSees(a, a.position, a.sight * 0.8, dt)) spotted = true;
        }
        if (!spotted && this.inHeatZone && typeof this.watchers === 'function') {
            const list = this.watchers() || [];
            for (const w of list) {
                if (Math.hypot(w.x - playerPos.x, w.z - playerPos.z) > 30) continue;
                if (this._clearLine(_v1.set(w.x, (w.y || 0) + 1.6, w.z), eye)) { spotted = true; break; }
            }
        }
        const nearAir = this.aircraft.reduce((m, a) => Math.min(m, a.position.distanceTo(eye)), Infinity);
        this.sfx.loop(z.tier === 3 ? 'ufo' : 'rotor', this.aircraft.length ? Math.max(0, 1 - nearAir / 160) * 0.35 : 0);
        if (spotted) this._reactivateZone(playerPos);
    }

    _zonePoint(z, avoid, minFromAvoid) {
        for (let i = 0; i < 30; i++) {
            const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * z.r;
            let x = z.x + Math.cos(a) * r, zz = z.z + Math.sin(a) * r;
            if (this.roadNetwork && typeof this.roadNetwork.getNearestWaypoint === 'function') {
                const wp = this.roadNetwork.getNearestWaypoint(x, zz);
                if (wp) { x = wp.x; zz = wp.z; }
            }
            if (avoid && Math.hypot(x - avoid.x, zz - avoid.z) < minFromAvoid) continue;
            return { x, z: zz };
        }
        return { x: z.x + z.r, z: z.z };
    }

    // --------------------------------------------------------------------------------------------
    // Seeing the player
    // --------------------------------------------------------------------------------------------
    _ground = (x, z) => (this.groundAt ? this.groundAt(x, z) : 0);

    _clearLine(from, to) {
        if (typeof this.losCheck !== 'function') return true;
        try {
            return !!this.losCheck(from, to);
        } catch (e) {
            return true;
        }
    }

    /** Can this unit see the player (within `range`, with a clear line)? LOS is re-checked a few times a second. */
    _unitSees(u, eye, range, dt) {
        const p = this._playerEye;
        const d = eye.distanceTo(p);
        if (d > range) {
            u._sees = false;
            return false;
        }
        if (d < 5) {
            u._sees = true;     // (right on top of you: they hear you)
            return true;
        }
        u._losT = (u._losT || 0) - dt;
        if (u._losT <= 0 && this._losBudget > 0) {
            this._losBudget--;
            u._losT = 0.2 + Math.random() * 0.15;
            u._sees = this._clearLine(eye, p);
        }
        return !!u._sees;
    }

    _setLastKnown(p) {
        this.lastKnown.set(p.x, p.y || 0, p.z);
        this.lastKnownStamp++;
    }

    /** Where a unit that can't see the player searches: around the last sighting, widening over time. */
    _searchPoint(u) {
        if (!u._search || u._searchFor !== this.lastKnownStamp || u.reachedGoal ||
            Math.hypot(u.position.x - u._search.x, u.position.z - u._search.z) < (u.isPolice ? 12 : u.isPoliceAircraft ? 25 : 2)) {
            const R = Math.min(160, 8 + this.unseenTime * 2.6);
            const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R;
            let x = this.lastKnown.x + Math.cos(a) * r, z = this.lastKnown.z + Math.sin(a) * r;
            if (u.isPolice && this.roadNetwork && typeof this.roadNetwork.getNearestWaypoint === 'function') {
                const wp = this.roadNetwork.getNearestWaypoint(x, z);
                if (wp) { x = wp.x; z = wp.z; }
            }
            u._search = { x, y: 0, z };
            u._searchFor = this.lastKnownStamp;
            u.reachedGoal = false;
        }
        return u._search;
    }

    // --------------------------------------------------------------------------------------------
    // Spawning
    // --------------------------------------------------------------------------------------------
    _getMaxCars() {
        const byStars = [0, 3, 4, 5, 6, 6];
        return byStars[Math.max(0, Math.min(5, this.wantedLevel))] + (this.tier === 2 ? 1 : 0);
    }

    _getSpawnInterval() {
        const byStars = [Infinity, 7.0, 5.5, 4.0, 3.0, 2.2];
        return byStars[Math.max(0, Math.min(5, this.wantedLevel))];
    }

    _getLiveCarCount() {
        let n = 0;
        for (const c of this.policeCars) if (!c.driverDead && !c.leaving) n++;
        return n;
    }

    _liveFoot() {
        let n = 0;
        for (const o of this.officers) if (!o.isDead && !o.leaving && o.state !== 'ragdoll' && o.state !== 'dying') n++;
        return n;
    }

    _syncPoliceFleet(targetPos, dt = 0) {
        if (this.wantedLevel <= 0 || this.phase !== 'active') return;
        const tier = this._tierCfg();
        const ref = this.lastKnown && this.lastKnownStamp ? this.lastKnown : (targetPos || { x: 0, z: 0 });
        // Units go out one at a time from the agency's force: a few close together on the first call, then
        // one every so often (sooner the more stars), until it has sent everyone it's going to
        const force = (tier.force || 20) + this.fbiCycle * 6;
        if (tier.ground.length && this.waveCommitted < force) {
            this.dispatchT -= dt;
            const room = this._getLiveCarCount() < this._getMaxCars() && this._liveFoot() < tier.maxFoot + 2;
            if (this.dispatchT <= 0 && room) {
                const car = this.spawnPoliceCar(ref);
                this.waveCommitted += car.spec.crew || 0;
                const gap = tier.dispatch || [0, 16, 30];
                const stars = Math.max(1, this.wantedLevel);
                if (this.dispatchBurst > 0) {
                    this.dispatchBurst--;
                    this.dispatchT = rand(2.5, 6);
                } else {
                    this.dispatchT = rand(gap[1], gap[2]) * (1.3 - stars * 0.12);
                }
                this.spawnTimer = 0;
            }
        }
        if (tier.air) {
            const maxAir = tier.maxAir[Math.max(0, Math.min(5, this.wantedLevel))];
            const live = this.aircraft.filter((a) => a.alive && !a.dying && !a.leaving && a.kind === (tier.air === 'heli' ? 'heli' : tier.air)).length;
            this.airTimer += dt;
            // (the police helicopter takes a while to get up; the military's comes in once the fight's on)
            const firstAfter = tier.air === 'police' ? 45 : tier.air === 'heli' ? 25 : 0;
            if (live < maxAir && ((live === 0 && this.waveTime >= firstAfter) || this.airTimer > 40)) {
                const a = Math.random() * Math.PI * 2;
                this._spawnAircraftAt(ref.x + Math.cos(a) * 320, ref.z + Math.sin(a) * 320, tier.air);
                this.airTimer = 0;
                if (tier.air === 'police') setTimeoutSafe(() => { if (this.wantedLevel > 0) this.radio('AIR ONE', RADIO_LINES.air[(Math.random() * RADIO_LINES.air.length) | 0]); }, 6000);
            }
        }
    }

    _spawnAircraftAt(x, z, kind) {
        const id = `police_${kind}_${this.carIdCounter++}`;
        const a = new PoliceAircraft(id, kind, x, this._ground(x, z) + 60, z, this.scene);
        a.tier = this.tier;
        this.aircraft.push(a);
        return a;
    }

    _getSpawnRing() {
        const stars = Math.max(1, Math.min(5, this.wantedLevel));
        const t = Math.min(1, this.chaseTime / 120.0);
        // (out of sight, so they drive in with the siren rather than appear)
        const min = Math.max(90.0, (180.0 - (stars - 1) * 15.0) * (1.0 - 0.25 * t));
        const max = Math.max(min + 70.0, (340.0 - (stars - 1) * 25.0) * (1.0 - 0.2 * t));
        return { min, max };
    }

    _getStationPoint() {
        let x = POLICE_STATION.x;
        let z = POLICE_STATION.z;
        if (this.roadNetwork && typeof this.roadNetwork.getNearestWaypoint === 'function') {
            const wp = this.roadNetwork.getNearestWaypoint(x, z);
            if (wp) { x = wp.x; z = wp.z; }
        }
        return { x, z };
    }

    _pickSpawnPoint(refPos) {
        const { min: MIN_DIST, max: MAX_DIST } = this._getSpawnRing();
        const player = this._lastPlayer;
        const wps = this.roadNetwork && this.roadNetwork.waypoints;
        if (wps && wps.length > 0) {
            for (let attempt = 0; attempt < 120; attempt++) {
                const wp = wps[(Math.random() * wps.length) | 0];
                const d = Math.hypot(wp.x - refPos.x, wp.z - refPos.z);
                if (d < MIN_DIST || d > MAX_DIST) continue;
                if (player && Math.hypot(wp.x - player.x, wp.z - player.z) < 40) continue;   // not in the player's face
                if (this.policeCars.some((pc) => Math.hypot(wp.x - pc.position.x, wp.z - pc.position.z) < 15)) continue;
                return { x: wp.x, z: wp.z };
            }
        }
        const angle = Math.random() * Math.PI * 2;
        const dist = MIN_DIST + Math.random() * (MAX_DIST - MIN_DIST);
        let x = refPos.x + Math.cos(angle) * dist;
        let z = refPos.z + Math.sin(angle) * dist;
        if (this.roadNetwork && typeof this.roadNetwork.getNearestWaypoint === 'function') {
            const wp = this.roadNetwork.getNearestWaypoint(x, z);
            if (wp) { x = wp.x; z = wp.z; }
        }
        return { x, z };
    }

    /** Sends a ground vehicle of the current tier (kind picked from the tier's mix unless given). */
    spawnPoliceCar(targetPos = null, kind = null) {
        const refPos = targetPos || { x: 0, z: 0 };
        const tier = this._tierCfg();
        if (!kind) {
            const mix = tier.ground.filter(([k]) => k !== 'tank' || this.policeCars.filter((c) => c.policeKind === 'tank' && !c.driverDead).length < (tier.maxTanks || 0));
            kind = mix.length ? pickWeighted(mix) : 'cruiser';
        }
        let pt = null;
        if (!this.stationDispatched && this.tier === 0) {
            this.stationDispatched = true;
            const station = this._getStationPoint();
            const d = Math.hypot(station.x - refPos.x, station.z - refPos.z);
            if (d >= STATION_MIN_PLAYER_DIST && d <= STATION_MAX_PLAYER_DIST) pt = station;
        }
        if (!pt) pt = this._pickSpawnPoint(refPos);
        return this._spawnVehicleAt(pt.x, pt.z, Math.atan2(refPos.x - pt.x, refPos.z - pt.z), kind);
    }

    _spawnVehicleAt(x, z, yaw, kind = 'cruiser') {
        const id = `police_${kind}_${this.carIdCounter++}`;
        const car = new PoliceVehicle(id, x, z, yaw, this.scene, kind);
        car.tier = this.tier;
        if (kind === 'tank') car.holdDist = 30;
        this.policeCars.push(car);
        if (this.spatialGrid) this.spatialGrid.insertDynamic(car.id, car.position.x, car.position.z, car.radius, car);
        return car;
    }

    spawnOfficer(pos, cruiser = null, kind = null, weaponId = null) {
        const offId = `officer_${this.officerIdCounter++}`;
        const unit = kind || this._tierCfg().unit;
        const seed = this.officerIdCounter * 7919 + 3;
        const factory = this.createOfficerMesh ? (id, k, gun) => this.createOfficerMesh(seed, k, gun) : null;
        const officer = new PoliceOfficer(offId, pos.x, pos.z, pos.yaw || 0, this.scene, factory, unit, weaponId);
        officer.cruiser = cruiser;
        officer.tier = this.tier;
        officer.call = this._unitCall();
        // Partners: whoever came in the same vehicle sticks together when searching
        if (cruiser) {
            officer.partner = this.officers.find((o) => o.cruiser === cruiser && !o.isDead && !o.partner) || null;
        }
        officer.groundAt = this._ground;
        if (this.groundAt && !officer.mesh.userData.rig) officer.position.y = this._ground(pos.x, pos.z);
        this.officers.push(officer);
        return officer;
    }

    /** Units that can't stand where `x, z` is (a wall) are nudged to a free spot near it. */
    _freeSpot(x, z, minR, maxR) {
        for (let i = 0; i < 16; i++) {
            const a = Math.random() * Math.PI * 2, r = rand(minR, maxR);
            const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
            if (!this.blocked || !this.blocked(px, pz)) return { x: px, z: pz };
        }
        return { x, z };
    }

    // --------------------------------------------------------------------------------------------
    // Damage to the police
    // --------------------------------------------------------------------------------------------
    killOfficer(officer, hit = null) {
        if (!officer || officer.isDead) return false;
        officer.hp = 0;
        if (officer.mesh.userData.rig && typeof this.onOfficerKilled === 'function') {
            if (officer.state === 'ragdoll') officer.isDead = true;
            else this.onOfficerKilled(officer, hit || {});
        } else {
            officer.isDead = true;
            officer.state = 'dead';
            officer.mesh.rotation.x = Math.PI / 2;
            officer.mesh.position.y = (officer.mesh.position.y || 0) + 0.25;
            if (typeof this.createBloodPoolCallback === 'function') this.createBloodPoolCallback(officer.mesh.position);
        }
        this.lastCrimeType = 'officer_killed';
        this.crimeHistory.push({ type: 'officer_killed', officerId: officer.id, time: Date.now() });
        if (this.pardoned || officer.patrolOnly) return true;
        if (this.wantedLevel === 0) this._startChase(officer.mesh.position, 1);
        else this.wantedLevel = Math.min(5, this.wantedLevel + 1);
        this.wantedCooldown = this._evadeTime();
        this.isEvading = false;
        this.weaponsFree = true;
        // The others see it: the nearest shouts it, everyone close gets their head down, and it goes out on the radio
        let shouted = false;
        for (const o of this.officers) {
            if (o === officer || o.isDead || o.state === 'ragdoll' || o.state === 'dying') continue;
            const d = Math.hypot(o.position.x - officer.position.x, o.position.z - officer.position.z);
            if (d > 30) continue;
            o.suppressBy(0.35 * (1 - d / 30));
            if (!shouted) { o.callout('down', true); shouted = true; }
        }
        if (this._time - (this._downSaid || -99) > 12) {
            this._downSaid = this._time;
            this.radioSay(officer.call || this._unitCall(), 'officerDown');
        }
        this._countKill(officer.tier);
        if (this.phase === 'active') this._requestBackup();
        this._syncPoliceFleet(officer.mesh.position);
        this.updateHUD();
        return true;
    }

    /** A police vehicle was wrecked (game.html wreckVehicle): it counts towards the wave. */
    unitDestroyed(v) {
        if (!v || v._counted) return;
        v._counted = true;
        this._countKill(v.tier, v.policeKind === 'tank' ? 3 : 1);
    }

    /** The nearest aircraft along a ray within maxDist: { craft, distance, point } or null. */
    aircraftHit(origin, dir, maxDist) {
        let best = null;
        for (const a of this.aircraft) {
            if (!a.alive || a.dying) continue;
            _v1.subVectors(a.position, origin);
            const t = _v1.dot(dir);
            if (t < 0 || t > maxDist) continue;
            const d2 = _v1.lengthSq() - t * t;
            const r = a.radius;
            if (d2 > r * r) continue;
            const along = t - Math.sqrt(Math.max(0, r * r - d2));
            if (a.ufo) {
                const py = origin.y + dir.y * along;
                if (Math.abs(py - a.position.y) > 2.2) continue;   // (a flat saucer)
            }
            if (!best || along < best.distance) best = { craft: a, distance: along, point: origin.clone().addScaledVector(dir, along) };
        }
        return best;
    }

    damageAircraft(a, dmg) {
        if (!a || !a.alive || a.dying) return false;
        a.hp -= dmg;
        a.hurtT = 0.12;
        if (a.hp <= 0) {
            a.dying = true;
            a.vel.y = 2;
            this._addFx('smoke', a.position.x, a.position.y, a.position.z, 1);
            if (!a.patrol) {
                this._countKill(a.tier, 3);
                if (this.wantedLevel > 0) this.wantedLevel = Math.min(5, this.wantedLevel + 1);
            }
            return true;
        }
        return false;
    }

    /** Sparks where a bullet hit an aircraft. */
    sparkAt(p) {
        this._addFx('spark', p.x, p.y, p.z, 0.35, 0xffd27a);
    }

    /** A blast (the player's rockets / grenades): aircraft in it take `dmg` x4 by distance. */
    blastAt(x, y, z, R, dmg) {
        for (const a of this.aircraft) {
            if (!a.alive || a.dying) continue;
            const d = Math.hypot(a.position.x - x, a.position.y - y, a.position.z - z) - a.radius;
            if (d < R) this.damageAircraft(a, dmg * 4 * (1 - 0.6 * Math.max(0, d) / R));
        }
    }

    /** An aircraft touching this point (rockets go off on them). */
    aircraftAt(pos, pad = 0.5) {
        for (const a of this.aircraft) {
            if (!a.alive || a.dying) continue;
            if (a.position.distanceTo(pos) < a.radius + pad && (!a.ufo || Math.abs(pos.y - a.position.y) < 2.5)) return a;
        }
        return null;
    }

    // --------------------------------------------------------------------------------------------
    // Shooting at the player
    // --------------------------------------------------------------------------------------------
    /** An officer's gun goes off (the legacy name; any weapon). */
    handleOfficerFire(officer, playerPos) {
        const w = officer.weapon || POLICE_WEAPONS.pistol;
        const yaw = officer.mesh.rotation.y;
        const c = Math.cos(yaw), s = Math.sin(yaw);
        const lx = -0.25, lz = 0.65;
        const muzzle = new THREE.Vector3(
            officer.position.x + lx * c + lz * s,
            officer.position.y + (officer.weaponId === 'rpg' ? 1.55 : 1.38),
            officer.position.z - lx * s + lz * c
        );
        this._fireWeapon(officer, officer.weaponId, muzzle, playerPos);
    }

    _aimPoint(target, spread, dist, mul = 1) {
        const p = new THREE.Vector3(target.x, (target.y || 0) + (this._playerInVehicle ? 0.9 : 1.15), target.z);
        // Harder to hit someone moving, and from further off; worse for a shooter who's just moved, is being
        // shot at or hasn't settled on them yet (`mul`, PoliceOfficer.aimMul)
        const moving = Math.min(30, this._playerVel.length());
        const miss = ((spread + moving * 0.0035) * dist + (this._playerInVehicle ? 0 : 0.15)) * mul;
        p.x += (Math.random() - 0.5) * 2 * miss;
        p.y += (Math.random() - 0.5) * miss;
        p.z += (Math.random() - 0.5) * 2 * miss;
        return p;
    }

    /** src fires weapon `id` from `muzzle` at the player at `target`. */
    _fireWeapon(src, id, muzzle, target, skipCharge = false) {
        const w = POLICE_WEAPONS[id] || POLICE_WEAPONS.pistol;
        if (!this.scene) return;
        if (w.charge && !skipCharge) {
            // Lasers / beams warm up first (a sniper's laser on you is your warning)
            this.pendingShots.push({ src, id, t: w.charge, laser: w.laser ? this._makeBeam(muzzle, target, w.laser, 0.015, 0.8) : null });
            if (w.kind === 'beam') this.sfx.play('charge', this._vol(muzzle, 70));
            return;
        }
        const dist = muzzle.distanceTo(_v1.set(target.x, target.y || 0, target.z));
        this._playShotSound(w, muzzle);
        if (w.kind === 'beam') {
            this.beams.push({ src, w, t: 0, dur: w.dur, mesh: this._makeBeam(muzzle, target, w.color, w.width || 0.18, 0.6), acc: 0, muzzleFn: () => this._muzzleOf(src) });
            return;
        }
        const pellets = w.pellets || 1;
        for (let i = 0; i < pellets; i++) {
            const aim = this._aimPoint(target, w.spread, dist, src && src.aimMul ? src.aimMul : 1);
            const dir = aim.sub(muzzle).normalize();
            this._spawnProjectile(w, muzzle, dir, src);
        }
    }

    /** Someone who isn't police fires at you (pedestrians.js `drawGun`). */
    civilianFire(ped, target) {
        const yaw = ped.mesh.rotation.y, p = ped.mesh.position;
        this._fireWeapon(ped, 'civilian', new THREE.Vector3(p.x + Math.sin(yaw) * 0.65, p.y + 1.38, p.z + Math.cos(yaw) * 0.65), target);
    }

    _muzzleOf(src) {
        if (!src) return null;
        if (src.isPoliceAircraft) return _v2.set(src.position.x, src.position.y - (src.ufo ? 1.0 : 1.4), src.position.z);
        if (src.isPoliceOfficer) {
            const yaw = src.mesh.rotation.y;
            return _v2.set(src.position.x + Math.sin(yaw) * 0.6, src.position.y + 1.38, src.position.z + Math.cos(yaw) * 0.6);
        }
        return _v2.set(src.position.x, src.position.y + 2.0, src.position.z);
    }

    _vol(pos, range) {
        const cam = this._cameraPos || this._playerEye;
        return Math.max(0, 1 - pos.distanceTo(cam) / range);
    }

    _playShotSound(w, pos) {
        const d = pos.distanceTo(this._cameraPos || this._playerEye);
        if (w.sound === 'zap' || w.sound === 'plasma' || w.sound === 'displacer' || w.sound === 'launch') {
            this.sfx.play(w.sound, Math.max(0, 1 - d / 110));
            if (w.sound !== 'launch') return;
        }
        if (typeof this.onPlayOfficerGunSound === 'function' && w.sound !== 'beam') this.onPlayOfficerGunSound(w.sound, d);
    }

    _spawnProjectile(w, origin, dir, src) {
        let mesh;
        if (w.kind === 'bullet') {
            mesh = new THREE.Mesh(tracerGeo, glowMat(w.color, false));
        } else if (w.kind === 'bolt') {
            mesh = new THREE.Mesh(boltGeo, glowMat(w.color, true));
            mesh.scale.setScalar(w.size || 1);
            const halo = new THREE.Mesh(boltGeo, glowMat(w.color, true, 0.35));
            halo.scale.setScalar(2.2);
            mesh.add(halo);
        } else {
            mesh = new THREE.Mesh(w.shell ? grenadeGeo : rocketGeo, rocketMat);
            if (w.shell) mesh.scale.setScalar(1.6);
            const flame = new THREE.Mesh(boltGeo, glowMat(0xff8a2a, true));
            flame.scale.set(0.6, 0.6, 1.4);
            flame.position.z = -0.4;
            mesh.add(flame);
        }
        mesh.position.copy(origin);
        mesh.lookAt(_v1.copy(origin).add(dir));
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        // One ray at launch: where it'll stop (walls / cars don't move far in a bullet's flight)
        let wallDist = w.range, wallHit = null;
        if (this.bulletRaycast) {
            try {
                const hit = this.bulletRaycast(origin, dir, w.range);
                if (hit && hit.distance !== undefined) { wallDist = hit.distance; wallHit = hit; }
            } catch (e) { /* no world */ }
        }
        this.policeProjectiles.push({
            mesh, w, src, dir: dir.clone(), velocity: dir.clone().multiplyScalar(w.speed),
            distanceTraveled: 0, maxDistance: w.range, wallDist, wallHit, prev: origin.clone()
        });
    }

    _throw(src, kind, target) {
        if (!this.scene) return;
        const from = new THREE.Vector3(src.position.x, src.position.y + 1.7, src.position.z);
        const to = new THREE.Vector3(target.x + rand(-2, 2), this._ground(target.x, target.z), target.z + rand(-2, 2));
        const T = 1.1;
        const vel = new THREE.Vector3((to.x - from.x) / T, (to.y - from.y) / T + 0.5 * 18 * T, (to.z - from.z) / T);
        const mesh = new THREE.Mesh(grenadeGeo, kind === 'flashbang' ? flashbangMat : grenadeMat);
        if (kind === 'flashbang') mesh.scale.set(0.9, 1.6, 0.9);
        mesh.position.copy(from);
        this.scene.add(mesh);
        this.policeProjectiles.push({ mesh, thrown: kind, velocity: vel, fuse: kind === 'flashbang' ? 1.5 : 2.1, src, distanceTraveled: 0, maxDistance: 1e9 });
    }

    _updateProjectiles(dt, playerPos, inVeh) {
        const ppx = playerPos.x, ppz = playerPos.z, ppy = playerPos.y || 0;
        const hitR = inVeh ? 1.7 : 0.55;
        for (let i = this.policeProjectiles.length - 1; i >= 0; i--) {
            const p = this.policeProjectiles[i];
            const pos = p.mesh.position;
            if (p.thrown) {
                p.fuse -= dt;
                p.velocity.y -= 18 * dt;
                pos.addScaledVector(p.velocity, dt);
                const gy = this._ground(pos.x, pos.z) + 0.08;
                if (pos.y < gy) {
                    pos.y = gy;
                    p.velocity.multiplyScalar(0.35);
                    p.velocity.y = Math.abs(p.velocity.y) * 0.3;
                }
                p.mesh.rotation.x += dt * 8;
                if (p.fuse <= 0) {
                    if (p.thrown === 'grenade') this._explode(pos.x, pos.y, pos.z, 5, 28);
                    else this._flashbang(pos);
                    this.scene.remove(p.mesh);
                    this.policeProjectiles.splice(i, 1);
                }
                continue;
            }
            // (old-style projectiles pushed by other code have no weapon: plain 15-damage bullets)
            const w = p.w || { kind: 'bullet', dmg: 15 };
            const prevX = pos.x, prevY = pos.y, prevZ = pos.z;
            const step = p.velocity.length() * dt;
            pos.addScaledVector(p.velocity, dt);
            p.distanceTraveled += step;
            if (w.kind === 'bolt') p.mesh.rotation.z += dt * 10;

            // Did this step pass through the player? (closest point of the segment to their body)
            const sx = pos.x - prevX, sz = pos.z - prevZ, sy = pos.y - prevY;
            const sl2 = sx * sx + sz * sz;
            let t = sl2 > 0 ? ((ppx - prevX) * sx + (ppz - prevZ) * sz) / sl2 : 1;
            t = Math.max(0, Math.min(1, t));
            const cx = prevX + sx * t, cz = prevZ + sz * t, cy = prevY + sy * t;
            const hitPlayer = Math.hypot(ppx - cx, ppz - cz) < hitR && cy > ppy - 0.2 && cy < ppy + (inVeh ? 2.0 : 1.95);
            const nearPlayer = w.kind === 'rocket' && Math.hypot(ppx - pos.x, ppz - pos.z) < 2.2 && Math.abs(pos.y - ppy - 1) < 2.2;

            if (hitPlayer || nearPlayer) {
                if (w.kind === 'rocket') {
                    this._explode(pos.x, pos.y, pos.z, w.blast, w.dmg);
                } else {
                    this._hurtPlayer((w.dmg || 3) * (inVeh ? 0.6 : 1));
                    if (w.teleport) this._displaced(p.src);
                    if (w.kind === 'bolt') this._addFx('spark', pos.x, pos.y, pos.z, w.size || 1, w.color);
                }
                this.scene.remove(p.mesh);
                this.policeProjectiles.splice(i, 1);
                continue;
            }
            const groundY = w.kind === 'rocket' ? this._ground(pos.x, pos.z) : -1e9;
            const atWall = p.wallDist !== undefined && p.distanceTraveled >= p.wallDist;
            if (atWall || pos.y < groundY || p.distanceTraveled >= (p.maxDistance || 60) || pos.y < -50) {
                if (w.kind === 'rocket') {
                    this._explode(pos.x, Math.max(pos.y, groundY), pos.z, w.blast, w.dmg);
                } else if (atWall && p.wallHit && typeof this.onBulletImpact === 'function' && w.kind === 'bullet') {
                    try { this.onBulletImpact(p.wallHit, p.dir); } catch (e) { /* */ }
                } else if (w.kind === 'bolt') {
                    this._addFx('spark', pos.x, pos.y, pos.z, w.size || 1, w.color);
                }
                this.scene.remove(p.mesh);
                this.policeProjectiles.splice(i, 1);
            }
        }
    }

    _hurtPlayer(amount) {
        if (amount > 0 && typeof this.onDamagePlayer === 'function') this.onDamagePlayer(amount);
    }

    _explode(x, y, z, R, dmg) {
        if (typeof this.onExplosion === 'function') {
            this._selfInflicted = true;
            try { this.onExplosion(x, y, z, R, dmg); } finally { this._selfInflicted = false; }
            return;
        }
        const p = this._lastPlayer;
        if (!p) return;
        const d = Math.hypot(p.x - x, (p.y || 0) + 1 - y, p.z - z);
        if (d < R) this._hurtPlayer(dmg * (1 - d / R) * (this._playerInVehicle ? 0.6 : 1));
    }

    _flashbang(pos) {
        this.sfx.play('flash', this._vol(pos, 60));
        this._addFx('flash', pos.x, pos.y + 0.3, pos.z, 1);
        const d = pos.distanceTo(this._playerEye);
        if (d < 13 && this._clearLine(_v1.copy(pos).setY(pos.y + 0.4), this._playerEye)) {
            const k = Math.max(0.25, 1 - d / 13);
            if (typeof this.onFlash === 'function') this.onFlash(k);
            this._hurtPlayer(2);
        }
    }

    /** Hit by a displacer bolt: on foot you're pulled to the agent who fired it; in a car it dies. */
    _displaced(src) {
        if (this._playerInVehicle) {
            if (typeof this.onEmp === 'function') this.onEmp();
            return;
        }
        if (!src || !src.position || typeof this.onTeleportPlayer !== 'function') return;
        const spot = this._freeSpot(src.position.x, src.position.z, 3, 5);
        const from = this._lastPlayer;
        if (this.onTeleportPlayer(spot.x, spot.z) !== false) {
            if (from) this._addFx('teleport', from.x, from.y || 0, from.z, 1, 0xc040ff);
            this._addFx('teleport', spot.x, this._ground(spot.x, spot.z), spot.z, 1, 0xc040ff);
            this.sfx.play('teleport', 1);
            this._setLastKnown({ x: spot.x, y: 0, z: spot.z });
        }
    }

    _makeBeam(from, to, color, width, opacity) {
        const mesh = new THREE.Mesh(beamGeo, glowMat(color, true, opacity));
        mesh.frustumCulled = false;
        mesh.renderOrder = 6;
        mesh.userData.width = width;
        this._aimBeam(mesh, from, to);
        if (this.scene) this.scene.add(mesh);
        return mesh;
    }

    _aimBeam(mesh, from, to, wobble = 0) {
        const tx = to.x, ty = (to.y || 0) + (this._playerInVehicle ? 0.9 : 1.2), tz = to.z;   // (targets are feet positions)
        _v1.set(tx - from.x, ty - from.y, tz - from.z);
        // (ends just short of the player, or in first person it fills the screen)
        const len = Math.max(0.01, _v1.length() - (this._playerInVehicle ? 2.2 : 1.1));
        mesh.position.copy(from);
        mesh.quaternion.setFromUnitVectors(_up, _v1.normalize());
        const w = mesh.userData.width * (1 + wobble);
        mesh.scale.set(w, len, w);
    }

    _updateBeams(dt) {
        let humming = 0;
        for (let i = this.pendingShots.length - 1; i >= 0; i--) {
            const s = this.pendingShots[i];
            s.t -= dt;
            const alive = s.src && (s.src.isPoliceAircraft ? s.src.alive && !s.src.dying : !s.src.isDead && s.src.state !== 'ragdoll' && s.src.state !== 'dying');
            const m = alive ? this._muzzleOf(s.src) : null;
            if (s.laser) {
                if (m) this._aimBeam(s.laser, m, this._lastPlayer);
                s.laser.visible = !!m;
            }
            if (s.t <= 0 || !alive) {
                if (s.laser && this.scene) this.scene.remove(s.laser);
                this.pendingShots.splice(i, 1);
                if (alive && s.src._sees && this._lastPlayer) this._fireWeapon(s.src, s.id, m.clone(), this._lastPlayer, true);
            }
        }
        for (let i = this.beams.length - 1; i >= 0; i--) {
            const b = this.beams[i];
            b.t += dt;
            const src = b.src;
            const alive = src && (src.isPoliceAircraft ? src.alive && !src.dying : !src.isDead && src.state !== 'ragdoll' && src.state !== 'dying');
            if (!alive || b.t >= b.dur) {
                if (this.scene) this.scene.remove(b.mesh);
                this.beams.splice(i, 1);
                continue;
            }
            const m = b.muzzleFn();
            const on = !!src._sees && m.distanceTo(this._playerEye) < b.w.range + 5;
            // On you while they can see you; off to the side (sweeping) when they can't
            const tgt = on ? this._lastPlayer : _v1.set(this.lastKnown.x + Math.sin(b.t * 3) * 3, this.lastKnown.y, this.lastKnown.z + Math.cos(b.t * 3) * 3);
            this._aimBeam(b.mesh, m, on ? tgt : tgt.clone(), Math.sin(this._time * 40) * 0.25);
            humming = Math.max(humming, this._vol(m, 90));
            if (on) {
                b.acc += b.w.dps * dt * (this._playerInVehicle ? 0.6 : 1);
                if (b.acc >= 2) {
                    this._hurtPlayer(b.acc);
                    b.acc = 0;
                }
                if (b.w.radiation) this.radiation = Math.min(1, this.radiation + b.w.radiation * dt);
            }
        }
        this.sfx.loop('beam', humming * 0.25);
    }

    _updateRadiation(dt) {
        if (this.radiation > 0) {
            // The cancer ray's dose keeps eating at you after the beam's gone
            this._radAcc = (this._radAcc || 0) + this.radiation * 2.2 * dt;
            if (this._radAcc >= 1) {
                this._hurtPlayer(this._radAcc);
                this._radAcc = 0;
            }
            this.radiation = Math.max(0, this.radiation - dt * 0.06);
        }
        if (typeof this.onRadiation === 'function') this.onRadiation(this.radiation);
    }

    /** Health regeneration is held off while irradiated. */
    get blocksRegen() {
        return this.radiation > 0.02;
    }

    // --------------------------------------------------------------------------------------------
    // Effects
    // --------------------------------------------------------------------------------------------
    _addFx(kind, x, y, z, size = 1, color = 0xffffff) {
        if (!this.scene) return;
        let mesh, dur;
        if (kind === 'teleport') {
            mesh = new THREE.Mesh(ringGeo, glowMat(color, true, 0.75));
            mesh.scale.set(0.9, 2.8, 0.9);
            dur = 0.7;
        } else if (kind === 'tractor') {
            mesh = new THREE.Mesh(coneGeo, glowMat(0x7dffe0, true, 0.3));
            dur = size;
        } else if (kind === 'flash') {
            mesh = new THREE.Mesh(boltGeo, glowMat(0xffffff, true, 1));
            mesh.scale.setScalar(6);
            dur = 0.35;
        } else if (kind === 'smoke') {
            mesh = new THREE.Mesh(boltGeo, new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.6, depthWrite: false }));
            mesh.scale.setScalar(8);
            dur = 1.5;
        } else {
            mesh = new THREE.Mesh(boltGeo, glowMat(color, true, 0.9));
            mesh.scale.setScalar(1.5 * size);
            dur = 0.25;
        }
        mesh.position.set(x, y, z);
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        const f = { kind, mesh, t: 0, dur, size };
        this.fx.push(f);
        return f;
    }

    _updateFx(dt) {
        for (let i = this.fx.length - 1; i >= 0; i--) {
            const f = this.fx[i];
            f.t += dt;
            const k = f.t / f.dur;
            if (k >= 1) {
                if (this.scene) this.scene.remove(f.mesh);
                this.fx.splice(i, 1);
                continue;
            }
            if (f.kind === 'teleport') {
                f.mesh.scale.set(0.9 * (1 - k * 0.8), 2.8 + k * 3, 0.9 * (1 - k * 0.8));
                f.mesh.rotation.y += dt * 12;
            } else if (f.kind === 'flash' || f.kind === 'spark') {
                f.mesh.scale.multiplyScalar(1 + dt * 4);
            } else if (f.kind === 'smoke') {
                f.mesh.position.y += dt * 4;
                f.mesh.scale.multiplyScalar(1 + dt * 0.8);
                f.mesh.material.opacity = 0.6 * (1 - k);
            } else if (f.kind === 'tractor' && f.from) {
                const len = f.from.y - f.to.y;
                f.mesh.position.copy(f.from);
                f.mesh.scale.set(3.2 + Math.sin(f.t * 20) * 0.3, len, 3.2 + Math.sin(f.t * 20) * 0.3);
            }
        }
    }

    // --------------------------------------------------------------------------------------------
    // Roadblocks
    // --------------------------------------------------------------------------------------------
    _tryRoadblock(playerPos) {
        const v = this._playerVel;
        const sp = Math.hypot(v.x, v.z);
        if (sp < 10 || !this.roadNetwork || !this.roadNetwork.waypoints || !this.roadNetwork.waypoints.length) return false;
        const hx = v.x / sp, hz = v.z / sp;
        const wps = this.roadNetwork.waypoints;
        let best = null;
        for (let i = 0; i < 160; i++) {
            const wp = wps[(Math.random() * wps.length) | 0];
            const dx = wp.x - playerPos.x, dz = wp.z - playerPos.z;
            const d = Math.hypot(dx, dz);
            if (d < 110 || d > 190) continue;
            const ahead = (dx * hx + dz * hz) / d;
            if (ahead < 0.94) continue;
            if (!best || ahead > best.ahead) best = { x: wp.x, z: wp.z, ahead };
        }
        if (!best) return false;
        // Two vehicles nose to nose across the road, a spike strip in front, officers out behind them
        const px = -hz, pz = hx;   // across the road
        const kind = this.tier === 1 ? 'swat' : 'cruiser';
        for (const s of [-1, 1]) {
            const car = this._spawnVehicleAt(best.x + px * s * 2.6, best.z + pz * s * 2.6, Math.atan2(-px * s, -pz * s), kind);
            car.holdPosition = true;
            car.roadblock = true;
            car.hasDeployedOfficers = true;
            car.blockT = 0;
            const n = this.tier === 1 ? 2 : 1;
            for (let k = 0; k < n; k++) {
                const o = this.spawnOfficer({ x: car.position.x + hx * 4 + rand(-1, 1), z: car.position.z + hz * 4 + rand(-1, 1), yaw: 0 }, car);
                o.holdUntil = 2;
            }
        }
        const sx = best.x - hx * 9, sz = best.z - hz * 9;
        const strip = new THREE.Group();
        const base = new THREE.Mesh(new THREE.BoxGeometry(7.5, 0.05, 0.35), new THREE.MeshLambertMaterial({ color: 0x1a1a1a }));
        strip.add(base);
        for (let i = 0; i < 22; i++) {
            const spike = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 4), new THREE.MeshLambertMaterial({ color: 0x9aa0a6 }));
            spike.position.set(-3.6 + i * 0.34, 0.09, 0);
            strip.add(spike);
        }
        strip.position.set(sx, this._ground(sx, sz) + 0.03, sz);
        strip.rotation.y = Math.atan2(-pz, px);   // its long side across the road
        if (this.scene) this.scene.add(strip);
        this.spikeStrips.push({ mesh: strip, x: sx, z: sz, ax: px, az: pz, half: 3.75, t: 0, used: false });
        return true;
    }

    _updateSpikes(dt, playerPos, inVeh, vehicle) {
        for (let i = this.spikeStrips.length - 1; i >= 0; i--) {
            const s = this.spikeStrips[i];
            s.t += dt;
            if (!s.used && inVeh) {
                const dx = playerPos.x - s.x, dz = playerPos.z - s.z;
                const along = dx * s.ax + dz * s.az;
                const across = Math.abs(dx * -s.az + dz * s.ax);
                if (Math.abs(along) < s.half + 0.8 && across < 1.4) {
                    s.used = true;
                    this.sfx.play('spikes', 1);
                    if (typeof this.onSpikes === 'function') this.onSpikes(vehicle);
                }
            }
            if (s.t > 45) {
                if (this.scene) this.scene.remove(s.mesh);
                this.spikeStrips.splice(i, 1);
            }
        }
    }

    // --------------------------------------------------------------------------------------------
    // Update
    // --------------------------------------------------------------------------------------------
    _pruneWrecks(playerPos) {
        for (let i = this.policeCars.length - 1; i >= 0; i--) {
            const pc = this.policeCars[i];
            const d = Math.hypot(playerPos.x - pc.position.x, playerPos.z - pc.position.z);
            const gone = (pc.driverDead && d > 150) || (pc.leaving && (d > 140 || pc.leaveT > 25) && !pc._sees);
            if (gone) {
                if (this.scene) this.scene.remove(pc.getMesh());
                this.policeCars.splice(i, 1);
            }
        }
        for (let i = this.officers.length - 1; i >= 0; i--) {
            const o = this.officers[i];
            const d = Math.hypot(playerPos.x - o.position.x, playerPos.z - o.position.z);
            const gone = (o.isDead && (d > 130 || (this.officers.length > 40 && d > 50))) ||
                (o.leaving && !o.isDead && (d > 70 || o.leaveT > 14));
            if (gone && !o.tkHold && !o.held) {
                if (this.scene) this.scene.remove(o.mesh);
                this.officers.splice(i, 1);
            }
        }
        for (let i = this.aircraft.length - 1; i >= 0; i--) {
            const a = this.aircraft[i];
            const d = Math.hypot(playerPos.x - a.position.x, playerPos.z - a.position.z);
            if (a.crashed) {
                this._explode(a.position.x, a.position.y, a.position.z, a.ufo ? 9 : 7, 45);
                this._addFx('smoke', a.position.x, a.position.y + 2, a.position.z, 1);
                a.dispose();
                this.aircraft.splice(i, 1);
            } else if (a.leaving && (d > 260 || a.leaveT > 18)) {
                a.dispose();
                this.aircraft.splice(i, 1);
            }
        }
    }

    _trackPlayer(dt, playerPos, inVeh) {
        const y = playerPos.y || 0;
        this._playerEye.set(playerPos.x, y + (inVeh ? 1.2 : 1.55), playerPos.z);
        if (this._lastPlayer && dt > 0) {
            this._playerVel.set((playerPos.x - this._lastPlayer.x) / dt, 0, (playerPos.z - this._lastPlayer.z) / dt);
            if (this._playerVel.length() > 120) this._playerVel.set(0, 0, 0);   // (a teleport)
        }
        if (!this._lastPlayer) this._lastPlayer = new THREE.Vector3();
        this._lastPlayer.set(playerPos.x, y, playerPos.z);
        this._playerInVehicle = !!inVeh;
    }

    /**
     * @param {Object} [vehicle] The car the player's driving (for spike strips / EMP)
     */
    update(dt, playerPos, isPlayerInVehicle, spatialGrid, roadNetwork, cameraPos, vehicle = null) {
        this._time += dt;
        this._cameraPos = cameraPos || null;
        this._trackPlayer(dt, playerPos, isPlayerInVehicle);
        this._losBudget = 10;
        this._coverBudget = 2;
        this._sayGap -= dt;

        if (this.bustedOverlayTimer > 0) {
            this.bustedOverlayTimer -= dt;
            if (this.bustedOverlayTimer <= 0 && this.hudElements && this.hudElements.busted) this.hudElements.busted.style.display = 'none';
        }
        this._updateRadio(dt);
        if (this.pendingReport) this._updatePendingReport(dt, playerPos);
        this._updateFx(dt);
        this._updateProjectiles(dt, playerPos, isPlayerInVehicle);
        this._updateBeams(dt);
        this._updateRadiation(dt);
        this._updateSpikes(dt, playerPos, isPlayerInVehicle, vehicle);

        if (this.wantedLevel <= 0) {
            this.canSeePlayer = false;
            this.sirenAudio.stop();
            if (!this.disabled) this._updateZone(dt, playerPos, isPlayerInVehicle, spatialGrid, roadNetwork);
            this.updateHUD();
            return;
        }
        this.inHeatZone = false;
        if (!this.lastKnownStamp) this._setLastKnown(playerPos);

        this.chaseTime += dt;
        const tier = this._tierCfg();
        if (this.phase === 'break') {
            this.breakTimer -= dt;
            if (this.breakTimer <= 0) this._startNextWave();
        } else if (this.policeHaveArrived) {
            // An agency fights for so long before the next is called in, and gives up once it has nobody left
            this.waveTime += dt;
            const force = (tier.force || 20) + this.fbiCycle * 6;
            if (this.waveTime > (tier.escalate || 360)) this._waveCleared('escalate');
            else if (this.waveCommitted >= force && this.waveTime > 20 && this._liveTier() === 0) this._waveCleared('broken');
        }
        this._pruneWrecks(playerPos);
        if (this.phase === 'active') this._syncPoliceFleet(playerPos, dt);
        const active = this.phase === 'active';

        // FBI agents teleport in near where you were last seen
        if (active && tier.teleportIns) {
            this.teleportTimer -= dt;
            if (this.teleportTimer <= 0) {
                this.teleportTimer = rand(14, 20) - this.wantedLevel;
                const force = (tier.force || 20) + this.fbiCycle * 6;
                if (this._liveFoot() < tier.maxFoot && this.waveCommitted < force) {
                    const seenNow = this.canSeePlayer;
                    const c = seenNow ? this._freeSpot(playerPos.x, playerPos.z, 14, 24)
                        : this._freeSpot(this.lastKnown.x, this.lastKnown.z, 4, Math.min(120, 10 + this.unseenTime * 2));
                    for (let k = 0; k < 2; k++) {
                        const s = this._freeSpot(c.x, c.z, 1, 3);
                        this.spawnOfficer({ x: s.x, z: s.z, yaw: 0 }, null, 'agent');
                        this._addFx('teleport', s.x, this._ground(s.x, s.z), s.z, 1, 0x39ff14);
                    }
                    this.waveCommitted += 2;
                    this.sfx.play('teleport', this._vol(_v1.set(c.x, playerPos.y || 0, c.z), 90));
                }
            }
        }
        // Roadblocks ahead of a driver
        if (active && tier.roadblocks && isPlayerInVehicle && this.canSeePlayer) {
            this.roadblockTimer -= dt;
            if (this.roadblockTimer <= 0) this.roadblockTimer = this._tryRoadblock(playerPos) ? rand(28, 40) : 4;
        }

        // ---- 1. Who can see the player? ----
        let seen = false;
        const eye = _v2;
        for (const pc of this.policeCars) {
            if (pc.driverDead || pc.leaving) { pc._sees = false; continue; }
            eye.set(pc.position.x, pc.position.y + (pc.policeKind === 'tank' ? 2.6 : 1.5), pc.position.z);
            if (this._unitSees(pc, eye, pc.policeKind === 'tank' ? 110 : 70, dt)) seen = true;
        }
        for (const o of this.officers) {
            if (o.isDead || o.leaving || o.state === 'ragdoll' || o.state === 'dying') { o._sees = false; continue; }
            eye.set(o.position.x, o.position.y + (o.crouched ? 1.1 : 1.6), o.position.z);
            if (this._unitSees(o, eye, o.cfg.sight, dt)) seen = true;
        }
        for (const a of this.aircraft) {
            if (!a.alive || a.dying || a.leaving) { a._sees = false; continue; }
            if (this._unitSees(a, a.position, a.sight, dt)) seen = true;
        }
        this.canSeePlayer = seen;
        if (seen) {
            if (!this._wasSeen && this.unseenTime > 10 && this.policeHaveArrived && this._time - (this._spotSaid || -99) > 20) {
                this._spotSaid = this._time;
                this.radioSay(this._unitCall(), 'spotted');
            }
            this._setLastKnownQuiet(playerPos);
            this.unseenTime = 0;
            this._lostSaid = false;
            this.policeHaveArrived = true;
            this.wantedCooldown = this._evadeTime();
        } else {
            // Just lost sight of them: everyone searches out from here
            if (this._wasSeen) this.lastKnownStamp++;
            this.unseenTime += dt;
            if (this.unseenTime > 4 && !this._lostSaid && this.policeHaveArrived && active) {
                this._lostSaid = true;
                this.radioSay(this._unitCall(), 'lostSight');
                const o = this._nearestOfficer(60);
                if (o) o.callout('lost');
            }
        }
        this._wasSeen = seen;
        const target = seen ? playerPos : null;

        // ---- 2. Ground vehicles ----
        let minDistanceToPlayer = Infinity;
        let minSirenDist = Infinity, anySiren = false;
        for (const pc of this.policeCars) {
            const distP = Math.hypot(playerPos.x - pc.position.x, playerPos.z - pc.position.z);
            if (pc.leaving) {
                pc.leaveT += dt;
                if (!pc.leaveTo) {
                    const ax = pc.position.x - playerPos.x, az = pc.position.z - playerPos.z, al = Math.hypot(ax, az) || 1;
                    pc.leaveTo = { x: pc.position.x + ax / al * 300, z: pc.position.z + az / al * 300 };
                }
                pc.cruise = null;
                pc.updateAI(dt, pc.leaveTo, true, spatialGrid, roadNetwork);
                continue;
            }
            if (pc.perimeter) {
                // Blocking a road out at the perimeter: drive there and stop, lights on
                if (!pc.holdPosition && Math.hypot(pc.perimeter.x - pc.position.x, pc.perimeter.z - pc.position.z) < 9) pc.holdPosition = true;
                pc.cruise = 12;
                pc.updateAI(dt, pc.perimeter, true, spatialGrid, roadNetwork);
                continue;
            }
            if (pc.roadblock) {
                pc.blockT += dt;
                if (pc.blockT > 25 || (distP < 12 && !isPlayerInVehicle)) pc.holdPosition = false;
            }
            if (pc.stopSide === undefined) pc.stopSide = Math.random() < 0.5 ? -1 : 1;
            const tgt = target || this._searchPoint(pc);
            // Searching, they cruise slowly once they're near where it was; responding, it's lights and siren
            pc.cruise = !target && this.unseenTime > 6 && Math.hypot(tgt.x - pc.position.x, tgt.z - pc.position.z) < 90 ? 9 : null;
            pc.updateAI(dt, tgt, target ? isPlayerInVehicle : false, spatialGrid, roadNetwork);
            if (!pc.driverDead) {
                if (distP < minDistanceToPlayer) minDistanceToPlayer = distP;
                if (pc.hasSiren) {
                    anySiren = true;
                    if (cameraPos) minSirenDist = Math.min(minSirenDist, Math.hypot(cameraPos.x - pc.position.x, cameraPos.z - pc.position.z));
                }
            }
            if (pc.policeKind === 'tank' && !pc.driverDead) this._updateTank(pc, dt, playerPos, distP);

            // Crew out when close to where they're going (or stopped near it)
            pc.spawnAge += dt;
            const distT = Math.hypot(tgt.x - pc.position.x, tgt.z - pc.position.z);
            const stoppedNearby = Math.abs(pc.speed) < 2.5 && pc.spawnAge > 4.0 && distT < 70.0;
            if (active && !pc.hasDeployedOfficers && !pc.driverDead && pc.spec.crew > 0 && (distT < 32.0 || stoppedNearby)) {
                pc.hasDeployedOfficers = true;
                let crew = pc.spec.crew;
                crew = Math.max(1, Math.min(crew, tier.maxFoot + 2 - this._liveFoot()));
                const vYaw = pc.yaw || 0;
                const cosY = Math.cos(vYaw), sinY = Math.sin(vYaw);
                for (let k = 0; k < crew; k++) {
                    const side = k % 2 === 0 ? -1 : 1;
                    const back = Math.floor(k / 2) * 1.6;
                    const o = this.spawnOfficer({
                        x: pc.position.x + side * 1.8 * cosY + back * sinY,
                        z: pc.position.z - side * 1.8 * sinY + back * cosY,
                        yaw: vYaw
                    }, pc, pc.spec.unit);
                    o.holdUntil = 0.4 + k * 0.5;      // (out of the doors one after the other)
                }
                if (this._time - (this._sceneSaid || -99) > 25) {
                    this._sceneSaid = this._time;
                    this.radioSay(this._unitCall(), 'onScene');
                }
            }
        }

        // ---- 3. Aircraft ----
        let nearRotor = Infinity, nearUfo = Infinity;
        for (const a of this.aircraft) {
            if (a.leaving) a.leaveT += dt;
            const tgt = target || this._searchPoint(a);
            a.update(dt, { target: tgt, seen: !!target, unseen: this.unseenTime, ground: this._ground, playerPos, leaving: a.leaving });
            const dCam = cameraPos ? a.position.distanceTo(cameraPos) : a.position.distanceTo(this._playerEye);
            if (a.ufo) nearUfo = Math.min(nearUfo, dCam); else nearRotor = Math.min(nearRotor, dCam);
            if (!a.alive || a.dying || a.leaving) continue;
            const dP = a.position.distanceTo(this._playerEye);
            if (dP < minDistanceToPlayer) minDistanceToPlayer = dP;
            if (!a.unarmed) this._updateAircraftWeapons(a, dt, dP);
        }
        this.sfx.loop('rotor', nearRotor < 250 ? Math.pow(1 - nearRotor / 250, 1.5) * 0.5 : 0);
        this.sfx.loop('ufo', nearUfo < 220 ? Math.pow(1 - nearUfo / 220, 1.4) * 0.4 : 0);

        // ---- 4. Units on foot ----
        const onShoot = (off, pPos) => this.handleOfficerFire(off, pPos);
        let nearestOff = null, nd = Infinity;
        for (const off of this.officers) {
            if (off.isDead || off.state === 'ragdoll' || off.leaving) continue;
            const d = Math.hypot(playerPos.x - off.position.x, playerPos.z - off.position.z);
            if (d < nd) { nd = d; nearestOff = off; }
        }
        const armed = !!this.playerArmed && !isPlayerInVehicle;
        const canArrest = this.tier === 0 && !this.weaponsFree;
        if (canArrest && armed) this._watchAim(dt, playerPos);
        else this._aimedAtT = 0;
        this.gunpointTime = canArrest && nd < 14 && !isPlayerInVehicle && !armed ? (this.gunpointTime || 0) + dt : 0;
        const arrester = canArrest && this.gunpointTime > 2.5 ? nearestOff : null;
        const weaponsFree = this.tier > 0 || !!this.weaponsFree;
        // Commands before force: whoever's nearest and can see them keeps telling them what to do
        if (canArrest && seen && nearestOff && nd < 40 && nearestOff._sees) {
            this._cmdT = (this._cmdT || 0) - dt;
            if (this._cmdT <= 0) {
                this._cmdT = rand(2.8, 4.5);
                const fleeing = this._playerVel.length() > 3.2 && !isPlayerInVehicle;
                nearestOff.callout(armed ? 'drop' : fleeing ? 'stop' : 'hands', true);
            }
        }
        const searching = !target && this.unseenTime > 6;
        for (const off of this.officers) {
            if (off.leaving && !off.isDead) off.leaveT += dt;
            const fighting = !off.leaving && (active || off.perimeter);
            if (off.holdUntil > 0) {
                off.holdUntil -= dt;
                if (off.holdUntil > 0) continue;
            }
            if (off.isDead || off.state === 'ragdoll' || off.state === 'dying') {
                off.update(dt, playerPos, isPlayerInVehicle, this.scene, onShoot, { canSee: false });
                continue;
            }
            const sees = fighting && !!off._sees;
            // Fighting from cover once guns are out (not snipers, not someone walking in to cuff them)
            let coverPt = null;
            if (sees && weaponsFree && !off.perimeter && off.weaponId !== 'sniper') {
                coverPt = this._coverPoint(off, playerPos, dt);
                if (!coverPt && (off._coverCd = (off._coverCd || 0) - dt) <= 0) {
                    off._coverCd = rand(1.5, 3);
                    off.cover = this._findCover(off, playerPos);
                    coverPt = this._coverPoint(off, playerPos, 0);
                }
            } else if (!sees && off.cover && !off.cover.car) {
                off.cover = null;
            }
            let goal;
            if (off.leaving) goal = playerPos;
            else if (off.perimeter) goal = off.perimeter;
            else if (target) goal = target;
            else if (off.partner && !off.partner.isDead && !off.partner.leaving && !off.partner.perimeter && off.partner.state !== 'ragdoll' &&
                Math.hypot(off.partner.position.x - off.position.x, off.partner.position.z - off.position.z) < 40) {
                // The second of a pair follows the first a few steps back, covering
                const p = off.partner;
                const yaw = p.mesh.rotation.y;
                goal = { x: p.position.x - Math.sin(yaw) * 3 + Math.cos(yaw) * 1.5, z: p.position.z - Math.cos(yaw) * 3 - Math.sin(yaw) * 1.5 };
            } else goal = this._searchPoint(off);
            off.update(dt, playerPos, isPlayerInVehicle, this.scene, onShoot, {
                weaponsFree: weaponsFree && fighting,
                arrest: off === arrester,
                canSee: sees,
                target: goal,
                retreat: !!off.leaving,
                blocked: this.blocked,
                cover: coverPt,
                searching,
                hold: !!off.perimeter,
                watch: this.lastKnown
            });
            if (off.isDead || off.state === 'ragdoll' || off.state === 'dying') continue;
            if (off.wantsThrow) {
                this._throw(off, off.wantsThrow, playerPos);
                off.wantsThrow = null;
            }
            if (fighting && active && off.cfg.teleport) this._agentTeleport(off, playerPos, target);
            if (!off.leaving) {
                const d = Math.hypot(playerPos.x - off.position.x, playerPos.z - off.position.z);
                if (d < minDistanceToPlayer) minDistanceToPlayer = d;
            }
            this._relaySay(off);
        }
        this._separateOfficers();

        // ---- 5. Busted (the police tier only, never having fired, hands empty) ----
        if (canArrest && !isPlayerInVehicle && !armed && nd < 3.2) {
            this.bustedTimer += dt;
            if (this.bustedTimer >= 2.5) {
                this.isBusted = true;
                this.bustedOverlayTimer = 2.5;
                if (this.hudElements && this.hudElements.busted) {
                    this.hudElements.busted.textContent = 'BUSTED';
                    this.hudElements.busted.style.display = 'block';
                }
                this.clearWantedLevel();
                this.clearHeatZone();
                this.radioSay(this._unitCall(), 'busted');
                if (this.onBusted) this.onBusted();
                return;
            }
        } else {
            this.bustedTimer = Math.max(0, this.bustedTimer - dt * 2.0);
        }

        // ---- 6. Evading: only while nobody can see you (slipping out through the perimeter counts) ----
        if (!this.policeHaveArrived && this.chaseTime < 75.0) {
            this.isEvading = false;
            this.wantedCooldown = this._evadeTime();
        } else if (!seen) {
            this.isEvading = true;
            this.wantedCooldown -= dt;
            if (this.wantedCooldown <= 0) {
                this._evaded();
                return;
            }
        } else {
            this.isEvading = false;
        }

        this.sirenAudio.update(dt, anySiren && active, minSirenDist);
        this.updateHUD();
    }

    /** Living units of the current agency (people on foot, crewed vehicles, aircraft). */
    _liveTier() {
        let n = 0;
        for (const o of this.officers) if (!o.isDead && !o.leaving && o.tier === this.tier && o.state !== 'ragdoll' && o.state !== 'dying') n++;
        for (const c of this.policeCars) if (!c.driverDead && !c.leaving && c.tier === this.tier && !c.perimeter) n++;
        for (const a of this.aircraft) if (a.alive && !a.dying && !a.leaving && !a.unarmed && a.tier === this.tier) n++;
        return n;
    }

    /** A gun held on an officer for a moment: they open fire (the shooter's been warned). */
    _watchAim(dt, playerPos) {
        const d = this.playerAimDir;
        let on = null;
        if (d) {
            const e = this._playerEye;
            for (const o of this.officers) {
                if (o.isDead || o.leaving || !o._sees || o.state === 'ragdoll' || o.state === 'dying') continue;
                const ox = o.position.x - e.x, oy = o.position.y + 1.2 - e.y, oz = o.position.z - e.z;
                const len = Math.hypot(ox, oy, oz);
                if (len > 45 || len < 0.5) continue;
                const cos = (ox * d.x + oy * d.y + oz * d.z) / len;
                if (cos > Math.cos(Math.max(0.08, 1.2 / len))) { on = o; break; }
            }
        }
        this._aimedAtT = on ? this._aimedAtT + dt : Math.max(0, this._aimedAtT - dt * 0.5);
        if (on && this._aimedAtT > 0.25 && this._aimedAtT - dt <= 0.25) on.callout('drop', true);
        if (this._aimedAtT > 1.1) {
            this.weaponsFree = true;
            this._aimedAtT = 0;
            if (on) on.callout('shots', true);
            this.radioSay(on && on.call ? on.call : this._unitCall(), 'shotsFired');
        }
    }

    /** An officer's callout goes to the game (a speech bubble / voice), one at a time. */
    _relaySay(off) {
        if (!off.say) return;
        off._sayAge = (off._sayAge || 0) + 1;
        if (this._sayGap > 0 && off._sayAge < 60) return;
        const key = off.say;
        off.say = null;
        off._sayAge = 0;
        if (this._sayGap > 0) return;
        const list = OFFICER_LINES[key];
        if (!list || typeof this.onOfficerSay !== 'function') return;
        // (soldiers and agents don't say "Police!")
        let text = list[(Math.random() * list.length) | 0];
        if (off.kind !== 'police' && off.kind !== 'swat') text = text.replace(/^Police! /, '').replace(/ Police!$/, '');
        this._sayGap = 0.7;
        this.onOfficerSay(off, text, key);
    }

    /** Officers don't stand inside each other. */
    _separateOfficers() {
        const list = this.officers;
        for (let i = 0; i < list.length; i++) {
            const a = list[i];
            if (a.isDead || a.state === 'ragdoll' || a.state === 'dying') continue;
            for (let j = i + 1; j < list.length; j++) {
                const b = list[j];
                if (b.isDead || b.state === 'ragdoll' || b.state === 'dying') continue;
                const dx = b.position.x - a.position.x, dz = b.position.z - a.position.z;
                const d2 = dx * dx + dz * dz;
                if (d2 > 0.64 || d2 < 1e-6) continue;
                const d = Math.sqrt(d2), push = (0.8 - d) * 0.5 / d;
                const ax = a.position.x - dx * push, az = a.position.z - dz * push;
                const bx = b.position.x + dx * push, bz = b.position.z + dz * push;
                if (!this.blocked || !this.blocked(ax, az)) { a.position.x = ax; a.position.z = az; }
                if (!this.blocked || !this.blocked(bx, bz)) { b.position.x = bx; b.position.z = bz; }
            }
        }
    }

    /**
     * Somewhere to fight from: the far side of a stopped police vehicle near them (up to three to a car), else a
     * spot a few metres off that the player can't see at chest height (a corner, a wall).
     */
    _findCover(off, p) {
        const ox = off.position.x, oz = off.position.z;
        let best = null, bd = Infinity;
        for (const c of this.policeCars) {
            if (c.leaving || c.policeKind === 'tank' || Math.abs(c.speed || 0) > 1.5) continue;
            const d = Math.hypot(c.position.x - ox, c.position.z - oz);
            if (d > 28 || d >= bd) continue;
            const dp = Math.hypot(c.position.x - p.x, c.position.z - p.z);
            if (dp < 7 || dp > 60) continue;
            let users = 0;
            for (const o of this.officers) if (o !== off && !o.isDead && o.cover && o.cover.car === c) users++;
            if (users >= 3) continue;
            bd = d;
            best = { car: c, slot: users, t: 0 };
        }
        if (best) return best;
        if (this._coverBudget <= 0 || typeof this.losCheck !== 'function') return null;
        this._coverBudget--;
        const lo = off.cfg.standoff[0], hi = off.cfg.standoff[1];
        const pd = Math.hypot(p.x - ox, p.z - oz);
        for (let i = 0; i < 5; i++) {
            const a = Math.random() * Math.PI * 2, r = rand(3, 12);
            const x = ox + Math.cos(a) * r, z = oz + Math.sin(a) * r;
            const d = Math.hypot(x - p.x, z - p.z);
            if (d < Math.max(6, lo * 0.7) || d > Math.max(hi * 1.6, 30) || d > pd + 6) continue;
            if (this.blocked && this.blocked(x, z)) continue;
            if (this._clearLine(this._playerEye, _v1.set(x, this._ground(x, z) + 1.0, z))) continue;   // they'd be seen there
            return { x, z, t: 0, low: false };
        }
        return null;
    }

    /** Where an officer's cover is now (a car's moves with it), or null once it's no good. */
    _coverPoint(off, p, dt) {
        const c = off.cover;
        if (!c) return null;
        c.t += dt;
        if (c.car) {
            const car = c.car;
            if (car.leaving || car.perimeter || Math.abs(car.speed || 0) > 1.5 || !this.policeCars.includes(car)) { off.cover = null; return null; }
            let ax = car.position.x - p.x, az = car.position.z - p.z;
            const al = Math.hypot(ax, az) || 1;
            if (al < 5) { off.cover = null; return null; }     // (they're at the car)
            ax /= al; az /= al;
            const back = (car.radius || 2.4) + 0.5, lat = (c.slot - 1) * 1.3;
            c.x = car.position.x + ax * back - az * lat;
            c.z = car.position.z + az * back + ax * lat;
            return c;
        }
        // A wall: still between them? (checked every couple of seconds) Too close or stale, find another
        if (c.t > 25 || Math.hypot(c.x - p.x, c.z - p.z) < 5) { off.cover = null; return null; }
        c.check = (c.check || 0) - dt;
        if (c.check <= 0 && this._losBudget > 0) {
            this._losBudget--;
            c.check = 2;
            if (this._clearLine(this._playerEye, _v1.set(c.x, this._ground(c.x, c.z) + 1.0, c.z))) { off.cover = null; return null; }
        }
        return c;
    }

    _setLastKnownQuiet(p) {
        // (every frame while seen: move the point without restarting everyone's search)
        this.lastKnown.set(p.x, p.y || 0, p.z);
        if (!this.lastKnownStamp) this.lastKnownStamp = 1;
    }

    _updateTank(pc, dt, playerPos, dist) {
        const dx = playerPos.x - pc.position.x, dz = playerPos.z - pc.position.z;
        const want = Math.atan2(-dx, -dz) - (pc.yaw || 0);
        let d = want - pc.turretYaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        pc.turretYaw += Math.max(-1, Math.min(1, d)) * Math.min(1, dt * 1.6);
        if (pc.turret) pc.turret.rotation.y = pc.turretYaw;
        if (!pc._sees || this.phase !== 'active') return;
        const wy = (pc.yaw || 0) + pc.turretYaw;
        const fx = -Math.sin(wy), fz = -Math.cos(wy);
        const aimed = Math.abs(d) < 0.12;
        pc.fireCd -= dt;
        if (aimed && pc.fireCd <= 0 && dist < 220 && dist > 8) {
            pc.fireCd = rand(POLICE_WEAPONS.cannon.cd[0], POLICE_WEAPONS.cannon.cd[1]);
            const muzzle = new THREE.Vector3(pc.position.x + fx * 6, pc.position.y + 1.85, pc.position.z + fz * 6);
            this._fireWeapon(pc, 'cannon', muzzle, playerPos);
            this._addFx('flash', muzzle.x, muzzle.y, muzzle.z, 1);
            this.sfx.play('launch', this._vol(muzzle, 160));
        }
        // Coaxial machine gun
        pc.mgCd -= dt;
        if (pc.mgBurst > 0) {
            pc.mgTimer -= dt;
            if (pc.mgTimer <= 0) {
                pc.mgBurst--;
                pc.mgTimer = 0.08;
                this._fireWeapon(pc, 'lmg', new THREE.Vector3(pc.position.x + fx * 2, pc.position.y + 2.5, pc.position.z + fz * 2), playerPos);
            }
        } else if (pc.mgCd <= 0 && dist < 90 && Math.abs(d) < 0.5) {
            pc.mgCd = rand(1.5, 2.5);
            pc.mgBurst = 8;
        }
    }

    _updateAircraftWeapons(a, dt, dist) {
        if (this.phase !== 'active' || a.patrol) return;
        a.fireCd -= dt;
        if (a.ufo) {
            // Disintegrator beam, and agents beamed down under it
            if (a._sees && a.fireCd <= 0 && dist < 150) {
                a.fireCd = rand(POLICE_WEAPONS.disintegrator.cd[0], POLICE_WEAPONS.disintegrator.cd[1]);
                this._fireWeapon(a, 'disintegrator', this._muzzleOf(a).clone(), this._lastPlayer);
            }
            a.dropCd -= dt;
            if (a.dropCd <= 0 && this._liveFoot() < this._tierCfg().maxFoot) {
                a.dropCd = rand(12, 16);
                const gx = a.position.x, gz = a.position.z, gy = this._ground(gx, gz);
                const f = this._addFx('tractor', gx, a.position.y, gz, 1.6);
                if (f) {
                    f.from = a.position;
                    f.to = { y: gy };
                }
                this.sfx.play('teleport', this._vol(a.position, 120));
                setTimeout(() => {
                    if (this.wantedLevel <= 0 || this.phase !== 'active') return;
                    for (let k = 0; k < 2; k++) {
                        const s = this._freeSpot(gx, gz, 1, 4);
                        this.spawnOfficer({ x: s.x, z: s.z, yaw: 0 }, null, 'agent');
                        this._addFx('teleport', s.x, this._ground(s.x, s.z), s.z, 1, 0x7dffe0);
                    }
                }, 1100);
            }
            return;
        }
        // Helicopter: minigun bursts and rockets
        if (a.burstLeft > 0) {
            a.burstTimer -= dt;
            if (a.burstTimer <= 0) {
                a.burstLeft--;
                a.burstTimer = POLICE_WEAPONS.minigun.gap;
                if (a._sees) this._fireWeapon(a, 'minigun', this._muzzleOf(a).clone(), this._lastPlayer);
            }
        } else if (a._sees && a.fireCd <= 0 && dist < 140) {
            a.fireCd = rand(POLICE_WEAPONS.minigun.cd[0], POLICE_WEAPONS.minigun.cd[1]);
            a.burstLeft = POLICE_WEAPONS.minigun.burst;
            a.burstTimer = 0;
        }
        a.rocketCd = (a.rocketCd === undefined ? rand(3, 6) : a.rocketCd) - dt;
        if (a._sees && a.rocketCd <= 0 && dist < 170) {
            a.rocketCd = rand(POLICE_WEAPONS.heliRocket.cd[0], POLICE_WEAPONS.heliRocket.cd[1]);
            this._fireWeapon(a, 'heliRocket', this._muzzleOf(a).clone(), this._lastPlayer);
        }
    }

    /** FBI agents blink about: in on you when they see you far off, or to where they're searching. */
    _agentTeleport(off, playerPos, target) {
        if (off.teleportCd > 0 || off.holdUntil > 0) return;
        const d = Math.hypot(playerPos.x - off.position.x, playerPos.z - off.position.z);
        let to = null;
        if (off._sees && (d > 30 || (off.hp < off.maxHp * 0.5 && !off._fled))) {
            if (off.hp < off.maxHp * 0.5) off._fled = true;
            to = this._freeSpot(playerPos.x, playerPos.z, 8, 15);
        } else if (!off._sees && off.timeUnseen > 4) {
            const s = target || this._searchPoint(off);
            to = this._freeSpot(s.x, s.z, 1, 8);
        }
        if (!to) return;
        off.teleportCd = rand(5, 9);
        const fy = off.position.y;
        this._addFx('teleport', off.position.x, fy, off.position.z, 1, 0x39ff14);
        off.position.x = to.x;
        off.position.z = to.z;
        off.position.y = this._ground(to.x, to.z);
        if (off.ai) { off.ai.prevX = to.x; off.ai.prevZ = to.z; }
        off.timeUnseen = 0;
        off._losT = 0;
        this._addFx('teleport', to.x, off.position.y, to.z, 1, 0x39ff14);
        this.sfx.play('teleport', this._vol(off.position, 70));
    }

    /** Debug: jump to a tier / wave state. */
    debugWave(tier = this.tier + 1, pos = null) {
        if (this.wantedLevel <= 0) this._startChase(pos || this._lastPlayer, 2);
        this._removeAllUnits();
        this.tier = Math.max(0, Math.min(POLICE_TIERS.length - 1, tier)) - 1;
        if (this.tier < 0) {
            this.tier = 0;
            this.phase = 'active';
            return;
        }
        this._startNextWave();
    }
}
