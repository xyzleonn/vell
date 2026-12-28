#!/bin/sh
# Update a Linux checkout: build the latest commits aside, then switch the checkout and its program together.
# If anything fails, both stay as they were.
set -eu
cd "$(dirname "$0")"
git fetch --quiet
new=$(git rev-parse '@{u}')
if ! git diff --quiet HEAD --; then
    echo 'This checkout has changed files. Commit or stash them, then update again.' >&2
    exit 1
fi
if ! git merge-base --is-ancestor HEAD "$new"; then
    echo 'This checkout has commits of its own. Push or rebase them, then update again.' >&2
    exit 1
fi
mkdir -p build
stage=$(mktemp -d "$PWD/build/update.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
trap 'exit 1' HUP INT TERM
git archive "$new" | tar -x -C "$stage"
"$stage/build.sh"
git merge --quiet --ff-only "$new"
# A running Vell keeps the old file; writing into it would fail.
mv -f -- "$stage/build/blood-workspace" build/blood-workspace
printf '%s\n%s\n' "$new" "$PWD" > build/source.txt
echo "Vell $(git rev-parse --short HEAD) is ready. Quit and reopen Vell to use it."
