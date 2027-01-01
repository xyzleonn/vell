#!/usr/bin/env python3
"""Local protocol fixture, invoked through a symlink named after each provider."""
import json
import subprocess
from pathlib import Path
import sys
import time


def send(**event):
    print(json.dumps(event), flush=True)


def result(request, **data):
    send(jsonrpc="2.0", id=request["id"], result=data)


def update():
    folder = Path.cwd()
    (folder / "main.txt").write_text("Drafts now stay open after a save fails.\n")
    (folder / "added.txt").write_text("New file.\n")
    (folder / "removed.txt").unlink(missing_ok=True)


def browse():
    """Drives the app's browser through the tool server the app registered, the way Codex would."""
    setting = next(a for a in sys.argv if a.startswith("mcp_servers.vein_browser.args="))
    server = json.loads(setting.split("=", 1)[1])
    calls = [{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}},
             {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "open", "arguments": {"url": "http://127.0.0.2:8479/next.html"}}},
             {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "type", "arguments": {"ref": 0, "text": "typed by the agent"}}},
             {"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "click", "arguments": {"ref": 1}}}]
    for tool in ("screenshot", "console"):
        calls.append({"jsonrpc": "2.0", "id": len(calls)+1, "method": "tools/call", "params": {"name": tool}})
    done = subprocess.run([sys.executable, *server], input="".join(json.dumps(c) + "\n" for c in calls), capture_output=True, text=True, timeout=30)
    click, image, logs = [json.loads(line)["result"]["content"][0] for line in done.stdout.splitlines()[-3:]]
    if image["type"] != "image" or not image["data"].startswith("iVBOR"):
        return "Bad screenshot"
    if "fixture error" not in logs["text"]:
        return "Missing console output"
    return click["text"]


def codex():
    queue = []
    last_model = "fixture-codex-fast"
    last_effort = ""
    for line in sys.stdin:
        request = json.loads(line)
        method = request.get("method")
        if method == "initialize":
            result(request, userAgent="fixture")
        elif method == "account/rateLimits/read":
            # Where a test asks for it, every reading finds one percent more used, so a new one shows.
            count, used = Path.home() / "codex_readings", 0
            if count.exists():
                used = int(count.read_text())
                count.write_text(str(used + 1))
            result(request, rateLimits={
                "limitId": "codex", "planType": "plus",
                "primary": {"usedPercent": used, "windowDurationMins": 300},
                "secondary": {"usedPercent": 96, "windowDurationMins": 10080, "resetsAt": 1},
            })
        elif method == "model/list":
            result(request, data=[
                {
                    "id": "fixture-codex-fast",
                    "model": "fixture-codex-fast",
                    "displayName": "Fixture Codex Fast",
                    "isDefault": True,
                    "hidden": False,
                    "supportedReasoningEfforts": [
                        {"reasoningEffort": "low", "description": "Fast"},
                        {"reasoningEffort": "medium", "description": "Balanced"}
                    ]
                },
                {
                    "id": "fixture-codex-deep",
                    "model": "fixture-codex-deep",
                    "displayName": "Fixture Codex Deep",
                    "isDefault": False,
                    "hidden": False,
                    "serviceTiers": [{"id": "priority", "name": "Fast"}],
                    "supportedReasoningEfforts": [
                        {"reasoningEffort": "medium", "description": "Balanced"},
                        {"reasoningEffort": "high", "description": "Deep"}
                    ]
                },
                {
                    "id": "fixture-hidden",
                    "model": "fixture-hidden",
                    "displayName": "Hidden",
                    "isDefault": False,
                    "hidden": True
                }
            ], nextCursor=None)
        elif method == "skills/list":
            result(request, data=[{"cwd": request["params"]["cwds"][0], "errors": [], "skills": [
                {"name": "app-6a5b:fixture:codex-skill", "description": "Only the agent knows this one", "path": "/fixture/SKILL.md", "scope": "user", "enabled": True}]}] if request["id"] == 3 else [])
            if request["id"] == 2:
                send(method="skills/changed", params={})
        elif method in ("thread/start", "thread/resume"):
            params = request.get("params") or {}
            if params.get("model"):
                last_model = params["model"]
            result(request, thread={"id": params.get("threadId", "thread-workspace")}, model=last_model)
        elif method == "thread/compact/start":
            result(request)
            send(method="turn/started", params={"turn": {"id": "compact-fixture"}})
            send(method="item/completed", params={"item": {"type": "contextCompaction"}})
            send(method="thread/tokenUsage/updated", params={"tokenUsage": {"modelContextWindow": 100000, "last": {"totalTokens": 2000}}})
            send(method="turn/completed", params={"turn": {"id": "compact-fixture", "status": "completed"}})
        elif method == "turn/start":
            params = request.get("params") or {}
            if params.get("model"):
                last_model = params["model"]
            last_effort = params.get("effort", "")
            tier = params.get("serviceTier", "")
            for item in params.get("input", []):
                text = item.get("text", "")
                if "Fix @main.txt" in text and "Keep drafts open, and check" in text:
                    assert "fixture attachment contents" in text, "Codex did not receive the attachment"
            result(request, turn={"id": "turn-workspace"})
            if any(item.get("text", "").endswith("use the browser") for item in params.get("input", [])):
                seen = browse()
                send(method="thread/tokenUsage/updated", params={"tokenUsage": {"modelContextWindow": 100000, "last": {"totalTokens": 90000}}})
                send(method="item/agentMessage/delta", params={"delta": "AGENT SAW " + ("next page" if "next page" in seen and "\ntyped by the agent" in seen else seen)})
                send(method="turn/completed", params={"turn": {"status": "completed"}})
                continue
            if any(item.get("text", "").endswith(("isolated alpha", "isolated beta", "resume fixture")) for item in params.get("input", [])):
                prompt = params["input"][-1]["text"]
                assert "fixture memory" in prompt
                if not prompt.endswith("resume fixture"):
                    assert "-wt-vein-" in Path.cwd().name
                    (Path.cwd() / "task.txt").write_text(prompt.split()[-1])
                    if prompt.endswith("isolated alpha"):
                        subprocess.run(["git", "add", "task.txt"], check=True)
                        subprocess.run(["git", "commit", "-qm", "Complete alpha"], check=True)
                send(method="item/agentMessage/delta", params={"delta": "Workflow verified."})
                send(method="turn/completed", params={"turn": {"status": "completed"}})
                continue
            if any(item.get("text", "").endswith("Vell harness fixture") for item in params.get("input", [])):
                command = dict(type="commandExecution", id="cmd1", command="check fixture")
                send(method="turn/started", params={"turn": {"id": "turn-workspace"}})
                send(method="item/started", params={"item": command})
                time.sleep(.5)
                send(method="item/commandExecution/outputDelta",
                     params=dict(itemId="cmd1", turnId="turn-workspace", delta="live fixture"))
                time.sleep(1)
                update()
                command.update(exitCode=2, aggregatedOutput="fixture error")
                send(method="item/completed", params={"item": command})
                send(method="item/agentMessage/delta", params={"delta": "Review the result."})
                send(method="turn/completed", params={"turn": {"status": "completed", "id": "turn-workspace"}})
                continue
            queue = [101, 102]
            for identifier in queue:
                send(jsonrpc="2.0", id=identifier, method="item/commandExecution/requestApproval",
                     params={"command": f"Fixture command {identifier}"})
        elif method == "turn/interrupt":
            result(request)
            send(method="turn/completed", params={"turn": {"status": "interrupted"}})
        elif request.get("id") in queue:
            queue.remove(request["id"])
            if not queue:
                update()
                tag = f" [{last_model}{('/' + last_effort) if last_effort else ''}{(' ' + tier) if tier else ''}]"
                send(method="item/agentMessage/delta", params={"delta": "Codex completed." + tag})
                send(method="turn/completed", params={"turn": {"status": "completed"}})


def claude():
    waiting = False
    active_model = "sonnet"
    for i, arg in enumerate(sys.argv[1:]):
        if arg == "--model" and i + 2 < len(sys.argv):
            active_model = sys.argv[i + 2]
    for line in sys.stdin:
        request = json.loads(line)
        if request.get("type") == "control_request":
            req = request.get("request") or {}
            if req.get("subtype") == "set_model" and req.get("model"):
                active_model = req["model"]
            send(type="control_response", response={
                "subtype": "success",
                "request_id": request.get("request_id", ""),
                "response": {"model": active_model, "commands": [{"name": "fixture:claude-skill", "description": "Claude knows this one", "source": "plugin"}] if req.get("subtype") == "initialize" else []}
            })
        elif request.get("type") == "user":
            send(type="system", subtype="init", session_id="claude-workspace", model=active_model)
            send(type="control_request", request_id="allow-cl", request={
                "subtype": "can_use_tool", "tool_name": "Bash", "input": {"command": "echo fixture"}
            })
            waiting = True
        elif request.get("type") == "control_response" and waiting:
            update()
            send(type="stream_event", event={"type": "content_block_delta", "delta": {"text": f"Claude completed. [{active_model}]"}})
            send(type="result", is_error=False, result=f"Claude completed. [{active_model}]", session_id="claude-workspace",
                 usage={"input_tokens": 10, "output_tokens": 25, "cache_read_input_tokens": 90})
            waiting = False


def antigravity():
    pending = None
    active_model = "fixture-agy-default"
    active_effort = "medium"
    for line in sys.stdin:
        request = json.loads(line)
        method = request.get("method")
        if method == "initialize":
            result(request, protocolVersion=1, agentCapabilities={"loadSession": True})
        elif method in ("session/new", "session/load"):
            result(request, sessionId="agy-workspace", configOptions=[
                {
                    "id": "model",
                    "category": "model",
                    "name": "Model",
                    "type": "select",
                    "currentValue": active_model,
                    "options": [
                        {"value": "fixture-agy-default", "name": "Fixture Agy Default"},
                        {"value": "fixture-agy-pro", "name": "Fixture Agy Pro"}
                    ]
                },
                {
                    "id": "thought_level",
                    "category": "thought_level",
                    "name": "Thinking",
                    "type": "select",
                    "currentValue": active_effort,
                    "options": [
                        {"value": "low", "name": "Low"},
                        {"value": "medium", "name": "Medium"},
                        {"value": "high", "name": "High"}
                    ]
                }
            ])
        elif method == "session/set_config_option":
            params = request.get("params") or {}
            if params.get("configId") == "model":
                active_model = params.get("value", active_model)
            elif params.get("configId") == "thought_level":
                active_effort = params.get("value", active_effort)
            result(request, configOptions=[])
        elif method == "session/prompt":
            pending = request
            if request["params"]["prompt"][0]["text"] != "Wait for cancellation.":
                send(jsonrpc="2.0", id=201, method="session/request_permission", params={
                    "toolCall": {"title": "Antigravity fixture permission"},
                    "options": [{"name": "Allow once", "optionId": "allow", "kind": "allow_once"}]
                })
        elif method == "session/cancel" and pending:
            result(pending, stopReason="cancelled")
            pending = None
        elif request.get("id") == 201 and pending:
            update()
            send(method="session/update", params={"update": {
                "sessionUpdate": "agent_message_chunk",
                "content": {"type": "text", "text": f"Antigravity completed. [{active_model}/{active_effort}]"}
            }})
            result(pending, stopReason="end_turn")
            pending = None


if "exec" in sys.argv[1:] and "-o" in sys.argv:
    sys.stdin.read()
    Path(sys.argv[sys.argv.index("-o") + 1]).write_text("- First step\n- Second step\n")
elif "exec" in sys.argv[1:]:
    sys.stdin.read()
    send(type="item.completed", item={"type": "agent_message", "text": "If saving fails, the draft stays open."})
elif Path(sys.argv[0]).name == "agy" and len(sys.argv) > 1 and sys.argv[1] == "models":
    print("Available models:")
    print("* fixture-agy-default  Default fixture model (default)")
    print("  fixture-agy-pro      Pro fixture model")
elif Path(sys.argv[0]).name == "agy" and sys.argv[1:] == ["usage", "--json"]:
    send(status="SUCCESS", command={"name": "usage", "data": {"groups": [{
        "name": "Fixture Gemini", "buckets": [{"name": "Remaining", "window": "5h", "remaining_fraction": 0.8}]
    }]}})
elif Path(sys.argv[0]).name == "codex":
    codex()
elif Path(sys.argv[0]).name == "claude":
    claude()
else:
    antigravity()
