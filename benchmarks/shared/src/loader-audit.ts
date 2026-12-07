/** Validate sample counts before starting a browser or writing an artifact. */
export const parseIterations = (
	value: string | undefined,
	fallback: number
) => {
	const iterations = Number(value ?? fallback);
	if (!Number.isSafeInteger(iterations) || iterations < 1) {
		throw new Error('BENCH_ITERATIONS must be a positive safe integer');
	}
	return iterations;
};

/** Remove workstation paths from Vite resource URLs while retaining module names. */
export const normalizeResourceName = (name: string, workspaceRoot: string) => {
	const marker = '/@fs/';
	const start = name.indexOf(marker);
	if (start === -1) {
		return name;
	}
	const path = decodeURIComponent(name.slice(start + marker.length));
	const root = workspaceRoot.replace(/\\/gu, '/').replace(/\/$/u, '');
	const absolute = path.startsWith('/') ? path : `/${path}`;
	const relative = absolute.startsWith(`${root}/`)
		? `<workspace>/${absolute.slice(root.length + 1)}`
		: `<external>/${absolute.split('/').at(-1)}`;
	return `${name.slice(0, start)}${marker}${relative}`;
};
