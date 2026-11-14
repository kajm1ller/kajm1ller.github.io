// Wooster Street businesses (East Wooster from downtown out past the Stroh Center, plus the west-side banks): wall / trim colours and
// shop fronts matched to Street View and the chains' standard buildings. Signs come from the OSM names via signLogos.js.
// Run: node tools/addWoosterLooks.mjs
import fs from 'fs';
const file = new URL('../js/game/data/buildingLooks.json', import.meta.url);
const looks = JSON.parse(fs.readFileSync(file, 'utf8'));
const brick = '#a8503c';
const add = {
    '321550265': { wc: '#e6dcc8', style: 'concrete', trim: '#5c2a86', fl: 1, h: 4.8, roof: 'flat', awning: null, bays: 5 },                  // Taco Bell (stucco, purple band, brick base)
    '333294483': { wc: '#b5503c', style: 'brick', trim: '#e2d6bb', fl: 1, h: 6.2, awning: null, bays: 7 },                                 // CVS
    '182150769': { wc: '#d9d0bc', style: 'concrete', trim: '#d52b1e', fl: 1, h: 4.6, awning: null, bays: 6 },                              // McDonald's
    '189103451': { wc: '#cdb89a', style: 'concrete', trim: '#e2203d', fl: 1, h: 4.4, awning: null, bays: 5 },                              // Wendy's
    '321351658': { wc: '#d5c7a8', style: 'concrete', trim: '#4c7a34', fl: 1, h: 5.6, awning: '#2f3a2a', bays: 6 },                         // Panera
    '190227431': { wc: '#e8c43a', style: 'concrete', trim: '#1a1a1a', fl: 1, h: 3.8, awning: null, bays: 4 },                              // Waffle House
    '190006050': { wc: '#d9d4c8', style: 'concrete', trim: '#e31837', fl: 1, h: 4.2, awning: null, bays: 5 },                              // Speedway
    '190005757': { wc: '#9b3a2a', style: 'brick', trim: '#f2efe6', fl: 1, h: 5.8, roof: 'gabled', rc: '#4a4540', awning: '#9b3a2a', bays: 7 }, // Bob Evans
    '328222674': { wc: '#e9eef2', style: 'concrete', trim: '#1d4ea0', fl: 1, h: 4.4, awning: null, bays: 5 },                              // Meijer Express: white store, blue band (Street View Sep 2025)
    '321351659': { wc: '#e9e6de', style: 'concrete', trim: '#ee0000', fl: 1, h: 4.2, awning: null, bays: 4 },                              // Verizon
    '190005743': { wc: '#c68a52', style: 'brick', trim: '#6a3b1e', fl: 1, h: 4.6, awning: '#e8731c', bays: 6 },                            // Fricker's
    '339619253': { wc: '#d9b98a', style: 'concrete', trim: '#c8201e', fl: 1, h: 4.4, awning: '#1f8a3c', bays: 5 },                         // El Zarape
    '335064143': { wc: '#6a4a34', style: 'siding', trim: '#f2b01e', fl: 1, h: 4.2, awning: '#1b1b1f', bays: 4 },                           // Ziggy's
    '191149888': { wc: brick, style: 'brick', trim: '#e8d44a', fl: 1, h: 3.8, awning: '#a31f2d', bays: 4 },                                 // Quick Stop
    '341099575': { wc: '#a9b2c0', style: 'siding', trim: '#f2f2f0', fl: 2, h: 6.8, roof: 'gabled', rc: '#5b524a', awning: null, bays: 3 },   // law office (converted house)
    '189103434': { wc: '#8a4a3a', style: 'brick', trim: '#f6e0a0', fl: 1, h: 4.4, awning: '#5a1f24', bays: 5 },                            // Pizza Pub 516
    '182444899': { wc: '#c9c4b8', style: 'concrete', trim: '#d12a4a', fl: 1, h: 6.2, awning: null, bays: 5 },                              // TNT Cheer
    '355386653': { wc: '#b8a07a', style: 'siding', trim: '#e9e2d0', fl: 2, h: 6.2, awning: null, bays: 3 },                                // First Insurance Group
    '334691259': { wc: '#8f4a38', style: 'brick', trim: '#e9e2d0', fl: 1, h: 4, awning: '#2a2a2d', bays: 3 },                              // Art Supply Depo
    '334691251': { wc: '#cbb48f', style: 'siding', trim: '#e9e2d0', fl: 2, h: 6.4, awning: null, bays: 3 },                                // Greenbriar
    '182560088': { wc: brick, style: 'brick', trim: '#d9c9a0', fl: 1, h: 4.6, awning: null, bays: 4 },                                      // Municipal Electric
    '182748640': { wc: '#a0583c', style: 'brick', trim: '#e9e2d0', fl: 1, h: 4.6, awning: null, bays: 5 },                                  // Premier Bank
    '192460970': { wc: '#d8d2c0', style: 'concrete', trim: '#7bb83d', fl: 1, h: 5, awning: null, bays: 5 },                                // Huntington
    '182131905': { wc: '#8c4a38', style: 'brick', trim: '#e9e2d0', fl: 1, h: 7, roof: 'gabled', rc: '#4a4a4f', plate: "St. John's Episcopal Church" }
};

