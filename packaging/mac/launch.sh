#!/bin/zsh
# Helper for the Mac app: launch.sh <port> start | show [if-closed] | share <path> | stop
PORT="$1"; ACTION="$2"; ARG="$3"
DIR="${0:A:h}"
STATE="$HOME/Library/Application Support/AnyDrop"
URL="http://127.0.0.1:$PORT"
mkdir -p "$STATE"

find_node() {
  local candidate
  for candidate in /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.volta/bin/node"; do
    [ -x "$candidate" ] && { echo "$candidate"; return; }
  done
  # Version managers put node on the PATH of an interactive login shell only.
  /bin/zsh -lic 'command -v node' 2>/dev/null | tail -n 1
}
up() { curl -fs -m 1 "$URL/alive" >/dev/null 2>&1; }

case "$ACTION" in
start)
  up && exit 0
  NODE="$(find_node)"
  if [ ! -x "$NODE" ] || ! "$NODE" -e 'process.exit(+process.versions.node.split(".")[0] >= 20 ? 0 : 1)'; then
    echo "Node.js 20 or newer is required. Install it from https://nodejs.org and open the app again." >&2
    exit 1
  fi
  PORT="$PORT" nohup "$NODE" "$DIR/server/bidirectional/mobile-server.cjs" >"$STATE/server.log" 2>&1 </dev/null &
  SERVER=$!
  echo "$SERVER" >"$STATE/server.pid"
  for attempt in {1..50}; do
    up && exit 0
    kill -0 "$SERVER" 2>/dev/null || break
    sleep 0.1
  done
  rm -f "$STATE/server.pid"
  echo "The server did not start. $(tail -n 2 "$STATE/server.log")" >&2
  exit 1
  ;;
show)
  # After a file is dropped on the icon, an already open page shows it by itself.
  if [ "$ARG" = "if-closed" ] && curl -fs -m 1 "$URL/alive" | grep -q '"ui":true'; then exit 0; fi
  if [ -d "/Applications/Google Chrome.app" ]; then
    open -na "Google Chrome" --args --app="$URL/"
  else
    open "$URL/"
  fi
  ;;
share)
  "$(find_node)" "$DIR/share.cjs" "$URL" "$ARG"
  ;;
stop)
  [ -f "$STATE/server.pid" ] && kill "$(cat "$STATE/server.pid")" 2>/dev/null
  rm -f "$STATE/server.pid"
  ;;
esac
