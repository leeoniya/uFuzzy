/**
* Copyright (c) 2026, Leon Sorokin
* All rights reserved. (MIT Licensed)
*
* uFuzzy.js (μFuzzy)
* A tiny, efficient fuzzy matcher that doesn't suck
* https://github.com/leeoniya/uFuzzy (v1.0.19)
*/
"use strict";
var uFuzzy = (function() {
	// src/uFuzzy.mjs
	const cmp = (a, b) => a > b ? 1 : a < b ? -1 : 0;
	const inf = 1e400;
	const SPECIAL_RE = /[.*+?^${}()|[\]\\]/g;
	const escapeRegExp = (str) => SPECIAL_RE.test(str) ? str.replace(SPECIAL_RE, "\\$&") : str;
	const PUNCT_RE = /\p{P}/gu;
	const COLLATE_ARGS = ["en", {
		numeric: true,
		sensitivity: "base"
	}];
	const OPTS = {
		unicode: false,
		alpha: null,
		interSplit: "[^A-Za-z\\d']+",
		intraSplit: "[a-z][A-Z]",
		interBound: "[^A-Za-z\\d]",
		intraBound: "[A-Za-z]\\d|\\d[A-Za-z]|[a-z][A-Z]",
		interLft: 0,
		interRgt: 0,
		interChars: ".",
		interIns: inf,
		intraChars: "[a-z\\d']",
		intraIns: null,
		intraContr: "'[a-z]{1,2}\\b",
		intraMode: 0,
		intraSlice: [1, inf],
		intraSub: null,
		intraTrn: null,
		intraDel: null,
		intraFilt: (term, match, index) => true,
		toUpper: (str) => str.toLocaleUpperCase(),
		toLower: (str) => str.toLocaleLowerCase(),
		compare: null,
		sort: (info, haystack, needle, compare = cmp) => {
			let { idx, chars, terms, interLft2, interLft1, start, intraIns, interIns, cases } = info;
			return idx.map((v, i) => i).sort((ia, ib) => chars[ib] - chars[ia] || intraIns[ia] - intraIns[ib] || terms[ib] + interLft2[ib] + .5 * interLft1[ib] - (terms[ia] + interLft2[ia] + .5 * interLft1[ia]) || interIns[ia] - interIns[ib] || start[ia] - start[ib] || cases[ib] - cases[ia] || compare(haystack[idx[ia]], haystack[idx[ib]]));
		}
	};
	const lazyRepeat = (chars, limit) => limit == 0 ? "" : limit == 1 ? chars + "??" : limit == inf ? chars + "*?" : chars + `{0,${limit}}?`;
	function uFuzzy(opts) {
		opts = Object.assign({}, OPTS, opts);
		let { unicode, interLft, interRgt, intraMode, intraSlice, intraIns, intraSub, intraTrn, intraDel, intraContr, intraSplit: _intraSplit, interSplit: _interSplit, intraBound: _intraBound, interBound: _interBound, intraChars, toUpper, toLower, compare } = opts;
		intraIns ??= intraMode;
		intraSub ??= intraMode;
		intraTrn ??= intraMode;
		intraDel ??= intraMode;
		compare ??= typeof Intl == "undefined" ? cmp : new Intl.Collator(...COLLATE_ARGS).compare;
		let alpha = opts.letters ?? opts.alpha;
		if (alpha != null) {
			let upper = toUpper(alpha);
			let lower = toLower(alpha);
			let swapAlpha = (str) => str.replace(/A-Z/g, upper).replace(/a-z/g, lower);
			_interSplit = swapAlpha(_interSplit);
			_intraSplit = swapAlpha(_intraSplit);
			_interBound = swapAlpha(_interBound);
			_intraBound = swapAlpha(_intraBound);
			intraChars = swapAlpha(intraChars);
			intraContr = swapAlpha(intraContr);
		}
		let uFlag = unicode ? "u" : "";
		const quotedAny = "\".+?\"";
		const EXACTS_RE = new RegExp(`(${quotedAny})`, uFlag);
		const NEGS_RE = new RegExp(`${quotedAny}|(?:\\s+|^)-(?:${quotedAny}|${intraChars}+)`, "gi" + uFlag);
		const intraRules = opts.intraRules ?? ((p) => {
			let len = /^\d/.test(p) ? 0 : p.length;
			let full = len > 4;
			return {
				intraSlice: full ? intraSlice : OPTS.intraSlice,
				intraIns: full ? intraIns : len == 4 ? Math.min(intraIns, 1) : 0,
				intraSub: full ? intraSub : 0,
				intraTrn: full ? intraTrn : len >= 3 ? Math.min(intraTrn, 1) : 0,
				intraDel: full ? intraDel : 0
			};
		});
		let intraSplit = new RegExp(_intraSplit, "g" + uFlag);
		let interSplit = new RegExp(_interSplit, "g" + uFlag);
		let trimRe = new RegExp("^" + _interSplit + "|" + _interSplit + "$", "g" + uFlag);
		let contrsRe = new RegExp(intraContr, "gi" + uFlag);
		const split = (needle, keepCase = false, cased) => {
			let parts = needle.includes("\"") ? needle.split(EXACTS_RE) : [needle];
			let terms = [];
			for (let i = 0; i < parts.length; i++) {
				let part = parts[i];
				if (i % 2) {
					terms.push(part);
					cased?.push(part);
					continue;
				}
				part = part.replace(trimRe, "");
				if (!part) continue;
				let orig = part;
				if (!keepCase) part = toLower(part);
				let folded = part;
				let from = 0;
				let offsets;
				if (cased && orig.length != folded.length) {
					offsets = [0];
					for (let i = 0, j = 0; i < orig.length; i++) offsets[j += toLower(orig[i]).length] = i + 1;
				}
				if (_intraSplit && intraSplit.test(part)) part = part.replace(intraSplit, (m) => m[0] + " " + m[1]);
				for (let term of part.split(interSplit)) {
					if (term == "") continue;
					terms.push(term);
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
		const word = `[${alpha ?? "a-z"}\\d]`;
		const prefix = interLft ? `(?<!${word})` : "";
		const suffix = interRgt ? `(?!${word})` : "";
		const loose = interLft == 1 || interRgt == 1;
		const gapTpl = lazyRepeat(opts.interChars, opts.interIns);
		let gapRe;
		const intraInsTpl = lazyRepeat(intraChars, intraMode == 1 ? 1 : intraIns);
		const singleError = (p) => {
			let { intraSlice, intraIns, intraSub, intraTrn, intraDel } = intraRules(p);
			let literal = escapeRegExp(p);
			if (intraIns + intraSub + intraTrn + intraDel == 0) return literal;
			let [lftIdx, rgtIdx] = intraSlice;
			let lft = p.slice(0, lftIdx);
			let rgt = p.slice(rgtIdx);
			let chars = p.slice(lftIdx, rgtIdx);
			if (literal != p) {
				lft = escapeRegExp(lft);
				rgt = escapeRegExp(rgt);
				chars = chars.split("").map(escapeRegExp);
			}
			if (intraIns == 1 && lft.length == 1 && lft != chars[0]) lft += "(?!" + lft + ")";
			let variants = [literal];
			let slice = (i, j) => literal == p ? chars.slice(i, j) : chars.slice(i, j).join("");
			let edit = (i, j, replacement) => variants.push(lft + slice(0, i) + replacement + slice(j) + rgt);
			if (intraSub) for (let i = 0; i < chars.length; i++) edit(i, i + 1, intraChars);
			if (intraTrn) {
				for (let i = 0; i < chars.length - 1; i++) if (chars[i] != chars[i + 1]) edit(i, i + 2, chars[i + 1] + chars[i]);
			}
			if (intraDel) for (let i = 1; i <= chars.length; i++) edit(i, i, "?");
			if (intraIns) for (let i = 0; i < chars.length; i++) edit(i, i, intraInsTpl);
			return "(?:" + variants.join("|") + ")";
		};
		const prepTerms = (parts, ranges) => parts.map((p, i) => {
			let contr = "";
			if (p[0] != "\"" && contrsRe.test(p)) p = p.replace(contrsRe, (m) => {
				contr = escapeRegExp(m);
				return "";
			});
			if (p[0] == "\"") {
				let literal = escapeRegExp(p.slice(1, -1));
				if (ranges) ranges[i] = literal;
				return literal;
			}
			if (intraMode == 1) {
				let tpl = "";
				for (let run of p.match(/\D+|\d+/g) ?? []) tpl += singleError(run) + contr;
				return tpl;
			}
			let literal = escapeRegExp(p);
			if (intraIns == 0) return literal + contr;
			let chars = p.split("");
			if (literal != p) chars = chars.map(escapeRegExp);
			if (intraIns == 1 && chars.length > 1 && chars[0] != chars[1]) chars[0] += "(?!" + chars[0] + ")";
			if (ranges) ranges[i] = chars.join(")(" + intraInsTpl + ")(") + contr;
			return chars.join(intraInsTpl) + contr;
		});
		const prepQuery = (terms, capture, strict) => {
			let pre = strict || interLft == 2 ? prefix : "";
			let suf = strict || interRgt == 2 ? suffix : "";
			let gap = suf + gapTpl + pre;
			let pattern = capture ? "(" + pre + ")(" + terms.join(")(" + gap + ")(") + ")(" + suf + ".*)" : pre + terms.join(gap) + suf;
			return new RegExp(pattern, "i" + uFlag);
		};
		const filter = (haystack, needle, idxs) => filterTerms(haystack, prepTerms(split(needle)), idxs);
		const filterTerms = (haystack, termTpl, idxs, partition) => {
			if (termTpl.length == 0) return null;
			let query = prepQuery(termTpl);
			let out = [];
			if (idxs != null) {
				let remaining = 0;
				for (let i = 0; i < idxs.length; i++) {
					let idx = idxs[i];
					if (query.test(haystack[idx])) out.push(idx);
					else if (partition) idxs[remaining++] = idx;
				}
				if (partition) idxs.length = remaining;
			} else for (let i = 0; i < haystack.length; i++) query.test(haystack[i]) && out.push(i);
			return out;
		};
		let interBound = new RegExp(_interBound, uFlag);
		let intraBound = new RegExp(_intraBound, uFlag);
		const innerBound = (str, i) => _intraBound && intraBound.test(str[i - 1] + str[i]) ? 1 : 0;
		const lftBound = (str, i) => i == 0 || interBound.test(str[i - 1]) ? 2 : innerBound(str, i);
		const rgtBound = (str, i) => i == str.length || interBound.test(str[i]) ? 2 : innerBound(str, i);
		const info = (idxs, haystack, needle, termTpl) => {
			let _termsCased = [];
			let _terms = split(needle, false, _termsCased);
			let rangeTpl = intraMode == 0 && intraIns > 0 ? [] : null;
			if (!termTpl || rangeTpl || opts.intraRules) termTpl = prepTerms(_terms, rangeTpl);
			let query = prepQuery(termTpl, true);
			let queryR = rangeTpl && prepQuery(rangeTpl, true);
			let strictQuery, strictQueryR;
			let partsLen = _terms.length;
			let exacts = [];
			for (let j = 0; j < partsLen; j++) if (_terms[j][0] == "\"") {
				_termsCased[j] = _terms[j].slice(1, -1);
				_terms[j] = toLower(_termsCased[j]);
			}
			let len = idxs.length;
			let info = {
				idx: Array(len),
				start: Array(len),
				chars: Array(len),
				cases: Array(len),
				terms: Array(len),
				interIns: Array(len),
				intraIns: Array(len),
				interLft2: Array(len),
				interRgt2: Array(len),
				interLft1: Array(len),
				interRgt1: Array(len),
				ranges: Array(len)
			};
			let ii = 0;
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
				let refine;
				for (let j = 0, k = 2; j < partsLen; j++, k += 2) {
					let group = toLower(m[k]);
					let term = _terms[j];
					let termCased = _termsCased[j];
					let termLen = term.length;
					let groupLen = m[k].length;
					let fullMatch = group == term;
					let lft = fullMatch || interLft ? lftBound(mhstr, idxAcc) : 0;
					let rgt = lft >= interLft && (fullMatch || interRgt) ? rgtBound(mhstr, idxAcc + groupLen) : 0;
					if ((!fullMatch || lft < interLft || rgt < interRgt) && m[k + 1].length >= termLen) {
						let re = exacts[j] ??= new RegExp(escapeRegExp(term), "i" + uFlag);
						let junk = m[k + 1];
						let from = 0;
						while (from + termLen <= junk.length) {
							let idxOf = junk.slice(from).search(re);
							if (idxOf == -1) break;
							idxOf += from;
							from = idxOf + 1;
							let pos = idxAcc + groupLen + idxOf;
							let pre = lftBound(mhstr, pos);
							if (pre < interLft) continue;
							let suf = rgtBound(mhstr, pos + termLen);
							if (suf < interRgt) continue;
							if (j > 0 && (opts.interIns != inf || opts.interChars != ".")) {
								gapRe ??= new RegExp("^" + gapTpl + "$", "i" + uFlag);
								if (!gapRe.test(mhstr.slice(idxAcc - m[k - 1].length, pos))) break;
							}
							if (queryR) (refine ??= []).push(idxAcc, pos, pos + termLen);
							m[k - 1] += m[k] + junk.slice(0, idxOf);
							m[k] = junk.slice(idxOf, idxOf + termLen);
							m[k + 1] = junk.slice(idxOf + termLen);
							idxAcc = pos;
							group = term;
							groupLen = termLen;
							fullMatch = true;
							lft = pre;
							rgt = suf;
							if (j == 0) start = idxAcc;
							break;
						}
					}
					if (lft < interLft || rgt < interRgt) return j + 1 < partsLen ? k : 0;
					if (m[k] == termCased) cases++;
					if (fullMatch) {
						chars += termLen;
						lft == 2 && lft2++;
						lft == 1 && lft1++;
						rgt == 2 && rgt2++;
						rgt == 1 && rgt1++;
						if (lft && rgt) terms++;
					}
					if (groupLen > termLen) intra += groupLen - termLen;
					if (j > 0) inter += m[k - 1].length;
					if (!(prev && k < failed && idxAcc == prevPos && m[k] == prev[k]) && !opts.intraFilt(term, group, idxAcc)) return;
					if (prev) prevPos += prev[k].length + prev[k + 1].length;
					if (j < partsLen - 1) idxAcc += groupLen + m[k + 1].length;
				}
				info.idx[ii] = idx;
				info.start[ii] = start;
				info.interLft2[ii] = lft2;
				info.interLft1[ii] = lft1;
				info.interRgt2[ii] = rgt2;
				info.interRgt1[ii] = rgt1;
				info.chars[ii] = chars;
				info.terms[ii] = terms;
				info.cases[ii] = cases;
				info.interIns[ii] = inter;
				info.intraIns[ii] = intra;
				if (queryR) m = mhstr.match(prev ? strictQueryR ??= prepQuery(rangeTpl, true, true) : queryR);
				let ranges = info.ranges[ii] = [];
				let from = m.index + m[1].length;
				let pos = from;
				for (let i = 2, ri = 0; i < m.length; i += 2) {
					let end = pos + m[i].length;
					let next = end + (m[i + 1]?.length ?? 0);
					if (refine && refine[ri] == pos) {
						if (pos > from) ranges.push(from, pos);
						from = refine[ri + 1];
						end = refine[ri + 2];
						ri += 3;
						while (next < end) {
							i += 2;
							next += m[i].length + m[i + 1].length;
						}
					}
					if (next > end) {
						ranges.push(from, end);
						from = next;
					}
					pos = next;
				}
				if (pos > from) ranges.push(from, pos);
				ii++;
			};
			for (let i = 0; i < idxs.length; i++) {
				let idx = idxs[i];
				let mhstr = haystack[idx];
				let m = mhstr.match(query);
				let failed = score(idx, mhstr, m);
				if (failed && loose) {
					let retry = mhstr.match(strictQuery ??= prepQuery(termTpl, true, true));
					if (retry) score(idx, mhstr, retry, m, failed);
				}
			}
			if (ii < len) for (let k in info) info[k].length = ii;
			return info;
		};
		const OOO_TERMS_LIMIT = 5;
		const search = (haystack, needle, outOfOrder, infoThresh = 1e3, preFiltered) => {
			if (outOfOrder === true) outOfOrder = OOO_TERMS_LIMIT;
			let negs = [];
			if (needle.includes("-")) needle = needle.replace(NEGS_RE, (m) => {
				if (m[0] == "\"") return m;
				let neg = m.trim().slice(1);
				neg = neg[0] == "\"" ? neg.slice(1, -1) : neg.replace(PUNCT_RE, "");
				if (neg != "") negs.push(escapeRegExp(neg));
				return "";
			});
			let cased = outOfOrder > 0 ? [] : null;
			let terms = split(needle, false, cased);
			let exclude;
			if (negs.length > 0) {
				let negsRe = new RegExp(negs.join("|"), "i" + uFlag);
				exclude = (idxs) => idxs.filter((idx) => !negsRe.test(haystack[idx]));
				if (terms.length == 0) {
					if (preFiltered != null) return [
						exclude(preFiltered),
						null,
						null
					];
					let idxs = [];
					for (let i = 0; i < haystack.length; i++) if (!negsRe.test(haystack[i])) idxs.push(i);
					return [
						idxs,
						null,
						null
					];
				}
			} else if (terms.length == 0) return [
				null,
				null,
				null
			];
			let needles, matches, termTpl;
			if (cased && terms.length > 1) {
				terms.sort((a, b) => b.length - a.length);
				for (let term of terms) {
					if (preFiltered?.length == 0) return [
						[],
						null,
						null
					];
					preFiltered = filter(haystack, term, preFiltered);
				}
				if (terms.length > outOfOrder) return [
					exclude ? exclude(preFiltered) : preFiltered,
					null,
					null
				];
				needles = permute(cased, (perm) => perm.join(" "));
				matches = [];
				for (let perm of needles) matches.push(preFiltered.length ? filterTerms(haystack, prepTerms(split(perm)), preFiltered, true) : []);
			} else {
				needles = [needle];
				if (preFiltered == null) termTpl = prepTerms(terms);
				matches = [termTpl ? filterTerms(haystack, termTpl) : preFiltered.slice()];
			}
			if (exclude) matches = matches.map(exclude);
			let raw = matches.length == 1 ? matches[0] : [].concat(...matches);
			let retInfo = null;
			let retOrder = null;
			if (raw.length <= infoThresh) {
				retInfo = {};
				retOrder = [];
				let retry;
				for (let ni = 0; ni < matches.length; ni++) {
					let needle = needles[ni];
					let idxs = matches[ni];
					if (retry?.length) idxs = idxs.concat(filter(haystack, needle, retry));
					if (idxs.length == 0) continue;
					let _info = info(idxs, haystack, needle, termTpl);
					if (ni + 1 < matches.length && (retry?.length || _info.idx.length < idxs.length)) {
						let accepted = new Set(_info.idx);
						retry = (retry ?? []).concat(matches[ni]).filter((idx) => !accepted.has(idx));
					}
					let order = opts.sort(_info, haystack, needle, compare);
					if (matches.length == 1 && opts.sort === OPTS.sort) return [
						raw,
						_info,
						order
					];
					if (ni > 0) for (let i = 0; i < order.length; i++) order[i] += retOrder.length;
					for (let k in _info) retInfo[k] = (retInfo[k] ?? []).concat(_info[k]);
					retOrder = retOrder.concat(order);
				}
			}
			return [
				raw,
				retInfo,
				retOrder
			];
		};
		return {
			search,
			split: (needle, keepCase) => split(needle, keepCase),
			filter,
			info: (idxs, haystack, needle) => info(idxs, haystack, needle),
			sort: opts.sort
		};
	}
	const latinize = (() => {
		let accents = {
			A: "ÁÀÃÂÄĄĂÅĀǍ",
			a: "áàãâäąăåāǎ",
			E: "ÉÈÊËĖĘĚĒ",
			e: "éèêëęěē",
			I: "ÍÌÎÏĮİĪǏ",
			i: "íìîïįıīǐ",
			O: "ÓÒÔÕÖŐŌǑØ",
			o: "óòôõöőōǒø",
			U: "ÚÙÛÜŪŲŮŰǓ",
			u: "úùûüūųůűǔ",
			C: "ÇČĆ",
			c: "çčć",
			D: "ĎĐ",
			d: "ďđ",
			G: "ĞĢ",
			g: "ğģ",
			K: "Ķ",
			k: "ķ",
			L: "ŁĹĽĻ",
			l: "łĺľļ",
			N: "ÑŃŇŅ",
			n: "ñńňņ",
			R: "ŘŔ",
			r: "řŕ",
			S: "ŠŚȘŞ",
			s: "šśșş",
			T: "ŢȚŤ",
			t: "ţțť",
			W: "Ŵ",
			w: "ŵ",
			Y: "ÝŸŶ",
			y: "ýÿŷ",
			Z: "ŻŹŽ",
			z: "żźž"
		};
		let accentsMap = {};
		let accentsTpl = "";
		for (let r in accents) {
			accentsTpl += accents[r];
			for (let a of accents[r]) accentsMap[a] = r;
		}
		let accentsRe = new RegExp(`[${accentsTpl}]`, "g");
		let replacer = (m) => accentsMap[m];
		return (strings) => {
			if (typeof strings == "string") return strings.replace(accentsRe, replacer);
			let out = Array(strings.length);
			for (let i = 0; i < strings.length; i++) out[i] = strings[i].replace(accentsRe, replacer);
			return out;
		};
	})();
	function permute(arr, emit) {
		let length = arr.length, result = [emit(arr)], c = new Array(length).fill(0), i = 1, k, p;
		while (i < length) if (c[i] < i) {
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
		return result;
	}
	const _mark = (part, matched) => matched ? `<mark>${part}</mark>` : part;
	const _append = (acc, part) => acc + part;
	function highlight(str, ranges, mark = _mark, accum = "", append = _append) {
		accum = append(accum, mark(str.substring(0, ranges[0]), false)) ?? accum;
		for (let i = 0; i < ranges.length - 1; i++) accum = append(accum, mark(str.substring(ranges[i], ranges[i + 1]), i % 2 == 0)) ?? accum;
		return append(accum, mark(str.substring(ranges[ranges.length - 1]), false)) ?? accum;
	}
	uFuzzy.latinize = latinize;
	uFuzzy.permute = (arr) => {
		return permute([...Array(arr.length).keys()], (perm) => perm.slice()).sort((a, b) => {
			for (let i = 0; i < a.length; i++) if (a[i] != b[i]) return a[i] - b[i];
			return 0;
		}).map((pi) => pi.map((i) => arr[i]));
	};
	uFuzzy.highlight = highlight;
	return uFuzzy;
})();
