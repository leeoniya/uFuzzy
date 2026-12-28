# Comparison audit — 2026-12-27

Scope: [compare.html](compare.html), the refreshed [browser builds](lib/), and [testdata.json](testdata.json).

This report records the baseline **before** the adapter and benchmark fixes. The [2023 benchmark](../README.md#benchmark) remains a historical comparison.

**Live demo:** Two adapters enforce prefix AND as part of the timed search. Lunr checks each prefix against `matchData.metadata` and keeps the native scores and order. This avoids repeated document-set copies for `REQUIRED` wildcards. Orama intersects complete hit lists by document ID and keeps the scores and order from the first term.

The demo also includes two local fixes. [Wade](lib/wade.js) no longer returns unrelated rows after a failed prefix lookup. [Elasticlunr](lib/elasticlunr.min.js) keeps its `lunr` alias local so that both libraries can load together.

**Separate three tasks: find all matching rows, rank the first page, and tolerate typos.** A single time or result count cannot compare all three. For example, Lunr found six typo targets but only one partial title. Its prefix search found all eight partial titles but no typo targets.

## Fix the comparison first

1. **Distinguish available, returned, and displayed results.** The demo reports `found.length` but displays at most 1,000 rows. These are not always the same as the total matches.

   | Adapter | Current limit | For a complete result list | For a page and a total |
   |---|---:|---|---|
   | fuzzysort 4.1 | 10 by default | `limit: 0` | `results.total` |
   | Orama | 10,000 | `limit: haystack.length` | `result.count` |
   | ItemsJS | 1,000 | `per_page: haystack.length` | `pagination.total` |
   | m31-fuzzy-search | 10,000 | `new fuzzySearch.Query(needle, Infinity)` | Do not infer a total from a full page. |
   | Fuzzyset | 50 before Levenshtein scoring | No equivalent unlimited setting | Label the shortlist. Cosine-only search changes the scores. |

   For `t`, fuzzysort returned 10 of 42,409 matches. The limit affected **all 86** benchmark searches. Its default score threshold of `0.5` is a separate decision.

2. **Charge every engine for the same ranking task.** In the baseline, uFuzzy skipped scoring, range extraction, and sorting on 36 of 86 searches. Those calls accounted for 1,315,570 of 1,330,078 returned rows. Above `infoThresh`, the demo showed matches in input order. The live demo now uses [prefix ranking](../README.md#prefix-ranking-in-the-comparison-demo) by default. For full ranking, add `&rankPrefixes=0&infoThresh=inf` to the demo URL. Report results with the optional prefix cache separately.

3. **Measure setup through the first usable index.** [fuzzysort snapshots](https://github.com/farzher/fuzzysort/blob/5d383c90db00c258c2522560448570bec88d39a3/fuzzysort.js#L190-L195) start work in the background. An immediate `fuzzysort.go('', targets)` completes the snapshot. Otherwise, part of indexing can disappear into the one-second delay or the first query. Charge normalization, document wrappers, and index creation to setup. Report cold and warm searches separately.

4. **Use a fixed trace and await completion.** `typeAndDel()` repeats the complete query before deletion. The 86 nonempty calls contain only 41 distinct strings. Keep this trace for historical comparisons. For a new trace, delete one character first. This gives 79 nonempty calls and seven clears. Await each `run()` before the next delay and before `DONE!`. Use one library per page for timing. Exclude delays, DOM work, and the initial URL search.

5. **Isolate browser globals.** [Elasticlunr assigns `lunr`](https://github.com/weixsong/elasticlunr.js/blob/9a02b74e19bb0c4680932cc77651a26b026325df/lib/elasticlunr.js#L74-L78). When it loads second, Lunr setup throws `this.field is not a function`. Capture the Lunr constructor in its script load handler or isolate the builds. Do not rely on network order.

6. **Separate search from presentation.** Keep native scoring and sorting in ranked tests. Skip optional highlight data only when the caller does not use it. Report unavoidable work. A rendering cutoff cannot save work inside `search()`. Count repeated source rows separately. The 161,844 rows contain only 148,064 distinct strings.

## Baseline adapters: results and recommendations

These are diagnostic counts, not a leaderboard. A lower count can indicate a good filter, a narrow matching rule, or a cap.

- **Literal** counts returned rows with contiguous, case-insensitive query terms in order, with arbitrary gaps **between** terms. There were 1,444 such query-row pairs. Allowing any order gives 1,485. This test does not use uFuzzy scores. For example, `chest` also matches `Orchestra`.
- **Returned** counts all rows across 12 queries, before the display cutoff. **First 10** counts literal matches in the first ten positions per query, out of 120.
- **Titles** and **Typos** count intended Steam titles in the first ten returned rows, out of eight and six respectively. These small, separate checks test intent rather than literal agreement.

| Adapter | Literal | Returned | First 10 | Titles | Typos | Recommendation |
|---|---:|---:|---:|---:|---:|---|
| [uFuzzy](../src/uFuzzy.mjs#L755) | 1,444 | 1,444 | 120 | 8 | 0 | Keep default ordered substrings. Compare `SingleError` with typo-tolerant modes, not the default. Report the ranking cutoff. |
| [fuzzysort](https://github.com/farzher/fuzzysort#performance) | 114 | 120 | 114 | 8 | 0 | Keep `snapshot()`. Remove the implicit ten-row limit for find-all. Keep the native threshold for ranked suggestions. |
| [QuickScore](https://github.com/fwextensions/quick-score) | 1,217 | 42,458 | 81 | 5 | 3 | Keep the reusable `QuickScore` instance. It caches transformed text. Spaces are literal. A custom scorer can skip range collection in search-only tests. |
| [Fuse](https://www.fusejs.io/) | 1,444 | 478,151 | 103 | 4 | 5 | Prefer token search with all terms. See the two thresholds below. Guard blank input before formatting missing scores and matches. |
| [FuzzySearch](https://github.com/wouterrutgers/fuzzy-search) | 1,217 | 42,458 | 86 | 6 | 3 | Use `new FuzzySearch(haystack, {sort: true})` and return strings directly. Avoid object wrappers and field traversal. |
| [FuzzySearch2](https://github.com/jeancroy/FuzzySearch/blob/master/src/query.js#L30-L35) | 1,259 | 43,844 | 90 | 8 | 6 | Set `token_field_min_length: 1`. Query preparation reads this setting, not `token_query_min_length`. By default `super ma` produces the same results as `super`. Avoid approximate `use_index_store` pruning. |
| [Fuzzyset](lib/fuzzyset.js) | 138 | 514 | 40 | 8 | 6 | Keep Levenshtein for whole-string similarity. Test `FuzzySet(haystack, false)` for partial search. Case-insensitive duplicates collapse in both modes. |
| [fuzzysearch](lib/fuzzysearch.js) | 564 | 29,541 | 1 | 0 | 0 | Lowercase the corpus once and each query once. Map hits back to original strings. Label this a Boolean filter, not a ranker. |
| [match-sorter](https://github.com/kentcdodds/match-sorter#match-many-words-across-multiple-fields-table-filtering) | 1,217 | 42,458 | 86 | 6 | 3 | Use the documented multi-word chain and `rankings.CONTAINS`. Keep `keepDiacritics: true` for accent-sensitive search. |
| [LiquidMetal](lib/liquidmetal.js) | — | — | — | — | — | Sort **descending**. `abc` scores 1 for `abc`, but 0.6 for `axbyc`. The adapter puts `axbyc` first. Start with `[]` and append positive hits only. |
| [fuzzyMatch](lib/fuzzyMatch.js) | 1,444 | 46,530 | 118 | 8 | 3 | Cache lowercase strings. Keep ascending distance. The `\|\| cmp(...)` after `sort()` never runs. Remove it or put the intended tie-break inside the comparator. |
| [MiniSearch](https://github.com/lucaong/minisearch) | 753 | 770 | 98 | 8 | 0 | Keep `prefix: true` and `combineWith: 'AND'`. No stored fields or fuzziness needed. Prefix matches cannot recover arbitrary substrings. |
| [fzy](lib/fzy.js) | 1,217 | 42,458 | 92 | 6 | 3 | Keep `hasMatch()` before `score()` and preserve case bonuses. Collect scored hits in one loop instead of creating four arrays. |
| [FlexSearch Light](https://github.com/nextapps-de/flexsearch/blob/20b36c243c4f65a6dc6f97f64d4dcfc12934aa92/dist/flexsearch.light.debug.js) | 1,444 | 43,529 | 114 | 8 | 3 | Keep `tokenize: 'full'` and `limit: Infinity`. Disable `suggest` for AND. Set normalization under `encoder`, not at the top level. |
| [Wade](lib/wade.js) | 655 | 16,589 | 61 | 4 | 2 | Sort by descending score. The final prefix can fall back to the wrong trie node. `z` returned `Alpha`, `Beta`, and `Gamma`. Flag this limitation. |
| [Lunr](https://lunrjs.com/docs/lunr.Query.html) | 370 | 988 | 26 | 1 | 6 | Replace `+term~1` with required trailing wildcards for partial search. Keep edit distance as a typo mode. Use the query API, not raw query syntax. |
| [Elasticlunr](https://github.com/weixsong/elasticlunr.js/blob/9a02b74e19bb0c4680932cc77651a26b026325df/lib/index.js) | 654 | 669 | 89 | 8 | 1 | Keep `expand: true, bool: 'AND'`. Use `saveDocument(false)` before indexing and `addDoc(doc, false)` to skip document copies and update events. |
| [js-search](https://github.com/bvaughn/js-search) | 1,444 | 1,485 | 114 | 8 | 0 | Keep `AllSubstringsIndexStrategy` and TF-IDF for ranked search. `UnorderedSearchIndex` is a separate filter-only option. Prefix indexing saves space but loses matches. |
| [Orama](https://github.com/oramasearch/orama/blob/v3.1.18/packages/orama/src/components/index.ts) | 699 | 13,544 | 40 | 3 | 3 | Disable the unused property-sort index with `sort: {enabled: false}`. Relevance scoring remains active. See the prefix intersection test below. |
| [fast-fuzzy](https://github.com/EthanRutherford/fast-fuzzy#options) | 1,358 | 66,875 | 112 | 5 | 6 | Keep `Searcher`, Sellers substring scoring, Damerau edits, and `returnMatchData: false`. A strict whole-query threshold lost useful hits. Keep grapheme support for this mixed corpus. |
| [sifter](https://github.com/brianreavis/sifter.js/blob/97270b46707ddfb117570653f74153919dbb9cd7/sifter.js) | 1,444 | 1,485 | 118 | 8 | 0 | Keep `conjunction: 'and'`. Test constructor setting `diacritics: false` for accent-sensitive search. `limit` applies after sorting. Keep row IDs aligned with the input. |
| [ItemsJS](https://github.com/itemsapi/itemsjs/blob/32b7a464ac81ea3916ce42382ca94ae051b2af65/src/fulltext.js) | 654 | 669 | 89 | 8 | 1 | Use `isExactSearch: true` to disable stemming and stop-word removal, not prefix expansion. Keep native search enabled. Read the total from pagination. |
| [fzf-for-js](https://github.com/ajitid/fzf-for-js) | 1,217 | 42,458 | 88 | 6 | 3 | Use `Fzf.extendedMatch` for separate terms. Preserve case-insensitive search and `normalize: false`. The display cutoff does not avoid position calculation. |
| [fuzzy](https://github.com/mattyork/fuzzy) | 1,217 | 42,458 | 80 | 4 | 3 | Keep `filter()` for scores. Omit the markup tags in search-only tests. The matcher still builds strings. `simpleFilter()` removes ranking. |
| [fuzzy-tools](https://github.com/axules/fuzzy-tools) | 1,444 | 1,444 | 120 | 8 | 0 | Keep ordered word masks and ascending scores. Use `needle.match(/\S+/g)` with a blank guard. Use `filter()` with `itemWrapper`, which `matchList()` ignores. Fall back to the original text for empty markup on `a` → `a`. |
| [ndx](https://github.com/localvoid/ndx/blob/7e795917602e9e2771aee8a4a62cb17cce924c0a/src/query.ts) | 914 | 20,432 | 84 | 6 | 3 | Native search combines prefixes with OR. For AND, intersect results by `key`. Count that work. The numbers `1.2` and `0.75` control BM25, not the match rule. |
| [fuzzbunny](lib/fuzzbunny.iife.js) | 1,385 | 2,051 | 112 | 7 | 0 | Keep `fuzzyFilter()` and original capitalization for camel-case bonuses. Deferring highlights gave little benefit in this check. |
| [m31-fuzzy-search](https://github.com/m31coding/fuzzy-search) | 1,174 | 6,313 | 96 | 7 | 6 | Remove the 10,000 cap for find-all. Keep fuzzy indexing. The static wrapper alone gave no clear query benefit. |

## Settings worth comparing

The counts below use the same queries. No variant uses uFuzzy to filter or reorder another engine's results. The **Literal / returned** column shows how many returned rows meet the ordered rule. Extra rows can be useful, especially for typos and reversed terms.

| Variant | Literal / returned | First 10 | Titles | Typos |
|---|---:|---:|---:|---:|
| uFuzzy, README `SingleError` + out of order | 1,444 / 4,556 | 111 | 8 | 6 |
| fuzzysort, unlimited, threshold `0.5` | 1,341 / 1,790 | 114 | 8 | 0 |
| fuzzysort, unlimited, threshold `0` | 1,444 / 65,966 | 114 | 8 | 3 |
| Fuse token AND, threshold `0` | 1,444 / 1,485 | 114 | 8 | 0 |
| Fuse token AND, threshold `0.25` | 1,444 / 16,574 | 114 | 8 | 5 |
| FuzzySearch2, short tokens and underscore separator | 1,383 / 22,304 | 101 | 8 | 6 |
| Fuzzyset, cosine only, default grams | 374 / 2,089 | 60 | 8 | 6 |
| Fuzzyset, cosine only, bigrams | 900 / 12,711 | 49 | 8 | 6 |
| fuzzysearch, lowercase | 1,217 / 42,458 | 1 | 3 | 2 |
| match-sorter, chained `CONTAINS` | 1,444 / 1,485 | 116 | 8 | 0 |
| FlexSearch Light, AND and literal encoder | 1,444 / 1,485 | 115 | 8 | 0 |
| Lunr, required prefixes and separator change | 751 / 768 | 97 | 8 | 0 |
| Elasticlunr, prefixes and separator change | 751 / 768 | 98 | 8 | 0 |
| Orama, per-term prefix intersection and separator change | 753 / 770 | 98 | 8 | 0 |
| fzf-for-js, extended, `fuzzy: false` | 1,444 / 1,485 | 117 | 8 | 0 |
| fzf-for-js, extended, `fuzzy: 'v2'` | 1,444 / 65,959 | 107 | 8 | 3 |
| ndx, per-term intersection | 753 / 770 | 98 | 8 | 0 |

### Matching details

- **Fuse:** Use `useTokenSearch: true, tokenMatch: 'all', ignoreLocation: true, ignoreFieldNorm: false`. The [token search](https://github.com/krisk/Fuse/blob/457fe762c6418357896d78311f7def8c937a64f8/docs/token-search.md) adds index work. With field normalization, 114 of the first 120 rows met the ordered rule, up from 112 without it. Both thresholds found all 83 `prom rem stor` rows. The current adapter returns 6,682 rows for this query, with no literal match in the first ten.
- **fzf-for-js:** Set `match: Fzf.extendedMatch` and `tiebreakers: [Fzf.byStartAsc, Fzf.byLengthAsc]`. Extended mode interprets operators. Test literal punctuation separately. **match-sorter:** Split nonblank terms and apply `reduceRight()` with `threshold: matchSorter.rankings.CONTAINS`. Both current adapters missed all 83 `prom rem stor` rows. Both variants found all 83. Neither enforces term order.
- **FuzzySearch2:** The test used `token_field_min_length: 1`, `token_sep: ' .,-:_'`, `normalize: s => s.toLowerCase()`, and `output_map: 'root'`. Read `m.item`. **FlexSearch:** `suggest: false` alone reduced 43,529 returns to 1,486. The literal encoder used `encoder: {normalize: s => s.toLowerCase(), dedupe: false, numeric: false}`. This preserves repeated letters and unsplit digit strings.
- **Lunr and Elasticlunr:** Reset the indexing pipeline and Lunr's search pipeline before adding documents. Split on `/[\s_-]+/` for both indexing and search. Use `lunr.tokenizer.separator` or `elasticlunr.tokenizer.setSeperator()` in an isolated instance. Lunr uses `q.term(tokens, {presence: lunr.Query.presence.REQUIRED, wildcard: lunr.Query.wildcard.TRAILING, usePipeline: false})`. Guard empty tokens. Prefix expansion can be expensive on short terms.
- **Orama:** In 3.1.18, `threshold: 0` is not a reliable AND for prefixes. For `ca do`, it returned `cat car` and omitted `cat car dog`. The test replaced `_` and `-` with spaces before the built-in tokenizer. It used `tolerance: 0`, full per-term results, and intersection by ID. **ndx** used the same intersection rule. Both kept first-term order. Label these as adapter-assisted results, not native AND.
- **Avoid blanket strictness.** With `threshold: 1`, `ignoreSymbols: false` and `useDamerau: false`, fast-fuzzy found only two partial titles and no typo targets. With only prefix and substring indexes, m31 found none of the 83 `prom rem stor` rows. Its default search found three. Accent folding, punctuation handling, and query syntax also affect quality. They are not free performance changes.

## Cost checks

Node 26.15.1 on Linux, vendored JS, every tenth corpus row from index zero (16,185 rows). Each pass used the 12 queries below plus `t`. Times are median milliseconds per pass across six alternating paired trials after two warm-ups. Setup and rendering are separate. These are local checks, not replacement browser benchmarks.

| Change | Current → variant | What stayed equal on the sample |
|---|---:|---|
| fuzzyMatch: lowercase candidates at setup | 115 → 79 | Ordered source indices. Adds setup and retained strings. |
| fuzzy-tools: `filter()` with scored `itemWrapper`, keep markup | 122 → 85 | Ordered strings, scores, and markup. |
| FuzzySearch: use strings directly | 139 → 127 | Ordered strings. |
| Fuse: omit `includeMatches` and `includeScore` in the current adapter | 934 → 796 | Ordered source indices. Scoring still runs. |
| QuickScore: call `quickScore.quickScore(s, q, undefined, st, qt, cfg)` from its scorer | 255 → 233 | Ordered strings and scores. Retain the transformed inputs and settings. |

The sifter trial without accent folding had overlapping time ranges. The searches also change meaning on accented input. Do not claim an equivalent speedup. Orama's `includeVectors: true` avoids copies on this vector-free schema, but the timing difference was small. Keep returned documents read-only. Recheck all changes in a browser before publishing numbers.

## Coverage and reproduction

Each adapter ran in isolation with its current settings. The probes loaded the local browser files and used `setup()`, `search()`, and `toStr()` from `compare.html`. For the literal counts, strip the generated score prefix and `<mark>` tags. Count each original string up to its frequency in the corpus per query. This checks displayed text, not the identity of equal rows.

- Full corpus, default list order: `test`, `chest`, `super ma`, `mania`, `puzz`, `prom rem stor`, `twil`, `twili`, `data base`, `dark sou`, `air el`, `counter str`. The first seven are the benchmark phrases. This check uses complete queries, not the keystroke trace.
- `steam_games_47000` only, partial titles: `super mea` → Super Meat Boy, `path ex` → Path of Exile, `team fort` → Team Fortress 2, `count str` → Counter-Strike, `half li` → Half-Life, `star val` → Stardew Valley, `slay spi` → Slay the Spire, `rock lea` → Rocket League.
- Same list, typos: `poratl` → Portal, `teraria` → Terraria, `holow knight` → Hollow Knight, `rocket leage` → Rocket League, `rimwrold` → RimWorld, `starxew valley` → Stardew Valley.

The title cases are examples, not an independent test set. Before selecting thresholds, add unseen queries, mixed case, punctuation, accents, repeated terms, reversed terms, empty input, and known misses.

**Exceptions:** LiquidMetal had a small fixture only. It retains arrays for alternative alignments and previously crashed in the published benchmark. The following libraries remain inactive:

- [search-index](https://github.com/fergiemcdowall/search-index): `QUERY` defaults to an unranked page of 20 exact-token results. Use `RESULT_LENGTH` for totals. Evaluate field-scoped prefix ranges and TF-IDF separately. Disclose IndexedDB, query caching, and the cost of clearing storage. For a static index, consider `storeRawDocs: false, storeVectors: false` only without document updates.
- [fuzzball](https://github.com/nol13/fuzzball.js): Compare `partial_ratio` as a similarity scorer. Preprocess choices once and apply the same processing to queries. Avoid `partial_token_set_ratio` for AND. It scored both `Super Mario` and `Super unrelated` at 100 for `super ma`.
- `nexucisFuzzy` has a commented adapter but no vendored script.
