#!/usr/bin/env node
/**
 * Puts Bowling Green's previous 4 m fine level back into js/game/data/terrain.bin after a buildTerrain.mjs run, so
 * extending the coarse level over Toledo leaves BG's ground exactly as it was (a fresh bake of the fine level came out
 * up to ~3.5 m different in places: the committed one is from an older bake).
 *
 *   node tools/toledo/keepBgFineTerrain.mjs <old terrain.bin>    (then node tools/buildBridges.mjs)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Terrain, encodeTerrain, TERRAIN_DATUM } from '../../js/game/terrain.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILE = path.join(ROOT, 'js/game/data/terrain.bin');
const oldT = Terrain.decode(fs.readFileSync(process.argv[2]));
const newT = Terrain.decode(fs.readFileSync(FILE));
const toMetres = (L) => ({ x0: L.x0, z0: L.z0, cell: L.cell, nx: L.nx, nz: L.nz, heights: Float32Array.from(L.h, (v) => v + TERRAIN_DATUM) });
const coarse = toMetres(newT.levels[0]);
const fine = toMetres(oldT.levels[oldT.levels.length - 1]);
const meta = Object.assign({}, newT.meta || {}, { fineFrom: 'previous terrain.bin (kept as it was)' });
fs.writeFileSync(FILE, encodeTerrain([coarse, fine], meta));
console.log(`coarse ${coarse.nx} x ${coarse.nz} (new), fine ${fine.nx} x ${fine.nz} at ${fine.x0},${fine.z0} (kept); re-run tools/buildBridges.mjs`);
