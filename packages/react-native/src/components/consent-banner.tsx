/**
 * The first-layer prompt: a notice where the policy allows notice, an opt-in
 * choice where it does not.
 *
 * The banner is an absolutely positioned layer over the app, never a row in its
 * layout, so the moment a policy resolves a prompt nothing on screen moves. It
 * reads lifecycle, prompt identity and copy, so a grant
 * made elsewhere in the app does not rerender it.
 */

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Linking, Text, View } from 'react-native';

import {
	useDismissNotice,
	useSaveConsents,
} from '../hooks/use-consent-actions';
import { useConsentSelector } from '../hooks/use-consent-selector';
import {
	useActiveConsentSession,
	useEnvelope,
	useSessionText,
} from '../hooks/use-consent-session';
import { useConsentStatus } from '../hooks/use-consent-status';
import { isStatusPromptOwed } from '../lib/selectors';
import type { ConsentStatus } from '../lib/selectors';
import { claimPrompt } from '../native/without-native-ui';
import type {
	ConsentSnapshot,
	Envelope,
	EnvelopeControl,
	PressResult,
} from '../protocol';
import { useConsentClient } from '../provider/consent-context';
import { controlLabel, lockedWording } from '../session/session-text';
import type { SessionText } from '../session/session-text';
import type { ConsentSession, PressOptions } from '../session/types';
import { ConsentDialog } from './consent-dialog';
import { ConsentBrandingTag } from './internal/branding-tag';
import {
	CONSENT_BUTTON_ROW_ITEM,
	ConsentButton,
} from './internal/consent-button';
import { ConsentCategoryRow } from './internal/consent-category-row';
import {
	ConsentSurface,
	ConsentSurfaceBody,
	ConsentSurfaceFooter,
	ConsentSurfaceHeader,
	ConsentSurfaceTitle,
	useConsentSurfaceFrame,
} from './internal/consent-surface';
import { isConsentCopyEqual, selectConsentCopy } from './internal/copy';
import type { ConsentCopy } from './internal/copy';
import { deliverLinks, deliverSurface } from './internal/session-rows';
import { useAnnounceOnOpen } from './internal/use-announce-on-open';
import { useVisibleOnce } from './internal/use-visible-once';
import type { ConsentPartStyles } from './theme/consent-theme-parts';
import type { ConsentTheme } from './theme/create-consent-theme';
import { useConsentStyles } from './theme/use-consent-styles';
import type { ConsentStyles } from './theme/use-consent-styles';

/** Props for {@link ConsentBanner}. */
export interface ConsentBannerProps {
	/**
	 * Hide the "Secured by c15t" tab.
	 *
	 * Off by default, which is what the web surfaces do: the tab is what tells a
	 * subject who is holding their consent, and a plan that has already paid for
	 * removing it is the only reason to.
	 */
	readonly hideBranding?: boolean;
	/**
	 * Open the app's own finer controls.
	 *
	 * When omitted, the banner opens the built-in {@link ConsentDialog} itself,
	 * which is what makes `<ConsentBanner />` on its own a complete prompt.
	 */
	readonly onCustomize?: () => void;
	/** Per-part style overrides. */
	readonly styles?: ConsentPartStyles;
	/** Theme to render with, instead of the platform scheme. */
	readonly theme?: ConsentTheme;
}

interface ConsentBannerActionsProps {
	readonly busy: boolean;
	readonly commit: (
		choice: 'accept' | 'reject'
	) => Promise<boolean | undefined>;
	readonly copy: ConsentCopy;
	readonly customize: () => void;
	readonly notice: boolean;
}

const selectBannerPromptKey = (snapshot: ConsentSnapshot): string =>
	JSON.stringify([
		snapshot.promptRequirement.kind,
		snapshot.promptRequirement.kind === 'none'
			? null
			: snapshot.promptRequirement.reason,
		snapshot.resolution.policyId,
		snapshot.resolution.fingerprint,
		snapshot.subject?.subjectId,
		snapshot.subject?.externalId,
	]);

