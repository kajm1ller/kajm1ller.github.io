import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBvh, gatherTriangles, traceBvh, packColor, unpackColor, STRIDE, LEAF, MAX_DEPTH } from '../../js/game/rtBvh.js';
import { curve, uncurve, installPhotoShaders, RT_LEVELS } from '../../js/game/photoFx.js';
import { SETTINGS } from '../../js/game/settings.js';

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const soup = (n, spread = 100, size = 4) => {
    const a = new Float32Array(n * STRIDE);
    for (let i = 0; i < n; i++) {
        const c = [rnd() * spread, rnd() * spread * 0.2, rnd() * spread];
        for (let v = 0; v < 3; v++) for (let k = 0; k < 3; k++) a[i * STRIDE + v * 3 + k] = c[k] + (rnd() - 0.5) * size;
        a[i * STRIDE + 9] = i;
    }
    return a;
};
/** Every triangle tried: what the tree has to agree with. */
function brute(tris, count, o, d) {
    let best = Infinity;
    for (let i = 0; i < count; i++) {
        const one = { nodes: Float32Array.from([-1e9, -1e9, -1e9, 0, 1e9, 1e9, 1e9, 1, 1e30, 1e30, 1e30, 0, -1e30, -1e30, -1e30, 1]), tris: tris.slice(i * 12, i * 12 + 12), count: 1 };
        const h = traceBvh(one, o, d);
        if (h && h.t < best) best = h.t;
    }
    return best;
}

test('rays through the tree meet just what trying every triangle does', () => {
    const b = buildBvh(soup(600, 100, 14));
    assert.equal(b.count, 600);
    let hits = 0;
    for (let i = 0; i < 300; i++) {
        const o = [rnd() * 100, rnd() * 30 - 5, rnd() * 100], v = [rnd() - 0.5, (rnd() - 0.5) * 0.5, rnd() - 0.5], l = Math.hypot(...v), d = v.map((x) => x / l);
        const h = traceBvh(b, o, d), want = brute(b.tris, b.count, o, d);
        if (want < Infinity) hits++;
        assert.ok(h ? Math.abs(h.t - want) < 1e-3 : want === Infinity, `ray ${i}`);
    }
    assert.ok(hits > 60, 'enough of them met something');
});

test('the tree holds every triangle once, in small leaves, no deeper than the shader can follow', () => {
    for (const src of [soup(5000), soup(3, 10), soup(1), new Float32Array(0), new Float32Array(3000 * STRIDE)]) {       // (the last: all in one spot)
        const b = buildBvh(src), seen = new Uint8Array(Math.max(1, b.count));
        const walk = (at, depth) => {
            assert.ok(depth <= MAX_DEPTH);
            for (let s = 0; s < 2; s++) {
                const o = at * 16 + s * 8, link = b.nodes[o + 3], n = b.nodes[o + 7];
                if (!n) { walk(link, depth + 1); continue; }
                assert.ok(n <= LEAF);
                if (b.nodes[o] < 1e29) for (let i = link; i < link + n; i++) seen[i]++;
            }
        };
        walk(0, 1);
        if (b.count) assert.ok(seen.every((n) => n === 1));
        assert.ok(b.depth <= MAX_DEPTH);
    }
});

test('what is near is gathered: placed, coloured, and the far left out', () => {
    const geoms = new Map([[1, { pos: new Float32Array([0, 0, 0, 0, 0, 10, 10, 0, 0, 5000, 0, 0, 5000, 0, 9, 5009, 0, 0]), idx: null, col: new Uint8Array(18).fill(255) }]]);
    const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 300000, 7, -200000, 1];
    const t = gatherTriangles(geoms, [{ id: 1, m, groups: [{ start: 0, count: 6, alb: [0.25, 0.5, 1], emi: [0, 0, 0], vc: true }] }], [], [300000, 0, -200000], 200);
    assert.equal(t.length, STRIDE);
    assert.deepEqual([...t.slice(0, 9)], [0, 7, 0, 0, 7, 10, 10, 7, 0], 'relative to where you are, exactly, far out too');
    const c = unpackColor(t[9]);
    assert.ok(Math.abs(c[0] - 0.25) < 0.01 && Math.abs(c[1] - 0.5) < 0.01 && Math.abs(c[2] - 1) < 0.01);
    const tree = gatherTriangles(new Map(), [], [10, 5, 10, 3, 4, 3, 0.1, 0.3, 0.05], [0, 0, 0], 200);
    assert.equal(tree.length, 20 * STRIDE);
    const hit = traceBvh(buildBvh(tree), [10, 0, 10], [0, 1, 0]);
    assert.ok(hit && Math.abs(hit.t - 1) < 0.6, 'a crown 4 m tall either way round 5 m up');
    assert.equal(tree[11], 1, 'and it lets light through');
    assert.ok(packColor(1, 1, 1) < 2 ** 24, 'a colour fits a float');
});

test('the tone curve can be undone', () => {
    for (const x of [0, 0.001, 0.02, 0.18, 0.5, 1, 2, 4]) assert.ok(Math.abs(uncurve(curve(x)) - x) < 1e-3 * (1 + x), `${x}`);
});

test("three.js's shader chunks are patched, and it says so when they've changed", () => {
    const chunks = {
        tonemapping_pars_fragment: 'vec3 CustomToneMapping( vec3 color ) { return color; }',
        shadowmap_pars_fragment: '#if defined( SHADOWMAP_TYPE_PCF )\nA\n#elif defined( SHADOWMAP_TYPE_PCF_SOFT )\nOLD\n#elif defined( SHADOWMAP_TYPE_VSM )\n\n\tshadow = VSMShadow();\n#endif',
        normal_pars_fragment: '',
        lights_fragment_maps: 'iblIrradiance += getIBLIrradiance( geometryNormal );',
        lights_fragment_begin: 'IncidentLight directLight;',
        opaque_fragment: 'gl_FragColor = vec4( outgoingLight, diffuseColor.a );'
    };
    const warn = console.warn;
    console.warn = () => {};
    try {
        assert.deepEqual(installPhotoShaders(chunks), []);
        assert.ok(!chunks.shadowmap_pars_fragment.includes('OLD') && chunks.shadowmap_pars_fragment.includes('VSMShadow'));
        assert.deepEqual(installPhotoShaders({ ...chunks, opaque_fragment: 'something else' }).includes('opaque_fragment'), true);
    } finally { console.warn = warn; }
});

test('every step of the ray tracing setting is one the renderer knows', () => {
    const d = SETTINGS.find((s) => s.key === 'rayTracing');
    assert.deepEqual(d.options.map(([k]) => k), Object.keys(RT_LEVELS));
});
