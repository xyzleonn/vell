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
const failed = [];
window.addEventListener("unhandledrejection", e => failed.push(String(e.reason) + " " + e.reason?.stack));
let checksDone = false;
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
    const previous = catalogs.get("antigravity");
    catalogs.set("antigravity", { options: [
      { id: "neon-high", label: "Neon (High)" },
      { id: "neon-low", label: "Neon (Low)" },
      { id: "orchestrator", label: "Orchestrator (Carbon)" }
    ] });
    const agy = { ...chat(), provider: "antigravity", model: "neon-low", capabilities: { effort: false } };
    drawPicker(agy);
    controls = controls && $("model").options.length === 4 && $("model").selectedOptions[0].text === "Neon"
      && !$("effort-row").hidden && steps.join() === "low,high" && $("effort-name").value === "Low";
    $("effort").value = 1;
    $("effort").dispatchEvent(new Event("input"));
    controls = controls && $("effort-name").value === "High";
    sliding = false;
    drawPicker({ ...agy, model: "orchestrator" });
    controls = controls && $("effort-row").hidden;
    if (previous) catalogs.set("antigravity", previous);
    else catalogs.delete("antigravity");
    drawPicker(chat());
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
if (document.querySelector("#ptabs")) setTimeout(async () => {
  const check = (name, good) => { if (!good) failed.push(name); };
  const frame = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  const key = (key, more) => document.activeElement.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }));
  check("thin chat frame", getComputedStyle($("composer")).borderTopWidth === "1px");

  // A shortcut takes the keyboard to the shell. A chat switch does not.
  showPanel("diff");
  $("panel-tab-diff").focus();
  const tab = getComputedStyle($("panel-tab-diff"));
  check("open tab uses a grey pill without a stripe", tab.boxShadow === "none"
    && tab.backgroundColor !== "rgba(0, 0, 0, 0)"
    && getComputedStyle($("panel-tab-diff"), "::after").content === "none");
  key("`", { code: "Backquote", ctrlKey: true });
  await frame();
  check("terminal shortcut from a tab", $("term").contains(document.activeElement));
  $("input").focus();
  switchPanel();
  await frame();
  check("chat switch keeps the composer", document.activeElement === $("input"));
  showPanel(null);
  $("input").focus();
  key("`", { code: "Equal", ctrlKey: true });
  check("backtick on another key", !$("term").hidden);
  showPanel(null);
  $("input").focus();

  key("k", { ctrlKey: true, code: "KeyK" });
  check("Control-K edits text", !$("skills").open);
  $("skills").close();

  let answers = 0;
  const ask = id => {
    receive({ kind: "approval", key: model.selected, data: JSON.stringify({ id, title: "Run fixture?",
      options: [{ label: "Allow", value: "allow" }, { label: "Deny", value: "deny" }] }) });
    for (const button of $("approval").querySelectorAll("div button")) button.addEventListener("click", () => answers++);
  };
  ask("first");
  key("\u00a5", { altKey: true, code: "KeyZ", keyCode: 89 });
  check("Option alone types", answers === 0);
  key("\u00a5", { altKey: true, metaKey: true, code: "KeyZ", keyCode: 89 });
  check("Option-Command-Y allows", answers === 1);
  ask("second");
  key("~", { altKey: true, metaKey: true, code: "KeyN", keyCode: 192 });
  check("Option-Command-N denies", answers === 2);
  receive({ kind: "approval", key: model.selected, data: "{}" });

  for (const id of ["github", "handoff"]) check("outside click closes " + id, !!$(id).onmousedown);
  const root = document.documentElement;
  const still = root.hasAttribute("data-still");
  root.toggleAttribute("data-still", true);
  check("reduced motion", getComputedStyle($("tasks"), "::details-content").transitionDuration === "0s");
  root.toggleAttribute("data-still", still);

  const previous = chat().git_points;
  chat().git_points = [{ oid: "abcdef012345", label: "Fixture checkpoint" }];
  showPanel("points");
  const copy = $("points").querySelector("button");
  copy.focus();
  drawPoints();
  check("unchanged checkpoints keep keyboard focus", document.activeElement === copy);
  chat().git_points = previous;
  drawPoints();
  check("removed checkpoints disappear", !$("points").querySelector("button"));
  showPanel(null);

  // Long names and large text in a small window: nothing may leave its box sideways.
  const fits = (name, node, width) => {
    node.style.width = width;
    const { left } = node.getBoundingClientRect();
    // scrollWidth leaves out what a right-aligned row pushes out on the left.
    check(name + " fits its width", node.scrollWidth <= node.clientWidth + 1
      && [...node.querySelectorAll("button")].every(b => !b.getClientRects().length || b.getBoundingClientRect().left >= left - 1));
    node.style.width = "";
  };
  const long = "/fixture/" + "abcdefghijklmnop".repeat(8);
  for (const [id, text] of [["handoff", "handoff-from"], ["project-memory", "memory-note"]]) {
    const words = $(text).textContent;
    $(text).textContent = long;
    $(id).showModal();
    fits(id, $(id), "20rem");
    $(id).close();
    $(text).textContent = words;
  }
  openSettings("providers");
  $("binding-add").open = true;
  fits("provider form", $("binding"), "11rem");
  $("binding-add").open = false;
  $("settings").close();
  for (const [tab, id] of [["notes", "notes-ask"], ["browser", "address"]]) {
    showPanel(tab);
    fits(id, $(id), "12rem");
  }
  showPanel(null);
  // Every line of a text has to stay inside its element, and short words stay whole.
  const holds = (name, node) => {
    const text = document.createRange();
    text.selectNodeContents(node);
    const box = node.getBoundingClientRect(), lines = text.getBoundingClientRect();
    check(name + " holds its text", lines.top >= box.top - 2 && lines.bottom <= box.bottom + 2 && lines.right <= box.right + 1);
  };
  const whole = (name, node) => {
    const word = document.createRange(), at = node.textContent.lastIndexOf(" ") + 1;
    word.setStart(node.firstChild, at);
    word.setEnd(node.firstChild, node.textContent.length);
    check(name + " keeps its words whole", new Set([...word.getClientRects()].map(r => r.top)).size === 1);
  };
  showPanel("review");
  $("review").style.cssText = "width: 9rem; height: 14rem; flex: none";
  holds("the QA switch", $("qa-auto").closest("label"));
  $("review").style.cssText = "";
  showPanel("ctx");
  $("ctx").style.width = "12rem";
  for (const dt of $("ctx").querySelectorAll("dt")) whole("context figure " + dt.textContent, dt);
  $("ctx").style.width = "";
  showPanel(null);
  $("pulls").style.width = "18rem";
  $("pulls").showModal();
  whole("the pull request heading", $("pulls-title"));
  $("pulls").close();
  $("pulls").style.width = "";
  openSettings("github");
  fits("token form", $("github-form"), "9rem");
  $("settings").close();
  ask("narrow");
  for (const button of $("approval").querySelectorAll("button")) button.textContent = "Allow this for the whole session";
  fits("approval", $("approval"), "11rem");
  receive({ kind: "approval", key: model.selected, data: "{}" });
  $("palette").style.maxHeight = "12rem";
  openPalette();
  check("command list scrolls inside a short window", $("palette").scrollHeight <= $("palette").clientHeight + 1);
  $("palette").close();
  $("palette").style.maxHeight = "";
  check("a long project name ends in an ellipsis", getComputedStyle($("crumb").querySelector("span") || $("crumb")).textOverflow === "ellipsis");

  // Cache writes affect the price but do not add physical tokens to the log.
  const row = { project: "fixture", agent: "claude", model: "fixture", input: 1000, cached: 0, output: 0, extra: 250 };
  drawUsage({ days: 7, accounts: [], figures: [], agents: [], bars: [{label:"Today", parts:[], rows:[row]}],
    prices: [{agent:row.agent, model:row.model, input:"2", cached:"0", output:"0"}] });
  const result = $("costs").querySelectorAll(".u-result dd");
  check("cache write price", result[0]?.textContent === "$0.0025");
  check("actual token count", result[1]?.textContent === "1,000");
  const input = $("costs").querySelector("input");
  input.value = "2000";
  input.dispatchEvent(new Event("input"));
  check("custom counts omit logged surcharge", $("costs").querySelector(".u-result dd")?.textContent === "$0.004");

  window.vellMenuAction("search");
  check("menu search opens search", $("found-window").open);
  window.vellMenuAction("search");
  check("menu search closes search", !$("found-window").open);
  window.vellMenuAction("showNotes");
  check("menu notes opens side panel", !$("rpanel").hidden && !$("notes").hidden);
  window.vellMenuAction("togglePanel");
  check("menu togglePanel closes side panel", $("rpanel").hidden);
  window.vellMenuAction("openSkills");
  check("menu skills opens dialog", $("skills").open);
  $("skills").close();
  checksDone = true;

  // The fixture has no repository, so this commit fails.
  $("commit-text").value = "Keep this message";
  $("commit").requestSubmit();
}, 2700);
setTimeout(() => {
  if (document.querySelector("#ptabs") && $("commit-text").value !== "Keep this message") failed.push("failed commit keeps its message");
  if (document.querySelector("#ptabs") && !checksDone) failed.push("View2 checks did not finish");
  const ok = controls && !failed.length && output.includes("MAC42") && document.body.innerText.includes("fixture");
  send("testResult", {data:ok ? "PROJECT_OK" : JSON.stringify({controls,failed,terminal:output.includes("MAC42"),project:document.body.innerText.includes("fixture")})});
  send("quit");
},4500);
})();
JS
clang -dynamiclib -fobjc-arc -framework Cocoa -o "$tmp/window.dylib" macos/test_window.m
python3 - "$tmp" "$exe" "$view" <<'PY'
import os,subprocess,sys,pathlib
root=pathlib.Path(sys.argv[1])
exe=sys.argv[2]
env=dict(os.environ,DYLD_INSERT_LIBRARIES=str(root/'window.dylib'))
for args in [[root/'fixture'],[]]:
    if not args and sys.argv[3]=='view2':
        with (root/'view/tools.js').open('a') as js:
            js.write('\nwindow.restoring = true;\n')
    res=subprocess.run([exe,root/'view',*args],timeout=15,check=True,stdout=subprocess.PIPE,env=env)
    print(res.stdout)
    assert b'PROJECT_OK' in res.stdout
    if sys.argv[3]=='view2':
        assert (root/'state/blood-workspace-2/workspace.json').exists()
# The plain view, without the script above that quits by itself.
res=subprocess.run([exe,sys.argv[3],root/'fixture'],timeout=15,check=True,stdout=subprocess.PIPE,
    env=dict(env,BLOOD_WORKSPACE_SMOKE_QUIT='1'))
print(res.stdout)
assert b'QUIT_OK' in res.stdout
if sys.argv[3]=='view2':
    assert b'MENU_OK' in res.stdout
# A state folder that cannot be written. Without a message the app would just not open.
locked=root/'locked'
locked.mkdir(mode=0o500)
res=subprocess.run([exe,sys.argv[3]],timeout=15,stdout=subprocess.PIPE,
    env=dict(env,BLOOD_WORKSPACE_STATE=str(locked),BLOOD_WORKSPACE_SMOKE_ALERT='1'))
print(res.stdout)
assert res.returncode==2 and b'cannot open its saved chats' in res.stdout and str(locked).encode() in res.stdout
PY
