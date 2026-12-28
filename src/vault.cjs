const { randomUUID } = require("node:crypto");
function vault(storage, db) {
  const get = () => db.get("recognition", []);
  const meta = () =>
    get().map(({ id, name, expiry = "" }) => ({ id, name, expiry }));
  function today() {
    const d = new Date();
    return new Date(+d - d.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10);
  }
  async function ready() {
    if (
      !(await storage.isAsyncEncryptionAvailable()) ||
      (process.platform === "linux" &&
        storage.getSelectedStorageBackend?.() === "basic_text")
    )
      throw Error("本机加密服务不可用，无法保存或读取密钥。");
  }
  async function settings(p) {
    if (p.op === "list") return meta();
    if (p.op === "edit") return readKey(p.id, true);
    if (p.op === "remove") {
      db.set(
        "recognition",
        get().filter((x) => x.id !== p.id),
      );
      return meta();
    }
    const removed = new Set(
      p.op === "apply" && Array.isArray(p.removed) ? p.removed : [],
    );
    const retained = () => get().filter((k) => !removed.has(k.id));
    if (p.op === "apply" && !p.editing) {
      db.set("recognition", retained());
      return meta();
    }
    const expiry = (p.expiry || "").trim(),
      token = (p.token || "").trim();
    if (
      expiry &&
      (!/^\d{4}-\d\d-\d\d$/.test(expiry) ||
        !Number.isFinite(Date.parse(expiry)) ||
        new Date(expiry).toISOString().slice(0, 10) !== expiry ||
        expiry < today())
    )
      throw Error("请填写有效的到期日期或留空。");
    const old = retained().find((x) => x.id === p.id);
    if (p.id && !old) throw Error("该密钥已移除。");
    if (!token && !old) throw Error("请填写密钥。");
    if (token && (/[\r\n]/.test(token) || token.length > 8192))
      throw Error("请核对密钥内容。");
    await ready();
    const cipher = token
      ? (await storage.encryptStringAsync(token)).toString("base64")
      : old.cipher;
    const names = new Set(
      retained()
        .filter((k) => k.id !== p.id)
        .map((k) => k.name),
    );
    let name = (p.name || "").trim();
    if (!name) {
      const date = today().replaceAll("-", "/");
      name = date;
      for (let i = 2; names.has(name); i++) name = date + "（" + i + "）";
    } else if (names.has(name)) throw Error("已有同名密钥。");
    const record = { id: old?.id || randomUUID(), name, expiry, cipher };
    db.set("recognition", [record, ...retained().filter((x) => x.id !== p.id)]);
    return meta();
  }
  async function readKey(id, editing = false) {
    const record = get().find((x) => x.id === id);
    if (!record || (!editing && record.expiry && record.expiry < today()))
      throw Error("未找到有效密钥，请在 OCR 设置中更新。");
    await ready();
    try {
      const data = await storage.decryptStringAsync(
        Buffer.from(record.cipher, "base64"),
      );
      if (!data.result) throw Error();
      if (!editing && data.shouldReEncrypt)
        await settings({ ...record, token: data.result });
      return data.result;
    } catch {
      throw Error("当前系统账户无法打开此密钥，请重新填写。");
    }
  }
  async function remember(value) {
    const token = value.trim();
    for (const key of meta()) {
      if (key.expiry && key.expiry < today()) continue;
      try {
        if ((await readKey(key.id)) === token) return key.id;
      } catch {
        // A key copied from another account must not block a new entry.
      }
    }
    const [saved] = await settings({ token });
    return saved.id;
  }
  return { settings, secret: (id) => readKey(id), remember };
}
module.exports = { vault };

// The key belongs to this portable installation, not to an individual library.
// Ordinary status checks never reveal the key. Only an explicit reveal reads it into the UI.
function zoteroVault(storage, folder) {
  const fs = require("node:fs/promises"),
    path = require("node:path");
  const filename = path.join(folder, "Zotero.key");
  let tail = Promise.resolve();
  async function read() {
    await tail;
    let raw;
    try {
      raw = await fs.readFile(filename);
    } catch (e) {
      if (e.code === "ENOENT") return "";
      throw Error("无法读取 Zotero 密钥。");
    }
    try {
      const data = await storage.decryptStringAsync(raw);
      if (data?.result) return data.result;
    } catch {}
    throw Error("无法解密 Zotero 密钥，请重新填写。");
  }
  function change(input) {
    if (input === undefined)
      return tail.then(async () => {
        try {
          await fs.access(filename);
          return true;
        } catch (e) {
          if (e.code === "ENOENT") return false;
          throw Error("无法读取 Zotero 密钥。");
        }
      });
    const task = tail.then(async () => {
      if (
        typeof input !== "string" ||
        input.length > 128 ||
        /[\r\n]/.test(input)
      )
        throw Error("请核对 Zotero 密钥。");
      const v = input.trim();
      if (!v) {
        try {
          await fs.rm(filename, { force: true });
          return false;
        } catch {
          throw Error("无法删除 Zotero 密钥。");
        }
      }
      const tmp = filename + "." + randomUUID() + ".tmp";
      try {
        if (
          !(await storage.isAsyncEncryptionAvailable()) ||
          (process.platform === "linux" &&
            storage.getSelectedStorageBackend?.() === "basic_text")
        )
          throw Error();
        const encrypted = await storage.encryptStringAsync(v);
        await fs.writeFile(tmp, encrypted, {
          flag: "wx",
          mode: 0o600,
          flush: true,
        });
        await fs.rename(tmp, filename);
        return true;
      } catch {
        await fs.rm(tmp, { force: true }).catch(() => {});
        throw Error("无法加密保存 Zotero 密钥。");
      }
    });
    tail = task.catch(() => {});
    return task;
  }
  return { change, read, flush: () => tail };
}
module.exports.zoteroVault = zoteroVault;

