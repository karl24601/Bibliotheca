import {
  migrate,
  summary,
  csvRole,
  roleKey,
  roleName,
  primaryRoles,
  uniq,
  editionNumber,
  type Data,
  parent,
  loose,
  credits,
  creditText,
  defaultRules,
  splitNames,
  readPeople,
  splitLanguages,
  detectLanguage,
  forEntry,
  lang,
  volume,
  defaultVolume,
} from "./model";
import { type Work, type Edition, newWork, person } from "./model";
export async function download(text: string, name: string) {
  try {
    return await window.desktop.exportFile({ name, text });
  } catch (e: any) {
    window.alert("文件保存失败。" + e.message);
    return false;
  }
}
export async function api(path: string, fields: unknown) {
  const result = await window.desktop.service({ action: path, params: fields });
  if (result?.error) throw new Error(result.error);
  return result;
}
import { parseCitation, type CitationRules } from "./citations";
export { parseCitation };
// Previous 5.0 builds allowed a pasted group to occupy a single primary field.
function primaryCredits(e: Edition, rules = defaultRules) {
  return e.people.flatMap((p) => {
    const names =
      /[,，]/.test(p.name) && !/[、；/\\]/.test(p.name)
        ? [p.name]
        : splitNames(p.name, rules);
    return (names.length ? names : [p.name]).map((name) => ({ ...p, name }));
  });
}
function otherCredits(e: Edition) {
  const result = credits(e.credit);
  const seen = new Set(result.map((p) => p.role + "\0" + p.name));
  for (const v of e.volumes)
    for (const c of credits(v.credit)) {
      const k = c.role + "\0" + c.name;
      if (!seen.has(k)) {
        result.push(c);
        seen.add(k);
      }
    }
  return result;
}
const translator = (role: string) =>
  /^(译|译者|翻译|翻译者|translator)$/i.test(role);
