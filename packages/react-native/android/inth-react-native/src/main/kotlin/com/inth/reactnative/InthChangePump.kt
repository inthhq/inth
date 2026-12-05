package com.inth.reactnative

import com.inth.core.ChoiceRecordedEvent
import com.inth.core.PermissionsChangedEvent
import com.inth.core.SurfaceShownEvent
import com.inth.core.model.ConsentSnapshot
import com.inth.core.model.KernelError

/** Where the pump pushes an event. The module wires it to the JS emitter. */
fun interface InthEventSink {
	/** Deliver [payload] for [event] to JavaScript. */
	fun emit(
		event: String,
		payload: String,
	)
}

/**
 * Turns core state changes into the three events the contract defines.
 *
 * A `snapshot` event carries the new revision and a dirty flag and nothing else, so
 * the whole snapshot is never copied across the bridge for a subscriber that already
 * holds it: JavaScript compares the revision and pulls with `getSnapshot()` when it
 * cares. That is also why a dropped event costs nothing.
 *
 * Emission is deduplicated by revision. The core publishes a new snapshot per
 * mutation, and a subscriber must see exactly one event per committed change, so the
 * comparison lives here rather than in JavaScript, where two callers would each have
 * to get it right.
 *
 * The dedup is safe only because of the rule this pump depends on: one committed
 * mutation is one revision bump and one publication, together, and `error` is ordinary
 * snapshot state, so an error always arrives on a new revision. See "Revisions and
 * error writes" in `packages/native-protocol/CONTRACT.md`. A core that bumps without publishing hands
 * this pump nothing to announce.
 */
class InthChangePump(private val sink: InthEventSink) {
	private val lock = Any()

	private var lastRevision = UNSET_REVISION

	private var initializedAnnounced = false

	/** Report a published snapshot, emitting at most one `snapshot` event for it. */
	fun onSnapshot(snapshot: ConsentSnapshot) {
		val emitSnapshot: Boolean
		val emitInitialized: Boolean
		synchronized(lock) {
			if (snapshot.revision == lastRevision) {
				return
			}
			lastRevision = snapshot.revision
			emitSnapshot = true
			emitInitialized = !initializedAnnounced && !snapshot.policyPending
			if (emitInitialized) {
				initializedAnnounced = true
			}
		}
		if (emitSnapshot) {
			sink.emit(EVENT_SNAPSHOT, InthPayload.snapshotEvent(snapshot.revision))
		}
		if (emitInitialized) {
			sink.emit(EVENT_INITIALIZED, InthPayload.initializedEvent(snapshot.revision))
		}
	}

	/** Report an error the core emitted, in the `NativeSnapshotError` shape. */
	fun onError(error: KernelError) {
		sink.emit(EVENT_ERROR, InthPayload.errorEvent(error))
	}

	/** Forward web's `choice:recorded`. The core sends it after the snapshot it follows. */
	fun onChoiceRecorded(event: ChoiceRecordedEvent) {
		sink.emit(EVENT_CHOICE_RECORDED, InthPayload.choiceRecordedEvent(event))
	}

	/** Forward web's `surface:shown`. */
	fun onSurfaceShown(event: SurfaceShownEvent) {
		sink.emit(EVENT_SURFACE_SHOWN, InthPayload.surfaceShownEvent(event))
	}

	/** Forward web's `permissions:changed`. */
	fun onPermissionsChanged(event: PermissionsChangedEvent) {
		sink.emit(EVENT_PERMISSIONS_CHANGED, InthPayload.permissionsChangedEvent(event))
	}

	companion object {
		/** Event names, matching `NATIVE_EVENT_NAMES` in `src/protocol`. */
		const val EVENT_SNAPSHOT = "snapshot"

		const val EVENT_ERROR = "error"
		const val EVENT_INITIALIZED = "initialized"

		/** The consent events, by web's names camel-cased (`CONSENT_EVENT_NAMES` in `src/protocol`). */
		const val EVENT_CHOICE_RECORDED = "choiceRecorded"
		const val EVENT_SURFACE_SHOWN = "surfaceShown"
		const val EVENT_PERMISSIONS_CHANGED = "permissionsChanged"

		/** A revision no snapshot can have, so the first one always emits. */
		private const val UNSET_REVISION = Long.MIN_VALUE
	}
}
