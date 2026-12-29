"use strict";
/* Linked and workspace file previews: Markdown, SVG, HTML and images. */

function previewKind(path) {
  const name = String(path || "").split("/").pop().toLowerCase();
  if (/\.(?:md|markdown|mdown|mkd)$/.test(name) || /^readme(?:\.txt)?$/.test(name)) return "markdown";
  if (/\.svg$/.test(name)) return "svg";
  if (/\.html?$/.test(name)) return "html";
  if (/\.(?:png|jpe?g|gif|webp)$/.test(name)) return "image";
  return "";
}

function canPreviewText(path) {
  const kind = previewKind(path);
  return kind === "markdown" || kind === "svg" || kind === "html";
}

function setViewToggle(group, mode) {
  if (!group) return;
  for (const button of group.querySelectorAll("button[data-mode]"))
    button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
}

/* Local assets are fetched through workspaceRead for the previewed HTML file.
   Replies are claimed here before they reach the open editor or linked panel. */
const previewAssetRequests = new Map();
function receivePreviewAsset(message) {
  if (message.kind === "fileSaved") return false;
  const key = JSON.stringify([message.key, message.tab]);
  const waiting = previewAssetRequests.get(key);
  if (!waiting) return false;
  previewAssetRequests.delete(key);
  const value = message.kind === "fileImage" ? { image: message.data }
    : message.kind === "fileLoaded" ? { text: message.data }
    : null;
  for (const done of waiting) done(value);
  return true;
}

function readPreviewAsset(chatKey, path, linked = false) {
  const key = JSON.stringify([chatKey, path]);
  return new Promise(resolve => {
    let waiting = previewAssetRequests.get(key);
    const created = !waiting;
    if (created) previewAssetRequests.set(key, waiting = new Set());
    let timer = 0;
    const done = value => {
      clearTimeout(timer);
      if (!waiting.delete(done)) return;
      if (!waiting.size) previewAssetRequests.delete(key);
      resolve(value);
    };
    timer = setTimeout(() => { done(null); }, 1500);
    waiting.add(done);
    if (created) send("workspaceRead", { chat: chatKey, path, preview: true, ...(linked ? { linked: true } : {}) });
  });
}

function resolvePreviewRef(htmlPath, ref) {
  const raw = String(ref || "").trim();
  if (!raw || raw.startsWith("#") || raw.startsWith("//") ||
      /^(?:data|blob|https?|mailto|javascript|file):/i.test(raw)) return null;
  let clean;
  try { clean = decodeURIComponent(raw.split(/[?#]/)[0]); } catch { return null; }
  if (!clean) return null;
  const absolute = htmlPath.startsWith("/");
  let combined;
  if (clean.startsWith("/")) combined = absolute ? clean : clean.replace(/^\/+/, "");
  else {
    const slash = htmlPath.lastIndexOf("/");
    combined = (slash >= 0 ? htmlPath.slice(0, slash + 1) : "") + clean;
  }
  const parts = [];
  for (const part of combined.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") { if (!parts.length) return null; parts.pop(); }
    else { if (part === ".git") return null; parts.push(part); }
  }
  if (!parts.length) return null;
  return (absolute ? "/" : "") + parts.join("/");
}

async function bundleHtmlPreview(source, htmlPath, chatKey) {
  if (!chatKey || !htmlPath || !/<(?:link|script|img)\b/i.test(source) || typeof DOMParser === "undefined") return source;
  let doc;
  try { doc = new DOMParser().parseFromString(source, "text/html"); } catch { return source; }
  if (!doc?.documentElement || !doc.body) return source;
  const linked = htmlPath.startsWith("/");
  let changed = false;
  const jobs = [];

  for (const link of [...doc.querySelectorAll("link[href]")]) {
    const rel = (link.getAttribute("rel") || "").toLowerCase().split(/\s+/);
    if (!rel.includes("stylesheet")) continue;
    const asset = resolvePreviewRef(htmlPath, link.getAttribute("href"));
    if (!asset) continue;
    jobs.push((async () => {
      const res = await readPreviewAsset(chatKey, asset, linked);
      if (typeof res?.text !== "string") return;
      const style = doc.createElement("style");
      style.textContent = res.text;
      link.replaceWith(style);
      changed = true;
    })());
  }

  for (const img of [...doc.querySelectorAll("img[src]")]) {
    const asset = resolvePreviewRef(htmlPath, img.getAttribute("src"));
    if (!asset) continue;
    jobs.push((async () => {
      const res = await readPreviewAsset(chatKey, asset, linked);
      const image = res?.image || (typeof res?.text === "string" && /\.svg$/i.test(asset)
        ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(res.text) : "");
      if (!image) return;
      img.setAttribute("src", image);
      changed = true;
    })());
  }

  const scripts = [...doc.querySelectorAll("script[src]")];
  const scriptJobs = scripts.map(async script => {
    const asset = resolvePreviewRef(htmlPath, script.getAttribute("src"));
    if (!asset) return null;
    return { script, res: await readPreviewAsset(chatKey, asset, linked) };
  });

  const [, results] = await Promise.all([Promise.all(jobs), Promise.all(scriptJobs)]);
  const deferred = [];
  for (const item of results) {
    if (!item || typeof item.res?.text !== "string") continue;
    const { script, res } = item;
    const inline = doc.createElement("script");
    for (const attr of [...script.attributes]) {
      if (/^(?:src|defer|async|integrity|crossorigin|referrerpolicy)$/i.test(attr.name)) continue;
      inline.setAttribute(attr.name, attr.value);
    }
    inline.textContent = res.text.replace(/<\/script/gi, "<\\/script");
    const isDeferred = script.hasAttribute("defer") || script.hasAttribute("async");
    if (isDeferred) { script.remove(); deferred.push(inline); }
    else script.replaceWith(inline);
    changed = true;
  }
  for (const inline of deferred) doc.body.append(inline);

  return changed ? "<!doctype html>" + doc.documentElement.outerHTML : source;
}

/* A sandboxed preview frame. Local project HTML gets its styles, scripts and
   images inlined first so relative files load inside the opaque sandbox. */
function htmlPreviewFrame(source, path, key = "", allowAssets = true) {
  const name = String(path || "").split("/").pop() || "HTML preview";
  const frame = el("iframe", { title: name, src: "artifact.html", referrerPolicy: "no-referrer" });
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("allow", "camera 'none'; microphone 'none'; geolocation 'none'; display-capture 'none'");
  let loaded = false, pending = null, posted = false;
  const sendSource = html => {
    if (!loaded || posted) return;
    posted = true;
    frame.contentWindow?.postMessage(html, "*");
  };
  frame.addEventListener("load", () => {
    loaded = true;
    if (pending !== null) sendSource(pending);
  }, { once: true });
  if (allowAssets && key) {
    bundleHtmlPreview(source, path, key).then(html => { pending = html; sendSource(html); },
      () => { pending = source; sendSource(source); });
  } else {
    pending = source;
  }
  return frame;
}

function renderFilePreview(kind, source, path, root = chat()?.root, key = "") {
  const name = path.split("/").pop() || path;
  if (kind === "markdown") {
    const node = el("article", { className: "file-preview agent" });
    markdown(node, source, false, root, key);
    return node;
  }
  if (kind === "svg") {
    const image = el("img", { alt: name, src: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(source) });
    return el("div", { className: "file-preview svg" }, image);
  }
  if (kind === "html") {
    return el("div", { className: "file-preview html" }, htmlPreviewFrame(source, path, key, true));
  }
  return null;
}
