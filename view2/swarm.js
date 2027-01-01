"use strict";
/* The Swarm tab: say what to do, pick who does it, start. Every agent is a real chat and opens on click. */

const swarmCatalogs = new Map();
/* What was typed and picked but not started, by project. */
const swarmDrafts = new Map();
let swarmOwnerKey = "";
let swarmProvider = "";
let swarmModel = "";
let swarmLauncherOpen = false;
let swarmLauncherKey = "";
let swarmRosterKey = "";
const swarmIcons = { feature: "rocket", polish: "fast", audit: "shield" };

function planModeHint(provider) {
  if (provider === "antigravity") return "Read-only access is not guaranteed. Review permissions.";
  if (provider === "claude") return "Review the plan before starting implementation";
  if (provider === "codex") return "Request a read-only sandbox";
  return "Disable file changes, commands and delegation in this chat";
}

function swarmOwner(item) {
  return item ? (item.parent || idOf(item)) : "";
}

function swarmChatsFor(item) {
  const owner = swarmOwner(item);
  if (!owner) return [];
  return (model.projects || []).filter(p => !p.chat_archived && swarmOwner(p) === owner && p.category === "Swarm");
}

/* In the order the list shows them: what needs you comes first. */
const swarmStates = { input: "Needs your OK", failed: "Failed", working: "Working", waiting: "Waiting", stopped: "Stopped", done: "Finished" };
function swarmState(p) {
  if (p.running) return p.waiting ? "input" : "working";
  if (p.queued?.length) return "waiting";
  if (p.phase === "failed") return "failed";
  return p.phase === "cancelled" ? "stopped" : "done";
}

function swarmLine(p, state) {
  if (state === "input") return "Open the chat to allow or refuse the next step.";
  const messages = p.messages || [];
  const last = messages[messages.length - 1];
  if (state === "working" && last?.role === "tool") return doing(last) + "…";
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role !== "agent") continue;
    const line = (messages[i].text || "").split("\n").find(l => l.trim() && !l.trim().startsWith("```"));
    if (line) return line.trim().replace(/^(#+|[-*]|\d+\.)\s+/, "").replace(/\*\*|`/g, "").slice(0, 160);
  }
  return state === "working" ? "Getting started…" : "Open the chat to see more.";
}

function swarmDraft() {
  if (!swarmDrafts.has(swarmOwnerKey)) swarmDrafts.set(swarmOwnerKey, { task: "", picked: null, role: "", prompt: "" });
  return swarmDrafts.get(swarmOwnerKey);
}

function syncSwarmOwner(item) {
  const owner = swarmOwner(item);
  if (owner !== swarmOwnerKey) {
    swarmOwnerKey = owner;
    swarmProvider = item.provider || "claude";
    swarmModel = item.model || "";
    swarmLauncherKey = "";
  } else if (!swarmProvider) {
    swarmProvider = item.provider || "claude";
    swarmModel = item.model || "";
  }
}

function openSwarm() {
  const item = chat();
  if (!item) return;
  syncSwarmOwner(item);
  if (!swarmCatalogs.has(idOf(item))) act("swarmTemplates");
  if (!catalogs.has(swarmProvider)) send("listModels", { data: swarmProvider });
  drawSwarm();
}

function receiveSwarmTemplates(key, catalog) {
  swarmCatalogs.set(key, catalog);
  swarmLauncherKey = "";
  if (key === model.selected && !$("rpanel").hidden && !$("swarm").hidden) drawSwarm();
}

function swarmModelRows(provider) {
  const raw = catalogs.get(provider)?.options || [];
  const list = provider === "antigravity" && typeof agyPicker === "function" ? agyPicker(raw, swarmModel) : raw;
  const rows = [["", "Default model"], ...list.map(o => [o.id, o.label || o.id])];
  if (swarmModel && !rows.some(([id]) => id === swarmModel)) rows.push([swarmModel, swarmModel]);
  return rows;
}

