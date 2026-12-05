'use client';

import type { AllConsentNames } from '@inth/sdk/engine';
import { forwardRef as createForwardRef, useMemo } from 'react';

import {
	useConsentGate,
	useConsentGateCopy,
} from '~/component-hooks/use-consent-gate';
import { LocalThemeContext } from '~/context/theme-context';

import { ConsentGateButton } from './consent-gate-button';
import { ConsentGateRoot } from './consent-gate-root';
import { ConsentGateTitle } from './consent-gate-title';
import type { ConsentGateProps } from './consent-gate.model';

const DefaultPlaceholder = ({
	category,
	noStyle,
	policyBlocked,
	policyBlockedMessage,
}: {
	category: AllConsentNames;
	noStyle?: boolean;
	policyBlocked: boolean;
	policyBlockedMessage: string;
}) => {
	const { dir } = useConsentGateCopy(category);
	return (
		<ConsentGateRoot
			dir={dir}
			noStyle={noStyle}
		>
			<ConsentGateTitle
				category={category}
				noStyle={noStyle}
			>
				{policyBlocked ? policyBlockedMessage : undefined}
			</ConsentGateTitle>
			{policyBlocked ? null : (
				<ConsentGateButton
					category={category}
					noStyle={noStyle}
				/>
			)}
		</ConsentGateRoot>
	);
};
const ConsentGateComponent = createForwardRef<HTMLDivElement, ConsentGateProps>(
	(
		{ children, category, placeholder, noStyle, className, theme, ...props },
		ref
	) => {
		// Never reads the clock while server rendering, so the gate can sit in
		// a statically prerendered page. Registers the category on mount.
		const { state, policyBlockedMessage } = useConsentGate(category);
		const localThemeValue = useMemo(
			() =>
				noStyle !== undefined || theme !== undefined
					? { noStyle, theme }
					: null,
			[noStyle, theme]
		);

		const renderContent = () => {
			if (state === 'granted') {
				return children;
			}
			// Granted children wait for hydration; see `useConsentGate`.
			if (state === 'pending') {
				return null;
			}

			const body = placeholder || (
				<DefaultPlaceholder
					category={category}
					noStyle={noStyle}
					policyBlocked={state === 'policy-blocked'}
					policyBlockedMessage={policyBlockedMessage}
				/>
			);

			if (localThemeValue) {
				return (
					<LocalThemeContext.Provider value={localThemeValue}>
						{body}
					</LocalThemeContext.Provider>
				);
			}

			return body;
		};

		return (
			<div
				ref={ref}
				className={className}
				{...props}
			>
				{renderContent()}
			</div>
		);
	}
);

ConsentGateComponent.displayName = 'ConsentGate';

export const ConsentGate = ConsentGateComponent;
