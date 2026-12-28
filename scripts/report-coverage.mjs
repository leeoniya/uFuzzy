import { readFileSync } from 'node:fs';
import coverage from 'istanbul-lib-coverage';
import report from 'istanbul-lib-report';
import SmartTextReport from 'istanbul-smart-text-reporter';

export function reportCoverage(files) {
	const coverageMap = coverage.createCoverageMap({});
	for (const file of files)
		coverageMap.merge(JSON.parse(readFileSync(file, 'utf8')));

	new SmartTextReport({ maxCols: process.stdout.columns || 100 }).execute(report.createContext({
		dir: process.cwd(),
		coverageMap,
	}));
}
