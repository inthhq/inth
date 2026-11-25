/**
 * The ICU wording formatter, for `session.setWordingFormatter`. No
 * first-load entry reaches it: a page imports it on its own, lazily, once a
 * settings surface opens.
 *
 * @packageDocumentation
 */

export { formatMessage, WordingError } from '@inth/policy-packs/wording';
export type {
	MessageNode,
	PluralCategory,
	WordingErrorCode,
	WordingVariables,
} from '@inth/policy-packs/wording';
