import assert from 'node:assert/strict';
import { test } from 'node:test';
import uFuzzy from '../src/uFuzzy.mjs';

test('the README filter, info and sort example agrees with integrated search', () => {
	const uf = new uFuzzy();
	const haystack = ['puzzle', 'Super Awesome Thing (now with stuff!)', 'FileName.js', '/feeding/the/catPic.jpg'];
	const needle = 'feed cat';
	const idxs = uf.filter(haystack, needle);
	const info = uf.info(idxs, haystack, needle);
	const order = uf.sort(info, haystack, needle);

	assert.deepEqual(idxs, [3]);
	assert.deepEqual(info.idx, [3]);
	assert.deepEqual(info.start, [1]);
	assert.deepEqual(info.ranges, [[1, 5, 13, 16]]);
	assert.deepEqual(info.chars, [7]);
	assert.deepEqual(info.interIns, [8]);
	assert.deepEqual(info.terms, [1]);
	assert.deepEqual(order, [0]);
	assert.deepEqual(uf.search(haystack, needle), [idxs, info, order]);
});

test('unsearchable needles abort even with loose boundaries and permutations (#24, #29)', () => {
	const uf = new uFuzzy({ interLft: 1 });

	for (const needle of ['', '  \t\n', '@', '$&@*', '---', '...?!']) {
		assert.deepEqual(uf.split(needle), [], needle);
		assert.equal(uf.filter(['a'], needle), null, needle);
		assert.deepEqual(uf.search(['a'], needle, true), [null, null, null], needle);
	}
});

test('a searchable needle with no matches returns empty indices, not null (#29)', () => {
	const uf = new uFuzzy();

	for (const haystack of [[], ['cat', 'dog']]) {
		assert.deepEqual(uf.filter(haystack, 'fox'), []);
		assert.deepEqual(uf.search(haystack, 'fox')[0], []);
	}
});

test('filter keeps original haystack indices across successive prefix filters (88a7dc1)', () => {
	const uf = new uFuzzy();
	const haystack = ['dog', 'car', 'fox', 'cart', 'cat', 'carpet'];
	const prefix = uf.filter(haystack, 'ca');

	assert.deepEqual(uf.filter(haystack, 'car', prefix), [1, 3, 5]);
	assert.deepEqual(prefix, [1, 3, 4, 5]);
	assert.deepEqual(uf.filter(haystack, 'car', [5, 4, 1]), [5, 1]);
	assert.deepEqual(uf.filter(haystack, 'car', []), []);
});

test('search ranks just the supplied pre-filtered matches', () => {
	const uf = new uFuzzy();
	const haystack = ['cat', 'bobcat', 'dog', 'cat food'];
	const [idxs, info, order] = uf.search(haystack, 'cat', 0, 100, [1, 3]);

	assert.deepEqual(idxs, [1, 3]);
	assert.deepEqual(info.idx, [1, 3]);
	assert.deepEqual(order, [1, 0]);
});

test('search results do not alias the supplied indices or a custom sort buffer', () => {
	const subset = Object.freeze([1, 0]);
	const buffer = Object.freeze([0, 1]);
	const uf = new uFuzzy({ sort: () => buffer });
	const [idxs, info, order] = uf.search(['cat', 'cat food'], 'cat', 0, 10, subset);

	idxs.reverse();
	order.reverse();
	assert.deepEqual(info.idx, [1, 0]);
	assert.deepEqual(subset, [1, 0]);
	assert.deepEqual(buffer, [0, 1]);
});

test('permutations can share a frozen custom sort buffer without accumulating offsets', () => {
	const buffer = Object.freeze([1, 0]);
	const uf = new uFuzzy({ sort: () => buffer });
	const haystack = ['red cat', 'cat red', 'red cats', 'cats red'];
	const [, info, order] = uf.search(haystack, 'red cat', true);

	assert.deepEqual(info.idx, [0, 2, 1, 3]);
	assert.deepEqual(order, [1, 0, 3, 2]);
	order.reverse();
	assert.deepEqual(buffer, [1, 0]);
});

