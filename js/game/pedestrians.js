/**
 * js/game/pedestrians.js
 *
 * Pedestrian NPCs for Kaj Simulator:
 * - Look: jointed low-poly people (head, hair or cap, torso, arms with elbows, legs with knees,
 *   shoes, optional skirt/backpack) with randomized skin, hair, clothing and build. Every body
 *   part type is one InstancedMesh, so the whole crowd costs ~15 draw calls.
 * - Routines: walkers follow routes between stops over the sidewalk graph (A*), keep to the
 *   right, stop at the curb and look both ways, and only cross once no car is coming. Along the
 *   way they may sit on a lawn chair, café chair or bench, or join a group hanging out on grass.
 *   Others start out already seated or in groups.
 * - Population: people stream in around the player (out of view) anywhere on the map and are
 *   removed once far away, so every neighbourhood has life without simulating the whole city.
 *
 * - Districts (districts.js): who is out, how many and what they're up to depends on the part of
 *   town and the time of day; the scenes themselves (picnics, beer pong, bar lines, fights,
 *   arrests, dog walks...) live in pedestrianScenes.js.
 *
 * Ped objects keep the fields the rest of the game relies on (mesh, position, state, hp, isDead,
 * velocity, speed, fleeTimer, talkTimer, walkPhase, index, mesh.userData.leftLeg/rightLeg), so
 * shooting, ragdolls, carjacking and dialog work unchanged. `ped.mesh` is a transform rig that
 * the instanced renderer reads every frame.
 */

import * as THREE from 'three';
import { BodyRagdoll } from './bodyRagdoll.js';
import { arms, cycleLength, gait, glanceAt, head, lookAbout, newBody, settle, stand } from './npcBody.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WALK_EDGE, FURNITURE } from './cityNav.js';
import { DOOR_KIND, districtAt, districtProfile, pickTable, pickWeighted } from './districts.js';
import { SceneDirector, PROP_PARTS, PartyMusic } from './pedestrianScenes.js';
import { lerpAngle } from './camera.js';
import { anchorInstances } from './renderAnchor.js';
import { resetRig } from './avatarPose.js';
import { tieDyeTexture, ARM_LOOK } from './vmArms.js';

/**
 * Kaj (the player's own body, wherever it's drawn): a young man with messy blonde hair and a yellow beard in a tie-dye T-shirt and jeans. The shirt's
 * torso and short sleeves are the renderer's `tieTorso` / `tieArm` parts (textured), the forearms bare.
 */
export const KAJ_LOOK = { skin: 0xd8b07c, hair: ARM_LOOK.hair, beard: 0xe8c23c, jeans: 0x2c3a52, shoes: 0x1c1c1c };
export function dressAsKaj(rig) {
    const B = rig.bindings;
    for (let i = B.length - 1; i >= 0; i--) if (['skirt', 'backpack', 'hairLong', 'cap', 'hairShort', 'capBrim'].includes(B[i].part)) B.splice(i, 1);
    for (const b of B) {
        b.color = b.color.clone();   // (parts share one skin colour: painting the legs turned the face navy)
        if (b.part === 'torso') { b.part = 'tieTorso'; b.color.setHex(0xffffff); }
        else if (b.part === 'upperArm') { b.part = 'tieArm'; b.color.setHex(0xffffff); }
        else if (b.part === 'forearm' || b.part === 'head' || b.part === 'hand') b.color.setHex(KAJ_LOOK.skin);
        else if (b.part === 'pelvis' || b.part === 'thigh' || b.part === 'shin') b.color.setHex(KAJ_LOOK.jeans);
        else if (b.part === 'shoe') b.color.setHex(KAJ_LOOK.shoes);
    }
    B.push({ part: 'hairMessy', joint: rig.neck, color: new THREE.Color(KAJ_LOOK.hair) }, { part: 'beard', joint: rig.neck, color: new THREE.Color(KAJ_LOOK.beard) });
    return rig;
}

const HELD_MODES = ['', 'drag', 'neck', 'pin', 'mount'];
const DOWN_POSES = ['back', 'front', 'side', 'wall'];

/**
 * A person's fight state for the network (netWorld.js): [held mode, lying, down pose, down age,
 * getting up, face damage, head gone, hp, slumped against a wall] or 0 when there's nothing to tell.
 */
export function brawlRecord(ped) {
    const ai = ped.ai || {};
    const held = ped.state === 'held' && ai.held;
    const down = ped.state === 'downed';
    const face = ped.faceDmg || 0;
    if (!held && !down && !face && !ped.headGone && !ai.wallSlump && !ped.limbsGone) return 0;
    return [
        held ? Math.max(0, HELD_MODES.indexOf(ai.held.mode)) : 0, held && ai.held.lying ? 1 : 0,
        Math.max(0, DOWN_POSES.indexOf(ai.downPose || 'back')), Math.round(Math.min(1, ai.downAge || 0) * 10),
        Math.round((ai.getUp || 0) * 10), Math.round(face * 10), ped.headGone ? 1 : 0, Math.max(0, Math.round(ped.hp || 0)),
        ai.wallSlump ? 1 : 0, ped.limbsGone || 0
    ];
}

/** The numbers of a hit worth sending over the network. */
export function pickHit(hit) {
    const out = {};
    for (const k of ['x', 'y', 'z', 'dirX', 'dirY', 'dirZ', 'damage', 'side', 'knock', 'power']) if (Number.isFinite(hit[k])) out[k] = Math.round(hit[k] * 100) / 100;
    if (hit.explosive) out.explosive = true;
    if (typeof hit.move === 'string' && /^[a-z]{1,10}$/.test(hit.move)) out.move = hit.move;
    return out;
}

export const PED_CONFIG = Object.freeze({
    // Population targets around the player (scaled down on phones/tablets)
    WALKERS: 34,
    SITTERS: 14,
    GROUP_PEOPLE: 16,
    STREET_SCENE_PEOPLE: 14,    // people in sidewalk scenes (smoking, bar lines, fights...) at density 1
    LOW_SPEC_SCALE: 0.55,
    CAPACITY: 190,
    DENSITY_MIN: 0.12,          // district population multipliers are clamped to this range
    DENSITY_MAX: 4.2,
    PATROL_CHANCE: 0.004,       // per population tick, scaled by the district's `patrol`
    DOOR_RANGE: 220,

    SPAWN_MIN: 45,
    SPAWN_MAX: 150,
    SPAWN_IN_VIEW_MIN: 115,     // closer than this, new people only appear outside the camera view
    INITIAL_SPAWN_MIN: 6,
    DESPAWN_RADIUS: 190,
    BODY_DESPAWN_RADIUS: 140,
    TELEPORT_DIST: 120,         // player moved this far in one tick -> refill freely
    POPULATION_INTERVAL: 0.25,
    MAX_SPAWNS_PER_TICK: 3,
    RENDER_DISTANCE: 220,

    // Routines
    ROUTE_MIN: 70,
    ROUTE_MAX: 230,
    PATHS_PER_FRAME: 3,
    SEAT_SEARCH_RADIUS: 45,
    GROUP_SEARCH_RADIUS: 55,
    WALK_SPEED_MIN: 1.15,
    WALK_SPEED_MAX: 1.55,
    JOG_SPEED: 2.9,
    TURN_RATE: 7.0,

    // Street crossing
    CAR_SIGHT_RANGE: 75,
    CROSS_SAFE_TIME: 0.6,       // seconds the road must look clear before stepping off the curb
    CROSS_GIVE_UP: 28,          // seconds of waiting before picking a different route

    FURNITURE_RADIUS: 240,
    FURNITURE_REBUILD_DIST: 25
});

const TWO_PI = Math.PI * 2;
const RAG_JOINTS = ['body', 'torso', 'neck', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'legL', 'legR', 'kneeL', 'kneeR', 'ankleL', 'ankleR'];
const RAG_WAKE = 0.75;     // seconds from lying as they fell to moving again
const _rq = new THREE.Quaternion(), _rv = new THREE.Vector3();
const ALL_DOORS = Object.values(DOOR_KIND);

function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function pick(rand, arr) {
    return arr[Math.floor(rand() * arr.length) % arr.length];
}

function smooth01(x) {
    x = Math.max(0, Math.min(1, x));
    return x * x * (3 - 2 * x);
}

function angleDiff(a, b) {
    let d = (b - a) % TWO_PI;
    if (d > Math.PI) d -= TWO_PI;
    if (d < -Math.PI) d += TWO_PI;
    return d;
}

// ================================================================================================
// Appearance
// ================================================================================================
const SKIN_TONES = [0xf6d7c3, 0xeac0a0, 0xe0ac69, 0xd9a47c, 0xc68642, 0xa0673f, 0x8d5524, 0x6b4226, 0x4e3020];
const HAIR_COLORS = [0x1b1410, 0x1b1410, 0x2e1f14, 0x4a3020, 0x6b4a2b, 0xa87b4f, 0xd8b878, 0x8c8c8c, 0xd0d0d0, 0x7a2e1a];
const SHIRT_COLORS = [
    0x2b5797, 0xb91d47, 0x1e7145, 0xe3a21a, 0x603cba, 0xda532c, 0xf2f2f2, 0xe8e2d0, 0x333333, 0x7fa7c9,
    0xf08080, 0x2f4f4f, 0xd4a017, 0x8fbc8f, 0xc71585, 0x4682b4, 0x9b2d30, 0x556b2f, 0xffb6c1, 0x20b2aa
];
const PANTS_COLORS = [0x1f2a44, 0x2c3e50, 0x3b3b3b, 0x5a4632, 0x7d6b4f, 0xc2b280, 0x4b5320, 0x202020, 0x6a7b8c, 0x31476b];
const SHOE_COLORS = [0x1a1a1a, 0xf2f2f2, 0x5a3a22, 0x8b0000, 0x2a3d66, 0x777777];
const ACCENT_COLORS = [0xc0392b, 0x2980b9, 0x27ae60, 0xf39c12, 0x8e44ad, 0x2c3e50, 0xe67e22, 0x16a085, 0xbdc3c7];

// Who people are in each district (districts.js `looks`)
const STYLE_SHIRTS = {
    // BGSU orange and brown turn up a lot around campus
    student: SHIRT_COLORS.concat([0xfe5000, 0xfe5000, 0x4f2c1d, 0x4f2c1d, 0x9a9a9a, 0x1c2e4a]),
    partier: [0xff2d55, 0x111111, 0x111111, 0xffffff, 0xff9f0a, 0x5856d6, 0x34c759, 0xff375f, 0x0a84ff, 0xffd60a, 0xfe5000, 0xe8e2d0],
    older: [0x8b7d6b, 0x556b2f, 0x6b5b95, 0x9e9e9e, 0xbfa58a, 0x2f4f4f, 0x7a6a5a, 0xd8cfc4, 0x9fb7cf, 0xc9b79c],
    worker: [0xf2f2f2, 0xdfe8f2, 0x1f3a5f, 0x3b3b3b, 0x2b5797, 0xff7a00, 0x6a7b8c],
    athlete: [0xff3b30, 0x00c7be, 0xffcc00, 0x5ac8fa, 0x111111, 0xaf52de, 0xf2f2f2, 0xfe5000]
};
const OLD_HAIR = [0x8c8c8c, 0xb0b0b0, 0xd0d0d0, 0xe8e8e8, 0x6b6b6b, 0x4a3020];

function makeLook(seed, style = 'adult') {
    const rand = mulberry32(seed * 2654435761 + 17);
    const femme = rand() < 0.5;
    const skin = pick(rand, SKIN_TONES);
    const hairRoll = rand();
    const old = style === 'older';
    let hairStyle = femme
        ? (hairRoll < 0.72 ? 'long' : hairRoll < 0.95 ? 'short' : 'none')
        : (hairRoll < 0.12 ? 'none' : hairRoll < 0.9 ? 'short' : 'long');
    if (old && hairStyle === 'long' && rand() < 0.6) hairStyle = 'short';
    if (old && !femme && rand() < 0.3) hairStyle = 'none';
    let hat = rand() < (femme ? 0.1 : 0.22);
    const lowerRoll = rand();
    let skirt = femme && lowerRoll < 0.3;
    let shorts = !skirt && lowerRoll > 0.78;
    let shirt = pick(rand, STYLE_SHIRTS[style] || SHIRT_COLORS);
    let pants = skirt ? pick(rand, ACCENT_COLORS.concat(PANTS_COLORS)) : pick(rand, PANTS_COLORS);
    let shoes = pick(rand, SHOE_COLORS);
    let longSleeves = rand() < 0.4;
    let backpack = rand() < 0.14;
    switch (style) {
        case 'student':
            backpack = rand() < 0.55;
            longSleeves = rand() < 0.55; // hoodies
            shorts = shorts || (!skirt && rand() < 0.2);
            break;
        case 'partier':
            backpack = false;
            hat = rand() < 0.15;
            if (femme && rand() < 0.35) {
                skirt = true;
                shorts = false;
            }
            longSleeves = rand() < 0.2;
            break;
        case 'older':
            backpack = false;
            longSleeves = rand() < 0.75;
            skirt = femme && rand() < 0.2;
            shorts = !skirt && rand() < 0.12;
            pants = pick(rand, [0x5a4632, 0x7d6b4f, 0xc2b280, 0x3b3b3b, 0x6a7b8c, 0x1f2a44]);
            break;
        case 'worker':
            backpack = false;
            longSleeves = rand() < 0.7;
            skirt = false;
            shorts = false;
            pants = pick(rand, [0x1f2a44, 0x202020, 0x3b3b3b, 0x5a4632, 0xc2b280]);
            shoes = pick(rand, [0x1a1a1a, 0x5a3a22]);
            break;
        case 'athlete':
            backpack = false;
            skirt = false;
            shorts = true;
            longSleeves = rand() < 0.15;
            hat = rand() < 0.3;
            shoes = pick(rand, [0xf2f2f2, 0xff3b30, 0x2a3d66, 0x1a1a1a]);
            pants = pick(rand, [0x111111, 0x2c3e50, 0x31476b, 0x555555]);
            break;
        case 'snag':
            // Snag drivers: red hoodie, black pants, a red bike helmet (snag.js)
            shirt = 0xc8221d;
            pants = 0x121212;
            shoes = 0x1a1a1a;
            longSleeves = true;
            skirt = false;
            shorts = false;
            backpack = false;
            hat = false;
            break;
        case 'medic':
            // Paramedics (ambulance.js): navy uniform, black boots
            shirt = 0x1d2c52;
            pants = 0x161d30;
            shoes = 0x111111;
            longSleeves = false;
            skirt = false;
            shorts = false;
            backpack = false;
            hat = false;
            break;
        case 'bouncer':
            shirt = 0x111111;
            pants = 0x111111;
            longSleeves = false;
            skirt = false;
            shorts = false;
            backpack = false;
            hat = false;
            break;
        default:
            break;
    }
    return {
        style,
        skin,
        hair: old ? pick(rand, OLD_HAIR) : pick(rand, HAIR_COLORS),
        hairStyle,
        hat,
        helmet: style === 'snag' ? 0xd32f2f : 0,
        cap: style === 'student' && rand() < 0.4 ? 0xfe5000 : pick(rand, ACCENT_COLORS),
        shirt,
        longSleeves,
        pants,
        skirt,
        shorts,
        shoes,
        backpack,
        pack: pick(rand, ACCENT_COLORS),
        height: ((femme ? 0.93 : 0.98) + rand() * 0.1) * (old ? 0.97 : 1) * (style === 'bouncer' ? 1.06 : 1),
        width: (0.9 + rand() * 0.22) * (style === 'bouncer' ? 1.15 : 1)
    };
}

/**
 * A uniformed officer on the same body as everyone else (`armed`: gun in hand).
 * `unit` is the police tier's kit (police.js POLICE_UNITS): 'police' (cap, badge), 'swat' (black
 * gear, helmet and goggles, plate carrier with SWAT on the back), 'soldier' (camo, helmet, vest),
 * 'agent' (FBI windbreaker and cap); `gun` is what they carry ('pistol', 'rifle', 'smg',
 * 'shotgun', 'tube', 'ray').
 */
const UNIT_LOOKS = {
    police: { shirt: 0x142542, pants: 0x0f1828, shoes: 0x111111 },
    swat: { shirt: 0x17191d, pants: 0x1b1d22, shoes: 0x0b0b0b, gloves: 0x111111 },
    soldier: { shirt: 0x56613b, pants: 0x5b603d, shoes: 0x3a2c1e, gloves: 0x6b5d45 },
    agent: { shirt: 0x14203f, pants: 0x9a8a63, shoes: 0x2a1d12 }   // navy raid jacket, khakis
};
function makePoliceLook(seed, armed = true, unit = 'police', gun = 'pistol') {
    const look = makeLook(seed);
    const u = UNIT_LOOKS[unit] || UNIT_LOOKS.police;
    return Object.assign(look, {
        police: true,
        unit: UNIT_LOOKS[unit] ? unit : 'police',
        gun: gun || 'pistol',
        gloves: u.gloves || null,
        armed,
        hairStyle: look.hairStyle === 'long' || unit !== 'police' ? 'none' : look.hairStyle, // tucked under the cap / helmet
        hat: false,
        shirt: u.shirt,
        longSleeves: true,
        pants: u.pants,
        skirt: false,
        shorts: false,
        shoes: u.shoes,
        backpack: false,
        height: 0.98 + (look.height - 0.93) * 0.6,
        width: Math.max(1.0, look.width) * (unit === 'swat' ? 1.06 : 1)
    });
}

// Blocky 3 x 5 letters for the backs of vests and jackets (`#` = a filled cell)
const GLYPHS = {
    F: ['###', '#..', '##.', '#..', '#..'],
    B: ['##.', '#.#', '##.', '#.#', '##.'],
    I: ['###', '.#.', '.#.', '.#.', '###'],
    S: ['###', '#..', '###', '..#', '###'],
    W: ['#.#', '#.#', '#.#', '###', '#.#'],
    A: ['.#.', '#.#', '###', '#.#', '#.#'],
    T: ['###', '.#.', '.#.', '.#.', '.#.']
};
/**
 * Letters as merged boxes on a plane facing +z (`dir` 1, read from the front) or -z (`dir` -1,
 * read from behind), centred on (cx, cy) at depth z, each letter `h` tall.
 */
function letterGeo(text, cx, cy, z, h, dir = 1) {
    const px = h / 5, gap = px;
    const width = text.length * 3 * px + (text.length - 1) * gap;
    const boxes = [];
    // Read left to right: towards +x from the front, towards -x from behind
    const xs = (u) => (dir > 0 ? cx - width / 2 + u : cx + width / 2 - u);
    for (let i = 0; i < text.length; i++) {
        const g = GLYPHS[text[i]];
        if (!g) continue;
        for (let r = 0; r < 5; r++) {
            for (let c = 0; c < 3; c++) {
                if (g[r][c] !== '#') continue;
                const u = i * (3 * px + gap) + (c + 0.5) * px;
                boxes.push(box(px * 1.02, px * 1.02, 0.008, xs(u), cy + (2 - r) * px, z));
            }
        }
    }
    return mergeGeometries(boxes);
}

// ================================================================================================
// Geometry (each part is built relative to the joint it hangs from)
// ================================================================================================
function box(w, h, d, x = 0, y = 0, z = 0, rotX = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rotX) g.rotateX(rotX);
    g.translate(x, y, z);
    return g;
}

function taper(geo, yCut, sx, sz = 1) {
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        if (pos.getY(i) < yCut) {
            pos.setX(i, pos.getX(i) * sx);
            pos.setZ(i, pos.getZ(i) * sz);
        }
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
}

const _BRUISED = new THREE.Color(0x8a2c3a);
const LIMB_BITS = { armL: 1, armR: 2, legL: 4, legR: 8 };

function buildPartGeometries() {
    return {
        torso: taper(box(0.42, 0.56, 0.23, 0, 0.28, 0), 0.12, 0.86, 0.95),
        pelvis: box(0.38, 0.2, 0.235, 0, -0.02, 0),
        head: mergeGeometries([
            box(0.11, 0.09, 0.11, 0, 0.03, 0),          // neck
            box(0.22, 0.25, 0.23, 0, 0.2, 0),           // head
            box(0.04, 0.05, 0.04, 0, 0.18, 0.13),       // nose
            box(0.03, 0.06, 0.05, 0.118, 0.2, 0),       // ears
            box(0.03, 0.06, 0.05, -0.118, 0.2, 0)
        ]),
        eyes: mergeGeometries([
            box(0.042, 0.034, 0.012, 0.052, 0.225, 0.117),
            box(0.042, 0.034, 0.012, -0.052, 0.225, 0.117)
        ]),
        hairShort: mergeGeometries([
            box(0.236, 0.06, 0.246, 0, 0.345, 0),
            box(0.236, 0.17, 0.05, 0, 0.255, -0.1),
            box(0.022, 0.09, 0.2, 0.118, 0.3, -0.01),
            box(0.022, 0.09, 0.2, -0.118, 0.3, -0.01)
        ]),
        // Kaj's: messy (tufts sticking up and out every which way, a ragged fringe) and a full beard
        hairMessy: mergeGeometries([
            box(0.242, 0.055, 0.252, 0, 0.345, 0),
            box(0.242, 0.16, 0.05, 0, 0.26, -0.105),
            box(0.026, 0.1, 0.21, 0.12, 0.3, -0.01),
            box(0.026, 0.1, 0.21, -0.12, 0.3, -0.01),
            ...[[0.06, 0.38, 0.05, 0.5, 0.3], [-0.05, 0.385, 0.02, -0.4, 0.5], [0.0, 0.39, -0.06, 0.3, -0.2], [0.09, 0.37, -0.07, 0.2, 0.9],
                [-0.09, 0.372, -0.05, -0.3, -0.8], [0.03, 0.385, 0.09, 0.9, 0.1], [-0.07, 0.37, 0.08, 0.7, -0.5], [0.11, 0.35, 0.04, 0.1, 1.2],
                [-0.115, 0.35, -0.02, -0.2, -1.2], [0.0, 0.33, -0.13, -0.9, 0.2], [0.07, 0.31, -0.13, -1.1, 0.6], [-0.06, 0.32, -0.13, -1.0, -0.4]]
                .map(([x, y, z, rx, rz]) => { const g = new THREE.BoxGeometry(0.05, 0.075, 0.045); g.rotateX(rx); g.rotateZ(rz); g.translate(x, y, z); return g; }),
            // the fringe: uneven strands over the forehead
            ...[[-0.08, 0.06], [-0.035, 0.085], [0.01, 0.05], [0.055, 0.09], [0.095, 0.065]]
                .map(([x, len]) => { const g = new THREE.BoxGeometry(0.045, len, 0.03); g.rotateX(-0.35); g.rotateZ(x * 2); g.translate(x, 0.345 - len / 2, 0.112); return g; })
        ]),
        beard: mergeGeometries([
            box(0.2, 0.075, 0.04, 0, 0.115, 0.12),        // chin
            box(0.17, 0.035, 0.11, 0, 0.088, 0.075),      // under the jaw
            box(0.032, 0.12, 0.13, 0.106, 0.15, 0.055),   // along the jaw, up to the ears
            box(0.032, 0.12, 0.13, -0.106, 0.15, 0.055),
            box(0.1, 0.024, 0.022, 0, 0.157, 0.126),      // moustache
            box(0.05, 0.05, 0.03, 0, 0.085, 0.13)         // a little longer at the point
        ]),
        hairLong: mergeGeometries([
            box(0.24, 0.06, 0.25, 0, 0.345, 0),
            box(0.25, 0.4, 0.065, 0, 0.15, -0.11),
            box(0.03, 0.27, 0.13, 0.122, 0.21, -0.05),
            box(0.03, 0.27, 0.13, -0.122, 0.21, -0.05)
        ]),
        cap: mergeGeometries([
            box(0.246, 0.09, 0.256, 0, 0.35, 0),
            box(0.23, 0.02, 0.13, 0, 0.312, 0.175)
        ]),
        upperArm: box(0.11, 0.3, 0.12, 0, -0.14, 0),
        forearm: box(0.095, 0.25, 0.105, 0, -0.125, 0),
        hand: box(0.085, 0.09, 0.06, 0, -0.295, 0.005),
        thigh: box(0.155, 0.47, 0.17, 0, -0.225, 0),
        shin: box(0.13, 0.4, 0.145, 0, -0.2, 0),
        shoe: box(0.125, 0.075, 0.25, 0, -0.0225, 0.035),
        skirt: taper(box(0.46, 0.42, 0.31, 0, -0.2, 0), -0.05, 1.0, 1.0),
        backpack: box(0.3, 0.36, 0.13, 0, 0.3, -0.18),
        // A beaten face, in stages (PedestrianSystem.bruiseFace): a bloody nose and mouth, swelling,
        // split brow and cheek, then a smashed face with the nose knocked sideways
        faceBlood: mergeGeometries([
            box(0.03, 0.06, 0.008, 0, 0.13, 0.121),
            box(0.09, 0.018, 0.008, 0, 0.115, 0.12),
            box(0.02, 0.04, 0.008, 0.015, 0.095, 0.119)
        ]),
        faceSwell: mergeGeometries([
            box(0.065, 0.05, 0.03, 0.052, 0.232, 0.12),
            box(0.08, 0.03, 0.025, -0.045, 0.272, 0.115),
            box(0.055, 0.06, 0.035, -0.075, 0.165, 0.11)
        ]),
        faceGash: mergeGeometries([
            box(0.07, 0.014, 0.006, -0.045, 0.27, 0.13),
            box(0.02, 0.08, 0.006, -0.04, 0.22, 0.125),
            box(0.014, 0.05, 0.006, 0.085, 0.18, 0.12)
        ]),
        faceMash: mergeGeometries([
            box(0.2, 0.1, 0.008, 0, 0.135, 0.122),
            box(0.05, 0.045, 0.05, 0.028, 0.175, 0.135),
            box(0.21, 0.03, 0.01, 0, 0.232, 0.127)
        ]),
        shirtBlood: mergeGeometries([                   // on the torso
            box(0.16, 0.3, 0.008, 0.02, 0.38, 0.12),
            box(0.08, 0.12, 0.008, -0.06, 0.22, 0.115)
        ]),
        // What a point-blank shot leaves of a head: a ragged stump, the back of the skull and the jaw
        headGore: mergeGeometries([
            box(0.13, 0.07, 0.13, 0, 0.075, 0),
            box(0.06, 0.05, 0.05, 0.04, 0.12, 0.03),
            box(0.05, 0.07, 0.04, -0.05, 0.11, -0.02),
            box(0.035, 0.04, 0.03, 0, 0.13, 0.05)
        ]),
        skullStub: mergeGeometries([
            box(0.2, 0.1, 0.07, 0, 0.15, -0.08),
            box(0.14, 0.045, 0.09, 0, 0.1, 0.05)
        ]),
        // An arm or leg torn off (goreLimb): a ragged stump at the shoulder / hip with the bone sticking out
        limbStub: mergeGeometries([
            box(0.14, 0.08, 0.15, 0, -0.04, 0),
            box(0.06, 0.05, 0.07, 0.03, -0.09, 0.02),
            box(0.05, 0.04, 0.05, -0.04, -0.085, -0.03)
        ]),
        boneStub: mergeGeometries([
            box(0.045, 0.1, 0.045, 0, -0.12, 0),
            box(0.06, 0.03, 0.055, 0, -0.17, 0)
        ]),
        // Police kit: peaked cap (crown + black visor), gold badge, service pistol in the right hand
        policeHat: mergeGeometries([
            box(0.26, 0.1, 0.27, 0, 0.36, 0),
            box(0.3, 0.04, 0.3, 0, 0.42, 0)
        ]),
        capBrim: box(0.24, 0.025, 0.12, 0, 0.315, 0.17),
        badge: box(0.07, 0.08, 0.02, 0.1, 0.42, 0.12),
        pistol: mergeGeometries([
            box(0.045, 0.2, 0.07, 0, -0.06, 0.0),     // slide/barrel along the forearm
            box(0.04, 0.05, 0.1, 0, 0.02, 0.045)      // grip
        ]),
        // Higher tiers' kit (police.js POLICE_UNITS). Guns hang off the gun hand like the pistol:
        // local -y is the muzzle end, -z is down while aiming.
        rifle: mergeGeometries([
            box(0.05, 0.42, 0.075, 0, -0.14, 0),      // receiver + handguard
            box(0.024, 0.26, 0.024, 0, -0.46, 0.012), // barrel
            box(0.045, 0.2, 0.095, 0, 0.16, -0.012),  // stock to the shoulder
            box(0.036, 0.07, 0.13, 0, -0.08, -0.09),  // magazine
            box(0.02, 0.1, 0.03, 0, -0.1, 0.05)       // optic rail
        ]),
        smg: mergeGeometries([
            box(0.05, 0.3, 0.075, 0, -0.1, 0),
            box(0.024, 0.08, 0.024, 0, -0.29, 0.01),
            box(0.034, 0.06, 0.15, 0, -0.04, -0.1),
            box(0.03, 0.14, 0.05, 0, 0.1, -0.01)
        ]),
        shotgun: mergeGeometries([
            box(0.05, 0.62, 0.06, 0, -0.22, 0),
            box(0.055, 0.18, 0.07, 0, -0.3, -0.03),   // pump
            box(0.045, 0.22, 0.09, 0, 0.17, -0.015)
        ]),
        tube: mergeGeometries([                         // RPG launcher on the shoulder
            box(0.12, 1.0, 0.12, 0, -0.18, 0.02),
            box(0.16, 0.18, 0.16, 0, -0.62, 0.02),     // warhead
            box(0.04, 0.12, 0.1, 0, -0.02, -0.08)
        ]),
        rayGun: mergeGeometries([                       // FBI ray gun: chunky body, cooling rings
            box(0.07, 0.2, 0.09, 0, -0.07, 0),
            box(0.1, 0.025, 0.1, 0, -0.12, 0),
            box(0.1, 0.025, 0.1, 0, -0.17, 0),
            box(0.1, 0.025, 0.1, 0, -0.22, 0),
            box(0.045, 0.06, 0.1, 0, 0.03, 0.05)
        ]),
        rayTip: box(0.05, 0.06, 0.05, 0, -0.27, 0),    // its glowing emitter
        helmet: mergeGeometries([
            box(0.27, 0.11, 0.285, 0, 0.335, -0.005),
            box(0.29, 0.06, 0.3, 0, 0.27, -0.01),
            box(0.03, 0.09, 0.2, 0.14, 0.22, -0.02),
            box(0.03, 0.09, 0.2, -0.14, 0.22, -0.02),
            box(0.26, 0.05, 0.05, 0, 0.215, -0.13)
        ]),
        goggles: box(0.22, 0.055, 0.03, 0, 0.228, 0.122),
        vest: mergeGeometries([
            box(0.45, 0.36, 0.275, 0, 0.34, 0),
            box(0.34, 0.09, 0.045, 0, 0.2, 0.148),     // mag pouches
            box(0.1, 0.12, 0.04, 0.12, 0.42, 0.148)    // radio
        ]),
        swatBack: letterGeo('SWAT', 0, 0.36, -0.142, 0.075, -1),
        fbiBack: letterGeo('FBI', 0, 0.36, -0.122, 0.12, -1),
        fbiChest: letterGeo('FBI', 0, 0.42, 0.122, 0.065, 1),
        fbiCapText: letterGeo('FBI', 0, 0.37, 0.13, 0.035, 1),
        // Camouflage: two colours of blotches over the vest, sleeves and trouser legs
        camoVestA: mergeGeometries([
            box(0.14, 0.09, 0.01, 0.1, 0.43, 0.14), box(0.12, 0.1, 0.01, -0.12, 0.27, 0.14),
            box(0.16, 0.08, 0.01, -0.05, 0.47, -0.14), box(0.1, 0.12, 0.01, 0.13, 0.25, -0.14)
        ]),
        camoVestB: mergeGeometries([
            box(0.1, 0.07, 0.01, -0.13, 0.4, 0.141), box(0.09, 0.06, 0.01, 0.03, 0.3, 0.141),
            box(0.12, 0.07, 0.01, 0.1, 0.36, -0.141), box(0.08, 0.08, 0.01, -0.12, 0.3, -0.141)
        ]),
        camoArmA: mergeGeometries([box(0.115, 0.08, 0.125, 0, -0.08, 0.003), box(0.03, 0.1, 0.09, 0.05, -0.2, 0)]),
        camoArmB: box(0.116, 0.06, 0.06, 0, -0.17, 0.035),
        camoLegA: mergeGeometries([box(0.16, 0.1, 0.175, 0, -0.1, 0), box(0.165, 0.08, 0.06, 0, -0.32, 0.06)]),
        camoLegB: mergeGeometries([box(0.161, 0.07, 0.07, 0, -0.2, -0.06), box(0.05, 0.1, 0.176, 0.06, -0.38, 0)]),
        // Hand-held items and scene props (pedestrianScenes.js)
        ...Object.fromEntries(Object.entries(PROP_PARTS).map(([k, v]) => [k, v.geo()]))
    };
}

function buildFurnitureGeometries() {
    const cyl = (rt, rb, h, x, y, z, seg = 14) => {
        const g = new THREE.CylinderGeometry(rt, rb, h, seg);
        g.translate(x, y, z);
        return g;
    };
    return {
        // Adirondack-style lawn chair, sitter faces +Z
        lawnChair: mergeGeometries([
            box(0.56, 0.05, 0.5, 0, 0.36, 0.02, -0.08),
            box(0.56, 0.62, 0.05, 0, 0.68, -0.27, -0.28),
            box(0.08, 0.04, 0.6, 0.32, 0.56, 0.04),
            box(0.08, 0.04, 0.6, -0.32, 0.56, 0.04),
            box(0.06, 0.56, 0.06, 0.32, 0.28, 0.27),
            box(0.06, 0.56, 0.06, -0.32, 0.28, 0.27),
            box(0.06, 0.36, 0.06, 0.32, 0.18, -0.2),
            box(0.06, 0.36, 0.06, -0.32, 0.18, -0.2)
        ]),
        patioChair: mergeGeometries([
            box(0.44, 0.04, 0.42, 0, 0.46, 0),
            box(0.44, 0.4, 0.035, 0, 0.68, -0.2),
            box(0.035, 0.46, 0.035, 0.19, 0.23, 0.18),
            box(0.035, 0.46, 0.035, -0.19, 0.23, 0.18),
            box(0.035, 0.66, 0.035, 0.19, 0.33, -0.19),
            box(0.035, 0.66, 0.035, -0.19, 0.33, -0.19)
        ]),
        patioTable: mergeGeometries([
            cyl(0.42, 0.42, 0.035, 0, 0.74, 0, 18),
            cyl(0.03, 0.03, 0.72, 0, 0.37, 0, 8),
            cyl(0.25, 0.28, 0.03, 0, 0.015, 0, 14),
            cyl(0.022, 0.022, 1.6, 0, 1.5, 0, 6)
        ]),
        umbrella: (() => {
            const g = new THREE.ConeGeometry(1.25, 0.42, 8);
            g.translate(0, 2.22, 0);
            return g;
        })(),
        benchWood: mergeGeometries([
            box(1.5, 0.035, 0.12, 0, 0.45, 0.13),
            box(1.5, 0.035, 0.12, 0, 0.45, 0.0),
            box(1.5, 0.035, 0.12, 0, 0.45, -0.13),
            box(1.5, 0.1, 0.03, 0, 0.62, -0.23, -0.2),
            box(1.5, 0.1, 0.03, 0, 0.76, -0.26, -0.2)
        ]),
        benchFrame: mergeGeometries([
            box(0.05, 0.45, 0.05, 0.68, 0.225, 0.15),
            box(0.05, 0.45, 0.05, -0.68, 0.225, 0.15),
            box(0.05, 0.82, 0.05, 0.68, 0.41, -0.22, -0.1),
            box(0.05, 0.82, 0.05, -0.68, 0.41, -0.22, -0.1),
            box(0.05, 0.04, 0.44, 0.7, 0.62, -0.02),
            box(0.05, 0.04, 0.44, -0.7, 0.62, -0.02)
        ])
    };
}

