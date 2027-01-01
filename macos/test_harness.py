"""Drive a staged Vell.app through a command failure with the local Codex fixture."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

DRIVER = """
;setTimeout(async () => {
  const wait = async (test, label) => {
    for (let i = 0; i < 180; i++) {
      if (test()) return;
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    throw Error(label);
  };
  try {
    await wait(() => chat()?.provider === "codex", "provider");
    setInput("Vell harness fixture");
    submit();
    await wait(() => document.querySelector("#log .work"), "activity");
    await wait(() => $("think").dataset.phase === "tool" && $("think-status").textContent === "Running a command", "command presence");
    const box = document.querySelector("#log .work");
    box.open = true;
    await wait(() => box.querySelector(".activity-row details"), "step");
    box.querySelector(".activity-row details").open = true;
    const before = Boolean(queueNext(chat()));
    $("delivery").click();
    if (before === Boolean(queueNext(chat()))) throw Error("steering switch");
    await wait(() => box.textContent.includes("live fixture"), "live output");
    await wait(() => !busy(chat()) && $("busy")?.textContent.includes("exit 2"), "command results");
    if (!box.querySelector(".failed") || !$("busy").querySelector(".turn-evidence button")) throw Error("review");
    if (box.querySelectorAll(".activity-row").length !== 1 ||
        !box.querySelector(".failed details[open] pre")?.textContent.includes("fixture error")) throw Error("command pairing");
    setInput("/context");
    submit();
    await wait(() => !$("ctx").hidden && $("ctx").querySelector(".recent-usage button"), "inspect");
    $("ctx").querySelector(".recent-usage button").click();
    await wait(() => !$("timeline").hidden && $("timeline").querySelector(".resume-answer"), "resume");
    if ($("timeline").querySelector("pre")) throw Error("eager history");
    const checks = $("timeline").querySelector('[data-entry$="/checks"]');
    checks.open = true;
    await wait(() => checks.textContent.includes("exit 2"), "historical checks");
    checks.open = false;
    await wait(() => !checks.querySelector("pre"), "retained output");
    showPanel(null);
    setInput("/resume");
    submit();
    await wait(() => !$("timeline").hidden, "resume command");
    $("timeline").querySelector(".resume-actions button").click();
    if (!document.activeElement.matches("#log .agent")) throw Error("answer focus");
    resumeChat();
    $("timeline").querySelector(".resume-actions button:last-child").click();
    await wait(() => diffOpen() && $("scope").value === "turn", "turn diff");
    await wait(() => !$("diff-jump").hidden, "changed files");
    if ($("diff-files").querySelector(".file-state")) throw Error("false new file");
    const target = $("diff-files").lastElementChild;
    target.open = false;
    await wait(() => !target.querySelector("code"), "collapsed diff");
    $("diff-jump").click();
    openMenu.querySelectorAll(".item")[1].click();
    await wait(() => target.open && target.querySelector("code"), "jump to file");
    showDiffScope("uncommitted");
    if (!$("commit").hidden) throw Error("stale commit action");
    await wait(() => !$("commit").hidden && $("diff-files").querySelector(".file-state"), "untracked files");
    showDiffScope("turn");
    if (!$("commit").hidden || $("diff-files").querySelector(".file-state")) throw Error("scope mismatch");
    send("testResult", {data: "HARNESS_OK"});
  } catch (e) {
    send("testResult", {data: String(e) + " " + chat()?.phase + " " + $("log").innerText.slice(-320)});
  }
  send("quit");
}, 650);
"""


def main(app):
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        view = root / "view2"
        project = root / "fixture"
        project.mkdir()
        (project / "main.txt").write_text("before\n")
        shutil.copytree(app / "Contents/Resources/view2", view)
        with (view / "tools.js").open("a") as js:
            js.write(DRIVER)
        subprocess.run(["git", "init", "-q", project], check=True)
        fixture = Path(__file__).resolve().parents[1] / "tests/provider.py"
        shutil.copyfile(fixture, root / "codex")
        (root / "codex").chmod(0o755)
        env = dict(HOME=tmp, CFFIXED_USER_HOME=tmp, PATH=tmp + ":/usr/bin:/bin", SHELL="/bin/sh",
                   BLOOD_WORKSPACE_STATE=str(root / "state"), BLOOD_WORKSPACE_SMOKE="1",
                   TMPDIR=os.getenv("TMPDIR", "/tmp"))
        result = subprocess.run([app / "Contents/MacOS/Vell", view, project], env=env,
                                timeout=30, stdout=subprocess.PIPE, text=True, check=True)
        print(result.stdout.strip())
        assert "HARNESS_OK" in result.stdout


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve())
