const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');
const express = require('express');
const googleTTS = require('google-tts-api');

const app = express();

const CERT_DIR = process.env.SSL_CERT_DIR || '/etc/letsencrypt/live/kaj.services';
const SSL_KEY_PATH = process.env.SSL_KEY_PATH || path.join(CERT_DIR, 'privkey.pem');
const SSL_CERT_PATH = process.env.SSL_CERT_PATH || path.join(CERT_DIR, 'fullchain.pem');
const hasTlsCerts = fs.existsSync(SSL_KEY_PATH) && fs.existsSync(SSL_CERT_PATH);
const isLocalDevelopment = !hasTlsCerts;
// sounds, pictures and video are kept a day: with max-age=0 every new <audio> of a sound asked the server first, a
// round trip before it could play (over the internet, sounds came late)
const MEDIA_EXT = /^\.(mp3|ogg|wav|m4a|mp4|webm|png|jpe?g|gif|webp|svg|ico|ktx2)$/i;
const staticOptions = isLocalDevelopment
  ? {
      // (ETags and dates on: with no-cache the browser asks and gets a 304, where without them it downloaded
      // every texture, sound and script again on every load)
      setHeaders(res, filePath) {
        const ext = path.extname(filePath);
        if (ext === '.html') {
          res.set('Cache-Control', 'no-cache');
        } else if (ext === '.js' || ext === '.mjs' || ext === '.json' || ext === '.bin') {
          // the game's modules and data change together: a stale cached worker (mapPartWorker.js) next to a new
          // game.html put the map on flat ground and everything else on the terrain
          res.set('Cache-Control', 'no-cache');
        } else if (MEDIA_EXT.test(ext)) {
          res.set('Cache-Control', 'public, max-age=86400');
        }
      }
    }
  : {
      // (live too: the modules and data change together, so a phone keeping an old terrain.js / worker next to a new
      // game.html can't start; no-cache still lets the browser keep them, it just checks they're current first)
      setHeaders(res, filePath) {
        if (/\.(html|js|mjs|json|bin)$/.test(filePath)) res.set('Cache-Control', 'no-cache');
        else if (MEDIA_EXT.test(path.extname(filePath))) res.set('Cache-Control', 'public, max-age=86400');
      }
    };

app.use(express.json());