const ConsentBannerActions = ({
	busy,
	commit,
	copy,
	customize,
	notice,
}: ConsentBannerActionsProps): ReactNode => {
	const dismissNotice = useDismissNotice();
	const { parts } = useConsentSurfaceFrame();
	const [saveFailed, setSaveFailed] = useState(false);

	const decide = async (choice: 'accept' | 'reject'): Promise<void> => {
		setSaveFailed(false);
		try {
			const written = await commit(choice);
			if (written !== undefined) {
				setSaveFailed(!written);
			}
		} catch {
			setSaveFailed(true);
		}
	};

	useAnnounceOnOpen(saveFailed, copy.saveError);

	return (
		<>
			{saveFailed ? (
				<Text
					accessibilityRole="alert"
					style={parts.description}
				>
					{copy.saveError}
				</Text>
			) : null}
			{notice ? (
				<View style={parts.row}>
					<ConsentButton
						label={copy.acknowledge}
						onPress={() => {
							dismissNotice();
						}}
						parts={parts}
						style={CONSENT_BUTTON_ROW_ITEM}
					/>
					<ConsentButton
						kind="secondary"
						testID="inth.first-layer.customize"
						label={copy.customize}
						onPress={customize}
						parts={parts}
						style={CONSENT_BUTTON_ROW_ITEM}
					/>
				</View>
			) : (
				<>
					{/*
					 * The two decisions share a row at equal width, and Customize takes the row
					 * below it on its own. The accent is on Customize rather than on the decisions:
					 * `policy-actions.ts` defaults `primaryActions` to `customize` so that reject
					 * and accept stay neutral together, which stops the prompt leaning on a subject
					 * either way. With all three in one flex row the labels decided the arithmetic
					 * instead: measured on a device, reject came out 724px wide against customize's
					 * 167, which left the action that opens the choices reading as a caption.
					 */}
					<View style={parts.row}>
						<ConsentButton
							disabled={busy}
							kind="secondary"
							testID="inth.first-layer.reject-all"
							label={copy.rejectAll}
							onPress={() => {
								void decide('reject');
							}}
							parts={parts}
							style={CONSENT_BUTTON_ROW_ITEM}
						/>
						<ConsentButton
							disabled={busy}
							kind="secondary"
							testID="inth.first-layer.accept-all"
							label={copy.acceptAll}
							onPress={() => {
								void decide('accept');
							}}
							parts={parts}
							style={CONSENT_BUTTON_ROW_ITEM}
						/>
					</View>
					<ConsentButton
						disabled={busy}
						testID="inth.first-layer.customize"
						label={copy.customize}
						onPress={customize}
						parts={parts}
					/>
				</>
			)}
		</>
	);
};

/**
 * Whether the banner shows, in which form, and its words: from the
 * session's first layer and wording under contract 2 (`firstLayer` set),
 * from the native requirement otherwise.
 *
 * @param firstLayer - The session's first layer, or `null` under contract 1.
 * @param status - The native lifecycle.
 * @param copy - The package's copy.
 * @param text - The session's wording.
 * @returns What the banner renders.
 */
const bannerState = function bannerState(
	firstLayer: Envelope['firstLayer'] | null,
	status: ConsentStatus,
	copy: ConsentCopy,
	text: SessionText | null
) {
	const notice =
		firstLayer === null
			? status.promptRequirement.kind === 'notice'
			: firstLayer === 'notice';
	return {
		description:
			text?.slot('firstLayer.body')?.text ??
			(notice ? copy.noticeDescription : copy.bannerDescription),
		notice,
		owed:
			firstLayer === null
				? isStatusPromptOwed(status) &&
					(status.activeUI === null || status.activeUI === 'banner')
				: firstLayer !== 'none',
		title:
			text?.slot('firstLayer.title')?.text ??
			(notice ? copy.noticeTitle : copy.bannerTitle),
	};
};

interface ConsentBannerSessionActionsProps {
	readonly copy: ConsentCopy;
	readonly customize: () => void;
	/** Told once Close was recorded, so the banner steps aside. */
	readonly closed: () => void;
	readonly envelope: Envelope;
	readonly session: ConsentSession;
	readonly text: SessionText | null;
}

/** Whether a right is placed as a persistent link, shown on every screen. */
const persistentRight = (
	session: ConsentSession,
	control: EnvelopeControl
): boolean =>
	(control.rights ?? []).some(
		(right) =>
			session.policy?.rights
				.find((each) => each.id === right)
				?.placement.includes('persistent-link') === true
	);

/**
 * The links that stay once the first layer is gone (impl/sdk.md §4.2, spec
 * §10.4): the settings link carrying a notice, the notice at collection,
 * and the rights placed as persistent links.
 */
const persistentLinks = (
	session: ConsentSession,
	envelope: Envelope
): EnvelopeControl[] =>
	envelope.controls.filter(
		(control) =>
			(control.kind === 'settings-link' && control.id === 'links:settings') ||
			control.kind === 'notice-at-collection-link' ||
			(control.kind === 'right-link' && persistentRight(session, control))
	);

