import type { ConsentBannerProps, InthProviderProps, Theme } from '@inth/react';
import {
	useBannerCopy,
	useConsentLabels,
	useHeadlessConsentUI,
} from '@inth/react/headless';
import type { ComponentType, CSSProperties } from 'react';

import type { CodeLanguage } from './highlight';
import { LiquidGlassFilter } from './liquid-glass-filter';
import {
	auroraTheme,
	brutalistTheme,
	editorialTheme,
	glassTheme,
	minimalTheme,
	terminalTheme,
} from './themes';

import cssModulesStyles from './banner.module.css';
import './css-variables.css';

export type PreviewState =
	| 'first'
	| 'choices'
	| 'accepted'
	| 'rejected'
	| 'reopened';

export type DesignId =
	| 'stock'
	| 'zed-style'
	| 'editorial'
	| 'brutalist'
	| 'tailwind'
	| 'css-modules'
	| 'css-variables'
	| 'minimal'
	| 'aurora'
	| 'terminal'
	| 'glass'
	| 'dialog'
	| 'notice'
	| 'headless';

export interface CodeSource {
	file: string;
	language: CodeLanguage;
	code: string;
}

type ProviderComponents = NonNullable<
	NonNullable<InthProviderProps['options']>['components']
>;

export interface DesignDefinition {
	id: DesignId;
	title: string;
	layer: string;
	summary: string;
	theme?: Theme;
	components?: ProviderComponents;
	bannerProps?: Partial<ConsentBannerProps>;
	extraUI?: ComponentType;
	/** Class toggled on <html> when this design is active (for scoped CSS vars). */
	rootClass?: string;
	/** Default place when opened in the Designs gallery (unless overridden). */
	galleryPlace?: string;
	/** Default banner state when opened in the Designs gallery. */
	galleryState?: PreviewState;
	/** Default iframe height in the Designs gallery. */
	galleryHeight?: number;
	sources: readonly CodeSource[];
}

/** Custom headless consent pill from the showcase. */
const CookiePill = () => {
	const { banner, performAction, openDialog } = useHeadlessConsentUI();
	const { title } = useBannerCopy();
	const labels = useConsentLabels();

	if (!banner.isVisible) {
		return null;
	}

	return (
		<section
			aria-label={title}
			className="fixed inset-x-0 bottom-6 z-50 mx-auto flex w-fit max-w-[calc(100%-2rem)] flex-wrap items-center gap-3 rounded-full bg-zinc-900 py-2 pr-2 pl-5 text-sm text-zinc-100 shadow-xl ring-1 ring-white/10 dark:bg-zinc-100 dark:text-zinc-900"
			data-testid="headless-pill"
		>
			<span>🍪 We use cookies to improve your visit.</span>
			<button
				className="underline underline-offset-4 opacity-80 hover:opacity-100"
				onClick={openDialog}
				type="button"
			>
				Preferences
			</button>
			{banner.orderedActions
				.filter((action) => action !== 'customize')
				.map((action) => (
					<button
						className="rounded-full bg-white/10 px-4 py-1.5 font-medium hover:bg-white/20 dark:bg-zinc-900/10 dark:hover:bg-zinc-900/20"
						data-action={action}
						key={action}
						onClick={() => performAction(action)}
						type="button"
					>
						{labels.actions[action]}
					</button>
				))}
		</section>
	);
};

const zedTokens = {
	'--consent-card-width': '300px',
	'--inth-font-family': 'var(--font-geist-mono), ui-monospace, monospace',
	'--inth-radius-lg': '2px',
	'--inth-radius-md': '2px',
} as CSSProperties;

const zedTextButton =
	'border-transparent bg-transparent px-2 font-normal text-zinc-900 shadow-none hover:bg-zinc-100 dark:text-zinc-100 dark:hover:bg-zinc-800';

