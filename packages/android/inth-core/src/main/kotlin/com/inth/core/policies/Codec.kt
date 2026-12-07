package com.inth.core.policies

import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put

private val policyJson = Json { ignoreUnknownKeys = false }

internal fun parseJsonObject(text: String, name: String): JsonObject {
	val element =
		try {
			policyJson.parseToJsonElement(text)
		} catch (e: SerializationException) {
			throw PolicyDecodeException("Invalid JSON for $name: ${e.message}")
		} catch (e: IllegalArgumentException) {
			throw PolicyDecodeException("Invalid JSON for $name: ${e.message}")
		}
	return element as? JsonObject ?: throw PolicyDecodeException("$name must be a JSON object")
}

// ---------------------------------------------------------------------------
// Strict JSON object readers

internal fun JsonObject.reqField(key: String, ctx: String): JsonElement =
	this[key] ?: throw PolicyDecodeException("$ctx: missing required field '$key'")

internal fun JsonObject.reqObject(key: String, ctx: String): JsonObject =
	reqField(key, ctx) as? JsonObject
		?: throw PolicyDecodeException("$ctx.$key must be an object")

internal fun JsonObject.optObject(key: String, ctx: String): JsonObject? =
	when (val v = this[key]) {
		null, JsonNull -> null
		is JsonObject -> v
		else -> throw PolicyDecodeException("$ctx.$key must be an object")
	}

internal fun JsonObject.reqArray(key: String, ctx: String): JsonArray =
	reqField(key, ctx) as? JsonArray
		?: throw PolicyDecodeException("$ctx.$key must be an array")

internal fun JsonObject.optArray(key: String, ctx: String): JsonArray? =
	when (val v = this[key]) {
		null -> null
		is JsonArray -> v
		else -> throw PolicyDecodeException("$ctx.$key must be an array")
	}

internal fun JsonObject.reqString(key: String, ctx: String): String =
	reqField(key, ctx).asReqString("$ctx.$key")

internal fun JsonObject.nullableString(key: String, ctx: String): String? =
	when (val v = reqField(key, ctx)) {
		JsonNull -> null
		else -> v.asReqString("$ctx.$key")
	}

internal fun JsonObject.optString(key: String, ctx: String): String? =
	when (val v = this[key]) {
		null -> null
		else -> v.asReqString("$ctx.$key")
	}

internal fun JsonObject.reqBoolean(key: String, ctx: String): Boolean =
	reqField(key, ctx).asReqBoolean("$ctx.$key")

internal fun JsonObject.optBoolean(key: String, ctx: String): Boolean? =
	when (val v = this[key]) {
		null -> null
		else -> v.asReqBoolean("$ctx.$key")
	}

internal fun JsonObject.reqInt(key: String, ctx: String): Int =
	reqField(key, ctx).asReqInt("$ctx.$key")

internal fun JsonObject.nullableInt(key: String, ctx: String): Int? =
	when (val v = reqField(key, ctx)) {
		JsonNull -> null
		else -> v.asReqInt("$ctx.$key")
	}

internal fun JsonObject.optInt(key: String, ctx: String): Int? =
	when (val v = this[key]) {
		null -> null
		else -> v.asReqInt("$ctx.$key")
	}

internal fun JsonObject.reqStrings(key: String, ctx: String): List<String> =
	reqArray(key, ctx).mapIndexed { i, el -> el.asReqString("$ctx.$key[$i]") }

internal fun JsonObject.optStrings(key: String, ctx: String): List<String>? =
	optArray(key, ctx)?.mapIndexed { i, el -> el.asReqString("$ctx.$key[$i]") }

internal fun JsonElement.asReqString(ctx: String): String {
	val p = this as? JsonPrimitive ?: throw PolicyDecodeException("$ctx must be a string")
	if (!p.isString) throw PolicyDecodeException("$ctx must be a string")
	return p.content
}

internal fun JsonElement.asReqBoolean(ctx: String): Boolean {
	val p = this as? JsonPrimitive ?: throw PolicyDecodeException("$ctx must be a boolean")
	if (p.isString) throw PolicyDecodeException("$ctx must be a boolean")
	return p.booleanOrNull ?: throw PolicyDecodeException("$ctx must be a boolean")
}

internal fun JsonElement.asReqInt(ctx: String): Int {
	val p = this as? JsonPrimitive ?: throw PolicyDecodeException("$ctx must be an integer")
	if (p.isString) throw PolicyDecodeException("$ctx must be an integer")
	return p.intOrNull ?: throw PolicyDecodeException("$ctx must be an integer")
}

internal fun JsonElement.asReqObject(ctx: String): JsonObject =
	this as? JsonObject ?: throw PolicyDecodeException("$ctx must be an object")

// ---------------------------------------------------------------------------
// ResolvedPolicy decode / encode

private fun decodeInterval(json: JsonObject, ctx: String): Interval =
	Interval(
		from = json.reqString("from", ctx),
		until = json.optString("until", ctx),
	)

private fun encodeInterval(interval: Interval): JsonObject =
	buildJsonObject {
		put("from", interval.from)
		interval.until?.let { put("until", it) }
	}

private fun decodeAgeInput(element: JsonElement, ctx: String): AgeInput =
	when (element) {
		is JsonPrimitive -> {
			if (!element.isString || element.content != "unknown") {
				throw PolicyDecodeException("$ctx must be 'unknown' or an age range object")
			}
			AgeInput.Unknown
		}
		is JsonObject -> AgeInput.Range(
			atLeast = element.optInt("atLeast", ctx),
			below = element.optInt("below", ctx),
		)
		else -> throw PolicyDecodeException("$ctx must be 'unknown' or an age range object")
	}

private fun encodeAgeInput(age: AgeInput): JsonElement =
	when (age) {
		AgeInput.Unknown -> JsonPrimitive("unknown")
		is AgeInput.Range -> buildJsonObject {
			age.atLeast?.let { put("atLeast", it) }
			age.below?.let { put("below", it) }
		}
	}

