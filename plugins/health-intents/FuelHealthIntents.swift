import AppIntents
import Foundation

// Apple Health without HealthKit: SideStore drops the HealthKit entitlement when it signs the app,
// but Shortcuts can read Health and hand what it finds to an app's actions. These are those actions.
// Each call leaves a small file in Documents/health-inbox; the app reads and empties it when it
// opens (src/services/health-inbox.ts), so nothing here needs React Native to be running.

/// What a set of samples is. Picked from a list in Shortcuts, so nothing has to be typed.
enum FuelHealthKind: String, AppEnum {
  case heartRate = "heart_rate"
  case activeEnergy = "active_energy"
  case restingEnergy = "resting_energy"
  case steps = "steps"
  case distance = "distance"
  case exerciseMinutes = "exercise_minutes"
  case standMinutes = "stand_minutes"
  case flights = "flights"
  case sleep = "sleep"
  case restingHeartRate = "resting_heart_rate"
  case walkingHeartRate = "walking_heart_rate"
  case hrv = "hrv"
  case oxygen = "oxygen"
  case respiratoryRate = "respiratory_rate"
  case vo2max = "vo2max"
  case wristTemperature = "wrist_temperature"
  case workouts = "workouts"
  case weight = "weight"
  case bodyFat = "body_fat"
  case mindful = "mindful"
  case other = "other"

  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Dato di Salute"
  static var caseDisplayRepresentations: [FuelHealthKind: DisplayRepresentation] = [
    .heartRate: "Battito",
    .activeEnergy: "Energia attiva",
    .restingEnergy: "Energia a riposo",
    .steps: "Passi",
    .distance: "Distanza camminata e corsa",
    .exerciseMinutes: "Minuti di esercizio",
    .standMinutes: "Minuti in piedi",
    .flights: "Piani saliti",
    .sleep: "Sonno",
    .restingHeartRate: "Battito a riposo",
    .walkingHeartRate: "Battito medio camminando",
    .hrv: "Variabilità del battito (HRV)",
    .oxygen: "Ossigeno nel sangue",
    .respiratoryRate: "Frequenza respiratoria",
    .vo2max: "VO2 max",
    .wristTemperature: "Temperatura del polso",
    .workouts: "Allenamenti",
    .weight: "Peso",
    .bodyFat: "Massa grassa",
    .mindful: "Minuti di consapevolezza",
    .other: "Altro",
  ]
}

struct SendHealthToFuel: AppIntent {
  static var title: LocalizedStringResource = "Invia dati di Salute a Fuel"
  static var description = IntentDescription(
    "Passa a Fuel i campioni di un dato di Salute, una riga per campione: inizio|fine|valore.")
  static var openAppWhenRun: Bool = false

  @Parameter(title: "Dato") var kind: FuelHealthKind
  @Parameter(title: "Campioni", inputOptions: String.IntentInputOptions(multiline: true)) var samples: String

  static var parameterSummary: some ParameterSummary {
    Summary("Invia \(\.$kind) a Fuel: \(\.$samples)")
  }

  func perform() async throws -> some IntentResult & ReturnsValue<Int> {
    let lines = samples.split(whereSeparator: \.isNewline).filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
    try HealthInbox.write(["kind": kind.rawValue, "samples": samples, "receivedAt": ISO8601DateFormatter().string(from: Date())])
    return .result(value: lines.count)
  }
}

/// The fast way: the samples as three lists, as "Get Details of Health Sample" gives them for the
/// whole result of "Find Health Samples" at once. No loop in the shortcut: thousands of heart beats
/// in a second. Dates arrive as dates, so no format can be wrong.
struct SendHealthListsToFuel: AppIntent {
  static var title: LocalizedStringResource = "Invia elenchi di Salute a Fuel"
  static var description = IntentDescription(
    "Passa a Fuel i campioni di un dato di Salute come tre elenchi: inizi, fini e valori, nello stesso ordine.")
  static var openAppWhenRun: Bool = false

  @Parameter(title: "Dato") var kind: FuelHealthKind
  @Parameter(title: "Inizi") var starts: [Date]
  @Parameter(title: "Fini") var ends: [Date]?
  @Parameter(title: "Valori") var values: [String]

  static var parameterSummary: some ParameterSummary {
    Summary("Invia \(\.$kind) a Fuel") {
      \.$starts
      \.$ends
      \.$values
    }
  }

  func perform() async throws -> some IntentResult & ReturnsValue<Int> {
    let iso = ISO8601DateFormatter()
    try HealthInbox.write([
      "kind": kind.rawValue,
      "starts": starts.map { iso.string(from: $0) },
      "ends": (ends ?? []).map { iso.string(from: $0) },
      "values": values,
      "receivedAt": iso.string(from: Date()),
    ])
    return .result(value: starts.count)
  }
}

/// Files waiting for the app, one per call.
enum HealthInbox {
  static func write(_ payload: [String: Any]) throws {
    let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    let folder = documents.appendingPathComponent("health-inbox", isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let name = "\(Int(Date().timeIntervalSince1970 * 1000))-\(UUID().uuidString).json"
    let data = try JSONSerialization.data(withJSONObject: payload)
    try data.write(to: folder.appendingPathComponent(name), options: .atomic)
  }
}
