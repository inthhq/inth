/**
 * The ICU message formatter, for `session.setWordingFormatter`. It carries
 * no template sets or hashing, and no first-load entry reaches it: a page
 * imports it on its own, lazily, once a settings surface opens.
 *
 * @packageDocumentation
 */

export { formatMessage, WordingError } from '@inth/policy-packs/message';
export type {
	MessageNode,
	PluralCategory,
	WordingErrorCode,
	WordingVariables,
} from '@inth/policy-packs/message';
