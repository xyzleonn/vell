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
    const answer = el("div", { className: "agent" });
    $("chat").classList.remove("fresh");
    $("log").append(answer);
    const composer = $("composer"), html = document.documentElement;
    const savedStyle = composer.style.cssText, savedSize = html.style.fontSize;
    for (const size of [16, 24]) {
      html.style.fontSize = size + "px";
      for (const width of [320, 480, 640]) {
        composer.style.width = width + "px";
        const row = composer.querySelector(":scope > .row");
        if (row.scrollWidth > row.clientWidth + 1) throw Error("composer overflow " + [size, width, row.scrollWidth, row.clientWidth]);
      }
    }
    composer.style.cssText = savedStyle;
    html.style.fontSize = savedSize;
    const fence = "```js\n", first = "const name = 42;" + "x".repeat(500);
    const render = (text, live = true) => markdown(answer, text, true, chat().root, "", live);
    render(fence + first);
    const pre = answer.querySelector("pre");
    pre.focus();
    pre.scrollLeft = 50;
    const left = pre.scrollLeft;
    render(fence + first + "\nreturn name;");
    if (answer.querySelector("pre") !== pre || document.activeElement !== pre || pre.scrollLeft !== left)
      throw Error("streaming lost focus or scroll");
    render(fence + first + "\nreturn name;\n```");
    if (pre.textContent !== first + "\nreturn name;" || !pre.querySelector(".t-kw")) throw Error("final code");
    render(fence + "let x");
    render(fence + "let x", false);
    if (!answer.querySelector(".t-kw")) throw Error("interrupted code");
    render("```html\n<button>Example</button>");
    if (answer.querySelector(".artifact, iframe")) throw Error("premature preview");
    render("```html\n<button>Example</button>\n```");
    if (!answer.querySelector(".artifact")) throw Error("missing completed preview");
    answer.remove();
    const activeTurn = { ...chat(), turn_id: "fixture", phase: "running", running: true, tasks: [], messages: [] };
    const thinking = { kind: "work", items: [{ role: "thinking", turn_id: "fixture" }] };
    const previous = { kind: "work", items: [{ role: "tool", step: "Editing old.js", turn_id: "old" }] };
    const originalFun = model.prefs.fun;
    model.prefs.fun = true;
    drawPresence(activeTurn, true, null, previous);
    if ($("think").dataset.phase !== "thinking" || !$("think").classList.contains("show-wink")) throw Error("previous turn status");
    paintPresence(presence.since + 31000);
    if (!$("think-text").textContent.includes("30s+") || !$("think-status").textContent.includes("30 seconds")) throw Error("quiet phase");
    paintPresence(presence.since + 63000);
    if (!$("think-text").textContent.includes("1m+")) throw Error("long silence");
    activeTurn.messages.push({role: "thinking", text: "new token"});
    drawPresence(activeTurn, true, null, thinking);
    paintPresence();
    if ($("think-text").textContent.includes("No new output")) throw Error("quiet status did not reset");
    activeTurn.messages = [];
    drawPresence(activeTurn, true, null, {kind:"work", items:[{turn_id:"fixture", role:"tool", step:"Reading app.js", text:"raw output"}]});
    if ($("think-status").textContent !== "Reading app.js") throw Error("tool status");
    html.setAttribute("data-still", "");
    if (getComputedStyle($("think").querySelector(".wink i"), "::before").animationName !== "none") throw Error("reduced motion");
    html.toggleAttribute("data-still", Boolean(model.prefs.reduce_motion));
    if (elapsed({timed:true, from:0}, 72000) !== "1m 12s") throw Error("minute timer");
    drawPresence({...activeTurn, phase:"stopping"}, true, null, thinking);
    if ($("think").dataset.phase !== "stopping") throw Error("stopping status");
    drawPresence({...activeTurn, running:false, phase:"cancelled"}, false, {worked:"Worked for 3s"});
    if ($("splash") || !$("think").hidden || $("think-status").textContent) throw Error("cancelled celebration");
    model.prefs.fun = originalFun;
    const sample = { ...chat(), turn_id: "fixture", running: true, messages: [],
      capabilities: { steer: true, plan: true }, subagents: [
        { turn_id: "old", role: "Previous", status: "done" },
        { turn_id: "fixture", role: "Explorer", status: "running" }] };
    for (let i = 0; i < 50; i++) sample.messages.push({ role: "tool", turn_id: "fixture", step: "Reading a.js", tool_path: "a.js", text: "Read" });
    sample.messages.push({ role: "tool", turn_id: "fixture", tool_failed: true, tool_result: "Exit 2", text: "<img src=x>" },
      { role: "tool", turn_id: "fixture", command_id: "test", step: "Running a command", text: "test" });
    const group = groupsOf(sample)[0];
    drawGroup(group);
    $("log").append(group.node);
    if (!group.node.firstChild.textContent.includes("50 reads · 1 command · 1 error")) throw Error("activity summary");
    if (group.node.lastChild.childElementCount) throw Error("eager activity rendering");
    group.node.open = true;
    await wait(() => group.node.querySelectorAll(".activity-row").length === 52, "tool rows");
    const error = group.node.querySelector(".failed details"), run = group.node.lastChild.lastChild.firstChild;
    $("chat").classList.remove("fresh");
    group.node.querySelector(".jump-error").click();
    if (!error.open || document.activeElement !== error.firstChild) throw Error("error navigation");
    run.open = true;
    syncCommands(sample);
    commandOutput("fixture:test", "partial output");
    drawActivities(group.node, group.items, true);
    await wait(() => run.lastChild.textContent.includes("partial output") && error.lastChild.textContent === "<img src=x>", "live output");
    if (group.node.querySelector("img") || !group.node.querySelector("button.link")) throw Error("unsafe tool output or missing file");
    sample.running = false;
    syncCommands(sample);
    if (liveCommands.size) throw Error("live command retained");
    group.node.remove();
    const parallel = { ...chat(), turn_id: "par", messages: [
      { role: "tool", turn_id: "par", command_id: "p1", step: "Reading a.js", tool_path: "a.js", text: "first" },
      { role: "tool", turn_id: "par", command_id: "p2", step: "Reading a.js", tool_path: "a.js", text: "second" },
      { role: "tool", turn_id: "par", command_id: "p2", tool_result: "Tool error", tool_failed: true, text: "err-two" },
      { role: "tool", turn_id: "par", command_id: "p1", tool_result: "Result", tool_failed: false, text: "ok-one" },
      { role: "tool", turn_id: "par", text: "Reading a.js: freeform output without id" }
    ] };
    const pg = groupsOf(parallel)[0];
    if (pg.items.length !== 3 || pg.items[0].result?.text !== "ok-one" || pg.items[0].tool_failed ||
        pg.items[1].result?.text !== "err-two" || !pg.items[1].tool_failed || pg.items[2].result)
      throw Error("parallel pairing");
    drawDelegates(sample);
    if (!$("delegates").textContent.includes("Explorer") || $("delegates").textContent.includes("Previous")) throw Error("delegate turn");
    sample.running = true;
    drawDelivery(sample);
    if ($("delivery").hidden || $("delivery").disabled) throw Error("steering unavailable");
    const original = queueNext(sample);
    deliveryOverrides.set(idOf(sample), { turn: sample.turn_id, queue: !original });
    drawDelivery({ ...sample, id: "another-chat" });
    drawDelivery(sample);
    if (queueNext(sample) === original) throw Error("lost delivery choice");
    drawDelivery({ ...sample, turn_id: "new-turn" });
    if (queueNext(sample) !== original) throw Error("delivery leaked across turns");
    sample.capabilities.steer = false;
    drawDelivery(sample);
    if (!queueNext(sample) || !$("delivery").disabled) throw Error("queue fallback");
    sample.reviews = [{ id: "old", files: ["old"] }];
    if (changedTurn(sample)) throw Error("stale review");
    const snapshot = "--- a/main.js (before)\n+++ a/main.js (after)\n@@ line 2 @@\n-old\n+new";
    const file = filesOf(snapshot)[0];
    if (file.path !== "a/main.js" || file.state === "New" || file.add !== 1 || file.del !== 1) throw Error("snapshot path");
    if (filesOf(snapshot, "uncommitted")[0].state !== "New") throw Error("untracked file");
    const evidence = turnEvidence({ files: ["a.js"], diff: "--- a/a.js\n+++ b/a.js\n@@ -1 +1 @@\n-old\n+new\n", checks: "test (exit 2)" });
    if (evidence.querySelector("pre .plus")?.textContent.trim() !== "+new" || !evidence.textContent.includes("exit 2")) throw Error("review");
    drawState();
    setInput("/diff");
    suggest();
    if (!suggestions.some(s => s.label === "/diff")) throw Error("slash menu");
    submit();
    if (!diffOpen() || $("input").value) throw Error("diff command");
    showDiffScope("turn");
    if ($("scope").value !== "turn") throw Error("turn scope");
    showDiffScope("uncommitted");
    showPanel(null);
    send("testResult", {data:"CHAT_UI_OK"});
  } catch (e) { send("testResult", {data:String(e)}); }
  send("quit");
}, 700);
JS
exe=${1:-build/blood-workspace}
BLOOD_WORKSPACE_STATE="$tmp/state" HOME="$tmp" XDG_STATE_HOME="$tmp/state" BLOOD_WORKSPACE_SMOKE=1 "$exe" "$tmp/view" "$tmp/fixture" > "$tmp/result"
cat "$tmp/result"
grep -q CHAT_UI_OK "$tmp/result"
