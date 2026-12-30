"use strict";
// MinerU's pipeline exports page notes in content lists and layout data even
// when its Markdown renderer only emits para_blocks. Never rebuild the body.
const fs = require("node:fs");
const path = require("node:path");
const circle = /[①-⑳㉑-㉟㊱-㊿❶-❿⓵-⓾]/gu;
const array = (value) => (Array.isArray(value) ? value : []);
const text = (value) => (typeof value === "string" ? value : "");
const maxBytes = 32 * 1024 * 1024;

function spans(items) {
  return array(items)
    .map((s) => text(s?.content) || text(s?.text) || text(s))
    .join("");
}
function blockText(b) {
  const c = b.content;
  return (
    text(b.text) ||
    text(c) ||
    spans(
      c?.page_footnote_content ?? c?.paragraph_content ?? c?.title_content ?? c,
    ) ||
    array(b.lines)
      .map((line) => spans(line?.spans))
      .join("\n")
  ).trim();
}
function key(s) {
  return s
    .replace(/^#{1,6}\s+/, "")
    .replace(/<\/?(?:sup|sub|strong|em|small|span|br)\b[^>]{0,512}>/gi, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&#93;", "]")
    .replaceAll("&amp;", "&")
    .replace(/\\([*_~$])/g, "$1")
    .replace(/\s+/g, "");
}
function noteHTML(s) {
  const safe = s
    .replace(/&(?!(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[a-f\d]{1,6});)/gi, "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/&lt;(\/?(?:sup|sub)|br\s*\/?)&gt;/gi, "<$1>")
    .replace(/\r\n?|\n/g, "<br>")
    .replace(/\](?=\()/g, "&#93;");
  return (
    '<small><span class="docvortex-page-footnote" data-block-type="page_footnote" style="color:#6b7280">' +
    safe +
    "</span></small>"
  );
}

function parsePages(json) {
  const groups = new Map();
  function add(id, block, height) {
    if (!block || !Number.isSafeInteger(id) || id < 0) return;
    if (!groups.has(id))
      groups.set(id, { id, body: [], notes: [], discarded: [] });
    const p = groups.get(id);
    const type = block.type ?? block.block_type;
    if (
      type === "page_footnote" ||
      (type === "discarded" && block.sub_type === "page_footnote")
    ) {
      const value = blockText(block);
      if (value) p.notes.push(value);
    } else if (type === "discarded" && !block.sub_type) {
      // Old pipeline collapses headers, page numbers and notes into discarded.
      // Require lower-page geometry AND corroboration from this page's body.
      const y = block.bbox?.[1];
      if (Number.isFinite(y) && y >= (y <= 1 ? 0.5 : height / 2)) {
        const value = blockText(block);
        if (value[0]?.match(circle) && value.length > 2)
          p.discarded.push(value);
      }
    } else if (
      [
        "text",
        "paragraph",
        "title",
        "doc_title",
        "paragraph_title",
        "ref_text",
        "abstract",
        "list",
      ].includes(type)
    ) {
      const value = blockText(block);
      if (value) p.body.push(value);
    }
  }
  const pages = Array.isArray(json)
    ? json
    : array(json?.pdf_info ?? json?.pages ?? json?.content_list);
  for (const [i, item] of pages.entries()) {
    if (Array.isArray(item)) {
      for (const b of item) add(i, b, 1000);
    } else if (
      item?.para_blocks ||
      item?.blocks ||
      item?.discarded_blocks ||
      item?.preproc_blocks
    ) {
      const id = item.page_idx ?? item.page_index ?? i;
      for (const blocks of [
        item.para_blocks ?? item.blocks ?? item.preproc_blocks,
        item.discarded_blocks,
      ])
        for (const b of array(blocks)) add(id, b, item.page_size?.[1] || 1000);
    } else add(item?.page_idx ?? item?.page_index ?? 0, item, 1000);
  }
  return [...groups]
    .sort((a, b) => a[0] - b[0])
    .map(([, page]) => {
      page.explicit = page.notes.length > 0;
      if (!page.explicit && page.discarded.length) {
        const marks = new Set(page.body.join("\n").match(circle));
        page.notes = page.discarded.filter((s) => marks.has(s[0]));
      }
      return page;
    });
}

// All these representations describe the same document. Prefer the rendered
// content list. Never concatenate alternative renderings of the same page.
function readPages({ files, entry }, stage) {
  const formats = [
    /(^|_)content_list\.json$/i,
    /(^|_)content_list_v2\.json$/i,
    /(^|_)structured_content\.json$/i,
    /(^|_)layout\.json$/i,
    /(^|_)(?:middle|middle_json)\.json$/i,
  ];
  let best = [],
    score = 0,
    budget = 3 * maxBytes;
  for (const re of formats) {
    const matches = files.filter((f) => re.test(path.basename(f)));
    const nearby = matches.filter(
      (f) => path.dirname(f) === path.dirname(entry),
    );
    const candidates = nearby.length ? nearby : matches;
    if (candidates.length !== 1) continue;
    try {
      const file = path.join(stage, candidates[0]),
        size = fs.statSync(file).size;
      if (size > maxBytes || size > budget) continue;
      budget -= size;
      const pages = parsePages(
        JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")),
      );
      const count = pages.reduce((n, p) => n + p.notes.length, 0);
      if (
        best.length &&
        best.length === pages.length &&
        best.every((p, i) => p.id === pages[i].id)
      ) {
        for (const [i, page] of pages.entries()) {
          const prior = best[i];
          if (
            (page.explicit && !prior.explicit) ||
            (page.explicit === prior.explicit &&
              page.notes.length > prior.notes.length)
          ) {
            score += page.notes.length - prior.notes.length;
            if (!page.body.length) page.body = prior.body;
            best[i] = page;
          } else if (!prior.body.length) prior.body = page.body;
        }
      } else if (count > score) {
        best = pages;
        score = count;
      }
    } catch {
      // Optional sidecars can be missing or malformed. Keep valid Markdown.
    }
  }
  return best;
}

// Only superscript a unique inline circled marker tied to a note on this
// page. Do not interpret numbers, titles, list labels, links or HTML as calls.
function markReferences(parts, indices, marks) {
  if (!marks.size) return;
  const unique = new Map();
  for (const i of indices) {
    for (const m of parts[i].matchAll(circle)) {
      if (marks.has(m[0])) unique.set(m[0], unique.has(m[0]) ? null : i);
    }
  }
  for (const i of new Set(unique.values())) {
    if (i === null) continue;
    const s = parts[i];
    if (/^[ \t]*(?:#|>|[-+*]\s|\d+\.)/m.test(s) || /[<>\x60\[\]]/.test(s))
      continue;
    parts[i] = s.replace(circle, (mark, at) =>
      unique.get(mark) === i && s.slice(s.lastIndexOf("\n", at) + 1, at).trim()
        ? "<sup>" + mark + "</sup>"
        : mark,
    );
  }
}

function inlineKeys(paragraph) {
  const keys = new Set();
  for (const match of paragraph.matchAll(
    /<small\b[^>]{0,512}>((?:(?!<small\b)[\s\S])*?)<\/small>/gi,
  ))
    keys.add(key(match[1]));
  return keys;
}

function cloudNotes(bundle, stage) {
  const { md } = bundle;
  const pages = readPages(bundle, stage);
  if (!pages.length) return md;
  const nl = md.includes("\r\n") ? "\r\n" : "\n";
  const parts = md.split(/(\r?\n(?:[ \t]*\r?\n)+)/);
  const positions = new Map(),
    occurrences = new Map();
  for (let i = parts.length - 1; i >= 0; i -= 2) {
    const k = key(parts[i]);
    if (!k) continue;
    if (!positions.has(k)) positions.set(k, []);
    positions.get(k).push(i);
    // Without positional data also recognise an inline note from another renderer.
    const keys = inlineKeys(parts[i]);
    keys.add(k);
    const after = parts[i].split(/<\/sup>/i);
    if (after.length === 2) keys.add(key(after[1]));
    for (const item of keys)
      occurrences.set(item, (occurrences.get(item) || 0) + 1);
  }

  // Match complete paragraphs in reading order, including repeated paragraphs.
  // Do not infer page breaks from numbers, headings or blank lines alone.
  let cursor = -1;
  for (const page of pages) {
    page.indices = [];
    for (const value of page.body) {
      const list = positions.get(key(value));
      if (!list) continue;
      while (list.length && list.at(-1) <= cursor) list.pop();
      if (list.length) {
        cursor = list.pop();
        page.indices.push(cursor);
      }
    }
  }
  let end = parts.length;
  for (let i = pages.length - 1; i >= 0; i--) {
    const page = pages[i];
    page.end = end;
    if (page.indices.length) end = page.indices[0];
  }
  const fallback = [];
  for (const page of pages) {
    if (!page.notes.length) continue;
    const start = page.indices[0];
    const existing = new Set();
    if (start != null) {
      for (let i = start; i < page.end; i += 2) {
        existing.add(key(parts[i]));
        for (const k of inlineKeys(parts[i])) existing.add(k);
      }
    }
    const missing = [],
      marks = new Set(),
      seen = new Set();
    for (const note of page.notes) {
      const k = key(note);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      if (existing.has(k)) {
        occurrences.set(k, (occurrences.get(k) || 0) - 1);
      } else if (start == null) {
        fallback.push(note);
      } else {
        missing.push(noteHTML(note));
        if (note[0].match(circle)) marks.add(note[0]);
      }
    }
    if (missing.length) {
      markReferences(parts, page.indices, marks);
      let i = page.end - 1;
      if (i % 2) i--;
      while (i > start && !parts[i].trim()) i -= 2;
      parts[i] += nl + nl + missing.join(nl + nl);
    }
  }
  // Keep unaligned notes in source order at the end instead of guessing which
  // paragraph they refer to. Consume existing occurrences, not global labels.
  const tail = [];
  for (const note of fallback) {
    const k = key(note),
      count = occurrences.get(k) || 0;
    if (count > 0) occurrences.set(k, count - 1);
    else tail.push(noteHTML(note));
  }
  return parts.join("") + (tail.length ? nl + nl + tail.join(nl + nl) : "");
}
module.exports = { cloudNotes };
