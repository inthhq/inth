/**
 * The DOM every stock contract-2 renderer (impl/sdk.md §4.2) produces, so
 * the browser, React, Vue, Svelte, Angular and Astro surfaces stay
 * interchangeable for tests, the render check and customer CSS. React's
 * markup is the reference. `sessionDomViolations` checks a rendered tree.
 *
 * Per control kind:
 *
 * | Kind | Where | Element | Test id | Attributes |
 * | --- | --- | --- | --- | --- |
 * | `links:settings` | required links | `button` | `consent-control-links:settings` | `data-inth-control`, `data-inth-carrier="settingsLink"` |
 * | `right-link` (persistent) | required links | `span` > `button` [+ `output`] | `consent-control-<id>`, `consent-control-status-<id>` | `data-inth-control` |
 * | `notice-at-collection-link` | required links | `a[href]` | `consent-control-notice-at-collection` | `data-inth-carrier="noticeAtCollection"` |
 * | `signal-status` | required links | `output` | `consent-control-signal-status` | `data-inth-control` |
 * | `right-link` | banner or settings links | `span` > `button` [+ `output`] [+ lift `button`] | `consent-banner-right-link-<id>`, `consent-control-status-<id>`, `consent-control-lift-<right>` | `data-inth-control` |
 * | `objection-switch` (first layer) | banner links | `button[role=switch]` | `consent-banner-objection-<id>` | `aria-checked`, `aria-label`, `data-inth-carrier="objection:<id>"` |
 * | `close` | banner, top inline-end corner | `button` > `svg[aria-hidden]`, no text | `consent-banner-close` | `aria-label` (the pack's `control.close`), `data-inth-control` |
 * | switch rows | settings | `div` > … `button[role=switch]` [+ `div` nested] | `consent-widget-accordion-item-<id>`, `consent-widget-switch-<id>`, `consent-widget-nested-<id>` | `aria-checked`, `aria-label`, `data-inth-control` |
 * | two-step lift | settings links, last | `output[role=alert]` > `time`, `button`×2 | `consent-widget-confirm-lift`, `-yes`, `-cancel` | `data-deadline` |
 *
 * The envelope carries a `close` control only when the site's
 * presentation asks for one; by default a notice ends with its
 * acknowledgement and a choice with its decision buttons. When it does,
 * the banner draws it as an icon-only × in its top inline-end corner
 * (`consent-banner-close`, the banner root carrying `data-close="true"`),
 * never as a text link among the banner's links. A host that wants its
 * own Close draws it with the headless parts, outside the stock surfaces.
 *
 * Order: the required links region lists the settings link, the rights, the
 * notice at collection, then the signal line. A surface's links group
 * (`consent-banner-links`, `consent-dialog-links`) lists rights, objection
 * switches, then the lift confirmation.
 */

export const SESSION_DOM = {
	bannerLinks: 'consent-banner-links',
	close: 'consent-banner-close',
	confirmLift: 'consent-widget-confirm-lift',
	confirmLiftCancel: 'consent-widget-confirm-lift-cancel',
	confirmLiftYes: 'consent-widget-confirm-lift-yes',
	dialogLinks: 'consent-dialog-links',
	lift: (right: string) => `consent-control-lift-${right}`,
	nested: (id: string) => `consent-widget-nested-${id}`,
	objection: (id: string) => `consent-banner-objection-${id}`,
	persistentLink: (id: string) => `consent-control-${id}`,
	persistentLinks: 'consent-persistent-links',
	rightLink: (id: string) => `consent-banner-right-link-${id}`,
	row: (id: string) => `consent-widget-accordion-item-${id}`,
	signalStatus: 'consent-control-signal-status',
	status: (id: string) => `consent-control-status-${id}`,
	switch: (id: string) => `consent-widget-switch-${id}`,
} as const;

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
			!el.getAttribute('aria-label')
		) {
			out.push(`${what}: not a labelled button[role=switch] with aria-checked`);
		}
	};
	for (const el of all('[data-testid^="consent-banner-objection-"]')) {
		isSwitch(el, testIdOf(el));
		const id = testIdOf(el).slice('consent-banner-objection-'.length);
		if (el.getAttribute('data-inth-carrier') !== `objection:${id}`) {
			out.push(`${testIdOf(el)}: carries no objection:${id}`);
		}
	}
	for (const el of all('[data-testid^="consent-widget-switch-"]')) {
		isSwitch(el, testIdOf(el));
		if (!el.closest('[data-testid^="consent-widget-accordion-item-"]')) {
			out.push(`${testIdOf(el)}: outside its row`);
		}
	}
	for (const el of all('[data-testid^="consent-control-status-"]')) {
		if (el.tagName !== 'OUTPUT') {
			out.push(`${testIdOf(el)}: not an output`);
		}
	}
	for (const el of all(`[data-testid="${SESSION_DOM.confirmLift}"]`)) {
		if (
			el.tagName !== 'OUTPUT' ||
			el.getAttribute('role') !== 'alert' ||
			!el.hasAttribute('data-deadline')
		) {
			out.push(
				`${SESSION_DOM.confirmLift}: not an output[role=alert] with data-deadline`
			);
		}
		if (
			el.parentElement?.getAttribute('data-testid') !== SESSION_DOM.dialogLinks
		) {
			out.push(`${SESSION_DOM.confirmLift}: not in ${SESSION_DOM.dialogLinks}`);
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
			!parent.closest(
				`[data-testid="consent-banner-footer"],[data-testid="${SESSION_DOM.bannerLinks}"]`
			);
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
	for (const box of all(
		`[data-testid="${SESSION_DOM.bannerLinks}"],[data-testid="${SESSION_DOM.dialogLinks}"]`
	)) {
		const rank = (child: Element) => {
			if (child.tagName === 'SPAN') {
				return startsWith(
					child.firstElementChild ?? child,
					'consent-banner-right-link-'
				)
					? 0
					: -1;
			}
			if (startsWith(child, 'consent-banner-objection-')) {
				return 1;
			}
			return testIdOf(child) === SESSION_DOM.confirmLift ? 2 : -1;
		};
		const ranks = [...box.children].map(rank);
		if (
			ranks.includes(-1) ||
			ranks.some((r, i) => i > 0 && r < (ranks[i - 1] ?? 0))
		) {
			out.push(`${testIdOf(box)}: children ${ranks.join(',')}`);
		}
	}
	return out;
};
