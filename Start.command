#!/bin/bash
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Install Node.js 24 from https://nodejs.org/ and try again."
  read -r -p "Press Enter to close."
  exit 1
fi
echo "Open http://localhost:3000 in your browser."
npm start
