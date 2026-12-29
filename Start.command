#!/bin/bash
# Double-click on a Mac to start the local review and open it in the browser.

cd "$(dirname "$0")" || exit 1
export PORT="${PORT:-3000}"
url="http://localhost:$PORT"

stop_with() {
  echo "$1"
  read -r -p "Press Enter to close."
  exit 1
}

is_running() {
  curl --silent --output /dev/null --max-time 2 "$url"
}

open_when_ready() {
  for _ in {1..60}; do
    if is_running; then
      open "$url"
      return
    fi
    sleep 0.5
  done
}

if is_running; then
  echo "A server is already running at $url."
  open "$url"
  exit 0
fi

command -v node >/dev/null 2>&1 \
  || stop_with "Node.js is not installed. Install version 24 from https://nodejs.org/ and try again."
node -e 'const [major, minor] = process.versions.node.split(".").map(Number);
  process.exit(major > 22 || (major === 22 && minor >= 13) ? 0 : 1);' \
  || stop_with "Node.js 22.13 or newer is required, but this is $(node --version). Install version 24 from https://nodejs.org/."

open_when_ready &
opener=$!
npm start
status=$?
kill "$opener" 2>/dev/null
# 130 means that the reviewer pressed Ctrl+C.
[ "$status" -eq 0 ] || [ "$status" -eq 130 ] || stop_with "The review server stopped unexpectedly. See the message above."
