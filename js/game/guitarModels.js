/**
 * Kaj Simulator - the Stratocaster, its stand, the combo amp and the cable between them (three.js meshes).
 * Units are metres. The guitar lies in its own XY plane: neck up +y, the front (strings) facing +z, the body's
 * back at z 0; the bass side (low E) on -x.
 */
import * as THREE from 'three';
import { FRETS, STRINGS } from './guitar.js';

const CM = 0.01;
export const SCALE_LENGTH = 0.648;          // nut to saddles
const SADDLE_Y = 0.11, NUT_Y = SADDLE_Y + SCALE_LENGTH;
const BODY_T = 0.045, BOARD_Z = BODY_T + 0.012, STRING_Z = BOARD_Z + 0.004;
export const NECK = Object.freeze({ BODY_T, BOARD_Z, STRING_Z, SADDLE_Y, NUT_Y });

/** Distance of fret f from the saddles (fret 0 = the nut). */
export const fretY = (f) => SADDLE_Y + SCALE_LENGTH / Math.pow(2, f / 12);
/** Across-the-neck x of string s (0 = low E) at height y: 52 mm apart at the saddles, 36 mm at the nut. */
export const stringX = (s, y) => {
    const k = (y - SADDLE_Y) / SCALE_LENGTH, spread = 0.052 + (0.036 - 0.052) * k;
    return (s / (STRINGS - 1) - 0.5) * spread;
};

function canvasTexture(w, h, draw) {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}

function bodyShape() {
    // the Strat's outline (cm, from the bottom of the body; bass horn the longer one, on -x)
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.bezierCurveTo(9, 0, 15.5, 1, 16, 7);
    s.bezierCurveTo(16.5, 13, 13, 17, 13.6, 22);
    s.bezierCurveTo(14.2, 27, 15.8, 32, 12.3, 38.5);
    s.bezierCurveTo(10.8, 40, 9, 37.5, 8.6, 34);
    s.bezierCurveTo(8, 31, 4.6, 31, 3, 36);
    s.lineTo(3, 38.2); s.lineTo(-3, 38.2); s.lineTo(-3, 36);
    s.bezierCurveTo(-4.4, 31.5, -8, 31, -9, 34);
    s.bezierCurveTo(-10, 38, -10.5, 44, -12.6, 44.2);
    s.bezierCurveTo(-15.5, 44.5, -16.8, 36, -15.4, 29.5);
    s.bezierCurveTo(-14.6, 26, -13.6, 24, -14.3, 21);
    s.bezierCurveTo(-15.5, 16, -17.2, 11, -16, 6.5);
    s.bezierCurveTo(-15, 1, -9, 0, 0, 0);
    return s;
}

function guardShape() {
    const pts = [[-3.2, 37.5], [-8.5, 33.5], [-11.2, 28], [-10.4, 20], [-7, 13.5], [-1, 9.6], [7, 9], [12.2, 12], [12.6, 18], [9.4, 24], [8.6, 31], [6.5, 33.5], [3.2, 36.6]];
    return new THREE.Shape(new THREE.SplineCurve(pts.map(([x, y]) => new THREE.Vector2(x, y)).concat([new THREE.Vector2(pts[0][0], pts[0][1])])).getPoints(80));
}

function headShape() {
    const pts = [[2.15, 0], [2.6, 3.5], [1.6, 9], [2.6, 15], [1.4, 19.2], [-1.5, 19.8], [-4.2, 17.5], [-5.6, 12.5], [-5.9, 7], [-4.6, 2.5], [-2.15, 0]];
    // (slimmer than the outline above past the nut: it read as a paddle)
    return new THREE.Shape(new THREE.SplineCurve(pts.map(([x, y]) => new THREE.Vector2(y > 1 ? x * 0.8 : x, y))).getPoints(60));
}

