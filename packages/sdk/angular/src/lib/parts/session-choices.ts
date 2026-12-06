/**
 * The contract-2 parts the stock Privacy Choices prompt and dialog render
 * from a session's envelope (impl/sdk.md §4.2), as React's `sessionParts`
 * does: the category group and the rights rows, drawn with the same
 * markup contract 1 uses ({@link CategoryGroupBase}, {@link RightsRowBase})
 * from `envelopePanel`. So a contract-2 banner and dialog have contract
 * 1's DOM, classes and test ids; only the words are the pack's.
 *
 * @packageDocumentation
 */

import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	Injectable,
	input,
} from '@angular/core';
import type { Signal } from '@angular/core';
import type { RightOption } from '@inth/sdk/engine';
import type {
	SurfaceSource,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import {
	envelopePanel,
	pressPanelRight,
} from '@inth/sdk/ui/utils/envelope-primitives';
import type {
	EnvelopePanel,
	PanelCategory,
	PanelRight,
	PanelText,
} from '@inth/sdk/ui/utils/envelope-primitives';

import { ConsentSession } from '../shared/consent-session';
import { SessionBinding } from '../shared/session-binding';
import {
	CATEGORY_GROUP_HOST,
	CATEGORY_GROUP_IMPORTS,
	CATEGORY_GROUP_TEMPLATE,
	CategoryGroupBase,
} from './category-group';
import type {
	CategoryGroupCopy,
	CategoryGroupSurface,
	CategoryRowModel,
	RowText,
} from './category-group';
import {
	RIGHTS_ROW_HOST,
	RIGHTS_ROW_IMPORTS,
	RIGHTS_ROW_TEMPLATE,
	RightsRowBase,
	rightsRowTestIds,
} from './sale-rights-row';
import type { RightsRowModel, RightsRowSurface } from './sale-rights-row';

/**
 * The session state the parts under a surface render: the live one, or
 * what the prompt holds while it animates out (its last state with a
 * banner, or the state a choice was pressed in). The prompt provides it
 * and points it at its own; elsewhere it is the session's.
 *
 * @internal
 */
@Injectable()
export class SessionView {
	readonly #session = inject(ConsentSession, { optional: true });
	#source: Signal<SurfaceState | null> | null = null;

	/** The state the parts render, or `null` without a session. */
	readonly state = computed(
		(): SurfaceState | null =>
			(this.#source ?? this.#session?.state)?.() ?? null
	);

	/** Renders the parts from `source` instead of the live state. Call it once, as the surface starts. */
	follow(source: Signal<SurfaceState | null>): void {
		this.#source = source;
	}
}

/** The session state the parts under this surface render. */
const injectViewState =
	function injectViewState(): Signal<SurfaceState | null> {
		const view = inject(SessionView, { optional: true });
		if (view) {
			return view.state;
		}
		const session = inject(ConsentSession, { optional: true });
		return computed(() => session?.state() ?? null);
	};

const rowText = (text: PanelText | null): RowText | null =>
	text ? { dir: text.dir, lang: text.lang, text: text.text } : null;

const NO_COPY: CategoryGroupCopy = {
	alwaysOn: '',
	vendors: () => ({
		onCount: '',
		policyColumn: '',
		policyLink: () => '',
		purposeColumn: '',
		switchColumn: '',
		table: '',
		trigger: '',
		triggerSuffix: '',
		vendorColumn: '',
	}),
};

/** The panel `surface` shows, from `state`. @internal */
export const panelOf = function panelOf(
	state: SurfaceState,
	surface: CategoryGroupSurface
): EnvelopePanel {
	return envelopePanel(
		state,
		surface === 'consent-banner' ? 'banner' : 'dialog'
	);
};

/**
 * The categories {@link SessionCategoryGroup} shows on `surface`; the
 * surface renders the group only when there are any, as React's renders
 * none.
 *
 * @internal
 */
export const sessionCategories = function sessionCategories(
	state: SurfaceState | null,
	surface: CategoryGroupSurface,
	rows: 'settings' | 'first-layer' = 'settings'
): readonly PanelCategory[] {
	if (!state) {
		return [];
	}
	const panel = panelOf(state, surface);
	return rows === 'first-layer' ? panel.firstLayerObjections : panel.categories;
};

/**
 * The envelope's settings rows as the Privacy Choices category group
 * (impl/sdk.md §4.2): the always-on row, each purpose switch with its
 * operation, separate and step switches in its vendor table, then the
 * objection switches. Edits stage in the controller's draft until Save;
 * objection and step switches press at once. A first-layer objection
 * delivers its objection route once visible (§4.6). The host is the
 * group; render it only while {@link sessionCategories} lists rows, with
 * the stale note before it.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: CATEGORY_GROUP_HOST,
	imports: CATEGORY_GROUP_IMPORTS,
	selector: 'div[inth-session-category-group]',
	template: CATEGORY_GROUP_TEMPLATE,
})
export class SessionCategoryGroup extends CategoryGroupBase {
	readonly #state = injectViewState();

	/** The surface whose test ids and look the group takes. */
	readonly surface = input.required<CategoryGroupSurface>();
	/** Records under this source; settings record `dialog`. */
	readonly source = input<SurfaceSource | undefined>(undefined);
	/**
	 * `settings` (default): the always-on row, purpose rows with their
	 * vendor tables, then objection rows. `first-layer`: the banner's own
	 * objection switches.
	 */
	readonly rows = input<'settings' | 'first-layer'>('settings');
	/** Show only this category (its `PanelCategory.key`), as a vendor sheet does. */
	readonly only = input<string | undefined>(undefined);

	/** @internal */
	protected readonly surfaceName = this.surface;

	readonly #panel = computed(() => {
		const state = this.#state();
		return state ? panelOf(state, this.surface()) : null;
	});

	/** @internal */
	protected readonly groupCopy = computed((): CategoryGroupCopy => {
		const panel = this.#panel();
		return panel
			? { alwaysOn: panel.copy.alwaysOn, vendors: panel.copy.vendors }
			: NO_COPY;
	});

	/** @internal */
	protected readonly rowModels = computed((): CategoryRowModel[] => {
		const state = this.#state();
		const panel = this.#panel();
		if (!(state && panel)) {
			return [];
		}
		const source = this.source();
		const actions = source ? state.actions.as(source) : state.actions;
		const listed =
			this.rows() === 'first-layer'
				? panel.firstLayerObjections
				: panel.categories;
		const only = this.only();
		const shown =
			only === undefined ? listed : listed.filter((c) => c.key === only);
		// A first-layer objection presses on the banner's own view.
		const firstLayer = new Set(
			panel.firstLayerObjections.flatMap((c) =>
				c.control ? [c.control.id] : []
			)
		);
		const toggle = (control: string, on: boolean) => {
			if (firstLayer.has(control)) {
				void state.banner?.actions.press(control, { value: on });
			} else {
				actions.toggle(control, on);
			}
		};
		return shown.map((category): CategoryRowModel => {
			const id = category.control?.id;
			const carries = id !== undefined && firstLayer.has(id);
			return {
				alwaysOn: category.alwaysOn,
				carrier: carries ? `objection:${id}` : undefined,
				checked: category.checked,
				control: id,
				description: rowText(category.description),
				disabled: category.disabled,
				key: category.key,
				note: rowText(category.note),
				onToggle: (on: boolean) => {
					if (id !== undefined) {
						toggle(id, on);
					}
				},
				title: rowText(category.title) ?? { text: '' },
				titleText: category.title.text,
				vendors: category.vendors.map((vendor) => ({
					checked: vendor.checked,
					control: vendor.control.id,
					description: vendor.purpose?.text,
					descriptionLang: vendor.purpose?.lang,
					disabled: vendor.disabled,
					id: vendor.key,
					name: rowText(vendor.name) ?? { text: '' },
					onToggle: (on: boolean) => toggle(vendor.control.id, on),
					privacyPolicyUrl: vendor.policyUrl,
					toggleable: true,
				})),
			};
		});
	});
}

