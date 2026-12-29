#!/bin/sh
# Update a Linux checkout: build the latest commits aside, then switch the checkout and its program together.
# If anything fails, both stay as they were.
set -eu
cd "$(dirname "$0")"
git fetch --quiet
new=$(git rev-parse '@{u}')
old=$(git rev-parse HEAD)
if ! git merge-base --is-ancestor HEAD "$new"; then
    echo 'This checkout has commits of its own. Push or rebase them, then update again.' >&2
    exit 1
fi
mkdir -p build
stage=$(mktemp -d "$PWD/build/update.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
trap 'exit 1' HUP INT TERM
# Include tracked local work in the build without stashing or touching the index.
snapshot() {
    git diff --binary --no-ext-diff --no-textconv --no-renames "$old" --
}
snapshot > "$stage/local.patch"
mkdir "$stage/src"
git archive -o "$stage/source.tar" "$new"
tar -xf "$stage/source.tar" -C "$stage/src"
if [ -s "$stage/local.patch" ]; then
    # Run outside the checkout's Git context, even though stage lives under build/.
    if ! (cd "$stage/src" && GIT_CEILING_DIRECTORIES="$stage" git apply --whitespace=nowarn "$stage/local.patch"); then
        echo 'Update conflicts with locally changed files. Resolve the overlap and retry.' >&2
        exit 1
    fi
fi
"$stage/src/build.sh"
test -f "$stage/src/build/blood-workspace" || { echo 'Build produced no program.' >&2; exit 1; }
snapshot > "$stage/current.patch"
if [ "$(git rev-parse HEAD)" != "$old" ] || ! cmp -s "$stage/local.patch" "$stage/current.patch"; then
    echo 'Checkout changed during the build. Retry the update.' >&2
    exit 1
fi
# Git refuses overlapping edits and untracked files in the way.
git merge --quiet --ff-only --no-overwrite-ignore "$new"
# A running Vell keeps the old file; writing into it would fail.
mv -f -- "$stage/src/build/blood-workspace" build/blood-workspace
printf '%s\n%s\n' "$new" "$PWD" > build/source.txt
echo "Vell $(git rev-parse --short HEAD) is ready. Quit and reopen Vell to use it."
