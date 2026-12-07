/**
 * The `inth-dark` class, kept in its own module so a page that only sets
 * the color scheme does not load the dialog's focus-trap and scroll-lock
 * helpers.
 */

/** A scheme that can take over the class and let go of it again. */
interface ColorScheme {
	apply: () => void;
	stop: () => void;
}

/**
 * Every live scheme, oldest first. Only the newest acts on `<html>`, so two
 * providers never fight over the class; when it goes, the one before it
 * takes over, and the last one takes the class off.
 */
const schemes: ColorScheme[] = [];

/**
 * Manages color scheme preferences.
 *
 * Where `matchMedia` is missing, as in jsdom and a few embedded webviews,
 * `'system'` is light.
 *
 * @param colorScheme - 'light' | 'dark' | 'system'. Unset mirrors a `dark`
 * class on `<html>` into `inth-dark` as it changes. `null` leaves the class
 * to the site and does nothing, as does a call on the server.
 * @returns Cleanup function
 */
export const setupColorScheme = function setupColorScheme(
	colorScheme?: 'light' | 'dark' | 'system' | null
): () => void {
	if (colorScheme === null || typeof document === 'undefined') {
		return () => undefined;
	}
	const root = document.documentElement;
	const systemDarkQuery =
		typeof window.matchMedia === 'function'
			? window.matchMedia('(prefers-color-scheme: dark)')
			: undefined;

	const updateSystemColorScheme = (e: { matches: boolean }) => {
		root.classList.toggle('inth-dark', e.matches);
	};

	const updateDefaultColorScheme = (mutationList: MutationRecord[]) => {
		for (const mutation of mutationList) {
			if (
				mutation.type === 'attributes' &&
				mutation.attributeName === 'class'
			) {
				root.classList.toggle('inth-dark', root.classList.contains('dark'));
			}
		}
	};

	const observer = new MutationObserver(updateDefaultColorScheme);

	const scheme: ColorScheme = {
		apply() {
			switch (colorScheme) {
				case 'light': {
					root.classList.remove('inth-dark');
					break;
				}
				case 'dark': {
					root.classList.add('inth-dark');
					break;
				}
				case 'system': {
					updateSystemColorScheme(systemDarkQuery ?? { matches: false });
					systemDarkQuery?.addEventListener('change', updateSystemColorScheme);
					break;
				}
				default: {
					root.classList.toggle('inth-dark', root.classList.contains('dark'));
					observer.observe(root, { attributes: true });
					break;
				}
			}
		},
		stop() {
			systemDarkQuery?.removeEventListener('change', updateSystemColorScheme);
			observer.disconnect();
		},
	};

	schemes.at(-1)?.stop();
	schemes.push(scheme);
	scheme.apply();

	let released = false;
	return () => {
		if (released) {
			return;
		}
		released = true;
		const newest = schemes.at(-1) === scheme;
		schemes.splice(schemes.indexOf(scheme), 1);
		if (!newest) {
			return;
		}
		scheme.stop();
		const previous = schemes.at(-1);
		if (previous) {
			previous.apply();
		} else {
			root.classList.remove('inth-dark');
		}
	};
};

/**
 * Inline script that sets `inth-dark` before the first paint, for a server
 * to render in `<head>` ahead of the stylesheet. It runs unbundled, so a
 * module script's deferral cannot lose the race against the first paint.
 *
 * Only `'dark'` and `'system'` need one. Light is the absence of the class,
 * and any other value leaves the class to the site.
 *
 * @param colorScheme - The provider's color scheme.
 * @returns Script source, or an empty string when none is needed.
 */
export const buildColorSchemeScript = function buildColorSchemeScript(
	colorScheme: string | null | undefined
): string {
	if (colorScheme === 'dark') {
		return "document.documentElement.classList.add('inth-dark');";
	}
	if (colorScheme === 'system') {
		// `matchMedia` is missing in some embedded webviews, and a throw here
		// would stop the rest of the document from parsing.
		return "try{document.documentElement.classList.toggle('inth-dark',matchMedia('(prefers-color-scheme:dark)').matches)}catch(e){}";
	}
	return '';
};
