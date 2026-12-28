/**
 * js/game/computers/net.js
 *
 * The computers' network (all made up, all inside the game: nothing here touches a real network). Machines, switches and
 * routers joined by links with a latency and a capacity. A request walks the links hop by hop to the machine that has the
 * address, is answered there (machine.js `receive`) and walks back, so a ping takes as long as the way there and back does,
 * gets slower as a link on the way fills up, and is lost once it's more than full. Floods are flows (Mbit/s from one machine
 * to another) rather than single packets.
 *
 *   net.addNode({ id, kind: 'host' | 'switch' | 'router', ip, name, map: [x, y] }), net.link(a, b, { ms, mbps })
 *   net.request(fromId, ip, { proto, port, size, data, timeout, ttl }, (r) => ...)   r: { ok, ms, data, error, ip }
 *   net.addFlow({ from, ip, mbps, seconds }), net.step(dt)
 *   net.onHop(link, fromId, kind): something crossed a cable (the lights on it, models.js; the map in the desktop)
 */

/** A small seeded random generator (the same command with the same seed ends the same way in everyone's game). */
export function rngOf(seed) {
    let a = 2166136261;
    const s = String(seed);
    for (let i = 0; i < s.length; i++) { a ^= s.charCodeAt(i); a = Math.imul(a, 16777619); }
    return () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export const isIp = (s) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) && s.split('.').every((n) => Number(n) < 256);

export class Net {
    constructor() {
        this.nodes = new Map();
        this.links = [];
        this.t = 0;
        this.flows = [];
        this.onHop = null;
        this.sent = 0;
        this._byIp = new Map();
        this._byName = new Map();
        this._q = [];
        this._paths = new Map();
        this._rng = rngOf('wire');
        this._seq = 0;
    }

    addNode(n) {
        const node = Object.assign({ kind: 'host', links: [], machine: null }, n);
        this.nodes.set(node.id, node);
        if (node.ip) this._byIp.set(node.ip, node);
        if (node.name) this._byName.set(node.name.toLowerCase(), node);
        return node;
    }

    link(a, b, { ms = 0.3, mbps = 100 } = {}) {
        const A = this.nodes.get(a), B = this.nodes.get(b);
        const l = { id: this.links.length, a, b, ms, mbps, up: true, load: 0 };
        this.links.push(l);
        A.links.push(l); B.links.push(l);
        this._paths.clear();
        return l;
    }

    setLink(l, up) { l.up = up; this._paths.clear(); }
    /** Call when a machine or router goes on or off. */
    changed() { this._paths.clear(); }

    at(ip) { return this._byIp.get(ip) || null; }
    /** An address, or a machine's name ('red-01', 'www.kaj'), as an address; null if there's no such machine. */
    resolve(s) {
        const k = String(s || '').toLowerCase();
        if (isIp(k)) return k;
        const n = this._byName.get(k) || this._byName.get(k.replace(/^(https?:\/\/)?(www\.)?/, '').replace(/\/.*$/, ''));
        return n ? n.ip : null;
    }
    nameOf(ip) { const n = this._byIp.get(ip); return n ? n.name || '' : ''; }

    _on(node) { return node.kind !== 'host' || !node.machine || node.machine.up; }

    /** The links from a to b, quickest first (only switches and routers pass things on), or null. */
    path(a, b) {
        const key = a + '>' + b;
        if (this._paths.has(key)) return this._paths.get(key);
        const best = new Map([[a, 0]]), via = new Map(), open = [a];
        while (open.length) {
            let i = 0;
            for (let k = 1; k < open.length; k++) if (best.get(open[k]) < best.get(open[i])) i = k;
            const at = open.splice(i, 1)[0], N = this.nodes.get(at);
            if (at === b) break;
            if (at !== a && N.kind === 'host') continue;
            for (const l of N.links) {
                if (!l.up) continue;
                const to = l.a === at ? l.b : l.a, d = best.get(at) + l.ms;
                if (best.has(to) && best.get(to) <= d) continue;
                best.set(to, d); via.set(to, { l, at });
                if (!open.includes(to)) open.push(to);
            }
        }
        let out = null;
        if (a === b) out = [];
        else if (via.has(b)) {
            out = [];
            for (let c = b; c !== a; c = via.get(c).at) out.unshift({ link: via.get(c).l, from: via.get(c).at, to: c });
        }
        this._paths.set(key, out);
        return out;
    }

    _at(t, fn) { this._q.push({ t, n: ++this._seq, fn }); }

    /** How long one hop takes now (ms), or null: dropped, the link is over-full. */
    _hop(l, size) {
        const u = l.load / l.mbps;
        if (u > 1 && this._rng() < 1 - 1 / u) return null;
        // (a queue builds up as it fills: hardly anything under 60 %, then steeply)
        const queue = u > 0.6 ? Math.min(220, 9 * (u - 0.6) / Math.max(0.045, 1.04 - u)) : 0;
        return l.ms * (0.92 + this._rng() * 0.2) + (size * 8) / (l.mbps * 1000) + queue * (0.7 + this._rng() * 0.6);
    }

