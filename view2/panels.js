"use strict";
/* Changes, terminal, command list and settings: everything that stays closed until asked for. */

/* Every tab starts with the same line (name, one plain sentence, actions) and says the same way that it is empty. */
const panelHead = (title, text, ...actions) => el("header", { className: "panel-head" },
  el("div", {}, el("h2", { textContent: title }), el("p", { textContent: text })),
  ...(actions.length ? [el("div", { className: "panel-actions" }, ...actions)] : []));
const panelButton = (label, icon, run, extra = {}) => el("button", { type: "button", onclick: run, ...extra }, svg(icon), label);
const emptyPanel = (icon, title, text, ...actions) => el("div", { className: "panel-empty" },
  svg(icon), el("strong", { textContent: title }), el("p", { textContent: text }), ...actions);

/* Changes */
let diffKey = "", wasBusy = false;
const diffOpen = () => !$("rpanel").hidden && !$("diff").hidden;
function filesOf(diff, scope = "turn") {
  const out = [];
  const lines = diff.split("\n");
  let file = null, header = false;
  const start = () => { file = { path: "", rows: [], add: 0, del: 0, state: "" }; out.push(file); };
  // Snapshot paths are already project-relative. A real a/ or b/ folder must survive.
  const clean = (text, snapshot = false) => snapshot
    ? text.replace(/ \((before|after)\)$/, "") : text.replace(/^[ab]\//, "").replace(/\t.*$/, "");
  lines.forEach((row, i) => {
    if (row.startsWith("diff --git ")) { start(); header = true; file.path = clean(row.slice(row.lastIndexOf(" b/") + 1)); return; }
    if (row.startsWith("--- ") && lines[i + 1]?.startsWith("+++ ") && !(file && !header && inHunk(lines, i))) {
      if (!header) start();
      header = true;
      const snapshot = lines[i + 2]?.startsWith("@@ line ");
      const after = clean(lines[i + 1].slice(4), snapshot);
      file.path = after === "/dev/null" ? clean(row.slice(4), snapshot) : after;
      if (after === "/dev/null") file.state = "Deleted";
      else if (clean(row.slice(4)) === "/dev/null") file.state = "New";
      return;
    }
    if (!file) return;
    if (row.startsWith("@@")) { header = false; if (scope === "uncommitted" && row.startsWith("@@ line ")) file.state = "New"; file.rows.push(["hunk", row]); return; }
    if (header && /^(new file|deleted file|rename from) /.test(row)) file.state = { n: "New", d: "Deleted", r: "Renamed" }[row[0]];
    if (header) { if (row.startsWith("Binary files")) file.rows.push(["hunk", "Binary file"]); return; }
    if (row.startsWith("+")) { file.add++; file.rows.push(["add", row]); }
    else if (row.startsWith("-")) { file.del++; file.rows.push(["del", row]); }
    else if (row || i < lines.length - 1) file.rows.push(["", row]);
  });
  return out;
}
/* A deleted "-- x" line followed by an added "++ y" line looks like a file header; a real one is followed by a hunk. */
const inHunk = (lines, i) => !lines[i + 2]?.startsWith("@@");
/* "@@ -1,4 +12,6 @@ name" says where a block starts; people read "Line 12". */
const hunkLabel = text => text.replace(/^@@ (?:-\S+ \+|line )(\d+)\S* @@ ?(.*)$/, (_, at, near) => `Line ${Math.max(1, at)}${near ? " · " + near.trim() : ""}`);
const noChanges = {
  uncommitted: "Everything in this project is committed.",
  turn: "The last message did not change any files.",
  branch: "This branch has no changes compared to its base."
};
function drawDiff(item, switched) {
  const finished = wasBusy && !busy(item) && !switched;
  wasBusy = busy(item);
  if (!diffOpen()) return;
  if (switched || finished) act("gitDiff", { scope: $("scope").value });
  const scope = $("scope").value;
  // Do not show the previous Git comparison or its commit action under a new scope.
  const available = scope === "turn" || item.review_scope === scope;
  const diff = scope === "turn" ? currentReview(item)?.diff : available ? item.diff : "";
  const key = [idOf(item), scope, available, diff || ""].join("\0");
  if (key === diffKey) return;
  const same = diffKey.startsWith(idOf(item) + "\0");
  const expanded = new Map(same ? [...$("diff-files").querySelectorAll("details")].map(node => [node.dataset.path, node.open]) : []);
  diffKey = key;
  const list = filesOf(diff || "", scope);
  $("diff-jump").hidden = list.length < 2;
  $("diff-jump").onclick = () => menu($("diff-jump"), list.map((file, index) => ({
    label: file.path, hint: "+" + file.add + " −" + file.del, run: () => {
      if (key !== diffKey) return;
      const row = $("diff-files").children[index];
      row.open = true;
      row.firstChild.focus({ preventScroll: true });
      row.scrollIntoView({ block: "start" });
    }
  })), { name: "Jump to changed file", end: true });
  const total = list.reduce((sum, f) => [sum[0] + f.add, sum[1] + f.del], [0, 0]);
  $("commit").hidden = scope !== "uncommitted" || !list.length;
  $("diff-sum").textContent = list.length ? `${list.length} ${list.length === 1 ? "file" : "files"}, +${total[0]} −${total[1]}` : "";
  const top = same ? $("diff-files").scrollTop : 0;
  const turn = scope === "turn" && !busy(item) ? changedTurn(item) : null;
  const reverted = turn ? undoneFiles.get(turn.id) : null;
  $("diff-files").replaceChildren(...(list.length ? list.map((file, i) => {
    const canRevert = Boolean(turn?.undo && !undone.has(turn.id) && !reverted?.has(file.path));
    const node = el("details", { className: "file", open: expanded.get(file.path) ?? (i < 12) },
      el("summary", { title: file.path }, el("span", { className: "path", textContent: file.path.split("/").pop() }),
        el("span", { className: "dir", textContent: file.path.split("/").slice(0, -1).join("/") }),
        ...(file.state ? [el("span", { className: "file-state", textContent: file.state })] : []),
        ...(reverted?.has(file.path) ? [el("span", { className: "file-state", textContent: "Reverted" })] : []),
        ...(file.add ? [el("span", { className: "plus", textContent: `+${file.add}` })] : []),
        ...(file.del ? [el("span", { className: "minus", textContent: `−${file.del}` })] : []),
        ...(canRevert ? [el("button", { type: "button", className: "diff-revert", textContent: "Revert",
          title: "Restore this file to before the turn", onclick: event => {
            event.preventDefault();
            event.stopPropagation();
            act("checkpointPreview", { id: turn.id, path: file.path });
          } })] : [])),
      el("pre", { tabIndex: 0 }));
    const fill = () => {
      const pre = node.lastChild;
      if (!node.open) { pre.replaceChildren(); return; }
      if (pre.firstChild) return;
      const rows = file.rows.slice(0, 1500).map(([kind, text]) => el("span", { className: kind, textContent: (kind === "hunk" ? hunkLabel(text) : text) || " " }));
      if (file.rows.length > 1500) rows.push(el("span", { className: "hunk", textContent: (file.rows.length - 1500) + " more lines" }));
      pre.append(el("code", {}, ...rows));
    };
    node.ontoggle = fill;
    if (node.open) fill();
    node.dataset.path = file.path;
    return node;
  }) : [available ? emptyPanel("changes", "No changes here.", noChanges[scope])
    : emptyPanel("changes", "Waiting for Git comparison", "If the comparison fails, check the repository and selected branch.")]));
  $("diff-files").scrollTop = top;
}
function showDiffScope(scope) {
  $("scope").value = scope;
  if (diffOpen()) $("scope").dispatchEvent(new Event("change"));
  else showDiff(true);
}
function showDiff(open = !diffOpen()) {
  if (open) showPanel("diff"); else if (diffOpen()) showPanel(null);
}

/* The side panel: one place with tabs for everything that stays closed until asked for. */
let panel = "diff";
const panelMeta = {
  diff: { icon: "changes", hint: "What was edited, and commit" },
  term: { icon: "terminal", hint: "A shell in this project" },
  browser: { icon: "globe", hint: "Your page and the agent's" },
  "linked-file": { icon: "code", hint: "The file you clicked in a chat" },
  swarm: { icon: "branch", hint: "Parallel agent chats" },
  inbox: { icon: "inbox", hint: "Agents waiting for your OK" },
  timeline: { icon: "clock", hint: "What happened in this chat" },
  "split-chat": { icon: "second", hint: "A second chat next to this one" },
  board: { icon: "plan", hint: "One chat per task" },
  notes: { icon: "notes", hint: "One page per project" },
  ctx: { icon: "usage", hint: "What the agent knows" },
  review: { icon: "check", hint: "Test the project, merge copies" },
  points: { icon: "undo", hint: "Go back to an earlier state" }
};
const panelTabs = [...$("ptabs").querySelectorAll("[data-panel]")];
const panels = panelTabs.map(button => button.dataset.panel);
const panelLabels = new Map();
for (const button of panelTabs) {
  const id = button.dataset.panel;
  const label = button.textContent.trim();
  const meta = panelMeta[id];
  panelLabels.set(id, label);
  button.id = "panel-tab-" + id;
  button.setAttribute("aria-controls", id);
  if (meta?.hint) button.title = `${label} — ${meta.hint}`;
  if (meta?.icon) button.replaceChildren(svg(meta.icon), el("span", { textContent: label }));
  $(id).setAttribute("role", "tabpanel");
  $(id).setAttribute("aria-labelledby", button.id);
  $(id).tabIndex = 0;
  button.onclick = () => showPanel(id);
}
function setTabBadge(id, count, tone = "") {
  const button = $("panel-tab-" + id);
  if (!button) return;
  let badge = button.querySelector(".tab-badge");
  const next = count ? String(count) : "";
  const nextClass = tone ? `tab-badge ${tone}` : "tab-badge";
  if (!next) {
    if (!badge) return;
    badge.remove();
    if (!$("rpanel").hidden) revealPanel();
    return;
  }
  const changed = !badge || badge.textContent !== next || badge.className !== nextClass;
  if (!badge) {
    badge = el("span", { className: nextClass, textContent: next });
    button.append(badge);
  } else {
    badge.textContent = next;
    badge.className = nextClass;
  }
  if (changed && !$("rpanel").hidden) revealPanel();
}
function updatePanelBadges() {
  setTabBadge("inbox", Array.isArray(inbox) ? inbox.length : 0, "warn");
  const item = chat();
  const activeSwarm = item && typeof swarmChatsFor === "function"
    ? swarmChatsFor(item).filter(p => p.running || p.waiting).length : 0;
  setTabBadge("swarm", activeSwarm, "live");
}
$("panel-list").onclick = () => menu($("panel-list"), panelTabs.map(button => {
  const id = button.dataset.panel, meta = panelMeta[id];
  return {
    label: panelLabels.get(id),
    hint: meta?.hint || "",
    icon: meta?.icon ? svg(meta.icon) : null,
    on: id === panel,
    run: () => showPanel(id)
  };
}), { role: "listbox", end: true, name: "All panels" });
// Keep whole tabs in view. Reserve space for the current tool, then fill
// from the left so the common tools keep their positions as space allows.
function revealPanel() {
  const tabs = $("ptabs"), active = panelTabs[panels.indexOf(panel)];
  if (!tabs.clientWidth) return;
  const widths = panelTabs.map(button => button.getBoundingClientRect().width + 2); // and the gap
  let space = tabs.clientWidth - widths[panels.indexOf(panel)];
  panelTabs.forEach((button, index) => {
    const fits = button === active || widths[index] <= space;
    if (fits && button !== active) space -= widths[index];
    button.classList.toggle("overflow-tab", !fits);
  });
}
const panelSize = new ResizeObserver(() => requestAnimationFrame(revealPanel));
panelSize.observe($("ptabs"));
for (const button of panelTabs) panelSize.observe(button);
const overlayPanel = matchMedia("(max-width: 980px)");
function syncPanelFocus() {
  const covered = overlayPanel.matches && !$("rpanel").hidden;
  const moveFocus = covered && $("chat").contains(document.activeElement);
  $("chat").inert = covered;
  if (moveFocus) (panel === "term" ? $("term") : panelTabs[panels.indexOf(panel)]).focus();
}
overlayPanel.addEventListener("change", syncPanelFocus);
function showPanel(tab) {
  if (tab && !chat()) return;
  if (tab && narrowWorkspace.matches) setNarrowSidebar(false);
  const before = $("rpanel").hidden ? "" : panel;
  if (before === "notes" && tab !== "notes") saveNotes();
  $("rpanel").hidden = $("diff-split").hidden = !tab;
  for (const id of panels) $(id).hidden = id !== tab;
  $("toggle-panel").setAttribute("aria-expanded", String(Boolean(tab)));
  $("open-notes").setAttribute("aria-expanded", String(tab === "notes"));
  if (tab) panel = tab;
  for (const button of panelTabs) { button.setAttribute("aria-selected", String(button.dataset.panel === tab)); button.tabIndex = button.dataset.panel === panel ? 0 : -1; }
  if (tab) revealPanel();
  syncPanelFocus();
  if (before === "browser" && tab !== "browser") syncFrame();
  if (!tab) { if (before && chat()) $("input").focus(); return; }
  if (tab !== before) openPanel(tab);
}
/* Only a panel the user asked for takes the keyboard. One that follows a chat switch leaves it where it is. */
function openPanel(tab, takeFocus = true) {
  if (tab === "diff") { diffKey = ""; drawDiff(chat(), false); act("gitDiff", { scope: $("scope").value }); }
  if (tab === "term") { if (takeFocus) focusTerminal(); else openShell(); }
  if (tab === "browser") openBrowser();
  if (tab === "split-chat") drawSplit();
  if (tab === "inbox") drawInbox();
  if (tab === "timeline") drawTimeline();
  if (tab === "review") openReview();
  if (tab === "points") drawPoints();
  if (tab === "board") drawBoard();
  if (tab === "swarm") openSwarm();
  if (tab === "ctx") { contextKey = ""; $("context-preview")?.remove(); drawContext(); }
  if (tab === "notes") { switchNotes(); if (takeFocus) $("notes-text").focus(); }
}
function noLinkedFile() {
  $("linked-file").querySelector(".linked-head").hidden = true;
  $("linked-content").replaceChildren(emptyPanel("code", "No file open", "Click a file name in the chat and it opens here."));
}
noLinkedFile();
function switchPanel() {
  linkedFile = null;
  noLinkedFile();
  serveOpen = null;
  termAsk = null;
  // Hiding the old shell would drop the keyboard; it goes to the message box, never into another shell.
  if ($("term").contains(document.activeElement)) {
    document.activeElement.blur();
    if ($("chat").inert) $("term").focus(); else $("input").focus();
  }
  for (const [key, item] of shells) item.node.hidden = key !== model.selected;
  send("hidePreview");
  browsing = agentUrl = "";
  $("web-agent").replaceChildren(svg("bot"), "Agent");
  agentPage = false;
  if (!$("rpanel").hidden && panel !== "diff") openPanel(panel, false);
}
$("ptabs").onkeydown = event => {
  const index = panelTabs.indexOf(event.target);
  if (index < 0) return;
  const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: panels.length - 1 }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  const button = panelTabs[(next + panels.length) % panels.length];
  showPanel(button.dataset.panel);
  button.focus({ preventScroll: true });
};
$("toggle-panel").onclick = () => showPanel($("rpanel").hidden ? panel : null);
$("panel-close").onclick = () => showPanel(null);