internal fun decodeContainer(json: JsonObject, ctx: String): Container =
	when (val type = json.reqString("type", ctx)) {
		"card" -> Container.Card(CardPosition.fromWire(json.reqString("position", ctx)))
		// The native presenters draw no pill yet, so a pill reads as a banner on its edge.
		"banner", "pill" -> Container.Banner(BannerEdge.fromWire(json.reqString("edge", ctx)))
		"drawer" -> Container.Drawer(DrawerSide.fromWire(json.reqString("side", ctx)))
		else -> throw PolicyDecodeException("$ctx: unknown container type '$type'")
	}

internal fun encodeContainer(container: Container): JsonObject =
	buildJsonObject {
		when (container) {
			is Container.Card -> {
				put("position", container.position.wire)
				put("type", "card")
			}
			is Container.Banner -> {
				put("edge", container.edge.wire)
				put("type", "banner")
			}
			is Container.Drawer -> {
				put("side", container.side.wire)
				put("type", "drawer")
			}
		}
	}

private fun decodeSettings(json: JsonObject, ctx: String): ResolvedSettings =
	ResolvedSettings(
		firstLayerFloor = json.optString("firstLayerFloor", ctx)?.let(FirstLayer::fromWire),
		rejectOnFirstLayer = json.optBoolean("rejectOnFirstLayer", ctx),
		equalProminence = json.optBoolean("equalProminence", ctx),
		preselected = json.optString("preselected", ctx)?.let(AllowMode::fromWire),
		pageBlocking = json.optString("pageBlocking", ctx)?.let(AllowMode::fromWire),
		onClose = json.optString("onClose", ctx)?.let(DismissAction::fromWire),
		onContinue = json.optString("onContinue", ctx)?.let(DismissAction::fromWire),
		objectionPlacement = json.optString("objectionPlacement", ctx)?.let(ObjectionPlacement::fromWire),
		noticeAtCollection = json.optBoolean("noticeAtCollection", ctx),
		vendors = json.optString("vendors", ctx)?.let(VendorsMode::fromWire),
		languagesOffer = json.optStrings("languagesOffer", ctx),
		languageDefault = json.optString("languageDefault", ctx),
		consentMax = json.optStrings("consentMax", ctx),
		refusalMin = json.optStrings("refusalMin", ctx),
		noticeRepeat = json.optStrings("noticeRepeat", ctx),
		recordRetentionMin = json.optStrings("recordRetentionMin", ctx),
		recordRetentionMax = json.optStrings("recordRetentionMax", ctx),
		recordFieldsForbidden = json.optStrings("recordFieldsForbidden", ctx)?.map(RecordField::fromWire),
		recordLanguage = json.optString("recordLanguage", ctx)?.let(RecordLanguageMode::fromWire),
		gpc = json.optArray("gpc", ctx)?.mapIndexed { i, el ->
			val obj = el.asReqObject("$ctx.gpc[$i]")
			GpcSetting(
				activity = Activity.fromWire(obj.reqString("activity", "$ctx.gpc[$i]")),
				handling = GpcHandling.fromWire(obj.reqString("handling", "$ctx.gpc[$i]")),
			)
		},
		signalStatus = json.optBoolean("signalStatus", ctx),
		agentsGrant = json.optString("agentsGrant", ctx)?.let(AgentsGrantMode::fromWire),
		unknownAgeAs = json.optInt("unknownAgeAs", ctx),
		invalidateGrantsBefore = json.optObject("invalidateGrantsBefore", ctx)?.let { obj ->
			LinkedHashMap<Purpose, String>(obj.size).also { out ->
				for ((k, v) in obj) {
					out[Purpose.fromWire(k)] = v.asReqString("$ctx.invalidateGrantsBefore.$k")
				}
			}
		},
	)

private fun encodeSettings(d: ResolvedSettings): JsonObject =
	buildJsonObject {
		d.firstLayerFloor?.let { put("firstLayerFloor", it.wire) }
		d.rejectOnFirstLayer?.let { put("rejectOnFirstLayer", it) }
		d.equalProminence?.let { put("equalProminence", it) }
		d.preselected?.let { put("preselected", it.wire) }
		d.pageBlocking?.let { put("pageBlocking", it.wire) }
		d.onClose?.let { put("onClose", it.wire) }
		d.onContinue?.let { put("onContinue", it.wire) }
		d.objectionPlacement?.let { put("objectionPlacement", it.wire) }
		d.noticeAtCollection?.let { put("noticeAtCollection", it) }
		d.vendors?.let { put("vendors", it.wire) }
		d.languagesOffer?.let { list -> put("languagesOffer", JsonArray(list.map(::JsonPrimitive))) }
		d.languageDefault?.let { put("languageDefault", it) }
		d.consentMax?.let { list -> put("consentMax", JsonArray(list.map(::JsonPrimitive))) }
		d.refusalMin?.let { list -> put("refusalMin", JsonArray(list.map(::JsonPrimitive))) }
		d.noticeRepeat?.let { list -> put("noticeRepeat", JsonArray(list.map(::JsonPrimitive))) }
		d.recordRetentionMin?.let { list -> put("recordRetentionMin", JsonArray(list.map(::JsonPrimitive))) }
		d.recordRetentionMax?.let { list -> put("recordRetentionMax", JsonArray(list.map(::JsonPrimitive))) }
		d.recordFieldsForbidden?.let { list ->
			put("recordFieldsForbidden", JsonArray(list.map { JsonPrimitive(it.wire) }))
		}
		d.recordLanguage?.let { put("recordLanguage", it.wire) }
		d.gpc?.let { list ->
			put(
				"gpc",
				JsonArray(
					list.map { g ->
						buildJsonObject {
							put("activity", g.activity.wire)
							put("handling", g.handling.wire)
						}
					},
				),
			)
		}
		d.signalStatus?.let { put("signalStatus", it) }
		d.agentsGrant?.let { put("agentsGrant", it.wire) }
		d.unknownAgeAs?.let { put("unknownAgeAs", it) }
		d.invalidateGrantsBefore?.let { map ->
			put(
				"invalidateGrantsBefore",
				buildJsonObject {
					for ((purpose, instant) in map) {
						put(purpose.wire, instant)
					}
				},
			)
		}
	}

