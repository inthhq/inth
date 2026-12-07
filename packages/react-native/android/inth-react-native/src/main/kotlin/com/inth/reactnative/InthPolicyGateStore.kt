package com.inth.reactnative

import android.content.Context
import android.util.Log
import com.inth.android.KeystoreKeyProvider
import com.inth.core.crypto.AesGcmCodec
import com.inth.core.spi.KeyValueStore
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import java.io.File
import java.io.IOException
import kotlin.math.roundToLong

/**
 * The contract-2 session's gate state as the JavaScript session last wrote it through
 * `setSessionGateState`: `NativeSessionGateState` in
 * `packages/react-native/src/protocol/snapshot.ts`, "Contract 2" in
 * `packages/native-protocol/CONTRACT.md`. The twin of `InthPolicyGateSnapshot` in Swift.
 */
class InthPolicyGateSnapshot(
	val status: String,
	/** Server clock minus device clock, in milliseconds. */
	val clockOffsetMs: Double,
	/** The server-clock instant JavaScript computed `gates` at. */
	val writtenAt: String,
	val subjectId: String,
	/** Null before the session's first `/init`. */
	val policy: InthGatePolicy?,
	val state: InthGateState,
	val delivered: InthGateDeliveries,
	val scope: String,
	val semantics: List<String>,
	/** What closes gates the input would open: `gateInput.hold` in core. */
	val hold: InthGateHold?,
	/** The operation keys the payload lists in `gates`. Any other key reads closed. */
	val operations: Set<String>,
) {
	/** The gate at [at], or null before any policy. */
	fun gate(at: String): InthPolicyGate? = policy?.let { InthPolicyGate(it, state, delivered, at, scope, semantics) }

	/**
	 * Whether [hold] closes [key]: every gate for `age`; for `failed`, the gate of an
	 * operation with any constraint whose requirement is not `exempt`.
	 */
	fun holds(key: String): Boolean =
		when (hold) {
			InthGateHold.Age -> true
			InthGateHold.Failed -> policy?.constraintsByOperation?.get(key).orEmpty().any { it.requirement != "exempt" }
			null -> false
		}

	/**
	 * The session's result for [key] at [at]: the gate's, closed with `policy-pending` added
	 * when [hold] closes it. Null before any policy or for an unlisted key.
	 */
	fun result(
		key: String,
		at: String,
	): InthGateResult? {
		if (key !in operations) return null
		return gate(at)?.let { held(key, it.gate(key)) }
	}

	/**
	 * The session's result for every operation of the policy at [at], as JavaScript
	 * computes `gates`. Empty before any policy.
	 */
	fun results(at: String): Map<String, InthGateResult> {
		val policy = policy ?: return emptyMap()
		val gate = gate(at) ?: return emptyMap()
		return policy.operations.associate { it.key to held(it.key, gate.gate(it.key)) }
	}

	private fun held(
		key: String,
		result: InthGateResult,
	): InthGateResult =
		if (holds(key)) result.copy(open = false, reasons = result.reasons + InthGateReason.PolicyPending) else result

	/**
	 * Whether [key] is open at the server-clock instant [at].
	 *
	 * Closed before any policy, for a key the payload does not list, when the inputs
	 * cannot be evaluated, and while [hold] closes it. [status] alone closes nothing.
	 */
	fun isOpen(
		key: String,
		at: String,
	): Boolean =
		try {
			result(key, at)?.open == true
		} catch (_: IllegalArgumentException) {
			false
		}

	/** Whether [key] is open now, on the device clock moved by [clockOffsetMs]. */
	fun isOpen(
		key: String,
		nowMillis: Long = System.currentTimeMillis(),
	): Boolean = isOpen(key, InthGateCalendar.instant(nowMillis + clockOffsetMs.roundToLong()))
}

/** `NativeSessionGateState.hold`. */
enum class InthGateHold(
	val wire: String,
) {
	/** An age change is being read: every gate is closed. */
	Age("age"),

	/** `/init` failed: every gate of an operation with a constraint that is not `exempt` is closed. */
	Failed("failed"),
}

/**
 * Keeps the contract-2 session's last gate state in protected storage, so a native SDK
 * can read a permission before JavaScript starts (impl/sdk.md §4.7). The twin of
 * `InthPolicyGateStore` in Swift.
 *
 * One item, [KEY_SESSION_GATE_STATE], holding the `NativeSessionGateState` JSON the
 * session wrote, verbatim. It carries the last `ClientPolicy` and record v4 alongside
 * the session mirror and deliveries the gate needs: record v4 cannot stand in for the
 * mirror, because its decisions carry no order and leave out acts still in the outbox,
 * so a refusal not yet acknowledged would read as an open gate.
 */
