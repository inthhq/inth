import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = import.meta.dirname;
const assignInOrder = Object.assign;

/**
 * `@inth/sdk/translations/<lang>` for every language module, ahead of the
 * package-root alias, which would otherwise swallow them.
 */
const translationLanguages = Object.fromEntries(
	readdirSync(resolve(dir, '../translations/src/languages'))
		.filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
		.map((file) => [
			`@inth/sdk/translations/${file.slice(0, -'.ts'.length)}`,
			resolve(dir, '../translations/src/languages', file),
		])
);

/**
 * The source aliases every test compile uses. Shared by the Vitest config
 * and the server render in `src/__tests__/ssr/server-render.ts`, which
 * starts its own Vite server so components compile for the server.
 */
export const testAliases = assignInOrder(
	{},
	{ '~': resolve(dir, './src') },
	{ '@inth/sdk/build': resolve(dir, '../core/src/build.ts') },
	{
		'@inth/sdk/generated': resolve(dir, './src/__tests__/generated.ts'),
		'@inth/sdk/modes': resolve(dir, '../core/src/modes.ts'),
		'@inth/sdk/testing': resolve(dir, '../core/src/testing.ts'),
	},
	{
		'@inth/sdk/modules/clear-on-revocation': resolve(
			dir,
			'../core/src/modules/clear-on-revocation/index.ts'
		),
		'@inth/sdk/modules/script-loader': resolve(
			dir,
			'../core/src/modules/script-loader/index.ts'
		),
	},
	{
		'@inth/sdk/modules/network-blocker': resolve(
			dir,
			'../core/src/modules/network-blocker/index.ts'
		),
	},
	{
		'@inth/sdk/modules/network-hold': resolve(
			dir,
			'../core/src/modules/network-blocker/hold.ts'
		),
	},
	{
		'@inth/sdk/modules/iframe-blocker': resolve(
			dir,
			'../core/src/modules/iframe-blocker/index.ts'
		),
	},
	{
		'@inth/sdk/modules/persistence': resolve(
			dir,
			'../core/src/modules/persistence/index.ts'
		),
	},
	{
		'@inth/sdk/modules/window-debug': resolve(
			dir,
			'../core/src/modules/window-debug/index.ts'
		),
	},
	{
		'@inth/sdk/consent-record': resolve(
			dir,
			'../core/src/consent-record/index.ts'
		),
	},
	{
		'@inth/sdk/transports/manifest-cache': resolve(
			dir,
			'../core/src/transports/manifest-cache.ts'
		),
	},
	{
		'@inth/sdk/transports/manifest-browser': resolve(
			dir,
			'../core/src/transports/manifest-browser.ts'
		),
	},
	{
		'@inth/sdk/transports/manifest': resolve(
			dir,
			'../core/src/transports/v1/manifest.ts'
		),
	},
	{
		'@inth/sdk/server': resolve(dir, '../core/src/server/index.ts'),
	},
	{
		'@inth/sdk/surface-actions/early-commit': resolve(
			dir,
			'../core/src/surface-actions/early-commit.ts'
		),
		'@inth/sdk/surface-actions/instant-commit': resolve(
			dir,
			'../core/src/surface-actions/instant-commit.ts'
		),
	},
	{
		'@inth/sdk/iab-support': resolve(dir, '../core/src/iab-support.ts'),
	},
	{
		'@inth/sdk/surface-actions/plain-scripts': resolve(
			dir,
			'../core/src/surface-actions/plain-scripts.ts'
		),
	},
	{
		'@inth/sdk/surface-actions': resolve(
			dir,
			'../core/src/surface-actions/index.ts'
		),
	},
	{
		'@inth/sdk/surface-state': resolve(dir, '../core/src/surface-state.ts'),
	},
	{
		'@inth/sdk/runtime/controls': resolve(
			dir,
			'../core/src/runtime/controls.ts'
		),
		'@inth/sdk/runtime/on-demand': resolve(
			dir,
			'../core/src/runtime/on-demand.ts'
		),
		'@inth/sdk/runtime/provider': resolve(
			dir,
			'../core/src/runtime/provider.ts'
		),
		'@inth/sdk/runtime/script-server-start': resolve(
			dir,
			'../core/src/runtime/script-server-start.ts'
		),
		'@inth/sdk/runtime/session': resolve(
			dir,
			'../core/src/runtime/session-runtime.ts'
		),
	},
	{
		'@inth/sdk/events': resolve(dir, '../core/src/events.ts'),
	},
	{
		'@inth/sdk/preference-draft': resolve(
			dir,
			'../core/src/preference-draft/index.ts'
		),
	},
	{
		'@inth/sdk/runtime/deferred-boot': resolve(
			dir,
			'../core/src/runtime/deferred-boot.ts'
		),
		'@inth/sdk/runtime/fsm': resolve(dir, '../core/src/runtime/fsm.ts'),
		'@inth/sdk/runtime/import-chunk': resolve(
			dir,
			'../core/src/runtime/import-chunk.ts'
		),
		'@inth/sdk/runtime/page-globals': resolve(
			dir,
			'../core/src/libs/page-globals.ts'
		),
		'@inth/sdk/runtime/stand-in-kernel': resolve(
			dir,
			'../core/src/runtime/stand-in-kernel.ts'
		),
		'@inth/sdk/runtime/storage-for': resolve(
			dir,
			'../core/src/libs/storage-for.ts'
		),
	},
	{
		'@inth/sdk/runtime': resolve(dir, '../core/src/runtime/index.ts'),
	},
	{
		'@inth/sdk/session': resolve(dir, '../core/src/session/index.ts'),
	},
	{
		'@inth/sdk/transports': resolve(dir, '../core/src/transports/index.ts'),
	},
	{ '@inth/sdk/engine': resolve(dir, '../core/src/index.ts') },
	{
		'@inth/sdk/translations/all': resolve(dir, '../translations/src/all.ts'),
	},
	{
		'@inth/sdk/translations/en': resolve(
			dir,
			'../translations/src/translations/en.ts'
		),
	},
	translationLanguages,
	{
		'@inth/sdk/translations': resolve(dir, '../translations/src/index.ts'),
	},
	// The contract-2 session tests build sessions on mocked v2 routes.
	{
		'@inth/conformance/contract': resolve(
			dir,
			'../../../internals/conformance/src/contract'
		),
		'@inth/conformance/fixtures': resolve(
			dir,
			'../../../internals/conformance/src/fixtures'
		),
		'@inth/sdk-schema/v3': resolve(dir, '../schema/src/api/v3/index.ts'),
		'@inth/sdk-schema/v3-wire': resolve(dir, '../schema/src/api/v3/wire.ts'),
		'@inth/sdk/session': resolve(dir, '../core/src/session/index.ts'),
		'@inth/sdk/ui/utils/envelope-controller': resolve(
			dir,
			'../ui/src/utils/envelope-controller.ts'
		),
		'@inth/sdk/ui/utils/envelope-early-taps': resolve(
			dir,
			'../ui/src/utils/envelope-early-taps.ts'
		),
		'@inth/sdk/ui/utils/envelope-surface': resolve(
			dir,
			'../ui/src/utils/envelope-surface.ts'
		),
	},
	{
		'@inth/conformance': resolve(
			dir,
			'../../../internals/conformance/src/index.ts'
		),
	},
	{
		'@inth/sdk/schema/types': resolve(dir, '../schema/src/types.ts'),
	},
	{
		'@inth/sdk/schema/v3': resolve(dir, '../schema/src/api/v3/index.ts'),
	},
	{
		'@inth/sdk/schema/config': resolve(dir, '../schema/src/config/index.ts'),
	},
	{
		'@inth/sdk/schema/canonical-order': resolve(
			dir,
			'../schema/src/shared/canonical-order.ts'
		),
	},
	{ '@inth/sdk/schema': resolve(dir, '../schema/src/index.ts') }
);
