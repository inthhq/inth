import { connectSnapshotState, settleAll } from './connect-consent-integration';
import type {
	AnalyticsIntegrationOptions,
	ConsentIntegration,
} from './connect-consent-integration';

/** The AppLovin MAX functions supplied by the app. No vendor dependency is loaded. */
export interface AppLovinMaxClient {
	/** Call `AppLovinMAX.setHasUserConsent`. */
	setHasUserConsent: (hasConsent: boolean) => void | Promise<void>;
	/** Call `AppLovinMAX.setDoNotSell`. */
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
 * `true` while `marketing` is pending or denied, whenever an opt-out right or
 * GPC signal is honored (`client.getOptOutState().honored` or
 * `snapshot.optOut !== null`), when a GPP string is active alongside GPC, or
 * after disconnecting. When allowing ads, `setDoNotSell(false)` runs before
 * `setHasUserConsent(true)`. When restricting, `setHasUserConsent(false)` runs
 * before `setDoNotSell(true)`, and both run even if the first fails.
 *
 * In the EEA, UK and Switzerland, AppLovin MAX reads `IABTCF_*` keys written by
 * Inth's native core under an IAB TCF policy; `setHasUserConsent` does not
 * replace a TC string. Under a US GPP policy, Inth's native core also writes
 * `IABGPP_*` keys. This helper does not request or set ATT.
 *
 * @param applovin - App-owned wrapper around `react-native-applovin-max`.
 * @param options - Error handler and optional native client.
 * @returns An app-lifetime connection. Await `ready` before initializing ads.
 * @example
 * ```ts
 * const consent = connectAppLovinMax(applovinClient, { onError: reportError });
 * await consent.ready;
 * ```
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
			const optOutHonored =
				reader.client.getOptOutState().honored ||
				reader.snapshot.optOut !== null;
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
