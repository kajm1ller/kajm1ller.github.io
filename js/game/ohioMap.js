/**
 * js/game/ohioMap.js
 *
 * The Maps app's map of all of Ohio (and the minimap): the same drawing as cityMap.js (CityMap), over the tiled data
 * tools/buildOhioMap.mjs bakes into /ohiomap. It draws from one of three levels by zoom, fetching only the tiles in
 * view (kept in a small cache):
 *   - state   (scale < REGION_SCALE): ohiomap/state.json, the whole state: highways, lakes, Lake Erie, the state line
 *   - region  (< STREET_SCALE): 32 km tiles: + secondary / tertiary roads, rivers, rail, parks, woods
 *   - street  (above): 4 km tiles: every street with its name
 * It's drawn once into a bigger north-up picture, slid as you move and turned as you turn (see draw).
 * Every level writes the place names (cities at any zoom, towns, villages, then suburbs and hamlets closer in).
 *
 *   const map = new OhioMap(); await map.init();     // (rejects without /ohiomap: use CityMap then)
 *   map.draw(ctx, w, h, view, opts)                  // as CityMap.draw: view { x, z, scale px/m, rot }, opts { labels, pois, player, zones, theme }
 *   map.streetNear(x, z, radius)                     // '' until that street tile has arrived
 *   map.onTile = () => redraw()                      // a tile it asked for has arrived
 */

const ROAD_WIDTH = [16, 14, 12, 10, 9, 8, 7, 6, 4];                   // metres, by class
const MIN_SCALE = [0, 0, 0, 0.004, 0.018, 0.04, 0.06, 0.1, 0.16];     // px per metre where a class appears
const LABEL_SCALE = [0.012, 0.012, 0.012, 0.02, 0.05, 0.08, 0.11, 0.2, 9];
export const REGION_SCALE = 0.0025, STREET_SCALE = 0.05;
// place kinds (buildOhioMap.mjs PLACE_RANK): city, town, village, suburb, hamlet, neighbourhood, locality
const PLACE_SCALE = [0, 0.0011, 0.0045, 0.02, 0.03, 0.08, 0.15];
const PLACE_FONT = [15, 13, 12, 11, 11, 10, 10];
const CACHE = { r: 24, s: 60 };

const THEMES = {
    map: {
        bg: '#e9e4d6', water: '#9fc3e6', park: '#c6dfb0', wood: '#d2e3bf', rail: '#8a8a8a', state: '#9a7fb0',
        casing: '#b9b3a2', road: ['#f2a65a', '#f2b45a', '#f6c96e', '#fbe08a', '#ffffff', '#ffffff', '#ffffff', '#f7f7f7', '#efeee9'],
        text: '#2b2b2b', halo: 'rgba(255,255,255,0.9)', place: '#1d1d1d'
    },
    mini: {
        bg: '#1e232b', water: '#2c4a6b', park: '#27402c', wood: '#243629', rail: '#555a63', state: '#6d5a80',
        casing: '#0e1116', road: ['#c98a45', '#c98a45', '#bfa060', '#b7b79a', '#9aa0aa', '#8f96a1', '#838a95', '#767d88', '#5d636d'],
        text: '#f2f2f2', halo: 'rgba(14,17,22,0.85)', place: '#ffffff'
    }
};

function bboxOf(p, pad = 0) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
        if (p[i] < x0) x0 = p[i];
        if (p[i] > x1) x1 = p[i];
        if (p[i + 1] < z0) z0 = p[i + 1];
        if (p[i + 1] > z1) z1 = p[i + 1];
    }
    return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 + pad };
}

/** A tile (or the state file) ready to draw: every way with its culling circle. */
function prepare(d) {
    const areas = (list) => (list || []).map((rings) => ({ rings, ...bboxOf(rings[0], 5) }));
    const lines = (list) => (list || []).map((p) => ({ p, ...bboxOf(p, 10) }));
    return {
        roads: (d.roads || []).map((r) => ({ n: r.n, c: r.c, p: r.p, ...bboxOf(r.p, 20) })),
        labels: d.labels || [],
        water: areas(d.water), parks: areas(d.parks), woods: areas(d.woods),
        rivers: lines(d.rivers), rails: lines(d.rails),
        state: d.state || null, places: d.places || null
    };
}

