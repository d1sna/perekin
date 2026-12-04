#!/bin/bash
# Installs Perekin for Mac: curl -fsSL https://d1sna.github.io/perekin/install.sh | bash
# It downloads the app from the project's latest release into Applications, makes sure Node.js 20+
# is available for it (fetching a private copy from nodejs.org if the Mac has none) and opens the app.
set -euo pipefail

APP_URL="${PEREKIN_APP_URL:-https://github.com/d1sna/perekin/releases/latest/download/Perekin.zip}"
SUPPORT="$HOME/Library/Application Support/Perekin"
NODE_DIST="https://nodejs.org/dist/latest-v22.x"

say() { printf '\033[1m%s\033[0m\n' "$1"; }
fail() { printf 'Perekin: %s\n' "$1" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || fail "this installer is for macOS."
case "$(uname -m)" in
  arm64) ARCH=arm64 ;;
  x86_64) ARCH=x64 ;;
  *) fail "unsupported processor: $(uname -m)." ;;
esac

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say "Downloading Perekin…"
curl -fsSL "$APP_URL" -o "$WORK/Perekin.zip" || fail "could not download the app."
ditto -x -k "$WORK/Perekin.zip" "$WORK/app"
[ -d "$WORK/app/Perekin.app" ] || fail "the downloaded archive does not contain the app."

DEST="${PEREKIN_DEST:-/Applications}"
[ -w "$DEST" ] || DEST="$HOME/Applications"
mkdir -p "$DEST"
# A running copy is closed first, so its files can be replaced.
osascript -e 'tell application id "local.perekin" to quit' >/dev/null 2>&1 || true
rm -rf "$DEST/Perekin.app"
mv "$WORK/app/Perekin.app" "$DEST/Perekin.app"

# The app runs its server on Node.js. One that is already installed is used as is.
node_ok() { [ -x "$1" ] && "$1" -e 'process.exit(+process.versions.node.split(".")[0] >= 20 ? 0 : 1)' 2>/dev/null; }
NODE=""
for candidate in "$SUPPORT/node/bin/node" /opt/homebrew/bin/node /usr/local/bin/node "$(command -v node 2>/dev/null || true)"; do
  if [ -n "$candidate" ] && node_ok "$candidate"; then NODE="$candidate"; break; fi
done
if [ -z "$NODE" ]; then
  say "Downloading Node.js (the app needs it)…"
  LINE="$(curl -fsSL "$NODE_DIST/SHASUMS256.txt" | grep "darwin-$ARCH.tar.gz" | head -n 1)" || fail "could not find Node.js for this Mac."
  SUM="${LINE%% *}"
  FILE="${LINE##* }"
  curl -fsSL "$NODE_DIST/$FILE" -o "$WORK/node.tar.gz" || fail "could not download Node.js."
  [ "$(shasum -a 256 "$WORK/node.tar.gz" | cut -d ' ' -f 1)" = "$SUM" ] || fail "the Node.js download is damaged."
  rm -rf "$SUPPORT/node"
  mkdir -p "$SUPPORT/node"
  tar -xzf "$WORK/node.tar.gz" -C "$SUPPORT/node" --strip-components 1
fi

say "Perekin is installed in $DEST."
[ -n "${PEREKIN_NO_OPEN:-}" ] || open "$DEST/Perekin.app"
