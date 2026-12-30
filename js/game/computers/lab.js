/**
 * js/game/computers/lab.js
 *
 * All the computers there are and the network between them, run together: the lab on the test map (LAB below), its
 * terminals, the rivals who sit at some of the machines, and what's kept.
 *
 * Playing together: every game runs its own copy. Whatever anyone does is a line typed at a machine, `act({ m, sh, line,
 * seed })`; it's done here and passed to the others (onAct), who do the same with the same seed. Whoever owns the region
 * also plays the rivals, answers a newcomer with a full copy (`save`), and now and then says what its copy adds up to
 * (`sum`), so one that has drifted asks for a new one.
 */
import { Net } from './net.js';
import { Machine } from './machine.js';
import { Shell } from './shell.js';
import { WWW, MOX, PIXEL, VERA, FILES } from './pages.js';

/** The lab: machines (desk: [x, z, yaw] on the test map, m from its middle; rack: a slot in the rack), what they plug into. */
export const LAB = {
    routers: [{ id: 'core', kind: 'router', ip: '10.0.0.1', name: 'core', map: [0.5, 0.42] }],
    switches: [
        { id: 'sw-servers', kind: 'switch', name: 'switch-0', map: [0.5, 0.25] },
        { id: 'sw-lab', kind: 'switch', name: 'switch-1', map: [0.24, 0.6] },
        { id: 'sw-red', kind: 'switch', name: 'switch-2', map: [0.76, 0.6] }
    ],
    machines: [
        { id: 'pc-01', name: 'pc-01', ip: '10.0.1.11', on: 'sw-lab', desk: [-4.2, 4, 0], map: [0.07, 0.86], password: 'kaj', holes: ['chat'], files: {
            '/home/start-here.txt': 'This is pc-01, at 10.0.1.11\n\nIn the Terminal:\n  ping pc-02        is it there?\n  scan 10.0.2       who is on the red side?\n  scan red-01       what is open on one of them?\n  break red-01      get in through a hole\n  connect red-01    look round in it\n\nThe red side hits back. Before you start:\n  patch\n  firewall on\n  passwd <something long>\n'
        } },
        { id: 'pc-02', name: 'pc-02', ip: '10.0.1.12', on: 'sw-lab', desk: [-1.4, 4, 0], map: [0.18, 0.86], password: 'banana', holes: ['files'], wallpaper: 1, files: { '/home/todo.txt': 'buy milk\nchange my password (it is a fruit)\n' } },
        { id: 'pc-03', name: 'pc-03', ip: '10.0.1.13', on: 'sw-lab', desk: [1.4, 4, 0], map: [0.29, 0.86], password: 'letmein', holes: ['remote', 'chat'], wallpaper: 3, files: { '/home/poem.txt': 'the fan goes round\nthe fan goes round\nit is hot in here\n' } },
        { id: 'pc-04', name: 'pc-04', ip: '10.0.1.14', on: 'sw-lab', desk: [4.2, 4, 0], map: [0.4, 0.86], password: 'dragon', holes: [], firewall: true, wallpaper: 4 },
        { id: 'red-01', name: 'red-01', ip: '10.0.2.11', on: 'sw-red', desk: [2.8, -6, Math.PI], map: [0.6, 0.86], rival: { name: 'Mox', skill: 0.4 }, password: 'pizza', holes: ['files', 'chat'], services: ['remote', 'files', 'chat', 'web'], wallpaper: 2, files: {
            '/home/diary.txt': 'The vault has our dog for a password: his name and the year we got him. No spaces.\nPixel has a photo of him.\n', ...MOX
        } },
        { id: 'red-02', name: 'red-02', ip: '10.0.2.12', on: 'sw-red', desk: [0, -6, Math.PI], map: [0.76, 0.86], rival: { name: 'Pixel', skill: 0.65 }, password: 'hunter2', holes: ['remote'], services: ['remote', 'files', 'chat', 'web'], wallpaper: 2, files: { '/home/dog-photo.txt': '[ a photo of a brown dog ]\nOn the back: biscuit, 2019\n', ...PIXEL } },
        { id: 'red-03', name: 'red-03', ip: '10.0.2.13', on: 'sw-red', desk: [-2.8, -6, Math.PI], map: [0.92, 0.86], rival: { name: 'Vera', skill: 0.95 }, password: 'Vz7!tulipTrain', holes: [], firewall: true, lockout: true, services: ['remote', 'files', 'chat', 'web'], wallpaper: 2, files: {
            ...VERA
        } },
        { id: 'www', name: 'www', ip: '10.0.0.80', on: 'sw-servers', kind: 'server', rack: 0, map: [0.3, 0.08], password: 'KajNet-2026!', holes: ['web'], services: ['web', 'remote'], files: {
            ...WWW
        } },
        { id: 'files', name: 'files', ip: '10.0.0.20', on: 'sw-servers', kind: 'server', rack: 1, map: [0.5, 0.08], password: 'football', holes: [], services: ['files', 'remote', 'web'], files: {
            ...FILES, '/home/passwords-old.txt': 'pc-02   apple\npc-03   letmein\nred-02  hunter2\n'
        } },
        { id: 'vault', name: 'vault', ip: '10.0.0.99', on: 'sw-servers', kind: 'server', rack: 2, map: [0.7, 0.08], password: 'biscuit2019', holes: [], firewall: true, lockout: true, services: ['remote'], files: {
            '/home/secret.txt': 'You found it.\n\nTell nobody. Especially not Vera.\n'
        } }
    ]
};

