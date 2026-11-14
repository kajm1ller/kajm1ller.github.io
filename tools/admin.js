#!/usr/bin/env node
/**
 * tools/admin.js: the admin console's client (adminConsole.js). Run it on the server machine:
 *   ssh -t you@kaj.services 'cd <repo> && npm run admin'
 * ADMIN_PORT / ADMIN_HOST pick the console (default 127.0.0.1:7777). A single command runs and exits:
 *   npm run admin -- weather rain 0.7
 */
const net = require('net');

const port = Number(process.env.ADMIN_PORT) || 7777;
const host = process.env.ADMIN_HOST || '127.0.0.1';
const oneShot = process.argv.slice(2).join(' ').trim();

const sock = net.connect(port, host);
sock.setEncoding('utf8');
sock.on('error', (e) => { console.error(`can't reach the admin console on ${host}:${port}: ${e.message} (is the server running?)`); process.exit(1); });
sock.on('close', () => process.exit(0));

if (oneShot) {
  // send the token first if one is set, then the command, and leave after its reply
  let sent = false, out = '';
  setTimeout(() => { process.stdout.write(out); console.error('\n(no reply from the console)'); process.exit(1); }, 5000).unref();
  sock.on('data', (d) => {
    out += d;
    if (out.endsWith('token: ')) { sock.write((process.env.ADMIN_TOKEN || '') + '\n'); out = ''; return; }
    if (!out.endsWith('> ')) return;
    if (!sent) { sent = true; out = ''; sock.write(oneShot + '\n'); return; }
    process.stdout.write(out.slice(0, -2));
    sock.end();
  });
} else {
  sock.pipe(process.stdout);
  process.stdin.pipe(sock);
}
