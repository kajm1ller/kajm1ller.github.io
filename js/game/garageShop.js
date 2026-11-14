/**
 * js/game/garageShop.js
 *
 * The garage's two screens (DOM panels over the game, pointer freed, keys kept off the game while open; Esc closes):
 *   - PartsHound, the parts website on the workbench laptop: the 200 parts by category, search, "fits the car in
 *     the garage" (carParts.js fits: a part that doesn't fit says why), a cart, checkout from your wallet; the order
 *     comes to the garage as boxes (garage.js order).
 *   - the parts shelf: what you have (from the shop or taken off cars), with their condition and whether they go on
 *     the car in here; pick one to hold it (garage.js take).
 */
import { PARTS, PART, CONSUMABLES, fits, shopOnly } from './carParts.js';

const CATS = [
    ['engine', 'Engine', ['pistons', 'head', 'headGasket', 'camshaft', 'timing', 'intake', 'header', 'oilFilter']],
    ['fuel', 'Fuel & air', ['fuelDelivery', 'fuelPump', 'airFilter', 'turbo', 'intercooler']],
    ['ignition', 'Ignition & electrics', ['sparkPlugs', 'ignition', 'ecu', 'battery', 'alternator', 'starter']],
    ['cooling', 'Cooling', ['radiator', 'waterPump', 'thermostat', 'hoses', 'fanBelt']],
    ['drive', 'Drivetrain', ['clutch', 'flywheel', 'gearbox', 'driveshaft', 'axles', 'differential']],
    ['brakes', 'Brakes', ['pads', 'discs', 'brakeMaster']],
    ['chassis', 'Suspension', ['shocks', 'springs', 'swaybar']],
    ['wheels', 'Wheels & tyres', ['wheel', 'tyre']],
    ['exhaust', 'Exhaust', ['catalytic', 'muffler', 'exhaustPipe']],
    ['ev', 'Electric drive', ['motor', 'inverter', 'pack']],
    ['nos', 'Nitrous', ['nitrous']],
    ['aero', 'Spoilers & aero', ['spoiler', 'aero']],
    ['flight', 'Flight & rockets', ['liftFans', 'flightCore', 'flightComp', 'wings', 'thrusters', 'glideKit', 'rockets']],
    ['space', 'Space program', ['spaceDrive', 'heatShield']],
    ['fluids', 'Fluids', []]
];
const TIER_TAG = { oem: 'OEM', sport: 'Sport', race: 'Race', value: 'Value', heavy: 'Heavy duty', ev: 'EV', track: 'Racing', nos: 'Racing', sky: 'Flight' };

export class GarageShop {
    constructor(garage) {
        this.g = garage;
        this.cart = [];
        this.cat = 'engine';
        this.q = '';
        this.onlyFits = true;
        this.el = null;
        this._keys = (e) => {
            if (!this.el) return;
            if (e.type === 'keydown' && e.key === 'Escape') { this.close(); }
            if (e.type === 'keydown' && this.mode === 'shelf' && /^[1-9]$/.test(e.key)) { const i = +e.key - 1; const list = this._shelfList(); if (list[i]) this._takeFromShelf(list[i].i); }
            // (typing in the search box still types; nothing reaches the game)
            if (e.target && e.target.tagName === 'INPUT') { e.stopImmediatePropagation(); return; }
            e.stopImmediatePropagation();
            if (e.type === 'keydown' && e.key !== 'Escape') e.preventDefault();
        };
    }

    get isOpen() { return !!this.el; }

    _frame(title, accent) {
        this.close();
        const el = document.createElement('div');
        el.id = 'garage-shop';
        el.style.cssText = 'position:fixed;inset:6% 10%;background:#f6f7f4;color:#1d2420;border-radius:12px;box-shadow:0 10px 50px rgba(0,0,0,.5);z-index:3000;font:14px/1.4 system-ui,Segoe UI,Arial,sans-serif;display:flex;flex-direction:column;overflow:hidden;';
        el.innerHTML = `<div style="display:flex;align-items:center;gap:14px;padding:10px 16px;background:${accent};color:#fff">
            <div style="font:bold 22px Georgia,serif;letter-spacing:.5px">${title}</div><div id="gs-sub" style="opacity:.85;flex:1"></div>
            <div id="gs-money" style="font-weight:bold"></div><button id="gs-x" style="border:0;background:rgba(255,255,255,.2);color:#fff;font-size:18px;border-radius:6px;padding:2px 10px;cursor:pointer">✕</button></div>
            <div id="gs-body" style="flex:1;display:flex;min-height:0"></div>`;
        document.body.appendChild(el);
        el.querySelector('#gs-x').onclick = () => this.close();
        el.addEventListener('mousedown', (e) => e.stopPropagation());
        el.addEventListener('wheel', (e) => e.stopPropagation());
        this.el = el;
        for (const t of ['keydown', 'keyup']) window.addEventListener(t, this._keys, true);
        if (document.exitPointerLock) document.exitPointerLock();
        if (this.g.hooks.uiOpen) this.g.hooks.uiOpen(true);
        this._money();
        return el;
    }
    close() {
        if (!this.el) return;
        this.el.remove();
        this.el = null;
        for (const t of ['keydown', 'keyup']) window.removeEventListener(t, this._keys, true);
        if (this.g.hooks.uiOpen) this.g.hooks.uiOpen(false);
    }
    _money() { const m = this.el && this.el.querySelector('#gs-money'); if (m && this.g.wallet) m.textContent = '$' + this.g.wallet.balance.toFixed(2); }

