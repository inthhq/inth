'use client';

import { createElement, useEffect, useMemo, useState } from 'react';
import type { ComponentProps, FC, ReactNode } from 'react';

import { useDevToolsLauncherAvailable } from '~/use-dev-tools-launcher';

import { TriggerButton } from './atoms/trigger-button';
import type { TriggerButtonProps } from './atoms/trigger-button';
import { TriggerIcon } from './atoms/trigger-icon';
import type { TriggerIconProps } from './atoms/trigger-icon';
import { TriggerRoot, useTriggerContext } from './atoms/trigger-root';
import type { TriggerRootProps } from './atoms/trigger-root';
import { TriggerText } from './atoms/trigger-text';
import type { TriggerTextProps } from './atoms/trigger-text';
import type {
	ConsentBannerTriggerProps,
	ConsentBannerTriggerToolbarAction,
} from './panel-trigger.model';
import {
	getTriggerToolbar,
	loadTriggerToolbar,
} from './trigger-toolbar-loader.model';
import type { TriggerToolbarComponent } from './trigger-toolbar-loader.model';

const EMPTY_ACTIONS: readonly ConsentBannerTriggerToolbarAction[] = [];

type DevToolsToolbarProps = ComponentProps<TriggerToolbarComponent> & {
	/** Rendered until the toolbar has loaded. */
	fallback: ReactNode;
};

/**
 * The toolbar a trigger becomes while DevTools is mounted. It loads on
 * demand; `<ConsentDevTools>` registers it before publishing its launcher,
 * so this normally renders it at once. Otherwise `fallback` shows until the
 * toolbar arrives.
 */
const DevToolsToolbar = ({ fallback, ...props }: DevToolsToolbarProps) => {
	const [loaded, setLoaded] = useState<TriggerToolbarComponent | undefined>(
		undefined
	);
	const toolbar = loaded ?? getTriggerToolbar();
	useEffect(() => {
		if (toolbar) {
			return;
		}
		let active = true;
		const load = async () => {
			try {
				const component = await loadTriggerToolbar();
				if (active) {
					setLoaded(() => component);
				}
			} catch {
				// Keep the fallback; the next mount retries the load.
			}
		};
		void load();
		return () => {
			active = false;
		};
	}, [toolbar]);
	// The toolbar is a module-level component, loaded once; createElement
	// renders it without redefining it.
	return toolbar ? createElement(toolbar, props) : fallback;
};

/**
 * Convenience component that composes the compound components.
 *
 * For simple usage, this provides a single-component API.
 * For advanced customization, use the compound components directly.
 *
 * @example
 * Simple usage:
 * ```tsx
 * <ConsentBannerTrigger />
 * ```
 *
 * @example
 * With custom icon and position:
 * ```tsx
 * <ConsentBannerTrigger
 *   icon="fingerprint"
 *   defaultPosition="top-right"
 *   size="lg"
 * />
 * ```
 *
 * @example
 * Compound component usage with text:
 * ```tsx
 * <ConsentBannerTrigger.Root>
 *   <ConsentBannerTrigger.Button>
 *     <ConsentBannerTrigger.Icon />
 *     <ConsentBannerTrigger.Text>Privacy Settings</ConsentBannerTrigger.Text>
 *   </ConsentBannerTrigger.Button>
 * </ConsentBannerTrigger.Root>
 * ```
 *
 * @example
 * Compound component with custom content:
 * ```tsx
 * <ConsentBannerTrigger.Root defaultPosition="bottom-left">
 *   <ConsentBannerTrigger.Button size="lg" className="my-custom-class">
 *     <MyCustomIcon />
 *     <span>Manage Cookies</span>
 *   </ConsentBannerTrigger.Button>
 * </ConsentBannerTrigger.Root>
 * ```
 */
const ConsentBannerTriggerComponent = ({
	icon = 'privacy-choices',
	defaultPosition = 'bottom-right',
	persistPosition = true,
	showWhen = 'always',
	size = 'md',
	className,
	noStyle,
	onClick,
	onPositionChange,
}: ConsentBannerTriggerProps): ReactNode => {
	// With <ConsentDevTools> mounted, become a two-item toolbar that carries
	// the DevTools launcher, so one control occupies the corner.
	const hostsDevTools = useDevToolsLauncherAvailable();
	const preferences = useMemo(() => ({ className, icon }), [className, icon]);

	const button = (
		<TriggerButton
			size={size}
			className={className}
			noStyle={noStyle}
		>
			<TriggerIcon
				icon={icon}
				noStyle={noStyle}
			/>
		</TriggerButton>
	);

	return (
		<TriggerRoot
			defaultPosition={defaultPosition}
			persistPosition={persistPosition}
			showWhen={showWhen}
			onClick={onClick}
			onPositionChange={onPositionChange}
		>
			{hostsDevTools ? (
				<DevToolsToolbar
					actions={EMPTY_ACTIONS}
					fallback={button}
					noStyle={noStyle}
					preferences={preferences}
					size={size}
				/>
			) : (
				button
			)}
		</TriggerRoot>
	);
};

ConsentBannerTriggerComponent.displayName = 'ConsentBannerTrigger';

export interface ConsentBannerTriggerCompound extends FC<ConsentBannerTriggerProps> {
	/** Root component - provides context and handles portal rendering */
	Root: typeof TriggerRoot;
	/** Button component - the clickable element */
	Button: typeof TriggerButton;
	/** Icon component - renders branding or custom icons */
	Icon: typeof TriggerIcon;
	/** Text component - for adding labels */
	Text: typeof TriggerText;
}

/**
 * ConsentBannerTrigger with compound components attached.
 *
 * Can be used as a simple component or composed with sub-components:
 *
 * @example
 * Simple:
 * ```tsx
 * <ConsentBannerTrigger />
 * ```
 *
 * @example
 * Compound:
 * ```tsx
 * <ConsentBannerTrigger.Root>
 *   <ConsentBannerTrigger.Button>
 *     <ConsentBannerTrigger.Icon />
 *     <ConsentBannerTrigger.Text>Privacy</ConsentBannerTrigger.Text>
 *   </ConsentBannerTrigger.Button>
 * </ConsentBannerTrigger.Root>
 * ```
 */
export const ConsentBannerTrigger = Object.assign(
	ConsentBannerTriggerComponent,
	{
		Button: TriggerButton,
		Icon: TriggerIcon,
		Root: TriggerRoot,
		Text: TriggerText,
	}
) as ConsentBannerTriggerCompound;

export type {
	TriggerButtonProps,
	TriggerIconProps,
	TriggerRootProps,
	TriggerTextProps,
};
export {
	TriggerButton,
	TriggerIcon,
	TriggerRoot,
	TriggerText,
	useTriggerContext,
};
