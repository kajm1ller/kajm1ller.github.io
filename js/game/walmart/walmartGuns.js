/**
 * js/game/walmart/walmartGuns.js
 *
 * Walmart's gun counter, in Sporting Goods' back corner (walmartLayout.js GUN_NOOK): glass display cases of handguns and
 * SMGs across the front, the long guns locked in a rack on the back wall, an ammunition cabinet at the east end, and a clerk
 * behind it all. Everything sold is a gun that's already in the game (guns.js), at gunMods.js GUN_PRICES.
 *
 * E at the counter opens the counter's panel (the pointer is freed; Esc closes):
 *   Guns       pick one: it's laid on the counter's mat in front of you, its numbers beside it; Buy and the clerk goes to the
 *              case or the rack, brings it over and hands it to you
 *   Ammo       boxes of every round (the ones your guns take first), one or five at a time, from the cabinet
 *   Workbench  one of your guns: every attachment it takes, slot by slot, and the paint (gunMods.js); what it would be is on
 *              the mat and in the numbers; Apply pays for the new parts and the clerk fits them at the bench. Parts a gun has
 *              had are kept with it, so swapping back is free.
 * Wanted by the police: the background check comes back denied. Hurt the clerk and the counter's closed for good. Local only.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mat, canvasTex } from '../barKit.js';
import { GUN_NOOK as N } from './walmartLayout.js';
import { GUNS, GUN_IDS, AMMO, buildGunModel } from '../guns.js';
import { createItem } from '../items.js';
import { SLOTS, SLOT_NAMES, attachmentsFor, modsOf, effectiveGun, FINISHES, GUN_PRICES, AMMO_BOXES, ATTACHMENT_BY_ID, statLine, fitKey } from '../gunMods.js';

const CASED = GUN_IDS.filter((id) => GUNS[id].category === 'Pistol' || GUNS[id].category === 'SMG');
const RACKED = GUN_IDS.filter((id) => !CASED.includes(id));
const DISPLAY = 1.9;            // the models are drawn at viewmodel size: this brings them up to life size
const CATS = ['Pistol', 'SMG', 'Rifle', 'Shotgun', 'Sniper', 'Heavy'];

const LINES = {
    hi: ['What can I get you?', 'Looking for anything in particular?', 'Guns, ammo, or are you just looking?', 'Welcome to Sporting Goods. Unfortunately.'],
    fetch: ['Let me grab that for you.', 'One sec, it\'s in the case.', 'Hang on, gotta find the key.', 'Sure. Don\'t do anything weird with it.'],
    give: ['Here you go. Have a nice day, I guess.', 'All yours. Background check came back clean.', 'There you go. Please point it at the floor.'],
    ammo: ['Ammo\'s locked up back here. One sec.', 'Rounds coming right up.'],
    ammoGive: ['There\'s your ammo.', 'Here. Don\'t shoot up the store.'],
    bench: ['Give me a minute with it at the bench.', 'Easy. I do this all day. Mostly scopes.'],
    benchDone: ['All fitted. Zeroed it too. Probably.', 'Done. Looks good on it.'],
    denied: ['Background check says no. Sorry. Not sorry.', 'System\'s flagging you. I can\'t sell you anything.'],
    declined: ['Card\'s declined.', 'That didn\'t go through.'],
    bye: ['Have a good one.', 'Come back when you need more ammo.'],
    closed: ['We\'re closed.'],
};
const pick = (k) => LINES[k][Math.floor(Math.random() * LINES[k].length)];
const money = (v) => '$' + (Math.round(v * 100) / 100).toFixed(2);
const near = (p, q, r) => Math.hypot(p.x - q.x, p.z - q.z) < r;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------------------------------------------------------------------------------------------------------------
// the nook, modelled (static: merged into the store's interior by its Kit)
// ---------------------------------------------------------------------------------------------------------------------
function signTex(name, text, bg, fg, w = 768, h = 160, size = 0.52) {
    return canvasTex(`gun_${name}`, w, h, (g) => {
        g.fillStyle = bg; g.fillRect(0, 0, w, h);
        g.fillStyle = fg; g.font = `bold ${Math.round(h * size)}px "Segoe UI", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(text, w / 2, h / 2 + 2);
    }, { repeat: false });
}
const signMat = (name, text, bg = '#0071ce', fg = '#ffffff', w, h, size) => mat(`gun_sign_${name}`, { color: 0xffffff, map: signTex(name, text, bg, fg, w, h, size), basic: true });

export function buildGunCounter(kit, y0) {
    const M = {
        base: mat('gun_base', { color: 0x2a2d31, glow: 0.4, rough: 0.6 }), felt: mat('gun_felt', { color: 0x1d3b2c, glow: 0.35, rough: 1 }),
        trim: mat('gun_trim', { color: 0xb8bcc0, glow: 0.45, metal: 0.7, rough: 0.3 }), glass: mat('gun_glass', { color: 0xcfe2e8, glow: 0.1, rough: 0.05, transparent: true, opacity: 0.22 }),
        wall: mat('gun_wall', { color: 0xdedcd6, glow: 0.45, rough: 0.9 }), peg: mat('gun_peg', { color: 0x3b3f44, glow: 0.35, rough: 0.8 }),
        blue: mat('gun_blue', { color: 0x0071ce, glow: 0.55, rough: 0.8 }), steel: mat('gun_steel', { color: 0x7d8288, glow: 0.4, metal: 0.6, rough: 0.4 }),
        cab: mat('gun_cab', { color: 0x4a4f56, glow: 0.4, metal: 0.4, rough: 0.5 }), bench: mat('gun_bench', { color: 0x8a6a45, glow: 0.45, rough: 0.7 }),
    };
    const c = N.counter, H = 3.2;
    // the side wall, the half door
    kit.block(M.wall, N.x0 - 0.1, y0, c.z0, N.x0 + 0.1, y0 + H, N.zb);
    kit.block(M.base, c.x1, y0, c.z0 + 0.1, N.x1, y0 + 1.0, c.z1 - 0.1);
    kit.block(M.trim, c.x1, y0 + 1.0, c.z0 + 0.08, N.x1, y0 + 1.04, c.z1 - 0.08);
    // the glass cases: a dark base, a lit green felt bed, a glass front and top in a chrome frame, in sections
    const n = 6, w = (c.x1 - c.x0) / n;
    for (let i = 0; i < n; i++) {
        const x0 = c.x0 + i * w + 0.02, x1 = c.x0 + (i + 1) * w - 0.02;
        kit.block(M.base, x0, y0, c.z0, x1, y0 + 0.62, c.z1);
        kit.block(M.felt, x0 + 0.03, y0 + 0.62, c.z0 + 0.03, x1 - 0.03, y0 + 0.64, c.z1 - 0.03);
        kit.block(M.glass, x0, y0 + 0.64, c.z0, x1, y0 + 1.0, c.z0 + 0.01);
        kit.block(M.glass, x0, y0 + 0.99, c.z0, x1, y0 + 1.0, c.z1);
        for (const x of [x0, x1 - 0.025]) kit.block(M.trim, x, y0 + 0.62, c.z0, x + 0.025, y0 + 1.02, c.z1);
        kit.block(M.trim, x0, y0 + 1.0, c.z0 - 0.01, x1, y0 + 1.025, c.z0 + 0.015);
    }
    // the mat on the counter where you're shown things
    kit.block(M.felt, N.serve.x - 0.55, y0 + 1.0, c.z0 + 0.06, N.serve.x + 0.55, y0 + 1.012, c.z1 - 0.06);
    // the back wall: a pegboard panel behind the rack, two rows of locked bars
    const R = N.rack;
    kit.block(M.peg, R.x0, y0 + 0.5, R.z - 0.02, R.x1, y0 + 2.75, R.z + 0.12);
    for (const y of [1.05, 2.0]) {
        kit.block(M.steel, R.x0 + 0.05, y0 + y - 0.32, R.z - 0.1, R.x1 - 0.05, y0 + y - 0.29, R.z - 0.02);
        kit.block(M.steel, R.x0 + 0.05, y0 + y + 0.3, R.z - 0.1, R.x1 - 0.05, y0 + y + 0.33, R.z - 0.02);
    }
    // the ammunition cabinet: steel, glass doors, shelves (the boxes are its own)
    const A = N.ammo;
    kit.block(M.cab, A.x0, y0, A.z - 0.45, A.x1, y0 + 2.2, A.z + 0.45);
    for (let k = 0; k < 4; k++) kit.block(M.steel, A.x0 + 0.05, y0 + 0.35 + k * 0.45, A.z - 0.47, A.x1 - 0.05, y0 + 0.37 + k * 0.45, A.z + 0.4);
    kit.block(M.glass, A.x0 + 0.04, y0 + 0.1, A.z - 0.47, A.x1 - 0.04, y0 + 2.1, A.z - 0.455);
    // a workbench at the side wall
    kit.block(M.bench, N.x0 + 0.15, y0 + 0.9, 1733.8, N.x0 + 0.85, y0 + 0.95, 1736.0);
    kit.block(M.steel, N.x0 + 0.2, y0, 1733.9, N.x0 + 0.28, y0 + 0.9, 1735.9);
    kit.block(M.steel, N.x0 + 0.72, y0, 1733.9, N.x0 + 0.8, y0 + 0.9, 1735.9);
    // signs: FIREARMS over it, the rules on the side wall
    const zf = c.z0 - 0.4;
    kit.block(M.blue, N.x0, y0 + H, zf - 0.15, N.x1, y0 + H + 0.9, zf);
    kit.plane(signMat('head', 'Firearms · Ammunition · Optics'), 13, 0.75, (N.x0 + N.x1) / 2, y0 + H + 0.45, zf - 0.17, { ry: Math.PI });
    kit.plane(signMat('age', 'You must be 21 to buy a firearm', '#ffffff', '#b71c1c', 768, 128, 0.36), 1.6, 0.27, N.x0 - 0.12, y0 + 1.8, (c.z0 + N.zb) / 2, { ry: -Math.PI / 2 });
    kit.plane(signMat('ammo', 'Ammunition', '#1f2a36', '#ffffff', 512, 128), 1.6, 0.4, (A.x0 + A.x1) / 2, y0 + 2.55, A.z - 0.5, { ry: Math.PI });
}

// ---------------------------------------------------------------------------------------------------------------------
// The counter: the displays (real gun models), the clerk, the panel
// ---------------------------------------------------------------------------------------------------------------------
/** All of a group's meshes baked into one mesh per material (thirty guns would otherwise be hundreds of draw calls). */
function bake(root) {
    root.updateMatrixWorld(true);
    const by = new Map();
    root.traverse((o) => {
        if (!o.isMesh) return;
        let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
        for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        if (!g.attributes.normal) g.computeVertexNormals();
        g.applyMatrix4(o.matrixWorld);
        if (!by.has(o.material)) by.set(o.material, []);
        by.get(o.material).push(g);
    });
    const out = new THREE.Group();
    for (const [m, list] of by) {
        const merged = mergeGeometries(list, false);
        if (merged) out.add(new THREE.Mesh(merged, m));
    }
    return out;
}

