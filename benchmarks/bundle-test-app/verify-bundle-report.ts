#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { measureAsset } from './measure-assets';
import {
	exportAnalyzeRoute,
	traceRouteClientImports,
} from './trace-bundle-report';

const projectDir = dirname(fileURLToPath(import.meta.url));
const HOST = '127.0.0.1';
const MEASURED_ROUTES = ['/', '/nextjs-basic', '/nextjs-ssr'] as const;

interface MeasuredRouteAssets {
	cssBrotli: number;
	cssGzip: number;
	jsBrotli: number;
	jsGzip: number;
	route: string;
	scripts: string[];
	styles: string[];
	totalGzip: number;
}

const findFreePort = async (): Promise<number> => {
	const server = createServer();
	server.listen(0, HOST);
	await once(server, 'listening');
	const address = server.address();
	server.close();
	await once(server, 'close');
	if (!address || typeof address === 'string') {
		throw new Error('Failed to allocate a free TCP port.');
	}
	return address.port;
};

const waitForServer = async (baseUrl: string): Promise<void> => {
	const poll = async (attempt: number): Promise<void> => {
		if (attempt >= 120) {
			throw new Error(`Timed out waiting for Next.js server at ${baseUrl}`);
		}
		try {
			const response = await fetch(baseUrl);
			if (response.ok) {
				return;
			}
		} catch {
			// Server is still booting.
		}
		await sleep(250);
		return poll(attempt + 1);
	};
	await poll(0);
};

const stopServer = async (
	server: ReturnType<typeof spawn>,
	logs: string
): Promise<void> => {
	const waitForExit = () =>
		new Promise<{
			code: number | null;
			signal: NodeJS.Signals | null;
		}>((resolve) => {
			server.once('exit', (code, signal) => resolve({ code, signal }));
		});

	let result =
		server.exitCode !== null || server.signalCode !== null
			? { code: server.exitCode, signal: server.signalCode }
			: null;

	if (result === null) {
		const exitPromise = waitForExit();
		server.kill('SIGTERM');
		result = await Promise.race([exitPromise, sleep(5_000).then(() => null)]);
		if (result === null) {
			server.kill('SIGKILL');
			result = await exitPromise;
		}
	}

	const expectedShutdown =
		result.code === 0 ||
		result.code === 143 ||
		result.signal === 'SIGTERM' ||
		result.signal === 'SIGKILL';

	if (!expectedShutdown) {
		throw new Error(logs || 'Next.js server exited unexpectedly.');
	}
};

const extractNextAssets = (html: string) => {
	const scripts = [
		...new Set(
			Array.from(html.matchAll(/<script[^>]+src="[^"]+"/gu), (match) =>
				match[0].slice(match[0].lastIndexOf('src="') + 5, -1)
			)
				.map((scriptPath) => scriptPath.split('?')[0] ?? '')
				.filter((scriptPath) => scriptPath.startsWith('/_next/'))
		),
	];
	const styles = [
		...new Set(
			Array.from(html.matchAll(/<link[^>]+href="[^"]+\.css[^"]*"/gu), (match) =>
				match[0].slice(match[0].lastIndexOf('href="') + 6, -1)
			)
				.map((stylePath) => stylePath.split('?')[0] ?? '')
				.filter((stylePath) => stylePath.startsWith('/_next/'))
		),
	];
	return { scripts, styles };
};

