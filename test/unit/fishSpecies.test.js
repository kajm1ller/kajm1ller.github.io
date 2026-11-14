import test from 'node:test';
import assert from 'node:assert/strict';
import { FISH, FISH_COUNT, RARITIES, BAITS, pondPool, pickBite, rollCatch, biteWeight, timeOfDay } from '../../js/game/fishSpecies.js';

test('fish: 2000 species, each a unique name and sensible stats', () => {
    assert.equal(FISH.length, FISH_COUNT);
    assert.equal(FISH_COUNT, 2000);
    const names = new Set(FISH.map((f) => f.name));
    assert.equal(names.size, 2000, 'names are unique');
    for (const f of FISH) {
        assert.ok(f.cm[0] > 0 && f.cm[1] > f.cm[0], `${f.name} size range`);
        assert.ok(f.depth[1] > f.depth[0], `${f.name} depth range`);
        assert.ok(f.baits.length >= 1 && f.baits.every((b) => BAITS.includes(b)), `${f.name} baits`);
        assert.ok(f.fight.strength > 0 && f.fight.strength <= 1 && f.fight.stamina > 0 && f.fight.stamina <= 1);
        assert.ok(RARITIES[f.tier] && RARITIES[f.tier].id === f.rarity);
    }
});

test('fish: rarer tiers are fewer, and there are some of each', () => {
    const counts = [0, 0, 0, 0, 0];
    for (const f of FISH) counts[f.tier]++;
    for (let t = 0; t < 4; t++) assert.ok(counts[t] > counts[t + 1], `tier ${t} (${counts[t]}) outnumbers tier ${t + 1} (${counts[t + 1]})`);
    assert.ok(counts[4] >= 10, `some legendaries (${counts[4]})`);
});

test('fish: a pond has its own pool; what bites depends on bait, depth and time', () => {
    const a = pondPool(123), b = pondPool(98765);
    assert.ok(a.length > 80 && b.length > 80);
    assert.deepEqual(pondPool(123), a, 'the same pond keeps its fish');
    const overlap = a.filter((id) => b.includes(id)).length;
    assert.ok(overlap < a.length * 0.5, 'different ponds hold mostly different fish');
    // a catfish-type at night on stinkbait beats the same at noon on a fly
    const cat = FISH.find((f) => f.family === 'catfish' && f.time === 'night' && f.baits.includes('stinkbait'));
    assert.ok(biteWeight(cat, 'stinkbait', cat.depth[0] + 0.2, 23) > biteWeight(cat, 'fly', cat.depth[0] + 0.2, 13) * 5);
    // something bites, deterministically for a given roll
    let s = 1;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const f = pickBite(a, 'worm', 2, 12, rnd);
    assert.ok(f && a.includes(f.id));
    assert.equal(timeOfDay(6), 'dawn');
    assert.equal(timeOfDay(23), 'night');
});

test('fish: a catch is within the species size range with a weight and a value', () => {
    for (const f of [FISH[0], FISH[777], FISH[1999]]) {
        for (let i = 0; i < 50; i++) {
            const c = rollCatch(f);
            assert.ok(c.cm >= f.cm[0] - 0.05 && c.cm <= f.cm[1] + 0.05);
            assert.ok(c.kg > 0 && c.value >= f.minPrice);
        }
    }
});
