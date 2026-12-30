/**
 * js/game/weaponWheel.js
 *
 * Weapon wheel and weapon HUD.
 *
 * - Hold Tab: the wheel opens at the top of the screen with one segment per kind of weapon
 *   (fists, pistols, SMGs, rifles, shotguns, snipers, heavy, spray can, drugs). Point the mouse at a
 *   segment, scroll to change which weapon of that kind it offers, and let go of Tab (or click)
 *   to hold it. The game keeps the pointer locked, so the wheel follows mouse movement with its
 *   own cursor; with a free mouse (or on a touch screen) the segments are simply clicked.
 * - Along the bottom of the screen, the inventory: everything carried (every weapon with the
 *   rounds in its magazine, the ammunition), clickable to hold a weapon.
 * - Bottom right while playing: the held weapon's icon, name, rounds, fire mode and reload progress. Along the bottom,
 *   for a few seconds after you change to it, what its keys do (setting `hints`).
 */

import { getItemDef } from './items.js';
import { itemIcon } from './guns.js';
import { keysHtml } from './ui.js';

export const WHEEL_SEGMENTS = Object.freeze([
    { label: 'Fists', match: (d) => d.kind === 'hands' },
    { label: 'Pistols', match: (d) => d.category === 'Pistol' },
    { label: 'SMGs', match: (d) => d.category === 'SMG' },
    { label: 'Rifles', match: (d) => d.category === 'Rifle' },
    { label: 'Shotguns', match: (d) => d.category === 'Shotgun' },
    { label: 'Snipers', match: (d) => d.category === 'Sniper' },
    { label: 'Heavy', match: (d) => d.category === 'Heavy' },
    { label: 'Tools', match: (d) => d.kind === 'tool' },
    { label: 'Drugs', match: (d) => d.kind === 'drug' },
    { label: 'Things', match: (d) => d.kind === 'thing' },   // (picked up: looseThings.js)
    { label: 'Psychic', match: (d) => d.kind === 'psychic' }
]);

const R_OUT = 270, R_IN = 96;

const HELP_SECONDS = 7;

