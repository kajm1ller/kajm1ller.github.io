/**
 * js/game/brookwoodHouse.js
 *
 * The inside of 1473 Brookwood Dr, the house you spawn in front of (OSM building 190032933), traced off its
 * Matterport tour (floor plan view, both floors at one scale: a bedroom measured 11'10" = 115 px, so 31.9 px/m).
 * Everything below is in the tour's floor-plan pixels (`P`: x across, y down the screen = east, south) and mapped
 * onto the house's footprint by one uniform scale `K` (1.2: a little over life size, so the 0.8 m wide player fits up the
 * stairs; the shell's footprint is grown 10 % to take it, buildingLooks `grow`), anchored just inside the east and front
 * (south) walls, so the rooms keep their proportions and sit inside the shell
 * realBuildings.js draws.
 *
 * Floor 1: front foyer (recessed porch), stairs up along the west wall, the L-shaped living / dining room, kitchen
 * (oak cabinets, black counters), utility room (furnace, water heater, washer / dryer, a door to the garage), pantry,
 * full bath. Floor 2: three bedrooms, bath, hall, a walk-in closet, the bonus room over the garage. Unfurnished, as
 * in the tour.
 *
 * You go in and out by the front door: on foot, look at it close up and click (or E) (`prompt`, `use`). Inside, the
 * floors and the stairs are `floorAt` (game.html adds it to the bars' upstairs floors) and the walls, counters and
 * fixtures are colliders with height ranges in the spatial grid, so each floor has its own walls. Materials are unlit
 * (MeshBasicMaterial with the shading baked into vertex colours): no lights, no shader variants, and the shell's
 * shadow doesn't black it out. Debug handle `__HOUSE__`.
 */
import * as THREE from 'three';

export const HOUSE_ID = '190032933';
const PX = 31.9;              // tour floor-plan pixels per metre
const K = 1.2;                // tour metres -> game metres (a touch over life size: the player is 0.8 m wide, so the stairs need ~1.2 m)
const E = -109.95, S = 61.6;  // world x of the east wall's inside, world z of the front wall's inside (plan x 973, y 443); the shell is grown to fit (look `grow`)
const PE = 973, PS = 443;
const H = 2.45;               // wall height (each floor)
const F1 = 2.75;              // floor 2 above floor 1 (2.45 room + 0.3 of joists)
const T = 0.12;               // wall thickness (game metres)
export const HOUSE_CONFIG = Object.freeze({ PX, K, H, F1, FLOOR_LIFT: 0.3, DOOR_REACH: 2.2 });
/** The plan's walls (tests walk through their doors). */
export const PLAN = () => ({ WALLS1, WALLS2 });

/** Plan pixels -> world x / z. */
export const wx = (px) => E - (PE - px) / PX * K;
export const wz = (py) => S - (PS - py) / PX * K;
/** World x / z -> plan pixels. */
const px = (x) => PE - (E - x) / K * PX;
const py = (z) => PS - (S - z) / K * PX;

// ---------------------------------------------------------------- the plan (tour pixels) ----------
// Floors: [x0, x1, y0, y1, material]
const FLOOR1 = [
    // (from references/DownStairsReference.png and LaundryRoomReference.png: the hall runs west from the living room to
    // the garage door, carpet then tile, the bath and the under-stair closet off its south side, the laundry off its north)
    [762, 850, 84, 188, 'tile'],     // laundry, furnace alcove
    [762, 816, 188, 228.5, 'tile'],  // hall (tile end, by the garage door)
    [816, 850, 188, 228.5, 'carpet'],// hall (carpet end, by the living room)
    [873, 973, 84, 202, 'tile'],     // kitchen
    [850, 873, 84, 112, 'tile'],     // where the fridge stands
    [850, 873, 112, 188, 'tile'],    // pantry closet
    [799, 850, 228.5, 318, 'tile'],  // bath
    [850, 973, 202, 318, 'carpet'],  // living / dining
    [850, 873, 188, 202, 'carpet'],
    [807, 973, 318, 401, 'carpet'],
    [799, 807, 318, 354.6, 'carpet'],
    [821, 948, 401, 443, 'carpet'],
    [762, 807, 354.6, 405, 'tile'],  // foyer
    [807, 821, 354.6, 405, 'carpet']
];
const CHAMFER = [[948, 401], [973, 401], [948, 443]];   // the angled corner (floor triangle)
const FLOOR2 = [
    [592, 756, 204, 287, 'carpet'],  // bonus room
    [592, 675, 171.5, 204, 'carpet'],
    [756, 852, 216.6, 257, 'carpet'],// hall
    [797, 852, 257, 340, 'carpet'],
    [812, 852, 156.5, 216.6, 'carpet'],
    [762, 812, 133.8, 216.6, 'vinyl'],// bath
    [853, 973, 86.8, 194, 'carpet', 'darkCarpet'], // Kaj's room (north-east)
    [853, 973, 194, 301.3, 'carpet'],// bedroom (middle)
    [797, 973, 340, 442.5, 'carpet'],// main bedroom
    [762, 797, 373, 404.7, 'carpet'],
    [762, 797, 335, 373, 'carpet']   // walk-in closet
];
const STAIRS = { x0: 762, x1: 795.5, bottom: 354.6, top: 259, steps: 13 };   // rising north
const VOID = [762, 797, 257, 335];   // the stairwell through floor 2 (to where your head clears the closet floor over the stairs)
// the ceiling of floor 1: under all of floor 2 that's over it (over the stairs' foot it's just under the closet's floor, for headroom)
const CEIL1 = [...FLOOR1.map((r) => r.slice(0, 4)), [762, 799, 228.5, 257], [797, 799, 257, 335]];
const CEIL_STAIR = [762, 799, 335, 354.6];
// faces closing the step between the ceiling (H) and floor 2 (F1) round the stairwell: [x0, y0, x1, y1] plan
const WELL = [[762, 257, 762, 354.6], [762, 257, 797, 257], [797, 257, 797, 335], [799, 335, 799, 354.6], [762, 354.6, 799, 354.6]];
const CEIL2 = [...FLOOR2.map((r) => r.slice(0, 4)), VOID, [852, 973, 301.3, 340]];