/**
 * Press a link on the first layer or the persistent row: the settings link
 * opens settings; the notice at collection records its press and opens the
 * privacy policy; a single right not yet exercised is exercised, and any
 * other right opens settings, where its status and lift are.
 */
const pressLink = function pressLink(
	session: ConsentSession,
	control: EnvelopeControl,
	customize: () => void,
	press: (control: EnvelopeControl, options: PressOptions) => void,
	source: PressOptions['source']
): void {
	if (control.kind === 'settings-link') {
		customize();
		return;
	}
	if (control.kind === 'notice-at-collection-link') {
		press(control, { source });
		const href = session.view?.legalLinks.privacyPolicy;
		if (href !== undefined) {
			void Linking.openURL(href);
		}
		return;
	}
	const [right, ...others] = control.rights ?? [];
	if (
		right !== undefined &&
		others.length === 0 &&
		control.exercised?.includes(right) !== true
	) {
		press(control, { right, source });
		return;
	}
	customize();
};

/**
 * Whether the person closed the first layer the envelope owes now. A
 * recorded Close puts it away until the policy or the layer changes; the
 * session still owes it on the next launch.
 *
 * @param session - The active session, if any.
 * @param envelope - Its envelope, if any.
 * @returns Whether it is closed, and what to call once Close was recorded.
 */
const useClosedLayer = function useClosedLayer(
	session: ConsentSession | null,
	envelope: Envelope | null
): readonly [boolean, () => void] {
	const [closedFor, setClosedFor] = useState<string | null>(null);
	const key =
		session === null || envelope === null
			? null
			: `${session.policy?.hash ?? ''}|${envelope.firstLayer}`;
	return [
		key !== null && closedFor === key,
		() => {
			setClosedFor(key);
		},
	];
};

/** A link's fallback label, for a link the wording has no text for. */
const linkFallback = (control: EnvelopeControl, copy: ConsentCopy): string =>
	control.kind === 'notice-at-collection-link'
		? copy.noticeAtCollection
		: copy.customize;

/**
 * The contract-2 first layer: the envelope's first-layer controls in the
 * rows the banner already draws. A notice gets acknowledge and the settings
 * link; a choice gets reject (when the first layer must offer it) beside
 * accept, and the settings link below. Close, when the envelope offers it,
 * records the dismissal. First-layer objection switches, right links, the
 * notice-at-collection link and the signal status follow; the links count
 * as delivered once they are half on screen.
 *
 * @param props - Action props.
 * @returns The banner's actions.
 */
