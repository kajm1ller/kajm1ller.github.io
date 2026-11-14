/**
 * Walmart's Customer Service desk, Vision Center and Pharmacy (walmartLayout.js SERVICE_NOOKS: nooks along the front wall).
 *
 *   Customer Service: a desk with returns shelves behind it and a roped line in front. Shoppers wait in it and are served one at
 *     a time; you join at the back and wait your turn. At the desk E returns every Walmart item you're carrying (refunded to your
 *     wallet), or, with nothing to return, you complain and they tell you about their day.
 *   Vision Center: a wall of frames, the optician's desk and an exam room with the chair and a 20-foot eye chart. E at the desk
 *     books an exam; sit in the chair (E), point at the lowest line you can read, then "which is better, one... or two?" (the
 *     view blurs one way, then the other: left click one, right click two) three times; you get a prescription and go pick
 *     frames off the wall (point and click); E at the desk orders them (exam + lenses + frames) and you get the glasses.
 *   Pharmacy: Drop Off, Pick Up and Consultation windows in a long counter, shelving of bottles behind, pharmacists in white
 *     coats, a waiting bench and a blood pressure kiosk. E at Drop Off hands in a prescription; a pharmacist goes back to the
 *     shelves and fills it (you can watch); when it's called, E at Pick Up pays the copay and you get the bottle. Consultation:
 *     a question. The kiosk takes your blood pressure.
 * Hurt or kill one of a station's staff and it's closed for good (a CLOSED sign). Local only.
 */
import * as THREE from 'three';
import { mat, canvasTex } from '../barKit.js';
import { registerItem } from '../items.js';
import { SERVICE_NOOKS as N } from './walmartLayout.js';
import { PRODUCT_BY_ID } from './walmartCatalog.js';
import { PRESCRIPTIONS } from './pharmacyRx.js';

const SV = N.service, VI = N.vision, RX = N.pharmacy;

// ---- frames on the Vision Center's wall (the glasses are a goods item)
export const FRAMES = [
    ['Classic Black Rectangle', 0x16171a, 9.88], ['Tortoise Round', 0x6b3e1f, 19.88], ['Clear Crystal', 0xd8e6ea, 29.88], ['Gold Aviator', 0xc9a24a, 38.0],
    ['Navy Square', 0x1e3a6e, 19.88], ['Red Cat-Eye', 0xb3202a, 29.88], ['Silver Wire', 0xb8bcbf, 48.0], ['Ray-Ban Wayfarer', 0x0f0f10, 148.0],
    ['Pink Oversized', 0xe58bb4, 19.88], ['Green Browline', 0x3d6b3a, 38.0], ['Matte Gray Sport', 0x55595e, 29.88], ['Rimless', 0xe6e6e6, 68.0],
];
export const EXAM = 75, LENSES = 39;
registerItem({ id: 'wm_glasses', name: 'Prescription Glasses', kind: 'goods', type: 'goods', stackable: true, maxStack: 5, hotbar: false, droppable: true,
    desc: 'From the Walmart Vision Center. Made to your prescription.', iconColor: 0x16171a,
    drawIcon: (g, w, h) => { g.strokeStyle = '#1a1a1a'; g.lineWidth = Math.max(2, w * 0.06); for (const s of [-1, 1]) { g.beginPath(); g.ellipse(w / 2 + s * w * 0.2, h / 2, w * 0.16, h * 0.12, 0, 0, 7); g.stroke(); } g.beginPath(); g.moveTo(w * 0.46, h / 2); g.lineTo(w * 0.54, h / 2); g.stroke(); } });

const LINES = {
    svNext: ['Next in line!', 'I can help whoever\'s next.', 'Next. ...Next!'],
    svHi: ['What do you need.', 'How can I help you today?', 'Return or complaint?'],
    svReturn: ['Fine. {n} items, ${total} back on your card.', 'You opened this, didn\'t you. Whatever. ${total}.', 'No receipt? ...I don\'t care. ${total}.'],
    svComplain: ['Sir, I just work here.', 'I\'ll pass that along to someone who cares.', 'You want a manager? We have one. Somewhere.', 'Mm-hm. Mm-hm. Okay. Anything else?'],
    viHi: ['Eye exam\'s seventy-five. Go have a seat in the exam room.', 'We\'ve got an opening right now. Exam room\'s on your right.'],
    viChart: ['Read me the lowest line you can.', 'Cover nothing, just read the smallest line you can see.'],
    viGood: ['That\'s twenty-twenty. Show-off.', 'Really? Huh. Okay.'],
    viBad: ['Okay... you\'re gonna want glasses.', 'Yeah, we can fix that.'],
    viOne: ['Which is better: one...', 'One...'],
    viTwo: ['...or two?', '...or two.'],
    viDone: ['Okay, that\'s your prescription. Go pick out some frames.', 'All done. Frames are on the wall.'],
    viPick: ['Good choice.', 'Those are nice.', 'People get those a lot.'],
    viPaid: ['They\'re normally seven to ten days. I made them now. Don\'t tell anyone.', 'Here you go. Try not to sit on them.'],
    rxDrop: ['Name and date of birth? ...Okay, give me a few minutes.', 'It\'ll be about fifteen minutes. Or, like, a minute.'],
    rxReady: ['Kaj? Prescription for Kaj, at pick up.', 'Kaj, your prescription is ready.'],
    rxPaid: ['Copay is ${price}. Take it with food.', 'Here you go. Don\'t operate heavy machinery.'],
    rxWait: ['Still filling it.', 'Almost done. Please wait over there.'],
    rxConsult: ['Don\'t take it with alcohol. I mean it.', 'If it\'s been more than four hours, see a doctor.', 'Take it with water, not energy drinks.', 'No, you can\'t double up.', 'It\'s fine. Probably.'],
    closed: ['We\'re closed.'],
    declined: ['Your card was declined.', 'Card\'s not going through.'],
};
const pick = (k, fill = {}) => { const l = LINES[k]; let s = l[Math.floor(Math.random() * l.length)]; for (const [a, b] of Object.entries(fill)) s = s.replace(`{${a}}`, b); return s; };
const near = (p, q, r) => Math.hypot(p.x - q.x, p.z - q.z) < r;
const _ray = new THREE.Raycaster();

