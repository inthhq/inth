'use client';

import accordionStyles from '@inth/sdk/ui/styles/components/accordion';
import type { SurfaceRowView } from '@inth/sdk/ui/utils/envelope-controller';
import { useMemo } from 'react';

import * as PreferenceItem from '~/components/shared/ui/preference-item';
import { useSessionSurface } from '~/context/session-surface-context';
import type {
	SessionRowProps,
	SessionSurface,
} from '~/context/session-surface-context';

/** `lang` for text in another language than the surface (§5.4), else nothing. */
const langOf = (surface: SessionSurface, lang: string | undefined) =>
	lang === undefined || lang === surface.text.language ? undefined : lang;

/**
 * An envelope row (impl/sdk.md §4.2) in the category row's markup. Its note
 * and nested operation, separate and step rows sit under the switch row,
 * always visible, so the render check finds every control.
 */
export const SessionRow = ({
	row,
	noStyle,
	Trigger,
	Switch,
}: SessionRowProps) => {
	const session = useSessionSurface();
	const bindRef = session?.bindRef;
	const ref = useMemo(() => bindRef?.(row.id), [bindRef, row.id]);
	if (!session) {
		return null;
	}
	return (
		<PreferenceItem.Root
			className={noStyle ? undefined : accordionStyles.item}
			data-testid={`consent-widget-accordion-item-${row.id}`}
			disabled={row.disabled}
			noStyle
			slotKey="accordion-item.root"
		>
			<Trigger slotKey="accordion.triggerRow">
				<PreferenceItem.Header
					noStyle
					slotKey="accordion.header"
				>
					<PreferenceItem.Title
						className={noStyle ? undefined : accordionStyles.title}
						lang={row.lang === session.text.language ? undefined : row.lang}
						noStyle
						slotKey="accordion.title"
					>
						{row.title}
					</PreferenceItem.Title>
				</PreferenceItem.Header>
				<PreferenceItem.Control
					className={noStyle ? undefined : accordionStyles.control}
					noStyle
					slotKey="accordion.control"
				>
					<Switch
						ref={ref}
						aria-label={row.title}
						checked={row.checked}
						data-inth-control={row.id}
						data-testid={`consent-widget-switch-${row.id}`}
						disabled={row.disabled}
						onCheckedChange={(value: boolean) =>
							session.actions.toggle(row.id, value)
						}
						size="small"
					/>
				</PreferenceItem.Control>
			</Trigger>
			{row.description || row.note || row.children.length > 0 ? (
				<div
					className={noStyle ? undefined : accordionStyles.list}
					data-testid={`consent-widget-nested-${row.id}`}
				>
					{row.description ? (
						<p
							lang={langOf(session, row.descriptionLang)}
							data-testid={`consent-widget-description-${row.id}`}
						>
							{row.description}
						</p>
					) : null}
					{row.note ? (
						<p
							lang={langOf(session, row.noteLang)}
							data-testid={`consent-widget-note-${row.id}`}
						>
							{row.note}
						</p>
					) : null}
					{row.children.map((child: SurfaceRowView) => (
						<SessionRow
							key={child.id}
							row={child}
							noStyle={noStyle}
							Trigger={Trigger}
							Switch={Switch}
						/>
					))}
				</div>
			) : null}
		</PreferenceItem.Root>
	);
};
