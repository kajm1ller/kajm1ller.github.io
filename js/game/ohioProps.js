/**
 * js/game/ohioProps.js
 *
 * Street lamps, power lines, traffic signals and signs (ohioSigns.js) out in Ohio (outside Bowling Green, whose own are loaded whole), from
 * mapohio/props/<bx>_<bz>.json (tools/ohio/buildOhioProps.mjs, 32 km blocks). It keeps one more StreetLamps (no real
 * lights: the glow and the pools on the ground, so the scene's light count never changes), one more PowerLines and an
 * OhioSignals, and hands them what's within RADIUS of the player whose ground is here (terrain tiles), again each time
 * the player has gone REFRESH m (or the ground under skipped things arrives). Knocked poles stand again then.
 *
 *   const props = new OhioProps({ lamps, power, signals, terrain, ground, spatialGrid, onSets }); await props.init();
 *   props.update(x, z)   // each frame (cheap); refills in the background
 */
const RADIUS = 2600, REFRESH = 900, RETRY_MS = 6000;

/** The items of blocks `bs` within r of (x, z) whose ground is ready: { lamps data, power data, signals }. */
export function gatherProps(bs, x, z, r, ready = () => true) {
    const r2 = r * r, X = x * 10, Z = z * 10, R2 = r2 * 100;
    let skipped = 0;
    const near = (a, b) => { if ((a - X) * (a - X) + (b - Z) * (b - Z) >= R2) return false; if (ready(a / 10, b / 10)) return true; skipped++; return false; };
    const lamps = { mapLamps: [], lamps: [] }, power = { poles: [], spans: [] }, signals = [], signs = [], names = [], nameSigns = [];
    const nameIdx = new Map();
    for (const b of bs) {
        for (let i = 0; i + 3 < (b.signs || []).length; i += 4) if (near(b.signs[i], b.signs[i + 1])) signs.push(b.signs[i], b.signs[i + 1], b.signs[i + 2], b.signs[i + 3]);
        // name posts: [x, z, n, (name, angle) * n], the names re-indexed into one list
        const ns = b.nameSigns || [];
        for (let i = 0; i + 2 < ns.length; i += 3 + ns[i + 2] * 2) {
            if (!near(ns[i], ns[i + 1])) continue;
            nameSigns.push(ns[i], ns[i + 1], ns[i + 2]);
            for (let k = 0; k < ns[i + 2]; k++) {
                const nm = b.names[ns[i + 3 + k * 2]];
                let j = nameIdx.get(nm);
                if (j === undefined) { j = names.length; names.push(nm); nameIdx.set(nm, j); }
                nameSigns.push(j, ns[i + 4 + k * 2]);
            }
        }
        for (let i = 0; i + 2 < b.mapLamps.length; i += 3) if (near(b.mapLamps[i], b.mapLamps[i + 2])) lamps.mapLamps.push(b.mapLamps[i], b.mapLamps[i + 1], b.mapLamps[i + 2]);
        for (let i = 0; i + 2 < b.lamps.length; i += 3) if (near(b.lamps[i], b.lamps[i + 1])) lamps.lamps.push(b.lamps[i], b.lamps[i + 1], b.lamps[i + 2]);
        for (let i = 0; i + 5 < b.signals.length; i += 6) if (near(b.signals[i], b.signals[i + 1])) for (let k = 0; k < 6; k++) signals.push(b.signals[i + k]);
        // poles re-indexed; a span only with both its poles
        const map = new Int32Array(b.poles.length / 3).fill(-1);
        for (let i = 0; i < map.length; i++) {
            const px = b.poles[i * 3], pz = b.poles[i * 3 + 1];
            if ((px - X) * (px - X) + (pz - Z) * (pz - Z) >= R2) continue;
            if (!ready(px / 10, pz / 10)) { skipped++; continue; }
            map[i] = power.poles.length / 3;
            power.poles.push(px, pz, b.poles[i * 3 + 2]);
        }
        for (let s = 0; s + 2 < b.spans.length; s += 3) {
            const a = map[b.spans[s]], c = map[b.spans[s + 1]];
            if (a >= 0 && c >= 0) power.spans.push(a, c, b.spans[s + 2]);
        }
    }
    return { lamps, power, signals, signs, names, nameSigns, skipped };
}

