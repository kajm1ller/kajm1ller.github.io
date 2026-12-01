#!/usr/bin/env node
/**
 * tools/ohio/bakeOhio.mjs
 *
 * Bakes the rest of Ohio's map into /mapohio, region by region (.cache/ohio/regions/oNNN.osm from extractOhio.mjs),
 * nearest Bowling Green first:
 *   1. OSM2World (two at a time, HEAP each; one that runs out of memory is tried again alone with BIG_HEAP)
 *   2. tools/toledo/buildToledoParts.mjs --obj=.cache/ohio/obj --delete-raw --no-index <region> (one at a time: they
 *      share mapohio/materials.mtl), which deletes the export once its parts are written (exports are ~3x the parts)
 *   3. every INDEX_EVERY regions and at the end, the cell index (--index-only), so the game sees Ohio fill in as it bakes
 * Resumable: .cache/ohio/obj/<region>.done (exported) and .parts (parts written). Progress: .cache/ohio/bake.log.
 *
 *   node tools/ohio/bakeOhio.mjs [--parallel=2] [--heap=10g]
 */
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { widenOsmFile } from '../usRoadWidths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const O2W = path.join(ROOT, 'newmap2/OSM2World-latest-bin');
const REG = path.join(ROOT, '.cache/ohio/regions');
const OBJ = path.join(ROOT, '.cache/ohio/obj');
const LOG = path.join(ROOT, '.cache/ohio/bake.log');
const ARG = (k, d) => { const a = process.argv.find((s) => s.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const PARALLEL = +ARG('parallel', 2), HEAP = ARG('heap', '10g'), BIG_HEAP = '24g', INDEX_EVERY = 10;
fs.mkdirSync(OBJ, { recursive: true });

const t0 = Date.now();
const log = (s) => { const line = `[${new Date().toISOString().slice(11, 19)} +${((Date.now() - t0) / 60000).toFixed(1)}m] ${s}`; console.log(line); fs.appendFileSync(LOG, line + '\n'); };
const run = (cmd, args, opts = {}) => new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd: opts.cwd || ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; if (out.length > 2e6) out = out.slice(-1e6); });
    p.stderr.on('data', (d) => { out += d; if (out.length > 2e6) out = out.slice(-1e6); });
    p.on('close', (code) => resolve({ code, out }));
});

const regions = fs.readdirSync(REG).filter((f) => /^o\d+\.osm$/.test(f)).map((f) => f.slice(0, -4)).sort();
const pending = regions.filter((r) => !fs.existsSync(path.join(OBJ, r + '.parts')));
log(`${regions.length} regions, ${pending.length} to bake`);

async function exportRegion(r, heap) {
    widenOsmFile(path.join(REG, r + '.osm'));   // (US road widths; idempotent)
    const res = await run('java', [`-Xmx${heap}`,
        '--add-exports', 'java.base/java.lang=ALL-UNNAMED', '--add-exports', 'java.desktop/sun.awt=ALL-UNNAMED', '--add-exports', 'java.desktop/sun.java2d=ALL-UNNAMED',
        '-jar', 'OSM2World.jar', 'convert', '--config=standard.properties', `--config=${path.join(ROOT, 'tools/toledo/toledo.properties')}`,
        '-i', path.join(REG, r + '.osm'), '-o', path.join(OBJ, r + '.obj')], { cwd: O2W });
    fs.writeFileSync(path.join(OBJ, r + '.log'), res.out.slice(-200000));
    const ok = res.code === 0 && fs.existsSync(path.join(OBJ, r + '.obj'));
    if (ok) fs.writeFileSync(path.join(OBJ, r + '.done'), new Date().toISOString());
    return { ok, oom: /OutOfMemoryError|Java heap space/.test(res.out) };
}

// the parts builder: one at a time, fed as exports finish
const partsQueue = [];
let partsBusy = false, built = 0, failedParts = [];
async function pumpParts() {
    if (partsBusy) return;
    partsBusy = true;
    while (partsQueue.length) {
        const r = partsQueue.shift();
        const s = Date.now();
        const res = await run('node', ['--max-old-space-size=16000', 'tools/toledo/buildToledoParts.mjs', '--obj=.cache/ohio/obj', '--delete-raw', '--no-index', r]);
        if (res.code !== 0 || !fs.existsSync(path.join(OBJ, r + '.parts'))) { failedParts.push(r); log(`${r}: parts FAILED: ${res.out.slice(-400)}`); continue; }
        built++;
        log(`${r}: parts in ${((Date.now() - s) / 1000).toFixed(0)} s (${built + regions.length - pending.length}/${regions.length} regions baked)`);
        if (built % INDEX_EVERY === 0) await run('node', ['tools/toledo/buildToledoParts.mjs', '--index-only']);
    }
    partsBusy = false;
}

const big = [];
let next = 0, exported = 0;
const sizes = new Map(pending.map((r) => [r, fs.statSync(path.join(REG, r + '.osm')).size]));
const totalBytes = [...sizes.values()].reduce((a, b) => a + b, 0);
let doneBytes = 0;
async function exporter() {
    while (next < pending.length) {
        const r = pending[next++];
        if (!fs.existsSync(path.join(OBJ, r + '.done')) || !fs.existsSync(path.join(OBJ, r + '.obj'))) {
            const s = Date.now();
            const res = await exportRegion(r, HEAP);
            if (!res.ok) { log(`${r}: OSM2World ${res.oom ? 'out of memory' : 'failed'}; again alone later`); big.push(r); continue; }
            doneBytes += sizes.get(r);
            exported++;
            const rate = doneBytes / (Date.now() - t0);
            log(`${r}: exported in ${((Date.now() - s) / 60000).toFixed(1)} min (${(sizes.get(r) / 1e6).toFixed(0)} MB osm); ETA ${((totalBytes - doneBytes) / rate / 60000).toFixed(0)} min`);
        }
        partsQueue.push(r);
        pumpParts();
    }
}
await Promise.all(Array.from({ length: PARALLEL }, exporter));
for (const r of big) {
    const res = await exportRegion(r, BIG_HEAP);
    if (!res.ok) { log(`${r}: OSM2World failed again (see .cache/ohio/obj/${r}.log)`); continue; }
    log(`${r}: exported alone with ${BIG_HEAP}`);
    partsQueue.push(r);
    pumpParts();
}
while (partsBusy || partsQueue.length) await new Promise((res) => setTimeout(res, 2000));
await run('node', ['tools/toledo/buildToledoParts.mjs', '--index-only']);
log(`finished: ${built} regions baked this run${failedParts.length ? `, parts failed for ${failedParts.join(' ')}` : ''}`);
