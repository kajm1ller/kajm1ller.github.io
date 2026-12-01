/**
 * js/game/townProps.js
 *
 * The landmarks of the modelled towns that aren't buildings (js/game/data/towns/index.json, tools/ohio/towns/): for
 * now their water towers, a spheroid tank on one fluted pedestal with the town's name round it. Each is built once
 * the player is within SHOW m and the ground under it has arrived (terrain tiles), kept round its own position
 * (precise far out), with a collider round the pedestal.
 *
 *   const tp = new TownProps({ scene, ground, terrain, addCollider }); await tp.init(); tp.update(x, z);
 */
import * as THREE from 'three';

const SHOW = 4000;

/** The water tower's profile (lathe points, x = radius, y = height) for a tank radius r on a tower h tall. */
export function towerProfile(h, r) {
    const ped = 1.6, base = 4.2, neck = h - r * 1.55;
    const pts = [[0.01, 0], [base, 0], [base, 0.6], [ped * 1.45, 3], [ped, 8], [ped, neck - 3], [ped * 1.6, neck - 0.5]];
    // the tank: a squashed sphere from the neck round to the top
    for (let i = 0; i <= 14; i++) {
        const a = -Math.PI / 2 + (Math.PI * i) / 14;
        pts.push([Math.max(ped * 1.6, Math.cos(a) * r), neck + r * 0.78 * (1 + Math.sin(a))]);
    }
    pts.push([0.01, neck + r * 1.56 + 0.05]);
    return pts.map(([x, y]) => new THREE.Vector2(x, y));
}

function nameTexture(text) {
    const c = document.createElement('canvas');
    c.width = 2048; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#f2f3f1'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#1f3f7a'; g.font = 'bold 150px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    // twice round: the name reads from either side
    g.fillText(text, c.width * 0.25, c.height / 2);
    g.fillText(text, c.width * 0.75, c.height / 2);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

export class TownProps {
    constructor({ scene, ground, terrain = null, addCollider = null, url = '/js/game/data/towns/index.json' }) {
        Object.assign(this, { scene, ground, terrain, addCollider, url });
        this.towers = [];   // { x, z, h, r, color, text, mesh }
        this.stats = { towers: 0, built: 0 };
    }

    async init() {
        try {
            const r = await fetch(this.url, { cache: 'no-cache' });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            for (const t of (await r.json()).towns || []) for (const w of t.waterTowers || []) this.towers.push({ ...w, mesh: null });
        } catch (e) {
            console.info('[TownProps] none:', e.message);
        }
        this.stats.towers = this.towers.length;
        return this;
    }

    _build(w) {
        const y = this.ground(w.x, w.z);
        const g = new THREE.Group();
        g.name = 'water_tower';
        const paint = new THREE.MeshStandardMaterial({ color: w.color || '#f2f3f1', roughness: 0.55, metalness: 0.15 });
        const body = new THREE.Mesh(new THREE.LatheGeometry(towerProfile(w.h, w.r), 40), paint);
        body.castShadow = body.receiveShadow = true;
        g.add(body);
        if (w.text) {
            // the name on a band round the tank's widest part
            const neck = w.h - w.r * 1.55, band = new THREE.CylinderGeometry(w.r + 0.03, w.r + 0.03, w.r * 0.42, 48, 1, true);
            const m = new THREE.Mesh(band, new THREE.MeshStandardMaterial({ map: nameTexture(w.text), roughness: 0.55, metalness: 0.15 }));
            m.position.y = neck + w.r * 0.78;
            g.add(m);
        }
        g.position.set(w.x, y, w.z);
        g.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });
        g.updateMatrixWorld(true);
        this.scene.add(g);
        w.mesh = g;
        if (this.addCollider) this.addCollider(w.x - 2.2, y, w.z - 2.2, w.x + 2.2, y + w.h, w.z + 2.2);
        this.stats.built++;
    }

    update(x, z) {
        for (const w of this.towers) {
            if (w.mesh || Math.hypot(w.x - x, w.z - z) > SHOW) continue;
            if (this.terrain && this.terrain.groundReadyAt && !this.terrain.groundReadyAt(w.x, w.z)) continue;
            this._build(w);
        }
    }
}