// ---------------------------------------------------------------------------------------------------------------------
// The nooks, modelled (static: merged into the store's interior by its Kit)
// ---------------------------------------------------------------------------------------------------------------------
function signTex(name, text, bg = '#0071ce', fg = '#ffffff', w = 768, h = 160) {
    return canvasTex(`svc_${name}`, w, h, (g) => {
        g.fillStyle = bg; g.fillRect(0, 0, w, h);
        g.fillStyle = fg; g.font = `bold ${Math.round(h * 0.52)}px "Segoe UI", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(text, w / 2, h / 2 + 2);
    }, { repeat: false });
}
const signMat = (name, text, bg, fg, w, h) => mat(`svc_sign_${name}`, { color: 0xffffff, map: signTex(name, text, bg, fg, w, h), basic: true });

export function buildServices(kit, y0) {
    const M = {
        body: mat('svc_body', { color: 0x2c5f9e, glow: 0.45, rough: 0.7 }), top: mat('svc_top', { color: 0xe9e7e1, glow: 0.5, rough: 0.4 }),
        wall: mat('svc_wall', { color: 0xdedcd6, glow: 0.45, rough: 0.9 }), blue: mat('svc_blue', { color: 0x0071ce, glow: 0.55, rough: 0.8 }),
        shelf: mat('svc_shelf', { color: 0x9aa0a4, glow: 0.4, metal: 0.5, rough: 0.5 }), dark: mat('svc_dark', { color: 0x222426, glow: 0.35, rough: 0.6 }),
        glass: mat('svc_glass', { color: 0xbfd6dc, glow: 0.1, rough: 0.05, transparent: true, opacity: 0.25 }), chrome: mat('svc_chrome', { color: 0xc9cdd0, glow: 0.4, metal: 0.8, rough: 0.25 }),
        rope: mat('svc_rope', { color: 0x0b3d91, glow: 0.4, rough: 0.6 }), white: mat('svc_white', { color: 0xf6f6f2, glow: 0.5, rough: 0.6 }),
        seat: mat('svc_seat', { color: 0x30455f, glow: 0.4, rough: 0.7 }), wood: mat('svc_wood', { color: 0xb08b5a, glow: 0.45, rough: 0.7 }),
        amber: mat('svc_amber', { color: 0xd9822b, glow: 0.5, rough: 0.4 }), cap: mat('svc_cap', { color: 0xf2f2f2, glow: 0.5, rough: 0.5 }),
        box: mat('svc_box', { color: 0xc9a77a, glow: 0.45, rough: 0.9 }), bag: mat('svc_bag', { color: 0xf1ede2, glow: 0.5, rough: 0.9 }),
    };
    const H = 3.2;
    const walls = (n) => { for (const s of n.solids) if (!s.rope && (s.x1 - s.x0 < 0.2 || s.z1 - s.z0 < 0.2)) kit.block(M.wall, s.x0, y0, s.z0, s.x1, y0 + H, s.z1); };
    const counter = (c, body = M.body) => {
        kit.block(body, c.x0, y0, c.z0, c.x1, y0 + 1.0, c.z1);
        kit.block(M.top, c.x0 - 0.05, y0 + 1.0, c.z0 - 0.08, c.x1 + 0.05, y0 + 1.05, c.z1 + 0.12);
    };
    const header = (n, mt, w) => {
        // a blue band across the nook's top, the name on it facing the store
        const zf = n.counter.z1 + 0.5;
        kit.block(M.blue, n.x0, y0 + H, n.zb + 0.05, n.x1, y0 + H + 1.0, n.zb + 0.2);
        kit.block(M.blue, n.x0, y0 + H - 0.05, zf, n.x1, y0 + H + 0.9, zf + 0.15);
        kit.plane(mt, Math.min(w, n.x1 - n.x0 - 0.6), 0.8, (n.x0 + n.x1) / 2, y0 + H + 0.42, zf + 0.17);
    };

    // ---- Customer Service
    walls(SV);
    counter(SV.counter);
    header(SV, signMat('cs', 'Customer Service'), 8);
    kit.plane(signMat('cs_money', 'Money Center', '#ffc220', '#1a1a1a', 512, 128), 2.2, 0.55, SV.x0 + 2, y0 + 2.6, 1637.8);
    kit.plane(signMat('cs_ret', 'Returns', '#ffffff', '#0071ce', 512, 128), 2.0, 0.5, SV.x1 - 2.2, y0 + 2.6, 1637.8);
    // returns shelving behind the desk, piled with returned stuff
    for (let k = 0; k < 3; k++) kit.block(M.shelf, SV.counter.x0, y0 + 0.4 + k * 0.6, 1637.15, SV.counter.x1, y0 + 0.44 + k * 0.6, 1637.75);
    for (let i = 0; i < 22; i++) {
        const x = SV.counter.x0 + 0.3 + (i * 0.53) % (SV.counter.x1 - SV.counter.x0 - 0.6), k = i % 3, s = 0.2 + ((i * 37) % 5) * 0.06;
        kit.box(i % 4 === 0 ? M.bag : M.box, s * 1.3, s, s, x, y0 + 0.44 + k * 0.6 + s / 2, 1637.45);
    }
    // registers and screens on the desk, the card readers on your side
    for (const x of [SV.counter.x0 + 2.2, SV.serve.x, SV.counter.x1 - 2.2]) {
        kit.box(M.dark, 0.36, 0.12, 0.32, x, y0 + 1.11, SV.counter.z0 + 0.25);
        kit.box(M.dark, 0.34, 0.24, 0.03, x, y0 + 1.33, SV.counter.z0 + 0.15, { rx: 0.25 });
        kit.box(M.dark, 0.09, 0.14, 0.07, x + 0.3, y0 + 1.12, SV.counter.z1 - 0.08, { rx: -0.4 });
    }
    // the line: chrome posts with blue belts between them
    const Q = SV.queue;
    for (const z of Q.ropes) {
        for (let x = Q.rx0; x <= Q.rx1 + 0.01; x += (Q.rx1 - Q.rx0) / 6) {
            kit.cyl(M.chrome, 0.03, 0.03, 0.95, x, y0 + 0.48, z, { seg: 8 });
            kit.cyl(M.dark, 0.17, 0.17, 0.03, x, y0 + 0.015, z, { seg: 12 });
        }
        kit.block(M.rope, Q.rx0, y0 + 0.86, z - 0.012, Q.rx1, y0 + 0.92, z + 0.012);
    }
    kit.plane(signMat('cs_line', 'Please wait here', '#ffffff', '#0071ce', 512, 128), 0.8, 0.2, Q.rx1 + 0.1, y0 + 1.1, (Q.ropes[0] + Q.ropes[1]) / 2, { ry: Math.PI / 2 });

    // ---- Vision Center
    walls(VI);
    counter(VI.counter, M.white);
    header(VI, signMat('vc', 'Vision Center'), 7);
    // the frame wall: pale panels with rows of little shelves (the frames are the targets, below)
    kit.block(M.white, VI.x0 + 0.2, y0 + 0.8, 1637.15, VI.x0 + 7.4, y0 + 2.4, 1637.25);
    for (let r = 0; r < 4; r++) kit.block(M.chrome, VI.x0 + 0.3, y0 + 0.95 + r * 0.38, 1637.25, VI.x0 + 7.3, y0 + 0.97 + r * 0.38, 1637.42);
    kit.block(M.white, VI.x0 + 0.3, y0, 1639.4, VI.x0 + 1.5, y0 + 1.0, 1640.4);   // a display table of frames
    for (let i = 0; i < 6; i++) kit.box(M.dark, 0.14, 0.03, 0.05, VI.x0 + 0.5 + (i % 3) * 0.4, y0 + 1.02, 1639.7 + Math.floor(i / 3) * 0.4);
    for (const x of [VI.counter.x0 + 0.6, VI.counter.x1 - 0.6]) { kit.cyl(M.seat, 0.22, 0.22, 0.06, x, y0 + 0.5, VI.serve.z + 0.1, { seg: 12 }); kit.cyl(M.chrome, 0.03, 0.03, 0.5, x, y0 + 0.25, VI.serve.z + 0.1, { seg: 6 }); }
    kit.plane(signMat('vc_exam', 'Eye Exams', '#ffffff', '#0071ce', 512, 128), 1.4, 0.35, -1980.7, y0 + 2.3, 1645.7);
    // the exam room: the chair (and the phoropter on its arm), a stool, the chart at the far end (the target, below)
    const C = VI.chair;
    kit.box(M.seat, 0.6, 0.12, 0.6, C.x, y0 + 0.55, C.z);
    kit.box(M.seat, 0.6, 0.8, 0.12, C.x, y0 + 1.0, C.z + 0.32);
    kit.cyl(M.chrome, 0.07, 0.12, 0.5, C.x, y0 + 0.25, C.z, { seg: 8 });
    for (const s of [-1, 1]) kit.box(M.seat, 0.1, 0.08, 0.5, C.x + s * 0.34, y0 + 0.78, C.z);
    kit.cyl(M.chrome, 0.03, 0.03, 1.6, C.x + 0.55, y0 + 0.8, C.z + 0.1, { seg: 6 });
    kit.box(M.chrome, 0.6, 0.04, 0.04, C.x + 0.25, y0 + 1.6, C.z + 0.1);
    kit.box(M.dark, 0.36, 0.14, 0.08, C.x, y0 + 1.42, C.z - 0.35);   // (the phoropter, pulled away)
    kit.cyl(M.seat, 0.2, 0.2, 0.06, VI.doc.x - 0.3, y0 + 0.55, VI.doc.z - 0.6, { seg: 12 });
    kit.block(M.dark, VI.chart.x - 0.55, y0 + 1.0, 1637.15, VI.chart.x + 0.55, y0 + 2.5, 1637.2);

    // ---- Pharmacy
    walls(RX);
    counter(RX.counter);
    header(RX, signMat('rx', 'Pharmacy'), 6);
    // the windows: glass between them over the counter, each with its sign
    const winX = [RX.drop.x, RX.pick.x, RX.consult.x];
    for (let x = RX.counter.x0; x <= RX.counter.x1 + 0.01; x += 0.5) {
        if (winX.some((w) => Math.abs(w - x) < 0.8)) continue;
        kit.block(M.glass, x, y0 + 1.05, RX.counter.z0 + 0.3, Math.min(x + 0.5, RX.counter.x1), y0 + 2.4, RX.counter.z0 + 0.34);
    }
    [['Drop Off', RX.drop.x], ['Pick Up', RX.pick.x], ['Consultation', RX.consult.x]].forEach(([t, x], i) => {
        kit.box(M.dark, 1.3, 0.34, 0.06, x, y0 + 2.55, RX.counter.z1 + 0.05);
        kit.plane(signMat(`rx_w${i}`, t, '#1f2a36', '#ffffff', 512, 128), 1.24, 0.3, x, y0 + 2.55, RX.counter.z1 + 0.085);
        kit.box(M.dark, 0.09, 0.14, 0.07, x + 0.45, y0 + 1.12, RX.counter.z1 - 0.08, { rx: -0.4 });
    });
    // shelving behind: two runs of bins full of bottles
    const [x0, x1] = RX.shelfX;
    for (const z of RX.shelves) {
        kit.block(M.shelf, x0, y0, z - 0.25, x1, y0 + 2.1, z - 0.2);
        for (let k = 0; k < 5; k++) {
            const y = y0 + 0.3 + k * 0.4;
            kit.block(M.shelf, x0, y, z - 0.25, x1, y + 0.02, z + 0.25);
            for (let x = x0 + 0.1; x < x1 - 0.1; x += 0.13) {
                const h = 0.09 + ((Math.round(x * 31) + k) % 3) * 0.025;
                for (const dz of [-0.13, 0.13]) kit.cyl(M.amber, 0.03, 0.03, h, x, y + 0.02 + h / 2, z + dz, { seg: 6 });
            }
        }
    }
    // the waiting bench against the side wall, the blood pressure kiosk
    for (let i = 0; i < 4; i++) {
        const x = -1931.4 + i * 1.1, z = RX.zb + 0.6;
        kit.box(M.seat, 0.8, 0.08, 0.5, x, y0 + 0.45, z);
        kit.box(M.seat, 0.8, 0.5, 0.08, x, y0 + 0.75, z - 0.3);
        kit.box(M.chrome, 0.05, 0.45, 0.05, x, y0 + 0.22, z);
    }
    kit.box(M.white, 0.55, 1.1, 0.55, RX.bp.x, y0 + 0.55, RX.bp.z);
    kit.box(M.dark, 0.4, 0.3, 0.04, RX.bp.x, y0 + 1.25, RX.bp.z - 0.2, { rx: -0.3 });
    kit.box(M.seat, 0.5, 0.08, 0.5, RX.bp.x, y0 + 0.5, RX.bp.z + 0.6);
    kit.plane(signMat('rx_bp', 'Blood Pressure', '#ffffff', '#c62828', 512, 128), 0.5, 0.13, RX.bp.x, y0 + 1.0, RX.bp.z + 0.28);
}

// ---------------------------------------------------------------------------------------------------------------------
// The eye chart: 8 lines, each smaller (the line under the crosshair is what you can read)
// ---------------------------------------------------------------------------------------------------------------------
const CHART_LINES = ['E', 'F P', 'T O Z', 'L P E D', 'P E C F D', 'E D F C Z P', 'F E L O P Z D', 'D E F P O T E C'];
function chartTex() {
    return canvasTex('svc_chart', 256, 384, (g) => {
        g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 384);
        g.fillStyle = '#111111'; g.textAlign = 'center'; g.textBaseline = 'middle';
        CHART_LINES.forEach((l, i) => { g.font = `bold ${Math.round(70 * Math.pow(0.68, i)) + 6}px Arial, sans-serif`; g.fillText(l, 128, 30 + i * 44); });
    }, { repeat: false });
}

export class Services {
    constructor(store) {
        this.s = store;
        this.closed = { service: false, vision: false, pharmacy: false };
        this.queue = [];           // Customer Service's line: shoppers (WalmartPeople queuers) and 'you'
        this.serveT = 6;
        this.exam = null;          // { stage: 'seat' | 'chart' | 'better' | 'frames', round, t, lens, frame, rx }
        this.glassesRx = null;
        this.rx = null;            // { state: 'filling' | 'ready', id, t }
        this.targets = new THREE.Group();
        this.targets.name = 'walmart_services';
        this.hits = [];
        this.hud = null;
        this._build(store.y0);
    }
    _build(y0) {
        // the chart, the frames on the wall (each a target), the CLOSED signs, the bag on the Pick Up counter
        const chart = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.4), mat('svc_chartm', { color: 0xffffff, basic: true, map: chartTex() }));
        chart.position.set(VI.chart.x, y0 + 1.75, VI.chart.z + 0.01);
        chart.userData.t = { kind: 'chart' };
        this.targets.add(chart);
        this.hits.push(chart);
        const lens = mat('svc_lens', { color: 0xcfe3ea, glow: 0.2, transparent: true, opacity: 0.35, rough: 0.05 });
        FRAMES.forEach(([name, color, price], i) => {
            const g = new THREE.Group();
            const fm = new THREE.MeshLambertMaterial({ color, emissive: new THREE.Color(color), emissiveIntensity: 0.3 });
            for (const s of [-1, 1]) {
                const rim = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.007, 5, 14), fm);
                rim.scale.set(1.25, 1, 1);
                rim.position.x = s * 0.062;
                const pane = new THREE.Mesh(new THREE.CircleGeometry(0.045, 12), lens);
                pane.scale.set(1.25, 1, 1);
                pane.position.x = s * 0.062;
                g.add(rim, pane);
            }
            const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.008, 0.008), fm);
            g.add(bridge);
            const r = Math.floor(i / 3), c = i % 3;    // (four shelves, three on each)
            g.position.set(VI.x0 + 1.4 + c * 2.2, y0 + 1.03 + r * 0.38, 1637.36);
            this.targets.add(g);
            const hit = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.12), new THREE.MeshBasicMaterial({ visible: false }));
            hit.position.copy(g.position);
            hit.userData.t = { kind: 'frame', i, name, price };
            this.targets.add(hit);
            this.hits.push(hit);
        });
        this.closedSigns = {};
        for (const [k, n] of Object.entries(N)) {
            const m = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.55), mat('svc_closed', { color: 0xffffff, basic: true, map: signTex('closed', 'CLOSED', '#b71c1c', '#ffffff', 512, 160) }));
            const c = n.counter;
            m.position.set((c.x0 + c.x1) / 2, y0 + 1.6, c.z1 + 0.2);
            m.visible = false;
            this.targets.add(m);
            this.closedSigns[k] = m;
        }
        this.bag = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.3, 0.14), mat('svc_rxbag', { color: 0xf6f3ea, glow: 0.5, rough: 0.9 }));
        this.bag.position.set(RX.pick.x, y0 + 1.2, RX.counter.z0 + 0.4);
        this.bag.visible = false;
        this.targets.add(this.bag);
        this.hover = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xffc220, depthTest: false }));
        this.hover.renderOrder = 999;
        this.hover.visible = false;
        this.targets.add(this.hover);
    }

    // ------------------------------------------------------------------------------------------- people
    staff(kind) { const P = this.s.people; return P ? P.list.filter((p) => p.role === 'counter' && p.counter && p.counter.kind === kind) : []; }
    clerk(kind) { return this.staff(kind).find((p) => p.ped && !p.ped.isDead && p.ped.state === 'bar') || null; }
    say(kind, line, fill) {
        const c = this.clerk(kind), t = pick(line, fill);
        this.asked = t;
        if (c) this.s.say(c.ped, t, true, 5, true);
        return t;
    }
    you(t) { this.said = t; if (this.s.hooks.speakYou) this.s.hooks.speakYou(t); }
    close(kind) {
        if (this.closed[kind]) return;
        this.closed[kind] = true;
        this.closedSigns[kind].visible = true;
        if (kind === 'vision') this._endExam();
        if (kind === 'pharmacy') { this.rx = null; this.bag.visible = false; }
        if (kind === 'service') for (const q of this.queue.splice(0)) if (q !== 'you' && this.s.people) this.s.people.leaveQueue(q);
        if (this.s.hooks.toast) this.s.hooks.toast(`The ${N[kind].label} is closed. (You hurt the staff.)`, 3000);
    }

    // ------------------------------------------------------------------------------------------- where you are
    /** Inside one of the nooks' customer areas (for the HUD and the clicks). */
    areaAt(x, z) {
        for (const [k, n] of Object.entries(N)) if (x > n.x0 && x < n.x1 && z > n.counter.z0 - 0.6 && z < n.counter.z1 + 6) return k;
        return null;
    }
    wantsClick(pos) { return !!this.exam && (this.exam.stage === 'chart' || this.exam.stage === 'better' || this.exam.stage === 'frames') && this.areaAt(pos.x, pos.z) === 'vision'; }

    /** What E does here: { text, act: 'svc', what } or null (a closed station says so with act null). */
    prompt(pos) {
        const area = this.areaAt(pos.x, pos.z);
        if (!area) return null;
        if (this.closed[area]) return near(pos, N[area].serve || N[area].drop, 2.5) ? { text: `${N[area].label} is closed`, act: null } : null;
        if (area === 'service') {
            const i = this.queue.indexOf('you');
            if (i > 0) return { text: `Waiting in line (${i} ahead of you)`, act: null };
            if (near(pos, SV.serve, 1.1)) {
                if (i < 0 && this.queue.length) return { text: 'There\'s a line: wait at the back of it', act: null };
                const ret = this._returnables();
                return ret.n ? { text: `Return ${ret.n} Walmart item${ret.n === 1 ? '' : 's'} (+$${ret.total.toFixed(2)})`, act: 'svc', what: 'return' } : { text: 'Complain', act: 'svc', what: 'complain' };
            }
            return null;
        }
        if (area === 'vision') {
            const e = this.exam;
            if (e && e.stage === 'seat' && near(pos, VI.chair, 0.9)) return { text: 'Sit in the exam chair', act: 'svc', what: 'sit' };
            if (e && (e.stage === 'chart' || e.stage === 'better')) return { text: e.stage === 'chart' ? 'Point at the lowest line you can read, click' : 'Left click: one · right click: two', act: null };
            if (near(pos, VI.serve, 1.2)) {
                if (!e) return { text: `Get an eye exam ($${EXAM})`, act: 'svc', what: 'exam' };
                if (e.stage === 'frames') return e.frame != null ? { text: `Order the ${FRAMES[e.frame][0]} ($${(EXAM + LENSES + FRAMES[e.frame][2]).toFixed(2)})`, act: 'svc', what: 'order' } : { text: 'Pick frames off the wall (point, click)', act: null };
            }
            return null;
        }
        // pharmacy
        if (near(pos, RX.drop, 1.0)) return this.rx ? { text: this.rx.state === 'filling' ? `Being filled (${Math.ceil(this.rx.t)} s)` : 'It\'s ready at Pick Up', act: null } : { text: 'Drop off a prescription', act: 'svc', what: 'drop' };
        if (near(pos, RX.pick, 1.0)) {
            if (this.rx && this.rx.state === 'ready') { const r = PRESCRIPTIONS.find((q) => q[0] === this.rx.id); return { text: `Pick up your ${r[1]} ($${r[2].toFixed(2)})`, act: 'svc', what: 'pick' }; }
            return this.rx ? { text: 'Not ready yet', act: 'svc', what: 'wait' } : null;
        }
        if (near(pos, RX.consult, 1.0)) return { text: 'Ask the pharmacist a question', act: 'svc', what: 'consult' };
        if (near(pos, RX.bp, 1.2)) return { text: 'Check your blood pressure', act: 'svc', what: 'bp' };
        return null;
    }

    interact(pr) {
        const w = pr.what, H = this.s.hooks;
        if (w === 'return') {
            const ret = this._returnables();
            for (const [id, n] of ret.items) H.takeItem(id, n);
            if (H.wallet) H.wallet.add(ret.total, 'Walmart return');
            this.you('I need to return these.');
            this.say('service', 'svReturn', { n: ret.n, total: ret.total.toFixed(2) });
            this._served();
        } else if (w === 'complain') { this.you(['This store is a disaster.', 'Nobody helped me find anything.', 'I want to speak to a manager.'][Math.floor(Math.random() * 3)]); this.say('service', 'svComplain'); this._served(); }
        else if (w === 'exam') { this.you('Can I get an eye exam?'); this.exam = { stage: 'seat', round: 0, t: 0, right: 0 }; this.say('vision', 'viHi'); }
        else if (w === 'sit') { this.exam.stage = 'chart'; this.say('vision', 'viChart'); }
        else if (w === 'order') this._orderGlasses();
        else if (w === 'drop') {
            const r = PRESCRIPTIONS[Math.floor(Math.random() * PRESCRIPTIONS.length)];
            this.rx = { state: 'filling', id: r[0], t: 18 + Math.random() * 10, reach: 0 };
            this.you(`Dropping off a prescription. ${r[1]}.`);
            this.say('pharmacy', 'rxDrop');
        } else if (w === 'pick') this._pickUp();
        else if (w === 'wait') this.say('pharmacy', 'rxWait');
        else if (w === 'consult') { this.you(['Can I take this with a beer?', 'What if I take two?', 'Is it normal that it tastes like that?'][Math.floor(Math.random() * 3)]); this.say('pharmacy', 'rxConsult'); }
        else if (w === 'bp') {
            const hp = H.health ? H.health() : 100, k = (100 - hp) / 100;
            const sys = Math.round(112 + Math.random() * 22 + k * 30), dia = Math.round(70 + Math.random() * 14 + k * 15), pulse = Math.round(64 + Math.random() * 24 + k * 30);
            if (this.s._sound) this.s._sound('beep');
            if (H.toast) H.toast(`Blood pressure: ${sys}/${dia} · pulse ${pulse}${sys >= 140 ? ' (HIGH: see a doctor)' : sys >= 130 ? ' (elevated)' : ' (normal)'}`, 4000);
        }
        return true;
    }

    // ------------------------------------------------------------------------------------------- Customer Service
    _returnables() {
        const H = this.s.hooks, items = [];
        let n = 0, total = 0;
        for (const [id, c] of (H.inventoryCounts ? H.inventoryCounts() : [])) {
            const p = PRODUCT_BY_ID.get(id);
            if (!p || !c || p.food) continue;   // (food's eaten into: not returnable)
            items.push([id, c]);
            n += c;
            total += p.price * c;
        }
        return { items, n, total: Math.round(total * 100) / 100 };
    }
    _served() { const i = this.queue.indexOf('you'); if (i >= 0) this.queue.splice(i, 1); }
    _queueSpot(i) { const Q = SV.queue; return i === 0 ? { x: SV.serve.x, z: SV.serve.z } : { x: Q.x0 + (i - 1) * Q.step, z: Q.z }; }
    _stepQueue(dt, pl) {
        const P = this.s.people;
        if (!P || !P.active || this.closed.service) return;
        // shoppers come and stand in line (up to four), the one at the front is served, and the rest move up
        this.queue = this.queue.filter((q) => q === 'you' || (q.ped && !q.ped.isDead && q.role === 'queue' && P.list.includes(q)));
        const npcs = this.queue.filter((q) => q !== 'you').length;
        this._spawnT = (this._spawnT || 0) - dt;
        if (this._spawnT <= 0 && npcs < 4 && this.queue.length < SV.queue.n) {
            this._spawnT = 10 + Math.random() * 18;
            const spot = this._queueSpot(this.queue.length);
            const q = P.queuer(SV.queue.rx1 + 1.2, SV.queue.z, -Math.PI / 2);   // (in at the open end of the ropes)
            q.home = { x: spot.x, z: spot.z, yaw: -Math.PI / 2 };
            this.queue.push(q);
        }
        // you're in line when you're standing between the ropes (or at the desk with nobody ahead)
        const inLine = pl && pl.x > SV.queue.rx0 - 0.5 && pl.x < SV.queue.rx1 + 1.4 && pl.z > SV.queue.ropes[0] && pl.z < SV.queue.ropes[1];
        const atDesk = pl && near(pl, SV.serve, 1.2);
        const mine = this.queue.indexOf('you');
        if (mine < 0 && inLine) this.queue.push('you');
        if (mine >= 0 && !inLine && !atDesk) this.queue.splice(mine, 1);
        if (mine < 0 && atDesk && !this.queue.length) this.queue.push('you');
        // the front: served after a while (you: until you're done at the desk)
        const front = this.queue[0];
        if (front && front !== 'you' && near(front.ped.position, SV.serve, 0.4)) {
            if ((this.serveT -= dt) <= 0) {
                this.serveT = 7 + Math.random() * 8;
                this.queue.shift();
                P.leaveQueue(front);
                if (this.queue.length) this.say('service', 'svNext');
            } else if (Math.random() < dt * 0.15) { const c = this.clerk('service'); if (c) c.reachT = 0.9; }
        }
        this.queue.forEach((q, i) => { if (q !== 'you') { const s = this._queueSpot(i); q.home.x = s.x; q.home.z = s.z; q.home.yaw = i === 0 ? Math.PI : -Math.PI / 2; } });
    }

    // ------------------------------------------------------------------------------------------- the Vision Center
    _endExam() { this.exam = null; if (this.s.hooks.blur) this.s.hooks.blur(0); }
    _orderGlasses() {
        const e = this.exam, f = FRAMES[e.frame], total = EXAM + LENSES + f[2], w = this.s.hooks.wallet;
        if (w && w.balance < total) { this.say('vision', 'declined'); if (this.s._sound) this.s._sound('declined'); return; }
        if (w) w.charge(total, 'Walmart Vision Center');
        const left = this.s.hooks.give ? this.s.hooks.give(['wm_glasses']) : 0;
        this.glassesRx = e.rx;
        this.you('I\'ll take these.');
        this.say('vision', 'viPaid');
        if (this.s.hooks.toast) this.s.hooks.toast(`Vision Center: eye exam $${EXAM}, lenses $${LENSES}, ${f[0]} $${f[2].toFixed(2)}. Total $${total.toFixed(2)}. Rx ${e.rx}${left ? ' (no room for them!)' : ''}`, 6000);
        this._endExam();
    }
    _stepExam(dt, pl) {
        const e = this.exam;
        if (!e) return;
        // walked off: the exam's over
        if (pl && this.areaAt(pl.x, pl.z) !== 'vision' && !(pl.x > VI.x0 - 1 && pl.x < VI.x1 + 1 && pl.z > 1637 && pl.z < 1649)) { this._endExam(); return; }
        if ((e.stage === 'chart' || e.stage === 'better') && pl && !near(pl, VI.chair, 1.3)) { this._endExam(); if (this.s.hooks.toast) this.s.hooks.toast('You got up in the middle of the eye exam.', 2500); return; }
        if (e.stage !== 'better') return;
        // one (a blur), two (another), then it waits for your click, flipping between them
        e.t += dt;
        const ph = Math.floor(e.t / 1.5) % 2;
        if (ph !== e.ph) { e.ph = ph; this.say('vision', ph === 0 ? 'viOne' : 'viTwo'); }
        if (this.s.hooks.blur) this.s.hooks.blur(ph === 0 ? e.lens[0] : e.lens[1]);
    }
    _better() { const a = 0.6 + Math.random() * 1.2, b = a + 1.4 + Math.random() * 2; return Math.random() < 0.5 ? [a, b] : [b, a]; }

    /** A click while pointing (the eye chart, "one or two", the frames). True if it was taken. */
    click(eye, dir, button) {
        const e = this.exam;
        if (!e) return false;
        if (e.stage === 'better') {
            const choseOne = button !== 2;
            if ((e.lens[0] < e.lens[1]) === choseOne) e.right++;
            this.you(choseOne ? 'One.' : 'Two.');
            if (++e.round >= 3) {
                // the prescription: worse the lower the line you could read, and the more you got wrong
                const d = -(Math.max(0, 6 - e.line) * 0.5 + (3 - e.right) * 0.25);
                const sph = (v) => (v === 0 ? 'PL' : v.toFixed(2));
                e.rx = `OD ${sph(d)} OS ${sph(Math.min(0, d - 0.25 * Math.round(Math.random())))}`;
                e.stage = 'frames';
                if (this.s.hooks.blur) this.s.hooks.blur(0);
                this.say('vision', 'viDone');
            } else { e.lens = this._better(); e.t = 0; e.ph = -1; }
            return true;
        }
        const hit = this._pick(eye, dir);
        if (e.stage === 'chart') {
            if (!hit || hit.t.kind !== 'chart') return true;
            const line = Math.max(0, Math.min(CHART_LINES.length - 1, Math.round(((1 - hit.uv.y) * 384 - 30) / 44)));
            e.line = line;
            this.you(CHART_LINES[line].replace(/ /g, ', ') + '.');
            this.say('vision', line >= 6 ? 'viGood' : 'viBad');
            e.stage = 'better';
            e.lens = this._better();
            e.t = 0;
            e.ph = -1;
            return true;
        }
        if (e.stage === 'frames') {
            if (!hit || hit.t.kind !== 'frame') return false;
            e.frame = hit.t.i;
            this.you(`I like the ${hit.t.name}.`);
            this.say('vision', 'viPick');
            return true;
        }
        return false;
    }
    _pick(eye, dir) {
        _ray.set(eye, dir);
        _ray.far = 9;
        const h = _ray.intersectObjects(this.hits, false)[0];
        return h ? { t: h.object.userData.t, uv: h.uv, mesh: h.object } : null;
    }

    // ------------------------------------------------------------------------------------------- the Pharmacy
    _stepRx(dt) {
        const r = this.rx;
        const ph = this.clerk('pharmacy');
        if (!r || r.state !== 'filling') {
            if (ph && ph.home.z !== RX.staffZ) { ph.home.z = RX.staffZ; ph.home.yaw = 0; ph.home.x = RX.drop.x + 1.5; }
            return;
        }
        // back at the shelves, taking down a bottle, counting
        if (ph) {
            ph.home.x = (RX.shelfX[0] + RX.shelfX[1]) / 2 + Math.sin(r.t * 0.3) * 4;
            ph.home.z = RX.staffZ - 0.3;
            ph.home.yaw = Math.PI;
            if ((r.reach -= dt) <= 0) { r.reach = 1.4 + Math.random(); ph.reachT = 0.9; }
        }
        if ((r.t -= dt) <= 0) {
            r.state = 'ready';
            this.bag.visible = true;
            this.say('pharmacy', 'rxReady');
            if (this.s._sound) this.s._sound('beep');
            if (this.s.hooks.toast) this.s.hooks.toast('Pharmacy: your prescription is ready at Pick Up.', 3500);
        }
    }
    _pickUp() {
        const r = PRESCRIPTIONS.find((q) => q[0] === this.rx.id), w = this.s.hooks.wallet;
        if (w && w.balance < r[2]) { this.say('pharmacy', 'declined'); if (this.s._sound) this.s._sound('declined'); return; }
        if (w) w.charge(r[2], 'Walmart Pharmacy');
        const left = this.s.hooks.give ? this.s.hooks.give([r[0]]) : 0;
        this.you('Picking up for Kaj.');
        this.say('pharmacy', 'rxPaid', { price: `$${r[2].toFixed(2)}` });
        if (this.s._sound) this.s._sound('scan');
        if (left && this.s.hooks.toast) this.s.hooks.toast('No room for it in your bag.', 2500);
        this.rx = null;
        this.bag.visible = false;
    }

    // ------------------------------------------------------------------------------------------- each frame
    update(dt, ctx) {
        const pl = ctx && ctx.player;
        // anyone of a station's staff hurt or killed: closed for good
        if (this.s.people && this.s.people.active) {
            for (const k of Object.keys(N)) {
                if (this.closed[k]) continue;
                for (const p of this.staff(k)) { const ped = p.ped; if (ped && (ped.isDead || (ped.maxHp && ped.hp < ped.maxHp) || (ped.state !== 'bar' && ped.state !== 'talking'))) { this.close(k); break; } }
            }
        }
        // the Vision Center's second person is the optometrist: put in the exam room, by the chair (not walked through the wall)
        const vs = this.staff('vision')[1];
        if (vs && !vs.inExam) { vs.inExam = true; vs.ped.position.x = vs.home.x = VI.doc.x; vs.ped.position.z = vs.home.z = VI.doc.z; vs.home.yaw = Math.PI * 0.75; }
        this._stepQueue(dt, pl);
        this._stepExam(dt, pl);
        this._stepRx(dt);
        // the frame / chart under the crosshair, outlined
        const look = ctx && ctx.look;
        const e = this.exam;
        const h = look && e && (e.stage === 'frames' || e.stage === 'chart') && pl && this.areaAt(pl.x, pl.z) === 'vision' ? this._pick(look.eye, look.dir) : null;
        if (h && (h.t.kind === 'frame' || h.t.kind === 'chart')) {
            const b = new THREE.Box3().setFromObject(h.mesh), v = new THREE.Vector3();
            b.getCenter(this.hover.position); b.getSize(v);
            this.hover.scale.set(v.x + 0.03, v.y + 0.03, v.z + 0.03);
            this.hover.visible = true;
            this.hovered = h;
        } else { this.hover.visible = false; this.hovered = null; }
        this._drawHud(pl);
    }

    _drawHud(pl) {
        if (typeof document === 'undefined') return;
        if (!this.hud) {
            this.hud = document.createElement('div');
            this.hud.style.cssText = 'position:fixed;left:16px;top:230px;width:300px;z-index:60;pointer-events:none;background:rgba(0,59,122,0.9);color:#fff;'
                + 'border-radius:10px;padding:10px 12px;font:13px/1.4 "Segoe UI",Roboto,Arial,sans-serif;display:none';
            document.body.appendChild(this.hud);
        }
        const area = pl ? this.areaAt(pl.x, pl.z) : null;
        const e = this.exam, r = this.rx;
        let html = '';
        if (e && area === 'vision') {
            const step = { seat: 'Go sit in the exam chair (E)', chart: 'Point at the lowest line you can read and click', better: 'Which is better? Left click: one · right click: two', frames: 'Point at frames on the wall and click; E at the desk to order' }[e.stage];
            html = `<b>Vision Center</b><div style="color:#ffc220;margin-top:4px">${step}</div>`
                + (e.stage === 'better' ? `<div>Round ${e.round + 1} of 3 · showing ${e.ph === 0 ? 'ONE' : 'TWO'}</div>` : '')
                + (e.rx ? `<div>Your prescription: ${e.rx}</div>` : '')
                + (this.hovered && this.hovered.t.kind === 'frame' ? `<div>▸ ${this.hovered.t.name}: $${this.hovered.t.price.toFixed(2)}</div>` : '')
                + (e.frame != null ? `<div>Picked: ${FRAMES[e.frame][0]}</div>` : '');
        } else if (r && (area === 'pharmacy' || r.state === 'filling')) {
            const p = PRESCRIPTIONS.find((q) => q[0] === r.id);
            html = `<b>Pharmacy</b><div>${p[1]}</div><div style="color:#ffc220">${r.state === 'filling' ? `Being filled: ${Math.ceil(r.t)} s` : 'Ready at Pick Up'}</div>`;
        } else if (area === 'service' && this.queue.includes('you')) {
            const i = this.queue.indexOf('you');
            html = `<b>Customer Service</b><div style="color:#ffc220">${i > 0 ? `${i} ahead of you in line` : 'You\'re next: go up to the desk'}</div>`;
        }
        if (!html) { if (this.hud.style.display !== 'none') this.hud.style.display = 'none'; return; }
        if (this.asked && area) html += `<div style="margin-top:6px;opacity:0.8">“${this.asked}”</div>`;
        if (html !== this._html) { this.hud.innerHTML = html; this._html = html; }
        if (this.hud.style.display !== 'block') this.hud.style.display = 'block';
    }
}
