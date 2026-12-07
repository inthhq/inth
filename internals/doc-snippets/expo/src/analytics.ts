// Stand-ins for an app's own analytics and ad SDKs, so the docs snippets
// that report consent events type-check.

/** What the snippets reported, in the order an analytics SDK would queue it. */
export const tracked: { event: string; properties: Record<string, unknown> }[] =
	[];

export const analytics = {
	track: (event: string, properties: Record<string, unknown>): void => {
		tracked.push({ event, properties });
	},
};

/** Whether the ad SDK still serves personalised ads. */
export const adState = { serving: true };

export const ads = {
	stop: (): void => {
		adState.serving = false;
	},
};