type ExportData = Pick<Data, "works" | "catalog">;
// Folder names stay separate from bibliographic fields and never enter an item.
export function zoteroPath(topic: string, catalog: Data["catalog"]): string[] {
  if (!topic || topic === loose) return [];
  const path: string[] = [];
  for (let code = topic; code; code = parent(code)) {
    const name = catalog[code]?.name?.trim();
    if (!name) return [""];
    path.unshift(code + " " + name);
  }
  return path;
}
export function ris(rows: Work[], rules = defaultRules, _data?: ExportData) {
  const line = (field: string, s: string) =>
    s ? field + "  - " + s.replace(/[\r\n]+/g, " ") + "\r\n" : "";
  return rows
    .flatMap((w) =>
      w.editions.map((e) => {
        const type = "BOOK";
        const more = otherCredits(e);
        return (
          line("TY", type) +
          line("TI", e.title) +
          primaryCredits(e, rules)
            .map((p) => line(p.role === "编" ? "ED" : "AU", p.name))
            .join("") +
          line("PY", e.year) +
          line("ET", e.edition) +
          line("PB", e.publisher) +
          line("T2", e.series) +
          w.tags.map((t) => line("KW", t)).join("") +
          line("LA", e.language) +
          line("UR", e.source) +
          more
            .filter((p) => translator(p.role))
            .map((p) => line("A4", p.name))
            .join("") +
          line("NV", String(e.volumes.length || 1)) +
          line("N1", w.note?.trim() || "") +
          "ER  - \r\n\r\n"
        );
      }),
    )
    .join("");
}
const legacyCsvKeys = [
  "标题",
  "主要责任者",
  "主要责任方式",
  "版次",
  "年份",
  "出版社",
  "其他责任者",
  "语言",
  "作者国籍",
  "知识领域",
  "类型",
  "册数",
  "关联文献",
  "收藏",
  "分卷",
  "备注",

  "题录来源",
  "丛书",
  "标签",
];
const csvTail = [
  "语言",
  "类型",
  "版次",
  "册数",
  "年份",
  "出版社",
  "丛书",
  "备注",
];
type RoleGroup = { names: string[]; role: string };
function groupRoles(
  language: string,
  credits: { name: string; role: string }[],
) {
  const groups = new Map<string, RoleGroup>();
  for (const { name, role } of credits) {
    if (!name.trim()) continue;
    const key = roleKey(role);
    if (!groups.has(key))
      groups.set(key, { names: [], role: csvRole(language, role) });
    groups.get(key)!.names.push(name.trim());
  }
  return Array.from(groups.values());
}
export function csv(rows: Work[], _data?: ExportData, rules = defaultRules) {
  const safe = (s: string) =>
    '"' + (/^[=+@\-]/.test(s) ? "'" : "") + s.replace(/"/g, '""') + '"';
  const line = (fields: string[]) => fields.map(safe).join(",");
  let primaryCount = 1,
    otherCount = 1;
  const entries = rows.flatMap((w) =>
    w.editions.map((e) => {
      const primary = groupRoles(e.language, primaryCredits(e, rules)),
        other = groupRoles(e.language, otherCredits(e));
      primaryCount = Math.max(primaryCount, primary.length);
      otherCount = Math.max(otherCount, other.length);
      return { w, e, primary, other };
    }),
  );
  const headings = (name: string, n: number) =>
    Array.from({ length: n }, () => [name, "责任方式"]).flat();
  const fields = (groups: RoleGroup[], count: number) => {
    const out = groups.flatMap((g) => [g.names.join("、"), g.role]);
    while (out.length < count * 2) out.push("", "");
    return out;
  };
  return (
    "\uFEFF" +
    [
      line([
        "标题",
        ...headings("主要责任者", primaryCount),
        ...headings("其他责任者", otherCount),
        ...csvTail,
      ]),
      ...entries.map(({ w, e, primary, other }) =>
        line([
          e.title,
          ...fields(primary, primaryCount),
          ...fields(other, otherCount),
          e.language,
          w.type,
          e.edition,
          String(e.volumes.length || 1),
          e.year,
          e.publisher,
          e.series,
          w.note || "",
        ]),
      ),
    ].join("\r\n")
  );
}
// Both grouped pairs and Rev10's per-person role lists have repeated headers.
function creditLayout(head: string[]) {
  if (head[0] !== "标题") return;
  let i = 1;
  const positions = (label: string) => {
    const pairs: number[] = [];
    while (head[i] === label && head[i + 1] === "责任方式") {
      pairs.push(i);
      i += 2;
    }
    return pairs;
  };
  const primary = positions("主要责任者"),
    other = positions("其他责任者");
  if (
    primary.length &&
    other.length &&
    head.length === i + csvTail.length &&
    csvTail.every((key, index) => head[i + index] === key)
  )
    return { primary, other, tail: i };
}
function volumesByCount(total: string | number) {
  const n = Number(total);
  return Number.isInteger(n) && n > 1 && n <= 500
    ? Array.from({ length: n }, (_, i) =>
        volume(i + 1, { no: defaultVolume(i + 1, n) }),
      )
    : [];
}
// Earlier CSV exports encoded each name and role together.
function readContributors(s: string) {
  if (!s) return "";
  const rows = s.split("；").map((part) => {
    const at = part.indexOf("：");
    return { role: part.slice(0, at), name: part.slice(at + 1) };
  });
  return rows.every((p) => p.role && p.name) && s.includes("：")
    ? creditText(rows)
    : s;
}
function csvRead(text: string) {
  const out: string[][] = [];
  let row: string[] = [],
    value = "",
    quote = false;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quote && text[i + 1] === '"') {
        value += '"';
        i++;
      } else quote = !quote;
    } else if (!quote && (c === "," || c === "\t" || c === "\n" || !c)) {
      row.push(value.trim());
      value = "";
      if (c !== "," && c !== "\t") {
        out.push(row);
        row = [];
      }
    } else if (c !== "\r") value += c;
  }
  return out;
}
// Keep delimiters in names and publishers distinct from the list syntax.
const mdField = (text: string) =>
  text
    .trim()
    .replace(/[\r\n]+/g, " ")
    .replace(/[\\・、；]/g, "\\$&");
