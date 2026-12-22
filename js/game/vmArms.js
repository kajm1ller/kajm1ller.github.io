/**
 * js/game/vmArms.js
 *
 * Kaj's arms in first person: one builder for every viewmodel (guns, fists, the psychic hand, drugs, the phone, the
 * fishing rod), so they all look alike (his black hoodie, his skin: the third-person body's colours).
 *
 * A hand is one skinned mesh (palm, thenar pad, wrist, three-jointed fingers, the thumb, nails; skin and nails as vertex
 * colours) on a small skeleton: `wrist` -> `hand` -> finger / thumb bones, rigidly skinned (each piece follows one
 * bone; the joints are capsule ends, so bending them leaves no gaps). The forearm and the sleeve with its ribbed
 * cuff are a plain mesh on the wrist bone. Two draw calls an arm.
 *
 * Canonical frame (before whatever the viewmodel turns it by): the palm's middle at the origin, palm down (-Y), fingers
 * forward (-Z), the forearm back along +Z, the thumb on -X for a right hand (`side` 1) and +X for a left (-1).
 *
 *   const arm = buildArm({ side: 1 });  scene.add(arm.root);
 *   arm.setPose(HAND_POSES.fist);       // or arm.setPose(lerpPose(a, b, k))
 *   arm.bend(i, rx)                     // one finger (0 index .. 3 pinky) by an old-style finger rotation (psychic.js)
 */
import * as THREE from 'three';

export const ARM_LOOK = {
    skin: 0xcf9466,       // (a touch warmer than ensureKajBody's 0xd8b07c: lit and shaded it read grey)
    nail: 0xcf9477,       // (barely pinker than the skin: tone mapped, anything paler reads white)
    nailTip: 0xd8ad93,    // the free edge
    knuckle: 0xc0825a,
    sleeve: 0x8a4fd0,     // (Kaj's tie-dye tee, where one flat colour has to stand in for it)
    cuff: 0x8a4fd0,
    bare: true,           // short sleeves: the forearms are bare
    hair: 0xf6d66a        // blonde
};

let _tieDye = null;
/** Kaj's tie-dye T-shirt: a rainbow spiral with blotchy, bleeding rings, as a canvas texture (shared; null without a DOM). */
export function tieDyeTexture() {
    if (_tieDye || typeof document === 'undefined') return _tieDye;
    const S = 256, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d'), img = g.createImageData(S, S), d = img.data;
    const hsl = (h, s, l) => { const k = (n) => (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return [0, 8, 4].map((n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))); };
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const u = x / S - 0.5, v = y / S - 0.5, r = Math.hypot(u, v), a = Math.atan2(v, u);
        // a spiral of hues, wobbling like folded fabric, with white-ish crinkles where the dye didn't take
        const wob = 0.04 * Math.sin(a * 7 + r * 30) + 0.025 * Math.sin(x * 0.21) * Math.sin(y * 0.17);
        const h = ((a / (Math.PI * 2) + r * 2.6 + wob) % 1 + 1) % 1;
        const crinkle = Math.max(0, Math.sin(a * 11 + r * 55 + Math.sin(y * 0.09) * 2)) ** 14;
        const [R, G, B] = hsl(h, 0.85, 0.5 + 0.08 * Math.sin(r * 40) + crinkle * 0.35);
        const i = (y * S + x) * 4;
        d[i] = R * 255; d[i + 1] = G * 255; d[i + 2] = B * 255; d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    _tieDye = new THREE.CanvasTexture(c);
    _tieDye.colorSpace = THREE.SRGBColorSpace;
    _tieDye.wrapS = _tieDye.wrapT = THREE.RepeatWrapping;
    return _tieDye;
}

// finger: knuckle x (right hand), knuckle z, segment lengths, radii; index .. pinky
export const FINGERS = [
    { x: -0.027, z: -0.046, len: [0.043, 0.026, 0.021], r: [0.0098, 0.0088, 0.0078], splay: -0.07 },
    { x: -0.009, z: -0.049, len: [0.047, 0.029, 0.022], r: [0.0100, 0.0090, 0.0080], splay: -0.02 },
    { x: 0.009, z: -0.047, len: [0.044, 0.027, 0.021], r: [0.0095, 0.0086, 0.0076], splay: 0.03 },
    { x: 0.026, z: -0.041, len: [0.034, 0.021, 0.018], r: [0.0084, 0.0076, 0.0068], splay: 0.09 }
];
export const THUMB = { x: -0.031, y: -0.006, z: 0.016, len: [0.04, 0.031, 0.026], r: [0.0128, 0.0108, 0.0096] };

