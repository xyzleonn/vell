"use strict";
/* WebSocket transport for the Vell remote PWA and browser client. */
(() => {
  const MAX_BYTES = 4 * 1024 * 1024;
  const RECONNECT_MS = 2000;
  const queue = [];
  let socket = null;
  let connectedBefore = false;
  let activeChat = "";
  let status = "connecting";
  let reconnectTimer = 0;

  const setStatus = next => {
    if (status === next) return;
    status = next;
    window.onBridgeStatus?.(next);
  };

  const tell = data => window.receive?.({ kind: "notice", data });

  function post(message) {
    if (!message || typeof message !== "object") return;
    if (message.op === "copy") {
      navigator.clipboard?.writeText(String(message.data ?? "")).catch(() => {});
      return;
    }
    const payload = activeChat && !("chat" in message) ? { chat: activeChat, ...message } : message;
    const text = JSON.stringify(payload);
    if (new TextEncoder().encode(text).length >= MAX_BYTES) {
      tell("That is too large to send from here (over 4 MB).");
      return;
    }
    if (socket && socket.readyState === WebSocket.OPEN) socket.send(text);
    else queue.push(text);
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    setStatus("reconnecting");
    reconnectTimer = setTimeout(async () => {
      reconnectTimer = 0;
      try {
        const probe = await fetch("/transport.js", { redirect: "manual", cache: "no-store" });
        if (probe.type === "opaqueredirect" || probe.status === 401 || probe.status === 303) {
          location.replace("/login");
          return;
        }
      } catch {
        /* Offline or host asleep: keep retrying. */
      }
      connect();
    }, RECONNECT_MS);
  }

  function connect() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = 0;
    }
    setStatus(connectedBefore ? "reconnecting" : "connecting");
    const proto = location.protocol === "http:" ? "ws://" : "wss://";
    const current = new WebSocket(proto + location.host + "/bridge");
    socket = current;

    current.onopen = () => {
      if (socket !== current) return;
      setStatus("open");
      if (connectedBefore) current.send('{"op":"ready","fills_gaps":true}');
      connectedBefore = true;
      for (const text of queue.splice(0)) current.send(text);
    };

    current.onmessage = event => {
      if (socket !== current) return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.kind === "state") {
        try {
          const parsed = JSON.parse(message.data);
          if (typeof parsed.selected === "string") activeChat = parsed.selected;
        } catch {}
      }
      window.receive?.(message);
    };

    current.onclose = () => {
      if (socket !== current) return;
      if (connectedBefore) tell("Reconnecting…");
      scheduleReconnect();
    };
  }

  function reconnect() {
    if (socket && socket.readyState === WebSocket.OPEN) socket.close();
    else connect();
  }

  /* A phone that slept or returned from iOS bfcache may hold a dead socket. */
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && socket && socket.readyState === WebSocket.OPEN) {
      socket.close();
    }
  });
  window.addEventListener?.("pageshow", event => {
    if (event.persisted) reconnect();
  });

  window.vellBridge = {
    send: post,
    getStatus: () => status,
    reconnect,
  };
  connect();
})();
