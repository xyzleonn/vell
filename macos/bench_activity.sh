#!/bin/sh
# Measure unchanged and streaming activity redraws in the real WebKit view.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/fixture"
cp -R "${BENCH_VIEW:-view2}" "$tmp/view"
cat >> "$tmp/view/tools.js" <<'JS'
;setTimeout(() => {
  try {
    const sample = { messages: Array.from({length: 200}, (_, i) =>
      ({ role: "tool", step: "Reading file" + i, text: "Read", turn_id: "fixture" })) };
    sample.messages.push({role: "thinking", text: "Thinking", turn_id: "fixture"});
    const group = groupsOf(sample)[0];
    drawGroup(group);
    $("chat").classList.remove("fresh");
    $("log").append(group.node);
    group.node.open = true;
    const draw = () => drawActivities(group.node, group.items, true, true);
    draw();
    group.node.querySelectorAll(".activity-row details").forEach((row,i) => { if (i % 20 === 0) row.open = true; });
    draw();
    if (!group.node.offsetHeight || group.items.length !== 201) throw Error("hidden fixture");
    function measure(stream) {
      const samples = [];
      for (let n = 0; n < 6; n++) {
        const start = performance.now();
        for (let i = 0; i < 200; i++) {
          if (stream) { group.items.at(-1).text += "."; group.node.style.paddingBottom = (i % 2) + "px"; }
          draw();
        }
        void group.node.offsetHeight; // Include the final pending layout.
        if (n) samples.push(performance.now() - start);
      }
      return samples.sort((a,b) => a-b)[2];
    }
    send("testResult", {data: JSON.stringify({rows:group.items.length, unchanged_ms:measure(false), dirty_layout_ms:measure(true)})});
  } catch(e) { send("testResult", {data:String(e)}); }
  send("quit");
}, 700);
JS
HOME="$tmp" BLOOD_WORKSPACE_STATE="$tmp/state" BLOOD_WORKSPACE_SMOKE=1 "${1:-build/harness-preview/Vell.app/Contents/MacOS/Vell}" "$tmp/view" "$tmp/fixture"
