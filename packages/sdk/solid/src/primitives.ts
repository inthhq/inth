/**
 * `@inth/solid/primitives`: the building blocks the consent components are
 * made of, for a custom consent UI that keeps the stock markup, classes and
 * keyboard behaviour.
 *
 * @example
 * ```tsx
 * import { Switch, Tabs } from '@inth/solid/primitives';
 *
 * <Switch.Root aria-label="Analytics" onCheckedChange={save} />;
 * ```
 *
 * @packageDocumentation
 */
// oxlint-disable oxc/no-barrel-file -- The package's primitives entry.
export * as Accordion from './primitives/accordion';
export * as Button from './primitives/button';
export * as Collapsible from './primitives/collapsible';
export * as Dialog from './primitives/dialog';
export * as PreferenceItem from './primitives/preference-item';
export * as Switch from './primitives/switch';
export * as Tabs from './primitives/tabs';
export { Control, type ControlProps } from './primitives/control';
export { FocusScope, type FocusScopeProps } from './primitives/focus-scope';
