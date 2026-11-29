/**
 * Live code generator for the Playground's "Show code" panel.
 * Builds copy-pasteable React + companion theme/CSS/policy files reflecting
 * every active Playground control: design, delivery mode, IAB TCF, layout,
 * blocking, close button, language, ConsentGate, and OptOutConfirmation.
 */
import { blocksPage, DEFAULT_LAYOUT, presentationOf } from '../layout';
import type { Layout } from '../layout';
import type { LanguageCode } from '../model/languages';
import type { Delivery } from '../scenarios';
import { designById } from './registry';
import type { CodeSource, DesignId } from './registry';

export interface LiveCodeInput {
	design: DesignId;
	delivery: Delivery;
	placeTerritory: string;
	layout: Layout;
	iab: boolean;
	language: LanguageCode;
	keys: readonly string[];
}

const US_OPTOUT_TERRITORIES = new Set(['US-CA', 'US-OR', 'US-CT']);

const THEME_VAR_NAME: Partial<Record<DesignId, string>> = {
	aurora: 'auroraTheme',
	brutalist: 'brutalistTheme',
	editorial: 'editorialTheme',
	glass: 'glassTheme',
	minimal: 'minimalTheme',
	terminal: 'terminalTheme',
};

const THEME_FILE_CODE: Partial<Record<DesignId, string>> = {
	aurora: `import { defineTheme } from '@inth/react';

export const auroraTheme = defineTheme({
  colors: {
    border: '#e9e5f8',
    primary: '#7c3aed',
    primaryHover: '#6d28d9',
    surface: '#ffffff',
    surfaceHover: '#f8f7ff',
    text: '#1e1b2e',
    textMuted: '#6f6a85',
    textOnPrimary: '#ffffff',
  },
  consentActions: {
    default: { mode: 'lighter', variant: 'neutral' },
    primary: { mode: 'filled', variant: 'primary' },
  },
  dark: {
    border: '#2e2749',
    primary: '#a78bfa',
    surface: '#13101f',
    text: '#ece9f8',
    textMuted: '#9d95bd',
    textOnPrimary: '#13101f',
  },
  motion: { easingOut: 'cubic-bezier(0.34, 1.4, 0.64, 1)' },
  radius: { full: '9999px', lg: '1.125rem', md: '0.75rem', sm: '0.5rem' },
  shadows: { lg: '0 16px 48px rgba(124, 58, 237, 0.18)' },
  slots: {
    buttonPrimary: {
      className: 'transition hover:brightness-110',
      style: {
        background: 'linear-gradient(135deg, #8b5cf6 0%, #6366f1 55%, #ec4899 130%)',
        border: 'none',
        boxShadow: '0 4px 16px rgba(124, 58, 237, 0.35)',
      },
    },
  },
});`,
	brutalist: `import { defineTheme } from '@inth/react';

const hardEdge = {
  border: '2px solid var(--inth-border)',
  boxShadow: '4px 4px 0 var(--inth-border)',
};

export const brutalistTheme = defineTheme({
  colors: {
    border: '#0a0a0a',
    primary: '#1d4ed8',
    primaryHover: '#1e40af',
    surface: '#fffdf5',
    surfaceHover: '#fef9c3',
    text: '#0a0a0a',
    textMuted: '#404040',
    textOnPrimary: '#ffffff',
  },
  consentActions: {
    default: { mode: 'stroke', variant: 'neutral' },
    primary: { mode: 'filled', variant: 'primary' },
  },
  dark: {
    border: '#fafafa',
    primary: '#facc15',
    primaryHover: '#eab308',
    surface: '#0a0a0a',
    surfaceHover: '#171717',
    text: '#fafafa',
    textMuted: '#d4d4d4',
    textOnPrimary: '#0a0a0a',
  },
  radius: { full: '0', lg: '0', md: '0', sm: '0' },
  shadows: { lg: '8px 8px 0 var(--inth-border)' },
  slots: {
    buttonPrimary: { style: hardEdge },
    buttonSecondary: { style: hardEdge },
    consentBannerCard: { style: { border: hardEdge.border } },
    consentBannerTitle: { style: { textTransform: 'uppercase' } },
  },
  typography: { fontFamily: 'ui-monospace, SFMono-Regular, monospace' },
});`,
	editorial: `import { defineTheme } from '@inth/react';

export const editorialTheme = defineTheme({
  colors: {
    border: '#e0d5c0',
    primary: '#9a3412',
    primaryHover: '#7c2d12',
    surface: '#faf6ef',
    surfaceHover: '#f3ecdf',
    switchTrackActive: '#9a3412',
    text: '#1c1917',
    textMuted: '#78716c',
    textOnPrimary: '#faf6ef',
  },
  consentActions: {
    accept: { mode: 'filled', variant: 'primary' },
    default: { mode: 'ghost', variant: 'neutral' },
    reject: { mode: 'filled', variant: 'primary' },
  },
  dark: {
    border: '#44362a',
    primary: '#fdba74',
    primaryHover: '#fb923c',
    surface: '#1c1410',
    surfaceHover: '#292017',
    switchTrackActive: '#fdba74',
    text: '#f5ede3',
    textMuted: '#b3a18c',
    textOnPrimary: '#1c1410',
  },
  radius: { lg: '6px', md: '2px', sm: '2px' },
  shadows: { lg: '0 18px 40px rgba(28, 25, 23, 0.14)' },
  typography: {
    fontFamily: "Georgia, 'Times New Roman', serif",
    fontSize: { base: '1.0625rem', lg: '1.375rem', sm: '0.9375rem' },
    lineHeight: { normal: '1.65', relaxed: '1.85', tight: '1.3' },
  },
});`,
	glass: `import { defineTheme } from '@inth/react';

const liquidGlassSurface = {
  background:
    'linear-gradient(135deg, color-mix(in srgb, var(--inth-surface) 72%, transparent) 0%, color-mix(in srgb, var(--inth-surface) 48%, transparent) 100%)',
  border: '1px solid color-mix(in srgb, var(--inth-text) 10%, transparent)',
  boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.55), 0 16px 40px rgba(10,8,32,0.18)',
};

export const glassTheme = defineTheme({
  colors: {
    border: 'rgba(30, 27, 75, 0.12)',
    primary: '#4f46e5',
    primaryHover: '#4338ca',
    surface: '#fdfdff',
    surfaceHover: '#f4f4ff',
    text: '#1e1b4b',
    textMuted: '#5b5786',
    textOnPrimary: '#ffffff',
  },
  dark: {
    border: 'rgba(199, 210, 254, 0.18)',
    primary: '#a5b4fc',
    surface: '#100e24',
    text: '#e0e7ff',
    textMuted: '#9fa8da',
    textOnPrimary: '#100e24',
  },
  radius: { full: '9999px', lg: '1.75rem', md: '1.125rem', sm: '0.75rem' },
  slots: {
    consentBannerCard: { className: 'liquid-glass-card', style: liquidGlassSurface },
  },
});`,
	minimal: `import { defineTheme } from '@inth/react';

export const minimalTheme = defineTheme({
  colors: {
    border: '#e4e4e7',
    primary: '#18181b',
    primaryHover: '#27272a',
    surface: '#ffffff',
    surfaceHover: '#fafafa',
    text: '#18181b',
    textMuted: '#71717a',
    textOnPrimary: '#ffffff',
  },
  consentActions: {
    default: { mode: 'stroke' },
    primary: { variant: 'primary' },
  },
  dark: {
    border: '#27272a',
    primary: '#fafafa',
    surface: '#0a0a0a',
    text: '#fafafa',
    textMuted: '#a1a1aa',
    textOnPrimary: '#09090b',
  },
  radius: { full: '9999px', lg: '0.5rem', md: '0.375rem', sm: '0.25rem' },
  slots: {
    consentBannerFooter: { style: { backgroundColor: 'transparent', paddingTop: 0 } },
  },
});`,
	terminal: `import { defineTheme } from '@inth/react';

export const terminalTheme = defineTheme({
  colors: {
    border: '#14532d',
    primary: '#22c55e',
    primaryHover: '#4ade80',
    surface: '#030d06',
    surfaceHover: '#06170c',
    text: '#86efac',
    textMuted: '#3f9e63',
    textOnPrimary: '#021006',
  },
  consentActions: {
    default: { mode: 'stroke', variant: 'primary' },
    primary: { mode: 'filled', variant: 'primary' },
  },
  motion: { easing: 'steps(4, end)' },
  radius: { full: '0', lg: '0', md: '0', sm: '0' },
  shadows: { lg: '0 0 48px rgba(34, 197, 94, 0.3)' },
  typography: { fontFamily: 'ui-monospace, SFMono-Regular, monospace' },
});`,
};

