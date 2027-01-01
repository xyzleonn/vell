"use strict";
/* Markdown to DOM nodes. Agent text never touches innerHTML. */

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const inlineRe = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|!?\[([^\]\n]*)\]\(([^)\s]+)\)/g;
function inline(parent, text, ownerRoot = chat()?.root, chatKey = "", artifacts = false) {
  let last = 0;
  const root = ownerRoot ? ownerRoot.replace(/\/+$/, "") + "/" : "";
  for (const m of text.matchAll(inlineRe)) {
    parent.append(text.slice(last, m.index));
    if (m[1] !== undefined) parent.append(el("code", { textContent: m[1] }));
    else if (m[2] !== undefined) parent.append(inline(el("strong"), m[2], ownerRoot, chatKey, artifacts));
    else {
      const target = m[4];
      const isImage = m[0].startsWith("![");
      if (!isImage && /^https?:\/\//i.test(target)) {
        parent.append(el("button", { type: "button", className: "link", title: target,
          textContent: m[3] || target, onclick: () => {
            showPanel("browser");
            browserTab(false);
            $("url").value = target;
            $("address").requestSubmit();
          } }));
        last = m.index + m[0].length;
        continue;
      }
      let path = target.split(/[?#]/)[0].replace(/^file:\/\/(?:localhost)?\//i, "/");
      let line = Number(target.match(/#L(\d+)/)?.[1]) || 0;
      if (!line) {
        const suffix = path.match(/:(\d+)$/);
        if (suffix) { line = Number(suffix[1]); path = path.slice(0, -suffix[0].length); }
      }
      try { path = decodeURIComponent(path); } catch {}
      if (root && path.startsWith(root)) path = path.slice(root.length);
      const safeSegments = path && !/[\\\x00-\x1f]/.test(path) && !path.split("/").some(part => ["..", ".git"].includes(part));
      if (artifacts && artifactPath(path)) {
        parent.append(artifactCard(path.replace(/^(?:\.\/)+/, ""), null));
      } else if (safeSegments && !/^(?:\/|[\w+.-]+:)/i.test(path)) {
        const clean = path.replace(/^(?:\.\/)+/, "");
        parent.append(el("button", { type: "button", className: "link", title: path,
          textContent: m[3] || path, onclick: () => isImage ? openWorkspaceFiles(clean, 0, chatKey) : openLinkedFile(clean, line) }));
      } else if (safeSegments && path.startsWith("/")) {
        parent.append(el("button", { type: "button", className: "link", title: path,
          textContent: m[3] || path, onclick: () => openLinkedFile(path, line) }));
      } else parent.append(inline(el("span", { className: "link", title: m[4] }), m[3] || m[4], ownerRoot, chatKey, artifacts));
    }
    last = m.index + m[0].length;
  }
  parent.append(text.slice(last));
  return parent;
}

const tokenRe = /(\/\/.*$|(?:^|\s)#.*$)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\b(\d+(?:\.\d+)?)\b|\b(namespace|pub|priv|fn|let|mut|struct|enum|match|if|else|for|in|while|loop|return|break|continue|try|catch|const|import|from|export|default|class|extends|async|await|function|var|def|with|as|static|void|true|false|null|None|Some|impl|use|type|interface|new)\b/gm;
function paintCode(node, text) {
  let last = 0;
  const frag = document.createDocumentFragment();
  for (const m of text.matchAll(tokenRe)) {
    if (m.index > last) frag.append(text.slice(last, m.index));
    frag.append(el("span", { className: m[1] ? "t-com" : m[2] ? "t-str" : m[3] ? "t-num" : "t-kw", textContent: m[0] }));
    last = m.index + m[0].length;
  }
  if (last < text.length) frag.append(text.slice(last));
  node.replaceChildren(frag);
}

const blockStart = /^(?:\s*```|#{1,6}\s|\s*[-*+]\s+|\s*\d+[.)]\s+|>|\s*\|.*\|\s*$|(?:---+|\*\*\*+)\s*$)/;
function blocksOf(text, streaming = false) {
  const lines = text.split("\n");
  const blocks = [];
  const take = test => { const out = []; while (i < lines.length && test(lines[i])) out.push(lines[i++]); return out; };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    let m;
    if (!line.trim()) i++;
    else if ((m = line.match(/^(\s*)```/))) {
      i++;
      const body = take(next => !/^\s*```\s*$/.test(next));
      const lang = line.slice(m[0].length).trim().toLowerCase();
      const kind = i >= lines.length ? (streaming ? "open-code" : "code")
        : ["html", "svg"].includes(lang) ? lang : "code";
      i++;
      blocks.push([kind, body.map(row => row.startsWith(m[1]) ? row.slice(m[1].length) : row).join("\n")]);
    } else if ((m = line.match(/^(#{1,6})\s+(.*)$/))) { i++; blocks.push([m[1].length < 3 ? "h3" : "h4", m[2]]); }
    else if (/^(?:---+|\*\*\*+)\s*$/.test(line)) { i++; blocks.push(["hr", ""]); }
    else if (line.startsWith(">")) blocks.push(["blockquote", take(next => next.startsWith(">")).map(row => row.replace(/^>\s?/, "")).join("\n")]);
    else if (/^\s*\|.*\|\s*$/.test(line)) blocks.push(["table", take(next => /^\s*\|.*\|\s*$/.test(next)).join("\n")]);
    else if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) {
      const kind = /^\s*\d/.test(line) ? "ol" : "ul";
      const marker = kind === "ol" ? /^\s*\d+[.)]\s+/ : /^\s*[-*+]\s+/;
      const items = [];
      // An indented line below an item belongs to it.
      while (i < lines.length && (marker.test(lines[i]) || (items.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*```/.test(lines[i])))) {
        if (marker.test(lines[i])) items.push(lines[i].replace(marker, ""));
        else items[items.length - 1] += " " + lines[i].trim();
        i++;
      }
      blocks.push([kind, items.join("\n")]);
    } else { i++; blocks.push(["p", [line, ...take(next => next.trim() && !blockStart.test(next))].join("\n")]); }
  }
  return blocks;
}

