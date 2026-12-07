package com.inth.core.policies

import java.math.BigInteger
import java.util.concurrent.ConcurrentHashMap

/** Parsed ISO 8601 calendar period with exact arbitrary-precision components. */
internal data class ParsedPeriod(
	val years: BigInteger,
	val months: BigInteger,
	val weeks: BigInteger,
	val days: BigInteger,
	val hours: BigInteger,
	val minutes: BigInteger,
	val seconds: BigInteger,
)

/** An instant or deadline, exact to the nanosecond and unbounded in years. */
internal data class ExactInstant(
	/** Days since 1970-01-01. */
	val day: BigInteger,
	/** Nanoseconds into the day (`0 until 86_400_000_000_000L`). */
	val ns: Long,
) : Comparable<ExactInstant> {
	override fun compareTo(other: ExactInstant): Int = compareExact(this, other)
}

internal enum class DeadlinePick {
	EARLIEST,
	LATEST,
}

private const val NS_PER_MS = 1_000_000L
private const val NS_PER_SECOND = 1_000_000_000L
private const val NS_PER_MINUTE = 60L * NS_PER_SECOND
private const val NS_PER_HOUR = 60L * NS_PER_MINUTE
private const val NS_PER_DAY = 24L * NS_PER_HOUR
private const val DAYS_PER_CYCLE = 146_097L
private const val MONTHS_PER_CYCLE_INT = 4800

private val BIG_SECONDS_PER_DAY = BigInteger.valueOf(86_400L)
private val BIG_DAYS_PER_WEEK = BigInteger.valueOf(7L)
private val BIG_MONTHS_PER_YEAR = BigInteger.valueOf(12L)
private val BIG_DAYS_PER_CYCLE = BigInteger.valueOf(DAYS_PER_CYCLE)
private val BIG_YEARS_PER_CYCLE = BigInteger.valueOf(400L)
private val BIG_MONTHS_PER_CYCLE = BigInteger.valueOf(MONTHS_PER_CYCLE_INT.toLong())
private val BIG_3600 = BigInteger.valueOf(3600L)
private val BIG_60 = BigInteger.valueOf(60L)
private val BIG_LAST_YEAR = BigInteger.valueOf(9999L)
private val MONTH_DAYS_BOUND = BigInteger.ONE.shiftLeft(20)
private val NEG_MONTH_DAYS_BOUND = MONTH_DAYS_BOUND.negate()

private val LAST_DAY: BigInteger = daysFromCivil(BIG_LAST_YEAR, 12, 31)

/** `a / b` rounded toward negative infinity, for `b > 0`. */
private fun floorDiv(a: BigInteger, b: BigInteger): BigInteger {
	val qr = a.divideAndRemainder(b)
	return if (qr[1].signum() < 0) qr[0].subtract(BigInteger.ONE) else qr[0]
}

private fun isAsciiDigit(c: Char): Boolean = c in '0'..'9'

private fun parseSmallInt(text: String, from: Int, end: Int): Int {
	var value = 0
	for (i in from until end) {
		value = value * 10 + (text[i] - '0')
	}
	return value
}

// Howard Hinnant's civil-date algorithms (public domain), on one 400-year cycle.
private fun cycleDaysFromCivil(year: Int, month: Int, day: Int): Long {
	val y = (if (month <= 2) year - 1 else year).toLong()
	val era = Math.floorDiv(y, 400L)
	val yoe = y - era * 400L
	val mp = (month + 9) % 12
	val doy = (153L * mp + 2L) / 5L + day - 1L
	val doe = yoe * 365L + yoe / 4L - yoe / 100L + doy
	return era * DAYS_PER_CYCLE + doe - 719_468L
}

