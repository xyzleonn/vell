"use strict";
/* Vell Remote — mobile-first iOS PWA & browser client. */

(() => {
  const $ = id => document.getElementById(id);
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };

  const AGENTS = {
    codex: "Codex",
    claude: "Claude Code",
    cursor: "Grok Build",
    opencode: "OpenCode",
    antigravity: "Antigravity",
    gemini: "Gemini CLI",
  };
  const EFFORTS = {
    codex: ["low", "medium", "high", "xhigh"],
    claude: ["low", "medium", "high", "max"],
    antigravity: ["low", "medium", "high", "xhigh", "max"],
  };

  let model = { projects: [], selected: "", prefs: {}, bindings: [] };
  let shown = "";
  let groups = [];
  let stuck = true;
  let chatFilter = "all";
  let approval = null;
  let inbox = [];
  let toastTimer = 0;
  let stateFrame = 0;
  let streamFrame = 0;
  let hasTimedWork = false;

  const works = new Map();
  const catalogs = new Map();
  const drafts = new Map();
  const pendingImages = new Map();

  const idOf = item => item?.id || item?.root || "";
  const chat = () => model.projects.find(item => idOf(item) === model.selected) || null;
  const homeOf = item => model.projects.find(p => idOf(p) === (item?.parent || idOf(item))) || item;
  const folder = path => String(path || "").split("/").filter(Boolean).at(-1) || path || "";
  const begun = item => Boolean(item?.messages?.some(m => m.role !== "status"));
  const nameOf = item => item?.title || (begun(item) ? folder(item?.root) : "New chat");
  const projectName = item => homeOf(item)?.label || folder(item?.root);
  const agentName = id => AGENTS[id] || model.bindings?.find(b => "api:" + b.id === id)?.label || id || "Agent";
  const busy = item => Boolean(item?.running);
  const can = (item, what) => item?.capabilities?.[what] !== false;
  const firstLine = text => String(text || "").trim().split("\n", 1)[0].slice(0, 140);

  const send = (op, fields = {}) => window.vellBridge?.send({ op, ...fields });
  const act = (op, fields = {}) => send(op, { chat: model.selected, ...fields });

  /* Safari fallback for <dialog closedby="any"> light-dismiss */
  function enableLightDismiss(dialog) {
    if ("closedBy" in HTMLDialogElement.prototype) return;
    dialog.addEventListener("click", event => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    });
  }

  for (const dialog of document.querySelectorAll("dialog")) enableLightDismiss(dialog);
  for (const btn of document.querySelectorAll("[data-close]")) {
    btn.addEventListener("click", () => $(btn.dataset.close)?.close());
  }

  /* iOS virtual keyboard viewport sync:
     Keep .shell full-bleed (inset: 0) when keyboard is closed because iOS standalone PWAs
     report a shorter visualViewport.height than the real screen height. Only pin to
     visualViewport while the virtual keyboard is actually open. */
  function syncViewportHeight() {
    const vv = window.visualViewport;
    if (!vv) return;
    const html = document.documentElement;
    const keyboardOpen = window.innerHeight - vv.height > 120;
    html.toggleAttribute("data-keyboard", keyboardOpen);
    if (keyboardOpen) {
      html.style.setProperty("--app-h", `${Math.round(vv.height)}px`);
      html.style.setProperty("--vv-top", `${Math.round(vv.offsetTop)}px`);
    } else {
      html.style.removeProperty("--app-h");
      html.style.removeProperty("--vv-top");
    }
    if (window.scrollY !== 0) window.scrollTo(0, 0);
    if (stuck) $("log").scrollTop = $("log").scrollHeight;
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", syncViewportHeight);
    window.visualViewport.addEventListener("scroll", syncViewportHeight);
    syncViewportHeight();
  }
  $("input").addEventListener("focus", () => {
    setTimeout(syncViewportHeight, 60);
    setTimeout(syncViewportHeight, 300);
  });
  $("input").addEventListener("blur", () => {
    setTimeout(() => {
      window.scrollTo(0, 0);
      syncViewportHeight();
    }, 60);
  });

  /* Theme & Preferences */
  const systemLight = matchMedia("(prefers-color-scheme: light)");
  function applyPrefs() {
    const p = model.prefs || {};
    const html = document.documentElement;
    const theme = p.theme || "system";
    const light = ["paper", "light"].includes(theme) || (theme === "system" && systemLight.matches);
    html.dataset.theme = theme;
    html.toggleAttribute("data-light", light);
    html.dataset.contrast = p.high_contrast ? "high" : "";
    html.toggleAttribute("data-still", Boolean(p.reduce_motion));
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      const bg = getComputedStyle(html).getPropertyValue("--bg").trim() || (light ? "#fcfcfc" : "#000000");
      metaTheme.setAttribute("content", bg);
    }
  }
  systemLight.addEventListener("change", applyPrefs);

  function showToast(text) {
    const node = $("toast");
    node.textContent = text;
    node.hidden = !text;
    clearTimeout(toastTimer);
    if (text) {
      toastTimer = setTimeout(() => { node.hidden = true; }, Math.max(3500, text.length * 70));
    }
  }

  /* Connection Status */
  window.onBridgeStatus = state => {
    const dot = $("conn-dot");
    dot.dataset.state = state;
    dot.title = state === "open" ? "Connected" : state === "connecting" ? "Connecting" : "Reconnecting";
    $("conn-banner").hidden = state === "open";
    if (state !== "open") {
      $("conn-text").textContent = state === "connecting" ? "Connecting to Vell…" : "Reconnecting to Vell…";
    }
  };
  $("reconnect-btn").addEventListener("click", () => window.vellBridge?.reconnect());

  /* Work Timers */
  function setWorks(list) {
    works.clear();
    hasTimedWork = false;
    for (const w of list || []) {
      if (w.timed) hasTimedWork = true;
      works.set(w.id, { ...w, from: performance.now() - (w.secs || 0) * 1000 });
    }
  }

  function formatElapsed(work) {
    if (!work?.timed) return "";
    const secs = Math.max(0, Math.floor((performance.now() - work.from) / 1000));
    const mins = Math.floor(secs / 60);
    if (secs < 60) return `${secs}s`;
    if (mins < 60) return `${mins}m`;
    return `${Math.floor(mins / 60)}h ${mins % 60}m`;
  }

  setInterval(() => {
    if (document.hidden || !hasTimedWork) return;
    for (const node of document.querySelectorAll("[data-timer]")) {
      const text = formatElapsed(works.get(node.dataset.timer));
      if (node.textContent !== text) node.textContent = text;
    }
  }, 1000);

  /* Incremental state hydration (mirrors view2/app.js fillState) */
  function fillState(next, kept) {
    if (!kept) return next;
    try {
      const { refs, chats } = JSON.parse(kept);
      if (refs) next.refs = model.refs;
      const before = new Map(model.projects.map(p => [idOf(p), p]));
      for (const item of next.projects || []) {
        const old = before.get(idOf(item));
        const known = (chats || []).find(c => c.id === idOf(item));
        if (!old || !known) continue;
        if (known.keep) {
          item.messages = (old.messages || []).slice(known.drop, known.drop + known.keep).concat(item.messages || []);
        }
        for (const field of known.fields || []) item[field] = old[field];
      }
    } catch {}
    return next;
  }

  /* Sidebar & Chats Sheet */
  function matchesFilter(item) {
    if (item.chat_archived) return false;
    const work = works.get(idOf(item));
    if (chatFilter === "input") return work?.state === "input";
    if (chatFilter === "active") return busy(item) || work?.state === "waiting";
    return true;
  }

  function selectChat(key) {
    if (!key) return;
    if (shown) drafts.set(shown, $("input").value);
    if (key !== model.selected) send("select", { key });
    if ($("chats-sheet").open) $("chats-sheet").close();
  }

  function buildChatList(container) {
    const owners = model.projects.filter(p => !p.parent).sort((a, b) => Number(b.project_pinned) - Number(a.project_pinned));
    const children = new Map();
    for (const item of model.projects) {
      if (!item.parent) continue;
      if (!children.has(item.parent)) children.set(item.parent, []);
      children.get(item.parent).push(item);
    }

    const nodes = [];
    for (const owner of owners) {
      const oid = idOf(owner);
      const chats = [owner, ...(children.get(oid) || [])].filter(matchesFilter);
      if (!chats.length) continue;

      nodes.push(el("div", { className: "project-group" },
        el("span", { textContent: projectName(owner) }),
        el("button", {
          type: "button",
          className: "link-btn",
          textContent: "+ New",
          ariaLabel: `New chat in ${projectName(owner)}`,
          onclick: () => {
            send("newChat", { key: oid });
            if ($("chats-sheet").open) $("chats-sheet").close();
          },
        }),
      ));

      for (const item of chats) {
        const key = idOf(item);
        const work = works.get(key);
        const isCurrent = key === model.selected;
        const meta = el("span", { className: "chat-item-meta" });
        if (work?.state === "input") {
          meta.classList.add("input");
          meta.textContent = "Needs you";
        } else if (work?.state === "working" || busy(item)) {
          meta.classList.add("working");
          if (work?.timed) {
            meta.dataset.timer = key;
            meta.textContent = formatElapsed(work);
          } else {
            meta.textContent = "Working";
          }
        }
        const row = el("button", {
          type: "button",
          className: "chat-item",
          onclick: () => selectChat(key),
        }, el("span", { className: "chat-item-name", textContent: nameOf(item) }), meta);
        if (isCurrent) row.setAttribute("aria-current", "true");
        nodes.push(row);
      }
    }

    if (!nodes.length) {
      nodes.push(el("div", { className: "empty-state" },
        el("p", { textContent: chatFilter === "all" ? "No open chats." : "No chats match this filter." })));
    }
    container.replaceChildren(...nodes);
  }

  function drawChatLists() {
    for (const group of [$("side-filters"), $("sheet-filters")]) {
      for (const btn of group.querySelectorAll("[data-filter]")) {
        btn.classList.toggle("active", btn.dataset.filter === chatFilter);
      }
    }
    buildChatList($("side-list"));
    if ($("chats-sheet").open) buildChatList($("sheet-list"));
  }

  for (const group of [$("side-filters"), $("sheet-filters")]) {
    group.addEventListener("click", event => {
      const btn = event.target.closest("[data-filter]");
      if (!btn) return;
      chatFilter = btn.dataset.filter;
      drawChatLists();
    });
  }

  /* Conversation Log */
  const kindOf = role => (role === "tool" || role === "thinking") ? "work" : (["you", "agent", "error"].includes(role) ? role : "status");
  function groupsOf(item) {
    const out = [];
    for (const message of item.messages || []) {
      if (message.role === "thinking" && model.prefs?.show_thinking === false) continue;
      const kind = kindOf(message.role);
      const last = out.at(-1);
      if (kind === "work" && last?.kind === "work") last.items.push(message);
      else out.push({ kind, message, text: message.text || "", items: kind === "work" ? [message] : null });
    }
    return out;
  }

  function workBody(group) {
    return group.items.map(m => (m.role === "thinking" ? "Thinking\n" : "") + String(m.text || "").trim()).join("\n\n");
  }

  function drawGroup(group, old) {
    if (old?.kind === group.kind) {
      group.node = old.node;
    } else {
      group.node = group.kind === "work"
        ? el("details", { className: "work" }, el("summary"), el("pre", { tabIndex: 0 }))
        : el("div", { className: `msg ${group.kind}` });
    }
    const { node, kind } = group;
    if (kind === "work") {
      const tools = group.items.filter(m => m.role === "tool").length;
      const label = tools ? `${tools} ${tools === 1 ? "step" : "steps"}` : "Thinking";
      if (node.firstChild.textContent !== label) node.firstChild.textContent = label;
      const fill = () => {
        if (node.open) {
          const text = workBody(group);
          if (node.lastChild.textContent !== text) node.lastChild.textContent = text;
        }
      };
      node.ontoggle = fill;
      fill();
    } else if (old?.node !== node || old.text !== group.text) {
      if (kind === "agent") {
        renderMarkdown(node, group.text, text => send("copy", { data: text }));
      } else if (kind === "you") {
        node.replaceChildren(el("div", { textContent: group.text }));
      } else {
        node.textContent = group.text;
      }
    }
  }

  const nearEnd = () => {
    const log = $("log");
    return log.scrollHeight - log.scrollTop - log.clientHeight < 90;
  };

  $("log").addEventListener("scroll", () => {
    stuck = nearEnd();
    $("jump-latest").hidden = stuck;
  }, { passive: true });

  $("jump-latest").addEventListener("click", () => {
    stuck = true;
    $("log").scrollTop = $("log").scrollHeight;
    $("jump-latest").hidden = true;
  });

  function drawLog() {
    const item = chat();
    if (!item) return;
    const log = $("log");
    const switched = shown !== idOf(item);
    const follow = switched || stuck;
    if (switched) {
      groups = [];
      log.replaceChildren();
      shown = idOf(item);
    }

    const next = groupsOf(item);
    const same = (a, b) => a && b && a.kind === b.kind && (a.kind === "work" ? a.items[0]?.text === b.items[0]?.text : a.text === b.text);
    if (groups.length > 1 && next.length > 1 && !same(groups[0], next[0])) {
      const cut = groups.findIndex((g, i) => same(g, next[0]) && same(groups[i + 1], next[1]));
      if (cut > 0) groups.splice(0, cut).forEach(g => g.node.remove());
    }

    const footer = log.querySelector(".worked-note");
    next.forEach((group, i) => {
      const old = groups[i];
      drawGroup(group, old);
      if (old && old.node !== group.node) old.node.replaceWith(group.node);
      else if (!old) log.insertBefore(group.node, footer);
    });
    groups.slice(next.length).forEach(g => g.node.remove());
    groups = next;

    const working = busy(item) && !item.waiting;
    drawWorkingRow(item, working);
    const work = works.get(idOf(item));
    const over = busy(item) ? "" : work?.worked || "";
    if (over) {
      const note = footer || el("div", { className: "worked-note" });
      if (note.textContent !== over) note.textContent = over;
      if (!note.isConnected) log.append(note);
    } else if (footer) {
      footer.remove();
    }

    if (follow) {
      stuck = true;
      log.scrollTop = log.scrollHeight;
    }
    $("jump-latest").hidden = stuck;
  }

  function drawWorkingRow(item, working) {
    const row = $("working-row");
    row.hidden = !working;
    if (!working) return;
    const work = works.get(idOf(item));
    const last = groups.at(-1);
    const step = last?.kind === "work" && last.items.at(-1);
    const activeText = (work?.state === "working" && work.label !== "Working")
      ? work.label
      : (step?.role === "tool" && step.step) || (last?.kind === "agent" ? "Writing" : "Thinking");
    $("working-text").textContent = activeText;
    const timeEl = $("working-time");
    if (work?.timed) {
      timeEl.dataset.timer = idOf(item);
      timeEl.textContent = formatElapsed(work);
    } else {
      delete timeEl.dataset.timer;
      timeEl.textContent = "";
    }
  }

  function streamChunk(key, role, text, used) {
    const item = model.projects.find(p => idOf(p) === key);
    if (!item || !text) return;
    item.messages ||= [];
    const last = item.messages.at(-1);
    if (last?.role === role && last.agent === item.provider) last.text += text;
    else item.messages.push({ role, text, agent: item.provider, model: used || "" });
    if (key === model.selected && !streamFrame) {
      streamFrame = requestAnimationFrame(() => {
        streamFrame = 0;
        drawLog();
      });
    }
  }

  /* Approvals (inline + cross-chat sheet) */
  function drawApproval(next) {
    approval = next?.title ? next : null;
    const box = $("approval-card");
    const key = approval ? JSON.stringify(approval) : "";
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.hidden = !approval;
    if (!approval) {
      box.replaceChildren();
      return;
    }
    const id = approval.id || "";
    const buttons = (approval.options || []).map((option, at) => el("button", {
      type: "button",
      className: at === 0 ? "btn primary" : "btn",
      textContent: option.label,
      onclick: () => {
        buttons.forEach(b => { b.disabled = true; });
        act("approvalDecision", { data: option.value, id });
      },
    }));
    box.replaceChildren(
      el("div", { className: "approval-label", textContent: "Approval needed" }),
      el("pre", { textContent: approval.title, tabIndex: 0 }),
      el("div", { className: "approval-actions" }, ...buttons),
    );
  }

  function drawInbox() {
    const total = inbox.reduce((sum, entry) => sum + (entry.count || 0), 0);
    $("open-approvals").hidden = total === 0;
    $("approvals-count").textContent = String(total);
    if (!$("approvals-sheet").open) return;

    const cards = [];
    for (const entry of inbox) {
      const item = model.projects.find(p => idOf(p) === entry.chat);
      const q = entry.question;
      if (!item || !q) continue;
      const buttons = (q.options || []).map((option, at) => el("button", {
        type: "button",
        className: at === 0 ? "btn primary" : "btn",
        textContent: option.label,
        onclick: () => {
          buttons.forEach(b => { b.disabled = true; });
          send("approvalDecision", { chat: entry.chat, id: q.id, data: option.value });
        },
      }));
      cards.push(el("article", { className: "approval-card" },
        el("div", { className: "section-head" },
          el("button", {
            type: "button",
            className: "link-btn",
            textContent: `${nameOf(item)} · ${projectName(item)}`,
            onclick: () => {
              $("approvals-sheet").close();
              selectChat(entry.chat);
            },
          }),
          entry.count > 1 ? el("span", { className: "row-meta", textContent: `+${entry.count - 1} more` }) : "",
        ),
        el("pre", { textContent: q.title, tabIndex: 0 }),
        el("div", { className: "approval-actions" }, ...buttons),
      ));
    }

    $("approvals-body").replaceChildren(
      ...(cards.length ? cards : [el("div", { className: "empty-state" }, el("p", { textContent: "No pending approvals." }))]),
    );
  }

  /* Queue & Dock Controls */
  function drawQueue(item) {
    const waiting = item.queued || [];
    const bar = $("queue-bar");
    bar.hidden = !waiting.length;
    bar.replaceChildren(...waiting.map((text, at) => el("div", { className: "queue-row" },
      el("span", { textContent: `${item.queue_paused ? "Paused" : "Queued"}: ${firstLine(text)}` }),
      el("button", {
        type: "button",
        className: "link-btn",
        textContent: "Remove",
        onclick: () => act("unqueue", { at, from: text }),
      }),
    )));
  }

  function currentCatalog(item) {
    return catalogs.get(item.provider)?.options || [];
  }

  function drawDock(item) {
    const isBusy = busy(item);
    $("stop-btn").hidden = !isBusy;
    $("send-btn").hidden = false;
    $("plan-toggle").hidden = !can(item, "plan");
    $("plan-toggle").setAttribute("aria-pressed", String(Boolean(item.plan_mode)));
    $("attach-btn").hidden = !can(item, "images");

    const catalog = currentCatalog(item);
    const chosenId = item.model || item.active_model || "";
    const found = catalog.find(o => o.id === chosenId);
    const label = [agentName(item.provider), found?.label || chosenId].filter(Boolean).join(" · ");
    $("model-label").textContent = label;
    drawQueue(item);
    drawChips();
  }

  /* Agent & Model Sheet */
  function drawControlsSheet() {
    const item = chat();
    if (!item || !$("controls-sheet").open) return;

    const providerList = [
      ...Object.entries(AGENTS),
      ...(model.bindings || []).map(b => ["api:" + b.id, b.label]),
    ];
    $("agent-choices").replaceChildren(...providerList.map(([id, label]) => {
      const btn = el("button", {
        type: "button",
        className: "choice-btn",
        textContent: label,
        onclick: () => {
          act("provider", { data: id });
          act("listModels");
        },
      });
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", String(item.provider === id));
      return btn;
    }));

    const catalog = currentCatalog(item);
    const rows = [
      ["", item.active_model && !item.model ? `Default (${item.active_model})` : "Default"],
      ...catalog.map(o => [o.id, o.label || o.id]),
    ];
    if (item.model && !catalog.some(o => o.id === item.model)) rows.push([item.model, item.model]);

    $("model-choices").replaceChildren(...rows.map(([id, label]) => {
      const btn = el("button", {
        type: "button",
        className: "choice-btn",
        textContent: label,
        onclick: () => act("setModel", { model: id, effort: item.effort || "" }),
      });
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", String((item.model || "") === id));
      return btn;
    }));

    const selectedModel = catalog.find(o => o.id === (item.model || item.active_model));
    const levels = selectedModel?.efforts?.length ? selectedModel.efforts : EFFORTS[item.provider] || [];
    $("effort-section").hidden = !levels.length;
    if (levels.length) {
      $("effort-choices").replaceChildren(...levels.map(level => {
        const btn = el("button", {
          type: "button",
          className: "choice-btn",
          textContent: level,
          onclick: () => act("setModel", { model: item.model || "", effort: level }),
        });
        btn.setAttribute("role", "radio");
        btn.setAttribute("aria-checked", String((item.effort || "medium") === level));
        return btn;
      }));
    }

    $("sheet-plan-btn").disabled = !can(item, "plan");
    $("sheet-plan-state").textContent = item.plan_mode ? "On" : "Off";
  }

  /* Image Attachments */
  const readUrl = blob => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

  async function shrinkImage(file) {
    const url = await readUrl(file);
    if (url.length < 900000) return { data_url: url, mime: file.type, size: file.size };
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    const canvas = el("canvas", { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    const small = canvas.toDataURL("image/jpeg", 0.85);
    return { data_url: small, mime: "image/jpeg", size: Math.round(small.length * 0.75) };
  }

  function drawChips() {
    const list = pendingImages.get(model.selected) || [];
    const box = $("chips");
    box.hidden = !list.length;
    box.replaceChildren(...list.map((entry, idx) => el("span", { className: "chip" },
      el("img", { src: entry.image.data_url, alt: entry.name }),
      el("span", { textContent: entry.name }),
      el("button", {
        type: "button",
        className: "link-btn",
        textContent: "×",
        ariaLabel: `Remove ${entry.name}`,
        onclick: () => {
          pendingImages.set(model.selected, list.filter((_, i) => i !== idx));
          drawChips();
        },
      }),
    )));
  }

  $("attach-btn").addEventListener("click", () => $("photo-input").click());
  $("photo-input").addEventListener("change", async event => {
    const item = chat();
    const files = [...(event.target.files || [])];
    event.target.value = "";
    if (!item || !files.length) return;
    const key = model.selected;
    for (const file of files) {
      const list = pendingImages.get(key) || [];
      if (list.length >= 4) { showToast("Up to 4 images per message."); break; }
      try {
        const image = await shrinkImage(file);
        pendingImages.set(key, [...list, { name: file.name || "Photo", image }]);
      } catch {
        showToast(`Could not read ${file.name || "image"}.`);
      }
    }
    drawChips();
  });

  /* Composer Input & Submit */
  function growInput() {
    const box = $("input");
    box.style.height = "auto";
    box.style.height = Math.min(box.scrollHeight, 140) + "px";
  }

  $("input").addEventListener("input", () => {
    growInput();
    if (shown) drafts.set(shown, $("input").value);
  });

  $("input").addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing && window.innerWidth >= 820) {
      event.preventDefault();
      $("composer").requestSubmit();
    }
  });

  $("composer").addEventListener("submit", event => {
    event.preventDefault();
    const item = chat();
    if (!item) return;
    const key = model.selected;
    const text = $("input").value.trim();
    const imgs = pendingImages.get(key) || [];
    if (!text && !imgs.length) return;
    if (imgs.length && busy(item)) {
      showToast("Images can be sent when this turn finishes.");
      return;
    }
    const data = text || "Look at the attached image.";
    if (new TextEncoder().encode(data).length > 60000) {
      showToast("Message is too long to send.");
      return;
    }
    for (const entry of imgs) {
      act("addRef", {
        name: entry.name,
        ...entry.image,
        scope: "project",
        project_root: item.root,
        excluded_roots: [],
        once: true,
        attachment_chat: key,
      });
    }
    act("prompt", { data, mode: model.prefs?.queue_by_default ? "queue" : "" });
    pendingImages.delete(key);
    drafts.set(key, "");
    $("input").value = "";
    growInput();
    drawChips();
    stuck = true;
    $("log").scrollTop = $("log").scrollHeight;
  });

  /* Topbar & Sheet Actions */
  $("stop-btn").addEventListener("click", () => act("stop"));
  $("plan-toggle").addEventListener("click", () => {
    const item = chat();
    if (item) act("planMode", { data: item.plan_mode ? "0" : "1" });
  });
  $("open-chats").addEventListener("click", () => {
    $("chats-sheet").showModal();
    drawChatLists();
  });
  $("title-btn").addEventListener("click", () => {
    if (window.innerWidth < 820) {
      $("chats-sheet").showModal();
      drawChatLists();
    } else {
      openRename();
    }
  });
  $("open-controls").addEventListener("click", () => {
    $("controls-sheet").showModal();
    act("listModels");
    drawControlsSheet();
  });
  $("open-approvals").addEventListener("click", () => {
    $("approvals-sheet").showModal();
    drawInbox();
  });
  $("new-chat-btn").addEventListener("click", () => {
    const item = chat();
    if (!item) return;
    send("newChat", { key: idOf(homeOf(item)) });
  });
  $("refresh-models").addEventListener("click", () => act("listModels"));
  $("sheet-plan-btn").addEventListener("click", () => {
    const item = chat();
    if (item) act("planMode", { data: item.plan_mode ? "0" : "1" });
  });
  $("sheet-compact-btn").addEventListener("click", () => {
    act("compact");
    $("controls-sheet").close();
    showToast("Compacting conversation…");
  });

  function openRename() {
    const item = chat();
    if (!item) return;
    $("rename-input").value = nameOf(item);
    $("rename-dialog").showModal();
    $("rename-input").select();
  }
  $("sheet-rename-btn").addEventListener("click", () => {
    $("controls-sheet").close();
    openRename();
  });
  $("rename-form").addEventListener("submit", event => {
    event.preventDefault();
    const item = chat();
    const title = $("rename-input").value.trim();
    if (item && title) send("renameChat", { key: idOf(item), data: title });
    $("rename-dialog").close();
  });

  /* Full State Paint */
  function paintState() {
    cancelAnimationFrame(stateFrame);
    stateFrame = 0;
    applyPrefs();
    drawChatLists();
    drawInbox();

    const item = chat();
    $("empty-state").hidden = Boolean(item);
    $("log").hidden = !item;
    $("dock").hidden = !item;
    $("new-chat-btn").hidden = !item;

    if (!item) {
      shown = "";
      $("chat-title").textContent = "Vell";
      $("chat-sub").textContent = "No active chat";
      return;
    }

    const switched = shown !== idOf(item);
    $("chat-title").textContent = nameOf(item);
    $("chat-sub").textContent = projectName(item);
    if (switched) {
      $("input").value = drafts.get(idOf(item)) ?? item.draft ?? "";
      growInput();
      if (!catalogs.has(item.provider)) act("listModels");
    }

    drawLog();
    drawDock(item);
    drawControlsSheet();
  }

  function takeState(next) {
    model = next;
    if (shown !== model.selected || document.hidden) paintState();
    else stateFrame ||= requestAnimationFrame(paintState);
  }

  /* Incoming Messages from web.c / main.blood */
  window.receive = message => {
    if (!message || typeof message !== "object") return;
    const parse = () => JSON.parse(message.data);
    switch (message.kind) {
      case "state":
        takeState(fillState(parse(), message.tab));
        break;
      case "prefs":
        model.prefs = parse();
        applyPrefs();
        drawLog();
        break;
      case "work":
        setWorks(parse());
        drawChatLists();
        if (chat()) drawWorkingRow(chat(), busy(chat()) && !chat().waiting);
        break;
      case "chunk":
        streamChunk(message.key, "agent", message.data, message.tab);
        break;
      case "thinking":
        streamChunk(message.key, "thinking", message.data);
        break;
      case "approval":
        if (!message.key || message.key === model.selected) drawApproval(parse());
        break;
      case "inbox":
        inbox = parse() || [];
        drawInbox();
        break;
      case "models": {
        const catalog = parse();
        if (catalog?.provider) catalogs.set(catalog.provider, catalog);
        if (chat()) {
          drawDock(chat());
          drawControlsSheet();
        }
        break;
      }
      case "promptRejected":
        if (message.key === model.selected) {
          const prev = $("input").value;
          $("input").value = [message.data, prev].filter(Boolean).join("\n");
          growInput();
        }
        break;
      case "notice":
      case "activity":
        if (message.data && message.data !== "Open a folder to start." && message.data !== "Refreshed Git diff.") {
          showToast(message.data);
        }
        break;
    }
  };

  /* Boot */
  applyPrefs();
  if (window.vellBridge) window.onBridgeStatus(window.vellBridge.getStatus());
  send("ready");
})();
