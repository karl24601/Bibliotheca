const {
  BrowserWindow,
  WebContentsView,
  Menu,
  session,
  dialog,
  shell,
} = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const {
  targetURL,
  searchURL,
  fromBookPage,
  publicBooks,
  byURL,
} = require("./sources.cjs");
const sessions = new Map();
function pickBook(owner, source, query) {
  const direct = targetURL(query);
  const entry = direct || searchURL(source, query);
  const alternative =
    !direct && source === "douban"
      ? "https://www.douban.com/search?cat=1001&q=" +
        encodeURIComponent(query.trim())
      : entry;
  const hosts = {
    douban: [
      "book.douban.com",
      "search.douban.com",
      "www.douban.com",
      "accounts.douban.com",
      "sec.douban.com",
      "douban.com",
    ],
    duxiu: [
      "book.duxiu.com",
      "www.duxiu.com",
      "www1.duxiu.com",
      "duxiu.com",
      "sso.duxiu.com",
      "passport2.chaoxing.com",
      "passport.chaoxing.com",
      "sso.chaoxing.com",
    ],
    worldcat: ["search.worldcat.org", "www.worldcat.org", "worldcat.org"],
    goodreads: ["www.goodreads.com", "goodreads.com"],
    openlibrary: ["openlibrary.org"],
  }[source];
  if (!Array.isArray(hosts)) throw Error("无效的检索来源");
  const ok = (link) => {
    try {
      const u = new URL(link);
      return (
        u.protocol === "https:" &&
        !u.port &&
        !u.username &&
        !u.password &&
        hosts.includes(u.hostname)
      );
    } catch {
      return false;
    }
  };
  if (!ok(entry)) throw Error("无效的检索来源");
  let ephemeral = sessions.get(source);
  if (!ephemeral) {
    ephemeral = session.fromPartition("bibliotheca-search-" + source, {
      cache: true,
    });
    ephemeral.setPermissionRequestHandler((_, __, cb) => cb(false));
    ephemeral.setPermissionCheckHandler(() => false);
    ephemeral.on("will-download", (e) => e.preventDefault());
    sessions.set(source, ephemeral);
  }
  // Each picker has its own private Chromium session. Honor an explicitly
  // configured HTTPS proxy when Chromium has no system proxy for this site.
  async function prepare() {
    const env = process.env.HTTPS_PROXY || process.env.https_proxy;
    if (!env) return;
    try {
      const proxy = new URL(env);
      if (
        !["http:", "https:", "socks5:"].includes(proxy.protocol) ||
        proxy.username ||
        proxy.password
      )
        return;
      if ((await ephemeral.resolveProxy(entry)) !== "DIRECT") return;
      await ephemeral.setProxy({
        mode: "fixed_servers",
        proxyRules: proxy.protocol + "//" + proxy.host,
        proxyBypassRules: process.env.NO_PROXY || process.env.no_proxy || "",
      });
    } catch {}
  }
  const name = {
    douban: "豆瓣读书",
    duxiu: "读秀",
    worldcat: "WorldCat",
    goodreads: "Goodreads",
    openlibrary: "Open Library",
  }[source];
  const mac = process.platform === "darwin";
  const isolated = {
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    webviewTag: false,
    devTools: false,
    webSecurity: true,
  };
  const catalog = {
    ...isolated,
    session: ephemeral,
    preload: path.join(__dirname, "picker-preload.cjs"),
  };
  const win = new BrowserWindow({
    parent: owner,
    modal: true,
    width: 1080,
    height: 800,
    ...(mac && { show: false, minWidth: 420, minHeight: 240 }),
    autoHideMenuBar: false,
    title: name,
    icon: path.join(
      __dirname,
      process.platform === "win32" ? "icon.ico" : "icon.png",
    ),
    webPreferences: mac
      ? {
          ...isolated,
          partition: "bibliotheca-picker-bar",
          preload: path.join(__dirname, "picker-bar.cjs"),
        }
      : catalog,
  });
  // macOS sheets have no per-window menu. Keep controls outside the remote page.
  const view = mac ? new WebContentsView({ webPreferences: catalog }) : null;
  const wc = view ? view.webContents : win.webContents;
  if (view) {
    win.contentView.addChildView(view);
    const layout = () => {
      const [width, height] = win.getContentSize();
      const top = 56; // picker-bar.html
      view.setBounds({
        x: 0,
        y: top,
        width,
        height: Math.max(0, height - top),
      });
    };
    layout();
    win.on("resize", layout);
    win.once("closed", () => {
      if (!wc.isDestroyed()) wc.close({ waitForBeforeUnload: false });
    });
  }
  let seq = 0;
  function selectedMetadata(url, complete = false) {
    const id = ++seq;
    return new Promise((resolve) => {
      const end = (html = "") => {
        clearTimeout(timer);
        if (!wc.isDestroyed())
          wc.ipc.removeListener("bibliotheca:metadata", reply);
        win.removeListener("closed", end);
        resolve(html);
      };
      function reply(evt, ticket, href, html) {
        if (ticket !== id || evt.senderFrame !== wc.mainFrame) return;
        end(
          href === url &&
            typeof html === "string" &&
            html.length <= (complete ? 5000000 : 900000)
            ? html
            : "",
        );
      }
      const timer = setTimeout(() => end(), 800);
      win.once("closed", end);
      wc.ipc.on("bibliotheca:metadata", reply);
      try {
        wc.send("bibliotheca:read", id, url, complete);
      } catch {
        end();
      }
    });
  }
  // Prevent the native caption from following search terms, detail pages or scripts changing document.title.
  win.on("page-title-updated", (event) => event.preventDefault());
  wc.on("did-finish-load", () => {
    if (!win.isDestroyed()) win.setTitle(name);
  });
  wc.on("will-navigate", (e, url) => {
    if (!ok(e.url || url)) e.preventDefault();
  });
  wc.on("will-redirect", (e, url, isInPlace, isMainFrame) => {
    if ((e.isMainFrame ?? isMainFrame) && !ok(e.url || url)) e.preventDefault();
  });
  wc.setWindowOpenHandler(({ url }) => {
    if (ok(url)) setImmediate(() => navigate(url));
    return { action: "deny" };
  });
  // Only a failed main-frame navigation can raise an error. A newer navigation,
  // a successful redirect or closing the picker invalidates the pending retry.
  let epoch = 0,
    timer,
    attempt = 0,
    failedURL = "",
    lastStatus = 0,
    failedCode = 0;
  const alive = () => !win.isDestroyed() && !wc.isDestroyed();
  function invalidate() {
    epoch++;
    clearTimeout(timer);
  }
  function navigate(url, retry = false) {
    if (!alive() || !ok(url)) return;
    invalidate();
    if (!retry) attempt = 0;
    failedURL = "";
    lastStatus = 0;
    wc.loadURL(url).catch(() => {}); // handled by did-fail-load, including redirects
  }
  function failure(url, code) {
    if (!alive() || code === -3 || !ok(url)) return;
    invalidate();
    const ticket = epoch;
    failedURL = url;
    failedCode = code;
    timer = setTimeout(async () => {
      if (!alive() || epoch !== ticket || !failedURL) return;
      if (wc.isLoadingMainFrame()) return;
      if (attempt++ === 0 && !(code <= -200 && code >= -299)) {
        navigate(url === entry ? alternative : url, true);
        return;
      }
      // Keep the picker isolated. Only request public metadata, never transfer sign-in cookies or page scripts.
      let state = "";
      if (code > -200 || code < -299) {
        try {
          const detail = targetURL(url) || direct;
          const rows = detail
            ? [await byURL(detail)]
            : await publicBooks(source, query);
          if (!alive() || epoch !== ticket) return;
          if (rows.length) {
            finish(rows);
            return;
          }
          state = "未返回公开书目";
        } catch (error) {
          state = error?.state || "";
        }
      }
      if (!alive() || epoch !== ticket) return;
      const choice = await dialog
        .showMessageBox(win, {
          message: state ? name + state : "未能打开检索页面，请检查网络",
          buttons: ["取消", "在浏览器中打开"],
          defaultId: 0,
          cancelId: 0,
        })
        .catch(() => null);
      if (!alive() || epoch !== ticket) return;
      if (choice?.response !== 1) {
        finish(null);
        return;
      }
      // Only the original, validated catalog URL may be opened by a user click.
      try {
        await shell.openExternal(entry);
        if (alive() && epoch === ticket) finish(null);
      } catch {}
    }, 800);
  }
  win.on("closed", invalidate);
  let ready = false,
    reading = false;
  function selectable() {
    if (!ready || reading || !alive() || failedURL || lastStatus >= 400)
      return false;
    const url = wc.getURL();
    return ok(url) && !!targetURL(url);
  }
  function updateBar() {
    if (mac && alive() && !win.webContents.isDestroyed())
      win.webContents.send(
        "picker:state",
        selectable(),
        wc.navigationHistory.canGoBack(),
      );
  }

  wc.on("did-start-navigation", (event, url, same, main) => {
    if (!(event.isMainFrame ?? main) || (event.isSameDocument ?? same)) return;
    invalidate();
    failedURL = "";
    lastStatus = 0;
    ready = false;
    updateBar();
  });
  wc.on("did-navigate", (_, url, status) => {
    lastStatus = status;
    if (status >= 500) {
      failure(url, status);
      return;
    }
    if (status > 0) {
      attempt = 0;
      failedURL = "";
      invalidate();
    }
  });
  wc.on("did-fail-load", (_, code, _message, url, main) => {
    if (main && code !== -3) failure(url, code);
  });
  wc.on("did-stop-loading", () => {
    updateBar();
    if (failedURL && alive() && lastStatus !== 200)
      failure(failedURL, failedCode);
  });
  let finish;
  return new Promise((resolve) => {
    let hit = null;
    finish = (value) => {
      if (win.isDestroyed()) return;
      hit = value;
      win.destroy();
    };
    win.on("closed", () => resolve(hit));
    async function read() {
      if (reading || !alive()) return;
      reading = true;
      updateBar();
      try {
        const url = wc.getURL();
        if (!ok(url) || !targetURL(url))
          throw Error("请先打开一本书的详情页，再点击「选取」。");
        const ticket = epoch;
        const check = () => {
          if (!alive() || wc.getURL() !== url || ticket !== epoch)
            throw Error("页面发生变化，请重新选择。");
        };
        for (let attempt = 0; attempt < 2; attempt++) {
          const snippet = await selectedMetadata(url);
          check();
          if (snippet) {
            try {
              const record = fromBookPage(snippet, url);
              if (record.people?.length || record.publisher || record.year) {
                finish(record);
                return;
              }
            } catch {
              /* Dynamic catalogs may populate the byline after the title. */
            }
          }
          if (attempt || !wc.isLoading()) break;
          await new Promise((resolve) => setTimeout(resolve, 160));
          check();
        }
        // Pages with an unusual template retain the full document fallback.
        const fallback = await selectedMetadata(url, true);
        check();
        const html =
          fallback ||
          (await wc.executeJavaScriptInIsolatedWorld(1001, [
            { code: "document.documentElement.outerHTML.slice(0,5000000)" },
          ]));
        check();
        finish(fromBookPage(html, url));
      } catch (e) {
        if (!win.isDestroyed())
          dialog.showMessageBox(win, {
            type: "info",
            message: e.message,
            buttons: ["知道了"],
          });
      } finally {
        reading = false;
        updateBar();
      }
    }
    function back() {
      if (alive() && wc.navigationHistory.canGoBack())
        wc.navigationHistory.goBack();
    }
    function refresh() {
      if (!alive()) return;
      if (!ok(wc.getURL())) return navigate(entry);
      invalidate();
      attempt = 0;
      failedURL = "";
      wc.reload();
    }
    function start() {
      prepare().then(() => {
        if (!epoch) navigate(entry);
      });
    }
    if (!mac) {
      win.setMenu(
        Menu.buildFromTemplate([
          { label: "选取", click: read },
          { label: "返回", click: back },
          { label: "刷新", click: refresh },
          { label: "取消", click: () => win.close() },
        ]),
      );
      start();
      return;
    }

    const bar = win.webContents;
    const file = path.join(__dirname, "picker-bar.html");
    const barURL = pathToFileURL(file).href;
    const cancel = () => finish(null);
    function select() {
      if (selectable()) void read();
    }
    bar.setWindowOpenHandler(() => ({ action: "deny" }));
    bar.on("will-navigate", (event) => event.preventDefault());
    bar.ipc.on("picker:action", (event, action) => {
      if (
        event.senderFrame !== bar.mainFrame ||
        event.senderFrame?.url !== barURL
      )
        return;
      if (action === "select") select();
      else if (action === "cancel") cancel();
      else if (action === "refresh") refresh();
      else if (action === "back") back();
    });
    for (const contents of [bar, wc]) {
      contents.on("before-input-event", (event, key) => {
        if (
          key.type !== "keyDown" ||
          key.isComposing ||
          key.shift ||
          key.alt ||
          key.control
        )
          return;
        const command = key.meta && key.key.toLowerCase();
        if ((!key.meta && key.key === "Escape") || command === "w") {
          event.preventDefault();
          cancel();
        } else if (command === "enter" || command === "r") {
          event.preventDefault();
          if (!key.isAutoRepeat) command === "enter" ? select() : refresh();
        }
      });
    }
    wc.on("dom-ready", () => {
      ready = true;
      updateBar();
    });
    wc.on("did-navigate-in-page", updateBar);
    wc.on("render-process-gone", () => {
      ready = false;
      updateBar();
    });
    // A broken toolbar must never leave the owner blocked by an empty sheet.
    bar.on("preload-error", cancel);
    bar.on("render-process-gone", cancel);
    win.loadFile(file).then(() => {
      if (!alive()) return;
      win.show();
      start();
    }, cancel);
  });
}
module.exports = { pickBook };
