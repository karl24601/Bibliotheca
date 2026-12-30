const fs = require("node:fs/promises"),
  path = require("node:path"),
  { constants } = require("node:fs"),
  { randomUUID } = require("node:crypto");
const {
  fileName: nameFor,
  smartMatch,
  namingGroups,
  validNaming,
  defaultExtensions,
  extensions,
} = require("./model.cjs");
async function moveFile(src, dst, info) {
  const check = async () => {
    const stat = await fs.lstat(src);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.size !== info.size ||
      stat.mtimeMs !== info.mtime ||
      stat.ino !== info.ino
    )
      throw Error("原文件有变化，请重新扫描");
  };
  await check();
  // The new directory entry must not exist. Hard links keep the exact file and metadata.
  try {
    await fs.link(src, dst);
  } catch (e) {
    if (e.code === "EEXIST") throw Error("目标文件已存在");
    if (
      !["EPERM", "ENOSYS", "EOPNOTSUPP", "ENOTSUP", "EXDEV", "EINVAL"].includes(
        e.code,
      )
    )
      throw e;
    await fs.copyFile(src, dst, constants.COPYFILE_EXCL);
    const a = await fs.open(src, "r"),
      b = await fs.open(dst, "r");
    try {
      if ((await b.stat()).size !== info.size)
        throw Error("大小不符，保留原件");
      const part = 1024 * 1024,
        left = Buffer.alloc(part),
        right = Buffer.alloc(part);
      for (let i = 0; i < info.size; i += part) {
        const len = Math.min(part, info.size - i);
        const [r, s] = await Promise.all([
          a.read(left, 0, len, i),
          b.read(right, 0, len, i),
        ]);
        if (
          r.bytesRead !== len ||
          s.bytesRead !== len ||
          !left.subarray(0, len).equals(right.subarray(0, len))
        )
          throw Error("校验未通过，保留原件");
      }
    } finally {
      await a.close();
      await b.close();
    }
  }
  await check();
  await fs.unlink(src);
}
function catalogue(db, syncSources) {
  const items = new Map();
  const options = (values) => {
    if (values !== undefined) {
      if (scanning || renaming) throw Error("目录正在处理中");
      const naming = values.naming ?? options().naming;
      const namingDefaults = values.namingDefaults ?? options().namingDefaults;
      if (!validNaming(naming) || !validNaming(namingDefaults))
        throw Error("命名格式需包含书目字段");
      if (
        typeof values.extensions !== "string" ||
        values.extensions.length > 2048
      )
        throw Error("文件格式无效");
      const prior = options();
      const recursive = values.recursive ?? prior.recursive;
      const selected =
        values.subfolder !== undefined
          ? values.subfolder === ""
            ? []
            : [values.subfolder]
          : (values.subfolders ?? prior.subfolders);
      if (
        typeof recursive !== "boolean" ||
        !Array.isArray(selected) ||
        selected.some(
          (dir) =>
            typeof dir !== "string" ||
            !dir ||
            !root ||
            dir.length > 32767 ||
            path.isAbsolute(dir) ||
            path.win32.isAbsolute(dir) ||
            dir
              .split(/[\\/]/)
              .some(
                (k) =>
                  !k ||
                  k.startsWith(".") ||
                  k.includes("\0") ||
                  k.includes(":"),
              ),
        )
      )
        throw Error("子文件夹无效");
      db.set("fileOptions", {
        recursive,
        subfolders: [...new Set(selected)],
        namingDefaults: namingDefaults.map((g) => ({
          ...g,
          format: g.format.trim(),
        })),
        naming: naming.map((g) => ({ ...g, format: g.format.trim() })),
        extensions: extensions(values.extensions)
          .map((k) => k.toUpperCase())
          .join("、"),
      });
    }
    const { subfolder, subfolders, format, ...saved } = db.get(
      "fileOptions",
      {},
    );
    return {
      naming: namingGroups(format),
      namingDefaults: namingGroups(),
      extensions: defaultExtensions,
      recursive: true,
      ...saved,
      subfolders: Array.isArray(subfolders)
        ? subfolders
        : subfolder
          ? [subfolder]
          : [],
    };
  };
  const accepts = (name) =>
    extensions(options().extensions).includes(
      path.extname(name).slice(1).toLowerCase(),
    );
  let root = db.get("folder", ""),
    scanning = false,
    renaming = false;
  // Enumerate folder names only on demand. A root-only scan never reads inside a child folder.
  async function subfolders() {
    const start = root,
      dirs = [];
    async function visit(dir) {
      let rows;
      try {
        rows = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        if (dir === start) throw Error("无法读取书库目录。");
        return;
      }
      for (const row of rows) {
        if (
          !row.isDirectory() ||
          row.isSymbolicLink() ||
          row.name.startsWith(".")
        )
          continue;
        const full = path.join(dir, row.name);
        dirs.push(path.relative(start, full));
        await visit(full);
      }
    }
    if (start) await visit(start);
    return dirs.sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true }));
  }
  async function scan(chosen) {
    if (scanning || renaming) throw Error("目录正在处理中");
    scanning = true;
    try {
      if (chosen !== undefined) {
        const next = chosen ? await fs.realpath(chosen) : "";
        if (next !== root && options().subfolders.length)
          db.set("fileOptions", { ...options(), subfolders: [] });
        root = next;
        db.set("folder", root);
      }
      items.clear();
      let skipped = 0;
      const { recursive, subfolders, extensions: formats } = options();
      const types = new Set(extensions(formats));
      const selected = new Set(recursive ? subfolders : []);
      const missing = new Set(selected),
        ancestors = new Set();
      for (const dir of selected) {
        for (
          let parent = path.dirname(dir);
          parent !== "." && path.dirname(parent) !== parent;
          parent = path.dirname(parent)
        )
          ancestors.add(parent);
      }
      const books = [],
        matches = db.links();
      async function walk(parent, inside = !selected.size) {
        let paths;
        try {
          paths = await fs.readdir(parent, { withFileTypes: true });
        } catch {
          if (parent === root)
            throw Error("无法读取书库，请检查目录是否存在或更换目录");
          skipped++;
          return;
        }
        for (const f of paths) {
          if (f.isSymbolicLink() || f.name.startsWith(".")) continue;
          const full = path.join(parent, f.name);
          if (f.isDirectory()) {
            if (!recursive) continue;
            const relative = path.relative(root, full);
            // Follow selected ancestors by their actual directory entries only.
            const included = inside || selected.has(relative);
            if (!included && !ancestors.has(relative)) continue;
            missing.delete(relative);
            await walk(full, included);
            continue;
          }
          if (
            (parent !== root && !inside) ||
            !f.isFile() ||
            !types.has(path.extname(f.name).slice(1).toLowerCase())
          )
            continue;
          try {
            const st = await fs.lstat(full);
            if (!st.isFile() || st.isSymbolicLink()) continue;
            const id = randomUUID();
            const rec = {
              id,
              full,
              name: f.name,
              path: path.relative(root, full),
              size: st.size,
              mtime: st.mtimeMs,
              ino: st.ino,
              dev: st.dev,
            };
            items.set(id, rec);
            books.push({
              id,
              name: f.name,
              path: rec.path,
              size: st.size,
              match: matches.get(full) ?? null,
            });
          } catch {
            skipped++;
          }
        }
      }
      if (root) {
        await walk(root);
        syncSources?.([...items.values()]);
      }
      return {
        root,
        files: books,
        skipped,
        missing: [...missing].join("」、「"),
      };
    } finally {
      scanning = false;
    }
  }
  async function getItem(id) {
    const item = items.get(id);
    if (!item || !root) throw Error("文件列表已更新，请重新扫描");
    const full = await fs.realpath(item.full);
    const sub = path.relative(root, full);
    if (
      path.isAbsolute(sub) ||
      sub === ".." ||
      sub.startsWith(".." + path.sep) ||
      path.relative(full, item.full) !== "" ||
      !accepts(full)
    )
      throw Error("文件不在已连接的目录中");
    return item;
  }
  async function match(id, edition) {
    const item = await getItem(id);
    db.link(item.full, edition);
  }
  async function smart() {
    if (scanning || renaming) throw Error("目录正在处理中");
    const data = db.read(),
      old = db.links(),
      ids = new Map(
        data.works.flatMap((w) =>
          w.editions.flatMap((e) => [e, ...e.volumes].map((v) => [v.id, true])),
        ),
      );
    const skipped = {};
    const suggestions = smartMatch(
      [...items.values()].filter((f) => !ids.has(old.get(f.full))),
      data.works,
      data.aliases,
      (id, hits) => {
        skipped[id] = hits;
      },
      db.get("matchMinimum", 4),
    );
    db.batchMatch(
      suggestions.map(({ id, match }) => [items.get(id).full, match]),
    );
    return { suggestions, skipped };
  }
  async function rename(rows) {
    if (scanning || renaming) throw Error("目录正在处理中");
    renaming = true;
    const editions = new Map(
      require("./model.cjs")
        .filesFor(db.read()?.works || [])
        .map((e) => [e.id, e]),
    );
    let ok = 0;
    const errors = [];
    try {
      for (const row of rows) {
        let f;
        try {
          f = await getItem(row.id);
          const ed = editions.get(row.edition);
          if (
            !ed ||
            nameFor(ed, path.extname(f.name), options().naming) !==
              row.target ||
            !accepts(row.target) ||
            path.basename(row.target) !== row.target
          )
            throw Error("书目信息有变化，请刷新");
          const dest = path.join(path.dirname(f.full), row.target);
          if (f.full === dest) continue;
          await moveFile(f.full, dest, f);
          db.link(f.full, null);
          db.link(dest, row.edition);
          const jobs = db.get("ocrJobs", []);
          if (jobs.some((j) => j.source === f.full))
            db.set(
              "ocrJobs",
              jobs.map((j) =>
                j.source === f.full
                  ? { ...j, source: dest, name: row.target }
                  : j,
              ),
            );
          syncSources?.([], dest);
          items.delete(f.id);
          ok++;
        } catch (e) {
          errors.push(
            (f?.name || "文件") +
              "・" +
              (e.code === "EEXIST" ? "目标文件已存在" : e.message),
          );
        }
      }
      return { ok, errors };
    } finally {
      renaming = false;
    }
  }
  return {
    scan,
    subfolders,
    options,
    smart,
    match,
    getItem,
    rename,
    get busy() {
      return renaming;
    },
  };
}
module.exports = { catalogue, moveFile, nameFor };
