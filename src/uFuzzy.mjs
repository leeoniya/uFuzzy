const cmp = (a, b) => a > b ? 1 : a < b ? -1 : 0;

const inf = Infinity;

// https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions#escaping
const SPECIAL_RE = /[.*+?^${}()|[\]\\]/g;
const escapeRegExp = str => SPECIAL_RE.test(str) ? str.replace(SPECIAL_RE, "\\$&") : str;

const PUNCT_RE = /\p{P}/gu;

const COLLATE_ARGS = ['en', { numeric: true, sensitivity: 'base' }];

const OPTS = {
	// whether regexps use a /u unicode flag
	unicode: false,

	// Custom alphabet for the A-Z and a-z ranges in the patterns below.
	alpha: null,

	// interSplit merges consecutive separators. intraSplit adds a space
	// between the two matched characters, as in camelCase.
	interSplit: "[^A-Za-z\\d']+",
	intraSplit: "[a-z][A-Z]",

	// A separator next to a match counts toward interLft2 or interRgt2.
	interBound: "[^A-Za-z\\d]",

	// A change of case or a letter-digit boundary counts toward interLft1 or interRgt1.
	intraBound: "[A-Za-z]\\d|\\d[A-Za-z]|[a-z][A-Z]",

	// inter-bounds mode
	// 2 = strict (will only match 'man' on whitespace and punct boundaries: Mega Man, Mega_Man, mega.man)
	// 1 = loose  (plus allowance for alpha-num and case-change boundaries: MegaMan, 0007man)
	// 0 = any    (will match 'man' as any substring: megamaniac)
	interLft: 0,
	interRgt: 0,

	// Allowed characters and maximum gap between consecutive terms.
	interChars: '.',
	interIns: inf,

	// In MultiInsert, the limit applies to each gap between characters, not to the whole term.
	intraChars: "[a-z\\d']", // internally case-insensitive
	intraIns: null,

	// A contraction such as 'll in we'll must match as an exact suffix.
	intraContr: "'[a-z]{1,2}\\b",

	// 0 = MultiInsert, 1 = SingleError. A null edit limit defaults to the mode number.
	intraMode: 0,

	// single-error bounds for errors within terms, default requires exact first char
	intraSlice: [1, inf],

	// SingleError allows at most one edit, not one of each type.
	intraSub: null, // substitute one character
	intraTrn: null, // swap two adjacent characters
	intraDel: null, // omit one character

	// can post-filter matches that are too far apart in distance or length
	// (since intraIns is between each char, it can accum to nonsense matches)
	intraFilt: (term, match, index) => true, // should this also accept WIP info?

	// Case conversion for the alphabet, search terms and matches.
	toUpper: str => str.toLocaleUpperCase(),
	toLower: str => str.toLocaleLowerCase(),

	// search() uses this comparison to break ties in the default sort.
	compare: null,

	// Return positions in info.idx, not indices into the haystack.
	sort: (info, haystack, needle, compare = cmp) => {
		let {
			idx,
			chars,
			terms,
			interLft2,
			interLft1,
			start,
			intraIns,
			interIns,
			cases,
		} = info;

		return idx.map((v, i) => i).sort((ia, ib) => (
			// most contig chars matched
			chars[ib] - chars[ia] ||
			// least char intra-fuzz (most contiguous)
			intraIns[ia] - intraIns[ib] ||
			// Prefixes get a bonus. A suffix contributes only through a full term match.
			(
				(terms[ib] + interLft2[ib] + 0.5 * interLft1[ib]) -
				(terms[ia] + interLft2[ia] + 0.5 * interLft1[ia])
			) ||
			// highest density of match (least term inter-fuzz)
			interIns[ia] - interIns[ib] ||
			// earliest start of match
			start[ia] - start[ib] ||
			// case match
			cases[ib] - cases[ia] ||
			// alphabetic
			compare(haystack[idx[ia]], haystack[idx[ib]])
		));
	},
};

const lazyRepeat = (chars, limit) => (
	limit == 0   ? ''           :
	limit == 1   ? chars + '??' :
	limit == inf ? chars + '*?' :
	               chars + `{0,${limit}}?`
);

