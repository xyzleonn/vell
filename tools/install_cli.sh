#!/bin/sh
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
target="$root/tools/vell_cli.py"
bin_dir="$HOME/.local/bin"
link="$bin_dir/vell"
comp_dir="$HOME/.zsh/completions"

chmod +x "$target"
mkdir -p "$bin_dir" "$comp_dir"

if [ -e "$link" ] && [ ! -L "$link" ]; then
    printf 'A non-symlink file already exists at %s.\n' "$link" >&2
    exit 1
fi

ln -sfn "$target" "$link"
"$target" completion zsh > "$comp_dir/_vell"

printf 'Installed vell CLI at %s\n' "$link"
printf 'Installed zsh completion at %s/_vell\n' "$comp_dir"
