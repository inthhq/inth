/**
 * Stories render into a Storybook page that painted long before, at a pace
 * that depends on the machine. Whether a banner then counts as arriving
 * after the first paint (`data-entry="late"`, which fades it in) would
 * differ between frameworks and runs, so the parity suite would compare
 * load timing instead of UI. Every story's banner renders as part of the
 * first paint instead. Import this first in each Storybook's preview.
 */
const getEntriesByType = performance.getEntriesByType.bind(performance);

performance.getEntriesByType = (type: string) =>
	type === 'paint' ? [] : getEntriesByType(type);
