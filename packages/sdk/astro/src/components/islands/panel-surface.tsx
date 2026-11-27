/**
 * The on-demand React dialog island.
 */

import { InthProvider } from '@inth/react';
import { ConsentSessionProvider } from '@inth/react/headless';
import type { ReactConsentSession } from '@inth/react/headless';
import type { LegalLinks } from '@inth/sdk/engine';
import type { ConsentRuntime } from '@inth/sdk/runtime';
import { useEffect, useState } from 'react';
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
	let surface =
		kind === 'iab' ? (
			<IABDialogSurface tab={tab} />
		) : (
			<PreferencesDialogSurface
				disableAnimation={options.disableAnimation}
				legalLinks={legalLinks}
			/>
		);
	if (kind !== 'iab' && session) {
		surface = (
			<ConsentSessionProvider
				controller={session.controller}
				session={session.session as ReactConsentSession}
			>
				<PreferencesDialogSurface
					disableAnimation={options.disableAnimation}
					legalLinks={legalLinks}
				/>
			</ConsentSessionProvider>
		);
	}
	return (
		<InthProvider
			runtime={runtime}
			options={options}
		>
			{surface}
		</InthProvider>
	);
};

export default ConsentDialogSurface;
