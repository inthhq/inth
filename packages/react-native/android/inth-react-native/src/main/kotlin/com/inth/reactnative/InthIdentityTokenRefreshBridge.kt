package com.inth.reactnative

import com.inth.core.ConsentCore
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Bridges native `onIdentityTokenExpired` callbacks to JavaScript and awaits
 * `answerIdentityTokenRefresh(requestId, token)` with a bounded timeout.
 *
 * If JavaScript has not registered a handler, the module has detached, or the timeout
 * elapses before JavaScript answers, [requestToken] returns `null` so the native
 * session drops signed-in state cleanly without ever deadlocking.
 */
internal class InthIdentityTokenRefreshBridge(
	private val timeoutMs: Long = DEFAULT_TIMEOUT_MS,
) {
	private class PendingRequest {
		private val latch = CountDownLatch(1)
		private val completed = AtomicBoolean(false)

		@Volatile
		private var token: String? = null

		fun complete(value: String?) {
			if (completed.compareAndSet(false, true)) {
				token = value?.takeIf { it.isNotEmpty() }
				latch.countDown()
			}
		}

		fun await(timeoutMs: Long): String? {
			if (!latch.await(timeoutMs, TimeUnit.MILLISECONDS)) {
				return null
			}
			return token
		}
	}

	private val lock = Any()
	private var sink: InthEventSink? = null
	private var handlerEnabled = false
	private val pending = ConcurrentHashMap<String, PendingRequest>()

	/** Whether JavaScript currently has an `onIdentityTokenExpired` handler registered. */
	val isHandlerEnabled: Boolean
		get() = synchronized(lock) { handlerEnabled }

	/** Attach the module's event sink so refresh requests can emit `identityTokenExpired`. */
	fun attach(sink: InthEventSink) {
		synchronized(lock) {
			this.sink = sink
		}
	}

	/** Detach [sink] and fail any pending refresh requests immediately with `null`. */
	fun detach(sink: InthEventSink) {
		val drained: List<PendingRequest>
		synchronized(lock) {
			if (this.sink !== sink) return
			this.sink = null
			drained = pending.values.toList()
			pending.clear()
		}
		drained.forEach { it.complete(null) }
	}

	/** Enable or disable forwarding native refresh requests to JavaScript. */
	fun setHandlerEnabled(enabled: Boolean) {
		val drained: List<PendingRequest>
		synchronized(lock) {
			handlerEnabled = enabled
			if (!enabled) {
				drained = pending.values.toList()
				pending.clear()
			} else {
				drained = emptyList()
			}
		}
		drained.forEach { it.complete(null) }
	}

	/** Wire this bridge onto [core] when JavaScript has an active refresh handler. */
	fun attachHandlerIfEnabled(core: ConsentCore) {
		if (!isHandlerEnabled) return
		core.setOnIdentityTokenExpired { requestToken() }
	}

	/** Deliver JavaScript's answer for [requestId]. Empty strings normalize to `null`. */
	fun answer(requestId: String, token: String?) {
		pending.remove(requestId)?.complete(token)
	}

	/**
	 * Request a fresh identity token from JavaScript, returning `null` if no handler is
	 * registered, no emitter is attached, the thread is interrupted, or the timeout elapses.
	 */
	fun requestToken(): String? {
		val currentSink: InthEventSink
		val requestId: String
		val entry = PendingRequest()
		synchronized(lock) {
			if (!handlerEnabled) return null
			currentSink = sink ?: return null
			requestId = UUID.randomUUID().toString()
			pending[requestId] = entry
		}
		return try {
			currentSink.emit(
				InthPayload.EVENT_IDENTITY_TOKEN_EXPIRED,
				InthPayload.identityTokenExpiredEvent(requestId),
			)
			entry.await(timeoutMs)
		} catch (_: InterruptedException) {
			Thread.currentThread().interrupt()
			null
		} catch (_: Exception) {
			null
		} finally {
			pending.remove(requestId, entry)
		}
	}

	/** Clear state between tests, failing any pending requests immediately with `null`. */
	fun resetForTests() {
		val drained: List<PendingRequest>
		synchronized(lock) {
			sink = null
			handlerEnabled = false
			drained = pending.values.toList()
			pending.clear()
		}
		drained.forEach { it.complete(null) }
	}

	companion object {
		const val DEFAULT_TIMEOUT_MS = 10_000L
		val shared = InthIdentityTokenRefreshBridge()
	}
}