export const DESIGNS: readonly DesignDefinition[] = [
	{
		id: 'stock',
		layer: 'No config',
		sources: [
			{
				code: `import { ConsentBanner, InthProvider } from '@inth/react';

export function App({ children }: { children: React.ReactNode }) {
  return (
    <InthProvider options={{ projectUrl: 'https://your-project.inth.app' }}>
      {children}
      <ConsentBanner />
    </InthProvider>
  );
}`,
				file: 'stock.tsx',
				language: 'tsx',
			},
		],
		summary:
			'The stock Card in the start corner. The policy decides the buttons: Reject and Accept at equal weight, then Customize, which opens the choices inside the card.',
		title: 'Out of the box',
	},
	{
		bannerProps: {
			hideBranding: true,
			layout: ['customize', ['reject', 'accept']],
			legalLinks: null,
		},
		components: {
			banner: {
				card: {
					className:
						'border-zinc-300 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-950',
				},
				footer: {
					className:
						'justify-between gap-2 bg-transparent px-3 py-2 dark:border-zinc-800',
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
					className:
						'text-[13px] leading-6 tracking-wide text-zinc-700 dark:text-zinc-300',
				},
			},
		},
		id: 'zed-style',
		layer: 'Props + Tailwind',
		sources: [
			{
				code: `import { ConsentBanner, InthProvider } from '@inth/react';
import type { CSSProperties, ReactNode } from 'react';

const tokens = {
  '--consent-card-width': '300px',
  '--inth-font-family': 'var(--font-geist-mono), ui-monospace, monospace',
  '--inth-radius-lg': '2px',
  '--inth-radius-md': '2px',
} as CSSProperties;

const textButton =
  'border-transparent bg-transparent px-2 font-normal text-zinc-900 shadow-none hover:bg-zinc-100 dark:text-zinc-100 dark:hover:bg-zinc-800';

export function App({ children }: { children?: ReactNode }) {
  return (
    <InthProvider
      options={{
        projectUrl: 'https://your-project.inth.app',
        components: {
          banner: {
            card: {
              className: 'border-zinc-300 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-950',
            },
            footer: {
              className: 'justify-between gap-2 bg-transparent px-3 py-2 dark:border-zinc-800',
            },
            root: { style: tokens },
            title: { className: 'sr-only' },
          },
          button: {
            primary: { className: textButton },
            secondary: { className: textButton },
          },
          description: {
            banner: {
              className: 'text-[13px] leading-6 tracking-wide text-zinc-700 dark:text-zinc-300',
            },
          },
        },
      }}
    >
      {children}
      <ConsentBanner
        hideBranding
        legalLinks={null}
        layout={['customize', ['reject', 'accept']]}
      />
    </InthProvider>
  );
}`,
				file: 'zed-style.tsx',
				language: 'tsx',
			},
		],
		summary:
			'A compact mono corner card in the style of zed.dev: no title, Customize first, and text-only Reject and Accept, from tokens on the root and Tailwind parts. Stock component, no headless code.',
		title: 'Zed-style corner card',
	},
	{
		id: 'editorial',
		layer: 'Theme tokens',
		sources: [
			{
				code: `import { ConsentBanner, ConsentTheme, InthProvider } from '@inth/react';
import { editorialTheme } from './editorial-theme';

export function App({ children }: { children?: React.ReactNode }) {
  return (
    <>
      <ConsentTheme theme={editorialTheme} />
      <InthProvider
        options={{
          projectUrl: 'https://your-project.inth.app',
          theme: editorialTheme,
        }}
      >
        {children}
        <ConsentBanner />
      </InthProvider>
    </>
  );
}`,
				file: 'editorial.tsx',
				language: 'tsx',
			},
			{
				code: `import { defineTheme } from '@inth/react';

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
  motion: { duration: { normal: '260ms', slow: '380ms' } },
  radius: { lg: '6px', md: '2px', sm: '2px' },
  shadows: { lg: '0 18px 40px rgba(28, 25, 23, 0.14)' },
  spacing: { lg: '1.75rem', md: '1.25rem' },
  typography: {
    fontFamily: "Georgia, 'Times New Roman', serif",
    fontSize: { base: '1.0625rem', lg: '1.375rem', sm: '0.9375rem' },
    lineHeight: { normal: '1.65', relaxed: '1.85', tight: '1.3' },
  },
});`,
				file: 'editorial-theme.ts',
				language: 'ts',
			},
		],
		summary:
			'defineTheme() sets colors, a separate dark palette, serif type, radius, spacing, shadows and motion. consentActions fills Reject and Accept alike and leaves Customize as a ghost button.',
		theme: editorialTheme,
		title: 'Editorial theme',
	},
	{
		id: 'brutalist',
		layer: 'Tokens + slots',
		sources: [
			{
				code: `import { ConsentBanner, ConsentTheme, InthProvider, defineTheme } from '@inth/react';

const hardEdge = {
  border: '2px solid var(--inth-border)',
  boxShadow: '4px 4px 0 var(--inth-border)',
};

const brutalistTheme = defineTheme({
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
});

export function App({ children }: { children?: React.ReactNode }) {
  return (
    <>
      <ConsentTheme theme={brutalistTheme} />
      <InthProvider options={{ projectUrl: 'https://your-project.inth.app', theme: brutalistTheme }}>
        {children}
        <ConsentBanner />
      </InthProvider>
    </>
  );
}`,
				file: 'brutalist.tsx',
				language: 'tsx',
			},
		],
		summary:
			'Zero radius and offset shadows from tokens, then theme.slots adds inline styles to the card, title and buttons.',
		theme: brutalistTheme,
		title: 'Brutalist',
	},
	{
		components: {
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
					className:
						'rounded-full bg-white font-semibold text-violet-700 hover:bg-violet-50',
				},
				secondary: {
					className:
						'rounded-full border-white/40 bg-white/10 text-white hover:bg-white/20',
				},
			},
			description: { banner: { className: 'text-violet-100' } },
			tag: { banner: { className: 'hidden' } },
		},
		id: 'tailwind',
		layer: 'Tailwind',
		sources: [
			{
				code: `import { ConsentBanner, InthProvider } from '@inth/react';

export function App({ children }: { children?: React.ReactNode }) {
  return (
    <InthProvider
      options={{
        projectUrl: 'https://your-project.inth.app',
        // Tailwind 4 utilities beat Inth's @layer components rules without !important.
        components: {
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
        },
      }}
    >
      {children}
      <ConsentBanner />
    </InthProvider>
  );
}`,
				file: 'tailwind.tsx',
				language: 'tsx',
			},
		],
		summary:
			'Tailwind 4 utilities on component parts, dark: variants included. Inth keeps its rules in @layer components, so utilities win without !important.',
		title: 'Tailwind parts',
	},
	{
		components: {
			banner: {
				card: { className: cssModulesStyles.card },
				footer: { className: cssModulesStyles.footer },
				title: { className: cssModulesStyles.title },
			},
		},
		id: 'css-modules',
		layer: 'Class names',
		sources: [
			{
				code: `import { ConsentBanner, InthProvider } from '@inth/react';
import styles from './banner.module.css';

export function App({ children }: { children?: React.ReactNode }) {
  return (
    <InthProvider
      options={{
        projectUrl: 'https://your-project.inth.app',
        components: {
          banner: {
            card: { className: styles.card },
            footer: { className: styles.footer },
            title: { className: styles.title },
          },
        },
      }}
    >
      {children}
      <ConsentBanner />
    </InthProvider>
  );
}`,
				file: 'css-modules.tsx',
				language: 'tsx',
			},
			{
				code: `.card {
  border: 3px solid #0f766e;
  border-radius: 4px;
  background: #f0fdfa;
  box-shadow: 0 0 0 6px rgb(15 118 110 / 0.12);
}

.title {
  color: #134e4a;
  font-size: 1.25rem;
  letter-spacing: -0.01em;
}

.title::before {
  content: '🍪 ';
}

.footer {
  background: #ccfbf1;
}

.footer [data-action='reject'],
.footer [data-action='accept'] {
  background: #0f766e;
  color: #fff;
  border-color: #0f766e;
}`,
				file: 'banner.module.css',
				language: 'css',
			},
		],
		summary:
			'A CSS Module class on each part. Any unlayered class beats the stock rule for the same property, whatever the load order.',
		title: 'CSS Modules',
	},
	{
		id: 'css-variables',
		layer: 'CSS variables',
		rootClass: 'design-css-variables',
		sources: [
			{
				code: `import { ConsentBanner, InthProvider } from '@inth/react';
import './css-variables.css';

export function App({ children }: { children?: React.ReactNode }) {
  return (
    <InthProvider options={{ projectUrl: 'https://your-project.inth.app' }}>
      {children}
      <ConsentBanner />
    </InthProvider>
  );
}`,
				file: 'css-variables.tsx',
				language: 'tsx',
			},
			{
				code: `:root:root {
  --inth-primary: #e11d48;
  --inth-primary-hover: #be123c;
  --inth-text-on-primary: #fff;
  --inth-radius-lg: 20px;
  --inth-radius-md: 999px;
  --inth-font-family: 'Avenir Next', 'Segoe UI', system-ui, sans-serif;
  --consent-card-width: 380px;
}

[data-testid='consent-banner-root'][data-variant='choice'] {
  --inth-surface: #fff1f2;
  --inth-border: #fecdd3;
}

.dark [data-testid='consent-banner-root'][data-variant='choice'] {
  --inth-surface: #1f0a10;
  --inth-border: #4c0519;
}

[data-testid='consent-banner-root'] [data-action='reject'],
[data-testid='consent-banner-root'] [data-action='accept'] {
  background: var(--inth-primary);
  color: var(--inth-text-on-primary);
  border-color: transparent;
}`,
				file: 'css-variables.css',
				language: 'css',
			},
		],
		summary:
			'No theme object at all: --inth-* variables in a stylesheet, scoped to the choice banner with data-variant, and Reject and Accept styled through data-action.',
		title: 'Plain CSS variables',
	},
	{
		id: 'minimal',
		layer: 'Theme preset',
		sources: [
			{
				code: `import { ConsentBanner, ConsentTheme, InthProvider, defineTheme } from '@inth/react';

const minimalTheme = defineTheme({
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
    primaryHover: '#e4e4e7',
    surface: '#0a0a0a',
    surfaceHover: '#171717',
    text: '#fafafa',
    textMuted: '#a1a1aa',
    textOnPrimary: '#09090b',
  },
  radius: { full: '9999px', lg: '0.5rem', md: '0.375rem', sm: '0.25rem' },
  slots: {
    consentBannerFooter: { style: { backgroundColor: 'transparent', paddingTop: 0 } },
  },
});

export function App({ children }: { children?: React.ReactNode }) {
  return (
    <>
      <ConsentTheme theme={minimalTheme} />
      <InthProvider options={{ projectUrl: 'https://your-project.inth.app', theme: minimalTheme }}>
        {children}
        <ConsentBanner />
      </InthProvider>
    </>
  );
}`,
				file: 'minimal.tsx',
				language: 'tsx',
			},
		],
		summary:
			'Quiet neutral baseline as one compact card. Hairline borders, small radii, and transparent footer flattening the stock two-tone card into a single surface.',
		theme: minimalTheme,
		title: 'Minimal',
	},
	{
		id: 'aurora',
		layer: 'Theme preset',
		sources: [
			{
				code: `import { ConsentBanner, ConsentTheme, InthProvider, defineTheme } from '@inth/react';

const auroraTheme = defineTheme({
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
});

export function App({ children }: { children?: React.ReactNode }) {
  return (
    <>
      <ConsentTheme theme={auroraTheme} />
      <InthProvider options={{ projectUrl: 'https://your-project.inth.app', theme: auroraTheme }}>
        {children}
        <ConsentBanner />
      </InthProvider>
    </>
  );
}`,
				file: 'aurora.tsx',
				language: 'tsx',
			},
		],
		summary:
			'Gradient-brand SaaS preset combining className + style slots, violet-tinted shadows, dark palette, and spring easing.',
		theme: auroraTheme,
		title: 'Aurora',
	},
	{
		id: 'terminal',
		layer: 'Theme preset',
		sources: [
			{
				code: `import { ConsentBanner, ConsentTheme, InthProvider, defineTheme } from '@inth/react';

const terminalTheme = defineTheme({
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
});

export function App({ children }: { children?: React.ReactNode }) {
  return (
    <>
      <ConsentTheme theme={terminalTheme} />
      <InthProvider options={{ projectUrl: 'https://your-project.inth.app', theme: terminalTheme }}>
        {children}
        <ConsentBanner />
      </InthProvider>
    </>
  );
}`,
				file: 'terminal.tsx',
				language: 'tsx',
			},
		],
		summary:
			'Always-dark CRT phosphor green palette with monospace type, glow shadows, sharp corners, and stepped easing.',
		theme: terminalTheme,
		title: 'Terminal',
	},
	{
		extraUI: LiquidGlassFilter,
		id: 'glass',
		layer: 'Theme + SVG refraction',
		sources: [
			{
				code: `import { ConsentBanner, ConsentTheme, InthProvider } from '@inth/react';
import { LiquidGlassFilter } from './liquid-glass-filter';
import { glassTheme } from './themes';

export function App({ children }: { children?: React.ReactNode }) {
  return (
    <>
      <ConsentTheme theme={glassTheme} />
      <LiquidGlassFilter />
      <InthProvider options={{ projectUrl: 'https://your-project.inth.app', theme: glassTheme }}>
        {children}
        <ConsentBanner />
      </InthProvider>
    </>
  );
}`,
				file: 'liquid-glass.tsx',
				language: 'tsx',
			},
		],
		summary:
			'Frosted, light-catching translucent surfaces with specular rim lighting and Chromium SVG edge-refraction backdrop filter.',
		theme: glassTheme,
		title: 'Liquid Glass',
	},
	{
		components: {
			banner: {
				card: {
					className:
						'rounded-2xl border-slate-200 shadow-2xl dark:border-slate-700 dark:bg-slate-900',
				},
				footer: { className: 'bg-slate-50 dark:bg-slate-800/60' },
				title: { className: 'font-semibold tracking-tight' },
			},
			button: {
				primary: {
					className:
						'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700',
				},
			},
			switch: {
				track: { className: 'data-[state=checked]:bg-emerald-500' },
			},
		},
		galleryHeight: 680,
		galleryState: 'choices',
		id: 'dialog',
		layer: 'Reopen',
		sources: [
			{
				code: `import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/react';

export function App({ children }: { children?: React.ReactNode }) {
  return (
    <InthProvider
      options={{
        projectUrl: 'https://your-project.inth.app',
        components: {
          banner: {
            card: {
              className:
                'rounded-2xl border-slate-200 shadow-2xl dark:border-slate-700 dark:bg-slate-900',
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
        },
      }}
    >
      {children}
      <ConsentBanner />
      <footer>
        <PrivacyChoicesLink />
      </footer>
    </InthProvider>
  );
}`,
				file: 'reopened-choices.tsx',
				language: 'tsx',
			},
		],
		summary:
			'There is no separate dialog. The footer link, the trigger, a ConsentGate or openSettings() reopen the banner in its own container with the choices open.',
		title: 'Reopened from a link',
	},
	{
		components: {
			banner: {
				card: {
					className:
						'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950',
				},
			},
		},
		galleryPlace: 'US-CA',
		galleryState: 'choices',
		id: 'notice',
		layer: 'Policy + props',
		sources: [
			{
				code: `import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/react';

// A US state opt-out policy owes no first-layer prompt: the footer link
// opens the banner with the visitor's opt-out rights and Done.
export function App({ children }: { children?: React.ReactNode }) {
  return (
    <InthProvider
      options={{
        projectUrl: 'https://your-project.inth.app',
        components: {
          banner: {
            card: {
              className:
                'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950',
            },
          },
        },
      }}
    >
      {children}
      <ConsentBanner />
      <PrivacyChoicesLink />
    </InthProvider>
  );
}`,
				file: 'us-opt-out.tsx',
				language: 'tsx',
			},
		],
		summary:
			"A US state's opt-out policy owes no first-layer prompt. The footer link opens the banner with the sale-and-sharing row and Done.",
		title: 'US opt-out choices',
	},
	{
		bannerProps: {
			showPrompt: false,
		},
		extraUI: CookiePill,
		id: 'headless',
		layer: 'Headless',
		sources: [
			{
				code: `import { ConsentBanner, InthProvider } from '@inth/react';
import {
  useBannerCopy,
  useConsentLabels,
  useHeadlessConsentUI,
} from '@inth/react/headless';

const CookiePill = () => {
  const { banner, performAction, openDialog } = useHeadlessConsentUI();
  const { title } = useBannerCopy();
  const labels = useConsentLabels();

  if (!banner.isVisible) return null;

  return (
    <section
      aria-label={title}
      className="fixed inset-x-0 bottom-6 z-50 mx-auto flex w-fit max-w-[calc(100%-2rem)] flex-wrap items-center gap-3 rounded-full bg-zinc-900 py-2 pr-2 pl-5 text-sm text-zinc-100 shadow-xl ring-1 ring-white/10 dark:bg-zinc-100 dark:text-zinc-900"
    >
      <span>🍪 We use cookies to improve your visit.</span>
      <button type="button" onClick={openDialog} className="underline underline-offset-4">
        Preferences
      </button>
      {banner.orderedActions
        .filter((action) => action !== 'customize')
        .map((action) => (
          <button
            key={action}
            type="button"
            onClick={() => performAction(action)}
            className="rounded-full bg-white/10 px-4 py-1.5 font-medium"
          >
            {labels.actions[action]}
          </button>
        ))}
    </section>
  );
};

export function App({ children }: { children?: React.ReactNode }) {
  return (
    <InthProvider options={{ projectUrl: 'https://your-project.inth.app' }}>
      {children}
      <CookiePill />
      {/* No stock prompt; Preferences reopens the stock banner. */}
      <ConsentBanner showPrompt={false} />
    </InthProvider>
  );
}`,
				file: 'headless.tsx',
				language: 'tsx',
			},
		],
		summary:
			'Your own markup on useHeadlessConsentUI(). The policy still decides which actions render and in what order. Preferences reopens the stock banner, mounted with showPrompt={false}.',
		title: 'Headless pill',
	},
];

export const DESIGN_IDS: readonly DesignId[] = DESIGNS.map((d) => d.id);

export const designById = (id: string | null | undefined): DesignDefinition => {
	const found = DESIGNS.find((d) => d.id === id) ?? DESIGNS[0];
	if (!found) {
		throw new Error('DESIGNS must not be empty');
	}
	return found;
};