function drawSwarm() {
  const host = $("swarm"), item = chat();
  if (!host || !item || $("rpanel").hidden || host.hidden) return;
  syncSwarmOwner(item);
  if (!host.querySelector(".swarm-launch-slot")) {
    host.replaceChildren(...["head", "delegates", "launch", "roster"].map(name => el("div", { className: `swarm-${name}-slot` })));
    swarmLauncherKey = swarmRosterKey = "";
  }
  const chats = swarmChatsFor(item).map(p => ({ p, state: swarmState(p) }));
  // Without agents the panel is the form to start some.
  const open = !chats.length || swarmLauncherOpen;
  drawSwarmList(host, chats, open);
  drawSwarmDelegates(host.querySelector(".swarm-delegates-slot"), item);
  drawSwarmLauncher(host.querySelector(".swarm-launch-slot"), item, open, chats.length > 0);
}

// Provider delegates run inside this chat. They have no independent stop or archive action.
function drawSwarmDelegates(slot, item) {
  const turn = JSON.stringify([idOf(item), item.turn_id]);
  if (slot.dataset.turn !== turn) {
    slot.replaceChildren();
    slot.dataset.turn = turn;
  }
  const agents = (item.subagents || []).filter(a => a.turn_id && a.turn_id === item.turn_id);
  if (!agents.length) { slot.replaceChildren(); return; }
  if (!slot.firstChild) slot.append(el("section", { className: "panel-card" }, el("h3", { textContent: "Delegated in this turn" })));
  const card = slot.firstChild;
  const previous = new Map([...card.querySelectorAll("details")].map(node => [node.dataset.delegate, node]));
  for (const agent of agents) {
    let details = previous.get(agent.id);
    if (!details) {
      details = el("details", {}, el("summary"), el("p"), el("pre", { tabIndex: 0 }));
      details.dataset.delegate = agent.id;
      card.append(details);
    }
    previous.delete(agent.id);
    const [summary, prompt, output] = details.children;
    const label = agent.role + " · " + agent.status;
    if (summary.textContent !== label) summary.textContent = label;
    if (prompt.textContent !== agent.prompt) prompt.textContent = agent.prompt || "";
    const text = agent.output || (agent.status === "running" ? "Waiting for a result…" : "No separate result reported.");
    if (output.textContent !== text) output.textContent = text;
  }
  for (const node of previous.values()) node.remove();
}

function openSwarmDelegate(id) {
  showPanel("swarm");
  const target = [...$("swarm").querySelectorAll("[data-delegate]")].find(node => node.dataset.delegate === id);
  if (!target) return;
  target.open = true;
  target.firstChild.focus();
  target.scrollIntoView({ block: "nearest" });
}

