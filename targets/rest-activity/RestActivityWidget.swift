import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

// RestAttributes and the buttons' intents are in _shared/RestShared.swift, built into the app too.

@main
struct FuelWidgets: WidgetBundle {
  var body: some Widget {
    RestLiveActivity()
  }
}

/// The app's green, the dark theme's accent: the Lock Screen is dark.
private let accent = Color(red: 0x30 / 255, green: 0xD1 / 255, blue: 0x58 / 255)

/// The rest between sets: its countdown, a bar emptying with it and what comes next. Both run by
/// themselves; when the rest is over the activity is stale and says so, until the next set.
struct RestLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: RestAttributes.self) { context in
      RestPresentation(state: context.state, title: context.attributes.title, over: context.isStale)
        .activityBackgroundTint(Color.black.opacity(0.55))
        .activitySystemActionForegroundColor(accent)
        .widgetURL(URL(string: "macro://workout"))
    } dynamicIsland: { context in
      let over = context.isStale
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          VStack(alignment: .leading, spacing: 2) {
            Text(over ? "RECUPERO FINITO" : "RECUPERO")
              .font(.caption2.weight(.semibold))
              .foregroundStyle(.secondary)
            Countdown(state: context.state, over: over)
              .font(.system(size: 34, weight: .bold, design: .rounded))
              .foregroundStyle(accent)
          }
          .padding(.leading, 4)
        }
        DynamicIslandExpandedRegion(.trailing) {
          Text(context.attributes.title)
            .font(.subheadline.weight(.semibold))
            .lineLimit(2)
            .multilineTextAlignment(.trailing)
            .padding(.trailing, 4)
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 6) {
            RestBar(state: context.state, over: over)
            Text(context.state.label)
              .font(.footnote)
              .foregroundStyle(.secondary)
              .lineLimit(1)
            if over {
              Button(intent: RestSkipIntent()) {
                Pill(text: "Vai", fill: accent, ink: .black, height: 30)
              }
              .buttonStyle(.plain)
            } else {
              RestButtons(height: 30)
            }
          }
          .padding(.horizontal, 4)
        }
      } compactLeading: {
        Image(systemName: over ? "checkmark.circle.fill" : "timer")
          .foregroundStyle(accent)
      } compactTrailing: {
        Countdown(state: context.state, over: over)
          .font(.callout.weight(.semibold))
          .foregroundStyle(accent)
          .frame(maxWidth: 52)
      } minimal: {
        Image(systemName: over ? "checkmark.circle.fill" : "timer")
          .foregroundStyle(accent)
      }
      .widgetURL(URL(string: "macro://workout"))
      .keylineTint(accent)
    }
    // On the Apple Watch, in the Smart Stack: its own layout, the countdown big enough to read at a glance.
    .supplementalActivityFamilies([.small])
  }
}

/// The Lock Screen, or the Apple Watch's Smart Stack, which asks for the small family.
private struct RestPresentation: View {
  @Environment(\.activityFamily) private var family
  let state: RestAttributes.ContentState
  let title: String
  let over: Bool

  var body: some View {
    if family == .small {
      WatchRest(state: state, over: over)
    } else {
      LockScreenRest(state: state, title: title, over: over)
    }
  }
}

/// The rest on the wrist: what it is, the time left in large, the bar, what comes next.
private struct WatchRest: View {
  let state: RestAttributes.ContentState
  let over: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 4) {
        Image(systemName: over ? "checkmark.circle.fill" : "timer")
          .foregroundStyle(accent)
        Text(over ? "RECUPERO FINITO" : "RECUPERO")
          .foregroundStyle(.secondary)
      }
      .font(.caption2.weight(.semibold))
      if over {
        // Over: "Vai" on the wrist stops the buzzing and starts the next set, as on the Lock Screen.
        HStack(spacing: 8) {
          Countdown(state: state, over: over)
            .font(.system(size: 26, weight: .bold, design: .rounded))
            .foregroundStyle(accent)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
          Spacer(minLength: 0)
          Button(intent: RestSkipIntent()) {
            Pill(text: "Vai", fill: accent, ink: .black, height: 32)
          }
          .buttonStyle(.plain)
        }
      } else {
        Countdown(state: state, over: over)
          .font(.system(size: 32, weight: .bold, design: .rounded))
          .foregroundStyle(accent)
          .lineLimit(1)
          .minimumScaleFactor(0.7)
        RestBar(state: state, over: over)
        Text(state.label)
          .font(.caption2)
          .foregroundStyle(.secondary)
          .lineLimit(1)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.horizontal, 4)
  }
}