// Walls: [x0, y0, x1, y1, openings, opts]; openings [from, to, kind] in plan px along the wall
// ('door' an opening with casing, 'closed' a shut panel door, 'front' the front door, 'window', 'open' a wide opening)
const WALLS1 = [
    [762, 84, 973, 84, [[813, 841, 'window'], [896, 921, 'window']]],
    [973, 84, 973, 401, [[213, 259, 'window']]],
    [973, 401, 948, 443, [[0.2, 0.8, 'window']]],
    [948, 443, 821, 443, [[868, 925, 'window']]],
    [821, 443, 821, 405, []],
    [821, 405, 762, 405, [[771, 800, 'front']]],
    [762, 405, 762, 84, [[196, 222, 'closed']]],           // the white six-panel door to the garage, at the end of the hall
    [850, 84, 850, 188, []],                                // laundry | fridge, pantry
    [850, 188, 850, 228.5, [[189.5, 227, 'open']]],         // the hall's cased opening off the living room
    [762, 188, 850, 188, [[790, 816, 'door']]],             // hall | laundry (the louvred door)
    [850, 112, 873, 112, []],                               // pantry closet: behind the fridge, its tall oak door to the kitchen
    [873, 112, 873, 188, [[138, 166, 'closedOak']]],
    [850, 188, 873, 188, []],
    [762, 122, 800, 122, []],                               // the furnace / water heater alcove at the back of the laundry
    [800, 84, 800, 122, [[89, 119, 'open']]],
    [762, 228.5, 850, 228.5, [[768, 794, 'closedOak'], [821, 847, 'door']]],   // hall | under-stair closet, bath
    [799, 228.5, 799, 318, []],                             // bath | stairs
    [799, 318, 850, 318, []],
    [850, 228.5, 850, 318, []],
    [762, 259, 799, 259, []],                               // under the stairs
    [799, 318, 799, 350, [], { h: 0.95, cap: true }],       // half wall at the foot of the stairs
    [873, 202, 973, 202, [], { from: 2.15 }]                // soffit over the kitchen opening
];
const WALLS2 = [
    [592, 171.5, 675, 171.5, []],
    [675, 171.5, 675, 204, []],
    [675, 204, 756, 204, []],
    [592, 287, 592, 171.5, [[216, 245, 'window']]],
    [756, 287, 592, 287, []],
    [756, 204, 756, 287, [[220, 253, 'door']]],             // bonus room | hall
    [756, 216.6, 762, 216.6, []],
    [756, 257, 762, 257, []],
    [762, 216.6, 762, 133.8, []],
    [762, 133.8, 812, 133.8, [[780, 796, 'window']]],
    [812, 133.8, 812, 156.5, []],
    [812, 156.5, 853, 156.5, []],
    [853, 156.5, 853, 86.8, []],
    [853, 86.8, 973, 86.8, [[862, 892, 'window']]],
    [973, 86.8, 973, 442.5, [[133, 158, 'window'], [234, 257, 'window'], [380, 410, 'window']]],
    [973, 442.5, 820.4, 442.5, [[869, 926, 'window']]],
    [820.4, 442.5, 820.4, 404.7, []],
    [820.4, 404.7, 762, 404.7, []],
    [762, 404.7, 762, 257, []],
    [762, 216.6, 812, 216.6, []],                           // bath (its door is across the hall from Kaj's room)
    [812, 216.6, 812, 156.5, [[163, 189, 'door']]],
    [853, 156.5, 853, 301.3, [[165, 190, 'door'], [199, 225, 'door']]],
    [853, 194, 973, 194, []],
    [853, 301.3, 973, 301.3, []],
    [852, 301.3, 852, 340, []],
    [797, 257, 797, 373, []],                               // stairwell, closet | hall
    [762, 335, 797, 335, []],
    [762, 373, 797, 373, [[768, 790, 'door']]],             // walk-in closet
    [797, 340, 973, 340, [[801, 830, 'door']]]              // main bedroom
];
// Fixed things: [x0, x1, y0, y1, bottom, top, colour key, material, solid]
// the living room's instruments (plan px): the drum kit's origin (kitted out in drums.js, the drummer's back to the east
// wall) and the box it fills; the bass amp and stand against the west wall
const DRUM_AT = [948, 350], DRUM_BOX = [932, 967, 327, 370];
const BASS_AMP = [851, 860.7, 270, 293], BASS_STAND = [860, 307];
// the Strat and its combo amp, backs to the bathroom's wall on the room's south side (clear of the way in from the front door)
const GUITAR_STAND = [843, 326], AMP_SPOT = [810, 828, 320, 330.5];
const FIXTURES1 = [
    [930, 972, 322, 376, 0, 0.015, '#3a262b', 'plain', false],                     // the rug under the kit
    [DRUM_BOX[0], DRUM_BOX[1], DRUM_BOX[2], DRUM_BOX[3], 0, 1.6, 'none', 'plain', true],
    [BASS_AMP[0], BASS_AMP[1], BASS_AMP[2], BASS_AMP[3], 0, 0.7, 'none', 'plain', true],
    [BASS_STAND[0] - 6, BASS_STAND[0] + 6, BASS_STAND[1] - 7, BASS_STAND[1] + 7, 0, 1.2, 'none', 'plain', true],
    [GUITAR_STAND[0] - 3.5, GUITAR_STAND[0] + 3.5, GUITAR_STAND[1] - 4, GUITAR_STAND[1] + 4, 0, 1.0, 'none', 'plain', true],
    [AMP_SPOT[0], AMP_SPOT[1], AMP_SPOT[2], AMP_SPOT[3], 0, 0.5, 'none', 'plain', true],
    // kitchen: oak cabinets, light laminate counters round the north and east walls, a short return; the fridge by the pantry door
    [873, 952, 84, 104, 0, 0.88, 'oak', 'wood', true], [870, 955, 84, 105.5, 0.88, 0.93, 'counter', 'speckle', false],
    [896, 921, 86, 101, 0.9, 0.935, 'steel', 'plain', false],                     // sink
    [922, 941, 103.5, 104.3, 0.06, 0.86, 'white', 'plain', false],                // dishwasher front
    [952, 973, 104, 177, 0, 0.88, 'oak', 'wood', true], [950.5, 973, 104, 179, 0.88, 0.93, 'counter', 'speckle', false],
    [951.5, 973, 125, 144, 0.02, 0.925, 'white', 'plain', true], [953, 973, 125.5, 143.5, 0.93, 0.95, 'black', 'plain', false],   // range
    [964, 973, 125, 144, 1.5, 1.72, 'steel', 'plain', false],                     // hood
    [935, 952, 160, 177, 0, 0.88, 'oak', 'wood', true], [933, 952, 158.5, 179, 0.88, 0.93, 'counter', 'speckle', false],
    [873, 896, 84, 95, 1.4, 2.2, 'oak', 'wood', false], [921, 952, 84, 95, 1.4, 2.2, 'oak', 'wood', false],
    [962, 973, 104, 125, 1.4, 2.2, 'oak', 'wood', false], [962, 973, 144, 177, 1.4, 2.2, 'oak', 'wood', false],
    [852, 873, 86, 111, 0, 1.75, 'white', 'plain', true],                         // fridge
    // laundry: water heater and furnace in the alcove, the dryer and washer on the west wall under oak cabinets
    [764, 782, 87, 104, 0, 1.5, 'white', 'plain', true],
    [764, 784, 105, 120, 0, 1.4, 'grey', 'plain', true],
    [763, 785, 124, 145, 0, 0.95, 'white', 'plain', true], [763, 785, 146, 167, 0, 0.95, 'white', 'plain', true],
    [763, 768, 126, 143, 0.95, 1.12, 'white', 'plain', false], [763, 768, 148, 165, 0.95, 1.12, 'white', 'plain', false],   // their control panels
    [762.5, 774, 123, 186, 1.45, 2.2, 'oak', 'wood', false],
    // bath: vanity and mirror on the east wall, toilet on the west, the tub across the south end
    [830, 848, 262, 292, 0, 0.82, 'oak', 'wood', true], [829, 849, 262, 292, 0.82, 0.86, 'white', 'plain', false],
    [848.5, 849.5, 264, 290, 1.1, 1.9, 'mirror', 'plain', false],
    [801, 806, 266, 281, 0, 0.85, 'white', 'plain', true], [806, 815, 267, 280, 0, 0.42, 'white', 'plain', true],
    [801, 848, 296, 316, 0, 0.52, 'white', 'plain', true],
    // under the stairs (the closet behind its door: solid)
    [762, 799, 230.5, 259, 0, H, 'wall', 'plain', true]
];
const BED = [914, 971.3, 88.5, 128.5];
// Kaj's bed (plan px): 2.16 m from the east wall, 1.5 m wide
const FIXTURES2 = [
    [764, 810, 136, 156, 0, 0.52, 'white', 'plain', true],                         // tub
    [764, 769, 160, 172, 0, 0.85, 'white', 'plain', true], [769, 778, 161, 171, 0, 0.42, 'white', 'plain', true],   // toilet
    [784, 810, 201, 215, 0, 0.82, 'oak', 'wood', true], [783, 810.5, 200, 215, 0.82, 0.86, 'white', 'plain', false],   // vanity on the south wall
    [786, 808, 214.6, 215.3, 1.1, 1.9, 'mirror', 'plain', false],
    ...KAJ_ROOM()
];
/**
 * Kaj's room, upstairs north-east (references/roomreferences/IMG_7337-7343): bed along the east wall with its head to the
 * north, the nightstand and glass-column lamp under the east window, the Rush poster beside it, the black L-desk in the
 * south-east corner (white PC, two monitors, keyboard, fan), the leather office chair, the waterfall dresser on the south
 * wall (paw-print blanket, router, papers), the red guitar on a stand, two guitar cases by the door, the black mini fridge
 * and a clear bin by the north window, and what's on the floor. Plan px; the walls' inside faces: N 88.5, S 192.4, E 971.3.
 */
