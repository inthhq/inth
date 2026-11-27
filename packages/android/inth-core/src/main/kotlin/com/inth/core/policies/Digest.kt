package com.inth.core.policies

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.math.BigInteger
import java.security.MessageDigest
import java.text.Normalizer
import kotlin.math.abs
import kotlin.math.ceil

/**
 * Computes a typed SHA-256 digest (`"<type>:<hex>"`) over the RFC 8785 canonical JSON
 * form of [value], with every string normalized to Unicode NFC.
 *
 * When [value] is a JSON object and [exclude] is non-empty, top-level fields named in
 * [exclude] are omitted from the preimage before hashing.
 *
 * @throws IllegalArgumentException if [value] contains non-finite numbers, lone UTF-16
 *   surrogates, or object property names that collide after NFC normalization.
 */
public fun digest(
	type: String,
	value: JsonElement,
	exclude: Set<String> = emptySet(),
): String {
	val preimage =
		if (exclude.isNotEmpty() && value is JsonObject) {
			JsonObject(value.filterKeys { it !in exclude })
		} else {
			value
		}
	return "$type:${sha256Hex(canonicalize(preimage))}"
}

/** Compares two strings by UTF-16 code units, matching RFC 8785 and JavaScript `<`. */
internal fun compareCodeUnits(a: String, b: String): Int = a.compareTo(b)

/**
 * Normalizes [text] to Unicode NFC after rejecting lone UTF-16 surrogates, matching
 * RFC 8785 §3.2.2.2 and the TypeScript engine's `canonicalString`.
 */
internal fun canonicalString(text: String): String {
	var ascii = true
	var i = 0
	val len = text.length
	while (i < len) {
		val c = text[i]
		if (c.code > 0x7F) {
			ascii = false
			if (c.isHighSurrogate()) {
				if (i + 1 >= len || !text[i + 1].isLowSurrogate()) {
					throw IllegalArgumentException("Canonical JSON has no lone surrogates")
				}
				i += 1
			} else if (c.isLowSurrogate()) {
				throw IllegalArgumentException("Canonical JSON has no lone surrogates")
			}
		}
		i += 1
	}
	return if (ascii) text else Normalizer.normalize(text, Normalizer.Form.NFC)
}

/** Formats [value] as RFC 8785 canonical JSON with NFC-normalized strings. */
internal fun canonicalize(value: JsonElement): String {
	val out = StringBuilder()
	appendCanonical(out, value)
	return out.toString()
}

private fun appendCanonical(out: StringBuilder, value: JsonElement) {
	when (value) {
		is JsonNull -> out.append("null")
		is JsonPrimitive -> {
			if (value.isString) {
				appendQuotedString(out, canonicalString(value.content))
			} else {
				val raw = value.content
				when (raw) {
					"true", "false" -> out.append(raw)
					else -> {
						val number = raw.toDoubleOrNull()
							?: throw IllegalArgumentException("Canonical JSON cannot serialize primitive: $raw")
						out.append(formatCanonicalNumber(number))
					}
				}
			}
		}
		is JsonArray -> {
			out.append('[')
			for (i in value.indices) {
				if (i > 0) out.append(',')
				appendCanonical(out, value[i])
			}
			out.append(']')
		}
		is JsonObject -> {
			val entries = ArrayList<Pair<String, JsonElement>>(value.size)
			for ((key, entry) in value) {
				entries.add(canonicalString(key) to entry)
			}
			entries.sortWith { a, b -> compareCodeUnits(a.first, b.first) }
			for (i in 1 until entries.size) {
				if (entries[i - 1].first == entries[i].first) {
					throw IllegalArgumentException("Canonical JSON has no duplicate property names")
				}
			}
			out.append('{')
			for (i in entries.indices) {
				if (i > 0) out.append(',')
				appendQuotedString(out, entries[i].first)
				out.append(':')
				appendCanonical(out, entries[i].second)
			}
			out.append('}')
		}
	}
}

private val HEX_DIGITS = charArrayOf(
	'0', '1', '2', '3', '4', '5', '6', '7',
	'8', '9', 'a', 'b', 'c', 'd', 'e', 'f',
)

private fun appendQuotedString(out: StringBuilder, text: String) {
	out.append('"')
	for (i in 0 until text.length) {
		when (val c = text[i]) {
			'"' -> out.append("\\\"")
			'\\' -> out.append("\\\\")
			'\b' -> out.append("\\b")
			'\u000C' -> out.append("\\f")
			'\n' -> out.append("\\n")
			'\r' -> out.append("\\r")
			'\t' -> out.append("\\t")
			else -> {
				val code = c.code
				if (code < 0x20) {
					out.append("\\u00")
					out.append(HEX_DIGITS[(code ushr 4) and 0xF])
					out.append(HEX_DIGITS[code and 0xF])
				} else {
					out.append(c)
				}
			}
		}
	}
	out.append('"')
}

private const val MAX_SAFE_INTEGER = 9_007_199_254_740_991.0
private const val LOG10_2 = 0.3010299956639812
private val BIG_TWO = BigInteger.valueOf(2L)
private val BIG_FOUR = BigInteger.valueOf(4L)
private val BIG_TEN = BigInteger.TEN

/**
 * Formats an IEEE-754 double according to ECMAScript `Number::toString(x, 10)` and
 * RFC 8785 §3.2.2.3. Uses exact Burger-Dybvig decimal conversion from the IEEE-754 bit
 * representation so every double matches V8/ECMAScript across all JDK and Android versions.
 */
internal fun formatCanonicalNumber(value: Double): String {
	if (!value.isFinite()) {
		throw IllegalArgumentException("Canonical JSON has no NaN or Infinity")
	}
	if (value == 0.0) {
		return "0"
	}
	if (value < 0.0) {
		return "-${formatPositiveDouble(-value)}"
	}
	return formatPositiveDouble(value)
}

