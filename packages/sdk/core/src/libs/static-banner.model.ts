/**
 * The static banner a client-rendered page's `index.html` carries, and the
 * inline script that decides whether to show it.
 *
 * `consentManifest()` renders the stock banner at build time, for the
 * manifest's choice policy, and puts it in `index.html` hidden. The page's
 * inline `/v1/consent/init` prefetch answers long before the app's JavaScript has run;
 * when the answer names the same policy, language, branding and banner copy,
 * and the visitor has no stored choice, this script shows the banner. Any
 * other answer removes it, and the app renders its banner as before. The
 * app's banner takes the static one's place when it renders.
 *
 * @packageDocumentation
 * @internal
 */

import {
	PREFETCH_WINDOW_KEY,
	STATIC_BANNER_ATTR,
	STATIC_BANNER_STATE_KEY,
} from './page-globals';
import { STORED_NAMES_CHECK, UNSETTLED_OUTBOX_CHECK } from './storage-keys';

export { STATIC_BANNER_ATTR };

/** What the reveal script compares the `/v1/consent/init` answer with. @internal */
export interface StaticBannerKey {
	/** `policyResolution.fingerprints.policy` of the rendered policy. */
	policy: string;
	/**
	 * `policyResolution.fingerprints.presentation` of the rendered policy:
	 * the layout its `surface` asks for. Two packs with the same behavior
	 * and different layouts must not share a static banner. `null` or
	 * absent when the policy has no `surface`.
	 */
	presentation?: string | null;
	/** `translations.language` the banner was rendered in. */
	language: string;
	/** `branding` the banner was rendered with. */
	branding: string | null;
	/** {@link staticBannerCopyHash} of the rendered copy. */
	copy: number;
}

/**
 * Whether a wire policy's `surface` asks for a layout, as ES5 source: what
 * `canonicalizePolicySurface` leaves non-empty, which is the check the
 * client's wire reader makes before it requires a presentation
 * fingerprint. A container, an edge style beside no container, or a
 * blocking constraint other than `allowed` and the one the rule implies.
 * An implied-only surface such as `{ blocking: 'forbidden' }` on an
 * opt-out rule asks for nothing, so it keeps the banner.
 *
 * Kept in step with `canonicalizePolicySurface` by a parity test.
 * @internal
 */
export const SURFACE_LAYOUT_CHECK =
	"function(o){var u=o&&o.surface,b;if(!u||typeof u!=='object')return false;if(u.container!==undefined||u.edgeStyle!==undefined)return true;b=u.blocking;return b!==undefined&&b!=='allowed'&&b!==(o.prompt==='choice'&&o.model!=='opt-out'?'allowed':'forbidden')}";

/** The copy the stock choice banner renders, in a fixed order. */
const COPY_PATHS = [
	['cookieBanner', 'title'],
	['cookieBanner', 'description'],
	['common', 'acceptAll'],
	['common', 'rejectAll'],
	['common', 'customize'],
	['common', 'securedBy'],
] as const;

/**
 * FNV-1a over the banner copy, as the reveal script computes it from the
 * `/v1/consent/init` translations.
 *
 * @param translations - `translations.translations` of a `/v1/consent/init` answer.
 * @returns An unsigned 32-bit hash.
 * @internal
 */
export const staticBannerCopyHash = function staticBannerCopyHash(
	translations: unknown
): number {
	const source = COPY_PATHS.map(([group, key]) => {
		const value = (
			(translations as Record<string, Record<string, unknown> | undefined>)?.[
				group
			] ?? {}
		)[key];
		return typeof value === 'string' ? value : '';
	}).join('\n');
	let hash = 2_166_136_261;
	for (let index = 0; index < source.length; index += 1) {
		// oxlint-disable-next-line no-bitwise -- FNV-1a, as the inline script computes it.
		hash = Math.imul(hash ^ source.charCodeAt(index), 16_777_619) >>> 0;
	}
	return hash;
};

/** What the schema-3 reveal script compares the `/v1/consent/init` answer with. @internal */
export interface V3StaticBannerKey {
	/** `policy.hash` of the rendered schema-3 policy. */
	policy: string;
	/** `wording.language` the banner was rendered in. */
	language: string;
	/** `wording.templateSet` hash the banner copy was rendered from. */
	templateSet: string;
	/** `branding` the banner was rendered with. */
	branding: string | null;
}

/**
 * Source of the inline script that follows a schema-3 static banner.
 * Shows the banner when the prefetched schema-3 `/v1/consent/init` answers
 * with the same policy hash, wording language, wording templateSet and
 * branding, nothing is stored under the consent storage keys and the
 * outbox holds no act (`UNSETTLED_OUTBOX_CHECK`); otherwise removes it.
 *
 * @internal
 */
