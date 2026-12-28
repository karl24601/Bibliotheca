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
  ipcMain = Object.assign(new EventEmitter(), { handle: noop });
let win, menu;
class W extends EventEmitter {
  constructor(opt) {
    super();
    win = this;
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
        invoke: async () => ({}),
      });
      require(path.join(dir, "preload.cjs"));
      w.eval(fs.readFileSync(path.join(dir, "app.js"), "utf8"));
      await new Promise((r) => setTimeout(r, 500));
      assert.equal(w.document.title,"Bibliotheca 1.0.0");assert.equal(w.document.querySelector(".logo").title,"Bibliotheca 1.0.0");
      assert(
        [...w.document.querySelectorAll("input")].some(
          (el) =>
            el.placeholder ===
            "搜索标题、主要责任者、丛书、标签、知识领域等信息",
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
