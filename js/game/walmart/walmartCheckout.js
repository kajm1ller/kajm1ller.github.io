/**
 * Checking out at Walmart, item by item. At a staffed lane E puts the next thing from your cart / hands / scooter basket on
 * the belt; the belt carries it to the scanner, the cashier scans it (a beep, the receipt grows) and it goes on the bagging
 * carousel. At a self-checkout E scans the next one yourself over the glass and it goes on the bagging shelf. Once everything's
 * scanned, E pays (Walmart.pay). Walk off before paying and it all comes back into your hands, still unpaid.
 */
import * as THREE from 'three';
import { PRODUCT_BY_ID, ringUp } from './walmartCatalog.js';

export const CHECKOUT = { BELT_SPEED: 0.55, SCAN: 0.85, SELF_SCAN: 0.45, GAP: 0.05, LEAVE: 6, BELT_Y: 0.89, BAG_Y: 0.94, SELF_Y: 0.83 };

export class Checkout {
    /** `store` is the Walmart (y0, interior, heldModel-style productModel via `model(id, max)`, _sound, say). */
    constructor(store, model) {
        this.s = store;
        this.model = model;
        this.lane = null;
        this.items = [];          // on the belt / being scanned: { id, mesh, z (along the belt), d (its depth) }
        this.scanned = [];        // { id, mesh }: rung up, on the bagging area
        this.scanT = 0;
        this.group = new THREE.Group();
        this.group.name = 'wm_checkout_items';
        this.hud = null;
    }

    /** Everything at the lane (scanned or not), for paying / for going back in your hands. */
    all() { return this.scanned.map((q) => q.id).concat(this.items.map((q) => q.id)); }
    /** Still to be scanned. */
    waiting() { return this.items.length > 0; }
    total() { return ringUp(this.scanned.map((q) => q.id)); }

    /** One thing from what you've got onto this lane's belt (or over the self-checkout's scanner). */
    put(ln, id) {
        if (this.lane !== ln) this.leave(false);
        this.lane = ln;
        const p = PRODUCT_BY_ID.get(id);
        const mesh = this.model(id, ln.self ? 0.3 : 0.32);
        const d = p ? Math.min(0.32, p.size[2]) : 0.2;
        this.group.add(mesh);
        const y0 = this.s.y0;
        if (ln.self) {
            // held over the glass, then scanned (the kiosk's scanner is on its top, by the screen)
            mesh.position.set(ln.kiosk.x - 0.15, y0 + CHECKOUT.SELF_Y + 0.12, ln.kiosk.z);
            this.items.push({ id, mesh, z: 0, d });
            if (!this.scanT) this.scanT = CHECKOUT.SELF_SCAN;
        } else {
            const b = ln.belt;
            // onto the customer's end of the belt, behind the last one on it
            const last = this.items[this.items.length - 1];
            const z = Math.max(b.z1 - 0.3, last ? last.z + last.d / 2 + d / 2 + CHECKOUT.GAP : 0);
            mesh.position.set((b.x0 + b.x1) / 2, y0 + CHECKOUT.BELT_Y, z);
            this.items.push({ id, mesh, z, d });
        }
    }

    /** Paid: the things go (they're in your inventory now). */
    clear() {
        for (const q of this.items.concat(this.scanned)) { this.group.remove(q.mesh); q.mesh.geometry.dispose(); }
        this.items.length = 0;
        this.scanned.length = 0;
        if (this.lane) this.lane.playerScan = 0;
        this.lane = null;
        this.scanT = 0;
    }
    /** Walked off (or went to another lane): it all goes back in your hands, unpaid. */
    leave(say = true) {
        if (!this.lane) return;
        const ids = this.all();
        this.clear();
        if (ids.length) {
            this.s.basket.push(...ids);
            if (say && this.s.hooks.toast) this.s.hooks.toast(`You took your ${ids.length} unpaid item${ids.length === 1 ? '' : 's'} back off the checkout.`, 2500);
        }
    }

