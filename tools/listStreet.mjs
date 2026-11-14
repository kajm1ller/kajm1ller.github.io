// Lists the buildings along a stretch of street, by side and by distance along it, to match against Street View.
// node tools/listStreet.mjs <minX> <maxX> <streetZ> [maxDist]
import fs from 'fs';
const B = JSON.parse(fs.readFileSync(new URL('../js/game/data/buildings.json', import.meta.url), 'utf8'));
const L = JSON.parse(fs.readFileSync(new URL('../js/game/data/buildingLooks.json', import.meta.url), 'utf8'));
const [x0, x1, sz, md = 70] = process.argv.slice(2).map(Number);
const rows = [];
for (const [id, b] of Object.entries(B)) {
    const p = b.p; let cx = 0, cz = 0, mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
    for (let i = 0; i < p.length; i += 2) { cx += p[i]; cz += p[i + 1]; mnx = Math.min(mnx, p[i]); mxx = Math.max(mxx, p[i]); mnz = Math.min(mnz, p[i + 1]); mxz = Math.max(mxz, p[i + 1]); }
    cx /= p.length / 2; cz /= p.length / 2;
    if (cx < x0 || cx > x1 || Math.abs(cz - sz) > md) continue;
    rows.push({ side: cz < sz ? 'N' : 'S', id, x: Math.round(mnx) + '..' + Math.round(mxx), z: Math.round(mnz) + '..' + Math.round(mxz), cx, bt: b.bt || '', nm: b.nm || '', biz: b.shop || b.amenity || b.office || '', h: b.h || '', fl: b.fl || '', look: L[id] ? 'L' : '' });
}
for (const s of ['N', 'S']) {
    console.log('--- ' + s + ' side');
    for (const r of rows.filter((r) => r.side === s).sort((a, b) => a.cx - b.cx)) console.log([r.id, 'x', r.x, 'z', r.z, r.bt, r.nm, r.biz, 'h' + r.h, 'fl' + r.fl, r.look].join(' '));
}
