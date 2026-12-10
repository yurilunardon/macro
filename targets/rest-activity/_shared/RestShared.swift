import ActivityKit
import AppIntents
import Foundation

/// The rest between sets, as ActivityKit knows it. In targets/rest-activity/_shared, so it is built
/// into both the widget, which draws it, and the app, which runs the buttons' intents. The same
/// struct, field for field, is in modules/rest-activity/ios/RestActivityModule.swift, which starts
/// the activity: ActivityKit pairs them by this type's name.
@available(iOS 16.1, *)
struct RestAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    var startedAt: Date
    var endsAt: Date
    var label: String
  }

  var title: String
}

/// What the buttons on the Lock Screen do. The activity changes at once here; the app hears of it
/// through a notification, which modules/rest-activity turns into an event for the rest timer in JS,
/// so the countdown, its alarm and the panel in the app move with it.
enum RestActions {
  static let notification = Notification.Name("FuelRestAction")

  @available(iOS 17.0, *)
  static func adjust(_ seconds: Int) async {
    if let activity = Activity<RestAttributes>.activities.first {
      let state = activity.content.state
      let now = Date()
      let endsAt = state.endsAt.addingTimeInterval(TimeInterval(seconds))
      if endsAt > now {
        // As the app does: the bar keeps the length of the whole rest, unless the rest left is longer.
        let startedAt = endsAt.timeIntervalSince(now) > state.endsAt.timeIntervalSince(state.startedAt) ? now : state.startedAt
        let next = RestAttributes.ContentState(startedAt: startedAt, endsAt: endsAt, label: state.label)
        await activity.update(ActivityContent(state: next, staleDate: endsAt))
      }
    }
    post(["action": "adjust", "seconds": seconds])
  }

  @available(iOS 17.0, *)
  static func skip() async {
    // The rest's alarm too (RestAlarmKit.swift), stopped if it rings, taken away if it waits.
    RestAlarmBridge.handle(["action": "cancel"])
    for activity in Activity<RestAttributes>.activities {
      await activity.end(nil, dismissalPolicy: .immediate)
    }
    post(["action": "skip", "seconds": 0])
  }

  private static func post(_ info: [String: Any]) {
    DispatchQueue.main.async {
      NotificationCenter.default.post(name: notification, object: nil, userInfo: info)
    }
  }
}

/// −15 s or +15 s, from the Lock Screen or the Dynamic Island, without opening the app.
@available(iOS 17.0, *)
struct RestAdjustIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Cambia il recupero"
  static let isDiscoverable: Bool = false

  @Parameter(title: "Secondi")
  var seconds: Int

  init() {}

  init(seconds: Int) {
    self.seconds = seconds
  }

  func perform() async throws -> some IntentResult {
    await RestActions.adjust(seconds)
    return .result()
  }
}

/// "Salta", from the Lock Screen or the Dynamic Island.
@available(iOS 17.0, *)
struct RestSkipIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Salta il recupero"
  static let isDiscoverable: Bool = false

  init() {}

  func perform() async throws -> some IntentResult {
    await RestActions.skip()
    return .result()
  }
}
