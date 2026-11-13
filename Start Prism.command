#!/bin/bash
# Double-click to start Prism on macOS from source.
# First launch sets up a private Python environment (a few seconds); later launches are quick.
set -e
cd "$(dirname "$0")"

find_python() {
  for p in python3.13 python3.12 python3.11 python3.10 python3 /opt/homebrew/bin/python3 /usr/local/bin/python3; do
    if command -v "$p" >/dev/null 2>&1 && "$p" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' 2>/dev/null; then
      echo "$p"; return 0
    fi
  done
  return 1
}

if [ ! -x .venv/bin/python ]; then
  PY=$(find_python) || { echo "Prism needs Python 3.10 or newer: https://www.python.org/downloads/macos/"; exit 1; }
  echo "Setting up Prism (first launch only)…"
  "$PY" -m venv .venv
  .venv/bin/python -m pip install --quiet --upgrade pip
  .venv/bin/python -m pip install --quiet -r requirements.txt
fi

exec .venv/bin/python prism_app.py "$@"
