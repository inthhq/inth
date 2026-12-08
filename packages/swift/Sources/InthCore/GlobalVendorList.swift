// The Global Vendor List that Inth's `/init` already serves.
//
// Three consumers want this document and they want different amounts of it. The
// consent dialog reads names, descriptions and retention off it
// (`packages/sdk/iab/src/headless/dialog-data.model.ts`), the TC String encoder reads four
// purpose lists plus the withdrawal date from each vendor
// (`TcStringEncoder.prunedVendorSignals`), and the store has to keep the whole thing
// so a relaunch renders the same dialog with no network. This is the one copy all
// three read, because a field list narrow enough to look tidy is a field list the
// dialog then has to go and re-fetch.
//
// The key names are the wire's, one for one, from `globalVendorListSchema` in
// `packages/sdk/schema/src/shared/gvl.ts`, with no mobile-side renaming: the React Native
// layer reads the JSON this model encodes, and a renamed key is invisible to Swift, to
// the fixtures, and to a TypeScript type, so it fails on a device and nowhere else.
//
// The backend validates with loose object schemas, so future disclosure fields
// survive `/init`. Keep those fields alongside the typed values and merge them
// back into the normalized document for the bridge, storage and authority hash.
// This tolerance belongs to the GVL, not to the stored consent authority.

/// Standard legal explanations published with TCF 2.4 disclosures.
public struct GVLStandardTexts: Sendable, Codable, Equatable {
    public let features: String
    public let purposes: String?
    public let specialFeatures: String?
    public let specialPurposes: String?
    public init(features: String, purposes: String? = nil, specialFeatures: String? = nil,
                specialPurposes: String? = nil) {
        self.features = features
        self.purposes = purposes
        self.specialFeatures = specialFeatures
        self.specialPurposes = specialPurposes
    }
}

/// A purpose, special purpose, feature or special feature entry.
///
/// The GVL gives all four the same five fields, so one type stands in for all four
/// collections rather than four copies of the same decode.
public struct GVLDefinition: Sendable, Codable, Equatable {
    public let id: Int
    public let name: String
    public let description: String
    /// Long-form legal copy. Absent on most entries.
    public let descriptionLegal: String?
    /// Illustration URLs, newest GVLs aside.
    public let illustrations: [String]

    public init(
        id: Int,
        name: String = "",
        description: String = "",
        descriptionLegal: String? = nil,
        illustrations: [String] = []
    ) {
        self.id = id
        self.name = name
        self.description = description
        self.descriptionLegal = descriptionLegal
        self.illustrations = illustrations
    }
}

/// A stack: a named bundle of purposes the dialog can offer as one row.
public struct GVLStack: Sendable, Codable, Equatable {
    public let id: Int
    public let name: String
    public let description: String
    /// Purpose ids the stack covers.
    public let purposes: [Int]
    public let specialFeatures: [Int]

    public init(
        id: Int,
        name: String = "",
        description: String = "",
        purposes: [Int] = [],
        specialFeatures: [Int] = []
    ) {
        self.id = id
        self.name = name
        self.description = description
        self.purposes = purposes
        self.specialFeatures = specialFeatures
    }
}

/// A data category (`gvl.dataCategories`), which vendors reference by id.
public struct GVLDataCategory: Sendable, Codable, Equatable {
    public let id: Int
    public let name: String
    public let description: String

    public init(id: Int, name: String = "", description: String = "") {
        self.id = id
        self.name = name
        self.description = description
    }
}

/// One vendor's privacy-page links, in the language `langId` names.
public struct GVLVendorUrl: Sendable, Codable, Equatable {
    public let langId: String
    public let privacy: String?
    /// The vendor's claim to a legitimate interest, where it publishes one.
    public let legIntClaim: String?

    public init(langId: String, privacy: String? = nil, legIntClaim: String? = nil) {
        self.langId = langId
        self.privacy = privacy
        self.legIntClaim = legIntClaim
    }
}

/// How long a vendor keeps the data each purpose produces.
public struct GVLVendorDataRetention: Sendable, Codable, Equatable {
    /// Seconds, for purposes the per-purpose map does not name.
    public let stdRetention: Int?
    /// Purpose id to seconds.
    public let purposes: [Int: Int]
    /// Special purpose id to seconds.
    public let specialPurposes: [Int: Int]