const _mats = {};
function mats() {
    if (_mats.body) return _mats;
    const M = (o) => new THREE.MeshStandardMaterial(o);
    Object.assign(_mats, {
        body: M({ color: 0xa8102a, roughness: 0.18, metalness: 0.15 }),          // candy apple red, high gloss
        guard: M({ color: 0x0d0d0f, roughness: 0.32 }),                            // black pickguard
        chrome: M({ color: 0xd8dbe0, roughness: 0.18, metalness: 1 }),
        maple: M({ color: 0xd9ad6c, roughness: 0.35 }),
        rosewood: M({ color: 0x3a2318, roughness: 0.7 }),
        fret: M({ color: 0xc9ccd2, roughness: 0.25, metalness: 1 }),
        dot: M({ color: 0xe9e0c8, roughness: 0.5 }),
        cover: M({ color: 0xf3f0e6, roughness: 0.45 }),
        black: M({ color: 0x141414, roughness: 0.6 }),
        string: M({ color: 0xd2d4d8, roughness: 0.3, metalness: 1 }),
        tolex: M({ color: 0x18181a, roughness: 0.85 }),
        panel: M({ color: 0x1c1c1f, roughness: 0.4, metalness: 0.4 }),
        knob: M({ color: 0x101012, roughness: 0.35 }),
        skirt: M({ color: 0xd0d3d8, roughness: 0.2, metalness: 1 }),
        piping: M({ color: 0xeeeeee, roughness: 0.5 }),
        pilot: M({ color: 0xff2a1a, emissive: 0xff2010, emissiveIntensity: 1.6, roughness: 0.2 }),
        cable: M({ color: 0x111111, roughness: 0.55 })
    });
    _mats.grille = M({ color: 0xffffff, roughness: 0.9, map: canvasTexture(256, 256, (g, w, h) => {
        g.fillStyle = '#9fa6ad'; g.fillRect(0, 0, w, h);
        for (let i = 0; i < w; i += 3) { g.fillStyle = i % 6 ? 'rgba(40,50,60,0.35)' : 'rgba(230,235,240,0.35)'; g.fillRect(i, 0, 1, h); g.fillRect(0, i, w, 1); }
    }) });
    _mats.headDecal = new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.35, map: canvasTexture(256, 96, (g, w, h) => {
        g.clearRect(0, 0, w, h);
        g.fillStyle = '#111';
        g.font = 'italic bold 46px "Brush Script MT", "Segoe Script", cursive';
        g.fillText('Fender', 18, 52);
        g.font = 'bold 15px Arial, sans-serif';
        g.fillText('STRATOCASTER', 30, 78);
    }) });
    _mats.ampPlate = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.3, map: canvasTexture(1024, 64, (g, w, h) => {
        g.fillStyle = '#1c1c1f'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#e8e8e8'; g.font = 'bold 30px Arial, sans-serif'; g.textAlign = 'center';
        // each under its knob (the panel's ten slots: the jack, eight knobs, the pilot light)
        const labels = ['INPUT', 'CHAN', 'GAIN', 'BASS', 'MID', 'TREBLE', 'PRES', 'REVERB', 'MASTER', 'POWER'];
        labels.forEach((t, i) => g.fillText(t, (i + 0.5) * (w / labels.length), 46, w / labels.length - 8));
    }) });
    _mats.logo = new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.3, metalness: 0.6, map: canvasTexture(256, 64, (g, w, h) => {
        g.clearRect(0, 0, w, h);
        g.fillStyle = '#e9e9ec'; g.font = 'italic bold 40px Georgia, serif';
        g.fillText('Kaj Deluxe', 14, 46);
    }) });
    return _mats;
}

function mesh(geo, mat, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    return m;
}

/**
 * The guitar. @returns {{ group, strings: THREE.Mesh[], jack: THREE.Vector3, pluck(s), update(dt) }}
 * `pluck(s)` sets string s shaking; `update(dt)` lets it ring down.
 */
