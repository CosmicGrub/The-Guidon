import XCTest

/// Shared steps for the tests that open each section, use it once and keep a screenshot.
@MainActor
class SectionCase: XCTestCase {
    fileprivate var app: XCUIApplication!

    override func setUp() async throws {
        continueAfterFailure = false
        app = XCUIApplication()
        launch()
    }

    /// A picture of whatever was on screen when a test went wrong.
    override func tearDown() async throws {
        if let run = testRun, run.failureCount > 0 { shoot("99-failed-\(name.filter(\.isLetter))") }
    }

    fileprivate func launch(_ extra: [String] = []) {
        app.launchArguments = ["-resetForUITests"] + extra
        app.launch()
        XCTAssertTrue(app.buttons["startStudy"].waitForExistence(timeout: 20))
    }

    fileprivate func shoot(_ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    fileprivate func tap(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 20), "\(element) never appeared", file: file, line: line)
        scroll(to: element)
        element.tap()
    }

    /// Lists only build the rows near the screen, so look down the list and then back up.
    fileprivate func open(_ title: String, file: StaticString = #filePath, line: UInt = #line) {
        let row = app.staticTexts[title].firstMatch
        _ = row.waitForExistence(timeout: 3)
        scroll(to: row, clearOfBars: true)
        XCTAssertTrue(row.exists, "\(title) was not in the list", file: file, line: line)
        row.tap()
    }

    fileprivate func scroll(to element: XCUIElement, clearOfBars: Bool = false) {
        for step in 0..<12 {
            if element.exists, element.isHittable, !clearOfBars || isClear(element) { return }
            if step < 6 { app.swipeUp() } else { app.swipeDown() }
        }
    }

    /// A row under the title bar or the tab bar can count as hittable, but the bar gets the tap.
    private func isClear(_ element: XCUIElement) -> Bool {
        let y = element.frame.midY
        return y > 120 && y < app.frame.height - 120
    }

    fileprivate func back() { app.navigationBars.buttons.element(boundBy: 0).tap() }
    fileprivate func wait(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 20), "\(element) never appeared", file: file, line: line)
    }
}

/// Quiz, Rapid Fire, Mock Board and Study Rooms.
final class PracticeTests: SectionCase {
    func testQuiz() {
        app.tabBars.buttons["Board"].tap()
        open("Quiz")
        wait(app.buttons["startQuiz"])
        shoot("21-quiz-setup")
        app.buttons["startQuiz"].tap()
        for i in 0..<50 {
            if app.staticTexts["quizScore"].exists { break }
            tap(app.buttons["option-0"])
            wait(app.buttons["quizNext"])
            if i == 0 { shoot("22-quiz-answer") }
            app.buttons["quizNext"].tap()
        }
        wait(app.staticTexts["quizScore"])
        shoot("23-quiz-review")
    }

    func testRapidFire() {
        app.tabBars.buttons["Board"].tap()
        open("Rapid Fire")
        wait(app.buttons["startRapidFire"])
        shoot("24-rapid-setup")
        tap(app.buttons["startRapidFire"])
        tap(app.buttons["rapidGo"])
        tap(app.buttons["rapidReveal"])
        wait(app.buttons["rapidCorrect"])
        shoot("25-rapid-card")
        app.buttons["rapidCorrect"].tap()
        tap(app.buttons["rapidEnd"])
        wait(app.staticTexts["1 right"])
        shoot("26-rapid-recap")
    }

    func testMockBoard() {
        app.tabBars.buttons["Board"].tap()
        open("Mock Board")
        wait(app.buttons["startMockBoard"])
        shoot("27-mock-board-setup")
        tap(app.buttons["startMockBoard"])
        wait(app.buttons["boardContinue"])
        shoot("28-mock-board-reporting")
        app.buttons["boardContinue"].tap()
        for i in 0..<30 {
            if app.buttons["boardContinue"].exists { break }
            tap(app.buttons["boardReveal"])
            wait(app.buttons["board-score-2"])
            if i == 0 { shoot("29-mock-board-answer") }
            app.buttons["board-score-\(i % 3)"].tap()
            _ = app.buttons["boardReveal"].waitForExistence(timeout: 2)
        }
        wait(app.buttons["boardContinue"])
        shoot("30-mock-board-ratings")
        app.buttons["boardContinue"].tap()
        wait(app.staticTexts["boardScore"])
        shoot("31-mock-board-review")
    }

    // MARK: Study Rooms, against the web app's own host (tools/host-test-rooms.mjs)

