import ExpoModulesCore
import SwiftUI
import UIKit

/// The app's tab bar, drawn in SwiftUI so its Liquid Glass can take any shape: a capsule with
/// a round cradle in the middle of its top edge, where the calendar's button floats.
public class NotchedTabBarModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NotchedTabBar")

    View(NotchedTabBarView.self)
    View(NotchedPillView.self)
  }
}

public final class NotchedPillProps: ExpoSwiftUI.ViewProps {
  /// How far the pill's bottom edge goes below the top of the tab bar's view, where the calendar's
  /// button begins: the cradle in its bottom edge opens around the button by that much.
  @Field var overlap: Double = 12
}

/// The bar of the workout in progress, over the tab bar: a capsule of the same glass whose bottom
/// edge opens in a round cradle around the calendar's button, as the tab bar's top edge does.
/// Only drawn: React Native lays the content and the touches over it.
struct NotchedPillView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: NotchedPillProps

  init(props: NotchedPillProps) {
    self.props = props
  }

  var body: some View {
    // The button's centre is half its size below the tab bar view's top, so below the pill's
    // bottom edge by that less the overlap: a cradle centred outside the shape, biting into it.
    let shape = FlippedShape(base: NotchedCapsule(
      sink: CGFloat(props.overlap) - Metrics.fab / 2, radius: Metrics.cradleRadius, shoulder: Metrics.shoulder))
    Color.clear
      .barGlass(in: shape, tint: nil)
      .allowsHitTesting(false)
  }
}

/// A shape turned upside down within its frame: the tab bar's cradle, for a bottom edge.
struct FlippedShape<Base: Shape>: Shape {
  var base: Base

  func path(in rect: CGRect) -> Path {
    base.path(in: rect).applying(CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: 2 * rect.minY + rect.height))
  }
}

public final class NotchedTabBarProps: ExpoSwiftUI.ViewProps {
  @Field var leftLabel: String = ""
  @Field var leftIcon: String = "circle"
  @Field var leftSelectedIcon: String?
  @Field var rightLabel: String = ""
  @Field var rightIcon: String = "circle"
  @Field var rightSelectedIcon: String?
  /// The tab on screen: "left", "right", "center" for the calendar's button, or anything else for none.
  @Field var selected: String = "left"
  /// Today on the calendar's button, as on the Calendar app's icon.
  @Field var weekday: String = ""
  @Field var day: String = ""
  @Field var accent: Color = .green
  /// While a finger is down on the calendar's button. React Native handles that touch, so the
  /// calendar can grow out of the button.
  @Field var calendarPressed: Bool = false
  /// `{ tab: "left" | "right" }` when a tab is picked.
  var onSelect = EventDispatcher()
  /// `{ tab: "left" | "right" }` when a tab is held: a shortcut, such as the scanner from Alimentazione.
  var onLongPress = EventDispatcher()
}

/// Sizes shared with the JavaScript side (modules/notched-tab-bar/src/NotchedTabBarView.ts).
private enum Metrics {
  /// How long the lens takes from one tab to the other. As a spring (response 0.32, then 0.44) it
  /// left at full speed and looked like a jump between Alimentazione and Allenamento ("troppo
  /// veloce… sembra scattare"): now it eases out of its place, crosses and slows into the other.
  static let lensDuration: Double = 0.62
  /// The capsule, as tall as iOS's own tab bar.
  static let bar: CGFloat = 62
  /// The calendar's button, the air around it in the cradle, and how far its centre sits below
  /// the capsule's top edge.
  static let fab: CGFloat = 60
  static let cradleMargin: CGFloat = 6
  static let fabSink: CGFloat = 4
  /// The rounding where the top edge turns down into the cradle.
  static let shoulder: CGFloat = 10
  /// The lens under the tab on screen, a little inside the capsule, and a little more air
  /// between it and the cradle.
  static let lensInset: CGFloat = 4
  static let cradleGap: CGFloat = 2
  /// Glass this close together melts into one piece: less than the air around the cradle, so
  /// the lens keeps clear of the button on its way and only joins it through its own neck.
  static let melt: CGFloat = 8
  /// How far the button rises above the capsule: the view is `rise + bar` tall.
  static var rise: CGFloat { fab / 2 - fabSink }
  static var cradleRadius: CGFloat { fab / 2 + cradleMargin }
}

