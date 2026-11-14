/**
 * js/game/carTrunk.js
 *
 * Every car's trunk: E at the back of a stopped car with nobody at the wheel lifts the lid (a pickup's bed has none), and
 * a panel moves things between your pockets and the car. Each car keeps its own Inventory (`v.trunk`), for as long as the
 * car's around. The car's body is one merged mesh, so the open trunk is added to it only while it's open: a lid in the
 * car's own paint hinged off the rear deck (or the roof, on a hatchback, wagon or van) and the dark inside over the panel it
 * came from; what you've stored sits in there. Local only.
 */
import * as THREE from 'three';
import { Inventory, getItemDef, createItem } from './items.js';
import { getCarModel, extrudeX } from './carModels.js';

export const TRUNK = Object.freeze({
    SLOTS: 18,
    REACH: 1.9,         // m from the back of the car
    OPEN_TIME: 0.55,
    CLOSE_DIST: 3.5,
    SHOWN: 6            // how many stored things you can see in there
});

const INSIDE = new THREE.MeshLambertMaterial({ color: 0x34353a });
const CARPET = new THREE.MeshLambertMaterial({ color: 0x4a4b50 });

const CACHE = new Map();
/** The trunk's shape for a model: the top line of the lid [z, y] from the hinge back and down. Null for an open bed. */
function shapeOf(modelId) {
    if (CACHE.has(modelId)) return CACHE.get(modelId);
    const m = getCarModel(modelId), c = m.cabin;
    let out = null;
    if (!(m.sections && m.sections.length) && m.tail && m.tail.length >= 2) {
        const bottom = ((m.lights && m.lights.bumperR && m.lights.bumperR.y) || 0.38) + ((m.lights && m.lights.bumperR && m.lights.bumperR.h) || 0.2) / 2 + 0.06;
        const hatch = c.rakeR < 0.34, T = m.lights && m.lights.tail;
        const stop = hatch || !T ? bottom : Math.max(bottom, T.y + T.h / 2 + 0.02);
        const pts = hatch ? [[c.rear - c.rakeR, c.roof - 0.04]] : [];
        for (let i = 0; i < m.tail.length; i++) {
            const [z, y] = m.tail[i];
            if (y >= stop) { pts.push([z, y]); continue; }
            const [z0, y0] = m.tail[i - 1] || m.tail[i], k = y0 === y ? 0 : (y0 - stop) / (y0 - y);
            pts.push([z0 + (z - z0) * k, stop]);
            break;
        }
        const between = hatch && T ? T.x - T.w / 2 - 0.02 : 0;
        if (pts.length >= 2) out = { pts, hinge: pts[0], halfW: between > 0.4 ? Math.min(c.halfW * 0.94, between) : c.halfW * 0.94, hatch, max: hatch ? 1.15 : 1.25 };
    }
    CACHE.set(modelId, out);
    return out;
}

/** Offset a top line by `d` straight out from the car (up and back). */
const out = (pts, d) => pts.map(([z, y]) => [z + d, y + d]);

