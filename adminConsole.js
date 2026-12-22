/**
 * adminConsole.js
 *
 * The game server's admin console: a line-based text console on a TCP socket bound to 127.0.0.1 only, so it can be
 * reached from the server machine itself (ssh in, then `npm run admin`, tools/admin.js) and from nowhere else.
 * Set ADMIN_TOKEN and the first line a session sends must be that token. ADMIN_PORT picks the port (default 7777).
 *
 * Commands (`help` lists them): status, players, log [off], tail [n], say <text>, kick <player>,
 * weather <kind> [intensity] [player], spawn <what> [n] [player|all], clear <what> [player|all], quit.
 * spawn / clear are sent to the players' games as { type: 'admin', cmd, what, n } (game.html runAdminCommand);
 * weather goes through the multiplayer server (wss.setWeather), which keeps it and sends it to whoever joins.
 */

const net = require('net');

const LOG_LINES = 500;
const WEATHER_KINDS = ['clear', 'clouds', 'rain', 'thunderstorm', 'blizzard', 'tornado'];
const SPAWN_KINDS = ['car', 'plane', 'peds', 'explosion', 'police', 'swat', 'military', 'fbi', 'imogen'];
const CLEAR_KINDS = ['cars', 'bodies', 'wanted', 'police', 'weather', 'all'];
const TORNADO_SPEED = 9;          // m/s over the ground (weather.js TORNADO.SPEED: keep them the same)
const TORNADO_START = 320;        // m from the player it heads for

const HELP = [
  'status                          uptime, memory, players, weather',
  'players                         who is on: id, name, region, position, state, hp',
  'log | log off                   follow the server log live / stop',
  'tail [n]                        the last n log lines (default 40)',
  'say <text>                      a chat line from Admin to everyone',
  'kick <player>                   disconnect a player (id or name)',
  `weather <kind> [0-1] [player]   ${WEATHER_KINDS.join(' | ')} (tornado heads for the player, else the first one; holds 15 min; auto: the forecast)`,
  `spawn <what> [n] [player|all]   ${SPAWN_KINDS.join(' | ')} (n up to 10; default everyone)`,
  `clear <what> [player|all]       ${CLEAR_KINDS.join(' | ')}`,
  'quit                            close this session'
].join('\n');

/** Keeps the last LOG_LINES lines of console output and hands new ones to whoever is following. */
function captureLog() {
  const lines = [];
  const followers = new Set();
  const wrap = (name) => {
    const orig = console[name].bind(console);
    console[name] = (...args) => {
      orig(...args);
      const text = args.map((a) => (a instanceof Error ? a.stack || a.message : typeof a === 'string' ? a : safeJson(a))).join(' ');
      const line = `${new Date().toISOString()} ${name === 'log' ? '' : `[${name}] `}${text}`;
      lines.push(line);
      if (lines.length > LOG_LINES) lines.shift();
      for (const f of followers) f(line);
    };
  };
  for (const n of ['log', 'warn', 'error']) wrap(n);
  return { lines, followers };
}

function safeJson(a) {
  try { return JSON.stringify(a); } catch (e) { return String(a); }
}

/**
 * The command interpreter, apart from the socket so it can be tested.
 * @param {object} wss what attachMultiplayer returns
 * @param {{ lines: string[], followers: Set }} log
 * @returns {(line: string, session: object) => string} runs one line, returns the reply ('' for none)
 */
