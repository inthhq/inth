package com.inth.core.fsm

import com.inth.core.InthInternalApi
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * Runs a pure state machine and the work each state owns, with the contract of
 * the TypeScript runner (`packages/sdk/core/src/libs/run-fsm.ts`).
 *
 * The machine is `transition(state, event)`: a pure function over a sealed class
 * or an enum. This runner adds the effects. Each time the machine enters a state,
 * [onEnter] gets a fresh [StateScope]. Timers and cleanups started through the
 * scope stop when the machine leaves that state, and [StateScope.active] turns
 * false, so a late result can tell it no longer belongs.
 *
 * A state ends when [transition] returns a value that is not `==` the current
 * one, a change to a data class field included. An equal value changes nothing
 * and does not enter the state again.
 *
 * [send] is serialised. A send from [onEnter], a cleanup or a timer on the
 * sending thread queues and runs after the current event, in the order sent.
 * A send from another thread waits until the current events finish. Handlers
 * run on the sending thread under the machine's lock: take an outer lock, such
 * as the session's, before you send, never inside a handler.
 */
@InthInternalApi
public class StateMachine<S : Any, E : Any>(
	initial: S,
	private val transition: (state: S, event: E) -> S,
	private val scheduler: Scheduler = Scheduler.default,
	private val onEnter: (state: S, scope: StateScope) -> Unit = { _, _ -> },
) {
	private val lock = Any()
	private val queue = ArrayDeque<E>()
	private var draining = false
	private var started = false
	private var current: S = initial
	private var scope = Scope(scheduler)

	/** The current state. */
	public val state: S
		get() = synchronized(lock) { current }

	/** Enters the initial state, running its [onEnter], once. [send] starts the machine first if needed. */
	public fun start() {
		synchronized(lock) {
			if (started) return
			started = true
			drain(enterFirst = true)
		}
	}

	/** Applies [event], then every event sent while it ran. */
	public fun send(event: E) {
		synchronized(lock) {
			queue.addLast(event)
			if (draining) return
			val enterFirst = !started
			started = true
			drain(enterFirst)
		}
	}

	private fun drain(enterFirst: Boolean) {
		draining = true
		try {
			if (enterFirst) onEnter(current, scope)
			while (true) {
				val event = queue.removeFirstOrNull() ?: break
				val next = transition(current, event)
				if (next != current) {
					scope.close()
					current = next
					scope = Scope(scheduler)
					onEnter(next, scope)
				}
			}
		} finally {
			draining = false
		}
	}
}

/** The work of one state: it ends when the machine leaves that state. */
@InthInternalApi
public interface StateScope {
	/** False once the machine has left the state this scope belongs to. */
	public val active: Boolean

	/**
	 * Runs [cleanup] when the state ends, such as cancelling a request the state
	 * started. Runs it at once if the state has already ended.
	 */
	public fun onExit(cleanup: () -> Unit)

	/**
	 * Calls [run] on the scheduler's thread after [delayMs], unless the state ends
	 * first. Returns a cancel. [run] runs outside the machine's lock, so the state
	 * can end while it runs: check [active] after any wait.
	 */
	public fun schedule(delayMs: Long, run: () -> Unit): () -> Unit
}

/** Where scoped timers run. Inject a fake in tests to control time. */
@InthInternalApi
public fun interface Scheduler {
	/** Calls [run] once after [delayMs]. Returns a cancel; a cancel after it ran does nothing. */
	public fun schedule(delayMs: Long, run: () -> Unit): () -> Unit

	public companion object {
		/** One daemon thread shared by every machine that uses the default. */
		public val default: Scheduler by lazy {
			ExecutorScheduler(
				ScheduledThreadPoolExecutor(1) { r ->
					Thread(r, "inth-fsm").apply { isDaemon = true }
				}.apply { removeOnCancelPolicy = true },
			)
		}
	}
}

/** A [Scheduler] over a [ScheduledExecutorService]. */
@InthInternalApi
public class ExecutorScheduler(private val executor: ScheduledExecutorService) : Scheduler {
	override fun schedule(delayMs: Long, run: () -> Unit): () -> Unit {
		val future = executor.schedule(run, delayMs.coerceAtLeast(0), TimeUnit.MILLISECONDS)
		return { future.cancel(false) }
	}
}

private val NOTHING: () -> Unit = {}

private class Scope(private val scheduler: Scheduler) : StateScope {
	private val lock = Any()
	private var open = true
	private val cleanups = LinkedHashSet<Cleanup>()

	override val active: Boolean
		get() = synchronized(lock) { open }

	private class Cleanup(val run: () -> Unit)

	fun close() {
		val pending = synchronized(lock) {
			open = false
			cleanups.toList().also { cleanups.clear() }
		}
		for (cleanup in pending) cleanup.run()
	}

	/** Removes [cleanup] if it has not run; true when this call removed it. */
	private fun take(cleanup: Cleanup): Boolean = synchronized(lock) { cleanups.remove(cleanup) }

	override fun onExit(cleanup: () -> Unit) {
		val added = synchronized(lock) { open && cleanups.add(Cleanup(cleanup)) }
		if (!added) cleanup()
	}

	override fun schedule(delayMs: Long, run: () -> Unit): () -> Unit {
		val timer = Timer()
		val entry = Cleanup { timer.cancel() }
		synchronized(lock) {
			if (!open) return NOTHING
			cleanups.add(entry)
		}
		// It fires once, and only while its state has not ended; a cancel that loses
		// the race to the timer finds the entry taken and does nothing.
		timer.cancel = scheduler.schedule(delayMs) {
			if (take(entry)) run()
		}
		return {
			if (take(entry)) timer.cancel()
		}
	}

	private class Timer {
		@Volatile
		var cancel: () -> Unit = NOTHING
	}
}
