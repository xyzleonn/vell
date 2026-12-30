#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
name=Bloodline
case "${1:-view}" in
    view) ;;
    view2) name="Vell" ;;
    *) echo "Usage: $0 [view|view2]" >&2; exit 2 ;;
esac
dest=${DESTDIR:-$HOME/Applications}
if [ -e "$dest/$name.app" ]; then echo "$name already installed"; exit 1; fi
export BLOOD_CC="$PWD/macos/cc"
version=$(sed -n 's/^ *toolchain: "\(.*\)"$/\1/p' package.blood)
blood=${BLOOD:-$HOME/.blood/toolchains/bloodline-$version/blood}
if ! command -v "$blood" >/dev/null; then
    echo "Blood $version is missing. Download it from https://github.com/anomalyco/blood/releases/tag/v$version and extract it into ~/.blood/toolchains/bloodline-$version, or set BLOOD to its executable." >&2
    exit 1
fi
mkdir -p build
"$blood" pkg fetch
"$blood" build workbench.main --release -o build/blood-workspace
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
app="$stage/$name.app"
res="$app/Contents/Resources"
mkdir -p "$res" "$app/Contents/MacOS" "$stage/AppIcon.iconset"
cp build/blood-workspace "$app/Contents/MacOS/$name"
cp -R view view2 remote tools .agents .claude "$res/"
cp macos/Info.plist "$app/Contents/"
# macOS wants plain numbers here; Settings shows the full version.
release=$(sed -n 's/^priv const VELL_VERSION: str = "\([0-9.]*\).*"$/\1/p' updater.blood)
if [ -z "$release" ]; then echo "No version found in updater.blood." >&2; exit 1; fi
plutil -insert CFBundleShortVersionString -string "$release" "$app/Contents/Info.plist"
# The commit and checkout the app was built from, so that it can update itself.
if commit=$(git rev-parse HEAD 2>/dev/null); then printf '%s\n%s\n' "$commit" "$PWD" > "$res/source.txt"; fi
icon=blood-workspace.svg
if [ "$name" = "Vell" ]; then
    plist="$app/Contents/Info.plist"
    plutil -replace CFBundleExecutable -string "$name" "$plist"
    plutil -insert CFBundleDisplayName -string "$name" "$plist"
    plutil -replace CFBundleName -string "$name" "$plist"
    plutil -replace CFBundleIdentifier -string com.xyzleonn.bloodline.view2 "$plist"
    plutil -insert BloodlineView -string view2 "$plist"
    plutil -insert NSMicrophoneUsageDescription -string "Record dictation for your prompt. Speech is transcribed locally on this Mac." "$plist"
    icon=macos/vell-tile.svg
fi
sips -s format png -Z 1024 "$icon" --out "$stage/icon.png" >/dev/null
for n in 16 32 128 256 512; do
    for scale in 1 2; do
        suffix=''
        if [ "$scale" = 2 ]; then suffix='@2x'; fi
        sips -Z "$((n*scale))" "$stage/icon.png" --out "$stage/AppIcon.iconset/icon_${n}x${n}${suffix}.png" >/dev/null
    done
done
iconutil -c icns "$stage/AppIcon.iconset" -o "$res/AppIcon.icns"
# BUNDLE_LIBS=1 copies the Homebrew libraries in, for an app that runs on a Mac without Homebrew.
if [ "${BUNDLE_LIBS:-}" = 1 ]; then python3 -I macos/bundle_libs.py "$app" "$name"; fi
xattr -cr "$app"
codesign --force -s - "$app"
codesign --verify --strict "$app"
mkdir -p "$dest"
mv "$app" "$dest/"
