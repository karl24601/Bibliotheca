import { retryAfter } from "./retry";
import { lang, person, creditText, editionNumber } from "./model";
type Transport = (url: string, options: RequestInit) => Promise<Response>;
class SourceError extends Error {
  constructor(
    message: string,
    public retry = false,
    public delay = 0,
  ) {
    super(message);
  }
}
const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
const cache = new Map<string, { until: number; rows: unknown[] }>();
const inFlight = new Map<string, Promise<any[]>>();
let nextRequest = 0;
const path = "https://openlibrary.org/search.json?";
const headers = {
  Accept: "application/json",
  "User-Agent": "Bibliotheca/1.0.0 (desktop bibliography lookup)",
};
const strings = (v: unknown) =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string" && !!x.trim())
    : typeof v === "string"
      ? [v]
      : [];
function fromDocs(data: any) {
  if (!Array.isArray(data?.docs))
    throw new SourceError("Open Library 未返回有效书目", true);
  return data.docs.flatMap((x: any) => {
    if (typeof x?.title !== "string" || !x.title.trim()) return [];
    const publishers = strings(x.publisher),
      languages = strings(x.language);
    return [
      {
        title: x.title.trim(),
        author: strings(x.author_name).join("、"),
        year: String(x.first_publish_year || ""),
        publisher: publishers.length === 1 ? publishers[0] : "",
        language: languages.length === 1 ? lang(languages[0]) : undefined,
        source: /^\/works\/OL\d+W$/.test(x.key)
          ? "https://openlibrary.org" + x.key
          : "",
      },
    ];
  });
}
async function requestBooks(
  query: string,
  transport: Transport,
  until: number,
) {
  const deadline = Math.min(until, Date.now() + 22000);
  for (let attempt = 0; attempt < 3; attempt++) {
    // Reserve a request slot even when more than one query is queued.
    while (nextRequest > Date.now()) {
      if (nextRequest >= deadline)
        throw new SourceError(
          nextRequest - Date.now() > 1500
            ? "Open Library 请求受限，请稍后重试"
            : "Open Library 连接超时",
        );
      await wait(nextRequest - Date.now());
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new SourceError("Open Library 连接超时");
    nextRequest = Date.now() + 1100;
    try {
      const params = new URLSearchParams({ q: query, limit: "8" });
      if (!attempt)
        params.set(
          "fields",
          "key,title,author_name,first_publish_year,publisher,language",
        );
      const res = await transport(path + params, {
        redirect: "error",
        headers,
        credentials: "omit",
        signal: AbortSignal.timeout(Math.min(remaining, 16000)),
      });
      if (!res.ok) {
        void res.body?.cancel().catch(() => {});
        const delay = retryAfter(res);
        if (res.status === 429 || (res.status === 503 && delay)) {
          const pause = delay || 2500;
          nextRequest = Math.max(
            nextRequest,
            Date.now() + Math.min(pause, 3600000),
          );
          throw new SourceError(
            "Open Library 请求受限，请稍后重试",
            pause <= 8000,
            pause,
          );
        }
        throw new SourceError(
          "Open Library 返回 HTTP " + res.status,
          res.status >= 500 || [408, 400, 422].includes(res.status),
        );
      }
      return fromDocs(await res.json());
    } catch (e: any) {
      if (e instanceof SourceError && !e.retry) throw e;
      const pause = e?.delay || 750 * (attempt + 1);
      if (attempt === 2 || Date.now() + pause + 4500 >= deadline)
        throw e instanceof SourceError
          ? e
          : new SourceError(
              e?.name === "TimeoutError"
                ? "Open Library 连接超时"
                : "未能读取 Open Library 检索结果",
            );
      await wait(pause);
    }
  }
  return [];
}
async function cached(key: string, load: () => Promise<any[]>, ttl: number) {
  const saved = cache.get(key);
  if (saved && saved.until > Date.now()) return saved.rows;
  if (inFlight.has(key)) return inFlight.get(key)!;
  const task = load()
    .then((rows) => {
      if (cache.size >= 64) cache.delete(cache.keys().next().value!);
      cache.set(key, { until: Date.now() + (rows.length ? ttl : 60000), rows });
      return rows;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, task);
  return task;
}
export async function openLibrary(
  raw: string,
  transport: Transport = fetch,
  until = Infinity,
) {
  const q = raw.replace(/\s+/g, " ").trim();
  return cached(
    "openlibrary:" + q.toLowerCase(),
    async () => {
      if (nextRequest > Date.now() + 8500)
        throw new SourceError("Open Library 请求受限，请稍后重试");
      return requestBooks(q, transport, until);
    },
    600000,
  );
}
export async function POST(req: Request, transport: Transport = fetch) {
  try {
    const { query: q, article } = (await req.json()) as any;
    if (typeof q !== "string" || !q.trim() || q.length > 400)
      throw new SourceError("检索内容应为 1 至 400 个字符");
    if (!article) return Response.json(await openLibrary(q, transport));
    const term = q.replace(/\s+/g, " ").trim();
    return Response.json(
      await cached(
        "crossref:" + term.toLowerCase(),
        () => crossref(term, transport),
        120000,
      ),
    );
  } catch (e: any) {
    return Response.json(
      { error: e instanceof SourceError ? e.message : "无法读取检索结果" },
      { status: 502 },
    );
  }
}
// Serialize Crossref calls across both manual searches and AI lookups.
let crossrefQueue = Promise.resolve();
let crossrefNext = 0;
type BookTerm = { title: string; author: string };
async function crossref(
  q: string,
  transport: Transport,
  research = false,
  book?: BookTerm,
) {
  const result = crossrefQueue.then(async () => {
    const delay = crossrefNext - Date.now();
    if (delay > 2000) throw new SourceError("Crossref 请求受限，请稍后重试");
    if (delay > 0) await wait(delay);
    crossrefNext = Date.now() + 1100;
    return readCrossref(q, transport, research, book);
  });
  crossrefQueue = result.then(
    () => {},
    () => {},
  );
  return result;
}
export function researchWorks(
  query: string,
  transport: Transport,
  book?: BookTerm,
) {
  return cached(
    (book ? "book:" : "research:") + query.toLowerCase(),
    () => crossref(query, transport, true, book),
    600000,
  );
}
async function readCrossref(
  q: string,
  transport: Transport,
  research: boolean,
  book?: BookTerm,
) {
  const params = book
    ? "filter=" +
      encodeURIComponent(
        "type:book,type:monograph,type:edited-book,type:reference-book",
      ) +
      "&query.title=" +
      encodeURIComponent(book.title) +
      (book.author ? "&query.author=" + encodeURIComponent(book.author) : "")
    : "query.bibliographic=" + encodeURIComponent(q);
  const response = await transport(
    "https://api.crossref.org/works?rows=8&" + params,
    {
      headers,
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(17000),
    },
  );
  if (!response.ok) void response.body?.cancel().catch(() => {});
  const delay = retryAfter(response);
  if (response.status === 429 || (response.status === 503 && delay)) {
    crossrefNext = Date.now() + Math.max(1100, delay || 15000);
    throw new SourceError(
      "Crossref 请求受限，请稍后重试",
      crossrefNext - Date.now() <= 2000,
    );
  }
  if (!response.ok)
    throw new SourceError(
      "Crossref 返回 HTTP " + response.status,
      response.status === 408 || response.status >= 500,
    );
  const rows = ((await response.json()) as any)?.message?.items;
  if (!Array.isArray(rows))
    throw new SourceError("Crossref 未返回有效书目", true);
  const names = (list: any[]) =>
    Array.isArray(list)
      ? list
          .map((a) =>
            String(
              a?.name || [a?.given, a?.family].filter(Boolean).join(" "),
            ).trim(),
          )
          .filter(Boolean)
      : [];
  return rows
    .filter((x) => x && typeof x === "object")
    .map((x: any) => {
      const people = [
        ...names(x.author).map((n) => person(n)),
        ...names(x.editor).map((n) => person(n, "", "", "编")),
      ];
      return {
        ...(research
          ? {
              source:
                typeof x.DOI === "string" &&
                /^10\.\d{4,9}\/[^\s]+$/i.test(x.DOI)
                  ? "https://doi.org/" +
                    x.DOI.split("/").map(encodeURIComponent).join("/")
                  : "",
              journal: strings(x["container-title"])[0],
              abstract: x.abstract,
              kind: x.type,
              press: x.publisher,
            }
          : {}),
        title: strings(x.title)[0],
        author: people.map((p) => p.name).join("、"),
        people,
        credit: creditText(
          names(x.translator).map((name) => ({ name, role: "译者" })),
        ),
        edition: editionNumber(x["edition-number"]),
        publisher: strings(x["container-title"])[0] || x.publisher,
        year: String(x.published?.["date-parts"]?.[0]?.[0] || ""),
        language: x.language ? lang(x.language) : undefined,
      };
    })
    .filter((x: any) => x.title);
}
