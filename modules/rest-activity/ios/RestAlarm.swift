import ActivityKit
import AudioToolbox
import AVFoundation
import CoreHaptics
import UIKit
import UserNotifications

/// The end of a rest, felt and heard with the phone put down and locked.
///
/// A locked app is suspended within seconds, and its timers with it: all that was left was the
/// notification, one buzz. While a rest runs the app now plays silence (the "audio" background
/// mode), mixed with the user's music, so it stays awake to the end. Then:
/// - in the headphones only, never the speaker: three ticks over the last three seconds and a short
///   chime, the music lowered for that moment;
/// - three quick buzzes every two seconds, until the next set or "Vai", two minutes at most;
/// - an alert on the rest's Live Activity, which lights up the Lock Screen and the Apple Watch.
/// The notification scheduled by JS stays as the fallback, taken back once the app is sure to be
/// awake at the end, so the wrist is not tapped twice.
final class RestAlarm {
  static let shared = RestAlarm()

  /// The JS notification of the rest's end (services/rest-timer.ts, REST_NOTIFICATION_ID).
  private static let notificationId = "workout-rest"
  private static let buzzEvery: TimeInterval = 2
  private static let buzzFor: TimeInterval = 120
  private static let sampleRate: Double = 44_100

  private let engine = AVAudioEngine()
  private let keepAwake = AVAudioPlayerNode()
  private let cue = AVAudioPlayerNode()
  private let format = AVAudioFormat(standardFormatWithSampleRate: RestAlarm.sampleRate, channels: 1)!
  private lazy var silence = RestAlarm.buffer(format: format, seconds: 1) { _ in 0 }
  private lazy var tick = RestAlarm.tone(format: format, notes: [(1_760, 0.05)], gain: 0.45)
  private lazy var chime = RestAlarm.tone(format: format, notes: [(1_318.5, 0.16), (1_760, 0.32)], gain: 0.5)

  private var timers: [DispatchSourceTimer] = []
  private var armed = false
  private var attached = false
  private var haptics: CHHapticEngine?
  private var observers: [NSObjectProtocol] = []

