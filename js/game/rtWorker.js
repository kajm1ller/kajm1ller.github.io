/**
 * js/game/rtWorker.js: builds the rays' tree (rtBvh.js) off the main thread, for rtScene.js. It keeps a copy of each
 * piece of geometry it has been sent, so moving on only sends which ones are near.
 */
import { buildBvh, gatherTriangles } from './rtBvh.js';

const geoms = new Map();
/** Padded out to whole rows of a WIDTH-texel wide RGBA texture. */
const rows = (a, width) => { const n = Math.max(1, Math.ceil(a.length / 4 / width)) * width * 4; if (a.length === n) return a; const b = new Float32Array(n); b.set(a); return b; };

self.onmessage = ({ data }) => {
    if (data.type === 'geom') { geoms.set(data.id, data); return; }
    if (data.type === 'drop') { for (const id of data.ids) geoms.delete(id); return; }
    const t0 = performance.now();
    const src = gatherTriangles(geoms, data.items, data.trees, data.focus, data.radius);
    const { nodes, tris, count, depth } = buildBvh(src);
    const n = rows(nodes, data.width), t = rows(tris, data.width);
    self.postMessage({ nodes: n, tris: t, count, depth, focus: data.focus, radius: data.radius, ms: performance.now() - t0 }, [n.buffer, t.buffer]);
};
