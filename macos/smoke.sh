#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
exe=${1:-build/blood-workspace}
export HOME="$tmp" BLOOD_WORKSPACE_STATE="$tmp/state" BLOOD_WORKSPACE_SMOKE=1 SHELL=/bin/sh
mkdir "$tmp/fixture"
view=view
script=workspace.js
if [ "${2:-}" = view2 ]; then
    view=view2
    script=tools.js
    unset BLOOD_WORKSPACE_STATE
    export XDG_STATE_HOME="$tmp/state"
fi
cp -R "$view" "$tmp/view"
cat >> "$tmp/view/$script" <<'JS'

;(() => {
let output = "";
let controls = false;
const receiveOriginal = window.receive;
window.receive = m => {
  if (m.kind === "terminalReady")
    send("terminalInput", {key:m.key,tab:m.tab,data:"echo MAC$((21*2))\n"});
  if (m.kind === "terminal") output += atob(m.data);
  receiveOriginal(m);
  if (m.kind === "terminalReady" && document.querySelector("#ptabs")) {
    requestAnimationFrame(() => {
      const termTab = $("panel-tab-term");
      if (document.activeElement !== termTab) {
        controls = false;
        send("testResult", {data:"Terminal stole keyboard focus from tab navigation"});
      }
    });
  }
};
setTimeout(() => {
  if (typeof showTerminal === "function" && document.querySelector("#palette-input")) {
    document.body.dispatchEvent(new KeyboardEvent("keydown",{key:"p",metaKey:true,bubbles:true}));
    controls = document.activeElement.id === "find";
    controls = controls && !document.querySelector("#quit").getClientRects().length
      && document.querySelector("#toggle-side").getBoundingClientRect().left >= 82
      && document.querySelector("#bar").getBoundingClientRect().top === 0;
    const dialog = document.querySelector("#found-window");
    const list = document.querySelector("#found");
    const press = key => document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key,bubbles:true}));
    controls = controls && dialog.open && list.scrollHeight > list.clientHeight;
    press("ArrowUp");
    controls = controls && list.scrollTop > 0;
    press("Escape");
    controls = controls && !dialog.open;
    document.querySelector("#find-box").click();
    controls = controls && dialog.open && document.activeElement.id === "find";
    dialog.close();
    const shortcut = (key, modifiers) => document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers }));
    shortcut("m", { metaKey: true });
    controls = controls && $("picker").hidden && $("picker-toggle").title.includes("⌃ M");
    shortcut("m", { ctrlKey: true });
    controls = controls && !$("picker").hidden && $("picker").clientHeight > 0;
    press("Escape");
    controls = controls && $("picker").hidden && $("folder-key").textContent === "⌘ O";
    controls = controls && $("input").value === (window.restoring ? "Unsent fixture draft" : "");
    setInput("Unsent fixture draft");
    saveDraft();
    // Make the sheet shorter than its content, as in a compact window at large type.
    const sheet = $("branch-dialog");
    sheet.style.maxHeight = "8rem";
    sheet.showModal();
    $("branch-go").scrollIntoView({block:"end"});
    controls = controls && getComputedStyle(sheet).overflowY === "auto"
      && $("branch-go").getBoundingClientRect().bottom <= sheet.getBoundingClientRect().bottom + 1;
    sheet.close();
    sheet.style.maxHeight = "";
    showPanel("diff");
    $("panel-tab-diff").focus();
    press("ArrowRight");
  } else {
    controls = true;
    send("terminalOpen",{tab:"1"});
  }
},1000);
setTimeout(() => {
  const ok = controls && output.includes("MAC42") && document.body.innerText.includes("fixture");
  send("testResult", {data:ok ? "PROJECT_OK" : JSON.stringify({controls,terminal:output.includes("MAC42"),project:document.body.innerText.includes("fixture")})});
  send("quit");
},4500);
})();
JS
python3 - "$tmp" "$exe" "$view" <<'PY'
import subprocess,sys,pathlib
root=pathlib.Path(sys.argv[1])
exe=sys.argv[2]
for args in [[root/'fixture'],[]]:
    if not args and sys.argv[3]=='view2':
        with (root/'view/tools.js').open('a') as js:
            js.write('\nwindow.restoring = true;\n')
    res=subprocess.run([exe,root/'view',*args],timeout=15,check=True,stdout=subprocess.PIPE)
    print(res.stdout)
    assert b'PROJECT_OK' in res.stdout
    if sys.argv[3]=='view2':
        assert (root/'state/blood-workspace-2/workspace.json').exists()
PY
