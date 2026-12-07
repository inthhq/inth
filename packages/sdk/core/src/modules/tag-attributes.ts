/**
 * The attributes that gate a tag the page writes itself under contract 2
 * (impl/sdk.md §3.9): an inert `<script type="text/plain">` or an
 * `<iframe>`. `./tag-gate` reads them.
 *
 * @packageDocumentation
 */

export const SERVICE_ATTRIBUTE = 'data-inth-service';
export const OPERATION_ATTRIBUTE = 'data-inth-operation';
export const PURPOSE_ATTRIBUTE = 'data-inth-purpose';

/** Set once a gated tag has run or been refused; see the browser activator. */
export const ACTIVATED_ATTRIBUTE = 'data-inth-activated';

/** Older attribute names, read after the v2 ones, in order. */
export interface TagAliases {
	service: readonly string[];
	purpose: readonly string[];
}

/** The v2 names' older spellings on an inert `<script>` tag. */
export const SCRIPT_TAG_ALIASES: TagAliases = {
	purpose: ['data-inth-category'],
	service: ['data-inth-vendor'],
};

/** The v2 names' older spellings on an `<iframe>`. */
export const IFRAME_ALIASES: TagAliases = {
	purpose: ['data-category'],
	service: ['data-vendor'],
};

/** Every attribute that makes an iframe gated, v2 names and aliases. */
export const IFRAME_GATE_ATTRIBUTES: readonly string[] = [
	'data-category',
	OPERATION_ATTRIBUTE,
	PURPOSE_ATTRIBUTE,
	SERVICE_ATTRIBUTE,
	'data-vendor',
];

/** Every attribute that makes an inert `<script>` tag gated. */
export const SCRIPT_TAG_GATE_ATTRIBUTES: readonly string[] = [
	SERVICE_ATTRIBUTE,
	PURPOSE_ATTRIBUTE,
	'data-inth-vendor',
	'data-inth-category',
];
