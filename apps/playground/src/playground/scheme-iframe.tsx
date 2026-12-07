import { useEffect, useRef } from 'react';
import type { CSSProperties, RefObject } from 'react';

import type { ReadyMessage, SchemeMessage } from '../navigation';
import type { ColorScheme } from '../settings';

export const withSchemeParam = (url: string, scheme: ColorScheme): string => {
	const [path = '', query = ''] = url.split('?');
	const params = new URLSearchParams(query);
	params.set('scheme', scheme);
	return `${path}?${params.toString()}`;
};

/**
 * Same-origin playground preview iframe that loads `baseSrc` with the active
 * `scheme` and switches light/dark live via `sandbox:scheme` postMessage
 * instead of tearing down and reloading the iframe when `scheme` toggles.
 */
export const SchemeSyncedIframe = ({
	baseSrc,
	className,
	dataTestId,
	frameRef,
	loading,
	scheme,
	style,
	title,
}: {
	baseSrc: string;
	className?: string;
	dataTestId?: string;
	frameRef?: RefObject<HTMLIFrameElement | null>;
	loading?: 'eager' | 'lazy';
	scheme: ColorScheme;
	style?: CSSProperties;
	title: string;
}) => {
	const innerRef = useRef<HTMLIFrameElement>(null);
	const ref = frameRef ?? innerRef;
	const schemeRef = useRef(scheme);

	useEffect(() => {
		schemeRef.current = scheme;
		const post = () => {
			const view = ref.current?.contentWindow;
			if (!view) {
				return;
			}
			const message: SchemeMessage = { scheme, type: 'sandbox:scheme' };
			view.postMessage(message, window.location.origin);
		};
		post();

		const element = ref.current;
		const onMessage = (event: MessageEvent<Partial<ReadyMessage>>) => {
			if (
				event.origin === window.location.origin &&
				event.source === element?.contentWindow &&
				(event.data?.type === 'sandbox:listening' ||
					event.data?.type === 'sandbox:ready')
			) {
				post();
			}
		};
		element?.addEventListener('load', post);
		window.addEventListener('message', onMessage);
		return () => {
			element?.removeEventListener('load', post);
			window.removeEventListener('message', onMessage);
		};
	}, [scheme, ref]);

	useEffect(() => {
		const element = ref.current;
		if (!element) {
			return;
		}
		element.setAttribute('src', withSchemeParam(baseSrc, schemeRef.current));
	}, [baseSrc, ref]);

	return (
		/* oxlint-disable-next-line react/iframe-missing-sandbox -- Same-origin interactive playground preview frame. */
		<iframe
			className={className}
			data-testid={dataTestId}
			loading={loading}
			ref={ref}
			style={style}
			title={title}
		/>
	);
};