const CHAIR = [923, 937, 152, 166, 167];
function KAJ_ROOM() {
    const out = [
        // bed (BED): its head against the east wall, the long side along the north wall; black metal frame, dark box spring,
        // striped mattress, pillows at the head and a long one along the wall, the covers and a backpack thrown on it
        [BED[0], BED[1], BED[2], BED[3], 0.16, 0.2, 'metal', 'plain', true],
        [BED[0], BED[0] + 2, BED[2], BED[2] + 2, 0, 0.16, 'metal', 'plain', false], [BED[1] - 2, BED[1], BED[2], BED[2] + 2, 0, 0.16, 'metal', 'plain', false],
        [BED[0], BED[0] + 2, BED[3] - 2, BED[3], 0, 0.16, 'metal', 'plain', false], [BED[1] - 2, BED[1], BED[3] - 2, BED[3], 0, 0.16, 'metal', 'plain', false],
        [BED[0] + 0.5, BED[1] - 0.3, BED[2] + 0.5, BED[3] - 0.5, 0.2, 0.4, 'boxSpring', 'plain', true],
        [BED[0] + 0.5, BED[1] - 0.3, BED[2] + 0.5, BED[3] - 0.5, 0.4, 0.62, 'sheet', 'plain', true],
        [958, 970, 90.5, 108, 0.62, 0.75, 'pillow', 'plain', false], [958, 970, 108, 126.5, 0.62, 0.77, 'pillowPrint', 'plain', false],
        [922, 958, 89.5, 95.5, 0.62, 0.72, 'pillow', 'plain', false],
        [924, 952, 99, 125, 0.62, 0.69, 'blanketRed', 'plain', false], [929, 947, 96, 117, 0.62, 0.67, 'blanketCream', 'plain', false],
        [934, 946, 104, 116, 0.62, 0.86, 'backpack', 'plain', false],
        // nightstand and the lamp (glass column, linen shade) beside the bed, in front of the east window
        [956, 970.8, 130.5, 143, 0, 0.6, 'nightstand', 'plain', true],
        [962, 965.5, 135, 138.5, 0.6, 1.05, 'glass', 'plain', false], [958.5, 969, 131.5, 142, 1.05, 1.31, 'lampShade', 'plain', false],
        // L-desk: black legs, dark wood top along the east wall and the south wall
        [955, 971, 156, 192.2, 0.72, 0.75, 'deskTop', 'wood', false], [918, 955, 176.5, 192.2, 0.72, 0.75, 'deskTop', 'wood', false],
        [955, 971, 156, 192.2, 0, 0.75, 'none', 'plain', true], [918, 955, 176.5, 192.2, 0, 0.75, 'none', 'plain', true],
        [955.5, 957, 156.5, 158, 0, 0.72, 'metal', 'plain', false], [969, 970.5, 156.5, 158, 0, 0.72, 'metal', 'plain', false],
        [918.5, 920, 177, 178.5, 0, 0.72, 'metal', 'plain', false], [918.5, 920, 190.5, 192, 0, 0.72, 'metal', 'plain', false],
        [969, 970.5, 190.5, 192, 0, 0.72, 'metal', 'plain', false],
        // the white PC in the corner, the monitors (lit), keyboard, the fan and a speaker
        [959, 970.5, 179, 192, 0.75, 1.22, 'pcCase', 'plain', false],
        [924, 946, 187.5, 189.5, 0.95, 1.31, 'monitor', 'plain', false], [925, 945, 187, 187.5, 0.97, 1.29, 'screen', 'light', false],
        [934, 936, 188, 191, 0.75, 0.95, 'monitor', 'plain', false], [930, 940, 187.5, 191.5, 0.75, 0.77, 'monitor', 'plain', false],
        [947, 956, 184, 186.5, 0.95, 1.3, 'monitor', 'plain', false], [947.5, 955.5, 183.6, 184, 0.97, 1.28, 'screen2', 'light', false],
        [926, 944, 180, 184.5, 0.75, 0.785, 'keyboard', 'plain', false], [937, 944, 180.5, 184, 0.785, 0.795, 'keycap', 'plain', false],
        [946, 949, 181, 183.5, 0.75, 0.77, 'monitor', 'plain', false],
        [960, 968, 166, 170, 0.75, 1.07, 'monitor', 'plain', false],
        [962, 967, 158, 162, 0.75, 0.98, 'monitor', 'plain', false],
        // office chair: five-star base, post, seat, back towards the desk, arms
        [922, 938, 151, 167, 0.04, 0.09, 'chairMetal', 'plain', false], [929, 931, 158, 160, 0.09, 0.45, 'chairMetal', 'plain', false],
        [923, 937, 152, 166, 0.45, 0.58, 'chair', 'plain', false], [923, 937, 165, 169, 0.58, 1.18, 'chair', 'plain', false],
        [921.5, 923, 153, 165, 0.58, 0.72, 'chairMetal', 'plain', false], [937, 938.5, 153, 165, 0.58, 0.72, 'chairMetal', 'plain', false],
        [922, 938, 151, 169, 0, 1.18, 'none', 'plain', true],
        // the waterfall dresser on the south wall: veneer body, darker drawer seams, brass pulls; the paw-print blanket, router, papers
        [881, 911, 181, 192.4, 0.04, 0.92, 'walnut', 'wood', true],
        [881, 911, 181, 192.4, 0, 0.04, 'walnutDark', 'plain', false],
        [898, 905, 184, 190.5, 0.92, 0.97, 'black', 'plain', false],
        [903, 910, 181, 190, 0.92, 1.01, 'white', 'plain', false], [904, 909.5, 182, 189, 1.01, 1.03, '#e07a2e', 'plain', false],
        [882, 898, 181.5, 192, 0.92, 0.935, 'paw', 'plain', false],
        // two guitar cases leaning on the wall by the door (the Strat itself is in the living room)
        [862, 870, 188.2, 192.4, 0, 1.05, 'guitarCase', 'plain', true], [855.5, 861.5, 188.5, 192.4, 0, 1.0, 'gigbag', 'plain', true],
        // the black mini fridge (bits on top) and a clear bin by the north window
        [856, 870, 89, 103, 0, 0.85, 'fridgeBlack', 'plain', true], [858, 861, 91, 94, 0.85, 1.05, '#f4f4f6', 'plain', false],
        [863, 868, 96, 101, 0.85, 0.88, '#e9c8a0', 'plain', false],
        [856, 871, 104.5, 117, 0, 0.42, 'glass', 'plain', true],
        // on the floor: the yellow blanket, a plastic bag, a backpack, a plate, a bag of cat food
        [893, 911, 96, 113, 0, 0.12, 'yellowBlanket', 'plain', false], [899, 907, 168, 175, 0, 0.2, 'bag', 'plain', false],
        [888, 901, 165, 178, 0, 0.17, 'backpack', 'plain', false], [911, 916, 151, 156, 0, 0.02, 'white', 'plain', false],
        [918, 921, 146, 150, 0, 0.3, '#26a9b0', 'plain', false]
    ];
    // the Rush poster on the east wall: a black sheet, the album covers in a grid
    const COVERS = ['#3c5d8c', '#7a5a3a', '#2e2e3a', '#a33', '#8aa0b8', '#c94', '#486', '#622', '#d9d9d9', '#335', '#9b2d3c', '#b8865a', '#5a6f7f', '#e05080', '#2a4a6a', '#444', '#a65', '#c33', '#79a', '#d4a'];
    out.push([970.8, 971.25, 171, 191, 1.12, 2.07, '#141416', 'plain', false]);
    for (let r = 0; r < 5; r++) for (let c = 0; c < 4; c++) {
        out.push([970.6, 970.8, 172.5 + c * 4.6, 172.5 + c * 4.6 + 4.1, 1.22 + r * 0.15, 1.22 + r * 0.15 + 0.13, COVERS[r * 4 + c], 'plain', false]);
    }
    out.push([970.6, 970.8, 174, 189, 1.98, 2.04, '#f2f2f2', 'plain', false]);   // the logo across the top
    // a framed picture and a sheet of paper on the south wall above the desk
    out.push([936, 945, 192, 192.3, 1.38, 1.84, '#808387', 'plain', false], [937, 944, 191.8, 192, 1.42, 1.8, '#efe8dc', 'plain', false]);
    out.push([947, 953, 191.9, 192.3, 1.45, 1.75, '#fbfbf8', 'plain', false]);
    // the paw prints on the blanket
    for (const [x, y] of [[883, 182], [887, 186], [891, 182.5], [895, 187], [885, 190], [892, 190.5], [896, 183]]) out.push([x, x + 1.6, y, y + 1.6, 0.935, 0.94, 'pawDot', 'plain', false]);
    // drawer seams and pulls
    for (const h of [0.3, 0.55, 0.8]) out.push([881.5, 910.5, 180.7, 181, h, h + 0.02, 'walnutDark', 'plain', false]);
    for (const h of [0.18, 0.43, 0.68]) for (const x of [887, 902]) out.push([x, x + 2, 180.5, 181, h, h + 0.05, 'knob', 'plain', false]);
    return out;
}
// open doors drawn standing open: [hinge x, hinge y, leaf end x, leaf end y, louvred]
const LEAVES1 = [[816, 188, 816, 161, true]];
const LIGHTS1 = [[912, 150], [900, 260], [890, 380], [812, 150], [824, 260], [785, 380], [805, 208], [838, 208]];
const LIGHTS2 = [[913, 140], [913, 247], [885, 392], [674, 245], [787, 175], [826, 280]];

/**
 * Lighting zones: each room and hallway, lit by the day through its windows (\`win\`: windowless ones are dimmer by day)
 * and by its ceiling lights, switched at \`sw\` (plan x, y on the wall's line, and nx, ny: the way the switch faces, into
 * the room). \`f\` the floor; \`rects\` the plan rectangles it covers (a face belongs to the rectangle its middle's in).
 */
const ZONES = [
    { id: 'laundry', name: 'laundry room', f: 1, win: true, rects: [[762, 850, 84, 188]], sw: [822, 188, 0, -1] },
    { id: 'hall1', name: 'hall', f: 1, win: false, rects: [[762, 850, 188, 228.5]], sw: [785, 188, 0, 1] },
    { id: 'kitchen', name: 'kitchen', f: 1, win: true, rects: [[873, 973, 84, 202], [850, 873, 84, 188]], sw: [873, 174, 1, 0] },
    { id: 'bath1', name: 'bathroom', f: 1, win: false, rects: [[799, 850, 228.5, 318]], sw: [815, 228.5, 0, 1] },
    { id: 'living', name: 'living room', f: 1, win: true, rects: [[850, 973, 188, 318], [807, 973, 318, 401], [799, 807, 318, 354.6], [821, 973, 401, 443]], sw: [850, 236, 1, 0] },
    { id: 'foyer', name: 'front hall and stairs', f: 1, win: false, rects: [[762, 821, 354.6, 405], [762, 799, 228.5, 354.6]], sw: [806, 405, 0, -1] },
    { id: 'bonus', name: 'bonus room', f: 2, win: true, rects: [[592, 756, 171.5, 287]], sw: [756, 259, -1, 0] },
    { id: 'hall2', name: 'upstairs hall', f: 2, win: false, rects: [[756, 852, 216.6, 257], [797, 852, 257, 340], [812, 852, 156.5, 216.6], [762, 797, 257, 335]], sw: [812, 197, 1, 0] },
    { id: 'bath2', name: 'upstairs bathroom', f: 2, win: true, rects: [[762, 812, 133.8, 216.6]], sw: [812, 196, -1, 0] },
    { id: 'kaj', name: "Kaj's room", f: 2, win: true, rects: [[853, 973, 86.8, 194]], sw: [853, 159, 1, 0] },
    { id: 'bedroom', name: 'bedroom', f: 2, win: true, rects: [[853, 973, 194, 301.3]], sw: [853, 231, 1, 0] },
    { id: 'main', name: 'main bedroom', f: 2, win: true, rects: [[797, 973, 340, 442.5], [762, 797, 373, 404.7]], sw: [835, 340, 0, 1] },
    { id: 'closet', name: 'walk-in closet', f: 2, win: false, rects: [[762, 797, 335, 373]], sw: [794, 373, 0, -1] }
];
const LIT = ZONES.length;              // (the zone index for faces always shown as built: the outside of the shell)
const LIGHTS_KEY = 'kajsim.houseLights.v1';
/** The light in a zone: daylight (dimmer without windows), a little moonlight at night, plus its ceiling lights. */
export function zoneLight(darkness, win, lamp, out = [0, 0, 0]) {
    const day = (1 - darkness) * (win ? 1 : 0.62), moon = darkness * (win ? 0.07 : 0.03);
    const amb = day + moon;
    out[0] = Math.min(1.05, amb * (1 - darkness * 0.3) + lamp * 0.8);
    out[1] = Math.min(1.05, amb * (1 - darkness * 0.18) + lamp * 0.69);
    out[2] = Math.min(1.05, amb + lamp * 0.5);
    return out;
}

const COLOURS = {
    // Kaj's room (references/roomreferences)
    darkCarpet: '#43302a', metal: '#1d1d1f', boxSpring: '#2a2b2f', sheet: '#e8e7e2', pillow: '#eeede9', pillowPrint: '#c9c4cc',
    blanketRed: '#c55a49', blanketCream: '#e9e1c6', backpack: '#1b1b1c', walnut: '#a8612c', walnutDark: '#7a4220', deskTop: '#4b4038',
    monitor: '#111113', screen: '#6d8fe8', screen2: '#9ab4c8', pcCase: '#ecebea', lampShade: '#dcd5bf', glass: '#cfd9df', chair: '#3b2724',
    chairMetal: '#8e9093', fridgeBlack: '#161616', paw: '#7b5f56', pawDot: '#f2efe9', yellowBlanket: '#d8cd8c', bag: '#ececec',
    guitarCase: '#151515', gigbag: '#c8ae8d', guitarRed: '#c3203a', nightstand: '#8b8f95', keyboard: '#f2efe8', keycap: '#6e2a3a',
    wall: '#bdb7ad', ceiling: '#cbc6be', carpet: '#8b6d64', tile: '#d8cbb2', vinyl: '#e4dccd', oak: '#b37b45',
    counter: '#e6e1d6', steel: '#aeb2b5', white: '#f1f0ec', black: '#1d1d1e', grey: '#9a9c9e', mirror: '#c9d6de',
    trim: '#d2cec7', blind: '#c9c6bf', door: '#c6c0b5', front: '#2f4a38', knob: '#c9a95c', light: '#fffbea', pane: '#dbe8f4', stair: '#7f645c'
};

