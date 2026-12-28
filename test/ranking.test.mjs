import assert from 'node:assert/strict';
import { test } from 'node:test';
import uFuzzy from '../src/uFuzzy.mjs';

test('case-insensitive matching uses exact case to break ties before alphabetic order (832a73e)', () => {
	const uf = new uFuzzy();
	const haystack = ['cat a', 'Cat z', 'CAT b'];

	for (const [needle, cases, expected] of [
		['cat', [1, 0, 0], [0, 2, 1]],
		['Cat', [0, 1, 0], [1, 0, 2]],
		['CAT', [0, 0, 1], [2, 0, 1]],
	]) {
		const [idxs, info, order] = uf.search(haystack, needle);
		assert.deepEqual(idxs, [0, 1, 2]);
		assert.deepEqual(info.cases, cases, needle);
		assert.deepEqual(order, expected, needle);
	}
});

test('case matches are counted per term, including partial prefixes', () => {
	const uf = new uFuzzy();
	const haystack = ['RED CAT', 'Red CAT', 'Red cat'];
	const idxs = uf.filter(haystack, 'Re ca');
	const info = uf.info(idxs, haystack, 'Re ca');

	assert.deepEqual(info.cases, [0, 1, 2]);
	assert.deepEqual(uf.sort(info, haystack, 'Re ca'), [2, 1, 0]);
});

test('custom case conversion still runs for matches identical to the normalized term', () => {
	const calls = [];
	const uf = new uFuzzy({
		toLower(str) {
			calls.push(str);
			return str.toLowerCase();
		},
	});
	const info = uf.info([0, 1], ['cat', 'Cat'], 'CAT');

	assert.deepEqual(calls, ['CAT', 'cat', 'Cat']);
	assert.deepEqual(info.chars, [3, 3]);
});

test('standalone info keeps numeric offsets when the needle has no terms', () => {
	const info = new uFuzzy().info([0, 1], ['cat', ''], '');

	assert.deepEqual(info.start, [0, 0]);
	assert.deepEqual(info.ranges, [[0, 0], []]);
});

test('case scoring counts a contraction suffix only once', () => {
	const uf = new uFuzzy();
	const [, info, order] = uf.search(["it's time", "It's time"], "It's time");

	assert.deepEqual(info.cases, [1, 2]);
	assert.deepEqual(order, [1, 0]);
});

test('a tighter span wins before an earlier start, which wins before case', () => {
	const uf = new uFuzzy();
	const haystack = ['Red   Cat', 'a Red Cat', 'red cat'];
	const [, info, order] = uf.search(haystack, 'Red Cat');

	assert.deepEqual(info.interIns, [3, 1, 1]);
	assert.deepEqual(info.start, [0, 2, 0]);
	assert.deepEqual(info.cases, [2, 2, 0]);
	assert.deepEqual(order, [2, 1, 0]);
});

test('exact substrings rank above insertions, then fewer insertions win', () => {
	const uf = new uFuzzy({ intraIns: 1 });
	const [, info, order] = uf.search(['chapter', 'cart', 'a bobcat'], 'cat');

	assert.deepEqual(info.chars, [0, 0, 3]);
	assert.deepEqual(info.intraIns, [2, 1, 0]);
	assert.deepEqual(order, [2, 1, 0]);
});

test('full terms beat prefixes, and suffixes do not get a separate boost (7a91a6c)', () => {
	const uf = new uFuzzy();
	const haystack = ['bobcat', 'acatx', 'cathedral', 'wildCat', 'a cat'];
	const [, info, order] = uf.search(haystack, 'cat');

	assert.deepEqual(info.terms, [0, 0, 0, 1, 1]);
	assert.deepEqual(order, [4, 3, 2, 1, 0]);
});

test('contractions count as full terms when searching for the base word (#60)', () => {
	const uf = new uFuzzy();
	const haystack = ['some random blah everyone', "everyone's", 'everyones'];
	const [, info, order] = uf.search(haystack, 'everyone');

	assert.deepEqual(info.interRgt2, [1, 1, 0]);
	assert.deepEqual(info.terms, [1, 1, 0]);
	assert.deepEqual(order, [1, 0, 2]);
});

