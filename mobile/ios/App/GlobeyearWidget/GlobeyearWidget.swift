// The home screen widget: today's All eras daily and the streak, small and medium. What it says is worked out in
// Face.swift; a tap opens the app on the All eras daily (WidgetRecordPlugin.swift).
import SwiftUI
import WidgetKit

@main
struct GlobeyearWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "daily", provider: Provider()) { entry in
            WidgetView(face: entry.face)
                .widgetURL(URL(string: "globeyear://daily"))
        }
        .configurationDisplayName("Today's maps")
        .description("How far you are with today's five maps, and your streak.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct Entry: TimelineEntry {
    let date: Date
    let face: Face
}

struct Provider: TimelineProvider {
    private func entries() -> [Entry] {
        let record = Record.read(UserDefaults(suiteName: Shared.group)?.string(forKey: Shared.key))
        // the app's dates are the Gregorian calendar's whatever calendar the phone shows
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        return faces(for: record, from: Date(), calendar: calendar).map { Entry(date: $0.date, face: $0.face) }
    }

    func placeholder(in context: Context) -> Entry {
        Entry(date: Date(), face: .ready(.kept(12)))
    }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        // the widget gallery shows what it looks like in use
        completion(context.isPreview ? Entry(date: Date(), face: .partWay(played: 3, .kept(12))) : entries()[0])
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        // the app asks for a new one whenever its record changes
        completion(Timeline(entries: entries(), policy: .atEnd))
    }
}

/// The site's colours (site/src/app/globals.css), light and dark.
private struct Colours {
    let paper, ink, soft, accent, line: Color

    init(_ scheme: ColorScheme) {
        let dark = scheme == .dark
        paper = Color(hex: dark ? 0x1a1b1f : 0xece7dc)
        ink = Color(hex: dark ? 0xece4d4 : 0x2f3540)
        soft = Color(hex: dark ? 0xb3a897 : 0x5f5246)
        accent = Color(hex: dark ? 0xd0875c : 0x8a4b2f)
        // lighter than the site's in the dark, where iOS lightens the ground under it
        line = Color(hex: dark ? 0x5c574e : 0xd7c9aa)
    }
}

private extension Color {
    init(hex: Int) {
        self.init(red: Double(hex >> 16 & 0xff) / 255, green: Double(hex >> 8 & 0xff) / 255, blue: Double(hex & 0xff) / 255)
    }
}

private extension Face {
    /// The line that counts, and the one under it.
    var words: (main: String, under: String) {
        switch self {
        case .first: return ("Five maps", "Play today’s daily")
        case .ready: return ("\(dayMaps) maps", "are ready")
        case let .partWay(played, _): return ("\(played) of \(dayMaps)", "played")
        case let .finished(total, _): return ("\(total) / \(dayMaps * 100)", "Done")
        case let .finishYesterday(played, _): return ("\(played) of \(dayMaps)", "Finish yesterday")
        }
    }

    /// The maps to show as played, or nil to show none.
    var played: Int {
        switch self {
        case .first, .ready: return 0
        case let .partWay(played, _), let .finishYesterday(played, _): return played
        case .finished: return dayMaps
        }
    }

    var streakLine: String? {
        switch self {
        case .first: return nil
        case let .ready(streak), let .partWay(_, streak), let .finished(_, streak), let .finishYesterday(_, streak):
            switch streak {
            case let .kept(days): return "Streak \(days)"
            case .lapsed: return "Start a new streak"
            case .never: return "Start a streak"
            case .unknown: return nil
            }
        }
    }
}

struct WidgetView: View {
    let face: Face
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let colours = Colours(scheme)
        Group {
            if family == .systemMedium {
                HStack(spacing: 20) {
                    words(colours)
                    GlobeDrawing()
                        .stroke(colours.accent, lineWidth: 1.5)
                        .aspectRatio(1, contentMode: .fit)
                        .widgetAccentable()
                        .accessibilityHidden(true)
                }
            } else {
                words(colours)
            }
        }
        .ground(colours.paper)
    }

    private func words(_ colours: Colours) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("Globeyear")
                .font(.custom("Georgia-Bold", fixedSize: 15))
                .foregroundColor(colours.ink)
            Spacer(minLength: 4)
            Text(face.words.main)
                .font(.custom("Georgia-Bold", fixedSize: 27))
                .foregroundColor(colours.ink)
                .minimumScaleFactor(0.7)
            Text(face.words.under)
                .font(.system(size: 14))
                .foregroundColor(colours.soft)
            HStack(spacing: 4) {
                ForEach(0..<dayMaps, id: \.self) { map in
                    Capsule()
                        .fill(map < face.played ? colours.accent : colours.line)
                        .widgetAccentable(map < face.played)
                        .opacity(map < face.played ? 1 : 0.8)
                }
            }
            .frame(height: 6)
            .padding(.vertical, 8)
            .accessibilityHidden(true)
            // its place is kept, so the lines above stand still when it comes and goes
            Text(face.streakLine ?? " ")
                .font(.system(size: 13, weight: .semibold))
                .foregroundColor(colours.ink)
                .minimumScaleFactor(0.8)
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// A plain globe: its edge, the equator with a line each side, and meridians seen from the front.
private struct GlobeDrawing: Shape {
    func path(in rect: CGRect) -> Path {
        let radius = min(rect.width, rect.height) / 2 - 1
        let centre = CGPoint(x: rect.midX, y: rect.midY)
        var path = Path()
        for share in [1, 0.64, 0.22] {
            path.addEllipse(in: CGRect(x: centre.x - radius * share, y: centre.y - radius, width: radius * share * 2, height: radius * 2))
        }
        for height in [-0.5, 0, 0.5] {
            let half = radius * (1 - height * height).squareRoot()
            path.move(to: CGPoint(x: centre.x - half, y: centre.y + radius * height))
            path.addLine(to: CGPoint(x: centre.x + half, y: centre.y + radius * height))
        }
        return path
    }
}

private extension View {
    /// The widget's ground: from iOS 17 the system's to place, which also takes it away where it wants none.
    @ViewBuilder func ground(_ colour: Color) -> some View {
        if #available(iOS 17, *) {
            containerBackground(colour, for: .widget)
        } else {
            padding().frame(maxWidth: .infinity, maxHeight: .infinity).background(colour)
        }
    }
}
