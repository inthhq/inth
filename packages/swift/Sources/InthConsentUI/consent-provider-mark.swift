#if canImport(SwiftUI) && canImport(UIKit)
import SwiftUI

/// The bundled Inth mark, from the branding tag paths in
/// `packages/sdk/browser/src/ui/branding.ts`. The mobile SDKs draw no other provider's mark.
/// Compiled geometry keeps both SwiftPM and CocoaPods independent of resource bundles.
struct ConsentProviderMark: Shape {
    let branding: ConsentTheme.Branding

    func path(in rect: CGRect) -> Path {
        let size = CGSize(width: 88, height: 90)
        let scale = min(rect.width / size.width, rect.height / size.height)
        return Self.inth.applying(CGAffineTransform(a: scale, b: 0, c: 0, d: scale,
            tx: rect.midX - size.width * scale / 2, ty: rect.midY - size.height * scale / 2))
    }

    /// The square mark, 88 by 90. Built once; every `path(in:)` only scales it.
    private static let inth: Path = {
        var path = Path()
        path.move(to: CGPoint(x: 40.9164, y: 0))
        path.addLine(to: CGPoint(x: 40.9164, y: 8.26444))
        path.addLine(to: CGPoint(x: 27.6933, y: 8.26444))
        path.addLine(to: CGPoint(x: 27.6933, y: 26.7966))
        path.addLine(to: CGPoint(x: 40.9164, y: 26.7966))
        path.addLine(to: CGPoint(x: 40.9164, y: 35.0608))
        path.addLine(to: CGPoint(x: 6.15594, y: 35.0608))
        path.addLine(to: CGPoint(x: 6.15594, y: 26.7966))
        path.addLine(to: CGPoint(x: 19.3788, y: 26.7966))
        path.addLine(to: CGPoint(x: 19.3788, y: 8.26444))
        path.addLine(to: CGPoint(x: 6.15594, y: 8.26444))
        path.addLine(to: CGPoint(x: 6.15594, y: 0))
        path.addLine(to: CGPoint(x: 40.9164, y: 0))
        path.closeSubpath()
        path.move(to: CGPoint(x: 72.1149, y: 20.1264))
        path.addLine(to: CGPoint(x: 72.1149, y: 0))
        path.addLine(to: CGPoint(x: 80.0343, y: 0))
        path.addLine(to: CGPoint(x: 80.0343, y: 35.0608))
        path.addLine(to: CGPoint(x: 74.2747, y: 35.0608))
        path.addLine(to: CGPoint(x: 54.9798, y: 14.8193))
        path.addLine(to: CGPoint(x: 54.9798, y: 35.0608))
        path.addLine(to: CGPoint(x: 47.0604, y: 35.0608))
        path.addLine(to: CGPoint(x: 47.0604, y: 0))
        path.addLine(to: CGPoint(x: 52.964, y: 0))
        path.addLine(to: CGPoint(x: 72.1149, y: 20.1264))
        path.closeSubpath()
        path.move(to: CGPoint(x: 71.36, y: 41.6))
        path.addLine(to: CGPoint(x: 88, y: 41.6))
        path.addLine(to: CGPoint(x: 88, y: 89.6))
        path.addLine(to: CGPoint(x: 0, y: 89.6))
        path.addLine(to: CGPoint(x: 0, y: 41.6))
        path.addLine(to: CGPoint(x: 61.12, y: 41.6))
        path.addLine(to: CGPoint(x: 61.12, y: 31.04))
        path.addLine(to: CGPoint(x: 71.36, y: 41.6))
        path.closeSubpath()
        path.move(to: CGPoint(x: 6.15594, y: 48.0891))
        path.addLine(to: CGPoint(x: 6.15594, y: 56.4034))
        path.addLine(to: CGPoint(x: 19.1784, y: 56.4034))
        path.addLine(to: CGPoint(x: 19.1784, y: 83.2))
        path.addLine(to: CGPoint(x: 27.4428, y: 83.2))
        path.addLine(to: CGPoint(x: 27.4428, y: 56.4034))
        path.addLine(to: CGPoint(x: 40.5656, y: 56.4034))
        path.addLine(to: CGPoint(x: 40.5656, y: 48.0891))
        path.addLine(to: CGPoint(x: 6.15594, y: 48.0891))
        path.closeSubpath()
        path.move(to: CGPoint(x: 47.0603, y: 48.1391))
        path.addLine(to: CGPoint(x: 47.0603, y: 83.2))
        path.addLine(to: CGPoint(x: 55.3247, y: 83.2))
        path.addLine(to: CGPoint(x: 55.3247, y: 70.2441))
        path.addLine(to: CGPoint(x: 71.7531, y: 70.2441))
        path.addLine(to: CGPoint(x: 71.7531, y: 83.2))
        path.addLine(to: CGPoint(x: 80.0675, y: 83.2))
        path.addLine(to: CGPoint(x: 80.0675, y: 48.1391))
        path.addLine(to: CGPoint(x: 71.7531, y: 48.1391))
        path.addLine(to: CGPoint(x: 71.7531, y: 61.9797))
        path.addLine(to: CGPoint(x: 55.3247, y: 61.9797))
        path.addLine(to: CGPoint(x: 55.3247, y: 48.1391))
        path.addLine(to: CGPoint(x: 47.0603, y: 48.1391))
        path.closeSubpath()
        return path
    }()
}
#endif
