package com.inth.android

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Log
import com.inth.core.spi.SymmetricKeyProvider
import java.security.KeyStore
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import java.security.KeyStoreException

/**
 * Holds the AES key that protects stored consent in the AndroidKeyStore.
 *
 * The key material is generated inside the keystore and never leaves it: this
 * class only ever hands out a handle, so the plaintext consent envelope is never
 * assembled alongside its own key in Java heap.
 *
 * @param context any context; only the application context is used.
 * @param alias keystore entry name, versioned so a rotation can be added later.
 */
class KeystoreKeyProvider internal constructor(
	private val alias: String,
	private val load: () -> SecretKey?,
	private val create: () -> SecretKey,
) : SymmetricKeyProvider {
	constructor(
		@Suppress("UNUSED_PARAMETER") context: Context,
		alias: String = DEFAULT_ALIAS,
	) : this(alias, load = { loadFromKeyStore(alias) }, create = { generateInKeyStore(alias) })

	/** For tests: [load] reads the alias, [create] makes it in the keystore. */
	internal constructor(load: () -> SecretKey?, create: () -> SecretKey) : this(DEFAULT_ALIAS, load, create)

	@Volatile
	private var cached: SecretKey? = null

	/** Return the alias-backed key, creating it on first use. */
	override fun key(): SecretKey {
		cached?.let { return it }
		return synchronized(this) {
			cached ?: loadOrCreate().also { cached = it }
		}
	}

	/** Destroy the key, which makes everything already stored unreadable. */
	override fun deleteKey() {
		synchronized(this) {
			cached = null
			val store = keyStore()
			store.load(null)
			if (store.containsAlias(alias)) {
				store.deleteEntry(alias)
			}
		}
	}

	private fun loadOrCreate(): SecretKey {
		load()?.let { return it }
		return try {
			create()
		} catch (error: Exception) {
			// A key generated outside the keystore would live only in this process: what
			// it encrypts now could not be read on the next launch, which would serve
			// deny-all and the banner on every relaunch while each write reported success.
			// Report a lost key instead, so the store steps down to its durable fallback.
			Log.w(TAG, "keystore key generation failed; consent storage falls back", error)
			throw KeyStoreException("cannot create the Inth key in AndroidKeyStore", error)
		}
	}

	private fun keyStore(): KeyStore = KeyStore.getInstance(ANDROID_KEY_STORE)

	private companion object {
		fun loadFromKeyStore(alias: String): SecretKey? {
			val store = KeyStore.getInstance(ANDROID_KEY_STORE)
			store.load(null)
			return store.getKey(alias, null) as? SecretKey
		}

		fun generateInKeyStore(alias: String): SecretKey {
			val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEY_STORE)
			generator.init(
				KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
					.setBlockModes(KeyProperties.BLOCK_MODE_GCM)
					.setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
					.setKeySize(KEY_SIZE_BITS)
					// Deliberately not requiring user presence or a locked device: the
					// data is consent state, and a gate that cannot read it denies, which
					// would break ad SDK initialisation on a locked-first-unlock path.
					.build(),
			)
			return generator.generateKey()
		}

		const val ANDROID_KEY_STORE = "AndroidKeyStore"
		const val DEFAULT_ALIAS = "com.inth.consent.key.v1"
		const val KEY_SIZE_BITS = 256
		const val TAG = "inth"
	}
}
