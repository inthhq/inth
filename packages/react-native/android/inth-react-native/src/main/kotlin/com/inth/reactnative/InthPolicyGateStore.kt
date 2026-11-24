package com.inth.reactnative

import com.inth.core.spi.KeyValueStore
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull

/**
 * What the pre-JS gate last saw: the `ClientPolicy`, the gate's view of the session
 * mirror, and the deliveries, all from the JavaScript session's last write.
 */
class InthPolicyGateSnapshot(
	val policy: InthGatePolicy,
	val state: InthGateState,
	val delivered: InthGateDeliveries,
	val semantics: List<String>?,
) {
	/** The gate at [at], in the device scope. */
	fun gate(at: String): InthPolicyGate = InthPolicyGate(policy, state, delivered, at, semantics = semantics)

	/** Whether [key] is open now. Closed when the stored inputs cannot be evaluated. */
	fun isOpen(
		key: String,
		nowMillis: Long = System.currentTimeMillis(),
	): Boolean =
		try {
			gate(InthGateCalendar.instant(nowMillis)).gate(key).open
		} catch (_: IllegalArgumentException) {
			false
		}
}

/**
 * Keeps the last `ClientPolicy` and record v4 in the kernel's protected store, so a
 * native SDK can read a permission before JavaScript starts (impl/sdk.md §4.7). The twin
 * of `InthPolicyGateStore` in Swift.
 *
 * Three items, each the JSON the JavaScript session wrote, verbatim:
 *
 * - [KEY_CLIENT_POLICY]: the `ClientPolicy`.
 * - [KEY_RECORD]: record v4 (`StoredStateV4`, `inth-v4`). Kept whole for the bridge; the
 *   gate reads only `v` and `context.policy` from it.
 * - [KEY_GATE_INPUT]: `{ v: 1, policy, state, delivered, semantics? }`, where `policy` is
 *   the `ClientPolicy` hash, `state` the session mirror's `grants`, `refusals`, `rights`,
 *   `objections` and `signals` with their `seq`, and `delivered` the engine's
 *   `Deliveries`. Record v4 cannot stand in for it: its decisions carry no order and
 *   leave out acts still in the outbox, so a refusal not yet acknowledged would read as
 *   an open gate.
 *
 * The three are read together and agree on the policy hash, or nothing is read.
 */
class InthPolicyGateStore(
	private val store: KeyValueStore,
) {
	/**
	 * Replaces all three items. The gate input goes first and comes back last, so an
	 * interrupted save leaves nothing a reader accepts rather than a newer policy with
	 * an older state.
	 */
	fun save(
		clientPolicy: String,
		record: String,
		gateInput: String,
	): Boolean =
		store.writeDurably(KEY_GATE_INPUT, null) &&
			store.writeDurably(KEY_CLIENT_POLICY, clientPolicy) &&
			store.writeDurably(KEY_RECORD, record) &&
			store.writeDurably(KEY_GATE_INPUT, gateInput)

	fun clear(): Boolean =
		store.writeDurably(KEY_GATE_INPUT, null) &&
			store.writeDurably(KEY_RECORD, null) &&
			store.writeDurably(KEY_CLIENT_POLICY, null)

	/** The stored snapshot, or null when an item is missing, unreadable, or written for another policy. */
	fun load(): InthPolicyGateSnapshot? {
		return try {
			val policy = InthGatePolicy.fromJson(parse(KEY_CLIENT_POLICY) ?: return null)
			val record = parse(KEY_RECORD) ?: return null
			val input = parse(KEY_GATE_INPUT) ?: return null
			val context = record["context"]
			when {
				record["v"].integer() != 4 -> null
				input["v"].integer() != GATE_INPUT_VERSION -> null
				input["policy"].text() != policy.hash -> null
				context != null && context != JsonNull && (context as? JsonObject)?.get("policy").text() != policy.hash -> null
				else ->
					InthPolicyGateSnapshot(
						policy = policy,
						state = InthGateState.fromJson(input["state"] as? JsonObject ?: return null),
						delivered = InthGateDeliveries.fromJson(input["delivered"] as? JsonObject ?: return null),
						semantics = (input["semantics"] as? JsonArray)?.map { it.text() ?: return null },
					)
			}
		} catch (_: IllegalArgumentException) {
			null
		}
	}

	private fun parse(key: String): JsonObject? = store.read(key)?.let { Json.parseToJsonElement(it) as? JsonObject }

	private fun JsonElement?.text(): String? = (this as? JsonPrimitive)?.takeIf { it.isString }?.content

	private fun JsonElement?.integer(): Int? = (this as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull

	companion object {
		const val KEY_CLIENT_POLICY = "com.inth.v2.client-policy"
		const val KEY_RECORD = "com.inth.v2.record"
		const val KEY_GATE_INPUT = "com.inth.v2.gate-input"
		internal const val GATE_INPUT_VERSION = 1
	}
}
