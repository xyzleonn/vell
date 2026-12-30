"""Pass a staged Vell.app or a built Linux checkout. Uses disposable HOME and loopback fixtures."""
import base64
import functools
import http.server
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time

repo = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(repo / 'tests'), str(repo / 'tools')]
from test_web import Web, BUILD
from browser_mcp import ask

shutil.rmtree(BUILD)
linux = sys.platform.startswith("linux")
app = Path(sys.argv[1]) if linux else Path(sys.argv[1]) / 'Contents'
binary = app / ('build/blood-workspace' if linux else 'MacOS/Vell')
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    view = root / 'view2'
    shutil.copytree(app / ('view2' if linux else 'Resources/view2'), view)
    project = root / 'fixture'
    project.mkdir()
    (project / 'index.html').write_text("""<title>Local fixture</title><script>console.log('console fixture')</script>
        <input aria-label="Name"><button onclick="document.querySelector('p').textContent=document.querySelector('input').value">Say</button><p></p>""")
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(
        http.server.SimpleHTTPRequestHandler, directory=project))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with (view / 'tools.js').open('a') as js:
        js.write("""
;(() => {
  const receive = window.receive;
  let disabled = false;
  window.receive = m => {
    receive(m);
    if (m.kind === "webWatch" && m.data === "screenshot" && !disabled) {
      disabled = true;
      setTimeout(() => {
        $("s-agent_browser").checked = false;
        $("s-agent_browser").dispatchEvent(new Event("change"));
        $("remote-enable").click();
      }, 1200);
      setTimeout(() => send("quit"), 3500);
    }
  };
  setTimeout(() => $("remote-enable").click(), 1200);
})();
""")
    state = root / 'state'
    env = dict(os.environ, HOME=tmp, BLOOD_WORKSPACE_STATE=str(state), SHELL='/bin/sh')
    with subprocess.Popen([binary, view, project], env=env) as proc:
        try:
            for _ in range(100):
                if (state / 'remote-password').exists(): break
                time.sleep(.1)
            web = Web()
            web.state, web.port = str(state), 8787
            assert (state / 'remote-password').exists()
            assert web.request('GET', '/')[0] == 303
            cookie = web.cookie()
            assert web.request('GET','/',{'Cookie':cookie})[0] == 200
            status, ws = web.upgrade(cookie)
            assert status == 101
            web.send(ws,'{"op":"ready"}')
            for _ in range(30):
                m = json.loads(web.receive(ws))
                if m['kind']=='state':
                    assert 'fixture' in m['data']
                    break
            else: raise AssertionError('missing workspace')
            web.doCleanups()
            print('Remote sign-in, assets and live state OK',flush=True)
            if linux:
                path = Path(env.get('XDG_RUNTIME_DIR', root / '.cache')) / f'vein-browser-{proc.pid}.sock'
            else:
                path, = Path('/tmp').glob(f'vein-*/vein-browser-{proc.pid}.sock')
            assert path.stat().st_mode & 0o077 == 0
            def command(op, **args):
                reply = ask(str(path),dict(op=op,**args))
                assert reply['ok'], reply['text'][:150]
                return reply['text']
            page = command('open',url=f'http://127.0.0.1:{server.server_port}/')
            assert 'Local fixture' in page and '[1]' in page, page[:200]
            assert 'console fixture' in command('console')
            command('type',ref=0,text='fixture value')
            assert 'fixture value' in command('click',ref=1)
            assert 'fixture value' in command('read')
            assert base64.b64decode(command('screenshot')).startswith(b'\x89PNG')
            print('Browser open, console, type, click, read and snapshot OK',flush=True)
            time.sleep(2)
            assert not ask(str(path),{'op':'read'})['ok']
            with socket.socket() as sock:
                assert sock.connect_ex(('127.0.0.1',8787)) != 0
            assert proc.wait(timeout=6) == 0
            assert not path.exists()
            print('Permission revocation, remote shutdown and socket cleanup OK')
        finally:
            server.shutdown()
            if proc.poll() is None: proc.terminate()