  private init() {
    let center = NotificationCenter.default
    // A call, Siri, AirPods put in or taken out stop the engine: it starts again while armed.
    observers.append(center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
      self?.resume()
    })
    observers.append(center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
      let type = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap(AVAudioSession.InterruptionType.init)
      if type == .ended { self?.resume() }
    })
  }

  /// Alarms allowed (iOS 26, targets/rest-activity/_shared/RestAlarmKit.swift): the end of the rest
  /// rings as an alarm, on the Apple Watch too, so the buzzing here and the Live Activity's alert
  /// are left out.
  static var alarmsReady: Bool { UserDefaults.standard.bool(forKey: "FuelAlarmsReady") }

  /// The app's alarm bridge, by its Objective-C name: this module cannot see the app target's types.
  static func alarm(_ info: [String: Any]) {
    guard let bridge = NSClassFromString("FuelRestAlarmBridge") else { return }
    _ = (bridge as AnyObject).perform(NSSelectorFromString("handle:"), with: info as NSDictionary)
  }

  /// The rest ends at `endsAt`: replaces whatever was armed before. `alert` is the setting for the
  /// phone: "vibrate", "sound" (the system sound, out loud) or "silent" (the notification alone).
  func arm(endsAt: Date, sound: Bool, alert: String, label: String) {
    // The alarm first: the first time it asks for the permission.
    let alarms = alert != "silent" && RestAlarm.alarmsReady
    if alert != "silent" {
      RestAlarm.alarm(["action": "schedule", "endsAt": endsAt.timeIntervalSince1970, "label": label, "loud": alert == "sound"])
    }
    let vibrate = alert != "silent" && !alarms
    // From one rest to the next (or ±15 s) the session stays on: off and on again in the background
    // could let the app be suspended in between.
    cancelTimers()
    armed = true
    setMixing(duck: false)
    resume()

    let ends = endsAt.timeIntervalSinceNow
    if sound {
      // Music lowered a moment before the first tick, back up after the chime.
      at(ends - 3.4) { [weak self] in
        if RestAlarm.headphones() { self?.setMixing(duck: true) }
      }
      for second in [3.0, 2.0, 1.0] {
        at(ends - second) { [weak self] in
          guard let self, RestAlarm.headphones() else { return }
          self.play(self.tick)
        }
      }
    }
    // Awake two seconds before the end: awake at the end. The notification would tap the wrist a
    // second time.
    at(ends - 2) {
      if alert != "silent", !Activity<RestAttributes>.activities.isEmpty {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [RestAlarm.notificationId])
      }
    }
    at(ends) { [weak self] in
      guard let self else { return }
      if sound, RestAlarm.headphones() { self.play(self.chime) }
      if alert != "silent" && !alarms { RestAlarm.alertActivity(label: label, loud: alert == "sound") }
      if vibrate { self.startBuzzing() } else { self.at(5) { [weak self] in self?.stop() } }
    }
    if sound {
      at(ends + 1.2) { [weak self] in self?.setMixing(duck: false) }
    }
  }

  /// The rest is over by hand, skipped, or the workout ended: quiet, and the app may sleep again.
  func disarm() {
    // Ended by hand, skipped, or the next set: the alarm goes too, if it rings or waits.
    RestAlarm.alarm(["action": "cancel"])
    quiet()
  }

  /// Quiet here, the alarm left as it is: after the buzzing's two minutes, or a few seconds after an
  /// end that the alarm rings for.
  private func quiet() {
    cancelTimers()
    guard armed else { return }
    armed = false
    if attached { keepAwake.stop() }
    engine.stop()
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  private func stop() {
    quiet()
  }

  private func cancelTimers() {
    for timer in timers { timer.cancel() }
    timers.removeAll()
    if attached { cue.stop() }
  }

  // MARK: - Buzzing

  private func startBuzzing() {
    let until = Date().addingTimeInterval(RestAlarm.buzzFor)
    buzz()
    let timer = DispatchSource.makeTimerSource(queue: .main)
    timer.schedule(deadline: .now() + RestAlarm.buzzEvery, repeating: RestAlarm.buzzEvery)
    timer.setEventHandler { [weak self] in
      guard let self else { return }
      if Date() > until {
        self.stop()
      } else {
        self.buzz()
      }
    }
    timer.resume()
    timers.append(timer)
  }

  /// Three quick taps: sharp ones from the Taptic Engine with the app on screen, three short
  /// vibrations in a row with it in the background, where only those are allowed.
  private func buzz() {
    if UIApplication.shared.applicationState == .active, playTaps() { return }
    vibrate(times: 3)
  }

  private func vibrate(times: Int) {
    guard times > 0 else { return }
    AudioServicesPlaySystemSoundWithCompletion(kSystemSoundID_Vibrate) { [weak self] in
      DispatchQueue.main.async { self?.vibrate(times: times - 1) }
    }
  }

  private func playTaps() -> Bool {
    guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return false }
    do {
      if haptics == nil {
        let engine = try CHHapticEngine()
        engine.isAutoShutdownEnabled = true
        engine.resetHandler = { [weak self] in self?.haptics = nil }
        engine.stoppedHandler = { [weak self] _ in self?.haptics = nil }
        haptics = engine
      }
      guard let haptics else { return false }
      try haptics.start()
      let taps = [0, 0.14, 0.28].map { time in
        CHHapticEvent(
          eventType: .hapticTransient,
          parameters: [
            CHHapticEventParameter(parameterID: .hapticIntensity, value: 1),
            CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.9),
          ],
          relativeTime: time
        )
      }
      let player = try haptics.makePlayer(with: CHHapticPattern(events: taps, parameters: []))
      try player.start(atTime: CHHapticTimeImmediate)
      return true
    } catch {
      haptics = nil
      return false
    }
  }

  // MARK: - Sound

  /// Mixed with the user's music, which goes on playing; lowered only around the ticks and chime.
  private func setMixing(duck: Bool) {
    let session = AVAudioSession.sharedInstance()
    let options: AVAudioSession.CategoryOptions = duck ? [.mixWithOthers, .duckOthers] : [.mixWithOthers]
    if session.category == .playback, session.categoryOptions == options { return }
    // Ducking starts and ends with the session's activation: it is turned off and on again.
    let running = engine.isRunning
    if running {
      keepAwake.stop()
      engine.pause()
    }
    try? session.setActive(false, options: .notifyOthersOnDeactivation)
    try? session.setCategory(.playback, mode: .default, options: options)
    try? session.setActive(true)
    if running || armed { resume() }
  }

  private func resume() {
    guard armed else { return }
    if !attached {
      engine.attach(keepAwake)
      engine.attach(cue)
      engine.connect(keepAwake, to: engine.mainMixerNode, format: format)
      engine.connect(cue, to: engine.mainMixerNode, format: format)
      attached = true
    }
    let session = AVAudioSession.sharedInstance()
    if session.category != .playback {
      try? session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
    }
    try? session.setActive(true)
    if !engine.isRunning {
      engine.prepare()
      do {
        try engine.start()
      } catch {
        return
      }
    }
    if !keepAwake.isPlaying {
      keepAwake.scheduleBuffer(silence, at: nil, options: .loops)
      keepAwake.play()
    }
  }

  private func play(_ buffer: AVAudioPCMBuffer) {
    resume()
    guard engine.isRunning else { return }
    cue.scheduleBuffer(buffer, at: nil, options: .interrupts)
    if !cue.isPlaying { cue.play() }
  }

  /// AirPods or any headphones: the only place a sound goes. On the speaker it would be heard by all.
  static func headphones() -> Bool {
    let ports: Set<AVAudioSession.Port> = [.headphones, .bluetoothA2DP, .bluetoothHFP, .bluetoothLE]
    return AVAudioSession.sharedInstance().currentRoute.outputs.contains { ports.contains($0.portType) }
  }

  // MARK: - Live Activity

  /// The Lock Screen lights up and the Apple Watch shows the rest with a tap; the activity says "Vai".
  private static func alertActivity(label: String, loud: Bool) {
    guard let activity = Activity<RestAttributes>.activities.first else { return }
    let content = ActivityContent(state: activity.content.state, staleDate: Date())
    let alert = AlertConfiguration(
      title: "Vai",
      body: LocalizedStringResource(stringLiteral: label),
      // The app's sound of silence (app.json): played as a vibration, never heard.
      sound: loud ? .default : .named("rest-vibrate.wav")
    )
    Task {
      await activity.update(content, alertConfiguration: alert)
    }
  }

  // MARK: - Timing

  private func at(_ seconds: TimeInterval, _ action: @escaping () -> Void) {
    guard seconds >= 0 else { return }
    let timer = DispatchSource.makeTimerSource(queue: .main)
    timer.schedule(deadline: .now() + seconds, leeway: .milliseconds(20))
    timer.setEventHandler(handler: action)
    timer.resume()
    timers.append(timer)
  }

  // MARK: - Tones, drawn here rather than shipped as files

  private static func buffer(format: AVAudioFormat, seconds: Double, sample: (Int) -> Float) -> AVAudioPCMBuffer {
    let frames = AVAudioFrameCount(seconds * sampleRate)
    let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames)!
    buffer.frameLength = frames
    let data = buffer.floatChannelData![0]
    for i in 0..<Int(frames) { data[i] = sample(i) }
    return buffer
  }

  /// Notes one after the other, each a sine with its octave, struck and dying away like a bell.
  private static func tone(format: AVAudioFormat, notes: [(frequency: Double, seconds: Double)], gain: Float) -> AVAudioPCMBuffer {
    let total = notes.reduce(0) { $0 + $1.seconds }
    var starts: [(start: Int, end: Int, frequency: Double)] = []
    var cursor = 0
    for note in notes {
      let length = Int(note.seconds * sampleRate)
      starts.append((cursor, cursor + length, note.frequency))
      cursor += length
    }
    return buffer(format: format, seconds: total) { i in
      guard let note = starts.first(where: { i >= $0.start && i < $0.end }) else { return 0 }
      let t = Double(i - note.start) / sampleRate
      let length = Double(note.end - note.start) / sampleRate
      let attack = min(1, t / 0.004)
      let decay = exp(-t / (length * 0.35))
      let wave = sin(2 * .pi * note.frequency * t) + 0.25 * sin(4 * .pi * note.frequency * t)
      return Float(wave * attack * decay) * gain
    }
  }
}
