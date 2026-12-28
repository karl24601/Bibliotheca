"use strict";
const jsonType = { "Content-Type": "application/json" };
const limit = 100 * 1024 * 1024;
const nameOK = (name) =>
  typeof name === "string" &&
  /^Bibliotheca-[^\\/:*?"<>|\x00-\x1f]{1,180}\.json$/u.test(name);
function secure(url, origin) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw Error("请检查服务器地址。");
  }
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.hash ||
    (origin && u.origin !== origin)
  )
    throw Error("请使用有效的 HTTPS 地址。");
  return u;
}
function transport(options) {
  const { signal, send } = options;
  async function request(url, opt = {}, allowed = [], max = 8 * 1024 * 1024) {
    const href = secure(url).href;
    const timeout = AbortSignal.timeout(180000);
    try {
      const r = await send(href, {
        ...opt,
        redirect: "error",
        credentials: "omit",
        signal: AbortSignal.any([signal, timeout]),
      });
      if (!r.ok && !allowed.includes(r.status)) {
        await r.body?.cancel();
        const reason = {
          401: "授权已失效，请重新连接。",
          403: "访问被拒绝，请检查权限。",
          404: "找不到网络备份目录或文件。",
          507: "网络存储空间不足。",
          429: "请求过于频繁，请稍后再试。",
        }[r.status];
        throw new RemoteError(
          reason || "网络备份请求失败（HTTP " + r.status + "）。",
        );
      }
      const reader = r.body?.getReader(),
        chunks = [];
      let size = 0;
      if (reader)
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > max) {
            await reader.cancel();
            throw new RemoteError("网络备份数据超出大小限制。");
          }
          chunks.push(value);
        }
      return {
        status: r.status,
        headers: r.headers,
        bytes: Buffer.concat(chunks),
      };
    } catch (e) {
      if (e instanceof RemoteError) throw e;
      throw Error(
        signal.aborted
          ? "已取消。"
          : timeout.aborted
            ? "网络备份超时，请重试。"
            : "无法连接网络备份服务，请检查网络或服务器地址。",
      );
    }
  }
  class RemoteError extends Error {}
  return { request };
}
function davConfig({ server, account, password }) {
  const u = secure(server);
  if (
    u.search ||
    !account?.trim() ||
    /[:\r\n]/.test(account) ||
    !password ||
    /[\r\n]/.test(password)
  )
    throw Error("请检查 WebDAV 地址、账号和密码。");
  return {
    provider: "webdav",
    server: u.href.replace(/\/?$/, "/") + "Bibliotheca/",
    account: account.trim(),
    password,
  };
}
function dav({ server, account, password }, { request }) {
  const headers = {
    Authorization:
      "Basic " + Buffer.from(account + ":" + password).toString("base64"),
  };
  const prop = (depth, allowed) =>
    request(
      server,
      {
        method: "PROPFIND",
        headers: {
          ...headers,
          Depth: depth,
          "Content-Type": "application/xml; charset=utf-8",
        },
        body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>',
      },
      allowed,
    );
  function check(r) {
    const s = r.bytes.toString();
    if (
      r.status !== 207 ||
      !/<(?:[\w.-]+:)?multistatus\b/i.test(s) ||
      !/<(?:[\w.-]+:)?collection\b/i.test(s)
    )
      throw Error("该地址没有返回 WebDAV 文件夹。");
    return s;
  }
  return {
    async setup() {
      let r = await prop("0", [404]);
      if (r.status === 404) {
        await request(server, { method: "MKCOL", headers }, [405]);
        r = await prop("0");
      }
      check(r);
    },
    async list() {
      const xml = check(await prop("1"));
      const files = new Map();
      for (const m of xml.matchAll(/<(?:[\w.-]+:)?href\b[^>]*>([^<]+)<\//gi)) {
        try {
          const link = new URL(m[1].trim().replaceAll("&amp;", "&"), server);
          const name = decodeURIComponent(link.pathname.split("/").pop());
          if (nameOK(name)) files.set(name, { name, id: name });
        } catch {}
      }
      return [...files.values()];
    },
    async upload(name, body) {
      await request(server + encodeURIComponent(name), {
        method: "PUT",
        headers: { ...headers, ...jsonType, "If-None-Match": "*" },
        body,
      });
      return name;
    },
    async read(name) {
      if (!nameOK(name)) throw Error("备份名称无效。");
      return (
        await request(server + encodeURIComponent(name), { headers }, [], limit)
      ).bytes;
    },
  };
}
const remote = dav;
module.exports = { remote, transport, limit, davConfig, nameOK };
