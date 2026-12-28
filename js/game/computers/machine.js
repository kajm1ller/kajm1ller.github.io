/**
 * js/game/computers/machine.js
 *
 * One computer: its files, password, services, firewall, log, running programs, how hard it's working and what's been
 * planted on it. No graphics (desktop.js draws it, models.js is the thing on the desk) and no real security content: the
 * holes and the programs that use them are invented for the game.
 */

export const SERVICES = {
    remote: { port: 22, label: 'Remote login', hole: 'OPENSESAME' },
    web: { port: 80, label: 'Web pages', hole: 'COOKIECRUMB' },
    files: { port: 445, label: 'File sharing', hole: 'WETPAPER' },
    chat: { port: 5190, label: 'Messages', hole: 'LOUDMOUTH' }
};
export const HOLES = Object.fromEntries(Object.entries(SERVICES).map(([k, s]) => [s.hole, k]));
export const VIRUSES = {
    popups: 'Covers the desktop in adverts',
    lock: 'Locks the desktop until a code is typed in',
    spin: 'Keeps the processor flat out',
    bot: 'Joins in whenever you flood someone',
    worm: 'Copies itself to every unpatched machine it can reach'
};
const LOG_MAX = 120, FILE_MAX = 20000, FILES_MAX = 400;
const COMMON = ['password', '123456', 'letmein', 'qwerty', 'dragon', 'admin', 'kaj', 'football', 'pizza', 'hunter2', 'banana', 'ohio'];

/** Seconds a guessing program needs to get a password: seconds for a common word, forever (Infinity) for a good one. */
export function crackTime(pw) {
    const p = String(pw || '');
    if (!p) return 1;
    if (COMMON.includes(p.toLowerCase())) return 5;
    const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
    const score = p.length * (0.6 + kinds * 0.45);
    if (score >= 17) return Infinity;
    return 6 + Math.pow(1.36, score);
}

export function strength(pw) {
    const t = crackTime(pw);
    return t < 9 ? 'weak' : t < 40 ? 'fair' : Number.isFinite(t) ? 'good' : 'strong';
}

const file = (text) => ({ f: String(text) });
const dir = (d = {}) => ({ d });

export class Machine {
    constructor(net, o) {
        this.net = net;
        this.id = o.id;
        this.name = o.name || o.id;
        this.ip = o.ip;
        this.owner = o.owner || '';
        this.kind = o.kind || 'pc';                 // 'pc' | 'server'
        this.user = o.user || 'admin';
        this.password = o.password || 'password';
        this.wallpaper = o.wallpaper || 0;
        this.fs = dir({
            home: dir({}), www: dir({}), system: dir({ 'readme.txt': file('KajOS 1.0\nType "help" in the Terminal for the commands.\n') }), received: dir({})
        });
        for (const [p, text] of Object.entries(o.files || {})) this.write(p, text);
        this.services = {};
        for (const k of Object.keys(SERVICES)) this.services[k] = { on: (o.services || ['remote', 'files', 'chat']).includes(k), patched: !(o.holes || []).includes(k) };
        this.firewall = { on: !!o.firewall, lockout: !!o.lockout, blocked: [] };
        this.state = 'on';                          // 'on' | 'off' | 'boot' | 'crash'
        this.stateT = 0;
        this.virus = null;                          // { kind, by, code, t }
        this.epoch = 1;                             // goes up when the password changes or the machine's cleaned: old keys stop working
        this.keys = {};                             // ip -> epoch of machines this one can get into
        this.inbox = [];                            // messages: { from, text, t }
        this.log = [];
        this.procs = [];
        this.sessions = [];                         // who's logged in from elsewhere: { from, sh }
        this.fails = {};                            // ip -> wrong passwords in a row
        this.cpu = 2; this.temp = 34; this.hot = 0;
        this.floodIn = this.floodOut = 0;
        this.hist = { cpu: [], net: [] };
        this._histT = 0;
        this._pid = 100;
        this.rev = 0;                               // goes up whenever something that's kept changes
        this.onEvent = null;                        // (kind, data): 'message', 'virus', 'crash', 'alert', 'power'
        const node = net.addNode({ id: this.id, kind: 'host', ip: this.ip, name: this.name, map: o.map });
        node.machine = this;
        this.node = node;
    }

