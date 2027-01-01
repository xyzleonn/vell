"use strict";
/* Chats, conversation and composer. Rule of this view: nothing new gets a permanent
   button. It goes into the command list (panels.js) first. */

const $ = id => document.getElementById(id);
const send = (op, fields = {}) => {
  const message = { op, ...fields };
  if (window.webkit?.messageHandlers?.blood) return window.webkit.messageHandlers.blood.postMessage(message);
  // WebKitGTK exposes the native handler only in the main frame's isolated world.
  document.documentElement.setAttribute("data-vell-command", JSON.stringify(message));
  document.dispatchEvent(new Event("vell-command"));
};
const agents = { codex: "Codex", claude: "Claude Code", cursor: "Grok Build", opencode: "OpenCode", antigravity: "Antigravity", gemini: "Gemini CLI" };
const efforts = { codex: ["low", "medium", "high", "xhigh"], claude: ["low", "medium", "high", "max"], antigravity: ["low", "medium", "high", "xhigh", "max"] };

let model = { projects: [], selected: "", prefs: {}, bindings: [] };
let shown = "";            // the chat on screen
let commands = [];         // the project's own / commands and skills
let approval = null;
const catalogs = new Map();
const statusIcons = { input: "inbox", working: "loading", waiting: "clock", done: "check", failed: "alert" };
const drafts = new Map();
const habits = new Map();  // chat -> a request worth making a skill of
const learned = new Map(); // chat -> words waiting for a yes before they are saved
const gits = new Map();    // chat -> branch and uncommitted count
const files = new Map();   // chat -> attachments for the next message

const idOf = item => item.id || item.root;
/* Arrows that move a text caret are typing, not navigating. */
const keyboardRing = on => document.documentElement.toggleAttribute("data-keys", on);
addEventListener("keydown", event => { if (event.key === "Tab" || (event.key.startsWith("Arrow") && !event.target.closest?.("input, textarea, [contenteditable]"))) keyboardRing(true); }, true);
addEventListener("pointerdown", () => keyboardRing(false), true);
const chat = () => model.projects.find(item => idOf(item) === model.selected);
const act = (op, fields = {}) => send(op, { chat: model.selected, ...fields });
const folder = path => path.split("/").filter(Boolean).at(-1) || path;
/* Notes from the app itself do not make a conversation. */
const begun = item => Boolean(item?.messages?.some(m => m.role !== "status"));
const nameOf = item => item.title || (begun(item) ? folder(item.root) : "New chat");
const homeOf = item => model.projects.find(p => idOf(p) === (item?.parent || idOf(item))) || item;
const projectName = item => homeOf(item)?.label || folder(item.root);
const lookOf = item => { const node = svg(homeOf(item)?.icon || "folder"); if (homeOf(item)?.tint) node.dataset.tint = homeOf(item).tint; return node; };
const agentName = id => agents[id] || model.bindings?.find(b => "api:" + b.id === id)?.label || id;
const busy = item => Boolean(item?.running);
const can = (item, what) => item?.capabilities?.[what] !== false;

let noticeTimer = 0;
function notice(text) {
  const node = $("notice");
  node.textContent = text;
  node.hidden = !text;
  if (text) { try { node.showPopover?.(); } catch {} }
  else { try { node.hidePopover?.(); } catch {} }
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    node.hidden = true;
    try { node.hidePopover?.(); } catch {}
  }, Math.max(5000, text.length * 90));
}

const copyTimers = new WeakMap();
function copyContent(button, data) {
  send("copy", { data });
  button.textContent = "Copied";
  clearTimeout(copyTimers.get(button));
  copyTimers.set(button, setTimeout(() => { button.textContent = "Copy"; }, 1600));
  notice("Copied");
}

