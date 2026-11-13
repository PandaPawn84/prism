#!/bin/bash
# Build a stand-alone Prism.app (run this on a Mac).
# Result: dist/Prism.app — drag it to Applications. Not code-signed: the first
# time, allow it in System Settings → Privacy & Security → Open Anyway.
set -e
cd "$(dirname "$0")"
[ -x .venv/bin/python ] || ./"Start Prism.command" --version
.venv/bin/python -m pip install --quiet "pyinstaller>=6.10"

# App icon from assets/icon.png
rm -rf build/Prism.iconset && mkdir -p build/Prism.iconset
for s in 16 32 128 256 512; do
  sips -z $s $s assets/icon.png --out build/Prism.iconset/icon_${s}x${s}.png >/dev/null
  sips -z $((s*2)) $((s*2)) assets/icon.png --out build/Prism.iconset/icon_${s}x${s}@2x.png >/dev/null
done
iconutil -c icns build/Prism.iconset -o build/Prism.icns

.venv/bin/pyinstaller --noconfirm --windowed --name Prism \
  --icon build/Prism.icns \
  --osx-bundle-identifier app.prism.quizbowl \
  --add-data "web:web" \
  --collect-submodules webview \
  prism_app.py

/usr/libexec/PlistBuddy -c "Add :NSHighResolutionCapable bool true" dist/Prism.app/Contents/Info.plist 2>/dev/null || true
echo
echo "Done: dist/Prism.app"
