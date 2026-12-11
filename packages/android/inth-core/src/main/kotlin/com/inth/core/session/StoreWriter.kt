package com.inth.core.session

import com.inth.core.spi.KeyValueStore

/**
 * Writes through a [KeyValueStore] and answers whether the write is stored.
 *
 * [KeyValueStore.writeDurably] is the store's own answer. A key the store has
 * confirmed a durable write for once is opted in, so a `false` for it later is a write
 * that did not land (a full disk, a commit that failed): it is not tried again as a
 * plain [KeyValueStore.write], whose in-memory copy a read would see although nothing
 * reached storage. A key never confirmed gets the plain write, read back: the most a
 * store that does not opt in can say. The opt-in is per key because one store may route
 * keys to different backends (`SubjectPreservingStore` keeps the subject apart).
 */
internal class StoreWriter(private val store: KeyValueStore?) {
	private val confirmed: MutableSet<String> = java.util.concurrent.ConcurrentHashMap.newKeySet()

	/** True when [key] now holds [value] as far as the store can tell. */
	fun write(key: String, value: String?, requireDurable: Boolean = false): Boolean {
		val s = store ?: return true
		return try {
			when {
				s.writeDurably(key, value) -> {
					confirmed.add(key)
					true
				}
				requireDurable || key in confirmed -> false
				else -> {
					s.write(key, value)
					s.read(key) == value
				}
			}
		} catch (_: Exception) {
			false
		}
	}
}
