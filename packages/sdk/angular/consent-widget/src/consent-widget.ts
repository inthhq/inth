import { NgTemplateOutlet } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	ElementRef,
	effect,
	inject,
	input,
	PendingTasks,
	signal,
	untracked,
} from '@angular/core';
import {
	ConsentButton,
	ConsentManager,
	ConsentSession,
	ConsentStyles,
	ConsentTheme,
	SURFACE_SCOPES,
	ɵBranding as Branding,
	ɵNoStyleScope as NoStyleScope,
	ɵPolicyActions as PolicyActions,
	ɵresolveNoStyle as resolveNoStyle,
	ɵSessionBinding as SessionBinding,
} from '@inth/angular';
import {
	PreferenceItem,
	PreferenceItemControl,
	PreferenceItemHeader,
	PreferenceItemTitle,
	Switch,
	SwitchControl,
	SwitchThumb,
} from '@inth/angular/primitives';
import type { SaveUISource } from '@inth/sdk/engine';
import accordionStyles from '@inth/sdk/ui/styles/components/accordion';
import managerStyles from '@inth/sdk/ui/styles/components/consent-manager';
import switchStyles from '@inth/sdk/ui/styles/components/switch';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import type { ConsentActionKey } from '@inth/sdk/ui/theme';
import { resolveStyles, toStyleAttributeValue } from '@inth/sdk/ui/utils';

import { WIDGET_SHEETS } from './widget-sheets';

