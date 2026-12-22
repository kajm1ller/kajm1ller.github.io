/**
 * Drive benchmark: drives a car round Bowling Green on High (real GPU, headless) with an autopilot
 * that follows the road lanes, records every frame's time and the CPU profile, then says where the
 * game hitches and which functions were running in those frames.
 *
 *   node tools/driveBench.js [--seconds=90] [--speed=14] [--seed=1] [--port=3123] [--headed]
 *                            [--width=1920 --height=1080] [--url-extra=&post=0] [--out=.cache/bench]
 *                            [--save-profile] [--eval=probe.js] [--alloc]
 *
 * --alloc also samples allocations (what the GC pauses come from): bytes by nearest game function.
 *
 * Starts its own server.js on --port (stopped at the end). Writes <out>/drive-<stamp>.json (frames,
 * hitches, per-second stats, top functions) and prints the report.
 */
'use strict';
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');
const { createHarness } = require('../test/harness.js');

const ROOT = path.resolve(__dirname, '..');
const arg = (k, d) => { const a = process.argv.find((s) => s.startsWith(`--${k}=`)); return a ? a.split('=').slice(1).join('=') : d; };
const flag = (k) => process.argv.includes(`--${k}`);
const SECONDS = +arg('seconds', 90), SPEED = +arg('speed', 14), SEED = +arg('seed', 1), PORT = +arg('port', 3123);
const W = +arg('width', 1920), HT = +arg('height', 1080);
const OUT = path.resolve(ROOT, arg('out', '.cache/bench'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function waitForServer(port, ms) {
    const t0 = Date.now();
    return new Promise((resolve, reject) => {
        const tryOnce = () => http.get({ host: '127.0.0.1', port, path: '/game.html' }, (res) => { res.resume(); resolve(); })
            .on('error', () => (Date.now() - t0 > ms ? reject(new Error('server did not start')) : setTimeout(tryOnce, 300)));
        tryOnce();
    });
}

// ---------- in-page: recorder + autopilot (stringified into the page) ----------
function pageInstall(opts) {
    const G = window.__GAME__, rn = G.raw.roadNetwork, pc = G.raw.playerController;
    let seed = opts.seed >>> 0 || 1;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const B = window.__BENCH__ = { frames: [], secs: [], events: [], recording: false, laneQ: [], idx: 0, stuck: 0, resets: 0 };

    // Route: a queue of lanes, a random successor at each junction (seeded, so runs compare)
    const lane = (id) => rn.lanesById.get(id);
    const v0 = pc.getVehicle();
    const near = rn.getNearestWaypoint(v0.position.x, v0.position.z);
    B.laneQ = [near.laneId]; B.idx = near.index;
    const extend = () => {
        while (B.laneQ.length < 6) {
            const L = lane(B.laneQ[B.laneQ.length - 1]);
            const nx = (L.nextLanes || []).filter((id) => lane(id) && lane(id).waypoints.length > 1);
            // no U-turns onto the twin lane if there's another way
            const fwd = nx.filter((id) => { const w = lane(id).waypoints, a = L.waypoints[L.waypoints.length - 2], b = L.waypoints[L.waypoints.length - 1];
                return ((b.x - a.x) * (w[1].x - w[0].x) + (b.z - a.z) * (w[1].z - w[0].z)) > -0.5 * Math.hypot(b.x - a.x, b.z - a.z) * Math.hypot(w[1].x - w[0].x, w[1].z - w[0].z); });
            const pick = fwd.length ? fwd : nx;
            if (!pick.length) return false;
            B.laneQ.push(pick[Math.floor(rand() * pick.length)]);
        }
        return true;
    };
    // point `d` metres along the route from the current waypoint
    const ahead = (d) => {
        let q = 0, i = B.idx, L = lane(B.laneQ[0]);
        for (;;) {
            const w = L.waypoints;
            if (i + 1 < w.length) {
                const s = Math.hypot(w[i + 1].x - w[i].x, w[i + 1].z - w[i].z);
                if (s >= d) { const a = d / (s || 1); return { x: w[i].x + a * (w[i + 1].x - w[i].x), z: w[i].z + a * (w[i + 1].z - w[i].z) }; }
                d -= s; i++;
            } else if (++q < B.laneQ.length) { L = lane(B.laneQ[q]); i = 0; } else return w[w.length - 1];
        }
    };
    const reset = (why) => {
        // put the car back on the route a little ahead, pointing along it
        const v = pc.getVehicle(), p = ahead(15), p2 = ahead(20);
        const y = window.__TERRAIN__ && window.__TERRAIN__.surfaceAt ? window.__TERRAIN__.surfaceAt(p.x, p.z, 50) : v.position.y;
        v.position.set(p.x, y + 0.6, p.z); v.yaw = Math.atan2(-(p2.x - p.x), -(p2.z - p.z));
        v.speed = 0; if (v.velocity && v.velocity.set) v.velocity.set(0, 0);
        B.resets++; B.stuck = 0; B.events.push({ t: performance.now(), kind: 'reset', why, x: p.x, z: p.z });
    };
    extend();

    const drive = (dt) => {
        const v = pc.getVehicle(); if (!v) return;
        // advance along the route past waypoints we've reached
        for (let k = 0; k < 20; k++) {
            const w = lane(B.laneQ[0]).waypoints;
            const n = B.idx + 1 < w.length ? w[B.idx + 1] : null;
            if (!n) { B.laneQ.shift(); B.idx = 0; if (!extend() || !B.laneQ.length) { B.laneQ = [rn.getNearestWaypoint(v.position.x, v.position.z).laneId]; extend(); reset('dead end'); } continue; }
            const c = w[B.idx], fx = n.x - c.x, fz = n.z - c.z;
            if ((v.position.x - n.x) * fx + (v.position.z - n.z) * fz > 0 || Math.hypot(v.position.x - n.x, v.position.z - n.z) < 3) B.idx++; else break;
        }
        const spd = Math.abs(v.speed || 0);
        const t = ahead(7 + spd * 0.7);
        const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), lx = -Math.cos(v.yaw), lz = Math.sin(v.yaw);
        const dx = t.x - v.position.x, dz = t.z - v.position.z;
        const err = Math.atan2(dx * lx + dz * lz, dx * fx + dz * fz);          // + = target on the left
        // slow for the bend coming up
        const far = ahead(25 + spd), bend = Math.abs(Math.atan2((far.x - v.position.x) * lx + (far.z - v.position.z) * lz, (far.x - v.position.x) * fx + (far.z - v.position.z) * fz));
        const target = bend > 0.5 ? opts.speed * 0.45 : bend > 0.25 ? opts.speed * 0.7 : opts.speed;
        pc.analog = {
            steer: Math.max(-1, Math.min(1, err * 2.2)),
            throttle: Math.max(0, Math.min(1, (target - spd) * 0.35)),
            brake: spd > target + 2 ? Math.min(1, (spd - target) * 0.3) : 0
        };
        // off the route (a crash, a wrong turn) or stuck: put it back
        const off = Math.hypot(v.position.x - ahead(0).x, v.position.z - ahead(0).z);
        B.stuck = spd < 1 ? B.stuck + dt : 0;
        if (B.stuck > 4 || off > 25) reset(off > 25 ? 'off route' : 'stuck');
    };

    // rAF wrapper: time every callback; our own callback (registered first) drives and stamps the frame
    const raf = window.requestAnimationFrame.bind(window);
    let cur = null, last = 0;
    window.requestAnimationFrame = (cb) => raf((ts) => { const a = performance.now(); try { cb(ts); } finally { if (cur) cur.js += performance.now() - a; } });
    const tick = (ts) => {
        if (cur && B.recording) B.frames.push(cur);
        const v = pc.getVehicle();
        const dt = last ? Math.min(0.1, (ts - last) / 1000) : 1 / 60; last = ts;
        cur = { t: ts, js: 0, x: v ? +v.position.x.toFixed(1) : 0, z: v ? +v.position.z.toFixed(1) : 0, v: v ? +Math.abs(v.speed).toFixed(1) : 0 };
        drive(dt);
        raf(tick);
    };
    raf(tick);

    // shader programs made while driving (each one a compile on screen): what, and the game code that drew it
    const RR = G.raw.renderer, progs = RR.info.programs, push = progs.push, rbd = RR.renderBufferDirect;
    let drawing = null, drawMat = null;
    RR.renderBufferDirect = function (c, s, g, m, o) { drawing = o; drawMat = m; return rbd.apply(this, arguments); };
    const path = (o) => { const n = []; for (let q = o; q && n.length < 4; q = q.parent) n.push(q.name || q.type); return n.join(' < '); };
    progs.push = function (...ps) {
        if (B.recording) for (const pr of ps) {
            const lim = Error.stackTraceLimit; Error.stackTraceLimit = 60;
            const raw = new Error().stack || ''; Error.stackTraceLimit = lim;
            const st = raw.split('\n').filter((l) => /js\/game\/|game\.html/.test(l)).slice(0, 4).map((l) => l.trim().replace(/\(?https?:\/\/[^/]+\//, '').replace(/\?[^:]*/, ''));
            B.events.push({ t: performance.now(), kind: 'program', name: pr.name, key: String(pr.cacheKey).slice(0, 600), stack: st,
                object: drawing ? path(drawing) : null, material: drawMat ? `${drawMat.type} ${drawMat.name || ''}` : null });
        }
        return push.apply(this, ps);
    };
    try { new PerformanceObserver((l) => { if (B.recording) for (const e of l.getEntries()) B.events.push({ t: e.startTime, kind: 'longtask', ms: e.duration }); }).observe({ type: 'longtask', buffered: false }); } catch (e) { /* none */ }
    setInterval(() => {
        if (!B.recording) return;
        const g = window.__GFX__ ? window.__GFX__.info() : {};
        let st = null; try { st = window.__DISTRICTS__.stats(); } catch (e) { /* none */ }
        B.secs.push({ t: performance.now(), heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
            calls: g.calls, tris: g.triangles, programs: g.programs, geos: g.geometries, texs: g.textures,
            traffic: G.vehicles.getTrafficCount(), streaming: st && st.streaming, pixelRatio: G.raw.renderer.getPixelRatio() });
    }, 1000);
    return { lane: near.laneId, x: v0.position.x, z: v0.position.z };
}

// busy-wait in a function the profile can find, to line the page clock up with the profile's
function pageSync() {
    window.__benchSync = function __benchSync() { const a = performance.now(); while (performance.now() - a < 30) { /* spin */ } return a; };
    return window.__benchSync();
}

// ---------- analysis ----------
const pct = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
const r1 = (x) => Math.round(x * 10) / 10;

function analyse(profile, page, syncT) {
    const byId = new Map(), parent = new Map();
    for (const n of profile.nodes) { byId.set(n.id, n); for (const c of n.children || []) parent.set(c, n.id); }
    const label = (n) => { const f = n.callFrame, file = f.url ? f.url.replace(/^.*\/(?=[^/]+$)/, '').replace(/\?.*$/, '') : '';
        return `${f.functionName || '(anon)'}${file ? ` ${file}:${f.lineNumber + 1}` : ''}`; };
    const isGame = (n) => /\/(js\/game\/|game\.html)/.test(n.callFrame.url || '');
    const isThree = (n) => /three/.test(n.callFrame.url || '');
    // sample times in ms (profile clock)
    const ts = []; let t = profile.startTime;
    for (let i = 0; i < profile.samples.length; i++) { t += profile.timeDeltas[i]; ts.push(t / 1000); }
    const dur = ts.map((x, i) => (i + 1 < ts.length ? ts[i + 1] - x : 0));
    // line up: first sample inside __benchSync
    let off = null;
    for (let i = 0; i < ts.length && off === null; i++) {
        for (let id = profile.samples[i]; id != null; id = parent.get(id)) if (byId.get(id).callFrame.functionName === '__benchSync') { off = ts[i] - syncT; break; }
    }
    if (off === null) throw new Error('sync marker not found in the profile');
    const stackInfo = new Map();     // node id -> { self, game: [labels of game functions up the stack], top }
    const info = (id) => {
        let s = stackInfo.get(id); if (s) return s;
        const n = byId.get(id), game = new Set(); let gameLeaf = null, top = null;
        for (let p = id; p != null; p = parent.get(p)) { const q = byId.get(p); if (isGame(q)) { const l = label(q); game.add(l); if (!gameLeaf) gameLeaf = l; } if (q.callFrame.functionName && q.callFrame.functionName !== '(root)') top = label(q); }
        s = { self: label(n), game: [...game], gameLeaf: gameLeaf || (isThree(n) ? '(three.js, no game caller)' : label(n)), three: isThree(n) };
        stackInfo.set(id, s); return s;
    };
    // samples in a page-time window
    let cursor = 0;
    const windowAgg = (a, b) => {
        const self = new Map(), incl = new Map(), leaf = new Map(); let total = 0;
        while (cursor > 0 && ts[cursor] - off > a) cursor--;
        while (cursor < ts.length && ts[cursor] - off < a) cursor++;
        for (let i = cursor; i < ts.length && ts[i] - off < b; i++) {
            const s = info(profile.samples[i]), d = dur[i];
            if (s.self === '(idle)' || s.self === '(program)') { self.set(s.self, (self.get(s.self) || 0) + d); continue; }
            total += d;
            self.set(s.self, (self.get(s.self) || 0) + d);
            leaf.set(s.gameLeaf, (leaf.get(s.gameLeaf) || 0) + d);
            for (const g of s.game) incl.set(g, (incl.get(g) || 0) + d);
        }
        return { total, self, incl, leaf };
    };
    const top = (m, n) => [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, v]) => [k, r1(v)]);

    const F = page.frames;
    const dts = F.map((f, i) => (i ? f.t - F[i - 1].t : 0)).slice(1);
    const med = pct(dts, 0.5);
    const hitchMs = Math.max(25, med * 2);
    const hitches = [];
    const allSelf = new Map(), allLeaf = new Map(), allIncl = new Map();
    for (let i = 1; i < F.length; i++) {
        const dt = F[i].t - F[i - 1].t;
        if (dt < hitchMs) continue;
        const w = windowAgg(F[i - 1].t, F[i].t);
        for (const [k, v] of w.self) allSelf.set(k, (allSelf.get(k) || 0) + v);
        for (const [k, v] of w.leaf) allLeaf.set(k, (allLeaf.get(k) || 0) + v);
        for (const [k, v] of w.incl) allIncl.set(k, (allIncl.get(k) || 0) + v);
        const near = page.events.filter((e) => e.kind === 'reset' && e.t <= F[i].t && e.t > F[i].t - 1500);
        hitches.push({ at: r1((F[i].t - F[0].t) / 1000), ms: r1(dt), jsMs: r1(F[i - 1].js), x: F[i - 1].x, z: F[i - 1].z, speed: F[i - 1].v,
            afterReset: near.length > 0, cpuMs: r1(w.total), topSelf: top(w.self, 6), topGame: top(w.leaf, 6) });
    }
    // whole drive
    cursor = 0;
    const whole = windowAgg(F[0].t, F[F.length - 1].t);
    // hitch places, by 250 m cell
    const cells = new Map();
    for (const h of hitches) { const k = `${Math.round(h.x / 250) * 250},${Math.round(h.z / 250) * 250}`; const c = cells.get(k) || { n: 0, worst: 0 }; c.n++; c.worst = Math.max(c.worst, h.ms); cells.set(k, c); }
    const js = F.map((f) => f.js);
    return {
        frames: F.length, seconds: r1((F[F.length - 1].t - F[0].t) / 1000), fps: r1(1000 / (dts.reduce((a, b) => a + b, 0) / dts.length)),
        frameMs: { p50: r1(med), p90: r1(pct(dts, 0.9)), p99: r1(pct(dts, 0.99)), max: r1(Math.max(...dts)) },
        jsMs: { p50: r1(pct(js, 0.5)), p90: r1(pct(js, 0.9)), p99: r1(pct(js, 0.99)), max: r1(Math.max(...js)) },
        hitchThresholdMs: r1(hitchMs), hitchCount: hitches.length, over33: dts.filter((d) => d > 33.4).length, over50: dts.filter((d) => d > 50).length, over100: dts.filter((d) => d > 100).length,
        resets: page.events.filter((e) => e.kind === 'reset').length,
        programs: page.events.filter((e) => e.kind === 'program').map((e) => ({ at: r1((e.t - F[0].t) / 1000), name: e.name, key: e.key, stack: e.stack, object: e.object, material: e.material })),
        resetList: page.events.filter((e) => e.kind === 'reset').map((e) => ({ at: r1((e.t - F[0].t) / 1000), why: e.why, x: r1(e.x), z: r1(e.z) })),
        longtasks: page.events.filter((e) => e.kind === 'longtask').length,
        hitchCauses: { gameFunctions: top(allLeaf, 20), selfFunctions: top(allSelf, 20), gameInclusive: top(allIncl, 25) },
        wholeDrive: { cpuMs: r1(whole.total), gameFunctions: top(whole.leaf, 25), selfFunctions: top(whole.self, 25), gameInclusive: top(whole.incl, 30) },
        hitchPlaces: [...cells.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 12).map(([k, c]) => ({ cell: k, ...c })),
        worstHitches: [...hitches].sort((a, b) => b.ms - a.ms).slice(0, 25),
        hitches, secs: page.secs
    };
}

/** Sampled allocations (still live or not: sampling counts what was allocated) in MB per minute, by nearest game function. */
function allocByFunction(p, seconds) {
    const out = new Map();
    const walk = (n, game) => {
        const f = n.callFrame, g = /\/(js\/game\/|game\.html)/.test(f.url || '') ? `${f.functionName || '(anon)'} ${f.url.replace(/^.*\//, '').replace(/\?.*$/, '')}:${f.lineNumber + 1}` : game;
        if (n.selfSize) out.set(g || '(no game caller)', (out.get(g || '(no game caller)') || 0) + n.selfSize);
        for (const c of n.children || []) walk(c, g);
    };
    walk(p.head, null);
    return [...out].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => [k, r1(v / 1048576 / (seconds / 60))]);
}

function report(R) {
    const L = [];
    L.push(`\n=== Drive benchmark: ${R.seconds} s, ${R.frames} frames, ${R.fps} fps avg ===`);
    L.push(`frame ms  p50 ${R.frameMs.p50}  p90 ${R.frameMs.p90}  p99 ${R.frameMs.p99}  max ${R.frameMs.max}`);
    L.push(`rAF JS ms p50 ${R.jsMs.p50}  p90 ${R.jsMs.p90}  p99 ${R.jsMs.p99}  max ${R.jsMs.max}`);
    L.push(`hitches (> ${R.hitchThresholdMs} ms): ${R.hitchCount}   >33 ms: ${R.over33}   >50 ms: ${R.over50}   >100 ms: ${R.over100}   long tasks: ${R.longtasks}   autopilot resets: ${R.resets}`);
    const s = R.secs; if (s.length) { const last = s[s.length - 1]; L.push(`end: ${last.calls} draw calls, ${(last.tris / 1e6).toFixed(2)} M tris, ${last.programs} programs, heap ${s[0].heapMB} -> ${last.heapMB} MB, traffic ${last.traffic}, pixel ratio ${last.pixelRatio}`); }
    const list = (title, arr) => { L.push(`\n-- ${title}`); for (const [k, v] of arr) L.push(`  ${String(v).padStart(8)} ms  ${k}`); };
    list('Hitch frames: CPU by nearest game function on the stack', R.hitchCauses.gameFunctions);
    list('Hitch frames: CPU by function (self)', R.hitchCauses.selfFunctions);
    list('Whole drive: CPU by nearest game function', R.wholeDrive.gameFunctions.slice(0, 15));
    list('Whole drive: CPU inclusive (game functions)', R.wholeDrive.gameInclusive.slice(0, 20));
    if (R.programs.length) { L.push(`\n-- Shader programs compiled while driving (${R.programs.length}): each a stall`); for (const p of R.programs.slice(0, 15)) L.push(`  t=${p.at}s ${p.name} [${p.material}] drawing ${p.object}\n      ${p.key.slice(0, 100)}\n      ${p.stack.join(' <- ')}`); }
    if (R.allocMB) { L.push('\n-- Allocations (MB per minute) by nearest game function'); for (const [k, v] of R.allocMB.slice(0, 20)) L.push(`  ${String(v).padStart(8)}  ${k}`); }
    L.push('\n-- Hitch places (250 m cells): count, worst ms');
    for (const c of R.hitchPlaces) L.push(`  (${c.cell})  ${c.n}x  worst ${c.worst} ms`);
    L.push('\n-- Worst hitches');
    for (const h of R.worstHitches.slice(0, 12)) {
        L.push(`  t=${h.at}s ${h.ms} ms (js ${h.jsMs}, cpu ${h.cpuMs}) at (${h.x}, ${h.z}) ${h.speed} m/s${h.afterReset ? ' [after reset]' : ''}`);
        for (const [k, v] of h.topGame.slice(0, 4)) L.push(`      ${String(v).padStart(6)} ms  ${k}`);
    }
    return L.join('\n');
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    console.log(`[bench] server.js on :${PORT}`);
    const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
    const H = createHarness({ gpu: true, headless: !flag('headed'), viewport: { width: W, height: HT }, timeout: 60000 });
    const stop = async () => { try { await H.close(); } catch (e) { /* gone */ } try { srv.kill(); } catch (e) { /* gone */ } };
    try {
        await waitForServer(PORT, 30000);
        await H.start();
        await H.navigate(`http://localhost:${PORT}/game.html?quality=high&time=12${arg('url-extra', '')}`, { timeout: 120000 });
        console.log('[bench] loading the game...');
        await H.waitForFunction(() => { const b = document.getElementById('start-btn'); return b && b.offsetParent !== null; }, { timeout: 600000, pollInterval: 1000 });
        const r = await H.evaluate(() => { const b = document.getElementById('start-btn').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
        for (const type of ['mousePressed', 'mouseReleased']) await H.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1 });
        await sleep(1500);
        await H.evaluate(() => { const n = document.getElementById('name-input'); if (n) n.style.display = 'none'; });
        await H.evaluate(() => {
            const G = window.__GAME__;
            G.actions.spawnVehicle('car', { board: true });
            const v = G.player.getVehicle(); if (v) v.engineOn = true;
            try { window.__EJECT__.belt().buckled = true; } catch (e) { /* no belt */ }
            return !!v;
        });
        await sleep(1000);
        const start = await H.evaluate(pageInstall, { seed: SEED, speed: SPEED });
        console.log(`[bench] autopilot on lane ${start.lane} at (${start.x.toFixed(0)}, ${start.z.toFixed(0)}); warming up 8 s`);
        await sleep(8000);
        await H.send('Profiler.enable');
        await H.send('Profiler.setSamplingInterval', { interval: 200 });
        await H.send('Profiler.start');
        if (flag('alloc')) { await H.send('HeapProfiler.enable'); await H.send('HeapProfiler.startSampling', { samplingInterval: 16384, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true }); }
        await sleep(800);                                   // (Profiler.start's own pause stays out of the record)
        const syncT = await H.evaluate(pageSync);
        await sleep(100);                                   // (and the frame it stalled)
        await H.evaluate(() => { window.__BENCH__.recording = true; });
        console.log(`[bench] recording ${SECONDS} s`);
        for (let s = 0; s < SECONDS; s += 10) { await sleep(Math.min(10, SECONDS - s) * 1000); const p = await H.evaluate(() => { const B = window.__BENCH__, f = B.frames[B.frames.length - 1]; return f ? `${B.frames.length} frames, (${f.x}, ${f.z}) ${f.v} m/s, resets ${B.resets}` : 'no frames'; }); console.log(`[bench]  ${Math.min(SECONDS, s + 10)} s: ${p}`); }
        await H.evaluate(() => { window.__BENCH__.recording = false; });
        const { profile } = await H.send('Profiler.stop', {}, 120000);
        const alloc = flag('alloc') ? (await H.send('HeapProfiler.stopSampling', {}, 120000)).profile : null;
        const page = await H.evaluate(() => { const B = window.__BENCH__; return { frames: B.frames, secs: B.secs, events: B.events }; });
        const R = analyse(profile, page, syncT);
        R.config = { seconds: SECONDS, speed: SPEED, seed: SEED, width: W, height: HT, urlExtra: arg('url-extra', '') };
        R.exceptions = H.getExceptions().slice(0, 20);
        if (alloc) R.allocMB = allocByFunction(alloc, R.seconds);
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const file = path.join(OUT, `drive-${stamp}.json`);
        fs.writeFileSync(file, JSON.stringify(R));
        if (flag('save-profile')) fs.writeFileSync(file.replace(/\.json$/, '.cpuprofile'), JSON.stringify(profile));
        if (flag('save-profile') && alloc) fs.writeFileSync(file.replace(/\.json$/, '.heapprofile'), JSON.stringify(alloc));
        console.log(report(R));
        // --eval=<file>: an expression run in the page after the drive (probing the scene), its value printed
        if (arg('eval')) console.log('\n[bench] eval:', JSON.stringify(await H.evaluate(fs.readFileSync(path.resolve(arg('eval')), 'utf8')), null, 1));
        console.log(`\n[bench] wrote ${file}`);
    } catch (e) {
        console.error('[bench] failed:', e);
        process.exitCode = 1;
    } finally {
        await stop();
    }
})();
