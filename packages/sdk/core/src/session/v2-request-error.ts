/** A contract-2 request the backend answered with an error status. */
export class V2RequestError extends Error {
	readonly status: number;
	readonly code: string | null;
	constructor(status: number, code: string | null) {
		super(`Consent request failed (${status}${code ? ` ${code}` : ''})`);
		this.name = 'V2RequestError';
		this.status = status;
		this.code = code;
	}
}
