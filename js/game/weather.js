/**
 * js/game/weather.js
 *
 * Weather: clear, clouds, rain, thunderstorm, blizzard, tornado. Set from the admin console (adminConsole.js ->
 * multiplayerServer `weather` message) or locally (__WEATHER__.set(kind, intensity), the dev menu).
 *
 *   const w = new WeatherSystem({ scene, lowSpec });
 *   w.set({ kind, intensity, seed, at, tornado })   the server's message (at: ms on the server's clock)
 *   w.update(dt, ctx)                                every frame, right after dayNight.update()
 *
 * update() grades what dayNight has just set (sky dome uniforms, fog colour and distance, the lights, the clouds) by
 * how overcast it is, so nothing accumulates frame to frame. Rain and snow are one draw each, moved entirely in the
 * vertex shader (positions wrap round the camera, nothing per frame on the CPU). The tornado's path is a function of
 * its seed and the time since it started, so every game draws it in the same place. What it does to people and cars
 * is game.html's (updateTornado, from `tornadoNow`). Lightning is handed to ctx.onLightning.
 */
import * as THREE from 'three';
import { WET, Wetness, setSky } from './wetGround.js';

// Rain and snow: blended as usual, but leaving the picture's alpha be (photoFx.js keeps what mirrors what there)
export const DROP_BLEND = { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };

/** What each kind of weather is at full intensity. */
export const WEATHER = Object.freeze({
    clear:        { overcast: 0,    rain: 0,   snow: 0, fog: 1,    wind: 0.1,  lightning: 0,   white: 0 },
    clouds:       { overcast: 0.6,  rain: 0,   snow: 0, fog: 0.85, wind: 0.3,  lightning: 0,   white: 0 },
    rain:         { overcast: 0.8,  rain: 0.6, snow: 0, fog: 0.6,  wind: 0.35, lightning: 0,   white: 0 },
    thunderstorm: { overcast: 0.95, rain: 1,   snow: 0, fog: 0.45, wind: 0.6,  lightning: 1,   white: 0 },
    blizzard:     { overcast: 0.9,  rain: 0,   snow: 1, fog: 0.3,  wind: 1,    lightning: 0,   white: 1 },
    tornado:      { overcast: 1,    rain: 0.7, snow: 0, fog: 0.55, wind: 0.85, lightning: 0.5, white: 0 }
});
export const WEATHER_KINDS = Object.keys(WEATHER);
const KEYS = ['overcast', 'rain', 'snow', 'fog', 'wind', 'lightning', 'white'];
const BLEND_TIME = 8;          // s to change from one weather to the next

/** The tornado: SPEED must match adminConsole.js TORNADO_SPEED (it times how long one lasts). */
export const TORNADO = Object.freeze({ SPEED: 9, CORE: 14, PULL: 70, HEIGHT: 420, FADE: 8, HEARD: 900 });

/** The weather at `intensity` (0..1): clear blended towards the kind's numbers. */
export function weatherMix(kind, intensity = 1) {
    const a = WEATHER.clear, b = WEATHER[kind] || a, k = Math.max(0, Math.min(1, intensity));
    const out = {};
    for (const key of KEYS) out[key] = a[key] + (b[key] - a[key]) * k;
    return out;
}

/**
 * Where the tornado is `t` s after it started: from (ox, oz) towards (tx, tz) and on past at TORNADO.SPEED, weaving
 * from side to side; `fade` 0..1 as it touches down and lifts off (0 before it starts and after `dur`).
 */
export function tornadoAt(T, seed, t) {
    const dx = T.tx - T.ox, dz = T.tz - T.oz, L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;
    const s = TORNADO.SPEED * t, ph = (seed % 1000) * 0.01;
    const w = Math.sin(t * 0.11 + ph) * 30 + Math.sin(t * 0.37 + ph * 3) * 8;
    const fade = Math.max(0, Math.min(1, Math.min(t, T.dur - t) / TORNADO.FADE));
    return { x: T.ox + ux * s - uz * w, z: T.oz + uz * s + ux * w, fade };
}

