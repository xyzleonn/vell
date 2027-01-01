"use strict";

// step is supplied by the engine. A tool output can look just like a command.
function activityIcon(message) {
  if (message.tool_failed) return "alert";
  const verb = message.step?.split(" ", 1)[0];
  return { Reading: "code", Editing: "edit", Searching: "search", Running: "terminal",
    Planning: "plan", Starting: "chat" }[verb] || (message.step ? "inspect" : "chat");
}
function activitySummary(items) {
  const counts = new Map();
  let errors = 0;
  for (const m of items) {
    if (m.tool_failed) errors++;
    if (!m.step) continue;
    const type = { Reading: "read", Editing: "edit", Searching: "search", Running: "command" }[m.step.split(" ", 1)[0]] || "step";
    counts.set(type, (counts.get(type) || 0) + 1);
  }
  const parts = [...counts].map(([type, n]) => n + " " + type + (n === 1 ? "" : type === "search" ? "es" : "s"));
  if (!parts.length) parts.push(items.some(m => m.role === "tool") ? "Tool output" : "Thinking");
  if (errors) parts.push(errors + (errors === 1 ? " error" : " errors"));
  return parts.join(" · ");
}
function drawActivities(box, items, inMain, active) {
  const list = box.lastChild;
  const last = items.at(-1);
  const title = (active && last.step && !last.result ? last.step + " · " : "") + activitySummary(items);
  if (box.firstChild.textContent !== title) box.firstChild.textContent = title;
  const firstError = items.findIndex(m => m.tool_failed);
  box.classList.toggle("has-error", firstError >= 0);
  // A failure can be buried under hundreds of successful calls.
  let jump = list.previousElementSibling.matches("button") ? list.previousElementSibling : null;
  if (firstError < 0) jump?.remove();
  else {
    if (!jump) {
      jump = el("button", { type: "button", className: "jump-error", textContent: "Show first error" });
      box.insertBefore(jump, list);
    }
    jump.onclick = () => {
      const row = list.children[firstError]?.firstChild;
      if (!row) return;
      row.open = true;
      row.parentNode.refresh();
      row.firstChild.focus({ preventScroll: true });
      row.scrollIntoView({ block: "nearest" });
      if (inMain) { stuck = nearEnd(); $("latest").hidden = stuck; }
    };
  }
  function fill() {
    if (!box.open) return;
    while (list.children.length > items.length) list.lastChild.remove();
    items.forEach((m, i) => {
      const name = (m.result?.tool_result?.startsWith("Exit ") && m.result.tool_result) || m.step || m.tool_result || (m.role === "thinking" ? "Thinking" : "Output");
      const label = m.tool_failed ? "Failed · " + name : name;
      let row = list.children[i];
      if (m.result && row?.commandKey === m.turn_id + ":" + m.command_id && row.labelKey !== label) {
        const heading = row.querySelector("summary");
        heading.firstChild.replaceWith(svg(activityIcon(m)));
        heading.querySelector("span").textContent = label;
        row.querySelector(".copy-activity").ariaLabel = "Copy " + label;
        row.classList.toggle("failed", Boolean(m.tool_failed));
        row.failed = m.tool_failed;
        row.labelKey = label;
      }
      if (!row || row.labelKey !== label || row.pathKey !== m.tool_path || row.failed !== m.tool_failed || row.command !== (m.step ? m.text : "")) {
        const heading = el("summary", {}, svg(activityIcon(m)), el("span", { textContent: label }));
        if (m.step === "Running a command") heading.append(el("code", { textContent: line(m.text).replace(/^(Bash|run_command): /, "") }));
        const pre = el("pre", { tabIndex: 0 });
        const copy = el("button", { type: "button", className: "copy-activity", textContent: "Copy",
          title: "Copy output", ariaLabel: "Copy " + label, onclick: () => copyContent(copy, pre.textContent) });
        const details = el("details", {}, heading, copy, pre);
        const next = el("div", { className: "activity-row" }, details);
        if (inMain && m.tool_path) next.append(el("button", { className: "link", textContent: "Open file",
          title: m.tool_path, onclick: () => openLinkedFile(m.tool_path, 0) }));
        next.classList.toggle("failed", Boolean(m.tool_failed));
        if (m.command_id) next.commandKey = m.turn_id + ":" + m.command_id;
        Object.assign(next, { labelKey: label, pathKey: m.tool_path, failed: m.tool_failed, command: m.step ? m.text : "" });
        if (row) row.replaceWith(next); else list.append(next);
        row = next;
      }
      const details = row.firstChild;
      const live = inMain && m.command_id && m.step && liveCommands.get(m.turn_id + ":" + m.command_id);
      if (row.source === m.text && row.result === m.result?.text && row.live === live && row.refresh) {
        if (details.open) row.refresh();
        return;
      }
      row.source = m.text;
      row.result = m.result?.text;
      row.output = row.result ? m.text + "\n" + row.result : m.text;
      row.live = live;
      const fillText = () => {
        if (!details.open || !box.open) return;
        const text = live?.text ? row.output + "\n" + live.text : row.output;
        const pre = details.lastChild;
        if (pre.textContent === text) return;
        // Reading geometry forces WebKit to lay out the entire log.
        const follow = live && pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 8;
        pre.textContent = text;
        if (follow) pre.scrollTop = pre.scrollHeight;
      };
      if (live) live.refresh = fillText;
      row.refresh = details.ontoggle = fillText;
      fillText();
    });
  }
  box.ontoggle = () => {
    fill();
    if (inMain && byHand()) { stuck = nearEnd(); $("latest").hidden = stuck; }
  };
  fill();
}

