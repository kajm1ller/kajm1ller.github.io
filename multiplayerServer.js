/**
 * multiplayerServer.js
 *
 * WebSocket game server for Kaj Simulator multiplayer. Attached to the same HTTP(S) server that
 * serves the site, so the game connects to `ws(s)://<same host>`.
 *
 * Client -> server messages (JSON):
 *   join   { name, x, y, z, yaw }
 *   update { x, y, z, yaw, pitch, roll, state: 'foot'|'car'|'plane', color, model,
 *            region, hp, anim, held, speed, steer, riders: [[seat, seed, style]], lights,
 *            radio (track index, -1 off), radioT (seconds into it), tune (the tuner, 0 off: 10000 + FM MHz x10, 20000 + AM kHz),
 *            brawl ('' or a fight pose: g* holding someone, h* held, hdown on the ground; neck / pin /
 *            mount / drag), face (damage to the face, 0..40), nohead (a head blown off) }
 *   direct kinds used by fights (one player to another): hold { mode, x, z, yaw, lying } (the holder
 *            says where their victim is), release { how }, exec { dir... }, broke {} (the victim got free)
 *   chat   { text }
 *   fire   { weapon, ox, oy, oz, dx, dy, dz }        relayed to the other players as 'shot'
 *   shoot  { targetId, weapon, damage }              PvP hit on one player -> 'hit' to the target
 *   event  { kind: 'explosion', x, y, z }            relayed to the other players
 *   died   { killer }                                announced to everyone as 'kill'
 *   ragdoll / vats                                   legacy messages, unchanged
 *
 * Shared world (protocol v2). The map is cut into regions (the player's district, or a 1.5 km
 * square of the outskirts); the first player in a region to have joined owns it: their game
 * simulates the people, cars and parked cars there and everyone else in the region shows replicas
 * of what the owner sends. `riders` in an update lists the NPC passengers as [seat, look seed, style].
 *   world   { region, ... }          owner -> the rest of the region, relayed untouched
 *   need    {}                       a peer wants a full snapshot -> sent to the owner
 *   cmd     { kind, ... }            a peer acts on something the owner simulates -> owner only
 *   rel     { kind, ... }            event for everyone else in the region (deaths, impacts, cash)
 *   cops    { ... }                  a player's police, relayed to players within COPS_RANGE
 *   direct  { to, kind, ... }        one player to another
 *   board   { driverId }             ride along in another player's car -> 'boarded' | 'boardDenied'
 *   unboard {}
 *   drop / take                      cash on the street: the first to take it gets it
 *   air     { list }                 the airport's planes, from the `sky` player (the longest connected,
 *                                    named in every `players` message) -> everyone else
 *
 * Server -> client messages:
 *   welcome { id, now }, players { players: [...] } (batched ~15x/s), chat, shot, event, hit, kill,
 *   full, authority { region, owner, you, peers }, clock { now }, boarded / unboarded,
 *   drop / took, plus the relays above
 *   weather { kind, intensity, seed, at, tornado? { ox, oz, tx, tz, dur } }   the forecast's (options.forecast), or set from the admin console
 *            (adminConsole.js), sent on change and to whoever joins
 *   admin   { cmd: 'spawn' | 'clear', what, n }   an admin console command for that game to carry out
 */

const WebSocket = require('ws');

const MAX_PLAYERS = 16;
const TICK_MS = 66;            // player list broadcast interval
const CHAT_MIN_INTERVAL_MS = 700;
const MAX_CHAT_LENGTH = 120;
const CHAT_HISTORY = 6;
const MAX_NAME_LENGTH = 16;
const WORLD_LIMIT = 20000;
const STATES = new Set(['foot', 'car', 'plane']);
const MAX_WORLD_BYTES = 400000;     // one world snapshot
const MAX_REL_BYTES = 20000;
const COPS_RANGE = 450;
const BOARD_RANGE = 10;             // metres between a would-be passenger and the driver's car
const CAR_SEATS = 4;                // driver + 3 passengers
const DROP_LIFETIME_MS = 150000;
const MAX_DROPS = 200;
const TAKE_RANGE = 7;
const CLOCK_INTERVAL_MS = 5000;
const REGION_RE = /^[a-z0-9:,_-]{1,24}$/;
const MAX_MESSAGE_BYTES = MAX_WORLD_BYTES + 64000;   // nothing a client sends is bigger (ws would take 100 MB)
const SLOW_BUFFER = 1.5e6;      // bytes waiting to go out to a client: past this its world / air / cops updates are skipped
const DEAD_BUFFER = 8e6;        // ...and past this the connection is dropped (it isn't reading: a stuck tab, a dead phone)
const HEARTBEAT_MS = 20000;     // ping every client; one that didn't answer the last ping is gone
const WEATHER_HOLD_MS = 15 * 60 * 1000;   // weather set from the admin console holds this long, then the forecast's back

