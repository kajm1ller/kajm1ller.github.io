/**
 * js/game/ohioSigns.js
 *
 * Traffic signs out in Ohio (Bowling Green's and the modelled towns' come from their traffic network: roadSigns.js,
 * streetSigns.js), from tools/ohio/buildOhioProps.mjs: stop, all-way stop and yield signs at junctions, speed limit
 * signs along the roads (`signs`: [x, z, yaw, kind], dm / mrad; kind 0 stop, 1 all-way, 2 yield, >= 10 mph) and green
 * street name blades at junctions (`nameSigns`, drawn by a StreetSigns kept round its own origin). The faces are
 * roadSigns.js's; instanced and anchored (renderAnchor.js). ohioProps.js hands it what's round the player.
 *
 *   const signs = new OhioSigns(scene);  signs.setData(signs, names, nameSigns, ground, origin);  signs.update(camPos)
 */
import * as THREE from 'three';
import { anchorInstances } from './renderAnchor.js';
import { canvasTexture, stopTexture, plaqueTexture, speedTexture } from './roadSigns.js';
import { StreetSigns } from './streetSigns.js';
import { dropOntoGround } from './groundDrop.js';

const MAX = 6000;
const MPHS = [15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70];

function yieldTexture() {
    // (a CircleGeometry of 3 sides, point down: its corners at uv (0.5, 0), (0.933, 0.75), (0.067, 0.75))
    return canvasTexture(256, 256, (g) => {
        g.clearRect(0, 0, 256, 256);
        const tri = (k) => { g.beginPath(); g.moveTo(128, 256 - k * 2); g.lineTo(239 - k * 1.73, 64 + k); g.lineTo(17 + k * 1.73, 64 + k); g.closePath(); };
        tri(0); g.fillStyle = '#c4161c'; g.fill();
        tri(26); g.fillStyle = '#ffffff'; g.fill();
        g.fillStyle = '#c4161c';
        g.font = 'bold 34px Arial, Helvetica, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('YIELD', 128, 118);
    });
}

export class OhioSigns {
    constructor(scene) {
        this.scene = scene;
        const metal = new THREE.MeshStandardMaterial({ name: 'OhioSignPost', color: 0x8c9196, roughness: 0.45, metalness: 0.7 });
        const back = new THREE.MeshStandardMaterial({ name: 'OhioSignBack', color: 0x9aa0a6, roughness: 0.5, metalness: 0.6 });
        const face = (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.55, metalness: 0.05, transparent: true, alphaTest: 0.5 });
        const post = new THREE.BoxGeometry(0.06, 1, 0.06); post.translate(0, 0.5, 0);
        const oct = new THREE.CircleGeometry(0.4, 8); oct.rotateZ(Math.PI / 8);
        const tri = new THREE.CircleGeometry(0.5, 3); tri.rotateZ(-Math.PI / 2);
        const plaque = new THREE.PlaneGeometry(0.62, 0.23), speed = new THREE.PlaneGeometry(0.6, 0.8);
        const mk = (g, m, name, max = MAX) => {
            const mesh = new THREE.InstancedMesh(g, m, max);
            mesh.name = name; mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
            mesh.castShadow = true; mesh.receiveShadow = true;
            scene.add(mesh);
            return anchorInstances(mesh);
        };
        this.posts = mk(post, metal, 'ohio_sign_posts', MAX * 2);
        // [front, back] per kind: 0 stop, 1 all-way plaque, 2 yield, then the speed limits
        this.kinds = [
            [mk(oct, face(stopTexture()), 'ohio_stop_signs'), mk(oct, back, 'ohio_stop_backs')],
            [mk(plaque, face(plaqueTexture('ALL WAY', '#ffffff', '#c4161c', '#ffffff')), 'ohio_allway_plaques', 1500), mk(plaque, back, 'ohio_plaque_backs', 1500)],
            [mk(tri, face(yieldTexture()), 'ohio_yield_signs', 1500), mk(tri, back, 'ohio_yield_backs', 1500)],
        ];
        this.speedAt = new Map();
        for (const mph of MPHS) { this.speedAt.set(mph, this.kinds.length); this.kinds.push([mk(speed, face(speedTexture(mph)), `ohio_speed_${mph}`, 800), mk(speed, back, `ohio_speed_${mph}_backs`, 800)]); }
        this.names = null;
        this.count = 0;
        this.nameCount = 0;
    }

    /** What to draw: `signs` / `nameSigns` as in the bake (absolute dm, names into `names`), stood on ground(x, z). */
    setData(signs, names, nameSigns, ground, origin) {
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
        const n = new Array(this.kinds.length).fill(0);
        let np = 0;
        const put = (k, x, y, z, yaw, h) => {
            const [front, rear] = this.kinds[k];
            if (n[k] >= front.instanceMatrix.count) return;
            const nx = Math.sin(yaw), nz = Math.cos(yaw);
            front.setMatrixAt(n[k], m.compose(p.set(x + nx * 0.04, y + h, z + nz * 0.04), q.setFromEuler(e.set(0, yaw, 0)), one));
            rear.setMatrixAt(n[k], m.compose(p.set(x + nx * 0.035, y + h, z + nz * 0.035), q.setFromEuler(e.set(0, yaw + Math.PI, 0)), one));
            n[k]++;
        };
        for (let i = 0; i + 3 < signs.length && np < this.posts.instanceMatrix.count; i += 4) {
            const x = signs[i] / 10, z = signs[i + 1] / 10, yaw = signs[i + 2] / 1000, kind = signs[i + 3];
            const y = ground(x, z);
            if (!Number.isFinite(y)) continue;
            const k = kind < 10 ? (kind === 2 ? 2 : 0) : this.speedAt.get(Math.max(15, Math.min(70, Math.round(kind / 5) * 5)));
            this.posts.setMatrixAt(np++, m.compose(p.set(x, y, z), q.identity(), new THREE.Vector3(1, kind < 10 ? 2.55 : 2.5, 1)));
            put(k, x, y, z, yaw, kind === 2 ? 2.2 : kind < 10 ? 2.25 : 2.1);
            if (kind === 1) put(1, x, y, z, yaw, 1.72);
        }
        this.posts.count = np;
        this.posts.visible = np > 0;
        this.posts.instanceMatrix.needsUpdate = true;
        this.kinds.forEach(([front, rear], k) => {
            for (const mesh of [front, rear]) { mesh.count = n[k]; mesh.visible = n[k] > 0; mesh.instanceMatrix.needsUpdate = true; }
        });
        this.count = np;
        // the street names: a fresh StreetSigns round the player (its atlas holds just these names)
        if (this.names) this.names.dispose();
        this.names = null;
        this.nameCount = 0;
        if (nameSigns.length) {
            this.names = new StreetSigns(this.scene, { names, signs: nameSigns }, { origin: { x: Math.round(origin.x), z: Math.round(origin.z) } });
            dropOntoGround(this.names.group, ground);
            this.nameCount = this.names.signs.length;
        }
    }

    update(camPos) {
        if (this.names) this.names.update(camPos);
    }
}
