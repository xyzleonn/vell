"use strict";
/* Menus, dropdowns and questions. Look and behavior follow T3 Code's menu, select and dialog (MIT, vendor/t3code-LICENSE). */

let openMenu = null;
const closedAt = new WeakMap();
/* rows: { label, hint, icon, on, toggle, off, danger, run }. `toggle` draws the state as a check, `off` greys the row out. A row that is null draws a line. */
function menu(anchor, rows, { point, up = false, end = false, role = "menu", name = "" } = {}) {
  openMenu?.hidePopover();
  // A click on the open menu's own button has just closed it.
  if (!point && performance.now() - (closedAt.get(anchor) ?? -1000) < 200) return;
  const items = rows.filter(Boolean), option = role === "listbox" ? "option" : "menuitem";
  // Manual popover avoids native light-dismiss closing right-click menus on mouseup
  // (on Linux/macOS, contextmenu fires on button press before pointerup).
  const box = el("div", { className: "menu", tabIndex: -1, popover: "manual", role, ariaLabel: name });
  const dismiss = new AbortController();
  let at = items.findIndex(row => row.on), typed = "", typedAt = 0;
  const nodes = items.map((row, i) => {
    const node = el("div", { className: row.danger ? "item danger" : "item", role: row.toggle ? "menuitemcheckbox" : option, id: `menu-${i}`, onclick: () => pick(i), onpointermove: () => { if (at !== i) mark(i); } });
    if (row.icon) node.append(row.icon);
    node.append(el("span", { className: "label", textContent: row.label }));
    if (row.hint) node.append(el("span", { className: "hint", textContent: row.hint }));
    if (role === "listbox") { node.setAttribute("aria-selected", String(Boolean(row.on))); if (row.on) node.append(svg("check")); }
    if (row.toggle) { node.setAttribute("aria-checked", String(Boolean(row.on))); if (row.on) node.append(svg("check")); }
    if (row.off) node.setAttribute("aria-disabled", "true");
    return node;
  });
  const mark = i => {
    nodes[at]?.classList.remove("at");
    at = i;
    nodes[at]?.classList.add("at");
    if (nodes[at]) box.setAttribute("aria-activedescendant", nodes[at].id);
  };
  const pick = i => { if (!items[i] || items[i].off) return; box.hidePopover(); items[i].run(); };
  let next = 0;
  box.append(...rows.map(row => row ? nodes[next++] : el("div", { className: "rule", role: "separator" })));
  box.onkeydown = event => {
    const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? items.length - 1 : at - 1, Home: 0, End: items.length - 1 }[event.key];
    event.stopPropagation();
    if (event.timeStamp - typedAt >= 700) typed = "";
    if (to !== undefined) {
      event.preventDefault();
      if (!items.length) return;
      mark((to + items.length) % items.length);
      nodes[at]?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" || (event.key === " " && !typed)) { event.preventDefault(); pick(at); }
    else if (event.key === "Tab" || event.key === "Escape") { event.preventDefault(); box.hidePopover(); }
    else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      typed = event.timeStamp - typedAt < 700 ? typed + event.key.toLowerCase() : event.key.toLowerCase();
      typedAt = event.timeStamp;
      const found = items.findIndex(row => row.label.toLowerCase().startsWith(typed));
      if (found >= 0) { mark(found); nodes[at]?.scrollIntoView({ block: "nearest" }); }
    }
  };
  box.addEventListener("toggle", event => {
    if (event.newState !== "closed") return;
    dismiss.abort();
    if (openMenu === box) openMenu = null;
    anchor.removeAttribute("data-open");
    if (anchor.hasAttribute("aria-expanded")) anchor.setAttribute("aria-expanded", "false");
    box.remove();
    if (document.activeElement === document.body && anchor.isConnected) anchor.focus();
  });
  // Inside an open dialog the rest of the page cannot be clicked.
  (anchor.closest("dialog") || document.body).append(box);
  box.showPopover();
  const close = () => {
    dismiss.abort();
    if (box.matches(":popover-open")) box.hidePopover();
  };
  document.addEventListener("pointerdown", event => {
    if (!box.contains(event.target)) {
      if (anchor.contains(event.target)) closedAt.set(anchor, performance.now());
      close();
    }
  }, { capture: true, signal: dismiss.signal });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
  }, { capture: true, signal: dismiss.signal });
  openMenu = box;
  anchor.setAttribute("data-open", "");
  if (anchor.hasAttribute("aria-expanded")) anchor.setAttribute("aria-expanded", "true");
  const from = point ? { left: point.x, right: point.x, top: point.y, bottom: point.y, width: 0 } : anchor.getBoundingClientRect(), gap = point ? 0 : 4, edge = 8;
  box.style.minWidth = Math.max(from.width, 144) + "px";
  const above = from.top - gap - edge, below = innerHeight - from.bottom - gap - edge, tall = box.scrollHeight + 2;
  const over = up ? above >= tall || above > below : below < tall && above > below;
  box.style.maxHeight = (over ? above : below) + "px";
  box.classList.toggle("over", over);   // it grows away from its button
  const { width, height } = box.getBoundingClientRect();
  box.style.left = Math.max(edge, Math.min(innerWidth - width - edge, end ? from.right - width : from.left)) + "px";
  box.style.top = (over ? from.top - gap - height : from.bottom + gap) + "px";
  mark(at);
  nodes[at]?.scrollIntoView({ block: "nearest" });
  box.focus({ preventScroll: true });
}

