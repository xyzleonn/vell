#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
clang -fobjc-arc -framework Cocoa -framework WebKit -framework AVFoundation \
    tests/provider_lines.m web.c $(pkg-config --cflags --libs libsoup-3.0 json-glib-1.0) -o "$tmp/test"
XDG_CACHE_HOME="$tmp" "$tmp/test" < "${1:-/dev/null}"