const SEAT_HEIGHT = {
    [FURNITURE.LAWN_CHAIR]: 0.4,
    [FURNITURE.PATIO_CHAIR]: 0.48,
    [FURNITURE.BENCH]: 0.47
};
const LAWN_CHAIR_COLORS = [0xf4f4f0, 0x2e7d32, 0xc62828, 0x1565c0, 0x9c6b3c, 0xf9a825];
const UMBRELLA_COLORS = [0xc0392b, 0xf4f1e8, 0x27ae60, 0x2c6fbb, 0xe67e22, 0x7b1e3a];
const PATIO_CHAIR_COLORS = [0x22302a, 0x1c1c1c, 0x8a8f94, 0x3b2a1e];

// ================================================================================================
// Rig: the transform hierarchy behind every pedestrian (no renderables of its own)
// ================================================================================================
/** A joint goes by its Euler angles alone: three.js keeps a quaternion in step on every change to one, thirty times a person a step. */
function eulerMatrix() {
    this.matrix.makeRotationFromEuler(this.rotation);
    const e = this.matrix.elements, p = this.position, s = this.scale;
    if (s.x !== 1 || s.y !== 1 || s.z !== 1) this.matrix.scale(s);
    e[12] = p.x; e[13] = p.y; e[14] = p.z;
    this.matrixWorldNeedsUpdate = true;
}
function joint(parent, x, y, z) {
    const o = new THREE.Object3D();
    o.position.set(x, y, z);
    o.rotation._onChange(() => {});
    o.updateMatrix = eulerMatrix;
    o.ownMatrix = true;          // (stillMatrices.js)
    parent.add(o);
    return o;
}

function buildRig(root, look) {
    const body = joint(root, 0, 0, 0);
    const hips = joint(body, 0, 0.92, 0);
    const torso = joint(body, 0, 0.92, 0);
    const neck = joint(torso, 0, 0.56, 0);
    const shoulderL = joint(torso, 0.27, 0.5, 0);
    const elbowL = joint(shoulderL, 0, -0.29, 0);
    const shoulderR = joint(torso, -0.27, 0.5, 0);
    const elbowR = joint(shoulderR, 0, -0.29, 0);
    const legL = joint(body, 0.1, 0.92, 0);
    const kneeL = joint(legL, 0, -0.46, 0);
    const legR = joint(body, -0.1, 0.92, 0);
    const kneeR = joint(legR, 0, -0.46, 0);
    const ankleL = joint(kneeL, 0, -0.4, 0), ankleR = joint(kneeR, 0, -0.4, 0);
    root.scale.set(look.width, look.height, look.width);

    const c = (hex) => new THREE.Color(hex);
    const skin = c(look.skin);
    const shirt = c(look.shirt);
    const pants = c(look.pants);
    const legColor = look.skirt ? skin : pants;
    const shinColor = (look.skirt || look.shorts) ? skin : pants;
    const forearmColor = look.longSleeves ? shirt : skin;

    const b = [
        ['torso', torso, shirt],
        ['pelvis', hips, pants],
        ['head', neck, skin],
        ['eyes', neck, c(0x1d1d1d)],
        ['upperArm', shoulderL, shirt],
        ['upperArm', shoulderR, shirt],
        ['forearm', elbowL, forearmColor],
        ['forearm', elbowR, forearmColor],
        ['hand', elbowL, skin],
        ['hand', elbowR, skin],
        ['thigh', legL, legColor],
        ['thigh', legR, legColor],
        ['shin', kneeL, shinColor],
        ['shin', kneeR, shinColor],
        ['shoe', ankleL, c(look.shoes)],
        ['shoe', ankleR, c(look.shoes)]
    ];
    if (look.hairStyle === 'short' && !look.hat && !look.helmet) b.push(['hairShort', neck, c(look.hair)]);
    if (look.hairStyle === 'long' && !look.helmet) b.push(['hairLong', neck, c(look.hair)]);
    if (look.helmet) b.push(['helmet', neck, c(look.helmet)]);          // (a Snag driver's bike helmet)
    if (look.hat) b.push(['cap', neck, c(look.cap)]);
    if (look.skirt) b.push(['skirt', hips, pants]);
    if (look.backpack) b.push(['backpack', torso, c(look.pack)]);
    let pistolJoint = null;
    if (look.police) {
        const unit = look.unit || 'police';
        if (look.gloves) {
            for (const bnd of b) if (bnd[0] === 'hand') bnd[2] = c(look.gloves);
        }
        if (unit === 'police') {
            b.push(['policeHat', neck, c(0x142542)]);
            b.push(['capBrim', neck, c(0x0c0c0c)]);
            b.push(['badge', torso, c(0xffd700)]);
        } else if (unit === 'swat') {
            b.push(['helmet', neck, c(0x15171a)]);
            b.push(['goggles', neck, c(0x2a3138)]);
            b.push(['vest', torso, c(0x24272d)]);
            b.push(['swatBack', torso, c(0xf2f2f2)]);
        } else if (unit === 'soldier') {
            b.push(['helmet', neck, c(0x4b5320)]);
            b.push(['vest', torso, c(0x5d6340)]);
            const dark = c(0x2e3a1f), tan = c(0x8a7650);
            b.push(['camoVestA', torso, dark], ['camoVestB', torso, tan]);
            b.push(['camoArmA', shoulderL, dark], ['camoArmA', shoulderR, dark]);
            b.push(['camoArmB', shoulderL, tan], ['camoArmB', shoulderR, tan]);
            b.push(['camoLegA', legL, dark], ['camoLegA', legR, dark]);
            b.push(['camoLegB', legL, tan], ['camoLegB', legR, tan]);
        } else if (unit === 'agent') {
            b.push(['cap', neck, c(0x121a2e)]);
            b.push(['fbiCapText', neck, c(0xf2c614)]);
            b.push(['fbiBack', torso, c(0xf2c614)]);
            b.push(['fbiChest', torso, c(0xf2c614)]);
        }
        if (look.armed !== false) {
            // Named so game/test code can find the officer's gun
            pistolJoint = joint(elbowR, 0, -0.3, 0.02);
            pistolJoint.name = 'officer_pistol';
            const gun = look.gun || 'pistol';
            if (gun.startsWith('ray')) {
                // ray-green (ray gun), ray-blue (plasma), ray-lime (cancer ray), ray-violet (displacer)
                const tips = { 'ray-blue': 0x33aaff, 'ray-lime': 0xc8ff2a, 'ray-violet': 0xc040ff };
                b.push(['rayGun', pistolJoint, c(0xb8bec8)]);
                b.push(['rayTip', pistolJoint, c(tips[gun] || 0x39ff14)]);
            } else if (gun === 'tube') {
                b.push(['tube', pistolJoint, c(0x4f5a2c)]);
            } else if (gun === 'rifle' || gun === 'smg' || gun === 'shotgun') {
                b.push([gun, pistolJoint, c(unit === 'soldier' ? 0x3b3a30 : 0x1a1a1a)]);
            } else {
                b.push(['pistol', pistolJoint, c(0x1e1e1e)]);
            }
        }
    }
    // Where hand-held items go (PedestrianSystem.setProp)
    const handR = joint(elbowR, 0, -0.3, 0.02);
    const handL = joint(elbowL, 0, -0.3, 0.02);

    return {
        body, hips, torso, neck,
        shoulderL, elbowL, shoulderR, elbowR,
        legL, kneeL, legR, kneeR, ankleL, ankleR,
        handR, handL,
        pistol: pistolJoint,
        props: {},
        bindings: b.map(([part, j, color]) => ({ part, joint: j, color }))
    };
}

// ================================================================================================
// Instanced renderers
// ================================================================================================
const PART_SLOTS = {
    torso: 1, pelvis: 1, head: 1, eyes: 1, upperArm: 2, forearm: 2, hand: 2, tieTorso: 0.02, tieArm: 0.04, hairMessy: 0.02, beard: 0.02,
    thigh: 2, shin: 2, shoe: 2, hairShort: 1, hairLong: 1, cap: 1, skirt: 1, backpack: 1,
    policeHat: 1, capBrim: 1, badge: 1, pistol: 1,
    rifle: 0.15, smg: 0.15, shotgun: 0.15, tube: 0.1, rayGun: 0.15, rayTip: 0.15,
    helmet: 0.2, goggles: 0.15, vest: 0.2, swatBack: 0.15, fbiBack: 0.15, fbiChest: 0.15, fbiCapText: 0.15,
    camoVestA: 0.15, camoVestB: 0.15, camoArmA: 0.3, camoArmB: 0.3, camoLegA: 0.3, camoLegB: 0.3,
    faceBlood: 1, faceSwell: 1, faceGash: 1, faceMash: 1, shirtBlood: 1, headGore: 1, skullStub: 1,
    limbStub: 1.5, boneStub: 1.5,
    ...Object.fromEntries(Object.entries(PROP_PARTS).map(([k, v]) => [k, v.slots]))
};

/** Marks the first n instances of an instanced attribute for upload (three.js otherwise sends the whole buffer, every frame). */
function uploadFirst(attr, n) {
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, n * attr.itemSize);
    attr.needsUpdate = true;
}

class PedestrianRenderer {
    constructor(scene, capacity, lowSpec) {
        this.capacity = capacity;
        const geos = buildPartGeometries();
        this.material = lowSpec
            ? new THREE.MeshLambertMaterial({ color: 0xffffff })
            // (the sky's environment map at full strength lit people evenly from every side, their shade side as bright
            // as their sun side; turned down, the sun's direction and the shadows on them read)
            : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.0, envMapIntensity: 0.3 });
        this.meshes = {};
        this.counts = {};
        // (Kaj's tie-dye shirt: the torso and upper arms again, with the dye's texture)
        const tie = tieDyeTexture();
        const tieMat = tie ? this.material.clone() : this.material;
        if (tie) tieMat.map = tie;
        for (const part of Object.keys(PART_SLOTS)) {
            const max = Math.max(4, Math.ceil(capacity * PART_SLOTS[part]));
            const geo = part === 'tieTorso' ? geos.torso : part === 'tieArm' ? geos.upperArm : geos[part];
            const mesh = new THREE.InstancedMesh(geo, part === 'tieTorso' || part === 'tieArm' ? tieMat : this.material, max);
            mesh.name = `pedestrian_${part}`;
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
            mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
            mesh.frustumCulled = false;
            mesh.castShadow = !lowSpec;
            mesh.receiveShadow = true;
            mesh.count = 0;
            mesh.userData.max = max;
            anchorInstances(mesh);   // (precise far from the origin: renderAnchor.js)
            scene.add(mesh);
            this.meshes[part] = mesh;
            this.counts[part] = 0;
        }
    }

    /** Places everyone as they are now. With `once` set: only when flush() is called, so once a frame however many steps it had. */
    render(...a) { if (this.once) this._due = a; else this._place(...a); }
    flush() { if (this._due) { const a = this._due; this._due = null; this._place(...a); } }

    _place(peds, cx, cz, maxDist, extra = null, view = null) {
        const counts = this.counts;
        const tick = (this._tick = (this._tick || 0) + 1);
        for (const k in counts) counts[k] = 0;
        const max2 = maxDist * maxDist, eye = this.eye;
        const n = peds.length + (extra ? extra.length : 0);
        for (let i = 0; i < n; i++) {
            const ped = i < peds.length ? peds[i] : extra[i - peds.length];
            const rig = ped.mesh && ped.mesh.userData.rig;
            if (!rig || ped.mesh.visible === false) continue;     // (hidden: eaten to the bones, burst)
            const p = ped.mesh.position;
            const dx = p.x - cx, dz = p.z - cz;
            const d2 = dx * dx + dz * dz;
            if (d2 > max2) continue;
            // (nor anyone well behind the camera; not so near that their shadow would go)
            if (eye && d2 > 25 && (p.x - eye.x) * eye.dx + (p.z - eye.z) * eye.dz < (ped.state === 'bar' ? -5 : -20)) continue;
            // (near people every frame; further off, or behind you, every few, each on their own beat so it never bunches up.
            // Your own body, ragdolls and anyone falling always)
            let every = 1;
            if (i < peds.length && rig._drawn && d2 > 900 && ped.state !== 'ragdoll' && ped.state !== 'dying' && ped.state !== 'carjacked') {
                every = d2 > 10000 ? 4 : d2 > 3600 ? 3 : 2;
                if (view && every < 4 && dx * view.x + dz * view.z > 0) every = 4;   // (dx points from them to you: they're behind)
            }
            if (every === 1 || ((tick + (ped.index | 0)) % every) === 0) {
                ped.mesh.updateMatrixWorld(true);
                rig._drawn = true;
            }
            const bindings = rig.bindings;
            // (a blink: the eyes the colour of the skin for a tenth of a second)
            const shut = d2 < 400 && ped.ai && (tick * 0.0167 + ped.ai.seed) % (2.4 + ped.ai.seed % 2.5) < 0.12;
            for (let j = 0; j < bindings.length; j++) {
                const bnd = bindings[j];
                const mesh = this.meshes[bnd.part];
                const idx = counts[bnd.part];
                if (idx >= mesh.userData.max) continue;
                // (setMatrixAt and setColorAt written out: thousands of these a frame. Relative to the mesh: renderAnchor.js)
                const e = bnd.joint.matrixWorld.elements, M = mesh.instanceMatrix.array, K = mesh.instanceColor.array, c = shut && bnd.part === 'eyes' ? bindings[2].color : bnd.color, at = mesh.position, o = idx * 16;
                M[o] = e[0]; M[o + 1] = e[1]; M[o + 2] = e[2]; M[o + 4] = e[4]; M[o + 5] = e[5]; M[o + 6] = e[6];
                M[o + 8] = e[8]; M[o + 9] = e[9]; M[o + 10] = e[10];
                M[o + 12] = e[12] - at.x; M[o + 13] = e[13] - at.y; M[o + 14] = e[14] - at.z; M[o + 15] = 1;
                K[idx * 3] = c.r; K[idx * 3 + 1] = c.g; K[idx * 3 + 2] = c.b;
                counts[bnd.part] = idx + 1;
            }
        }
        for (const k in this.meshes) {
            const mesh = this.meshes[k];
            mesh.count = counts[k];
            mesh.visible = counts[k] > 0; // unused props cost no draw call
            if (counts[k] > 0) {
                uploadFirst(mesh.instanceMatrix, counts[k]);
                uploadFirst(mesh.instanceColor, counts[k]);
            }
        }
    }
}

class FurnitureRenderer {
    constructor(scene, nav, lowSpec, sys) {
        this.nav = nav;
        this.sys = sys;   // (its groundAt: terrain + kerbs)
        const geos = buildFurnitureGeometries();
        const mat = lowSpec
            ? new THREE.MeshLambertMaterial({ color: 0xffffff })
            : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, metalness: 0.05, envMapIntensity: 0.3 });
        const MAX = 700;
        this.meshes = {};
        for (const k of Object.keys(geos)) {
            const mesh = new THREE.InstancedMesh(geos[k], mat, MAX);
            mesh.name = `street_furniture_${k}`;
            mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
            mesh.frustumCulled = false;
            mesh.castShadow = !lowSpec;
            mesh.receiveShadow = true;
            mesh.count = 0;
            mesh.userData.max = MAX;
            anchorInstances(mesh);
            scene.add(mesh);
            this.meshes[k] = mesh;
        }
        this._list = [];
        this._lastX = Infinity;
        this._lastZ = Infinity;
        this._m = new THREE.Matrix4();
        this._q = new THREE.Quaternion();
        this._p = new THREE.Vector3();
        this._s = new THREE.Vector3(1, 1, 1);
        this._c = new THREE.Color();
        this._up = new THREE.Vector3(0, 1, 0);
    }

    update(cx, cz) {
        if (Math.hypot(cx - this._lastX, cz - this._lastZ) < PED_CONFIG.FURNITURE_REBUILD_DIST) return;
        this._lastX = cx;
        this._lastZ = cz;
        const nav = this.nav;
        const list = nav.furnitureNear(cx, cz, PED_CONFIG.FURNITURE_RADIUS, this._list);
        const counts = {};
        for (const k in this.meshes) counts[k] = 0;
        const put = (key, i, color) => {
            const mesh = this.meshes[key];
            const idx = counts[key];
            if (idx >= mesh.userData.max) return;
            this._p.set(nav.furnX[i], this.sys.groundAt(nav.furnX[i], nav.furnZ[i]), nav.furnZ[i]);
            this._q.setFromAxisAngle(this._up, nav.furnYaw[i]);
            this._m.compose(this._p, this._q, this._s);
            mesh.setMatrixAt(idx, this._m);
            mesh.setColorAt(idx, this._c.setHex(color));
            counts[key] = idx + 1;
        };
        for (let n = 0; n < list.length; n++) {
            const i = list[n];
            const variant = (i * 2654435761) >>> 0;
            switch (nav.furnType[i]) {
                case FURNITURE.LAWN_CHAIR:
                    put('lawnChair', i, LAWN_CHAIR_COLORS[(variant >>> 3) % LAWN_CHAIR_COLORS.length]);
                    break;
                case FURNITURE.PATIO_CHAIR:
                    put('patioChair', i, PATIO_CHAIR_COLORS[(variant >>> 5) % PATIO_CHAIR_COLORS.length]);
                    break;
                case FURNITURE.PATIO_TABLE:
                    put('patioTable', i, 0x2b2b2b);
                    put('umbrella', i, UMBRELLA_COLORS[(variant >>> 7) % UMBRELLA_COLORS.length]);
                    break;
                case FURNITURE.BENCH:
                    put('benchWood', i, 0x8a5a35);
                    put('benchFrame', i, 0x23272b);
                    break;
                default:
                    break;
            }
        }
        for (const k in this.meshes) {
            const mesh = this.meshes[k];
            mesh.count = counts[k];
            if (counts[k] > 0) {
                uploadFirst(mesh.instanceMatrix, counts[k]);
                if (mesh.instanceColor) uploadFirst(mesh.instanceColor, counts[k]);
            }
        }
    }
}

// ================================================================================================
// Pedestrian system
// ================================================================================================
const XF_JOINTS = ['body', 'torso', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'legL', 'legR', 'kneeL', 'kneeR'];
const XF_TIME = 0.28;
const FIDGETS = ['scratch', 'watch', 'stretchUp', 'handsHips', 'lookBack', 'crossArms', 'phoneCheck', 'yawn', 'shrug'];
/** Every gesture `emote` knows (the cases of _applyEmote), for checking the line tables. */
export const EMOTE_TYPES = new Set(['wave', 'nod', 'shake', 'laugh', 'shrug', 'facepalm', 'handsHead', 'coverMouth', 'point', 'fist', 'clap', 'cheer', 'handsUp', 'film', 'crossArms',
    'scratch', 'watch', 'stretchUp', 'handsHips', 'lookBack', 'phoneCheck', 'yawn', 'stumble', 'sneeze', 'patPockets', 'duck', 'bob', 'lookUp',
    'highFive', 'handshake', 'hug', 'thumbsUp', 'salute', 'flex', 'bow', 'airGuitar', 'fan', 'swat', 'shiver', 'beckon', 'dab', 'peace']);

export class PedestrianSystem {
    /**
     * @param {Object} options
     * @param {THREE.Scene} options.scene
     * @param {import('./cityNav.js').CityNav|null} options.nav
     * @param {Array} options.pedestrians Shared live array of ped objects (also used by game code)
     * @param {boolean} [options.lowSpec]
     */
    constructor({ scene, nav, pedestrians, lowSpec = false }) {
        this.scene = scene;
        this.nav = nav;
        this.pedestrians = pedestrians;
        this.lowSpec = lowSpec;
        // The ground's height under a walker: kerbs and sidewalks (game.html sets it to sidewalks.heightAt)
        this.groundAt = (x, z) => 0;
        // Going down limp (bodyRagdoll.js): the walls about someone, [{ x, z, nx, nz, half, top }], and the sound
        // of them landing, { v, x, y, z, head, wall } (both set by game.html)
        this.wallsNear = null;
        this.onThud = null;
        // lowSpec 'lowest' is the super low graphics mode: a thin crowd, drawn only when close
        this.lowest = lowSpec === 'lowest';
        this.renderDistance = this.lowest ? 70 : PED_CONFIG.RENDER_DISTANCE;
        const scale = this.lowest ? 0.22 : lowSpec ? PED_CONFIG.LOW_SPEC_SCALE : 1;
        this.targets = {
            walkers: Math.round(PED_CONFIG.WALKERS * scale),
            sitters: Math.round(PED_CONFIG.SITTERS * scale),
            groupPeople: Math.round(PED_CONFIG.GROUP_PEOPLE * scale)
        };
        // (room beyond CAPACITY for other players, people in cars and police ghosts)
        this.renderer = new PedestrianRenderer(scene, PED_CONFIG.CAPACITY + 270, lowSpec);   // + police, scene extras and the bar crowds (bars.js)
        this.furniture = nav ? new FurnitureRenderer(scene, nav, lowSpec, this) : null;

        this.seatOccupant = nav ? new Array(nav.seatCount).fill(null) : [];
        this.hangoutGroup = new Map(); // hangout spot -> group
        this.groups = new Set();

        // Pedestrians on a crosswalk right now ({x, z}), handed to traffic so cars stop for them
        this.crossingObstacles = [];
        this._obstaclePool = [];

        this._nextIndex = 0;
        this._time = 0;
        this._popTimer = 0;
        this._lastCenter = null;
        this._pathBudget = 0;
        this._cars = [];
        this._carPool = [];
        this._ring = [];
        this._ring2 = [];
        this._rand = Math.random;

        // District life: scenes, props, party music. `parkedCars` (parkedCars.js) is set by the
        // game so people can walk to their cars; `night` comes in with every update.
        this.scenes = new SceneDirector(this);
        this.music = new PartyMusic();
        this.parkedCars = null;
        // netWorld.js: in replica mode another player's game simulates the people here and we draw
        // what it sends; `replicaExtras` are the scene props and dogs they have out
        this.replicaMode = false;
        this.replicaExtras = [];
        // { emit(kind, data), cmd(kind, data) }: tells the other players what happens to people here
        // (emit: we own them, everyone in the region sees it) and acts on people we only draw (cmd: the owner does it)
        this.net = null;
        // districtStreaming.js: people only live in the district the player is in (set by the game)
        this.streamer = null;
        this.night = 0;
        this._lastCtx = null;
        this._extras = [];
        // Other rigs to draw with the people (the player's own body in third person)
        this.extraRigs = [];
        // Other music sources ({ x, z, gain, muffled }, e.g. the bars in bars.js), mixed in with the scenes'
        this.extraMusic = [];
    }

    setAudioContext(ctx) {
        this.music.setContext(ctx);
    }

    // --------------------------------------------------------------------------------------------
    // Creation
    // --------------------------------------------------------------------------------------------
    /**
     * A pedestrian rig (THREE.Group transform hierarchy) with a randomized look.
     * options: { police (PoliceSystem officer), style (districts.js look), copOnFoot (unarmed beat cop) }
     */
    createPedestrianMesh(seed = (Math.random() * 1e9) | 0, options = {}) {
        const group = new THREE.Group();
        group.name = options.police ? `police_officer_${seed}` : `pedestrian_${seed}`;
        group.userData.isPedestrian = !options.police;
        group.userData.isPoliceOfficer = !!options.police;
        const look = options.police ? makePoliceLook(seed, true, options.unit, options.gun)
            : options.style === 'cop' ? makePoliceLook(seed, false) : makeLook(seed, options.style);
        const rig = buildRig(group, look);
        group.userData.rig = rig;
        group.userData.look = look;
        // Legacy handles used by the shared ragdoll solver and carjacking animation
        group.userData.leftLeg = rig.legL;
        group.userData.rightLeg = rig.legR;
        group.userData.pistol = rig.pistol;
        return group;
    }

    /** Officer body for PoliceSystem (see PoliceSystem.createOfficerMesh): `unit` police / swat / soldier / agent, `gun` what they hold. */
    createPoliceOfficerMesh(seed, unit = 'police', gun = 'pistol') {
        return this.createPedestrianMesh((seed * 104729 + 7) | 0, { police: true, unit, gun });
    }

    /** A new pedestrian at (x, z). `style` is who they are (districts.js looks; 'cop' for police on foot). */
    _makePed(x, z, yaw, style = 'adult', fixedSeed = null) {
        const index = this._nextIndex++;
        const lookSeed = fixedSeed !== null ? fixedSeed : index * 7919 + ((Math.random() * 1e6) | 0);
        const mesh = this.createPedestrianMesh(lookSeed, { style });
        mesh.position.set(x, this.groundAt(x, z), z);
        mesh.rotation.set(0, yaw, 0);
        const ped = {
            id: `ped_${index}`,
            index,
            mesh,
            position: mesh.position,
            velocity: new THREE.Vector3(),
            speed: 0.06,
            state: 'walking',
            hp: 100,
            maxHp: 100,
            isDead: false,
            walkPhase: Math.random() * TWO_PI,
            fleeTimer: 0,
            talkTimer: 0,
            talkCount: 0,
            style,
            lookSeed
        };
        mesh.userData.pedestrian = ped;
        this._initAI(ped);
        ped.ai.yaw = yaw;
        this.pedestrians.push(ped);
        return ped;
    }

    _initAI(ped) {
        const r = Math.random();
        const style = ped.style || 'adult';
        const jogger = style === 'athlete' ? r < 0.7 : (style === 'older' || style === 'partier' || style === 'cop') ? false : r < 0.07;
        const speedScale = style === 'older' ? 0.72 : style === 'cop' ? 0.85 : 1;
        ped.ai = {
            yaw: ped.mesh.rotation.y,
            walkSpeed: jogger ? PED_CONFIG.JOG_SPEED * (0.9 + Math.random() * 0.2)
                : (PED_CONFIG.WALK_SPEED_MIN + Math.random() * (PED_CONFIG.WALK_SPEED_MAX - PED_CONFIG.WALK_SPEED_MIN)) * speedScale,
            jogger,
            old: style === 'older',
            cat: 'walker',
            act: null,
            leader: null,
            followSlot: 0,
            drunk: 0,
            heading: 0,
            vanish: false,
            phone: !jogger && style !== 'cop' && Math.random() < (style === 'student' ? 0.25 : style === 'older' ? 0.04 : 0.15),
            laneOffset: 0.35 + Math.random() * 0.35,
            path: null,
            pathIdx: 0,
            goal: null,
            stops: null,
            stopIdx: 0,
            direct: null,
            seat: -1,
            group: null,
            timer: 0,
            pose: 'stand',
            moveSpeed: 0,
            crossA: -1,
            crossB: -1,
            safeTime: 0,
            waitTime: 0,
            hurry: false,
            look: 0,
            lookPitch: 0,
            speaking: false,
            crossArms: Math.random() < 0.25,
            // How they walk: nobody moves quite like anyone else
            gait: {
                amp: 0.88 + Math.random() * 0.24,
                swing: 0.75 + Math.random() * 0.5,
                sway: 0.015 + Math.random() * 0.035 + (style === 'partier' ? 0.03 : 0),
                hunch: Math.random() * 0.06 + (style === 'older' ? 0.05 : 0) - (style === 'athlete' ? 0.03 : 0),
                bounce: 0.8 + Math.random() * 0.5
            },
            fidgetT: 3 + Math.random() * 14,
            emote: null,
            talk: null,
            gazeT: 0,
            gazeAt: null,
            react: null,
            xf: 1,
            // Roughly a third of people put their fists up and fight back when punched
            fighter: Math.random() < 0.35,
            flinch: 0,
            flinchSide: 0,
            punching: 0,
            punchArm: 1,
            punchCd: 0,
            fightTime: 0,
            hitThisSwing: false,
            lastState: ped.state,
            resumeState: null,
            deadPosed: false,
            seed: Math.random() * 100
        };
        if (!ped.velocity) ped.velocity = new THREE.Vector3();
    }

    // --------------------------------------------------------------------------------------------
    // Frame update
    // --------------------------------------------------------------------------------------------
    /**
     * @param {number} dt
     * @param {Object} ctx
     * @param {{x:number,z:number}} ctx.center Player/camera position for population and rendering
     * @param {{x:number,z:number}} [ctx.viewDir] Horizontal camera forward
     * @param {{x:number,z:number}} [ctx.playerPos] On-foot player position (for talking/avoidance)
     * @param {boolean} [ctx.playerOnFoot]
     * @param {Array} [ctx.vehicles] Every car that pedestrians should watch out for
     * @param {number} [ctx.night] 0 by day .. 1 at night (districts.js nightFactor)
     */
    update(dt, ctx) {
        if (this.replicaMode) {
            this._updateReplicaMode(dt, ctx);
            return;
        }
        this._time += dt;
        this._pathBudget = PED_CONFIG.PATHS_PER_FRAME;
        this._collectCars(ctx.vehicles, ctx.center);
        this.night = ctx.night || 0;
        this._lastCtx = ctx;

        if (this.nav) {
            this._popTimer -= dt;
            if (this._popTimer <= 0) {
                this._popTimer = PED_CONFIG.POPULATION_INTERVAL;
                this._maintainPopulation(ctx);
            }
            this.furniture.update(ctx.center.x, ctx.center.z);
            this.scenes.update(dt, ctx);
        }

        const peds = this.pedestrians;
        for (let i = 0; i < peds.length; i++) {
            const ped = peds[i];
            if (ped.isPoliceOfficer) continue;
            if (!ped.ai) this._initAI(ped);
            const ai = ped.ai;

            if (ped.state === 'dying') {
                this._releaseActivity(ped);
                this._updateDying(ped, dt);
                ai.lastState = ped.state;
                continue;
            }
            if (ped.state === 'ragdoll' || ped.isDead) {
                this._releaseActivity(ped);
                if (ai.wallSlump) this._updateWallSlump(ped, dt);
                else if (ped.death) this._updateDeathMotion(ped, dt);
                else if (ped.state === 'dead' && !ai.deadPosed) this._poseDead(ped);
                ai.lastState = ped.state;
                continue;
            }
            if (ped.state === 'carjacked') {
                if (ai.carOut) this._updateCarOut(ped, dt);
                ai.lastState = 'carjacked';
                continue;
            }

            // States set from outside (dialog, gunfire panic) interrupt whatever the ped was doing
            if (ped.state !== ai.lastState) {
                // People in a bar (bars.js) get out by the door rather than running through walls
                if (ped.barCtl && ped.state === 'fleeing') ped.barCtl.onPanic(ped);
                if (ped.state === 'talking') {
                    ai.resumeState = ai.lastState === 'bar' && ped.barCtl ? 'bar'
                        : (ai.lastState === 'sitting' || ai.lastState === 'hanging_out' || (ai.lastState === 'activity' && ai.act))
                            ? ai.lastState : (ai.lastState === 'following' && ai.leader ? 'following' : 'walking');
                } else if (ped.state === 'fleeing') {
                    this._releaseActivity(ped);
                    ai.path = null;
                    ai.direct = null;
                    ai.leader = null;
                    ai.fleePath = null;
                    ai.fleePlanned = false;
                }
            }

            // Rocked back by a punch
            if (ai.shoveT > 0 && ped.state !== 'held' && ped.state !== 'downed') {
                ai.shoveT -= dt;
                const k = Math.max(0, ai.shoveT / (ai.shoveDur || 0.25));
                ped.mesh.position.x += ai.shoveX * k * dt;
                ped.mesh.position.z += ai.shoveZ * k * dt;
            }
            switch (ped.state) {
                case 'talking': this._updateTalking(ped, dt, ctx); break;
                case 'fleeing': this._updateFleeing(ped, dt); break;
                case 'sitting': this._updateSitting(ped, dt); break;
                case 'hanging_out': this._updateHanging(ped, dt); break;
                case 'waiting_to_cross': this._updateWaiting(ped, dt); break;
                case 'idle': this._updateIdle(ped, dt); break;
                case 'fighting': this._updateFighting(ped, dt, ctx); break;
                case 'confront': this._updateConfront(ped, dt, ctx); break;
                case 'fetch': this._updateFetch(ped, dt, ctx); break;
                case 'downed': this._updateDowned(ped, dt); break;
                case 'held': this._updateHeld(ped, dt); break;
                case 'activity': this.scenes.updatePed(ped, dt, ctx); break;
                case 'bar':
                    if (ped.barCtl) {
                        // (seen through a window from across the street: a third of the steps, three times as long)
                        const bx = ped.mesh.position.x - ctx.center.x, bz = ped.mesh.position.z - ctx.center.z;
                        ai.barDt = (ai.barDt || 0) + dt;
                        if (bx * bx + bz * bz > 324 && ai.barDt < dt * 2.5) break;
                        ped.barCtl.updatePed(ped, ai.barDt, ctx);
                        ai.barDt = 0;
                    }
                    break;
                case 'following': this._updateFollowing(ped, dt); break;
                default: this._updateWalking(ped, dt); break;
            }
            if (ai.fetch && ped.state !== 'fetch') ai.fetch = null;      // (knocked down, or running from something)
            this._coast(ped, dt);
            this._attend(ped, dt, ctx);
            // People lying on the ground or kneeling in cuffs don't leap out of the way of cars
            const grounded = ped.state === 'activity' && ai.act && ai.act.stay;
            if (ped.state !== 'fleeing' && ped.state !== 'sitting' && ped.state !== 'bar' && ped.state !== 'downed' && ped.state !== 'held' && !grounded && !ped.barCtl) this._dodgeCars(ped, dt);
            // A heavy night out sometimes catches up with someone on the way home
            if (ai.drunk > 0 && !ped.barCtl && (ped.state === 'walking' || ped.state === 'idle') && Math.random() < dt * 0.003 * ai.drunk) {
                this.scenes.startVomit(ped);
            }
            ai.lastState = ped.state;
        }

        // People who went indoors or got into their car
        for (let i = peds.length - 1; i >= 0; i--) {
            const ped = peds[i];
            if (ped.ai && ped.ai.vanish && !ped.isDead) this._removePed(ped, i);
        }

        this._separate(ctx);
        for (let i = 0; i < peds.length; i++) {
            const ped = peds[i];
            if (ped.ai && !ped.isDead && !ped.rag && ped.state !== 'ragdoll' && ped.state !== 'carjacked' && !ped.isPoliceOfficer && ped.state !== 'bar') {
                this._animate(ped, dt);
                if (ped.ai.armed && ped.state === 'fighting') this._poseArmed(ped);
            }
        }
        this._updateOfficers(ctx.officers, dt);
        this._collectCrossingObstacles();
        // Officers, dogs, leashes and scene props are drawn with the people
        const extras = this._extras;
        extras.length = 0;
        if (ctx.officers) for (let i = 0; i < ctx.officers.length; i++) extras.push(ctx.officers[i]);
        const sceneExtras = this.scenes.extras;
        for (let i = 0; i < sceneExtras.length; i++) extras.push(sceneExtras[i]);
        for (let i = 0; i < this.extraRigs.length; i++) extras.push(this.extraRigs[i]);
        this.renderer.render(peds, ctx.center.x, ctx.center.z, this.renderDistance, extras, ctx.viewDir);
        for (let i = 0; i < this.extraMusic.length; i++) this.scenes.music.push(this.extraMusic[i]);
        this.music.update(this.scenes.music, ctx.playerPos || ctx.center);
    }


    // --------------------------------------------------------------------------------------------
    // Replicas (another player's game simulates these people; see netWorld.js)
    // --------------------------------------------------------------------------------------------
    /** Switches between simulating the people here and drawing the owner's. */
    setReplicaMode(on) {
        on = !!on;
        if (on === this.replicaMode) return;
        // Whoever was here goes either way: the other mode starts from a clean street
        for (let i = this.pedestrians.length - 1; i >= 0; i--) {
            const ped = this.pedestrians[i];
            if (ped.isPoliceOfficer || ped.keepOnModeChange) continue;
            this._removePed(ped, i);
        }
        for (const s of [...this.scenes.scenes]) this.scenes._end(s);
        this.scenes.dogs.length = 0;
        this.replicaMode = on;
        if (on) this._lastCenter = null;
        else this.replicaExtras.length = 0;
    }