test('interBound changes boundary scoring independently of term splitting', () => {
	const uf = new uFuzzy({ interBound: "[^A-Za-z\\d']" });
	const [, info] = uf.search(["everyone's", 'everyone!'], 'everyone');

	assert.deepEqual(uf.split("everyone's"), ["everyone's"]);
	assert.deepEqual(info.interRgt2, [0, 1]);
	assert.deepEqual(info.terms, [0, 1]);
});

test('left and right boundaries distinguish substrings, case changes, digits and punctuation', () => {
	const haystack = ['romanian', 'romania', 'maniac', 'TrackMania', 'ManiaStar', '007mania', 'mania7', '_mania_'];

	for (const [opts, expected] of [
		[{}, [0, 1, 2, 3, 4, 5, 6, 7]],
		[{ interLft: 1 }, [2, 3, 4, 5, 6, 7]],
		[{ interLft: 2 }, [2, 4, 6, 7]],
		[{ interRgt: 1 }, [1, 3, 4, 5, 6, 7]],
		[{ interRgt: 2 }, [1, 3, 5, 7]],
		[{ interLft: 1, interRgt: 1 }, [3, 4, 5, 6, 7]],
		[{ interLft: 2, interRgt: 2 }, [7]],
	]) {
		const [, info] = new uFuzzy(opts).search(haystack, 'mania');
		assert.deepEqual(info.idx, expected, JSON.stringify(opts));
	}
});

test('strict terms share a separator without consuming it twice or bypassing gap limits', () => {
	const opts = { interLft: 2, interRgt: 2 };
	const haystack = ['db_time_out_value', 'time__out', 'time out', 'timeout', 'overtime out', 'time outside'];
	const [idxs, info] = new uFuzzy(opts).search(haystack, 'time out');

	assert.deepEqual(idxs, [0, 1, 2]);
	assert.deepEqual(info.ranges, [[3, 7, 8, 11], [0, 4, 6, 9], [0, 4, 5, 8]]);
	assert.deepEqual(info.interIns, [1, 2, 1]);
	assert.deepEqual(new uFuzzy({ ...opts, interIns: 1 }).filter(haystack, 'time out'), [0, 2]);
	assert.deepEqual(new uFuzzy({ ...opts, interChars: '\\s' }).filter(haystack, 'time out'), [2]);
});

test('strict boundaries inspect the characters outside quoted punctuation', () => {
	const uf = new uFuzzy({ interLft: 2, interRgt: 2 });
	const haystack = ['C++', 'Learn C++ today', 'C++17', 'C/C++', '.NET', 'VB.NET'];

	assert.deepEqual(uf.search(haystack, '"C++"')[1].idx, [0, 1, 3]);
	assert.deepEqual(uf.search(haystack, '".NET"')[1].idx, [4]);
});

test('strict boundaries recheck regexp matches against a custom interBound', () => {
	for (const [side, haystack] of [
		['interLft', ['big-cat', 'big cat']],
		['interRgt', ['cat-food', 'cat food']],
	]) {
		const uf = new uFuzzy({ [side]: 2, interBound: '\\s' });
		const [idxs, info] = uf.search(haystack, 'cat');

		assert.deepEqual(idxs, [0, 1]);
		assert.deepEqual(info.idx, [1]);
	}
});

test('a bounded insertion survives loose filtering without exact-match bonuses', () => {
	const uf = new uFuzzy({ interLft: 1, interRgt: 1, intraIns: 1 });
	const [, info] = uf.search(['cart', 'scart', 'carts'], 'cat');

	assert.deepEqual(info.idx, [0]);
	assert.deepEqual(info.intraIns, [1]);
	for (const key of ['chars', 'cases', 'terms', 'interLft1', 'interLft2', 'interRgt1', 'interRgt2'])
		assert.deepEqual(info[key], [0], key);
});

test('turning off intraSplit does not disable case and digit boundary boosts (#9, #16)', () => {
	const uf = new uFuzzy({ intraSplit: null });
	const haystack = ['BoostedOne', 'Boosted2One', 'boostedTwo', 'boost2threeZ'];

	assert.deepEqual(uf.split('BoostedOne', true), ['BoostedOne']);
	assert.deepEqual(uf.search(haystack, 'one')[1].interLft1, [1, 1]);
	assert.deepEqual(uf.search(haystack, 'boosted')[1].interRgt1, [1, 1, 1]);
	assert.deepEqual(uf.search(haystack, 'three')[1].terms, [1]);
	assert.deepEqual(new uFuzzy({ intraBound: null }).search(haystack, 'one')[1].terms, [0, 0]);
});

