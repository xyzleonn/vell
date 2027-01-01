"use strict";

/* Every branch is a separate chat. A stale message index must never fork later text. */
function branchButton(item, at) {
  const message = item.messages[at];
  return el("button", { type: "button", className: "only branch-at", title: "Branch from here",
    ariaLabel: "Branch from message " + (at + 1), onclick: () => {
      $("branch-message").textContent = line(message.text);
      $("branch-isolate").checked = false;
      $("branch-go").onclick = () => {
        saveDraft();
        send("branchChat", { chat: idOf(item), at, turn: message.turn_id, original: message.text, isolated: $("branch-isolate").checked });
        $("branch-dialog").close();
        if ($("chapters").open) $("chapters").close();
      };
      $("branch-dialog").showModal();
    }
  }, svg("branch"));
}
$("log").addEventListener("contextmenu", event => {
  if (String(getSelection())) return;
  const group = groups.find(g => g.node.contains(event.target));
  if (!group || group.kind === "work") return;
  const item = chat(), at = item.messages.indexOf(group.message);
  if (at >= 0) menu(group.node, [{ label: "Branch from here", icon: svg("branch"), run: () => branchButton(item, at).click() }], { point: spot(event) });
});

function branchTree(item) {
  const all = new Map(model.projects.map(p => [idOf(p), p]));
  const children = new Map();
  for (const p of all.values()) {
    if (!all.has(p.branch_source)) continue;
    if (!children.has(p.branch_source)) children.set(p.branch_source, []);
    children.get(p.branch_source).push(p);
  }
  let root = item;
  const seen = new Set();
  while (all.has(root.branch_source) && !seen.has(root)) {
    seen.add(root);
    root = all.get(root.branch_source);
  }
  if (!children.has(idOf(root))) return null;
  seen.clear();
  function row(p) {
    seen.add(p);
    const button = el("button", { textContent: nameOf(p), onclick: () => select(idOf(p)) });
    if (p === item) button.setAttribute("aria-current", "true");
    const list = el("ul");
    for (const child of children.get(idOf(p)) || []) if (!seen.has(child)) list.append(row(child));
    return el("li", {}, button, list);
  }
  return el("nav", { className: "branch-tree", ariaLabel: "Conversation tree" },
    el("strong", { textContent: "Conversation tree" }), el("ul", {}, row(root)));
}
// Keep large outputs and snapshots out of the DOM until the reader opens them.
function timelineDetail(summary, content, open = false) {
  const box = el("details", { open }, summary);
  const fill = () => {
    if (!box.open) box.querySelector("pre")?.remove();
    else if (!box.querySelector("pre")) box.append(el("pre", { tabIndex: 0, textContent: content() }));
  };
  box.ontoggle = fill;
  if (open) fill();
  return box;
}

function resumeCard(item) {
  const turn = item.timeline?.at(-1);
  if (!turn) return null;
  const answer = item.messages.findLast(m => m.turn_id === turn.id && m.role === "agent");
  const review = item.reviews.find(r => r.id === turn.id);
  const task = item.turn_id === turn.id && item.tasks?.find(t => t.status !== "completed");
  const label = { failed: "Last turn failed", cancelled: "Last turn stopped" }[turn.outcome] || "Last completed turn";
  const card = el("article", { className: "panel-card resume-turn" },
    el("strong", { textContent: label }), el("p", { textContent: line(turn.title) }));
  if (answer) card.append(el("p", { className: "resume-answer", textContent: answer.text.trim().slice(0, 360) }));
  if (task) card.append(el("p", { textContent: "Unfinished · " + line(task.text) }));
  const actions = el("div", { className: "resume-actions" });
  if (answer) actions.append(panelButton("Go to answer", "chat", () => {
    const group = groups.findLast(g => g.kind === "agent" && g.message.turn_id === turn.id && g.message.text === answer.text);
    if (!group) { notice("This answer is no longer in the conversation."); return; }
    if (overlayPanel.matches) showPanel(null);
    group.node.tabIndex = -1;
    group.node.focus({ preventScroll: true });
    group.node.scrollIntoView({ block: "start" });
    stuck = nearEnd();
    $("latest").hidden = stuck;
  }));
  if (review?.files.length && item.turn_id === turn.id && !busy(item) && !undone.has(turn.id)) {
    actions.append(panelButton("Review changes", "changes", () => showDiffScope("turn")));
  }
  if (actions.childElementCount) card.append(actions);
  return card;
}

