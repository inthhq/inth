package com.inth.consentui

import android.os.Handler
import android.os.Looper
import com.inth.core.fsm.Scheduler

/** Runs the UI machines' timers on the main thread, where their Compose state lives. */
internal object MainThreadScheduler : Scheduler {
    private val handler by lazy { Handler(Looper.getMainLooper()) }

    override fun schedule(delayMs: Long, run: () -> Unit): () -> Unit {
        val task = Runnable(run)
        handler.postDelayed(task, delayMs.coerceAtLeast(0))
        return { handler.removeCallbacks(task) }
    }
}
