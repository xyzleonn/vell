"use strict";

function artifactPath(path) {
  return !/^(?:\/|[a-z]+:)/i.test(path) && !/[\\\x00-\x1f]/.test(path) &&
    !path.split("/").some(part => !part || ["..", ".git"].includes(part)) &&
    /\.(html?|svg|png|jpe?g|gif|webp|mp4|mov|webm|wav|mp3|m4a|ogg)$/i.test(path);
}

// Only a user click reads a file. Route replies to the requesting chat and card.
const artifactRequests = new Map();
function receiveArtifact(message) {
  const key = JSON.stringify([message.key, message.tab]);
  const pending = artifactRequests.get(key);
  if (!pending) return;
  artifactRequests.delete(key);
  for (const resolve of pending) resolve(message);
}

function artifactCard(path, source) {
  const file = source === null, name = path.split("/").pop();
  const active = /\.(html?|svg)$/i.test(name);
  const title = el("strong", { textContent: name, title: path });
  const bar = el("span", { className: "artifact-bar" }, title);
  const stage = el("span", { className: "artifact-stage" });
  const card = el("span", { className: "artifact" }, bar, stage);
  function action(label, onclick) {
    const button = el("button", { type: "button", textContent: label, onclick });
    bar.append(button);
    return button;
  }
  const view = active ? el("span", { className: "view-toggle", role: "group", ariaLabel: "Artifact view" },
    ...[["raw", "Raw", !file], ["preview", "Preview", false]].map(([value, label, pressed]) => {
      const button = el("button", { type: "button", textContent: label, onclick: () => setMode(value) });
      button.dataset.mode = value;
      button.setAttribute("aria-pressed", String(pressed));
      return button;
    })) : null;
  if (view) bar.append(view);
  let encoded, url, chatKey = "", mode = file ? "" : "raw", loading = false, toggle = null;
  function showCode() {
    mode = "raw";
    if (view) setViewToggle(view, "raw");
    stage.replaceChildren(buildBlock(["code", source]));
  }
  function preview() {
    mode = "preview";
    if (/\.svg$/i.test(name)) {
      stage.replaceChildren(el("img", { alt: name, src: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(source) }));
      if (view) setViewToggle(view, "preview");
    } else if (active) {
      stage.replaceChildren(htmlPreviewFrame(source, path, chatKey, file));
      if (view) setViewToggle(view, "preview");
    } else {
      const tag = url.startsWith("data:image/") ? "img" : url.startsWith("data:video/") ? "video" : "audio";
      const media = el(tag, { src: url, alt: name, controls: true, preload: "metadata" });
      if (tag === "img") {
        const zoom = el("button", { type: "button", className: "artifact-zoom", ariaLabel: "Zoom image",
          onclick: () => zoom.classList.toggle("actual") }, media);
        stage.replaceChildren(zoom);
      } else stage.replaceChildren(media);
      media.onerror = () => { stage.textContent = "Cannot play this format here. Save a copy to open it externally."; };
      if (toggle) toggle.textContent = "Close";
    }
  }
  function setMode(next) {
    if (!active || loading) return;
    if (file && !url) {
      if (view) setViewToggle(view, next);
      load(next === "raw");
      return;
    }
    if (next === "raw") showCode(); else preview();
  }
  function load(codeOnly = false) {
    const chat = model.selected, key = JSON.stringify([chat, path]);
    chatKey = chat;
    loading = true;
    if (view) for (const button of view.querySelectorAll("button")) button.disabled = true;
    else if (toggle) toggle.disabled = true;
    reload.disabled = true;
    const pending = artifactRequests.get(key) || new Set();
    function finish(message) {
      clearTimeout(timer);
      pending.delete(finish);
      if (!pending.size) artifactRequests.delete(key);
      if (!card.isConnected) return;
      loading = false;
      if (view) for (const button of view.querySelectorAll("button")) button.disabled = false;
      else if (toggle) toggle.disabled = false;
      reload.disabled = false;
      if (message.kind !== "artifactData") {
        if (url) notice(message.data);
        else {
          stage.textContent = message.data;
          if (view) setViewToggle(view, "");
        }
        return;
      }
      url = message.data;
      encoded = url.slice(url.indexOf(",") + 1);
      if (active) source = new TextDecoder().decode(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)));
      save.hidden = false;
      reload.hidden = false;
      if (codeOnly) showCode(); else preview();
    }
    const timer = setTimeout(() => finish({ data: "Preview timed out. Try again." }), 15000);
    pending.add(finish);
    artifactRequests.set(key, pending);
    if (pending.size === 1) send("workspaceRead", { chat, path, artifact: true });
  }
  if (!active) {
    toggle = action("Preview", () => {
      if (stage.querySelector("img,video,audio")) {
        stage.replaceChildren();
        toggle.textContent = "Preview";
      } else if (!url) load();
      else preview();
    });
  }
  const reload = action("Reload", () => load(active ? mode === "raw" : false));
  reload.hidden = true;
  const expand = action("Expand", () => {
    const full = card.classList.toggle("expanded");
    expand.textContent = full ? "Restore" : "Expand";
    expand.setAttribute("aria-expanded", String(full));
    syncFrame();
    if (full) {
      card.popover = "manual";
      card.showPopover();
    } else {
      card.hidePopover();
      card.removeAttribute("popover");
    }
    expand.focus({ preventScroll: true });
  });
  expand.className = "expand-preview";
  const save = action("Save", () => {
    if (!encoded) {
      const reader = new FileReader();
      reader.onload = () => send("saveArtifact", { name, data: reader.result.split(",")[1] });
      reader.readAsDataURL(new Blob([source]));
    } else send("saveArtifact", { name, data: encoded });
  });
  save.hidden = file;
  if (!file) showCode();
  return card;
}

document.addEventListener("click", event => {
  const card = document.querySelector(".artifact.expanded");
  if (!card || !event.detail) return;
  const r = card.getBoundingClientRect();
  if (event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) return;
  event.preventDefault();
  event.stopPropagation();
  card.querySelector(".expand-preview").click();
}, true);
window.addEventListener("message", event => {
  const card = document.querySelector(".artifact.expanded");
  if (card && event.data === "vell:restore" && event.source === card.querySelector("iframe")?.contentWindow)
    card.querySelector(".expand-preview").click();
});

document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  const restore = document.querySelector(".artifact.expanded .expand-preview");
  if (!restore) return;
  event.preventDefault();
  event.stopPropagation();
  restore.click();
}, true);