    // ------------------------------------------------------------------ the website ----
    open() {
        this.mode = 'shop';
        const el = this._frame('PartsHound', '#0f5a3e');
        const car = this.g.car && this.g.car.mech;
        el.querySelector('#gs-sub').textContent = car ? `Shopping for: ${car.platform.name} (${car.platform.family.toUpperCase()}, ${car.platform.layout}, ${car.platform.bolt})` : 'No car in the garage: everything shown';
        const body = el.querySelector('#gs-body');
        body.innerHTML = `<div id="gs-cats" style="width:190px;background:#e8ece6;padding:10px;overflow:auto"></div>
            <div style="flex:1;display:flex;flex-direction:column;min-width:0">
              <div style="display:flex;gap:10px;align-items:center;padding:10px;border-bottom:1px solid #d5dbd3">
                <input id="gs-q" placeholder="Search parts..." style="flex:1;padding:7px 10px;border:1px solid #bcc6bd;border-radius:6px;font-size:14px">
                <label style="white-space:nowrap"><input type="checkbox" id="gs-fit" ${this.onlyFits ? 'checked' : ''}> Fits my car</label>
              </div>
              <div id="gs-list" style="flex:1;overflow:auto;padding:10px;display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px;align-content:start"></div>
            </div>
            <div style="width:250px;background:#fff;border-left:1px solid #d5dbd3;display:flex;flex-direction:column">
              <div style="padding:10px;font-weight:bold">Cart</div><div id="gs-cart" style="flex:1;overflow:auto;padding:0 10px"></div>
              <div style="padding:10px;border-top:1px solid #e3e7e2"><div id="gs-total" style="font-weight:bold;margin-bottom:6px"></div>
              <button id="gs-buy" style="width:100%;padding:9px;border:0;border-radius:6px;background:#f2a900;color:#222;font-weight:bold;font-size:15px;cursor:pointer">Place order</button>
              <div style="opacity:.6;font-size:12px;margin-top:6px">Delivered to your garage in under a minute.</div></div>
            </div>`;
        const cats = body.querySelector('#gs-cats');
        cats.innerHTML = CATS.map(([id, name]) => `<div data-c="${id}" style="padding:7px 9px;border-radius:6px;cursor:pointer;margin-bottom:2px">${name}</div>`).join('');
        cats.onclick = (e) => { const c = e.target.closest('[data-c]'); if (c) { this.cat = c.dataset.c; this.q = ''; body.querySelector('#gs-q').value = ''; this._list(); } };
        body.querySelector('#gs-q').oninput = (e) => { this.q = e.target.value.toLowerCase(); this._list(); };
        body.querySelector('#gs-fit').onchange = (e) => { this.onlyFits = e.target.checked; this._list(); };
        body.querySelector('#gs-buy').onclick = () => this._checkout();
        body.querySelector('#gs-list').onclick = (e) => { const b = e.target.closest('[data-add]'); if (b) { const v = b.dataset.add; this.cart.push(v.startsWith('cons:') ? { cons: v.slice(5) } : { id: v }); this._cart(); } };
        body.querySelector('#gs-cart').onclick = (e) => { const b = e.target.closest('[data-rm]'); if (b) { this.cart.splice(+b.dataset.rm, 1); this._cart(); } };
        this._list();
        this._cart();
    }

