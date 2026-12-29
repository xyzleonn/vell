"use strict";
/* Swarm coordination panel for View2: launches real Vell chats with provider & model selection and opens them on click. */

const swarmCatalogs = new Map();
let swarmFilter = "all";
let swarmGoalDraft = "";
let swarmOwnerKey = "";
let swarmProvider = "";
let swarmModel = "";
let swarmLauncherOpen = false;
let swarmLauncherKey = "";

function swarmOwner(item) {
  return item ? (item.parent || idOf(item)) : "";
}

function swarmChatsFor(item) {
  const owner = swarmOwner(item);
  if (!owner) return [];
  return (model.projects || []).filter(p => !p.chat_archived && swarmOwner(p) === owner && p.category === "Swarm");
}

function swarmChatStatus(p) {
  if (p.waiting) return "waiting";
  if (p.running) return "running";
  if (p.phase === "failed" || p.status === "failed") return "failed";
  return "done";
}

function swarmStatusLabel(status) {
  return { running: "Working", waiting: "Needs approval", done: "Ready", failed: "Failed" }[status] || "Ready";
}

function swarmLastSummary(p) {
  const msgs = p.messages || [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i].role === "agent" && msgs[i].text?.trim()) {
      const line = msgs[i].text.trim().split("\n").find(l => l.trim() && !l.trim().startsWith("```"));
      if (line) return line.replace(/^#+\s*/, "").slice(0, 110);
    }
  }
  return p.waiting ? "Waiting for your approval in chat" : p.running ? "Working…" : "Click to open chat";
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
  const host = $("swarm");
  const item = chat();
  if (!host || !item || $("rpanel").hidden || host.hidden) return;

  const existingGoal = $("swarm-goal");
  if (existingGoal) swarmGoalDraft = existingGoal.value;

  syncSwarmOwner(item);

  const chats = swarmChatsFor(item);
  const catalog = swarmCatalogs.get(idOf(item)) || { squads: [], templates: [] };
  const running = chats.filter(p => p.running && !p.waiting).length;
  const waiting = chats.filter(p => p.waiting).length;
  const done = chats.length - running - waiting;
  const clearable = chats.filter(p => !p.running);
  // Never show an empty black panel: always keep launcher visible when no swarm chats exist.
  const showLauncher = chats.length === 0 || swarmLauncherOpen;

  if (!host.querySelector(".swarm-launch-slot")) {
    host.replaceChildren(
      el("div", { className: "swarm-head-slot" }),
      el("div", { className: "swarm-launch-slot" }),
      el("div", { className: "swarm-roster-slot" })
    );
    swarmLauncherKey = "";
  }
  const headSlot = host.querySelector(".swarm-head-slot");
  const launchSlot = host.querySelector(".swarm-launch-slot");
  const rosterSlot = host.querySelector(".swarm-roster-slot");

  // Header
  const pills = el("div", { className: "swarm-pills" });
  if (running) pills.append(el("span", { className: "swarm-pill" }, el("span", { className: "swarm-dot running" }), `${running} active`));
  if (waiting) pills.append(el("span", { className: "swarm-pill" }, el("span", { className: "swarm-dot waiting" }), `${waiting} waiting`));
  if (done || (!running && !waiting)) pills.append(el("span", { className: "swarm-pill" }, el("span", { className: "swarm-dot done" }), `${done} ready`));

  const headActions = el("div", { className: "swarm-head-actions" });
  if (clearable.length) {
    headActions.append(el("button", {
      type: "button",
      className: "outline",
      textContent: "Clear",
      title: "Archive finished swarm chats",
      onclick: () => {
        for (const p of clearable) send("archiveChat", { key: idOf(p), data: "1" });
      }
    }));
  }
  if (chats.length > 0) {
    const toggleBtn = el("button", {
      type: "button",
      className: showLauncher ? "outline" : "primary",
      textContent: showLauncher ? "Done" : "+ Launch",
      onclick: () => { swarmLauncherOpen = !swarmLauncherOpen; drawSwarm(); }
    });
    toggleBtn.setAttribute("aria-expanded", String(showLauncher));
    headActions.append(toggleBtn);
  }

  headSlot.replaceChildren(el("header", { className: "swarm-head" },
    el("div", { className: "swarm-head-row" }, el("h2", { textContent: "Swarm" }), pills),
    headActions
  ));

  // Launcher with Vell menu-backed Provider & Model pickers (no native selects).
  // Rebuilt only when its inputs change so typing and open menus survive state updates.
  const modelRows = swarmModelRows(swarmProvider);
  const nextLauncherKey = showLauncher ? JSON.stringify([
    swarmOwnerKey, swarmProvider, swarmModel,
    modelRows.length,
    (model.bindings || []).map(b => b.id),
    (catalog.squads || []).map(s => s.id),
    (catalog.templates || []).map(t => t.id)
  ]) : "";
  if (!showLauncher) {
    if (swarmLauncherKey) {
      launchSlot.replaceChildren();
      swarmLauncherKey = "";
    }
  } else if (nextLauncherKey !== swarmLauncherKey) {
    swarmLauncherKey = nextLauncherKey;
    const providerEntries = [...Object.entries(agents), ...(model.bindings || []).map(b => ["api:" + b.id, b.label])];
    const providerLabel = providerEntries.find(([id]) => id === swarmProvider)?.[1] || agentName(swarmProvider);
    const providerBtn = el("button", {
      id: "swarm-provider",
      type: "button",
      className: "select",
      ariaLabel: "Swarm provider",
      onclick: event => menu(event.currentTarget, providerEntries.map(([id, label]) => ({
        label,
        on: id === swarmProvider,
        run: () => {
          swarmProvider = id;
          swarmModel = "";
          if (!catalogs.has(swarmProvider)) send("listModels", { data: swarmProvider });
          drawSwarm();
        }
      })), { role: "listbox", name: "Swarm provider" })
    }, el("span", { className: "label", textContent: providerLabel }), svg("down"));
    providerBtn.setAttribute("aria-haspopup", "listbox");
    providerBtn.setAttribute("aria-expanded", "false");

    const modelLabel = modelRows.find(([id]) => id === swarmModel)?.[1] || swarmModel || "Default model";
    const modelBtn = el("button", {
      id: "swarm-model",
      type: "button",
      className: "select",
      ariaLabel: "Swarm model",
      onclick: event => menu(event.currentTarget, modelRows.map(([id, label]) => ({
        label,
        on: id === swarmModel,
        run: () => { swarmModel = id; drawSwarm(); }
      })), { role: "listbox", name: "Swarm model" })
    }, el("span", { className: "label", textContent: modelLabel }), svg("down"));
    modelBtn.setAttribute("aria-haspopup", "listbox");
    modelBtn.setAttribute("aria-expanded", "false");

    const pickerRow = el("div", { className: "swarm-pickers" },
      el("div", { className: "swarm-field" }, el("small", { textContent: "Provider" }), providerBtn),
      el("div", { className: "swarm-field" }, el("small", { textContent: "Model" }), modelBtn)
    );

    const goalInput = el("input", {
      id: "swarm-goal",
      type: "text",
      value: swarmGoalDraft,
      placeholder: "Shared goal for the swarm (optional)",
      ariaLabel: "Shared goal for the swarm",
      maxLength: 2000,
      oninput: e => { swarmGoalDraft = e.target.value; }
    });

    const launchPayload = extra => {
      act("swarmLaunch", {
        chats: true,
        provider: swarmProvider,
        model: swarmModel,
        task: goalInput.value.trim(),
        ...extra
      });
      swarmGoalDraft = "";
      swarmLauncherOpen = false;
    };

    const squadsGrid = el("div", { className: "swarm-squads" });
    for (const sq of catalog.squads || []) {
      squadsGrid.append(el("button", {
        type: "button",
        className: "swarm-squad",
        onclick: () => launchPayload({ squad: sq.id })
      },
        el("div", { className: "swarm-squad-top" },
          el("strong", { textContent: sq.label }),
          el("span", { className: "swarm-count", textContent: `${(sq.template_ids || []).length} chats` })
        ),
        el("span", { className: "swarm-squad-desc", textContent: sq.desc || "" })
      ));
    }

    const rolesRow = el("div", { className: "swarm-roles" });
    for (const tpl of catalog.templates || []) {
      rolesRow.append(el("button", {
        type: "button",
        className: "swarm-role-btn",
        title: tpl.summary || tpl.role,
        onclick: () => launchPayload({ template: tpl.id })
      }, el("span", { textContent: tpl.role })));
    }

    const customRole = el("input", { type: "text", placeholder: "Role (e.g. Docs Reviewer)", ariaLabel: "Custom agent role", maxLength: 80 });
    const customPrompt = el("textarea", { rows: 2, placeholder: "Instructions for this swarm chat…", ariaLabel: "Custom agent prompt", maxLength: 4000 });
    const customForm = el("form", {
      className: "swarm-custom-form",
      onsubmit: e => {
        e.preventDefault();
        const prompt = customPrompt.value.trim() || goalInput.value.trim();
        if (!prompt) { notice("Enter a prompt or goal first."); return; }
        launchPayload({ role: customRole.value.trim() || "Specialist", prompt });
        customRole.value = "";
        customPrompt.value = "";
      }
    },
      customRole,
      customPrompt,
      el("div", { className: "swarm-custom-foot" }, el("button", { type: "submit", className: "primary", textContent: "Start chat" }))
    );

    const launcher = el("div", { className: "swarm-launch" },
      pickerRow,
      goalInput,
      catalog.squads?.length ? el("div", { className: "swarm-group" }, el("small", { textContent: "Squads" }), squadsGrid) : "",
      catalog.templates?.length ? el("details", { className: "swarm-custom" },
        el("summary", { textContent: `Single role (${catalog.templates.length})` }),
        rolesRow
      ) : "",
      el("details", { className: "swarm-custom" },
        el("summary", { textContent: "Custom chat" }),
        customForm
      )
    );
    launchSlot.replaceChildren(launcher);
  }

  // Active Swarm chats list — clicking opens the real Vell chat!
  if (!chats.length) {
    rosterSlot.replaceChildren();
    return;
  }
  const filters = el("div", { className: "swarm-filters", role: "group", ariaLabel: "Filter swarm chats" },
    ...[
      ["all", `All (${chats.length})`],
      ["running", `Active (${running + waiting})`],
      ["done", `Ready (${done})`]
    ].map(([key, label]) => {
      const btn = el("button", {
        type: "button",
        className: "swarm-filter",
        textContent: label,
        onclick: () => { swarmFilter = key; drawSwarm(); }
      });
      btn.setAttribute("aria-pressed", String(swarmFilter === key));
      return btn;
    })
  );

  const visible = [...chats].reverse().filter(p => {
    if (swarmFilter === "all") return true;
    const active = p.running || p.waiting;
    return swarmFilter === "running" ? active : !active;
  });

  const roster = el("div", { className: "swarm-roster", role: "list", ariaLabel: "Swarm chats" });
  if (!visible.length) {
    roster.append(el("p", { className: "swarm-empty", textContent: "No swarm chats in this filter." }));
  } else {
    for (const p of visible) {
      const key = idOf(p);
      const status = swarmChatStatus(p);
      const meta = [agentName(p.provider), p.model || p.active_model].filter(Boolean).join(" · ");
      const openBtn = el("button", {
        type: "button",
        className: "swarm-card-main",
        title: `Open ${nameOf(p)} chat`,
        onclick: () => select(key)
      },
        el("div", { className: "swarm-card-top" },
          el("span", { className: "swarm-card-name" },
            el("span", { className: `swarm-dot ${status}` }),
            el("span", { className: "swarm-card-label", textContent: nameOf(p) })
          ),
          el("span", { className: "swarm-card-meta", textContent: meta || swarmStatusLabel(status) })
        ),
        el("span", { className: "swarm-card-line", textContent: swarmLastSummary(p) })
      );

      const rowActions = el("div", { className: "swarm-card-actions" },
        p.running
          ? el("button", { type: "button", className: "outline danger", textContent: "Stop", title: "Stop this agent", onclick: () => send("stop", { key }) })
          : el("button", { type: "button", className: "only", textContent: "×", ariaLabel: `Archive ${nameOf(p)}`, title: "Archive chat", onclick: () => send("archiveChat", { key, data: "1" }) })
      );

      const row = el("div", {
        className: "swarm-card-row" + (key === model.selected ? " current" : ""),
        role: "listitem"
      }, openBtn, rowActions);
      roster.append(row);
    }
  }

  rosterSlot.replaceChildren(filters, roster);
}
