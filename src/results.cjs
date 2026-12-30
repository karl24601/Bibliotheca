"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  { randomUUID, randomBytes } = require("node:crypto"),
  { inflateRawSync, crc32 } = require("node:zlib");
const maxMD = 32 * 1024 * 1024,
  maxArchive = 256 * 1024 * 1024;
// Only normal, relative data members are extracted. Keep their hierarchy for Markdown links.
const fail = () => {
  throw Error("识别结果包损坏或没有可读的 Markdown，请重试。");
};
function member(name) {
  if (
    !name ||
    name.length > 1200 ||
    name
      .split("/")
      .some(
        (part) =>
          !part ||
          part.length > 255 ||
          /[<>:"\\|?*\x00-\x1f\ufffd]/.test(part) ||
          /[. ]$/.test(part) ||
          /^(con(in\$|out\$)?|aux|prn|nul|com[1-9¹²³]|lpt[1-9¹²³])(\.|$)/i.test(
            part,
          ),
      )
  )
    throw Error("识别结果含有无效的文件路径。");
  return name;
}
function unpack(zip, dir) {
  if (zip.length < 22) fail();
  let end = zip.length - 22;
  const limit = Math.max(0, zip.length - 65557);
  for (; end >= limit; end--)
    if (
      zip.readUInt32LE(end) === 0x06054b50 &&
      end + 22 + zip.readUInt16LE(end + 20) === zip.length
    )
      break;
  if (end < limit) fail();
  const count = zip.readUInt16LE(end + 10),
    directory = zip.readUInt32LE(end + 16);
  if (
    count > 12000 ||
    directory + zip.readUInt32LE(end + 12) > end ||
    zip.readUInt16LE(end + 8) !== count
  )
    fail();
  let p = directory,
    total = 0,
    entry = "",
    md = "";
  const seen = new Set(),
    files = [];
  function store(name, bytes) {
    if (dir) {
      const dest = path.join(dir, name);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, bytes, { flag: "wx" });
    }
    files.push(name);
  }
  for (let i = 0; i < count; i++) {
    const idx = p;
    if (p + 46 > end || zip.readUInt32LE(p) !== 0x02014b50) fail();
    const n = zip.readUInt16LE(p + 28),
      name = zip
        .toString("utf8", p + 46, p + 46 + n)
        .replaceAll("\\", "/")
        .replace(/^(\.\/)+/, "");
    p += 46 + n + zip.readUInt16LE(idx + 30) + zip.readUInt16LE(idx + 32);
    if (p > end) fail();
    if (name.endsWith("/") || name.startsWith("__MACOSX/")) continue;
    const key = member(name).toLowerCase();
    if (seen.has(key)) fail();
    seen.add(key);
    if (
      !/\.(?:md|markdown|png|jpe?g|jpe|webp|avif|bmp|gif|tiff?|svg|jp2|json)$/i.test(
        name,
      )
    ) {
      continue;
    }
    const method = zip.readUInt16LE(idx + 10),
      size = zip.readUInt32LE(idx + 20),
      raw = zip.readUInt32LE(idx + 24),
      h = zip.readUInt32LE(idx + 42);
    const isMD = /\.(?:md|markdown)$/i.test(name);
    total += raw;
    if (total > 768 * 1024 * 1024 || raw > (isMD ? maxMD : maxArchive))
      throw Error("解压后的结果过大，请尝试分段识别。");
    if (
      zip.readUInt16LE(idx + 8) & 1 ||
      h + 30 > directory ||
      zip.readUInt32LE(h) !== 0x04034b50 ||
      ![0, 8].includes(method)
    )
      fail();
    const start = h + 30 + zip.readUInt16LE(h + 26) + zip.readUInt16LE(h + 28);
    if (start + size > directory) fail();
    const payload = zip.subarray(start, start + size);
    const bytes =
      method === 8
        ? inflateRawSync(payload, { maxOutputLength: Math.max(raw, 1) })
        : payload;
    if (bytes.length !== raw || crc32(bytes) !== zip.readUInt32LE(idx + 16))
      fail();
    if (isMD && raw && (!entry || /(^|\/)full\.md$/i.test(name))) {
      md = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      entry = name;
    }
    store(name, bytes);
  }
  if (!entry) fail();
  return { entry, files, md };
}
function extractMarkdown(zip) {
  return unpack(zip).md;
}