private fun formatPositiveDouble(value: Double): String {
	// Fast path for exact safe integers (all sequence numbers, counts, vendor IDs, ages).
	if (value <= MAX_SAFE_INTEGER) {
		val asLong = value.toLong()
		if (asLong.toDouble() == value) {
			return asLong.toString()
		}
	}

	val bits = java.lang.Double.doubleToRawLongBits(value)
	val ieeeExp = ((bits ushr 52) and 0x7FFL).toInt()
	val ieeeMantissa = bits and 0x000F_FFFF_FFFF_FFFFL

	val m: Long
	val e: Int
	if (ieeeExp == 0) {
		// Subnormal: value = ieeeMantissa * 2^-1074
		m = ieeeMantissa
		e = -1074
	} else {
		// Normal: value = (2^52 + ieeeMantissa) * 2^(ieeeExp - 1075)
		m = ieeeMantissa or (1L shl 52)
		e = ieeeExp - 1075
	}

	val acceptBounds = (m and 1L) == 0L
	val lowerBoundaryIsCloser = ieeeMantissa == 0L && ieeeExp > 1

	var r: BigInteger
	var s: BigInteger
	var mPlus: BigInteger
	var mMinus: BigInteger

	if (lowerBoundaryIsCloser) {
		if (e >= 0) {
			r = BigInteger.valueOf(m).shiftLeft(e + 2)
			s = BIG_FOUR
			mPlus = BigInteger.ONE.shiftLeft(e + 1)
			mMinus = BigInteger.ONE.shiftLeft(e)
		} else {
			r = BigInteger.valueOf(m).shiftLeft(2)
			s = BigInteger.ONE.shiftLeft(2 - e)
			mPlus = BIG_TWO
			mMinus = BigInteger.ONE
		}
	} else {
		if (e >= 0) {
			r = BigInteger.valueOf(m).shiftLeft(e + 1)
			s = BIG_TWO
			mPlus = BigInteger.ONE.shiftLeft(e)
			mMinus = mPlus
		} else {
			r = BigInteger.valueOf(m).shiftLeft(1)
			s = BigInteger.ONE.shiftLeft(1 - e)
			mPlus = BigInteger.ONE
			mMinus = BigInteger.ONE
		}
	}

	val bitLen = 64 - java.lang.Long.numberOfLeadingZeros(m)
	var k = ceil((e + bitLen - 1) * LOG10_2).toInt()
	if (k > 0) {
		s = s.multiply(BIG_TEN.pow(k))
	} else if (k < 0) {
		val scale = BIG_TEN.pow(-k)
		r = r.multiply(scale)
		mPlus = mPlus.multiply(scale)
		mMinus = mMinus.multiply(scale)
	}

	while (if (acceptBounds) r.add(mPlus) >= s else r.add(mPlus) > s) {
		s = s.multiply(BIG_TEN)
		k += 1
	}
	while (if (acceptBounds) r.add(mPlus).multiply(BIG_TEN) < s else r.add(mPlus).multiply(BIG_TEN) <= s) {
		r = r.multiply(BIG_TEN)
		mPlus = mPlus.multiply(BIG_TEN)
		mMinus = mMinus.multiply(BIG_TEN)
		k -= 1
	}

	val digits = StringBuilder(20)
	while (true) {
		val qr = r.multiply(BIG_TEN).divideAndRemainder(s)
		val d = qr[0].toInt()
		r = qr[1]
		mPlus = mPlus.multiply(BIG_TEN)
		mMinus = mMinus.multiply(BIG_TEN)
		val low = if (acceptBounds) r <= mMinus else r < mMinus
		val high = if (acceptBounds) r.add(mPlus) >= s else r.add(mPlus) > s
		if (!low && !high) {
			digits.append('0' + d)
		} else if (low && !high) {
			digits.append('0' + d)
			break
		} else if (!low && high) {
			digits.append('0' + (d + 1))
			break
		} else {
			val cmp = r.shiftLeft(1).compareTo(s)
			val chosen =
				when {
					cmp < 0 -> d
					cmp > 0 -> d + 1
					else -> if (d % 2 == 0) d else d + 1
				}
			digits.append('0' + chosen)
			break
		}
	}

	return formatEcmaDecimal(digits.toString(), k)
}

/**
 * Formats shortest decimal representation `(digits, n)` where the value is
 * `0.<digits> * 10^n`, per ECMA-262 §6.1.6.1.20.
 */
private fun formatEcmaDecimal(digits: String, n: Int): String {
	val k = digits.length
	return when {
		k <= n && n <= 21 -> buildString(n) {
			append(digits)
			repeat(n - k) { append('0') }
		}
		n in 1..21 -> buildString(k + 1) {
			append(digits, 0, n)
			append('.')
			append(digits, n, k)
		}
		n in -5..0 -> buildString(2 - n + k) {
			append("0.")
			repeat(-n) { append('0') }
			append(digits)
		}
		else -> buildString(k + 8) {
			append(digits[0])
			if (k > 1) {
				append('.')
				append(digits, 1, k)
			}
			val exp = n - 1
			append('e')
			append(if (exp >= 0) '+' else '-')
			append(abs(exp))
		}
	}
}

/** Lowercase hex SHA-256 digest of the UTF-8 encoding of [input]. */
internal fun sha256Hex(input: String): String {
	val hash = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
	val out = CharArray(hash.size * 2)
	for (i in hash.indices) {
		val b = hash[i].toInt() and 0xFF
		out[i * 2] = HEX_DIGITS[b ushr 4]
		out[i * 2 + 1] = HEX_DIGITS[b and 0x0F]
	}
	return String(out)
}
