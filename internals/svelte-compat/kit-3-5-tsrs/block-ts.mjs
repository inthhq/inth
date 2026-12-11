import { appendFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const tracePath = process.env.INTH_TSRS_COMPAT_TRACE;

const record = (entry) => {
	if (tracePath) {
		appendFileSync(tracePath, `${entry}\n`, 'utf8');
	}
};

registerHooks({
	resolve(specifier, context, nextResolve) {
		if (specifier === 'typescript' || specifier.startsWith('typescript/')) {
			record(`blocked:${specifier}`);
			const error = new Error(
				`Cannot find package '${specifier}' (blocked by kit-3-5-tsrs compatibility check)`
			);
			error.code = 'ERR_MODULE_NOT_FOUND';
			throw error;
		}
		if (specifier === 'tsrs' || specifier.startsWith('tsrs/')) {
			record(`resolved:${specifier}`);
		}
		return nextResolve(specifier, context);
	},
});