/* Browser: a view of its own without the bridge. It lies on top of #frame. */
let frameKey = "", browsing = "";
for (const [id, way, icon] of [["web-back", "back", "back"], ["web-forward", "forward", "forward"], ["web-reload", "reload", "refresh"]]) {
  $(id).append(svg(icon));
  $(id).onclick = () => act("browserNav", { data: way });
}
let agentPage = false, agentUrl = "", stopped = false;
/* The start command only takes a row once the project has one, or when it was asked for. */
let serveOpen = null;
function syncServe() {
  const item = chat(), open = serveOpen ?? Boolean(item?.preview_command || item?.preview_running);
  $("serve").hidden = $("serve-log").hidden = agentPage || !open;
  $("web-serve").hidden = agentPage;
  $("web-serve").setAttribute("aria-expanded", String(open));
}
function toggleServe(open) {
  serveOpen = open;
  syncServe();
  if (open) $("serve-command").focus();
}
$("web-serve").onclick = () => toggleServe($("serve").hidden);
function browserTab(agent, notify = true) {
  agentPage = agent;
  syncComparison();
  if (notify) act("browserNav", { data: agent ? "agent" : "mine" });
  $("web-agent").setAttribute("aria-pressed", String(agent));
  $("web-mine").setAttribute("aria-pressed", String(!agent));
  $("url").value = agent ? agentUrl : chat()?.preview_url || "";
  $("url").readOnly = agent;
  syncServe();
  $("frame").replaceChildren(agent
    ? emptyPanel("bot", "The agent has no page open", "Ask it to look at a website and you can watch here.")
    : emptyPanel("globe", "Open a page", "Type an address or a search above, or start this project's own server.",
      panelButton("Start a server", "server", () => toggleServe(true), { className: "outline" })));
  $("web-pick").disabled = !$("url").value;
  $("web-stop").hidden = !agent && !stopped && !agentUrl;
  $("web-stop").dataset.action = stopped ? "resume" : "stop";
  $("web-stop").replaceChildren(svg($("web-stop").dataset.action), stopped ? "Resume" : "Stop");
}
$("web-mine").onclick = () => { browserTab(false); openBrowser(); };
$("web-agent").onclick = () => browserTab(true);
$("web-stop").onclick = () => {
  stopped = !stopped;
  act("browserNav", { data: stopped ? "halt" : "resume" });
  agentUrl = "";
  $("web-agent").replaceChildren(svg("bot"), "Agent");
  browserTab(false);
  openBrowser();
};
$("web-pick").onclick = () => {
  act("browserNav", { data: "pick" });
  notice("Click an element to add it to your message. Esc cancels.");
};
$("web-marks").onclick = () => {
  const url = agentPage ? agentUrl : chat().preview_url;
  const marks = model.bookmarks || [];
  menu($("web-marks"), [
    { label: marks.includes(url) ? "Remove bookmark" : "Bookmark this page", off: !url, run: () => act("bookmark", { data: url }) },
    ...marks.map(address => ({ label: address, run: () => {
      browserTab(false);
      $("url").value = address;
      $("address").requestSubmit();
    } }))
  ], { end: true });
};
/* What was typed: an address, or words to search for. */
function webAddress(text) {
  if (/^https?:\/\//i.test(text)) return text;
  if (/^(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?(\/\S*)?$/i.test(text)) return "http://" + text;
  if (/^[^\s\/]+\.[^\s\/.]{2,}(:\d+)?(\/\S*)?$/.test(text)) return "https://" + text;
  return "https://duckduckgo.com/?q=" + encodeURIComponent(text);
}
function syncFrame() {
  let rect = "";
  if (!$("rpanel").hidden && !$("browser").hidden && !document.querySelector("dialog[open], .menu:popover-open, .artifact.expanded")) {
    const box = $("frame").getBoundingClientRect();
    rect = [box.left, box.top, box.width, box.height].map(Math.round).join(",");
  }
  if (rect === frameKey) return;
  frameKey = rect;
  send("browserFrame", { data: rect });
}
new ResizeObserver(syncFrame).observe($("frame"));
const dialogObserver = new MutationObserver(syncFrame);
for (const dialog of document.querySelectorAll("dialog")) dialogObserver.observe(dialog, { attributes: true, attributeFilter: ["open"] });
new MutationObserver(mutations => {
  for (const m of mutations) {
    for (const node of m.addedNodes) {
      if (node.nodeName === "DIALOG") dialogObserver.observe(node, { attributes: true, attributeFilter: ["open"] });
    }
  }
  syncFrame();
}).observe(document.body, { childList: true });
window.addEventListener("resize", syncFrame);
document.addEventListener("toggle", syncFrame, true);
const browse = () => ({ type: "web", url: $("url").value.trim(), command: $("serve-command").value.trim() });
function openBrowser() {
  const item = chat();
  browserTab(agentPage, false);
  $("serve-command").value = item.preview_command || "";
  $("serve-log").textContent = "";
  $("serve-go").textContent = item.preview_running ? "Stop server" : "Start server";
  // Coming back to the tab keeps the page as it was left, scroll and history included.
  if (!agentPage && item.preview_url && browsing !== model.selected) { browsing = model.selected; act("previewShow", browse()); }
  requestAnimationFrame(syncFrame);
}
$("address").onsubmit = event => {
  event.preventDefault();
  if (agentPage || !$("url").value.trim()) return;
  $("url").value = webAddress($("url").value.trim());
  browsing = model.selected;
  act("previewShow", browse());
  syncFrame();
};
$("serve").onsubmit = event => {
  event.preventDefault();
  if (agentPage) return;
  if (chat().preview_running) {
    browsing = agentUrl = "";
    $("web-agent").replaceChildren(svg("bot"), "Agent");
    $("web-stop").hidden = !stopped;
    $("web-pick").disabled = true;
  }
  act(chat().preview_running ? "previewStop" : "previewStart", browse());
};

/* Context */
// Exact UTF-8 lengths of visible text. Provider history and tokenization can differ.
function contextSizes(item, docs, raw) {
  const parts = String(raw || "0").split("|").map(Number);
  const instructions = parts[0] || 0;
  const encoder = new TextEncoder();
  const bytes = text => encoder.encode(text || "").length;
  let messages = 0, tools = 0;
  for (const m of item.messages || []) {
    if (m.role === "tool" && !m.step) tools += bytes(m.text);
    if (m.role === "you" || m.role === "agent") messages += bytes(m.text);
  }
  const attachments = docs.filter(f => !f.image).reduce((n, file) => n + bytes(JSON.stringify(file)), 0);
  const localLine = parts.length === 4
    ? "\nActive local window · System " + parts[1].toLocaleString() + " · Messages " + parts[2].toLocaleString() + " · Tool outputs " + parts[3].toLocaleString()
    : "";
  return "UTF-8 bytes · Saved chat text " + messages.toLocaleString() + " · Tool outputs " + tools.toLocaleString() + localLine +
    "\nNext prompt · Instruction prefix " + instructions.toLocaleString() + " · Text file records " + attachments.toLocaleString() +
    "\nExcludes images and provider overhead. Current token usage is shown separately.";
}

let contextKey = "";
function recentUsage(turns) {
  const list = el("article", { className: "panel-card recent-usage" },
    el("h3", { textContent: "Recent turns" }),
    el("p", { textContent: "Input and output per turn. Cached tokens are part of input. ≈ means estimated." }));
  for (const turn of turns.slice().reverse()) {
    const values = [turn.input.toLocaleString() + " in", turn.output.toLocaleString() + " out"];
    if (turn.cached) values.push(turn.cached.toLocaleString() + " cached");
    const button = el("button", { type: "button", title: turn.title, onclick: () => {
      showPanel("timeline");
      const row = [...$("timeline").children].find(n => n.dataset.turn === turn.id);
      if (row) { row.open = true; row.firstChild.focus(); row.scrollIntoView({ block: "start" }); }
    } }, el("span", { textContent: line(turn.title) }), el("small", { textContent: (turn.estimated ? "≈ " : "") + values.join(" · ") }));
    list.append(button);
  }
  return list;
}

function drawContext() {
  const item = chat();
  if (!item) return;
  const meter = meters.get(idOf(item)), attached = files.get(idOf(item)) || [];
  const recent = (item.timeline || []).slice(-3);
  const key = JSON.stringify([idOf(item), meter, recent, homeOf(item).memory, attached.map(file => file.name), busy(item), can(item, "compact"), model.prefs.session_budget_cents || 0]);
  if (key === contextKey) return;
  contextKey = key;
  const preview = $("context-preview");
  const keepPreview = preview?.dataset.chat === idOf(item);
  const output = keepPreview ? preview : el("pre", { id: "context-preview", tabIndex: 0 });
  output.dataset.chat = idOf(item);
  const link = (label, run) => el("button", { type: "button", className: "outline", textContent: label, onclick: run });
  const card = (title, text, ...rest) => el("article", { className: "panel-card" }, el("h3", { textContent: title }), el("p", { textContent: text }), el("div", { className: "links" }, ...rest));
  const actions = [panelButton("Start over", "refresh", () => act("newSession"), { disabled: busy(item), title: "Keep this chat, but let the agent begin with an empty memory" })];
  if (can(item, "compact")) actions.unshift(panelButton("Compact", "compare", () => act("compact"), { disabled: busy(item), title: "Shorten the conversation to a summary to make room" }));
  const budgetVal = model.prefs.session_budget_cents ? (model.prefs.session_budget_cents / 100).toFixed(2) : "";
  const budgetInput = el("input", { type: "number", min: "0", step: "0.50", placeholder: "Off", value: budgetVal, ariaLabel: "Soft session budget in USD" });
  const budgetForm = el("form", { className: "budget-row", onsubmit: event => {
    event.preventDefault();
    const num = Number(budgetInput.value);
    const cents = Number.isFinite(num) && num > 0 ? Math.round(num * 100) : 0;
    model.prefs.session_budget_cents = cents;
    send("prefs", { data: JSON.stringify(model.prefs) });
    notice(cents ? `Soft session budget set to $${(cents / 100).toFixed(2)}.` : "Soft session budget turned off.");
  } }, el("label", { textContent: "Soft budget (USD)" }), budgetInput, el("button", { type: "submit", className: "outline", textContent: "Save" }));
  $("ctx").replaceChildren(
    panelHead("Context", "What the agent knows in this chat.", ...actions),
    ...(meter ? [el("article", { className: "panel-card" },
      el("div", { className: "ctx-fill" }, el("strong", { textContent: `${meter.pct}% full` }), el("span", { textContent: `${meter.text}, ${meter.free}` })),
      el("div", { className: "track " + meter.level }, el("i", { style: `width:${Math.max(meter.pct, 1)}%` })),
      ...(meter.budget_note ? [el("p", { className: "budget-warn", role: "status", textContent: meter.budget_note })] : []),
      el("dl", {}, ...meter.rows.map(row => el("div", {}, el("dt", { textContent: row.label }), el("dd", { textContent: row.value })))),
      budgetForm)] : []),
    ...(recent.length ? [recentUsage(recent)] : []),
    el("div", { className: "ctx-cards" },
      card("Project memory", homeOf(item).memory || "Things every chat in this project should know. Nothing written yet.", link("Edit memory", () => openMemory(homeOf(item)))),
      card("Always sent along", "Your own rules, for every new chat in every project.",
        link("Facts · context.md", () => openSettings("context")), link("Look · design.md", () => openSettings("design")), link("Tone · soul.md", () => openSettings("soul")), link("Dictionary", () => openWords()))),
    card("Your next message", attached.length ? "Attached: " + attached.map(file => file.name).join(", ") : "No files attached. See everything that is sent together with what you type.",
      link("Preview context", () => act("inspectContext", { data: promptWithFiles($("input").value.trim(), attached.filter(f => !f.image)) }))));
  $("ctx").lastElementChild.append(output);
}

$("scope").onchange = event => { diffKey = ""; drawDiff(chat(), false); act("gitDiff", { scope: event.target.value }); };
$("commit").onsubmit = async event => {
  event.preventDefault();
  const message = $("commit-text").value.trim();
  if (!message) { $("commit-text").focus(); return; }
  if (busy(chat()) && !await ask({ title: "Commit now?", text: "The agent is still working. This commits what is there at this moment.", action: "Commit" })) return;
  // The message stays until the engine reports the commit, so a failed one can be tried again.
  act("gitCommit", { message });
};
function setSplit(percent) {
  const value = Math.round(Math.min(75, Math.max(25, percent)));
  document.documentElement.style.setProperty("--diff", value + "%");
  $("diff-split").setAttribute("aria-valuenow", value);
}
$("diff-split").onpointerdown = event => {
  if (!event.isPrimary || event.button !== 0) return;
  const box = $("body").getBoundingClientRect();
  const target = event.currentTarget;
  let raf = 0, lastX = event.clientX;
  const stop = () => {
    target.onpointermove = target.onpointerup = target.onpointercancel = target.onlostpointercapture = null;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
  };
  target.setPointerCapture(event.pointerId);
  target.onpointermove = move => {
    lastX = move.clientX;
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; setSplit((box.right - lastX) / box.width * 100); });
  };
  target.onpointerup = target.onpointercancel = target.onlostpointercapture = stop;
};
$("diff-split").onkeydown = event => {
  const step = { ArrowLeft: 3, ArrowRight: -3 }[event.key];
  if (step) { event.preventDefault(); setSplit(Number(event.target.getAttribute("aria-valuenow")) + step); }
};

