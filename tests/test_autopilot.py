"""Runs the built headless loop against a scripted stand-in for the model server.

    ./build.sh && python3 -I tests/test_autopilot.py
"""
import fcntl
import json
import subprocess
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BINARY = Path(__file__).resolve().parent.parent / "build" / "blood-workspace"
TASK = "Create done.txt containing the word finished."


def writes(path, content):
    call = {"id": "c", "type": "function",
            "function": {"name": "write_file", "arguments": json.dumps({"path": path, "content": content})}}
    return {"content": "", "tool_calls": [call]}


def says(text):
    return {"content": text}


class AutopilotTest(unittest.TestCase):
    def run_autopilot(self, replies, verify, steps=60, retries=0):
        requests = []

        class Model(BaseHTTPRequestHandler):
            def reply(self, body):
                data = json.dumps(body).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self):
                self.reply({"data": [{"id": "local-model"}]})

            def do_POST(self):
                requests.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
                message = replies.pop(0) if replies else says("Nothing more to do.")
                if message is None:  # the server died while answering
                    self.close_connection = True
                    return
                self.reply({"choices": [{"message": dict(message, role="assistant")}], "usage": {}})

            def log_message(self, *args):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), Model)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        project, state, home = root / "project", root / "state", root / "home"
        for folder in (project, state, home):
            folder.mkdir()
        env = {"PATH": "/usr/bin:/bin", "HOME": str(home), "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t",
               "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
        git = lambda *args, cwd=project: subprocess.run(
            ["git", *args], cwd=cwd, env=env, check=True, capture_output=True, text=True).stdout
        git("init", "-q")
        (project / "readme").write_text("x\n")
        git("add", ".")
        git("commit", "-qm", "start")
        (state / "workspace.json").write_text(json.dumps({
            "bindings": [{"id": "t", "label": "t", "base_url": f"http://127.0.0.1:{server.server_port}/v1",
                          "model": "local-model", "agentic": True, "timeout_sec": 60, "max_tool_steps": steps}],
            "automations": [{"id": "t", "name": "t", "provider": "api:t", "prompt": TASK,
                             "project_root": str(project), "use_worktree": True, "verify_cmd": verify,
                             "max_retries": retries, "access_mode": "ask-vulnerable"}],
        }))
        run = subprocess.run([str(BINARY), "--run-automation", "t", str(state)], cwd=project, env=env,
                             capture_output=True, text=True, timeout=120)
        branch = git("branch", "--list", "overnight-*", "--format=%(refname:short)").strip()
        files = git("ls-tree", "--name-only", branch).split() if branch else []
        return run, requests, files

    def test_a_passing_run_is_reviewed_once_against_the_task(self):
        run, requests, files = self.run_autopilot(
            [writes("done.txt", "finished"), says("Done."), writes("reviewed.txt", "y"), says("Checked.")],
            "test -f done.txt")
        self.assertEqual(run.returncode, 0, run.stdout)
        self.assertEqual(len(requests), 4, run.stdout)
        review = requests[2]["messages"][-1]
        self.assertEqual(review["role"], "user")
        self.assertIn(TASK, review["content"])
        # A reviewer that still remembers writing the code tests only what it already thought of.
        self.assertEqual([m["role"] for m in requests[2]["messages"]], ["system", "user"])
        self.assertIn("git diff ", review["content"])
        self.assertIn("reviewed.txt", files)

    def test_a_request_the_server_dropped_is_sent_again_once_it_answers(self):
        run, requests, files = self.run_autopilot(
            [None, writes("done.txt", "finished"), says("Done."), says("Checked.")], "test -f done.txt")
        self.assertEqual(run.returncode, 0, run.stdout)
        self.assertEqual(requests[0]["messages"], requests[1]["messages"])
        self.assertIn("done.txt", files)

    def test_a_run_that_changed_nothing_is_not_reviewed(self):
        run, requests, _ = self.run_autopilot([says("No change needed.")], "true")
        self.assertEqual(run.returncode, 0, run.stdout)
        self.assertEqual(len(requests), 1, run.stdout)

    def test_a_review_that_breaks_the_check_fails_the_run(self):
        run, _, _ = self.run_autopilot(
            [writes("done.txt", "finished"), says("Done."), writes("broken", "y"), says("Checked.")],
            "test -f done.txt && ! test -f broken")
        self.assertEqual(run.returncode, 1, run.stdout)

    def test_a_review_that_runs_out_of_steps_keeps_a_passing_result(self):
        unrun = says("<tool_call>\n<function=run_command>\n</function>\n</tool_call>")
        run, _, files = self.run_autopilot(
            [writes("done.txt", "finished"), says("Done."), writes("a", "1"), unrun],
            "test -f done.txt", steps=1)
        self.assertEqual(run.returncode, 0, run.stdout)
        self.assertIn("done.txt", files)

    UNRUN = says("<tool_call>\n<function=run_command>\n</function>\n</tool_call>")

    def test_out_of_steps_with_passing_checks_goes_on_to_the_review(self):
        run, requests, files = self.run_autopilot(
            [writes("done.txt", "finished"), self.UNRUN, says("Checked.")], "test -f done.txt", steps=1)
        self.assertEqual(run.returncode, 0, run.stdout)
        self.assertEqual(len(requests), 3, run.stdout)
        self.assertIn(TASK, requests[2]["messages"][-1]["content"])
        self.assertIn("done.txt", files)

    def test_a_run_that_never_finishes_is_not_done(self):
        run, _, _ = self.run_autopilot(
            [writes("done.txt", "finished"), self.UNRUN, writes("a", "1"), self.UNRUN], "test -f done.txt", steps=1)
        self.assertEqual(run.returncode, 1, run.stdout)

    def test_out_of_steps_with_failing_checks_uses_a_retry(self):
        run, _, files = self.run_autopilot(
            [writes("a", "1"), self.UNRUN, writes("done.txt", "finished"), says("Done."), says("Checked.")],
            "test -f done.txt", steps=1, retries=1)
        self.assertEqual(run.returncode, 0, run.stdout)
        self.assertIn("done.txt", files)


class OvernightPassTest(unittest.TestCase):
    """`--run-overnight` with a clock and an agent that are scripts on PATH."""

    def run_pass(self, now, automations, agent="exit 0", held=(), again=False):
        """`held` are locks another process has during the pass. `again` runs a second pass without them."""
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        for folder in ("bin", "state", "project"):
            (root / folder).mkdir()
        state = root / "state" / "workspace.json"
        day, clock = now.split()
        scripts = {"date": f"echo '{day}-{clock}|{now}|{day}|1000'", "codex": f"STATE='{state}'\n{agent}"}
        for name, body in scripts.items():
            (root / "bin" / name).write_text(f"#!/bin/sh\n{body}\n")
            (root / "bin" / name).chmod(0o755)
        defaults = {"provider": "codex", "prompt": "x", "enabled": True, "project_root": str(root / "project")}
        state.write_text(json.dumps({"projects": [], "automations": [
            {**defaults, "id": f"a{i}", "name": f"a{i}", **item} for i, item in enumerate(automations)]}))

        def once():
            run = subprocess.run([str(BINARY), "--run-overnight", str(state.parent)], cwd=root, capture_output=True, text=True,
                                 env={"PATH": f"{root}/bin:/usr/bin:/bin", "HOME": str(root)}, timeout=60)
            self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
            return run.stdout, json.loads(state.read_text())

        locks = [open(state.parent / name, "w") for name in held]
        for lock in locks:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        first = once()
        for lock in locks:
            lock.close()
        return (first, once()) if again else first

    def test_a_state_that_cannot_be_read_is_an_error_and_stays(self):
        with tempfile.TemporaryDirectory() as folder:
            state = Path(folder, "workspace.json")
            env = {"PATH": "/usr/bin:/bin", "HOME": folder}
            command = [str(BINARY), "--run-overnight", folder]
            self.assertEqual(subprocess.run(command, capture_output=True, env=env, timeout=60).returncode, 0)
            state.write_text('{"automations":[{"id"')
            run = subprocess.run(command, capture_output=True, text=True, env=env, timeout=60)
            self.assertEqual(run.returncode, 1, run.stdout)
            self.assertIn("cannot be read", run.stdout)
            self.assertEqual(state.read_text(), '{"automations":[{"id"')

    def test_a_schedule_just_before_midnight_runs_in_the_next_pass(self):
        out, state = self.run_pass("2026-12-27 00:02", [{"schedule": "23:55", "last_day": "2026-12-25"}])
        self.assertIn("1 ran", out)
        self.assertEqual(state["automations"][0]["last_day"], "2026-12-26")

    def test_what_the_app_saved_during_a_pass_is_kept(self):
        edit = """python3 - "$STATE" <<'EOF'
import json, sys
state = json.load(open(sys.argv[1]))
state["projects"].append({"root": "/made-meanwhile", "provider": "codex"})
state["automations"][0]["prompt"] = "edited"
del state["automations"][1]
json.dump(state, open(sys.argv[1], "w"))
EOF"""
        _, state = self.run_pass("2026-12-26 09:05", [{"schedule": "09:00"}, {"schedule": "manual"}], edit)
        self.assertEqual([p["root"] for p in state["projects"]], ["/made-meanwhile"])
        self.assertEqual([a["id"] for a in state["automations"]], ["a0"])
        self.assertEqual(state["automations"][0]["prompt"], "edited")
        self.assertEqual(state["automations"][0]["last_status"], "done")
        self.assertEqual(state["automations"][0]["last_day"], "2026-12-26")

    def test_a_run_that_a_crash_cut_off_runs_again(self):
        out, state = self.run_pass("2026-12-26 09:05", [{"schedule": "09:00", "last_status": "running"},
                                                        {"schedule": "manual", "last_status": "running"}])
        self.assertIn("1 ran", out)
        self.assertEqual([a["last_status"] for a in state["automations"]], ["done", "failed"])

    def test_a_pass_leaves_the_schedule_to_the_open_app(self):
        out, state = self.run_pass("2026-12-26 09:05", [{"schedule": "09:00"}, {"schedule": "manual", "last_status": "running"}],
                                   held=["automations.lock", "workspace.lock"])
        self.assertNotIn("=== Overnight automation", out)
        self.assertNotIn("last_day", state["automations"][0])
        self.assertEqual(state["automations"][1]["last_status"], "running")

    def test_a_pass_does_not_write_the_state_of_an_app_opened_meanwhile(self):
        (out, during), (later, after) = self.run_pass("2026-12-26 09:05", [{"schedule": "09:00"}],
                                                      held=["workspace.lock"], again=True)
        self.assertIn("1 ran", out)
        self.assertNotIn("last_day", during["automations"][0])
        # The result waited next to the state and is in it once the app is gone.
        self.assertIn("0 ran", later)
        self.assertEqual(after["automations"][0]["last_status"], "done")
        self.assertEqual(after["automations"][0]["last_day"], "2026-12-26")

    def test_an_automation_switched_off_during_a_pass_does_not_run(self):
        edit = """python3 - "$STATE" <<'EOF'
import json, sys
state = json.load(open(sys.argv[1]))
state["automations"][1]["enabled"] = False
json.dump(state, open(sys.argv[1], "w"))
EOF"""
        out, _ = self.run_pass("2026-12-26 09:05", [{"schedule": "09:00"}, {"schedule": "09:00"}], edit)
        self.assertIn("1 ran", out)


if __name__ == "__main__":
    unittest.main()