// ---- poses: per finger curl (radians at the first joint; the others follow), spread, the thumb, the wrist
// thumb: [yaw (out from the palm's side; negative across the palm), pitch (down, towards the palm), curl, roll] in radians
export const HAND_POSES = {
    relaxed: { f: [0.35, 0.4, 0.45, 0.5], spread: 0.15, thumb: [0.45, 0.45, 0.25, 0.3] },
    open: { f: [0.05, 0.05, 0.05, 0.08], spread: 0.5, thumb: [0.95, 0.15, 0.05, 0.1] },
    flat: { f: [0, 0, 0, 0], spread: 0.1, thumb: [0.5, 0.1, 0.05, 0] },
    // palms out against someone's chest: fingers straight, a little apart
    push: { f: [0.12, 0.1, 0.12, 0.16], spread: 0.22, thumb: [0.75, 0.15, 0.05, 0.1] },
    fist: { f: [1.5, 1.5, 1.5, 1.5], tip: 0.75, spread: 0, thumb: [-0.9, 0.3, 0.6, 1.2] },
    // round a pistol grip (knuckles on its right side, fingers round the front strap): the trigger finger along the frame
    grip: { f: [0.08, 0.55, 0.6, 0.65], mid: [0.1, 1.1, 1.15, 1.2], tip: 0.7, spread: 0.02, thumb: [-0.55, 0.55, 0.45, 1.1] },
    // the trigger finger in the guard, on the trigger
    trigger: { f: [0.35, 0.55, 0.6, 0.65], mid: [0.85, 1.1, 1.15, 1.2], tip: 0.5, spread: 0.02, thumb: [-0.55, 0.55, 0.45, 1.1] },
    // under a fore-end: the fingers curled up its far side, the thumb along the near one
    support: { f: [0.9, 0.95, 1.0, 1.05], mid: [1.0, 1.05, 1.1, 1.1], tip: 0.6, spread: 0.08, thumb: [-0.1, 0.75, 0.25, 0.6] },
    // round something small held upright (a lighter, a joint, a bottle, a phone)
    hold: { f: [1.05, 1.1, 1.15, 1.2], mid: [1.0, 1.05, 1.1, 1.15], tip: 0.7, spread: 0.04, thumb: [-0.5, 0.45, 0.4, 1.0] },
    // the tips of the thumb and index together
    pinch: { f: [0.6, 1.3, 1.4, 1.45], mid: [0.9, 1.2, 1.3, 1.35], tip: 0.5, spread: 0.05, thumb: [-0.35, 0.5, 0.35, 0.9] },
    claw: { f: [0.4, 0.4, 0.45, 0.5], mid: [1.2, 1.2, 1.2, 1.15], tip: 1.0, spread: 0.45, thumb: [0.6, 0.5, 0.6, 0.3] },
    point: { f: [0.05, 1.5, 1.5, 1.5], mid: [0.05, 1.5, 1.5, 1.5], tip: 0.75, spread: 0, thumb: [-0.8, 0.3, 0.6, 1.2] },
    // the middle finger up, the rest folded down
    bird: { f: [1.5, 0.02, 1.5, 1.5], mid: [1.5, 0.02, 1.5, 1.5], tip: 0.8, spread: 0, thumb: [-0.8, 0.3, 0.6, 1.2] },
    // reaching to take hold of something / someone
    grab: { f: [0.55, 0.6, 0.65, 0.7], mid: [0.8, 0.85, 0.9, 0.9], tip: 0.5, spread: 0.3, thumb: [0.6, 0.45, 0.35, 0.4] }
};

/** A pose between two (k 0..1). */
export function lerpPose(a, b, k) {
    const L = (x, y) => x + (y - x) * k;
    const arr = (p, key, fall) => p[key] || fall;
    return {
        f: a.f.map((v, i) => L(v, b.f[i])),
        mid: arr(a, 'mid', a.f).map((v, i) => L(v, arr(b, 'mid', b.f)[i])),
        tip: L(a.tip ?? 0.6, b.tip ?? 0.6),
        spread: L(a.spread || 0, b.spread || 0),
        thumb: a.thumb.map((v, i) => L(v, b.thumb[i]))
    };
}