// ---------------------------------------------------------------- geometry ----------
/** Per-material buffers of world-space triangles with baked shading in vertex colours. */
class Acc {
    constructor() { this.m = new Map(); }
    _get(mat) {
        let o = this.m.get(mat);
        if (!o) this.m.set(mat, (o = { pos: [], col: [], uv: [] }));
        return o;
    }
    /** A quad a b c d (counter-clockwise seen from outside), shaded by its normal, uv from world metres. */
    quad(mat, a, b, c, d, colour) {
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        // light from up, a little east and from the front
        const shade = ny > 0.5 ? 1 : ny < -0.5 ? 0.94 : 0.84 + 0.06 * nx - 0.05 * nz + 0.02;
        const o = this._get(mat), c3 = new THREE.Color(colour).multiplyScalar(shade);
        const uvOf = (p) => Math.abs(ny) > 0.5 ? [p[0], p[2]] : Math.abs(nx) > Math.abs(nz) ? [p[2], p[1]] : [p[0], p[1]];
        for (const p of [a, b, c, a, c, d]) {
            o.pos.push(p[0], p[1], p[2]);
            o.col.push(c3.r, c3.g, c3.b);
            o.uv.push(...uvOf(p));
        }
    }
    tri(mat, a, b, c, colour) {
        const o = this._get(mat), c3 = new THREE.Color(colour);
        for (const p of [a, b, c]) { o.pos.push(p[0], p[1], p[2]); o.col.push(c3.r, c3.g, c3.b); o.uv.push(p[0], p[2]); }
    }
    /** An axis-aligned box in world coordinates (faces: `skip` names faces to leave out: 'top', 'bottom'). */
    box(mat, x0, x1, y0, y1, z0, z1, colour, skip = '') {
        const q = (a, b, c, d) => this.quad(mat, a, b, c, d, colour);
        if (!skip.includes('top')) q([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
        if (!skip.includes('bottom')) q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
        q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);   // +z
        q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);   // -z
        q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);   // +x
        q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);   // -x
    }
    /** A box along the segment (ax, az) -> (bx, bz), `t` thick, between heights y0 and y1 (any direction). */
    slab(mat, ax, az, bx, bz, t, y0, y1, colour) {
        const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1, nx = -dz / l * t / 2, nz = dx / l * t / 2;
        const p = (x, y, z) => [x, y, z];
        const A0 = p(ax - nx, 0, az - nz), A1 = p(ax + nx, 0, az + nz), B0 = p(bx - nx, 0, bz - nz), B1 = p(bx + nx, 0, bz + nz);
        const at = (v, y) => [v[0], y, v[2]];
        const q = (a, b, c, d) => this.quad(mat, a, b, c, d, colour);
        q(at(A0, y0), at(B0, y0), at(B0, y1), at(A0, y1));
        q(at(B1, y0), at(A1, y0), at(A1, y1), at(B1, y1));
        q(at(A1, y0), at(A0, y0), at(A0, y1), at(A1, y1));
        q(at(B0, y0), at(B1, y0), at(B1, y1), at(B0, y1));
        q(at(A0, y1), at(B0, y1), at(B1, y1), at(A1, y1));
        q(at(A1, y0), at(B1, y0), at(B0, y0), at(A0, y0));
    }
}

function canvasTexture(size, draw, repeat) {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    draw(g, size);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}
const noise = (g, n, a, b, alpha) => {
    for (let i = 0; i < n; i++) {
        const v = a + Math.random() * (b - a);
        g.fillStyle = `rgba(${v},${v},${v},${alpha})`;
        g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
};

function makeMaterials() {
    const tex = {
        carpet: canvasTexture(256, (g, s) => { g.fillStyle = '#ececec'; g.fillRect(0, 0, s, s); noise(g, 9000, 190, 255, 0.5); }, 1),
        tile: canvasTexture(256, (g, s) => {
            g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, s, s); noise(g, 2500, 215, 255, 0.35);
            g.fillStyle = '#b9b9b9'; for (let i = 0; i < 2; i++) { g.fillRect(i * s / 2, 0, 3, s); g.fillRect(0, i * s / 2, s, 3); }
        }, 1 / 0.6),
        wood: canvasTexture(256, (g, s) => {
            g.fillStyle = '#e2e2e2'; g.fillRect(0, 0, s, s);
            for (let y = 0; y < s; y += 2) { const v = 200 + Math.sin(y * 0.21) * 22 + Math.random() * 18; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, y, s, 2); }
        }, 1.5),
        speckle: canvasTexture(256, (g, s) => { g.fillStyle = '#d0d0d0'; g.fillRect(0, 0, s, s); noise(g, 6000, 120, 255, 0.6); }, 2)
    };
    const basic = (map, extra = {}) => new THREE.MeshBasicMaterial({ vertexColors: true, map, side: THREE.DoubleSide, ...extra });
    return {
        plain: basic(null), carpet: basic(tex.carpet), tile: basic(tex.tile), vinyl: basic(tex.tile), wood: basic(tex.wood),
        speckle: basic(tex.speckle), pane: basic(null), light: basic(null)
    };
}

// ---------------------------------------------------------------- the house ----------
const _day = new THREE.Color(), _sky = new THREE.Color(), _night = new THREE.Color('#141b29');
const _size = new THREE.Vector2(), _v4 = new THREE.Vector4(), _vp = new THREE.Matrix4();
/** The panes' material: the window target looked up where the pane is on screen (so the outside lines up with the view). */
function makeWindowMaterial() {
    // (toneMapped false: the target already holds the finished picture, tone mapped and in sRGB; see renderWindows)
    const m = new THREE.MeshBasicMaterial({ color: 0xeef2f5, side: THREE.DoubleSide, fog: false, toneMapped: false });
    m.name = 'BrookwoodWindow';
    // the part of the screen the target was drawn for (x, y, w, h in 0..1 of the screen): renderWindows only draws where panes are
    m.userData.rect = { value: new THREE.Vector4(0, 0, 1, 1) };
    m.onBeforeCompile = (sh) => {
        sh.uniforms.uWinRect = m.userData.rect;
        sh.vertexShader = 'varying vec4 vWinClip;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tvWinClip = gl_Position;');
        sh.fragmentShader = 'varying vec4 vWinClip;\nuniform vec4 uWinRect;\n' + sh.fragmentShader.replace('#include <map_fragment>',
            // (a pane outside the drawn box was judged out of sight: plain sky glass rather than a smear of the target's edge)
            '#ifdef USE_MAP\n\tvec2 wUv = ( vWinClip.xy / vWinClip.w * 0.5 + 0.5 - uWinRect.xy ) / uWinRect.zw;\n' +
            '\tif ( wUv.x >= 0.0 && wUv.x <= 1.0 && wUv.y >= 0.0 && wUv.y <= 1.0 ) {\n\t\tvec3 c = texture2D( map, wUv ).rgb;\n' +
            '\t\tdiffuseColor.rgb *= mix( pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), c / 12.92, vec3( lessThanEqual( c, vec3( 0.04045 ) ) ) );\n\t}\n#endif');
    };
    m.customProgramCacheKey = () => 'brookwood-window-v4';
    return m;
}
const inRect = (r, x, y, t = 0) => x >= r[0] - t && x <= r[1] + t && y >= r[2] - t && y <= r[3] + t;

export class BrookwoodHouse {
    /**
     * @param {object} o  { scene, spatialGrid, floor: world y of the ground floor }
     */
    constructor(o = {}) {
        this.scene = o.scene || null;
        this.spatialGrid = o.spatialGrid || null;
        this.floor = o.floor !== undefined ? o.floor : 0;
        this.built = false;
        this.inside = false;
        this.colliders = this._colliders();
        // the front door: outside on the shell's front wall (set by `setShellDoor`), inside in the foyer
        this.outsideDoor = { x: -116.55, z: 61.25, nx: 0, nz: 1 };
        this.insideDoor = { x: wx(785.5), z: wz(405) - T / 2, nx: 0, nz: -1 };
    }

    /** The shell's front wall: where its door is (world x, z of the wall face) and which way is out. */
    setShellDoor(x, z, nx = 0, nz = 1) { this.outsideDoor = { x, z, nx, nz }; }

    /** Where you stand on the stairs / floors at (x, z) coming from height y, or -Infinity when not in the house. */
    floorAt(x, z, y) {
        const sx = px(x), sy = py(z);
        if (sx < 590 || sx > 975 || sy < 82 || sy > 445) return -Infinity;
        let best = -Infinity, low = Infinity;
        const cand = (h) => { low = Math.min(low, h); if (h <= y + 0.65 && h > best) best = h; };
        // (rooms are tested a few px past their edges: the plan's rooms meet at wall lines, and a 1 px gap at a doorway
        // found only the floor below and dropped you through to it)
        if (FLOOR1.some((r) => inRect(r, sx, sy, 4)) || (sx >= 948 && sy >= 401 && (sx - 948) / 25 + (sy - 401) / 42 <= 1)) cand(this.floor);
        if (sx >= STAIRS.x0 && sx <= STAIRS.x1 + 1.5 && sy <= STAIRS.bottom && sy >= STAIRS.top - 3) {   // (up to the landing's edge)
            const k = (STAIRS.bottom - sy) / (STAIRS.bottom - STAIRS.top);
            cand(this.floor + Math.min(1, Math.max(0, k)) * F1);
        }
        if (FLOOR2.some((r) => inRect(r, sx, sy, 4))) cand(this.floor + F1);
        if (low === Infinity) return -Infinity;
        return best > -Infinity ? best : low;
    }

