import test from 'node:test';
import assert from 'node:assert/strict';
import { onsetEnvelope, estimateBeat, beatAt } from '../../js/game/beatTracker.js';

/** A synthetic song: a kick drum (decaying 60 Hz thump) every beat from `offset`, plus hi-hat noise and a quiet pad. */
function song(bpm, offset, secs = 30, sr = 22050, seed = 7) {
    const out = new Float32Array(Math.round(secs * sr));
    let s = seed;
    const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5);
    const period = 60 / bpm;
    for (let i = 0; i < out.length; i++) {
        const t = i / sr;
        let v = 0.05 * Math.sin(2 * Math.PI * 220 * t) + 0.03 * rnd();
        const k = (t - offset) / period;
        if (k >= 0) {
            const since = (k - Math.floor(k)) * period;
            v += 0.8 * Math.exp(-since * 18) * Math.sin(2 * Math.PI * 60 * since);
            // off-beat hi-hats (high, the low-pass ignores them)
            const half = ((k + 0.5) - Math.floor(k + 0.5)) * period;
            v += 0.2 * Math.exp(-half * 60) * rnd();
        }
        out[i] = v;
    }
    return out;
}

for (const [bpm, offset] of [[96, 0.31], [120, 0.05], [140, 0.4], [174, 0.12]]) {
    test(`beat tracker finds ${bpm} BPM and where the beats fall`, () => {
        const sr = 22050;
        const g = estimateBeat(onsetEnvelope(song(bpm, offset, 30, sr), sr));
        assert.ok(g, 'a beat is found');
        // the tempo, or (fast songs) a clean half of it is acceptable to tap along to
        const ratio = g.bpm / bpm;
        assert.ok(Math.abs(ratio - 1) < 0.02 || Math.abs(ratio - 0.5) < 0.02, `tempo ${g.bpm.toFixed(1)} for ${bpm}`);
        // beats land on the kicks (within 30 ms), mod the found period
        const P = 60 / bpm;     // (tracked at half speed, every other kick is still a beat)
        const err = ((g.phase - offset) % P + P * 1.5) % P - P / 2;
        assert.ok(Math.abs(err) < 0.03, `phase off by ${(err * 1000).toFixed(0)} ms`);
        assert.ok(g.confidence > 0.15, `confident (${g.confidence.toFixed(2)})`);
        const at = beatAt(g, g.phase + g.period * 3.25);
        assert.equal(at.beat, 3);
        assert.ok(Math.abs(at.frac - 0.25) < 1e-6);
    });
}

test('beat tracker: no beat in noise', () => {
    const sr = 22050, out = new Float32Array(sr * 30);
    let s = 3;
    for (let i = 0; i < out.length; i++) out[i] = ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5) * 0.3;
    const g = estimateBeat(onsetEnvelope(out, sr));
    assert.ok(!g || g.confidence < 0.1, `no confident beat (${g && g.confidence.toFixed(2)})`);
});
