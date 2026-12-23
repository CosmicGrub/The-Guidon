import GuidonCore
import SwiftUI

/// Field Manual paper by day, the icon's amber on near-black by night: the two
/// palettes GUIDON already uses, following the phone's own appearance.
enum Theme {
    static let background = dynamic(0xE8DFC9, 0x0A0E12)
    static let panel = dynamic(0xF4EEDA, 0x151C23)
    static let line = dynamic(0xC2B28B, 0x2A3742)
    static let onAccent = dynamic(0xFFFFFF, 0x0A0E12)
    static let good = dynamic(0x3F6B2A, 0x83C373)
    static let caution = dynamic(0x8A5A00, 0xE0A94A)
    static let bad = dynamic(0x8C2F2F, 0xF08A7A)
    static let secondary = dynamic(0x5A503F, 0xA3B1BD)

    private static func dynamic(_ light: UInt32, _ dark: UInt32) -> Color {
        Color(UIColor { UIColor(hex: $0.userInterfaceStyle == .dark ? dark : light) })
    }
}

/// Light or dark by choice, or whatever the phone is doing.
enum Appearance: String, CaseIterable {
    case system, light, dark

    static let key = "appearance"

    var title: String {
        switch self {
        case .system: "Match phone"
        case .light: "Light"
        case .dark: "Dark"
        }
    }
    var colorScheme: ColorScheme? {
        switch self {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }
}

private extension UIColor {
    convenience init(hex: UInt32) {
        self.init(red: CGFloat(hex >> 16 & 0xFF) / 255, green: CGFloat(hex >> 8 & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }
}

extension Grade {
    var color: Color {
        switch self {
        case .needsHelp: Theme.bad
        case .somewhat: Theme.caution
        case .knowIt, .downCold: Theme.good
        }
    }
    var symbol: String {
        switch self {
        case .needsHelp: "arrow.counterclockwise"
        case .somewhat: "circle.lefthalf.filled"
        case .knowIt: "checkmark"
        case .downCold: "checkmark.seal.fill"
        }
    }
}

struct Panel<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        content
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(18)
            .background(Theme.panel, in: .rect(cornerRadius: 20))
            .overlay { RoundedRectangle(cornerRadius: 20).strokeBorder(Theme.line.opacity(0.6)) }
    }
}

/// The app's one primary button: full width, comfortably tappable with a thumb.
struct PrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .frame(maxWidth: .infinity, minHeight: 52)
            .foregroundStyle(Theme.onAccent)
            .background(.tint, in: .capsule)
            .opacity(!isEnabled ? 0.4 : configuration.isPressed ? 0.75 : 1)
            .contentShape(.capsule)
    }
}

struct SourceList: View {
    let sources: [Source]

    var body: some View {
        if !sources.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                Text("Source").font(.caption.bold()).foregroundStyle(Theme.secondary)
                ForEach(sources, id: \.self) { source in
                    Text(source.citation).font(.footnote).foregroundStyle(Theme.secondary)
                }
            }
            .textSelection(.enabled)
            .accessibilityElement(children: .combine)
        }
    }
}

struct BulletList: View {
    let items: [String]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Circle().fill(.tint).frame(width: 5, height: 5).alignmentGuide(.firstTextBaseline) { $0[.bottom] + 3 }.accessibilityHidden(true)
                    Text(item)
                }
            }
        }
    }
}

extension View {
    func paperBackground() -> some View {
        scrollContentBackground(.hidden).background(Theme.background.ignoresSafeArea())
    }
}
