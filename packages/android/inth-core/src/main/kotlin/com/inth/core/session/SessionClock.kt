package com.inth.core.session

import com.inth.core.InthInternalApi
import com.inth.core.policies.parseInstant
import com.inth.core.spi.Clock
import java.math.BigInteger
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

private val ISO_MILLIS_FORMATTER: DateTimeFormatter =
	DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC)

/** Formats epoch milliseconds as UTC RFC 3339 with 3 fractional digits, matching JS `Date.toISOString()`. */
internal fun formatIsoMillis(epochMs: Long): String =
	ISO_MILLIS_FORMATTER.format(Instant.ofEpochMilli(epochMs))

/** Parses an RFC 3339 UTC instant to epoch milliseconds. */
internal fun parseIsoToEpochMs(instant: String): Long {
	val exact = parseInstant(instant)
	val dayMs = exact.day.multiply(BigInteger.valueOf(86_400_000L)).longValueExact()
	return dayMs + (exact.ns / 1_000_000L)
}

/**
 * Session clock (`serverTime + (monotonic - t0)`), re-anchored on every `/v1/consent/init`.
 */
@InthInternalApi
public class SessionClock(
	private val monotonicMs: () -> Long = { System.nanoTime() / 1_000_000L },
	private val wallClockMs: () -> Long = { System.currentTimeMillis() },
) {
	@Volatile
	private var base: Long = wallClockMs()

	@Volatile
	private var t0: Long = monotonicMs()

	public constructor(clock: Clock) : this(
		monotonicMs = { clock.nowMillis() },
		wallClockMs = { clock.nowMillis() },
	)

	/** Current instant as UTC RFC 3339 with milliseconds (`YYYY-MM-DDTHH:MM:SS.sssZ`). */
	public fun now(): String = formatIsoMillis(nowMs())

	/** Current time in epoch milliseconds on the server's timeline. */
	public fun nowMs(): Long = base + (monotonicMs() - t0)

	/** Device wall clock in epoch milliseconds. */
	public fun wallMs(): Long = wallClockMs()

	/** Re-anchors the clock to a server instant observed now. */
	public fun anchor(serverTime: String) {
		val parsed = try {
			parseIsoToEpochMs(serverTime)
		} catch (_: Exception) {
			return
		}
		base = parsed
		t0 = monotonicMs()
	}
}