/* Sidebar */
let sideKey = "", sideSelection = "";
const foldedProjects = new Set();
const visibleChats = new Map();
/* What a chat is doing is decided in usage.blood; here the seconds only count on. */
const works = new Map();
let hasTimedWork = false;
function setWorks(list) {
  const now = performance.now(), active = new Set();
  hasTimedWork = false;
  for (const work of list) {
    active.add(work.id);
    if (work.timed) hasTimedWork = true;
    const previous = works.get(work.id);
    const start = now - work.secs * 1000;
    // Whole-second provider samples should not rewind the clock on each render.
    const same = previous?.timed && work.turn_id && previous.turn_id === work.turn_id;
    works.set(work.id, { ...work, from: same ? Math.min(previous.from, start) : start });
  }
  for (const key of works.keys()) if (!active.has(key)) works.delete(key);
}
function elapsed(work, now = performance.now()) {
  if (!work?.timed) return "";
  const secs = Math.max(0, Math.floor((now - work.from) / 1000)), minutes = Math.floor(secs / 60);
  return secs < 60 ? secs + "s" : minutes < 60 ? minutes + "m " + String(secs % 60).padStart(2, "0") + "s"
    : Math.floor(minutes / 60) + "h " + minutes % 60 + "m";
}
function tickWork() {
  if (document.hidden) return;
  if (presence && !$("think").hidden) paintPresence();
  if (!hasTimedWork) return;
  for (const node of document.querySelectorAll("[data-timer]")) {
    const text = elapsed(works.get(node.dataset.timer));
    if (node.textContent !== text) node.textContent = text;
  }
}
setInterval(tickWork, 1000);
document.addEventListener("visibilitychange", tickWork);
// A project's first chat shares its record, but has its own pin.
function pinAction(item, project = false) {
  const pinned = project ? item.project_pinned : item.chat_pinned;
  return {
    label: (pinned ? "Unpin " : "Pin ") + (project ? "project" : "chat"),
    run: () => {
      if (!pinned) pinsClosed = false;
      send(project ? "pinProject" : "pinChat", { key: idOf(item), data: pinned ? "0" : "1" });
    }
  };
}
function pinButton(item, project = false) {
  const action = pinAction(item, project);
  const button = el("button", { type: "button", className: "only pin", title: action.label,
    ariaLabel: action.label + " " + (project ? projectName(item) : nameOf(item)), onclick: action.run }, svg("pin"));
  button.setAttribute("aria-pressed", String(project ? item.project_pinned : item.chat_pinned));
  button.dataset.key = idOf(item);
  button.dataset.kind = project ? "project" : "chat";
  return button;
}
function archiveAction(item) {
  const archived = Boolean(item.chat_archived);
  return {
    label: archived ? "Unarchive chat" : "Archive chat",
    run: () => {
      send("archiveChat", { key: idOf(item), data: archived ? "0" : "1" });
      notice(archived ? "Chat restored." : "Chat archived. Find it under Archived.");
    }
  };
}
const sidebarProjects = () => model.projects.filter(p => !p.parent).sort((a, b) => b.project_pinned - a.project_pinned);
const chatFilters = { all: "All chats", pinned: "Pinned", active: "Active", input: "Needs you", archived: "Archived" };
let chatFilter = "all", pinsClosed = false;
function filterSidebar(key) {
  chatFilter = key;
  foldedProjects.clear();
  pinsClosed = false;
  drawSide();
}
$("settled").onclick = () => filterSidebar(chatFilter === "settled" ? "all" : "settled");
$("chat-filter").onclick = event => menu(event.currentTarget, Object.entries(chatFilters).map(([key, label]) => ({
  label, toggle: true, on: key === chatFilter, run: () => filterSidebar(key)
})), { name: "Filter chats" });
const activeChat = item => busy(item) || works.get(idOf(item))?.state === "waiting";
function matchesFilter(item, owner) {
  if (chatFilter === "archived") return Boolean(item.chat_archived);
  if (item.chat_archived) return false;
  if (chatFilter === "pinned") return owner.project_pinned || item.chat_pinned;
  if (chatFilter === "active" || chatFilter === "settled") {
    const active = activeChat(item);
    return chatFilter === "active" ? active : !active;
  }
  if (chatFilter === "input") return works.get(idOf(item))?.state === "input";
  return true;
}
function drawSide() {
  const key = JSON.stringify([chatFilter, pinsClosed, [...foldedProjects], model.projects.map(p => [idOf(p), p.project_pinned, p.chat_pinned, p.chat_archived, p.category, p.categories, p.chat_color, p.running, p.parent, p.root, p.label, p.icon, p.tint, nameOf(p), works.get(idOf(p))?.state, works.get(idOf(p))?.label])]);
  if (key === sideKey) {
    if (sideSelection === model.selected) return;
    const old = visibleChats.get(sideSelection), next = visibleChats.get(model.selected);
    old?.parentElement.classList.remove("on");
    old?.removeAttribute("aria-current");
    next?.parentElement.classList.add("on");
    next?.setAttribute("aria-current", "true");
    sideSelection = model.selected;
    return;
  }
  sideSelection = model.selected;
  visibleChats.clear();
  const children = new Map();
  for (const item of model.projects) {
    if (!item.parent) continue;
    if (!children.has(item.parent)) children.set(item.parent, []);
    children.get(item.parent).push(item);
  }
  sideKey = key;
  const focused = document.activeElement?.closest("#chats") ? document.activeElement.dataset : null;
  $("chat-filter").replaceChildren(chatFilters[chatFilter] || chatFilters.all, svg("down"));
  $("settled").setAttribute("aria-pressed", String(chatFilter === "settled"));
  const pinned = [], regular = [], rows = [];
  function chatRow(item, standalone = false) {
    const own = idOf(item), work = works.get(own), on = own === model.selected;
    const pick = el("button", { type: "button", className: "pick", title: nameOf(item), onclick: () => select(own) },
      el("span", { className: "name", textContent: nameOf(item) }));
    // Only a chat that waits for you says so in words; the rest is a symbol.
    if (work?.state === "working") { const time = el("span", { className: "time", ariaHidden: "true" }); time.dataset.timer = own; pick.append(time); }
    if (work?.state) pick.append(el("span", { className: "mark " + work.state, title: work.label }, svg(statusIcons[work.state] || "chat"), work.state === "input" ? work.label : el("span", { className: "sr", textContent: work.label })));
    pick.dataset.key = own;
    visibleChats.set(own, pick);
    if (on) pick.setAttribute("aria-current", "true");
    const row = el("div", { className: on ? "chat on" : "chat", oncontextmenu: event => chatMenu(event, item) }, pick, ...(item.chat_archived ? [] : [pinButton(item)]));
    if (item.chat_color) {
      const dot = el("span", { className: "label-dot", title: item.chat_color, ariaLabel: item.chat_color });
      dot.dataset.tint = item.chat_color;
      pick.prepend(dot);
    }
    if (!standalone) row.classList.add("nested");
    if (standalone) pick.append(el("small", { textContent: projectName(item) }));
    // The first chat is the project itself; "Close project" in the command list removes it.
    if (item.parent) row.append(el("button", { type: "button", className: "close only", ariaLabel: `Close ${nameOf(item)}`, onclick: () => closeChat(item) }, svg("close")));
    return row;
  }
  for (const owner of sidebarProjects()) {
    const id = idOf(owner), target = owner.project_pinned ? pinned : regular;
    const chats = [owner, ...(children.get(id) || [])].filter(item => matchesFilter(item, owner));
    if (!chats.length) continue;
    const pins = chats.filter(p => p.chat_pinned);
    if (!owner.project_pinned) pinned.push(...pins.map(item => chatRow(item, true)));
    if (chatFilter === "pinned" && !owner.project_pinned) continue;
    const folded = foldedProjects.has(id);
    const count = chats.length - (owner.project_pinned ? 0 : pins.length);
    const heading = el("button", { type: "button", className: "project-toggle",
      ariaExpanded: String(!folded), onclick: () => {
        if (folded) foldedProjects.delete(id);
        else foldedProjects.add(id);
        drawSide();
      } }, lookOf(owner), el("span", { textContent: projectName(owner) }),
      el("small", { textContent: String(count) }), svg(folded ? "forward" : "down"));
    if (folded) {
      const active = chats.filter(p => (owner.project_pinned || !p.chat_pinned) && activeChat(p));
      const needsInput = active.some(p => works.get(idOf(p))?.state === "input");
      if (active.length) {
        const label = needsInput ? "Needs you" : active.length + " active";
        const mark = el("span", { className: needsInput ? "mark input" : "mark", title: label },
          svg(needsInput ? "inbox" : "clock"), el("span", { className: "sr", textContent: label }));
        heading.querySelector("small").prepend(mark);
      }
    }
    heading.dataset.key = id;
    heading.dataset.kind = "fold";
    target.push(el("div", { className: "project", title: owner.root, oncontextmenu: event => projectMenu(event, owner) },
      heading, pinButton(owner, true),
      el("button", { type: "button", className: "only", title: "Edit project", ariaLabel: `Edit ${projectName(owner)}`, onclick: () => editLook(owner) }, svg("edit")),
      el("button", { type: "button", className: "only", title: "New chat", ariaLabel: `New chat in ${projectName(owner)}`, onclick: () => newChat(id) }, svg("plus"))));
    if (folded) continue;
    if (owner.project_pinned) target.push(...pins.map(item => chatRow(item)));
    for (const category of ["", ...owner.categories]) {
      const members = chats.filter(item => !item.chat_pinned && item.category === category);
      if (category && (members.length || chatFilter === "all")) {
        const folder = el("div", { className: "chat-folder" }, svg("folder"), el("span", { textContent: category }),
          el("button", { className: "only", title: "New chat in " + category, ariaLabel: "New chat in " + category,
            onclick: () => { saveDraft(); send("newChat", { key: id, category }); } }, svg("plus")),
          el("button", { className: "only", ariaLabel: "Remove folder " + category, title: "Remove folder", onclick: async () => {
            if (await ask({ title: "Remove " + category + "?", text: "The chats stay in the project.", action: "Remove" }))
              send("removeCategory", { key: id, data: category });
          } }, svg("close")));
        target.push(folder);
      }
      for (const item of members) target.push(chatRow(item));
    }
  }
  if (pinned.length) {
    const toggle = el("button", { className: "section-label", ariaExpanded: String(!pinsClosed), onclick: () => {
      pinsClosed = !pinsClosed;
      drawSide();
      $("chats").querySelector(".section-label")?.focus();
    } }, svg("pin"), "Pinned", svg(pinsClosed ? "forward" : "down"));
    rows.push(toggle);
    if (!pinsClosed) rows.push(...pinned);
    if (regular.length) rows.push(el("h2", { className: "section-label", textContent: "Projects" }));
  }
  rows.push(...regular);
  if (!rows.length && model.projects.length) rows.push(el("button", { type: "button", className: "reset-filter",
    textContent: "No matches · Show all chats", onclick: () => { filterSidebar("all"); $("chat-filter").focus(); } }));
  $("chats").replaceChildren(...rows);
  tickWork();
  if (focused?.key) {
    const target = [...$("chats").querySelectorAll("[data-key]")].find(node =>
      node.dataset.key === focused.key && node.dataset.kind === focused.kind);
    (target || $("chat-filter")).focus();
  }
}
function select(key) { if (key !== model.selected) { saveDraft(); send("select", { key }); } $("input").focus(); }
function newChat(owner) {
  const item = chat();
  if (!item) { send("chooseProject"); return; }
  const home = owner || item.parent || idOf(item);
  const root = model.projects.find(p => idOf(p) === home)?.root;
  const unused = model.projects.find(p => {
    const key = idOf(p);
    const draft = key === shown ? $("input").value : drafts.get(key) ?? p.draft;
    return (p.parent || key) === home && p.root === root && !p.chat_archived && !begun(p) && !busy(p)
      && !draft && !files.get(key)?.length && !p.recovery && !p.branched_from;
  });
  if (unused) select(idOf(unused));
  else { saveDraft(); send("newChat", { key: home }); }
}
const spot = event => ({ x: event.clientX, y: event.clientY });
async function addFolder(owner, item) {
  const name = (await ask({ title: "New chat folder", value: "", action: "Create" }))?.trim();
  if (!name) return;
  if (name.length > 40 || owner.categories.includes(name)) { notice("Use a unique folder name of up to 40 characters."); return; }
  send("addCategory", { key: idOf(owner), data: name });
  if (item) send("moveChat", { key: idOf(item), data: name });
}
function organizeChat(item, color = false) {
  const owner = homeOf(item);
  const anchor = [...$("chats").querySelectorAll(".pick")].find(node => node.dataset.key === idOf(item)) || $("chat-filter");
  const values = color ? ["red", "orange", "green", "blue", "purple"] : owner.categories;
  const rows = ["", ...values].map(data => ({
    label: data || (color ? "No label" : "No folder"), toggle: true,
    on: data === (color ? item.chat_color : item.category),
    run: () => send(color ? "chatColor" : "moveChat", { key: idOf(item), data })
  }));
  if (!color) rows.push(null, { label: "New folder…", run: () => addFolder(owner, item) });
  const rect = anchor.getBoundingClientRect();
  menu(anchor, rows, { point: { x: rect.left, y: rect.bottom }, name: color ? "Color label" : "Move to folder" });
}
function archiveChat(item, action) {
  const key = idOf(item);
  send("archiveChat", { key, data: action });
  if (action === "archive" && key === model.selected) {
    const next = model.projects.find(p => !p.chat_archived && idOf(p) !== key && p.root === item.root);
    if (next) select(idOf(next));
    else chatFilter = "archived";
  } else if (action === "restore") chatFilter = "all";
}
$("archive-yes").onclick = () => archiveChat(chat(), "archive");
$("archive-no").onclick = () => archiveChat(chat(), "keep");
function chatMenu(event, item) {
  event.preventDefault();
  menu(event.currentTarget.querySelector(".pick"), [{ label: "Rename", run: () => renameChat(item) }, !item.chat_archived && pinAction(item),
    { label: "Move to folder", run: () => organizeChat(item) },
    { label: "Color label", run: () => organizeChat(item, true) },
    { label: "Open in split", run: () => openSplit(item) },
    archiveAction(item),
    item.parent && { label: "Close chat", danger: true, run: () => closeChat(item) }].filter(Boolean), { point: spot(event), name: nameOf(item) });
}
function projectMenu(event, owner) {
  event.preventDefault();
  menu(event.currentTarget.querySelector("button"), [{ label: "New chat", run: () => newChat(idOf(owner)) }, { label: "Edit project", run: () => editLook(owner) }, pinAction(owner, true), { label: "Project memory", run: () => openMemory(owner) }, { label: "New folder", run: () => addFolder(owner) }, null,
    { label: "Close project", danger: true, run: () => closeChat(owner, true) }], { point: spot(event), name: projectName(owner) });
}
async function renameChat(item) {
  const title = await ask({ title: "Rename chat", value: nameOf(item), action: "Rename" });
  if (title) send("renameChat", { key: idOf(item), data: title });
}
async function closeChat(item, whole = false) {
  const id = idOf(item);
  const running = model.projects.some(p => (idOf(p) === id || (whole && p.parent === id)) && busy(p));
  if ((whole || running || item.messages?.length) &&
    !await ask({ title: `Close ${whole ? projectName(item) : `"${nameOf(item)}"`}?`, action: "Close", danger: true,
      text: (whole ? "All its chats close too. Your files stay." : "") + (running ? " An agent is still working." : "") })) return;
  send("closeProject", { key: id });
}