    /** Walks `hops` one at a time from now; done(ms) at the far end, done(null) if it was lost on the way. */
    _walk(hops, size, kind, done) {
        let ms = 0, i = 0;
        const next = () => {
            if (i >= hops.length) { done(ms); return; }
            const h = hops[i++], d = h.link.up ? this._hop(h.link, size) : null;
            if (this.onHop) this.onHop(h.link, h.from, d === null ? 'lost' : kind);
            if (d === null) { done(null); return; }
            ms += d;
            this._at(this.t + d / 1000, next);
        };
        next();
    }

    /** Something sent from machine `from` to address `ip`; `cb` is called once, with the answer or why there wasn't one. */
    request(from, ip, { proto = 'tcp', port = 0, size = 64, data = null, timeout = 2, ttl = 64, kind = null } = {}, cb = () => {}) {
        const src = this.nodes.get(from), dst = this._byIp.get(ip), t0 = this.t;
        this.sent++;
        let over = false;
        const end = (r) => { if (!over) { over = true; cb(Object.assign({ ip }, r)); } };
        const tag = kind || proto;
        if (!src || !this._on(src)) { this._at(t0, () => end({ error: 'network is down' })); return; }
        if (src.ip === ip || ip === '127.0.0.1') {
            // (to itself: never leaves the machine)
            const m = src.machine;
            this._at(t0 + 0.0002, () => end(this._answer(m ? m.receive({ proto, port, data, size, from: src.ip }) : {}, 0.04)));
            return;
        }
        const hops = dst ? this.path(from, dst.id) : null;
        if (!hops) { this._at(t0 + Math.min(timeout, 0.8), () => end({ error: 'host unreachable' })); return; }
        this._at(t0 + timeout, () => end({ error: 'timed out' }));
        // as far as its time to live goes: each router on the way takes one off, and says so when it runs out
        let left = ttl, stop = hops.length;
        for (let k = 0; k < hops.length - 1; k++) if (this.nodes.get(hops[k].to).kind === 'router' && --left <= 0) { stop = k + 1; break; }
        const out = hops.slice(0, stop), back = out.map((h) => ({ link: h.link, from: h.to, to: h.from })).reverse();
        this._walk(out, size, tag, (ms1) => {
            if (ms1 === null) return;
            if (stop < hops.length) {
                const r = this.nodes.get(out[out.length - 1].to);
                this._walk(back, 64, tag, (ms2) => { if (ms2 !== null) end({ expired: true, ip: r.ip, ms: ms1 + ms2 }); });
                return;
            }
            const m = dst.machine;
            if (m && !m.up) return;
            const ans = m ? m.receive({ proto, port, data, size, from: src.ip }) : (proto === 'icmp' ? {} : { refused: true });
            if (!ans) return;                      // (nothing comes back: a firewall dropped it)
            const slow = m ? m.lag() : 0;          // (a machine that's working flat out is slow to answer)
            this._at(this.t + slow / 1000, () => this._walk(back, ans.size || size, tag, (ms2) => {
                if (ms2 !== null) end(this._answer(ans, ms1 + ms2 + slow));
            }));
        });
    }

    _answer(ans, ms) { return ans && ans.refused ? { error: 'connection refused', ms } : { ok: true, ms, data: ans }; }

    /** A flood: `mbps` of rubbish from one machine at another for `seconds`. Returns the flow ({ got }: what's getting through). */
    addFlow({ from, ip, mbps, seconds = 20 }) {
        const f = { from, ip, mbps, until: this.t + seconds, got: 0, on: true, tick: 0 };
        this.flows.push(f);
        return f;
    }

    /** What each link is carrying, and what each flood gets through the narrowest one on its way. */
    _carry(dt) {
        for (const l of this.links) l.load = 0;
        for (const n of this.nodes.values()) if (n.machine) n.machine.floodIn = n.machine.floodOut = 0;
        for (let i = this.flows.length - 1; i >= 0; i--) {
            const f = this.flows[i], src = this.nodes.get(f.from), dst = this._byIp.get(f.ip);
            if (!f.on || this.t >= f.until || !src || !this._on(src)) { f.on = false; f.got = 0; this.flows.splice(i, 1); continue; }
            const hops = dst && this.path(f.from, dst.id);
            f._hops = hops;
            f.got = 0;
            if (!hops) continue;
            for (const h of hops) h.link.load += f.mbps;
        }
        for (const f of this.flows) {
            if (!f._hops) continue;
            let share = 1;
            for (const h of f._hops) share = Math.min(share, h.link.mbps / Math.max(h.link.mbps, h.link.load));
            f.got = f.mbps * share;
            const s = this.nodes.get(f.from).machine, d = this._byIp.get(f.ip).machine;
            if (s) s.floodOut += f.got;
            if (d && d.up) d.flooded(f, dt);
            f.tick -= dt;
            if (f.tick <= 0 && this.onHop) { f.tick = 0.12; for (const h of f._hops) this.onHop(h.link, h.from, 'flood'); }
        }
    }

    step(dt) {
        const end = this.t + dt;
        for (let guard = 0; guard < 5000; guard++) {
            let k = -1;
            for (let i = 0; i < this._q.length; i++) {
                if (this._q[i].t <= end && (k < 0 || this._q[i].t < this._q[k].t || (this._q[i].t === this._q[k].t && this._q[i].n < this._q[k].n))) k = i;
            }
            if (k < 0) break;
            const e = this._q[k];
            this._q[k] = this._q[this._q.length - 1];
            this._q.pop();
            this.t = Math.max(this.t, e.t);
            e.fn();
        }
        this.t = end;
        this._carry(dt);
    }
}
