#!/bin/sh
# Measure streaming code redraws in the real WebKit view.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/fixture"
cp -R "${BENCH_VIEW:-view2}" "$tmp/view"
cat >> "$tmp/view/tools.js" <<'JS'
;setTimeout(() => {
  try {
    $("chat").classList.remove("fresh");
    const agent = el("div", { className:"agent" });
    $("log").append(agent);
    const samples = [];
    let replacements = 0;
    for (let n = 0; n < 4; n++) {
      let text = "## Result\n\n```js\n" + "const value = 42; // sample\n".repeat(150);
      markdown(agent, text, true, chat()?.root, "", true);
      let pre = agent.querySelector("pre");
      const start = performance.now();
      for (let i = 0; i < 60; i++) {
        text += "const n" + i + " = 12;\n";
        markdown(agent, text, true, chat()?.root, "", true);
        if (pre !== agent.querySelector("pre")) replacements++;
        pre = agent.querySelector("pre");
      }
      markdown(agent, text + "```");
      if (!agent.querySelector(".t-kw") || !agent.offsetHeight) throw Error("missing highlight");
      if (n) samples.push(performance.now() - start);
    }
    send("testResult", {data: JSON.stringify({median_ms:samples.sort((a,b)=>a-b)[1], replacements,
      composer_px:$("composer").offsetHeight})});
  } catch(e) { send("testResult", {data:String(e)}); }
  send("quit");
}, 700);
JS
HOME="$tmp" BLOOD_WORKSPACE_STATE="$tmp/state" BLOOD_WORKSPACE_SMOKE=1 "${1:-build/harness-preview/Vell.app/Contents/MacOS/Vell}" "$tmp/view" "$tmp/fixture"
