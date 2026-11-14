// js/game/mapPartWorker.js - one of AnothermapoLoader's workers: fetches a /mapfinal part and parses it off the page.
// The baked binary (server.js, .cache/mapfinal-bin) is tried first; without it (a plain static host, or a cache made
// with other options) the OBJ text is parsed here. Message in: { id, objUrl, binUrl, opts, reload }; out: { id, part,
// bin } with the part's arrays transferred, or { id, error }.
import { parseMapPart, decodeMapPart, partBuffers } from './mapPartParse.js';
import { loadTerrain } from './terrain.js';

// the ground (terrain.js), loaded the first time a part has to be parsed from text here
let terrainP = null, terrainFor = '';
function terrainOf(opts) {
    if (!opts.terrainUrl) return null;
    const key = opts.terrainUrl + '|' + (opts.exaggeration || 1) + '|' + (opts.pl || '');
    if (!terrainP || terrainFor !== key) { terrainFor = key; terrainP = loadTerrain(opts.terrainUrl, { exaggeration: opts.exaggeration || 1, pl: opts.pl || null }); }
    return terrainP;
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
            part = parseMapPart(await r.text(), { ...opts, terrain });
        }
        self.postMessage({ id, part, bin }, bin ? [part.blocks.buffer] : partBuffers(part));
    } catch (err) {
        self.postMessage({ id, error: String(err && err.message || err) });
    }
};