test('empty and exclusion-only searches respect the supplied index subset', () => {
	const uf = new uFuzzy();
	const haystack = ['game', 'game demo', 'server', 'client'];

	assert.deepEqual(uf.search(haystack, 'game', 0, 100, [])[0], []);
	assert.deepEqual(uf.search(haystack, '-demo', 0, 100, []), [[], null, null]);
	assert.deepEqual(uf.search(haystack, '-demo', 2, 100, [3, 1, 0]), [[3, 0], null, null]);
});

test('the default ranking threshold includes 1000 candidates but not 1001', () => {
	const uf = new uFuzzy();
	const haystack = Array(1000).fill('cat');
	const [, info, order] = uf.search(haystack, 'cat');

	assert.equal(info.idx.length, 1000);
	assert.equal(order.length, 1000);
	haystack.push('cat');
	assert.deepEqual(uf.search(haystack, 'cat'), [haystack.map((_, i) => i), null, null]);
});

test('infoThresh counts matches after exclusions but before boundary filtering', () => {
	const uf = new uFuzzy({ interLft: 1 });
	const haystack = ['dog', 'bobcat', 'cat', 'green cat'];

	assert.deepEqual(uf.search(haystack, 'cat', 0, 2), [[1, 2, 3], null, null]);
	assert.deepEqual(uf.search(haystack, 'cat -green', 0, 1), [[1, 2], null, null]);
	const [idxs, info, order] = uf.search(haystack, 'cat -green', 0, 2);
	assert.deepEqual(idxs, [1, 2]);
	assert.deepEqual(info.idx, [2]);
	assert.deepEqual(order, [0]);
});

test('exclusions reject any matching substring, case-insensitively (#21, #25)', () => {
	const uf = new uFuzzy();
	const haystack = ['fruit', 'evergreen fruit', 'fruit watermelon', 'FRUIT salad', 'green', 'pear'];

	assert.deepEqual(uf.search(haystack, 'fruit -GREEN -melon')[0], [0, 3]);
	assert.deepEqual(uf.search(haystack, '-melon fruit -green')[0], [0, 3]);
	assert.deepEqual(uf.search(haystack, '  -green   -MELON'), [[0, 3, 5], null, null]);
	assert.deepEqual(uf.search(haystack, '-fruit -green -pear'), [[], null, null]);
});

test('a hyphen inside a word separates positive terms rather than excluding one', () => {
	const uf = new uFuzzy();
	const haystack = ['red', 'red-hot', 'red hot', 'hot red'];

	assert.deepEqual(uf.search(haystack, 'red-hot')[0], [1, 2]);
	assert.deepEqual(uf.search(haystack, 'red -hot')[0], [0]);
});

test('quoted exclusions treat punctuation and spaces literally (#46)', () => {
	const uf = new uFuzzy();
	const haystack = ['C', 'C#', 'C++', 'C/C++', 'c++ guide', 'C quick start', 'C quick new start'];

	assert.deepEqual(uf.search(haystack, '-"C++"'), [[0, 1, 5, 6], null, null]);
	assert.deepEqual(uf.search(haystack, 'c -"c++" -"quick start"')[0], [0, 1, 6]);
});

test('punctuation in an unquoted exclusion is stripped, not interpreted as a regexp (#56)', () => {
	const uf = new uFuzzy({ intraChars: '.' });
	const haystack = ['space case)', 'space case', 'case space', 'case space)'];

	assert.deepEqual(uf.search(haystack, 'spac ca -)', true)[0], [0, 1, 2, 3]);
	assert.deepEqual(uf.search(haystack, 'spac ca -")"', true)[0], [1, 2]);
	assert.deepEqual(uf.search(['red blue', 'red'], 'red -bl)ue')[0], [1]);
});

