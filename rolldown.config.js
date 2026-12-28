import * as fs from 'fs';

const pkg = JSON.parse(fs.readFileSync('./package.json', 'utf8'));
const ver = "v" + pkg.version;
const urlVer = "https://github.com/leeoniya/uFuzzy (" + ver + ")";
const banner = [
	"/**",
	"* Copyright (c) " + new Date().getFullYear() + ", Leon Sorokin",
	"* All rights reserved. (MIT Licensed)",
	"*",
	"* uFuzzy.js (μFuzzy)",
	"* A tiny, efficient fuzzy matcher that doesn't suck",
	"* " + urlVer,
	"*/",
	"",
].join("\n");

export default {
	input: './src/uFuzzy.mjs',
	output: [
		{
			file: './dist/uFuzzy.mjs',
			format: 'es',
			banner,
		},
		{
			file: './dist/uFuzzy.cjs',
			format: 'cjs',
			exports: 'auto',
			strict: true,
			banner,
		},
		{
			file: './dist/uFuzzy.iife.js',
			format: 'iife',
			name: 'uFuzzy',
			strict: true,
			esModule: false,
			banner,
		},
		{
			file: './dist/uFuzzy.iife.min.js',
			format: 'iife',
			name: 'uFuzzy',
			strict: true,
			esModule: false,
			minify: true,
			banner: "/*! " + urlVer + " */",
		},
	],
};
