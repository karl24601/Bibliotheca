type Headers = Record<string, string>;
type Directory = Map<string, Map<string, string | null>>;
type Saved = { i: number; id: string; ver: number };
const normalize = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ");

// Use the actual parent ID at every level. Duplicate siblings are ambiguous.
async function readDirectory(base: string, headers: Headers) {
  const index: Directory = new Map();
  const seen = new Set<string>();
  let version: string | null = null;
  for (let start = 0; ;) {
    const response = await fetch(
      base + "/collections?limit=100&start=" + start,
      {
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      },
    );
    if (!response.ok) throw Error();
    const current = response.headers.get("Last-Modified-Version");
    if (version && current && version !== current) throw Error();
    version = current;
    const rows = await response.json();
    if (!Array.isArray(rows)) throw Error();
    for (const { key, data } of rows) {
      if (
        !key ||
        seen.has(key) ||
        !data?.name ||
        !(
          data.parentCollection === false ||
          typeof data.parentCollection === "string"
        )
      )
        throw Error();
      seen.add(key);
      const parent = data.parentCollection || "";
      const children = index.get(parent) ?? new Map<string, string | null>();
      const name = normalize(data.name);
      children.set(name, children.has(name) ? null : key);
      index.set(parent, children);
    }
    start += rows.length;
    const total = response.headers.get("Total-Results");
    if (total !== null ? start >= Number(total) : rows.length < 100) break;
    if (!rows.length) throw Error();
  }
  return index;
}

function match(index: Directory, path: string[]) {
  let parent = "";
  for (const part of path) {
    const child = index.get(parent)?.get(normalize(part));
    if (!child) return "";
    parent = child;
  }
  return parent;
}

// Only these fields may leave the desktop client, even for legacy callers.
function book(row: Record<string, unknown>, collection: string) {
  const {
    title,
    creators,
    date,
    url,
    language,
    publisher,
    edition,
    series,
    tags,
    numberOfVolumes,
  } = row;
  return {
    itemType: "book",
    title,
    creators,
    date,
    url,
    language,
    publisher,
    edition,
    series,
    tags,
    numberOfVolumes,
    collections: collection ? [collection] : [],
  };
}

export async function POST(req: Request) {
  const saved: Saved[] = [];
  let error = "无法连接 Zotero，请检查个人库写入权限、API Key 和网络。";
  try {
    if (!req.headers.get("Content-Type")?.includes("application/json"))
      throw Error();
    const { key, records, paths } = await req.json();
    if (
      !key ||
      typeof key !== "string" ||
      key.length > 128 ||
      !Array.isArray(records) ||
      !records.length ||
      !Array.isArray(paths) ||
      paths.length !== records.length ||
      !paths.every(Array.isArray)
    )
      throw Error();
    const headers = {
      "Zotero-API-Key": key,
      "Zotero-API-Version": "3",
      "Content-Type": "application/json",
    };
    const check = await fetch("https://api.zotero.org/keys/current", {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    if (!check.ok) throw Error();
    const { userID, access } = await check.json();
    if (!access?.user?.write || !userID) throw Error();
    const base = "https://api.zotero.org/users/" + userID;
    error =
      "未能完整读取 Zotero 文件夹，本次未发送。请检查个人库读取权限和网络后重试。";
    const folders = paths.some((p) => p.length)
      ? await readDirectory(base, headers)
      : new Map();
    const collections = paths.map((path) => match(folders, path));
    let unmatched = 0;
    for (let start = 0; start < records.length; start += 50) {
      const batch = records
        .slice(start, start + 50)
        .map((row, i) => book(row, collections[start + i]));
      error = "未收到 Zotero 的完整写入结果，请先核对个人库，避免重复发送。";
      const r = await fetch(base + "/items", {
        method: "POST",
        headers,
        body: JSON.stringify(batch),
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      });
      if (!r.ok) {
        error = "写入失败，Zotero 返回 " + r.status;
        throw Error();
      }
      const json = await r.json();
      for (const [offset, v] of Object.entries(json.successful || {}) as [
        string,
        { key: string; version: number },
      ][]) {
        const i = start + Number(offset);
        saved.push({ i, id: v.key, ver: v.version });
        if (paths[i].length && !collections[i]) unmatched++;
      }
    }
    return Response.json({
      saved,
      failed: records.length - saved.length,
      unmatched,
    });
  } catch {
    return Response.json({ error, saved }, { status: 400 });
  }
}
