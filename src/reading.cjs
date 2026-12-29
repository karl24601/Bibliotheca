"use strict";
const fs = require("node:fs");
const path = require("node:path").posix;
const image = /\.(?:png|jpe?g|jpe|webp|avif|bmp|gif|tiff?|svg|jp2)$/i;

// Local structured_content / middle_json and online content_list variants.
function text(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(text).join("");
  return value && typeof value === "object"
    ? text(value.page_footnote_content ?? value.text ?? value.content)
    : "";
}
function notes(data) {
  const pages = data?.pages ?? data?.pdf_info ?? data;
  const found = [];
  if (!Array.isArray(pages)) return found;
  function collect(block, page) {
    if (block?.type !== "page_footnote") return;
    const value = (
      text(block) || (block.lines || []).map((l) => text(l.spans)).join(" ")
    ).trim();
    if (value) found.push({ page, value });
  }
  for (const [i, page] of pages.entries()) {
    if (!page) continue;
    const index = page.page_idx ?? i;
    if (page.type) collect(page, page.page_idx);
    else
      for (const block of Array.isArray(page)
        ? page
        : (page.blocks ?? page.discarded_blocks ?? []))
        collect(block, index);
  }
  return found;
}
const marker =
  /<sup\b[^>\n]*>\s*(?:\[|［|〔)?\d{1,5}(?:\]|］|〕)?\s*<\/sup>|[①-⑳]|[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,5}|(?<!!)(?:\[\d{1,5}\](?![(:\[])|［\d{1,5}］|〔\d{1,5}〕)|\$\s*\^\{\d{1,5}\}\s*\$/giu;
const number = (s) =>
  s
    .replace(/<[^>]*>/g, "")
    .normalize("NFKC")
    .replace(/\D/g, "");
function splitNote(value) {
  const s = value.trim().replace(/\\([.\[\]])/g, "$1");
  const match = s.match(
    new RegExp(
      "^(?:" + marker.source + "|[0-9０-９]{1,5}(?![0-9０-９]))",
      "iu",
    ),
  );
  if (!match) return {};
  return {
    key: number(match[0]),
    body: s
      .slice(match[0].length)
      .replace(/^\s*[.．、:：)]?\s*/, "")
      .replace(/<br\s*\/?>/gi, "\n"),
  };
}
function footnotes(md, list) {
  const tagged =
    /^\s*<small>\s*<span\b[^>]*page[-_]footnote[^>]*>(.*)<\/span>\s*<\/small>\s*$/i;
  if (!list.length && !/page[-_]footnote/i.test(md)) return md;
  const plain = (s) =>
    s.replace(/<[^<>\n]{1,500}>/g, "").replace(/[\s\\*_]/g, "");
  const lines = md.split("\n");
  const existing = new Set();
  const index = new Map(),
    skip = new Set();
  let fence = "";
  for (const [i, line] of lines.entries()) {
    const delimiter = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (fence || delimiter) {
      skip.add(i);
      if (!fence) fence = delimiter;
      else if (delimiter?.startsWith(fence)) fence = "";
      continue;
    }
    const definition = line.match(/^\s*\[\^[^\]]+\]:\s*(.+)/);
    if (definition) {
      existing.add(plain(definition[1]));
      skip.add(i);
      continue;
    }
    const html = line.match(tagged);
    if (html) skip.add(i);
    const value = html?.[1] ?? line;
    const key = plain(value);
    if (!key) continue;
    if (!index.has(key)) index.set(key, []);
    index.get(key).push({ line: i, value, html: !!html });
  }
  // Consume each original line at most once, including repeated notes.
  for (const rows of index.values()) rows.reverse();
  const notes = list
    .filter((n) => !existing.has(plain(splitNote(n.value).body || n.value)))
    .map((n) => {
      const row = index.get(plain(n.value))?.pop();
      if (row) skip.add(row.line);
      return { ...n, ...row };
    });
  const taggedRows = [];
  for (const rows of index.values())
    for (const row of rows) if (row.html) taggedRows.push(row);
  notes.push(...taggedRows.sort((a, b) => a.line - b.line));
  if (!notes.length) return md;
  const groups = new Map(),
    occupied = new Set(Array.from(md.matchAll(/\[\^(\d+)\]/g), (m) => m[1]));
  for (const note of notes) {
    const { key, body } = splitNote(note.value);
    if (!key || !body) continue;
    if (!groups.has(key)) groups.set(key, { items: [], refs: [] });
    note.body = body;
    groups.get(key).items.push(note);
  }
  for (const [i, line] of lines.entries()) {
    if (skip.has(i)) continue;
    const searchable = line.replace(/`[^`]*`/g, (s) => " ".repeat(s.length));
    for (const m of searchable.matchAll(marker)) {
      const key = number(m[0]);
      groups
        .get(key)
        ?.refs.push({ line: i, start: m.index, end: m.index + m[0].length });
    }
  }
  const pairs = [];
  for (const { items, refs } of groups.values()) {
    // Never guess between duplicate references, exponents or a missed note.
    if (items.length !== refs.length) continue;
    if (
      items.some(
        (item, i) =>
          item.line != null &&
          (refs[i].line >= item.line || refs[i + 1]?.line <= item.line),
      )
    )
      continue;
    for (const [i, item] of items.entries()) pairs.push({ ...refs[i], item });
  }
  pairs.sort((a, b) => a.line - b.line || a.start - b.start);
  const definitions = [];
  let id = 1;
  for (const pair of pairs) {
    while (occupied.has(String(id))) id++;
    pair.label = "[^" + id++ + "]";
    const body = pair.item.body.replace(/\r?\n/g, "\n    ");
    definitions.push(pair.label + ": " + body);
    if (pair.item.line != null) {
      const i = pair.item.line;
      lines[i] = null;
      if (i > 0 && lines[i - 1] === "" && lines[i + 1] === "")
        lines[i - 1] = null;
    }
    pair.item.matched = true;
  }
  for (const { line, start, end, label } of pairs.reverse())
    lines[line] = lines[line].slice(0, start) + label + lines[line].slice(end);
  const body = plain(md);
  const extra = [];
  for (const n of notes) {
    if (n.line != null || n.matched || body.includes(plain(n.value))) continue;
    const label =
      Number.isSafeInteger(n.page) && n.page >= 0
        ? "第 " + (n.page + 1) + " 页　"
        : "";
    extra.push(label + n.value);
  }
  if (!definitions.length && !extra.length) return md;
  const result = [
    lines
      .filter((l) => l !== null)
      .join("\n")
      .trimEnd(),
  ];
  if (extra.length) result.push("## 注释", ...extra);
  result.push(...definitions);
  return result.join("\n\n") + "\n";
}
function withNotes(md, files, from) {
  // Prefer one schema. Never add a second copy from another representation.
  for (const pattern of [
    /structured_content\.json$/i,
    /content_list(?:_v2)?\.json$/i,
    /(?:middle_json|middle)\.json$/i,
  ]) {
    for (const name of files) {
      if (!pattern.test(name)) continue;
      let list;
      try {
        list = notes(
          JSON.parse(fs.readFileSync(path.join(from, name), "utf8")),
        );
      } catch {
        continue;
      } // An optional sidecar must not invalidate readable Markdown.
      if (list.length) return footnotes(md, list);
    }
  }
  return footnotes(md, []);
}

// Resolve references only against validated ZIP entries, never the filesystem or network.
function reading({ entry, files, md }, from, to) {
  const byPath = new Map(),
    byName = new Map(),
    used = new Map(),
    taken = new Set();
  for (const name of files) {
    if (!image.test(name)) continue;
    byPath.set(name.toLowerCase(), name);
    const key = path.basename(name).toLowerCase();
    byName.set(key, byName.has(key) ? null : name);
  }
  function link(raw) {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(raw)) return raw;
    const part = raw.split(/[?#]/, 1)[0];
    let key;
    try {
      key = decodeURIComponent(part).replaceAll("\\", "/").toLowerCase();
    } catch {
      return raw;
    }
    if (!image.test(key)) return raw;
    const name =
      byPath.get(path.join(path.dirname(entry), key)) ??
      byPath.get(path.normalize(key).replace(/^\/+/, "")) ??
      byName.get(path.basename(key));
    if (!name) return raw;
    if (!used.has(name)) {
      const base = path.basename(name);
      let dest = "images/" + base;
      for (let i = 2; taken.has(dest.toLowerCase()); i++)
        dest = "images/" + i + "-" + base.slice(-220);
      taken.add(dest.toLowerCase());
      fs.mkdirSync(path.join(to, "images"), { recursive: true });
      fs.renameSync(path.join(from, name), path.join(to, dest));
      used.set(name, dest);
    }
    return (
      used
        .get(name)
        .replace(/[% #()]/g, (c) => "%" + c.charCodeAt(0).toString(16)) +
      raw.slice(part.length)
    );
  }
  const content = withNotes(md, files, from)
    // Some exporters leave spaces unescaped in Markdown image destinations.
    .replace(
      /(!\[[^\]\n]*\]\([ \t]*)([^<>()\r\n]{1,1200})\)/g,
      (whole, prefix, raw) =>
        raw.includes(" ") && image.test(raw)
          ? prefix + raw.replaceAll(" ", "%20") + ")"
          : whole,
    )
    .replace(
      /(\]\([ \t]*|^[ \t]{0,3}\[[^\]\n]+\]:[ \t]*)(?:<([^>\n]+)>|((?:[^()\s]|\([^()\n]*\))+))/gm,
      (_, prefix, angle, url) =>
        prefix + (angle !== undefined ? "<" + link(angle) + ">" : link(url)),
    )
    .replace(
      /(<(?:img|a)\b[^<>]*?\b(?:src|href)\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
      (_, prefix, dq, sq, url) =>
        prefix + '"' + link(dq ?? sq ?? url).replaceAll('"', "&quot;") + '"',
    );
  const output = path.basename(entry).replace(/\.markdown$/i, ".md");
  fs.writeFileSync(path.join(to, output), content, { flag: "wx" });
  return { entry: output, files: [output, ...used.values()] };
}
module.exports = { reading, footnotes };
