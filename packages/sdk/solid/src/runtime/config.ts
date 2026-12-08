import type {
	ConsentExperiment,
	ConsentPresentation,
	ClearOnRevocationConfig,
	Vendor,
} from '@inth/sdk/engine';
import type {
	ConsentControlOptions,
	ConsentRuntimeOptions,
	RuntimeIABOptions,
} from '@inth/sdk/runtime';
import type { ConsentConfig as BaseConsentConfig } from '@inth/sdk/schema/config';
import type { PoliciesOptions } from '@inth/sdk/session';
import type { Theme, UIOptions } from '@inth/sdk/ui/theme';

import type { SolidSlotProps } from '../types/solid-slots.model';

/** Options for a server render that resolves the visitor's policy. */
export interface ConsentServerConfig {
	/**
	 * Longest server rendering waits for the visitor's policy, in
	 * milliseconds. Past it the page renders without a resolved policy: no
	 * consent UI in the server HTML, optional categories denied, gated
	 * scripts and embeds blocked, and the browser resolves the policy after
	 * hydration. `false` (or `Infinity`) removes the budget; any other value
	 * that is not a finite, non-negative number uses the default.
	 *
	 * @default 500
	 */
	timeoutMs?: number | false;
}

export interface ConsentConfig
	extends
		BaseConsentConfig<SolidSlotProps>,
		ConsentServerConfig,
		ConsentControlOptions {
	/** Remove configured browser data when its consent permission is revoked. */
	clearOnRevocation?: ClearOnRevocationConfig;
	/**
	 * Vendors your code declares, each inside a category. A declared vendor
	 * is a service of the page: `has({ service: id })`, scripts with a
	 * matching `vendor`, iframes with `data-vendor` and inert tags with
	 * `data-inth-vendor` follow its category, unless the policy holds a gate
	 * of its own for that name. Unrelated to `iab.vendors`.
	 */
	vendors?: Vendor[];
	/**
	 * Load `@inth/integrations` scripts from the Inth script registry: each
	 * script the consent manifest lists loads from the registry's URL with an
	 * integrity hash the browser checks, once its release signature
	 * verifies. An entry without a current signature does not load; pass
	 * `{ requireSignatures: false }` to load it on its hash, and
	 * `signingKeys` to pick the keys. Initial-only. Experimental: its name
	 * and behaviour can change in a minor release.
	 * @default false
	 */
	experimentalScriptRegistry?: ConsentRuntimeOptions['experimentalScriptRegistry'];
	/**
	 * Load the `@inth/integrations` scripts the project added on the Inth
	 * server, next to `scripts`. Inth checks each one's manifest before it
	 * runs any of it, so only known integrations load, with their own consent
	 * settings. A script in `scripts` for the same integration wins. The
	 * manifest runtime that runs them loads on demand. Initial-only.
	 * @default false
	 */
	remoteScripts?: ConsentRuntimeOptions['remoteScripts'];
	/**
	 * Reload the page after an accept, reject, save or opt-out revokes a
	 * permission that was granted, or after a `consentSource` withdraws one.
	 * Removing a script cannot stop code that already ran, so the reload
	 * starts a document with only permitted code. Set `false` to handle
	 * revocation yourself.
	 * @default true
	 */
	reloadOnConsentRevoked?: boolean;
	/** Application-owned prompt and preference presentation. */
	presentation?: ConsentPresentation;
	/** Initial overrides (`country`, `region`, `language`, `gpc`). */
	overrides?: ConsentRuntimeOptions['overrides'];
	/** Scripts whose loading follows the shared consent permissions. */
	scripts?: ConsentRuntimeOptions['scripts'];
	/**
	 * Signed-in subject identity (`{ externalId, identityToken }`) forwarded
	 * to the policies session.
	 */
	user?: ConsentRuntimeOptions['user'];
	/**
	 * Called at most once per request when `/state` or `/commands` rejects an
	 * expired `identityToken` with HTTP 401. Return a fresh token to retry
	 * once, or `null` / `undefined` to stay on device scope.
	 */
	onIdentityTokenExpired?: PoliciesOptions['onIdentityTokenExpired'];
	/**
	 * A/B experiment on prompt/preferences presentation. The assigned arm is
	 * merged over `presentation` (read it with `useResolvedPresentation()`),
	 * exposed through `useExperiment()`, and recorded with every impression
	 * and choice.
	 */
	experiment?: ConsentExperiment;
	/** Receives kernel events only when the corresponding change occurs. */
	callbacks?: ConsentRuntimeOptions['callbacks'];
	/**
	 * Turn on IAB TCF. Set it, even to `{}`, and Inth mounts its session CMP
	 * (`createSessionIAB`, `__tcfapi`) and shows the IAB banner when the
	 * visitor's policy enables the `iab-tcf` adapter. Left unset, `false`, or
	 * `{ enabled: false }`, IAB stays off and the IAB code never loads; a
	 * policy with an `iab-tcf` adapter then throws an `IABUnavailableError`.
	 */
	iab?: RuntimeIABOptions;
	/**
	 * Drops the stock classes from every component, so they render
	 * unstyled. A component's own `noStyle` prop wins over it.
	 * @default false
	 */
	noStyle?: UIOptions['noStyle'];
	/**
	 * Light or dark for the banner and dialogs, through the `inth-dark`
	 * class on `<html>`.
	 */
	colorScheme?: UIOptions['colorScheme'];
	/**
	 * Design tokens, including `dark` colors, written as CSS custom
	 * properties into the same `<style id="inth-css-vars">` element as
	 * `tokens`. Where both set a variable, `theme` wins. `theme.slots`
	 * style the same parts as `components`, which win where both set the
	 * same attribute.
	 */
	theme?: Theme;
}