export class Lab {
    constructor(spec = LAB) {
        this.spec = spec;
        this.net = new Net();
        this.machines = [];
        this.shells = new Map();
        this.rivalsOn = true;
        this.master = true;                 // this game plays the rivals (single player, or the region's owner)
        this.onAct = null;                  // (action) done here, for the others
        this.onEvent = null;                // (kind, data, machine)
        this.who = 'me';
        this._seq = 0;
        this._wormT = 9;
        const { net } = this;
        for (const r of spec.routers) net.addNode({ ...r });
        for (const s of spec.switches) { net.addNode({ ...s }); net.link('core', s.id, { ms: 0.6, mbps: 1000 }); }
        for (const o of spec.machines) {
            const m = new Machine(net, o);
            m.spec = o;
            m.onEvent = (k, d) => { if (this.onEvent) this.onEvent(k, d, m); };
            this.machines.push(m);
            net.link(m.id, o.on, { ms: 0.25, mbps: o.kind === 'server' ? 400 : 100 });
            if (o.rival) m.mind = { t: 4 + Math.random() * 4, grudge: {}, seen: 0 };
        }
    }

    machine(id) { return this.machines.find((m) => m.id === id) || null; }
    /** Terminal `sh` of machine `mid`, made if it isn't there yet. */
    shell(mid, sh) {
        const id = `${mid}/${sh}`;
        let s = this.shells.get(id);
        if (!s) {
            const m = this.machine(mid);
            if (!m) return null;
            s = new Shell(id, this, m);
            s.tag = sh;
            this.shells.set(id, s);
        }
        return s;
    }
    closeShell(id) { const s = this.shells.get(id); if (s) { s.close(); this.shells.delete(id); } }

