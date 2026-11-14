/**
 * js/game/spaceWorld.js
 *
 * The driving view carries on up here exactly as it is in the car: game.html keeps running its own frame (the camera,
 * the cockpit, looking round, aiming out of the window and shooting, the viewmodel, the radio, the HUD, drugs), the car
 * frozen where it left the city (`vehicle.spaceHold`); only the picture behind is this world's: game.html's render
 * (renderDrugFrame) draws this scene with a camera that sits on the car exactly where the driving camera sits on it in
 * the city (beginRender / endRender carry the car, and you in it, over for the draw). This world only takes the keys
 * that are its own (OWN); the rest are the game's.
 *
 * Space. A car with an orbital drive (carParts.js spaceDrive, life support, a heat shield: the auto shop fits them)
 * lifts off from the city on the drive (hold O / Alt while flying: flyingCar.js F.lift), and past SPACE.ENTRY metres
 * up this takes the frame over (game.html animate, like the mermaid world): the real Earth and Moon at their real size
 * and distance, your car at the middle, and orbit.js's physics (gravity of both, the air, the Earth turning under you).
 *
 *   Flying     the car's own flying keys: W thrust (the drive, along the nose), S reverse thrust, A / D turn,
 *              Space / Shift nose up / down, O / Alt full burn; the mouse and the arrow keys look round (the camera
 *              stays where it was in the city: the cockpit, or behind)
 *              T SAS on / off; hold the nose 1 prograde, 2 retrograde, 3 normal, 4 anti-normal, 5 radial out,
 *              6 radial in, 7 at the Moon, 8 at home (prograde / retrograde are against whichever body you're near:
 *              the air's speed low down, the Moon's inside its sphere of influence)
 *   Time       , / . slower / faster (to 100,000x; 10x while burning, 4x in the air)
 *   Map        N (the phone's map key) or M: the whole system, your path ahead (with the Moon's pull: you can see a transfer reach it), the
 *              closest pass of the Moon and where it'll be then; F focus Earth / Moon; drag / mouse to turn, wheel zoom
 *   The game's own keys still work: the radio ([ ] \\), the horn (H), reloading (R), the weapon wheel (Tab, with the
 *   mouse while it's open); left click shoots the gun you're holding (game.html shootWeapon: the ammo, the sound), a
 *   tracer goes out into space and the recoil pushes you back (a lot, on your own)
 *   E          get out (a spacewalk, with no suit: in thin air or a vacuum you black out in ~15 s and die at 30; you fall,
 *              you burn up coming in too fast, you hit the ground); E within reach of the car gets you back in
 *   P twice    call a recovery crew (they bring the car home, for a fee)
 *
 * And you can die: burn up or crash with the car, run out of air (the life support's hours), suffocate outside it.
 * game.html's onExit then kills the player the usual way (WASTED, respawn) and the car is brought home.
 *
 * The handover is seamless: the car keeps its exact attitude and the camera its exact place on the car, the last city
 * frame fades into the first space one (and back), and the real city, photographed from above as you leave
 * (game.html captureCityGround), is laid on the globe where it is, so the ground under you stays the same.
 *
 * Getting there, the real way: climb out of the thick air, pitch over east, burn until the periapsis is out of the
 * atmosphere (about 7.8 km/s in a low orbit); then, when the Moon is rising over the horizon ahead of you (about 115°
 * ahead), burn prograde ~3.1 km/s: the map shows the path reaching the Moon; coast (warp), and near it burn
 * retrograde to stay, or to land (slow to under 12 m/s at the surface). Or, with a big drive, just point at the Moon
 * (7) and go. Coming home: burn retrograde until the periapsis is in the air, and let the heat shield take it; below
 * SPACE.RETURN metres within SPACE.HOME_KM of the city you're back in it (onExit); anywhere else on Earth the
 * recovery crew picks you up.
 */
import * as THREE from 'three';
import * as O from './orbit.js';
import { updateCarStyle } from './carStyle.js';
import { cabinShape, getCarModel } from './carModels.js';