export default function uFuzzy(opts) {
	opts = Object.assign({}, OPTS, opts);

	let {
		unicode,

		interLft,
		interRgt,

		intraMode,
		intraSlice,
		intraIns,
		intraSub,
		intraTrn,
		intraDel,

		intraContr,
		intraSplit: _intraSplit,
		interSplit: _interSplit,

		intraBound: _intraBound,
		interBound: _interBound,
		intraChars,

		toUpper,
		toLower,
		compare,
	} = opts;

	intraIns ??= intraMode;
	intraSub ??= intraMode;
	intraTrn ??= intraMode;
	intraDel ??= intraMode;

	compare ??= typeof Intl == "undefined" ? cmp : new Intl.Collator(...COLLATE_ARGS).compare;

	let alpha = opts.letters ?? opts.alpha;

	if (alpha != null) {
		let upper = toUpper(alpha);
		let lower = toLower(alpha);

		let swapAlpha = str => str.replace(/A-Z/g, upper).replace(/a-z/g, lower);

		_interSplit = swapAlpha(_interSplit);
		_intraSplit = swapAlpha(_intraSplit);
		_interBound = swapAlpha(_interBound);
		_intraBound = swapAlpha(_intraBound);
		intraChars = swapAlpha(intraChars);
		intraContr = swapAlpha(intraContr);
	}

	let uFlag = unicode ? 'u' : '';

	const quotedAny = '".+?"';
	const EXACTS_RE = new RegExp(`(${quotedAny})`, uFlag);
	const NEGS_RE = new RegExp(`${quotedAny}|(?:\\s+|^)-(?:${quotedAny}|${intraChars}+)`, 'gi' + uFlag);

	const intraRules = opts.intraRules ?? (p => {
		// Short terms need stricter rules to avoid unrelated matches.
		// Digits and 1-2 characters must match exactly. At 3-4 characters, the first character stays fixed.
		// Allow a swap at 3 characters, or a swap or insertion at 4. Longer terms use the supplied options.
		let len = /^\d/.test(p) ? 0 : p.length;
		let full = len > 4;

		return {
			intraSlice: full ? intraSlice : OPTS.intraSlice,
			intraIns: full ? intraIns : len == 4 ? Math.min(intraIns, 1) : 0,
			intraSub: full ? intraSub : 0,
			intraTrn: full ? intraTrn : len >= 3 ? Math.min(intraTrn, 1) : 0,
			intraDel: full ? intraDel : 0,
		};
	});

	let intraSplit = new RegExp(_intraSplit, 'g' + uFlag);
	let interSplit = new RegExp(_interSplit, 'g' + uFlag);

	let trimRe = new RegExp('^' + _interSplit + '|' + _interSplit + '$', 'g' + uFlag);
	let contrsRe = new RegExp(intraContr, 'gi' + uFlag);

	const split = (needle, keepCase = false, cased) => {
		let parts = needle.includes('"') ? needle.split(EXACTS_RE) : [needle];
		let terms = [];

		for (let i = 0; i < parts.length; i++) {
			let part = parts[i];

			// split() keeps captured quoted phrases at odd indices
			if (i % 2) {
				terms.push(part);
				cased?.push(part);
				continue;
			}

			part = part.replace(trimRe, '');

			if (!part)
				continue;

			let orig = part;
			if (!keepCase)
				part = toLower(part);

			let folded = part;
			let from = 0;
			let offsets;

			// A case fold can change UTF-16 offsets (e.g. İ -> i + combining dot).
			if (cased && orig.length != folded.length) {
				offsets = [0];
				for (let i = 0, j = 0; i < orig.length; i++)
					offsets[j += toLower(orig[i]).length] = i + 1;
			}

			if (_intraSplit && intraSplit.test(part))
				part = part.replace(intraSplit, m => m[0] + ' ' + m[1]);

			for (let term of part.split(interSplit)) {
				if (term == '')
					continue;

				terms.push(term);

				// Recover spelling without re-splitting camelCase or counting inserted spaces.
				if (cased) {
					let idx = folded.indexOf(term, from);
					from = idx + term.length;
					let start = offsets ? offsets[idx] : idx;
					let end = offsets ? offsets[from] : from;
					cased.push(start >= 0 && end != null ? orig.slice(start, end) : term);
				}
			}
		}

		return terms;
	};

	// Strict bounds must not consume a separator shared by adjacent terms.
	const word = `[${alpha ?? 'a-z'}\\d]`;
	const prefix = interLft ? `(?<!${word})` : '';
	const suffix = interRgt ? `(?!${word})` : '';
	const loose = interLft == 1 || interRgt == 1;
	const gapTpl = lazyRepeat(opts.interChars, opts.interIns);
	let gapRe;

	const intraInsTpl = lazyRepeat(intraChars, intraMode == 1 ? 1 : intraIns);

	const singleError = p => {
		let { intraSlice, intraIns, intraSub, intraTrn, intraDel } = intraRules(p);
		let literal = escapeRegExp(p);
		if (intraIns + intraSub + intraTrn + intraDel == 0)
			return literal;

		let [lftIdx, rgtIdx] = intraSlice;
		let lft = p.slice(0, lftIdx);
		let rgt = p.slice(rgtIdx);
		let chars = p.slice(lftIdx, rgtIdx);

		// Custom splits can retain regexp syntax. Keep escapes intact across edits.
		if (literal != p) {
			lft = escapeRegExp(lft);
			rgt = escapeRegExp(rgt);
			chars = chars.split('').map(escapeRegExp);
		}

		// The negative lookahead favors Test over tTest in ManifestTest.
		// A repeated initial, as in aardvark, must still match twice.
		if (intraIns == 1 && lft.length == 1 && lft != chars[0])
			lft += '(?!' + lft + ')';

		let variants = [literal];
		let slice = (i, j) => literal == p ? chars.slice(i, j) : chars.slice(i, j).join('');
		let edit = (i, j, replacement) => variants.push(lft + slice(0, i) + replacement + slice(j) + rgt);

		// Alternative order determines which edit wins when several match.

		// Substitution: the replacement must match intraChars.
		if (intraSub) {
			for (let i = 0; i < chars.length; i++)
				edit(i, i + 1, intraChars);
		}

		// Transposition: a swap of identical neighbors duplicates the literal.
		if (intraTrn) {
			for (let i = 0; i < chars.length - 1; i++) {
				if (chars[i] != chars[i+1])
					edit(i, i + 2, chars[i+1] + chars[i]);
			}
		}

		// Deletion: '?' makes the preceding character optional.
		if (intraDel) {
			for (let i = 1; i <= chars.length; i++)
				edit(i, i, '?');
		}

		// Insertion: the lazy quantifier favors a match without an extra character.
		if (intraIns) {
			for (let i = 0; i < chars.length; i++)
				edit(i, i, intraInsTpl);
		}

		return '(?:' + variants.join('|') + ')';
	};

	const prepTerms = (parts, ranges) => parts.map((p, i) => {
		// Contractions are required suffixes, not part of the editable text.
		let contr = '';
		if (p[0] != '"' && contrsRe.test(p)) {
			p = p.replace(contrsRe, m => {
				contr = escapeRegExp(m);
				return '';
			});
		}

		if (p[0] == '"') {
			let literal = escapeRegExp(p.slice(1, -1));
			if (ranges)
				ranges[i] = literal;
			return literal;
		}

		if (intraMode == 1) {
			// Apply the rules to each run separately so a typo in the word cannot change the digits.
			let tpl = '';
			for (let run of p.match(/\D+|\d+/g) ?? [])
				tpl += singleError(run) + contr;
			return tpl;
		}

		let literal = escapeRegExp(p);
		if (intraIns == 0)
			return literal + contr;

		let chars = p.split('');
		if (literal != p)
			chars = chars.map(escapeRegExp);

		// Prefer Test over tTest, except for repeated initials like aardvark.
		if (intraIns == 1 && chars.length > 1 && chars[0] != chars[1])
			chars[0] += '(?!' + chars[0] + ')';

		// MultiInsert highlights individual characters, but scores whole terms.
		if (ranges)
			ranges[i] = chars.join(')(' + intraInsTpl + ')(') + contr;
		return chars.join(intraInsTpl) + contr;
	});

	const prepQuery = (terms, capture, strict) => {
		let pre = strict || interLft == 2 ? prefix : '';
		let suf = strict || interRgt == 2 ? suffix : '';
		let gap = suf + gapTpl + pre;

		// info() needs the gap lengths to locate term boundaries and highlight ranges.
		// The zero-width prefix gives the first term a gap to expand during refinement.
		let pattern = capture
			? '(' + pre + ')(' + terms.join(')(' + gap + ')(') + ')(' + suf + '.*)'
			: pre + terms.join(gap) + suf;

		return new RegExp(pattern, 'i' + uFlag);
	};

	const filter = (haystack, needle, idxs) => filterTerms(haystack, prepTerms(split(needle)), idxs);

	const filterTerms = (haystack, termTpl, idxs, partition) => {
		if (termTpl.length == 0)
			return null;

		let query = prepQuery(termTpl);
		let out = [];

		if (idxs != null) {
			// Only permutation searches own the candidate array. Keep misses for the next pass.
			let remaining = 0;
			for (let i = 0; i < idxs.length; i++) {
				let idx = idxs[i];
				if (query.test(haystack[idx]))
					out.push(idx);
				else if (partition)
					idxs[remaining++] = idx;
			}
			if (partition)
				idxs.length = remaining;
		}
		else {
			for (let i = 0; i < haystack.length; i++)
				query.test(haystack[i]) && out.push(i);
		}

		return out;
	};

	let interBound = new RegExp(_interBound, uFlag);
	let intraBound = new RegExp(_intraBound, uFlag);

	const innerBound = (str, i) => _intraBound && intraBound.test(str[i-1] + str[i]) ? 1 : 0;
	const lftBound = (str, i) => i == 0          || interBound.test(str[i-1]) ? 2 : innerBound(str, i);
	const rgtBound = (str, i) => i == str.length || interBound.test(str[i])   ? 2 : innerBound(str, i);

	const info = (idxs, haystack, needle, termTpl) => {
		let _termsCased = [];
		let _terms = split(needle, false, _termsCased);
		let rangeTpl = intraMode == 0 && intraIns > 0 ? [] : null;

		// Reuse filter's alternatives unless we need character captures or user rules.
		if (!termTpl || rangeTpl || opts.intraRules)
			termTpl = prepTerms(_terms, rangeTpl);
		let query = prepQuery(termTpl, true);
		let queryR = rangeTpl && prepQuery(rangeTpl, true);
		let strictQuery, strictQueryR;
		let partsLen = _terms.length;
		let exacts = [];

		for (let j = 0; j < partsLen; j++) {
			if (_terms[j][0] == '"') {
				_termsCased[j] = _terms[j].slice(1, -1);
				_terms[j] = toLower(_termsCased[j]);
			}
		}

		let len = idxs.length;

		let info = {
			// Index in the original haystack.
			idx: Array(len),

			// Offset of the first matched term after refinement.
			start: Array(len),

			// Characters in contiguous term matches, including substrings.
			chars: Array(len),

			// Terms that also match the original case of the needle.
			cases: Array(len),

			// Contiguous terms with boundaries on both sides. A substring alone does not count.
			terms: Array(len),

			// Total extra characters in the match.
			interIns: Array(len), // between terms
			intraIns: Array(len), // within terms

			// Boundary counts for contiguous terms: 2 = strict, 1 = loose.
			interLft2: Array(len),
			interRgt2: Array(len),
			interLft1: Array(len),
			interRgt1: Array(len),

			// Highlight offsets in [start, end) pairs. Adjacent matches share a range.
			ranges: Array(len),
		};

		let ii = 0;

		// Captures are [full, junk, term, junk, term, junk]. Return the failed
		// capture only when a later term could have cut off local refinement.
		const score = (idx, mhstr, m, prev, failed) => {
			let start = m.index;
			let prevPos = prev && prev.index + prev[1].length;

			let idxAcc = start;

			let lft2 = 0;
			let lft1 = 0;
			let rgt2 = 0;
			let rgt1 = 0;
			let chars = 0;
			let terms = 0;
			let cases = 0;
			let inter = 0;
			let intra = 0;

			// Each move records [original start, new start, new end] for the character captures.
			let refine;

			for (let j = 0, k = 2; j < partsLen; j++, k+=2) {
				let group     = toLower(m[k]);
				let term      = _terms[j];
				let termCased = _termsCased[j];
				let termLen   = term.length;
				let groupLen  = m[k].length;
				let fullMatch = group == term;

				let lft = fullMatch || interLft ? lftBound(mhstr, idxAcc) : 0;
				let rgt = lft >= interLft && (fullMatch || interRgt) ? rgtBound(mhstr, idxAcc + groupLen) : 0;

				// Keep the original match until an exact occurrence in the next gap meets both bounds.
				if ((!fullMatch || lft < interLft || rgt < interRgt) && m[k+1].length >= termLen) {
					let re = exacts[j] ??= new RegExp(escapeRegExp(term), 'i' + uFlag);
					let junk = m[k+1];
					let from = 0;

					while (from + termLen <= junk.length) {
						let idxOf = junk.slice(from).search(re);
						if (idxOf == -1)
							break;

						idxOf += from;
						from = idxOf + 1; // allow overlapping occurrences
						let pos = idxAcc + groupLen + idxOf;
						let pre = lftBound(mhstr, pos);
						if (pre < interLft)
							continue;

						let suf = rgtBound(mhstr, pos + termLen);
						if (suf < interRgt)
							continue;

						// Moving this term extends the preceding gap beyond what the query checked.
						if (j > 0 && (opts.interIns != inf || opts.interChars != '.')) {
							gapRe ??= new RegExp('^' + gapTpl + '$', 'i' + uFlag);
							if (!gapRe.test(mhstr.slice(idxAcc - m[k-1].length, pos)))
								break;
						}

						if (queryR)
							(refine ??= []).push(idxAcc, pos, pos + termLen);

						// Move the original match and skipped text into the preceding gap.
						m[k-1] += m[k] + junk.slice(0, idxOf);
						m[k] = junk.slice(idxOf, idxOf + termLen);
						m[k+1] = junk.slice(idxOf + termLen);
						idxAcc = pos;
						group = term;
						groupLen = termLen;
						fullMatch = true;
						lft = pre;
						rgt = suf;

						if (j == 0)
							start = idxAcc;
						break;
					}
				}

				if (lft < interLft || rgt < interRgt)
					return j + 1 < partsLen ? k : 0;

				if (m[k] == termCased)
					cases++;

				if (fullMatch) {
					chars += termLen;
					lft == 2 && lft2++;
					lft == 1 && lft1++;
					rgt == 2 && rgt2++;
					rgt == 1 && rgt1++;

					if (lft && rgt)
						terms++;
				}

				if (groupLen > termLen)
					intra += groupLen - termLen; // intraFuzz

				if (j > 0)
					inter += m[k-1].length; // interFuzz

				// A retry can change an earlier term during refinement. Only reuse unchanged checks.
				let checked = prev && k < failed && idxAcc == prevPos && m[k] == prev[k];
				if (!checked && !opts.intraFilt(term, group, idxAcc))
					return;
				if (prev)
					prevPos += prev[k].length + prev[k+1].length;

				if (j < partsLen - 1)
					idxAcc += groupLen + m[k+1].length;
			}

			info.idx[ii]       = idx;
			info.start[ii]     = start;
			info.interLft2[ii] = lft2;
			info.interLft1[ii] = lft1;
			info.interRgt2[ii] = rgt2;
			info.interRgt1[ii] = rgt1;
			info.chars[ii]     = chars;
			info.terms[ii]     = terms;
			info.cases[ii]     = cases;
			info.interIns[ii]  = inter;
			info.intraIns[ii]  = intra;

			// Only MultiInsert needs separate character captures for highlighting.
			if (queryR)
				m = mhstr.match(prev ? (strictQueryR ??= prepQuery(rangeTpl, true, true)) : queryR);

			let ranges = info.ranges[ii] = [];
			let from = m.index + m[1].length;
			let pos = from;

			// Only text captures identify a move. An empty gap shares the next character's offset.
			for (let i = 2, ri = 0; i < m.length; i+=2) {
				let end = pos + m[i].length;
				let next = end + (m[i+1]?.length ?? 0);

				// A later exact match replaces all character captures of the original term.
				if (refine && refine[ri] == pos) {
					if (pos > from)
						ranges.push(from, pos);
					from = refine[ri+1];
					end = refine[ri+2];
					ri += 3;

					while (next < end) {
						i += 2;
						next += m[i].length + m[i+1].length;
					}
				}

				if (next > end) {
					ranges.push(from, end);
					from = next;
				}
				pos = next;
			}

			if (pos > from)
				ranges.push(from, pos);

			ii++;
		};

		for (let i = 0; i < idxs.length; i++) {
			let idx = idxs[i];
			let mhstr = haystack[idx];
			let m = mhstr.match(query);
			let failed = score(idx, mhstr, m);

			if (failed && loose) {
				let retry = mhstr.match(strictQuery ??= prepQuery(termTpl, true, true));
				if (retry)
					score(idx, mhstr, retry, m, failed);
			}
		}

		// Boundary checks and intraFilt can reject rows that passed filter().
		if (ii < len) {
			for (let k in info)
				info[k].length = ii;
		}

		return info;
	};

	// outOfOrder: true permits up to 5! = 120 permutations. A number sets a custom limit.
	const OOO_TERMS_LIMIT = 5;

	// returns [idxs, info, order]
	const search = (haystack, needle, outOfOrder, infoThresh = 1e3, preFiltered) => {
		if (outOfOrder === true)
			outOfOrder = OOO_TERMS_LIMIT;

		let negs = [];

		if (needle.includes('-')) {
			needle = needle.replace(NEGS_RE, m => {
				if (m[0] == '"')
					return m;

				let neg = m.trim().slice(1);
				neg = neg[0] == '"' ? neg.slice(1, -1) : neg.replace(PUNCT_RE, '');

				if (neg != '')
					negs.push(escapeRegExp(neg));

				return '';
			});
		}

		let cased = outOfOrder > 0 ? [] : null;
		let terms = split(needle, false, cased);

		let exclude;

		if (negs.length > 0) {
			let negsRe = new RegExp(negs.join('|'), 'i' + uFlag);
			exclude = idxs => idxs.filter(idx => !negsRe.test(haystack[idx]));

			if (terms.length == 0) {
				if (preFiltered != null)
					return [exclude(preFiltered), null, null];

				let idxs = [];

				for (let i = 0; i < haystack.length; i++) {
					if (!negsRe.test(haystack[i]))
						idxs.push(i);
				}

				return [idxs, null, null];
			}
		}
		else if (terms.length == 0)
			// No searchable terms or exclusions remain. An aborted search differs from zero matches.
			return [null, null, null];

		let needles, matches, termTpl;

		if (cased && terms.length > 1) {
			// Every term must match, regardless of order. Filter by the longest terms first
			// so each permutation searches only the rows that contain all terms.
			// The cased terms retain the original order for the first permutation.
			terms.sort((a, b) => b.length - a.length);

			for (let term of terms) {
				if (preFiltered?.length == 0)
					return [[], null, null];

				preFiltered = filter(haystack, term, preFiltered);
			}

			// Above the permutation limit, return unranked AND matches.
			if (terms.length > outOfOrder)
				return [exclude ? exclude(preFiltered) : preFiltered, null, null];

			needles = permute(cased, perm => perm.join(' '));

			// Each raw hit belongs to its first matching permutation. Only misses stay in preFiltered.
			matches = [];
			for (let perm of needles) {
				// Keep empty groups: info() can retry rejected rows in later permutations.
				matches.push(preFiltered.length ? filterTerms(haystack, prepTerms(split(perm)), preFiltered, true) : []);
			}
		}
		else {
			// For an ordered search or a single term, preFiltered already contains the positive matches.
			needles = [needle];

			if (preFiltered == null)
				termTpl = prepTerms(terms);

			matches = [termTpl ? filterTerms(haystack, termTpl) : preFiltered.slice()];
		}

		if (exclude)
			matches = matches.map(exclude);

		let raw = matches.length == 1 ? matches[0] : [].concat(...matches);
		let retInfo = null;
		let retOrder = null;

		// Count after exclusions but before info() can reject rows.
		if (raw.length <= infoThresh) {
			retInfo = {};
			retOrder = [];

			// Rank each permutation separately, then combine the results in permutation order.
			let retry;
			for (let ni = 0; ni < matches.length; ni++) {
				let needle = needles[ni];
				let idxs = matches[ni];

				if (retry?.length)
					idxs = idxs.concat(filter(haystack, needle, retry));

				if (idxs.length == 0)
					continue;

				let _info = info(idxs, haystack, needle, termTpl);

				// A raw hit can fail info() in one permutation but pass in another.
				if (ni + 1 < matches.length && (retry?.length || _info.idx.length < idxs.length)) {
					let accepted = new Set(_info.idx);
					retry = (retry ?? []).concat(matches[ni]).filter(idx => !accepted.has(idx));
				}

				let order = opts.sort(_info, haystack, needle, compare);

				// Custom sorts can retain or reuse arrays. Only return our own arrays directly.
				if (matches.length == 1 && opts.sort === OPTS.sort)
					return [raw, _info, order];

				// Offsets count rows that passed info(), not raw hits.
				if (ni > 0) {
					for (let i = 0; i < order.length; i++)
						order[i] += retOrder.length;
				}

				for (let k in _info)
					retInfo[k] = (retInfo[k] ?? []).concat(_info[k]);

				retOrder = retOrder.concat(order);
			}
		}

		return [raw, retInfo, retOrder];
	};

	return {
		search,
		split: (needle, keepCase) => split(needle, keepCase),
		filter,
		info: (idxs, haystack, needle) => info(idxs, haystack, needle),
		sort: opts.sort,
	};
}