/**
 * The widget's root element and everything in it, rendered from the policies
 * session's envelope.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[attr.dir]': 'sessionState().text.dir',
		'[attr.lang]': 'sessionState().text.language ?? null',
		'[attr.style]': 'styleOf(rootStyle())',
		'[class]': "rootStyle().className || ''",
	},
	imports: [
		Branding,
		ConsentButton,
		NgTemplateOutlet,
		PolicyActions,
		PreferenceItem,
		PreferenceItemControl,
		PreferenceItemHeader,
		PreferenceItemTitle,
		SessionBinding,
		Switch,
		SwitchControl,
		SwitchThumb,
	],
	providers: [NoStyleScope],
	selector: 'div[data-testid="consent-widget-root"]',
	template: `<div
			[class]="accordionStyle().className || ''"
			[attr.style]="styleOf(accordionStyle())"
			data-testid="consent-widget-accordion"
		>
			@for (row of sessionRows(); track row.id) {
				<ng-container
					[ngTemplateOutlet]="sessionRow"
					[ngTemplateOutletContext]="{ $implicit: row }"
				/>
			}
		</div>

		<div
			inth-policy-actions
			[actionGroups]="actionGroups()"
			[primaryActions]="primaryActions()"
			[shouldFillActions]="false"
			[direction]="'row'"
			[noStyle]="resolvedNoStyle()"
			[footerClassName]="footerStyle().className || ''"
			[footerStyle]="styleOf(footerStyle()) ?? undefined"
			[groupClassName]="footerGroupStyle().className || ''"
			[groupStyle]="styleOf(footerGroupStyle()) ?? undefined"
			[footerTestId]="'consent-widget-footer'"
			[groupTestId]="'consent-widget-footer-sub-group'"
			[equalActions]="equalActions()"
			[action]="actionButton"
		>
			@if (sessionState().staleNote; as stale) {
				<output
					[class]="resolvedNoStyle() ? '' : linkClasses().note"
					data-testid="consent-dialog-stale"
					>{{ stale }}</output
				>
			}
			@if (sessionLinks(); as links) {
				<div data-testid="consent-dialog-links">
					@for (
						entry of links.rights;
						track entry.control.id + ':' + (entry.right ?? '')
					) {
						<span [class]="resolvedNoStyle() ? '' : linkClasses().right">
							<button
								type="button"
								[class]="resolvedNoStyle() ? '' : linkClasses().rightLink"
								data-action="right"
								[attr.data-right]="entry.right ?? null"
								[attr.data-inth-control]="entry.control.id"
								[attr.data-inth-rights]="rights()"
								[attr.data-testid]="
									'consent-banner-right-link-' + entry.control.id
								"
								[inthSessionBind]="entry.control.id"
								[inthSessionLabel]="entry.control"
								(click)="
									session.pressRight(entry.control.id, 'settings', entry.right)
								"
							></button>
							@if (entry.exercised) {
								<output
									[attr.data-testid]="
										'consent-control-status-' + entry.control.id
									"
									>{{ ' ' + links.exercisedText }}</output
								>
								<button
									type="button"
									[class]="resolvedNoStyle() ? '' : linkClasses().textButton"
									[attr.data-testid]="
										'consent-control-lift-' + (entry.right ?? entry.control.id)
									"
									[attr.aria-disabled]="entry.liftNote ? true : null"
									[attr.aria-describedby]="
										entry.liftNote
											? 'consent-lift-note-' + (entry.right ?? entry.control.id)
											: null
									"
									(click)="session.lift(entry.control.id, entry.right)"
								>
									{{ links.liftText }}
								</button>
								<!-- Held by a live signal: shown, not pressable, and it says why. -->
								@if (entry.liftNote; as liftNote) {
									<span
										[attr.id]="
											'consent-lift-note-' + (entry.right ?? entry.control.id)
										"
										[class]="resolvedNoStyle() ? '' : linkClasses().note"
										[attr.data-testid]="
											'consent-control-lift-note-' +
											(entry.right ?? entry.control.id)
										"
										>{{ ' ' + liftNote }}</span
									>
								}
							}
						</span>
					}
					@if (links.confirm; as confirm) {
						<output
							role="alert"
							[class]="resolvedNoStyle() ? '' : linkClasses().confirm"
							[attr.data-deadline]="confirm.at"
							data-testid="consent-widget-confirm-lift"
							>{{ links.confirmText + ' '
							}}<time [attr.datetime]="confirm.at">{{ confirm.time }}</time
							><button
								type="button"
								[class]="resolvedNoStyle() ? '' : linkClasses().textButton"
								data-testid="consent-widget-confirm-lift-yes"
								(click)="session.confirmLift()"
							>
								{{ links.confirmYesText }}</button
							><button
								type="button"
								[class]="resolvedNoStyle() ? '' : linkClasses().textButton"
								data-testid="consent-widget-confirm-lift-cancel"
								(click)="session.cancelLift()"
							>
								{{ links.cancelText }}
							</button></output
						>
					}
				</div>
			}
		</div>
		<ng-template
			#sessionRow
			let-row
		>
			<div
				inthPreferenceItem
				[class]="resolvedNoStyle() ? '' : accordion.item || ''"
				[disabled]="row.disabled"
				[noStyle]="true"
				[attr.data-testid]="'consent-widget-accordion-item-' + row.id"
			>
				<div [class]="resolvedNoStyle() ? '' : accordion.triggerRow || ''">
					<div inthPreferenceItemHeader>
						<h3
							inthPreferenceItemTitle
							[class]="resolvedNoStyle() ? '' : accordion.title || ''"
							[attr.lang]="
								row.lang === sessionState().text.language ? null : row.lang
							"
						>
							{{ row.title }}
						</h3>
					</div>
					<div
						inthPreferenceItemControl
						[class]="resolvedNoStyle() ? '' : accordion.control || ''"
					>
						<button
							inthSwitch
							[attr.aria-label]="row.title"
							[checked]="row.checked"
							(checkedChange)="session.toggle(row.id, $event)"
							[disabled]="row.disabled"
							[class]="toggleStyle().className || ''"
							[attr.style]="styleOf(toggleStyle())"
							[attr.data-size]="resolvedNoStyle() ? null : 'small'"
							[attr.data-inth-control]="row.id"
							[attr.data-testid]="'consent-widget-switch-' + row.id"
							[inthSessionBind]="row.id"
						>
							<span
								inthSwitchControl
								[class]="resolvedNoStyle() ? '' : switches.track"
							>
								<span
									inthSwitchThumb
									[class]="resolvedNoStyle() ? '' : switches.thumb"
								></span>
							</span>
						</button>
					</div>
				</div>
				@if (row.description || row.note || row.children.length > 0) {
					<div
						[class]="resolvedNoStyle() ? '' : accordion.list || ''"
						[attr.data-testid]="'consent-widget-nested-' + row.id"
					>
						@if (row.description) {
							<p
								[attr.lang]="otherLang(row.descriptionLang)"
								[attr.data-testid]="'consent-widget-description-' + row.id"
							>
								{{ row.description }}
							</p>
						}
						@if (row.note) {
							<p
								[attr.lang]="otherLang(row.noteLang)"
								[attr.data-testid]="'consent-widget-note-' + row.id"
							>
								{{ row.note }}
							</p>
						}
						@for (child of row.children; track child.id) {
							<ng-container
								[ngTemplateOutlet]="sessionRow"
								[ngTemplateOutletContext]="{ $implicit: child }"
							/>
						}
					</div>
				}
			</div>
		</ng-template>
		<ng-template
			#actionButton
			let-action
			let-primary="primary"
		>
			@switch (action) {
				@case ('reject') {
					<button
						inth-consent-button
						[action]="'reject'"
						[variant]="appearance('reject', primary).variant"
						[mode]="appearance('reject', primary).mode"
						data-action="reject"
						data-testid="consent-widget-reject-button"
					>
						{{ actionText('reject') }}
					</button>
				}
				@case ('accept') {
					<button
						inth-consent-button
						[action]="'accept'"
						[variant]="appearance('accept', primary).variant"
						[mode]="appearance('accept', primary).mode"
						data-action="accept"
						data-testid="consent-widget-footer-accept-all-button"
					>
						{{ actionText('accept') }}
					</button>
				}
				@case ('save') {
					<button
						inth-consent-button
						[action]="'save'"
						[variant]="appearance('save', primary).variant"
						[mode]="appearance('save', primary).mode"
						data-action="save"
						data-testid="consent-widget-footer-save-button"
					>
						{{ actionText('save') }}
					</button>
				}
			}
		</ng-template>

		@if (showBranding()) {
			<a
				inth-branding
				[surface]="'widget'"
			></a>
		}`,
})
export class ConsentWidgetRoot {
	/** @internal */
	protected readonly consent = inject(ConsentManager);
	readonly #theme = inject(ConsentTheme);
	readonly #styles = inject(ConsentStyles);
	/** @internal */
	protected readonly session = inject(ConsentSession);

	readonly noStyle = input<boolean | undefined>(undefined);
	readonly rootClass = input<string | undefined>(undefined);
	readonly uiSource = input<SaveUISource>('widget');

	/** @internal */
	protected readonly accordion = accordionStyles;
	/** @internal */
	protected readonly manager = managerStyles;
	/** @internal */
	protected readonly switches = switchStyles;
	/** @internal */
	protected readonly linkClasses = signal({
		confirm: '',
		note: '',
		right: '',
		rightLink: '',
		textButton: '',
	});
	readonly #pendingTasks = inject(PendingTasks);
	#linkClassesLoaded = false;

	/** @internal */
	protected readonly resolvedNoStyle = resolveNoStyle(this.noStyle);
	/** @internal */
	protected readonly sessionState = this.session.state;
	/** @internal */
	protected readonly sessionRows = computed(() => this.sessionState().rowViews);
	/** @internal */
	protected readonly sessionLabels = computed(
		(): Partial<Record<string, string>> => this.sessionState().labels
	);

	/** @internal */
	protected actionText(action: string): string {
		return this.sessionLabels()[action] ?? '';
	}

	/** @internal */
	protected otherLang(lang: string | undefined): string | null {
		return lang === undefined || lang === this.sessionState().text.language
			? null
			: lang;
	}

	/** @internal */
	protected readonly rights = computed(() =>
		this.session
			.rightControls()
			.flatMap((c) => c.rights ?? [])
			.join(' ')
	);

	/** @internal */
	protected readonly sessionLinks = computed(() => {
		const state = this.sessionState();
		if (state.rightEntries.length === 0 && !state.confirm) {
			return null;
		}
		const { confirm } = state;
		const deadline = confirm ? new Date(confirm.deadline) : null;
		return {
			cancelText: state.cancelText,
			confirm: deadline && {
				at: deadline.toISOString(),
				time: deadline.toLocaleTimeString(state.text.language, {
					hour: '2-digit',
					minute: '2-digit',
				}),
			},
			confirmText: state.confirmText,
			confirmYesText: state.confirmYesText,
			exercisedText: state.exercisedText,
			liftText: state.liftText,
			rights: state.rightEntries,
		};
	});

	/** @internal */
	protected readonly rootStyle = computed(() =>
		resolveStyles(
			'consentWidget',
			this.#theme.theme(),
			{
				baseClassName: managerStyles.manager,
				className: this.rootClass(),
			},
			this.resolvedNoStyle()
		)
	);
	/** @internal */
	protected readonly footerStyle = computed(() =>
		this.#slot('consentWidgetFooter', managerStyles.footer)
	);
	/** @internal */
	protected readonly accordionStyle = computed(() =>
		this.#slot('consentWidgetAccordion', accordionStyles.list)
	);
	/** @internal */
	protected readonly toggleStyle = computed(() =>
		this.#slot('toggle', switchStyles.root)
	);
	/** @internal */
	protected readonly footerGroupStyle = computed(() =>
		this.#slot('consentWidgetFooterSubGroup', undefined)
	);

	/** @internal */
	protected readonly actionGroups = computed(
		() => this.sessionState().settings?.actionGroups ?? []
	);
	/** @internal */
	protected readonly primaryActions = computed(
		() => this.sessionState().settings?.primaryActions ?? []
	);
	/** @internal */
	protected readonly equalActions = computed(
		(): readonly string[] => this.sessionState().settings?.equal ?? []
	);

	/** @internal */
	protected appearance(action: ConsentActionKey, primary: boolean) {
		const theme = this.#theme.theme();
		const equal = this.equalActions();
		const [lead] = equal;
		if (lead === undefined || !equal.includes(action)) {
			return resolveActionAppearance(theme, action, primary);
		}
		const look = resolveActionAppearance(
			theme,
			lead as ConsentActionKey,
			this.primaryActions().includes(lead as ConsentActionKey)
		);
		return {
			mode: look.mode,
			variant: look.variant === 'primary' ? 'primary' : 'neutral',
		} as const;
	}

	/** @internal */
	protected readonly showBranding = computed(
		() => this.consent.branding() !== 'none'
	);

	constructor() {
		const element = inject<ElementRef<Element>>(ElementRef).nativeElement;
		effect((onCleanup) => onCleanup(this.session.bind('surface', element)));
		effect(() => {
			if (
				this.#linkClassesLoaded ||
				(this.sessionLinks() === null && !this.sessionState().staleNote)
			) {
				return;
			}
			this.#linkClassesLoaded = true;
			untracked(() => {
				void this.#pendingTasks.run(async () => {
					const [dialogMod, surfaceMod] = await Promise.all([
						import('@inth/sdk/ui/styles/components/consent-dialog'),
						import('@inth/sdk/ui/styles/components/consent-surface'),
					]);
					this.linkClasses.set({
						confirm: dialogMod.default.confirm ?? '',
						note: dialogMod.default.note ?? '',
						right: dialogMod.default.right ?? '',
						rightLink: surfaceMod.default.rightLink ?? '',
						textButton: dialogMod.default.textButton ?? '',
					});
				});
			});
		});
		effect(() => {
			this.#styles.ensure(
				WIDGET_SHEETS,
				this.resolvedNoStyle(),
				SURFACE_SCOPES.dialog
			);
		});
	}

	/** @internal */
	protected styleOf(style: { style?: unknown }): string | null {
		return (
			toStyleAttributeValue(
				style.style as Parameters<typeof toStyleAttributeValue>[0]
			) ?? null
		);
	}

	#slot(
		key: Parameters<typeof resolveStyles>[0],
		baseClassName: string | undefined
	) {
		const noStyle = this.resolvedNoStyle();
		return resolveStyles(
			key,
			this.#theme.theme(),
			{ baseClassName, noStyle },
			noStyle
		);
	}
}

/**
 * The preference center: renders the policies session's settings controls
 * (switches, nested service controls, rights links and footer actions).
 *
 * @example
 * ```html
 * <inth-consent-widget />
 * ```
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { style: 'display: contents' },
	imports: [ConsentWidgetRoot],
	selector: 'inth-consent-widget',
	template: `@if (hasSettings()) {
		<div
			data-testid="consent-widget-root"
			[noStyle]="noStyle()"
			[rootClass]="rootClass()"
		></div>
	}`,
})
export class ConsentWidget {
	readonly #session = inject(ConsentSession);
	/** @internal */
	protected readonly hasSettings = computed(
		() => this.#session.state().settings !== null
	);

	/** Drop the stock classes. Defaults to the provider's `noStyle`. */
	readonly noStyle = input<boolean | undefined>(undefined);
	/** Extra class for the widget's root element. */
	readonly rootClass = input<string | undefined>(undefined);
}