private enum Side: String {
  case left
  case right
}

/// A capsule with a round cradle cut into the middle of its top edge, with rounded shoulders.
struct NotchedCapsule: Shape {
  /// How far below the top edge the cradle's centre is, and its radius.
  var sink: CGFloat
  var radius: CGFloat
  /// The radius of the rounding between the top edge and the cradle.
  var shoulder: CGFloat

  /// Half the width of the opening along the top edge, from the middle to each shoulder's centre.
  var reach: CGFloat {
    let hypotenuse = radius + shoulder
    let rise = shoulder - sink
    return (max(hypotenuse * hypotenuse - rise * rise, 0)).squareRoot()
  }

  func path(in rect: CGRect) -> Path {
    let end = rect.height / 2
    let top = rect.minY
    let cradle = CGPoint(x: rect.midX, y: top + sink)
    // Each shoulder is a small circle touching the top edge from below and the cradle from outside.
    let leftShoulder = CGPoint(x: rect.midX - reach, y: top + shoulder)
    let rightShoulder = CGPoint(x: rect.midX + reach, y: top + shoulder)

    var path = Path()
    path.move(to: CGPoint(x: rect.minX + end, y: top))
    path.addLine(to: CGPoint(x: leftShoulder.x, y: top))
    // Angles grow clockwise on screen, where y points down; `clockwise: false` follows them.
    path.addArc(
      center: leftShoulder, radius: shoulder,
      startAngle: .degrees(-90), endAngle: angle(from: leftShoulder, to: cradle), clockwise: false)
    // Down and round the bottom of the cradle, against the clock on screen.
    path.addArc(
      center: cradle, radius: radius,
      startAngle: angle(from: cradle, to: leftShoulder), endAngle: angle(from: cradle, to: rightShoulder), clockwise: true)
    path.addArc(
      center: rightShoulder, radius: shoulder,
      startAngle: angle(from: rightShoulder, to: cradle), endAngle: .degrees(-90), clockwise: false)
    path.addLine(to: CGPoint(x: rect.maxX - end, y: top))
    path.addArc(
      center: CGPoint(x: rect.maxX - end, y: top + end), radius: end,
      startAngle: .degrees(-90), endAngle: .degrees(90), clockwise: false)
    path.addLine(to: CGPoint(x: rect.minX + end, y: rect.maxY))
    path.addArc(
      center: CGPoint(x: rect.minX + end, y: top + end), radius: end,
      startAngle: .degrees(90), endAngle: .degrees(270), clockwise: false)
    path.closeSubpath()
    return path
  }

  private func angle(from: CGPoint, to: CGPoint) -> Angle {
    .radians(Double(atan2(to.y - from.y, to.x - from.x)))
  }
}

/// The lens: a capsule as tall as the inside of the bar, with the cradle (grown by the same
/// inset, and a little air) cut out of it. It fills all the room there is, so the part passing
/// under the button flattens into the channel there while the rest stays full height, like
/// liquid poured through. As it comes round the cradle a neck reaches out of it into the button.
struct LensShape: Shape {
  var center: CGFloat
  var slot: CGFloat
  /// 0 for the lens under a tab; towards 1 it shrinks to a drop rising into the button, as the
  /// calendar's tab is picked, and the button's glass takes it in.
  var absorb: CGFloat = 0

  /// The bar's outline, the same inset in from every edge.
  private static let inside = NotchedCapsule(
    sink: Metrics.fabSink - Metrics.lensInset,
    radius: Metrics.cradleRadius + Metrics.lensInset + Metrics.cradleGap,
    shoulder: Metrics.shoulder - Metrics.lensInset)

  /// Below this the spring coming back from the button is only settling, around 0 and for about a
  /// second, and the lens is the whole lens again. Counted as a drop, it had no cradle cut out of
  /// it and no neck, and slid along as a plain rounded rectangle.
  private static let settling: CGFloat = 0.04