    public init(
        stdRetention: Int? = nil,
        purposes: [Int: Int] = [:],
        specialPurposes: [Int: Int] = [:]
    ) {
        self.stdRetention = stdRetention
        self.purposes = purposes
        self.specialPurposes = specialPurposes
    }
}

/// A vendor's disclosure-endpoint budget.
public struct GVLVendorOverflow: Sendable, Codable, Equatable {
    public let httpGetLimit: Int

    public init(httpGetLimit: Int) {
        self.httpGetLimit = httpGetLimit
    }
}

/// One vendor's entry, which is most of what a preference center renders.
public struct GVLVendor: Sendable, Codable, Equatable {
    public let id: Int
    public let name: String
    /// Purposes claimed under a consent basis.
    public let purposes: [Int]
    /// Purposes claimed under a legitimate-interest basis.
    public let legIntPurposes: [Int]
    public let specialPurposes: [Int]
    /// Purposes whose basis a publisher restriction may switch.
    public let flexiblePurposes: [Int]
    public let features: [Int]
    public let specialFeatures: [Int]
    /// Nullable on the wire: the schema gives `cookieMaxAgeSeconds` as
    /// `v.nullable(v.number())`, so an explicit null and an absent key are the same
    /// answer, and neither is a refusal.
    public let cookieMaxAgeSeconds: Int?
    public let cookieRefresh: Bool
    public let usesCookies: Bool
    public let usesNonCookieAccess: Bool
    public let deviceStorageDisclosureUrl: String?
    public let urls: [GVLVendorUrl]
    /// Ids into ``GlobalVendorList/dataCategories`` that this vendor collects. GVL v3 names the
    /// field `dataDeclaration` on the wire, as `packages/sdk/iab/src/headless/headless-iab.model.ts` reads it.
    public let dataCategories: [Int]?
    public let dataRetention: GVLVendorDataRetention?
    /// The date this vendor was withdrawn from the list, or nil while it is active.
    public let deletedDate: String?
    public let overflow: GVLVendorOverflow?

    public init(
        id: Int,
        name: String = "",
        purposes: [Int] = [],
        legIntPurposes: [Int] = [],
        specialPurposes: [Int] = [],
        flexiblePurposes: [Int] = [],
        features: [Int] = [],
        specialFeatures: [Int] = [],
        cookieMaxAgeSeconds: Int? = nil,
        cookieRefresh: Bool = false,
        usesCookies: Bool = false,
        usesNonCookieAccess: Bool = false,
        deviceStorageDisclosureUrl: String? = nil,
        urls: [GVLVendorUrl] = [],
        dataCategories: [Int]? = nil,
        dataRetention: GVLVendorDataRetention? = nil,
        deletedDate: String? = nil,
        overflow: GVLVendorOverflow? = nil
    ) {
        self.id = id
        self.name = name
        self.purposes = purposes
        self.legIntPurposes = legIntPurposes
        self.specialPurposes = specialPurposes
        self.flexiblePurposes = flexiblePurposes
        self.features = features
        self.specialFeatures = specialFeatures
        self.cookieMaxAgeSeconds = cookieMaxAgeSeconds
        self.cookieRefresh = cookieRefresh
        self.usesCookies = usesCookies
        self.usesNonCookieAccess = usesNonCookieAccess
        self.deviceStorageDisclosureUrl = deviceStorageDisclosureUrl
        self.urls = urls
        self.dataCategories = dataCategories
        self.dataRetention = dataRetention
        self.deletedDate = deletedDate
        self.overflow = overflow
    }

    /// Whether this vendor was withdrawn from the list.
    ///
    /// The reference tests the field for truthiness rather than comparing it to a
    /// clock: `GVL.js` drops any vendor whose `deletedDate` is set out of
    /// `gvl.vendors` altogether, and `SemanticPreEncoder.js` checks the same field
    /// again on the way to the encoder. A positive signal for a withdrawn vendor is
    /// not a signal, so an encoder that kept it would disclose a vendor the framework
    /// no longer lists. An empty string is therefore an active vendor, and that reads
    /// as deliberate rather than as a hole: it is what the reference does, and the
    /// Kotlin core's `TcVendor.deletedDate` makes the same call.
    public var isDeleted: Bool {
        guard let deletedDate else { return false }
        return !deletedDate.isEmpty
    }

