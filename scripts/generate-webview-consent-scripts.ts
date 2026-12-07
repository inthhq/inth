#!/usr/bin/env bun

/**
 * Copies the WebView consent scripts from `packages/native-protocol/webview/` into the
 * Swift core, the Kotlin core, React Native and nitro-ui, so every platform
 * injects the same bytes.
 *
 * Each source file is one parenthesized function expression. A platform calls
 * it as `<script>(<origins>, <token>, <state>);` with JSON arguments. See
 * "WebView consent" in `packages/native-protocol/CONTRACT.md`.
 *
 * `document-start.js` also carries the IAB CMP APIs (`__tcfapi`, `__gpp`): this
 * script bundles `packages/sdk/iab/src/webview/webview-cmp-apis.ts` and writes it
 * between the `<cmp-apis>` markers first.
 *
 * Run without flags after editing a script or the IAB sources. `--check`
 * compares instead of writing and exits non-zero on drift;
 * `generate-webview-consent-scripts.test.ts` runs the same check in
 * `bun run test:scripts`.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import type { Plugin } from 'esbuild';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const SOURCE_DIR = join(REPO_ROOT, 'packages/native-protocol/webview');

export const SWIFT_OUTPUT = join(
	REPO_ROOT,
	'packages/swift/Sources/InthCore/generated/webview-consent-scripts.generated.swift'
);
export const KOTLIN_OUTPUT = join(
	REPO_ROOT,
	'packages/android/inth-core/src/main/kotlin/com/inth/core/webview/generated/webview-consent-scripts.kt'
);
export const TYPESCRIPT_OUTPUT = join(
	REPO_ROOT,
	'packages/react-native/src/webview/scripts.generated.ts'
);
export const NITRO_UI_OUTPUT = join(
	REPO_ROOT,
	'packages/nitro-ui/src/webview/scripts.generated.ts'
);

export const DOCUMENT_START_SOURCE = join(SOURCE_DIR, 'document-start.js');
const CMP_APIS_ENTRY = join(
	REPO_ROOT,
	'packages/sdk/iab/src/webview/webview-cmp-apis.ts'
);
/** The global the bundle assigns, local to the document-start function. */
const CMP_APIS_NAME = 'inthCmpApis';
const CMP_APIS_REGION =
	/(?<open>\t\/\/ <cmp-apis>[^\n]*\n)[\s\S]*?(?<close>\t\/\/ <\/cmp-apis>\n)/u;

/**
 * Builds the bundle from sources alone, so it needs no package build and no
 * generated file: CI runs the drift check on a fresh checkout.
 *
 * - `@inth/sdk-<name>[/<subpath>]` resolves through the package's `exports`
 *   entry, from `dist/<path>.js` to `src/<path>.ts`.
 * - `@inth/sdk-iab`'s generated `src/version.ts` is replaced by a fixed
 *   version. The stub's pre-load `ping` is the only reader; once a TC string
 *   arrives, `ping` reports the app CMP's version from it. A fixed value
 *   also keeps the committed bundle stable across web SDK releases.
 */
