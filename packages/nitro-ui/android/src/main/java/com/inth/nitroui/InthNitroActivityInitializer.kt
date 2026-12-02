package com.inth.nitroui

import android.app.Activity
import android.app.Application
import android.content.Context
import android.os.Bundle
import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer
import java.lang.ref.WeakReference
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean

/**
 * NitroUI Activity initializer registered in `package.json` under
 * `nitroUI.android.activityInitializer`.
 *
 * `NitroActivity.onCreate` runs this on the main thread before Hermes starts or
 * reattaches a retained session:
 *
 * 1. Hydrates `InthAndroid` from `AndroidManifest.xml` (unless opted out).
 * 2. Tracks the current foreground Activity and active state so `HybridInthNitro`
 *    can present native Compose consent screens and notify JS on foreground resume.
 */
object InthNitroActivityInitializer : NitroActivityInitializer {
	private val callbacksRegistered = AtomicBoolean(false)
	private val active = AtomicBoolean(false)
	private val appActiveListeners = CopyOnWriteArrayList<() -> Unit>()

	@Volatile
	private var appContext: Context? = null

	@Volatile
	private var activityRef: WeakReference<Activity>? = null

	/** Application context captured at Activity startup, or `null` before [onCreate]. */
	val applicationContext: Context?
		get() = appContext

	/** The current live host Activity, or `null` if none is attached or it is finishing. */
	val currentActivity: Activity?
		get() = activityRef?.get()?.takeIf { !it.isFinishing && !it.isDestroyed }

	/** Whether an Activity in this process is currently resumed. */
	val isAppActive: Boolean
		get() = active.get()

	override fun onCreate(activity: NitroActivity) {
		val application = activity.application
		appContext = application.applicationContext
		activityRef = WeakReference(activity)
		registerCallbacks(application)
		InthNitroBootstrap.ensure(application)
	}

	/**
	 * Initialize outside `NitroActivity` when embedding NitroUI in a custom host Activity.
	 */
	fun initialize(context: Context) {
		val application = context.applicationContext as? Application
		appContext = context.applicationContext
		if (context is Activity) {
			activityRef = WeakReference(context)
		}
		if (application != null) {
			registerCallbacks(application)
		}
		InthNitroBootstrap.ensure(context.applicationContext)
	}

	fun addAppActiveListener(listener: () -> Unit): () -> Unit {
		appActiveListeners.add(listener)
		return { appActiveListeners.remove(listener) }
	}

	private fun registerCallbacks(application: Application) {
		if (!callbacksRegistered.compareAndSet(false, true)) {
			return
		}
		application.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
			override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {
				activityRef = WeakReference(activity)
			}

			override fun onActivityStarted(activity: Activity) {
				activityRef = WeakReference(activity)
			}

			override fun onActivityResumed(activity: Activity) {
				activityRef = WeakReference(activity)
				active.set(true)
				for (listener in appActiveListeners) {
					listener()
				}
			}

			override fun onActivityPaused(activity: Activity) {
				if (activityRef?.get() === activity) {
					active.set(false)
				}
			}

			override fun onActivityStopped(activity: Activity) = Unit

			override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit

			override fun onActivityDestroyed(activity: Activity) {
				if (activityRef?.get() === activity) {
					activityRef = null
					active.set(false)
				}
			}
		})
	}
}