// ---- materials (shared by every arm)
let _mats = null;
function armMaterials() {
    if (_mats) return _mats;
    let knit = null;
    if (typeof document !== 'undefined') {
        // the hoodie's knit: fine ribs across, a little noise
        const c = document.createElement('canvas');
        c.width = c.height = 64;
        const g = c.getContext('2d');
        g.fillStyle = '#808080'; g.fillRect(0, 0, 64, 64);
        for (let y = 0; y < 64; y++) {
            for (let x = 0; x < 64; x++) {
                const v = 128 + 50 * Math.sin(x * 1.6) + (Math.random() - 0.5) * 50;
                g.fillStyle = `rgb(${v | 0},${v | 0},${v | 0})`;
                g.fillRect(x, y, 1, 1);
            }
        }
        knit = new THREE.CanvasTexture(c);
        knit.wrapS = knit.wrapT = THREE.RepeatWrapping;
        knit.repeat.set(6, 10);
    }
    _mats = {
        skin: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.72, metalness: 0 }),
        cloth: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.95, metalness: 0, bumpMap: knit, bumpScale: 0.5 })
    };
    return _mats;
}

// ---- geometry helpers
/** A box with rounded edges and corners (w x h x d, radius r). */
function roundBox(w, h, d, r, seg = 5) {
    const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
    const p = g.attributes.position, n = g.attributes.normal;
    const ix = w / 2 - r, iy = h / 2 - r, iz = d / 2 - r;
    const v = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        c.set(THREE.MathUtils.clamp(v.x, -ix, ix), THREE.MathUtils.clamp(v.y, -iy, iy), THREE.MathUtils.clamp(v.z, -iz, iz));
        v.sub(c);
        if (v.lengthSq() > 1e-12) {
            v.normalize();
            n.setXYZ(i, v.x, v.y, v.z);
            v.multiplyScalar(r).add(c);
            p.setXYZ(i, v.x, v.y, v.z);
        }
    }
    return g;
}
/** A capsule from the origin along -Z, `len` between its end centres, flattened a little top to bottom. */
function segment(len, r, flat = 0.9) {
    const g = new THREE.CapsuleGeometry(r, len, 4, 10);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, -len / 2);
    g.scale(1, flat, 1);
    return g;
}

/**
 * A nail: a thin rounded patch lying on the back of a `segment(len, r, flat)`, from z0 to z1 (towards the tip), domed
 * its rim just clear of the skin's facets (the tint fades it into the skin there, so it leaves no edge).
 */