  func path(in rect: CGRect) -> Path {
    let room = rect.insetBy(dx: Metrics.lensInset, dy: Metrics.lensInset)
    let drawn = min(max((absorb - Self.settling) / (1 - Self.settling), 0), 1)
    if drawn > 0 {
      let drop: CGFloat = 16
      let width = slot + (drop - slot) * drawn
      let height = room.height + (drop - room.height) * drawn
      let button = CGPoint(x: rect.midX, y: rect.minY + Metrics.fabSink)
      let y = room.midY + (button.y - room.midY) * drawn
      let shape = CGRect(x: center - width / 2, y: y - height / 2, width: width, height: height)
      let rounded = Path(roundedRect: shape, cornerRadius: min(width, height) / 2).cgPath
      // The cradle closes up quickly as the drop leaves it for the button, inside whose glass the
      // rest of the hole no longer shows; picked up again, the lens fits back round it.
      let gap = (Metrics.cradleRadius + Metrics.lensInset + Metrics.cradleGap) * (1 - drawn) * (1 - drawn)
      let hole = CGPath(
        ellipseIn: CGRect(x: button.x - gap, y: button.y - gap, width: 2 * gap, height: 2 * gap), transform: nil)
      return Path(rounded.subtracting(hole))
    }
    let lens = CGRect(x: center - slot / 2, y: room.minY, width: slot, height: room.height)
    let capsule = CGPath(
      roundedRect: lens, cornerWidth: room.height / 2, cornerHeight: room.height / 2, transform: nil)
    let body = capsule.intersection(Self.inside.path(in: room).cgPath)
    guard let neck = neck(in: rect, room: room) else { return Path(body) }
    return Path(body.union(neck))
  }

  /// A neck of glass drawn out of the lens towards the button, from the part of the lens nearest
  /// to it: from the side as the lens comes round the cradle's shoulder, from below once it is
  /// under it. Thin at the waist like liquid pulled between two drops, it reaches out as the
  /// lens nears and runs into the button.
  private func neck(in rect: CGRect, room: CGRect) -> CGPath? {
    let button = CGPoint(x: rect.midX, y: rect.minY + Metrics.fabSink)
    let cut = Metrics.cradleRadius + Metrics.lensInset + Metrics.cradleGap
    // Where on the lens's spine, between the centres of its round ends, the neck leaves from:
    // the point nearest the button as the lens comes round the cradle, then one sliding at half
    // the lens's pace, so the neck keeps swinging under the button instead of standing still.
    let end = room.height / 2
    let follow = button.x + (center - button.x) / 2
    let spine = CGPoint(x: min(max(follow, center - slot / 2 + end), center + slot / 2 - end), y: room.midY)
    let dx = spine.x - button.x
    let dy = spine.y - button.y
    let distance = (dx * dx + dy * dy).squareRoot() - end
    // Nothing until the lens's edge comes round the shoulder; whole a little further in.
    let near = min(max((40 - distance) / 16, 0), 1)
    let pull = near * near * (3 - 2 * near)
    guard pull > 0.01 else { return nil }

    let angle = atan2(dy, dx)
    let along = CGPoint(x: cos(angle), y: sin(angle))
    func point(_ radius: CGFloat, _ offset: CGFloat) -> CGPoint {
      CGPoint(x: button.x + along.x * radius - along.y * offset, y: button.y + along.y * radius + along.x * offset)
    }
    // From inside the lens to inside the button, reached once the pull is a little past half.
    let base = max(distance, cut) + 9
    let tip = base - (base - (Metrics.fab / 2 - 6)) * min(pull * 1.6, 1)
    let baseHalf = 8 + 10 * pull
    let tipHalf = 5 + 10 * pull
    let waist = 0.55 * min(baseHalf, tipHalf)
    let middle = (base + tip) / 2

    let path = CGMutablePath()
    path.move(to: point(base, -baseHalf))
    path.addQuadCurve(to: point(tip, -tipHalf), control: point(middle, -waist))
    path.addQuadCurve(to: point(tip, tipHalf), control: point(tip - tipHalf, 0))
    path.addQuadCurve(to: point(base, baseHalf), control: point(middle, waist))
    path.closeSubpath()
    // Nothing of it below the lens.
    let above = CGRect(x: rect.minX, y: rect.minY - Metrics.fab, width: rect.width, height: room.maxY - rect.minY + Metrics.fab)
    return path.intersection(CGPath(rect: above, transform: nil))
  }
}