const unescapeField = (text: string) =>
  text.replace(/\\([\\・、；])/g, "$1").trim();
function splitField(text: string, separator: string) {
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === separator) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  return [...parts, text.slice(start).trim()];
}

function mdNames(rows: { name: string; role: string }[]) {
  const groups = new Map<string, string[]>();
  for (const p of rows) {
    if (!p.name.trim()) continue;
    const role = roleKey(p.role);
    if (!groups.has(role)) groups.set(role, []);
    groups.get(role)!.push(mdField(p.name));
  }
  return Array.from(groups, ([role, names]) =>
    [names.join("、"), mdField(role)].filter(Boolean).join(" "),
  ).join("；");
}
function mdVolumes(count: number) {
  if (count < 2) return "";
  if (count === 2) return "上、下册";
  if (count === 3) return "上、中、下册";
  return count + " 册";
}
function readVolumeCount(field: string) {
  const label = field.replace(/\s/g, "");
  if (label === "上下册" || label === "上、下册") return 2;
  if (label === "上中下册" || label === "上、中、下册") return 3;
  const numeric = field.match(/^(\d+)\s*册$/);
  return numeric ? Number(numeric[1]) : undefined;
}
export function markdownBooks(rows: Work[], rules = defaultRules) {
  const groups = new Map<string, string[]>();
  for (const w of rows)
    for (const e of w.editions) {
      const author = mdNames(primaryCredits(e, rules));
      if (!groups.has(author)) groups.set(author, []);
      const metadata = [
        mdNames(otherCredits(e)),
        mdField(e.publisher),
        e.year,
        e.edition && "第 " + editionNumber(e.edition) + " 版",
        mdVolumes(e.volumes.length),
      ].filter(Boolean);
      const title = e.title.trim().replace(/[\r\n]+/g, " ");
      groups
        .get(author)!
        .push("- " + title + "（" + metadata.join("・") + "）");
    }
  return (
    Array.from(groups, ([author, books]) =>
      [author, books.join("\n")].filter(Boolean).join("\n\n"),
    ).join("\n\n") + "\n"
  );
}

function readByline(
  text: string,
  labels: string[],
  primary = false,
  defaultRole = "著",
) {
  return splitField(text, "；").flatMap((group) => {
    const suffix = labels.find((k) => group.endsWith(" " + mdField(k)));
    const pair = suffix
      ? [group, group.slice(0, -mdField(suffix).length).trim(), suffix]
      : primary
        ? null
        : group.match(/^(.+)\s+(\S+)$/);
    const role = pair
      ? primary
        ? pair[2]
        : roleName(unescapeField(pair[2]))
      : primary
        ? defaultRole
        : "其他责任者";
    return splitField(pair?.[1] || group, "、")
      .map(unescapeField)
      .filter(Boolean)
      .map((name) => ({ name, role }));
  });
}