    private enum CodingKeys: String, CodingKey {
        case id, name, purposes, legIntPurposes, specialPurposes, flexiblePurposes, features
        case specialFeatures, cookieMaxAgeSeconds, cookieRefresh, usesCookies, usesNonCookieAccess
        case deviceStorageDisclosureUrl, urls, dataRetention, deletedDate, overflow
        case dataCategories = "dataDeclaration"
    }
}

/// The IAB Global Vendor List as `/init` serves it.
///
/// The document is a value: nothing here fetches, caches, or nudges a language file,
/// which is `packages/sdk/iab/src/tcf/fetch-gvl.api.ts`'s job on the web and the backend's
/// job here (`resolveGvl`), and is the reason a mobile core can hold a whole list in
/// a snapshot without owning a network call.
///
/// Every id-keyed collection is keyed by number because that is what callers ask it
/// for (`gvl.vendors[755]`). The reader takes the sparse object `globalVendorListSchema`
/// declares and refuses any other shape, as the Android core does, so both platforms
/// accept or refuse the same document.
public struct GlobalVendorList: Sendable, Codable, Equatable {
    /// `gvlSpecificationVersion`: the GVL document format revision.
    public let gvlSpecificationVersion: Int
    /// Which vendor list this is, into the TC String's `VendorListVersion`.
    public let vendorListVersion: Int
    /// The policy revision this list was published under, into `TcfPolicyVersion`.
    /// A live list says 5; a build that hardcoded anything else would advertise a
    /// policy no current publisher generates.
    public let tcfPolicyVersion: Int
    public let lastUpdated: String
    public let purposes: [Int: GVLDefinition]
    public let specialPurposes: [Int: GVLDefinition]
    public let features: [Int: GVLDefinition]
    public let specialFeatures: [Int: GVLDefinition]
    public let stacks: [Int: GVLStack]
    /// Optional on the wire, unlike the four collections above.
    public let dataCategories: [Int: GVLDataCategory]?
    public let standardTexts: GVLStandardTexts?
    public let vendors: [Int: GVLVendor]
    /// Unknown served disclosure fields, grouped under their original key paths.
    var additionalFields: JSONValue?

    public init(
        gvlSpecificationVersion: Int = 0,
        vendorListVersion: Int,
        tcfPolicyVersion: Int,
        lastUpdated: String = "",
        purposes: [Int: GVLDefinition] = [:],
        specialPurposes: [Int: GVLDefinition] = [:],
        features: [Int: GVLDefinition] = [:],
        specialFeatures: [Int: GVLDefinition] = [:],
        stacks: [Int: GVLStack] = [:],
        dataCategories: [Int: GVLDataCategory]? = nil,
        standardTexts: GVLStandardTexts? = nil,
        vendors: [Int: GVLVendor] = [:]
    ) {
        self.gvlSpecificationVersion = gvlSpecificationVersion
        self.vendorListVersion = vendorListVersion
        self.tcfPolicyVersion = tcfPolicyVersion
        self.lastUpdated = lastUpdated
        self.purposes = purposes
        self.specialPurposes = specialPurposes
        self.features = features
        self.specialFeatures = specialFeatures
        self.stacks = stacks
        self.dataCategories = dataCategories
        self.standardTexts = standardTexts
        self.vendors = vendors
    }

    /// The entry for one vendor, the way every caller on both platforms asks for it:
    /// `gvl.vendors[755]` on the web, `gvl.vendor(755)` here.
    ///
    /// One difference worth knowing before a dialog draws from it. A withdrawn vendor stays
    /// in this dictionary, because it stays in the served document, while the web's `GVL`
    /// class deletes it from `vendors` at construction and keeps it only in `fullVendorList`.
    /// Check ``GVLVendor/isDeleted`` before offering an entry to a subject. The encoder does
    /// not need the warning: ``TcVendorDeclaration/deletedDate`` travels with the entry, so
    /// a signal for a withdrawn vendor is dropped wherever the list reaches the string.
    public func vendor(_ id: Int) -> GVLVendor? {
        vendors[id]
    }
}

// MARK: - Reading a served list

