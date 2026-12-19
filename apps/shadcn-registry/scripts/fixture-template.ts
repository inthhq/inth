import { readFileSync, writeFileSync } from 'node:fs';

/** Stop before building a fixture if the template no longer matches. */
export const edit = (file: string, from: string | RegExp, to: string) => {
	const content = readFileSync(file, 'utf8');
	const updated = content.replace(from, to);
	if (updated === content) {
		throw new Error(
			`${file}: expected ${String(from)} in the fixture template.`
		);
	}
	writeFileSync(file, updated);
};

// Turning off the last vendor turns off its category. Keep another vendor
// on so the test can grant Marketing and refuse X Pixel independently.
export const fixtureVendors = `{
    id: "x-pixel",
    name: "X Pixel",
    category: "marketing",
    description: "Measures which ads lead to sign-ups.",
    privacyPolicyUrl: "https://x.com/privacy",
  }, {
    id: "ad-partner",
    name: "Ad Partner",
    category: "marketing",
    privacyPolicyUrl: "https://example.org/privacy",
  }`;

export const declareReactVendors = (provider: string) => {
	edit(
		provider,
		'projectUrl: import.meta.env.VITE_INTH_PROJECT_URL as string,',
		`projectUrl: import.meta.env.VITE_INTH_PROJECT_URL as string,\n  vendors: [\n    ${fixtureVendors},\n  ],`
	);
};
