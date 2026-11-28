/**
 * The on-demand React dialog island.
 */

import { InthProvider, OptOutConfirmation } from '@inth/react';
import { ConsentDialogHost } from '@inth/react/consent-dialog';
import { ConsentSessionProvider } from '@inth/react/headless';
import type { ReactConsentSession } from '@inth/react/headless';
import type { LegalLinks } from '@inth/sdk/engine';
import { getKernelSession } from '@inth/sdk/session';
import type { ConsentRuntime } from '@inth/sdk/runtime';
import {
	hasOptOutConfirmationHost,
	subscribeOptOutConfirmation,
} from '@inth/sdk/surface-actions';
import {
	useCallback,
	useEffect,
	useMemo,
	useState,
	useSyncExternalStore,
} from 'react';
import type { ComponentType } from 'react';

import type { DialogPresentationOptions } from '../../ui/build-provider-props';
import type { ConsentDialogContext } from '../../ui/register-dialog-adapter';
import type { IABDialogSurfaceProps } from './iab-dialog-surface';

let loadedIABSurface: ComponentType<IABDialogSurfaceProps> | undefined;
let iabSurfacePromise:
	| Promise<ComponentType<IABDialogSurfaceProps>>
	| undefined;
const loadIABSurface = () => {
	iabSurfacePromise ??= (async () => {
		const module = await import('./iab-dialog-surface');
		loadedIABSurface = module.default;
		return loadedIABSurface;
	})();
	return iabSurfacePromise;
};

type PreferencesDialog = ComponentType<{
	disableAnimation?: boolean;
	legalLinks?: (keyof LegalLinks)[] | null;
}>;

let loadedDialog: PreferencesDialog | undefined;
let dialogPromise: Promise<PreferencesDialog> | undefined;

/** @internal */
export const preloadDialog =
	function preloadDialog(): Promise<PreferencesDialog> {
		dialogPromise ??= (async () => {
			try {
				const component = (await import('@inth/react/consent-dialog'))
					.ConsentDialog as PreferencesDialog;
				loadedDialog = component;
				return component;
			} catch (error) {
				dialogPromise = undefined;
				throw error;
			}
		})();
		return dialogPromise;
	};

const PreferencesDialogSurface = ({
	disableAnimation,
	legalLinks,
}: {
	disableAnimation?: boolean;
	legalLinks?: (keyof LegalLinks)[] | null;
}) => {
	const [loadedComponent, setLoadedComponent] = useState(() => loadedDialog);
	const [failure, setFailure] = useState<{ error: unknown }>();
	useEffect(() => {
		if (loadedComponent) {
			return;
		}
		let active = true;
		void (async () => {
			try {
				const loaded = await preloadDialog();
				if (active) {
					setLoadedComponent(() => loaded);
				}
			} catch (error) {
				if (active) {
					setFailure({ error });
				}
			}
		})();
		return () => {
			active = false;
		};
	}, [loadedComponent]);
	if (failure) {
		throw failure.error;
	}
	const Component = loadedComponent;
	return Component ? (
		<Component
			disableAnimation={disableAnimation}
			legalLinks={legalLinks}
		/>
	) : null;
};

const IABDialogSurface = (props: IABDialogSurfaceProps) => {
	const [loadedComponent, setLoadedComponent] = useState(
		() => loadedIABSurface
	);
	const [failure, setFailure] = useState<{ error: unknown }>();
	useEffect(() => {
		if (loadedComponent) {
			return;
		}
		let active = true;
		void (async () => {
			try {
				const loaded = await loadIABSurface();
				if (active) {
					setLoadedComponent(() => loaded);
				}
			} catch (error) {
				if (active) {
					setFailure({ error });
				}
			}
		})();
		return () => {
			active = false;
		};
	}, [loadedComponent]);
	if (failure) {
		throw failure.error;
	}
	const Component = loadedComponent;
	return Component ? <Component {...props} /> : null;
};

/** Props the React dialog adapter passes in. */
export interface ConsentDialogSurfaceProps {
	runtime: ConsentRuntime;
	options: DialogPresentationOptions;
	kind?: 'preferences' | 'iab';
	tab?: 'purposes' | 'vendors';
	legalLinks?: (keyof LegalLinks)[] | null;
	session?: ConsentDialogContext['session'];
}

const ConsentDialogSurface = ({
	runtime,
	options,
	kind = 'preferences',
	tab,
	legalLinks,
	session,
}: ConsentDialogSurfaceProps) => {
	const standaloneOptOut = useMemo(
		() =>
			typeof document !== 'undefined' &&
			document.querySelector('[data-inth-opt-out-confirmation-host]') !== null,
		[]
	);
	// The confirmation claims the host in an effect. A dialog rendered in the
	// same commit has already read the host as unclaimed and adopts the
	// confirmation in its own effect, so it waits for the claim.
	const subscribeHost = useCallback(
		(listener: () => void) =>
			subscribeOptOutConfirmation(runtime.kernel, listener),
		[runtime.kernel]
	);
	const hostClaimed = useSyncExternalStore(subscribeHost, () =>
		hasOptOutConfirmationHost(runtime.kernel)
	);
	const preferencesBody = (
		<>
			{standaloneOptOut ? (
				<OptOutConfirmation disableAnimation={options.disableAnimation} />
			) : null}
			{!standaloneOptOut || hostClaimed ? (
				<PreferencesDialogSurface
					disableAnimation={options.disableAnimation}
					legalLinks={legalLinks}
				/>
			) : null}
		</>
	);
	// A session that is the kernel's own is already bridged by `InthProvider`.
	// Wrapping it in a second provider stops the page's standalone
	// `<OptOutConfirmation />` from rendering (the Astro Storybook's Opt Out
	// Confirmation stories fail without this check), so only a session the
	// kernel does not hold gets its own provider.
	const kernelSession = getKernelSession(runtime.kernel);
	let surface =
		kind === 'iab' ? <IABDialogSurface tab={tab} /> : preferencesBody;
	if (kind !== 'iab' && session && session.session !== kernelSession) {
		surface = (
			<ConsentSessionProvider
				controller={session.controller}
				session={session.session as ReactConsentSession}
			>
				{preferencesBody}
			</ConsentSessionProvider>
		);
	}
	return (
		<ConsentDialogHost>
			<InthProvider
				runtime={runtime}
				options={options}
			>
				{surface}
			</InthProvider>
		</ConsentDialogHost>
	);
};

export default ConsentDialogSurface;
