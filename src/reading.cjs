"use strict";
const fs = require("node:fs");
const path = require("node:path").posix;
const image = /\.(?:png|jpe?g|jpe|webp|avif|bmp|gif|tiff?|svg|jp2)$/i;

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
  // Keep the original Markdown, including all note markers and definitions.
  // Only local image destinations may need to change after extraction.
  const content = md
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
      (whole, prefix, dq, sq, url) => {
        const raw = dq ?? sq ?? url;
        const resolved = link(raw);
        return resolved === raw
          ? whole
          : prefix + '"' + resolved.replaceAll('"', "&quot;") + '"';
      },
    );
  const output = path.basename(entry).replace(/\.markdown$/i, ".md");
  fs.writeFileSync(path.join(to, output), content, { flag: "wx" });
  return { entry: output, files: [output, ...used.values()] };
}
module.exports = { reading };
