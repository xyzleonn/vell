#!/bin/sh
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
target="$root/tools/vell_cli.py"
bin_dir="$HOME/.local/bin"
name="${VELL_CLI_NAME:-vell}"
link="$bin_dir/$name"

chmod +x "$target"
mkdir -p "$bin_dir"

# On Linux, ./install.sh view2 installs ~/.local/bin/vell -> run.sh for the desktop launcher.
# Avoid clobbering the GUI launcher when installing the terminal CLI.
if [ -z "${VELL_CLI_NAME:-}" ] && [ -L "$link" ] && [ "$(readlink -- "$link" || true)" = "$root/run.sh" ]; then
    name="vell-cli"
    link="$bin_dir/$name"
    printf 'Keeping desktop launcher at %s/vell; installing CLI as %s.\n' "$bin_dir" "$link"
fi

if [ -e "$link" ] && [ ! -L "$link" ]; then
    printf 'A non-symlink file already exists at %s.\n' "$link" >&2
    exit 1
fi

ln -sfn "$target" "$link"
printf 'Installed vell CLI at %s\n' "$link"

if [ -d "$HOME/.zsh" ] || command -v zsh >/dev/null 2>&1; then
    comp_dir="$HOME/.zsh/completions"
    mkdir -p "$comp_dir"
    "$target" completion zsh > "$comp_dir/_$name"
    printf 'Installed zsh completion at %s/_%s\n' "$comp_dir" "$name"
fi

fish_dir="${XDG_CONFIG_HOME:-$HOME/.config}/fish/completions"
if [ -d "${XDG_CONFIG_HOME:-$HOME/.config}/fish" ] || command -v fish >/dev/null 2>&1; then
    mkdir -p "$fish_dir"
    "$target" completion fish | sed "s/complete -c vell /complete -c $name /g" > "$fish_dir/$name.fish"
    printf 'Installed fish completion at %s/%s.fish\n' "$fish_dir" "$name"
fi