    get up() { return this.state === 'on'; }
    _touch() { this.rev++; }
    _tell(kind, data) { if (this.onEvent) this.onEvent(kind, data, this); }

    // ---- files -----------------------------------------------------------------------------------------------------
    /** 'a/../b' seen from `cwd`, as a clean absolute path. */
    resolve(p, cwd = '/') {
        const out = [];
        for (const s of ((String(p).startsWith('/') ? '' : cwd + '/') + p).split('/')) {
            if (!s || s === '.') continue;
            if (s === '..') out.pop(); else out.push(s);
        }
        return '/' + out.join('/');
    }
    node_(p) {
        let n = this.fs;
        for (const s of this.resolve(p).split('/').filter(Boolean)) {
            if (!n.d || !Object.prototype.hasOwnProperty.call(n.d, s)) return null;
            n = n.d[s];
        }
        return n;
    }
    isDir(p) { const n = this.node_(p); return !!(n && n.d); }
    read(p) { const n = this.node_(p); return n && n.f !== undefined ? n.f : null; }
    list(p) {
        const n = this.node_(p);
        if (!n || !n.d) return null;
        return Object.entries(n.d).map(([name, c]) => ({ name, dir: !!c.d, size: c.d ? Object.keys(c.d).length : c.f.length }))
            .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
    }
    _count(n = this.fs) { return n.d ? Object.values(n.d).reduce((a, c) => a + this._count(c), 1) : 1; }
    _parent(p) {
        const parts = this.resolve(p).split('/').filter(Boolean), name = parts.pop();
        if (!name || name.length > 40 || name === '__proto__') return null;
        const n = this.node_('/' + parts.join('/'));
        return n && n.d ? { n, name } : null;
    }
    /** null when it worked, otherwise why not. */
    write(p, text) {
        const at = this._parent(p);
        if (!at) return 'no such folder';
        const old = Object.prototype.hasOwnProperty.call(at.n.d, at.name) ? at.n.d[at.name] : null;
        if (old && old.d) return 'that is a folder';
        if (String(text).length > FILE_MAX) return 'file too big';
        if (!old && this._count() > FILES_MAX) return 'disk full';
        at.n.d[at.name] = file(text);
        this._touch();
        return null;
    }
    mkdir(p) {
        const at = this._parent(p);
        if (!at) return 'no such folder';
        if (Object.prototype.hasOwnProperty.call(at.n.d, at.name)) return 'already there';
        if (this._count() > FILES_MAX) return 'disk full';
        at.n.d[at.name] = dir();
        this._touch();
        return null;
    }
    remove(p) {
        const at = this._parent(p);
        if (!at || !Object.prototype.hasOwnProperty.call(at.n.d, at.name)) return 'no such file';
        if (at.n === this.fs) return 'the system needs that folder';
        delete at.n.d[at.name];
        this._touch();
        return null;
    }

    // ---- the log -----------------------------------------------------------------------------------------------------
    note(text, from = null, bad = false) {
        const last = this.log[this.log.length - 1];
        if (last && last.text === text && last.from === from) { last.n = (last.n || 1) + 1; last.t = this.net.t; }
        else this.log.push({ t: this.net.t, text, from, bad });
        if (this.log.length > LOG_MAX) this.log.shift();
        if (bad) this._tell('alert', { text, from });
    }

    // ---- the network's side ------------------------------------------------------------------------------------------
    /** ms this machine takes over an answer now. */
    lag() { return this.cpu > 70 ? (this.cpu - 70) * 4.5 : 0.05; }
    blocks(ip) { return this.firewall.blocked.includes(ip); }

