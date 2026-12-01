'use client';

/**
 * Server side of {@link ConsentBoot}: renders the snapshots into the HTML
 * (`ServerBootData`, which `ConsentBootData` renders on the server).
 * Loaded with the engine, never in the first-load chunk.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentSnapshot } from '@inth/sdk/engine';
import type { RuntimePrefetch, StreamedPrefetch } from '@inth/sdk/runtime';
import { firstPaintBootSnapshot, sessionTapsOf } from '@inth/sdk/session';
import type { FirstPaintPayload } from '@inth/sdk/session';
import { defaultTranslationConfig } from '@inth/sdk/surface-state';
import * as React from 'react';
import { useContext } from 'react';

import { sessionPrivacyChoicesLink } from '../components/privacy-choices-link/session-privacy-choices-link.model';
import type { PrivacyChoicesLinkProjection } from '../components/privacy-choices-link/session-privacy-choices-link.model';
import { StreamedPrefetchContext } from '../context';
import { useSessionSurface } from '../context/session-surface-context';
import { useKernel } from '../use-kernel';
import { useUIConfig } from '../use-ui-config';
import {
	CONSENT_BOOT_ATTRIBUTE,
	awaitsChoice,
	canDeferEngineAfterChoice,
} from './boot';
import type { ConsentBoot } from './boot';
import { enginePreloadScript } from './engine-preload-script';

type RecordedThenable<Value> = PromiseLike<Value> & {
	status?: 'pending' | 'fulfilled';
	value?: Value;
};

/** `use()` where React has it (19); React 18 throws and reads it on retry. */
const useSettled = function useSettled<Value>(
	thenable: PromiseLike<Value>
): Value {
	const { use } = React as { use?: <Read>(usable: PromiseLike<Read>) => Read };
	if (use) {
		// oxlint-disable-next-line react-hooks/rules-of-hooks -- `use` keeps its own rules.
		return use(thenable);
	}
	const recorded = thenable as RecordedThenable<Value>;
	if (recorded.status === 'fulfilled') {
		return recorded.value as Value;
	}
	throw thenable;
};

/** Props of {@link ConsentBootData}. @internal */
export interface ConsentBootDataProps {
	/**
	 * The server render's id, which its inline scripts wrote their page
	 * object under (`newRenderId` in `@inth/sdk/runtime/script-server-start`).
	 * The browser reads that object only for the boot data with this id.
	 */
	renderId?: string;
	/**
	 * The path every bundler chunk URL contains, such as Next.js's
	 * `/_next/static/`, as the browser side gives to `learnEngineChunks`.
	 * Without it the server leaves no engine preload: an adapter whose
	 * bundler loads chunks without `<script>` elements (Vite's native
	 * `import()`) has nothing to learn.
	 */
	chunks?: string;
	/**
	 * Preload the engine whatever the snapshot says: the root's options
	 * need it from the first render (see `rootNeedsEngine`), so the
	 * browser renders the root eagerly.
	 */
	preload?: boolean;
	/**
	 * The server's stored-choice check (`storedChoiceCheckScript`), which
	 * core leaves out for a root that needs the engine at once. Placed
	 * before the preload, which reads its result, for a visitor whose
	 * engine may wait. Server only.
	 */
	storedChoiceCheck?: string;
	/**
	 * The root defers a returning visitor's engine on the stored-choice
	 * check (`storedChoiceCheck`): renders the slot that check goes in.
	 * Pass it on the server and in the browser alike. Without it the boot
	 * data renders as it did before that mode.
	 */
	storedChoice?: boolean;
	/**
	 * The first paint the server resolved the page with, once a streamed
	 * state settled. The boot data then carries the snapshot it gives
	 * (`firstPaintBootSnapshot`) as `r`, which the browser's stand-in reads
	 * until the engine attaches. Server only.
	 */
	firstPaint?: FirstPaintPayload;
}

/** `boot`, with the render's id and projected link state when the server has them. */
const withBootMeta = (
	boot: ConsentBoot,
	renderId?: string,
	privacyChoicesLink?: PrivacyChoicesLinkProjection | null
): ConsentBoot => {
	if (renderId !== undefined) {
		boot.i = renderId;
	}
	if (privacyChoicesLink) {
		boot.p = privacyChoicesLink;
	}
	return boot;
};

let defaultEnglishJson: string | undefined;

const isDefaultEnglishTranslations = (
	value: ConsentSnapshot['translations']
): boolean => {
	if (!value || value.language !== 'en') {
		return false;
	}
	if (value.translations === defaultTranslationConfig.translations.en) {
		return true;
	}
	defaultEnglishJson ??= JSON.stringify(
		defaultTranslationConfig.translations.en
	);
	return JSON.stringify(value.translations) === defaultEnglishJson;
};

const omitTranslations = (snapshot: ConsentSnapshot): ConsentSnapshot => {
	const { translations: _omitted, ...rest } = snapshot;
	return rest as ConsentSnapshot;
};

/**
 * Strips default English translations from `boot.s` and duplicate translations
 * from `boot.r` before embedding in HTML (`readConsentBoot` restores both from
 * the bundled English default or from `boot.s`).
 */
