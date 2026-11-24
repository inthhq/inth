/** `/init` answered contract 1: the caller keeps the v1 path. */
export class ContractOneAnswer extends Error {
	readonly body: unknown;
	constructor(body: unknown) {
		super('The backend answered contract 1');
		this.name = 'ContractOneAnswer';
		this.body = body;
	}
}
