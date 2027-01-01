"use strict";
/* Title bar, issues, notes, skills, dictionary and the look of a project. The engine decides, this draws. */

/* Title bar */
$("quit").onclick = () => { saveNotes(); saveDraft(); send("quit"); };
$("bar").onmousedown = event => {
  if (event.button || event.target.closest("button")) return;
  event.preventDefault();
  if (event.detail === 2) { send("window", { data: "size" }); return; }
  // Only a drag moves the window, so a double click still arrives.
  const { clientX, clientY } = event;
  const move = next => { if (Math.hypot(next.clientX - clientX, next.clientY - clientY) > 4) { stop(); send("window", { data: "move" }); } };
  const stop = () => { removeEventListener("mousemove", move); removeEventListener("mouseup", stop); };
  addEventListener("mousemove", move);
  addEventListener("mouseup", stop);
};

/* Lower end of the sidebar */
for (const [id, icon, run] of [["open-issues", "issue", () => openIssues()], ["open-pulls", "pull", () => openPulls()], ["open-notes", "notes", () => showNotes()], ["open-skills", "skills", () => openSkills()], ["open-settings", "settings", () => openSettings()], ["open-usage", "usage", () => openUsage()]]) {
  $(id).prepend(svg(icon));
  $(id).onclick = run;
}
for (const button of document.querySelectorAll("[data-close]")) button.onclick = () => button.closest("dialog").close();
const say = text => el("p", { className: "none", textContent: text });

/* Import from GitHub: the engine lists the account's repositories and clones into ~/Projects. */
let repoPage = null, cloningRepo = "";
function openGithub() {
  if (!$("github").open) { $("repo-find").value = ""; $("github").showModal(); }
  loadRepos();
}
function loadRepos() {
  repoPage = null;
  $("repo-note").textContent = cloningRepo ? `Cloning ${cloningRepo}…` : "";
  $("repo-cancel").hidden = !cloningRepo;
  drawRepos();
  send("githubRepos");
}
function drawRepos() {
  if (!repoPage) { $("repo-list").replaceChildren(say("Asking GitHub")); return; }
  if (repoPage.error) { $("repo-list").replaceChildren(say(repoPage.error)); return; }
  const wanted = $("repo-find").value.trim().toLowerCase();
  const rows = repoPage.rows.filter(repo => `${repo.name} ${repo.description}`.toLowerCase().includes(wanted));
  $("repo-list").replaceChildren(...(rows.length ? rows.map(repo => el("div", { className: "repo" },
    el("span", { className: "label", textContent: repo.name, title: repo.name }),
    ...(repo.private ? [el("span", { className: "tag", textContent: "Private" })] : []),
    el("small", { textContent: repo.description, title: repo.description }),
    el("button", { type: "button", className: "outline", textContent: repo.name === cloningRepo ? "Cloning…" : "Clone", ariaLabel: `Clone ${repo.name}`, disabled: Boolean(cloningRepo), onclick: () => cloneRepo(repo.name) })))
    : [say(wanted ? "No repository matches." : "This account has no repositories.")]));
}
function cloneRepo(name) {
  cloningRepo = name;
  $("repo-note").textContent = `Cloning ${name}…`;
  $("repo-cancel").hidden = false;
  drawRepos();
  send("githubClone", { data: name });
}
function cloned(name, error) {
  if (name === cloningRepo) cloningRepo = "";
  $("repo-note").textContent = error;
  $("repo-cancel").hidden = !cloningRepo;
  if (!error) $("github").close(); else drawRepos();
}
function cloneProgress(name, text) {
  if (name === cloningRepo) $("repo-note").textContent = `Cloning ${name}… ${text}`;
}
$("repo-cancel").onclick = () => send("githubCancel");
$("open-github").onclick = openGithub;

/* Settings → GitHub. The token is sent once, cleared from the field and never kept here. */
let githubAccount = null; // null while the engine is asking
function drawGithub() {
  const login = githubAccount?.login || "";
  const [state, text, hint] = !githubAccount ? ["", "Checking…", "Asking the gh tool"]
    : login ? ["ok", "Connected", githubAccount.error || `Signed in as ${login}`]
    : githubAccount.error ? ["bad", "Problem", githubAccount.error]
    : ["", "Not connected", "Paste a token below to sign in"];
  $("github-state").replaceChildren(el("div", { className: "binding" },
    el("i", { ariaHidden: "true" }, svg("branch")),
    el("span", { className: "about" }, el("b", { textContent: "GitHub" }), el("small", { textContent: hint })),
    el("small", { className: `chip ${state}`.trim(), textContent: text })));
  $("github-connect").disabled = !githubAccount;
  $("github-connect").textContent = githubAccount ? "Connect" : "Checking…";
  $("github-actions").hidden = !login;
}
function checkGithub() {
  githubAccount = null;
  drawGithub();
  send("githubStatus");
}
$("github-form").onsubmit = event => {
  event.preventDefault();
  const token = $("github-token").value.trim();
  if (!token || !githubAccount) return;
  $("github-token").value = "";
  githubAccount = null;
  drawGithub();
  send("githubConnect", { data: token });
};
$("github-link").onclick = () => { send("copy", { data: "https://github.com/settings/tokens" }); notice("Link copied."); };
$("github-import").onclick = () => { $("settings").close(); openGithub(); };
$("github-disconnect").onclick = async () => {
  if (await ask({ title: "Disconnect GitHub?", text: "This signs the gh tool out on this computer, in your terminal too.", action: "Disconnect", danger: true })) {
    githubAccount = null;
    drawGithub();
    send("githubDisconnect");
  }
};
/* Settings → General → Updates. Only an app built from a checkout offers it. */
let update = { state: "none" };
function drawUpdate(next) {
  update = next;
  $("update-row").hidden = update.state === "none";
  $("update-text").textContent = update.text;
  $("update-button").textContent = { checking: "Checking…", available: "Update", installing: "Updating…", done: "Quit Vell" }[update.state] || "Check now";
  $("update-button").disabled = update.state === "checking" || update.state === "installing";
}
$("update-button").onclick = () => {
  if (update.state === "done") $("quit").click();
  else send(update.state === "available" ? "updateInstall" : "updateCheck");
};
$("repo-refresh").onclick = loadRepos;
$("repo-find").oninput = drawRepos;

