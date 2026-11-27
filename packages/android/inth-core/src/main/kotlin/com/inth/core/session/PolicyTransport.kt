package com.inth.core.session

import com.inth.core.policies.PolicyDecodeException
import com.inth.core.policies.canonicalize
import com.inth.core.policies.parseJsonObject
import com.inth.core.spi.HttpClient
import com.inth.core.spi.HttpRequest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.io.IOException
import java.net.URLEncoder

/** A consent request the backend answered with a non-2xx HTTP status. */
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

/** `/v1/consent/init` answered a body that is not wire schema 3. */
public class UnsupportedInitSchemaError :
	RuntimeException("/v1/consent/init answered a body that is not schema 3")

/** Schema-3 transport: `GET /v1/consent/init`, `POST /v1/consent/state`, `POST /v1/consent/commands`, `POST /v1/consent/impressions`. */
public interface PolicyTransport {
	public fun init(query: V3InitQuery): V3InitOutput
	public fun state(body: V3StateRequest): V3State
	public fun commands(batch: V3CommandBatch): V3CommandsResponse
	/** Best-effort first-layer experiment impression (`POST /v1/consent/impressions`). */
	public fun impressions(body: V3ImpressionRequest) {}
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
 */
public class PolicyHttpTransport(
	private val httpClient: HttpClient,
	backendUrl: String,
	private val headers: Map<String, String> = emptyMap(),
	private val testContext: String? = null,
) : PolicyTransport {
	private val baseUrl: String = backendUrl.trimEnd('/')

	override fun init(query: V3InitQuery): V3InitOutput {
		val qs = buildInitQuery(query)
		val url = if (qs.isEmpty()) "$baseUrl${V3Routes.INIT}" else "$baseUrl${V3Routes.INIT}?$qs"
		val reqHeaders = buildMap {
			putAll(headers)
			testContext?.takeIf { it.isNotBlank() }?.let { put(PolicyTransport.TEST_CONTEXT_HEADER, it) }
		}
		val response = httpClient.send(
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
		val response = httpClient.send(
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
		val response = httpClient.send(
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
		val response = httpClient.send(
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
		val parts = ArrayList<String>(3)
		query.b?.let { parts.add("b=${encodeParam(it)}") }
		query.age?.let { parts.add("age=${encodeParam(it)}") }
		query.lang?.let { parts.add("lang=${encodeParam(it)}") }
		return parts.joinToString("&")
	}

	private fun encodeParam(value: String): String =
		URLEncoder.encode(value, "UTF-8").replace("+", "%20")
}