const COMPONENTS_SNIPPET: Partial<Record<DesignId, string>> = {
	'css-modules': `        components: {
          banner: {
            card: { className: styles.card },
            footer: { className: styles.footer },
            title: { className: styles.title },
          },
        },`,
	dialog: `        components: {
          banner: {
            card: {
              className: 'rounded-2xl border-slate-200 shadow-2xl dark:border-slate-700 dark:bg-slate-900',
            },
            footer: { className: 'bg-slate-50 dark:bg-slate-800/60' },
            title: { className: 'font-semibold tracking-tight' },
          },
          button: {
            primary: {
              className: 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700',
            },
          },
          switch: {
            track: { className: 'data-[state=checked]:bg-emerald-500' },
          },
        },`,
	notice: `        components: {
          banner: {
            card: {
              className: 'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950',
            },
          },
        },`,
	tailwind: `        components: {
          banner: {
            card: {
              className:
                'rounded-3xl border-0 bg-gradient-to-br from-violet-600 to-fuchsia-600 text-white shadow-2xl shadow-violet-500/30 ring-1 ring-white/20 dark:from-violet-950 dark:to-fuchsia-950',
            },
            footer: { className: 'border-white/15 bg-transparent' },
            title: { className: 'text-2xl font-black tracking-tight text-white' },
          },
          button: {
            primary: {
              className: 'rounded-full bg-white font-semibold text-violet-700 hover:bg-violet-50',
            },
            secondary: {
              className: 'rounded-full border-white/40 bg-white/10 text-white hover:bg-white/20',
            },
          },
          description: { banner: { className: 'text-violet-100' } },
          tag: { banner: { className: 'hidden' } },
        },`,
	'zed-style': `        components: {
          banner: {
            card: {
              className: 'border-zinc-300 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-950',
            },
            footer: {
              className: 'justify-between gap-2 bg-transparent px-3 py-2 dark:border-zinc-800',
            },
            root: { style: zedTokens },
            title: { className: 'sr-only' },
          },
          button: {
            primary: { className: zedTextButton },
            secondary: { className: zedTextButton },
          },
          description: {
            banner: {
              className: 'text-[13px] leading-6 tracking-wide text-zinc-700 dark:text-zinc-300',
            },
          },
        },`,
};

