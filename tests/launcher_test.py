"""Exercise the actual installer and launcher without starting a GUI or touching user state."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


class Launcher(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve() / "Vell checkout"
        self.root.mkdir()
        for name in ("run.sh", "install.sh"):
            shutil.copy(Path(__file__).resolve().parents[1] / name, self.root)
        home = self.root / "test home"
        self.vell = home / ".local/bin/vell"
        self.state = home / "state"
        self.output = self.root / "result"
        self.env = dict(os.environ, HOME=str(home), XDG_STATE_HOME=str(self.state),
                        XDG_DATA_HOME=str(home / "data"), RESULT=str(self.output),
                        PATH=f"{self.root}:{os.environ['PATH']}")
        self.env.pop("BLOOD_WORKSPACE_STATE", None)
        self.script("build.sh", "exit 0")
        self.script("setsid", 'shift 2; exec "$@"')
        self.script("build/blood-workspace", """printf '%s\\n' "${BLOOD_WORKSPACE_STATE:-}" "$@" > "$RESULT"
exit 17""")
        self.install()

    def script(self, name, body):
        path = self.root / name
        path.parent.mkdir(exist_ok=True)
        path.write_text("#!/bin/sh\n" + body + "\n")
        path.chmod(0o755)

    def install(self):
        subprocess.run([self.root / "install.sh", "view2"], env=self.env, check=True,
                       stdout=subprocess.DEVNULL)

    def launch(self, *args):
        result = subprocess.run(args, env=self.env)
        self.assertEqual(result.returncode, 17)
        return self.output.read_text().splitlines()

    def test_worker_and_state(self):
        for flag in ("--run-automation", "--run-overnight", "--snapshot-before", "--snapshot", "--usage"):
            self.assertEqual(self.launch(self.vell, flag, "two words"),
                             [str(self.state / "blood-workspace-2"), flag, "two words"])
        self.env["BLOOD_WORKSPACE_STATE"] = str(self.root / "custom")
        self.assertEqual(self.launch(self.root / "run.sh", "--new", "--run-overnight"),
                         [self.env["BLOOD_WORKSPACE_STATE"], "--run-overnight"])

    def test_gui_and_reinstall(self):
        self.install()
        for args in [(self.vell,), (self.vell, "--new"), (self.root / "run.sh", "--new")]:
            self.assertEqual(self.launch(*args, "my project"),
                             [str(self.state / "blood-workspace-2"), str(self.root / "view2"), "my project"])
        self.assertEqual(self.launch(self.root / "run.sh"), ["", str(self.root / "view")])

    def test_signal_stops_the_installation(self):
        applications = self.root / "test home/data/applications"
        (applications / "vell.desktop").unlink()
        self.vell.unlink()
        # A previous install may have populated the desktop database caches.
        before = set(applications.iterdir())
        self.script("desktop-file-validate", "kill -TERM $PPID; sleep 1")
        result = subprocess.run([self.root / "install.sh", "view2"], env=self.env,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.assertEqual(result.returncode, 143)
        self.assertFalse(self.vell.is_symlink())
        self.assertEqual(set(applications.iterdir()), before)

    def test_preserve_unmanaged_command(self):
        self.vell.unlink()
        self.vell.write_text("unrelated")
        with self.assertRaises(subprocess.CalledProcessError):
            self.install()
        self.assertEqual(self.vell.read_text(), "unrelated")
