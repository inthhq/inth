import Foundation

/// A failure to establish a subject id.
public enum SubjectIdentityError: Error, Equatable, Sendable {
    /// The value is in no format this type writes, so the producer will not accept it
    /// and this build cannot use it as an identity.
    case malformed(String)
}

/// A stored subject id this build cannot use.
///
/// Kept as its own value rather than folded into a boolean because the reason is what a
/// host has to say out loud: an install written by a prerelease build that minted the
/// UUIDv4 shape is a different explanation to a user than a store someone tampered with.
struct UnusableSubjectId: Sendable, Equatable {
    /// The stored value, verbatim. It is echoed in diagnostics and never adopted.
    let id: String
    /// Whether `id` is the lowercase UUIDv4 shape an early prerelease of this SDK
    /// minted. That shape is the prerelease population `packages/native-protocol/CONTRACT.md`
    /// names; anything else is not a format this SDK ever wrote.
    let legacyShape: Bool
}

/// The outcome of reading the stored subject identity.
///
/// The identity and the unusable id travel together because the caller has two separate
/// decisions to make: which identity to answer with, and whether the records written
/// under the old one still count. They do not, and only `unusable` says so.
struct SubjectIdentityRead: Sendable, Equatable {
    /// The identity the core adopts: the stored one, or a freshly minted one.
    let identity: SubjectIdentity
    /// Set when a stored id was dropped rather than adopted. The caller must then treat
    /// the stored envelope as absent too, because a decision attributed to an id nobody
    /// can query is not evidence.
    let unusable: UnusableSubjectId?
    /// Why a missing or undecodable identity had to be minted.
    var replacementReason: String? = nil
    /// Ids this subject had before a response named its canonical id. Queued bodies and
    /// the stored decision may still carry one, and they belong to the same subject.
    var previousIds: [String] = []
}

/// The Inth subject identifier.
///
/// A lowercase UUIDv7 minted by ``SubjectId``, or a c15t `sub_` id read back from
/// storage until a response names the canonical UUID. Owned by Inth and stored in the
/// same protected storage as the consent records. It is never derived from IDFV, ADID, or any other
/// persistent hardware identifier, and it is never read from one: the whole point of a
/// generated id is that a subject who clears storage starts fresh, which is what the
/// web SDK does when its storage is cleared.
public struct SubjectIdentity: Sendable, Codable, Equatable, Hashable {
    /// The id as it goes on the wire: a UUIDv7, or a c15t `sub_` id.
    public let id: String

    /// Generate a new subject id.
    public static func generate() -> SubjectIdentity {
        SubjectIdentity(unchecked: SubjectId.generate())
    }

    /// Adopt a stored id, rejecting anything the `read` rule calls unusable.
    public init(id: String) throws {
        guard SubjectIdentity.isValid(id) else {
            throw SubjectIdentityError.malformed(id)
        }
        self.id = id
    }

    private init(unchecked id: String) {
        self.id = id
    }

    /// Read the subject id, generating and persisting one when nothing usable is stored.
    ///
    /// The read follows the `read` cases in `subject-id/uuidv7.json`: a UUIDv7 or a c15t
    /// `sub_` id is adopted, and anything else is an identity this build cannot use,
    /// worth nothing and indistinguishable from a fresh launch. So a stored id that is
    /// neither is dropped and reported in
    /// ``SubjectIdentityRead/unusable``, which is how the caller learns that the records
    /// keyed to it have to go with it.
    ///
    /// Re-minting underneath a decision that survived is the rejected alternative: it
    /// splits one subject across two ids and leaves the old records attributed to an id
    /// no query returns. Minting here would do exactly that if the caller kept the
    /// envelope, which is why the dropped id is part of the answer rather than a log line.
    ///
    /// - Throws: when the store says it could not read the slot. Nothing is minted or
    ///   written then: a store that is locked, such as the Keychain before the first
    ///   unlock, still holds the real id, and a new one written over it later would
    ///   split the subject and orphan its records.
    static func loadOrCreate(
        from store: any ConsentStore,
        key: String = StorageKey.subject
    ) throws -> SubjectIdentityRead {
        let raw = try store.checkedData(for: key)
        guard let raw, let stored = try? InthJSON.decode(StoredSubject.self, from: raw) else {
            return SubjectIdentityRead(
                identity: mint(into: store, key: key), unusable: nil,
                replacementReason: raw == nil ? "missing" : "corrupt"
            )
        }
        guard SubjectIdentity.isValid(stored.id) else {
            return SubjectIdentityRead(
                identity: mint(into: store, key: key),
                unusable: UnusableSubjectId(
                    id: stored.id,
                    legacyShape: SubjectIdentity.isLegacyUUIDv4(stored.id)
                )
            )
        }
        return SubjectIdentityRead(
            identity: SubjectIdentity(unchecked: stored.id), unusable: nil,
            previousIds: stored.previousIds ?? []
        )
    }