private fun cycleCivilFromDays(days: Long): Triple<Int, Int, Int> {
	val z = days + 719_468L
	val era = Math.floorDiv(z, DAYS_PER_CYCLE)
	val doe = z - era * DAYS_PER_CYCLE
	val yoe = (doe - doe / 1460L + doe / 36_524L - doe / 146_096L) / 365L
	val doy = doe - (365L * yoe + yoe / 4L - yoe / 100L)
	val mp = (5L * doy + 2L) / 153L
	val day = (doy - (153L * mp + 2L) / 5L + 1L).toInt()
	val month = (if (mp < 10L) mp + 3L else mp - 9L).toInt()
	val year = (yoe + era * 400L + (if (month <= 2) 1L else 0L)).toInt()
	return Triple(year, month, day)
}

private fun daysFromCivil(year: BigInteger, month: Int, day: Int): BigInteger {
	val cycles = floorDiv(year, BIG_YEARS_PER_CYCLE)
	val local = year.subtract(cycles.multiply(BIG_YEARS_PER_CYCLE)).toInt()
	return cycles.multiply(BIG_DAYS_PER_CYCLE).add(BigInteger.valueOf(cycleDaysFromCivil(local, month, day)))
}

private fun civilFromDays(days: BigInteger): Triple<BigInteger, Int, Int> {
	val cycles = floorDiv(days, BIG_DAYS_PER_CYCLE)
	val localDays = days.subtract(cycles.multiply(BIG_DAYS_PER_CYCLE)).toLong()
	val (localYear, month, day) = cycleCivilFromDays(localDays)
	return Triple(BigInteger.valueOf(localYear.toLong()).add(cycles.multiply(BIG_YEARS_PER_CYCLE)), month, day)
}

private fun isLeapYear(year: Int): Boolean =
	(year % 4 == 0 && year % 100 != 0) || year % 400 == 0

private fun monthLength(leap: Boolean, month: Int): Int =
	when (month) {
		2 -> if (leap) 29 else 28
		4, 6, 9, 11 -> 30
		else -> 31
	}

private fun daysInMonth(year: BigInteger, month: Int): Int {
	val mod = year.subtract(floorDiv(year, BIG_YEARS_PER_CYCLE).multiply(BIG_YEARS_PER_CYCLE)).toInt()
	return monthLength(isLeapYear(mod), month)
}

/** Parses an RFC 3339 UTC instant (`YYYY-MM-DDTHH:MM:SS(.f{1,9})?Z`). */
internal fun parseInstant(instant: String): ExactInstant {
	val len = instant.length
	if (len < 20 || instant[len - 1] != 'Z' ||
		instant[4] != '-' || instant[7] != '-' || instant[10] != 'T' ||
		instant[13] != ':' || instant[16] != ':'
	) {
		throw IllegalArgumentException("Not an RFC 3339 UTC instant: $instant")
	}
	for (idx in intArrayOf(0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18)) {
		if (!isAsciiDigit(instant[idx])) {
			throw IllegalArgumentException("Not an RFC 3339 UTC instant: $instant")
		}
	}
	var fraction = 0L
	if (len > 20) {
		val fracDigits = len - 21
		if (instant[19] != '.' || fracDigits !in 1..9) {
			throw IllegalArgumentException("Not an RFC 3339 UTC instant: $instant")
		}
		for (i in 20 until len - 1) {
			val c = instant[i]
			if (!isAsciiDigit(c)) {
				throw IllegalArgumentException("Not an RFC 3339 UTC instant: $instant")
			}
			fraction = fraction * 10L + (c - '0')
		}
		repeat(9 - fracDigits) { fraction *= 10L }
	}
	val year = parseSmallInt(instant, 0, 4)
	val month = parseSmallInt(instant, 5, 7)
	val day = parseSmallInt(instant, 8, 10)
	if (month !in 1..12 || day < 1 || day > monthLength(isLeapYear(year), month)) {
		throw IllegalArgumentException("Not a calendar date: $instant")
	}
	val hours = parseSmallInt(instant, 11, 13)
	val minutes = parseSmallInt(instant, 14, 16)
	val seconds = parseSmallInt(instant, 17, 19)
	if (hours > 23 || minutes > 59 || seconds > 59) {
		throw IllegalArgumentException("Not a clock time: $instant")
	}
	return ExactInstant(
		day = BigInteger.valueOf(cycleDaysFromCivil(year, month, day)),
		ns = hours * NS_PER_HOUR + minutes * NS_PER_MINUTE + seconds * NS_PER_SECOND + fraction,
	)
}