export function buildStrat() {
    const M = mats(), g = new THREE.Group();
    g.name = 'stratocaster';
    const bodyGeo = new THREE.ExtrudeGeometry(bodyShape(), { depth: BODY_T / CM - 0.8, bevelEnabled: true, bevelThickness: 0.4, bevelSize: 0.45, bevelSegments: 3, curveSegments: 18 });
    bodyGeo.scale(CM, CM, CM);
    bodyGeo.translate(0, 0, 0.004);
    g.add(mesh(bodyGeo, M.body));
    const guardGeo = new THREE.ExtrudeGeometry(guardShape(), { depth: 0.25, bevelEnabled: false });
    guardGeo.scale(CM, CM, CM);
    g.add(mesh(guardGeo, M.guard, 0, 0, BODY_T + 0.0005));
    const top = BODY_T + 0.003;
    // three single coils (the bridge one slanted), their pole pieces
    for (const [y, tilt] of [[0.145, 0.16], [0.195, 0], [0.245, 0]]) {
        const pu = new THREE.Group();
        pu.position.set(0, y, top);
        pu.rotation.z = tilt;
        pu.add(mesh(new THREE.BoxGeometry(0.07, 0.018, 0.009), M.cover, 0, 0, 0.0045));
        for (let s = 0; s < STRINGS; s++) pu.add(mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.002, 8).rotateX(Math.PI / 2), M.chrome, stringX(s, SADDLE_Y + 0.05), 0, 0.0095));
        g.add(pu);
    }
    // the trem bridge, its saddles and the arm
    g.add(mesh(new THREE.BoxGeometry(0.072, 0.04, 0.004), M.chrome, 0, SADDLE_Y - 0.008, top + 0.002));
    for (let s = 0; s < STRINGS; s++) g.add(mesh(new THREE.BoxGeometry(0.0085, 0.014, 0.008), M.chrome, stringX(s, SADDLE_Y), SADDLE_Y, top + 0.005));
    const arm = new THREE.CatmullRomCurve3([new THREE.Vector3(0.03, SADDLE_Y - 0.015, top), new THREE.Vector3(0.05, SADDLE_Y - 0.03, top + 0.02), new THREE.Vector3(0.1, SADDLE_Y - 0.06, top + 0.025)]);
    g.add(mesh(new THREE.TubeGeometry(arm, 12, 0.0018, 6), M.chrome));
    // volume, tone, tone; the 5-way switch; the jack in the body's face
    for (const [x, y] of [[0.075, 0.115], [0.098, 0.088], [0.115, 0.06]]) {
        g.add(mesh(new THREE.CylinderGeometry(0.0105, 0.012, 0.016, 16).rotateX(Math.PI / 2), M.cover, x, y, top + 0.008));
    }
    g.add(mesh(new THREE.BoxGeometry(0.004, 0.012, 0.012), M.cover, 0.093, 0.155, top + 0.006));
    const jack = new THREE.Vector3(0.122, 0.035, top);
    g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.003, 16).rotateX(Math.PI / 2), M.chrome, jack.x, jack.y, BODY_T + 0.0015));
    // neck, fretboard (rosewood), frets, dots, nut
    const neckLen = NUT_Y - 0.31;
    const neck = new THREE.BoxGeometry(1, 1, 1);
    neck.translate(0, 0.5, -0.5);
    const p = neck.attributes.position;
    for (let i = 0; i < p.count; i++) {
        const t = p.getY(i), w = 0.056 + (0.043 - 0.056) * t;
        p.setX(i, p.getX(i) * w);
        p.setY(i, 0.31 + t * neckLen);
        p.setZ(i, BOARD_Z - 0.006 + p.getZ(i) * 0.022);
    }
    neck.computeVertexNormals();
    g.add(mesh(neck, M.maple));
    const board = new THREE.BoxGeometry(1, 1, 0.006);
    board.translate(0, 0.5, 0);
    const bp = board.attributes.position;
    for (let i = 0; i < bp.count; i++) { const t = bp.getY(i), w = 0.056 + (0.043 - 0.056) * t; bp.setX(i, bp.getX(i) * w); bp.setY(i, fretY(FRETS) - 0.012 + t * (NUT_Y - fretY(FRETS) + 0.012)); }
    board.computeVertexNormals();
    g.add(mesh(board, M.rosewood, 0, 0, BOARD_Z - 0.003));
    for (let f = 1; f <= FRETS; f++) {
        const y = fretY(f), w = 0.056 + (0.043 - 0.056) * ((y - 0.31) / neckLen);
        g.add(mesh(new THREE.BoxGeometry(w, 0.0022, 0.0022), M.fret, 0, y, BOARD_Z + 0.0011));
    }
    for (const f of [3, 5, 7, 9, 15, 17, 19, 21]) g.add(mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.001, 12).rotateX(Math.PI / 2), M.dot, 0, (fretY(f) + fretY(f - 1)) / 2, BOARD_Z + 0.0002));
    for (const x of [-0.011, 0.011]) g.add(mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.001, 12).rotateX(Math.PI / 2), M.dot, x, (fretY(12) + fretY(11)) / 2, BOARD_Z + 0.0002));
    g.add(mesh(new THREE.BoxGeometry(0.043, 0.004, 0.005), M.cover, 0, NUT_Y + 0.001, BOARD_Z + 0.002));
    // the headstock, its decal and six tuners in a line on the bass side
    const headGeo = new THREE.ExtrudeGeometry(headShape(), { depth: 1.0, bevelEnabled: true, bevelThickness: 0.15, bevelSize: 0.15, bevelSegments: 2 });
    headGeo.scale(CM, CM, CM);
    g.add(mesh(headGeo, M.maple, 0, NUT_Y + 0.003, BOARD_Z - 0.018));   // (its face where it was, ~13 mm thick)
    const decal = mesh(new THREE.PlaneGeometry(0.06, 0.0225), M.headDecal, -0.012, NUT_Y + 0.105, BOARD_Z - 0.0063);
    decal.rotation.z = Math.PI / 2 - 0.12;
    g.add(decal);
    const posts = [];
    for (let s = 0; s < STRINGS; s++) {
        const y = NUT_Y + 0.025 + (STRINGS - 1 - s) * 0.029, x = -0.029 + (s < 3 ? 0 : 0.003);
        g.add(mesh(new THREE.CylinderGeometry(0.0032, 0.0032, 0.014, 10).rotateX(Math.PI / 2), M.chrome, x, y, BOARD_Z - 0.002));
        const key = mesh(new THREE.BoxGeometry(0.018, 0.011, 0.004), M.chrome, x - 0.02, y, BOARD_Z - 0.026);
        g.add(key);
        posts.push(new THREE.Vector3(x, y, BOARD_Z + 0.002));
    }
    // strings: saddle to nut (these shake), nut to post
    const strings = [];
    const gauges = [0.00055, 0.00045, 0.00037, 0.00026, 0.00018, 0.00013];
    for (let s = 0; s < STRINGS; s++) {
        const a = new THREE.Vector3(stringX(s, SADDLE_Y), SADDLE_Y, STRING_Z + 0.002), b = new THREE.Vector3(stringX(s, NUT_Y), NUT_Y, STRING_Z);
        const len = a.distanceTo(b);
        const geo = new THREE.CylinderGeometry(gauges[s], gauges[s], len, 5);
        const m = mesh(geo, M.string);
        m.position.copy(a).add(b).multiplyScalar(0.5);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
        m.userData = { amp: 0, phase: 0, rest: m.position.clone() };
        g.add(m);
        strings.push(m);
        const c = posts[s], d = b.distanceTo(c);
        const tail = mesh(new THREE.CylinderGeometry(gauges[s], gauges[s], d, 4), M.string);
        tail.position.copy(b).add(c).multiplyScalar(0.5);
        tail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), c.clone().sub(b).normalize());
        g.add(tail);
    }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return {
        group: g, strings, jack,
        ...shaking(strings, 0.0012)
    };
}