/* Terminal: one shell per chat */
const shells = new Map();
const termOpen = () => !$("rpanel").hidden && !$("term").hidden;
function termTheme() {
  const css = getComputedStyle(document.documentElement), c = name => css.getPropertyValue("--" + name).trim();
  return { background: c("bg"), foreground: c("text"), cursor: c("text"), cursorAccent: c("bg"), selectionBackground: c("accent") + "55",
    black: c("raised"), red: c("red"), green: c("green"), yellow: c("yellow"), blue: c("accent"), magenta: c("violet"), cyan: c("cyan"), white: c("muted"),
    brightBlack: c("faint"), brightRed: c("red"), brightGreen: c("green"), brightYellow: c("yellow"), brightBlue: c("accent"), brightMagenta: c("violet"), brightCyan: c("cyan"), brightWhite: c("text") };
}
let termKey = "";
function paintTerminals() {
  if (!shells.size) { termKey = ""; return; }
  const theme = termTheme(), fontSize = Math.round(14 * (model.prefs.font_scale || 100) / 100);
  const scrollback = model.prefs.terminal_history || 4000, cursorBlink = !model.prefs.reduce_motion;
  const key = JSON.stringify([theme, fontSize, scrollback, cursorBlink]);
  if (key === termKey) return;
  termKey = key;
  for (const item of shells.values()) {
    Object.assign(item.term.options, { theme, fontSize, scrollback, cursorBlink });
    if (!item.node.hidden && termOpen()) item.scheduleFit();
  }
}
function shell(key) {
  if (shells.has(key)) return shells.get(key);
  const node = el("div");
  $("term").append(node);
  const term = new Terminal({ fontFamily: getComputedStyle(document.documentElement).getPropertyValue("--mono"),
    fontSize: Math.round(14 * (model.prefs.font_scale || 100) / 100), scrollback: model.prefs.terminal_history || 4000,
    cursorStyle: "bar", cursorBlink: !document.documentElement.hasAttribute("data-still"), theme: termTheme() });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(node);
  // Only the shortcut that closes the terminal is taken from the shell.
  term.attachCustomKeyEventHandler(event => !(event.ctrlKey && backquote(event)));
  term.onData(data => send("terminalInput", { key, tab: "1", data }));
  term.onResize(({ rows, cols }) => send("terminalResize", { key, tab: "1", rows, cols }));
  let fitRaf = 0, lastSize = "";
  function scheduleFit() {
    if (fitRaf) return;
    fitRaf = requestAnimationFrame(() => {
      fitRaf = 0;
      if (!node.isConnected || node.hidden || !termOpen()) return;
      const width = node.clientWidth, height = node.clientHeight;
      const size = [width, height, term.options.fontSize].join("/");
      if (!width || !height || size === lastSize) return;
      fit.fit();
      lastSize = size;
    });
  }
  const ro = new ResizeObserver(scheduleFit);
  ro.observe(node);
  const item = { term, fit, node, ro, scheduleFit };
  shells.set(key, item);
  return item;
}
/* A shell can start long after it was asked for. It takes the keyboard only if nothing else did since. */
let termAsk = null;
function focusTerminal() {
  termAsk = { key: model.selected, from: document.activeElement };
  openShell();
}
function openShell() {
  if (shells.has(model.selected)) showShell(); else act("terminalOpen", { tab: "1" });
}
function showShell() {
  const item = shells.get(model.selected);
  if (!item || !termOpen()) return;
  item.node.hidden = false;
  item.scheduleFit();
  if (!termAsk) return;
  requestAnimationFrame(() => {
    if (!item || !termOpen() || shells.get(model.selected) !== item) return;
    const ask = termAsk;
    termAsk = null;
    if (ask?.key === model.selected && document.activeElement === ask.from) item.term.focus();
  });
}
function showTerminal(open = !termOpen()) {
  if (open) showPanel("term"); else if (termOpen()) showPanel(null);
}