extension GlobalVendorList {
    /// Read `/init`'s `gvl`, or `nil` when the core has to read the field as absent.
    ///
    /// The gate is `packages/sdk/iab/src/tcf/fetch-gvl.api.ts`, which accepts a list only when
    /// `vendorListVersion`, `purposes` and `vendors` are there and `tcfPolicyVersion`
    /// is a safe integer of at least 1, and otherwise throws the document away. Two
    /// deliberate differences from reading that line in JavaScript:
    ///
    /// - A `vendorListVersion` or `tcfPolicyVersion` that is not a whole number is
    ///   refused. JavaScript's `!gvl.vendorListVersion` lets a string or a fraction
    ///   through, and the encoder then has nothing to write into a 12-bit field.
    /// - `purposes` and `vendors` have to be collections. A truthy string passes the
    ///   JavaScript check and reaches a dialog that renders nothing.
    ///
    /// Both differences land on "read the list as absent", which is the safe side: no
    /// permission moves either way, and nothing on the snapshot changes.
    ///
    /// - Parameter value: the `gvl` field of an `/init` body, as parsed.
    /// - Returns: the list, or `nil` for absent, `null`, and anything the gate refuses.
    static func read(from value: JSONValue?) -> GlobalVendorList? {
        guard let fields = value?.objectValue, passesReadGate(fields) else { return nil }
        return read(fields: fields)
    }

    /// The `fetch-gvl.ts` accept rule plus the entry types, on its own, so both the
    /// transport read and the stored-envelope read run the identical gate.
    ///
    /// A list with any malformed entry is refused whole, as the Android core and the
    /// CLI and Expo checks refuse it (``GVLFieldType``). The TC String records the
    /// list's version, which says the subject saw that list; a list with entries dropped
    /// or blanked is not that list. The core keeps a still-usable list it already holds.
    private static func passesReadGate(_ fields: [String: JSONValue]) -> Bool {
        // `!gvl.vendorListVersion`: a list numbered 0 is not a list.
        guard let vendorListVersion = fields["vendorListVersion"]?.intValue,
              vendorListVersion != 0
        else { return false }
        guard let policyVersion = fields["tcfPolicyVersion"]?.intValue, policyVersion >= 1
        else { return false }
        guard fields["purposes"]?.objectValue != nil, fields["vendors"]?.objectValue != nil
        else { return false }
        return GVLFieldType.vendorList.accepts(.object(fields))
    }

    /// Read past the gate, which has already checked every entry's types. An absent
    /// field still reads as its empty value, as `dialog-data.model.ts` reads it
    /// (`vendor.purposes || []`): every field may be absent, none may be the wrong type.
    private static func read(fields: [String: JSONValue]) -> GlobalVendorList {
        var list = GlobalVendorList(
            gvlSpecificationVersion: int(fields["gvlSpecificationVersion"]) ?? 0,
            vendorListVersion: int(fields["vendorListVersion"]) ?? 0,
            tcfPolicyVersion: int(fields["tcfPolicyVersion"]) ?? 0,
            lastUpdated: fields["lastUpdated"]?.stringValue ?? "",
            purposes: definitions(fields["purposes"]),
            specialPurposes: definitions(fields["specialPurposes"]),
            features: definitions(fields["features"]),
            specialFeatures: definitions(fields["specialFeatures"]),
            stacks: keyed(fields["stacks"]) { entry, id in
                GVLStack(
                    id: id,
                    name: entry["name"]?.stringValue ?? "",
                    description: entry["description"]?.stringValue ?? "",
                    purposes: ints(entry["purposes"]),
                    specialFeatures: ints(entry["specialFeatures"])
                )
            },
            dataCategories: dataCategories(fields["dataCategories"]),
            standardTexts: fields["standardTexts"]?.objectValue.flatMap { texts in
                texts["features"]?.stringValue.map {
                    GVLStandardTexts(features: $0, purposes: texts["purposes"]?.stringValue,
                        specialFeatures: texts["specialFeatures"]?.stringValue,
                        specialPurposes: texts["specialPurposes"]?.stringValue)
                }
            },
            vendors: keyed(fields["vendors"]) { entry, id in
                GVLVendor(
                    id: id,
                    name: entry["name"]?.stringValue ?? "",
                    purposes: ints(entry["purposes"]),
                    legIntPurposes: ints(entry["legIntPurposes"]),
                    specialPurposes: ints(entry["specialPurposes"]),
                    flexiblePurposes: ints(entry["flexiblePurposes"]),
                    features: ints(entry["features"]),
                    specialFeatures: ints(entry["specialFeatures"]),
                    cookieMaxAgeSeconds: int(entry["cookieMaxAgeSeconds"]),
                    cookieRefresh: entry["cookieRefresh"]?.boolValue ?? false,
                    usesCookies: entry["usesCookies"]?.boolValue ?? false,
                    usesNonCookieAccess: entry["usesNonCookieAccess"]?.boolValue ?? false,
                    deviceStorageDisclosureUrl: text(entry["deviceStorageDisclosureUrl"]),
                    urls: urls(entry["urls"]),
                    dataCategories: optionalInts(entry["dataDeclaration"]),
                    dataRetention: retention(entry["dataRetention"]),
                    deletedDate: text(entry["deletedDate"]),
                    overflow: entry["overflow"]?.objectValue.flatMap {
                        int($0["httpGetLimit"]).map(GVLVendorOverflow.init(httpGetLimit:))
                    }
                )
            }
        )
        list.additionalFields = GVLDisclosureShape.document.additional(in: .object(fields))
        return list
    }

