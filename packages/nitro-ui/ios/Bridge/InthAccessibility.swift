import Foundation
#if canImport(UIKit)
import UIKit
#endif

/// Speaks for the NitroUI stock components, whose views carry no accessibility properties of
/// their own: a banner that opens over the app, or a full-screen dialog that replaces it.
public enum InthAccessibility {
    public enum Kind: Equatable, Sendable {
        /// A surface opened over the app. VoiceOver speaks the message where it is.
        case announcement
        /// A surface replaced what was on screen. VoiceOver speaks the message and moves to it.
        case screenChange
    }

    /// Hand `message` to VoiceOver.
    ///
    /// - Returns: Whether anything was posted; an empty message posts nothing.
    @discardableResult
    public static func announce(
        _ message: String,
        kind: Kind,
        post: @Sendable (Kind, String) -> Void = platformPost
    ) -> Bool {
        guard !message.isEmpty else { return false }
        post(kind, message)
        return true
    }

    /// UIKit wants accessibility notifications on the main thread; Hermes may call from another.
    public static let platformPost: @Sendable (Kind, String) -> Void = { kind, message in
        #if canImport(UIKit)
        DispatchQueue.main.async {
            UIAccessibility.post(
                notification: kind == .announcement ? .announcement : .screenChanged,
                argument: message
            )
        }
        #endif
    }
}
