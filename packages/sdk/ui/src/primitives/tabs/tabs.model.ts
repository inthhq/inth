export type TabsOrientation = 'horizontal' | 'vertical';
export type TabsDirection = 'ltr' | 'rtl';

export const getTabState = function getTabState(selected: boolean) {
	return selected ? 'active' : 'inactive';
};

export const getTabPanelState = function getTabPanelState(selected: boolean) {
	return selected ? 'active' : 'inactive';
};

export const isTabNavigationKey = function isTabNavigationKey(
	key: string,
	orientation: TabsOrientation = 'horizontal'
): boolean {
	if (key === 'Home' || key === 'End') {
		return true;
	}
	return orientation === 'horizontal'
		? key === 'ArrowLeft' || key === 'ArrowRight'
		: key === 'ArrowUp' || key === 'ArrowDown';
};

export const resolveTabDirection = function resolveTabDirection(
	element: Element | null | undefined
): TabsDirection {
	if (!element) {
		return 'ltr';
	}
	const nearest = element.closest('[dir]')?.getAttribute('dir')?.toLowerCase();
	if (nearest === 'rtl' || nearest === 'ltr') {
		return nearest;
	}
	if (typeof getComputedStyle === 'function') {
		return getComputedStyle(element).direction === 'rtl' ? 'rtl' : 'ltr';
	}
	return 'ltr';
};

const resolveTabKeys = function resolveTabKeys(
	orientation: TabsOrientation,
	dir: TabsDirection
): { nextKey: string; previousKey: string } {
	if (orientation === 'vertical') {
		return { nextKey: 'ArrowDown', previousKey: 'ArrowUp' };
	}
	return dir === 'rtl'
		? { nextKey: 'ArrowLeft', previousKey: 'ArrowRight' }
		: { nextKey: 'ArrowRight', previousKey: 'ArrowLeft' };
};

export const getNextTabValue = function getNextTabValue(params: {
	orientation: TabsOrientation;
	dir?: TabsDirection;
	loop?: boolean;
	triggerValues: string[];
	currentValue: string;
	key: string;
}) {
	const {
		currentValue,
		dir = 'ltr',
		key,
		loop = true,
		orientation,
		triggerValues,
	} = params;

	const currentIndex = triggerValues.indexOf(currentValue);
	if (currentIndex === -1) {
		return currentValue;
	}

	const { nextKey, previousKey } = resolveTabKeys(orientation, dir);

	if (key === 'Home') {
		return triggerValues[0] ?? currentValue;
	}

	if (key === 'End') {
		return triggerValues[triggerValues.length - 1] ?? currentValue;
	}

	if (key !== previousKey && key !== nextKey) {
		return currentValue;
	}

	const delta = key === previousKey ? -1 : 1;
	const nextIndex = currentIndex + delta;

	if (nextIndex < 0) {
		return loop
			? (triggerValues[triggerValues.length - 1] ?? currentValue)
			: currentValue;
	}

	if (nextIndex >= triggerValues.length) {
		return loop ? (triggerValues[0] ?? currentValue) : currentValue;
	}

	return triggerValues[nextIndex] ?? currentValue;
};

/**
 * Resolve the target tab for a keyboard event on a roving-tabindex tablist.
 * Returns `null` for non-navigation keys so callers only call
 * `event.preventDefault()` when the key moves focus within the tablist.
 */
export const getRovingTabKeyResult = function getRovingTabKeyResult<
	TValue extends string,
>(params: {
	currentValue: TValue;
	dir?: TabsDirection;
	key: string;
	loop?: boolean;
	orientation?: TabsOrientation;
	triggerValues: readonly TValue[];
}): TValue | null {
	const {
		currentValue,
		dir = 'ltr',
		key,
		loop = true,
		orientation = 'horizontal',
		triggerValues,
	} = params;
	if (!isTabNavigationKey(key, orientation)) {
		return null;
	}
	return getNextTabValue({
		currentValue,
		dir,
		key,
		loop,
		orientation,
		triggerValues: [...triggerValues],
	}) as TValue;
};
