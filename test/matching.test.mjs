import assert from 'node:assert/strict';
import { test } from 'node:test';
import uFuzzy from '../src/uFuzzy.mjs';

test('split trims punctuation at both ends and merges consecutive separators (#4)', () => {
	const uf = new uFuzzy();

	assert.deepEqual(uf.split('  ...T.M.N.T.  '), ['t', 'm', 'n', 't']);
	assert.deepEqual(uf.split(' /File__ name...JS!'), ['file', 'name', 'js']);
	assert.deepEqual(uf.filter(['TMNT', 'T.M.N.T', 'T M N', 'Teenage Mutant Ninja Turtles'], 'T.M.N.T.'), [0, 1, 3]);
});

test('mixed letters and numbers stay together even for strict prefix searches (#9, #16)', () => {
	const uf = new uFuzzy({ interLft: 2 });
	const haystack = ['Back to the future 631', 'K6', 'k 6', 'UK: CW3 5BQ', 'CW 3 5 BQ'];

	assert.deepEqual(uf.split('CW3 5BQ k6'), ['cw3', '5bq', 'k6']);
	assert.deepEqual(uf.filter(haystack, 'cw3 5bq'), [3]);
	assert.deepEqual(uf.filter(haystack, 'k6'), [1]);
	assert.deepEqual(new uFuzzy().filter(haystack, 'k6'), [1]);
});

test('custom splits can keep compound terms or separate letters from digits', () => {
	const uf = new uFuzzy({ interSplit: '\\s+', intraSplit: '[a-z]\\d' });

	assert.deepEqual(uf.split(' File-Name v12   a3 '), ['file-name', 'v', '12', 'a', '3']);
	assert.deepEqual(uf.filter(['file name', 'file-name'], 'file-name'), [1]);
});

test('metacharacters retained by custom splitting are literal in both matching modes', () => {
	for (const intraMode of [0, 1]) {
		const uf = new uFuzzy({ interSplit: '\\s+', intraMode });
		const haystack = ['C++', 'C#', 'C', '.NET', 'XNET', 'List<T>[]', 'List<T>'];

		assert.deepEqual(uf.search(haystack, 'C++')[0], [0]);
		assert.deepEqual(uf.filter(haystack, '.NET'), [3]);
		assert.deepEqual(uf.search(haystack, 'List<T>[]')[1].ranges, [[0, 9]]);
	}
});

test('MultiInsert keeps escaped punctuation intact when highlighting and refining', () => {
	const uf = new uFuzzy({ interSplit: '\\s+', intraIns: 1 });
	const [idxs, info] = uf.search(['C+x+', 'Cxx', 'C+x+ C++'], 'C++');

	assert.deepEqual(idxs, [0, 2]);
	assert.deepEqual(info.ranges, [[0, 2, 3, 4], [5, 8]]);
	assert.deepEqual(info.intraIns, [1, 0]);
});

test('spaces inserted by intraSplit stay literal when only commas separate terms', () => {
	const uf = new uFuzzy({ interSplit: ',', intraSplit: '[a-z]\\d' });
	const [idxs, info] = uf.search(['v 2 beta', 'v2 beta'], 'v2,beta');

	assert.deepEqual(uf.split('v2,beta'), ['v 2', 'beta']);
	assert.deepEqual(idxs, [0]);
	assert.deepEqual(info.cases, [2]);
});

test('adjacent separators do not introduce empty search terms', () => {
	const uf = new uFuzzy({ interSplit: ',' });

	assert.deepEqual(uf.split('one,,two'), ['one', 'two']);
	assert.deepEqual(uf.search(['one', 'one two'], 'one,,two')[1].terms, [2]);
});

test('MultiInsert requires every character in order and applies the limit per gap', () => {
	const haystack = ['cat', 'scat', 'catch', 'vacate', 'cart', 'chapter', 'outcast', 'cobalt', 'combat', 'cta', 'ct', 'cut'];

	assert.deepEqual(new uFuzzy().filter(haystack, 'cat'), [0, 1, 2, 3]);
	assert.deepEqual(new uFuzzy({ intraIns: 1 }).filter(haystack, 'cat'), [0, 1, 2, 3, 4, 5, 6]);
	assert.deepEqual(new uFuzzy({ intraIns: 2 }).filter(haystack, 'cat'), [0, 1, 2, 3, 4, 5, 6, 7]);
});