/** Parses an ISO 8601 calendar period (`^P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+S)?)?$`). */
internal fun parsePeriod(period: String): ParsedPeriod {
	val len = period.length
	if (len < 2 || period[0] != 'P') {
		throw IllegalArgumentException("Not an ISO 8601 period: $period")
	}
	var years = BigInteger.ZERO
	var months = BigInteger.ZERO
	var weeks = BigInteger.ZERO
	var days = BigInteger.ZERO
	var hours = BigInteger.ZERO
	var minutes = BigInteger.ZERO
	var seconds = BigInteger.ZERO

	var idx = 1
	var nextSlot = 0

	fun parsePart(designators: String): Pair<Int, BigInteger> {
		val start = idx
		while (idx < len && isAsciiDigit(period[idx])) idx += 1
		if (idx == start || idx >= len) {
			throw IllegalArgumentException("Not an ISO 8601 period: $period")
		}
		val unit = period[idx]
		var slot = -1
		for (s in nextSlot until designators.length) {
			if (designators[s] == unit) {
				slot = s
				break
			}
		}
		if (slot < 0) {
			throw IllegalArgumentException("Not an ISO 8601 period: $period")
		}
		val value = BigInteger(period.substring(start, idx))
		idx += 1
		nextSlot = slot + 1
		return slot to value
	}

	while (idx < len && period[idx] != 'T') {
		val (slot, value) = parsePart("YMWD")
		when (slot) {
			0 -> years = value
			1 -> months = value
			2 -> weeks = value
			else -> days = value
		}
	}
	if (idx < len) {
		// period[idx] == 'T'
		idx += 1
		if (idx >= len || !isAsciiDigit(period[idx])) {
			throw IllegalArgumentException("Not an ISO 8601 period: $period")
		}
		nextSlot = 0
		while (idx < len) {
			val (slot, value) = parsePart("HMS")
			when (slot) {
				0 -> hours = value
				1 -> minutes = value
				else -> seconds = value
			}
		}
	}
	return ParsedPeriod(
		years = years,
		months = months,
		weeks = weeks,
		days = days,
		hours = hours,
		minutes = minutes,
		seconds = seconds,
	)
}

/** True when [value] is a syntactically valid ISO 8601 calendar period. */
internal fun isPeriod(value: String): Boolean =
	try {
		parsePeriod(value)
		true
	} catch (_: IllegalArgumentException) {
		false
	}

private fun pad(value: Long, width: Int): String = value.toString().padStart(width, '0')

private fun formatFraction(fraction: Long): String {
	if (fraction == 0L) return ""
	return when {
		fraction % NS_PER_MS == 0L -> ".${pad(fraction / NS_PER_MS, 3)}"
		fraction % 1000L == 0L -> ".${pad(fraction / 1000L, 6)}"
		else -> ".${pad(fraction, 9)}"
	}
}

/** Formats [at] as RFC 3339 UTC with 3, 6 or 9 fraction digits, or null past year 9999. */
internal fun toInstant(at: ExactInstant): String? {
	if (at.day > LAST_DAY) return null
	val (year, month, dom) = civilFromDays(at.day)
	val hours = at.ns / NS_PER_HOUR
	val minutes = (at.ns % NS_PER_HOUR) / NS_PER_MINUTE
	val seconds = (at.ns % NS_PER_MINUTE) / NS_PER_SECOND
	val fraction = at.ns % NS_PER_SECOND
	return buildString(30) {
		append(pad(year.toLong(), 4)).append('-')
		append(pad(month.toLong(), 2)).append('-')
		append(pad(dom.toLong(), 2)).append('T')
		append(pad(hours, 2)).append(':')
		append(pad(minutes, 2)).append(':')
		append(pad(seconds, 2))
		append(formatFraction(fraction))
		append('Z')
	}
}

