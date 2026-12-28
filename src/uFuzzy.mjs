const DEBUG = false;

const cmp = (a, b) => a > b ? 1 : a < b ? -1 : 0;

const inf = Infinity;

// https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions#escaping
const escapeRegExp = str => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const PUNCT_RE = /\p{P}/gu;

const LATIN_UPPER = /A-Z/g;
const LATIN_LOWER = /a-z/g;

const COLLATE_ARGS = ['en', { numeric: true, sensitivity: 'base' }];

const swapAlpha = (str, upper, lower) => str.replace(LATIN_UPPER, upper).replace(LATIN_LOWER, lower);

const OPTS = {
	// whether regexps use a /u unicode flag
	unicode: false,

	alpha: null,

	// term segmentation & punct/whitespace merging
	interSplit: "[^A-Za-z\\d']+",
	intraSplit: "[a-z][A-Z]",

	// inter bounds that will be used to increase lft2/rgt2 info counters
	interBound: "[^A-Za-z\\d]",
	// intra bounds that will be used to increase lft1/rgt1 info counters
	intraBound: "[A-Za-z]\\d|\\d[A-Za-z]|[a-z][A-Z]",

	// inter-bounds mode
	// 2 = strict (will only match 'man' on whitepace and punct boundaries: Mega Man, Mega_Man, mega.man)
	// 1 = loose  (plus allowance for alpha-num and case-change boundaries: MegaMan, 0007man)
	// 0 = any    (will match 'man' as any substring: megamaniac)
	interLft: 0,
	interRgt: 0,

	// allowance between terms
	interChars: '.',
	interIns: inf,

	// allowance between chars in terms
	intraChars: "[a-z\\d']", // internally case-insensitive
	intraIns: null,

	intraContr: "'[a-z]{1,2}\\b",

	// multi-insert or single-error mode
	intraMode: 0,

	// single-error bounds for errors within terms, default requires exact first char
	intraSlice: [1, inf],

	// single-error tolerance toggles
	intraSub: null,
	intraTrn: null,
	intraDel: null,

	// can post-filter matches that are too far apart in distance or length
	// (since intraIns is between each char, it can accum to nonsense matches)
	intraFilt: (term, match, index) => true, // should this also accept WIP info?

	toUpper: str => str.toLocaleUpperCase(),
	toLower: str => str.toLocaleLowerCase(),
	compare: null,

	// final sorting fn
	sort: (info, haystack, needle, compare = cmp) => {
		let {
			idx,
			chars,
			terms,
			interLft2,
			interLft1,
		//	interRgt2,
		//	interRgt1,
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
			// most prefix bounds, boosted by full term matches
			(
				(terms[ib] + interLft2[ib] + 0.5 * interLft1[ib]) -
				(terms[ia] + interLft2[ia] + 0.5 * interLft1[ia])
			) ||
			// highest density of match (least span)
		//	span[ia] - span[ib] ||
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

		_interSplit = swapAlpha(_interSplit, upper, lower);
		_intraSplit = swapAlpha(_intraSplit, upper, lower);
		_interBound = swapAlpha(_interBound, upper, lower);
		_intraBound = swapAlpha(_intraBound, upper, lower);
		intraChars = swapAlpha(intraChars, upper, lower);
		intraContr = swapAlpha(intraContr, upper, lower);
	}

	let uFlag = unicode ? 'u' : '';

	const quotedAny = '".+?"';
	const EXACTS_RE = new RegExp(`(${quotedAny})`, uFlag);
	const NEGS_RE = new RegExp(`${quotedAny}|(?:\\s+|^)-(?:${quotedAny}|${intraChars}+)`, 'gi' + uFlag);

	let { intraRules } = opts;

	if (intraRules == null) {
		intraRules = p => {
			// default is exact term matches only
			let _intraSlice = OPTS.intraSlice, // requires first char
				_intraIns = 0,
				_intraSub = 0,
				_intraTrn = 0,
				_intraDel = 0;

			// only-digits strings should match exactly, else special rules for short strings
			if (/[^\d]/.test(p)) {
				let plen = p.length;

				// prevent junk matches by requiring stricter rules for short terms
				if (plen <= 4) {
					if (plen >= 3) {
						// one swap in non-first char when 3-4 chars
						_intraTrn = Math.min(intraTrn, 1);

						// or one insertion when 4 chars
						if (plen == 4)
							_intraIns = Math.min(intraIns, 1);
					}
					// else exact match when 1-2 chars
				}
				// use supplied opts
				else {
					_intraSlice = intraSlice;
					_intraIns = intraIns,
					_intraSub = intraSub,
					_intraTrn = intraTrn,
					_intraDel = intraDel;
				}
			}

			return {
				intraSlice: _intraSlice,
				intraIns: _intraIns,
				intraSub: _intraSub,
				intraTrn: _intraTrn,
				intraDel: _intraDel,
			};
		};
	}

	let withIntraSplit = !!_intraSplit;

	let intraSplit = new RegExp(_intraSplit, 'g' + uFlag);
	let interSplit = new RegExp(_interSplit, 'g' + uFlag);

	let trimRe = new RegExp('^' + _interSplit + '|' + _interSplit + '$', 'g' + uFlag);
	let contrsRe = new RegExp(intraContr, 'gi' + uFlag);

	const split = (needle, keepCase = false, cased) => {
		let parts = needle.split(EXACTS_RE);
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

			if (withIntraSplit && intraSplit.test(part))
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

	const NUM_OR_ALPHA_RE = /[^\d]+|\d+/g;

	// Strict bounds must not consume a separator shared by adjacent terms.
	const word = `[${alpha ?? 'a-z'}\\d]`;
	const prefix = interLft ? `(?<!${word})` : '';
	const suffix = interRgt ? `(?!${word})` : '';
	const loose = interLft == 1 || interRgt == 1;
	const gapTpl = lazyRepeat(opts.interChars, opts.interIns);
	let gapRe;

	const prepTerms = (parts, captureChars = false) => {

		// split out any detected contractions for each term that become required suffixes
		let contrs = Array(parts.length).fill('');
		parts = parts.map((p, pi) => p[0] === '"' ? p : p.replace(contrsRe, m => {
			contrs[pi] = escapeRegExp(m);
			return '';
		}));

		// array of regexp tpls for each term
		let reTpl;

		// allows single mutations within each term
		if (intraMode == 1) {
			reTpl = parts.map((p, pi) => {
				if (p[0] === '"')
					return escapeRegExp(p.slice(1, -1));

				let reTpl = '';

				// split into numeric and alpha parts, so numbers are only matched as following punct or alpha boundaries, without swaps or insertions
				for (let m of p.matchAll(NUM_OR_ALPHA_RE)) {
					let p = m[0];

					let {
						intraSlice,
						intraIns,
						intraSub,
						intraTrn,
						intraDel,
					} = intraRules(p);

					let literal = escapeRegExp(p);
					if (intraIns + intraSub + intraTrn + intraDel == 0)
						reTpl += literal + contrs[pi];
					else {
						let [lftIdx, rgtIdx] = intraSlice;
						let lftChar = escapeRegExp(p.slice(0, lftIdx));
						let rgtChar = escapeRegExp(p.slice(rgtIdx));
						let chars = p.slice(lftIdx, rgtIdx);

						// Custom splits can retain regexp syntax. Keep escapes intact across edits.
						if (literal != p)
							chars = chars.split('').map(escapeRegExp);
						let slice = (i, j) => literal == p ? chars.slice(i, j) : chars.slice(i, j).join('');

						// neg lookahead to prefer matching 'Test' instead of 'tTest' in ManifestTest or fittest
						// but skip when search term contains leading repetition (aardvark, aaa)
						if (intraIns == 1 && lftChar.length == 1 && lftChar != chars[0])
							lftChar += '(?!' + lftChar + ')';

						let numChars = chars.length;

						let variants = [literal];

						// variants with single char substitutions
						if (intraSub) {
							for (let i = 0; i < numChars; i++)
								variants.push(lftChar + slice(0, i) + intraChars + slice(i + 1) + rgtChar);
						}

						// variants with single transpositions
						if (intraTrn) {
							for (let i = 0; i < numChars - 1; i++) {
								if (chars[i] != chars[i+1])
									variants.push(lftChar + slice(0, i) + chars[i+1] + chars[i] + slice(i + 2) + rgtChar);
							}
						}

						// variants with single char omissions
						if (intraDel) {
							for (let i = 0; i < numChars; i++)
								variants.push(lftChar + slice(0, i + 1) + '?' + slice(i + 1) + rgtChar);
						}

						// variants with single char insertions
						if (intraIns) {
							let intraInsTpl = lazyRepeat(intraChars, 1);

							for (let i = 0; i < numChars; i++)
								variants.push(lftChar + slice(0, i) + intraInsTpl + slice(i) + rgtChar);
						}

						reTpl += '(?:' + variants.join('|') + ')' + contrs[pi];
					}
				}

			//	console.log(reTpl);

				return reTpl;
			});
		}
		else {
			let intraInsTpl = lazyRepeat(intraChars, intraIns);

			// capture at char level
			if (captureChars) {
				// sadly, we also have to capture the inter-term junk via parenth-wrapping .*?
				// to accum other capture groups' indices for \b boosting during scoring
				intraInsTpl = ')(' + intraInsTpl + ')(';
			}

			reTpl = parts.map((p, pi) => {
				if (p[0] === '"')
					return escapeRegExp(p.slice(1, -1));
				if (intraIns == 0)
					return escapeRegExp(p) + contrs[pi];

				let chars = p.split('').map(escapeRegExp);
				// Prefer Test over tTest, except for repeated initials like aardvark.
				if (intraIns == 1 && chars.length > 1 && chars[0] != chars[1])
					chars[0] += '(?!' + chars[0] + ')';

				return chars.join(intraInsTpl) + contrs[pi];
			});
		}

		return reTpl;
	};

	const prepQuery = (reTpl, capt = false, strict = false, interOR = false) => {
		let preTpl = strict || interLft == 2 ? prefix : '';
		let sufTpl = strict || interRgt == 2 ? suffix : '';
		let interCharsTpl = sufTpl + gapTpl + preTpl;

		// capture at word level
		if (capt) {
			if (interOR) {
				// this is basically for doing .matchAll() occurence counting and highlighting without needing permuted ooo needles
				reTpl = preTpl + '(' + reTpl.join(')' + sufTpl + '|' + preTpl + '(') + ')' + sufTpl;
			}
			else {
				// sadly, we also have to capture the inter-term junk via parenth-wrapping .*?
				// to accum other capture groups' indices for \b boosting during scoring
				reTpl = '(' + reTpl.join(')(' + interCharsTpl + ')(') + ')';
				reTpl = '(.??' + preTpl + ')' + reTpl + '(' + sufTpl + '.*)'; // nit: trailing capture here assumes interIns = Inf
			}
		}
		else {
			reTpl = reTpl.join(interCharsTpl);
			reTpl = preTpl + reTpl + sufTpl;
		}

	//	console.log(reTpl);

		return new RegExp(reTpl, 'i' + uFlag);
	};

	const filter = (haystack, needle, idxs) => {
		DEBUG && console.time('filter');

		let parts = split(needle);
		if (parts.length == 0)
			return null;

		let query = prepQuery(prepTerms(parts));
		let out = [];

		if (idxs != null) {
			for (let i = 0; i < idxs.length; i++) {
				let idx = idxs[i];
				query.test(haystack[idx]) && out.push(idx);
			}
		}
		else {
			for (let i = 0; i < haystack.length; i++)
				query.test(haystack[i]) && out.push(i);
		}

		DEBUG && console.timeEnd('filter');

		return out;
	};

	let withIntraBound = !!_intraBound;

	let interBound = new RegExp(_interBound, uFlag);
	let intraBound = new RegExp(_intraBound, uFlag);

	const innerBound = (str, i) => withIntraBound && intraBound.test(str[i-1] + str[i]) ? 1 : 0;
	const lftBound = (str, i) => i == 0          || interBound.test(str[i-1]) ? 2 : innerBound(str, i);
	const rgtBound = (str, i) => i == str.length || interBound.test(str[i])   ? 2 : innerBound(str, i);

	const info = (idxs, haystack, needle) => {
		DEBUG && console.time('info');

		let _termsCased = [];
		let _terms = split(needle, false, _termsCased);
		let termTpl = prepTerms(_terms);
		let rangeTpl = intraMode == 0 && intraIns > 0 ? prepTerms(_terms, true) : null;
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

		let field = Array(len).fill(0);

		let info = {
			// idx in haystack
			idx: Array(len),

			// start of match
			start: field.slice(),
			// length of match
		//	span: field.slice(),

			// contiguous chars matched
			chars: field.slice(),

			// case matched in term (via term.includes(match))
			cases: field.slice(),

			// contiguous (no fuzz) and bounded terms (intra=0, lft2/1, rgt2/1)
			// excludes terms that are contiguous but have < 2 bounds (substrings)
			terms: field.slice(),

			// cumulative length of unmatched chars (fuzz) within span
			interIns: field.slice(), // between terms
			intraIns: field.slice(), // within terms

			// interLft/interRgt counters
			interLft2: field.slice(),
			interRgt2: field.slice(),
			interLft1: field.slice(),
			interRgt1: field.slice(),

			ranges: Array(len),
		};

		let ii = 0;

		// Captures are [full, junk, term, junk, term, junk]. Return the failed
		// capture only when a later term could have cut off local refinement.
		const score = (idx, mhstr, m, prev, failed) => {
			// leading junk
			let start = m.index + m[1].length;
			let prevPos = prev && prev.index + prev[1].length;

			let idxAcc = start;
		//	let span = m[0].length;

			let lft2 = 0;
			let lft1 = 0;
			let rgt2 = 0;
			let rgt1 = 0;
			let chars = 0;
			let terms = 0;
			let cases = 0;
			let inter = 0;
			let intra = 0;

			let refine = queryR && [];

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

						refine?.push(idxAcc, groupLen, idxOf, termLen);
						idxAcc += refineMatch(m, k, idxOf, termLen);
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
			info.interLft2[ii] = lft2;
			info.interLft1[ii] = lft1;
			info.interRgt2[ii] = rgt2;
			info.interRgt1[ii] = rgt1;
			info.chars[ii]     = chars;
			info.terms[ii]     = terms;
			info.cases[ii]     = cases;
			info.interIns[ii]  = inter;
			info.intraIns[ii]  = intra;

			info.start[ii] = start;
		//	info.span[ii] = span;

			// Only MultiInsert needs separate character captures for highlighting.
			if (queryR) {
				m = mhstr.match(prev ? (strictQueryR ??= prepQuery(rangeTpl, true, true)) : queryR);
				idxAcc = m.index + m[1].length;

				// An empty gap shares the next term's offset. Only visit text captures.
				for (let i = 2, ri = 0; ri < refine.length && i < m.length; i+=2) {
					if (refine[ri] == idxAcc) {
						let groupLen = refine[ri+1];
						let idxOf    = refine[ri+2];
						let termLen  = refine[ri+3];

						// advance to end of original (full) group match that includes intra-junk
						let j = i;
						let v = '';
						for (let _len = 0; _len < groupLen; j++) {
							v += m[j];
							_len += m[j].length;
						}

						m.splice(i, j - i, v);

						idxAcc += refineMatch(m, i, idxOf, termLen);

						ri += 4;
					}
					idxAcc += m[i].length + m[i+1].length;
				}
			}

			idxAcc = m.index + m[1].length;

			let ranges = info.ranges[ii] = [];
			let from = idxAcc;
			let to = idxAcc;

			for (let i = 2; i < m.length; i++) {
				let len = m[i].length;

				idxAcc += len;

				if (i % 2 == 0)
					to = idxAcc;
				else if (len > 0) {
					ranges.push(from, to);
					from = to = idxAcc;
				}
			}

			if (to > from)
				ranges.push(from, to);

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

		// trim arrays
		if (ii < idxs.length) {
			for (let k in info)
				info[k] = info[k].slice(0, ii);
		}

		DEBUG && console.timeEnd('info');

		return info;
	};

	const refineMatch = (m, k, idxInNext, termLen) => {
		// shift the current group into the prior junk
		let prepend = m[k] + m[k+1].slice(0, idxInNext);
		m[k-1] += prepend;
		m[k]    = m[k+1].slice(idxInNext, idxInNext + termLen);
		m[k+1]  = m[k+1].slice(idxInNext + termLen);
		return prepend.length;
	};

	const OOO_TERMS_LIMIT = 5;

	// returns [idxs, info, order]
	const _search = (haystack, needle, outOfOrder, infoThresh = 1e3, preFiltered) => {
		outOfOrder = !outOfOrder ? 0 : outOfOrder === true ? OOO_TERMS_LIMIT : outOfOrder;

		let needles = null;
		let matches = null;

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
		else {
			// abort search (needle is empty after pre-processing, e.g. no alpha-numeric chars)
			if (terms.length == 0)
				return [null, null, null];
		}

	//	console.log(negs);
	//	console.log(needle);

		if (outOfOrder > 0) {
			// since uFuzzy is an AND-based search, we can iteratively pre-reduce the haystack by searching
			// for each term in isolation before running permutations on what's left.
			// this is a major perf win. e.g. searching "test man ger pp a" goes from 570ms -> 14ms
			if (terms.length > 1) {
				// longest -> shortest
				let terms2 = terms.slice().sort((a, b) => b.length - a.length);

				for (let ti = 0; ti < terms2.length; ti++) {
					// no haystack item contained all terms
					if (preFiltered?.length == 0)
						return [[], null, null];

					preFiltered = filter(haystack, terms2[ti], preFiltered);
				}

				// avoid combinatorial explosion by limiting outOfOrder to 5 terms (120 max searches)
				// fall back to just filter() otherwise
				if (terms.length > outOfOrder)
					return [exclude ? exclude(preFiltered) : preFiltered, null, null];

				needles = permute(cased).map(perm => perm.join(' '));

				// filtered matches for each needle excluding same matches for prior needles
				matches = [];

				// keeps track of already-matched idxs to skip in follow-up permutations
				let matchedIdxs = new Set();

				for (let ni = 0; ni < needles.length; ni++) {
					if (matchedIdxs.size < preFiltered.length) {
						// filter further for this needle, exclude already-matched
						let preFiltered2 = preFiltered.filter(idx => !matchedIdxs.has(idx));

						let matched = filter(haystack, needles[ni], preFiltered2);

						for (let j = 0; j < matched.length; j++)
							matchedIdxs.add(matched[j]);

						matches.push(matched);
					}
					else
						matches.push([]);
				}
			}
		}

		// non-ooo or ooo w/single term
		if (needles == null) {
			needles = [needle];
			matches = [preFiltered ?? filter(haystack, needle)];
		}

		let retInfo = null;
		let retOrder = null;

		if (exclude)
			matches = matches.map(exclude);

		let matchCount = matches.reduce((acc, idxs) => acc + idxs.length, 0);

		// rank, sort, concat
		if (matchCount <= infoThresh) {
			retInfo = {};
			retOrder = [];

			let retry;
			for (let ni = 0; ni < matches.length; ni++) {
				let needle = needles[ni];
				let idxs = matches[ni];
				if (retry?.length)
					idxs = idxs.concat(filter(haystack, needle, retry));

				if (idxs.length == 0)
					continue;

				let _info = info(idxs, haystack, needle);

				// A raw hit can fail info() in one permutation but pass in another.
				if (ni + 1 < matches.length && (retry?.length || _info.idx.length < idxs.length)) {
					let accepted = new Set(_info.idx);
					retry = (retry ?? []).concat(matches[ni]).filter(idx => !accepted.has(idx));
				}
				let order = opts.sort(_info, haystack, needle, compare);

				// offset idxs for concat'ing infos
				if (ni > 0) {
					for (let i = 0; i < order.length; i++)
						order[i] += retOrder.length;
				}

				for (let k in _info)
					retInfo[k] = (retInfo[k] ?? []).concat(_info[k]);

				retOrder = retOrder.concat(order);
			}
		}

		return [
			[].concat(...matches),
			retInfo,
			retOrder,
		];
	};

	return {
		search: (...args) => {
			DEBUG && console.time('search');
			let out = _search(...args);
			DEBUG && console.timeEnd('search');
			return out;
		},
		split: (needle, keepCase) => split(needle, keepCase),
		filter,
		info,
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
		accents[r].split('').forEach(a => {
			accentsTpl += a;
			accentsMap[a] = r;
		});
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
function permute(arr) {
	arr = arr.slice();

	let length = arr.length,
		result = [arr.slice()],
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
			result.push(arr.slice());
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

	for (let i = 0; i < ranges.length; i+=2) {
		let fr = ranges[i];
		let to = ranges[i+1];

		accum = append(accum, mark(str.substring(fr, to), true)) ?? accum;

		if (i < ranges.length - 3)
			accum = append(accum, mark(str.substring(ranges[i+1], ranges[i+2]), false)) ?? accum;
	}

	accum = append(accum, mark(str.substring(ranges[ranges.length - 1]), false)) ?? accum;

	return accum;
}

uFuzzy.latinize = latinize;
uFuzzy.permute = arr => {
	let idxs = permute([...Array(arr.length).keys()]).sort((a,b) => {
		for (let i = 0; i < a.length; i++) {
			if (a[i] != b[i])
				return a[i] - b[i];
		}
		return 0;
	});

	return idxs.map(pi => pi.map(i => arr[i]));
};
uFuzzy.highlight = highlight;