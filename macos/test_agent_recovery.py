"""Drive the built app through broken replies, Stop and delegation: test_agent_recovery.py Vell.app

On Linux pass the repository root after running ./build.sh.
Each scenario gets its own app, state folder and loopback provider, so they run side by side.
"""
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import time


def text(words, finish='stop'):
    return [{'choices': [{'delta': {'content': words}, 'finish_reason': finish}]}]


def call(name, finish='tool_calls', **arguments):
    return raw_call(name, json.dumps(arguments), finish)


def raw_call(name, arguments, finish):
    function = {'name': name, 'arguments': arguments}
    return [{'choices': [{'delta': {'tool_calls': [{'index': 0, 'id': 'call_1', 'function': function}]}, 'finish_reason': finish}]}]


FIRST = {
    'cut write': raw_call('write_file', '{"path":"keep.txt","content":"new text that is cut o', 'length'),
    'null error': [{'error': None, **text('Fine despite null')[0]}],
    'string error': [{'error': "model 'x' not found"}],
    'cut text': text('Half an ans', 'length'),
    'no end': text('Half an ans', None),
    'approval': call('run_command', command='rm -rf ./nothing-here'),
    'sleep': call('run_command', command='sleep 30'),
    'bad calls': call('read_file', path='missing.txt'),
    'delegate then approval': call('delegate_agent', agent_slug='helper', task='Say hello'),
    'delegate stop': call('delegate_agent', agent_slug='helper', task='HANG'),
    'smaller window': [{'error': {'message': 'the request exceeds the available context size'}}],
    'delegate fails': call('delegate_agent', agent_slug='helper', task='FAIL'),
}


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        shrunk = any('smaller window' in str(r['messages'][-1]['content']) for r in self.server.requests)
        self.respond({'n_ctx': 4096 if shrunk else 8192} if self.path == '/props' else {'data': [{'id': 'fixture'}]})

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        messages = request['messages']
        if not request.get('stream'):
            task = messages[-1]['content']
            if 'HANG' in task:
                self.hang(b' ')
            elif 'FAIL' in task:
                self.respond({'error': 'helper quota exceeded'})
            else:
                self.respond({'choices': [{'message': {'content': 'Hello from the helper'}, 'finish_reason': 'stop'}]})
            return
        self.server.requests.append(request)
        asked = [m['content'] for m in messages if m['role'] == 'user'][-1].split('\n')[-1]
        chunks = text('All done')
        if messages[-1]['role'] != 'tool':
            chunks = FIRST.get(asked, chunks)
            if asked == 'hang':
                self.hang(('data: ' + json.dumps(text('Partial words', None)[0]) + '\n\n').encode())
                return
        elif asked == 'bad calls':
            chunks = FIRST[asked]
        elif asked == 'delegate then approval':
            chunks = FIRST['approval']
        end = '' if asked == 'no end' else 'data: [DONE]\n\n'
        body = ''.join('data: ' + json.dumps(chunk) + '\n\n' for chunk in chunks) + end
        self.respond(body, 'text/event-stream')

    def hang(self, first):
        self.send_response(200)
        self.end_headers()
        try:
            self.wfile.write(first)
            for _ in range(80):
                self.wfile.flush()
                time.sleep(.25)
                self.wfile.write(b'\n')
        except OSError:
            pass  # Stop closed the connection.

    def respond(self, body, kind='application/json'):
        self.send_response(200)
        self.send_header('Content-Type', kind)
        self.end_headers()
        self.wfile.write((body if isinstance(body, str) else json.dumps(body)).encode())


DRIVER = """
;(async () => {
  const wait = async (ready, label, ms = 9000) => {
    const until = Date.now() + ms;
    while (!ready()) {
      if (Date.now() > until) throw Error(label);
      await new Promise(resolve => setTimeout(resolve, 40));
    }
  };
  const report = {};
  try {
    await wait(() => chat(), "no project");
    const binding = {id:"fixture", label:"Fixture", base_url:"http://127.0.0.1:PORT/v1", protocol:"openai", model:"fixture", agentic:true};
    send("saveBinding", {...binding, context_limit:64000, max_tool_steps:9});
    await wait(() => model.bindings.some(b => b.id === "fixture"), "binding missing");
    // The settings page sends no limits.
    send("saveBinding", {...binding, model:"fixture-2"});
    const saved = () => model.bindings.find(b => b.id === "fixture");
    await wait(() => saved().model === "fixture-2", "binding not saved again");
    report.kept = [saved().context_limit, saved().max_tool_steps];
    send("agentSave", {slug:"helper", name:"Helper", provider:"api:fixture"});
    act("provider", {data:"api:fixture"});
    await wait(() => chat().provider === "api:fixture", "provider unchanged");
    const scenario = SCENARIO, full = !/approval|codex/.test(scenario);
    if (scenario === "codex stop") {
      act("provider", {data:"codex"});
      await wait(() => chat().provider === "codex", "codex not chosen");
    }
    if (full) { act("accessMode", {mode:"full"}); await wait(() => chat().access_mode === "full", "access unchanged"); }
    setInput(scenario); submit();
    if (scenario === "stop at once") { act("stop"); act("stop"); act("stop"); }
    else await wait(() => busy(chat()) || chat().timeline.length, "not started");
    if (scenario === "codex stop") {
      await wait(() => chat().waiting && !$("approval").hidden, "no approval shown");
      act("stop");
      act("stop");
    }
    if (["approval", "delegate then approval"].includes(scenario)) await wait(() => chat().waiting && !$("approval").hidden, "no approval shown");
    if (scenario === "hang") await wait(() => chat().messages.some(m => m.text.includes("Partial words")), "nothing streamed");
    if (["sleep", "delegate stop"].includes(scenario)) await wait(() => chat().messages.some(m => /sleep 30|delegate_agent/.test(m.text)), "tool not started");
    if (["approval", "delegate then approval", "hang", "sleep", "delegate stop"].includes(scenario)) act("stop");
    if (scenario !== "stop at once") await wait(() => !busy(chat()) && chat().timeline.length, "turn never ended");
    setInput("after"); submit();
    if (scenario === "codex stop") for (let left = 2; left; left--) {
      await wait(() => chat().waiting && $("approval").querySelector("button"), "no approval after Stop");
      const button = $("approval").querySelector("button");
      button.click();
      await wait(() => !button.isConnected, "approval stays");
    }
    await wait(() => !busy(chat()) && chat().timeline.length > 1, "chat stuck: " + chat().phase);
    if (scenario === "smaller window") await wait(() => chat().stats.context_limit === 4096, "the window was not asked for again");
    report.limit = chat().stats.context_limit;
  } catch (e) { report.error = String(e); }
  if (chat()) {
    report.outcomes = chat().timeline.map(row => row.outcome);
    report.status = chat().messages.filter(m => m.role === "status").map(m => m.text).join("|");
  }
  send("testResult", {data: JSON.stringify(report)});
  send("quit");
})();
"""