function drawSwarmLauncher(slot, item, open, cancel) {
  if (!open) {
    if (slot.firstChild) slot.replaceChildren();
    swarmLauncherKey = "";
    return;
  }
  const catalog = swarmCatalogs.get(idOf(item)) || { squads: [], templates: [] };
  const modelRows = swarmModelRows(swarmProvider);
  // Built again only when its choices change, so typing and open menus survive state updates.
  const key = JSON.stringify([swarmOwnerKey, item.plan_mode, swarmProvider, swarmModel, cancel, modelRows, (model.bindings || []).map(b => [b.id, b.label]), catalog.squads.map(s => s.id), catalog.templates.map(t => t.id)]);
  if (key === swarmLauncherKey) return;
  swarmLauncherKey = key;
  const focused = slot.contains(document.activeElement) ? document.activeElement.id : "";
  const unfolded = slot.querySelector(".swarm-extra:not([hidden])");

  const draft = swarmDraft();
  if (!draft.picked && catalog.squads.length) draft.picked = new Set(catalog.squads[0].template_ids);
  const picked = draft.picked || new Set();
  const count = () => picked.size + (draft.prompt.trim() ? 1 : 0);

  const picker = (id, name, label, rows, on, run) => {
    const button = el("button", { id, type: "button", className: "select", ariaLabel: `${name}: ${label}`,
      onclick: () => menu(button, rows.map(([value, text]) => ({ label: text, on: value === on, run: () => { run(value); drawSwarm(); } })), { role: "listbox", name }) },
      el("span", { className: "label", textContent: label }), svg("down"));
    button.setAttribute("aria-haspopup", "listbox");
    button.setAttribute("aria-expanded", "false");
    return button;
  };
  const providers = [...Object.entries(agents), ...(model.bindings || []).map(b => ["api:" + b.id, b.label])];
  const provider = picker("swarm-provider", "Agent", agentName(swarmProvider), providers, swarmProvider, id => {
    swarmProvider = id;
    swarmModel = "";
    if (!catalogs.has(id)) send("listModels", { data: id });
  });
  const which = picker("swarm-model", "Model", modelRows.find(([id]) => id === swarmModel)?.[1] || swarmModel, modelRows, swarmModel, id => { swarmModel = id; });

  const task = el("textarea", { id: "swarm-task", rows: 2, ariaLabel: "What should they do?", value: draft.task, maxLength: 2000, placeholder: "What should they do? For example: add a dark mode switch",
    oninput: () => { draft.task = task.value; } });
  const teams = catalog.squads.map(squad => {
    const card = el("button", { type: "button", title: squad.desc, onclick: () => { picked.clear(); squad.template_ids.forEach(id => picked.add(id)); paint(); } },
      svg(swarmIcons[squad.id] || "branch"), squad.label);
    card.dataset.squad = squad.id;
    return card;
  });
  const roles = catalog.templates.map(role => {
    const box = el("input", { type: "checkbox", value: role.id, onchange: () => { if (box.checked) picked.add(role.id); else picked.delete(role.id); paint(); } });
    return el("label", { className: "swarm-role" }, el("span", {}, el("strong", { textContent: role.role }), el("small", { textContent: role.summary })), box);
  });
  const ownRole = el("input", { id: "swarm-own-role", type: "text", value: draft.role, maxLength: 60, placeholder: "Name, for example Translator", ariaLabel: "Name of your own agent", oninput: () => { draft.role = ownRole.value; } });
  const ownPrompt = el("textarea", { id: "swarm-own-prompt", rows: 2, value: draft.prompt, maxLength: 4000, placeholder: "What should it do?", ariaLabel: "Instructions for your own agent", oninput: () => { draft.prompt = ownPrompt.value; paint(); } });

  const extra = el("div", { className: "swarm-extra", hidden: !(unfolded || draft.prompt || draft.role) }, ownRole, ownPrompt);
  const own = el("button", { id: "swarm-own", type: "button", className: "swarm-role", onclick: () => { extra.hidden = !extra.hidden; own.setAttribute("aria-expanded", String(!extra.hidden)); if (!extra.hidden) ownRole.focus(); } },
    el("span", {}, el("strong", { textContent: "Your own agent" }), el("small", { textContent: "Tell it what to do." })), svg("plus"));
  own.setAttribute("aria-expanded", String(!extra.hidden));

  const start = el("button", { id: "swarm-start", type: "submit", className: "primary" });
  const who = el("p");
  const paint = () => {
    for (const card of teams) {
      const ids = catalog.squads.find(s => s.id === card.dataset.squad).template_ids;
      card.setAttribute("aria-pressed", String(ids.length === picked.size && ids.every(id => picked.has(id))));
    }
    for (const row of roles) row.lastChild.checked = picked.has(row.lastChild.value);
    const n = count();
    start.disabled = !n;
    start.textContent = n ? `Start ${n} agent${n > 1 ? "s" : ""}` : "Start";
    who.textContent = n ? `${n > 1 ? "Each agent" : "The agent"} gets its own chat, works in this project's folder and uses your ${agentName(swarmProvider)} limit.` : "Pick at least one agent.";
  };
  const form = el("form", { className: "swarm-launch", onsubmit: event => {
    event.preventDefault();
    if (start.disabled || !count()) return;
    start.disabled = true;
    const goal = draft.task.trim(), base = { chats: true, provider: swarmProvider, model: swarmModel };
    for (const { id } of catalog.templates) if (picked.has(id)) act("swarmLaunch", { ...base, template: id, task: goal });
    if (draft.prompt.trim()) act("swarmLaunch", { ...base, role: draft.role.trim() || "Own agent", prompt: draft.prompt.trim() + (goal ? `\n\nTask focus: ${goal}` : "") });
    swarmDrafts.delete(swarmOwnerKey);
    swarmLauncherOpen = false;
    // The first new chat puts the list here. If none comes, the form is ready again.
    setTimeout(() => { if (form.isConnected) { swarmLauncherKey = ""; drawSwarm(); } }, 3000);
  } },
    el("div", { className: "panel-box" }, task, el("div", { className: "panel-row" }, provider, which,
      ...(cancel ? [el("button", { type: "button", textContent: "Cancel", onclick: () => { swarmLauncherOpen = false; drawSwarm(); } })] : []), start)),
    ...(item.plan_mode ? [el("p", { textContent: "New Swarm chats can change files. Plan mode only applies to this chat." })] : []),
    who,
    el("div", { className: "swarm-teams", role: "group", ariaLabel: "Teams" }, ...teams),
    el("div", { className: "swarm-role-list", role: "group", ariaLabel: "Agents" }, ...roles, own),
    extra);
  form.onkeydown = event => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); form.requestSubmit(); } };
  paint();
  slot.replaceChildren(form);
  if (focused) $(focused)?.focus();
}