export class GunCounter {
    constructor(store) {
        this.s = store;
        this.y0 = store.y0;
        this.closed = false;
        this.open = false;
        this.tab = 'guns';
        this.sel = { gun: GUN_IDS[0], ammo: null, stack: null };
        this.pending = null;       // workbench: { att: {...}, finish } being tried
        this.job = null;           // the clerk's errand: { kind, t, dur, x, z, done() }
        this.targets = new THREE.Group();
        this.targets.name = 'walmart_guns';
        this.rackAt = {};          // gun id -> where it's displayed (for the clerk to walk to)
        this._buildDisplays();
        this.preview = new THREE.Group();
        this.preview.position.set(N.serve.x, this.y0 + 1.1, (N.counter.z0 + N.counter.z1) / 2);
        this.targets.add(this.preview);
    }

    _buildDisplays() {
        const y0 = this.y0, root = new THREE.Group(), c = N.counter;
        // handguns and SMGs lying in the glass cases, side up, muzzles pointing along the counter
        CASED.forEach((id, i) => {
            const m = buildGunModel(GUNS[id]).group, holder = new THREE.Group();
            const x = c.x0 + 0.5 + i * ((c.x1 - c.x0 - 1) / (CASED.length - 1 || 1));
            // (lying on its left side: its right side up, muzzle along the counter, the top of the gun towards the clerk)
            holder.position.set(x, y0 + 0.665, (c.z0 + c.z1) / 2 + 0.06);
            holder.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
            m.scale.setScalar(DISPLAY * 1.1);
            holder.add(m);
            root.add(holder);
            this.rackAt[id] = { x, z: N.staffZ - 0.9 };
        });
        // the long guns on the back wall, two rows, muzzles left
        const R = N.rack, per = Math.ceil(RACKED.length / 2);
        RACKED.forEach((id, i) => {
            const row = Math.floor(i / per), k = i % per, x = R.x0 + 0.7 + k * ((R.x1 - R.x0 - 1.4) / (per - 1 || 1));
            const m = buildGunModel(GUNS[id]).group, holder = new THREE.Group();
            holder.position.set(x, y0 + (row ? 2.0 : 1.05), R.z - 0.1);
            holder.rotation.set(0, Math.PI / 2, 0);
            m.scale.setScalar(DISPLAY);
            holder.add(m);
            root.add(holder);
            this.rackAt[id] = { x, z: R.z - 0.75 };
        });
        // boxes of ammunition in the cabinet, in each round's colour
        const A = N.ammo, kinds = Object.keys(AMMO), boxGeo = new THREE.BoxGeometry(0.16, 0.1, 0.24);
        for (let k = 0; k < 4; k++) for (let i = 0; i < 26; i++) {
            const t = kinds[(i + k * 5) % kinds.length], b = new THREE.Mesh(boxGeo, mat(`gun_ammo_${t}`, { color: new THREE.Color(AMMO[t].color).getHex(), glow: 0.4, rough: 0.7 }));
            b.position.set(A.x0 + 0.15 + i * ((A.x1 - A.x0 - 0.3) / 25), y0 + 0.42 + k * 0.45, A.z - 0.15 + (i % 2) * 0.05);
            root.add(b);
        }
        this.ammoAt = { x: (A.x0 + A.x1) / 2, z: A.z - 0.9 };
        this.benchAt = { x: N.x0 + 1.2, z: 1734.9 };
        this.displays = bake(root);
        this.displays.name = 'walmart_gun_displays';
        this.targets.add(this.displays);
    }