private struct LockScreenRest: View {
  let state: RestAttributes.ContentState
  let title: String
  let over: Bool

  // The Lock Screen gives an activity 160 points at most and cuts the rest: the time, the bar and
  // the buttons stay well inside it (about 140), with the same margin all around.
  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(alignment: .firstTextBaseline) {
        VStack(alignment: .leading, spacing: 0) {
          Text(over ? "RECUPERO FINITO" : "RECUPERO")
            .font(.caption2.weight(.semibold))
            .foregroundStyle(.secondary)
          Countdown(state: state, over: over)
            .font(.system(size: 36, weight: .bold, design: .rounded))
            .foregroundStyle(accent)
        }
        Spacer(minLength: 12)
        VStack(alignment: .trailing, spacing: 2) {
          Text(title)
            .font(.subheadline.weight(.semibold))
            .lineLimit(1)
            .multilineTextAlignment(.trailing)
          Text(state.label)
            .font(.footnote)
            .foregroundStyle(.secondary)
            .lineLimit(1)
            .multilineTextAlignment(.trailing)
        }
      }
      RestBar(state: state, over: over)
      if over {
        // The alarm goes on until the next set: stopped from here without opening the app.
        Button(intent: RestSkipIntent()) {
          Pill(text: "Vai", fill: accent, ink: .black, height: 34)
        }
        .buttonStyle(.plain)
      } else {
        RestButtons(height: 34)
      }
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 14)
  }
}

/// Counting down to the end of the rest, by itself; "Vai" once it is over.
private struct Countdown: View {
  let state: RestAttributes.ContentState
  let over: Bool

  var body: some View {
    if over || state.endsAt <= Date() {
      Text("Vai")
    } else {
      Text(timerInterval: state.startedAt...state.endsAt, countsDown: true)
        .monospacedDigit()
        .multilineTextAlignment(.leading)
    }
  }
}

/// A bar emptying as the rest goes, by itself; full once it is over.
private struct RestBar: View {
  let state: RestAttributes.ContentState
  let over: Bool

  var body: some View {
    if over || state.endsAt <= Date() {
      ProgressView(value: 1)
        .tint(accent)
    } else {
      ProgressView(timerInterval: state.startedAt...state.endsAt, countsDown: true) {
        EmptyView()
      } currentValueLabel: {
        EmptyView()
      }
      .tint(accent)
    }
  }
}

/// −15 s, +15 s and Salta, working with the phone locked: their intents run in the app, which moves
/// the rest and its alarm (see _shared/RestShared.swift). Drawn by hand at a fixed height: the system
/// style adds its own padding, which pushed them past the bottom edge.
private struct RestButtons: View {
  let height: CGFloat

  var body: some View {
    HStack(spacing: 8) {
      Button(intent: RestAdjustIntent(seconds: -15)) {
        Pill(text: "−15 s", fill: Color.white.opacity(0.18), ink: .white, height: height)
      }
      Button(intent: RestAdjustIntent(seconds: 15)) {
        Pill(text: "+15 s", fill: Color.white.opacity(0.18), ink: .white, height: height)
      }
      Button(intent: RestSkipIntent()) {
        Pill(text: "Salta", fill: accent, ink: .black, height: height)
      }
    }
    .buttonStyle(.plain)
  }
}

private struct Pill: View {
  let text: String
  let fill: Color
  let ink: Color
  let height: CGFloat

  var body: some View {
    Text(text)
      .font(.subheadline.weight(.semibold).monospacedDigit())
      .foregroundStyle(ink)
      .frame(maxWidth: .infinity)
      .frame(height: height)
      .background(fill, in: Capsule())
      .contentShape(Capsule())
  }
}