const isCustomPresentation = (layout: Layout, iab: boolean): boolean =>
	iab ||
	layout.type !== DEFAULT_LAYOUT.type ||
	layout.position !== DEFAULT_LAYOUT.position ||
	layout.edgeStyle !== DEFAULT_LAYOUT.edgeStyle ||
	layout.block !== DEFAULT_LAYOUT.block ||
	layout.close !== DEFAULT_LAYOUT.close;

interface CodegenContext {
	block: boolean;
	hasMarketingGate: boolean;
	hasVideoGate: boolean;
	input: LiveCodeInput;
	themeVar: string | undefined;
	useIab: boolean;
	useOptOut: boolean;
}

const buildImportLines = (ctx: CodegenContext): string[] => {
	const { hasMarketingGate, hasVideoGate, input, themeVar, useIab, useOptOut } =
		ctx;
	const reactImports: string[] = [];
	if (!useIab) {
		reactImports.push('ConsentBanner');
	}
	if (hasVideoGate || hasMarketingGate) {
		reactImports.push('ConsentGate');
	}
	if (themeVar) {
		reactImports.push('ConsentTheme');
	}
	reactImports.push('InthProvider');
	if (useOptOut) {
		reactImports.push('OptOutConfirmation');
	}
	reactImports.push('PrivacyChoicesLink');

	const lines: string[] = [
		`import { ${reactImports.join(', ')} } from '@inth/react';`,
	];

	if (input.design === 'headless') {
		lines.push(
			`import { useBannerCopy, useConsentLabels, useHeadlessConsentUI } from '@inth/react/headless';`
		);
	}
	if (useIab) {
		lines.push(
			`import { IABConsentBanner, IABConsentDialog, IABProvider } from '@inth/react/iab';`,
			`import '@inth/react/iab/styles.css';`
		);
	}
	if (input.delivery === 'manifest') {
		lines.push(`import { manifest } from '@inth/react/modes';`);
	} else if (input.delivery === 'offline') {
		lines.push(
			`import { offlinePolicyFromManifest } from '@inth/sdk/session';`,
			`import { bundledManifest, bundledWording } from './policy-snapshot';`
		);
	}
	if (input.design === 'zed-style') {
		lines.push(`import type { CSSProperties } from 'react';`);
	}
	if (themeVar) {
		lines.push(`import { ${themeVar} } from './theme';`);
	}
	if (input.design === 'glass') {
		lines.push(`import { LiquidGlassFilter } from './liquid-glass-filter';`);
	}
	if (input.design === 'css-modules') {
		lines.push(`import styles from './banner.module.css';`);
	}
	if (input.design === 'css-variables') {
		lines.push(`import './css-variables.css';`);
	}
	return lines;
};