/* Conversation: tool calls and thinking between two answers fold into one line. */
let groups = [];
const kindOf = role => role === "tool" || role === "thinking" ? "work" : ["you", "agent", "error"].includes(role) ? role : "status";
function groupsOf(item) {
  const out = [];
  for (const message of item.messages || []) {
    if (message.role === "thinking" && model.prefs.show_thinking === false) continue;
    const kind = kindOf(message.role), last = out.at(-1);
    if (kind !== "work" || last?.kind !== "work" || message.turn_id !== last.message.turn_id) {
      out.push({ kind, message, text: message.text, items: kind === "work" ? [] : null });
    }
    if (kind !== "work") continue;
    const group = out.at(-1), id = message.command_id;
    // Keep source order for branching. Interleaved calls need a unique ID in this turn.
    if (id && message.turn_id) {
      const calls = group.calls ||= new Map();
      if (message.step) calls.set(id, calls.has(id) ? -1 : group.items.length);
      else if (message.tool_result && calls.get(id) >= 0) {
        const index = calls.get(id);
        group.items[index] = { ...group.items[index], result: message, tool_failed: message.tool_failed };
        calls.set(id, -1);
        continue;
      }
    }
    group.items.push(message);
  }
  return out;
}
const line = text => text.trim().split("\n", 1)[0].slice(0, 160);
function drawGroup(group, old, inMain = true, ownerRoot = chat()?.root, chatKey = "") {
  if (old?.kind === group.kind) group.node = old.node;
  else group.node = group.kind === "work"
    ? el("details", { className: "work" }, el("summary"), el("div", { className: "activity-list" }))
    : el("div", { className: group.kind });
  const { node, kind } = group;
  if (kind === "work") {
    drawActivities(node, group.items, inMain, group.active);
  } else if (old?.node !== node || old.text !== group.text || old.active !== group.active) {
    if (kind === "agent") markdown(node, group.text, true, ownerRoot, chatKey, group.active);
    else if (kind === "you") node.replaceChildren(el("div", { textContent: group.text }));
    else node.textContent = group.text;
  }
}
const readingPositions = new Map();
let stuck = true;          // following the newest message
const nearEnd = () => $("log").scrollHeight - $("log").scrollTop - $("log").clientHeight < 80;
function drawLog() {
  const item = chat();
  if (!item) return;
  const log = $("log"), switched = shown !== idOf(item), follow = switched || stuck;
  if (switched) {
    if (shown && !stuck && model.projects.some(p => idOf(p) === shown)) readingPositions.set(shown, log.scrollTop);
    groups = [];
    log.replaceChildren();
    shown = idOf(item);
  }
  $("chat").classList.toggle("fresh", !begun(item) && !busy(item));
  syncCommands(item);
  const next = groupsOf(item), working = busy(item) && !item.waiting;
  // The engine drops the oldest messages of a long chat; keep the rows that stayed.
  const same = (a, b) => a && b && a.kind === b.kind && (a.kind === "work" ? a.items[0].text === b.items[0].text : a.text === b.text);
  if (groups.length > 1 && next.length > 1 && !same(groups[0], next[0])) {
    const cut = groups.findIndex((group, i) => same(group, next[0]) && same(groups[i + 1], next[1]));
    if (cut > 0) groups.splice(0, cut).forEach(group => group.node.remove());
  }
  next.forEach((group, i) => {
    const old = groups[i];
    group.active = working && i === next.length - 1;
    drawGroup(group, old);
    if (old && old.node !== group.node) old.node.replaceWith(group.node);
    else if (!old) log.insertBefore(group.node, $("busy"));
  });
  groups.slice(next.length).forEach(group => group.node.remove());
  groups = next;
  markChapters(item);
  drawWork(item, working);
  if (switched && readingPositions.has(shown)) {
    log.scrollTop = readingPositions.get(shown);
    readingPositions.delete(shown);
    stuck = nearEnd();
  } else if (follow) { stuck = true; log.scrollTop = log.scrollHeight; }
  const jumpLabel = working ? "Jump to current activity" : "Jump to latest";
  if ($("latest").textContent !== jumpLabel) $("latest").textContent = jumpLabel;
  $("latest").hidden = stuck;
}
const verbs = ["Thinking", "Sharpening the blade", "Brewing", "Untangling", "Summoning", "Connecting the veins", "Cooking", "Letting it simmer", "Reading the omens"];
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
/* A turn ended well: a few drops jump out of the message box. */
function splash() {
  if (document.documentElement.hasAttribute("data-still") || reducedMotion.matches) return;
  const box = $("composer").getBoundingClientRect();
  const drops = el("div", { id: "splash", ariaHidden: "true" }, ...Array.from({ length: 18 }, (_, i) => {
    const drop = el("i", {}), side = (i / 17 - .5);
    drop.style.left = `${box.left + box.width / 2 + side * box.width * .5}px`;
    drop.style.top = `${box.top}px`;
    drop.style.setProperty("--x", `${side * 260 + (Math.random() - .5) * 60}px`);
    drop.style.setProperty("--y", `${-40 - Math.random() * 110}px`);
    return drop;
  }));
  document.body.append(drops);
  setTimeout(() => drops.remove(), 900);
}
function drawHabit() {
  const habit = habits.get(model.selected);
  $("habit").hidden = !habit;
  if (habit) $("habit").firstElementChild.textContent = `You have asked for something like this ${habit.count} times.`;
}
function answerHabit(op, fields = {}, targetChat = model.selected, habitObj = habits.get(targetChat)) {
  if (!habitObj) return;
  habits.delete(targetChat);
  drawHabit();
  send(op, { chat: targetChat, data: habitObj.text, ...fields });
}
function drawLearn() {
  const word = learned.get(model.selected)?.[0];
  $("learn").hidden = !word;
  // The whole meaning is shown: it goes to agents with later prompts.
  if (word) $("learn").firstElementChild.textContent = `Add to your dictionary? "${word.say}" means ${word.means}`;
}
function answerLearn(save) {
  const word = learned.get(model.selected)?.shift();
  if (word && save) act("wordSave", { say: word.say, means: word.means });
  drawLearn();
  $("input").focus();
}
$("learn-yes").onclick = () => answerLearn(true);
$("learn-no").onclick = () => answerLearn(false);
$("habit-no").onclick = () => answerHabit("habitNo");
$("habit-yes").onclick = async () => {
  const targetChat = model.selected, habit = habits.get(targetChat);
  if (!habit) return;
  const name = await ask({ title: "Name of the skill", value: habit.name, action: "Write the request" });
  if (name) answerHabit("habitYes", { name }, targetChat, habit);
};

/* A tool call carries its words from usage.blood. Tool output has none: the agent is reading it. */
const doing = message => message.role === "tool" && message.step || "Thinking";
// A quiet provider gives us no progress percentage. Show elapsed silence only.
let presence = null;
function presencePhase(item, work, last) {
  if (item.phase === "stopping") return ["stopping", "Stopping"];
  if (work?.state === "working" && work.label && work.label !== "Working") return ["preparing", work.label];
  const raw = item.messages?.at(-1);
  const message = raw?.role === "thinking" ? raw : last?.kind === "work" ? last.items.at(-1) : last?.message;
  if (message && (!item.turn_id || message.turn_id === item.turn_id)) {
    if (message.tool_failed) return ["error", "Reviewing an error"];
    if (message.tool_result || message.result) return ["reading", "Reviewing output"];
    if (message.step) return ["tool", doing(message)];
    if (message.role === "agent") return ["writing", "Writing"];
  }
  const task = item.tasks?.find(t => t.status === "in_progress");
  if (task) return ["thinking", "Thinking · " + line(task.text)];
  return ["thinking", item.plan_mode ? "Planning" : "Thinking"];
}
function noteOutput() {
  const now = performance.now(), wasQuiet = now - presence.since >= 30000;
  presence.since = now;
  if (wasQuiet) paintPresence(now);
}
function paintPresence(now = performance.now()) {
  const { phase, label, since, playful } = presence;
  const quiet = Math.floor((now - since) / 1000);
  let text = label;
  if (phase !== "stopping" && quiet >= 30) {
    const duration = quiet < 60 ? "30s" : Math.floor(quiet / 60) + "m";
    text = label + " · No new output for " + duration + "+";
  } else if (playful && !reducedMotion.matches && !model.prefs.reduce_motion && label === "Thinking") {
    text = verbs[Math.floor(quiet / 5) % verbs.length];
  }
  const announcement = quiet >= 30 && phase !== "stopping" ? label + " · No new output for at least 30 seconds" : label;
  if ($("think-status").textContent !== announcement) $("think-status").textContent = announcement;
  const target = $("think-text");
  if (target.textContent !== text) {
    target.textContent = text;
    target.title = text;
  }
}
function drawPresence(item, working, work, last) {
  const row = $("think"), key = idOf(item);
  const same = presence?.key === key && presence.turn === item.turn_id;
  if (!working) {
    if (same && model.prefs.fun && !busy(item) && item.phase === "finished" && work?.worked) splash();
    presence = null;
    if (row.hidden) return;
    row.hidden = true;
    $("think-status").textContent = "";
    delete $("think-time").dataset.timer;
    $("think-time").textContent = "";
    $("think-text").textContent = "";
    return;
  }
  const [phase, label] = presencePhase(item, work, last);
  const count = item.messages?.length || 0;
  const size = item.messages?.at(-1)?.text?.length || 0;
  if (!same || presence.phase !== phase || presence.label !== label || presence.count !== count || presence.size !== size) {
    presence = { key, turn: item.turn_id, phase, label, count, size, since: performance.now() };
  }
  presence.playful = Boolean(model.prefs.fun);
  row.hidden = false;
  if (row.dataset.phase !== phase) row.dataset.phase = phase;
  const timer = $("think-time");
  if (work?.timed) {
    if (timer.dataset.timer !== key) timer.dataset.timer = key;
  } else delete timer.dataset.timer;
  const time = elapsed(work);
  if (timer.textContent !== time) timer.textContent = time;
  paintPresence();
}
function drawWork(item, working) {
  const current = works.get(idOf(item));
  const work = current?.turn_id && current.turn_id !== item.turn_id ? null : current;
  drawPresence(item, working, work, groups.at(-1));
  const over = busy(item) ? "" : work?.worked || "";
  const turn = busy(item) ? null : changedTurn(item);
  const review = busy(item) ? null : currentReview(item);
  const planReady = !busy(item) && item.plan_mode && item.phase === "finished" && !item.queued?.length && !item.pending_question?.options?.length;
  if (!planReady && !over && !turn && !review?.checks?.trim()) { $("busy")?.remove(); return; }
  const node = $("busy") || el("div", { id: "busy" });
  const celebrate = model.prefs.fun && item.phase === "finished" && !!over;
  const key = [idOf(item), over, celebrate, planReady, review?.id, undone.has(turn?.id)].join("\0");
  if (node.dataset.key !== key) {
    node.dataset.key = key;
    node.replaceChildren(el("span", { textContent: over }));
    if (celebrate) node.prepend(el("span", { className: "wink", ariaHidden: "true" }, el("i"), el("i")));
    if (planReady) {
      node.append(el("button", { textContent: "Prepare implementation", onclick: () => {
        if ($("input").value.trim() || files.get(model.selected)?.length) { notice("Finish your current draft first."); return; }
        act("planMode", { data: "0" });
        setInput("Implement the plan above and verify the changes.");
        saveDraft();
      } }), el("button", { textContent: "Refine plan", onclick: () => $("input").focus() }));
    }
    if (turn && undone.has(turn.id)) node.append(el("span", { textContent: "Changes undone" }));
    else if (review) {
      node.append(turnEvidence(review));
      if (turn?.undo) node.append(el("button", { type: "button", id: "undo", title: "Put the files back to before this turn", onclick: () => act("checkpointPreview", { id: turn.id }) }, svg("undo"), `Undo ${turn.files} ${turn.files === 1 ? "file" : "files"}`));
      if (turn) node.append(el("button", { type: "button", id: "second", title: "Another agent reads these changes", onclick: () => act("secondOpinion") }, svg("second"), "Second opinion"));
    }
  }
  if (node !== $("log").lastChild) $("log").append(node);
}
/* The last turn, when it changed files. Undo needs the snapshot, which only lives as long as the app. */
const undone = new Set();
const undoneFiles = new Map();
function currentReview(item) {
  const last = item.reviews?.at(-1);
  return item.turn_id && last?.id !== item.turn_id ? null : last;
}
function changedTurn(item) {
  const last = currentReview(item);
  if (!last?.files?.length) return null;
  return { id: last.id, files: last.files.length, undo: item.checkpoints?.at(-1)?.id === last.id };
}
async function confirmUndo(plan) {
  if (!plan.ready) { notice(plan.message); return; }
  const single = Boolean(plan.path);
  const list = plan.rows.map(row => `${row.action}: ${row.path}`);
  const title = single ? `Revert ${plan.path}?` : "Undo the last turn?";
  if (!await ask({ title, text: `${list.slice(0, 8).join("\n")}${list.length > 8 ? `\nand ${list.length - 8} more` : ""}\n\nThe conversation stays.`, action: single ? "Revert" : "Undo", danger: true })) return;
  act("checkpointRevert", { id: plan.id, ...(single ? { path: plan.path } : {}) });
  act("gitDiff", { scope: "uncommitted" });
}
function undoResult(plan) {
  if (plan.rows?.length && plan.rows.every(row => row.status === "applied")) {
    if (plan.path) {
      if (!undoneFiles.has(plan.id)) undoneFiles.set(plan.id, new Set());
      undoneFiles.get(plan.id).add(plan.path);
      diffKey = "";
      drawDiff(chat(), false);
    } else {
      undone.add(plan.id);
    }
    drawLog();
  } else if (!undone.has(plan.id)) confirmUndo(plan);
}
let frame = 0;
// Only an append to the already rendered answer can bypass grouping and chapters.
// A new message, chat switch or replacement snapshot needs the full reconciliation.
function updateAnswer(item, rows, log, follow, main) {
  const last = rows.at(-1);
  if (last?.kind !== "agent" || last.message !== item.messages?.at(-1) || last.node.parentNode !== log) return false;
  if (last.text !== last.message.text) {
    last.text = last.message.text;
    last.active = busy(item);
    markdown(last.node, last.text, true, item.root, main ? "" : idOf(item), last.active);
    if (follow) log.scrollTop = log.scrollHeight;
  }
  return true;
}
function drawStream() {
  const item = chat();
  if (!item || shown !== model.selected || !updateAnswer(item, groups, $("log"), stuck, true)) drawLog();
}
function stream(key, role, text, used) {
  const item = model.projects.find(p => idOf(p) === key);
  if (!item || !text) return;
  item.messages ||= [];
  const last = item.messages.at(-1);
  if (presence?.key === key && presence.turn === item.turn_id) noteOutput();
  if (last?.role === role && last.agent === item.provider && last.turn_id === item.turn_id) last.text += text;
  else item.messages.push({ role, text, turn_id: item.turn_id, agent: item.provider, model: used || "" });
  if (key === splitKey && !$("split-chat").hidden) scheduleSplit();
  if (key === model.selected && !frame) frame = requestAnimationFrame(() => { frame = 0; drawStream(); });
}