function createAdmin(wss, log = { lines: [], followers: new Set() }) {
  const started = Date.now();
  let revert = null;

  const players = () => Array.from(wss.getPlayers().values());
  function findPlayer(key) {
    if (!key) return null;
    const k = key.toLowerCase();
    const list = players();
    return list.find((p) => p.id === key) || list.find((p) => p.name.toLowerCase() === k)
      || list.find((p) => p.name.toLowerCase().startsWith(k)) || null;
  }
  /** `all` / nothing: everyone; otherwise one player (or an error string). */
  function targets(key) {
    if (!key || key === 'all') return { ids: null, label: 'everyone' };
    const p = findPlayer(key);
    return p ? { ids: [p.id], label: p.name } : { error: `no player "${key}"` };
  }

  function setWeather(kind, intensity, target) {
    if (revert) { clearTimeout(revert); revert = null; }
    const w = { kind, intensity, seed: Math.floor(Math.random() * 1e9), at: Date.now() };
    if (kind === 'tornado') {
      const p = findPlayer(target) || players()[0] || { x: 0, z: 0, name: 'the middle of town' };
      const a = Math.random() * Math.PI * 2;
      w.tornado = {
        ox: Math.round(p.x + Math.cos(a) * TORNADO_START), oz: Math.round(p.z + Math.sin(a) * TORNADO_START),
        tx: Math.round(p.x), tz: Math.round(p.z), dur: Math.round((TORNADO_START * 2) / TORNADO_SPEED)
      };
      // once it has gone by, it's a thunderstorm again
      revert = setTimeout(() => { revert = null; wss.setWeather({ kind: 'thunderstorm', intensity, seed: w.seed, at: Date.now() }); }, w.tornado.dur * 1000);
      if (typeof revert.unref === 'function') revert.unref();
      wss.setWeather(w);
      return `tornado on its way to ${p.name} (${w.tornado.dur} s)`;
    }
    wss.setWeather(w);
    return `weather: ${kind} ${intensity}`;
  }

  const commands = {
    help: () => HELP,
    status() {
      const m = process.memoryUsage(), w = wss.getWeather();
      const regions = new Set(players().map((p) => p.region).filter(Boolean));
      return [
        `uptime   ${Math.round((Date.now() - started) / 1000)} s`,
        `memory   rss ${(m.rss / 1048576).toFixed(0)} MB, heap ${(m.heapUsed / 1048576).toFixed(0)} MB`,
        `players  ${players().length} in ${regions.size} region(s)`,
        `weather  ${w ? `${w.kind} ${w.intensity}` : 'clear'}`
      ].join('\n');
    },
    players() {
      const list = players();
      if (!list.length) return 'nobody is on';
      return list.map((p) => `${p.id}  ${p.name.padEnd(16)} ${String(p.region || '-').padEnd(14)} ${Math.round(p.x)},${Math.round(p.z)}  ${p.state}  hp ${p.hp}`).join('\n');
    },
    log(args, s) {
      if (args[0] === 'off') { s.unfollow(); return 'log off'; }
      s.follow();
      return 'following the log (log off to stop)';
    },
    tail(args) {
      const n = Math.max(1, Math.min(LOG_LINES, parseInt(args[0], 10) || 40));
      return log.lines.slice(-n).join('\n') || '(log empty)';
    },
    say(args) {
      const text = args.join(' ').trim();
      if (!text) return 'say what?';
      wss.adminSend({ type: 'chat', id: 'admin', name: 'Admin', text: text.slice(0, 120) });
      return 'sent';
    },
    kick(args) {
      const p = findPlayer(args[0]);
      if (!p) return `no player "${args[0] || ''}"`;
      wss.kick(p.id);
      return `kicked ${p.name}`;
    },
    weather(args) {
      const kind = (args[0] || '').toLowerCase();
      if (kind === 'auto') { if (revert) { clearTimeout(revert); revert = null; } if (wss.autoWeather) wss.autoWeather(); return 'weather: back to the forecast'; }
      if (!WEATHER_KINDS.includes(kind)) return `weather: ${WEATHER_KINDS.join(' | ')} | auto`;
      let intensity = 1, target = args[1];
      if (args[1] !== undefined && Number.isFinite(Number(args[1]))) { intensity = Math.max(0, Math.min(1, Number(args[1]))); target = args[2]; }
      if (target && kind === 'tornado' && !findPlayer(target)) return `no player "${target}"`;
      return setWeather(kind, kind === 'clear' ? 0 : intensity, target);
    },
    spawn(args) {
      const what = (args[0] || '').toLowerCase();
      if (!SPAWN_KINDS.includes(what)) return `spawn: ${SPAWN_KINDS.join(' | ')}`;
      let n = 1, rest = args.slice(1);
      if (rest[0] !== undefined && /^\d+$/.test(rest[0])) { n = Math.max(1, Math.min(10, parseInt(rest[0], 10))); rest = rest.slice(1); }
      const t = targets(rest[0]);
      if (t.error) return t.error;
      wss.adminSend({ type: 'admin', cmd: 'spawn', what, n }, t.ids);
      return `spawn ${n} ${what} for ${t.label}`;
    },
    clear(args) {
      const what = (args[0] || '').toLowerCase();
      if (!CLEAR_KINDS.includes(what)) return `clear: ${CLEAR_KINDS.join(' | ')}`;
      const t = targets(args[1]);
      if (t.error) return t.error;
      if (what === 'weather' || what === 'all') setWeather('clear', 0);
      if (what !== 'weather') wss.adminSend({ type: 'admin', cmd: 'clear', what }, t.ids);
      return `clear ${what} for ${t.label}`;
    },
    quit: (args, s) => { s.close(); return 'bye'; }
  };

  return function run(line, session) {
    const parts = String(line).trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '';
    const name = parts[0].toLowerCase(), fn = commands[name];
    if (!fn) return `unknown command "${name}" (help lists them)`;
    console.log(`[admin] ${parts.join(' ')}`);
    try { return fn(parts.slice(1), session); } catch (e) { return `error: ${e.message}`; }
  };
}

/** Starts the console on host:port (127.0.0.1 only unless told otherwise). Returns the net.Server. */
function attachAdmin(wss, { port = Number(process.env.ADMIN_PORT) || 7777, host = '127.0.0.1', token = process.env.ADMIN_TOKEN || '' } = {}) {
  const log = captureLog();
  const run = createAdmin(wss, log);
  const server = net.createServer((sock) => {
    sock.setEncoding('utf8');
    let authed = !token, buf = '';
    const write = (text) => { if (!sock.destroyed) sock.write(text); };
    const follower = (line) => write(line + '\n');
    const session = {
      follow: () => log.followers.add(follower),
      unfollow: () => log.followers.delete(follower),
      close: () => setImmediate(() => sock.end())
    };
    write(authed ? 'Kaj Simulator admin console. help lists the commands.\n> ' : 'token: ');
    sock.on('data', (chunk) => {
      buf += chunk;
      if (buf.length > 8192) { sock.destroy(); return; }
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '');
        buf = buf.slice(i + 1);
        if (!authed) {
          if (line === token) { authed = true; write('ok. help lists the commands.\n> '); }
          else { write('wrong token\n'); sock.end(); return; }
          continue;
        }
        const reply = run(line, session);
        write((reply ? reply + '\n' : '') + '> ');
      }
    });
    sock.on('close', () => log.followers.delete(follower));
    sock.on('error', () => log.followers.delete(follower));
  });
  server.on('error', (e) => console.error('[admin] console error:', e.message));
  server.listen(port, host, () => console.log(`Admin console on ${host}:${port} (ssh in, then npm run admin)`));
  return server;
}

module.exports = { attachAdmin, createAdmin, WEATHER_KINDS, SPAWN_KINDS, CLEAR_KINDS, TORNADO_SPEED };