const buildPreludeLines = (design: DesignId): string[] => {
	if (design === 'zed-style') {
		return [
			'',
			`const zedTokens = {`,
			`  '--consent-card-width': '300px',`,
			`  '--inth-font-family': 'var(--font-geist-mono), ui-monospace, monospace',`,
			`  '--inth-radius-lg': '2px',`,
			`  '--inth-radius-md': '2px',`,
			`} as CSSProperties;`,
			'',
			`const zedTextButton =`,
			`  'border-transparent bg-transparent px-2 font-normal text-zinc-900 shadow-none hover:bg-zinc-100 dark:text-zinc-100 dark:hover:bg-zinc-800';`,
		];
	}
	if (design === 'headless') {
		return [
			'',
			`const CookiePill = () => {`,
			`  const { banner, performAction, openDialog } = useHeadlessConsentUI();`,
			`  const { title } = useBannerCopy();`,
			`  const labels = useConsentLabels();`,
			`  if (!banner.isVisible) return null;`,
			`  return (`,
			`    <section aria-label={title} className="fixed inset-x-0 bottom-6 z-50 mx-auto flex w-fit items-center gap-3 rounded-full bg-zinc-900 py-2 pr-2 pl-5 text-sm text-zinc-100 shadow-xl">`,
			`      <span>🍪 We use cookies to improve your visit.</span>`,
			`      <button type="button" onClick={openDialog}>Preferences</button>`,
			`      {banner.orderedActions.filter((a) => a !== 'customize').map((action) => (`,
			`        <button key={action} type="button" onClick={() => performAction(action)}>`,
			`          {labels.actions[action]}`,
			`        </button>`,
			`      ))}`,
			`    </section>`,
			`  );`,
			`};`,
		];
	}
	return [];
};

const buildOptionLines = (ctx: CodegenContext): string[] => {
	const { input, themeVar } = ctx;
	const optionLines: string[] = [];
	const territory =
		input.placeTerritory === 'unknown' ? 'null' : `'${input.placeTerritory}'`;

	if (input.delivery === 'hosted') {
		optionLines.push(`        projectUrl: 'https://your-project.inth.app',`);
	} else if (input.delivery === 'manifest') {
		optionLines.push(
			`        mode: manifest({`,
			`          backendURL: 'https://your-project.inth.app',`,
			`          territory: ${territory},`,
			`        }),`
		);
	} else {
		optionLines.push(
			`        // Offline bundled manifest (zero network requests)`,
			`        policy: offlinePolicyFromManifest(bundledManifest, {`,
			`          territory: ${territory},`,
			`          wording: bundledWording,`,
			`        }),`
		);
	}

	if (input.language !== 'en') {
		optionLines.push(`        language: '${input.language}',`);
	}
	if (themeVar) {
		optionLines.push(`        theme: ${themeVar},`);
	}
	const componentsSnippet = COMPONENTS_SNIPPET[input.design];
	if (componentsSnippet) {
		optionLines.push(componentsSnippet);
	}
	return optionLines;
};

const buildBannerJsx = (design: DesignId, block: boolean): string => {
	const props: string[] = [];
	if (design === 'zed-style') {
		props.push(
			`hideBranding`,
			`legalLinks={null}`,
			`layout={['customize', ['reject', 'accept']]}`
		);
	}
	if (design === 'headless') {
		props.push(`showPrompt={false}`);
	}
	if (block) {
		props.push(`blockUntilChoice`);
	}
	return props.length > 0
		? `<ConsentBanner ${props.join(' ')} />`
		: `<ConsentBanner />`;
};

