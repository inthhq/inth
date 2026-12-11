#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface AnalyzeMetaRecord {
	module_index_hash: string;
	route_count: number;
	schema_version: number;
	selected_routes: number;
	snapshot_name: string;
	type: 'meta';
}

export interface AnalyzeModuleRecord {
	dependencies: {
		async: string[];
		sync: string[];
		traced: string[];
	};
	ident: string;
	path: string;
	type: 'module';
}

export interface AnalyzeClientReference {
	module_ident: string;
	module_path: string;
	reference_kind: string;
}

export interface AnalyzeRouteEntry {
	client_references?: AnalyzeClientReference[];
	entry_kind: string;
	module_ident: string;
	module_path: string;
	role: string;
	route_entry_id: string;
}

export interface AnalyzeRouteRecord {
	entries: AnalyzeRouteEntry[];
	route: string;
	type: 'route';
}

export interface AnalyzeOutputRecord {
	async_loaders: string[];
	coverage: string;
	filename: string;
	modules: string[];
	route: string;
	type: 'output';
}

export interface AnalyzePartRecord {
	compressed_size: number;
	filename: string;
	route: string;
	size: number;
	source_path: string;
	type: 'part';
}

export interface AnalyzeExportGraph {
	meta: AnalyzeMetaRecord;
	modules: Map<string, AnalyzeModuleRecord>;
	outputs: AnalyzeOutputRecord[];
	parts: AnalyzePartRecord[];
	routes: Map<string, AnalyzeRouteRecord>;
}

export interface TracedClientPart {
	chunk: string;
	compressedSize: number;
	size: number;
	sourcePath: string;
}

export interface RouteClientTrace {
	chains: string[][];
	clientParts: TracedClientPart[];
	matchedModules: string[];
	route: string;
	target: string;
	totalClientBytes: number;
	totalClientCompressedBytes: number;
}

const projectDir = dirname(fileURLToPath(import.meta.url));
const CLIENT_FS_PREFIX = '[client-fs]';

const normalizePath = (value: string): string => value.replace(/\\/gu, '/');

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const isStringArray = (value: unknown): value is string[] =>
	Array.isArray(value) && value.every((entry) => typeof entry === 'string');

/**
 * Matches a Turbopack module path against either a package name
 * (`@inth/nextjs`, `react`) or an explicit path fragment
 * (`packages/sdk/nextjs/`).
 */
export const matchesPackagePath = function matchesPackagePath(
	modulePath: string,
	target: string
): boolean {
	const normalizedModule = normalizePath(modulePath);
	const normalizedTarget = normalizePath(target).replace(/^\/+|\/+$/gu, '');
	if (!normalizedTarget) {
		return false;
	}

	if (normalizedModule.includes(`/node_modules/${normalizedTarget}/`)) {
		return true;
	}

	if (normalizedTarget.startsWith('@inth/')) {
		const sdkDir = normalizedTarget.replace(/^@inth\/(?:sdk-)?/u, '');
		if (sdkDir && normalizedModule.includes(`/packages/sdk/${sdkDir}/`)) {
			return true;
		}
		return false;
	}

	return normalizedModule.includes(normalizedTarget);
};

const parseMetaRecord = (
	parsed: Record<string, unknown>
): AnalyzeMetaRecord | undefined => {
	if (
		typeof parsed.schema_version === 'number' &&
		typeof parsed.snapshot_name === 'string' &&
		typeof parsed.module_index_hash === 'string' &&
		typeof parsed.route_count === 'number' &&
		typeof parsed.selected_routes === 'number'
	) {
		return {
			module_index_hash: parsed.module_index_hash,
			route_count: parsed.route_count,
			schema_version: parsed.schema_version,
			selected_routes: parsed.selected_routes,
			snapshot_name: parsed.snapshot_name,
			type: 'meta',
		};
	}
	return undefined;
};

const parseModuleRecord = (
	parsed: Record<string, unknown>
): AnalyzeModuleRecord | undefined => {
	if (
		typeof parsed.ident === 'string' &&
		typeof parsed.path === 'string' &&
		isRecord(parsed.dependencies) &&
		isStringArray(parsed.dependencies.sync) &&
		isStringArray(parsed.dependencies.async) &&
		isStringArray(parsed.dependencies.traced)
	) {
		return {
			dependencies: {
				async: parsed.dependencies.async,
				sync: parsed.dependencies.sync,
				traced: parsed.dependencies.traced,
			},
			ident: parsed.ident,
			path: parsed.path,
			type: 'module',
		};
	}
	return undefined;
};

const parseClientReferences = (raw: unknown): AnalyzeClientReference[] => {
	if (!Array.isArray(raw)) {
		return [];
	}
	const references: AnalyzeClientReference[] = [];
	for (const reference of raw) {
		if (
			isRecord(reference) &&
			typeof reference.module_ident === 'string' &&
			typeof reference.module_path === 'string' &&
			typeof reference.reference_kind === 'string'
		) {
			references.push({
				module_ident: reference.module_ident,
				module_path: reference.module_path,
				reference_kind: reference.reference_kind,
			});
		}
	}
	return references;
};