    /** A person drawn for someone else's simulation. `net` is its id there. */
    makeReplicaPed(netId, style = 'adult', lookSeed = 1, options = {}) {
        const mesh = this.createPedestrianMesh(lookSeed, Object.assign({ style }, options));
        const ped = {
            id: `net_${netId}`,
            index: this._nextIndex++,
            mesh,
            position: mesh.position,
            velocity: new THREE.Vector3(),
            speed: 0,
            state: 'walking',
            hp: 100,
            maxHp: 100,
            isDead: false,
            walkPhase: Math.random() * TWO_PI,
            fleeTimer: 0, talkTimer: 0, talkCount: 0,
            style, lookSeed,
            net: { id: netId, x: 0, z: 0, yaw: 0, fresh: true }
        };
        mesh.userData.pedestrian = ped;
        this._initAI(ped);
        ped.ai.noThin = true;
        this.pedestrians.push(ped);
        return ped;
    }

    removeReplicaPed(ped) {
        this._removePed(ped);
    }

    /** What the owner says this person is doing now. */
    applyReplicaState(ped, s) {
        const ai = ped.ai;
        const n = ped.net;
        n.x = s.x; n.z = s.z; n.yaw = s.yaw;
        const b = s.b;
        if (b) {
            if (b[5] / 10 > (ped.faceDmg || 0) + 0.05) this.bruiseFace(ped, b[5] / 10 - (ped.faceDmg || 0));
            if (b[6] && !ped.headGone) this.goreHead(ped);
            for (const limb in LIMB_BITS) if ((b[9] & LIMB_BITS[limb]) && !(ped.limbsGone & LIMB_BITS[limb])) this.goreLimb(ped, limb);
            if (!n.local) ped.hp = b[7];
        }
        // While we hold them we move them; the owner only gets told
        if (n.local) {
            if ((s.flags & 256) && !ped.isDead) n.local = false;
            else return;
        }
        // (just let go: a moment for the owner to catch up before its old position pulls them back)
        if (n.releasedAt !== undefined && this._time - n.releasedAt < 0.6) return;
        if (n.fresh) {
            n.fresh = false;
            ped.mesh.position.set(s.x, this.groundAt(s.x, s.z), s.z);
            ai.yaw = s.yaw;
        }
        const f = s.flags | 0;
        ai.pose = s.pose;
        ai.moveSpeed = s.speed;
        ai.phone = !!(f & 1);
        ai.drunk = (f & 2) ? 1 : 0;
        ai.old = !!(f & 4);
        ai.cuffed = !!(f & 8);
        ai.bags = !!(f & 16);
        ai.flashlight = !!(f & 32);
        ai.speaking = !!(f & 64);
        ai.study = !!(f & 128);
        ai.carry = !!(f & 2048);
        ai.punching = (f & 4096) ? 0.2 : 0;
        ai.seat = s.seat;
        if ((f & 512) || (f & 1024) || (ai.act && ai.act.net)) ai.act = { net: true, write: !!(f & 512), snore: !!(f & 1024), role: null };
        else if (ai.act && ai.act.net) ai.act = null;
        // Held items
        const want = s.props || [];
        const rig = ped.mesh.userData.rig;
        if (rig) {
            const have = rig.props;
            for (const slot of ['R', 'L', 'T']) {
                let part = null, color = 0;
                for (let i = 0; i < want.length; i += 3) if (want[i] === slot) { part = want[i + 1]; color = want[i + 2]; }
                const cur = have[slot];
                if ((cur ? cur.part : null) !== part || (cur && part && cur.color.getHex() !== color)) this.setProp(ped, slot, part, color);
            }
        }
        const dead = !!(f & 256);
        if (dead && !ped.isDead && ped.state !== 'dying' && ped.state !== 'ragdoll') {
            // We never saw it happen (we arrived later): it is just lying there
            ped.isDead = true;
            ped.state = 'dead';
            ai.deadPosed = false;
        }
        if (b && b[8] && ped.isDead && !ai.wallSlump) {
            // Sat dead against a wall where the owner has them
            this.slumpDead(ped);
            ped.mesh.position.set(s.x, this.groundAt(s.x, s.z), s.z);
            ped.mesh.rotation.set(0, s.yaw, 0);
            ai.yaw = s.yaw;
            return;
        }
        if (ped.isDead || ped.state === 'dying' || ped.state === 'ragdoll') {
            if (ai.wallSlump) return;
            // The fall itself plays out locally from the event; a body that came to rest is placed where the owner has it
            if (ped.state === 'dead' && !ped.death && s.q) {
                ped.mesh.position.set(s.x, s.q.py, s.z);
                ped.mesh.quaternion.set(s.q.x, s.q.y, s.q.z, s.q.w);
            }
            return;
        }
        ped.state = s.state === 'dead' ? 'idle' : s.state;
        if (b && ped.state === 'held') {
            ai.held = ai.held || { t: 0, escape: 0, struggle: 0, moving: 0, downPose: 'back' };
            ai.held.mode = HELD_MODES[b[0]] || 'drag';
            ai.held.lying = !!b[1];
            ai.held.moving = Math.min(1, s.speed / 3);
        } else if (ped.state !== 'held') ai.held = null;
        if (b && ped.state === 'downed') {
            ai.downPose = DOWN_POSES[b[2]] || 'back';
            if (Math.abs((ai.downAge || 0) - b[3] / 10) > 0.3 && (ai.downAge || 0) < 1) ai.downAge = b[3] / 10;
            ai.getUp = b[4] / 10;
        } else if (ped.state !== 'downed') ai.downAge = 0;
    }

    /** Peds from another game: follow their targets and animate; no AI, no spawning. */
    _updateReplicaMode(dt, ctx) {
        this._time += dt;
        this.night = ctx.night || 0;
        this._lastCtx = ctx;
        if (this.nav) this.furniture.update(ctx.center.x, ctx.center.z);
        const peds = this.pedestrians;
        const a = 1 - Math.exp(-dt * 12);
        for (let i = 0; i < peds.length; i++) {
            const ped = peds[i];
            if (ped.isPoliceOfficer) continue;
            if (!ped.ai) this._initAI(ped);
            const ai = ped.ai;
            if (ped.state === 'dying') { this._updateDying(ped, dt); continue; }
            if (ped.state === 'ragdoll' || ped.isDead) {
                if (ai.wallSlump) this._updateWallSlump(ped, dt);
                else if (ped.death) this._updateDeathMotion(ped, dt);
                else if (ped.state === 'dead' && !ai.deadPosed) this._poseDead(ped);
                continue;
            }
            const n = ped.net;
            if (ped.rag && !(n && n.local)) { this._stepRag(ped, dt); continue; }      // (going down: it plays out here, then follows the owner's)
            if (n && n.local) {
                // We hold them: game.html places them; just the animation clock here
                if (ped.state === 'downed') ai.downAge = (ai.downAge || 0) + dt;
                if (ai.held) ai.held.t += dt;
                ped.mesh.rotation.set(0, ai.yaw, 0);
                this._animate(ped, dt);
                continue;
            }
            if (n && ped.state === 'downed') ai.downAge = (ai.downAge || 0) + dt;
            if (!n) {
                // Ours alone (a driver who just got carjacked): runs off and is gone after a while
                ai.localAge = (ai.localAge || 0) + dt;
                if (ped.state === 'carjacked' && ai.carOut) { this._updateCarOut(ped, dt); continue; }
                if (ped.state === 'fleeing') this._updateFleeing(ped, dt);
                if (ai.localAge > 15 && ped.state !== 'carjacked') ai.vanish = true;
                this._animate(ped, dt);
                continue;
            }
            const p = ped.mesh.position;
            const dx = n.x - p.x, dz = n.z - p.z;
            if (dx * dx + dz * dz > 196) { p.x = n.x; p.z = n.z; } else { p.x += dx * a; p.z += dz * a; }
            ai.yaw = lerpAngle(ai.yaw, n.yaw, a);
            ped.mesh.rotation.set(0, ai.yaw, 0);
            this._animate(ped, dt);
        }
        for (let i = peds.length - 1; i >= 0; i--) if (peds[i].ai && peds[i].ai.vanish && !peds[i].isDead) this._removePed(peds[i], i);
        this._updateOfficers(ctx.officers, dt);
        const extras = this._extras;
        extras.length = 0;
        if (ctx.officers) for (let i = 0; i < ctx.officers.length; i++) extras.push(ctx.officers[i]);
        for (let i = 0; i < this.replicaExtras.length; i++) extras.push(this.replicaExtras[i]);
        for (let i = 0; i < this.extraRigs.length; i++) extras.push(this.extraRigs[i]);
        this.renderer.render(peds, ctx.center.x, ctx.center.z, this.renderDistance, extras);
    }

    _removePed(ped, i = this.pedestrians.indexOf(ped)) {
        this._releaseActivity(ped);
        if (ped.ai) {
            ped.ai.dog = null;
            ped.ai.vanish = false;
        }
        if (ped.mesh.parent) ped.mesh.parent.remove(ped.mesh);
        if (i >= 0) this.pedestrians.splice(i, 1);
    }

    /**
     * Puts an item in a ped's hand ('R' / 'L') or against their chest ('T', a rake), or takes it
     * away (part null). Parts are PROP_PARTS in pedestrianScenes.js.
     */
    setProp(ped, slot, part, color = 0xffffff) {
        const rig = ped.mesh && ped.mesh.userData.rig;
        if (!rig) return;
        const old = rig.props[slot];
        if (old) {
            const i = rig.bindings.indexOf(old);
            if (i >= 0) rig.bindings.splice(i, 1);
            rig.props[slot] = null;
        }
        if (!part) return;
        let j = slot === 'L' ? rig.handL : rig.handR;
        if (slot === 'T') {
            if (!rig.chest) {
                rig.chest = new THREE.Object3D();
                rig.chest.position.set(0, 0.36, 0.16);
                rig.chest.rotation.x = 0.8;
                rig.torso.add(rig.chest);
            }
            rig.chest.rotation.x = 0.8;     // (a skipping rope turns it: townScenes.js)
            j = rig.chest;
        }
        const b = { part, joint: j, color: new THREE.Color(color) };
        rig.bindings.push(b);
        rig.props[slot] = b;
    }

    /** Police officers on foot (moved by police.js): running/aiming poses and procedural deaths. */
    _updateOfficers(officers, dt) {
        if (!officers) return;
        for (let i = 0; i < officers.length; i++) {
            const off = officers[i];
            const rig = off.mesh && off.mesh.userData.rig;
            if (!rig) continue;
            if (!off.ai) {
                this._initAI(off);
                off.ai.prevX = off.position.x;
                off.ai.prevZ = off.position.z;
            }
            const ai = off.ai;
            if (off.state === 'dying') {
                this._updateDying(off, dt);
                continue;
            }
            if (off.state === 'ragdoll' || off.isDead) {
                if (off.death) this._updateDeathMotion(off, dt);
                else if (!ai.deadPosed) this._poseDead(off);
                continue;
            }
            // police.js turns the officer to face the player each frame
            ai.yaw = off.mesh.rotation.y;
            const moved = Math.hypot(off.position.x - ai.prevX, off.position.z - ai.prevZ);
            ai.prevX = off.position.x;
            ai.prevZ = off.position.z;
            ai.moveSpeed = ai.moveSpeed * 0.8 + (dt > 0 ? moved / dt : 0) * 0.2;
            // police.js says what they're doing (`stance`, `aiming`, `reloadT`); older callers only move them
            const st = off.stance || (ai.moveSpeed > 0.6 ? 'run' : 'stand');
            const moving = ai.moveSpeed > 0.4;
            ai.pose = moving ? (st === 'walk' ? 'walk' : 'run') : 'stand';
            ai.phone = false;
            ai.speaking = false;
            ai.look = 0;
            this._animate(off, dt);
            // Down on one knee (behind cover, or steadying a shot): the hips drop onto the back knee
            const kneel = st === 'kneel' && !moving;
            ai.kneelK = Math.max(0, Math.min(1, (ai.kneelK || 0) + (kneel ? dt : -dt) * 5));
            if (ai.kneelK > 0) {
                const k = ai.kneelK * ai.kneelK * (3 - 2 * ai.kneelK);
                rig.body.position.y -= 0.46 * k;
                rig.legL.rotation.x += (-1.5 - rig.legL.rotation.x) * k;
                rig.kneeL.rotation.x += (1.88 - rig.kneeL.rotation.x) * k;
                rig.legR.rotation.x += (0.15 - rig.legR.rotation.x) * k;
                rig.kneeR.rotation.x += (1.5 - rig.kneeR.rotation.x) * k;
                rig.torso.rotation.x += (0.06 - rig.torso.rotation.x) * k;
            }
            if (off.reloadT > 0) {
                // Changing the magazine: gun in at the chest, the other hand at it
                const b = Math.sin(this._time * 9 + ai.seed) * 0.08;
                rig.shoulderR.rotation.set(-0.75, 0, 0.3);
                rig.elbowR.rotation.set(-1.25, 0, 0);
                rig.shoulderL.rotation.set(-0.85 + b, 0, -0.45);
                rig.elbowL.rotation.set(-1.35 - b, 0, 0);
            } else if (off.aiming || off.aiming === undefined && ai.pose === 'stand') {
                // Gun up, two hands
                rig.shoulderR.rotation.set(-1.52, 0, 0.18);
                rig.elbowR.rotation.set(-0.05, 0, 0);
                rig.shoulderL.rotation.set(-1.38, 0, -0.5);
                rig.elbowL.rotation.set(-0.35, 0, 0);
            } else if (ai.pose === 'run') {
                // Running with it: half raised
                rig.shoulderR.rotation.set(-1.0, 0, 0.1);
                rig.elbowR.rotation.set(-0.5, 0, 0);
            } else {
                // Low ready: walking a search, or down behind cover
                rig.shoulderR.rotation.set(-0.62, 0, 0.14);
                rig.elbowR.rotation.set(-0.62, 0, 0);
                rig.shoulderL.rotation.set(-0.55, 0, -0.38);
                rig.elbowL.rotation.set(-0.95, 0, 0);
            }
        }
    }

    _collectCars(vehicles, center) {
        const cars = this._cars;
        cars.length = 0;
        if (!vehicles) return;
        const range = PED_CONFIG.RENDER_DISTANCE + PED_CONFIG.CAR_SIGHT_RANGE;
        for (let i = 0; i < vehicles.length; i++) {
            const v = vehicles[i];
            if (!v || !v.position) continue;
            if (v.isPlane && v.position.y > 1.5) continue;
            if (Math.abs(v.position.x - center.x) > range || Math.abs(v.position.z - center.z) > range) continue;
            const yaw = typeof v.getYaw === 'function' ? v.getYaw() : (v.yaw || 0);
            const spd = typeof v.getSpeed === 'function' ? v.getSpeed() : (v.speed || 0);
            const sign = spd >= 0 ? 1 : -1;
            let c = this._carPool[cars.length];
            if (!c) {
                c = { x: 0, z: 0, fx: 0, fz: 0, speed: 0 };
                this._carPool[cars.length] = c;
            }
            c.x = v.position.x;
            c.z = v.position.z;
            c.fx = -Math.sin(yaw) * sign;
            c.fz = -Math.cos(yaw) * sign;
            c.speed = Math.abs(spd);
            c.v = v;
            cars.push(c);
        }
    }

    _collectCrossingObstacles() {
        const out = this.crossingObstacles;
        out.length = 0;
        const peds = this.pedestrians;
        for (let i = 0; i < peds.length; i++) {
            const ped = peds[i];
            if ((ped.state !== 'crossing' && !ped.medic) || ped.isDead) continue;     // (paramedics work in the road: ambulance.js)
            let o = this._obstaclePool[out.length];
            if (!o) {
                o = { x: 0, z: 0 };
                this._obstaclePool[out.length] = o;
            }
            o.x = ped.mesh.position.x;
            o.z = ped.mesh.position.z;
            out.push(o);
        }
    }

    // --------------------------------------------------------------------------------------------
    // Movement helpers
    // --------------------------------------------------------------------------------------------
    /** Turns to face a way: gathering speed and easing off, `rate` rad/s at most. */
    _turnTowards(ped, targetYaw, dt, rate = PED_CONFIG.TURN_RATE) {
        const ai = ped.ai;
        const d = angleDiff(ai.yaw, targetYaw);
        if (ai.turnAt === undefined || this._time - ai.turnAt > dt * 2.5) ai.w = 0;
        ai.turnAt = this._time;
        const want = Math.max(-rate, Math.min(rate, d * 6.5)), dw = rate * 7 * dt;
        ai.w += Math.max(-dw, Math.min(dw, want - ai.w));
        const by = ai.w * dt;
        ai.yaw += Math.abs(by) > Math.abs(d) && by * d > 0 ? d : by;
        ped.mesh.rotation.set(0, ai.yaw, 0);
    }

    /**
     * Moves towards (tx, tz); returns true once within `arrive` metres. A body has weight: they build up to their speed, slow
     * for a sharp turn and to stop on a spot, go the way they face and come round to where they're going, and step round
     * whoever's in the way (_steer).
     */
    _moveTo(ped, tx, tz, speed, dt, arrive = 0.5) {
        const p = ped.mesh.position, ai = ped.ai;
        const dx = tx - p.x, dz = tz - p.z;
        const dist = Math.hypot(dx, dz);
        ai.movedAt = this._time;
        if (dist <= arrive) return true;
        const hurry = speed > 2.2, fleeing = ped.state === 'fleeing';
        let way = Math.atan2(dx, dz);
        if (dist > 1.2 && (ped.state === 'walking' || ped.state === 'crossing' || ped.state === 'fetch' || fleeing)) {
            this._steer(ped, dt, way);
            if (ai.aside) way += Math.atan2(-ai.aside, Math.min(dist, 1.9));
        } else ai.aside = 0;
        const off = angleDiff(ai.yaw, way), wide = Math.abs(off);
        let v = speed * (ai.behind || 1) * Math.max(0.3, Math.min(1, 1 - (wide - 0.7) / 1.8));
        if (arrive < 0.3) v = Math.min(v, Math.sqrt(4.6 * dist) + 0.15);
        const now = ai.v || 0;
        ai.v = now + Math.max(-7 * dt, Math.min((fleeing ? 11 : hurry ? 6 : 3) * dt, v - now));
        // the way they face, mostly; straight at it for the last metre
        const go = way - off * (wide < 1.3 ? Math.max(0, Math.min(0.75, (dist - 0.8) / 2)) : 0);
        const step = Math.min(dist, ai.v * dt);
        p.x += Math.sin(go) * step;
        p.z += Math.cos(go) * step;
        p.y = ped.floorY || this.groundAt(p.x, p.z);
        this._turnTowards(ped, way, dt, hurry || fleeing ? PED_CONFIG.TURN_RATE : 4.2);
        ai.moveSpeed = ai.v;
        return Math.hypot(tx - p.x, tz - p.z) <= arrive;
    }

    /**
     * Who's in the way, a few times a second: ai.aside is how far (m) to their right to pass, ai.behind (0..1) slows them
     * behind someone slower. People walking together, and the one they're with, don't count.
     */
    _steer(ped, dt, way) {
        const ai = ped.ai;
        ai.aside = (ai.aside || 0) + ((ai.asideTo || 0) - (ai.aside || 0)) * Math.min(1, dt * 3.5);
        if (Math.abs(ai.aside) < 0.01) ai.aside = 0;
        if ((ai.steerT = (ai.steerT || 0) - dt) > 0) return;
        ai.steerT = 0.16 + (ai.seed % 1) * 0.08;
        const p = ped.mesh.position, fx = Math.sin(way), fz = Math.cos(way), v = ai.v || 0;      // (the way they're going, not how they're turned: that swings as they step aside)
        let best = 0, to = 0, slow = 1, met = null;
        const see = (x, z, vx, vz, who) => {
            const rx = x - p.x, rz = z - p.z;
            if (rx > 5 || rx < -5 || rz > 5 || rz < -5) return;
            const along = rx * fx + rz * fz, right = -rx * fz + rz * fx;
            if (along < 0.15 || along > 4.6 || right > 0.8 || right < -0.8) return;
            const closing = v - (vx * fx + vz * fz);
            if (closing < 0.12) { if (along < 1.1 && Math.abs(right) < 0.45) slow = Math.min(slow, 0.8); return; }
            const soon = 1 / (along / closing + 0.35);
            if (soon <= best) return;
            best = soon;
            // (head on, both go right, as people do here)
            to = right > 0.12 ? -1 : 1;
            met = who;
        };
        const peds = this.pedestrians;
        for (let i = 0; i < peds.length; i++) {
            const o = peds[i];
            if (o === ped || !o.mesh || o.state === 'bar') continue;
            const q = o.mesh.position;
            if (q.x - p.x > 5 || q.x - p.x < -5 || q.z - p.z > 5 || q.z - p.z < -5) continue;
            const a = o.ai;
            if (a && (a.leader === ped || (ai.leader && (o === ai.leader || a.leader === ai.leader)))) continue;
            const ov = a && a.v ? a.v : 0;
            see(q.x, q.z, ov ? Math.sin(a.yaw) * ov : 0, ov ? Math.cos(a.yaw) * ov : 0, o);
        }
        const C = this._lastCtx;
        if (C && C.playerOnFoot && C.playerPos) see(C.playerPos.x, C.playerPos.z, 0, 0, null);
        ai.asideTo = to;
        ai.behind = slow;
        // a look at whoever they're passing, sometimes
        if (met && met !== ai.met && !(ai.gazeT > 0) && !ai.phone && Math.random() < 0.3) { ai.gazeAt = met.mesh.position; ai.gazeT = 0.5 + Math.random() * 0.7; }
        ai.met = met;
    }

    /** Nobody stops dead: a step this step took them nowhere, and they were moving. */
    _coast(ped, dt) {
        const ai = ped.ai;
        if (!(ai.v > 0) || ai.movedAt === this._time) return;
        const st = ped.state;
        if (st !== 'idle' && st !== 'waiting_to_cross' && st !== 'talking' && st !== 'walking') { ai.v = 0; return; }
        ai.v = Math.max(0, ai.v - 4.2 * dt);
        const p = ped.mesh.position;
        p.x += Math.sin(ai.yaw) * ai.v * dt;
        p.z += Math.cos(ai.yaw) * ai.v * dt;
        p.y = ped.floorY || this.groundAt(p.x, p.z);
        ai.moveSpeed = ai.v;
    }

    _currentNode(ped, maxDist = 60) {
        const p = ped.mesh.position;
        return this.nav.nearestWalkNode(p.x, p.z, maxDist);
    }

    // --------------------------------------------------------------------------------------------
    // Routes
    // --------------------------------------------------------------------------------------------
    _pickStops(ped, homeNode) {
        const nav = this.nav;
        const stops = [homeNode];
        const hx = nav.nodeX[homeNode], hz = nav.nodeZ[homeNode];
        nav.walkNodesInRing(hx, hz, PED_CONFIG.ROUTE_MIN, PED_CONFIG.ROUTE_MAX, this._ring);
        const n = Math.random() < 0.5 ? 1 : 2;
        for (let k = 0; k < n && this._ring.length > 0; k++) {
            stops.push(this._ring[(Math.random() * this._ring.length) | 0]);
        }
        ped.ai.stops = stops;
        ped.ai.stopIdx = stops.length > 1 ? 1 : 0;
    }

    /** Plans a path to the current goal. Returns false if planning must wait for budget. */
    _planPath(ped, goalNode) {
        if (this._pathBudget <= 0) return false;
        this._pathBudget--;
        const ai = ped.ai;
        const start = this._currentNode(ped);
        if (start < 0) {
            ai.path = [];
            ai.pathIdx = 0;
            return true;
        }
        const path = this.nav.findPath(start, goalNode);
        ai.path = path || [];
        ai.pathIdx = 0;
        return true;
    }

    _nextStop(ped) {
        const ai = ped.ai;
        if (!ai.stops || ai.stops.length < 2) {
            const home = this._currentNode(ped);
            if (home < 0) return -1;
            this._pickStops(ped, home);
            if (ai.stops.length < 2) return -1;
        }
        const stop = ai.stops[ai.stopIdx];
        ai.stopIdx = (ai.stopIdx + 1) % ai.stops.length;
        return stop;
    }

    /** Next stop for someone walking a long way east (+1) or west (-1) along the street. */
    _headingStop(ped) {
        const ai = ped.ai;
        const nav = this.nav;
        const p = ped.mesh.position;
        const nodes = nav.walkNodesInRing(p.x, p.z, 80, 180, this._ring);
        let best = -1, bestScore = -Infinity;
        for (let i = 0; i < nodes.length; i += 3) {
            const n = nodes[i];
            const dx = (nav.nodeX[n] - p.x) * ai.heading, dz = Math.abs(nav.nodeZ[n] - p.z);
            if (dx < 60 || dz > dx * 0.4) continue;
            const score = dx - dz * 2 + Math.random() * 25;
            if (score > bestScore) {
                bestScore = score;
                best = n;
            }
        }
        if (best < 0) {
            ai.heading = 0;
            return this._nextStop(ped);
        }
        return best;
    }

    /** Sends a walker to the front door of a building of one of `kinds` (DOOR_KIND) nearby. */
    _doorGoal(ped, kinds) {
        const nav = this.nav;
        if (!kinds || !kinds.length || !nav.doorCount) return false;
        const p = ped.mesh.position;
        const doors = nav.doorsInRing(p.x, p.z, 25, PED_CONFIG.DOOR_RANGE, this._ring2);
        let pickDoor = -1, seen = 0;
        for (let i = 0; i < doors.length; i++) {
            const d = doors[i];
            if (!kinds.includes(nav.doorKind[d])) continue;
            // Reservoir pick: an even chance for every matching door
            if (Math.random() * ++seen < 1) pickDoor = d;
        }
        if (pickDoor < 0) return false;
        ped.ai.goal = { type: 'door', door: pickDoor, access: nav.doorAccess[pickDoor] };
        ped.ai.path = null;
        ped.ai.stops = null;
        return true;
    }

    /** Sends a walker to a parked car nearby (they get in and are gone). */
    _carGoal(ped) {
        const pc = this.parkedCars;
        if (!pc || !pc.active.size) return false;
        const p = ped.mesh.position;
        let best = null, seen = 0;
        for (const v of pc.active.values()) {
            if (!v.isParked || !v.driverGone || v._walkerTarget) continue;
            const d = Math.hypot(v.position.x - p.x, v.position.z - p.z);
            if (d < 20 || d > 170) continue;
            if (Math.random() * ++seen < 1) best = v;
        }
        if (!best) return false;
        const access = this.nav.nearestWalkNode(best.position.x, best.position.z, 45);
        if (access < 0) return false;
        best._walkerTarget = ped;
        ped.ai.goal = { type: 'car', vehicle: best, access };
        ped.ai.path = null;
        ped.ai.stops = null;
        return true;
    }

    // ---- Walking together ----
    _spawnFollower(leader, slot, style) {
        const lp = leader.mesh.position;
        const y = leader.ai.yaw;
        const side = slot % 2 === 0 ? 0.75 : -0.75;
        const ped = this._makePed(lp.x + Math.cos(y) * side - Math.sin(y) * 0.4 * (1 + (slot >> 1)), lp.z - Math.sin(y) * side - Math.cos(y) * 0.4 * (1 + (slot >> 1)), y, style);
        ped.ai.leader = leader;
        ped.ai.followSlot = slot;
        ped.ai.jogger = leader.ai.jogger;
        ped.ai.walkSpeed = leader.ai.walkSpeed;
        ped.state = 'following';
        return ped;
    }

    /** Keeps formation with the group's leader; on their own once the leader's gone. */
    _updateFollowing(ped, dt) {
        const ai = ped.ai;
        const L = ai.leader;
        const leaderOk = L && !L.isDead && L.ai && this.pedestrians.includes(L) &&
            (L.state === 'walking' || L.state === 'crossing' || L.state === 'waiting_to_cross' || L.state === 'idle' ||
             L.state === 'following' || L.state === 'talking');
        if (L && L.ai && L.ai.vanish) {
            // Going in together
            ai.vanish = true;
            return;
        }
        const p = ped.mesh.position;
        if (!leaderOk || Math.hypot(L.mesh.position.x - p.x, L.mesh.position.z - p.z) > 30) {
            if (L && L.state === 'fleeing') {
                ped.state = 'fleeing';
                ped.fleeTimer = 200;
                ped.speed = 0.15;
                ped.velocity.copy(L.velocity);
            } else {
                ped.state = 'walking';
            }
            ai.leader = null;
            ai.cuffed = false;
            return;
        }
        const lp = L.mesh.position;
        const y = L.ai.yaw;
        const fx = Math.sin(y), fz = Math.cos(y), rx = Math.cos(y), rz = -Math.sin(y);
        const s = ai.followSlot;
        let side, back;
        if (L.ai.jogger) {
            // Running in pairs, one pair behind the other
            side = s % 2 === 0 ? -0.55 : 0.55;
            back = 1.1 * (1 + (s >> 1)) - (s % 2 === 0 ? 1.1 : 0);
        } else {
            // Abreast, spilling into a second row
            side = (s % 2 === 0 ? 0.75 : -0.75) * (1 + ((s >> 1) % 2) * 0.4);
            back = 0.15 + 0.6 * (s >> 1);
        }
        const tx = lp.x + rx * side - fx * back, tz = lp.z + rz * side - fz * back;
        const d = Math.hypot(tx - p.x, tz - p.z);
        const lMoving = L.ai.moveSpeed > 0.2;
        const speed = Math.min((L.ai.jogger ? 4.2 : 2.4) * (1 - 0.2 * ai.drunk), Math.max(L.ai.moveSpeed, 0.6) * (1 + Math.min(1.2, d * 0.8)));
        if (d > 0.12) {
            this._moveTo(ped, tx, tz, speed, dt, 0.05);
            ai.pose = (L.ai.jogger && lMoving) || speed > 2.4 ? 'run' : 'walk';
            if (!lMoving && d < 0.6) this._turnTowards(ped, y, dt, 4);
        } else {
            ai.moveSpeed = 0;
            ai.pose = 'stand';
            this._turnTowards(ped, y, dt, 4);
        }
        // Chatting on the way
        ai.look = lMoving && glanceAt(this._time, ai.seed, 2.6) > 0.1 ? (side > 0 ? -0.6 : 0.6) : 0;
    }

    /** Spawns a walker of district walker `kind` at walk node `node`. Returns people spawned. */
    _spawnWalkerKind(kind, node, style, table) {
        const nav = this.nav;
        const night = this.night > 0.5;
        const dressUp = (ped) => {
            if (ped.style === 'shopper' && Math.random() < 0.6) {
                this.setProp(ped, 'L', 'bag', pick(Math.random, [0xf5f0e1, 0xc8a165, 0x1565c0, 0xd32f2f, 0xffffff]));
                this.setProp(ped, 'R', 'bag', pick(Math.random, [0xf5f0e1, 0xc8a165, 0xd32f2f]));
                ped.ai.bags = true;
            } else if (ped.style === 'partier' && Math.random() < 0.4) {
                const smoke = Math.random() < 0.4;
                this.setProp(ped, 'R', smoke ? 'cigarette' : 'cup', smoke ? 0xf4f4f4 : 0xd32f2f);
                ped.ai.carry = true;
                ped.ai.phone = false;
            }
            return ped;
        };
        switch (kind) {
            case 'jog':
            case 'jogGroup': {
                const lead = this._spawnWalker(node, 'athlete');
                lead.ai.jogger = true;
                lead.ai.phone = false;
                lead.ai.walkSpeed = PED_CONFIG.JOG_SPEED * (0.85 + Math.random() * 0.2);
                if (kind === 'jog') return 1;
                const n = 1 + ((Math.random() * 3) | 0);
                for (let i = 0; i < n; i++) this._spawnFollower(lead, i, 'athlete');
                return 1 + n;
            }
            case 'walkGroup': {
                const lead = dressUp(this._spawnWalker(node, style));
                const n = 1 + ((Math.random() * (night ? 4 : 2)) | 0);
                if (style === 'partier') lead.ai.drunk = Math.random() < 0.5 ? 0.3 + Math.random() * 0.4 : 0;
                lead.ai.walkSpeed = Math.min(lead.ai.walkSpeed, 1.3);
                lead.ai.phone = false;
                for (let i = 0; i < n; i++) {
                    const f = dressUp(this._spawnFollower(lead, i, style));
                    f.ai.drunk = lead.ai.drunk * Math.random();
                    f.ai.phone = Math.random() < 0.1;
                }
                if (table && table.doors && Math.random() < 0.35) this._doorGoal(lead, table.doors);
                return 1 + n;
            }
            case 'dog': {
                const ped = this._spawnWalker(node, style === 'partier' || style === 'athlete' ? 'adult' : style);
                ped.ai.jogger = false;
                ped.ai.phone = false;
                ped.ai.walkSpeed = Math.min(ped.ai.walkSpeed, 1.25);
                this.scenes.addDog(ped);
                return 1;
            }
            case 'drunk': {
                const ped = dressUp(this._spawnWalker(node, 'partier'));
                ped.ai.drunk = 0.5 + Math.random() * 0.5;
                ped.ai.phone = false;
                return 1;
            }
            case 'toDoor': {
                const ped = dressUp(this._spawnWalker(node, style));
                if (table) this._doorGoal(ped, table.doors);
                return 1;
            }
            case 'fromDoor': {
                const kinds = table && table.doors;
                const doors = kinds ? nav.doorsInRing(nav.nodeX[node], nav.nodeZ[node], 0, 60, this._ring2) : [];
                let door = -1, seen = 0;
                for (let i = 0; i < doors.length; i++) {
                    if (kinds.includes(nav.doorKind[doors[i]]) && Math.random() * ++seen < 1) door = doors[i];
                }
                if (door < 0) return this._spawnWalkerKind('walk', node, style, table);
                // Steps out of the front door and heads off
                const acc = nav.doorAccess[door];
                const yaw = Math.atan2(nav.nodeX[acc] - nav.doorX[door], nav.nodeZ[acc] - nav.doorZ[door]);
                const ped = dressUp(this._makePed(nav.doorX[door], nav.doorZ[door], yaw, style));
                this._pickStops(ped, acc);
                ped.ai.direct = { x: nav.nodeX[acc], z: nav.nodeZ[acc], then: 'resume' };
                ped.state = 'walking';
                if (style === 'partier') ped.ai.drunk = Math.random() < 0.5 ? 0.4 + Math.random() * 0.5 : 0;
                let n = 1;
                if (Math.random() < 0.25) {
                    this._spawnFollower(ped, 0, style);
                    n++;
                }
                return n;
            }
            case 'toCar': {
                const ped = dressUp(this._spawnWalker(node, style));
                if (style === 'partier') ped.ai.drunk = 0.3 + Math.random() * 0.6;
                this._carGoal(ped);
                return 1;
            }
            case 'headEast':
            case 'headWest': {
                const ped = dressUp(this._spawnWalker(node, style));
                ped.ai.heading = kind === 'headEast' ? 1 : -1;
                ped.ai.stops = null;
                ped.ai.goal = null;
                if (style === 'partier' && Math.random() < 0.4) {
                    const n = 1 + ((Math.random() * 3) | 0);
                    for (let i = 0; i < n; i++) dressUp(this._spawnFollower(ped, i, style));
                    return 1 + n;
                }
                return 1;
            }
            default:
                dressUp(this._spawnWalker(node, style));
                return 1;
        }
    }

