#!/bin/sh
set -eu
cd "$(dirname "$0")"
pkg-config --exists gtk+-3.0 webkit2gtk-4.1 json-glib-1.0 libsoup-3.0 || {
    echo 'Install the GTK 3, WebKitGTK 4.1, libsoup 3 and JSON-GLib development packages.' >&2
    exit 1
}
mkdir -p build
export BLOOD_WORKSPACE_CLANG="${BLOOD_WORKSPACE_CLANG:-clang}"
export BLOOD_CC="$PWD/gtk-cc"
export XDG_CACHE_HOME="${XDG_CACHE_HOME:-${TMPDIR:-/tmp}/blood-workspace-$(id -u)}"
blood pkg fetch
blood build workbench.main --release -o build/blood-workspace
# The commit and checkout this was built from, for the updater in Settings.
if commit=$(git rev-parse HEAD 2>/dev/null); then printf '%s\n%s\n' "$commit" "$PWD" > build/source.txt; fi