const sdkSources: Plugin = {
	name: 'inth-sdk-sources',
	setup(context) {
		// esbuild runs filters as Go regular expressions, which take no `u` flag.
		// oxlint-disable-next-line require-unicode-regexp
		context.onResolve({ filter: /^@inth\/sdk-[a-z-]+(?:\/.*)?$/ }, (args) => {
			const [, name, subpath] =
				/^@inth\/sdk-(?<name>[a-z-]+)(?<subpath>\/.*)?$/u.exec(args.path) ?? [];
			const packageDir = join(REPO_ROOT, 'packages/sdk', name ?? '');
			const manifest = JSON.parse(
				readFileSync(join(packageDir, 'package.json'), 'utf8')
			) as { exports?: Record<string, { import?: string; default?: string }> };
			const entry = manifest.exports?.[`.${subpath ?? ''}`];
			const target = entry?.import ?? entry?.default;
			if (!target?.startsWith('./dist/')) {
				return { errors: [{ text: `No dist export for ${args.path}` }] };
			}
			const source = join(
				packageDir,
				target.replace(/^\.\/dist\//u, 'src/').replace(/\.js$/u, '.ts')
			);
			if (!existsSync(source)) {
				return { errors: [{ text: `No source ${source} for ${args.path}` }] };
			}
			return { path: source };
		});
		// oxlint-disable-next-line require-unicode-regexp
		context.onResolve({ filter: /^\.\.?\/version$/ }, (args) =>
			args.importer.startsWith(join(REPO_ROOT, 'packages/sdk/iab/src/'))
				? { namespace: 'inth-generated', path: 'iab-version' }
				: undefined
		);
		// oxlint-disable-next-line require-unicode-regexp
		context.onLoad({ filter: /.*/, namespace: 'inth-generated' }, () => ({
			contents: "export const version = '1';",
			loader: 'ts',
		}));
	},
};

/**
 * Bundles the IAB CMP APIs into one statement, `var inthCmpApis = …;`, with
 * `@iabtechlabtcf/core` inlined. The targets are the WebViews the SDKs
 * support: iOS 16.4 and current Android System WebView.
 */
export const bundleCmpApis = async function bundleCmpApis(): Promise<string> {
	const result = await build({
		absWorkingDir: REPO_ROOT,
		bundle: true,
		entryPoints: [CMP_APIS_ENTRY],
		format: 'iife',
		globalName: CMP_APIS_NAME,
		legalComments: 'none',
		minify: true,
		platform: 'browser',
		plugins: [sdkSources],
		target: ['safari16.4', 'chrome109'],
		write: false,
	});
	const [output] = result.outputFiles;
	if (!output) {
		throw new Error('esbuild wrote no bundle');
	}
	// The bundle runs inside the strict document-start function, so the
	// directive esbuild puts first is dead text.
	return output.text.trim().replace(/^"use strict";/u, '');
};

/** `document-start.js` with `bundle` between its `<cmp-apis>` markers. */
export const composeDocumentStart = function composeDocumentStart(
	source: string,
	bundle: string
): string {
	if (!CMP_APIS_REGION.test(source)) {
		throw new Error('document-start.js has no <cmp-apis> region');
	}
	return source.replace(
		CMP_APIS_REGION,
		(_match, open: string, close: string) => `${open}\t${bundle}\n${close}`
	);
};

const HEADER =
	'Generated by scripts/generate-webview-consent-scripts.ts from packages/native-protocol/webview. Do not edit.';

/** The two scripts, read from their canonical files. */
export interface WebViewConsentScripts {
	documentStart: string;
	update: string;
}

export const readScripts = function readScripts(
	directory: string = SOURCE_DIR
): WebViewConsentScripts {
	const read = (name: string) => {
		// The formatter ends the expression statement with a semicolon; the
		// call appends the arguments, so drop it.
		const source = readFileSync(join(directory, name), 'utf8')
			.trim()
			.replace(/;$/u, '');
		if (!source.startsWith('(function (') || !source.endsWith('})')) {
			throw new Error(`${name} must be one parenthesized function expression`);
		}
		// Kotlin and Swift raw strings end at `"""` (Swift: `"""#`), and Swift
		// reads `\#` as an escape. Kotlin's `$` is escaped by `renderKotlin`.
		if (source.includes('"""') || source.includes('\\#')) {
			throw new Error(`${name} must not contain '"""' or "\\#"`);
		}
		return source;
	};
	return {
		documentStart: read('document-start.js'),
		update: read('update.js'),
	};
};

export const renderSwift = function renderSwift(
	scripts: WebViewConsentScripts
): string {
	return `// ${HEADER}

/// The WebView consent scripts, byte for byte the files in
/// \`packages/native-protocol/webview\`. Each is one parenthesized function expression a helper
/// calls with JSON arguments: \`<script>(<origins>, <token>, <state>);\`.
enum WebViewConsentScripts {
    static let documentStart = #"""
${scripts.documentStart}
"""#

    static let update = #"""
${scripts.update}
"""#
}
`;
};

/** Kotlin for a literal `$` inside a raw string. */
// oxlint-disable-next-line no-template-curly-in-string -- Kotlin syntax, not a JS template.
export const KOTLIN_DOLLAR = "${'$'}";

/** A Kotlin raw string holding `text`: `$` would start a template. */
const kotlinRawString = (text: string): string =>
	// A function, because a replacement string reads `$'` as a pattern.
	`"""${text.replaceAll('$', () => KOTLIN_DOLLAR)}"""`;

/**
 * The JVM stores a string constant in at most 65535 bytes, and the
 * document-start script with its CMP bundle is larger. A longer script is a
 * plain `val` joined from chunks, which the compiler cannot fold into one
 * constant.
 */
const KOTLIN_CHUNK = 16_000;

const kotlinString = function kotlinString(name: string, text: string): string {
	if (text.length <= KOTLIN_CHUNK) {
		return `const val ${name}: String = ${kotlinRawString(text)}`;
	}
	const chunks: string[] = [];
	for (let index = 0; index < text.length; index += KOTLIN_CHUNK) {
		chunks.push(kotlinRawString(text.slice(index, index + KOTLIN_CHUNK)));
	}
	return `val ${name}: String = listOf(\n\t\t${chunks.join(',\n\t\t')},\n\t).joinToString("")`;
};

export const renderKotlin = function renderKotlin(
	scripts: WebViewConsentScripts
): string {
	return `// ${HEADER}
package com.inth.core.webview

/**
 * The WebView consent scripts, byte for byte the files in
 * \`packages/native-protocol/webview\`. Each is one parenthesized function expression a helper
 * calls with JSON arguments: \`<script>(<origins>, <token>, <state>);\`.
 */
internal object WebViewConsentScripts {
	${kotlinString('DOCUMENT_START', scripts.documentStart)}

	${kotlinString('UPDATE', scripts.update)}
}
`;
};

export const renderTypeScript = function renderTypeScript(
	scripts: WebViewConsentScripts
): string {
	return `// ${HEADER}

/**
 * Runs at document start in a WebView. Call it as
 * \`<script>(<origins>, <token>, <state>);\` with JSON arguments.
 */
export const DOCUMENT_START_SCRIPT = ${JSON.stringify(scripts.documentStart)};

/** Pushes a new state into a page the document-start script prepared. */
export const UPDATE_SCRIPT = ${JSON.stringify(scripts.update)};
`;
};

const OUTPUTS = [
	[SWIFT_OUTPUT, renderSwift],
	[KOTLIN_OUTPUT, renderKotlin],
	[TYPESCRIPT_OUTPUT, renderTypeScript],
	[NITRO_UI_OUTPUT, renderTypeScript],
] as const;

/** Paths whose committed content differs from what the sources produce. */
export const checkWebViewConsentScripts =
	async function checkWebViewConsentScripts(): Promise<string[]> {
		const documentStart = readFileSync(DOCUMENT_START_SOURCE, 'utf8');
		const stale =
			composeDocumentStart(documentStart, await bundleCmpApis()) ===
			documentStart
				? []
				: [DOCUMENT_START_SOURCE];
		const scripts = readScripts();
		return [
			...stale,
			...OUTPUTS.filter(([path, render]) => {
				try {
					return readFileSync(path, 'utf8') !== render(scripts);
				} catch {
					return true;
				}
			}).map(([path]) => path),
		];
	};

const main = async function main(): Promise<void> {
	if (process.argv.includes('--check')) {
		const stale = await checkWebViewConsentScripts();
		if (stale.length > 0) {
			console.error(
				`Out of date, run \`bun run generate:webview-consent-scripts\`:\n${stale.join('\n')}`
			);
			process.exit(1);
		}
		return;
	}
	writeFileSync(
		DOCUMENT_START_SOURCE,
		composeDocumentStart(
			readFileSync(DOCUMENT_START_SOURCE, 'utf8'),
			await bundleCmpApis()
		)
	);
	const scripts = readScripts();
	for (const [path, render] of OUTPUTS) {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, render(scripts));
	}
};

if (import.meta.main) {
	await main();
}