export function nailGeo(len, r, flat, z0, z1) {
    const SEG = 16, RINGS = [0.55, 0.88, 1], SPREAD = 0.95, mid = (z0 + z1) / 2, half = (z1 - z0) / 2;
    const pow = (c) => Math.sign(c) * Math.abs(c) ** 0.6;   // (a rounded rectangle)
    const at = (rho, phi) => {
        const u = rho * pow(Math.cos(phi)), z = mid + rho * pow(Math.sin(phi)) * half;
        const past = Math.max(-z - len, 0), R = Math.sqrt(Math.max(r * r - past * past, 0)) + 0.0005 - 0.0004 * rho * rho;
        return [R * Math.sin(u * SPREAD), R * Math.cos(u * SPREAD) * flat, z];
    };
    const pos = [...at(0, 0)], idx = [];
    RINGS.forEach((rho, k) => {
        for (let i = 0; i < SEG; i++) {
            pos.push(...at(rho, i / SEG * Math.PI * 2));
            const a = 1 + k * SEG + i, b = 1 + k * SEG + (i + 1) % SEG;
            if (k === 0) idx.push(0, a, b);
            else idx.push(a - SEG, a, b - SEG, b - SEG, a, b);
        }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
}

/**
 * Builds an arm. side 1 right hand, -1 left. sleeve false leaves the forearm bare; forearm false leaves it off (the car
 * interior draws its own, bent to the shoulder).
 * Returns { root, wrist, hand, fingers: [[b1, b2, b3] x4], thumb: [b1, b2, b3], skin, cloth, setPose, bend, side }.
 */
export function buildArm({ side = 1, sleeve = true, forearm = true, look = ARM_LOOK } = {}) {
    const M = armMaterials();
    const root = new THREE.Group();
    root.name = 'vm_arm';
    const S = side;
    // bones
    const wrist = new THREE.Bone();
    wrist.position.set(0, 0, 0.047);
    const hand = new THREE.Bone();
    wrist.add(hand);
    const bones = [wrist, hand];
    const fingers = FINGERS.map((F) => {
        const b1 = new THREE.Bone(), b2 = new THREE.Bone(), b3 = new THREE.Bone();
        b1.position.set(F.x * S, 0.001, F.z - 0.047);
        b2.position.set(0, 0, -F.len[0]);
        b3.position.set(0, 0, -F.len[1]);
        hand.add(b1); b1.add(b2); b2.add(b3);
        bones.push(b1, b2, b3);
        return [b1, b2, b3];
    });
    const t1 = new THREE.Bone(), t2 = new THREE.Bone(), t3 = new THREE.Bone();
    t1.position.set(THUMB.x * S, THUMB.y, THUMB.z - 0.047);
    t2.position.set(0, 0, -THUMB.len[0]);
    t3.position.set(0, 0, -THUMB.len[1]);
    hand.add(t1); t1.add(t2); t2.add(t3);
    bones.push(t1, t2, t3);
    const thumb = [t1, t2, t3];
    t1.rotation.order = 'YXZ';

    // the skinned pieces: [geometry built in its bone's frame, bone index, colour]
    root.add(wrist);
    root.updateMatrixWorld(true);
    const skinC = new THREE.Color(look.skin), nailC = new THREE.Color(look.nail), knuckC = new THREE.Color(look.knuckle), nailTipC = new THREE.Color(look.nailTip);
    const pieces = [];
    const piece = (geo, bone, color, tint = null) => pieces.push({ geo, bi: bones.indexOf(bone), color, tint });
    // palm: wider at the knuckles, arched on the back; the pad under the thumb; the heel of the hand
    const palm = roundBox(0.08, 0.026, 0.094, 0.011, 6);
    {
        const p = palm.attributes.position;
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
            const k = 1 + 0.07 * (-z / 0.047);
            p.setXYZ(i, x * k, y + (y > 0 ? 0.004 * (1 - (x / 0.04) ** 2) : 0), z);
        }
        palm.computeVertexNormals();
        palm.translate(0, 0, -0.047);
    }
    piece(palm, hand, skinC, (x, y, z) => (y > 0.008 && z < -0.08 ? knuckC : null));
    const pad = new THREE.SphereGeometry(0.02, 12, 8);
    pad.scale(1, 0.62, 1.35);
    pad.translate(-0.021 * S, -0.008, -0.034);
    piece(pad, hand, skinC);
    const heel = new THREE.SphereGeometry(0.017, 10, 8);
    heel.scale(1.1, 0.6, 1.1);
    heel.translate(0.02 * S, -0.008, -0.012);
    piece(heel, hand, skinC);
    // the wrist (wider than thick) on the wrist bone
    const wr = new THREE.CapsuleGeometry(0.022, 0.03, 4, 12);
    wr.rotateX(Math.PI / 2);
    wr.scale(1.3, 0.85, 1);
    wr.translate(0, -0.001, 0.01);
    piece(wr, wrist, skinC);
    // pale at the free edge, and fading into the skin down the sides and at the cuticle, so it doesn't read as stuck on
    const nailTint = (z0, z1) => (x, y, z) => {
        const v = (z - z0) / (z1 - z0), side = Math.abs(Math.atan2(x, y)) / 0.95;
        return nailC.clone().lerp(nailTipC, THREE.MathUtils.smoothstep(v, 0.72, 0.98)).lerp(skinC, Math.max(side ** 4, (1 - v) ** 4));
    };
    // fingers: three capsules each, a nail on the last
    FINGERS.forEach((F, i) => {
        for (let j = 0; j < 3; j++) {
            const g = segment(F.len[j] + (j === 2 ? -F.r[2] * 0.4 : 0), F.r[j]);
            piece(g, fingers[i][j], skinC);
        }
        const L = F.len[2] - F.r[2] * 0.4, z0 = -L * 0.42, z1 = -L - F.r[2] * 0.6;
        piece(nailGeo(L, F.r[2], 0.9, z0, z1), fingers[i][2], nailC, nailTint(z0, z1));
    });
    for (let j = 0; j < 3; j++) piece(segment(THUMB.len[j] - (j === 2 ? 0.004 : 0), THUMB.r[j], 0.85), thumb[j], skinC);
    {
        const L = THUMB.len[2] - 0.004, z0 = -L * 0.42, z1 = -L - THUMB.r[2] * 0.6;
        piece(nailGeo(L, THUMB.r[2], 0.85, z0, z1), thumb[2], nailC, nailTint(z0, z1));
    }

    // merge into one skinned geometry (each piece moved from its bone's frame into the mesh's, weighted to that bone)
    let n = 0;
    const flat = pieces.map((pc) => { const g = pc.geo.index ? pc.geo.toNonIndexed() : pc.geo; n += g.attributes.position.count; return { ...pc, g }; });
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const m = new THREE.Matrix4(), nm = new THREE.Matrix3();
    let o = 0;
    for (const pc of flat) {
        const bone = bones[pc.bi];
        m.multiplyMatrices(inv, bone.matrixWorld);
        nm.getNormalMatrix(m);
        const g = pc.g.clone().applyMatrix4(m);
        const P = g.attributes.position, N = g.attributes.normal;
        for (let i = 0; i < P.count; i++) {
            pos[(o + i) * 3] = P.getX(i); pos[(o + i) * 3 + 1] = P.getY(i); pos[(o + i) * 3 + 2] = P.getZ(i);
            nor[(o + i) * 3] = N.getX(i); nor[(o + i) * 3 + 1] = N.getY(i); nor[(o + i) * 3 + 2] = N.getZ(i);
            const c = (pc.tint && pc.tint(pc.g.attributes.position.getX(i), pc.g.attributes.position.getY(i), pc.g.attributes.position.getZ(i))) || pc.color;
            col[(o + i) * 3] = c.r; col[(o + i) * 3 + 1] = c.g; col[(o + i) * 3 + 2] = c.b;
            si[(o + i) * 4] = pc.bi;
            sw[(o + i) * 4] = 1;
        }
        o += P.count;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    geo.computeBoundingSphere();
    const skin = new THREE.SkinnedMesh(geo, M.skin);
    skin.name = 'vm_arm_skin';
    skin.frustumCulled = false;
    skin.castShadow = false;
    root.remove(wrist);
    skin.add(wrist);
    root.add(skin);
    skin.updateMatrixWorld(true);
    skin.bind(new THREE.Skeleton(bones));

    // forearm: skin showing under the cuff, then the sleeve (a little loose, with folds) and its ribbed cuff
    const cloth = forearm && (() => {
        const parts = [];
        const lathe = (pts, seg = 16) => {
            const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), seg);
            g.rotateX(Math.PI / 2);       // lathe axis y -> +z
            return g;
        };
        const colorize = (g, c) => {
            const k = new THREE.Color(c);
            const a = new Float32Array(g.attributes.position.count * 3);
            for (let i = 0; i < a.length; i += 3) { a[i] = k.r; a[i + 1] = k.g; a[i + 2] = k.b; }
            g.setAttribute('color', new THREE.BufferAttribute(a, 3));
            return g;
        };
        parts.push(colorize(lathe([[0.0, 0.0], [0.024, 0.0], [0.026, 0.03], [0.031, 0.09], [0.0, 0.1]], 14), look.skin));
        if (sleeve && look.bare) {
            // a bare forearm (Kaj's in a T-shirt): from the wrist back out of view, filling out towards the elbow
            parts.push(colorize(lathe([[0.025, 0.06], [0.029, 0.12], [0.034, 0.22], [0.038, 0.32], [0.04, 0.42], [0.02, 0.445], [0.0, 0.45]], 16), look.skin));
        } else if (sleeve) {
            // the sleeve: from just behind the cuff back out of view, bunched in soft folds
            const sl = lathe([[0.034, 0.04], [0.04, 0.06], [0.043, 0.12], [0.046, 0.2], [0.05, 0.3], [0.052, 0.42], [0.03, 0.445], [0.0, 0.45]], 18);
            const p = sl.attributes.position;
            for (let i = 0; i < p.count; i++) {
                const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
                const a = Math.atan2(y, x);
                const k = 1 + 0.05 * Math.sin(z * 70 + a * 2) * Math.min(1, (z - 0.05) * 12) + 0.03 * Math.sin(a * 3 + z * 20);
                p.setXYZ(i, x * k, y * k, z);
            }
            sl.computeVertexNormals();
            parts.push(colorize(sl, look.sleeve));
            // the cuff: ribbed, snug at the wrist
            const cu = lathe([[0.03, 0.022], [0.0315, 0.026], [0.0315, 0.05], [0.035, 0.055]], 24);
            const q = cu.attributes.position;
            for (let i = 0; i < q.count; i++) {
                const x = q.getX(i), y = q.getY(i);
                const a = Math.atan2(y, x), k = 1 + 0.035 * Math.max(0, Math.sin(a * 14));
                q.setXYZ(i, x * k, y * k, q.getZ(i));
            }
            cu.computeVertexNormals();
            parts.push(colorize(cu, look.cuff));
        }
        let cnt = 0;
        const gs = parts.map((g) => { const x = g.index ? g.toNonIndexed() : g; cnt += x.attributes.position.count; return x; });
        const P = new Float32Array(cnt * 3), N = new Float32Array(cnt * 3), C = new Float32Array(cnt * 3), U = new Float32Array(cnt * 2);
        let k = 0;
        for (const g of gs) {
            P.set(g.attributes.position.array, k * 3);
            N.set(g.attributes.normal.array, k * 3);
            C.set(g.attributes.color.array, k * 3);
            if (g.attributes.uv) U.set(g.attributes.uv.array, k * 2);
            k += g.attributes.position.count;
        }
        const out = new THREE.BufferGeometry();
        out.setAttribute('position', new THREE.BufferAttribute(P, 3));
        out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
        out.setAttribute('color', new THREE.BufferAttribute(C, 3));
        out.setAttribute('uv', new THREE.BufferAttribute(U, 2));
        const mesh = new THREE.Mesh(out, M.cloth);
        mesh.name = 'vm_arm_sleeve';
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.position.set(0, 0, -0.047 + 0.047);   // (on the wrist bone: its origin is the wrist joint)
        mesh.position.z = -0.02;
        return mesh;
    })();
    if (cloth) wrist.add(cloth);

    const arm = {
        root, skin, cloth, wrist, hand, fingers, thumb, side: S,
        /** Applies a pose (HAND_POSES entry or lerpPose result). */
        setPose(p) {
            const mid = p.mid || p.f;
            const tip = p.tip ?? 0.6;
            for (let i = 0; i < 4; i++) {
                const [b1, b2, b3] = fingers[i];
                const spread = (FINGERS[i].splay + (i - 1.5) * 0.06) * (p.spread || 0) * 4;
                b1.rotation.set(-p.f[i], S * -spread, 0);
                b2.rotation.set(-mid[i] * 1.05, 0, 0);
                b3.rotation.set(-mid[i] * tip, 0, 0);
            }
            const [yaw, pitch, curl, roll] = p.thumb;
            t1.rotation.set(-pitch, S * yaw, -S * roll * 0.6, 'YXZ');
            t2.rotation.set(-curl * 0.8, 0, 0);
            t3.rotation.set(-curl * 1.0, 0, 0);
        },
        /** One finger by an old-style rotation (negative closes it towards the palm). */
        bend(i, rx) {
            const c = -rx;
            const [b1, b2, b3] = fingers[i];
            b1.rotation.x = -c * 0.9;
            b2.rotation.x = -Math.max(-0.15, c) * 1.0;
            b3.rotation.x = -Math.max(-0.1, c) * 0.7;
        }
    };
    arm.setPose(HAND_POSES.relaxed);
    return arm;
}