/* Command list */
let results = [], at = 0, sessions = null;
function actions() {
  const item = chat(), out = [];
  const add = (label, run, hint = "") => out.push({ label, run, hint: shortcutHint(hint) });
  if (item) {
    const home = model.projects.find(p => idOf(p) === (item.parent || idOf(item)));
    add("New chat", () => newChat(), "Ctrl N");
    add("Workspace files", openWorkspaceFiles);
    add("Show changes", () => showDiff(), "Ctrl D");
    add("Notes", () => showNotes(), "Ctrl J");
    add("Issues on GitHub", openIssues, "Ctrl I");
    add("Skills", openSkills, "Ctrl K");
    if (changedTurn(item)?.undo && !busy(item)) add("Undo the last turn's changes", () => act("checkpointPreview", { id: changedTurn(item).id }));
    if (changedTurn(item)) add("Second opinion on the last changes", () => act("secondOpinion"));
    add("Plan mode: turn " + (item.plan_mode ? "off" : "on"), () => act("planMode", { data: item.plan_mode ? "0" : "1" }));
    for (const action of [pinAction(home, true), pinAction(item)]) add(action.label, action.run);
    add("Hand off to another agent", openHandoff, "Handoff");
    add("Live cost dashboard", () => openUsage("live-costs"));
    add("Branch conversation", () => showPanel("timeline"));
    add("Project memory", () => openMemory(home));
    add("Prompt templates", openPrompts);
    add("Agent timeline", () => showPanel("timeline"));
    if (item.timeline?.length) add("Resume from last turn", resumeChat);
    add("Swarm", () => showPanel("swarm"));
    add("Chat chapters", openChapters);
    add("Create chat folder", () => addFolder(home));
    add("Move chat to folder", () => organizeChat(item));
    add("Chat color label", () => organizeChat(item, true));
    add("Split conversations", () => openSplit());
    add("Approvals inbox", () => showPanel("inbox"));
    add("Checks and merge", () => showPanel("review"));
    add("Checkpoints", () => showPanel("points"));
    add("Edit project", () => editLook(home), projectName(home));
    add("Terminal", () => showTerminal(), "Ctrl `");
    add("Change agent or model", () => togglePicker(true), "Ctrl M");
    add("Attach files", () => $("files").click());
    add("Dictate", dictate);
    add("Rename chat", () => renameChat(item));
    add("Continue an earlier session", () => { sessions = []; act("sessionList"); openPalette("Loading sessions"); });
    if (!busy(item)) {
      add("Start over with an empty context", () => act("newSession"));
      if (can(item, "compact")) add("Compact context", () => act("compact"));
    } else add("Stop the agent", () => act("stop"));
    add("Copy conversation as Markdown", () => act("exportMarkdown"));
    add("Push branch", async () => { if (await ask({ title: "Push this branch?", text: `${gits.get(model.selected)?.branch || "The current branch"} goes to origin.`, action: "Push" })) act("gitPush"); });
    add("Refresh model list", () => send("listModels", { data: item.provider }));
    add(item.chat_archived ? "Unarchive chat" : "Archive chat", () => archiveAction(item).run());
    if (item.parent) add("Close chat", () => closeChat(item));
    add("Close project", () => closeChat(home, true), projectName(home));
  }
  if (sshHost) add("End SSH session", async () => {
    if (await ask({ title: "End SSH session?", text: "Stop agents, running checks, terminals and servers on " + sshHost + ". Close the window instead to keep them running for five minutes.", action: "End session", danger: true })) {
      saveNotes(); saveDraft(); send("sshEnd");
    }
  });
  add("Open SSH workspace", () => send("sshPicker"));
  add("Open folder", () => send("chooseProject"), "Ctrl O");
  add("Import from GitHub", openGithub);
  add("Hide or show sidebar", toggleSide, "Ctrl B");
  add("Side panel", () => $("toggle-panel").click(), "Ctrl Shift B");
  add("Pull requests on GitHub", openPulls);
  add("While you were away", openRecap, "Ctrl R");
  add("Dictionary", () => openWords());
  add("context.md, design.md, soul.md", () => openSettings("context"));
  add("Usage", openUsage, "Ctrl U");
  add("Settings", openSettings, "Ctrl ,");
  add("Quit", () => send("quit"));
  return out;
}
function search() {
  const words = $("palette-input").value.toLowerCase().split(/\s+/).filter(Boolean);
  const all = (sessions || []).map(s => ({ label: s.title || s.id, hint: `${agentName(s.agent)}, ${s.when}`, run: () => act("sessionOpen", { agent: s.agent, id: s.id }) }));
  results = all.filter(row => words.every(word => (row.label + " " + row.hint).toLowerCase().includes(word))).slice(0, 60);
  at = 0;
  drawResults();
}
function drawResults() {
  drawOptions($("palette-list"), results, at, "p", choose);
  if (results.length) $("palette-input").setAttribute("aria-activedescendant", `p-${at}`);
  else {
    $("palette-input").removeAttribute("aria-activedescendant");
    $("palette-list").replaceChildren(el("p", { textContent: "Nothing matches." }));
  }
}
function choose(i) {
  const row = results[i];
  if (!row) return;
  $("palette").close();
  row.run();
}
function openPalette(waiting = "") {
  for (const id of sheets) if ($(id).open) $(id).close();
  $("palette-input").value = "";
  if (!$("palette").open) $("palette").showModal();
  results = [];
  $("palette-list").replaceChildren(el("p", { textContent: waiting || "Loading sessions" }));
  $("palette-input").focus();
}
$("palette-input").oninput = search;
$("palette-input").onkeydown = event => {
  if (event.isComposing || event.keyCode === 229) return;
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (step && results.length) { event.preventDefault(); at = (at + step + results.length) % results.length; drawResults(); }
  if (event.key === "Enter") { event.preventDefault(); choose(at); }
};
const sheets = ["github", "handoff", "branch-dialog", "project-memory", "prompts", "visual-review", "chapters", "settings", "usage", "issues", "pulls", "skills", "words", "look", "tasklist", "recap"];
for (const id of ["palette", ...sheets]) $(id).onmousedown = event => { if (event.target === $(id) && outside($(id), event)) $(id).close(); };
function outside(node, event) {
  const box = node.getBoundingClientRect();
  return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
}