function buildOpenTrunk(v, modelId) {
    const S = shapeOf(modelId);
    if (!S) return null;
    const body = v.mesh.getObjectByName('sedan_body');
    const paint = body ? body.material : INSIDE;
    const group = new THREE.Group();
    group.name = 'car_trunk';
    // (the body's panels are bevelled out about 3 cm past their profile)
    const top = out(S.pts, 0.042), [hz, hy] = top[0];
    // the lid: the panel's own line, a few cm thick
    const lidPoly = [...top, ...top.slice().reverse().map(([z, y]) => [z - 0.05, y - 0.05])];
    const lidGeo = extrudeX(lidPoly, -S.halfW, S.halfW, 0.015);
    lidGeo.translate(0, -hy, -hz);
    const pivot = new THREE.Group();
    pivot.position.set(0, hy, hz);
    const lid = new THREE.Mesh(lidGeo, paint);
    pivot.add(lid);
    // its underside: the bare inner panel
    const under0 = top.map(([z, y]) => [z - 0.052, y - 0.052]);
    const underGeo = extrudeX([...under0, ...under0.slice().reverse().map(([z, y]) => [z - 0.012, y - 0.012])], -S.halfW + 0.05, S.halfW - 0.05, 0.002);
    underGeo.translate(0, -hy, -hz);
    pivot.add(new THREE.Mesh(underGeo, INSIDE));
    group.add(pivot);
    // the inside: dark, just over the panel the lid came from
    const low = S.pts[S.pts.length - 1], under = [low[0] - 0.5, low[1] - 0.05], inner = out(S.pts, 0.034);
    const insideGeo = extrudeX([...inner, [low[0] - 0.02, low[1] - 0.04], under, [inner[0][0] - 0.02, under[1]]], -S.halfW + 0.03, S.halfW - 0.03, 0.004);
    group.add(new THREE.Mesh(insideGeo, INSIDE));
    // a carpet floor down the middle of the deck, for what's stored to sit on
    const flat = S.hatch ? S.pts[1] : S.pts[Math.max(0, Math.floor(S.pts.length / 2))];
    const floorY = flat[1] + 0.04;
    const floorGeo = new THREE.BoxGeometry(S.halfW * 1.75, 0.006, Math.max(0.3, S.pts[S.pts.length - 1][0] - S.pts[0][0] - (S.hatch ? 0.5 : 0.08)));
    const floor = new THREE.Mesh(floorGeo, CARPET);
    const fz = S.hatch ? flat[0] - 0.05 : (S.pts[0][0] + S.pts[S.pts.length - 1][0]) / 2;
    floor.position.set(0, floorY, fz);
    group.add(floor);
    const items = new THREE.Group();
    group.add(items);
    return { group, pivot, items, S, floorY, fz };
}

/** The panel: what you've got on one side, what's in the car on the other. */
class TrunkPanel {
    constructor(onMove, onClose) {
        const el = document.createElement('div');
        el.style.cssText = 'position:fixed;inset:0;margin:auto;width:min(720px,94vw);height:min(460px,86vh);z-index:60;display:none;flex-direction:column;background:rgba(16,17,20,0.94);border:1px solid rgba(255,255,255,0.14);border-radius:14px;color:#eee;font:14px system-ui,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.6)';
        const head = document.createElement('div');
        head.style.cssText = 'display:flex;align-items:center;padding:12px 16px;border-bottom:1px solid rgba(255,255,255,0.1);font-weight:700';
        this.title = document.createElement('div');
        this.title.style.flex = '1';
        const close = document.createElement('button');
        close.textContent = 'Close (E)';
        close.style.cssText = 'background:#2c2e34;color:#eee;border:0;border-radius:8px;padding:6px 12px;cursor:pointer;font:600 13px system-ui';
        close.onclick = () => onClose();
        head.append(this.title, close);
        const body = document.createElement('div');
        body.style.cssText = 'flex:1;display:flex;min-height:0';
        const col = (name) => {
            const c = document.createElement('div');
            c.style.cssText = 'flex:1;display:flex;flex-direction:column;min-width:0;border-right:1px solid rgba(255,255,255,0.08)';
            const h = document.createElement('div');
            h.style.cssText = 'padding:8px 14px;font:700 12px system-ui;text-transform:uppercase;letter-spacing:.06em;opacity:.65';
            h.textContent = name;
            const list = document.createElement('div');
            list.style.cssText = 'flex:1;overflow-y:auto;padding:0 8px 10px;scrollbar-color:#555 transparent';
            c.append(h, list);
            body.appendChild(c);
            return { list, h, name };
        };
        this.mine = col('On you');
        this.car = col('In the trunk');
        const foot = document.createElement('div');
        foot.style.cssText = 'padding:7px 16px;font-size:12px;opacity:.6;border-top:1px solid rgba(255,255,255,0.08)';
        foot.textContent = 'Click a thing to move it across. Right click moves just one of a pile.';
        el.append(head, body, foot);
        document.body.appendChild(el);
        this.el = el;
        this.onMove = onMove;
    }

