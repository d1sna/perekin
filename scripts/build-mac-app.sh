#!/bin/zsh
# Builds dist/Perekin.app: a native window around the local server plus a Share menu extension.
# Needs the Xcode Command Line Tools (swiftc); the app uses the Node.js installed on the Mac.
# Run: npm run build:app
set -e
ROOT="${0:A:h:h}"
SOURCE="$ROOT/packaging/mac"
APP="$ROOT/dist/Perekin.app"
SHARE="$APP/Contents/PlugIns/PerekinShare.appex"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/server" "$SHARE/Contents/MacOS"

cp "$SOURCE/Info.plist" "$APP/Contents/Info.plist"
swiftc -O -o "$APP/Contents/MacOS/Perekin" "$SOURCE/App.swift" -framework Cocoa -framework WebKit

cp "$SOURCE/Share-Info.plist" "$SHARE/Contents/Info.plist"
# An extension has no main of its own: the system entry point loads the principal class.
swiftc -O -parse-as-library -application-extension -module-name PerekinShare \
  -Xlinker -e -Xlinker _NSExtensionMain \
  -o "$SHARE/Contents/MacOS/PerekinShare" "$SOURCE/Share.swift" -framework Cocoa

cp -R "$ROOT/bidirectional" "$ROOT/vendor" "$APP/Contents/Resources/server/"
rm -f "$APP/Contents/Resources/server/bidirectional/dev.cjs"

# Icon: render the SVG once with a transparent background, then let macOS build every size.
swift "$SOURCE/render-icon.swift" "$SOURCE/icon.svg" "$WORK/icon.svg.png" 1024
ICONSET="$WORK/AppIcon.iconset"
mkdir "$ICONSET"
for size in 16 32 128 256 512; do
  sips -z $size $size "$WORK/icon.svg.png" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null
  sips -z $((size*2)) $((size*2)) "$WORK/icon.svg.png" --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"

# Extensions must be sandboxed and signed; an ad-hoc signature is enough on the Mac that built the app.
codesign --force --sign - --entitlements "$SOURCE/Share.entitlements" "$SHARE"
codesign --force --sign - "$APP"
touch "$APP"
echo "Built $APP"
