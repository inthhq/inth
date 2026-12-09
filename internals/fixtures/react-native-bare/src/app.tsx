/**
 * The shell: the header the scheme control lives in, the two tabs, and the consent
 * surfaces mounted over them.
 *
 * The banner and the preference centre are mounted here rather
 * than inside a tab. The banner decides for itself whether a prompt is owed and
 * unmounts once the subject has acted, so it has to outlive whichever tab is on
 * screen, and the sheets have to survive a reviewer switching tabs to read what the
 * core said.
 *
 * The header pads itself by the same bands the surfaces lay out against, so nothing
 * sits under a clock or a home indicator on either platform.
 */

import {
	ConsentBanner,
	ConsentPreferences,
	useConsentStatus,
	useTrackingRequest,
} from '@inth/react-native';
import {
	isStatusPromptOwed,
	useConsentStyles,
} from '@inth/react-native/advanced';
import { Component, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, Text as NativeText, View } from 'react-native';

import { useAppearance } from './appearance';
import {
	Badge,
	Button,
	Card,
	Heading,
	Hint,
	HostStylesProvider,
	Screen,
	Segmented,
	useHostStyles,
} from './components/ui';
import { useDemoDeepLinks } from './deep-links/use-deep-links';
import { useDemoActions } from './deep-links/use-demo-actions';
import { useE2eObserver } from './e2e-observer';
import { useConsentSource } from './inth/consent-source';
import { NativePresenterApp } from './native-presenter-app';
import { DiagnosticsScreen } from './screens/diagnostics';
import { PrivacyScreen } from './screens/privacy';
import { APPEARANCE_LABELS, APPEARANCES, surfaceTheme } from './theme';

const TABS = ['privacy', 'diagnostics'] as const;
type Tab = (typeof TABS)[number];

const TAB_LABELS: Record<Tab, string> = {
	diagnostics: 'Diagnostics',
	privacy: 'Privacy',
};

/**
 * The categories the tracking request on the Privacy screen stands for.
 *
 * Personalised ads are the only thing in this app that wants an identifier, so the
 * journey names one category: a subject who leaves Marketing off is finished with the
 * Apple sheet rather than sent back to it. Held as a module constant because the hook
 * keys its callbacks to it.
 */
const TRACKING_CATEGORIES = ['marketing'] as const;

/** The scheme control, built from the three choices the package resolves. */
const APPEARANCE_OPTIONS = APPEARANCES.map((appearance) => ({
	label: APPEARANCE_LABELS[appearance],
	value: appearance,
}));

/** Catch-all so a bridge failure reads as a message instead of a red box. */
class ErrorBoundary extends Component<
	{ readonly children: ReactNode },
	{ readonly error: Error | null }
> {
	public constructor(props: { readonly children: ReactNode }) {
		super(props);
		this.state = { error: null };
	}

	public static getDerivedStateFromError(error: Error): {
		readonly error: Error;
	} {
		return { error };
	}

	public render(): ReactNode {
		if (this.state.error === null) {
			return this.props.children;
		}

		return (
			<Screen>
				<Card title="The SDK stopped the app">
					<NativeText
						selectable
						style={{ fontSize: 13 }}
					>
						{this.state.error.message}
					</NativeText>
					<Hint>
						`InthProvider` throws on purpose when the binary cannot speak the
						protocol this bundle expects. Rebuild the app, or install the
						@inth/react-native version that shipped with the binary.
					</Hint>
				</Card>
			</Screen>
		);
	}
}

/**
 * Shown when the binary has no Inth module, which is a build fact.
 *
 * It resolves the theme for itself: there is no consent state to read at this point,
 * but `useConsentStyles` needs none, and this screen is still drawn in the palette the
 * rest of the app would have used.
 */
const MissingNativeCore = () => {
	const { enableFake, nativeError } = useConsentSource();
	const { appearance } = useAppearance();
	const consentStyles = useConsentStyles({ theme: surfaceTheme(appearance) });

	return (
		<HostStylesProvider styles={consentStyles}>
			<Screen>
				<Card title="No native consent core in this binary">
					<NativeText
						selectable
						style={{ fontSize: 13 }}
					>
						{nativeError?.message ?? 'The Inth TurboModule is not registered.'}
					</NativeText>
					<Hint>
						Rebuild after installing @inth/react-native. On iOS run pod install
						and build again; on Android clean and rebuild. The fake core below
						is a fixture, not a substitute for that.
					</Hint>
					<Button
						label="Continue with the fake core"
						onPress={enableFake}
					/>
				</Card>
			</Screen>
		</HostStylesProvider>
	);
};

