package com.inth.core.session

import com.inth.core.InthInternalApi
import com.inth.core.iab.AdTechProvider
import com.inth.core.iab.AdditionalConsent
import com.inth.core.policies.PolicyDecodeException
import com.inth.core.policies.canonicalize
import com.inth.core.policies.parseJsonObject
import com.inth.core.spi.HttpClient
import com.inth.core.spi.HttpRequest
import com.inth.core.tc.GlobalVendorList
import com.inth.core.tc.GlobalVendorListJson
import com.inth.core.transport.InthProtocol
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/** A consent request the backend answered with a non-2xx HTTP status. */
@InthInternalApi
public class ConsentRequestError(
	public val status: Int,
	public val code: String?,
	public val reason: String? = null,
) : RuntimeException(
	buildString {
		append("Consent request failed (").append(status)
		val detail = listOfNotNull(code, reason).joinToString(": ")
		if (detail.isNotEmpty()) append(' ').append(detail)
		append(')')
	},
)

/**
 * A consent request that did not answer within its time. It reads as a network
 * failure ([IOException]): the session keeps what it had and retries.
 */
@InthInternalApi
public class RequestTimeoutException(
	public val route: String,
	public val timeoutMs: Long,
) : IOException("$route did not answer within $timeoutMs ms")

/** `/v1/consent/init` answered a body that is not wire schema 3. */
@InthInternalApi
public class UnsupportedInitSchemaError :
	RuntimeException("/v1/consent/init answered a body that is not schema 3")

/** Schema-3 transport: `GET /v1/consent/init`, `POST /v1/consent/state`, `POST /v1/consent/commands`, `POST /v1/consent/impressions`. */
@InthInternalApi
public interface PolicyTransport {
	public fun init(query: V3InitQuery): V3InitOutput
	public fun state(body: V3StateRequest): V3State
	public fun commands(batch: V3CommandBatch): V3CommandsResponse
	/** Best-effort first-layer experiment impression (`POST /v1/consent/impressions`). */
	public fun impressions(body: V3ImpressionRequest) {}

	/**
	 * Fetches the Global Vendor List for an `iab-tcf` policy from [url], else
	 * [PolicyHttpTransport.DEFAULT_GVL_ENDPOINT], scoped to [vendorIds]. `null` when there is no list.
	 */
	public fun fetchGvl(vendorIds: List<Int>?, url: String?): GlobalVendorList? = null

	/**
	 * Fetches the Google ATP disclosures for [providerIds] from [url], else
	 * [PolicyHttpTransport.DEFAULT_AD_TECH_PROVIDERS_ENDPOINT]. `null` when there is no list.
	 */
	public fun fetchAdTechProviders(providerIds: List<Long>, url: String?): List<AdTechProvider>? = null

	public fun invalidate() {}

	public companion object {
		public const val TEST_CONTEXT_HEADER: String = "x-inth-test-context"

		/** A transport that always fails with a connectivity error (offline / no-network tests). */
		public val NONE: PolicyTransport = object : PolicyTransport {
			override fun init(query: V3InitQuery): V3InitOutput = throw IOException("No policy transport configured")
			override fun state(body: V3StateRequest): V3State = throw IOException("No policy transport configured")
			override fun commands(batch: V3CommandBatch): V3CommandsResponse = throw IOException("No policy transport configured")
			override fun impressions(body: V3ImpressionRequest) = throw IOException("No policy transport configured")
		}
	}
}

/** Parses `{ error: { code, details: { reason } } }` from a `/v1` error body without throwing. */
internal fun parseV1ErrorBody(body: String?): Pair<String?, String?> {
	if (body.isNullOrBlank()) return null to null
	val root = try {
		parseJsonObject(body, "errorBody")
	} catch (_: PolicyDecodeException) {
		return null to null
	}
	val errorObj = root["error"] as? JsonObject ?: return null to null
	val code = (errorObj["code"] as? JsonPrimitive)?.takeIf { it.isString }?.content
	val detailsObj = errorObj["details"] as? JsonObject
	val reason = (detailsObj?.get("reason") as? JsonPrimitive)?.takeIf { it.isString }?.content
	return code to reason
}

/**
 * HTTP implementation of [PolicyTransport] talking to Inth's schema-3 `/v1/consent/` routes.
 *
 * Each route has a time limit, as the TypeScript transport: 10 s for `/init` and
 * `/commands`, 3 s for `/state` and impressions. A request past it fails with
 * [RequestTimeoutException], so a hung connection never holds the session's sender
 * or start-up longer than that. The request runs on a worker thread the caller waits
 * for; the platform's own main-thread refusal still answers at once. A limit of 0
 * turns it off.
 */
