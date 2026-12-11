package com.inth.core.store

import com.inth.core.SubjectIdGenerator
import com.inth.core.model.ConsentSubject
import com.inth.core.session.SessionStoreKeys
import com.inth.core.spi.KeyValueStore
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.json.Json

/**
 * Storage keys shared by every Inth native core.
 */
object InthStoreKeys {
	const val SNAPSHOT = "com.inth.snapshot"
	const val SUBJECT = "com.inth.subject"
	const val PENDING = "com.inth.pending"
}

/** A stored subject id that this build cannot use, reported by the read that refused it. */
data class UnusableSubjectId(
	val id: String,
	val legacyUuidShape: Boolean,
)

/**
 * Typed persistence over a host [KeyValueStore].
 *
 * The policy session persists Record v4 (`com.inth.session.record`), its durable outbox
 * (`com.inth.session.outbox`), envelope bodies (`com.inth.session.bodies`), and cached
 * resolved policy (`com.inth.session.init`) through [keyValueStore], while keeping the
 * subject id in `com.inth.subject` (protected from keystore loss by [SubjectPreservingStore]).
 */
class InthStore(
	private val backend: KeyValueStore,
	private val json: Json = InthJson.storage,
	private val onReadFailure: (String, Throwable) -> Unit = { _, _ -> },
	private val tcStorageBus: TcStorageBusSink? = null,
) {
	/** Underlying encrypted/fallback store used by [com.inth.core.session.ConsentSession]. */
	internal val keyValueStore: KeyValueStore
		get() = backend

	/** A debug session may read and clear its own data only. It never publishes onto the real storage bus. */
	internal fun forDryRun(): InthStore {
		val prefix = "com.inth.dry-run."
		val isolated = object : KeyValueStore {
			override fun read(key: String): String? = backend.read(prefix + key)
			override fun write(key: String, value: String?) = backend.write(prefix + key, value)
			override fun writeDurably(key: String, value: String?): Boolean = backend.writeDurably(prefix + key, value)
			override fun keys(): Set<String> = backend.keys().filter { it.startsWith(prefix) }.map { it.removePrefix(prefix) }.toSet()
			override fun flush() = backend.flush()
		}
		return InthStore(isolated, json, onReadFailure)
	}

	private var busConfiguration: com.inth.core.iab.IabConfiguration? = null

	/** Signal the explicitly configured CMP before reading records or starting network work. */
	@Synchronized
	fun initializeTcStorageBus(configuration: com.inth.core.iab.IabConfiguration?) {
		busConfiguration = configuration
		publishTcStorageBus(null)
	}

	/** Publish the IABTCF_* and IABGPP_* storage bus projection. */
	@Synchronized
	internal fun publishTcStorageBus(
		envelope: SnapshotEnvelope?,
		gpp: Map<String, TcBusValue> = emptyMap(),
		configuration: com.inth.core.iab.IabConfiguration? = busConfiguration,
	) {
		val bus = tcStorageBus ?: return
		try {
			val values = if (envelope == null) {
				TcStorageBusProjection.detection(configuration) + gpp
			} else {
				TcStorageBusProjection.values(envelope, configuration) + gpp
			}
			if (values.isEmpty()) bus.clear() else bus.write(values)
		} catch (_: Exception) {
			try {
				bus.clear()
			} catch (_: Exception) {
				// Next publication retries.
			}
		}
	}

	private var unusableSubject: UnusableSubjectId? = null
	var subjectReplacementReason: String? = null
		private set

	fun hasConsentRecords(): Boolean =
		listOf(
			SessionStoreKeys.RECORD,
			SessionStoreKeys.OUTBOX,
			InthStoreKeys.SNAPSHOT,
			InthStoreKeys.PENDING,
		).any { key ->
			readRaw(key).fold(onSuccess = { it != null }, onFailure = { true })
		}

	/** Read the stored subject, or `null` when absent, unparseable, or unusable. */
	fun readSubject(): ConsentSubject? {
		unusableSubject = null
		subjectReplacementReason = null
		val raw = readRaw(InthStoreKeys.SUBJECT).getOrElse {
			subjectReplacementReason = "corrupt"
			return null
		}
		val stored = tryDecode(InthStoreKeys.SUBJECT, ConsentSubject.serializer(), raw = raw)
		if (stored == null) {
			subjectReplacementReason = if (raw == null) "missing" else "corrupt"
			return null
		}
		if (SubjectIdGenerator.isValid(stored.id)) {
			return stored
		}
		unusableSubject = UnusableSubjectId(
			id = stored.id,
			legacyUuidShape = SubjectIdGenerator.isLegacyUuidShape(stored.id),
		)
		return null
	}

	fun takeUnusableSubject(): UnusableSubjectId? = unusableSubject.also { unusableSubject = null }

	val hasUnusableSubject: Boolean
		get() = unusableSubject != null

	/** Persist [subject]. */
	fun writeSubject(subject: ConsentSubject) {
		backend.write(InthStoreKeys.SUBJECT, json.encodeToString(ConsentSubject.serializer(), subject))
	}

	/** Write the identity slot and report whether it reached durable storage. */
	fun writeSubjectDurably(subject: ConsentSubject): Boolean = try {
		backend.writeDurably(InthStoreKeys.SUBJECT, json.encodeToString(ConsentSubject.serializer(), subject))
	} catch (_: Exception) {
		false
	}

	/** Read a legacy [SnapshotEnvelope] from `com.inth.snapshot`, failing closed on retired/unknown fields. */
	fun readEnvelope(): SnapshotEnvelope? {
		if (hasUnusableSubject) return null
		return tryDecode(InthStoreKeys.SNAPSHOT, SnapshotEnvelope.serializer()) { raw ->
			RetiredWireFields.assertReadable(json, raw)
			RetiredWireFields.withoutDroppedFields(json, raw)
		}
	}

	/** Persist a [SnapshotEnvelope] to `com.inth.snapshot` (used by RN bridge compat tests and bus projection). */
	@Synchronized
	fun writeEnvelope(envelope: SnapshotEnvelope, publishBus: Boolean = true): Boolean {
		val raw = json.encodeToString(SnapshotEnvelope.serializer(), envelope)
		val written = try {
			backend.writeDurably(InthStoreKeys.SNAPSHOT, raw)
		} catch (_: Exception) {
			false
		}
		if (!written) {
			if (publishBus && envelope.iabConsent == null) publishTcStorageBus(null)
			return false
		}
		if (publishBus) publishTcStorageBus(envelope)
		return true
	}

	/** Drop stored consent state, keeping the subject id so identity survives. */
	fun clearConsentState() {
		backend.write(SessionStoreKeys.RECORD, null)
		backend.write(SessionStoreKeys.OUTBOX, null)
		backend.write(SessionStoreKeys.BODIES, null)
		backend.write(SessionStoreKeys.CACHED_INIT, null)
		backend.write(SessionStoreKeys.CACHED_INIT_TERRITORY, null)
		backend.write(InthStoreKeys.SNAPSHOT, null)
		backend.write(InthStoreKeys.PENDING, null)
		backend.flush()
		publishTcStorageBus(null)
	}

	@Synchronized
	fun rebuildTcStorageBus() {
		publishTcStorageBus(readEnvelope()?.copy(iabConsent = null))
	}

	fun flush() = backend.flush()

	private fun readRaw(key: String): Result<String?> =
		try {
			Result.success(backend.read(key))
		} catch (error: Exception) {
			onReadFailure(key, error)
			Result.failure(error)
		}

	private fun <T : Any> tryDecode(
		key: String,
		deserializer: DeserializationStrategy<T>,
		json: Json = this.json,
		raw: String? = readRaw(key).getOrNull(),
		prepare: (String) -> String = { it },
	): T? {
		if (raw.isNullOrEmpty()) return null
		return try {
			json.decodeFromString(deserializer, prepare(raw))
		} catch (error: Exception) {
			onReadFailure(key, error)
			null
		}
	}
}