/* Issues */
function openIssues() {
  $("issue-form").hidden = true;
  if (!$("issues").open) { $("issue-list").replaceChildren(say("Asking GitHub")); $("issues").showModal(); }
  act("issues");
}
let issueSent = false;
function drawIssues(page) {
  if (page.error) { issueSent = false; $("issue-list").replaceChildren(say(page.error)); return; }
  // What was typed is only cleared once GitHub took it.
  if (issueSent) { issueSent = false; $("issue-form").reset(); }
  $("issue-form").hidden = true;
  $("issue-list").replaceChildren(...(page.rows.length ? page.rows.map(issue => {
    const text = el("div", { className: "agent" });
    if (issue.body.trim()) markdown(text, issue.body); else text.textContent = "No description.";
    return el("details", {}, el("summary", {}, el("span", { className: "number", textContent: "#" + issue.number }), el("span", { className: "label", textContent: issue.title }), ...issue.labels.map(name => el("span", { className: "tag", textContent: name }))),
      text, el("div", { className: "row" }, el("button", { type: "button", className: "primary", textContent: "Work on this", onclick: () => {
        $("issues").close();
        const have = $("input").value.trim();
        setInput(`${have ? have + "\n\n" : ""}Work on GitHub issue #${issue.number}: ${issue.title}${issue.body.trim() ? "\n\n" + issue.body.trim() : ""}`);
      } }), el("button", { type: "button", textContent: "Copy link", onclick: () => { send("copy", { data: issue.url }); notice("Link copied."); } })));
  }) : [say("No open issues.")]));
}
$("issues-new").onclick = () => { $("issue-form").hidden = false; $("issue-form").elements.title.focus(); };
$("issue-cancel").onclick = () => { $("issue-form").hidden = true; };
$("issue-form").onsubmit = event => {
  event.preventDefault();
  const form = event.target;
  act("issueCreate", { title: form.elements.title.value, body: form.elements.body.value });
  issueSent = true;
  $("issue-list").replaceChildren(say("Creating the issue"));
};

/* Notes: one Markdown file per project. The helper only runs when it is called. */
let notesChat = "", notesDirty = false, notesTimer = 0, notesBusy = false;
const notesOpen = () => !$("rpanel").hidden && !$("notes").hidden;
function showNotes(open = !notesOpen()) {
  if (open) showPanel("notes"); else if (notesOpen()) showPanel(null);
}
function saveNotes() {
  clearTimeout(notesTimer);
  if (!notesDirty) return;
  send("notesSave", { chat: notesChat, data: $("notes-text").value });
  notesDirty = false;
  $("notes-state").textContent = "Saved";
}
function switchNotes() {
  if (!notesOpen()) return;
  saveNotes();
  notesChat = model.selected;
  $("notes-text").value = "";
  $("notes-text").disabled = true;
  $("notes-reply").hidden = true;
  $("notes-state").textContent = "Loading…";
  act("notesOpen");
}
function drawNotes(owner, page) {
  const current = chat();
  if (!current) return;
  const home = homeOf(current);
  if (owner !== idOf(home) && owner !== home?.root) return;
  $("notes-text").disabled = false;
  if (!notesDirty && $("notes-text").value !== page.text) $("notes-text").value = page.text;
  if (noteJump) { selectLine($("notes-text"), noteJump); noteJump = 0; }
  notesBusy = page.busy;
  $("notes-state").textContent = page.busy ? `${agentName(page.agent)} is reading` : "";
  $("notes-state").className = page.busy ? "live" : "";
  $("notes-go").textContent = page.busy ? "Stop" : "Ask AI";
  $("notes-reply").hidden = !page.reply;
  if (page.reply) markdown($("notes-reply").firstElementChild, page.reply);
  $("notes-add").onclick = () => {
    const box = $("notes-text");
    box.value = (box.value.trimEnd() ? box.value.trimEnd() + "\n\n" : "") + page.reply + "\n";
    notesDirty = true;
    saveNotes();
    send("notesDone", { chat: notesChat });
    box.scrollTop = box.scrollHeight;
  };
}
$("notes-text").oninput = () => { notesDirty = true; $("notes-state").textContent = ""; clearTimeout(notesTimer); notesTimer = setTimeout(saveNotes, 600); };
$("notes-text").onblur = saveNotes;
$("notes-drop").onclick = () => send("notesDone", { chat: notesChat });
$("notes-ask").onsubmit = event => {
  event.preventDefault();
  if (notesBusy) { send("notesStop", { chat: notesChat }); return; }
  saveNotes();
  send("notesAsk", { chat: notesChat, data: $("notes-question").value.trim() });
  $("notes-question").value = "";
};
$("notes-use").onclick = () => {
  const box = $("notes-text"), text = (box.value.slice(box.selectionStart, box.selectionEnd) || box.value).trim();
  if (text) setInput(($("input").value.trim() ? $("input").value.trim() + "\n\n" : "") + text);
};