@InthInternalApi
public class PolicyHttpTransport(
	private val httpClient: HttpClient,
	projectUrl: String,
	private val headers: Map<String, String> = emptyMap(),
	private val testContext: String? = null,
	private val initTimeoutMs: Long = INIT_TIMEOUT_MS,
	private val commandsTimeoutMs: Long = COMMANDS_TIMEOUT_MS,
	private val stateTimeoutMs: Long = STATE_TIMEOUT_MS,
	private val impressionsTimeoutMs: Long = IMPRESSIONS_TIMEOUT_MS,
) : PolicyTransport {
	private val baseUrl: String = projectUrl.trimEnd('/')

	public companion object {
		public const val INIT_TIMEOUT_MS: Long = 10_000L
		public const val COMMANDS_TIMEOUT_MS: Long = 10_000L
		public const val STATE_TIMEOUT_MS: Long = 3_000L
		public const val IMPRESSIONS_TIMEOUT_MS: Long = 3_000L

		/** Where the Global Vendor List comes from when the `iab-tcf` adapter names no `gvlUrl`. */
		public const val DEFAULT_GVL_ENDPOINT: String = "https://gvl.inth.app"

		/** Where Google ATP disclosures come from when the adapter names no `additionalConsent.url`. */
		public const val DEFAULT_AD_TECH_PROVIDERS_ENDPOINT: String = "https://gvl.inth.app/additional-consent"

		/** Above this many IDs a list request carries no ID filter, as `MAX_GVL_QUERY_VENDOR_IDS` on web. */
		private const val MAX_QUERY_ID_COUNT = 500

		private fun withIds(base: String, name: String, ids: List<Long>): String {
			if (ids.isEmpty() || ids.size > MAX_QUERY_ID_COUNT) return base
			val separator = if ('?' in base) '&' else '?'
			return "$base$separator$name=${URLEncoder.encode(ids.joinToString(","), "UTF-8")}"
		}

		/** The threads requests run on while their caller waits; idle ones end after a minute. */
		private val requests: ExecutorService by lazy {
			Executors.newCachedThreadPool { r -> Thread(r, "inth-request").apply { isDaemon = true } }
		}
	}

	/** Sends [request], failing with [RequestTimeoutException] once [timeoutMs] passes. */
	private fun send(route: String, timeoutMs: Long, request: HttpRequest): com.inth.core.spi.HttpResponse {
		if (timeoutMs <= 0 || isPlatformMainThread()) return httpClient.send(request)
		val future = requests.submit(Callable { httpClient.send(request) })
		try {
			return future.get(timeoutMs, TimeUnit.MILLISECONDS)
		} catch (_: TimeoutException) {
			future.cancel(true)
			throw RequestTimeoutException(route, timeoutMs)
		} catch (error: ExecutionException) {
			throw error.cause ?: error
		} catch (error: InterruptedException) {
			future.cancel(true)
			Thread.currentThread().interrupt()
			throw IOException("$route was interrupted", error)
		}
	}

	/** GETs a list from another host, with no backend headers, as Swift does. `null` on 204. */
	private fun getJson(route: String, url: String): String? {
		val response = send(route, initTimeoutMs, HttpRequest(method = HttpRequest.GET, url = url, headers = mapOf("accept" to "application/json")))
		if (response.status == 204) return null
		if (!response.ok) {
			val (code, reason) = parseV1ErrorBody(response.body)
			throw ConsentRequestError(response.status, code, reason)
		}
		return response.body
	}

	override fun fetchGvl(vendorIds: List<Int>?, url: String?): GlobalVendorList? {
		val ids = vendorIds.orEmpty().filter { it > 0 }.distinct().sorted().map { it.toLong() }
		val body = getJson("gvl", withIds(url ?: DEFAULT_GVL_ENDPOINT, "vendorIds", ids)) ?: return null
		val parsed = try {
			parseJsonObject(body, "GlobalVendorList")
		} catch (_: PolicyDecodeException) {
			return null
		}
		return GlobalVendorListJson.read(parsed)
	}

	override fun fetchAdTechProviders(providerIds: List<Long>, url: String?): List<AdTechProvider>? {
		val ids = providerIds.filter { it > 0 }.distinct().sorted()
		if (ids.isEmpty()) return emptyList()
		val body = getJson("additional-consent", withIds(url ?: DEFAULT_AD_TECH_PROVIDERS_ENDPOINT, "ids", ids)) ?: return null
		val parsed = try {
			kotlinx.serialization.json.Json.parseToJsonElement(body)
		} catch (_: Exception) {
			return null
		}
		val allowed = ids.toSet()
		AdditionalConsent.providers(parsed)?.let { list -> return list.filter { it.id in allowed } }
		val keyed = (parsed as? JsonObject)?.get("providers") as? JsonObject ?: return null
		val rows = keyed.values.filter { entry ->
			((entry as? JsonObject)?.get("id") as? JsonPrimitive)?.content?.toLongOrNull() in allowed
		}
		return AdditionalConsent.providers(JsonArray(rows))
	}

	override fun init(query: V3InitQuery): V3InitOutput {
		val qs = buildInitQuery(query)
		val url = if (qs.isEmpty()) "$baseUrl${V3Routes.INIT}" else "$baseUrl${V3Routes.INIT}?$qs"
		val reqHeaders = buildMap {
			putAll(headers)
			val platform = headers[InthProtocol.PLATFORM_HEADER]
			val pkg = when (platform?.substringBefore("->")) {
				InthProtocol.PLATFORM_REACT_NATIVE -> "@inth/react-native"
				InthProtocol.PLATFORM_NITRO_UI -> "@inth/nitro-ui"
				else -> "inth-kotlin"
			}
			val version = platform?.substringAfter("->", InthProtocol.DEFAULT_SDK_VERSION) ?: InthProtocol.DEFAULT_SDK_VERSION
			put("x-inth-sdk", "$pkg@$version; mode=hosted")
			testContext?.takeIf { it.isNotBlank() }?.let { put(PolicyTransport.TEST_CONTEXT_HEADER, it) }
		}
		val response = send(
			V3Routes.INIT,
			initTimeoutMs,
			HttpRequest(
				method = HttpRequest.GET,
				url = url,
				headers = reqHeaders,
			),
		)
		if (!response.ok) {
			val (code, reason) = parseV1ErrorBody(response.body)
			throw ConsentRequestError(response.status, code, reason)
		}
		val body = parseJsonObject(response.body.orEmpty(), "V3InitOutput")
		if (!V3InitOutput.isSchema3(body)) {
			throw UnsupportedInitSchemaError()
		}
		return V3InitOutput.decode(body)
	}

	override fun state(body: V3StateRequest): V3State {
		val reqHeaders = buildMap {
			putAll(headers)
			testContext?.takeIf { it.isNotBlank() }?.let { put(PolicyTransport.TEST_CONTEXT_HEADER, it) }
			put("content-type", "application/json")
		}
		val response = send(
			V3Routes.STATE,
			stateTimeoutMs,
			HttpRequest(
				method = HttpRequest.POST,
				url = "$baseUrl${V3Routes.STATE}",
				headers = reqHeaders,
				body = canonicalize(body.toJsonElement()),
			),
		)
		if (!response.ok) {
			val (code, reason) = parseV1ErrorBody(response.body)
			throw ConsentRequestError(response.status, code, reason)
		}
		return V3State.decodeResponse(response.body.orEmpty())
	}

	override fun commands(batch: V3CommandBatch): V3CommandsResponse {
		val reqHeaders = buildMap {
			putAll(headers)
			put("content-type", "application/json")
		}
		val response = send(
			V3Routes.COMMANDS,
			commandsTimeoutMs,
			HttpRequest(
				method = HttpRequest.POST,
				url = "$baseUrl${V3Routes.COMMANDS}",
				headers = reqHeaders,
				body = canonicalize(batch.toJsonElement()),
			),
		)
		if (!response.ok) {
			val (code, reason) = parseV1ErrorBody(response.body)
			throw ConsentRequestError(response.status, code, reason)
		}
		return V3CommandsResponse.decode(response.body.orEmpty())
	}

	override fun impressions(body: V3ImpressionRequest) {
		val reqHeaders = buildMap {
			putAll(headers)
			put("content-type", "application/json")
		}
		val response = send(
			V3Routes.IMPRESSIONS,
			impressionsTimeoutMs,
			HttpRequest(
				method = HttpRequest.POST,
				url = "$baseUrl${V3Routes.IMPRESSIONS}",
				headers = reqHeaders,
				body = canonicalize(body.toJsonElement()),
			),
		)
		if (!response.ok) {
			val (code, reason) = parseV1ErrorBody(response.body)
			throw ConsentRequestError(response.status, code, reason)
		}
	}

	private fun buildInitQuery(query: V3InitQuery): String {
		val parts = ArrayList<String>(5)
		query.b?.let { parts.add("b=${encodeParam(it)}") }
		query.age?.let { parts.add("age=${encodeParam(it)}") }
		query.lang?.let { parts.add("lang=${encodeParam(it)}") }
		query.country?.takeIf { it.isNotEmpty() }?.let { parts.add("country=${encodeParam(it)}") }
		query.region?.takeIf { it.isNotEmpty() }?.let { parts.add("region=${encodeParam(it)}") }
		return parts.joinToString("&")
	}

	private fun encodeParam(value: String): String =
		URLEncoder.encode(value, "UTF-8").replace("+", "%20")
}

/**
 * Android's main thread, found by reflection so this module stays plain JVM. Android
 * refuses network calls there at once; handing one to a worker thread would trade
 * that refusal for a wait of the request's whole time limit.
 */
private fun isPlatformMainThread(): Boolean = MainThreadProbe.isMainThread()

private object MainThreadProbe {
	private val mainThread: Thread? = try {
		val looper = Class.forName("android.os.Looper")
		val main = looper.getMethod("getMainLooper").invoke(null)
		main?.let { looper.getMethod("getThread").invoke(it) as? Thread }
	} catch (_: Throwable) {
		null
	}

	fun isMainThread(): Boolean = mainThread != null && Thread.currentThread() === mainThread
}