function shortcutHint(hint) {
  if (!document.documentElement.classList.contains("mac-window")) return hint;
  // Command-M and Command-backtick belong to the macOS window manager.
  if (hint === "Ctrl M" || hint === "Ctrl `") return hint.replace("Ctrl ", "⌃ ");
  return hint.replace(/^Ctrl Shift /, "⇧⌘ ").replace(/^Ctrl /, "⌘ ").replaceAll("Alt ", "⌥⌘ ");
}
$("folder-key").textContent = shortcutHint("Ctrl O");
if (document.documentElement.classList.contains("mac-window")) {
  $("s-send_ctrl").closest("label").querySelector("b").textContent = "Send with ⌘ Return";
  for (const node of document.querySelectorAll('[title*="Ctrl+"]')) node.title = node.title.replace(/Ctrl\+(Shift\+)?(.)/g, match => shortcutHint(match.replaceAll("+", " ")));
}
$("new-chat").title = "New chat (" + shortcutHint("Ctrl N") + ")";

/* Settings */
const settings = ["auto_compact", "chapter_size", "queue_by_default", "chat_width", "terminal_history", "theme", "accent", "font_scale", "show_thinking", "notify", "notification_sound", "high_contrast", "reduce_motion", "compact", "wrap_code", "send_ctrl", "auto_route", "economical", "ask_skills", "agent_browser", "fun"];
function drawSettings() {
  for (const name of settings) {
    const node = $("s-" + name), value = model.prefs[name];
    if (node.type === "checkbox") node.checked = Boolean(value); else node.value = String(value ?? (name === "theme" ? "system" : ""));
  }
  paintThemeChoices();
  $("bindings").replaceChildren(...(model.bindings || []).map(providerRow));
}
/* The built-in agents. The engine answers with each CLI's exit status. */
const builtins = [
  { id: "codex", name: "Codex", mark: "openai", signIn: "codex login" },
  { id: "claude", name: "Claude Code", mark: "anthropic", signIn: "claude auth login" },
  { id: "antigravity", name: "Antigravity", mark: "antigravity", signIn: "agy" }
];
const agentStates = new Map();
function drawBuiltins() {
  $("builtins").replaceChildren(...builtins.map(agent => {
    const code = agentStates.get(agent.id);
    const [state, text, hint] = code === undefined ? ["", "Checking…", "Asking its command line tool"]
      : code === "0" ? ["ok", "Connected", "Signed in on this computer"]
      : code === "127" ? ["bad", "Not installed", `Install it so the ${agent.id === "antigravity" ? "agy" : agent.id} command works`]
      : code === "124" ? ["bad", "No answer", "The check took longer than 15 seconds"]
      : ["bad", "Not signed in", `Run “${agent.signIn}” in a terminal`];
    return el("div", { className: "binding" },
      el("i", { ariaHidden: "true" }, agent.mark ? logo(agent.mark) : agent.name.slice(0, 1)),
      el("span", { className: "about" }, el("b", { textContent: agent.name }), el("small", { textContent: hint })),
      el("small", { className: `chip ${state}`.trim(), textContent: text }));
  }));
}
function checkAgents() {
  agentStates.clear();
  drawBuiltins();
  send("agentStatus");
}
function providerRow(b) {
  let host = b.base_url, local = false;
  try {
    const url = new URL(b.base_url);
    host = url.host;
    local = ["localhost", "127.0.0.1"].includes(url.hostname);
  } catch { /* shown as typed */ }
  const chip = text => el("small", { className: "chip", textContent: text });
  const mark = logoFor(b.base_url);
  return el("div", { className: "binding" },
    el("i", { ariaHidden: "true" }, mark ? logo(mark) : b.label.slice(0, 1).toUpperCase()),
    el("span", { className: "about" },
      el("b", { textContent: b.label }),
      el("small", { textContent: `${b.model || "default model"} · ${host}`, title: b.base_url }),
      el("span", { className: "chips" },
        chip(local ? "This computer" : b.api_key_env || "No key"), ...(b.agentic ? [chip("Tools")] : []))),
    el("button", { type: "button", className: "only", title: "Remove", ariaLabel: `Remove ${b.label}`,
      onclick: async () => { if (await ask({ title: `Remove ${b.label}?`, action: "Remove", danger: true })) send("deleteBinding", { key: b.id }); } }, svg("close")));
}
function openSettings(tab) {
  $("settings-find").value = "";
  findSettings();
  drawSettings();
  if (!$("settings").open) $("settings").showModal();
  showTab(typeof tab === "string" ? tab : "general");
}
for (const name of settings) $("s-" + name).onchange = event =>
  send("uiPrefs", { [name]: event.target.type === "checkbox" ? event.target.checked : ["font_scale", "chapter_size", "auto_compact", "chat_width", "terminal_history"].includes(name) ? Number(event.target.value) : event.target.value });
