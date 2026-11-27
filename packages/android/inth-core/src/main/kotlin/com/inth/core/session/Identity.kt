package com.inth.core.session

import com.inth.core.policies.canonicalize
import com.inth.core.policies.parseJsonObject
import com.inth.core.policies.sha256Hex
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.util.Base64

private fun jwtClaimsOf(token: String): JsonObject? {
	val parts = token.split('.')
	if (parts.size != 3) return null
	val payload = parts[1]
	if (payload.isEmpty()) return null
	return try {
		val decoded = Base64.getUrlDecoder().decode(payload)
		parseJsonObject(String(decoded, Charsets.UTF_8), "jwt")
	} catch (_: Exception) {
		null
	}
}

/**
 * A JWT's `iss` and `sub` as a tagged JSON tuple, matching `packages/sdk/core/src/session/identity.ts`,
 * so refreshed tokens for the same person map to the same account key.
 */
public fun accountClaim(token: String): String {
	val claims = jwtClaimsOf(token)
	val sub = (claims?.get("sub") as? JsonPrimitive)?.takeIf { it.isString }?.content
	if (sub == null) {
		return canonicalize(JsonArray(listOf(JsonPrimitive("token"), JsonPrimitive(token))))
	}
	val iss = (claims["iss"] as? JsonPrimitive)?.takeIf { it.isString }?.content
	return canonicalize(
		JsonArray(
			listOf(
				JsonPrimitive("jwt"),
				iss?.let(::JsonPrimitive) ?: JsonNull,
				JsonPrimitive(sub),
			),
		),
	)
}

/** Account key derived from an identity token, or `null` when anonymous. */
public fun accountOf(identityToken: String?): String? =
	identityToken?.let { "account:${sha256Hex(accountClaim(it)).take(32)}" }