function seededRandom(seed) {
    let s = seed >>> 0 || 1;
    return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---- Rain and snow: one draw each, wrapped round the camera in the vertex shader ----
const WRAP = `
    uniform vec3 uCam; uniform float uTime, uBox, uH, uSpeed, uHole; uniform vec2 uWind;
    attribute vec3 aSeed;
    varying float vA;
    vec3 wrapped(float sway) {
        float s = 0.75 + 0.5 * fract(aSeed.z * 13.7);
        vec3 b;
        b.x = mod(aSeed.x * uBox + uWind.x * uTime * s - uCam.x + 0.5 * uBox, uBox) + uCam.x - 0.5 * uBox;
        b.z = mod(aSeed.z * uBox + uWind.y * uTime * s - uCam.z + 0.5 * uBox, uBox) + uCam.z - 0.5 * uBox;
        b.y = mod(aSeed.y * uH - uSpeed * uTime * s - uCam.y + 0.5 * uH, uH) + uCam.y - 0.5 * uH;
        b.x += sin(uTime * 1.1 + aSeed.x * 40.0) * sway;
        b.z += cos(uTime * 0.9 + aSeed.y * 30.0) * sway;
        float hd = length(b.xz - uCam.xz);
        // none inside the car you're in (uHole), thinning out to the edge of the box
        vA = smoothstep(uHole, uHole + 0.6, hd) * (1.0 - smoothstep(uBox * 0.3, uBox * 0.5, hd));
        return b;
    }
`;

function precipUniforms(box, h, speed, color, extra = {}) {
    return Object.assign({
        uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uBox: { value: box }, uH: { value: h }, uSpeed: { value: speed },
        uHole: { value: 0 }, uWind: { value: new THREE.Vector2() }, uColor: { value: new THREE.Color(color) }, uOpacity: { value: 0 }
    }, extra);
}

function buildRain(count) {
    const seeds = new Float32Array(count * 6), ends = new Float32Array(count * 2), pos = new Float32Array(count * 6);
    const r = seededRandom(7);
    for (let i = 0; i < count; i++) {
        const a = r(), b = r(), c = r();
        seeds.set([a, b, c, a, b, c], i * 6);
        ends[i * 2 + 1] = 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(ends, 1));
    const mat = new THREE.ShaderMaterial({
        name: 'WeatherRain', transparent: true, depthWrite: false, fog: false, ...DROP_BLEND,
        uniforms: precipUniforms(60, 30, 14, 0xaebccc, { uLen: { value: 0.9 } }),
        vertexShader: WRAP + `
            uniform float uLen;
            attribute float aEnd;
            void main() {
                vec3 b = wrapped(0.0);
                vec3 vel = vec3(uWind.x, -uSpeed, uWind.y);
                vec3 p = b - normalize(vel) * uLen * aEnd;
                vA *= 0.35 + 0.65 * aEnd;
                gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
            }`,
        fragmentShader: `
            uniform vec3 uColor; uniform float uOpacity; varying float vA;
            void main() { gl_FragColor = vec4(uColor, uOpacity * vA); }`
    });
    const m = new THREE.LineSegments(g, mat);
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    m.name = 'weather_rain';
    return m;
}

function buildSnow(count) {
    const seeds = new Float32Array(count * 3), pos = new Float32Array(count * 3);
    const r = seededRandom(11);
    for (let i = 0; i < count * 3; i++) seeds[i] = r();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    const mat = new THREE.ShaderMaterial({
        name: 'WeatherSnow', transparent: true, depthWrite: false, fog: false, ...DROP_BLEND,
        uniforms: precipUniforms(50, 24, 1.6, 0xf4f7ff, { uSize: { value: 0.07 }, uScale: { value: 500 } }),
        vertexShader: WRAP + `
            uniform float uSize, uScale;
            void main() {
                vec3 b = wrapped(0.8);
                vec4 mv = viewMatrix * vec4(b, 1.0);
                gl_PointSize = clamp(uSize * (0.6 + aSeed.y) * uScale / max(0.3, -mv.z), 1.0, 24.0);
                gl_Position = projectionMatrix * mv;
            }`,
        fragmentShader: `
            uniform vec3 uColor; uniform float uOpacity; varying float vA;
            void main() {
                float d = length(gl_PointCoord - 0.5);
                gl_FragColor = vec4(uColor, uOpacity * vA * smoothstep(0.5, 0.15, d));
            }`
    });
    const m = new THREE.Points(g, mat);
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    m.name = 'weather_snow';
    return m;
}

// ---- The tornado: a swirling lathe funnel (two layers) and debris spinning round its foot ----
const NOISE = `
    float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float n3(vec3 x) {
        vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
                   mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
    }
`;

function buildFunnel() {
    const H = TORNADO.HEIGHT, pts = [];
    for (let i = 0; i <= 30; i++) {
        const k = i / 30;
        pts.push(new THREE.Vector2(4 + 150 * Math.pow(k, 2.6) + 6 * k, k * H));
    }
    const geo = new THREE.LatheGeometry(pts, 40);
    const group = new THREE.Group();
    group.name = 'weather_tornado';
    const mats = [];
    for (const [scale, spin, shade] of [[1, 1.6, 0.85], [0.7, 2.6, 0.6]]) {
        const mat = new THREE.ShaderMaterial({
            name: 'WeatherFunnel', transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
            uniforms: { uTime: { value: 0 }, uSpin: { value: spin }, uOpacity: { value: 0 }, uColor: { value: new THREE.Color(0x6d6a66).multiplyScalar(shade) },
                uFogColor: { value: new THREE.Color() }, uFogFar: { value: 1000 }, uH: { value: H } },
            vertexShader: `
                uniform float uTime, uH;
                varying vec2 vUv; varying float vRim; varying float vDist;
                void main() {
                    vUv = uv;
                    vec3 p = position;
                    float k = p.y / uH;
                    // it leans and snakes, the foot wandering about under the cloud
                    p.x += sin(k * 3.0 + uTime * 0.5) * 18.0 * k + sin(uTime * 1.3 + k * 9.0) * 3.0 * (1.0 - k);
                    p.z += cos(k * 2.6 + uTime * 0.4) * 14.0 * k;
                    vec4 wp = modelMatrix * vec4(p, 1.0);
                    vec4 mv = viewMatrix * wp;
                    vRim = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
                    vDist = length(wp.xyz - cameraPosition);
                    gl_Position = projectionMatrix * mv;
                }`,
            fragmentShader: NOISE + `
                uniform float uTime, uSpin, uOpacity, uFogFar; uniform vec3 uColor, uFogColor;
                varying vec2 vUv; varying float vRim; varying float vDist;
                void main() {
                    float a = vUv.x * 6.2831853 + uTime * uSpin + vUv.y * 4.0;
                    vec3 q = vec3(cos(a) * 2.5, sin(a) * 2.5, vUv.y * 14.0 - uTime * 0.8);
                    float n = n3(q) * 0.6 + n3(q * 2.3) * 0.3 + n3(q * 5.1) * 0.1;
                    // (max: multisampling evaluates varyings a little past a triangle's edge, and pow of a negative is NaN, which bloom turns white)
                    float alpha = (0.25 + 0.75 * n) * smoothstep(0.0, 0.04, vUv.y) * (1.0 - smoothstep(0.7, 1.0, vUv.y)) * pow(clamp(vRim, 0.0, 1.0), 0.5);
                    float fog = smoothstep(0.0, uFogFar * 1.2, vDist);
                    vec3 col = mix(uColor * (0.55 + 0.6 * n), uFogColor, fog * 0.7);
                    gl_FragColor = vec4(clamp(col, 0.0, 1.0), clamp(alpha * uOpacity * (1.0 - smoothstep(uFogFar * 0.8, uFogFar * 1.5, vDist)), 0.0, 1.0));
                }`
        });
        mat.forceSinglePass = true;
        const m = new THREE.Mesh(geo, mat);
        m.scale.set(scale, 1, scale);
        m.frustumCulled = false;
        group.add(m);
        mats.push(mat);
    }
    // debris and dust whirling round the foot
    const N = 900, seeds = new Float32Array(N * 3), r = seededRandom(5);
    for (let i = 0; i < N * 3; i++) seeds[i] = r();
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    dg.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    const debris = new THREE.ShaderMaterial({
        name: 'WeatherDebris', transparent: true, depthWrite: false, fog: false,
        uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uScale: { value: 500 } },
        vertexShader: `
            uniform float uTime, uScale; attribute vec3 aSeed; varying float vT;
            void main() {
                float h = pow(aSeed.z, 1.8) * 90.0;
                float rad = 5.0 + aSeed.y * 22.0 + h * 0.35;
                float ang = aSeed.x * 6.2831853 + uTime * (2.4 - aSeed.y * 1.2);
                vec3 p = vec3(cos(ang) * rad, h, sin(ang) * rad);
                vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
                vT = aSeed.y;
                gl_PointSize = clamp((0.25 + aSeed.y * 0.9) * uScale / max(1.0, -mv.z), 1.0, 30.0);
                gl_Position = projectionMatrix * mv;
            }`,
        fragmentShader: `
            uniform float uOpacity; varying float vT;
            void main() {
                float d = length(gl_PointCoord - 0.5);
                gl_FragColor = vec4(mix(vec3(0.24, 0.2, 0.16), vec3(0.45, 0.42, 0.38), vT), uOpacity * smoothstep(0.5, 0.3, d));
            }`
    });
    const pts2 = new THREE.Points(dg, debris);
    pts2.frustumCulled = false;
    group.add(pts2);
    mats.push(debris);
    group.visible = false;
    return { group, mats };
}