function drawSwarmList(host, chats, open) {
  const order = Object.keys(swarmStates);
  const rows = chats.map(({ p, state }) => ({ key: idOf(p), name: nameOf(p), state, line: swarmLine(p, state),
    label: p.phase === "stopping" && p.running ? "Stopping" : swarmStates[state],
    agent: [agentName(p.provider), p.model || p.active_model].filter(Boolean).join(" · ") }))
    .sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
  // An unchanged list keeps its nodes, and with them the focus and the pointer.
  const key = JSON.stringify([swarmOwnerKey, model.selected, open, rows]);
  if (key === swarmRosterKey) return;
  swarmRosterKey = key;
  const held = host.contains(document.activeElement) ? document.activeElement.dataset.swarm : "";
  const has = (...states) => rows.filter(row => states.includes(row.state));
  const running = has("input", "working"), over = has("done", "failed", "stopped"), asking = has("input").length, failed = has("failed").length;

  const button = (name, text, icon, run, className = "") => {
    const node = el("button", { type: "button", className, onclick: run }, icon ? svg(icon) : "", text);
    node.dataset.swarm = name;
    return node;
  };
  const intro = rows.length
    ? [`${has("done").length} of ${rows.length} finished`, asking && `${asking} need${asking > 1 ? "" : "s"} your OK`, failed && `${failed} failed`].filter(Boolean).join(" · ")
    : "Let several agents work on one task at the same time.";
  const actions = [];
  if (running.length > 1 || asking) actions.push(button("stop-all", running.length > 1 ? "Stop all" : "Stop", "", () => { for (const row of running) send("stop", { chat: row.key }); }));
  if (over.length) actions.push(button("clear", "Clear ended", "", () => { for (const row of over) send("archiveChat", { key: row.key, data: "1" }); }));
  if (rows.length && !open) actions.push(button("add", "Add agents", "plus", () => { swarmLauncherOpen = true; drawSwarm(); $("swarm-task").focus(); }, "outline"));
  host.querySelector(".swarm-head-slot").replaceChildren(el("header", { className: "panel-head" },
    el("div", {}, el("h2", { textContent: "Swarm" }), el("p", { role: "status", textContent: intro })),
    el("div", { className: "panel-actions" }, ...actions)));

  const list = el("div", { className: "swarm-list", role: "list", ariaLabel: "Agents" }, ...rows.map(row => {
    const state = el("span", { className: "swarm-state" }, svg(statusIcons[row.state] || "stop"), row.label);
    if (row.state === "working") { const time = el("span", { className: "time", ariaHidden: "true", textContent: elapsed(works.get(row.key)) }); time.dataset.timer = row.key; state.append(time); }
    const main = button("open " + row.key, "", "", () => select(row.key), "swarm-main");
    main.title = `Open the chat of ${row.name}`;
    main.replaceChildren(el("span", { className: "swarm-top" }, el("strong", { textContent: row.name }), state),
      el("span", { className: "swarm-line", textContent: row.line }), el("small", { textContent: row.agent }));
    const act = row.state === "input" ? button("side " + row.key, "Review", "", () => select(row.key), "primary")
      : row.state === "working" ? button("side " + row.key, "Stop", "", () => send("stop", { chat: row.key }), "outline")
      : button("side " + row.key, "", "close", () => send("archiveChat", { key: row.key, data: "1" }), "only");
    if (act.className === "only") act.title = act.ariaLabel = `Archive ${row.name}`;
    else act.ariaLabel = `${act.textContent} ${row.name}`;
    const card = el("div", { className: `swarm-card ${row.state}`, role: "listitem" }, main, act);
    if (row.key === model.selected) card.setAttribute("aria-current", "true");
    return card;
  }));
  host.querySelector(".swarm-roster-slot").replaceChildren(...(rows.length ? [list] : []));
  if (held) [...host.querySelectorAll("[data-swarm]")].find(node => node.dataset.swarm === held)?.focus();
}
