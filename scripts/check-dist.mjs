import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const pkg = require('../package.json');

function check(file, uFuzzy) {
	assert.equal(typeof uFuzzy, 'function', file);
	assert.deepEqual([...new uFuzzy().filter(['foo', 'bar'], 'ba')], [1], file);
	console.log('OK', file);
}

// Both package entry points must export the constructor directly (#73).
check(pkg.main, require('..'));
check(pkg.module, (await import(`../${pkg.module}`)).default);

for (const file of ['uFuzzy.iife.js', 'uFuzzy.iife.min.js']) {
	const context = {};
	runInNewContext(readFileSync(new URL(`../dist/${file}`, import.meta.url), 'utf8'), context);
	check(file, context.uFuzzy);
}
