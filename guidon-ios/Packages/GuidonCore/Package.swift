// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "GuidonCore",
    platforms: [.iOS(.v18), .macOS(.v14)],
    products: [.library(name: "GuidonCore", targets: ["GuidonCore"])],
    targets: [
        .target(name: "GuidonCore"),
        .testTarget(name: "GuidonCoreTests", dependencies: ["GuidonCore"], resources: [.copy("Fixtures")]),
    ]
)