const latinize = (() => {
	let accents = {
		A: 'ÁÀÃÂÄĄĂÅĀǍ',
		a: 'áàãâäąăåāǎ',
		E: 'ÉÈÊËĖĘĚĒ',
		e: 'éèêëęěē',
		I: 'ÍÌÎÏĮİĪǏ',
		i: 'íìîïįıīǐ',
		O: 'ÓÒÔÕÖŐŌǑØ',
		o: 'óòôõöőōǒø',
		U: 'ÚÙÛÜŪŲŮŰǓ',
		u: 'úùûüūųůűǔ',
		C: 'ÇČĆ',
		c: 'çčć',
		D: 'ĎĐ',
		d: 'ďđ',
		G: 'ĞĢ',
		g: 'ğģ',
		K: 'Ķ',
		k: 'ķ',
		L: 'ŁĹĽĻ',
		l: 'łĺľļ',
		N: 'ÑŃŇŅ',
		n: 'ñńňņ',
		R: 'ŘŔ',
		r: 'řŕ',
		S: 'ŠŚȘŞ',
		s: 'šśșş',
		T: 'ŢȚŤ',
		t: 'ţțť',
		W: 'Ŵ',
		w: 'ŵ',
		Y: 'ÝŸŶ',
		y: 'ýÿŷ',
		Z: 'ŻŹŽ',
		z: 'żźž'
	};

	// str.normalize("NFD").replace(/\p{Diacritic}/gu, "")

	let accentsMap = {};
	let accentsTpl = '';

	for (let r in accents) {
		accentsTpl += accents[r];
		for (let a of accents[r])
			accentsMap[a] = r;
	}

	let accentsRe = new RegExp(`[${accentsTpl}]`, 'g');
	let replacer = m => accentsMap[m];

	return strings => {
		if (typeof strings == 'string')
			return strings.replace(accentsRe, replacer);

		let out = Array(strings.length);
		for (let i = 0; i < strings.length; i++)
			out[i] = strings[i].replace(accentsRe, replacer);
		return out;
	};
})();