    // ------------------------------------------------------------------------------------------- the clerk
    clerk() {
        const P = this.s.people;
        if (!P) return null;
        return P.list.find((p) => p.role === 'counter' && p.counter && p.counter.kind === 'guns' && p.ped && !p.ped.isDead) || null;
    }
    say(k) {
        const c = this.clerk(), t = pick(k);
        this.said = t;
        if (c) this.s.say(c.ped, t, true, 5, true);
        return t;
    }
    close() {
        if (this.closed) return;
        this.closed = true;
        this.job = null;
        this.toggle(false);
        if (this.s.hooks.toast) this.s.hooks.toast('The gun counter is closed. (You hurt the clerk.)', 3000);
    }
    _wanted() { return this.s.hooks.wanted ? this.s.hooks.wanted() : 0; }
    /** Sends the clerk off to (x, z) and back; `done` when they're back at the counter. */
    _errand(kind, to, dur, done) {
        this.job = { kind, t: 0, dur, to, done };
        this.render();
    }
    _charge(total, why) {
        const w = this.s.hooks.wallet;
        if (w && w.balance < total) { this.say('declined'); if (this.s._sound) this.s._sound('declined'); return false; }
        if (w) w.charge(total, why);
        if (this.s._sound) this.s._sound('scan');
        return true;
    }