$("keys").replaceChildren(...[["Search", "Ctrl P"], ["New chat", "Ctrl N"], ["Open folder", "Ctrl O"], ["Sidebar", "Ctrl B"], ["Side panel", "Ctrl Shift B"], ["Changes", "Ctrl D"], ["Terminal", "Ctrl `"], ["Notes", "Ctrl J"],
  ["Agent and model", "Ctrl M"], ["Issues", "Ctrl I"], ["Skills", "Ctrl K"], ["Usage", "Ctrl U"], ["While you were away", "Ctrl R"], ["Settings", "Ctrl ,"], ["Allow, deny", "Alt Y, Alt N"]]
  .flatMap(([what, keys]) => [el("dt", { textContent: what }), el("dd", {}, el("kbd", { textContent: shortcutHint(keys) }))]));
$("settings-close").onclick = () => $("settings").close();
/* Addresses only: model names change too often to guess. */
const presets = {
  custom: ["", "", "openai", "", true],
  ollama: ["Ollama", "http://127.0.0.1:11434/v1", "openai", "", true],
  lmstudio: ["LM Studio", "http://127.0.0.1:1234/v1", "openai", "", true],
  openai: ["OpenAI", "https://api.openai.com/v1", "openai", "OPENAI_API_KEY", true],
  anthropic: ["Anthropic", "https://api.anthropic.com", "anthropic", "ANTHROPIC_API_KEY", false]
};
function paintProtocol() {
  const form = $("binding"), tools = form.protocol.value === "openai";
  if (!tools) form.agentic.checked = false;
  form.agentic.disabled = !tools;
}
function pickPreset(name) {
  const form = $("binding");
  [form.label.value, form.base_url.value, form.protocol.value, form.api_key_env.value, form.agentic.checked] = presets[name];
  for (const button of form.querySelectorAll("[data-preset]")) button.ariaPressed = String(button.dataset.preset === name);
  paintProtocol();
}
for (const button of $("binding").querySelectorAll("[data-preset]")) {
  const mark = logoFor(presets[button.dataset.preset][1]);
  if (mark) button.prepend(logo(mark));
  button.onclick = () => pickPreset(button.dataset.preset);
}
$("binding").protocol.onchange = paintProtocol;
function closeBinding() {
  $("binding").reset();
  pickPreset("custom");
  $("binding-add").open = false;
}
$("binding-cancel").onclick = closeBinding;
$("binding").onsubmit = event => {
  event.preventDefault();
  const form = event.target, data = Object.fromEntries(new FormData(form));
  send("saveBinding", { ...data, agentic: form.agentic.checked });
  closeBinding();
};

for (const node of $("settings").querySelectorAll("select")) dropdown(node, { end: true });
dropdown($("scope"));

/* Shortcuts */
const macKeys = document.documentElement.classList.contains("mac-window");
// Some layouts have the ` character on another key than the one that carries its code.
function backquote(event) { return event.code === "Backquote" || event.key === "`"; }
// Option changes the character on macOS. The key code still names the letter, except where Option makes a dead key.
function letterOf(event) {
  if (!macKeys) return event.key.toLowerCase();
  return (event.keyCode >= 65 && event.keyCode <= 90 ? String.fromCharCode(event.keyCode) : event.code.slice(-1)).toLowerCase();
}
document.addEventListener("keydown", event => {
  const modalOpen = Boolean(document.querySelector("dialog[open]"));
  if (event.isComposing || event.defaultPrevented) return;
  // Control moves the caret and edits text on macOS, so it only runs the two shortcuts macOS keeps for itself on Command.
  const mod = event.metaKey || (event.ctrlKey && (!macKeys || backquote(event) || event.key.toLowerCase() === "m"));
  if (modalOpen && !(mod && event.key.toLowerCase() === "p")) return;
  if (event.metaKey && macKeys && (backquote(event) || event.key.toLowerCase() === "m")) return;
  if (mod && backquote(event)) { event.preventDefault(); showTerminal(); return; }
  if ($("term").contains(document.activeElement)) return;
  if (event.key === "Escape" && voice === "recording") { send("voiceCancel"); return; }
  if (event.key === "Escape" && !$("meter-more").hidden) { openMeter(false); $("input").focus(); return; }
  if (event.key === "Escape" && !$("effort-pop").hidden) { toggleEffort(false); $("input").focus(); return; }
  if (event.key === "Escape" && !$("picker").hidden) { togglePicker(false); $("input").focus(); return; }
  if (event.key === "Escape" && event.target === $("input") && !event.isComposing && !event.repeat &&
      !event.defaultPrevented && !document.querySelector(":popover-open") && busy(chat()) && !approval && voice === "idle") {
    event.preventDefault();
    $("stop").click();
    return;
  }
  // Option alone types characters on macOS, even dead keys such as ~, so answering needs Command as well.
  if (event.altKey && (macKeys ? event.metaKey : !mod) && approval && !$("rpanel").contains(event.target)) {
    const buttons = [...$("approval").querySelectorAll("div button")];
    const button = { y: buttons[0], n: buttons.at(-1) }[letterOf(event)];
    if (button) { event.preventDefault(); button.click(); }
    return;
  }
  if (mod && event.shiftKey && event.key.toLowerCase() === "b" && !modalOpen && chat()) { event.preventDefault(); $("toggle-panel").click(); return; }
  if (mod && !event.altKey && (event.key === "=" || event.key === "+")) { event.preventDefault(); stepFontScale(1); return; }
  if (mod && !event.altKey && (event.key === "-" || event.key === "_")) { event.preventDefault(); stepFontScale(-1); return; }
  if (mod && !event.altKey && !event.shiftKey && event.key === "0") { event.preventDefault(); stepFontScale(0); return; }
  if (!mod || event.altKey || event.shiftKey) return;
  const run = { p: () => $("found-window").open ? $("found-window").close() : $("palette").open ? $("palette").close() : modalOpen || focusFind(), n: () => newChat(), o: () => send("chooseProject"),
    b: toggleSide, ",": openSettings, u: openUsage, i: () => chat() && openIssues(), k: () => chat() && openSkills(), r: openRecap, j: () => chat() && showNotes(),
    d: () => chat() && showDiff(), m: () => chat() && togglePicker() }[event.key.toLowerCase()];
  if (!run || (modalOpen && event.key.toLowerCase() !== "p")) return;
  event.preventDefault();
  run();
});
const fontScales = [80, 90, 100, 110, 120, 135, 150];
function stepFontScale(delta) {
  const current = Number(model.prefs.font_scale || 100);
  if (delta === 0) {
    if (current !== 100) send("uiPrefs", { font_scale: 100 });
    return;
  }
  let index = fontScales.findIndex(v => v >= current);
  if (index < 0) index = fontScales.length - 1;
  const next = fontScales[Math.max(0, Math.min(fontScales.length - 1, index + delta))];
  if (next !== current) send("uiPrefs", { font_scale: next });
}
window.vellMenuAction = action => {
  if (action === "zoomIn") { stepFontScale(1); return; }
  if (action === "zoomOut") { stepFontScale(-1); return; }
  if (action === "zoomReset") { stepFontScale(0); return; }
  const modalOpen = Boolean(document.querySelector("dialog[open]"));
  if (action === "search") {
    if ($("found-window").open) $("found-window").close();
    else if ($("palette").open) $("palette").close();
    else if (!modalOpen) focusFind();
    return;
  }
  if (modalOpen) return;
  const item = chat();
  const home = item ? model.projects.find(p => idOf(p) === (item.parent || idOf(item))) : null;
  const handlers = {
    settings: () => openSettings(),
    newChat: () => newChat(),
    openFolder: () => send("chooseProject"),
    openSSH: () => send("sshPicker"),
    importGithub: () => openGithub(),
    attachFiles: () => item && $("files")?.click(),
    exportMarkdown: () => item && act("exportMarkdown"),
    toggleSide: () => toggleSide(),
    togglePanel: () => item && $("toggle-panel")?.click(),
    showDiff: () => item && showDiff(),
    showTerminal: () => item && showTerminal(),
    showNotes: () => item && showNotes(),
    workspaceFiles: () => item && openWorkspaceFiles(),
    showReview: () => item && showPanel("review"),
    showInbox: () => item && showPanel("inbox"),
    showSwarm: () => item && showPanel("swarm"),
    showTimeline: () => item && showPanel("timeline"),
    togglePicker: () => item && togglePicker(true),
    togglePlanMode: () => item && act("planMode", { data: item.plan_mode ? "0" : "1" }),
    openSplit: () => item && openSplit(),
    openChapters: () => item && openChapters(),
    openPrompts: () => item && openPrompts(),
    openMemory: () => home && openMemory(home),
    openHandoff: () => item && openHandoff(),
    dictate: () => item && dictate(),
    newSession: () => item && !busy(item) && act("newSession"),
    compact: () => item && !busy(item) && can(item, "compact") && act("compact"),
    stopAgent: () => item && busy(item) && act("stop"),
    openIssues: () => item && openIssues(),
    openPulls: () => openPulls(),
    openSkills: () => item && openSkills(),
    openUsage: () => openUsage(),
    openRecap: () => openRecap(),
    openWords: () => openWords(),
    openContext: () => openSettings("context"),
  };
  handlers[action]?.();
};
const focus = () => send("focus", { data: document.hasFocus() ? "1" : "0" });
window.addEventListener("focus", focus);
window.addEventListener("blur", focus);

