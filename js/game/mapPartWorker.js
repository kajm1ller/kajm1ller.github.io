// js/game/mapPartWorker.js - one of AnothermapoLoader's workers: fetches a /mapfinal part and parses it off the page.
// The baked binary (server.js, .cache/mapfinal-bin) is tried first; without it (a plain static host, or a cache made
// with other options) the OBJ text is parsed here. Message in: { id, objUrl, binUrl, opts, reload }; out: { id, part,
// bin } with the part's arrays transferred, or { id, error }.
import { parseMapPart, decodeMapPart, partBuffers } from './mapPartParse.js';
import { loadTerrain } from './terrain.js';

// the ground (terrain.js), loaded the first time a part has to be parsed from text here
let terrainP = null, terrainFor = '';
async function terrainOf(opts) {
    if (!opts.terrainUrl) return null;
    const key = opts.terrainUrl + '|' + (opts.exaggeration || 1) + '|' + (opts.pl || '');
    if (!terrainP || terrainFor !== key) {
        terrainFor = key;
        terrainP = loadTerrain(opts.terrainUrl, { exaggeration: opts.exaggeration || 1, pl: opts.pl || null });
    }
    const t = await terrainP;
    // the rest of Ohio's ground in tiles (terrain.js attachTiles), for parts out there: attached the first time a part
    // brings the tiles' URL (not only with the first part this worker ever parsed: it could come before the page had
    // them, and every part out in Ohio was then draped with no ground under it, ~30 m off)
    if (opts.tileUrl && !t._tileFetch && !t._tileAttach) t._tileAttach = t.attachTileUrl(opts.tileUrl, 8).catch(() => null);
    if (t._tileAttach) await t._tileAttach;
    return t;
}

self.onmessage = async (e) => {
    const { id, objUrl, binUrl, opts, reload } = e.data;
    const init = reload ? { cache: 'reload' } : undefined;
    try {
        let part = null, bin = false;
        if (binUrl) {
            try {
                const r = await fetch(binUrl, init);
                if (r.ok) part = decodeMapPart(await r.arrayBuffer(), opts);
            } catch (err) { /* no cache here: the OBJ below */ }
            bin = !!part;
        }
        if (!part) {
            const r = await fetch(objUrl, init);
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const terrain = await terrainOf(opts);
            // (a streamed part says where it is: its ground's tiles first; never draped on ground that isn't here)
            if (terrain && opts.tileArea && terrain.ensureTiles) {
                await terrain.ensureTiles(...opts.tileArea);
                const [x0, z0, x1, z1] = opts.tileArea;
                for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [(x0 + x1) / 2, (z0 + z1) / 2]]) {
                    if (!terrain.groundReadyAt(x, z)) throw new Error(`no ground yet at ${Math.round(x)},${Math.round(z)}`);
                }
            }
            part = parseMapPart(await r.text(), { ...opts, terrain });
        }
        self.postMessage({ id, part, bin }, bin ? [part.blocks.buffer] : partBuffers(part));
    } catch (err) {
        self.postMessage({ id, error: String(err && err.message || err) });
    }
};