    update(dt, pl) {
        const ln = this.lane;
        if (!ln) { this._drawHud(); return; }
        const c = ln.self ? ln.kiosk : ln.pay;
        if (pl && Math.hypot(pl.x - c.x, pl.z - c.z) > CHECKOUT.LEAVE) { this.leave(); this._drawHud(); return; }
        const y0 = this.s.y0;
        if (ln.self) {
            const q = this.items[0];
            if (q && (this.scanT -= dt) <= 0) this._scan(ln, q);
        } else {
            // the belt runs towards the register; each stops behind the one in front, the first at the scanner
            const b = ln.belt, scanZ = b.z0 + 0.65;
            let stop = scanZ;
            for (const q of this.items) {
                q.z = Math.max(stop + q.d / 2, q.z - CHECKOUT.BELT_SPEED * dt);
                q.mesh.position.z = q.z;
                stop = q.z + q.d / 2 + CHECKOUT.GAP;
            }
            const q = this.items[0];
            const cashier = ln.staff && ln.staff.ped && !ln.staff.ped.isDead && ln.staff.ped.state === 'bar';
            if (q && cashier && q.z - q.d / 2 <= scanZ + 0.02) {
                ln.playerScan = 0.5;
                if ((this.scanT += dt) >= CHECKOUT.SCAN) this._scan(ln, q);
                else q.mesh.position.y = y0 + CHECKOUT.BELT_Y + 0.15 * Math.sin(this.scanT / CHECKOUT.SCAN * Math.PI);   // (lifted over the glass)
            } else if (ln.playerScan > 0) ln.playerScan = Math.max(0, ln.playerScan - dt);
        }
        this._drawHud();
    }
    _scan(ln, q) {
        this.items.shift();
        this.scanT = this.items.length && ln.self ? CHECKOUT.SELF_SCAN : 0;
        const n = this.scanned.length, y0 = this.s.y0;
        // onto the bagging carousel (staffed) / the bagging shelf (self), in a little pile
        const a = n * 2.4, r = 0.08 + (n % 3) * 0.06;
        if (ln.self) q.mesh.position.set(ln.kiosk.x - 0.55 + Math.cos(a) * r * 0.8, y0 + CHECKOUT.SELF_Y + Math.floor(n / 6) * 0.12, ln.kiosk.z + Math.sin(a) * r);
        else { const b = ln.belt; q.mesh.position.set((b.x0 + b.x1) / 2 - 0.1 + Math.cos(a) * r, y0 + CHECKOUT.BAG_Y + Math.floor(n / 6) * 0.12, b.z0 - 0.4 + Math.sin(a) * r); }
        q.mesh.rotation.y = a;
        this.scanned.push(q);
        if (this.s._sound) this.s._sound('scan', 1);
        if (!this.items.length && ln.self && this.s.hooks.toast) this.s.hooks.toast('"Please place the item in the bagging area." Done: E to pay.', 2200);
    }

    _drawHud() {
        if (typeof document === 'undefined') return;
        if (!this.hud) {
            this.hud = document.createElement('div');
            this.hud.style.cssText = 'position:fixed;right:16px;top:150px;width:250px;z-index:60;pointer-events:none;background:rgba(255,255,255,0.94);color:#1a1a1a;'
                + 'border-radius:8px;padding:10px 12px;font:12px/1.45 "Segoe UI",Roboto,Arial,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,0.3);display:none';
            document.body.appendChild(this.hud);
        }
        if (!this.lane) { if (this.hud.style.display !== 'none') this.hud.style.display = 'none'; return; }
        const t = this.total();
        const rows = this.scanned.slice(-9).map((q) => { const p = PRODUCT_BY_ID.get(q.id); return `<div style="display:flex;justify-content:space-between;gap:8px"><span style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${p ? p.name : q.id}</span><span>$${p ? p.price.toFixed(2) : '0.00'}</span></div>`; }).join('');
        const html = `<div style="font-weight:700;color:#0071ce;font-size:14px">${this.lane.self ? 'Self-Checkout' : `Lane ${this.lane.n}`}</div>`
            + (this.scanned.length > 9 ? `<div style="opacity:0.6">... ${this.scanned.length - 9} more</div>` : '') + rows
            + `<div style="border-top:1px solid #ccc;margin-top:4px;padding-top:4px">Tax $${t.tax.toFixed(2)}</div><div style="font-weight:700;font-size:14px">Total $${t.total.toFixed(2)}</div>`
            + (this.items.length ? `<div style="opacity:0.7">${this.items.length} to scan</div>` : '');
        if (html !== this._html) { this.hud.innerHTML = html; this._html = html; }
        if (this.hud.style.display !== 'block') this.hud.style.display = 'block';
    }
}