    /// Data categories, present only when the list publishes them.
    ///
    /// An empty optional reads as absent rather than as an empty object: the schema
    /// declares this one `v.optional` where the four collections above are required,
    /// and the difference decides whether the key is written back at all.
    private static func dataCategories(
        _ value: JSONValue?
    ) -> [Int: GVLDataCategory]? {
        let read = keyed(value) { entry, id in
            GVLDataCategory(
                id: id,
                name: entry["name"]?.stringValue ?? "",
                description: entry["description"]?.stringValue ?? ""
            )
        }
        return read.isEmpty ? nil : read
    }

    private static func definitions(_ value: JSONValue?) -> [Int: GVLDefinition] {
        keyed(value) { entry, id in
            GVLDefinition(
                id: id,
                name: entry["name"]?.stringValue ?? "",
                description: entry["description"]?.stringValue ?? "",
                descriptionLegal: text(entry["descriptionLegal"]),
                illustrations: (entry["illustrations"]?.arrayValue ?? []).compactMap(\.stringValue)
            )
        }
    }

    private static func urls(_ value: JSONValue?) -> [GVLVendorUrl] {
        (value?.arrayValue ?? []).compactMap { item in
            guard let fields = item.objectValue else { return nil }
            return GVLVendorUrl(
                langId: fields["langId"]?.stringValue ?? "",
                privacy: text(fields["privacy"]),
                legIntClaim: text(fields["legIntClaim"])
            )
        }
    }

    private static func retention(
        _ value: JSONValue?
    ) -> GVLVendorDataRetention? {
        guard let fields = value?.objectValue else { return nil }
        return GVLVendorDataRetention(
            stdRetention: int(fields["stdRetention"]),
            purposes: idKeyedInts(fields["purposes"]),
            specialPurposes: idKeyedInts(fields["specialPurposes"])
        )
    }

    /// Walk an id-keyed collection: an object with numeric keys, as the gate requires. A
    /// sparse object with holes reads as the holes it has.
    private static func keyed<Value>(
        _ value: JSONValue?,
        build: (_ entry: [String: JSONValue], _ id: Int) -> Value?
    ) -> [Int: Value] {
        var result: [Int: Value] = [:]
        for (name, item) in value?.objectValue ?? [:] {
            guard let id = Int(name), let entry = item.objectValue,
                  let built = build(entry, id)
            else { continue }
            result[id] = built
        }
        return result
    }

    /// An id list. The gate has already refused a list holding anything but whole
    /// numbers, so an absent list is the only one that reads as empty.
    private static func ints(_ value: JSONValue?) -> [Int] {
        (value?.arrayValue ?? []).compactMap(int)
    }

    private static func idKeyedInts(_ value: JSONValue?) -> [Int: Int] {
        var result: [Int: Int] = [:]
        for (name, item) in value?.objectValue ?? [:] {
            guard let id = Int(name), let number = int(item) else { continue }
            result[id] = number
        }
        return result
    }

    /// Integral view of a field, reading an explicit null as "not there".
    private static func int(_ value: JSONValue?) -> Int? {
        value?.intValue.map(Int.init)
    }

    /// A list of ids that may legitimately be absent, as opposed to empty.
    private static func optionalInts(_ value: JSONValue?) -> [Int]? {
        guard value?.arrayValue != nil else { return nil }
        return ints(value)
    }

