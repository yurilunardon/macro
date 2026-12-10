import Foundation
import SwiftUI
#if canImport(AlarmKit)
import AlarmKit
#endif

/// The end of a rest as a real alarm (iOS 26, AlarmKit), round 34: unlike a notification, which taps
/// the Apple Watch once, an alarm rings on the paired Watch too and goes on until it is stopped.
/// "Vai" stops it and ends the rest (RestSkipIntent, below in RestShared.swift).
///
/// In targets/rest-activity/_shared, so it is built into the app with the intents it needs: the
/// app's module (modules/rest-activity) cannot see this target's types, so it reaches this class by
/// its Objective-C name and a dictionary. With no permission for alarms, nothing happens here and
/// the module keeps its own buzzing and the notifications.
@objc(FuelRestAlarmBridge)
final class RestAlarmBridge: NSObject {
  /// Read by the module and by JS: alarms are allowed, so the rest's end is the alarm's.
  static let readyKey = "FuelAlarmsReady"

  /// The rest's alarm, one at a time.
  @MainActor private static var current: UUID?

  /// From modules/rest-activity: ["action": "schedule", "endsAt": seconds since 1970, "label": …,
  /// "loud": Bool] or ["action": "cancel"].
  @objc static func handle(_ info: NSDictionary) {
    let action = info["action"] as? String ?? ""
    #if canImport(AlarmKit)
    if #available(iOS 26.0, *) {
      if action == "cancel" {
        DispatchQueue.main.async { cancelAll() }
      } else if action == "schedule", let ends = info["endsAt"] as? Double {
        let label = info["label"] as? String ?? ""
        let loud = info["loud"] as? Bool ?? false
        Task { @MainActor in
          await schedule(at: Date(timeIntervalSince1970: ends), label: label, loud: loud)
        }
      }
    }
    #endif
  }

  #if canImport(AlarmKit)
  @available(iOS 26.0, *)
  @MainActor
  private static func schedule(at date: Date, label: String, loud: Bool) async {
    let manager = AlarmManager.shared
    var state = manager.authorizationState
    if state == .notDetermined {
      state = (try? await manager.requestAuthorization()) ?? .denied
    }
    UserDefaults.standard.set(state == .authorized, forKey: readyKey)
    guard state == .authorized else { return }
    cancelAll()
    guard date.timeIntervalSinceNow > 1 else { return }

    let vai = AlarmButton(text: "Vai", textColor: .black, systemImageName: "play.fill")
    let alert = AlarmPresentation.Alert(
      title: LocalizedStringResource(stringLiteral: label.isEmpty ? "Recupero finito" : "Recupero finito · \(label)"),
      stopButton: vai,
      secondaryButton: nil,
      secondaryButtonBehavior: nil
    )
    let attributes = AlarmAttributes<RestAlarmMetadata>(
      presentation: AlarmPresentation(alert: alert, countdown: nil, paused: nil),
      metadata: nil,
      tintColor: Color(red: 0.19, green: 0.82, blue: 0.35)
    )
    let configuration = AlarmManager.AlarmConfiguration<RestAlarmMetadata>.alarm(
      schedule: .fixed(date),
      attributes: attributes,
      appEntityIdentifier: nil,
      stopIntent: RestSkipIntent(),
      secondaryIntent: nil,
      // "Vibrazione": the app's sound of silence (app.json), so it is felt and not heard.
      sound: loud ? .default : .named("rest-vibrate.wav")
    )
    let id = UUID()
    do {
      _ = try await manager.schedule(id: id, configuration: configuration)
      current = id
    } catch {
      current = nil
    }
  }

  /// Every alarm of the app stopped and taken away: there is only ever the rest's.
  @available(iOS 26.0, *)
  @MainActor
  private static func cancelAll() {
    let manager = AlarmManager.shared
    var ids = Set((try? manager.alarms)?.map(\.id) ?? [])
    if let id = current { ids.insert(id) }
    for id in ids {
      try? manager.stop(id: id)
      try? manager.cancel(id: id)
    }
    current = nil
  }
  #endif
}

#if canImport(AlarmKit)
/// Nothing to carry: the alarm only has to ring and say "Vai".
@available(iOS 26.0, *)
struct RestAlarmMetadata: AlarmMetadata {}
#endif
