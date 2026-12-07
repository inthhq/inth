// Stands in for a vendor tag: the script loader adds it once its service's gate opens.
(function loadDemoVendor() {
	const src = document.currentScript && document.currentScript.src;
	const service = src ? new URL(src).searchParams.get('service') : 'unknown';
	window.__sandboxDemo ||= { loaded: {} };
	window.__sandboxDemo.loaded[service] = new Date().toISOString();
	window.dispatchEvent(new CustomEvent('sandbox-demo', { detail: service }));
})();
