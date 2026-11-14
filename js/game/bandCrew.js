/**
 * Kaj Simulator - the band you can see: while you've got the Strat out and the song has them, a drummer on the stool and
 * a bass player by the bass amp, both playing the notes the band is playing (band.js onNote, on the audio clock).
 * People are the town's own rigs (pedestrians.js), drawn as plain meshes. The drummer's arms and sticks are the kit's
 * own (drums.js: they already reach every piece), so only the rest of the body is theirs. The bass hangs off the
 * player's torso and their arms are solved to its neck and strings (`aimArm`).
 */
import * as THREE from 'three';
import { resetRig, poseSeated } from './avatarPose.js';
import { ARM_LOOK } from './vmArms.js';
import { DRUM_MAP } from './drumSamples.js';
import { DRUM_PIECES, pickHand } from './drums.js';

const UPPER = 0.29, FORE = 0.3;     // pedestrians.js's arm: shoulder to elbow, elbow to hand
const BASS_TUNING = [28, 33, 38, 43];

const PIECE = Object.fromEntries(DRUM_PIECES.map((P) => [P.id, P]));
const BY_SAMPLE = { kick: 'kick', snare: 'snare', rim: 'snare', stick: 'snare', hatC: 'hat', hatP: 'hat', hatO: 'hatO', hatH: 'hatO', crash: 'crash', crash2: 'crash', splash: 'crash', ride: 'ride', bell: 'ride', tamb: 'hat', cowbell: 'ride' };
const TOMS = { 50: 'tom1', 48: 'tom1', 47: 'tom2', 45: 'tom2', 43: 'floor', 41: 'floor' };
/** The kit's piece (drums.js DRUM_PIECES) a drum number is played on, or null. */
export function pieceForNote(note) {
    const m = DRUM_MAP[note];
    return m ? PIECE[TOMS[note] || BY_SAMPLE[m.p]] || null : null;
}

/** String and fret for a pitch on the bass, staying near the hand's fret; null if it's below the bass. */
export function bassFinger(midi, near = 5) {
    let best = null;
    for (let s = 0; s < BASS_TUNING.length; s++) {
        const f = midi - BASS_TUNING[s];
        if (f < 0 || f > 20) continue;
        const cost = Math.abs(f - near) + (f === 0 ? 1 : 0);
        if (!best || cost < best.cost) best = { s, f, cost };
    }
    return best && { string: best.s, fret: best.f };
}

const _p = new THREE.Vector3(), _t = new THREE.Vector3(), _q = new THREE.Quaternion(), _swivel = new THREE.Quaternion();
/**
 * Two-bone arm: turns `shoulder` and bends `elbow` (a joint hanging along -y, bending forward on -x rotation) to bring the
 * hand to `target` (in the shoulder's parent's frame). `out` swivels the elbow round the shoulder-hand line.
 */
export function aimArm(shoulder, elbow, target, out = 0) {
    _t.copy(target).sub(shoulder.position);
    const d = Math.min(UPPER + FORE - 0.002, Math.max(Math.abs(UPPER - FORE) + 0.01, _t.length()));
    const cos = THREE.MathUtils.clamp((d * d - UPPER * UPPER - FORE * FORE) / (2 * UPPER * FORE), -1, 1), bend = Math.acos(cos);
    elbow.rotation.set(-bend, 0, 0);
    _p.set(0, -UPPER - FORE * Math.cos(bend), FORE * Math.sin(bend)).normalize();
    _t.normalize();
    _q.setFromUnitVectors(_p, _t);
    if (out) _q.premultiply(_swivel.setFromAxisAngle(_t, out));
    shoulder.quaternion.copy(_q);
}

/** One of the town's people as plain meshes, in a black hoodie and a fixed size (so arms reach what they're aimed at). */
function member(peds, seed, skinHex) {
    const mesh = peds.createPedestrianMesh(seed, { style: 'adult' }), rig = mesh.userData.rig, geos = peds.renderer.meshes, look = mesh.userData.look;
    const skinWas = new THREE.Color(look.skin).getHex();
    mesh.scale.set(1, 1, 1);
    for (const b of rig.bindings) {
        const g = geos[b.part] && geos[b.part].geometry;
        if (!g) continue;
        let color = b.color;
        if (b.part === 'torso' || b.part === 'upperArm' || b.part === 'forearm') color = new THREE.Color(ARM_LOOK.sleeve);
        else if (color.getHex() === skinWas) color = new THREE.Color(skinHex);
        const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
        m.frustumCulled = false;
        b.joint.add(m);
    }
    return { mesh, rig };
}

export class BandCrew {
    /**
     * @param {object} o { peds, kit (buildDrumKit), spot { x, y, z, yaw } (where the bass player stands), buildBass, neck (BASS_NECK), scene, onBuilt(root) }
     */
    constructor(o) {
        this.o = o;
        this.drumsOn = false;
        this.bassOn = false;
        this.q = [];                // notes waiting for their moment: { part, note, t, dur }
        this.last = { 1: { id: '', t: -1e3 }, '-1': { id: '', t: -1e3 } };
        this.nod = 0;
        this.pluck = 0;
        this.fret = 5;
        this.fretK = 5;
        this.string = 1;
        this.t = 0;
        this.drummer = null;
        this.bassist = null;
    }

    /** A note from the band or the sequencer at audio time t. */
    note(part, note, t, dur = 0.2) { this.q.push({ part, note, t, dur }); }
    clear() { this.q.length = 0; }

