/**
 * js/game/testMap.js
 *
 * The test map (?map=test, or Settings > World > Map): a flat grey plane to try things out on, marked in metres, instead of
 * Bowling Green and Ohio. Nothing of the real map is fetched (`blockMapFetches`), so it's ready in seconds.
 *
 * The plane carries a line every metre, a heavier one every ten with its distance from the middle written at each
 * crossing (east, south), all worked out in the shader. Round the middle stand things of known size: ramps by angle,
 * stairs by step, blocks by the metre, doorways by width, a 10 m wall, a range marked off to 200 m and turning circles.
 * What you can walk or drive up is in `pieces`, which `terrain()` hands to the game as its ground.
 *
 * It lies at TEST_ORIGIN, off to the side of Bowling Green, so nothing in the game that's tied to a place in town is near.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Terrain } from './terrain.js';

export const TEST_ORIGIN = Object.freeze({ x: 14000, z: 0 });
const HALF = 2000;
const CHARS = '0123456789-, m.';

/** What the real map is made of: asked for on the test map, there's none (every loader copes with that). */
const REAL_MAP = /\/(mapfinal|mapohio|terrain\/ohio|ohiomap)\/|\/js\/game\/data\/(cityNav|sidewalks|roadSignEdits|streetSigns|streetLamps|powerLines|gasStations|buildings|buildingLooks|bars|roadMarkings|railLines|streetMap)\.json|\/js\/game\/data\/(terrain|vegetation)\.bin/;
const EMPTY = { cityNav: null, gasStations: '[]', bars: '[]', buildings: '[]', buildingLooks: '{}', roadSignEdits: '{}' };
export function blockMapFetches() {
    const real = window.fetch.bind(window);
    window.fetch = (input, init) => {
        const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, location.href);
        if (url.origin !== location.origin || !REAL_MAP.test(url.pathname)) return real(input, init);
        const name = url.pathname.split('/').pop().replace(/\.\w+$/, ''), body = EMPTY[name];
        return Promise.resolve(new Response(body || '', { status: body ? 200 : 404 }));
    };
}

let _atlas = null;
function atlas() {
    if (_atlas) return _atlas;
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 64);
    g.fillStyle = '#fff'; g.font = 'bold 62px Consolas, "DejaVu Sans Mono", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    [...CHARS].forEach((ch, i) => g.fillText(ch, i * 64 + 32, 34, 60));
    _atlas = new THREE.CanvasTexture(c);
    _atlas.anisotropy = 8;
    return _atlas;
}

