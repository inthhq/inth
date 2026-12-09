package com.inth.android

import android.annotation.SuppressLint
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.util.Log
import com.inth.core.Inth

/**
 * Decides which connectivity callbacks are worth a queue replay.
 *
 * `packages/native-protocol/CONTRACT.md` asks for a replay when the process *gains* a network it did not
 * have, and that is a transition rather than an event. [ConnectivityManager] reports the
 * already-connected network the instant a callback registers, and replaying there would
 * race the launch replay `ConsentCore.bootstrap` already performs. So the first delivery
 * only records the state, and a later one counts as a gain only once an [onLost] has
 * separated it from that seed.
 *
 * Kept free of Android types for the same reason `StorePaths` is: it is the part of this
 * module whose wrong answer is silent, and it is testable without a device.
 */
internal class ReachabilityGate(private val onGained: () -> Unit) {
	private var seeded = false

	// Per network: on a switch the new network can be reported before the old one's loss, and a
	// single flag would read that loss as being offline while the new network carries traffic.
	private val up = HashSet<Any>()

	/** The process has [network]. The first call seeds and replays nothing. */
	@Synchronized
	fun onAvailable(network: Any = Unit) {
		val wasDown = up.isEmpty()
		up += network
		if (!seeded) {
			seeded = true
			return
		}
		if (wasDown) onGained()
	}

	/** [network] went away; once none is left, the next one is a gain. */
	@Synchronized
	fun onLost(network: Any = Unit) {
		seeded = true
		up -= network
	}
}

/**
 * Replays pending consent and refreshes policy when the process gains a network.
 *
 * This is the narrowest of the three lifecycle legs and the only one a device can
 * decline. The system service refuses the registration unless the *application* declared
 * `android.permission.ACCESS_NETWORK_STATE`, and a consent SDK that put that permission
 * into every host's manifest would be spending the maintainer's privacy surface on a
 * wake-up. A refusal is therefore logged and the core keeps its launch and foreground
 * replays, which need no permission and are never optional.
 *
 * [InthAndroid.install] hands queue replay to the core's worker executor and refreshes policy.
 * The callback never sends a pending body inline, so recovery does not open HTTP on the
 * main thread. Refresh schedules its own work through the core's executor.
 */
internal class InthReachability private constructor(
	private val manager: ConnectivityManager,
	private val callback: ConnectivityManager.NetworkCallback,
) {
	/** Stop listening. Calling this twice is harmless. */
	fun unregister() {
		try {
			manager.unregisterNetworkCallback(callback)
		} catch (error: IllegalArgumentException) {
			// Already unregistered by someone else. Nothing to undo.
			Log.d(TAG, "reachability callback was already unregistered")
		}
	}

	companion object {
		private const val TAG = "inth"

		/**
		 * Start listening for network gains.
		 *
		 * @param context any context; only the application context's system services are
		 * used, so no Activity is retained.
		 * @param onGained called for each newly gained network, never for the one that
		 * was already up at registration.
		 * @returns the handle to keep, or `null` when this device or host will not allow
		 * the listener: no connectivity service, or a permission refusal.
		 */
		// The refusal below is handled rather than declared, on purpose: a host without
		// ACCESS_NETWORK_STATE gets a working SDK with one less wake-up, not a crash on
		// the launch path.
		@SuppressLint("MissingPermission")
		fun register(context: Context, onGained: () -> Unit): InthReachability? {
			val manager = context.applicationContext.getSystemService(ConnectivityManager::class.java)
			if (manager == null) {
				Log.i(TAG, "no ConnectivityManager: Inth replays its queue on launch and foreground only")
				return null
			}

			val gate = ReachabilityGate(onGained)
			val callback = object : ConnectivityManager.NetworkCallback() {
				override fun onAvailable(network: Network) = gate.onAvailable(network)
				override fun onLost(network: Network) = gate.onLost(network)
			}

			return try {
				manager.registerDefaultNetworkCallback(callback)
				InthReachability(manager, callback)
			} catch (error: SecurityException) {
				Log.i(
					TAG,
					"android.permission.ACCESS_NETWORK_STATE is not declared, so Inth cannot replay its " +
						"queue the moment a connection returns; launch and foreground still do",
				)
				null
			} catch (error: IllegalArgumentException) {
				// A default network request that the platform will not accept. Same
				// consequence as a refusal.
				Log.i(TAG, "cannot register a connectivity callback on this device: ${error.message}")
				null
			}
		}
	}
}
