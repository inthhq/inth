import Foundation

/// A failure to establish a subject id.
public enum SubjectIdentityError: Error, Equatable, Sendable {
    /// The value is in no format this type writes, so the producer will not accept it
    /// and this build cannot use it as an identity.
    case malformed(String)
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

    /// Wire form carried on the snapshot.
    func snapshot(externalId: String?) -> SubjectSnapshot {
        SubjectSnapshot(id: id, externalId: externalId)
    }

    /// Whether `candidate` is an identity this build can use: a UUIDv7 or a c15t `sub_`
    /// id, and nothing else.
    ///
    /// This is the adoption rule. The prerelease UUIDv4 shape is deliberately absent.
    static func isValid(_ candidate: String) -> Bool {
        SubjectId.isValid(candidate)
    }
}