/* Messages from the engine. Kinds this view has no use for are ignored. */
$("remote-enable").onchange = e => send("remote", {on:e.target.checked});
$("remote-copy-addr").onclick = () => { send("copy", { data: $("remote-addr").textContent }); notice("Local address copied."); };
$("remote-copy-pw").onclick = () => { send("copy", { data: $("remote-password").textContent }); notice("Password copied."); };
$("remote-copy-cmd").onclick = () => { send("copy", { data: $("remote-tailscale-cmd").textContent }); notice("Command copied."); };
$("settings").addEventListener("close", () => { $("remote-secret").open = false; });
let remoteText = "";
window.receive = message => {
  const here = message.key === model.selected, data = () => JSON.parse(message.data);
  switch (message.kind) {
    case "artifactData": case "artifactError": receiveArtifact(message); break;
    case "swarmTemplates": receiveSwarmTemplates(message.key, data()); break;
    case "remote": {
      const status = data();
      const port = status.port || 8787;
      $("remote-enable").checked = status.on;
      $("remote-info").hidden = !status.on;
      $("remote-secret").open = false;
      $("remote-password").textContent = status.password;
      $("remote-addr").textContent = `http://127.0.0.1:${port}`;
      $("remote-tailscale-cmd").textContent = `tailscale serve --bg http://127.0.0.1:${port}`;
      if (status.error) notice(status.error);
      break;
    }
    // Comes right before every state and belongs to it.
    case "inbox": inbox = data(); updatePanelBadges(); break;
    case "committed": if ($("commit-text").value.trim() === message.data) $("commit-text").value = ""; break;
    case "contextBytes":
      if (here && !$("ctx").hidden) {
        const output = $("context-preview");
        output.previousElementSibling?.matches(".byte-counts") && output.previousElementSibling.remove();
        output.before(el("p", { className: "byte-counts", textContent: contextSizes(chat(), files.get(idOf(chat())) || [], message.data) }));
      }
      break;
    case "contextPreview":
      if (here && !$("ctx").hidden) $("context-preview").textContent = message.data || "Empty prompt";
      break;
    case "mergeReview": showReview(message.key, data()); break;
    case "qaLog":
    case "qaExit": {
      const state = checks.get(message.key);
      if (!state) break;
      if (message.kind === "qaLog") state.output = (state.output + message.data).slice(-60000);
      else {
        state.running = false;
        state.status = message.data === "0" ? "Passed" : "Check failed · " + message.data;
      }
      if (here) showCheckResult();
      break;
    }
    case "promptRejected":
      if (message.key === splitKey && !here) {
        const draft = [message.data, splitDrafts.get(splitKey)].filter(Boolean).join("\n");
        splitDrafts.set(splitKey, draft);
        $("split-input").value = draft;
      } else {
        const previous = here ? $("input").value : drafts.get(message.key);
        const draft = [message.data, previous].filter(Boolean).join("\n");
        drafts.set(message.key, draft);
        if (here) setInput(draft);
      }
      break;
    case "activity": notice(message.data); break;
    case "work": setWorks(data()); break;
    case "usage": drawUsage(data()); break;
    case "agentStatus": agentStates.set(message.key, message.data); drawBuiltins(); break;
    case "update": drawUpdate(data()); break;
    case "githubRepos": repoPage = data(); drawRepos(); break;
    case "githubStatus": githubAccount = data(); drawGithub(); break;
    case "githubClone": cloned(message.key, message.data); break;
    case "githubProgress": cloneProgress(message.key, message.data); break;
    case "meter": meters.set(message.key, data()); break;
    case "words": drawWords(data()); break;
    case "wordsSeen": if (here) drawCaught(data()); break;
    case "webWatch":
      if (here && !stopped) {
        browserTab(true, false);
        $("web-agent").replaceChildren(svg("bot"), "Agent · " + message.data);
        showPanel("browser");
      }
      break;
    case "webPicked":
      if (here || (sshHost && !message.key)) setInput($("input").value + ($("input").value ? "\n" : "") + "Page element (data): " + message.data + "\n");
      break;
    case "webAgentUrl":
      if (here && !stopped) { agentUrl = message.data; if (agentPage) browserTab(true, false); }
      break;
    case "webUrl": if (here) { $("web-pick").disabled = false; const item = chat(); if (item) item.preview_url = message.data; if (!agentPage && document.activeElement !== $("url")) $("url").value = message.data; } break;
    case "previewLog": if (here) $("serve-log").textContent = ($("serve-log").textContent + message.data).slice(-600); break;
    case "learned": learned.set(message.key, [...(learned.get(message.key) || []), data()]); drawLearn(); break;
    case "habit": habits.set(message.key, data()); drawHabit(); break;
    case "habitPrompt": if (here) { setInput(data()); } break;
    case "branches": if (here) showBranches(data()); break;
    case "pulls": if (here) drawPulls(data()); break;
    case "found": if (message.key === $("find").value) drawFound(data()); break;
    case "unifiedHits": if (here) extraHits(data()); break;
    case "liveCosts": drawLiveCosts(data()); break;
    case "handoffDraft":
      drafts.set(message.key, message.data);
      if (here) setInput(message.data);
      break;
    case "checkpointPlan": if (here) undoResult(data()); break;
    case "gauge": gauges.set(message.key, data()); if (chat()) drawGauge(chat()); break;
    case "limit": if (here) drawLimit(data()); break;
    case "docs": drawDoc(data()); break;
    case "recap": drawRecap(data()); break;
    case "tasks": if (here) openTaskList(data()); break;
    case "voiceState": drawVoice(message.data); break;
    case "voiceText": addDictation(message.data); break;
    case "issues": if (here) { if (!$("board").hidden && !$("issues").open) boardIssues(data()); else drawIssues(data()); } break;
    case "notes": drawNotes(message.key, data()); break;
    case "sshStatus": showSSHStatus(message.key, message.data); break;
    case "files": case "filesFiltered": if (here && $("workspace-files").open) drawWorkspaceFiles(data()); break;
    case "fileImage": case "fileLoaded": case "fileSaved": case "fileError": receiveFile(message); break;
    case "state": takeState(fillState(data(), message.tab)); updatePanelBadges(); break;
    case "prefs":
      model.prefs = data();
      if (!model.prefs.agent_browser && (agentPage || agentUrl)) {
        agentUrl = "";
        browserTab(false, false);
        $("web-agent").replaceChildren(svg("bot"), "Agent");
      }
      applyPrefs(); drawLog(); if ($("settings").open) drawSettings(); if (!$("split-chat").hidden) drawSplitLog(); break;
    case "commandOutput": if (here) commandOutput(message.tab, message.data); break;
    case "chunk": stream(message.key, "agent", message.data, message.tab); break;
    case "thinking": stream(message.key, "thinking", message.data); break;
    case "approval": if (!message.key || here) drawApproval(data()); break;
    // The changes panel shows a refresh by itself.
    case "notice": if (message.data && message.data !== "Open a folder to start." && message.data !== "Refreshed Git diff.") notice(message.data); break;
    case "models": { const next = data(); catalogs.set(next.provider, next); if (chat()?.provider === next.provider) drawPicker(chat()); if (!$("rpanel").hidden && !$("swarm").hidden) drawSwarm(); break; }
    case "commands": if (here) { commands = data(); if ($("found-window").open) drawFound(searchChats); if ($("skills").open) drawSkills(); } break;
    case "mentionResults": if (here && wordAt()?.[1] === lastMentionQuery) { picked = 0; showSuggest(data().map(file => ({ label: file, file }))); } break;
    case "gitBadge": gits.set(message.key, data()); if (here && chat()) drawUnder(chat()); break;
    case "sessions": sessions = data().sessions || []; if ($("palette").open) search(); break;
    case "remoteLog": if (here) remoteText += message.data; break;
    case "remoteDone": if (here) { notice(remoteText.trim().split("\n").at(-1) || "Done"); remoteText = ""; } break;
    case "terminalReady": if (here) { shell(message.key); showShell(); } break;
    case "terminal": shell(message.key).term.write(Uint8Array.from(atob(message.data), c => c.charCodeAt(0))); syncHidden(); break;
    case "terminalExit": { const item = shells.get(message.key); if (item) { item.ro?.disconnect(); item.term.dispose(); item.node.remove(); shells.delete(message.key); } if (here) showTerminal(false); break; }
  }
};
function syncHidden() {
  for (const [key, item] of shells) {
    const hide = key !== model.selected;
    if (item.node.hidden !== hide) item.node.hidden = hide;
  }
}

