import styles from '@inth/sdk/ui/styles/components/consent-widget';
import { Show, useContext } from 'solid-js';
import type { Component } from 'solid-js';

import {
	ConsentTrackingContext,
	useConsentTracking,
} from '../../context/consent-tracking-context';
import type { ConsentTrackingValue } from '../../context/consent-tracking-context';
import { LocalThemeContext } from '../../context/theme-context';
import type { ThemeContextValue } from '../../context/theme-context';
import { ConsentDraftProvider } from '../../draft';
import { useHasConsentUI, useSessionSurface } from '../../hooks';
import { useTextDirection } from '../../hooks/use-text-direction';
import { useTranslationLanguage } from '../../hooks/use-translation-language';
import { useSessionRefs } from '../../session/element-refs';
import { Box } from '../box';
import { SurfaceStyles } from '../prompt/surface-styles';
import { WIDGET_SHEETS } from '../widget-sheets';
import type { ConsentWidgetRootProps } from './preferences.model';

/**
 * The widget's root: it shares one draft with the switches and buttons
 * below it, records their choices under `uiSource`, and renders nothing
 * while the policy offers no consent UI. It renders the stylesheets the
 * widget needs before it, and takes the `components.manager.root` part.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <ConsentWidget.Root>
 *   <ConsentWidget.Accordion>
 *     <ConsentWidget.AccordionItems />
 *   </ConsentWidget.Accordion>
 * </ConsentWidget.Root>
 * ```
 */
export const ConsentWidgetRoot: Component<ConsentWidgetRootProps> = (props) => {
	const language = useTranslationLanguage();
	const textDirection = useTextDirection(language);
	const parentTracking = useConsentTracking();
	const outerTheme = useContext(LocalThemeContext);
	const hasConsentUI = useHasConsentUI();
	const surface = useSessionSurface();
	const refs = useSessionRefs();
	const bindSurface = refs.bind(() => 'surface');
	// The widget's own `uiSource`, else the surface it sits in (a dialog
	// that wraps it), else `widget`.
	const tracking: ConsentTrackingValue = {
		get uiSource() {
			return props.uiSource ?? parentTracking.uiSource ?? 'widget';
		},
	};
	const localTheme = (): ThemeContextValue => ({
		disableAnimation: props.disableAnimation ?? false,
		noStyle: props.noStyle ?? false,
	});

	return (
		<Show when={hasConsentUI() || surface()?.settings}>
			<ConsentTrackingContext value={tracking}>
				<LocalThemeContext
					value={props.useProvider === false ? outerTheme : localTheme}
				>
					<ConsentDraftProvider>
						<SurfaceStyles
							keepBranding
							sheets={WIDGET_SHEETS}
							noStyle={props.noStyle}
						/>
						<Box
							ref={bindSurface}
							baseClass={styles.manager}
							data-testid="consent-widget-root"
							slotKey="manager.root"
							dir={surface()?.text.dir ?? textDirection()}
							lang={surface()?.text.language}
						>
							{props.children}
						</Box>
					</ConsentDraftProvider>
				</LocalThemeContext>
			</ConsentTrackingContext>
		</Show>
	);
};
