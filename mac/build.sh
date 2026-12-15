#!/bin/bash
# Builds ZenBrain.app in mac/build. Optional first argument: your ZenBrain address, baked in as the default.
# Without it the app asks for the address on first launch.
set -euo pipefail
cd "$(dirname "$0")"
SERVER="${1:-}"
OUT=build/ZenBrain.app
rm -rf build && mkdir -p "$OUT/Contents/MacOS" "$OUT/Contents/Resources"
swiftc -O -o "$OUT/Contents/MacOS/ZenBrain" ZenBrainApp.swift -framework Cocoa -framework WebKit -framework Security
cp AppIcon.icns "$OUT/Contents/Resources/AppIcon.icns"
cat > "$OUT/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>ZenBrain</string>
  <key>CFBundleDisplayName</key><string>ZenBrain</string>
  <key>CFBundleIdentifier</key><string>app.zenbrain.mac</string>
  <key>CFBundleExecutable</key><string>ZenBrain</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.3</string>
  <key>CFBundleVersion</key><string>3</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>ZBServerURL</key><string>${SERVER}</string>
</dict></plist>
PLIST
xattr -cr "$OUT"
codesign --force --deep --sign - "$OUT"
echo "Built $PWD/$OUT"