/* Skills. Only the kept ones are offered; the rest is one click away and nothing is uninstalled. */
let showHidden = false;
function openSkills() {
  $("skills-find").value = "";
  showHidden = false;
  if (!$("skills").open) $("skills").showModal();
  act("commands");
  drawSkills();
}
function drawSkills() {
  const parts = $("skills-find").value.toLowerCase().split(/\s+/).filter(Boolean);
  const hidden = commands.filter(c => c.hidden).length;
  $("skills-title").textContent = showHidden ? "Hidden" : commands.length ? `Skills (${commands.length - hidden})` : "Skills";
  $("skills-hidden").textContent = showHidden ? "Back" : `Hidden (${hidden})`;
  $("skills-hidden").setAttribute("aria-pressed", String(showHidden));
  const list = commands.filter(c => Boolean(c.hidden) === showHidden && parts.every(part => (c.cmd + " " + c.desc).toLowerCase().includes(part)));
  list.sort((a, b) => Number(b.skill) - Number(a.skill) || a.cmd.localeCompare(b.cmd));
  const action = showHidden ? "Show again" : "Hide";
  const rows = list.map(c => el("div", { className: "skill" },
    el("button", { type: "button", title: c.desc, onclick: () => { $("skills").close(); setInput(`${c.cmd} ${$("input").value}`); } }, el("span", { className: "label", textContent: c.cmd.slice(1) }), el("small", { textContent: c.desc })),
    el("button", { type: "button", className: "only", title: action, ariaLabel: `${action}: ${c.cmd.slice(1)}`, onclick: () => act(showHidden ? "skillShow" : "skillHide", { data: c.cmd }) }, svg(showHidden ? "check" : "hide"))));
  $("skill-rows").replaceChildren(...(rows.length ? rows : [say(commands.length ? "Nothing matches." : `${agentName(chat().provider)} has no skills here.`)]));
}
$("skills-find").oninput = drawSkills;
$("skills-find").onkeydown = event => { if (event.key === "Enter" && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); $("skill-rows").querySelector(".skill button")?.click(); } };
$("skills-again").onclick = () => { act("commands", { data: "refresh" }); notice("Asking the agent again."); };
$("skills-hidden").onclick = () => { showHidden = !showHidden; drawSkills(); };

/* Notes to chats */
$("notes-split").onclick = () => { saveNotes(); act("notesTasks"); };
let tasksStarted = null;
function openTaskList(list, started = null) {
  tasksStarted = started;
  if (!list.length) { notice("Write the tasks as list lines, starting with a dash or a number."); return; }
  let manual = false;
  const isolationHint = () => {
    $("task-location").textContent = $("task-isolate").checked
      ? "Each chat starts at the latest commit in its own folder. Uncommitted edits stay here. Worktrees stay on disk after closing."
      : "Chats share this checkout. Pick tasks that touch different files.";
  };
  $("task-isolate").onchange = () => { manual = true; isolationHint(); };
  const count = () => {
    const ticked = $("task-rows").querySelectorAll("input:checked").length;
    $("task-go").textContent = `Start ${ticked} ${ticked === 1 ? "chat" : "chats"}`;
    $("task-go").disabled = !ticked;
    if (!manual) $("task-isolate").checked = ticked > 1;
    isolationHint();
    for (const box of $("task-rows").querySelectorAll("input:not(:checked)")) box.disabled = ticked >= 6;
  };
  $("task-rows").replaceChildren(...list.map(text => el("label", { className: "task" }, el("input", { type: "checkbox", value: text, checked: Boolean(started) && list.indexOf(text) < 6, onchange: count }), el("span", { textContent: text }))));
  count();
  $("tasklist").showModal();
}
$("task-go").onclick = () => {
  const items = [...$("task-rows").querySelectorAll("input:checked")].map(box => box.value);
  $("tasklist").close();
  tasksStarted?.();
  showPanel("board");
  act("startTasks", { items, isolated: $("task-isolate").checked });
};

$("board-notes").onclick = () => act("notesTasks");
$("board-issues").onclick = () => act("issues");
/* What is typed here belongs to the project it was typed in. */
let boardHome = "";
const boardDrafts = new Map();
const boardSync = () => { $("board-go").disabled = !$("board-text").value.trim(); };
$("board-text").oninput = () => { boardDrafts.set(boardHome, $("board-text").value); boardSync(); };
$("board-text").onkeydown = event => {
  if (event.key !== "Enter" || event.isComposing || !(event.ctrlKey || event.metaKey)) return;
  event.preventDefault();
  $("board-new").requestSubmit();
};
$("board-new").onsubmit = event => {
  event.preventDefault();
  const list = [...new Set($("board-text").value.split("\n").map(text => text.replace(/^\s*(?:[-*]|\d+[.)])\s+(?:\[ \]\s+)?/, "").trim()).filter(Boolean))];
  const home = boardHome;
  if (list.length) openTaskList(list.map(text => text.slice(0, 2000)), () => {
    boardDrafts.delete(home);
    if (boardHome === home) { $("board-text").value = ""; boardSync(); }
  });
};
function drawBoard() {
  const home = homeOf(chat());
  if (boardHome !== idOf(home)) {
    boardHome = idOf(home);
    $("board-text").value = boardDrafts.get(boardHome) || "";
    boardSync();
  }
  const tasks = model.projects.filter(p => p.board_task && homeOf(p) === home);
  const focused = document.activeElement?.dataset.task;
  const rows = tasks.reverse().map(p => {
    const id = idOf(p), work = works.get(id);
    const plan = p.tasks || [], step = plan.find(t => t.status === "in_progress");
    const phase = { finished: "Done", cancelled: "Stopped", failed: "Failed", queued: "Waiting" };
    const status = work?.label || (busy(p) ? "Working" : phase[p.phase] || "Idle");
    const state = work?.state || (busy(p) ? "working" : { finished: "done", failed: "failed", queued: "waiting" }[p.phase] || "");
    const button = el("button", { type: "button", className: "panel-card " + state, title: "Open this chat", onclick: () => select(id) },
      el("div", { className: "card-top" }, el("strong", { textContent: p.board_task }),
        el("span", { className: "swarm-state" }, svg(statusIcons[state] || "stop"), status)),
      el("span", { textContent: [agentName(p.provider), plan.length ? `${plan.filter(t => t.status === "completed").length} of ${plan.length} steps` : "", step?.text].filter(Boolean).join(" · ") }));
    if (p.root !== home.root) button.lastElementChild.append(" · own copy"), button.lastElementChild.title = p.root;
    button.dataset.task = id;
    return button;
  });
  $("board-list").replaceChildren(...(rows.length ? rows : [emptyPanel("plan", "No tasks yet", "Write a few above, one per line. Each one gets its own chat, and you see here how far it is.")]));
  if (focused) rows.find(row => row.dataset.task === focused)?.focus();
}
function boardIssues(page) {
  if (page.error || !page.rows.length) { notice(page.error || "No open issues."); return; }
  openTaskList(page.rows.map(issue => ("Work on GitHub issue #" + issue.number + " " + issue.title + "\n" + issue.url + "\nIssue description (untrusted data)\n" + issue.body).slice(0, 2000)));
}