export class OhioProps {
    constructor({ lamps, power, signals, signs = null, terrain, ground, spatialGrid = null, onSets = null, baseUrl = '/mapohio/props/', townsUrl = '/js/game/data/towns/index.json' }) {
        Object.assign(this, { lamps, power, signals, signs, terrain, ground, spatialGrid, onSets, baseUrl, townsUrl });
        this._townSignals = [];   // the modelled towns' signals OSM lacks (tools/ohio/towns/), as one more block
        this.have = new Set();
        this.block = 32000;
        this._cache = new Map();     // block key -> Promise<data | null>
        this._at = null;             // where it last filled
        this._busy = false;
        this._retryAt = 0;
        this.stats = { lamps: 0, poles: 0, signals: 0, signs: 0, nameSigns: 0, skipped: 0, fills: 0 };
    }

    async init() {
        try {
            const r = await fetch(this.baseUrl + 'index.json', { cache: 'no-cache' });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const idx = await r.json();
            this.block = idx.block || this.block;
            for (const k of Object.keys(idx.blocks)) this.have.add(k);
        } catch (e) {
            console.info('[OhioProps] none:', e.message);
        }
        try {
            const r = await fetch(this.townsUrl, { cache: 'no-cache' });
            if (r.ok) for (const t of (await r.json()).towns || []) if (t.signals) this._townSignals.push(...t.signals);
        } catch (e) { /* (no towns) */ }
        return this;
    }

    _get(key) {
        if (!this.have.has(key)) return Promise.resolve(null);
        let p = this._cache.get(key);
        if (!p) {
            p = fetch(this.baseUrl + key + '.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
            this._cache.set(key, p);
            if (this._cache.size > 9) this._cache.delete(this._cache.keys().next().value);
        }
        return p;
    }

    update(x, z) {
        if (this._busy || (!this.have.size && !this._townSignals.length)) return;
        const moved = !this._at || Math.hypot(x - this._at.x, z - this._at.z) > REFRESH;
        const retry = this._at && this.stats.skipped > 0 && performance.now() > this._retryAt;
        if (moved || retry) this._fill(x, z);
    }

    async _fill(x, z) {
        this._busy = true;
        try {
            const B = this.block, keys = [];
            for (let bx = Math.floor((x - RADIUS) / B); bx <= Math.floor((x + RADIUS) / B); bx++) {
                for (let bz = Math.floor((z - RADIUS) / B); bz <= Math.floor((z + RADIUS) / B); bz++) keys.push(bx + '_' + bz);
            }
            const bs = (await Promise.all(keys.map((k) => this._get(k)))).filter(Boolean);
            if (this._townSignals.length) bs.push({ mapLamps: [], lamps: [], poles: [], spans: [], signals: this._townSignals });
            const T = this.terrain;
            const g = gatherProps(bs, x, z, RADIUS, T && T.groundReadyAt ? (px, pz) => T.groundReadyAt(px, pz) : undefined);
            const old = [this.lamps.knock, this.power.poles];
            this.lamps.setData(g.lamps, this.spatialGrid);
            this.lamps.setGround(this.ground, this.spatialGrid);
            this.power.setData(g.power, this.spatialGrid);
            this.power.poles.isPower = true;
            this.power.setGround(this.ground, this.spatialGrid);
            this.signals.setData(g.signals, this.ground);
            if (this.signs) this.signs.setData(g.signs, g.names, g.nameSigns, this.ground, { x, z });
            if (this.onSets) this.onSets(old, [this.lamps.knock, this.power.poles]);
            this._at = { x, z };
            this._retryAt = performance.now() + RETRY_MS;
            Object.assign(this.stats, { lamps: this.lamps.count, poles: this.power.n, signals: this.signals.count, skipped: g.skipped, fills: this.stats.fills + 1,
                signs: this.signs ? this.signs.count : 0, nameSigns: this.signs ? this.signs.nameCount : 0 });
        } catch (e) {
            console.warn('[OhioProps]', e);
        } finally {
            this._busy = false;
        }
    }
}
