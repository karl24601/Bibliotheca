const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs"),
  path = require("node:path");
const {
  migrate,
  lang,
  parent,
  loose,
  codes,
  newest,
  portableBackup,
  backupRules,
  hasBackupContent,
  optionRemoval,
} = require("./model.cjs");

function validateData(d) {
  const strings = (v) =>
    Array.isArray(v) && v.every((t) => typeof t === "string");
  if (
    !d ||
    !strings(d.countries) ||
    !strings(d.relations) ||
    !d.terms ||
    !["forms", "roles", "languages", "tags"].every((k) =>
      strings(d.terms[k]),
    ) ||
    ![
      "fixedCountries",
      "fixedForms",
      "fixedRoles",
      "fixedTags",
      "primaryRoles",
    ].every((k) => d.terms[k] === undefined || strings(d.terms[k])) ||
    !d.aliases ||
    !strings(d.topics) ||
    new Set(d.topics).size !== d.topics.length ||
    !Array.isArray(d.feeds) ||
    !Array.isArray(d.works)
  )
    throw Error("书目结构不完整");
  if (
    !d.catalog ||
    JSON.stringify(d.topics) !== JSON.stringify(codes(d.catalog))
  )
    throw Error("目录编码与顺序不一致");
  for (const t of d.topics)
    if (
      !/^[A-Z]+(?:\.[a-zA-Z0-9]+)*$/.test(t) ||
      !d.catalog[t].name?.trim() ||
      typeof d.catalog[t].note !== "string" ||
      (parent(t) && !d.catalog[parent(t)])
    )
      throw Error("知识领域缺少上级目录或名称");
  const works = new Set(),
    versions = new Set();
  for (const w of d.works) {
    if (
      typeof w.id !== "string" ||
      !w.id ||
      works.has(w.id) ||
      (w.topic !== loose && !d.topics.includes(w.topic)) ||
      !Array.isArray(w.links) ||
      !Array.isArray(w.editions) ||
      !w.editions.length ||
      typeof w.note !== "string" ||
      typeof w.type !== "string"
    )
      throw Error("书目信息或条目编号无效");
    if (
      (w.type !== "" && !w.type.trim()) ||
      !strings(w.tags) ||
      newest(w.editions).some((e, i) => w.editions[i] !== e)
    )
      throw Error("文献类型或版本排序无效");
    works.add(w.id);
    for (const v of w.editions) {
      if (
        !v.id ||
        (v.edition && !/^[1-9]\d{0,3}$/.test(v.edition)) ||
        versions.has(v.id) ||
        ![
          "id",
          "title",
          "author",
          "series",
          "edition",
          "year",
          "publisher",
          "language",
          "credit",
          "source",
        ].every((k) => typeof v[k] === "string") ||
        !v.title.trim()
      )
        throw Error("版本信息不完整或编号重复");
      if (!v.language || lang(v.language) !== lang(w.editions[0].language))
        throw Error("请按语言分开建档");
      if (
        !Array.isArray(v.people) ||
        !Array.isArray(v.volumes) ||
        !v.people.every(
          (p) =>
            p.id &&
            p.name &&
            typeof p.role === "string" &&
            strings([p.name, p.nation, p.id]),
        )
      )
        throw Error("作者记录不完整");
      versions.add(v.id);
      for (const z of v.volumes) {
        if (
          !z.id ||
          versions.has(z.id) ||
          !z.no.trim() ||
          !strings([z.id, z.no, z.title, z.year, z.publisher, z.credit])
        )
          throw Error("分册记录不完整");
        versions.add(z.id);
      }
    }
  }
  for (const f of d.feeds)
    if (
      typeof f.name !== "string" ||
      typeof f.url !== "string" ||
      new URL(f.url).protocol !== "https:"
    )
      throw Error("订阅地址无效");
  for (const w of d.works)
    for (const l of w.links)
      if (
        !works.has(l.to) ||
        l.to === w.id ||
        typeof l.kind !== "string" ||
        !l.kind.trim() ||
        !d.relations.includes(l.kind)
      )
        throw Error("关联文献不存在");
}
function library(folder, demo = false, existingFile = "") {
  fs.mkdirSync(folder, { recursive: true });
  const filename =
    existingFile ||
    path.join(folder, demo ? "Example-v5.sqlite3" : "Bibliotheca-v5.sqlite3");
  const backups = path.join(folder, "Backups");
  fs.mkdirSync(backups, { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF;
 CREATE TABLE IF NOT EXISTS topics(name TEXT PRIMARY KEY,pos INTEGER NOT NULL,title TEXT NOT NULL,description TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS works(id TEXT PRIMARY KEY,pos INTEGER NOT NULL,topic TEXT NOT NULL,type TEXT NOT NULL,note TEXT NOT NULL,star INTEGER NOT NULL,sample INTEGER NOT NULL,tags TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS editions(id TEXT PRIMARY KEY,work TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,pos INTEGER NOT NULL,title TEXT NOT NULL,author TEXT NOT NULL,edition TEXT NOT NULL,year TEXT NOT NULL,publisher TEXT NOT NULL,credit TEXT NOT NULL,language TEXT NOT NULL,source TEXT NOT NULL,series TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS versions ON editions(work,pos);
 CREATE INDEX IF NOT EXISTS titles ON editions(title);
 CREATE TABLE IF NOT EXISTS people(id TEXT PRIMARY KEY,nationality TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS bylines(edition TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,person TEXT NOT NULL REFERENCES people(id),name TEXT NOT NULL,nationality TEXT NOT NULL,pos INTEGER NOT NULL,role TEXT NOT NULL, PRIMARY KEY(edition,pos));
 CREATE TABLE IF NOT EXISTS volumes(id TEXT PRIMARY KEY,edition TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,pos INTEGER NOT NULL,no TEXT NOT NULL,title TEXT NOT NULL,year TEXT NOT NULL,publisher TEXT NOT NULL,credit TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS volumes_by_edition ON volumes(edition,pos);
 CREATE TABLE IF NOT EXISTS relations(work TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,target TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,kind TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS subscriptions(name TEXT NOT NULL,url TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS preferences(name TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS files(path TEXT PRIMARY KEY,edition_id TEXT NOT NULL);
 PRAGMA user_version=5;`);
  // Remove obsolete credential entries without reading any stored value.
  db.exec("DELETE FROM preferences WHERE name='mcpCredential'");
  const recent = db.prepare("SELECT value FROM preferences WHERE name=?");
  const store = db.prepare(
    "INSERT OR REPLACE INTO preferences(name,value) VALUES(?,?)",
  );
  function get(name, initial = null) {
    const r = recent.get(name);
    return r ? JSON.parse(r.value) : initial;
  }
  function set(name, value) {
    store.run(name, JSON.stringify(value));
  }
  const all = (sql) => db.prepare(sql).all();
  function read() {
    const topics = all("SELECT * FROM topics ORDER BY pos");
    if (!topics.length && !get("initialized", false)) return null;
    const works = all(
      "SELECT id,type,topic,note,star,sample,tags FROM works ORDER BY pos",
    ).map((w) => ({
      ...w,
      star: !!w.star,
      sample: !!w.sample,
      tags: JSON.parse(w.tags),
      editions: [],

      links: [],
    }));
    const index = new Map(works.map((w) => [w.id, w]));
    const eds = new Map();
    for (const { work, pos, ...e } of all(
      "SELECT * FROM editions ORDER BY work,pos",
    )) {
      const edition = {
        ...e,
        language: lang(e.language),
        people: [],
        volumes: [],
      };
      index.get(work).editions.push(edition);
      eds.set(e.id, edition);
    }
    const detached = new Set(get("detachedBylines", []));
    for (const { edition, person, name, nationality, role, pos } of all(
      "SELECT * FROM bylines ORDER BY edition,pos",
    ))
      eds.get(edition).people.push({
        id: person,
        name,
        nation: nationality,
        role,
        ...(detached.has(JSON.stringify([edition, pos, person]))
          ? { detached: true }
          : {}),
      });
    for (const { edition, pos, ...v } of all(
      "SELECT * FROM volumes ORDER BY edition,pos",
    ))
      eds.get(edition).volumes.push({ ...v });
    for (const { work, target, kind } of all(
      "SELECT * FROM relations ORDER BY rowid",
    ))
      index.get(work).links.push({
        to: target,
        kind: require("./model.cjs").relationLabel(kind),
      });
    const catalog = Object.fromEntries(
      topics.map((t) => [t.name, { name: t.title, note: t.description }]),
    );
    return {
      topics: codes(catalog),
      ...require("./model.cjs").catalogOptions(
        works,
        get("terms"),
        get("countries", []),
      ),
      relations: require("./model.cjs").uniq([
        ...(get("relationDefaults", false)
          ? []
          : require("./model.cjs").defaultRelations),
        ...get("kinds", []).map(require("./model.cjs").relationLabel),
      ]),
      aliases: get("aliases", {}),
      catalog,
      works,
      feeds: all("SELECT * FROM subscriptions ORDER BY rowid").map((f) => ({
        ...f,
      })),
    };
  }
  const insert = (table, count) =>
    db.prepare(
      "INSERT INTO " +
        table +
        " VALUES(" +
        Array(count).fill("?").join(",") +
        ")",
    );
  const topic = insert("topics", 4),
    work = insert("works", 8),
    ed = insert("editions", 12),
    by = insert("bylines", 6),
    book = insert("volumes", 8),
    person = db.prepare("INSERT OR IGNORE INTO people VALUES(?,?)"),
    relation = insert("relations", 3),
    feed = insert("subscriptions", 2);
  let previous = read(),
    checked = "",
    attempted = false;
  const dayKey = (date) =>
    [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
  const dayNumber = (day) => Date.parse(day + "T00:00:00Z") / 86400000;
  function schedule(next, now = new Date()) {
    if (next === undefined)
      return get("backupSchedule", { interval: 1, retention: 7 });
    if (
      !Number.isInteger(next.interval) ||
      next.interval < 1 ||
      next.interval > 10 ||
      ![7, 14, 21, "month"].includes(next.retention)
    )
      throw Error("备份设置无效");
    set("backupSchedule", {
      interval: next.interval,
      retention: next.retention,
    });
    maintain(now, true);
    return schedule();
  }
  function exportData(contents = read()) {
    if (!contents) throw Error("文献库尚未初始化");
    const data = portableBackup(contents, get("rssRules"));
    validateData(data);
    return data;
  }
  function snapshot(reason, now, contents) {
    if (!contents || (demo && reason !== "mcp")) return;
    const base =
      reason +
      "-" +
      (reason === "daily"
        ? dayKey(now)
        : now.toISOString().replace(/[:.]/g, "-"));
    let file = path.join(backups, base + ".json");
    for (let suffix = 1; fs.existsSync(file); suffix++)
      file = path.join(backups, base + "-" + suffix + ".json");
    const tmp = file + "." + require("node:crypto").randomUUID() + ".tmp";
    try {
      const json = JSON.stringify(exportData(contents));
      fs.writeFileSync(tmp, json, {
        flag: "wx",
        flush: true,
      });
      fs.renameSync(tmp, file);
      if (reason === "mcp" && fs.readFileSync(file, "utf8") !== json)
        throw Error("备份校验失败");
      return path.basename(file);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
  function maintain(now = new Date(), force = false) {
    if (demo) return;
    const today = dayKey(now),
      day = dayNumber(today);
    const hasData =
      !!previous && (hasBackupContent(previous) || !!get("rssRules"));
    if (!force && checked === today && (attempted || !hasData)) return;
    const { interval, retention } = schedule();
    let last = get("lastAutoDay", ""),
      expired = [];
    const manual = new Set(get("manualExports", []));
    for (const entry of fs.readdirSync(backups, { withFileTypes: true })) {
      if (!entry.isFile() || manual.has(entry.name)) continue;
      const hit = entry.name.match(
        /^(daily|before-change)-(\d{4}-\d{2}-\d{2})(T\d{2}-\d{2}-\d{2}-\d{3}Z)?(?:-\d+)?\.json$/,
      );
      if (!hit || (hit[1] === "before-change") !== !!hit[3]) continue;
      const stamp = dayNumber(hit[2]);
      if (!Number.isFinite(stamp)) continue;
      if (hit[1] === "daily" && hit[2] > last && hit[2] <= today) last = hit[2];
      let end;
      if (retention === "month") {
        const date = new Date(stamp * 86400000),
          y = date.getUTCFullYear(),
          m = date.getUTCMonth() + 1;
        const finalDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
        end = Date.UTC(y, m, Math.min(date.getUTCDate(), finalDay)) / 86400000;
      } else end = stamp + retention;
      if (day >= end) expired.push(entry.name);
    }
    if (
      hasData &&
      (!last || last > today || day - dayNumber(last) >= interval)
    ) {
      snapshot("daily", now, previous);
      last = today;
    }
    if (last && last !== get("lastAutoDay", "")) set("lastAutoDay", last);
    for (const file of expired) {
      // Keep unrelated and manually exported files in the same folder intact.
      const target = path.join(backups, file);
      let data;
      try {
        data = JSON.parse(fs.readFileSync(target, "utf8"));
      } catch {
        continue;
      }
      if (
        data?.catalog &&
        Array.isArray(data.works) &&
        Array.isArray(data.topics) &&
        Array.isArray(data.feeds)
      )
        fs.unlinkSync(target);
    }
    checked = today;
    attempted = hasData;
  }
  function runBackups() {
    try {
      maintain();
    } catch (err) {
      console.error("自动备份失败", err.message);
    }
  }
  function protectExport(file) {
    if (
      path.resolve(path.dirname(file)).toLowerCase() ===
      path.resolve(backups).toLowerCase()
    ) {
      set("manualExports", [
        ...new Set([...get("manualExports", []), path.basename(file)]),
      ]);
    }
  }
  function writePreferences(d) {
    set("countries", d.countries);
    set("kinds", d.relations);
    set("relationDefaults", true);
    set("terms", d.terms);
    set("aliases", d.aliases);
    set(
      "detachedBylines",
      d.works.flatMap((w) =>
        w.editions.flatMap((e) =>
          e.people.flatMap((p, i) =>
            p.detached ? [JSON.stringify([e.id, i, p.id])] : [],
          ),
        ),
      ),
    );
  }
  function writeEditions(w) {
    w.editions.forEach((e, j) =>
      ed.run(
        e.id,
        w.id,
        j,
        e.title,
        e.author,
        e.edition,
        e.year,
        e.publisher,
        e.credit,
        e.language,
        e.source,
        e.series,
      ),
    );
    w.editions.forEach((e) => {
      e.people.forEach((p, i) => {
        person.run(p.id, p.nation);
        by.run(e.id, p.id, p.name, p.nation, i, p.role);
      });
      e.volumes.forEach((v, i) =>
        book.run(v.id, e.id, i, v.no, v.title, v.year, v.publisher, v.credit),
      );
    });
  }
  // Keep each MCP request inside one SQLite transaction. This also protects local
  // file associations, which deliberately do not appear in a portable backup.
  function saveMcp(before, plan) {
    const { isDeepStrictEqual: equal } = require("node:util");
    const { next, add, remove, report } = plan;
    if (!report.entries.length || report.entries.length > 20)
      return { message: "单次最多 20 部文献，未写入。" };
    let backup = "",
      started = false,
      priorLinks,
      history;
    try {
      validateData(next);
      db.exec("BEGIN IMMEDIATE");
      started = true;
      if (!equal(read(), before)) {
        db.exec("ROLLBACK");
        return { message: "文献库已变化，请重新核对。未写入。" };
      }
      priorLinks = links();
      history = get("recent", []);
      backup = snapshot("mcp", new Date(), before);
      if (!backup) throw Error();
      const update = db.prepare(
        "UPDATE works SET topic=?,type=?,note=?,star=?,tags=? WHERE id=?",
      );
      const drop = db.prepare("DELETE FROM works WHERE id=?");
      const unbind = db.prepare("DELETE FROM files WHERE edition_id=?");
      const byId = new Map(
        (remove ? before : next).works.map((w) => [w.id, w]),
      );
      for (const { id } of report.entries) {
        const w = byId.get(id);
        if (remove) {
          for (const e of w.editions) {
            unbind.run(e.id);
            for (const v of e.volumes) unbind.run(v.id);
          }
          if (drop.run(id).changes !== 1) throw Error();
          continue;
        }
        if (add) {
          const pos = db
            .prepare("SELECT COALESCE(MIN(pos),1)-1 AS pos FROM works")
            .get().pos;
          work.run(
            id,
            pos,
            w.topic,
            w.type,
            w.note,
            +w.star,
            +w.sample,
            JSON.stringify(w.tags),
          );
        } else {
          if (
            update.run(
              w.topic,
              w.type,
              w.note,
              +w.star,
              JSON.stringify(w.tags),
              id,
            ).changes !== 1
          )
            throw Error();
          db.prepare("DELETE FROM editions WHERE work=?").run(id);
          db.prepare("DELETE FROM relations WHERE work=?").run(id);
        }
        writeEditions(w);
        for (const l of w.links) relation.run(w.id, l.to, l.kind);
      }
      if (remove) {
        const removed = new Set(report.entries.map((x) => x.id));
        set(
          "recent",
          history.filter((id) => !removed.has(id)),
        );
      }
      db.exec(
        "DELETE FROM people WHERE id NOT IN (SELECT person FROM bylines)",
      );
      writePreferences(next);
      const data = read();
      if (!equal(data.works, next.works) || !equal(data.aliases, next.aliases))
        throw Error("写入核对失败");
      const copy = structuredClone(data);
      db.exec("COMMIT");
      previous = copy;
      runBackups();
      return {
        data,
        backup,
        message: "已" + report.action + " " + report.count + " 部文献。",
      };
    } catch {
      if (started)
        try {
          db.exec("ROLLBACK");
        } catch {}
      if (!backup) return { message: "未能完成写入前的检查或备份。未写入。" };
      let ok = false;
      try {
        ok =
          !db.isTransaction &&
          equal(read(), before) &&
          equal(links(), priorLinks) &&
          equal(get("recent", []), history) &&
          fs.readFileSync(path.join(backups, backup), "utf8") ===
            JSON.stringify(exportData(before));
      } catch {}
      return {
        backup,
        message: ok
          ? "写入失败，已回退到备份版本并核对。本次没有保留任何更改。"
          : "写入失败，无法确认回退结果，请检查文献库和备份。",
      };
    }
  }
  function save(d, restore = false, oldLinks = null) {
    validateData(d);
    if (
      previous &&
      (restore ||
        previous.works.length > d.works.length ||
        previous.topics.length > d.topics.length ||
        previous.works.some(optionRemoval(previous, d).affected) ||
        previous.works.reduce((n, w) => n + w.editions.length, 0) >
          d.works.reduce((n, w) => n + w.editions.length, 0))
    )
      snapshot("before-change", new Date(), previous);

    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(
        "DELETE FROM relations; DELETE FROM editions; DELETE FROM people; DELETE FROM works; DELETE FROM topics; DELETE FROM subscriptions;",
      );
      if (demo && oldLinks?.reset) db.exec("DELETE FROM preferences");
      if (restore) set("rssRules", backupRules(d.rssRules).rssRules ?? null);
      set("initialized", true);
      writePreferences(d);
      db.exec(
        "CREATE TEMP TABLE IF NOT EXISTS retained(id TEXT PRIMARY KEY);DELETE FROM retained",
      );
      const retain = db.prepare("INSERT INTO retained VALUES(?)");
      for (const w of d.works)
        for (const e of w.editions) {
          retain.run(e.id);
          for (const v of e.volumes) retain.run(v.id);
        }
      db.exec(
        "DELETE FROM files WHERE edition_id NOT IN (SELECT id FROM retained)",
      );
      d.topics.forEach((name, i) =>
        topic.run(name, i, d.catalog[name].name, d.catalog[name].note),
      );
      d.works.forEach((w, i) => {
        work.run(
          w.id,
          i,
          w.topic,
          w.type,
          w.note,
          +!!w.star,
          +!!w.sample,
          JSON.stringify(w.tags),
        );
        writeEditions(w);
      });
      d.works.forEach((w) =>
        w.links.forEach((l) => relation.run(w.id, l.to, l.kind)),
      );
      d.feeds.forEach((f) => feed.run(f.name, f.url));
      if (oldLinks) {
        db.exec("DELETE FROM files");
        for (const [k, v] of oldLinks.files) link(k, v);
        set("folder", oldLinks.folder || "");
      }
      db.exec("COMMIT");
      previous = structuredClone(d);
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    runBackups();
  }
  function link(file, id) {
    if (!id) db.prepare("DELETE FROM files WHERE path=?").run(file);
    else db.prepare("INSERT OR REPLACE INTO files VALUES(?,?)").run(file, id);
  }
  function batchMatch(pairs) {
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const [name, id] of pairs) link(name, id);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  function reset(d) {
    if (!demo) throw Error("仅可重置示例文献库。");
    save(d, true, { files: [], folder: "", reset: true });
  }
  function links() {
    return new Map(
      all("SELECT * FROM files").map((f) => [f.path, f.edition_id]),
    );
  }
  const prior = (
    demo
      ? ["Example-v4.sqlite3", "Example-v3.sqlite3"]
      : [
          "Bibliotheca-v4.sqlite3",
          "Bibliotheca-v3.sqlite3",
          "Bibliotheca-v2.sqlite3",
          "Bibliotheca.sqlite3",
        ]
  )
    .map((f) => path.join(folder, f))
    .find((f) => fs.existsSync(f));
  if (!previous && prior && !existingFile) {
    const old = new DatabaseSync(prior, { readOnly: true });
    try {
      const query = (t) => old.prepare(t).all();
      const topics = query("SELECT name FROM topics ORDER BY pos").map(
        (t) => t.name,
      );
      if (topics.length) {
        const works = query("SELECT * FROM works ORDER BY pos").map(
          ({ pos, ...w }) => ({
            ...w,
            tags: w.tags ? JSON.parse(w.tags) : [],
            star: !!w.star,
            sample: !!w.sample,
            editions: [],
            links: [],
          }),
        );
        const index = new Map(works.map((w) => [w.id, w]));
        for (const { work, pos, ...e } of query(
          "SELECT * FROM editions ORDER BY work,pos",
        ))
          index.get(work).editions.push(e);
        for (const { work, target, kind } of query(
          "SELECT * FROM relations ORDER BY rowid",
        ))
          index.get(work).links.push({
            to: target,
            kind: require("./model.cjs").relationLabel(kind),
          });
        const upgraded = !!query(
          "SELECT name FROM sqlite_master WHERE type='table' AND name='bylines'",
        ).length;
        let catalog;
        if (upgraded) {
          catalog = Object.fromEntries(
            query("SELECT * FROM topics ORDER BY pos").map((t) => [
              t.name,
              { name: t.title, note: t.description },
            ]),
          );
          const eds = new Map(
            works.flatMap((w) => w.editions.map((e) => [e.id, e])),
          );
          for (const r of query("SELECT * FROM bylines ORDER BY pos"))
            (eds.get(r.edition).people ??= []).push({
              id: r.person,
              name: r.name,
              nation: r.nationality,
            });
          for (const { edition, pos, ...v } of query(
            "SELECT * FROM volumes ORDER BY pos",
          ))
            (eds.get(edition).volumes ??= []).push(v);
        }
        const prefs = Object.fromEntries(
          query("SELECT * FROM preferences")
            .filter((r) =>
              ["countries", "aliases", "kinds", "terms"].includes(r.name),
            )
            .map((r) => [r.name, JSON.parse(r.value)]),
        );
        const d = migrate({
          countries: prefs.countries,
          terms: prefs.terms,
          aliases: prefs.aliases,
          relations: prefs.kinds,
          catalog,
          topics,
          works,
          feeds: query("SELECT * FROM subscriptions"),
        });
        for (const f of query("SELECT * FROM files"))
          link(f.path, f.edition_id);
        for (const r of query("SELECT * FROM preferences"))
          if (["folder", "recent", "recognition", "ocrJobs"].includes(r.name))
            store.run(r.name, r.value);
        const { uniq, defaultRelations } = require("./model.cjs");
        d.relations = uniq([...defaultRelations, ...d.relations]);
        set("upgraded", true);
        save(d);
      }
    } finally {
      old.close();
    }
  }
  // Legacy patterns filtered extracted books, so they cannot be applied to raw RSS titles.
  db.exec("DELETE FROM preferences WHERE name IN ('rssPattern','rssSplit')");
  runBackups();
  return {
    schedule,
    maintain,
    runBackups,
    protectExport,
    exportData,
    read,
    save,
    saveMcp,
    get,
    set,
    link,
    links,
    batchMatch,
    reset,
    filename,
    backups,
    close: () => db.close(),
  };
}
module.exports = { library, validateData };
