/**
 * Full-screen overlay consent dialog rendered with `nitro-ui-renderer`.
 */

import { Text, View } from 'nitro-ui-renderer';
import type { ReactNode } from 'react';

import { useConsentSafeArea, useSnapshot } from '../hooks';
import {
	useActiveConsentSession,
	useSessionText,
} from '../hooks/use-consent-session';
import type { CommitResult } from '../protocol';
import { useConsentClient } from '../provider/consent-client-context';
import { uiText } from '../session/session-text';
import { ConsentPreferences } from './consent-preferences';
import { selectConsentCopy } from './internal/consent-copy.model';
import { NitroPressable } from './internal/nitro-pressable';
import { useAnnounceOnOpen } from './internal/use-announce-on-open';
import { useNativeIabPreferences } from './internal/use-native-iab-screens';
import {
	defaultConsentTheme,
	useConsentThemeColors,
} from './theme/create-consent-theme';
import type { ConsentTheme } from './theme/create-consent-theme';

export interface ConsentDialogProps {
	/** Whether the dialog overlay is currently visible. */
	readonly open: boolean;
	/** Called when the user closes the dialog or saves preferences. */
	readonly onClose: () => void;
	/** Called after a contract-1 commit settles. */
	readonly onCommit?: (result: CommitResult) => void;
	/** Called when a legal link (such as Notice at Collection) is pressed with its URL. */
	readonly onOpenUrl?: (url: string) => void;
	/** Override theme tokens. */
	readonly theme?: ConsentTheme;
}

export const ConsentDialog = ({
	onClose,
	onCommit,
	onOpenUrl,
	open,
	theme = defaultConsentTheme,
}: ConsentDialogProps): ReactNode => {
	const safeArea = useConsentSafeArea();
	const activeSession = useActiveConsentSession();
	const sessionText = useSessionText();
	const colors = useConsentThemeColors(theme);
	const snapshot = useSnapshot();
	const client = useConsentClient();
	// The heading ConsentPreferences draws, from the session's words or the copy.
	const title =
		activeSession === null
			? selectConsentCopy(snapshot).dialogTitle
			: uiText(sessionText, 'dialog.title');
	// An IAB TCF policy's settings are the native IAB screens.
	const iab = activeSession === null && snapshot.model === 'iab';
	useNativeIabPreferences(client, iab && open, onClose);
	useAnnounceOnOpen(open && !iab, title, 'screen');

	if (!open || iab) {
		return null;
	}

	const sessionCloseLabel =
		activeSession === null ? '' : uiText(sessionText, 'control.close');
	const closeLabel = sessionCloseLabel === '' ? 'Close' : sessionCloseLabel;

	return (
		<View
			layout={{
				bottom: 0,
				left: 0,
				paddingTop: safeArea.top,
				position: 'absolute',
				right: 0,
				top: 0,
			}}
			style={{ background: colors.background }}
		>
			<View
				layout={{
					alignItems: 'center',
					borderWidth: 1,
					flexDirection: 'row',
					justifyContent: 'flex-end',
					paddingHorizontal: theme.spacing.md,
					paddingVertical: theme.spacing.xs,
				}}
				style={{
					background: colors.background,
					borderColor: colors.border,
				}}
			>
				<NitroPressable
					layout={{
						alignItems: 'center',
						justifyContent: 'center',
						minHeight: 44,
						paddingHorizontal: theme.spacing.sm,
					}}
					onPress={onClose}
				>
					<Text
						color={colors.text}
						fontSize={theme.typography.bodySize}
						fontWeight="semibold"
					>
						{closeLabel}
					</Text>
				</NitroPressable>
			</View>
			<ConsentPreferences
				onClose={onClose}
				onCommit={onCommit}
				onOpenUrl={onOpenUrl}
				theme={theme}
			/>
		</View>
	);
};
