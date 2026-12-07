@_spi(InthInternal) import InthCore
import Foundation

/// A local sample policy, so the demo runs with no backend. Records stay queued: this transport
/// never claims remote delivery. Transports are internal API; an app sets its project URL instead.
struct DemoTransport: SessionTransport {
    struct Offline: Error {}
    var unavailable = false

    func fetchInit(_ query: SessionInitQuery) async throws -> SessionInitOutput {
        if unavailable { throw Offline() }
        // The policy is served now, so its choice validity runs from this launch.
        var body = try decodeObject(Self.policy)
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        body["serverTime"] = iso.string(from: Date())
        return try JSONDecoder().decode(SessionInitOutput.self, from: JSONSerialization.data(withJSONObject: body))
    }

    func fetchState(_ request: SessionStateRequest) async throws -> SessionWireState { throw Offline() }
    func sendCommands(_ batch: SessionCommandBatch) async throws -> SessionCommandsResponse { throw Offline() }

    private func decodeObject(_ text: String) throws -> [String: Any] {
        guard let object = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { throw Offline() }
        return object
    }

    /// A schema-3 `/v1/consent/init` answer: strictly necessary storage, and one measurement
    /// service that needs consent.
    private static let policy = """
    {
     "ageBounds": [],
     "artifact": {
      "config": "config:swiftui-demo",
      "digest": "artifact:2a26c5f30270aaf8fbcad86ecd17b29f5966ffd88e987ab96699a2d19ccf460e",
      "engine": "0.0.0+e1",
      "registration": null,
      "release": "release:swiftui-demo"
     },
     "envelopeInputs": {
      "adapters": [],
      "agentOptOutRequiresSignedPermission": false,
      "legalLinks": {},
      "services": [
       {
        "id": "stats",
        "operations": [
         "stats"
        ],
        "purpose": "analytics",
        "vendor": {
         "id": "demo-analytics",
         "name": "Demo analytics"
        }
       }
      ]
     },
     "policy": {
      "adapters": [],
      "constraints": [
       {
        "activity": "device-access",
        "grantBy": "person",
        "operation": "purpose:analytics",
        "pack": "xt",
        "purpose": "analytics",
        "requirement": "consent",
        "separate": false,
        "sources": [
         "law"
        ]
       },
       {
        "activity": "device-access",
        "grantBy": "person",
        "operation": "purpose:necessary",
        "pack": "xt",
        "purpose": "necessary",
        "requirement": "exempt",
        "separate": false,
        "sources": [
         "law"
        ]
       },
       {
        "activity": "device-access",
        "grantBy": "person",
        "operation": "stats",
        "pack": "xt",
        "purpose": "analytics",
        "requirement": "consent",
        "separate": false,
        "sources": [
         "law"
        ]
       }
      ],
      "coverage": {
       "entry": {
        "from": "2026-01-01T00:00:00Z"
       },
       "status": "active",
       "territory": "XT"
      },
      "settings": {
       "rejectOnFirstLayer": true
      },
      "hash": "policy:183498192cbcc419ecd9bbcc62a322100bdd5c00ce553e539e919e7cd21a9de0",
      "notices": [],
      "operations": [
       {
        "alsoServes": [],
        "id": "purpose:analytics",
        "purpose": "analytics",
        "requires": [],
        "service": null,
        "synthetic": true,
        "vendor": null
       },
       {
        "alsoServes": [],
        "id": "purpose:necessary",
        "purpose": "necessary",
        "requires": [],
        "service": null,
        "synthetic": true,
        "vendor": null
       },
       {
        "alsoServes": [],
        "id": "stats",
        "purpose": "analytics",
        "requires": [],
        "service": "stats",
        "synthetic": false,
        "vendor": "demo-analytics"
       }
      ],
      "presentation": {
       "block": false,
       "close": false,
       "container": {
        "position": "start",
        "type": "card"
       },
       "edgeStyle": "inset",
       "preselected": []
      },
      "rights": [],
      "signals": []
     },
     "resolution": {
      "age": {
       "input": "unknown",
       "source": "none"
      },
      "at": "2026-06-01T00:00:00.000Z",
      "packs": [],
      "place": {
       "source": "cdn",
       "territory": "XT"
      },
      "registration": "none"
     },
     "schema": 3,
     "serverTime": "2026-06-01T00:00:00.000Z",
     "wording": {
      "default": "en",
      "language": "en",
      "offer": [
       "en"
      ],
      "placeholders": {},
      "slots": [
       [
        "firstLayer.title",
        "Your privacy choices",
        false,
        "en"
       ],
       [
        "firstLayer.body",
        "This site uses cookies to improve your browsing experience, analyze site traffic, and show personalized content.",
        false,
        "en"
       ],
       [
        "noticeAtCollection.title",
        "Notice at Collection",
        true,
        "en"
       ],
       [
        "settingsLink.label",
        "Privacy settings",
        false,
        "en"
       ],
       [
        "control.accept-all",
        "Accept all",
        false,
        "en"
       ],
       [
        "control.reject-all",
        "Reject all",
        false,
        "en"
       ],
       [
        "control.settings-link",
        "Customize",
        false,
        "en"
       ],
       [
        "control.acknowledge",
        "OK",
        false,
        "en"
       ],
       [
        "control.close",
        "Close",
        false,
        "en"
       ],
       [
        "control.save",
        "Save choices",
        false,
        "en"
       ],
       [
        "control.signal-status",
        "Opt-Out Request Honored",
        true,
        "en"
       ],
       [
        "status.exercised",
        "Request honored",
        false,
        "en"
       ],
       [
        "control.opt-back-in",
        "Allow again",
        false,
        "en"
       ],
       [
        "confirm.opt-back-in",
        "Confirm that you want to allow this again.",
        false,
        "en"
       ],
       [
        "confirm.opt-back-in.yes",
        "Confirm",
        false,
        "en"
       ],
       [
        "control.cancel",
        "Keep opted out",
        false,
        "en"
       ],
       [
        "note.needs-guardian",
        "Needs a parent or guardian",
        false,
        "en"
       ],
       [
        "note.stale-view",
        "A choice changed since you opened this. Review and save again.",
        false,
        "en"
       ],
       [
        "note.signal-active",
        "Your browser's Global Privacy Control signal is on, so this stays off.",
        false,
        "en"
       ],
       [
        "note.right-exercised",
        "Off because you opted out.",
        false,
        "en"
       ],
       [
        "note.prohibited",
        "Not available where you are.",
        false,
        "en"
       ],
       [
        "links.label",
        "Privacy links",
        false,
        "en"
       ],
       [
        "link.privacy-policy",
        "Privacy Policy",
        false,
        "en"
       ],
       [
        "link.cookie-policy",
        "Cookie Policy",
        false,
        "en"
       ],
       [
        "link.privacy-choices",
        "Your Privacy Choices",
        false,
        "en"
       ],
       [
        "trigger.label",
        "Open privacy settings",
        false,
        "en"
       ],
       [
        "dialog.title",
        "Privacy settings",
        false,
        "en"
       ],
       [
        "dialog.intro",
        "Customize your privacy settings here. You can choose which types of cookies and tracking technologies you allow.",
        false,
        "en"
       ],
       [
        "dialog.close",
        "Close",
        false,
        "en"
       ],
       [
        "dialog.done",
        "Done",
        false,
        "en"
       ],
       [
        "dialog.saved-cue",
        "Saved",
        false,
        "en"
       ],
       [
        "dialog.heading.rights",
        "Your rights",
        false,
        "en"
       ],
       [
        "dialog.heading.choices",
        "Your choices",
        false,
        "en"
       ],
       [
        "announce.saved",
        "Choices saved.",
        false,
        "en"
       ],
       [
        "announce.rejected",
        "Optional uses turned off.",
        false,
        "en"
       ],
       [
        "announce.expanded",
        "More options shown.",
        false,
        "en"
       ],
       [
        "necessary.title",
        "Strictly Necessary",
        false,
        "en"
       ],
       [
        "necessary.description",
        "These cookies are essential for the website to function properly and cannot be disabled.",
        false,
        "en"
       ],
       [
        "status.always-on",
        "Always on",
        false,
        "en"
       ],
       [
        "right.option.protect",
        "Opt out",
        false,
        "en"
       ],
       [
        "right.option.allow",
        "Allow",
        false,
        "en"
       ],
       [
        "confirm.opt-back-in.description",
        "Confirming ends your opt-out on this browser.",
        false,
        "en"
       ],
       [
        "vendors.view",
        "View {count} vendors",
        false,
        "en"
       ],
       [
        "vendors.view-one",
        "View 1 vendor",
        false,
        "en"
       ],
       [
        "vendors.hide",
        "Hide {count} vendors",
        false,
        "en"
       ],
       [
        "vendors.hide-one",
        "Hide 1 vendor",
        false,
        "en"
       ],
       [
        "vendors.for",
        "for {category}",
        false,
        "en"
       ],
       [
        "vendors.on-count",
        "{count} on",
        false,
        "en"
       ],
       [
        "vendors.table",
        "{category} vendors",
        false,
        "en"
       ],
       [
        "vendors.column.vendor",
        "Vendor",
        false,
        "en"
       ],
       [
        "vendors.column.purpose",
        "Purpose",
        false,
        "en"
       ],
       [
        "vendors.column.policy",
        "Privacy policy",
        false,
        "en"
       ],
       [
        "vendors.column.switch",
        "On",
        false,
        "en"
       ],
       [
        "vendors.policy",
        "{vendor} privacy policy",
        false,
        "en"
       ],
       [
        "vendors.close",
        "Close {category} vendors",
        false,
        "en"
       ],
       [
        "vendors.sheet-intro",
        "Changes apply when you save in Privacy settings.",
        false,
        "en"
       ],
       [
        "dialog.sheet-note",
        "Save your choices in Privacy settings",
        false,
        "en"
       ],
       [
        "control.op:ads@marketing",
        "ads",
        false,
        "en"
       ],
       [
        "control.op:stats@analytics",
        "stats",
        false,
        "en"
       ],
       [
        "control.purpose:experience",
        "Experience",
        false,
        "en"
       ],
       [
        "control.purpose:experience.description",
        "These cookies help us provide a better user experience and test new features.",
        false,
        "en"
       ],
       [
        "control.purpose:functionality",
        "Functionality",
        false,
        "en"
       ],
       [
        "control.purpose:functionality.description",
        "These cookies enable enhanced functionality and personalization of the website.",
        false,
        "en"
       ],
       [
        "control.purpose:marketing",
        "Marketing",
        false,
        "en"
       ],
       [
        "control.purpose:marketing.description",
        "These cookies are used to deliver relevant advertisements and track their effectiveness.",
        false,
        "en"
       ],
       [
        "control.purpose:analytics",
        "Analytics",
        false,
        "en"
       ],
       [
        "control.purpose:analytics.description",
        "These cookies help us understand how visitors interact with the website and improve its performance.",
        false,
        "en"
       ],
       [
        "control.purpose:necessary",
        "Strictly Necessary",
        false,
        "en"
       ],
       [
        "control.purpose:necessary.description",
        "These cookies are essential for the website to function properly and cannot be disabled.",
        false,
        "en"
       ]
      ],
      "templateSet": "template-set:704d23be5a05d967a04bb2266cb5702ca28a51c2f93fadd4ca7b0f4f3b211299"
     }
    }
    """
}