const parseRouteRecord = (
	parsed: Record<string, unknown>
): AnalyzeRouteRecord | undefined => {
	if (typeof parsed.route !== 'string' || !Array.isArray(parsed.entries)) {
		return undefined;
	}
	const entries: AnalyzeRouteEntry[] = [];
	for (const entry of parsed.entries) {
		if (
			isRecord(entry) &&
			typeof entry.route_entry_id === 'string' &&
			typeof entry.module_ident === 'string' &&
			typeof entry.module_path === 'string' &&
			typeof entry.role === 'string' &&
			typeof entry.entry_kind === 'string'
		) {
			entries.push({
				client_references: parseClientReferences(entry.client_references),
				entry_kind: entry.entry_kind,
				module_ident: entry.module_ident,
				module_path: entry.module_path,
				role: entry.role,
				route_entry_id: entry.route_entry_id,
			});
		}
	}
	return {
		entries,
		route: parsed.route,
		type: 'route',
	};
};

const parseOutputRecord = (
	parsed: Record<string, unknown>
): AnalyzeOutputRecord | undefined => {
	if (
		typeof parsed.route === 'string' &&
		typeof parsed.filename === 'string' &&
		isStringArray(parsed.modules) &&
		isStringArray(parsed.async_loaders) &&
		typeof parsed.coverage === 'string'
	) {
		return {
			async_loaders: parsed.async_loaders,
			coverage: parsed.coverage,
			filename: parsed.filename,
			modules: parsed.modules,
			route: parsed.route,
			type: 'output',
		};
	}
	return undefined;
};

const parsePartRecord = (
	parsed: Record<string, unknown>
): AnalyzePartRecord | undefined => {
	if (
		typeof parsed.route === 'string' &&
		typeof parsed.filename === 'string' &&
		typeof parsed.source_path === 'string' &&
		typeof parsed.size === 'number' &&
		typeof parsed.compressed_size === 'number'
	) {
		return {
			compressed_size: parsed.compressed_size,
			filename: parsed.filename,
			route: parsed.route,
			size: parsed.size,
			source_path: parsed.source_path,
			type: 'part',
		};
	}
	return undefined;
};

const parseJsonLine = (
	line: string,
	lineNumber: number
): Record<string, unknown> => {
	let parsed: unknown;
	try {
		parsed = JSON.parse(line);
	} catch (error) {
		throw new Error(
			`Invalid JSON on line ${lineNumber} of next analyze export output.`,
			{ cause: error }
		);
	}
	if (!isRecord(parsed) || typeof parsed.type !== 'string') {
		throw new Error(
			`Expected typed record on line ${lineNumber} of next analyze export output.`
		);
	}
	return parsed;
};

/**
 * Parses the JSON Lines stream produced by `next analyze export`.
 */
export const parseAnalyzeExport = function parseAnalyzeExport(
	jsonl: string
): AnalyzeExportGraph {
	const lines = jsonl
		.split(/\r?\n/u)
		.map((line) => line.trim())
		.filter((line) => line.length > 0);

	if (lines.length === 0) {
		throw new Error('next analyze export produced no JSONL records.');
	}

	let meta: AnalyzeMetaRecord | undefined;
	const modules = new Map<string, AnalyzeModuleRecord>();
	const routes = new Map<string, AnalyzeRouteRecord>();
	const outputs: AnalyzeOutputRecord[] = [];
	const parts: AnalyzePartRecord[] = [];

	for (const [index, line] of lines.entries()) {
		const parsed = parseJsonLine(line, index + 1);
		switch (parsed.type) {
			case 'meta': {
				meta = parseMetaRecord(parsed) ?? meta;
				break;
			}
			case 'module': {
				const record = parseModuleRecord(parsed);
				if (record) {
					modules.set(record.ident, record);
				}
				break;
			}
			case 'route': {
				const record = parseRouteRecord(parsed);
				if (record) {
					routes.set(record.route, record);
				}
				break;
			}
			case 'output': {
				const record = parseOutputRecord(parsed);
				if (record) {
					outputs.push(record);
				}
				break;
			}
			case 'part': {
				const record = parsePartRecord(parsed);
				if (record) {
					parts.push(record);
				}
				break;
			}
			default: {
				break;
			}
		}
	}

	if (!meta) {
		throw new Error(
			'next analyze export output did not include a meta record.'
		);
	}

	return {
		meta,
		modules,
		outputs,
		parts,
		routes,
	};
};

const buildDisplayChain = (
	ident: string,
	parents: Map<string, string | null>,
	modules: Map<string, AnalyzeModuleRecord>
): string[] => {
	const raw: string[] = [];
	let current: string | null | undefined = ident;
	while (current) {
		raw.push(modules.get(current)?.path ?? current);
		current = parents.get(current);
	}
	raw.reverse();

	// Collapse consecutive identical source paths created by Turbopack facade
	// and `<locals>` module splits.
	const collapsed: string[] = [];
	for (const step of raw) {
		if (collapsed.at(-1) !== step) {
			collapsed.push(step);
		}
	}
	return collapsed;
};