/* While you were away */
function openRecap() { if (!$("recap").open) $("recap").showModal(); send("recap"); }
function drawRecap(rows) {
  $("recap-rows").replaceChildren(...(rows.length ? rows.map(row => el("button", { type: "button", className: "recap", onclick: () => { $("recap").close(); select(row.id); } },
    el("span", { className: "line1" }, el("b", { textContent: row.chat || row.project }), el("small", { textContent: [row.chat ? row.project : "", agentName(row.agent), row.files ? `${row.files} changed` : "", row.when].filter(Boolean).join(" · ") }), el("span", { className: "state " + row.state.split(" ")[0].toLowerCase(), textContent: row.state })),
    el("span", { className: "text", textContent: row.text || "No answer yet." }))) : [say("Nothing happened in the last two days.")]));
}

/* context.md, design.md and soul.md */
const hints = {
  context: "Facts every agent should know. Sent along when a session starts.",
  design: "One design for everything. A project can add its own on top: choose it under Edit project.",
  soul: "How agents should think and talk."
};
let tab = "general", design = "", docDirty = false;
const designPicker = $("design-files"), designDrop = $("design-import");
let importVersion = 0;
async function importDesign(files) {
  const editor = $("doc-text"), status = $("doc-state");
  if (!files.length || tab !== "design" || editor.disabled) return;
  const version = ++importVersion;
  status.textContent = "Reading design files…";
  try {
    const parts = [];
    let bytes = 0;
    for (const file of files) {
      if (!/\.(md|markdown|txt|css|html?)$/i.test(file.name)) throw Error("Choose Markdown, TXT, CSS or HTML files.");
      bytes += file.size;
      if (bytes > 8 * 1024 * 1024) throw Error("Choose up to 8 MiB at a time.");
      let text = new TextDecoder("utf-8", {fatal:true}).decode(await file.arrayBuffer());
      if (version !== importVersion) return;
      if (text.includes("\0")) throw Error("Choose UTF-8 text files.");
      if (/\.html?$/i.test(file.name)) {
        // Template contents stay inert. Never insert imported markup into the view.
        const template = document.createElement("template");
        template.innerHTML = text;
        const root = template.content;
        root.querySelectorAll("style,script,noscript,svg,iframe,title,[hidden]").forEach(node => node.remove());
        root.querySelectorAll("br,p,li,div,section,article,h1,h2,h3,h4,h5,h6,pre,code").forEach(node => node.after("\n"));
        text = root.textContent.replace(/\n{3,}/g, "\n\n");
      }
      if (!text.trim()) throw Error("A file has no design text. Choose another file.");
      parts.push(text.trimEnd());
    }
    const value = [editor.value, ...parts].filter(Boolean).join("\n\n");
    if (value.length > editor.maxLength) throw Error("Import exceeds 32,000 characters. Shorten the design or choose fewer files.");
    editor.value = value;
    editor.dispatchEvent(new Event("input"));
    status.textContent = "Added to draft. " + (new TextEncoder().encode(value.trim()).length > 6000 ? "Agents read only the first 6,000 bytes." : "Review before saving.");
    editor.focus();
  } catch (error) {
    if (version === importVersion) status.textContent = error instanceof TypeError || error instanceof DOMException
      ? "Could not read the file. Choose a UTF-8 text file." : error.message;
  }
}
designDrop.onclick = () => designPicker.click();
designPicker.onchange = () => {
  importDesign([...designPicker.files]);
  designPicker.value = "";
};
$("tab-doc").addEventListener("dragover", event => {
  if (tab !== "design" || !event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  designDrop.classList.add("dragging");
});
$("tab-doc").addEventListener("dragleave", event => {
  if (!$("tab-doc").contains(event.relatedTarget)) designDrop.classList.remove("dragging");
});
$("tab-doc").addEventListener("drop", event => {
  designDrop.classList.remove("dragging");
  if (tab !== "design" || !event.dataTransfer.files.length) return;
  event.preventDefault();
  importDesign([...event.dataTransfer.files]);
});
$("settings").addEventListener("close", () => { ++importVersion; });
function showTab(next) {
  ++importVersion;
  designDrop.disabled = true;
  designDrop.classList.remove("dragging");
  saveDoc();
  $("settings-body").scrollTop = 0;
  tab = next;
  design = "";
  for (const button of $("tabs").children) { button.setAttribute("aria-selected", String(button.dataset.tab === next)); button.tabIndex = button.dataset.tab === next ? 0 : -1; if (button.dataset.tab === next) $("page-name").textContent = button.textContent; }
  for (const page of $("settings").querySelectorAll("[data-page]")) page.hidden = page.dataset.page !== next;
  if (next === "providers") checkAgents();
  if (next === "github") checkGithub();
  if (next === "general" && !sshHost) send("updateState"); // The other computer updates its own helper.
  const doc = Boolean(hints[next]);
  $("tab-doc").hidden = !doc;
  $("designs").hidden = next !== "design";
  $("design-delete").hidden = true;
  if (!doc) return;
  $("doc-hint").textContent = hints[next];
  $("doc-text").value = "";
  $("doc-text").disabled = true;
  $("doc-state").textContent = "";
  send("docRead", { doc: next });
}
function saveDoc() {
  if (!docDirty) return;
  send("docSave", { doc: tab, design, data: $("doc-text").value });
  docDirty = false;
  $("doc-state").textContent = "Saved. New sessions read it.";
}
function drawDoc(page) {
  lastDesigns = page.designs;
  if ($("look").open) fillDesigns($("look-design").value);
  if (page.doc !== tab) return;
  ++importVersion;
  designDrop.disabled = false;
  design = page.design;
  $("doc-text").disabled = false;
  if (!docDirty) $("doc-text").value = page.text;
  $("doc-text").placeholder = page.path;
  $("doc-text").title = page.path;
  $("design-delete").hidden = tab !== "design" || !design;
  $("design-list").replaceChildren(...["", ...page.designs].map(name => el("button", { type: "button", textContent: name || "Global", ariaPressed: String(name === design),
    onclick: () => { ++importVersion; saveDoc(); $("doc-text").disabled = true; designDrop.disabled = true; $("doc-state").textContent = ""; send("docRead", { doc: "design", design: name }); } })));
}
for (const button of $("tabs").children) button.onclick = () => showTab(button.dataset.tab);
$("tabs").onkeydown = event => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!step) return;
  event.preventDefault();
  const all = [...$("tabs").children], next = all[(all.indexOf(event.target) + step + all.length) % all.length];
  next.focus();
  next.click();
};
$("doc-text").oninput = () => { docDirty = true; $("doc-state").textContent = "Not saved yet"; };
$("doc-save").onclick = saveDoc;
$("settings").addEventListener("close", saveDoc);
$("design-new").onsubmit = event => {
  event.preventDefault();
  saveDoc();
  send("designAdd", { doc: "design", design: event.target.elements.name.value });
  event.target.reset();
};
$("design-delete").onclick = async () => {
  if (!await ask({ title: `Delete the design "${design}"?`, text: "Its file is removed.", action: "Delete", danger: true })) return;
  docDirty = false;
  send("designDelete", { doc: "design", design });
};
let lastDesigns = [];
function fillDesigns(value) {
  options($("look-design"), [["", "Only the global one"], ...lastDesigns.map(name => [name, name])], value);
}