def run(app, scenario):
    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(('127.0.0.1', 0), Provider) as server:
        server.requests = []
        server.daemon_threads = True
        server.block_on_close = False
        threading.Thread(target=server.serve_forever, daemon=True).start()
        root = Path(tmp)
        project = root / 'fixture project'
        project.mkdir()
        (project / 'keep.txt').write_text('PRECIOUS\n')
        view = root / 'view2'
        linux = sys.platform.startswith("linux")
        binary = app / ("build/blood-workspace" if linux else "Contents/MacOS/Vell")
        shutil.copytree(app / ("view2" if linux else "Contents/Resources/view2"), view)
        with (view / 'tools.js').open('a') as js:
            js.write(DRIVER.replace('PORT', str(server.server_port)).replace('SCENARIO', json.dumps(scenario)))
        (root / 'bin').mkdir()
        (root / 'bin/codex').symlink_to(Path(__file__).resolve().parents[1] / 'tests/provider.py')
        env = dict(HOME=tmp, PATH=f'{tmp}/bin:/usr/bin:/bin', SHELL='/bin/sh', TMPDIR=os.getenv('TMPDIR', '/tmp'),
                   BLOOD_WORKSPACE_STATE=str(root / 'state'), BLOOD_WORKSPACE_SMOKE='1')
        if linux:
            for key in ("DISPLAY", "WAYLAND_DISPLAY", "XDG_RUNTIME_DIR", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS",
                        "WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS", "LIBGL_ALWAYS_SOFTWARE"):
                if key in os.environ:
                    env[key] = os.environ[key]
        try:
            result = subprocess.run([binary, view, project], env=env, timeout=60,
                                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, check=True)
        finally:
            server.shutdown()
        return json.loads(result.stdout), server.requests, (project / 'keep.txt').read_text()


def check(app, scenario, outcome, status=''):
    report, requests, kept = run(app, scenario)
    print(f'{scenario}: {json.dumps(report)}', flush=True)
    assert 'error' not in report, report
    assert report['outcomes'] == [outcome, 'finished'], report
    assert status in report['status'], report
    assert report['kept'] == [64000, 9], 'saving again reset the limits'
    assert kept == 'PRECIOUS\n', 'the file was changed'
    assert 'Agent exited' not in report['status'], 'Stop was reported as a broken agent'
    if scenario == 'codex stop':
        return requests
    for request in requests:
        history = request['messages']
        assert not any(a['role'] == b['role'] == 'user' for a, b in zip(history, history[1:])), 'two questions in a row'
        for at, message in enumerate(history):
            for wanted in message.get('tool_calls', []):
                json.loads(wanted['function']['arguments'])
                assert any(m.get('tool_call_id') == wanted['id'] for m in history[at + 1:]), 'a call without a result'
    after = requests[-1]['messages'][-1]['content']
    assert after.endswith('after') and '(oldest first)' not in after, 'the history was sent twice'
    return requests


def main(app):
    cases = [
        ('cut write', 'finished', "cut off at the model's output limit"),
        ('null error', 'finished'),
        ('string error', 'failed', "API error: model 'x' not found"),
        ('cut text', 'finished', "cut off at the model's output limit"),
        ('no end', 'finished', 'without its end mark'),
        ('approval', 'cancelled'),
        ('sleep', 'cancelled'),
        ('stop at once', 'cancelled'),
        ('codex stop', 'cancelled'),
        ('smaller window', 'failed', 'exceeds the available context size'),
        ('hang', 'cancelled'),
        ('bad calls', 'failed', '4 tool or command errors'),
        ('delegate then approval', 'cancelled'),
        ('delegate stop', 'cancelled'),
        ('delegate fails', 'finished'),
    ]
    with ThreadPoolExecutor(4) as pool:
        runs = [(case[0], pool.submit(check, app, *case)) for case in cases]
    sent, failed = {}, []
    for name, result in runs:
        try:
            sent[name] = result.result()
        except (AssertionError, subprocess.SubprocessError, ValueError) as error:
            failed.append(f'{name}: {error}')
    if failed:
        sys.exit('\n'.join(failed))
    assert any('Partial words' in str(m['content']) for m in sent['hang'][-1]['messages']), 'the partial answer is missing'
    assert any('helper quota exceeded' in str(m['content']) for m in sent['delegate fails'][-1]['messages']), 'the reason is missing'
    print('AGENT_RECOVERY_OK')


if __name__ == '__main__':
    main(Path(sys.argv[1]))
