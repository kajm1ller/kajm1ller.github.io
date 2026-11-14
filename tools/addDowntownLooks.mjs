// Hand-read Street View corrections for downtown Bowling Green (Main St, Court St, Wooster St), merged into buildingLooks.json.
// Existing entries are kept; these fill the buildings that had none. Run: node tools/addDowntownLooks.mjs
import fs from 'fs';
const file = new URL('../js/game/data/buildingLooks.json', import.meta.url);
const looks = JSON.parse(fs.readFileSync(file, 'utf8'));
const add = {
    // West side of Main, Court corner south
    '322697383': { wc: '#c9b48a', style: 'concrete', trim: '#e6dcc0', fl: 3, h: 12.2, face: 'E', win: 'arch', awning: { color: '#8a2b2b', bays: [2, 3] }, bays: 4, sign: { text: "Pisanello's Pizza", bg: '#7a2323', fg: '#f4ead0' }, plate: 'McKenzie Kabic' },
    '322697382': { wc: '#b79a70', trim: '#d9cdb0', fl: 1, h: 5.2, face: 'E', awning: null, bays: 3, sign: { text: "Lulu's Place", bg: '#e9e2d0', fg: '#8a2b2b' } },
    '322697381': { wc: '#a8503c', trim: '#cdb98f', fl: 4, h: 14.5, face: 'E', awning: { color: '#6a2a6a', bays: [1, 2] }, bays: 4, sign: { text: 'Loonar Station', bg: '#6a2a6a', fg: '#f4ead0' } },
    '415575163': { wc: '#b86a3c', trim: '#d9c9a0', fl: 2, h: 8.2, face: 'E', awning: null },
    // East side of Main south of Wooster
    '633979834': { wc: '#b9c4b0', style: 'siding', trim: '#8a9a86', fl: 2, h: 8.8, face: 'W', awning: null, bays: 2, sign: { text: 'Myla', bg: '#f1ede2', fg: '#3a4a3a' } },
    '633979835': { wc: '#e8e0c8', style: 'concrete', trim: '#8aa586', fl: 2, h: 10, face: 'W', win: 'arch', awning: { color: '#6a4f7a' }, bays: 6, sign: { text: 'Waddington Jewelers', bg: '#e8e0c8', fg: '#3a2a20' } },
    '407589731': { wc: '#e8e0c8', style: 'concrete', trim: '#8aa586', fl: 2, h: 9.5, face: 'W', awning: { color: '#2d2a4a' }, bays: 3, sign: { text: 'Juniper', bg: '#ffffff', fg: '#2d2a4a' }, plate: 'Buckeye Building' },
    '407589732': { wc: '#e4dcc4', style: 'concrete', trim: '#8aa586', fl: 2, h: 9.5, face: 'W', awning: null, bays: 6 },
    '407589733': { wc: '#9a5a44', trim: '#d2c4a4', fl: 3, h: 11.5, face: 'W', awning: null, bays: 3, plate: 'J.R. Hankey Building' },
    '182446822': { wc: '#e8dcc0', style: 'concrete', trim: '#f2efe6', fl: 1, h: 4.6, face: 'W', awning: '#1f6a3a', bays: 4, sign: { text: "McKenzie's Flower Basket", bg: '#1f6a3a', fg: '#f4ead0' } },
    // West side of Main south of Wooster
    '192366513': { wc: '#d8cfb8', style: 'concrete', trim: '#efe8d6', fl: 3, h: 14, face: 'E', win: 'arch', awning: null, bays: 6, plate: 'Four Corners Center' },
    // Wooster Street east of Main
    '191422802': { wc: '#c8c8c4', trim: '#9a9a96', fl: 3, h: 11.5, face: 'N', awning: '#1a1a1a', bays: 5, sign: { text: 'D.P. Dough', bg: '#1a1a1a', fg: '#e63a2e' } },
    '382512068': { wc: '#8f4a38', trim: '#e9e2d0', fl: 2, h: 8, face: 'S', awning: '#1a1a1a', bays: 3, sign: { text: "Sterling's Amish Pie", bg: '#1a1a1a', fg: '#f4ead0' } },
    '367524781': { wc: '#e9ebf2', trim: '#3a3a3e', fl: 3, h: 11, face: 'S', awning: '#1a1a1a', plate: 'Sentinel Place' },
    '333586688': { wc: '#c4ad88', style: 'siding', trim: '#e9e2d0', fl: 1, h: 4.4, face: 'S', awning: '#8a2a4a', bays: 2, roof: 'hipped', rc: '#33343a', sign: { text: 'Insomnia Cookies', bg: '#8a2a4a', fg: '#ffffff' } },
    '335064084': { wc: '#d8c9a8', style: 'concrete', trim: '#b89a6a', fl: 2, h: 9, face: 'S', awning: '#2a2a2d', bays: 9, sign: { text: 'Market Square', bg: '#c8b48a', fg: '#3a2a20' } }
};
// ---- corrections after hovering the Street View place pins (names) and matching storefront widths to the footprints ----
const fixed = {
    // west side, S Main: Clay Pot | Coyote + Lahey (one building, two fronts) | Grounds For Thought | Edward Jones
    '616128332': { wc: '#e6dcc4', trim: '#c9b98f', fl: 2, h: 8.6, face: 'E', awning: '#8a8f94', bays: 3, sign: { text: 'The Clay Pot' } },
    '616128330': { wc: '#c9ac7c', trim: '#e0d3b4', fl: 3, h: 11.5, face: 'E', awning: '#3a3a40', bays: 4, sign: false,
        signs: [{ at: 0.27, text: 'Coyote Beads & Jewelry' }, { at: 0.76, text: 'Lahey Appliance & TV', bg: '#f2efe6', fg: '#1d3a7a' }] },
    '616128331': { wc: '#a9aa78', style: 'siding', trim: '#6a2a2a', fl: 2, h: 8, face: 'E', awning: '#e9e2d0', bays: 2, sign: { text: 'Grounds For Thought', bg: '#2a2a2d', fg: '#f4ead0' } },
    '182446825': { wc: '#a9aa78', style: 'siding', trim: '#6a2a2a', fl: 2, h: 8, face: 'E', awning: '#e9e2d0', bays: 4, sign: { text: 'Edward Jones' } },
    // E Wooster, south side by Main: D.P. Dough (black awning) and Kabob It (silver panel) in the one whitewashed block; the front faces north, so `at` runs east to west
    '191422802': { sign: false, signs: [{ at: 0.22, text: 'D.P. Dough' }, { at: 0.58, text: 'Kabob It' }], awning: { color: '#1a1a1a', bays: [0] } },
    // E Court St, east of Main (Street View May 2024)
    '335615213': { wc: '#e6dcc6', style: 'concrete', trim: '#6a4a3a', fl: 1, h: 6.6, roof: 'gabled', rc: '#5a4a40', face: 'S', awning: '#6a4a3a', bays: 2,
        sign: { text: 'The City Space', bg: '#efe9dc', fg: '#3a3a40' } },                                                                     // rusticated block, front gable
    '335615212': { wc: '#a0503a', trim: '#5a3a2a', fl: 2, h: 7.6, face: 'S', awning: null, bays: 2, sign: false },                            // brick two-storey, plain side wall
    '322515206': { kind: 'house', crossGable: false, wc: '#9a4a38', style: 'brick', trim: '#f2efe6', fl: 2, h: 9.6, roof: 'gabled', rc: '#4a4b4e', face: 'N' },   // Civista Bank: brick colonial, white portico, cupola
    '335614712': { wc: '#a0503a', fl: 1, h: 4, face: 'N', awning: null, bays: 2, sign: false },
    // Union Block + Lehmann Building: Ace Hardware, grey-painted brick, the maroon awning across both
    '192366521': { sign: { text: 'Ace Hardware' }, awning: '#7a2a2a', face: 'E', bays: 4 },
    '333585803': { sign: false, awning: '#7a2a2a', face: 'E', bays: 2 }
};
for (const id of ['616128331', '182446825', '616128330', '616128332']) delete looks[id];
// sign sizes read off the storefront photos (S Main east side, May 2024): letters on the band, small plates over doors
const SIZED = {
    '633979835': { sign: { text: 'Waddington Jewelers', kind: 'bare', w: 6.5, h: 0.75, y: 4.3, at: 0.5 } },      // letters across the tan band
    '407589731': { sign: { text: 'Juniper', kind: 'bare', w: 2.6, h: 0.6, y: 3.9, at: 0.5 } },
    '633979834': { sign: { text: 'Myla', kind: 'box', w: 1.3, h: 0.7, y: 3.2, at: 0.5, boxColor: '#51473d' } },     // a small wood sign over the door
    '182446822': { sign: { text: "McKenzie's Flower Basket", kind: 'band' } },
    '616128332': { sign: { text: 'The Clay Pot', kind: 'box', w: 2.6, h: 0.6 } },
    '616128331': { sign: { text: 'Grounds For Thought', kind: 'box', w: 3.4, h: 0.6, bg: '#2a2a2d', fg: '#f4ead0' } },
    '182446825': { sign: { text: 'Edward Jones', kind: 'box', w: 2.8, h: 0.6 } },
    '322697383': { sign: { text: "Pisanello's Pizza", kind: 'box', w: 4.2, h: 0.9 } },
    '322697382': { sign: { text: "Lulu's Place", kind: 'box', w: 3.2, h: 0.8 } },
    '322697381': { sign: { text: 'Loonar Station', kind: 'box', w: 4, h: 0.9 } },
    '382512068': { sign: { text: "Sterling's Amish Pie", kind: 'box', w: 4.4, h: 0.8 } },
    '333586688': { sign: { text: 'Insomnia Cookies', kind: 'box', w: 3.6, h: 0.8 } },
    '192366521': { sign: { text: 'Ace Hardware', kind: 'box', w: 4.6, h: 0.9 } }
};
   // the first pass had these shifted by one building
for (const [id, v] of [...Object.entries(add).filter(([id]) => !(id in fixed) || id === '192366521' || id === '333585803'), ...Object.entries(fixed)]) looks[id] = { ...looks[id], ...v };
for (const [id, v] of Object.entries(SIZED)) if (looks[id]) Object.assign(looks[id], v);
fs.writeFileSync(file, JSON.stringify(looks, null, 1) + '\n');
console.log(Object.keys(looks).length, 'looks');
