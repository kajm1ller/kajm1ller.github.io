// Buildings along N-S Main St (x = -1829) between two z values, by side, south first. node tools/listMain.mjs <minZ> <maxZ>
import fs from 'fs';
const B = JSON.parse(fs.readFileSync(new URL('../js/game/data/buildings.json', import.meta.url), 'utf8'));
const L = JSON.parse(fs.readFileSync(new URL('../js/game/data/buildingLooks.json', import.meta.url), 'utf8'));
const bars = new Set(JSON.parse(fs.readFileSync(new URL('../js/game/data/bars.json', import.meta.url), 'utf8')).buildings.map((b) => b.id));
const [z0, z1] = process.argv.slice(2).map(Number);
const rows = [];
for (const [id, b] of Object.entries(B)) {
    const p = b.p; let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
    for (let i = 0; i < p.length; i += 2) { mnx = Math.min(mnx, p[i]); mxx = Math.max(mxx, p[i]); mnz = Math.min(mnz, p[i + 1]); mxz = Math.max(mxz, p[i + 1]); }
    const cz = (mnz + mxz) / 2;
    if (cz < z0 || cz > z1) continue;
    const side = mxx < -1829 && mxx > -1850 ? 'W' : mnx > -1829 && mnx < -1810 ? 'E' : null;
    if (!side) continue;
    const lat = (41.37475 + (-625 - cz) / 111200).toFixed(5);
    rows.push({ side, cz, s: [id, 'z', Math.round(mnz) + '..' + Math.round(mxz), '(' + Math.round(mxz - mnz) + ' m) lat', lat, b.nm || '', b.bt || '', L[id] ? 'L:' + ((L[id].sign && (L[id].sign.text || L[id].sign)) || '') : '', bars.has(id) ? 'BAR' : ''].join(' ') });
}
for (const s of ['W', 'E']) { console.log('--- ' + s); for (const r of rows.filter((r) => r.side === s).sort((a, b) => b.cz - a.cz)) console.log(r.s); }