// ================================================================================================
// Placements for the viewmodels
// ================================================================================================

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
/** Turns an arm root by Euler (x, y, z, order) on top of whatever it has. */
function turn(obj, x, y, z, order = 'XYZ') {
    obj.quaternion.multiply(_q.setFromEuler(_e.set(x, y, z, order)));
}
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _mb = new THREE.Matrix4();
/** Turns an arm so its fingers point along `fingers` and its palm faces `palm` (both in the parent's space). */
export function orient(obj, fingers, palm) {
    _z.set(fingers[0], fingers[1], fingers[2]).normalize().negate();          // (the canonical fingers run down -Z)
    _y.set(palm[0], palm[1], palm[2]).negate();                               // (and the palm faces -Y)
    _y.addScaledVector(_z, -_y.dot(_z)).normalize();
    _x.crossVectors(_y, _z);
    obj.quaternion.setFromRotationMatrix(_mb.makeBasis(_x, _y, _z));
}

/**
 * Hands on a gun model (gun space: -Z muzzle, +Y up, origin at the grip). The grip hand (a right hand: the
 * viewmodel is mirrored, so it shows as Kaj's left) wraps the grip with the trigger finger out; the support hand
 * (`support`, a group the viewmodel moves about: gunMotion.js anchors) cups the fore-end, or cups the grip hand on a
 * pistol. Returns { grip, gripArm, support, supportArm, setTrigger(k) }.
 */