    /**
     * Something done at machine `m`: `line` typed in its terminal `sh`, or `op`: 'stop' (Ctrl+C), 'close' (that terminal),
     * 'power', 'unlock' (with `code`), 'rivals' (with `on`), 'reset'. False if it couldn't be.
     */
    act(a, remote = false) {
        if (!a || typeof a !== 'object') return false;
        const m = this.machine(a.m), sh = String(a.sh || 'x').slice(0, 60), id = `${a.m}/${sh}`;
        let did = true;
        if (a.op === 'rivals') this.rivalsOn = !!a.on;
        else if (a.op === 'reset') this.reset();
        else if (!m) return false;
        else if (a.line !== undefined) {
            if (a.seed === undefined) a.seed = `${this.who}:${++this._seq}:${Math.floor(Math.random() * 1e9)}`;
            did = this.shell(a.m, sh).exec(String(a.line), a.seed);
        } else if (a.op === 'stop') { const s = this.shells.get(id); if (s) s.stop(); }
        else if (a.op === 'close') this.closeShell(id);
        else if (a.op === 'power') { if (m.state === 'off') m.powerOn(); else m.powerOff(); }
        else if (a.op === 'unlock') {
            did = !!(m.virus && m.virus.kind === 'lock' && String(a.code) === m.virus.code);
            if (did) { m.virus = null; m._touch(); m.note('unlocked with the code'); }
        } else return false;
        if (did && !remote && this.onAct) this.onAct(a);
        return did;
    }
    /** A line from the desktop's own buttons: done in a hidden terminal of its own, which is returned. */
    gui(mid, line) {
        const sh = `gui-${this.who}-${++this._seq}`;
        this.act({ m: mid, sh, line });
        return this.shells.get(`${mid}/${sh}`) || null;
    }

    /** Everything back to how it was. */
    reset() {
        for (const id of [...this.shells.keys()]) this.closeShell(id);
        for (const f of this.net.flows) f.on = false;
        const fresh = new Lab(this.spec);
        this.rivalsOn = true;
        for (const m of this.machines) {
            for (const p of m.procs.slice()) p.end('reset');
            m.load(fresh.machine(m.id).save());
            m.log.length = 0; m.fails = {}; m.hot = 0; m.state = 'on';
            if (m.mind) m.mind = { t: 6, grudge: {}, seen: this.net.t };
        }
        this.net.changed();
    }

    step(dt) {
        this.net.step(dt);
        for (const m of this.machines) m.step(dt);
        for (const [id, s] of this.shells) {
            s.step();
            // (the desktop's and the rivals' one-line terminals are done with a while after their line is)
            if (/^(gui|npc)-/.test(s.tag) && !s.proc && (s.idle = (s.idle || 0) + dt) > 15) this.closeShell(id);
        }
        this._worm(dt);
        if (this.master && this.rivalsOn) for (const m of this.machines) if (m.mind) this._think(m, dt);
    }

    /** Worms look for the next machine every so often. */
    _worm(dt) {
        this._wormT -= dt;
        if (this._wormT > 0) return;
        this._wormT = 9;
        for (const m of this.machines.filter((x) => x.up && x.virus && x.virus.kind === 'worm')) {
            const next = this.machines.find((o) => o !== m && o.up && !o.virus && !o.blocks(m.ip) && Object.values(o.services).some((s) => s.on && !s.patched) && this.net.path(m.id, o.id));
            if (!next) continue;
            if (this.net.onHop) for (const h of this.net.path(m.id, next.id)) this.net.onHop(h.link, h.from, 'virus');
            next.plant('worm', m.virus.by, m.virus.code);
        }
    }