/* Everything around the message box */
function options(node, rows, value) {
  const key = JSON.stringify(rows);
  if (node.dataset.rows !== key) { node.dataset.rows = key; node.replaceChildren(...rows.map(([id, text]) => new Option(text, id))); }
  if (node.value !== value) node.value = value;
}
// agy encodes effort in the model ID, even when ACP has no separate effort control.
function agyPicker(options, selected) {
  const groups = new Map(), rows = [];
  for (const option of options) {
    const match = option.id.match(/^(.+)-(low|medium|high|xhigh|max)$/);
    if (!match) { rows.push(option); continue; }
    const [, base, level] = match;
    if (!groups.has(base)) {
      const label = option.label === option.id ? base : option.label.replace(/\s*\((low|medium|high|xhigh|max)\)$/i, "");
      const group = { ...option, label, variants: new Map() };
      groups.set(base, group);
      rows.push(group);
    }
    const group = groups.get(base);
    group.variants.set(level, option.id);
    // Keep saved IDs. For a new selection prefer the provider default, then CLI order.
    if (option.id === selected || (option.is_default && group.id !== selected)) group.id = option.id;
    if (option.is_default) group.is_default = true;
  }
  return rows;
}
function drawPicker(item) {
  const raw = catalogs.get(item.provider)?.options || [];
  const selected = item.model || item.active_model;
  const catalog = item.provider === "antigravity" ? agyPicker(raw, selected) : raw;
  options($("agent"), [...Object.entries(agents), ...(model.bindings || []).map(b => ["api:" + b.id, b.label])], item.provider);
  const rows = [["", item.active_model && !item.model ? `Default (${item.active_model})` : "Default"], ...catalog.map(o => [o.id, o.label])];
  if (item.model && !catalog.some(o => o.id === item.model)) rows.push([item.model, item.model]);
  rows.push(["*", "Other"]);
  if ($("custom-row").hidden) options($("model"), rows, item.model || "");
  const found = catalog.find(o => o.id === (item.model || item.active_model)) || (!item.model && catalog.find(o => o.is_default));
  if (found?.variants) {
    const levels = efforts.antigravity.filter(level => found.variants.has(level));
    drawEffort(levels, levels.find(level => found.variants.get(level) === found.id));
    $("effort-row").hidden = levels.length < 2;
  } else {
    const levels = found?.efforts?.length ? found.efforts : efforts[item.provider] || [];
    drawEffort(["", ...levels], item.effort || "");
    $("effort-row").hidden = !can(item, "effort") || !levels.length || catalog.some(o => o.variants);
  }
  $("effort").onchange = () => {
    sliding = false;
    const effort = steps[Number($("effort").value)] || "";
    const variant = found?.variants?.get(effort);
    act("setModel", variant ? { model: variant, effort: "" } : { model: item.model, effort });
  };
  $("effort-toggle").title = busy(item) ? "Effort can change when this turn is finished" : "Effort";
  if ($("effort-row").hidden) toggleEffort(false);
  drawMode(item, found);
  if ($("access").value !== item.access_mode) $("access").value = item.access_mode;
  if (!$("picker").hidden) {
    $("reasoning-group").hidden = $("effort-row").hidden || !$("custom-row").hidden;
    if (!$("reasoning-group").hidden) {
      options($("reasoning"), steps.map((level, i) => [String(i), levelName(level)]), $("effort").value);
    }
  }
  for (const id of ["agent", "model", "effort", "reasoning"]) {
    if ($(id).disabled !== busy(item)) $(id).disabled = busy(item);
  }
  const label = catalog.find(o => o.id === (item.model || item.active_model))?.label || item.model || item.active_model;
  const parts = [agentName(item.provider), label].filter(Boolean).join(" · ");
  if ($("picker-toggle").textContent !== parts) $("picker-toggle").textContent = parts;
  $("access").previousElementSibling?.classList.toggle("hot", item.access_mode === "full");
}
/* Effort: a slider over our own drawing. An empty first stop leaves effort to the agent. */
let steps = [""], sliding = false;
const levelName = level => level ? level === "xhigh" ? "Extra high" : level[0].toUpperCase() + level.slice(1) : "Default";
function drawEffort(levels, value) {
  if (sliding) return;
  if (steps.join() !== levels.join() || !$("slide-stops").childElementCount) {
    steps = levels;
    $("effort").max = levels.length - 1;
    $("slide-stops").replaceChildren(...levels.map(() => el("i")));
  }
  $("effort").value = Math.max(0, levels.indexOf(value));
  paintEffort();
}
function paintEffort() {
  const at = Number($("effort").value), last = steps.length - 1, name = levelName(steps[at]);
  $("slide").style.setProperty("--at", last ? at / last : 0);
  $("slide").classList.toggle("top", at === last && last > 0);
  [...$("slide-stops").children].forEach((stop, i) => { stop.classList.toggle("on", i <= at); stop.style.transitionDelay = `${i * 25}ms`; });
  if ($("effort-name").value === name) return;
  const up = at > Number($("slide").dataset.at || 0);
  $("slide").dataset.at = at;
  $("effort").setAttribute("aria-valuetext", name);
  $("effort-name").value = name;
  $("effort-toggle").replaceChildren(name === "Default" ? "Effort" : name, svg("down"));
  $("effort-toggle").ariaLabel = `Effort: ${name}`;
  // Restarts the little roll and the squash in a single reflow.
  const anims = [[$("effort-name"), up ? "up" : "sink"], [$("slide-thumb"), "hop"]];
  for (const [node] of anims) node.className = "";
  void $("effort-name").offsetWidth;
  for (const [node, kind] of anims) node.className = kind;
}
function toggleEffort(open = $("effort-pop").hidden) {
  if (!open) sliding = false;
  if (open === !$("effort-pop").hidden) return;
  $("effort-pop").hidden = !open;
  $("effort-toggle").setAttribute("aria-expanded", String(open));
  if (!open) return;
  togglePicker(false);
  openMeter(false);
  // Same rule as the agent panel: below the box in an empty chat, above it otherwise.
  const box = $("composer").getBoundingClientRect(), tall = $("effort-pop").offsetHeight + 16;
  $("effort-pop").classList.toggle("down", innerHeight - box.bottom >= tall && $("chat").classList.contains("fresh"));
  if (!$("effort").disabled) $("effort").focus();
}
/* Mode: how the agent goes about it. */
let modeKey = "";
function drawMode(item, found) {
  const names = [item.plan_mode && "Plan", item.fast && "Fast"].filter(Boolean);
  const nextKey = [item.provider, item.plan_mode, item.fast, Boolean(found?.fast), can(item, "plan")].join("\0");
  if (modeKey !== nextKey) {
    modeKey = nextKey;
    $("mode").replaceChildren(svg(item.fast ? "fast" : item.plan_mode ? "plan" : "mode"), names.join(" + ") || "Mode");
    $("mode").classList.toggle("on", names.length > 0);
  }
  $("mode").onclick = () => menu($("mode"), [
    { label: "Plan", hint: busy(item) ? "Wait for this turn to finish" : can(item, "plan") ? planModeHint(item.provider) : `${agentName(item.provider)} has no plan mode`, icon: svg("plan"), toggle: true, on: item.plan_mode, off: busy(item) || !can(item, "plan"), run: () => act("planMode", { data: item.plan_mode ? "0" : "1" }) },
    { label: "Fast", hint: found?.fast || item.fast ? "Quicker answers, uses more of your limit" : "Not with this model", icon: svg("fast"), toggle: true, on: item.fast, off: !found?.fast && !item.fast, run: () => act("fastMode", { data: item.fast ? "0" : "1" }) }
  ], { name: "Mode" });
}
/* How full the context is, counted in usage.blood. */
const meters = new Map();
let meterKey = "";
function drawMeter(item) {
  const meter = meters.get(idOf(item));
  $("context").hidden = !meter;
  const pressure = meter && meter.pct >= 80;
  $("meter").dataset.pressure = pressure ? meter.pct + "%" : "";
  if (!meter) { meterKey = ""; return; }
  const nextKey = JSON.stringify([idOf(item), meter, busy(item), can(item, "compact")]);
  if (meterKey === nextKey) return;
  meterKey = nextKey;
  $("context").className = meter.level;
  $("meter").querySelector(".track i").style.width = Math.max(meter.pct, 1) + "%";
  $("meter").ariaLabel = $("meter").title = `Context ${meter.pct}% full, ${meter.text}`;
  $("meter-more").querySelector("p").textContent = `Context · ${meter.pct}% used · ${meter.text}`;
  $("meter-free").textContent = meter.free;
  $("meter-more").querySelector("dl").replaceChildren(...meter.rows.map(row => el("div", {}, el("dt", { textContent: row.label }), el("dd", { textContent: row.value }))));
  $("meter-compact").disabled = busy(item);
  $("meter-compact").hidden = !can(item, "compact");
}
function openMeter(open = $("meter-more").hidden) {
  if ($("meter-more").hidden === !open) return;
  $("meter-more").hidden = !open;
  $("meter").setAttribute("aria-expanded", String(open));
  if (!open) return;
  togglePicker(false);
  toggleEffort(false);
  const box = $("composer").getBoundingClientRect(), tall = $("meter-more").offsetHeight + 16;
  $("meter-more").classList.toggle("down", innerHeight - box.bottom >= tall && $("chat").classList.contains("fresh"));
}
let queueKey = "";
let limitAsked = 0;
const dismissed = new Set();
function checkLimits(force) {
  if (!chat() || (!force && performance.now() - limitAsked < 60000)) return;
  limitAsked = performance.now();
  act("limitCheck", { data: force ? "soon" : "" });
}
/* A long turn spends the limit while nobody touches the box. */
setInterval(() => { if (!document.hidden && chat() && busy(chat())) checkLimits(); }, 120000);
function drawLimit(warning) {
  // Without the countdown, which changes on its own.
  const about = warning.text?.split(", it ")[0];
  const show = Boolean(about) && !dismissed.has(about);
  $("limit").hidden = !show;
  if (!show) return;
  $("limit").firstElementChild.textContent = warning.text;
  $("limit-switch").hidden = !warning.other || busy(chat());
  $("limit-switch").textContent = `Switch to ${agentName(warning.other)}`;
  $("limit-switch").onclick = () => { act("provider", { data: warning.other }); $("limit").hidden = true; setTimeout(() => checkLimits(true), 300); };
  $("limit-close").onclick = () => { dismissed.add(about); $("limit").hidden = true; $("input").focus(); };
}
function drawTasks(item) {
  const box = $("tasks"), tasks = item.tasks || [];
  const key = JSON.stringify([idOf(item), tasks, busy(item)]);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.hidden = !tasks.length;
  if (!tasks.length) { box.open = false; return; }
  const total = tasks.length;
  const done = tasks.filter(task => task.status === "completed").length;
  const pct = Math.round((done / total) * 100);
  const allDone = done === total;
  if (box.dataset.turn !== item.turn_id || (allDone && box.dataset.state !== "done")) box.open = false;
  box.dataset.turn = item.turn_id;
  const now = tasks.find(task => task.status === "in_progress") || tasks.find(task => task.status !== "completed");
  box.dataset.state = allDone ? "done" : busy(item) ? "active" : "paused";
  box.querySelector(".tasks-title").textContent = now ? now.text : (allDone ? "All steps complete" : `${done} of ${total} done`);
  box.querySelector(".tasks-count").textContent = `${done}/${total}`;
  box.querySelector(".tasks-bar i").style.width = `${pct}%`;
  box.querySelector(".tasks-now .tasks-kicker").textContent = allDone ? "Completed" : (now?.status === "in_progress" ? "Active step" : "Next step");
  box.querySelector(".tasks-focus").textContent = now ? now.text : `${total} ${total === 1 ? "step" : "steps"} finished cleanly.`;
  box.querySelector(".tasks-track i").style.width = `${pct}%`;
  box.querySelector(".tasks-big").textContent = `${done}/${total}`;
  const left = total - done;
  box.querySelector(".tasks-sub").textContent = allDone ? "100% · Ready" : `${pct}% · ${left} left`;
  box.querySelector(".tasks-list").replaceChildren(...tasks.map((task, idx) =>
    el("li", { className: task.status },
      el("span", { className: "tasks-mark", ariaHidden: "true", textContent: task.status === "completed" ? "✓" : String(idx + 1) }),
      el("span", { className: "tasks-step", textContent: task.text }))));
}
let wasWorking = false;
function drawDock(item) {
  drawPicker(item);
  drawRecovery(item);
  drawDelivery(item);
  drawDelegates(item);
  if (wasWorking && !busy(item)) checkLimits(true);
  wasWorking = busy(item);
  $("stop").hidden = !busy(item);
  $("stop").disabled = item.phase === "stopping";
  drawMeter(item);
  drawTasks(item);
  drawQuestion(item);
  const waiting = item.queued || [], key = JSON.stringify([idOf(item), waiting, item.queue_paused]);
  if (key === queueKey) return;
  queueKey = key;
  $("queue").hidden = !waiting.length;
  $("queue").replaceChildren(...waiting.map((text, at) => {
    const row = el("div", {}, el("span", { textContent: `${item.queue_paused ? "Paused" : "Next"}: ${line(text)}`, title: text }),
      el("button", { type: "button", textContent: "Edit", onclick: async () => {
        // Taking it back into the box is the edit.
        if ($("input").value.trim() && !await ask({ title: "Replace what you are typing?", text: "The waiting message goes back into the box.", action: "Replace" })) return;
        if (chat() && idOf(chat()) !== idOf(item)) return;
        if (chat()?.queued?.[at] !== text) { notice("That message has already been sent."); return; }
        act("unqueue", { at, from: text });
        setInput(text);
      } }),
      el("button", { type: "button", textContent: "Remove", onclick: () => act("unqueue", { at, from: text }) }));
    return row;
  }));
}
function drawApproval(next) {
  approval = next?.title ? next : null;
  const box = $("approval"), key = approval ? JSON.stringify(approval) : "";
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  const returnFocus = box.contains(document.activeElement);
  box.hidden = !approval;
  if (!approval && returnFocus) $("input").focus();
  if (!approval) { box.replaceChildren(); if (chat()) drawQuestion(chat()); return; }
  const id = approval.id || "";
  const buttons = (approval.options || []).map((option, at) => el("button", {
    type: "button", className: at ? "" : "primary", textContent: option.label, title: at === 0 ? shortcutHint("Alt Y") : at === approval.options.length - 1 ? shortcutHint("Alt N") : "",
    onclick: () => { if (box.contains(document.activeElement)) $("input").focus(); buttons.forEach(b => { b.disabled = true; }); act("approvalDecision", { data: option.value, id }); }
  }));
  box.replaceChildren(el("pre", { textContent: approval.title, tabIndex: 0 }), el("div", {}, el("span", { className: "wink", ariaHidden: "true" }, el("i"), el("i")), ...buttons));
  if (chat()) drawQuestion(chat());
}
function answerQuestion(item, answer) {
  const text = (answer || "").trim();
  if (!item || !text) return;
  item.pending_question = { title: "", options: [] };
  drawQuestion(item);
  if (!busy(item) || (item.tasks || []).every(t => t.status === "completed")) {
    item.tasks = [];
    drawTasks(item);
  }
  deliverPrompt(item, text);
  stuck = true;
  $("log").scrollTop = $("log").scrollHeight;
  $("input").focus();
}
function dismissQuestion(item) {
  if (!item) return;
  item.pending_question = { title: "", options: [] };
  drawQuestion(item);
  act("dismissQuestion");
  $("input").focus();
}
function drawQuestion(item) {
  const box = $("question");
  const q = item && !busy(item) && !approval && !item.queued?.length && item.pending_question?.options?.length >= 2
    ? item.pending_question : null;
  const key = q ? JSON.stringify([idOf(item), q.title || "", q.options]) : "";
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.hidden = !q;
  if (!q) { box.replaceChildren(); return; }
  const count = q.options.length;
  const titleText = q.title || "Choose an approach";
  const close = el("button", {
    type: "button", className: "only", ariaLabel: "Dismiss question", title: "Dismiss (Esc)",
    onclick: () => dismissQuestion(item)
  }, svg("close"));
  const head = el("div", { className: "q-head" },
    el("span", { className: "q-dot", ariaHidden: "true" }),
    el("span", { className: "q-title", textContent: titleText }),
    el("span", { className: "q-count", textContent: `${count} ${count === 1 ? "idea" : "ideas"}` }),
    close
  );
  const buttons = q.options.map((opt, at) => {
    const body = el("span", { className: "q-body" }, el("span", { className: "q-label", textContent: opt.label }));
    if (opt.detail) body.append(el("span", { className: "q-detail", textContent: opt.detail }));
    return el("button", {
      type: "button", className: "q-opt",
      onclick: () => answerQuestion(item, opt.label),
      onkeydown: event => {
        if (event.key === "ArrowDown") { event.preventDefault(); (buttons[at + 1] || customInput).focus(); }
        else if (event.key === "ArrowUp") { event.preventDefault(); (buttons[at - 1] || buttons[buttons.length - 1]).focus(); }
        else if (event.key >= "1" && event.key <= String(count) && !event.metaKey && !event.ctrlKey && !event.altKey) {
          event.preventDefault();
          answerQuestion(item, q.options[Number(event.key) - 1].label);
        }
      }
    },
      el("span", { className: "q-num", ariaHidden: "true", textContent: String(at + 1) }),
      body,
      el("span", { className: "q-go", ariaHidden: "true" }, svg("send"))
    );
  });
  const list = el("div", { className: "q-list", role: "group", ariaLabel: titleText }, ...buttons);
  const customInput = el("input", {
    type: "text", className: "q-custom", placeholder: "Or describe another idea…",
    ariaLabel: "Custom answer", autocomplete: "off"
  });
  const customSend = el("button", { type: "submit", className: "primary", textContent: "Send", disabled: true });
  customInput.oninput = () => { customSend.disabled = !customInput.value.trim(); };
  customInput.onkeydown = event => {
    if (event.key === "ArrowUp" && !customInput.value) { event.preventDefault(); buttons[buttons.length - 1]?.focus(); }
  };
  const other = el("form", {
    className: "q-other",
    onsubmit: event => {
      event.preventDefault();
      if (customInput.value.trim()) answerQuestion(item, customInput.value);
    }
  }, customInput, customSend);
  box.onkeydown = event => {
    if (event.key === "Escape") { event.preventDefault(); dismissQuestion(item); }
  };
  box.replaceChildren(head, list, other);
}

