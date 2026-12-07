/**
 * Unclaimed temporary sandbox build guard and claim-probe helpers.
 *
 * @packageDocumentation
 * @internal
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BUILD_MANIFEST_TIMEOUT_MS } from '../build.api';
import { inthVersionHeaders } from '../libs/inth-version-header';
import { describeFailure, hasBuildManifestSource } from './env';
import type { ManifestBuildPolicy, ManifestBuildSource } from './env';

const ALLOW_UNCLAIMED_BUILD_ENV = 'INTH_ALLOW_UNCLAIMED';

export class UnclaimedSandboxBuildError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'UnclaimedSandboxBuildError';
	}
}

const isUnclaimedBuildAllowed = (): boolean =>
	process.env[ALLOW_UNCLAIMED_BUILD_ENV] === '1' ||
	process.env[ALLOW_UNCLAIMED_BUILD_ENV] === 'true';

export const assertManifestClaimedForBuild = (
	manifest: { unclaimed?: { expiresAt: string } },
	policy: Pick<ManifestBuildPolicy, 'command' | 'label'>
): void => {
	if (
		policy.command !== 'build' ||
		!manifest.unclaimed ||
		isUnclaimedBuildAllowed()
	) {
		return;
	}
	if (manifest.unclaimed.expiresAt === 'expired') {
		throw new UnclaimedSandboxBuildError(
			`${policy.label}: this temporary sandbox project has expired (HTTP 410). Run \`npx inth init\` to create a new project and \`npx inth login\` to claim it before deploying.`
		);
	}
	const parsedExpiry = Date.parse(manifest.unclaimed.expiresAt);
	if (Number.isFinite(parsedExpiry) && parsedExpiry <= Date.now()) {
		throw new UnclaimedSandboxBuildError(
			`${policy.label}: this temporary sandbox project has expired (${manifest.unclaimed.expiresAt}). Run \`npx inth init\` to create a new project and \`npx inth login\` to claim it before deploying.`
		);
	}
	throw new UnclaimedSandboxBuildError(
		`${policy.label}: this Inth project is an unclaimed temporary sandbox (expires ${manifest.unclaimed.expiresAt}). Run \`npx inth login\` to claim it into your organization before deploying, or set \`${ALLOW_UNCLAIMED_BUILD_ENV}=1\` for preview builds.`
	);
};

const isStructuredSandboxExpiredError = (error: unknown): boolean =>
	error instanceof Error && /sandbox_expired/u.test(error.message);

const isHttp410Error = (error: unknown): boolean => {
	if (!(error instanceof Error)) {
		return false;
	}
	const { status } = error as { status?: unknown };
	return (
		status === 410 ||
		/\b(?:HTTP|status|responded)\s+410\b/iu.test(error.message)
	);
};

const expiredSandboxMessage = (label: string): string =>
	`${label}: this temporary sandbox project has expired (HTTP 410). Run \`npx inth init\` to create a new project and \`npx inth login\` to claim it before deploying.`;

const unverifiedSandboxMessage = (label: string, error: unknown): string =>
	`${label}: could not verify whether this temporary sandbox project has been claimed (${describeFailure(error, label)}). Claim it with \`npx inth login\` before deploying, or set \`${ALLOW_UNCLAIMED_BUILD_ENV}=1\` for preview builds.`;

export const rethrowIfUnclaimedOrExpired = (
	error: unknown,
	policy: Pick<ManifestBuildPolicy, 'command' | 'label'>,
	isKnownSandbox: boolean
): void => {
	if (error instanceof UnclaimedSandboxBuildError) {
		throw error;
	}
	if (policy.command !== 'build' || isUnclaimedBuildAllowed()) {
		return;
	}
	if (
		isStructuredSandboxExpiredError(error) ||
		(isKnownSandbox && isHttp410Error(error))
	) {
		throw new UnclaimedSandboxBuildError(expiredSandboxMessage(policy.label));
	}
	if (isKnownSandbox) {
		throw new UnclaimedSandboxBuildError(
			unverifiedSandboxMessage(policy.label, error)
		);
	}
};

const normalizeComparableOrigin = (rawUrl: string): string | undefined => {
	try {
		return new URL(rawUrl.trim()).origin.toLowerCase();
	} catch {
		return undefined;
	}
};

const hasMatchingLocalClaimBreadcrumb = (
	urls: readonly (string | undefined)[],
	rootDir?: string
): boolean => {
	const dir = rootDir ?? process.cwd();
	const claimPath = join(dir, '.inth', 'claim.json');
	if (!existsSync(claimPath)) {
		return false;
	}
	try {
		const raw = JSON.parse(readFileSync(claimPath, 'utf-8')) as {
			projectUrl?: unknown;
		};
		if (typeof raw?.projectUrl !== 'string') {
			return false;
		}
		const breadcrumbOrigin = normalizeComparableOrigin(raw.projectUrl);
		if (!breadcrumbOrigin) {
			return false;
		}
		return urls.some(
			(url) =>
				url !== undefined && normalizeComparableOrigin(url) === breadcrumbOrigin
		);
	} catch {
		return false;
	}
};

const isValidManifestProbePayload = (
	payload: unknown
): payload is { unclaimed?: { expiresAt?: unknown } } => {
	if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
		return false;
	}
	const record = payload as Record<string, unknown>;
	if (record.unclaimed !== undefined) {
		if (
			!record.unclaimed ||
			typeof record.unclaimed !== 'object' ||
			Array.isArray(record.unclaimed) ||
			typeof (record.unclaimed as { expiresAt?: unknown }).expiresAt !==
				'string'
		) {
			return false;
		}
		return true;
	}
	// Accept either schema-3 manifest (`schema: 3` + `policies`) or schema-2 manifest (`schemaVersion: 2` + `policyPacks`).
	const isV3 =
		record.schema === 3 &&
		typeof record.policies === 'object' &&
		record.policies !== null &&
		!Array.isArray(record.policies);
	const isV2 = record.schemaVersion === 2 && Array.isArray(record.policyPacks);
	return isV3 || isV2;
};

const fetchManifestClaimProbe = async (
	rawUrl: string,
	fetchImpl: typeof globalThis.fetch,
	policy: Pick<ManifestBuildPolicy, 'command' | 'label'>,
	options: {
		isKnownSandbox: boolean;
		headers?: Record<string, string>;
		headersOrigin?: string;
	}
): Promise<void> => {
	const targetOrigin = normalizeComparableOrigin(rawUrl);
	const extraHeaders =
		options.headers &&
		options.headersOrigin &&
		targetOrigin === options.headersOrigin
			? options.headers
			: undefined;
	const response = await fetchImpl(rawUrl, {
		headers: {
			accept: 'application/json',
			...inthVersionHeaders(),
			...extraHeaders,
		},
		method: 'GET',
		signal: AbortSignal.timeout(BUILD_MANIFEST_TIMEOUT_MS),
	});
	if (response.status === 410) {
		const text = await response.text().catch(() => '');
		if (options.isKnownSandbox || text.includes('sandbox_expired')) {
			throw new UnclaimedSandboxBuildError(
				`${policy.label}: this temporary sandbox project has expired (HTTP 410). Run \`npx inth init\` to create a new project and \`npx inth login\` to claim it before deploying.`
			);
		}
		throw new Error('HTTP 410');
	}
	if (!response.ok) {
		const text = await response.text().catch(() => '');
		if (text.includes('sandbox_expired')) {
			throw new UnclaimedSandboxBuildError(
				`${policy.label}: this temporary sandbox project has expired. Run \`npx inth init\` to create a new project and \`npx inth login\` to claim it before deploying.`
			);
		}
		throw new Error(`HTTP ${response.status}`);
	}
	const payload: unknown = await response.json();
	if (!isValidManifestProbePayload(payload)) {
		throw new Error('response was not a valid consent manifest');
	}
	if (payload.unclaimed && typeof payload.unclaimed.expiresAt === 'string') {
		assertManifestClaimedForBuild(
			{ unclaimed: { expiresAt: payload.unclaimed.expiresAt } },
			policy
		);
	}
};

export const isTemporarySandboxUrl = (rawUrl: string): boolean => {
	try {
		const host = new URL(rawUrl.trim()).hostname.toLowerCase();
		return host.startsWith('sandbox-') && host.includes('-inth-sandbox.');
	} catch {
		return false;
	}
};

export const isKnownSandboxSource = (
	urls: readonly (string | undefined)[],
	rootDir?: string
): boolean =>
	urls.some((url) => Boolean(url && isTemporarySandboxUrl(url))) ||
	hasMatchingLocalClaimBreadcrumb(urls, rootDir);

const resolveProbeManifestUrl = (projectUrl: string): string | undefined => {
	try {
		const parsed = new URL(projectUrl.trim());
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
			return undefined;
		}
		parsed.pathname = `${parsed.pathname.replace(/\/+$/u, '')}/v1/consent/manifest`;
		return parsed.toString();
	} catch {
		return undefined;
	}
};

const resolveClaimProbeTarget = (
	source: { projectUrl?: string; manifestUrl?: string },
	skipIfNoLocalBreadcrumb?: { rootDir?: string }
): { isKnownSandbox: boolean; probeUrl: string } | undefined => {
	const trimmedManifestUrl = source.manifestUrl?.trim();
	const absoluteManifestUrl =
		trimmedManifestUrl && /^https?:\/\//iu.test(trimmedManifestUrl)
			? trimmedManifestUrl
			: undefined;
	const resolvedProjectManifestUrl = source.projectUrl
		? resolveProbeManifestUrl(source.projectUrl)
		: undefined;
	const rawUrl = absoluteManifestUrl ?? resolvedProjectManifestUrl;
	if (!rawUrl || !/^https?:\/\//iu.test(rawUrl)) {
		return undefined;
	}
	const projectIsSandbox = Boolean(
		source.projectUrl && isTemporarySandboxUrl(source.projectUrl)
	);
	const isSandboxHost = projectIsSandbox || isTemporarySandboxUrl(rawUrl);
	const hasBreadcrumb = Boolean(
		skipIfNoLocalBreadcrumb &&
		hasMatchingLocalClaimBreadcrumb(
			[source.projectUrl, absoluteManifestUrl, rawUrl],
			skipIfNoLocalBreadcrumb.rootDir
		)
	);
	if (skipIfNoLocalBreadcrumb && !hasBreadcrumb && !isSandboxHost) {
		return undefined;
	}
	const probeUrl =
		projectIsSandbox && resolvedProjectManifestUrl
			? resolvedProjectManifestUrl
			: rawUrl;
	return { isKnownSandbox: hasBreadcrumb || isSandboxHost, probeUrl };
};

export const verifyProjectClaimedForBuild = async (
	source: {
		projectUrl?: string;
		manifestUrl?: string;
		headers?: Record<string, string>;
		fetch?: typeof globalThis.fetch;
	},
	policy: Pick<ManifestBuildPolicy, 'command' | 'label' | 'logger'> & {
		mode?: { type: string };
		skipIfNoLocalBreadcrumb?: { rootDir?: string };
	}
): Promise<void> => {
	if (
		policy.command !== 'build' ||
		policy.mode?.type === 'testing' ||
		isUnclaimedBuildAllowed() ||
		!hasBuildManifestSource(source)
	) {
		return;
	}
	const target = resolveClaimProbeTarget(
		source,
		policy.skipIfNoLocalBreadcrumb
	);
	if (!target) {
		return;
	}
	const headersOrigin = source.manifestUrl
		? normalizeComparableOrigin(source.manifestUrl)
		: undefined;
	try {
		await fetchManifestClaimProbe(
			target.probeUrl,
			source.fetch ?? globalThis.fetch,
			policy,
			{
				headers: source.headers,
				headersOrigin,
				isKnownSandbox: target.isKnownSandbox,
			}
		);
	} catch (error) {
		rethrowIfUnclaimedOrExpired(error, policy, target.isKnownSandbox);
		policy.logger.warn(
			`could not verify whether the configured Inth project is claimed (${describeFailure(error, policy.label)}). Continuing build.`
		);
	}
};

export const verifySkippedBuildClaim = async (
	source: ManifestBuildSource,
	policy: ManifestBuildPolicy
): Promise<void> => {
	if (
		policy.mode?.type === 'manifest' &&
		'snapshot' in policy.mode &&
		policy.mode.snapshot
	) {
		assertManifestClaimedForBuild(policy.mode.snapshot, policy);
	}
	await verifyProjectClaimedForBuild(source, {
		...policy,
		skipIfNoLocalBreadcrumb: {
			rootDir: policy.projectRoot ?? policy.envSource?.root,
		},
	});
};
