#!/usr/bin/env node
/**
 * tools/ohio/buildTurbines.mjs
 *
 * Bakes what stands up out of Ohio's skyline, for js/game/landmarks.js, from Geofabrik's Ohio .osm.pbf: every wind turbine
 * (power=generator + generator:source=wind, or man_made=wind_turbine) and the tall radio masts and towers.
 *
 *   node --max-old-space-size=12000 tools/ohio/buildTurbines.mjs  ->  js/game/data/skyline.json
 *   { turbines: [x, z, hub, rotor, ...] (m), masts: [x, z, height, ...] (m) }
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scanPbf } from '../toledo/pbf.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PBF = path.join(ROOT, '.cache/toledo/geofabrik/ohio-latest.osm.pbf');
const OUT = path.join(ROOT, 'js/game/data/skyline.json');
// (as mapLoader.js latLonToWorld)
const LAT0 = 41.36928, LON0 = -83.62857, R = 6378137, D = Math.PI / 180;
const at = (la, lo) => [Math.round((lo - LON0) * D * R * Math.cos(LAT0 * D)), Math.round(-(la - LAT0) * D * R)];
const metres = (s) => { const m = /^([\d.]+)\s*('|ft|feet)?/.exec(s || ''); return m ? parseFloat(m[1]) * (m[2] ? 0.3048 : 1) : 0; };

const turbines = [], masts = [];
scanPbf(fs.readFileSync(PBF), {
    node(id, la, lo, t) {
        if (!t) return;
        if ((t.power === 'generator' && t['generator:source'] === 'wind') || t.man_made === 'wind_turbine') {
            // (small ones, a school's or a farm's, are tagged with their output in kW)
            const kw = /([\d.]+)\s*kW/i.exec(t['generator:output:electricity'] || ''), small = kw && parseFloat(kw[1]) < 400 || /vertical/.test(t['generator:type'] || '');
            const rotor = metres(t['rotor:diameter']) || (small ? 10 : 90), h = metres(t['height:hub']) || (small ? 24 : 80);
            turbines.push(...at(la, lo), Math.round(h), Math.round(rotor));
        } else if (t.man_made === 'communications_tower' || ((t.man_made === 'mast' || t.man_made === 'tower') && (t['tower:type'] === 'communication' || (t['tower:type'] === undefined && metres(t.height) > 30)))) {
            // (not floodlights, flagpoles or sirens, which are masts too)
            masts.push(...at(la, lo), Math.round(metres(t.height)) || 0);
        }
    }
});
fs.writeFileSync(OUT, JSON.stringify({ turbines, masts }));
console.log(`${turbines.length / 4} turbines, ${masts.length / 3} masts -> ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
const near = []; for (let i = 0; i < turbines.length; i += 4) if (Math.hypot(turbines[i], turbines[i + 1]) < 14000) near.push(turbines.slice(i, i + 4)); console.log('near BG', JSON.stringify(near));