    // ------------------------------------------------------------------------------------------- buying
    buyGun(id) {
        if (this.job || this.closed) return;
        if (this._wanted() > 0) { this.say('denied'); this.note = 'Background check: DENIED.'; this.render(); return; }
        if (!this._charge(GUN_PRICES[id], `Walmart: ${GUNS[id].name}`)) { this.note = 'Not enough money.'; this.render(); return; }
        this.say('fetch');
        this.note = `Paid ${money(GUN_PRICES[id])}. The clerk's getting it…`;
        this._errand('gun', this.rackAt[id], 3.4, () => {
            const left = this.s.hooks.giveStack ? this.s.hooks.giveStack(createItem(id)) : 1;
            this.say('give');
            this.note = left ? 'No room for it! Make space and ask again.' : `${GUNS[id].name} added to your inventory.`;
            if (left && this.s.hooks.wallet) this.s.hooks.wallet.add(GUN_PRICES[id], 'Walmart refund');
        });
    }
    buyAmmo(type, boxes) {
        if (this.job || this.closed) return;
        if (this._wanted() > 0) { this.say('denied'); this.note = 'Background check: DENIED.'; this.render(); return; }
        const [rounds, price] = AMMO_BOXES[type], total = price * boxes;
        if (!this._charge(total, `Walmart: ${AMMO[type].name}`)) { this.note = 'Not enough money.'; this.render(); return; }
        this.say('ammo');
        this.note = `Paid ${money(total)}.`;
        this._errand('ammo', this.ammoAt, 2.2, () => {
            const left = this.s.hooks.giveStack ? this.s.hooks.giveStack(createItem(`ammo_${type}`, rounds * boxes)) : 0;
            this.say('ammoGive');
            this.note = left ? `${left} rounds wouldn't fit.` : `${rounds * boxes} ${AMMO[type].name} rounds added.`;
        });
    }
    /** The workbench: what the pending fit costs (only parts / paint this gun hasn't had). */
    _benchCost(stack, pend) {
        const owned = new Set(stack.data.owned || []);
        let total = 0;
        for (const s of SLOTS) { const a = pend.att[s]; if (a && !owned.has(a) && (stack.data.att || {})[s] !== a) total += ATTACHMENT_BY_ID.get(a).price; }
        if (pend.finish && pend.finish !== stack.data.finish && !owned.has('finish:' + pend.finish)) total += FINISHES.find((f) => f.id === pend.finish).price;
        return total;
    }
    applyBench() {
        const st = this.sel.stack, pend = this.pending;
        if (!st || !pend || this.job || this.closed) return;
        const cost = this._benchCost(st, pend);
        if (cost > 0 && !this._charge(cost, 'Walmart: gunsmithing')) { this.note = 'Not enough money.'; this.render(); return; }
        this.say('bench');
        this.note = cost ? `Paid ${money(cost)}. The clerk's fitting it…` : 'The clerk\'s fitting it…';
        this._errand('bench', this.benchAt, 3.6, () => {
            const def = GUNS[st.id];
            st.data.owned = [...new Set([...(st.data.owned || []), ...Object.values(st.data.att || {}), ...(st.data.finish ? ['finish:' + st.data.finish] : []),
                ...Object.values(pend.att), ...(pend.finish ? ['finish:' + pend.finish] : [])])];
            st.data.att = { ...pend.att };
            if (pend.finish) st.data.finish = pend.finish; else delete st.data.finish;
            const g = effectiveGun(def, st.data);
            if (typeof st.data.mag === 'number') st.data.mag = Math.min(st.data.mag, g.magSize);
            if (this.s.hooks.changed) this.s.hooks.changed();
            this.say('benchDone');
            this.note = `${def.name}: done.`;
        });
    }

