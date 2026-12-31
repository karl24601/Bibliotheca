"use strict";
const {
  app,
  clipboard,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  shell,
  safeStorage,
  session,
} = require("electron");
const { catalogue } = require("./files.cjs");
const mineru = require("./mineru.cjs");
const net = require("./online.cjs");
const fs = require("node:fs"),
  fsp = require("node:fs/promises"),
  path = require("node:path");
const { pathToFileURL } = require("node:url");
app.setName("Bibliotheca");
if (process.platform === "win32") app.setAppUserModelId("Bibliotheca.Desktop");
const mac = process.platform === "darwin";
const folder = mac
  ? path.join(app.getPath("appData"), "Bibliotheca", "Data")
  : path.join(path.dirname(process.execPath), "Data");
const minerSettings = mineru.settings(folder);
let ocrRequests = 0,
  localParse = false;
const zoteroVault = require("./vault.cjs").zoteroVault(safeStorage, folder);
const cloud = require("./backup.cjs").cloudBackups({
  folder,
  storage: safeStorage,
  send: (url, options) => session.defaultSession.fetch(url, options),
});
const runtime = path.join(folder, "Runtime");
try {
  fs.mkdirSync(runtime, { recursive: true });
  fs.accessSync(runtime, fs.constants.W_OK);
  app.setPath("userData", runtime);
  app.setPath("sessionData", runtime);
  app.setPath("crashDumps", runtime);
  app.setAppLogsPath(path.join(runtime, "Logs"));
} catch (error) {
  dialog.showErrorBox(
    "无法写入书库",
    (mac
      ? folder + "\n请检查目录写入权限。\n"
      : "请完整解压到有写入权限的目录后运行。\n") + error.message,
  );
  app.exit(1);
}
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("disable-component-update");
app.commandLine.appendSwitch("disable-sync");
const index = path.join(__dirname, "index.html");
const valid = pathToFileURL(index).href;
let analysis;
let historyStore,
  aiVault,
  windowMain,
  deletingLibrary = false,
  backupTimer,
  db,
  files,
  demo = false,
  libraryIndex,
  activeLibrary,
  storageFolder = folder;