internal fun decodeConstraint(json: JsonObject, ctx: String): Constraint =
	Constraint(
		operation = json.reqString("operation", ctx),
		purpose = Purpose.fromWire(json.reqString("purpose", ctx)),
		activity = Activity.fromWire(json.reqString("activity", ctx)),
		requirement = Requirement.fromWire(json.reqString("requirement", ctx)),
		grantBy = Actor.fromWire(json.reqString("grantBy", ctx)),
		separate = json.reqBoolean("separate", ctx),
		pack = json.reqString("pack", ctx),
		sources = json.reqStrings("sources", ctx),
	)

internal fun encodeConstraint(c: Constraint): JsonObject =
	buildJsonObject {
		put("activity", c.activity.wire)
		put("grantBy", c.grantBy.wire)
		put("operation", c.operation)
		put("pack", c.pack)
		put("purpose", c.purpose.wire)
		put("requirement", c.requirement.wire)
		put("separate", c.separate)
		put("sources", JsonArray(c.sources.map(::JsonPrimitive)))
	}

internal fun decodeResolvedPolicy(json: JsonObject): ResolvedPolicy {
	val ctx = "policy"
	val coverageObj = json.reqObject("coverage", ctx)
	val coverage = CoverageStatus(
		territory = coverageObj.nullableString("territory", "$ctx.coverage"),
		status = CoverageKind.fromWire(coverageObj.reqString("status", "$ctx.coverage")),
		entry = coverageObj.optObject("entry", "$ctx.coverage")?.let { decodeInterval(it, "$ctx.coverage.entry") },
	)
	val ageObj = json.reqObject("age", ctx)
	val age = ResolvedAge(
		input = decodeAgeInput(ageObj.reqField("input", "$ctx.age"), "$ctx.age.input"),
		normalised = decodeAgeInput(ageObj.reqField("normalised", "$ctx.age"), "$ctx.age.normalised"),
	)
	val operations = json.reqArray("operations", ctx).mapIndexed { i, el ->
		val opCtx = "$ctx.operations[$i]"
		val obj = el.asReqObject(opCtx)
		val abpObj = obj.reqObject("activitiesByPack", opCtx)
		val abp = LinkedHashMap<String, List<Activity>>(abpObj.size)
		for ((packId, actsEl) in abpObj) {
			val actsArr = actsEl as? JsonArray
				?: throw PolicyDecodeException("$opCtx.activitiesByPack.$packId must be an array")
			abp[packId] = actsArr.mapIndexed { j, a ->
				Activity.fromWire(a.asReqString("$opCtx.activitiesByPack.$packId[$j]"))
			}
		}
		ResolvedOperation(
			key = obj.reqString("key", opCtx),
			service = obj.nullableString("service", opCtx),
			vendor = obj.nullableString("vendor", opCtx),
			purposes = obj.reqStrings("purposes", opCtx).map(Purpose::fromWire),
			synthetic = obj.reqBoolean("synthetic", opCtx),
			activitiesByPack = abp,
			requires = obj.optStrings("requires", opCtx),
		)
	}
	val constraints = json.reqArray("constraints", ctx).mapIndexed { i, el ->
		decodeConstraint(el.asReqObject("$ctx.constraints[$i]"), "$ctx.constraints[$i]")
	}
	val rights = json.reqArray("rights", ctx).mapIndexed { i, el ->
		val rCtx = "$ctx.rights[$i]"
		val obj = el.asReqObject(rCtx)
		val titlesObj = obj.reqObject("titles", rCtx)
		val titles = LinkedHashMap<String, String>(titlesObj.size)
		for ((lang, text) in titlesObj) {
			titles[lang] = text.asReqString("$rCtx.titles.$lang")
		}
		val display = obj.optObject("display", rCtx)?.let { dObj ->
			LinkedHashMap<String, DisplayEntry>(dObj.size).also { out ->
				for ((lang, entryEl) in dObj) {
					val entry = entryEl.asReqObject("$rCtx.display.$lang")
					out[lang] = DisplayEntry(
						title = entry.reqString("title", "$rCtx.display.$lang"),
						summary = entry.reqString("summary", "$rCtx.display.$lang"),
					)
				}
			}
		}
		val targets = obj.reqArray("targets", rCtx).mapIndexed { j, tEl ->
			val tCtx = "$rCtx.targets[$j]"
			val tObj = tEl.asReqObject(tCtx)
			RightTarget(
				operation = tObj.reqString("operation", tCtx),
				purpose = Purpose.fromWire(tObj.reqString("purpose", tCtx)),
				activity = Activity.fromWire(tObj.reqString("activity", tCtx)),
			)
		}
		ResolvedRight(
			id = obj.reqString("id", rCtx),
			key = obj.reqString("key", rCtx),
			pack = obj.reqString("pack", rCtx),
			sources = obj.reqStrings("sources", rCtx),
			effective = obj.optObject("effective", rCtx)?.let { decodeInterval(it, "$rCtx.effective") },
			display = display,
			activities = obj.reqStrings("activities", rCtx).map(Activity::fromWire),
			titles = titles,
			icon = obj.optString("icon", rCtx)?.let(RightIcon::fromWire),
			alternativeGroup = obj.optString("alternativeGroup", rCtx),
			placement = obj.reqStrings("placement", rCtx).map(RightPlacement::fromWire),
			scope = RightScope.fromWire(obj.reqString("scope", rCtx)),
			twoStepOptBackIn = obj.optBoolean("twoStepOptBackIn", rCtx),
			agentPermissionMayBeRequired = obj.optBoolean("agentPermissionMayBeRequired", rCtx),
			targets = targets,
		)
	}
	val signals = json.reqArray("signals", ctx).mapIndexed { i, el ->
		val sCtx = "$ctx.signals[$i]"
		val obj = el.asReqObject(sCtx)
		val handling = GpcHandling.fromWire(obj.reqString("handling", sCtx))
		if (handling == GpcHandling.IGNORED) {
			throw PolicyDecodeException("$sCtx.handling must be 'honored' or 'required'")
		}
		SignalBinding(
			signal = SignalKind.fromWire(obj.reqString("signal", sCtx)),
			activity = Activity.fromWire(obj.reqString("activity", sCtx)),
			handling = handling,
			right = obj.reqString("right", sCtx),
		)
	}
	val settings = decodeSettings(json.reqObject("settings", ctx), "$ctx.settings")
	val notices = json.reqArray("notices", ctx).mapIndexed { i, el ->
		val nCtx = "$ctx.notices[$i]"
		val obj = el.asReqObject(nCtx)
		NoticeVersion(
			id = obj.reqString("id", nCtx),
			version = obj.reqString("version", nCtx),
			placement = NoticePlacement.fromWire(obj.reqString("placement", nCtx)),
			scope = Scope.fromWire(obj.reqString("scope", nCtx)),
			operations = obj.reqStrings("operations", nCtx),
		)
	}
	val terms = json.optObject("terms", ctx)?.let { tObj ->
		LinkedHashMap<String, Map<String, String>>(tObj.size).also { out ->
			for ((lang, mapEl) in tObj) {
				val mapObj = mapEl.asReqObject("$ctx.terms.$lang")
				val inner = LinkedHashMap<String, String>(mapObj.size)
				for ((k, v) in mapObj) {
					inner[k] = v.asReqString("$ctx.terms.$lang.$k")
				}
				out[lang] = inner
			}
		}
	}
	val adapters = json.optArray("adapters", ctx)?.mapIndexed { i, el ->
		val aCtx = "$ctx.adapters[$i]"
		val obj = el.asReqObject(aCtx)
		ResolvedAdapter(
			kind = AdapterKind.fromWire(obj.reqString("kind", aCtx)),
			version = obj.reqString("version", aCtx),
			options = obj.optObject("options", aCtx),
		)
	}

	return ResolvedPolicy(
		engine = json.reqString("engine", ctx),
		artifact = json.reqString("artifact", ctx),
		coverage = coverage,
		age = age,
		operations = operations,
		constraints = constraints,
		rights = rights,
		signals = signals,
		settings = settings,
		notices = notices,
		templateSet = json.nullableString("templateSet", ctx),
		reaskAfter = json.optString("reaskAfter", ctx),
		agentOptOutRequiresSignedPermission = json.reqBoolean("agentOptOutRequiresSignedPermission", ctx),
		container = decodeContainer(json.reqObject("container", ctx), "$ctx.container"),
		edgeStyle = EdgeStyle.fromWire(json.reqString("edgeStyle", ctx)),
		close = json.reqBoolean("close", ctx),
		block = json.reqBoolean("block", ctx),
		preselected = json.reqStrings("preselected", ctx).map(Purpose::optionalFromWire),
		appearance = json.optObject("appearance", ctx),
		terms = terms,
		adapters = adapters,
		hash = json.reqString("hash", ctx),
	)
}