type RoleOptions = Pick<Data["terms"], "roles" | "primaryRoles">;
function readMarkdownBooks(s: string, topic: string, options?: RoleOptions) {
  const longest = (a: string, b: string) => b.length - a.length;
  const primary = uniq([
    ...primaryRoles,
    ...(options?.primaryRoles ?? []),
  ]).sort(longest);
  const other = uniq([
    "译",
    "校",
    "注",
    "评",
    "编",
    "其他责任者",
    ...(options?.roles.map(roleKey) ?? []),
  ]).sort(longest);
  const defaultRole =
    !options || options.primaryRoles.includes("著") ? "著" : "";
  const groups = new Map<string, Work>();
  let author = "",
    needsBook = false;
  const lines = s.split(/\r?\n/);
  for (const [i, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line) continue;
    const invalid = () => new Error("请核对 Markdown 第 " + (i + 1) + " 行。");
    if (!/^[-*+]\s+/.test(line)) {
      if (needsBook) throw invalid();
      author = line;
      needsBook = true;
      continue;
    }
    if (!line.endsWith("）")) throw invalid();
    let depth = 0,
      open = line.length - 1;
    for (; open > 0; open--) {
      if (line[open] === "）") depth++;
      if (line[open] === "（" && --depth === 0) break;
    }
    const title = line.slice(1, open).trim();
    const parts = splitField(line.slice(open + 1, -1), "・");
    const count = readVolumeCount(parts.at(-1) || "");
    if (count !== undefined) parts.pop();
    const edition = parts.at(-1)?.match(/^第\s*(\d{1,4})\s*版$/)?.[1];
    if (edition) parts.pop();
    const year = /^\d{4}$/.test(parts.at(-1) || "") ? parts.pop()! : "";
    if (
      !open ||
      !title ||
      (!year && !edition) ||
      (edition && !editionNumber(edition))
    )
      throw invalid();
    const credit =
      parts.length > 1 ||
      other.some((k) => parts[0]?.endsWith(" " + mdField(k)))
        ? creditText(readByline(parts.shift()!, other))
        : "";
    const publisher = unescapeField(parts.join("・"));
    const people = readByline(author, primary, true, defaultRole).map((p) =>
      person(p.name, "", "", p.role),
    );
    const volumes = volumesByCount(count ?? 1);
    if (count !== undefined && count !== (volumes.length || 1)) throw invalid();
    const e = forEntry({
      title,
      people,
      year,
      edition,
      publisher,
      credit,
      volumes,
    });
    if (!edition) e.edition = "";
    const key = JSON.stringify([
      people.map(({ name, role }) => [name, role]),
      title,
      e.language,
    ]);
    const old = groups.get(key);
    if (old) old.editions.push(e);
    else groups.set(key, newWork(topic, e));
    needsBook = false;
  }
  if (needsBook || !groups.size)
    throw Error("请在作者下方填写 Markdown 文献列表。");
  return { works: [...groups.values()], backup: null };
}

