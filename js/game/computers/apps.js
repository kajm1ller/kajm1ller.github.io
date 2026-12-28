/**
 * js/game/computers/apps.js
 *
 * The programs on a computer's desktop (desktop.js). Each: { title, col, icon(ctx), w, h, draw(win, desk, x, y, w, h,
 * focus), init, arg, key, step, close, live (s between pictures while it's open), many (more than one window) }. A window's
 * own things are in `win.s`. Whatever changes a computer goes through a command line (desk.inTerminal / quietly / lab.act).
 */
import { UI, Field } from './desktop.js';
import { complete } from './shell.js';
import { SERVICES, VIRUSES, strength } from './machine.js';

const TERM = ['#d6e2e0', '#7d9297', '#7fd68a', '#f2c14e', '#ff8272', '#6ec5e8', '#f0b97a'];
const ago = (s) => (s < 60 ? `${Math.max(0, Math.floor(s))} s` : `${Math.floor(s / 60)} min`);
/** Computers you could pick: every other one, by name. */
const others = (d) => d.lab.machines.filter((m) => m !== d.m);
const canEnter = (d, m) => m.up && d.m.keys[m.ip] === m.epoch && !!d.lab.net.path(d.m.id, m.id);

export const APPS = {
    terminal: {
        title: 'Terminal', col: '#23343b', w: 700, h: 440, many: true, minW: 360,
        icon(c) { c.beginPath(); c.moveTo(-10, -8); c.lineTo(-2, 0); c.lineTo(-10, 8); c.moveTo(2, 9); c.lineTo(11, 9); c.stroke(); },
        init(w, d, arg) {
            w.s.tag = arg || `t-${d.lab.who}-${++d.termN}`;
            w.s.sh = d.lab.shell(d.m.id, w.s.tag);
            w.s.in = new Field('', 400); w.s.up = 0; w.s.h = -1;
            if (d.termN === 1) { w.x = 330; w.y = 60; }
        },
        close(w, d) { d.lab.act({ m: d.m.id, sh: w.s.tag, op: 'close' }); },
        // (a reset does away with every terminal: a new one in the same window)
        step(w, d) { w.s.sh = d.lab.shell(d.m.id, w.s.tag); },
        draw(w, d, x, y, ww, hh, focus) {
            const s = w.s.sh, L = 18, c = d.c;
            w.title = s.stack.length > 1 ? `Terminal: ${s.at.m.name}` : 'Terminal';
            d.rect(x, y, ww, hh, s.stack.length > 1 ? '#241318' : '#0f1c21');
            c.font = `14px ${UI.mono}`;
            const cw = c.measureText('M').width, cols = Math.max(10, Math.floor((ww - 22) / cw)), rows = Math.floor((hh - 14) / L);
            const out = [];
            const push = (t, col) => { do { out.push([t.slice(0, cols), col]); t = t.slice(cols); } while (t.length); };
            for (const l of s.lines) push(l.s, l.c);
            let caret = null;
            if (!s.proc) {
                const p = s.prompt + ' ', n = out.length, at = p.length + w.s.in.c;
                push(p + w.s.in.v, 0);
                caret = [n + Math.floor(at / cols), at % cols, p.length, n];
            }
            const max = Math.max(0, out.length - rows + (caret && caret[0] >= out.length ? 1 : 0));
            w.s.up = Math.max(0, Math.min(max, w.s.up));
            const from = max - w.s.up;
            for (let i = 0; i < rows && from + i < out.length; i++) {
                const [t, col] = out[from + i], ty = y + 16 + i * L;
                c.textAlign = 'left';
                if (caret && from + i === caret[3]) {
                    c.fillStyle = TERM[6]; c.fillText(t.slice(0, caret[2]), x + 10, ty);
                    c.fillStyle = TERM[0]; c.fillText(t.slice(caret[2]), x + 10 + cw * Math.min(caret[2], t.length), ty);
                } else { c.fillStyle = TERM[col]; c.fillText(t, x + 10, ty); }
            }
            if (caret && focus && d.t % 1.06 < 0.6) d.rect(x + 10 + caret[1] * cw, y + 8 + (caret[0] - from) * L, cw, 16, 'rgba(240,185,122,0.75)');
            d.hit(x, y, ww, hh, { click: () => {}, wheel: (k) => { w.s.up = Math.max(0, w.s.up - k * 3); } });
        },
        key(w, d, e) {
            const s = w.s.sh, f = w.s.in;
            w.s.up = 0;
            if (e.ctrl && e.key === 'c') { if (s.proc) d.lab.act({ m: d.m.id, sh: w.s.tag, op: 'stop' }); else f.set(''); return; }
            if (s.proc) return;
            if (e.key === 'Enter') { const line = f.v; f.set(''); w.s.h = -1; d.lab.act({ m: d.m.id, sh: w.s.tag, line }); return; }
            if (e.key === 'Tab') { const t = complete(s, f.v); if (t !== null) f.set(t); return; }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                const H = s.hist;
                w.s.h = Math.max(-1, Math.min(H.length - 1, w.s.h + (e.key === 'ArrowUp' ? 1 : -1)));
                f.set(w.s.h < 0 ? '' : H[H.length - 1 - w.s.h].split('\n')[0]);
                return;
            }
            if (e.ctrl && e.key === 'l') { d.lab.act({ m: d.m.id, sh: w.s.tag, line: 'clear' }); return; }
            f.key(e);
        }
    },

    network: {
        title: 'Network', col: '#0f7c7a', w: 860, h: 560, at: [150, 60], live: 0.1, minW: 640, minH: 420,
        icon(c) { c.beginPath(); c.moveTo(0, -8); c.lineTo(-9, 7); c.moveTo(0, -8); c.lineTo(9, 7); c.stroke(); for (const [x, y] of [[0, -9], [-10, 8], [10, 8]]) { c.beginPath(); c.arc(x, y, 4.5, 0, 7); c.fill(); } },
        init(w) { w.s.pick = 'core'; },
        draw(w, d, x, y, ww, hh) {
            const net = d.lab.net, side = 236, mw = ww - side, c = d.c;
            d.rect(x, y, mw, hh, '#14242a');
            const P = (n) => [x + 24 + n.map[0] * (mw - 48), y + 34 + n.map[1] * (hh - 80)];
            for (const l of net.links) {
                const [ax, ay] = P(net.nodes.get(l.a)), [bx, by] = P(net.nodes.get(l.b)), u = Math.min(1, l.load / l.mbps);
                c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by);
                c.strokeStyle = !l.up ? '#3a2a2a' : u > 0.7 ? '#e2553f' : u > 0.1 ? '#f2c14e' : '#48626b'; c.lineWidth = 2 + u * 5; c.stroke();
            }
            for (const p of d.lab.pulses || []) {
                const k = (net.t - p.t) / 0.45;
                if (k < 0 || k > 1) continue;
                const a = P(net.nodes.get(p.from)), b = P(net.nodes.get(p.from === p.link.a ? p.link.b : p.link.a));
                c.beginPath(); c.arc(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, 4, 0, 7); c.fillStyle = PULSE[p.kind] || PULSE.tcp; c.fill();
            }
            for (const n of net.nodes.values()) {
                const [nx, ny] = P(n), m = n.machine, r = n.kind === 'host' ? 17 : 13, down = m && !m.up;
                const red = n.ip && n.ip.startsWith('10.0.2.'), pick = w.s.pick === n.id;
                if (pick) { c.beginPath(); c.arc(nx, ny, r + 6, 0, 7); c.strokeStyle = '#f0b97a'; c.lineWidth = 2; c.stroke(); }
                c.beginPath();
                if (n.kind === 'host') c.roundRect(nx - r, ny - r * 0.75, r * 2, r * 1.5, 4); else c.arc(nx, ny, r, 0, 7);
                c.fillStyle = down ? '#3b464a' : n === d.m.node ? UI.teal : red ? '#a33327' : n.kind === 'host' ? '#4d7180' : '#6b7f86';
                c.fill();
                if (m && m.virus && (n === d.m.node || canEnter(d, m))) { c.beginPath(); c.arc(nx + r, ny - r * 0.7, 6, 0, 7); c.fillStyle = '#ff5a48'; c.fill(); }
                else if (m && m !== d.m && canEnter(d, m)) { c.beginPath(); c.arc(nx + r, ny - r * 0.7, 6, 0, 7); c.fillStyle = '#7fd68a'; c.fill(); }
                d.text(n.name, nx, ny + r + 11, { size: 12, col: down ? '#6f7d80' : '#d6e2e0', align: 'center', bold: n === d.m.node });
                d.hit(nx - 24, ny - 22, 48, 58, { click: () => { w.s.pick = n.id; w.s.plant = false; } });
            }
            d.text('Green dot: you can get in. Red dot: something is planted there.', x + 14, y + hh - 14, { size: 12, col: '#7d9297' });
            // the one that's picked, and what can be done to it
            const n = net.nodes.get(w.s.pick), m = n.machine, sx = x + mw + 14, sw = side - 28;
            d.rect(x + mw, y, side, hh, UI.paper);
            d.text(n.name, sx, y + 24, { size: 19, bold: true, max: sw });
            d.text(n.ip || 'passes things on', sx, y + 46, { mono: !!n.ip, size: 13, col: UI.soft });
            if (n === d.m.node) { d.text('This computer', sx, y + 70, { col: UI.teal, bold: true }); return; }
            if (!n.ip) return;
            const go = (line) => () => d.inTerminal(line), half = (sw - 8) / 2;
            let ty = y + 66;
            const pair = (a, b) => { d.btn(a[0], sx, ty, half, 28, a[1], a[2]); if (b) d.btn(b[0], sx + half + 8, ty, half, 28, b[1], b[2]); ty += 34; };
            pair(['Ping', go(`ping ${n.name}`)], ['Route', go(`route ${n.name}`)]);
            if (!m) return;
            pair(['Scan', go(`scan ${n.name}`)], ['Message', () => d.open('messages', n.ip)]);
            const inside = canEnter(d, m);
            pair(['Log in', go(`connect ${n.name}`), { kind: inside ? 'main' : '' }], ['Files', () => d.open('files', m.id), { off: !inside }]);
            ty += 12;
            d.text('Attack', sx, ty, { bold: true, col: UI.bad }); ty += 14;
            pair(['Break in', go(`break ${n.name}`)], ['Crack', go(`crack ${n.name}`)]);
            pair(['Flood', go(`flood ${n.name}`)], ['Plant...', () => { w.s.plant = !w.s.plant; }, { off: !inside, on: w.s.plant && inside }]);
            if (w.s.plant && inside) for (const [k, t] of Object.entries(VIRUSES)) {
                const hot = d.hit(sx - 6, ty - 2, sw + 12, 38, { click: () => { w.s.plant = false; d.inTerminal(`plant ${n.name} ${k}`); } });
                if (hot) d.rect(sx - 6, ty - 2, sw + 12, 38, UI.white, 4);
                d.text(k, sx, ty + 9, { bold: true, size: 13 }); d.text(t, sx, ty + 25, { size: 11.5, col: UI.soft, max: sw });
                ty += 40;
            } else if (!inside) d.wrap('To plant something or see its files, get in first: break in through a hole, crack the password, or log in.', sw, { size: 12.5 }).forEach((l, i) => d.text(l, sx, ty + 10 + i * 17, { size: 12.5, col: UI.soft }));
        }
    },

    security: {
        title: 'Security', col: '#8a5a13', w: 760, h: 520, at: [210, 80], live: 1, minW: 640, minH: 440,
        icon(c) { c.beginPath(); c.moveTo(0, -12); c.lineTo(10, -8); c.quadraticCurveTo(10, 6, 0, 12); c.quadraticCurveTo(-10, 6, -10, -8); c.closePath(); c.stroke(); c.beginPath(); c.moveTo(-4, 0); c.lineTo(-1, 3); c.lineTo(5, -4); c.stroke(); },
        init(w) { w.s.pw = new Field('', 40); },
        draw(w, d, x, y, ww, hh, focus) {
            const m = d.m, L = 330, lx = x + 18, holes = Object.values(m.services).filter((s) => s.on && !s.patched).length;
            const wk = strength(m.password), bad = [m.virus && 'something is planted here', holes && `${holes} open hole${holes > 1 ? 's' : ''}`, wk === 'weak' && 'weak password', !m.firewall.on && 'no firewall'].filter(Boolean);
            d.rect(x, y, ww, 46, bad.length ? (m.virus || holes ? UI.bad : UI.warn) : UI.good);
            d.text(bad.length ? 'At risk: ' + bad.join(', ') : 'Nothing to worry about', x + 18, y + 23, { col: '#fff', bold: true, size: 15, max: ww - 36 });
            let ty = y + 58;
            d.toggle('Firewall', lx, ty, L - 30, m.firewall.on, () => d.quietly(`firewall ${m.firewall.on ? 'off' : 'on'}`), 'Hides closed ports, drops most of a flood'); ty += 46;
            d.toggle('Lockout', lx, ty, L - 30, m.firewall.lockout, () => d.quietly(`firewall lockout ${m.firewall.lockout ? 'off' : 'on'}`), 'Ten wrong passwords and they are blocked'); ty += 50;
            for (const [k, S] of Object.entries(SERVICES)) {
                const s = m.services[k];
                d.toggle(S.label, lx, ty, 190, s.on, () => d.quietly(`services ${k} ${s.on ? 'off' : 'on'}`));
                d.text(s.patched ? 'patched' : `hole: ${S.hole}`, lx + 196, ty + 14, { size: 12, col: s.patched ? UI.good : UI.bad });
                ty += 30;
            }
            ty += 10;
            const running = (n) => m.procs.some((p) => p.name === n);
            d.btn(running('patch') ? 'Patching...' : 'Patch the holes', lx, ty, 146, 30, () => d.tell('patch', 'Patches'), { kind: holes ? 'main' : '', off: running('patch') });
            d.btn(running('clean') ? 'Checking...' : 'Check and clean', lx + 154, ty, 146, 30, () => d.tell('clean', 'Check'), { kind: m.virus ? 'main' : '', off: running('clean') }); ty += 54;
            const save = () => { const v = w.s.pw.v.trim(); if (v) { w.s.pw.set(''); d.tell(`passwd ${v}`, 'Password'); } };
            w.s.save = save;
            d.text(`Password (now ${wk})`, lx, ty, { bold: true, size: 13 }); ty += 14;
            d.field(w.s.pw, lx, ty, 220, focus, { hint: 'a new one', mono: true }); d.btn('Change', lx + 228, ty, 72, 28, save);
            if (w.s.pw.v) d.text(`That one is ${strength(w.s.pw.v)}`, lx, ty + 40, { size: 12, col: strength(w.s.pw.v) === 'weak' ? UI.bad : UI.soft });
            // the log
            const rx = x + L + 6, rw = ww - L - 6;
            d.rect(rx, y + 46, rw, hh - 46, UI.white);
            d.text('Log', rx + 14, y + 66, { bold: true });
            d.btn('Empty', rx + rw - 74, y + 54, 62, 24, () => { m.log.length = 0; }, { size: 12 });
            const seen = m.log.slice().reverse(), top = y + 86, lh = hh - 86 - (m.sessions.length ? 34 : 0);
            if (!seen.length) d.text('Nobody has been here.', rx + 14, top + 14, { col: UI.soft });
            d.clip(rx, top, rw, lh, () => {
                const off = d.scroll(w.s, 'log', rx, top, rw, lh, seen.length * 38);
                seen.forEach((e, i) => {
                    const ly = top + i * 38 - off;
                    if (ly < top - 40 || ly > top + lh) return;
                    d.text(e.text + (e.n ? ` (x${e.n})` : ''), rx + 14, ly + 10, { size: 13, col: e.bad ? UI.bad : UI.ink, max: rw - 100 });
                    d.text(`${e.from ? (d.lab.net.nameOf(e.from) || e.from) + ', ' : ''}${ago(d.lab.net.t - e.t)} ago`, rx + 14, ly + 26, { size: 11.5, col: UI.soft });
                    if (e.from && e.from !== m.ip) { const b = m.blocks(e.from); d.btn(b ? 'Allow' : 'Block', rx + rw - 78, ly + 4, 60, 24, () => d.quietly(`firewall ${b ? 'allow' : 'block'} ${e.from}`), { size: 12 }); }
                });
            });
            if (m.sessions.length) { d.rect(rx, y + hh - 34, rw, 34, UI.bad); d.text(`Logged in now: ${m.sessions.map((s) => d.lab.net.nameOf(s.from) || s.from).join(', ')}`, rx + 14, y + hh - 17, { col: '#fff', size: 13, max: rw - 110 }); d.btn('Kick', rx + rw - 82, y + hh - 29, 64, 24, () => d.quietly('who kick'), { size: 12 }); }
        },
        key(w, d, e) { if (e.key === 'Enter') { if (w.s.save) w.s.save(); } else w.s.pw.key(e); }
    },

    files: {
        title: 'Files', col: '#b98a2b', w: 560, h: 400, many: true, minW: 480,
        icon(c) { c.beginPath(); c.moveTo(-12, 9); c.lineTo(-12, -8); c.lineTo(-4, -8); c.lineTo(-1, -5); c.lineTo(12, -5); c.lineTo(12, 9); c.closePath(); c.stroke(); },
        init(w, d, arg) { w.s.on = d.m.id; w.s.path = '/home'; w.s.sel = null; w.s.name = null; if (arg) this.arg(w, d, arg); },
        arg(w, d, arg) { w.s.on = arg; w.s.path = '/home'; w.s.sel = null; },
        draw(w, d, x, y, ww, hh, focus) {
            const s = w.s, m = d.lab.machine(s.on), mine = m === d.m, ok = mine || canEnter(d, m), side = 150;
            if (!m.isDir(s.path)) s.path = '/home';
            w.title = mine ? 'Files' : `Files: ${m.name}`;
            d.rect(x, y, side, hh, UI.panel);
            [d.m, ...others(d).filter((o) => canEnter(d, o))].forEach((o, i) => {
                const iy = y + 10 + i * 30, on = o === m;
                if (d.hit(x + 6, iy, side - 12, 28, { click: () => this.arg(w, d, o.id) }) || on) d.rect(x + 6, iy, side - 12, 28, on ? UI.teal : UI.white, 4);
                d.text(o === d.m ? 'This computer' : o.name, x + 16, iy + 14.5, { size: 13, col: on ? '#fff' : UI.ink });
            });
            const lx = x + side, lw = ww - side;
            if (!ok) { d.text(`${m.name} no longer lets you in.`, lx + 20, y + 40, { col: UI.bad }); return; }
            d.btn('Up', lx + 10, y + 8, 40, 26, () => { s.path = m.resolve('..', s.path); s.sel = null; }, { off: s.path === '/' });
            d.text(s.path, lx + 60, y + 21, { mono: true, size: 13.5, max: lw - 70 });
            const list = m.list(s.path) || [], top = y + 42, lh = hh - 42 - 44;
            d.rect(lx, top, lw, lh, UI.white);
            if (!list.length) d.text('Nothing in here.', lx + 20, top + 22, { col: UI.soft });
            d.clip(lx, top, lw, lh, () => {
                const off = d.scroll(s, 'off', lx, top, lw, lh, list.length * 28);
                list.forEach((e, i) => {
                    const iy = top + i * 28 - off, p = m.resolve(e.name, s.path), open = () => { if (e.dir) { s.path = p; s.sel = null; } else d.open('notepad', { on: m.id, path: p }); };
                    if (d.hit(lx, iy, lw - 8, 28, { click: () => { s.sel = p; s.to = false; }, dbl: open }) || s.sel === p) d.rect(lx, iy, lw, 28, s.sel === p ? '#cfe4e1' : UI.paper);
                    if (e.dir) d.rect(lx + 16, iy + 8, 17, 13, '#d9a93f', 2); else d.rect(lx + 18, iy + 6, 13, 17, '#fff', 1, '#8a8474');
                    d.text(e.name, lx + 44, iy + 14.5, { max: lw - 170 });
                    d.text(e.dir ? `${e.size} inside` : `${e.size} bytes`, lx + lw - 20, iy + 14.5, { size: 12, col: UI.soft, align: 'right' });
                });
            });
            const by = y + hh - 36, isFile = s.sel && m.read(s.sel) !== null;
            if (s.name) {
                d.text(s.kind === 'dir' ? 'New folder' : 'New file', lx + 12, by + 14, { size: 13 });
                d.field(s.name, lx + 86, by, lw - 176, focus, { hint: 'its name' }); d.btn('Make', lx + lw - 82, by, 70, 28, () => this._make(w, d), { kind: 'main' });
            } else if (s.to && isFile) {
                const o = others(d).filter((q) => q.services.files.on), bw = Math.min(66, (lw - 20) / Math.max(1, o.length));
                o.forEach((q, i) => d.btn(q.name, lx + 10 + i * bw, by, bw - 4, 28, () => { s.to = false; d.tell(`send ${s.sel} ${q.name}`, 'Files'); }, { size: 11.5 }));
            } else if (mine) {
                const b = [['New file', () => { s.name = new Field('', 32); s.kind = 'file'; }], ['New folder', () => { s.name = new Field('', 32); s.kind = 'dir'; }], ['Send to...', () => { s.to = true; }, { off: !isFile }], ['Delete', () => { d.tell(`rm ${s.sel}`, 'Files'); s.sel = null; }, { off: !s.sel || /\s/.test(s.sel) }]];
                b.forEach(([t, f, o], i) => d.btn(t, lx + 10 + i * 96, by, 90, 28, f, o));
            } else d.btn('Take a copy', lx + 10, by, 110, 28, () => d.tell(`fetch ${m.name} ${s.sel}`, 'Files'), { off: !isFile, kind: 'main' });
        },
        _make(w, d) {
            const s = w.s, n = s.name.v.trim().replace(/[\s/]+/g, '-');
            s.name = null;
            if (!n) return;
            const p = d.m.resolve(n, s.path);
            if (d.m.node_(p)) { d.notice('Files', 'There is one by that name already.', true); return; }
            d.quietly(s.kind === 'dir' ? `mkdir ${p}` : `write ${p}`);
            if (s.kind === 'file') d.open('notepad', { on: d.m.id, path: p });
        },
        key(w, d, e) {
            if (!w.s.name) return;
            if (e.key === 'Enter') this._make(w, d); else if (e.key === 'Escape') w.s.name = null; else w.s.name.key(e);
        }
    },

    notepad: {
        title: 'Notepad', col: '#4b6a8a', w: 520, h: 420, many: true, minW: 300,
        icon(c) { c.strokeRect(-9, -11, 18, 22); for (const y of [-5, 0, 5]) { c.beginPath(); c.moveTo(-5, y); c.lineTo(5, y); c.stroke(); } },
        init(w, d, arg) {
            const a = arg || {}, m = a.path ? d.lab.machine(a.on) : d.m;
            w.s.on = m.id; w.s.path = a.path || null;
            w.s.f = new Field(a.path ? m.read(a.path) || '' : '', 19000); w.s.f.c = 0;
            w.s.was = w.s.f.v; w.s.ro = m !== d.m;
            w.x += 260;
        },
        draw(w, d, x, y, ww, hh, focus) {
            const s = w.s, f = s.f, c = d.c, name = s.path ? s.path.split('/').pop() : 'untitled';
            w.title = `${name}${f.v !== s.was ? ' *' : ''}${s.ro ? ` on ${s.on} (read only)` : ''}`;
            d.rect(x, y, ww, 36, UI.panel);
            if (!s.ro) {
                d.btn('Save', x + 8, y + 5, 60, 26, () => this._save(w, d), { kind: f.v !== s.was ? 'main' : '' });
                if (s.name) { d.field(s.name, x + 78, y + 4, 190, focus, { hint: 'a name for it' }); }
            }
            d.text(`${f.v.length} characters`, x + ww - 12, y + 18, { size: 12, col: UI.soft, align: 'right' });
            const top = y + 36, h = hh - 36, L = 19;
            d.rect(x, top, ww, h, UI.white);
            c.font = `14px ${UI.mono}`;
            const cw = c.measureText('M').width, cols = Math.max(8, Math.floor((ww - 30) / cw));
            // where every line starts, long ones folded
            const rows = [];
            let at = 0;
            for (const para of f.v.split('\n')) { let k = 0; do { rows.push([at + k, para.slice(k, k + cols)]); k += cols; } while (k < para.length); at += para.length + 1; }
            s.rows = rows; s.cols = cols;
            let cr = rows.length - 1; while (cr > 0 && rows[cr][0] > f.c) cr--;
            s.cr = cr;
            if (s.follow) { s.follow = false; const cy = cr * L; if (cy < (s.off || 0)) s.off = cy; else if (cy + L + 12 > (s.off || 0) + h) s.off = cy + L + 12 - h; }
            d.hit(x, top, ww, h, { click: (mx, my) => { const r = Math.max(0, Math.min(rows.length - 1, Math.floor((my - top - 6 + (s.off || 0)) / L))); f.c = Math.min(rows[r][0] + rows[r][1].length, rows[r][0] + Math.max(0, Math.round((mx - x - 12) / cw))); s.name = null; } });
            d.clip(x, top, ww, h, () => {
                const off = d.scroll(s, 'off', x, top, ww, h, rows.length * L + 12);
                rows.forEach(([, t], i) => { const ly = top + 16 + i * L - off; if (ly > top - 20 && ly < top + h + 20) { c.font = `14px ${UI.mono}`; c.textAlign = 'left'; c.fillStyle = UI.ink; c.fillText(t, x + 12, ly); } });
                if (focus && !s.name && !s.ro && d.t % 1.06 < 0.53) d.rect(x + 12 + (f.c - rows[cr][0]) * cw, top + 7 + cr * L - off, 1.5, 18, UI.teal);
            });
        },
        _save(w, d) {
            const s = w.s;
            if (!s.path) {
                if (!s.name) { s.name = new Field('note.txt', 32); return; }
                const n = s.name.v.trim().replace(/[\s/]+/g, '-');
                s.name = null;
                if (!n) return;
                s.path = '/home/' + n;
            }
            const text = s.f.v;
            d.quietly(`write ${s.path} ${text}`, (sh) => { const l = sh.lines[sh.lines.length - 1]; if (l && l.c === 4) d.notice('Notepad', l.s, true); else { s.was = text; d.notice('Notepad', `Saved ${s.path}`); } });
        },
        key(w, d, e) {
            const s = w.s, f = s.f;
            if (s.ro) return;
            if (s.name) { if (e.key === 'Enter') this._save(w, d); else if (e.key === 'Escape') s.name = null; else s.name.key(e); return; }
            s.follow = true;
            if (e.ctrl && e.key === 's') { this._save(w, d); return; }
            const R = s.rows, cr = s.cr;
            if (e.key === 'Enter') f.put('\n');
            else if (e.key === 'Tab') f.put('  ');
            else if (R && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { const n = cr + (e.key === 'ArrowUp' ? -1 : 1); if (R[n]) f.c = R[n][0] + Math.min(R[n][1].length, f.c - R[cr][0]); }
            else if (R && e.key === 'Home') f.c = R[cr][0];
            else if (R && e.key === 'End') f.c = R[cr][0] + R[cr][1].length;
            else f.key(e);
        }
    },

    browser: {
        title: 'Browser', col: '#3a62a8', w: 720, h: 500, at: [260, 90], minW: 400,
        icon(c) { c.beginPath(); c.arc(0, 0, 12, 0, 7); c.moveTo(-12, 0); c.lineTo(12, 0); c.stroke(); c.beginPath(); c.ellipse(0, 0, 5.5, 12, 0, 0, 7); c.stroke(); },
        init(w, d) { w.s.back = []; w.s.url = new Field('www', 80); w.s.lines = []; this._go(w, d, 'www'); },
        _go(w, d, to, back = false) {
            const s = w.s, net = d.lab.net;
            if (!back && s.at) s.back.push(s.at);
            s.at = to; s.url.set(to); s.edit = false; s.off = 0;
            const [host, ...p] = to.replace(/^https?:\/\//, '').split('/'), ip = net.resolve(host), n = s.n = (s.n || 0) + 1;
            if (!ip) { s.text = `# No such place\nThere is no computer called ${host}.`; return; }
            s.text = null; s.t0 = d.t;
            net.request(d.m.id, ip, { port: 80, size: 300, data: { op: 'get', path: p.join('/') }, timeout: 4 }, (r) => {
                if (s.n !== n) return;
                s.text = r.error ? `# It does not answer\n${host}: ${r.error}.` : r.data.status === 200 ? r.data.text : `# 404\n${host} has no page by that name.\n\n[[${host}|Its front page]]`;
                s.ms = r.ms; d.dirty = true;
            });
        },
        draw(w, d, x, y, ww, hh, focus) {
            const s = w.s;
            d.rect(x, y, ww, 42, UI.panel);
            d.btn('Back', x + 8, y + 7, 54, 28, () => this._go(w, d, s.back.pop(), true), { off: !s.back.length });
            d.field(s.url, x + 70, y + 7, ww - 140, focus && s.edit, { mono: true, click: () => { s.edit = true; s.url.c = s.url.v.length; } });
            d.btn('Go', x + ww - 62, y + 7, 54, 28, () => this._go(w, d, s.url.v.trim() || 'www'), { kind: 'main' });
            d.rect(x, y + 42, ww, hh - 42, UI.white);
            if (s.text === null) { d.text('Loading...', x + 40, y + 90, { size: 18, col: UI.soft }); return; }
            d.clip(x, y + 42, ww, hh - 42, () => {
                const off = d.scroll(s, 'off', x, y + 42, ww, hh - 42, s.full || 0);
                let ty = y + 78 - off;
                for (const raw of s.text.split('\n').slice(0, 300)) {
                    if (raw.startsWith('# ')) { d.text(raw.slice(2), x + 40, ty + 4, { size: 30, bold: true, max: ww - 70 }); ty += 46; continue; }
                    // links: [[where|what it says]]
                    const parts = raw.split(/(\[\[[^\]]+\]\])/);
                    if (parts.length === 1) { for (const l of d.wrap(raw, ww - 80, { size: 16 })) { d.text(l, x + 40, ty, { size: 16 }); ty += 26; } continue; }
                    let tx = x + 40;
                    for (const p of parts) {
                        const k = /^\[\[([^|\]]+)\|?([^\]]*)\]\]$/.exec(p), t = k ? k[2] || k[1] : p;
                        const tw = d.text(t, tx, ty, { size: 16, col: k ? '#1a56b0' : UI.ink });
                        if (k) { if (d.hit(tx, ty - 12, tw, 24, { click: () => this._go(w, d, k[1]) })) d.rect(tx, ty + 9, tw, 1.5, '#1a56b0'); }
                        if (t) tx += tw + 4;
                    }
                    ty += 28;
                }
                s.full = ty + off - y - 20;
            });
        },
        key(w, d, e) { const s = w.s; if (e.key === 'Enter') this._go(w, d, s.url.v.trim() || 'www'); else { s.edit = true; s.url.key(e); } }
    },

    messages: {
        title: 'Messages', col: '#6d4a8f', w: 600, h: 420, at: [320, 120], live: 2, minW: 420,
        icon(c) { c.beginPath(); c.roundRect(-12, -9, 24, 16, 4); c.stroke(); c.beginPath(); c.moveTo(-5, 7); c.lineTo(-7, 13); c.lineTo(2, 7); c.fill(); },
        init(w, d, arg) { w.s.in = new Field('', 280); w.s.sent = []; const last = d.m.inbox[d.m.inbox.length - 1]; w.s.to = arg || (last ? last.from : others(d)[0].ip); },
        arg(w, d, arg) { w.s.to = arg; },
        draw(w, d, x, y, ww, hh, focus) {
            const s = w.s, m = d.m, side = 140;
            if (d.used && focus) m.seenMail = m.inbox.length;
            d.rect(x, y, side, hh, UI.panel);
            others(d).filter((o) => o.services.chat.on || m.inbox.some((i) => i.from === o.ip)).forEach((o, i) => {
                const iy = y + 8 + i * 32, on = s.to === o.ip;
                if (d.hit(x + 6, iy, side - 12, 30, { click: () => { s.to = o.ip; } }) || on) d.rect(x + 6, iy, side - 12, 30, on ? UI.teal : UI.white, 4);
                d.text(o.name, x + 16, iy + 15.5, { col: on ? '#fff' : UI.ink });
                const n = m.inbox.filter((q) => q.from === o.ip).length;
                if (n) d.text(n, x + side - 18, iy + 15.5, { size: 12, align: 'right', col: on ? '#fff' : UI.soft });
            });
            const lx = x + side, lw = ww - side, ch = hh - 48;
            d.rect(lx, y, lw, ch, UI.white);
            const all = [...m.inbox.filter((q) => q.from === s.to).map((q) => ({ ...q, me: false })), ...s.sent.filter((q) => q.to === s.to).map((q) => ({ ...q, me: true }))].sort((a, b) => a.t - b.t);
            if (!all.length) d.text('Nothing said yet.', lx + 20, y + 26, { col: UI.soft });
            d.clip(lx, y, lw, ch, () => {
                let by = y + ch - 12;
                for (const q of all.slice().reverse()) {
                    const ls = d.wrap(q.text, lw * 0.62, { size: 14 }), bh = ls.length * 19 + 14;
                    d.c.font = `14px ${UI.sans}`;
                    const bw = Math.max(...ls.map((l) => d.c.measureText(l).width)) + 24, bx = q.me ? lx + lw - bw - 14 : lx + 14;
                    by -= bh;
                    d.rect(bx, by, bw, bh, q.me ? UI.teal : UI.panel, 9);
                    ls.forEach((l, i) => d.text(l, bx + 12, by + 17 + i * 19, { col: q.me ? '#fff' : UI.ink }));
                    if (q.fail) d.text('not delivered', bx - 8, by + bh / 2, { size: 12, col: UI.bad, align: 'right' });
                    by -= 8;
                    if (by < y - 60) break;
                }
            });
            d.field(s.in, lx + 10, y + hh - 38, lw - 94, focus, { hint: `Say something to ${d.lab.net.nameOf(s.to)}` });
            d.btn('Send', lx + lw - 76, y + hh - 38, 66, 28, () => this._send(w, d), { kind: 'main' });
        },
        _send(w, d) {
            const s = w.s, text = s.in.v.trim();
            if (!text) return;
            s.in.set('');
            const q = { to: s.to, text, t: d.lab.net.t };
            s.sent.push(q);
            d.quietly(`say ${s.to} ${text}`, (sh) => { const l = sh.lines[sh.lines.length - 1]; if (l && l.c === 4) q.fail = true; });
        },
        key(w, d, e) { if (e.key === 'Enter') this._send(w, d); else w.s.in.key(e); }
    },

    monitor: {
        title: 'Monitor', col: '#2f7d32', w: 520, h: 470, at: [560, 70], live: 0.5, minW: 420, minH: 380,
        icon(c) { c.beginPath(); c.moveTo(-13, 3); c.lineTo(-6, 3); c.lineTo(-2, -9); c.lineTo(4, 10); c.lineTo(7, 3); c.lineTo(13, 3); c.stroke(); },
        draw(w, d, x, y, ww, hh) {
            const m = d.m, gw = (ww - 48) / 2;
            d.text('Processor', x + 16, y + 20, { bold: true }); d.text(`${Math.round(m.cpu)}%`, x + 16 + gw, y + 20, { align: 'right', bold: true, col: m.cpu > 85 ? UI.bad : UI.ink });
            d.graph(m.hist.cpu, x + 16, y + 34, gw, 110, 100, m.cpu > 85 ? '#ff7a66' : '#7fd68a');
            d.text('Network', x + 32 + gw, y + 20, { bold: true }); d.text(`${Math.round(m.floodIn + m.floodOut)} Mbit/s`, x + 32 + gw * 2, y + 20, { align: 'right', bold: true });
            d.graph(m.hist.net, x + 32 + gw, y + 34, gw, 110, 110, '#6ec5e8');
            d.text(`${Math.round(m.temp)} C`, x + 16, y + 164, { bold: true, col: m.temp > 80 ? UI.bad : UI.ink });
            d.text(m.hot > 1 ? 'More than it can take: it will fall over soon' : m.cpu > 85 ? 'Working flat out' : 'Running normally', x + 70, y + 164, { col: m.hot > 1 ? UI.bad : UI.soft });
            const top = y + 182;
            d.rect(x, top, ww, hh - 182, UI.white);
            const rows = m.procs.map((p) => [p.name, p.who, p.load, () => d.quietly(`kill ${p.pid}`)]);
            if (m.virus) rows.unshift(['svch0st', 'who knows', '?', null]);
            d.text('Program', x + 16, top + 16, { size: 12, col: UI.soft }); d.text('Who', x + 190, top + 16, { size: 12, col: UI.soft }); d.text('CPU', x + 300, top + 16, { size: 12, col: UI.soft });
            if (!rows.length) d.text('Nothing but the desktop.', x + 16, top + 42, { col: UI.soft });
            rows.forEach(([n, who, load, stop], i) => {
                const ry = top + 42 + i * 28;
                d.text(n, x + 16, ry, { col: stop ? UI.ink : UI.bad, bold: !stop }); d.text(who, x + 190, ry); d.text(load + (stop ? '%' : ''), x + 300, ry);
                if (stop) d.btn('Stop', x + ww - 76, ry - 12, 60, 24, stop, { size: 12 }); else d.btn('Clean', x + ww - 76, ry - 12, 60, 24, () => d.tell('clean', 'Check'), { size: 12, kind: 'main' });
            });
        }
    },

    settings: {
        title: 'Settings', col: '#5d6b70', w: 500, h: 400, at: [400, 130], minW: 460, minH: 360,
        icon(c) { c.beginPath(); c.arc(0, 0, 5, 0, 7); c.stroke(); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; c.beginPath(); c.moveTo(Math.cos(a) * 8, Math.sin(a) * 8); c.lineTo(Math.cos(a) * 12, Math.sin(a) * 12); c.stroke(); } },
        draw(w, d, x, y) {
            const m = d.m;
            d.text('Desktop', x + 20, y + 24, { bold: true });
            ['#2a7f80', '#7a4a86', '#7d1a1f', '#5f9a4f', '#46566e'].forEach((col, i) => {
                const bx = x + 20 + i * 90;
                d.rect(bx, y + 42, 80, 50, col, 5, m.wallpaper === i ? '#f0b97a' : null);
                if (m.wallpaper === i) d.text('in use', bx + 40, y + 67, { col: '#fff', size: 12, align: 'center' });
                d.hit(bx, y + 42, 80, 50, { click: () => d.quietly(`wallpaper ${i + 1}`) });
            });
            d.text('This computer', x + 20, y + 124, { bold: true });
            d.text(`${m.name}, address ${m.ip}`, x + 20, y + 148);
            d.text('The network', x + 20, y + 190, { bold: true });
            d.toggle('The red side hits back', x + 20, y + 206, 420, d.lab.rivalsOn, () => d.lab.act({ op: 'rivals', on: !d.lab.rivalsOn }), 'Off: nobody sits at red-01 to red-03');
            d.btn(w.s.sure ? 'Really? Click again' : 'Put every computer back to how it was', x + 20, y + 266, 290, 32, () => { if (w.s.sure) { w.s.sure = false; d.lab.act({ op: 'reset' }); d.notice('Settings', 'Every computer is as it was.'); } else w.s.sure = true; }, { kind: w.s.sure ? 'bad' : '' });
            d.text('Files, passwords, holes and anything planted, on all of them.', x + 20, y + 314, { size: 12.5, col: UI.soft });
        }
    }
};

export const PULSE = { icmp: '#7fd68a', tcp: '#6ec5e8', flood: '#ff6b52', virus: '#d678ff', lost: '#6b5b5b' };