private fun encodeResolvedAdapter(a: ResolvedAdapter): JsonObject =
	buildJsonObject {
		put("kind", a.kind.wire)
		a.options?.let { put("options", it) }
		put("version", a.version)
	}

private fun encodeNoticeVersion(n: NoticeVersion): JsonObject =
	buildJsonObject {
		put("id", n.id)
		put("operations", JsonArray(n.operations.map(::JsonPrimitive)))
		put("placement", n.placement.wire)
		put("scope", n.scope.wire)
		put("version", n.version)
	}

private fun encodeResolvedOperation(op: ResolvedOperation): JsonObject =
	buildJsonObject {
		put(
			"activitiesByPack",
			buildJsonObject {
				for ((packId, acts) in op.activitiesByPack) {
					put(packId, JsonArray(acts.map { JsonPrimitive(it.wire) }))
				}
			},
		)
		put("key", op.key)
		put("purposes", JsonArray(op.purposes.map { JsonPrimitive(it.wire) }))
		op.requires?.let { req -> put("requires", JsonArray(req.map(::JsonPrimitive))) }
		put("service", op.service?.let(::JsonPrimitive) ?: JsonNull)
		put("synthetic", op.synthetic)
		put("vendor", op.vendor?.let(::JsonPrimitive) ?: JsonNull)
	}

private fun encodeRightTarget(t: RightTarget): JsonObject =
	buildJsonObject {
		put("activity", t.activity.wire)
		put("operation", t.operation)
		put("purpose", t.purpose.wire)
	}

private fun encodeDisplayEntry(entry: DisplayEntry): JsonObject =
	buildJsonObject {
		put("summary", entry.summary)
		put("title", entry.title)
	}

