#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/fixture"
echo "Local link works" > "$tmp/fixture/README.md"
cp -R view2 "$tmp/view"
cat >> "$tmp/view/tools.js" <<'JS'
setTimeout(async () => {
  const wait = async (test, label) => {
    for (let n = 0; n < 100; ++n) {
      if (test()) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw Error(label);
  };
  try {
    await wait(() => chat(), "chat");
    inline(el("p"), "[README](README.md#L1)").querySelector("button").click();
    await wait(() => $("linked-content").firstChild?.value?.includes("Local link works"), "file");
    showPanel(null);
    const url = "https://example.invalid/path?q=1#test";
    let address;
    $("address").addEventListener("submit", event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      address = $("url").value;
    }, {capture:true, once:true});
    inline(el("p"), "[Site](" + url + ")").querySelector("button").click();
    if (panel !== "browser" || address !== url) throw Error("browser");
    showPanel(null);
    const card = artifactCard("wide.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="200"></svg>');
    $("log").append(card);
    card.querySelector('[data-mode="preview"]').click();
    await wait(() => card.querySelector("img")?.naturalWidth, "svg");
    const rect = card.querySelector("img").getBoundingClientRect();
    if (Math.abs(rect.width / rect.height - 6) > .1) throw Error("aspect");
    card.querySelector(".expand-preview").click();
    if (!card.matches(":popover-open")) throw Error("expand");
    document.body.dispatchEvent(new MouseEvent("click", { bubbles:true, detail:1, clientX:1, clientY:1 }));
    if (card.matches(":popover-open")) throw Error("restore");
    card.querySelector(".expand-preview").click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key:"Escape" }));
    if (card.matches(":popover-open")) throw Error("escape");
    const previewButton = imageButton(card.querySelector("img").src, "fixture");
    document.body.append(previewButton);
    previewButton.click();
    const viewer = document.querySelector(".image-viewer");
    viewer.dispatchEvent(new PointerEvent("pointerdown", { bubbles:true, clientX:1, clientY:1 }));
    viewer.dispatchEvent(new PointerEvent("pointerup", { bubbles:true, clientX:1, clientY:1 }));
    if (document.querySelector(".image-viewer[open]")) throw Error("image");
    await wait(() => document.activeElement === previewButton, "image focus");
    previewButton.remove();
    setInput("abc".repeat(500));
    $("input").setSelectionRange(11, 11);
    grow();
    if ($("input").selectionStart !== 11) throw Error("caret");
    chat().offer_archive = true;
    drawState();
    if ($("archive-choice").hidden) throw Error("banner");
    $("archive-no").click();
    await wait(() => $("archive-choice").hidden && !chat().chat_archived, "keep");
    chat().offer_archive = true;
    drawState();
    $("archive-yes").click();
    await wait(() => chat().chat_archived, "archive");
    archiveChat(chat(), "restore");
    await wait(() => !chat().chat_archived, "restore chat");
    setInput("/archive");
    submit();
    await wait(() => chat().chat_archived && $("input").value === "", "slash archive");
    archiveChat(chat(), "restore");
    await wait(() => !chat().chat_archived, "restore after slash archive");
    setInput("/settled");
    submit();
    await wait(() => chat().chat_archived && $("input").value === "", "slash settled");
    archiveChat(chat(), "restore");
    await wait(() => !chat().chat_archived, "restore after slash settled");
    chat().pending_question = {
      title: "Which approach should we take?",
      options: [
        { label: "Minimal dock bar", detail: "Compact single-row picker" },
        { label: "Stacked cards", detail: "Roomy descriptions per idea" }
      ]
    };
    drawState();
    if ($("question").hidden) throw Error("question hidden");
    if ($("question").querySelectorAll(".q-opt").length !== 2) throw Error("question options");
    if ($("question").querySelector(".q-title").textContent !== "Which approach should we take?") throw Error("question title");
    $("question").querySelector(".only").click();
    await wait(() => $("question").hidden && !chat().pending_question?.options?.length, "question dismiss");
    send("testResult", {data:"CHAT_UI_OK"});
  } catch (e) { send("testResult", {data:String(e)}); }
  send("quit");
}, 700);
JS
exe=${1:-build/blood-workspace}
BLOOD_WORKSPACE_STATE="$tmp/state" HOME="$tmp" XDG_STATE_HOME="$tmp/state" BLOOD_WORKSPACE_SMOKE=1 "$exe" "$tmp/view" "$tmp/fixture" > "$tmp/result"
cat "$tmp/result"
grep -q CHAT_UI_OK "$tmp/result"
