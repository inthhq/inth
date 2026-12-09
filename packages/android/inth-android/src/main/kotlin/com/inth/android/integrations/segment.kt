package com.inth.android.integrations

import com.inth.core.ConsentCore
import com.inth.core.model.ConsentCategory

/**
 * Keep Segment mobile destination consent (`categoryPreferences`) and optional SDK
 * enable state in sync with Inth's per-category permissions.
 *
 * Maps each optional Inth category in [categoryMapping] to one or more Segment
 * consent category IDs. By default, each optional category maps to its own wire
 * name (`analytics`, `marketing`, `functionality`, `experience`). While consent is
 * pending, denied or closed, every mapped ID is `false`. If one Segment ID appears
 * under multiple Inth categories, all of them must be granted for that ID to be
 * `true`.
 *
 * When [setEnabled] is supplied, Segment is enabled only while at least one mapped
 * category is granted. On grant, [setCategoryPreferences] runs before
 * `setEnabled(true)` so denied destinations stay blocked. On withdrawal to no
 * granted categories, `setEnabled(false)` runs before [setCategoryPreferences]
 * with all `false`, and both run even if the first throws. The helper adds no
 * Segment dependency.
 *
 * Callbacks run synchronously on the publishing thread, serialized per helper.
 * Retain the helper for the SDK's lifetime and [close] it during teardown.
 *
 * @param core The same installed native core used by the consent UI.
 * @param categoryMapping Map from optional Inth categories to Segment consent category IDs.
 * @param setCategoryPreferences Apply Segment's `categoryPreferences` map.
 * @param setEnabled Optional callback setting `analytics.enabled` on the Segment client.
 * @param onError Report automatic vendor-update failures without throwing. Explicit
 * construction, sync and close failures still throw to their caller.
 * @throws IllegalArgumentException If [categoryMapping] contains necessary, is empty,
 * or has a category with no non-blank IDs.
 */
class SegmentIntegration(
	core: ConsentCore,
	categoryMapping: Map<ConsentCategory, List<String>> = DEFAULT_CATEGORY_MAPPING,
	setCategoryPreferences: (Map<String, Boolean>) -> Unit,
	setEnabled: ((Boolean) -> Unit)? = null,
	onError: (Exception) -> Unit,
) : AutoCloseable {
	private data class State(val preferences: Map<String, Boolean>, val enabled: Boolean)

	private val binding: ConsentBinding<State>

	init {
		val (categories, requirements) = normalizeCategoryMapping(categoryMapping)
		binding = ConsentBinding(
			core = core,
			category = categories.first(),
			onError = onError,
			read = { isAllowed ->
				val preferences = LinkedHashMap<String, Boolean>(requirements.size)
				var anyGranted = false
				for ((id, required) in requirements) {
					val allowed = required.all(isAllowed)
					preferences[id] = allowed
					if (allowed) anyGranted = true
				}
				State(preferences, anyGranted)
			},
			categories = categories,
		) { previous, state, current ->
			if (state.enabled) {
				setCategoryPreferences(current().preferences)
				val now = current()
				if (now.enabled) {
					if (previous?.enabled != true) setEnabled?.invoke(true)
				} else {
					runAll(
						{ setEnabled?.invoke(false) },
						{ setCategoryPreferences(now.preferences) },
					)
				}
			} else {
				runAll(
					{ setEnabled?.invoke(false) },
					{ setCategoryPreferences(state.preferences) },
				)
			}
		}
	}

	/** Reapply current consent after Segment is reinitialized or reset. No-op after close. */
	fun sync() = binding.sync()

	/** Stop observing, disable Segment (when supplied) and set every mapped category to `false`. */
	override fun close() = binding.close()

	companion object {
		/** Default 1:1 mapping from each optional Inth category to its wire name. */
		val DEFAULT_CATEGORY_MAPPING: Map<ConsentCategory, List<String>> = linkedMapOf(
			ConsentCategory.ANALYTICS to listOf(ConsentCategory.ANALYTICS.wireName),
			ConsentCategory.MARKETING to listOf(ConsentCategory.MARKETING.wireName),
			ConsentCategory.FUNCTIONALITY to listOf(ConsentCategory.FUNCTIONALITY.wireName),
			ConsentCategory.EXPERIENCE to listOf(ConsentCategory.EXPERIENCE.wireName),
		)
	}
}

internal fun normalizeCategoryMapping(
	mapping: Map<ConsentCategory, List<String>>,
): Pair<List<ConsentCategory>, List<Pair<String, List<ConsentCategory>>>> {
	require(mapping.isNotEmpty()) { "Category mapping must contain at least one optional category." }
	val byId = LinkedHashMap<String, MutableList<ConsentCategory>>()
	val categorySet = LinkedHashSet<ConsentCategory>()
	for ((category, rawIds) in mapping) {
		require(category.optional) { "Category mapping requires optional consent categories." }
		val ids = rawIds.map { it.trim() }.filter { it.isNotEmpty() }
		require(ids.isNotEmpty()) { "Category ${category.wireName} must map to at least one non-blank ID." }
		categorySet += category
		for (id in ids) {
			val list = byId.getOrPut(id) { mutableListOf() }
			if (category !in list) list += category
		}
	}
	val orderedCategories = ConsentCategory.OPTIONAL.filter { it in categorySet }
	val orderedRequirements = byId.keys.sorted().map { id -> id to byId.getValue(id).toList() }
	return orderedCategories to orderedRequirements
}