test('intraChars controls which insertions may cross punctuation and spaces (#5)', () => {
	const haystack = ['Super Mario', 'Super-Man', 'super_man', 'superman', 'Super  Mario'];

	assert.deepEqual(new uFuzzy({ intraIns: 1 }).filter(haystack, 'superma'), [3]);
	assert.deepEqual(new uFuzzy({ intraIns: 1, intraChars: '[\\w-]' }).filter(haystack, 'superma'), [1, 2, 3]);
	assert.deepEqual(new uFuzzy({ intraIns: 1, intraChars: '[a-z\\d ]' }).filter(haystack, 'superma'), [0, 3]);
});

test('unlimited insertions can span words when intraChars permits spaces', () => {
	const haystack = ['tractors are late', 'tractors were late', 'cart'];
	const uf = new uFuzzy({ intraIns: Infinity, intraChars: '[a-z ]' });
	const [idxs, info] = uf.search(haystack, 'cat');

	assert.deepEqual(idxs, [0, 1, 2]);
	assert.deepEqual(info.ranges[0], [3, 4, 9, 10, 15, 16]);
	assert.equal(info.intraIns[0], 10);
});

test('interIns limits the gap between terms, including the separator itself', () => {
	const haystack = ['whereis', 'where is', 'where----is', 'where-----is', 'where have blah wisdom', 'is where'];

	assert.deepEqual(new uFuzzy().filter(haystack, 'where is'), [0, 1, 2, 3, 4]);
	assert.deepEqual(new uFuzzy({ interIns: 0 }).filter(haystack, 'where is'), [0]);
	assert.deepEqual(new uFuzzy({ interIns: 1 }).filter(haystack, 'where is'), [0, 1]);
	assert.deepEqual(new uFuzzy({ interIns: 4 }).filter(haystack, 'where is'), [0, 1, 2]);
});

test('interChars can limit gaps to whitespace and punctuation', () => {
	const uf = new uFuzzy({ interChars: '[^a-z\\d]' });
	const haystack = ['ab', 'a _- b', 'a.B', 'aXb', 'a2b'];

	assert.deepEqual(uf.filter(haystack, 'a b'), [0, 1, 2]);
});

test('apostrophes stay inside words; contraction suffixes must be attached (#23)', () => {
	const uf = new uFuzzy({ intraIns: 1 });

	assert.deepEqual(uf.split("It's D'Angelo's"), ["it's", "d'angelo's"]);
	assert.deepEqual(uf.filter(["it's", 'its', 'it seems', "it 's", "it'xs"], "it's"), [0]);
	assert.deepEqual(uf.filter(["D'Angelo", 'D Angelo', 'Dangelo'], "d'angelo"), [0]);
	assert.deepEqual(uf.filter(["we'll", "we'xlxl", 'we all'], "we'll"), [0]);
});

test('a missing apostrophe can be matched as an insertion (#23)', () => {
	const haystack = ["everybody's", 'everybody s'];
	const uf = new uFuzzy({ intraIns: 1 });
	const [idxs, info] = uf.search(haystack, 'everybodys');

	assert.deepEqual(new uFuzzy().filter(haystack, 'everybodys'), []);
	assert.deepEqual(idxs, [0]);
	assert.deepEqual(info.intraIns, [1]);
	assert.deepEqual(info.ranges, [[0, 9, 10, 11]]);
});

test('intraFilt sees each term, normalized match and offset and can discard a whole row', () => {
	const calls = [];
	const uf = new uFuzzy({
		intraIns: 1,
		intraFilt(term, match, index) {
			calls.push([term, match, index]);
			return match.length - term.length <= 1;
		},
	});
	const haystack = ['a Chapter', 'a Cart'];
	const [idxs, info, order] = uf.search(haystack, 'A Cat');

	assert.deepEqual(idxs, [0, 1]);
	assert.deepEqual(calls, [['a', 'a', 0], ['cat', 'chapt', 2], ['a', 'a', 0], ['cat', 'cart', 2]]);
	assert.deepEqual(info.idx, [1]);
	assert.deepEqual(info.ranges, [[0, 1, 2, 4, 5, 6]]);
	assert.deepEqual(order, [0]);
});
