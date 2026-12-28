import { complete, checkDeepSeek } from "./completion";
import { findEvidence } from "./evidence";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { feedText, limit } from "./feedCodec";
import { byURL, publicBooks } from "./sources";
import { POST as lookup } from "./lookup";
import { POST as zotero } from "./zotero";
import { ocr } from "./ocr";
export { ocrMaxBytes, ocrSizeMessage } from "./ocr";
export async function service(
  action: string,
  p: any,
  transport?: (url: string, options: RequestInit) => Promise<Response>,
  signal?: AbortSignal,
  progress?: (text: string) => void,
) {
  if (action === "checkDeepSeek") return checkDeepSeek(p, transport);
  if (action === "researchSearch") return findEvidence(p, transport, signal);
  if (action === "bookSearch")
    return publicBooks(p.source, p.title, p.year, transport);
  if (action === "bookPage") return byURL(p.url, transport);
  if (action === "lookup" || action === "zotero") {
    const req = new Request("https://bibliotheca.invalid/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(p),
    });
    const res = await (action === "lookup"
      ? lookup(req, transport)
      : zotero(req));
    return res.json();
  }
  if (action === "ocr") return ocr(p);
  if (action === "feedFilter") {
    if (
      typeof p.pattern !== "string" ||
      p.pattern.length > 512 ||
      (p.split !== undefined &&
        (typeof p.split !== "string" || p.split.length > 512)) ||
      !Array.isArray(p.rows) ||
      p.rows.some((v: unknown) => typeof v !== "string")
    )
      throw Error("正则表达式无效");
    return new Promise((resolve, reject) => {
      const w = new Worker(join(__dirname, "filter.cjs"), { workerData: p });
      const timer = setTimeout(() => {
        void w.terminate();
        reject(Error("筛选超时，请简化正则表达式"));
      }, 1800);
      w.once("message", ({ hits, error }) => {
        clearTimeout(timer);
        if (error) reject(Error(error));
        else resolve(hits);
      });
      w.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      w.once("exit", () => {
        clearTimeout(timer);
        reject(Error("筛选已中断"));
      });
    });
  }
  if (action === "feed") {
    async function download(
      get: (url: string, options: RequestInit) => Promise<Response>,
    ) {
      let u = new URL(p.url);
      for (let i = 0; i < 6; i++) {
        if (u.protocol !== "https:" || u.username || u.password)
          throw Error("需要 HTTPS 订阅地址");
        const r = await get(u.href, {
          credentials: "omit",
          redirect: "manual",
          signal: AbortSignal.timeout(16000),
          headers: {
            Accept:
              "application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.5",
          },
        });
        if (r.status >= 300 && r.status < 400 && r.headers.has("location")) {
          u = new URL(r.headers.get("location")!, u);
          await r.body?.cancel();
          continue;
        }
        if (!r.ok || !r.body) throw Error("HTTP " + r.status);
        const reader = r.body.getReader(),
          parts: Uint8Array[] = [];
        let total = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > limit) {
            await reader.cancel();
            throw Error("订阅源超过 12 MB");
          }
          parts.push(value);
        }
        const xml = feedText(
          Buffer.concat(parts),
          r.headers.get("Content-Type") || "",
        );
        if (/^\s*(?:<!doctype\s+html[^>]*>\s*)?<html\b/i.test(xml))
          throw Error("站点返回了网页，未收到 RSS 或 Atom");
        if (!xml.trim()) throw Error("订阅源返回了空内容");
        return xml;
      }
      throw Error("重定向次数过多");
    }
    try {
      return await download(transport || fetch);
    } catch (error: any) {
      if (
        !transport ||
        /HTTPS|超过|HTTP (?:401|403|404|429)/i.test(error.message)
      )
        throw error;
      try {
        return await download(fetch);
      } catch (second: any) {
        throw /^HTTP [1-5]/.test(second.message) ? second : error;
      }
    }
  }
  if (action === "ai") return complete(p, transport, signal, progress);
  throw Error("未知服务");
}
