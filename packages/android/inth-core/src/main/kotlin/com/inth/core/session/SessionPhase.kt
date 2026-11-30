package com.inth.core.session

/**
 * The session's lifecycle, as the TypeScript `sessionMachine`
 * (`packages/sdk/core/src/session/session-machine.ts`). Every change of
 * [ConsentSession.status] is one of its transitions; `machines.json` holds
 * its table and the native tests replay it.
 *
 * - [IDLE]: built; `start()` not called (`pending`).
 * - [STARTING]: start-up runs (`pending`). It owns that work: a `dispose()`
 *   or a 404 ends it, and what is still in flight applies nothing.
 * - [START_FAILED]: start-up ended before `ready` (`failed`); `start()` and
 *   any refresh run it again.
 * - [READY]: start-up finished. It owns the retries of a first `/state` read
 *   that failed. A later `start()` runs start-up again.
 * - [REFRESHING]: `/init` runs again. A refresh of a failed session keeps its
 *   gates held ([SessionPhase.held]) and, if `/init` fails, it stays failed.
 * - [FAILED]: a 404 after start-up; a successful `/init` ends it.
 * - [DISPOSED]: no timer runs, nothing new is applied, stored or published.
 *   The person's acts still in the outbox are still sent.
 */
internal enum class PhaseState(val wire: String) {
	IDLE("idle"),
	STARTING("starting"),
	START_FAILED("startFailed"),
	READY("ready"),
	REFRESHING("refreshing"),
	FAILED("failed"),
	DISPOSED("disposed"),
}

internal enum class PhaseEvent(val wire: String) {
	START("start"),
	STARTED("started"),
	START_FAILED("startFailed"),
	UNCONFIGURED("unconfigured"),
	REFRESH("refresh"),
	REFRESHED("refreshed"),
	REFRESH_FAILED("refreshFailed"),
	DISPOSE("dispose"),
}

/**
 * A state of the session machine with its context, as TypeScript's
 * `PhaseContext`: [unconfigured] (the backend answered 404: the project has no
 * Inth policies enabled), [held] (in [PhaseState.REFRESHING]: a refresh of a
 * failed session, whose gates stay held until `/init` answers) and [last] (in
 * [PhaseState.DISPOSED]: the status the session had).
 */
internal data class SessionPhase(
	val state: PhaseState = PhaseState.IDLE,
	val unconfigured: Boolean = false,
	val held: Boolean = false,
	val last: SessionStatus = SessionStatus.PENDING,
) {
	/** The public status of this phase. */
	val status: SessionStatus
		get() = when (state) {
			PhaseState.IDLE, PhaseState.STARTING -> SessionStatus.PENDING
			PhaseState.START_FAILED, PhaseState.FAILED -> SessionStatus.FAILED
			PhaseState.READY -> SessionStatus.READY
			PhaseState.REFRESHING -> SessionStatus.REFRESHING
			PhaseState.DISPOSED -> last
		}

	/** `/init` failed, or the project has no policies: gates that are not exempt stay closed. */
	val failedHold: Boolean
		get() = status == SessionStatus.FAILED || (state == PhaseState.REFRESHING && held)

	/** `start()` has not run, or has not finished. */
	val pending: Boolean
		get() = state == PhaseState.IDLE || state == PhaseState.STARTING

	val disposed: Boolean
		get() = state == PhaseState.DISPOSED
}

/** The session machine's transition: pure, and an event a state does not take changes nothing. */
internal fun sessionTransition(phase: SessionPhase, event: PhaseEvent): SessionPhase =
	when (phase.state) {
		PhaseState.DISPOSED -> phase
		PhaseState.FAILED -> when (event) {
			PhaseEvent.DISPOSE -> phase.copy(state = PhaseState.DISPOSED, last = SessionStatus.FAILED)
			PhaseEvent.REFRESH -> phase.copy(state = PhaseState.REFRESHING, held = true)
			PhaseEvent.REFRESHED -> phase.copy(state = PhaseState.READY, unconfigured = false)
			PhaseEvent.START -> phase.copy(state = PhaseState.STARTING, unconfigured = false)
			else -> phase
		}
		PhaseState.IDLE -> when (event) {
			PhaseEvent.DISPOSE -> phase.copy(state = PhaseState.DISPOSED)
			PhaseEvent.START -> phase.copy(state = PhaseState.STARTING)
			PhaseEvent.UNCONFIGURED -> phase.copy(state = PhaseState.START_FAILED, unconfigured = true)
			else -> phase
		}
		PhaseState.READY -> when (event) {
			PhaseEvent.DISPOSE -> phase.copy(state = PhaseState.DISPOSED, last = SessionStatus.READY)
			PhaseEvent.REFRESH -> phase.copy(state = PhaseState.REFRESHING, held = false)
			PhaseEvent.START -> phase.copy(state = PhaseState.STARTING)
			PhaseEvent.UNCONFIGURED -> phase.copy(state = PhaseState.FAILED, unconfigured = true)
			else -> phase
		}
		PhaseState.REFRESHING -> when (event) {
			PhaseEvent.DISPOSE -> phase.copy(state = PhaseState.DISPOSED, last = SessionStatus.REFRESHING)
			PhaseEvent.REFRESH_FAILED -> phase.copy(
				state = if (phase.held) PhaseState.FAILED else PhaseState.READY,
				held = false,
			)
			PhaseEvent.REFRESHED -> phase.copy(state = PhaseState.READY, held = false, unconfigured = false)
			PhaseEvent.UNCONFIGURED -> phase.copy(state = PhaseState.FAILED, held = false, unconfigured = true)
			else -> phase
		}
		PhaseState.START_FAILED -> when (event) {
			PhaseEvent.DISPOSE -> phase.copy(state = PhaseState.DISPOSED, last = SessionStatus.FAILED)
			PhaseEvent.START -> phase.copy(state = PhaseState.STARTING, unconfigured = false)
			PhaseEvent.UNCONFIGURED -> phase.copy(unconfigured = true)
			else -> phase
		}
		PhaseState.STARTING -> when (event) {
			PhaseEvent.DISPOSE -> phase.copy(state = PhaseState.DISPOSED)
			PhaseEvent.START_FAILED -> phase.copy(state = PhaseState.START_FAILED)
			PhaseEvent.STARTED -> phase.copy(state = PhaseState.READY)
			PhaseEvent.UNCONFIGURED -> phase.copy(state = PhaseState.START_FAILED, unconfigured = true)
			else -> phase
		}
	}