    /** Something arrived: the answer, { refused: true }, or null (no answer at all). */
    receive({ proto, port, data, from }) {
        if (!this.up) return null;
        if (this.blocks(from)) return null;
        if (proto === 'icmp') { this.note('pinged', from); return { ttl: 64 }; }
        const kind = Object.keys(SERVICES).find((k) => SERVICES[k].port === port), s = kind && this.services[kind];
        if (!s || !s.on) return this.firewall.on ? null : { refused: true };
        const d = data || { op: 'syn' };
        if (d.op === 'syn') {
            this.note('ports looked at', from);
            return { service: kind, label: SERVICES[kind].label, hole: s.patched ? null : SERVICES[kind].hole };
        }
        if (kind === 'remote' && d.op === 'login') return this._login(d, from);
        if (kind === 'remote' && d.op === 'key') return { ok: d.epoch === this.epoch, user: this.user };
        if (d.op === 'break') {
            if (s.patched) { this.note(`${SERVICES[kind].hole} tried on ${kind}: patched`, from, true); return { ok: false }; }
            this.note(`broken into through ${kind} (${SERVICES[kind].hole})`, from, true);
            return { ok: true, epoch: this.epoch, user: this.user };
        }
        if (kind === 'web' && d.op === 'get') {
            let p = '/www/' + (d.path || 'index.html');
            if (this.isDir(p)) p += '/index.html';
            const text = this.read(this.resolve(p).startsWith('/www/') ? p : '/nowhere');
            return text === null ? { status: 404, size: 300 } : { status: 200, text, size: text.length + 200 };
        }
        if (kind === 'chat' && d.op === 'msg') {
            const text = String(d.text || '').slice(0, 300);
            this.inbox.push({ from, name: this.net.nameOf(from), text, t: this.net.t });
            if (this.inbox.length > 60) this.inbox.shift();
            this._touch();
            this._tell('message', { from, text });
            return { ok: true };
        }
        return { ok: false };
    }

    _login(d, from) {
        if (d.user === this.user && d.pw === this.password) {
            this.fails[from] = 0;
            this.note(`${this.user} logged in`, from);
            return { ok: true, epoch: this.epoch };
        }
        this.wrong(from, 1);
        return { ok: false };
    }
    /** `n` wrong passwords from an address; with the lockout on, ten in a row shut it out. */
    wrong(from, n) {
        this.fails[from] = (this.fails[from] || 0) + n;
        this.note('wrong password', from, this.fails[from] > 4);
        if (this.firewall.lockout && this.fails[from] >= 10 && !this.blocks(from)) {
            this.firewall.blocked.push(from);
            this.note('locked out after 10 wrong passwords', from, true);
            this._touch();
        }
    }

    /** A flood coming in: the firewall drops most of it before it costs anything. */
    flooded(f, dt) {
        const from = this.net.nodes.get(f.from).ip;
        this.floodIn += this.blocks(from) ? f.got * 0.06 : this.firewall.on ? f.got * 0.3 : f.got;
        f.noted = (f.noted || 0) - dt;
        if (f.noted <= 0) { f.noted = 5; this.note('flood coming in', from, true); }
    }

    plant(kind, by, code) {
        if (!VIRUSES[kind]) return false;
        this.virus = { kind, by, code, t: this.net.t };
        this.note(`something was planted here (${kind})`, by, false);
        this._touch();
        this._tell('virus', this.virus);
        return true;
    }

    /** Takes off whatever was planted, throws out everyone who's logged in, and makes their keys useless. */
    clean() {
        const had = this.virus;
        this.virus = null;
        this.epoch++;
        this.sessions.length = 0;
        this._touch();
        return had;
    }

    setPassword(pw) {
        this.password = String(pw).slice(0, 40);
        this.epoch++;
        this.sessions.length = 0;
        this._touch();
    }

    // ---- power ---------------------------------------------------------------------------------------------------------
    _state(s, secs = 0) {
        this.state = s; this.stateT = secs;
        if (s !== 'on') {
            for (const p of this.procs.splice(0)) p.end('gone');
            this.sessions.length = 0;
            this.hot = 0;
        }
        this.net.changed();
        this._touch();
        this._tell('power', s);
    }
    powerOff() { if (this.state !== 'off') this._state('off'); }
    powerOn() { if (this.state === 'off') this._state('boot', 5); }
    reboot() { this._state('boot', 7); }
    crash(why) {
        if (!this.up) return;
        this.note(`crashed: ${why}`, null, true);
        this._state('crash', 14);
        this.why = why;
        this._tell('crash', why);
    }