/* Puts our own button and list in front of a <select>. The select stays the source of truth. */
function dropdown(select, place = {}) {
  const text = el("span", { className: "label" });
  const button = el("button", { type: "button", className: "select" }, text, svg("down"));
  button.setAttribute("aria-haspopup", "listbox");
  button.setAttribute("aria-expanded", "false");
  select.closest("label")?.addEventListener("click", event => { if (!button.contains(event.target)) event.preventDefault(); });
  const label = select.getAttribute("aria-label");
  const paint = () => {
    text.textContent = select.selectedOptions[0]?.textContent || "";
    button.disabled = select.disabled;
    if (label) button.setAttribute("aria-label", `${label}: ${text.textContent}`);
  };
  const show = () => menu(button, [...select.options].map(option => ({ label: option.textContent, on: option.selected, run: () => {
    if (select.value === option.value) return;
    select.value = option.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  } })), { role: "listbox", name: label || "", ...place });
  button.onclick = show;
  button.onkeydown = event => { if (["ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); show(); } };
  const value = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
  Object.defineProperty(select, "value", { get() { return value.get.call(select); }, set(next) { value.set.call(select, next); paint(); } });
  select.form?.addEventListener("reset", () => setTimeout(paint));
  new MutationObserver(paint).observe(select, { attributes: true, attributeFilter: ["disabled"], childList: true });
  select.hidden = true;
  select.before(button);
  paint();
  return button;
}

/* A <select> laid open: every option is a button, one click picks it. The select stays the source of truth. */
function choices(select, mark, search) {
  const group = el("div", { className: "choices", id: select.id + "-choices", role: "radiogroup", ariaLabel: select.getAttribute("aria-label") });
  const value = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
  const paint = () => {
    const held = group.contains(document.activeElement);
    const query = search?.value.trim().toLowerCase();
    const opts = [...select.options].filter(o => !query || o.textContent.toLowerCase().includes(query) || o.value.toLowerCase().includes(query));
    if (search) $("model-empty").hidden = opts.length > 0;
    const hasSelected = opts.some(o => o.selected);
    group.replaceChildren(...opts.map((option, i) => {
      const button = el("button", { type: "button", className: "choice", role: "radio", title: option.textContent,
        tabIndex: option.selected || (!hasSelected && i === 0) ? 0 : -1,
        disabled: select.disabled, onclick: () => {
        if (select.value === option.value) return;
        select.value = option.value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      } }, ...(mark ? [mark(option)] : []), el("span", { textContent: option.textContent }));
      button.setAttribute("aria-checked", String(option.selected));
      return button;
    }));
    if (held) (group.querySelector('[tabindex="0"]') || search)?.focus();
  };
  if (search) {
    search.oninput = paint;
    search.onkeydown = event => {
      if (event.isComposing || !["Enter", "ArrowDown", "ArrowUp"].includes(event.key)) return;
      event.preventDefault();
      const choice = event.key === "ArrowUp" ? group.lastElementChild : group.firstElementChild;
      if (event.key === "Enter") choice?.click();
      else choice?.focus();
    };
  }
  // Arrows walk the buttons; Enter or Space picks, as a click does.
  group.onkeydown = event => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const all = [...group.children];
    all[(all.indexOf(document.activeElement) + step + all.length) % all.length]?.focus();
  };
  Object.defineProperty(select, "value", { get() { return value.get.call(select); }, set(next) { value.set.call(select, next); paint(); } });
  new MutationObserver(paint).observe(select, { attributes: true, attributeFilter: ["disabled"], childList: true });
  select.hidden = true;
  select.before(group);
  paint();
}

/* A question in the app's own dialog. Resolves to null on cancel, to the typed text or true otherwise. */
function ask({ title, text = "", value, action = "OK", danger = false }) {
  return new Promise(done => {
    const field = value === undefined ? null : el("input", { value, ariaLabel: title, maxLength: 200, autocomplete: "off" });
    const box = el("dialog", { className: "ask", ariaLabel: title });
    let answer = null;
    const form = el("form", { method: "dialog", onsubmit: () => { answer = field ? field.value.trim() || null : true; } },
      el("h2", { textContent: title }), ...(text ? [el("p", { textContent: text })] : []), ...(field ? [field] : []),
      el("div", { className: "row" }, el("button", { type: "button", className: "outline", textContent: "Cancel", onclick: () => box.close() }),
        el("button", { type: "submit", className: danger ? "primary danger" : "primary", textContent: action })));
    box.append(form);
    box.onclose = () => { box.remove(); done(answer); };
    document.body.append(box);
    box.showModal();
    if (field) field.select(); else form.querySelector("[type=submit]").focus();
  });
}
