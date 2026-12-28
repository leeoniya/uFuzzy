import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coverageFiles } from './coverage-files.mjs';
import { createSourceInstrumenter, getInstrumentCacheNamespace } from './instrument-source.mjs';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const config = { ...JSON.parse(readFileSync(resolve(cwd, 'package.json'), 'utf8')).nyc, cwd };
const selection = coverageFiles(config);
const cacheDir = resolve(cwd, '.cache/test-instrument', getInstrumentCacheNamespace(cwd));
mkdirSync(cacheDir, { recursive: true });
const instrument = createSourceInstrumenter(config, cacheDir);

if (process.versions.bun) {
	const { plugin } = await import('bun');

	plugin({
		name: 'estree-coverage',
		setup(build) {
			// Bun's runtime onLoad hook cannot fall through for excluded files.
			const files = selection.files().map(path => path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
			const filter = new RegExp('^(?:' + files.join('|') + ')$');

			build.onLoad({ filter }, ({ path }) => ({
				contents: instrument(readFileSync(path, 'utf8'), path),
				loader: 'js',
			}));
		},
	});
}
else {
	const { registerHooks } = await import('node:module');

	registerHooks({
		load(url, context, nextLoad) {
			const result = nextLoad(url, context);
			if (result.format !== 'module' || !url.startsWith('file:'))
				return result;

			const filename = fileURLToPath(url);
			if (!selection.shouldInstrument(filename))
				return result;

			const source = typeof result.source === 'string' ? result.source : new TextDecoder().decode(result.source);
			return { ...result, source: instrument(source, filename) };
		},
	});
}

process.once('exit', () => {
	if (globalThis.__coverage__ != null) {
		const file = resolve(process.env.UFUZZY_COVERAGE_DIR, process.pid + '.json');
		writeFileSync(file, JSON.stringify(globalThis.__coverage__));
	}
});
