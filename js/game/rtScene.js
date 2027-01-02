/**
 * js/game/rtScene.js
 *
 * Hands the Photorealistic setting's rays (photoFx.js) the world near you: finds the big things that don't move (ground,
 * roads, buildings, bridges, trees), has rtWorker.js build a tree of their triangles, and swaps it in when it's done.
 * People, cars and props aren't in it (they'd be stale at once): the rays find those on screen instead.
 *
 *   const rt = new RtScene({ scene, renderer });
 *   rt.update(camera.position);       // each frame; cheap unless you've moved on
 *   rt.nodes, rt.tris                 // textures; rt.origin: what they're relative to; rt.ready
 */
import * as THREE from 'three';

export const RT_CONFIG = {
    RADIUS: 230,         // m round you that rays can hit
    MOVE: 45,            // m you go before it's rebuilt round you
    RECHECK: 4000,       // ms: how often it looks for things that loaded, went, or lit up
    MIN_SIZE: 4,         // m: smaller things (cars, people, props) are left to the screen
    WIDTH: 2048,
    COPY: 400000         // vertices copied for the worker in one frame
};
// Things that move, or aren't solid, or lie flat on something that's in already
const SKIP = /^(sky|weather|aircraft|plane|heli|street_signs|road_markings|train|grass|imogen|tornado|space)/i;
const _m = new THREE.Matrix4(), _s = new THREE.Sphere(), _v = new THREE.Vector3(), _c = new THREE.Color();

export class RtScene {
    constructor({ scene, renderer }) {
        this.scene = scene;
        this.renderer = renderer;
        this.nodes = this.tris = null;
        this.origin = new THREE.Vector3();
        this.ready = false;
        this.stats = { triangles: 0, depth: 0, ms: 0, builds: 0 };
        this._ids = new Map();          // geometry -> { id, key }
        this._nextId = 1;
        this._looks = new Map();        // material -> { alb, emi }
        this._queue = [];
        this._focus = null;
        this._sig = '';
        this._checkAt = 0;
        this._busy = false;
        this.worker = new Worker(new URL('./rtWorker.js', import.meta.url), { type: 'module' });
        this.worker.onmessage = (e) => this._built(e.data);
        this.worker.onerror = (e) => { console.warn('[RT] worker failed:', e.message || e); this._busy = true; };
    }