    /** Wall / fixture boxes in world space: [x0, z0, x1, z1, y0, y1] (y relative to the ground floor). */
    _colliders() {
        const out = [];
        const wallBoxes = (list, base) => {
            for (const [x0, y0, x1, y1, open = [], opt = {}] of list) {
                if (opt.from) continue;    // a soffit: overhead
                const top = base + (opt.h || H);
                const diag = x0 !== x1 && y0 !== y1;
                const gaps = open.filter((o) => o[2] === 'door' || o[2] === 'open').map((o) => diag ? [o[0], o[1]] : x0 !== x1 ? [(o[0] - x0) / (x1 - x0), (o[1] - x0) / (x1 - x0)] : [(o[0] - y0) / (y1 - y0), (o[1] - y0) / (y1 - y0)]);
                // solid stretches between the door gaps
                const spans = [];
                let t = 0;
                // (a doorway's solid edges stand 6 cm back from the casing: the player is 0.8 m wide, the doors under 1 m, so it
                // doesn't catch on the jambs coming through at an angle)
                const L = Math.hypot(wx(x1) - wx(x0), wz(y1) - wz(y0)), slack = 0.06 / L;
                for (const [a, b] of gaps.map(([a, b]) => [Math.min(a, b) - slack, Math.max(a, b) + slack]).sort((p, q) => p[0] - q[0])) { if (a > t) spans.push([t, a]); t = b; }
                if (t < 1) spans.push([t, 1]);
                for (const [a, b] of spans) {
                    // (a diagonal wall in a few small boxes)
                    const n = diag ? 4 : 1;
                    for (let i = 0; i < n; i++) {
                        const s0 = a + (b - a) * i / n, s1 = a + (b - a) * (i + 1) / n;
                        const ax = wx(x0 + (x1 - x0) * s0), az = wz(y0 + (y1 - y0) * s0), bx = wx(x0 + (x1 - x0) * s1), bz = wz(y0 + (y1 - y0) * s1);
                        // (thickened across the wall only, so door gaps keep their width)
                        const h = T / 2 + 0.02, hx = diag || ax === bx ? h : 0, hz = diag || az === bz ? h : 0;
                        out.push([Math.min(ax, bx) - hx, Math.min(az, bz) - hz, Math.max(ax, bx) + hx, Math.max(az, bz) + hz, base, top]);
                    }
                }
            }
        };
        wallBoxes(WALLS1, 0);
        wallBoxes(WALLS2, F1);
        const fix = (list, base) => {
            for (const [x0, x1, y0, y1, b, t, , , solid] of list) if (solid) out.push([wx(x0), wz(y0), wx(x1), wz(y1), base + b, base + t]);
        };
        fix(FIXTURES1, 0);
        fix(FIXTURES2, F1);
        for (const [hx, hy, ex, ey] of LEAVES1) {
            const ax = wx(hx), az = wz(hy), bx = wx(ex), bz = wz(ey);
            out.push([Math.min(ax, bx) - 0.03, Math.min(az, bz) - 0.03, Math.max(ax, bx) + 0.03, Math.max(az, bz) + 0.03, 0, 2.02]);
        }
        return out;
    }

    /** Registers the colliders (once the ground floor's height is known). */
    _register() {
        if (!this.spatialGrid || typeof this.spatialGrid.insertStatic !== 'function') return;
        this.colliders.forEach(([x0, z0, x1, z1, y0, y1], i) => {
            const box = new THREE.Box3(new THREE.Vector3(x0, this.floor + y0, z0), new THREE.Vector3(x1, this.floor + y1, z1));
            this.spatialGrid.insertStatic(`house_${HOUSE_ID}_${i}`, box, { type: 'building', isBuilding: true, height: box.max.y, worldBox: box });
        });
    }

