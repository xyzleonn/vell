"""Tests for web.c, the remote control server. Run: python3 -I tests/test_web.py"""
import base64
import json
import os
import shutil
import signal
import socket
import stat
import struct
import subprocess
import tempfile
import time
import unittest

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILD = tempfile.mkdtemp(prefix="bloodline-web-")
HARNESS = os.path.join(BUILD, "harness")


def setUpModule():
    flags = subprocess.check_output(["pkg-config", "--cflags", "--libs", "libsoup-3.0", "json-glib-1.0"], text=True)
    subprocess.check_call(["cc", "-std=gnu17", "-Wall", "-Wextra", "-Werror", "-o", HARNESS,
                           os.path.join(REPO, "tests", "web_harness.c"), os.path.join(REPO, "web.c"), *flags.split()])


def tearDownModule():
    shutil.rmtree(BUILD)


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Web(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="bloodline-web-")
        self.view = os.path.join(self.tmp, "view")
        self.state = os.path.join(self.tmp, "state")
        os.mkdir(self.view)
        for name, text in (("index.html", "<title>Bloodline</title>"), ("workspace.js", "// view")):
            with open(os.path.join(self.view, name), "w") as f:
                f.write(text)
        with open(os.path.join(self.tmp, "web.c"), "w") as f:
            f.write("outside")
        os.symlink(os.path.join(self.tmp, "web.c"), os.path.join(self.view, "link.c"))
        self.port = free_port()
        self.start()

    def tearDown(self):
        self.stop()
        shutil.rmtree(self.tmp)

    def start(self):
        self.proc = subprocess.Popen([HARNESS, self.view, self.state, str(self.port)], stdout=subprocess.PIPE, text=True)
        self.assertEqual(self.proc.stdout.readline(), "ready\n")

    def stop(self):
        self.proc.kill()
        self.proc.wait()
        self.proc.stdout.close()

    def password(self):
        with open(os.path.join(self.state, "remote-password")) as f:
            return f.read()

    def request(self, method, path, headers=None, body=""):
        lines = [f"{method} {path} HTTP/1.1", f"Host: 127.0.0.1:{self.port}", "Connection: close",
                 f"Content-Length: {len(body)}", *(f"{k}: {v}" for k, v in (headers or {}).items())]
        with socket.create_connection(("127.0.0.1", self.port), timeout=5) as s:
            s.sendall(("\r\n".join(lines) + "\r\n\r\n" + body).encode())
            data = b""
            while chunk := s.recv(65536):
                data += chunk
        head, _, payload = data.partition(b"\r\n\r\n")
        status, *rest = head.decode().split("\r\n")
        return int(status.split()[1]), {k.lower(): v.strip() for k, v in (r.split(":", 1) for r in rest)}, payload

    def login(self, password=None):
        return self.request("POST", "/login", {"Content-Type": "application/x-www-form-urlencoded"},
                            "password=" + (self.password() if password is None else password))

    def cookie(self):
        return self.login()[1]["set-cookie"].split(";")[0]

    def upgrade(self, cookie=None, origin=None):
        headers = [f"GET /bridge HTTP/1.1", f"Host: 127.0.0.1:{self.port}", "Upgrade: websocket",
                   "Connection: Upgrade", "Sec-WebSocket-Version: 13",
                   "Sec-WebSocket-Key: " + base64.b64encode(os.urandom(16)).decode(),
                   f"Origin: {origin or f'https://127.0.0.1:{self.port}'}"]
        if cookie:
            headers.append(f"Cookie: {cookie}")
        s = socket.create_connection(("127.0.0.1", self.port), timeout=5)
        self.addCleanup(s.close)
        s.sendall(("\r\n".join(headers) + "\r\n\r\n").encode())
        head = b""
        while not head.endswith(b"\r\n\r\n"):
            byte = s.recv(1)
            if not byte:
                break
            head += byte
        return int(head.split()[1]), s

    def send(self, s, text):
        data, mask = text.encode(), os.urandom(4)
        if len(data) < 126:
            size = bytes([0x80 | len(data)])
        elif len(data) < 65536:
            size = bytes([0x80 | 126]) + struct.pack(">H", len(data))
        else:
            size = bytes([0x80 | 127]) + struct.pack(">Q", len(data))
        s.sendall(b"\x81" + size + mask + bytes(map(int.__xor__, data, mask * (len(data) // 4 + 1))))

    def receive(self, s):
        def exactly(n):
            out = b""
            while len(out) < n:
                chunk = s.recv(n - len(out))
                if not chunk:
                    raise ConnectionError("closed")
                out += chunk
            return out
        first, size = exactly(2)
        if size == 126:
            size = struct.unpack(">H", exactly(2))[0]
        elif size == 127:
            size = struct.unpack(">Q", exactly(8))[0]
        payload = exactly(size)
        if first & 0x0F == 8:
            raise ConnectionError("closed")
        return payload.decode()

    def receive_accepted(self, s):
        while True:
            text = self.receive(s)
            if '"notice"' not in text:
                return text

    def test_no_cookie_redirects_to_login(self):
        status, headers, _ = self.request("GET", "/")
        self.assertEqual((status, headers["location"]), (303, "/login"))
        status, _, body = self.request("GET", "/login")
        self.assertEqual(status, 200)
        self.assertIn(b'name="password"', body)

    def test_wrong_password_then_lockout(self):
        self.assertEqual([self.login("wrong")[0] for _ in range(5)], [401] * 5)
        self.assertEqual(self.login()[0], 429)

    def test_login_serves_view(self):
        status, headers, _ = self.login()
        self.assertEqual(status, 303)
        for flag in ("HttpOnly", "Secure", "SameSite=Strict"):
            self.assertIn(flag, headers["set-cookie"])
        cookie = {"Cookie": headers["set-cookie"].split(";")[0]}
        self.assertIn(b"Bloodline", self.request("GET", "/", cookie)[2])
        status, headers, _ = self.request("GET", "/workspace.js", cookie)
        self.assertEqual(status, 200)
        self.assertTrue(headers["content-type"].startswith("text/javascript"))

    def test_path_escape(self):
        cookie = {"Cookie": self.cookie()}
        for path in ("/../web.c", "/%2e%2e/web.c", "/..%2fweb.c", "/link.c"):
            status, _, body = self.request("GET", path, cookie)
            self.assertNotEqual(status, 200, path)
            self.assertNotIn(b"outside", body, path)

    def test_bridge_needs_cookie_and_origin(self):
        self.assertEqual(self.upgrade()[0], 401)
        self.assertEqual(self.upgrade("bloodline=guess")[0], 401)
        self.assertEqual(self.upgrade(self.cookie(), "https://evil.example")[0], 403)
        self.assertEqual(self.upgrade(self.cookie())[0], 101)

    def test_allowlist(self):
        status, s = self.upgrade(self.cookie())
        self.assertEqual(status, 101)
        for text in ('{"op":"terminalInput"}', '{"op":"quit"}', '{"op":"remote","on":false}', "not json", "[1]",
                     '{"op":5}', '{"op":"ready","n":1}'):
            self.send(s, text)
        self.assertEqual(json.loads(self.receive_accepted(s)), {"op": "ready", "n": 1})

    def test_images_can_be_sent_and_removed(self):
        _, s = self.upgrade(self.cookie())
        self.send(s, '{"op":"focus","data":"0"}')  # a phone must not change the PC's focus
        for op in ("addRef", "deleteRef"):
            self.send(s, '{"op":"%s"}' % op)
            self.assertEqual(json.loads(self.receive(s)), {"op": op})

    def test_photo_sized_message_arrives(self):
        _, s = self.upgrade(self.cookie())
        self.send(s, '{"op":"addRef","data_url":"%s"}' % ("A" * 2_000_000))
        self.assertGreater(len(self.receive(s)), 2_000_000)

    def test_api_keys_stay_on_the_pc(self):
        _, s = self.upgrade(self.cookie())
        self.send(s, '{"op":"ready","x":"show-state"}')
        message = self.receive(s)
        self.assertNotIn("sk-secret", message)
        self.assertEqual(json.loads(json.loads(message)["data"]), {"bindings": [{"id": "a", "api_key": ""}], "selected": "p"})

    def test_silent_client_is_dropped(self):
        _, s = self.upgrade(self.cookie())
        s.settimeout(40)
        started = time.time()
        while s.recv(4096):  # pings arrive and are never answered
            self.assertLess(time.time() - started, 35)

    def test_refused_action_says_so(self):
        _, s = self.upgrade(self.cookie())
        for op in ("uiPrefs", "focus", "hidePreview", "chatView", "fold", "moveChat", "newSession"):  # only the last is worth a notice
            self.send(s, '{"op":"%s"}' % op)
        self.assertEqual(json.loads(self.receive(s)), {"kind": "notice", "data": "That can only be done on the PC."})
        self.send(s, '{"op":"ready"}')
        self.assertEqual(json.loads(self.receive(s)), {"op": "ready"})  # one notice, not one per refusal

    def test_home_screen_files_need_no_cookie(self):
        for name in ("manifest.webmanifest", "icon-180.png", "icon-512.png"):
            with open(os.path.join(self.view, name), "w") as f:
                f.write("x")
        status, headers, _ = self.request("GET", "/manifest.webmanifest")
        self.assertEqual((status, headers["content-type"]), (200, "application/manifest+json"))
        self.assertEqual(self.request("GET", "/icon-180.png")[0], 200)
        self.assertEqual(self.request("GET", "/icon-512.png")[0], 200)

    def test_duplicate_op_cannot_smuggle(self):
        _, s = self.upgrade(self.cookie())
        self.send(s, '{"op":"terminalInput","op":"ready"}')
        self.assertEqual(self.receive(s).count('"op"'), 1)

    def test_stop_disconnects(self):
        cookie = self.cookie()
        _, s = self.upgrade(cookie)
        self.proc.send_signal(signal.SIGUSR2)
        with self.assertRaises(OSError):
            self.receive(s)
        time.sleep(0.1)
        with self.assertRaises(OSError):
            self.upgrade(cookie)

    def test_port_taken(self):
        other = subprocess.run([HARNESS, self.view, self.state, str(self.port)], capture_output=True, text=True, timeout=10)
        self.assertEqual(other.returncode, 1)
        self.assertTrue(other.stderr.strip())

    def restart_with_password(self, text):
        self.stop()
        with open(os.path.join(self.state, "remote-password"), "w") as f:
            f.write(text)
        self.start()

    def test_password_file_mode(self):
        before = self.password()
        self.assertEqual(stat.S_IMODE(os.stat(os.path.join(self.state, "remote-password")).st_mode), 0o600)
        self.stop()
        self.start()
        self.assertEqual(self.password(), before)

    def test_new_password_is_easy_to_type(self):
        self.assertRegex(self.password(), r"\A(?:[bdfghjkmnprstvwz][aeiu]){5}\Z")

    def test_own_password_is_kept(self):
        self.restart_with_password("blue-kettle-9\n")
        self.assertEqual(self.login("blue-kettle-9")[0], 303)

    def test_short_password_is_replaced(self):
        self.restart_with_password("1234")
        self.assertNotEqual(self.password(), "1234")
        self.assertEqual(self.login("1234")[0], 401)

    def test_remote_pwa_assets_are_not_blocked_by_bridge_prefix(self):
        remote_dir = os.path.join(REPO, "remote")
        self.stop()
        self.proc = subprocess.Popen([HARNESS, remote_dir, self.state, str(self.port)], stdout=subprocess.PIPE, text=True)
        self.assertEqual(self.proc.stdout.readline(), "ready\n")
        cookie = {"Cookie": self.cookie()}
        for path in ("/", "/remote.css", "/transport.js", "/md.js", "/app.js", "/manifest.webmanifest", "/icon-180.png", "/icon-512.png"):
            status, _, body = self.request("GET", path, cookie)
            self.assertEqual(status, 200, path)
            self.assertGreater(len(body), 0, path)

if __name__ == "__main__":
    unittest.main()