export function attachGunHands(vm, gun, { muzzleZ = -0.3 } = {}) {
    const fam = gun.model.family;
    const handgun = fam === 'pistol' || fam === 'revolver';
    // ---- grip hand: palm on the right of the grip, fingers round the front strap, thumb up the left
    const gripArm = buildArm({ side: 1 });
    const grip = new THREE.Group();
    grip.name = 'vm_grip_hand';
    grip.add(gripArm.root);
    // the group sits at the top of the grip, raked with it (guns.js pistolGrip(y, z, rx) per family: the front strap at
    // z -0.017, the back strap +0.021, 0.09 down); the palm on its right side, knuckles over the middle of it, so the
    // fingers wrap round the front strap; the index finger at the trigger's height, the pinky near the bottom
    orient(gripArm.root, [0, 0, -1], [-1, 0, 0]);
    gripArm.root.position.set(0.027, -0.047, 0.046);
    const [gy, gz, grx] = { pistol: [0.012, 0.006, -0.22], revolver: [0.012, 0.006, -0.22], bullpup: [-0.005, -0.03, -0.2],
        sniper: [0.005, 0.03, -0.25], minigun: [-0.02, 0.06, -0.15] }[fam] || [0.008, 0.032, -0.22];
    grip.position.set(0, gy, gz);
    grip.rotation.x = grx;
    gripArm.setPose(HAND_POSES.grip);
    vm.add(grip);

    // ---- support hand
    const supportArm = buildArm({ side: -1 });
    const support = new THREE.Group();
    support.name = 'vm_support_hand';
    const inner = new THREE.Group();
    inner.add(supportArm.root);
    support.add(inner);
    if (handgun) {
        // wrapped round the grip hand from the left: palm in, fingers over its fingers, forearm back and to the left
        orient(supportArm.root, [0.25, 0.3, -0.92], [1, 0, 0]);
        supportArm.root.position.set(-0.036, -0.03, 0.03);
        supportArm.setPose(HAND_POSES.hold);
    } else {
        // palm up under the fore-end, fingers across and up its far (+X) side, thumb up the near side,
        // the forearm back towards the camera and out to the left
        // (fingers up the far side from its bottom edge, so the forearm drops away down and back, out of the bottom of the view)
        orient(supportArm.root, [0.5, 0.55, -0.67], [0.35, 1, 0]);
        supportArm.root.position.set(-0.007, -0.055, 0.031);
        supportArm.setPose(HAND_POSES.support);
    }
    vm.add(support);
    void muzzleZ;
    return {
        grip, gripArm, support, supportArm, handgun,
        /** 0 finger off the trigger .. 1 squeezed. */
        setTrigger(k) { gripArm.setPose(k > 0.01 ? lerpPose(HAND_POSES.grip, HAND_POSES.trigger, k) : HAND_POSES.grip); }
    };
}