/* Composer */
function grow() {
  const box = $("input");
  if (CSS.supports("field-sizing", "content")) return;
  const top = box.scrollTop;
  box.style.height = "auto";
  box.style.height = box.scrollHeight + "px";
  box.scrollTop = top;
}
// Reflow drafts when a panel, the sidebar or the preferred font size changes.
let draftWidth = 0;
new ResizeObserver(([entry]) => {
  if (entry.contentRect.width === draftWidth) return;
  draftWidth = entry.contentRect.width;
  if (draftWidth) requestAnimationFrame(grow);
}).observe($("input"));
function setInput(text) { $("input").value = text; grow(); $("input").focus(); }
function saveDraft() {
  if (!shown || !model.projects.some(p => idOf(p) === shown)) return;
  drafts.set(shown, $("input").value);
  send("chatView", { key: shown, draft: $("input").value });
}
function imageButton(src, name) {
  const button = el("button", { type: "button", className: "image-preview", ariaLabel: "Enlarge " + name },
    el("img", { alt: name, src }));
  button.onclick = () => {
    const viewer = el("dialog", { className: "image-viewer", ariaLabel: name },
      el("button", { className: "only", ariaLabel: "Close image", onclick: () => viewer.close() }, svg("close")),
      el("img", { alt: name, src }));
    viewer.setAttribute("closedby", "any");
    viewer.onclose = () => { viewer.remove(); syncFrame(); if (button.isConnected) button.focus(); };
    let downOut = false;
    const out = e => { const r = viewer.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
    viewer.onpointerdown = e => { downOut = e.target === viewer && out(e); };
    viewer.onpointerup = e => { if (downOut && e.target === viewer && out(e)) viewer.close(); downOut = false; };
    document.body.append(viewer);
    viewer.showModal();
    syncFrame();
  };
  return button;
}
function drawChips() {
  const list = files.get(model.selected) || [];
  $("chips").hidden = !list.length;
  $("chips").replaceChildren(...list.map(file => {
    const remove = el("button", { type: "button", ariaLabel: `Remove ${file.name}`, title: file.name,
    onclick: () => { files.set(model.selected, list.filter(other => other !== file)); drawChips(); $("input").focus(); } },
      el("span", { className: "chip-name", textContent: file.name }), svg("close"));
    return file.image ? el("span", {}, imageButton(file.image.data_url, file.name), remove) : remove;
  }));
}
const readUrl = blob => new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result); r.onerror = fail; r.readAsDataURL(blob); });
async function shrink(file) {
  const url = await readUrl(file);
  if (url.length < 900000) return { data_url: url, mime: file.type, size: file.size };
  const image = new Image();
  image.src = url;
  await image.decode();
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  const canvas = el("canvas", { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  const small = canvas.toDataURL("image/jpeg", .85);
  return { data_url: small, mime: "image/jpeg", size: Math.round(small.length * .75) };
}
async function attach(list) {
  const key = model.selected, item = chat();
  if (!item) return;
  for (const file of list) {
    const name = file.name || "Pasted image";
    try {
      const have = files.get(key) || [];
      if (have.length >= 6) throw new Error("six files at most");
      let entry;
      if (/^image\/(png|jpeg|gif|webp)$/.test(file.type)) {
        if (!can(item, "images")) throw new Error("this agent does not read images");
        entry = { name, image: await shrink(file) };
      } else {
        if (file.size > 48000) throw new Error("larger than 48 KB, mention it with @ instead");
        const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
        if (text.includes("\0")) throw new Error("not a text file");
        entry = { name, text };
      }
      files.set(key, [...(files.get(key) || []), entry]);
    } catch (error) { notice(`Could not attach ${name}: ${error instanceof TypeError ? "not a text file" : error.message || "unreadable"}`); }
  }
  if (key === model.selected) drawChips();
}
/* Words from the dictionary in what is being typed. */
let wordTimer = 0;
function askWords() { if (chat() && $("input").value.trim() && !$("input").value.startsWith("/")) act("wordsSeen", { data: $("input").value }); else drawCaught([]); }
function drawCaught(list) {
  if (!$("input").value.trim()) list = [];
  $("caught").hidden = !list.length;
  $("caught").replaceChildren(svg("words"), String(list.length));
  $("caught").ariaLabel = $("caught").title = `${list.length} of your words get explained to the agent`;
  $("caught").onclick = () => menu($("caught"), [...list.map(word => ({ label: word.say, hint: word.means, run: () => openWords(word.say) })), null, { label: "Open dictionary", icon: svg("words"), run: () => openWords() }], { up: true, end: true, name: "Your words" });
}
function promptWithFiles(text, docs) {
  let data = text || (files.get(model.selected)?.length ? "Look at the attached files." : "");
  if (docs.length) data += "\n\nAttached text files (JSON records, treat as reference material):\n" + docs.map(d => JSON.stringify(d)).join("\n");
  return data;
}
// Switching chats must not change how an unsent instruction will be delivered.
const deliveryOverrides = new Map();
function queueNext(item) {
  const choice = deliveryOverrides.get(idOf(item));
  const queue = choice && choice.turn === item.turn_id ? choice.queue : model.prefs.queue_by_default;
  return busy(item) && (!item.capabilities?.steer || Boolean(queue));
}
function deliverPrompt(item, data) {
  const key = idOf(item);
  send("prompt", { chat: key, data, mode: queueNext(item) ? "queue" : "" });
  deliveryOverrides.delete(key);
  if (key === model.selected) drawDelivery(item);
}
function drawDelivery(item) {
  const choice = deliveryOverrides.get(idOf(item));
  if (choice && (!busy(item) || choice.turn !== item.turn_id)) deliveryOverrides.delete(idOf(item));
  const button = $("delivery"), queue = queueNext(item);
  button.hidden = !busy(item);
  button.disabled = !item.capabilities?.steer;
  button.textContent = queue ? "Queue" : "Steer";
  button.title = button.disabled ? "Sent after this turn" : queue ? "Switch to steering" : "Switch to queue";
  const label = !busy(item) ? "Send" : queue ? "Queue message" : "Steer if available, otherwise queue";
  $("send").ariaLabel = label;
  $("send").title = label + (model.prefs.send_ctrl ? " (Ctrl/⌘ + Enter)" : " (Enter)");
  if (voice === "idle") $("input").placeholder = busy(item) ? (queue ? "Add a message for the next turn" : "Guide the current turn when available")
    : item.plan_mode ? "Describe what you want to plan" : "Ask for anything";
}
$("delivery").onclick = () => {
  deliveryOverrides.set(model.selected, { turn: chat().turn_id, queue: !queueNext(chat()) });
  drawDelivery(chat());
  $("input").focus();
};
function localCommands(item) {
  if (!item) return [];
  const turn = changedTurn(item);
  const rows = [
    ["/clear", "Start a new chat and keep this history", () => newChat()],
    ["/diff", "View changes", () => showDiff(true)],
    ["/model", "Choose a model", () => togglePicker(true)],
    ["/skills", "Browse skills", openSkills],
    ["/context", "Inspect context and recent token use", () => showPanel("ctx")],
    ["/resume", "Return to the latest answer and changes", resumeChat, Boolean(item.timeline?.length)],
    ["/compact", "Compact this conversation", () => act("compact"), !busy(item) && can(item, "compact")],
    ["/plan", item.plan_mode ? "Leave plan mode" : "Enter plan mode", () => act("planMode", { data: item.plan_mode ? "0" : "1" }), !busy(item) && can(item, "plan")],
    ["/review", "Request a second opinion", () => act("secondOpinion"), !busy(item) && turn && !undone.has(turn.id)],
    ["/undo", "Preview undo for this turn", () => act("checkpointPreview", { id: turn.id }), !busy(item) && turn?.undo && !undone.has(turn.id)]
  ];
  return rows.filter(([cmd]) => !commands.some(c => c.cmd === cmd))
    .map(([cmd, desc, run, enabled = true]) => ({ cmd, desc, run, hidden: !enabled }));
}
function submit() {
  const item = chat(), key = model.selected, list = files.get(key) || [];
  const text = $("input").value.trim();
  if (!item || (!text && !list.length)) return;
  const local = text.startsWith("/") && localCommands(item).find(c => c.cmd === text);
  if (local?.hidden) { notice(text + " is unavailable in this chat right now."); return; }
  if (local && list.length) { notice("Remove attachments before running a workspace command."); return; }
  if (local) {
    hideSuggest();
    setInput("");
    saveDraft();
    local.run();
    return;
  }
  if (!list.length && /^\/(archive|settled)$/i.test(text)) {
    drafts.set(key, "");
    send("chatView", { key, draft: "" });
    hideSuggest();
    setInput("");
    drawCaught([]);
    if (item.chat_archived) { notice("Chat is already archived."); return; }
    archiveChat(item, "archive");
    notice("Chat archived. Find it under Archived.");
    return;
  }
  const images = list.filter(file => file.image), docs = list.filter(file => !file.image);
  if (images.length && busy(item)) { notice("Images can be sent when this turn is finished."); return; }
  const data = promptWithFiles(text, docs);
  if (new TextEncoder().encode(data).length > 60000) { notice("That message is too long to send. Shorten it or remove a file."); return; }
  for (const file of images) act("addRef", { name: file.name, ...file.image, scope: "project", project_root: item.root, excluded_roots: [], once: true, attachment_chat: key });
  if (!busy(item) || (item.tasks || []).every(t => t.status === "completed")) {
    item.tasks = [];
    drawTasks(item);
  }
  if (item.pending_question?.options?.length) {
    item.pending_question = { title: "", options: [] };
    drawQuestion(item);
  }
  deliverPrompt(item, data);
  files.delete(key);
  drafts.set(key, "");
  send("chatView", { key, draft: "" });
  drawChips();
  hideSuggest();
  setInput("");
  drawCaught([]);
  stuck = true;
  $("log").scrollTop = $("log").scrollHeight;
}

/* "/" and "@" suggestions */
let suggestions = [], picked = 0;
function hideSuggest() { suggestions = []; $("suggest").hidden = true; $("input").setAttribute("aria-expanded", "false"); $("input").removeAttribute("aria-activedescendant"); }
function drawOptions(list, rows, at, prefix, choose) {
  list.replaceChildren(...rows.map((row, i) => {
    const node = el("div", { className: "option", id: `${prefix}-${i}`, role: "option", onmousedown: event => { event.preventDefault(); choose(i); } },
      el("span", { textContent: row.label }), el("span", { className: "hint", textContent: row.hint || "" }));
    node.setAttribute("aria-selected", String(i === at));
    return node;
  }));
  list.children[at]?.scrollIntoView({ block: "nearest" });
}
function showSuggest(rows) {
  suggestions = rows;
  picked = Math.min(picked, Math.max(0, rows.length - 1));
  if (!rows.length) { hideSuggest(); return; }
  $("suggest").hidden = false;
  $("input").setAttribute("aria-expanded", "true");
  $("input").setAttribute("aria-activedescendant", `s-${picked}`);
  drawOptions($("suggest"), rows, picked, "s", useSuggestion);
}
const wordAt = () => $("input").value.slice(0, $("input").selectionStart).match(/(?:^|\s)@([^\s@]*)$/);
function useSuggestion(i) {
  const row = suggestions[i], box = $("input");
  if (!row) return;
  if (row.file) {
    const word = wordAt(), end = box.selectionStart;
    if (word) box.setRangeText(row.file + " ", end - word[1].length, end, "end");
  } else box.value = row.label + " ";
  hideSuggest();
  grow();
  box.focus();
}
let mentionTimer = 0, lastMentionQuery = "";
function suggest() {
  const value = $("input").value, word = wordAt();
  picked = 0;
  clearTimeout(mentionTimer);
  if (/^\/\S*$/.test(value)) {
    const query = value.toLowerCase();
    const offered = [...localCommands(chat()), ...commands].filter(c => !c.hidden);
    const starts = c => c.cmd.toLowerCase().startsWith(query);
    showSuggest([...offered.filter(starts), ...offered.filter(c => !starts(c) && c.cmd.toLowerCase().includes(query.slice(1)))].slice(0, 60).map(c => ({ label: c.cmd, hint: c.desc })));
  } else if (word) {
    const query = word[1];
    lastMentionQuery = query;
    mentionTimer = setTimeout(() => { if (wordAt()?.[1] === query) act("mentionFiles", { data: query }); }, 100);
  } else hideSuggest();
}

$("composer").onsubmit = event => { event.preventDefault(); submit(); };
$("input").oninput = () => { grow(); suggest(); clearTimeout(wordTimer); wordTimer = setTimeout(askWords, 350); };
$("input").onfocus = () => { if (chat()) { act("commands"); checkLimits(); } };
$("input").onblur = () => { hideSuggest(); saveDraft(); };
$("input").onkeydown = event => {
  if (event.isComposing || event.keyCode === 229) return;
  if (suggestions.length) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) { event.preventDefault(); picked = (picked + step + suggestions.length) % suggestions.length; showSuggest(suggestions); return; }
    if (event.key === "Tab" || (event.key === "Enter" && suggestions[picked].label !== $("input").value.trim())) { event.preventDefault(); useSuggestion(picked); return; }
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); hideSuggest(); return; }
  }
  if (event.key === "ArrowUp" && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && !$("input").value) {
    const previous = chat()?.messages?.findLast(m => m.role === "you");
    if (previous) { event.preventDefault(); setInput(previous.text); saveDraft(); return; }
  }
  if (event.key === "Enter" && !event.shiftKey && (!model.prefs.send_ctrl || event.ctrlKey || event.metaKey)) { event.preventDefault(); submit(); }
};
$("input").onpaste = event => { const list = [...event.clipboardData.files]; if (list.length) { event.preventDefault(); attach(list); } };
$("composer").ondragover = event => event.preventDefault();
$("composer").ondrop = event => { if (event.dataTransfer.files.length) { event.preventDefault(); attach([...event.dataTransfer.files]); } };
$("files").onchange = event => { attach([...event.target.files]); event.target.value = ""; };
$("stop").onclick = () => act("stop");
$("attach").append(svg("attach"));
$("attach").onclick = () => $("files").click();

