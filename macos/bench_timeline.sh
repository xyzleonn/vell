#!/bin/sh
# Measure 20 timeline updates and retained detail text in the real WebKit view.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/fixture"
cp -R "${BENCH_VIEW:-view2}" "$tmp/view"
cat >> "$tmp/view/tools.js" <<'JS'
;setTimeout(() => {
  try {
    const item = chat();
    item.timeline = Array.from({length:40}, (_, i) => ({
      id: "turn-" + i, title: "Change " + i, provider:"codex", model:"fixture",
      outcome:"finished", finished:i, seconds:10, input:200, output:80, decisions:[]
    }));
    item.messages = item.timeline.flatMap(turn => Array.from({length:6}, (_, i) => ({
      role:i === 0 ? "you" : i === 5 ? "agent" : "tool", turn_id:turn.id,
      text:turn.id + " " + i + " " + "x".repeat(6000)
    })));
    item.reviews = item.timeline.slice(-10).map(t => ({id:t.id, files:["app.js"], diff:"x".repeat(30000)}));
    const box = $("timeline");
    showPanel("timeline");
    const start = performance.now();
    for (let i=0; i<20; i++) {
      item.messages.at(-1).text += ".";
      drawTimeline();
      void box.offsetHeight;
    }
    send("testResult", {data: JSON.stringify({ms:performance.now()-start, elements:box.querySelectorAll("*").length,
      detailChars:[...box.querySelectorAll("pre")].reduce((n,p) => n+p.textContent.length,0)})});
  } catch(e) { send("testResult", {data:String(e)}); }
  send("quit");
}, 700);
JS
HOME="$tmp" BLOOD_WORKSPACE_STATE="$tmp/state" BLOOD_WORKSPACE_SMOKE=1 "${1:-build/harness-preview/Vell.app/Contents/MacOS/Vell}" "$tmp/view" "$tmp/fixture"
