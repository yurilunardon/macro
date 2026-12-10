/**
 * The rest between sets on the Lock Screen and in the Dynamic Island, built by
 * @bacons/apple-targets as a widget extension. Plain SwiftUI: no app group, no shared storage,
 * since SideStore renames app groups when it signs the app. Everything the widget shows comes
 * with the activity itself (see modules/rest-activity).
 * @type {import('@bacons/apple-targets/app.plugin').Config}
 */
module.exports = {
  type: 'widget',
  // Not RestActivity: that is the app's module (modules/rest-activity), and two Swift modules of one
  // name in the build clash.
  name: 'RestWidget',
  displayName: 'Fuel',
  bundleIdentifier: '.restactivity',
  // 18: the Apple Watch's own layout (supplementalActivityFamilies).
  deploymentTarget: '18.0',
  frameworks: ['SwiftUI', 'WidgetKit', 'ActivityKit'],
};