    // --------------------------------------------------------------------------------------------
    // States
    // --------------------------------------------------------------------------------------------
    _updateWalking(ped, dt) {
        const ai = ped.ai;
        const nav = this.nav;
        if (ped.state === 'crossing' && ai.crossA < 0) ped.state = 'walking';
        const crossing = ped.state === 'crossing';
        let speed = ai.walkSpeed * (crossing ? 1.1 : 1) * (1 - 0.3 * ai.drunk);
        speed *= 1 + 0.07 * Math.sin(this._time * 0.45 + ai.seed * 5);
        if (crossing && ai.hurry) speed = Math.max(speed, 3.6);
        ai.overlay = null;
        ai.pose = (ai.jogger || (crossing && ai.hurry)) ? 'run' : 'walk';

        if (!nav) {
            this._wanderWithoutNav(ped, dt);
            return;
        }

        // Off-graph legs: onto a seat, into a group, or back to the sidewalk
        if (ai.direct) {
            const d = ai.direct;
            if (this._moveTo(ped, d.x, d.z, Math.min(speed, 1.4), dt, 0.25)) {
                ai.direct = null;
                if (d.then === 'sit') this._sit(ped, d.seat);
                else if (d.then === 'join') this._arriveAtGroup(ped);
                else if (d.then === 'enter') ai.vanish = true; // indoors / into the car
                else ai.path = null;
            }
            return;
        }

        // Drunk: weaving about and the odd stumble
        if (ai.drunk > 0 && !crossing && Math.random() < dt * 0.04 * ai.drunk) {
            this._becomeIdle(ped, 0.8 + Math.random() * 1.6);
            return;
        }

        if (!ai.path) {
            if (!ai.goal) ai.goal = { type: 'stop', node: ai.heading ? this._headingStop(ped) : this._nextStop(ped) };
            const goalNode = ai.goal.type === 'stop' ? ai.goal.node : ai.goal.access;
            if (goalNode < 0) {
                this._becomeIdle(ped, 2 + Math.random() * 3);
                return;
            }
            if (!this._planPath(ped, goalNode)) {
                ai.moveSpeed = 0;
                ai.pose = 'stand';
                return;
            }
            if (ai.path.length === 0) {
                // Unreachable: pick a fresh route next time
                ai.stops = null;
                ai.goal = null;
                ai.path = null;
                this._becomeIdle(ped, 1 + Math.random() * 2);
                return;
            }
        }

        if (ai.pathIdx >= ai.path.length) {
            this._arriveAtGoal(ped);
            return;
        }

        const node = ai.path[ai.pathIdx];
        const prev = ai.pathIdx > 0 ? ai.path[ai.pathIdx - 1] : -1;
        let tx = nav.nodeX[node], tz = nav.nodeZ[node];
        if (prev >= 0 && !crossing) {
            // Keep to the right-hand side of the sidewalk
            const ex = tx - nav.nodeX[prev], ez = tz - nav.nodeZ[prev];
            const el = Math.hypot(ex, ez) || 1;
            const lane = ai.laneOffset + (ai.drunk > 0 ? Math.sin(this._time * 1.3 + ai.seed) * 0.8 * ai.drunk : 0);
            tx += (-ez / el) * lane;
            tz += (ex / el) * lane;
        }

        // Round a corner, not up to it and then away
        const after = ai.path[ai.pathIdx + 1];
        const onward = !crossing && after !== undefined && nav.edgeKind(node, after) !== WALK_EDGE.CROSSING;
        if (onward) {
            const p = ped.mesh.position, near = 1 - Math.hypot(tx - p.x, tz - p.z) / 2.4;
            if (near > 0) { tx += (nav.nodeX[after] - tx) * near * 0.35; tz += (nav.nodeZ[after] - tz) * near * 0.35; }
        }

        if (crossing) {
            // Hurry if a car turns up while we're in the road
            ai.hurry = ai.hurry || this._crossingThreat(nav.nodeX[ai.crossA], nav.nodeZ[ai.crossA], nav.nodeX[ai.crossB], nav.nodeZ[ai.crossB], speed, 0.4) !== null;
        }

        if (this._moveTo(ped, tx, tz, speed, dt, crossing ? 0.35 : onward ? 1.1 : 0.6)) {
            if (crossing && node === ai.crossB) {
                ped.state = 'walking';
                ai.hurry = false;
                ai.crossA = ai.crossB = -1;
            }
            ai.pathIdx++;
            if (ai.pathIdx < ai.path.length) {
                const next = ai.path[ai.pathIdx];
                if (nav.edgeKind(node, next) === WALK_EDGE.CROSSING) {
                    ped.state = 'waiting_to_cross';
                    ai.crossA = node;
                    ai.crossB = next;
                    ai.safeTime = 0;
                    ai.waitTime = 0;
                }
            }
        }
    }

    _arriveAtGoal(ped) {
        const ai = ped.ai;
        const goal = ai.goal;
        ai.path = null;
        ai.goal = null;
        const nav = this.nav;
        if (goal && goal.type === 'seat') {
            if (this.seatOccupant[goal.seat] === ped) {
                // Walk up to the front of the seat, then sit
                const yaw = nav.seatYaw[goal.seat];
                ai.direct = {
                    x: nav.seatX[goal.seat] + Math.sin(yaw) * 0.45,
                    z: nav.seatZ[goal.seat] + Math.cos(yaw) * 0.45,
                    then: 'sit',
                    seat: goal.seat
                };
                return;
            }
        } else if (goal && goal.type === 'group') {
            const g = goal.group;
            if (this.groups.has(g) && g.members.includes(ped)) {
                const slot = this._slotPosition(g, g.members.indexOf(ped));
                ai.direct = { x: slot.x, z: slot.z, then: 'join' };
                return;
            }
        } else if (goal && goal.type === 'door') {
            // Up to the front door and inside
            ai.direct = { x: nav.doorX[goal.door], z: nav.doorZ[goal.door], then: 'enter' };
            return;
        } else if (goal && goal.type === 'car') {
            const v = goal.vehicle;
            if (v && v.isParked && !v.isPlayer && v.driverGone && v._walkerTarget === ped &&
                Math.hypot(v.position.x - nav.nodeX[goal.access], v.position.z - nav.nodeZ[goal.access]) < 45) {
                // To the driver's door and in
                const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
                ai.direct = { x: v.position.x - fz * 1.3 + fx * 0.3, z: v.position.z + fx * 1.3 + fz * 0.3, then: 'enter' };
                return;
            }
        } else if (goal && goal.type === 'scene') {
            if (this.scenes.arrived(ped, goal)) return;
        }

        // Heading somewhere along the street (E Wooster): keep going
        if (ai.heading) {
            const p = ped.mesh.position;
            const district = districtAt(p.x, p.z);
            if (ai.heading < 0 && district.type === 'BARS') {
                // Made it downtown: into a bar (or just wander about)
                ai.heading = 0;
                if (this._doorGoal(ped, [DOOR_KIND.BAR, DOOR_KIND.FOOD])) return;
            }
            this._becomeIdle(ped, 0.3 + Math.random());
            return;
        }

        // Reached a route stop: maybe sit down or join a group nearby, otherwise pause and move on
        const p = ped.mesh.position;
        const roll = Math.random();
        if (roll < 0.3 && this._goToSeatNear(ped, p.x, p.z)) return;
        if (roll >= 0.3 && roll < 0.5 && this._goToGroupNear(ped, p.x, p.z)) return;
        this._becomeIdle(ped, 1.5 + Math.random() * 4);
    }

    _becomeIdle(ped, seconds) {
        ped.state = 'idle';
        ped.ai.timer = seconds;
        ped.ai.moveSpeed = 0;
    }

    _updateIdle(ped, dt) {
        const ai = ped.ai;
        ai.pose = 'stand';
        ai.moveSpeed = 0;
        ai.timer -= dt;
        const w = ai.chatWith;
        if (w) {
            // Stopped to talk to someone they ran into
            if (w.isDead || !w.mesh || w.state !== 'idle') ai.timer = 0;
            else {
                ai.pose = 'talk';
                this._turnTowards(ped, Math.atan2(w.mesh.position.x - ped.mesh.position.x, w.mesh.position.z - ped.mesh.position.z), dt, 5);
                ai.look = 0;
            }
        } else ai.look = 0;
        if (ai.timer <= 0) {
            ped.state = 'walking';
            ai.look = 0;
            ai.chatWith = null;
            ai.chatKey = null;
        }
    }

    /** What's got their attention, over whatever their state decided: who's talking, you, something they're staring at. */
    _attend(ped, dt, ctx) {
        const ai = ped.ai;
        if (ai.chatKey && ped.state !== 'idle') { ai.chatKey = null; ai.chatWith = null; }
        if (ai.react && ped.state !== 'fleeing') this._endReact(ped);     // (punched out of it, say)
        const p = ped.mesh.position;
        const lookAt = (q) => { ai.look = Math.max(-1.25, Math.min(1.25, angleDiff(ai.yaw, Math.atan2(q.x - p.x, q.z - p.z)))); };
        const cv = ai.talk;
        if (cv) {
            ai.speaking = cv.speaker === ped;
            if (!ai.speaking && cv.speaker && cv.speaker.mesh) lookAt(cv.speaker.mesh.position);
        }
        if (ai.sayT > 0) { ai.sayT -= dt; ai.speaking = true; }
        const sd = ai.sidestep;
        if (sd) {
            // (the sidewalk dance: one way, the other, the first way again)
            sd.t += dt;
            const v = Math.cos(sd.t * 5.2) * 1.15 * dt;
            p.x += sd.ex * v;
            p.z += sd.ez * v;
            if (sd.t > 1.8 || ped.state !== 'idle') ai.sidestep = null;
        }
        if (ai.gazeT > 0) {
            ai.gazeT -= dt;
            const q = ai.gazeAt || ctx.playerPos;
            if (q) lookAt(q);
            if (ai.gazeT <= 0 && !cv) ai.look = 0;
        }
    }

    /** A gesture over whatever else they're doing (see _applyEmote). */
    emote(ped, type, dur = 1.5) {
        if (!ped || !ped.ai || ped.isDead) return;
        ped.ai.emote = { type, t: 0, dur };
    }

    /** A scene or a person wants to say something off BARKS (npcLines.js): npcLife.js decides whether it's heard. */
    bark(ped, kind, o) {
        if (this.onBark) this.onBark(ped, kind, o);
    }

    /**
     * Something frightening at (x, z): they all get away from it in the end, but not like one machine. Most flinch and look
     * first; some freeze, cower, phone it in or get their own phone out to film it; a friend goes to the body (`other`).
     * @param {string} kind 'gunfire' | 'friend' | 'aim' | 'walkOff' | 'body'
     * @returns {boolean} whether it's news to them
     */
    startle(ped, x, z, kind = 'gunfire', other = null) {
        if (!ped || ped.isDead || !ped.mesh || ped.isPoliceOfficer) return false;
        if (!ped.ai) this._initAI(ped);
        const ai = ped.ai, st = ped.state;
        if (st === 'ragdoll' || st === 'dying' || st === 'carjacked' || st === 'held' || st === 'downed' || (ai.armed && st === 'fighting')) return false;
        const dx = ped.mesh.position.x - x, dz = ped.mesh.position.z - z, d = Math.hypot(dx, dz) || 0.01;
        const news = st !== 'fleeing';
        ped.speed = 0.18;
        ped.fleeTimer = 240;
        ped.velocity.set((dx / d) * ped.speed, 0, (dz / d) * ped.speed);
        ped.state = 'fleeing';
        if (ped.net || ped.barCtl) return news;       // (their owner, or bars.js, decides how they go)
        if (!news) {
            // Shots this close end the filming; nobody's a tourist at 10 m
            if (ai.react && (ai.react.kind === 'film' || ai.react.kind === 'call') && d < 10) this._endReact(ped);
            return false;
        }
        const r = Math.random();
        let R;
        if (kind === 'friend') R = { kind: 'help', pose: 'kneelHelp', t: 8 + Math.random() * 8, target: other, barkT: 2.5 };
        else if (kind === 'aim') R = { kind: 'surrender', pose: 'handsUp', t: 2.5 + Math.random() * 3.5 };
        else if (kind === 'walkOff' || (kind === 'body' && r < 0.5)) { ai.fleeSpeed = 3; ped.fleeTimer = 140; R = null; }
        else if (kind === 'body') R = { kind: 'call', pose: 'phoneEar', t: 6 + Math.random() * 7, phone: true, barkT: 1 };
        else if (kind === 'ambulance') { ai.fleeSpeed = 1.4; R = { kind: 'call', pose: 'phoneEar', t: 7 + Math.random() * 4, phone: true, barkT: 0.6, lines: 'callAmbulance' }; }
        else if (r < 0.14) R = { kind: 'cower', pose: 'cower', t: 4 + Math.random() * 8, barkT: 1.5 };
        else if (r < 0.22 + (ped.style === 'student' || ped.style === 'partier' ? 0.12 : 0) && d > 10) R = { kind: 'film', pose: 'film', t: 7 + Math.random() * 10, phone: true, barkT: 2 };
        else if (r < 0.42 && d > 8) R = { kind: 'call', pose: 'phoneEar', t: 6 + Math.random() * 7, phone: true, barkT: 1 };
        else if (r < 0.47) R = { kind: 'freeze', pose: 'handsUp', t: 1.5 + Math.random() * 2.5 };
        else R = { kind: 'flinch', pose: d < 22 ? 'cower' : 'stand', t: 0.25 + Math.random() * 0.5 };
        if (R) {
            R.x = x;
            R.z = z;
            if (R.phone) this.setProp(ped, 'R', 'phone', 0x111111);
        }
        ai.react = R;
        return true;
    }

    /**
     * On the phone to 911 (game.html's witnesses, witnesses.js): the phone to their ear, facing what they're reporting
     * (`R.x` / `R.z`, kept on you), backing off if you come at them, until `on` is false (then they run). Being hit,
     * grabbed or knocked down ends it (the react goes). @returns the react, or null if they can't
     */
    phoneCall(ped, on, x = 0, z = 0) {
        if (!ped || !ped.mesh) return null;
        if (!ped.ai) this._initAI(ped);
        const ai = ped.ai;
        if (!on) {
            if (ai.react && ai.react.kind === 'call911') { this._endReact(ped); ai.fleeSpeed = 4.5; ped.fleeTimer = 240; }
            return null;
        }
        if (ped.isDead || ped.net || ped.barCtl) return null;
        const st = ped.state;
        if (st === 'ragdoll' || st === 'dying' || st === 'carjacked' || st === 'held' || st === 'downed') return null;
        ped.state = 'fleeing';
        ped.fleeTimer = 240;
        const R = { kind: 'call911', pose: 'phoneEar', t: 1e9, phone: true, x, z };
        if (ai.react && ai.react.phone) this.setProp(ped, 'R', null);
        ai.react = R;
        this.setProp(ped, 'R', 'phone', 0x111111);
        return R;
    }

    _endReact(ped) {
        const R = ped.ai.react;
        ped.ai.react = null;
        if (R && R.phone) this.setProp(ped, 'R', null);
    }

    /** Busy being frightened, before running. @returns {boolean} still at it */
    _updateReact(ped, dt) {
        const ai = ped.ai, R = ai.react;
        if (R.kind === 'help' && (!R.target || !R.target.mesh)) { this._endReact(ped); return false; }
        R.t -= dt;
        if (R.t <= 0) { this._endReact(ped); return false; }
        const p = ped.mesh.position;
        ai.moveSpeed = 0;
        if (R.kind === 'call911') {
            // on the phone: an eye on you, and away if you come at them
            const dx = p.x - R.x, dz = p.z - R.z, d = Math.hypot(dx, dz) || 0.01;
            if (d < 11) {
                ai.pose = 'run';
                this._moveTo(ped, p.x + (dx / d) * 5, p.z + (dz / d) * 5, d < 6 ? 4.6 : 2.6, dt, 0.4);
                return true;
            }
            this._turnTowards(ped, Math.atan2(R.x - p.x, R.z - p.z), dt, 5);
            ai.look = 0;
            ai.pose = 'phoneEar';
            return true;
        }
        if (R.kind === 'help') {
            const b = R.target.mesh.position, d = Math.hypot(b.x - p.x, b.z - p.z);
            if (d > 1) {
                ai.pose = 'run';
                this._moveTo(ped, b.x, b.z, 4.2, dt, 0.8);
                return true;
            }
            this._turnTowards(ped, Math.atan2(b.x - p.x, b.z - p.z), dt, 6);
        } else {
            this._turnTowards(ped, Math.atan2(R.x - p.x, R.z - p.z), dt, 8);
            ai.look = Math.sin(this._time * 1.1 + ai.seed) * 0.15;
        }
        ai.pose = R.pose;
        if (R.barkT !== undefined && (R.barkT -= dt) <= 0) {
            R.barkT = 5 + Math.random() * 5;
            this.bark(ped, R.lines || (R.kind === 'help' ? 'helpVictim' : R.kind === 'cower' ? 'cower' : R.kind === 'film' ? 'film' : 'callCops'), R.lines ? { force: true } : undefined);
        }
        return true;
    }

    _wanderWithoutNav(ped, dt) {
        // Without nav data people just stroll back and forth where they stand
        const ai = ped.ai;
        if (!ai.home) ai.home = { x: ped.mesh.position.x, z: ped.mesh.position.z, dir: 1 };
        const tx = ai.home.x + Math.sin(ai.seed) * 12 * ai.home.dir;
        const tz = ai.home.z + Math.cos(ai.seed) * 12 * ai.home.dir;
        if (this._moveTo(ped, tx, tz, ai.walkSpeed, dt, 0.5)) ai.home.dir *= -1;
    }

    // ---- Crossing the street ----
    /**
     * Returns the first car that would reach the crossing a-b before a pedestrian walking at
     * `speed` gets across (or that is parked across it), or null if the road is clear.
     */
    _crossingThreat(ax, az, bx, bz, speed, margin = 1.2) {
        const L = Math.hypot(bx - ax, bz - az) || 1;
        const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
        const crossTime = L / Math.max(0.5, speed) + margin;
        const sight = PED_CONFIG.CAR_SIGHT_RANGE;
        const cars = this._cars;
        for (let i = 0; i < cars.length; i++) {
            const c = cars[i];
            const rx = mx - c.x, rz = mz - c.z;
            if (Math.abs(rx) > sight || Math.abs(rz) > sight) continue;
            if (c.speed < 0.8) {
                // Stopped cars only matter if they're sitting on the crosswalk
                const ex = bx - ax, ez = bz - az;
                let t = ((c.x - ax) * ex + (c.z - az) * ez) / (L * L);
                t = Math.max(0, Math.min(1, t));
                if (Math.hypot(c.x - (ax + ex * t), c.z - (az + ez * t)) < 2.4) return c;
                continue;
            }
            const along = rx * c.fx + rz * c.fz;
            if (along < -4) continue; // already past
            const lateral = Math.abs(rx * c.fz - rz * c.fx);
            if (lateral > L * 0.5 + 2.5) continue; // its path misses the crosswalk
            const eta = Math.max(0, along - 3) / c.speed;
            if (eta < crossTime + 1.0) return c;
        }
        return null;
    }

    _updateWaiting(ped, dt) {
        const ai = ped.ai;
        const nav = this.nav;
        const ax = nav.nodeX[ai.crossA], az = nav.nodeZ[ai.crossA];
        const bx = nav.nodeX[ai.crossB], bz = nav.nodeZ[ai.crossB];
        ai.pose = 'stand';
        ai.moveSpeed = 0;
        const faceYaw = Math.atan2(bx - ax, bz - az);
        this._turnTowards(ped, faceYaw, dt);
        ai.waitTime += dt;

        const threat = this._crossingThreat(ax, az, bx, bz, ai.walkSpeed * 1.1);
        if (threat) {
            ai.safeTime = 0;
            // Watch the approaching car
            const toCar = Math.atan2(threat.x - ped.mesh.position.x, threat.z - ped.mesh.position.z);
            ai.look = Math.max(-1.3, Math.min(1.3, angleDiff(ai.yaw, toCar)));
        } else {
            ai.safeTime += dt;
            // Look left, then right, before stepping off the curb
            ai.look = Math.sin(ai.waitTime * 3.2) > 0 ? 1.05 : -1.05;
            if (ai.safeTime >= PED_CONFIG.CROSS_SAFE_TIME + (ai.seed % 1) * 0.6) {
                ped.state = 'crossing';
                ai.look = 0;
                ai.hurry = false;
                return;
            }
        }
        if (ai.waitTime > PED_CONFIG.CROSS_GIVE_UP) {
            // Give up on this crossing and go somewhere else
            ped.state = 'walking';
            ai.look = 0;
            ai.path = null;
            ai.goal = null;
            ai.stops = null;
        }
    }

    /** The car (if any) about to run this ped down: { car, lateral } */
    _carBearingDown(ped) {
        const p = ped.mesh.position;
        const cars = this._cars;
        for (let i = 0; i < cars.length; i++) {
            const c = cars[i];
            if (c.speed < 4) continue;
            const rx = p.x - c.x, rz = p.z - c.z;
            if (Math.abs(rx) > 20 || Math.abs(rz) > 20) continue;
            const along = rx * c.fx + rz * c.fz;
            if (along < 0 || along / c.speed > 1.1) continue;
            const lateral = rx * c.fz - rz * c.fx;
            if (Math.abs(lateral) > 1.6) continue;
            return { car: c, lateral };
        }
        return null;
    }

    /**
     * Getting out of the way of a car bearing down on us. People need a moment to notice and react
     * (longer if they're busy), some freeze in the headlights, and a sidestep only covers a couple
     * of metres, so a fast car usually gets them and a slow one usually doesn't.
     */
    _dodgeCars(ped, dt = 1 / 60) {
        const ai = ped.ai;
        const threat = this._carBearingDown(ped);
        if (!threat) {
            ai.dodgeReact = -1;
            return;
        }
        if (!(ai.dodgeReact >= 0)) {
            const busy = ped.state === 'talking' || ped.state === 'hanging_out' || ped.state === 'fighting';
            ai.dodgeReact = 0.3 + Math.random() * 0.45 + (busy ? 0.25 : 0);
            ai.dodgeFreeze = Math.random() < 0.22;
            return;
        }
        ai.dodgeReact -= dt;
        // Turn to look at it while it sinks in
        const p = ped.mesh.position;
        ai.look = Math.max(-1.3, Math.min(1.3, angleDiff(ai.yaw, Math.atan2(threat.car.x - p.x, threat.car.z - p.z))));
        if (ai.dodgeReact > 0) return;

        const c = threat.car;
        const side = threat.lateral >= 0 ? 1 : -1;
        this._releaseActivity(ped);
        ped.state = 'fleeing';
        ai.path = null;
        ai.direct = null;
        ai.dodgeReact = -1;
        if (this.onNearMiss) this.onNearMiss(ped, c.v);
        if (ai.dodgeFreeze) {
            // Rooted to the spot
            ped.fleeTimer = 45;
            ped.speed = 0;
            ped.velocity.set(0, 0, 0);
            return;
        }
        // A quick lunge to the side: ~2.5 m
        ped.fleeTimer = 34;
        ped.speed = 0.075;
        ped.velocity.set(c.fz * side * ped.speed, 0, -c.fx * side * ped.speed);
    }

    /**
     * Fleeing on the walking graph: picks a far node away from the threat (the way `velocity` points)
     * once per flight and runs the path to it. Returns false when there's no route (the caller then
     * falls back to running in a straight line).
     */
    _fleeAlongNav(ped, dt) {
        const ai = ped.ai;
        const nav = this.nav;
        const p = ped.mesh.position;
        if (!ai.fleePath) {
            if (ai.fleePlanned) return false;
            if (this._pathBudget <= 0) { ai.moveSpeed = 0; ai.pose = 'run'; return true; }
            this._pathBudget--;
            ai.fleePlanned = true;
            const start = this._currentNode(ped, 40);
            if (start < 0) return false;
            const vl = Math.hypot(ped.velocity.x, ped.velocity.z) || 1;
            const fx = ped.velocity.x / vl, fz = ped.velocity.z / vl;
            const ring = nav.walkNodesInRing(p.x, p.z, 50, 130, this._ring);
            let best = -1, bestScore = -Infinity;
            for (let i = 0; i < ring.length; i += 2) {
                const n = ring[i];
                const dx = nav.nodeX[n] - p.x, dz = nav.nodeZ[n] - p.z;
                const score = (dx * fx + dz * fz) / (Math.hypot(dx, dz) || 1) + Math.random() * 0.7;
                if (score > bestScore) { bestScore = score; best = n; }
            }
            if (best < 0) return false;
            const path = nav.findPath(start, best);
            if (!path || !path.length) return false;
            ai.fleePath = path;
            ai.fleeIdx = 0;
        }
        if (ai.fleeIdx >= ai.fleePath.length) {
            ai.fleePath = null;
            ped.fleeTimer = 0;      // got away: back to strolling
            ai.moveSpeed = 0;
            ped.state = 'walking';
            ped.speed = 0.06;
            ai.fleeSpeed = 0;
            ai.path = null; ai.goal = null; ai.stops = null; ai.direct = null;
            return true;
        }
        const node = ai.fleePath[ai.fleeIdx];
        ai.pose = 'run';
        ped.fleeTimer = Math.max(ped.fleeTimer, 30);
        if (this._moveTo(ped, nav.nodeX[node], nav.nodeZ[node], ai.fleeSpeed || (ped.hp < 45 ? 3.6 : 6.5), dt, 0.8)) ai.fleeIdx++;
        ai.pose = 'run';
        return true;
    }

    _updateFleeing(ped, dt) {
        const ai = ped.ai;
        if (ai.react && this._updateReact(ped, dt)) return;
        const stepScale = dt / (1 / 60);
        ped.fleeTimer -= stepScale;
        const p = ped.mesh.position;
        // A look back over the shoulder every so often
        ai.look = Math.sin(this._time * 0.9 + ai.seed * 3) > 0.75 ? ((ai.seed % 2) < 1 ? 1.25 : -1.25) : 0;
        // Run along the sidewalk graph (not straight through buildings)
        if (this.nav && !ai.fleeStraight && this._fleeAlongNav(ped, dt)) return;
        p.x += ped.velocity.x * stepScale;
        p.z += ped.velocity.z * stepScale;
        p.y = ped.floorY || this.groundAt(p.x, p.z);
        const vlen = Math.hypot(ped.velocity.x, ped.velocity.z);
        if (vlen > 1e-4) this._turnTowards(ped, Math.atan2(ped.velocity.x, ped.velocity.z), dt, 14);
        ai.pose = vlen > 1e-4 ? 'run' : 'stand'; // (frozen in the headlights)
        ai.moveSpeed = vlen * 60;
        if (ped.fleeTimer <= 0) {
            ped.state = 'walking';
            ped.speed = 0.06;
            ai.fleeSpeed = 0;
            ai.path = null;
            ai.goal = null;
            ai.stops = null;
            ai.direct = null;
        }
    }

    _updateTalking(ped, dt, ctx) {
        const ai = ped.ai;
        const stepScale = dt / (1 / 60);
        ped.talkTimer -= stepScale;
        const pp = ctx.playerPos || ctx.center;
        const p = ped.mesh.position;
        const toPlayer = Math.atan2(pp.x - p.x, pp.z - p.z);
        ai.moveSpeed = 0;
        const act = ai.resumeState === 'activity' ? ai.act : null;
        if (act && act.stay) {
            // Lying down / kneeling: stay put, just turn the head and answer
            ai.pose = act.pose;
            ai.speaking = true;
            ai.look = Math.max(-1.2, Math.min(1.2, angleDiff(ai.yaw, toPlayer)));
        } else if (ai.resumeState === 'sitting' && ai.seat >= 0) {
            // Stay seated, just turn to look at the player
            ai.yaw = this.nav.seatYaw[ai.seat];
            ped.mesh.rotation.set(0, ai.yaw, 0);
            ai.pose = 'sit';
            ai.look = Math.max(-1.2, Math.min(1.2, angleDiff(ai.yaw, toPlayer)));
        } else {
            this._turnTowards(ped, toPlayer, dt, 10);
            ai.pose = 'talk';
            ai.speaking = true;
            ai.look = 0;
            // In your face (game.html STREET TALK): they walk right up to you and stand there
            const d = Math.hypot(pp.x - p.x, pp.z - p.z);
            if (ai.inFace && d > 0.8) {
                const step = Math.min(d - 0.75, 2.2 * dt);
                p.x += ((pp.x - p.x) / d) * step;
                p.z += ((pp.z - p.z) / d) * step;
                p.y = ped.floorY || this.groundAt(p.x, p.z);
                ai.moveSpeed = 2.2;
                ai.pose = 'walk';
            }
        }
        // (ai.talkRange: someone talked to from further off, from a car say: game.html STREET TALK)
        if (ped.talkTimer <= 0 || Math.hypot(pp.x - p.x, pp.z - p.z) > (ai.talkRange || 6.0)) {
            ai.speaking = false;
            ai.inFace = false;
            ai.talkRange = 0;
            ai.look = 0;
            const resume = ai.resumeState;
            if (resume === 'sitting' && ai.seat >= 0) ped.state = 'sitting';
            else if (resume === 'hanging_out' && ai.group) ped.state = 'hanging_out';
            else if (resume === 'activity' && ai.act) ped.state = 'activity';
            else if (resume === 'following' && ai.leader) ped.state = 'following';
            else if (resume === 'bar' && ped.barCtl) ped.state = 'bar';
            else {
                this._releaseActivity(ped);
                ped.state = 'walking';
                ai.path = null;
            }
        }
    }

    // ---- Seats ----
    _goToSeatNear(ped, x, z) {
        const nav = this.nav;
        const seats = nav.seatsInRing(x, z, 0, PED_CONFIG.SEAT_SEARCH_RADIUS, this._ring);
        let best = -1, bestD = Infinity;
        for (let i = 0; i < seats.length; i++) {
            const s = seats[i];
            if (this.seatOccupant[s]) continue;
            const d = Math.hypot(nav.seatX[s] - x, nav.seatZ[s] - z) + Math.random() * 10;
            if (d < bestD) {
                bestD = d;
                best = s;
            }
        }
        if (best < 0) return false;
        this.seatOccupant[best] = ped;
        ped.ai.seat = best;
        ped.ai.goal = { type: 'seat', seat: best, access: nav.seatAccess[best] };
        ped.ai.path = null;
        ped.state = 'walking';
        return true;
    }

    _sit(ped, seat) {
        const nav = this.nav;
        const ai = ped.ai;
        if (this.seatOccupant[seat] !== ped) {
            ai.seat = -1;
            ped.state = 'walking';
            return;
        }
        const yaw = nav.seatYaw[seat];
        ped.mesh.position.set(nav.seatX[seat] - Math.sin(yaw) * 0.1, this.groundAt(nav.seatX[seat] - Math.sin(yaw) * 0.1, nav.seatZ[seat] - Math.cos(yaw) * 0.1), nav.seatZ[seat] - Math.cos(yaw) * 0.1);
        ai.yaw = yaw;
        ped.mesh.rotation.set(0, yaw, 0);
        ai.seat = seat;
        ai.timer = 25 + Math.random() * 90;
        ai.pose = 'sit';
        ai.moveSpeed = 0;
        ped.state = 'sitting';
    }

    _updateSitting(ped, dt) {
        const ai = ped.ai;
        const nav = this.nav;
        ai.pose = 'sit';
        ai.moveSpeed = 0;
        ai.timer -= dt;
        if (ai.seat < 0 || !nav) {
            ped.state = 'walking';
            return;
        }
        // Chat with whoever shares the table/bench, otherwise people-watch
        const cluster = nav.seatCluster[ai.seat];
        let buddy = null;
        nav.seatGrid.forEachNear(nav.seatX[ai.seat], nav.seatZ[ai.seat], 3, (s) => {
            if (s !== ai.seat && nav.seatCluster[s] === cluster && this.seatOccupant[s] && this.seatOccupant[s].state === 'sitting') {
                buddy = this.seatOccupant[s];
            }
        });
        if (buddy) {
            const bp = buddy.mesh.position, p = ped.mesh.position;
            const to = Math.atan2(bp.x - p.x, bp.z - p.z);
            ai.look = Math.max(-1.2, Math.min(1.2, angleDiff(ai.yaw, to)));
            ai.speaking = Math.sin(this._time * 0.35 + ai.seed * 3) > 0.2;
        } else {
            ai.look = Math.sin(this._time * 0.25 + ai.seed) * 0.8;
            ai.speaking = false;
        }
        if (ai.timer <= 0) this._standUp(ped);
    }

    _standUp(ped) {
        const ai = ped.ai;
        const nav = this.nav;
        const seat = ai.seat;
        this._releaseActivity(ped);
        ai.speaking = false;
        ai.look = 0;
        ped.state = 'walking';
        ai.goal = null;
        ai.stops = null;
        if (seat >= 0 && nav) {
            // Step forward off the seat, then head back to the sidewalk
            const yaw = nav.seatYaw[seat];
            ped.mesh.position.x += Math.sin(yaw) * 0.45;
            ped.mesh.position.z += Math.cos(yaw) * 0.45;
            const acc = nav.seatAccess[seat];
            ai.direct = { x: nav.nodeX[acc], z: nav.nodeZ[acc], then: 'resume' };
        }
    }

    // ---- Groups hanging out ----
    _createGroup(spot) {
        const nav = this.nav;
        const g = {
            spot,
            x: nav.hangX[spot],
            z: nav.hangZ[spot],
            members: [],
            maxSize: 3 + ((Math.random() * 3) | 0),
            angle0: Math.random() * TWO_PI,
            speaker: null,
            speakerTimer: 0
        };
        this.groups.add(g);
        this.hangoutGroup.set(spot, g);
        return g;
    }

    _slotPosition(g, i) {
        const n = Math.max(2, g.members.length);
        const a = g.angle0 + (i / n) * TWO_PI;
        const r = 0.5 + 0.17 * n;
        return { x: g.x + Math.sin(a) * r, z: g.z + Math.cos(a) * r };
    }

    _goToGroupNear(ped, x, z) {
        const nav = this.nav;
        let best = null, bestD = Infinity;
        for (const g of this.groups) {
            if (g.members.length >= g.maxSize) continue;
            const d = Math.hypot(g.x - x, g.z - z);
            if (d < PED_CONFIG.GROUP_SEARCH_RADIUS && d < bestD) {
                bestD = d;
                best = g;
            }
        }
        if (!best) {
            // Start a new hangout on a free patch of grass nearby
            const spots = nav.hangoutsInRing(x, z, 0, PED_CONFIG.GROUP_SEARCH_RADIUS, this._ring);
            for (let i = 0; i < spots.length; i++) {
                if (!this.hangoutGroup.has(spots[i])) {
                    best = this._createGroup(spots[i]);
                    break;
                }
            }
        }
        if (!best) return false;
        best.members.push(ped);
        ped.ai.group = best;
        ped.ai.goal = { type: 'group', group: best, access: nav.hangAccess[best.spot] };
        ped.ai.path = null;
        ped.state = 'walking';
        return true;
    }

    _arriveAtGroup(ped) {
        const ai = ped.ai;
        if (!ai.group || !this.groups.has(ai.group)) {
            ped.state = 'walking';
            ai.group = null;
            return;
        }
        ped.state = 'hanging_out';
        ai.timer = 40 + Math.random() * 150;
        ai.moveSpeed = 0;
    }

    _updateHanging(ped, dt) {
        const ai = ped.ai;
        const g = ai.group;
        if (!g || !this.groups.has(g)) {
            ped.state = 'walking';
            ai.group = null;
            return;
        }
        ai.timer -= dt;

        // Rotate who's doing the talking
        if (g.speaker === ped || !g.speaker || !g.members.includes(g.speaker)) {
            g.speakerTimer -= dt;
            if (g.speakerTimer <= 0 || !g.speaker || !g.members.includes(g.speaker)) {
                g.speaker = g.members[(Math.random() * g.members.length) | 0];
                g.speakerTimer = 3 + Math.random() * 5;
            }
        }
        ai.speaking = g.speaker === ped;

        const idx = g.members.indexOf(ped);
        const slot = this._slotPosition(g, idx);
        const p = ped.mesh.position;
        if (Math.hypot(slot.x - p.x, slot.z - p.z) > 0.12) {
            this._moveTo(ped, slot.x, slot.z, 0.9, dt, 0.08);
            ai.pose = 'walk';
        } else {
            ai.moveSpeed = 0;
            ai.pose = 'talk';
            const toCentre = Math.atan2(g.x - p.x, g.z - p.z);
            this._turnTowards(ped, toCentre, dt, 3);
            if (!ai.speaking && g.speaker) {
                const sp = g.speaker.mesh.position;
                ai.look = Math.max(-1.1, Math.min(1.1, angleDiff(ai.yaw, Math.atan2(sp.x - p.x, sp.z - p.z))));
            } else {
                ai.look = glanceAt(this._time, ai.seed, 1.7) * 0.6;
            }
        }

        if (ai.timer <= 0) {
            const acc = this.nav.hangAccess[g.spot];
            this._releaseActivity(ped);
            ped.state = 'walking';
            ai.speaking = false;
            ai.look = 0;
            ai.goal = null;
            ai.stops = null;
            ai.direct = { x: this.nav.nodeX[acc], z: this.nav.nodeZ[acc], then: 'resume' };
        }
    }

