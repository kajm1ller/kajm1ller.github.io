/**
 * pageFetch.js
 *
 * Fetches a page, style sheet or picture of the real web for Pocket, the small browser on the game's computers
 * (js/game/computers/pocket.js): a page can't fetch other sites itself. POST /api/page { url, from (the page it's part of),
 * post (a form's fields) } -> its bytes, with its type and address in X-Page-Type and X-Page-Url.
 *
 * Only for whoever plays on this machine (webBrowser.js `allowed`): for anyone else it would be a way to browse as this
 * machine, and into its network. A page of the web can't have things fetched from that network either. No cookies.
 */
const dns = require('dns');
const net = require('net');
const http = require('http');
const https = require('https');
const zlib = require('zlib');
const { allowed, webUrl } = require('./webBrowser');

const MOST = 12e6, WAIT = 15e3, HOPS = 6;
const HOME = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]]) HOME.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) HOME.addSubnet(a, n, 'ipv6');
/** Is this address on this machine or its own network? */
function atHome(ip) {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (v4) ip = v4[1]; else if (/^(::ffff:|64:ff9b:|2002:)/i.test(ip)) return true;
  const f = net.isIP(ip);
  return !f || HOME.check(ip, f === 6 ? 'ipv6' : 'ipv4');
}
/** dns.lookup that won't give out addresses at home. */
function lookupAway(host, opts, done) {
  dns.lookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return done(err);
    if (!list.length || list.some((a) => atHome(a.address))) return done(new Error('That address is on this computer\'s own network'));
    return opts.all ? done(null, list) : done(null, list[0].address, list[0].family);
  });
}

function get(url, { home, post, hops = 0 }) {
  return new Promise((ok, no) => {
    const u = new URL(url), host = u.hostname.replace(/^\[|\]$/g, '');
    if (!home && net.isIP(host) && atHome(host)) { no(new Error('That address is on this computer\'s own network')); return; }
    const headers = { 'User-Agent': 'Pocket/1.0 (a small web browser in a game)', Accept: 'text/html,text/css,image/*;q=0.9,*/*;q=0.5', 'Accept-Language': 'en-US,en;q=0.8', 'Accept-Encoding': 'gzip, deflate, br' };
    if (post !== null) { headers['Content-Type'] = 'application/x-www-form-urlencoded'; headers['Content-Length'] = Buffer.byteLength(post); }
    const req = (u.protocol === 'https:' ? https : http).request(u, { method: post !== null ? 'POST' : 'GET', headers, lookup: home ? undefined : lookupAway, timeout: WAIT }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        const to = webUrl(new URL(res.headers.location, u).href);
        if (!to || hops >= HOPS) { no(new Error('It only sends you somewhere else')); return; }
        // (typing localhost is fine; being sent there by a site isn't)
        get(to, { home: home && new URL(to).hostname === u.hostname, post: /30[78]/.test(res.statusCode) ? post : null, hops: hops + 1 }).then(ok, no);
        return;
      }
      const enc = String(res.headers['content-encoding'] || '').toLowerCase(), un = enc === 'gzip' || enc === 'x-gzip' ? zlib.createGunzip() : enc === 'br' ? zlib.createBrotliDecompress() : enc === 'deflate' ? zlib.createInflate() : null;
      const out = un ? res.pipe(un) : res, bits = [];
      let n = 0;
      const end = (e) => { req.destroy(); if (un) un.destroy(); no(e); };
      out.on('data', (b) => { n += b.length; if (n > MOST) end(new Error('It is too big')); else bits.push(b); });
      out.on('end', () => { clearTimeout(late); ok({ url: u.href, type: String(res.headers['content-type'] || ''), body: Buffer.concat(bits) }); });
      out.on('error', end); res.on('error', end);
    });
    const late = setTimeout(() => { req.destroy(); no(new Error('It took too long to answer')); }, WAIT * 2);
    req.on('timeout', () => { req.destroy(); no(new Error('It took too long to answer')); });
    req.on('error', (e) => { clearTimeout(late); no(e.code === 'ENOTFOUND' ? new Error(`There is no ${host}`) : e); });
    req.end(post !== null ? post : undefined);
  });
}

function attachPageFetch(app) {
  app.post('/api/page', async (req, res) => {
    if (process.env.WEB_BROWSER === '0' || !allowed(req)) return res.status(403).json({ error: 'Only for the player at this machine' });
    const b = req.body || {}, url = webUrl(b.url), from = b.from ? webUrl(b.from) : null;
    if (!url) return res.status(400).json({ error: 'That is not an address on the web.' });
    // what a page of the web is made of can't be on this network, unless the page itself is there too
    const home = !b.from || (!!from && new URL(from).hostname === new URL(url).hostname);
    try {
      const r = await get(url, { home, post: typeof b.post === 'string' ? b.post.slice(0, 1e5) : null });
      // (never as what it is: it must not be taken for a page of this server's)
      res.set({ 'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'X-Page-Type': r.type.replace(/[^\x20-\x7e]/g, '').slice(0, 200), 'X-Page-Url': encodeURIComponent(r.url) });
      return res.send(r.body);
    } catch (e) { return res.status(502).json({ error: `${e.message}.` }); }
  });
}
module.exports = { attachPageFetch, atHome };