    show(on) { this.el.style.display = on ? 'flex' : 'none'; }

    _fill(col, inv, from, free) {
        col.list.textContent = '';
        col.h.textContent = free === undefined ? col.name : `${col.name} (${free} free)`;
        let n = 0;
        inv.slots.forEach((s, i) => {
            if (!s) return;
            const def = getItemDef(s.id);
            if (!def || def.droppable === false) return;
            n++;
            const row = document.createElement('div');
            row.style.cssText = 'display:flex;justify-content:space-between;gap:8px;padding:6px 9px;margin-top:3px;border-radius:7px;background:rgba(255,255,255,0.05);cursor:pointer;user-select:none';
            row.onmouseenter = () => { row.style.background = 'rgba(255,255,255,0.14)'; };
            row.onmouseleave = () => { row.style.background = 'rgba(255,255,255,0.05)'; };
            const name = document.createElement('span');
            name.textContent = def.name;
            name.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
            const count = document.createElement('span');
            count.textContent = s.count > 1 ? `x${s.count}` : '';
            count.style.opacity = '.7';
            row.append(name, count);
            row.onclick = () => this.onMove(from, i, Infinity);
            row.oncontextmenu = (e) => { e.preventDefault(); this.onMove(from, i, 1); };
            col.list.appendChild(row);
        });
        if (!n) {
            const e = document.createElement('div');
            e.style.cssText = 'padding:14px;opacity:.45;text-align:center';
            e.textContent = 'Empty';
            col.list.appendChild(e);
        }
    }

    draw(title, inv, trunk) {
        this.title.textContent = title;
        this._fill(this.mine, inv, 'mine');
        this._fill(this.car, trunk, 'car', trunk.slots.filter((s) => !s).length);
    }
}

export class CarTrunks {
    /** @param {Object} o { inventory, canOpen(v), mount(v), audio, itemModel(stack) -> { group }, onChanged(), onClose(), lootIds } */
    constructor(o) {
        this.o = o;
        this.current = null;     // the car whose panel's open
        this.opening = new Map(); // car -> { parts, k, want }
        this.panel = null;
    }

    get isOpen() { return !!this.current; }

    /** The car whose back you're at and looking at, or null. */
    near(pos, dir, cars) {
        let best = null, bd = TRUNK.REACH;
        for (const v of cars) {
            if (!v || !v.mesh || v.isPlane || !v.position) continue;
            const dx0 = v.position.x - pos.x, dz0 = v.position.z - pos.z;
            if (dx0 * dx0 + dz0 * dz0 > 49 || !this.o.canOpen(v)) continue;
            const m = getCarModel(v.model || v.mesh.userData.carModel), rear = (m.tail && m.tail.length ? Math.max(...m.tail.map((q) => q[0])) : m.length / 2) + 0.05;
            const yaw = v.yaw || 0, rx = v.position.x + Math.sin(yaw) * rear, rz = v.position.z + Math.cos(yaw) * rear;
            const dx = rx - pos.x, dz = rz - pos.z, d = Math.hypot(dx, dz);
            if (d >= bd) continue;
            // (from behind, or close at the corners; not from beside the doors)
            if ((pos.x - rx) * Math.sin(yaw) + (pos.z - rz) * Math.cos(yaw) < -0.5) continue;
            if (d > 0.5 && (dx * dir.x + dz * dir.z) / (d * Math.hypot(dir.x, dir.z) || 1) < 0.35) continue;
            best = v; bd = d;
        }
        return best;
    }

    /** The car's own store (with whatever someone left in it, the first time you look). */
    storeOf(v) {
        if (v.trunk) return v.trunk;
        v.trunk = new Inventory({ hotbarSize: 0, bagSize: TRUNK.SLOTS });
        const L = this.o.lootIds;
        if (L && L.length && !v.isPlayer && Math.random() < 0.55) {
            for (let i = 0, n = 1 + Math.floor(Math.random() * 3); i < n; i++) v.trunk.add(createItem(L[Math.floor(Math.random() * L.length)]));
        }
        return v.trunk;
    }