export const SPACE = Object.freeze({
    ENTRY: 5000,          // m (city y) where space takes over (the city's flat by then)
    RETURN: 4500,         // m above the ground near the city where the city takes over again
    HOME_KM: 9000,        // m from the city's origin that counts as "over the city" (the map's own size)
    FAR: 3e5,             // things further than this are drawn this far away, smaller (same angle)
    WARPS: [1, 2, 5, 10, 50, 100, 1000, 10000, 100000],
    MAP: 1e-5,            // map scale (1 unit = 100 km)
    LAND_MOON: 12,        // m/s: slower than this onto the Moon is a landing
    LAND_EARTH: 25,
    BARE_FLUX: 1.6e5,     // W/m² a car takes without a heat shield
    RECOVERY: 2500,       // $ for the crew
    // out of the car (a spacewalk without a suit)
    EVA_REACH: 6,         // m from the car to climb back in
    THIN_AIR: 12000,      // m: above this (or off the Earth) there's not enough to breathe
    BLACKOUT: 15, SUFFOCATE: 30,   // s holding your breath
    BODY_K: 0.006,        // a body's drag (Cd·A / mass): ~50 m/s falling at sea level
    BODY_FLUX: 4e4,       // W/m² that burns a body
    BODY_KG: 80, CAR_KG: 1300, SHOT: 7.2   // kg, kg, a bullet's momentum (kg·m/s)
});
/** The keys that are this world's (the game never sees them up here); every other key is the game's as usual. */
const OWN = new Set(['e', 'k', 'q', 'n', 'm', 't', 'p', ',', '.', '<', '>', '1', '2', '3', '4', '5', '6', '7', '8']);
/** The city's HUD that means nothing up here. */
const CITY_ONLY = ['minimap', 'minimap-street', 'coords', 'car-speed-hud', 'mode-indicator', 'image-upload-btn', 'dev-menu-btn'];

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const fmtD = (m) => (Math.abs(m) >= 1e6 ? (m / 1e3).toLocaleString(undefined, { maximumFractionDigits: 0 }) + ' km' : Math.abs(m) >= 1e4 ? (m / 1e3).toFixed(1) + ' km' : Math.round(m) + ' m');
const fmtT = (s) => {
    if (!Number.isFinite(s)) return '—';
    s = Math.max(0, s);
    const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), x = Math.floor(s % 60);
    return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}:${String(x).padStart(2, '0')}`;
};

// ---------------------------------------------------------------------------------------------- textures -----
function hash3(x, y, z) { let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
function vnoise(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
    const s = (t) => t * t * (3 - 2 * t), u = s(xf), v = s(yf), w = s(zf);
    const L = (a, b, t) => a + (b - a) * t;
    const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
    return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}
function fbm(x, y, z, oct = 5) { let a = 0.5, f = 1, s = 0; for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f, z * f); f *= 2.03; a *= 0.5; } return s; }
// rough continents: blobs at real places (lat, lon, radius in degrees), roughened with noise
const LAND = [[50, -100, 18], [40, -95, 13], [60, -120, 12], [64, -150, 8], [36, -84, 9], [31, -100, 8], [20, -101, 6], [14, -88, 4], [70, -100, 10], [56, -74, 9], [47, -67, 5], [72, -40, 9], [78, -60, 6],
    [-8, -60, 15], [-22, -55, 10], [-38, -66, 7], [-50, -70, 4], [5, -68, 8], [50, 10, 9], [55, 32, 10], [63, 17, 7], [40, -3, 5], [42, 24, 5], [44, 12, 3],
    [6, 20, 17], [-14, 26, 13], [20, 8, 14], [24, 30, 10], [-28, 25, 7], [10, 40, 6], [-19, 47, 4], [56, 90, 22], [46, 70, 15], [34, 104, 15], [64, 122, 15], [24, 79, 9],
    [15, 101, 7], [30, 48, 10], [22, 46, 6], [62, 160, 9], [38, 138, 4], [70, 70, 8], [-1, 113, 6], [-5, 140, 5], [-25, 134, 12], [-34, 146, 5], [-42, 172, 3]];
function earthTextures() {
    const W = 1024, H = 512, land = new Float32Array(W * H);
    for (let j = 0; j < H; j++) {
        const lat = 90 - (j + 0.5) / H * 180, la = lat * Math.PI / 180;
        for (let i = 0; i < W; i++) {
            const lon = (i + 0.5) / W * 360 - 180, lo = lon * Math.PI / 180;
            const x = Math.cos(la) * Math.cos(lo), y = Math.cos(la) * Math.sin(lo), z = Math.sin(la);
            let best = -1;
            for (const [bl, bo, br] of LAND) {
                let dlo = Math.abs(lon - bo); if (dlo > 180) dlo = 360 - dlo;
                const d = Math.hypot(lat - bl, dlo * Math.cos(la)) / br;
                if (1 - d > best) best = 1 - d;
            }
            best += (fbm(x * 3, y * 3, z * 3) - 0.5) * 0.9;
            if (lat < -68) best = 1;
            land[j * W + i] = best;
        }
    }
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), img = g.createImageData(W, H);
    for (let j = 0; j < H; j++) {
        const lat = 90 - (j + 0.5) / H * 180, la = lat * Math.PI / 180, al = Math.abs(lat);
        for (let i = 0; i < W; i++) {
            const lo = ((i + 0.5) / W * 360 - 180) * Math.PI / 180, x = Math.cos(la) * Math.cos(lo), y = Math.cos(la) * Math.sin(lo), z = Math.sin(la);
            const k = (j * W + i) * 4, L = land[j * W + i], n = fbm(x * 9, y * 9, z * 9, 4);
            let r, gg, b;
            if (L > 0.05) {
                const dry = clamp(1 - Math.abs(al - 24) / 14, 0, 1) * (0.6 + n * 0.8), ice = al > 66 || (L > 0.6 && al > 58);
                r = 118 + 80 * dry + 26 * n; gg = 152 + 25 * dry - 10 * n; b = 86 + 20 * dry;   // (close to the city's own ground, so its photo blends in)
                if (ice) { r = gg = 235; b = 245; }
            } else { const deep = clamp(-L * 2, 0, 1); r = 12 + 18 * (1 - deep); gg = 42 + 40 * (1 - deep); b = 92 + 50 * (1 - deep); }
            img.data[k] = r; img.data[k + 1] = gg; img.data[k + 2] = b; img.data[k + 3] = 255;
        }
    }
    g.putImageData(img, 0, 0);
    const cl = document.createElement('canvas'); cl.width = W; cl.height = H;
    const g2 = cl.getContext('2d'), im2 = g2.createImageData(W, H);
    for (let j = 0; j < H; j++) {
        const la = (90 - (j + 0.5) / H * 180) * Math.PI / 180;
        for (let i = 0; i < W; i++) {
            const lo = ((i + 0.5) / W * 360 - 180) * Math.PI / 180, x = Math.cos(la) * Math.cos(lo), y = Math.cos(la) * Math.sin(lo), z = Math.sin(la);
            const n = fbm(x * 4 + 11, y * 4, z * 6, 6), k = (j * W + i) * 4, a = clamp((n - 0.5) * 3.2, 0, 1);
            im2.data[k] = im2.data[k + 1] = im2.data[k + 2] = 255; im2.data[k + 3] = a * 235;
        }
    }
    g2.putImageData(im2, 0, 0);
    const t1 = new THREE.CanvasTexture(c), t2 = new THREE.CanvasTexture(cl);
    t1.colorSpace = THREE.SRGBColorSpace;
    return { map: t1, clouds: t2 };
}
function moonTexture() {
    const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), img = g.createImageData(W, H);
    for (let j = 0; j < H; j++) {
        const la = (90 - (j + 0.5) / H * 180) * Math.PI / 180;
        for (let i = 0; i < W; i++) {
            const lo = ((i + 0.5) / W * 360 - 180) * Math.PI / 180, x = Math.cos(la) * Math.cos(lo), y = Math.cos(la) * Math.sin(lo), z = Math.sin(la);
            const mare = fbm(x * 1.6 + 5, y * 1.6, z * 1.6, 3) > 0.56 && x > -0.2 ? 0.62 : 1, n = fbm(x * 12, y * 12, z * 12, 4);
            const v = (95 + 90 * n) * mare, k = (j * W + i) * 4;
            img.data[k] = v; img.data[k + 1] = v; img.data[k + 2] = v * 0.97; img.data[k + 3] = 255;
        }
    }
    g.putImageData(img, 0, 0);
    // craters
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let n = 0; n < 420; n++) {
        const x = rnd() * W, y = H * 0.08 + rnd() * H * 0.84, r = Math.pow(rnd(), 3) * 26 + 2;
        const gr = g.createRadialGradient(x, y, r * 0.2, x, y, r);
        gr.addColorStop(0, 'rgba(40,40,40,0.45)'); gr.addColorStop(0.8, 'rgba(60,60,60,0.25)'); gr.addColorStop(0.92, 'rgba(230,230,225,0.5)'); gr.addColorStop(1, 'rgba(230,230,225,0)');
        g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, r / Math.max(0.25, Math.cos((y / H - 0.5) * Math.PI)), r, 0, 0, Math.PI * 2); g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}
function regolith() {
    const W = 512, c = document.createElement('canvas'); c.width = c.height = W;
    const g = c.getContext('2d'), img = g.createImageData(W, W);
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
        // (tileable: noise on a torus)
        const a = i / W * Math.PI * 2, b = j / W * Math.PI * 2;
        const n = fbm(Math.cos(a) * 2 + 9, Math.sin(a) * 2, Math.cos(b) * 2 + Math.sin(b) * 0.7, 6), k = (j * W + i) * 4, v = 70 + 120 * n;
        img.data[k] = v; img.data[k + 1] = v; img.data[k + 2] = v * 0.97; img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let n = 0; n < 60; n++) {
        const x = rnd() * W, y = rnd() * W, r = Math.pow(rnd(), 2.5) * 40 + 3;
        for (const [dx, dy] of [[0, 0], [W, 0], [-W, 0], [0, W], [0, -W]]) {
            const gr = g.createRadialGradient(x + dx, y + dy, r * 0.1, x + dx, y + dy, r);
            gr.addColorStop(0, 'rgba(30,30,30,0.4)'); gr.addColorStop(0.85, 'rgba(70,70,70,0.2)'); gr.addColorStop(0.95, 'rgba(210,210,205,0.35)'); gr.addColorStop(1, 'rgba(210,210,205,0)');
            g.fillStyle = gr; g.beginPath(); g.arc(x + dx, y + dy, r, 0, Math.PI * 2); g.fill();
        }
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(40, 40); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const a = document.createElement('canvas'); a.width = a.height = 128;
    const ga = a.getContext('2d'), gr = ga.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, '#fff'); gr.addColorStop(0.7, '#fff'); gr.addColorStop(1, '#000');
    ga.fillStyle = gr; ga.fillRect(0, 0, 128, 128);
    return { map: t, alpha: new THREE.CanvasTexture(a) };
}
function glowTexture(inner, outer) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, inner); gr.addColorStop(0.25, inner); gr.addColorStop(1, outer);
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
}
/** A unit sphere with its poles on z (orbit.js's frame: x through longitude 0, y through 90°E). */
function globe(seg = 96) { const g = new THREE.SphereGeometry(1, seg, seg / 2); g.rotateX(Math.PI / 2); return g; }

export class SpaceWorld {
    /**
     * @param {Object} o { renderer, scene (the city's, the car goes back into it), hooks: { toast, audio() -> AudioContext,
     *   hour() -> 0..24 at home, spend(amount, why) -> bool, onExit(result) } }
     */
    constructor(o) {
        this.renderer = o.renderer; this.cityScene = o.scene; this.hooks = o.hooks || {};
        this.active = false;
        this.t = null;            // orbit.js time (s): kept from one trip to the next
        this.keys = {};
        this.built = false;
        this.flags = [];          // where you've landed on the Moon (Moon-fixed unit vectors)
    }

    // ---------------------------------------------------------------------------------------- the scene -----
    _build() {
        if (this.built) return;
        this.built = true;
        const S = this.scene = new THREE.Scene();
        S.background = new THREE.Color(0x000000);
        this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 1.2e6);
        // stars
        const n = 6000, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
        let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        for (let i = 0; i < n; i++) {
            const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u);
            pos.set([s * Math.cos(a) * 9e5, s * Math.sin(a) * 9e5, u * 9e5], i * 3);
            const b = 0.4 + Math.pow(rnd(), 4) * 1.6, w = rnd();
            col.set([b * (0.85 + 0.15 * w), b * 0.9, b * (1.05 - 0.2 * w)], i * 3);
        }
        const sg = new THREE.BufferGeometry();
        sg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
        this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, depthWrite: false, transparent: true }));
        S.add(this.stars);
        // the sky low down: the city's own sky (its zenith and horizon colours), thinning to black with height
        this.skyMat = new THREE.ShaderMaterial({
            uniforms: { uUp: { value: new THREE.Vector3(0, 1, 0) }, uZenith: { value: new THREE.Color(0x3a6fd8) }, uHorizon: { value: new THREE.Color(0xb9d3ea) }, uK: { value: 0 } },
            vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
            fragmentShader: 'uniform vec3 uUp; uniform vec3 uZenith; uniform vec3 uHorizon; uniform float uK; varying vec3 vD; void main(){ float t = smoothstep(-0.02, 0.55, dot(normalize(vD), uUp)); gl_FragColor = vec4(mix(uHorizon, uZenith, t) * uK, 1.0); }',
            side: THREE.BackSide, depthWrite: false, depthTest: false
        });
        this.sky = new THREE.Mesh(new THREE.SphereGeometry(8.5e5, 32, 16), this.skyMat);
        this.sky.renderOrder = -10;
        this.stars.renderOrder = -9;
        S.add(this.sky);
        // the sun
        this.sunLight = new THREE.DirectionalLight(0xfff0dc, 2.6);   // (as bright as the city's: the car and the ground look the same either side)
        S.add(this.sunLight, this.sunLight.target);
        S.add(new THREE.AmbientLight(0x50586a, 0.3));   // (earthshine / moonshine: the dark sides aren't pitch black)
        S.add(new THREE.HemisphereLight(0xa9cdf2, 0x30382a, 0.42));
        this.sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,250,235,1)', 'rgba(255,200,120,0)'), blending: THREE.AdditiveBlending, depthWrite: false }));
        this.sun.scale.setScalar(5e4);
        S.add(this.sun);
        // the Earth: ground, clouds, the air's glow
        const tx = earthTextures();
        this.tex = tx;
        this.earth = new THREE.Group();
        this.earthMesh = new THREE.Mesh(globe(256), new THREE.MeshPhongMaterial({ map: tx.map, shininess: 18, specular: 0x223344 }));
        this.clouds = new THREE.Mesh(globe(96), new THREE.MeshLambertMaterial({ map: tx.clouds, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
        this.clouds.scale.setScalar(1.004);
        this.atmoMat = new THREE.ShaderMaterial({
            uniforms: { uSun: { value: new THREE.Vector3(1, 0, 0) }, uK: { value: 1 } },
            vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vW; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = -mv.xyz; vW = normalize((modelMatrix*vec4(position,0.0)).xyz); gl_Position = projectionMatrix*mv; }',
            fragmentShader: 'uniform vec3 uSun; uniform float uK; varying vec3 vN; varying vec3 vV; varying vec3 vW; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.6); float l = clamp(dot(vW, uSun) + 0.35, 0.05, 1.0); gl_FragColor = vec4(vec3(0.32,0.58,1.0)*f*l*0.85*uK, 1.0); }',
            transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
        });
        this.atmo = new THREE.Mesh(globe(64), this.atmoMat);
        this.atmo.scale.setScalar(1.025);
        this.home = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,220,80,1)', 'rgba(255,160,40,0)'), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true }));
        this.home.scale.setScalar(0.004);
        const hp = O.ecef(O.ORIGIN.LAT, O.ORIGIN.LON, 1.0006);
        this.home.position.set(hp[0], hp[1], hp[2]);
        this.earth.add(this.earthMesh, this.clouds, this.atmo, this.home);
        this.cityPatch = null;
        S.add(this.earth);
        // the Moon
        this.moon = new THREE.Group();
        this.moonMat = new THREE.MeshLambertMaterial({ map: moonTexture() });
        this.moonMesh = new THREE.Mesh(globe(128), this.moonMat);
        this.moon.add(this.moonMesh);
        S.add(this.moon);
        // the car goes in here (its own mesh, moved over from the city)
        this.holder = new THREE.Group();
        S.add(this.holder);
        // close to the Moon's surface: a patch of real-size ground (the globe's texture is a kilometre a pixel), and
        // the flags you've planted, drawn at their real size
        const rg = regolith();
        this.ground = new THREE.Mesh(new THREE.CircleGeometry(700, 64), new THREE.MeshLambertMaterial({ map: rg.map, alphaMap: rg.alpha, transparent: true, depthWrite: true }));
        this.ground.visible = false;
        this.groundPin = null;
        S.add(this.ground);
        this.flagMeshes = [];
        // the glow of re-entry around it
        this.plasma = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,170,90,0.9)', 'rgba(255,60,20,0)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
        this.plasma.scale.setScalar(9);
        S.add(this.plasma);
        this._buildMap(tx);
        this._buildHud();
        this._bindResize();
    }

    _buildMap(tx) {
        const M = this.mapScene = new THREE.Scene();
        M.background = new THREE.Color(0x02030a);
        this.mapCam = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.5, 4e5);
        M.add(new THREE.AmbientLight(0x667788, 0.6));
        this.mapSun = new THREE.DirectionalLight(0xffffff, 2.2);
        M.add(this.mapSun, this.mapSun.target);
        const s = SPACE.MAP;
        this.mEarth = new THREE.Mesh(globe(64), new THREE.MeshPhongMaterial({ map: tx.map, shininess: 10 }));
        this.mEarth.scale.setScalar(O.EARTH.R * s);
        this.mMoon = new THREE.Mesh(globe(48), this.moonMat);
        this.mMoon.scale.setScalar(O.MOON.R * s);
        this.mGhost = new THREE.Mesh(globe(24), new THREE.MeshBasicMaterial({ color: 0xb48cff, wireframe: true, transparent: true, opacity: 0.45 }));
        this.mGhost.scale.setScalar(O.MOON.R * s);
        const ring = [];
        for (let i = 0; i <= 256; i++) ring.push(new THREE.Vector3());
        this.mRing = new THREE.Line(new THREE.BufferGeometry().setFromPoints(ring), new THREE.LineBasicMaterial({ color: 0x5a6070 }));
        const soi = [];
        for (let i = 0; i <= 96; i++) soi.push(new THREE.Vector3(Math.cos(i / 96 * Math.PI * 2), Math.sin(i / 96 * Math.PI * 2), 0).multiplyScalar(O.MOON.SOI * s));
        this.mSoi = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(soi), new THREE.LineDashedMaterial({ color: 0x6b5a99, dashSize: 20, gapSize: 14 }));
        this.mSoi.computeLineDistances();
        this.mPath = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x46e0ff }));
        this.mPath.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(4000 * 3), 3));
        this.mPath.frustumCulled = false;
        this.mCar = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,255,255,1)', 'rgba(80,220,255,0)'), depthTest: false }));
        this.mCar.renderOrder = 5;
        M.add(this.mEarth, this.mMoon, this.mGhost, this.mRing, this.mSoi, this.mPath, this.mCar);
        this.mapFocus = 'auto';
        this.mapYaw = 0.6; this.mapPitch = 0.9; this.mapDist = 400;
    }

    _buildHud() {
        const el = this.hud = document.createElement('div');
        el.id = 'space-hud';
        el.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:900;font:13px/1.45 ui-monospace,Consolas,monospace;color:#d8f4ff;display:none';
        el.innerHTML = `<div id="sp-left" style="position:absolute;left:14px;top:58px;background:rgba(4,10,20,.68);border:1px solid rgba(110,200,255,.25);border-radius:8px;padding:10px 12px;min-width:280px;white-space:pre"></div>
            <div id="sp-msg" style="position:absolute;left:50%;top:16px;transform:translateX(-50%);font:bold 15px system-ui,Arial;color:#fff;text-shadow:0 1px 3px #000;text-align:center"></div>
            <div id="sp-help" style="position:absolute;left:14px;bottom:96px;background:rgba(4,10,20,.6);border-radius:6px;padding:5px 10px;font:12px system-ui,Arial;color:#bcd;white-space:nowrap"></div>
            <div id="sp-marks"></div><div id="sp-black" style="position:absolute;inset:0;background:#000;opacity:0;pointer-events:none"></div>`;
        document.body.appendChild(el);
        this.blackout = el.querySelector('#sp-black');
        this.hudLeft = el.querySelector('#sp-left'); this.hudMsg = el.querySelector('#sp-msg'); this.hudHelp = el.querySelector('#sp-help'); this.hudMarks = el.querySelector('#sp-marks');
        this.marks = {};
        for (const [k, sym, c] of [['pro', '⊕', '#7dff7a'], ['retro', '⊗', '#ffd84a'], ['moon', '☾', '#c9a8ff'], ['home', '⌂', '#ffb340'], ['ap', 'Ap', '#7fd0ff'], ['pe', 'Pe', '#7fd0ff'], ['enc', 'Moon pass', '#c9a8ff']]) {
            const d = document.createElement('div');
            d.style.cssText = `position:absolute;transform:translate(-50%,-50%);color:${c};font:bold 18px system-ui,Arial;text-shadow:0 0 4px #000;display:none;white-space:nowrap`;
            d.textContent = sym;
            this.hudMarks.appendChild(d);
            this.marks[k] = d;
        }
    }
    _bindResize() {
        window.addEventListener('resize', () => { if (!this.camera) return; for (const c of [this.camera, this.mapCam]) { c.aspect = innerWidth / innerHeight; c.updateProjectionMatrix(); } });
    }

    // ---------------------------------------------------------------------------------------- in and out -----
    /**
     * The real city on the globe: a photo of it from above (texture, `ext` metres each way from the map's origin, x east,
     * up north), draped on a patch of the sphere where it is. The globe's own facets sit up to ~500 m under the true
     * surface: the patch is the true surface, its edges faded.
     */
    setCityGround(tex, ext) {
        this._build();
        if (this.cityPatch) { this.earth.remove(this.cityPatch); this.cityPatch.geometry.dispose(); }
        const n = 64, pos = [], uv = [], idx = [];
        for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
            const x = -ext + 2 * ext * i / n, z = ext - 2 * ext * j / n;
            const ll = O.cityLatLon(x, z), p = O.ecef(ll.lat, ll.lon, 1 + 0.4 / O.EARTH.R);
            pos.push(...p); uv.push(i / n, (ext - z) / (2 * ext));
        }
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + n + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.setIndex(idx);
        const fade = document.createElement('canvas'); fade.width = fade.height = 128;
        const fg = fade.getContext('2d');
        for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
            const e = Math.min(x, y, 127 - x, 127 - y) / 20, a = Math.min(1, e);
            fg.fillStyle = `rgb(${a * 255},${a * 255},${a * 255})`; fg.fillRect(x, y, 1, 1);
        }
        this.cityPatch = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, alphaMap: new THREE.CanvasTexture(fade), transparent: true, side: THREE.DoubleSide }));
        this.cityPatch.frustumCulled = false;
        this.earth.add(this.cityPatch);
    }

    /** A picture laid over the screen that fades away (the last frame of the city / of space, crossfading). */
    _fadeFrom(canvas, ms = 900) {
        if (!canvas) return;
        canvas.style.cssText = `position:fixed;inset:0;width:100%;height:100%;z-index:899;pointer-events:none;opacity:1;transition:opacity ${ms}ms ease-in`;
        document.body.appendChild(canvas);
        requestAnimationFrame(() => requestAnimationFrame(() => { canvas.style.opacity = '0'; }));
        setTimeout(() => canvas.remove(), ms + 100);
    }
    /** What's on screen now, as a canvas (call straight after drawing it). */
    _grab() {
        const src = this.renderer.domElement, c = document.createElement('canvas');
        c.width = src.width; c.height = src.height;
        try { c.getContext('2d').drawImage(src, 0, 0); } catch (e) { return null; }
        return c;
    }

    /**
     * Takes over from the city: `v` the car, flying up out of it. o: { camera (the city's, to carry its place on the car
     * over), fade (a canvas of the city's last frame), city: { texture, ext } (captureCityGround) }
     */
    enter(v, o = {}) {
        this._build();
        const first = this.t === null;
        if (first) this.t = 0;
        // the sun where the game's clock says it is over home, and the Moon's phase from the date
        const hour = this.hooks.hour ? this.hooks.hour() : 12;
        if (first || !this.sunDir) {
            const lonSun = O.ORIGIN.LON - (hour - 12) * 15;
            this.sunDir = norm(O.toEci(O.ecef(0, lonSun, 1), this.t));
            const age = (((Date.now() / 86400000 - 10962.76) % 29.530589) + 29.530589) % 29.530589;   // (days since a new moon, 2000-01-06)
            O.setMoonPhase(Math.atan2(this.sunDir[1], this.sunDir[0]) + age / 29.530589 * Math.PI * 2 - O.MOON_N * this.t);
        }
        this.v = v;
        const b = v.mech;
        this.b = b;
        // the car's state in the city -> the globe
        const vel = { x: v.velocity.x, y: v.flight ? v.flight.vy || 0 : v.vy || 0, z: v.velocity.y };
        const st = O.cityToEci({ x: v.position.x, y: v.position.y, z: v.position.z }, vel, this.t);
        this.s = { r: st.r, v: st.v, t: this.t };
        // its attitude: exactly the car's in the city (the city's x east, y up, z south laid on the globe there)
        const B = O.enu(st.lat, st.lon), E = O.toEci(B.e, this.t), N = O.toEci(B.n, this.t), U = O.toEci(B.u, this.t);
        const C = new THREE.Matrix4().makeBasis(V(E), V(U), V(N).negate());
        this.cityToSpace = new THREE.Quaternion().setFromRotationMatrix(C);
        this.mesh = v.getMesh();
        this.mesh.updateMatrixWorld(true);
        const mq = new THREE.Quaternion(); this.mesh.getWorldQuaternion(mq);
        this.q = this.cityToSpace.clone().multiply(mq);
        // the camera: where it was on the car (in the cockpit, or behind it), its lens
        const cam = o.camera;
        if (cam) {
            cam.updateMatrixWorld(true);
            this.camRel = new THREE.Matrix4().copy(this.mesh.matrixWorld).invert().multiply(cam.matrixWorld);
            this.camera.fov = cam.fov; this.camera.updateProjectionMatrix();
        } else this.camRel = new THREE.Matrix4().makeTranslation(0, 2.5, 9);
        this.lookYaw = 0; this.lookPitch = 0; this.zoom = 1;
        this.firstPerson = new THREE.Vector3().setFromMatrixPosition(this.camRel).length() < 2.6;
        this.camFrom = this.camRel.clone(); this.camSettle = 0;
        if (o.city) this.setCityGround(o.city.texture, o.city.ext);
        if (o.sky && o.sky.zenith) { this.skyMat.uniforms.uZenith.value.copy(o.sky.zenith); this.skyMat.uniforms.uHorizon.value.copy(o.sky.horizon); }
        // the car stays in the city where it is, frozen (game.html skips it); it's drawn here by beginRender
        v.spaceHold = true;
        this._exiting = null;
        this.sas = 'stab'; this.warp = 0; this.map = false; this._eT = 0;
        this.eva = null; this.carWreck = false; this.tracers = this.tracers || [];
        const ls = b && b.partOf('lifeSupport');
        this.air = ls ? ls.stats.hours * 3600 : 600;
        if (this.cityScene && this.cityScene.environment) this.scene.environment = this.cityScene.environment;   // (the car's paint reflects something)
        this.heat = 0; this.landed = null;
        this.msg('Leaving the atmosphere. To orbit: keep burning (W or O), nose over towards the east bit by bit (Shift: nose down, flat by ~100 km), stop when the apoapsis is ~200 km, coast up and burn prograde (1) till the periapsis is out of the air.', 12000);
        this._predT = 0; this.pred = null;
        this.active = true;
        this.hud.style.display = 'block';
        this._hidden = [];
        for (const id of CITY_ONLY) {
            const el = document.getElementById(id);
            if (!el) continue;
            this._hidden.push([el, el.style.visibility]);
            el.style.visibility = 'hidden';
        }
        this._bindInput();
        try { this.firstMoon = !localStorage.getItem('kajsim.moon'); } catch (e) { this.firstMoon = true; }
        this._fadeFrom(o.fade);
    }

    /** Back to the city / home. result: { kind: 'city', x, y, z, vx, vy, vz, yaw } | { kind: 'home', why, crashed } */
    _exit(result) { if (!this._exiting) this._exiting = result; }
    _doExit(result) {
        this.active = false;
        this.t = this.s.t;
        this._unbindInput();
        this.hud.style.display = 'none';
        for (const [el, vis] of this._hidden || []) el.style.visibility = vis;
        this._hidden = [];
        if (this.snd) this.snd.g.gain.value = 0;
        this.endRender();
        this.v.spaceHold = false;
        this.holder.position.set(0, 0, 0); this.holder.visible = true;
        if (this.bodyMesh) this.bodyMesh.visible = false;
        for (const T of this.tracers || []) { T.life = 0; T.mesh.visible = false; }
        if (this.blackout) this.blackout.style.opacity = '0';
        result.carLost = result.carLost || this.carWreck;
        this.eva = null;
        if (this.b) this.b.driveOn = false;
        if (this.hooks.onExit) this.hooks.onExit(result, this.v);
    }

    /** The city's axes (x east, y up, z south) at a place over it (eciToCity's result), as a rotation into space. */
    cityToSpaceAt(c) {
        const t = this.s.t, E = O.toEci(c.basis.e, t), N = O.toEci(c.basis.n, t), U = O.toEci(c.basis.u, t);
        return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(E), V(U), V(N).negate()));
    }

    /** The attitude with the nose along `nose` and its roof as near `refUp` as it can be. */
    _point(nose, refUp) { return this._quatFrom(nose, norm(cross(cross(nose, refUp), nose))); }
    _quatFrom(nose, up) {
        const z = new THREE.Vector3(-nose[0], -nose[1], -nose[2]), y = V(up).normalize(), x = new THREE.Vector3().crossVectors(y, z).normalize();
        y.crossVectors(z, x);
        return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    }
    _nose() { const n = new THREE.Vector3(0, 0, -1).applyQuaternion(this.q); return [n.x, n.y, n.z]; }
    _up() { const n = new THREE.Vector3(0, 1, 0).applyQuaternion(this.q); return [n.x, n.y, n.z]; }

    msg(t, ms = 3500) { this._msg = t; this._msgT = ms / 1000; }

    // ---------------------------------------------------------------------------------------- input -----
    _bindInput() {
        const canvas = this.renderer.domElement;
        this._h = {
            keydown: (e) => {
                const k = e.key.toLowerCase();
                this.keys[k] = true;   // (W / A / S / D, Space, Shift, O are the car's keys too: the game sees them as well)
                const own = OWN.has(k) || (this.map && k === 'f');
                if (!own || this._uiBlock()) return;
                e.stopImmediatePropagation(); e.preventDefault();
                if (!e.repeat) this._key(k);
            },
            keyup: (e) => { const k = e.key.toLowerCase(); this.keys[k] = false; if (OWN.has(k) || (this.map && k === 'f')) e.stopImmediatePropagation(); },
            // the mouse is the game's (looking round, aiming, shooting), except on the map
            mousedown: (e) => { if (!this.map) return; e.stopImmediatePropagation(); this._drag = true; },
            mouseup: (e) => { if (!this.map) return; e.stopImmediatePropagation(); this._drag = false; },
            mousemove: (e) => {
                if (!this.map) return;
                e.stopImmediatePropagation();
                if (document.pointerLockElement !== canvas && !this._drag) return;
                this.mapYaw -= e.movementX * 0.005; this.mapPitch = clamp(this.mapPitch + e.movementY * 0.005, -1.5, 1.5);
            },
            wheel: (e) => { if (!this.map) return; e.stopImmediatePropagation(); this.mapDist = clamp(this.mapDist * Math.exp(e.deltaY * 0.0012), 0.3, 2e4); },
            click: (e) => { if (this.map) e.stopImmediatePropagation(); },
            contextmenu: (e) => { if (this.map) { e.stopImmediatePropagation(); e.preventDefault(); } }
        };
        for (const [k, fn] of Object.entries(this._h)) window.addEventListener(k, fn, { capture: true, passive: !['wheel', 'contextmenu', 'keydown', 'keyup'].includes(k) });
    }
    _unbindInput() {
        if (!this._h) return;
        for (const [k, fn] of Object.entries(this._h)) window.removeEventListener(k, fn, { capture: true });
        this._h = null; this.keys = {};
    }
    _key(k) {
        const modes = { 1: 'pro', 2: 'retro', 3: 'normal', 4: 'anti', 5: 'radout', 6: 'radin', 7: 'moon', 8: 'home' };
        if (modes[k]) { this.sas = modes[k]; this.msg('SAS: ' + SAS_NAME[this.sas], 1500); }
        else if (k === 't') { this.sas = this.sas ? '' : 'stab'; this.msg(this.sas ? 'SAS on' : 'SAS off', 1200); }
        else if (k === 'm' || k === 'n') this.map = !this.map;
        else if (k === 'f' && this.map) this.mapFocus = this.mapFocus === 'moon' ? 'earth' : this.mapFocus === 'earth' ? 'auto' : 'moon';
        else if (k === '.' || k === '>') this._setWarp(this.warp + 1);
        else if (k === ',' || k === '<') this._setWarp(this.warp - 1);
        else if (k === 'e') { if (this.eva) this._board(); else this._jumpOut(); }
        else if (k === 'p') {
            // the phone: a ride home (twice to be sure)
            if (this._eT > 0) this._recover();
            else { this._eT = 3; this.msg(`Press P again to call a recovery crew ($${SPACE.RECOVERY}): they bring you and the car home`, 3000); }
        }
    }
    _uiBlock() { return !!(this.hooks.uiBlocking && this.hooks.uiBlocking()); }

    // ---------------------------------------------------------------------------------------- the gun -----
    /** The game fired the gun you're holding (game.html shootWeapon): a tracer out into space, the recoil back. */
    onShot(weapon) {
        const r = { pellets: (weapon && weapon.pellets) || 1 };
        const o = this._o(), d = new THREE.Vector3(); this.camera.getWorldDirection(d);
        const dir = [d.x, d.y, d.z], c = this.camera.position;
        const from = [o.r[0] + c.x + dir[0] * 1.2, o.r[1] + c.y + dir[1] * 1.2, o.r[2] + c.z + dir[2] * 1.2];
        const pellets = Math.min(6, r.pellets || 1);
        for (let i = 0; i < pellets; i++) {
            const j = pellets > 1 ? 0.03 : 0.004, dd = norm(dir.map((x) => x + (Math.random() - 0.5) * j));
            this._tracer(from, o.v.map((x, k) => x + dd[k] * 850));
        }
        // Newton: what goes out one way pushes you the other
        const m = this.eva ? SPACE.BODY_KG : SPACE.CAR_KG, k = SPACE.SHOT * pellets / m;
        for (let i = 0; i < 3; i++) o.v[i] -= dir[i] * k;
        if (this.eva && !this._recoilSaid) { this._recoilSaid = true; this.msg('Every shot pushes you back the other way: shoot away from the car to drift towards it', 4500); }
    }
    _tracer(r, v) {
        let T = this.tracers.find((x) => x.life <= 0);
        if (!T) {
            if (this.tracers.length > 40) return;
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 2.4), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
            mesh.frustumCulled = false;
            this.scene.add(mesh);
            T = { mesh, life: 0 };
            this.tracers.push(T);
        }
        T.r = r.slice(); T.v = v.slice(); T.life = 2.5; T.mesh.visible = true;
    }
    _tracers(dt) {
        const o = this._o();
        for (const T of this.tracers) {
            if (T.life <= 0) { T.mesh.visible = false; continue; }
            T.life -= dt;
            for (let i = 0; i < 3; i++) T.r[i] += T.v[i] * dt;
            T.mesh.position.set(T.r[0] - o.r[0], T.r[1] - o.r[1], T.r[2] - o.r[2]);
            const rv = norm(sub(T.v, o.v));
            T.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), V(rv));
            T.mesh.material.opacity = clamp(T.life, 0, 0.9);
        }
    }

    // ---------------------------------------------------------------------------------------- out of the car -----
    /** Whoever the camera's following: you, out on your own, or the car. */
    _o() { return this.eva ? this.eva.s : this.s; }
    _jumpOut() {
        if (this.map) this.map = false;
        const s = this.s, left = new THREE.Vector3(-1, 0, 0).applyQuaternion(this.q).toArray();
        const e = this.eva = { s: { r: s.r.map((x, i) => x + left[i] * 1.6), v: s.v.map((x, i) => x + left[i] * 1.2), t: s.t }, q: this.q.clone(), hyp: 0, heat: 0, flux: 0, landed: null,
            spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), rate: 0.25 + Math.random() * 0.3 };
        if (this.landed) e.landed = { p: O.eciToMoon(sub(e.s.r, O.moonPos(s.t)), s.t), q: this._moonQuat(s.t).invert().multiply(this.q.clone()) };
        if (!this.bodyMesh && this.hooks.makeBody) { try { this.bodyMesh = this.hooks.makeBody(); } catch (err) { this.bodyMesh = null; } }
        if (!this.bodyMesh) { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 1.2, 4, 8), new THREE.MeshLambertMaterial({ color: 0x3a5f9a }))); g.children[0].position.y = 0.85; this.bodyMesh = g; }
        this.scene.add(this.bodyMesh);
        this.bodyMesh.visible = true;
        this.lookYaw = 0; this.lookPitch = 0.35; this.zoom = 1;
        if (this.b) this.b.driveOn = false;
        const alt = this._altE();
        this.msg(alt > SPACE.THIN_AIR || O.dominant(s) === 'moon' ? 'You opened the door. There\'s no air out here and no suit: hold your breath. E near the car to get back in.' : 'You jumped out of the car. E near it to get back in.', 6000);
        if (this.hooks.sound) this.hooks.sound('door');
    }
    _board() {
        const e = this.eva, d = Math.hypot(...sub(e.s.r, this.s.r));
        if (d > SPACE.EVA_REACH) { this.msg(`The car is ${fmtD(d)} away: get within ${SPACE.EVA_REACH} m (shoot the other way to drift to it)`, 2500); return; }
        if (this.carWreck) { this.msg('What\'s left of the car won\'t take you anywhere', 2500); return; }
        this.eva = null;
        if (this.bodyMesh) this.bodyMesh.visible = false;
        this.lookYaw = 0; this.lookPitch = 0; this.zoom = 1;
        this.msg('Back in the car' + (e.hyp > 5 ? ', gasping' : ''), 2000);
        if (this.hooks.sound) this.hooks.sound('door');
    }
    /** One step outside: the air (drag, heat), the ground. */
    _evaStep(h) {
        const e = this.eva, s = e.s;
        if (e.landed) {
            s.t += h;
            const m = O.moonPos(s.t), p = O.moonToEci(e.landed.p, s.t), w = O.moonSpin(), mv = O.moonVel(s.t), sp = cross(w, p);
            s.r = [m[0] + p[0], m[1] + p[1], m[2] + p[2]]; s.v = [mv[0] + sp[0], mv[1] + sp[1], mv[2] + sp[2]];
            e.q.copy(this._moonQuat(s.t).multiply(e.landed.q.clone()));
        } else {
            const acc = [0, 0, 0], alt = Math.hypot(...s.r) - O.EARTH.R;
            let rho = 0;
            if (alt < O.ATMO.TOP) rho = O.drag(s.r, s.v, acc, SPACE.BODY_K);
            O.step(s, h, acc);
            if (rho) {
                const f = O.heatFlux(rho, Math.hypot(...O.airVelocity(s.r, s.v)));
                e.flux = Math.max(e.flux, f);
                if (f > SPACE.BODY_FLUX) e.heat += h * (f / SPACE.BODY_FLUX - 1) * 0.8; else e.heat = Math.max(0, e.heat - h * 0.3);
                if (e.heat > 1) return this._die('🔥 You burned up falling back into the atmosphere.');
            }
            // the ground
            if (Math.hypot(...s.r) <= O.EARTH.R) {
                const sp = Math.hypot(...O.airVelocity(s.r, s.v));
                if (sp > 12) return this._die(`💥 You hit the ground at ${Math.round(sp)} m/s.`);
                const km = Math.round(O.eciToCity(s).dist / 1000);
                this._exit({ kind: 'home', why: `🪂 Somehow you walked away from that, ${km.toLocaleString()} km from home. Someone drove you back.`, carLost: this.carWreck });
                return true;
            }
            const m = O.moonPos(s.t), rel = sub(s.r, m);
            if (Math.hypot(...rel) <= O.MOON.R) {
                const mv = O.moonVel(s.t), su = cross(O.moonSpin(), rel), sp = Math.hypot(s.v[0] - mv[0] - su[0], s.v[1] - mv[1] - su[1], s.v[2] - mv[2] - su[2]);
                if (sp > 12) return this._die(`💥 You hit the Moon at ${Math.round(sp)} m/s.`);
                const u = norm(rel);
                e.landed = { p: O.eciToMoon(u.map((x) => x * O.MOON.R), s.t), q: this._moonQuat(s.t).invert().multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), V(u))) };
                this.msg('You\'re standing on the Moon. Without a suit.', 3000);
            }
        }
        // breathing
        const thin = O.dominant(s) === 'moon' || Math.hypot(...s.r) - O.EARTH.R > SPACE.THIN_AIR;
        e.hyp = thin ? e.hyp + h : Math.max(0, e.hyp - h * 2);
        if (e.hyp > SPACE.SUFFOCATE) return this._die(O.dominant(s) === 'moon' ? '🌑 You suffocated on the Moon.' : '🌌 You suffocated in the vacuum of space.');
        return false;
    }
    _die(why, wreck = false) { this._exit({ kind: 'dead', why, carLost: wreck || this.carWreck }); return true; }

    /** V, as in the car: the driver's seat or the chase camera. */
    _setView(first) {
        this.firstPerson = first;
        this.lookYaw = 0; this.lookPitch = 0; this.zoom = 1;
        if (first) {
            let eye = { x: -0.37, y: 1.1, z: 0 };
            try { eye = cabinShape(getCarModel(this.v.model.id)).eye; } catch (e) { /* (the Civic's, roughly) */ }
            this.camRel = new THREE.Matrix4().makeTranslation(eye.x, eye.y, eye.z);
        } else { this.camRel = CHASE.clone(); this.camSettle = 1; }
    }
    _maxWarp() {
        const burning = this.keys.w || this.keys.s || this.keys.o || this.keys.alt;
        const alt = this._altE();
        if (burning) return 3;                                  // 10x
        if (alt < O.ATMO.TOP && !this.landed) return 2;         // 5x... (in the air)
        return SPACE.WARPS.length - 1;
    }
    _setWarp(i) {
        const m = this._maxWarp();
        this.warp = clamp(i, 0, m);
        if (i > m) this.msg(m === 3 ? 'No faster while the drive is burning' : 'No faster in the air', 1500);
    }
    _recover() {
        const paid = this.hooks.spend ? this.hooks.spend(SPACE.RECOVERY, 'Space recovery') : true;
        this._exit({ kind: 'home', why: `🚁 A recovery crew brought the car home${paid ? ` ($${SPACE.RECOVERY})` : ''}.` });
    }

    // ---------------------------------------------------------------------------------------- per frame -----
    _altE() { return Math.hypot(this.s.r[0], this.s.r[1], this.s.r[2]) - O.EARTH.R; }

    frame(dt) {
        if (!this.active) return;
        dt = Math.min(dt, 0.1);
        const b = this.b;
        if (this._exiting) return;
        // attitude: keys turn it (real time, at any warp), SAS holds it
        const rate = 0.9 * dt, kk = this.keys;
        if (this._eT > 0) this._eT -= dt;
        const turn = (ax, a) => this.q.multiply(new THREE.Quaternion().setFromAxisAngle(ax, a));
        let manual = false;
        // (as flying in the city: Space climbs = nose up, Shift descends = nose down, A / D turn)
        const driving = !this.eva;
        if (driving && kk[' ']) { turn(new THREE.Vector3(1, 0, 0), rate); manual = true; }
        if (driving && kk.shift) { turn(new THREE.Vector3(1, 0, 0), -rate); manual = true; }
        if (driving && kk.a) { turn(new THREE.Vector3(0, 1, 0), rate); manual = true; }
        if (driving && kk.d) { turn(new THREE.Vector3(0, 1, 0), -rate); manual = true; }
        // the arrow keys look round, like in the car
        if (kk.arrowleft) this.lookYaw += dt * 1.6;
        if (kk.arrowright) this.lookYaw -= dt * 1.6;
        if (kk.arrowup) this.lookPitch = clamp(this.lookPitch + dt * 1.2, -1.3, 1.3);
        if (kk.arrowdown) this.lookPitch = clamp(this.lookPitch - dt * 1.2, -1.3, 1.3);
        if (manual && this.sas && this.sas !== 'stab') this.sas = 'stab';
        if (!manual && this.sas && this.sas !== 'stab' && !this.landed) {
            const d = this._sasDir(this.sas);
            if (d) {
                const n = this._nose(), c = clamp(dot(n, d), -1, 1), ang = Math.acos(c);
                if (ang > 1e-4) {
                    let ax = cross(n, d);
                    if (Math.hypot(...ax) < 1e-6) ax = this._up();
                    const q = new THREE.Quaternion().setFromAxisAngle(V(norm(ax)), Math.min(ang, 1.3 * dt));
                    this.q.premultiply(q);
                }
            }
        }
        this.q.normalize();
        // thrust: W (and the boost key) forward, S back (the drive's reversers, half as strong)
        const burnK = !driving || this.carWreck ? 0 : kk.w || kk.o || kk.alt ? 1 : kk.s ? -0.5 : 0;
        this.throttle = burnK;
        if (this.eva) { if (this.warp > 3) this.warp = 3; this.eva.flux = 0; this.eva.q.multiply(new THREE.Quaternion().setFromAxisAngle(this.eva.spin, this.eva.rate * dt)); }
        if (this.warp > this._maxWarp()) this.warp = this._maxWarp();
        // the physics, in steps it can take
        let T = dt * SPACE.WARPS[this.warp], n = 0;
        const acc = [0, 0, 0];
        let flux = 0;
        while (T > 1e-6 && n++ < 4000 && this.active && !this._exiting) {
            const alt = this._altE(), inAir = alt < O.ATMO.TOP;
            if (inAir && this.warp > 2) { this.warp = 2; T = Math.min(T, dt * 5); }
            let h = Math.min(T, O.safeStep(this.s, 0.004), inAir ? 0.05 : Infinity, burnK ? 0.1 : Infinity, this.eva ? 0.05 : Infinity);
            // the car's air (its life support) runs down with the time, warp and all, while you're in it
            if (!this.eva) { this.air -= h; if (this.air <= 0) return this._die('😵 The life support ran out of air.'); }
            if (this.eva && this._evaStep(h)) return;
            if (this.carWreck) { this.s.t += h; T -= h; continue; }
            if (this.landed) { this._landedStep(h, burnK); T -= h; continue; }
            acc[0] = acc[1] = acc[2] = 0;
            const a = burnK && b ? b.driveBurn(h, Math.abs(burnK)) * Math.sign(burnK) : (b && (b.driveOn = false), 0);
            if (a) { const no = this._nose(); acc[0] += no[0] * a; acc[1] += no[1] * a; acc[2] += no[2] * a; }
            let rho = 0;
            if (inAir) {
                rho = O.drag(this.s.r, this.s.v, acc);
                const va = O.airVelocity(this.s.r, this.s.v);
                flux = Math.max(flux, O.heatFlux(rho, Math.hypot(va[0], va[1], va[2])));
            }
            O.step(this.s, h, acc);
            T -= h;
            if (rho) this._heat(h, O.heatFlux(rho, Math.hypot(...O.airVelocity(this.s.r, this.s.v))));
            if (this._exiting) return;
            if (this._contact()) return;
        }
        this.flux = flux;
        this._tracers(dt);
        // back over the city?
        const alt = this._altE();
        if (alt < SPACE.RETURN + 1500 && !this.landed && !this.eva) {
            const c = O.eciToCity(this.s);
            if (c.dist < SPACE.HOME_KM && c.y < SPACE.RETURN) {
                const no = this._nose(), e = dot(no, O.toEci(c.basis.e, this.s.t)), nn = dot(no, O.toEci(c.basis.n, this.s.t));
                // the car's exact attitude back in the city's axes (and where the camera is on it)
                const back = this.cityToSpaceAt(c).invert().multiply(this.q.clone());
                this._exit({ kind: 'city', x: c.x, y: c.y, z: c.z, vx: c.vx, vy: c.vy, vz: c.vz, yaw: Math.atan2(-e, nn), quat: back, camRel: this._camRelNow, fov: this.camera.fov, firstPerson: this.firstPerson });
                return;
            }
        }
        if (this.heat > 0 && !flux) this.heat = Math.max(0, this.heat - dt * 0.3);
        this._audio(dt, burnK, flux);
        this._view(dt);
        this._hudUpdate(dt);
    }

    /** Heating coming back: more than the shield (or the bare car) takes and it starts to burn. */
    _heat(h, flux) {
        const b = this.b, sh = b && b.ok('heatShield') ? b.partOf('heatShield') : null;
        const cap = sh ? sh.stats.flux : SPACE.BARE_FLUX;
        if (sh && flux > 2e4) b._wear('heatShield', sh.stats.ablate * flux * h / 6e8, 'heat');
        if (flux > cap) this.heat += h * (flux / cap - 1) * 0.6;
        else this.heat = Math.max(0, this.heat - h * 0.25);
        if (this.heat > 1) {
            if (this.eva) { this._wreck('🔥 The car burned up without you in it'); return; }
            this._die(sh ? '🔥 The heat shield gave out and the car burned up coming back in, with you in it.' : '🔥 The car burned up coming back in: it needed a heat shield.', true);
        }
    }

    /** The car, empty, wrecked (it burned up, it hit something): it stops where it is. */
    _wreck(why) { this.carWreck = true; this.heat = 0; this.msg(why, 4000); if (this.b) this.b.driveOn = false; }
    /** Touching the Earth or the Moon. True if it's over (left space). */
    _contact() {
        const s = this.s, rE = Math.hypot(s.r[0], s.r[1], s.r[2]);
        if (this.eva && (rE <= O.EARTH.R || Math.hypot(...sub(s.r, O.moonPos(s.t))) <= O.MOON.R)) {
            // (nobody in it: it lands or it smashes; either way it stays there)
            const va = O.airVelocity(s.r, s.v), sp = Math.hypot(...va);
            if (rE > O.EARTH.R || sp > SPACE.LAND_EARTH) this._wreck('💥 The car smashed into the ground without you');
            else this._wreck('The car came down on its own');
            return false;
        }
        if (rE <= O.EARTH.R) {
            const va = O.airVelocity(s.r, s.v), sp = Math.hypot(va[0], va[1], va[2]);
            const c = O.eciToCity(s), km = Math.round(c.dist / 1000);
            if (sp < SPACE.LAND_EARTH) { const paid = this.hooks.spend ? this.hooks.spend(SPACE.RECOVERY, 'Space recovery') : true; this._exit({ kind: 'home', why: `🪂 Landed ${km.toLocaleString()} km from home. A recovery crew trucked the car back${paid ? ` ($${SPACE.RECOVERY})` : ''}.` }); }
            else this._die(`💥 You hit the ground at ${Math.round(sp)} m/s, ${km.toLocaleString()} km from home.`, true);
            return true;
        }
        const m = O.moonPos(s.t), rel = sub(s.r, m), d = Math.hypot(...rel);
        if (d <= O.MOON.R) {
            const w = O.moonSpin(), surf = cross(w, rel), mv = O.moonVel(s.t);
            const rv = [s.v[0] - mv[0] - surf[0], s.v[1] - mv[1] - surf[1], s.v[2] - mv[2] - surf[2]], sp = Math.hypot(...rv);
            if (sp < SPACE.LAND_MOON) {
                const u = norm(rel);
                this.landed = { p: O.eciToMoon(u.map((x) => x * O.MOON.R), s.t) };
                // stand it up on its wheels, nose where it was (flattened onto the ground)
                let no = this._nose(); no = norm(sub(no, u.map((x) => x * dot(no, u))));
                if (!Number.isFinite(no[0])) no = norm(cross(u, [0, 0, 1]));
                this.landed.q = this._quatFrom(no, u);
                this.landed.qm = this._moonQuat(s.t).invert().multiply(this.landed.q.clone());
                this.throttle = 0;
                this.msg(this.firstMoon ? '🌕 You landed a car on the Moon! A flag goes up.' : `🌕 Landed on the Moon (${sp.toFixed(1)} m/s)`, 6000);
                if (this.firstMoon) { this.firstMoon = false; try { localStorage.setItem('kajsim.moon', '1'); } catch (e) { /* */ } }
                this._plantFlag(norm(this.landed.p));
                return false;
            }
            this._die(`💥 You crashed into the Moon at ${Math.round(sp)} m/s.`, true);
            return true;
        }
        return false;
    }
    _moonQuat(t) {
        const a = O.moonAngle(t) + Math.PI;
        return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), O.MOON.INC).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a));
    }
    /** Sitting on the Moon: it carries you round; enough thrust lifts you off. */
    _landedStep(h, burnK) {
        const s = this.s, L = this.landed;
        s.t += h;
        const m = O.moonPos(s.t), p = O.moonToEci(L.p, s.t), w = O.moonSpin(), mv = O.moonVel(s.t), sp = cross(w, p);
        const u = norm(p);
        s.r = [m[0] + p[0] * 1.00000005, m[1] + p[1] * 1.00000005, m[2] + p[2] * 1.00000005];
        s.v = [mv[0] + sp[0], mv[1] + sp[1], mv[2] + sp[2]];
        if (!this._takeoff) this.q.copy(this._moonQuat(s.t).multiply(L.qm.clone()));
        const a = burnK > 0 && this.b ? this.b.driveBurn(h, burnK) : 0;
        if (a > 1.7) {
            // lifting off: it rears up onto its tail and goes
            const no = this._nose(), up = norm(u.map((x, i) => x * 0.94 + no[i] * 0.34));
            this.q = this._point(up, no.map((x) => -x));
            this.landed = null;
            this.sas = 'stab';
            this.msg('Lift-off from the Moon', 2000);
            s.v = s.v.map((x, i) => x + u[i] * 2);
        }
    }
    _plantFlag(u) {
        // a few metres off the car's right side (Moon-fixed)
        const right = O.eciToMoon(new THREE.Vector3(1, 0, 0).applyQuaternion(this.q).toArray(), this.s.t);
        const p = norm(u.map((x, i) => x * O.MOON.R + right[i] * 4.5));
        this.flags.push(p);
        const g = new THREE.Group();
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.6, 8), new THREE.MeshLambertMaterial({ color: 0xdddddd }));
        pole.position.y = 1.3;
        const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.85), new THREE.MeshLambertMaterial({ color: 0xd6302a, side: THREE.DoubleSide, map: flagTexture() }));
        cloth.position.set(0.66, 2.1, 0);
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.3, 6), pole.material);
        bar.rotation.z = Math.PI / 2; bar.position.set(0.66, 2.52, 0);
        g.add(pole, cloth, bar);
        g.userData.p = p;
        this.scene.add(g);
        this.flagMeshes.push(g);
    }
    /** Something on the Moon's surface (Moon-fixed unit vector `p`) drawn at its real size near the car. */
    _nearMoon(obj, p, lift, kMoon, altM) {
        const s = this._o(), m = O.moonPos(s.t), w = O.moonToEci(p.map((x) => x * O.MOON.R), s.t);
        const rel = [m[0] + w[0] - s.r[0], m[1] + w[1] - s.r[1], m[2] + w[2] - s.r[2]];
        const d = Math.hypot(...rel);
        if (d > 3000) { obj.visible = false; return; }
        // (the ground under the car is drawn scaled with the Moon: lift it from the real ground up to that)
        const u = norm(sub(s.r, m)), dz = altM * (1 - kMoon);
        obj.position.set(rel[0] + u[0] * (dz + lift), rel[1] + u[1] * (dz + lift), rel[2] + u[2] * (dz + lift));
        obj.quaternion.setFromUnitVectors(obj.userData.axis || new THREE.Vector3(0, 1, 0), V(norm(w)));
        obj.visible = true;
    }

    /** Where SAS points the nose. */
    _sasDir(mode) {
        const s = this.s, body = O.dominant(s), rel = O.relative(s, body);
        const alt = this._altE();
        const v = body === 'earth' && alt < 70000 ? O.airVelocity(s.r, s.v) : rel.v;
        const pv = norm(v), r = norm(rel.r), nrm = norm(cross(rel.r, rel.v));
        switch (mode) {
            case 'pro': return pv;
            case 'retro': return pv.map((x) => -x);
            case 'normal': return nrm;
            case 'anti': return nrm.map((x) => -x);
            case 'radout': return norm(cross(pv, nrm));
            case 'radin': return norm(cross(pv, nrm)).map((x) => -x);
            case 'moon': return norm(sub(O.moonPos(s.t), s.r));
            case 'home': { const h = O.toEci(O.ecef(O.ORIGIN.LAT, O.ORIGIN.LON, O.EARTH.R), s.t); return norm(sub(h, s.r)); }
            default: return null;
        }
        void r;
    }

    // ---------------------------------------------------------------------------------------- drawing -----
    _place(obj, pos, radius) {
        // relative to the car; far things drawn nearer and smaller (the same size on screen)
        const d = Math.hypot(pos[0], pos[1], pos[2]);
        const k = d > SPACE.FAR ? SPACE.FAR / d : 1;
        obj.position.set(pos[0] * k, pos[1] * k, pos[2] * k);
        obj.scale.setScalar(radius * k);
        return k;
    }

    _view(dt) {
        const s = this._o(), t = s.t;
        if (this._msgT > 0) this._msgT -= dt;
        updateCarStyle(this.v, dt);
        this.holder.quaternion.copy(this.q);
        // out of the car: you're the middle of everything, the car where it is from you
        if (this.eva) {
            const d = sub(this.s.r, s.r), dd = Math.hypot(...d);
            this.holder.position.set(d[0], d[1], d[2]);
            this.holder.visible = dd < 2e5 && !(this.carWreck && this.heatGone);
            if (this.bodyMesh) { this.bodyMesh.position.set(0, 0, 0); this.bodyMesh.quaternion.copy(this.eva.q); }
        } else { this.holder.position.set(0, 0, 0); this.holder.visible = true; }
        // the bodies
        this._place(this.earth, s.r.map((x) => -x), O.EARTH.R);
        this.earth.rotation.set(0, 0, O.EARTH.OMEGA * t);
        this.clouds.rotation.z = t * 2e-6;
        const m = O.moonPos(t);
        const kMoon = this._place(this.moon, sub(m, s.r), O.MOON.R);
        this.moon.quaternion.copy(this._moonQuat(t));
        const altM = Math.hypot(...sub(s.r, m)) - O.MOON.R;
        if (altM < 5000) {
            const here = norm(O.eciToMoon(sub(s.r, m), t));
            if (!this.groundPin || Math.acos(clamp(dot(here, this.groundPin), -1, 1)) * O.MOON.R > 350) this.groundPin = here;
            this.ground.userData.axis = new THREE.Vector3(0, 0, 1);
            this._nearMoon(this.ground, this.groundPin, 0.04, kMoon, altM);
        } else { this.ground.visible = false; this.groundPin = null; }
        for (const f of this.flagMeshes) { if (altM < 5000) this._nearMoon(f, f.userData.p, 0.02, kMoon, altM); else f.visible = false; }
        const sd = V(this.sunDir);
        this.sunLight.position.copy(sd).multiplyScalar(1000); this.sunLight.target.position.set(0, 0, 0);
        this.sun.position.copy(sd).multiplyScalar(8e5);
        this.atmoMat.uniforms.uSun.value.copy(sd);
        const alt = Math.hypot(...s.r) - O.EARTH.R;
        this.atmoMat.uniforms.uK.value = clamp((alt - 30000) / 120000, 0, 1);
        // (the clouds are a shell 25 km up: below it they'd be a white ceiling all round)
        this.clouds.visible = alt > 30000;
        this.home.visible = alt > 200000;   // (the beacon over home is 25 km wide: from just above the city it'd fill the screen)
        // the sky: blue low down on the day side, black higher up
        const up = norm(s.r), day = clamp(dot(up, this.sunDir) * 2 + 0.3, 0, 1), sky = clamp(1 - alt / 55000, 0, 1) * day;
        this.scene.background.setRGB(0, 0, 0);
        this.skyMat.uniforms.uK.value = sky;
        this.skyMat.uniforms.uUp.value.set(up[0], up[1], up[2]);
        this.sky.position.copy(this.camera.position);
        this.stars.material.opacity = 1 - sky;
        // re-entry glow
        const fl = this.eva ? this.eva.flux * 6 : this.flux || 0;
        this.plasma.material.opacity = clamp(fl / 4e5, 0, 1) * (0.7 + Math.random() * 0.3);
        const no = V(this.eva ? norm(sub(O.airVelocity(s.r, s.v), [0, 0, 0])) : this._nose());
        this.plasma.position.copy(no).multiplyScalar(this.eva ? 0.8 : 2.2);
        this.plasma.scale.setScalar(7 + clamp(fl / 1e6, 0, 3) * 4);
        // the camera: where it was on the car in the city; the mouse / arrows turn it (round the car from behind, or
        // the head in the cockpit), the wheel pulls back
        if (this.eva) {
            // out on your own: round you, level with the horizon below
            const body = O.dominant(s), U = V(norm(O.relative(s, body).r));
            let E = new THREE.Vector3(0, 0, 1).cross(U); if (E.lengthSq() < 1e-6) E.set(1, 0, 0); E.normalize();
            const N = new THREE.Vector3().crossVectors(U, E), cy = Math.cos(this.lookPitch);
            const off = new THREE.Vector3().addScaledVector(E, Math.sin(this.lookYaw) * cy).addScaledVector(N, Math.cos(this.lookYaw) * cy).addScaledVector(U, Math.sin(this.lookPitch));
            this.camera.position.copy(off.multiplyScalar(4.5 * this.zoom)).addScaledVector(U, 0.9);
            this.camera.up.copy(U);
            this.camera.lookAt(U.clone().multiplyScalar(0.9));
            this.camera.updateMatrixWorld(true);
            this.stars.position.copy(this.camera.position);
            // blacking out
            const k = clamp((this.eva.hyp - SPACE.BLACKOUT * 0.6) / (SPACE.BLACKOUT * 0.4), 0, 1);
            this.blackout.style.opacity = String(k * 0.94);
            return;
        }
        this.blackout.style.opacity = '0';
        // (in the car: the camera is the game's own, set in beginRender)
    }
    /**
     * Before game.html draws a frame (in place of the city): the car (and `extras`, you in it) moved over into this
     * scene where they are on the car, and this world's camera put on the car exactly where the game's camera is on
     * it in the city (its lens too). endRender puts them all back.
     */
    beginRender(cityCam, extras = []) {
        const mesh = this.mesh;
        mesh.updateMatrixWorld(true);
        const inv = new THREE.Matrix4().copy(mesh.matrixWorld).invert(), sc = new THREE.Vector3();
        this._carried = [];
        const carry = (o) => {
            o.updateMatrixWorld(true);
            const rel = inv.clone().multiply(o.matrixWorld);
            this._carried.push({ o, parent: o.parent, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() });
            if (o.parent) o.parent.remove(o);
            rel.decompose(o.position, o.quaternion, o.scale);
            this.holder.add(o);
        };
        const inCar = (o) => { for (let p = o; p; p = p.parent) if (p === mesh) return true; return false; };
        if (!this.eva) for (const x of extras) if (x && x.parent && !inCar(x)) carry(x);
        carry(mesh);
        this.holder.updateMatrixWorld(true);
        if (!this.eva && cityCam) {
            cityCam.updateMatrixWorld(true);
            this.camRelCity = inv.clone().multiply(cityCam.matrixWorld);
            this._camRelNow = this.camRelCity;
            new THREE.Matrix4().makeTranslation(this.holder.position.x, this.holder.position.y, this.holder.position.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(this.q)).multiply(this.camRelCity)
                .decompose(this.camera.position, this.camera.quaternion, sc);
            if (this.camera.fov !== cityCam.fov || this.camera.aspect !== cityCam.aspect || this.camera.near !== cityCam.near) {
                this.camera.fov = cityCam.fov; this.camera.aspect = cityCam.aspect; this.camera.near = cityCam.near; this.camera.updateProjectionMatrix();
            }
        }
        this.camera.updateMatrixWorld(true);
        this.sky.position.copy(this.camera.position);
        this.stars.position.copy(this.camera.position);
        if (this.map) { this.mapCam.aspect = this.camera.aspect; this.mapCam.updateProjectionMatrix(); this._mapView(true); }
    }
    endRender() {
        for (const x of (this._carried || []).reverse()) {
            this.holder.remove(x.o);
            x.o.position.copy(x.p); x.o.quaternion.copy(x.q); x.o.scale.copy(x.s);
            if (x.parent) x.parent.add(x.o);
            x.o.updateMatrixWorld(true);
        }
        this._carried = [];
    }
    /** What game.html draws while up here (the map has no viewmodel over it). */
    drawScene() { return this.map ? this.mapScene : this.scene; }
    drawCamera() { return this.map ? this.mapCam : this.camera; }
    /** After game.html has drawn the frame: if this world's done, the frame just drawn crossfades into the city's next. */
    afterRender() {
        const r = this._exiting;
        if (!r) return;
        this._exiting = null;
        const fade = r.kind === 'city' ? this._grab() : null;
        this._doExit(r);
        this._fadeFrom(fade, 1100);
    }
    _draw(scene, cam) {
        if (this.map) this._mapView(true);
        const r = this.renderer, ex = r.toneMappingExposure;
        r.toneMappingExposure = 1.0;
        r.render(scene, cam);
        r.toneMappingExposure = ex;
    }

    _mapView(only) {
        if (!only) return;
        const s = this._o(), t = s.t, k = SPACE.MAP;
        const focus = this.mapFocus === 'auto' ? O.dominant(s) : this.mapFocus;
        const fp = focus === 'moon' ? O.moonPos(t) : [0, 0, 0];
        const at = (p) => new THREE.Vector3((p[0] - fp[0]) * k, (p[1] - fp[1]) * k, (p[2] - fp[2]) * k);
        this.mEarth.position.copy(at([0, 0, 0])); this.mEarth.rotation.set(0, 0, O.EARTH.OMEGA * t);
        const m = O.moonPos(t);
        this.mMoon.position.copy(at(m)); this.mMoon.quaternion.copy(this._moonQuat(t));
        this.mSoi.position.copy(this.mMoon.position);
        // the Moon's orbit
        const rp = this.mRing.geometry.attributes.position, tmp = [0, 0, 0];
        for (let i = 0; i <= 256; i++) { O.moonPos(t + i / 256 * O.MOON.PERIOD, tmp); const p = at(tmp); rp.setXYZ(i, p.x, p.y, p.z); }
        rp.needsUpdate = true;
        // the path ahead
        const P = this.pred;
        if (P && P.focus === focus) {
            const pa = this.mPath.geometry.attributes.position, nn = Math.min(4000, P.pts.length / 3);
            for (let i = 0; i < nn; i++) pa.setXYZ(i, P.pts[i * 3] * k, P.pts[i * 3 + 1] * k, P.pts[i * 3 + 2] * k);
            pa.needsUpdate = true;
            this.mPath.geometry.setDrawRange(0, nn);
            this.mPath.visible = true;
            if (P.moon.d < O.MOON.SOI * 1.5 && focus === 'earth') { this.mGhost.visible = true; this.mGhost.position.copy(at(O.moonPos(P.moon.t))); } else this.mGhost.visible = false;
        } else { this.mPath.visible = false; this.mGhost.visible = false; }
        this.mCar.position.copy(at(s.r));
        this.mCar.scale.setScalar(this.mapDist * 0.025);
        const cp = Math.cos(this.mapPitch);
        const off = new THREE.Vector3(Math.cos(this.mapYaw) * cp, Math.sin(this.mapYaw) * cp, Math.sin(this.mapPitch)).multiplyScalar(this.mapDist);
        const target = this.mCar.position.clone().multiplyScalar(this.mapDist < 300 ? 1 : 0);
        this.mapCam.position.copy(target).add(off);
        this.mapCam.up.set(0, 0, 1);
        this.mapCam.lookAt(target);
        this.mapSun.position.copy(V(this.sunDir)).multiplyScalar(1000);
    }

    _screen(p, cam) {
        const v = p.clone().project(cam);
        if (v.z > 1 || v.z < -1) return null;
        return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
    }

    _hudUpdate(dt) {
        const s = this._o(), b = this.b;
        const body = O.dominant(s), mu = body === 'moon' ? O.MOON.MU : O.EARTH.MU, R = body === 'moon' ? O.MOON.R : O.EARTH.R;
        const rel = O.relative(s, body), el = O.elements(rel.r, rel.v, mu), ta = O.timeToApsis(rel.r, rel.v, mu);
        const rr = Math.hypot(...rel.r), alt = this.landed ? 0 : rr - R, sp = this.landed ? 0 : Math.hypot(...rel.v), vs = this.landed ? 0 : dot(rel.v, rel.r) / rr;
        const airV = body === 'earth' ? Math.hypot(...O.airVelocity(s.r, s.v)) : 0;
        // the prediction, now and then (it's a few ms)
        this._predT -= dt;
        const focus = this.map ? (this.mapFocus === 'auto' ? body : this.mapFocus) : body;
        if (this._predT <= 0 || !this.pred || this.pred.focus !== focus) {
            this._predT = this.throttle > 0 || this.keys.o ? 0.25 : 0.8;
            if (!(this.eva ? this.eva.landed : this.landed)) { this.pred = O.predict(s, { focus, maxPts: 3500 }); this.pred.focus = focus; } else this.pred = null;
        }
        const P = this.pred;
        let state;
        if (this.landed) state = 'LANDED ON THE MOON';
        else if (body === 'earth' && alt < O.ATMO.TOP && el.rp < O.EARTH.R + O.ATMO.TOP) state = alt < 70000 ? 'IN THE ATMOSPHERE' : 'SUBORBITAL';
        else if (el.e >= 1) state = body === 'moon' ? 'MOON FLYBY (ESCAPE)' : 'ESCAPING THE EARTH';
        else if (el.rp < R + (body === 'earth' ? O.ATMO.TOP : 0)) state = body === 'moon' ? 'MOON: ON A COLLISION COURSE' : 'SUBORBITAL';
        else state = body === 'moon' ? 'IN ORBIT AROUND THE MOON' : el.ra > O.MOON.A * 0.6 ? 'HIGH EARTH ORBIT' : 'IN ORBIT AROUND THE EARTH';
        const dv = b ? b.deltaV() : 0, pa = b && b.partOf('spaceDrive') ? b.partOf('spaceDrive').stats.accel : 0;
        const mp = O.moonPos(s.t), md = Math.hypot(...sub(s.r, mp)) - O.MOON.R;
        const lines = [
            `<b style="color:#fff;font:bold 14px system-ui">${state}</b>   <span style="color:#89a">${body === 'moon' ? 'Moon' : 'Earth'}</span>`,
            `Altitude    ${fmtD(alt)}`,
            `Speed       ${Math.round(sp).toLocaleString()} m/s${body === 'earth' && alt < 70000 ? `   air ${Math.round(airV)} m/s` : ''}`,
            `Vertical    ${vs >= 0 ? '+' : ''}${Math.round(vs)} m/s`,
            this.landed ? `<span style="color:#9fe">Parked on the Moon. Hold W to lift off.</span>` : `Apoapsis    ${Number.isFinite(el.ra) ? fmtD(el.ra - R) + '  in ' + fmtT(ta.toAp) : '— (escape)'}`,
            this.landed ? '' : `Periapsis   ${fmtD(el.rp - R)}${Number.isFinite(ta.toPe) ? '  in ' + fmtT(ta.toPe) : ''}`,
            this.landed ? '' : `Inclination ${(el.inc * 180 / Math.PI).toFixed(1)}°`,
            `Moon        ${fmtD(md)}${P && P.moon.d < O.MOON.SOI ? `\n            <span style="color:#c9a8ff">encounter: closest ${fmtD(Math.max(0, P.moon.d - O.MOON.R))} in ${fmtT(P.moon.t - s.t)}</span>` : P && P.moon.d < 2e8 && body === 'earth' ? `\n            closest pass ${fmtD(P.moon.d - O.MOON.R)} in ${fmtT(P.moon.t - s.t)}` : ''}`,
            P && P.hits && !this.landed && !(body === 'moon' && P.hits === 'moon' && alt < 50) ? `<span style="color:${P.hits === 'earth' && body === 'earth' ? '#ffb070' : '#ff7a7a'}">Impact: ${P.hits === 'earth' ? 'the Earth' : 'the Moon'} in ${fmtT(P.hitT - s.t)}</span>` : '',
            `Δv left     ${(dv / 1000).toFixed(2)} km/s   (${pa} m/s² full)`,
            `Thrust      ${this.throttle > 0 ? 'forward' : this.throttle < 0 ? 'reverse' : 'off'}   Warp ${SPACE.WARPS[this.warp].toLocaleString()}x`,
            `SAS         ${this.sas ? SAS_NAME[this.sas] : 'off'}`,
            this.eva ? `<span style="color:${this.eva.hyp > SPACE.BLACKOUT * 0.5 ? '#ff7a7a' : '#ffd27a'}">OUT OF THE CAR   ${Math.hypot(...sub(this.eva.s.r, s.r)) < 0 ? '' : ''}car ${this.carWreck ? 'wrecked' : fmtD(Math.hypot(...sub(this.s.r, s.r)))} away${Math.hypot(...sub(this.s.r, s.r)) < SPACE.EVA_REACH && !this.carWreck ? ' · E: get back in' : ''}</span>` : '',
            this.eva ? (this.eva.hyp > 0.05 ? `<span style="color:#ff7a7a">Breath       ${'█'.repeat(Math.round(clamp(1 - this.eva.hyp / SPACE.SUFFOCATE, 0, 1) * 12)).padEnd(12, '·')} ${Math.max(0, SPACE.SUFFOCATE - this.eva.hyp).toFixed(0)} s</span>` : 'Breath      fine') : `Air         ${fmtT(this.air)}`,
            this._noseLine(body),
            `Heat        ${'█'.repeat(Math.round(clamp(this.heat, 0, 1) * 12)).padEnd(12, '·')}${b && b.parts.heatShield ? `  shield ${Math.round(b.parts.heatShield.cond * 100)}%` : '  no heat shield!'}`
        ].filter(Boolean);
        this.hudLeft.innerHTML = lines.join('\n');
        this.hudMsg.textContent = this._msgT > 0 ? this._msg : '';
        this.hudHelp.textContent = this.map ? 'N back · F focus (Earth / Moon) · mouse: turn · wheel: zoom · , . warp · P P recovery'
            : this.eva ? 'Out of the car · shots push you · E get back in (within 6 m) · N map · P P recovery'
            : 'W thrust · S reverse · A/D turn · Space/Shift nose · O boost · E get out · T SAS · 1-8 hold · N map · , . warp · P P recovery';
        // markers on screen
        for (const d of Object.values(this.marks)) d.style.display = 'none';
        const cam = this.map ? this.mapCam : this.camera;
        const show = (key, p, label) => { const q = this._screen(p, cam); if (!q) return; const d = this.marks[key]; d.style.display = 'block'; d.style.left = q.x + 'px'; d.style.top = q.y + 'px'; if (label) d.textContent = label; };
        if (!this.map) {
            const pv = this._sasDir('pro');
            if (pv) { show('pro', V(pv).multiplyScalar(500)); show('retro', V(pv).multiplyScalar(-500)); }
            show('moon', V(norm(sub(O.moonPos(s.t), s.r))).multiplyScalar(5000), '☾');
            show('home', V(this._sasDir('home')).multiplyScalar(5000), '⌂ home');
        } else {
            const k = SPACE.MAP, fp = (this.pred && this.pred.focus === 'moon') ? O.moonPos(s.t) : [0, 0, 0];
            if (Number.isFinite(el.ra) && el.e > 0.001) {
                // apsides: along the eccentricity vector, relative to the body you're about
                const vv = Math.hypot(...rel.v), rv = dot(rel.r, rel.v), e = [0, 1, 2].map((i) => ((vv * vv - mu / rr) * rel.r[i] - rv * rel.v[i]) / mu), eu = norm(e);
                const bp = body === 'moon' ? O.moonPos(s.t) : [0, 0, 0];
                const pe = eu.map((x, i) => bp[i] + x * el.rp - fp[i]), ap = eu.map((x, i) => bp[i] - x * el.ra - fp[i]);
                show('pe', new THREE.Vector3(pe[0] * k, pe[1] * k, pe[2] * k), 'Pe ' + fmtD(el.rp - R));
                show('ap', new THREE.Vector3(ap[0] * k, ap[1] * k, ap[2] * k), 'Ap ' + fmtD(el.ra - R));
            }
            if (this.mGhost.visible) show('enc', this.mGhost.position, '☾ at closest pass');
            show('home', this.mEarth.position.clone().add(V(O.toEci(O.ecef(O.ORIGIN.LAT, O.ORIGIN.LON, O.EARTH.R * k * 1.02), s.t))), '⌂');
        }
    }

    /** The nose against the horizon: pitch, compass heading. */
    _noseLine(body) {
        const s = this.s, rel = O.relative(s, body).r, U = norm(rel), no = this._nose();
        let E = cross([0, 0, 1], U); E = norm(Math.hypot(...E) < 1e-6 ? [1, 0, 0] : E);
        const N = cross(U, E);
        const pitch = Math.asin(clamp(dot(no, U), -1, 1)) * 180 / Math.PI;
        const hdg = ((Math.atan2(dot(no, E), dot(no, N)) * 180 / Math.PI) + 360) % 360;
        const dir = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(hdg / 45) % 8];
        return `Nose        ${pitch >= 0 ? '+' : ''}${pitch.toFixed(0)}° pitch, heading ${hdg.toFixed(0)}° ${dir}`;
    }
    _audio(dt, burn, flux) {
        const ctx = this.hooks.audio && this.hooks.audio();
        if (!ctx) return;
        if (!this.snd) {
            const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
            let last = 0;
            for (let i = 0; i < len; i++) { last = last * 0.9 + (Math.random() * 2 - 1) * 0.1; d[i] = last * 3.5; }
            const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
            const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
            const g = ctx.createGain(); g.gain.value = 0;
            src.connect(lp); lp.connect(g); g.connect(ctx.destination); src.start();
            this.snd = { g, lp };
        }
        const airK = clamp(1 - this._altE() / 60000, 0, 1);
        const on = this.b && this.b.driveOn ? burn : 0;
        // (no air, no roar: in a vacuum it's the drive through the car's own frame, a low rumble)
        const t = ctx.currentTime;
        this.snd.g.gain.setTargetAtTime(on * (0.12 + 0.35 * airK) + clamp(flux / 3e6, 0, 1) * 0.5 * airK, t, 0.08);
        this.snd.lp.frequency.setTargetAtTime(250 + 600 * airK + Math.random() * 100, t, 0.05);
    }
}

/** Where the chase camera sits on the car (car space: behind, above, looking a little down). */
const CHASE = new THREE.Matrix4().makeTranslation(0, 3.4, 9.5).multiply(new THREE.Matrix4().makeRotationX(-0.24));
const SAS_NAME = { stab: 'holding attitude', pro: 'prograde', retro: 'retrograde', normal: 'normal', anti: 'anti-normal', radout: 'radial out', radin: 'radial in', moon: 'at the Moon', home: 'at home' };

/** A flag: red, a white car on it. */
function flagTexture() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 84;
    const g = c.getContext('2d');
    g.fillStyle = '#c8261f'; g.fillRect(0, 0, 128, 84);
    g.fillStyle = '#fff';
    g.fillRect(34, 36, 60, 18); g.fillRect(46, 24, 34, 14);
    g.beginPath(); g.arc(48, 56, 8, 0, Math.PI * 2); g.arc(82, 56, 8, 0, Math.PI * 2); g.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
}