    // ------------------------------------------------------------------------------------------- E
    prompt(pos) {
        if (pos.z > N.counter.z0 || pos.x < N.x0 || pos.x > N.x1 || !near(pos, N.serve, 2.2)) return null;
        if (this.closed) return { text: 'The gun counter is closed', act: null };
        return { text: 'Gun counter: guns, ammo, attachments', act: 'guns' };
    }
    interact() {
        if (this.closed) return false;
        this.say('hi');
        this.toggle(true);
        return true;
    }

    // ------------------------------------------------------------------------------------------- what's on the mat
    _show(gun) {
        const key = gun ? `${gun.id}|${gun.fitKey || ''}` : '';
        if (key === this._shown) return;
        this._shown = key;
        for (const o of this.preview.children.slice()) { this.preview.remove(o); o.traverse((q) => { if (q.isMesh && q.geometry) q.geometry.dispose(); }); }
        if (!gun) return;
        const m = buildGunModel(gun).group;
        m.scale.setScalar(DISPLAY);
        // centred over the mat by its length
        const b = new THREE.Box3().setFromObject(m), cz = (b.min.z + b.max.z) / 2;
        m.position.z = -cz;
        const spin = new THREE.Group();
        spin.add(m);
        this.preview.add(spin);
        this.spin = spin;
    }
    _previewGun() {
        if (!this.open) return null;
        if (this.tab === 'guns') return GUNS[this.sel.gun];
        if (this.tab === 'bench' && this.sel.stack) return effectiveGun(GUNS[this.sel.stack.id], this.pending || this.sel.stack.data);
        return null;
    }

    // ------------------------------------------------------------------------------------------- each frame
    update(dt, ctx) {
        const pl = ctx && ctx.player, c = this.clerk();
        if (!this.closed && this.s.people && this.s.people.active) {
            const p = this.s.people.list.find((q) => q.role === 'counter' && q.counter && q.counter.kind === 'guns');
            if (p && p.ped && (p.ped.isDead || (p.ped.maxHp && p.ped.hp < p.ped.maxHp) || (p.ped.state !== 'bar' && p.ped.state !== 'talking'))) this.close();
        }
        // the clerk's errand: to the case / rack / cabinet / bench, a reach, back
        const J = this.job;
        if (J) {
            J.t += dt;
            if (c) {
                const out = J.t < J.dur * 0.55;
                c.home.x = out ? J.to.x : N.serve.x;
                c.home.z = out ? J.to.z : N.staffZ;
                c.home.yaw = out ? (J.kind === 'bench' ? -Math.PI / 2 : 0) : Math.PI;
                if (out && J.t > J.dur * 0.3 && !J.reached) { J.reached = true; c.reachT = 0.9; }
            }
            if (J.t >= J.dur && (!c || near(c.ped.position, { x: N.serve.x, z: N.staffZ }, 0.5))) {
                this.job = null;
                J.done();
                if (this.s._sound) this.s._sound('beep');
                this.render();
            } else if (J.t > J.dur + 8) { this.job = null; J.done(); this.render(); }   // (never got back: hand it over anyway)
        } else if (c && !this.open && c.home.x !== N.serve.x) { c.home.x = N.serve.x; c.home.z = N.staffZ; c.home.yaw = Math.PI; }
        // the mat: what's being looked at, turning slowly
        this._show(this._previewGun());
        if (this.spin) this.spin.rotation.y += dt * 0.5;
        // walked off: the panel shuts
        if (this.open && pl && !near(pl, N.serve, 3.2)) this.toggle(false);
        if (this.open && this.job) this._status();
    }

