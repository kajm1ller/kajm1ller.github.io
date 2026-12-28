/**
 * js/game/computers/shell.js
 *
 * The Terminal's commands. Everything a computer does goes through here, the desktop's buttons included (they run the same
 * lines), so a line and a seed are all another player's game needs to have the same thing happen there (lab.js).
 *
 * A command is a generator: it yields seconds to wait, or a function taking a callback (an answer off the network), so it
 * runs over game time on the machine it's typed on, can be stopped with Ctrl+C, and slows down on a busy machine.
 * The attacks are the game's own invention: no real program, hole or exploit is behind any of them.
 */
import { SERVICES, HOLES, VIRUSES, crackTime, strength } from './machine.js';
import { rngOf, isIp } from './net.js';

const MAX_LINES = 400;
export const COL = { text: 0, dim: 1, good: 2, warn: 3, bad: 4, info: 5, prompt: 6 };
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export class Shell {
    /** `lab`: { net, machines }. `home`: the machine it's typed on. */
    constructor(id, lab, home) {
        this.id = id;
        this.lab = lab;
        this.home = home;
        this.stack = [{ m: home, cwd: '/home', user: home.user }];
        this.lines = [];                // { s, c }
        this.proc = null;
        this.rev = 0;
        this.hist = [];
        this.print(`KajOS 1.0 on ${home.name} (${home.ip})`, COL.info);
        this.print('Type help for the commands.', COL.dim);
    }
    get at() { return this.stack[this.stack.length - 1]; }
    get prompt() { const f = this.at; return `${f.user}@${f.m.name}:${f.cwd}$`; }
    print(s, c = COL.text) {
        for (const part of String(s).split('\n')) this.lines.push({ s: part.slice(0, 400), c });
        if (this.lines.length > MAX_LINES) this.lines.splice(0, this.lines.length - MAX_LINES);
        this.rev++;
    }
    reprint(s, c = COL.text) { this.lines.pop(); this.print(s, c); }

    /** Runs a line. `seed` decides whatever's down to luck in it. */
    exec(line, seed = String(Math.random())) {
        const text = String(line).trim().slice(0, 21000);
        if (this.proc) return false;
        this.print(`${this.prompt} ${text.split('\n')[0].slice(0, 200)}`, COL.prompt);
        if (!text) return true;
        if (this.hist[this.hist.length - 1] !== text) this.hist.push(text);
        if (this.hist.length > 60) this.hist.shift();
        const sp = text.search(/\s/), word = (sp < 0 ? text : text.slice(0, sp)).toLowerCase(), rest = sp < 0 ? '' : text.slice(sp + 1);
        const name = has(ALIAS, word) ? ALIAS[word] : word, cmd = has(COMMANDS, name) ? COMMANDS[name] : null;
        if (!cmd) { this.print(`${word}: no such command. Type help.`, COL.bad); return true; }
        const args = rest.trim() ? rest.trim().split(/\s+/) : [];
        const f = this.at;
        if (!f.m.up) { this.print(`${f.m.name} isn't running.`, COL.bad); return true; }
        const gen = cmd.run({ sh: this, m: f.m, f, args, rest, rng: rngOf(seed), net: this.lab.net, lab: this.lab });
        if (!gen || typeof gen.next !== 'function') return true;
        // (it may be over before run() has handed it back)
        const box = { p: null, over: false };
        const p = box.p = f.m.run(name, gen, {
            load: cmd.load || 4, who: f.user,
            done: () => { box.over = true; if (this.proc === box.p) this.proc = null; this.rev++; }
        });
        if (p.error) this.print(`${name}: ${p.error.message}`, COL.bad);
        if (!box.over) this.proc = p;
        return true;
    }
    stop() {
        if (!this.proc) return;
        const p = this.proc;
        this.proc = null;
        this.print('^C', COL.warn);
        p.end('stopped');
    }

    _drop(from) {
        for (const g of this.stack.splice(from)) { const k = g.m.sessions.indexOf(g.session); if (k >= 0) g.m.sessions.splice(k, 1); }
    }
    /** Every step: a login on another machine ends when that machine, or the way to it, goes. */
    step() {
        for (let i = 1; i < this.stack.length; i++) {
            const f = this.stack[i], prev = this.stack[i - 1].m;
            if (f.m.up && prev.up && f.m.sessions.includes(f.session) && !f.m.blocks(prev.ip) && f.m.net.path(prev.id, f.m.id)) continue;
            if (this.proc) { const p = this.proc; this.proc = null; p.end('gone'); }
            this._drop(i);
            this.print(`Connection to ${f.m.name} closed.`, COL.warn);
            break;
        }
    }
    close() { this.stop(); this._drop(1); }
}

