/**
 * Walmart's Bakery and Deli (walmartLayout.js FRESH_NOOKS: side by side along the front wall west of the Grocery doors).
 *   Bakery: bread racks, ovens and a decorating table behind, a lit glass case of donuts, cookies, cupcakes, croissants,
 *     muffins and bread, and a display cake. Point at something in the case and click: the baker takes it out and boxes it.
 *     Click the display cake to order a custom one: a spoken conversation (size, flavour, icing colour, then you type what it
 *     should say; they read it back), then they decorate it at the table with your message and hand it over (hooks.giveCake:
 *     its own stack, the message in its data, held in your hand with the message on top: drugs.js shape 'cake').
 *   Deli: a case of meats and cheeses by the pound (click: they take the log to the slicer at the back, slice a pound and
 *     wrap it), and a hot case of fried and rotisserie chicken and wedges (boxed up).
 * Paid when it's handed over. Hurt one of their staff and that counter's closed for good. Local only.
 */
import * as THREE from 'three';
import { mat, canvasTex } from '../barKit.js';
import { FRESH_NOOKS as N } from './walmartLayout.js';
import { DELI_SLICED, DELI_HOT, BAKERY_CASE, CUSTOM_CAKE, CAKE_SIZES, CAKE_FLAVORS, CAKE_ICINGS, paintCake } from './freshFoods.js';

const BK = N.bakery, DL = N.deli;
const LINES = {
    bakeHi: ['What can I get you?', 'Hi, what would you like?'],
    bakeBox: ['Let me box those up.', 'Good choice. They\'re from this morning. Probably.'],
    cake: ['A custom cake? Give me a minute.', 'What should it say? ...Okay, "Happy Birthday Kaj." Got it.'],
    cakeDone: ['Here\'s your cake. Happy birthday, I guess.', 'All done. The icing\'s still soft, careful.'],
    cakeSize: ['A custom cake? Sure. Quarter sheet or half sheet?', 'Custom cake, okay. What size, quarter or half sheet?'],
    cakeFlavor: ['What flavor? We\'ve got vanilla, chocolate, or marble.', 'And the flavor? Vanilla, chocolate or marble.'],
    cakeIcing: ['What color icing?', 'Okay. And what color do you want the icing?'],
    cakeText: ['And what do you want it to say?', 'What should I write on it?'],
    cakeRead: ['"{text}." Is that right?', 'So it says "{text}." That\'s it?'],
    cakeRude: ['"{text}." ...I\'m not supposed to write that. Fine. Nobody\'s watching. Is that it?', 'You want me to write "{text}"? ...Okay. Your cake. Is that right?'],
    cakeAgain: ['Okay, what should it say instead?', 'Sure, what do you want it to say?'],
    cakeGo: ['Give me a few minutes and I\'ll have it ready.', 'Okay, I\'ll get started on it right now.'],
    cakeCancel: ['Okay, never mind then.', 'Alright. Let me know if you change your mind.'],
    slice: ['A pound of {item}? Coming up.', 'Thin or thick? ...I\'ll just do regular.'],
    sliceDone: ['Here you go, one pound.', 'That\'s a little over a pound. Is that okay? Too late.'],
    hot: ['Fresh out of the fryer. Like an hour ago.', 'Here you go. Careful, it\'s hot.'],
    busy: ['One thing at a time, please.', 'Hang on, I\'m still doing your last one.'],
    declined: ['Your card was declined.', 'Card\'s not going through.'],
};
const pick = (k, fill = {}) => { const l = LINES[k]; let s = l[Math.floor(Math.random() * l.length)]; for (const [a, b] of Object.entries(fill)) s = s.replace(`{${a}}`, b); return s; };
const _ray = new THREE.Raycaster();

function signTex(name, text, bg, fg, font = 'bold 84px "Segoe UI", Arial, sans-serif') {
    return canvasTex(`fresh_${name}`, 768, 160, (g) => {
        g.fillStyle = bg; g.fillRect(0, 0, 768, 160);
        g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 384, 84);
    }, { repeat: false });
}