/**
 * A fist for the fists viewmodel (brawl.js poses the group it's in): knuckles at the group's origin facing -Z, palm
 * down, the forearm back to +Z. `side` 1 for the hand built on +X (Kaj's left in the mirrored view).
 */
export function buildFist(side = 1) {
    const arm = buildArm({ side });
    arm.root.position.set(0, 0, 0.052);
    // (a punching fist: the wrist straight, knuckles a little down)
    // (rolled thumb-up a little, as in a guard, so you see the side of the fist and the thumb wrapped over it)
    arm.root.rotation.set(0.12, 0, -side * 0.75);
    arm.setPose(HAND_POSES.fist);
    return arm;
}

/**
 * A hand holding something upright at the group's origin (drugs.js items, the phone): palm on the +X side of it,
 * fingers round its front, the forearm down and back out of view. `scale` shrinks the hand for small things.
 */
export function buildHoldingHand({ side = 1, pose = 'hold', scale = 1 } = {}) {
    const arm = buildArm({ side });
    const g = new THREE.Group();
    g.add(arm.root);
    turn(arm.root, 0, 0, -side * Math.PI / 2);
    turn(arm.root, -0.75, 0, 0);
    arm.root.position.set(side * 0.022, -0.012, 0.022);
    arm.setPose(HAND_POSES[pose] || HAND_POSES.hold);
    g.scale.setScalar(scale);
    return { group: g, arm };
}
