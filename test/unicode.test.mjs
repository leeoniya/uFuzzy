import assert from 'node:assert/strict';
import { test } from 'node:test';
import uFuzzy from '../src/uFuzzy.mjs';

const unicode = {
	unicode: true,
	interSplit: "[^\\p{L}\\d']+",
	intraSplit: '\\p{Ll}\\p{Lu}',
	intraBound: '\\p{L}\\d|\\d\\p{L}|\\p{Ll}\\p{Lu}',
	intraChars: "[\\p{L}\\d']",
	intraContr: "'\\p{L}{1,2}\\b",
};

test('alpha extends splitting and matching to both cases of the alphabet (#35, #36)', () => {
	const uf = new uFuzzy({ alpha: 'a-zæøå', interLft: 1 });
	const haystack = ['Ål', 'blåål', 'al', 'må være steinrøys'];

	assert.deepEqual(uf.split('ÆØÅ blåÅl', true), ['ÆØÅ', 'blå', 'Ål']);
	assert.deepEqual(uf.filter(haystack, 'ål'), [0, 1]);
	assert.deepEqual(uf.search(haystack, 'ål')[1].idx, [0]);
	assert.deepEqual(uf.filter(haystack, 'MÅ VÆRE STEINRØYS'), [3]);
});

test('alpha extends loose boundaries at case changes and after digits', () => {
	const uf = new uFuzzy({ alpha: 'a-zæøå', interLft: 1 });
	const [, info] = uf.search(['blåål', 'blåÅl', '2Ål', '2ål'], 'ål');

	assert.deepEqual(info.idx, [1, 2, 3]);
	assert.deepEqual(info.interLft1, [1, 1, 1]);
});

test('strict boundaries recognize complete words in the configured alphabet', () => {
	const uf = new uFuzzy({ alpha: 'a-zа-яё', interLft: 2, interRgt: 2 });
	const haystack = ['Безумный Макс (1979)', 'Безумный Макс', 'суперМакс', 'Максим', 'фильм_Макс'];

	assert.deepEqual(uf.filter(haystack, 'Макс'), [0, 1, 4]);
	assert.deepEqual(uf.search(haystack, '"Безумный Макс"')[1].ranges, [[0, 13], [0, 13]]);
});

test('the legacy letters option still accepts a mixed Latin and Cyrillic alphabet', () => {
	const uf = new uFuzzy({ letters: 'a-zа-яё', intraIns: 1 });

	assert.deepEqual(uf.split('File_ЁЖ-42'), ['file', 'ёж', '42']);
	assert.deepEqual(uf.filter(['сказать', 'который', 'ска зать'], 'СКЗАТЬ'), [0]);
});

test('custom case conversion applies to the alphabet and unquoted terms', () => {
	const uf = new uFuzzy({
		alpha: 'a-ziığ',
		toUpper: str => str.toLocaleUpperCase('tr'),
		toLower: str => str.toLocaleLowerCase('tr'),
	});

	assert.deepEqual(uf.split('İzmir Iğdır "İzmir"'), ['izmir', 'ığdır', '"İzmir"']);
});

test('refinement uses original offsets even if case folding expands the gap', () => {
	const uf = new uFuzzy({ interLft: 1, interRgt: 1 });
	const [, info] = uf.search(['bobcat İ cat'], 'cat');

	assert.deepEqual(info.start, [9]);
	assert.deepEqual(info.ranges, [[9, 12]]);
});

test('a length-changing case fold does not shift the case of subsequent terms', () => {
	const uf = new uFuzzy({ unicode: true, interSplit: '[^\\p{L}\\p{M}]+' });
	const haystack = ['i\u0307 Foo', 'i\u0307 foo', 'Foo i\u0307'];
	const [idxs, info] = uf.search(haystack, 'İ Foo', 2);

	assert.deepEqual(idxs, [0, 1, 2]);
	assert.deepEqual(info.cases, [1, 0, 1]);
});

test('the Unicode flag enables property escapes; the split rules determine the alphabet (#66)', () => {
	assert.deepEqual(new uFuzzy({ unicode: true }).split('æøå'), []);
	const uf = new uFuzzy(unicode);

	assert.deepEqual(uf.split('ÆØÅ который 中文 123'), ['æøå', 'который', '中文', '123']);
	assert.deepEqual(uf.split('одинДва', true), ['один', 'Два']);
});

test('the README Unicode recipe matches CJK and Arabic and preserves UTF-16 offsets (#14, #32)', () => {
	const uf = new uFuzzy(unicode);
	const haystack = ['测试数据', 'input autofocus - Google 搜索', '📍搜索', 'مرحبا بالعالم'];
	const [idxs, info] = uf.search(haystack, '搜索');

	assert.deepEqual(idxs, [1, 2]);
	assert.deepEqual(info.ranges, [[25, 27], [2, 4]]);
	assert.deepEqual(uf.filter(haystack, 'مرحبا'), [3]);
});

test('exclusions use the configured Unicode characters and case folding (#32)', () => {
	const uf = new uFuzzy(unicode);
	const haystack = ['搜索', '搜索 结果', '搜索 тест', 'тест'];

	assert.deepEqual(uf.search(haystack, '搜索 -结果 -ТЕСТ')[0], [0]);
	assert.deepEqual(uf.search(haystack, '-ТЕСТ'), [[0, 1], null, null]);
});

test('latinize accepts a single needle or an array without changing the original strings (#22)', () => {
	const haystack = Object.freeze(['Crème brûlée', 'café', 'déjà vu', '東京 😃']);
	const plain = uFuzzy.latinize(haystack);

	assert.deepEqual(plain, ['Creme brulee', 'cafe', 'deja vu', '東京 😃']);
	assert.equal(uFuzzy.latinize('BRÛLÉE'), 'BRULEE');
	assert.deepEqual(new uFuzzy().filter(plain, uFuzzy.latinize('brulée')), [0]);
});

test('latinize preserves case across extended European diacritics (#48, #76, 9bcdc09)', () => {
	assert.equal(uFuzzy.latinize('Zażółć gęślą jaźń'), 'Zazolc gesla jazn');
	assert.equal(uFuzzy.latinize('Příliš žluťoučký kůň'), 'Prilis zlutoucky kun');
	assert.equal(uFuzzy.latinize('Ångström Øresund İstanbul ı'), 'Angstrom Oresund Istanbul i');
	assert.equal(uFuzzy.latinize('Țară Ştiință ĂŰ'), 'Tara Stiinta AU');
	assert.equal(uFuzzy.latinize('ĢĶĻŅ čćđ Ǎǐǒǔ ő ŴŸŷ Ŕř'), 'GKLN ccd Aiou o WYy Rr');
	assert.equal(uFuzzy.latinize('KLAIPĖDA Klaipėda'), 'KLAIPEDA Klaipeda');
});
