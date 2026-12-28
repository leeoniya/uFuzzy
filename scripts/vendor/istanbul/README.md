# ESTree instrumenter

uFuzzy uses the [uPlot instrumenter](https://github.com/leeoniya/uPlot/tree/ed389586/scripts/vendor/istanbul).
Meriyah parses JavaScript. Astring generates JavaScript with Istanbul counters.
The Jridgewell libraries generate source maps.

## Provenance

This code derives from the [`istanbul-lib-instrument@6.0.3` npm package](https://github.com/istanbuljs/istanbuljs/tree/master/packages/istanbul-lib-instrument).
The upstream BSD-3-Clause license remains in `LICENSE`.

- `source-coverage.cjs` is an unchanged copy of upstream `src/source-coverage.js`, with a `.cjs` extension.
- `index.mjs` adapts the rules from `visitor.js`, `instrumenter.js`, `read-coverage.js`, and `constants.js` to ESTree.
- `backend.mjs` implements parsing and code generation.

## Use

From the project root, run `npm test` for Node or `bun run test` for Bun.
For a run without instrumentation, use `npm test -- --no-coverage` or `bun run test --no-coverage`.

Both runtimes use the same tests and Istanbul text reporter.
The `nyc.include` list in `package.json` selects source files for instrumentation.
Node writes coverage data to `.nyc_output/`. Bun writes it to `.nyc_output/bun/`.
Each run with coverage replaces the previous data for that runtime.

The cache in `.cache/test-instrument/` contains code and source maps, not test results or counters.
The cache key includes the source, filename, configuration, lockfiles, and instrumentation code.

## Limits

The instrumenter supports JavaScript, not TypeScript, JSX, or Babel plugins.
It supports Istanbul ignore directives but does not retain ordinary comments.
It does not support `reportLogic: true`, nonempty `parserPlugins` or `generatorOpts`, or `preserveComments: true`.
Callers must supply input source maps explicitly.