// ---- Sound: a rain bed and wind (the howl rises near the tornado) ----
class WeatherAudio {
    constructor(ctx) {
        this.ctx = ctx;
        const n = ctx.sampleRate * 2, buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
        const src = ctx.createBufferSource();
        src.buffer = buf; src.loop = true; src.start();
        this.out = ctx.createGain();
        this.out.connect(ctx.destination);
        const chain = (type, f, q) => {
            const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q;
            const g = ctx.createGain(); g.gain.value = 0;
            src.connect(flt).connect(g).connect(this.out);
            return { flt, g };
        };
        this.rain = chain('highpass', 900, 0.4);
        this.patter = chain('bandpass', 3800, 0.8);
        this.wind = chain('bandpass', 400, 2.5);
        this.roar = chain('lowpass', 160, 0.7);
        this.src = src;
        this.on = true;
        this.t = 0;
    }

    /**
     * The outdoor warning siren (a tornado warning): a far-off wail that winds up and down as its horn turns, two
     * detuned saws through a low-pass, the town's echo a little behind. Built the first time it's needed.
     */
    _sirenNodes() {
        if (this.sir) return this.sir;
        const ctx = this.ctx, g = ctx.createGain(), lp = ctx.createBiquadFilter(), oscs = [];
        g.gain.value = 0;
        lp.type = 'lowpass'; lp.frequency.value = 1500; lp.Q.value = 0.5;
        for (const [type, mul, amp] of [['sawtooth', 1, 0.5], ['sawtooth', 1.5, 0.25], ['triangle', 1, 0.6]]) {
            const o = ctx.createOscillator(), og = ctx.createGain();
            o.type = type; o.frequency.value = 300 * mul; og.gain.value = amp;
            o.connect(og).connect(lp);
            o.start();
            oscs.push({ o, mul });
        }
        const echo = ctx.createDelay(1.5), eg = ctx.createGain();
        echo.delayTime.value = 0.7; eg.gain.value = 0.35;
        lp.connect(g); lp.connect(echo).connect(eg).connect(g);
        g.connect(this.out);
        this.sir = { g, lp, oscs, t: 0 };
        return this.sir;
    }

