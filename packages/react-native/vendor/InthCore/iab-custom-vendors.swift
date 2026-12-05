import Foundation

/// A custom vendor: a partner the publisher declares under IAB TCF that is not on the Global
/// Vendor List. `NonIABVendor` in `@inth/sdk-schema` (`packages/sdk/schema/src/shared/non-iab-vendor.model.ts`),
/// served by `/init` as `customVendors`.
///
/// The stock screens list it beside the registered vendors and it gets its own consent and
/// legitimate-interest choices, kept in ``IABChoices/customVendorConsents`` and
/// ``IABChoices/customVendorLegitimateInterests``. The TC String never carries it: it has
/// only IAB vendor ids.
public struct IABCustomVendor: Sendable, Codable, Equatable {
    /// The id as the web keys its consent maps, `String(vendor.id)`: a numeric id becomes its
    /// decimal form.
    public let id: String
    public let name: String
    public let privacyPolicyUrl: String
    /// TCF purposes it asks consent for.
    public let purposes: [Int]
    /// TCF purposes it claims under legitimate interest.
    public let legIntPurposes: [Int]
    public let specialFeatures: [Int]
    public let features: [Int]
    public let dataCategories: [Int]
    public let description: String?
    public let cookieMaxAgeSeconds: Int?
    public let dataRetentionDays: Int?
    public let usesCookies: Bool
    public let usesNonCookieAccess: Bool

    public init(
        id: String, name: String, privacyPolicyUrl: String, purposes: [Int],
        legIntPurposes: [Int] = [], specialFeatures: [Int] = [], features: [Int] = [],
        dataCategories: [Int] = [], description: String? = nil, cookieMaxAgeSeconds: Int? = nil,
        dataRetentionDays: Int? = nil, usesCookies: Bool = false, usesNonCookieAccess: Bool = false
    ) {
        self.id = id
        self.name = name
        self.privacyPolicyUrl = privacyPolicyUrl
        self.purposes = purposes
        self.legIntPurposes = legIntPurposes
        self.specialFeatures = specialFeatures
        self.features = features
        self.dataCategories = dataCategories
        self.description = description
        self.cookieMaxAgeSeconds = cookieMaxAgeSeconds
        self.dataRetentionDays = dataRetentionDays
        self.usesCookies = usesCookies
        self.usesNonCookieAccess = usesNonCookieAccess
    }
}

/// The Inth categories an IAB TCF decision grants, by the web's derivation:
/// `iabPurposesToInthConsents` and `CONSENT_TO_IAB_PURPOSE_MAP` in
/// `packages/sdk/iab/src/tcf/purpose-mapping.model.ts`, with the purposes some vendor processes on consent
/// deciding, as `consentBasisPurposes` in `packages/sdk/iab/src/index.ts` passes them. Registered
/// vendors after publisher restrictions, custom vendors and listed ad tech providers all count
/// toward that basis. `packages/native-protocol/iab/purpose-categories.json` runs the same cases on web,
/// Swift and Kotlin.
public enum IABPurposeCategories {
    /// `CONSENT_TO_IAB_PURPOSE_MAP` without `necessary`, which is always granted.
    public static let purposes: [OptionalConsentCategory: [Int]] = [
        .experience: [5, 6], .functionality: [10, 11], .marketing: [2, 3, 4], .measurement: [7, 8, 9],
    ]

    /// Purposes some vendor processes on consent: each registered vendor's consent purposes after
    /// publisher restrictions, each custom vendor's purposes, and 1, 3 and 4 when ad tech
    /// providers are listed.
    public static func consentBasis(
        vendorConsentPurposes: [[Int]], customVendors: [IABCustomVendor], adTechProvidersListed: Bool
    ) -> Set<Int> {
        var basis = Set(vendorConsentPurposes.joined()).union(customVendors.flatMap(\.purposes))
        if adTechProvidersListed { basis.formUnion(GlobalVendorList.adTechProviderPurposeIds) }
        return basis
    }

    /// The purposes that decide `category`: those in `basis`, or all of them when none is, so
    /// legitimate interest alone never grants a category.
    public static func deciding(_ category: OptionalConsentCategory, basis: Set<Int>) -> Set<Int> {
        let all = Set(purposes[category] ?? [])
        let deciding = all.intersection(basis)
        return deciding.isEmpty ? all : deciding
    }

    /// Every optional category, granted when all of its deciding purposes are consented.
    public static func categories(purposeConsents: Set<Int>, basis: Set<Int>) -> [OptionalConsentCategory: Bool] {
        Dictionary(uniqueKeysWithValues: purposes.keys.map { category in
            (category, deciding(category, basis: basis).isSubset(of: purposeConsents))
        })
    }
}