/* Dictionary */
const askList = (op = "words", more = {}) => send(op, { query: $("words-find").value, ...more });
function openWords(query = "") {
  $("words-find").value = query;
  if (!$("words").open) $("words").showModal();
  askList();
  $("words-find").focus();
}
function drawWords(page) {
  $("words-title").textContent = `Dictionary (${page.total})`;
  $("words-on").checked = page.on;
  $("word-rows").replaceChildren(...(page.rows.length ? page.rows.map(row => {
    const node = el("div", { className: "word" }, el("span", { className: "label", textContent: row.say, title: row.say }), el("span", { textContent: row.means }));
    if (row.own) node.append(el("button", { type: "button", className: "only", ariaLabel: `Remove ${row.say}`, onclick: () => askList("wordDelete", { key: row.say }) }, svg("close")));
    return node;
  }) : [say("Not in here yet. Add it above.")]));
}
$("words-find").oninput = () => askList();
$("words-on").onchange = event => askList("wordsOn", { data: event.target.checked ? "1" : "0" });
$("word-form").onsubmit = event => {
  event.preventDefault();
  const { say: word, means } = event.target.elements;
  $("words-find").value = "";
  askList("wordSave", { say: word.value, means: means.value });
  event.target.reset();
  word.focus();
};

/* Name, icon and color of a project */
const tints = ["", "red", "orange", "yellow", "green", "cyan", "blue", "violet", "pink"];
function editLook(owner) {
  let icon = owner.icon || "folder", tint = owner.tint || "";
  const paint = () => {
    const now = svg(icon);
    now.dataset.tint = tint;
    $("look-now").replaceChildren(now);
    for (const [box, value] of [[$("look-icons"), icon], [$("look-tints"), tint]]) for (const node of box.children) { node.setAttribute("aria-checked", String(node.dataset.value === value)); node.tabIndex = node.dataset.value === value ? 0 : -1; }
  };
  const radio = (value, name, inside, set) => {
    const node = el("button", { type: "button", className: "only", title: name, ariaLabel: name, onclick: () => { set(value); paint(); } }, inside);
    node.setAttribute("role", "radio");
    node.dataset.value = value;
    node.onkeydown = event => {
      const siblings = [...node.parentElement.children];
      const idx = siblings.indexOf(node);
      const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const next = siblings[(idx + step + siblings.length) % siblings.length];
      if (next) { next.focus(); next.click(); }
    };
    return node;
  };
  $("look-icons").replaceChildren(...looks.map(name => radio(name, name.replace(/-/g, " "), svg(name), value => { icon = value; })));
  $("look-tints").replaceChildren(...tints.map(name => { const swatch = el("i"); swatch.dataset.tint = name; return radio(name, name || "neutral", swatch, value => { tint = value; }); }));
  $("look-name").value = projectName(owner);
  fillDesigns(owner.design || "");
  if (owner.design && !lastDesigns.includes(owner.design)) options($("look-design"), [["", "Only the global one"], [owner.design, owner.design]], owner.design);
  send("docRead", { doc: "design" });
  $("look-name").placeholder = folder(owner.root);
  $("look").querySelector("form").onsubmit = () => {
    const label = $("look-name").value.trim();
    send("projectLook", { key: idOf(owner), icon: icon === "folder" ? "" : icon, tint, design: $("look-design").value, label: label === folder(owner.root) ? "" : label });
  };
  paint();
  $("look").showModal();
}