/** `pluck(s)` sets string s shaking; `update(dt)` lets it ring down. */
function shaking(strings, amp) {
    return {
        pluck(s) { const u = strings[s] && strings[s].userData; if (u) u.amp = amp; },
        update(dt) {
            for (const m of strings) {
                const u = m.userData;
                if (u.amp < 1e-5) { if (u.amp) { u.amp = 0; m.position.copy(u.rest); } continue; }
                u.phase += dt * 260;
                u.amp *= Math.exp(-dt * 1.4);
                m.position.set(u.rest.x + Math.sin(u.phase) * u.amp, u.rest.y, u.rest.z + Math.cos(u.phase * 1.3) * u.amp * 0.4);
            }
        }
    };
}

/** The Strat's neck as the viewmodel's hands need it. */
export const GUITAR_NECK = Object.freeze({ ...NECK, fretY, stringX, strings: STRINGS, PICK_Y: 0.2 });
// the Precision Bass: 34 in scale, 4 strings
const B_SCALE = 0.864, B_SADDLE = 0.09, B_NUT = B_SADDLE + B_SCALE, B_NECK0 = 0.33;
const bFretY = (f) => B_SADDLE + B_SCALE / Math.pow(2, f / 12);
const bStringX = (s, y) => (s / 3 - 0.5) * (0.058 + (0.034 - 0.058) * ((y - B_SADDLE) / B_SCALE));
export const BASS_NECK = Object.freeze({ BODY_T, BOARD_Z, STRING_Z, SADDLE_Y: B_SADDLE, NUT_Y: B_NUT, fretY: bFretY, stringX: bStringX, strings: 4, PICK_Y: 0.225 });

