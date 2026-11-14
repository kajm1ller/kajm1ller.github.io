/**
 * js/game/downtownCruiser.js
 *
 * Downtown at night there's a white lifted pickup with a white underglow doing laps of the bar district, leaning on
 * its horn. It's one traffic agent (TrafficManager's lane-following and IDM, so it stops for lights and cars) with
 * its own mesh, so the population recycler leaves it alone; this keeps it inside the district box and takes it away
 * by day or once the player has left.
 *
 *   const cruiser = new DowntownCruiser({ traffic, scene, roadNetwork, district, Vehicle, TrafficAgent });
 *   cruiser.update(dt, { night, center, honk: (v, pattern) => ... })
 */
import * as THREE from 'three';

export const CRUISER_CONFIG = {
    NIGHT: 0.6,            // nightFactor it comes out at
    NEAR: 220,             // m: the player within this of the district box keeps it there
    LEASH: 40,             // m outside the box it may wander before it's put back (out of sight)
    UNSEEN: 120,           // m from the player it must be to be moved or taken away
    SPEED: 9,              // m/s: cruising, not going anywhere
    HONK: [1.2, 4.5],      // s between honks
    PATTERNS: [['double', 4], ['long', 3], ['tap', 2], ['angry', 2]],
    COLOR: 0xf4f4f4
};

let _glowTex = null;
/** A soft white rounded-rectangle pool of light, for the ground under the truck. */
function glowTexture() {
    if (_glowTex) return _glowTex;
    const c = document.createElement('canvas');
    c.width = 64; c.height = 128;
    const g = c.getContext('2d');
    g.filter = 'blur(10px)';
    g.fillStyle = '#fff';
    g.fillRect(16, 18, 32, 92);
    _glowTex = new THREE.CanvasTexture(c);
    return _glowTex;
}

/** The underglow: LED strips along the frame and the light they throw on the road. */
export function addUnderglow(v) {
    const L = v.length || 5.6, W = v.width || 2.35;
    const group = new THREE.Group();
    group.name = 'underglow';
    const pool = new THREE.Mesh(
        new THREE.PlaneGeometry(W + 2.4, L + 2.6),
        new THREE.MeshBasicMaterial({
            map: glowTexture(), color: 0xeef4ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending,
            depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4
        })
    );
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.04;
    group.add(pool);
    const led = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const ground = (v.model && v.model.ground) || 0.8;
    for (const s of [-1, 1]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, L * 0.7), led);
        strip.position.set(s * (W / 2 - 0.25), ground - 0.04, 0);
        group.add(strip);
    }
    for (const s of [-1, 1]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.6, 0.03, 0.04), led);
        strip.position.set(0, ground - 0.04, s * (L / 2 - 0.5));
        group.add(strip);
    }
    v.mesh.add(group);
    return group;
}

export class DowntownCruiser {
    constructor({ traffic, scene, roadNetwork, district, Vehicle, TrafficAgent }) {
        this.traffic = traffic;
        this.scene = scene;
        this.roads = roadNetwork;
        this.box = district;
        this.Vehicle = Vehicle;
        this.TrafficAgent = TrafficAgent;
        this.truck = null;
        this.agent = null;
        this.honkIn = 2;
    }

    _outside(p, margin) {
        const b = this.box;
        return p.x < b.minX - margin || p.x > b.maxX + margin || p.z < b.minZ - margin || p.z > b.maxZ + margin;
    }

    /** A street spot inside the district out of the player's way. */
    _spot(center) {
        const b = this.box;
        const pts = this.roads.getSpawnPointsNear(center.x, center.z, 60, 250, 1, 16, this.traffic.vehicles,
            (p) => !this._outside(p, -10));
        if (pts.length) return pts[0];
        // the player is too far off for "near them": anywhere in the box
        const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
        const any = this.roads.getSpawnPointsNear(cx, cz, 0, 400, 1, 16, this.traffic.vehicles, (p) => !this._outside(p, -10));
        return any.length ? any[0] : null;
    }

    _spawn(center) {
        const sp = this._spot(center);
        if (!sp) return;
        const v = new this.Vehicle('downtown_lifted', sp.x, sp.z, sp.yaw, CRUISER_CONFIG.COLOR, false, 'lifted');
        v.initMesh(this.scene);
        addUnderglow(v);
        v.isCruiser = true;
        const agent = new this.TrafficAgent(v, sp.laneId, sp.index, CRUISER_CONFIG.SPEED);
        v.speed = CRUISER_CONFIG.SPEED * 0.6;
        agent.place(this.traffic.net, sp.laneId, sp.index);
        this.traffic.agents.push(agent);
        this.traffic.vehicles.push(v);
        this.truck = v;
        this.agent = agent;
    }

    _despawn() {
        this.traffic.forgetVehicle(this.truck);
        if (this.truck.mesh && this.truck.mesh.parent) this.truck.mesh.parent.remove(this.truck.mesh);
        this.truck = this.agent = null;
    }

    /**
     * @param {number} dt
     * @param {{ night: number, center: {x, z}, honk: (v, pattern: string) => void }} o
     */
    update(dt, { night, center, honk }) {
        const C = CRUISER_CONFIG;
        const want = night >= C.NIGHT && !this._outside(center, C.NEAR) && !this.traffic.replicaMode;
        const v = this.truck;
        if (v && (this.agent.retired || v.isPlayer || v.driverDead || v.driverGone)) {
            this.truck = this.agent = null;     // stolen or wrecked: it's just a truck now, underglow and all
            return;
        }
        if (!v) {
            if (want) this._spawn(center);
            return;
        }
        const far = Math.hypot(v.position.x - center.x, v.position.z - center.z) > C.UNSEEN;
        if (!want) {
            if (far) this._despawn();
            return;
        }
        if (far && this._outside(v.position, C.LEASH)) {
            const sp = this._spot(center);
            if (sp) {
                v.position.set(sp.x, 0, sp.z);
                v.yaw = sp.yaw;
                v.speed = C.SPEED * 0.6;
                this.agent.place(this.traffic.net, sp.laneId, sp.index);
            }
        }
        this.honkIn -= dt;
        if (this.honkIn <= 0) {
            this.honkIn = C.HONK[0] + Math.random() * (C.HONK[1] - C.HONK[0]);
            if (Math.hypot(v.position.x - center.x, v.position.z - center.z) < 250) honk(v, pick(C.PATTERNS));
        }
    }
}

function pick(table) {
    let total = 0;
    for (const [, w] of table) total += w;
    let r = Math.random() * total;
    for (const [k, w] of table) if ((r -= w) <= 0) return k;
    return table[0][0];
}