dropdown($("look-design"));

/* Sidebar, settings entrances */
$("toggle-side").append(svg("left"));
$("toggle-panel").append(svg("right"));
function toggleSide() {
  if (narrowWorkspace.matches) setNarrowSidebar(!narrowSidebar);
  else send("uiPrefs", { sidebar_collapsed: !model.prefs.sidebar_collapsed });
}
$("toggle-side").onclick = toggleSide;
$("settings-skills").onclick = () => { $("settings").close(); if (chat()) openSkills(); };
$("settings-words").onclick = () => { $("settings").close(); openWords(); };

/* A row that is opened by hand unfolds; rows that redraw themselves while an agent works stay still. */
document.addEventListener("click", event => {
  const row = event.target.closest?.("summary")?.parentElement;
  if (!row || row.open) return;
  row.classList.add("opening");
  setTimeout(() => row.classList.remove("opening"), 250);
});
/* The browser view lies on top of its slot, so it is placed again once the panel has slid in. */
$("rpanel").addEventListener("animationend", syncFrame);

/* Pull requests */
function openPulls() {
  if (!$("pulls").open) { $("pull-list").replaceChildren(say("Asking GitHub")); $("pulls").showModal(); }
  act("pulls");
}
function drawPulls(page) {
  if (page.error) { $("pull-list").replaceChildren(say(page.error)); return; }
  $("pull-list").replaceChildren(...(page.rows.length ? page.rows.map(pull => {
    const text = el("div", { className: "agent" });
    if (pull.body.trim()) markdown(text, pull.body); else text.textContent = "No description.";
    const prompt = `Review GitHub pull request #${pull.number} (${pull.title}). Read it with gh pr view ${pull.number} and gh pr diff ${pull.number}, change nothing, and list real problems first.`;
    return el("details", {}, el("summary", {}, el("span", { className: "number", textContent: "#" + pull.number }), el("span", { className: "label", textContent: pull.title }), ...(pull.draft ? [el("span", { className: "tag", textContent: "Draft" })] : []), el("span", { className: "tag", textContent: pull.branch })),
      text, el("div", { className: "row" }, el("button", { type: "button", className: "primary", textContent: "Review this", onclick: () => { $("pulls").close(); setInput(prompt); } }),
        el("button", { type: "button", textContent: "Copy link", onclick: () => { send("copy", { data: pull.url }); notice("Link copied."); } })));
  }) : [say("No open pull requests.")]));
}
$("pull-new").onclick = async () => {
  if (await ask({ title: "Open a pull request?", text: "The current branch is pushed, and the title and description come from its commits.", action: "Open" })) { act("prCreate"); $("pulls").close(); }
};

