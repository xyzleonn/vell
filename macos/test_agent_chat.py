"""Run six composer turns against a disposable loopback API, with no live credentials."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import base64
import wave
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading


class Provider(BaseHTTPRequestHandler):
    def do_GET(self):
        self.respond(b'{"data":[{"id":"fixture"}]}')

    def do_POST(self):
        requests = self.server.requests
        requests.append(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
        if self.path.endswith('/messages'):
            if len(requests) == 5:
                self.respond(b'{"type":"error","error":{"message":"Fixture quota exceeded"}}')
            else:
                self.respond(b'{"content":[{"type":"text","text":"API error: quoted literally"}]}')
            return
        if len(requests) == 2:
            chunk = {'choices': [{'delta': {'reasoning_content': 'Checking', 'content': 'Streamed answer'}}]}
            self.respond(('data: ' + json.dumps(chunk) + '\n\ndata: [DONE]\n\n').encode(), stream=True)
            return
        text = '' if len(requests) == 3 else 'Fixture answer'
        if len(requests) == 1:
            text = '```html\n<button onclick="this.textContent=42">Count</button>\n```\n\n[Demo](demo.html) ![Image](test.png) [Sound](test.wav)'
        body = json.dumps({'choices': [{'message': {'role': 'assistant', 'content': text}}],
                           'usage': {'prompt_tokens': 123, 'completion_tokens': 4}}).encode()
        # A truncated HTTP response must fail even if it delivered text.
        self.respond(body, truncated=len(requests) == 4)

    def respond(self, body, truncated=False, stream=False):
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream' if stream else 'application/json')
        self.send_header('Content-Length', str(len(body) + int(truncated)))
        self.end_headers()
        self.wfile.write(body)


DRIVER = """
;(async () => {
  const wait = async (ready, label) => {
    const until = Date.now() + 8000;
    while (!ready()) {
      if (Date.now() > until) throw Error(label);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  };
  try {
    await wait(() => chat(), "no project");
    send("saveBinding", {id:"fixture", label:"Fixture", base_url:"http://127.0.0.1:PORT/v1",
      protocol:"openai", model:"fixture", agentic:true, context_limit:128000});
    await wait(() => model.bindings.some(b => b.id === "fixture"), "binding missing");
    act("provider", {data:"api:fixture"});
    await wait(() => chat().provider === "api:fixture", "provider unchanged");
    for (let n = 1; n <= 4; n++) {
      setInput(n === 1 ? "Mach mir ein interaktives Mockup mit einem Zähler." : "Fixture turn " + n);
      submit();
      await wait(() => chat().timeline.length >= n && !busy(chat()), "turn " + n);
      if (n === 1) {
        const card = document.querySelector("#log .agent .artifact");
        if (!card || card.querySelector("iframe")) throw Error("Expected an idle mockup card");
        card.querySelector('.artifact-bar [data-mode="preview"]').click();
        await wait(() => card.querySelector("iframe"), "mockup did not open");
        const log = $("log").getBoundingClientRect();
        const bounds = card.querySelector("iframe").getBoundingClientRect();
        if (!bounds.width || bounds.left < log.left - 1 || bounds.right > log.right + 1 ||
            bounds.bottom <= log.top || bounds.top >= log.bottom || $("side").querySelector(".artifact"))
          throw Error("Preview outside the visible conversation");
        card.querySelector('.artifact-bar [data-mode="raw"]').click();
        if (!card.querySelector("pre") || card.querySelector("iframe")) throw Error("Code toggle failed");
        const [, demo, image, sound] = document.querySelectorAll("#chat #log .agent .artifact");
        let clicked = false;
        function onDemo(event) {
          if (event.source === demo.querySelector("iframe")?.contentWindow && event.data === "clicked") clicked = true;
        }
        addEventListener("message", onDemo);
        for (const example of [demo, image, sound])
          (example.querySelector('.artifact-bar [data-mode="preview"]') || example.querySelector(".artifact-bar button")).click();
        await wait(() => clicked && image.querySelector("img")?.naturalWidth && sound.querySelector("audio")?.duration === 1,
          "Inline demo, image or audio failed");
        removeEventListener("message", onDemo);
      }
    }
    const limit = chat().stats.context_limit;
    send("saveBinding", {id:"second", label:"Second", base_url:"http://127.0.0.1:PORT",
      protocol:"anthropic", model:"fixture"});
    await wait(() => model.bindings.some(b => b.id === "second"), "second binding missing");
    act("provider", {data:"api:second"});
    await wait(() => chat().provider === "api:second", "second provider unchanged");
    for (let n = 5; n <= 6; n++) {
      setInput("Fixture turn " + n);
      submit();
      await wait(() => chat().timeline.length >= n && !busy(chat()), "turn " + n);
    }
    send("testResult", {data: JSON.stringify({limit, outcomes:chat().timeline.map(row => row.outcome)})});
  } catch (e) { send("testResult", {data:String(e)}); }
  send("quit");
})();
"""


def main(app):
    with tempfile.TemporaryDirectory() as tmp, HTTPServer(('127.0.0.1', 0), Provider) as server:
        server.requests = []
        threading.Thread(target=server.serve_forever, daemon=True).start()
        root = Path(tmp)
        project = root / 'fixture project'
        project.mkdir()
        (project / "demo.html").write_text("""<button onclick="parent.postMessage('clicked','*')">Run</button>
<script>
try { parent.document.body; } catch {
  if (origin === "null") document.querySelector("button").click();
}
</script>""")
        (project / "test.png").write_bytes(base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="))
        with wave.open(str(project / "test.wav"), "wb") as w:
            w.setparams((1, 2, 8000, 0, "NONE", ""))
            w.writeframes(bytes(16000))
        view = root / 'view2'
        shutil.copytree(app / 'Contents/Resources/view2', view)
        with (view / 'tools.js').open('a') as js:
            js.write(DRIVER.replace('PORT', str(server.server_port)))
        env = dict(HOME=tmp, PATH='/usr/bin:/bin', SHELL='/bin/sh', TMPDIR=os.getenv('TMPDIR', '/tmp'),
                   BLOOD_WORKSPACE_STATE=str(root / 'state'), BLOOD_WORKSPACE_SMOKE='1')
        try:
            result = subprocess.run([app / 'Contents/MacOS/Vell', view, project], env=env,
                                    timeout=85, stdout=subprocess.PIPE, text=True, check=True)
        finally:
            server.shutdown()
        print(result.stdout.strip())
        assert len(server.requests) == 6, len(server.requests)
        prompts = [request['messages'][-1]['content'] for request in server.requests[:4]]
        print('New user message bytes:', [len(p.encode()) for p in prompts])
        assert any(m['content'] == 'Streamed answer' for m in server.requests[2]['messages'])
        skill = (app / 'Contents/Resources/.agents/skills/vell-artifacts/SKILL.md').read_text()
        assert skill in prompts[0] and skill not in prompts[1]
        assert '[learn:' in prompts[0]
        assert prompts[1:3] == ['Fixture turn 2', 'Fixture turn 3']
        assert prompts[3].endswith('Fixture turn 3\n\nFixture turn 4'), 'the unanswered question joins the next one'
        assert '[learn:' not in prompts[3] and '(oldest first)' not in prompts[3], 'the history already holds the lead'
        report = json.loads(result.stdout)
        assert report["limit"] == 128000
        assert report["outcomes"] == ['finished', 'finished', 'failed', 'failed', 'failed', 'finished']
        print('AGENT_CHAT_OK')


if __name__ == '__main__':
    main(Path(sys.argv[1]))
