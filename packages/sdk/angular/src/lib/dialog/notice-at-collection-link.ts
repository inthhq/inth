import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
	output,
} from '@angular/core';
import { resolveSafeNoticeHref } from '@inth/sdk/ui/utils/envelope-surface';

import { ConsentManager } from '../core/consent-manager';
import { ConsentSession } from '../shared/consent-session';
import { SessionBinding } from '../shared/session-binding';

/**
 * Footer link for a policy's Notice at Collection (such as California's
 * CCPA notice). Mounts the `noticeAtCollection` carrier so seeing the link
 * delivers the notice without a blocking banner.
 *
 * @example
 * ```html
 * <inth-notice-at-collection-link />
 * ```
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { '[style.display]': "'contents'" },
	imports: [SessionBinding],
	selector: 'inth-notice-at-collection-link',
	template:
		'@if (notice(); as notice) {' +
		'<a [attr.class]="rootClass() ?? null" [attr.href]="resolvedHref()" data-inth-carrier="noticeAtCollection" [attr.data-inth-control]="notice.id" [attr.data-testid]="testId()" [inthSessionBind]="notice.id" [inthSessionCarrier]="\'noticeAtCollection\'" [inthSessionLabel]="notice" [inthSessionLabelText]="label()" (click)="press($event)"></a>' +
		'}',
})
export class NoticeAtCollectionLink {
	readonly #consent = inject(ConsentManager, { optional: true });
	readonly #session = inject(ConsentSession);

	/** A class for the link. */
	readonly rootClass = input<string | undefined>(undefined);

	/** Optional URL override; defaults to the session's resolved notice URL. */
	readonly href = input<string | undefined>(undefined);

	/**
	 * Fires on a click, before the link records the press. Call
	 * `$event.preventDefault()` to stop it.
	 */
	readonly linkClick = output<MouseEvent>();

	/** @internal */
	protected readonly notice = computed(
		() => this.#session.state().persistent.noticeAtCollection ?? null
	);

	/**
	 * The link's label: a slot the pack sent empty reads as the notice's
	 * title, as the first paint reads it.
	 *
	 * @internal
	 */
	protected readonly label = computed(() => {
		const notice = this.notice();
		return notice
			? this.#session.state().text.persistentLinkLabelOf(notice)
			: null;
	});

	/** @internal */
	protected readonly resolvedHref = computed(() =>
		resolveSafeNoticeHref(
			this.href(),
			this.#session.state().noticeHref,
			this.#consent?.legalLinks()?.privacyPolicy?.href
		)
	);

	/** @internal */
	protected readonly testId = computed(() => {
		const notice = this.notice();
		return notice ? `consent-control-${notice.id}` : null;
	});

	/** @internal */
	protected press(event: MouseEvent): void {
		this.linkClick.emit(event);
		const notice = this.notice();
		if (event.defaultPrevented || !notice) {
			return;
		}
		void this.#session.press(notice.id, { source: 'widget' });
	}
}
