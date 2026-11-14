import test from 'node:test';
import assert from 'node:assert/strict';
import { toChinese, transliterate, chineseMode } from '../../js/game/chineseMode.js';

const hasLatinWord = (s) => /[A-Za-z]{2,}/.test(s);

test('Chinese Mode: the game\'s own words and phrases', () => {
    assert.equal(toChinese('Dev menu'), '开发者菜单');
    assert.equal(toChinese('Chinese Mode'), '中国模式');
    assert.equal(toChinese('Join multiplayer'), '加入多人游戏');
    assert.equal(toChinese('STOP'), '停');
    assert.equal(toChinese('SPEED LIMIT'), '限速');
    assert.equal(toChinese('McDonald\'s'), '麦当劳');
    assert.equal(toChinese('Taco Bell'), '塔可钟');
});

test('Chinese Mode: keys, numbers and money stay as they are', () => {
    assert.equal(toChinese('(E) Enter Honda Civic'), '(E) 进入本田思域');
    assert.ok(toChinese('Press A / D to steer').includes('A / D'));
    assert.equal(toChinese('$1,000'), '$1,000');
    assert.equal(toChinese('X: -120.10'), 'X: -120.10');
    assert.ok(toChinese('Cigarettes coming down 0:39').endsWith('0:39'));
});

test('Chinese Mode: streets and names come out in Chinese characters', () => {
    assert.equal(toChinese('Brookwood Drive'), '布鲁克伍德路');
    assert.equal(toChinese('N Main St'), '北梅恩街');
    assert.ok(/^[㐀-鿿]+$/.test(transliterate('Rhinelander')));
    for (const s of ['Gypsy Lane Road', 'Howard\'s Club H', 'PUNX', 'Wooster Street', 'I walked to the store and they were closed.']) {
        assert.ok(!hasLatinWord(toChinese(s).replace(/\bH\b/, '')), `${s} -> ${toChinese(s)}`);
    }
});

test('Chinese Mode: sentences read without English spacing or doubled spaces', () => {
    const s = toChinese('Hey, what are you doing here?');
    assert.equal(s, '嘿，你在这里做什么？');
    assert.ok(!/ {2}/.test(toChinese('I don\'t know, man. I walked to the store.')));
    assert.equal(toChinese('你好'), '你好');
});

test('Chinese Mode: the switch (no page, no canvas: it only flips and reports)', () => {
    assert.equal(chineseMode.on, false);
    assert.equal(chineseMode.stats().on, false);
});