for (const [side, invalid] of [['interLft', 'bobcat'], ['interRgt', 'catalog']]) {
	test(`${side}: refinement keeps a valid insertion unless a bounded exact match exists`, () => {
		const uf = new uFuzzy({ intraIns: 1, [side]: 2 });
		const row = 'cart ' + invalid;
		const [idxs, info] = uf.search([row, row + ' cat'], 'cat');
		const start = row.length + 1;

		assert.deepEqual(idxs, [0, 1]);
		assert.deepEqual(info.idx, idxs);
		assert.deepEqual(info.start, [0, start]);
		assert.deepEqual(info.ranges, [[0, 2, 3, 4], [start, start + 3]]);
		assert.deepEqual(info.intraIns, [1, 0]);
		assert.deepEqual(info.chars, [0, 3]);
		assert.deepEqual(info.cases, [0, 1]);
	});
}

test('loose refinement checks both boundaries and case at the highlighted occurrence', () => {
	const uf = new uFuzzy({ interLft: 1, interRgt: 1 });
	const haystack = ['bobcat catfood', 'bobcatapult cat', 'bobcat catfood Cat', 'bobcat WildCat7'];
	const [idxs, info] = uf.search(haystack, 'cat');

	assert.deepEqual(idxs, [0, 1, 2, 3]);
	assert.deepEqual(info.idx, [1, 2, 3]);
	assert.deepEqual(info.start, [12, 15, 11]);
	assert.deepEqual(info.ranges, [[12, 15], [15, 18], [11, 14]]);
	assert.deepEqual(info.cases, [1, 0, 0]);
	assert.deepEqual(info.terms, [1, 1, 1]);
	assert.deepEqual(info.interLft2, [1, 1, 0]);
	assert.deepEqual(info.interRgt2, [1, 1, 0]);
	assert.deepEqual(info.interLft1, [0, 0, 1]);
	assert.deepEqual(info.interRgt1, [0, 0, 1]);
});

test('a loose suffix alone can advance to a valid occurrence', () => {
	const uf = new uFuzzy({ interRgt: 1 });
	const [, info] = uf.search(['catfood cat', 'catfood CatDog'], 'cat');

	assert.deepEqual(info.ranges, [[8, 11], [8, 11]]);
	assert.deepEqual(info.interRgt2, [1, 0]);
	assert.deepEqual(info.interRgt1, [0, 1]);
});

test('a later suffix match must still fit the gap after the preceding term', () => {
	const haystack = ['STAR WARS™ Empire at War: Gold Pack'];
	const search = opts => new uFuzzy({ interRgt: 1, ...opts }).search(haystack, 'STAR war')[1];

	assert.deepEqual(search({ interIns: 1 }).idx, []);
	assert.deepEqual(search({ interChars: '[^a-z\\d]' }).idx, []);
	assert.deepEqual(search({ interIns: 17 }).ranges, [[0, 4, 21, 24]]);
});

test('a nearby fuzzy match beats an exact match outside the allowed gap', () => {
	for (const gap of [{ interIns: 1 }, { interChars: '[^a-z\\d]' }]) {
		const multi = new uFuzzy({ intraIns: 1, ...gap });
		const [, metric] = multi.search(['nginx_ingress_controller_nginx_process_num_procs'], 'nginx procs');
		assert.deepEqual(metric.ranges, [[25, 30, 31, 35, 36, 37]]);
		assert.deepEqual(metric.interIns, [1]);
		assert.deepEqual(metric.intraIns, [1]);

		const single = new uFuzzy({ intraMode: 1, ...gap });
		const [, title] = single.search(['Vancouver 2010: The Official Video Game of the Olympic Winter Games'], 'Video Games');
		assert.deepEqual(title.ranges, [[29, 34, 35, 39]]);
		assert.deepEqual(title.interIns, [1]);
		assert.deepEqual(title.chars, [5]);
	}
});

