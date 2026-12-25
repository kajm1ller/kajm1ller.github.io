/**
 * js/game/townNav.js
 *
 * What people walk on, sit on and go in and out of in every other town (mapohio/nav, tools/ohio/buildOhioNav.mjs), added
 * onto the city's nav (cityNav.js `append`) a 1600 m tile at a time as you come near. Nothing's taken off again while
 * you're about, since people hold on to node numbers; past MAX_NODES (an hour of driving round Cleveland) it's all let go
 * together, once `clear` has sent the people home.
 */
export const TOWN_NAV = Object.freeze({ RADIUS: 700, EVERY: 0.5, MAX_NODES: 600000 });

export class TownNav {
    /** @param {Object} o { nav, baseUrl, onGrown(): after a tile's added, clear(): everyone who holds a node number is to go } */
    constructor({ nav, baseUrl = '/mapohio/nav/', onGrown = null, clear = null } = {}) {
        this.nav = nav; this.baseUrl = baseUrl; this.onGrown = onGrown; this.clear = clear;
        this.tile = 1600;
        this.have = new Set();
        this.tiles = new Map();   // key -> 'loading' | 'in'
        this._t = 0;
        this._queue = [];
        this.stats = { tiles: 0, ms: 0, worst: 0, resets: 0 };
    }

    async init() {
        const r = await fetch(this.baseUrl + 'index.json', { cache: 'no-cache' });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const idx = await r.json();
        this.tile = idx.tile;
        this.have = new Set(idx.tiles);
        return this;
    }

    update(dt, x, z) {
        // (one tile a frame: a dense one is a few ms)
        const next = this._queue.shift();
        if (next) this._add(next.key, next.data);
        if ((this._t -= dt) > 0) return;
        this._t = TOWN_NAV.EVERY;
        const T = this.tile, R = TOWN_NAV.RADIUS;
        for (let a = Math.floor((x - R) / T); a <= Math.floor((x + R) / T); a++) for (let b = Math.floor((z - R) / T); b <= Math.floor((z + R) / T); b++) {
            const key = a + '_' + b;
            if (!this.have.has(key) || this.tiles.has(key)) continue;
            this.tiles.set(key, 'loading');
            fetch(this.baseUrl + key + '.json').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
                .then((data) => { if (this.tiles.has(key)) this._queue.push({ key, data }); })
                .catch((e) => { console.warn('[TownNav]', key, e.message); setTimeout(() => this.tiles.delete(key), 5000); });
        }
    }

    _add(key, data) {
        if (this.nav.nodeCount + data.walk.x.length > TOWN_NAV.MAX_NODES && this.clear) {
            this.clear();
            this.nav.reset();
            this.tiles.clear();
            this._queue.length = 0;
            this.stats.resets++;
            this.stats.tiles = 0;
            return;   // (the tiles round you are asked for again)
        }
        const t0 = performance.now();
        this.nav.append(data);
        this.tiles.set(key, 'in');
        if (this.onGrown) this.onGrown();
        const ms = performance.now() - t0;
        this.stats.tiles++; this.stats.ms += ms; this.stats.worst = Math.max(this.stats.worst, ms);
    }
}
