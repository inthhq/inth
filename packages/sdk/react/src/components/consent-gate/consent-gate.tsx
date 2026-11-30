'use client';

import type { AllConsentNames } from '@inth/sdk/engine';
import { forwardRef as createForwardRef } from 'react';

import {
	useConsentGate,
	useConsentGateCopy,
} from '~/component-hooks/use-consent-gate';

import { ConsentGateButton } from './consent-gate-button';
import { ConsentGateRoot } from './consent-gate-root';
import { ConsentGateTitle } from './consent-gate-title';
import type { ConsentGateProps } from './consent-gate.model';

const DefaultPlaceholder = ({
	category,
	policyBlocked,
	policyBlockedMessage,
}: {
	category: AllConsentNames;
	policyBlocked: boolean;
	policyBlockedMessage: string;
}) => {
	const { dir } = useConsentGateCopy(category);
	return (
		<ConsentGateRoot dir={dir}>
			<ConsentGateTitle category={category}>
				{policyBlocked ? policyBlockedMessage : undefined}
			</ConsentGateTitle>
			{policyBlocked ? null : <ConsentGateButton category={category} />}
		</ConsentGateRoot>
	);
};
const ConsentGateComponent = createForwardRef<HTMLDivElement, ConsentGateProps>(
	(
		{
			children,
			category,
			placeholder,
			noStyle: _noStyle,
			className,
			theme: _theme,
			...props
		},
		ref
	) => {
		// Never reads the clock while server rendering, so the gate can sit in
		// a statically prerendered page. Registers the category on mount.
		const { state, policyBlockedMessage } = useConsentGate(category);

		const renderContent = () => {
			if (state === 'granted') {
				return children;
			}
			// Granted children wait for hydration; see `useConsentGate`.
			if (state === 'pending') {
				return null;
			}

			return (
				placeholder || (
					<DefaultPlaceholder
						category={category}
						policyBlocked={state === 'policy-blocked'}
						policyBlockedMessage={policyBlockedMessage}
					/>
				)
			);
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
