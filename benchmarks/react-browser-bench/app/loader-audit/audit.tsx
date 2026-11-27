'use client';

import {
	InthProvider,
	ConsentBanner,
	ConsentDialog,
	ConsentDialogLink,
	ConsentWidget,
	hosted,
	useActiveUI,
	useSetActiveUI,
} from '@inth/react';
import { createIAB } from '@inth/sdk/iab';
import { createConsentRuntime } from '@inth/sdk/runtime';
import type {
	ConsentRuntime,
	ConsentRuntimeOptions,
	WithProjectUrl,
} from '@inth/sdk/runtime';
import { policyPacks } from '@inth/sdk/session';
import { createSessionTestingTransport } from '@inth/sdk/testing';
import { useEffect, useRef, useState } from 'react';

// Exercise the actual Astro island with the same React renderer as the other
// cases. Shared test fixtures keep GVL data deterministic.
import AstroDialog from '../../../../packages/sdk/astro/src/components/islands/panel-surface';
import { mockGVL } from '../../../../packages/sdk/react/src/components/iab/__tests__/fixtures/mock-consent-state';

const options = { mode: hosted(), projectUrl: '/api/bench-consent' };
const Probe = () => {
	useEffect(() => {
		window.dispatchEvent(new CustomEvent('loader-probe-mounted'));
	}, []);
	return (
		<div data-testid="loader-probe">
			<input
				aria-label="Draft"
				defaultValue="initial"
			/>
		</div>
	);
};
const createRuntime = (iab: boolean) => {
	const runtimeOptions: WithProjectUrl<ConsentRuntimeOptions> = {
		contract: policyPacks({
			transport: createSessionTestingTransport({ iab, territory: 'DE' }),
		}),
		persistence: false,
		pkg: 'loader-audit',
	};
	if (iab) {
		runtimeOptions.createIAB = createIAB;
		runtimeOptions.iab = { cmpId: 42, gvl: mockGVL };
	}
	return createConsentRuntime(runtimeOptions);
};
const LoadedSurface = ({
	variant,
	runtime,
}: {
	variant: string;
	runtime: ConsentRuntime | null;
}) => {
	if (variant === 'widget') {
		return <ConsentWidget />;
	}
	if (variant === 'external' && runtime) {
		return (
			<InthProvider runtime={runtime}>
				<Probe />
			</InthProvider>
		);
	}
	if (variant === 'astro-iab' && runtime) {
		return (
			<AstroDialog
				runtime={runtime}
				options={{ colorScheme: null, styles: false }}
				kind="iab"
			/>
		);
	}
	return <ConsentDialog disableAnimation />;
};
const Surface = ({ variant }: { variant: string }) => {
	const active = useActiveUI();
	const setActive = useSetActiveUI();
	const button = useRef<HTMLButtonElement>(null);
	const [runtime, setRuntime] = useState<ConsentRuntime | null>(null);
	useEffect(() => {
		button.current?.setAttribute('data-hydrated', 'true');
		if (variant !== 'external' && variant !== 'astro-iab') {
			return;
		}
		const instance = createRuntime(variant === 'astro-iab');
		instance.start();
		instance.kernel.set.activeUI('dialog');
		// oxlint-disable-next-line react/set-state-in-effect -- Publish the external runtime owned by this effect; StrictMode cleanup must dispose each instance.
		setRuntime(instance);
		return () => instance.dispose();
	}, [variant]);
	return (
		<>
			<button
				ref={button}
				type="button"
				id="reopen-dialog"
				data-active-ui={active}
				onClick={() => setActive('dialog')}
			>
				Reopen
			</button>
			{active === 'dialog' && (
				<LoadedSurface
					variant={variant}
					runtime={runtime}
				/>
			)}
		</>
	);
};
export const LoaderAudit = ({ variant }: { variant: string }) => (
	<InthProvider options={options}>
		<ConsentBanner />
		{/* Opens the audited surface, as a visitor's link does. */}
		<ConsentDialogLink>Privacy settings</ConsentDialogLink>
		<Surface variant={variant} />
	</InthProvider>
);