// The map is ~1 GB of OBJ text. Serve it gzipped (compressed once, kept in .cache/) and let the browser
// keep it, so a first load downloads a fraction of it and a reload (e.g. applying graphics) downloads none.
const zlib = require('zlib');
const MAP_DIR = path.join(__dirname, 'mapfinal');
// Toledo (tools/toledo/buildToledoParts.mjs) is a second set of parts, streamed in by js/game/mapStream.js
const TOLEDO_DIR = path.join(__dirname, 'mapohio');
const MAP_SETS = {
  mapfinal: { dir: MAP_DIR, gz: path.join(__dirname, '.cache', 'mapfinal-gz') },
  mapohio: { dir: TOLEDO_DIR, gz: path.join(__dirname, '.cache', 'mapohio-gz') },
};
const gzJobs = new Map();
function gzipped(name, set = 'mapfinal') {
  const src = path.join(MAP_SETS[set].dir, name);
  const dst = path.join(MAP_SETS[set].gz, name + '.gz');
  const jobKey = set + '|' + name;
  let job = gzJobs.get(jobKey);
  if (!job) {
    job = (async () => {
      try {
        const [s, d] = [fs.statSync(src), fs.existsSync(dst) ? fs.statSync(dst) : null];
        if (d && d.mtimeMs >= s.mtimeMs) return dst;
      } catch (e) { return null; }
      fs.mkdirSync(MAP_SETS[set].gz, { recursive: true });
      const tmp = dst + '.' + process.pid + '.tmp';
      await require('stream/promises').pipeline(fs.createReadStream(src), zlib.createGzip({ level: 5 }), fs.createWriteStream(tmp));
      fs.renameSync(tmp, dst);
      return dst;
    })().catch(() => null);
    gzJobs.set(jobKey, job);
    job.then(() => gzJobs.delete(jobKey));
  }
  return job;
}
app.get(/^\/(mapfinal|mapohio)\/([\w.-]+\.obj)$/, async (req, res, next) => {
  if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return next();
  const file = await gzipped(req.params[1], req.params[0]);
  if (!file) return next();
  res.set({ 'Content-Type': 'text/plain; charset=utf-8', 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Cache-Control': 'public, max-age=86400' });
  res.sendFile(file, { dotfiles: 'allow' }, (err) => { if (err && !res.headersSent) next(); });   // (.cache/ is a dot-folder: sendFile refuses those by default)
});
// ...and baked: each part parsed once into the arrays the game builds the map from (js/game/mapPartParse.js), kept in
// .cache/mapfinal-bin (gzipped: under half the download of the gzipped text), so a load reads them instead of
// parsing the text. Rebuilt when the OBJ is newer (the map editor rewrites parts); served with revalidation so a
// rebuilt part is never stale in the browser.
const BIN_DIR = path.join(__dirname, '.cache', 'mapfinal-bin2');   // (v2: parts draped over the real ground, js/game/terrain.js)
const TOLEDO_BIN_DIR = path.join(__dirname, '.cache', 'mapohio-bin');
const TERRAIN_FILE = path.join(__dirname, 'js', 'game', 'data', 'terrain.bin');
const PARSER_MTIME = fs.statSync(path.join(__dirname, 'js', 'game', 'mapPartParse.js')).mtimeMs;
const bakeTerrains = new Map();   // the terrain the parts are baked over (loaded with the parser), per ground grid
const binJobs = new Map();
let mapPartParse = null;
// pl: null (the 16 / 64 m ground grid) or [fine, coarse] (phones ask for 32-128: terrain.js plSteps), baked apart
function baked(name, pl = null, set = 'mapfinal') {
  const src = path.join(MAP_SETS[set].dir, name.replace(/\.bin$/, '.obj'));
  const base = set === 'mapohio' ? TOLEDO_BIN_DIR : BIN_DIR;
  const dir = pl ? base + '-pl' + pl.join('-') : base;
  const dst = path.join(dir, name + '.gz');
  const jobKey = dir + '|' + name;
  let job = binJobs.get(jobKey);
  if (!job) {
    job = (async () => {
      const s = fs.statSync(src);
      const tMtime = fs.existsSync(TERRAIN_FILE) ? fs.statSync(TERRAIN_FILE).mtimeMs : 0;
      // (and rebaked when the parser changes: what it keeps or drops is in the bake)
      if (fs.existsSync(dst) && fs.statSync(dst).mtimeMs >= Math.max(s.mtimeMs, tMtime, PARSER_MTIME)) return dst;
      mapPartParse = mapPartParse || await import('./js/game/mapPartParse.js');
      const tKey = pl ? pl.join('-') : '';
      if (!bakeTerrains.has(tKey)) {
        let t = false;
        try { const { Terrain } = await import('./js/game/terrain.js'); t = Terrain.decode(fs.readFileSync(TERRAIN_FILE), { pl }); } catch (e) { t = false; }
        // the rest of Ohio's ground (tools/buildOhioTerrain.mjs), read from disk as parts out there are baked
        if (t) {
          try {
            const dir = path.join(__dirname, 'terrain', 'ohio');
            const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
            t.attachTiles(index, (k) => { try { return fs.readFileSync(path.join(dir, k + '.bin')); } catch (e) { return null; } });
          } catch (e) { /* no tiles: the base only */ }
        }
        bakeTerrains.set(tKey, t);
      }
      const bakeTerrain = bakeTerrains.get(tKey);
      const { parseMapPart, encodeMapPart, MAP_PART_DEFAULTS: D } = mapPartParse;
      const index = set === 'mapfinal' ? parseInt(name.slice(4, 8), 10) : -1;   // (Toledo has no terrain parts)
      const opts = { isTerrain: index >= D.terrainFirst && index <= D.terrainLast, terrain: bakeTerrain || null };
      const bytes = encodeMapPart(parseMapPart(await fs.promises.readFile(src, 'utf8'), opts), opts);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = dst + '.' + process.pid + '.tmp';
      await fs.promises.writeFile(tmp, await require('util').promisify(zlib.gzip)(bytes, { level: 5 }));
      fs.renameSync(tmp, dst);
      return dst;
    })().catch((e) => { if (e.code !== 'ENOENT') console.warn('[Map] could not bake', name, e.message); return null; });
    binJobs.set(jobKey, job);
    job.then(() => binJobs.delete(jobKey));
  }
  return job;
}
app.get(/^\/(mapfinal\/part\d{4}|mapohio\/c_-?\d+_-?\d+_[a-z]+\d+_\d+)\.bin$/, async (req, res) => {
  const m = /^(16|32|64)-(64|128|256)$/.exec(String(req.query.pl || ''));
  const [set, base] = req.params[0].split('/');
  const file = await baked(base + '.bin', m ? [parseInt(m[1], 10), parseInt(m[2], 10)] : null, set);
  if (!file) return res.sendStatus(404);
  res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding' });
  if (!/gzip/.test(req.headers['accept-encoding'] || '')) {
    try { return res.send(zlib.gunzipSync(fs.readFileSync(file))); } catch (e) { return res.sendStatus(404); }
  }
  res.set('Content-Encoding', 'gzip');
  res.sendFile(file, { dotfiles: 'allow' }, (err) => { if (err && !res.headersSent) res.sendStatus(404); });
});
app.use('/mapfinal', (req, res, next) => { res.set('Cache-Control', 'public, max-age=86400'); next(); });
app.use('/mapohio', (req, res, next) => { if (!/\.json$/.test(req.path)) res.set('Cache-Control', 'public, max-age=86400'); next(); });

// Map editor (game.html?mapedit=1): rewrites the OBJ parts in mapfinal/. Only from this machine; the first
// edit of a part keeps the original in mapedit-backup/.
app.post('/api/mapedit', express.json({ limit: '20mb' }), async (req, res) => {
  const ip = req.socket.remoteAddress || '';
  if (!/^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(ip)) return res.status(403).json({ error: 'local only' });
  try {
    const { applyMapEdits, applyEntityEdits } = await import('./js/game/mapEditCore.js');
    const byPart = new Map();
    for (const op of req.body.ops || []) {
      if (!/^part\d{4}\.obj$/.test(op.part)) throw new Error('bad part ' + op.part);
      if (!byPart.has(op.part)) byPart.set(op.part, []);
      byPart.get(op.part).push(op);
    }
    // Compute everything first so a bad op leaves the map untouched
    const results = [];
    for (const [part, ops] of byPart) {
      const file = path.join(MAP_DIR, part);
      const before = fs.readFileSync(file, 'utf8');
      results.push({ part, file, before, after: applyMapEdits(before, ops) });
    }
    // Entities kept in data files (gas stations, street signs, moved road signs)
    const DATA_DIR = path.join(__dirname, 'js', 'game', 'data');
    const byFile = new Map();
    for (const op of req.body.entityOps || []) {
      if (!['gasStations', 'streetSigns', 'roadSignEdits'].includes(op.file)) throw new Error('bad file ' + op.file);
      if (!byFile.has(op.file)) byFile.set(op.file, []);
      byFile.get(op.file).push(op);
    }
    for (const [name, ops] of byFile) {
      const file = path.join(DATA_DIR, name + '.json');
      const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '{}';
      const after = JSON.stringify(applyEntityEdits(name, JSON.parse(before), ops), null, name === 'gasStations' ? 1 : name === 'roadSignEdits' ? 1 : 0);
      results.push({ part: name + '.json', file, before, after });
    }
    const backupDir = path.join(__dirname, 'mapedit-backup');
    fs.mkdirSync(backupDir, { recursive: true });
    for (const r of results) {
      const bak = path.join(backupDir, r.part);
      if (!fs.existsSync(bak)) fs.writeFileSync(bak, r.before);
      const tmp = r.file + '.tmp';
      fs.writeFileSync(tmp, r.after);
      fs.renameSync(tmp, r.file);
    }
    res.json({ ok: true, parts: results.map((r) => r.part).filter((p) => p.endsWith('.obj')) });
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

// Over the internet the download is what hurts: the game's scripts and data (~25 MB) went out uncompressed, the map's
// textures (~220 MB of 2048 px JPEG / PNG) at full size, and locally nothing had an ETag or date, so every load
// downloaded all of it again. Text gets gzipped once (kept in memory per file version), every response gets
// validators (no-cache then means a cheap 304, not a fresh download), and textures go out as the WebP copies
// tools/buildWebTextures.py bakes into .cache/webtex (a fifth of the size, same pixels size) when there are any.
const ROOT = __dirname;
const WEBTEX_DIR = path.join(ROOT, '.cache', 'webtex');
const GZ_TYPES = /\.(js|mjs|json|html|css|svg|mtl|txt|bin|wasm|webmanifest)$/i;
const gzCache = new Map();   // path -> { key, buf } | { key, job }
let gzBytes = 0;
function etagOf(st) { return 'W/"' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"'; }
function gzOf(file, st) {
  const key = st.size + ':' + st.mtimeMs;
  const c = gzCache.get(file);
  if (c && c.key === key) return c.buf ? Promise.resolve(c.buf) : c.job;
  if (c && c.buf) gzBytes -= c.buf.length;
  const job = fs.promises.readFile(file)
    .then((raw) => require('util').promisify(zlib.gzip)(raw, { level: 6 }))
    .then((buf) => {
      const cur = gzCache.get(file);
      if (cur && cur.job === job) {
        if (gzBytes + buf.length < 400e6) { gzCache.set(file, { key, buf }); gzBytes += buf.length; }
        else gzCache.delete(file);
      }
      return buf;
    }, (e) => { gzCache.delete(file); throw e; });
  gzCache.set(file, { key, job });
  return job;
}
function localPath(req) {
  let rel;
  try { rel = decodeURIComponent(req.path); } catch (e) { return null; }
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT + path.sep) || /[\/]\./.test(rel)) return null;   // (nothing outside the repo or in dot-folders)
  return file;
}
app.use(async (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const file = localPath(req);
  if (!file) return next();
  const ext = path.extname(file).toLowerCase();
  // the map's textures: the baked WebP copy, when there is a current one and the browser takes WebP
  if ((ext === '.jpg' || ext === '.jpeg' || ext === '.png') && /image\/webp|\*\/\*/.test(req.headers.accept || '')) {
    const webp = path.join(WEBTEX_DIR, path.relative(ROOT, file) + '.webp');
    try {
      const [s, w] = await Promise.all([fs.promises.stat(file), fs.promises.stat(webp)]);
      if (w.mtimeMs >= s.mtimeMs) {
        res.set({ 'Content-Type': 'image/webp', Vary: 'Accept', 'Cache-Control': 'public, max-age=86400', ETag: etagOf(w), 'Last-Modified': w.mtime.toUTCString() });
        if (req.fresh) return res.status(304).end();
        return res.sendFile(webp, { dotfiles: 'allow', etag: false, lastModified: false, cacheControl: false });
      }
    } catch (e) { /* no copy: the original below */ }
    return next();
  }
  if (!GZ_TYPES.test(ext) || !/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return next();
  let st;
  try { st = await fs.promises.stat(file); } catch (e) { return next(); }
  if (!st.isFile() || st.size < 1024 || st.size > 64e6) return next();
  if (!res.get('Cache-Control')) res.set('Cache-Control', 'no-cache');   // (text: always checked, a 304 when it hasn't changed)
  res.set({ ETag: etagOf(st), 'Last-Modified': st.mtime.toUTCString(), Vary: 'Accept-Encoding' });
  res.type(ext);
  if (req.fresh) return res.status(304).end();
  try {
    const buf = await gzOf(file, st);
    res.set({ 'Content-Encoding': 'gzip', 'Content-Length': buf.length });
    return req.method === 'HEAD' ? res.end() : res.end(buf);
  } catch (e) { return next(); }
});

// Pages of the real web for Pocket, the small browser on the game's computers; this machine's player only
require('./pageFetch').attachPageFetch(app);

app.use(express.static(path.join(__dirname), staticOptions));

app.get('/api/bedroom-voice', async (req, res) => {
  const text = String(req.query.text || '').trim().slice(0, 200);

  if (!text) {
    return res.status(400).json({ error: 'Text required' });
  }

  try {
    const audioUrl = googleTTS.getAudioUrl(text, {
      lang: 'en',
      slow: false,
      host: 'https://translate.google.com'
    });

    const audioResponse = await fetch(audioUrl);

    if (!audioResponse.ok) {
      return res.status(502).json({ error: 'Failed to generate speech' });
    }

    const audioBuffer = Buffer.from(await audioResponse.arrayBuffer());
    res.setHeader('Content-Type', audioResponse.headers.get('content-type') || 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-store');
    res.send(audioBuffer);
  } catch (error) {
    console.error('Bedroom voice error:', error);
    res.status(500).json({ error: 'Failed to speak' });
  }
});

// The phone Camera app's videos (game.html VLOG): saved into recordings/ beside the game. Only from this machine (a public
// server isn't a dumping ground for every visitor's videos): anyone else's browser downloads them instead.
const RECORDINGS_DIR = path.join(__dirname, 'recordings');
// Kaj's own voice for his vlogs (game.html VLOG, vlogRecorder.js VlogVoice): a man's. Google's voices are all women's, so
// on Windows it's the system's male voice (Microsoft David), through one PowerShell kept running (a new one per line took
// a second). The line goes in as JSON data, never as part of a command. Anywhere else: 501, and the game uses Google's.
const VLOG_VOICE = { proc: null, ready: false, pending: new Map(), id: 0, cache: new Map(), failed: process.platform !== 'win32' };
function vlogVoiceProc() {
  if (VLOG_VOICE.failed) return null;
  if (VLOG_VOICE.proc) return VLOG_VOICE.proc;
  const script = [
    'Add-Type -AssemblyName System.Speech',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
    "$v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Gender -eq 'Male' -and $_.VoiceInfo.Culture.Name -like 'en*' } | Select-Object -First 1",
    'if (-not $v) { [Console]::Out.WriteLine("NOVOICE"); exit }',
    '$s.SelectVoice($v.VoiceInfo.Name)',
    '$s.Rate = 1',
    '[Console]::Out.WriteLine("READY")',
    'while ($true) {',
    '  $line = [Console]::In.ReadLine(); if ($null -eq $line) { break }',
    '  try { $j = $line | ConvertFrom-Json; $t = [System.Security.SecurityElement]::Escape([string]$j.text)',
    '    $x = "<speak version=\'1.0\' xmlns=\'http://www.w3.org/2001/10/synthesis\' xml:lang=\'en-US\'><prosody pitch=\'" + [int]$j.pitch + "%\' rate=\'" + [double]$j.rate + "\'>" + $t + "</prosody></speak>"',
    '    $s.SetOutputToWaveFile($j.file); $s.SpeakSsml($x); $s.SetOutputToNull(); [Console]::Out.WriteLine("OK " + $j.id) }',
    '  catch { $s.SetOutputToNull(); [Console]::Out.WriteLine("ERR " + $j.id) }',
    '}'
  ].join('\n');
  let p;
  // (the script as an encoded command, so stdin carries only the lines to say)
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  try { p = require('child_process').spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); }
  catch (e) { VLOG_VOICE.failed = true; return null; }
  VLOG_VOICE.proc = p;
  let buf = '';
  p.stdout.on('data', (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (line === 'READY') { VLOG_VOICE.ready = true; continue; }
      if (line === 'NOVOICE') { VLOG_VOICE.failed = true; continue; }
      const m = /^(OK|ERR) (\d+)$/.exec(line);
      if (!m) continue;
      const job = VLOG_VOICE.pending.get(+m[2]);
      if (!job) continue;
      VLOG_VOICE.pending.delete(+m[2]);
      job(m[1] === 'OK');
    }
  });
  const dead = () => { VLOG_VOICE.proc = null; VLOG_VOICE.ready = false; for (const job of VLOG_VOICE.pending.values()) job(false); VLOG_VOICE.pending.clear(); };
  p.on('exit', dead);
  p.on('error', () => { VLOG_VOICE.failed = true; dead(); });
  p.stdin.on('error', () => {});
  return p;
}
function vlogSpeak(text, pitch = 0, rate = 1) {
  return new Promise((resolve) => {
    const p = vlogVoiceProc();
    if (!p) return resolve(null);
    const id = ++VLOG_VOICE.id;
    const file = path.join(require('os').tmpdir(), `kajsim-vlog-${process.pid}-${id}.wav`);
    const timer = setTimeout(() => { VLOG_VOICE.pending.delete(id); resolve(null); }, 15000);
    VLOG_VOICE.pending.set(id, (ok) => {
      clearTimeout(timer);
      if (!ok) return resolve(null);
      fs.readFile(file, (err, data) => { fs.unlink(file, () => {}); resolve(err ? null : data); });
    });
    p.stdin.write(JSON.stringify({ id, file, text, pitch, rate }) + '\r\n');
  });
}
app.get('/api/vlog-voice', async (req, res) => {
  const text = String(req.query.text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300);
  if (!text) return res.status(400).json({ error: 'Text required' });
  if (VLOG_VOICE.failed) return res.status(501).json({ error: 'No male voice here' });
  // pitch: -40..40 (% from the voice's own), rate: 0.7..1.6 (its pace): who's speaking, without slowing anyone down
  const pitch = Math.max(-40, Math.min(40, Math.round(+req.query.pitch || 0)));
  const rate = Math.max(0.7, Math.min(1.6, Math.round((+req.query.rate || 1.1) * 100) / 100));
  const key = `${pitch}|${rate}|${text}`;
  let audio = VLOG_VOICE.cache.get(key);
  if (!audio) {
    audio = await vlogSpeak(text, pitch, rate);
    if (!audio) return res.status(VLOG_VOICE.failed ? 501 : 502).json({ error: 'Could not speak' });
    VLOG_VOICE.cache.set(key, audio);
    if (VLOG_VOICE.cache.size > 300) VLOG_VOICE.cache.delete(VLOG_VOICE.cache.keys().next().value);
  }
  res.setHeader('Content-Type', 'audio/wav');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(audio);
});

app.post('/api/vlog-save', express.raw({ type: () => true, limit: '1gb' }), (req, res) => {
  const ip = String(req.socket.remoteAddress || '');
  if (!/^(::1$|127\.|::ffff:127\.)/.test(ip)) return res.status(403).json({ error: 'Only saved on the server machine' });
  if (!req.body || !req.body.length) return res.status(400).json({ error: 'Empty video' });
  const ext = /mp4/.test(String(req.headers['content-type'] || '')) ? 'mp4' : 'webm';
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  const name = `vlog-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${ext}`;
  fs.mkdir(RECORDINGS_DIR, { recursive: true }, (err) => {
    if (err) return res.status(500).json({ error: 'Could not make the folder' });
    fs.writeFile(path.join(RECORDINGS_DIR, name), req.body, (e2) => {
      if (e2) return res.status(500).json({ error: 'Could not save' });
      console.log(`[Vlog] saved recordings/${name} (${(req.body.length / 1048576).toFixed(1)} MB)`);
      res.json({ file: `recordings/${name}`, path: path.join(RECORDINGS_DIR, name), bytes: req.body.length });
    });
  });
});

// The car radio's real stations (js/game/radioTuner.js; list baked by tools/buildRadioStations.mjs): each station's live
// stream passed through from here, so it's same-origin and the tuner's Web Audio graph can take it (static, fading,
// crosstalk). The stream's ICY titles are taken out of it and kept: /api/radio-now says what each one is playing (RDS).
const RADIO_FILE = path.join(__dirname, 'js', 'game', 'data', 'radioStations.json');
const radio = { mtime: 0, byId: new Map(), now: new Map() };
function radioStation(id) {
  try {
    const st = fs.statSync(RADIO_FILE);
    if (st.mtimeMs !== radio.mtime) {
      radio.mtime = st.mtimeMs;
      radio.byId = new Map(JSON.parse(fs.readFileSync(RADIO_FILE, 'utf8')).stations.map((s) => [s.id, s]));
    }
  } catch (e) { return null; }
  return radio.byId.get(id) || null;
}
app.get('/api/radio/:id', async (req, res) => {
  const st = radioStation(String(req.params.id));
  if (!st) return res.status(404).json({ error: 'No such station' });
  const ac = new AbortController();
  req.on('close', () => ac.abort());
  let upstream;
  try {
    upstream = await fetch(st.stream, { headers: { 'User-Agent': 'Mozilla/5.0', 'Icy-MetaData': '1' }, signal: ac.signal, redirect: 'follow' });
  } catch (e) {
    return res.headersSent ? res.end() : res.status(502).json({ error: 'Station off the air' });
  }
  if (!upstream.ok || !upstream.body) return res.status(502).json({ error: 'Station off the air' });
  const type = upstream.headers.get('content-type') || 'audio/mpeg';
  const metaint = parseInt(upstream.headers.get('icy-metaint') || '0', 10) || 0;
  res.setHeader('Content-Type', /audio|ogg|aac/.test(type) ? type : 'audio/mpeg');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.flushHeaders();
  // ICY metadata: after every `metaint` bytes of audio, one length byte (x16) and that much "StreamTitle='...';"
  let left = metaint, metaLen = -1, meta = [];
  const strip = (chunk) => {
    if (!metaint) return chunk;
    const out = [];
    let i = 0;
    while (i < chunk.length) {
      if (metaLen < 0 && left > 0) {
        const n = Math.min(left, chunk.length - i);
        out.push(chunk.subarray(i, i + n));
        left -= n; i += n;
      } else if (metaLen < 0) {
        metaLen = chunk[i++] * 16; meta = [];
        if (!metaLen) { metaLen = -1; left = metaint; }
      } else {
        const n = Math.min(metaLen, chunk.length - i);
        meta.push(chunk.subarray(i, i + n));
        metaLen -= n; i += n;
        if (!metaLen) {
          const m = /StreamTitle='(.*?)';/s.exec(Buffer.concat(meta).toString('utf8'));
          if (m) {
            // iHeart's: `Artist - text="Title" song_spot="M" ...` (M: a song; T and the rest: talk, ads, traffic)
            let t = m[1].trim();
            const ih = /^(.*?)\s*-\s*text="([^"]*)"(?:.*?song_spot="(\w)")?/s.exec(t);
            if (ih) t = ih[3] && ih[3] !== 'M' ? '' : ih[1].trim() && ih[1].trim() !== ih[2].trim() ? `${ih[1].trim()} - ${ih[2].trim()}` : ih[2].trim();
            radio.now.set(st.id, { title: t.slice(0, 160), at: Date.now() });
          }
          metaLen = -1; left = metaint;
        }
      }
    }
    return out.length === 1 ? out[0] : Buffer.concat(out);
  };
  try {
    const reader = upstream.body.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done || res.destroyed) break;
      const audio = strip(Buffer.from(value));
      if (audio.length && !res.write(audio)) await new Promise((r) => res.once('drain', r));
    }
  } catch (e) { /* listener tuned away, or the station dropped */ }
  ac.abort();
  res.end();
});
app.get('/api/radio-now', (req, res) => {
  const out = {};
  for (const id of String(req.query.ids || '').split(',').slice(0, 8)) {
    const n = radio.now.get(id);
    if (n && Date.now() - n.at < 30 * 60 * 1000) out[id] = n.title;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json(out);
});

// Everyone's voices (js/game/tts.js): Kitten TTS and Kokoro made here, or baked ahead (tools/bakeVoices.mjs) (kokoroTts.js, in a worker thread), a WAV per line, kept.
// voice: one of /api/tts/voices; speed: 0.8..1.5 in steps of 0.05 (few steps: more lines found already made);
// p=1: someone talking to you (made before passing remarks). A line whose asker hung up before it was started is skipped.
const kokoro = require('./kokoroTts');
kokoro.start();
app.get('/api/tts/voices', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(kokoro.status());
});
app.get('/api/tts', async (req, res) => {
  const text = kokoro.normText(req.query.text);
  const voice = String(req.query.voice || '');
  const speed = kokoro.normSpeed(req.query.speed);
  if (!text || !/^[A-Za-z_]{2,16}$/.test(voice)) return res.status(400).json({ error: 'text and voice required' });
  const st = kokoro.status();
  if (st.failed) return res.status(501).json({ error: 'No speech model here' });
  let gone = false;
  res.on('close', () => { gone = true; });
  const clip = await kokoro.speak(text, voice, speed, { priority: req.query.p === '1', isGone: () => gone });
  if (gone) return;
  if (!clip) return res.status(503).json({ error: 'Not said' });
  res.setHeader('Content-Type', clip.type);
  res.setHeader('Cache-Control', 'public, max-age=604800');
  res.send(clip.data);
});

