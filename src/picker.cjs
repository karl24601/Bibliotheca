const { BrowserWindow, Menu, session, dialog, shell } = require("electron");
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
  const win = new BrowserWindow({
    parent: owner,
    modal: true,
    width: 1080,
    height: 800,
    autoHideMenuBar: false,
    title: name,
    icon: require("node:path").join(
      __dirname,
      process.platform === "win32" ? "icon.ico" : "icon.png",
    ),
    webPreferences: {
      session: ephemeral,
      preload: require("node:path").join(__dirname, "picker-preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      devTools: false,
      webSecurity: true,
    },
  });
  const wc = win.webContents;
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
  wc.on("did-start-navigation", (event, url, same, main) => {
    if (!(event.isMainFrame ?? main) || (event.isSameDocument ?? same)) return;
    invalidate();
    failedURL = "";
    lastStatus = 0;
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
    if (failedURL && alive() && lastStatus !== 200)
      failure(failedURL, failedCode);
  });
  let finish;
  return new Promise((resolve) => {
    let hit = null,
      reading = false;
    finish = (value) => {
      hit = value;
      if (alive()) win.destroy();
    };
    win.on("closed", () => resolve(hit));
    async function read() {
      if (reading || win.isDestroyed()) return;
      reading = true;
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
      }
    }
    win.setMenu(
      Menu.buildFromTemplate([
        {
          label: "选取",
          click: read,
        },
        {
          label: "返回",
          click: () => {
            if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
          },
        },
        {
          label: "刷新",
          click: () => {
            if (!alive()) return;
            if (!ok(wc.getURL())) return navigate(entry);
            invalidate();
            attempt = 0;
            failedURL = "";
            wc.reload();
          },
        },
        { label: "取消", click: () => win.close() },
      ]),
    );
    prepare().then(() => {
      if (!epoch) navigate(entry);
    });
  });
}
module.exports = { pickBook };
