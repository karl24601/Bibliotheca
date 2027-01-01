// Run in a separate Node process with a directory containing extracted ASAR files.
const fs = require("fs"),
  path = require("path"),
  os = require("os"),
  assert = require("node:assert/strict"),
  { EventEmitter } = require("events"),
  Module = require("module");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "文献 测试-")),
  noop = () => {},
  paths = {},
  app = Object.assign(new EventEmitter(), {
    setName: noop,
    setAppUserModelId: noop,
    setPath: (k, v) => (paths[k] = v),
    getPath: () => root,
    setAppLogsPath: noop,
    whenReady: () => Promise.resolve(),
    requestSingleInstanceLock: () => true,
    commandLine: { appendSwitch: noop },
  }),
  handlers = new Map(),
  ipcMain = Object.assign(new EventEmitter(), {
    handle: (key, fn) => handlers.set(key, fn),
  });
let win, menu;
class W extends EventEmitter {
  constructor(opt) {
    super();
    win = this;
    this.title = opt.title;
    this.webContents = Object.assign(new EventEmitter(), {
      setWindowOpenHandler: noop,
    });
    assert(opt.webPreferences.sandbox);
  }
  isMinimized() {
    return false;
  }
  isDestroyed() {
    return false;
  }
  show() {
    this.visible = true;
  }
  hide() {
    this.visible = false;
  }
  focus() {}
  loadFile(p) {
    assert(fs.existsSync(p));
    this.webContents.mainFrame = { url: require("url").pathToFileURL(p).href };
    this.emit("ready-to-show");
  }
}
const electron = {
  app,
  ipcMain,
  BrowserWindow: W,
  Menu: { buildFromTemplate: (x) => x, setApplicationMenu: (m) => (menu = m) },
  dialog: {
    showErrorBox: (a, b) => {
      throw Error(a + b);
    },
  },
  session: {
    defaultSession: Object.assign(new EventEmitter(), {
      setPermissionRequestHandler: noop,
      setPermissionCheckHandler: noop,
    }),
  },
};
const orig = Module._load;
Module._load = function (n, ...a) {
  return n === "electron" ? electron : orig.call(this, n, ...a);
};
const JSDOM = process.env.CHECK_UI && require("jsdom").JSDOM;
const mac = process.argv[3] === "darwin";
Object.defineProperty(process, "platform", { value: process.argv[3] });
Object.defineProperty(process, "execPath", {
  value: path.join(root, "Bibliotheca.exe"),
});
require(path.resolve(process.argv[2], "main.cjs"));
setImmediate(async () => {
  try {
    assert(win.visible);
    assert.equal(!!menu, mac);
    assert.equal(win.title, "Bibliotheca");
    let blocked = false;
    win.emit("page-title-updated", {
      preventDefault: () => {
        blocked = true;
      },
    });
    assert.equal(blocked, true);
    if (mac) {
      assert.deepEqual(
        menu.map((m) => m.label),
        ["Bibliotheca", "编辑", "窗口"],
      );
      assert.deepEqual(
        menu.map((m) =>
          m.submenu
            .filter((i) => i.visible !== false && i.type !== "separator")
            .map((i) => i.label),
        ),
        [
          ["关于", "退出"],
          ["撤销", "重做", "剪切", "复制", "粘贴", "全选"],
          ["放大", "缩小", "全屏", "最小化", "原大小"],
        ],
      );
      const items = menu[2].submenu;
      assert(!items.some((i) => i.role === "togglefullscreen"));
      assert.deepEqual(
        items.filter((i) => i.role).map((i) => i.role),
        ["zoomIn", "zoomOut", "minimize", "resetZoom", "close"],
      );
      assert(items.find((i) => i.role === "close").acceleratorWorksWhenHidden);
      const actions = [];
      electron.Menu.sendActionToFirstResponder = (action) =>
        actions.push(action);
      assert.equal(items[2].accelerator, "Control+Command+F");
      items[2].click();
      assert.deepEqual(actions, ["toggleFullScreen:"]);
    }
    assert.equal(
      paths.userData,
      path.join(root, mac ? "Bibliotheca" : "", "Data", "Runtime"),
    );
    const ev = {
      sender: win.webContents,
      senderFrame: win.webContents.mainFrame,
    };
    ipcMain.emit("state", ev);
    assert(ev.returnValue.value, ev.returnValue.error);
    let data = ev.returnValue.value.data;
    assert.equal(data, null);
    const write = (value) => handlers.get("export")(ev, structuredClone(value));
    const name = "知识 导图.png";
    const png = Uint8Array.from(
      fs.readFileSync(path.join(process.argv[2], "icon.png")),
    ).buffer;
    electron.dialog.showSaveDialog = async (_, options) => {
      assert.equal(
        path.extname(options.defaultPath),
        "." + options.filters[0].extensions[0],
      );
      return { filePath: options.defaultPath };
    };
    assert(await write({ name, png }));
    assert.deepEqual(fs.readFileSync(path.join(root, name)), Buffer.from(png));
    assert(await write({ name: "书目.md", text: "上、中、下册" }));
    assert.equal(
      fs.readFileSync(path.join(root, "书目.md"), "utf8"),
      "上、中、下册",
    );
    await assert.rejects(write({ name, text: "<svg/>" }), /不支持/);
    await assert.rejects(write({ name, png: new ArrayBuffer(8) }), /不支持/);
    electron.dialog.showSaveDialog = async () => ({
      filePath: path.join(root, "wrong.md"),
    });
    await assert.rejects(write({ name, png }), /请选择/);
    electron.dialog.showSaveDialog = async () => ({ canceled: true });
    assert.equal(await write({ name, png }), false);
    console.log(
      "PASS PNG and UTF-8 exports, invalid input, extension and cancellation",
    );
    if (JSDOM) {
      const dir = path.resolve(process.argv[2]);
      const w = new JSDOM(
        fs.readFileSync(path.join(dir, "index.html"), "utf8"),
        {
          runScripts: "outside-only",
          pretendToBeVisual: true,
          url: ev.senderFrame.url,
        },
      ).window;
      w.HTMLDialogElement.prototype.showModal ??= function () {
        this.open = true;
      };
      w.HTMLDialogElement.prototype.close ??= function () {
        this.open = false;
      };
      w.structuredClone = structuredClone;
      w.TextEncoder = TextEncoder;
      w.TextDecoder = TextDecoder;
      w.ResizeObserver = class {
        observe() {}
        disconnect() {}
      };
      w.HTMLElement.prototype.scrollIntoView = noop;
      electron.contextBridge = { exposeInMainWorld: (k, v) => (w[k] = v) };
      electron.ipcRenderer = Object.assign(new EventEmitter(), {
        sendSync: (k, v) => {
          let event = { ...ev, returnValue: null };
          ipcMain.emit(k, event, v);
          return event.returnValue;
        },
        invoke: async (key, arg) => handlers.get(key)(ev, arg),
      });
      require(path.join(dir, "preload.cjs"));
      assert.equal(
        w.document.querySelector("#app p").textContent,
        "正在打开文献库…",
      );
      w.eval(fs.readFileSync(path.join(dir, "app.js"), "utf8"));
      await new Promise((r) => setTimeout(r, 500));
      assert.equal(w.document.title, "Bibliotheca");
      assert.equal(w.document.querySelector(".logo").title, "Bibliotheca");
      assert(
        [...w.document.querySelectorAll("input")].some(
          (el) =>
            el.placeholder ===
            "搜索标题、主要责任者、出版社、标签、知识领域等信息",
        ),
        w.document.body.textContent.slice(0, 250),
      );
      const button = [...w.document.querySelectorAll("button")].find(
        (el) => el.textContent.trim() === "知识领域",
      );
      assert(button);
      button.click();
      await new Promise((r) => setTimeout(r, 200));
      assert(w.document.body.textContent.includes("法哲学"));
      const pause = (ms = 100) =>
        new Promise((resolve) => setTimeout(resolve, ms));
      const q = (selector) => w.document.querySelector(selector);
      const click = async (label) => {
        // A directory scan can outlast the preceding click's render tick.
        const find = () =>
          Array.from(w.document.querySelectorAll("button")).find(
            (x) => x.title === label || x.textContent.trim() === label,
          );
        const deadline = Date.now() + 4000;
        let b = find();
        while ((!b || b.disabled) && Date.now() < deadline) {
          await pause(50);
          b = find();
        }
        assert(b && !b.disabled, label);
        b.click();
        await pause();
      };
      const choose = async (v) => {
        const sel = q("dialog select");
        sel.value = v;
        sel.dispatchEvent(new w.Event("change", { bubbles: true }));
        await pause();
      };
      const scanDir = path.join(root, "图书 目录");
      fs.mkdirSync(scanDir);
      fs.writeFileSync(path.join(scanDir, "本地 文献.pdf"), "test");
      electron.dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [scanDir],
      });
      await click("工作台设置");
      await click("MinerU API");
      assert(q("dialog #minerToken") && !q('dialog [aria-label="mineru-kit"]'));
      await click("取消");
      if (q("dialog[open]")) {
        q('dialog[open] button[aria-label="关闭"]').click();
        await pause();
      }
      await click("本地书库");
      await click("选择文件夹");
      await click("偏好设置");
      await click("OCR 设置");
      assert(q('dialog [aria-label="mineru-kit"]') && q("dialog #minerToken"));
      assert(q("dialog").textContent.includes("在线解析（MinerU API）"));
      await click("取消");
      await click("MinerU OCR");
      assert.deepEqual(
        Array.from(q("dialog select").options, (x) => x.textContent),
        ["在线解析", "本地解析"],
      );
      assert.equal(q("dialog select").value, "cloud");
      assert(
        q("dialog input[type=password]") &&
          q("dialog").textContent.includes("200 MB"),
      );
      await choose("local");
      assert.equal(q("dialog select").value, "local");
      const pages = w.document.querySelectorAll(
        "dialog input[inputmode=numeric]",
      );
      assert.equal(pages.length, 2);
      const changeNumber = (el, text) => {
        const { set } = Object.getOwnPropertyDescriptor(
          w.HTMLInputElement.prototype,
          "value",
        );
        set.call(el, text);
        el.dispatchEvent(new w.Event("input", { bubbles: true }));
      };
      for (const el of pages) {
        const before = el.value;
        for (const invalid of ["0", "-1", "2.5", "1e3"]) {
          changeNumber(el, invalid);
          assert.equal(el.value, before);
        }
        changeNumber(el, "23");
        assert.equal(el.value, "23");
        changeNumber(el, before);
        assert.equal(el.value, before);
      }
      console.log(
        "PASS OCR numeric fields reject invalid edits and accept positive pages",
      );
      assert(
        !q("dialog input[type=password]") &&
          !/密钥|200 MB|上传|本次识别/.test(q("dialog").textContent),
      );
      await choose("cloud");
      assert(
        q("dialog input[type=password]") &&
          q("dialog").textContent.includes("200 MB"),
      );
      await choose("local");
      assert(!q("dialog input[type=password]") && !q("dialog small"));
      console.log("PASS OCR settings, workspace and local/online selector");
      assert.equal(q("dialog .btn.primary").textContent, "解析");
      await click("关闭");
      await click("MinerU OCR");
      assert.equal(q("dialog select").value, "cloud");
      assert.equal(q("dialog .btn.primary").textContent, "解析");
      assert(q("dialog .ocrDefault").disabled);
      await choose("local");
      await click("设为默认");
      assert(q("dialog .ocrDefault").disabled);
      await choose("cloud");
      await click("关闭");
      await click("MinerU OCR");
      assert.equal(q("dialog select").value, "local");
      assert(!q("dialog input[type=password]"));
      await choose("cloud");
      await click("设为默认");
      await click("关闭");
      await click("MinerU OCR");
      assert.equal(q("dialog select").value, "cloud");
      await choose("local");
      console.log("PASS explicit OCR default selection and common action");
      const mineru = require(path.join(dir, "mineru.cjs"));
      const finish = Promise.withResolvers();
      mineru.parse = () => finish.promise;
      await click("解析");
      assert(q("dialog .btn.primary").disabled);
      q('dialog button[aria-label="关闭"]').click();
      await pause();
      assert(!q("dialog[open]"));
      await click("识别结果");
      assert(q("dialog .resultRow").textContent.includes("识别中"));
      await click("关闭");
      finish.reject(Object.assign(new Error("models"), { mineru: "models" }));
      await pause();
      assert(!q("dialog[open]"));
      await click("识别结果");
      assert(
        q("dialog .resultRow").textContent.includes(
          "本地解析失败，请检查 MinerU 配置。",
        ),
      );
      await click("关闭");
      console.log(
        "PASS dismiss running OCR, track in history, no unexpected dialog",
      );
      w.close();
      console.log("PASS packaged renderer search placeholder and directory");
    } else {
      const initial = require(
        path.resolve(process.argv[2], "model.cjs"),
      ).empty();
      ipcMain.emit("save", ev, {
        data: initial,
        libraryId: ev.returnValue.value.libraryId,
      });
      assert.equal(ev.returnValue.value, true, ev.returnValue.error);
    }
    ipcMain.emit("state", ev);
    data = ev.returnValue.value.data;
    assert.equal(Object.keys(data.catalog).length, 119);
    assert(Object.values(data.catalog).every((c) => c.note === ""));
    if (mac) {
      win.emit("close", { preventDefault: noop });
      assert(!win.visible);
      app.emit("activate");
      assert(win.visible);
      app.emit("before-quit");
      win.emit("close", { preventDefault: () => assert.fail() });
    }
    if (JSDOM) {
      const dir = path.resolve(process.argv[2]);
      const {
        files: [item],
      } = await handlers.get("books")(ev);
      const gate = Promise.withResolvers();
      require(path.join(dir, "mineru.cjs")).parse = () => gate.promise;
      let exits = 0;
      app.quit = () => {
        exits++;
      };
      function closeWindow(explicit) {
        if (explicit) app.emit("before-quit");
        win.emit("close", {
          preventDefault: () => assert.fail("blocked close"),
        });
        win.isDestroyed = () => true;
        win.emit("closed");
        if (explicit) {
          let deferred = false;
          app.emit("will-quit", {
            preventDefault() {
              deferred = true;
            },
          });
          assert(deferred);
        } else app.emit("window-all-closed");
      }
      const task = handlers.get("service")(ev, {
        action: "ocr",
        params: { mode: "local", id: item.id, start: 1, end: 300 },
      });
      closeWindow(mac);
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(exits, 0);
      app.emit(mac ? "activate" : "second-instance");
      assert(win.visible && win.webContents !== ev.sender);
      const [live] = await handlers.get("results")(
        { sender: win.webContents, senderFrame: win.webContents.mainFrame },
        { op: "list" },
      );
      assert(live.local && live.busy && live.end === 300);
      closeWindow(false);
      gate.reject(Object.assign(new Error("models"), { mineru: "models" }));
      assert.equal((await task).issue, "models");
      await new Promise((resolve) => setTimeout(resolve, 700));
      assert.equal(exits, 1);
      console.log("PASS immediate quit during OCR, reopen and exit once idle");
    }
    console.log(
      "PASS mock Electron",
      process.platform,
      "boot, SQLite, state, catalog, menu and window",
    );
  } finally {
    app.emit("will-quit");
    fs.rmSync(root, { recursive: true, force: true });
  }
});
