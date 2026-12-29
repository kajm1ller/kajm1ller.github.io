/**
 * webBrowser.js
 *
 * The real web on the game's computers (js/game/computers/web.js is the other end): a Chrome or Edge without a window,
 * run by this server, whose pages are sent as pictures to the Browser on a monitor and which is sent its mouse and keys.
 *
 * Only for whoever is playing on this very machine: anyone else would be browsing from here, with this network and these
 * logins. So a connection must come from this machine, not through a proxy, to a local name, from a page of this server.
 * It has a profile of its own (%LOCALAPPDATA%/KajSimulator/web, WEB_PROFILE), never the player's. WEB_BROWSER=0: off.
 *
 * WebSocket /api/web. To here, JSON { t, id (a tab, the game's own number), ... }:
 *   open url w h scale, go url, back, fwd, reload, stop, size w h scale, show (its pictures are wanted; id 0: none), got (a
 *   picture was drawn: the next, please), mouse k x y b n m, wheel x y dx dy, key k ('d','u') key code vk m, text s, copy,
 *   find s back, zoom z, answer ok s (a dialog), pick i (a <select>), files list (a file chooser), quiet on, close,
 *   keep / drop dl (a finished download), clear
 * From here: binary (uint32 id, then a JPEG) and JSON { t, id }:
 *   tab { url title busy back fwd }, new { id from url }, gone, ask { kind text value }, select { items at x y w }, choose { many },
 *   cursor c, copied s, found n, dl { dl name state got size }, saved { name }, cleared, fail { why }
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const WebSocket = require('ws');

const PATH = '/api/web', TABS = 12, IDLE = 60e3;
const LOCAL = /^(::1|127\.\d+\.\d+\.\d+|::ffff:127\.\d+\.\d+\.\d+)$/;

/** Is this connection the player at this machine, from a page this server gave them? */
function allowed(req) {
  const h = req.headers;
  if (!LOCAL.test(req.socket.remoteAddress || '')) return false;
  if (h['x-forwarded-for'] || h['x-real-ip'] || h.forwarded || h.via || h['cf-connecting-ip']) return false;
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(h.host || '')) return false;
  let o;
  try { o = new URL(h.origin); } catch (e) { return false; }
  return o.host.toLowerCase() === h.host.toLowerCase();
}

/** An address the browser may be sent to: the web's, nothing of this machine's files or the browser's own insides. */
function webUrl(s) {
  try { const u = new URL(String(s)); return /^https?:$/.test(u.protocol) ? u.href : null; } catch (e) { return null; }
}

function findBrowser() {
  const e = process.env, list = [e.WEB_BROWSER_PATH];
  if (process.platform === 'win32') {
    for (const p of ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe']) for (const d of [e.ProgramFiles, e['ProgramFiles(x86)'], e.LOCALAPPDATA]) if (d) list.push(path.join(d, p));
  } else if (process.platform === 'darwin') list.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  else list.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge');
  return list.find((p) => p && fs.existsSync(p)) || null;
}

const cleanFile = (s) => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^[. ]+|[. ]+$/g, '').slice(0, 120) || 'download';