/// The lens and the calendar's button, drawn frame by frame as the lens moves, so it flows
/// through the channel while it springs from one tab to the other, not only under a finger.
struct LensLayer<CalendarButton: View>: View, Animatable {
  var center: CGFloat
  var absorb: CGFloat
  var width: CGFloat
  var height: CGFloat
  var slot: CGFloat
  var tint: Color
  var shown: Bool
  var button: CalendarButton

  var animatableData: AnimatablePair<CGFloat, CGFloat> {
    get { AnimatablePair(center, absorb) }
    set {
      center = newValue.first
      absorb = newValue.second
    }
  }

  var body: some View {
    GlassGroup(spacing: Metrics.melt) {
      ZStack(alignment: .topLeading) {
        glass(LensShape(center: center, slot: slot, absorb: absorb))
          // Going into the button it stays whole most of the way, then is gone as it arrives.
          .opacity(Double(shown ? 1 : absorb > 0 ? 1 - absorb * absorb * absorb : CGFloat(0)))
        button
          .position(x: width / 2, y: Metrics.fab / 2)
      }
      .frame(width: width, height: height, alignment: .topLeading)
    }
  }

  private func glass<S: Shape>(_ shape: S) -> some View {
    Color.clear
      .frame(width: width, height: Metrics.bar)
      .barGlass(in: shape, tint: tint)
      .position(x: width / 2, y: Metrics.rise + Metrics.bar / 2)
  }
}

struct NotchedTabBarView: ExpoSwiftUI.View, ExpoSwiftUI.WithHostingView {
  @ObservedObject var props: NotchedTabBarProps
  /// Where a finger sliding along the capsule is, and the tab under it.
  @State private var dragX: CGFloat?
  @State private var hovered: Side?
  /// The tab just picked here, until React Native answers with it. The answer takes a moment, in
  /// which the lens let go by a finger went back towards the old tab, or into the calendar's button.
  @State private var picked: Side?
  /// The green wave out of the calendar's button as its tab is picked (0 → 1), and its beat.
  @State private var halo: CGFloat = 0
  @State private var beat = false
  /// A hold just opened the tab's shortcut: the tap that ends it must not pick the tab as well.
  @State private var held: Side?
  /// With Reduce Motion on, the lens and the button move without springing past their place.
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  init(props: NotchedTabBarProps) {
    self.props = props
  }

  private let shape = NotchedCapsule(sink: Metrics.fabSink, radius: Metrics.cradleRadius, shoulder: Metrics.shoulder)

  var body: some View {
    GeometryReader { geometry in
      let width = geometry.size.width
      // Each tab has the capsule's end up to the cradle, less a little air.
      let slot = max(width / 2 - shape.reach - 2 * Metrics.lensInset, 44)
      ZStack(alignment: .topLeading) {
        // The capsule's glass, with the cradle.
        Color.clear
          .frame(width: width, height: Metrics.bar)
          .barGlass(in: shape, tint: nil)
          .position(x: width / 2, y: Metrics.rise + Metrics.bar / 2)

        // The lens and the button in one container, so their glass melts together when the lens
        // passes under the cradle.
        lensLayer(width: width, height: geometry.size.height, slot: slot)

        tabs(width: width, slot: slot)
          .position(x: width / 2, y: Metrics.rise + Metrics.bar / 2)
      }
      .frame(width: width, height: geometry.size.height, alignment: .topLeading)
    }
    // The one-value form: the app still runs on iOS 16.
    .onChange(of: props.selected) { _ in
      picked = nil
    }
  }

  // MARK: The lens

  private var selection: String { picked?.rawValue ?? props.selected }

  private var selectedSide: Side? { Side(rawValue: selection) }

