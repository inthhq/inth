package com.inth.core.session

import com.inth.core.spi.KeyValueStore

/**
 * Writes through a [KeyValueStore] and answers whether the write is stored.
 *
 * [KeyValueStore.writeDurably] is the store's own answer. A store that has confirmed
 * a durable write once opted in, so a `false` from it later is a write that did not
 * land (a full disk, a commit that failed): it is not tried again as a plain
 * [KeyValueStore.write], whose in-memory copy a read would see although nothing
 * reached storage. A store that never confirms one gets the plain write, read back:
 * the most such a store can say.
 */
internal class StoreWriter(private val store: KeyValueStore?) {
	@Volatile
	private var confirms = false

	/** True when [key] now holds [value] as far as the store can tell. */
	fun write(key: String, value: String?): Boolean {
		val s = store ?: return true
		return try {
			when {
				s.writeDurably(key, value) -> {
					confirms = true
					true
				}
				confirms -> false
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
