/**
 * js/game/carCabin.js
 *
 * The car round you, from the driver's seat: windows that go up and down (and what you hear through them), a windscreen that
 * mists over in the cold and wet, or is frosted in the morning, until the heater's warm enough to clear it from the bottom up,
 * parking sensors, the miles and the temperature on the dash, the relay ticking with the turn signal, the noises the road
 * makes (roadFeel.js), and the engine ticking as it cools once you've switched it off.
 *
 *   const cabin = new CarCabin(scene, () => audioContext);
 *   cabin.update(dt, { v, seat (you're looking out from inside), temp (deg F), rain, snow, light, now (s) })
 *   cabin.windows(v)  toggles the front windows;  v.windowsDown 0..1
 *   cabin.play(name, level)   'joint' 'abs' 'rumble' 'whoosh' 'plane' 'relayOn' 'relayOff' 'sensor' 'reverse' 'crack'
 */
import * as THREE from 'three';
import { warmth } from './coldAir.js';

export const CABIN = { WINDOW_TIME: 2.2, FROST_BELOW: 31, MIST_BELOW: 50, TICK_FOR: 75 };
const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * The windscreen after `dt` s: { mist 0..1, frost 0..1, clear (how far up the glass the heater's cleared, 0..1.3) }.
 * `heat` 0..1 how warm the engine is (0 with it off), `open` the windows.
 */
export function glassStep(g, dt, { temp, rain = 0, heat = 0, running = false, open = 0 }) {
    const damp = clamp((CABIN.MIST_BELOW - temp) / 22) * 0.75 + clamp(rain) * 0.45;
    if (running && (g.mist > 0.01 || g.frost > 0.01)) g.clear = Math.min(1.3, g.clear + dt * (0.008 + 0.055 * heat) * (g.frost > 0.3 ? 0.75 : 1) + dt * open * 0.03);
    else if (!running && g.clear > 0) g.clear = Math.max(0, g.clear - dt / 30);
    const want = running && g.clear > 0.9 ? 0 : Math.min(0.9, damp) * (1 - 0.7 * open);
    g.mist += Math.max(-dt / 7, Math.min(dt / 14, want - g.mist));
    if (running && g.clear >= 1.25) { g.frost = 0; if (g.mist <= 0.02) g.mist = 0; }
    return g;
}

/**
 * What the road puts on the windscreen: a film of salt and dust (`grime` 0..1; quickest behind the slush of a winter road)
 * and the bugs of a summer evening (`bugs` 0..1). Rain and the washers (`washing`) take it off.
 */
export function grimeStep(g, dt, { speed, snow = 0, wet = 0, temp, rain = 0, dry = true, month = 6, dusk = 0.3, washing = false }) {
    const k = Math.min(1, speed / 25);
    g.grime = clamp((g.grime || 0) + dt * k * (snow > 0.15 && temp > 15 ? 1 / 200 : wet > 0.1 && rain < 0.05 ? 1 / 420 : dry ? 1 / 1500 : 0));
    g.bugs = clamp((g.bugs || 0) + (month >= 4 && month <= 9 && temp > 58 && rain < 0.05 && speed > 15 ? dt * (speed - 15) / 15 * dusk / 260 : 0));
    const off = washing ? dt / 1.5 : rain > 0.1 ? dt * rain / 25 : 0;
    g.grime = Math.max(0, g.grime - off); g.bugs = Math.max(0, g.bugs - off * 0.75);
    return g;
}

function glassMaterial() {
    return new THREE.ShaderMaterial({
        name: 'WindscreenMist', transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
        uniforms: { uGrime: { value: 0 }, uBugs: { value: 0 }, uMist: { value: 0 }, uFrost: { value: 0 }, uClear: { value: 0 }, uLight: { value: 1 }, uHalf: { value: new THREE.Vector2(0.7, 0.3) } },
        vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `
            varying vec2 vP; uniform float uMist, uFrost, uClear, uLight, uGrime, uBugs; uniform vec2 uHalf;
            float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
            float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0)), f.x), f.y); }
            void main() {
                vec2 q = vP / uHalf * 0.5 + 0.5;                  // 0..1 across and up the glass
                float wob = (n(vP * 9.0) - 0.5) * 0.16;
                // (the vents blow up the middle of each side: it clears in two humps)
                float up = q.y - 0.16 * abs(sin(q.x * 6.2832)) + wob;
                float left = smoothstep(uClear - 0.16, uClear + 0.03, up);
                float mist = uMist * (0.72 + 0.28 * n(vP * 26.0));
                // frost: feathers of it, thickest at the edges
                float fe = n(vec2(vP.x * 60.0 + n(vP * 14.0) * 9.0, vP.y * 22.0)) * 0.55 + n(vP * 120.0) * 0.45;
                float edge = max(abs(q.x - 0.5), abs(q.y - 0.5)) * 2.0;
                float frost = uFrost * smoothstep(0.75 - 0.5 * uFrost, 1.0, fe * 0.7 + edge * 0.3 + uFrost * 0.35);
                float a = max(mist * 0.58, frost * 0.82) * left;
                // a wet rim where it's melting
                float rim = (uFrost + uMist) * 0.1 * smoothstep(0.1, 0.0, abs(up - uClear));
                // a film of salt and dust, thickest where the wipers don't reach
                float film = uGrime * (0.35 + 0.65 * n(vP * 7.0)) * (0.55 + 0.45 * n(vP * 70.0)) * (0.3 + 0.35 * smoothstep(0.72, 1.0, edge));
                // bugs: a splat here and there, with a streak up the glass from each
                float bug = 0.0;
                if (uBugs > 0.01) {
                    vec2 g = vP / 0.075, c = floor(g), f = fract(g) - 0.5; float w = h(c + 3.0);
                    f -= (vec2(h(c), h(c + 9.0)) - 0.5) * 0.55;
                    float s = 0.07 + 0.1 * h(c + 5.0);
                    bug = step(w, uBugs * 0.42) * max(smoothstep(s, s * 0.45, length(f) * (0.75 + 0.5 * n(f * 26.0 + c))), 0.45 * smoothstep(s * 0.35, 0.0, abs(f.x)) * step(0.0, f.y) * smoothstep(0.34, 0.0, f.y));
                }
                float all = a + rim + film + bug * 0.8;
                if (all < 0.005) discard;
                vec3 tone = mix(vec3(0.72, 0.77, 0.82), vec3(0.93, 0.96, 1.0), frost);
                tone = mix(tone, vec3(0.66, 0.64, 0.6), film / max(all, 0.001)); tone = mix(tone, vec3(0.78, 0.74, 0.5), bug);
                gl_FragColor = vec4(tone * (0.06 + 0.94 * uLight), min(0.88, all));
                #include <colorspace_fragment>
            }`
    });
}

const milesOn = (v) => { const s = Math.sin(((v.plate || 0) + 1) * 12.9898) * 43758.5453, r = s - Math.floor(s); return 6200 + r * r * 168000; };

export class CarCabin {
    constructor(scene, audio) {
        this.scene = scene; this.audio = audio;
        this.mat = glassMaterial();
        this.glass = new THREE.Mesh(new THREE.PlaneGeometry(0.001, 0.001), this.mat);      // (a speck in the scene, so it's compiled at load)
        this.glass.name = 'windscreen_mist'; this.glass.renderOrder = 4;
        scene.add(this.glass);
        this.pane = null;
        this.sensorT = 0; this.gap = Infinity;
        this.hot = null;                  // the car ticking as it cools { v, t, next }
        this.nodes = null;
        this.last = 0;
    }

    windows(v) { v._winWant = (v._winWant || 0) > 0.5 ? 0 : 1; this.play('motor', 0.5); return v._winWant; }

    /** The washers: a squirt, and the wipers over it. */
    wash(v) { if (v._washT > 0.4) return; v._washT = 2.4; this.play('pump', 0.6); }

    _panes(v, dt) {
        const want = v._winWant || 0, k0 = v.windowsDown || 0;
        if (k0 === want) return;
        const k = v.windowsDown = want > k0 ? Math.min(want, k0 + dt / CABIN.WINDOW_TIME) : Math.max(want, k0 - dt / CABIN.WINDOW_TIME);
        for (const name of ['left_window_glass', 'right_window_glass']) {
            const m = v.mesh && v.mesh.getObjectByName(name);
            if (!m) continue;
            // (clear glass: its top edge going down is all there is to see)
            if (!m.userData.shut) m.userData.shut = m.position.clone();
            const h = (m.userData.windowSize && m.userData.windowSize.h) || 0.4;
            m.scale.y = Math.max(0.02, 1 - k);
            m.position.copy(m.userData.shut).addScaledVector(_up.set(0, 1, 0).applyQuaternion(m.quaternion), -h / 2 * k);
            m.updateMatrix();
        }
    }

    update(dt, o) {
        const v = o.v;
        if (v) {
            const heat = warmth(v, o.now), running = v.engineOn !== false;
            if (!v._glass) v._glass = { mist: 0, frost: !running && heat < 0.3 && o.temp < CABIN.FROST_BELOW ? 0.95 : 0, clear: running ? 1.3 : 0 };
            glassStep(v._glass, dt, { temp: o.temp, rain: o.rain, heat: running ? heat : 0, running, open: v.windowsDown || 0 });
            this._panes(v, dt);
            if (v._washT > 0) { v._washT -= dt; if (v._washT < 1.9 && v._washT + dt >= 1.9) this.play('spray', 0.5); }
            grimeStep(v._glass, dt, { speed: Math.abs(v.speed || 0), snow: o.snow, wet: o.wet, temp: o.temp, rain: o.rain, month: o.month, dusk: o.dusk, washing: v._washT > 0 && v._washT < 1.9 });
            if (v._miles === undefined) v._miles = milesOn(v);
            v._miles += Math.abs(v.speed || 0) * dt / 1609.34;
            this.hot = running ? { v, t: 0, next: 1.5, k: heat } : this.hot && this.hot.v === v ? this.hot : null;
        }
        this._onGlass(v, o);
        // ---- the engine cooling: ticks, quick at first ----
        const H = this.hot;
        if (H && (H.v.engineOn === false)) {
            H.t += dt;
            if (H.k < 0.35 || H.t > CABIN.TICK_FOR) this.hot = null;
            else if (H.t > H.next) {
                H.next = H.t + (0.25 + Math.random() * 0.8) * (1 + H.t / 11);
                const d = o.ear ? Math.hypot(H.v.position.x - o.ear.x, H.v.position.z - o.ear.z) : 0;
                if (d < 9) this.play('tick', H.k * (1 - d / 9));
            }
        }
        this._air(v, o);
    }

    _onGlass(v, o) {
        const g = v && v._glass, show = g && o.seat && (g.mist > 0.01 || g.frost > 0.01 || g.grime > 0.02 || g.bugs > 0.01), pane = show && v.mesh ? v.mesh.getObjectByName('windshield') : null;
        if (pane !== this.pane) {
            this.pane = pane;
            if (this.glass.parent) this.glass.parent.remove(this.glass);
            if (pane) {
                pane.add(this.glass);
                this.glass.geometry = pane.geometry;
                this.glass.position.set(0, 0, -0.004);
                this.glass.updateMatrix();
                const s = pane.userData.windowSize;
                if (s) this.mat.uniforms.uHalf.value.set(s.w / 2, s.h / 2);
            }
        }
        this.glass.visible = !!(pane && pane.visible);
        if (!pane) return;
        const U = this.mat.uniforms;
        U.uGrime.value = g.grime || 0; U.uBugs.value = g.bugs || 0; U.uMist.value = g.mist; U.uFrost.value = g.frost; U.uClear.value = g.clear; U.uLight.value = o.light ?? 1;
    }

    /** Sensors: `gap` m to what you're creeping towards (Infinity: nothing), given each step with `beep` s between beeps or null. */
    sensors(dt, beep) {
        this.sensorT -= dt;
        if (beep === null) { this.sensorT = Math.min(this.sensorT, 0); return; }
        if (this.sensorT <= 0) { this.sensorT = Math.max(0.055, beep + 0.05); this.play('sensor', 0.5); }
    }

    /** Wind through the windows, louder than the engine at speed. */
    _air(v, o) {
        const open = v && o.seat !== undefined ? (v.windowsDown || 0) : 0, sp = v ? Math.abs(v.speed || 0) : 0, want = open * Math.min(0.34, Math.pow(sp / 34, 1.6) * 0.34);
        const ctx = this.audio();
        if (!this.nodes) {
            if (want < 0.004 || !ctx || ctx.state !== 'running') return;
            const s = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
            s.buffer = this._noise(ctx); s.loop = true;
            lp.type = 'lowpass'; lp.frequency.value = 500; g.gain.value = 0;
            // (the thudding of air over one open window)
            lfo.frequency.value = 11; lg.gain.value = 0;
            lfo.connect(lg).connect(g.gain);
            s.connect(lp).connect(g).connect(ctx.destination); s.start(); lfo.start();
            this.nodes = { ctx, lp, g, lfo, lg };
        }
        const N = this.nodes, t = N.ctx.currentTime;
        if (want < 0.002 && this.last < 0.002) return;
        this.last = want;
        N.g.gain.setTargetAtTime(want, t, 0.15);
        N.lg.gain.setTargetAtTime(want * 0.55, t, 0.15);
        N.lfo.frequency.setTargetAtTime(7 + sp * 0.28, t, 0.2);
        N.lp.frequency.setTargetAtTime(320 + sp * 42, t, 0.2);
    }

    _noise(ctx) {
        if (this._buf) return this._buf;
        const b = this._buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        return b;
    }

    play(name, level = 1) {
        const ctx = this.audio(), S = SOUNDS[name];
        if (!ctx || ctx.state !== 'running' || !S || level <= 0.01) return;
        const t = ctx.currentTime + 0.004;
        for (const [kind, at, f0, f1, len, gain, q] of S) {
            const g = ctx.createGain(), T = t + at;
            g.gain.setValueAtTime(0.0001, T);
            g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * level), T + Math.min(0.006, len * 0.2));
            if (name === 'sensor' || name === 'reverse') g.gain.setValueAtTime(gain * level, T + len * 0.85);
            g.gain.exponentialRampToValueAtTime(0.0001, T + len);
            let src;
            if (kind === 'n') {
                src = ctx.createBufferSource(); src.buffer = this._noise(ctx);
                const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q || 1;
                f.frequency.setValueAtTime(f0, T); f.frequency.exponentialRampToValueAtTime(f1, T + len);
                src.connect(f).connect(g); src.start(T, Math.random() * 1.5);
            } else {
                src = ctx.createOscillator(); src.type = kind;
                src.frequency.setValueAtTime(f0, T); src.frequency.exponentialRampToValueAtTime(f1, T + len);
                src.connect(g); src.start(T);
            }
            g.connect(ctx.destination); src.stop(T + len + 0.02);
        }
    }
}
const _up = new THREE.Vector3();
// [what ('n' noise, or an oscillator), starts s, Hz from, to, lasts s, level, Q]
const SOUNDS = {
    relayOn: [['n', 0, 2600, 1900, 0.018, 0.16, 2], ['triangle', 0, 420, 240, 0.022, 0.05]],
    relayOff: [['n', 0, 1700, 1300, 0.018, 0.13, 2], ['triangle', 0, 300, 180, 0.022, 0.045]],
    stalk: [['n', 0, 1100, 800, 0.03, 0.16, 1.5]],
    sensor: [['sine', 0, 1850, 1850, 0.055, 0.06]],
    reverse: [['square', 0, 1180, 1180, 0.48, 0.035]],
    motor: [['sawtooth', 0, 150, 172, 1.9, 0.022], ['n', 0, 900, 1100, 1.9, 0.03, 1], ['n', 1.95, 300, 160, 0.09, 0.22, 1]],
    joint: [['n', 0, 120, 70, 0.11, 1.1, 1], ['sine', 0, 78, 46, 0.1, 0.34], ['n', 0.085, 120, 70, 0.11, 0.8, 1], ['sine', 0.085, 74, 44, 0.1, 0.26]],
    rumble: [['sawtooth', 0, 88, 84, 0.1, 0.13], ['n', 0, 210, 190, 0.1, 0.5, 2]],
    abs: [['n', 0, 170, 120, 0.045, 0.5, 2], ['square', 0, 62, 55, 0.04, 0.05]],
    whoosh: [['n', 0, 260, 700, 0.28, 0.5, 0.8], ['n', 0.2, 650, 180, 0.75, 0.45, 0.7]],
    plane: [['n', 0, 500, 1500, 0.9, 0.35, 0.6], ['n', 0.05, 3200, 2400, 0.7, 0.14, 0.7]],
    tick: [['sine', 0, 4300, 4100, 0.02, 0.05], ['n', 0, 5200, 4300, 0.01, 0.09, 4]],
    pump: [['sawtooth', 0, 210, 235, 0.55, 0.05], ['n', 0, 700, 800, 0.55, 0.12, 1.2]],
    spray: [['n', 0, 3600, 2600, 0.35, 0.16, 0.7]],
    pothole: [['n', 0, 105, 58, 0.16, 1.5, 0.9], ['sine', 0, 72, 40, 0.15, 0.55], ['n', 0.01, 1500, 700, 0.06, 0.25, 1.2], ['triangle', 0.03, 190, 150, 0.12, 0.06]],
    rattle: [['n', 0, 950, 800, 0.05, 0.3, 4], ['n', 0.06, 1000, 850, 0.05, 0.26, 4], ['n', 0.12, 930, 780, 0.05, 0.22, 4], ['n', 0.18, 980, 800, 0.05, 0.16, 4], ['n', 0.25, 940, 780, 0.05, 0.1, 4]],
    crunch: [['n', 0, 1500, 800, 0.13, 0.45, 0.9], ['n', 0.05, 3600, 2400, 0.09, 0.16, 1]],
    crack: [['n', 0, 1800, 500, 0.12, 0.9, 0.8], ['triangle', 0, 240, 90, 0.1, 0.35]]
};
