import { retryAfter } from "./retry";
import { officialDeepSeek, apiKey } from "./completion";
import { openLibrary, researchWorks } from "./lookup";
import { publicBooks, targetURL } from "./sources";
import { norm, unknown } from "./model";

type Provider = "DeepSeek 网页搜索" | "Crossref" | "Open Library" | "豆瓣读书";
type Transport = (url: string, options: RequestInit) => Promise<Response>;
type Term = { title: string; author: string; year: string };
export type Evidence = {
  编号: string;
  数据源: Provider | "模型回答";
  标题: string;
  作者: string;
  年份: string;
  出版社: string;
  语言: string;
  版次: string;
  丛书: string;
  其他责任者: string;
  文献类型: string;
  载体: string;
  摘要: string;
  链接: string;
};
export type SearchBatch = {
  sources: Evidence[];
  failed: string[];
  empty: Provider[];
  searched: number;
  total: number;
};
const clean = (value: unknown, len = 220) =>
  typeof value === "string"
    ? value
        .slice(0, 6000)
        .replace(/<[^>]*>/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&(?:quot|apos|nbsp);/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, len)
    : "";
function document(provider: Provider, row: any): Evidence | null {
  const url = clean(row.source, 900);
  const href =
    provider === "Crossref"
      ? /^https:\/\/doi\.org\/10\.\d{4,9}\/\S+$/i.test(url)
        ? url
        : ""
      : targetURL(url);
  const title = clean(row.title, 340);
  if (!href || !norm(title)) return null;
  return {
    编号: "",
    数据源: provider,
    标题: title,
    作者: clean(row.author),
    年份: clean(row.year, 8),
    出版社: clean(provider === "Crossref" ? row.press : row.publisher),
    语言: row.language === unknown ? "" : clean(row.language),
    版次: clean(row.edition),
    丛书: clean(row.series),
    其他责任者: clean(row.credit),
    文献类型: clean(row.kind) || (provider === "Crossref" ? "" : "图书"),
    载体: clean(row.journal),
    摘要: clean(row.abstract, 850),
    链接: href,
  };
}
const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
const chinese = (s: string) => /[\u3400-\u9fff]/.test(s);
const doubanCache = new Map<string, { until: number; rows: any[] }>();
let nextDouban = 0;
let doubanPause: { until: number; state: string } | undefined;
async function chineseBooks(
  word: string,
  transport: Transport,
  alternate: boolean,
  deadline: number,
) {
  const existing = doubanCache.get(word);
  if (existing && Date.now() < existing.until) return existing.rows;
  while (nextDouban > Date.now()) await wait(nextDouban - Date.now());
  if (doubanPause && Date.now() < doubanPause.until)
    throw Object.assign(Error(), { state: doubanPause.state });
  if (deadline - Date.now() < 3500)
    throw Object.assign(Error(), { name: "TimeoutError" });
  nextDouban = Date.now() + 1600;
  try {
    const rows = await publicBooks(
      "douban",
      word,
      "",
      transport,
      alternate ? "alternate" : "primary",
    );
    if (doubanCache.size >= 40)
      doubanCache.delete(doubanCache.keys().next().value!);
    doubanCache.set(word, {
      until: Date.now() + (rows.length ? 600000 : 60000),
      rows,
    });
    return rows;
  } catch (e: any) {
    if (
      e?.delay > 0 ||
      ["暂时限制访问", "需要访问验证", "需要登录"].includes(e?.state)
    ) {
      const state = e.state || "暂时限制访问";
      doubanPause = {
        state,
        until: Date.now() + Math.max(1600, e.delay || 60000),
      };
      throw Object.assign(Error(), { state });
    }
    throw e;
  }
}

