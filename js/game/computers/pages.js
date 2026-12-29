/**
 * js/game/computers/pages.js
 *
 * The pages on the lab's web servers (lab.js puts them in /www). Real HTML, shown by Pocket (pocket.js): they use only what
 * its engine knows, and are there to read and take apart.
 */
const LOOK = `body{margin:0;font-family:sans-serif;background:#f3efe6;color:#1d2b33;line-height:1.5}
nav{background:#16242b;padding:10px 32px} nav a{color:#cfe3e2;margin-right:18px;text-decoration:none} nav a:hover{color:#fff;text-decoration:underline}
main{padding:20px 32px;max-width:860px} h1{margin:.3em 0;color:#0f7c7a} .card{background:#fffdf8;border:1px solid #c9c1b0;border-radius:8px;padding:14px 18px;margin:12px 0}
code{background:#e6e0d3;padding:1px 5px;border-radius:3px} pre{background:#16242b;color:#d6e2e0;padding:12px 16px;border-radius:6px} table{border-collapse:collapse} td,th{border:1px solid #c9c1b0;padding:5px 12px;text-align:left} th{background:#e6e0d3}`;
const NAV = '<nav><a href="http://www/">KajNet</a><a href="http://www/news.html">News</a><a href="http://www/computers.html">Computers</a><a href="http://www/snake.html">Snake</a><a href="http://www/paint.html">Paint</a><a href="http://www/guide.html">Make a page</a></nav>';
const page = (title, body, more = '') => `<!doctype html>\n<title>${title}</title>\n<link rel="stylesheet" href="http://www/look.css">\n${more}${NAV}\n<main>\n${body}\n</main>\n`;

