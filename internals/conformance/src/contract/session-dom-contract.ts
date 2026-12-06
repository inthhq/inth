/**
 * The DOM every stock contract-2 renderer (impl/sdk.md §4.2) produces, so
 * the browser, React, Vue, Svelte, Angular and Astro surfaces stay
 * interchangeable for tests, the render check and customer CSS. React's
 * markup is the reference. `sessionDomViolations` checks a rendered tree.
 *
 * Contract 2 draws its banner and dialog with the Privacy Choices
 * primitives contract 1 uses (`<s>` is `consent-banner` or
 * `consent-dialog`):
 *
 * | Envelope | Primitive | Element | Test id | Attributes |
 * | --- | --- | --- | --- | --- |
 * | purpose / objection switch | category row | `button[role=switch]` in `[data-category]` in the group | `<s>-category-group`, `<s>-category-switch-<key>` | `aria-checked`, a name, `data-inth-control` |
 * | exempt purposes | always-on row | `[data-category=necessary]`, no switch | | |
 * | operation / separate / step switch | vendor table under its purpose | `button[role=switch]` in the table | `<s>-vendor-trigger-<purpose>`, `<s>-vendor-table-<purpose>`, `<s>-vendor-switch-<purpose>-<key>` | `aria-checked`, a name |
 * | `right-link` | rights row | `button[aria-pressed]` ×2 in a `[role=group]` | `<s>-rights-row-<right>`, `<s>-right-option-<right>-protect\|allow` | |
 * | two-step lift | the row's confirmation | `[role=group]` > `button`×2 | `<s>-confirm`, `-confirm-cancel`, `-confirm-allow` | |
 * | `close` | banner, top inline-end corner | `button` > `svg[aria-hidden]`, no text | `consent-banner-close` | `aria-label` (the pack's `control.close`), `data-inth-control` |
 * | legal links | in the description | `a[href]` | `<s>-legal-link-<key>` | |
 * | `links:settings` | required links | `button` | `consent-control-links:settings` | `data-inth-control`, `data-inth-carrier="settingsLink"` |
 * | `right-link` (persistent) | required links | `span` > `button` [+ `output`] | `consent-control-<id>`, `consent-control-status-<id>` | `data-inth-control` |
 * | `notice-at-collection-link` | required links | `a[href]` | `consent-control-notice-at-collection` | `data-inth-carrier="noticeAtCollection"` |
 * | `signal-status` | required links | `output` | `consent-control-signal-status` | `data-inth-control` |
 *
 * The envelope carries a `close` control only when the site's
 * presentation asks for one; by default a notice ends with its
 * acknowledgement and a choice with its decision buttons. When it does,
 * the banner draws it as an icon-only × in its top inline-end corner
 * (`consent-banner-close`, the banner root carrying `data-close="true"`),
 * never as a text link among the banner's links.
 *
 * The session-only parts contract 2 drew before (a links box with rights,
 * objection switches and a lift alert; `consent-widget-*` switch rows)
 * are retired inside the banner and the dialog.
 *
 * Order: the required links region lists the settings link, the rights, the
 * notice at collection, then the signal line.
 */

export const SESSION_DOM = {
	close: 'consent-banner-close',
	persistentLink: (id: string) => `consent-control-${id}`,
	persistentLinks: 'consent-persistent-links',
	signalStatus: 'consent-control-signal-status',
	status: (id: string) => `consent-control-status-${id}`,
} as const;

/** The stock surfaces' roots: the banner and the dialog. */
const SURFACES =
	'[data-testid="consent-banner-root"],[data-testid="consent-dialog-root"]';

/** Test ids contract 2's session-only parts used, retired inside a surface. */
const RETIRED = [
	'consent-banner-links',
	'consent-dialog-links',
	'consent-banner-objection-',
	'consent-control-opt-back-in-',
	'consent-widget-confirm-opt-back-in',
	'consent-widget-switch-',
	'consent-widget-accordion-item-',
	'consent-banner-right-link-close',
] as const;

const testIdOf = (element: Element) =>
	element.getAttribute('data-testid') ?? '';

const startsWith = (element: Element, prefix: string) =>
	testIdOf(element).startsWith(prefix);

