"""Offline View2 interaction checks against the working tree and a staged executable."""
from pathlib import Path
import os
import shutil
import subprocess
import sys
import tempfile

DRIVER = """
;setTimeout(() => {
  const check = (ok, msg) => { if (!ok) throw Error(msg); };
  try {
    const item = chat(), log = $("log");
    check(item, "chat");
    model.prefs.fun = true;
    model.prefs.reduce_motion = true;
    item.messages = Array.from({length: 250}, (_, i) => ({role: i%2 ? "agent" : "you", text: "Fixture " + i}));
    const second = {...item, id: "split-fixture", messages: []};
    model.projects.push(second);
    drawState();
    log.dispatchEvent(new KeyboardEvent("keydown", {key:"PageUp", bubbles:true}));
    log.scrollTop = 470;
    log.onscroll();
    check(!stuck && !$("latest").hidden, "keyboard scroll");
    const top = log.scrollTop;
    item.messages.push({role: "agent", text: "new answer"});
    drawLog();
    check(log.scrollTop === top, "incoming message jumped");
    model.selected = idOf(second);
    drawState();
    check($("hello-project").textContent === projectName(second), "project heading");
    model.selected = idOf(item);
    drawState();
    check(log.scrollTop === top && !stuck, "lost reading position on switch");
    $("latest").focus();
    $("latest").click();
    check(stuck && nearEnd() && document.activeElement === log, "jump focus");
    check(!document.querySelector(".wink"), "no wink eyes");
    drawApproval({id:"test", title:"Approve?", options:[{label:"No",value:"no"}]});
    check(!$("approval").querySelector(".wink") && $("approval").querySelector("button").title, "approval");
    $("approval").querySelector("button").focus();
    drawApproval(null);
    check(document.activeElement === $("input"), "approval focus");
    item.phase = "finished";
    works.set(idOf(item), {worked:"Worked for 3s"});
    drawLog();
    check(!$("busy").querySelector(".wink"), "no wink in busy");
    model.prefs.fun = false;
    drawLog();
    check(!$("busy").querySelector(".wink"), "fun off");
    const palettes = new Set();
    for (const theme of [...$("s-theme").options].map(option => option.value)) {
      for (const high_contrast of [true,false]) {
        Object.assign(model.prefs, {theme,high_contrast});
        applyPrefs();
        const html = document.documentElement;
        check((html.dataset.contrast === "high") === high_contrast, "contrast");
        check(html.dataset.theme === theme && getComputedStyle($("latest")).color, theme);
        palettes.add(getComputedStyle(html).getPropertyValue("--bg"));
      }
    }
    check(palettes.size >= 5, "palettes " + palettes.size);
    const block = buildBlock(["code", "fixture"]);
    log.append(block);
    const copy = block.querySelector("button");
    copy.focus();
    copy.click();
    check(copy.textContent === "Copied" && copy.title && document.activeElement === copy, "copy feedback");
    check(captured.pop()?.data === "fixture", "clipboard data");
    Object.assign(item, {running:true, turn_id:"main", capabilities:{steer:true}});
    Object.assign(second, {running:true, turn_id:"other", capabilities:{steer:true}});
    const dot = $("think").querySelector(".grid i");
    const phases = new Set();
    model.prefs.fun = true;
    for (let i=0; i<80; i++) {
      const row = {turn_id:"main", role:"tool", step:"Running a command", text:"fixture", tool_result:i%2 === 0};
      item.messages.push(row);
      drawPresence(item, true, null, {kind:"work", items:[row]});
      check(!$("think").hidden && $("think").querySelector(".grid i") === dot, "rapid phase flicker");
      phases.add($("think").dataset.phase);
    }
    check(phases.has("reading") && phases.has("tool"), "rapid phase change");
    model.prefs.queue_by_default = false;
    deliveryOverrides.set(idOf(second), {turn:"other", queue:true});
    drawSplit();
    check($("split-form").querySelector("button").textContent === "Queue", "split label");
    $("split-input").value = "second";
    $("split-form").requestSubmit();
    setInput("main");
    submit();
    deliveryOverrides.set(idOf(item), {turn:"main", queue:true});
    answerQuestion(item, "answer");
    check(captured.length === 3 && captured[0].chat === idOf(second) && captured[0].mode === "queue"
      && captured[1].chat === idOf(item) && !captured[1].mode && captured[2].mode === "queue"
      && captured[2].chat === idOf(item) && captured[2].data === "answer", "delivery " + JSON.stringify(captured));
    setInput("message");
    drawDock(item);
    const composer = $("composer"), html = document.documentElement;
    for (const pct of [79, 80, 100]) {
      meters.set(idOf(item), {pct, level:"high", text:"fixture", free:"100 free", rows:[]});
      drawMeter(item);
      check($("meter").dataset.pressure === (pct < 80 ? "" : pct + "%"), "pressure threshold");
      for (const size of [16, 24]) {
        html.style.fontSize = size + "px";
        for (const width of [320,480,612,640,920]) {
          composer.style.width = width + "px";
          const row = composer.querySelector(":scope > .row");
          check(row.scrollWidth <= row.clientWidth + 1, "composer overflow " + [pct,size,width,row.scrollWidth,row.clientWidth]);
        }
      }
    }
    send("testResult", {data:"PRESENCE_OK"});
  } catch (e) { send("testResult", {data:String(e) + " " + e.stack}); }
  send("quit");
}, 700);
"""

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    view = root / "view2"
    project = root / "fixture"
    project.mkdir()
    shutil.copytree(Path(__file__).resolve().parents[1] / "view2", view)
    # Keep prompts and clipboard writes out of the system, including the test user's pasteboard.
    app = view / "app.js"
    bridge = "const send = (op, fields = {}) => {"
    assert bridge in app.read_text()
    app.write_text(app.read_text().replace(bridge, "const captured = [];\n" + bridge +
                   ' if (op === "copy" || op === "prompt") return captured.push({op, ...fields});', 1))
    with (view / "tools.js").open("a") as js:
        js.write(DRIVER)
    env = dict(HOME=tmp, CFFIXED_USER_HOME=tmp, PATH="/usr/bin:/bin", SHELL="/bin/sh",
               BLOOD_WORKSPACE_STATE=str(root / "state"), BLOOD_WORKSPACE_SMOKE="1",
               TMPDIR=os.getenv("TMPDIR", "/tmp"))
    result = subprocess.run([Path(sys.argv[1]).resolve(), view, project], env=env,
                            timeout=30, stdout=subprocess.PIPE, text=True, check=True)
    print(result.stdout.strip())
    assert "PRESENCE_OK" in result.stdout