    /** The colour of a material as light bounces off it: its texture's average (from the smallest mip), times its colour. */
    _average(tex) {
        if (!this._avg) {
            this._avg = {
                rt: new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }),
                px: new Uint8Array(4),
                cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
                mesh: new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
                    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: { t: { value: null } },
                    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
                    fragmentShader: 'uniform sampler2D t; out vec4 o; void main() { vec4 s = vec4(0.0); for (int i = 0; i < 16; i++) s += textureLod(t, (vec2(i & 3, i >> 2) + 0.5) / 4.0, 20.0); s /= 16.0; o = vec4(sqrt(s.rgb), 1.0); }'
                }))
            };
            this._avg.mesh.frustumCulled = false;
        }
        const A = this._avg, r = this.renderer, was = r.getRenderTarget();
        A.mesh.material.uniforms.t.value = tex;
        r.setRenderTarget(A.rt);
        r.render(A.mesh, A.cam);
        r.readRenderTargetPixels(A.rt, 0, 0, 1, 1, A.px);
        r.setRenderTarget(was);
        return [0, 1, 2].map((i) => (A.px[i] / 255) ** 2);
    }
    _look(m) {
        let L = this._looks.get(m);
        if (!L) {
            L = { map: [1, 1, 1], emap: [1, 1, 1] };
            try {
                if (m.map && m.map.isTexture) L.map = this._average(m.map);
                if (m.emissiveMap && m.emissiveMap.isTexture) L.emap = m.emissiveMap === m.map ? L.map : this._average(m.emissiveMap);
            } catch (e) { /* (grey will do) */ }
            this._looks.set(m, L);
        }
        const c = m.color || _c.set(0xffffff);
        const alb = [c.r * L.map[0], c.g * L.map[1], c.b * L.map[2]].map((v) => Math.min(0.9, v));
        const k = m.emissive ? m.emissiveIntensity : 0;
        const emi = k ? [m.emissive.r * L.emap[0] * k, m.emissive.g * L.emap[1] * k, m.emissive.b * L.emap[2] * k] : [0, 0, 0];
        return { alb, emi };
    }

    /** Everything near `p` worth sending: { items, trees, meshes, sig }. */
    _collect(p) {
        const R = RT_CONFIG.RADIUS + RT_CONFIG.MOVE, items = [], trees = [], geoms = [];
        let sig = 0;
        const visit = (o) => {
            if (!o.visible || SKIP.test(o.name)) return;
            if (o.isInstancedMesh) { if (o.material.name.startsWith('TreeCrowns') && o.name === 'trees_near') this._trees(o, p, trees); }
            else if (o.isMesh && !o.isSkinnedMesh) this._mesh(o, p, R, items, geoms);
            for (const c of o.children) visit(c);
        };
        for (const c of this.scene.children) visit(c);
        for (const it of items) { sig = (sig * 31 + it.id) >>> 0; for (const g of it.groups) sig = (sig + Math.round(g.emi[0] * 20) * 7919) >>> 0; }
        return { items, trees, geoms, sig: `${sig}|${items.length}|${trees.length}` };
    }
    _mesh(o, p, R, items, geoms) {
        const g = o.geometry, pos = g && g.attributes.position;
        if (!pos || !pos.count || o.userData.noRt) return;
        if (!g.boundingSphere) g.computeBoundingSphere();
        _s.copy(g.boundingSphere).applyMatrix4(o.matrixWorld);
        if (_s.radius < RT_CONFIG.MIN_SIZE || Math.hypot(_s.center.x - p.x, _s.center.z - p.z) - _s.radius > R) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        const groups = [], all = g.index ? g.index.count : pos.count;
        const from = Array.isArray(o.material) ? g.groups : [{ start: 0, count: Math.min(all, g.drawRange.count), materialIndex: 0 }];
        for (const gr of from) {
            const m = mats[gr.materialIndex];
            if (!m || !m.visible || m.transparent || m.alphaTest > 0 || m.isShaderMaterial) continue;
            groups.push({ start: gr.start, count: Math.min(gr.count, all), ...this._look(m), vc: !!m.vertexColors });
        }
        if (!groups.length) return;
        items.push({ id: this._geomId(g, geoms), m: Array.from(o.matrixWorld.elements), groups });
    }
    _geomId(g, geoms) {
        const key = `${g.attributes.position.version}|${g.index ? g.index.version : 0}|${g.attributes.position.count}`;
        let e = this._ids.get(g);
        if (!e || e.key !== key) {
            if (e) this.worker.postMessage({ type: 'drop', ids: [e.id] });
            e = { id: this._nextId++, key };
            this._ids.set(g, e);
            geoms.push({ g, id: e.id });
            const entry = e;
            g.addEventListener('dispose', () => { if (this._ids.get(g) === entry) { this._ids.delete(g); this.worker.postMessage({ type: 'drop', ids: [entry.id] }); } });
        }
        return e.id;
    }
    /** Each tree near by as a ball of leaves (its trunk's shadow comes from the sun's shadow map). */
    _trees(o, p, out) {
        const g = o.geometry, R2 = RT_CONFIG.RADIUS ** 2;
        if (!g.boundingBox) g.computeBoundingBox();
        const b = g.boundingBox, h = b.max.y - b.min.y;
        for (let i = 0; i < o.count; i++) {
            o.getMatrixAt(i, _m);
            _m.premultiply(o.matrixWorld);
            const e = _m.elements;
            if ((e[12] - p.x) ** 2 + (e[14] - p.z) ** 2 > R2) continue;
            const sx = Math.hypot(e[0], e[1], e[2]), sy = Math.hypot(e[4], e[5], e[6]);
            _v.set((b.min.x + b.max.x) / 2, b.min.y + h * 0.63, (b.min.z + b.max.z) / 2).applyMatrix4(_m);
            const rx = (b.max.x - b.min.x) / 2 * sx * 0.82, ry = h * 0.37 * sy * 0.9;
            if (o.instanceColor) o.getColorAt(i, _c); else _c.set(0x4a6a2c);
            out.push(_v.x, _v.y, _v.z, rx, ry, rx, _c.r * 0.35, _c.g * 0.35, _c.b * 0.35);
        }
    }
    /** Sends the worker its own copy of a geometry. Returns the vertices copied. */
    _send({ g, id }) {
        const p = g.attributes.position, n = p.count;
        let pos;
        if (!p.isInterleavedBufferAttribute && p.array instanceof Float32Array && p.itemSize === 3) pos = p.array.slice(0, n * 3);
        else { pos = new Float32Array(n * 3); for (let i = 0; i < n; i++) { pos[i * 3] = p.getX(i); pos[i * 3 + 1] = p.getY(i); pos[i * 3 + 2] = p.getZ(i); } }
        const c = g.attributes.color;
        let col = null;
        if (c) {
            col = new Uint8Array(n * 3);
            for (let i = 0; i < n; i++) { col[i * 3] = Math.sqrt(Math.min(1, c.getX(i))) * 255; col[i * 3 + 1] = Math.sqrt(Math.min(1, c.getY(i))) * 255; col[i * 3 + 2] = Math.sqrt(Math.min(1, c.getZ(i))) * 255; }
        }
        const idx = g.index ? g.index.array.slice() : null;
        this.worker.postMessage({ type: 'geom', id, pos, idx, col }, [pos.buffer, ...(col ? [col.buffer] : []), ...(idx ? [idx.buffer] : [])]);
        return n;
    }

    update(p, now = performance.now()) {
        if (this._busy) return;
        if (this._job) {
            for (let n = 0; this._job.geoms.length && n < RT_CONFIG.COPY;) n += this._send(this._job.geoms.shift());
            if (this._job.geoms.length) return;
            const { items, trees, focus } = this._job;
            this._job = null;
            this._busy = true;
            this.worker.postMessage({ type: 'build', items, trees: Float64Array.from(trees), focus, radius: RT_CONFIG.RADIUS, width: RT_CONFIG.WIDTH });
            return;
        }
        const moved = !this._focus || Math.hypot(p.x - this._focus[0], p.z - this._focus[2]) > RT_CONFIG.MOVE;
        if (!moved && now < this._checkAt) return;
        this._checkAt = now + RT_CONFIG.RECHECK;
        const c = this._collect(p);
        if (!moved && c.sig === this._sig) return;
        this._sig = c.sig;
        this._focus = [Math.round(p.x), Math.round(p.y), Math.round(p.z)];
        this._job = { ...c, focus: this._focus };
    }

    _built(d) {
        this._busy = false;
        const make = (data) => {
            const t = new THREE.DataTexture(data, RT_CONFIG.WIDTH, data.length / 4 / RT_CONFIG.WIDTH, THREE.RGBAFormat, THREE.FloatType);
            t.needsUpdate = true;
            t.onUpdate = () => { t.image.data = null; t.onUpdate = null; };      // (the GPU has it now)
            return t;
        };
        if (this.nodes) { this.nodes.dispose(); this.tris.dispose(); }
        this.nodes = make(d.nodes);
        this.tris = make(d.tris);
        this.origin.fromArray(d.focus);
        this.ready = d.count > 0;
        this.stats = { triangles: d.count, depth: d.depth, ms: Math.round(d.ms), builds: this.stats.builds + 1 };
    }
}