    private func joinRoom(_ variable: String) throws {
        let link = try XCTUnwrap(ProcessInfo.processInfo.environment[variable], "start tools/host-test-rooms.mjs first")
        app.tabBars.buttons["Board"].tap()
        open("Study Rooms")
        let field = app.descendants(matching: .any)["roomLink"].firstMatch
        tap(field)
        field.typeText(link)
        let name = app.textFields["roomName"]
        tap(name)
        name.typeText("PFC Test")
        shoot(variable == "ROOM_PLAIN" ? "50-room-join" : "55-room-join-secure")
        tap(app.buttons["joinRoom"])
        XCTAssertTrue(app.buttons["roomReady"].waitForExistence(timeout: 40), "never got a seat")
    }

    func testJoinABoardRoom() throws {
        try joinRoom("ROOM_PLAIN")
        shoot("51-room-lobby")
        app.buttons["roomReady"].tap()
        for i in 0..<2 {
            tap(app.buttons["roomAnswered"])
            wait(app.buttons["room-score-2"])
            if i == 0 { shoot("52-room-answer") }
            app.buttons["room-score-2"].tap()
        }
        wait(app.staticTexts["roomRecap"])
        shoot("53-room-recap")
    }

    func testJoinASecureRelayRoom() throws {
        try joinRoom("ROOM_SECURE")
        app.buttons["roomReady"].tap()
        wait(app.buttons["roomStartRound"])
        shoot("56-room-my-turn")
        app.buttons["roomStartRound"].tap()
        tap(app.buttons["rapidGo"])
        tap(app.buttons["rapidReveal"])
        tap(app.buttons["rapidCorrect"])
        tap(app.buttons["rapidEnd"])
        tap(app.buttons["Done"])
        wait(app.staticTexts["roomRecap"])
        shoot("57-room-relay-recap")
        XCTAssertTrue(app.staticTexts["PFC Test (you), 1"].exists || app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'PFC Test' AND label CONTAINS '1'")).firstMatch.exists)
    }

    func testRoomLinkProblemsAreExplained() {
        app.tabBars.buttons["Board"].tap()
        open("Study Rooms")
        let field = app.descendants(matching: .any)["roomLink"].firstMatch
        tap(field)
        field.typeText("alpha bravo 42")
        tap(app.buttons["joinRoom"])
        wait(app.staticTexts["roomProblem"])
        shoot("54-room-problem")
    }
}

/// The calculators, forms, counseling and publications.
final class ToolTests: SectionCase {
    func testCalculators() {
        app.tabBars.buttons["Tools"].tap()
        wait(app.staticTexts["AFT calculator"])
        shoot("32-tools")
        open("AFT calculator")
        wait(app.staticTexts["aftTotal"])
        shoot("33-aft")
        back()
        open("Promotion points")
        wait(app.staticTexts["promotionTotal"])
        shoot("34-promotion")
        back()
        open("PRT drills")
        wait(app.navigationBars["PRT drills"])
        shoot("35-drills")
        back()
        open("Records check")
        wait(app.navigationBars["Records check"])
        shoot("36-records")
        back()
        open("MOS finder")
        wait(app.navigationBars["MOS finder"])
        shoot("37-mos")
    }

    func testFormDraft() {
        app.tabBars.buttons["Tools"].tap()
        open("Forms")
        wait(app.navigationBars["Forms"])
        shoot("38-forms")
        open("DA Form 638")
        wait(app.buttons["startDraft"])
        shoot("39-form-guide")
        app.buttons["startDraft"].tap()
        let name = app.textFields["Name this draft"]
        tap(name)
        name.typeText("Test draft")
        shoot("40-form-editor")
    }

    func testCounseling() {
        app.tabBars.buttons["Tools"].tap()
        open("Counseling")
        wait(app.navigationBars["Counseling"])
        shoot("41-counseling")
        open("Fitness")
        wait(app.textFields["Last name"])
        shoot("42-counseling-builder")
    }

    func testLibrary() {
        app.tabBars.buttons["Reference"].tap()
        open("Army publications")
        wait(app.navigationBars["Army publications"])
        shoot("43-library")
        open("ADP 6-0")
        let field = app.searchFields.firstMatch
        wait(field)
        sleep(2)
        shoot("44-library-page")
        field.tap()
        wait(app.keyboards.firstMatch)
        field.typeText("leader")
        sleep(2)
        shoot("45-library-search")
    }

    func testDarkAndLargeText() {
        app.terminate()
        launch(["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXL", "-appearance", "dark"])
        app.tabBars.buttons["Tools"].tap()
        sleep(1)
        shoot("46-tools-dark-large-text")
        open("AFT calculator")
        wait(app.staticTexts["aftTotal"])
        shoot("47-aft-dark-large-text")
        app.tabBars.buttons["Board"].tap()
        open("Quiz")
        tap(app.buttons["startQuiz"])
        tap(app.buttons["option-0"])
        wait(app.buttons["quizNext"])
        XCTAssertTrue(app.buttons["quizNext"].isHittable)
        shoot("48-quiz-dark-large-text")
    }
}