/* Use the same approval IDs and queue order as the main composer. */
let inbox = [], inboxKey = "", inboxCount = -1;
$("open-inbox").onclick = () => showPanel("inbox");
function drawInbox() {
  const count = inbox.reduce((sum, entry) => sum + entry.count, 0);
  if (inboxCount !== count) {
    inboxCount = count;
    $("open-inbox").replaceChildren(svg("inbox"), count ? "Approvals · " + count : "Approvals");
  }
  if ($("inbox").hidden) return;
  const key = JSON.stringify([inbox, model.projects.map(p => [nameOf(p), projectName(p)])]);
  if (inboxKey === key) return;
  inboxKey = key;
  const rows = [];
  for (const entry of inbox) {
    const item = model.projects.find(p => idOf(p) === entry.chat);
    if (!item) continue;
    const question = entry.question;
    const choices = el("div", { className: "decisions" });
    question.options.forEach((option, at) => choices.append(el("button", {
      className: at ? "" : "primary", textContent: option.label, onclick: () => {
        for (const button of choices.children) button.disabled = true;
        send("approvalDecision", { chat: entry.chat, id: question.id, data: option.value });
      }
    })));
    rows.push(el("article", { className: "panel-card" },
      el("div", { className: "card-top" },
        el("button", { className: "link", title: "Open this chat", onclick: () => select(entry.chat) }, el("strong", { textContent: nameOf(item) })),
        el("small", { textContent: projectName(homeOf(item)) + (entry.count > 1 ? ` · ${entry.count - 1} more after this` : "") })),
      el("pre", { textContent: question.title, tabIndex: 0 }), choices));
  }
  $("inbox").replaceChildren(panelHead("Approvals", "Agents that need your OK before they go on, from every chat."),
    ...(rows.length ? rows : [emptyPanel("inbox", "Nothing to approve", "When an agent asks for permission, you can answer it here or in its chat.")]));
}

let pointsKey = "";
function drawPoints() {
  const item = chat();
  if (!item) return;
  const key = JSON.stringify([idOf(item), item.git_points]);
  if (key === pointsKey) return;
  pointsKey = key;
  const points = [...item.git_points].reverse();
  $("points").replaceChildren(panelHead("Checkpoints", "Vell keeps the state of your files before each of the last 10 messages."),
    ...points.map(point => {
      const name = point.label || point.turn;
      return el("article", { className: "panel-card" },
        el("div", {}, el("small", { textContent: "Before" }), el("strong", { textContent: name, title: name })),
        panelButton("Go back", "undo", () => {
          const draft = $("input").value.trim();
          setInput((draft ? draft + "\n\n" : "") + `Bring the tracked files of this project back to Git commit ${point.oid}, the checkpoint from before "${line(name)}". First show me what would change and wait for my OK.`);
          notice("Send the message and the agent shows what would change first.");
        }, { title: "Write a request to go back into the message box" }),
        el("button", { className: "only", title: "Copy commit ID", ariaLabel: "Copy commit ID", onclick: () => { send("copy", { data: point.oid }); notice("Commit ID copied."); } }, svg("copy")));
    }),
    ...(!points.length ? [emptyPanel("undo", "No checkpoints yet", "The first one appears with your next message. The project needs to be a Git repository with at least one commit, and new files count once Git knows them.")] : []));
}

/* The second composer always targets its displayed chat, independent of selection. */
let splitKey = "", splitFrame = 0, splitGroups = [], splitShown = "", splitOwner = "", splitOptionsKey = "";
const splitDrafts = new Map();
dropdown($("split-select"));
$("split-select").onchange = () => { splitKey = $("split-select").value; drawSplit(); };
$("swap-chat").onclick = () => select(splitKey);
$("split-input").oninput = () => splitDrafts.set(splitKey, $("split-input").value);
$("split-input").onkeydown = event => {
  if (event.isComposing || event.keyCode === 229 || event.key !== "Enter" || event.shiftKey) return;
  if (model.prefs.send_ctrl && !event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  $("split-form").requestSubmit();
};
$("split-form").onsubmit = event => {
  event.preventDefault();
  const data = $("split-input").value.trim();
  if (!data || !splitKey || splitKey === model.selected) return;
  if (new TextEncoder().encode(data).length > 60000) { notice("Shorten the message before sending."); return; }
  const target = model.projects.find(p => idOf(p) === splitKey);
  if (!target) return;
  deliverPrompt(target, data);
  splitDrafts.delete(splitKey);
  $("split-input").value = "";
};
function openSplit(item) {
  if (item && idOf(item) !== model.selected) splitKey = idOf(item);
  const wasOpen = !$("rpanel").hidden && !$("split-chat").hidden;
  showPanel("split-chat");
  if (wasOpen) drawSplit();
}
function scheduleSplit() {
  if (!splitFrame) splitFrame = requestAnimationFrame(() => { splitFrame = 0; if (!$("split-chat").hidden) drawSplitLog(true); });
}
function drawSplit() {
  const others = model.projects.filter(p => idOf(p) !== model.selected);
  for (const id of splitDrafts.keys()) if (!model.projects.some(p => idOf(p) === id)) splitDrafts.delete(id);
  if (splitKey === model.selected) splitKey = splitOwner;
  splitOwner = model.selected;
  if (!others.some(p => idOf(p) === splitKey)) splitKey = others.length ? idOf(others[0]) : "";
  const choice = $("split-select");
  const rows = others.map(p => [idOf(p), projectName(p) + " / " + nameOf(p) + (busy(p) ? " · " + (p.waiting ? "Needs you" : "Working") : "")]);
  const nextOpts = JSON.stringify(rows);
  if (splitOptionsKey !== nextOpts) {
    splitOptionsKey = nextOpts;
    choice.replaceChildren(...rows.map(([value, textContent]) => el("option", { value, textContent })));
  }
  if (choice.value !== splitKey) choice.value = splitKey;
  $("swap-chat").disabled = choice.disabled = $("split-form").hidden = !splitKey;
  const target = others.find(p => idOf(p) === splitKey);
  const sendButton = $("split-form").querySelector("button");
  sendButton.textContent = !busy(target) ? "Send" : queueNext(target) ? "Queue" : "Steer";
  sendButton.title = !busy(target) ? "Send message" : queueNext(target) ? "Send after this turn" : "Steer if available, otherwise queue";
  if (splitShown !== splitKey) $("split-input").value = splitDrafts.get(splitKey) || "";
  drawSplitLog();
}
function drawSplitLog(streaming = false) {
  const item = model.projects.find(p => idOf(p) === splitKey), log = $("split-log");
  const changed = splitShown !== splitKey;
  if (changed) { splitGroups = []; splitShown = splitKey; }
  if (!item) { log.replaceChildren(emptyPanel("second", "No second chat", "Open another chat and follow both side by side here.")); return; }
  const follow = changed || log.scrollHeight - log.clientHeight - log.scrollTop < 80;
  if (streaming && !changed && updateAnswer(item, splitGroups, log, follow, false)) return;
  const next = groupsOf(item);
  next.forEach((group, i) => {
    group.active = busy(item) && !item.waiting && i === next.length - 1;
    drawGroup(group, splitGroups[i], false, item.root, idOf(item));
  });
  if (changed || !next.length || next.length !== splitGroups.length || next.some((g, i) => g.node !== splitGroups[i]?.node)) {
    log.replaceChildren(...next.map(g => g.node));
    if (!next.length) log.append(emptyPanel("chat", "Nothing here yet", "Write the first message for this chat below."));
  }
  splitGroups = next;
  if (follow) log.scrollTop = log.scrollHeight;
}
