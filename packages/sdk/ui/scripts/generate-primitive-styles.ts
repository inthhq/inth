/**
 * Generates the primitive-variant CSS Modules (`src/styles/primitives/button.module.css`
 * and `src/styles/primitives/switch.module.css`) from their canonical sources in
 * `src/styles/components/`.
 *
 * Why these two files exist separately from `components/`:
 * - `components/*.module.css` use `:not(:global(.headless))` and `data-*`
 *   attributes (`[data-variant][data-mode]`, `[data-size]`, `[data-disabled]`)
 *   and ship in `styles.css` / first-paint sheets.
 * - `primitives/*.module.css` expose class-based modifiers (`.button-primary-filled`,
 *   `.button-small`, `.root-small`, `.track-disabled`, `.thumb-disabled`) for
 *   `buttonVariants()` and `switchVariants()` and ship only in `styles/primitives.css`
 *   so first-paint bundles never pay for unused primitive-only selectors.
 *
 * Generating them from the canonical component stylesheets guarantees a single
 * source of truth for tokens, dark-mode scoping, focus rings, forced-colors,
 * touch hover resets, and reduced-motion rules with zero drift.
 *
 * Usage:
 * - `bun scripts/generate-primitive-styles.ts`          — write generated files
 * - `bun scripts/generate-primitive-styles.ts --check`  — fail if out of sync
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse, rule as createRule } from 'postcss';
import type { AtRule, Container, Declaration, Rule } from 'postcss';

const PACKAGE_DIR = join(import.meta.dirname, '..');
const COMPONENTS_DIR = join(PACKAGE_DIR, 'src', 'styles', 'components');
const PRIMITIVES_DIR = join(PACKAGE_DIR, 'src', 'styles', 'primitives');

const BUTTON_MODES = ['filled', 'stroke', 'lighter', 'ghost'] as const;

const HEADER = (source: string) =>
	`/* Generated from ../components/${source} — do not edit directly. Run \`bun scripts/generate-primitive-styles.ts\`. */\n\n`;

const normalizeSelector = (selector: string): string =>
	selector
		.replace(/\s+/gu, ' ')
		.replace(/\(\s+/gu, '(')
		.replace(/\s+\)/gu, ')')
		.trim();

const stripHeadless = (selector: string): string =>
	selector.replaceAll(':not(:global(.headless))', '');

const dedupe = (items: readonly string[]): string[] => [...new Set(items)];

const inAtRule = (rule: Rule, name: string, pattern: RegExp): boolean => {
	for (
		let parent = rule.parent as Container | undefined;
		parent && parent.type !== 'root';
		parent = parent.parent as Container | undefined
	) {
		if (
			parent.type === 'atrule' &&
			(parent as AtRule).name === name &&
			pattern.test((parent as AtRule).params)
		) {
			return true;
		}
	}
	return false;
};

const mapButtonSelector = function mapButtonSelector(sel: string): string[] {
	if (sel.includes("[data-variant='secondary']")) {
		return [];
	}
	const allVariantsFocus =
		/^\.button\[data-variant\]\[data-mode\](?<rest>.*)$/u.exec(sel);
	if (allVariantsFocus) {
		const rest = allVariantsFocus.groups?.rest ?? '';
		return BUTTON_MODES.map((mode) => `.button-primary-${mode}${rest}`);
	}
	const neutralFocus =
		/^\.button\[data-variant='neutral'\]\[data-mode\](?<rest>.*)$/u.exec(sel);
	if (neutralFocus) {
		const rest = neutralFocus.groups?.rest ?? '';
		return BUTTON_MODES.map((mode) => `.button-neutral-${mode}${rest}`);
	}
	const variantMode =
		/^\.button\[data-variant='(?<variant>primary|neutral)'\]\[data-mode='(?<mode>filled|stroke|lighter|ghost)'\](?<rest>.*)$/u.exec(
			sel
		);
	if (variantMode?.groups) {
		return [
			`.button-${variantMode.groups.variant}-${variantMode.groups.mode}${variantMode.groups.rest ?? ''}`,
		];
	}
	const size =
		/^\.button\[data-size='(?<size>small|xsmall|xxsmall)'\](?<rest>.*)$/u.exec(
			sel
		);
	if (size?.groups) {
		return [`.button-${size.groups.size}${size.groups.rest ?? ''}`];
	}
	if (sel === '.buttonIcon') {
		return ['.button-icon'];
	}
	return [sel];
};

const insertMediumButtonRule = function insertMediumButtonRule(
	beforeRule: Rule,
	padding: string
): void {
	const mediumRule = createRule({
		nodes: [
			{ prop: 'padding', value: padding },
			{ prop: 'font-size', value: 'var(--_btn-font-size)' },
			{ prop: 'line-height', value: 'var(--_btn-line-height)' },
		],
		raws: { before: '\n\n\t', between: ' ', semicolon: true },
		selector: '.button-medium',
	});
	for (const node of mediumRule.nodes) {
		node.raws.before = '\n\t\t';
	}
	mediumRule.raws.after = '\n\t';
	beforeRule.parent?.insertBefore(beforeRule, mediumRule);
};

/** Derive `primitives/button.module.css` from `components/button.module.css`. */
export const transformButtonCss = function transformButtonCss(
	source: string
): string {
	const root = parse(source);
	let defaultPadding: string | undefined;

	root.walkRules((rule) => {
		const nextSelectors = dedupe(
			rule.selectors
				.map((s) => stripHeadless(normalizeSelector(s)))
				.flatMap(mapButtonSelector)
		);
		if (nextSelectors.length === 0) {
			rule.remove();
			return;
		}
		rule.selectors = nextSelectors;

		// Move default medium padding from `.button` to `.button-medium` so
		// primitive size classes (`button-small`, etc.) cleanly own padding.
		if (nextSelectors.length === 1 && nextSelectors[0] === '.button') {
			rule.walkDecls((decl: Declaration) => {
				if (decl.prop === 'padding') {
					defaultPadding = decl.value;
					decl.remove();
				}
			});
		}

		if (
			defaultPadding &&
			nextSelectors.length === 1 &&
			nextSelectors[0] === '.button-small'
		) {
			insertMediumButtonRule(rule, defaultPadding);
			defaultPadding = undefined;
		}

		// Ensure the neutral catch-all focus rule carries the transparent
		// forced-colors outline on its own declaration block as well.
		if (
			nextSelectors.includes('.button-neutral-filled:focus-visible') &&
			nextSelectors.includes('.button-neutral-stroke:focus-visible') &&
			!rule.nodes.some(
				(node) => node.type === 'decl' && node.prop === 'outline'
			)
		) {
			rule.prepend(
				{
					prop: 'outline',
					raws: { before: '\n\t\t' },
					value: '2px solid transparent',
				},
				{ prop: 'outline-offset', raws: { before: '\n\t\t' }, value: '2px' }
			);
		}
	});

	return `${HEADER('button.module.css')}${root.toString().trim()}\n`;
};

const SWITCH_SELECTOR_REWRITES: readonly [RegExp, string][] = [
	[/^\.root\[data-size='small'\]$/u, '.root-small'],
	[/^\.rootSmall$/u, '.root-small'],
	[/^\.root\[data-size='small'\] \.track$/u, '.track-small'],
	[/^\.trackSmall$/u, '.track-small'],
	[/^\.root\[data-size='small'\] \.thumb$/u, '.thumb-small'],
	[/^\.thumbSmall$/u, '.thumb-small'],
	[
		/^(?<prefix>.*)\.root\[data-state='checked'\]\[data-disabled\] \.track$/u,
		"$<prefix>.root[data-state='checked'] .track-disabled",
	],
	[
		/^(?<prefix>.*)\.root\[data-disabled\] \.track$/u,
		'$<prefix>.track-disabled',
	],
	[
		/^(?<prefix>.*)\.root\[data-disabled\] \.thumb::after$/u,
		'$<prefix>.thumb-disabled::after',
	],
	[
		/^(?<prefix>.*)\.root(?<dir>:dir\(rtl\))?\[data-state='checked'\]\[data-disabled\] \.thumb$/u,
		"$<prefix>.root$<dir>[data-state='checked'] .thumb-disabled",
	],
	[/^(?<prefix>.*)\.root \.track(?<rest>.*)$/u, '$<prefix>.track$<rest>'],
	[/^(?<prefix>.*)\.root \.thumb(?<rest>.*)$/u, '$<prefix>.thumb$<rest>'],
];

const mapSwitchSelector = function mapSwitchSelector(sel: string): string {
	for (const [pattern, replacement] of SWITCH_SELECTOR_REWRITES) {
		if (pattern.test(sel)) {
			return sel.replace(pattern, replacement);
		}
	}
	return sel;
};

/** Derive `primitives/switch.module.css` from `components/switch.module.css`. */
export const transformSwitchCss = function transformSwitchCss(
	source: string
): string {
	const root = parse(source);

	root.walkRules((rule) => {
		const forcedColors = inAtRule(rule, 'media', /forced-colors:\s*active/u);
		const rawSelectors = rule.selectors.map((s) =>
			stripHeadless(normalizeSelector(s))
		);
		rule.selectors = dedupe(
			forcedColors ? rawSelectors : rawSelectors.map(mapSwitchSelector)
		);
	});

	return `${HEADER('switch.module.css')}${root.toString().trim()}\n`;
};

export const GENERATED_PRIMITIVE_STYLES = [
	{ name: 'button', transform: transformButtonCss },
	{ name: 'switch', transform: transformSwitchCss },
] as const;

export const generatePrimitiveStyles = function generatePrimitiveStyles(
	checkOnly = false
): string[] {
	const drifted: string[] = [];
	for (const { name, transform } of GENERATED_PRIMITIVE_STYLES) {
		const sourcePath = join(COMPONENTS_DIR, `${name}.module.css`);
		const targetPath = join(PRIMITIVES_DIR, `${name}.module.css`);
		const expected = transform(readFileSync(sourcePath, 'utf8'));
		if (checkOnly) {
			const actual = readFileSync(targetPath, 'utf8');
			if (actual !== expected) {
				drifted.push(`src/styles/primitives/${name}.module.css`);
			}
		} else {
			writeFileSync(targetPath, expected);
		}
	}
	return drifted;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const checkOnly = process.argv.includes('--check');
	const drifted = generatePrimitiveStyles(checkOnly);
	if (checkOnly && drifted.length > 0) {
		console.error(
			`generate-primitive-styles: out of sync with components/: ${drifted.join(', ')}. Run \`bun scripts/generate-primitive-styles.ts\`.`
		);
		process.exit(1);
	}
}
