/**
 * The vestibules' automatic sliding doors: glass leaves in brushed frames in each doorway of the outer and inner walls (two
 * doorways a wall, two leaves each). They slide apart when anyone (you, a shopper, a worker) comes near and close behind them;
 * mostly shut they're solid (`blocked`).
 */
import * as THREE from 'three';
import { ENTRANCES } from './walmartLayout.js';

export const DOORS = { HALF: 1.4, SENSE_X: 2.2, SENSE_Z: 2.6, SPEED: 2.2, SLIDE: 1.3, SOLID_BELOW: 0.55, H: 2.45 };

export class SlidingDoors {
    constructor(y0) {
        this.group = new THREE.Group();
        this.group.name = 'walmart_doors';
        this.doors = [];
        const glass = new THREE.MeshStandardMaterial({ color: 0xa9c6cf, transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.1, depthWrite: false });
        const frame = new THREE.MeshStandardMaterial({ color: 0x9ea3a6, roughness: 0.35, metalness: 0.75 });
        const pull = new THREE.MeshStandardMaterial({ color: 0x2a2b2c, roughness: 0.5 });
        const H = DOORS.H, W = DOORS.HALF;
        const leaf = (side) => {
            const g = new THREE.Group();
            const pane = new THREE.Mesh(new THREE.BoxGeometry(W - 0.08, H - 0.12, 0.02), glass);
            pane.renderOrder = 2;
            g.add(pane);
            for (const [w, h, x, y] of [[W, 0.06, 0, H / 2 - 0.03], [W, 0.12, 0, -H / 2 + 0.06], [0.05, H, -W / 2 + 0.025, 0], [0.05, H, W / 2 - 0.025, 0]]) {
                const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), frame);
                b.position.set(x, y, 0);
                g.add(b);
            }
            // a rubber seal down the meeting edge
            const seal = new THREE.Mesh(new THREE.BoxGeometry(0.02, H - 0.1, 0.055), pull);
            seal.position.x = -side * (W / 2 - 0.01);
            g.add(seal);
            return g;
        };
        for (const e of ENTRANCES) {
            const c = (e.x0 + e.x1) / 2;
            for (const z of [e.zOut, e.zIn]) for (const dx of [-4.8, 4.8]) {
                const d = { x: c + dx, z, open: 0, leaves: [] };
                for (const side of [-1, 1]) {
                    const l = leaf(side);
                    l.position.set(d.x + side * W / 2, y0 + H / 2 + 0.01, z + 0.07);   // (just in front of the fixed sidelights)
                    l.userData.side = side;
                    this.group.add(l);
                    d.leaves.push(l);
                }
                this.doors.push(d);
            }
        }
    }

    /** `bodies`: [{ x, z }] of everyone who might walk through (you and the store's people). */
    update(dt, bodies) {
        for (const d of this.doors) {
            let want = 0;
            for (const b of bodies) if (Math.abs(b.x - d.x) < DOORS.SENSE_X && Math.abs(b.z - d.z) < DOORS.SENSE_Z) { want = 1; break; }
            // (opens quickly, closes a little slower, eased)
            d.open = want ? Math.min(1, d.open + dt * DOORS.SPEED) : Math.max(0, d.open - dt * DOORS.SPEED * 0.7);
            const k = d.open * d.open * (3 - 2 * d.open);
            for (const l of d.leaves) l.position.x = d.x + l.userData.side * (DOORS.HALF / 2 + k * DOORS.SLIDE);
        }
    }

    /** A circle at (x, z) of radius r runs into a door that's still mostly shut. */
    blocked(x, z, r) {
        for (const d of this.doors) {
            if (d.open > DOORS.SOLID_BELOW || Math.abs(x - d.x) > DOORS.HALF + r || Math.abs(z - d.z) > r + 0.05) continue;
            return true;
        }
        return false;
    }
}
