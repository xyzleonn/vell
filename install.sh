#!/bin/sh
set -eu

root=$(dirname -- "$(readlink -f -- "$0")")
case "${1:-view}" in
    view) id=bloodline name=Bloodline icon="$root/blood-workspace.svg" ;;
    view2) id=vell name=Vell icon="$root/macos/vell-tile.svg" ;;
    *) echo "Usage: $0 [view|view2]" >&2; exit 2 ;;
esac
launcher="$HOME/.local/bin/$id"
legacy_launcher="$HOME/.local/bin/blood-workspace"
applications="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
desktop="$applications/$id.desktop"
legacy_desktop="$applications/blood-workspace.desktop"

if { [ -e "$launcher" ] || [ -L "$launcher" ]; } &&
    [ "$(readlink -- "$launcher" || true)" != "$root/run.sh" ]; then
    printf 'A different command already exists at %s.\n' "$launcher" >&2
    exit 1
fi

if [ -L "$desktop" ] || { [ -e "$desktop" ] &&
    ! grep -Fxq 'X-Bloodline-Managed=true' "$desktop" &&
    ! grep -Fxq 'X-BloodWorkspace-Managed=true' "$desktop"; }; then
    printf 'A different launcher already exists at %s.\n' "$desktop" >&2
    exit 1
fi

"$root/build.sh"
mkdir -p -- "$(dirname -- "$launcher")" "$applications"

# Desktop Exec has its own quoting rules. The desktop entry also treats % as a field code.
quoted_launcher=$(printf '%s' "$launcher" | sed 's/\\/\\\\\\\\/g; s/["`$]/\\\\&/g; s/%/%%/g')
stage_dir=$(mktemp -d "$applications/.$id.XXXXXX")
staged="$stage_dir/$id.desktop"
trap 'rm -f -- "$staged"; rmdir "$stage_dir"' EXIT
# A signal must end the installation, not only its cleanup.
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
cat > "$staged" <<EOF
[Desktop Entry]
Type=Application
Name=$name
Comment=Work with coding agents and a project terminal
Exec="$quoted_launcher"
TryExec=$launcher
Icon=$icon
Terminal=false
StartupWMClass=$id
Categories=Development;IDE;
X-Bloodline-Managed=true
EOF

if command -v desktop-file-validate >/dev/null 2>&1; then
    desktop-file-validate "$staged"
fi
if [ ! -L "$launcher" ]; then
    ln -s -- "$root/run.sh" "$launcher"
fi
# Keep legacy blood-workspace CLI command working if it points at this repo
if [ -L "$legacy_launcher" ] && [ "$(readlink -- "$legacy_launcher" || true)" = "$root/run.sh" ]; then
    ln -sfn -- "$root/run.sh" "$legacy_launcher"
fi
chmod 644 "$staged"
mv -f -- "$staged" "$desktop"

# Remove old managed Blood Workspace desktop entry so there are no duplicates
if [ -f "$legacy_desktop" ] && grep -Fxq 'X-BloodWorkspace-Managed=true' "$legacy_desktop"; then
    rm -f -- "$legacy_desktop"
fi

if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$applications" >/dev/null 2>&1 || true
fi

printf 'Installed %s and the %s app launcher.\n' "$id" "$name"