/** The dev texture: lines and figures by position in the mesh's own space (so a mesh has to be built in the map's metres). */
export function devMaterial(ground = false) {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, vertexColors: !ground });
    m.name = ground ? 'dev_ground' : 'dev_block';
    m.onBeforeCompile = (s) => {
        s.uniforms.uDevChars = { value: atlas() };
        s.vertexShader = 'varying vec3 vDevP; varying vec3 vDevN;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvDevP = position; vDevN = normal;');
        s.fragmentShader = `
            varying vec3 vDevP; varying vec3 vDevN;
            uniform sampler2D uDevChars;
            // how much of a line of half width w (m) there is here, lines every 'every' m; fades to its average far off
            // (f: fwidth of p. Everything's worked out without branches: with the gradients taken inside ifs, Direct3D's
            // compiler hung long enough for Chrome to kill the page's graphics)
            float devLine(vec2 p, vec2 f, float every, float w) {
                vec2 d = abs(fract(p / every - 0.5) - 0.5) * every;
                vec2 l = clamp((w + f * 0.5 - d) / f, 0.0, 1.0) * min(vec2(1.0), 2.0 * w / f);
                l = mix(l, vec2(2.0 * w / every), smoothstep(0.25, 0.7, f / every));
                return max(l.x, l.y);
            }
            // the character in place i of a number: its sign, then thousands to ones (-1: none)
            float devDigit(float v, float i) {
                float a = floor(abs(v) + 0.5);
                float n = 1.0 + step(9.5, a) + step(99.5, a) + step(999.5, a), k = n - i;
                float ten = 1.0 + 9.0 * step(0.5, k) + 90.0 * step(1.5, k) + 900.0 * step(2.5, k);
                float digit = mix(floor(mod(a / ten + 0.0005, 10.0)), -1.0, step(0.5, -k));
                return mix(mix(-1.0, 10.0, step(v, -0.5)), digit, step(0.5, i));
            }
            float devChar(float ch, vec2 uv, vec2 gx, vec2 gy) {
                return textureGrad(uDevChars, vec2((ch + 0.08 + uv.x * 0.84) / 16.0, uv.y), gx, gy).r * step(-0.5, ch);
            }
            float devIn(vec2 p, vec2 size) { vec2 q = step(vec2(0.0), p) * step(p, size); return q.x * q.y; }
        ` + s.fragmentShader.replace('#include <map_fragment>', `
            vec3 devN = abs(vDevN);
            ${ground ? `
            vec2 dp = vec2(vDevP.x, -vDevP.z);
            vec2 dx = dFdx(dp), dy = dFdy(dp), df = abs(dx) + abs(dy) + 1e-6;
            vec2 cell = floor(dp / 10.0);
            vec3 devC = vec3(0.228, 0.212, 0.192) * mix(0.9, 1.0, step(mod(cell.x + cell.y, 2.0), 0.5));
            devC = mix(devC, vec3(0.36), devLine(dp, df, 1.0, 0.012) * 0.75);
            devC = mix(devC, vec3(0.72), devLine(dp, df, 10.0, 0.035));
            vec2 lp = dp - cell * 10.0 - vec2(0.18, 0.16), cw = vec2(0.3, 0.52);
            // (the comma straight after the first number, then the second)
            float i = floor(lp.x / cw.x), e = abs(cell.x * 10.0), comma = 2.0 + step(9.5, e) + step(99.5, e) + step(999.5, e), south = step(comma - 0.5, i);
            float ch = mix(devDigit(mix(cell.x, -cell.y, south) * 10.0, i - (comma + 1.0) * south), 11.0, step(abs(i - comma), 0.1));
            vec2 k = vec2(0.84 / 16.0, 1.0) / cw;
            devC = mix(devC, vec3(0.88), devChar(ch, vec2(fract(lp.x / cw.x), lp.y / cw.y), dx * k, dy * k) * devIn(lp, cw * vec2(11.0, 1.0)));` : `
            float top = step(0.7, devN.y), sideX = step(devN.z, devN.x) * (1.0 - top);
            vec2 dp = mix(mix(vec2(vDevP.x * sign(vDevN.z), vDevP.y), vec2(-vDevP.z * sign(vDevN.x), vDevP.y), sideX), vDevP.xz, top);
            vec2 dx = dFdx(dp), dy = dFdy(dp), df = abs(dx) + abs(dy) + 1e-6;
            vec3 devC = vec3(0.62) * (1.0 + 0.12 * top);
            devC = mix(devC, vec3(0.38), devLine(dp, df, 0.25, 0.004) * 0.6);
            devC = mix(devC, vec3(1.0), devLine(dp, df, 1.0, 0.014));
            // up a wall: how high, by the metre
            vec2 cell = floor(dp + 1e-4), lp = dp - cell - vec2(0.06, 0.05), cw = vec2(0.085, 0.15);
            float i = floor(lp.x / cw.x), n = 1.0 + step(9.5, cell.y);
            float ch = mix(mix(-1.0, 13.0, step(abs(i - n - 1.0), 0.1)), devDigit(cell.y, i + 1.0), step(i, n - 0.5));
            vec2 k = vec2(0.84 / 16.0, 1.0) / cw;
            devC = mix(devC, vec3(0.04), devChar(ch, vec2(fract(lp.x / cw.x), lp.y / cw.y), dx * k, dy * k) * devIn(lp, cw * vec2(5.0, 1.0)) * step(0.5, cell.y) * (1.0 - top));`}
            diffuseColor.rgb *= devC;
        `);
    };
    m.customProgramCacheKey = () => (ground ? 'dev-ground-4' : 'dev-block-2');
    return m;
}

const ORANGE = 0xf08a3c, BLUE = 0x5b9bd8, GREEN = 0x6fb56a, GREY = 0xb8bcc2;

export class TestMap {
    /** `insert(id, box3)`: puts a collider in the game's grid. */
    constructor({ insert = null, lowSpec = false } = {}) {
        this.root = new THREE.Group();
        this.root.name = 'test_map';
        this.root.position.set(TEST_ORIGIN.x, 0, TEST_ORIGIN.z);
        this.pieces = [];              // { x0, z0, x1, z1, h(x, z) }: tops you can stand on, in the map's own metres
        this.meshes = [];
        this._insert = insert;
        this._n = 0;
        this._geo = [];
        this._signs = [];
        this.spawn = { x: TEST_ORIGIN.x, y: 0, z: TEST_ORIGIN.z + 13 };
        const plane = new THREE.PlaneGeometry(HALF * 2, HALF * 2, 40, 40).rotateX(-Math.PI / 2);
        const ground = this._mesh(plane, devMaterial(true), 'test_ground');
        ground.userData.isTerrainTile = true;
        ground.receiveShadow = true;
        this._things();
        const solid = this._mesh(mergeGeometries(this._geo), devMaterial(), 'test_blocks');
        solid.castShadow = solid.receiveShadow = !lowSpec;
        this._boards();
        this.root.updateMatrixWorld(true);
    }