const CSS = `
#ww-hud { display: flex; align-items: center; gap: 14px; justify-content: flex-end; }
#ww-hud img { width: 104px; height: 42px; object-fit: contain; object-position: right center; filter: drop-shadow(0 1px 1px rgba(0,0,0,0.7)); }
#ww-hud .ww-name { font: 600 15px/1.2 var(--ui-font); }
#ww-hud .ww-mode { font: 500 13px/1.2 var(--ui-font); color: #d3d7dc; text-transform: capitalize; }
#ww-hud .ww-ammo { font: 600 40px/0.9 var(--ui-num); font-variant-numeric: tabular-nums; }
#ww-hud .ww-ammo small { margin-left: 5px; font-size: 22px; color: #d3d7dc; }
#ww-hud .ww-ammo.low { color: var(--ui-bad); }
#ww-reload { height: 4px; margin: 8px 0 0 auto; width: 230px; background: rgba(17,19,22,0.6); border-radius: 2px; overflow: hidden; display: none; }
#ww-reload > div { height: 100%; width: 0; background: var(--ui-accent); }
#ww-overlay { position: fixed; inset: 0; z-index: 320; display: none; user-select: none;
    background: rgba(12,13,15,0.55); font: 500 14px/1.3 var(--ui-font); color: var(--ui-fg); }
#ww-wheel { position: absolute; left: 50%; top: 24px; width: ${R_OUT * 2}px; height: ${R_OUT * 2}px; transform-origin: 50% 0; transform: translateX(-50%); }
#ww-wheel svg { position: absolute; inset: 0; overflow: visible; }
#ww-wheel path { fill: rgba(17,19,22,0.9); cursor: pointer; }
#ww-wheel path.empty { fill: rgba(17,19,22,0.55); }
#ww-wheel path.held { fill: #30343a; }
#ww-wheel path.hover { fill: var(--ui-fg); }
.ww-seg { position: absolute; width: 116px; transform: translate(-50%, -50%); text-align: center; pointer-events: none; }
.ww-seg.hover { color: var(--ui-ink); }
.ww-seg.empty { color: #868d96; }
.ww-seg.hover img { filter: brightness(0.12); }
.ww-seg.hover img.colour { filter: none; }
.ww-seg img { width: 96px; height: 38px; object-fit: contain; display: block; margin: 3px auto; }
.ww-seg .ww-cat { font-size: 13px; }
.ww-seg .ww-gun { font-size: 14px; font-weight: 600; line-height: 1.15; }
#ww-center { position: absolute; left: 50%; top: 50%; width: ${R_IN * 2 - 14}px; transform: translate(-50%, -50%); text-align: center; pointer-events: none; text-shadow: var(--ui-lift); }
#ww-center .ww-cname { font-size: 17px; font-weight: 600; line-height: 1.15; }
#ww-center .ww-cammo { font: 600 26px/1.1 var(--ui-num); margin-top: 3px; font-variant-numeric: tabular-nums; }
#ww-center .ww-cstats { font-size: 13px; line-height: 1.25; margin-top: 3px; color: #d3d7dc; }
#ww-hint { position: absolute; left: 50%; transform: translateX(-50%); white-space: nowrap; text-shadow: var(--ui-lift); }
#ww-inv { position: absolute; left: 50%; bottom: 20px; transform: translateX(-50%); width: min(1240px, calc(100vw - 40px));
    box-sizing: border-box; background: var(--ui-bg-strong); border-radius: var(--ui-radius); padding: 12px 14px 14px; }
#ww-inv h3 { margin: 0 0 8px; font-size: 15px; font-weight: 600; }
#ww-inv .ww-grid { display: flex; flex-wrap: wrap; gap: 4px; }
.ww-slot { position: relative; width: 62px; height: 42px; border-radius: 3px; background: var(--ui-raised); cursor: pointer; }
.ww-slot.ammo { cursor: default; background: none; box-shadow: inset 0 0 0 1px var(--ui-line); }
.ww-slot.held { background: #434850; }
.ww-slot.hover { background: var(--ui-fg); color: var(--ui-ink); }
.ww-slot.hover img:not(.colour) { filter: brightness(0.12); }
.ww-slot img { position: absolute; left: 5px; top: 4px; width: 52px; height: 22px; object-fit: contain; }
.ww-slot span { position: absolute; right: 5px; bottom: 2px; font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }
.ww-slot span.empty { color: var(--ui-bad); }
#ww-cursor { position: absolute; width: 8px; height: 8px; margin: -4px 0 0 -4px; border-radius: 50%;
    background: var(--ui-accent); box-shadow: 0 0 0 1.5px var(--ui-ink); pointer-events: none; }
body.is-mobile #ww-cursor { display: none; }
`;

const SVG_NS = 'http://www.w3.org/2000/svg';

function sectorPath(i, n) {
    const a0 = -Math.PI / 2 + ((i - 0.5) / n) * Math.PI * 2 + 0.015;
    const a1 = -Math.PI / 2 + ((i + 0.5) / n) * Math.PI * 2 - 0.015;
    const c = R_OUT;
    const p = (r, a) => `${(c + Math.cos(a) * r).toFixed(1)} ${(c + Math.sin(a) * r).toFixed(1)}`;
    return `M ${p(R_IN, a0)} L ${p(R_OUT, a0)} A ${R_OUT} ${R_OUT} 0 0 1 ${p(R_OUT, a1)} L ${p(R_IN, a1)} A ${R_IN} ${R_IN} 0 0 0 ${p(R_IN, a0)} Z`;
}

export class WeaponWheel {
    /**
     * @param {Object} opts
     * @param {Inventory} opts.inventory
     * @param {HTMLElement} opts.hud element for the weapon HUD
     * @param {HTMLElement} [opts.helpEl] element for what its keys do
     * @param {Function} opts.reserveFor (gunDef) -> rounds of its ammo carried
     * @param {Function} [opts.onOpenChange] (open)
     */
    constructor(opts) {
        this.inv = opts.inventory;
        this.hud = opts.hud;
        this.reserveFor = opts.reserveFor || (() => 0);
        this.onOpenChange = opts.onOpenChange || null;
        this.isOpen = false;
        this.helpEl = opts.helpEl || null;
        this.help = [];
        this.helpStays = false;     // (always showing)
        this.choice = new Array(WHEEL_SEGMENTS.length).fill(-1);   // slot offered by each segment
        this.hoverSeg = -1;
        this.hoverSlot = -1;
        this.cursor = { x: 0, y: 0 };
        this._key = '';
        if (typeof document === 'undefined') return;
        if (!document.getElementById('ww-style')) {
            const st = document.createElement('style');
            st.id = 'ww-style';
            st.textContent = CSS;
            document.head.appendChild(st);
        }
        this._buildOverlay();
        this.inv.onChange(() => this.render(true));
    }