/** The Precision Bass, in the same frame as the Strat. @returns {{ group, strings, jack, pluck(s), update(dt) }} */
export function buildBass() {
    const M = mats(), g = new THREE.Group();
    g.name = 'precision_bass';
    const body = new THREE.MeshStandardMaterial({ color: 0x1f4f7a, roughness: 0.2, metalness: 0.15 });    // lake placid blue
    const guard = new THREE.MeshStandardMaterial({ color: 0xf0ede2, roughness: 0.35 });
    const S = 1.1 * CM;
    const bodyGeo = new THREE.ExtrudeGeometry(bodyShape(), { depth: BODY_T / CM - 0.8, bevelEnabled: true, bevelThickness: 0.4, bevelSize: 0.45, bevelSegments: 3, curveSegments: 18 });
    bodyGeo.scale(S, S, CM);
    bodyGeo.translate(0, 0, 0.004);
    g.add(mesh(bodyGeo, body));
    const guardGeo = new THREE.ExtrudeGeometry(guardShape(), { depth: 0.25, bevelEnabled: false });
    guardGeo.scale(S, S, CM);
    g.add(mesh(guardGeo, guard, 0, 0, BODY_T + 0.0005));
    const top = BODY_T + 0.003;
    // the split-coil pickup: two offset black covers, the poles of two strings in each
    for (const [x, y, ss] of [[-0.013, 0.228, [0, 1]], [0.013, 0.204, [2, 3]]]) {
        g.add(mesh(new THREE.BoxGeometry(0.036, 0.021, 0.011), M.black, x, y, top + 0.0055));
        for (const s of ss) g.add(mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.002, 8).rotateX(Math.PI / 2), M.chrome, bStringX(s, y), y, top + 0.0115));
    }
    // the bridge plate and saddles, the thumb rest, the control plate with its two knobs and the jack
    g.add(mesh(new THREE.BoxGeometry(0.078, 0.062, 0.004), M.chrome, 0, B_SADDLE - 0.012, top + 0.002));
    for (let s = 0; s < 4; s++) g.add(mesh(new THREE.BoxGeometry(0.013, 0.02, 0.01), M.chrome, bStringX(s, B_SADDLE), B_SADDLE, top + 0.006));
    g.add(mesh(new THREE.BoxGeometry(0.012, 0.09, 0.01), M.black, 0.043, 0.25, top + 0.005));
    g.add(mesh(new THREE.BoxGeometry(0.04, 0.12, 0.002), M.chrome, 0.088, 0.095, top + 0.001));
    for (const y of [0.125, 0.085]) g.add(mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.016, 16).rotateX(Math.PI / 2), M.black, 0.088, y, top + 0.009));
    const jack = new THREE.Vector3(0.088, 0.05, top);
    g.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.003, 14).rotateX(Math.PI / 2), M.black, jack.x, jack.y, top + 0.003));
    // neck, rosewood board, frets, dots, nut
    const wAt = (y) => 0.062 + (0.042 - 0.062) * ((y - B_NECK0) / (B_NUT - B_NECK0));
    const taper = (geo, y0, y1, z0, zk) => {
        const p = geo.attributes.position;
        for (let i = 0; i < p.count; i++) { const t = p.getY(i), y = y0 + t * (y1 - y0); p.setXYZ(i, p.getX(i) * wAt(y), y, z0 + p.getZ(i) * zk); }
        geo.computeVertexNormals();
        return geo;
    };
    g.add(mesh(taper(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, -0.5), B_NECK0, B_NUT, BOARD_Z - 0.006, 0.024), M.maple));
    g.add(mesh(taper(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), bFretY(FRETS) - 0.012, B_NUT, BOARD_Z - 0.003, 0.006), M.rosewood));
    for (let f = 1; f <= FRETS; f++) g.add(mesh(new THREE.BoxGeometry(wAt(bFretY(f)), 0.0026, 0.0024), M.fret, 0, bFretY(f), BOARD_Z + 0.0011));
    for (const f of [3, 5, 7, 9, 15, 17, 19, 21]) g.add(mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.001, 12).rotateX(Math.PI / 2), M.dot, 0, (bFretY(f) + bFretY(f - 1)) / 2, BOARD_Z + 0.0002));
    for (const x of [-0.012, 0.012]) g.add(mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.001, 12).rotateX(Math.PI / 2), M.dot, x, (bFretY(12) + bFretY(11)) / 2, BOARD_Z + 0.0002));
    g.add(mesh(new THREE.BoxGeometry(0.042, 0.004, 0.006), M.cover, 0, B_NUT + 0.001, BOARD_Z + 0.002));
    // the headstock and four big tuners in a line
    const headGeo = new THREE.ExtrudeGeometry(headShape(), { depth: 1.0, bevelEnabled: true, bevelThickness: 0.15, bevelSize: 0.15, bevelSegments: 2 });
    headGeo.scale(1.12 * CM, 1.05 * CM, CM);
    g.add(mesh(headGeo, M.maple, 0, B_NUT + 0.003, BOARD_Z - 0.018));
    const posts = [];
    for (let s = 0; s < 4; s++) {
        const y = B_NUT + 0.035 + (3 - s) * 0.046, x = -0.026;
        g.add(mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.016, 10).rotateX(Math.PI / 2), M.chrome, x, y, BOARD_Z - 0.002));
        g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.003, 14), M.chrome, x - 0.032, y, BOARD_Z - 0.03));
        g.add(mesh(new THREE.BoxGeometry(0.03, 0.006, 0.006), M.chrome, x - 0.014, y, BOARD_Z - 0.03));
        posts.push(new THREE.Vector3(x, y, BOARD_Z + 0.003));
    }
    // the strings
    const strings = [], gauges = [0.0012, 0.00095, 0.00075, 0.00055];
    const span = (a, b, r) => {
        const m = mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 6), M.string);
        m.position.copy(a).add(b).multiplyScalar(0.5);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
        g.add(m);
        return m;
    };
    for (let s = 0; s < 4; s++) {
        const a = new THREE.Vector3(bStringX(s, B_SADDLE), B_SADDLE, STRING_Z + 0.002), b = new THREE.Vector3(bStringX(s, B_NUT), B_NUT, STRING_Z);
        const m = span(a, b, gauges[s]);
        m.userData = { amp: 0, phase: 0, rest: m.position.clone() };
        strings.push(m);
        span(b, posts[s], gauges[s]);
    }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return { group: g, strings, jack, ...shaking(strings, 0.002) };
}

