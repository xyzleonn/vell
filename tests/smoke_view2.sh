#!/bin/sh
# Drives the rebuilt interface (view2) through its real controls, against the provider fixtures.
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
scratch=$(mktemp -d)
server=
trap 'rm -rf -- "$scratch"; [ -z "$server" ] || kill "$server" 2>/dev/null' EXIT HUP INT TERM
# Two pages for the browser tab, the first one moving on by itself.
mkdir "$scratch/site"
printf '<meta http-equiv="refresh" content="3;url=next.html">start\n' > "$scratch/site/start.html"
printf 'next page<script>console.error("fixture error")</script><form onsubmit="event.preventDefault();o.textContent=q.value"><input id=q aria-label=Name><button>Say</button></form><p id=o></p>\n' > "$scratch/site/next.html"
python3 -I -m http.server 8479 --bind 127.0.0.2 --directory "$scratch/site" >/dev/null 2>&1 &
server=$!
mkdir "$scratch/a" "$scratch/b" "$scratch/bin" "$scratch/home"
export HOME="$scratch/home"
# One reply, logged twice the way Claude Code does it, for the usage page.
mkdir -p "$HOME/.claude/projects/fixture"
for _ in 1 2; do
    printf '{"type":"assistant","timestamp":"%s","message":{"id":"m1","model":"fixture-opus","usage":{"input_tokens":200,"cache_read_input_tokens":800,"output_tokens":500}}}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
done > "$HOME/.claude/projects/fixture/log.jsonl"
cp -rL "$root/view2" "$scratch/view"
cp "$root/tests/smoke_view2.js" "$scratch/view/smoke.js"
sed -i '/<script defer src="panels.js"/a\  <script defer src="smoke.js"></script>' "$scratch/view/index.html"
for agent in codex claude agy; do ln -s "$root/tests/provider.py" "$scratch/bin/$agent"; done
cat > "$scratch/bin/gh" <<'GH'
#!/bin/sh
if [ "$1" = pr ]; then
    printf '[{"number":12,"title":"Keep drafts","body":"","headRefName":"drafts","isDraft":true,"url":"https://example.invalid/12"}]'
    exit 0
fi
if [ "$1 $2" = "api user" ]; then
    printf '{"login":"fixture-octo"}'
    exit 0
fi
if [ "$1 $2" = "api --paginate" ]; then
    printf '{"full_name":"fixture/atlas","description":"Maps","private":true}\n'
    exit 0
fi
printf '[{"number":7,"title":"Drafts vanish","body":"Steps **here**","labels":[{"name":"bug"}],"url":"https://example.invalid/7"}]'
GH
chmod +x "$scratch/bin/gh"
for program in paplay pw-play notify-send; do
    printf '#!/bin/sh\necho "$0 $*" >> "$HOME/alerts"\n' > "$scratch/bin/$program"
    chmod +x "$scratch/bin/$program"
done
echo 0 > "$HOME/codex_readings"
# A microphone and a speech model that exist only here. The engine looks in ~/.local/bin before /usr/bin.
mkdir -p "$HOME/.local/bin" "$HOME/.local/share/whisper"
printf '#!/bin/sh\nfor last; do :; done\necho RIFF > "$last"\nexec sleep 60\n' > "$HOME/.local/bin/pw-record"
printf '#!/bin/sh\nwhile [ "$1" != -f ]; do shift; done\necho "[BLANK_AUDIO] hello from the microphone" > "$2.txt"\n' > "$HOME/.local/bin/whisper-cli"
chmod +x "$HOME/.local/bin/pw-record" "$HOME/.local/bin/whisper-cli"
: > "$HOME/.local/share/whisper/ggml-base.bin"
for project in a b; do
    folder="$scratch/$project"
    printf 'Original behavior.\n' > "$folder/main.txt"
    printf 'Old file that will be removed.\n' > "$folder/removed.txt"
    cp "$root/view/icon-180.png" "$folder/preview.png"
    git -C "$folder" init -q
    git -C "$folder" config user.name Fixture
    git -C "$folder" config user.email fixture@example.invalid
    git -C "$folder" add .
    git -C "$folder" commit -qm base
done
export PATH="$scratch/bin:$PATH"
export BLOODLINE_HOME="$root" BLOOD_WORKSPACE_SMOKE=1 BLOOD_WORKSPACE_STATE="$scratch/state" SHELL=/bin/sh
binary=${BLOOD_WORKSPACE_BINARY:-$root/build/blood-workspace}
timeout 60s "$binary" "$scratch/view" "$scratch/a" "$scratch/b" | tee "$scratch/first.log"
grep -qx VIEW2_OK "$scratch/first.log"
grep -q 'message.oga' "$HOME/alerts"
grep -q 'notify-send.*Vell' "$HOME/alerts"
git -C "$scratch/a" for-each-ref refs/vein/checkpoints | grep -q 'refs/vein/checkpoints/'
test "$(git -C "$scratch/a" log -1 --format=%s HEAD~1)" = "Keep drafts open"
test "$(cat "$scratch/a/task.txt")" = alpha
test "$(find "$scratch" -name task.txt | wc -l)" = 3
python3 - "$scratch/state/workspace.json" <<'PYTHON'
import json, sys
from pathlib import Path
path = Path(sys.argv[1])
state = json.loads(path.read_text())
assert any(p.get("draft") == "unsent draft" for p in state["projects"]), "the unsent draft was not saved"
state["projects"][0].update(running=True, active_prompt="resume fixture", queued=["stay paused"], draft="")
path.write_text(json.dumps(state))
PYTHON
timeout 30s "$binary" "$scratch/view" | tee "$scratch/restore.log"
grep -qx VIEW2_RESTORE_OK "$scratch/restore.log"
