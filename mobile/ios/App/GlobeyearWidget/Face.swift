// What the widget shows, worked out from the app's last record and the date alone. No drawing here, so the tests
// (WidgetTests/FaceTests.swift) need no widget.
import Foundation

/// How many maps a day has.
let dayMaps = 5

/// The All eras daily as the app last saw it (mobile/src/widget.ts writes it). Never a year, a map or a person.
struct Record: Codable, Equatable {
    /// The record's form. Another number is another version of the app's, which this one cannot read.
    let v: Int
    /// The player's local date the day was started on, YYYY-MM-DD.
    let date: String
    /// Maps played, 0 to 5.
    let played: Int
    /// Their scores added up.
    let total: Int
    /// The streak on `date`, or nil when the app could not ask for it.
    let streak: Int?
    /// The last day finished, or nil for a player who never finished one.
    let lastFinished: String?

    /// The record in `text`, or nil when there is none or it does not read.
    static func read(_ text: String?) -> Record? {
        guard let data = text?.data(using: .utf8), let record = try? JSONDecoder().decode(Record.self, from: data),
              record.v == 1, dayNumber(record.date) != nil, (0...dayMaps).contains(record.played) else { return nil }
        return record
    }
}

enum Streak: Equatable {
    case kept(Int)
    /// There was one, and it is over.
    case lapsed
    /// No day finished yet.
    case never
    case unknown
}

enum Face: Equatable {
    /// Before the app was ever opened, or just after a sign-in or out.
    case first
    case ready(Streak)
    case partWay(played: Int, Streak)
    case finished(total: Int, Streak)
    case finishYesterday(played: Int, Streak)
}

/// Days by UTC rules, so a night the clocks change is a day like any other.
private let utc: Calendar = {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(secondsFromGMT: 0)!
    return calendar
}()

private let dateText: DateFormatter = {
    let format = DateFormatter()
    format.locale = Locale(identifier: "en_US_POSIX")
    format.calendar = utc
    format.timeZone = utc.timeZone
    format.dateFormat = "yyyy-MM-dd"
    return format
}()

/// Days since 1970 of a YYYY-MM-DD, or nil for anything else.
private func dayNumber(_ date: String) -> Int? {
    dateText.date(from: date).map { Int($0.timeIntervalSince1970 / 86_400) }
}

/// The streak as it stands on the day numbered `day`: it holds while the last day finished is that one or the one before.
private func streak(of record: Record, on day: Int) -> Streak {
    guard let count = record.streak else { return .unknown }
    guard let last = record.lastFinished.flatMap(dayNumber) else { return .never }
    return count > 0 && day - last <= 1 ? .kept(count) : .lapsed
}

/// The face on the date `today`. `yesterdayOpen` is whether the server still takes guesses for the day before.
func face(for record: Record?, today: String, yesterdayOpen: Bool = true) -> Face {
    guard let record, let day = dayNumber(record.date), let now = dayNumber(today) else { return .first }
    let partPlayed = record.played > 0 && record.played < dayMaps
    if now == day + 1, partPlayed, yesterdayOpen {
        // finishing it still saves the streak, so it is the streak of that day that counts
        return .finishYesterday(played: record.played, streak(of: record, on: day))
    }
    let streak = streak(of: record, on: now)
    if now != day || record.played == 0 { return .ready(streak) }
    return partPlayed ? .partWay(played: record.played, streak) : .finished(total: record.total, streak)
}

/// The faces from `now` on, each with the moment it starts: the record's own, then at the player's next two midnights,
/// after which nothing changes by itself, and when the server stops taking the record's day. It takes a date at most
/// one day from its own UTC date (acceptsLocalDate in site/src/game/dates.ts), so until midnight UTC two days on.
func faces(for record: Record?, from now: Date, calendar: Calendar) -> [(date: Date, face: Face)] {
    let closes = record.flatMap { dayNumber($0.date) }.map { Date(timeIntervalSince1970: Double($0 + 2) * 86_400) }
    let midnights = [1, 2].compactMap { calendar.date(byAdding: .day, value: $0, to: calendar.startOfDay(for: now)) }
    let moments = [now] + (midnights + [closes].compactMap { $0 }).filter { $0 > now && $0 <= midnights.last! }.sorted()
    return moments.map { moment in
        let parts = calendar.dateComponents([.year, .month, .day], from: moment)
        let today = String(format: "%04d-%02d-%02d", parts.year!, parts.month!, parts.day!)
        return (moment, face(for: record, today: today, yesterdayOpen: closes.map { moment < $0 } ?? true))
    }
}