test('widening the gap cannot hide a later bounded pair', () => {
	const haystack = [
		'Warhammer 40,000: Dawn of War - Game of the Year Edition',
		'Warhammer 40,000: Dawn of War - Dark Crusade',
		'War of the Roses',
		'WarOfTheWorlds - War of the Worlds',
	];

	// At 20 the first regexp can pair the beginning of Warhammer with the first of.
	for (const interIns of [8, 19, 20, Infinity]) {
		const uf = new uFuzzy({ interLft: 1, interRgt: 1, interIns });
		const [idxs, info, order] = uf.search(haystack, 'War of');

		assert.deepEqual(idxs, interIns < 20 ? [0, 2, 3] : [0, 1, 2, 3]);
		assert.deepEqual(info.idx, [0, 2, 3]);
		assert.deepEqual(info.ranges, [[26, 29, 37, 39], [0, 3, 4, 6], [0, 5]]);
		assert.deepEqual(info.start, [26, 0, 0]);
		assert.deepEqual(info.interIns, [8, 1, 0]);
		assert.deepEqual(info.terms, [2, 2, 2]);
		assert.deepEqual(info.cases, [2, 2, 1]);
		assert.deepEqual(order, [1, 0, 2]);
	}
});

test('a loose prefix retry still permits partial suffixes', () => {
	const uf = new uFuzzy({ interLft: 1 });
	const row = 'NUKnightLab/TimelineJS3: TimelineJS v3: A Storytelling Timeline built in JavaScript. http://timeline.knightlab.com';
	const [, info] = uf.search([row], 'in Time');

	assert.deepEqual(info.ranges, [[70, 72, 92, 96]]);
	assert.deepEqual(info.interLft2, [2]);
	assert.deepEqual(info.interRgt2, [1]);
});

test('a strict retry can reposition a middle term without double-counting its prefix', () => {
	const haystack = ['Power Rangers: Dino Charge: Double Ranger, Double Danger'];
	for (const [opts, needle, ranges] of [
		[{}, 'Power Ranger Double', [0, 5, 35, 41, 43, 49]],
		[{ intraIns: 1 }, 'Power Rangr Double', [0, 5, 35, 39, 40, 41, 43, 49]],
		[{ intraMode: 1 }, 'Power Ragner Double', [0, 5, 35, 41, 43, 49]],
	]) {
		const uf = new uFuzzy({ interRgt: 1, ...opts });
		const [, info] = uf.search(haystack, needle);

		assert.deepEqual(info.idx, [0], needle);
		assert.deepEqual(info.ranges, [ranges], needle);
		assert.deepEqual(info.interIns, [32]);
		assert.deepEqual(info.intraIns, [opts.intraIns ?? 0]);
		assert.deepEqual(info.chars, [needle === 'Power Ranger Double' ? 17 : 11]);
	}
});

test('strict retries keep quoted terms literal and respect existing strict bounds', () => {
	const uf = new uFuzzy({ interLft: 2, interRgt: 1, intraIns: 1 });
	const haystack = ['Cargo parts, chair parts, car parts', 'Cargo parts, chair parts', 'Cargo parts, boxcar parts'];
	const [idxs, info] = uf.search(haystack, '"car" parts');

	assert.deepEqual(idxs, [0, 1, 2]);
	assert.deepEqual(info.idx, [0]);
	assert.deepEqual(info.ranges, [[26, 29, 30, 35]]);
});

test('intraFilt rechecks a moved prefix but not an unchanged one', () => {
	const calls = [];
	const uf = new uFuzzy({
		interLft: 1, interRgt: 1, intraIns: 1,
		intraFilt(term, match, index) {
			calls.push([match, index]);
			return term != 'car' || index < 20;
		},
	});
	const [, info] = uf.search(['car seating covers, seat cover', 'chair seating covers, car seat cover'], 'car seat cover');

	assert.deepEqual(info.idx, [0]);
	assert.deepEqual(calls, [['car', 0], ['seat', 20], ['cover', 25], ['chair', 0], ['car', 22]]);
});

// The only valid sequence needs a loose boundary, even after moving subsequent terms.
for (const [needle, row, ranges] of [
	['log java script', 'log4javascript - a JavaScript logging framework', [0, 3, 19, 29]],
	['Number Phy Errors', 'Number of times that the count of local physical errors exceeded the threshold specified by LocalPhyErrors.', [0, 6, 97, 106]],
]) {
	test.skip(`TODO: recover ${needle} across a later camel-case boundary`, () => {
		const uf = new uFuzzy({ interLft: 1, interRgt: 1 });
		assert.deepEqual(uf.search([row], needle)[1].ranges, [ranges]);
	});
}