private fun encodeResolvedRight(r: ResolvedRight): JsonObject =
	buildJsonObject {
		put("activities", JsonArray(r.activities.map { JsonPrimitive(it.wire) }))
		r.agentPermissionMayBeRequired?.let { put("agentPermissionMayBeRequired", it) }
		r.alternativeGroup?.let { put("alternativeGroup", it) }
		r.display?.let { d ->
			put("display", buildJsonObject { for ((lang, entry) in d) put(lang, encodeDisplayEntry(entry)) })
		}
		r.effective?.let { put("effective", encodeInterval(it)) }
		r.icon?.let { put("icon", it.wire) }
		put("id", r.id)
		put("key", r.key)
		put("pack", r.pack)
		put("placement", JsonArray(r.placement.map { JsonPrimitive(it.wire) }))
		put("scope", r.scope.wire)
		put("sources", JsonArray(r.sources.map(::JsonPrimitive)))
		put("targets", JsonArray(r.targets.map(::encodeRightTarget)))
		put("titles", buildJsonObject { for ((lang, text) in r.titles) put(lang, text) })
		r.twoStepOptBackIn?.let { put("twoStepOptBackIn", it) }
	}

private fun encodeSignalBinding(s: SignalBinding): JsonObject =
	buildJsonObject {
		put("activity", s.activity.wire)
		put("handling", s.handling.wire)
		put("right", s.right)
		put("signal", s.signal.wire)
	}

internal fun encodeResolvedPolicy(policy: ResolvedPolicy): JsonObject =
	buildJsonObject {
		policy.adapters?.let { list -> put("adapters", JsonArray(list.map(::encodeResolvedAdapter))) }
		put(
			"age",
			buildJsonObject {
				put("input", encodeAgeInput(policy.age.input))
				put("normalised", encodeAgeInput(policy.age.normalised))
			},
		)
		put("agentOptOutRequiresSignedPermission", policy.agentOptOutRequiresSignedPermission)
		policy.appearance?.let { put("appearance", it) }
		put("artifact", policy.artifact)
		put("block", policy.block)
		put("close", policy.close)
		put("constraints", JsonArray(policy.constraints.map(::encodeConstraint)))
		put("container", encodeContainer(policy.container))
		put(
			"coverage",
			buildJsonObject {
				policy.coverage.entry?.let { put("entry", encodeInterval(it)) }
				put("status", policy.coverage.status.wire)
				put("territory", policy.coverage.territory?.let(::JsonPrimitive) ?: JsonNull)
			},
		)
		put("settings", encodeSettings(policy.settings))
		put("edgeStyle", policy.edgeStyle.wire)
		put("engine", policy.engine)
		put("hash", policy.hash)
		put("notices", JsonArray(policy.notices.map(::encodeNoticeVersion)))
		put("operations", JsonArray(policy.operations.map(::encodeResolvedOperation)))
		put("preselected", JsonArray(policy.preselected.map { JsonPrimitive(it.wire) }))
		policy.reaskAfter?.let { put("reaskAfter", it) }
		put("rights", JsonArray(policy.rights.map(::encodeResolvedRight)))
		put("signals", JsonArray(policy.signals.map(::encodeSignalBinding)))
		put("templateSet", policy.templateSet?.let(::JsonPrimitive) ?: JsonNull)
		policy.terms?.let { t ->
			put(
				"terms",
				buildJsonObject {
					for ((lang, map) in t) {
						put(lang, buildJsonObject { for ((k, v) in map) put(k, v) })
					}
				},
			)
		}
	}

// ---------------------------------------------------------------------------
// Act decode

internal fun decodeAct(json: JsonObject): Act {
	val ctx = "act"
	val targetObj = json.reqObject("target", ctx)
	val target = decodeCommandTarget(targetObj, "$ctx.target")
	val observedObj = json.reqObject("observed", ctx)
	val observedRevObj = observedObj.reqObject("revisions", "$ctx.observed")
	val observed = Observed(
		revisions = ScopeRevisions(
			device = observedRevObj.reqString("device", "$ctx.observed.revisions"),
			knownPerson = observedRevObj.reqString("known-person", "$ctx.observed.revisions"),
		),
		pending = observedObj.reqStrings("pending", "$ctx.observed"),
	)
	val actorObj = json.reqObject("actor", ctx)
	val actor = ActorInfo(
		type = ActorType.fromWire(actorObj.reqString("type", "$ctx.actor")),
		preparedBy = actorObj.optString("preparedBy", "$ctx.actor")?.let(PreparedBy::fromWire),
		confirmedBy = actorObj.optString("confirmedBy", "$ctx.actor")?.let(ConfirmedBy::fromWire),
		authorization = actorObj.optObject("authorization", "$ctx.actor")?.let { a ->
			Authorization(
				kind = AuthorizationKind.fromWire(a.reqString("kind", "$ctx.actor.authorization")),
				ref = a.reqString("ref", "$ctx.actor.authorization"),
			)
		},
	)
	val step = json.optInt("step", ctx)?.also { s ->
		if (s != 1 && s != 2) {
			throw PolicyDecodeException("$ctx.step must be 1 or 2, got $s")
		}
	}
	val observedSignals = json.optStrings("observedSignals", ctx)?.map(SignalKind::fromWire)
	val adapters = json.optArray("adapters", ctx)?.mapIndexed { i, el ->
		val aCtx = "$ctx.adapters[$i]"
		val obj = el.asReqObject(aCtx)
		ActAdapterRecord(
			kind = AdapterKind.fromWire(obj.reqString("kind", aCtx)),
			version = reqAdapterVersion(obj, aCtx),
			nativeInput = obj.nullableString("nativeInput", aCtx),
			output = obj.reqString("output", aCtx),
		)
	}
	return Act(
		requestId = json.reqString("requestId", ctx),
		idempotencyKey = json.optString("idempotencyKey", ctx),
		action = Action.fromWire(json.reqString("action", ctx)),
		target = target,
		scope = Scope.fromWire(json.reqString("scope", ctx)),
		expectedRevision = json.reqString("expectedRevision", ctx),
		observed = observed,
		actor = actor,
		verification = Verification.fromWire(json.reqString("verification", ctx)),
		source = json.optString("source", ctx)?.let(ActSource::fromWire),
		step = step,
		occurredAt = json.reqString("occurredAt", ctx),
		observedSignals = observedSignals,
		adapters = adapters,
	)
}