    _releaseActivity(ped) {
        const ai = ped.ai;
        if (!ai) return;
        if (ai.act) this.scenes.release(ped);
        if (ai.seat >= 0) {
            if (this.seatOccupant[ai.seat] === ped) this.seatOccupant[ai.seat] = null;
            ai.seat = -1;
        }
        if (ai.group) {
            const g = ai.group;
            const i = g.members.indexOf(ped);
            if (i >= 0) g.members.splice(i, 1);
            if (g.members.length === 0) {
                this.groups.delete(g);
                this.hangoutGroup.delete(g.spot);
            }
            ai.group = null;
        }
        if (ai.goal && (ai.goal.type === 'seat' || ai.goal.type === 'group')) ai.goal = null;
    }

    // --------------------------------------------------------------------------------------------
    // Separation (people don't walk through each other or the player)
    // --------------------------------------------------------------------------------------------
    _separate(ctx) {
        const peds = this.pedestrians;
        const n = peds.length;
        const movable = (p) => p.ai && !p.isDead && !p.isPoliceOfficer &&
            (p.state === 'walking' || p.state === 'crossing' || p.state === 'idle' || p.state === 'waiting_to_cross' ||
             p.state === 'fighting' || p.state === 'following');
        for (let i = 0; i < n; i++) {
            const a = peds[i];
            if (!movable(a)) continue;
            const pa = a.mesh.position;
            for (let j = i + 1; j < n; j++) {
                const b = peds[j];
                if (b.isDead || b.state === 'ragdoll' || !b.mesh) continue;
                const pb = b.mesh.position;
                const dx = pa.x - pb.x, dz = pa.z - pb.z;
                if (Math.abs(dx) > 0.6 || Math.abs(dz) > 0.6) continue;
                const d = Math.hypot(dx, dz);
                if (d >= 0.55 || d < 1e-4) continue;
                const push = (0.55 - d) * 0.5;
                const bMoves = movable(b);
                const sa = bMoves ? push : push * 2;
                pa.x += (dx / d) * sa;
                pa.z += (dz / d) * sa;
                if (bMoves) {
                    pb.x -= (dx / d) * push;
                    pb.z -= (dz / d) * push;
                }
            }
            if (ctx.playerOnFoot && ctx.playerPos) {
                const dx = pa.x - ctx.playerPos.x, dz = pa.z - ctx.playerPos.z;
                const d = Math.hypot(dx, dz);
                if (d < 0.7 && d > 1e-4) {
                    pa.x += (dx / d) * (0.7 - d);
                    pa.z += (dz / d) * (0.7 - d);
                    if (this.onBumped) this.onBumped(a);
                }
            }
        }
    }

    // --------------------------------------------------------------------------------------------
    // Fist fights
    // --------------------------------------------------------------------------------------------
    /**
     * The player punched `ped`. Knocks them back and makes them flinch; fighters square up,
     * everyone else runs. Enough punches knock them out (procedural death, falling away from the punch).
     * @param {Object} hit { dirX, dirZ (punch direction), damage, y (impact height), x, z }
     * @returns {{ knockedOut: boolean }}
     */
    punchPed(ped, hit) {
        if (!ped || ped.isDead || ped.state === 'ragdoll' || ped.state === 'dying') return { knockedOut: false };
        if (!ped.ai) this._initAI(ped);
        const ai = ped.ai;
        // Pinned to a wall or held down they can take a long beating, but not forever
        const heldDown = ped.state === 'held' && ai.held && (ai.held.mode === 'pin' || ai.held.mode === 'mount');
        if (heldDown && !ped.net) hit = Object.assign({}, hit, { damage: hit.damage * 0.3 });
        if (ped.net) {
            // Someone else's person: they decide whether it lands; we just show the stagger
            if (this.net) this.net.cmd('punch', { id: ped.net.id, hit: pickHit(hit) });
            ai.flinch = 1;
            ai.flinchMove = hit.move === 'kick' ? 'shove' : hit.move || 'cross';
            ai.flinchPower = hit.power || 0;
            ai.flinchSide = hit.side || (Math.random() < 0.5 ? 1 : -1);
            if (!ped.rag) this._knockLean(ped, hit, ped.state === 'downed');
            return { knockedOut: false };
        }
        ped.hp -= hit.damage;
        const p = ped.mesh.position;
        const grounded = ped.state === 'downed' || (ped.state === 'held' && ai.held && ai.held.lying);
        const pinned = ped.state === 'held' && ai.held && (ai.held.mode === 'pin' || ai.held.mode === 'mount');
        if (hit.move && hit.move !== 'shove' && hit.move !== 'kick') this.bruiseFace(ped, (pinned ? 1 : 0.5) * (hit.move === 'slap' ? 0.5 + 0.5 * (hit.power || 0) : 1));
        // Stagger back along the blow over a moment (not when lying down, or held against a wall). A shove sends
        // them back a metre or two, further with your weight behind it
        if (!grounded && ped.state !== 'held') {
            if (hit.move === 'shove' || hit.move === 'kick') {
                const v = (hit.move === 'kick' ? 8.5 : 6) + 5 * (hit.power || 0);      // (they travel v * dur / 2)
                ai.shoveX = hit.dirX * v;
                ai.shoveZ = hit.dirZ * v;
                ai.shoveT = ai.shoveDur = 0.42;
                ai.stagger = 0.55 + 0.35 * (hit.power || 0);   // a beat to get their feet back under them
            } else if (hit.move === 'slap' || hit.move === 'hook') {
                // Slapped or hooked: knocked along the hand's path (game.html sends that as dir), half a metre to well
                // over a metre with weight behind it, stumbling to catch themselves
                const pw = hit.power || 0;
                const v = 3.2 + 5 * pw;
                ai.shoveX = hit.dirX * v;
                ai.shoveZ = hit.dirZ * v;
                ai.shoveT = ai.shoveDur = 0.34 + 0.12 * pw;
                ai.stagger = Math.max(ai.stagger || 0, 0.4 + 0.45 * pw);
            } else {
                const power = ({ jab: 0.6, cross: 1, uppercut: 1.2, stomp: 0 }[hit.move] ?? 1) * (1 + (hit.power || 0));
                ai.shoveX = hit.dirX * 1.8 * power;
                ai.shoveZ = hit.dirZ * 1.8 * power;
                ai.shoveT = ai.shoveDur = 0.25;
            }
        }
        ai.flinchPower = hit.power || 0;
        ai.flinchMove = hit.move === 'kick' ? 'shove' : hit.move || 'cross';    // (folded back by it, as by a shove)
        ai.flinch = 1;
        ai.flinchSide = hit.side || (Math.random() < 0.5 ? 1 : -1);
        this._knockLean(ped, hit, grounded);
        ai.punching = 0; // a hit interrupts their own swing
        if (ai.held) ai.held.escape = Math.max(0, ai.held.escape - 0.35); // a beating saps the will to wriggle free
        if (ped.hp <= 0) {
            if (ped.isPoliceOfficer) return { knockedOut: true }; // police.js handles officers
            const kill = { x: hit.x, y: hit.y !== undefined ? hit.y : p.y + 1.6, z: hit.z, dirX: hit.dirX, dirY: 0, dirZ: hit.dirZ };
            if (!pinned) Object.assign(kill, { move: hit.move || 'cross', power: hit.power || 0, side: hit.side });     // (which way they go down: bodyRagdoll.js)
            if (grounded) this._dieOnGround(ped, kill);
            else {
                if (ped.state === 'held') ai.held = null;
                if (pinned) ped.state = 'idle';
                this.startShotDeath(ped, kill);
                if (pinned) this.slumpDead(ped);   // beaten to death against the wall: down it they slide
            }
            return { knockedOut: true, pinned };
        }
        if (ped.isPoliceOfficer) return { knockedOut: false };
        if (this.onHurt) this.onHurt(ped, 'punch');
        if (grounded) {
            ai.downT = Math.max(ai.downT || 0, 1.2) + 0.5; // kept down by the beating
            ai.getUp = 0;
            if (ped.state === 'downed' && ai.downPose !== 'wall') {
                // Booted where they lie, or hit again on the way down: the body goes with it
                if (ped.rag) ped.rag.hit(hit);
                else if (hit.move === 'kick') this._startRag(ped, Object.assign({}, hit, { power: (hit.power || 0) * 0.6 }), false);
            }
            return { knockedOut: false };
        }
        if (ped.state === 'held') return { knockedOut: false, pinned };
        if (hit.knock && Math.random() < hit.knock + (ped.hp < 40 ? 0.25 : 0)) {
            this.knockDown(ped, hit.dirX, hit.dirZ, null, undefined, hit);
            return { knockedOut: false, knockedDown: true };
        }
        this._releaseActivity(ped);
        ai.direct = null;
        ai.path = null;
        if (ai.fighter) {
            ped.state = 'fighting';
            ai.fightTime = 0;
            ai.punchCd = 0.5 + Math.random() * 0.5;
        } else {
            ped.state = 'fleeing';
            ped.fleeTimer = 240;
            ped.speed = 0.17;
            ped.velocity.set(hit.dirX * ped.speed, 0, hit.dirZ * ped.speed);
        }
        return { knockedOut: false };
    }

    // --------------------------------------------------------------------------------------------
    // Their things (looseThings.js)
    // --------------------------------------------------------------------------------------------
    /** Takes what's in their hand ('R' / 'L'): returns the part it was (PROP_PARTS), or null. A phone doesn't come back. */
    takeHandProp(ped, slot) {
        const rig = ped && ped.mesh && ped.mesh.userData.rig;
        const b = rig && rig.props[slot];
        if (!b) return null;
        const ai = ped.ai || {};
        if (ai.react && ai.react.phone && slot === 'R') { ai.react.phone = false; this._endReact(ped); }
        this.setProp(ped, slot, null);
        if (b.part === 'phone') { ai.phone = false; ai.noPhone = true; ai.phoneProp = false; }
        return b.part;
    }

    /**
     * Someone you've taken something from: up out of their seat and after you (walking, running if you get away) to arm's
     * length, facing you, for `secs` (looseThings.js does the talking). `onEnd(ped, why)`: 'time', 'far' (you got away),
     * 'off' (you're in a car, or gone). Only people on the street: those indoors and in bars are run by their own code.
     * @returns {boolean} whether they came after you
     */
    confront(ped, secs = 15, onEnd = null) {
        if (!ped || ped.isDead || !ped.mesh || ped.net || ped.barCtl || ped.intPerson || ped.isPoliceOfficer || ped.isClerk) return false;
        if (!ped.ai) this._initAI(ped);
        const st = ped.state, ai = ped.ai;
        if (st === 'ragdoll' || st === 'dying' || st === 'dead' || st === 'carjacked' || st === 'held' || st === 'downed' || st === 'fighting') return false;
        if (st === 'confront' && ai.confront) { ai.confront.t = Math.max(ai.confront.t, secs); if (onEnd) ai.confront.onEnd = onEnd; return true; }
        if (ai.react) this._endReact(ped);
        this._releaseActivity(ped);
        ai.direct = null;
        ai.path = null;
        ped.state = 'confront';
        ai.confront = { t: secs, onEnd };
        return true;
    }

    /** Lets them go back to their day (or `then`: 'fight' squares up to you, 'flee' runs off). */
    endConfront(ped, then = 'walk') {
        if (!ped || !ped.ai) return;
        ped.ai.confront = null;
        if (ped.state !== 'confront') return;
        if (then === 'fight') { this.fightPlayer(ped); return; }
        if (then === 'flee') {
            ped.state = 'fleeing';
            ped.fleeTimer = 160;
            ped.speed = 0.15;
            return;
        }
        ped.state = 'walking';
        ped.ai.goal = null;
        ped.ai.pose = 'walk';
    }

    /** Squares up to you (as if you'd hit them). */
    fightPlayer(ped) {
        if (!ped || ped.isDead || !ped.mesh || ped.net || ped.barCtl || ped.isPoliceOfficer) return false;
        if (!ped.ai) this._initAI(ped);
        const ai = ped.ai, st = ped.state;
        if (st === 'ragdoll' || st === 'dying' || st === 'dead' || st === 'carjacked' || st === 'held' || st === 'downed') return false;
        if (ai.react) this._endReact(ped);
        this._releaseActivity(ped);
        ai.confront = null;
        ai.fighter = true;
        ped.state = 'fighting';
        ai.fightTime = 0;
        ai.punchCd = 0.5 + Math.random() * 0.4;
        return true;
    }

    _updateConfront(ped, dt, ctx) {
        const ai = ped.ai, C = ai.confront, pp = ctx.playerPos;
        if (!C) { this.endConfront(ped); return; }
        C.t -= dt;
        const p = ped.mesh.position;
        const dx = pp ? pp.x - p.x : 0, dz = pp ? pp.z - p.z : 0, d = Math.hypot(dx, dz);
        const why = !pp || !ctx.playerOnFoot ? 'off' : d > 28 ? 'far' : C.t <= 0 ? 'time' : null;
        if (why) {
            this.endConfront(ped);
            if (C.onEnd) C.onEnd(ped, why);
            return;
        }
        this._turnTowards(ped, Math.atan2(dx, dz), dt, 8);
        ai.look = 0;
        if (d > 1.6) {
            // after you: a brisk walk, a run once you're getting away
            const run = d > 5, v = run ? 3.8 : 1.6, step = Math.min(d - 1.35, v * dt);
            p.x += (dx / d) * step;
            p.z += (dz / d) * step;
            ai.moveSpeed = v;
            ai.pose = run ? 'run' : 'walk';
        } else {
            ai.moveSpeed = 0;
            ai.pose = 'stand';
        }
    }

    /**
     * Something of theirs is thrown: they watch it go, open-mouthed, run after it, bend down for it and look it over; then
     * it's back to their day, or (it's broken) straight at you. looseThings.js does the talking and says how it is.
     * @param {Object} h { pos() -> { x, y, z } or null (gone: you picked it up), speed() (m/s), clear(a, b) -> nothing solid
     *   between (optional), grab() -> { broken } (it's in their hand now), look({ broken }), end(why): 'kept', 'fight' (they've
     *   reached you), 'lost' (you got away), 'gone', 'stuck' (it's out of reach) }
     * @returns {boolean} whether they can (as confront)
     */
    fetchThing(ped, h) {
        if (!ped || !h.pos()) return false;
        if (ped.state !== 'fetch' && !this.confront(ped, 1)) return false;
        const ai = ped.ai;
        ai.confront = null;
        ai.punching = 0;
        ai.gazeT = 0;
        ped.state = 'fetch';
        ai.fetch = { h, phase: 'watch', t: 0, k: 0, pitch: 0, broken: false, seeT: 0, clear: true };
        this.emote(ped, Math.random() < 0.6 ? 'handsHead' : 'coverMouth', 1.5);
        return true;
    }

    _endFetch(ped, why) {
        const ai = ped.ai, F = ai.fetch;
        ai.fetch = null;
        ai.look = 0;
        ai.path = null;
        ai.goal = null;
        if (ped.state === 'fetch') { ped.state = 'walking'; ai.pose = 'walk'; }
        if (F && F.h.end) F.h.end(why);
    }

    _updateFetch(ped, dt, ctx) {
        const ai = ped.ai, F = ai.fetch, p = ped.mesh.position;
        if (!F) { this._endFetch(ped, 'gone'); return; }
        F.t += dt;
        ai.pose = 'stand';
        ai.moveSpeed = 0;
        const next = (phase) => { F.phase = phase; F.t = 0; ai.path = null; };
        if (F.phase === 'watch' || F.phase === 'run' || (F.phase === 'reach' && !F.got)) {
            const at = F.h.pos();
            if (!at) { this._endFetch(ped, 'gone'); return; }
            const dx = at.x - p.x, dz = at.z - p.z, d = Math.hypot(dx, dz), way = Math.atan2(dx, dz);
            // eyes on it all the way, up and down again
            ai.look = Math.max(-1.25, Math.min(1.25, angleDiff(ai.yaw, way)));
            F.pitch = Math.max(-0.7, Math.min(0.75, Math.atan2(p.y + 1.6 - at.y, Math.max(d, 0.5))));
            if (F.phase === 'watch') {
                this._turnTowards(ped, way, dt, 5);
                // (till it's down, and a moment for it to sink in)
                F.down = F.h.speed() < 1.5 ? (F.down || 0) + dt : 0;
                if ((F.t > 1 && F.down > 0.35) || F.t > 3.2) next('run');
                return;
            }
            if (F.phase === 'reach') {
                this._turnTowards(ped, way, dt, 6);
                ai.pose = 'reach';
                F.k = smooth01(F.t / 0.55);
                if (F.t > 0.7) { F.got = true; F.broken = !!(F.h.grab() || {}).broken; }
                return;
            }
            if (d < 0.75 && F.h.speed() < 2.5) {
                if (Math.abs(at.y - p.y) > 1.3) { this._endFetch(ped, 'stuck'); return; }
                next('reach');
                return;
            }
            // (on a roof, or down where they can't go)
            if (F.t > 24 || (Math.abs(at.y - p.y) > 2 && F.h.speed() < 1 && (d < 8 || F.t > 2))) { this._endFetch(ped, 'stuck'); return; }
            if (!this._runTo(ped, F, at, d, Math.min(4.6, Math.max(1.3, d * 1.9)), 0.45, dt)) this._endFetch(ped, 'stuck');
            return;
        }
        if (F.phase === 'reach') {
            // back up with it
            ai.pose = 'reach';
            F.k = 1 - smooth01((F.t - 0.7) / 0.5);
            F.pitch = 0.2;
            if (F.t > 1.2) next('look');
            return;
        }
        const pp = ctx.playerPos, dx = pp ? pp.x - p.x : 0, dz = pp ? pp.z - p.z : 0, d = Math.hypot(dx, dz);
        if (F.phase === 'look') {
            // turning it over in their hand; then, if it's broken, up at you
            const up = F.broken && F.t > 1.5;
            F.holds = true;
            F.pitch = up ? 0 : 0.5;
            ai.look = 0;
            if (F.t > 0.45 && !F.said) { F.said = true; F.h.look({ broken: F.broken }); }
            if (up && pp) this._turnTowards(ped, Math.atan2(dx, dz), dt, 6);
            if (F.t < (F.broken ? 2.2 : 1.9)) return;
            if (!F.broken) { this._endFetch(ped, 'kept'); return; }
            F.holds = false;
            next('back');
            return;
        }
        // coming for you
        F.pitch = 0;
        ai.look = 0;
        if (!pp || !ctx.playerOnFoot || d > 60 || F.t > 22) { this._endFetch(ped, 'lost'); return; }
        if (d < 2.4) { this._endFetch(ped, 'fight'); return; }
        if (!this._runTo(ped, F, pp, d, 4.4, 1.6, dt)) this._endFetch(ped, 'lost');
    }

    /** Runs to `at`, d off: straight at it, or by the sidewalks while there's a building in between. @returns false: no way there */
    _runTo(ped, F, at, d, speed, arrive, dt) {
        const ai = ped.ai, nav = this.nav, p = ped.mesh.position;
        ai.pose = 'run';
        if ((F.seeT -= dt) <= 0) { F.seeT = 0.4; F.clear = d < 2 || !F.h.clear || F.h.clear(p, at); }
        if (!F.clear && nav) {
            if (!ai.path || ai.pathIdx >= ai.path.length) {
                const goal = nav.nearestWalkNode(at.x, at.z, 60);
                if (goal < 0 || (F.routes || 0) > 3) { if (d > 6) return false; }
                else if (this._planPath(ped, goal)) F.routes = (F.routes || 0) + 1;
            }
            const n = ai.path && ai.path[ai.pathIdx];
            if (n !== undefined && n !== null) { if (this._moveTo(ped, nav.nodeX[n], nav.nodeZ[n], 4.4, dt, 1.1)) ai.pathIdx++; return true; }
            if (d > 6) { ai.moveSpeed = 0; ai.pose = 'stand'; return true; }
        }
        ai.path = null;
        this._moveTo(ped, at.x, at.z, speed, dt, arrive);
        return true;
    }

    /**
     * A slap's or a hook's whole-body reaction (posed in the flinch code): they tip the way the hand went, the upper body
     * thrown after it and a foot stepping out to catch them. Lasts longer than the head's whip.
     */
    _knockLean(ped, hit, grounded) {
        const ai = ped.ai;
        if (grounded || (hit.move !== 'slap' && hit.move !== 'hook')) return;
        const l = Math.hypot(hit.dirX || 0, hit.dirZ || 0);
        if (l < 1e-6) return;
        const pw = hit.power || 0;
        ai.knock = { t: 0, dur: 0.75 + 0.35 * pw, x: hit.dirX / l, z: hit.dirZ / l, amt: 0.6 + 0.6 * pw };
    }

    _updateFighting(ped, dt, ctx) {
        const ai = ped.ai;
        const pp = ctx.playerPos;
        ai.fightTime += dt;
        if (!pp || !ctx.playerOnFoot) {
            ped.state = 'walking';
            ai.punching = 0;
            return;
        }
        const p = ped.mesh.position;
        const dx = pp.x - p.x, dz = pp.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist > (ai.armed ? 45 : 18) || ai.fightTime > 45) {
            // Lost interest
            ped.state = 'walking';
            ai.punching = 0;
            return;
        }
        this._turnTowards(ped, Math.atan2(dx, dz), dt, 10);
        ai.look = 0;
        if (ai.armed) { this._fightArmed(ped, dt, ctx, dx, dz, dist); return; }
        if (ai.stagger > 0) {
            // Shoved: catching their balance before they come back at you
            ai.stagger -= dt;
            ai.moveSpeed = 0;
            ai.pose = 'fight';
        } else if (dist > 1.05 && ai.punching <= 0) {
            // Close the distance, guard up
            const step = Math.min(dist - 1.0, 2.6 * dt);
            p.x += (dx / dist) * step;
            p.z += (dz / dist) * step;
            ai.moveSpeed = 2.6;
            ai.pose = dist > 3 ? 'run' : 'fight';
        } else {
            ai.moveSpeed = 0;
            ai.pose = 'fight';
        }
        p.y = ped.floorY || this.groundAt(p.x, p.z);

