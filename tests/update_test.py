"""Run: python3 -m unittest tests.update_test"""
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / "update.sh"
BUILD = """#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p build
cp program build/blood-workspace
"""


class UpdateTest(unittest.TestCase):
    """update.sh in a clone whose build only copies a file."""

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.origin = Path(temp.name).resolve() / "origin"
        self.clone = self.origin.parent / "my clone"
        self.origin.mkdir()
        self.git(self.origin, "init", "-q", "--template=", "-b", "main")
        shutil.copy(SCRIPT, self.origin / "update.sh")
        (self.origin / ".gitignore").write_text("build/\n")
        self.release("old")
        self.git(self.origin.parent, "clone", "-q", "--template=", str(self.origin), str(self.clone))
        subprocess.run([str(self.clone / "build.sh")], check=True)

    def git(self, folder, *args):
        command = ["git", "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", *args]
        return subprocess.run(command, cwd=folder, check=True, capture_output=True, text=True).stdout.strip()

    def release(self, program, build=BUILD):
        (self.origin / "program").write_text(program)
        (self.origin / "build.sh").write_text(build)
        (self.origin / "build.sh").chmod(0o755)
        self.git(self.origin, "add", "-A")
        self.git(self.origin, "commit", "-q", "-m", program)

    def update(self):
        return subprocess.run([str(self.clone / "update.sh")], cwd="/", capture_output=True, text=True)

    def state(self):
        left = [p.name for p in (self.clone / "build").glob("update.*")]
        self.assertEqual(left, [])
        return (self.clone / "program").read_text(), (self.clone / "build/blood-workspace").read_text()

    def test_switches_checkout_and_program(self):
        self.release("new")
        run = self.update()
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(self.state(), ("new", "new"))
        commit = self.git(self.origin, "rev-parse", "HEAD")
        self.assertEqual((self.clone / "build/source.txt").read_text(), f"{commit}\n{self.clone}\n")

    def test_build_includes_local_edits_and_preserves_untracked_files(self):
        (self.origin / "news").write_text("update")
        self.release("old")
        (self.clone / "program").write_text("mine")
        (self.clone / "notes").write_text("keep")
        run = self.update()
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(self.state(), ("mine", "mine"))
        self.assertEqual((self.clone / "notes").read_text(), "keep")
        self.assertEqual(self.git(self.clone, "rev-parse", "HEAD"), self.git(self.origin, "rev-parse", "HEAD"))
        self.assertEqual(self.git(self.clone, "diff", "--name-only"), "program")

    def test_edits_during_build_cancel_switch(self):
        self.release("old", BUILD + 'echo later > ../../../program\n')
        before = self.git(self.clone, "rev-parse", "HEAD")
        run = self.update()
        self.assertNotEqual(run.returncode, 0)
        self.assertIn("changed during the build", run.stderr)
        self.assertEqual(self.git(self.clone, "rev-parse", "HEAD"), before)
        self.assertEqual(self.state(), ("later\n", "old"))

    def test_failed_build_changes_nothing(self):
        self.release("new", "#!/bin/sh\necho broken >&2\nexit 1\n")
        self.assertNotEqual(self.update().returncode, 0)
        self.assertEqual(self.state(), ("old", "old"))

    def test_own_work_is_left_alone(self):
        self.release("new")
        (self.clone / "program").write_text("mine")
        run = self.update()
        self.assertIn("changed files", run.stderr)
        self.assertEqual(self.state(), ("mine", "old"))
        self.git(self.clone, "commit", "-qam", "mine")
        run = self.update()
        self.assertIn("commits of its own", run.stderr)
        self.assertEqual(self.state(), ("mine", "old"))


if __name__ == "__main__":
    unittest.main()