// People's lines in the game, for browsers with no voices of their own (js/game/npcVoice.js), kept a while so a line's only fetched once
const NPC_VOICE_LANGS = new Set(['en', 'en-GB', 'en-AU', 'en-IN', 'en-CA', 'en-ZA', 'zh-CN', 'zh-TW']);   // (zh-CN / zh-TW: Chinese Mode, two different voices)
const npcVoiceCache = new Map();
app.get('/api/npc-voice', async (req, res) => {
  const text = String(req.query.text || '').trim().slice(0, 200);
  const lang = NPC_VOICE_LANGS.has(req.query.lang) ? req.query.lang : 'en';
  if (!text) return res.status(400).json({ error: 'Text required' });
  const key = `${lang}:${text}`;
  try {
    let audio = npcVoiceCache.get(key);
    if (!audio) {
      const reply = await fetch(googleTTS.getAudioUrl(text, { lang, slow: false, host: 'https://translate.google.com' }));
      if (!reply.ok) return res.status(502).json({ error: 'Failed to generate speech' });
      audio = Buffer.from(await reply.arrayBuffer());
      npcVoiceCache.set(key, audio);
      if (npcVoiceCache.size > 500) npcVoiceCache.delete(npcVoiceCache.keys().next().value);
    }
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(audio);
  } catch (error) {
    console.error('NPC voice error:', error);
    res.status(500).json({ error: 'Failed to speak' });
  }
});

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number.parseInt(process.env.PORT, 10) || (hasTlsCerts ? 443 : 3000);
const PUBLIC_HOST = process.env.PUBLIC_HOST || (hasTlsCerts ? 'kaj.services' : 'localhost');
const PUBLIC_PORT = Number.parseInt(process.env.PUBLIC_PORT, 10) || PORT;
const PROTOCOL = hasTlsCerts ? 'https' : 'http';
const needsExplicitPort = !((PROTOCOL === 'http' && PUBLIC_PORT === 80) || (PROTOCOL === 'https' && PUBLIC_PORT === 443));
const PUBLIC_ORIGIN = process.env.PUBLIC_ORIGIN || `${PROTOCOL}://${PUBLIC_HOST}${needsExplicitPort ? `:${PUBLIC_PORT}` : ''}`;

