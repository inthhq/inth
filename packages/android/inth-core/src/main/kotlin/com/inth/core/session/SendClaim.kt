package com.inth.core.session

/**
 * The sender's claim: one `/commands` batch in flight at a time, as TypeScript's
 * sender lock (§3.7 rule 2).
 *
 * It is not a monitor held around the send loop. A sender holds it for one batch,
 * the request and the settlement of its answer, and gives it back before it tells
 * listeners, refreshes `/init` or reads `/state`. A thread that wants it waits for
 * at most the time given, so a request that hangs past its own timeout stalls the
 * other senders for that long, never forever.
 *
 * States: [State.Idle], or [State.Held] by one thread (re-entrant, with a depth).
 */
internal class SendClaim {
	private sealed class State {
		object Idle : State()

		data class Held(val owner: Thread, val depth: Int) : State()
	}

	private val lock = Object()
	private var state: State = State.Idle

	/** Takes the claim, waiting up to [waitMs] for another thread to give it back. False when it did not. */
	fun acquire(waitMs: Long): Boolean {
		val me = Thread.currentThread()
		val deadline = System.nanoTime() + waitMs * 1_000_000L
		synchronized(lock) {
			while (true) {
				when (val s = state) {
					State.Idle -> {
						state = State.Held(me, 1)
						return true
					}
					is State.Held -> {
						if (s.owner === me) {
							state = s.copy(depth = s.depth + 1)
							return true
						}
						val left = (deadline - System.nanoTime()) / 1_000_000L
						if (left <= 0) return false
						lock.wait(left)
					}
				}
			}
		}
	}

	/** Gives back one hold; true when this thread no longer holds the claim at all. */
	fun release(): Boolean {
		synchronized(lock) {
			val s = state as? State.Held ?: return true
			check(s.owner === Thread.currentThread()) { "The send claim is held by another thread" }
			return if (s.depth > 1) {
				state = s.copy(depth = s.depth - 1)
				false
			} else {
				state = State.Idle
				lock.notifyAll()
				true
			}
		}
	}

	fun heldByCurrentThread(): Boolean =
		synchronized(lock) { (state as? State.Held)?.owner === Thread.currentThread() }
}