    open(v) {
        if (this.current) this.close();
        this.current = v;
        if (this.o.mount) this.o.mount(v);
        const modelId = v.model || v.mesh.userData.carModel;
        let st = this.opening.get(v);
        if (!st) {
            const parts = buildOpenTrunk(v, modelId);
            st = { parts, k: 0, want: 1 };
            if (parts) v.mesh.add(parts.group);
            this.opening.set(v, st);
        }
        st.want = 1;
        if (this.o.audio) this.o.audio.trunk(true);
        if (!this.panel) this.panel = new TrunkPanel((from, i, n) => this._move(from, i, n), () => this.o.onClose());
        this._redraw();
        this.panel.show(true);
    }

    close() {
        const v = this.current;
        if (!v) return;
        this.current = null;
        const st = this.opening.get(v);
        if (st) st.want = 0;
        if (this.panel) this.panel.show(false);
    }

    _move(from, i, n) {
        const v = this.current;
        if (!v) return;
        const inv = this.o.inventory, store = this.storeOf(v), [src, dst] = from === 'mine' ? [inv, store] : [store, inv];
        const s = src.take(i, n);
        if (!s) return;
        const left = dst.add(s);
        if (left > 0) {
            // no room: what didn't fit goes back
            s.count = left;
            src.add(s);
            if (this.o.toast) this.o.toast('No room', 1000);
        }
        if (this.o.onChanged) this.o.onChanged();
        this._redraw();
    }

    _redraw() {
        const v = this.current;
        if (!v) return;
        const store = this.storeOf(v), st = this.opening.get(v), m = getCarModel(v.model || v.mesh.userData.carModel);
        this.panel.draw(st && st.parts ? `${m.name}: trunk` : `${m.name}: bed`, this.o.inventory, store);
        if (st && st.parts) this._showItems(st.parts, store);
    }

    /** What's stored, lying on the carpet. */
    _showItems(P, store) {
        for (let i = P.items.children.length - 1; i >= 0; i--) P.items.remove(P.items.children[i]);
        if (!this.o.itemModel) return;
        const list = store.slots.filter(Boolean).slice(0, TRUNK.SHOWN);
        list.forEach((s, i) => {
            const { group } = this.o.itemModel(s);
            const cols = 3, row = Math.floor(i / cols), col = i % cols;
            group.position.set((col - 1) * P.S.halfW * 0.55, P.floorY + 0.05, P.fz + (row - 0.5) * 0.3);
            group.rotation.set(0, (i * 1.7) % 3, Math.PI / 2 * (i % 2));
            P.items.add(group);
        });
    }

    /** Each frame. */
    update(dt, pos) {
        const v = this.current;
        if (v && (Math.hypot(v.position.x - pos.x, v.position.z - pos.z) > TRUNK.CLOSE_DIST + getCarModel(v.model || v.mesh.userData.carModel).length / 2 || Math.abs(v.speed || 0) > 1)) this.o.onClose();
        for (const [car, st] of this.opening) {
            const dir = st.want - st.k;
            if (Math.abs(dir) > 1e-3) st.k = Math.max(0, Math.min(1, st.k + Math.sign(dir) * dt / TRUNK.OPEN_TIME));
            if (st.parts) {
                const e = st.k * st.k * (3 - 2 * st.k);
                st.parts.pivot.rotation.x = -e * st.parts.S.max;
            }
            if (st.want === 0 && st.k <= 0) {
                if (this.o.audio) this.o.audio.trunk(false);
                if (st.parts) {
                    car.mesh.remove(st.parts.group);
                    st.parts.group.traverse((o) => { if (o.isMesh && o.geometry && !(o.parent === st.parts.items)) o.geometry.dispose(); });
                }
                this.opening.delete(car);
            }
        }
    }
}
