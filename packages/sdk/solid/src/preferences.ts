/**
 * `@inth/solid/preferences`: the inline preference center,
 * `ConsentWidget`, with its parts on it (`ConsentWidget.Root`,
 * `ConsentWidget.Accordion`, `ConsentWidget.OptOut` and so on).
 *
 * @packageDocumentation
 */
// oxlint-disable oxc/no-barrel-file -- A package entry.
export { ConsentWidget } from './components/preferences';
export type {
	ConsentWidgetCompoundComponent,
	ConsentWidgetProps,
} from './components/preferences';
