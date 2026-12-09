import { connectSnapshotState, settleAll } from './connect-consent-integration';
import type {
	AnalyticsIntegrationOptions,
	ConsentIntegration,
} from './connect-consent-integration';

/** The AppLovin MAX functions supplied by the app. No vendor dependency is loaded. */
export interface AppLovinMaxClient {
	/** Call AppLovin MAX `setHasUserConsent`. */
	setHasUserConsent: (hasConsent: boolean) => void | Promise<void>;
	/** Call AppLovin MAX `setDoNotSell`. */
	setDoNotSell: (doNotSell: boolean) => void | Promise<void>;
}

/** Options for {@link connectAppLovinMax}. AppLovin MAX follows marketing, opt-out and GPP state. */
export type AppLovinMaxOptions = Pick<
	AnalyticsIntegrationOptions,
	'client' | 'onError'
>;

/**
 * Keep AppLovin MAX privacy flags (`setHasUserConsent` and `setDoNotSell`) in
 * sync with native consent, opt-out and GPP state.
 *
 * `hasUserConsent` is `true` only while `marketing` is granted. `doNotSell` is
 * `true` while `marketing` is pending or denied, whenever `snapshot.optOut` is
 * present, when a GPP string is active alongside GPC, or after disconnecting.
 *
 * @param applovin - App-owned wrapper around the AppLovin MAX SDK.
 * @param options - Error handler and optional native client.
 * @returns An app-lifetime connection.
 */
export const connectAppLovinMax = (
	applovin: AppLovinMaxClient,
	options: AppLovinMaxOptions
): ConsentIntegration =>
	connectSnapshotState(
		options,
		['marketing'],
		(reader) => {
			if (!reader.connected) {
				return { doNotSell: true, hasUserConsent: false };
			}
			const hasUserConsent = reader.isAllowed('marketing');
			const optOutHonored = reader.snapshot.optOut !== null;
			const gppGpcOptOut =
				reader.snapshot.gppString !== null &&
				reader.snapshot.privacySignals.gpc.active;
			const doNotSell = !hasUserConsent || optOutHonored || gppGpcOptOut;
			if (!doNotSell) {
				reader.recordGrant('applovin:sell');
			}
			return { doNotSell, hasUserConsent };
		},
		async (current, previous) => {
			const state = current();
			const restrict = async (target: {
				readonly hasUserConsent: boolean;
				readonly doNotSell: boolean;
			}) => {
				const calls: (() => void | Promise<void>)[] = [];
				if (!target.hasUserConsent) {
					calls.push(() => applovin.setHasUserConsent(false));
				}
				if (target.doNotSell) {
					calls.push(() => applovin.setDoNotSell(true));
				}
				await settleAll(calls);
				return target;
			};
			if (state.hasUserConsent && !state.doNotSell) {
				await applovin.setDoNotSell(false);
				const now = current();
				if (now.hasUserConsent && !now.doNotSell) {
					await applovin.setHasUserConsent(true);
					const after = current();
					if (!after.hasUserConsent || after.doNotSell) {
						return restrict(after);
					}
					return after;
				}
				return restrict(now);
			}
			if (state.hasUserConsent) {
				await applovin.setDoNotSell(true);
				const now = current();
				if (!now.hasUserConsent) {
					await applovin.setHasUserConsent(false);
					return now;
				}
				if (previous?.hasUserConsent !== true) {
					await applovin.setHasUserConsent(true);
					const after = current();
					if (!after.hasUserConsent) {
						await applovin.setHasUserConsent(false);
						return after;
					}
				}
				return now;
			}
			await settleAll([
				() => applovin.setHasUserConsent(false),
				() => applovin.setDoNotSell(true),
			]);
			return state;
		}
	);