async function downloadBundle(url) {
  const u = new URL(url);
  if (u.protocol !== "https:" || u.username || u.password)
    throw Error("结果地址无效。");
  const resp = await fetch(u, {
    redirect: "error",
    signal: AbortSignal.timeout(90000),
  });
  if (!resp.ok || !resp.body) throw Error("暂时无法下载结果，请稍后重试。");
  const chunks = [];
  let total = 0;
  for await (const chunk of resp.body) {
    total += chunk.length;
    if (total > maxArchive) throw Error("结果包超过 256 MB，请尝试分段识别。");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
}
function results({ db, folder, demo, service, secret, shell }) {
  const base = path.join(folder, "OCR", demo ? "Example" : "Personal");
  const cache = new Map(),
    inflight = new Map(),
    pending = new Map(),
    jobs = () => db.get("ocrJobs", []);
  const write = (rows) => db.set("ocrJobs", rows);
  let active = true;
  function legacy(j) {
    if (
      !j.file ||
      path.basename(j.file) !== j.file ||
      /[\\/:]/.test(j.file) ||
      !j.file.endsWith("-" + j.id + ".md")
    )
      throw Error("结果路径无效。");
    return path.join(base, member(j.file));
  }
  function root(j) {
    return legacy(j).slice(0, -3);
  }
  function file(j) {
    if (!j.bundle) return legacy(j);
    const entry = member(j.bundle.entry);
    if (!/\.(md|markdown)$/i.test(entry)) throw Error("结果路径无效。");
    return path.join(root(j), entry);
  }
  function checkPath(dest) {
    const rel = path.relative(folder, dest);
    if (rel.startsWith("..") || path.isAbsolute(rel))
      throw Error("结果路径超出书库。");
    let cursor = folder;
    for (const part of rel.split(path.sep)) {
      cursor = path.join(cursor, part);
      if (fs.lstatSync(cursor, { throwIfNoEntry: false })?.isSymbolicLink())
        throw Error("结果路径包含符号链接，请检查识别目录。");
    }
    return dest;
  }
  // Keep this local index separate from MinerU output. Never serialize credentials,
  // remote request IDs, or download URLs. A folder remains readable on its own.
  const marker = ".bibliotheca";
  function saveIndex(dir, j, bundle) {
    const { id, source, identity, name, created, local, start, end } = j;
    const meta = {
      id,
      source,
      identity,
      name,
      created,
      local,
      start,
      end,
      entry: bundle.entry,
      last: bundle.last,
      images: bundle.files.filter((n) => n.startsWith("images/")),
    };
    const tmp = path.join(dir, marker + "-" + randomUUID());
    fs.writeFileSync(tmp, JSON.stringify(meta), { flag: "wx", mode: 0o600 });
    try {
      fs.renameSync(tmp, checkPath(path.join(dir, marker)));
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
  function readIndex(dir, id) {
    try {
      const dest = checkPath(path.join(dir, marker)),
        stat = fs.lstatSync(dest);
      if (stat.isFile() && stat.size < 4 * 1024 * 1024) {
        const data = JSON.parse(fs.readFileSync(dest, "utf8"));
        if (
          data.id === id &&
          typeof data.name === "string" &&
          /^[^/\\]+\.pdf$/i.test(data.name)
        )
          return data;
      }
    } catch {}
    return {};
  }
  // Older directories use a full UUID and may predate the per-folder index.
  function recover() {
    if (!active) return;
    let dirs;
    try {
      dirs = fs.readdirSync(checkPath(base), { withFileTypes: true });
    } catch {
      return;
    }
    const rows = jobs(),
      known = new Map(rows.map((j) => [j.id, j]));
    const found = [];
    let restored = false;
    for (const dir of dirs) {
      if (!dir.isDirectory()) continue;
      const match = dir.name.match(
        /^(.+)-(?:p(\d+)-(\d+|last)|all)-([a-f\d]{8}(?:(?:-[a-f\d]{4}){3}-[a-f\d]{12})?)$/i,
      );
      if (!match || pending.has(match[4])) continue;
      const existing = known.get(match[4]);
      if (
        existing &&
        (existing.state !== "done" ||
          existing.file === dir.name + ".md" ||
          onDisk(existing))
      )
        continue;
      try {
        const [, stem, a, b, id] = match,
          start = Number(a || 1),
          end = !b || b === "last" ? null : Number(b);
        if (
          !Number.isSafeInteger(start) ||
          start < 1 ||
          (end !== null && (!Number.isSafeInteger(end) || end < start))
        )
          continue;
        const dest = checkPath(path.join(base, member(dir.name)));
        const meta = readIndex(dest, id);
        // An eight-digit suffix alone could also be a date on a personal folder.
        if (id.length === 8 && !meta.id) continue;
        const entries = fs
          .readdirSync(dest, { withFileTypes: true })
          .filter((x) => x.isFile() && /\.md$/i.test(x.name))
          .map((x) => x.name);
        // A personal note in the same folder must never become the OCR document.
        const entry = [
          meta.entry,
          "markdown.md",
          "full.md",
          entries.find((x) => /_P[0-9]+(?:–(?:[0-9]+|末页))?\.md$/i.test(x)),
        ].find((x) => entries.includes(x));
        if (!entry) continue;
        const stat = fs.lstatSync(checkPath(path.join(dest, member(entry))));
        if (!stat.isFile() || !stat.size) continue;
        const images = Array.isArray(meta.images)
          ? meta.images.filter(
              (x) =>
                typeof x === "string" &&
                /^images\/[^/\\]+\.(?:png|jpe?g|jpe|webp|avif|bmp|gif|tiff?|svg|jp2)$/i.test(
                  x,
                ) &&
                member(x),
            )
          : [];
        const job = {
          id,
          file: dir.name + ".md",
          name: meta.name || stem + ".pdf",
          source:
            typeof meta.source === "string" &&
            path.basename(meta.source) === meta.name
              ? meta.source
              : "",
          identity: typeof meta.identity === "string" ? meta.identity : "",
          start,
          end,
          local: meta.local === true,
          state: "done",
          message: "",
          created: Number.isSafeInteger(meta.created)
            ? meta.created
            : Math.trunc(stat.mtimeMs),
          bundle: {
            entry,
            files: [entry, ...images],
            last: Number.isSafeInteger(meta.last) ? meta.last : undefined,
            indexed: !!meta.id,
          },
        };
        if (!onDisk(job)) continue;
        if (existing) Object.assign(existing, job);
        else found.push(job);
        known.set(id, job);
        restored = true;
      } catch {
        /* Ignore an incomplete or untrusted folder, not the entire history. */
      }
    }
    if (restored)
      write([...rows, ...found].sort((a, b) => b.created - a.created));
  }
  function resultEntry(j, last) {
    const end = j.end ?? last;
    const suffix =
      "_P" + j.start + (end === j.start ? "" : "–" + (end ?? "末页")) + ".md";
    let stem = path.parse(j.name).name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
    const chars = Array.from(stem);
    let bytes = Buffer.byteLength(stem + suffix);
    while (bytes > 255 && chars.length) bytes -= Buffer.byteLength(chars.pop());
    return member(chars.join("") + suffix);
  }
  function lastPage(unpacked, stage, j) {
    if (j.end != null) return j.end;
    const name =
      unpacked.files.find((n) => /(^|\/)structured_content\.json$/i.test(n)) ??
      unpacked.files.find((n) => /(^|\/)middle_json\.json$/i.test(n));
    if (!name) return;
    const dest = path.join(stage, name);
    if (fs.statSync(dest).size > maxMD) return;
    try {
      const pages = JSON.parse(fs.readFileSync(dest, "utf8")).pages;
      if (Array.isArray(pages) && pages.length)
        return j.start + pages.length - 1;
    } catch {}
  }
  function storeResult(j, zip) {
    const target = checkPath(root(j));
    fs.mkdirSync(base, { recursive: true });
    const stage = fs.mkdtempSync(path.join(base, ".saving-"));
    try {
      const unpacked = unpack(zip, stage);
      if (!unpacked.md.trim()) fail();
      if (j.batch && !j.local)
        unpacked.md = require("./cloud-notes.cjs").cloudNotes(unpacked, stage);
      const output = fs.mkdtempSync(path.join(stage, ".reading-"));
      const unpackedFiles = require("./reading.cjs").reading(
        unpacked,
        stage,
        output,
      );
      const last = lastPage(unpacked, stage, j);
      const entry = j.bundle?.entry || resultEntry(j, last);
      const files = unpackedFiles.files.map((n) =>
        n === unpackedFiles.entry ? entry : n,
      );
      if (entry !== unpackedFiles.entry) {
        const newPath = path.join(output, member(entry));
        fs.mkdirSync(path.dirname(newPath), { recursive: true });
        fs.renameSync(path.join(output, unpackedFiles.entry), newPath);
      }
      const bundle = {
        entry,
        last,
        indexed: true,
        files: [...new Set([...(j.bundle?.files || []), ...files])],
      };
      if (!fs.existsSync(target)) {
        saveIndex(output, j, bundle);
        fs.renameSync(output, target);
      } else {
        // A first save must not merge into a directory created after submission.
        if (!j.bundle && j.id.length === 8)
          throw Error("结果文件重名，请检查识别目录。");
        // Re-query a task with missing files without overwriting user edits.
        for (const name of files) {
          const dest = checkPath(path.join(target, name));
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          if (!fs.existsSync(dest))
            fs.copyFileSync(
              path.join(output, name),
              dest,
              fs.constants.COPYFILE_EXCL,
            );
          if (!fs.lstatSync(dest).isFile())
            throw Error("结果文件重名，请检查识别目录。");
        }
        saveIndex(target, j, bundle);
      }
      return bundle;
    } finally {
      fs.rmSync(stage, { recursive: true, force: true });
    }
  }
  function removeResult(j) {
    if (!j.bundle) {
      if (onDisk(j)) fs.unlinkSync(checkPath(file(j)));
      return;
    }
    const target = checkPath(root(j)),
      dirs = new Set([target]);
    if (j.bundle.indexed && readIndex(target, j.id).id === j.id)
      fs.unlinkSync(checkPath(path.join(target, marker)));
    for (const name of j.bundle.files) {
      const dest = checkPath(path.join(target, member(name)));
      if (fs.lstatSync(dest, { throwIfNoEntry: false })?.isFile())
        fs.unlinkSync(dest);
      for (
        let dir = path.dirname(dest);
        dir !== target && dir.startsWith(target + path.sep);
        dir = path.dirname(dir)
      )
        dirs.add(dir);
    }
    for (const dir of [...dirs].sort((a, b) => b.length - a.length)) {
      try {
        fs.rmdirSync(dir);
      } catch (e) {
        if (!["ENOTEMPTY", "ENOENT", "EEXIST"].includes(e.code)) throw e;
      }
    }
  }

  function onDisk(j) {
    try {
      const s = fs.lstatSync(checkPath(file(j)));
      return s.isFile() && !s.isSymbolicLink();
    } catch {
      return false;
    }
  }
  function update(id, patch) {
    if (active)
      write(jobs().map((j) => (j.id === id ? { ...j, ...patch } : j)));
  }
  function resultName(name, range, id) {
    const stem = Array.from(
      path.parse(name).name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_"),
    )
      .slice(0, 56)
      .join("");
    return (
      stem +
      (range.end === null && range.start === 1
        ? "-all"
        : range.start
          ? "-p" + range.start + "-" + (range.end ?? "last")
          : "-history") +
      "-" +
      id +
      ".md"
    );
  }
  function identity(f) {
    return f.ino && f.dev != null
      ? [f.dev, f.ino, f.size, f.mtime].join(":")
      : "";
  }
  // Retain request IDs and all paths inside an OCR bundle.
  function syncSources(files, renamed) {
    if (!renamed) recover();
    const rows = jobs();
    if (!active || !rows.length) return;
    const names = new Map(),
      paths = new Map(),
      unique = new Map();
    for (const f of files) {
      paths.set(f.full, f);
      names.set(f.name, names.has(f.name) ? null : f);
      const k = identity(f);
      if (k) unique.set(k, unique.has(k) ? null : f);
    }
    let dirty = false;
    const moves = [];
    const next = rows.map((j) => {
      if (renamed && j.source !== renamed) return j;
      const exact = paths.get(j.source);
      const f =
        exact ||
        (j.identity && unique.get(j.identity)) ||
        (!j.source && names.get(j.name));
      if (!renamed && !f) return j;
      if (!exact && f && j.source && fs.existsSync(j.source)) return j;
      const updated = f
        ? { ...j, name: f.name, source: f.full, identity: identity(f) }
        : { ...j };
      if (
        f &&
        (j.source !== f.full ||
          j.identity !== updated.identity ||
          j.name !== f.name)
      )
        dirty = true;
      if (!j.file?.endsWith("-" + j.id + ".md") || !updated.name)
        return updated;
      const file = resultName(updated.name, j, j.id);
      if (file === j.file) return updated;
      const fresh = { ...updated, file };
      const from = checkPath(j.bundle ? root(j) : legacy(j)),
        to = checkPath(j.bundle ? root(fresh) : legacy(fresh));
      if (fs.existsSync(from)) {
        if (fs.existsSync(to) && path.relative(from, to) !== "") return updated;
        moves.push([from, to, updated, file]);
      } else if (j.state !== "done" || fs.existsSync(to)) {
        updated.file = file;
        dirty = true;
      }
      return updated;
    });
    const moved = [];
    for (const [from, to, job, file] of moves) {
      try {
        fs.renameSync(from, to);
        moved.push([from, to]);
        job.file = file;
        dirty = true;
      } catch {
        // Open folders on Windows may be locked. Keep a usable path and retry on scan.
      }
    }
    // Keep generated names and the database consistent even when a write fails.
    const refresh = [];
    next.forEach((j, i) => {
      if (!j.bundle?.indexed || j.state !== "done") return;
      const entry = resultEntry(j, j.bundle.last);
      if (j.bundle.entry === entry && (rows[i] === j || (!dirty && !renamed)))
        return;
      if (!onDisk(j)) return;
      if (j.bundle.entry !== entry) {
        try {
          const from = checkPath(file(j)),
            to = checkPath(path.join(root(j), entry));
          if (fs.existsSync(to)) return;
          fs.renameSync(from, to);
          moved.push([from, to]);
          const files = j.bundle.files.map((n) =>
            n === j.bundle.entry ? entry : n,
          );
          j.bundle = { ...j.bundle, entry, files };
          dirty = true;
        } catch {
          return;
        }
      }
      if (dirty || renamed) refresh.push(j);
    });
    if (dirty)
      try {
        write(next);
      } catch (e) {
        for (const [from, to] of moved.reverse()) fs.renameSync(to, from);
        throw e;
      }
    for (const j of refresh) {
      try {
        saveIndex(root(j), j, j.bundle);
      } catch {
        /* A read-only directory must not prevent access to saved results. */
      }
    }
  }
  function nextId() {
    // Include in-progress tasks and folders not yet restored to this database.
    const used = new Set(jobs().map((j) => j.id));
    try {
      for (const name of fs.readdirSync(checkPath(base))) {
        const match = /-([a-f0-9]{8})(?:\.md)?$/i.exec(name);
        if (match) used.add(match[1].toLowerCase());
      }
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }
    let id;
    do {
      id = randomBytes(4).toString("hex");
    } while (pending.has(id) || used.has(id));
    return id;
  }
  function ticket(item, range) {
    const id = nextId();
    return {
      id,
      source: item.full,
      name: item.name,
      identity: identity(item),
      start: range.start,
      end: range.end,
      created: Date.now(),
      file: resultName(item.name, range, id),
    };
  }
  // Only persist a local job once settled. A killed process cannot leave a
  // phantom running row, and input credentials never become part of the ticket.
  async function track(item, range, run) {
    const local = range.mode === "local";
    for (const job of pending.values()) {
      if (
        job.source === item.full &&
        job.local === local &&
        job.start === range.start &&
        job.end === range.end
      )
        return { job: job.id };
    }
    const row = { ...ticket(item, range), local, state: "running" };
    pending.set(row.id, row);
    let response;
    try {
      response = await run(row);
      return response;
    } finally {
      pending.delete(row.id);
      if (active && !response?.job) {
        write([
          {
            ...row,
            state: "failed",
            issue: response?.issue,
            message: local ? "" : response?.error || "",
            finished: Date.now(),
          },
          ...jobs(),
        ]);
      }
    }
  }
  function submit(item, params, batch, row = ticket(item, params)) {
    if (!active || typeof batch !== "string" || !/^[A-Za-z0-9_-]+$/.test(batch))
      throw Error("Request ID 无效，请检查任务。");
    const job = {
      ...row,
      batch,
      keyId: params.keyId || "",
      state: "pending",
      message: "",
    };
    write([job, ...jobs()]);
    if (!job.keyId && params.token) cache.set(job.id, params.token);
    return job;
  }
  function importLocal(item, range, zip, row = ticket(item, range)) {
    if (!active) throw Error("书库已切换。");
    const job = { ...row, local: true, state: "done", message: "" };
    const { id } = job;
    job.bundle = storeResult(job, zip);
    job.finished = Date.now();
    try {
      write([job, ...jobs()]);
    } catch (err) {
      removeResult(job);
      throw Object.assign(err, { code: "SAVE" });
    }
    return { job: id };
  }
  async function poll(j, token, keyId, supplemental = false) {
    if (!j.batch || j.local) return;
    if (inflight.has(j.id)) return inflight.get(j.id);
    const task = (async () => {
      try {
        if (!supplemental && keyId) {
          update(j.id, { keyId });
          cache.delete(j.id);
        } else if (!supplemental && token) {
          cache.set(j.id, token);
          update(j.id, { keyId: "" });
        }
        const auth =
          token ||
          cache.get(j.id) ||
          ((keyId || j.keyId) && (await secret(keyId || j.keyId)));
        if (!auth) throw Error("请重新选择密钥或输入密钥以继续查询。");
        const status = await service("ocr", { batch: j.batch, token: auth });
        if (!active) return;
        if (supplemental && status.state !== "done")
          throw Error(
            status.error || "此批次暂时无法补取附件，已保留原 Markdown。",
          );
        if (status.state === "failed") {
          update(j.id, {
            state: "failed",
            message: status.error || "识别未完成。",
          });
          cache.delete(j.id);
          return;
        }
        if (status.error || !status.state)
          throw Error(status.error || "服务暂时无法查询此批次。");
        if (status.state !== "done") {
          update(j.id, { state: status.state, message: "" });
          return;
        }
        if (!supplemental) update(j.id, { state: "saving", message: "" });
        const zip = await downloadBundle(status.url);
        if (!active) return;
        const latest = jobs().find((x) => x.id === j.id);
        if (!latest) return;
        const bundle = storeResult(latest, zip);
        update(j.id, {
          bundle,
          state: "done",
          message: "",
          finished: Date.now(),
        });
        cache.delete(j.id);
      } catch (e) {
        if (supplemental) throw e;
        update(j.id, {
          state: "retry",
          message: String(e.message || "请重新查询。").slice(0, 280),
        });
      }
    })();
    inflight.set(j.id, task);
    try {
      await task;
    } finally {
      inflight.delete(j.id);
    }
  }
  function list(source) {
    return [
      ...Array.from(pending.values()).reverse(),
      ...jobs().filter((j) => !pending.has(j.id)),
    ]
      .filter((j) => !source || j.source === source)
      .map(({ bundle, ...job }) => {
        const j = { ...job, bundle };
        return {
          ...job,
          fileCount: bundle?.files.length,
          location: file(j),
          busy: pending.has(j.id) || inflight.has(j.id),
          exists: j.state === "done" && onDisk(j),
        };
      });
  }
  async function act(p) {
    if (p.op === "list") {
      recover();
      return list(p.source);
    }
    if (p.op === "folder") {
      fs.mkdirSync(base, { recursive: true });
      const err = await shell.openPath(base);
      if (err) throw Error(err);
      return;
    }
    if (pending.has(p.id) || (p.op === "delete" && inflight.has(p.id)))
      throw Error("请等待文件任务结束");
    const j = jobs().find((j) => j.id === p.id);
    if (!j) throw Error("未找到识别任务。");
    if (p.op === "attachments") {
      if (j.bundle || !onDisk(j)) throw Error("仅可对旧版 Markdown 补取附件。");
      await poll(j, p.token?.trim(), p.keyId, true);
      return;
    }
    if (p.op === "refresh") {
      if (!onDisk(j)) await poll(j, p.token?.trim(), p.keyId);
      else update(j.id, { state: "done", message: "" });
      return;
    }
    if (p.op === "delete") {
      removeResult(j);
      write(jobs().filter((x) => x.id !== j.id));
      cache.delete(j.id);
      return;
    }
    if (!onDisk(j)) throw Error("本地 Markdown 文件不存在，可尝试重新查询。");
    if (p.op === "reveal") return shell.showItemInFolder(file(j));
    if (p.op === "open") {
      const err = await shell.openPath(file(j));
      if (err) throw Error(err);
      return;
    }
    throw Error("未知操作");
  }
  const needsPoll = (j) =>
    !!j.batch && !j.local && !["done", "retry", "failed"].includes(j.state);
  async function tick() {
    if (!active) return;
    const queue = jobs().filter((j) => needsPoll(j) && !inflight.has(j.id));
    for (const j of queue) {
      if (!active) return;
      if (onDisk(j)) update(j.id, { state: "done", message: "" });
      else if (j.keyId || cache.has(j.id)) await poll(j);
      else update(j.id, { state: "retry", message: "请提供密钥以继续查询。" });
    }
  }
  const timer = setInterval(() => tick().catch(() => {}), 12000);
  timer.unref();
  return {
    act,
    track,
    get working() {
      return (
        active &&
        (pending.size > 0 || inflight.size > 0 || jobs().some(needsPoll))
      );
    },
    submit,
    importLocal,
    syncSources,
    tick,
    close() {
      active = false;
      clearInterval(timer);
      cache.clear();
    },
  };
}
module.exports = { results, extractMarkdown };
