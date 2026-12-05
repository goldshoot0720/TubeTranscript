#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
./desktop/build-macos.sh
bundle="$PWD/dist/TubeTranscript.app"
version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$bundle/Contents/Info.plist")
min_os=$(/usr/libexec/PlistBuddy -c 'Print :LSMinimumSystemVersion' "$bundle/Contents/Info.plist")
base="TubeTranscript-$version-macos-$(uname -m)"
stage=$(mktemp -d "$PWD/dist/.package.XXXXXX")
trap 'rm -rf "$stage"' EXIT

ditto -c -k --keepParent --norsrc --noextattr "$bundle" "$stage/$base.zip"
digest=$(shasum -a 256 "$stage/$base.zip" | cut -d' ' -f1)
xcrun clang "-mmacosx-version-min=$min_os" -Os -fobjc-arc -framework AppKit -framework Foundation \
  "-DPACKAGE_ID=\"$digest\"" desktop/Mac/Standalone.m \
  -Xlinker -sectcreate -Xlinker __DATA_CONST -Xlinker __appzip -Xlinker "$stage/$base.zip" \
  -o "$stage/TubeTranscript"
codesign --force --sign - "$stage/TubeTranscript"
codesign --verify --strict "$stage/TubeTranscript"
xcrun swift - "$stage/TubeTranscript" "$bundle/Contents/Resources/TubeTranscript.icns" <<'SWIFT'
import AppKit
guard let icon = NSImage(contentsOfFile: CommandLine.arguments[2]),
      NSWorkspace.shared.setIcon(icon, forFile: CommandLine.arguments[1], options: []) else { exit(1) }
SWIFT
# Finder stores custom file icons in a resource fork outside the signed Mach-O.
codesign --verify "$stage/TubeTranscript"
ditto -c -k --sequesterRsrc "$stage/TubeTranscript" "$stage/$base-standalone.zip"
for file in "$base.zip" "$base-standalone.zip" TubeTranscript; do
  mv -f "$stage/$file" "$PWD/dist/$file"
done