private fun decodeCommandTarget(json: JsonObject, ctx: String): CommandTarget =
	when (val kind = json.reqString("kind", ctx)) {
		"operations" -> CommandTarget.Operations(json.reqStrings("operations", ctx))
		"purposes" -> CommandTarget.Purposes(json.reqStrings("purposes", ctx).map(Purpose::fromWire))
		"separate" -> CommandTarget.Separate(
			operation = json.reqString("operation", ctx),
			purpose = Purpose.fromWire(json.reqString("purpose", ctx)),
			activity = Activity.fromWire(json.reqString("activity", ctx)),
		)
		"right" -> CommandTarget.Right(json.reqString("right", ctx))
		"notice" -> CommandTarget.Notice(
			notice = json.reqString("notice", ctx),
			version = json.reqString("version", ctx),
		)
		"prompt" -> CommandTarget.Prompt
		"signal" -> CommandTarget.Signal(
			signal = SignalKind.fromWire(json.reqString("signal", ctx)),
			bindings = json.reqArray("bindings", ctx).mapIndexed { i, el ->
				val bCtx = "$ctx.bindings[$i]"
				val obj = el.asReqObject(bCtx)
				SignalTargetBinding(
					activity = Activity.fromWire(obj.reqString("activity", bCtx)),
					right = obj.reqString("right", bCtx),
				)
			},
		)
		else -> throw PolicyDecodeException("$ctx: unknown target kind '$kind'")
	}

// ---------------------------------------------------------------------------
// SessionState decode / encode

private fun decodeGrant(obj: JsonObject, ctx: String): Grant {
	val legacy = obj.optBoolean("legacy", ctx)?.also {
		if (!it) throw PolicyDecodeException("$ctx.legacy must be true when present")
	}
	return Grant(
		target = obj.reqString("target", ctx),
		purpose = obj.optString("purpose", ctx)?.let(Purpose::fromWire),
		activity = obj.optString("activity", ctx)?.let(Activity::fromWire),
		by = GrantBy.fromWire(obj.reqString("by", ctx)),
		scope = Scope.fromWire(obj.reqString("scope", ctx)),
		at = obj.reqString("at", ctx),
		seq = obj.reqInt("seq", ctx),
		requestId = obj.reqString("requestId", ctx),
		legacy = legacy,
	)
}

private fun encodeGrant(g: Grant): JsonObject =
	buildJsonObject {
		g.activity?.let { put("activity", it.wire) }
		put("at", g.at)
		put("by", g.by.wire)
		g.legacy?.let { put("legacy", it) }
		g.purpose?.let { put("purpose", it.wire) }
		put("requestId", g.requestId)
		put("scope", g.scope.wire)
		put("seq", g.seq)
		put("target", g.target)
	}

private fun decodeRefusal(obj: JsonObject, ctx: String): Refusal {
	val migrated = obj.optBoolean("migrated", ctx)?.also {
		if (!it) throw PolicyDecodeException("$ctx.migrated must be true when present")
	}
	return Refusal(
		target = obj.reqString("target", ctx),
		purpose = obj.optString("purpose", ctx)?.let(Purpose::fromWire),
		activity = obj.optString("activity", ctx)?.let(Activity::fromWire),
		scope = Scope.fromWire(obj.reqString("scope", ctx)),
		at = obj.reqString("at", ctx),
		seq = obj.reqInt("seq", ctx),
		requestId = obj.reqString("requestId", ctx),
		migrated = migrated,
	)
}

private fun encodeRefusal(r: Refusal): JsonObject =
	buildJsonObject {
		r.activity?.let { put("activity", it.wire) }
		put("at", r.at)
		r.migrated?.let { put("migrated", it) }
		r.purpose?.let { put("purpose", it.wire) }
		put("requestId", r.requestId)
		put("scope", r.scope.wire)
		put("seq", r.seq)
		put("target", r.target)
	}

private fun decodeRightRestriction(obj: JsonObject, ctx: String): RightRestriction =
	RightRestriction(
		kind = RightRestrictionKind.fromWire(obj.reqString("kind", ctx)),
		right = obj.reqString("right", ctx),
		scope = Scope.fromWire(obj.reqString("scope", ctx)),
		at = obj.reqString("at", ctx),
		seq = obj.reqInt("seq", ctx),
		requestId = obj.reqString("requestId", ctx),
	)

private fun encodeRightRestriction(r: RightRestriction): JsonObject =
	buildJsonObject {
		put("at", r.at)
		put("kind", r.kind.wire)
		put("requestId", r.requestId)
		put("right", r.right)
		put("scope", r.scope.wire)
		put("seq", r.seq)
	}

private fun decodeObjection(obj: JsonObject, ctx: String): Objection =
	Objection(
		operation = obj.reqString("operation", ctx),
		scope = Scope.fromWire(obj.reqString("scope", ctx)),
		at = obj.reqString("at", ctx),
		seq = obj.reqInt("seq", ctx),
		requestId = obj.reqString("requestId", ctx),
	)

private fun encodeObjection(o: Objection): JsonObject =
	buildJsonObject {
		put("at", o.at)
		put("operation", o.operation)
		put("requestId", o.requestId)
		put("scope", o.scope.wire)
		put("seq", o.seq)
	}

private fun decodeSignalRestriction(obj: JsonObject, ctx: String): SignalRestriction =
	SignalRestriction(
		signal = SignalKind.fromWire(obj.reqString("signal", ctx)),
		activity = Activity.fromWire(obj.reqString("activity", ctx)),
		right = obj.reqString("right", ctx),
		scope = Scope.fromWire(obj.reqString("scope", ctx)),
		firstSeenAt = obj.reqString("firstSeenAt", ctx),
		seq = obj.reqInt("seq", ctx),
		requestId = obj.reqString("requestId", ctx),
		optedBackInAt = obj.optString("optedBackInAt", ctx),
		optedBackInRevision = obj.optString("optedBackInRevision", ctx),
		absentAfterOptBackIn = obj.optBoolean("absentAfterOptBackIn", ctx),
	)