// ---- checked building by building in Street View / Google Earth (E Wooster, Market Square to the strip past the tracks) ----
const tan = '#d6c4a0', redBrick = '#9a4a38', white = '#e9e8e2', cream = '#f2efe6';
const checked = {
    // north side, west to east
    '335064084': { wc: '#d8c9a8', style: 'concrete', trim: '#9a5a42', fl: 2, h: 9.4, face: 'S', awning: '#2a2a2d', bays: 9, foundation: '#8a7a66', win: 'arch',
        tower: { at: 0.49, w: 7, h: 2.2, color: '#8f5a40', sign: 'Market Square 215', arch: true },
        // west to east as the place pins and the close-ups show them; channel letters straight on the wall (bare)
        signs: [{ at: 0.065, text: "Jimmy John's", bare: true }, { at: 0.29, text: 'Grub Guys', bare: true }, { at: 0.44, text: 'Milan Laser Hair Removal', bare: true, w: 3.4 },
            { at: 0.54, text: 'Biggby Coffee', bare: true, w: 3.4 }, { at: 0.68, text: "Bric's", bare: true, w: 3 }, { at: 0.79, text: 'homemade ice cream', bare: true, w: 4.4 }, { at: 0.93, text: "Domino's", bare: true }] },
    '362866058': { kind: 'house', grid: 2, wc: redBrick, style: 'brick', trim: cream, fl: 2, h: 8.2, roof: 'gabled', rc: '#3a3b3f', crossGable: true },        // brick Tudor
    '335065304': { kind: 'house', grid: 2, wc: '#e3d48e', style: 'siding', trim: '#f4f1e6', fl: 2, h: 9.8, roof: 'hipped', rc: '#4a4b4e' },                     // yellow Victorian with the porch
    '335065301': { kind: 'house', grid: 2, wc: '#e6d68a', style: 'siding', trim: '#f4f1e6', fl: 2, h: 10.4, roof: 'hipped', rc: '#55524c', chimney: 0.7 },     // Haire Canary, the turreted Queen Anne
    '335065447': { kind: 'house', grid: 2, wc: white, style: 'siding', trim: '#f6f5f1', fl: 2, h: 8.8, roof: 'gabled', rc: '#5a524a' },                         // John Newlove Real Estate
    '335065632': { kind: 'house', grid: 2, wc: '#e4e4e0', style: 'siding', trim: '#f6f5f1', fl: 2, h: 8.8, roof: 'gabled', rc: '#6a6058' },
    '335065630': { kind: 'house', grid: 2, wc: '#a9b3c0', style: 'siding', trim: '#f2f2f0', fl: 2, h: 8.6, roof: 'gabled', rc: '#4a4b4e' },                     // grey-blue, dark shutters
    '334691255': { wc: '#9a5a3c', style: 'brick', trim: '#e9e2d0', fl: 1, h: 4.2, mansard: '#8a7158', awning: null, bays: 4, sign: false,
        signs: [{ at: 0.25, text: "Papa John's" }, { at: 0.72, text: 'Pufftopia Tobacco & Vape', bare: true }] },                                  // brick strip, cedar-shake mansard
    '334691259': { wc: '#a0643f', style: 'brick', trim: '#e9e2d0', fl: 1, h: 4.4, awning: null, bays: 3, sign: false },                                  // plain brick block (OSM's Art Supply Depo has moved out)
    '334691251': { kind: 'house', grid: 2, wc: redBrick, style: 'brick', trim: cream, fl: 2, h: 8.4, roof: 'hipped', rc: '#3a3b3f' },                           // Greenbriar: brick colonial, white portico
    '182560088': { wc: '#a0503a', style: 'brick', trim: '#e9e2d0', fl: 1, h: 4.8, awning: null, bays: 8 },                                              // Municipal Electric, long brick, flags
    // south side, west to east
    '333294483': { wc: '#d3c3a0', style: 'concrete', trim: '#b8402e', fl: 1, h: 6.4, awning: null, bays: 7, tower: { at: 0.5, w: 11, h: 0.9, color: '#a8402e' } },   // CVS: tan EIFS, red brick band
    '341099575': { kind: 'house', grid: 2, wc: redBrick, style: 'brick', trim: cream, fl: 2, h: 8, roof: 'gabled', rc: '#3a3b3f' },                             // law office: brick colonial
    '335064143': { wc: '#3a3d42', style: 'siding', trim: '#c0392b', fl: 1, h: 4.4, rc: '#3a3c40', awning: null, bays: 4 },                              // Ziggy's: charcoal, red fascia, dark metal roof
    '321550265': { tower: null },                                                                                                                       // Taco Bell: the bell stands up over the roofline instead
    '191149888': { wc: '#8a96a2', style: 'siding', trim: '#c0392b', fl: 1, h: 3.8, awning: null, bays: 3 },                                             // Quick Stop: grey-blue siding, red bands
    '191149991': { wc: redBrick, style: 'brick', trim: cream, fl: 1, h: 5.2, roof: 'gabled', rc: '#3a3b3f', awning: { color: '#1f5a3a', bays: [0] }, bays: 2, sign: { text: 'LeGalley Insurance' } },   // white gable, green-roofed bay window
    '355386653': { wc: '#2f3a4e', style: 'siding', trim: '#e9ecef', fl: 2, h: 7.5, awning: null, bays: 3, sign: { text: 'First Insurance Group' } },
    '182444898': { wc: '#8f5a3c', style: 'brick', trim: '#e9e2d0', fl: 2, h: 7.6, mansard: '#5a4232', awning: null, bays: 4, sign: false },   // brick, brown awning over the patio; no wall sign (Street View)
    '362863287': { wc: '#a39d92', style: 'concrete', trim: '#b9b4aa', fl: 2, h: 8.6, roof: 'flat', mansard: null, awning: null, bays: 3, sign: false },   // grey block behind the Dairy Queen
    '333855049': { wc: '#1f4fa8', style: 'brick', trim: '#2f6ad0', fl: 1, h: 3.2, roof: 'flat',                      // Dairy Queen's blue walk-up kiosk; the pole sign faces along the street
        pylons: [{ texts: [{ text: 'GET READY TO PARTY WITH DQ CAKES!', ph: 0.55, bg: '#ffffff', fg: '#1a1a1a', boxColor: '#1a1a1a' }, { text: 'Dairy Queen', ph: 2.5, boxColor: '#1f5fbf' }],
            h: 3.1, w: 2.0, poles: 1, poleColor: '#1a1a1a', x: -1357, z: -604, yaw: Math.PI / 2 }] },
    '191149968': { wc: '#8f5a3c', style: 'brick', trim: '#e9e2d0', fl: 1, h: 4.4, mansard: '#5a4232', awning: null, bays: 3 },
    '623954756': { wc: '#c8b48e', style: 'brick', trim: '#e9e2d0', fl: 2, h: 7.8, awning: null, bays: 3, sign: { text: 'Tropical Smoothie Cafe', kind: 'box', w: 4, h: 1.6, y: 3, at: 0.5, boxColor: '#d9ccb0' } },   // 510: the logo on the stone panel over the door
    '189103434': { wc: '#7d654a', style: 'siding', trim: '#e9e2d0', fl: 1, h: 5.6, roof: 'gabled', rc: '#4a4540', awning: '#e0661c', bays: 3 },        // Pizza Pub 516
    '189103443': { wc: '#d63a30', style: 'siding', trim: '#f2f2f2', fl: 1, h: 4.6, roof: 'hipped', crossGable: true, rc: '#6a6b6e', awning: null, bays: 3,   // red, grey roof, red centre gable
        signs: [{ at: 0.2, text: 'Snag', kind: 'box', w: 3, h: 0.75, y: 3.2, boxColor: '#d63a30' }, { at: 0.8, text: 'Snag', kind: 'box', w: 3, h: 0.75, y: 3.2, boxColor: '#d63a30' }] },   // a box on the roof at each end
    '189103446': { wc: '#8a7a66', style: 'siding', trim: '#d8d2c0', fl: 1, h: 4.8, awning: { color: '#1f1f22', bays: [1] }, bays: 4,
        signs: [{ at: 0.1, text: 'Smoketown' }, { at: 0.33, text: 'Underground Printing' }, { at: 0.58, text: 'Sweetfish' }, { at: 0.82, text: 'Subway' }] },   // east to west (the front faces north)
};