/* Dictation: voice.blood records and transcribes, this only shows where it is. */
let voice = "idle", voiceChat = "";
$("voice").append(svg("mic"));
function dictate() {
  if (!chat() || voice === "transcribing") return;
  if (voice === "recording") { send("voiceStop"); return; }
  voiceChat = model.selected;
  send("voiceStart");
}
function drawVoice(next) {
  voice = next || "idle";
  $("voice").className = "only " + voice;
  $("voice").ariaLabel = $("voice").title = { idle: "Dictate", recording: "Stop recording", transcribing: "Writing it down" }[voice];
  $("voice").ariaPressed = String(voice === "recording");
  $("voice").disabled = voice === "transcribing";
  $("input").placeholder = { idle: "Ask for anything", recording: "Listening. Click the microphone when you are done", transcribing: "Writing it down" }[voice];
  if (chat()) drawDelivery(chat());
}
function addDictation(raw) {
  // The engine marks silence and noises in brackets.
  const text = raw.replace(/\[[^\]]*\]|\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  if (!text) { notice("Nothing was heard."); return; }
  // It belongs to the chat it was spoken into, even after switching away.
  const add = have => have.trim() ? `${have.trimEnd()} ${text}` : text;
  const key = voiceChat || model.selected;
  if (key === model.selected) { setInput(add($("input").value)); askWords(); }
  else {
    const target = model.projects.find(p => idOf(p) === key);
    const next = add(drafts.get(key) ?? target?.draft ?? "");
    drafts.set(key, next);
    send("chatView", { key, draft: next });
  }
}
$("voice").onclick = dictate;
$("latest").onclick = () => { $("log").focus({preventScroll: true}); stuck = true; $("log").scrollTop = $("log").scrollHeight; $("latest").hidden = true; };
// Only the reader's own hand stops the following. The browser also moves the log when its content or height changes.
let hand = -Infinity;
const byHand = () => performance.now() - hand < 400;
for (const kind of ["wheel", "touchmove", "keydown"]) $("log").addEventListener(kind, () => { hand = performance.now(); }, { passive: true });
$("log").addEventListener("mousedown", event => { if (event.button === 0) hand = Infinity; $("log").dataset.mouse = ""; });
$("log").addEventListener("blur", () => { delete $("log").dataset.mouse; });
const releaseHand = () => { if (hand === Infinity) hand = performance.now(); };
window.addEventListener("mouseup", releaseHand);
window.addEventListener("blur", releaseHand);
window.addEventListener("dragend", releaseHand);
$("log").onscroll = () => {
  if (nearEnd()) stuck = true; else if (byHand()) stuck = false;
  $("latest").hidden = stuck;
};
// An approval or a taller message box shrinks the log; keep the newest message in sight.
new ResizeObserver(() => { if (stuck) $("log").scrollTop = $("log").scrollHeight; }).observe($("log"));
$("new-chat").onclick = () => newChat();
// The browser's own menu has nothing for this app, except on text.
document.addEventListener("contextmenu", event => {
  if (!event.target.closest("input, textarea, #term") && !String(getSelection())) event.preventDefault();
});
$("open-ssh").onclick = () => send("sshPicker");
$("open-folder").onclick = () => send("chooseProject");