    _mesh(geo, mat, name) {
        const m = new THREE.Mesh(geo, mat);
        m.name = name;
        this.root.add(m);
        this.meshes.push(m);
        return m;
    }
    _collide(x0, y0, z0, x1, y1, z1) {
        if (!this._insert) return;
        const O = TEST_ORIGIN;
        this._insert(`test_${++this._n}`, new THREE.Box3(new THREE.Vector3(O.x + x0, y0, O.z + z0), new THREE.Vector3(O.x + x1, y1, O.z + z1)));
    }
    _paint(g, col) {
        const c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) c.toArray(a, i * 3);
        g.setAttribute('color', new THREE.BufferAttribute(a, 3));
        g.deleteAttribute('uv');
        this._geo.push(g.index ? g.toNonIndexed() : g);
    }
    /** A solid box standing at y0; you can stand on it. */
    box(x0, z0, x1, z1, h, col, y0 = 0, walk = false) {
        this._paint(new THREE.BoxGeometry(x1 - x0, h, z1 - z0).translate((x0 + x1) / 2, y0 + h / 2, (z0 + z1) / 2), col);
        if (!walk) this._collide(x0, y0, z0, x1, y0 + h - 0.02, z1);
        this.pieces.push({ x0, z0, x1, z1, h: () => y0 + h, step: walk ? 1 : 0.45 });
    }
    /** The sides of something you walk up, so you can't walk in under it (low enough to leave whoever's on it alone). */
    _sides(x0, x1, z, run, at) {
        for (let k = 0; k < run; k += 0.5) {
            const y = Math.min(1.1, at(z - k) - 0.35);
            if (y > 0.25) { this._collide(x0, 0, z - k - 0.5, x0 + 0.08, y, z - k); this._collide(x1 - 0.08, 0, z - k - 0.5, x1, y, z - k); }
        }
    }
    /** A ramp `wide` m across from (x, z) going up northwards at `deg`, to `h` m, with a platform at the top. */
    ramp(x, z, deg, h, wide, top = 4) {
        const run = h / Math.tan(deg * Math.PI / 180), x1 = x + wide, z1 = z - run;
        const v = [[x, 0, z], [x1, 0, z], [x1, h, z1], [x, h, z1], [x, 0, z1], [x1, 0, z1]];
        const tri = [0, 1, 2, 0, 2, 3, 0, 3, 4, 1, 5, 2], pos = [];
        for (const i of tri) pos.push(...v[i]);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.computeVertexNormals();
        g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(tri.length * 2), 2));
        this._paint(g, BLUE);
        const at = (zz) => Math.max(0, Math.min(h, (z - zz) / run * h));
        this.pieces.push({ x0: x, z0: z1, x1, z1: z, h: (_, zz) => at(zz), step: 1 });
        this.box(x, z1 - top, x1, z1, h, BLUE, 0, true);
        this._collide(x, 0, z1 - top, x1, 1.1, z1 - top + 0.1);
        this._sides(x, x1, z, run + top, at);
        this.sign(`${deg}°`, x + wide / 2, z + 0.9, 1.6);
    }
    stairs(x, z, rise, going, n, wide) {
        for (let i = 0; i < n; i++) this.box(x, z - (i + 1) * going, x + wide, z - i * going, rise * (i + 1), GREEN, 0, true);
        this.box(x, z - n * going - 3, x + wide, z - n * going, rise * n, GREEN, 0, true);
        this._collide(x, 0, z - n * going - 3, x + wide, 1.1, z - n * going - 2.9);
        this._sides(x, x + wide, z, n * going + 3, (zz) => Math.min(n, Math.floor((z - zz) / going)) * rise);
        this.sign(`${Math.round(rise * 100)} cm steps`, x + wide / 2, z + 0.9, 1.9);
    }
    sign(text, x, z, w = 2, yaw = 0, y = 0.45) { this._signs.push({ text, x, z, w, yaw, y }); }

    _things() {
        // ramps, going up northwards
        [5, 10, 15, 20, 30, 45].forEach((deg, i) => this.ramp(-40 + i * 9, -30, deg, 2.5, 5));
        // ...and one to jump a car off
        this.ramp(60, 40, 14, 4, 8, 0.5);
        this.sign('Jump', 64, 41.6, 3);
        // stairs, blocks, doorways
        [0.15, 0.2, 0.3].forEach((r, i) => this.stairs(18 + i * 5, -16, r, 0.3, Math.round(3 / r), 3));
        let x = 14;
        for (const s of [0.25, 0.5, 1, 2, 5, 10]) { this.box(x, 6 - s, x + s, 6, s, ORANGE); this.sign(`${s} m`, x + Math.max(0.4, s / 2), 6.8, 1); x += s + 2.5; }
        x = -40;
        for (const w of [0.7, 0.8, 0.9, 1.2, 2.4]) {
            this.box(x, 7.8, x + 0.8, 8, 2.8, GREY); this.box(x + 0.8 + w, 7.8, x + 1.6 + w, 8, 2.8, GREY);
            this._paint(new THREE.BoxGeometry(w, 0.7, 0.2).translate(x + 0.8 + w / 2, 2.45, 7.9), GREY);
            this.sign(`${Math.round(w * 100)} cm`, x + 0.8 + w / 2, 7.76, 0.62, 0, 2.3);
            x += w + 3;
        }
        // low ceilings to go under, 2 m down to 1 m
        [2, 1.6, 1.2, 0.8].forEach((h, i) => { const bx = -40 + i * 5; this.box(bx, 16, bx + 0.3, 19, h, GREY); this.box(bx + 3.3, 16, bx + 3.6, 19, h, GREY); this.box(bx, 16, bx + 3.6, 19, 0.2, GREY, h); this.sign(`${h} m`, bx + 1.8, 19.05, 0.8, 0, h - 0.05); });
        // a wall, 10 m by 20
        this.box(-46, 28, -26, 28.4, 10, GREY);
        this.sign('10 m wall', -36, 29.5, 2.4);
        // the range: a target on a post every so far, west along z = 60
        for (const d of [5, 10, 25, 50, 100, 200]) {
            const tx = -d, z = 60 + (d % 3 - 1) * 1.6;
            this.box(tx - 0.06, z - 0.05, tx + 0.06, z + 0.05, 0.75, GREY);
            this.box(tx - 0.06, z - 0.3, tx + 0.06, z + 0.3, 1, ORANGE, 0.75);
            this.sign(`${d} m`, tx + 0.1, z + 1, 1 + d / 70, Math.PI / 2);
        }
        this.sign('Range: stand here, face west', 0.6, 62.6, 3.4, Math.PI / 2);
    }

    /** The boards, and the turning circles painted on the ground. */
    _boards() {
        const c = document.createElement('canvas'), n = this._signs.length, H = 64, cols = 4, rows = Math.ceil(n / cols);
        c.width = 1024 * 2; c.height = Math.max(64, rows * H);
        const g = c.getContext('2d'), geos = [];
        g.font = 'bold 40px "Segoe UI", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        this._signs.forEach((s, i) => {
            const cx = (i % cols) * 512, cy = Math.floor(i / cols) * H, tw = Math.min(512, g.measureText(s.text).width + 36);
            g.fillStyle = '#20262b'; g.fillRect(cx, cy, 512, H);
            g.fillStyle = '#ffd9b0'; g.fillText(s.text, cx + tw / 2, cy + H / 2 + 2, tw - 12);
            const h = Math.min(s.w, s.w * H / tw), p = new THREE.PlaneGeometry(s.w, h);
            const uv = p.attributes.uv;
            for (let k = 0; k < 4; k++) uv.setXY(k, (cx + uv.getX(k) * tw) / c.width, 1 - (cy + (1 - uv.getY(k)) * H) / c.height);
            geos.push(p.rotateY(s.yaw).translate(s.x, s.y + h / 2, s.z));
        });
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
        const boards = this._mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, side: THREE.DoubleSide }), 'test_signs');
        boards.castShadow = true;
        const rings = [5, 10, 15, 20, 30].map((r) => new THREE.RingGeometry(r - 0.07, r + 0.07, 96).rotateX(-Math.PI / 2).translate(70, 0.012, -60));
        this._mesh(mergeGeometries(rings), new THREE.MeshStandardMaterial({ color: 0xf08a3c, roughness: 0.9 }), 'test_circles').receiveShadow = true;
    }

    /** Height of what's underfoot at world (x, z) for something at height y (none given: the plane). */
    surfaceAt(x, z, y) {
        let best = 0;
        if (y === undefined || y === null) return best;
        const lx = x - TEST_ORIGIN.x, lz = z - TEST_ORIGIN.z;
        if (lx < -60 || lx > 90 || Math.abs(lz) > 80) return best;
        for (const p of this.pieces) {
            if (lx < p.x0 || lx > p.x1 || lz < p.z0 || lz > p.z1) continue;
            const h = p.h(lx, lz);
            if (h > best && h <= y + p.step) best = h;
        }
        return best;
    }
    /** The game's ground, with the ramps, stairs and blocks on it. */
    terrain() {
        const t = Terrain.flat();
        t.surfaceAt = (x, z, y) => this.surfaceAt(x, z, y);
        return t;
    }
}