    update(dt, c, inside, tornadoNear, siren = 0) {
        const t = this.ctx.currentTime;
        this.t += dt;
        const muffle = inside ? 0.3 + 0.6 * (this.open || 0) : 1;      // (open: the car's windows down)
        if (siren > 0 || this.sir) {
            const S = this._sirenNodes();
            S.t += dt;
            // winds up over ~6 s, holds, sags; the turning horn swells it every ~9 s
            const cyc = (S.t % 24) / 24, wind = cyc < 0.25 ? cyc / 0.25 : cyc < 0.8 ? 1 : 1 - (cyc - 0.8) / 0.2;
            const f = 220 + 360 * Math.sqrt(wind), swell = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(S.t * 0.7), 2);
            for (const { o, mul } of S.oscs) o.frequency.setTargetAtTime(f * mul, t, 0.25);
            S.g.gain.setTargetAtTime(siren * 0.05 * swell * (0.3 + 0.7 * wind) * (inside ? 0.5 : 1), t, 0.3);
        }
        const silent = c.rain < 0.01 && c.wind < 0.2 && tornadoNear < 0.01 && !(siren > 0);
        // nothing to hear: off the speakers, so it isn't rendered at all (as engineAudio.js does)
        if (silent && this.on) { this.out.disconnect(); this.on = false; }
        else if (!silent && !this.on) { this.out.connect(this.ctx.destination); this.on = true; }
        if (!this.on) return;
        this.rain.g.gain.setTargetAtTime(c.rain * 0.16 * muffle, t, 0.5);
        this.patter.g.gain.setTargetAtTime(c.rain * 0.05 * muffle, t, 0.5);
        const gust = 0.6 + 0.4 * Math.sin(this.t * 0.7) * Math.sin(this.t * 0.23 + 1);
        this.wind.flt.frequency.setTargetAtTime(300 + gust * 500 + tornadoNear * 300, t, 0.3);
        this.wind.g.gain.setTargetAtTime(Math.max(0, c.wind - 0.2) * 0.12 * gust * muffle + tornadoNear * 0.25, t, 0.4);
        this.roar.g.gain.setTargetAtTime(tornadoNear * 0.9, t, 0.4);
    }
}

