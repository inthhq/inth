/**
 * Playwright-side DOM snapshot.
 *
 * We run the normalizer inside the page so we don't need a Node-side DOM
 * (jsdom/happy-dom) just to parse captured HTML. The normalizer source
 * is passed directly to Playwright so it still runs in the browser context.
 *
 * `selector` may match more than one element — a story showing a dialog
 * behind an overlay has two surfaces, and a story with a trigger and the
 * dialog it opens has two more. Each match is canonicalized and the
 * results are joined in document order.
 */

import type { Page } from '@playwright/test';

export const captureDomSnapshot = function captureDomSnapshot(
	page: Page,
	selector: string,
	options: { includeRoot?: boolean } = {}
): Promise<string> {
	return page.locator(selector).evaluate((target, includeRoot) => {
		const SVELTE = /\bsvelte-[a-z0-9]+\b/gu;
		const S_SCOPED = /\bs-[a-z0-9]{6,}\b/gu;
		// oxlint-disable-next-line prefer-named-capture-group -- This code supports pre-ES2018 declaration targets.
		const CSS_MODULE = /^_([^_]+)_[^_]+_\d+$/u;
		// oxlint-disable-next-line prefer-named-capture-group -- This code supports pre-ES2018 declaration targets.
		const SVELTE_CSS_MODULE = /^inth-ui-(.+)-[A-Za-z0-9_-]{4,}$/u;
		const AUTO_ID = /^(?::r[0-9a-z]+:|radix-[a-z0-9-]+|ark-[a-z0-9-]+)$/u;
		// The branding link attributes the referral to the page's host,
		// which is whatever port a Storybook happens to be served on.
		const REFERRAL_HOST = /(?<prefix>[?&]ref=)[^&]*/u;
		// Per-run random opt-out confirmation references (UUID v4) and live
		// click-recorded timestamps vary across Storybooks without the
		// adapters differing.
		const OPT_OUT_UUID =
			/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
		const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u;
		// The receipt's slots in the standalone confirmation and in the
		// widget's opt-out block.
		const OPT_OUT_RECORDED_AT = new Set([
			'opt-out-confirmation-recorded-at',
			'consent-widget-opt-out-recorded-at',
		]);
		const OPT_OUT_REFERENCE = new Set([
			'opt-out-confirmation-reference',
			'consent-widget-opt-out-reference',
		]);
		// React writes its `useId` counter in base 32 (`0-9a-v`), so a word
		// such as `row` is never its token. A bare `r…` token must hold a
		// digit: `right` is all base-32 letters, and is a word.
		// Solid's client-side `createUniqueId` writes `cl-` and a count.
		const AUTO_ID_SUFFIX =
			/-(?:_r_[0-9a-v]+_|r(?=[a-v]*[0-9])[0-9a-v]+|c[0-9]+|cl-[0-9]+|v(?:-[0-9]+)+)$/u;
		// The same generated token, but in the middle of a composed id —
		// `inth-tabs-{id}-content-purposes`. React's `useId`, Svelte's
		// `$props.id()` and Vue's `useId()` will never agree on the token,
		// and the surrounding structure is the part worth comparing.
		const AUTO_ID_SEGMENT =
			/-(?:_r_[0-9a-v]+_|r(?=[a-v]*[0-9])[0-9a-v]+|c[0-9]+|cl-[0-9]+|v(?:-[0-9]+)+)-/gu;
		// Angular has no `useId`: @inth/angular counts ids per application and
		// appends the count to the part's `inth-` prefix, `inth-banner-3-category-
		// necessary` where React writes `inth-banner-_r_1_-category-necessary`.
		// Only the count is generated; the rest of the id still compares.
		// DevTools ids are not Angular's: their number is the DevTools' own
		// instance count, the same in every adapter, which the DevTools
		// comparison normalizes itself.
		const ANGULAR_ID =
			/^(?<prefix>inth-(?!dev-tools-)[a-z]+(?:-[a-z]+)*)-[0-9]+(?=-|$)/u;
		const angularPage = document.querySelector('[ng-version]') !== null;
		const STRIP = new Set([
			'data-reactroot',
			'data-reactid',
			'data-parity-surface',
			'data-svelte-h',
			'data-v-app',
			// Whether the pre-hydration script may hold a tap on a button
			// depends on whether the adapter replays it through its own
			// handlers, which each adapter adds on its own schedule. The
			// button the visitor sees is the same.
			'data-early-tap',
		]);

		const isProviderArtifact = function isProviderArtifact(
			element: Element
		): boolean {
			if (element.tagName === 'STYLE' && element.id === 'inth-theme') {
				return true;
			}
			// A stock surface's own stylesheet. React 19 hoists it into
			// <head>; React 18 and Solid render it in place, beside the
			// surface. Its rules reach the capture through the computed styles.
			// Any other attribute keeps the element compared.
			if (
				element.tagName === 'STYLE' &&
				element.getAttribute('data-inth-styles')?.startsWith('inth-') &&
				Array.from(element.attributes).every((attribute) =>
					['data-inth-styles', 'nonce'].includes(attribute.name)
				)
			) {
				return true;
			}
			// The empty parser marker a server-rendered banner ends with (React's
			// streamed IAB banner, Angular's banners) has no rendered or
			// accessible content. Keep visible markers, added attributes and
			// substantive content.
			const parent = element.parentElement;
			return (
				element.tagName === 'SPAN' &&
				element.attributes.length === 2 &&
				element.getAttribute('data-inth-stream-end') === '' &&
				element.hasAttribute('hidden') &&
				element.childNodes.length === 0 &&
				parent !== null &&
				['consent-banner-root', 'iab-consent-banner-root'].includes(
					parent.getAttribute('data-testid') ?? ''
				) &&
				parent.hasAttribute('data-inth-streamed') &&
				parent.lastElementChild === element
			);
		};

		const stripClasses = function stripClasses(value: string): string {
			const seen = new Set<string>();
			const out: string[] = [];
			for (const token of value
				.replace(SVELTE, '')
				.replace(S_SCOPED, '')
				.split(/\s+/u)) {
				if (!token || seen.has(token)) {
					continue;
				}
				const normalized =
					token.match(CSS_MODULE)?.[1] ??
					token.match(SVELTE_CSS_MODULE)?.[1] ??
					token;
				if (seen.has(normalized)) {
					continue;
				}
				seen.add(normalized);
				out.push(normalized);
			}
			out.sort();
			return out.join(' ');
		};

		const canonicalStyle = function canonicalStyle(
			style: CSSStyleDeclaration
		): string {
			return Array.from(style)
				.sort()
				.map((name) => {
					const value = style.getPropertyValue(name).trim();
					const priority = style.getPropertyPriority(name);
					return `${name}:${value}${priority ? ` !${priority}` : ''}`;
				})
				.join(';');
		};

		// An Astro page: one carrying the config its server render emits, as
		// a `<script data-inth-config>` or (in the Storybook, which strips the
		// script) the `window` global that script sets.
		const astroPage =
			'__inthAstroConfig' in window ||
			document.querySelector('script[data-inth-config]') !== null;
		// Astro's consent prompt prefixes its element ids with a fixed
		// `inth-banner`: the server and the browser render the same ids,
		// and a page has one prompt. React builds the same ids from `useId`
		// (`inth-banner-_r_1_-category-…`), which the generated-token rules below
		// already reduce to `__AUTO__`. On an Astro page the fixed prefix is
		// that token; the rest of the id stays compared.
		const ASTRO_PROMPT_ID = /^inth-banner(?=-)/u;

		const normAttr = function normAttr(
			element: Element,
			name: string,
			value: string
		): string {
			if (
				name === 'id' ||
				name === 'aria-labelledby' ||
				name === 'aria-describedby' ||
				name === 'aria-controls' ||
				name === 'for'
			) {
				// An icon's `<title>` id: React's is fixed, Angular's is counted
				// so two icons on a page never share one.
				const svgTitle = (node: Element | null): boolean =>
					node?.tagName.toLowerCase() === 'title' &&
					node.parentElement?.tagName.toLowerCase() === 'svg';
				if (
					(name === 'id' && svgTitle(element)) ||
					(name === 'aria-labelledby' &&
						svgTitle(document.getElementById(value)) &&
						document.getElementById(value)?.parentElement === element)
				) {
					return '__SVG_TITLE__';
				}
				const references = value.split(/\s+/u).map((id) => {
					const referenceTarget =
						name === 'id' ? element : document.getElementById(id);
					const testId = referenceTarget?.getAttribute('data-testid');
					return testId ? `__ID_${testId}` : id;
				});
				if (references.join(' ') !== value) {
					return references.join(' ');
				}
				if (AUTO_ID.test(value)) {
					return '__AUTO__';
				}
				// Each adapter's own id scheme, only on its own page.
				const normalizeId = (id: string): string => {
					if (angularPage) {
						return id.replace(ANGULAR_ID, '$<prefix>-__AUTO__');
					}
					if (astroPage) {
						return id.replace(ASTRO_PROMPT_ID, 'inth-banner-__AUTO__');
					}
					return id;
				};
				const ids =
					angularPage || astroPage
						? value.split(/\s+/u).map(normalizeId).join(' ')
						: value;
				return ids
					.replace(AUTO_ID_SEGMENT, '-__AUTO__-')
					.replace(AUTO_ID_SUFFIX, '-__AUTO__');
			}
			if (name === 'href') {
				return value.replace(REFERRAL_HOST, '$<prefix>__HOST__');
			}
			if (name === 'class') {
				return stripClasses(value);
			}
			if (name === 'style' && 'style' in element) {
				return canonicalStyle(
					(element as Element & { style: CSSStyleDeclaration }).style
				);
			}
			return value;
		};

		const isDialogMetadata = (attribute: Attr): boolean => {
			switch (attribute.name) {
				case 'role':
				case 'dir':
				case 'open':
					return true;
				case 'data-slot':
					return attribute.value === 'dialog-content';
				case 'data-state':
					return ['open', 'closed'].includes(attribute.value);
				case 'data-mode':
					return attribute.value === 'dialog';
				case 'id':
					return attribute.value.startsWith('inth-dialog-content-');
				default:
					return false;
			}
		};
		const dialogChildren = (element: Element): ChildNode[] => {
			let childNodes = Array.from(element.childNodes);
			const container = element.firstElementChild;
			if (
				container &&
				element.children.length === 1 &&
				Array.from(element.childNodes).every(
					(node) =>
						node === container ||
						node.nodeType === 8 ||
						(node.nodeType === 3 && !node.textContent?.trim())
				) &&
				container.tagName === 'DIV' &&
				container.attributes.length === 1 &&
				container.hasAttribute('class') &&
				stripClasses(container.className)
					.split(' ')
					.every((name) => ['container', 'contentVisible'].includes(name)) &&
				stripClasses(container.className).split(' ').includes('container')
			) {
				childNodes = Array.from(container.childNodes);
			}
			return childNodes;
		};

		const isBrandingAnchor = (element: Element): boolean => {
			if (element.getAttribute('data-testid')?.endsWith('-branding')) {
				return true;
			}
			if (element.tagName !== 'A') {
				return false;
			}
			const href = element.getAttribute('href') ?? '';
			return (
				href.startsWith('https://inth.com') ||
				href.startsWith('https://c15t.com')
			);
		};
		const effectiveDirection = (element: Element): boolean => {
			const id = element.getAttribute('data-testid') ?? '';
			return (
				['consent-banner-root', 'consent-widget-root'].includes(id) ||
				isBrandingAnchor(element)
			);
		};
		const isSurfaceMetadata = (element: Element, attribute: Attr): boolean => {
			const id = element.getAttribute('data-testid') ?? '';
			if (
				id === 'iab-consent-banner-root' &&
				attribute.name === 'data-inth-streamed' &&
				attribute.value === ''
			) {
				return true;
			}
			if (
				id === 'consent-dialog-card' &&
				attribute.name === 'tabindex' &&
				attribute.value === '-1' &&
				element.closest('[data-testid="consent-dialog-root"]')
			) {
				return true;
			}
			if (attribute.name === 'dir' && effectiveDirection(element)) {
				return true;
			}
			if (attribute.name === 'data-context') {
				return ['banner', 'dialog'].some(
					(context) =>
						id.startsWith(`consent-${context}-`) && attribute.value === context
				);
			}
			if (id === 'consent-dialog-overlay') {
				return (
					(attribute.name === 'data-slot' &&
						attribute.value === 'dialog-backdrop') ||
					(attribute.name === 'data-state' && attribute.value === 'open')
				);
			}
			return false;
		};
		const switchClass = (element: Element, classes: string): string => {
			const control = element.closest('[role="switch"]');
			if (!control) {
				return classes;
			}
			const small =
				control.getAttribute('data-size') === 'small' ||
				stripClasses(control.className).split(' ').includes('root-small');
			const disabled = control.hasAttribute('disabled');
			return classes
				.split(' ')
				.filter(
					(name) =>
						!(
							small &&
							['root-small', 'track-small', 'thumb-small'].includes(name)
						) &&
						!(disabled && ['track-disabled', 'thumb-disabled'].includes(name))
				)
				.join(' ');
		};
		const surfaceClass = (element: Element, classes: string): string => {
			const id = element.getAttribute('data-testid');
			const ignored = (
				{
					'consent-banner-root': 'bannerVisible',
					'consent-dialog-overlay': 'overlayVisible',
				} as Record<string, string>
			)[id ?? ''];
			return switchClass(
				element,
				classes
					.split(' ')
					.filter((name) => name !== ignored)
					.join(' ')
			);
		};
		const comparisonChildren = (
			element: Element,
			dialog: boolean
		): ChildNode[] => {
			if (dialog) {
				return dialogChildren(element);
			}
			return Array.from(element.childNodes);
		};
		// Angular writes the attribute a component or directive is selected
		// by into the page: `<button inth-consent-button>` (a component, so
		// dash-case) renders `inth-consent-button=""`, and
		// `<div inthCollapsible>` (a directive, camelCase) renders
		// `inthcollapsible=""`. The marker carries no state. Every
		// @inth/angular attribute selector starts with `inth`, and no other
		// adapter renders an attribute named that way (theirs are
		// `data-inth-*`), so the rule applies only on an Angular page and only
		// to empty values.
		const angularSelectorMarker = (attribute: Attr): boolean =>
			angularPage &&
			attribute.value === '' &&
			/^inth[a-z0-9-]*$/u.test(attribute.name);

		// Astro's components are server-rendered markup with no framework
		// JavaScript of their own: each control carries the hooks the page's
		// one client boot reads (`data-inth-action`, `data-inth-dialog` and
		// `data-inth-right-control` for what a click does, `data-inth-session` to locate the server-rendered
		// session banner and persistent-links nav, `data-inth-visible` for the
		// banner's state, and the `<PrivacyChoicesLink>` label and icon hooks).
		// Other adapters keep the same facts in component state. The rule
		// applies only on an Astro page, and only to these names, which no
		// other adapter renders. `data-inth-surface` is not one: every adapter
		// marks its surfaces with it. The controls' roles, names, behaviour
		// and every other attribute stay compared.
		const ASTRO_BOOT_HOOKS = new Set([
			'data-inth-action',
			'data-inth-choicemark-class',
			'data-inth-default-label',
			'data-inth-dialog',
			'data-inth-icon',
			'data-inth-icon-class',
			'data-inth-notice-at-collection-link',
			'data-inth-notice-href',
			'data-inth-privacy-choices-link',
			'data-inth-privacy-choices-notice',
			'data-inth-privacy-choices-signal',
			'data-inth-right-control',
			'data-inth-session',
			'data-inth-visible',
		]);
		const astroBootHook = (attribute: Attr): boolean =>
			astroPage && ASTRO_BOOT_HOOKS.has(attribute.name);

		const hiddenSvgMetadata = (element: Element, attribute: Attr): boolean =>
			element.tagName.toLowerCase() === 'svg' &&
			Boolean(element.closest('[aria-hidden="true"]')) &&
			attribute.name === 'aria-labelledby';

		// A modal surface makes the page around it inert by setting `inert` on
		// each sibling along its path to <body> (attach-page-block.ts). Above a
		// captured root, that path runs through each adapter's own wrappers,
		// which this snapshot already treats as framework-specific: React's
		// announcement region is a sibling on the dialog's path and carries
		// the attribute itself, Angular's sits inside the
		// `<inth-consent-banner>` host, which gets it instead, and Astro's
		// portalled roots inherit it from a wrapper. So a tagged root records
		// whether it is inert at all, on every page, and the baseline and each
		// adapter compare the same fact. Inside a root, `inert` stays as
		// written.
		const taggedRoot = (element: Element): boolean =>
			element.hasAttribute('data-testid') &&
			!element.parentElement?.closest('[data-testid]');
		const rootInert = (element: Element): boolean =>
			taggedRoot(element) && element.closest('[inert]') !== null;

		const needsSwitchSize = (element: Element): boolean =>
			element.getAttribute('role') === 'switch' &&
			!element.hasAttribute('data-size') &&
			stripClasses(element.className).split(' ').includes('root-small');

		const triggerClasses = (element: Element, value: string): string => {
			if (element.getAttribute('data-testid') !== 'consent-dialog-trigger') {
				return value;
			}
			return value
				.split(' ')
				.filter(
					(name) =>
						![
							'sm',
							'md',
							'lg',
							'topLeft',
							'topRight',
							'bottomLeft',
							'bottomRight',
						].includes(name)
				)
				.join(' ');
		};
		const triggerStyle = (element: Element, value: string): string => {
			if (element.getAttribute('data-testid') !== 'consent-dialog-trigger') {
				return value;
			}
			return value
				.split(';')
				.filter(
					(declaration) =>
						declaration !== 'transform:none' &&
						!/^(?:left|top|position|z-index):/u.test(declaration)
				)
				.join(';');
		};
		const triggerEvidence = (element: Element): string[] => {
			if (element.getAttribute('data-testid') !== 'consent-dialog-trigger') {
				return [];
			}
			const bounds = element.getBoundingClientRect();
			const size =
				element.getAttribute('data-size') ??
				stripClasses(element.className)
					.split(' ')
					.find((name) => ['sm', 'md', 'lg'].includes(name));
			return [
				`data-parity-trigger-bounds="${bounds.x},${bounds.y},${bounds.width},${bounds.height}"`,
				...(size ? [`data-size="${size}"`] : []),
			];
		};

		const ignoreAttribute = (
			element: Element,
			tag: string,
			attribute: Attr
		): boolean =>
			STRIP.has(attribute.name) ||
			// A banner that skips its entrance animation. Styles are compared
			// once the entrance has ended. A late entry, which every adapter
			// marks, is still compared.
			(attribute.name === 'data-entry' && attribute.value === 'immediate') ||
			angularSelectorMarker(attribute) ||
			astroBootHook(attribute) ||
			(attribute.name === 'inert' && taggedRoot(element)) ||
			// The flag that pairs with the end marker above. It changes
			// nothing once the marker is in the DOM.
			(attribute.name === 'data-inth-streamed' &&
				attribute.value === '' &&
				element.getAttribute('data-testid') === 'consent-banner-root') ||
			(attribute.name === 'value' &&
				['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName)) ||
			(element.getAttribute('data-testid') === 'consent-dialog-trigger' &&
				attribute.name === 'data-size') ||
			isSurfaceMetadata(element, attribute) ||
			hiddenSvgMetadata(element, attribute) ||
			(tag === 'svg' &&
				[
					'xmlns',
					'width',
					'height',
					...(element.closest('[aria-hidden="true"]') ? ['aria-hidden'] : []),
				].includes(attribute.name));

		const normalizeOptOutDatetime = (
			element: Element,
			name: string,
			value: string
		): string =>
			name === 'datetime' &&
			OPT_OUT_RECORDED_AT.has(element.getAttribute('data-testid') ?? '') &&
			ISO_TIMESTAMP.test(value)
				? '__OPT_OUT_AT__'
				: value;

		const captureAttributes = (
			element: Element,
			originalTag: string,
			tag: string,
			heading: boolean,
			dialog: boolean
		): string[] => {
			const attrs: string[] = heading
				? [`role="heading"`, `aria-level="${originalTag.slice(1)}"`]
				: [];
			if (['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName)) {
				attrs.push(`value="${(element as HTMLInputElement).value}"`);
			}
			// SVG intrinsic size and CSS size are equivalent only when their rendered
			// bounds agree. Keep path/viewBox/stroke and every other attribute intact.
			if (dialog) {
				attrs.push(
					'role="dialog"',
					`dir="${getComputedStyle(element).direction}"`
				);
			}
			if (tag === 'svg') {
				const bounds = element.getBoundingClientRect();
				if (element.closest('[aria-hidden="true"]')) {
					attrs.push('aria-hidden="true"');
				}
				attrs.push(
					`data-parity-width="${bounds.width}"`,
					`data-parity-height="${bounds.height}"`,
					`data-parity-x="${bounds.x}"`,
					`data-parity-y="${bounds.y}"`
				);
			}
			if (effectiveDirection(element)) {
				attrs.push(`dir="${getComputedStyle(element).direction}"`);
			}
			if (needsSwitchSize(element)) {
				attrs.push('data-size="small"');
			}
			if (rootInert(element)) {
				attrs.push('inert=""');
			}
			attrs.push(...triggerEvidence(element));
			if (element instanceof SVGElement) {
				const paint = getComputedStyle(element);
				attrs.push(
					`data-parity-paint="${paint.color};${paint.fill};${paint.stroke};${paint.strokeWidth};${paint.opacity};${paint.transform}"`
				);
			}
			for (const attribute of Array.from(element.attributes)) {
				if (ignoreAttribute(element, tag, attribute)) {
					continue;
				}
				// Native dialog and framework Content/Positioner split have distinct
				// plumbing. Actual modal/name/description/focus/visibility and shell/card
				// geometry are independently compared by dialog-evidence. Unknown
				// attributes/classes and substantive wrappers remain in this snapshot.
				if (dialog && isDialogMetadata(attribute)) {
					continue;
				}
				let value = normalizeOptOutDatetime(
					element,
					attribute.name,
					normAttr(element, attribute.name, attribute.value)
				);
				if (attribute.name === 'class') {
					value = triggerClasses(element, surfaceClass(element, value));
				}
				if (dialog && attribute.name === 'class') {
					value = [
						'root',
						...value
							.split(' ')
							.filter(
								(name) =>
									![
										'root',
										'container',
										'dialogVisible',
										'contentVisible',
									].includes(name)
							),
					]
						.sort()
						.join(' ');
				}
				if (attribute.name === 'style') {
					value = triggerStyle(element, value);
				}
				if (['class', 'style'].includes(attribute.name) && value === '') {
					continue;
				}
				attrs.push(`${attribute.name}="${value}"`);
			}
			attrs.sort();
			return attrs;
		};

		const canonicalize = function canonicalize(element: Element): string {
			const originalTag = element.tagName.toLowerCase();
			const testId = element.getAttribute('data-testid');
			const dialog =
				testId === 'consent-dialog-root' &&
				(originalTag === 'dialog' || element.getAttribute('role') === 'dialog');
			const heading =
				/^h[1-6]$/u.test(originalTag) && !element.hasAttribute('role');
			const tag = heading || dialog ? 'div' : originalTag;
			const attrs = captureAttributes(
				element,
				originalTag,
				tag,
				heading,
				dialog
			);
			const open = `<${tag}${attrs.length ? ` ${attrs.join(' ')}` : ''}>`;
			const children: string[] = [];
			let pendingText = '';
			const flushText = () => {
				let text = pendingText.replace(/\s+/gu, ' ').trim();
				if (OPT_OUT_REFERENCE.has(testId ?? '') && OPT_OUT_UUID.test(text)) {
					text = '__OPT_OUT_REF__';
				} else if (
					OPT_OUT_RECORDED_AT.has(testId ?? '') &&
					element.hasAttribute('datetime') &&
					ISO_TIMESTAMP.test(element.getAttribute('datetime') ?? '')
				) {
					text = '__OPT_OUT_AT__';
				}
				if (text) {
					children.push(text);
				}
				pendingText = '';
			};
			const childNodes = comparisonChildren(element, dialog);
			for (const node of childNodes) {
				if (node.nodeType === 1) {
					if (
						isProviderArtifact(node as Element) ||
						(element.tagName.toLowerCase() === 'svg' &&
							Boolean(element.closest('[aria-hidden="true"]')) &&
							(node as Element).tagName.toLowerCase() === 'title')
					) {
						continue;
					}
					flushText();
					children.push(canonicalize(node as Element));
					continue;
				}
				if (node.nodeType === 3) {
					pendingText += node.textContent || '';
				}
			}
			flushText();
			return `${open}${children.join('')}</${tag}>`;
		};

		if (includeRoot) {
			return canonicalize(target);
		}

		// Portal location is framework-specific; compare every tagged UI root,
		// including its complete descendant tree, in stable root order.
		const roots = Array.from(target.querySelectorAll('[data-testid]'))
			.filter((element) => !element.parentElement?.closest('[data-testid]'))
			.sort((left, right) =>
				(left.getAttribute('data-testid') ?? '').localeCompare(
					right.getAttribute('data-testid') ?? ''
				)
			);
		return roots.map(canonicalize).join('');
	}, options.includeRoot ?? false);
};
