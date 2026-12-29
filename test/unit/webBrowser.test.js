import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { whereTo } from '../../js/game/computers/web.js';
const { allowed, webUrl, cleanFile } = createRequire(import.meta.url)('../../webBrowser.js');

test('address bar: the game\'s own computers, the web, or a search', () => {
    const lab = (h) => ['www', 'red-01'].includes(h);
    const at = (s) => { const r = whereTo(s, lab); return `${r.kind} ${r.at}`; };
    assert.equal(at(''), 'start start');
    assert.equal(at('www'), 'lab www');
    assert.equal(at('http://red-01/a.html'), 'lab red-01/a.html');
    assert.equal(at('wikipedia.org/wiki/Ohio'), 'web https://wikipedia.org/wiki/Ohio');
    assert.equal(at('www.youtube.com'), 'web https://www.youtube.com');
    assert.equal(at('localhost:3000/index.html'), 'web http://localhost:3000/index.html');
    assert.equal(at('https://a.b/c?d#e'), 'web https://a.b/c?d#e');
    assert.equal(at('what is 1.5 x 2'), 'web https://duckduckgo.com/?q=what%20is%201.5%20x%202');
    assert.equal(at('file:///C:/x').startsWith('web https://duckduckgo.com/'), true);
});

test('only the player at this machine, from this server\'s own page, gets a browser', () => {
    const ask = (ip, headers) => allowed({ socket: { remoteAddress: ip }, headers });
    const ok = { host: 'localhost:3000', origin: 'http://localhost:3000' };
    assert.equal(ask('127.0.0.1', ok), true);
    assert.equal(ask('::ffff:127.0.0.1', ok), true);
    assert.equal(ask('192.168.8.20', ok), false, 'someone else on the network');
    assert.equal(ask('127.0.0.1', { ...ok, origin: 'https://evil.com' }), false, 'another site open in the player\'s browser');
    assert.equal(ask('127.0.0.1', { host: 'localhost:3000' }), false, 'no origin');
    assert.equal(ask('127.0.0.1', { host: 'evil.com:3000', origin: 'http://evil.com:3000' }), false, 'a name pointed at this machine');
    assert.equal(ask('127.0.0.1', { ...ok, 'x-forwarded-for': '8.8.8.8' }), false, 'through a proxy');
});

test('addresses and download names', () => {
    assert.equal(webUrl('file:///C:/Windows/win.ini'), null);
    assert.equal(webUrl('chrome://settings'), null);
    assert.equal(webUrl('javascript:alert(1)'), null);
    assert.equal(webUrl('https://example.com'), 'https://example.com/');
    assert.equal(cleanFile('..\\..\\x/y.exe'), '_.._x_y.exe');
    assert.equal(cleanFile('...'), 'download');
});