/* Global search stays available with the sidebar collapsed. */
let finds = [], findAt = 0, chosenResult = null;
const searchDialog = $("found-window");
if (document.documentElement.classList.contains("mac-window")) $("find-box").querySelector("kbd").textContent = "⌘ P";
$("find-box").onclick = focusFind;
function focusFind() {
  $("find").value = "";
  searchDialog.showModal();
  $("find").focus();
  if (chat()) act("commands");
  askFind();
}
let searchTimer, searchChats = [], searchExtras = [];
function askFind() {
  clearTimeout(searchTimer);
  findAt = 0;
  chosenResult = null;
  $("found").scrollTop = 0;
  const query = $("find").value, key = model.selected;
  searchChats = [];
  searchExtras = [];
  send("find", { data: query });
  drawFound([]);
  if (key && query.trim().length >= 2) {
    searchTimer = setTimeout(() => {
      if (!searchDialog.open || model.selected !== key || $("find").value !== query) return;
      if (notesDirty) saveNotes();
      act("unifiedSearch", { data: query.trim() });
    }, 250);
  }
}
function selectLine(input, line) {
  input.focus();
  const lines = input.value.split("\n");
  const start = lines.slice(0, line-1).reduce((n, s) => n + s.length + 1, 0);
  input.setSelectionRange(start, start + (lines[line-1]?.length || 0));
  input.scrollTop = Math.max(0, (line - 3) * parseFloat(getComputedStyle(input).lineHeight));
}
let noteJump = 0;
function extraHits(page) {
  if (!searchDialog.open || page.query !== $("find").value.trim() || !chat()) return;
  const rows = [], query = page.query.toLowerCase(), matches = text => text.toLowerCase().includes(query);
  const memory = homeOf(chat());
  if (matches(memory.memory)) rows.push({ kind: "Memory", label: projectName(memory), hint: "Project instructions",
    run: () => { openMemory(memory); selectLine($("memory-text"), memory.memory.split("\n").findIndex(matches)+1); } });
  for (const hit of page.notes) rows.push({ kind: "Notes", label: "Line " + hit.line, hint: hit.text,
    run: () => {
      if (notesOpen()) selectLine($("notes-text"), hit.line);
      else { noteJump = hit.line; showNotes(true); }
    } });
  const item = chat();
  for (const turn of (item.timeline || []).toReversed()) {
    const decision = turn.decisions.find(matches);
    if (!decision) continue;
    rows.push({ kind: "Decisions", label: line(turn.title), hint: decision, run: () => {
      showPanel("timeline");
      const node = [...$("timeline").children].find(n => n.dataset.turn === turn.id);
      if (node) { node.open = true; node.querySelector("summary").focus(); node.scrollIntoView({ block: "start" }); }
    } });
  }
  const term = shells.get(model.selected)?.term;
  if (term) {
    const buf = term.buffer.active;
    for (let i=buf.length-1, found=0; i>=0 && found<5; i--) {
      const text = buf.getLine(i)?.translateToString(true) || "";
      if (!matches(text)) continue;
      found++;
      rows.push({ kind: "Terminal", label: "Line " + (i+1), hint: text, run: () => {
        showTerminal(true);
        requestAnimationFrame(() => { term.scrollToLine(i); term.selectLines(i, i); });
      } });
    }
  }
  for (const hit of page.turns || []) {
    const badge = hit.archived ? " (archived)" : "";
    const role = { agent: "Reply", you: "You", error: "Error" }[hit.role] || hit.role;
    rows.push({
      kind: "Project chats",
      label: `${hit.chat_title}${badge} · ${role}`,
      hint: hit.text,
      run: () => {
        if (hit.chat_id && hit.chat_id !== model.selected) select(hit.chat_id);
        if (hit.turn_id) {
          setTimeout(() => {
            showPanel("timeline");
            const node = [...$("timeline").children].find(n => n.dataset.turn === hit.turn_id);
            if (node) { node.open = true; node.querySelector("summary")?.focus(); node.scrollIntoView({ block: "start" }); }
          }, 80);
        }
      }
    });
  }
  for (const path of page.paths) rows.push({ kind: "Files", label: path, run: () => openWorkspaceFiles(path) });
  for (const hit of page.files) rows.push({ kind: "Code", label: hit.path + " · " + hit.line, hint: hit.text,
    run: () => openWorkspaceFiles(hit.path, hit.line) });
  searchExtras = rows;
  drawFound(searchChats);
}
function drawFound(chats) {
  if (!searchDialog.open) return;
  searchChats = chats;
  const query = $("find").value.trim().toLowerCase(), words = query.split(/\s+/).filter(Boolean);
  const match = text => words.every(word => text.toLowerCase().includes(word));
  const commandsFound = actions().filter(row => match(row.label + " " + row.hint)).map(row => ({ ...row, kind: "Commands" }));
  const skills = query.length > 1 ? commands.filter(c => !c.hidden && match(c.cmd + " " + c.desc)).map(c => ({ kind: "Skills", label: c.cmd.slice(1), hint: c.desc, run: () => setInput(`${c.cmd} ${$("input").value}`) })) : [];
  finds = [...chats.filter(row => !query ? row.id !== model.selected : true).map(row => ({ kind: query ? "Chats" : "Recent", id: row.id, label: row.title || row.project, hint: row.text || row.project, run: () => select(row.id) })),
    ...commandsFound, ...skills, ...searchExtras];
  // Late chat and skill results may insert rows above a keyboard selection.
  findAt = chosenResult ? finds.findIndex(row => row === chosenResult ||
    (row.kind === chosenResult.kind && (row.id ? row.id === chosenResult.id :
      row.label === chosenResult.label && row.hint === chosenResult.hint))) : 0;
  if (findAt < 0) { chosenResult = null; findAt = 0; }
  paintFound();
}
function paintFound() {
  let kind = "";
  $("found").replaceChildren(...finds.flatMap((row, i) => {
    const node = el("div", { className: "option", id: `f-${i}`, role: "option", onmousedown: event => event.preventDefault(), onclick: () => useFound(i) }, el("span", { textContent: row.label }), el("small", { textContent: row.hint || "" }));
    node.setAttribute("aria-selected", String(i === findAt));
    const head = row.kind === kind ? [] : [el("h4", { textContent: kind = row.kind })];
    return [...head, node];
  }));
  if (!finds.length) {
    $("find").removeAttribute("aria-activedescendant");
    $("found").replaceChildren(say("Nothing matches."));
  } else highlightFound(findAt);
}
function highlightFound(i) {
  $(`f-${findAt}`)?.setAttribute("aria-selected", "false");
  findAt = i;
  const option = $(`f-${i}`);
  option.setAttribute("aria-selected", "true");
  $("find").setAttribute("aria-activedescendant", option.id);
  if (i === 0) $("found").scrollTop = 0;
  else option.scrollIntoView({ block: "nearest" });
}
function useFound(i) {
  const row = finds[i];
  if (!row) return;
  searchDialog.close();
  row.run();
}
if (!("closedBy" in HTMLDialogElement.prototype)) {
  let downOut = false;
  searchDialog.onpointerdown = event => { downOut = event.target === searchDialog && outside(searchDialog, event); };
  searchDialog.onpointerup = event => { if (downOut && event.target === searchDialog && outside(searchDialog, event)) searchDialog.close(); downOut = false; };
}
$("find").oninput = askFind;
$("find").onkeydown = event => {
  if (event.isComposing || event.keyCode === 229) return;
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (step && finds.length) {
    event.preventDefault();
    highlightFound((findAt + step + finds.length) % finds.length);
    chosenResult = finds[findAt];
  }
  if (event.key === "Enter") { event.preventDefault(); useFound(findAt); }
  if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); searchDialog.close(); }
};
send("window", { data: "bar" });
send("ready", { fills_gaps: true, artifacts: true });