  private func lensLayer(width: CGFloat, height: CGFloat, slot: CGFloat) -> some View {
    let restLeft = Metrics.lensInset + slot / 2
    let restRight = width - restLeft
    let center: CGFloat
    if let dragX {
      center = min(max(dragX, restLeft), restRight)
    } else if selection == "center" {
      // Into the button as it fades, since that is where the tab on screen now is.
      center = width / 2
    } else {
      center = selectedSide == .right ? restRight : restLeft
    }
    let lifted = dragX != nil
    return LensLayer(
      center: center, absorb: selection == "center" && !lifted ? 1 : 0, width: width, height: height, slot: slot,
      tint: Color.primary.opacity(lifted ? 0.06 : 0.1), shown: lifted || selectedSide != nil,
      button: calendarButton
    )
    .animation(
      reduceMotion
        ? .easeOut(duration: 0.2)
        : lifted ? .interactiveSpring(response: 0.2, dampingFraction: 0.85) : .timingCurve(0.42, 0, 0.18, 1, duration: Metrics.lensDuration),
      value: center)
    .animation(.easeOut(duration: 0.2), value: lifted)
    .allowsHitTesting(false)
  }

  // MARK: The tabs

  private func tabs(width: CGFloat, slot: CGFloat) -> some View {
    HStack(spacing: 0) {
      tab(.left).frame(width: slot)
      Spacer(minLength: 0)
      tab(.right).frame(width: slot)
    }
    .padding(.horizontal, Metrics.lensInset)
    .frame(width: width, height: Metrics.bar)
    .contentShape(shape)
    .simultaneousGesture(
      DragGesture(minimumDistance: 6)
        .onChanged { value in
          dragX = value.location.x
          let side: Side = value.location.x < width / 2 ? .left : .right
          if hovered != side {
            hovered = side
            UISelectionFeedbackGenerator().selectionChanged()
          }
        }
        .onEnded { value in
          // Where the flick was heading, not where the finger let go: a quick throw towards a
          // tab lands on it even if the finger lifted short of the middle.
          let side: Side = value.predictedEndLocation.x < width / 2 ? .left : .right
          let moved = abs(value.translation.width) >= 12
          dragX = nil
          hovered = nil
          // A short slide is a tap, which the tab's button already reports.
          if moved {
            select(side)
          }
        }
    )
  }

