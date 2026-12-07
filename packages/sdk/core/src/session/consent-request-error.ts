/** A consent request the backend answered with an error status. */
export class ConsentRequestError extends Error {
	readonly status: number;
	readonly code: string | null;
	readonly reason: string | null;

	constructor(
		status: number,
		code: string | null,
		reason: string | null = null
	) {
		const detail = [code, reason].filter(Boolean).join(': ');
		super(`Consent request failed (${status}${detail ? ` ${detail}` : ''})`);
		this.name = 'ConsentRequestError';
		this.status = status;
		this.code = code;
		this.reason = reason;
	}
}

/**
 * Reads `{ error: { code, details: { reason } } }` from a `/v1` error body.
 * Returns nulls for any other shape (proxy HTML, empty body, non-object JSON)
 * without throwing.
 */
export const parseErrorBody = function parseErrorBody(body: unknown): {
	code: string | null;
	reason: string | null;
} {
	if (typeof body !== 'object' || body === null) {
		return { code: null, reason: null };
	}
	const { error } = body as { error?: unknown };
	if (typeof error !== 'object' || error === null) {
		return { code: null, reason: null };
	}
	const record = error as { code?: unknown; details?: unknown };
	const code = typeof record.code === 'string' ? record.code : null;
	const details =
		typeof record.details === 'object' && record.details !== null
			? (record.details as { reason?: unknown })
			: null;
	const reason = typeof details?.reason === 'string' ? details.reason : null;
	return { code, reason };
};

/**
 * Parses a failed `/v1` response into a {@link ConsentRequestError}.
 * Never throws on non-JSON, empty, or unexpected bodies.
 */
export const readRequestError = async function readRequestError(response: {
	status: number;
	json: () => Promise<unknown>;
}): Promise<ConsentRequestError> {
	let body: unknown;
	try {
		body = await response.json();
	} catch {
		body = null;
	}
	const { code, reason } = parseErrorBody(body);
	return new ConsentRequestError(response.status, code, reason);
};
