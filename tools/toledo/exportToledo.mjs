#!/usr/bin/env node
/**
 * Runs OSM2World on each Toledo region file (.cache/toledo/regions/rRC.osm, from extractToledo.mjs) into
 * .cache/toledo/obj/rRC.obj, one region at a time (each needs up to ~20 GB of heap). Regions already exported
 * are skipped. Next step: node tools/toledo/buildToledoParts.mjs
 *
 *   node tools/toledo/exportToledo.mjs [r21 r31 ...] [--heap=20g]
 */
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { widenOsmFile } from '../usRoadWidths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const O2W = path.join(ROOT, 'newmap2/OSM2World-latest-bin');
const REG = path.join(ROOT, '.cache/toledo/regions');
const OUT = path.join(ROOT, '.cache/toledo/obj');
const heapArg = process.argv.find((a) => a.startsWith('--heap='));
const heap = heapArg ? heapArg.slice(7) : '20g';
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
fs.mkdirSync(OUT, { recursive: true });

const regions = fs.readdirSync(REG).filter((f) => f.endsWith('.osm')).map((f) => f.slice(0, -4))
    .filter((r) => !only.length || only.includes(r))
    // small first: problems show up early
    .sort((a, b) => fs.statSync(path.join(REG, a + '.osm')).size - fs.statSync(path.join(REG, b + '.osm')).size);

for (const r of regions) {
    const obj = path.join(OUT, r + '.obj');
    const done = path.join(OUT, r + '.done');
    if (fs.existsSync(done)) { console.log(r, 'already exported'); continue; }
    const t0 = Date.now();
    console.log(`${r}: exporting...`);
    widenOsmFile(path.join(REG, r + '.osm'));   // (US road widths; idempotent)
    const res = spawnSync('java', [`-Xmx${heap}`,
        '--add-exports', 'java.base/java.lang=ALL-UNNAMED', '--add-exports', 'java.desktop/sun.awt=ALL-UNNAMED', '--add-exports', 'java.desktop/sun.java2d=ALL-UNNAMED',
        '-jar', 'OSM2World.jar', 'convert',
        '--config=standard.properties', `--config=${path.join(ROOT, 'tools/toledo/toledo.properties')}`,
        '-i', path.join(REG, r + '.osm'), '-o', obj], { cwd: O2W, encoding: 'utf8', maxBuffer: 1 << 30 });
    const logText = (res.stdout || '') + (res.stderr || '');
    fs.writeFileSync(path.join(OUT, r + '.log'), logText);
    if (res.status !== 0 || !fs.existsSync(obj)) { console.error(`${r}: OSM2World failed (exit ${res.status}), see ${r}.log`); process.exitCode = 1; continue; }
    fs.writeFileSync(done, new Date().toISOString());
    console.log(`${r}: ${(fs.statSync(obj).size / 1e6).toFixed(0)} MB in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
}