/** The two nooks, modelled (static: merged into the store's interior). */
export function buildFresh(kit, y0) {
    const M = {
        wall: mat('fr_wall', { color: 0xe9e3d6, glow: 0.45, rough: 0.9 }), tile: mat('fr_tile', { color: 0xf3efe8, glow: 0.5, rough: 0.5 }),
        body: mat('fr_body', { color: 0x6b4a2f, glow: 0.4, rough: 0.7 }), top: mat('fr_top', { color: 0x2b2b2d, glow: 0.4, rough: 0.35 }),
        steel: mat('fr_steel', { color: 0xc4c9cc, glow: 0.4, metal: 0.75, rough: 0.3 }), glass: mat('fr_glass', { color: 0xd6e8ec, glow: 0.15, rough: 0.05, transparent: true, opacity: 0.22 }),
        caseIn: mat('fr_casein', { color: 0xf6f2ea, glow: 0.8, rough: 0.6 }), soffit: mat('fr_soffit', { color: 0xf4f3ef, glow: 0.55, rough: 0.8 }),
        lamp: mat('fr_lamp', { color: 0xfff6e0, glow: 1.0 }), bread: mat('fr_bread', { color: 0xd39a52, glow: 0.45, rough: 0.9 }),
        dark: mat('fr_dark', { color: 0x1f2022, glow: 0.35, rough: 0.6 }), wood: mat('fr_wood', { color: 0xb88a56, glow: 0.45, rough: 0.8 }),
    };
    const H = 3.0;
    for (const n of [BK, DL]) {
        for (const s of n.solids) if (s.x1 - s.x0 < 0.2) kit.block(M.wall, s.x0, y0, s.z0, s.x1, y0 + H, s.z1);
        // the tiled back wall, the lowered ceiling over the whole nook with can lights, the counter (a wood front, dark top)
        kit.block(M.tile, n.x0 + 0.05, y0, n.zb + 0.02, n.x1 - 0.05, y0 + H, n.zb + 0.08);
        kit.flat(M.soffit, n.x0, n.zb, n.x1, n.counter.z1 + 1.4, y0 + H, { up: false });
        kit.block(M.soffit, n.x0, y0 + H, n.counter.z1 + 1.35, n.x1, y0 + H + 1.1, n.counter.z1 + 1.45);
        for (let x = n.x0 + 1.2; x < n.x1 - 0.5; x += 2.2) for (let z = n.zb + 1.5; z < n.counter.z1 + 1.2; z += 2.5) kit.cyl(M.lamp, 0.1, 0.1, 0.02, x, y0 + H - 0.01, z, { seg: 10 });
        const c = n.counter;
        kit.block(M.body, c.x0, y0, c.z0 + 0.1, c.x1, y0 + 0.95, c.z1);
        kit.block(M.top, c.x0 - 0.05, y0 + 0.95, c.z0, c.x1 + 0.05, y0 + 1.0, c.z1 + 0.08);
        // the glass case on it (lit inside: the targets sit on its shelf)
        kit.block(M.caseIn, c.x0 + 0.1, y0 + 1.0, c.z0 + 0.05, c.x1 - 0.1, y0 + 1.02, c.z1 - 0.05);
        kit.block(M.glass, c.x0 + 0.08, y0 + 1.0, c.z1 - 0.06, c.x1 - 0.08, y0 + 1.55, c.z1 - 0.02);
        kit.block(M.glass, c.x0 + 0.08, y0 + 1.53, c.z0 + 0.05, c.x1 - 0.08, y0 + 1.56, c.z1 - 0.02);
        kit.plane(mat(`fr_sign_${n.label}`, { color: 0xffffff, map: signTex(n.label, n.label, '#ffffff', n === BK ? '#8a4b1c' : '#7a1e1e', 'italic bold 96px Georgia, serif'), basic: true }),
            Math.min(5.5, n.x1 - n.x0 - 1), 1.0, (n.x0 + n.x1) / 2, y0 + H + 0.55, c.z1 + 1.47);
    }
    // ---- bakery: bread racks on the back wall, a pair of ovens, the decorating table, a speed rack of trays
    for (let k = 0; k < 4; k++) {
        const y = y0 + 0.5 + k * 0.45;
        kit.block(M.steel, BK.x0 + 3.0, y, BK.zb + 0.1, BK.x1 - 3.4, y + 0.03, BK.zb + 0.55);
        for (let x = BK.x0 + 3.2; x < BK.x1 - 3.6; x += 0.42) kit.box(M.bread, 0.34, 0.12, 0.16, x, y + 0.09, BK.zb + 0.32, { ry: (k % 2) * 0.1 });
    }
    kit.box(M.steel, 1.5, 1.8, 1.0, BK.ovens.x, y0 + 0.9, BK.ovens.z);
    kit.box(M.dark, 1.2, 0.5, 0.02, BK.ovens.x, y0 + 1.25, BK.ovens.z + 0.51);
    kit.box(M.dark, 1.2, 0.5, 0.02, BK.ovens.x, y0 + 0.6, BK.ovens.z + 0.51);
    kit.box(M.steel, 1.6, 0.05, 0.8, BK.deco.x, y0 + 0.9, BK.deco.z);
    for (const [dx, dz] of [[-0.7, -0.3], [0.7, -0.3], [-0.7, 0.3], [0.7, 0.3]]) kit.box(M.steel, 0.04, 0.9, 0.04, BK.deco.x + dx, y0 + 0.45, BK.deco.z + dz);
    kit.cyl(M.steel, 0.18, 0.2, 0.06, BK.deco.x - 0.3, y0 + 0.96, BK.deco.z, { seg: 14 });   // (the turntable)
    for (let k = 0; k < 7; k++) kit.box(M.steel, 0.5, 0.02, 0.7, BK.x1 - 0.8, y0 + 0.2 + k * 0.25, BK.zb + 2.4);
    // ---- deli: the slicer on the back counter, a wrapping station, the hot case's warm glow
    kit.block(M.steel, DL.x0 + 0.3, y0, DL.zb + 0.1, DL.x1 - 0.3, y0 + 0.92, DL.zb + 0.7);
    kit.box(M.steel, 0.5, 0.25, 0.4, DL.slicer.x, y0 + 1.05, DL.slicer.z);
    kit.box(M.dark, 0.7, 0.3, 0.6, DL.x0 + 1.4, y0 + 1.07, DL.zb + 0.4);    // (a scale and label printer)
    kit.box(M.wood, 1.0, 0.04, 0.5, DL.x0 + 3.0, y0 + 0.94, DL.zb + 0.4);    // (the wrapping board)
    kit.block(mat('fr_hot', { color: 0xffb25a, glow: 1.0 }), DL.hot.x0 + 0.1, y0 + 1.53, DL.counter.z0 + 0.1, DL.hot.x1 - 0.1, y0 + 1.55, DL.counter.z1 - 0.1);
}

