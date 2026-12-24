import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installLightSkips, keepLights } from '../../js/game/steadyLights.js';

test('dark and out of reach lamps are passed over, the sun never is', () => {
    const c = { ...THREE.ShaderChunk };
    assert.deepEqual(installLightSkips(c), []);
    assert.equal(c.lights_fragment_begin.split('if ( directLight.visible ) RE_Direct(').length - 1, 2);
    assert.equal(c.lights_pars_begin.split('light.visible = false; return;').length - 1, 2);
    assert.match(c.lights_fragment_begin.split('DirectionalLight directionalLight;')[1], /\n\s*RE_Direct\(/);
});

test('a lamp switched off is dark but still a light', () => {
    const s = new THREE.Scene(), l = new THREE.SpotLight(0xffffff, 5);
    s.add(l);
    assert.equal(keepLights(s), 1);
    assert.equal(l.intensity, 5);
    l.visible = false;
    assert.deepEqual([l.visible, l.intensity], [true, 0]);
    assert.equal(keepLights(s), 0);
});
