"""Measure local tool loops in an isolated Vell.app. Use --baseline on the old build."""
import json
from pathlib import Path
import sys
import time

import test_agent_recovery as recovery

missing = "missing.txt"
ok = "keep.txt"
# Each tuple is one model step. Multiple entries are a parallel tool batch.
CASES = {
    "same": [(missing,)] * 5,
    "changed": [(missing,), ("second.txt",), ("third.txt",), (ok,)],
    "progress": [(missing,)] * 2 + [(ok,)] + [(missing,)] * 2,
    "poll": [(ok,)] * 5,
    "parallel": [(missing, missing, missing, ok)],
    "limit": [(f"missing{i}.txt",) for i in range(5)],
}


class LoopProvider(recovery.Provider):
    def do_POST(self):
        req = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        self.server.requests.append(req)
        msgs = req['messages']
        case = [m['content'] for m in msgs if m['role'] == 'user'][-1].splitlines()[-1]
        step = len(self.server.requests) - 1
        chunks = recovery.text("Done")
        if step < len(CASES.get(case, [])):
            calls = []
            for index, path in enumerate(CASES[case][step]):
                call = recovery.call("read_file", path=path)[0]['choices'][0]['delta']['tool_calls'][0]
                call.update(index=index, id=f"step_{step}_{index}")
                calls.append(call)
            chunks = [{'choices': [{'delta': {'tool_calls': calls}, 'finish_reason': 'tool_calls'}]}]
        self.respond('data: ' + json.dumps(chunks[0]) + '\n\ndata: [DONE]\n\n', 'text/event-stream')


def main(app, baseline):
    recovery.Provider = LoopProvider
    for case, steps in CASES.items():
        started = time.monotonic()
        report, requests, kept = recovery.run(app, case)
        elapsed = time.monotonic() - started
        tools = [m for m in requests[-1]['messages'] if m['role'] == 'tool']
        errors = sum(m['content'].startswith('Error:') for m in tools)
        print(f'{case} calls={len(tools)} errors={errors} seconds={elapsed:.2f} {report["outcomes"]}', flush=True)
        assert 'error' not in report and kept == 'PRECIOUS\n', report
        stop = case in ('same', 'limit')
        assert report['outcomes'] == ['failed' if stop else 'finished', 'finished'], report
        expected = (3 if case == 'same' and not baseline else 4) if stop else sum(map(len, steps))
        assert len(tools) == expected, report
        assert errors == (expected if stop else sum(path != ok for step in steps for path in step)), report
        assert ('identical' in report['status']) == (case == 'same' and not baseline), report
    print('TOOL_LOOPS_OK')


if __name__ == '__main__':
    main(Path(sys.argv[1]), '--baseline' in sys.argv)
