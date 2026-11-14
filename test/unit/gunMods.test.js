import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GUNS, GUN_IDS } from '../../js/game/guns.js';
import { ATTACHMENTS, attachmentsFor, effectiveGun, fitAttachment, GUN_PRICES, AMMO_BOXES, FINISHES, statLine, SLOTS } from '../../js/game/gunMods.js';
import { createItem } from '../../js/game/items.js';

test('every gun has a price, its ammo a box, and something to fit', () => {
    for (const id of GUN_IDS) {
        assert.ok(GUN_PRICES[id] > 0, id);
        assert.ok(AMMO_BOXES[GUNS[id].ammo], `${id} ammo`);
        assert.ok(Object.keys(attachmentsFor(GUNS[id])).length >= 1, `${id} takes nothing`);
    }
    for (const a of ATTACHMENTS) assert.ok(SLOTS.includes(a.slot) && a.price > 0 && GUN_IDS.some((id) => a.fits(GUNS[id])), a.id);
    assert.ok(FINISHES.length >= 6);
});

test('attachments change what they say, and nothing fitted is the gun itself', () => {
    const g = GUNS.rifle, s = createItem('rifle');
    assert.equal(effectiveGun(g, s.data), g);
    fitAttachment(g, s, 'mag', 'drum');
    assert.equal(effectiveGun(g, s.data).magSize, 75);
    assert.equal(effectiveGun(g, s.data).model.mag, 'drum');
    fitAttachment(g, s, 'muzzle', 'suppressor');
    const e = effectiveGun(g, s.data);
    assert.equal(e.suppressed, true);
    assert.ok(e.damage < g.damage && e.voice.body === 'suppressed');
    assert.equal(e.id, 'rifle', 'reads through to the definition');
    fitAttachment(g, s, 'mag', null);
    assert.equal(effectiveGun(g, s.data).magSize, 30);
    assert.equal(s.data.mag, 30, 'the magazine is clamped when the drum comes off');
});

test('the same part acts differently on different guns, and only fits where it should', () => {
    const sp = (id) => { const s = createItem(id); fitAttachment(GUNS[id], s, 'muzzle', 'suppressor'); return effectiveGun(GUNS[id], s.data).damage / GUNS[id].damage; };
    assert.ok(sp('pistol') > sp('rifle'));
    assert.equal(fitAttachment(GUNS.shotgun, createItem('shotgun'), 'muzzle', 'suppressor'), false);
    assert.equal(fitAttachment(GUNS.pistol, createItem('pistol'), 'muzzle', 'fullchoke'), false);
    const s = createItem('shotgun');
    assert.ok(fitAttachment(GUNS.shotgun, s, 'barrel', 'slug'));
    const slug = effectiveGun(GUNS.shotgun, s.data);
    assert.equal(slug.pellets, 1);
    assert.ok(slug.range > 150 && slug.damage > 200);
    assert.ok(statLine(slug).accuracy > statLine(GUNS.shotgun).accuracy);
});

test('a finish only changes the paint', () => {
    const s = createItem('ak47');
    s.data.finish = 'gold';
    const e = effectiveGun(GUNS.ak47, s.data);
    assert.equal(e.model.finish, 'gold');
    assert.equal(e.damage, GUNS.ak47.damage);
});