export class WeatherSystem {
    /** @param {{ scene: THREE.Scene, lowSpec?: boolean }} o */
    constructor({ scene, lowSpec = false }) {
        this.scene = scene;
        this.kind = 'clear';
        this.intensity = 0;
        this.state = { kind: 'clear', intensity: 0, seed: 1, at: 0 };
        this.cur = weatherMix('clear', 0);
        this.target = weatherMix('clear', 0);
        this.flash = 0;
        this.tornadoNow = null;      // { x, z, fade } while one is down
        this._nextBolt = 6;
        this._grey = new THREE.Color();
        this._white = new THREE.Color(0.82, 0.85, 0.9);
        this._snowy = new THREE.Color();
        this.rain = buildRain(lowSpec ? 2500 : 7000);
        this.snow = buildSnow(lowSpec ? 2500 : 6000);
        this.rain.visible = this.snow.visible = false;
        scene.add(this.rain, this.snow);
        const f = buildFunnel();
        this.funnel = f.group;
        this.funnelMats = f.mats;
        scene.add(this.funnel);
        this.audio = null;
        this.wetness = new Wetness();   // the ground (wetGround.js)
        this.siren = 0;              // 0..1: the town's tornado siren (game.html, while a tornado warning is on)
    }

    /** The server's weather message (or a local one): blends over to it. */
    set(msg) {
        const kind = WEATHER[msg.kind] ? msg.kind : 'clear';
        this.state = { kind, intensity: Math.max(0, Math.min(1, Number(msg.intensity) || 0)), seed: msg.seed | 0, at: Number(msg.at) || Date.now(),
            tornado: kind === 'tornado' && msg.tornado ? msg.tornado : null };
        this.kind = kind;
        this.intensity = this.state.intensity;
        this.target = weatherMix(kind, kind === 'clear' ? 0 : this.state.intensity);
    }