private fun encodeSignalRestriction(s: SignalRestriction): JsonObject =
	buildJsonObject {
		s.absentAfterOptBackIn?.let { put("absentAfterOptBackIn", it) }
		put("activity", s.activity.wire)
		put("firstSeenAt", s.firstSeenAt)
		s.optedBackInAt?.let { put("optedBackInAt", it) }
		s.optedBackInRevision?.let { put("optedBackInRevision", it) }
		put("requestId", s.requestId)
		put("right", s.right)
		put("scope", s.scope.wire)
		put("seq", s.seq)
		put("signal", s.signal.wire)
	}

internal val ADAPTER_VERSION_PATTERN: Regex = Regex("^[A-Za-z0-9._-]{1,32}$")

internal fun reqAdapterVersion(obj: JsonObject, ctx: String): String {
	val version = obj.reqString("version", ctx)
	if (!ADAPTER_VERSION_PATTERN.matches(version)) {
		throw PolicyDecodeException("$ctx.version must be a short token matching ^[A-Za-z0-9._-]{1,32}$: '$version'")
	}
	return version
}

private fun decodeScopeAdaptersMap(obj: JsonObject, ctx: String): Map<AdapterKind, StoredAdapterRecord> {
	val out = LinkedHashMap<AdapterKind, StoredAdapterRecord>(obj.size)
	for ((key, el) in obj) {
		val kind = AdapterKind.fromWire(key)
		val recCtx = "$ctx.$key"
		val rec = el.asReqObject(recCtx)
		out[kind] = StoredAdapterRecord(
			version = reqAdapterVersion(rec, recCtx),
			nativeInput = rec.nullableString("nativeInput", recCtx),
			output = rec.reqString("output", recCtx),
			requestId = rec.reqString("requestId", recCtx),
			seq = rec.reqInt("seq", recCtx),
		)
	}
	return out
}

private fun encodeScopeAdaptersMap(map: Map<AdapterKind, StoredAdapterRecord>): JsonObject =
	buildJsonObject {
		for ((kind, rec) in map) {
			put(
				kind.wire,
				buildJsonObject {
					put("nativeInput", rec.nativeInput?.let(::JsonPrimitive) ?: JsonNull)
					put("output", rec.output)
					put("requestId", rec.requestId)
					put("seq", rec.seq)
					put("version", rec.version)
				},
			)
		}
	}

private fun decodeLastAppliedEntry(el: JsonElement, ctx: String): LastAppliedEntry? =
	if (el is JsonNull) {
		null
	} else {
		val obj = el.asReqObject(ctx)
		LastAppliedEntry(
			requestId = obj.reqString("requestId", ctx),
			revision = obj.reqString("revision", ctx),
		)
	}

private fun encodeLastAppliedEntry(entry: LastAppliedEntry?): JsonElement =
	if (entry == null) {
		JsonNull
	} else {
		buildJsonObject {
			put("requestId", entry.requestId)
			put("revision", entry.revision)
		}
	}

internal fun decodeSessionState(json: JsonObject): SessionState {
	val ctx = "state"
	val revObj = json.reqObject("revisions", ctx)
	val lastObj = json.reqObject("lastApplied", ctx)
	val clearedObj = json.reqObject("cleared", ctx)
	val adaptersObj = json.reqObject("adapters", ctx)
	return SessionState(
		seq = json.reqInt("seq", ctx),
		revisions = ScopeRevisions(
			device = revObj.reqString("device", "$ctx.revisions"),
			knownPerson = revObj.reqString("known-person", "$ctx.revisions"),
		),
		lastApplied = ScopeLastApplied(
			device = decodeLastAppliedEntry(lastObj.reqField("device", "$ctx.lastApplied"), "$ctx.lastApplied.device"),
			knownPerson = decodeLastAppliedEntry(
				lastObj.reqField("known-person", "$ctx.lastApplied"),
				"$ctx.lastApplied.known-person",
			),
		),
		seen = json.reqStrings("seen", ctx),
		grants = json.reqArray("grants", ctx).mapIndexed { i, el ->
			decodeGrant(el.asReqObject("$ctx.grants[$i]"), "$ctx.grants[$i]")
		},
		refusals = json.reqArray("refusals", ctx).mapIndexed { i, el ->
			decodeRefusal(el.asReqObject("$ctx.refusals[$i]"), "$ctx.refusals[$i]")
		},
		rights = json.reqArray("rights", ctx).mapIndexed { i, el ->
			decodeRightRestriction(el.asReqObject("$ctx.rights[$i]"), "$ctx.rights[$i]")
		},
		objections = json.reqArray("objections", ctx).mapIndexed { i, el ->
			decodeObjection(el.asReqObject("$ctx.objections[$i]"), "$ctx.objections[$i]")
		},
		signals = json.reqArray("signals", ctx).mapIndexed { i, el ->
			decodeSignalRestriction(el.asReqObject("$ctx.signals[$i]"), "$ctx.signals[$i]")
		},
		pendingOptBackIns = json.reqArray("pendingOptBackIns", ctx).mapIndexed { i, el ->
			val pCtx = "$ctx.pendingOptBackIns[$i]"
			val obj = el.asReqObject(pCtx)
			val obsObj = obj.reqObject("observedSeq", pCtx)
			PendingOptBackIn(
				right = obj.reqString("right", pCtx),
				scope = Scope.fromWire(obj.reqString("scope", pCtx)),
				requestId = obj.reqString("requestId", pCtx),
				at = obj.reqString("at", pCtx),
				resultingRevision = obj.reqString("resultingRevision", pCtx),
				expectedSeq = obj.nullableInt("expectedSeq", pCtx),
				observedSeq = ScopeObservedSeq(
					device = obsObj.nullableInt("device", "$pCtx.observedSeq"),
					knownPerson = obsObj.nullableInt("known-person", "$pCtx.observedSeq"),
				),
				observedPending = obj.reqStrings("observedPending", pCtx),
				actor = ActorType.fromWire(obj.reqString("actor", pCtx)),
				authority = obj.nullableString("authority", pCtx),
			)
		},
		cleared = ClearedRestrictions(
			refusals = clearedObj.reqArray("refusals", "$ctx.cleared").mapIndexed { i, el ->
				decodeRefusal(el.asReqObject("$ctx.cleared.refusals[$i]"), "$ctx.cleared.refusals[$i]")
			},
			objections = clearedObj.reqArray("objections", "$ctx.cleared").mapIndexed { i, el ->
				decodeObjection(el.asReqObject("$ctx.cleared.objections[$i]"), "$ctx.cleared.objections[$i]")
			},
			rights = clearedObj.reqArray("rights", "$ctx.cleared").mapIndexed { i, el ->
				decodeRightRestriction(el.asReqObject("$ctx.cleared.rights[$i]"), "$ctx.cleared.rights[$i]")
			},
		),
		acknowledgements = json.reqArray("acknowledgements", ctx).mapIndexed { i, el ->
			val aCtx = "$ctx.acknowledgements[$i]"
			val obj = el.asReqObject(aCtx)
			Acknowledgement(
				notice = obj.reqString("notice", aCtx),
				version = obj.reqString("version", aCtx),
				scope = Scope.fromWire(obj.reqString("scope", aCtx)),
				at = obj.reqString("at", aCtx),
			)
		},
		adapters = ScopeAdapters(
			device = decodeScopeAdaptersMap(adaptersObj.reqObject("device", "$ctx.adapters"), "$ctx.adapters.device"),
			knownPerson = decodeScopeAdaptersMap(
				adaptersObj.reqObject("known-person", "$ctx.adapters"),
				"$ctx.adapters.known-person",
			),
		),
		log = json.reqArray("log", ctx).mapIndexed { i, el ->
			val lCtx = "$ctx.log[$i]"
			val obj = el.asReqObject(lCtx)
			LogEntry(
				requestId = obj.reqString("requestId", lCtx),
				action = Action.fromWire(obj.reqString("action", lCtx)),
				effective = obj.reqBoolean("effective", lCtx),
				reason = obj.optString("reason", lCtx)?.let(IneffectiveReason::fromWire),
				resultingRevision = obj.reqString("resultingRevision", lCtx),
			)
		},
	)
}