    /// Mint and persist the id a launch with no usable identity answers with.
    private static func mint(
        into store: any ConsentStore,
        key: String
    ) -> SubjectIdentity {
        let identity = SubjectIdentity.generate()
        store.encode(StoredSubject(id: identity.id), for: key)
        return identity
    }

    /// Replace the stored id with the canonical one a `/v1` response named.
    ///
    /// Only a UUIDv7 is adopted: `packages/native-protocol/CONTRACT.md`, "Adopting the
    /// canonical id", ignores any other value. The replaced id is kept beside the new one,
    /// because queued bodies stay frozen with it and the backend maps it to the same
    /// subject. Returns `nil` when there is nothing to change or the write did not land,
    /// so the caller keeps the identity it has.
    static func adoptCanonical(
        _ canonical: String,
        replacing current: SubjectIdentity,
        previousIds: [String],
        in store: any ConsentStore,
        key: String = StorageKey.subject
    ) -> (identity: SubjectIdentity, previousIds: [String])? {
        guard SubjectId.isUUIDv7(canonical), canonical != current.id else { return nil }
        let next = SubjectIdentity(unchecked: canonical)
        var kept = previousIds.filter { $0 != current.id && $0 != canonical }
        kept.append(current.id)
        // A subject changes id once in practice, from a c15t id to its UUID. The bound
        // only keeps a misbehaving backend from growing the slot.
        kept = Array(kept.suffix(Self.maxPreviousIds))
        guard store.encode(StoredSubject(id: next.id, previousIds: kept), for: key) else { return nil }
        return (next, kept)
    }

    static let maxPreviousIds = 4

    /// Wire form carried on the snapshot.
    func snapshot(externalId: String?) -> SubjectSnapshot {
        SubjectSnapshot(id: id, externalId: externalId)
    }

    /// Whether `candidate` is an identity this build can use: a UUIDv7 or a c15t `sub_`
    /// id, and nothing else.
    ///
    /// This is the adoption rule. The prerelease UUIDv4 shape is deliberately absent:
    /// recognising it is ``isLegacyUUIDv4(_:)``, and recognising it never means
    /// adopting it.
    static func isValid(_ candidate: String) -> Bool {
        SubjectId.isValid(candidate)
    }

    /// Whether `candidate` is the UUIDv4 shape an early prerelease of this type minted,
    /// which is a diagnosis and not an adoption.
    ///
    /// IDFV and ADID are also UUIDs, but they are uppercase and this matches lowercase
    /// only, which is the form this type was the only writer of. Nothing may use this to
    /// decide whether to trust a stored id: ``isValid(_:)`` is the only gate.
    static func isLegacyUUIDv4(_ candidate: String) -> Bool {
        let lowered = Array(candidate)
        let expectedHyphens = [8, 13, 18, 23]
        guard lowered.count == 36 else { return false }
        for index in lowered.indices {
            if expectedHyphens.contains(index) {
                if lowered[index] != "-" { return false }
            } else if !lowered[index].isHexDigit || lowered[index].isUppercase {
                return false
            }
        }
        guard lowered[14] == "4" else { return false }
        return "89ab".contains(lowered[19])
    }

    private struct StoredSubject: Codable {
        let id: String
        var previousIds: [String]? = nil
    }
}
