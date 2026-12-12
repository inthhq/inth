import type { HostedMode } from '@inth/sdk/modes';
import type { ConsentRuntime } from '@inth/sdk/runtime';
import {
	generatePolicyAppearanceCSS,
	removePolicyAppearanceStyle,
	syncPolicyAppearanceStyle,
} from '@inth/sdk/ui/theme';
import { setupColorScheme } from '@inth/sdk/ui/utils/color-scheme';
import { SESSION_CSS } from '@inth/sdk/ui/utils/envelope-styles';
import type { JSX } from '@solidjs/web';
import { createEffect, onCleanup, onSettled, Show, untrack } from 'solid-js';

import { ConsentContext } from './context';
import { createProviderUI } from './runtime/create-provider-ui';
import { createSolidConsentContext } from './runtime/create-solid-consent-context';
import type { SolidConsentMode } from './runtime/modes.model';
import { mountTokensStyle } from './runtime/mount-tokens-style';
import type { SolidFirstPaint } from './runtime/session-first-paint.model';
import type { RuntimeConsentConfig } from './runtime/solid-consent-context.model';
import type { ConsentTesting } from './testing';
import { ThemeProvider } from './theme-provider';

/**
 * The consent config `InthProvider` takes, without where the policy comes
 * from: the browser modules it starts once mounted (`scripts`,
 * `networkBlocker`, `iframeBlocker`, `gpp`, `storageConfig`, `nonce`), the
 * UI options and callbacks.
 */
export type InthProviderConfig = Omit<
	Partial<RuntimeConsentConfig>,
	'projectUrl' | 'timeoutMs'
>;

/** Where the provider's policy comes from. */
export type InthProviderMode = SolidConsentMode | HostedMode | ConsentTesting;

/** Options for a provider that builds and owns its runtime. */
export interface InthProviderOptions extends InthProviderConfig {
	/**
	 * Backend URL. Defaults to the one `consentManifest()` from
	 * `@inth/solid/vite` read from `VITE_INTH_PROJECT_URL` during the build.
	 * Required when the app builds without that plugin, unless `mode` or
	 * `runtime` supplies the backend.
	 */
	projectUrl?: string;
	/**
	 * How the visitor's policy is resolved.
	 *
	 * - Omitted, or `hosted()`: ask `${projectUrl}/v1/consent/init`. In a
	 *   build with `consentManifest()`, the page's inline script has already
	 *   sent that request, and the provider uses its answer.
	 * - `manifest()`: resolve from the backend's consent manifest and
	 *   `/v1/consent/wording`, falling back to `/v1/consent/init`.
	 * - `testing()` from `@inth/solid/testing`: resolve default policies in
	 *   memory with no backend. Throws in production builds.
	 */
	mode?: InthProviderMode;
	/** Server-resolved first paint, so hydration matches the server HTML. */
	firstPaint?: SolidFirstPaint;
}

/** Options for a provider that renders a runtime the host owns. */
export type ExternalRuntimeProviderOptions = Omit<
	InthProviderConfig,
	'contract' | 'consentSource'
>;

export interface OwnedRuntimeProviderProps {
	options: InthProviderOptions;
	runtime?: undefined;
	children?: JSX.Element;
}

export interface ExternalRuntimeProviderProps {
	/**
	 * A runtime this provider renders instead of building its own. The
	 * provider neither starts nor disposes it; the host does.
	 */
	runtime: ConsentRuntime;
	options?: ExternalRuntimeProviderOptions;
	children?: JSX.Element;
}

export type InthProviderProps =
	| OwnedRuntimeProviderProps
	| ExternalRuntimeProviderProps;

/**
 * One policies session runtime for the components and hooks below it. It
 * starts once the provider has mounted and is disposed with it.
 *
 * `options.projectUrl`, `options.mode` and `runtime` are read once: they
 * decide which runtime the provider builds. Later changes to the rest of
 * `options` (`scripts`, `overrides`, `user`, `consentCategories`) are
 * applied to the running runtime, and the UI options (`noStyle`,
 * `disableAnimation`, `scrollLock`, `trapFocus`, `theme`, `components`,
 * `legalLinks`) reach the components below it.
 *
 * In the browser the provider also adds the `tokens` and `theme` CSS
 * variables to `document.head`, in `<style id="inth-css-vars">`.
 *
 * @example
 * ```tsx
 * <InthProvider options={{ projectUrl: 'https://your-project.inth.app' }}>
 *   <App />
 *   <ConsentBanner />
 * </InthProvider>
 * ```
 */
export const InthProvider = (props: InthProviderProps): JSX.Element => {
	// Read once, untracked: these decide which runtime the provider builds.
	const runtime = untrack(() => props.runtime);
	const initial: InthProviderOptions = untrack(() => props.options) ?? {};
	const { projectUrl, mode, firstPaint, ...config } = initial;

	const context = createSolidConsentContext({
		config,
		firstPaint,
		mode: runtime ? undefined : (mode as SolidConsentMode | undefined),
		projectUrl: runtime ? undefined : projectUrl,
		runtime,
	});

	const ui = createProviderUI(context);

	// The page that owns a borrowed runtime also owns its color scheme and
	// its tokens.
	const releaseColorScheme = runtime
		? undefined
		: setupColorScheme(config.colorScheme);
	const removeTokensStyle = runtime ? undefined : mountTokensStyle(config);

	createEffect(
		() => context.sessionSurface()?.appearance,
		(appearance) => {
			syncPolicyAppearanceStyle(
				document,
				generatePolicyAppearanceCSS(appearance, config.colorScheme),
				config.nonce
			);
		}
	);

	createEffect(
		() => {
			const next: InthProviderOptions = props.options ?? {};
			const {
				projectUrl: _projectUrl,
				mode: _mode,
				firstPaint: _firstPaint,
				...rest
			} = next;
			return rest;
		},
		(next) => {
			context.update(next);
		},
		{ defer: true }
	);

	onSettled(() => {
		context.start();
	});

	onCleanup(() => {
		context.dispose();
		releaseColorScheme?.();
		removeTokensStyle?.();
		if (typeof document !== 'undefined') {
			removePolicyAppearanceStyle(document);
		}
	});

	return (
		<ConsentContext value={context}>
			<ThemeProvider
				themeConfig={ui.theme()}
				uiConfig={ui.config()}
			>
				<Show when={!ui.theme().noStyle && context.sessionSurface()}>
					<style nonce={ui.config().nonce}>{SESSION_CSS}</style>
				</Show>
				{props.children}
			</ThemeProvider>
		</ConsentContext>
	);
};