    _list() {
        if (!this.el) return;
        const car = this.g.car && this.g.car.mech;
        const box = this.el.querySelector('#gs-list');
        for (const d of this.el.querySelectorAll('[data-c]')) d.style.background = d.dataset.c === this.cat && !this.q ? '#c7dccd' : '';
        if (this.cat === 'fluids' && !this.q) {
            box.innerHTML = Object.entries(CONSUMABLES).map(([k, c]) => this._card(c.name, 'Garage supplies', '', c.price, true, '', 'cons:' + k, `You have ${this.g.cons[k] || 0}`)).join('');
            return;
        }
        const kinds = (CATS.find((c) => c[0] === this.cat) || CATS[0])[2];
        // (paint, seats, panels and cages are the auto shop's: not sold here)
        let list = PARTS.filter((p) => !shopOnly(p) && (this.q ? (p.name + ' ' + p.brand + ' ' + p.kind).toLowerCase().includes(this.q) : kinds.includes(p.kind)));
        const fitOf = (p) => (car ? fits(p, car.platform) : { ok: true, why: '' });
        if (this.onlyFits && car) list = list.filter((p) => fitOf(p).ok);
        box.innerHTML = list.length ? list.map((p) => {
            const f = fitOf(p);
            const st = p.stats, bits = [];
            if (st.power && st.power !== 1) bits.push(`${st.power > 1 ? '+' : ''}${Math.round((st.power - 1) * 100)}% power`);
            if (st.boostMax && p.kind === 'turbo') bits.push(`up to ${st.boostMax} bar`);
            if (st.flow && p.kind !== 'waterPump') bits.push(`flow ${st.flow}x`);
            if (st.cap) bits.push(`holds ${st.cap} Nm`);
            if (st.grip && st.grip !== 1) bits.push(`grip ${st.grip > 1 ? '+' : ''}${Math.round((st.grip - 1) * 100)}%`);
            if (st.cool && st.cool !== 1) bits.push(`cooling ${st.cool}x`);
            if (st.mu && st.mu !== 1) bits.push(`bite ${st.mu}x`);
            if (st.tunable) bits.push('tunable: mixture, timing, boost, rev limit');
            if (st.adjustable) bits.push('adjustable');
            if (st.knock) bits.push('knock resistant');
            if (st.heatMax) bits.push(`to ${st.heatMax} °C`);
            if (st.carb) bits.push('mixture screw');
            if (st.dist) bits.push('turn it to set the timing');
            if (st.shot) bits.push(`+${Math.round(st.shot * 100)}% power on O / Alt`);
            if (st.df) bits.push(`downforce +${Math.round(st.df * 100)}%`);
            if (st.kg) bits.push(`${st.kg > 0 ? '+' : ''}${Math.round(st.kg)} kg`);
            if (st.glide) bits.push('bank & glide (needs wings)');
            if (st.push) bits.push(`rockets: +${Math.round(st.push * 3.6)} km/h`);
            if (['liftFans', 'flightCore', 'flightComp'].includes(p.kind)) bits.push('flying needs fans, a core and a computer');
            return this._card(p.name, p.brand, TIER_TAG[p.tier] || '', p.price, f.ok, f.ok ? '' : 'Doesn\'t fit: ' + f.why, p.id, bits.join(' · '));
        }).join('') : '<div style="opacity:.6;padding:20px">Nothing here fits this car. Untick "Fits my car" to see everything.</div>';
    }
    _card(name, brand, tag, price, ok, why, key, info) {
        return `<div style="background:#fff;border:1px solid #dde3db;border-radius:8px;padding:9px;display:flex;flex-direction:column;gap:4px;${ok ? '' : 'opacity:.6'}">
            <div style="font-weight:600">${name}</div>
            <div style="font-size:12px;opacity:.7">${brand}${tag ? ' · <span style="background:#e3efe6;border-radius:4px;padding:0 5px">' + tag + '</span>' : ''}</div>
            ${info ? `<div style="font-size:12px;color:#335">${info}</div>` : ''}
            ${why ? `<div style="font-size:12px;color:#b33">${why}</div>` : ok && key && !key.startsWith('cons:') && this.g.car ? '<div style="font-size:12px;color:#287a3e">✓ Fits your car</div>' : ''}
            <div style="display:flex;align-items:center;justify-content:space-between;margin-top:auto"><b>$${price.toFixed(2)}</b>
            <button data-add="${key}" style="border:0;border-radius:5px;background:#0f5a3e;color:#fff;padding:5px 10px;cursor:pointer">Add to cart</button></div></div>`;
    }
    _price(it) { return it.cons ? CONSUMABLES[it.cons].price : PART[it.id].price; }
    _cart() {
        if (!this.el) return;
        const c = this.el.querySelector('#gs-cart');
        c.innerHTML = this.cart.length ? this.cart.map((it, i) => `<div style="display:flex;justify-content:space-between;gap:6px;padding:5px 0;border-bottom:1px solid #eef"><span style="font-size:13px">${it.cons ? CONSUMABLES[it.cons].name : PART[it.id].name}</span><span style="white-space:nowrap">$${this._price(it).toFixed(0)} <a data-rm="${i}" style="cursor:pointer;color:#b33">✕</a></span></div>`).join('') : '<div style="opacity:.5">Empty</div>';
        const sub = this.cart.reduce((n, it) => n + this._price(it), 0), ship = this.cart.length ? 9.99 : 0;
        this.el.querySelector('#gs-total').textContent = `Total: $${(sub + ship).toFixed(2)}${ship ? ' (incl. $9.99 shipping)' : ''}`;
    }
    _checkout() {
        if (!this.cart.length) return;
        const total = this.cart.reduce((n, it) => n + this._price(it), 0) + 9.99;
        if (!this.g.wallet || !this.g.wallet.spend(total, 'PartsHound order')) { this._flash('Card declined: not enough money', '#b33'); return; }
        this.g.order(this.cart.slice());
        this.g._sound('buy');
        this._flash(`Order placed! ${this.cart.length} item${this.cart.length > 1 ? 's' : ''} on the way to your garage.`, '#287a3e');
        this.cart = [];
        this._cart();
        this._money();
    }
    _flash(t, c) {
        const d = document.createElement('div');
        d.textContent = t;
        d.style.cssText = `position:absolute;left:50%;top:70px;transform:translateX(-50%);background:${c};color:#fff;padding:8px 14px;border-radius:6px;font-weight:600;z-index:2`;
        this.el.appendChild(d);
        setTimeout(() => d.remove(), 2500);
    }

