/**
 * js/game/snowCover.js
 *
 * Snow that stays: it settles while it falls (grass and roofs first, roads thinner and slushy), lies as long as it's
 * freezing, and melts when it isn't. Meltwater and rain left on the road freeze over on a cold night (black ice: patches
 * where the puddles were). Also the mist that fills low ground at dawn after a clear, still night.
 * The materials read WET.uSnow / uIce (wetGround.js, grass.js, vegetation.js, realBuildings.js).
 *
 *   const snow = new SnowCover();  snow.step(dt, falling, tempF, rain, wet);  snow.cover, snow.ice
 *   SnowCover.lying(h)     what's on the ground already at game hour h (forecast.js)
 *   dawnMist(h)            0..1 at game hour h
 */
import { weatherAt, tempAt } from './forecast.js';

const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const SNOW = { SETTLE: 75, FREEZE: 32, ROAD: 0.72 };      // s of a full blizzard to cover everything; deg F; how much of it stays on a road

/** The cover after `dt` s (a game hour is 60 s). */
export function snowStep(cover, dt, falling, f, rain = 0) {
    if (falling > 0.03 && f < SNOW.FREEZE + 5) cover += dt * falling / SNOW.SETTLE;
    const thaw = f > SNOW.FREEZE ? (0.35 + (f - SNOW.FREEZE) / 9) / 170 : 1 / 2600;
    cover -= dt * ((falling > 0.03 ? thaw * 0.2 : thaw) + rain / 70);
    return clamp(cover);
}

export class SnowCover {
    constructor() { this.cover = 0; this.ice = 0; }
    step(dt, falling, f, rain = 0, wet = 0) {
        this.cover = snowStep(this.cover, dt, falling, f, rain);
        const want = f <= SNOW.FREEZE ? clamp(Math.max(wet * 1.6, this.cover > 0.12 ? 0.75 : 0) * clamp((SNOW.FREEZE + 1 - f) / 5)) * (rain > 0.05 || falling > 0.3 ? 0.4 : 1) : 0;
        this.ice += Math.max(-dt / 40, Math.min(dt / 50, want - this.ice));
        return this;
    }
    static lying(h, back = 48) {
        let c = 0;
        for (let t = Math.floor(h) - back; t < h; t++) {
            const w = weatherAt(t);
            c = snowStep(c, 60, w.kind === 'blizzard' ? w.intensity : 0, tempAt(t), w.kind === 'rain' ? 0.6 * w.intensity : w.kind === 'thunderstorm' ? w.intensity : 0);
        }
        return c;
    }
}

const chance = (d) => { const s = Math.sin(d * 127.1 + 31.7) * 43758.5453; return s - Math.floor(s); };
/** Mist over the low ground: some mornings, if the night was clear and still; gone by nine. */
export function dawnMist(h) {
    const hod = ((h % 24) + 24) % 24;
    if (hod < 4 || hod > 9.2) return 0;
    const day = Math.floor(h / 24), luck = chance(day);
    if (luck > 0.5) return 0;
    for (let t = 1; t <= 4; t++) { const k = weatherAt(h - t).kind; if (k !== 'clear' && k !== 'clouds') return 0; }
    const up = clamp((hod - 4) / 1.6), off = clamp((9.2 - hod) / 2);
    return (0.55 + 0.45 * (1 - luck * 2)) * up * up * (3 - 2 * up) * off;
}
