"use strict";
/* CSP-safe Markdown to DOM renderer for Vell Remote. Untrusted text never touches innerHTML. */

function mdEl(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const mdInlineRe = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\[([^\]\n]*)\]\(([^)\s]+)\)/g;
function mdInline(parent, text) {
  let last = 0;
  for (const m of text.matchAll(mdInlineRe)) {
    if (m.index > last) parent.append(text.slice(last, m.index));
    if (m[1] !== undefined) {
      parent.append(mdEl("code", { textContent: m[1] }));
    } else if (m[2] !== undefined) {
      parent.append(mdInline(mdEl("strong"), m[2]));
    } else {
      const target = m[4];
      const label = m[3] || target;
      if (/^https?:\/\//i.test(target)) {
        parent.append(mdEl("a", {
          href: target,
          target: "_blank",
          rel: "noopener noreferrer",
          textContent: label,
        }));
      } else {
        parent.append(mdEl("code", { className: "file-ref", textContent: label, title: target }));
      }
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) parent.append(text.slice(last));
  return parent;
}

const mdTokenRe = /(\/\/.*$|(?:^|\s)#.*$)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\b(\d+(?:\.\d+)?)\b|\b(namespace|pub|priv|fn|let|mut|struct|enum|match|if|else|for|in|while|loop|return|break|continue|try|catch|const|import|from|export|default|class|extends|async|await|function|var|def|with|as|static|void|true|false|null|None|Some|impl|use|type|interface|new)\b/gm;
function mdPaintCode(node, text) {
  let last = 0;
  const frag = document.createDocumentFragment();
  for (const m of text.matchAll(mdTokenRe)) {
    if (m.index > last) frag.append(text.slice(last, m.index));
    frag.append(mdEl("span", {
      className: m[1] ? "t-com" : m[2] ? "t-str" : m[3] ? "t-num" : "t-kw",
      textContent: m[0],
    }));
    last = m.index + m[0].length;
  }
  if (last < text.length) frag.append(text.slice(last));
  node.replaceChildren(frag);
}

const mdBlockStart = /^(?:\s*```|#{1,6}\s|\s*[-*+]\s+|\s*\d+[.)]\s+|>|\s*\|.*\|\s*$|(?:---+|\*\*\*+)\s*$)/;
function mdBlocksOf(text) {
  const lines = String(text || "").split("\n");
  const blocks = [];
  let i = 0;
  const take = test => {
    const out = [];
    while (i < lines.length && test(lines[i])) out.push(lines[i++]);
    return out;
  };
  while (i < lines.length) {
    const line = lines[i];
    let m;
    if (!line.trim()) {
      i++;
    } else if ((m = line.match(/^(\s*)```/))) {
      i++;
      const body = take(next => !/^\s*```\s*$/.test(next));
      if (i < lines.length) i++;
      blocks.push(["code", body.map(row => (row.startsWith(m[1]) ? row.slice(m[1].length) : row)).join("\n")]);
    } else if ((m = line.match(/^(#{1,6})\s+(.*)$/))) {
      i++;
      blocks.push([m[1].length < 3 ? "h3" : "h4", m[2]]);
    } else if (/^(?:---+|\*\*\*+)\s*$/.test(line)) {
      i++;
      blocks.push(["hr", ""]);
    } else if (line.startsWith(">")) {
      blocks.push(["blockquote", take(next => next.startsWith(">")).map(row => row.replace(/^>\s?/, "")).join("\n")]);
    } else if (/^\s*\|.*\|\s*$/.test(line)) {
      blocks.push(["table", take(next => /^\s*\|.*\|\s*$/.test(next)).join("\n")]);
    } else if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) {
      const kind = /^\s*\d/.test(line) ? "ol" : "ul";
      const marker = kind === "ol" ? /^\s*\d+[.)]\s+/ : /^\s*[-*+]\s+/;
      const items = [];
      while (i < lines.length && (marker.test(lines[i]) || (items.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*```/.test(lines[i])))) {
        if (marker.test(lines[i])) items.push(lines[i].replace(marker, ""));
        else items[items.length - 1] += " " + lines[i].trim();
        i++;
      }
      blocks.push([kind, items.join("\n")]);
    } else {
      i++;
      blocks.push(["p", [line, ...take(next => next.trim() && !mdBlockStart.test(next))].join("\n")]);
    }
  }
  return blocks;
}

function mdBuildBlock([kind, text], onCopy) {
  if (kind === "code") {
    const code = mdEl("code");
    mdPaintCode(code, text);
    const copyBtn = mdEl("button", {
      type: "button",
      className: "code-copy",
      textContent: "Copy",
      onclick: () => {
        onCopy?.(text);
        copyBtn.textContent = "Copied";
        setTimeout(() => { copyBtn.textContent = "Copy"; }, 1400);
      },
    });
    return mdEl("div", { className: "code-block" }, mdEl("pre", { tabIndex: 0 }, code), copyBtn);
  }
  if (kind === "hr") return mdEl("hr");
  if (kind === "ul" || kind === "ol") {
    return mdEl(kind, {}, ...text.split("\n").map(item => mdInline(mdEl("li"), item)));
  }
  if (kind === "table") {
    const cells = row => row.trim().slice(1, -1).split(/(?<!\\)\|/).map(cell => cell.trim());
    const rows = text.split("\n").filter(row => !/^[\s|:-]+$/.test(row));
    return mdEl("div", { className: "table-wrap" }, mdEl("table", {}, ...rows.map((row, at) =>
      mdEl("tr", {}, ...cells(row).map(cell => mdInline(mdEl(at ? "td" : "th"), cell))))));
  }
  return mdInline(mdEl(kind), text);
}

const mdDrawn = new WeakMap();
function renderMarkdown(node, text, onCopy) {
  const before = mdDrawn.get(node) || [];
  const blocks = mdBlocksOf(text);
  blocks.forEach((block, i) => {
    const old = before[i];
    if (old && old[0] === block[0] && old[1] === block[1]) {
      block[2] = old[2];
      return;
    }
    block[2] = mdBuildBlock(block, onCopy);
    if (old) old[2].replaceWith(block[2]);
    else node.append(block[2]);
  });
  before.slice(blocks.length).forEach(old => old[2].remove());
  mdDrawn.set(node, blocks);
}
