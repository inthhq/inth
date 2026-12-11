import { resolveSafeNoticeHref } from '@inth/sdk/ui/utils/envelope-surface';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
import type { JSX } from '@solidjs/web';
import { createMemo, omit, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useSessionSurface } from '../../hooks';
import { callHandler } from '../../primitives/dom-props';
import { useSessionRefs } from '../../session/element-refs';
import { useLockedControl } from '../../session/parts';
import { useUIConfig } from '../../use-ui-config';

/** Props for {@link NoticeAtCollectionLink}. */
export type NoticeAtCollectionLinkProps = Omit<
	JSX.AnchorHTMLAttributes<HTMLAnchorElement>,
	'children'
>;

/**
 * Footer link for a policy's Notice at Collection (such as California's
 * CCPA notice). Mounts the `noticeAtCollection` carrier so seeing the link
 * delivers the notice without a blocking banner.
 */
export const NoticeAtCollectionLink: Component<NoticeAtCollectionLinkProps> = (
	props
) => {
	const config = useUIConfig();
	const surface = useSessionSurface();
	const refs = useSessionRefs();
	const notice = createMemo(
		() => surface()?.persistent.noticeAtCollection ?? null
	);
	const resolvedHref = createMemo(() =>
		resolveSafeNoticeHref(
			typeof props.href === 'string' ? props.href : undefined,
			surface()?.noticeHref,
			config().legalLinks?.privacyPolicy?.href
		)
	);
	const noticeRef = refs.carrier('noticeAtCollection', () => notice()?.id);
	const name = useLockedControl(surface, () => notice() ?? undefined, props);
	const rest = omit(props, 'aria-label', 'aria-labelledby', 'href', 'onClick');

	const label = createMemo(() => {
		const current = surface();
		const control = notice();
		if (!(current && control)) {
			return null;
		}
		return current.text.persistentLinkLabelOf(control);
	});

	const onClick: JSX.EventHandler<HTMLAnchorElement, MouseEvent> = (event) => {
		callHandler(props.onClick, event);
		const current = surface();
		const control = notice();
		if (event.defaultPrevented || !(current && control)) {
			return;
		}
		void current.persistent.actions.press(control.id);
	};

	return (
		<Show when={notice()}>
			{(control) => (
				<a
					{...rest}
					aria-label={name.label()}
					aria-labelledby={name.labelledBy()}
					ref={noticeRef}
					data-inth-carrier="noticeAtCollection"
					data-inth-control={control().id}
					data-testid={`consent-control-${control().id}`}
					href={resolvedHref()}
					onClick={onClick}
				>
					<Show
						when={
							label() && surface() && label()?.lang !== surface()?.text.language
						}
						fallback={label()?.text ?? ''}
					>
						<span
							lang={label()?.lang}
							dir={getTextDirection(label()?.lang ?? 'en')}
						>
							{label()?.text ?? ''}
						</span>
					</Show>
				</a>
			)}
		</Show>
	);
};
