package com.inth.reactnative

/**
 * An instant or `consentMax`/`noticeRepeat` deadline, exact to the nanosecond. The Kotlin
 * twin of `ExactInstant` in `@inth/policy-packs` (`src/internal/calendar.ts`), carrying
 * only what `gate` needs from it.
 *
 * The TypeScript engine keeps days as `bigint` so a deadline past year 9999 stays exact.
 * The gate only compares a deadline with an instant (which has a four-digit year) and
 * prints one that is not past 9999, so every deadline past 9999-12-31 is the same value
 * here, [BEYOND], which sorts after every instant and prints as `null`, as `toInstant`
 * does.
 */
internal data class InthGateInstant(
	/** Days since 1970-01-01. */
	val day: Long,
	/** Nanoseconds into the day. */
	val ns: Long,
) : Comparable<InthGateInstant> {
	override fun compareTo(other: InthGateInstant): Int =
		if (day != other.day) day.compareTo(other.day) else ns.compareTo(other.ns)

	companion object {
		val BEYOND = InthGateInstant(Long.MAX_VALUE, 0)
	}
}

/** An instant or a period the engine would reject with a `RangeError`. */
class InthGateCalendarException(
	message: String,
) : IllegalArgumentException(message)

/**
 * ISO 8601 periods and RFC 3339 UTC instants without `java.time`, so every device gives
 * the TypeScript engine's answer (spec D7). The twin of `InthGateCalendar` in Swift.
 */
internal object InthGateCalendar {
	private const val NS_PER_SECOND = 1_000_000_000L
	private const val SECONDS_PER_DAY = 86_400L
	private const val NS_PER_DAY = SECONDS_PER_DAY * NS_PER_SECOND

	/** Digits past which a period component reaches past year 9999 on its own, even in seconds. */
	private const val MAX_COMPONENT_DIGITS = 15

	/** Months that take any four-digit year past 9999. */
	private const val MONTHS_PAST_LAST_YEAR = 10_000L * 12

	val LAST_DAY = daysFromCivil(9999, 12, 31)

	private class Period {
		var years = 0L
		var months = 0L
		var weeks = 0L
		var days = 0L
		var hours = 0L
		var minutes = 0L
		var seconds = 0L
		var beyond = false
	}

	// Howard Hinnant's civil-date algorithms (public domain).

	fun daysFromCivil(
		year: Long,
		month: Long,
		day: Long,
	): Long {
		val y = if (month <= 2) year - 1 else year
		val era = Math.floorDiv(y, 400L)
		val yoe = y - era * 400
		val mp = (month + 9) % 12
		val doy = (153 * mp + 2) / 5 + day - 1
		val doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
		return era * 146_097 + doe - 719_468
	}

	private fun civilFromDays(days: Long): Triple<Long, Long, Long> {
		val z = days + 719_468
		val era = Math.floorDiv(z, 146_097L)
		val doe = z - era * 146_097
		val yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365
		val doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
		val mp = (5 * doy + 2) / 153
		val day = doy - (153 * mp + 2) / 5 + 1
		val month = if (mp < 10) mp + 3 else mp - 9
		return Triple(yoe + era * 400 + (if (month <= 2) 1 else 0), month, day)
	}

	private fun daysInMonth(
		year: Long,
		month: Long,
	): Long =
		when (month) {
			2L -> if ((year % 4 == 0L && year % 100 != 0L) || year % 400 == 0L) 29 else 28
			4L, 6L, 9L, 11L -> 30
			else -> 31
		}

	private fun isDigit(c: Char): Boolean = c in '0'..'9'

	private fun number(
		text: String,
		from: Int,
		end: Int,
	): Long {
		var value = 0L
		for (index in from until end) value = value * 10 + (text[index] - '0')
		return value
	}

	/**
	 * `^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,9})?Z$`, then a calendar
	 * date and a clock time, as `parseInstant` checks them.
	 */
	fun parseInstant(text: String): InthGateInstant {
		val invalid = { InthGateCalendarException("Not an RFC 3339 UTC instant: $text") }
		if (text.length < 20 || text.last() != 'Z' || text[4] != '-' || text[7] != '-' || text[10] != 'T' ||
			text[13] != ':' || text[16] != ':'
		) {
			throw invalid()
		}
		for (index in intArrayOf(0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18)) {
			if (!isDigit(text[index])) throw invalid()
		}
		var fraction = 0L
		if (text.length > 20) {
			val digits = text.length - 21
			if (text[19] != '.' || digits !in 1..9 || !(20 until text.length - 1).all { isDigit(text[it]) }) {
				throw invalid()
			}
			fraction = number(text, 20, text.length - 1)
			repeat(9 - digits) { fraction *= 10 }
		}
		val year = number(text, 0, 4)
		val month = number(text, 5, 7)
		val day = number(text, 8, 10)
		if (month !in 1..12 || day < 1 || day > daysInMonth(year, month)) throw invalid()
		val hours = number(text, 11, 13)
		val minutes = number(text, 14, 16)
		val seconds = number(text, 17, 19)
		if (hours > 23 || minutes > 59 || seconds > 59) throw invalid()
		return InthGateInstant(
			daysFromCivil(year, month, day),
			((hours * 60 + minutes) * 60 + seconds) * NS_PER_SECOND + fraction,
		)
	}