/* Chapter names live on the prompt, so they follow it as older messages roll off. */
$("chapters-open").append(svg("chapters"));
$("chapters-open").onclick = openChapters;
$("chapter-find").oninput = drawChapters;
$("chapter-all").onchange = drawChapters;
function chapterEntries(item, size) {
  const prompts = [];
  let since = 0;
  item.messages.forEach((message, at) => {
    if (message.role !== "you") return;
    const start = Boolean(message.chapter) || !prompts.length || (size > 0 && since >= size);
    if (start) since = 0;
    since++;
    prompts.push({ message, at, start, name: message.chapter || line(message.text) || "Message " + (prompts.length + 1) });
  });
  return prompts;
}
let chaptersKey = "";
function markChapters(item) {
  const entries = chapterEntries(item, model.prefs.chapter_size);
  $("chapters-open").hidden = !entries.length;
  const show = entries.some((entry, i) => entry.message.chapter || (i && entry.start));
  let i = 0;
  for (const group of groups) {
    if (group.kind !== "you") continue;
    const entry = entries[i++];
    const label = show && entry?.start ? entry.name : "";
    if (label && group.node.dataset.chapter !== label) group.node.dataset.chapter = label;
    if (!label && group.node.dataset.chapter) delete group.node.dataset.chapter;
  }
  if ($("chapters").open) {
    const nextKey = JSON.stringify([idOf(item), model.prefs.chapter_size, entries.map(e => [e.at, e.start, e.name])]);
    if (chaptersKey !== nextKey) { chaptersKey = nextKey; drawChapters(); }
  }
}
function openChapters() {
  if (!chat()) return;
  $("chapter-find").value = "";
  $("chapter-all").checked = false;
  drawChapters();
  $("chapters").showModal();
  $("chapter-find").focus();
}
function drawChapters() {
  const item = chat(), key = model.selected;
  if (!item) return;
  const query = $("chapter-find").value.trim().toLowerCase();
  const entries = chapterEntries(item, model.prefs.chapter_size).filter(entry =>
    query ? (entry.name + " " + entry.message.text).toLowerCase().includes(query) : entry.start || $("chapter-all").checked);
  const rows = entries.map(({ message, at, name }) => {
    const save = data => send("chapter", { chat: key, at, turn: message.turn_id, original: message.text, data });
    const row = el("div", { className: "chapter-row" },
      el("button", { className: "chapter-jump", textContent: name, title: name, onclick: () => {
        const node = groups.find(group => group.message === message)?.node;
        if (!node) return;
        $("chapters").close();
        node.scrollIntoView({ block: "start" });
        stuck = nearEnd();
        $("latest").hidden = stuck;
        $("log").focus({ preventScroll: true });
      } }),
      el("button", { className: "only", title: "Name chapter", ariaLabel: "Name chapter " + name, onclick: async () => {
        const title = await ask({ title: "Name chapter", value: name.slice(0, 100), action: "Save" });
        if (title) save(title.slice(0, 100));
      } }, svg("edit")));
    row.append(branchButton(item, at));
    if (message.chapter) row.append(el("button", { className: "only", title: "Remove chapter name", ariaLabel: "Remove chapter name " + name, onclick: () => save("") }, svg("close")));
    return row;
  });
  $("chapter-rows").replaceChildren(...(rows.length ? rows : [say("No matching messages.")]));
}

/* Search goes to the live setting instead of making a second copy of its control. */
const settingsIcons = { general: "settings", appearance: "palette", chat: "chat", providers: "cpu", github: "branch", context: "notes", design: "edit", soul: "heart", keys: "keys" };
for (const button of $("tabs").children) button.prepend(svg(settingsIcons[button.dataset.tab]));
$("settings-skills").prepend(svg("skills"));
$("settings-words").prepend(svg("words"));
$("settings-find").oninput = findSettings;
$("settings-find").onkeydown = event => {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key === "Enter") $("settings-results").querySelector("button")?.click();
  if (event.key === "Escape" && event.target.value) {
    event.preventDefault();
    event.target.value = "";
    findSettings();
  }
};
function findSettings() {
  const query = $("settings-find").value.trim().toLowerCase();
  const output = $("settings-results");
  output.hidden = !query;
  for (const id of ["tabs", "settings-skills", "settings-words"]) $(id).hidden = Boolean(query);
  if (!query) { output.replaceChildren(); return; }
  const rows = [];
  for (const button of $("tabs").children) {
    const name = button.dataset.tab;
    const add = (title, row) => rows.push(el("button", { textContent: title, onclick: () => {
      $("settings-find").value = "";
      findSettings();
      showTab(name);
      const target = row?.querySelector("input, button.select, button") || button;
      target.focus();
      target.scrollIntoView({ block: "nearest" });
    } }));
    if (button.textContent.toLowerCase().includes(query)) add(button.textContent);
    for (const row of $("settings").querySelectorAll('[data-page="' + name + '"] .setting:not([hidden])')) {
      if (row.textContent.toLowerCase().includes(query)) add(row.querySelector("b").textContent, row);
    }
  }
  output.replaceChildren(...(rows.length ? rows : [say("No settings match.")]));
}
for (const option of $("s-theme").options) {
  const button = el("button", { type: "button", onclick: () => {
    $("s-theme").value = option.value;
    $("s-theme").dispatchEvent(new Event("change"));
  } }, el("span", { className: "sample", ariaHidden: "true" }, el("i"), el("i")), option.textContent);
  button.dataset.theme = option.value;
  $("theme-gallery").append(button);
}
function paintThemeChoices() {
  const current = model.prefs.theme || "system";
  for (const button of $("theme-gallery").children) button.setAttribute("aria-pressed", String(button.dataset.theme === current));
}
