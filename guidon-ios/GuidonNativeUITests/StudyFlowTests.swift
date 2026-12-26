import XCTest

/// Drives the real app the way a Soldier would, keeping a screenshot of each screen.
@MainActor
final class StudyFlowTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() async throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-resetForUITests"]
        app.launch()
    }

    private func shoot(_ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    private func tap(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 15), "\(element) never appeared", file: file, line: line)
        element.tap()
    }

    func testStudyASetAndKeepItAfterRelaunch() {
        XCTAssertTrue(app.buttons["startStudy"].waitForExistence(timeout: 15))
        shoot("01-today-first-run")
        app.buttons["startStudy"].tap()
        XCTAssertTrue(app.buttons["showAnswer"].waitForExistence(timeout: 10))
        shoot("02-card-question")
        app.buttons["showAnswer"].tap()
        XCTAssertTrue(app.buttons["grade-0"].waitForExistence(timeout: 5))
        sleep(1) // let the flip finish so the screenshot shows the answer
        shoot("03-card-answer")
        app.buttons["grade-0"].tap()

        for _ in 0..<30 {
            if app.staticTexts["setComplete"].exists { break }
            guard app.buttons["showAnswer"].waitForExistence(timeout: 5) else { break }
            app.buttons["showAnswer"].tap()
            tap(app.buttons["grade-2"])
        }
        XCTAssertTrue(app.staticTexts["setComplete"].waitForExistence(timeout: 5))
        shoot("04-set-complete")
        app.buttons["drillDone"].tap()
        XCTAssertTrue(app.staticTexts["1-day streak"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["13 answered today"].exists)
        shoot("05-today-after-study")

        XCUIDevice.shared.press(.home)
        sleep(1)
        app.terminate()
        app.launchArguments = []
        app.launch()
        XCTAssertTrue(app.staticTexts["13 answered today"].waitForExistence(timeout: 15), "progress was lost on relaunch")
    }

    func testSwipeGradesACard() {
        tap(app.buttons["startStudy"])
        tap(app.buttons["showAnswer"])
        XCTAssertTrue(app.buttons["grade-2"].waitForExistence(timeout: 5))
        sleep(1)
        let window = app.windows.firstMatch
        window.coordinate(withNormalizedOffset: .init(dx: 0.25, dy: 0.5))
            .press(forDuration: 0.05, thenDragTo: window.coordinate(withNormalizedOffset: .init(dx: 0.9, dy: 0.5)))
        XCTAssertTrue(app.staticTexts["1 of 12 known this session"].waitForExistence(timeout: 5))
    }

    func testPlayAScenarioToTheReview() {
        tap(app.tabBars.buttons["Scenarios"])
        let first = app.buttons.containing(.staticText, identifier: "The Chronically Late Soldier").firstMatch
        XCTAssertTrue(first.waitForExistence(timeout: 15))
        shoot("06-scenarios")
        first.tap()
        XCTAssertTrue(app.buttons["choice-0"].waitForExistence(timeout: 5))
        shoot("07-scenario-choice")
        for step in 0..<40 {
            if app.buttons["scenarioDone"].exists { break }
            if app.buttons["scenarioContinue"].exists { app.buttons["scenarioContinue"].tap() } else {
                tap(app.buttons["choice-0"])
                if step == 0 { sleep(1); shoot("08-scenario-feedback") }
            }
        }
        XCTAssertTrue(app.buttons["scenarioDone"].waitForExistence(timeout: 5))
        sleep(1)
        shoot("09-scenario-review")
    }

    func testBoardReferenceAndSettings() {
        tap(app.tabBars.buttons["Board"])
        XCTAssertTrue(app.buttons["startDrill"].waitForExistence(timeout: 15))
        shoot("10-board")
        app.tabBars.buttons["Reference"].tap()
        XCTAssertTrue(app.staticTexts["Doctrine"].waitForExistence(timeout: 5))
        shoot("11-reference")
        let field = app.searchFields.firstMatch
        tap(field)
        field.typeText("warrior ethos")
        XCTAssertTrue(app.staticTexts["The Warrior Ethos"].waitForExistence(timeout: 10))
        shoot("12-search")
        app.staticTexts["The Warrior Ethos"].firstMatch.tap()
        sleep(1)
        shoot("13-doctrine")
        app.tabBars.buttons["Today"].tap()
        tap(app.buttons["Settings"])
        XCTAssertTrue(app.switches["Lock with Face ID"].waitForExistence(timeout: 5))
        shoot("14-settings")
    }

    func testDarkAndLargestTextStillWork() {
        app.terminate()
        app.launchArguments = ["-resetForUITests", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXL", "-appearance", "dark"]
        app.launch()
        XCTAssertTrue(app.buttons["startStudy"].waitForExistence(timeout: 15))
        shoot("15-today-dark-large-text")
        tap(app.buttons["startStudy"])
        tap(app.buttons["showAnswer"])
        XCTAssertTrue(app.buttons["grade-3"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["grade-3"].isHittable)
        sleep(1)
        shoot("16-card-dark-large-text")
    }

    func testDarkScreens() {
        app.terminate()
        app.launchArguments = ["-resetForUITests", "-appearance", "dark"]
        app.launch()
        XCTAssertTrue(app.buttons["startStudy"].waitForExistence(timeout: 15))
        shoot("17-today-dark")
        app.tabBars.buttons["Board"].tap()
        XCTAssertTrue(app.buttons["startDrill"].waitForExistence(timeout: 15))
        shoot("18-board-dark")
        app.tabBars.buttons["Scenarios"].tap()
        tap(app.staticTexts["The Chronically Late Soldier"].firstMatch)
        tap(app.buttons["choice-2"])
        XCTAssertTrue(app.buttons["scenarioContinue"].waitForExistence(timeout: 5))
        sleep(1)
        shoot("19-scenario-dark")
        app.buttons["Close"].firstMatch.tap()
        tap(app.buttons["Leave"].firstMatch)
        app.tabBars.buttons["Today"].tap()
        tap(app.buttons["Settings"])
        XCTAssertTrue(app.switches["Lock with Face ID"].waitForExistence(timeout: 5))
        shoot("20-settings-dark")
    }
}
