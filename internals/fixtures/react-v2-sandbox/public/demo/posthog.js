// Stands in for a vendor tag: the script loader adds it once the posthog gate opens.
window.__sandboxDemo = {
	...window.__sandboxDemo,
	posthog: new Date().toISOString(),
};
window.dispatchEvent(new Event('sandbox-demo'));
