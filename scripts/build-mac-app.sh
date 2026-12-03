#!/bin/zsh
# Builds dist/AnyDrop.app, a Dock app around the local server.
# It uses the Node.js installed on the Mac. Run: npm run build:app
set -e
ROOT="${0:A:h:h}"
APP="$ROOT/dist/AnyDrop.app"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

rm -rf "$APP"
mkdir -p "$ROOT/dist"
# -s keeps the app running after launch, so it stays in the Dock while the server is up.
osacompile -s -o "$APP" "$ROOT/packaging/mac/app.applescript"

RESOURCES="$APP/Contents/Resources"
mkdir -p "$RESOURCES/server"
cp -R "$ROOT/bidirectional" "$ROOT/vendor" "$RESOURCES/server/"
rm -f "$RESOURCES/server/bidirectional/dev.cjs"
cp "$ROOT/packaging/mac/launch.sh" "$ROOT/packaging/mac/share.cjs" "$RESOURCES/"
chmod +x "$RESOURCES/launch.sh"

# Icon: render the SVG once, then let macOS build every size.
qlmanage -t -s 1024 -o "$WORK" "$ROOT/packaging/mac/icon.svg" >/dev/null 2>&1
ICONSET="$WORK/icon.iconset"
mkdir "$ICONSET"
for size in 16 32 128 256 512; do
  sips -z $size $size "$WORK/icon.svg.png" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null
  sips -z $((size*2)) $((size*2)) "$WORK/icon.svg.png" --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null
done
PLIST="$APP/Contents/Info.plist"
# An app that accepts dropped files is built as a "droplet", with its own icon file name.
ICON_NAME="$(plutil -extract CFBundleIconFile raw "$PLIST")"
iconutil -c icns "$ICONSET" -o "$RESOURCES/${ICON_NAME%.icns}.icns"
rm -f "$RESOURCES/Assets.car"

plutil -replace CFBundleName -string "AnyDrop" "$PLIST"
plutil -replace CFBundleIdentifier -string "local.anydrop" "$PLIST"
plutil -replace CFBundleShortVersionString -string "1.0" "$PLIST"
plutil -remove CFBundleIconName "$PLIST" 2>/dev/null || true

codesign --force --deep --sign - "$APP" >/dev/null 2>&1
touch "$APP"
echo "Built $APP"