    // ------------------------------------------------------------------ inventory queries

    /** Inventory slots holding weapons of segment i, in slot order. */
    segmentSlots(i) {
        const seg = WHEEL_SEGMENTS[i];
        const out = [];
        this.inv.slots.forEach((s, idx) => {
            const d = s && getItemDef(s.id);
            if (d && d.hotbar !== false && seg.match(d)) out.push(idx);
        });
        return out;
    }

    /** The slot segment i offers right now (its last choice, else its first weapon), or -1. */
    segmentSlot(i) {
        const slots = this.segmentSlots(i);
        if (!slots.length) return -1;
        return slots.includes(this.choice[i]) ? this.choice[i] : slots[0];
    }

    segmentOfSlot(slot) {
        const s = this.inv.slots[slot];
        const d = s && getItemDef(s.id);
        if (!d) return 0;
        return Math.max(0, WHEEL_SEGMENTS.findIndex((g) => g.match(d)));
    }

    /**
     * Number keys: hold segment i's weapon; pressing the key of the segment already held moves on
     * to the next weapon of that kind.
     * @returns {number} the slot now held, or -1
     */
    selectSegment(i) {
        const slots = this.segmentSlots(i);
        if (!slots.length) return -1;
        let slot = this.segmentSlot(i);
        if (this.segmentOfSlot(this.inv.selected) === i && slots.includes(this.inv.selected)) {
            slot = slots[(slots.indexOf(this.inv.selected) + 1) % slots.length];
        }
        this.choice[i] = slot;
        this.inv.select(slot);
        return slot;
    }

    // ------------------------------------------------------------------ HUD

    /** What the keys do with the thing in your hand: [[key, what], ...]. Shown for a while when it changes. */
    setHelp(list) {
        const key = JSON.stringify(list);
        if (key === this._helpKey) return;
        this._helpKey = key;
        this.help = list;
        if (this.helpEl) this.helpEl.innerHTML = keysHtml(list);
        this.showHelp();
    }
    showHelp() {
        if (!this.helpEl) return;
        this.helpEl.classList.remove('away');
        clearTimeout(this._helpT);
        if (!this.helpStays) this._helpT = setTimeout(() => this.helpEl.classList.add('away'), HELP_SECONDS * 1000);
    }

    /** Reload bar: 0..1 while reloading, < 0 hides it. */
    setReload(p) {
        if (!this.reloadBar) return;
        this.reloadBar.parentElement.style.display = p >= 0 ? 'block' : 'none';
        if (p >= 0) this.reloadBar.style.width = `${Math.round(p * 100)}%`;
    }

    _ammoText(stack, def) {
        return `${stack.data.mag} / ${this.reserveFor(def)}`;
    }