    /// Text view of a field, reading an explicit null and an empty string both as
    /// "not there", so a stored list does not carry a key that says nothing.
    private static func text(_ value: JSONValue?) -> String? {
        guard let text = value?.stringValue, !text.isEmpty else { return nil }
        return text
    }
}

// MARK: - Persistence

extension GlobalVendorList {
    /// A list carried in stored bytes, or `nil` when it is not one.
    ///
    /// The gate is the transport's gate, unchanged, for the reason `packages/native-protocol/CONTRACT.md`
    /// gives about stored bytes: an envelope this build cannot read has to read as
    /// nothing stored, and a half-parsed list would render a dialog with rows nobody
    /// served. A list this build wrote always passes the gate, because the encoder
    /// writes every field the gate asks for, so the only bytes that fail here are bytes
    /// this build did not write.
    ///
    /// - Parameter value: the `gvl` value as it came out of storage.
    /// - Returns: the list, or `nil` when the stored value is no list at all.
    static func stored(_ value: JSONValue) -> GlobalVendorList? {
        guard let fields = value.objectValue, passesReadGate(fields) else { return nil }
        return read(fields: fields)
    }

    private enum CodingKeys: String, CodingKey {
        case gvlSpecificationVersion, vendorListVersion, tcfPolicyVersion, lastUpdated
        case purposes, specialPurposes, features, specialFeatures, stacks
        case dataCategories, standardTexts, vendors
    }

    public func encode(to encoder: any Encoder) throws {
        guard let additionalFields else { return try encodeKnown(to: encoder) }
        let normalized = try InthJSON.decode(JSONValue.self, from: InthJSON.encode(KnownFields(list: self)))
        try GVLDisclosureShape.document.merging(additionalFields, into: normalized).encode(to: encoder)
    }

    private struct KnownFields: Encodable {
        let list: GlobalVendorList
        func encode(to encoder: any Encoder) throws { try list.encodeKnown(to: encoder) }
    }

    private func encodeKnown(to encoder: any Encoder) throws {
        var fields = encoder.container(keyedBy: CodingKeys.self)
        try fields.encode(gvlSpecificationVersion, forKey: .gvlSpecificationVersion)
        try fields.encode(vendorListVersion, forKey: .vendorListVersion)
        try fields.encode(tcfPolicyVersion, forKey: .tcfPolicyVersion)
        try fields.encode(lastUpdated, forKey: .lastUpdated)
        try fields.encode(purposes, forKey: .purposes)
        try fields.encode(specialPurposes, forKey: .specialPurposes)
        try fields.encode(features, forKey: .features)
        try fields.encode(specialFeatures, forKey: .specialFeatures)
        try fields.encode(stacks, forKey: .stacks)
        try fields.encodeIfPresent(dataCategories, forKey: .dataCategories)
        try fields.encodeIfPresent(standardTexts, forKey: .standardTexts)
        try fields.encode(vendors, forKey: .vendors)
    }

    public init(from decoder: any Decoder) throws {
        let value = try JSONValue(from: decoder)
        guard let parsed = Self.stored(value) else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(
                    codingPath: decoder.codingPath,
                    debugDescription: "a stored gvl is not a vendor list this build can serve"
                )
            )
        }
        self = parsed
    }
}

// MARK: - As a TC vendor list

extension TcVendorList {
    /// Read a served vendor list as the vendor-list facts the encoder needs.
    ///
    /// This is the seam the encode path wanted: `TcStringEncoder` took a hand-in
    /// ``TcVendorList`` and nothing else, which made a `/init`-served ``GlobalVendorList``
    /// unusable for it even though the served document is a superset of the four lists and
    /// the withdrawal date the pruning pass reads. Both routes now arrive at the same
    /// ``TcVendorList``, so the vendor-validity pruning runs identically over a list the
    /// app handed over and a list the backend served: one pass, not a second opinion.
    ///
    /// `language` is the reference's, not the document's. A GVL JSON file carries no
    /// language: `new GVL(json)` in `@iabtechlabtcf/core` sets `lang_` to `DEFAULT_LANGUAGE`
    /// and only `changeLanguage(_:)` moves it off EN, and `packages/sdk/iab/src/tcf/tc-string.model.ts`
    /// does the former, so a web string written against a French list says `FR` only because
    /// someone called `changeLanguage`. This build has no language-switch step to model, so
    /// it takes the same default, and nothing here invents one from the request's Accept-Language.
    ///
    /// - Parameter gvl: the list `/init` served, already past the accept gate.
    package init(gvl: GlobalVendorList) {
        self.init(
            language: TcVendorList.defaultLanguage,
            vendorListVersion: gvl.vendorListVersion,
            tcfPolicyVersion: gvl.tcfPolicyVersion,
            vendors: gvl.vendors.values.map { vendor in
                TcVendorDeclaration(
                    id: vendor.id,
                    purposes: vendor.purposes,
                    legitimateInterests: vendor.legIntPurposes,
                    flexiblePurposes: vendor.flexiblePurposes,
                    specialPurposes: vendor.specialPurposes,
                    deletedDate: vendor.deletedDate
                )
            }
        )
    }
}