test('out-of-order search ranks each permutation separately and keeps the first match per row', () => {
	const uf = new uFuzzy();
	const haystack = ['cat x taco', 'taco cat taco', 'taco', 'cat taco', 'taco cat', 'tacocat'];
	const [idxs, info, order] = uf.search(haystack, 'taco cat', 2);

	assert.deepEqual(uf.search(haystack, 'taco cat')[0], [1, 4, 5]);
	assert.deepEqual(idxs, [1, 4, 5, 0, 3]);
	assert.deepEqual(info.idx, idxs);
	assert.deepEqual(info.ranges, [[0, 4, 5, 8], [0, 4, 5, 8], [0, 7], [0, 3, 6, 10], [0, 3, 4, 8]]);
	assert.deepEqual(order, [1, 0, 2, 4, 3]);
	assert.deepEqual(uf.search(haystack, 'taco cat', 2, 4), [idxs, null, null]);
});

test('search preserves permutation order and duplicate positions in a frozen subset', () => {
	const uf = new uFuzzy();
	const haystack = ['a bb ccc', 'a ccc bb', 'bb a ccc', 'bb ccc a', 'ccc a bb', 'ccc bb a'];
	const subset = Object.freeze([3, 1, 4, 0, 5, 2, 1]);
	const [idxs, info, order] = uf.search(haystack, 'a bb ccc', 3, 10, subset);

	assert.deepEqual(idxs, [0, 2, 4, 1, 1, 3, 5]);
	assert.deepEqual(info.idx, idxs);
	assert.deepEqual(order, [0, 1, 2, 3, 4, 5, 6]);
});

test('a rejected permutation does not hide a later valid match or inflate the threshold', () => {
	const uf = new uFuzzy({ interLft: 1, interRgt: 1 });
	const haystack = ['Warhammer 40,000: Dawn of War - Dark Crusade', 'War of the Roses', 'Warhorse of Troy', 'The Art of War'];
	const [idxs, info, order] = uf.search(haystack, 'War of', 2, 4);

	assert.deepEqual(idxs, [0, 1, 2, 3]);
	assert.deepEqual(order.map(i => info.idx[i]), [1, 3, 0]);
	assert.deepEqual(info.ranges[info.idx.indexOf(0)], [23, 25, 26, 29]);
	assert.deepEqual(uf.search(haystack, 'War of', 2, 3), [idxs, null, null]);
	assert.deepEqual(uf.search(haystack, 'War of -crusade', 2)[1].idx, [1, 3]);
});

test('rejected rows can skip permutations and rank only once after acceptance', () => {
	const uf = new uFuzzy({ interRgt: 1 });
	const haystack = ['Warhammer: Dawn of War', 'Warhammer: Dawn of War, Dawn of War'];
	const [idxs, info, order] = uf.search(haystack, 'War Dawn of', 3);

	assert.deepEqual(idxs, [0, 1]);
	assert.deepEqual(info.idx, [1, 0]);
	assert.deepEqual(order, [0, 1]);
});

test('out-of-order search rewards exact case within each permutation', () => {
	const uf = new uFuzzy();
	const haystack = ['cat dog', 'Cat Dog', 'Dog Cat', 'dog cat'];
	const [idxs, info, order] = uf.search(haystack, 'Cat Dog', 2);

	assert.deepEqual(idxs, [0, 1, 2, 3]);
	assert.deepEqual(info.cases, [0, 2, 2, 0]);
	assert.deepEqual(order, [1, 0, 2, 3]);
});

