// Brentwood Estates (the spawn neighbourhood: Bentwood Ln, Burrwood / Brookwood / Briarwood Dr, S Mercer Rd, Scott Hamilton Dr).
// Newer vinyl-sided houses with attached two-car garages, read off Street View (white, tan, grey-blue, greige; dark shingles).
// Seeded per OSM id so each house keeps its look. Run: node tools/addBrentwoodLooks.mjs
import fs from 'fs';
const file = new URL('../js/game/data/buildingLooks.json', import.meta.url);
const looks = JSON.parse(fs.readFileSync(file, 'utf8'));
const houses = JSON.parse(fs.readFileSync(new URL('../js/game/data/buildings.json', import.meta.url), 'utf8'));
// weights from Street View on Bentwood Ln and Google Earth 3D over Brookwood / Briarwood: mostly white and light grey vinyl, charcoal shingles
const SCHEMES = [
    { w: 42, wc: '#ecebe6', trim: '#f6f5f1', rc: '#2c2f34' },   // white vinyl
    { w: 22, wc: '#d4d6d6', trim: '#f2f3f4', rc: '#2c2f34' },   // light grey
    { w: 12, wc: '#cdb58f', trim: '#efe6d0', rc: '#33322f' },   // tan
    { w: 10, wc: '#c3b49a', trim: '#ece4d2', rc: '#3a3835' },   // greige
    { w: 10, wc: '#6f7f95', trim: '#e9ecef', rc: '#26282c' },   // grey-blue
    { w: 8, wc: '#4f5d72', trim: '#e6e9ec', rc: '#24262a' },    // slate blue (351 / 404 Bentwood)
    { w: 8, wc: '#ecebe6', trim: '#f6f5f1', rc: '#5a5d61' },    // white with a light grey roof (1468 Brookwood)
    { w: 7, wc: '#d8cfa4', trim: '#f0ead2', rc: '#33322f' }     // pale yellow
];
const pick = (r) => { let t = r() * SCHEMES.reduce((a, s) => a + s.w, 0); for (const s of SCHEMES) if ((t -= s.w) < 0) return s; return SCHEMES[0]; };
const rng = (seed) => { let a = seed >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
let n = 0;
for (const [id, b] of Object.entries(houses)) {
    const p = b.p; let cx = 0, cz = 0;
    for (let i = 0; i < p.length; i += 2) { cx += p[i]; cz += p[i + 1]; }
    cx /= p.length / 2; cz /= p.length / 2;
    if (!(cx > -265 && cx < -40 && cz > -140 && cz < 200) || b.bt !== 'house') continue;
    const r = rng(parseInt(id.slice(-8), 10));
    const { w, ...sc } = pick(r);
    // Bentwood Ln has the two-storey houses; Brookwood / Briarwood / Burrwood are mostly ranches with a front-gable garage
    const onBentwood = b.fp && b.fp[0] < -210;
    const two = r() < (onBentwood ? 0.7 : 0.25);
    looks[id] = {
        ...looks[id], ...sc, style: 'siding',
        fl: two ? 2 : 1, h: two ? 7.6 : 5.4,
        roof: 'gabled', garage: r() < 0.88 ? 2 : 1, garageSide: r() < 0.5 ? 'L' : 'R',
        garageColor: sc.trim, doorColor: r() < 0.5 ? '#2f4a38' : '#3a2a22'
    };
    n++;
}
// ---- read off Google Maps satellite (Feb 2026 imagery, house numbers on): which side the drive and garage are on, which
// houses are the tall deep two-storey ones. Garage side is a world direction; the modelled front puts the garage on the wing
// that projects towards the street. Colours stay seeded (no Street View on these three drives).
const SAT = {
    // Burrwood Dr, north side (fronts face south)          // Burrwood Dr, south side (fronts face north)
    '190032896': { garageAt: 'E' }, '190032932': { garageAt: 'E' },        '190032944': { garageAt: 'E' }, '190032935': { garageAt: 'W', fl: 2 },
    '190032909': { garageAt: 'E', fl: 2 }, '190032904': { garageAt: 'E' }, '190032907': { garageAt: 'E' }, '190032943': { garageAt: 'E' },
    '190032924': { garageAt: 'E' },                                        '190032939': { garageAt: 'W' },
    // Brookwood Dr, north side                              // Brookwood Dr, south side
    '190032900': { garageAt: 'E', fl: 2 }, '190032940': { garageAt: 'E' }, '190032949': { garageAt: 'E' }, '190032897': { garageAt: 'E', fl: 2 },
    '190032919': { garageAt: 'E', fl: 2 }, '190032933': { garageAt: 'E', fl: 2, door: 0, grow: 1.1, own: true }, '190032934': { garageAt: 'W' }, '190032902': { garageAt: 'E', fl: 2 },
    '190032918': { garageAt: 'E' },                                        '190032929': { garageAt: 'W' },
    // Briarwood Dr, north side
    '190032920': { garageAt: 'E', fl: 2 }, '190032947': { garageAt: 'E' }, '190032922': { garageAt: 'E', fl: 2 }, '190032945': { garageAt: 'E' }, '1317471937': { garageAt: 'E' },
    // Bentwood Ln: two-storey colonials both sides
    // west side (Street View May 2025): garages on the south end of every front; colours as seen
    '190032948': { fl: 2, garageAt: 'S' }, '190032910': { fl: 2, garageAt: 'S' }, '190032937': { fl: 2, garageAt: 'S' },
    '190032951': { fl: 2, garageAt: 'S', wc: '#cdb58f', trim: '#efe6d0' }, '190032913': { fl: 2, garageAt: 'S', wc: '#ecebe6', trim: '#f6f5f1' }, '190032938': { fl: 2, garageAt: 'S', wc: '#4f5d72', trim: '#e6e9ec' },
    '1317471939': { fl: 2, garageAt: 'S', wc: '#cdb58f', trim: '#efe6d0' }, '1317471940': { fl: 2, garageAt: 'S', wc: '#cdb58f', trim: '#efe6d0' },
    // east side corner houses
    '190032893': { fl: 2 }, '190032898': { fl: 1, garageAt: 'S', wc: '#ecebe6', trim: '#f6f5f1' }, '190032895': { fl: 2, garageAt: 'N', wc: '#cdb58f', trim: '#efe6d0' }, '190032930': { fl: 2 }
};
for (const [id, v] of Object.entries(SAT)) {
    if (!looks[id]) continue;
    const fl = v.fl || 1;
    Object.assign(looks[id], v, { fl, h: fl === 2 ? 9.6 : 6.2, garage: 2 });   // the data height includes the roof: ~6 m of wall + the pitch
    if (v.garageAt) delete looks[id].garageSide;
}
// ---- the garage where the house's own driveway meets it (OSM service=driveway ways in streetMap.json, class 8): the
// driveway with an end within 6 m of the footprint, kept as its line from that end out to the street. realBuildings puts
// the garage door on the street front where that line passes closest, centred on it.
const map = JSON.parse(fs.readFileSync(new URL('../js/game/data/streetMap.json', import.meta.url), 'utf8'));
const driveways = map.roads.filter((r) => r.c === 8).flatMap((r) => {
    const fwd = r.p.slice(), back = [];
    for (let i = r.p.length - 2; i >= 0; i -= 2) back.push(r.p[i], r.p[i + 1]);
    return [fwd, back];   // each way from either end
});
const segD = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l)); return Math.hypot(px - ax - t * dx, pz - az - t * dz); };
let drives = 0;
for (const [id, b] of Object.entries(houses)) {
    if (!looks[id] || !looks[id].garage || looks[id].style !== 'siding') continue;
    const p = b.p; let best = null, bd = 6;
    for (const line of driveways) for (let i = 0; i < p.length; i += 2) {
        const j = (i + 2) % p.length, d = segD(line[0], line[1], p[i], p[i + 1], p[j], p[j + 1]);
        if (d < bd) { bd = d; best = line.map((v) => Math.round(v * 10) / 10); }
    }
    if (!best) continue;
    looks[id].drive = best;
    delete looks[id].garageSide; delete looks[id].garageAt;
    drives++;
}
console.log(drives, 'garages placed on their driveways');
fs.writeFileSync(file, JSON.stringify(looks, null, 1) + '\n');
console.log(n, 'Brentwood houses,', Object.keys(looks).length, 'looks');