// Spotify API Configuration
const SPOTIFY_CLIENT_ID = 'bfe4489b510f416da87c51d4661682ba'; // You'll need to add your client ID
const SPOTIFY_CLIENT_SECRET = '2f968d8555c6413293e8910ee73f0550';

const SPOTIFY_REDIRECT_URI = process.env.SPOTIFY_REDIRECT_URI || `${PUBLIC_ORIGIN}/api/spotify/callback`;

let spotifyAccessToken = null;
let spotifyRefreshToken = null;
let tokenExpiry = null;

// Store who added what to queue (in-memory, resets on server restart)
const queueAdditions = new Map();

// Spotify Auth - Step 1: Redirect to Spotify login
app.get('/api/spotify/login', (req, res) => {
  const scopes = [
    'user-read-playback-state',
    'user-read-currently-playing',
    'user-modify-playback-state'
  ].join(' ');
  
  const authUrl = `https://accounts.spotify.com/authorize?` +
    `response_type=code&client_id=${SPOTIFY_CLIENT_ID}` +
    `&scope=${encodeURIComponent(scopes)}` +
    `&redirect_uri=${encodeURIComponent(SPOTIFY_REDIRECT_URI)}`;
  
  res.redirect(authUrl);
});

// Spotify Auth - Step 2: Callback from Spotify
app.get('/api/spotify/callback', async (req, res) => {
  const code = req.query.code;
  
  if (!code) {
    return res.status(400).send('No code provided');
  }
  
  try {
    const tokenResponse = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': 'Basic ' + Buffer.from(SPOTIFY_CLIENT_ID + ':' + SPOTIFY_CLIENT_SECRET).toString('base64')
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code,
        redirect_uri: SPOTIFY_REDIRECT_URI
      })
    });
    
    const tokens = await tokenResponse.json();
    
    if (tokens.access_token) {
      spotifyAccessToken = tokens.access_token;
      spotifyRefreshToken = tokens.refresh_token;
      tokenExpiry = Date.now() + (tokens.expires_in * 1000);
      
      res.redirect('/music.html?auth=success');
    } else {
      res.status(400).send('Failed to get tokens: ' + JSON.stringify(tokens));
    }
  } catch (error) {
    console.error('Spotify callback error:', error);
    res.status(500).send('Authentication error');
  }
});

