import assert from 'node:assert/strict';
import { test } from 'node:test';
import uFuzzy from '../src/uFuzzy.mjs';

const single = new uFuzzy({ intraMode: 1 });

test('the README SingleError needles all match example, including partial terms (#2)', () => {
	for (const needle of ['example', 'examplle', 'exemple', 'exmaple', 'exmple', 'xamp', 'xmap'])
		assert.deepEqual(single.filter(['example'], needle), [0], needle);

	assert.deepEqual(single.filter(['extra maple', 'exaamplle', 'exomplo'], 'example'), []);
});

test('each term gets its own error, not two errors in one term', () => {
	const haystack = ['blue pants', 'blue pant', 'blue paints', 'blue pints', 'blue pint', 'pants blue'];
	const [idxs, info] = single.search(haystack, 'bleu pants');

	assert.deepEqual(idxs, [0, 1, 2, 3]);
	assert.deepEqual(info.chars, [5, 0, 0, 0]);
	assert.deepEqual(info.intraIns, [0, 0, 1, 0]);
	assert.deepEqual(info.ranges, [[0, 4, 5, 10], [0, 4, 5, 9], [0, 4, 5, 11], [0, 4, 5, 10]]);
});

for (const [option, match] of [
	['intraSub', 'exemple'],
	['intraTrn', 'exmaple'],
	['intraDel', 'exmple'],
	['intraIns', 'exampple'],
]) {
	test(`SingleError enables ${option} by default and respects an explicit zero (#51)`, () => {
		const disabled = new uFuzzy({ intraMode: 1, [option]: 0 });
		const haystack = [match, 'example'];

		assert.deepEqual(single.filter(haystack, 'example'), [0, 1]);
		assert.deepEqual(disabled.filter(haystack, 'example'), [1]);
	});
}

test('one- and two-character terms must be exact', () => {
	assert.deepEqual(single.filter(['a', 'b', ''], 'a'), [0]);
	assert.deepEqual(single.filter(['ab', 'a', 'b', 'ba', 'ac', 'axb'], 'ab'), [0]);
});

test('three-character terms only allow a swap of the last two letters', () => {
	const haystack = ['cat', 'cta', 'act', 'cut', 'ct', 'cart'];
	assert.deepEqual(single.filter(haystack, 'cat'), [0, 1]);
	assert.deepEqual(new uFuzzy({ intraMode: 1, intraTrn: 0 }).filter(haystack, 'cat'), [0]);
});

test('four-character terms also allow an insertion but not a substitution or omission (#11, #53)', () => {
	const haystack = ['blue', 'bleu', 'blxue', 'blxe', 'ble', 'lbue'];
	assert.deepEqual(single.filter(haystack, 'blue'), [0, 1, 2]);
	assert.deepEqual(new uFuzzy({ intraMode: 1, intraIns: 0 }).filter(haystack, 'blue'), [0, 1]);
	assert.deepEqual(single.filter(['Nicholas'], 'Nick'), []);
	assert.deepEqual(single.filter(['Nicholas'], 'Nicko'), [0]);
});

test('repeated letters cannot create an empty alternative that matches everything (#27)', () => {
	const uf = new uFuzzy({ intraMode: 1, intraTrn: 1 });
	const haystack = ['', 'unrelated', 'qq', 'qqq', 'aqq', 'bff'];

	assert.deepEqual(uf.search(haystack, 'qqq', true)[0], [3]);
	assert.deepEqual(uf.search(haystack, 'aqq', true)[0], [4]);
	assert.deepEqual(uf.search(haystack, 'dcc', true)[0], []);
});

test('long terms allow errors at the end unless intraSlice protects the suffix (#11)', () => {
	const haystack = ['planet', 'planex', 'plane', 'plxnet', 'blanet'];
	const protectedEnds = new uFuzzy({ intraMode: 1, intraSlice: [1, -1] });

	assert.deepEqual(single.filter(haystack, 'planet'), [0, 1, 2, 3]);
	assert.deepEqual(protectedEnds.filter(haystack, 'planet'), [0, 3]);
});

test('intraSlice can allow a first-character error without relaxing short terms (#39)', () => {
	const haystack = ['Fireball Test'];
	const uf = new uFuzzy({ intraMode: 1, intraSlice: [0, Infinity] });

	assert.deepEqual(single.filter(haystack, 'Direball'), []);
	assert.deepEqual(uf.filter(haystack, 'Direball'), [0]);
	assert.deepEqual(uf.filter(haystack, 'Dire'), []);
});

test('intraRules can relax just the file extension after splitting (#44, #62)', () => {
	const uf = new uFuzzy({
		intraMode: 1,
		intraRules: term => ({
			intraSlice: [1, Infinity],
			intraIns: 0,
			intraSub: 0,
			intraTrn: 0,
			intraDel: term === 'jls' ? 1 : 0,
		}),
	});
	const haystack = ['FileName.js', 'FileNam.js', 'FileName.jls'];

	assert.deepEqual(single.filter(haystack, 'FileName.jls'), [2]);
	assert.deepEqual(uf.filter(haystack, 'FileName.jls'), [0, 2]);
});

test('even long numeric terms require exact digits (#50)', () => {
	const haystack = ['123456', '12346', '123546', '123956', '1230456', 'part1234567'];
	assert.deepEqual(single.filter(haystack, '123456'), [0, 5]);
});

test('a typo in a word does not make its contraction optional (#23)', () => {
	const haystack = ["everybody's", 'everybody', 'everybody says', "everybody'll", "everybody 's"];
	assert.deepEqual(single.filter(haystack, "evrybody's"), [0]);
});