    // ---- running programs ----------------------------------------------------------------------------------------------
    /**
     * Runs a program: a generator that yields seconds to wait, or a function given a callback to wait for (its value comes
     * back from the yield). `load`: processor it takes (%).
     */
    run(name, gen, { load = 4, who = this.user, done = null } = {}) {
        const p = {
            pid: this._pid++, name, gen, load, who, wait: 0, hold: false, value: undefined, over: false, t0: this.net.t,
            end: (why) => {
                if (p.over) return;
                p.over = true;
                try { gen.return(); } catch (e) { /* */ }
                const i = this.procs.indexOf(p);
                if (i >= 0) this.procs.splice(i, 1);
                if (done) done(why || null);
            }
        };
        this.procs.push(p);
        this._go(p);
        return p;
    }
    _go(p) {
        for (let guard = 0; guard < 400 && !p.over; guard++) {
            let r;
            p.busy = true;
            try { r = p.gen.next(p.value); } catch (e) { p.busy = false; p.error = e; p.end(e.message); return; }
            p.busy = false;
            p.value = undefined;
            if (p.over) return;
            if (r.done) { p.end(null); return; }
            if (typeof r.value === 'number') { p.wait = r.value; return; }
            if (typeof r.value === 'function') {
                p.hold = true;
                let now = true;
                r.value((v) => { p.value = v; p.hold = false; p.wait = 0; if (!now && !p.over && !p.busy) this._go(p); });
                now = false;
                if (p.hold) return;
            }
        }
    }

    step(dt) {
        if (this.state === 'boot' || this.state === 'crash') {
            this.stateT -= dt;
            if (this.stateT <= 0) { if (this.state === 'crash') this._state('boot', 6); else this._state('on'); }
        }
        let want = 0;
        if (this.up) {
            want = 2;
            for (const p of this.procs) want += p.load;
            if (this.virus) want += { spin: 78, popups: 14, worm: 12, bot: 4, lock: 6 }[this.virus.kind];
            want += this.floodIn * 1.15 + this.floodOut * 0.25;
            // (working flat out, programs take longer)
            const speed = want > 100 ? 100 / want : 1;
            for (const p of this.procs.slice()) {
                if (p.over || p.hold) continue;
                p.wait -= dt * speed;
                if (p.wait <= 0) this._go(p);
            }
            // more than it can take for a while: over it goes
            this.hot = want > 104 ? this.hot + dt * Math.min(2.5, want / 104) : Math.max(0, this.hot - dt * 0.6);
            if (this.hot > 12) this.crash(this.floodIn > 40 ? 'more traffic than it could take' : 'overheated');
        }
        const cpu = Math.min(100, want) * (0.94 + 0.06 * Math.sin(this.net.t * 3.1 + this._pid));
        this.cpu += (cpu - this.cpu) * Math.min(1, dt * 3);
        this.temp += ((this.up ? 33 + this.cpu * 0.55 + this.hot * 1.5 : 24) - this.temp) * Math.min(1, dt * 0.25);
        this._histT -= dt;
        if (this._histT <= 0) {
            this._histT = 0.5;
            const H = this.hist;
            H.cpu.push(this.cpu); H.net.push(this.floodIn + this.floodOut);
            if (H.cpu.length > 80) { H.cpu.shift(); H.net.shift(); }
        }
    }

    // ---- what's kept (sent to whoever joins, and saved) -----------------------------------------------------------------
    save() {
        const { password, wallpaper, fs, services, firewall, virus, epoch, keys, inbox } = this;
        return { on: this.state !== 'off', password, wallpaper, fs, services, firewall, virus, epoch, keys, inbox };
    }
    load(s) {
        if (!s || !s.fs || !s.fs.d || !s.services || !s.firewall) return false;
        const c = JSON.parse(JSON.stringify(s));
        for (const k of ['password', 'wallpaper', 'fs', 'virus', 'epoch', 'keys', 'inbox']) if (c[k] !== undefined) this[k] = c[k];
        for (const k of Object.keys(SERVICES)) if (c.services[k]) this.services[k] = c.services[k];
        this.firewall = Object.assign({ on: false, lockout: false, blocked: [] }, c.firewall);
        if (c.on && this.state === 'off') this._state('on');
        if (!c.on && this.state !== 'off') this._state('off');
        this._touch();
        return true;
    }
}
