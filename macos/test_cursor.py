"""Exercise Grok Build and legacy Cursor ACP offline. Pass a built Vell executable as the first argument."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

AGENT = """#!/usr/bin/python3
import json, sys
legacy = sys.argv[0].endswith('cursor-agent')
if not legacy and sys.argv[1:] == ['--no-auto-update', 'models']:
    print('Available models:')
    print('  * grok-4.7 (default)')
    sys.exit(0)
assert sys.argv[1:] == (['acp'] if legacy else ['--no-auto-update', 'agent', 'stdio'])
auth = 'cursor_login' if legacy else 'cached_token'
for method in ['initialize', 'authenticate', 'session/new', 'session/prompt', 'session/prompt']:
    req = json.loads(input())
    assert req['method'] == method
    result = {}
    if method == 'initialize':
        result = {'protocolVersion': 1, 'agentCapabilities': {'loadSession': True},
                  'authMethods': [{'id': auth, 'name': 'Login'}]}
    elif method == 'authenticate':
        assert req['params']['methodId'] == auth
        if not legacy:
            assert req['params']['_meta']['headless'] is True
    elif method == 'session/new':
        result = {'sessionId': 'fixture'}
    else:
        assert req['params']['sessionId'] == 'fixture'
        update = {'sessionUpdate': 'agent_message_chunk', 'content': {'type': 'text', 'text': 'Cursor reply'}}
        print(json.dumps({'jsonrpc': '2.0', 'method': 'session/update',
                          'params': {'sessionId': 'fixture', 'update': update}}))
        result = {'stopReason': 'end_turn'}
    print(json.dumps({'jsonrpc': '2.0', 'id': req['id'], 'result': result}), flush=True)
sys.stdin.read()
"""

DRIVER = """
;(async () => {
  async function wait(ready) {
    for (let i = 0; i < 200; i++) {
      if (ready()) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw Error($("log").innerText);
  }
  try {
    await wait(() => chat() && $("agent").querySelector('option[value="cursor"]')?.textContent === "Grok Build");
    act("provider", {data:"cursor"});
    await wait(() => chat().provider === "cursor");
    for (let n = 1; n <= 2; n++) {
      setInput("Fixture turn " + n);
      submit();
      await wait(() => chat().timeline.length === n && !busy(chat()) &&
        $("log").innerText.split("Cursor reply").length === n + 1);
    }
    send("testResult", {data:"CURSOR_OK"});
  } catch (e) { send("testResult", {data:String(e)}); }
  send("quit");
})();
"""

def exercise(legacy):
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        project = root / 'fixture project'
        project.mkdir()
        agent = root / ('cursor-agent' if legacy else 'grok')
        if not legacy:
            fallback = root / 'cursor-agent'
            fallback.write_text('#!/bin/sh\nexit 1\n')
            fallback.chmod(0o700)
        agent.write_text(AGENT)
        agent.chmod(0o700)
        view = root / 'view2'
        shutil.copytree(Path(__file__).resolve().parents[1] / 'view2', view)
        with (view / 'tools.js').open('a') as js:
            js.write(DRIVER if legacy else DRIVER.replace('for (let n', """await wait(() => $("model").querySelector('option[value="grok-4.7"]'));
    for (let n"""))
        env = dict(HOME=tmp, CFFIXED_USER_HOME=tmp, PATH=tmp + ':/usr/bin:/bin', SHELL='/bin/sh',
                   TMPDIR=os.getenv('TMPDIR', '/tmp'), BLOOD_WORKSPACE_STATE=str(root / 'state'),
                   BLOOD_WORKSPACE_SMOKE='1')
        result = subprocess.run([sys.argv[1], view, project], env=env, timeout=35,
                                stdout=subprocess.PIPE, text=True, check=True)
        print(agent.name, result.stdout.strip())
        assert result.stdout.strip() == 'CURSOR_OK'


if __name__ == '__main__':
    exercise(False)
    exercise(True)