/** The app title, the scheme control, and the tabs, kept clear of the top band. */
const Header = ({
	onSelectTab,
	tab,
}: {
	readonly onSelectTab: (tab: Tab) => void;
	readonly tab: Tab;
}) => {
	const { appearance, setAppearance } = useAppearance();
	const { kind } = useConsentSource();
	const { parts, safeArea, theme } = useHostStyles();
	const { colors, spacing } = theme;

	return (
		<View
			style={{
				backgroundColor: colors.surface,
				borderBottomColor: colors.border,
				borderBottomWidth: 1,
				gap: spacing.sm,
				paddingBottom: spacing.sm,
				paddingHorizontal: spacing.md,
				paddingTop: safeArea.top + spacing.sm,
			}}
		>
			<View
				style={{ alignItems: 'center', flexDirection: 'row', gap: spacing.sm }}
			>
				<Heading>Inth Bare</Heading>
				<View style={{ marginLeft: 'auto' }}>
					<Segmented
						onChange={setAppearance}
						options={APPEARANCE_OPTIONS}
						value={appearance}
					/>
				</View>
			</View>

			{kind === 'fake' ? (
				<Badge
					label="Fake core"
					tone="danger"
				/>
			) : null}

			<View style={{ flexDirection: 'row', gap: spacing.md }}>
				{TABS.map((value) => {
					const selected = value === tab;

					return (
						<Pressable
							accessibilityLabel={TAB_LABELS[value]}
							accessibilityRole="button"
							accessibilityState={{ selected }}
							hitSlop={{ bottom: 8, left: 0, right: 0, top: 8 }}
							key={value}
							onPress={() => {
								onSelectTab(value);
							}}
						>
							<NativeText
								style={{
									...parts.label,
									borderBottomColor: selected ? colors.primary : 'transparent',
									borderBottomWidth: 2,
									color: selected ? colors.primary : colors.textMuted,
									paddingBottom: spacing.xs,
									paddingHorizontal: spacing.xs,
								}}
							>
								{TAB_LABELS[value]}
							</NativeText>
						</Pressable>
					);
				})}
			</View>
		</View>
	);
};

/** The app, once a core is attached. */
const LegacyApp = () => {
	useE2eObserver();
	const { appearance, setAppearance } = useAppearance();
	const actions = useDemoActions();
	const promptOwed = isStatusPromptOwed(useConsentStatus());
	const [tab, setTab] = useState<Tab>('privacy');
	const [preferencesOpen, setPreferencesOpen] = useState(false);

	// One hook drives Apple's whole flow: the sheet, the centre when the subject taps
	// Additional Information, and the sheet again only while Marketing is still
	// granted. It is called here because the centre it opens has to outlive a tab
	// switch, for the same reason the banner does. The app's own centre is handed in,
	// so the card the subject opens is also the one Apple's button raises, and nothing
	// has to decide which of two cards to show.
	const tracking = useTrackingRequest({
		categories: TRACKING_CATEGORIES,
		preferences: {
			onRequestClose: () => {
				setPreferencesOpen(false);
			},
			open: preferencesOpen,
		},
	});

	const openPreferences = (): void => {
		setPreferencesOpen(true);
	};

	const closeSheets = (): void => {
		setPreferencesOpen(false);
	};

	const links = useDemoDeepLinks({
		actions,
		closeSheets,
		openPreferences,
		promptOwed,
		requestTracking: tracking.request,
		setAppearance,
		showDiagnostics: () => {
			setTab('diagnostics');
		},
	});

	// One resolution of the palette, read by the chrome through the provider and handed
	// to the surfaces as a theme, so the sheet a reviewer opens is drawn from the same
	// tokens the header is. `system` resolves to no theme at all, which leaves the
	// choice with the platform, as the surfaces document it.
	const theme = surfaceTheme(appearance);
	const consentStyles = useConsentStyles({ theme });

	return (
		<HostStylesProvider styles={consentStyles}>
			<View
				style={{ backgroundColor: consentStyles.theme.colors.surface, flex: 1 }}
			>
				<Header
					onSelectTab={(next) => {
						setTab(next);
					}}
					tab={tab}
				/>

				<View style={{ flex: 1 }}>
					<ErrorBoundary>
						{tab === 'privacy' ? (
							<PrivacyScreen
								onOpenPreferences={openPreferences}
								tracking={tracking}
							/>
						) : (
							<DiagnosticsScreen
								links={links}
								onOpenPreferences={openPreferences}
							/>
						)}
					</ErrorBoundary>
				</View>

				{/* Customize unfolds the settings inside the banner, as on the web. The
				    way into the standing preference centre is the app's own button on
				    each screen. Under an IAB policy the banner folds open the IAB
				    preference centre from the core's own disclosure. */}
				<ConsentBanner theme={theme} />
				{/*
				 * One centre doing both jobs: the subject opens it from either tab, and it
				 * is the same card the tracking journey raises mid-request. `open` is the
				 * union of the two, and closing it settles both.
				 */}
				<ConsentPreferences
					{...tracking.preferences}
					theme={theme}
				/>
			</View>
		</HostStylesProvider>
	);
};

/** Exported for the missing-module case, which cannot render the normal shell. */
export const UnavailableScreen = MissingNativeCore;

export { NativePresenterApp } from './native-presenter-app';
export const App = () => {
	const { kind } = useConsentSource();
	return kind === 'native' ? <NativePresenterApp /> : <LegacyApp />;
};
