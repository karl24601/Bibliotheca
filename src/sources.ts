import { retryAfter } from "./retry";
import {
  detectLanguage,
  catalogPeople,
  creditText,
  editionNumber,
} from "./model";
export function targetURL(s: string) {
  let url: URL;
  try {
    url = new URL(s.trim());
  } catch {
    return "";
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port)
    return "";
  if (
    ["book.duxiu.com", "www.duxiu.com"].includes(url.hostname) &&
    /^\/(?:views\/specific\/\d+\/)?(?:bookDetail|bookDistribute|bookDetailView|detail)\.jsp$/i.test(
      url.pathname,
    ) &&
    /(?:dxNumber|ssid|bookId)=/i.test(url.search)
  ) {
    url.hash = "";
    return url.href;
  }
  if (
    ["goodreads.com", "www.goodreads.com"].includes(url.hostname) &&
    /^\/book\/show\/\d+(?:[.-][^/]*)?\/?$/.test(url.pathname)
  )
    return "https://www.goodreads.com" + url.pathname;
  if (
    url.hostname === "openlibrary.org" &&
    /^\/(?:works\/OL\d+W|books\/OL\d+M)(?:\/[^/]*)?\/?$/.test(url.pathname)
  )
    return url.origin + url.pathname;
  const db = url.pathname.match(/^\/subject\/(\d+)\/?$/);
  if (db && url.hostname === "book.douban.com")
    return "https://book.douban.com/subject/" + db[1] + "/";
  if (
    ["search.worldcat.org", "www.worldcat.org", "worldcat.org"].includes(
      url.hostname,
    )
  ) {
    const id = url.pathname.match(/\/(?:title|oclc)\/(\d+)\/?$/i);
    if (id) return "https://search.worldcat.org/title/" + id[1];
  }
  return "";
}
export function bookSource(link: string) {
  const url = targetURL(link);
  if (!url) return "";
  const host = new URL(url).hostname;
  if (host.endsWith(".duxiu.com")) return "duxiu";
  if (host.endsWith(".goodreads.com")) return "goodreads";
  if (host === "openlibrary.org") return "openlibrary";
  if (host === "book.douban.com") return "douban";
  return "worldcat";
}
export function searchURL(source: string, query: string) {
  const q = encodeURIComponent(query.trim());
  if (source === "douban")
    return "https://search.douban.com/book/subject_search?search_text=" + q;
  if (source === "worldcat") return "https://search.worldcat.org/search?q=" + q;
  if (source === "duxiu")
    return (
      "https://book.duxiu.com/search?channel=search&sw=" +
      q +
      "&ecode=utf-8&Field=all"
    );
  if (source === "goodreads")
    return "https://www.goodreads.com/search?q=" + q + "&search_type=books";
  if (source === "openlibrary") return "https://openlibrary.org/search?q=" + q;
  throw Error("不支持该检索来源。");
}
function clean(s: string) {
  return String(s || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, code: string) => {
      const n = /^x/i.test(code) ? parseInt(code.slice(1), 16) : +code;
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replace(/\s+/g, " ")
    .trim();
}
const str = (s: any) =>
  Array.isArray(s)
    ? s
        .map((x: any) =>
          clean(x?.name || x?.text || (typeof x === "object" ? "" : x)),
        )
        .filter(Boolean)
        .join("、")
    : clean(s?.text || s?.name || (typeof s === "object" ? "" : s));
function bookCredits(rows: [string, string][]) {
  const list = rows.flatMap(([role, text]) =>
    catalogPeople(text).map(({ name }) => ({ role, name })),
  );
  if (list.some((p) => /[,，]/.test(p.name))) return creditText(list);
  return rows
    .filter(([, s]) => s)
    .map(([role, text]) => role + "：" + text.replace(/\s*\/\s*/g, "、"))
    .join("；");
}
function duxiu(html: string, source: string) {
  const page = html
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/(?:li|p|tr|div|dd|dt|h[1-6])>|<br\s*\/?>/gi, "\n")
    .split("\n")
    .map(clean)
    .filter(Boolean);
  const field = (key: string) => {
    for (const [i, line] of page.entries()) {
      const m = line.match(
        /^(?:【|\[)?\s*([^【】\[\]:：]{1,12}?)\s*(?:】|\]|:|：)\s*(.*)/,
      );
      if (m && key.split("|").includes(m[1].replace(/\s/g, "")))
        return (m[2] || page[i + 1] || "").replace(/^[：:]\s*/, "").trim();
    }
    return "";
  };
  const title = (
    field("书名|题名|图书名称") ||
    clean(html.match(/<h[12]\b[^>]*>([\s\S]*?)<\/h[12]>/i)?.[1] || "") ||
    clean(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "").split(
      /[_-]读秀/,
    )[0]
  ).replace(/^《|》$/g, "");
  const author = field("作者|责任者|著者|编著者|主编"),
    pub = field("出版社|出版者|出版发行|出版项|出版信息"),
    year =
      (field("出版日期|出版时间|出版年|出版年月") || pub).match(
        /[12]\d{3}/,
      )?.[0] || "";
  if (!title || (!author && !pub)) throw Error("未读到读秀图书详情。");
  const names = author.split(/[;；]/),
    credit: [string, string][] = [],
    people: ReturnType<typeof catalogPeople> = [];
  for (let raw of names) {
    raw = raw.replace(/[，,]$/, "").trim();
    const mark =
      raw.match(/(翻译|译|校对|注释|校|注|主编|编著|著|编)$/)?.[0] || "";
    const name = raw.slice(0, raw.length - mark.length).trim();
    const role = mark.includes("译")
      ? "译者"
      : mark.startsWith("校")
        ? "校对者"
        : mark.startsWith("注")
          ? "注释者"
          : "";
    if (role) credit.push([role, name]);
    else
      people.push(
        ...catalogPeople(name, names.length > 1).map((p) => ({
          ...p,
          role: mark.includes("编") ? ("编" as const) : ("著" as const),
        })),
      );
  }
  const publisher = pub
    .replace(/^.*?[：:]\s*/, "")
    .replace(/[,，\s]+[12]\d{3}.*/, "")
    .trim();
  const edition = editionNumber(
    field("版次|版本") ||
      title.match(/第\s*[\d一二三四五六七八九十]+\s*版/)?.[0],
  );
  return {
    source,
    title: title.replace(/\s*第\s*\d+\s*版$/, ""),
    author: people.map((p) => p.name).join("、"),
    people,
    series: field("丛书|丛书名"),
    credit: bookCredits(credit),
    year,
    publisher,
    edition,
    language: detectLanguage(title, publisher, field("语言|语种")),
  };
}
export function fromBookPage(html: string, url: string) {
  const source = targetURL(url);
  if (!source) throw Error("请先选择单本图书的详情页。");
  if (new URL(source).hostname.endsWith(".duxiu.com"))
    return duxiu(html, source);
  const goodreads = source.includes("goodreads.com/"),
    ol = source.includes("openlibrary.org/");
  let record: any = {},
    ld: any = {};
  for (const [, attrs, json] of html.matchAll(
    /<script\b([^>]+)>([\s\S]*?)<\/script>/gi,
  )) {
    if (!/application\/ld\+json|__NEXT_DATA__/i.test(attrs)) continue;
    try {
      const data = JSON.parse(json);
      if (data?.props?.pageProps?.record) record = data.props.pageProps.record;
      const x =
        data.dataFeedElement?.[0] ||
        data["@graph"]?.find((o: any) => o["@type"] === "Book") ||
        data;
      const entry = Array.isArray(x)
        ? x.find((o) => o?.["@type"] === "Book")
        : x;
      if (entry?.["@type"] === "Book") ld = entry;
    } catch {}
  }
  const book = ld.workExample?.[0] || ld,
    info = (
      html.match(/<div\s+id=["']info["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || ""
    )
      .split(/<br\s*\/?>/i)
      .map(clean);
  const value = (k: string) =>
    info
      .find((s) => new RegExp("^(" + k + ")\\s*[:：]").test(s))
      ?.replace(/^[^:：]*[:：]\s*/, "") || "";
  const title = clean(
    record.title ||
      ld.name ||
      html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ||
      "",
  );
  if (
    !title ||
    (!Object.keys(record).length &&
      !ld.name &&
      !(ol && /itemprop=["\']author|class=["\']work-title/i.test(html)) &&
      !(goodreads && /ContributorLink__name/.test(html)) &&
      !info.some((t) => t.includes("出版社")))
  )
    throw Error("此页面没有可识别的公开书目。可改用标题检索或粘贴引文。");
  const author = (
    value("作者") ||
    str(ld.author?.name || ld.author) ||
    str(record.creator) ||
    (goodreads || ol
      ? Array.from(
          html.matchAll(
            /<(?:a|span)\b[^>]*(?:itemprop=["']author["']|class=["'][^"']*ContributorLink__name[^"']*["'])[^>]*>([\s\S]*?)<\/(?:a|span)>/gi,
          ),
        )
          .map((m) => clean(m[1]))
          .filter(Boolean)
          .filter((x, i, a) => a.indexOf(x) === i)
          .join("、")
      : "")
  ).replace(/\s*\/\s*/g, "、");
  const year =
    String(
      value("出版年|出版时间") ||
        record.publicationDate ||
        book.datePublished ||
        (ol || goodreads
          ? clean(
              html.match(
                /<(?:span|p|div)[^>]+(?:itemprop=["']datePublished|data-testid=["']publicationInfo)[^>]*>([\s\S]*?)<\//i,
              )?.[1] || "",
            )
          : "") ||
        "",
    ).match(/[12]\d{3}/)?.[0] || "";
  const edition =
    value("版次|版本") ||
    str(record.edition || book.bookEdition) ||
    clean(html.match(/<h1\b[^>]*>([\s\S]+?)<\/h1>/)?.[1] || "").match(
      /第\s*[\d一二三四五六七八九十]+\s*版/,
    )?.[0] ||
    "";
  const publisher =
    value("出版社") ||
    str(record.publisherName || record.publisher || book.publisher) ||
    (ol
      ? clean(
          html.match(
            /<[^>]+itemprop=["']publisher["'][^>]*>([\s\S]*?)<\//i,
          )?.[1] || "",
        )
      : "");
  const language = detectLanguage(
    title,
    publisher,
    str(record.publicationLanguage || book.inLanguage) || value("语言"),
  );
  const credit = bookCredits([
    [
      "译者",
      value("译者") ||
        str(book.translator || ld.translator || record.translator),
    ],
    ["校对者", value("校对者|校对")],
    ["注释者", value("注释者|注释")],
  ]);
  return {
    source,
    title,
    author,
    language,
    year,
    publisher,
    series:
      value("丛书|丛书名") || str(book.isPartOf?.name || ld.isPartOf?.name),
    people: [
      ...catalogPeople(author),
      ...catalogPeople(
        value("编者|主编") || str(book.editor || ld.editor || record.editor),
      ).map((p) => ({ ...p, role: "编" as const })),
    ].map((p) => ({
      ...p,
      nation: p.nation || (language === "中文" ? "中国" : ""),
    })),
    credit,
    edition: editionNumber(edition),
  };
}
// Coalesce only public URL requests, never responses from a signed-in picker.
const publicPages = new Map<
  string,
  { until: number; task: Promise<ReturnType<typeof fromBookPage>> }
>();
export async function byURL(link: string, get: Network = fetch) {
  const key = targetURL(link);
  if (!key) throw Error("请使用单本图书的详情链接。");
  const previous = publicPages.get(key);
  if (previous && previous.until > Date.now()) return previous.task;
  const task = readPublicPage(key, get);
  if (publicPages.size >= 48)
    publicPages.delete(publicPages.keys().next().value!);
  publicPages.set(key, { until: Date.now() + 120000, task });
  try {
    return await task;
  } catch (e) {
    if (publicPages.get(key)?.task === task) publicPages.delete(key);
    throw e;
  }
}
async function readPublicPage(link: string, get: Network) {
  const signal = AbortSignal.timeout(8500);
  let u = targetURL(link);
  if (!u) throw Error("请使用单本图书的详情链接。");
  for (let i = 0; i < 4; i++) {
    const args: RequestInit = {
      credentials: "omit",
      signal,
      redirect: "manual",
      headers: { Accept: "text/html" },
    };
    const r = await viaNetwork(u, args, get);
    if (r.status >= 300 && r.status < 400 && r.headers.has("location")) {
      void r.body?.cancel().catch(() => {});
      const next = new URL(r.headers.get("location")!, u);
      if (!targetURL(next.href) || next.hostname !== new URL(u).hostname)
        throw statusError(r);
      u = next.href;
      continue;
    }
    return fromBookPage(await decodeHtml(r, u), u);
  }
  throw Error("未读到可用的公开题录。请用检索窗口选书，或粘贴引文。");
}

type BookRow = Partial<import("./model").Edition>;
type Network = (url: string, options: RequestInit) => Promise<Response>;
export function resultLinks(html: string, source: string) {
  const found = new Map<
    string,
    { url: string; title: string; year: string; listing?: BookRow }
  >();
  const add = (link: string, title = "", year = "", listing?: BookRow) => {
    const url = targetURL(link);
    if (!url || bookSource(url) !== source) return;
    const prev = found.get(url);
    if (!prev || (!prev.title && title))
      found.set(url, { url, title, year, listing });
  };
  if (source === "douban") {
    const data =
      html.match(
        /window\.__DATA__\s*=\s*(\{[\s\S]*?\})\s*;?\s*(?:<\/script\s*>|$)/i,
      ) ?? html.match(/window\.__DATA__\s*=\s*(\{[^\n]*\})\s*;?/);
    try {
      for (const b of JSON.parse(data?.[1] || "{}").items || []) {
        if (typeof b?.title !== "string" || typeof b.url !== "string") continue;
        const numbered = /\s*[:：]\s*(第\s*[一二三四五六七八九十\d]+\s*版)$/;
        const title = clean(b.title).replace(numbered, "");
        const edition = editionNumber(clean(b.title).match(numbered)?.[1]);
        const parts = clean(b.abstract || "").split(/\s+\/\s+/);
        const date = parts.findIndex((v) =>
          /^[12]\d{3}(?:[-.年/]|[01]\d[0-3]\d|$)/.test(v),
        );
        const year = date >= 0 ? parts[date].slice(0, 4) : "";
        // The listing does not identify secondary roles. Read them from the selected detail page only.
        const author = date >= 2 ? parts[0] : "";
        const publisher = date >= 2 ? parts[date - 1] : "";
        const people = catalogPeople(author);
        add(
          b.url,
          title,
          year,
          title && author && year
            ? {
                title,
                year,
                edition,
                author,
                people,
                publisher,
                language: detectLanguage(title, publisher),
              }
            : undefined,
        );
      }
    } catch {}
  }
  // Public book links only. Never execute scripts embedded in search responses.
  const base = searchURL(source, "");
  for (const match of html.matchAll(
    /<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    try {
      const u = new URL(match[1].replace(/&amp;/g, "&"), base);
      add(u.searchParams.get("url") || u.href, clean(match[2]));
    } catch {}
  }
  if (source === "worldcat") {
    for (const m of html.matchAll(
      /"(?:oclcNumber|oclcNo|oclc)"\s*:\s*"?(\d{2,})/g,
    ))
      add("https://search.worldcat.org/title/" + m[1]);
  }
  return Array.from(found.values());
}
async function viaNetwork(url: string, args: RequestInit, get: Network) {
  try {
    return await get(url, args);
  } catch (error) {
    if (get === fetch || args.signal?.aborted) throw error;
    return fetch(url, args);
  }
}
async function publicHtml(
  url: string,
  get: Network,
  timeout: number,
  direct = false,
) {
  const args: RequestInit = {
    credentials: "omit",
    signal: AbortSignal.timeout(timeout),
    redirect: "manual",
    headers: { Accept: "text/html" },
  };
  return decodeHtml(
    direct ? await get(url, args) : await viaNetwork(url, args, get),
  );
}
function statusError(r: Response) {
  const url = r.headers.get("location") || "";
  const state =
    r.status === 429
      ? "暂时限制访问"
      : /^https:\/\/sec\.douban\.com\//i.test(url) || r.status === 403
        ? "需要访问验证"
        : r.status === 401 || /(?:login|passport|sso|accounts\.)/i.test(url)
          ? "需要登录"
          : r.status !== 408 && r.status >= 300 && r.status < 500
            ? "未返回公开书目"
            : "";
  const delay = retryAfter(r);
  void r.body?.cancel().catch(() => {});
  return Object.assign(Error("未读取到公开书目"), {
    state,
    status: r.status,
    delay,
  });
}
async function decodeHtml(r: Response, url = "") {
  if (!r.ok || !r.body) throw statusError(r);
  const reader = r.body.getReader();
  let length = 0;
  const parts: Uint8Array[] = [];
  const kind = url && bookSource(url);
  // Stop streaming once the self-contained record has arrived. Leave other
  // formats to the full parser since their publication details may follow.
  const scan =
    kind === "douban" || kind === "worldcat" ? new TextDecoder("latin1") : null;
  let probe = "",
    start = -1,
    scanned = 0;
  const startTag =
    kind === "douban"
      ? /<div\b[^>]{0,512}\bid=["']info["']/i
      : /<script\b[^>]{0,512}\bid=["']__NEXT_DATA__["']/i;
  const endTag = kind === "douban" ? "</div>" : "</script>";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 5500000) {
      await reader.cancel();
      throw Error("页面过大");
    }
    parts.push(value);
    if (scan && start !== -2) {
      probe += scan.decode(value, { stream: true });
      if (start < 0) {
        const from = Math.max(0, scanned - 540),
          i = probe.slice(from).search(startTag);
        if (i >= 0) start = from + i;
      }
      if (
        start >= 0 &&
        probe.indexOf(endTag, Math.max(start, scanned - endTag.length)) >= 0
      ) {
        const partial = new TextDecoder().decode(Buffer.concat(parts), {
          stream: true,
        });
        try {
          const book = fromBookPage(partial, url);
          if (
            book.title &&
            book.people.length &&
            book.year &&
            book.publisher &&
            !partial.includes("�")
          ) {
            void reader.cancel().catch(() => {});
            return partial;
          }
        } catch {}
        start = -2;
      }
      scanned = probe.length;
    }
  }
  const bytes = new Uint8Array(length);
  let p = 0;
  for (const part of parts) {
    bytes.set(part, p);
    p += part.length;
  }
  const encoding =
    (r.headers.get("content-type") || "") +
    " " +
    new TextDecoder().decode(bytes.slice(0, 1500));
  return new TextDecoder(
    /charset=["']?(?:gb2312|gbk|gb18030)/i.test(encoding) ? "gb18030" : "utf-8",
  ).decode(bytes);
}
export async function publicBooks(
  source: string,
  title: string,
  year = "",
  get: Network = fetch,
  research?: "primary" | "alternate",
) {
  if (
    !["douban", "worldcat", "openlibrary", "goodreads", "duxiu"].includes(
      source,
    ) ||
    typeof title !== "string" ||
    !title.trim() ||
    title.length > 400
  )
    return [];
  const researchListing = !!research && source === "douban";
  const url =
    researchListing && research === "alternate"
      ? "https://www.douban.com/search?cat=1001&q=" +
        encodeURIComponent(title.trim())
      : searchURL(source, title);
  const html = await publicHtml(
    url,
    get,
    researchListing ? 13500 : 10000,
    researchListing,
  );
  if (
    source === "douban" &&
    /<title[^>]*>[^<]*(?:登录豆瓣|豆瓣登录|登录 - 豆瓣)/i.test(html)
  )
    throw Object.assign(Error("需要登录"), { state: "需要登录" });
  if (
    source === "douban" &&
    /<title[^>]*>[^<]*(?:安全验证|访问验证|异常请求|验证码|访问受限|请求异常|禁止访问)/i.test(
      html,
    )
  ) {
    throw Object.assign(Error("需要访问验证"), { state: "需要访问验证" });
  }
  const key = (s: string) =>
    s
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\s\p{P}\p{S}]/gu, "");
  const links = resultLinks(html, source)
    .filter(
      (x) =>
        !year ||
        ((!x.year || x.year === year) &&
          (!x.title ||
            key(x.title) === key(title) ||
            key(x.title).startsWith(key(title)))),
    )
    .slice(0, year ? 3 : 6);
  // AI searches only need the public listings. Never fan out to detail pages.
  if (researchListing) {
    if (
      !links.length &&
      !/(没有找到|没有搜到|没有相关|未找到|无匹配|"items"\s*:\s*\[\s*\])/i.test(
        html,
      )
    )
      throw Object.assign(Error("未返回公开书目"), { state: "未返回公开书目" });
    return links
      .filter((link) => !!link.title)
      .map(({ title, year, url, listing }) => ({
        title,
        year,
        ...listing,
        source: url,
        preview: true,
      }));
  }
  if (!year && source === "douban") {
    const summaries = links.flatMap(({ url, listing }) =>
      listing ? [{ ...listing, source: url, preview: true }] : [],
    );
    if (summaries.length) return summaries;
  }
  const rows: BookRow[] = [];
  const deadline = Date.now() + 7600;
  for (let i = 0; i < links.length && Date.now() < deadline; i += 3) {
    const chunk = await Promise.allSettled(
      links.slice(i, i + 3).map(async ({ url, listing }) => {
        const row = fromBookPage(
          await publicHtml(
            url,
            get,
            Math.max(1, Math.min(5000, deadline - Date.now())),
          ),
          url,
        );
        if (!row.edition && listing?.edition && row.year === listing.year)
          row.edition = listing.edition;
        return row;
      }),
    );
    for (const r of chunk) if (r.status === "fulfilled") rows.push(r.value);
  }
  return rows;
}