    // ---- the rivals -------------------------------------------------------------------------------------------------------
    /** Someone at a red machine: leaves everyone alone until they're attacked, then looks after their machine and hits back. */
    _think(m, dt) {
        const M = m.mind, skill = m.spec.rival.skill, ours = m.ip.split('.').slice(0, 3).join('.') + '.';
        M.t -= dt;
        const busy = M.sh && this.shells.get(`${m.id}/${M.sh}`);
        if (M.t > 0 || !m.up || (busy && busy.proc)) return;
        M.t = 2 + Math.random() * 4 * (1.4 - skill);
        const type = (line) => { M.sh = `npc-${this.who}-${++this._seq}`; this.act({ m: m.id, sh: M.sh, line }); };
        const blame = (ip, n, least = 0) => {
            if (!ip || ip.startsWith(ours)) return;
            const g = M.grudge[ip] || (M.grudge[ip] = { n: 0, told: false });
            g.n = Math.max(least, Math.min(6, g.n + n));
        };
        // what's new in the log that isn't one of their own
        for (const e of m.log) if (e.bad && e.t > M.seen) blame(e.from, 1);
        M.seen = this.net.t;
        if (m.virus) {
            blame(m.virus.by, 0, 3);
            if (Math.random() < 0.35 + skill * 0.6) { type('clean'); return; }
        }
        const foes = Object.entries(M.grudge).filter(([, g]) => g.n > 0).sort((a, b) => b[1].n - a[1].n);
        if (!foes.length) return;
        // your own machine first
        if (!m.firewall.on && Math.random() < skill) { type('firewall on'); return; }
        if (Object.values(m.services).some((s) => !s.patched) && Math.random() < skill * 0.7) { type('patch'); return; }
        const [ip, g] = foes[0], node = this.net.at(ip), foe = node && node.machine;
        if (!foe || !foe.up) { g.n -= 0.5; return; }
        if (!g.told) { g.told = true; type(`say ${foe.name} ${TAUNTS[Math.floor(Math.random() * TAUNTS.length)]}`); return; }
        if (m.keys[ip] === foe.epoch && !foe.virus) {
            const kinds = skill > 0.6 ? ['popups', 'spin', 'lock'] : ['popups', 'spin'];
            g.n -= 2;
            type(`plant ${foe.name} ${kinds[Math.floor(Math.random() * kinds.length)]}`);
            return;
        }
        const hole = Object.values(foe.services).some((s) => s.on && !s.patched), r = Math.random();
        if (foe.virus || r < 0.3) { g.n -= 1.5; type(`flood ${foe.name} ${Math.round(8 + skill * 14)}`); }
        else if (hole && r < 0.3 + skill * 0.6) { g.n -= 0.3; type(`break ${foe.name}`); }
        else { g.n -= 1; type(`crack ${foe.name}`); }
    }

    // ---- what's kept ---------------------------------------------------------------------------------------------------------
    get rev() { let n = 0; for (const m of this.machines) n += m.rev; return n; }
    save() { return { v: 1, pages: 2, rivals: this.rivalsOn, machines: Object.fromEntries(this.machines.map((m) => [m.id, m.save()])) }; }
    load(s) {
        if (!s || s.v !== 1 || !s.machines) return false;
        this.rivalsOn = s.rivals !== false;
        for (const m of this.machines) if (Object.prototype.hasOwnProperty.call(s.machines, m.id)) m.load(s.machines[m.id]);
        // (kept from before the pages were HTML: the old ones, untouched, give way to the new)
        if (s.pages !== 2) {
            for (const m of this.machines) for (const [p, text] of Object.entries(m.spec.files || {})) { const was = p.startsWith('/www/') ? m.read(p) : ''; if (was === null || (p.startsWith('/www/') && was.startsWith('# '))) m.write(p, text); }
            const red = this.machine('red-02');
            if (red) red.services.web.on = true;
        }
        // (and the KajNet pages as they looked before, if nobody's changed them)
        for (const m of this.machines) for (const [p, text] of Object.entries(m.spec.files || {})) if (OLD_LOOK.has(textSum(m.read(p) || ''))) m.write(p, text);
        return true;
    }
    /** One number for what's kept: two games whose sums differ have drifted apart. */
    sum() {
        const t = JSON.stringify(this.machines.map((m) => [m.password, m.epoch, m.state === 'off', m.virus && m.virus.kind, m.services, m.firewall, m.fs]));
        let h = 2166136261;
        for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
        return h >>> 0;
    }
}

/** Sums of the shipped pages from before their restyling. */
const OLD_LOOK = new Set([3038496901, 2059051077, 3836606342, 3792957942]);
function textSum(t) { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return h >>> 0; }

const TAUNTS = ['I saw that.', 'Nice try. My turn.', 'You left your address in my log.', 'Is your firewall on? Asking for a friend.', 'Bad idea.', 'You started it.'];