/** [toInstant], throwing [IllegalArgumentException] past year 9999. */
internal fun wireInstant(at: ExactInstant): String =
	toInstant(at) ?: throw IllegalArgumentException("Instant past year 9999")

private fun addMonthsToDay(day: BigInteger, months: BigInteger): BigInteger {
	if (months.signum() == 0) return day
	val (year, month, dom) = civilFromDays(day)
	val index = year.multiply(BIG_MONTHS_PER_YEAR)
		.add(BigInteger.valueOf((month - 1).toLong()))
		.add(months)
	val nextYear = floorDiv(index, BIG_MONTHS_PER_YEAR)
	val nextMonth = index.subtract(nextYear.multiply(BIG_MONTHS_PER_YEAR)).toInt() + 1
	return daysFromCivil(nextYear, nextMonth, minOf(dom, daysInMonth(nextYear, nextMonth)))
}

private fun addParsed(at: ExactInstant, p: ParsedPeriod): ExactInstant {
	val totalMonths = p.years.multiply(BIG_MONTHS_PER_YEAR).add(p.months)
	val day = addMonthsToDay(at.day, totalMonths)
		.add(p.weeks.multiply(BIG_DAYS_PER_WEEK))
		.add(p.days)
	val seconds = p.hours.multiply(BIG_3600)
		.add(p.minutes.multiply(BIG_60))
		.add(p.seconds)
	val secDivRem = seconds.divideAndRemainder(BIG_SECONDS_PER_DAY)
	val ns = at.ns + secDivRem[1].toLong() * NS_PER_SECOND
	val extraDays = ns / NS_PER_DAY
	return ExactInstant(
		day = day.add(secDivRem[0]).add(BigInteger.valueOf(extraDays)),
		ns = ns % NS_PER_DAY,
	)
}

/** Exact `at + period` with month-end clamping. */
internal fun addExact(at: String, period: String): ExactInstant =
	addParsed(parseInstant(at), parsePeriod(period))

/** `at + period` with month-end clamping; null past year 9999. */
internal fun addPeriod(at: String, period: String): String? =
	toInstant(addExact(at, period))

/** Compares two exact instants: negative, zero or positive. */
internal fun compareExact(left: ExactInstant, right: ExactInstant): Int {
	val dayCmp = left.day.compareTo(right.day)
	if (dayCmp != 0) return dayCmp
	return left.ns.compareTo(right.ns)
}

/** Compares two RFC 3339 instants: negative, zero or positive. */
internal fun compareInstants(a: String, b: String): Int =
	compareExact(parseInstant(a), parseInstant(b))

/** Compares an RFC 3339 instant with an exact deadline. */
internal fun compareToExact(at: String, deadline: ExactInstant): Int =
	compareExact(parseInstant(at), deadline)

/** Earliest or latest of `at + p` over [periods]; null when [periods] is empty. */
internal fun pickExact(at: String, periods: List<String>, pick: DeadlinePick): ExactInstant? {
	if (periods.isEmpty()) return null
	val start = parseInstant(at)
	var best: ExactInstant? = null
	for (period in periods) {
		val candidate = addParsed(start, parsePeriod(period))
		if (best == null) {
			best = candidate
		} else {
			val order = compareExact(candidate, best)
			if (if (pick == DeadlinePick.EARLIEST) order < 0 else order > 0) {
				best = candidate
			}
		}
	}
	return best
}

/** Earliest of `at + p` over [periods]; null when empty or past year 9999. */
internal fun earliestDeadline(at: String, periods: List<String>): String? =
	pickExact(at, periods, DeadlinePick.EARLIEST)?.let(::toInstant)