export const buildV3StaticBannerScript = function buildV3StaticBannerScript(
	key: V3StaticBannerKey,
	stored: readonly string[]
): string {
	const config = JSON.stringify({
		b: key.branding,
		f: key.policy,
		k: stored,
		l: key.language,
		t: key.templateSet,
	});
	return `(function(w,d,p){var e=d.currentScript,b=e&&e.previousElementSibling,m,k,o,H=${STORED_NAMES_CHECK},O=${UNSETTLED_OUTBOX_CHECK};function M(u,i){var h=w['${STATIC_BANNER_STATE_KEY}'];if(typeof h==='function')h(u,i);else w['${STATIC_BANNER_STATE_KEY}']={s:u,i:i}}function x(){b&&b.parentNode&&b.parentNode.removeChild(b);M('rejected')}function s(){return H(p.k)||O()}if(!b||!b.hasAttribute('${STATIC_BANNER_ATTR}'))b=d.querySelector('[${STATIC_BANNER_ATTR}]');if(!b)return;if(s())return x();m=w['${PREFETCH_WINDOW_KEY}'];for(k in m)if(o){o=0;break}else o=m[k];if(!o)return x();o.promise.then(function(r){var i=r&&r.init,q=i&&i.policy,g=i&&i.wording,c=false;try{c=w.navigator&&w.navigator.globalPrivacyControl===true}catch{}if(b.parentNode&&i&&i.schema===3&&q&&q.hash===p.f&&!(c&&q.signals&&q.signals.length)&&g&&g.language===p.l&&g.templateSet===p.t&&(i.branding||'inth')===(p.b||'inth')&&!s()){b.hidden=false;b.setAttribute('data-inth-visible','true');M('matched',i)}else x()},x)})(window,document,${config})`;
};

/**
 * Source of the inline script that follows the static banner. It shows the
 * banner when the page's prefetched `/v1/consent/init` names the banner's policy,
 * presentation, language, branding and copy, nothing is stored under the consent
 * storage keys and the outbox holds no act (`UNSETTLED_OUTBOX_CHECK`);
 * otherwise it removes it. A stored choice removes it before
 * `/v1/consent/init` answers, so a returning visitor never sees it. An
 * answer whose policy has a `surface` but no presentation fingerprint is
 * incomplete: the client reader rejects it, so the banner goes too.
 *
 * Plain ES5 apart from `Promise`, which the prefetch script already uses.
 * Must directly follow the banner's wrapper element.
 *
 * @param key - What the rendered banner shows.
 * @param stored - Names that hold a choice or a notice dismissal
 * (`storedChoiceNames`).
 * @returns Script source, without the `<script>` tag.
 * @internal
 */
export const buildStaticBannerScript = function buildStaticBannerScript(
	key: StaticBannerKey,
	stored: readonly string[]
): string {
	const config = JSON.stringify({
		b: key.branding,
		c: key.copy,
		f: key.policy,
		k: stored,
		l: key.language,
		p: key.presentation ?? null,
		x: COPY_PATHS,
	});
	return `(function(w,d,p){var e=d.currentScript,b=e&&e.previousElementSibling,m,k,o,H=${STORED_NAMES_CHECK},O=${UNSETTLED_OUTBOX_CHECK},U=${SURFACE_LAYOUT_CHECK};function x(){b&&b.parentNode&&b.parentNode.removeChild(b)}function s(){return H(p.k)||O()}function h(t){var v=p.x.map(function(a){var g=t&&t[a[0]],y=g&&g[a[1]];return typeof y==='string'?y:''}).join('\\n'),n=2166136261,i;for(i=0;i<v.length;i++)n=Math.imul(n^v.charCodeAt(i),16777619)>>>0;return n}if(!b||!b.hasAttribute('${STATIC_BANNER_ATTR}'))return;if(s())return x();m=w['${PREFETCH_WINDOW_KEY}'];for(k in m)if(o){o=0;break}else o=m[k];if(!o)return x();o.promise.then(function(r){var i=r&&r.init,q=i&&i.policyResolution,t=i&&i.translations;if(b.parentNode&&q&&q.status==='matched'&&q.fingerprints&&q.fingerprints.policy===p.f&&(q.fingerprints.presentation||null)===p.p&&!(!q.fingerprints.presentation&&U(q.policy))&&t&&t.language===p.l&&(i.branding||null)===p.b&&!i.gvl&&!i.gvlReference&&!(i.vendors&&i.vendors.length)&&!(i.customVendors&&i.customVendors.length)&&h(t.translations)===p.c&&!s())b.hidden=false;else x()},x)})(window,document,${config})`;
};