const mcp = require("./mcp.cjs").createMCP({
  notify: (id) => windowMain.webContents.send("mcpWrite", id),
  copy: (text) => clipboard.writeText(text),
});
function bindLibrary() {
  mcp.stop();
  require("./model.cjs").setEditionFormats(db.get("editionFormats", {}));
  historyStore = require("./results.cjs").results({
    db,
    folder: storageFolder,
    demo,
    shell,
    service: net.service,
    secret: require("./vault.cjs").vault(safeStorage, db).secret,
  });
  files = catalogue(db, historyStore.syncSources);
  aiVault = require("./vault.cjs").aiVault(safeStorage, db);
}
function selectLibrary(row) {
  if (ocrRequests || files?.busy || cloud.busy)
    throw Error("请等待文件任务结束");
  if (activeLibrary?.id === row.id) return false;
  const next = libraryIndex.open(row);
  try {
    require("./model.cjs").setEditionFormats(next.db.get("editionFormats", {}));
  } catch (e) {
    if (next.db !== libraryIndex.personal) next.db.close();
    throw e;
  }
  analysis?.abort();
  historyStore?.close();
  if (db !== libraryIndex?.personal) db?.close();
  db = next.db;
  storageFolder = next.storage;
  activeLibrary = row;
  demo = row.id === "example";
  bindLibrary();
  checkExternal();
  return true;
}
function openDefault() {
  const rows = libraryIndex.list();
  const preferred = rows.find((r) => r.id === "personal");
  if (preferred) return selectLibrary(preferred);
  for (const row of rows.filter((r) => r.id !== "example")) {
    try {
      return selectLibrary(row);
    } catch {}
  }
  return selectLibrary(
    rows.find((r) => r.id === "example") || libraryIndex.builtIn("personal"),
  );
}
function checkExternal() {
  if (!db || deletingLibrary || cloud.busy) return;
  cloud
    .run(activeLibrary, db, { op: "write", scheduled: true })
    .catch((e) => console.error("网络备份失败", e.message));
}
async function deleteLibrary({ id, filename }) {
  if (ocrRequests || deletingLibrary || files?.busy || cloud.busy)
    throw Error("请等待文件任务结束");
  const row = libraryIndex.known(id);
  if (row.filename !== filename) throw Error("文献库已改变，请重新选择。");
  const active = activeLibrary.id === id;
  deletingLibrary = true;
  try {
    if (active) {
      mcp.stop();
      historyStore.close();
      if (db !== libraryIndex.personal) db.close();
      db = null;
      activeLibrary = null;
    }
    try {
      await libraryIndex.remove(id, (file) => shell.trashItem(file));
    } catch (error) {
      if (active) selectLibrary(row);
      throw error;
    }
    try {
      cloud.forget(id);
    } catch (e) {
      console.error(e.message);
    }
    if (active) {
      openDefault();
      reload();
    }
    return { active, rows: libraryIndex.list() };
  } finally {
    deletingLibrary = false;
  }
}
function reload() {
  setImmediate(() => {
    if (windowMain && !windowMain.isDestroyed())
      windowMain.webContents.reload();
  });
}
function authorize(evt) {
  if (deletingLibrary) throw Error("正在删除文献库。");
  if (
    !windowMain ||
    evt.sender !== windowMain.webContents ||
    !evt.senderFrame ||
    evt.senderFrame !== evt.sender.mainFrame ||
    evt.senderFrame.url !== valid
  )
    throw Error("窗口未授权");
}
function onSync(key, handler) {
  ipcMain.on(key, (event, value) => {
    try {
      authorize(event);
      event.returnValue = { value: handler(value) };
    } catch (e) {
      event.returnValue = { error: e.message };
    }
  });
}
function handle(key, handler) {
  ipcMain.handle(key, (event, value) => {
    authorize(event);
    return handler(value);
  });
}
async function saveFile({ name, text, png }) {
  const ext = path.extname(name).slice(1).toLowerCase();
  let content = text;
  if (ext === "png") {
    if (
      !(png instanceof ArrayBuffer) ||
      Buffer.from(png).toString("hex", 0, 8) !== "89504e470d0a1a0a"
    )
      throw Error("不支持的导出格式");
    content = Buffer.from(png);
  } else if (
    !["json", "csv", "ris", "txt", "md"].includes(ext) ||
    typeof text !== "string"
  )
    throw Error("不支持的导出格式");
  const { filePath, canceled } = await dialog.showSaveDialog(windowMain, {
    title: "另存为",
    defaultPath: path.join(app.getPath("documents"), path.basename(name)),
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
  if (canceled || !filePath) return false;
  if (path.extname(filePath).toLowerCase() !== "." + ext)
    throw Error("请选择 ." + ext + " 文件");
  libraryIndex.personal?.protectExport(filePath);
  if (db !== libraryIndex.personal) db.protectExport(filePath);
  await fsp.writeFile(filePath, content, { flush: true });
  return true;
}
function installHandlers() {
  handle("mcp", (p) => {
    if (p.libraryId !== activeLibrary.id) throw Error("文献库已切换。");
    return mcp.control(db, activeLibrary.name, p);
  });
  onSync("mcpCommit", ({ id, libraryId, allowed }) =>
    mcp.commit(
      id,
      allowed &&
        libraryId === activeLibrary.id &&
        !files.busy &&
        !cloud.busy &&
        !deletingLibrary,
    ),
  );
  onSync("state", () => ({
    data: db.read(),
    demo,
    filename: db.filename,
    libraryId: activeLibrary.id,
    libraryName: activeLibrary.name,
    recent: db.get("recent", []),
    folder: db.get("folder", ""),
  }));
  onSync("save", ({ data, restore, reset, libraryId }) => {
    if (libraryId && libraryId !== activeLibrary.id)
      throw Error("文献库已切换");
    db.save(data, restore);
    if (restore || reset) mcp.stop();
    return true;
  });
  onSync("recent", (ids) => {
    db.set("recent", ids);
    return true;
  });
  onSync("resetExample", (sample) => {
    if (ocrRequests || files.busy) throw Error("请等待文件任务结束");
    if (!demo) throw Error("当前文献库不是示例文献库。");
    db.reset(sample);
    historyStore.close();
    bindLibrary();
    reload();
    return true;
  });
  onSync("libraries", () => libraryIndex.list());
  handle("deleteLibrary", deleteLibrary);
  onSync("swap", (id) => {
    const changed = selectLibrary(
      id === "example" ? libraryIndex.builtIn(id) : libraryIndex.known(id),
    );
    if (changed) reload();
    return changed;
  });
  handle("openLibrary", async ({ name }) => {
    if (ocrRequests || files.busy) throw Error("请等待文件任务结束");
    let row;
    if (typeof name === "string") row = libraryIndex.create(name);
    else {
      const reply = await dialog.showOpenDialog(windowMain, {
        title: "打开文献库",
        defaultPath: folder,
        properties: ["openFile"],
        filters: [
          { name: "Bibliotheca", extensions: ["sqlite3", "sqlite", "db"] },
        ],
      });
      if (reply.canceled || !reply.filePaths[0]) return false;
      row = libraryIndex.choose(reply.filePaths[0]);
    }
    if (selectLibrary(row)) reload();
    return true;
  });
  handle("directory", (which) =>
    shell.openPath(which === "backup" ? db.backups : path.dirname(db.filename)),
  );
  handle("export", saveFile);
  handle("subfolders", () => files.subfolders());
  handle("books", async (action) => {
    if (action === "choose") {
      const { canceled, filePaths } = await dialog.showOpenDialog(windowMain, {
        title: "选择本地图书文件夹",
        properties: ["openDirectory"],
      });
      if (canceled) return null;
      return files.scan(filePaths[0]);
    }
    return files.scan(action === "disconnect" ? "" : undefined);
  });
  onSync("ocrDefault", minerSettings.defaultMode);
  let selectedTool = "";
  handle("mineru", async (p) => {
    if (p.op === "get")
      return {
        file: minerSettings.read(),
        auto: await mineru.findTool("").catch(() => ""),
      };
    if (p.op === "pick") {
      const { canceled, filePaths } = await dialog.showOpenDialog(windowMain, {
        properties: ["openFile"],
        ...(process.platform === "win32"
          ? { filters: [{ name: "mineru-kit", extensions: ["exe"] }] }
          : {}),
      });
      if (canceled) return null;
      selectedTool = filePaths[0];
      return selectedTool;
    }
    if (p.op === "save") {
      const file = p.file;
      if (file && file !== selectedTool && file !== minerSettings.read())
        return false;
      try {
        minerSettings.save(file);
        return true;
      } catch {
        return false;
      }
    }
  });
  handle("recognition", (p) =>
    require("./vault.cjs").vault(safeStorage, db).settings(p),
  );
  handle("results", async (p) => {
    const current = historyStore;
    const file = p.fileId ? await files.getItem(p.fileId) : null;
    if (current !== historyStore) throw Error("书库已切换。");
    return current.act({ ...p, source: file?.full });
  });
  handle("cloudBackup", async (p) => {
    if (activeLibrary.id !== p.libraryId || deletingLibrary)
      throw Error("文献库已切换。");
    return cloud.run(activeLibrary, db, { ...p, scheduled: false });
  });
  handle("exportBackup", (id) => {
    if (activeLibrary.id !== id) throw Error("文献库已切换。");
    return saveFile({
      name: "Bibliotheca.json",
      text: JSON.stringify(db.exportData(), null, 2),
    });
  });
  onSync("backupSchedule", (value) => db.schedule(value));
  onSync("viewOptions", (v) => {
    if (v === undefined) {
      const saved = db.get("viewOptions", {});
      // Rev10 stored the active sidebar domain as the library's own view.
      if (!saved.separateDomains && saved.library?.filter?.domain)
        delete saved.library;
      return saved;
    }
    if (v.libraryId !== activeLibrary.id) throw Error("文献库已切换");
    db.set("viewOptions", { ...v.views, separateDomains: true });
    return true;
  });
  onSync("nameRules", (rules) => {
    const { defaultRules, checkRules } = require("./model.cjs");
    if (rules === undefined) {
      const saved = db.get("nameRules", defaultRules);
      return !db.get("separatorVersion", false) &&
        !saved.split &&
        saved.chars === defaultRules.chars
        ? { ...saved, split: defaultRules.split }
        : saved;
    }
    checkRules(rules);
    db.set("separatorVersion", true);
    db.set("nameRules", rules);
    return rules;
  });
  onSync("editionFormats", (values) => {
    if (values === undefined)
      return require("./model.cjs").setEditionFormats(
        db.get("editionFormats", {}),
      );
    const next = require("./model.cjs").setEditionFormats(values);
    db.set("editionFormats", next);
    return next;
  });
  onSync("roleFormats", (values) => {
    const next = require("./model.cjs").setRoleFormats(
      values ?? db.get("roleFormats", {}),
    );
    if (values !== undefined) db.set("roleFormats", next);
    return next;
  });
  onSync("rssRules", (value) => {
    if (value === undefined) return db.get("rssRules");
    const { split, pattern } = value;
    if ([split, pattern].some((s) => typeof s !== "string" || s.length > 512))
      throw Error("识别规则无效");
    db.set("rssRules", { split, pattern });
    return { split, pattern };
  });
  onSync("citationRules", (rules) => {
    const { defaultCitationRules, checkCitationRules } = require("./model.cjs");
    if (rules === undefined)
      return require("./model.cjs").normalizedRules(
        db.get("citationRules", defaultCitationRules),
      );
    checkCitationRules(rules);
    db.set("citationRules", rules);
    return rules;
  });
  onSync("fileOptions", (values) => files.options(values));
  onSync("fontSettings", (value) => {
    if (value === undefined)
      return db.get("fontSettings", { serif: "", sans: "" });
    if (
      [value.serif, value.sans].some(
        (x) => typeof x !== "string" || x.length > 180 || /[\r\n]/.test(x),
      )
    )
      throw Error("字体名称无效");
    db.set("fontSettings", value);
    return value;
  });
  handle("fontList", async () => {
    if (mac) {
      const { stdout } = await require("node:util").promisify(
        require("node:child_process").execFile,
      )(
        "/usr/bin/osascript",
        [
          "-l",
          "JavaScript",
          "-e",
          `ObjC.import('AppKit');JSON.stringify(ObjC.deepUnwrap($.NSFontManager.sharedFontManager.availableFontFamilies))`,
        ],
        { timeout: 16000, maxBuffer: 4000000 },
      );
      return JSON.parse(stdout).sort((a, b) => a.localeCompare(b, "zh-CN"));
    }
    const windows = process.platform === "win32";
    const command = windows
      ? path.join(
          process.env.SystemRoot || "C:\\Windows",
          "System32",
          "WindowsPowerShell",
          "v1.0",
          "powershell.exe",
        )
      : "fc-list";
    const args = windows
      ? [
          "-NonInteractive",
          "-NoProfile",
          "-Command",
          "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Drawing; (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }",
        ]
      : ["--format=%{family}\\n"];
    const { stdout } = await require("node:util").promisify(
      require("node:child_process").execFile,
    )(command, args, { timeout: 16000, windowsHide: true, maxBuffer: 4000000 });
    return [
      ...new Set(
        stdout
          .split(/\r?\n/)
          .flatMap((s) => (windows ? [s] : s.split(",")))
          .map((s) => s.trim())
          .filter((s) => s && !s.startsWith("@")),
      ),
    ].sort((a, b) => a.localeCompare(b, "zh-CN"));
  });
  onSync("matchMinimum", (minimum) => {
    if (minimum === undefined) return db.get("matchMinimum", 4);
    if (!Number.isSafeInteger(minimum) || minimum < 1)
      throw Error("连续字符数应为正整数。");
    db.set("matchMinimum", minimum);
    return minimum;
  });
  handle("smart", async () => files.smart());
  handle("match", ({ id, edition }) => files.match(id, edition));
  handle("rename", (rows) => {
    if (ocrRequests) throw Error("请等待文件任务结束");
    return files.rename(rows);
  });
  handle("open", async ({ id, reveal }) => {
    const item = await files.getItem(id);
    if (
      reveal ||
      /\.(?:exe|cmd|bat|com|scr|dll|lnk|url|ps1|msi|cpl|vbs?|js|hta|jse|pif|reg|wsf|wsh|chm|application|jar|scf|msc)$/i.test(
        item.name,
      )
    ) {
      shell.showItemInFolder(item.full);
      return;
    }
    const err = await shell.openPath(item.full);
    if (err) throw Error(err);
  });
  handle("aiProfiles", (p) => aiVault.request(p));
  onSync("researchThinking", (v) => {
    if (typeof v === "boolean") db.set("researchThinking", v);
    return db.get("researchThinking", false);
  });
  onSync(
    "researchOnline",
    ({ web = false, deepseek = false, enabled } = {}) => {
      // Migrate the previous combined switch before its first change. A catalog
      // preference alone must never enable a provider's paid search.
      const key = web
        ? "researchWithWeb"
        : deepseek
          ? "researchDeepSeekCatalog"
          : "researchOnline";
      const fallback = deepseek
        ? db.get("researchWithWeb", db.get("researchOnline", true))
        : !web;
      if (typeof enabled === "boolean") {
        if (web && db.get("researchDeepSeekCatalog") === null)
          db.set(
            "researchDeepSeekCatalog",
            db.get("researchWithWeb", db.get("researchOnline", true)),
          );
        db.set(key, enabled);
      }
      return db.get(key, fallback);
    },
  );
  onSync("aiPrompts", (value) => {
    if (value === undefined) return db.get("aiPrompts", null);
    for (const v of [value.current, value.defaults])
      if (
        !Array.isArray(v) ||
        v.length !== 2 ||
        !v.every((t) => typeof t === "string" && t.length <= 100000)
      )
        throw Error("请核对提示词。");
    db.set("aiPrompts", value);
    return value;
  });
  handle("zoteroKey", zoteroVault.change);
  handle("revealZoteroKey", zoteroVault.read);
  handle("pickBook", ({ source, query }) =>
    require("./picker.cjs").pickBook(windowMain, source, query),
  );
  handle("service", async ({ action, params }) => {
    const history = historyStore;
    if (action === "cancelAnalysis") {
      if (analysis?.id === params.id) analysis.abort();
      return;
    }
    if (action === "ai" || (action === "researchSearch" && params.id)) {
      analysis?.abort();
      const controller = new AbortController();
      controller.id = params.id;
      analysis = controller;
      try {
        return await net.service(
          action,
          params,
          (url, options) => session.defaultSession.fetch(url, options),
          controller.signal,
          (text) => {
            if (
              analysis === controller &&
              !controller.signal.aborted &&
              windowMain &&
              !windowMain.isDestroyed()
            )
              windowMain.webContents.send("analysisProgress", {
                id: controller.id,
                text,
              });
          },
        );
      } finally {
        if (analysis === controller) analysis = null;
      }
    }
    if (action === "zotero") {
      const key = params.key?.trim() || (await zoteroVault.read());
      if (history !== historyStore) throw Error("书库已切换");
      return net.service(action, {
        records: params.records,
        paths: params.paths,
        key,
      });
    }
    if (action === "ocr") {
      // Cover even the first async file lookup if the last window closes.
      ocrRequests++;
      try {
        return await recognize(history, params);
      } finally {
        ocrRequests--;
      }
    }
    return net.service(action, params, (url, options) =>
      session.defaultSession.fetch(url, options),
    );
  });
}
async function recognize(history, params) {
  if (params.batch) throw Error("请从识别结果查询任务。");
  if (params.mode !== "local" && params.mode !== "cloud")
    return { issue: "failed" };
  const item = await files.getItem(params.id);
  if (history !== historyStore) throw Error("书库已切换。");
  if (!/\.pdf$/i.test(item.name)) throw Error("仅支持 PDF 文件。");
  // Local work never enters the authentication or upload path.
  if (params.mode === "local") {
    return history.track(item, params, async (row) => {
      if (localParse || files.busy) throw Error("请等待文件任务结束");
      localParse = true;
      try {
        return await mineru.parse(
          minerSettings.read(),
          item.full,
          params,
          undefined,
          (zip) => history.importLocal(item, params, zip, row),
        );
      } catch (err) {
        return { issue: mineru.codeOf(err) };
      } finally {
        localParse = false;
      }
    });
  }
  if (
    !Number.isInteger(params.start) ||
    !Number.isInteger(params.end) ||
    params.start < 1 ||
    params.end < params.start ||
    params.end - params.start >= 200
  )
    throw Error("起止页无效，每次最多 200 页。");
  return history.track(item, params, async (row) => {
    const vault = require("./vault.cjs").vault(safeStorage, db);
    if (params.keyId)
      params = { ...params, token: await vault.secret(params.keyId) };
    const bytes = await fs.openAsBlob(item.full);
    if (bytes.size > net.ocrMaxBytes) return { error: net.ocrSizeMessage };
    if (history !== historyStore) throw Error("书库已切换。");

    const response = await net.service("ocr", { ...params, bytes });
    if (response.error || !response.id) return response;
    if (history !== historyStore) throw Error("书库已切换。");
    let warning;
    if (!params.keyId && params.token) {
      try {
        params.keyId = await vault.remember(params.token);
      } catch {
        // The upload succeeded. Keep the job retrievable without a second upload.
        warning = "已提交识别，但密钥未能自动保存。请在 OCR 设置中重新保存。";
      }
    }
    if (history !== historyStore) throw Error("书库已切换。");
    history.submit(item, params, response.id, row);
    return { id: response.id, job: row.id, warning };
  });
}
let quitting = false,
  background = null;
const recognizing = () => ocrRequests > 0 || historyStore?.working;
function startBackups() {
  backupTimer = setInterval(() => {
    if (deletingLibrary) return;
    checkExternal();
    libraryIndex.personal?.runBackups();
    if (db !== libraryIndex.personal && !demo) db.runBackups();
  }, 60000);
}
async function boot() {
  libraryIndex = require("./libraries.cjs").libraries(folder);
  openDefault();
  startBackups();
  installHandlers();
  Menu.setApplicationMenu(
    mac
      ? Menu.buildFromTemplate([
          {
            label: "Bibliotheca",
            submenu: [
              { label: "关于", role: "about" },
              { type: "separator" },
              { label: "退出", role: "quit", accelerator: "Cmd+Q" },
            ],
          },
          {
            label: "编辑",
            submenu: [
              { label: "撤销", role: "undo", accelerator: "Cmd+Z" },
              { label: "重做", role: "redo", accelerator: "Shift+Cmd+Z" },
              { type: "separator" },
              { label: "剪切", role: "cut", accelerator: "Cmd+X" },
              { label: "复制", role: "copy", accelerator: "Cmd+C" },
              { label: "粘贴", role: "paste", accelerator: "Cmd+V" },
              { label: "全选", role: "selectAll", accelerator: "Cmd+A" },
            ],
          },
          {
            label: "窗口",
            submenu: [
              { label: "放大", role: "zoomIn" },
              { label: "缩小", role: "zoomOut" },
              // Dispatch the native action on click. Binding the fullscreen
              // role directly can give AppKit two visible menu entries.
              {
                label: "全屏",
                accelerator: "Control+Command+F",
                click: () =>
                  Menu.sendActionToFirstResponder("toggleFullScreen:"),
              },
              { label: "最小化", role: "minimize" },
              { label: "原大小", role: "resetZoom" },
              // Keep Command-W available without a visible Close item.
              {
                role: "close",
                visible: false,
                acceleratorWorksWhenHidden: true,
              },
            ],
          },
        ])
      : null,
  );
  session.defaultSession.setPermissionRequestHandler((_, __, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.on("will-download", (e) => e.preventDefault());
  if (mac) app.on("activate", reopen);
  app.on("before-quit", () => {
    quitting = true;
  });
  return createWindow();
}
async function createWindow() {
  const win = (windowMain = new BrowserWindow({
    title: mac ? "Bibliotheca" : "Bibliotheca 1.0.0",
    width: 1400,
    height: 925,
    minWidth: 960,
    minHeight: 650,
    backgroundColor: "#ffffff",
    show: false,
    icon: path.join(
      __dirname,
      process.platform === "win32" ? "icon.ico" : "icon.png",
    ),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      webviewTag: false,
      devTools: false,
      spellcheck: false,
    },
  }));
  // Use the native editing history on both Windows and Linux.
  win.webContents.on("before-input-event", (event, input) => {
    if (
      input.type !== "keyDown" ||
      !input.control ||
      input.alt ||
      input.meta ||
      input.shift ||
      input.isComposing
    )
      return;
    const key = input.key.toLowerCase();
    if (key === "y" || key === "z") {
      event.preventDefault();
      if (key === "y") win.webContents.redo();
      else win.webContents.undo();
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url);
      if (u.protocol === "https:" && !u.username && !u.password)
        shell.openExternal(u.href);
    } catch {}
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.on("will-attach-webview", (e) => e.preventDefault());
  win.webContents.on("context-menu", (_event, p) => {
    const opts = p.isEditable
      ? [
          { role: "cut", label: "剪切" },
          { role: "copy", label: "复制" },
          { role: "paste", label: "粘贴" },
          { role: "selectAll", label: "全选" },
        ]
      : p.selectionText
        ? [{ role: "copy", label: "复制" }]
        : [];
    if (opts.length) Menu.buildFromTemplate(opts).popup({ window: win });
  });
  if (mac) win.on("page-title-updated", (event) => event.preventDefault());
  win.once("closed", () => {
    if (windowMain === win) windowMain = null;
  });
  win.on("close", (e) => {
    if (files.busy || deletingLibrary) {
      quitting = false;
      e.preventDefault();
      dialog.showMessageBox(win, {
        message: "正在处理图书文件，完成后可关闭窗口。",
        buttons: ["确定"],
      });
    } else if (mac && !quitting && !recognizing()) {
      e.preventDefault();
      win.hide();
    }
  });
  win.once("ready-to-show", () => win.show());
  await win.loadFile(index);
}
function reopen() {
  if (!db) return;
  quitting = false;
  if (background) {
    clearTimeout(background.timer);
    background = null;
    startBackups();
    if (mac) void app.dock?.show();
  }
  if (!windowMain || windowMain.isDestroyed()) {
    void createWindow().catch((e) =>
      dialog.showErrorBox("Bibliotheca 无法启动", e.message),
    );
    return;
  }
  if (windowMain.isMinimized()) windowMain.restore();
  windowMain.show();
  windowMain.focus();
}
// Keep the main process, database and OCR timer alive without a renderer.
// Reopening invalidates the previous shutdown, including during async flushes.
function finishWhenIdle() {
  if (background) return;
  const session = (background = {});
  mcp.stop();
  analysis?.abort();
  clearInterval(backupTimer);
  cloud.cancel();
  if (mac && recognizing()) app.dock?.hide();
  function check() {
    if (background !== session) return;
    if (recognizing()) session.timer = setTimeout(check, 500);
    else app.quit();
  }
  void Promise.allSettled([
    zoteroVault.flush(),
    aiVault?.flush(),
    cloud.flush(),
  ]).then(check);
}
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", reopen);
  app
    .whenReady()
    .then(boot)
    .catch((e) => {
      dialog.showErrorBox(
        "Bibliotheca 无法启动",
        e.message + "\n数据目录  " + folder,
      );
      app.quit();
    });
  app.on("window-all-closed", finishWhenIdle);
  // Explicit Quit (including Cmd-Q) can skip window-all-closed.
  app.on("will-quit", (event) => {
    if (recognizing()) {
      event.preventDefault();
      finishWhenIdle();
      return;
    }
    clearTimeout(background?.timer);
    background = null;
    mcp.stop();
    analysis?.abort();
    clearInterval(backupTimer);
    historyStore?.close();
    if (db !== libraryIndex?.personal) db?.close();
    libraryIndex?.personal?.close();
    db = null;
  });
}
