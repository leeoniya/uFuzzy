import assert from 'node:assert/strict';
import { test } from 'node:test';
import uFuzzy from '../src/uFuzzy.mjs';

test('eexxaacctt is an ordinary search term in any case', () => {
	const uf = new uFuzzy();

	assert.deepEqual(uf.search(['orders'], 'eexxaacctt')[0], []);
	assert.deepEqual(uf.search(['orders', 'eexxaacctt'], 'EEXXAACCTT')[0], [1]);
	assert.deepEqual(uf.split('eexxaacctt "Two Words"'), ['eexxaacctt', '"Two Words"']);
});

test('quoted phrases stay separate from adjacent words and phrases', () => {
	const uf = new uFuzzy();

	assert.deepEqual(uf.split('foo"bar"'), ['foo', '"bar"']);
	assert.deepEqual(uf.split('"foo""Bar Baz"qux'), ['"foo"', '"Bar Baz"', 'qux']);
	assert.deepEqual(uf.filter(['foo bar baz', 'foo bar and baz'], 'foo"bar baz"'), [0]);
});

for (const intraMode of [0, 1]) {
	test(`quoted contractions stay literal in intraMode ${intraMode}`, () => {
		const uf = new uFuzzy({ intraMode, intraIns: 1 });
		const haystack = ["Assassin's Creed II", 'Assassin Creed', "King's Quest", 'King Quest'];
		const [idxs, info] = uf.search(haystack, `"Assassin's Creed"`);

		assert.deepEqual(idxs, [0]);
		assert.deepEqual(info.ranges, [[0, 16]]);
		assert.deepEqual(info.chars, [16]);
		assert.deepEqual(uf.filter(haystack, `"King's"`), [2]);
	});
}

test('only exclusions outside quoted phrases remove results', () => {
	const uf = new uFuzzy();
	const haystack = ['unlimited if -1', 'unlimited if empty', 'if -1 unlimited', 'unlimited if -1 (legacy)'];

	assert.deepEqual(uf.search(haystack, '"if -1"')[0], [0, 2, 3]);
	assert.deepEqual(uf.search(haystack, '"if -1" unlimited -legacy', 2)[0], [2, 0]);
	assert.deepEqual(uf.search(haystack, 'unlimited -"if -1"')[0], [1]);
});

test('quoted phrases work with a Cyrillic-only alphabet', () => {
	const uf = new uFuzzy({ alpha: 'а-яё' });

	assert.deepEqual(uf.split('"привет"'), ['"привет"']);
	assert.deepEqual(uf.filter(['привет мир'], '"привет"'), [0]);
});

test('case conversion and camel-case splitting apply only outside quotes', () => {
	const uf = new uFuzzy();
	const needle = 'oneTwo "ThreeFour Five" sixSeven';

	assert.deepEqual(uf.split(needle), ['onetwo', '"ThreeFour Five"', 'sixseven']);
	assert.deepEqual(uf.split(needle, true), ['one', 'Two', '"ThreeFour Five"', 'six', 'Seven']);
});
