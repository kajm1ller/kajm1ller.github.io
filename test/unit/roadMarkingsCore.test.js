import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bakeMarkings } from '../../tools/roadMarkingsCore.mjs';

// A 4-lane street along x, and an off-ramp leaving it from its centre line at a shallow angle (10 degrees)
function scene() {
    const P = new Map([['a', [-100, 0]], ['j', [0, 0]], ['b', [100, 0]]]);
    const ramp = ['j'];
    for (let i = 1; i <= 12; i++) { const id = 'r' + i; P.set(id, [i * 10, i * 10 * Math.tan(10 * Math.PI / 180)]); ramp.push(id); }
    const street = { highway: 'secondary', lanes: '4', width: '14' };
    const ways = [
        { id: 1, tags: street, refs: ['a', 'j'] },
        { id: 2, tags: street, refs: ['j', 'b'] },
        { id: 3, tags: { highway: 'motorway_link', oneway: 'yes', width: '6' }, refs: ramp }
    ];
    return bakeMarkings({ ways, pos: (r) => P.get(r), control: new Map() });
}

test("a ramp's lines start only where it has left the street it branches off", () => {
    const { lines } = scene();
    const rampLines = lines.filter((l) => l[1] === 1 && (l[0] === 0 || l[0] === 2));   // the ramp's edge lines (elevated)
    assert.ok(rampLines.length >= 2);
    for (const l of rampLines) for (let k = 2; k < l.length; k += 2) {
        const x = l[k] / 10, z = l[k + 1] / 10;
        if (x >= -100 && x <= 100) assert.ok(Math.abs(z) > 7, `ramp line point (${x}, ${z}) on the street`);
    }
});

test("the street's own lines are not cut by the ramp", () => {
    const { lines } = scene();
    const yellow = lines.filter((l) => l[0] === 2 && l[1] === 0);
    const len = yellow.reduce((s, l) => s + Math.abs(l[l.length - 2] - l[2]) / 10, 0);
    assert.ok(len > 2 * 2 * 90, `double yellow ${len} m`);
});