function aiVault(storage, db) {
  let tail = Promise.resolve();
  const load = () =>
    db.get("aiProfiles", { items: [], active: "", draft: null });
  async function form(row) {
    if (!row) return { id: "", model: "", target: "", token: "" };
    const { id, model, target, cipher, name } = row;
    const base = { id, model, target, ...(name ? { name } : {}) };
    if (!cipher) return { ...base, token: "" };
    try {
      const data = await storage.decryptStringAsync(
        Buffer.from(cipher, "base64"),
      );
      if (data.result) return { ...base, token: data.result };
    } catch {}
    return { ...base, token: "", locked: true };
  }
  async function processRequest(p) {
    const state = load();
    const find = (id) => state.items.find((x) => x.id === id);
    if (p.op === "edit") {
      const row = find(p.id);
      if (!row) throw Error("该 API 已删除。");
      return form(row);
    }
    if (p.op === "save" || p.op === "draft") {
      const draft = p.op === "draft";
      const { id, target, model, token, locked, name = "" } = p.form;
      if (
        locked ||
        typeof name !== "string" ||
        name.length > 80 ||
        /[\r\n]/.test(name) ||
        typeof target !== "string" ||
        typeof model !== "string" ||
        typeof token !== "string" ||
        target.length > 4096 ||
        model.length > 512 ||
        token.length > 8192 ||
        /[\r\n]/.test(token)
      )
        throw Error("请核对 API 配置。");
      if (!draft) {
        let u;
        try {
          u = new URL(target);
        } catch {}
        if (
          !u ||
          u.protocol !== "https:" ||
          u.username ||
          u.password ||
          u.hash ||
          !model.trim() ||
          !token.trim()
        )
          throw Error("请填写 HTTPS 接口地址、模型名称和 API 密钥。");
        if (id && !find(id)) throw Error("该 API 已删除。");
      }
      let cipher = "";
      if (token.trim()) {
        if (
          !(await storage.isAsyncEncryptionAvailable()) ||
          (process.platform === "linux" &&
            storage.getSelectedStorageBackend?.() === "basic_text")
        )
          throw Error("系统加密服务不可用，未保存 API 密钥。");
        cipher = (await storage.encryptStringAsync(token.trim())).toString(
          "base64",
        );
      }
      const row = {
        id: draft ? "" : id || randomUUID(),
        ...(!draft && name.trim() ? { name: name.trim() } : {}),
        target: target.trim(),
        model: model.trim(),
        cipher,
      };
      if (draft) {
        state.draft = row;
        state.active = "";
      } else if (id) {
        if (p.activate) state.active = id;
        state.items = state.items.map((x) => (x.id === id ? row : x));
      } else {
        state.items.unshift(row);
        state.active = row.id;
        if (
          state.draft?.target === row.target &&
          state.draft?.model === row.model
        ) {
          const original = await form(state.draft);
          if (!original.locked && original.token === token.trim())
            state.draft = null;
        }
      }
    } else if (p.op === "delete") {
      state.items = state.items.filter((x) => x.id !== p.id);
      if (state.active === p.id) state.active = state.items[0]?.id || "";
    } else if (p.op === "select") {
      if (p.id && !find(p.id)) throw Error("该 API 已删除。");
      state.active = p.id;
      if (p.id === "") state.draft = null;
    } else if (p.op !== "list") throw Error("未知操作");
    if (p.op !== "list") db.set("aiProfiles", state);
    if (p.op === "draft") return;
    return {
      items: state.items.map(({ id, model, target, name }) => ({
        ...(name ? { name } : {}),
        id,
        model,
        target,
      })),
      current: await form(find(state.active) || state.draft),
    };
  }
  return {
    request(p) {
      const task = tail.then(() => processRequest(p));
      tail = task.catch(() => {});
      return task;
    },
    flush: () => tail,
  };
}
module.exports.aiVault = aiVault;