    // ------------------------------------------------------------------------------------------- the panel
    toggle(on) {
        this.open = !!on;
        if (typeof document === 'undefined') return;
        this._ui();
        this.back.style.display = this.panel.style.display = this.open ? 'block' : 'none';
        if (this.open) {
            if (document.pointerLockElement) document.exitPointerLock();
            if (this.s.hooks.typing) this.s.hooks.typing(true);
            this.note = '';
            this.render();
        } else {
            this._show(null);
            if (!this.closed && !this.job) this.say('bye');
        }
    }
    _ui() {
        if (this.panel) return;
        const css = document.createElement('style');
        css.textContent = `
#wmg-back{position:fixed;inset:0;z-index:168;display:none}
#wmg{position:fixed;right:24px;top:6%;bottom:6%;width:min(560px,46vw);z-index:169;display:none;background:var(--ui-bg-strong);color:var(--ui-fg);border-radius:var(--ui-radius);
  font:500 13px/1.4 var(--ui-font);box-shadow:0 16px 48px rgba(0,0,0,.45);overflow:hidden;border:1px solid var(--ui-line)}
#wmg .hd{display:flex;align-items:center;gap:6px;padding:12px 14px 0;border-bottom:1px solid var(--ui-line)}
#wmg .hd h2{margin:0 12px 10px 2px;font-size:17px}
#wmg .tab{padding:8px 13px 10px;cursor:pointer;font-weight:600;opacity:.75;border-bottom:3px solid transparent;user-select:none}
#wmg .tab.on{opacity:1;border-bottom-color:var(--ui-fg)}
#wmg .x{margin-left:auto;margin-bottom:8px}
#wmg button{font:inherit;color:inherit;min-height:32px;background:var(--ui-raised);border:0;border-radius:var(--ui-radius);padding:6px 11px;cursor:pointer;font-weight:600}
#wmg button:hover:not(:disabled){background:var(--ui-hover)}
#wmg button.go:hover:not(:disabled){background:#fff}
#wmg button:disabled{opacity:.4;cursor:default}
#wmg button.go{background:var(--ui-fg);color:var(--ui-ink);border-color:transparent}
#wmg .body{position:absolute;top:56px;bottom:52px;left:0;right:0;display:flex}
#wmg .list{width:44%;overflow:auto;border-right:1px solid var(--ui-line);padding:8px}
#wmg .det{flex:1;overflow:auto;padding:12px 14px}
#wmg .cat{font:600 13px/1.3 var(--ui-font);opacity:.55;margin:10px 4px 4px}
#wmg .it{display:flex;justify-content:space-between;gap:8px;padding:7px 9px;border-radius:var(--ui-radius);cursor:pointer}
#wmg .it:hover{background:rgba(255,255,255,.06)}
#wmg .it.on{background:var(--ui-fg);color:var(--ui-ink)}
#wmg .it .p{font-weight:600;white-space:nowrap}
#wmg .tag{font:600 13px/1.3 var(--ui-font);padding:1px 6px;border-radius:var(--ui-radius);background:none;color:var(--ui-good);margin-left:4px;vertical-align:1px}
#wmg h3{margin:0 0 2px;font-size:18px}
#wmg .sub{opacity:.65;margin-bottom:10px}
#wmg .bar{display:grid;grid-template-columns:78px 1fr 46px;align-items:center;gap:8px;margin:5px 0;font-size:13px}
#wmg .bar .t{height:7px;border-radius:4px;background:rgba(255,255,255,.1);position:relative;overflow:hidden}
#wmg .bar .t i{position:absolute;left:0;top:0;bottom:0;background:var(--ui-fg);border-radius:4px}
#wmg .bar .t u{position:absolute;top:0;bottom:0;background:var(--ui-good)}
#wmg .bar .t u.dn{background:var(--ui-bad)}
#wmg .slot{margin:10px 0}
#wmg .slot b{display:block;font-size:13px;opacity:.6;margin-bottom:5px}
#wmg .opts{display:flex;flex-wrap:wrap;gap:6px}
#wmg .opt{padding:5px 9px;border-radius:var(--ui-radius);border:1px solid rgba(255,255,255,.15);cursor:pointer;font-size:13px;user-select:none}
#wmg .opt.on{border-color:var(--ui-fg);background:var(--ui-fg);color:var(--ui-ink)}
#wmg .opt small{opacity:.65;margin-left:4px}
#wmg .sw{width:26px;height:26px;border-radius:3px;cursor:pointer;border:1px solid transparent;display:inline-block;margin:0 4px 4px 0}
#wmg .sw.on{border-color:var(--ui-fg)}
#wmg .desc{opacity:.75;font-size:13px;min-height:34px;margin-top:4px}
#wmg .ft{position:absolute;left:0;right:0;bottom:0;height:52px;display:flex;align-items:center;gap:10px;padding:0 14px;border-top:1px solid var(--ui-line)}
#wmg .ft .note{flex:1;color:var(--ui-accent);font-weight:600}
#wmg .empty{opacity:.6;padding:20px;text-align:center;line-height:1.6}`;
        document.head.appendChild(css);
        this.back = document.createElement('div');
        this.back.id = 'wmg-back';
        this.panel = document.createElement('div');
        this.panel.id = 'wmg';
        document.body.append(this.back, this.panel);
        for (const e of [this.back, this.panel]) for (const t of ['mousedown', 'mouseup', 'click', 'wheel', 'contextmenu']) e.addEventListener(t, (ev) => ev.stopPropagation());
        window.addEventListener('keydown', (e) => {
            if (!this.open) return;
            e.stopPropagation();
            if (e.key === 'Escape' || e.key === 'e' || e.key === 'E') { e.preventDefault(); this.toggle(false); }
            else if (e.key >= '1' && e.key <= '3') { this.tab = ['guns', 'ammo', 'bench'][+e.key - 1]; this.render(); }
        }, true);
        window.addEventListener('keyup', (e) => { if (this.open) e.stopPropagation(); }, true);
    }
    _guns() { const inv = this.s.hooks.inventory ? this.s.hooks.inventory() : null; return inv ? inv.slots.filter((s) => s && GUNS[s.id]) : []; }
    _wallet() { const w = this.s.hooks.wallet; return w ? w.balance : 0; }
    _status() {
        const n = this.panel && this.panel.querySelector('.note');
        const J = this.job;
        if (n && J) n.textContent = { gun: 'Getting it…', ammo: 'Getting your ammo…', bench: 'At the bench…' }[J.kind] + ` ${Math.max(0, Math.ceil(J.dur - J.t))}`;
    }
    _bars(g, base) {
        const a = statLine(g), b = base ? statLine(base) : null;
        const row = (name, k, val) => {
            const v = a[k], o = b ? b[k] : v, lo = Math.min(v, o), hi = Math.max(v, o);
            return `<div class="bar"><span>${name}</span><span class="t"><i style="width:${(lo * 100).toFixed(1)}%"></i>${b && Math.abs(v - o) > 0.004 ? `<u class="${v < o ? 'dn' : ''}" style="left:${(lo * 100).toFixed(1)}%;width:${((hi - lo) * 100).toFixed(1)}%"></u>` : ''}</span><span>${val}</span></div>`;
        };
        return row('Damage', 'damage', a.raw.dmg) + row('Fire rate', 'rate', a.raw.rate + '/m') + row('Accuracy', 'accuracy', Math.round(a.accuracy * 100))
            + row('Range', 'range', a.raw.range + ' m') + row('Control', 'control', Math.round(a.control * 100)) + row('Magazine', 'mag', a.raw.mag);
    }
    render() {
        if (!this.open || !this.panel) return;
        const tabs = [['guns', 'Guns'], ['ammo', 'Ammo'], ['bench', 'Workbench']];
        let body = '', foot = '';
        const busy = !!this.job;
        if (this.tab === 'guns') {
            const owned = new Set(this._guns().map((s) => s.id)), g = GUNS[this.sel.gun];
            const list = CATS.map((cat) => `<div class="cat">${cat === 'SMG' ? 'SMGs' : cat === 'Heavy' ? 'Heavy weapons' : cat + 's'}</div>` + GUN_IDS.filter((id) => GUNS[id].category === cat)
                .map((id) => `<div class="it${id === this.sel.gun ? ' on' : ''}" data-gun="${id}"><span>${esc(GUNS[id].name)}${owned.has(id) ? '<span class="tag">Owned</span>' : ''}</span><span class="p">${money(GUN_PRICES[id])}</span></div>`).join('')).join('');
            const fits = attachmentsFor(g);
            body = `<div class="list">${list}</div><div class="det"><h3>${esc(g.name)}</h3><div class="sub">${g.category} · ${AMMO[g.ammo].name} · ${g.mode}</div>${this._bars(g)}
                <div class="sub" style="margin-top:12px">Takes: ${Object.keys(fits).map((s) => SLOT_NAMES[s]).join(', ') || 'nothing'}</div></div>`;
            foot = `<span class="note">${esc(this.note || '')}</span><span>Wallet ${money(this._wallet())}</span><button class="go buy" ${busy ? 'disabled' : ''}>Buy · ${money(GUN_PRICES[g.id])}</button>`;
        } else if (this.tab === 'ammo') {
            const mine = new Set(this._guns().map((s) => GUNS[s.id].ammo));
            const types = Object.keys(AMMO).sort((a, b) => (mine.has(b) ? 1 : 0) - (mine.has(a) ? 1 : 0));
            if (!this.sel.ammo || !AMMO[this.sel.ammo]) this.sel.ammo = types[0];
            const t = this.sel.ammo, [rounds, price] = AMMO_BOXES[t], users = GUN_IDS.filter((id) => GUNS[id].ammo === t).map((id) => GUNS[id].name);
            const have = this.s.hooks.inventory ? this.s.hooks.inventory().count(`ammo_${t}`) : 0;
            body = `<div class="list">${types.map((k) => `<div class="it${k === t ? ' on' : ''}" data-ammo="${k}"><span>${esc(AMMO[k].name)}${mine.has(k) ? '<span class="tag">For your guns</span>' : ''}</span><span class="p">${money(AMMO_BOXES[k][1])}</span></div>`).join('')}</div>
                <div class="det"><h3>${esc(AMMO[t].name)}</h3><div class="sub">${rounds} round${rounds === 1 ? '' : 's'} a box · you have ${have}</div><div class="desc">For: ${users.map(esc).join(', ')}</div></div>`;
            foot = `<span class="note">${esc(this.note || '')}</span><span>Wallet ${money(this._wallet())}</span><button class="go ammo1" ${busy ? 'disabled' : ''}>1 box · ${money(price)}</button><button class="ammo5" ${busy ? 'disabled' : ''}>5 · ${money(price * 5)}</button>`;
        } else {
            const guns = this._guns();
            if (this.sel.stack && !guns.includes(this.sel.stack)) { this.sel.stack = null; this.pending = null; }
            if (!this.sel.stack && guns.length) { this.sel.stack = guns[0]; this.pending = null; }
            const st = this.sel.stack;
            if (!st) body = '<div class="empty" style="flex:1">You don\'t have a gun to work on.<br>Buy one first.</div>';
            else {
                const def = GUNS[st.id];
                if (!this.pending) this.pending = { att: { ...(st.data.att || {}) }, finish: st.data.finish || null };
                const P = this.pending, fits = attachmentsFor(def), owned = new Set(st.data.owned || []);
                const now = effectiveGun(def, st.data), then = effectiveGun(def, P);
                const slotHtml = SLOTS.filter((s) => fits[s]).map((s) => `<div class="slot"><b>${SLOT_NAMES[s]}</b><div class="opts">
                    <span class="opt${!P.att[s] ? ' on' : ''}" data-slot="${s}" data-att="">None</span>
                    ${fits[s].map((a) => `<span class="opt${P.att[s] === a.id ? ' on' : ''}" data-slot="${s}" data-att="${a.id}" title="${esc(modsOf(a, def).desc)}">${esc(a.name)}<small>${owned.has(a.id) || (st.data.att || {})[s] === a.id ? 'owned' : money(a.price)}</small></span>`).join('')}</div></div>`).join('');
                const fin = `<div class="slot"><b>Finish</b>${FINISHES.map((f) => `<span class="sw${(P.finish || def.model.finish) === f.id ? ' on' : ''}" data-fin="${f.id}" title="${esc(f.name)} ${f.price ? money(f.price) : ''}" style="background:${{ black: '#1d1e20', polymer: '#2a2b2e', tan: '#b59a6c', od: '#4b5232', green: '#3b4d2b', wood: '#6b3f1d', blued: '#22262e', stainless: '#9ea2a6', chrome: '#d8dcdf', gold: '#c9a43a' }[f.id]}"></span>`).join('')}</div>`;
                const hovered = this.hoverAtt ? ATTACHMENT_BY_ID.get(this.hoverAtt) : null;
                body = `<div class="list">${guns.map((s, i) => `<div class="it${s === st ? ' on' : ''}" data-stack="${i}"><span>${esc(GUNS[s.id].name)}</span><span class="p" >${Object.keys(s.data.att || {}).length || ''}</span></div>`).join('')}</div>
                    <div class="det"><h3>${esc(def.name)}</h3>${this._bars(then, now)}${slotHtml}${fin}<div class="desc">${hovered ? esc(modsOf(hovered, def).desc) : ''}</div></div>`;
                const cost = this._benchCost(st, P), changed = fitKey(P) !== fitKey(st.data);
                foot = `<span class="note">${esc(this.note || '')}</span><span>Wallet ${money(this._wallet())}</span><button class="go apply" ${busy || !changed ? 'disabled' : ''}>${changed ? `Apply · ${money(cost)}` : 'No changes'}</button>`;
            }
        }
        this.panel.innerHTML = `<div class="hd"><h2>Firearms</h2>${tabs.map(([id, n], i) => `<div class="tab${this.tab === id ? ' on' : ''}" data-tab="${id}">${n}</div>`).join('')}<button class="x">Close</button></div>
            <div class="body">${body}</div><div class="ft">${foot}</div>`;
        const P = this.panel;
        P.querySelector('.x').onclick = () => this.toggle(false);
        for (const t of P.querySelectorAll('.tab')) t.onclick = () => { this.tab = t.dataset.tab; this.note = ''; this.render(); };
        for (const e of P.querySelectorAll('[data-gun]')) e.onclick = () => { this.sel.gun = e.dataset.gun; this.render(); };
        for (const e of P.querySelectorAll('[data-ammo]')) e.onclick = () => { this.sel.ammo = e.dataset.ammo; this.render(); };
        for (const e of P.querySelectorAll('[data-stack]')) e.onclick = () => { this.sel.stack = this._guns()[+e.dataset.stack]; this.pending = null; this.render(); };
        for (const e of P.querySelectorAll('[data-slot]')) {
            e.onclick = () => { const a = e.dataset.att; if (a) this.pending.att[e.dataset.slot] = a; else delete this.pending.att[e.dataset.slot]; this.pending = { ...this.pending, att: { ...this.pending.att } }; this.render(); };
            e.onmouseenter = () => { const d = P.querySelector('.desc'), a = ATTACHMENT_BY_ID.get(e.dataset.att); this.hoverAtt = e.dataset.att || null; if (d) d.textContent = a ? modsOf(a, GUNS[this.sel.stack.id]).desc : ''; };
        }
        for (const e of P.querySelectorAll('[data-fin]')) e.onclick = () => { const def = GUNS[this.sel.stack.id]; this.pending = { ...this.pending, finish: e.dataset.fin === def.model.finish ? null : e.dataset.fin }; this.render(); };
        const b = (sel, fn) => { const e = P.querySelector(sel); if (e) e.onclick = fn; };
        b('.buy', () => this.buyGun(this.sel.gun));
        b('.ammo1', () => this.buyAmmo(this.sel.ammo, 1));
        b('.ammo5', () => this.buyAmmo(this.sel.ammo, 5));
        b('.apply', () => this.applyBench());
        if (this.job) this._status();
    }
}
