// The part of Vite's `import.meta.env` that the snippets read. A Vite app
// gets the full type from `vite/client`.
interface ImportMeta {
	readonly env: {
		readonly DEV: boolean;
		readonly VITE_INTH_PROJECT_URL: string;
	};
}
