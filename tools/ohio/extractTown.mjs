/**
 * tools/ohio/extractTown.mjs
 *
 * Cuts one town out of the Ohio region extracts (.cache/ohio/regions/*.osm, extractOhio.mjs) into its own .osm, with
 * the same <bounds> (so the same projection as the rest of the map): every way with a node in the box, its nodes and
 * the tagged nodes in the box. Used to bake a town's traffic / sidewalk graph (buildCityNav.mjs, CITYNAV_OSM).
 *
 *   node tools/ohio/extractTown.mjs <minlat> <minlon> <maxlat> <maxlon> <out.osm>
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [a, b, c, d, OUT] = process.argv.slice(2);
const [minLat, minLon, maxLat, maxLon] = [a, b, c, d].map(Number);
if (!OUT || [minLat, minLon, maxLat, maxLon].some(Number.isNaN)) { console.error('usage: extractTown.mjs minlat minlon maxlat maxlon out.osm'); process.exit(1); }
const inBox = (la, lo) => la >= minLat && la <= maxLat && lo >= minLon && lo <= maxLon;

const DIR = path.join(ROOT, '.cache/ohio/regions');
const nodes = new Map(), ways = new Map();
let bounds = null;
for (const f of fs.readdirSync(DIR).filter((f) => f.endsWith('.osm'))) {
    const s = fs.readFileSync(path.join(DIR, f), 'utf8');
    if (!bounds) bounds = /<bounds[^>]*\/>/.exec(s)[0];
    const local = new Map();
    for (const m of s.matchAll(/<node id="(\d+)" lat="([-\d.]+)" lon="([-\d.]+)"[^>]*?(\/>|>[\s\S]*?<\/node>)/g)) local.set(m[1], [+m[2], +m[3], m[0]]);
    let hit = 0;
    for (const m of s.matchAll(/<way id="(\d+)"[^>]*>[\s\S]*?<\/way>/g)) {
        if (ways.has(m[1])) continue;
        const refs = [...m[0].matchAll(/<nd ref="(\d+)"\/>/g)].map((r) => r[1]);
        if (!refs.some((r) => { const n = local.get(r); return n && inBox(n[0], n[1]); })) continue;
        ways.set(m[1], m[0]);
        for (const r of refs) if (local.has(r)) nodes.set(r, local.get(r)[2]);
        hit++;
    }
    for (const [id, [la, lo, xml]] of local) if (inBox(la, lo) && xml.includes('<tag')) nodes.set(id, xml);
    if (hit) console.log(f, hit, 'ways');
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `<?xml version="1.0" encoding="UTF-8"?>\n<osm version="0.6" generator="kajsim extractTown">\n  ${bounds}\n${[...nodes.values()].map((n) => '  ' + n).join('\n')}\n${[...ways.values()].map((w) => '  ' + w).join('\n')}\n</osm>\n`);
console.log(`wrote ${OUT}: ${nodes.size} nodes, ${ways.size} ways`);
