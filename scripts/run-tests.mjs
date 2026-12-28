import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const bun = !!process.versions.bun;
const args = process.argv.slice(2);
const coverage = !args.includes('--no-coverage');
const command = bun ? ['test'] : ['--test', '--test-isolation=none'];
const env = { ...process.env };
const output = resolve(bun ? '.nyc_output/bun' : '.nyc_output');

// Node and Bun keep separate sets of per-process counters.
const reports = () => readdirSync(output)
	.filter(name => /^\d+\.json$/.test(name))
	.map(name => resolve(output, name));

console.log('Test runtime: ' + (bun ? 'Bun ' + process.versions.bun : 'Node ' + process.versions.node));

if (coverage) {
	const hooks = new URL('./register-hooks.mjs', import.meta.url);
	if (bun)
		command.push('--preload', fileURLToPath(hooks));
	else
		command.push('--enable-source-maps', '--import', hooks.href);

	env.UFUZZY_COVERAGE_DIR = output;
	mkdirSync(output, { recursive: true });
	for (const file of reports())
		unlinkSync(file);
}

command.push(...args.filter(arg => arg !== '--no-coverage'));
const result = spawnSync(process.execPath, command, { env, stdio: 'inherit' });
if (result.error)
	throw result.error;

process.exitCode = result.status ?? 1;

if (coverage) {
	const files = reports();
	// A test filter can select no tests.
	if (files.length === 0 && args.length === 0 && result.status === 0)
		throw new Error('The full test suite produced no source coverage.');

	const { reportCoverage } = await import('./report-coverage.mjs');
	reportCoverage(files);
}