    _buildDrummer() {
        const { peds, kit, onBuilt } = this.o, d = member(peds, 90211, ARM_LOOK.skin);
        d.mesh.position.set(0, 0, 0.5);
        d.mesh.rotation.y = Math.PI;      // (the drummer looks along the kit's -z)
        // the kit has the arms
        d.rig.shoulderL.visible = d.rig.shoulderR.visible = false;
        kit.group.add(d.mesh);
        d.mesh.updateMatrixWorld(true);
        this.drummer = d;
        if (onBuilt) onBuilt(d.mesh);
    }
    _buildBassist() {
        const { peds, spot, buildBass, neck, scene, onBuilt } = this.o, b = member(peds, 51877, 0xa8704a);
        b.mesh.position.set(spot.x, spot.y, spot.z);
        b.mesh.rotation.y = spot.yaw;
        // the bass on its strap: body at the belly, neck up to their left, strings facing out
        const bass = buildBass(), holder = new THREE.Group();
        holder.rotation.z = -1.17;
        holder.position.set(0, 0, 0);
        holder.add(bass.group);
        // where the strings cross the pickups sits just right of the belly button, in front of the shirt
        const at = new THREE.Vector3(0, neck.PICK_Y, 0).applyEuler(holder.rotation);
        holder.position.set(-0.05 - at.x, 0.13 - at.y, 0.13);
        holder.updateMatrix();
        b.rig.torso.add(holder);
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.72, 0.012), new THREE.MeshStandardMaterial({ color: 0x1a1412, roughness: 0.9 }));
        strap.position.set(0.02, 0.3, 0.135);
        strap.rotation.z = -0.62;
        b.rig.torso.add(strap);
        scene.add(b.mesh);
        b.mesh.updateMatrixWorld(true);
        this.bassist = { ...b, bass, holder, target: new THREE.Vector3() };
        if (onBuilt) onBuilt(b.mesh);
    }

    /** Who's playing right now. */
    show(drums, bass) {
        if (drums && !this.drummer) this._buildDrummer();
        if (bass && !this.bassist) this._buildBassist();
        this.drumsOn = !!drums;
        this.bassOn = !!bass;
        if (this.drummer) this.drummer.mesh.visible = this.drumsOn;
        if (this.bassist) this.bassist.mesh.visible = this.bassOn;
    }

    /** Where the bass player's lead plugs in, world. */
    bassJack(v) { const b = this.bassist.bass; return b.group.localToWorld(v.copy(b.jack)); }

    update(dt, now) {
        this.t += dt;
        // (a hit starts a touch early: the stick is on its way down when the sound starts)
        while (this.q.length) {
            let due = -1;
            for (let i = 0; i < this.q.length; i++) if (this.q[i].t - 0.03 <= now) { due = i; break; }
            if (due < 0) break;
            const n = this.q.splice(due, 1)[0];
            if (n.part === 'drums') this._hit(n.note);
            else if (n.part === 'bass') this._bassNote(n.note);
        }
        this.nod = Math.max(0, this.nod - dt * 5);
        this.pluck = Math.max(0, this.pluck - dt * 9);
        if (this.drumsOn && this.drummer) this._poseDrummer();
        if (this.bassOn && this.bassist) this._poseBassist(dt);
    }

    _hit(note) {
        const P = pieceForNote(note), kit = this.o.kit;
        if (!P) return;
        // (the hat's pedal is a foot we don't draw; everything else gets a stick)
        const side = P.foot || note === 44 ? 0 : pickHand(P, this.last, this.t);
        if (side) this.last[side] = { id: P.id, t: this.t };
        kit.hit(P, side);
        if (P.id === 'snare' || P.id === 'kick') this.nod = 1;
    }
    _bassNote(midi) {
        const f = bassFinger(midi, this.fret);
        if (!f) return;
        this.string = f.string;
        if (f.fret > 0) this.fret = f.fret;
        this.pluck = 1;
        if (this.bassist) this.bassist.bass.pluck(f.string);
    }

    _poseDrummer() {
        const { rig } = this.drummer;
        poseSeated(rig, 0.46, 1, 'none', this.t);
        rig.neck.rotation.y = 0;
        rig.neck.rotation.x = 0.08 + this.nod * 0.16;
        rig.torso.rotation.x = 0.06 + this.nod * 0.03;
        rig.torso.rotation.z = Math.sin(this.t * 1.7) * 0.015;
    }
    _poseBassist(dt) {
        const B = this.bassist, { rig, holder, bass, target } = B, N = this.o.neck;
        resetRig(rig);
        // a stance, a little give in the knees, moving to it
        rig.legL.rotation.set(0.06, 0, 0.1);
        rig.legR.rotation.set(-0.06, 0, -0.1);
        rig.body.position.y = -0.008 - this.nod * 0.012;
        rig.torso.rotation.x = 0.05 + this.pluck * 0.012;
        rig.torso.rotation.z = Math.sin(this.t * 1.4) * 0.012;
        rig.neck.rotation.x = 0.26 + this.pluck * 0.06;      // (looking at the neck)
        rig.neck.rotation.y = 0.32;
        bass.update(dt);
        // the fretting hand: behind the neck, sliding to its fret
        this.fretK += (this.fret - this.fretK) * Math.min(1, dt * 16);
        const y = (N.fretY(Math.max(0, this.fretK - 1)) + N.fretY(this.fretK)) / 2;
        target.set(0, y, N.STRING_Z - 0.035).applyMatrix4(holder.matrix);
        target.y -= 0.03;
        aimArm(rig.shoulderL, rig.elbowL, target, 0.5);
        // the plucking hand: over the strings, the fingers working the string played
        target.set(N.stringX(this.string, N.PICK_Y) + (this.pluck - 0.5) * 0.018, N.PICK_Y + 0.02, N.STRING_Z + 0.055).applyMatrix4(holder.matrix);
        aimArm(rig.shoulderR, rig.elbowR, target, -0.35);
    }
}
