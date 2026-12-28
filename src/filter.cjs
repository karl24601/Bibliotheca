const { workerData, parentPort } = require("node:worker_threads");
try {
  const { pattern, split, rows } = workerData;
  function compile(input) {
    if (!input) return null;
    const parts = input.match(/^\/(.+)\/([dgimsuy]*)$/);
    return new RegExp(
      parts ? parts[1] : input,
      parts ? parts[2].replace(/[gy]/g, "") : "i",
    );
  }
  const divider = compile(split),
    keep = compile(pattern),
    hits = [];
  function separate(s, re) {
    const result = [];
    let pos = 0;
    for (const m of s.matchAll(new RegExp(re.source, re.flags + "g"))) {
      if (m.index > pos) result.push(s.slice(pos, m.index).trim());
      pos = m.index + m[0].length;
      if (result.length >= 128) break;
    }
    if (result.length < 128) result.push(s.slice(pos).trim());
    return result.filter(Boolean);
  }
  for (let i = 0; i < rows.length; i++) {
    const original = rows[i];
    const pieces = divider ? separate(original, divider) : [original];
    const start = hits.length;
    for (const text of pieces) {
      const m = keep?.exec(text);
      if (keep && !m) continue;
      const g = m?.groups || {};
      const author = g.author || g.作者 || "";
      const captured =
        g.title ||
        g.标题 ||
        (author && m?.length === 2 ? "" : m?.slice(1).find(Boolean));
      const title = (captured || text).trim();
      if (title && (keep || title !== original))
        hits.push([i, title, author.trim()]);
    }
    // No expression matched this item. An empty replacement keeps its original title.
    if (hits.length === start) hits.push([i, "", ""]);
  }
  parentPort.postMessage({ hits });
} catch {
  parentPort.postMessage({ error: "正则表达式无效" });
}
