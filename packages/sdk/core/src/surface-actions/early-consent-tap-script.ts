/**
 * The inline script a server-rendered banner runs before hydration. Apart
 * from the replay, so the banner's bundle carries the script text and the
 * runtime's does not. The names it shares with the runtime are in
 * `../libs/page-globals`.
 */

import {
	EARLY_TAP_HOLD_PRESSES_KEY,
	EARLY_TAP_NOTIFY_KEY,
	EARLY_TAP_ROOT,
	EARLY_TAP_STYLE_ID,
	EARLY_TAPS_WINDOW_KEY,
	PENDING_TAP_KEY,
} from '../libs/page-globals';

/**
 * Attribute on a banner button whose click the stock action does not
 * decide, such as one with its own `onClick`. Set to `off`, the script
 * leaves that button's taps alone instead of replaying a choice its
 * handler might refuse. @internal
 */
export const EARLY_TAP_OPT_OUT = 'data-early-tap';

/**
 * Source of the inline script a server-rendered banner puts before its
 * markup. Render it in a `<script>` element (with the page's CSP nonce, if
 * any) only in HTML the browser parses, such as server HTML or an Astro
 * server island: a script set through `innerHTML` never runs.
 *
 * Plain ES5 with no dependencies, because it runs before any bundle. It
 * captures clicks on `[data-action]` inside the stock banner root, skips
 * buttons marked with {@link EARLY_TAP_OPT_OUT} and the IAB banner (its choice needs the CMP's TC string), and copies its own
 * nonce to the hiding `<style>` so a nonce-based style policy allows it.
 * It adds that style on any held tap that finds it missing from the
 * document, so a retry tap hides a banner a failed load brought back.
 * With more than one banner on the page it holds nothing: the queue is
 * shared, so the first banner to hydrate would claim a tap on another.
 * After each recorded tap it calls the queue's
 * {@link EARLY_TAP_NOTIFY_KEY} function, when a deferred root set one.
 *
 * While a deferred root sets {@link EARLY_TAP_HOLD_PRESSES_KEY}, presses on
 * those buttons (pointer, mouse and touch down and up) stop there too. Its
 * banner cannot hydrate before the engine loads, and React would try to
 * hydrate it synchronously at each press, inside the tap's task. Once the
 * banner's code has loaded that hydration is wanted, so the root clears it.
 *
 * @internal
 */
const earlyConsentTapScript = (pendingTap: boolean): string =>
	`(function(w,d,k){if(w[k])return;var q=[],s,c=d.currentScript,n=c&&c.nonce,R='${EARLY_TAP_ROOT}',E=['click','pointerdown','pointerup','mousedown','mouseup','touchstart','touchend'];function g(e){var t=e.target,b=t&&t.closest&&t.closest(R+' [data-action]'),a=b&&b.getAttribute('data-action'),r;if(a==='right')a=b.getAttribute('data-right')==='opt-out'&&b.getAttribute('data-opt-out-variant')!=='privacy-choices'?'opt-out':'customize';if(!/^(accept|reject|dismiss|customize|opt-out|close)$/.test(a)||b.getAttribute('${EARLY_TAP_OPT_OUT}')==='off')return;r=b.closest(R);if(r.getAttribute('data-model')==='iab'||d.querySelectorAll(R).length>1)return;return[a,r]}function h(e){var x=g(e);if(!x)return;if(e.type!=='click'){if(w[k].${EARLY_TAP_HOLD_PRESSES_KEY})e.stopImmediatePropagation();return}e.stopImmediatePropagation();q.push({action:x[0],at:Date.now(),model:x[1].getAttribute('data-model'),prompt:x[1].getAttribute('data-prompt')});if(x[0]!=='customize')A();if(w[k].${EARLY_TAP_NOTIFY_KEY})w[k].${EARLY_TAP_NOTIFY_KEY}()}function A(){if(!d.getElementById('${EARLY_TAP_STYLE_ID}')){s=d.createElement('style');s.id='${EARLY_TAP_STYLE_ID}';if(n)s.nonce=n;s.textContent=R+',[data-testid="consent-banner-overlay"]{display:none!important}';(d.head||d.documentElement).appendChild(s)}}function L(f){for(var i=0;i<E.length;i++)d[f](E[i],h,true)}L('addEventListener');w[k]={taps:q,stop:function(){L('removeEventListener')}};${pendingTap ? `try{if(w.localStorage.getItem('${PENDING_TAP_KEY}'))A()}catch(e){}` : ''}})(window,document,'${EARLY_TAPS_WINDOW_KEY}')`;

/** The capture script, for adapters that apply no tap before the engine. */
export const EARLY_CONSENT_TAP_SCRIPT = earlyConsentTapScript(false);

/**
 * {@link EARLY_CONSENT_TAP_SCRIPT}, for a deferred React root that applies a
 * banner tap before its engine. While localStorage holds such a tap that
 * the engine has not recorded yet ({@link PENDING_TAP_KEY}), it adds the
 * hiding style at once, so a reload does not paint the banner the visitor
 * already answered. The root then applies the tap again, or removes the
 * style.
 *
 * @internal
 */
export const EARLY_CONSENT_TAP_SCRIPT_WITH_PENDING_TAP =
	earlyConsentTapScript(true);