function buildBlock([kind, text], ownerRoot, chatKey, artifacts) {
  if (kind === "html" || kind === "svg") {
    if (artifacts) return artifactCard("Preview." + kind, text);
    kind = "code";
  }
  if (kind === "code" || kind === "open-code") {
    const code = el("code");
    if (kind === "open-code") code.textContent = text;
    else paintCode(code, text);
    return el("div", { className: "code" }, el("pre", { tabIndex: 0 }, code),
      el("button", { type: "button", textContent: "Copy", title: "Copy code", onclick: e => copyContent(e.currentTarget, code.textContent) }));
  }
  if (kind === "ul" || kind === "ol") return el(kind, {}, ...text.split("\n").map(item => inline(el("li"), item, ownerRoot, chatKey, artifacts)));
  if (kind === "table") {
    const cells = row => row.trim().slice(1, -1).split(/(?<!\\)\|/).map(cell => cell.trim());
    const rows = text.split("\n").filter(row => !/^[\s|:-]+$/.test(row));
    return el("div", { className: "table" }, el("table", {}, ...rows.map((row, at) =>
      el("tr", {}, ...cells(row).map(cell => inline(el(at ? "td" : "th"), cell, ownerRoot, chatKey, artifacts))))));
  }
  return inline(el(kind), text, ownerRoot, chatKey, artifacts);
}

/* Only blocks that changed are rebuilt, so a streaming answer never redraws itself. */
const drawn = new WeakMap();
function markdown(node, text, artifacts = false, ownerRoot = chat()?.root, chatKey = "", streaming = false) {
  const before = drawn.get(node) || [];
  const blocks = blocksOf(text, streaming);
  blocks.forEach((block, i) => {
    const old = before[i];
    if (old && old[0] === block[0] && old[1] === block[1]) { block[2] = old[2]; return; }
    // Keep the focused scroll container while the fence grows. Highlight once at close.
    if (old?.[0] === "open-code" && (block[0] === "open-code" || block[0] === "code")) {
      block[2] = old[2];
      const code = block[2].querySelector("code");
      if (block[0] === "code") paintCode(code, block[1]);
      else if (code.firstChild && block[1].startsWith(old[1])) code.firstChild.appendData(block[1].slice(old[1].length));
      else code.textContent = block[1];
      return;
    }
    block[2] = buildBlock(block, ownerRoot, chatKey, artifacts);
    if (old) old[2].replaceWith(block[2]); else node.append(block[2]);
  });
  before.slice(blocks.length).forEach(old => old[2].remove());
  drawn.set(node, blocks);
}
