#!/usr/bin/env bash
# Builds an unsigned build/Macro.ipa on a Mac. SideStore signs it with your Apple ID when it
# installs it, so no paid developer account is needed.
# Requirements: macOS, Xcode (opened once to accept the licence), CocoaPods, Node.js.
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$(pwd)"
BUILD="$ROOT/build"
SCHEME="Macro"
LOG="$BUILD/xcodebuild.log"

if [[ "$(uname)" != "Darwin" ]]; then
  echo "Serve un Mac con Xcode." >&2
  exit 1
fi
command -v xcodebuild >/dev/null || { echo "xcodebuild non trovato: installa Xcode dall'App Store e aprilo una volta." >&2; exit 1; }
command -v pod >/dev/null || { echo "CocoaPods non trovato: installalo con 'brew install cocoapods'." >&2; exit 1; }
# Expo's ExpoModulesJSI package needs Swift 6.2 and the tab bar uses iOS 26 Liquid Glass.
XCODE="$(xcodebuild -version)"
XCODE="${XCODE%%$'\n'*}"
XCODE_MAJOR="$(sed -E 's/^Xcode ([0-9]+).*/\1/' <<<"$XCODE")"
if [[ ! "$XCODE_MAJOR" =~ ^[0-9]+$ ]] || (( XCODE_MAJOR < 26 )); then
  echo "Serve Xcode 26 o successivo: c'è $XCODE in $(xcode-select -p). Aggiornalo dall'App Store, aprilo una volta e riprova." >&2
  exit 1
fi

echo "› Installo le dipendenze"
npm install

echo "› Genero il progetto Xcode"
npx expo prebuild --platform ios --clean

rm -rf "$BUILD"
mkdir -p "$BUILD"

echo "› Compilo (qualche minuto; log completo in $LOG)"
if ! xcodebuild \
  -workspace "ios/$SCHEME.xcworkspace" \
  -scheme "$SCHEME" \
  -configuration Release \
  -sdk iphoneos \
  -destination 'generic/platform=iOS' \
  -archivePath "$BUILD/$SCHEME.xcarchive" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" \
  archive >"$LOG" 2>&1; then
  echo "Compilazione fallita. Errori nel log:" >&2
  grep -E "error:|\[ExpoModulesJSI\]" "$LOG" | tail -n 40 >&2 || tail -n 40 "$LOG" >&2
  exit 1
fi

echo "› Impacchetto l'IPA"
mkdir -p "$BUILD/Payload"
cp -R "$BUILD/$SCHEME.xcarchive/Products/Applications/$SCHEME.app" "$BUILD/Payload/"
# The app is built unsigned; SideStore signs it, asking Apple for the capabilities the binary
# declares. A fake signature with the entitlements is how it declares them (HealthKit above all).
ENTITLEMENTS="ios/$SCHEME/$SCHEME.entitlements"
if [[ -f "$ENTITLEMENTS" ]]; then
  if command -v ldid >/dev/null; then
    ldid -S"$ENTITLEMENTS" "$BUILD/Payload/$SCHEME.app/$SCHEME"
    echo "› Permessi dichiarati: $(ldid -e "$BUILD/Payload/$SCHEME.app/$SCHEME" | grep -o 'com.apple.developer.[a-z.-]*' | tr '\n' ' ')"
  else
    echo "Manca ldid ('brew install ldid'): l'IPA non dichiara i permessi, SideStore non chiederà Salute." >&2
    exit 1
  fi
fi
(cd "$BUILD" && zip -qry "$SCHEME.ipa" Payload)
rm -rf "$BUILD/Payload"

echo "Fatto: $BUILD/$SCHEME.ipa"