function commandSummary(review) {
  const results = review.command_results || [];
  if (!results.length) return "Command results";
  const parts = ["failed", "passed", "skipped", "unknown"].map(status => {
    const n = results.filter(r => r.status === status).length;
    return n ? n + " " + status : "";
  });
  const runners = results.filter(r => r.runner);
  if (runners.length) {
    const tp = runners.reduce((n, r) => n + (r.passed_tests || 0), 0);
    const tf = runners.reduce((n, r) => n + (r.failed_tests || 0), 0);
    const ts = runners.reduce((n, r) => n + (r.skipped_tests || 0), 0);
    const counts = [tp ? tp + " passed" : "", tf ? tf + " failed" : "", ts ? ts + " skipped" : ""].filter(Boolean);
    if (counts.length) parts.push("tests: " + counts.join(", "));
  }
  return "Commands · " + parts.filter(Boolean).join(" · ") + (results.length >= 100 ? " (first 100)" : "");
}

// Only show evidence from this turn. A command returning output doesn't prove a test passed.
function turnEvidence(review) {
  const body = el("div", { className: "turn-evidence" });
  if (review.files.length) {
    const files = review.diff?.length <= 12000 ? filesOf(review.diff) : [];
    const small = files.length && files.length <= 3 && files.reduce((n, file) => n + file.rows.length, 0) <= 24;
    const button = el("button", { onclick: () => showDiffScope("turn") },
      svg("changes"), review.files.length + (review.files.length === 1 ? " file changed" : " files changed"));
    body.append(button);
    if (files.length && !review.coverage?.startsWith("Partial")) {
      const additions = files.reduce((n, file) => n + file.add, 0);
      const deletions = files.reduce((n, file) => n + file.del, 0);
      if (additions || deletions) body.append(el("span", { className: "plus", textContent: " +" + additions }),
        el("span", { className: "minus", textContent: " −" + deletions }));
    }
    if (small) {
      const preview = el("details", {}, el("summary", { textContent: "Preview changes" }));
      for (const file of files) {
        const heading = el("button", { textContent: file.path, onclick: () => openLinkedFile(file.path, 0) });
        preview.append(heading, el("pre", { tabIndex: 0 }, ...file.rows.map(([kind, text]) =>
          el("span", { className: kind === "add" ? "plus" : kind === "del" ? "minus" : "", textContent: text + "\n" }))));
      }
      body.append(preview);
    }
    if (review.coverage) body.append(el("small", { textContent: review.coverage }));
  }
  if (review.checks?.trim()) body.append(el("details", {}, el("summary", { textContent: commandSummary(review) }),
    el("pre", { tabIndex: 0, textContent: review.checks.trim() })));
  return body;
}

function drawDelegates(item) {
  const box = $("delegates");
  const agents = (item.subagents || []).filter(a => a.turn_id && a.turn_id === item.turn_id);
  box.hidden = !agents.length;
  const key = JSON.stringify([idOf(item), item.turn_id, agents.map(a => [a.id, a.role, a.status])]);
  if (box.dataset.key === key) return;
  if (box.dataset.turn !== item.turn_id) box.open = false;
  box.dataset.turn = item.turn_id;
  box.dataset.key = key;
  const running = agents.filter(a => a.status === "running").length;
  const failed = agents.filter(a => a.status === "failed").length;
  box.replaceChildren(el("summary", { textContent: agents.length + (agents.length === 1 ? " agent" : " agents") +
    (running ? " · " + running + " running" : "") + (failed ? " · " + failed + " failed" : "") }),
    ...agents.map(a => el("div", {}, el("button", { type: "button", className: "link", title: `Show ${a.role} in Swarm`,
      onclick: () => openSwarmDelegate(a.id) }, el("span", { textContent: a.role })), el("span", { textContent: a.status }))));
}

// Live output is transient. The completed provider item owns the saved result.
const liveCommands = new Map();
function syncCommands(item) {
  const active = new Set();
  if (busy(item)) for (const m of item.messages || []) {
    if (!m.command_id || item.turn_id !== m.turn_id) continue;
    const key = m.turn_id + ":" + m.command_id;
    if (m.step) active.add(key);
    else active.delete(key);
  }
  for (const key of liveCommands.keys()) if (!active.has(key)) liveCommands.delete(key);
  for (const key of active) if (!liveCommands.has(key)) liveCommands.set(key, { text: "" });
}
function commandOutput(key, delta) {
  const live = liveCommands.get(key);
  if (!live || !delta) return;
  if (presence && key.startsWith(presence.turn + ":")) noteOutput();
  live.text = (live.text + delta).slice(-6000);
  if (live.frame) return;
  live.frame = requestAnimationFrame(() => {
    live.frame = 0;
    if (liveCommands.get(key) === live) live.refresh?.();
  });
}
