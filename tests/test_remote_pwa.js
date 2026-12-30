// Tests for remote/transport.js (Vell Remote PWA transport). Run: node tests/test_remote_pwa.js
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../remote/transport.js"), "utf8");

function load({ signedOut = false, local = false } = {}) {
  const sockets = [], timers = [], got = [], statuses = [], copied = [], moved = [], docListeners = {}, winListeners = {};
  class Socket {
    static OPEN = 1;
    constructor(url) { this.url = url; this.sent = []; this.readyState = 0; sockets.push(this); }
    send(text) { this.sent.push(text); }
    open() { this.readyState = 1; this.onopen(); }
    drop() { this.readyState = 3; this.onclose(); }
    close() { this.drop(); }
  }
  const window = {
    receive: message => got.push(message),
    onBridgeStatus: status => statuses.push(status),
    addEventListener: (name, fn) => { winListeners[name] = fn; },
  };
  const context = {
    window,
    WebSocket: Socket,
    TextEncoder,
    JSON,
    location: { protocol: local ? "http:" : "https:", host: "vell.tail.ts.net", replace: to => moved.push(to) },
    document: {
      visibilityState: "visible",
      addEventListener: (name, fn) => { docListeners[name] = fn; },
    },
    navigator: { clipboard: { writeText: async text => copied.push(text) } },
    setTimeout: (run, ms) => { const id = timers.length + 1; timers.push({ id, run, ms, cleared: false }); return id; },
    clearTimeout: id => { const t = timers.find(item => item.id === id); if (t) t.cleared = true; },
    fetch: async () => ({ type: signedOut ? "opaqueredirect" : "basic", status: signedOut ? 0 : 200 }),
  };
  vm.runInNewContext(source, context);
  return {
    send: msg => window.vellBridge.send(msg),
    status: () => window.vellBridge.getStatus(),
    reconnect: () => window.vellBridge.reconnect(),
    sockets, timers, got, statuses, copied, moved, docListeners, winListeners,
  };
}

const tests = {
  "connects over wss and queues messages until open"() {
    const p = load();
    assert.equal(p.status(), "connecting");
    assert.equal(p.sockets[0].url, "wss://vell.tail.ts.net/bridge");
    p.send({ op: "ready" });
    assert.deepEqual(p.sockets[0].sent, []);
    p.sockets[0].open();
    assert.equal(p.status(), "open");
    assert.deepEqual(p.sockets[0].sent, ['{"op":"ready"}']);
  },
  "uses ws over plain http"() {
    assert.equal(load({ local: true }).sockets[0].url, "ws://vell.tail.ts.net/bridge");
  },
  "attaches active chat from state unless caller specifies one"() {
    const p = load();
    p.sockets[0].open();
    p.sockets[0].onmessage({ data: JSON.stringify({ kind: "state", data: JSON.stringify({ selected: "/repo#1" }) }) });
    p.send({ op: "prompt", data: "hello" });
    p.send({ op: "approvalDecision", chat: "/repo#2", id: "a1", data: "allow" });
    assert.equal(JSON.parse(p.sockets[0].sent[0]).chat, "/repo#1");
    assert.equal(JSON.parse(p.sockets[0].sent[1]).chat, "/repo#2");
  },
  "rejects payloads over 4 MiB with a notice"() {
    const p = load();
    p.sockets[0].open();
    p.send({ op: "prompt", data: "ä".repeat(2.1 * 1024 * 1024) });
    assert.deepEqual(p.sockets[0].sent, []);
    assert.match(p.got.at(-1).data, /too large/);
  },
  "copy uses local clipboard without sending over websocket"() {
    const p = load();
    p.sockets[0].open();
    p.send({ op: "copy", data: "snippet" });
    assert.deepEqual(p.copied, ["snippet"]);
    assert.deepEqual(p.sockets[0].sent, []);
  },
  async "reconnect sends fills_gaps ready and flushes queued prompts"() {
    const p = load();
    p.sockets[0].open();
    p.sockets[0].drop();
    assert.equal(p.status(), "reconnecting");
    p.send({ op: "prompt", data: "queued" });
    p.timers[0].run();
    await new Promise(resolve => setImmediate(resolve));
    p.sockets[1].open();
    assert.equal(p.status(), "open");
    assert.deepEqual(p.sockets[1].sent.map(s => JSON.parse(s).op), ["ready", "prompt"]);
    assert.equal(JSON.parse(p.sockets[1].sent[0]).fills_gaps, true);
  },
  async "expired session redirects to /login on reconnect"() {
    const p = load({ signedOut: true });
    p.sockets[0].open();
    p.sockets[0].drop();
    p.timers[0].run();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(p.moved, ["/login"]);
  },
  "visibilitychange and pageshow persisted recycle open socket"() {
    const p = load();
    p.sockets[0].open();
    p.docListeners.visibilitychange();
    assert.equal(p.status(), "reconnecting");
    p.winListeners.pageshow({ persisted: true });
    assert.equal(p.sockets.length, 2);
  },
};

(async () => {
  let passed = 0;
  for (const [name, fn] of Object.entries(tests)) {
    await fn();
    passed++;
  }
  console.log(`remote/transport.js: ${passed}/${Object.keys(tests).length} passed`);
})().catch(err => {
  console.error(err);
  process.exit(1);
});