// ---- checked in Street View: the stretch from the Oasis plaza past McDonald's, Wendy's and the Stroh Center to Bob Evans ----
const checked2 = {
    '182150771': { wc: '#d9cbb0', style: 'concrete', trim: '#8a7a66', fl: 1, h: 4.6, awning: null, bays: 6, foundation: '#8f8a80',
        signs: [{ bay: 1, text: 'The Oasis' }, { bay: 3, text: 'College Connection' }] },                                                             // tan EIFS over a grey block base
    '182150769': { wc: '#c9a77a', style: 'brick', trim: '#5a5d61', fl: 1, h: 4.8, awning: '#ffbc0d', bays: 5, model: 'mcdonalds' },                    // McDonald's: hand-built (buildingModels.js, references/mcdonalds*.png)
    '1372798765': { wc: '#8a5a42', style: 'brick', trim: '#c8102e', fl: 1, h: 4.6, awning: null, bays: 3, sign: { text: 'Tim Hortons' } },
    '189103451': { wc: '#4a3a32', style: 'brick', trim: '#e2203d', fl: 1, h: 4.6, awning: null, bays: 4, tower: { at: 0.2, w: 3.2, h: 2.6, color: '#e2203d' } },   // Wendy's: dark brick, red tower
    '321492812': { wc: '#5a5d61', style: 'brick', trim: '#d8d8d8', fl: 1, h: 5.4, awning: null, bays: 3,
        signs: [{ bay: 0, text: "Jersey Mike's" }, { bay: 2, text: 'Wingstop' }] },                                                                     // charcoal brick strip
    '182131905': { kind: 'house', crossGable: false, wc: '#f2f2ee', style: 'siding', trim: '#f2f2ee', fl: 1, h: 8.5, roof: 'gabled', rc: '#55575a', chimney: 0.4, awning: null }, // St John's: white mid-century chapel
    '321351659': { wc: '#f2f2ef', style: 'concrete', trim: '#cd040b', fl: 1, h: 5, awning: null, bays: 4, foundation: '#9a4a38' },                     // Verizon: white box, red stripe, brick base
    '321351658': { wc: '#d9d9d6', style: 'concrete', trim: '#4a4d50', fl: 1, h: 6, awning: null, bays: 6 },                                             // Panera
    '339619253': { wc: '#c9b08a', style: 'concrete', trim: '#8a3a2a', fl: 1, h: 5, mansard: '#9a3a2a', awning: null, bays: 6, foundation: '#8a7f70',
        tower: { at: 0.5, w: 6, h: 1.8, color: '#a8977a' } },                                                                                           // El Zarape: red metal roofs, stone base, gabled centre
    '625150437': { kind: 'civic', wc: '#c2b29a', style: 'concrete', trim: '#4a4d52', fl: 4, h: 14.5, awning: null, bays: 6, plate: 'Home2 Suites' },   // Home2 Suites: four storeys, tan with charcoal bands
    '323361290': { kind: 'civic', wc: '#8c7868', style: 'brick', trim: '#8a8d90', fl: 2, h: 9.5, roof: 'flat', awning: null, face: 'N', bays: 10,   // Falcon Health Center: long brick clinic
        signs: [{ at: 0.27, text: 'Falcon Health Center', kind: 'bare', w: 5.5, h: 1.8, y: 6.9 }, { at: 0.02, text: 'Primary Care Center & Walk-In Urgent Care', kind: 'box', w: 2.4, h: 0.9, y: 3.2, bg: '#1f8a4c', fg: '#ffffff' }] },
    '190005757': { wc: '#9b2a22', style: 'siding', trim: '#f2efe6', fl: 1, h: 6, roof: 'gabled', rc: '#5a5d61', awning: null, bays: 6 }                 // Bob Evans: barn red
};

