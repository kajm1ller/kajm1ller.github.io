import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { weatherMix, tornadoAt, TORNADO, WEATHER_KINDS as CLIENT_KINDS } from '../../js/game/weather.js';

const require = createRequire(import.meta.url);
const { createAdmin, WEATHER_KINDS, TORNADO_SPEED } = require('../../adminConsole.js');

function fakeWss() {
  const players = new Map([
    ['a1', { id: 'a1', name: 'Kaj', x: 100, z: -50, region: 'downtown', state: 'foot', hp: 100 }],
    ['b2', { id: 'b2', name: 'Imogen', x: 0, z: 0, region: 'suburb', state: 'car', hp: 80 }]
  ]);
  const sent = [], kicked = [];
  let weather = null;
  return {
    sent, kicked,
    getPlayers: () => players,
    getWeather: () => weather,
    setWeather: (w) => { weather = w; sent.push({ weather: w }); },
    adminSend: (m, ids) => sent.push({ m, ids }),
    kick: (id) => kicked.push(id)
  };
}

const session = { follow() {}, unfollow() {}, close() {} };

test('spawn / clear go to the named player or everyone', () => {
  const wss = fakeWss(), run = createAdmin(wss);
  assert.match(run('spawn car 3 kaj', session), /3 car for Kaj/);
  assert.deepEqual(wss.sent.at(-1), { m: { type: 'admin', cmd: 'spawn', what: 'car', n: 3 }, ids: ['a1'] });
  run('spawn peds 99', session);
  assert.deepEqual(wss.sent.at(-1), { m: { type: 'admin', cmd: 'spawn', what: 'peds', n: 10 }, ids: null });
  assert.match(run('spawn unicorn', session), /^spawn:/);
  assert.match(run('clear bodies nobody', session), /no player/);
  run('clear cars', session);
  assert.deepEqual(wss.sent.at(-1).m, { type: 'admin', cmd: 'clear', what: 'cars' });
});

test('weather sets the kind and intensity; a tornado heads for its player', () => {
  const wss = fakeWss(), run = createAdmin(wss);
  run('weather rain 0.4', session);
  assert.equal(wss.getWeather().kind, 'rain');
  assert.equal(wss.getWeather().intensity, 0.4);
  run('weather tornado imogen', session);
  const w = wss.getWeather();
  assert.equal(w.kind, 'tornado');
  assert.equal(w.tornado.tx, 0);
  assert.equal(w.tornado.tz, 0);
  assert.match(run('weather hail', session), /^weather:/);
  run('clear weather', session);
  assert.equal(wss.getWeather().kind, 'clear');
});

test('players, kick, say and unknown commands', () => {
  const wss = fakeWss(), run = createAdmin(wss);
  assert.match(run('players', session), /a1\s+Kaj/);
  assert.match(run('kick imo', session), /kicked Imogen/);
  assert.deepEqual(wss.kicked, ['b2']);
  run('say hello there', session);
  assert.equal(wss.sent.at(-1).m.text, 'hello there');
  assert.match(run('dance', session), /unknown command/);
  assert.equal(run('   ', session), '');
});

test('the server and the game agree on the weather kinds and the tornado speed', () => {
  assert.deepEqual([...WEATHER_KINDS].sort(), [...CLIENT_KINDS].sort());
  assert.equal(TORNADO_SPEED, TORNADO.SPEED);
});

test('weatherMix blends from clear; tornadoAt runs from origin through the target and fades', () => {
  assert.equal(weatherMix('thunderstorm', 0).rain, 0);
  assert.equal(weatherMix('thunderstorm', 1).rain, 1);
  assert.ok(Math.abs(weatherMix('blizzard', 0.5).snow - 0.5) < 1e-9);
  const T = { ox: 0, oz: 0, tx: 320, tz: 0, dur: 71 };
  assert.equal(tornadoAt(T, 1, 0).fade, 0);
  assert.equal(tornadoAt(T, 1, 30).fade, 1);
  assert.equal(tornadoAt(T, 1, 80).fade, 0);
  const mid = tornadoAt(T, 1, 320 / TORNADO.SPEED);
  assert.ok(Math.abs(mid.x - 320) < 1 && Math.abs(mid.z) < 40);   // along the line, weaving within ~40 m of it
});