// Runs in every page, out of its reach (a world of its own): a browser with no window has no drop-down lists, so those are
// handed to the game to draw; and it says what the pointer should look like.
const HELPER = `(() => {
  if (window.__kaj) return; const K = window.__kaj = { sel: null, held: [] };
  const say = (o) => { try { kajSay(JSON.stringify(o)); } catch (e) {} };
  const list = (s) => { K.sel = s; const r = s.getBoundingClientRect();
    say({ t: 'select', at: s.selectedIndex, w: r.width, dx: r.left, dy: r.bottom, items: [...s.options].slice(0, 500).map((o) => ({ s: o.label.slice(0, 120), off: o.disabled || !!(o.parentNode.disabled) })) }); };
  const of = (e) => { const s = e.composedPath()[0]; const q = s && s.closest ? s.closest('select') : null; return q && !q.multiple && !(q.size > 1) && !q.disabled ? q : null; };
  addEventListener('mousedown', (e) => { const s = e.button === 0 && of(e); if (s) { e.preventDefault(); s.focus(); K.mx = e.clientX; K.my = e.clientY; list(s); } }, true);
  addEventListener('keydown', (e) => { const s = of(e); if (s && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); list(s); } }, true);
  K.pick = (i) => { const s = K.sel; K.sel = null; if (!s || i < 0 || s.selectedIndex === i) return; s.selectedIndex = i; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); };
  let last = '', t = 0;
  addEventListener('mousemove', (e) => { const n = performance.now(); if (n - t < 40) return; t = n;
    const p = e.composedPath()[0]; if (!p || !p.tagName) return; let c = getComputedStyle(p).cursor;
    if (c === 'auto') c = p.closest('a[href]') ? 'pointer' : /^(INPUT|TEXTAREA)$/.test(p.tagName) && !/^(button|submit|checkbox|radio|range|color|file|reset|image)$/.test(p.type) || p.isContentEditable ? 'text' : 'default';
    if (c !== last) say({ t: 'cursor', c: last = c }); }, true);
  addEventListener('mouseout', (e) => { if (!e.relatedTarget) last = ''; }, true);
  if (window === top) { let was = document.title; setInterval(() => { if (document.title !== was) { was = document.title; say({ t: 'title' }); } }, 700); }
  K.copy = () => { const a = document.activeElement; if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.type !== 'password') { try { return a.value.slice(a.selectionStart, a.selectionEnd); } catch (e) { return ''; } } return String(getSelection()); };
  K.quiet = (on) => { if (on) { for (const m of document.querySelectorAll('video,audio')) if (!m.paused) { K.held.push(m); m.pause(); } } else { for (const m of K.held) m.play().catch(() => {}); K.held = []; } };
})()`;

/** The browser itself, over a pipe (no debugging port for anything else on the machine to find). */
class Chrome {
  constructor(exe, profile, log) {
    this.n = 0; this.waits = new Map(); this.on = new Map(); this.up = true;
    fs.mkdirSync(profile, { recursive: true });
    this.dl = path.join(profile, 'kaj-downloads');
    fs.rmSync(this.dl, { recursive: true, force: true });
    fs.mkdirSync(this.dl, { recursive: true });
    const args = ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
      '--disable-sync', '--disable-background-networking', '--disable-features=Translate,MediaRouter,GlobalMediaControls', '--force-device-scale-factor=1.5', '--window-size=1280,800', 'about:blank'];
    this.p = spawn(exe, args, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
    const [, , , w, r] = this.p.stdio;
    this.w = w;
    const end = (why) => { if (!this.up) return; this.up = false; for (const j of this.waits.values()) j.no(new Error('the browser closed')); this.waits.clear(); log(`[web] browser closed${why ? `: ${why}` : ''}`); if (this.onEnd) this.onEnd(); };
    this.p.on('error', (e) => end(e.message));
    this.p.on('exit', () => end());
    w.on('error', () => end()); r.on('error', () => end());
    let parts = [];
    r.on('data', (d) => {
      let i, from = 0;
      while ((i = d.indexOf(0, from)) >= 0) {
        parts.push(d.subarray(from, i)); from = i + 1;
        const s = Buffer.concat(parts).toString('utf8'); parts = [];
        try { this._msg(JSON.parse(s)); } catch (e) { log('[web]', e.message); }
      }
      if (from < d.length) parts.push(d.subarray(from));
    });
  }
  _msg(m) {
    if (m.id) { const j = this.waits.get(m.id); this.waits.delete(m.id); if (j) { if (m.error) j.no(new Error(m.error.message)); else j.ok(m.result); } return; }
    const f = this.on.get(m.sessionId || '');
    if (f) f(m.method, m.params, m.sessionId);
  }
  ask(method, params = {}, sessionId) {
    if (!this.up) return Promise.reject(new Error('the browser closed'));
    const id = ++this.n;
    return new Promise((ok, no) => { this.waits.set(id, { ok, no }); this.w.write(JSON.stringify({ id, method, params, sessionId }) + '\0'); });
  }
  /** ...when it doesn't matter whether it worked (a tab that has just closed). */
  tell(method, params, sessionId) { this.ask(method, params, sessionId).catch(() => {}); }
  stop() { if (!this.up) return; this.tell('Browser.close'); const p = this.p; setTimeout(() => { if (p.exitCode === null) p.kill(); }, 3000).unref(); }
}

