"""Measure resident KiB for the app and newly spawned WebKit processes on an idle Mac."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

DRIVER = """
;setTimeout(async () => {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  try {
    const item = chat();
    if (!item.messages.length || !item.reviews.length || !groups.length) throw Error("legacy");
    showPanel("timeline");
    await wait(300);
    showPanel(null);
    send("testResult", {data:"LEGACY_OK"});
    await wait(500);
    for (let i=0; i<100; i++) {
      item.messages.push({role:"you", text:"Request " + i}, {role:"agent", text:"Response " + i + " sample".repeat(400)});
      item.messages = item.messages.slice(-260);
      drawLog();
      if (i%10 === 0) await wait(40);
    }
    await wait(600);
    if (item.messages.length !== 260) throw Error("history length");
    send("testResult", {data:"SESSION_OK"});
    await wait(500);
  } catch(e) { send("testResult", {data:String(e)}); }
  send("quit");
}, 1000);
"""


def webkit():
    rows = subprocess.check_output(["ps", "-axo", "pid=,rss=,comm="], text=True)
    return {int(pid): (int(rss), Path(path).name) for pid, rss, path in
            (row.split(None, 2) for row in rows.splitlines()) if "/com.apple.WebKit." in path}


def legacy(path):
    # Copy only the historical shapes. No live paths, content, credentials, or automations.
    if path:
        old = max(json.loads(Path(path).read_text())["projects"], key=lambda p: len(p.get("messages", [])))
        return [{"role": m["role"], "text": "x" * min(6000, len(m["text"])),
                 "turn_id": str(i // 4)} for i, m in enumerate(old["messages"])]
    return [{"role": "agent" if i % 2 else "you", "text": f"Message {i}", "turn_id": str(i // 4)}
            for i in range(260)]


with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp).resolve()
    view = root / "view2"
    project = root / "fixture"
    project.mkdir()
    state = root / "state"
    state.mkdir()
    messages = legacy(sys.argv[2] if len(sys.argv) > 2 else None)
    review = dict(id="0", label="prior", files=[], coverage="", checks="test", diff="")
    saved = dict(selected=str(project), projects=[dict(root=str(project), provider="codex",
                                                       messages=messages, reviews=[review])])
    (state / "workspace.json").write_text(json.dumps(saved))
    shutil.copytree(Path(__file__).resolve().parents[1] / "view2", view)
    with (view / "tools.js").open("a") as js:
        js.write(DRIVER)
    env = dict(HOME=tmp, CFFIXED_USER_HOME=tmp, PATH="/usr/bin:/bin", SHELL="/bin/sh",
               BLOOD_WORKSPACE_STATE=str(state), BLOOD_WORKSPACE_SMOKE="1", TMPDIR=os.getenv("TMPDIR", "/tmp"))
    before = webkit()
    with subprocess.Popen([Path(sys.argv[1]).resolve(), view, project], env=env,
                          stdout=subprocess.PIPE, text=True) as proc:
        import select
        try:
            for marker in ["LEGACY_OK", "SESSION_OK"]:
                assert select.select([proc.stdout], [], [], 20)[0], "timeout"
                line = proc.stdout.readline().strip()
                assert marker in line, line
                app = int(subprocess.check_output(["ps", "-p", str(proc.pid), "-o", "rss="]))
                new = {pid: val for pid, val in webkit().items() if pid not in before}
                assert sum(name.endswith("WebContent") for _, name in new.values()) == 1, new
                print(marker, "Vell KiB", app, "new WebKit KiB", new, flush=True)
            assert proc.wait(timeout=10) == 0
        finally:
            if proc.poll() is None:
                proc.terminate()