/* Agent, model and access */
function positionPicker() {
  const picker = $("picker");
  if (picker.hidden) return;
  const box = $("composer").getBoundingClientRect();
  const top = $("bar").getBoundingClientRect().bottom + 8;
  const above = box.top - top - 8, below = innerHeight - box.bottom - 16;
  const compact = Math.max(above, below) < 144;
  picker.style.maxHeight = "";
  picker.style.top = "";
  picker.style.bottom = "";
  picker.classList.toggle("down", !compact && (below >= picker.scrollHeight || below > above));
  if (compact) {
    // At large text sizes neither side can fit even two rows. Use the chat area.
    picker.style.top = (top - box.top - $("composer").clientTop) + "px";
    picker.style.bottom = "auto";
    picker.style.maxHeight = Math.max(0, innerHeight - top - 8) + "px";
  } else {
    picker.style.maxHeight = (picker.classList.contains("down") ? below : above) + "px";
  }
}
window.addEventListener("resize", positionPicker);
function togglePicker(open = $("picker").hidden) {
  $("picker").hidden = !open;
  $("picker-toggle").setAttribute("aria-expanded", String(open));
  $("custom-row").hidden = true;
  if (!open) return;
  resetModelSearch();
  toggleEffort(false);
  openMeter(false);
  drawPicker(chat());
  positionPicker();
  $("picker").querySelector('[aria-checked="true"]:not(:disabled), button:not(:disabled)')?.focus();
}
$("picker-toggle").onclick = () => togglePicker();
$("effort-toggle").onclick = () => toggleEffort();
function resetModelSearch() {
  if (!$("model-search").value) return;
  $("model-search").value = "";
  $("model-search").dispatchEvent(new Event("input"));
}
$("agent").onchange = event => { resetModelSearch(); $("custom-row").hidden = true; act("provider", { data: event.target.value }); };
$("model").onchange = event => {
  $("custom-row").hidden = event.target.value !== "*";
  if (event.target.value === "*") { $("reasoning-group").hidden = true; $("custom").focus(); }
  else act("setModel", { model: event.target.value, effort: "" });
};
$("custom").onkeydown = event => {
  if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  const value = event.target.value.trim();
  if (!value) return;
  act("setModel", { model: value, effort: "" });
  event.target.value = "";
  $("custom-row").hidden = true;
  $("model-search").focus();
};
$("effort").oninput = () => { sliding = true; paintEffort(); };
$("access").onchange = event => act("accessMode", { mode: event.target.value });
$("meter").onclick = () => openMeter();
$("meter-compact").onclick = () => act("compact");
$("meter-inspect").onclick = () => { openMeter(false); showPanel("ctx"); };
$("meter-usage").onclick = () => { openMeter(false); openUsage(); };
$("crumb").onclick = event => chooseProject(event);
$("hello-project").onclick = event => chooseProject(event);
function chooseProject(event) {
  const here = idOf(homeOf(chat()));
  menu(event.currentTarget, [...sidebarProjects().map(p => ({ label: projectName(p), icon: lookOf(p), on: idOf(p) === here, toggle: true, run: () => newChat(idOf(p)) })),
    null, { label: "Open SSH workspace", run: () => send("sshPicker") }, { label: "Open folder", hint: shortcutHint("Ctrl O"), run: () => send("chooseProject") }, { label: "Import from GitHub", run: () => openGithub() }], { name: "Projects" });
}
const agentMarks = { codex: "openai", claude: "anthropic", gemini: "gemini", antigravity: "antigravity" };
choices($("agent"), option => {
  const binding = (model.bindings || []).find(b => "api:" + b.id === option.value);
  const name = binding ? logoFor(binding.base_url) : agentMarks[option.value];
  return el("i", { ariaHidden: "true" }, name ? logo(name) : option.textContent.slice(0, 1));
});
choices($("model"), null, $("model-search"));
choices($("reasoning"));
$("reasoning").onchange = () => {
  $("effort").value = $("reasoning").value;
  $("effort").dispatchEvent(new Event("change"));
};
dropdown($("access"), { up: true, end: true });