export class OhioMap {
    constructor(baseUrl = '/ohiomap/') {
        this.baseUrl = baseUrl;
        this.index = null;
        this.stateChunk = null;
        this.tiles = { r: new Map(), s: new Map() };   // key -> { chunk | null (loading), used }
        this.onTile = null;
        this._stamp = 0;
        this._boxes = [];
        this._version = 0;           // bumped when a tile arrives (the cached pictures are redrawn)
        this._bases = new Map();     // cached north-up pictures, by size and theme
    }

    async init() {
        const [index, state] = await Promise.all([
            fetch(this.baseUrl + 'index.json').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }),
            fetch(this.baseUrl + 'state.json').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
        ]);
        this.index = index;
        this.have = { r: new Set(index.region), s: new Set(index.street) };
        this.size = { r: index.regionSize, s: index.streetSize };
        this.bounds = index.bounds;
        this.stateChunk = prepare(state);
        return this;
    }

    /** The tile, fetching it if it's not here (null until it arrives; undefined where there's no tile). */
    _tile(level, key) {
        if (!this.have[level].has(key)) return undefined;
        const cache = this.tiles[level];
        let t = cache.get(key);
        if (!t) {
            t = { chunk: null, used: 0 };
            cache.set(key, t);
            fetch(`${this.baseUrl}${level}/${key}.json`).then((r) => r.json()).then((d) => {
                t.chunk = prepare(d);
                this._version++;
                if (this.onTile) this.onTile();
            }).catch(() => { cache.delete(key); });
            // the cache holds the most recently used few
            if (cache.size > CACHE[level]) {
                let oldK = null, oldU = Infinity;
                for (const [k, v] of cache) if (v.chunk && v.used < oldU) { oldU = v.used; oldK = k; }
                if (oldK !== null) cache.delete(oldK);
            }
        }
        t.used = this._stamp;
        return t.chunk;
    }

    /** Tiles of a level covering a circle. { chunks, missing } */
    _cover(level, x, z, reach) {
        const s = this.size[level], chunks = [];
        let missing = false;
        for (let cx = Math.floor((x - reach) / s); cx <= Math.floor((x + reach) / s); cx++) {
            for (let cz = Math.floor((z - reach) / s); cz <= Math.floor((z + reach) / s); cz++) {
                const c = this._tile(level, cx + '_' + cz);
                if (c) chunks.push(c); else if (c === null) missing = true;
            }
        }
        return { chunks, missing };
    }

    /** Street name nearest (x, z) within radius, from the street tiles there ('' while they load). */
    streetNear(x, z, radius = 25) {
        if (!this.index) return '';
        this._stamp++;
        let best = '', bd = radius;
        for (const ch of this._cover('s', x, z, radius).chunks) {
            for (const r of ch.roads) {
                if (!r.n || Math.abs(r.cx - x) > r.r + radius || Math.abs(r.cz - z) > r.r + radius) continue;
                const p = r.p;
                for (let i = 2; i < p.length; i += 2) {
                    const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az;
                    const l2 = dx * dx + dz * dz || 1;
                    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
                    const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
                    if (d < bd) { bd = d; best = r.n; }
                }
            }
        }
        return best;
    }

    draw(ctx, w, h, view, opts = {}) {
        this._stamp++;
        const theme = opts.theme || 'map', s = view.scale;
        // Drawn north-up, once, into a picture bigger than the view, which is slid (and for the minimap turned) under it as
        // you move: drawing tens of thousands of streets and woods several times a second stuttered the game, and in Firefox
        // took a quarter of its time. (Turned maps with names are drawn as they are: the names have to stay upright.)
        const turn = view.rot || 0;
        if ((!turn || opts.labels === false) && typeof document !== 'undefined') {
            const D = Math.ceil(Math.hypot(w, h)) + 240;
            const BW = turn ? D : Math.ceil(w * 1.6), BH = turn ? D : Math.ceil(h * 1.6), key = BW + 'x' + BH + theme + (opts.labels === false ? '-' : '');
            let B = this._bases.get(key);
            const ox = B ? (view.x - B.x) * s : 0, oz = B ? (view.z - B.z) * s : 0;
            const ok = B && B.scale === s && B.version === this._version && (turn ? Math.hypot(ox, oz) < 118 : Math.abs(ox) < (BW - w) / 2 && Math.abs(oz) < (BH - h) / 2);
            if (!ok) {
                if (!B) {
                    const canvas = document.createElement('canvas');
                    canvas.width = BW; canvas.height = BH;
                    B = { canvas };
                    if (this._bases.size > 3) this._bases.clear();
                    this._bases.set(key, B);
                }
                Object.assign(B, { x: view.x, z: view.z, scale: s, version: this._version });
                this._drawBase(B.canvas.getContext('2d'), BW, BH, { x: view.x, z: view.z, scale: s, rot: 0 }, opts);
                // (tiles it asked for while drawing bump the version when they arrive: it's drawn again then)
            }
            if (turn) {
                ctx.save();
                ctx.translate(w / 2, h / 2);
                ctx.rotate(-turn);
                ctx.drawImage(B.canvas, (B.x - view.x) * s - BW / 2, (B.z - view.z) * s - BH / 2);
                ctx.restore();
            } else ctx.drawImage(B.canvas, Math.round(w / 2 - BW / 2 + (B.x - view.x) * s), Math.round(h / 2 - BH / 2 + (B.z - view.z) * s));
        } else this._drawBase(ctx, w, h, view, opts);
        this._drawOverlay(ctx, w, h, view, opts);
    }

    /** Everything but what moves (you, pins, police zones). */
    _drawBase(ctx, w, h, view, opts) {
        const T = THEMES[opts.theme || 'map'];
        const s = view.scale;
        const cosR = Math.cos(view.rot || 0), sinR = Math.sin(view.rot || 0);
        const m00 = cosR, m01 = sinR, m10 = -sinR, m11 = cosR;
        const X = (x, z) => w / 2 + ((x - view.x) * m00 + (z - view.z) * m01) * s;
        const Y = (x, z) => h / 2 + ((x - view.x) * m10 + (z - view.z) * m11) * s;
        const reach = Math.hypot(w, h) / 2 / s;
        
        ctx.save();
        ctx.fillStyle = T.bg;
        ctx.fillRect(0, 0, w, h);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        if (!this.stateChunk) { ctx.restore(); return; }

        // which level, and its tiles in view (the state map under them while some are still coming)
        const level = s >= STREET_SCALE ? 's' : s >= REGION_SCALE ? 'r' : null;
        let chunks = [this.stateChunk];
        if (level) {
            const cov = this._cover(level, view.x, view.z, reach);
            chunks = cov.missing || !cov.chunks.length ? [this.stateChunk, ...cov.chunks] : cov.chunks;
        }
        const inView = (b) => Math.abs(b.cx - view.x) < reach + b.r && Math.abs(b.cz - view.z) < reach + b.r;

        // areas: woods, parks, water (water even-odd, so islands stay land; woods and parks have no holes worth the
        // cost: even-odd over Ohio's ~0.5 M wood outline points took a second and a half)
        const fillAreas = (key, color, rule = 'nonzero') => {
            ctx.fillStyle = color;
            ctx.beginPath();
            let any = false;
            for (const ch of chunks) for (const a of ch[key]) {
                if (!inView(a) || a.r * 2 * s < 3) continue;
                for (const p of a.rings) {
                    ctx.moveTo(X(p[0], p[1]), Y(p[0], p[1]));
                    for (let i = 2; i < p.length; i += 2) ctx.lineTo(X(p[i], p[i + 1]), Y(p[i], p[i + 1]));
                    ctx.closePath();
                }
                any = true;
            }
            if (any) ctx.fill(rule);
        };
        fillAreas('woods', T.wood);
        fillAreas('parks', T.park);
        fillAreas('water', T.water, 'evenodd');
        const strokeLines = (key, color, width, dash) => {
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            if (dash) ctx.setLineDash(dash);
            ctx.beginPath();
            for (const ch of chunks) for (const l of ch[key]) if (inView(l)) pathLine(ctx, l.p, X, Y, view, reach);
            ctx.stroke();
            if (dash) ctx.setLineDash([]);
        };
        strokeLines('rivers', T.water, Math.max(1.2, 5 * s));
        strokeLines('rails', T.rail, Math.max(1, 3 * s), [6, 4]);

        // roads: per class, all the casings and then all the fills (one path each: tens of thousands of streets)
        const byClass = [[], [], [], [], [], [], [], [], []];
        for (const ch of chunks) for (const r of ch.roads) if (s >= MIN_SCALE[r.c] && inView(r)) byClass[r.c].push(r);
        for (const pass of [0, 1]) {
            for (let c = 8; c >= 0; c--) {
                const list = byClass[c];
                if (!list.length) continue;
                const wpx = Math.max(c > 5 ? 1 : s < 0.002 && c >= 2 ? 1 : 1.5, ROAD_WIDTH[c] * s);
                ctx.strokeStyle = pass === 0 ? T.casing : T.road[c];
                ctx.lineWidth = pass === 0 ? wpx + (s > 0.15 ? 2 : 1) : wpx;
                ctx.beginPath();
                for (const r of list) pathLine(ctx, r.p, X, Y, view, reach);
                ctx.stroke();
            }
        }
        // the state line
        if (this.stateChunk.state) {
            ctx.strokeStyle = T.state;
            ctx.lineWidth = Math.max(1.5, Math.min(4, 30 * s));
            ctx.setLineDash([10, 5, 2, 5]);
            ctx.beginPath();
            for (const p of this.stateChunk.state) pathLine(ctx, p, X, Y, view, reach);
            ctx.stroke();
            ctx.setLineDash([]);
        }

        const placed = this._boxes;
        placed.length = 0;
        const free = (sx, sy, hw, hh) => {
            if (placed.some((b) => Math.abs(b[0] - sx) < hw + b[2] && Math.abs(b[1] - sy) < hh + b[3])) return false;
            placed.push([sx, sy, hw, hh]);
            return true;
        };
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        // place names first: they win the space
        const places = this.stateChunk.places;
        if (places && opts.labels !== false) {
            for (const P of places) {
                if (s < PLACE_SCALE[P.k]) continue;
                if (P.k === 1 && s < 0.0025 && P.pop && P.pop < 8000) continue;   // (the state view: only the bigger towns)
                const sx = X(P.x, P.z), sy = Y(P.x, P.z);
                if (sx < -40 || sy < -20 || sx > w + 40 || sy > h + 20) continue;
                const px = PLACE_FONT[P.k] + (P.k === 0 && P.pop > 250000 ? 3 : 0);
                const hw = P.n.length * px * 0.3 + 3;
                if (!free(sx, sy, hw, px * 0.7)) continue;
                ctx.font = `${P.k <= 1 ? 800 : P.k === 2 ? 700 : 600} ${px}px system-ui, sans-serif`;
                ctx.lineWidth = 3;
                ctx.strokeStyle = T.halo;
                ctx.strokeText(P.n, sx, sy);
                ctx.fillStyle = T.place;
                ctx.fillText(P.n, sx, sy);
            }
        }
        // street names along the streets
        if (opts.labels !== false) {
            const px = Math.round(Math.max(9, Math.min(14, 8 + s * 14)));
            ctx.font = `600 ${px}px system-ui, sans-serif`;
            ctx.lineWidth = 3;
            for (const ch of chunks) for (const L of ch.labels) {
                if (s < LABEL_SCALE[L.c]) continue;
                if (Math.abs(L.x - view.x) > reach || Math.abs(L.z - view.z) > reach) continue;
                const sx = X(L.x, L.z), sy = Y(L.x, L.z);
                if (sx < 0 || sy < 0 || sx > w || sy > h) continue;
                const half = (L.n.length * px * 0.3) + 4;
                if (!free(sx, sy, half, Math.max(px, half * 0.6))) continue;
                const a = rotatedAngle(L.a, m00, m01, m10, m11);
                ctx.save();
                ctx.translate(sx, sy);
                ctx.rotate(a);
                ctx.strokeStyle = T.halo;
                ctx.strokeText(L.n, 0, 0);
                ctx.fillStyle = T.text;
                ctx.fillText(L.n, 0, 0);
                ctx.restore();
            }
        }

        ctx.restore();
    }

    /** You, pins and police zones, over the map. */
    _drawOverlay(ctx, w, h, view, opts) {
        const T = THEMES[opts.theme || 'map'];
        const s = view.scale;
        const cosR = Math.cos(view.rot || 0), sinR = Math.sin(view.rot || 0);
        const m00 = cosR, m01 = sinR, m10 = -sinR, m11 = cosR;
        const X = (x, z) => w / 2 + ((x - view.x) * m00 + (z - view.z) * m01) * s;
        const Y = (x, z) => h / 2 + ((x - view.x) * m10 + (z - view.z) * m11) * s;

        ctx.save();
        if (opts.zones) {
            for (const zn of opts.zones) {
                const sx = X(zn.x, zn.z), sy = Y(zn.x, zn.z), r = zn.r * s;
                if (sx < -r || sy < -r || sx > w + r || sy > h + r) continue;
                ctx.fillStyle = zn.fill || 'rgba(220, 30, 30, 0.22)';
                ctx.strokeStyle = zn.color || 'rgba(255, 60, 60, 0.9)';
                ctx.lineWidth = 2;
                ctx.setLineDash([6, 5]);
                ctx.beginPath();
                ctx.arc(sx, sy, Math.max(r, 3), 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.setLineDash([]);
            }
        }
        if (opts.pois) {
            ctx.textAlign = 'left';
            ctx.font = '600 12px system-ui, sans-serif';
            for (const p of opts.pois) {
                const sx = X(p.x, p.z), sy = Y(p.x, p.z);
                if (sx < -20 || sy < -20 || sx > w + 20 || sy > h + 20) continue;
                const r = s < 0.01 ? 3 : (p.r || 6);
                ctx.fillStyle = p.color || '#d94a4a';
                ctx.strokeStyle = '#fff';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(sx, sy, r, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                if (p.label && opts.poiLabels !== false && s > 0.03) {
                    ctx.strokeStyle = T.halo;
                    ctx.lineWidth = 3;
                    ctx.strokeText(p.label, sx + r + 4, sy);
                    ctx.fillStyle = T.text;
                    ctx.fillText(p.label, sx + r + 4, sy);
                }
            }
        }
        if (opts.player) {
            const sx = X(opts.player.x, opts.player.z), sy = Y(opts.player.x, opts.player.z);
            const fx = Math.sin(opts.player.yaw), fz = Math.cos(opts.player.yaw);
            const ang = Math.atan2(fx * m10 + fz * m11, fx * m00 + fz * m01);
            ctx.save();
            ctx.translate(sx, sy);
            ctx.rotate(ang + Math.PI / 2);
            ctx.fillStyle = '#2f7cf6';
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(0, -11);
            ctx.lineTo(8, 9);
            ctx.lineTo(0, 4);
            ctx.lineTo(-8, 9);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }
        ctx.restore();
    }
}

function rotatedAngle(a, m00, m01, m10, m11) {
    const dx = Math.cos(a), dz = Math.sin(a);
    let r = Math.atan2(dx * m10 + dz * m11, dx * m00 + dz * m01);
    if (r > Math.PI / 2) r -= Math.PI;
    if (r < -Math.PI / 2) r += Math.PI;
    return r;
}

/** Only the pieces near the view: the whole state line, dashed at street scale, is 100,000 dashes (Firefox draws them all). */
function pathLine(ctx, p, X, Y, view, reach) {
    const x0 = view.x - reach - 30, x1 = view.x + reach + 30, z0 = view.z - reach - 30, z1 = view.z + reach + 30;
    let on = false;
    for (let i = 2; i < p.length; i += 2) {
        const ax = p[i - 2], az = p[i - 1], bx = p[i], bz = p[i + 1];
        if ((ax < x0 && bx < x0) || (ax > x1 && bx > x1) || (az < z0 && bz < z0) || (az > z1 && bz > z1)) { on = false; continue; }
        if (!on) ctx.moveTo(X(ax, az), Y(ax, az));
        ctx.lineTo(X(bx, bz), Y(bx, bz));
        on = true;
    }
}
