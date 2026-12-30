#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/fixture" "$tmp/bloodline"
cp -R view2 "$tmp/view"
cat >> "$tmp/view/tools.js" <<'JS'
setTimeout(async () => {
  async function wait(fn, label) {
    for (let i=0; i<100; i++) {
      if (fn()) return;
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    throw Error(label + " " + $("doc-state").textContent);
  }
  try {
    await wait(() => chat(), "chat");
    openSettings("design");
    const editor = $("doc-text");
    await wait(() => !editor.disabled, "load");
    editor.value = "draft";
    const files = new DataTransfer();
    files.items.add(new File(["# Rules"], "rules.md"));
    files.items.add(new File(["body {}"], "theme.css"));
    designPicker.files = files.files;
    designPicker.dispatchEvent(new Event("change"));
    await wait(() => editor.value.endsWith("body {}"), "picker");
    const drop = new Event("drop", { bubbles:true, cancelable:true });
    Object.defineProperty(drop, "dataTransfer", {value:{files:[new File(["<style>bad</style><p>Moon</p><script>bad</script>"], "ref.html")]}});
    editor.dispatchEvent(drop);
    await wait(() => editor.value.endsWith("Moon"), "drop");
    const expected = "draft\n\n# Rules\n\nbody {}\n\nMoon";
    await importDesign([new File(["bad"], "bad.png")]);
    await importDesign([new File(["x".repeat(32001)], "large.txt")]);
    if (editor.value !== expected) throw Error("draft changed");
    $("doc-save").click();
    showTab("general");
    showTab("design");
    await wait(() => editor.value === expected && !editor.disabled, "reload");
    send("testResult", {data:"DESIGN_IMPORT_OK"});
  } catch (e) { send("testResult", {data:String(e)}); }
  send("quit");
}, 700);
JS
XDG_CONFIG_HOME="$tmp" HOME="$tmp" BLOOD_WORKSPACE_STATE="$tmp/state" BLOOD_WORKSPACE_SMOKE=1 "${1:-build/blood-workspace}" "$tmp/view" "$tmp/fixture" > "$tmp/result"
cat "$tmp/result"
grep -q DESIGN_IMPORT_OK "$tmp/result"