// Refresh the access token
async function refreshAccessToken() {
  if (!spotifyRefreshToken) return false;
  
  try {
    const response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': 'Basic ' + Buffer.from(SPOTIFY_CLIENT_ID + ':' + SPOTIFY_CLIENT_SECRET).toString('base64')
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: spotifyRefreshToken
      })
    });
    
    const tokens = await response.json();
    
    if (tokens.access_token) {
      spotifyAccessToken = tokens.access_token;
      tokenExpiry = Date.now() + (tokens.expires_in * 1000);
      return true;
    }
  } catch (error) {
    console.error('Token refresh error:', error);
  }
  return false;
}

// Middleware to ensure valid token
async function ensureToken(req, res, next) {
  if (!spotifyAccessToken) {
    return res.status(401).json({ error: 'Not authenticated', login_url: '/api/spotify/login' });
  }
  
  if (tokenExpiry && Date.now() >= tokenExpiry - 60000) {
    const refreshed = await refreshAccessToken();
    if (!refreshed) {
      return res.status(401).json({ error: 'Token expired', login_url: '/api/spotify/login' });
    }
  }
  
  next();
}

// Get currently playing track
app.get('/api/spotify/now-playing', ensureToken, async (req, res) => {
  try {
    const response = await fetch('https://api.spotify.com/v1/me/player/currently-playing', {
      headers: { 'Authorization': `Bearer ${spotifyAccessToken}` }
    });
    
    if (response.status === 204) {
      return res.json({ is_playing: false });
    }
    
    const data = await response.json();
    res.json(data);
  } catch (error) {
    console.error('Now playing error:', error);
    res.status(500).json({ error: 'Failed to get currently playing' });
  }
});