  private func tab(_ side: Side) -> some View {
    let label = side == .left ? props.leftLabel : props.rightLabel
    let icon = side == .left ? props.leftIcon : props.rightIcon
    let selectedIcon = (side == .left ? props.leftSelectedIcon : props.rightSelectedIcon) ?? icon
    // The tab under a sliding finger lights up before the finger lifts.
    let on = (hovered ?? selectedSide) == side
    return Button {
      if held == side {
        held = nil
        return
      }
      select(side)
    } label: {
      VStack(spacing: 2) {
        Image(systemName: on ? selectedIcon : icon)
          .font(.system(size: 20, weight: .semibold))
          .frame(height: 24)
        Text(label)
          .font(.system(size: 10, weight: .semibold))
          .lineLimit(1)
      }
      .foregroundStyle(on ? props.accent : Color.primary)
      .animation(.easeOut(duration: 0.15), value: on)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    // Held still for a moment: the tab's shortcut, with a firm tap to say it happened.
    .simultaneousGesture(
      LongPressGesture(minimumDuration: 0.45, maximumDistance: 8)
        .onEnded { _ in
          held = side
          UIImpactFeedbackGenerator(style: .medium).impactOccurred()
          props.onLongPress(["tab": side.rawValue])
          // If the finger lifts elsewhere no tap comes: forget the hold anyway.
          DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { if held == side { held = nil } }
        }
    )
    .accessibilityLabel(label)
    .accessibilityAddTraits(selectedSide == side ? [.isSelected, .isButton] : .isButton)
  }

  // MARK: The calendar's button

  /// Drawn only: React Native lays a transparent button over it, which takes its touches. Filled
  /// with the accent while the calendar's tab is on screen: once the lens has gone into it, with
  /// a beat and a wave going out. Pressed, it narrows evenly round its centre and lights up from
  /// within. Its size changes, not a scale: the glass container drew a scaled button pulled
  /// towards a corner.
  private var calendarButton: some View {
    let on = selection == "center"
    let pressed = props.calendarPressed
    let size = Metrics.fab * (pressed ? 0.92 : beat ? 1.08 : 1)
    return VStack(spacing: 0) {
      Text(props.weekday)
        .font(.system(size: 10, weight: .bold))
        .kerning(0.8)
        .foregroundStyle(on ? Color.white : props.accent)
      Text(props.day)
        .font(.system(size: 24, weight: .semibold))
        .monospacedDigit()
        .foregroundStyle(on ? Color.white : Color.primary)
    }
    .animation(.easeOut(duration: 0.16).delay(on ? 0.1 : 0), value: on)
    .scaleEffect(pressed ? 0.94 : 1)
    .frame(width: size, height: size)
    .barGlass(in: Circle(), tint: on ? props.accent : nil)
    .animation(.easeOut(duration: 0.18).delay(on ? 0.1 : 0), value: on)
    .overlay {
      Circle()
        .fill(RadialGradient(
          colors: [Color.white.opacity(0.4), Color.white.opacity(0)],
          center: UnitPoint(x: 0.5, y: 0.4), startRadius: 0, endRadius: Metrics.fab * 0.55))
        .opacity(pressed ? 1 : 0)
    }
    .animation(reduceMotion ? .easeOut(duration: 0.15) : .spring(response: 0.3, dampingFraction: 0.6), value: pressed)
    .animation(.spring(response: 0.24, dampingFraction: 0.75), value: beat)
    .background { Circle().strokeBorder(props.accent, lineWidth: 3).modifier(Wave(progress: halo)) }
    .frame(width: Metrics.fab, height: Metrics.fab)
    // The one-value form: the app still runs on iOS 16.
    .onChange(of: on) { now in
      guard now, !reduceMotion else { return }
      withAnimation(.easeOut(duration: 0.42).delay(0.1)) { halo = 1 }
      // Back to the start unseen, ready for the next time.
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.65) { halo = 0 }
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
        beat = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.14) { beat = false }
      }
    }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }

  private func select(_ side: Side) {
    picked = side
    props.onSelect(["tab": side.rawValue])
    // The tab already on screen gets no answer, as nothing changes: the prop rules again by then.
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { picked = nil }
  }
}

/// A ring going out from the button and fading, once, as `progress` runs from 0 to 1.
private struct Wave: ViewModifier, Animatable {
  var progress: CGFloat

  var animatableData: CGFloat {
    get { progress }
    set { progress = newValue }
  }

  func body(content: Content) -> some View {
    content
      .scaleEffect(1 + 0.7 * progress)
      .opacity(progress > 0 && progress < 1 ? Double(0.8 * (1 - progress)) : 0)
  }
}

/// A `GlassEffectContainer` where the system has Liquid Glass; the content as it is otherwise.
struct GlassGroup<Content: View>: View {
  var spacing: CGFloat
  @ViewBuilder var content: () -> Content

  var body: some View {
    #if compiler(>=6.2)
    if #available(iOS 26.0, *) {
      GlassEffectContainer(spacing: spacing) {
        content()
      }
    } else {
      content()
    }
    #else
    content()
    #endif
  }
}

extension View {
  /// Liquid Glass in a shape; a material where the system has no glass.
  @ViewBuilder
  fileprivate func barGlass<S: Shape>(in shape: S, tint: Color?) -> some View {
    #if compiler(>=6.2)
    if #available(iOS 26.0, *) {
      self.glassEffect(barGlassStyle(tint), in: shape)
    } else {
      self.solidBackground(in: shape, tint: tint)
    }
    #else
    self.solidBackground(in: shape, tint: tint)
    #endif
  }

  @ViewBuilder
  fileprivate func solidBackground<S: Shape>(in shape: S, tint: Color?) -> some View {
    if let tint {
      self.background(.ultraThinMaterial, in: shape).background(tint, in: shape)
    } else {
      self.background(.ultraThinMaterial, in: shape)
    }
  }
}

#if compiler(>=6.2)
@available(iOS 26.0, *)
private func barGlassStyle(_ tint: Color?) -> Glass {
  tint.map { Glass.regular.tint($0) } ?? Glass.regular
}
#endif