/// Unknown fields follow loose backend objects; collection membership stays typed.
/// The entry types the Android core's typed GVL model accepts, mirrored field for field
/// by `gvl-fields.ts` in the CLI and the Expo plugin. Every field may be absent or null;
/// a present value must have its type. Maps are objects whose values are never null,
/// lists never hold null, and numbers are whole. Unknown keys are ignored.
/// `packages/native-protocol/bundled-policy/invalid-resources.json` pins the cases.
private indirect enum GVLFieldType {
    case boolean
    case string
    case whole
    case list(GVLFieldType)
    case map(GVLFieldType, intKeys: Bool)
    case fields([String: GVLFieldType], required: Set<String> = [])

    private static let maxSafeInteger: Int64 = 9_007_199_254_740_991

    /// Whether `value`, present and not null, has this type.
    func accepts(_ value: JSONValue) -> Bool {
        switch self {
        case .boolean:
            if case .bool = value { return true }
            return false
        case .string:
            return value.stringValue != nil
        case .whole:
            guard let number = value.intValue else { return false }
            return number >= -Self.maxSafeInteger && number <= Self.maxSafeInteger
        case let .list(item):
            guard let items = value.arrayValue else { return false }
            return items.allSatisfy { !$0.isNull && item.accepts($0) }
        case let .map(item, intKeys):
            guard let entries = value.objectValue else { return false }
            return entries.allSatisfy { key, entry in
                (!intKeys || Int32(key) != nil) && !entry.isNull && item.accepts(entry)
            }
        case let .fields(known, required):
            guard let entries = value.objectValue else { return false }
            return known.allSatisfy { key, type in
                guard let entry = entries[key], !entry.isNull else { return !required.contains(key) }
                return type.accepts(entry)
            }
        }
    }

    private static let ids = GVLFieldType.list(.whole)
    private static let definitions = GVLFieldType.map(
        .fields([
            "description": .string, "descriptionLegal": .string, "id": .whole,
            "illustrations": .list(.string), "name": .string,
        ]), intKeys: true)
    private static let vendor = GVLFieldType.fields([
        "cookieMaxAgeSeconds": .whole, "cookieRefresh": .boolean, "dataDeclaration": ids,
        "dataRetention": .fields([
            "purposes": .map(.whole, intKeys: false), "specialPurposes": .map(.whole, intKeys: false),
            "stdRetention": .whole,
        ]),
        "deletedDate": .string, "deviceStorageDisclosureUrl": .string, "features": ids,
        "flexiblePurposes": ids, "id": .whole, "legIntPurposes": ids, "name": .string,
        "overflow": .fields(["httpGetLimit": .whole]), "purposes": ids, "specialFeatures": ids,
        "specialPurposes": ids,
        "urls": .list(.fields(["langId": .string, "legIntClaim": .string, "privacy": .string])),
        "usesCookies": .boolean, "usesNonCookieAccess": .boolean,
    ])
    static let vendorList = GVLFieldType.fields([
        "dataCategories": definitions, "features": definitions,
        "gvlSpecificationVersion": .whole, "lastUpdated": .string, "purposes": definitions,
        "specialFeatures": definitions, "specialPurposes": definitions,
        "stacks": .map(
            .fields([
                "description": .string, "id": .whole, "name": .string, "purposes": ids,
                "specialFeatures": ids,
            ]), intKeys: true),
        "standardTexts": .fields(
            [
                "features": .string, "purposes": .string, "specialFeatures": .string,
                "specialPurposes": .string,
            ], required: ["features"]),
        "vendors": .map(vendor, intKeys: true),
    ])
}