// Only publication details can become search terms. Neither credentials, notes,
// prompts nor arbitrary URLs from the catalogue enter these requests.
export async function findEvidence(
  input: {
    scope: string;
    items: Term[];
    catalog?: boolean;
    follow?: boolean;
    booksOnly?: boolean;
    web?: { target: string; token: string };
  },
  transport: Transport = fetch,
  cancel?: AbortSignal,
): Promise<SearchBatch> {
  cancel?.throwIfAborted();
  if (!Array.isArray(input.items)) throw Error("缺少研究书目。");
  const terms = new Map<string, Term>();
  for (const item of input.items) {
    const title = clean(item.title, 225),
      author = clean(item.author, 95),
      year = /^\d{4}$/.test(item.year) ? item.year : "";
    if (!title) continue;
    const key = norm(title) + "|" + norm(author);
    if (!terms.has(key)) terms.set(key, { title, author, year });
  }
  const all = [...terms.values()],
    scope = clean(input.scope, 120);
  const attempted = new Set<Provider>();
  const failed = new Map<Provider, string>(),
    seen = new Set<Term>(),
    pool = new Map<string, Evidence>();
  const deadline = Date.now() + 26000;
  function reason(error: any) {
    const state = error?.state;
    if (
      ["需要登录", "需要访问验证", "暂时限制访问", "未返回公开书目"].includes(
        state,
      )
    )
      return state;
    const message = String(error?.message || "");
    if (message.includes("受限") || error?.status === 429)
      return "暂时限制访问";
    if (
      error?.name === "TimeoutError" ||
      error?.name === "AbortError" ||
      message.includes("超时")
    )
      return "连接超时";
    const code = Number(error?.status || message.match(/HTTP (\d{3})/)?.[1]);
    if (code >= 400 && code < 600) return "返回 HTTP " + code;
    return "未能获取检索结果";
  }
  // Each service has its own queue. Keep the same end time on retries.
  const limit = AbortSignal.timeout(26000);
  const bound = cancel ? AbortSignal.any([limit, cancel]) : limit;
  const send: Transport = async (url, options) => {
    bound.throwIfAborted();
    return transport(url, {
      ...options,
      signal: options.signal ? AbortSignal.any([bound, options.signal]) : bound,
    });
  };
  async function lookup(provider: Provider, query: string, entry: Term | null) {
    for (let attempt = 0; ; attempt++) {
      try {
        if (provider === "Open Library")
          return await openLibrary(query, send, deadline);
        if (provider === "Crossref")
          return await researchWorks(
            query,
            send,
            entry ||
              (input.booksOnly ? { title: query, author: "" } : undefined),
          );
        return await chineseBooks(query, send, attempt > 0, deadline);
      } catch (error: any) {
        const pause = provider === "豆瓣读书" ? 1500 : 700;
        if (
          provider === "Open Library" ||
          attempt ||
          error?.state ||
          error?.retry === false ||
          Date.now() + pause + 5000 >= deadline ||
          bound.aborted
        )
          throw error;
        await wait(pause);
      }
    }
  }
  const titles = new Set(all.map((v) => norm(v.title)));
  const queue = all.slice(0, 24);
  async function run(provider: Provider, entries: (Term | string)[]) {
    const requested = new Set<string>();
    let failures = 0,
      budget = 5000;
    for (const item of entries) {
      if (bound.aborted || Date.now() + budget >= deadline || failures >= 2)
        break;
      const entry = typeof item === "string" ? null : item;
      const query =
        typeof item === "string"
          ? item
          : provider === "Crossref"
            ? [item.title, item.author, item.year].filter(Boolean).join(" ")
            : item.title;
      if (!query || requested.has(query.toLowerCase())) continue;
      requested.add(query.toLowerCase());
      attempted.add(provider);
      const started = Date.now();
      if (entry) seen.add(entry);
      try {
        const rows = await lookup(provider, query, entry);
        const docs = rows
          .map((r) => document(provider, r))
          .filter((r): r is Evidence => !!r);
        if (entry)
          docs.sort(
            (a, b) =>
              Number(norm(b.标题) === norm(entry.title)) -
                Number(norm(a.标题) === norm(entry.title)) ||
              Number(!!b.摘要) - Number(!!a.摘要),
          );
        for (const doc of docs.slice(0, entry ? 3 : 6)) {
          if (
            !pool.has(doc.链接) ||
            pool.get(doc.链接)?.数据源 === "DeepSeek 网页搜索"
          )
            pool.set(doc.链接, doc);
        }
        failures = 0;
      } catch (error) {
        const cause = reason(error);
        failed.set(provider, cause);
        if (/登录|验证|限制访问|未返回公开书目|HTTP (?:401|403)/.test(cause))
          break;
        failures++;
      } finally {
        // Skip new work when a response at this service's recent speed would be cut off.
        budget = Math.min(17000, Math.max(5000, Date.now() - started + 500));
      }
    }
  }
  // Alternate broad and exact searches, with a separate limit for each public service.
  const cross: (string | Term)[] = [...queue];
  if (scope) cross.splice(1, 0, scope);
  const related = all.find((t) => !chinese(t.title)) || all[0];
  if (related && !input.follow)
    cross.splice(3, 0, related.title + " book review");
  const cn: (string | Term)[] = queue
    .filter((t) => chinese(t.title))
    .slice(0, 4);
  const books: (string | Term)[] = queue
    .filter((t) => !chinese(t.title))
    .slice(0, 7);
  // Keep Chinese titles covered even when the public Douban listing is unavailable.
  if (cn.length) books.splice(1, 0, cn[0]);
  books.push(...cn.slice(1));
  books.splice(7);
  if (scope) (chinese(scope) ? cn : books).splice(1, 0, scope);
  if (scope && input.follow && chinese(scope)) books.push(scope);
  async function webSearch() {
    const config = input.web;
    if (
      !config ||
      !officialDeepSeek(config.target) ||
      !config.token.trim() ||
      (!all.length && !(input.follow && scope))
    )
      return;
    const provider = "DeepSeek 网页搜索";
    attempted.add(provider);
    try {
      // Only repeat an explicitly unsuccessful transient HTTP response. A missing
      // response might mean a billed search already succeeded, so never replay it.
      const query = (
        input.follow
          ? [
              scope,
              input.booksOnly &&
              all[0] &&
              !norm(scope).includes(norm(all[0].title))
                ? all[0].title
                : "",
              input.booksOnly ? "图书 书目" : "",
            ]
          : [scope, all[0].title, all[0].author, "学术 书评 出版社"]
      )
        .filter(Boolean)
        .join(" ");
      const request = () =>
        send("https://api.deepseek.com/v1/tools/search", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + apiKey(config.token),
          },
          credentials: "omit",
          redirect: "error",
          signal: AbortSignal.timeout(18000),
          body: JSON.stringify({ query, count: 5, need_content: false }),
        });
      let res = await request();
      if (res.status === 408 || res.status === 429 || res.status >= 500) {
        const pause = Math.max(
          res.status === 429 ? 2000 : 1100,
          retryAfter(res),
        );
        if (Date.now() + pause + 5000 < deadline && pause <= 5000) {
          void res.body?.cancel().catch(() => {});
          await wait(pause);
          if (!bound.aborted) res = await request();
        }
      }
      if (!res.ok) {
        void res.body?.cancel().catch(() => {});
        throw Object.assign(Error(), { status: res.status });
      }
      const { results } = await res.json();
      if (!Array.isArray(results)) throw Error();
      for (const row of results.slice(0, 5)) {
        const title = clean(row?.title, 340),
          url = clean(row?.url, 900);
        if (!title || !URL.canParse(url)) continue;
        const u = new URL(url);
        if (
          u.protocol !== "https:" ||
          u.username ||
          u.password ||
          pool.has(u.href)
        )
          continue;
        // A catalogue permalink plus the matching page title identifies a book.
        // Never extract edition, year or author from a search snippet.
        const permalink = input.booksOnly ? targetURL(u.href) : "";
        const match =
          permalink &&
          all.find(
            (t) =>
              norm(t.title) ===
              norm(
                title.replace(
                  /\s*(?:\(豆瓣\)|（豆瓣）|\|\s*(?:Open Library|WorldCat(?:\.org)?))\s*$/i,
                  "",
                ),
              ),
          );
        const link = match ? permalink : u.href;
        if (pool.has(link)) continue;
        pool.set(link, {
          编号: "",
          标题: match ? match.title : title,
          链接: link,
          数据源: provider,
          摘要: clean(row.summary || row.snippet, 650),
          作者: "",
          年份: "",
          出版社: "",
          语言: "",
          版次: "",
          丛书: "",
          其他责任者: "",
          文献类型: match ? "图书" : "",
          载体: "",
        });
      }
    } catch (error) {
      failed.set(provider, reason(error));
    }
  }
  await Promise.all([
    webSearch(),
    ...(input.catalog === false
      ? []
      : [
          run("Crossref", cross),
          run("Open Library", books),
          run("豆瓣读书", cn),
        ]),
  ]);
  cancel?.throwIfAborted();
  // Prefer different works before taking extra versions of the same title.
  const best = new Set<string>(),
    ranked = [...pool.values()]
      .map((doc) => {
        const key = norm(doc.标题);
        const score =
          (doc.数据源 === "DeepSeek 网页搜索" ? 20 : 0) +
          (best.has(key) ? 0 : 8) +
          (titles.has(key) ? 4 : 0) +
          (doc.摘要 ? 2 : 0) +
          (/^(?:图书|book|monograph|edited-book|reference-book)$/i.test(
            doc.文献类型,
          )
            ? 3
            : 0) +
          (doc.作者 ? 1 : 0);
        best.add(key);
        return { doc, score };
      })
      .sort((a, b) => b.score - a.score);
  const sources = ranked
    .slice(0, 42)
    .map(({ doc }, i) => ({ ...doc, 编号: "S" + (i + 1) }));
  return {
    sources,
    empty: [...attempted].filter(
      (name) => ![...pool.values()].some((doc) => doc.数据源 === name),
    ),
    failed: [...failed].map(
      ([name, reason]) =>
        name +
        (sources.some((x) => x.数据源 === name) ? " 部分查询" : " ") +
        reason,
    ),
    searched: seen.size,
    total: all.length,
  };
}