    /** Redraws the bottom HUD (only when something on it changed, unless forced). */
    render(force = false) {
        if (!this.hud) return;
        const held = this.inv.selectedItem();
        const def = held ? getItemDef(held.id) : getItemDef('hands');
        const isGun = def && def.kind === 'gun';
        const isDrug = def && def.kind === 'drug';
        const key = `${def ? def.id : ''}|${isGun ? this._ammoText(held, def) : ''}|${isDrug ? held.count : ''}|${held ? held.data.mode : ''}`;
        if (!force && key === this._key) return;
        this._key = key;
        const row = document.createElement('div');
        row.id = 'ww-hud';
        const img = document.createElement('img');
        img.src = itemIcon(def ? def.id : 'hands', 168, 68);
        img.alt = '';
        const words = document.createElement('div');
        const line = (cls, text) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; words.appendChild(d); };
        line('ww-name', def ? def.name : 'Hands');
        row.append(words, img);
        if (isGun) {
            line('ww-mode', held.data.mode || def.mode);
            const ammo = document.createElement('div');
            ammo.className = 'ww-ammo' + (held.data.mag <= Math.ceil(def.magSize * 0.25) ? ' low' : '');
            const rest = document.createElement('small');
            rest.textContent = this.reserveFor(def);
            ammo.append(String(held.data.mag), rest);
            row.appendChild(ammo);
        } else if (isDrug) {
            const left = document.createElement('div');
            left.className = 'ww-ammo';
            left.textContent = held.count;
            row.appendChild(left);
        }
        const reload = document.createElement('div');
        reload.id = 'ww-reload';
        const fill = document.createElement('div');
        reload.appendChild(fill);
        this.reloadBar = fill;
        this.hud.replaceChildren(row, reload);
        if (this.isOpen) this._renderOverlay();
    }

    // ------------------------------------------------------------------ wheel

    _buildOverlay() {
        const o = document.createElement('div');
        o.id = 'ww-overlay';
        const wheel = document.createElement('div');
        wheel.id = 'ww-wheel';
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('viewBox', `0 0 ${R_OUT * 2} ${R_OUT * 2}`);
        this.paths = WHEEL_SEGMENTS.map((_, i) => {
            const path = document.createElementNS(SVG_NS, 'path');
            path.setAttribute('d', sectorPath(i, WHEEL_SEGMENTS.length));
            path.addEventListener('mouseenter', () => this._hover(i, -1));
            path.addEventListener('click', (e) => {
                e.stopPropagation();
                this._hover(i, -1);
                this.close(true);
            });
            path.addEventListener('wheel', (e) => {
                e.preventDefault();
                this.scroll(e.deltaY > 0 ? 1 : -1);
            }, { passive: false });
            svg.appendChild(path);
            return path;
        });
        wheel.appendChild(svg);
        this.segEls = WHEEL_SEGMENTS.map((_, i) => {
            const el = document.createElement('div');
            el.className = 'ww-seg';
            const a = -Math.PI / 2 + (i / WHEEL_SEGMENTS.length) * Math.PI * 2;
            const r = (R_IN + R_OUT) / 2 + 4;
            el.style.left = `${R_OUT + Math.cos(a) * r}px`;
            el.style.top = `${R_OUT + Math.sin(a) * r}px`;
            wheel.appendChild(el);
            return el;
        });
        this.centerEl = document.createElement('div');
        this.centerEl.id = 'ww-center';
        wheel.appendChild(this.centerEl);
        this.wheelEl = wheel;
        const hint = document.createElement('div');
        hint.id = 'ww-hint';
        hint.textContent = 'Point at a kind, scroll for another of it, let go of Tab to hold it';
        const inv = document.createElement('div');
        inv.id = 'ww-inv';
        this.invEl = inv;
        this.cursorEl = document.createElement('div');
        this.cursorEl.id = 'ww-cursor';
        o.append(wheel, hint, inv, this.cursorEl);
        this.hintEl = hint;
        window.addEventListener('resize', () => { if (this.isOpen) this._layout(); });
        o.addEventListener('mousedown', (e) => e.stopPropagation());
        o.addEventListener('mousemove', (e) => {
            if (!document.pointerLockElement) this.setCursor(e.clientX, e.clientY);
        });
        // A click on the backdrop (not on a weapon) just closes the wheel
        o.addEventListener('click', (e) => {
            if (e.target === o) this.close(false);
        });
        document.body.appendChild(o);
        this.overlay = o;
    }

    open() {
        if (!this.overlay || this.isOpen) return;
        this.isOpen = true;
        this.overlay.style.display = 'block';
        this.cursorEl.style.opacity = 0;      // (till the mouse moves: it starts on the words in the middle)
        this._renderOverlay();
        this._layout();
        // Start with the held weapon highlighted
        const seg = this.segmentOfSlot(this.inv.selected);
        if (this.inv.selectedItem()) this.choice[seg] = this.inv.selected;
        const r = this.wheelEl.getBoundingClientRect();
        this.cursor.x = r.left + r.width / 2;
        this.cursor.y = r.top + r.height / 2;
        this.hoverSeg = -1;
        this.hoverSlot = -1;
        this._renderOverlay();
        this._placeCursor();
        if (this.onOpenChange) this.onOpenChange(true);
    }

    /** Closes the wheel, holding the highlighted weapon if `equip`. */
    close(equip = true) {
        if (!this.isOpen) return;
        if (equip) {
            let slot = -1;
            if (this.hoverSlot >= 0) slot = this.hoverSlot;
            else if (this.hoverSeg >= 0) slot = this.segmentSlot(this.hoverSeg);
            if (slot >= 0) {
                this.choice[this.segmentOfSlot(slot)] = slot;
                this.inv.select(slot);
            }
        }
        this.isOpen = false;
        this.overlay.style.display = 'none';
        if (this.onOpenChange) this.onOpenChange(false);
    }

    toggle() {
        if (this.isOpen) this.close(true);
        else this.open();
    }

    /** How much bigger things are on this screen than on a 1080p one (styles/game-ui.css). */
    _fit() { return parseFloat(document.documentElement.style.getPropertyValue('--ui-fit')) || 1; }

    /** Wheel at the top, sized to the room left above the inventory along the bottom. */
    _layout() {
        const invH = this.invEl.getBoundingClientRect().height;
        const room = Math.min(window.innerHeight - invH - 24 - 20 - 48, window.innerWidth - 32);
        const scale = Math.max(0.45, Math.min(this._fit(), room / (R_OUT * 2)));
        this.wheelEl.style.transform = `translateX(-50%) scale(${scale})`;
        this.hintEl.style.top = `${(24 + R_OUT * 2 * scale + 12) / this._fit()}px`;
    }

    /** Pointer-locked mouse movement moves the wheel's own cursor. */
    moveCursor(dx, dy) {
        if (!this.isOpen) return;
        this.cursorEl.style.opacity = 1;
        this.cursor.x = Math.max(0, Math.min(window.innerWidth, this.cursor.x + dx));
        this.cursor.y = Math.max(0, Math.min(window.innerHeight, this.cursor.y + dy));
        this._placeCursor();
        this._hoverFromCursor();
    }

    setCursor(x, y) {
        this.cursorEl.style.opacity = 1;
        this.cursor.x = x;
        this.cursor.y = y;
        this._placeCursor();
        this._hoverFromCursor();
    }

    /** Scroll wheel: the hovered segment offers its next / previous weapon. */
    scroll(delta) {
        const i = this.hoverSeg >= 0 ? this.hoverSeg : this.segmentOfSlot(this.inv.selected);
        const slots = this.segmentSlots(i);
        if (slots.length < 2) return;
        const cur = slots.indexOf(this.segmentSlot(i));
        this.choice[i] = slots[(cur + delta + slots.length) % slots.length];
        this.hoverSeg = i;
        this.hoverSlot = -1;
        this._renderOverlay();
    }

    /** Mouse click while open: hold what's highlighted. */
    click() {
        this.close(true);
    }

    _placeCursor() {
        if (this.cursorEl) {
            this.cursorEl.style.left = `${this.cursor.x}px`;
            this.cursorEl.style.top = `${this.cursor.y}px`;
        }
    }

    _hoverFromCursor() {
        const r = this.wheelEl.getBoundingClientRect();
        const scale = r.width / (R_OUT * 2);
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const dx = this.cursor.x - cx, dy = this.cursor.y - cy;
        const d = Math.hypot(dx, dy) / scale;
        let seg = -1, slot = -1;
        if (d > R_IN * 0.6 && d < R_OUT * 1.35) {
            const a = Math.atan2(dy, dx) + Math.PI / 2;
            const n = WHEEL_SEGMENTS.length;
            seg = ((Math.round((a / (Math.PI * 2)) * n) % n) + n) % n;
        } else if (d >= R_OUT * 1.35) {
            for (const el of this.invEl.querySelectorAll('.ww-slot[data-slot]')) {
                const b = el.getBoundingClientRect();
                if (this.cursor.x >= b.left && this.cursor.x <= b.right && this.cursor.y >= b.top && this.cursor.y <= b.bottom) {
                    slot = +el.dataset.slot;
                    break;
                }
            }
        }
        // Moving the cursor off everything keeps the last highlight (like a flicked stick)
        if (seg >= 0 || slot >= 0) this._hover(seg, slot);
    }

    _hover(seg, slot) {
        if (seg === this.hoverSeg && slot === this.hoverSlot) return;
        this.hoverSeg = seg;
        this.hoverSlot = slot;
        this._renderOverlay();
    }

    _renderOverlay() {
        if (!this.overlay) return;
        const held = this.inv.selected;
        WHEEL_SEGMENTS.forEach((seg, i) => {
            const slot = this.segmentSlot(i);
            const slots = this.segmentSlots(i);
            const path = this.paths[i];
            path.classList.toggle('hover', i === this.hoverSeg && this.hoverSlot < 0);
            path.classList.toggle('held', slot >= 0 && slot === held);
            path.classList.toggle('empty', slot < 0);
            const el = this.segEls[i];
            el.className = 'ww-seg' + (i === this.hoverSeg && this.hoverSlot < 0 ? ' hover' : '') + (slot < 0 ? ' empty' : '');
            el.replaceChildren();
            if (slot < 0) { const cat = document.createElement('div'); cat.className = 'ww-cat'; cat.textContent = seg.label; el.appendChild(cat); return; }
            const st = this.inv.slots[slot];
            const def = getItemDef(st.id);
            const img = document.createElement('img');
            img.src = itemIcon(def.id, 200, 80);
            if (def.kind === 'drug' || def.kind === 'psychic' || def.kind === 'thing') img.className = 'colour';
            img.alt = '';
            const name = document.createElement('div');
            name.className = 'ww-gun';
            name.textContent = def.name;
            el.append(img, name);
        });

        // Centre: what release / click would hold
        let focus = -1;
        if (this.hoverSlot >= 0) focus = this.hoverSlot;
        else if (this.hoverSeg >= 0) focus = this.segmentSlot(this.hoverSeg);
        else focus = held;
        const st = focus >= 0 ? this.inv.slots[focus] : null;
        const def = st ? getItemDef(st.id) : getItemDef('hands');
        this.centerEl.replaceChildren();
        const kind = this.segmentOfSlot(focus), of = this.segmentSlots(kind);
        if (focus >= 0) {
            const ck = document.createElement('div');
            ck.className = 'ww-cstats';
            ck.textContent = WHEEL_SEGMENTS[kind].label + (of.length > 1 ? ` ${of.indexOf(focus) + 1} of ${of.length}` : '');
            this.centerEl.appendChild(ck);
        }
        const cn = document.createElement('div');
        cn.className = 'ww-cname';
        cn.textContent = def.name;
        this.centerEl.appendChild(cn);
        if (def.kind === 'gun') {
            const ca = document.createElement('div');
            ca.className = 'ww-cammo';
            ca.textContent = this._ammoText(st, def);
            const cs = document.createElement('div');
            cs.className = 'ww-cstats';
            cs.textContent = `${def.damage}${def.pellets > 1 ? ' × ' + def.pellets : ''} damage, ${Math.round(60000 / def.fireRate)} rpm`;
            this.centerEl.append(ca, cs);
        } else if (def.kind === 'drug') {
            const ca = document.createElement('div');
            ca.className = 'ww-cammo';
            ca.textContent = `${st.count} left`;
            this.centerEl.append(ca);
        }

        // Inventory along the bottom: every weapon (click to hold), then the ammo
        const title = document.createElement('h3');
        title.textContent = 'Inventory';
        const grid = document.createElement('div');
        grid.className = 'ww-grid';
        const entries = this.inv.slots.map((s, idx) => [s, idx]).filter(([s]) => s);
        entries.sort(([a], [b]) => (getItemDef(a.id).kind === 'ammo') - (getItemDef(b.id).kind === 'ammo'));
        for (const [s, idx] of entries) {
            const d = getItemDef(s.id);
            const el = document.createElement('div');
            const ammo = d.kind === 'ammo';
            el.className = 'ww-slot' + (ammo ? ' ammo' : '') + (idx === held ? ' held' : '') + (idx === this.hoverSlot ? ' hover' : '');
            el.title = ammo ? `${d.name} × ${s.count}` : d.name;
            const img = document.createElement('img');
            img.src = itemIcon(d.id, 112, 48);
            if (d.kind === 'drug' || d.kind === 'psychic' || d.kind === 'thing' || ammo) img.className = 'colour';
            img.alt = '';
            el.appendChild(img);
            const count = ammo || d.kind === 'drug' ? s.count : (d.kind === 'gun' ? s.data.mag : null);
            if (count !== null) {
                const c = document.createElement('span');
                if (!ammo && count === 0) c.className = 'empty';
                c.textContent = count;
                el.appendChild(c);
            }
            if (!ammo) {
                el.dataset.slot = idx;
                el.addEventListener('mouseenter', () => this._hover(-1, idx));
                el.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this._hover(-1, idx);
                    this.close(true);
                });
            }
            grid.appendChild(el);
        }
        this.invEl.replaceChildren(title, grid);
    }
}
