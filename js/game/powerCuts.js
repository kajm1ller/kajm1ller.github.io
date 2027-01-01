/**
 * js/game/powerCuts.js
 *
 * The power going out: lightning striking close by, or a power pole taken down, and the street lamps round there stutter and
 * go dark for a few minutes, then come back the same way.
 *
 *   const cuts = new PowerCuts([streetLamps, ...]);    cuts.cut(x, z, radius, seconds);   cuts.update(dt)
 *   cuts.onDark = (x, z, r, k) => ...     the buildings' windows (realBuildings.js setDarkened)
 *   cuts.at(x, z) -> 0..1 how much power there is there now (StreetLamps asks it: `power`)
 */
export class PowerCuts {
    constructor(lamps = []) { this.list = []; this.lamps = lamps; for (const l of lamps) l.power = (x, z) => this.at(x, z); }

    /** A stuttering second as it goes (or comes back): t s into it. */
    static stutter(t) { return t > 1.3 ? 0 : t < 0.12 ? 0.25 : t < 0.35 ? 1 : t < 0.43 ? 0 : t < 0.8 ? 0.75 : t < 0.9 ? 0.1 : t < 1.05 ? 0.5 : 0; }

    cut(x, z, r = 200, seconds = 120) {
        for (const c of this.list) if (Math.hypot(c.x - x, c.z - z) < r * 0.5) { c.left = Math.max(c.left, seconds); return c; }
        const c = { x, z, r, t: 0, left: seconds, k: 1 };
        this.list.push(c);
        this._tell();
        return c;
    }
    at(x, z) {
        let k = 1;
        for (const c of this.list) if (c.k < k && (x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r) k = c.k;
        return k;
    }
    update(dt) {
        let changed = false;
        for (let i = this.list.length - 1; i >= 0; i--) {
            const c = this.list[i];
            c.t += dt; c.left -= dt;
            const k = c.left < 1.3 ? 1 - PowerCuts.stutter(1.3 - Math.max(0, c.left)) : PowerCuts.stutter(c.t);
            if (k !== c.k) { c.k = k; changed = true; }
            if (c.left <= 0) { this.list.splice(i, 1); changed = true; }
        }
        if (changed) this._tell();
    }
    _tell() {
        for (const l of this.lamps) l._dirty = true;
        // (the windows: the latest cut's)
        const c = this.list[this.list.length - 1];
        if (this.onDark) { if (c) this.onDark(c.x, c.z, c.r, 1 - c.k); else this.onDark(0, 0, 0, 0); }
    }
}
