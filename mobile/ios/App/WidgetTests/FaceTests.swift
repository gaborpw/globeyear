// Which face the widget shows (GlobeyearWidget/Face.swift), and when it changes by itself.
import XCTest

final class FaceTests: XCTestCase {
    private let today = "2026-12-15"
    private let yesterday = "2026-12-14"

    private func record(_ date: String, played: Int, total: Int = 214, streak: Int? = 12, last: String? = "2026-12-14") -> Record {
        Record(v: 1, date: date, played: played, total: total, streak: streak, lastFinished: last)
    }

    func testBeforeTheAppWasEverOpened() {
        XCTAssertEqual(face(for: nil, today: today), .first)
    }

    func testToday() {
        XCTAssertEqual(face(for: record(today, played: 0), today: today), .ready(.kept(12)))
        XCTAssertEqual(face(for: record(today, played: 3), today: today), .partWay(played: 3, .kept(12)))
        XCTAssertEqual(face(for: record(today, played: 5, total: 372, streak: 13, last: today), today: today), .finished(total: 372, .kept(13)))
    }

    func testAfterMidnight() {
        XCTAssertEqual(face(for: record(yesterday, played: 5, streak: 13, last: yesterday), today: today), .ready(.kept(13)))
        XCTAssertEqual(face(for: record(yesterday, played: 0, last: "2026-12-13"), today: today), .ready(.lapsed))
        XCTAssertEqual(face(for: record("2026-12-13", played: 3, last: "2026-12-12"), today: today), .ready(.lapsed))
    }

    /// Finishing yesterday still saves a streak that ran to the day before it.
    func testYesterdayPartPlayed() {
        let open = record(yesterday, played: 3, last: "2026-12-13")
        XCTAssertEqual(face(for: open, today: today), .finishYesterday(played: 3, .kept(12)))
        XCTAssertEqual(face(for: open, today: today, yesterdayOpen: false), .ready(.lapsed))
    }

    func testStreaks() {
        XCTAssertEqual(face(for: record(today, played: 0, streak: 4, last: today), today: today), .ready(.kept(4)))
        XCTAssertEqual(face(for: record(today, played: 0, streak: 0, last: "2026-12-12"), today: today), .ready(.lapsed))
        XCTAssertEqual(face(for: record(today, played: 0, streak: 0, last: nil), today: today), .ready(.never))
        XCTAssertEqual(face(for: record(today, played: 0, streak: nil, last: nil), today: today), .ready(.unknown))
    }

    func testMonthAndYearEnds() {
        XCTAssertEqual(face(for: record("2026-12-31", played: 2, last: "2026-12-30"), today: "2027-01-01"), .finishYesterday(played: 2, .kept(12)))
        XCTAssertEqual(face(for: record("2028-02-29", played: 5, last: "2028-02-29"), today: "2028-03-01"), .ready(.kept(12)))
    }

    /// Flown west over the date line: the record is of tomorrow.
    func testARecordOfTomorrow() {
        XCTAssertEqual(face(for: record("2026-12-16", played: 3), today: today), .ready(.kept(12)))
    }

    func testReading() {
        func read(_ text: String) -> Record? { Record.read(text) }
        XCTAssertEqual(read(#"{"v":1,"date":"2026-12-15","played":3,"total":214,"streak":12,"lastFinished":"2026-12-14"}"#), record(today, played: 3))
        XCTAssertEqual(read(#"{"v":1,"date":"2026-12-15","played":3,"total":214,"streak":null,"lastFinished":null}"#), record(today, played: 3, streak: nil, last: nil))
        XCTAssertNil(Record.read(nil))
        for bad in ["", "{", "[]", #"{"v":2,"date":"2026-12-15","played":3,"total":214}"#, #"{"v":1,"date":"today","played":3,"total":214}"#, #"{"v":1,"date":"2026-12-15","played":9,"total":214}"#] {
            XCTAssertNil(read(bad), bad)
        }
    }

    private func clock(_ zone: String) -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: zone)!
        return calendar
    }
    private func at(_ text: String) -> Date { ISO8601DateFormatter().date(from: text)! }

    /// In New York the server stops taking yesterday at 7 in the evening: midnight in UTC, a day and a date on.
    func testTheFacesOfTheNextDays() {
        let ny = clock("America/New_York")
        let now = at("2026-12-14T22:00:00-05:00")
        let open = record(yesterday, played: 3, last: "2026-12-13")
        let entries = faces(for: open, from: now, calendar: ny)
        XCTAssertEqual(entries.map(\.date), [now, at("2026-12-15T00:00:00-05:00"), at("2026-12-15T19:00:00-05:00"), at("2026-12-16T00:00:00-05:00")])
        XCTAssertEqual(entries.map(\.face), [.partWay(played: 3, .kept(12)), .finishYesterday(played: 3, .kept(12)), .ready(.lapsed), .ready(.lapsed)])
    }

    func testMidnightOnTheNightsTheClocksChange() {
        let ny = clock("America/New_York")
        let entries = faces(for: nil, from: at("2027-03-13T12:00:00-05:00"), calendar: ny)
        XCTAssertEqual(entries.map(\.date), [at("2027-03-13T12:00:00-05:00"), at("2027-03-14T00:00:00-05:00"), at("2027-03-15T00:00:00-04:00")])
    }
}