const compactBootForHtml = (boot: ConsentBoot): ConsentBoot => {
	const defaultS = isDefaultEnglishTranslations(boot.s.translations);
	const s = defaultS ? omitTranslations(boot.s) : boot.s;
	if (!boot.r) {
		return defaultS ? { ...boot, s } : boot;
	}
	const sameR =
		boot.r.translations === boot.s.translations ||
		(defaultS && isDefaultEnglishTranslations(boot.r.translations)) ||
		(boot.r.translations !== null &&
			boot.s.translations !== null &&
			boot.r.translations.language === boot.s.translations.language &&
			JSON.stringify(boot.r.translations.translations) ===
				JSON.stringify(boot.s.translations.translations));
	const r = sameR ? omitTranslations(boot.r) : boot.r;
	return defaultS || sameR ? { ...boot, r, s } : boot;
};

const BootJSON = ({
	boot,
	chunks,
	preload = false,
	storedChoice = false,
	storedChoiceCheck,
}: ConsentBootDataProps & { boot: ConsentBoot }) => {
	const { nonce } = useUIConfig();
	const snapshot = boot.r ?? boot.s;
	// A returning visitor whose engine this root lets wait: the check goes
	// in, and the preload below runs only if the check fails in the browser.
	const check =
		!preload && canDeferEngineAfterChoice(snapshot)
			? storedChoiceCheck
			: undefined;
	return (
		<>
			{/* Runs before the preload below, which reads its result. */}
			{storedChoice ? (
				<script
					// oxlint-disable-next-line react/no-danger -- Inth's own code; values are escaped.
					dangerouslySetInnerHTML={{ __html: check ?? '' }}
					nonce={nonce}
					suppressHydrationWarning
				/>
			) : null}
			<script
				{...{ [CONSENT_BOOT_ATTRIBUTE]: '' }}
				// oxlint-disable-next-line react/no-danger -- Escaped JSON, read with JSON.parse.
				dangerouslySetInnerHTML={{
					__html: JSON.stringify(compactBootForHtml(boot)).replace(
						/</gu,
						'\\u003c'
					),
				}}
				type="application/json"
			/>
			{/* A visitor the engine must serve at once: start its chunks
			now, not when the shell's chunk runs. Always rendered, empty
			otherwise, so the browser renders the same elements. */}
			<script
				// oxlint-disable-next-line react/no-danger -- Inth's own constant script.
				dangerouslySetInnerHTML={{
					__html:
						chunks === undefined || (!preload && awaitsChoice(snapshot))
							? ''
							: enginePreloadScript(
									chunks,
									check === undefined ? undefined : boot.i
								),
				}}
				nonce={nonce}
			/>
		</>
	);
};

/**
 * The boot data for a page rendered from `server`: `resolved` is the
 * snapshot its streamed surfaces rendered from, and a resolved first paint
 * fills in what the server resolved (`firstPaintBootSnapshot`).
 */
const bootOf = (
	server: ConsentSnapshot,
	resolved: ConsentSnapshot,
	firstPaint: FirstPaintPayload | undefined
): ConsentBoot => {
	const read = firstPaint
		? firstPaintBootSnapshot(resolved, firstPaint)
		: resolved;
	const boot: ConsentBoot =
		read === server ? { s: server } : { r: read, s: server };
	const taps =
		firstPaint && read.contract === 2 && read.externalPermissions === undefined
			? sessionTapsOf(firstPaint)
			: undefined;
	if (taps) {
		boot.t = taps;
	}
	return boot;
};

/** With a streamed state: waits for it, as the streamed surfaces do. */
const StreamedBootData = ({
	chunks,
	firstPaint,
	preload,
	privacyChoicesLink,
	renderId,
	server,
	storedChoice,
	storedChoiceCheck,
	streamed,
}: ConsentBootDataProps & {
	privacyChoicesLink: PrivacyChoicesLinkProjection | null;
	server: ConsentSnapshot;
	streamed: StreamedPrefetch;
}) => {
	const config = useSettled<RuntimePrefetch | undefined>(streamed.settled);
	const resolved = streamed.snapshotFor(config);
	return (
		<BootJSON
			boot={withBootMeta(
				bootOf(server, resolved, firstPaint),
				renderId,
				privacyChoicesLink
			)}
			chunks={chunks}
			preload={preload}
			storedChoice={storedChoice}
			storedChoiceCheck={storedChoiceCheck}
		/>
	);
};

/**
 * The server render of {@link ConsentBootData}. Exported for tests that
 * render the server tree in a browser.
 *
 * @internal
 */
export const ServerBootData = ({
	chunks,
	firstPaint,
	preload,
	renderId,
	storedChoice,
	storedChoiceCheck,
}: ConsentBootDataProps) => {
	const kernel = useKernel();
	const streamed = useContext(StreamedPrefetchContext);
	const surface = useSessionSurface();
	const privacyChoicesLink = surface
		? sessionPrivacyChoicesLink(surface)
		: null;
	const server = kernel.getServerSnapshot();
	return streamed ? (
		<StreamedBootData
			chunks={chunks}
			firstPaint={firstPaint}
			preload={preload}
			privacyChoicesLink={privacyChoicesLink}
			renderId={renderId}
			server={server}
			storedChoice={storedChoice}
			storedChoiceCheck={storedChoiceCheck}
			streamed={streamed}
		/>
	) : (
		<BootJSON
			boot={withBootMeta(
				bootOf(server, server, firstPaint),
				renderId,
				privacyChoicesLink
			)}
			chunks={chunks}
			preload={preload}
			storedChoice={storedChoice}
			storedChoiceCheck={storedChoiceCheck}
		/>
	);
};