/**
 * Traces client import chains from a route's client references to every
 * reachable module matching `target`, and collects the matching client chunk
 * byte contributions from `part` records.
 */
export const traceRouteClientImports = function traceRouteClientImports(
	graph: AnalyzeExportGraph,
	route: string,
	target: string
): RouteClientTrace {
	const routeRecord = graph.routes.get(route);
	if (!routeRecord) {
		throw new Error(`Route "${route}" was not found in the analyze export.`);
	}

	const parents = new Map<string, string | null>();
	const queue: string[] = [];

	for (const entry of routeRecord.entries) {
		for (const reference of entry.client_references ?? []) {
			if (!parents.has(reference.module_ident)) {
				parents.set(reference.module_ident, null);
				queue.push(reference.module_ident);
			}
		}
	}

	const matchedModuleSet = new Set<string>();
	const seenChains = new Set<string>();
	const chains: string[][] = [];

	for (const currentIdent of queue) {
		const currentModule = graph.modules.get(currentIdent);
		if (!currentModule) {
			continue;
		}

		if (matchesPackagePath(currentModule.path, target)) {
			matchedModuleSet.add(currentModule.path);
			const chain = buildDisplayChain(currentIdent, parents, graph.modules);
			const key = chain.join('\0');
			if (!seenChains.has(key)) {
				seenChains.add(key);
				chains.push(chain);
			}
		}

		const nextIdents = [
			...currentModule.dependencies.sync,
			...currentModule.dependencies.async,
		];
		for (const nextIdent of nextIdents) {
			if (!parents.has(nextIdent)) {
				parents.set(nextIdent, currentIdent);
				queue.push(nextIdent);
			}
		}
	}

	const clientParts: TracedClientPart[] = graph.parts
		.filter(
			(part) =>
				part.route === route &&
				part.filename.startsWith(CLIENT_FS_PREFIX) &&
				matchesPackagePath(part.source_path, target)
		)
		.map((part) => ({
			chunk: part.filename.slice(CLIENT_FS_PREFIX.length),
			compressedSize: part.compressed_size,
			size: part.size,
			sourcePath: part.source_path,
		}))
		.sort(
			(left, right) =>
				left.chunk.localeCompare(right.chunk) ||
				left.sourcePath.localeCompare(right.sourcePath)
		);

	const totalClientBytes = clientParts.reduce(
		(sum, part) => sum + part.size,
		0
	);
	const totalClientCompressedBytes = clientParts.reduce(
		(sum, part) => sum + part.compressedSize,
		0
	);

	return {
		chains,
		clientParts,
		matchedModules: [...matchedModuleSet].sort(),
		route,
		target,
		totalClientBytes,
		totalClientCompressedBytes,
	};
};

export interface ExportAnalyzeRouteOptions {
	cwd?: string;
	distDir?: string;
	route: string;
}

/**
 * Runs `next analyze export` against a build directory produced by
 * `next build --analyze` and returns its parsed graph.
 */
export const exportAnalyzeRoute = function exportAnalyzeRoute({
	cwd = projectDir,
	distDir = '.next',
	route,
}: ExportAnalyzeRouteOptions): AnalyzeExportGraph {
	const reportDir = join(cwd, distDir, 'diagnostics', 'analyze');
	if (!existsSync(reportDir)) {
		throw new Error(
			`Bundle analysis report not found at ${reportDir}. Run "next build --analyze" first.`
		);
	}

	const nextBin = join(cwd, 'node_modules', '.bin', 'next');
	const stdout = execFileSync(
		nextBin,
		['analyze', 'export', '--route', route, '--dist-dir', distDir],
		{
			cwd,
			encoding: 'utf8',
			maxBuffer: 64 * 1024 * 1024,
		}
	);
	return parseAnalyzeExport(stdout);
};

const readFlag = (args: string[], flag: string): string | undefined => {
	const index = args.indexOf(flag);
	if (index === -1) {
		return undefined;
	}
	return args[index + 1];
};

const runCli = (): void => {
	const args = process.argv.slice(2);
	const route = readFlag(args, '--route') ?? '/nextjs-ssr';
	const target = readFlag(args, '--package') ?? '@inth/nextjs';
	const distDir = readFlag(args, '--dist-dir') ?? '.next';
	const graph = exportAnalyzeRoute({ distDir, route });
	const trace = traceRouteClientImports(graph, route, target);

	if (args.includes('--json')) {
		console.log(JSON.stringify(trace, null, 2));
		return;
	}

	console.log(`Route: ${trace.route}`);
	console.log(`Target: ${trace.target}`);
	console.log(`Matched client modules: ${trace.matchedModules.length}`);
	console.log(
		`Client chunk bytes: ${trace.totalClientBytes} raw, ${trace.totalClientCompressedBytes} compressed`
	);
	console.log('');
	for (const chain of trace.chains) {
		console.log(`  ${chain.join(' -> ')}`);
	}
};

if (import.meta.main) {
	try {
		runCli();
	} catch (error) {
		console.error(error);
		process.exit(1);
	}
}
