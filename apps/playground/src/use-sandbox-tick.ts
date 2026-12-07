import { useEffect, useState } from 'react';

import type { Sandbox } from './consent';

/** Re-renders whenever the kernel or the session publishes. */
export const useSandboxTick = function useSandboxTick(
	sandbox: Sandbox
): number {
	const [tick, setTick] = useState(0);
	useEffect(() => {
		const bump = () => setTick((value) => value + 1);
		const offKernel = sandbox.kernel.subscribe(bump);
		const offSession = sandbox.session.subscribe(bump);
		return () => {
			offKernel();
			offSession();
		};
	}, [sandbox]);
	return tick;
};
