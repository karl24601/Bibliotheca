"use strict";
const fs = require("node:fs"),
  path = require("node:path");
const { randomUUID } = require("node:crypto");
const { validateData } = require("./database.cjs");
const { portableBackup, hasBackupContent, migrate } = require("./model.cjs");
const {
  remote,
  transport,
  limit,
  davConfig,
} = require("./cloud-providers.cjs");
const day = (ms) => {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
};

function cloudBackups(options) {
  const { folder, storage } = options;
  const file = path.join(folder, "CloudBackups.json");
  let pending, controller;
  const retryAfter = new Map(),
    listed = new Map();
  function load() {
    return fs.existsSync(file)
      ? new Map(JSON.parse(fs.readFileSync(file, "utf8")))
      : new Map();
  }
  function connection(key) {
    const saved = load().get(key);
    return saved?.provider === "webdav" ? saved : undefined;
  }
  function status(key) {
    const state = connection(key);
    return {
      provider: state?.provider || "",
      last: state?.last || 0,
      filename: state?.filename || "",
      automatic: !!state?.automatic,
      error: state?.error || "",
    };
  }
  function save(key, value) {
    const all = load();
    if (value) all.set(key, value);
    else if (!all.delete(key)) return;
    const tmp = file + "." + randomUUID() + ".tmp";
    try {
      fs.writeFileSync(tmp, JSON.stringify([...all]), {
        flush: true,
        flag: "wx",
        mode: 0o600,
      });
      fs.renameSync(tmp, file);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
  function forget(key) {
    save(key, null);
    retryAfter.delete(key);
    listed.delete(key);
  }
  async function ready() {
    if (
      !(await storage.isAsyncEncryptionAvailable()) ||
      (process.platform === "linux" &&
        storage.getSelectedStorageBackend?.() === "basic_text")
    )
      throw Error("本机加密服务不可用。");
  }
  async function seal(config) {
    await ready();
    return (await storage.encryptStringAsync(JSON.stringify(config))).toString(
      "base64",
    );
  }
  async function unlock(state) {
    await ready();
    try {
      const { result } = await storage.decryptStringAsync(
        Buffer.from(state.cipher, "base64"),
      );
      const config = JSON.parse(result);
      if (!config || config.provider !== state.provider) throw Error();
      return config;
    } catch {
      throw Error("当前系统账户无法读取授权，请重新连接。");
    }
  }
  async function task(row, db, p, now, signal) {
    const key = row.id,
      { op } = p;
    const io = transport({ ...options, signal });
    if (op === "connect") {
      await ready();
      if (p.provider !== "webdav") throw Error("请选择 WebDAV。");
      const config = davConfig(p);
      await remote(config, io).setup();
      const cipher = await seal(config);
      signal.throwIfAborted();
      save(key, { provider: config.provider, cipher, automatic: false });
      listed.delete(key);
      retryAfter.delete(key);
      return status(key);
    }
    if (op === "disconnect") {
      forget(key);
      return status(key);
    }
    const state = connection(key);
    if (!state) throw Error("请先连接网络备份服务。");
    if (op === "automatic") {
      save(key, { ...state, automatic: p.enabled === true });
      retryAfter.delete(key);
      return status(key);
    }
    let body;
    if (op === "write") {
      const data = db.exportData();
      if (p.scheduled && !hasBackupContent(data)) return status(key);
      body = Buffer.from(JSON.stringify(data));
      if (body.length > limit)
        throw Error("网络备份超过 100 MB，请使用本地备份。");
    } else if (op === "read") {
      if (!listed.get(key)?.has(p.id)) throw Error("请重新选择备份。");
    } else if (op !== "list") throw Error("操作无效。");
    const config = await unlock(state);
    const storageClient = remote(config, io);
    if (op === "list") {
      const files = await storageClient.list();
      files.sort((a, b) => b.name.localeCompare(a.name));
      listed.set(key, new Set(files.map((v) => v.id)));
      return { ...status(key), files };
    }
    if (op === "read") {
      const bytes = await storageClient.read(p.id);
      let data;
      try {
        const raw = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(bytes),
        );
        validateData(raw);
        data = portableBackup(migrate(raw));
        validateData(data);
      } catch {
        throw Error("备份文件校验未通过。");
      }
      return { ...status(key), data };
    }
    const stem = Array.from(row.name.replace(/[<>:"/\\|?*#%\x00-\x1f]/g, "_"))
      .slice(0, 44)
      .join("");
    const filename =
      "Bibliotheca-" +
      new Date(now).toISOString().replace(/[:.]/g, "-") +
      "-" +
      stem +
      "-" +
      randomUUID().slice(0, 8) +
      ".json";
    const remoteId = await storageClient.upload(filename, body);
    const check = await storageClient.read(remoteId);
    signal.throwIfAborted();
    if (!check.equals(body)) throw Error("网络备份回读校验失败。");
    save(key, { ...state, filename, last: now, error: "" });
    retryAfter.delete(key);
    listed.delete(key);
    return status(key);
  }
  async function run(row, db, p, now = Date.now()) {
    const key = row.id;
    if (p.op === "cancel") {
      controller?.abort();
      return status(key);
    }
    if (p.op === "status") return status(key);
    if (p.scheduled) {
      const state = status(key);
      if (
        pending ||
        !state.automatic ||
        now < (retryAfter.get(key) || 0) ||
        (state.last && day(now) - day(state.last) < db.schedule().interval)
      )
        return state;
    }
    if (pending) throw Error("网络备份正在进行，请稍候。");
    controller = new AbortController();
    pending = task(row, db, p, now, controller.signal);
    try {
      return await pending;
    } catch (e) {
      if (controller.signal.aborted) throw Error("已取消。");
      if (p.op === "write") {
        const state = connection(key);
        retryAfter.set(key, now + 300000);
        if (state) save(key, { ...state, error: e.message });
      }
      throw e;
    } finally {
      pending = null;
      controller = null;
    }
  }
  return {
    run,
    forget,
    status,
    cancel: () => controller?.abort(),
    flush: () => pending?.catch(() => {}),
    get busy() {
      return !!pending;
    },
  };
}
module.exports = { cloudBackups };