private fun encodeAcknowledgement(a: Acknowledgement): JsonObject =
	buildJsonObject {
		put("at", a.at)
		put("notice", a.notice)
		put("scope", a.scope.wire)
		put("version", a.version)
	}

private fun encodeLogEntry(entry: LogEntry): JsonObject =
	buildJsonObject {
		put("action", entry.action.wire)
		put("effective", entry.effective)
		entry.reason?.let { put("reason", it.wire) }
		put("requestId", entry.requestId)
		put("resultingRevision", entry.resultingRevision)
	}

private fun encodePendingOptBackIn(p: PendingOptBackIn): JsonObject =
	buildJsonObject {
		put("actor", p.actor.wire)
		put("at", p.at)
		put("authority", p.authority?.let(::JsonPrimitive) ?: JsonNull)
		put("expectedSeq", p.expectedSeq?.let(::JsonPrimitive) ?: JsonNull)
		put("observedPending", JsonArray(p.observedPending.map(::JsonPrimitive)))
		put(
			"observedSeq",
			buildJsonObject {
				put("device", p.observedSeq.device?.let(::JsonPrimitive) ?: JsonNull)
				put("known-person", p.observedSeq.knownPerson?.let(::JsonPrimitive) ?: JsonNull)
			},
		)
		put("requestId", p.requestId)
		put("resultingRevision", p.resultingRevision)
		put("right", p.right)
		put("scope", p.scope.wire)
	}

internal fun encodeSessionState(state: SessionState): JsonObject =
	buildJsonObject {
		put("acknowledgements", JsonArray(state.acknowledgements.map(::encodeAcknowledgement)))
		put(
			"adapters",
			buildJsonObject {
				put("device", encodeScopeAdaptersMap(state.adapters.device))
				put("known-person", encodeScopeAdaptersMap(state.adapters.knownPerson))
			},
		)
		put(
			"cleared",
			buildJsonObject {
				put("objections", JsonArray(state.cleared.objections.map(::encodeObjection)))
				put("refusals", JsonArray(state.cleared.refusals.map(::encodeRefusal)))
				put("rights", JsonArray(state.cleared.rights.map(::encodeRightRestriction)))
			},
		)
		put("grants", JsonArray(state.grants.map(::encodeGrant)))
		put(
			"lastApplied",
			buildJsonObject {
				put("device", encodeLastAppliedEntry(state.lastApplied.device))
				put("known-person", encodeLastAppliedEntry(state.lastApplied.knownPerson))
			},
		)
		put("log", JsonArray(state.log.map(::encodeLogEntry)))
		put("objections", JsonArray(state.objections.map(::encodeObjection)))
		put("pendingOptBackIns", JsonArray(state.pendingOptBackIns.map(::encodePendingOptBackIn)))
		put("refusals", JsonArray(state.refusals.map(::encodeRefusal)))
		put(
			"revisions",
			buildJsonObject {
				put("device", state.revisions.device)
				put("known-person", state.revisions.knownPerson)
			},
		)
		put("rights", JsonArray(state.rights.map(::encodeRightRestriction)))
		put("seen", JsonArray(state.seen.map(::JsonPrimitive)))
		put("seq", state.seq)
		put("signals", JsonArray(state.signals.map(::encodeSignalRestriction)))
	}