class InthPolicyGateStore(
	private val store: KeyValueStore,
) {
	/**
	 * Replaces the stored state with [state], the JSON `setSessionGateState` received.
	 * Writes and clears apply one at a time, in the order they are called.
	 *
	 * @return false when [state] does not parse, after removing the stored state so every
	 *   gate reads closed, or when the write did not reach storage.
	 */
	@Synchronized
	fun save(state: String): Boolean {
		if (parse(state) == null) {
			store.writeDurably(KEY_SESSION_GATE_STATE, null)
			return false
		}
		return store.writeDurably(KEY_SESSION_GATE_STATE, state)
	}

	/**
	 * Removes the stored state, so the pre-JS gate reads contract-1 state again.
	 *
	 * @return true once nothing is stored, including when nothing was.
	 */
	@Synchronized
	fun clear(): Boolean = store.writeDurably(KEY_SESSION_GATE_STATE, null)

	/** The stored snapshot, or null when nothing readable is stored. */
	fun load(): InthPolicyGateSnapshot? = store.read(KEY_SESSION_GATE_STATE)?.let(::parse)

	companion object {
		const val KEY_SESSION_GATE_STATE = "com.inth.v2.session-gate-state"

		/** Where the bridge writes: the app's no-backup files, encrypted with the core's keystore key. */
		fun create(context: Context): InthPolicyGateStore =
			InthPolicyGateStore(
				InthEncryptedItemStore(
					File(context.applicationContext.noBackupFilesDir, "inth-react-native"),
					AesGcmCodec(KeystoreKeyProvider(context.applicationContext)),
				),
			)

		/**
		 * The snapshot [json] describes, or null when it is not a `NativeSessionGateState`
		 * this build reads, or its record v4 was written for another policy.
		 */
		fun parse(json: String): InthPolicyGateSnapshot? =
			try {
				val payload = Json.parseToJsonElement(json) as? JsonObject
				payload?.let(::snapshot)
			} catch (_: IllegalArgumentException) {
				null
			}

		private fun snapshot(payload: JsonObject): InthPolicyGateSnapshot? {
			val record = payload["record"] as? JsonObject ?: return null
			if (payload["v"].integer() != 1 || payload["contract"].integer() != 2 || record["v"].integer() != 4) return null
			val policy =
				when (val raw = payload["policy"]) {
					null, JsonNull -> null
					is JsonObject -> InthGatePolicy.fromJson(raw)
					else -> return null
				}
			val written = (record["context"] as? JsonObject)?.get("policy").text()
			if (policy != null && written != null && written != policy.hash) return null
			val gates = payload["gates"] as? JsonObject ?: return null
			if ("hold" !in payload) return null
			val hold =
				when (val raw = payload["hold"]) {
					JsonNull -> null
					else -> InthGateHold.entries.firstOrNull { it.wire == raw.text() } ?: return null
				}
			return InthPolicyGateSnapshot(
				status = payload["status"].text() ?: return null,
				clockOffsetMs = (payload["clockOffsetMs"] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull ?: return null,
				writtenAt = payload["writtenAt"].text() ?: return null,
				subjectId = payload["subjectId"].text() ?: return null,
				policy = policy,
				state = InthGateState.fromJson(payload["state"] as? JsonObject ?: return null),
				delivered = InthGateDeliveries.fromJson(payload["delivered"] as? JsonObject ?: return null),
				scope = payload["scope"].text() ?: return null,
				semantics = (payload["semantics"] as? JsonArray)?.map { it.text() ?: return null } ?: return null,
				hold = hold,
				operations = gates.keys,
			)
		}

		private fun JsonElement?.text(): String? = (this as? JsonPrimitive)?.takeIf { it.isString }?.content

		private fun JsonElement?.integer(): Int? = (this as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull
	}
}

/**
 * One AES/GCM blob per key, one file per blob, written through a rename. The core's
 * encrypted store is not reachable from the binding, so the gate state keeps its own
 * file with the same key and framing.
 */
internal class InthEncryptedItemStore(
	private val directory: File,
	private val codec: AesGcmCodec,
) : KeyValueStore {
	override fun read(key: String): String? {
		val file = File(directory, key)
		if (!file.isFile) return null
		return try {
			codec.decrypt(file.readBytes())?.let { String(it, Charsets.UTF_8) }
		} catch (error: Exception) {
			Log.w(TAG, "Inth could not read the stored session gate state; the pre-JS gate reads closed", error)
			null
		}
	}

	override fun write(
		key: String,
		value: String?,
	) {
		writeDurably(key, value)
	}

	override fun writeDurably(
		key: String,
		value: String?,
	): Boolean {
		val file = File(directory, key)
		if (value == null) return !file.exists() || file.delete()
		val temp = File(directory, "$key.tmp")
		return try {
			if (!directory.isDirectory && !directory.mkdirs()) throw IOException("cannot create ${directory.absolutePath}")
			val blob = codec.encrypt(value.toByteArray(Charsets.UTF_8))
			temp.outputStream().use { stream ->
				stream.write(blob)
				stream.fd.sync()
			}
			if (!temp.renameTo(file)) throw IOException("cannot replace ${file.name}")
			true
		} catch (error: Exception) {
			Log.e(TAG, "Inth could not store the session gate state", error)
			temp.delete()
			false
		}
	}

	private companion object {
		const val TAG = "inth"
	}
}