const ALIAS = {
    ssh: 'connect', login: 'connect', ipconfig: 'ip', ifconfig: 'ip', traceroute: 'route', tracert: 'route', dir: 'ls', type: 'cat', cls: 'clear',
    curl: 'get', open: 'get', del: 'rm', nslookup: 'lookup', man: 'help', '?': 'help', logout: 'exit', quit: 'exit', msg: 'say', tasklist: 'ps', md: 'mkdir',
    nmap: 'scan', ddos: 'flood', copy: 'cp', move: 'mv', antivirus: 'clean', log: 'logs', upload: 'send', download: 'fetch', poweroff: 'shutdown'
};

const ask = (c, ip, o) => (cb) => c.net.request(c.m.id, ip, o, cb);
const pad = (s, n) => String(s).padEnd(n);
const ms = (v) => (v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : Math.round(v)) + ' ms';
const secs = (s) => { const t = Math.max(0, Math.floor(s)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

/** The address asked for, or null (having said so). */
function target(c, s, usage) {
    if (!s) { c.sh.print(`Usage: ${usage}`, COL.warn); return null; }
    const ip = c.net.resolve(s);
    if (!ip) { c.sh.print(`${s}: no machine by that name.`, COL.bad); return null; }
    return ip;
}
const nice = (c, ip) => { const n = c.net.nameOf(ip); return n ? `${n} (${ip})` : ip; };
const short = (c, ip) => c.net.nameOf(ip) || ip;
const machineAt = (c, ip) => { const n = c.net.at(ip); return n ? n.machine : null; };

/** Is there a way into `ip` from this machine (a password that worked, or a hole used)? Asks it over the network. */
function* getKey(c, ip) {
    const epoch = c.m.keys[ip], m = machineAt(c, ip);
    if (epoch === undefined || !m) return false;
    const r = yield ask(c, ip, { proto: 'icmp', timeout: 2 });
    if (r.ok && m.epoch !== epoch) delete c.m.keys[ip];
    return !!r.ok && m.epoch === epoch;
}

/** Moves the terminal to a machine it has been let into. */
function enter(c, ip) {
    const m = machineAt(c, ip), session = { from: c.m.ip, t: c.net.t };
    m.sessions.push(session);
    m.note('session opened', c.m.ip);
    c.sh.stack.push({ m, cwd: '/home', user: m.user, session });
    c.sh.print(`Connected to ${m.name}. Type exit to come back.`, COL.good);
}

export const COMMANDS = {
    help: {
        group: 'Files', use: 'help [command]', text: 'This list, or how to use one command', run(c) {
            const a = c.args[0], name = a && (has(ALIAS, a) ? ALIAS[a] : a), one = name && has(COMMANDS, name) ? COMMANDS[name] : null;
            if (one) { c.sh.print(one.use, COL.info); c.sh.print(one.text); if (one.more) c.sh.print(one.more, COL.dim); return; }
            for (const g of ['Files', 'Network', 'This computer', 'Defending', 'Attacking']) {
                c.sh.print(g, COL.info);
                for (const k of Object.values(COMMANDS)) if (k.group === g) c.sh.print(`  ${pad(k.use, 33)}${k.text}`);
            }
            c.sh.print('Ctrl+C stops a command. Tab finishes a name. Up and down go through what you typed.', COL.dim);
        }
    },
    ls: {
        group: 'Files', use: 'ls [folder]', text: 'What is in a folder', run(c) {
            const p = c.m.resolve(c.args[0] || '.', c.f.cwd), l = c.m.list(p);
            if (!l) { c.sh.print(`${p}: no such folder`, COL.bad); return; }
            if (!l.length) c.sh.print('(empty)', COL.dim);
            for (const e of l) c.sh.print(e.dir ? `${pad(e.name + '/', 26)}folder` : `${pad(e.name, 26)}${e.size} bytes`, e.dir ? COL.info : COL.text);
        }
    },
    cd: {
        group: 'Files', use: 'cd <folder>', text: 'Go to a folder', run(c) {
            const p = c.m.resolve(c.args[0] || '/home', c.f.cwd);
            if (c.m.isDir(p)) c.f.cwd = p; else c.sh.print(`${p}: no such folder`, COL.bad);
        }
    },
    cat: {
        group: 'Files', use: 'cat <file>', text: 'Show a file', run(c) {
            const a = c.rest.trim();
            if (!a) { c.sh.print('Usage: cat <file>', COL.warn); return; }
            const t = c.m.read(c.m.resolve(a, c.f.cwd));
            if (t === null) c.sh.print(`${a}: no such file`, COL.bad); else c.sh.print(t);
        }
    },
    write: {
        group: 'Files', use: 'write <file> <text>', text: 'Put text in a file', run(c) {
            const i = c.rest.search(/\s/), name = i < 0 ? c.rest : c.rest.slice(0, i);
            if (!name) { c.sh.print('Usage: write <file> <text>', COL.warn); return; }
            const e = c.m.write(c.m.resolve(name, c.f.cwd), i < 0 ? '' : c.rest.slice(i + 1));
            c.sh.print(e ? `${name}: ${e}` : `Saved ${name}`, e ? COL.bad : COL.good);
        }
    },
    mkdir: { group: 'Files', use: 'mkdir <folder>', text: 'Make a folder', run(c) { const e = c.args[0] ? c.m.mkdir(c.m.resolve(c.args[0], c.f.cwd)) : 'which folder?'; if (e) c.sh.print(e, COL.bad); } },
    rm: { group: 'Files', use: 'rm <file>', text: 'Delete a file or folder', run(c) { const e = c.args[0] ? c.m.remove(c.m.resolve(c.args[0], c.f.cwd)) : 'which file?'; c.sh.print(e || `Deleted ${c.args[0]}`, e ? COL.bad : COL.dim); } },
    cp: { group: 'Files', use: 'cp <file> <to>', text: 'Copy a file', run(c) { copy(c, false); } },
    mv: { group: 'Files', use: 'mv <file> <to>', text: 'Move or rename a file', run(c) { copy(c, true); } },
    clear: { group: 'Files', use: 'clear', text: 'Empty the screen', run(c) { c.sh.lines.length = 0; c.sh.rev++; } },
    echo: { group: 'Files', use: 'echo <text>', text: 'Say it back', run(c) { c.sh.print(c.rest); } },

    ip: {
        group: 'Network', use: 'ip', text: "This computer's address", run(c) {
            const l = c.m.node.links[0], other = l && c.net.nodes.get(l.a === c.m.id ? l.b : l.a);
            c.sh.print(`Name      ${c.m.name}\nAddress   ${c.m.ip}\nPlugged   ${other ? `${other.name}, ${l.mbps} Mbit/s` : 'nothing'}`);
        }
    },
    ping: {
        group: 'Network', use: 'ping <computer> [times]', text: 'Is it there, and how far', *run(c) {
            const ip = target(c, c.args[0], 'ping <computer> [times]');
            if (!ip) return;
            const n = Math.max(1, Math.min(100, parseInt(c.args[1], 10) || 4));
            c.sh.print(`Pinging ${nice(c, ip)} with 64 bytes`);
            const got = [];
            let sent = 0;
            try {
                for (let i = 0; i < n; i++) {
                    if (i) yield 0.7;
                    sent++;
                    const r = yield ask(c, ip, { proto: 'icmp', size: 64, timeout: 2 });
                    if (r.ok) { got.push(r.ms); c.sh.print(`  answer from ${ip}: ${ms(r.ms)}`, r.ms > 60 ? COL.warn : COL.good); }
                    else c.sh.print(`  ${r.error}`, COL.bad);
                }
            } finally {
                const lost = sent - got.length;
                c.sh.print(`${sent} sent, ${got.length} back, ${Math.round(lost / Math.max(1, sent) * 100)}% lost` +
                    (got.length ? `. Fastest ${ms(Math.min(...got))}, average ${ms(got.reduce((a, b) => a + b, 0) / got.length)}` : ''), COL.dim);
            }
        }
    },
    route: {
        group: 'Network', use: 'route <computer>', text: 'Each stop on the way there', *run(c) {
            const ip = target(c, c.args[0], 'route <computer>');
            if (!ip) return;
            c.sh.print(`The way to ${nice(c, ip)}`);
            for (let hop = 1; hop <= 12; hop++) {
                const r = yield ask(c, ip, { proto: 'icmp', ttl: hop, timeout: 1.5 });
                if (r.error) c.sh.print(`  ${pad(hop, 3)} *  ${r.error}`, COL.bad);
                else c.sh.print(`  ${pad(hop, 3)} ${pad(nice(c, r.ip), 28)} ${ms(r.ms)}`);
                if (r.error || !r.expired) return;
                yield 0.15;
            }
        }
    },
    lookup: { group: 'Network', use: 'lookup <name>', text: "A computer's address", run(c) { const ip = target(c, c.args[0], 'lookup <name>'); if (ip) c.sh.print(`${c.net.nameOf(ip) || 'no name'}  ${ip}`); } },
    scan: {
        group: 'Network', use: 'scan [computer | network]', text: 'Which computers and open ports there are', load: 12,
        more: 'scan            everything near you\nscan 10.0.2     every address from 10.0.2.1 to 10.0.2.254\nscan red-01     the ports of one computer, and any holes in them',
        *run(c) {
            const a = (c.args[0] || c.m.ip.split('.').slice(0, 3).join('.')).replace(/\/24$/, '').replace(/\.(0|\*)$/, '');
            if (/^\d+\.\d+\.\d+$/.test(a)) {
                c.sh.print(`Looking through ${a}.1 to ${a}.254`);
                let n = 0;
                const last = (x) => Number(x.ip.split('.')[3]);
                const list = [...c.net.nodes.values()].filter((x) => x.ip && x.ip.startsWith(a + '.') && x.ip !== c.m.ip).sort((p, q) => last(p) - last(q));
                yield 0.8;
                for (const x of list) {
                    const r = yield ask(c, x.ip, { proto: 'icmp', timeout: 0.8 });
                    if (r.ok) { n++; c.sh.print(`  ${pad(x.ip, 16)}${pad(x.name, 14)}${ms(r.ms)}`, COL.good); }
                    yield 0.12;
                }
                c.sh.print(`${n} answered.`, COL.dim);
                return;
            }
            const ip = target(c, a, 'scan [computer | network]');
            if (!ip) return;
            c.sh.print(`Ports on ${nice(c, ip)}`);
            let open = 0, silent = 0, holes = 0;
            for (const [k, s] of Object.entries(SERVICES)) {
                const r = yield ask(c, ip, { port: s.port, timeout: 0.9 });
                if (r.ok && r.data && r.data.service) {
                    open++;
                    if (r.data.hole) holes++;
                    c.sh.print(`  ${pad(s.port, 6)}${pad(k, 9)}${pad('open', 9)}${r.data.hole ? 'hole: ' + r.data.hole : 'patched'}`, r.data.hole ? COL.warn : COL.good);
                } else {
                    if (r.error !== 'connection refused') silent++;
                    c.sh.print(`  ${pad(s.port, 6)}${pad(k, 9)}${r.error === 'connection refused' ? 'closed' : 'no answer'}`, COL.dim);
                }
                yield 0.25;
            }
            if (silent === Object.keys(SERVICES).length) c.sh.print('Nothing answers: it is off, unreachable, or its firewall has blocked you.', COL.warn);
            else if (holes) c.sh.print(`${holes} hole${holes > 1 ? 's' : ''}. Try: break ${short(c, ip)}`, COL.warn);
            else if (open) c.sh.print(`No holes. A weak password may still let you in: crack ${short(c, ip)}`, COL.dim);
        }
    },
    get: {
        group: 'Network', use: 'get <computer>[/page]', text: 'Read a web page', *run(c) {
            const [host, ...p] = (c.args[0] || '').replace(/^https?:\/\//, '').split('/');
            const ip = target(c, host, 'get <computer>[/page]');
            if (!ip) return;
            const r = yield ask(c, ip, { port: 80, data: { op: 'get', path: p.join('/') }, timeout: 3 });
            if (r.error) c.sh.print(r.error, COL.bad);
            else if (r.data.status !== 200) c.sh.print(`${r.data.status || 'No answer'}: no such page`, COL.bad);
            else c.sh.print(r.data.text);
        }
    },
    connect: {
        group: 'Network', use: 'connect <computer> [password]', text: 'Log in to another computer', *run(c) {
            const ip = target(c, c.args[0], 'connect <computer> [password]');
            if (!ip) return;
            const m = machineAt(c, ip);
            if (m === c.m) { c.sh.print("That's this one.", COL.warn); return; }
            if (c.sh.stack.length > 6) { c.sh.print('Too many logins inside each other.', COL.bad); return; }
            c.sh.print(`Connecting to ${nice(c, ip)}...`);
            if (yield* getKey(c, ip)) { yield 0.3; if (m.up) enter(c, ip); return; }
            const pw = c.rest.trim().slice(c.args[0].length).trim();
            const r = yield ask(c, ip, { port: 22, data: pw ? { op: 'login', user: m ? m.user : '', pw } : { op: 'syn' }, timeout: 3 });
            if (r.error || !m) { c.sh.print(r.error || 'Nothing there to log in to.', COL.bad); return; }
            if (!pw) { c.sh.print(`It wants a password: connect ${c.args[0]} <password>`, COL.warn); return; }
            yield 0.5;
            if (!r.data.ok) { c.sh.print('Wrong password.', COL.bad); return; }
            c.m.keys[ip] = r.data.epoch;
            c.m._touch();
            if (m.up) enter(c, ip);
        }
    },
    exit: {
        group: 'Network', use: 'exit', text: 'Come back from another computer', run(c) {
            if (c.sh.stack.length < 2) { c.sh.print('You are on your own computer.', COL.dim); return; }
            c.sh._drop(c.sh.stack.length - 1);
            c.sh.print(`Back on ${c.sh.at.m.name}.`, COL.dim);
        }
    },
    send: {
        group: 'Network', use: 'send <file> <computer>', text: 'Put a file on another computer', *run(c) {
            const ip = target(c, c.args[1], 'send <file> <computer>');
            if (!ip) return;
            const t = c.m.read(c.m.resolve(c.args[0], c.f.cwd)), m = machineAt(c, ip);
            if (t === null) { c.sh.print(`${c.args[0]}: no such file`, COL.bad); return; }
            const r = yield ask(c, ip, { port: 445, size: t.length + 200, timeout: 3 });
            if (r.error || !m) { c.sh.print(r.error || 'Nothing there to send it to.', COL.bad); return; }
            const name = c.args[0].split('/').pop();
            for (let k = 0; k < 4; k++) { yield 0.2; yield ask(c, ip, { port: 445, size: t.length / 4, timeout: 1 }); }
            const e = m.up ? m.write('/received/' + name, t) : 'it went away';
            if (!e) m.note(`file received: ${name}`, c.m.ip);
            c.sh.print(e ? `Not sent: ${e}` : `Sent ${name} to ${m.name}, in /received`, e ? COL.bad : COL.good);
        }
    },
    fetch: {
        group: 'Network', use: 'fetch <computer> <file>', text: 'Take a file off a computer you can get into', *run(c) {
            const ip = target(c, c.args[1] ? c.args[0] : '', 'fetch <computer> <file>');
            if (!ip) return;
            if (!(yield* getKey(c, ip))) { c.sh.print('No way in: connect with a password, crack it or break in first.', COL.bad); return; }
            const m = machineAt(c, ip), p = m.resolve(c.args[1], '/home'), t = m.read(p);
            if (t === null) { c.sh.print(`${p}: no such file there`, COL.bad); return; }
            for (let k = 0; k < 3; k++) { yield 0.2; yield ask(c, ip, { port: 445, size: t.length / 3, timeout: 1 }); }
            m.note(`file taken: ${p}`, c.m.ip, true);
            const name = p.split('/').pop(), e = c.m.write('/received/' + name, t);
            c.sh.print(e || `Got ${name}, in /received`, e ? COL.bad : COL.good);
        }
    },
    say: {
        group: 'Network', use: 'say <computer> <text>', text: 'Send a message', *run(c) {
            const ip = target(c, c.args[1] ? c.args[0] : '', 'say <computer> <text>');
            if (!ip) return;
            const text = c.rest.trim().slice(c.args[0].length).trim();
            const r = yield ask(c, ip, { port: 5190, data: { op: 'msg', text }, size: text.length + 80, timeout: 3 });
            const ok = r.ok && r.data.ok;
            c.sh.print(ok ? `Sent to ${short(c, ip)}` : `Not delivered: ${r.error || 'no answer'}`, ok ? COL.good : COL.bad);
        }
    },

    ps: {
        group: 'This computer', use: 'ps', text: 'What is running', run(c) {
            c.sh.print(`${pad('PID', 6)}${pad('PROGRAM', 18)}${pad('WHO', 10)}${pad('CPU', 6)}FOR`, COL.info);
            for (const p of c.m.procs) c.sh.print(`${pad(p.pid, 6)}${pad(p.name, 18)}${pad(p.who, 10)}${pad(p.load + '%', 6)}${secs(c.net.t - p.t0)}`);
            if (c.m.virus) c.sh.print(`${pad(13, 6)}${pad('svch0st', 18)}${pad('?', 10)}${pad('?', 6)}${secs(c.net.t - c.m.virus.t)}`, COL.bad);
            c.sh.print(`Processor ${Math.round(c.m.cpu)}%, ${Math.round(c.m.temp)} C`, COL.dim);
        }
    },
    kill: {
        group: 'This computer', use: 'kill <pid>', text: 'Stop a program', run(c) {
            const n = Number(c.args[0]), p = c.m.procs.find((x) => x.pid === n);
            if (n === 13 && c.m.virus) c.sh.print('It starts itself up again. Use clean.', COL.warn);
            else if (!p) c.sh.print('No such program. See ps.', COL.bad);
            else { p.end('killed'); c.sh.print(`Stopped ${p.name}`, COL.dim); }
        }
    },
    reboot: { group: 'This computer', use: 'reboot', text: 'Start it again', *run(c) { c.sh.print('Restarting...', COL.warn); yield 0.6; c.m.reboot(); } },
    shutdown: { group: 'This computer', use: 'shutdown', text: 'Switch it off', *run(c) { c.sh.print('Shutting down...', COL.warn); yield 0.6; c.m.powerOff(); } },
    wake: {
        group: 'This computer', use: 'wake <computer>', text: 'Switch another one on', *run(c) {
            const ip = target(c, c.args[0], 'wake <computer>'), m = ip && machineAt(c, ip);
            if (!m) { if (ip) c.sh.print('Nothing there to wake.', COL.bad); return; }
            yield 0.4;
            if (m.state !== 'off') c.sh.print(`${m.name} is on already.`, COL.dim);
            else { m.powerOn(); c.sh.print(`${m.name} is starting up.`, COL.good); }
        }
    },
    whoami: { group: 'This computer', use: 'whoami', text: 'Who and where you are', run(c) { c.sh.print(`${c.f.user} on ${c.m.name}${c.sh.stack.length > 1 ? `, by way of ${c.sh.stack.slice(0, -1).map((f) => f.m.name).join(', ')}` : ''}`); } },
    wallpaper: { group: 'This computer', use: 'wallpaper <1-5>', text: 'Change the desktop', run(c) { const n = parseInt(c.args[0], 10); if (n >= 1 && n <= 5) { c.m.wallpaper = n - 1; c.m._touch(); } else c.sh.print('Usage: wallpaper <1-5>', COL.warn); } },

    logs: {
        group: 'Defending', use: 'logs [clear]', text: 'Who has been at this computer', run(c) {
            if (c.args[0] === 'clear') { c.m.log.length = 0; c.sh.print('Log emptied.', COL.dim); return; }
            if (!c.m.log.length) c.sh.print('Nothing yet.', COL.dim);
            for (const e of c.m.log.slice(-30)) c.sh.print(`${pad(secs(c.net.t - e.t) + ' ago', 11)}${pad(e.from ? short(c, e.from) : '', 13)}${e.text}${e.n ? ` (x${e.n})` : ''}`, e.bad ? COL.bad : COL.text);
        }
    },
    firewall: {
        group: 'Defending', use: 'firewall on|off|block|allow', text: 'Keep things out',
        more: 'firewall on              closed ports stop answering, and most of a flood is dropped\nfirewall lockout on|off  ten wrong passwords in a row and that computer is shut out\nfirewall block red-01    nothing from that computer gets in\nfirewall allow red-01    let it in again',
        run(c) {
            const F = c.m.firewall, a = c.args[0];
            if (a === 'on' || a === 'off') { F.on = a === 'on'; c.m._touch(); }
            else if (a === 'lockout' && c.args[1]) { F.lockout = c.args[1] === 'on'; c.m._touch(); }
            else if ((a === 'block' || a === 'allow') && c.args[1]) {
                const ip = target(c, c.args[1], '');
                if (!ip) return;
                F.blocked = F.blocked.filter((x) => x !== ip);
                if (a === 'block') F.blocked = [...F.blocked.slice(-59), ip]; else c.m.fails[ip] = 0;
                c.m._touch();
            } else if (a) { c.sh.print(COMMANDS.firewall.more, COL.dim); return; }
            c.sh.print(`Firewall ${F.on ? 'on' : 'off'}, lockout ${F.lockout ? 'on' : 'off'}${F.blocked.length ? ', blocked: ' + F.blocked.map((x) => short(c, x)).join(', ') : ''}`, F.on ? COL.good : COL.warn);
        }
    },
    services: {
        group: 'Defending', use: 'services [name on|off]', text: 'What other computers can reach', run(c) {
            const s = has(SERVICES, c.args[0] || '') && c.m.services[c.args[0]];
            if (s && (c.args[1] === 'on' || c.args[1] === 'off')) { s.on = c.args[1] === 'on'; c.m._touch(); }
            for (const [k, d] of Object.entries(SERVICES)) { const v = c.m.services[k]; c.sh.print(`  ${pad(d.port, 6)}${pad(k, 9)}${pad(v.on ? 'on' : 'off', 6)}${v.patched ? 'patched' : 'has a hole: ' + d.hole}`, v.on ? (v.patched ? COL.good : COL.warn) : COL.dim); }
        }
    },
    patch: {
        group: 'Defending', use: 'patch', text: 'Close the holes in this computer', load: 30, *run(c) {
            const list = Object.keys(SERVICES).filter((k) => !c.m.services[k].patched);
            if (!list.length) { c.sh.print('Everything is patched.', COL.good); return; }
            for (const k of list) {
                c.sh.print(`Patching ${k}...`);
                yield 2.2;
                c.m.services[k].patched = true;
                c.m._touch();
                c.sh.reprint(`Patching ${k}... done`, COL.good);
            }
        }
    },
    passwd: {
        group: 'Defending', use: 'passwd <new password>', text: 'Change the password', run(c) {
            const pw = c.rest.trim();
            if (!pw) { c.sh.print('Usage: passwd <new password>', COL.warn); return; }
            c.m.setPassword(pw);
            if (c.f.session) c.m.sessions.push(c.f.session);      // (whoever changed it stays; everyone else is out)
            c.sh.print(`Changed. It is ${strength(pw)}. Anyone who had got in has to start again.`, strength(pw) === 'weak' ? COL.warn : COL.good);
        }
    },
    clean: {
        group: 'Defending', use: 'clean', text: 'Find and take off anything planted here', load: 35, *run(c) {
            c.sh.print('Checking 0%');
            for (let k = 10; k <= 100; k += 10) { yield 0.45; c.sh.reprint(`Checking ${k}%`); }
            const had = c.m.clean();
            if (c.f.session) c.m.sessions.push(c.f.session);
            c.sh.print(had ? `Took off: ${had.kind}, planted from ${short(c, had.by)}` : 'Nothing found.', had ? COL.good : COL.dim);
            if (Object.values(c.m.services).some((s) => s.on && !s.patched)) c.sh.print('There are still holes here: patch', COL.warn);
        }
    },
    who: {
        group: 'Defending', use: 'who [kick]', text: 'Who is logged in here (and throw them out)', run(c) {
            const others = c.m.sessions.filter((s) => s !== c.f.session);
            if (c.args[0] === 'kick') { c.m.sessions = c.m.sessions.filter((s) => s === c.f.session); c.sh.print(`${others.length} thrown out. Change the password to keep them out.`, COL.warn); return; }
            if (!others.length) c.sh.print('Nobody else.', COL.dim);
            for (const s of others) c.sh.print(`${c.m.user} from ${short(c, s.from)}, ${secs(c.net.t - s.t)}`, COL.bad);
        }
    },

    crack: {
        group: 'Attacking', use: 'crack <computer>', text: 'Guess its password', load: 55, *run(c) {
            const ip = target(c, c.args[0], 'crack <computer>');
            if (!ip) return;
            const m = machineAt(c, ip);
            if (!m) { c.sh.print('Nothing there to log in to.', COL.bad); return; }
            c.sh.print(`Guessing the password of ${nice(c, ip)}`);
            const need = crackTime(m.password) * (0.75 + c.rng() * 0.5);
            let t = 0, tries = 0, miss = 0, shown = false;
            while (t < 180) {
                const r = yield ask(c, ip, { port: 22, timeout: 1.5 });
                if (r.error) {
                    if (r.error === 'connection refused') { c.sh.print('Its remote login is off.', COL.bad); return; }
                    if (++miss >= 3) { c.sh.print(tries ? 'It stopped answering: you may have been locked out.' : r.error, COL.bad); return; }
                    continue;
                }
                miss = 0;
                yield 0.5;
                t += 0.5;
                tries += 1200 + Math.floor(c.rng() * 500);
                if (t >= need) {
                    c.m.keys[ip] = m.epoch;
                    c.m._touch();
                    m.note('password guessed', c.m.ip, true);
                    c.sh.print(`Got in after ${tries.toLocaleString('en-US')} guesses. The password is: ${m.password}`, COL.good);
                    c.sh.print(`Now: connect ${short(c, ip)}`, COL.dim);
                    return;
                }
                m.wrong(c.m.ip, 2);
                const s = `  ${tries.toLocaleString('en-US')} guesses, ${Math.round(t)} s`;
                if (shown) c.sh.reprint(s, COL.dim); else c.sh.print(s, COL.dim);
                shown = true;
            }
            c.sh.print('Gave up: that password is too good.', COL.bad);
        }
    },
    break: {
        group: 'Attacking', use: 'break <computer> [service]', text: 'Get in through a hole scan found', load: 40, *run(c) {
            const ip = target(c, c.args[0], 'break <computer> [service]');
            if (!ip) return;
            const a = c.args[1], up = (a || '').toUpperCase();
            const kinds = (a ? [has(HOLES, up) ? HOLES[up] : a.toLowerCase()] : Object.keys(SERVICES)).filter((k) => has(SERVICES, k));
            if (!kinds.length) { c.sh.print(`Services: ${Object.keys(SERVICES).join(', ')}`, COL.warn); return; }
            for (const k of kinds) {
                c.sh.print(`${SERVICES[k].hole} on ${k}...`);
                yield 1.3;
                const r = yield ask(c, ip, { port: SERVICES[k].port, data: { op: 'break' }, size: 900, timeout: 1.5 });
                if (r.ok && r.data.ok) {
                    c.m.keys[ip] = r.data.epoch;
                    c.m._touch();
                    c.sh.reprint(`${SERVICES[k].hole} on ${k}... in`, COL.good);
                    c.sh.print(`You can get into ${nice(c, ip)}: connect, fetch or plant`, COL.good);
                    return;
                }
                c.sh.reprint(`${SERVICES[k].hole} on ${k}... ${r.error || 'patched'}`, COL.bad);
            }
            c.sh.print('No way in.', COL.bad);
        }
    },
    plant: {
        group: 'Attacking', use: 'plant <computer> <what>', text: `Leave something nasty: ${Object.keys(VIRUSES).join(', ')}`, load: 15,
        more: Object.entries(VIRUSES).map(([k, t]) => `${pad(k, 8)}${t}`).join('\n'),
        *run(c) {
            const kind = (c.args[1] || '').toLowerCase();
            if (!has(VIRUSES, kind)) { c.sh.print('Usage: plant <computer> <what>\n' + COMMANDS.plant.more, COL.warn); return; }
            const ip = target(c, c.args[0], 'plant <computer> <what>');
            if (!ip) return;
            if (!(yield* getKey(c, ip))) { c.sh.print('No way in: crack its password or break in first.', COL.bad); return; }
            for (let k = 0; k < 3; k++) { yield 0.4; yield ask(c, ip, { port: 445, size: 3000, timeout: 1, kind: 'virus' }); }
            const m = machineAt(c, ip);
            if (!m.up || c.m.keys[ip] !== m.epoch) { c.sh.print('It went away.', COL.bad); return; }
            const code = String(1000 + Math.floor(c.rng() * 9000));
            m.plant(kind, c.m.ip, code);
            c.sh.print(`Planted ${kind} on ${m.name}.`, COL.good);
            if (kind === 'lock') { c.sh.print(`The code that unlocks it: ${code}`, COL.info); c.m.write('/home/codes.txt', (c.m.read('/home/codes.txt') || '') + `${m.name} ${code}\n`); }
        }
    },
    flood: {
        group: 'Attacking', use: 'flood <computer> [seconds]', text: 'Bury it in traffic until it falls over', load: 25, *run(c) {
            const ip = target(c, c.args[0], 'flood <computer> [seconds]');
            if (!ip) return;
            if (ip === c.m.ip) { c.sh.print('Not yourself.', COL.warn); return; }
            const n = Math.max(3, Math.min(120, parseInt(c.args[1], 10) || 25)), m = machineAt(c, ip);
            if (!m) { c.sh.print('Nothing there to flood.', COL.bad); return; }
            const bots = c.lab.machines.filter((b) => b !== m && b !== c.m && b.up && b.virus && b.virus.kind === 'bot' && b.virus.by === c.m.ip);
            const flows = [c.m, ...bots].map((b) => c.net.addFlow({ from: b.id, ip, mbps: 95, seconds: n + 1 }));
            c.sh.print(`Flooding ${nice(c, ip)}${bots.length ? ` with ${bots.length} bot${bots.length > 1 ? 's' : ''}` : ''}`);
            try {
                for (let t = 0; t < n; t++) {
                    const s = `  ${pad(t + ' s', 6)}${Math.round(flows.reduce((a, f) => a + f.got, 0))} Mbit/s arriving`;
                    if (t) c.sh.reprint(s, COL.dim); else c.sh.print(s, COL.dim);
                    yield 1;
                    if (!m.up) { c.sh.print(`${m.name} has gone down.`, COL.good); return; }
                    if (!c.net.path(c.m.id, m.id)) { c.sh.print('It is unreachable.', COL.bad); return; }
                }
                c.sh.print('Stopped. It is still up' + (m.firewall.on ? ': its firewall drops most of it. More bots would help.' : '.'), COL.warn);
            } finally { for (const f of flows) f.on = false; }
        }
    },
    bots: {
        group: 'Attacking', use: 'bots', text: 'Computers you have planted a bot on', run(c) {
            const l = c.lab.machines.filter((b) => b.virus && b.virus.kind === 'bot' && b.virus.by === c.m.ip);
            if (!l.length) c.sh.print('None. plant <computer> bot', COL.dim);
            for (const b of l) c.sh.print(`${pad(b.name, 14)}${b.up ? 'ready' : 'down'}`, b.up ? COL.good : COL.dim);
        }
    }
};

function copy(c, move) {
    const from = c.args[1] ? c.m.resolve(c.args[0], c.f.cwd) : null, t = from && c.m.read(from);
    if (!from) { c.sh.print(`Usage: ${move ? 'mv' : 'cp'} <file> <to>`, COL.warn); return; }
    if (t === null) { c.sh.print(`${c.args[0]}: no such file`, COL.bad); return; }
    let to = c.m.resolve(c.args[1], c.f.cwd);
    if (c.m.isDir(to)) to = c.m.resolve(from.split('/').pop(), to);
    if (to === from) return;
    const e = c.m.write(to, t);
    if (e) c.sh.print(e, COL.bad); else if (move) c.m.remove(from);
}

/** What Tab would finish: `line` with its last word completed (a command, a computer's name or a file), or null. */
export function complete(sh, line) {
    const parts = line.split(/\s+/), last = parts.pop(), low = last.toLowerCase();
    let pool;
    if (!parts.length) pool = Object.keys(COMMANDS);
    else if (parts.length === 2 && parts[0] === 'plant') pool = Object.keys(VIRUSES);
    else if (/^(ls|cd|cat|write|rm|cp|mv|mkdir)$/.test(parts[0]) || (parts[0] === 'send' && parts.length === 1)) {
        const d = last.slice(0, last.lastIndexOf('/') + 1);
        pool = (sh.at.m.list(sh.at.m.resolve(d || '.', sh.at.cwd)) || []).map((e) => d + e.name + (e.dir ? '/' : ''));
    } else pool = [...sh.lab.net.nodes.values()].map((n) => n.name).filter(Boolean);
    const hits = pool.filter((p) => p.toLowerCase().startsWith(low));
    if (!hits.length) return null;
    let out = hits[0];
    for (const h of hits) while (!h.toLowerCase().startsWith(out.toLowerCase())) out = out.slice(0, -1);
    return [...parts, out].join(' ') + (hits.length === 1 && !out.endsWith('/') ? ' ' : '');
}