	/** `^P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+S)?)?$`. */
	private fun parsePeriod(text: String): Period {
		val invalid = { InthGateCalendarException("Not an ISO 8601 period: $text") }
		if (text.length < 2 || text[0] != 'P') throw invalid()
		val period = Period()
		var index = 1
		var next = 0

		fun component(designators: String): Pair<Int, Long> {
			val start = index
			while (index < text.length && isDigit(text[index])) index += 1
			if (index == start || index >= text.length) throw invalid()
			val slot = designators.indices.firstOrNull { it >= next && designators[it] == text[index] } ?: throw invalid()
			var first = start
			while (index - first > 1 && text[first] == '0') first += 1
			val end = index
			index += 1
			next = slot + 1
			if (end - first > MAX_COMPONENT_DIGITS) {
				period.beyond = true
				return slot to 0L
			}
			return slot to number(text, first, end)
		}

		while (index < text.length && text[index] != 'T') {
			val (slot, value) = component("YMWD")
			when (slot) {
				0 -> period.years = value
				1 -> period.months = value
				2 -> period.weeks = value
				else -> period.days = value
			}
		}
		if (index < text.length) {
			index += 1
			if (index >= text.length || !isDigit(text[index])) throw invalid()
			next = 0
			while (index < text.length) {
				val (slot, value) = component("HMS")
				when (slot) {
					0 -> period.hours = value
					1 -> period.minutes = value
					else -> period.seconds = value
				}
			}
		}
		return period
	}

	private fun addMonths(
		day: Long,
		months: Long,
	): Long {
		if (months == 0L) return day
		val (year, month, dom) = civilFromDays(day)
		val index = year * 12 + (month - 1) + months
		val nextYear = Math.floorDiv(index, 12L)
		val nextMonth = index - nextYear * 12 + 1
		return daysFromCivil(nextYear, nextMonth, minOf(dom, daysInMonth(nextYear, nextMonth)))
	}

	/** `at + period` with month-end clamping, then weeks and days, then the time part. */
	private fun add(
		at: InthGateInstant,
		p: Period,
	): InthGateInstant {
		val months = p.years * 12 + p.months
		if (p.beyond || months >= MONTHS_PAST_LAST_YEAR) return InthGateInstant.BEYOND
		val seconds = p.hours * 3600 + p.minutes * 60 + p.seconds
		val ns = at.ns + (seconds % SECONDS_PER_DAY) * NS_PER_SECOND
		val day = addMonths(at.day, months) + p.weeks * 7 + p.days + seconds / SECONDS_PER_DAY + ns / NS_PER_DAY
		return if (day > LAST_DAY) InthGateInstant.BEYOND else InthGateInstant(day, ns % NS_PER_DAY)
	}

	/** The earliest of `at + p` over `periods`; null when `periods` is empty (`pickExact(at, periods, 'earliest')`). */
	fun earliest(
		at: String,
		periods: List<String>,
	): InthGateInstant? {
		val start = parseInstant(at)
		var best: InthGateInstant? = null
		for (period in periods) {
			val candidate = add(start, parsePeriod(period))
			if (best == null || candidate < best) best = candidate
		}
		return best
	}

	/** `addPeriod`: `at + period`, or null past year 9999. */
	fun addPeriod(
		at: String,
		period: String,
	): String? = toInstant(add(parseInstant(at), parsePeriod(period)))

	private fun pad(
		value: Long,
		width: Int,
	): String = value.toString().padStart(width, '0')

	/**
	 * RFC 3339 with 3, 6 or 9 fraction digits (the fewest that stay exact), or null past
	 * 9999-12-31T23:59:59.999999999Z.
	 */
	fun toInstant(at: InthGateInstant): String? {
		if (at.day > LAST_DAY) return null
		val (year, month, day) = civilFromDays(at.day)
		val seconds = at.ns / NS_PER_SECOND
		val fraction = at.ns % NS_PER_SECOND
		val text = StringBuilder()
			.append(pad(year, 4)).append('-').append(pad(month, 2)).append('-').append(pad(day, 2)).append('T')
			.append(pad(seconds / 3600, 2)).append(':').append(pad(seconds / 60 % 60, 2)).append(':')
			.append(pad(seconds % 60, 2))
		if (fraction != 0L) {
			text.append('.')
			when {
				fraction % 1_000_000 == 0L -> text.append(pad(fraction / 1_000_000, 3))
				fraction % 1000 == 0L -> text.append(pad(fraction / 1000, 6))
				else -> text.append(pad(fraction, 9))
			}
		}
		return text.append('Z').toString()
	}

	/** The device clock as an `Instant`, to the millisecond. */
	fun instant(epochMillis: Long): String {
		val day = Math.floorDiv(epochMillis, 86_400_000L)
		// A device clock is never past year 9999.
		return toInstant(InthGateInstant(day, (epochMillis - day * 86_400_000L) * 1_000_000)) ?: ""
	}
}
