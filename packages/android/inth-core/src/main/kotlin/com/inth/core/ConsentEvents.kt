package com.inth.core

import com.inth.core.model.ConsentAction
import com.inth.core.model.ConsentCategory
import com.inth.core.model.ConsentSnapshot
import com.inth.core.model.ConsentState
import com.inth.core.model.PromptSurface
import com.inth.core.session.ExperimentAssignment

/**
 * The consent events the core emits, named after the web kernel's `KernelEvent`
 * (`choice:recorded` is [ChoiceRecordedEvent], read through [ConsentCore.onChoiceRecorded]).
 *
 * Each one is delivered after the snapshot change it belongs to has reached
 * [ConsentCore.onChange] observers, on the thread that made the change, with the core's
 * lock released. Late subscribers get no replay: read [ConsentSnapshot.surfaceShownAt]
 * for an impression that happened before subscribing.
 */

/**
 * An explicit accept, reject, save or dismissal recorded a choice. Web `choice:recorded`.
 *
 * Emitted once per press, save or dismiss whose queued acts all took effect on this device
 * and decided at least one optional category. A save that changes nothing, a refused save
 * and an opt-out or opt-in emit none.
 */
data class ChoiceRecordedEvent(
	/** The snapshot with the choice applied. */
	val snapshot: ConsentSnapshot,
	/** Optional categories this action decided, sorted by wire name. */
	val confirmed: List<ConsentCategory>,
	/** Epoch milliseconds of the action. */
	val actionAt: Long,
	/** Surface the action is attributed to: `banner`, `dialog`, `widget` or `none` (code or a custom UI). */
	val uiSource: String,
	/** [ConsentAction.ALL] for accept all, [ConsentAction.NECESSARY] for reject all or a dismissal, else [ConsentAction.CUSTOM]. */
	val consentAction: ConsentAction,
	/** Milliseconds from the surface's first impression to this action, when [uiSource] is a surface that was shown. */
	val timeToDecisionMs: Long? = null,
	/** The experiment arm, when one is assigned and the banner has shown. */
	val experiment: ExperimentAssignment? = null,
)

/** A prompt surface became visible. Web `surface:shown`. */
data class SurfaceShownEvent(
	val surface: PromptSurface,
	/** Epoch milliseconds of this impression. */
	val shownAt: Long,
	val snapshot: ConsentSnapshot,
	/** The experiment arm the surface rendered with, when one is assigned. */
	val experiment: ExperimentAssignment? = null,
)

/**
 * Effective permissions changed by value: a choice, a policy, an expiry, a privacy signal or
 * a restored record. Web `permissions:changed`.
 */
data class PermissionsChangedEvent(
	val snapshot: ConsentSnapshot,
	/** The permissions before this change. */
	val previous: ConsentState,
)