export class Fresh {
    constructor(store) {
        this.s = store;
        this.closed = { bakery: false, deli: false };
        this.job = null;           // { nook, item: [id, name, price], what: 'box'|'slice'|'cake'|'hot', phase, t }
        this.convo = null;         // the custom cake's conversation: { step, data, wait, line }
        this.ui = null;
        this.targets = new THREE.Group();
        this.targets.name = 'walmart_fresh';
        this.hits = [];
        this._build(store.y0);
    }
    _m(c, glow = 0.35) { return new THREE.MeshLambertMaterial({ color: c, emissive: new THREE.Color(c), emissiveIntensity: glow }); }
    _target(mesh, t) { mesh.userData.t = t; this.targets.add(mesh); this.hits.push(mesh); }
    _build(y0) {
        const top = y0 + 1.02;
        // ---- the bakery case: a tray of each
        const bc = BK.counter, bw = (bc.x1 - bc.x0 - 0.4) / BAKERY_CASE.length;
        BAKERY_CASE.forEach((it, i) => {
            const x = bc.x0 + 0.2 + (i + 0.5) * bw, z = (bc.z0 + bc.z1) / 2, g = new THREE.Group();
            const tray = new THREE.Mesh(new THREE.BoxGeometry(bw - 0.08, 0.02, 0.5), this._m(0xd9d9d9));
            g.add(tray);
            const geo = it[0] === 'bake_bread' ? new THREE.CapsuleGeometry(0.035, 0.32, 4, 8).rotateZ(Math.PI / 2) : it[0] === 'bake_cookies' ? new THREE.CylinderGeometry(0.04, 0.04, 0.012, 10)
                : it[0] === 'bake_donuts' ? new THREE.TorusGeometry(0.035, 0.016, 6, 12).rotateX(Math.PI / 2) : new THREE.CylinderGeometry(0.035, 0.03, 0.05, 10);
            const mt = this._m(it[3], 0.45);
            for (let k = 0; k < (it[0] === 'bake_bread' ? 3 : 8); k++) {
                const m = new THREE.Mesh(geo, mt);
                if (it[0] === 'bake_bread') m.position.set(0, 0.04, -0.15 + k * 0.15);
                else m.position.set(((k % 4) - 1.5) * 0.08, 0.03, Math.floor(k / 4) * 0.12 - 0.06);
                g.add(m);
            }
            if (it[0] === 'bake_cupcakes') for (const m of g.children.slice(1)) { const ic = new THREE.Mesh(new THREE.SphereGeometry(0.033, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), this._m(0xffd6e8, 0.5)); ic.position.copy(m.position); ic.position.y += 0.025; g.add(ic); }
            g.position.set(x, top + 0.01, z);
            this.targets.add(g);
            const hit = new THREE.Mesh(new THREE.BoxGeometry(bw - 0.05, 0.25, 0.55), new THREE.MeshBasicMaterial({ visible: false }));
            hit.position.set(x, top + 0.12, z);
            this._target(hit, { nook: 'bakery', item: it, what: 'box', x });
        });
        // the display cake on a stand at the end of the counter
        const cake = new THREE.Group();
        const sponge = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.3), this._m(0xfffaf2, 0.5));
        const border = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.03, 0.32), this._m(0x6ec6f0, 0.5));
        border.position.y = 0.06;
        cake.add(sponge, border);
        for (const [x, c] of [[-0.12, 0xff5a7a], [0, 0xffd34a], [0.12, 0x7ad34a]]) { const r = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), this._m(c, 0.5)); r.position.set(x, 0.08, 0); cake.add(r); }
        cake.position.set(bc.x0 - 0.0 + 0.3, top + 0.62, bc.z1 + 0.05);
        const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.12, 0.55, 10), this._m(0xdddddd));
        stand.position.set(cake.position.x, top + 0.27, cake.position.z);
        this.targets.add(cake, stand);
        const ch = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.4), new THREE.MeshBasicMaterial({ visible: false }));
        ch.position.copy(cake.position);
        this._target(ch, { nook: 'bakery', item: CUSTOM_CAKE, what: 'cake', x: cake.position.x });
        // ---- the deli case: a log of each meat and cheese (cut face out), then the hot case
        const dc = DL.counter, dw = (DL.hot.x0 - dc.x0 - 0.2) / DELI_SLICED.length;
        DELI_SLICED.forEach((it, i) => {
            const x = dc.x0 + 0.15 + (i + 0.5) * dw, z = (dc.z0 + dc.z1) / 2;
            const cheese = /Cheese|Cheddar|Provolone/.test(it[1]);
            const log = new THREE.Mesh(cheese ? new THREE.BoxGeometry(0.11, 0.11, 0.32) : new THREE.CylinderGeometry(0.06, 0.06, 0.32, 14).rotateX(Math.PI / 2), this._m(it[3], 0.45));
            log.position.set(x, top + 0.07, z);
            this.targets.add(log);
            const hit = new THREE.Mesh(new THREE.BoxGeometry(dw - 0.03, 0.22, 0.5), new THREE.MeshBasicMaterial({ visible: false }));
            hit.position.set(x, top + 0.1, z);
            this._target(hit, { nook: 'deli', item: it, what: 'slice', x });
        });
        const hw = (DL.hot.x1 - DL.hot.x0) / DELI_HOT.length;
        DELI_HOT.forEach((it, i) => {
            const x = DL.hot.x0 + (i + 0.5) * hw, z = (dc.z0 + dc.z1) / 2, g = new THREE.Group();
            const mt = this._m(it[3], 0.5);
            for (let k = 0; k < (it[0] === 'deli_rotisserie' ? 2 : 9); k++) {
                const m = new THREE.Mesh(it[0] === 'deli_rotisserie' ? new THREE.SphereGeometry(0.08, 10, 8) : new THREE.DodecahedronGeometry(0.035), mt);
                if (it[0] === 'deli_rotisserie') { m.scale.set(1, 0.75, 1.25); m.position.set(0, 0.06, k * 0.2 - 0.1); } else m.position.set(((k % 3) - 1) * 0.08, 0.04 + Math.floor(k / 6) * 0.04, (Math.floor(k / 3) % 2) * 0.1 - 0.05);
                g.add(m);
            }
            g.position.set(x, top, z);
            this.targets.add(g);
            const hit = new THREE.Mesh(new THREE.BoxGeometry(hw - 0.04, 0.25, 0.5), new THREE.MeshBasicMaterial({ visible: false }));
            hit.position.set(x, top + 0.12, z);
            this._target(hit, { nook: 'deli', item: it, what: 'hot', x });
        });
        // the slicer's blade (it spins while it's slicing)
        this.blade = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.02, 20).rotateZ(Math.PI / 2), this._m(0xe0e4e6, 0.5));
        this.blade.position.set(DL.slicer.x + 0.26, y0 + 1.18, DL.slicer.z);
        this.targets.add(this.blade);
        // the custom cake being decorated (its top painted with your message), on the turntable then carried to you
        if (typeof document !== 'undefined') {
            this.cakeCv = document.createElement('canvas');
            this.cakeCv.width = 512; this.cakeCv.height = 362;
            this.cakeTex = new THREE.CanvasTexture(this.cakeCv);
            this.cakeTex.colorSpace = THREE.SRGBColorSpace;
        }
        this.cake = new THREE.Group();
        this.cakeSides = this._m(0xfbf8f1, 0.5);
        const cb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.3), this.cakeSides);
        cb.position.y = 0.05;
        const ct = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.cakeTex || null, color: this.cakeTex ? 0xffffff : 0xfbf8f1 }));
        ct.position.y = 0.101;
        this.cake.add(cb, ct);
        this.cake.visible = false;
        this.targets.add(this.cake);
        // what's being made: a white box / wrapped package / the cake, carried about
        this.parcel = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.22), this._m(0xf7f3ea, 0.5));
        this.parcel.visible = false;
        this.targets.add(this.parcel);
        this.closedSigns = {};
        for (const [k, n] of Object.entries(N)) {
            const m = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.5), mat('fr_closed', { color: 0xffffff, basic: true, map: signTex('closed', 'CLOSED', '#b71c1c', '#ffffff', 'bold 110px Arial, sans-serif') }));
            m.position.set((n.counter.x0 + n.counter.x1) / 2, y0 + 1.9, n.counter.z1 + 0.15);
            m.visible = false;
            this.targets.add(m);
            this.closedSigns[k] = m;
        }
        this.hover = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xffc220, depthTest: false }));
        this.hover.renderOrder = 999;
        this.hover.visible = false;
        this.targets.add(this.hover);
    }

    // ------------------------------------------------------------------------------------------- people
    clerk(kind) { const P = this.s.people; return P ? (P.list.find((p) => p.role === 'counter' && p.counter && p.counter.kind === kind && p.ped && !p.ped.isDead && p.ped.state === 'bar') || null) : null; }
    say(kind, line, fill) { const c = this.clerk(kind); if (c) this.s.say(c.ped, pick(line, fill), true, 5, true); }
    you(t) { if (this.s.hooks.speakYou) this.s.hooks.speakYou(t); }

    /** At one of the counters (the customer's side): 'bakery' | 'deli' | null. */
    at(x, z) {
        for (const [k, n] of Object.entries(N)) if (x > n.x0 && x < n.x1 && z > n.counter.z1 && z < n.counter.z1 + 3.5) return k;
        return null;
    }
    wantsClick(pos) { return !!this.at(pos.x, pos.z); }
    _pick(eye, dir) {
        _ray.set(eye, dir);
        _ray.far = 4;
        const h = _ray.intersectObjects(this.hits, false)[0];
        return h ? { t: h.object.userData.t, mesh: h.object } : null;
    }
    /** The prompt: what's under the crosshair and its price, or how the order's going. */
    prompt(pos, look) {
        const k = this.at(pos.x, pos.z);
        if (!k) return null;
        if (this.closed[k]) return { text: `The ${N[k].label} is closed`, act: null };
        if (this.convo && k === 'bakery') return { text: 'Ordering a custom cake (answer in the panel)', act: null };
        if (this.job && this.job.nook === k) return { text: { box: 'Boxing it up...', hot: 'Boxing it up...', slice: 'Slicing your order...', cake: 'Decorating your cake...' }[this.job.what], act: null };
        const h = look && this._pick(look.eye, look.dir);
        if (h && h.t.nook === k) { const it = h.t.item; return { text: `Click: ${it[1]}  $${it[2].toFixed(2)}${h.t.what === 'slice' ? '/lb' : ''}`, act: null }; }
        return { text: k === 'bakery' ? 'Point at something in the case, or the cake for a custom one' : 'Point at a meat or cheese (by the pound) or the hot case', act: null };
    }

    /** A click at a counter: order what you're pointing at. True if taken. */
    click(eye, dir) {
        const h = this._pick(eye, dir);
        if (!h) return false;
        const t = h.t;
        if (this.closed[t.nook]) return true;
        if (this.job || this.convo) { this.say(t.nook, 'busy'); return true; }
        const c = this.clerk(t.nook);
        if (!c) return true;
        const it = t.item;
        if (t.what === 'cake') { this._startConvo(t); return true; }
        this.job = { nook: t.nook, item: it, what: t.what, phase: 'fetch', t: 0, x: t.x, c };
        if (t.what === 'slice') { this.you(`Can I get a pound of ${it[1].toLowerCase()}?`); this.say('deli', 'slice', { item: it[1].toLowerCase() }); }
        else { this.you(`Can I get the ${it[1].replace(/ \(.*\)/, '').toLowerCase()}?`); this.say(t.nook, t.what === 'hot' ? 'hot' : 'bakeBox'); }
        return true;
    }

    // ------------------------------------------------------------------------------------------- the custom cake, talked through
    _startConvo(t) {
        this.convo = { step: 'size', data: { size: CAKE_SIZES[0][0], flavor: CAKE_FLAVORS[0], icing: CAKE_ICINGS[0][0], text: '' }, wait: 1.6, t, line: null };
        this.you('Hi, could I order a custom cake?');
        this._openUi();
        if (this.s.hooks.typing) this.s.hooks.typing(true);
    }
    /** The baker's next line, `wait` s after yours (one voice at a time). */
    _ask(step, wait) {
        const c = this.convo;
        c.step = step;
        c.wait = wait;
        c.line = null;
        this._renderUi();
    }
    _bakerSays(line, fill) { const c = this.convo, t = pick(line, fill); c.line = t; const k = this.clerk('bakery'); if (k) this.s.say(k.ped, t, true, 6, true); this._renderUi(); }
    _youSay(t) { this.you(t); return 0.9 + t.length * 0.055; }
    _stepConvo(dt, pl) {
        const c = this.convo;
        if (!c) return;
        // walked off, or the baker's gone: the order's off
        if (!pl || this.at(pl.x, pl.z) !== 'bakery' || this.closed.bakery || !this.clerk('bakery')) { this._endConvo(false); return; }
        if (c.wait > 0 && (c.wait -= dt) <= 0) {
            const lines = { size: 'cakeSize', flavor: 'cakeFlavor', icing: 'cakeIcing', text: 'cakeText', again: 'cakeAgain' };
            if (c.step === 'confirm') this._bakerSays(/fuck|shit|bitch|dick|cunt|ass\b|piss|cock/i.test(c.data.text) ? 'cakeRude' : 'cakeRead', { text: c.data.text });
            else this._bakerSays(lines[c.step]);
            if (c.step === 'text' || c.step === 'again') this._focusInput();
        }
    }
    /** An answer: a number key for a choice, Enter with the text typed. */
    _answer(i) {
        const c = this.convo;
        if (!c || c.wait > 0) return;
        if (c.step === 'size' && CAKE_SIZES[i]) { c.data.size = CAKE_SIZES[i][0]; this._ask('flavor', this._youSay(`A ${CAKE_SIZES[i][0].toLowerCase()}, please.`)); }
        else if (c.step === 'flavor' && CAKE_FLAVORS[i]) { c.data.flavor = CAKE_FLAVORS[i]; this._ask('icing', this._youSay(`${CAKE_FLAVORS[i]}.`)); }
        else if (c.step === 'icing' && CAKE_ICINGS[i]) { c.data.icing = CAKE_ICINGS[i][0]; this._ask('text', this._youSay(`${CAKE_ICINGS[i][0]} icing.`)); }
        else if (c.step === 'confirm' && i === 0) {
            const wait = this._youSay('Yes, that\'s perfect.');
            const size = CAKE_SIZES.find((q) => q[0] === c.data.size) || CAKE_SIZES[0];
            const item = [CUSTOM_CAKE[0], `${c.data.size} ${c.data.flavor} Cake: "${c.data.text}"`, size[1], 0xffffff];
            const t = c.t, data = Object.assign({}, c.data);
            this._endConvo(true);
            setTimeout(() => { const k = this.clerk('bakery'); if (k) this.s.say(k.ped, pick('cakeGo'), true, 5, true); }, wait * 1000);
            this.job = { nook: 'bakery', item, what: 'cake', phase: 'fetch', t: 0, x: t.x, c: this.clerk('bakery'), data };
        } else if (c.step === 'confirm' && i === 1) { this._ask('again', this._youSay('No, let me change it.')); }
    }
    _submitText(v) {
        const c = this.convo;
        const text = String(v || '').replace(/\s+/g, ' ').trim().slice(0, 48);
        if (!c || !text || (c.step !== 'text' && c.step !== 'again')) return;
        c.data.text = text;
        this._ask('confirm', this._youSay(`Can it say "${text}"?`));
    }
    _endConvo(ordered) {
        if (!this.convo) return;
        if (!ordered) { this.you('Actually, never mind.'); const k = this.clerk('bakery'); if (k) setTimeout(() => this.s.say(k.ped, pick('cakeCancel'), true, 4, true), 1200); }
        this.convo = null;
        this._closeUi();
        if (this.s.hooks.typing) this.s.hooks.typing(false);
    }
    _showCake(d) {
        if (this.cakeCv) { paintCake(this.cakeCv.getContext('2d'), this.cakeCv.width, this.cakeCv.height, d); this.cakeTex.needsUpdate = true; }
        const ic = CAKE_ICINGS.find((q) => q[0] === d.icing) || CAKE_ICINGS[0];
        this.cakeSides.color.set(ic[1]); this.cakeSides.emissive.set(ic[1]);
        this.cake.visible = true;
    }
    // ---- the order panel (the baker's question, your choices or a text box). Keys are taken off the game while it's open.
    _openUi() {
        if (typeof document === 'undefined') return;
        if (!this.ui) {
            const el = document.createElement('div');
            el.style.cssText = 'position:fixed;left:50%;bottom:110px;transform:translateX(-50%);width:420px;max-width:calc(100vw - 32px);z-index:70;background:rgba(255,248,236,0.97);'
                + 'color:#3b2412;border:3px solid #8a4b1c;border-radius:12px;padding:12px 14px;font:14px/1.45 "Segoe UI",Roboto,Arial,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,0.35)';
            el.innerHTML = '<div style="font:italic bold 18px Georgia,serif;color:#8a4b1c">Walmart Bakery: Custom Cake</div><div data-q style="margin:6px 0"></div><div data-o></div>'
                + '<input data-i maxlength="48" placeholder="Type what it should say, then Enter" style="display:none;width:100%;box-sizing:border-box;margin-top:6px;padding:7px 9px;font:16px \'Segoe UI\',Arial;border:2px solid #8a4b1c;border-radius:8px;background:#fff;color:#222">'
                + '<div data-s style="margin-top:8px;font-size:12px;opacity:0.75"></div><div style="margin-top:4px;font-size:11px;opacity:0.55">Esc: never mind · walk away: cancel</div>';
            document.body.appendChild(el);
            this.ui = { el, q: el.querySelector('[data-q]'), o: el.querySelector('[data-o]'), i: el.querySelector('[data-i]'), s: el.querySelector('[data-s]') };
            this._onKey = (e) => {
                if (!this.convo) return;
                e.stopPropagation();   // (the game doesn't see it; a typed character still goes into the box)
                if (e.type !== 'keydown') return;
                if (e.key === 'Escape') { e.preventDefault(); this._endConvo(false); return; }
                const c = this.convo;
                if (c.step === 'text' || c.step === 'again') { if (e.key === 'Enter') { e.preventDefault(); this._submitText(this.ui.i.value); } return; }
                e.preventDefault();
                if (/^[1-9]$/.test(e.key)) this._answer(parseInt(e.key, 10) - 1);
            };
        }
        window.addEventListener('keydown', this._onKey, true);
        window.addEventListener('keyup', this._onKey, true);
        this.ui.i.value = '';
        this.ui.el.style.display = 'block';
        this._renderUi();
    }
    _renderUi() {
        const c = this.convo, u = this.ui;
        if (!u || !c) return;
        u.q.textContent = c.line ? `Baker: “${c.line}”` : 'Baker: ...';
        const opts = c.wait > 0 ? [] : c.step === 'size' ? CAKE_SIZES.map((q) => `${q[0]} ($${q[1].toFixed(2)})`) : c.step === 'flavor' ? CAKE_FLAVORS
            : c.step === 'icing' ? CAKE_ICINGS.map((q) => q[0]) : c.step === 'confirm' ? ['Yes, that\'s it', 'No, let me change it'] : [];
        u.o.innerHTML = opts.map((o, i) => `<div style="padding:2px 0"><b style="display:inline-block;width:22px;color:#8a4b1c">${i + 1}.</b>${o}</div>`).join('');
        const typing = (c.step === 'text' || c.step === 'again') && c.wait <= 0;
        u.i.style.display = typing ? 'block' : 'none';
        const d = c.data;
        u.s.textContent = `${d.size} · ${d.flavor} · ${d.icing} icing${d.text ? ` · “${d.text}”` : ''}`;
    }
    _focusInput() { if (this.ui) { this.ui.i.style.display = 'block'; this.ui.i.value = this.convo && this.convo.step === 'again' ? this.convo.data.text : ''; setTimeout(() => this.ui && this.ui.i.focus(), 0); } }
    _closeUi() {
        if (!this.ui) return;
        window.removeEventListener('keydown', this._onKey, true);
        window.removeEventListener('keyup', this._onKey, true);
        this.ui.i.blur();
        this.ui.el.style.display = 'none';
    }

    _stepJob(dt) {
        const j = this.job;
        if (!j) return;
        const n = N[j.nook], c = j.c, y0 = this.s.y0;
        if (!c || !c.ped || c.ped.isDead) { this.job = null; this.parcel.visible = false; return; }
        j.t += dt;
        const home = (x, z, yaw) => { c.home.x = x; c.home.z = z; c.home.yaw = yaw; };
        const arrived = Math.hypot(c.ped.position.x - c.home.x, c.ped.position.z - c.home.z) < 0.12;
        if (j.phase === 'fetch') {
            // to the case for it
            home(Math.max(n.counter.x0 + 0.3, Math.min(n.counter.x1 - 0.3, j.x)), n.staffZ, 0);
            if (arrived && j.t > 0.4) { c.reachT = 0.9; j.phase = 'grab'; j.t = 0; }
        } else if (j.phase === 'grab') {
            if (j.t > 0.9) {
                j.phase = 'work'; j.t = 0;
                if (j.what === 'cake') this._showCake(j.data);
                else this.parcel.visible = true;
            }
        } else if (j.phase === 'work') {
            // slicing at the slicer, decorating at the table, or boxing it at the counter
            const spot = j.what === 'slice' ? [DL.slicer.x, DL.slicer.z + 0.75, Math.PI] : j.what === 'cake' ? [BK.deco.x, BK.deco.z + 0.75, Math.PI] : [c.ped.position.x, n.staffZ, 0];
            home(spot[0], spot[1], spot[2]);
            const need = j.what === 'slice' ? 5 : j.what === 'cake' ? 9 : 1.6;
            if (arrived && Math.random() < dt * 2.5) c.reachT = 0.9;
            if (j.what === 'slice' && arrived) this.blade.rotation.x += dt * 40;
            this.parcel.position.set(c.ped.position.x, y0 + 1.0, c.ped.position.z + (spot[2] === Math.PI ? -0.55 : 0.4));
            if (j.what === 'cake') { this.cake.position.set(BK.deco.x - 0.3, y0 + 0.99, BK.deco.z); this.cake.rotation.y = j.t * 0.6; }
            if (arrived && j.t > need) { j.phase = 'hand'; j.t = 0; }
            else if (!arrived) j.t = Math.min(j.t, 0.01);
        } else if (j.phase === 'hand') {
            // back to the counter and over it
            const sx = (n.counter.x0 + n.counter.x1) / 2;
            home(sx, n.staffZ, 0);
            this.parcel.position.set(c.ped.position.x, y0 + 1.15, c.ped.position.z + 0.45);
            if (j.what === 'cake') { this.cake.position.set(c.ped.position.x, y0 + 1.05, c.ped.position.z + 0.45); this.cake.rotation.y = 0; }
            if (arrived && j.t > 0.3) { c.reachT = 0.9; this._deliver(); }
        }
    }
    _deliver() {
        const j = this.job, it = j.item, w = this.s.hooks.wallet;
        this.job = null;
        this.parcel.visible = false;
        this.cake.visible = false;
        if (w && w.balance < it[2]) { this.say(j.nook, 'declined'); if (this.s._sound) this.s._sound('declined'); return; }
        if (w) w.charge(it[2], `Walmart ${N[j.nook].label}`);
        const left = j.what === 'cake' && this.s.hooks.giveCake ? this.s.hooks.giveCake(j.data) : this.s.hooks.give ? this.s.hooks.give([it[0]]) : 0;
        this.say(j.nook, j.what === 'slice' ? 'sliceDone' : j.what === 'cake' ? 'cakeDone' : j.what === 'hot' ? 'hot' : 'bakeBox');
        if (this.s._sound) this.s._sound('scan');
        if (this.s.hooks.toast) this.s.hooks.toast(`${N[j.nook].label}: ${it[1]}, $${it[2].toFixed(2)}${left ? ' (no room for it!)' : ''}`, 3000);
    }

    update(dt, ctx) {
        const pl = ctx && ctx.player;
        if (this.s.people && this.s.people.active) {
            for (const k of Object.keys(N)) {
                if (this.closed[k]) continue;
                const P = this.s.people.list.filter((p) => p.role === 'counter' && p.counter && p.counter.kind === k);
                if (P.some((p) => p.ped && (p.ped.isDead || (p.ped.maxHp && p.ped.hp < p.ped.maxHp) || (p.ped.state !== 'bar' && p.ped.state !== 'talking')))) {
                    this.closed[k] = true;
                    this.closedSigns[k].visible = true;
                    if (this.job && this.job.nook === k) { this.job = null; this.parcel.visible = false; }
                    if (this.s.hooks.toast) this.s.hooks.toast(`The ${N[k].label} is closed. (You hurt the staff.)`, 3000);
                }
            }
        }
        this._stepConvo(dt, pl);
        this._stepJob(dt);
        const look = ctx && ctx.look;
        const h = look && pl && this.at(pl.x, pl.z) ? this._pick(look.eye, look.dir) : null;
        if (h) {
            const b = new THREE.Box3().setFromObject(h.mesh), v = new THREE.Vector3();
            b.getCenter(this.hover.position); b.getSize(v);
            this.hover.scale.set(v.x + 0.02, v.y + 0.02, v.z + 0.02);
            this.hover.visible = true;
        } else this.hover.visible = false;
    }
}
