import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import uFuzzy from '../src/uFuzzy.mjs';

const data = new URL('../demos/testdata.json', import.meta.url);
const { test: haystack } = JSON.parse(readFileSync(data, 'utf8'));

// Show the actual matches in rank order, not their positions in the demo data.
function marked(info, order) {
	return order.map(i => uFuzzy.highlight(
		haystack[info.idx[i]], info.ranges[i], (part, match) => match ? `[${part}]` : part,
	));
}

for (const [intraMode, mode] of ['MultiInsert', 'SingleError'].entries()) {
	const uf = new uFuzzy({ intraMode, intraIns: 1 });

	test(`${mode}: an optional insertion must not turn test into ttest (546059f)`, () => {
		const [, info, order] = uf.search(haystack, 'test');

		assert.deepEqual(marked(info, order), [
			'[Test]TraK',
			'Manifest[Test].cpp',
			't[test]',
			'Fit[test]',
		]);
		assert.deepEqual(order.map(i => info.start[i]), [0, 8, 1, 3]);
		assert.deepEqual(info.chars, [4, 4, 4, 4]);
		assert.deepEqual(info.intraIns, [0, 0, 0, 0]);
	});

	test(`${mode}: repeated initial letters in the needle are required (#28)`, () => {
		const [, info, order] = uf.search(haystack, 'aard');

		assert.deepEqual(marked(info, order), ['[aard]vark']);
		assert.deepEqual(uf.filter(['ardvark', 'aaxrdvark'], 'aard'), [1]);
	});

	test(`${mode}: quoted punctuation is literal even with fuzziness enabled (#30)`, () => {
		for (const [needle, expected] of [
			['"c++"', ['[C++] paints', 'C/[C++]']],
			['"C#"', ['[C#]']],
			['".NET"', ['[.NET]']],
			['"C/C++"', ['[C/C++]']],
			['"$105,000"', ['[$105,000]']],
			['"#LI-Remote"', ['[#LI-Remote]']],
		]) {
			const [, info, order] = uf.search(haystack, needle);
			assert.deepEqual(marked(info, order), expected, needle);
		}
	});

	test(`${mode}: quotes disable fuzziness only inside the quoted term`, () => {
		assert.deepEqual(uf.filter(['XNET', '.NET', '.nXet'], '".NET"'), [1]);
		assert.deepEqual(uf.filter(['C++ paints', 'C++ paients', 'CXX paints'], '"C++" paints'), [0, 1]);
	});
}

test('later exact matches replace earlier substitutions in both terms (#18)', () => {
	const uf = new uFuzzy({ intraMode: 1, intraSub: 1, interLft: 2 });
	const [, info, order] = uf.search(haystack, 'abcde forta');

	assert.deepEqual(marked(info, order), [
		'[abcde] [forta]',
		'[abcde] axcde [forta]',
		'axcde [abcde] firta [forta]',
		'axcde [abcde] [firta]',
		'[axcde] [firta]',
	]);
	assert.deepEqual(order.map(i => info.chars[i]), [10, 10, 10, 5, 0]);
	assert.deepEqual(order.map(i => info.interIns[i]), [1, 7, 7, 1, 1]);
});

test('an exact term beats an earlier insertion or omission (#18, 150d3fb)', () => {
	const uf = new uFuzzy({ intraMode: 1 });
	const [, info, order] = uf.search(haystack, 'pants');

	assert.deepEqual(marked(info, order), [
		'[pants] paints',
		'blue [pants]',
		'pnts [pants]',
		'paints [pants]',
		'[pant]',
		'C++ [paints]',
	]);
	assert.deepEqual(order.map(i => info.start[i]), [0, 5, 5, 7, 0, 4]);
});

test('MultiInsert refines the whole term even when only some letters were contiguous (#43)', () => {
	const uf = new uFuzzy({ intraIns: 1 });
	const [, info, order] = uf.search(haystack, 'pants');

	assert.deepEqual(marked(info, order), [
		'[pants] paints',
		'blue [pants]',
		'pnts [pants]',
		'paints [pants]',
		'C++ [pa]i[nts]',
	]);
});

test('strict boundaries accept underscores, spaces and punctuation but not camel case', () => {
	const uf = new uFuzzy({ interLft: 2, interRgt: 2 });
	const [, info] = uf.search(haystack, 'mania');

	assert.deepEqual(info.idx.map(i => haystack[i]), ['___mania', '        mania', '&&&mania', '___mania___']);
	assert.deepEqual(info.ranges, [[3, 8], [8, 13], [3, 8], [3, 8]]);
	assert.deepEqual(info.terms, [1, 1, 1, 1]);
});

test('strict prefix matching skips separators without highlighting them', () => {
	const uf = new uFuzzy({ interLft: 2 });
	const [, info, order] = uf.search(haystack, 'prom rem stor');

	assert.deepEqual(marked(info, order), ['[prom]etheus_[rem]ote_[stor]age_bytes']);
	assert.deepEqual(info.interLft2, [3]);
	assert.deepEqual(info.interIns, [11]);
	assert.deepEqual(info.terms, [0]);
});

test('loose prefix refinement updates start and still checks subsequent terms (#37)', () => {
	const uf = new uFuzzy({ interLft: 1 });
	const [, info] = uf.search(haystack, 'face scan');

	// Skip the suffix in "interface" and use the next "face".
	assert.deepEqual(info.start, [13]);
	assert.deepEqual(info.ranges, [[13, 17, 18, 22]]);
	assert.deepEqual(info.terms, [2]);

	// The only "cat" is inside "identification".
	const [idxs, rejected, order] = uf.search(haystack, 'face cat');
	assert.deepEqual(idxs, info.idx);
	assert.deepEqual(rejected.idx, []);
	assert.deepEqual(order, []);
});

test('loose prefix refinement skips unbounded exact matches without losing the range (#43)', () => {
	const uf = new uFuzzy({ intraIns: 2, interLft: 1 });
	const [, info] = uf.search(haystack, 'an');
	const i = info.idx.findIndex(idx => haystack[idx] === 'Sabine State Bank and Trust Company');

	// Skip "abin" in Sabine and "an" in Bank for "an" in and.
	assert.notEqual(i, -1);
	assert.equal(info.start[i], 18);
	assert.deepEqual(info.ranges[i], [18, 20]);
	assert.equal(info.intraIns[i], 0);
	assert.equal(info.chars[i], 2);
});

test('SingleError keeps digit runs exact and attached to adjacent letters (#50)', () => {
	const uf = new uFuzzy({ intraMode: 1, intraTrn: 1, intraIns: 1 });
	const matches = needle => uf.filter(haystack, needle).map(i => haystack[i]);

	assert.deepEqual(matches('1234'), ['abc1234', 'abc 1234', '1234']);
	assert.deepEqual(matches('abc1234'), ['abc1234']);
	assert.deepEqual(matches('abc123abc'), ['abc123acb', 'abc123acb supper']);
	assert.deepEqual(matches('abc123abc super'), ['abc123acb supper']);
});
