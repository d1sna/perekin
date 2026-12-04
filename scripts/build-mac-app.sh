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
# Both processor families, so one download works on Apple silicon and Intel Macs.
for arch in arm64 x86_64; do
  swiftc -O -target $arch-apple-macos13.0 -o "$WORK/Perekin-$arch" "$SOURCE/App.swift" -framework Cocoa -framework WebKit
  swiftc -O -target $arch-apple-macos13.0 -parse-as-library -application-extension -module-name PerekinShare \
    -Xlinker -e -Xlinker _NSExtensionMain -o "$WORK/PerekinShare-$arch" "$SOURCE/Share.swift" -framework Cocoa
done
lipo -create "$WORK/Perekin-arm64" "$WORK/Perekin-x86_64" -output "$APP/Contents/MacOS/Perekin"

cp "$SOURCE/Share-Info.plist" "$SHARE/Contents/Info.plist"
lipo -create "$WORK/PerekinShare-arm64" "$WORK/PerekinShare-x86_64" -output "$SHARE/Contents/MacOS/PerekinShare"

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
# The archive the installer downloads from the release page.
ditto -c -k --keepParent "$APP" "$ROOT/dist/Perekin.zip"
echo "Built $APP"
