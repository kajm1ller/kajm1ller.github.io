import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceLang, voiceRate } from '../../js/game/phoneCall.js';

test('911 and police radio: the operator / dispatcher never shares a voice with a caller or a unit', () => {
    for (const base of [null, 'zh-CN']) {
        for (let seed = 1; seed < 2000; seed += 13) {
            const op = voiceLang('op', base, seed);
            assert.notEqual(voiceLang('caller', base, seed), op, `caller seed ${seed} (${base})`);
            assert.notEqual(voiceLang('unit', base, seed), op, `unit seed ${seed} (${base})`);
            assert.ok(voiceRate('caller', seed % 2 === 0, seed) >= 0.97 && voiceRate('unit', false, seed) >= 0.97, 'never slowed down');
        }
    }
    assert.equal(voiceLang('op', 'zh-CN'), 'zh-CN');
    assert.equal(voiceLang('caller', 'zh-CN', 3), 'zh-TW');
    assert.equal(voiceLang('op', null), 'en');
});