    // ------------------------------------------------------------------ the shelf ----
    openShelf() {
        this.mode = 'shelf';
        const el = this._frame('Parts shelf', '#5a4a2e');
        el.style.inset = '14% 26%';
        el.querySelector('#gs-sub').textContent = 'Pick a part to carry to the car';
        this._shelf();
    }
    _shelfList() {
        const car = this.g.car && this.g.car.mech;
        return this.g.stock.map((s, i) => ({ s, i, p: PART[s.id], f: car ? fits(PART[s.id], car.platform) : { ok: true, why: '' } }))
            .sort((a, b) => (b.f.ok - a.f.ok) || a.p.kind.localeCompare(b.p.kind));
    }
    _shelf() {
        const body = this.el.querySelector('#gs-body');
        const list = this._shelfList();
        const cons = Object.entries(CONSUMABLES).map(([k, c]) => `${c.name}: <b>${this.g.cons[k] || 0}</b>`).join(' · ');
        body.innerHTML = `<div style="flex:1;overflow:auto;padding:12px">
            <div style="font-size:12px;opacity:.75;margin-bottom:8px">${cons}</div>
            ${list.length ? list.map((x, n) => `<div data-take="${x.i}" style="display:flex;align-items:center;gap:10px;padding:8px;border-radius:6px;cursor:pointer;border:1px solid #e3e0d8;margin-bottom:6px;background:#fff;${x.f.ok ? '' : 'opacity:.55'}">
                <span style="width:22px;text-align:center;font-weight:bold;opacity:.6">${n < 9 ? n + 1 : ''}</span>
                <span style="flex:1"><b>${x.p.name}</b><br><span style="font-size:12px;opacity:.7">${x.p.brand}${x.f.ok ? '' : ' · doesn\'t fit: ' + x.f.why}${shopOnly(x.p) ? ' · the auto shop fits this' : ''}</span></span>
                <span style="color:${x.s.cond > 0.6 ? '#287a3e' : x.s.cond > 0.25 ? '#a77a00' : '#b33'};font-weight:bold">${Math.round(x.s.cond * 100)}%</span>
                <span data-bin="${x.i}" title="Throw away" style="color:#b33;padding:0 4px">🗑</span></div>`).join('') : '<div style="opacity:.6">The shelf is empty. Order parts on the laptop, or take some off a car.</div>'}
        </div>`;
        body.onclick = (e) => {
            const bin = e.target.closest('[data-bin]');
            if (bin) { this.g.stock.splice(+bin.dataset.bin, 1); this.g.dirty(); this._shelf(); return; }
            const t = e.target.closest('[data-take]');
            if (t) this._takeFromShelf(+t.dataset.take);
        };
    }
    _takeFromShelf(i) {
        if (this.g.take(i)) this.close();
    }
}