// Get queue
app.get('/api/spotify/queue', ensureToken, async (req, res) => {
  try {
    const response = await fetch('https://api.spotify.com/v1/me/player/queue', {
      headers: { 'Authorization': `Bearer ${spotifyAccessToken}` }
    });
    
    const data = await response.json();
    
    // Add "added_by" info to queue items
    if (data.queue) {
      data.queue = data.queue.map(track => ({
        ...track,
        added_by: queueAdditions.get(track.uri) || null
      }));
    }
    
    res.json(data);
  } catch (error) {
    console.error('Queue error:', error);
    res.status(500).json({ error: 'Failed to get queue' });
  }
});

// Search tracks
app.get('/api/spotify/search', ensureToken, async (req, res) => {
  const query = req.query.q;
  
  if (!query) {
    return res.status(400).json({ error: 'Query required' });
  }
  
  try {
    const response = await fetch(
      `https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&limit=10`,
      { headers: { 'Authorization': `Bearer ${spotifyAccessToken}` } }
    );
    
    const data = await response.json();
    res.json(data);
  } catch (error) {
    console.error('Search error:', error);
    res.status(500).json({ error: 'Search failed' });
  }
});

// Add to queue
app.post('/api/spotify/add-to-queue', ensureToken, async (req, res) => {
  const { uri, added_by } = req.body;
  
  if (!uri) {
    return res.status(400).json({ error: 'Track URI required' });
  }
  
  try {
    // Get track info for logging
    const trackId = uri.split(':').pop();
    const trackInfoRes = await fetch(
      `https://api.spotify.com/v1/tracks/${trackId}`,
      { headers: { 'Authorization': `Bearer ${spotifyAccessToken}` } }
    );
    const trackInfo = await trackInfoRes.json();
    const trackName = trackInfo.name || 'Unknown Track';
    const artistName = trackInfo.artists?.map(a => a.name).join(', ') || 'Unknown Artist';
    
    const response = await fetch(
      `https://api.spotify.com/v1/me/player/queue?uri=${encodeURIComponent(uri)}`,
      {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${spotifyAccessToken}` }
      }
    );
    
    if (response.ok || response.status === 204) {
      // Log the addition with timestamp
      const timestamp = new Date().toISOString();
      console.log(`[QUEUE ADD] ${timestamp} | "${trackName}" by ${artistName} | Added by: ${added_by || 'Anonymous'}`);
      
      // Store who added this track
      if (added_by) {
        queueAdditions.set(uri, added_by);
        // Clean up old entries after 1 hour
        setTimeout(() => queueAdditions.delete(uri), 3600000);
      }
      
      res.json({ success: true });
    } else {
      const error = await response.json();
      res.status(response.status).json({ error: error.error?.message || 'Failed to add to queue' });
    }
  } catch (error) {
    console.error('Add to queue error:', error);
    res.status(500).json({ error: 'Failed to add to queue' });
  }
});

// Check auth status
app.get('/api/spotify/status', (req, res) => {
  res.json({
    authenticated: !!spotifyAccessToken,
    login_url: '/api/spotify/login'
  });
});

// ============ MULTIPLAYER GAME SERVER ============
// Player sync, chat and PvP hits live in multiplayerServer.js
const { attachMultiplayer } = require('./multiplayerServer');

function createServer() {
  if (!hasTlsCerts) {
    return http.createServer(app);
  }

  return https.createServer({
    key: fs.readFileSync(SSL_KEY_PATH),
    cert: fs.readFileSync(SSL_CERT_PATH)
  }, app);
}

const server = createServer();
const wss = attachMultiplayer(server, { log: (...a) => console.log(...a), forecast: true });   // (forecast: the weather by itself, js/game/forecast.js)   // (late-bound: the admin console wraps console.log)
// The real web on the game's computers, for whoever plays on this machine only (webBrowser.js); after the multiplayer server
require('./webBrowser').attachWebBrowser(server, { log: (...a) => console.log(...a) });
// Admin console on 127.0.0.1:ADMIN_PORT (ssh in, then npm run admin); ADMIN_PORT=0 turns it off
if (process.env.ADMIN_PORT !== '0') require('./adminConsole').attachAdmin(wss);
server.on('error', (e) => console.error('[server] error:', e.message));
// One bad request or message must not take the game down for everyone playing: log it and carry on
process.on('unhandledRejection', (e) => console.error('[server] unhandled rejection:', e));
process.on('uncaughtException', (e) => console.error('[server] uncaught exception (still running):', e));

server.listen(PORT, HOST, () => {
  const wsProtocol = hasTlsCerts ? 'wss' : 'ws';
  console.log(`${PROTOCOL.toUpperCase()} server running on ${PUBLIC_ORIGIN}`);
  console.log(`WebSocket server running on ${wsProtocol}://${PUBLIC_HOST}${needsExplicitPort ? `:${PUBLIC_PORT}` : ''}`);
  console.log(`Listening on ${HOST}:${PORT}`);
  console.log(`Visit ${PUBLIC_ORIGIN}/api/spotify/login to authenticate`);

  // Compress the map parts in the background so the first player does not wait on it
  (async () => {
    let names = [];
    try { names = fs.readdirSync(MAP_DIR).filter((n) => n.endsWith('.obj')); } catch (e) { return; }
    const worker = async () => { while (names.length) await gzipped(names.pop()); };
    const bins = names.map((n) => n.replace(/\.obj$/, '.bin'));
    await Promise.all([worker(), worker(), worker()]);
    console.log('Map parts gzipped in .cache/mapfinal-gz');
    // then baked, one at a time (parsing blocks the server for a moment per part)
    for (const n of bins) { await baked(n); await new Promise((r) => setImmediate(r)); }
    console.log('Map parts baked in .cache/mapfinal-bin2');
    // and the phones' coarser-ground version (game.html TERRAIN_PL, Super low graphics)
    for (const n of bins) { await baked(n, [32, 128]); await new Promise((r) => setImmediate(r)); }
    console.log('Map parts baked in .cache/mapfinal-bin2-pl32-128 (phones)');
    // then Toledo's (streamed in near the player, so only the normal ground grid is baked ahead)
    let toledo = [];
    try { toledo = fs.readdirSync(TOLEDO_DIR).filter((n) => n.endsWith('.obj')); } catch (e) { return; }
    for (const n of toledo) { await baked(n.replace(/\.obj$/, '.bin'), null, 'mapohio'); await new Promise((r) => setImmediate(r)); }
    console.log('Toledo map parts baked in .cache/mapohio-bin');
  })();
});