// ---- West Wooster: the old houses west of Main and the two civic buildings at the corner (Street View, May 2025 / 2019) ----
const H = (wc, extra = {}) => ({ kind: 'house', style: 'siding', trim: '#f4f2ea', fl: 2, h: 11.5, roof: 'hipped', rc: '#4a4b4e', grid: 2, ...extra, wc });   // old houses: 2-over-2 sashes
const west = {
    '371647911': H('#6a4a38', { rc: '#3a3533', roof: 'gabled' }),                         // dark brown
    '371648428': H('#9aa8bc', { h: 11, chimney: 0.7, rc: '#55585c' }),                     // blue-grey Queen Anne, white trim, porch
    '384779169': H('#ecebe4', { roof: 'gabled', h: 9 }),                                    // white, front gable
    '371648429': H('#8a9a88', { trim: '#e9e2d0', h: 9.4 }),                                 // green-grey Victorian, wraparound porch
    '371648430': H('#c7a882', { style: 'brick', trim: '#efe9dc', rc: '#5a524a' }),          // tan brick foursquare
    '468830641': H('#ecebe4', { trim: '#9a4a38' }),                                         // white with the brick neighbour
    '468830643': H('#f0efe8', { h: 9.8 }),                                                  // white foursquare, deep porch
    '192462857': H('#7f93b8', { h: 11.5, chimney: 0.3, trim: '#f4f2ea', rc: '#3a3d44' }),   // the blue Queen Anne with the turret
    '192460843': H('#c9b48e', { roof: 'gabled', h: 8.6, rc: '#4a4540' }),                   // tan craftsman
    '98537673': { kind: 'civic', wc: '#9a4232', style: 'brick', trim: '#c9b48e', fl: 3, h: 13, roof: 'hipped', rc: '#3a3b3f', win: 'arch', awning: null, bays: 4, plate: 'City Building' },   // Romanesque brick, stone arches (police division)
    '322697063': { kind: 'civic', wc: '#ddd2bc', style: 'concrete', trim: '#efe8d6', fl: 2, h: 8.5, awning: null, bays: 6 }                                                                 // limestone deco block, tall glass bays
};
for (const [id, v] of [...Object.entries(add), ...Object.entries(checked), ...Object.entries(checked2), ...Object.entries(west)]) looks[id] = { ...looks[id], ...v };
// chains whose Street View fronts carry channel letters straight on the wall rather than a sign panel
const bareSigns = { '333294483': 'CVS Pharmacy', '321351659': 'Verizon', '321351658': 'Panera Bread', '182150769': "McDonald's", '189103451': "Wendy's",
    '1372798765': 'Tim Hortons', '321550265': 'Taco Bell' };