export function readRecords(
  src: string,
  topic: string,
  rules?: CitationRules,
  filename = "",
  options?: RoleOptions,
) {
  const s = src.replace(/^\uFEFF/, "").trim(),
    works: Work[] = [];
  if (
    /\.(?:md|markdown)$/i.test(filename) ||
    (!filename &&
      /^(?:[^\r\n]+\r?\n\s*)?[-*+]\s+[^\r\n]+（[^\r\n]*(?:第\s*\d+\s*版|\d{4})(?:・[^・\r\n]*册)?）\s*$/m.test(
        s,
      ) &&
      !/^(?:\{|\[\s*(?:\{|\]))/.test(s))
  )
    return readMarkdownBooks(s, topic, options);
  const push = (
    e: Partial<Edition>,
    type = "专著",

    note = "",
    domain = topic,
    group = "",
  ) => {
    if (!e.title) return;
    if (!rules?.omit.includes("language"))
      e.language = detectLanguage(e.title, e.publisher, e.language);
    else if (!e.language) e.language = "未识别语言";
    const old = group && works.find((w) => w.id === group);
    if (old) {
      old.editions.push(forEntry(e));
      return;
    }
    const w = newWork(domain, e, type);
    works.push({ ...w, id: group || w.id, note });
  };
  if (/^(?:\{|\[\s*(?:\{|\]))/.test(s)) {
    const d = JSON.parse(s);
    if (d?.works) {
      const backup = migrate(d);
      return { works: backup.works, backup };
    }
    if (!Array.isArray(d)) throw new Error("无法识别 JSON 书目");
    for (const item of d) {
      const x = item.data || item;
      const recordName = (a: any) =>
        typeof a === "string"
          ? a
          : a.literal ||
            a.name ||
            [a.given || a.firstName, a.family || a.lastName]
              .filter(Boolean)
              .join(" ");
      const contributors = (a: any, role: "编" | "著") =>
        typeof a === "string"
          ? readPeople(a).map((p) => ({ ...p, role }))
          : (a || []).map((v: any) => person(recordName(v), "", "", role));
      const people =
        x.author || x.editor
          ? [...contributors(x.author, "著"), ...contributors(x.editor, "编")]
          : (x.creators || [])
              .filter((v: any) => ["author", "editor"].includes(v.creatorType))
              .map((v: any) =>
                person(
                  recordName(v),
                  "",
                  "",
                  v.creatorType === "editor" ? "编" : "著",
                ),
              );
      push(
        {
          title: x.title,
          credit: creditText([
            ...(x.creators || [])
              .filter((p: any) =>
                ["translator", "contributor"].includes(p.creatorType),
              )
              .map((p: any) => {
                const name = recordName(p);
                const orig = String(x.extra || "")
                  .split("\n")
                  .find((v) => v.endsWith("：" + name));
                return {
                  name,
                  role:
                    p.creatorType === "translator"
                      ? "译者"
                      : orig?.split("：")[0] || "其他责任者",
                };
              }),
            ...[x.translator || []]
              .flat()
              .map((p: any) => ({ name: recordName(p), role: "译者" })),
          ]),
          series: x.series || "",
          language: lang(x.language),
          people,
          publisher:
            x.publisher || x.publicationTitle || x["container-title"] || "",
          year: String(
            x.issued?.["date-parts"]?.[0]?.[0] ||
              x.date?.toString().match(/\d{4}/)?.[0] ||
              "",
          ),
          edition: String(x.edition || ""),
        },
        /article/i.test(x.itemType || x.type) ? "论文" : "专著",
      );
      if (x.title && Array.isArray(x.tags))
        works.at(-1)!.tags = x.tags
          .map((t: any) => (typeof t === "string" ? t : t?.tag))
          .filter((t: any) => typeof t === "string");
    }
  } else if (/^TY\s*-/m.test(s)) {
    let previousHeading = "";
    for (const b of s.split(/^ER\s*-.*$/m)) {
      const f = (k: string) =>
        [...b.matchAll(new RegExp("^(?:" + k + ")\\s*-\\s*(.+)$", "gm"))].map(
          (x) => x[1].trim(),
        );
      const own = /^Bibliotheca\s*[・\u00b7]/.test(f("N1")[0] || "");
      const isBook = own || f("TY")[0] === "BOOK";
      const heading = own ? f("N1")[0].split(" | ")[0] : "";
      const group = own
        ? f("ID")[0] || (heading === previousHeading ? works.at(-1)?.id : "")
        : "";
      if (f("TI|T1")[0]) previousHeading = heading;
      const extras = f("A4").flatMap((v) =>
        own && /^[^：:]+[：:]/.test(v)
          ? credits(v)
          : [{ name: v, role: "译者" }],
      );
      if (own)
        for (const n of f("N1").slice(1)) {
          const i = n.indexOf("：");
          if (i > 0) extras.push({ role: n.slice(0, i), name: n.slice(i + 1) });
        }
      push(
        {
          title: f("TI|T1")[0],
          people: [...b.matchAll(/^(AU|A1|ED|A2)\s*-\s*(.+)$/gm)].map((m) =>
            person(
              m[2].trim(),
              "",
              "",
              ["ED", "A2"].includes(m[1]) ? "编" : "著",
            ),
          ),
          publisher: f(isBook ? "PB" : "PB|JO|JF|T2")[0] || "",
          series: isBook ? f("T2")[0] || "" : "",
          volumes: volumesByCount(f("NV")[0]),
          source: f("UR")[0] || "",
          year: f("PY|Y1")[0]?.slice(0, 4) || "",
          edition: f("ET")[0] || "",
          language: f("LA")[0] || "未识别语言",
          credit: creditText(extras),
        },
        f("TY")[0] === "JOUR"
          ? "论文"
          : f("TY")[0] === "THES"
            ? "学位论文"
            : "专著",

        own ? f("N1")[0] : f("N1").join("\n"),
        topic,
        group,
      );
      const item = group ? works.find((w) => w.id === group) : works.at(-1);
      if (item && f("TI|T1")[0]) item.tags = f("KW");
    }
  } else if (/^@\w+\s*[{(]/m.test(s)) {
    for (const b of s.split(/(?=^@\w+\s*[{(])/m)) {
      const f = (k: string) =>
        b
          .match(
            new RegExp(
              "\\b" +
                k +
                '\\s*=\\s*(?:\\{((?:[^{}]|\\{[^{}]*\\})*)\\}|"([^"]*)"|(\\d+))',
              "i",
            ),
          )
          ?.slice(1)
          .find(Boolean)
          ?.replace(/[{}]/g, "") || "";
      push(
        {
          title: f("title"),
          language: lang(f("language") || f("langid")),
          people: [
            ...readPeople(f("author").replace(/\s+and\s+/gi, "、")),
            ...readPeople(f("editor").replace(/\s+and\s+/gi, "、")).map(
              (p) => ({ ...p, role: "编" as const }),
            ),
          ],
          year: f("year"),
          edition: f("edition"),
          publisher: f("publisher") || f("journal"),
          credit: f("translator")
            ? "译者：" + f("translator").replace(/\s+and\s+/gi, "、")
            : "",
        },
        /^@article/i.test(b) ? "论文" : "专著",

        f("note"),
      );
    }
  } else {
    const [head, ...rows] = csvRead(s);
    if (head && head.some((h) => /^(?:title|标题|题名|文献题名)$/i.test(h))) {
      const native = legacyCsvKeys.every((k) => head.includes(k));
      const layout = creditLayout(head);
      const links = new Map<Work, { 类型: string; 文献: string }[]>();
      for (const r of rows) {
        const f = (...names: string[]) =>
          r[head.findIndex((h) => names.includes(h.toLowerCase()))] || "";
        if (layout) {
          const title = r[0];
          if (!title) continue;
          const [
            language,
            type,
            edition,
            total,
            year,
            publisher,
            series,
            note,
          ] = r.slice(layout.tail);
          const codes = uniq([
            "著",
            "编",
            "译",
            "注",
            "校",
            ...(options?.primaryRoles ?? []),
            ...(options?.roles.map(roleKey) ?? []),
          ]);
          const roleCode = (text: string) =>
            codes.find((k) => csvRole(language, k) === text) || text;
          const readPairs = (columns: number[]) =>
            columns.flatMap((pos) => {
              const names = (r[pos] || "")
                .split("、")
                .map((s) => s.trim())
                .filter(Boolean);
              const text = (r[pos + 1] || "").trim();
              const roles = codes.includes(roleCode(text))
                ? [text]
                : text.split("、");
              return names.map((name, i) => ({
                name,
                role: roleCode(roles[i]?.trim() || roles[0] || ""),
              }));
            });
          const people = readPairs(layout.primary).map(({ name, role }) =>
            person(name, "", "", role),
          );
          const long: Record<string, string> = {
            译: "译者",
            校: "校对者",
            注: "注释者",
          };
          const credit = creditText(
            readPairs(layout.other).map(({ name, role }) => ({
              name,
              role: Object.hasOwn(long, role) ? long[role] : role,
            })),
          );
          const volumes = volumesByCount(total);
          push(
            {
              title,
              people,
              credit,
              language,
              edition,
              volumes,
              year,
              publisher,
              series,
            },
            type,
            note,
          );
          continue;
        }
        const group =
          f("著作id", "文献id") ||
          (native && !f("收藏") ? works.at(-1)?.id : "") ||
          "";
        if (!f("题名", "文献题名", "标题", "title")) continue;
        push(
          {
            title: f("题名", "文献题名", "标题", "title"),
            author: f("主要责任者", "作者", "author"),
            publisher: f("出版社", "publisher", "期刊"),
            year: f("年份", "year", "publication year", "date").slice(0, 4),
            edition: f("版次", "edition"),
            credit:
              (native ? readContributors(f("其他责任者")) : f("其他责任者")) ||
              [
                f("editor") && "编者：" + f("editor"),
                f("translator") && "译者：" + f("translator"),
              ]
                .filter(Boolean)
                .join("；"),
            language: f("语言", "language") || "未识别语言",
            id: f("版本id") || crypto.randomUUID(),
            people: (native &&
            !f("主要责任方式").includes("、") &&
            /[，,]/.test(f("主要责任者"))
              ? [person(f("主要责任者"), f("作者国籍"))]
              : readPeople(
                  f("主要责任者", "作者", "author"),
                  f("作者国籍", "国籍", "nationality"),
                )
            ).map((v, i) => ({
              ...v,
              role:
                f("主要责任方式", "责任方式").split(/[、;；]/)[i] === "编"
                  ? "编"
                  : "著",
            })),
            source: f("题录来源"),
            series: f("丛书", "series"),
            volumes: (JSON.parse(f("分卷") || "[]") as any[]).map(
              (v, i, rows) =>
                v.卷号
                  ? volume(i + 1, {
                      no: v.卷号,
                      title: v.标题,
                      year: v.年份,
                      publisher: v.出版社,
                      credit: readContributors(v.其他责任者),
                    })
                  : volume(i + 1, {
                      ...v,
                      no:
                        !v.no ||
                        (!head.includes("主要责任方式") &&
                          ((rows.length === 2 &&
                            v.no === ["上卷", "下卷"][i]) ||
                            v.no === "第 " + (i + 1) + " 卷"))
                          ? defaultVolume(i + 1, rows.length)
                          : v.no,
                    }),
            ),
          },
          f("文献类型", "类型") || "专著",
          f("备注", "notes"),
          (native ? f("知识领域").split(/\s{2,}/)[0] : f("知识领域", "领域")) ||
            topic,
          group,
        );
        const target = group ? works.find((w) => w.id === group) : works.at(-1);
        if (target && native) {
          if (f("收藏")) target.star = f("收藏") === "是";
          const refs = JSON.parse(f("关联文献") || "[]");
          if (Array.isArray(refs)) links.set(target, refs);
        }
        const tags = f("标签", "tag", "tags");
        if (target && tags)
          target.tags = tags.startsWith("[")
            ? JSON.parse(tags)
            : tags.split(/[、,;；]/).filter(Boolean);
      }
      for (const [w, pairs] of links)
        for (const p of pairs) {
          const hits = works.filter(
            (v) => v !== w && summary(v.editions[0]) === p.文献,
          );
          if (
            hits.length === 1 &&
            p.类型 &&
            !hits[0].links.some((l) => l.to === w.id) &&
            !w.links.some((l) => l.to === hits[0].id)
          )
            w.links.push({ to: hits[0].id, kind: p.类型 });
        }
    } else {
      for (const l of s.split(/\n/).filter(Boolean))
        push(parseCitation(l, rules), l.includes("[J]") ? "论文" : "专著");
    }
  }
  if (!works.length) throw Error("没有可识别的题名。");
  return { works: splitLanguages(works), backup: null };
}
export function zotero(w: Work, e: Edition, rules = defaultRules) {
  const more = otherCredits(e);
  return {
    itemType: "book",
    title: e.title,
    creators: [
      ...primaryCredits(e, rules).map((p) => ({
        name: p.name,
        creatorType: p.role === "编" ? "editor" : "author",
      })),
      ...more.map((c) => ({
        name: c.name,
        creatorType: translator(c.role) ? "translator" : "contributor",
      })),
    ],
    date: e.year,
    url: e.source,
    language: e.language,
    publisher: e.publisher,
    edition: e.edition,
    series: e.series,
    tags: w.tags.map((tag) => ({ tag })),
    numberOfVolumes: String(e.volumes.length || 1),
  };
}