/**
 * One of the envelope's right links as a Privacy Choices rights row
 * (§4.2, §10.7): Opt out exercises the right at once; Allow on an
 * exercised right asks for the two-step lift, whose confirmation opens in
 * the row. Pressing Allow again while it is open nudges it, and each
 * recorded choice is announced, as contract 1's row does (RIGHT-04,
 * LAW-04). The host is the row; the surface renders one per
 * `envelopePanel(…).rights` entry and binds it to the right's control
 * (`[inthSessionBind]`).
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		...RIGHTS_ROW_HOST,
		'[attr.data-inth-control]': 'right().control.id',
	},
	hostDirectives: [{ directive: SessionBinding, inputs: ['inthSessionBind'] }],
	imports: RIGHTS_ROW_IMPORTS,
	selector: 'section[inth-session-rights-row]',
	template: RIGHTS_ROW_TEMPLATE,
})
export class SessionRightsRow extends RightsRowBase {
	readonly #session = inject(ConsentSession);
	readonly #state = injectViewState();

	/** The surface it renders on, which prefixes its test ids. */
	readonly surface = input.required<RightsRowSurface>();
	/** The right, from `envelopePanel(…).rights`. */
	readonly right = input.required<PanelRight>();
	/** Records under this source; settings record `dialog`. */
	readonly source = input<SurfaceSource | undefined>(undefined);

	readonly #copy = computed(() => {
		const state = this.#state();
		return state ? panelOf(state, this.surface()).copy : null;
	});

	/** @internal */
	protected readonly model = computed((): RightsRowModel => {
		const right = this.right();
		const copy = this.#copy();
		const exercised = this.#state()?.exercisedText ?? '';
		return {
			allowLabel: copy?.allow ?? '',
			confirm: {
				allow: copy?.confirmAllow ?? '',
				cancel: copy?.confirmCancel ?? '',
				description: copy?.confirmDescription ?? null,
				nudges: right.nudges,
				open: right.confirming,
				title: copy?.confirmTitle ?? '',
			},
			description:
				rowText(right.note) ??
				rowText(right.description) ??
				(right.selected === 'protect' ? { text: exercised } : null),
			groupLabel: right.title.text,
			idKey: `right-${right.key}`.replaceAll(/[^\w-]/gu, '-'),
			locked: right.locked,
			protectLabel: copy?.protect ?? '',
			selected: right.selected,
			testIds: rightsRowTestIds(this.surface(), right.key),
			title: rowText(right.title) ?? { text: '' },
		};
	});

	/** Say what was recorded, and show the dialog's "Saved" cue. */
	#recorded(): void {
		const state = this.#state();
		if (state) {
			this.session().announce(state.slots['announce.saved']);
		}
		this.recorded.emit();
	}

	/** @internal */
	protected press(option: RightOption): void {
		const state = this.#state();
		if (!state) {
			return;
		}
		const right = this.right();
		const source = this.source();
		const actions = source ? state.actions.as(source) : state.actions;
		const asked = right.confirming;
		const press = pressPanelRight(actions, right, option);
		if (press.outcome === 'cancel') {
			// Opt out with the question open: it stays opted out.
			this.#session.cancelOptBackIn();
			return;
		}
		if (press.outcome === 'confirm' && asked) {
			// Asked again with the question open: say it again.
			this.session().announce(this.#copy()?.confirmTitle ?? '');
		}
		// Say "saved" once core has recorded the opt-out, never for a press
		// it refused.
		const { recorded } = press;
		if (recorded) {
			void (async () => {
				if (await recorded) {
					this.#recorded();
				}
			})();
		}
	}

	/** @internal */
	protected confirmAllow(): void {
		void (async () => {
			const result = await this.#session.confirmOptBackIn(
				this.source() ?? 'dialog'
			);
			if (result.ok) {
				this.#recorded();
			}
		})();
	}

	/** @internal */
	protected cancelConfirm(): void {
		this.#session.cancelOptBackIn();
	}
}