/** One line per way `root`'s contract-2 surfaces differ from {@link SESSION_DOM}. */
// oxlint-disable-next-line max-statements, complexity -- One walk over the contract's rules.
export const sessionDomViolations = function sessionDomViolations(
	root: ParentNode
): string[] {
	const out: string[] = [];
	const all = (selector: string) => [...root.querySelectorAll(selector)];
	const isSwitch = (el: Element, what: string) => {
		if (
			el.tagName !== 'BUTTON' ||
			el.getAttribute('role') !== 'switch' ||
			!el.hasAttribute('aria-checked') ||
			!(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby'))
		) {
			out.push(`${what}: not a named button[role=switch] with aria-checked`);
		}
	};
	for (const surface of all(SURFACES)) {
		for (const el of surface.querySelectorAll('[data-testid]')) {
			const id = testIdOf(el);
			const retired = RETIRED.find((prefix) => id.startsWith(prefix));
			if (retired) {
				out.push(
					`${id}: retired session-only markup; draw the Privacy Choices primitive`
				);
			}
		}
	}
	for (const el of all(
		'[data-testid^="consent-banner-category-switch-"],[data-testid^="consent-dialog-category-switch-"]'
	)) {
		isSwitch(el, testIdOf(el));
		if (
			!el
				.closest('[data-category]')
				?.closest('[data-testid$="-category-group"]')
		) {
			out.push(`${testIdOf(el)}: outside a category row of its group`);
		}
	}
	for (const el of all(
		'[data-testid^="consent-banner-vendor-switch-"],[data-testid^="consent-dialog-vendor-switch-"]'
	)) {
		isSwitch(el, testIdOf(el));
		if (!el.closest('[data-testid*="-vendor-table-"]')) {
			out.push(`${testIdOf(el)}: outside its vendor table`);
		}
	}
	for (const el of all(
		'[data-testid^="consent-banner-right-option-"],[data-testid^="consent-dialog-right-option-"]'
	)) {
		const id = testIdOf(el);
		const { surface, right } =
			/^(?<surface>consent-(?:banner|dialog))-right-option-(?<right>.+)-(?:protect|allow)$/u.exec(
				id
			)?.groups ?? {};
		if (
			el.tagName !== 'BUTTON' ||
			!el.hasAttribute('aria-pressed') ||
			!el.closest('[role="group"]')
		) {
			out.push(`${id}: not a button[aria-pressed] in its options group`);
		}
		if (
			!surface ||
			!el.closest(`[data-testid="${surface}-rights-row-${right}"]`)
		) {
			out.push(`${id}: outside its rights row`);
		}
	}
	for (const el of all(
		'[data-testid="consent-banner-confirm"],[data-testid="consent-dialog-confirm"]'
	)) {
		const id = testIdOf(el);
		if (
			el.getAttribute('role') !== 'group' ||
			el.querySelector(`button[data-testid="${id}-cancel"]`) === null ||
			el.querySelector(`button[data-testid="${id}-allow"]`) === null
		) {
			out.push(`${id}: not a [role=group] with its cancel and allow buttons`);
		}
		if (!el.closest('[data-testid*="-rights-row-"]')) {
			out.push(`${id}: outside a rights row`);
		}
	}
	for (const el of all(
		'[data-testid^="consent-banner-legal-link-"],[data-testid^="consent-dialog-legal-link-"]'
	)) {
		if (el.tagName !== 'A' || !el.getAttribute('href')) {
			out.push(`${testIdOf(el)}: not an a[href]`);
		}
	}
	for (const el of all('[data-testid^="consent-control-status-"]')) {
		if (el.tagName !== 'OUTPUT') {
			out.push(`${testIdOf(el)}: not an output`);
		}
	}
	// Close is an icon-only button named by the pack, never a text link.
	for (const el of all(
		`[data-testid="consent-banner-root"] [data-inth-control="close"],[data-testid="consent-banner-right-link-close"],[data-testid="${SESSION_DOM.close}"]`
	)) {
		if (testIdOf(el) !== SESSION_DOM.close) {
			out.push(
				`${testIdOf(el) || 'close'}: the banner draws Close only as ${SESSION_DOM.close}`
			);
			continue;
		}
		if (
			el.tagName !== 'BUTTON' ||
			el.getAttribute('data-inth-control') !== 'close' ||
			(el.getAttribute('aria-label') ?? '').trim() === '' ||
			(el.textContent ?? '').trim() !== '' ||
			el.childElementCount !== 1 ||
			!el.firstElementChild?.matches('svg[aria-hidden="true"]')
		) {
			out.push(
				`${SESSION_DOM.close}: not the close control as a button with an aria-label holding only svg[aria-hidden="true"]`
			);
		}
		// The button itself, unwrapped: the header's last child, or the last
		// child of a collapsed Banner's row, right after its actions. The
		// row holds the sentence too; a Card's footer is the card's own
		// child, so nothing after that footer is the row's Close.
		const parent = el.parentElement;
		const isLast = el.nextElementSibling === null;
		const endsHeader =
			isLast &&
			parent?.getAttribute('data-testid') === 'consent-banner-header' &&
			!parent.closest('[data-testid="consent-banner-footer"]');
		const endsRow =
			isLast &&
			el.previousElementSibling?.getAttribute('data-testid') ===
				'consent-banner-footer' &&
			parent?.getAttribute('data-testid') !== 'consent-banner-card' &&
			[...(parent?.children ?? [])].some(
				(child) =>
					child.getAttribute('data-testid') === 'consent-banner-description'
			);
		if (!(endsHeader || endsRow)) {
			out.push(
				`${SESSION_DOM.close}: not the header's last child, nor right after the Banner's actions`
			);
		}
	}
	for (const nav of all(`[data-testid="${SESSION_DOM.persistentLinks}"]`)) {
		if (nav.tagName !== 'NAV' || !nav.getAttribute('aria-label')) {
			out.push(`${SESSION_DOM.persistentLinks}: not a labelled nav`);
		}
		const settings = nav.querySelector('[data-inth-control="links:settings"]');
		if (settings && nav.getAttribute('aria-label') === settings.textContent) {
			out.push(`${SESSION_DOM.persistentLinks}: named like the settings link`);
		}
		const rank = (child: Element) => {
			if (child.getAttribute('data-inth-control') === 'links:settings') {
				return 0;
			}
			if (child.tagName === 'SPAN') {
				return 1;
			}
			if (child.getAttribute('data-inth-carrier') === 'noticeAtCollection') {
				return child.tagName === 'A' ? 2 : -1;
			}
			return testIdOf(child) === SESSION_DOM.signalStatus &&
				child.tagName === 'OUTPUT'
				? 3
				: -1;
		};
		const ranks = [...nav.children].map(rank);
		if (
			ranks.includes(-1) ||
			ranks.some((r, i) => i > 0 && r < (ranks[i - 1] ?? 0))
		) {
			out.push(`${SESSION_DOM.persistentLinks}: children ${ranks.join(',')}`);
		}
		for (const span of nav.querySelectorAll(':scope > span')) {
			const link = span.firstElementChild;
			if (link?.tagName !== 'BUTTON' || !startsWith(link, 'consent-control-')) {
				out.push(
					`${SESSION_DOM.persistentLinks}: a right without its button first`
				);
			}
		}
	}
	return out;
};