export const WWW = {
    '/www/look.css': LOOK.replace(/\} /g, '}\n') + '\n',
    '/www/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120"><circle cx="60" cy="60" r="54" fill="#0f7c7a"/><circle cx="60" cy="60" r="54" fill="none" stroke="#f0b97a" stroke-width="6"/><path d="M12 60h96M60 8c-40 34-40 70 0 104M60 8c40 34 40 70 0 104" fill="none" stroke="#fffdf8" stroke-width="5"/></svg>\n',
    '/www/index.html': page('KajNet', `<img src="logo.svg" width="96" style="float:right;margin:8px 0 8px 20px" alt="KajNet">
<h1>KajNet</h1>
<p>The front page of the lab. Every page here is a file on a computer in this room: press <b>Source</b> to see how it was made.</p>
<div class="card"><b>Now</b>: <span id="t">...</span></div>
<ul>
  <li><a href="news.html">News</a></li>
  <li><a href="computers.html">Who is on the network</a></li>
  <li><a href="http://files/">The file server</a></li>
  <li><a href="http://red-03/">The red side</a></li>
</ul>
<script>
  const show = () => { document.getElementById('t').textContent = new Date().toLocaleTimeString(); };
  show();
  setInterval(show, 1000);
</script>`),
    '/www/news.html': page('News', `<h1>News</h1>
<div class="card"><b>The network is up.</b><br>It was down. Now it is up.</div>
<div class="card">The red side says last week was <i>nothing to do with them</i>.</div>
<div class="card">Please stop using <code>password</code> as a password.</div>`),
    '/www/computers.html': page('Who is on the network', `<h1>Who is on the network</h1>
<table><tr><th>Addresses</th><th>Who</th></tr>
<tr><td>10.0.0.x</td><td>The servers: <a href="http://www/">www</a>, <a href="http://files/">files</a> and one that will not say</td></tr>
<tr><td>10.0.1.x</td><td>The lab, pc-01 to pc-04</td></tr>
<tr><td>10.0.2.x</td><td>The red side: <a href="http://red-01/">Mox</a>, <a href="http://red-02/">Pixel</a> and <a href="http://red-03/">Vera</a></td></tr></table>`),
    '/www/snake.html': page('Snake', `<h1>Snake</h1>
<p>Arrow keys. Score <b id="s">0</b>, best <b id="b">0</b>. <button id="go">Start again</button></p>
<canvas id="c" width="480" height="320" style="border:2px solid #16242b;border-radius:4px"></canvas>
<script>
  const c = document.getElementById('c').getContext('2d'), N = 20, W = 24, H = 16;
  let snake, dir, next, food, dead, score;
  const put = (id, v) => { document.getElementById(id).textContent = v; };
  function drop() {
    do food = { x: Math.floor(Math.random() * W), y: Math.floor(Math.random() * H) };
    while (snake.some((p) => p.x === food.x && p.y === food.y));
  }
  function start() {
    snake = [{ x: 8, y: 8 }, { x: 7, y: 8 }, { x: 6, y: 8 }];
    dir = next = { x: 1, y: 0 }; dead = false; score = 0;
    drop(); put('s', 0); put('b', localStorage.getItem('best') || 0);
  }
  function step() {
    if (dead) return;
    dir = next;
    const h = { x: snake[0].x + dir.x, y: snake[0].y + dir.y };
    if (h.x < 0 || h.y < 0 || h.x >= W || h.y >= H || snake.some((p) => p.x === h.x && p.y === h.y)) {
      dead = true;
      if (score > +(localStorage.getItem('best') || 0)) { localStorage.setItem('best', score); put('b', score); }
    } else {
      snake.unshift(h);
      if (h.x === food.x && h.y === food.y) { score++; put('s', score); drop(); } else snake.pop();
    }
    draw();
  }
  function draw() {
    c.fillStyle = '#d9e8d2'; c.fillRect(0, 0, 480, 320);
    c.fillStyle = '#b3261e'; c.beginPath(); c.arc(food.x * N + 10, food.y * N + 10, 8, 0, 7); c.fill();
    snake.forEach((p, i) => { c.fillStyle = i ? '#2f7d32' : '#1b5e20'; c.fillRect(p.x * N + 1, p.y * N + 1, 18, 18); });
    if (dead) {
      c.fillStyle = 'rgba(20,30,35,0.7)'; c.fillRect(0, 120, 480, 80);
      c.fillStyle = '#fff'; c.font = '28px sans-serif'; c.textAlign = 'center'; c.fillText('Ouch. Space to go again.', 240, 170);
    }
  }
  const WAYS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  document.addEventListener('keydown', (e) => {
    const w = WAYS[e.key];
    if (w) { e.preventDefault(); if (w[0] !== -dir.x || w[1] !== -dir.y) next = { x: w[0], y: w[1] }; }
    if (e.key === ' ') { e.preventDefault(); if (dead) start(); }
  });
  document.getElementById('go').onclick = start;
  start(); draw(); setInterval(step, 120);
</script>`),
    '/www/paint.html': page('Paint', `<h1>Paint</h1>
<p>Colour <span id="cols"></span> Size <input type="range" id="size" min="1" max="40" value="6"> <button onclick="wipe()">Wipe it</button></p>
<canvas id="c" width="760" height="360" style="background:#fff;border:1px solid #16242b"></canvas>
<style>#cols i{display:inline-block;width:22px;height:22px;border-radius:11px;margin-right:4px;border:2px solid #fffdf8;cursor:pointer;vertical-align:middle} #cols i.on{border-color:#1d2b33}</style>
<script>
  const cv = document.getElementById('c'), c = cv.getContext('2d');
  let col = '#1d2b33', from = null;
  const wipe = () => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, 760, 360); };
  wipe();
  for (const k of ['#1d2b33', '#b3261e', '#e07b1a', '#f2c14e', '#2f7d32', '#1a56b0', '#6d4a8f', '#ffffff']) {
    const i = document.createElement('i');
    i.style.background = k;
    if (k === col) i.className = 'on';
    i.onclick = () => { col = k; for (const o of document.querySelectorAll('#cols i')) o.classList.toggle('on', o === i); };
    document.getElementById('cols').appendChild(i);
  }
  const line = (e) => {
    c.strokeStyle = col; c.lineWidth = +document.getElementById('size').value; c.lineCap = 'round';
    c.beginPath(); c.moveTo(from.x, from.y); c.lineTo(e.offsetX, e.offsetY); c.stroke();
    from = { x: e.offsetX, y: e.offsetY };
  };
  cv.onmousedown = (e) => { from = { x: e.offsetX, y: e.offsetY }; line(e); };
  cv.onmousemove = (e) => { if (from) line(e); };
  document.addEventListener('mouseup', () => { from = null; });
</script>`),
    '/www/guide.html': page('How to make a page', `<h1>How to make a page</h1>
<ol>
  <li>Open <b>Pocket</b> and press <b>Make a page on this computer</b>. That turns web pages on and opens <code>/www/index.html</code> in the Notepad.</li>
  <li>Change it and press <b>Save</b>.</li>
  <li>Press reload in Pocket. Anyone on the network can read it at your computer's name.</li>
</ol>
<p>By hand, in the Terminal: <code>services web on</code>, then put files in <code>/www</code>. They can be pages, <code>.css</code>, <code>.js</code> and <code>.svg</code> pictures.</p>
<h2>What Pocket knows</h2>
<table><tr><th>HTML</th><td>Text, lists, tables, pictures, links, forms, details, canvas and svg</td></tr>
<tr><th>CSS</th><td>Colours, borders, shadows, gradients, floats, flex, grid, positions, variables, media queries, <code>:hover</code></td></tr>
<tr><th>Scripts</th><td>Most of JavaScript, the page (<code>document</code>), timers, keys and mouse, <code>localStorage</code> and drawing on a canvas. No patterns, <code>async</code> or <code>fetch</code>.</td></tr></table>
<p>When a script goes wrong, the reason and the line are at the bottom of the window.</p>
<h2>Try it</h2>
<pre>&lt;button onclick="alert('Hello')"&gt;Say hello&lt;/button&gt;</pre>
<p><button onclick="alert('Hello')">Say hello</button></p>
<details><summary>One more thing</summary><p>If someone breaks into your computer, they can change your page. Put a good password on it: <code>passwd</code></p></details>`)
};
export const MOX = { '/www/index.html': `<title>Mox's page</title>
<body bgcolor="#000033" text="#ffff66">
<center><font size="6" color="#ff66cc"><b>MOX'S PAGE</b></font>
<hr width="60%">
<table border="2" cellpadding="10" bgcolor="#330066"><tr><td align="center"><font color="#66ffcc">UNDER CONSTRUCTION</font><br>since forever</td></tr></table>
<p>See also <a href="http://red-03/" style="color:#66ccff">Vera</a>, who told me to change my password.<br>I did not.</p>
<p>You are visitor <b id="n">?</b></p></center>
<script>
  const n = +(localStorage.getItem('n') || 41) + 1;
  localStorage.setItem('n', n);
  document.getElementById('n').textContent = String(n).padStart(6, '0');
</script>
` };
export const PIXEL = { '/www/index.html': `<!doctype html>
<title>Pixel's corner</title>
<style>
  body { margin: 0; background: linear-gradient(160deg, #2b2350, #7a4a86 60%, #f3a683); color: #fff; font-family: sans-serif; }
  main { display: flex; gap: 20px; padding: 30px; flex-wrap: wrap; }
  .box { flex: 1 1 240px; background: rgba(255,255,255,0.12); border-radius: 12px; padding: 18px 22px; }
  a { color: #ffd9a0; } h1 { margin: 0 0 8px; }
</style>
<main>
  <div class="box"><h1>Pixel's corner</h1><p>I like dogs, small squares and other people's computers.</p><p><a href="http://red-01/">Mox</a> &middot; <a href="http://red-03/">Vera</a></p></div>
  <div class="box"><h3>Good boy of the month</h3><canvas id="d" width="160" height="112"></canvas><p>His name is not written here. Nice try.</p></div>
</main>
<script>
  const c = document.getElementById('d').getContext('2d');
  const art = ['..........', '.b......b.', '.bb....bb.', '.bbbbbbbb.', '..bkbbkb..', '..bbbbbb..', '...bkkb...'];
  art.forEach((row, y) => [...row].forEach((p, x) => { c.fillStyle = p === 'b' ? '#a8713a' : p === 'k' ? '#1b120a' : 'rgba(255,255,255,0.08)'; c.fillRect(x * 16, y * 16, 15, 15); }));
</script>
` };
export const VERA = { '/www/index.html': `<!doctype html>
<title>The red side</title>
<style>
  body { background: #1a0709; color: #e3b4ab; font-family: monospace; margin: 0; }
  main { max-width: 520px; margin: 70px auto; border: 1px solid #7d1a1f; padding: 24px 30px; }
  h1 { color: #ff6b5a; font-size: 24px; margin: 0 0 12px; } a { color: #ff9a7a; }
  input { background: #2a0b10; color: #ffe9d6; border-color: #7d1a1f; }
</style>
<main>
  <h1>THE RED SIDE</h1>
  <p>You will not get in here.</p>
  <form id="f"><input type="password" id="p" placeholder="go on then"> <button>Enter</button></form>
  <p id="out">&nbsp;</p>
  <p><a href="http://www/">The front page</a> | <a href="http://red-01/">Mox</a></p>
</main>
<script>
  const SAY = ['No.', 'Also no.', 'You are typing at a picture of a door.', 'I can see you, you know.', 'Go outside.'];
  let i = 0;
  document.getElementById('f').onsubmit = (e) => { e.preventDefault(); document.getElementById('p').value = ''; document.getElementById('out').textContent = SAY[i++ % SAY.length]; };
</script>
` };
export const FILES = { '/www/index.html': page('Files', `<h1>The file server</h1>
<p>Send something here from the Terminal:</p>
<pre>send &lt;file&gt; files</pre>`) };