// https://stackoverflow.com/questions/9960908/permutations-in-javascript/37580979#37580979
// Both callers supply a private work array. Search needs only the joined strings.
function permute(arr, emit) {
	let length = arr.length,
		result = [emit(arr)],
		c = new Array(length).fill(0),
		i = 1, k, p;

	while (i < length) {
		if (c[i] < i) {
			k = i % 2 && c[i];
			p = arr[i];
			arr[i] = arr[k];
			arr[k] = p;
			++c[i];
			i = 1;
			result.push(emit(arr));
		} else {
			c[i] = 0;
			++i;
		}
	}

	return result;
}

const _mark = (part, matched) => matched ? `<mark>${part}</mark>` : part;
const _append = (acc, part) => acc + part;

function highlight(str, ranges, mark = _mark, accum = '', append = _append) {
	accum = append(accum, mark(str.substring(0, ranges[0]), false)) ?? accum;

	for (let i = 0; i < ranges.length - 1; i++)
		accum = append(accum, mark(str.substring(ranges[i], ranges[i+1]), i % 2 == 0)) ?? accum;

	return append(accum, mark(str.substring(ranges[ranges.length - 1]), false)) ?? accum;
}

uFuzzy.latinize = latinize;
uFuzzy.permute = arr => {
	let idxs = permute([...Array(arr.length).keys()], perm => perm.slice()).sort((a,b) => {
		for (let i = 0; i < a.length; i++) {
			if (a[i] != b[i])
				return a[i] - b[i];
		}
		return 0;
	});

	return idxs.map(pi => pi.map(i => arr[i]));
};
uFuzzy.highlight = highlight;