const ConsentBannerSessionActions = ({
	closed,
	copy,
	customize,
	envelope,
	session,
	text,
}: ConsentBannerSessionActionsProps): ReactNode => {
	const { parts, theme } = useConsentSurfaceFrame();
	const [busy, setBusy] = useState(false);
	const [saveFailed, setSaveFailed] = useState(false);
	const pending = useRef(false);
	useAnnounceOnOpen(saveFailed, copy.saveError);
	const first = envelope.controls.filter(
		(control) => control.layer === 'first'
	);
	const objections = first.filter(
		(control) => control.kind === 'objection-switch'
	);
	const links = first.filter(
		(control) => control.group === 'links' || control.kind === 'right-link'
	);
	const worded = lockedWording(session, text, first);
	const [linksRef, handleLinksLayout] = useVisibleOnce(
		worded
			? () => {
					deliverSurface(session, [], objections);
					deliverLinks(session, envelope, links);
				}
			: null,
		envelope.notices.join(' ')
	);

	const record = async (act: () => Promise<PressResult>): Promise<boolean> => {
		if (pending.current) {
			return false;
		}
		pending.current = true;
		setBusy(true);
		setSaveFailed(false);
		let ok = false;
		try {
			({ ok } = await act());
			setSaveFailed(!ok);
		} catch {
			setSaveFailed(true);
		}
		pending.current = false;
		setBusy(false);
		return ok;
	};

	const press = (control: EnvelopeControl, options: PressOptions = {}) => {
		void record(() =>
			session.press(control.id, {
				source: 'banner',
				view: envelope,
				...options,
			})
		);
	};

	const button = (
		control: EnvelopeControl | undefined,
		fallback: string,
		testID: string,
		onPress?: () => void
	): ReactNode =>
		control === undefined ? null : (
			<ConsentButton
				disabled={busy}
				kind="secondary"
				label={controlLabel(text, control, fallback)}
				onPress={
					onPress ??
					(() => {
						press(control);
					})
				}
				parts={parts}
				style={CONSENT_BUTTON_ROW_ITEM}
				testID={testID}
			/>
		);
	const dismiss = async (): Promise<void> => {
		if (await record(() => session.dismiss('close', { source: 'banner' }))) {
			closed();
		}
	};

	const ofKind = (kind: EnvelopeControl['kind']) =>
		first.find(
			(control) => control.kind === kind && control.group === 'primary'
		);
	const settings = ofKind('settings-link');
	const close = ofKind('close');

	return (
		<>
			{saveFailed ? (
				<Text
					accessibilityRole="alert"
					style={parts.description}
				>
					{copy.saveError}
				</Text>
			) : null}
			{objections.map((control) => (
				<ConsentCategoryRow
					key={control.id}
					onToggle={(value) => {
						press(control, { value });
					}}
					parts={parts}
					row={{
						description: '',
						disabled: control.disabled === true || busy,
						key: control.id,
						label: controlLabel(text, control, control.operation ?? control.id),
						value: control.value === true,
					}}
					theme={theme}
				/>
			))}
			{envelope.firstLayer === 'notice' ? (
				<View style={parts.row}>
					{button(
						ofKind('acknowledge'),
						copy.acknowledge,
						'inth.first-layer.acknowledge'
					)}
					{button(
						settings,
						copy.customize,
						'inth.first-layer.customize',
						customize
					)}
				</View>
			) : (
				<>
					<View style={parts.row}>
						{button(
							ofKind('reject-all'),
							copy.rejectAll,
							'inth.first-layer.reject-all'
						)}
						{button(
							ofKind('accept-all'),
							copy.acceptAll,
							'inth.first-layer.accept-all'
						)}
					</View>
					{settings === undefined ? null : (
						<ConsentButton
							disabled={busy}
							label={controlLabel(text, settings, copy.customize)}
							onPress={customize}
							parts={parts}
							testID="inth.first-layer.customize"
						/>
					)}
				</>
			)}
			{close === undefined ? null : (
				<ConsentButton
					disabled={busy}
					kind="link"
					label={controlLabel(text, close, copy.dismiss)}
					onPress={() => {
						void dismiss();
					}}
					parts={parts}
					testID="inth.first-layer.close"
				/>
			)}
			<View
				onLayout={handleLinksLayout}
				ref={linksRef}
				testID="inth.first-layer.links"
			>
				{links.map((control) => {
					if (control.kind === 'signal-status') {
						return (
							<Text
								key={control.id}
								style={parts.description}
							>
								{controlLabel(text, control, copy.signalStatus)}
							</Text>
						);
					}
					const exercised = (control.exercised?.length ?? 0) > 0;
					return (
						<View key={control.id}>
							<ConsentButton
								disabled={busy}
								icon={control.icon}
								kind="link"
								label={controlLabel(text, control, linkFallback(control, copy))}
								onPress={() => {
									pressLink(session, control, customize, press, 'banner');
								}}
								parts={parts}
							/>
							{exercised ? (
								<Text style={parts.description}>{copy.rightExercised}</Text>
							) : null}
						</View>
					);
				})}
			</View>
		</>
	);
};

interface ConsentPersistentLinksProps {
	readonly copy: ConsentCopy;
	readonly customize: () => void;
	readonly envelope: Envelope;
	readonly layer: ConsentStyles['bannerLayer'];
	readonly parts: ConsentStyles['parts'];
	readonly session: ConsentSession;
	readonly text: SessionText | null;
}

/**
 * The persistent links once the first layer is gone, or with none at all:
 * the same link buttons the banner ends with, on the banner's own layer,
 * so the settings link and the notice at collection stay reachable and
 * keep counting as delivered (spec §10.4).
 *
 * @param props - Link props.
 * @returns The links, when the envelope has any.
 */
const ConsentPersistentLinks = ({
	copy,
	customize,
	envelope,
	layer,
	parts,
	session,
	text,
}: ConsentPersistentLinksProps): ReactNode => {
	const links = persistentLinks(session, envelope);
	const worded = lockedWording(session, text, links);
	const [rowRef, handleRowLayout] = useVisibleOnce(
		worded && links.length > 0
			? () => {
					deliverLinks(session, envelope, links);
				}
			: null,
		envelope.notices.join(' ')
	);
	if (links.length === 0) {
		return null;
	}
	const press = (control: EnvelopeControl, options: PressOptions) => {
		void session.press(control.id, { view: envelope, ...options });
	};
	return (
		<View
			pointerEvents="box-none"
			style={layer}
		>
			<View
				onLayout={handleRowLayout}
				ref={rowRef}
				style={parts.row}
				testID="inth.persistent-links"
			>
				{links.map((control) => (
					<ConsentButton
						icon={control.icon}
						key={control.id}
						kind="link"
						label={controlLabel(text, control, linkFallback(control, copy))}
						onPress={() => {
							pressLink(session, control, customize, press, 'widget');
						}}
						parts={parts}
					/>
				))}
			</View>
		</View>
	);
};