test('preserving case for sort does not split camelCase or quoted phrases into more permutations', () => {
	const needles = [];
	const uf = new uFuzzy({
		sort(info, items, needle) {
			needles.push(needle);
			return info.idx.map((_, i) => i);
		},
	});
	const haystack = ['oneTwo Three Four', 'one Two Three Four', 'Three Four oneTwo', 'onetwo three four'];
	const [idxs, info] = uf.search(haystack, 'oneTwo "Three Four"', 2);

	assert.deepEqual(idxs, [0, 3, 2]);
	assert.deepEqual(needles, ['oneTwo "Three Four"', '"Three Four" oneTwo']);
	assert.deepEqual(info.cases, [2, 0, 2]);
	assert.deepEqual(info.chars, [16, 16, 16]);
	assert.deepEqual(uf.search(haystack, 'oneTwo "Three Four"')[1].cases, [2, 0]);
});

test('case scoring follows custom splits on the normalized needle', () => {
	const uf = new uFuzzy({ intraSplit: '[a-z]\\d' });
	const [, info] = uf.search(['V 12', '12 v', '12 V'], 'V12', 2);

	assert.deepEqual(info.idx, [0, 1, 2]);
	assert.deepEqual(info.cases, [2, 1, 2]);
});

test('permutation order offsets use the number of surviving info rows, not raw matches', () => {
	const uf = new uFuzzy({ interLft: 1 });
	const haystack = ['cat red', 'scat red', 'red x cat', 'red cat', 'cat x red'];
	const [idxs, info, order] = uf.search(haystack, 'cat red', 2);

	assert.deepEqual(idxs, [0, 1, 4, 2, 3]);
	assert.deepEqual(info.idx, [0, 4, 2, 3]);
	assert.deepEqual(order, [0, 1, 3, 2]);
	assert.deepEqual(order.map(i => haystack[info.idx[i]]), ['cat red', 'cat x red', 'red cat', 'red x cat']);
});

test('repeated terms require distinct occurrences without duplicate results', () => {
	const uf = new uFuzzy();
	const haystack = ['red cat red', 'red cat', 'cat red', 'red red cat', 'cat red red'];
	const [idxs] = uf.search(haystack, 'red cat red', 3);

	assert.deepEqual(idxs.sort(), [0, 3, 4]);
});

test('a quoted phrase is one permutable term and exclusions apply to both orders', () => {
	const uf = new uFuzzy();
	const haystack = ['hot dog cat', 'cat hot dog green', 'dog hot cat', 'cat hot dog', 'hot dog green cat'];
	const [idxs, info] = uf.search(haystack, 'cat "hot dog" -green', 2);

	assert.deepEqual(idxs, [3, 0]);
	assert.deepEqual(info.ranges, [[0, 3, 4, 11], [0, 7, 8, 11]]);
});

test('out-of-order pre-filtering respects the supplied subset and stops when a term is absent', () => {
	const uf = new uFuzzy();
	const haystack = ['red cat', 'cat red', 'cat', 'dog'];

	assert.deepEqual(uf.search(haystack, 'red cat', 2, 10, [1, 2])[0], [1]);
	assert.deepEqual(uf.search(haystack, 'missing cat', 2), [[], null, null]);
});

test('the unranked AND fallback still applies ordinary and quoted exclusions', () => {
	const uf = new uFuzzy();
	const haystack = ['red cat green', 'red cat', 'cat red C++', 'red', 'cat red'];

	assert.deepEqual(uf.search(haystack, 'red cat -green', 1), [[1, 2, 4], null, null]);
	assert.deepEqual(uf.search(haystack, 'red cat -GREEN -"C++"', 1, 10, [4, 2, 0]), [[4], null, null]);
});

test('above the permutation limit search falls back to an unranked AND filter (#45)', () => {
	const uf = new uFuzzy();
	const haystack = ['six five four three two one', 'one two three four', 'one two three four five six'];

	assert.deepEqual(uf.search(haystack, 'one two five', 2), [[0, 2], null, null]);
	assert.deepEqual(uf.search(haystack, 'one two five', 3)[1].idx, [2, 0]);
	assert.deepEqual(uf.search(haystack, 'one two three four five', true)[1].idx, [2, 0]);
	assert.deepEqual(uf.search(haystack, 'one two three four five six', true), [[0, 2], null, null]);
});
