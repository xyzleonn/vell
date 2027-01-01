#!/usr/bin/env python3
"""Exercise plan transitions and concurrent Swarm chats using isolated CLI and loopback fixtures."""
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading


def cli(provider):
    def send(**event):
        print(json.dumps(event), flush=True)

    def reply(**data):
        send(jsonrpc="2.0", id=req["id"], result=data)

    def log(*parts):
        with (Path.home() / "calls").open("a") as out:
            print(provider, *parts, file=out)

    mode = ""
    if provider == "claude":
        if "--permission-mode" not in sys.argv:
            return
        mode = sys.argv[sys.argv.index("--permission-mode") + 1]
    if provider == "agy" and "acp" not in sys.argv:
        return
    for line in sys.stdin:
        req = json.loads(line)
        method = req.get("method")
        params = req.get("params", {})
        if method == "initialize":
            reply(protocolVersion=1, agentCapabilities={"loadSession": True})
        elif method in ("thread/start", "thread/resume"):
            mode = params["sandbox"]
            log(mode, params["approvalPolicy"])
            reply(thread={"id": "test-thread"})
        elif method == "turn/start":
            text = params["input"][-1]["text"]
            reply(turn={"id": "test-turn"})
            if text.endswith("hold fixture"):
                send(method="turn/started", params={"turn": {"id": "test-turn"}})
                send(method="item/started", params={"item": {"type": "subAgent", "id": "same", "agent": "Reader"}})
                continue
            assert ("Plan mode: investigate" in text) == (mode == "read-only")
            send(method="item/agentMessage/delta", params={"delta": "Plan fixture ready."})
            send(method="turn/completed", params={"turn": {"status": "completed"}})
        elif method in ("session/new", "session/load"):
            reply(sessionId="test-session")
        elif method == "session/set_mode":
            mode = params["modeId"]
            log(mode, "--sandbox" in sys.argv)
            reply()
        elif method == "session/prompt":
            assert ("Plan mode: investigate" in params["prompt"][0]["text"]) == (mode == "plan")
            pending = req
            send(jsonrpc="2.0", id=201, method="session/request_permission", params={
                "toolCall": {"title": "Fixture access"}, "options": [
                    {"name": "Allow once", "optionId": "allow", "kind": "allow_once"}]})
        elif req.get("id") == 201:
            log(req["result"]["outcome"]["outcome"])
            send(method="session/update", params={"update": {"sessionUpdate": "agent_message_chunk",
                 "content": {"type": "text", "text": "Plan fixture ready."}}})
            send(jsonrpc="2.0", id=pending["id"], result={"stopReason": "end_turn"})
        elif req.get("type") == "control_request":
            send(type="control_response", response={"subtype": "success", "request_id": req["request_id"], "response": {}})
        elif req.get("type") == "user":
            log(mode)
            send(type="system", subtype="init", session_id="test-claude", model="fixture")
            send(type="control_request", request_id="fixture", request={"subtype": "can_use_tool",
                 "tool_name": "Bash", "input": {"command": "echo fixture"}})
        elif req.get("type") == "control_response":
            response = req["response"]
            log(response["request_id"], response["response"]["behavior"])
            if mode == "plan" and response["request_id"] == "fixture":
                send(type="control_request", request_id="exit", request={"subtype": "can_use_tool",
                     "tool_name": "ExitPlanMode", "input": {"plan": "1. Verify."}})
                continue
            if mode == "plan":
                send(type="assistant", message={"content": [
                    {"type": "tool_use", "name": "Agent", "id": i, "input": {"subagent_type": "Reviewer", "prompt": "Check"}}
                    for i in ("left", "right")]})
                send(type="user", message={"content": [
                    {"type": "tool_result", "tool_use_id": i, "content": "<img> " + i}
                    for i in ("right", "left")]})
            send(type="result", is_error=False, result="Plan fixture ready.", session_id="test-claude")
        elif method == "model/list":
            reply(data=[])
        elif method and "id" in req:
            reply()


