import { isPlatformBrowser } from '@angular/common';
import {
	inject,
	makeEnvironmentProviders,
	PLATFORM_ID,
	provideEnvironmentInitializer,
} from '@angular/core';
import type { EnvironmentProviders } from '@angular/core';

import { ConsentSession } from '../shared/consent-session';
import { SESSION_BINDER } from '../shared/session-binding';
import { ConsentManager } from './consent-manager';
import { ConsentStyles } from './consent-styles';
import { ConsentTheme } from './consent-theme';
import { HeadlessConsent } from './headless-consent';
import { INTH_OPTIONS } from './inth-options';
import type { InthProviderOptions } from './inth-options';
import { assertRemovedOptionsAbsent } from './session-contract';

/**
 * Set up Inth consent management for an application.
 *
 * Runs the policies session by default (with no `contract` option needed) and
 * provides {@link ConsentManager}, {@link ConsentSession},
 * {@link HeadlessConsent}, {@link ConsentTheme} and {@link ConsentStyles}.
 * Pass `contract: policyPacks({ ... })` when you need session options such as
 * `onIdentityTokenExpired`.
 *
 * Works with zoneless change detection and with zone.js. It provides no
 * change detection itself: the application chooses.
 *
 * @param options - The backend (`projectUrl`, and an optional `mode`) and
 *   the provider options, or an external `runtime` its owner starts and
 *   disposes. `projectUrl` is required unless `mode` is `testing()`,
 *   `contract` carries its own backend, `consentSource` is set, or `enabled`
 *   is `false`.
 * @returns Providers for `bootstrapApplication`'s `providers`, an
 * `ApplicationConfig`, or a route's `providers`.
 *
 * @example
 * ```ts
 * import { ApplicationConfig, provideZonelessChangeDetection } from '@angular/core';
 * import { provideInth } from '@inth/angular';
 *
 * export const appConfig: ApplicationConfig = {
 *   providers: [
 *     provideZonelessChangeDetection(),
 *     provideInth({ projectUrl: '/api/inth' }),
 *   ],
 * };
 * ```
 */
export const provideInth = function provideInth(
	options: InthProviderOptions
): EnvironmentProviders {
	assertRemovedOptionsAbsent(options);
	return makeEnvironmentProviders([
		{ provide: INTH_OPTIONS, useValue: options },
		ConsentManager,
		ConsentSession,
		{ provide: SESSION_BINDER, useExisting: ConsentSession },
		HeadlessConsent,
		ConsentTheme,
		ConsentStyles,
		// Create the runtime, theme and session with the application in the
		// browser, so script gating, color scheme and required links apply
		// without any surface mounted. On the server `provideInthServer()`
		// resolves first paint in an app initializer before components render.
		provideEnvironmentInitializer(() => {
			if (!isPlatformBrowser(inject(PLATFORM_ID))) {
				return;
			}
			inject(ConsentManager);
			inject(ConsentTheme);
			inject(ConsentSession);
		}),
	]);
};