/**
 * Render the consent banner.
 *
 * Mount it once, inside the view that holds your screen. It shows itself while
 * the policy owes an interaction and unmounts itself once the subject has acted,
 * and it picks notice or opt-in copy from `promptRequirement.kind`.
 *
 * Pass `autoPresent={false}` to the provider when you render it, so the native
 * prompt does not open as well.
 *
 * @example
 * ```tsx
 * <InthProvider autoPresent={false}>
 *     <App />
 *     <ConsentBanner />
 * </InthProvider>
 * ```
 *
 * @param props - Banner props.
 * @returns The banner while a prompt is owed, and nothing otherwise.
 */
export const ConsentBanner = ({
	hideBranding = false,
	onCustomize,
	styles,
	theme,
}: ConsentBannerProps): ReactNode => {
	const saveConsents = useSaveConsents();
	const status = useConsentStatus();
	const client = useConsentClient();
	useEffect(() => claimPrompt(client), [client]);
	const promptKey = useConsentSelector(selectBannerPromptKey);
	const copy = useConsentSelector(selectConsentCopy, isConsentCopyEqual);
	// The banner's own type roles: its heading is larger than the copy under it,
	// which is the opposite of the sheet this component can open.
	const surface = useConsentStyles({ presentation: 'banner', styles, theme });
	const [customizing, setCustomizing] = useState(false);
	const [busy, setBusy] = useState(false);
	const pending = useRef(false);

	const commit = async (
		choice: 'accept' | 'reject'
	): Promise<boolean | undefined> => {
		if (pending.current) {
			return;
		}
		pending.current = true;
		setBusy(true);
		let written: boolean;
		try {
			const result = await saveConsents(choice === 'accept' ? 'all' : 'none');
			written = result.ok;
		} catch {
			written = false;
		}
		pending.current = false;
		setBusy(false);
		return written;
	};

	const session = useActiveConsentSession();
	const envelope = useEnvelope();
	const text = useSessionText();
	const state = bannerState(
		session === null ? null : (envelope?.firstLayer ?? 'none'),
		status,
		copy,
		text
	);
	const { description, notice, title } = state;
	const [layerClosed, closeLayer] = useClosedLayer(session, envelope);
	const owed = state.owed && !layerClosed;

	const customize = (): void => {
		if (onCustomize === undefined) {
			setCustomizing(true);
			return;
		}

		onCustomize();
	};

	const { parts } = surface;

	const branding = hideBranding ? undefined : (
		<ConsentBrandingTag
			label={copy.securedBy}
			parts={parts}
			presentation="banner"
			radius={surface.theme.radius.lg}
		/>
	);

	return (
		<>
			<ConsentSurface
				branding={branding}
				dismissLabel={copy.dismiss}
				label={title}
				open={owed && !customizing}
				presentation="banner"
				styles={surface}
			>
				<ConsentSurfaceHeader>
					<ConsentSurfaceTitle>{title}</ConsentSurfaceTitle>
				</ConsentSurfaceHeader>
				<ConsentSurfaceBody>
					<Text style={parts.description}>{description}</Text>
				</ConsentSurfaceBody>
				<ConsentSurfaceFooter>
					{session === null || envelope === null ? (
						<ConsentBannerActions
							busy={busy}
							commit={commit}
							copy={copy}
							customize={customize}
							key={promptKey}
							notice={notice}
						/>
					) : (
						<ConsentBannerSessionActions
							closed={closeLayer}
							copy={copy}
							customize={customize}
							envelope={envelope}
							key={envelope.controls[0]?.viewRevision}
							session={session}
							text={text}
						/>
					)}
				</ConsentSurfaceFooter>
			</ConsentSurface>
			{session === null || envelope === null || owed || customizing ? null : (
				<ConsentPersistentLinks
					copy={copy}
					customize={customize}
					envelope={envelope}
					layer={surface.bannerLayer}
					parts={parts}
					session={session}
					text={text}
				/>
			)}
			{onCustomize === undefined ? (
				<ConsentDialog
					onRequestClose={() => {
						setCustomizing(false);
					}}
					open={customizing}
					styles={styles}
					theme={theme}
				/>
			) : null}
		</>
	);
};
