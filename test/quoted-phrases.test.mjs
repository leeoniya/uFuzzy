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
