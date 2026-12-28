"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const { library, validateData } = require("./database.cjs");
const standard = "Bibliotheca-v5.sqlite3";
const example = "Example-v5.sqlite3";
const same = (a, b) => path.relative(a, b) === "";
const inFolder = (file, folder) => {
  const relative = path.relative(folder, file);
  return (
    relative !== ".." &&
    !relative.startsWith(".." + path.sep) &&
    !path.isAbsolute(relative)
  );
};

// Only accept an existing v5 catalog. A SQLite file selected by mistake must
// never have its schema initialized or its user_version changed.
function verifyCatalog(file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile())
    throw Error("找不到该文献库。");
  let handle;
  try {
    handle = new DatabaseSync(file, { readOnly: true });
    handle.exec("PRAGMA trusted_schema=OFF;PRAGMA query_only=ON;");
    if (handle.prepare("PRAGMA user_version").get().user_version !== 5)
      throw Error();
    const fields = {
      topics: "name,pos,title,description",
      works: "id,pos,topic,type,note,star,sample,tags",
      editions:
        "id,work,pos,title,author,edition,year,publisher,credit,language,source,series",
      bylines: "edition,person,name,nationality,pos,role",
      people: "id,nationality",
      volumes: "id,edition,pos,no,title,year,publisher,credit",
      relations: "work,target,kind",
      subscriptions: "name,url",
      preferences: "name,value",
      files: "path,edition_id",
    };
    const tables = new Set(
      handle
        .prepare("SELECT name FROM sqlite_schema WHERE type='table'")
        .all()
        .map((r) => r.name),
    );
    for (const [table, cols] of Object.entries(fields)) {
      if (!tables.has(table)) throw Error();
      const keys = new Set(
        handle
          .prepare("PRAGMA table_info(" + table + ")")
          .all()
          .map((r) => r.name),
      );
      if (cols.split(",").some((c) => !keys.has(c))) throw Error();
    }
    if (
      handle
        .prepare("SELECT 1 FROM sqlite_schema WHERE type='trigger' LIMIT 1")
        .get()
    )
      throw Error();
  } catch {
    throw Error("请选择有效的 Bibliotheca 文献库。");
  } finally {
    handle?.close();
  }
}
function libraries(folder, personal) {
  // The catalog list must survive deletion of any database, including the
  // original personal database that held the list in earlier 5.0 builds.
  const indexFile = path.join(folder, "LibraryIndex.json");
  const originals = [
    {
      id: "personal",
      name: "我的文献库",
      filename: path.join(folder, standard),
    },
    { id: "example", name: "示例文献库", filename: path.join(folder, example) },
  ];
  const prior = fs.existsSync(indexFile)
    ? JSON.parse(fs.readFileSync(indexFile, "utf8"))
    : null;
  if (prior && (!Array.isArray(prior.rows) || !Array.isArray(prior.hidden)))
    throw Error("文献库列表无效。");
  if (
    !personal &&
    (!prior?.hidden.includes("personal") ||
      fs.existsSync(originals[0].filename))
  )
    personal = library(folder);
  let state = prior || {
    rows: personal?.get("libraryList", []) || [],
    hidden: [],
  };
  function commit(next) {
    const temp = indexFile + "." + randomUUID() + ".tmp";
    try {
      fs.writeFileSync(temp, JSON.stringify(next), {
        flag: "wx",
        encoding: "utf8",
        flush: true,
      });
      fs.renameSync(temp, indexFile);
    } finally {
      if (fs.existsSync(temp)) fs.unlinkSync(temp);
    }
    state = next;
  }
  function builtIn(id) {
    const row = originals.find((r) => r.id === id);
    if (!row) throw Error("找不到该文献库。");
    return row;
  }
  const entries = () => state.rows;
  function list() {
    return [
      ...originals.filter(
        (r) => !state.hidden.includes(r.id) || fs.existsSync(r.filename),
      ),
      ...entries().map(({ id, name, file }) => ({
        id,
        name,
        filename: path.resolve(folder, file),
      })),
    ];
  }
  function known(id) {
    const found = list().find((row) => row.id === id);
    if (!found) throw Error("找不到该文献库。");
    return found;
  }
  function register(row) {
    if (originals.some((r) => r.id === row.id)) {
      if (state.hidden.includes(row.id))
        commit({ ...state, hidden: state.hidden.filter((v) => v !== row.id) });
      return;
    }
    if (entries().some((r) => r.id === row.id)) return;
    const file = inFolder(row.filename, folder)
      ? path.relative(folder, row.filename)
      : row.filename;
    commit({
      ...state,
      rows: [...entries(), { id: row.id, name: row.name, file }],
    });
  }
  function choose(file) {
    const filename = fs.realpathSync(file);
    const found = list().find(
      (r) =>
        same(filename, r.filename) ||
        (fs.existsSync(r.filename) &&
          same(filename, fs.realpathSync(r.filename))),
    );
    if (found) return found;
    const dir = path.dirname(filename);
    const name =
      path.basename(filename).toLowerCase() === standard.toLowerCase()
        ? path.basename(
            /^data$/i.test(path.basename(dir)) ? path.dirname(dir) : dir,
          )
        : path.parse(filename).name;
    return { id: randomUUID(), name: name || "文献库", filename };
  }
  function create(input) {
    const name = String(input || "").trim();
    if (
      !name ||
      name.length > 80 ||
      /[\\/:*?"<>|\x00-\x1f]|\.$/.test(name) ||
      /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)
    )
      throw Error("文献库名称无效。");
    if (
      [...originals, ...entries()].some(
        (x) => x.name.toLowerCase() === name.toLowerCase(),
      )
    )
      throw Error("已有同名文献库。");
    const parent = path.join(folder, "Libraries");
    fs.mkdirSync(parent, { recursive: true });
    let dir = path.join(parent, name);
    // Never reuse the old backups or recognition output for a different database.
    for (let n = 2; fs.existsSync(dir); n++)
      dir = path.join(parent, name + " (" + n + ")");
    fs.mkdirSync(dir);
    const filename = path.join(dir, standard);
    const created = library(dir);
    try {
      created.save(require("./model.cjs").empty());
    } finally {
      created.close();
    }
    return { id: randomUUID(), name, filename };
  }
  function open(row) {
    if (row.id === "personal" || row.id === "example") {
      const isDemo = row.id === "example";
      const target = builtIn(row.id);
      const skipLegacy = state.hidden.includes(row.id);
      const db =
        (!isDemo && personal) ||
        library(folder, isDemo, skipLegacy ? target.filename : "");
      try {
        register(target);
      } catch (error) {
        if (db !== personal) db.close();
        throw error;
      }
      if (!isDemo) personal = db;
      return { db, storage: folder };
    }
    verifyCatalog(row.filename);
    const dir = path.dirname(row.filename);
    const storage =
      path.basename(row.filename).toLowerCase() === standard.toLowerCase()
        ? dir
        : row.filename + ".data";
    const db = library(storage, false, row.filename);
    try {
      const current = db.read();
      if (!current) throw Error("该文献库尚未初始化。");
      validateData(current);
      register(row);
      return { db, storage };
    } catch (e) {
      db.close();
      throw e;
    }
  }
  async function remove(id, trash) {
    const row = known(id),
      file = row.filename;
    const st = fs.lstatSync(file, { throwIfNoEntry: false });
    if (st) {
      if (!st.isFile() || st.isSymbolicLink() || st.nlink > 1)
        throw Error("无法删除链接或非数据库文件。");
      verifyCatalog(file);
      if (
        list().some(
          (r) =>
            r.id !== id &&
            fs.existsSync(r.filename) &&
            same(fs.realpathSync(r.filename), fs.realpathSync(file)),
        )
      )
        throw Error("该文件还关联了其他文献库。");
    }
    const old = state;
    const next = {
      rows: entries().filter((r) => r.id !== id),
      hidden: [...state.hidden],
    };
    if (originals.some((r) => r.id === id) && !next.hidden.includes(id))
      next.hidden.push(id);
    if (id === "personal" && personal) {
      personal.close();
      personal = null;
    }
    if (st) {
      // Fold the WAL into the main file before sending a single database to
      // the system trash. An open reader/writer must make the operation fail.
      let h;
      try {
        h = new DatabaseSync(file);
        h.exec("PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=500;");
        const checkpoint = h.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get();
        if (
          checkpoint.busy ||
          h.prepare("PRAGMA journal_mode=DELETE").get().journal_mode !==
            "delete"
        )
          throw Error();
      } catch {
        throw Error("数据库正在使用或不可写，请关闭占用该文件的程序后重试。");
      } finally {
        h?.close();
      }
      const latest = fs.lstatSync(file);
      if (!latest.isFile() || latest.dev !== st.dev || latest.ino !== st.ino)
        throw Error("数据库文件已改变，请重新选择。");
    }
    try {
      commit(next);
      if (st) await trash(file);
    } catch (error) {
      if (state !== old) commit(old);
      if (id === "personal" && !personal && fs.existsSync(file))
        personal = library(folder, false, file);
      throw error;
    }
  }
  return {
    list,
    choose,
    known,
    create,
    open,
    remove,
    builtIn,
    get personal() {
      return personal;
    },
  };
}
module.exports = { libraries };
