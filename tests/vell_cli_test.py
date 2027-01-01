import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

from tools import vell_cli


SAMPLE_WORKSPACE = {
    "projects": [
        {
            "id": "/tmp/demo-app",
            "parent": "",
            "root": "/tmp/demo-app",
            "title": "Fix login redirect bug",
            "provider": "claude",
            "model": "claude-sonnet-5-6",
            "session": "sess-12345678",
            "project_pinned": True,
            "chat_pinned": False,
            "chat_archived": False,
            "messages": [
                {"role": "user", "text": "Why does login redirect fail?"},
                {"role": "assistant", "text": "Check callback URL validation.", "model": "claude-sonnet-5-6"},
            ],
        },
        {
            "id": "/tmp/demo-app#2",
            "parent": "/tmp/demo-app",
            "root": "/tmp/demo-app",
            "title": "Archived experiment",
            "provider": "codex",
            "model": "gpt-6.3-astra",
            "session": "",
            "chat_archived": True,
            "messages": [{"role": "user", "text": "old note"}],
        },
    ]
}


class VellCliTest(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.state_path = Path(self.tmpdir.name)
        (self.state_path / "workspace.json").write_text(json.dumps(SAMPLE_WORKSPACE), encoding="utf-8")
        self.env_patch = mock.patch.dict(os.environ, {"BLOOD_WORKSPACE_STATE": str(self.state_path), "NO_COLOR": "1"})
        self.env_patch.start()

    def tearDown(self):
        self.env_patch.stop()
        self.tmpdir.cleanup()

    def _run_cli(self, argv):
        buf = io.StringIO()
        with redirect_stdout(buf):
            rc = vell_cli.main(argv)
        return rc, buf.getvalue()

    def test_no_open_subcommand(self):
        self.assertNotIn("open", vell_cli.SUBCOMMANDS)

    def test_default_launches_interactive_session(self):
        with mock.patch("tools.vell_cli.run_interactive", return_value=0) as mock_repl, \
             mock.patch("sys.stdin.isatty", return_value=True), \
             mock.patch("tools.vell_cli.pick_default_agent", return_value="claude"):
            rc = vell_cli.main([])
        self.assertEqual(rc, 0)
        mock_repl.assert_called_once()

    def test_positional_one_shot_prompt(self):
        with mock.patch("tools.vell_cli.run_agent_turn", return_value=(0, 0.2)) as mock_turn, \
             mock.patch("sys.stdin.isatty", return_value=True), \
             mock.patch("tools.vell_cli.pick_default_agent", return_value="codex"):
            rc = vell_cli.main(["-a", "codex", "fix", "tests"])
        self.assertEqual(rc, 0)
        mock_turn.assert_called_once()
        self.assertEqual(mock_turn.call_args.args[0], "codex")
        self.assertEqual(mock_turn.call_args.args[1], "fix tests")

    def test_at_mention_expansion(self):
        demo = self.state_path / "hello.txt"
        demo.write_text("secret_value = 42\n", encoding="utf-8")
        expanded, attached = vell_cli.expand_at_mentions("Check @hello.txt please", self.state_path)
        self.assertEqual(attached, ["hello.txt"])
        self.assertIn("secret_value = 42", expanded)

    def test_chats_list_and_archive_filter(self):
        rc, out = self._run_cli(["chats", "--json"])
        self.assertEqual(rc, 0)
        data = json.loads(out)
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]["title"], "Fix login redirect bug")

        rc_all, out_all = self._run_cli(["chats", "--all", "--json"])
        self.assertEqual(rc_all, 0)
        self.assertEqual(len(json.loads(out_all)), 2)

    def test_show_and_search(self):
        rc, out = self._run_cli(["show", "1", "--json"])
        self.assertEqual(rc, 0)
        payload = json.loads(out)
        self.assertEqual(len(payload["messages"]), 2)

        rc_s, out_s = self._run_cli(["search", "callback", "--json"])
        self.assertEqual(rc_s, 0)
        hits = json.loads(out_s)
        self.assertEqual(len(hits), 1)
        self.assertIn("callback", hits[0]["snippet"].lower())

    def test_build_agent_command_variants(self):
        cmd_claude = vell_cli.build_agent_command("claude", "hi", model="sonnet", session_id="s-1")
        self.assertEqual(cmd_claude, ["claude", "-p", "--resume", "s-1", "--model", "sonnet", "hi"])

        cmd_codex = vell_cli.build_agent_command("codex", "fix tests", model="gpt-6.3-astra")
        self.assertEqual(cmd_codex, ["codex", "exec", "-m", "gpt-6.3-astra", "fix tests"])

        cmd_gemini = vell_cli.build_agent_command("gemini", "explain")
        self.assertEqual(cmd_gemini, ["gemini", "-p", "explain", "--output-format", "text"])

        cmd_agy = vell_cli.build_agent_command("agy", "hello")
        self.assertEqual(cmd_agy, ["agy", "chat", "hello"])

    def test_completion_zsh(self):
        rc, out = self._run_cli(["completion", "zsh"])
        self.assertEqual(rc, 0)
        self.assertIn("#compdef vell", out)
        self.assertNotIn("'open:", out)

    def test_completion_fish(self):
        rc, out = self._run_cli(["completion", "fish"])
        self.assertEqual(rc, 0)
        self.assertIn("complete -c vell", out)
        self.assertIn("__fish_use_subcommand", out)

    def test_status_json(self):
        rc, out = self._run_cli(["status", "--json"])
        self.assertEqual(rc, 0)
        data = json.loads(out)
        self.assertEqual(data["projects"], 1)
        self.assertEqual(data["chats"], 2)

    def test_chat_bar_alignment(self):
        import re

        ansi_re = re.compile(r"\x1b\[[0-9;]*m")
        top, bottom, status = vell_cli.render_chat_bar_chrome(self.state_path, "claude", "sonnet", width=80)
        self.assertEqual(len(ansi_re.sub("", top)), 80)
        self.assertEqual(len(ansi_re.sub("", bottom)), 80)
        self.assertIn("Chat", top)
        self.assertIn("claude", top)
        self.assertIn("/help", status)


if __name__ == "__main__":
    unittest.main()