        // Throw punches: wind up, strike, recover
        ai.punchCd -= dt;
        if (ai.punching <= 0 && ai.punchCd <= 0 && dist < 1.6 && ai.flinch < 0.3 && !(ai.stagger > 0)) {
            ai.punching = 0.0001;
            ai.punchArm = -ai.punchArm;
            ai.hitThisSwing = false;
        }
        if (ai.punching > 0) {
            ai.punching += dt;
            if (!ai.hitThisSwing && ai.punching >= 0.24) {
                ai.hitThisSwing = true;
                if (dist < 1.55 && typeof ctx.onPlayerHit === 'function') ctx.onPlayerHit(ped, (7 + Math.random() * 6) * (ai.punchSlow ? 0.75 : 1));
            }
            if (ai.punching >= 0.5) {
                ai.punching = 0;
                ai.punchCd = (0.6 + Math.random() * 1.0) * (ai.punchSlow || 1);
            }
        }
    }

    /** Pulls a gun: a pistol in the right hand, and from here they shoot instead of swing (ai.armed). */
    drawGun(ped) {
        const rig = ped.mesh && ped.mesh.userData.rig;
        if (!rig || !this.renderer.meshes.pistol) return false;
        if (!ped.ai) this._initAI(ped);
        const ai = ped.ai;
        if (!ai.armed) rig.bindings.push({ part: 'pistol', joint: rig.handR, color: new THREE.Color(0x1e1e1e) });
        this._releaseActivity(ped);
        ai.armed = true;
        ai.path = null;
        ai.direct = null;
        ai.punching = 0;
        ai.fightTime = 0;
        ai.fireCd = 0.7 + Math.random() * 0.6;
        ai.strafe = Math.random() < 0.5 ? -1 : 1;
        ped.state = 'fighting';
        return true;
    }

    /** Sets someone running from where they stand. */
    scare(ped) {
        if (!ped || ped.isDead || !ped.mesh) return;
        if (!ped.ai) this._initAI(ped);
        this._releaseActivity(ped);
        ped.ai.path = null;
        ped.ai.direct = null;
        ped.ai.punching = 0;
        ped.ai.fleePath = null;
        ped.ai.fleePlanned = false;
        ped.fleeTimer = 480;
        ped.state = 'fleeing';
        if (ped.barCtl && ped.barCtl.onPanic) ped.barCtl.onPanic(ped);
    }

    /** Keeps their distance, sidesteps and fires. */
    _fightArmed(ped, dt, ctx, dx, dz, dist) {
        const ai = ped.ai, p = ped.mesh.position, ux = dx / (dist || 1), uz = dz / (dist || 1);
        const want = dist > 13 ? 1 : dist < 5 ? -1 : 0, speed = want ? 2.8 : 1.1;
        if (Math.random() < dt * 0.4) ai.strafe = -ai.strafe;
        const mx = ux * want + (want ? 0 : -uz * ai.strafe), mz = uz * want + (want ? 0 : ux * ai.strafe);
        p.x += mx * speed * dt;
        p.z += mz * speed * dt;
        ai.moveSpeed = speed;
        ai.pose = 'walk';
        p.y = ped.floorY || this.groundAt(p.x, p.z);
        ai.fireCd -= dt;
        if (ai.fireCd <= 0 && ai.flinch < 0.3) {
            ai.fireCd = 0.55 + Math.random() * 1.1;
            if (typeof ctx.onPedFire === 'function') ctx.onPedFire(ped);
        }
    }

    _poseArmed(ped) {
        const rig = ped.mesh.userData.rig;
        if (!rig) return;
        rig.shoulderR.rotation.set(-1.52, 0, 0.18);
        rig.elbowR.rotation.set(0, 0, 0);
    }

    // --------------------------------------------------------------------------------------------
    // Brawls: knocked down, grabbed, dragged, pinned (the player's side is in game.html / brawl.js)
    // --------------------------------------------------------------------------------------------
    /**
     * Puts someone on the ground for a few seconds, along (dirX, dirZ): limp, thrown by the blow (`hit`: its move,
     * power, side; bodyRagdoll.js). With a `fallDur` they go over flat on a set pose in that many seconds instead (a tackle).
     */
    knockDown(ped, dirX = 0, dirZ = 0, secs = null, fallDur = 0, hit = null) {
        if (!ped || ped.isDead || ped.isPoliceOfficer || (ped.net && !ped.net.local) || !ped.mesh || ped.state === 'ragdoll' || ped.state === 'dying') return false;
        if (!ped.ai) this._initAI(ped);
        const ai = ped.ai;
        this._releaseActivity(ped);
        ai.path = null;
        ai.direct = null;
        ai.punching = 0;
        ai.held = null;
        // Shoved the way they face: on the front; otherwise on the back (now and then the side)
        const facing = Math.sin(ai.yaw) * dirX + Math.cos(ai.yaw) * dirZ;
        ai.downPose = facing > 0.3 ? 'front' : (Math.random() < 0.25 ? 'side' : 'back');
        ai.downT = secs !== null ? secs : 3 + Math.random() * 3;
        ai.downAge = 0;
        ai.fallDur = fallDur || 0.45;
        ai.getUp = 0;
        ai.fallDX = dirX;
        ai.fallDZ = dirZ;
        ai.moveSpeed = 0;
        ped.state = 'downed';
        ai.lastState = 'downed';
        ai.pose = 'downed';
        if (!fallDur && Math.hypot(dirX, dirZ) > 0.2) this._startRag(ped, Object.assign({}, hit, { dirX, dirZ }), false);
        return true;
    }

    _updateDowned(ped, dt) {
        const ai = ped.ai;
        const p = ped.mesh.position;
        ai.downAge += dt;
        if (ped.rag) { this._stepRag(ped, dt); return; }
        if (ai.downAge < 0.4) {
            // The fall carries them a little way
            const k = (0.4 - ai.downAge) * 2.5;
            p.x += ai.fallDX * k * dt * 1.6;
            p.z += ai.fallDZ * k * dt * 1.6;
        }
        p.y = ped.floorY || this.groundAt(p.x, p.z);
        ai.pose = 'downed';
        if (ai.getUp > 0) {
            ai.getUp += dt / 1.1;
            if (ai.getUp >= 1) {
                ai.getUp = 0;
                // Back up: angry ones come back for more, the rest run
                if (ai.fighter || Math.random() < 0.3) {
                    ai.fighter = true;
                    ped.state = 'fighting';
                    ai.fightTime = 0;
                    ai.punchCd = 0.4 + Math.random() * 0.4;
                } else {
                    ped.state = 'fleeing';
                    ped.fleeTimer = 240;
                    ped.speed = 0.17;
                }
                ai.lastState = ped.state;
                ai.pose = 'walk';
            }
            return;
        }
        ai.downT -= dt;
        if (ai.downT <= 0) ai.getUp = 0.001;
    }

    // ---- Limp (bodyRagdoll.js)
    /** Lets them go limp from the pose they're in, thrown by `hit` { dirX, dirZ, move, power, side }. */
    _startRag(ped, hit, dead) {
        const rig = ped.mesh && ped.mesh.userData.rig;
        if (!rig || !rig.ankleL) return false;
        const ai = ped.ai, p = ped.mesh.position;
        rig.body.scale.set(1, 1, 1);
        if (ped.rag) { ped.rag.dead = dead; ped.rag.hit(Object.assign({ dead }, hit)); }
        else {
            const walls = this.wallsNear && Math.hypot(hit.dirX || 0, hit.dirZ || 0) > 0.1 ? this.wallsNear(p, hit.dirX, hit.dirZ) : [];
            ped.rag = new BodyRagdoll(ped.mesh, Object.assign({}, hit, { dead, walls }));
        }
        ai.knock = null;
        ai.shoveT = 0;
        ai.flinch = 0;
        ai.ragBlend = null;
        ai.moveSpeed = 0;
        if (!dead && !ped.net && this.net) this.net.emit('down', { id: ped.index, hit: pickHit(hit) });
        if (dead) {
            // The state everything else knows a loose body by (cars, telekinesis, the shovel)
            ped.state = 'ragdoll';
            ped.isDead = true;
            ped.death = { done: true, spin: 0 };       // (its limbs are the ragdoll's, not the procedural death's)
            ai.deadPosed = true;
            ped.ragdollOrigin = { x: p.x, z: p.z };
            ped.ragdollDisplacement = ped.ragdollTime = ped.ragdollSettle = 0;
            ped.ragdollHeading = ai.yaw;
            ped.ragdollFace = 1;
            ped.ragdollCar = null;
            ped.ragdollContact = false;
            ped.ragdollQuat = new THREE.Quaternion();
            ped.ragdollCom = new THREE.Vector3();
            ped.ragdollVel = new THREE.Vector3();
            ped.ragdollAngVel = new THREE.Vector3();
            ped.rag.pose();
            this._ragState(ped);
        }
        return true;
    }

    /** What the shared ragdoll fields say of a jointed one. */
    _ragState(ped) {
        const R = ped.rag, v = R.velocity();
        ped.ragdollQuat.copy(ped.mesh.quaternion);
        ped.ragdollCom.set(0, 1, 0).applyQuaternion(ped.ragdollQuat).add(ped.mesh.position);
        ped.ragdollVel.set(v[0], v[1], v[2]);
        R.gave = v;
    }

    _ragFloor(ped) {
        return ped.floorY ? () => ped.floorY : this.groundAt;
    }

    /** A living person going down: when they've come to rest they lie there a moment, then stir (the lying poses). */
    _stepRag(ped, dt) {
        const R = ped.rag;
        R.step(dt, this._ragFloor(ped));
        if (R.thud && this.onThud) this.onThud(ped, R.thud);
        R.pose();
        if (R.settled) this._ragDone(ped);
    }

    /** From limp to lying: their place, heading and pose taken from the body, and the pose it's in kept to blend out of. */
    _ragDone(ped, hold = 0.35 + Math.random() * 0.9) {
        const R = ped.rag, ai = ped.ai, rig = ped.mesh.userData.rig, m = ped.mesh, p = m.position;
        ped.rag = null;
        const L = R.lie();
        const hx = R.ox + R.p[0], hy = R.oy + R.p[1], hz = R.oz + R.p[2];
        const S = { t: 0, hold, q: [], y: new THREE.Vector3() };
        const world = m.quaternion.clone();
        ai.yaw = L.yaw;
        p.set(L.x, ped.floorY || this.groundAt(L.x, L.z), L.z);
        m.rotation.set(0, L.yaw, 0);
        _rq.copy(m.quaternion).invert();
        for (const j of RAG_JOINTS) S.q.push(new THREE.Quaternion().setFromEuler(rig[j].rotation));     // (a joint's rotation is the one that's kept: joint())
        S.q[0].copy(_rq).multiply(world);
        S.y.set(hx - p.x, hy - p.y, hz - p.z).applyQuaternion(_rq);
        S.y.x /= m.scale.x; S.y.y /= m.scale.y; S.y.z /= m.scale.z;
        // (laid flat under a rig that's taller than it's wide, or the other way about: their own length, until they stir)
        const hw = m.scale.y / m.scale.x;
        S.s = L.pose === 'side' ? [1 / hw, hw, 1] : [1, hw, 1 / hw];
        S.y.sub(_rv.set(0, 0.92 * hw, 0).applyQuaternion(S.q[0]));
        ai.ragBlend = S;
        ai.downPose = L.pose;
        ai.downAge = Math.max(1, ai.downAge || 0);
        ai.downT = Math.max(ai.downT || 0, hold + RAG_WAKE + 0.2);
        ai.xf = 1;
        this._blendRag(ped, rig, 0);
    }

    /** Lays the pose they landed in over the one they're moving to (the end of _animate). */
    _blendRag(ped, rig, dt) {
        const S = ped.ai.ragBlend;
        S.t += dt;
        const u = Math.min(1, Math.max(0, (S.t - S.hold) / RAG_WAKE)), k = u * u * (3 - 2 * u);
        for (let i = 0; i < RAG_JOINTS.length; i++) {
            const q = rig[RAG_JOINTS[i]].quaternion;
            _rq.setFromEuler(rig[RAG_JOINTS[i]].rotation);
            q.copy(S.q[i]).slerp(_rq, k);
        }
        rig.body.position.lerpVectors(S.y, _rv.copy(rig.body.position), k);
        rig.body.scale.set(S.s[0] + (1 - S.s[0]) * k, S.s[1] + (1 - S.s[1]) * k, S.s[2] + (1 - S.s[2]) * k);
        if (u >= 1) ped.ai.ragBlend = null;
    }

    /**
     * A dead one, stepped by game.html's stepPedRagdoll: false when it isn't a jointed body (or no longer is).
     * Anything that changed ragdollVel since the last step (a car's tyre, the shovel) pushes the whole body.
     */
    stepDeadRag(ped, dt, onRest) {
        const R = ped.rag;
        if (!R) return false;
        if (!R.dead || ped.tkHold || !ped.ragdollVel || !R.gave) { ped.rag = null; return false; }
        const v = ped.ragdollVel, g = R.gave;
        const dx = v.x - g[0], dy = v.y - g[1], dz = v.z - g[2];
        if (dx * dx + dy * dy + dz * dz > 1e-6) R.push(dx, dy, dz);
        ped.ragdollTime += dt;
        R.step(dt, this._ragFloor(ped));
        if (R.thud && this.onThud) this.onThud(ped, R.thud);
        R.pose();
        this._ragState(ped);
        const o = ped.ragdollOrigin;
        if (o) ped.ragdollDisplacement = Math.hypot(ped.ragdollCom.x - o.x, ped.ragdollCom.z - o.z);
        if (R.settled) {
            ped.rag = null;
            ped.ragdollVel.set(0, 0, 0);
            ped.state = 'dead';
            const L = R.lie();
            ped.ragdollHeading = L.yaw;
            ped.ragdollFace = L.pose === 'back' ? -1 : 1;
            if (onRest) onRest(ped);
        }
        return true;
    }

    /** The player takes hold of someone (standing or lying). */
    grab(ped) {
        if (ped && ped.rag && !ped.rag.dead) this._ragDone(ped, 0);
        if (!ped || ped.isDead || ped.isPoliceOfficer || !ped.mesh || ped.state === 'ragdoll' || ped.state === 'dying' ||
            ped.state === 'carjacked' || ped.state === 'sitting') return false;
        if (ped.net) ped.net.local = true;   // someone else's: we move them while we hold them (game.html tells the owner)
        if (!ped.ai) this._initAI(ped);
        const ai = ped.ai;
        this._releaseActivity(ped);
        ai.path = null;
        ai.direct = null;
        ai.punching = 0;
        const lying = ped.state === 'downed';
        if (lying) ai.downPose = 'back'; // hauled by the wrists, they end up on their back
        ai.held = { mode: 'drag', lying, downPose: 'back', t: 0, escape: 0, struggle: 0.12 + Math.random() * 0.18, moving: 0 };
        ped.state = 'held';
        ai.lastState = 'held';
        ai.pose = 'held';
        return true;
    }

    /** game.html moves a held person each frame: where, which way they face, how ('drag' | 'pin'). */
    setHeld(ped, x, z, yaw, mode, dt = 0.016) {
        if (!ped || ped.state !== 'held' || !ped.ai.held) return;
        const H = ped.ai.held;
        const p = ped.mesh.position;
        const moved = Math.hypot(x - p.x, z - p.z);
        H.moving += (Math.min(1, moved / Math.max(dt, 1e-3) / 3) - H.moving) * Math.min(1, dt * 8);
        p.x = x;
        p.z = z;
        p.y = ped.floorY || this.groundAt(p.x, p.z);
        ped.ai.yaw = yaw;
        H.mode = mode;
        if (mode === 'pin' || mode === 'neck') H.lying = false;
    }

    /** Lets go. 'drop' leaves them on the ground; otherwise they stagger off (fight or flight). */
    release(ped, how = 'let') {
        if (!ped || ped.state !== 'held') return;
        const ai = ped.ai;
        const H = ai.held;
        ai.held = null;
        if (ped.net) {
            // Someone else's: back to what their game says (it's told the same)
            if (how === 'drop' && H && H.mode === 'pin') { this.knockDown(ped, 0, 0, 3); ai.downPose = 'wall'; }
            else if (H && H.lying) { this.knockDown(ped, 0, 0, 3); ai.downPose = 'back'; ai.downAge = 1; }
            ped.net.local = false;
            ped.net.releasedAt = this._time;
            return;
        }
        if (how === 'drop' && H && H.mode === 'pin') {
            // Off a wall: they slide down it and sit slumped against it (longer the worse the beating)
            this.knockDown(ped, 0, 0, ped.hp < 25 ? 8 + Math.random() * 6 : 2.5 + Math.random() * 2);
            ai.downPose = 'wall';
            return;
        }
        if (how === 'drop' || (H && H.lying)) {
            this.knockDown(ped, -Math.sin(ai.yaw) * 0.3, -Math.cos(ai.yaw) * 0.3, 1.5 + Math.random() * 2);
            if (H && H.lying) ai.downPose = H.downPose || 'back';
            ai.downAge = 1;  // already on the ground: no fall
            return;
        }
        if (ai.fighter || Math.random() < 0.35) {
            ai.fighter = true;
            ped.state = 'fighting';
            ai.fightTime = 0;
            ai.punchCd = 0.6;
        } else {
            ped.state = 'fleeing';
            ped.fleeTimer = 240;
            ped.speed = 0.17;
        }
        ai.lastState = ped.state;
        ai.pose = 'walk';
    }

    _updateHeld(ped, dt) {
        const ai = ped.ai;
        const H = ai.held;
        if (!H) {
            ped.state = 'fleeing';
            return;
        }
        H.t += dt;
        ai.pose = 'held';
        ai.moveSpeed = 0;
        // Wriggling free: standing people manage it eventually unless kept busy
        if (!H.lying && H.mode !== 'pin') {
            H.escape += dt * H.struggle;
            if (H.escape >= 1) {
                H.broke = true;
                this.release(ped, 'let');
            }
        }
    }

    /**
     * Damage to the face, in punches' worth: the skin goes red and purple, then a bloody nose and
     * mouth, swelling, cuts, blood down the shirt, and finally a smashed face with the eyes swollen shut.
     * Returns the total so far.
     */
    bruiseFace(ped, amount = 1) {
        const rig = ped && ped.mesh && ped.mesh.userData.rig;
        if (!rig || !rig.bindings || !rig.neck || ped.headGone) return 0;
        const f = (ped.faceDmg || 0) + amount;
        ped.faceDmg = f;
        const B = rig.bindings;
        const add = (part, j, hex) => { if (!B.some((b) => b.part === part)) B.push({ part, joint: j, color: new THREE.Color(hex) }); };
        const head = B.find((b) => b.part === 'head');
        if (head) {
            if (!head.skin0) head.skin0 = head.color.clone();
            head.color.copy(head.skin0).lerp(_BRUISED, Math.min(0.55, f * 0.05));
        }
        if (f >= 1) add('faceBlood', rig.neck, 0x7a0000);
        if (f >= 3) add('faceSwell', rig.neck, 0x6b3550);
        if (f >= 5) add('faceGash', rig.neck, 0x4a0000);
        if (f >= 6 && rig.torso) add('shirtBlood', rig.torso, 0x5c0000);
        if (f >= 8) {
            add('faceMash', rig.neck, 0x560000);
            const i = B.findIndex((b) => b.part === 'eyes');
            if (i >= 0) B.splice(i, 1);    // swollen shut
        }
        return f;
    }

    /** A point-blank shot to the head: there's not much head left (they're killed separately). */
    goreHead(ped) {
        if (this.onDeath) this.onDeath(ped, { head: true });
        const rig = ped && ped.mesh && ped.mesh.userData.rig;
        if (!rig || !rig.bindings || !rig.neck || ped.headGone) return;
        ped.headGone = true;
        const B = rig.bindings;
        const head = B.find((b) => b.part === 'head');
        const skin = head ? (head.skin0 || head.color).clone() : new THREE.Color(0xc68a62);
        const gone = new Set(['head', 'eyes', 'hairShort', 'hairLong', 'cap', 'policeHat', 'capBrim', 'faceBlood', 'faceSwell', 'faceGash', 'faceMash']);
        for (let i = B.length - 1; i >= 0; i--) if (gone.has(B[i].part)) B.splice(i, 1);
        B.push({ part: 'headGore', joint: rig.neck, color: new THREE.Color(0x5a0000) });
        B.push({ part: 'skullStub', joint: rig.neck, color: skin.lerp(_BRUISED, 0.3) });
        if (rig.torso && !B.some((b) => b.part === 'shirtBlood')) B.push({ part: 'shirtBlood', joint: rig.torso, color: new THREE.Color(0x5c0000) });
    }

    /**
     * A shotgun blast up close tears off a limb ('armL' | 'armR' | 'legL' | 'legR'), alive or dead:
     * a ragged stump with the bone showing is left. Returns the bindings that came off (for limbMesh)
     * or null if it was already gone.
     */
    goreLimb(ped, limb) {
        const rig = ped && ped.mesh && ped.mesh.userData.rig;
        const bit = LIMB_BITS[limb];
        if (!rig || !rig.bindings || !bit || (ped.limbsGone & bit)) return null;
        ped.limbsGone = (ped.limbsGone || 0) | bit;
        const [root, mid] = limb === 'armL' ? [rig.shoulderL, rig.elbowL] : limb === 'armR' ? [rig.shoulderR, rig.elbowR]
            : limb === 'legL' ? [rig.legL, rig.kneeL] : [rig.legR, rig.kneeR];
        const B = rig.bindings;
        const lost = [];
        for (let i = B.length - 1; i >= 0; i--) {
            const j = B[i].joint;
            if (j === root || j === mid || (j && j.parent === mid)) lost.push(B.splice(i, 1)[0]);
        }
        // (whatever was in that hand goes with it)
        if (rig.props) for (const k in rig.props) if (lost.includes(rig.props[k])) rig.props[k] = null;
        B.push({ part: 'limbStub', joint: root, color: new THREE.Color(0x5a0000) });
        B.push({ part: 'boneStub', joint: root, color: new THREE.Color(0xe6dccb) });
        if (rig.torso && !B.some((b) => b.part === 'shirtBlood')) B.push({ part: 'shirtBlood', joint: rig.torso, color: new THREE.Color(0x5c0000) });
        return lost;
    }

    /**
     * The parts goreLimb took off as one loose object pivoting at `pivot` (world), posed as they
     * were when they came off (the joints' matrices must be current). Inside it the limb runs down
     * its -Y (`axis` is the limb's world direction from the pivot), so rotation.x = -PI/2 lays it flat.
     */
    limbMesh(lost, pivot, axis) {
        const g = new THREE.Group();
        g.position.copy(pivot);
        g.rotation.order = 'YXZ';
        const q = new THREE.Quaternion().setFromUnitVectors(axis, new THREE.Vector3(0, -1, 0));
        const inv = new THREE.Matrix4().makeRotationFromQuaternion(q)
            .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
        g.quaternion.copy(q.invert());
        for (const b of lost) {
            const src = this.renderer.meshes[b.part];
            if (!src) continue;
            const m = new THREE.Mesh(src.geometry, new THREE.MeshLambertMaterial({ color: b.color }));
            m.matrixAutoUpdate = false;
            m.matrix.multiplyMatrices(inv, b.joint.matrixWorld);
            m.castShadow = true;
            g.add(m);
        }
        // Where it was torn: a bloody end
        const end = new THREE.Mesh(this.renderer.meshes.limbStub.geometry, new THREE.MeshLambertMaterial({ color: 0x5a0000 }));
        end.rotation.x = Math.PI;
        end.scale.setScalar(0.9);
        g.add(end);
        return g;
    }

    /**
     * Killed against a wall: the body slides down it and stays sat there, slumped (instead of the
     * falling death, which would tip it back through the wall). Call after the kill.
     */
    slumpDead(ped) {
        if (!ped || !ped.isDead || !ped.mesh || !ped.mesh.userData.rig) return;
        ped.death = null;
        ped.state = 'dead';
        ped.ai.deadPosed = true;
        ped.ai.held = null;
        ped.ai.wallSlump = { t: 0, side: Math.random() < 0.5 ? 1 : -1 };
    }

    _updateWallSlump(ped, dt) {
        const S = ped.ai.wallSlump;
        if (S.t > 1.2) return;   // settled
        S.t += dt;
        const rig = ped.mesh.userData.rig;
        const u = Math.min(1, S.t / 0.85);
        const k = u * u * (3 - 2 * u);
        const pitch = this._wallSit(rig, k, ped.mesh.scale.y || 1, 1, 0);
        rig.neck.rotation.set(pitch, 0.3 * k * S.side, 0.35 * k * S.side);
        rig.torso.rotation.z += 0.12 * k * S.side;
    }

    /**
     * Sitting on the ground with the back against a wall, k 0..1 of the way down (knees buckle on
     * the way); limp 0..1 lets the arms and head go. Returns the head pitch.
     */
    _wallSit(rig, k, h, limp, t) {
        const buckle = Math.sin(Math.PI * Math.min(1, k * 1.15));
        rig.body.rotation.set(0, 0, 0);
        rig.body.position.y = (0.1 / h - 0.92) * k;
        rig.legL.rotation.set(-1.45 * k, 0, 0.12 * k);
        rig.legR.rotation.set(-1.35 * k, 0, -0.14 * k);
        rig.kneeL.rotation.x = 0.15 * k + 1.0 * buckle;
        rig.kneeR.rotation.x = 0.35 * k + 0.8 * buckle;
        rig.torso.rotation.set(-0.06 * k + 0.22 * k * limp, 0, 0);
        const breathe = t ? Math.sin(t * 1.4) * 0.03 * (1 - limp) : 0;
        rig.shoulderL.rotation.set((-0.25 + breathe) * k * (1 - limp) + 0.05 * k, 0, -0.18 * k);
        rig.shoulderR.rotation.set((-0.25 - breathe) * k * (1 - limp) + 0.05 * k, 0, 0.18 * k);
        rig.elbowL.rotation.x = -0.5 * k * (1 - limp) - 0.15 * k;
        rig.elbowR.rotation.x = -0.5 * k * (1 - limp) - 0.15 * k;
        return (0.15 + 0.55 * limp) * k;
    }

    /** Killed while lying down: they stay down (handed to the ragdoll already flat on the ground). */
    _dieOnGround(ped, hit) {
        const ai = ped.ai;
        const pose = (ai.held && ai.held.lying ? ai.held.downPose : ai.downPose) || 'back';
        ai.held = null;
        ped.state = 'downed';
        this.startShotDeath(ped, hit);
        if (ped.state !== 'dying') return;
        this._beginFall(ped, hit.dirX || 0, hit.dirZ || 0, 0.15, 0, 0);
        const face = pose === 'front' ? 1 : -1;
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ai.yaw)
            .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), face * Math.PI / 2));
        ped.ragdollHeading = ai.yaw;
        ped.ragdollFace = face;
        ped.ragdollQuat.copy(q);
        ped.ragdollCom.set(0, 1.0, 0).applyQuaternion(q).add(ped.mesh.position);
        ped.ragdollCom.y = (ped.floorY || this.groundAt(ped.ragdollCom.x, ped.ragdollCom.z)) + 0.25;
        ped.ragdollVel.set((hit.dirX || 0) * 0.15, 0, (hit.dirZ || 0) * 0.15);
        ped.ragdollAngVel.set(0, 0, 0);
        const rig = ped.mesh.userData.rig;
        if (rig) rig.body.rotation.set(0, 0, 0);
    }

    /**
     * A player's body in a fight pose (multiplayer.js): o = { pose: 'held' | 'downed', mode, lying,
     * downPose, hp }. holder keeps the clocks between frames.
     */
    poseBrawlBody(holder, rig, o, dt) {
        const ai = holder.ai || (holder.ai = { downAge: 0, getUp: 0, held: { t: 0, moving: 0 } });
        const changed = ai.pose !== o.pose || ai.held.mode !== o.mode;
        ai.pose = o.pose;
        ai.held.mode = o.mode;
        ai.held.lying = !!o.lying;
        ai.downPose = o.downPose || 'back';
        ai.downAge = changed ? 0 : ai.downAge + dt;
        ai.getUp = 0;
        holder.hp = o.hp === undefined ? 100 : o.hp;
        rig.body.rotation.set(0, 0, 0);
        rig.body.position.y = 0;
        for (const j of ['legL', 'legR', 'torso']) rig[j].rotation.set(0, 0, 0);
        const pitch = this._animateBrawl(holder, rig, this._time, dt);
        rig.neck.rotation.set(pitch, 0, 0);
    }

    /** Poses for the brawl states; returns the head pitch. */
    _animateBrawl(ped, rig, t, dt) {
        const ai = ped.ai;
        const h = ped.mesh.scale.y || 1;
        const lie = (which, k) => {
            // Lying on the back / front / side (pivoting over the feet), k 0..1 of the way down
            if (which === 'side') rig.body.rotation.set(0, 0, (Math.PI / 2) * k);
            else rig.body.rotation.x = (which === 'front' ? 1 : -1) * (Math.PI / 2) * k;
            rig.body.position.y = (0.13 / h) * k;
        };
        if (ai.pose === 'downed') {
            const which = ai.downPose || 'back';
            if (which === 'wall') {
                // Sliding down the wall, sat against it, and (in time) back up
                const k = ai.getUp > 0 ? 1 - Math.min(1, ai.getUp) : Math.min(1, ai.downAge / 0.9);
                const limp = Math.max(0, Math.min(1, 1 - (ped.hp - 1) / 35));
                return this._wallSit(rig, k * k * (3 - 2 * k), h, limp, t);
            }
            if (ai.getUp > 0) {
                // Roll up to the knees, then stand
                const g = ai.getUp;
                if (g < 0.55) {
                    const k = 1 - g / 0.55;
                    lie(which, k);
                    rig.legL.rotation.x = rig.legR.rotation.x = -1.2 * (1 - k);
                    rig.kneeL.rotation.x = rig.kneeR.rotation.x = 1.9 * (1 - k * 0.5);
                    rig.shoulderL.rotation.x = rig.shoulderR.rotation.x = -0.9;
                    rig.body.position.y += -0.44 * (1 - k);
                } else {
                    const k = (g - 0.55) / 0.45;
                    rig.body.position.y = -0.44 * (1 - k);
                    rig.legL.rotation.x = -1.2 * (1 - k);
                    rig.legR.rotation.x = -0.4 * (1 - k);
                    rig.kneeL.rotation.x = 1.9 * (1 - k);
                    rig.kneeR.rotation.x = 1.0 * (1 - k);
                    rig.torso.rotation.x = 0.5 * (1 - k);
                    rig.shoulderL.rotation.x = rig.shoulderR.rotation.x = -0.6 * (1 - k);
                }
                return 0.2;
            }
            const k = Math.min(1, ai.downAge / (ai.fallDur || 0.45));
            const fall = k * k;   // gravity: slow to start, fast at the end
            lie(which, fall);
            // Arms thrown up and out as they go over, until they hit the ground
            const flail = Math.sin(Math.PI * Math.min(1, k * 1.15)) * (k < 1 ? 1 : 0);
            // Knees buckle on the way down; on the ground: writhing, an arm over the face, knees drawn up
            const hurt = 0.5 + 0.5 * Math.sin(t * 1.7);
            rig.kneeL.rotation.x = 0.6 * (1 - fall) + fall * (0.5 + hurt * 0.6);
            rig.kneeR.rotation.x = 0.4 * (1 - fall) + fall * (0.3 + (1 - hurt) * 0.5);
            rig.legL.rotation.x = -fall * (0.2 + hurt * 0.45);
            rig.legR.rotation.x = -fall * (0.1 + (1 - hurt) * 0.3);
            rig.shoulderL.rotation.set(-1.6 * fall - Math.sin(t * 2.3) * 0.3 * fall, 0, -0.3);
            rig.elbowL.rotation.x = -2.0 * fall;
            rig.shoulderR.rotation.set(-0.9 * fall + Math.sin(t * 1.9 + 1) * 0.35 * fall, 0, 0.5 * fall);
            rig.elbowR.rotation.x = -1.4 * fall;
            if (flail > 0) {
                rig.shoulderL.rotation.x -= 1.4 * flail;
                rig.shoulderR.rotation.x -= 1.2 * flail;
                rig.shoulderL.rotation.z -= 0.6 * flail;
                rig.shoulderR.rotation.z += 0.6 * flail;
                rig.elbowL.rotation.x += 1.2 * flail;
                rig.elbowR.rotation.x += 1.0 * flail;
            }
            rig.torso.rotation.x = Math.sin(t * 2.1) * 0.06 * fall;
            rig.torso.rotation.y = Math.sin(t * 1.3) * 0.12 * fall;
            if (ai.flinch > 0) {
                // A stomp: curl up tight
                const f = Math.sin(ai.flinch * Math.PI);
                rig.kneeL.rotation.x += f * 0.9;
                rig.kneeR.rotation.x += f * 0.9;
                rig.legL.rotation.x -= f * 0.7;
                rig.legR.rotation.x -= f * 0.7;
                rig.shoulderL.rotation.x -= f * 0.8;
                rig.shoulderR.rotation.x -= f * 0.8;
            }
            return -0.1 * fall;
        }
        // Held
        const H = ai.held || {};
        const daze = Math.max(0, Math.min(1, 1 - (ped.hp - 1) / 35));
        const alive = 1 - daze;
        if (H.lying && H.mode === 'mount') {
            // On their back with you on top: arms up over the face, legs bucking (less as they fade)
            lie('back', 1);
            const buck = Math.sin(t * 4.3) * alive;
            rig.shoulderL.rotation.set(-2.3 * alive - 0.2 * daze, 0, -0.35 - 0.6 * daze);
            rig.shoulderR.rotation.set(-2.2 * alive - 0.2 * daze + Math.sin(t * 5.1) * 0.25 * alive, 0, 0.35 + 0.6 * daze);
            rig.elbowL.rotation.x = -2.0 * alive - 0.2;
            rig.elbowR.rotation.x = -1.9 * alive - 0.2;
            rig.legL.rotation.x = -0.25 - 0.35 * Math.max(0, buck);
            rig.legR.rotation.x = -0.2 - 0.35 * Math.max(0, -buck);
            rig.kneeL.rotation.x = 0.4 + 0.6 * Math.max(0, buck);
            rig.kneeR.rotation.x = 0.35 + 0.6 * Math.max(0, -buck);
            rig.torso.rotation.y = Math.sin(t * 2.7) * 0.18 * alive;
            return (0.1 + Math.sin(t * 3.1) * 0.15 * alive) + daze * 0.2;
        }
        if (H.lying) {
            // Dragged along the ground by the wrists, head first: kicking, twisting, bucking
            lie('back', 1);
            const m = 0.45 + H.moving;
            rig.shoulderL.rotation.set(-2.9, 0, -0.25 + Math.sin(t * 4.1) * 0.12 * alive);
            rig.shoulderR.rotation.set(-2.9, 0, 0.25 - Math.sin(t * 3.7) * 0.12 * alive);
            rig.elbowL.rotation.x = rig.elbowR.rotation.x = -0.2;
            const kick = Math.sin(t * 6.3) * 0.6 * m * alive;
            const kick2 = Math.sin(t * 5.1 + 1.3) * 0.6 * m * alive;
            rig.legL.rotation.x = -0.25 + kick;
            rig.legR.rotation.x = -0.25 + kick2;
            rig.legL.rotation.z = Math.sin(t * 2.2) * 0.2 * alive;
            rig.legR.rotation.z = -Math.sin(t * 2.6) * 0.2 * alive;
            rig.kneeL.rotation.x = 0.3 + Math.max(0, -kick) * 1.4;
            rig.kneeR.rotation.x = 0.3 + Math.max(0, -kick2) * 1.4;
            rig.torso.rotation.y = Math.sin(t * 3.3) * 0.35 * alive;
            rig.torso.rotation.z = Math.sin(t * 2.4) * 0.15 * alive;
            return 0.2 + Math.sin(t * 4.7) * 0.3 * alive;
        }
        if (H.mode === 'neck') {
            // Held up by the throat in front of you: both hands clawing at your arm, feet scrabbling
            const step = t * 10;
            const scrab = 0.25 + H.moving;
            rig.body.position.y = 0.05;
            rig.torso.rotation.x = -0.18 + daze * 0.2;
            rig.legL.rotation.x = Math.sin(step) * 0.45 * scrab * alive + 0.1;
            rig.legR.rotation.x = -Math.sin(step) * 0.45 * scrab * alive + 0.1;
            rig.kneeL.rotation.x = 0.2 + Math.max(0, Math.cos(step)) * 0.6 * scrab * alive + daze * 0.3;
            rig.kneeR.rotation.x = 0.2 + Math.max(0, -Math.cos(step)) * 0.6 * scrab * alive + daze * 0.3;
            const w = Math.sin(t * 8) * 0.15 * alive;
            rig.shoulderL.rotation.set(-1.9 * alive + w, 0, -0.25);
            rig.shoulderR.rotation.set(-1.9 * alive - w, 0, 0.25);
            rig.elbowL.rotation.x = -1.7 * alive - 0.1;
            rig.elbowR.rotation.x = -1.7 * alive - 0.1;
            return -0.35 * alive + daze * 0.3;
        }
        if (H.mode === 'pin') {
            // Back to the wall, up on the toes, hands clawing at the grip on the collar
            // (beaten senseless: the hands drop, the knees go, the head hangs, held up by the collar)
            const daze = Math.max(0, Math.min(1, 1 - (ped.hp - 1) / 35));
            const alive = 1 - daze;
            rig.body.position.y = 0.04 - daze * 0.06;
            rig.torso.rotation.x = -0.12 + daze * 0.18;
            rig.legL.rotation.x = 0.08;
            rig.legR.rotation.x = 0.12;
            rig.kneeL.rotation.x = 0.15 + daze * 0.35 + Math.sin(t * 5) * 0.08 * alive;
            rig.kneeR.rotation.x = 0.1 + daze * 0.3 + Math.sin(t * 5 + 2) * 0.08 * alive;
            const w = Math.sin(t * 7) * 0.2 * alive;
            rig.shoulderL.rotation.set(-1.7 * alive + w + daze * 0.1, 0, -0.5 * alive - 0.15 * daze);
            rig.shoulderR.rotation.set(-1.7 * alive - w + daze * 0.1, 0, 0.5 * alive + 0.15 * daze);
            rig.elbowL.rotation.x = -1.5 * alive - 0.2 * daze;
            rig.elbowR.rotation.x = -1.5 * alive - 0.2 * daze;
            return -0.25 * alive + daze * (0.22 + Math.sin(t * 1.3) * 0.08);   // lolling, face still towards you
        }
        // Dragged on their feet, stumbling backwards, hands on the arm that has them
        const ph = t * 9 * (0.3 + H.moving);
        rig.torso.rotation.x = -0.35;
        rig.body.rotation.x = -0.12 * (0.5 + H.moving);
        rig.legL.rotation.x = Math.sin(ph) * 0.55 * (0.2 + H.moving);
        rig.legR.rotation.x = -Math.sin(ph) * 0.55 * (0.2 + H.moving);
        rig.kneeL.rotation.x = 0.25 + Math.max(0, Math.cos(ph)) * 0.5 * H.moving;
        rig.kneeR.rotation.x = 0.25 + Math.max(0, -Math.cos(ph)) * 0.5 * H.moving;
        rig.shoulderL.rotation.set(-2.0 + Math.sin(t * 6) * 0.2, 0, -0.2);
        rig.shoulderR.rotation.set(-2.0 - Math.sin(t * 6) * 0.2, 0, 0.2);
        rig.elbowL.rotation.x = -1.2;
        rig.elbowR.rotation.x = -1.2;
        return -0.3;
    }

    // --------------------------------------------------------------------------------------------
    // Procedural deaths. Every joint is a damped spring chasing a target pose; the bullet's impact
    // (where it hit and from which way) kicks the springs, sets which hands clutch the wound,
    // how the body recoils, spins, stumbles and buckles, and so which way it finally falls. Smooth
    // per-joint noise, random twitches and a per-death personality (stiffness, wobble, energy)
    // mean no two deaths play the same. The body then hands off to the shared ragdoll solver
    // (game.html stepPedRagdoll) while the limbs keep flailing procedurally until it settles.
    // --------------------------------------------------------------------------------------------
    _deathChannels(rig) {
        // [joint, axis, min, max, noiseScale]
        const C = [
            ['torso', 'x', -0.7, 1.0, 0.25], ['torso', 'y', -0.9, 0.9, 0.3], ['torso', 'z', -0.6, 0.6, 0.2],
            ['neck', 'x', -0.9, 0.9, 0.45], ['neck', 'y', -1.2, 1.2, 0.6], ['neck', 'z', -0.5, 0.5, 0.3],
            ['shoulderL', 'x', -3.0, 1.2, 1.2], ['shoulderL', 'z', -0.7, 2.7, 1.0],
            ['shoulderR', 'x', -3.0, 1.2, 1.2], ['shoulderR', 'z', -2.7, 0.7, 1.0],
            ['elbowL', 'x', -2.4, 0.0, 0.9], ['elbowR', 'x', -2.4, 0.0, 0.9],
            ['legL', 'x', -1.7, 0.9, 0.25], ['legR', 'x', -1.7, 0.9, 0.25],
            ['legL', 'z', -0.25, 0.6, 0.1], ['legR', 'z', -0.6, 0.25, 0.1],
            ['kneeL', 'x', 0.0, 2.3, 0.3], ['kneeR', 'x', 0.0, 2.3, 0.3]
        ];
        const r = Math.random;
        return C.map(([j, axis, lo, hi, scale]) => ({
            key: j + axis.toUpperCase(),
            obj: rig[j],
            axis, lo, hi, scale,
            v: rig[j].rotation[axis],
            w: 0,
            stiff: 1,
            f1: 4 + r() * 10, p1: r() * 6.3,
            f2: 9 + r() * 16, p2: r() * 6.3
        }));
    }

    /** Builds the per-death state; `hit` = {x, y, z, dirX, dirY, dirZ}. */
    _makeDeath(ped, hit, kind) {
        const rig = ped.mesh.userData.rig;
        const ai = ped.ai;
        const p = ped.mesh.position;
        const r = Math.random;
        const rr = (a, b) => a + r() * (b - a);

        let dx = hit.dirX || 0, dz = hit.dirZ || 0;
        const dl = Math.hypot(dx, dz);
        if (dl < 1e-4) { dx = -Math.sin(ai.yaw); dz = -Math.cos(ai.yaw); } else { dx /= dl; dz /= dl; }
        // Body space: +Z is the ped's front, +X its left side
        const cy = Math.cos(ai.yaw), sy = Math.sin(ai.yaw);
        const localZ = dx * sy + dz * cy;
        const localX = dx * cy - dz * sy;
        const h = ped.mesh.scale.y || 1;
        const rel = ((hit.y !== undefined ? hit.y : p.y + 1.2) - p.y) / h;
        const hx = hit.x !== undefined ? hit.x - p.x : 0, hz = hit.z !== undefined ? hit.z - p.z : 0;
        const lat = Math.max(-0.3, Math.min(0.3, hx * cy - hz * sy)); // + = struck on the ped's left
        const side = Math.abs(lat) > 0.04 ? Math.sign(lat) : (r() < 0.5 ? 1 : -1);

        let zone = 'impact';
        if (kind === 'shot') {
            zone = rel > 1.5 ? 'head'
                : rel > 1.3 ? (Math.abs(lat) > 0.1 ? 'shoulder' : 'chest')
                : rel > 1.08 ? 'chest'
                : rel > 0.86 ? 'stomach'
                : rel > 0.7 ? 'pelvis' : 'leg';
        }

        // Personality of this particular death
        const prof = {
            k: rr(28, 85),                 // joint stiffness
            zeta: rr(0.22, 0.6),           // damping ratio (low = wobbly)
            agit0: rr(0.5, 1.5),           // flailing energy
            decay: rr(0.7, 2.2),
            twitchRate: rr(1.5, 8),
            twitch: rr(4, 13),
            flail: rr(0.4, 1.5),           // limb energy while falling
            deadTwitch: r() < 0.5
        };
        const standRange = {
            head: [0.1, 0.35], chest: [0.35, 0.9], shoulder: [0.4, 1.0],
            stomach: [0.45, 1.0], pelvis: [0.4, 0.9], leg: [0.35, 0.8], impact: [0, 0]
        }[zone];
        let standTime = rr(standRange[0], standRange[1]);
        if (zone !== 'impact' && r() < 0.1) standTime = 0.12; // sometimes they just drop

        // What each arm does. Mostly they flail wildly; now and then the wounded side grabs at the
        // wound (never the face), hangs limp, reaches out, or windmills for balance
        const wounded = side > 0 ? 'L' : 'R';
        const roles = { L: 'flail', R: 'flail' };
        const other = wounded === 'L' ? 'R' : 'L';
        if (zone === 'shoulder' && r() < 0.5) roles[wounded] = 'limp';
        else if ((zone === 'chest' || zone === 'stomach' || zone === 'pelvis' || zone === 'leg') && r() < 0.25) roles[wounded] = 'clutch';
        if (zone === 'leg' && r() < 0.5) roles[other] = 'balance';
        if (zone !== 'impact' && r() < 0.12) roles[other] = 'reach';

        const D = {
            kind, zone, side, lat, localX, localZ, rel,
            dirX: dx, dirZ: dz,
            t: 0, standTime, prof, roles, wounded,
            clutchDelay: { L: rr(0.12, 0.6), R: rr(0.15, 0.7) },
            kneel: (zone === 'stomach' || zone === 'pelvis' || zone === 'head') ? r() < 0.45 : r() < 0.15,
            ch: this._deathChannels(rig),
            chByKey: null,
            vx: 0, vz: 0, spin: 0,
            stepPhase: 0, nextStep: rr(0.2, 0.45), steps: (r() * 4) | 0,
            fallT: -1, restT: -1, done: false,
            fallRoles: null, splay: null,
            // Each flailing arm snaps between random poses, slowing down as the body weakens
            flail: { L: { tgt: [0, 0, 0], next: 0 }, R: { tgt: [0, 0, 0], next: 0 } },
            air: false
        };
        D.chByKey = {};
        for (const c of D.ch) D.chByKey[c.key] = c;
        for (const a of ['L', 'R']) {
            D.chByKey['shoulder' + a + 'X'].stiff = 1.5;
            D.chByKey['shoulder' + a + 'Z'].stiff = 1.5;
            D.chByKey['elbow' + a + 'X'].stiff = 1.6;
        }
        if (roles[wounded] === 'limp') D.chByKey['shoulder' + wounded + 'X'].stiff = 0.2;

        // ---- Impact: momentum and joint kicks from where the bullet struck ----
        const shove = { head: 0.6, chest: 1.5, shoulder: 1.0, stomach: 0.7, pelvis: 0.6, leg: 0.35, impact: 0 }[zone] * rr(0.6, 1.4);
        D.vx = dx * shove;
        D.vz = dz * shove;
        // Off-centre hits twist the body around (torque = r x F about the spine)
        // Off-centre hits only twist the body slightly; the shot mostly knocks it over
        D.spin = -lat * localZ * rr(2, 5);
        const arm = Math.max(0.1, rel - 0.92); // lever arm above the hips
        const K = D.chByKey;
        K.torsoX.w += localZ * arm * rr(10, 18);
        K.torsoZ.w += -localX * arm * rr(8, 14);
        K.torsoY.w += -lat * localZ * rr(3, 7);
        K.neckX.w += localZ * (zone === 'head' ? rr(14, 22) : rr(3, 7));
        K.neckZ.w += -localX * (zone === 'head' ? rr(8, 14) : rr(2, 5));
        for (const a of ['L', 'R']) {
            const near = a === wounded ? 1.5 : 1;
            K['shoulder' + a + 'X'].w += (r() - 0.6) * rr(8, 16) * near;
            K['shoulder' + a + 'Z'].w += (a === 'L' ? 1 : -1) * rr(2, 10) * near;
            K['elbow' + a + 'X'].w += -rr(2, 9);
        }
        if (zone === 'leg') {
            K['knee' + wounded + 'X'].w += rr(8, 14);
            K['leg' + wounded + 'X'].w += localZ * rr(4, 8);
        }
        return D;
    }

    /** Target pose for the current moment (written into `tgt` by channel key). */
    _deathTargets(ped, D, tgt) {
        const t = D.t;
        const zone = D.zone;
        for (const c of D.ch) tgt[c.key] = 0;
        tgt.elbowLX = tgt.elbowRX = -0.15;

        if (D.fallT < 0) {
            const s = Math.min(1, t / Math.max(0.1, D.standTime));
            const ease = s * s * (3 - 2 * s);
            // Torso: recoil settles into a zone-specific slump
            const hunch = { head: 0.1, chest: 0, shoulder: 0.05, stomach: 0.3, pelvis: 0.2, leg: 0.1 }[zone] || 0;
            tgt.torsoX = D.localZ * 0.6 * ease + hunch * ease;
            tgt.torsoZ = -D.localX * 0.45 * ease;
            tgt.torsoY = 0;
            tgt.neckX = zone === 'head' ? -0.4 + 1.1 * ease : 0.45 * ease;
            tgt.neckY = Math.sin(t * 2.3 + D.lat * 9) * 0.4;
            // Knees give way; leg wounds drop that side, some people sink to their knees
            const buckle = { head: 1.2, chest: 0.45, shoulder: 0.35, stomach: 0.7, pelvis: 0.9, leg: 0.4 }[zone] * ease;
            const kneel = D.kneel ? Math.max(0, (s - 0.35) / 0.65) : 0;
            tgt.kneeLX = 0.12 + buckle + kneel * 1.4 + (zone === 'leg' && D.wounded === 'L' ? 1.3 : 0);
            tgt.kneeRX = 0.12 + buckle + kneel * 1.4 + (zone === 'leg' && D.wounded === 'R' ? 1.3 : 0);
            tgt.legLX = -0.15 * buckle - kneel * 0.3 - (zone === 'leg' && D.wounded === 'L' ? 0.45 : 0);
            tgt.legRX = -0.15 * buckle - kneel * 0.3 - (zone === 'leg' && D.wounded === 'R' ? 0.45 : 0);
            // Stumbling steps on top
            const stepAmp = Math.min(1, Math.hypot(D.vx, D.vz) / 0.9) * 0.5;
            tgt.legLX += Math.sin(D.stepPhase) * stepAmp;
            tgt.legRX -= Math.sin(D.stepPhase) * stepAmp;
            tgt.kneeLX += Math.max(0, Math.cos(D.stepPhase)) * stepAmp;
            tgt.kneeRX += Math.max(0, -Math.cos(D.stepPhase)) * stepAmp;

            for (const a of ['L', 'R']) {
                const out = a === 'L' ? 1 : -1; // +z on the left arm swings it outward
                let role = D.roles[a];
                if (role === 'clutch' && t < D.clutchDelay[a]) role = 'flail';
                let sx = 0, sz = 0.1, ex = -0.15;
                if (role === 'clutch') {
                    const c = {
                        chest: [-0.95, -0.55, -1.95], stomach: [-0.45, -0.35, -1.5],
                        pelvis: [-0.25, -0.3, -1.05], leg: [-0.05, -0.1, -0.35]
                    }[zone] || [-0.95, -0.55, -1.95];
                    sx = c[0]; sz = c[1]; ex = c[2];
                    if (zone === 'leg' && a === D.wounded) { sx = 0.1; sz = 0.05; ex = -0.2; tgt.torsoX += 0.25; }
                } else if (role === 'limp') {
                    sx = 0.1; sz = 0.05; ex = -0.05;
                } else if (role === 'flail') {
                    [sx, sz, ex] = this._flailTarget(D, a, t, 1);
                } else if (role === 'reach') {
                    sx = -1.55; sz = 0.15; ex = -0.15;
                } else if (role === 'balance') {
                    sx = -0.4; sz = 1.4; ex = -0.4;
                }
                tgt['shoulder' + a + 'X'] = sx;
                tgt['shoulder' + a + 'Z'] = sz * out;
                tgt['elbow' + a + 'X'] = ex;
            }
        } else {
            // In the air arms keep flailing; once down they hold the wound or lie sprawled
            for (const a of ['L', 'R']) {
                const out = a === 'L' ? 1 : -1;
                const sp = D.splay[a];
                const keep = D.fallRoles[a] === 'clutch';
                if (D.air && !keep) {
                    const f = this._flailTarget(D, a, t, 1.2);
                    tgt['shoulder' + a + 'X'] = f[0];
                    tgt['shoulder' + a + 'Z'] = f[1] * out;
                    tgt['elbow' + a + 'X'] = f[2];
                } else {
                    tgt['shoulder' + a + 'X'] = keep ? -0.9 : sp[0];
                    tgt['shoulder' + a + 'Z'] = (keep ? -0.5 : sp[1]) * out;
                    tgt['elbow' + a + 'X'] = keep ? -1.8 : sp[2];
                }
                tgt['leg' + a + 'X'] = D.splay['leg' + a][0];
                tgt['knee' + a + 'X'] = D.splay['leg' + a][1];
                tgt['leg' + a + 'Z'] = D.splay['leg' + a][2] * out;
            }
            tgt.torsoX = D.splay.torso[0];
            tgt.torsoZ = D.splay.torso[1];
            tgt.neckX = D.splay.neck[0];
            tgt.neckY = D.splay.neck[1];
        }
        return tgt;
    }

    /** Random arm pose for a flailing arm [shoulderX, shoulderZ (outward), elbowX], re-rolled often. */
    _flailTarget(D, a, t, energy) {
        const f = D.flail[a];
        if (t >= f.next) {
            const r = Math.random;
            // Wild at first, settling as the body runs out of strength
            const e = Math.max(0.25, Math.exp(-t * 0.7)) * energy;
            f.tgt[0] = -0.4 + (r() * 3.2 - 2.3) * e;   // anywhere from overhead to behind
            f.tgt[1] = 0.3 + (r() * 2.3 - 0.6) * e;    // across the chest to straight out
            f.tgt[2] = -0.2 - r() * 1.9 * Math.min(1, e + 0.2);
            f.next = t + (0.1 + r() * 0.3) * (1 + t * 0.6);
        }
        return f.tgt;
    }

    _stepDeathChannels(D, dt, agitation, stiffScale = 1) {
        const prof = D.prof;
        const tgt = this._deathTargets(null, D, this._deathTgt || (this._deathTgt = {}));
        // Random twitches/jerks
        if (Math.random() < prof.twitchRate * dt * Math.min(1, agitation + 0.15)) {
            const c = D.ch[(Math.random() * D.ch.length) | 0];
            c.w += (Math.random() - 0.5) * 2 * prof.twitch * c.scale;
        }
        const k = prof.k * stiffScale;
        const step = Math.min(dt, 1 / 30);
        for (const c of D.ch) {
            const kk = k * c.stiff;
            const damp = 2 * prof.zeta * Math.sqrt(kk);
            const noise = (Math.sin(D.t * c.f1 + c.p1) * 0.65 + Math.sin(D.t * c.f2 + c.p2) * 0.35) * c.scale * agitation;
            const acc = kk * (tgt[c.key] + noise - c.v) - damp * c.w;
            c.w += acc * step;
            c.v += c.w * step;
            if (c.v < c.lo) { c.v = c.lo; if (c.w < 0) c.w *= -0.3; }
            if (c.v > c.hi) { c.v = c.hi; if (c.w > 0) c.w *= -0.3; }
            c.obj.rotation[c.axis] = c.v;
        }
    }

    /**
     * @param {Object} ped
     * @param {Object} hit {x, y, z} impact point and {dirX, dirY, dirZ} travel direction of the shot;
     *   `explosive` throws the body straight away
     */
    startShotDeath(ped, hit = {}) {
        if (!ped || !ped.mesh || ped.state === 'dying' || ped.state === 'ragdoll') return;
        if (!ped.ai) this._initAI(ped);
        if (this.net && !ped.isPoliceOfficer && !ped.isGhostCop) {
            if (ped.net) {
                // Not ours: the owner kills them for everyone; we show it at once
                if (!hit.fromNet) this.net.cmd('kill', { id: ped.net.id, hit: pickHit(hit) });
            } else {
                this.net.emit('kill', { id: ped.index, hit: pickHit(hit) });
            }
        }
        this._releaseActivity(ped);
        ped.isDead = true;
        ped.hp = 0;
        ped.shotDeath = true;
        if (this.onDeath) this.onDeath(ped, hit);
        ped.ai.deadPosed = false;
        ped.ai.moveSpeed = 0;
        // Fists and feet: limp at the blow, thrown by it. Killed lying down: limp where they lie
        if (!hit.explosive && (hit.move || ped.state === 'downed' || ped.rag) && this._startRag(ped, hit.move ? hit : Object.assign({}, hit, { move: 'stomp' }), true)) return;
        ped.rag = null;
        ped.ai.ragBlend = null;
        if (ped.mesh.userData.rig) ped.mesh.userData.rig.body.scale.set(1, 1, 1);
        const D = this._makeDeath(ped, hit, hit.explosive ? 'blast' : 'shot');
        ped.death = D;

        if (hit.explosive) {
            const p = ped.mesh.position;
            const bx = p.x - (hit.x !== undefined ? hit.x : p.x - D.dirX);
            const bz = p.z - (hit.z !== undefined ? hit.z : p.z - D.dirZ);
            const bl = Math.hypot(bx, bz) || 1;
            D.prof.flail = Math.max(D.prof.flail, 1.2);
            this._beginFall(ped, bx / bl, bz / bl, 9 + Math.random() * 4, 7 + Math.random() * 3, 9);
            return;
        }
        ped.state = 'dying';
    }

    /** Procedural limbs for a body launched by a car (the solver in game.html moves the body). */
    attachImpactDeath(ped, dirX, dirZ, impactSpeed) {
        if (!ped || !ped.mesh || !ped.mesh.userData.rig) return;
        if (!ped.ai) this._initAI(ped);
        this._releaseActivity(ped);
        if (this.onDeath) this.onDeath(ped, { impact: true });
        const D = this._makeDeath(ped, { dirX, dirZ, y: ped.mesh.position.y + 1.1 }, 'impact');
        D.prof.flail = Math.min(1.8, 0.6 + impactSpeed * 0.06) * (0.7 + Math.random() * 0.6);
        this._prepareFallPose(D);
        D.fallT = 0;
        ped.death = D;
    }

    _prepareFallPose(D) {
        const r = Math.random;
        const rr = (a, b) => a + r() * (b - a);
        D.fallRoles = {
            L: D.roles.L === 'clutch' && r() < 0.55 ? 'clutch' : 'sprawl',
            R: D.roles.R === 'clutch' && r() < 0.55 ? 'clutch' : 'sprawl'
        };
        // Resting limbs stay roughly in the plane of the body (by the side or flung overhead), so a
        // body lying on its back doesn't end up with an arm pointing at the sky
        const restArm = () => (r() < 0.6
            ? [rr(-0.35, 0.25), rr(0.1, 1.5), rr(-0.6, 0)]
            : [rr(-3.0, -2.55), rr(0.0, 0.9), rr(-0.5, 0)]);
        D.splay = {
            L: restArm(),
            R: restArm(),
            legL: [rr(-0.35, 0.2), rr(0, 0.6), rr(0, 0.35)],
            legR: [rr(-0.35, 0.2), rr(0, 0.6), rr(0, 0.35)],
            torso: [rr(-0.3, 0.4), rr(-0.3, 0.3)],
            neck: [rr(-0.5, 0.6), rr(-1.0, 1.0)]
        };
    }

    _updateDying(ped, dt) {
        const D = ped.death;
        const rig = ped.mesh.userData.rig;
        if (!D || !rig) {
            this._beginFall(ped, -Math.sin(ped.ai.yaw), -Math.cos(ped.ai.yaw), 1.0, 0.5, 3.2);
            return;
        }
        D.t += dt;
        const prof = D.prof;

        // Root: impact momentum, balance-recovery stumbles and spin, all bleeding off
        D.nextStep -= dt;
        if (D.nextStep <= 0 && D.steps > 0) {
            D.steps--;
            D.nextStep = 0.22 + Math.random() * 0.3;
            // Stumbles carry on in the direction the shot pushed them
            const a = Math.atan2(D.dirX, D.dirZ) + (Math.random() - 0.5) * 0.9;
            const m = 0.3 + Math.random() * 0.6;
            D.vx = D.vx * 0.6 + Math.sin(a) * m;
            D.vz = D.vz * 0.6 + Math.cos(a) * m;
        }
        const fr = Math.exp(-2.2 * dt);
        D.vx *= fr;
        D.vz *= fr;
        D.spin *= Math.exp(-3.0 * dt);
        D.stepPhase += Math.hypot(D.vx, D.vz) * dt * 9;
        ped.mesh.position.x += D.vx * dt;
        ped.mesh.position.z += D.vz * dt;
        ped.mesh.position.y = ped.floorY || this.groundAt(ped.mesh.position.x, ped.mesh.position.z);
        ped.ai.yaw += D.spin * dt;
        ped.mesh.rotation.set(0, ped.ai.yaw, 0);

        const agitation = prof.agit0 * Math.exp(-prof.decay * D.t) + 0.1;
        // Head shots go limp almost at once
        const limp = D.zone === 'head' ? Math.max(0.25, 1 - D.t * 3) : 1;
        this._stepDeathChannels(D, dt, agitation, limp);

        // Hips drop as the knees bend
        const kneeAvg = (D.chByKey.kneeLX.v + D.chByKey.kneeRX.v) * 0.5;
        rig.body.position.set(0, -0.42 * (1 - Math.cos(Math.min(1.6, kneeAvg))), 0);
        rig.body.rotation.set(0, 0, Math.sin(D.t * 6.5 + D.lat * 20) * 0.05 * agitation);

        if (D.t >= D.standTime) {
            // Fall away from the shooter (along the bullet's path), give or take ~15 degrees
            const a = Math.atan2(D.dirX, D.dirZ) + (Math.random() - 0.5) * 0.5;
            const speed = 0.6 + Math.hypot(D.vx, D.vz) * 0.9;
            this._beginFall(ped, Math.sin(a), Math.cos(a), speed, 0.15 + Math.random() * 0.35, 3.0 + Math.random() * 1.8);
        }
    }

    /**
     * Hands the body to the shared ragdoll solver (game.html stepPedRagdoll), continuing from its
     * current pose. Falls/launches along (dirX, dirZ).
     */
    _beginFall(ped, dirX, dirZ, speed, up, spin) {
        const mesh = ped.mesh;
        const D = ped.death;
        const yaw = ped.ai ? ped.ai.yaw : mesh.rotation.y;
        const facing = Math.sin(yaw) * dirX + Math.cos(yaw) * dirZ;
        const fallHeading = Math.atan2(dirX, dirZ);
        ped.state = 'ragdoll';
        // isDead stays set so the body can't be killed twice; the solver bleeds it once it comes to rest
        ped.ragdollOrigin = { x: mesh.position.x, z: mesh.position.z };
        ped.ragdollDisplacement = 0;
        ped.ragdollTime = 0;
        ped.ragdollSettle = 0;
        // Falling the way it faces lands face down; falling backwards lands face up
        ped.ragdollHeading = facing >= 0 ? fallHeading : fallHeading + Math.PI;
        ped.ragdollFace = facing >= 0 ? 1 : -1;
        ped.ragdollQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0));
        // Start from the current crouch so kneeling bodies don't pop up
        const crouch = ped.mesh.userData.rig ? ped.mesh.userData.rig.body.position.y : 0;
        ped.ragdollCom = new THREE.Vector3(0, 1.0 + crouch, 0).applyQuaternion(ped.ragdollQuat).add(mesh.position);
        if (ped.mesh.userData.rig) ped.mesh.userData.rig.body.position.set(0, 0, 0);
        ped.ragdollVel = new THREE.Vector3(dirX * speed, up, dirZ * speed);
        // Tip the body's up axis towards the fall direction, and keep any spin it already had
        ped.ragdollAngVel = new THREE.Vector3(dirZ * spin, (D ? D.spin * 0.3 : 0) + (Math.random() - 0.5) * 0.3, -dirX * spin);
        if (D) {
            this._prepareFallPose(D);
            D.fallT = D.t;
        }
    }

    /** Limbs of a falling / fallen body keep moving procedurally until they settle. */
    _updateDeathMotion(ped, dt) {
        const D = ped.death;
        if (!D || D.done || !ped.mesh.userData.rig) return;
        D.t += dt;
        const since = D.t - D.fallT;
        const airborne = ped.state === 'ragdoll' && ped.ragdollCom && ped.ragdollCom.y - (ped.floorY || this.groundAt(ped.ragdollCom.x, ped.ragdollCom.z)) > 0.55 && !ped.ragdollContact;
        D.air = airborne;
        let agitation = D.prof.flail * (airborne ? 1 : 0.3) * Math.exp(-since * 0.9);
        if (ped.state === 'dead') {
            if (D.restT < 0) D.restT = D.t;
            const rest = D.t - D.restT;
            // Death twitches, then still
            agitation = D.prof.deadTwitch && rest < 2 ? 0.25 * Math.exp(-rest * 1.5) : 0;
            if (rest > 3) D.done = true;
        }
        this._stepDeathChannels(D, dt, agitation, airborne ? 0.7 : 1.1);
    }

    // --------------------------------------------------------------------------------------------
    // Animation
    // --------------------------------------------------------------------------------------------
    _poseDead(ped) {
        const rig = ped.mesh.userData.rig;
        ped.ai.deadPosed = true;
        if (!rig) return;
        rig.body.position.set(0, 0, 0);
        rig.body.rotation.set(0, 0, 0);
        rig.torso.rotation.set(0, 0, 0);
        rig.neck.rotation.set(0, 0, 0);
        rig.shoulderL.rotation.set(0, 0, -0.5);
        rig.shoulderR.rotation.set(0, 0, 0.5);
        rig.elbowL.rotation.set(0, 0, 0);
        rig.elbowR.rotation.set(0, 0, 0);
        rig.kneeL.rotation.set(0, 0, 0);
        rig.kneeR.rotation.set(0, 0, 0);
    }

    _animate(ped, dt) {
        const rig = ped.mesh.userData.rig;
        if (!rig) return;
        const ai = ped.ai;
        // (a pose 40 m off can wait a frame or two; the same beat as the drawing's)
        const C = this._lastCtx && this._lastCtx.center;
        if (C && !ped.isPoliceOfficer) {
            const ex = ped.mesh.position.x - C.x, ez = ped.mesh.position.z - C.z, e2 = ex * ex + ez * ez;
            ai.animDt = (ai.animDt || 0) + dt;
            if (e2 > 1600 && ((Math.round(this._time * 60) + (ped.index | 0)) % (e2 > 8100 ? 4 : 2))) return;
            dt = ai.animDt;          // (all of what's passed, or their legs fall behind their feet)
            ai.animDt = 0;
        }
        const B = ai.B || (ai.B = newBody(ai.seed));
        const t = this._time + ai.seed;

        // Changing what they're doing: blends from the pose they were in, rather than snapping
        const xfKey = ai.pose === 'walk' || ai.pose === 'run' ? (ai.moveSpeed > 0.05 ? ai.pose : 'stand') : ai.pose;
        if (xfKey !== ai.xfKey) {
            if (ai.xfKey !== undefined && xfKey !== 'downed' && xfKey !== 'held') {
                const snap = ai.xfSnap || (ai.xfSnap = new Float32Array(XF_JOINTS.length * 3 + 2));
                for (let i = 0; i < XF_JOINTS.length; i++) {
                    const r = rig[XF_JOINTS[i]].rotation;
                    snap[i * 3] = r.x; snap[i * 3 + 1] = r.y; snap[i * 3 + 2] = r.z;
                }
                snap[XF_JOINTS.length * 3] = rig.body.position.y;
                snap[XF_JOINTS.length * 3 + 1] = rig.body.position.z;
                ai.xf = 0;
            } else ai.xf = 1;
            ai.xfKey = xfKey;
        }

        // Looking at their phone: it's in their hand (where you can take it from, looseThings.js)
        if (!ped.net) {
            const pr = rig.props.R;
            if (ai.phone && !ai.noPhone && !pr && !ai.react) { this.setProp(ped, 'R', 'phone', 0x111111); ai.phoneProp = true; }
            else if (ai.phoneProp && (!ai.phone || ai.noPhone || ai.react)) {
                if (pr && pr.part === 'phone' && !(ai.react && ai.react.phone)) this.setProp(ped, 'R', null);
                ai.phoneProp = false;
            }
        }

        // Neutral
        rig.body.position.set(0, 0, 0);
        rig.body.rotation.set(0, 0, 0);
        rig.torso.rotation.set(0, 0, 0);
        rig.shoulderL.rotation.set(0, 0, 0.06);
        rig.shoulderR.rotation.set(0, 0, -0.06);
        rig.elbowL.rotation.set(-0.12, 0, 0);
        rig.elbowR.rotation.set(-0.12, 0, 0);
        rig.legL.rotation.set(0, 0, 0);
        rig.legR.rotation.set(0, 0, 0);
        rig.kneeL.rotation.set(0, 0, 0);
        rig.kneeR.rotation.set(0, 0, 0);
        rig.ankleL.rotation.set(0, 0, 0);
        rig.ankleR.rotation.set(0, 0, 0);

        let headPitch = 0, level = null, quick = 0;
        const pose = ai.pose;
        // Scene poses (lying down, kneeling, dancing...) come from pedestrianScenes.js
        const brawl = pose === 'downed' || pose === 'held';
        const custom = brawl ? this._animateBrawl(ped, rig, t, dt)
            : (pose === 'walk' || pose === 'run' || pose === 'reach' || pose === 'fight' || pose === 'sit' || pose === 'stand' || pose === 'talk')
                ? null : this.scenes.pose(ped, rig, t, pose);
        if (custom !== null) {
            headPitch = custom;
        } else if ((pose === 'walk' || pose === 'run') && ai.moveSpeed > 0.05) {
            const v = ai.moveSpeed / (ped.mesh.scale.z || 1), G = ai.gait, run = v > 2.4;
            ai.phase = (ai.phase || 0) + (v * dt / (cycleLength(v) * G.amp)) * TWO_PI;
            ped.walkPhase = ai.phase;
            const limp = ped.hp < 55 ? 1 - ped.hp / 110 : 0;
            // (leaning into it as they speed up, back as they slow)
            const push = dt > 0 ? Math.max(-3, Math.min(5, (v - (ai.wasV || 0)) / dt)) : 0;
            ai.lean = (ai.lean || 0) + (push * 0.03 - (ai.lean || 0)) * Math.min(1, dt * 6);
            ai.wasV = v;
            if (ai.pocket === undefined) ai.pocket = Math.random() < 0.22 ? (Math.random() < 0.5 ? 'L' : 'R') : null;
            level = gait(rig, ai.phase, v, { style: G, limp, lean: ai.lean, pocket: rig.props.L || rig.props.R || ai.drunk ? null : ai.pocket });
            quick = run ? 26 : 19;
            headPitch = level.pitch;
            // Lean into a turn
            const dy = angleDiff(ai.xfYaw === undefined ? ai.yaw : ai.xfYaw, ai.yaw);
            ai.xfYaw = ai.yaw;
            if (dt > 0) rig.body.rotation.z += Math.max(-0.14, Math.min(0.14, (dy / dt) * (run ? 0.07 : 0.03)));
            if (ped.state === 'fleeing' && run) {
                // Running for their life, not jogging: arms everywhere, some with their hands over their heads
                if ((ai.seed % 3) < 1) {
                    rig.shoulderL.rotation.set(-2.5, 0, -0.75);
                    rig.shoulderR.rotation.set(-2.5, 0, 0.75);
                    rig.elbowL.rotation.x = rig.elbowR.rotation.x = -2.1;
                } else {
                    rig.shoulderL.rotation.z = 0.3 + Math.sin(t * 5.3) * 0.18;
                    rig.shoulderR.rotation.z = -0.3 + Math.sin(t * 6.1) * 0.18;
                }
                rig.torso.rotation.x += 0.1;
            }
            if (limp > 0 && ped.state !== 'fighting') {
                // A hand clamped to the hurt side
                rig.shoulderL.rotation.set(-0.35, 0, -0.25);
                rig.elbowL.rotation.x = -1.9;
            }
            if (ai.speaking && !run && !rig.props.R) { arms(rig, B, t, dt, true, { seated: true }); quick = 12; }
            if (ai.phone && !run) {
                rig.shoulderR.rotation.set(-0.55, 0, 0.1);
                rig.elbowR.rotation.x = -1.35;
                headPitch += glanceAt(t, ai.seed, 1.9) > 0.45 ? 0 : 0.42;      // (up from it, now and then)
            }
        } else if (pose === 'reach') {
            // Down on bent knees for something on the ground, one hand out to it (_updateFetch)
            const k = ai.fetch ? ai.fetch.k : 1;
            rig.body.position.y = -0.33 * k;
            rig.legL.rotation.x = rig.legR.rotation.x = -1.1 * k;
            rig.legL.rotation.z = 0.12 * k; rig.legR.rotation.z = -0.12 * k;
            rig.kneeL.rotation.x = rig.kneeR.rotation.x = 1.75 * k;
            rig.ankleL.rotation.x = rig.ankleR.rotation.x = -0.65 * k;
            rig.torso.rotation.x = 1.15 * k;
            rig.shoulderR.rotation.set(-1.3 * k, 0, -0.04);
            rig.elbowR.rotation.x = -0.1;
            rig.shoulderL.rotation.set(-0.75 * k, 0, 0.1);
            rig.elbowL.rotation.x = -0.12 - 0.9 * k;
            headPitch = -0.35 * k;
            quick = 16;
        } else if (pose === 'fight') {
            // Boxing guard with a little bounce; one arm snaps out on a punch
            rig.body.position.y = Math.abs(Math.sin(t * 6)) * 0.025 - 0.03;
            rig.legL.rotation.x = -0.25;
            rig.legR.rotation.x = 0.2;
            rig.kneeL.rotation.x = 0.35;
            rig.kneeR.rotation.x = 0.3;
            rig.torso.rotation.x = 0.12;
            rig.shoulderL.rotation.set(-1.15, 0, -0.35);
            rig.shoulderR.rotation.set(-1.15, 0, 0.35);
            rig.elbowL.rotation.set(-1.85, 0, 0);
            rig.elbowR.rotation.set(-1.85, 0, 0);
            // Guard drifts and the weight shifts from foot to foot
            rig.torso.rotation.y = Math.sin(t * 1.7) * 0.12;
            rig.shoulderL.rotation.x += Math.sin(t * 2.3) * 0.12;
            rig.shoulderR.rotation.x += Math.sin(t * 2.3 + 2) * 0.12;
            rig.body.rotation.z = Math.sin(t * 3) * 0.04;
            if (ai.punching > 0) {
                // Wind up (cock the arm, turn away), snap it out, then pull back to the guard
                const p = ai.punching;
                const wind = p < 0.13 ? p / 0.13 : Math.max(0, 1 - (p - 0.13) / 0.08);
                const k = p < 0.13 ? 0 : p < 0.24 ? (p - 0.13) / 0.11 : Math.max(0, 1 - (p - 0.24) / 0.26);
                const sh = ai.punchArm > 0 ? rig.shoulderL : rig.shoulderR;
                const el = ai.punchArm > 0 ? rig.elbowL : rig.elbowR;
                sh.rotation.x = -1.15 + 0.35 * wind - 0.45 * k;
                sh.rotation.z *= 1 - k;
                el.rotation.x = -1.85 - 0.3 * wind + 1.75 * k;
                rig.torso.rotation.y = ai.punchArm * 0.3 * wind - ai.punchArm * 0.45 * k;
                rig.torso.rotation.x = 0.12 + 0.12 * k;
            }
        } else if (pose === 'sit') {
            const seatH = ai.seat >= 0 && this.nav ? (SEAT_HEIGHT[this.nav.seatType[ai.seat]] || 0.45) : 0.45;
            const h = ped.mesh.scale.y || 1;
            rig.body.position.y = (seatH + 0.06) / h - 0.92;
            rig.legL.rotation.x = -1.45;
            rig.legR.rotation.x = -1.4;
            rig.kneeL.rotation.x = 1.4;
            rig.kneeR.rotation.x = 1.3;
            rig.legL.rotation.z = 0.06;
            rig.legR.rotation.z = -0.06;
            const atTable = ai.seat >= 0 && this.nav && this.nav.seatType[ai.seat] === FURNITURE.PATIO_CHAIR;
            rig.shoulderL.rotation.x = atTable ? -0.8 : -0.4;
            rig.shoulderR.rotation.x = atTable ? -0.8 : -0.4;
            rig.elbowL.rotation.x = atTable ? -0.6 : -0.75;
            rig.elbowR.rotation.x = atTable ? -0.6 : -0.75;
            rig.torso.rotation.x = -0.06;
            if (ai.study) {
                // Notes on the lap
                rig.shoulderL.rotation.set(-0.7, 0, -0.15);
                rig.elbowL.rotation.x = -0.8;
                rig.shoulderR.rotation.set(-0.65, 0, 0.2);
                rig.elbowR.rotation.set(-0.9 + Math.sin(t * 9) * 0.08, Math.sin(t * 5.3) * 0.15, 0);
                headPitch = 0.55;
            } else if (ai.speaking) {
                arms(rig, B, t, dt, true, { seated: true });
            } else if (ai.phone) {
                rig.shoulderR.rotation.x = -0.6;
                rig.elbowR.rotation.x = -1.4;
                headPitch = glanceAt(t, ai.seed, 2.3) > 0.5 ? 0 : 0.45;
            }
            rig.torso.rotation.x += Math.sin(t * 1.5) * 0.012 + glanceAt(t, ai.seed + 3, 9) * 0.07;
            rig.torso.rotation.z = glanceAt(t, ai.seed + 5, 11) * 0.05;
            quick = 9;
        } else {
            // Standing: weight on one leg, then the other; hands somewhere; gestures while talking (npcBody.js)
            level = stand(rig, B, t, dt, ai.yaw);
            headPitch = level.pitch;
            const full = !!(rig.props.L || rig.props.R);
            arms(rig, B, t, dt, ai.speaking && !(full && ai.bags), { folded: ai.crossArms && pose === 'talk', listen: pose === 'talk' || !!ai.talk, seated: full && !ai.speaking });
            if (ai.phone && ped.state === 'idle') {
                rig.shoulderR.rotation.set(-0.55, 0, 0.1);
                rig.elbowR.rotation.x = -1.35;
                headPitch += glanceAt(t, ai.seed, 2.3) > 0.5 ? 0 : 0.4;
            }
            quick = 10;
            // Nobody stands perfectly still for long
            if (!ai.emote && ped.state !== 'fleeing' && (ai.fidgetT -= dt) <= 0) {
                ai.fidgetT = 12 + Math.random() * 24;
                this.emote(ped, FIDGETS[Math.floor(Math.random() * FIDGETS.length)], 1.4 + Math.random() * 1.8);
            }
        }
        if (ai.fetch && pose !== 'reach') {
            headPitch += ai.fetch.pitch;
            if (ai.fetch.holds) { rig.shoulderR.rotation.set(-0.75, 0, 0.18); rig.elbowR.rotation.x = -1.45; }      // (held up to look at)
        }
        // Everything above follows through springs, so one thing runs into the next; and the chest turns some with the eyes
        const about = quick && !ai.look && !ai.phone && !ai.speaking && ped.state !== 'fleeing' && !ai.react ? lookAbout(B, dt) : null;
        const eyes = about ? about.glance : ai.look;
        if (about) headPitch += about.glanceP;
        if (quick) {
            rig.torso.rotation.y += eyes * (pose === 'sit' ? 0.12 : 0.2);
            settle(rig, B, dt, quick);
        } else B.fresh = true;
        // Dog leashes, shopping bags, drinks, stoops, staggers, handcuffs...
        if (custom === null) headPitch += this.scenes.overlay(ped, rig, t);

        if (ai.emote) headPitch += this._applyEmote(ped, rig, t, dt, pose);

        // Getting hit: the reaction depends on the blow. A slap whips the head round (further with weight behind
        // it), a shove throws them back from the chest; hooks whip it too (the way the fist went), uppercuts snap it
        // back, jabs just jolt it; the heavy ones buckle the knees and throw the arms out
        const headFor = headPitch;
        let whip = ai.emoteYaw || 0;
        ai.emoteYaw = 0;
        if (ai.flinch > 0) {
            ai.flinch = Math.max(0, ai.flinch - dt * 3.2);
            // fast out, slow back
            const u = 1 - ai.flinch;
            const f = u < 0.2 ? u / 0.2 : Math.pow(1 - (u - 0.2) / 0.8, 1.6);
            let sd = ai.flinchSide || 1;
            const mv = ai.flinchMove || 'cross';
            const pw = ai.flinchPower || 0;
            if (mv === 'slap') {
                // slapped: the head snaps round with the hand, the shoulders after it (the lean and the stumble
                // are ai.knock's, below). With the blow's direction known the face turns the way the hand went.
                if (ai.knock) sd = (ai.knock.x * Math.cos(ai.yaw) - ai.knock.z * Math.sin(ai.yaw)) >= 0 ? 1 : -1;
                whip = sd * (0.85 + 0.55 * pw) * f;
                headPitch += (0.05 - 0.15 * pw) * f;
                rig.torso.rotation.y += sd * (0.2 + 0.25 * pw) * f;
                if (!ai.knock) {
                    rig.torso.rotation.z += sd * 0.1 * pw * f;
                    rig.body.rotation.z += sd * 0.05 * pw * f;
                }
            } else if (mv === 'shove') {
                // shoved: thrown back from the chest, arms flung forward, catching their balance
                headPitch += 0.35 * f;
                rig.torso.rotation.x -= (0.35 + 0.2 * pw) * f;
                rig.shoulderL.rotation.x -= 0.9 * f;
                rig.shoulderR.rotation.x -= 0.9 * f;
                rig.shoulderL.rotation.z -= 0.4 * f;
                rig.shoulderR.rotation.z += 0.4 * f;
            } else if (mv === 'hook') {
                // (the face turns the way the fist went, when that's known: ai.knock, _knockLean)
                if (ai.knock) sd = (ai.knock.x * Math.cos(ai.yaw) - ai.knock.z * Math.sin(ai.yaw)) >= 0 ? 1 : -1;
                whip = sd * (0.85 + 0.4 * pw) * f;
                rig.torso.rotation.y += sd * 0.35 * f;
                rig.torso.rotation.z += sd * 0.25 * f;
                rig.body.rotation.z += sd * 0.07 * f;
                headPitch -= 0.15 * f;
            } else if (mv === 'uppercut') {
                headPitch -= 1.0 * f;
                rig.torso.rotation.x -= 0.45 * f;
                rig.body.position.y += 0.04 * f;
            } else if (mv === 'jab') {
                headPitch -= 0.38 * f;
                rig.torso.rotation.x -= 0.12 * f;
                whip = sd * 0.15 * f;
            } else {
                headPitch -= 0.6 * f;
                rig.torso.rotation.x -= 0.3 * f;
                rig.torso.rotation.z += sd * 0.12 * f;
                whip = sd * 0.3 * f;
            }
            const buckle = mv === 'slap' ? Math.max(0, pw - 0.5) * 2 : mv === 'shove' ? 0.6 : 1;
            if (mv !== 'jab' && buckle > 0 && ai.pose !== 'downed' && ai.pose !== 'held') {
                const fb = f * buckle;
                rig.kneeL.rotation.x += 0.4 * fb;
                rig.kneeR.rotation.x += 0.3 * fb;
                rig.body.position.y -= 0.05 * fb;
                rig.shoulderL.rotation.z -= 0.5 * fb;
                rig.shoulderR.rotation.z += 0.5 * fb;
            }
        }
        // Knocked by a slap or a hook (ai.knock, _knockLean): the whole body tips the way it went, the upper body thrown
        // further, the head rolling with it, a foot stepping out to catch them and the arms flung out for
        // balance; quick in, slower back as they right themselves
        let headRoll = 0;
        if (ai.knock) {
            const K = ai.knock;
            K.t += dt;
            if (K.t >= K.dur || pose === 'downed' || pose === 'held') ai.knock = null;
            else {
                const u = K.t / K.dur;
                const g = (u < 0.14 ? Math.sin((u / 0.14) * Math.PI / 2) : Math.pow(1 - (u - 0.14) / 0.86, 1.4)) * K.amt;
                // the blow's direction in their own frame (+x their left, +z ahead of them)
                const cy = Math.cos(ai.yaw), sy = Math.sin(ai.yaw);
                const lx = K.x * cy - K.z * sy, lz = K.x * sy + K.z * cy;
                rig.body.rotation.z -= lx * 0.16 * g;          // tipping over the feet
                rig.body.rotation.x += lz * 0.12 * g;
                rig.torso.rotation.z -= lx * 0.32 * g;         // the upper body thrown after the hand
                rig.torso.rotation.x += lz * 0.22 * g;
                headRoll = -lx * 0.25 * g;                     // the head lolling that way
                // the foot on that side steps out (the other trails), knees giving a little
                const out = Math.min(1, g * 1.2);
                if (lx >= 0) { rig.legL.rotation.z += 0.32 * lx * out; rig.legR.rotation.z += 0.08 * lx * out; }
                else { rig.legR.rotation.z += 0.32 * lx * out; rig.legL.rotation.z += 0.08 * lx * out; }
                rig.legL.rotation.x -= lz * 0.3 * out;
                rig.legR.rotation.x += lz * 0.1 * out;
                rig.kneeL.rotation.x += 0.15 * out;
                rig.kneeR.rotation.x += 0.15 * out;
                rig.body.position.y -= 0.03 * out;
                // arms out for balance, the far one flung up
                rig.shoulderL.rotation.z += (0.35 + 0.5 * Math.max(0, -lx)) * g;
                rig.shoulderR.rotation.z -= (0.35 + 0.5 * Math.max(0, lx)) * g;
                rig.elbowL.rotation.x -= 0.3 * g;
                rig.elbowR.rotation.x -= 0.3 * g;
            }
        }

        // Head turns smoothly towards whatever the ped is looking at
        // (the pitch of what they're doing eases in; a blow's doesn't)
        const H = head(B, eyes * 0.85, headFor, headRoll ? 0 : (ai.speaking ? glanceAt(t, ai.seed + 9, 1.6) * 0.08 : 0), dt);
        rig.neck.rotation.set(H[2] + headPitch - headFor, H[0] + (level ? level.yaw : 0) + whip, H[4] + headRoll + (level ? level.roll : 0));
        if (ai.knock) ai.xf = 1;          // (a blow lands at once)
        if (ai.xf < 1) {
            ai.xf = Math.min(1, ai.xf + dt / XF_TIME);
            const k = ai.xf * ai.xf * (3 - 2 * ai.xf), snap = ai.xfSnap;
            for (let i = 0; i < XF_JOINTS.length; i++) {
                const r = rig[XF_JOINTS[i]].rotation;
                r.set(snap[i * 3] + (r.x - snap[i * 3]) * k, snap[i * 3 + 1] + (r.y - snap[i * 3 + 1]) * k, snap[i * 3 + 2] + (r.z - snap[i * 3 + 2]) * k);
            }
            const n = XF_JOINTS.length * 3;
            rig.body.position.y = snap[n] + (rig.body.position.y - snap[n]) * k;
            rig.body.position.z = snap[n + 1] + (rig.body.position.z - snap[n + 1]) * k;
        }
        if (ai.ragBlend) {
            if (ai.flinch > 0 || pose === 'held') ai.ragBlend.hold = Math.min(ai.ragBlend.hold, ai.ragBlend.t);     // (stamped on, or hauled off: awake)
            this._blendRag(ped, rig, dt);
        }
        // Keep the body facing its heading (ragdoll/kill code may have touched the root)
        ped.mesh.rotation.set(0, ai.yaw, 0);
        if (ped.state !== 'sitting' && pose !== 'sit') ped.mesh.position.y = ped.floorY || this.groundAt(ped.mesh.position.x, ped.mesh.position.z);
    }

    /**
     * A gesture laid over the arms and head of whatever they're doing, easing in and out. @returns extra head pitch
     * (a head shake goes in ai.emoteYaw). Lying and kneeling poses have their arms spoken for.
     */
    _applyEmote(ped, rig, t, dt, pose) {
        const ai = ped.ai, E = ai.emote;
        E.t += dt;
        if (E.t >= E.dur) { ai.emote = null; return 0; }
        if (pose === 'downed' || pose === 'held' || pose === 'kneel' || pose === 'cuff' || pose === 'lieBack' || pose === 'lieBackArms' || pose === 'lieFront' || pose === 'lieSide') return 0;
        const k = Math.min(1, E.t / 0.18, (E.dur - E.t) / 0.22), u = E.t;
        const arm = (sh, el, x, z, e) => {
            const r = sh.rotation;
            r.set(r.x + (x - r.x) * k, r.y * (1 - k), r.z + (z - r.z) * k);
            el.rotation.x += (e - el.rotation.x) * k;
        };
        const R = (x, z, e) => arm(rig.shoulderR, rig.elbowR, x, z, e);
        const L = (x, z, e) => arm(rig.shoulderL, rig.elbowL, x, z, e);
        switch (E.type) {
            case 'wave': R(-2.6, -0.5 + Math.sin(u * 9) * 0.3, -0.7); return -0.05 * k;
            case 'nod': return Math.sin(u * 7) * 0.16 * k;
            case 'shake': ai.emoteYaw = Math.sin(u * 8) * 0.28 * k; return 0;
            case 'laugh': {
                const b = Math.sin(u * 14);
                L(-0.6, -0.1, -1.5);
                rig.torso.rotation.x += (-0.1 + b * 0.05) * k;
                return (-0.2 + b * 0.06) * k;
            }
            case 'shrug': L(-0.2, 0.4, -1.6); R(-0.2, -0.4, -1.6); return 0.05 * k;
            case 'facepalm': R(-1.1, 0.45, -2.4); return 0.4 * k;
            case 'handsHead': L(-2.4, -0.85, -2.2); R(-2.4, 0.85, -2.2); return 0.05 * k;
            case 'coverMouth': R(-0.9, 0.5, -2.4); L(-0.5, -0.15, -1.3); rig.torso.rotation.x -= 0.1 * k; return 0.15 * k;
            case 'point': R(-1.5, 0.05, -0.1); return 0;
            case 'fist': R(-2.3 + Math.sin(u * 10) * 0.2, -0.2, -1.2 + Math.sin(u * 10) * 0.25); rig.torso.rotation.x += 0.06 * k; return -0.05 * k;
            case 'clap': {
                const c = Math.sin(u * 13);
                L(-1, -0.3 - c * 0.18, -1.4);
                R(-1, 0.3 + c * 0.18, -1.4);
                return 0;
            }
            case 'cheer': {
                const b = Math.abs(Math.sin(u * 7));
                L(-2.75 + b * 0.3, 0.4, -0.35);
                R(-2.75 + b * 0.3, -0.4, -0.35);
                rig.body.position.y += b * 0.05 * k;
                return -0.15 * k;
            }
            case 'handsUp': L(-2.3, 0.65, -0.8); R(-2.3, -0.65, -0.8); return 0.05 * k;
            case 'film': R(-1.45, 0.25, -0.55); L(-1.2, -0.35, -0.9); return 0.05 * k;
            case 'crossArms': L(-0.45, -0.3, -1.55); R(-0.45, 0.3, -1.55); return 0;
            case 'scratch': R(-1, 0.6, -2.5 + Math.sin(u * 14) * 0.1); return 0.1 * k;
            case 'watch': L(-0.9, -0.25, -1.7); return 0.4 * k;
            case 'stretchUp': L(-3, -0.12, -0.2); R(-3, 0.12, -0.2); rig.torso.rotation.x -= 0.12 * k; return -0.2 * k;
            case 'handsHips': L(0.25, 0.42, -1.55); R(0.25, -0.42, -1.55); return 0;
            case 'lookBack': ai.emoteYaw = 1.05 * k * ((ai.seed % 2) < 1 ? 1 : -1); rig.torso.rotation.y += 0.25 * k * ((ai.seed % 2) < 1 ? 1 : -1); return 0;
            case 'phoneCheck': R(-0.55, 0.1, -1.35); return 0.4 * k;
            case 'yawn': R(-0.9, 0.45, -2.35); return -0.25 * k;
            case 'stumble': {
                // Catching themselves: pitched forward, arms out
                const f = Math.sin(u * 16);
                L(-1.5 + f * 0.5, 0.7, -0.4);
                R(-1.5 - f * 0.5, -0.7, -0.4);
                rig.torso.rotation.x += 0.5 * k;
                rig.legR.rotation.x += -0.5 * k;
                rig.kneeR.rotation.x += 0.5 * k;
                rig.body.position.y -= 0.06 * k;
                return 0.15 * k;
            }
            case 'sneeze': {
                // A breath in, head back, then the whole top half goes
                const hit = u < 0.5 ? -0.3 : 0.5 * Math.max(0, 1 - (u - 0.5) * 3);
                R(-0.9, 0.5, -2.35);
                rig.torso.rotation.x += hit * k;
                return hit * k;
            }
            case 'patPockets': {
                const a = Math.sin(u * 5), b = Math.sin(u * 7 + 1);
                L(0.1 + a * 0.15, 0.1, -0.5 - Math.max(0, a) * 0.5);
                R(0.1 + b * 0.15, -0.1, -0.5 - Math.max(0, b) * 0.5);
                return 0.35 * k;
            }
            case 'duck': L(-2.4, -0.8, -2.2); R(-2.4, 0.8, -2.2); rig.body.position.y -= 0.35 * k; rig.kneeL.rotation.x += 1 * k; rig.kneeR.rotation.x += 1 * k; rig.legL.rotation.x -= 0.55 * k; rig.legR.rotation.x -= 0.55 * k; rig.torso.rotation.x += 0.35 * k; return 0.3 * k;
            case 'bob': {
                // Nodding along to your radio
                const b = Math.abs(Math.sin(u * 5.2));
                rig.body.position.y -= b * 0.03 * k;
                rig.kneeL.rotation.x += b * 0.12 * k;
                rig.kneeR.rotation.x += b * 0.12 * k;
                L(-0.7, -0.1, -1.5);
                return (b * 0.2 - 0.05) * k;
            }
            case 'lookUp': return -0.65 * k;
            // ---- With someone else (npcActs.js) and on their own
            case 'highFive': R(-2.75, -0.25, -0.3); return -0.1 * k;
            case 'handshake': R(-0.85, 0.1, -0.55 + Math.sin(u * 9) * 0.12); return 0.05 * k;
            case 'hug': L(-1.4, -0.3, -0.45); R(-1.4, 0.3, -0.45); rig.torso.rotation.x += 0.15 * k; return 0.05 * k;
            case 'thumbsUp': R(-1.2, -0.2, -1.6); return 0;
            case 'salute': R(-1.9, -0.55, -2.45); return -0.05 * k;
            case 'flex': L(-1.55, 1.3, -2.1); R(-1.55, -1.3, -2.1); return -0.05 * k;
            case 'bow': rig.torso.rotation.x += 0.7 * k; L(-0.2, 0.1, -0.2); R(-0.6, 0.1, -1.4); return 0.4 * k;
            case 'airGuitar': {
                const s = Math.sin(u * 14);
                L(-1.05, 0.4, -1.3 + Math.sin(u * 3) * 0.15);
                R(-0.5, 0.12, -1.5 + s * 0.35);
                rig.torso.rotation.x -= 0.15 * k;
                return -0.25 * k;
            }
            case 'fan': R(-1.25, 0.25, -2.0 + Math.sin(u * 16) * 0.35); return -0.1 * k;
            case 'swat': R(-1.8 + Math.sin(u * 9) * 0.6, -0.35, -0.5); L(-0.6 + Math.cos(u * 8) * 0.4, 0.2, -1.2); return Math.sin(u * 5) * 0.2 * k;
            case 'shiver': L(-0.45, -0.3, -1.55); R(-0.45, 0.3, -1.55); rig.body.rotation.z += Math.sin(u * 42) * 0.025 * k; return 0.1 * k;
            case 'beckon': R(-1.3, -0.2, -1.0 + Math.sin(u * 8) * 0.5); return 0;
            case 'dab': L(-2.3, 0.95, -0.15); R(-1.5, 0.55, -2.4); return 0.35 * k;
            case 'peace': R(-2.2, -0.5, -1.2); return -0.05 * k;
            default: return 0;
        }
    }

    // --------------------------------------------------------------------------------------------
    // Population
    // --------------------------------------------------------------------------------------------
    /** Fills the area around `center` right away (game start / teleport). `night`: districts.js nightFactor. */
    populateInitial(center, night = this.night) {
        if (!this.nav) return;
        this.night = night;
        for (let i = 0; i < 40; i++) {
            const before = this.pedestrians.length;
            this._maintainPopulation({ center, viewDir: null }, true);
            if (this.pedestrians.length === before) break;
        }
        this._lastCenter = { x: center.x, z: center.z };
    }

    _inView(x, z, ctx) {
        const v = ctx.viewDir;
        if (!v) return false;
        const dx = x - ctx.center.x, dz = z - ctx.center.z;
        const d = Math.hypot(dx, dz) || 1;
        return (dx * v.x + dz * v.z) / d > 0.3;
    }

    _spawnOk(x, z, ctx, initial) {
        const dx = x - ctx.center.x, dz = z - ctx.center.z;
        const d = Math.hypot(dx, dz);
        if (initial) return d >= PED_CONFIG.INITIAL_SPAWN_MIN;
        if (d < PED_CONFIG.SPAWN_MIN) return false;
        return d >= PED_CONFIG.SPAWN_IN_VIEW_MIN || !this._inView(x, z, ctx);
    }

    _maintainPopulation(ctx, forceInitial = false) {
        const nav = this.nav;
        const peds = this.pedestrians;
        const c = ctx.center;
        let initial = forceInitial;
        if (this._lastCenter && Math.hypot(c.x - this._lastCenter.x, c.z - this._lastCenter.z) > PED_CONFIG.TELEPORT_DIST) {
            initial = true;
        }
        this._lastCenter = { x: c.x, z: c.z };

        // How busy it is here, now (districts.js); spawns elsewhere are thinned to their own district
        const night = this.night;
        const here = districtAt(c.x, c.z);
        const hereProfile = districtProfile(here, night);
        const density = Math.max(PED_CONFIG.DENSITY_MIN, Math.min(PED_CONFIG.DENSITY_MAX, hereProfile.peds));
        const crowd = this.crowdScale === undefined ? 1 : this.crowdScale;    // the settings menu's People
        // Only the player's district is loaded (districtStreaming.js): nobody spawns outside it, and
        // the numbers shrink with the share of the spawn ring it covers
        const st = this.streamer;
        const coverage = st ? Math.max(0.08, st.coverage(c.x, c.z, PED_CONFIG.SPAWN_MAX)) : 1;
        const tryMul = Math.min(4, 1 / coverage);
        const acceptAt = (x, z) => {
            if (st && !st.contains(x, z)) return false;
            const d = districtProfile(districtAt(x, z), night).peds;
            return Math.random() < Math.min(1, d / density);
        };

        // Remove people (and bodies) far from the player
        const desp2 = PED_CONFIG.DESPAWN_RADIUS * PED_CONFIG.DESPAWN_RADIUS;
        const body2 = PED_CONFIG.BODY_DESPAWN_RADIUS * PED_CONFIG.BODY_DESPAWN_RADIUS;
        let walkers = 0, sitters = 0, groupPeople = 0, scenePeople = 0, patrol = 0;
        for (let i = peds.length - 1; i >= 0; i--) {
            const ped = peds[i];
            if (ped.isPoliceOfficer || !ped.mesh) continue;
            const p = ped.mesh.position;
            const dx = p.x - c.x, dz = p.z - c.z;
            const d2 = dx * dx + dz * dz;
            if (ped.state === 'ragdoll' || ped.state === 'dying' || ped.state === 'carjacked' || ped.state === 'talking') continue;
            if (ped.barCtl && !ped.isDead) continue;      // bars.js has them (and removes them)
            if ((ped.isDead && d2 > body2) || (!ped.isDead && d2 > desp2)) {
                this._removePed(ped, i);
                continue;
            }
            // Left behind in a district that isn't loaded any more: gone once out of sight
            if (st && ped.state !== 'following' && !st.contains(p.x, p.z) &&
                (initial || d2 > PED_CONFIG.SPAWN_MIN * PED_CONFIG.SPAWN_MIN || !this._inView(p.x, p.z, ctx))) {
                this._removePed(ped, i);
                continue;
            }
            if (ped.isDead || !ped.ai) continue;
            if (ped.ai.seat >= 0) sitters++;
            else if (ped.ai.group || ped.ai.cat === 'group') groupPeople++;
            else if (ped.ai.cat === 'scene') scenePeople++;
            else walkers++;
            if (ped.style === 'cop' && ped.ai.cat === 'walker') patrol++;
        }

        const scale = this.lowest ? 0.22 : this.lowSpec ? PED_CONFIG.LOW_SPEC_SCALE : 1;
        const targetWalkers = Math.round(this.targets.walkers * density * coverage * crowd);
        const targetSitters = Math.round(this.targets.sitters * Math.min(1.6, density) * coverage * crowd);
        const targetGroups = Math.round(this.targets.groupPeople * density * coverage * crowd);

        // Too many people for the time of day (the park after dark): some head home
        if (!initial) this._thinOut(ctx, walkers - Math.round(targetWalkers * 1.25) - 2, sitters - targetSitters - 2, groupPeople - targetGroups - 3);

        let budget = initial ? 14 : PED_CONFIG.MAX_SPAWNS_PER_TICK;
        const living = walkers + sitters + groupPeople + scenePeople;
        if (living >= PED_CONFIG.CAPACITY - 12) return;

        const minR = initial ? 0 : PED_CONFIG.SPAWN_MIN;
        const maxR = PED_CONFIG.SPAWN_MAX;
        const streetHere = Object.keys(here.def.day.street).length + Object.keys(here.def.night.street).length;
        const targetStreet = streetHere ? Math.round(PED_CONFIG.STREET_SCENE_PEOPLE * scale * density * coverage * crowd * (0.55 + 0.45 * night)) : 0;

        // Sitters on benches, lawn chairs and café patios
        if (sitters < targetSitters && budget > 0) {
            const seats = nav.seatsInRing(c.x, c.z, minR, maxR, this._ring).slice();
            for (let tries = 0; tries < 6 * tryMul && sitters < targetSitters && budget > 0 && seats.length; tries++) {
                const s = seats[(Math.random() * seats.length) | 0];
                const x = nav.seatX[s], z = nav.seatZ[s];
                if (this.seatOccupant[s] || !this._spawnOk(x, z, ctx, initial)) continue;
                const district = districtAt(x, z);
                const prof = districtProfile(district, night);
                if (Math.random() > prof.seats || !acceptAt(x, z)) continue;
                const table = pickTable(district, night);
                const style = pickWeighted(table.looks) || 'adult';
                const study = Math.random() < prof.seatStudy;
                this._spawnSitter(s, study ? 'student' : style, study);
                sitters++;
                budget--;
                // Friends at the same table or bench
                if (Math.random() < 0.55) {
                    nav.seatGrid.forEachNear(x, z, 3, (o) => {
                        if (o !== s && nav.seatCluster[o] === nav.seatCluster[s] && !this.seatOccupant[o] && Math.random() < 0.7) {
                            this._spawnSitter(o, style, study && Math.random() < 0.6);
                            sitters++;
                        }
                    });
                }
            }
        }

        // On the grass and in front yards: groups, picnics, beer pong, yard work...
        if (groupPeople < targetGroups && budget > 0) {
            const spots = nav.hangoutsInRing(c.x, c.z, minR, maxR, this._ring).slice();
            for (let tries = 0; tries < 6 * tryMul && groupPeople < targetGroups && budget > 0 && spots.length; tries++) {
                const h = spots[(Math.random() * spots.length) | 0];
                const x = nav.hangX[h], z = nav.hangZ[h];
                if (this.hangoutGroup.has(h) || this.scenes.spotUsed.has(h) || !this._spawnOk(x, z, ctx, initial)) continue;
                if (!acceptAt(x, z)) continue;
                const table = pickTable(districtAt(x, z), night);
                const what = pickWeighted(table.spots);
                if (!what) continue;
                const style = pickWeighted(table.looks) || 'adult';
                groupPeople += what === 'hang' ? this._spawnGroup(h, style) : this.scenes.spawnSpot(what, h, style);
                budget--;
            }
        }

        // Sidewalk scenes: smokers, bar lines, fights, people being sick...
        if (scenePeople < targetStreet && budget > 0) {
            const nodes = nav.walkNodesInRing(c.x, c.z, minR, maxR, this._ring);
            for (let tries = 0; tries < 6 * tryMul && scenePeople < targetStreet && budget > 0 && nodes.length; tries++) {
                const n = nodes[(Math.random() * nodes.length) | 0];
                const x = nav.nodeX[n], z = nav.nodeZ[n];
                if (!this._spawnOk(x, z, ctx, initial) || !acceptAt(x, z)) continue;
                const district = districtAt(x, z);
                const table = pickTable(district, night);
                const what = pickWeighted(table.street);
                if (!what) continue;
                const style = pickWeighted(table.looks) || 'adult';
                scenePeople += this.scenes.spawnStreet(what, n, style, {
                    arrests: !!table.arrests,
                    sit: !!table.sitOut,
                    doorKinds: [DOOR_KIND.BAR]
                });
                budget--;
            }
        }

        // Walkers on the sidewalks
        if (walkers < targetWalkers && budget > 0) {
            const nodes = nav.walkNodesInRing(c.x, c.z, minR, maxR, this._ring).slice();
            for (let tries = 0; tries < 12 * tryMul && walkers < targetWalkers && budget > 0 && nodes.length; tries++) {
                const n = nodes[(Math.random() * nodes.length) | 0];
                const x = nav.nodeX[n], z = nav.nodeZ[n];
                if (!this._spawnOk(x, z, ctx, initial) || !acceptAt(x, z)) continue;
                const table = pickTable(districtAt(x, z), night);
                const kind = pickWeighted(table.walkers) || 'walk';
                const style = kind === 'jog' || kind === 'jogGroup' ? 'athlete' : (pickWeighted(table.looks) || 'adult');
                walkers += this._spawnWalkerKind(kind, n, style, table);
                budget--;
            }
        }

        // Now and then a cop walks the beat (the park at night)
        if (hereProfile.patrol > 0 && patrol === 0 && budget > 0 && Math.random() < PED_CONFIG.PATROL_CHANCE * hereProfile.patrol * (initial ? 40 : 1)) {
            const nodes = nav.walkNodesInRing(c.x, c.z, minR, maxR, this._ring);
            for (let tries = 0; tries < 8 && nodes.length; tries++) {
                const n = nodes[(Math.random() * nodes.length) | 0];
                if (!this._spawnOk(nav.nodeX[n], nav.nodeZ[n], ctx, initial) || districtAt(nav.nodeX[n], nav.nodeZ[n]) !== here || (st && !st.contains(nav.nodeX[n], nav.nodeZ[n]))) continue;
                const cop = this._spawnWalker(n, 'cop');
                cop.ai.walkSpeed = 1.1;
                if (night > 0.5) {
                    this.setProp(cop, 'L', 'flashlight', 0x222222);
                    cop.ai.flashlight = true;
                }
                break;
            }
        }
    }

    /** Sends surplus walkers home (into the nearest building), and cuts sitting and group time short. */
    _thinOut(ctx, extraWalkers, extraSitters, extraGroup) {
        const peds = this.pedestrians;
        let walkers = Math.min(2, extraWalkers), sitters = Math.min(2, extraSitters), groups = Math.min(2, extraGroup);
        if (walkers <= 0 && sitters <= 0 && groups <= 0) return;
        for (let i = peds.length - 1; i >= 0 && (walkers > 0 || sitters > 0 || groups > 0); i--) {
            const ped = peds[i];
            const ai = ped.ai;
            if (!ai || ped.isDead || ped.isPoliceOfficer || ai.noThin) continue;
            if (walkers > 0 && ped.state === 'walking' && ai.cat === 'walker' && !ai.direct && !(ai.goal && (ai.goal.type === 'door' || ai.goal.type === 'car' || ai.goal.type === 'scene'))) {
                walkers--;
                ai.heading = 0;
                if (this._doorGoal(ped, ALL_DOORS)) continue;
                const p = ped.mesh.position;
                // Nowhere to go: just gone, once nobody can see
                if (Math.hypot(p.x - ctx.center.x, p.z - ctx.center.z) > PED_CONFIG.SPAWN_MIN && !this._inView(p.x, p.z, ctx)) ai.vanish = true;
            } else if (sitters > 0 && ped.state === 'sitting' && ai.timer > 3) {
                sitters--;
                ai.timer = 1 + Math.random() * 3;
            } else if (groups > 0 && ped.state === 'hanging_out' && ai.timer > 3) {
                groups--;
                ai.timer = 1 + Math.random() * 3;
            } else if (groups > 0 && ped.state === 'activity' && ai.act && ai.act.scene && ai.cat === 'group' && ai.act.scene.timer > 10) {
                groups--;
                ai.act.scene.timer = 3 + Math.random() * 5;
            }
        }
    }

    _spawnWalker(node, style = 'adult', lookSeed = null) {
        const nav = this.nav;
        let yaw = Math.random() * TWO_PI;
        const deg = (nav.adjEnd ? nav.adjEnd[node] : nav.adjStart[node + 1]) - nav.adjStart[node];
        if (deg > 0) {
            const nb = nav.adjNode[nav.adjStart[node] + ((Math.random() * deg) | 0)];
            yaw = Math.atan2(nav.nodeX[nb] - nav.nodeX[node], nav.nodeZ[nb] - nav.nodeZ[node]);
        }
        const ped = this._makePed(nav.nodeX[node], nav.nodeZ[node], yaw, style, lookSeed);
        this._pickStops(ped, node);
        ped.state = 'walking';
        return ped;
    }

    /**
     * The driver of `car` ({ position, yaw }) getting out of the driver's seat (`seat`: car space,
     * riders.js seatLocal) and running from `threat` (a live {x, z}): how 'pulled' (yanked out by
     * someone at the door) or 'hands' (held up at gunpoint: hands up, opens the door, climbs out,
     * backs off, then runs) or 'angry' (opens the door and climbs out to have it out with you: `ai.carOut.then(ped)`
     * gets them once they're standing, instead of running). State 'carjacked' until then; `ai.carOut.door` (0..1) is their door.
     */
    driverOut(car, seat, style, seed, how, threat) {
        const ped = this._makePed(car.position.x, car.position.z, (car.yaw || 0) + Math.PI, style, seed);
        ped.state = 'carjacked';
        ped.isCarjackedDriver = true;
        ped.ai.lastState = 'carjacked';
        ped.ai.phone = false;
        ped.ai.carOut = { car, seat, how, threat, t: 0, door: how === 'pulled' ? 1 : 0 };
        this._updateCarOut(ped, 0);
        return ped;
    }

    _updateCarOut(ped, dt) {
        const ai = ped.ai, C = ai.carOut, car = C.car, rig = ped.mesh.userData.rig;
        const t = (C.t += dt);
        const hands = C.how === 'hands', angry = C.how === 'angry', calm = hands || angry;
        // seated until t0, out of the car by t1, standing there (hands up / stumbling / squaring up) until t2
        const [t0, t1, t2] = hands ? [1.0, 2.1, 3.7] : angry ? [0.5, 1.4, 1.8] : [0.4, 0.95, 1.5];
        const out = smooth01((t - t0) / (t1 - t0));
        if (calm) C.door = angry ? smooth01((t - 0.15) / 0.35) : smooth01((t - 0.55) / 0.4);
        const p = ped.mesh.position;
        const yaw = car.yaw || 0, sin = Math.sin(yaw), cos = Math.cos(yaw);
        const side = C.seat.x > 0 ? 1 : -1;            // which side of the car their door is
        if (t < t1) {
            // Car space (x right, z back): out of the seat, past the open door (it swings forward)
            const ox = side * (calm ? 1.3 : 1.55), oz = C.seat.z + (calm ? 0.45 : 1.1);
            const lx = C.seat.x + (ox - C.seat.x) * out, lz = C.seat.z + (oz - C.seat.z) * out;
            p.x = car.position.x + lx * cos + lz * sin;
            p.z = car.position.z - lx * sin + lz * cos;
            // Legs swing out first, the body turns to face out of the door
            ai.yaw = yaw + Math.PI - side * (Math.PI / 2) * smooth01(out * 1.6);
        } else {
            const ax = p.x - C.threat.x, az = p.z - C.threat.z, d = Math.hypot(ax, az) || 1;
            if (hands) {
                // Backing off, out from the car (not into it) and towards its back, facing the gun
                ai.yaw = lerpAngle(ai.yaw, Math.atan2(-ax, -az), Math.min(1, dt * 6));
                const bx = side * cos + 0.6 * sin, bz = -side * sin + 0.6 * cos, bl = Math.hypot(bx, bz);
                p.x += (bx / bl) * 0.6 * dt;
                p.z += (bz / bl) * 0.6 * dt;
            } else if (angry) {
                ai.yaw = lerpAngle(ai.yaw, Math.atan2(-ax, -az), Math.min(1, dt * 6));   // (turning on you)
            } else {
                // Thrown clear: stumbling off towards the back of the car
                const k = 1 - (t - t1) / (t2 - t1);
                p.x += (side * cos * 1.4 + sin * 1.8) * k * dt;
                p.z += (-side * sin * 1.4 + cos * 1.8) * k * dt;
            }
        }
        p.y = ped.floorY || this.groundAt(p.x, p.z);
        ped.mesh.rotation.set(0, ai.yaw, 0);

        // ---- Pose: seated → ducking out of the door frame → standing ----
        resetRig(rig);
        const h = ped.mesh.scale.y || 1;
        const sit = 1 - out, duck = Math.sin(out * Math.PI);
        rig.body.position.y = ((C.seat.y + 0.06) / h - 0.92) * sit - 0.1 * duck;
        const lead = 1 - smooth01(out * 1.7);           // the door-side leg goes out first
        rig.legL.rotation.set(-1.45 * lead, 0, 0.06 * lead);
        rig.legR.rotation.set(-1.4 * sit, 0, -0.06 * sit);
        rig.kneeL.rotation.x = 1.4 * lead + 0.5 * duck;
        rig.kneeR.rotation.x = 1.3 * sit + 0.3 * duck;
        rig.torso.rotation.x = 0.45 * duck;
        const shake = Math.sin(t * 31) * 0.05;
        if (hands) {
            // Hands off the wheel and up; the left one pushes the door open and holds the frame on the way out
            const up = smooth01(t / 0.45);
            const reach = t < t1 ? smooth01((t - 0.5) / 0.3) * (1 - smooth01((t - t1 + 0.25) / 0.25)) : 0;
            const armUp = (sh, el, z0, z1, x0) => {
                sh.rotation.set(x0 + (-2.75 - x0) * up + shake, 0, z0 + (z1 - z0) * up);
                el.rotation.x = -0.55 + 0.05 * up;
            };
            armUp(rig.shoulderL, rig.elbowL, -0.18, 0.45, -1.15);
            armUp(rig.shoulderR, rig.elbowR, 0.18, -0.45, -1.15);
            if (reach > 0) {
                rig.shoulderL.rotation.set(-2.75 + 1.4 * reach, 0, 0.45 + 0.4 * reach);
                rig.elbowL.rotation.x = -0.5 + 0.3 * reach;
            }
            rig.neck.rotation.set(t < t0 ? Math.sin(t * 2) * 0.1 : -0.1, 0, 0);
            if (t > t1) {
                // Stepping back: a nervous shuffle
                const s = Math.sin(t * 7);
                rig.legL.rotation.x = s * 0.25;
                rig.legR.rotation.x = -s * 0.25;
                rig.torso.rotation.x = -0.1;
            }
        } else if (!angry) {
            // Arms up over the face as the door is ripped open, flailing as they're hauled out, then windmilling
            const flail = t < t0 ? 0 : 1;
            const s = Math.sin(t * 14);
            rig.shoulderL.rotation.set(-2.0 + 0.7 * s * flail + shake, 0, 0.3 + 0.4 * flail);
            rig.shoulderR.rotation.set(-2.0 - 0.7 * s * flail - shake, 0, -0.3 - 0.4 * flail);
            rig.elbowL.rotation.x = -1.6 + 0.9 * flail;
            rig.elbowR.rotation.x = -1.6 + 0.9 * flail;
            rig.torso.rotation.z = t < t0 ? 0.25 * smooth01(t / 0.2) : 0;   // leaning away from the door
            if (t > t1) {
                const k = (t - t1) / (t2 - t1), w = Math.sin(t * 16);
                rig.torso.rotation.x = 0.5 * (1 - k);
                rig.legL.rotation.x = -w * 0.7;
                rig.legR.rotation.x = w * 0.7;
                rig.kneeL.rotation.x = 0.4;
                rig.kneeR.rotation.x = 0.4;
            }
        }

        if (t >= t2 && C.then) { ai.carOut = null; C.then(ped); return; }
        if (t >= t2) {
            // Run for it, away from whoever has the gun
            ai.carOut = null;
            // (away from the gun, but never back through the car)
            const ax = p.x - C.threat.x, az = p.z - C.threat.z, d = Math.hypot(ax, az) || 1;
            const fx = ax / d + side * cos, fz = az / d - side * sin, fl = Math.hypot(fx, fz) || 1;
            ped.state = 'fleeing';
            ped.fleeTimer = 600;
            ped.velocity.set((fx / fl) * 0.11, 0, (fz / fl) * 0.11);
            ai.pose = 'run';
        }
    }

    /** Somebody gets out of a car at (x, z) and walks off along the sidewalks (or null where there are none). */
    /**
     * A person run by someone else (bars.js): a full pedestrian (shootable, punchable, talks,
     * fights back, dies) whose ordinary behaviour is `ctl.updatePed(ped, dt, ctx)` in state 'bar'.
     */
    spawnControlled(x, z, y, yaw, style, ctl) {
        const ped = this._makePed(x, z, yaw, style);
        ped.mesh.position.y = y;
        ped.floorY = y;
        ped.barCtl = ctl;
        ped.state = 'bar';
        ped.ai.cat = 'bar';
        ped.ai.lastState = 'bar';
        ped.ai.phone = false;
        return ped;
    }

    /** Takes a controlled person out of the world (bars.js, when you walk away). */
    removePed(ped) {
        this._removePed(ped);
    }

    spawnPersonAt(x, z, style = 'adult', lookSeed = null) {
        if (!this.nav) return null;
        const node = this.nav.nearestWalkNode(x, z, 80);
        if (node < 0) return null;
        const ped = this._spawnWalker(node, style, lookSeed);
        ped.mesh.position.set(x, this.groundAt(x, z), z);
        return ped;
    }

    _spawnSitter(seat, style = 'adult', study = false) {
        const nav = this.nav;
        const ped = this._makePed(nav.seatX[seat], nav.seatZ[seat], nav.seatYaw[seat], style);
        this.seatOccupant[seat] = ped;
        ped.ai.seat = seat;
        this._sit(ped, seat);
        ped.ai.timer = 30 + Math.random() * 200;
        if (study) {
            ped.ai.study = true;
            ped.ai.phone = false;
            this.setProp(ped, 'L', 'notebook', 0xf5f5f0);
        } else if (style === 'partier' && Math.random() < 0.6) {
            this.setProp(ped, 'R', Math.random() < 0.7 ? 'cup' : 'bottle', 0xd32f2f);
        }
        return ped;
    }

    _spawnGroup(spot, style = 'adult') {
        const g = this._createGroup(spot);
        const n = Math.min(g.maxSize, 2 + ((Math.random() * 3) | 0));
        for (let i = 0; i < n; i++) {
            const ped = this._makePed(g.x, g.z, 0, style);
            g.members.push(ped);
            ped.ai.group = g;
            if (style === 'partier' && Math.random() < 0.6) this.setProp(ped, 'R', 'cup', 0xd32f2f);
        }
        for (let i = 0; i < g.members.length; i++) {
            const ped = g.members[i];
            const slot = this._slotPosition(g, i);
            ped.mesh.position.set(slot.x, this.groundAt(slot.x, slot.z), slot.z);
            ped.ai.yaw = Math.atan2(g.x - slot.x, g.z - slot.z);
            ped.mesh.rotation.set(0, ped.ai.yaw, 0);
            ped.state = 'hanging_out';
            ped.ai.timer = 40 + Math.random() * 200;
            ped.ai.pose = 'talk';
        }
        return n;
    }

    /**
     * Spawns `count` walkers on the sidewalks near a point when no nav graph is available
     * (fallback so the game still has people around).
     */
    spawnFallbackWalkers(points) {
        for (const pt of points) {
            this._makePed(pt.x, pt.z, pt.yaw || 0);
        }
    }

    getStats() {
        let walking = 0, waiting = 0, crossing = 0, sitting = 0, hanging = 0, following = 0, activity = 0;
        for (const p of this.pedestrians) {
            if (p.isDead || p.isPoliceOfficer) continue;
            if (p.state === 'walking' || p.state === 'idle') walking++;
            else if (p.state === 'waiting_to_cross') waiting++;
            else if (p.state === 'crossing') crossing++;
            else if (p.state === 'sitting') sitting++;
            else if (p.state === 'hanging_out') hanging++;
            else if (p.state === 'following') following++;
            else if (p.state === 'activity') activity++;
        }
        const c = this._lastCenter;
        const district = c ? districtAt(c.x, c.z) : null;
        return {
            total: this.pedestrians.length, walking, waiting, crossing, sitting, hanging, following, activity,
            groups: this.groups.size,
            district: district ? district.def.name : null,
            night: this.night,
            ...this.scenes.getStats()
        };
    }
}