    /**
     * Solid walls for the shell from outside (the map has no colliders round the spawn), along its footprint ring
     * ([[x, z], ...]) from the ground at `base` up past the eaves.
     */
    addShellColliders(ring, base, gaps = []) {
        if (!this.spatialGrid || typeof this.spatialGrid.insertStatic !== 'function' || !ring) return;
        ring.forEach(([ax, az], i) => {
            const [bx, bz] = ring[(i + 1) % ring.length];
            const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5));   // (slanted edges in short boxes)
            for (let k = 0; k < n; k++) {
                const x0 = ax + (bx - ax) * k / n, z0 = az + (bz - az) * k / n, x1 = ax + (bx - ax) * (k + 1) / n, z1 = az + (bz - az) * (k + 1) / n;
                const box = new THREE.Box3(new THREE.Vector3(Math.min(x0, x1) - 0.15, base - 1, Math.min(z0, z1) - 0.15), new THREE.Vector3(Math.max(x0, x1) + 0.15, base + 7, Math.max(z0, z1) + 0.15));
                // (an opening left in it: the garage door, garage.js puts its own door there)
                const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
                if (gaps.some((g) => mx > g[0] && mx < g[2] && mz > g[1] && mz < g[3])) continue;
                this.spatialGrid.insertStatic(`house_${HOUSE_ID}_shell_${i}_${k}`, box, { type: 'building', isBuilding: true, height: box.max.y, worldBox: box });
            }
        });
    }

    /** Builds the meshes (world space) and registers the colliders. */
    build() {
        if (this.built) return;
        this.built = true;
        this._register();
        const acc = new Acc(), Y = this.floor, C = COLOURS;
        // floors, ceilings, the slab between
        const rect = (mat, r, y, col, down = false) => {
            const [x0, x1, y0, y1] = r, a = wx(x0), b = wx(x1), c = wz(y0), d = wz(y1);
            if (down) acc.quad(mat, [a, y, c], [b, y, c], [b, y, d], [a, y, d], col);
            else acc.quad(mat, [a, y, d], [b, y, d], [b, y, c], [a, y, c], col);
        };
        for (const r of FLOOR1) rect(r[4], r, Y, C[r[4]]);
        acc.tri('carpet', [wx(CHAMFER[0][0]), Y, wz(CHAMFER[0][1])], [wx(CHAMFER[2][0]), Y, wz(CHAMFER[2][1])], [wx(CHAMFER[1][0]), Y, wz(CHAMFER[1][1])], C.carpet);
        for (const r of FLOOR2) rect(r[4], r, Y + F1, C[r[5] || r[4]]);
        for (const r of CEIL1) rect('plain', r, Y + H, C.ceiling, true);
        acc.tri('plain', [wx(CHAMFER[0][0]), Y + H, wz(CHAMFER[0][1])], [wx(CHAMFER[1][0]), Y + H, wz(CHAMFER[1][1])], [wx(CHAMFER[2][0]), Y + H, wz(CHAMFER[2][1])], C.ceiling);
        for (const r of CEIL2) rect('plain', r, Y + F1 + H, C.ceiling, true);
        rect('plain', CEIL_STAIR, Y + F1 - 0.02, C.ceiling, true);
        // the stairwell's sides between the floors
        for (const [x0, y0, x1, y1] of WELL) acc.slab('plain', wx(x0), wz(y0), wx(x1), wz(y1), 0.04, Y + H - 0.01, Y + F1 + 0.01, C.wall);
        // walls
        this._walls(acc, WALLS1, Y);
        this._walls(acc, WALLS2, Y + F1);
        // Kaj's door, open into the room against the guitar cases
        acc.slab('wood', wx(855.5), wz(189.5), wx(877), wz(177.2), 0.04, Y + F1 + 0.01, Y + F1 + 2.02, C.oak);
        // doors standing open (the laundry's louvred one: slats across an oak frame)
        for (const [hx, hy, ex, ey, louvre] of LEAVES1) {
            const ax = wx(hx), az = wz(hy), bx = wx(ex), bz = wz(ey);
            acc.slab('wood', ax, az, bx, bz, 0.035, Y + 0.01, Y + 2.02, C.oak);
            if (louvre) {
                const slat = new THREE.Color(C.oak).multiplyScalar(0.72), dx = bx - ax, dz = bz - az;
                for (let y = 0.18; y < 1.92; y += 0.075) {
                    if (y > 0.95 && y < 1.08) continue;   // the rail across the middle
                    acc.slab('wood', ax + dx * 0.12, az + dz * 0.12, ax + dx * 0.88, az + dz * 0.88, 0.05, Y + y, Y + y + 0.025, slat);
                }
            }
        }
        // stairs (carpet treads, rising north)
        const st = STAIRS, run = (st.bottom - st.top) / st.steps, rise = F1 / (st.steps + 1);
        for (let i = 0; i < st.steps; i++) {
            const y0 = st.bottom - (i + 1) * run, y1 = st.bottom - i * run;
            acc.box('carpet', wx(st.x0), wx(st.x1), Y, Y + (i + 1) * rise, wz(y0), wz(y1), C.stair, 'bottom');
        }
        acc.box('wood', wx(st.x0), wx(st.x1) + 0.03, Y + F1 - 0.05, Y + F1, wz(st.top) - 0.04, wz(st.top) + 0.04, C.oak);   // the nosing at the top
        // handrail up the stairs along the east wall
        {
            // one sloped rail from the first step to the last, on brackets
            const xr = wx(st.x1) - 0.07, za = wz(st.bottom - run * 0.5), zb = wz(st.top + run * 0.5);
            const ya = Y + rise + 0.88, yb = Y + st.steps * rise + 0.88, r = 0.03;
            const q = (a, b, c, d) => acc.quad('wood', a, b, c, d, C.oak);
            const A = (dx, dy) => [xr + dx, ya + dy, za], B = (dx, dy) => [xr + dx, yb + dy, zb];
            q(A(-r, r), A(r, r), B(r, r), B(-r, r));
            q(A(r, -r), A(-r, -r), B(-r, -r), B(r, -r));
            q(A(-r, -r), A(-r, r), B(-r, r), B(-r, -r));
            q(A(r, r), A(r, -r), B(r, -r), B(r, r));
            for (let i = 1; i < 4; i++) {
                const t = i / 4, z = za + (zb - za) * t, y = ya + (yb - ya) * t;
                acc.box('plain', xr + 0.02, xr + 0.07, y - 0.08, y - 0.02, z - 0.015, z + 0.015, C.steel);
            }
        }
        // fixtures, ceiling lights
        const fix = (list, base) => {
            for (const [x0, x1, y0, y1, b, t, col, mat] of list) if (col !== 'none') acc.box(mat, wx(x0), wx(x1), base + b, base + t, wz(y0), wz(y1), C[col] || col);
        };
        fix(FIXTURES1, Y);
        fix(FIXTURES2, Y + F1);
        const lamp = (x, y, base) => { const cx = wx(x), cz = wz(y); acc.box('plain', cx - 0.17, cx + 0.17, base + H - 0.06, base + H, cz - 0.17, cz + 0.17, C.light, 'top'); };
        for (const [x, y] of LIGHTS1) lamp(x, y, Y);
        for (const [x, y] of LIGHTS2) lamp(x, y, Y + F1);
        // the outside face of the front door, over the shell's own
        this._frontDoorOutside(acc);

        // meshes
        this.materials = makeMaterials();
        this._zoneShader();
        this.group = new THREE.Group();
        this.group.name = 'brookwood_house';
        for (const [key, o] of acc.m) {
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
            g.setAttribute('color', new THREE.Float32BufferAttribute(o.col, 3));
            g.setAttribute('uv', new THREE.Float32BufferAttribute(o.uv, 2));
            g.setAttribute('aZone', new THREE.Float32BufferAttribute(this._zonesOf(o.pos, key), 1));
            g.computeBoundingSphere();
            if (key === 'pane' && typeof document !== 'undefined') this.windowMat = makeWindowMaterial();
            const mesh = new THREE.Mesh(g, key === 'pane' && this.windowMat ? this.windowMat : this.materials[key] || this.materials.plain);
            mesh.name = `brookwood_${key}`;
            if (key === 'pane') this.paneMesh = mesh;
            mesh.matrixAutoUpdate = false;
            (key === 'outside' ? (this.outsideGroup = this.outsideGroup || new THREE.Group()) : this.group).add(mesh);
        }
        this.interior = this.group;
        this.root = new THREE.Group();
        this.root.name = 'brookwood_house_root';
        this.root.add(this.group);
        if (this.outsideGroup) this.root.add(this.outsideGroup);
        if (this.scene) this.scene.add(this.root);
        this.group.visible = false;
        this._buildSwitches();
    }

    _walls(acc, list, base) {
        const C = COLOURS;
        for (const [x0, y0, x1, y1, open = [], opt = {}] of list) {
            const ax = wx(x0), az = wz(y0), bx = wx(x1), bz = wz(y1), L = Math.hypot(bx - ax, bz - az);
            const diag = x0 !== x1 && y0 !== y1;
            const at = (s) => [ax + (bx - ax) * s, az + (bz - az) * s];
            const seg = (s0, s1, y0r, y1r, col = C.wall, mat = 'plain', t = T) => {
                if (s1 - s0 < 1e-4 || y1r - y0r < 1e-4) return;
                const [p0x, p0z] = at(s0), [p1x, p1z] = at(s1);
                acc.slab(mat, p0x, p0z, p1x, p1z, t, base + y0r, base + y1r, col);
            };
            const top = opt.h || H, from = opt.from || 0;
            // full-height walls run a centimetre into the floor and the ceiling, so their ends never share a plane with them
            const lo = from || -0.01, hi = opt.h ? top : top + 0.01;
            const ops = open.map(([a, b, kind]) => {
                const s = diag ? [a, b] : x0 !== x1 ? [(a - x0) / (x1 - x0), (b - x0) / (x1 - x0)] : [(a - y0) / (y1 - y0), (b - y0) / (y1 - y0)];
                return [Math.min(s[0], s[1]), Math.max(s[0], s[1]), kind];
            }).sort((p, q) => p[0] - q[0]);
            let s = 0;
            for (const [a, b, kind] of ops) {
                seg(s, a, lo, hi);
                // trim width as a share of the wall; the trim also laps 1.2 cm into the opening, so no face of it lies in
                // the plane of the wall's cut end (those pairs flickered: the "clipping" in doorways)
                const ext = 0.07 / L, e = 0.012 / L;
                if (kind === 'window') {
                    seg(a, b, -0.01, 0.9); seg(a, b, 2.05, hi);
                    seg(a, b, 0.9, 2.05, C.pane, 'pane', 0.03);
                    seg(a - ext, b + ext, 0.86, 0.92, C.trim, 'plain', T + 0.08);                      // sill
                    seg(a - ext, b + ext, 2.03, 2.1, C.trim, 'plain', T + 0.04);
                    seg(a - ext, a + e, 0.92, 2.03, C.trim, 'plain', T + 0.04); seg(b - e, b + ext, 0.92, 2.03, C.trim, 'plain', T + 0.04);
                    seg((a + b) / 2 - 0.02 / L, (a + b) / 2 + 0.02 / L, 0.92, 2.03, C.trim, 'plain', 0.06);   // the sash's middle
                    seg(a + e, b - e, 1.46, 1.5, C.trim, 'plain', 0.06);
                    // blinds, about half drawn: slats and a head rail
                    seg(a + e, b - e, 1.97, 2.03, C.trim, 'plain', T + 0.05);
                    for (let y = 1.5; y < 1.96; y += 0.032) seg(a + e, b - e, y, y + 0.012, C.blind, 'plain', T + 0.035);
                } else {
                    const head = kind === 'open' ? 2.15 : 2.05;
                    seg(a, b, head, hi);
                    seg(a - ext, b + ext, head - 0.012, head + 0.07, C.oak, 'wood', T + 0.03);             // casing (head, jambs)
                    seg(a - ext, a + e, 0.002, head - 0.012, C.oak, 'wood', T + 0.03); seg(b - e, b + ext, 0.002, head - 0.012, C.oak, 'wood', T + 0.03);
                    if (kind === 'closed' || kind === 'closedOak' || kind === 'front') {
                        const col = kind === 'front' ? C.front : kind === 'closedOak' ? C.oak : C.door;
                        seg(a + e, b - e, 0.01, head - 0.02, col, kind === 'closedOak' ? 'wood' : 'plain', 0.045);
                        const k = b - 0.12 / L;                                                         // knob
                        seg(k - 0.03 / L, k + 0.03 / L, 0.92, 0.98, C.knob, 'plain', 0.12);
                        if (kind === 'front') {
                            for (const [p, q] of [[0.15, 0.45], [0.55, 0.85]]) seg(a + (b - a) * p, a + (b - a) * q, 1.15, 1.85, new THREE.Color(col).multiplyScalar(0.8), 'plain', 0.055);   // panels
                        }
                    }
                }
                s = b;
            }
            seg(s, 1, lo, hi);
            if (opt.cap) seg(0, 1, top, top + 0.05, C.oak, 'wood', T + 0.06);
            // oak baseboards both sides (not across door gaps)
            if (!from && !diag) {
                let s2 = 0;
                for (const [a, b, kind] of ops) { if (kind !== 'window') { seg(s2, a, 0.002, 0.09, C.oak, 'wood', T + 0.025); s2 = b; } }
                seg(s2, 1, 0.002, 0.09, C.oak, 'wood', T + 0.025);
            }
        }
    }

    _frontDoorOutside(acc) {
        const d = this.outsideDoor, w = 0.55, nx = d.nx, nz = d.nz, tx = -nz, tz = nx;
        const o = 0.05;
        const P = (s, y, off) => [d.x + tx * s + nx * off, this.floor - 0.3 + y, d.z + tz * s + nz * off];
        const q = (a, b, c, e, col) => acc.quad('outside', a, b, c, e, col);
        // (the shell stands on the ground: its door's sill is 0.3 under this floor)
        q(P(-w, 0.3, o), P(w, 0.3, o), P(w, 2.42, o), P(-w, 2.42, o), COLOURS.front);
        const panel = new THREE.Color(COLOURS.front).multiplyScalar(0.8);
        q(P(-w + 0.08, 1.4, o + 0.01), P(-0.04, 1.4, o + 0.01), P(-0.04, 2.25, o + 0.01), P(-w + 0.08, 2.25, o + 0.01), panel);
        q(P(0.04, 1.4, o + 0.01), P(w - 0.08, 1.4, o + 0.01), P(w - 0.08, 2.25, o + 0.01), P(0.04, 2.25, o + 0.01), panel);
        q(P(-w + 0.08, 0.45, o + 0.01), P(-0.04, 0.45, o + 0.01), P(-0.04, 1.25, o + 0.01), P(-w + 0.08, 1.25, o + 0.01), panel);
        q(P(0.04, 0.45, o + 0.01), P(w - 0.08, 0.45, o + 0.01), P(w - 0.08, 1.25, o + 0.01), P(0.04, 1.25, o + 0.01), panel);
        q(P(w - 0.14, 1.25, o + 0.02), P(w - 0.07, 1.25, o + 0.02), P(w - 0.07, 1.32, o + 0.02), P(w - 0.14, 1.32, o + 0.02), COLOURS.knob);
    }

    /** Whether (x, z) is inside the house's rooms (the plan's outline, either floor). */
    contains(x, z) { return this.floorAt(x, z, Infinity) > -Infinity; }

    /**
     * The door you're at, on foot at `pos` looking along `dir` (a unit Vector3), or null:
     * { text, side: 'in' | 'out' }.
     */
    prompt(pos, dir) {
        const try_ = (d, side, y) => {
            const dx = d.x - pos.x, dz = d.z - pos.z, dist = Math.hypot(dx, dz);
            if (dist > HOUSE_CONFIG.DOOR_REACH || Math.abs(pos.y - y) > 1.4) return null;
            if (dx * d.nx + dz * d.nz > 0.05) return null;          // on the far side of it
            const look = dist < 0.4 ? 1 : (dx * dir.x + dz * dir.z) / (dist * Math.hypot(dir.x, dir.z) || 1);
            if (look < 0.55) return null;
            return { side, text: side === 'in' ? 'Go inside' : 'Go outside' };
        };
        return try_(this.outsideDoor, 'in', this.floor - 0.3) || try_(this.insideDoor, 'out', this.floor);
    }

    /** Kaj's bed, when you're upstairs beside it looking at it (on foot): { text, side: 'bed' }, else null. */
    bedPrompt(pos, dir) {
        if (Math.abs(pos.y - (this.floor + F1)) > 1) return null;
        const x0 = wx(BED[0]), x1 = wx(BED[1]), z0 = wz(BED[2]), z1 = wz(BED[3]);
        const nx = Math.max(x0, Math.min(x1, pos.x)), nz = Math.max(z0, Math.min(z1, pos.z));
        if (Math.hypot(nx - pos.x, nz - pos.z) > 1.4) return null;
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, dx = cx - pos.x, dz = cz - pos.z, d = Math.hypot(dx, dz) || 1;
        if ((dx * dir.x + dz * dir.z) / (d * (Math.hypot(dir.x, dir.z) || 1)) < 0.3) return null;
        return { side: 'bed', text: 'Sleep' };
    }

    /** Kaj's desk chair when you're beside it and looking at it: { side: 'chair', text }, else null. */
    chairPrompt(pos, dir) {
        if (Math.abs(pos.y - (this.floor + F1)) > 1) return null;
        const x0 = wx(CHAIR[0]), x1 = wx(CHAIR[1]), z0 = wz(CHAIR[2]), z1 = wz(CHAIR[3]);
        const nx = Math.max(Math.min(x0, x1), Math.min(Math.max(x0, x1), pos.x)), nz = Math.max(Math.min(z0, z1), Math.min(Math.max(z0, z1), pos.z));
        if (Math.hypot(nx - pos.x, nz - pos.z) > 1.1) return null;
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, dx = cx - pos.x, dz = cz - pos.z, d = Math.hypot(dx, dz) || 1;
        if ((dx * dir.x + dz * dir.z) / (d * (Math.hypot(dir.x, dir.z) || 1)) < 0.3) return null;
        return { side: 'chair', text: 'Sit down' };
    }

    /**
     * Sitting in the chair: the seat's middle { x, y (the floor), z }, `yaw` facing away from its back (game.html's
     * fpCameraYaw, 0 looks along -z), and where you stand up (`standX`, `standZ`: in front of it, clear of it).
     */
    chairSeat() {
        const x = wx((CHAIR[0] + CHAIR[1]) / 2), z = wz((CHAIR[2] + CHAIR[3]) / 2), bx = wx((CHAIR[0] + CHAIR[1]) / 2), bz = wz(CHAIR[4]);
        let fx = x - bx, fz = z - bz;
        const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
        return { x, y: this.floor + F1, z, yaw: Math.atan2(-fx, -fz), standX: x + fx * 0.8, standZ: z + fz * 0.8 };
    }

    /**
     * The Strat's stand and amp in the living room (world): { stand: { x, y, z, yaw }, amp: { x, y, z, yaw, w, d } }. yaw
     * turns a model whose front is +z to face into the room (both look south, their backs to the wall).
     */
    guitarSpots() {
        const y = this.floor;
        return {
            stand: { x: wx(GUITAR_STAND[0]), y, z: wz(GUITAR_STAND[1]), yaw: 0 },
            amp: { x: wx((AMP_SPOT[0] + AMP_SPOT[1]) / 2), y, z: wz((AMP_SPOT[2] + AMP_SPOT[3]) / 2), yaw: 0, w: (AMP_SPOT[1] - AMP_SPOT[0]) / PX * K, d: (AMP_SPOT[3] - AMP_SPOT[2]) / PX * K },
            // the bass: both with their backs to the living room's west wall
            bass: {
                stand: { x: wx(BASS_STAND[0]), y: this.floor, z: wz(BASS_STAND[1]), yaw: Math.PI / 2 },
                amp: { x: wx((BASS_AMP[0] + BASS_AMP[1]) / 2), y: this.floor, z: wz((BASS_AMP[2] + BASS_AMP[3]) / 2), yaw: Math.PI / 2 }
            }
        };
    }

    /** Where the bass player stands while the band plays: in front of the bass amp, facing into the room (yaw 0 looks along +z). */
    bassistSpot() { return { x: wx(878), y: this.floor, z: wz(284), yaw: Math.PI / 2 }; }

    /** The drum kit: its origin and the way it faces (yaw turns the kit, whose drummer looks along -z, to look west). */
    drumSpot() { return { x: wx(DRUM_AT[0]), y: this.floor, z: wz(DRUM_AT[1]), yaw: Math.PI / 2 }; }
    /** On the drum stool: as chairSeat (you get up at the kit's north side, clear of it). */
    drumSeat() {
        return { x: wx(DRUM_AT[0]) + 0.5, y: this.floor, z: wz(DRUM_AT[1]), yaw: Math.PI / 2, standX: wx(948), standZ: wz(313), drums: true };
    }
    /** The kit when you're beside it and looking at it: { side: 'drums', text }, else null. */
    drumPrompt(pos, dir) {
        if (Math.abs(pos.y - this.floor) > 1) return null;
        const x0 = wx(DRUM_BOX[0]), x1 = wx(DRUM_BOX[1]), z0 = wz(DRUM_BOX[2]), z1 = wz(DRUM_BOX[3]);
        const nx = Math.max(x0, Math.min(x1, pos.x)), nz = Math.max(z0, Math.min(z1, pos.z));
        if (Math.hypot(nx - pos.x, nz - pos.z) > 1) return null;
        const dx = (x0 + x1) / 2 - pos.x, dz = (z0 + z1) / 2 - pos.z, d = Math.hypot(dx, dz) || 1;
        if ((dx * dir.x + dz * dir.z) / (d * (Math.hypot(dir.x, dir.z) || 1)) < 0.3) return null;
        return { side: 'drums', text: 'Sit at the drums' };
    }
    /** Whether the living room's ceiling lights are on. */
    livingLit() { return !!(this.lights && this.lights[ZONES.findIndex((Z) => Z.id === 'living')]); }

    /** Where you're standing when you get up again: beside the bed, facing it. */
    wakeSpot() {
        const x = wx(902), z = wz(134), cx = wx((BED[0] + BED[1]) / 2), cz = wz((BED[2] + BED[3]) / 2);
        return { x, y: this.floor + F1, z, yaw: Math.atan2(-(cx - x), -(cz - z)) };
    }

    /** Where `use(side)` puts you: { x, y, z, yaw } (yaw: game.html's fpCameraYaw, 0 looks along -z). */
    spot(side) {
        // (inside: in line with the middle of the stairs, which rise straight ahead)
        if (side === 'in') return { x: wx((STAIRS.x0 + STAIRS.x1) / 2 + 1.5), y: this.floor, z: this.insideDoor.z - 0.75, yaw: 0 };
        const d = this.outsideDoor;
        return { x: d.x + d.nx * 1.1, y: null, z: d.z + d.nz * 1.1, yaw: Math.atan2(-d.nx, -d.nz) };
    }

    /**
     * The windows show the world outside as it is this frame: the scene drawn from this camera into a (half-size)
     * target with the rooms, the shell (realBuildings' own group for this house, `this.shell`) and `hide` (your own
     * body) left out, and the panes show that target where they are on screen. Only while you're in the house;
     * the sun's shadow map is reused, not redrawn. Call just before the frame is rendered.
     */
    renderWindows(renderer, scene, camera, hide = []) {
        if (!this.inside || !this.windowMat) return;
        const size = renderer.getDrawingBufferSize(_size), w = Math.max(2, Math.round(size.x * 0.5)), h = Math.max(2, Math.round(size.y * 0.5));
        // only the part of the screen the panes cover is drawn (the camera narrowed to it, so the rest of the town is
        // culled too), and nothing at all when no window is in view: drawing the whole world twice halved the frame rate
        const rect = this._paneRect(camera);
        if (!rect) return;
        if (!this.windowRT) {
            this.windowRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: true });
            this.windowRT.texture.name = 'brookwood_windows';
            // drawn like the screen (tone mapped, sRGB), as speedBlur's target is: a plain target gave every material in
            // view a second program, and three.js re-resolved ~90 of them twice a frame switching between the two
            this.windowRT.isXRRenderTarget = true;
            this.windowRT.texture.colorSpace = renderer.outputColorSpace;
            this.windowMat.map = this.windowRT.texture;
            this.windowMat.needsUpdate = true;
        } else if (this.windowRT.width !== w || this.windowRT.height !== h) this.windowRT.setSize(w, h);
        const off = [this.group, this.outsideGroup, this.shell, ...hide].filter((o) => o && o.visible);
        for (const o of off) o.visible = false;
        const prev = renderer.getRenderTarget(), shadows = renderer.shadowMap.autoUpdate;
        renderer.shadowMap.autoUpdate = false;
        const W = size.x, Hs = size.y, px = Math.floor(rect[0] * W), py = Math.floor(rect[1] * Hs);
        const pw = Math.max(1, Math.ceil(rect[2] * W) - px), ph = Math.max(1, Math.ceil(rect[3] * Hs) - py);
        this.windowMat.userData.rect.value.set(px / W, py / Hs, pw / W, ph / Hs);
        const cam = this._winCam || (this._winCam = new THREE.PerspectiveCamera());
        cam.copy(camera, false);
        cam.matrixAutoUpdate = false;
        cam.matrix.copy(camera.matrixWorld);
        cam.matrixWorld.copy(camera.matrixWorld);
        cam.setViewOffset(W, Hs, px, Hs - py - ph, pw, ph);   // (view offsets count y down from the top)
        renderer.setRenderTarget(this.windowRT);
        renderer.clear();
        renderer.render(scene, cam);
        renderer.setRenderTarget(prev);
        renderer.shadowMap.autoUpdate = shadows;
        for (const o of off) o.visible = true;
    }

    /**
     * The screen box round the pane triangles you can see from the camera, as [x0, y0, x1, y1] in 0..1 (y up), or null
     * if none. Seen: in front of the camera, on your floor, and nothing of the house's own (its wall and fixture boxes)
     * between the eye and the pane (just inside its wall). A pane reaching behind the camera gives the whole screen.
     */
    _paneRect(camera) {
        const g = this.paneMesh && this.paneMesh.geometry;
        if (!g) return null;
        const pos = g.attributes.position.array;
        if (!this._panes) {
            // each triangle's centre and normal (world: the house's meshes are built in world space)
            this._panes = [];
            for (let i = 0; i < pos.length; i += 9) {
                const ax = pos[i + 3] - pos[i], ay = pos[i + 4] - pos[i + 1], az = pos[i + 5] - pos[i + 2];
                const bx = pos[i + 6] - pos[i], by = pos[i + 7] - pos[i + 1], bz = pos[i + 8] - pos[i + 2];
                let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
                const l = Math.hypot(nx, ny, nz) || 1;
                this._panes.push([(pos[i] + pos[i + 3] + pos[i + 6]) / 3, (pos[i + 1] + pos[i + 4] + pos[i + 7]) / 3, (pos[i + 2] + pos[i + 5] + pos[i + 8]) / 3, nx / l, ny / l, nz / l]);
            }
        }
        const e = camera.matrixWorld.elements, ex = e[12], ey = e[13], ez = e[14];
        const upstairs = ey > this.floor + F1;
        _vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        let x0 = 1, y0 = 1, x1 = -1, y1 = -1;
        for (let i = 0, t = 0; i < pos.length; i += 9, t++) {
            const [cx, cy, cz, nx, ny, nz] = this._panes[t];
            if ((cy > this.floor + F1) !== upstairs) continue;
            let tx0 = Infinity, ty0 = Infinity, tx1 = -Infinity, ty1 = -Infinity, behind = 0;
            for (let k = 0; k < 9; k += 3) {
                _v4.set(pos[i + k], pos[i + k + 1], pos[i + k + 2], 1).applyMatrix4(_vp);
                if (_v4.w <= 0.01) { behind++; continue; }
                const x = _v4.x / _v4.w, y = _v4.y / _v4.w;
                tx0 = Math.min(tx0, x); tx1 = Math.max(tx1, x); ty0 = Math.min(ty0, y); ty1 = Math.max(ty1, y);
            }
            if (behind === 3) continue;
            if (!behind && (tx1 < -1 || tx0 > 1 || ty1 < -1 || ty0 > 1)) continue;
            const side = (ex - cx) * nx + (ey - cy) * ny + (ez - cz) * nz > 0 ? 0.15 : -0.15;
            if (this._blocked(ex, ey, ez, cx + nx * side, cy + ny * side, cz + nz * side)) continue;
            if (behind) return [0, 0, 1, 1];
            x0 = Math.min(x0, tx0); x1 = Math.max(x1, tx1); y0 = Math.min(y0, ty0); y1 = Math.max(y1, ty1);
        }
        if (x1 <= x0 || y1 <= y0) return null;
        const c = (v) => Math.max(0, Math.min(1, v * 0.5 + 0.5));
        return [c(x0), c(y0), c(x1), c(y1)];
    }

    /** Does the segment a -> b pass through any of the house's wall / fixture boxes? */
    _blocked(ax, ay, az, bx, by, bz) {
        const dx = bx - ax, dy = by - ay, dz = bz - az, f = this.floor;
        for (const [x0, z0, x1, z1, yb, yt] of this.colliders) {
            let t0 = 0, t1 = 1;
            for (const [o, d, lo, hi] of [[ax, dx, x0, x1], [ay, dy, f + yb, f + yt], [az, dz, z0, z1]]) {
                if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { t1 = -1; break; } continue; }
                let u = (lo - o) / d, v = (hi - o) / d;
                if (u > v) { const w = u; u = v; v = w; }
                if (u > t0) t0 = u; if (v < t1) t1 = v;
                if (t0 > t1) break;
            }
            if (t0 <= t1) return true;
        }
        return false;
    }

    // ---------------------------------------------------------------- lights
    /** The rooms' materials (not the panes or the screens) take their zone's light: uZoneLight[aZone] on the colour. */
    _zoneShader() {
        this.lights = new Array(ZONES.length).fill(false);
        try { const saved = JSON.parse((typeof localStorage !== 'undefined' && localStorage.getItem(LIGHTS_KEY)) || '[]'); saved.forEach((on, i) => { if (i < ZONES.length) this.lights[i] = !!on; }); } catch (e) { /* none saved */ }
        this.lampK = this.lights.map((on) => (on ? 1 : 0));
        this.zoneUniform = { value: Array.from({ length: LIT + 1 }, () => new THREE.Vector3(1, 1, 1)) };
        for (const [key, m] of Object.entries(this.materials)) {
            if (key === 'pane' || key === 'light') continue;
            m.onBeforeCompile = (sh) => {
                sh.uniforms.uZoneLight = this.zoneUniform;
                sh.vertexShader = `attribute float aZone;\nuniform vec3 uZoneLight[${LIT + 1}];\nvarying vec3 vZoneLight;\n` +
                    sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvZoneLight = uZoneLight[int(aZone + 0.5)];');
                sh.fragmentShader = 'varying vec3 vZoneLight;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n\tdiffuseColor.rgb *= vZoneLight;');
            };
            m.customProgramCacheKey = () => 'brookwood-zone-v1';
        }
    }

    /** Each vertex's zone: the zone whose rectangle (on its floor) the triangle's middle is in, else the nearest one. */
    _zonesOf(pos, key) {
        const out = new Float32Array(pos.length / 3);
        if (key === 'pane' || key === 'light' || key === 'outside') return out.fill(LIT);
        for (let i = 0; i < pos.length; i += 9) {
            const x = (pos[i] + pos[i + 3] + pos[i + 6]) / 3, y = (pos[i + 1] + pos[i + 4] + pos[i + 7]) / 3, z = (pos[i + 2] + pos[i + 5] + pos[i + 8]) / 3;
            const f = y - this.floor >= F1 - 0.05 ? 2 : 1, X = px(x), Y = py(z);
            let best = 0, bestD = Infinity;
            ZONES.forEach((Z, zi) => {
                if (Z.f !== f) return;
                for (const [x0, x1, y0, y1] of Z.rects) {
                    const d = Math.hypot(Math.max(x0 - X, 0, X - x1), Math.max(y0 - Y, 0, Y - y1));
                    if (d < bestD) { bestD = d; best = zi; }
                }
            });
            out.fill(best, i / 3, i / 3 + 3);
        }
        return out;
    }

    /** A light switch on the wall by each room's door: a plate and its rocker (which flips), 1.2 m up. */
    _buildSwitches() {
        this.switches = [];
        const plateMat = new THREE.MeshBasicMaterial({ color: 0xb9b6ae }), rockerMat = new THREE.MeshBasicMaterial({ color: 0xd8d5ce });
        const plateGeo = new THREE.BoxGeometry(0.075, 0.115, 0.012), rockerGeo = new THREE.BoxGeometry(0.022, 0.045, 0.012);
        ZONES.forEach((Z, i) => {
            const [sx, sy, nx, ny] = Z.sw, base = this.floor + (Z.f === 2 ? F1 : 0);
            const g = new THREE.Group();
            g.position.set(wx(sx) + nx * (T / 2 + 0.006), base + 1.2, wz(sy) + ny * (T / 2 + 0.006));
            g.rotation.y = Math.atan2(nx, ny);                       // (its front, +z, faces into the room)
            const rocker = new THREE.Mesh(rockerGeo, rockerMat);
            rocker.position.z = 0.008;
            g.add(new THREE.Mesh(plateGeo, plateMat), rocker);
            g.name = 'light_switch_' + Z.id;
            this.group.add(g);
            this.switches.push({ zone: i, g, rocker, base, n: [nx, ny] });
            this._setRocker(i);
        });
    }

    _setRocker(i) { const sw = this.switches && this.switches[i]; if (sw) sw.rocker.rotation.x = this.lights[i] ? -0.35 : 0.35; }

    /** The light switch you're at and looking at (in the house): { side: 'switch', zone, text }, else null. */
    switchPrompt(pos, dir) {
        if (!this.switches || !this.inside) return null;
        let best = null, bestD = 1.4;
        for (const sw of this.switches) {
            if (Math.abs(pos.y - sw.base) > 1) continue;
            const p = sw.g.position, dx = p.x - pos.x, dz = p.z - pos.z, d = Math.hypot(dx, dz);
            if (d > bestD) continue;
            // in front of it (on the room's side), looking at it
            if (dx * sw.n[0] + dz * sw.n[1] > 0.05) continue;
            if ((dx * dir.x + dz * dir.z) / ((d || 1) * (Math.hypot(dir.x, dir.z) || 1)) < 0.55) continue;
            best = sw; bestD = d;
        }
        if (!best) return null;
        const on = this.lights[best.zone];
        return { side: 'switch', zone: best.zone, text: `Lights ${on ? 'off' : 'on'} (${ZONES[best.zone].name})` };
    }

    /** Flips zone i's lights (saved). Returns whether they're on now. */
    toggleLight(i, on = !this.lights[i]) {
        if (!(i >= 0 && i < ZONES.length)) return false;
        this.lights[i] = !!on;
        this._setRocker(i);
        try { if (typeof localStorage !== 'undefined') localStorage.setItem(LIGHTS_KEY, JSON.stringify(this.lights)); } catch (e) { /* full / private */ }
        return this.lights[i];
    }

    /** Shows the rooms only while the camera is in the house; lights them by the time of day and their switches. */
    update(cameraPos, darkness = 0) {
        if (!this.built) return;
        if (this.zoneUniform) {
            const now = typeof performance !== 'undefined' ? performance.now() : Date.now(), dt = Math.min(0.1, (now - (this._lt || now)) / 1000);
            this._lt = now;
            const c = [0, 0, 0];
            ZONES.forEach((Z, i) => {
                // (on in a blink, off a touch slower, as a bulb does)
                this.lampK[i] += ((this.lights[i] ? 1 : 0) - this.lampK[i]) * Math.min(1, dt * (this.lights[i] ? 30 : 14));
                zoneLight(darkness, Z.win, this.lampK[i], c);
                this.zoneUniform.value[i].set(c[0], c[1], c[2]);
            });
        }
        const inside = this.floorAt(cameraPos.x, cameraPos.z, cameraPos.y) > -Infinity && cameraPos.y > this.floor - 0.5 && cameraPos.y < this.floor + F1 + H + 0.3;
        this.inside = inside;
        this.group.visible = inside;
        if (this.materials) {
            // (the panes' vertex colour is the day sky: the material's colour scales it towards the night's)
            const day = _day.set(COLOURS.pane), c = _sky.copy(day).lerp(_night, darkness);
            this.materials.pane.color.setRGB(c.r / day.r, c.g / day.g, c.b / day.b);
        }
    }

    stats() {
        return { lights: this.lights ? ZONES.map((Z, i) => (this.lights[i] ? Z.id : null)).filter(Boolean) : [], built: this.built, floor: this.floor, colliders: this.colliders.length, inside: this.inside, meshes: this.group ? this.group.children.length : 0 };
    }
}
