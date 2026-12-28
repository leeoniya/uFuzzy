import assert from 'node:assert/strict';
import { test } from 'node:test';
import uFuzzy from '../src/uFuzzy.mjs';

test('highlight wraps the matched ranges in the ranked README results (#8)', () => {
	const haystack = ['foo', 'bar', 'cowbaz'];
	const [, info, order] = new uFuzzy().search(haystack, 'ba');
	const results = order.map(i => uFuzzy.highlight(haystack[info.idx[i]], info.ranges[i]));

	assert.deepEqual(results, ['<mark>ba</mark>r', 'cow<mark>ba</mark>z']);
});

test('highlight accepts a custom marker and leaves inserted characters unmarked', () => {
	const [, info] = new uFuzzy({ intraIns: 1 }).search(['chapter'], 'cat');
	const mark = (part, matched) => matched ? `<b>${part}</b>` : part;

	assert.deepEqual(info.ranges, [[0, 1, 2, 3, 4, 5]]);
	assert.equal(uFuzzy.highlight('chapter', info.ranges[0], mark), '<b>c</b>h<b>a</b>p<b>t</b>er');
});

test('highlight supports a mutating appender that returns undefined (07dcd4c)', () => {
	const parts = [];
	const mark = (text, matched) => ({ text, matched });
	const append = (acc, part) => { acc.push(part); };
	const result = uFuzzy.highlight('a cat nap!', [2, 5, 6, 9], mark, parts, append);

	assert.equal(result, parts);
	assert.deepEqual(result, [
		{ text: 'a ', matched: false },
		{ text: 'cat', matched: true },
		{ text: ' ', matched: false },
		{ text: 'nap', matched: true },
		{ text: '!', matched: false },
	]);
});

test('highlight passes a replacement accumulator to the next append call', () => {
	const mark = (part, matched) => matched ? part.length : 0;
	const add = (total, length) => total + length;

	assert.equal(uFuzzy.highlight('a cat nap!', [2, 5, 6, 9], mark, 0, add), 6);
});

test('permute orders by input position, not by value, without modifying the input (5903d33)', () => {
	const terms = Object.freeze(['b', 'a', 'c']);

	assert.deepEqual(uFuzzy.permute(terms), [
		['b', 'a', 'c'],
		['b', 'c', 'a'],
		['a', 'b', 'c'],
		['a', 'c', 'b'],
		['c', 'b', 'a'],
		['c', 'a', 'b'],
	]);
	assert.deepEqual(uFuzzy.permute(['only']), [['only']]);
	assert.deepEqual(uFuzzy.permute([]), [[]]);
});