/** A tubular guitar stand (yoke at the neck, cradle at the bottom), the guitar resting at `lean` rad. */
export function buildStand() {
    const M = mats(), g = new THREE.Group();
    g.name = 'guitar_stand';
    const tube = (pts, r = 0.007) => g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 16, r, 6), M.black));
    tube([[0, 0.02, -0.16], [0, 0.72, -0.02]]);                                  // the upright, leaning back
    tube([[-0.16, 0.01, 0.12], [0, 0.02, -0.16]]); tube([[0.16, 0.01, 0.12], [0, 0.02, -0.16]]);   // legs
    tube([[-0.13, 0.16, 0.06], [0, 0.18, 0.02], [0.13, 0.16, 0.06]]);            // the cradle
    tube([[-0.025, 0.74, 0], [-0.018, 0.71, -0.02], [0.018, 0.71, -0.02], [0.025, 0.74, 0]], 0.005);   // yoke
    return g;
}

/**
 * The combo amp (0.62 x 0.48 x 0.26 m, front +z, bottom at y 0). Knobs in panel order; setKnobs(amp settings) turns them.
 */
export function buildAmp() {
    const M = mats(), g = new THREE.Group();
    g.name = 'combo_amp';
    const W = 0.62, H = 0.48, D = 0.26;
    g.add(mesh(new THREE.BoxGeometry(W, H, D), M.tolex, 0, H / 2, 0));
    const grille = mesh(new THREE.PlaneGeometry(W - 0.05, H * 0.68), M.grille, 0, H * 0.38, D / 2 + 0.002);
    g.add(grille);
    g.add(mesh(new THREE.BoxGeometry(W - 0.04, 0.006, 0.004), M.piping, 0, H * 0.74, D / 2 + 0.002));
    const logo = mesh(new THREE.PlaneGeometry(0.16, 0.04), M.logo, -0.17, H * 0.6, D / 2 + 0.004);
    g.add(logo);
    // the control panel along the top front, angled back a little
    const panel = new THREE.Group();
    panel.position.set(0, H * 0.87, D / 2 + 0.001);
    panel.add(mesh(new THREE.PlaneGeometry(W - 0.04, 0.1), M.panel));
    const plate = mesh(new THREE.PlaneGeometry(W - 0.06, 0.022), M.ampPlate, 0, -0.035, 0.001);
    panel.add(plate);
    g.add(panel);
    const step = (W - 0.06) / 10, x0 = -(W - 0.06) / 2 + step / 2;
    const jack = new THREE.Vector3(x0, H * 0.87 + 0.012, D / 2 + 0.006);
    const jackMesh = mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.008, 14).rotateX(Math.PI / 2), M.skirt, x0, 0.012, 0.004);
    panel.add(jackMesh);
    const knobs = {};
    ['channel', 'gain', 'bass', 'mid', 'treble', 'presence', 'reverb', 'master'].forEach((k, i) => {
        const kn = new THREE.Group();
        kn.position.set(x0 + (i + 1) * step, 0.012, 0.004);
        kn.add(mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.006, 20).rotateX(Math.PI / 2), M.skirt, 0, 0, 0.003));
        kn.add(mesh(new THREE.CylinderGeometry(0.01, 0.011, 0.016, 16).rotateX(Math.PI / 2), M.knob, 0, 0, 0.011));
        kn.add(mesh(new THREE.BoxGeometry(0.0018, 0.008, 0.0012), M.piping, 0, 0.005, 0.0195));
        panel.add(kn);
        knobs[k] = kn;
    });
    const pilot = mesh(new THREE.SphereGeometry(0.008, 12, 8), M.pilot, x0 + 9 * step, 0.012, 0.006);
    panel.add(pilot);
    // handle and feet
    g.add(mesh(new THREE.BoxGeometry(0.2, 0.012, 0.035), M.black, 0, H + 0.008, 0));
    for (const x of [-0.27, 0.27]) for (const z of [-0.1, 0.1]) g.add(mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.012, 10), M.black, x, -0.006, z));
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const CH = ['clean', 'crunch', 'lead', 'metal'];
    return {
        group: g, knobs, jack, pilot,
        parts: { grille, logo, jack: jackMesh },     // (what you can point at leaning in: ampDesk.js)
        setKnobs(a) {
            for (const k in knobs) {
                const v = k === 'channel' ? CH.indexOf(a.channel) / 3 : a[k];
                knobs[k].rotation.z = 2.4 - v * 4.8;   // (7 o'clock to 5 o'clock)
            }
            pilot.material = a.on ? M.pilot : M.knob;
        }
    };
}

