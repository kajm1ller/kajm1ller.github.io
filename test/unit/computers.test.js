import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Lab } from '../../js/game/computers/lab.js';
import { crackTime, strength } from '../../js/game/computers/machine.js';
import { complete, COMMANDS } from '../../js/game/computers/shell.js';

const run = (lab, s) => { for (let t = 0; t < s; t += 1 / 60) lab.step(1 / 60); };
const calm = () => { const l = new Lab(); l.rivalsOn = false; return l; };
/** Types a line at a machine's terminal, waits, and returns what it printed. */
function type(lab, line, secs = 4, m = 'pc-01') {
    const s = lab.shell(m, 't');
    s.lines.length = 0;
    lab.act({ m, sh: 't', line, seed: 'x' + line });
    run(lab, secs);
    return s.lines.map((l) => l.s).join('\n');
}

test('ping: answers from what is there, further is slower, off or unknown does not answer', () => {
    const lab = calm();
    const near = type(lab, 'ping pc-02 2'), far = type(lab, 'ping red-01 2');
    const avg = (s) => Number(/average ([\d.]+)/.exec(s)[1]);
    assert.match(near, /2 sent, 2 back, 0% lost/);
    assert.ok(avg(far) > avg(near), 'through the router takes longer');
    lab.machine('pc-02').powerOff();
    assert.match(type(lab, 'ping pc-02 1', 4), /100% lost/);
    assert.match(type(lab, 'ping nobody'), /no machine by that name/);
    assert.match(type(lab, 'ping 10.9.9.9 1'), /unreachable/);
});

test('route shows the router on the way', () => {
    const o = type(calm(), 'route red-02', 4);
    assert.match(o, /1 +core \(10\.0\.0\.1\)/);
    assert.match(o, /2 +red-02/);
});

test('breaking in: scan finds the hole, break uses it, connect goes there, and patching shuts it', () => {
    const lab = calm(), red = lab.machine('red-01'), sh = lab.shell('pc-01', 't');
    assert.match(type(lab, 'scan red-01', 5), /hole: WETPAPER/);
    assert.match(type(lab, 'connect red-01', 3), /wants a password/);
    assert.match(type(lab, 'break red-01', 8), /You can get into/);
    type(lab, 'connect red-01', 3);
    assert.equal(sh.at.m, red);
    assert.match(type(lab, 'cat diary.txt', 1), /dog/);
    assert.equal(red.sessions.length, 1);
    // its owner takes everything off: thrown out, and the old key is no good
    type(lab, 'patch', 8, 'red-01');
    type(lab, 'clean', 8, 'red-01');
    assert.equal(sh.at.m.id, 'pc-01', 'thrown out');
    assert.match(type(lab, 'connect red-01', 3), /wants a password/);
    assert.match(type(lab, 'break red-01', 12), /No way in/);
    assert.ok(red.log.some((e) => e.bad && e.from === '10.0.1.11'), 'and the log says who');
});

test('passwords: a weak one is guessed, a strong one is not, the lockout shuts you out', () => {
    assert.ok(crackTime('pizza') < 10 && crackTime('Vz7!tulipTrain') === Infinity);
    assert.equal(strength('banana'), 'weak');
    const lab = calm(), sh = lab.shell('pc-01', 't');
    assert.match(type(lab, 'crack pc-02', 14), /The password is: banana/);
    type(lab, 'connect pc-02 banana', 3);
    assert.equal(sh.at.m.id, 'pc-02');
    type(lab, 'exit', 0.5);
    assert.match(type(lab, 'crack red-03', 20), /locked out/);
    assert.ok(lab.machine('red-03').blocks('10.0.1.11'));
    // the vault: its password is in the red side's files, spelled out
    assert.match(type(lab, 'connect vault biscuit2019', 3), /Connected to vault/);
});

test('flood: crashes an open machine and it comes back; a firewall takes it', () => {
    const lab = calm(), pc3 = lab.machine('pc-03'), pc4 = lab.machine('pc-04');
    lab.act({ m: 'pc-01', sh: 't', line: 'flood pc-03 40' });
    run(lab, 8);
    assert.ok(pc3.cpu > 85, `working flat out (${pc3.cpu})`);
    const slow = type(lab, 'ping pc-03 3', 4, 'pc-02');
    assert.ok(/lost/.test(slow) && Number((/average ([\d.]+)/.exec(slow) || [0, 999])[1]) > 40, `slow to answer: ${slow}`);
    run(lab, 14);
    assert.notEqual(pc3.state, 'on', 'fell over');
    run(lab, 25);
    assert.equal(pc3.state, 'on', 'and started up again');
    lab.act({ m: 'pc-01', sh: 't', line: 'flood pc-04 20' });
    run(lab, 24);
    assert.equal(pc4.state, 'on');
    assert.ok(!lab.net.flows.length && lab.net.links.every((l) => l.load === 0), 'over when it is over');
});