    /**
     * @param {number} dt
     * @param {object} c { camera, now (server-clock ms), fogBase { near, far }, sky (sky dome uniforms), sunLight, hemiLight, ambientLight, fillLight,
     *   cloudLayer, skyClouds, cloudBase, sunGroup, daylight, inside, inCar, groundAt(x, z), audioCtx, pixelScale, onLightning({ x, z, ground, dist }) }
     */
    update(dt, c) {
        const k = Math.min(1, dt / BLEND_TIME * 3);
        for (const key of KEYS) this.cur[key] += (this.target[key] - this.cur[key]) * k;
        const w = this.cur, o = w.overcast, cam = c.camera.position;
        const now = c.now !== undefined ? c.now : Date.now();
        const time = (now % 1e7) / 1000;

        // ---- The sky, fog and light: grey and dim by how overcast it is ----
        this.flash = Math.max(0, this.flash - dt * 4);
        const fl = this.flash;
        const u = c.sky;
        const toGrey = (col, dim, white) => {
            const lum = col.r * 0.3 + col.g * 0.59 + col.b * 0.11;
            this._grey.setRGB(lum * dim, lum * dim, lum * dim);
            if (white > 0) this._grey.lerp(this._snowy.copy(this._white).multiplyScalar(Math.max(lum, 0.05) * 1.1), white);
            col.lerp(this._grey, o);
        };
        if (u && o > 0.001) {
            for (const n of ['uZenithColor', 'uHorizonColor', 'uHazeColor']) toGrey(u[n].value, 0.72, w.white);
            u.uSunDisc.value *= 1 - o;
            u.uSunColor.value.multiplyScalar(1 - o * 0.9);
            u.uStars.value *= 1 - o;
            u.uMoon.value *= 1 - o;
        }
        if (u && fl > 0) for (const n of ['uZenithColor', 'uHorizonColor', 'uHazeColor']) u[n].value.addScalar(fl * 0.5);
        const fog = this.scene.fog;
        if (fog) {
            if (o > 0.001) toGrey(fog.color, 0.8, w.white);
            if (fl > 0) fog.color.addScalar(fl * 0.25);
            if (this.scene.background && this.scene.background.isColor) this.scene.background.copy(fog.color);
            // the distance, from the game's own (c.fogBase), in 10 m steps (culling follows it; underwater overrides it after)
            if (c.fogBase) {
                // (blowing snow is thickest near the ground: up in the air it thins out, else from a plane there's
                // nothing within the fog and the whole screen is white)
                const up = w.white > 0 && c.altitude > 0 ? w.white * Math.min(1, Math.max(0, (c.altitude - 15) / 185)) : 0;
                // (mist at dawn, c.mist: snowCover.js; it lies low)
                const mist = (c.mist || 0) * Math.max(0, 1 - Math.max(0, c.altitude || 0) / 90);
                const k = (w.fog + (Math.max(w.fog, 0.85) - w.fog) * up) * (1 - 0.86 * mist);
                fog.far = Math.max(25, Math.round((c.fogBase.far * k) / 10) * 10);
                fog.near = c.fogBase.near * k;
            }
            for (const m of this.funnelMats) if (m.uniforms.uFogColor) { m.uniforms.uFogColor.value.copy(fog.color); m.uniforms.uFogFar.value = fog.far; }
        }
        if (c.sunLight) c.sunLight.intensity *= 1 - 0.8 * o;
        if (c.fillLight) c.fillLight.intensity *= 1 - 0.6 * o;
        if (c.hemiLight) {
            // Overcast light is the whole sky's diffuse glow: near neutral grey, not the clear sky's blue (which with
            // the sun gone tinted every asphalt road navy). Same brightness, greyed; stronger to make up for the sun.
            if (o > 0.001) {
                toGrey(c.hemiLight.color, 1.08, w.white * 0.5);
                toGrey(c.hemiLight.groundColor, 1.0, w.white);
            }
            c.hemiLight.intensity = c.hemiLight.intensity * (1 + 0.55 * o * (c.daylight !== undefined ? c.daylight : 1)) + fl * 2.5;
        }
        if (c.ambientLight) c.ambientLight.intensity += fl * 1.2;
        if (c.sunGroup && o > 0.55) c.sunGroup.visible = false;
        if (c.cloudLayer) {
            const cu = c.cloudLayer.material.uniforms;
            cu.uShadeColor.value.multiplyScalar(1 - 0.5 * o + fl);
            cu.uLitColor.value.lerp(cu.uShadeColor.value, o * 0.8);
            c.cloudLayer.windSpeed = 4 + w.wind * 26;
        }
        if (c.skyClouds) {
            // the sky's clouds: fair-weather cumulus (c.cloudBase of the sky) closing up to a low, dark overcast, the
            // colours greyed; lightning lights them from inside; they race with the wind
            const su = c.skyClouds.uniforms, base = c.cloudBase !== undefined ? c.cloudBase : 0.3;
            su.uCover.value = base + (1 - base) * Math.min(1, o * 1.08);
            su.uDark.value = Math.min(1, o * o * 1.1);
            if (o > 0.001) {
                toGrey(su.uLit.value, 0.85, w.white);
                toGrey(su.uShade.value, 0.6, w.white);
                su.uSky.value.lerp(this.scene.fog ? this.scene.fog.color : su.uSky.value, o);
            }
            su.uFlash.value = fl;
            this.cloudWind = 4 + w.wind * 26;
        }

        // ---- The ground: wet, puddles filling, drying out after ----
        this.wetness.step(dt, w.rain);
        WET.uWet.value = this.wetness.wet;
        WET.uPuddle.value = this.wetness.puddle;
        WET.uWetRain.value = w.rain;
        WET.uWetTime.value = time % 1000;
        if (u && WET.uWetZenith.value !== u.uZenithColor.value) setSky(u.uZenithColor.value, u.uHorizonColor.value);

        // ---- Rain and snow ----
        const wind = w.wind * 9, wa = 0.6 + (this.state.seed % 628) / 100;
        for (const [mesh, amount, maxOpacity] of [[this.rain, w.rain, 0.55], [this.snow, w.snow, 0.95]]) {
            mesh.visible = amount > 0.01 && !c.inside;
            if (!mesh.visible) continue;
            const U = mesh.material.uniforms;
            U.uCam.value.copy(cam);
            U.uTime.value = time;
            U.uWind.value.set(Math.cos(wa) * wind, Math.sin(wa) * wind);
            U.uOpacity.value = maxOpacity * Math.min(1, amount * 1.3);
            U.uHole.value = c.inCar ? 1.7 : 0;
            if (U.uScale) U.uScale.value = c.pixelScale || 500;
            // fewer drops drawn when it's lighter (the rest of the buffer is skipped)
            const n = mesh.geometry.attributes.aSeed.count;
            mesh.geometry.setDrawRange(0, Math.ceil(n * Math.min(1, 0.15 + amount)) & ~1);
        }

        // ---- Lightning ----
        if (w.lightning > 0.05 && !c.inside) {
            this._nextBolt -= dt * w.lightning;
            if (this._nextBolt <= 0) {
                this._nextBolt = 4 + Math.random() * 12;
                const ground = Math.random() < 0.35, a = Math.random() * Math.PI * 2, d = ground ? 90 + Math.random() * 400 : 300 + Math.random() * 900;
                this.flash = ground ? 0.9 : 0.35 + Math.random() * 0.4;
                if (c.onLightning) c.onLightning({ x: cam.x + Math.cos(a) * d, z: cam.z + Math.sin(a) * d, ground, dist: d });
            }
        }

        // ---- The tornado ----
        let near = 0;
        const T = this.state.tornado;
        if (T) {
            const p = tornadoAt(T, this.state.seed, (now - this.state.at) / 1000);
            const fade = p.fade * this.intensity;
            this.tornadoNow = fade > 0.01 ? { x: p.x, z: p.z, fade } : null;
            this.funnel.visible = !!this.tornadoNow;
            if (this.tornadoNow) {
                this.funnel.position.set(p.x, c.groundAt ? c.groundAt(p.x, p.z) : 0, p.z);
                this.funnel.updateMatrixWorld(true);
                for (const m of this.funnelMats) {
                    m.uniforms.uTime.value = time;
                    m.uniforms.uOpacity.value = fade;
                    if (m.uniforms.uScale) m.uniforms.uScale.value = c.pixelScale || 500;
                }
                const d = Math.hypot(cam.x - p.x, cam.z - p.z);
                near = fade * Math.max(0, 1 - d / TORNADO.HEARD) ** 2;
            }
        } else if (this.tornadoNow || this.funnel.visible) {
            this.tornadoNow = null;
            this.funnel.visible = false;
        }

        if (c.audioCtx && !this.audio) this.audio = new WeatherAudio(c.audioCtx);
        if (this.audio) this.audio.open = c.inCar ? c.openWindow || 0 : 0;
        if (this.audio && this.audio.ctx.state === 'running') this.audio.update(dt, w, !!c.inside || !!c.inCar, near, this.siren);
    }

    /** For debugging. */
    stats() {
        return { kind: this.kind, intensity: this.intensity, now: Object.fromEntries(KEYS.map((k) => [k, +this.cur[k].toFixed(2)])), tornado: this.tornadoNow, wet: +this.wetness.wet.toFixed(2), puddle: +this.wetness.puddle.toFixed(2),
            fogFar: this.scene.fog && this.scene.fog.far };
    }
}