test('refining adjacent terms highlights the moved term, not the intervening gap', () => {
	const haystack = ['log4javascript - a JavaScript logging framework'];
	for (const opts of [{}, { intraIns: 1 }, { intraMode: 1 }]) {
		const uf = new uFuzzy({ interLft: 1, ...opts });
		const [, info] = uf.search(haystack, 'java script');

		assert.deepEqual(info.ranges, [[4, 8, 23, 29]]);
		assert.deepEqual(info.interIns, [15]);
	}
});

test('loose refinement considers overlapping occurrences and literal quoted punctuation', () => {
	const uf = new uFuzzy({ interLft: 1 });

	assert.deepEqual(uf.search(['xana banAna'], 'ana')[1].ranges, [[8, 11]]);
	assert.deepEqual(uf.search(['xc++ cxx C++'], '"C++"')[1].ranges, [[9, 12]]);
});

test('loose prefixes skip earlier non-boundary matches just as strict prefixes do (#20)', () => {
	const haystack = ['Complete Figure Drawing Course HD: 025 - Understanding Basic Design of Scapula and Formulas'];
	const needle = 'fi co ba de a';

	for (const interLft of [0, 1, 2]) {
		const [, info] = new uFuzzy({ interLft }).search(haystack, needle);
		const last = interLft === 0 ? haystack[0].indexOf('apula') : haystack[0].indexOf('and Formulas');
		assert.deepEqual(info.ranges, [[9, 11, 24, 26, 55, 57, 61, 63, last, last + 1]]);
	}
});

test('loose prefixes can advance to a camel-case or digit boundary', () => {
	const uf = new uFuzzy({ interLft: 1 });
	const [, info] = uf.search(['bobcatWildCat', 'bobcat2cat', 'bobcatapult'], 'cat');

	assert.deepEqual(info.idx, [0, 1]);
	assert.deepEqual(info.interLft1, [1, 1]);
	assert.deepEqual(info.ranges, [[10, 13], [7, 10]]);
});

test('standalone sort breaks ties alphabetically without reordering info or dropping duplicates', () => {
	const uf = new uFuzzy();
	const haystack = ['dog', 'cat b', 'cat z', 'cat a', 'cat a'];
	const info = uf.info(uf.filter(haystack, 'cat'), haystack, 'cat');

	assert.deepEqual(uf.sort(info, haystack, 'cat'), [2, 3, 0, 1]);
	assert.deepEqual(info.idx, [1, 2, 3, 4]);
});

test('search falls back to lexical order without Intl or String.at (#12, 9813a05)', () => {
	const intl = globalThis.Intl;
	const at = String.prototype.at;
	let result;

	try {
		globalThis.Intl = undefined;
		String.prototype.at = undefined;
		const uf = new uFuzzy({ intraMode: 1 });
		result = uf.search(['example 2', 'example 10'], 'exemple');
	}
	finally {
		globalThis.Intl = intl;
		String.prototype.at = at;
	}

	assert.deepEqual(result[2], [1, 0]);
});

test('the final comparison in search uses natural numeric order and ignores accents', () => {
	const uf = new uFuzzy();
	const [, , order] = uf.search(['file 10', 'file 2', 'file école', 'file ecole'], 'file');

	assert.deepEqual(order, [1, 0, 2, 3]);
});

test('compare replaces only the final tiebreaker', () => {
	const uf = new uFuzzy({ compare: (a, b) => b.localeCompare(a) });
	const [, , order] = uf.search(['cat a', 'cat b', 'CAT z', 'z cat'], 'cat');

	assert.deepEqual(order, [1, 0, 2, 3]);
});

test('custom sort gets post-filtered info and returns positions in info.idx (#40)', () => {
	const haystack = ['proxy', "Foo'xy1234567890", 'xy123', 'xy1'];
	const uf = new uFuzzy({
		interLft: 1,
		sort(info, items, needle) {
			assert.equal(items, haystack);
			assert.equal(needle, 'xy');
			return info.idx.map((_, i) => i).sort((a, b) => items[info.idx[a]].length - items[info.idx[b]].length);
		},
	});
	const [idxs, info, order] = uf.search(haystack, 'xy');

	assert.deepEqual(idxs, [0, 1, 2, 3]);
	assert.deepEqual(info.idx, [1, 2, 3]);
	assert.deepEqual(order, [2, 1, 0]);
	assert.deepEqual(order.map(i => haystack[info.idx[i]]), ['xy1', 'xy123', "Foo'xy1234567890"]);
});
