export const hasForm = function hasForm(id: string): boolean {
	return (
		typeof document !== 'undefined' &&
		document.getElementById(id) instanceof HTMLFormElement
	);
};

/** Recheck permission and signatures in the loader before mounting. */
export const waitForForms = function waitForForms(
	ids: Set<string>,
	reconcile: () => void
) {
	if (
		typeof document === 'undefined' ||
		typeof MutationObserver === 'undefined'
	) {
		return;
	}
	const check = (observer: MutationObserver) => {
		for (const id of ids) {
			if (hasForm(id)) {
				observer.disconnect();
				reconcile();
				return;
			}
		}
	};
	const observer = new MutationObserver((_, current) => check(current));
	observer.observe(document, {
		attributeFilter: ['id'],
		childList: true,
		subtree: true,
	});
	// Another script's callback could have mounted a form during this pass.
	check(observer);
	return observer;
};