function resumeChat() {
  showPanel("timeline");
  $("timeline").scrollTop = 0;
  $("timeline").querySelector(".resume-actions button, summary")?.focus({ preventScroll: true });
}

let timelineKey = "";
function drawTimeline() {
  const item = chat();
  if (!item) return;
  const box = $("timeline"), key = idOf(item);
  const nextKey = JSON.stringify([key, model.prefs.show_thinking, item.branched_from, item.timeline, item.turn_id, busy(item), item.tasks, undone.has(item.turn_id), item.reviews.map(r => [r.id, r.files.length]), item.messages.length, item.messages.at(-1)?.text?.length, model.projects.map(p => [idOf(p), p.branch_source, nameOf(p)])]);
  if (timelineKey === nextKey) return;
  timelineKey = nextKey;
  const sameChat = box.dataset.chat === key;
  const expanded = new Set(sameChat ? [...box.querySelectorAll("details[open][data-turn]")].map(node => node.dataset.turn) : []);
  const opened = new Set(sameChat ? [...box.querySelectorAll("details[open][data-entry]")].map(node => node.dataset.entry) : []);
  const known = new Set(box.dataset.chat === key ? [...box.querySelectorAll("[data-turn]")].map(node => node.dataset.turn) : []);
  const rows = [panelHead("Timeline", "Every message in this chat and what the agent did, newest first.")];
  const resume = resumeCard(item);
  if (resume) rows.push(resume);
  const tree = branchTree(item);
  if (tree) rows.push(tree);
  else if (item.branched_from) rows.push(el("p", { textContent: "Branched from " + item.branched_from }));
  const records = new Map(item.timeline.map(turn => [turn.id, turn]));
  const messages = new Map();
  item.messages.forEach((message, at) => {
    if (message.role === "thinking" && !model.prefs.show_thinking) return;
    if (!messages.has(message.turn_id)) messages.set(message.turn_id, []);
    messages.get(message.turn_id).push(at);
  });
  const ids = [...records.keys()].filter(id => !messages.has(id)).concat([...messages.keys()]);
  for (const id of ids.reverse()) {
    const turn = records.get(id), indices = messages.get(id) || [];
    const review = item.reviews.find(r => r.id === id);
    const title = turn?.title || item.messages[indices[0]]?.text || id;
    const state = turn && { finished: "Done", failed: "Failed", cancelled: "Stopped" }[turn.outcome];
    const when = turn && new Date(turn.finished * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    const node = el("details", { className: "panel-card" }, el("summary", {}, el("strong", { textContent: line(title), title: line(title) }),
      ...(turn ? [el("small", { textContent: [state, when].filter(Boolean).join(" · ") })] : [])));
    node.dataset.turn = id;
    node.open = expanded.has(id) || (id === ids[0] && !known.has(id)); // ids were reversed: the newest one opens by itself
    if (turn) {
      node.append(el("small", { textContent: [agentName(turn.provider), turn.model,
        turn.seconds < 60 ? turn.seconds + "s" : Math.floor(turn.seconds / 60) + "m " + turn.seconds % 60 + "s",
        (turn.estimated ? "≈ " : "") + turn.input.toLocaleString() + " in / " + turn.output.toLocaleString() + " out tokens"].filter(Boolean).join(" · ") }));
      if (turn.route) node.append(el("p", { textContent: turn.route }));
    }
    for (const decision of turn?.decisions || []) node.append(el("p", { textContent: "Decision · " + decision }));
    const events = el("div", { className: "turn-events" });
    node.append(events);
    const fill = () => {
      if (!node.open) { events.replaceChildren(); return; }
      if (events.childElementCount) return;
      const detail = (key, summary, content) => {
        const entry = id + "/" + key;
        const row = timelineDetail(summary, content, opened.has(entry));
        row.dataset.entry = entry;
        return row;
      };
      if (review?.files.length) {
        events.append(detail("diff", el("summary", { textContent: "Changed files · " + review.files.length }),
          () => [review.coverage, review.files.join("\n"), review.diff].filter(Boolean).join("\n\n")));
      }
      if (review?.checks?.trim()) events.append(detail("checks", el("summary", { textContent: commandSummary(review) }), () => review.checks));
      for (const at of indices) {
        const m = item.messages[at];
        const role = { you: "You", agent: agentName(turn?.provider || item.provider), tool: m.tool_failed ? "Failed" : "Action", thinking: "Thinking" }[m.role] || "Vell";
        const summary = el("summary", {}, el("b", { textContent: role }), m.step || m.tool_result || line(m.text));
        events.append(el("div", { className: "timeline-event" }, detail(at, summary, () => m.text), branchButton(item, at)));
      }
    };
    node.ontoggle = fill;
    if (node.open) fill();
    rows.push(node);
  }
  if (!ids.length) rows.push(emptyPanel("clock", "Nothing happened yet", "Send a message and each step the agent takes is listed here."));
  box.dataset.chat = key;
  box.replaceChildren(...rows);
}

function recoveryHint(item) {
  const problem = item.messages?.findLast(m => m.turn_id === item.turn_id && ["error", "status"].includes(m.role) &&
    /denied|permission|authenticat|unauthorized|forbidden|quota|rate.limit|too many requests|429|timeout|timed out|connection|network|offline/i.test(m.text))?.text || "";
  if (/quota|rate.limit|too many requests|429/i.test(problem)) return "Usage limit · Check quota or wait for the limit to reset.";
  if (/denied|permission|authenticat|unauthorized|forbidden/i.test(problem)) return "Access issue · Check sign-in and project permissions.";
  if (problem) return "Connection issue · Check network and provider availability.";
  return "Turn failed · Review before retrying.";
}

let recoveryKey = "";
function drawRecovery(item) {
  const box = $("recovery");
  const retry = !item.queue_paused && !busy(item) && item.phase === "failed" && !item.recovery && item.failed_draft;
  const paused = item.queue_paused && item.queued.length;
  const hint = retry ? recoveryHint(item) : "";
  const nextKey = JSON.stringify([idOf(item), item.turn_id, item.recovery || "", hint, retry, paused ? item.queued.length : 0]);
  if (recoveryKey === nextKey) return;
  recoveryKey = nextKey;
  box.hidden = !item.recovery && !retry && !paused;
  if (box.hidden) return;
  const rows = [];
  if (item.recovery || retry) {
    rows.push(el("span", { textContent: retry ? hint : "Interrupted · Check changes before retrying." }),
      el("button", { textContent: "Review", onclick: () => showDiffScope("uncommitted") }),
      el("button", { textContent: "Restore prompt", onclick: async () => {
        if ($("input").value.trim() && !await ask({ title: "Replace the current draft?", action: "Replace" })) return;
        if (model.selected === idOf(item)) { setInput(item.recovery || retry); saveDraft(); }
      } }),
      el("button", { textContent: "Dismiss", onclick: () => {
        if (retry) { box.hidden = true; return; }
        send("dismissRecovery", { chat: idOf(item), data: item.recovery });
      } }));
  }
  if (paused) rows.push(el("button", { className: "outline", textContent: "Resume queue (" + item.queued.length + ")", onclick: () => send("resumeQueue", { chat: idOf(item) }) }));
  box.replaceChildren(...rows);
}

/* Shared by the owner and every chat, including worktrees. */
function fitsLibrary(text) { return new TextEncoder().encode(text).length <= 16000; }
function openMemory(owner) {
  const input = $("memory-text");
  input.value = owner.memory;
  $("memory-note").textContent = projectName(owner) + " · Included with each new task across this project. Keep credentials out.";
  $("memory-save").onclick = () => {
    if (!fitsLibrary(input.value)) { input.setCustomValidity("Use at most 16,000 bytes."); input.reportValidity(); return; }
    send("projectMemory", { chat: idOf(owner), data: input.value });
    $("project-memory").close();
  };
  input.oninput = () => input.setCustomValidity("");
  $("project-memory").showModal();
  input.focus();
}
const builtInPrompts = [
  ["Code review", "Review the current diff for correctness, regressions and missing tests. Rank findings by impact and cite files and lines. Leave the code unchanged."],
  ["Debug", "Reproduce the following bug, narrow it to a cause, add a regression test, and verify the smallest fix.\n\n"],
  ["Release check", "Inspect the changes since the latest release. Run relevant checks and summarize blockers, migrations and rollback steps. Do not publish."],
  ["Test coverage", "Identify the riskiest untested behavior in the current changes. Add focused tests and report what they verify."]
];
$("prompts-open").onclick = openPrompts;
function openPrompts() {
  const owner = homeOf(chat()), input = $("prompt-body"), name = $("prompt-name");
  const selectTemplate = (title, text, saved) => {
    name.value = saved ? title : "";
    input.value = text;
    $("prompt-delete").hidden = !saved;
    $("prompt-delete").onclick = async () => {
      if (!await ask({ title: "Delete " + title + "?", action: "Delete", danger: true })) return;
      send("removeTemplate", { chat: idOf(owner), name: title });
      $("prompts").close();
    };
  };
  const button = (title, text, saved) => el("button", { type: "button", textContent: title, className: "outline", onclick: () => selectTemplate(title, text, saved) });
  $("prompt-list").replaceChildren(...owner.templates.map(t => button(t.name, t.text, true)),
    ...builtInPrompts.map(([title, text]) => button(title, text, false)));
  selectTemplate("", $("input").value, false);
  $("prompt-save").onclick = async () => {
    const title = name.value.trim(), data = input.value.trim();
    if (!title || !data || new TextEncoder().encode(title).length > 64 || !fitsLibrary(data)) {
      input.setCustomValidity("Enter a name up to 64 bytes and a prompt up to 16,000 bytes.");
      input.reportValidity();
      return;
    }
    if (owner.templates.some(t => t.name === title) && !await ask({ title: "Replace " + title + "?", action: "Replace" })) return;
    send("saveTemplate", { chat: idOf(owner), name: title, data });
    $("prompts").close();
  };
  input.oninput = name.oninput = () => input.setCustomValidity("");
  $("prompt-use").onclick = () => {
    if (!input.value.trim()) return;
    $("prompts").close();
    if ($("input").value !== input.value) setInput([$("input").value.trimEnd(), input.value].filter(Boolean).join("\n\n"));
  };
  $("prompts").showModal();
}

/* Baselines stay in this desktop session. No screenshots enter workspace state. */
let baseline = null, pendingShot = null;
const shotKey = () => JSON.stringify([model.selected, agentPage]);
function syncComparison() {
  $("compare-shot").hidden = baseline?.key !== shotKey();
  $("compare-shot").disabled = !!pendingShot || $("compare-shot").hidden;
  $("base-shot").disabled = !!pendingShot;
}
function requestShot(compare) {
  if (pendingShot) return;
  pendingShot = { key: shotKey(), compare };
  syncComparison();
  send("captureViewport");
}
$("base-shot").onclick = () => requestShot(false);
$("compare-shot").onclick = () => requestShot(true);
function highlightChanges(first, second) {
  let changed = 0;
  for (let i = 0; i < first.length; i += 4) {
    const diff = Math.max(Math.abs(first[i] - second[i]), Math.abs(first[i+1] - second[i+1]), Math.abs(first[i+2] - second[i+2]));
    if (diff > 12) {
      changed++;
      second[i] = 255; second[i+1] = 40; second[i+2] = 95;
    } else {
      const gray = (second[i] + second[i+1] + second[i+2]) / 6;
      second[i] = second[i+1] = second[i+2] = gray;
    }
  }
  return changed;
}
window.viewportReady = async png => {
  const request = pendingShot;
  if (!request) return;
  try {
    if (!png) throw new Error("Open a page before taking a screenshot.");
    const image = new Image();
    image.src = "data:image/png;base64," + png;
    await image.decode();
    if (request.key !== shotKey()) return;
    if (!request.compare) {
      baseline = { key: request.key, image };
      notice("Baseline saved. Compare after updating the page.");
      return;
    }
    const before = baseline.image, { naturalWidth: width, naturalHeight: height } = image;
    if (width !== before.naturalWidth || height !== before.naturalHeight) throw new Error("Viewport size changed. Restore the original size or take a new baseline.");
    const canvas = el("canvas", { width, height });
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const pixels = frame => { ctx.drawImage(frame, 0, 0); return ctx.getImageData(0, 0, width, height); };
    const first = pixels(before), second = pixels(image);
    const count = highlightChanges(first.data, second.data);
    ctx.putImageData(second, 0, 0);
    $("visual-result").textContent = count + " pixels changed (" + (100 * count / width / height).toFixed(2) + "%). Changes appear in pink.";
    const frames = [before, image, canvas];
    const buttons = [...$("visual-tabs").children];
    buttons.forEach((button, i) => button.onclick = () => {
      $("visual-images").replaceChildren(frames[i]);
      buttons.forEach(other => other.setAttribute("aria-pressed", String(other === button)));
    });
    buttons[2].click();
    $("visual-review").showModal();
  } catch (error) { notice(error.message); }
  finally { pendingShot = null; syncComparison(); }
};

// A check command belongs to one open chat and is never imported from project files.
const checks = new Map();
function checkState(item) {
  const key = idOf(item);
  if (!checks.has(key)) checks.set(key, { command: "", auto: false, output: "", status: "", running: false });
  return checks.get(key);
}
function runChecks(item) {
  const state = checkState(item);
  if (!state.command.trim() || state.running) return;
  Object.assign(state, { running: true, output: "", status: "Running…" });
  send("qaRun", { chat: idOf(item), data: state.command });
  if (item === chat()) showCheckResult();
}
function updateChecks() {
  for (const item of model.projects) {
    const state = checks.get(idOf(item));
    if (!state?.auto) continue;
    const turn = item.timeline.at(-1);
    if (!turn || turn.id === state.last || busy(item)) continue;
    state.last = turn.id;
    if (turn.outcome === "finished") runChecks(item);
  }
}
function showCheckResult() {
  if ($("review").hidden || !chat()) return;
  const state = checkState(chat());
  $("qa-status").textContent = state.status;
  $("qa-status").dataset.state = state.running ? "" : state.status === "Passed" ? "done" : state.status ? "failed" : "";
  $("qa-log").textContent = state.output;
  $("qa-run").disabled = state.running || !state.command.trim();
  $("qa-stop").hidden = !state.running;
}
$("qa-command").oninput = event => {
  const state = checkState(chat());
  state.command = event.target.value;
  state.auto = $("qa-auto").checked = false;
  showCheckResult();
};
$("qa-auto").onchange = event => {
  const state = checkState(chat());
  state.last = chat().timeline.at(-1)?.id;
  state.auto = event.target.checked = event.target.checked && !!state.command.trim();
  if (!state.command.trim()) $("qa-command").focus();
};
$("qa-run").onclick = () => runChecks(chat());
$("qa-stop").onclick = () => act("qaStop");
let reviewTreesKey = "";
function syncReviewTrees() {
  const item = chat();
  if (!item) return;
  const home = homeOf(item);
  const trees = new Map();
  for (const p of model.projects) if (p.parent === idOf(home) && p.root !== home.root) trees.set(p.root, p);
  const nextKey = JSON.stringify([idOf(home), [...trees.values()].map(p => [idOf(p), p.root, nameOf(p)])]);
  if (reviewTreesKey === nextKey) return;
  reviewTreesKey = nextKey;
  $("merge-target").textContent = `Bring finished work from separate copies back into ${folder(home.root)}.`;
  $("merge-target").title = home.root;
  $("merge-list").replaceChildren(...Array.from(trees.values(), p => {
    const source = idOf(p);
    const result = el("div", { className: "merge-result" });
    result.dataset.source = source;
    return el("article", { className: "panel-card" }, el("strong", { textContent: nameOf(p), title: p.root }),
      el("button", { className: "outline", textContent: "Review changes", onclick: () => {
        result.textContent = "Checking…";
        send("reviewTree", { chat: idOf(home), source });
      }}), result);
  }));
  if (!trees.size) $("merge-list").replaceChildren(emptyPanel("branch", "No separate copies open", "Chats that work in their own copy of the project show up here when you want to merge them."));
}
function openReview() {
  const item = chat(), state = checkState(item);
  $("qa-command").value = state.command;
  $("qa-auto").checked = state.auto;
  $("qa-root").textContent = "Runs in " + folder(item.root);
  $("qa-root").title = item.root;
  showCheckResult();
  reviewTreesKey = "";
  syncReviewTrees();
}
function showReview(source, review) {
  const result = [...$("merge-list").children].map(row => row.querySelector(".merge-result")).find(node => node?.dataset.source === source);
  if (!result || $("review").hidden) return;
  const { base, tip } = review;
  const home = homeOf(chat());
  result.replaceChildren(el("p", { textContent: review.status }));
  if (review.summary) result.append(el("pre", { textContent: review.summary, tabIndex: 0 }));
  if (review.ready) result.append(el("button", { className: "primary", textContent: "Merge", onclick: async () => {
    if (await ask({ title: "Merge reviewed commits?", text: home.root + " · " + base.slice(0, 9) + " → " + tip.slice(0, 9), action: "Merge" }))
      send("mergeTree", { chat: idOf(home), source, base, tip });
  }}));
}

// A client window owns exactly one remote workspace for its whole lifetime.
let sshHost = "";
function showSSHStatus(state, text) {
  const box = $("ssh-status");
  if (state === "connected") {
    sshHost = text;
    $("brand").textContent = "SSH · " + text;
    $("brand").title = text;
    document.title = "Vell · " + text;
    if (termOpen() && chat()) openShell();
    box.close();
    return;
  }
  if (state === "failed") {
    if (editor?.pending) {
      editor.pending = $("file-body").readOnly = false;
      $("file-result").textContent = "Connection lost. Reopen to check the remote copy.";
      $("file-save").disabled = !dirtyFile();
    }
    for (const { term, node, ro } of shells.values()) { ro?.disconnect(); term.dispose(); node.remove(); }
    shells.clear();
  }
  $("ssh-message").textContent = state === "connecting" ? "Connecting to " + text + "…" : text;
  $("ssh-retry").disabled = state === "connecting";
  if (!box.open) box.showModal();
}
$("ssh-status").oncancel = event => event.preventDefault();
$("ssh-retry").onclick = () => send("sshReconnect");
$("ssh-close").onclick = () => send("quit");

let editor = null, leavingFile = false;
function fileRoot(key = model.selected) {
  return (model.projects.find(p => idOf(p) === key) || chat())?.root || "";
}
function clearFileImage() {
  $("file-image").replaceChildren();
  $("file-image").hidden = true;
  $("file-preview").replaceChildren();
  $("file-preview").hidden = true;
  $("file-view").hidden = true;
  $("file-body").hidden = false;
}
function showWorkspaceView(mode) {
  if (!editor) return;
  const previewable = Boolean(editor.kind);
  editor.mode = mode === "preview" && previewable && !$("file-body").disabled ? "preview" : "raw";
  const previewing = editor.mode === "preview";
  $("file-view").hidden = !previewable || $("file-body").disabled;
  setViewToggle($("file-view"), editor.mode);
  $("file-image").hidden = true;
  $("file-image").replaceChildren();
  $("file-preview").hidden = !previewing;
  $("file-body").hidden = previewing;
  if (previewing) {
    $("file-preview").replaceChildren(renderFilePreview(editor.kind, $("file-body").value, editor.path, fileRoot(editor.key), editor.key));
  } else {
    $("file-preview").replaceChildren();
    if (editor.jump) { selectLine($("file-body"), editor.jump); editor.jump = 0; }
  }
}
function openWorkspaceFiles(path = "", line = 0, targetKey = "") {
  clearFileImage();
  const key = targetKey || model.selected;
  const item = model.projects.find(p => idOf(p) === key) || chat();
  if (!item) return;
  editor = { key: idOf(item), path: "", expected: "", pending: false, jump: line, kind: "", mode: "raw" };
  $("file-path").textContent = item.root;
  $("file-filter").value = $("file-body").value = $("file-result").textContent = "";
  $("file-body").disabled = $("file-save").disabled = true;
  $("file-list").replaceChildren();
  $("workspace-files").showModal();
  $("file-filter").focus();
  send("files", { chat: editor.key });
  if (path) {
    editor.path = path;
    editor.pending = true;
    $("file-path").textContent = path;
    send("workspaceRead", { chat: editor.key, path, preview: true });
  }
}
function dirtyFile() {
  return Boolean(editor) && !$("file-body").disabled && $("file-body").value !== editor.expected.replace(/\r\n?/g, "\n");
}
async function leaveFile(allowPendingClose = false) {
  if (!editor) return true;
  if (leavingFile) return false;
  if (editor.pending && !allowPendingClose) return false;
  if (!dirtyFile()) return true;
  leavingFile = true;
  try {
    return Boolean(await ask({ title: "Discard unsaved changes?", text: editor?.path || "", action: "Discard", danger: true }));
  } finally {
    leavingFile = false;
  }
}
$("file-close").onclick = async () => {
  if (await leaveFile(true)) { $("workspace-files").close(); clearFileImage(); editor = null; }
};
$("workspace-files").oncancel = event => { event.preventDefault(); $("file-close").click(); };
// The engine filters, because it only sends the first part of a long list.
let fileFilterTimer = 0;
$("file-filter").oninput = () => {
  clearTimeout(fileFilterTimer);
  fileFilterTimer = setTimeout(() => {
    if (!editor) return;
    const query = $("file-filter").value.trim();
    if (query) send("filterFiles", { chat: editor.key, data: query });
    else send("files", { chat: editor.key });
  }, 150);
};
function drawWorkspaceFiles(paths) {
  $("file-list").replaceChildren(...paths.map(path => el("button", { textContent: path, onclick: async () => {
    if (!await leaveFile() || !editor) return;
    clearFileImage();
    editor.path = path;
    editor.pending = true;
    editor.jump = 0;
    editor.kind = "";
    editor.mode = "raw";
    $("file-body").disabled = $("file-save").disabled = true;
    $("file-body").value = "";
    $("file-path").textContent = path;
    $("file-result").textContent = "Loading…";
    send("workspaceRead", { chat: editor.key, path, preview: true });
  }})));
  if (!paths.length) $("file-list").textContent = "No matching files.";
}
$("file-body").oninput = () => { $("file-save").disabled = !dirtyFile(); $("file-result").textContent = ""; };
$("file-save").onclick = () => {
  if (!dirtyFile() || editor.pending) return;
  const { key, path, expected } = editor;
  const value = $("file-body").value;
  const content = expected.includes("\r\n") ? value.replaceAll("\n", "\r\n") : value;
  editor.pending = true;
  $("file-body").readOnly = $("file-save").disabled = true;
  send("workspaceSave", { chat: key, path, content, expected });
};
let linkedFile = null;
function openLinkedFile(path, line) {
  linkedFile = { key: model.selected, path, line, kind: "", source: null, image: null, mode: "raw" };
  $("linked-file").querySelector(".linked-head").hidden = false;
  $("linked-path").textContent = $("linked-path").title = path;
  if ($("linked-copy")) {
    $("linked-copy").hidden = false;
    $("linked-copy").onclick = () => { send("copy", { data: path }); notice("Copied path"); };
  }
  $("linked-view").hidden = true;
  setViewToggle($("linked-view"), "raw");
  $("linked-content").textContent = "Loading…";
  showPanel("linked-file");
  act("workspaceRead", { path, preview: true, linked: true });
}
function showLinkedFile(mode) {
  if (!linkedFile) return;
  const body = $("linked-content");
  if (linkedFile.kind === "image") {
    $("linked-view").hidden = true;
    body.replaceChildren(imageButton(linkedFile.image, linkedFile.path.split("/").pop()));
    return;
  }
  const previewable = canPreviewText(linkedFile.path) && linkedFile.source !== null;
  $("linked-view").hidden = !previewable;
  const next = previewable && mode === "preview" ? "preview" : "raw";
  linkedFile.mode = next;
  setViewToggle($("linked-view"), next);
  if (next === "preview") {
    body.replaceChildren(renderFilePreview(linkedFile.kind, linkedFile.source, linkedFile.path, fileRoot(linkedFile.key), linkedFile.key));
    return;
  }
  const text = el("textarea", { readOnly: true, value: linkedFile.source ?? "", ariaLabel: linkedFile.path });
  body.replaceChildren(text);
  if (linkedFile.line && panel === "linked-file" && !$("rpanel").hidden) selectLine(text, linkedFile.line);
}
for (const button of $("linked-view").querySelectorAll("button[data-mode]"))
  button.onclick = () => { if (linkedFile) showLinkedFile(button.dataset.mode); };
for (const button of $("file-view").querySelectorAll("button[data-mode]"))
  button.onclick = () => { if (editor) showWorkspaceView(button.dataset.mode); };
function receiveFile(message) {
  if (receivePreviewAsset(message)) return;
  if (linkedFile?.key === message.key && linkedFile.path === message.tab) {
    if (message.kind === "fileError") {
      linkedFile.kind = ""; linkedFile.source = null; linkedFile.image = null;
      $("linked-view").hidden = true;
      $("linked-content").textContent = message.data;
    } else if (message.kind === "fileImage") {
      linkedFile.kind = "image"; linkedFile.image = message.data; linkedFile.source = null;
      showLinkedFile("preview");
    } else {
      const kind = previewKind(linkedFile.path);
      linkedFile.kind = kind === "image" ? "" : kind;
      linkedFile.source = message.data;
      linkedFile.image = null;
      showLinkedFile(canPreviewText(linkedFile.path) && !linkedFile.line ? "preview" : "raw");
    }
  }
  if (!editor || editor.key !== message.key || editor.path !== message.tab) return;
  editor.pending = $("file-body").readOnly = false;
  if (message.kind === "fileError") {
    $("file-result").textContent = message.data;
    $("file-save").disabled = !dirtyFile();
    return;
  }
  if (message.kind === "fileImage") {
    editor.kind = "image";
    editor.mode = "preview";
    $("file-body").hidden = true;
    $("file-preview").hidden = true;
    $("file-preview").replaceChildren();
    $("file-view").hidden = true;
    $("file-image").hidden = false;
    $("file-save").disabled = true;
    $("file-result").textContent = "";
    const preview = imageButton(message.data, message.tab);
    const img = preview.firstChild;
    img.onload = () => {
      if (img.isConnected) $("file-result").textContent = img.naturalWidth + " × " + img.naturalHeight + " px";
    };
    img.onerror = () => {
      if (img.isConnected) $("file-image").textContent = "Cannot decode this image.";
    };
    $("file-image").replaceChildren(preview);
    return;
  }
  const loaded = message.kind !== "fileSaved";
  editor.expected = $("file-body").value = message.data;
  editor.kind = canPreviewText(editor.path) ? previewKind(editor.path) : "";
  if (loaded) editor.mode = editor.kind && !editor.jump ? "preview" : "raw";
  else if (!editor.mode) editor.mode = "raw";
  $("file-body").disabled = false;
  $("file-image").hidden = true;
  $("file-image").replaceChildren();
  $("file-save").disabled = true;
  $("file-result").textContent = loaded ? "" : "Saved";
  showWorkspaceView(editor.mode);
}

function openHandoff() {
  const item = chat();
  if (!item) return;
  if (busy(item) || item.queued.length || item.qa_running) {
    notice("Finish the turn, checks and queued work before handing off.");
    return;
  }
  $("handoff-from").textContent = agentName(item.provider) + " · " + item.root;
  const targets = [...Object.entries(agents), ...model.bindings.map(b => ["api:" + b.id, b.label])];
  $("handoff-targets").replaceChildren(...targets.filter(([id]) => id !== item.provider).map(([id, label]) =>
    el("button", { className: "outline", textContent: label, onclick: () => {
      $("handoff").close();
      saveDraft();
      send("handoff", { chat: idOf(item), data: id });
    }})));
  $("handoff").showModal();
}
