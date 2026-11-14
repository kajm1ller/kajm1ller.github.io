import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocalConsole } from '../../js/game/localConsole.js';

function setup() {
    const calls = [];
    const run = createLocalConsole({
        weather: (kind, k) => calls.push(['weather', kind, k]),
        spawn: (what, n) => calls.push(['spawn', what, n]),
        clear: (what) => calls.push(['clear', what]),
        status: () => 'all fine',
        log: ['a', 'b', 'c']
    });
    return { run, calls };
}

test('commands reach the game with clamped numbers; bad ones only answer', () => {
    const { run, calls } = setup();
    assert.equal(run('weather blizzard 0.3'), 'weather: blizzard 0.3');
    assert.equal(run('/spawn car 50'), 'spawned 10 car');       // a leading / is fine, n capped at 10
    run('spawn peds');
    run('clear all');
    assert.deepEqual(calls, [['weather', 'blizzard', 0.3], ['spawn', 'car', 10], ['spawn', 'peds', 1], ['weather', 'clear', 0], ['clear', 'all']]);
    assert.match(run('weather hail'), /^weather:/);
    assert.match(run('spawn dragon'), /^spawn:/);
    assert.match(run('jump'), /unknown command/);
    assert.equal(calls.length, 5);
});

test('status, tail and blank lines', () => {
    const { run } = setup();
    assert.equal(run('status'), 'all fine');
    assert.equal(run('tail 2'), 'b\nc');
    assert.equal(run('   '), '');
});