for (const [id, text] of Object.entries(bareSigns)) looks[id].sign = { text, bare: true };

// Wooster runs east-west: a building north of it fronts south and vice versa (autoFront sometimes picks a side street)
const map = JSON.parse(fs.readFileSync(new URL('../js/game/data/streetMap.json', import.meta.url), 'utf8'));
const woo = map.roads.filter((r) => /Wooster/.test(r.n));
const B = JSON.parse(fs.readFileSync(new URL('../js/game/data/buildings.json', import.meta.url), 'utf8'));
function woosterZ(x) {
    let best = null, bd = Infinity;
    for (const r of woo) for (let i = 0; i + 3 < r.p.length; i += 2) {
        const [x0, z0, x1, z1] = r.p.slice(i, i + 4);
        if (x < Math.min(x0, x1) || x > Math.max(x0, x1) || x0 === x1) continue;
        const z = z0 + ((x - x0) / (x1 - x0)) * (z1 - z0);
        if (Math.abs(z) < bd) { bd = Math.abs(z); best = z; }
    }
    return best;
}
for (const id of [...Object.keys(add), ...Object.keys(checked), ...Object.keys(checked2), ...Object.keys(west)]) {
    if (looks[id].face || !B[id]) continue;
    const p = B[id].p; let cx = 0, cz = 0;
    for (let i = 0; i < p.length; i += 2) { cx += p[i]; cz += p[i + 1]; }
    cx /= p.length / 2; cz /= p.length / 2;
    const wz = woosterZ(cx);
    if (wz !== null && Math.abs(cz - wz) < 90) looks[id].face = cz < wz ? 'S' : 'N';
}
// ---- signs sized to each building, and the pole signs out by the road (Street View, Sep 2025 / May 2025) ----------------
// sign: { kind: 'bare' (channel letters) / 'box' / 'band' / 'blade', w, h (m), y (bottom above ground), at (0..1 of front) }
// pylon: { text / texts, h (pole to the panel's bottom), w, ph (panel), poles }; placed between the building and the road
const SIGNS = {
    '333294483': { sign: { text: 'CVS Pharmacy', kind: 'bare', w: 8, h: 1.3, y: 4.3, at: 0.5 } },                        // the big letters on the tower
    '321550265': { sign: { text: 'Taco Bell', kind: 'bare', w: 1.6, h: 2.0, y: 3.2, at: 0.5 } },   // the bell under its white arch, no wordmark
    '182150769': { sign: { text: "McDonald's", kind: 'bare', w: 3.6, h: 0.7, y: 3.4, at: 0.55 } },
    '1372798765': { sign: { text: 'Tim Hortons', kind: 'bare', w: 3.8, h: 0.8, y: 3.2 } },
    '189103451': { sign: { text: "Wendy's", kind: 'bare', w: 3.6, h: 0.9, y: 3.3, at: 0.35 } },
    '321351659': { sign: { text: 'Verizon', kind: 'bare', w: 3.6, h: 0.8, y: 3.6 } },
    '321351658': { sign: { text: 'Panera Bread', kind: 'bare', w: 4.6, h: 0.8, y: 4.3 } },
    '190227431': { sign: { text: 'Waffle House', kind: 'bare', w: 5.5, h: 1.1, y: 2.6 } },
    '339619253': { sign: { text: 'El Zarape', kind: 'box', w: 4.6, h: 1.3, y: 3.6, at: 0.5 } },
    '190006050': { sign: { text: 'Speedway', kind: 'bare', w: 5, h: 0.9, y: 3.1 } },
    '190005743': { sign: { text: "Fricker's", kind: 'box', w: 5.5, h: 1.4, y: 3.0 } },
    '190005757': { sign: { text: 'Bob Evans', kind: 'bare', w: 4.4, h: 1.0, y: 3.4 } },
    '328222674': { sign: { text: 'Meijer Express', kind: 'bare', w: 5, h: 0.9, y: 3.2 } },
    '335064143': { signs: [{ at: 0.7, text: "Ziggy's", kind: 'bare', w: 1, h: 1.25, y: 1.3 }, { at: 0.92, text: "Ziggy's", kind: 'bare', w: 1, h: 1.25, y: 1.3 }] },   // round badges in the windows
    '191149888': { sign: { text: 'Quick Stop', kind: 'box', w: 3.6, h: 0.8 } },
    '189103434': { sign: { text: 'Pizza Pub 516', kind: 'box', w: 3, h: 0.8 } },
    '182444899': { sign: false },   // TNT Cheer: no wall sign
    '625150437': { sign: { text: 'Home2 Suites', kind: 'bare', w: 6, h: 1.1, y: 11.8 }, plate: false },
    '355386653': { sign: { text: 'First Insurance Group', kind: 'box', w: 3.6, h: 0.7 } },
    '191149991': { sign: { text: 'LeGalley Insurance', kind: 'plaque', w: 1.0, h: 0.6, y: 1.6, at: 0.75 } }
};
const PYLONS = {
    '321550265': [{ texts: [{ text: 'Drive Thru', ph: 0.6, bg: '#3b2a5a', fg: '#ffffff', boxColor: '#3b2a5a' }, { text: 'Taco Bell', ph: 3, boxColor: '#f4f4f4' }], h: 5.5, w: 2.4, poles: 1, poleColor: '#3b2a5a' }],
    '333294483': [{ text: 'CVS Pharmacy', h: 5.5, w: 3.4, ph: 1.6, poles: 1 }],
    '182150769': [{ text: "McDonald's", h: 9, w: 3.2, ph: 3.2, poles: 1, poleColor: '#8a8d90' }],
    '1372798765': [{ text: 'Tim Hortons', h: 6, w: 2.8, ph: 1.4, poles: 1 }],
    '189103451': [{ text: "Wendy's", h: 7, w: 3, ph: 2.4, poles: 1, poleColor: '#4a4a4e' }],
    '321492812': [{ texts: [{ text: "Jersey Mike's", ph: 1.0 }, { text: 'Wingstop', ph: 1.0 }], h: 4.5, w: 2.8, poles: 2 }],
    '321351659': [{ text: 'Verizon', h: 0.6, w: 3, ph: 1.3, poles: 2, poleColor: '#9a9a96' }],                               // a monument sign
    '321351658': [{ text: 'Panera Bread', h: 0.6, w: 3, ph: 1.3, poles: 2, poleColor: '#6a6a66' }],
    '190227431': [{ text: 'Waffle House', h: 8, w: 2.6, ph: 2.6, poles: 1, poleColor: '#55575a' }],
    '339619253': [{ text: 'El Zarape', h: 8, w: 3.2, ph: 2.2, poles: 1 }],
    '190006050': [{ texts: [{ text: 'Speedway', ph: 1.6 }, { text: 'UNLEADED 2.87  DIESEL 3.45', ph: 1.8, bg: '#1a1a1a', fg: '#ff4040', stack: true }], h: 6, w: 3.4, poles: 2, poleColor: '#c8c8c4' }],
    '190005757': [{ text: 'Bob Evans', h: 8, w: 3, ph: 2, poles: 1, poleColor: '#a31f2d' }],
    '190005743': [{ text: "Fricker's", h: 8, w: 3, ph: 2, poles: 1 }],
    '328222674': [{ texts: [{ text: 'Meijer', ph: 1.6 }, { text: 'UNLEADED 2.85', ph: 1.2, bg: '#1a1a1a', fg: '#ff4040' }], h: 6, w: 3.2, poles: 2 }],
    '625150437': [{ text: 'Home2 Suites', h: 0.8, w: 3.2, ph: 1.4, poles: 2, poleColor: '#6a6a66' }],
    '182150771': [{ texts: [{ text: 'The Oasis', ph: 1.0 }, { text: 'College Connection', ph: 0.8 }], h: 4.5, w: 2.6, poles: 1 }],
    '189103434': [{ text: 'Pizza Pub 516', h: 3.5, w: 1.8, ph: 1.0, poles: 1, poleColor: '#e9e2d0' }],
    '335064143': [{ text: "Ziggy's", h: 0.5, w: 2, ph: 1.0, poles: 2 }]
};
// parking in front of the roadside businesses (satellite): out = to the kerb, side = past each end of the front, back = behind
const LOTS = {
    '321550265': { side: 10, back: 8 },          // Taco Bell: lot all round, shared with CVS
    '333294483': { side: 14, back: 10 },         // CVS
    '335064143': { side: 2 },                    // Ziggy's: a strip in front
    '191149888': { side: 4 },                    // Quick Stop
    '182150771': { side: 4 },                    // the Oasis plaza
    '182150769': { side: 12, back: 14 },         // McDonald's: drive-thru all round
    '1372798765': { side: 8, back: 10 },         // Tim Hortons
    '189103451': { side: 10, back: 12 },         // Wendy's
    '321492812': { side: 6 },                    // Jersey Mike's / Wingstop
    '321351659': { side: 8, back: 10 },          // Verizon
    '321351658': { side: 8, back: 10 },          // Panera
    '190227431': { side: 6, back: 8 },           // Waffle House
    '339619253': { side: 12, back: 10 },         // El Zarape
    '190005743': { side: 14, back: 14 },         // Fricker's
    '190005757': { side: 12, back: 14 },         // Bob Evans
    '625150437': { side: 12, back: 20 },         // Home2 Suites
    '189103434': { side: 3, back: 6 },           // Pizza Pub
    '189103443': { side: 3 }                     // Snag
};
for (const [id, v] of Object.entries(LOTS)) {
    if (!looks[id] || !B[id]) continue;
    const p = B[id].p; let cx = 0, mn = 1e9, mx = -1e9;
    for (let i = 0; i < p.length; i += 2) { cx += p[i]; mn = Math.min(mn, p[i + 1]); mx = Math.max(mx, p[i + 1]); }
    cx /= p.length / 2;
    const wz = woosterZ(cx);
    if (wz === null) continue;
    // from the street-side wall to 9 m short of the centreline (the far lane edge + the verge)
    const out = Math.max(6, (mx < wz ? wz - mx : mn - wz) - 9);
    looks[id].lot = { out, ...v };
}
// the gas stations' stores are built by gasStations.js; their pole signs are kept by realBuildings (loose)
for (const [id, v] of Object.entries(SIGNS)) if (looks[id]) Object.assign(looks[id], v);
for (const [id, list] of Object.entries(PYLONS)) {
    if (!looks[id] || !B[id]) continue;
    const p = B[id].p; let cx = 0, cz = 0, mnz = 1e9, mxz = -1e9;
    for (let i = 0; i < p.length; i += 2) { cx += p[i]; cz += p[i + 1]; mnz = Math.min(mnz, p[i + 1]); mxz = Math.max(mxz, p[i + 1]); }
    cx /= p.length / 2; cz /= p.length / 2;
    const wz = woosterZ(cx);
    if (wz === null) continue;
    const north = cz < wz;
    // by the kerb, 7 m from the centreline (the road is four lanes here), a little towards the building's downhill side
    looks[id].pylons = list.map((py, k) => ({ ...py, x: cx + (k - (list.length - 1) / 2) * 6 + (py.dx || 0), z: wz + (north ? -7.5 : 7.5), yaw: 0 }));
}
fs.writeFileSync(file, JSON.stringify(looks, null, 1) + '\n');
console.log(Object.keys(add).length + Object.keys(checked).length + Object.keys(checked2).length, 'Wooster looks,', Object.keys(looks).length, 'total');