/** Latest of `at + p` over [periods]; null when empty or past year 9999. */
internal fun latestDeadline(at: String, periods: List<String>): String? =
	pickExact(at, periods, DeadlinePick.LATEST)?.let(::toInstant)

private class PeriodSpan(
	val months: Int,
	val days: BigInteger,
	val seconds: Long,
)

private fun spanOf(p: ParsedPeriod): PeriodSpan {
	val months = p.years.multiply(BIG_MONTHS_PER_YEAR).add(p.months)
	val seconds = p.hours.multiply(BIG_3600)
		.add(p.minutes.multiply(BIG_60))
		.add(p.seconds)
	val monthDivRem = months.divideAndRemainder(BIG_MONTHS_PER_CYCLE)
	val secDivRem = seconds.divideAndRemainder(BIG_SECONDS_PER_DAY)
	val totalDays = monthDivRem[0].multiply(BIG_DAYS_PER_CYCLE)
		.add(p.weeks.multiply(BIG_DAYS_PER_WEEK))
		.add(p.days)
		.add(secDivRem[0])
	return PeriodSpan(
		months = monthDivRem[1].toInt(),
		days = totalDays,
		seconds = secDivRem[1].toLong(),
	)
}

private fun cycleMonthDays(day: Long, months: Int): Long {
	if (months == 0) return 0L
	val (year, month, dom) = cycleCivilFromDays(day)
	val index = year * 12 + (month - 1) + months
	val nextYear = Math.floorDiv(index, 12)
	val nextMonth = Math.floorMod(index, 12) + 1
	val last = monthLength(isLeapYear(nextYear), nextMonth)
	return cycleDaysFromCivil(nextYear, nextMonth, minOf(dom, last)) - day
}

private val CYCLE_DATES: LongArray by lazy {
	val list = ArrayList<Long>(MONTHS_PER_CYCLE_INT * 4)
	for (m in 0 until MONTHS_PER_CYCLE_INT) {
		val year = 2000 + m / 12
		val month = (m % 12) + 1
		val first = cycleDaysFromCivil(year, month, 1)
		val length = monthLength(isLeapYear(year), month)
		list.add(first)
		if (29 <= length) list.add(first + 28L)
		if (30 <= length) list.add(first + 29L)
		if (31 <= length) list.add(first + 30L)
	}
	list.toLongArray()
}

private val violationCache = ConcurrentHashMap<String, String>()

/**
 * First calendar date `t` (midnight UTC in one 400-year cycle from 2000-01-01) where
 * `t + fact > t + bound`, else null (spec D7).
 */
internal fun atMostViolation(fact: String, bound: String): String? {
	val key = "$fact\u0000$bound"
	val cached = violationCache[key]
	if (cached != null) {
		return cached.ifEmpty { null }
	}
	val f = spanOf(parsePeriod(fact))
	val b = spanOf(parsePeriod(bound))
	val start = cycleDaysFromCivil(2000, 1, 1)
	val slack = b.days.subtract(f.days)
	val tie = f.seconds > b.seconds
	var found: String? = null
	if (f.months == b.months || slack < NEG_MONTH_DAYS_BOUND) {
		val always = slack.signum() < 0 || (slack.signum() == 0 && tie)
		found = if (always) wireInstant(ExactInstant(BigInteger.valueOf(start), 0L)) else null
	} else if (slack <= MONTH_DAYS_BOUND) {
		val limit = slack.toLong()
		for (d in CYCLE_DATES) {
			val gap = cycleMonthDays(d, f.months) - cycleMonthDays(d, b.months)
			if (gap > limit || (gap == limit && tie)) {
				found = wireInstant(ExactInstant(BigInteger.valueOf(d), 0L))
				break
			}
		}
	}
	violationCache[key] = found ?: ""
	return found
}

/** True iff `t + fact <= t + bound` for every calendar date `t` (spec D7). */
internal fun atMostHolds(fact: String, bound: String): Boolean =
	atMostViolation(fact, bound) == null