test('plant: needs a way in, does its thing, and clean takes it off', () => {
    const lab = calm(), pc3 = lab.machine('pc-03');
    assert.match(type(lab, 'plant pc-03 lock', 3), /No way in/);
    type(lab, 'break pc-03', 8);
    const code = /unlocks it: (\d{4})/.exec(type(lab, 'plant pc-03 lock', 4))[1];
    assert.equal(pc3.virus.kind, 'lock');
    assert.ok(!lab.act({ m: 'pc-03', op: 'unlock', code: '1' }));
    assert.ok(lab.act({ m: 'pc-03', op: 'unlock', code }));
    assert.equal(pc3.virus, null);
    type(lab, 'plant pc-03 worm', 4);
    run(lab, 30);
    assert.ok(lab.machines.filter((m) => m.virus).length > 2, 'the worm got about');
    assert.equal(lab.machine('pc-04').virus, null, 'but not onto a patched one');
    type(lab, 'patch', 6, 'pc-03');
    type(lab, 'clean', 6, 'pc-03');
    assert.equal(pc3.virus, null);
});

test('files, Tab and stopping a command', () => {
    const lab = calm(), m = lab.machine('pc-01'), s = lab.shell('pc-01', 't');
    type(lab, 'write a.txt hello  there', 0.1);
    assert.equal(m.read('/home/a.txt'), 'hello  there');
    type(lab, 'send a.txt pc-02', 4);
    assert.equal(lab.machine('pc-02').read('/received/a.txt'), 'hello  there');
    type(lab, 'rm /home', 0.1);
    assert.ok(m.isDir('/home'), 'the system folders stay');
    assert.equal(m.read('/__proto__/x'), null);
    assert.equal(complete(s, 'pi'), 'ping ');
    assert.equal(complete(s, 'ping red'), 'ping red-0');
    assert.equal(complete(s, 'cat a'), 'cat a.txt ');
    lab.act({ m: 'pc-01', sh: 't', line: 'ping pc-02 50' });
    run(lab, 2);
    assert.ok(s.proc);
    lab.act({ m: 'pc-01', sh: 't', op: 'stop' });
    assert.ok(!s.proc && !m.procs.length);
});

test('every command copes with nothing and with nonsense', () => {
    const lab = calm();
    for (const c of [...Object.keys(COMMANDS).filter((k) => k !== 'shutdown' && k !== 'reboot'), 'constructor', '__proto__']) {
        for (const a of ['', ' zzz', ' core', ' 10.0.1.11', ' constructor constructor', ' vault x']) {
            const o = type(lab, c + a, 1.5);
            assert.doesNotMatch(o, /undefined|is not a function|Cannot read|NaN|\[object/, `${c}${a}: ${o}`);
            lab.act({ m: 'pc-01', sh: 't', op: 'stop' });
        }
    }
});

test('the rivals leave you alone until you start it, then hit back', () => {
    const lab = new Lab(), me = lab.machine('pc-01');
    run(lab, 60);
    assert.ok(!me.log.some((e) => e.bad) && !me.inbox.length, 'quiet');
    lab.act({ m: 'pc-01', sh: 't', line: 'break red-02' });
    run(lab, 240);
    assert.ok(me.inbox.some((i) => i.from.startsWith('10.0.2.')), 'they said something');
    assert.ok(me.log.some((e) => e.bad && e.from && e.from.startsWith('10.0.2.')), 'and did something');
});

test('two games given the same lines end up the same, and a copy brings a newcomer level', () => {
    const a = calm(), b = calm();
    b.master = false;
    a.onAct = (x) => b.act(JSON.parse(JSON.stringify(x)), true);
    const both = (s) => { for (let t = 0; t < s; t += 1 / 60) { a.step(1 / 60); b.step(1 / 60); } };
    for (const line of ['break pc-03', 'plant pc-03 lock', 'write x.txt hi', 'crack pc-02', 'firewall on', 'passwd Frog-Marmalade-7']) { a.act({ m: 'pc-01', sh: 't', line }); both(16); }
    assert.equal(a.sum(), b.sum());
    assert.equal(a.machine('pc-03').virus.code, b.machine('pc-03').virus.code);
    const c = calm();
    assert.notEqual(c.sum(), a.sum());
    assert.ok(c.load(JSON.parse(JSON.stringify(a.save()))));
    assert.equal(c.sum(), a.sum());
    a.act({ op: 'reset' });
    a.rivalsOn = false;
    assert.equal(a.sum(), calm().sum());
});