/** A guitar cable hanging between two world points (rebuilt only when an end moves). */
/**
 * The pedal board: a dark tilted board with the pedals in two rows of five (`pedals`: guitar.js PEDALS), each a
 * coloured box with its knobs, a footswitch and an LED. Its front edge (+z) faces the player.
 * @returns {{ group, setPedals(state, looperMode) }} setPedals lights each LED by its pedal's switch (the looper's by its mode).
 */
export function buildPedalboard(pedals) {
    const M = mats(), g = new THREE.Group();
    g.name = 'pedal_board';
    const W = 0.64, D = 0.34;
    const board = new THREE.Group();
    board.rotation.x = 0.12;                                        // (the back raised: the far row easier to reach)
    board.position.y = 0.035;
    g.add(board);
    board.add(mesh(new THREE.BoxGeometry(W, 0.03, D), new THREE.MeshStandardMaterial({ color: 0x1d1e21, roughness: 0.8 })));
    const ledOff = new THREE.MeshStandardMaterial({ color: 0x3a0806, roughness: 0.5 });
    const leds = [], knobs = [], switches = [];
    pedals.forEach((P, i) => {
        const col = i % 5, row = Math.floor(i / 5), x = -W / 2 + 0.07 + col * 0.125, z = row ? 0.075 : -0.085;
        const body = new THREE.MeshStandardMaterial({ color: new THREE.Color(P.color), roughness: 0.38, metalness: 0.35 });
        const box = mesh(new THREE.BoxGeometry(0.075, 0.032, 0.12), body, x, 0.031, z);
        board.add(box);
        // knobs along the back of the pedal (a white line on each: where it's turned to), the footswitch near the front,
        // the LED between
        P.knobs.forEach(([key], k) => {
            const kx = x + (k - (P.knobs.length - 1) / 2) * 0.022;
            const kn = mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.009, 12), M.knob || M.chrome, kx, 0.051, z - 0.038);
            kn.add(mesh(new THREE.BoxGeometry(0.0012, 0.0012, 0.005), M.piping, 0, 0.0047, -0.0028));
            board.add(kn);
            knobs.push({ pedal: P.id, key, mesh: kn });
        });
        const fs = mesh(new THREE.CylinderGeometry(0.009, 0.01, 0.012, 14), M.chrome, x, 0.053, z + 0.03);
        board.add(fs);
        switches.push({ pedal: P.id, mesh: fs, body: box });
        const led = mesh(new THREE.SphereGeometry(0.0035, 10, 8), ledOff, x, 0.049, z - 0.008);
        board.add(led);
        leds.push(led);
    });
    const ledOn = new THREE.MeshStandardMaterial({ color: 0xff3020, emissive: 0xff2010, emissiveIntensity: 2.2 });
    return {
        group: g, knobs, switches,
        /** Each pedal knob turned to its setting (7 o'clock .. 5 o'clock). */
        setKnobs(state) {
            for (const k of knobs) { const st = state[k.pedal]; if (st && st.k && typeof st.k[k.key] === 'number') k.mesh.rotation.y = 2.4 - st.k[k.key] * 4.8; }
        },
        setPedals(state, looperMode) {
            pedals.forEach((P, i) => {
                const on = P.id === 'looper' ? looperMode === 'rec' || looperMode === 'dub' || looperMode === 'play' : state[P.id] && state[P.id].on;
                leds[i].material = on ? ledOn : ledOff;
            });
        }
    };
}

export function buildCable() {
    const M = mats();
    const m = new THREE.Mesh(new THREE.BufferGeometry(), M.cable);
    m.name = 'guitar_cable';
    m.frustumCulled = false;
    const last = [new THREE.Vector3(1e9, 0, 0), new THREE.Vector3()];
    return {
        mesh: m,
        update(a, b, floorY) {
            if (a.distanceToSquared(last[0]) < 1e-4 && b.distanceToSquared(last[1]) < 1e-4) return;
            last[0].copy(a); last[1].copy(b);
            // it drops from both ends and lies along the floor between them
            const d = a.distanceTo(b), floor = floorY + 0.01;
            const pts = [a.clone(), new THREE.Vector3().lerpVectors(a, b, 0.15).setY(Math.max(floor, Math.min(a.y, b.y) - d * 0.3)),
                new THREE.Vector3().lerpVectors(a, b, 0.5).setY(floor), new THREE.Vector3().lerpVectors(a, b, 0.85).setY(Math.max(floor, Math.min(a.y, b.y) - d * 0.3)), b.clone()];
            m.geometry.dispose();
            m.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.0035, 5);
        }
    };
}