const buildInnerBodyLines = (ctx: CodegenContext): string[] => {
	const { block, hasMarketingGate, hasVideoGate, input, useIab, useOptOut } =
		ctx;
	const indent = useIab ? '        ' : '      ';
	const innerBody: string[] = [`${indent}{children}`];

	if (hasVideoGate) {
		innerBody.push(
			`${indent}<ConsentGate category="functionality">`,
			`${indent}  <iframe src="https://www.youtube-nocookie.com/embed/..." title="Product video" />`,
			`${indent}</ConsentGate>`
		);
	} else if (hasMarketingGate) {
		innerBody.push(
			`${indent}<ConsentGate category="marketing">`,
			`${indent}  <PersonalizedPromo />`,
			`${indent}</ConsentGate>`
		);
	}
	innerBody.push(
		`${indent}<footer>`,
		`${indent}  <PrivacyChoicesLink />`,
		`${indent}</footer>`
	);

	if (input.design === 'headless') {
		innerBody.push(`${indent}<CookiePill />`);
	}
	if (useIab) {
		const iabProps = block ? '' : ' scrollLock={false} trapFocus={false}';
		innerBody.push(
			`${indent}<IABConsentBanner${iabProps} />`,
			`${indent}<IABConsentDialog />`
		);
	} else {
		innerBody.push(`${indent}${buildBannerJsx(input.design, block)}`);
		if (useOptOut) {
			innerBody.push(`${indent}<OptOutConfirmation />`);
		}
	}
	return innerBody;
};

const buildAppComponentLines = (ctx: CodegenContext): string[] => {
	const { input, themeVar, useIab } = ctx;
	const needsFragment = Boolean(themeVar || input.design === 'glass');
	const lines = [
		'',
		`export function App({ children }: { children?: React.ReactNode }) {`,
		`  return (`,
	];
	if (needsFragment) {
		lines.push(`    <>`);
	}
	if (themeVar) {
		lines.push(`      <ConsentTheme theme={${themeVar}} />`);
	}
	if (input.design === 'glass') {
		lines.push(`      <LiquidGlassFilter />`);
	}
	lines.push(
		`      <InthProvider`,
		`        options={{`,
		...buildOptionLines(ctx),
		`        }}`,
		`      >`
	);
	if (useIab) {
		lines.push(`        <IABProvider cmpId={160}>`);
	}
	lines.push(...buildInnerBodyLines(ctx));
	if (useIab) {
		lines.push(`        </IABProvider>`);
	}
	lines.push(`      </InthProvider>`);
	if (needsFragment) {
		lines.push(`    </>`);
	}
	lines.push(`  );`, `}`);
	return lines;
};

const buildCompanionSources = (input: LiveCodeInput): CodeSource[] => {
	const extras: CodeSource[] = [];
	const themeCode = THEME_FILE_CODE[input.design];
	if (themeCode) {
		extras.push({ code: themeCode, file: 'theme.ts', language: 'ts' });
	} else if (
		input.design === 'css-modules' ||
		input.design === 'css-variables'
	) {
		const cssFile = designById(input.design).sources.find(
			(s) => s.language === 'css'
		);
		if (cssFile) {
			extras.push(cssFile);
		}
	}

	if (isCustomPresentation(input.layout, input.iab)) {
		const policyConfig: Record<string, unknown> = {
			presentation: [
				{
					where: ['world'],
					...presentationOf(input.layout),
				},
			],
		};
		if (input.iab) {
			policyConfig.adapters = [
				{
					kind: 'iab-tcf',
					options: { cmpId: 160, publisherCountryCode: 'GB' },
					version: '1',
					where: ['world'],
				},
			];
		}
		extras.push({
			code: `// Project policy config (compiled by @inth/policy-packs)\nexport const policyConfig = ${JSON.stringify(policyConfig, null, 2)} as const;`,
			file: 'policy-config.ts',
			language: 'ts',
		});
	}
	return extras;
};

export const generatePlaygroundCode = function generatePlaygroundCode(
	input: LiveCodeInput
): CodeSource[] {
	const useIab = input.iab && input.design !== 'headless';
	const ctx: CodegenContext = {
		block: blocksPage(input.layout),
		hasMarketingGate:
			input.keys.includes('google-ads') || input.keys.includes('meta-pixel'),
		hasVideoGate: input.keys.includes('youtube'),
		input,
		themeVar: THEME_VAR_NAME[input.design],
		useIab,
		useOptOut: !useIab && US_OPTOUT_TERRITORIES.has(input.placeTerritory),
	};

	const appCode = [
		...buildImportLines(ctx),
		...buildPreludeLines(input.design),
		...buildAppComponentLines(ctx),
	].join('\n');

	return [
		{ code: appCode, file: 'app.tsx', language: 'tsx' },
		...buildCompanionSources(input),
	];
};