DRIVER = """
;(async () => {
  const wait = async (test, label) => {
    const end = Date.now() + 8000;
    while (!test()) {
      if (Date.now() > end) throw Error(label);
      await new Promise(resolve => setTimeout(resolve, 40));
    }
  };
  const provider = async name => {
    act("provider", {data:name});
    await wait(() => chat().provider === name, "select " + name);
  };
  const plan = async () => {
    act("planMode", {data:"1"});
    await wait(() => chat().plan_mode, "plan on");
  };
  const askFixture = text => { setInput(text); submit(); };
  const done = async () => {
    await wait(() => !busy(chat()) && chat().timeline.length > turns, "finish");
    if (chat().phase !== "finished") throw Error("failed turn");
    turns = chat().timeline.length;
  };
  const answer = async label => {
    const button = () => [...$("approval").querySelectorAll("button")].find(b => !b.disabled && b.textContent === label);
    await wait(() => button(), label);
    button().click();
  };
  const prepare = async () => {
    const button = () => [...document.querySelectorAll("#busy button")].find(b => b.textContent === "Prepare implementation");
    await wait(() => button(), "prepare");
    button().click();
    await wait(() => !chat().plan_mode && $("input").value.includes("Implement"), "draft");
    if (busy(chat()) || chat().timeline.length !== turns) throw Error("auto-submit");
    submit();
  };
  let turns = 0;
  try {
    await wait(() => chat(), "chat");
    act("accessMode", {mode:"ask-all"});
    await provider("codex");
    await plan();
    askFixture("Plan the fixture");
    await done();
    act("accessMode", {mode:"ask-vulnerable"});
    await wait(() => chat().access_mode === "ask-vulnerable", "access");
    await prepare();
    await done();
    act("accessMode", {mode:"ask-all"});
    await provider("antigravity");
    await plan();
    askFixture("Plan the fixture");
    await answer("Cancel");
    await done();
    await prepare();
    await answer("Allow once");
    await done();
    await provider("claude");
    askFixture("Before planning");
    await answer("Allow for session");
    await done();
    for (const decision of ["Keep planning", "Start building"]) {
      await plan();
      askFixture("Plan the fixture");
      await answer("Deny");
      await wait(() => approval?.title.includes("Plan ready"), "approval");
      act("planMode", {data:"0"});
      await answer(decision);
      await done();
      if (chat().plan_mode !== (decision === "Keep planning")) throw Error("wrong plan state");
    }
    $("delegates").open = true;
    $("delegates").querySelector("button").click();
    const card = $("swarm").querySelector("details[open]");
    if (card?.dataset.delegate !== "left" || card.querySelector("pre").textContent !== "<img> left" ||
        card.querySelector("img") || document.activeElement !== card.firstChild) throw Error("delegate result");
    showPanel(null);
    send("saveBinding", {id:"fixture", label:"Fixture", base_url:"http://127.0.0.1:PORT/v1",
      protocol:"openai", model:"fixture", agentic:true, context_limit:64000});
    await wait(() => model.bindings.some(b => b.id === "fixture"), "binding");
    await provider("api:fixture");
    await plan();
    askFixture("blocked fixture");
    await done();
    await prepare();
    await done();
    const home = model.selected;
    for (const role of ["Scout", "Checker"])
      act("swarmLaunch", {chats:true, provider:"codex", role, prompt:"hold fixture"});
    const chats = () => swarmChatsFor(chat());
    await wait(() => chats().length === 2 && chats().every(p => p.running && p.subagents.length), "parallel launch");
    const [first, second] = chats().map(idOf);
    select(second);
    await wait(() => model.selected === second, "switch");
    showPanel("swarm");
    const stop = key => [...$("swarm").querySelectorAll("button")].find(b => b.dataset.swarm === "side " + key).click();
    stop(first);
    await wait(() => chats().some(p => idOf(p) === first && p.phase === "cancelled"), "background stop");
    if (!chat().running || chat().subagents[0].status !== "running") throw Error("wrong agent stopped");
    select(home);
    await wait(() => model.selected === home, "return");
    showPanel("swarm");
    stop(second);
    await wait(() => chats().every(p => p.phase === "cancelled" && p.subagents[0].status === "stopped"), "second stop");
    send("testResult", {data:"PLANNING_OK"});
  } catch (e) {
    send("testResult", {data:[String(e), turns, chat()?.provider, chat()?.phase, approval?.title].join(" ")});
  }
  send("quit");
})();
"""


def main(app):
    from test_agent_recovery import FIRST, Provider, call
    FIRST["blocked fixture"] = call("write_file", path="keep.txt", content="changed")
    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), Provider) as server:
        server.requests = []
        threading.Thread(target=server.serve_forever, daemon=True).start()
        root = Path(tmp)
        project = root / "project"
        project.mkdir()
        (project / "keep.txt").write_text("unchanged")
        view = root / "view2"
        shutil.copytree(app / "Contents/Resources/view2", view)
        with (view / "tools.js").open("a") as js:
            js.write(DRIVER.replace("PORT", str(server.server_port)))
        for name in ("codex", "claude", "agy"):
            shutil.copyfile(__file__, root / name)
            (root / name).chmod(0o755)
        env = dict(HOME=tmp, CFFIXED_USER_HOME=tmp, PATH=tmp + ":/usr/bin:/bin", SHELL="/bin/sh",
                   BLOOD_WORKSPACE_STATE=str(root / "state"), BLOOD_WORKSPACE_SMOKE="1",
                   TMPDIR=os.getenv("TMPDIR", "/tmp"))
        result = subprocess.run([app / "Contents/MacOS/Vell", view, project], env=env,
                                timeout=55, stdout=subprocess.PIPE, text=True, check=True)
        calls = (root / "calls").read_text().splitlines() if (root / "calls").exists() else []
        print(result.stdout.strip(), calls)
        assert "PLANNING_OK" in result.stdout
        assert calls[:6] == ["codex read-only never", "codex workspace-write on-request", "agy plan True",
                             "agy cancelled", "agy default True", "agy selected"]
        assert calls[6:14] == ["claude manual", "claude fixture allow", "claude plan", "claude fixture deny",
                               "claude exit deny", "claude plan", "claude fixture deny", "claude exit allow"]
        assert (project / "keep.txt").read_text() == "unchanged"
        assert len(server.requests) == 3
        assert "Plan mode" in server.requests[1]["messages"][-1]["content"]
        assert "write_file" in [tool["function"]["name"] for tool in server.requests[2]["tools"]]


if __name__ == "__main__":
    name = Path(sys.argv[0]).name
    if name in ("codex", "agy", "claude"):
        cli(name)
    else:
        main(Path(sys.argv[1]).resolve())