const measureServedRoute = async (
	baseUrl: string,
	distDir: string,
	route: string
): Promise<MeasuredRouteAssets> => {
	const response = await fetch(`${baseUrl}${route}`);
	if (!response.ok) {
		throw new Error(`Route ${route} returned HTTP ${response.status}`);
	}
	const html = await response.text();
	const { scripts, styles } = extractNextAssets(html);
	if (scripts.length === 0) {
		throw new Error(`No /_next/ client scripts found in HTML for ${route}`);
	}

	const toDiskPath = (assetUrl: string) =>
		join(projectDir, distDir, assetUrl.replace(/^\/_next\//u, ''));

	const jsSizes = await Promise.all(
		scripts.map((asset) => measureAsset(toDiskPath(asset)))
	);
	const cssSizes = await Promise.all(
		styles.map((asset) => measureAsset(toDiskPath(asset)))
	);

	const jsGzip = jsSizes.reduce((sum, size) => sum + size.gzip, 0);
	const jsBrotli = jsSizes.reduce((sum, size) => sum + size.brotli, 0);
	const cssGzip = cssSizes.reduce((sum, size) => sum + size.gzip, 0);
	const cssBrotli = cssSizes.reduce((sum, size) => sum + size.brotli, 0);

	return {
		cssBrotli,
		cssGzip,
		jsBrotli,
		jsGzip,
		route,
		scripts,
		styles,
		totalGzip: jsGzip + cssGzip,
	};
};

const main = async (): Promise<void> => {
	const distDir = '.next';
	const reportDir = join(projectDir, distDir, 'diagnostics', 'analyze');
	if (!existsSync(reportDir)) {
		throw new Error(
			`Missing ${reportDir}. Run "pnpm --filter @inth/next-bundle-bench run analyze" first.`
		);
	}

	const port = await findFreePort();
	const baseUrl = `http://${HOST}:${port}`;
	const nextBin = join(projectDir, 'node_modules', '.bin', 'next');
	const server = spawn(nextBin, ['start', '-H', HOST, '-p', `${port}`], {
		cwd: projectDir,
		stdio: ['ignore', 'pipe', 'pipe'],
	});

	let logs = '';
	server.stdout.on('data', (chunk) => {
		logs += String(chunk);
	});
	server.stderr.on('data', (chunk) => {
		logs += String(chunk);
	});

	let measured: MeasuredRouteAssets[];
	try {
		await waitForServer(baseUrl);
		measured = await Promise.all(
			MEASURED_ROUTES.map((route) =>
				measureServedRoute(baseUrl, distDir, route)
			)
		);
	} finally {
		await stopServer(server, logs);
	}

	const ssrRoute = measured.find((entry) => entry.route === '/nextjs-ssr');
	const basicRoute = measured.find((entry) => entry.route === '/nextjs-basic');
	if (!(ssrRoute && basicRoute)) {
		throw new Error('Expected measurements for /nextjs-basic and /nextjs-ssr.');
	}

	const graph = exportAnalyzeRoute({
		cwd: projectDir,
		distDir,
		route: '/nextjs-ssr',
	});
	const trace = traceRouteClientImports(graph, '/nextjs-ssr', '@inth/nextjs');

	if (trace.chains.length === 0) {
		throw new Error(
			'No client import chain on /nextjs-ssr traced back to @inth/nextjs.'
		);
	}
	if (trace.clientParts.length === 0 || trace.totalClientBytes <= 0) {
		throw new Error(
			'No client chunk bytes on /nextjs-ssr were attributed to @inth/nextjs.'
		);
	}

	const missingChunks = trace.clientParts
		.map((part) => part.chunk)
		.filter(
			(chunk) =>
				!existsSync(join(projectDir, distDir, chunk.replace(/^\/_next\//u, '')))
		);
	if (missingChunks.length > 0) {
		throw new Error(
			`Analyzed client chunks missing from ${distDir}: ${missingChunks.join(', ')}`
		);
	}

	const servedChunks = new Set(ssrRoute.scripts);
	const servedTracedChunks = [
		...new Set(trace.clientParts.map((part) => part.chunk)),
	].filter((chunk) => servedChunks.has(chunk));
	if (servedTracedChunks.length === 0) {
		throw new Error(
			`None of the traced @inth/nextjs client chunks were served by /nextjs-ssr HTML. Traced: ${trace.clientParts.map((part) => part.chunk).join(', ')}`
		);
	}

	console.log(
		JSON.stringify(
			{
				measuredRoutes: measured.map((entry) => ({
					cssBrotli: entry.cssBrotli,
					cssGzip: entry.cssGzip,
					jsBrotli: entry.jsBrotli,
					jsGzip: entry.jsGzip,
					route: entry.route,
					totalGzip: entry.totalGzip,
				})),
				reportDir,
				servedTracedChunks,
				trace,
			},
			null,
			2
		)
	);
};

try {
	await main();
} catch (error) {
	console.error(error);
	process.exit(1);
}