private indirect enum GVLDisclosureShape {
    case leaf
    case object([String: GVLDisclosureShape])
    case collection(GVLDisclosureShape)
    case array(GVLDisclosureShape)

    private static func object(_ names: String, nested: [String: GVLDisclosureShape] = [:]) -> GVLDisclosureShape {
        .object(Dictionary(uniqueKeysWithValues: names.split(separator: " ").map { (String($0), .leaf) })
            .merging(nested) { _, nested in nested })
    }

    static let document: GVLDisclosureShape = {
        let definition = object("id name description descriptionLegal illustrations")
        let vendor = object("id name purposes legIntPurposes specialPurposes flexiblePurposes features specialFeatures cookieMaxAgeSeconds cookieRefresh usesCookies usesNonCookieAccess deviceStorageDisclosureUrl dataDeclaration deletedDate", nested: [
            "urls": .array(object("langId privacy legIntClaim")),
            "dataRetention": object("stdRetention purposes specialPurposes"),
            "overflow": object("httpGetLimit")
        ])
        return object("gvlSpecificationVersion vendorListVersion tcfPolicyVersion lastUpdated", nested: [
            "purposes": .collection(definition), "specialPurposes": .collection(definition),
            "features": .collection(definition), "specialFeatures": .collection(definition),
            "stacks": .collection(object("id name description purposes specialFeatures")),
            "dataCategories": .collection(object("id name description")),
            "standardTexts": object("features purposes specialFeatures specialPurposes"),
            "vendors": .collection(vendor)
        ])
    }()

    func additional(in value: JSONValue) -> JSONValue? {
        switch self {
        case .leaf: return nil
        case .object(let known):
            guard let fields = value.objectValue else { return nil }
            var result: [String: JSONValue] = [:]
            for (key, value) in fields {
                if let shape = known[key] {
                    // The typed reading drops an empty text and an empty optional collection
                    // (`text(_:)`, `dataCategories(_:)`), though the list served them. Keep them
                    // as served, as the Kotlin model does, so the document and its identity agree.
                    result[key] = shape.keepsAsServed(value) ? value : shape.additional(in: value)
                } else { result[key] = value }
            }
            return result.isEmpty ? nil : .object(result)
        case .collection(let shape):
            var fields = value.objectValue ?? [:]
            if let items = value.arrayValue {
                fields = [:]
                for (index, value) in items.enumerated() {
                    let id = value["id"]?.intValue.map(String.init) ?? String(index + 1)
                    fields[id] = value
                }
            }
            let result = fields.compactMapValues { shape.additional(in: $0) }
            return result.isEmpty ? nil : .object(result)
        case .array(let shape):
            guard let items = value.arrayValue else { return nil }
            let additional = items.map { shape.additional(in: $0) }
            guard additional.contains(where: { $0 != nil }) else { return nil }
            return .array(additional.map { $0 ?? .null })
        }
    }

    /// A served value the typed reading leaves out: an empty string where a field is text, or
    /// an empty id-keyed collection.
    private func keepsAsServed(_ value: JSONValue) -> Bool {
        switch (self, value) {
        case (.leaf, .string(let text)): return text.isEmpty
        case (.collection, .object(let fields)): return fields.isEmpty
        default: return false
        }
    }

    func merging(_ additional: JSONValue, into normalized: JSONValue) -> JSONValue {
        switch self {
        case .leaf: return normalized
        case .object(let known):
            guard var fields = normalized.objectValue, let extras = additional.objectValue else { return normalized }
            for (key, value) in extras {
                if let shape = known[key] {
                    // A known field the typed reading left out comes back as it was served.
                    fields[key] = fields[key].map { shape.merging(value, into: $0) } ?? value
                } else { fields[key] = value }
            }
            return .object(fields)
        case .collection(let shape):
            guard let fields = normalized.objectValue, let extras = additional.objectValue else { return normalized }
            return .object(fields.reduce(into: [String: JSONValue]()) { result, entry in
                result[entry.key] = extras[entry.key].map { shape.merging($0, into: entry.value) } ?? entry.value
            })
        case .array(let shape):
            guard let items = normalized.arrayValue, let extras = additional.arrayValue else { return normalized }
            return .array(items.enumerated().map { index, value in
                index < extras.count ? shape.merging(extras[index], into: value) : value
            })
        }
    }
}
