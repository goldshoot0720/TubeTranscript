#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
obj="$root/desktop/obj"
mkdir -p "$root/dist"
stage=$(mktemp -d "$root/dist/.build.XXXXXX")
trap 'rm -rf "$stage"' EXIT
bundle="$stage/TubeTranscript.app"
out="$bundle/Contents"
case "$(uname -m)" in
  arm64) rid=osx-arm64 ;;
  x86_64) rid=osx-x64 ;;
  *) echo "不支援的 Mac 架構"; exit 1 ;;
esac
mkdir -p "$obj" "$out/MacOS" "$out/Resources/service" "$obj/TubeTranscript.iconset"
python_cmd="${PYTHON:-python3}"
py_version=$("$python_cmd" -c 'import platform; print(platform.python_version())')
build_env="$obj/python-$py_version"
if [[ ! -x "$build_env/bin/python" ]]; then
  "$python_cmd" -m venv "$build_env"
fi
py="$build_env/bin/python"
"$py" -m pip install --disable-pip-version-check -q -r requirements.txt 'pyinstaller>=6,<7'
"$py" -m PyInstaller --noconfirm --onefile --name transcript-service \
  --paths "$root" --add-data "$root/static:static" \
  --hidden-import uvicorn.loops.asyncio --hidden-import uvicorn.protocols.http.h11_impl \
  --hidden-import uvicorn.lifespan.on --workpath "$obj/freeze-$py_version" --specpath "$obj" \
  --distpath "$obj/service" desktop/service.py
cp "$obj/service/transcript-service" "$out/Resources/service/"
dotnet publish desktop/TubeTranscript.csproj -c Release -r "$rid" --self-contained true \
  -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=None -o "$obj/publish"
cp "$obj/publish/TubeTranscript" "$out/MacOS/"
cp "$obj/publish/libTranscriptPlayer.dylib" "$out/MacOS/"
cp desktop/Mac/Info.plist "$out/"
min_os=$("$py" -c 'import sysconfig; v=sysconfig.get_config_var("MACOSX_DEPLOYMENT_TARGET") or "14.0"; print(max("14.0",v,key=lambda n:tuple(map(int,n.split(".")))))')
/usr/libexec/PlistBuddy -c "Set :LSMinimumSystemVersion $min_os" "$out/Info.plist"
xcrun swift desktop/Mac/make-icon.swift "$obj/TubeTranscript.iconset"
iconutil -c icns "$obj/TubeTranscript.iconset" -o "$out/Resources/TubeTranscript.icns"
codesign --force --sign - "$out/Resources/service/transcript-service"
codesign --force --sign - "$out/MacOS/libTranscriptPlayer.dylib"
codesign --force --sign - "$bundle"
codesign --verify --deep --strict "$bundle"
# Swap whole bundles so open processes retain their original mapped binaries.
"$py" - "$bundle" "$root/dist/TubeTranscript.app" <<'PYTHON'
import ctypes
import os
import sys
src, dst = map(os.fsencode, sys.argv[1:])
if os.path.exists(dst):
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.renamex_np(src, dst, 2):  # RENAME_SWAP on Darwin
        raise OSError(ctypes.get_errno(), "無法替換 App")
else:
    os.rename(src, dst)
PYTHON
echo "$root/dist/TubeTranscript.app"