function num(value, lo, hi, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}

function cleanName(name) {
  const cleaned = String(name == null ? '' : name).replace(/[^\w .\-]/g, '').trim().slice(0, MAX_NAME_LENGTH);
  return cleaned || 'Player';
}

function cleanText(text) {
  // eslint-disable-next-line no-control-regex
  return String(text == null ? '' : text).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_CHAT_LENGTH);
}

function attachMultiplayer(server, options = {}) {
  const wss = new WebSocket.Server({ server, maxPayload: MAX_MESSAGE_BYTES });
  // An error on the server or on any one socket (a malformed frame, a reset mid-message, a message over maxPayload) is
  // emitted as an 'error' event; with nobody listening Node throws it and the whole server went down with it
  wss.on('error', (e) => console.error('[multiplayer] server error:', e.message));
  const players = new Map();        // id -> player state
  const sockets = new Map();        // id -> ws
  const owners = new Map();         // region -> owner id
  const drops = new Map();          // id -> { x, z, amount, region, at }
  const chatLog = [];               // the last CHAT_HISTORY chat lines, replayed to whoever joins
  let joinCounter = 0;
  let dirty = false;
  let weather = null;               // the admin console's weather (null: clear)
  const log = options.log || (() => {});

  /**
   * Sends `data` (a string) to one socket. A client that has stopped reading piles up everything sent to it in the
   * server's memory: past SLOW_BUFFER the `droppable` (snapshot) messages are skipped for it, past DEAD_BUFFER it's cut off.
   */
  function out(ws, data, droppable = false) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > DEAD_BUFFER) { log('Dropping a client that stopped reading'); ws.terminate(); return; }
    if (droppable && ws.bufferedAmount > SLOW_BUFFER) return;
    ws.send(data, (err) => { if (err) log(`send failed: ${err.message}`); });
  }

  function send(ws, message) {
    out(ws, JSON.stringify(message));
  }

  function broadcast(message, exceptId = null, droppable = false) {
    const data = JSON.stringify(message);
    for (const [id, ws] of sockets) {
      if (id !== exceptId) out(ws, data, droppable);
    }
  }

  function playerList() {
    return Array.from(players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      pitch: p.pitch,
      roll: p.roll,
      state: p.state,
      color: p.color,
      model: p.model,
      ragdoll: p.ragdoll || false,
      region: p.region,
      hp: p.hp,
      anim: p.anim,
      held: p.held,
      speed: p.speed,
      steer: p.steer,
      riders: p.riders,
      lights: p.lights,
      radio: p.radio,
      radioT: p.radioT,
      tune: p.tune,
      ride: p.ride,
      brawl: p.brawl,
      face: p.face,
      nohead: p.nohead
    }));
  }

  // The longest-connected player flies the airport's planes for everyone (their `air` is relayed)
  function skyOwner() {
    let best = null;
    for (const p of players.values()) if (!best || p.order < best.order) best = p;
    return best ? best.id : null;
  }

  function broadcastPlayerList() {
    dirty = false;
    broadcast({ type: 'players', players: playerList(), sky: skyOwner() }, null, true);
  }

  function sendHitNotification(targetId, shooterName, weapon, damage) {
    send(sockets.get(targetId), { type: 'hit', shooterName, weapon, damage });
  }

  // ---- Regions and who owns them ----
  function peersIn(region) {
    let n = 0;
    for (const p of players.values()) if (p.region === region) n++;
    return n;
  }

  function recomputeOwners() {
    const next = new Map();
    for (const p of players.values()) {
      if (!p.region) continue;
      const cur = next.get(p.region);
      if (!cur || p.order < cur.order) next.set(p.region, p);
    }
    owners.clear();
    for (const [region, p] of next) owners.set(region, p.id);
    // Anyone whose region or its owner changed is told who owns it now
    for (const p of players.values()) {
      if (!p.region) continue;
      const key = p.region + '|' + owners.get(p.region) + '|' + peersIn(p.region);
      if (p.told !== key) {
        p.told = key;
        send(sockets.get(p.id), {
          type: 'authority', region: p.region, owner: owners.get(p.region), you: owners.get(p.region) === p.id,
          peers: peersIn(p.region)
        });
      }
    }
  }

  function toRegion(region, raw, exceptId, droppable = false) {
    for (const p of players.values()) {
      if (p.region === region && p.id !== exceptId) out(sockets.get(p.id), raw, droppable);
    }
  }

  // ---- Riding along ----
  function releaseRider(p, reason) {
    if (!p.ride) return;
    p.ride = null;
    dirty = true;
    send(sockets.get(p.id), { type: 'unboarded', reason });
  }

  function seatTaken(driver, seat) {
    if (driver.riders && driver.riders.some((r) => r[0] === seat)) return true;
    for (const p of players.values()) if (p.ride && p.ride.of === driver.id && p.ride.seat === seat) return true;
    return false;
  }

  function ejectRidersOf(driver, reason) {
    for (const p of players.values()) if (p.ride && p.ride.of === driver.id) releaseRider(p, reason);
  }

  // Batch position updates instead of re-broadcasting the whole list for every single message
  const ticker = setInterval(() => { if (dirty) broadcastPlayerList(); }, TICK_MS);
  if (typeof ticker.unref === 'function') ticker.unref();
  // The shared clock: every client lines its day / night cycle up with the server's time
  const clockTicker = setInterval(() => {
    broadcast({ type: 'clock', now: Date.now() }, null, true);
    const cutoff = Date.now() - DROP_LIFETIME_MS;
    for (const [id, d] of drops) if (d.at < cutoff) drops.delete(id);
  }, CLOCK_INTERVAL_MS);
  if (typeof clockTicker.unref === 'function') clockTicker.unref();
  // Heartbeat: a connection that died without closing (phone asleep, wifi gone) stayed in the game as a ghost
  const heartbeat = setInterval(() => {
    for (const ws of sockets.values()) {
      if (ws.isAlive === false) { ws.terminate(); continue; }
      ws.isAlive = false;
      try { ws.ping(); } catch (e) { /* closing */ }
    }
  }, HEARTBEAT_MS);
  if (typeof heartbeat.unref === 'function') heartbeat.unref();
  // ---- The weather by itself (js/game/forecast.js, the same spells every game works out from the clock) ----
  // options.forecast: the server sends each spell as it starts, aiming a tornado at one of the players; weather set
  // from the admin console holds for WEATHER_HOLD_MS (or until `weather auto`).
  let weatherHeldUntil = 0, forecastSpell = null, forecastTicker = null, Forecast = null;
  function forecastTick() {
    if (!Forecast || Date.now() < weatherHeldUntil) return;
    const sp = Forecast.weatherAt(Forecast.gameHours(Date.now()));
    if (forecastSpell && forecastSpell.id === sp.id) return;
    forecastSpell = sp;
    const w = Forecast.spellWeather(sp);
    if (sp.kind === 'tornado') {
      const list = Array.from(players.values());
      const p = list.length ? list[Math.floor(Math.random() * list.length)] : { x: 0, z: 0 };
      const a = Math.random() * Math.PI * 2;
      w.at = Date.now();
      w.tornado = { ox: Math.round(p.x + Math.cos(a) * 320), oz: Math.round(p.z + Math.sin(a) * 320), tx: Math.round(p.x), tz: Math.round(p.z), dur: Math.round(640 / 9) };
    }
    weather = w.kind !== 'clear' ? w : null;
    broadcast(Object.assign({ type: 'weather' }, w));
  }
  if (options.forecast) {
    import('./js/game/forecast.js').then((F) => { Forecast = F; forecastTick(); }).catch((e) => log('forecast: ' + e.message));
    forecastTicker = setInterval(forecastTick, 2000);
    if (typeof forecastTicker.unref === 'function') forecastTicker.unref();
  }
  wss.autoWeather = () => { weatherHeldUntil = 0; forecastSpell = null; forecastTick(); };

  wss.on('close', () => { clearInterval(ticker); clearInterval(clockTicker); clearInterval(heartbeat); if (forecastTicker) clearInterval(forecastTicker); });

  wss.on('connection', (ws) => {
    const playerId = Math.random().toString(36).slice(2, 11);
    log(`Player connected: ${playerId}`);
    sockets.set(playerId, ws);
    let lastChatAt = 0;
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('error', (e) => log(`Socket error (${playerId}): ${e.message}`));   // it closes after; 'close' cleans up

    ws.on('message', (data) => {
      let msg;
      try {
        msg = JSON.parse(data);
      } catch (e) {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      try {
        if (msg.type === 'join') {
          if (!players.has(playerId) && players.size >= MAX_PLAYERS) {
            send(ws, { type: 'full' });
            ws.close();
            return;
          }
          players.set(playerId, {
            id: playerId,
            name: cleanName(msg.name),
            x: num(msg.x, -WORLD_LIMIT, WORLD_LIMIT, 0),
            y: num(msg.y, -100, 2000, 0),
            z: num(msg.z, -WORLD_LIMIT, WORLD_LIMIT, 0),
            yaw: num(msg.yaw, -10, 10, 0),
            pitch: 0,
            roll: 0,
            state: 'foot',
            color: 0x888888,
            model: 'civic',
            ragdoll: false,
            order: ++joinCounter,
            region: null, hp: 100, anim: 'idle', held: '', speed: 0, steer: 0, riders: [], lights: 0, radio: -1, radioT: 0, tune: 0,
            ride: null, told: null, brawl: '', face: 0, nohead: false
          });
          send(ws, { type: 'welcome', id: playerId, now: Date.now() });
          for (const line of chatLog) send(ws, line);      // what was said before they came
          if (weather) send(ws, Object.assign({ type: 'weather' }, weather));
          broadcastPlayerList();
          return;
        }

        const player = players.get(playerId);
        if (!player) return; // must join first

        if (msg.type === 'update') {
          player.x = num(msg.x, -WORLD_LIMIT, WORLD_LIMIT, player.x);
          player.y = num(msg.y, -100, 2000, player.y);
          player.z = num(msg.z, -WORLD_LIMIT, WORLD_LIMIT, player.z);
          player.yaw = num(msg.yaw, -10, 10, player.yaw);
          player.pitch = num(msg.pitch, -2, 2, 0);
          player.roll = num(msg.roll, -4, 4, 0);
          player.state = STATES.has(msg.state) ? msg.state : 'foot';
          player.color = Math.floor(num(msg.color, 0, 0xffffff, player.color));
          // Car model id (carModels.js): a short lowercase word, anything else falls back to the Civic
          player.model = (typeof msg.model === 'string' && /^[a-z0-9_]{1,16}$/.test(msg.model)) ? msg.model : 'civic';
          player.hp = Math.round(num(msg.hp, 0, 100, player.hp));
          player.anim = typeof msg.anim === 'string' && /^[a-z]{1,12}$/.test(msg.anim) ? msg.anim : 'idle';
          player.held = typeof msg.held === 'string' ? msg.held.replace(/[^\w .\-]/g, '').slice(0, 24) : '';
          player.speed = num(msg.speed, -200, 200, 0);
          player.steer = num(msg.steer, -1, 1, 0);
          player.lights = Math.floor(num(msg.lights, 0, 15, 0));
          player.brawl = typeof msg.brawl === 'string' && /^[a-z]{0,10}$/.test(msg.brawl) ? msg.brawl : '';
          player.face = Math.round(num(msg.face, 0, 40, 0) * 10) / 10;
          player.nohead = !!msg.nohead;
          // The song on the car radio (track index, -1 off) and how far in, so passengers hear it too
          player.radio = Math.floor(num(msg.radio, -1, 999, -1));
          player.radioT = Math.round(num(msg.radioT, 0, 36000, 0) * 10) / 10;
          player.tune = Math.floor(num(msg.tune, 0, 30000, 0));   // the real-radio tuner instead (radioTuner.js)
          // NPC passengers: [seat, look seed, style] each
          player.riders = Array.isArray(msg.riders)
            ? msg.riders.slice(0, CAR_SEATS - 1).filter(Array.isArray).map((r) => [
              Math.floor(num(r[0], 1, CAR_SEATS - 1, 1)), Math.floor(num(r[1], 0, 1e9, 0)),
              typeof r[2] === 'string' && /^[a-z]{1,12}$/.test(r[2]) ? r[2] : 'adult'
            ]) : [];
          if (typeof msg.region === 'string' && REGION_RE.test(msg.region) && msg.region !== player.region) {
            player.region = msg.region;
            recomputeOwners();
          }
          // Passengers ride along: their pose is the car's, whatever they send
          if (player.ride) {
            const d = players.get(player.ride.of);
            if (!d || d.state !== 'car') {
              releaseRider(player, 'driver left');
            } else {
              player.x = d.x; player.y = d.y; player.z = d.z;
              player.state = 'foot';
              if (d.region && d.region !== player.region) { player.region = d.region; recomputeOwners(); }
            }
          }
          // A driver who gets out (or changes vehicle type) puts their passengers out
          if (player.state !== 'car') ejectRidersOf(player, 'driver left');
          dirty = true;
        } else if (msg.type === 'world') {
          // The region's owner shares what they simulate; everyone else in it gets it as is
          const raw = String(data);
          if (raw.length > MAX_WORLD_BYTES || msg.region !== player.region || owners.get(player.region) !== playerId) return;
          toRegion(player.region, raw, playerId, true);
        } else if (msg.type === 'air') {
          if (String(data).length <= MAX_REL_BYTES && skyOwner() === playerId && Array.isArray(msg.list)) broadcast({ type: 'air', list: msg.list }, playerId, true);
        } else if (msg.type === 'need') {
          const owner = owners.get(player.region);
          if (owner && owner !== playerId) send(sockets.get(owner), { type: 'need', from: playerId, region: player.region });
        } else if (msg.type === 'cmd') {
          const owner = owners.get(player.region);
          if (owner && owner !== playerId && String(data).length <= MAX_REL_BYTES) {
            send(sockets.get(owner), Object.assign({}, msg, { type: 'cmd', from: playerId, region: player.region }));
          }
        } else if (msg.type === 'rel') {
          if (String(data).length > MAX_REL_BYTES || !player.region) return;
          toRegion(player.region, JSON.stringify(Object.assign({}, msg, { type: 'rel', from: playerId, region: player.region })), playerId);
        } else if (msg.type === 'cops') {
          if (String(data).length > MAX_WORLD_BYTES / 4) return;
          const data2 = JSON.stringify(Object.assign({}, msg, { type: 'cops', from: playerId }));
          for (const o of players.values()) {
            if (o.id === playerId || Math.hypot(o.x - player.x, o.z - player.z) > COPS_RANGE) continue;
            out(sockets.get(o.id), data2, true);
          }
        } else if (msg.type === 'direct') {
          // One player to another (a cop was hit, an invitation...): a short message of the named kind
          const to = players.get(msg.to);
          if (to && String(data).length <= MAX_REL_BYTES) send(sockets.get(to.id), Object.assign({}, msg, { type: 'direct', from: playerId }));
        } else if (msg.type === 'board') {
          const driver = players.get(msg.driverId);
          if (player.ride) return;
          if (!driver || driver.id === playerId || driver.state !== 'car' || driver.ride) {
            send(ws, { type: 'boardDenied', reason: 'no car' });
          } else if (Math.hypot(driver.x - player.x, driver.z - player.z) > BOARD_RANGE) {
            send(ws, { type: 'boardDenied', reason: 'too far' });
          } else {
            let seat = 0;
            for (let k = 1; k < CAR_SEATS; k++) if (!seatTaken(driver, k)) { seat = k; break; }
            if (!seat) {
              send(ws, { type: 'boardDenied', reason: 'full' });
            } else {
              player.ride = { of: driver.id, seat };
              player.state = 'foot';
              player.x = driver.x; player.y = driver.y; player.z = driver.z;
              dirty = true;
              send(ws, { type: 'boarded', driverId: driver.id, seat });
              if (driver.region && driver.region !== player.region) { player.region = driver.region; recomputeOwners(); }
            }
          }
        } else if (msg.type === 'unboard') {
          releaseRider(player, 'left');
        } else if (msg.type === 'drop') {
          // Cash dropped by the owner of the region (a body on the street)
          if (owners.get(player.region) !== playerId || typeof msg.id !== 'string' || msg.id.length > 24) return;
          if (drops.size >= MAX_DROPS) drops.delete(drops.keys().next().value);
          const d = {
            id: msg.id,
            x: num(msg.x, -WORLD_LIMIT, WORLD_LIMIT, 0),
            z: num(msg.z, -WORLD_LIMIT, WORLD_LIMIT, 0),
            amount: Math.floor(num(msg.amount, 1, 500, 5)),
            region: player.region,
            at: Date.now()
          };
          drops.set(d.id, d);
          toRegion(player.region, JSON.stringify({ type: 'drop', id: d.id, x: d.x, z: d.z, amount: d.amount }), null);
        } else if (msg.type === 'take') {
          const d = drops.get(msg.id);
          if (d && Math.hypot(d.x - player.x, d.z - player.z) <= TAKE_RANGE) {
            drops.delete(d.id);
            toRegion(d.region, JSON.stringify({ type: 'took', id: d.id, by: playerId, amount: d.amount }), null);
          }
        } else if (msg.type === 'chat') {
          const text = cleanText(msg.text);
          const now = Date.now();
          if (text && now - lastChatAt >= CHAT_MIN_INTERVAL_MS) {
            lastChatAt = now;
            const line = { type: 'chat', id: playerId, name: player.name, text };
            chatLog.push(line);
            if (chatLog.length > CHAT_HISTORY) chatLog.shift();
            broadcast(line);
          }
        } else if (msg.type === 'fire') {
          broadcast({
            type: 'shot',
            id: playerId,
            weapon: String(msg.weapon || '').slice(0, 24),
            ox: num(msg.ox, -WORLD_LIMIT, WORLD_LIMIT, player.x),
            oy: num(msg.oy, -100, 2000, player.y),
            oz: num(msg.oz, -WORLD_LIMIT, WORLD_LIMIT, player.z),
            dx: num(msg.dx, -1, 1, 0),
            dy: num(msg.dy, -1, 1, 0),
            dz: num(msg.dz, -1, 1, 0)
          }, playerId);
        } else if (msg.type === 'shoot') {
          if (msg.targetId && msg.targetId !== playerId && players.has(msg.targetId)) {
            sendHitNotification(msg.targetId, player.name, String(msg.weapon || '').slice(0, 24), num(msg.damage, 0, 100, 15));
          }
        } else if (msg.type === 'event') {
          if (msg.kind === 'explosion' || msg.kind === 'lightning') {
            broadcast({
              type: 'event',
              kind: msg.kind,
              id: playerId,
              x: num(msg.x, -WORLD_LIMIT, WORLD_LIMIT, 0),
              y: num(msg.y, -100, 2000, 0),
              z: num(msg.z, -WORLD_LIMIT, WORLD_LIMIT, 0),
              seed: Math.floor(num(msg.seed, 0, 2 ** 31, 1))
            }, playerId);
          }
        } else if (msg.type === 'died') {
          broadcast({ type: 'kill', victim: player.name, killer: msg.killer ? cleanName(msg.killer) : null });
        } else if (msg.type === 'ragdoll') {
          player.ragdoll = !!msg.ragdoll;
          dirty = true;
        } else if (msg.type === 'vats') {
          if (msg.targetId && players.has(msg.targetId)) {
            const event = {
              type: 'vats',
              shooterId: playerId,
              shooterName: player.name,
              targetId: msg.targetId,
              part: msg.part,
              shots: msg.shots,
              weapon: msg.weapon,
              success: msg.success
            };
            if (msg.success) sendHitNotification(msg.targetId, player.name, msg.weapon, 15);
            broadcast(event);
          }
        }
      } catch (e) {
        console.error('WebSocket message error:', e);
      }
    });

    ws.on('close', () => {
      log(`Player disconnected: ${playerId}`);
      const gone = players.get(playerId);
      if (gone) {
        ejectRidersOf(gone, 'driver left');
      }
      players.delete(playerId);
      sockets.delete(playerId);
      recomputeOwners();
      broadcastPlayerList();
    });
  });

  wss.getPlayers = () => players;
  wss.getOwners = () => owners;
  // ---- The admin console (adminConsole.js) ----
  wss.getWeather = () => weather;
  wss.setWeather = (w) => {
    weatherHeldUntil = Date.now() + WEATHER_HOLD_MS;   // (the forecast takes over again after)
    weather = w && w.kind !== 'clear' ? w : null;
    broadcast(Object.assign({ type: 'weather' }, w || { kind: 'clear', intensity: 0 }));
  };
  /** A message to the listed players (null: everyone); chat lines from the console go into the history too. */
  wss.adminSend = (message, ids = null) => {
    if (message.type === 'chat') { chatLog.push(message); if (chatLog.length > CHAT_HISTORY) chatLog.shift(); }
    if (!ids) broadcast(message);
    else for (const id of ids) send(sockets.get(id), message);
  };
  wss.kick = (id) => { const ws = sockets.get(id); if (ws) { send(ws, { type: 'chat', id: 'admin', name: 'Admin', text: 'You were kicked' }); ws.close(); } };
  return wss;
}

module.exports = { attachMultiplayer, MAX_PLAYERS, CAR_SEATS, cleanName, cleanText };
