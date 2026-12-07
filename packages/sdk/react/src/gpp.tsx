'use client';

/**
 * `@inth/react/gpp` — IAB GPP for a React consent provider.
 *
 * A separate entry, like `@inth/react/iab`, so apps that do not render
 * {@link ConsentGPP} bundle none of the GPP code.
 *
 * @packageDocumentation
 */

import { createSessionGPP } from '@inth/sdk/iab/gpp';
import type { CreateSessionGPPOptions } from '@inth/sdk/iab/gpp';
import { useContext, useEffect } from 'react';

import { KernelContext } from './context';

/** Props for {@link ConsentGPP}: the GPP options, all optional. */
export type ConsentGPPProps = Omit<
	CreateSessionGPPOptions,
	'kernel' | 'session'
>;

/**
 * Installs `window.__gpp`, the IAB GPP CMP API, on the surrounding
 * provider's policies session and keeps its GPP string in step with the
 * visitor's choices. Renders nothing. Unmounting removes `__gpp`.
 *
 * Render it inside `InthProvider`, from `@inth/react`, `@inth/nextjs` or
 * `@inth/tanstack-start`. Every prop is plain data, so a Server Component can
 * render it.
 */
export const ConsentGPP = ({
	cmpId,
	mspaMode,
	tcf,
	usApproach,
	usFallback,
}: ConsentGPPProps): null => {
	const kernel = useContext(KernelContext);
	if (!kernel) {
		throw new Error(
			'inth: ConsentGPP must be rendered inside <InthProvider> from @inth/react.'
		);
	}

	useEffect(() => {
		let handle: ReturnType<typeof createSessionGPP> | null = null;
		try {
			handle = createSessionGPP({
				cmpId,
				kernel,
				mspaMode,
				tcf,
				usApproach,
				usFallback,
			});
		} catch (error) {
			// Another CMP owns `__gpp`; consent keeps working without it.
			// oxlint-disable-next-line no-console -- Integration diagnostic.
			console.error('inth: GPP was not installed.', error);
		}
		return () => handle?.dispose();
	}, [cmpId, kernel, mspaMode, tcf, usApproach, usFallback]);

	return null;
};