function attachWebBrowser(server, { log = console.log, profile = null } = {}) {
  const exe = process.env.WEB_BROWSER === '0' ? null : findBrowser();
  const dir = profile || process.env.WEB_PROFILE || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'KajSimulator', 'web');
  const wss = new WebSocket.Server({ noServer: true, maxPayload: 8e6 });
  // (the multiplayer server takes every upgrade there is: this one's are picked out before it sees them)
  const others = server.listeners('upgrade');
  server.removeAllListeners('upgrade');
  server.on('upgrade', (req, socket, head) => {
    if (String(req.url).split('?')[0] !== PATH) { for (const f of others) f.call(server, req, socket, head); return; }
    socket.on('error', () => {});
    if (!allowed(req)) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });

  let chrome = null, starting = null, idle = null;
  const players = new Set(), byTarget = new Map(), downloads = new Map();

  function start() {
    if (chrome && chrome.up) return Promise.resolve(chrome);
    return starting = starting || (async () => {
      const c = new Chrome(exe, dir, log);
      c.onEnd = () => {
        chrome = null; starting = null; byTarget.clear(); downloads.clear();
        for (const p of players) { for (const id of p.tabs.keys()) p.say({ t: 'gone', id, why: 'The browser closed.' }); p.tabs.clear(); }
      };
      c.on.set('', (method, d) => browserEvent(c, method, d));
      const v = await c.ask('Browser.getVersion');
      // (someone is sitting at it, window or not: sites give "Headless" a broken page)
      const full = v.product.split('/')[1], major = full.split('.')[0], name = /msedge/i.test(exe) ? 'Microsoft Edge' : /chromium/i.test(exe) ? 'Chromium' : 'Google Chrome';
      const brands = (n) => [...new Set([name, 'Chromium'])].map((brand) => ({ brand, version: n }));
      c.agent = {
        userAgent: v.userAgent.replace('HeadlessChrome', 'Chrome'),
        userAgentMetadata: { brands: brands(major), fullVersionList: brands(full), platform: { win32: 'Windows', darwin: 'macOS' }[process.platform] || 'Linux', platformVersion: process.platform === 'win32' ? '15.0.0' : '', architecture: process.arch === 'arm64' ? 'arm' : 'x86', bitness: '64', model: '', mobile: false }
      };
      await c.ask('Target.setDiscoverTargets', { discover: true });
      await c.ask('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: c.dl, eventsEnabled: true });
      log(`[web] ${v.product} is up`);
      return chrome = c;
    })().catch((e) => { starting = null; throw e; });
  }
  function browserEvent(c, method, d) {
    if (method === 'Target.targetCreated') {
      // a page opened by a page: a tab of whoever has that one
      const i = d.targetInfo, from = i.openerId && byTarget.get(i.openerId);
      if (i.type === 'page' && from && !byTarget.has(i.targetId)) {
        if (from.player.tabs.size >= TABS) { c.tell('Target.closeTarget', { targetId: i.targetId }); return; }
        const id = from.player.next++;
        from.player.say({ t: 'new', id, from: from.id, url: i.url });
        attach(from.player, id, i.targetId, from.size).catch(() => {});
      }
    } else if (method === 'Target.targetInfoChanged') {
      const tab = byTarget.get(d.targetInfo.targetId);
      if (tab) { tab.title = d.targetInfo.title; tab.url = d.targetInfo.url; tellTab(tab); }
    } else if (method === 'Target.targetDestroyed' || method === 'Target.targetCrashed') {
      const tab = byTarget.get(d.targetId);
      if (!tab) return;
      byTarget.delete(d.targetId); tab.player.tabs.delete(tab.id);
      for (const s of tab.sessions) c.on.delete(s);
      tab.player.say({ t: 'gone', id: tab.id, why: method === 'Target.targetCrashed' ? 'This page fell over.' : null });
    } else if (method === 'Browser.downloadWillBegin') {
      const tab = [...byTarget.values()].find((q) => q.frames.has(d.frameId)) || [...byTarget.values()].find((q) => q.player.shown === q.id);
      if (!tab) { c.tell('Browser.cancelDownload', { guid: d.guid }); return; }
      downloads.set(d.guid, { player: tab.player, name: cleanFile(d.suggestedFilename), state: 'inProgress' });
      tab.player.say({ t: 'dl', id: tab.id, dl: d.guid, name: cleanFile(d.suggestedFilename), state: 'inProgress', got: 0, size: 0 });
    } else if (method === 'Browser.downloadProgress') {
      const q = downloads.get(d.guid);
      if (!q) return;
      q.state = d.state;
      q.player.say({ t: 'dl', dl: d.guid, name: q.name, state: d.state, got: d.receivedBytes, size: d.totalBytes });
    }
  }
  function tellTab(tab) {
    if (tab.telling) return;
    tab.telling = setTimeout(async () => {
      tab.telling = null;
      try {
        const h = await chrome.ask('Page.getNavigationHistory', {}, tab.s), e = h.entries[h.currentIndex] || {};
        // (the title as it is now; a page busy asking something doesn't answer)
        const now = await Promise.race([chrome.ask('Runtime.evaluate', { expression: 'document.title', returnByValue: true }, tab.s).then((r) => r.result.value, () => ''), new Promise((r) => setTimeout(r, 400))]);
        const first = h.entries.findIndex((q) => q.url !== 'about:blank');
        tab.player.say({ t: 'tab', id: tab.id, url: e.url || tab.url || '', title: String(now || e.title || tab.title || '').slice(0, 300), busy: tab.busy, back: h.currentIndex > Math.max(0, first), fwd: h.currentIndex < h.entries.length - 1 });
      } catch (e) { /* closed */ }
    }, 30);
  }

  async function attach(player, id, targetId, size) {
    const c = chrome;
    const tab = { id, player, target: targetId, size, busy: true, url: '', title: '', zoom: 1, sessions: new Set(), frames: new Set(), worlds: new Map(), s: null, waiting: [] };
    player.tabs.set(id, tab); byTarget.set(targetId, tab);
    const { sessionId } = await c.ask('Target.attachToTarget', { targetId, flatten: true });
    tab.s = sessionId;
    await setUp(c, tab, sessionId);
    await measure(tab);
    c.tell('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId);
    c.tell('Page.setInterceptFileChooserDialog', { enabled: true }, sessionId);
    if (player.shown === id) show(player, id);
    tellTab(tab);
    return tab;
  }
  /** The page, and each frame of it from another site (those run apart). */
  async function setUp(c, tab, s) {
    tab.sessions.add(s);
    c.on.set(s, (m, d, from) => pageEvent(c, tab, m, d, from));
    c.tell('Emulation.setUserAgentOverride', c.agent, s);
    c.tell('Page.enable', {}, s);
    c.tell('Runtime.enable', {}, s);
    c.tell('Runtime.addBinding', { name: 'kajSay', executionContextName: 'kaj' }, s);
    c.tell('Page.addScriptToEvaluateOnNewDocument', { source: HELPER, worldName: 'kaj', runImmediately: true }, s);
    await c.ask('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'iframe' }] }, s);
    c.tell('Runtime.runIfWaitingForDebugger', {}, s);
  }
  function measure(tab) {
    const { w, h, scale } = tab.size, z = tab.zoom;
    return chrome.ask('Emulation.setDeviceMetricsOverride', { width: Math.round(w / z), height: Math.round(h / z), deviceScaleFactor: scale * z, mobile: false }, tab.s).catch(() => {});
  }
  function pageEvent(c, tab, method, d, s) {
    const say = (o) => tab.player.say(Object.assign({ id: tab.id }, o));
    if (method === 'Page.screencastFrame') {
      const p = tab.player;
      if (p.shown !== tab.id || p.ws.readyState !== WebSocket.OPEN) { c.tell('Page.screencastFrameAck', { sessionId: d.sessionId }, s); return; }
      const jpg = Buffer.from(d.data, 'base64'), b = Buffer.allocUnsafe(4 + jpg.length);
      b.writeUInt32LE(tab.id, 0); jpg.copy(b, 4);
      p.ws.send(b);
      tab.waiting.push(d.sessionId);
    } else if (method === 'Page.frameStartedLoading' || method === 'Page.frameStoppedLoading') {
      if (s === tab.s && (d.frameId === tab.main || d.frameId === tab.target)) { tab.busy = method === 'Page.frameStartedLoading'; tellTab(tab); }
    } else if (method === 'Page.frameNavigated') {
      tab.frames.add(d.frame.id);
      if (!d.frame.parentId) { tab.main = d.frame.id; say({ t: 'cursor', c: 'default' }); tellTab(tab); }
    } else if (method === 'Page.frameAttached') tab.frames.add(d.frameId);
    else if (method === 'Page.navigatedWithinDocument') tellTab(tab);
    else if (method === 'Page.javascriptDialogOpening') { tab.asking = s; say({ t: 'ask', kind: d.type, text: d.message.slice(0, 2000), value: d.defaultPrompt || '' }); }
    else if (method === 'Page.javascriptDialogClosed') { tab.asking = null; say({ t: 'ask', kind: null }); }
    else if (method === 'Page.fileChooserOpened') { tab.chooser = { s, node: d.backendNodeId }; say({ t: 'choose', many: d.mode === 'selectMultiple' }); }
    else if (method === 'Runtime.executionContextCreated') { if (d.context.name === 'kaj') tab.worlds.set(`${s}|${d.context.id}`, { s, id: d.context.id, main: s === tab.s && d.context.auxData && d.context.auxData.frameId === tab.main }); }
    else if (method === 'Runtime.executionContextDestroyed') tab.worlds.delete(`${s}|${d.executionContextId}`);
    else if (method === 'Runtime.executionContextsCleared') { for (const [k, w] of tab.worlds) if (w.s === s) tab.worlds.delete(k); }
    else if (method === 'Runtime.bindingCalled' && d.name === 'kajSay') {
      let o; try { o = JSON.parse(d.payload); } catch (e) { return; }
      if (o.t === 'title') tellTab(tab);
      else if (o.t === 'cursor') say({ t: 'cursor', c: String(o.c).slice(0, 30) });
      else if (o.t === 'select' && Array.isArray(o.items)) {
        const w = tab.worlds.get(`${s}|${d.executionContextId}`);
        tab.select = { s, id: d.executionContextId };
        say({ t: 'select', items: o.items, at: o.at, w: o.w * tab.zoom, x: w && w.main ? o.dx * tab.zoom : null, y: w && w.main ? o.dy * tab.zoom : null });
      }
    } else if (method === 'Target.attachedToTarget') setUp(c, tab, d.sessionId).catch(() => {});
    else if (method === 'Target.detachedFromTarget') { tab.sessions.delete(d.sessionId); c.on.delete(d.sessionId); for (const [k, w] of tab.worlds) if (w.s === d.sessionId) tab.worlds.delete(k); }
  }
  /** `expr` in every frame of a page (in the helper's world); what each said. */
  function everywhere(tab, expr) {
    return Promise.all([...tab.worlds.values()].map((w) => chrome.ask('Runtime.evaluate', { expression: expr, contextId: w.id, returnByValue: true, userGesture: true }, w.s).then((r) => r.result.value, () => undefined)));
  }
  function show(player, id) {
    const old = player.tabs.get(player.shown);
    if (old && old.s && old.id !== id) { chrome.tell('Page.stopScreencast', {}, old.s); old.waiting = []; }
    player.shown = id;
    const tab = player.tabs.get(id);
    if (!tab || !tab.s) return;
    tab.waiting = [];
    const { w, h, scale } = tab.size;
    chrome.tell('Page.bringToFront', {}, tab.s);
    chrome.ask('Page.stopScreencast', {}, tab.s).catch(() => {}).then(() => { if (player.shown === id) chrome.tell('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: Math.round(w * scale), maxHeight: Math.round(h * scale), everyNthFrame: 1 }, tab.s); });
  }

  const num = (v, lo, hi) => Math.max(lo, Math.min(hi, +v || 0));
  const sizeOf = (m) => ({ w: Math.round(num(m.w, 200, 2000)), h: Math.round(num(m.h, 100, 1500)), scale: num(m.scale, 0.5, 2) });
  const BUTTON = ['left', 'middle', 'right'];

  async function command(player, m) {
    const id = m.id | 0;
    if (m.t === 'open') {
      const url = webUrl(m.url);
      if (!url || id < 1 || id >= 1e6 || player.tabs.has(id) || player.tabs.size >= TABS) return player.say({ t: 'gone', id, why: url ? 'Too many tabs are open.' : 'That is not an address on the web.' });
      const c = await start(), size = sizeOf(m);
      if (!players.has(player)) return;
      const { targetId } = await c.ask('Target.createTarget', { url: 'about:blank' });
      const tab = await attach(player, id, targetId, size);
      if (!players.has(player) || tab.closed) { c.tell('Target.closeTarget', { targetId }); return; }
      return go(tab, url);
    }
    if (m.t === 'show') { if (chrome && chrome.up) show(player, id); else player.shown = id; return; }
    if (m.t === 'keep' || m.t === 'drop') return finish(player, String(m.dl), m.t === 'keep');
    if (m.t === 'clear') {
      const c = await start(), t = await c.ask('Target.createTarget', { url: 'about:blank' });
      const { sessionId: s } = await c.ask('Target.attachToTarget', { targetId: t.targetId, flatten: true });
      await c.ask('Network.clearBrowserCookies', {}, s); await c.ask('Network.clearBrowserCache', {}, s);
      const seen = new Set((m.sites || []).map(webUrl).filter(Boolean).map((u) => new URL(u).origin));
      for (const tab of byTarget.values()) { const u = webUrl(tab.url); if (u) seen.add(new URL(u).origin); }
      for (const origin of seen) await c.ask('Storage.clearDataForOrigin', { origin, storageTypes: 'all' }, s).catch(() => {});
      c.tell('Target.closeTarget', { targetId: t.targetId });
      return player.say({ t: 'cleared' });
    }
    const tab = player.tabs.get(id);
    if (!tab) return;
    if (m.t === 'close') { tab.closed = true; chrome.tell('Target.closeTarget', { targetId: tab.target }); return; }
    if (!tab.s) return;
    const c = chrome, s = tab.s, z = tab.zoom, mods = m.m & 15;
    switch (m.t) {
      case 'go': { const u = webUrl(m.url); if (u) await go(tab, u); break; }
      case 'back': case 'fwd': {
        const h = await c.ask('Page.getNavigationHistory', {}, s), e = h.entries[h.currentIndex + (m.t === 'back' ? -1 : 1)];
        if (e) await c.ask('Page.navigateToHistoryEntry', { entryId: e.id }, s);
        break;
      }
      case 'reload': c.tell('Page.reload', { ignoreCache: !!m.hard }, s); break;
      case 'stop': c.tell('Page.stopLoading', {}, s); break;
      case 'size': tab.size = sizeOf(m); await measure(tab); if (player.shown === id) show(player, id); break;
      case 'zoom': tab.zoom = num(m.z, 0.3, 4); await measure(tab); break;
      case 'got': { const n = tab.waiting.shift(); if (n !== undefined) c.tell('Page.screencastFrameAck', { sessionId: n }, s); break; }
      case 'mouse': {
        const type = m.k === 'd' ? 'mousePressed' : m.k === 'u' ? 'mouseReleased' : 'mouseMoved', b = BUTTON[m.b] || 'none';
        c.tell('Input.dispatchMouseEvent', { type, x: num(m.x, 0, 4000) / z, y: num(m.y, 0, 4000) / z, button: b, buttons: m.k === 'u' || b === 'none' ? 0 : [1, 4, 2][m.b], clickCount: m.k === 'm' ? 0 : num(m.n, 1, 3), modifiers: mods }, s);
        break;
      }
      case 'wheel': c.tell('Input.dispatchMouseEvent', { type: 'mouseWheel', x: num(m.x, 0, 4000) / z, y: num(m.y, 0, 4000) / z, deltaX: num(m.dx, -2000, 2000), deltaY: num(m.dy, -2000, 2000), modifiers: mods }, s); break;
      case 'key': {
        const key = String(m.key).slice(0, 30), down = m.k === 'd', vk = num(m.vk, 0, 255) | 0;
        const text = down && !(mods & 6) ? (key.length === 1 ? key : key === 'Enter' ? '\r' : '') : '';
        const ed = down && (mods & 2) ? { a: 'selectAll', x: 'cut', z: mods & 8 ? 'redo' : 'undo', y: 'redo' }[key.toLowerCase()] : null;
        c.tell('Input.dispatchKeyEvent', Object.assign({ type: down ? (text ? 'keyDown' : 'rawKeyDown') : 'keyUp', key, code: String(m.code || '').slice(0, 30), windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods, autoRepeat: !!m.r }, text ? { text, unmodifiedText: text } : {}, ed ? { commands: [ed] } : {}), s);
        break;
      }
      case 'text': c.tell('Input.insertText', { text: String(m.s).slice(0, 200000) }, s); break;
      case 'copy': { const r = await everywhere(tab, '__kaj.copy()'); player.say({ t: 'copied', id, s: String(r.find((v) => v) || '').slice(0, 200000) }); break; }
      case 'find': {
        const r = await c.ask('Runtime.evaluate', { expression: `window.find(${JSON.stringify(String(m.s).slice(0, 200))}, false, ${!!m.back}, true, false, true)`, returnByValue: true }, s);
        player.say({ t: 'found', id, n: r.result.value ? 1 : 0 });
        break;
      }
      case 'answer': if (tab.asking) c.tell('Page.handleJavaScriptDialog', { accept: !!m.ok, promptText: String(m.s || '').slice(0, 2000) }, tab.asking); break;
      case 'pick': if (tab.select) { c.tell('Runtime.evaluate', { expression: `__kaj.pick(${m.i | 0})`, contextId: tab.select.id, userGesture: true }, tab.select.s); tab.select = null; } break;
      case 'quiet': everywhere(tab, `__kaj.quiet(${!!m.on})`); break;
      case 'files': {
        const q = tab.chooser; tab.chooser = null;
        if (!q || !Array.isArray(m.list) || !m.list.length) break;
        // (the game's files are only text in the game: made real for as long as the page wants them)
        const at = fs.mkdtempSync(path.join(c.dl, 'up-'));
        const files = m.list.slice(0, 20).map((f) => { const p = path.join(at, cleanFile(f.name)); fs.writeFileSync(p, String(f.text || '')); return p; });
        await c.ask('DOM.setFileInputFiles', { files, backendNodeId: q.node }, q.s);
        break;
      }
    }
  }
  async function go(tab, url) {
    tab.busy = true;
    const r = await chrome.ask('Page.navigate', { url }, tab.s);
    if (r.errorText && r.errorText !== 'net::ERR_ABORTED') tab.busy = false;
    tellTab(tab);
  }
  /** A finished download: into the player's own Downloads if they want it, gone if not. */
  function finish(player, guid, keep) {
    const q = downloads.get(guid);
    if (!q || q.player !== player || !chrome) return;
    if (q.state === 'inProgress') { if (!keep) { downloads.delete(guid); chrome.tell('Browser.cancelDownload', { guid }); } return; }
    downloads.delete(guid);
    if (!/^[\w-]+$/.test(guid)) return;
    const from = path.join(chrome.dl, guid);
    if (!keep) { fs.rm(from, { force: true }, () => {}); return; }
    const to = process.env.WEB_DOWNLOADS || path.join(os.homedir(), 'Downloads'), x = path.extname(q.name), base = path.basename(q.name, x);
    fs.mkdirSync(to, { recursive: true });
    for (let i = 0; i < 1000; i++) {
      const name = i ? `${base} (${i})${x}` : q.name;
      try { fs.copyFileSync(from, path.join(to, name), fs.constants.COPYFILE_EXCL); } catch (e) { if (e.code === 'EEXIST') continue; throw e; }
      fs.rm(from, { force: true }, () => {});
      player.say({ t: 'saved', name });
      return;
    }
  }

  wss.on('connection', (ws) => {
    const player = { ws, tabs: new Map(), shown: 0, next: 1e6, say: (o) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o)); } };
    ws.on('error', () => {});
    if (!exe) { player.say({ t: 'fail', why: process.env.WEB_BROWSER === '0' ? 'The web is turned off on this server.' : 'It needs Chrome or Edge installed on this computer.' }); ws.close(); return; }
    players.add(player);
    clearTimeout(idle);
    player.say({ t: 'ready' });
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(raw); } catch (e) { return; }
      if (!m || typeof m.t !== 'string') return;
      command(player, m).catch((e) => { if (m.t === 'open') player.say({ t: 'gone', id: m.id, why: `The browser would not start: ${e.message}` }); });
    });
    ws.on('close', () => {
      players.delete(player);
      for (const tab of player.tabs.values()) { tab.closed = true; if (chrome) chrome.tell('Target.closeTarget', { targetId: tab.target }); }
      for (const [g, q] of downloads) if (q.player === player) finish(player, g, false);
      clearTimeout(idle);
      if (!players.size) { idle = setTimeout(() => { if (!players.size && chrome) chrome.stop(); }, IDLE); idle.unref(); }
    });
  });
  return { stop: () => { if (chrome) chrome.stop(); } };
}

module.exports = { attachWebBrowser, allowed, webUrl, cleanFile, findBrowser };
