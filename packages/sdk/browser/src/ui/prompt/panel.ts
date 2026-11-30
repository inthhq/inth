/**
 * The options the prompt shows in place: presentational parts, class names
 * and stylesheets loaded when Customize opens them.
 *
 * @packageDocumentation
 * @internal
 */

import { classes as styles } from '../../generated/ui/dialog';
import { OPTIONS_SHEETS } from '../dialog/options-sheets';
import { createCategoryGroupView as createCategoryGroupViewPart } from '../parts/create-category-group';
import {
	createRightsRowView as createRightsRowViewPart,
	rightsRowTestIds as rightsRowTestIdsPart,
} from '../parts/create-sale-rights-row';
import type { PresentationEntry } from '../parts/presentation.model';

// Local bindings (not bare `export ... from`) keep Rspack's ESM namespace
// chunk from omitting their imports.
export const createCategoryGroupView = createCategoryGroupViewPart;
export const createRightsRowView = createRightsRowViewPart;
export const rightsRowTestIds = rightsRowTestIdsPart;

export const presentation: PresentationEntry = {
	classes: styles,
	sheets: OPTIONS_SHEETS,
};
