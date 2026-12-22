import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ttsVoiceFor, roleVoice, splitLine, ttsUrl, TTS_VOICES, KAJ_SEED } from '../../js/game/tts.js';
import { NpcVoices } from '../../js/game/npcVoice.js';

test('someone keeps their voice, of their sex, and a crowd sounds like a crowd', () => {
    assert.deepEqual(ttsVoiceFor(1234, true), ttsVoiceFor(1234, true));
    const used = new Set(), sounds = new Set();
    for (let i = 1; i <= 400; i++) {
        const female = i % 2 === 0, V = ttsVoiceFor(i * 7919, female);
        assert.ok((female ? TTS_VOICES.f : TTS_VOICES.m).includes(V.voice), V.voice);
        assert.ok(V.speed >= 0.8 && V.speed <= 1.25);
        assert.ok(female ? V.detune >= 0.98 : V.detune <= 1.02, `${V.detune}`);
        used.add(V.voice);
        sounds.add(`${V.voice}/${V.speed}/${V.detune.toFixed(3)}`);
    }
    assert.equal(used.size, TTS_VOICES.f.length + TTS_VOICES.m.length, `${used.size} voices used`);
    assert.ok(sounds.size > 300, `${sounds.size} sounds`);   // (8 voices: pace and pitch tell them apart)
    assert.equal(ttsVoiceFor(KAJ_SEED, false).voice, 'Leo');
});

test('the operator is Bella and no caller ever is', () => {
    assert.equal(roleVoice('op', 5, true).voice, 'Bella');
    for (let s = 1; s < 500; s++) assert.notEqual(roleVoice('caller', s, true).voice, 'Bella');
});

test('long lines go a sentence at a time, the first by itself', () => {
    assert.deepEqual(splitLine('Hi there.'), ['Hi there.']);
    const long = 'Nine one one, what is your emergency? Somebody just shot a guy outside the gas station. He is in a red truck. Please hurry.';
    const parts = splitLine(long);
    assert.equal(parts[0], 'Nine one one, what is your emergency?');
    assert.ok(parts.length >= 2 && parts.every((p) => p.length <= 90));
    assert.equal(parts.join(' '), long);
    assert.match(ttsUrl('a b', { voice: 'af_bella', speed: 1.05 }, true), /^\/api\/tts\?voice=af_bella&speed=1\.05&p=1&text=a%20b$/);
});

test('with the server\'s voices: said through the game\'s audio, from where they stand; no model: the old voice', async () => {
    const nodes = [];
    const node = (extra = {}) => { const n = Object.assign({ connect() {}, disconnect() {}, gain: { value: 1, setTargetAtTime(v) { this.value = v; } }, pan: { value: 0, setTargetAtTime(v) { this.value = v; } } }, extra); nodes.push(n); return n; };
    const ctx = { state: 'running', currentTime: 0, destination: {}, createGain: () => node(), createStereoPanner: () => node(), createBufferSource: () => node({ playbackRate: { value: 1 }, start() {}, stop() {} }), decodeAudioData: async () => ({ duration: 1 }) };
    const fetched = [];
    globalThis.fetch = async (url) => { fetched.push(url); return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) }; };
    const kokoro = { ok: true };
    const synth = { speaking: false, pending: false, getVoices: () => [], cancel() {}, speak() { throw new Error('should not use the browser voice'); } };
    const V = new NpcVoices({ synth, Utterance: class { constructor(t) { this.text = t; } }, AudioCtor: null, storage: null, ctx: () => ctx, kokoro });
    V.update({ x: 0, z: 0, rx: 1, rz: 0 });
    assert.ok(V.say('Hey, you got a light?', { seed: 77, female: true, priority: true, pos: { x: 5, z: 0 } }));
    assert.equal(V.last.engine, 'kokoro');
    assert.ok(V.speaking, 'speaking while it is fetched');
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(TTS_VOICES.f.includes(new URLSearchParams(fetched[0].split('?')[1]).get('voice')), fetched[0]);
    assert.ok(nodes.some((n) => n.pan.value > 0.5), 'panned to the right, where they are');
    // a server with no model: the browser's voice from then on
    globalThis.fetch = async () => ({ ok: false, status: 501 });
    const said = [];
    synth.getVoices = () => [{ name: 'Microsoft Zira', lang: 'en-US' }];
    synth.speak = (u) => said.push(u);
    V._load();
    V.stop();
    assert.ok(V.say('Never mind.', { seed: 78, female: true, priority: true }));
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(kokoro.ok, false);
    assert.equal(said[0] && said[0].text, 'Never mind.');
    delete globalThis.fetch;
});