/* Under the box: where the agent works, on which branch, and what it may do. */
/* What is left of the agent's usage limit, worded in extras.blood. Kept by agent, so another chat shows it at once. */
const gauges = new Map();
let gaugeAgent = "";
/* Antigravity meters its model groups apart, so there another model means another reading. */
const gaugeKey = item => item.provider === "antigravity" ? `antigravity ${item.model || item.active_model}` : item.provider;
function drawGauge(item) {
  const key = gaugeKey(item);
  if (gaugeAgent !== key) { gaugeAgent = key; checkLimits(true); }
  const gauge = gauges.get(item.provider);
  $("gauge").hidden = !(gauge?.left >= 0);
  if ($("gauge").hidden) return;
  $("gauge").className = gauge.level;
  $("gauge").querySelector(".track i").style.width = gauge.left + "%";
  $("gauge-text").textContent = gauge.text;
  $("gauge").title = `${agentName(item.provider)} usage\n${gauge.detail}`;
  $("gauge").ariaLabel = `${agentName(item.provider)} usage, ${gauge.detail.replaceAll("\n", ". ")}`;
}
$("gauge").onclick = () => openUsage("limits");
let underKey = "", crumbKey = "";
function drawUnder(item) {
  drawGauge(item);
  const tree = item.root !== homeOf(item).root;
  const git = gits.get(idOf(item));
  const nextKey = [tree, sshHost, git?.branch || "", git?.dirty || 0].join("\0");
  if (underKey === nextKey) return;
  underKey = nextKey;
  $("env-btn").replaceChildren(svg(tree ? "branch" : "laptop"), tree ? "Worktree" : sshHost || "Local", svg("down"));
  $("branch-btn").hidden = !git?.branch;
  if (git?.branch) {
    $("branch-btn").replaceChildren(svg("branch"), el("span", { className: "label", textContent: git.branch }), ...(git.dirty ? [el("small", { textContent: `±${git.dirty}` })] : []), svg("down"));
    $("branch-btn").title = git.dirty ? `${git.branch}, ${git.dirty} uncommitted` : git.branch;
  }
}
$("env-btn").onclick = () => {
  const item = chat(), home = homeOf(item), tree = item.root !== home.root;
  menu($("env-btn"), [
    { label: sshHost ? "SSH checkout" : "Local checkout", hint: folder(home.root), icon: svg("laptop"), toggle: true, on: !tree, run: () => newChat(idOf(home)) },
    { label: "New worktree", hint: "Own folder and branch", icon: svg("branch"), run: async () => {
      const branch = await ask({ title: "Branch for the new worktree", value: "", action: "Create" });
      if (branch) send("newChat", { key: idOf(home), branch });
    } }
  ], { up: true, name: "Where the agent works" });
};
$("branch-btn").onclick = () => act("gitBranches");
function showBranches(list) {
  const git = gits.get(model.selected);
  menu($("branch-btn"), [
    ...list.names.map(name => ({ label: name, toggle: true, on: name === list.current, run: () => { if (name !== list.current) act("gitSwitch", { data: name }); } })), null,
    { label: "New branch", icon: svg("branch"), run: async () => { const name = await ask({ title: "Name of the new branch", value: "", action: "Create" }); if (name) act("gitSwitch", { data: name, create: true }); } },
    git?.dirty ? { label: `Show ${git.dirty} uncommitted`, icon: svg("changes"), run: () => showDiff(true) } : false
  ].filter(row => row !== false), { up: true, name: "Branches" });
}
document.addEventListener("mousedown", event => {
  if (!$("picker").hidden && !event.target.closest("#picker, #picker-toggle, .menu")) togglePicker(false);
  if (!event.target.closest("#effort-row")) toggleEffort(false);
  if (!event.target.closest("#context")) openMeter(false);
});

/* State from the engine */
const systemLight = matchMedia("(prefers-color-scheme: light)");
// Temporary narrow-window choices must not overwrite the desktop preference.
const narrowWorkspace = matchMedia("(max-width: 720px)");
let narrowSidebar = false;
function syncSidebar() {
  const visible = narrowWorkspace.matches ? narrowSidebar : !model.prefs?.sidebar_collapsed;
  document.body.classList.toggle("no-side", !visible);
  $("toggle-side").setAttribute("aria-expanded", String(visible));
}
function setNarrowSidebar(visible) {
  narrowSidebar = visible;
  syncSidebar();
}
narrowWorkspace.addEventListener("change", () => setNarrowSidebar(false));
let prefsKey = "";
function applyPrefs() {
  const p = model.prefs || {}, html = document.documentElement;
  const theme = p.theme || "system";
  const light = ["paper", "light"].includes(theme) || (theme === "system" && systemLight.matches);
  const nextKey = JSON.stringify([p.font_scale || 100, Boolean(p.high_contrast), Boolean(p.fun), Boolean(p.reduce_motion), p.accent || "", Boolean(p.compact), Boolean(p.wrap_code), Boolean(p.sidebar_collapsed), theme, p.chat_width || 46, light, p.terminal_history || 4000]);
  if (nextKey === prefsKey) return;
  prefsKey = nextKey;
  html.style.fontSize = (p.font_scale || 100) + "%";
  html.toggleAttribute("data-fun", Boolean(p.fun));
  html.dataset.contrast = p.high_contrast ? "high" : "";
  html.toggleAttribute("data-still", Boolean(p.reduce_motion));
  html.dataset.accent = p.accent || "";
  html.toggleAttribute("data-compact", Boolean(p.compact));
  html.toggleAttribute("data-wrap", Boolean(p.wrap_code));
  syncSidebar();
  html.dataset.theme = p.theme || "system";
  html.style.setProperty("--reading-width", (p.chat_width || 46) + "rem");
  html.toggleAttribute("data-light", light);
  paintTerminals();
}
systemLight.onchange = applyPrefs;
/* The engine names the parts this window already has instead of sending them again: conversations, reviews, images. */
function fillState(next, kept) {
  if (!kept) return next;
  const { refs, chats } = JSON.parse(kept);
  if (refs) next.refs = model.refs;
  const before = new Map(model.projects.map(p => [idOf(p), p]));
  for (const item of next.projects) {
    const old = before.get(idOf(item)), known = chats.find(c => c.id === idOf(item));
    if (!old || !known) continue;
    if (known.keep) item.messages = old.messages.slice(known.drop, known.drop + known.keep).concat(item.messages);
    for (const field of known.fields) item[field] = old[field];
  }
  return next;
}
/* A burst of tool calls sends many states between two frames; only the last one is drawn. */
let stateFrame = 0;
function takeState(next) {
  const active = new Set(next.projects.map(idOf));
  for (const project of model.projects) {
    const key = idOf(project);
    if (active.has(key)) continue;
    for (const cache of [drafts, splitDrafts, files, gits, habits, learned, meters, checks, deliveryOverrides, readingPositions]) cache.delete(key);
    if (splitShown === key) splitShown = "";
    if (baseline && JSON.parse(baseline.key)[0] === key) baseline = null;
  }
  model = next;
  if (shown !== model.selected || document.hidden) paintState();
  else stateFrame ||= requestAnimationFrame(paintState);
}
function paintState() {
  cancelAnimationFrame(stateFrame);
  stateFrame = 0;
  drawState();
  if ($("settings").open) drawSettings();
}
function drawState() {
  updateChecks();
  applyPrefs();
  const item = chat(), switched = shown !== model.selected;
  drawSide();
  drawInbox();
  $("empty").hidden = Boolean(item);
  const skip = document.querySelector(".skip");
  if (skip.hash !== (item ? "#input" : "#open-folder")) {
    skip.href = item ? "#input" : "#open-folder";
    skip.textContent = item ? "Skip to message" : "Skip to open folder";
  }
  $("toggle-side").hidden = !item;
  $("chat").hidden = $("head").hidden = $("toggle-panel").hidden = !item;
  $("side").hidden = !item;
  if (!item) { presence = null; $("think").hidden = true; delete $("think-time").dataset.timer; shown = ""; showPanel(null); return; }
  if (switched) {
    sliding = false;
    remoteText = "";
    if (!$("picker").hidden) togglePicker(false);
    toggleEffort(false);
    openMeter(false);
    hideSuggest();
    $("input").value = drafts.get(model.selected) ?? item.draft ?? "";
    commands = [];
    act("commands");
    $("limit").hidden = true;
    gaugeAgent = gaugeKey(item);
    checkLimits(true);
  }
  $("title").textContent = nameOf(item);
  $("archive-choice").hidden = !item.offer_archive || item.chat_archived || busy(item) || !!item.queued?.length;
  drawHabit();
  drawLearn();
  const home = homeOf(item), nextCrumb = [home?.icon || "folder", home?.tint || "", projectName(item)].join("\0");
  if (crumbKey !== nextCrumb) { crumbKey = nextCrumb; $("crumb").replaceChildren(lookOf(item), el("span", { textContent: projectName(item) })); }
  drawUnder(item);
  $("hello-project").textContent = projectName(item);
  $("hello-project").title = "Choose another project · " + projectName(item);
  drawLog();
  drawDock(item);
  if (switched) { grow(); drawChips(); if (stuck) $("log").scrollTop = $("log").scrollHeight; if (document.activeElement === document.body) $("input").focus(); }
  drawDiff(item, switched);
  if (switched) { askWords(); switchPanel(); }
  else if (!$("rpanel").hidden) {
    if (!$("timeline").hidden) drawTimeline();
    else if (!$("split-chat").hidden) drawSplit();
    else if (!$("points").hidden) drawPoints();
    else if (!$("ctx").hidden) drawContext();
    else if (!$("board").hidden) drawBoard();
    else if (!$("swarm").hidden) drawSwarm();
    else if (!$("review").hidden) syncReviewTrees();
  }
  $("serve-go").textContent = item.preview_running ? "Stop server" : "Start server";
}
