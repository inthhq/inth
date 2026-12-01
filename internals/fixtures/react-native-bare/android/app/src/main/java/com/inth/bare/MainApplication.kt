package com.inth.bare

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // add(MyReactNativePackage())
        },
    )
  }

  private fun fixtureControl(): org.json.JSONObject {
    val result = java.util.concurrent.FutureTask {
      val connection = java.net.URL("http://localhost:3000/e2e/control").openConnection() as java.net.HttpURLConnection
      try {
        connection.connectTimeout = 2000; connection.readTimeout = 2000
        org.json.JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
      } finally { connection.disconnect() }
    }
    Thread(result, "inth-fixture-control").start()
    return result.get(5, java.util.concurrent.TimeUnit.SECONDS)
  }

  // Android can block a new process's network until it sees the process in the
  // foreground, and Application.onCreate can run first. The resolver then fails
  // even for localhost ("network access blocked"), so retry until it is lifted.
  private fun startupControl(): org.json.JSONObject {
    val deadline = android.os.SystemClock.elapsedRealtime() + 5000
    while (true) {
      try {
        return fixtureControl()
      } catch (failure: java.util.concurrent.ExecutionException) {
        if (failure.cause !is java.io.IOException || android.os.SystemClock.elapsedRealtime() > deadline) throw failure
        android.util.Log.w("C15tFixture", "Retrying the startup control read after ${failure.cause}")
        android.os.SystemClock.sleep(100)
      }
    }
  }

  override fun onCreate() {
    super.onCreate()
    val metadata = packageManager.getApplicationInfo(packageName, android.content.pm.PackageManager.GET_META_DATA).metaData
    if (metadata?.getBoolean("com.inth.APP_E2E", false) == true) {
      val control = startupControl()
      val clock = java.util.concurrent.atomic.AtomicLong(control.optLong("now", System.currentTimeMillis()))
      val declared = control.optJSONArray("categories")?.let { values ->
        (0 until values.length()).map { name -> com.inth.core.model.ConsentCategory.entries.first { it.wireName == values.getString(name) } }
      } ?: com.inth.core.model.ConsentCategory.entries.toList()
      // A Release E2E build that talks to a loopback backend, so it installs through
      // Inth's internal door with the schema 3 HTTP transport an app gets. An app calls
      // install(context, config) with its Inth URL.
      val config = com.inth.core.NativeConfig(
        backendUrl = "http://localhost:3000/api/self-host",
        consentCategories = declared,
        iab = com.inth.core.iab.IabConfiguration(cmpId = 53, cmpVersion = 7, publisherCountryCode = "GB")
      )
      com.inth.android.InthAndroid.install(this, config,
        policyTransport = com.inth.core.session.PolicyHttpTransport(com.inth.android.InthHttpClient(), config.backendUrl,
          headers = com.inth.core.transport.InthProtocol.protocolHeaders(config.sdkVersion, config.platform)),
        clock = com.inth.core.spi.Clock { if (control.has("now")) clock.get() else System.currentTimeMillis() })
      java.util.Timer("inth-fixture-observer", true).scheduleAtFixedRate(object : java.util.TimerTask() {
        override fun run() {
          try {
            val latest = fixtureControl()
            if (latest.has("now")) clock.set(latest.getLong("now"))
            val snapshot = com.inth.core.Inth.snapshot()
            val gates = org.json.JSONObject()
            listOf(com.inth.core.model.ConsentCategory.FUNCTIONALITY, com.inth.core.model.ConsentCategory.EXPERIENCE, com.inth.core.model.ConsentCategory.MEASUREMENT, com.inth.core.model.ConsentCategory.MARKETING).forEach {
              gates.put(it.wireName, com.inth.core.Inth.isAllowed(it))
            }
            val body = org.json.JSONObject().put("source", "native-core").put("gates", gates)
              .put("activityGeneration", MainActivity.fixtureGeneration).put("process", android.os.Process.myPid()).put("clock", clock.get()).put("control", latest)
              .put("snapshot", org.json.JSONObject(com.inth.reactnative.InthPayload.snapshot(snapshot)))
              .put("iabConsent", com.inth.core.Inth.current?.iabConsent?.let {
                org.json.JSONObject(com.inth.core.store.InthJson.storage.encodeToString(com.inth.core.iab.IabCommittedConsent.serializer(), it))
              } ?: org.json.JSONObject.NULL)
            val connection = java.net.URL("http://localhost:3000/e2e/native").openConnection() as java.net.HttpURLConnection
            try {
              connection.connectTimeout = 2000; connection.readTimeout = 2000
              connection.requestMethod = "POST"; connection.doOutput = true
              connection.outputStream.use { it.write(body.toString().toByteArray()) }
              connection.inputStream.close()
            } finally { connection.disconnect() }
          } catch (_: Exception) { /* Backend may stop before the fixture process. */ }
        }
      }, 0, 500)
    }
    loadReactNative(this)
  }
}
