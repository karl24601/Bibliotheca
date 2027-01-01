import {
  lang,
  languageOrder,
  builtIn,
  languageOptions,
  detectLanguage,
  unknown,
} from "./language";
export * from "./language";
export * from "./responsibility";
export * from "./citationRules";
import {
  givenFirstName,
  creditText,
  credits,
  tidyCredit,
  visibleCredits,
  splitNames,
} from "./names";
export * from "./names";
import { scheme } from "./catalog";
export type Person = {
  id: string;
  name: string;
  nation: string;
  role: string;
  detached?: boolean;
};
export type Volume = {
  id: string;
  no: string;
  title: string;
  year: string;
  publisher: string;
  credit: string;
};
export type Edition = {
  id: string;
  title: string;
  author: string;
  series: string;
  people: Person[];
  edition: string;
  year: string;
  publisher: string;
  credit: string;
  language: string;

  volumes: Volume[];
  source: string;
};
export type Link = { to: string; kind: string };
export type Work = {
  id: string;
  topic: string;
  editions: Edition[];
  note: string;
  tags: string[];
  star: boolean;
  links: Link[];
  type: string;
  sample?: boolean;
};
export type Feed = { name: string; url: string };
export type Catalog = Record<string, { name: string; note: string }>;
export type Data = {
  rssRules?: { split: string; pattern: string };
  works: Work[];
  topics: string[];
  catalog: Catalog;
  feeds: Feed[];
  countries: string[];
  relations: string[];
  terms: {
    forms: string[];
    fixedForms?: string[];
    fixedRoles?: string[];
    fixedTags?: string[];
    primaryRoles: string[];
    fixedCountries?: string[];
    roles: string[];
    languages: string[];
    tags: string[];
  };
  aliases: Record<string, string[]>;
};
export const types = ["教科书", "专著", "评注"];
export const primaryRoles = ["著", "编"];
export const roles = ["译者", "校对者", "注释者"];
export const defaultRelations = ["文献译介", "理论回应"];
export const relationLabel = (k: string) => (k === "对应语种" ? "文献译介" : k);
const legacyKinds = ["对应语种", "对照阅读", "引用", "理论回应", "延伸阅读"];
export const uniq = (a: string[]) => [
  ...new Set(a.map((s) => s.trim()).filter(Boolean)),
];
// Reject a whole invalid value. Stripping punctuation turns -1 or 1.5 into a different number.
export function positiveInteger(value: unknown, max = Number.MAX_SAFE_INTEGER) {
  if (typeof value !== "string") return "";
  const digits = value.replace(/[０-９]/g, (c) =>
    String.fromCharCode(c.charCodeAt(0) - 0xfee0),
  );
  return /^\d+$/.test(digits) &&
    +digits > 0 &&
    +digits <= max &&
    digits.length <= String(max).length
    ? digits
    : "";
}

export function editionNumber(input: unknown) {
  const s = String(input || "")
    .normalize("NFKC")
    .trim();
  if (!s) return "";
  if (/^初版|^首版|^first/i.test(s)) return "1";
  const n = s.match(/\d+/)?.[0];
  if (n) return Number(n) > 0 && Number(n) <= 9999 ? String(Number(n)) : "";
  const c = s
    .replace(/^第\s*/, "")
    .replace(/\s*版$/, "")
    .replace(/两/g, "二");
  if (!/^[零〇一二三四五六七八九十百千]+$/.test(c)) return "";
  let total = 0,
    d = 0;
  for (const v of c) {
    const z = "零一二三四五六七八九".indexOf(v);
    if (z >= 0) d = z;
    else if (v !== "〇") {
      total += (d || 1) * 10 ** " 十百千".indexOf(v);
      d = 0;
    }
  }
  return total + d > 0 && total + d <= 9999 ? String(total + d) : "";
}
export type EditionFormats = Record<string, string>;
// Book citation examples: RUC Law, Nagasaki University Library, Chicago,
// Heidelberg Law, Presses de l’Université de Montréal, HAN APA, Bologna LDT,
// UNI APA, IPBeja and StGMU GOST. For classical works use the edition of
// the printed book (Oxford Classics ed. 2, Athens APA 2η έκδ.).
export const defaultFormats: EditionFormats = {
  中文: "第 {n} 版",
  日文: "第 {n} 版",
  英文: "{n}{suffix} ed.",
  德文: "{n}. Aufl.",
  法文: "{n}{suffix} éd.",
  意大利文: "{n}ª ed.",
  西班牙文: "{n}.ª ed.",
  葡萄牙文: "{n}.ª ed.",
  俄文: "{n}-е изд.",
  古希腊文: "{n}η έκδ.",
  荷兰文: "{n}e druk",
  拉丁文: "ed. {n}",
};
const editionLocale = (language: string) =>
  lang(language.replace(/^([a-z]{2})[-_][a-z]{2}$/i, "$1"));
let activeFormats: EditionFormats = {};
export function setEditionFormats(values: EditionFormats) {
  if (
    !values ||
    Array.isArray(values) ||
    typeof values !== "object" ||
    Object.entries(values).some(
      ([k, v]) =>
        !k.trim() ||
        typeof v !== "string" ||
        v.length > 100 ||
        /[\n\r]/.test(v),
    )
  )
    throw Error("版次格式无效");
  activeFormats = Object.fromEntries(
    Object.entries(values).map(([k, v]) => [lang(k), v]),
  );
  return activeFormats;
}
export function editionPattern(language: string, formats = activeFormats) {
  const key = editionLocale(language);
  return (
    (Object.hasOwn(formats, key) ? formats[key] : "") ||
    (Object.hasOwn(defaultFormats, key) ? defaultFormats[key] : "{n}")
  );
}
export function ordinal(
  input: string,
  language = "中文",
  formats = activeFormats,
) {
  const rendered = renderOrdinal(input, language, formats);
  return rendered
    .replace(/([\p{Script=Han}])\s*(\d+)/gu, "$1 $2")
    .replace(/(\d+)\s*([\p{Script=Han}])/gu, "$1 $2");
}
function renderOrdinal(
  input: string,
  language = "中文",
  formats = activeFormats,
) {
  const s = editionNumber(input);
  if (!s) return "";
  const n = +s,
    locale = editionLocale(language);
  let suffix = "";
  if (locale === "英文")
    suffix =
      n % 100 >= 11 && n % 100 <= 13
        ? "th"
        : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ||
          "th";
  if (locale === "法文") suffix = n === 1 ? "ʳᵉ" : "ᵉ";
  const tpl = editionPattern(locale, formats).trim();
  if (/\{(?:n|N|数字|版次)\}|#|%d/.test(tpl))
    return tpl
      .replace(/\{(?:n|N|数字|版次)\}|#|%d/g, s)
      .replaceAll("{suffix}", suffix);
  if (/\d+/.test(tpl)) return tpl.replace(/\d+/, s);
  return (s + " " + tpl).trim();
}

export const newest = (editions: Edition[]) =>
  [...editions].sort(
    (a, b) =>
      (Number(b.year) || 0) - (Number(a.year) || 0) ||
      (Number(b.edition) || 0) - (Number(a.edition) || 0),
  );
export function missing(rows: Work[]) {
  for (const w of rows)
    for (const v of w.editions) {
      if (
        !v.title.trim() ||
        !v.people.some((p) => p.name.trim()) ||
        !/^\d{4}$/.test(v.year) ||
        Number(v.year) === 0
      )
        return (
          (v.title || "未命名文献") + " 需要填写标题、主要责任者和四位数年份。"
        );
      if (v.edition && !/^[1-9]\d{0,3}$/.test(v.edition))
        return "版次请填写 1 至 9999 的整数。";
    }
  return "";
}

export const uid = () => crypto.randomUUID();
export const norm = (s: string) =>
  (s || "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[\s\p{P}\p{S}]/gu, "");
export const parts = (s: string) =>
  (s || "")
    .split(/[，;；、\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);
export const loose = "未归类";
export const parent = (c: string) =>
  c.includes(".") ? c.slice(0, c.lastIndexOf(".")) : "";
export const inside = (c: string, root: string) =>
  !root || c === root || c.startsWith(root + ".");
const comparePart = new Intl.Collator("en", {
  numeric: true,
  caseFirst: "upper",
});
// Compare by segments, keeping each subtree together even at the Z / AA boundary.
export const codes = (c: Catalog) =>
  Object.keys(c).sort((a, b) => {
    const left = a.split("."),
      right = b.split(".");
    for (let i = 0; i < Math.min(left.length, right.length); i++) {
      const x = left[i],
        y = right[i];
      if (x === y) continue;
      const xAlpha = /^[A-Za-z]+$/.test(x),
        yAlpha = /^[A-Za-z]+$/.test(y);
      if (xAlpha && yAlpha && x.length !== y.length) return x.length - y.length;
      if (xAlpha !== yAlpha) return xAlpha ? 1 : -1;
      return comparePart.compare(x, y) || x.localeCompare(y, "en");
    }
    return left.length - right.length;
  });
export const children = (d: Data, p = "") =>
  d.topics.filter((c) => parent(c) === p);
export const label = (c: Catalog, k: string) =>
  c[k] ? k + "  " + c[k].name : k;
export const domainOption = (catalog: Catalog, k: string) =>
  "　".repeat(k.split(".").length - 1) + label(catalog, k);
export function summary(e?: Partial<Edition>, withTitle = true) {
  if (!e) return "";
  const author = e.people?.length
    ? e.people
        .map((p) => p.name)
        .filter(Boolean)
        .join("、")
    : e.author;
  return [withTitle && e.title, author, e.year].filter(Boolean).join("・");
}
export function ancestry(k: string) {
  return k ? k.split(".").map((_, i, a) => a.slice(0, i + 1).join(".")) : [];
}
export const trail = (c: Catalog, k: string) =>
  ancestry(k)
    .map((t) => c[t]?.name || t)
    .join(" / ");
export function counts(works: Work[]) {
  const m: Record<string, number> = {};
  for (const w of works)
    for (const k of ancestry(w.topic)) m[k] = (m[k] || 0) + 1;
  return m;
}
export const empty = (): Data => ({
  works: [],
  catalog: structuredClone(scheme),
  topics: codes(scheme),
  feeds: [],
  countries: [],
  relations: [...defaultRelations],
  terms: {
    forms: [...types],
    primaryRoles: [...primaryRoles],
    roles: [...roles],
    languages: languageOrder([], true),
    tags: [],
  },
  aliases: {},
});
function nextCode(code: string) {
  const leaf = code.split(".").at(-1)!;
  const prefix = code.slice(0, -leaf.length);
  if (/\d$/.test(leaf))
    return (
      prefix +
      leaf.replace(/\d+$/, (d) =>
        String(BigInt(d) + 1n).padStart(d.length, "0"),
      )
    );
  const letters = leaf.match(/[A-Za-z]+$/)![0];
  const seq = letters.split("");
  for (let i = seq.length - 1; i >= 0; i--) {
    if (!/[zZ]/.test(seq[i])) {
      seq[i] = String.fromCharCode(seq[i].charCodeAt(0) + 1);
      break;
    }
    seq[i] = seq[i] === "z" ? "a" : "A";
    if (!i) seq.unshift(seq[0]);
  }
  return prefix + leaf.slice(0, -letters.length) + seq.join("");
}
// Compute all replacements against the original codes. A shifted branch must never
// be shifted twice, and previewing a slot must leave the SQLite data untouched.
export function siblingPlan(d: Data, after: string) {
  const anchor = d.catalog[after] ? after : children(d).at(-1);
  const code = anchor ? nextCode(anchor) : "A";
  const shifts = new Map<string, string>();
  for (let t = code; d.catalog[t]; t = nextCode(t)) shifts.set(t, nextCode(t));
  const depth = code.split(".").length;
  function map(t: string) {
    const root = t.split(".").slice(0, depth).join(".");
    const next = shifts.get(root);
    return next ? next + t.slice(root.length) : t;
  }
  function insert(name: string): Data {
    if (!name.trim()) throw Error("请填写领域名称。");
    const catalog: Catalog = Object.fromEntries(
      d.topics.map((t) => {
        const k = map(t),
          item = d.catalog[t];
        // The built-in notes often start with their own code.
        const note =
          k !== t && item.note.startsWith(t + " ")
            ? k + item.note.slice(t.length)
            : item.note;
        return [k, { ...item, note }];
      }),
    );
    catalog[code] = { name: name.trim(), note: "" };
    return {
      ...d,
      catalog,
      topics: codes(catalog),
      works: d.works.map((w) => ({ ...w, topic: map(w.topic) })),
    };
  }
  return { code, map, insert };
}
export function removeDomain(d: Data, root: string): Data {
  if (!root || !d.catalog[root]) throw Error("请选择要删除的目录。");
  const catalog = Object.fromEntries(
    Object.entries(d.catalog).filter(([k]) => !inside(k, root)),
  );
  return {
    ...d,
    catalog,
    topics: codes(catalog),
    works: d.works.map((w) =>
      inside(w.topic, root) ? { ...w, topic: loose } : w,
    ),
  };
}
export const domainMove = (old: string, code: string) => (t: string) =>
  old && inside(t, old) ? code + t.slice(old.length) : t;
export function recode(
  d: Data,
  old: string,
  code: string,
  name: string,
  note: string,
) {
  if (!name.trim() || !/^([A-Z]+)(?:\.[a-zA-Z0-9]+)*$/.test(code))
    throw Error("编码须由大写字母开头，子级使用英文句点分隔字母或数字。");
  if (old && old !== code && inside(code, old))
    throw Error("无法把目录移到其子目录内。");
  if (parent(code) && !d.catalog[parent(code)]) throw Error("父目录不存在。");
  if (code !== old && d.catalog[code]) throw Error("该编码已存在。");
  const map = domainMove(old, code);
  const catalog: Catalog = Object.fromEntries(
    d.topics.map((c) => [map(c), d.catalog[c]]),
  );
  catalog[code] = { name: name.trim(), note: note.trim() };
  return {
    ...d,
    catalog,
    topics: codes(catalog),
    works: d.works.map((w) => ({ ...w, topic: map(w.topic) })),
  };
}
export const person = (
  name = "",
  nation = "",
  id = "",
  role: Person["role"] = "著",
): Person => ({ role, id, name, nation });
const nations: Record<string, string> = {
  英: "英国",
  法: "法国",
  德: "德国",
  美: "美国",
  中: "中国",
  奥: "奥地利",
  意: "意大利",
  日: "日本",
  俄: "俄罗斯",
  荷: "荷兰",
  瑞士: "瑞士",
  加: "加拿大",
  澳: "澳大利亚",
  韩: "韩国",
  西: "西班牙",
};
export function readPeople(author: string, nat = "", mixed = false) {
  const nats = nat.split(/[、；;]/);
  return splitNames(author.replace(/;/g, "；") + (mixed ? "；" : ""))
    .map((s, i) => {
      const m = s.match(
        /^[\[［【(（]\s*([^\]】)）］]{1,16}?)\s*[\]】)）］]\s*(.*)/,
      );
      const country = nats[i] || m?.[1] || "";
      return person((m?.[2] || s).trim(), nations[country] || country);
    })
    .filter((x) => x.name);
}
// A single inverted Western name is one person even without a second person
// or a slash to give the general-purpose name splitter a hint.
export function catalogPeople(text: string, mixed = false) {
  const value = text
    .replace(/^\s*[\[［【(（][^\]】)）］]{1,16}[\]】)）］]\s*/u, "")
    .trim();
  return readPeople(text, "", mixed || givenFirstName(value) !== value);
}
export function onlineEdition(
  v: Partial<Edition>,
  givenFirst = false,
): Partial<Edition> {
  const order = (s: string) => (givenFirst ? givenFirstName(s) : s);
  const people = (
    v.people?.length ? v.people : catalogPeople(v.author || "")
  ).map((p) => ({ ...p, name: order(p.name) }));
  const credit = creditText(
    credits(v.credit || "").map((p) => ({ ...p, name: order(p.name) })),
  );
  return {
    ...v,
    people,
    author: people.map((p) => p.name).join("、"),
    credit,
    language: detectLanguage(v.title, v.publisher, v.language),
  };
}
export const volume = (n: number, v: Partial<Volume> = {}): Volume => ({
  id: v.id || uid(),
  no: v.no || "第 " + n + " 卷",
  title: v.title || "",
  year: v.year || "",
  publisher: v.publisher || "",
  credit: tidyCredit(v.credit || ""),
});
export function blank(v: Partial<Edition> = {}): Edition {
  const people = (v.people?.length ? v.people : readPeople(v.author || "")).map(
    (p) => ({
      ...person(p.name, p.nation, p.id, p.role ?? "著"),
      ...(p.detached ? { detached: true } : {}),
    }),
  );
  return {
    id: v.id || uid(),
    title: v.title || "",
    series: v.series || "",
    people,
    author: people.map((p) => p.name).join("、"),
    edition: editionNumber(v.edition),
    year: String(v.year || ""),
    credit: tidyCredit(v.credit || ""),
    publisher: v.publisher || "",
    language: lang(v.language),
    source: v.source || "",
    volumes: (v.volumes || []).map((z, i) =>
      volume(i + 1, {
        ...z,
        no: z.no || defaultVolume(i + 1, v.volumes!.length),
      }),
    ),
  };
}
export function forEntry(v: Partial<Edition> = {}) {
  const language =
    v.language === unknown
      ? unknown
      : detectLanguage(v.title, v.publisher, v.language);
  const e = blank({ ...v, language, edition: editionNumber(v.edition) || "1" });
  if (language === "中文")
    e.people = e.people.map((p) => ({ ...p, nation: p.nation || "中国" }));
  return e;
}
export const newWork = (
  topic = loose,
  e?: Partial<Edition>,
  type = "专著",
): Work => ({
  id: uid(),
  topic: topic || loose,
  editions: [e?.id ? blank(e) : forEntry(e)],
  note: "",
  star: false,
  links: [],
  tags: [],
  type: type.trim(),
  sample: false,
});
export function authors(works: Work[], aliases: Data["aliases"] = {}) {
  const map = new Map<
    string,
    { id: string; name: string; nation: string; names: string[]; works: Work[] }
  >();
  for (const w of works)
    for (const e of w.editions)
      for (const p of e.people) {
        if (!p.name) continue;
        if (!map.has(p.id)) map.set(p.id, { ...p, names: [], works: [] });
        const a = map.get(p.id)!;
        if (!a.names.includes(p.name)) a.names.push(p.name);
        if (!a.works.includes(w)) a.works.push(w);
        if (p.nation) a.nation = p.nation;
      }
  for (const a of map.values())
    a.names = uniq([...a.names, ...(aliases[a.id] || [])]);
  return [...map.values()].sort((a, b) =>
    a.name.localeCompare(b.name, "zh-CN"),
  );
}
export type Profile = ReturnType<typeof authors>[number];
export const matchingAuthors = (profiles: Profile[], name: string) => {
  const key = norm(name);
  if (!key)
    return name.trim()
      ? profiles.filter((p) => p.names.some((n) => n.includes(name.trim())))
      : profiles;
  return profiles.filter((p) => p.names.some((n) => norm(n).includes(key)));
};
export function findAuthor(profiles: Profile[], name: string) {
  const key = norm(name);
  if (!key) return;
  const hits = matchingAuthors(profiles, name);
  const exact = hits.filter((p) => p.names.some((n) => norm(n) === key));
  const candidates = exact.length ? exact : hits;
  return candidates.length === 1 ? candidates[0] : undefined;
}
// Only enrich the edition currently in the editor. Never replace the work or its siblings.
export function supplementEdition(
  current: Edition,
  incoming: Partial<Edition>,
  profiles: Profile[] = [],
  replaceDefault = false,
  normalizeByline = false,
): Edition {
  const keep = (old: string, next?: string) =>
    old.trim() ? old : (next || "").trim();
  const language =
    lang(current.language) === unknown
      ? lang(incoming.language)
      : current.language;
  const people = current.people.map((p) => ({ ...p }));
  const byName = new Map<string, Profile | null>();
  for (const profile of profiles) {
    for (const name of profile.names) {
      const k = norm(name);
      if (!k) continue;
      const prev = byName.get(k);
      byName.set(
        k,
        prev === undefined || prev?.id === profile.id ? profile : null,
      );
    }
  }
  const identical = (a: string, b: string, id = "", detached = false) => {
    if (
      norm(a) === norm(b) ||
      (normalizeByline && norm(givenFirstName(a)) === norm(givenFirstName(b)))
    )
      return true;
    if (detached) return false;
    const left = id || byName.get(norm(a))?.id;
    return !!left && left === byName.get(norm(b))?.id;
  };
  const additions = incoming.people?.some((p) => p.name.trim())
    ? incoming.people
    : readPeople(incoming.author || "");
  for (const p of additions) {
    const name = p.name.trim();
    if (!name) continue;
    const role = p.role ?? "著";
    const existing = people.find(
      (v) =>
        v.name.trim() &&
        v.role === role &&
        identical(v.name, name, v.id, v.detached),
    );
    const profile = byName.get(norm(name));
    const nation =
      profile?.nation || p.nation || (language === "中文" ? "中国" : "");
    if (existing) {
      if (!existing.nation) existing.nation = nation;
      continue;
    }
    const blank = people.findIndex((v) => !v.name.trim() && v.role === role);
    const next = person(
      name,
      (blank >= 0 && people[blank].nation) || nation,
      profile?.id || "",
      role,
    );
    if (blank >= 0) people[blank] = next;
    else people.push(next);
  }
  const other = credits(current.credit);
  let changed = false;
  for (const entry of credits(incoming.credit || "")) {
    const name = entry.name.trim();
    if (
      !name ||
      other.some(
        (c) =>
          c.role === entry.role && c.name.trim() && identical(c.name, name),
      )
    )
      continue;
    const blank = other.findIndex(
      (c) => c.role === entry.role && !c.name.trim(),
    );
    if (blank >= 0) other[blank] = { ...entry, name };
    else other.push({ ...entry, name });
    changed = true;
  }
  const fetched = editionNumber(incoming.edition);
  return {
    ...current,
    title: keep(current.title, incoming.title),
    people,
    author: people
      .map((p) => p.name)
      .filter(Boolean)
      .join("、"),
    language,
    edition:
      (!current.edition.trim() ||
        (replaceDefault && current.edition === "1")) &&
      fetched
        ? fetched
        : current.edition,
    year: keep(
      current.year,
      /^\d{4}$/.test(String(incoming.year || "")) ? String(incoming.year) : "",
    ),
    publisher: keep(current.publisher, incoming.publisher),
    series: keep(current.series, incoming.series),
    credit: changed ? creditText(other) : current.credit,
    source: keep(current.source, incoming.source),
  };
}

export const authorKey = (p: Person) => norm(p.name) + "#" + norm(p.nation);
export function assignPeople(works: Work[]) {
  const known = new Map<string, Set<string>>();
  function mark(p: Person) {
    if (!p.id || !p.name) return;
    for (const k of [authorKey(p), norm(p.name)]) {
      if (!known.has(k)) known.set(k, new Set());
      known.get(k)!.add(p.id);
    }
  }
  for (const w of works)
    for (const e of w.editions) for (const p of e.people) mark(p);
  const countries = new Map<string, string>();
  const updated = works.map((w) => ({
    ...w,
    editions: w.editions.map((e) => {
      const people = (e.people.length ? e.people : readPeople(e.author))
        .filter((p) => p.name.trim())
        .map((x) => {
          const p = { ...x, name: x.name.trim(), nation: x.nation.trim() };
          const hit =
            known.get(authorKey(p)) ||
            (!p.nation || known.has(norm(p.name) + "#")
              ? known.get(norm(p.name))
              : undefined);
          if (!p.id) p.id = hit?.size === 1 ? [...hit][0] : uid();
          mark(p);
          if (p.nation && !countries.has(p.id)) countries.set(p.id, p.nation);
          return p;
        });
      return { ...e, author: people.map((p) => p.name).join("、"), people };
    }),
  }));
  for (const w of updated)
    for (const e of w.editions)
      for (const p of e.people)
        if (!p.nation) p.nation = countries.get(p.id) || "";
  for (const w of updated) w.editions = newest(w.editions);
  return updated;
}
export const legacyCodes: Record<string, string> = {
  法理学: "A",
  民法学: "D",
  法律史: "C",
  社会学: "B.c",
};
export function locate(catalog: Catalog, input: string) {
  if (!input || input === loose) return loose;
  const code = input.split(/\s/)[0];
  if (catalog[code]) return code;
  if (legacyCodes[input] && catalog[legacyCodes[input]])
    return legacyCodes[input];
  const hits = Object.keys(catalog).filter((k) => catalog[k].name === input);
  return hits.length === 1 ? hits[0] : loose;
}
// The original entry ID follows its primary language. Other languages become linked bibliographic items.
export function splitLanguages(old: any[]): Work[] {
  const out: Work[] = [];
  for (const w of old) {
    const legacyDescriptions = new Map<string, string>();
    const groups = new Map<string, Edition[]>();
    // A cleared language must not split a multi-edition work on restore.
    const cleared = w.editions.every((e: Edition) => e.language === unknown);
    for (const raw of w.editions) {
      const e = blank(raw);
      // Old editions had no per-person role. Upgrade only their generated volume numbers.
      if (
        !raw.people?.some((v: Person) => typeof v.role === "string") &&
        e.volumes.length <= 3
      ) {
        const count = e.volumes.length;
        e.volumes.forEach((v, i) => {
          if (
            (count === 2 && v.no === ["上卷", "下卷"][i]) ||
            v.no === "第 " + (i + 1) + " 卷"
          )
            v.no = defaultVolume(i + 1, count);
        });
      }
      if (
        raw.edition &&
        (!e.edition ||
          /修订|增订|增补|重印|影印|校订|重排|revis|expanded/i.test(
            raw.edition,
          ))
      )
        legacyDescriptions.set(
          e.id,
          [e.title, e.year, "原版次", raw.edition].filter(Boolean).join("・"),
        );
      e.language = lang(raw.language);
      const key = e.language === unknown && !cleared ? e.id : e.language;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(e);
    }
    const separated = [...groups.values()].map(
      (editions, i) =>
        ({
          id: i ? uid() : w.id,
          topic: w.topic,
          tags: uniq(w.tags || []),
          type: w.type?.trim() ?? "专著",
          star: !!w.star,
          note: [w.note, ...editions.map((e) => legacyDescriptions.get(e.id))]
            .filter(Boolean)
            .join("\n"),
          sample: !!w.sample,
          editions,
          links: i ? [] : [...(w.links || [])],
        }) as Work,
    );
    for (const w2 of separated.slice(1))
      separated[0].links.push({
        to: w2.id,
        kind: [w2, separated[0]].some(
          (w) => w.editions[0].language === "未识别语言",
        )
          ? "未识别语言"
          : "文献译介",
      });
    out.push(...separated);
  }
  return assignPeople(out);
}
export function backupRules(v: any) {
  if (v == null) return {};
  if ([v.pattern, v.split].some((s) => typeof s !== "string" || s.length > 512))
    throw Error("订阅识别规则无效");
  return {
    rssRules: { split: v.split as string, pattern: v.pattern as string },
  };
}
// Keep portable data independent of the desktop registry, file paths, local
// OCR jobs and credentials. Only explicit bibliographic fields cross this boundary.
export function portableBackup(d: Data, rules: unknown = d.rssRules): Data {
  const {
    forms,
    roles,
    languages,
    tags,
    fixedForms,
    fixedCountries,
    fixedRoles,
    fixedTags,
  } = d.terms;
  return {
    ...backupRules(rules),
    topics: d.topics,
    catalog: Object.fromEntries(
      d.topics.map((t) => [
        t,
        { name: d.catalog[t].name, note: d.catalog[t].note },
      ]),
    ),
    countries: d.countries,
    relations: d.relations,
    terms: {
      primaryRoles: d.terms.primaryRoles ?? primaryRoles,
      forms,
      roles,
      languages,
      tags,
      ...(fixedForms && { fixedForms }),
      ...(fixedRoles && { fixedRoles }),
      ...(fixedTags && { fixedTags }),
      ...(fixedCountries && { fixedCountries }),
    },
    aliases: Object.fromEntries(
      Object.entries(d.aliases).map(([id, names]) => {
        if (!Array.isArray(names) || names.some((n) => typeof n !== "string"))
          throw Error("作者别名无效");
        return [id, names];
      }),
    ),
    feeds: d.feeds.map(({ name, url }) => ({ name, url })),
    works: d.works.map(
      ({ id, type, note, topic, tags, star, sample, links, editions }) => ({
        id,
        type,
        note,
        topic,
        tags,
        star: !!star,
        sample: !!sample,
        links: links.map(({ to, kind }) => ({ to, kind })),
        editions: editions.map(
          ({
            id,
            title,
            author,
            series,
            people,
            edition,
            year,
            publisher,
            credit,
            language,
            volumes,
            source,
          }) => ({
            id,
            title,
            author,
            series,
            edition,
            year,
            publisher,
            credit,
            language,
            source,
            people: people.map(({ id, name, nation, role, detached }) => ({
              id,
              name,
              nation,
              role,
              ...(detached ? { detached: true } : {}),
            })),
            volumes: volumes.map(
              ({ id, no, title, year, publisher, credit }) => ({
                id,
                no,
                title,
                year,
                publisher,
                credit,
              }),
            ),
          }),
        ),
      }),
    ),
  };
}
const originalTopics = codes(scheme);
export function hasBackupContent(d: Data | null) {
  return (
    !!d &&
    (!!d.works.length ||
      !!d.feeds.length ||
      !!d.rssRules ||
      !!d.countries.length ||
      JSON.stringify(d.terms.forms) !== JSON.stringify(types) ||
      JSON.stringify(d.terms.roles) !== JSON.stringify(roles) ||
      JSON.stringify(d.terms.primaryRoles ?? primaryRoles) !==
        JSON.stringify(primaryRoles) ||
      !!d.terms.tags.length ||
      JSON.stringify(d.terms.languages) !== JSON.stringify(builtIn) ||
      JSON.stringify(d.relations) !== JSON.stringify(defaultRelations) ||
      !!Object.keys(d.aliases).length ||
      d.topics.length !== originalTopics.length ||
      d.topics.some(
        (t, i) =>
          t !== originalTopics[i] ||
          d.catalog[t].name !== scheme[t]?.name ||
          d.catalog[t].note !== scheme[t]?.note,
      ))
  );
}

export function migrate(d: any): Data {
  if (
    !d ||
    !Array.isArray(d.works) ||
    !Array.isArray(d.topics) ||
    !Array.isArray(d.feeds) ||
    d.works.some((w: any) => !Array.isArray(w.editions) || !w.editions.length)
  )
    throw Error("备份结构无效");
  const catalog: Catalog = d.catalog
    ? structuredClone(d.catalog)
    : structuredClone(scheme);
  const works = splitLanguages(d.works);
  for (const w of works) {
    const code = locate(catalog, w.topic);
    if (w.topic && code === loose && w.topic !== loose)
      w.note = [w.note, "原知识领域・" + w.topic].filter(Boolean).join("\n");
    w.topic = code;
  }
  return organize({
    catalog,
    topics: codes(catalog),
    works,
    feeds: d.feeds,
    ...backupRules(d.rssRules),
    countries: d.countries || [],
    terms: d.terms || empty().terms,
    relations: d.terms
      ? d.relations || []
      : (d.relations || []).filter((k: string) => !legacyKinds.includes(k)),
    aliases: d.aliases || {},
  });
}
// Clear only explicitly removed values. The same operation applies to the open draft.
export function optionRemoval(
  before: Pick<Data, "countries" | "terms">,
  after: Pick<Data, "countries" | "terms">,
) {
  const removed = (values: string[], next: string[]) => {
    const kept = new Set(next);
    return new Set(values.filter((v) => !kept.has(v)));
  };
  const countries = removed(before.countries, after.countries);
  const forms = removed(before.terms.forms, after.terms.forms);
  const languages = removed(before.terms.languages, after.terms.languages);
  const tags = removed(before.terms.tags, after.terms.tags);
  const main = removed(
    before.terms.primaryRoles ?? primaryRoles,
    after.terms.primaryRoles ?? primaryRoles,
  );
  const other = removed(before.terms.roles, after.terms.roles);
  const hasRole = (v: { credit: string }) =>
    credits(v.credit).some((p) => other.has(p.role));
  const affected = (w: Work) =>
    forms.has(w.type) ||
    (tags.size > 0 && w.tags.some((t) => tags.has(t))) ||
    (countries.size + languages.size + main.size + other.size > 0 &&
      w.editions.some(
        (e) =>
          languages.has(e.language) ||
          e.people.some((p) => countries.has(p.nation) || main.has(p.role)) ||
          (other.size > 0 && (hasRole(e) || e.volumes.some(hasRole))),
      ));
  const clearCredit = (v: { credit: string }) =>
    other.size && hasRole(v)
      ? creditText(
          credits(v.credit).map((c) =>
            other.has(c.role) ? { ...c, role: "" } : c,
          ),
        )
      : v.credit;
  const clear = (w: Work): Work => {
    if (!affected(w)) return w;
    return {
      ...w,
      type: forms.has(w.type) ? "" : w.type,
      tags: w.tags.filter((t) => !tags.has(t)),
      editions: w.editions.map((e) => ({
        ...e,
        language: languages.has(e.language) ? unknown : e.language,
        people: e.people.map((p) => ({
          ...p,
          nation: countries.has(p.nation) ? "" : p.nation,
          role: main.has(p.role) ? "" : p.role,
        })),
        credit: clearCredit(e),
        volumes: e.volumes.map((v) => ({ ...v, credit: clearCredit(v) })),
      })),
    };
  };
  return { affected, clear };
}
// Keep the saved order. Only explicitly managed options survive their last use.
function orderedOptions(previous: string[], available: string[]) {
  const values = new Set(uniq(available));
  return uniq([...previous, ...values]).filter((x) => values.has(x));
}
export function catalogOptions(
  works: Work[],
  terms?: Data["terms"] | null,
  countries: string[] = [],
) {
  const editions = works.flatMap((w) => w.editions);
  const fixedForms = terms?.fixedForms && uniq(terms.fixedForms);
  const fixedRoles = terms?.fixedRoles && uniq(terms.fixedRoles);
  const fixedTags = terms?.fixedTags && uniq(terms.fixedTags);
  const fixedCountries = terms?.fixedCountries && uniq(terms.fixedCountries);
  return {
    terms: {
      forms: orderedOptions(terms?.forms ?? [], [
        ...(fixedForms ?? types),
        ...works.map((w) => w.type),
      ]),
      ...(fixedForms && { fixedForms }),
      ...(fixedRoles && { fixedRoles }),
      ...(fixedTags && { fixedTags }),
      ...(fixedCountries && { fixedCountries }),
      languages: languageOptions([
        ...(terms?.languages ?? builtIn),
        ...editions.map((e) => e.language),
      ]),
      primaryRoles: uniq([
        ...(terms?.primaryRoles ?? primaryRoles),
        ...editions.flatMap((e) => e.people.map((p) => p.role)),
      ]),
      roles: orderedOptions(terms?.roles ?? [], [
        ...(fixedRoles ?? roles),
        ...editions
          .flatMap((e) =>
            [e, ...e.volumes].flatMap((v) =>
              credits(v.credit).map((c) => c.role),
            ),
          )
          .filter((t) => t !== "其他责任者"),
      ]),
      tags: orderedOptions(terms?.tags ?? [], [
        ...(fixedTags ?? []),
        ...works.flatMap((w) => w.tags),
      ]),
    },
    countries: orderedOptions(countries, [
      ...(fixedCountries ?? []),
      ...editions.flatMap((e) => e.people.map((p) => p.nation)),
    ]),
  };
}
export function organize(d: Data): Data {
  const works = assignPeople(
    d.works.map((w) => ({
      ...w,
      links: w.links.map((l) => ({ ...l, kind: relationLabel(l.kind) })),
      tags: uniq(w.tags || []),
      type: w.type?.trim() ?? "专著",
      editions: w.editions.map((e) => blank(e)),
    })),
  );
  const ids = new Set(
    works.flatMap((w) => w.editions.flatMap((e) => e.people.map((p) => p.id))),
  );
  const aliases = Object.fromEntries(
    Object.entries(d.aliases || {})
      .filter(([id]) => ids.has(id))
      .map(([k, v]) => [k, uniq(v)]),
  );
  return {
    ...d,
    works,
    aliases,
    ...catalogOptions(works, d.terms, d.countries),
    relations: uniq([
      ...(d.relations || []).map(relationLabel),
      ...works.flatMap((w) => w.links.map((l) => l.kind)),
    ]),
  };
}
export function haystack(
  w: Work,
  catalog: Catalog = scheme,
  incoming: string[] = [],
) {
  return norm(
    [
      w.topic,
      trail(catalog, w.topic),
      w.note,
      ...w.tags,
      w.type,
      ...w.links.map((l) => l.kind),
      ...incoming,
      ...w.editions.flatMap((e) => [
        e.title,
        e.series,
        e.author,
        ...e.people.flatMap((p) => [p.nation, p.role]),
        visibleCredits(e.credit),
        e.year,
        e.publisher,
        ordinal(e.edition, e.language),
        e.edition,
        e.language,
        (e.volumes.length || 1) + " 册",
        ...e.volumes.flatMap((v) => [
          v.no,
          v.title,
          visibleCredits(v.credit),
          v.year,
          v.publisher,
        ]),
      ]),
    ].join(" "),
  );
}
export function publicationLine(e: Edition) {
  const edition = ordinal(e.edition, e.language);
  return (
    [e.year, edition, e.volumes.length > 1 ? e.volumes.length + " 册" : ""]
      .filter(Boolean)
      .join("・") || "—"
  );
}
export function connections(w: Work, works: Work[]) {
  return works.flatMap((v) => {
    const l = w.links.find((l) => l.to === v.id),
      r = v.links.find((l) => l.to === w.id);
    return l || r ? [{ work: v, kind: l?.kind || r!.kind, reverse: !l }] : [];
  });
}
export function combine(works: Work[], main: string, sources: string[]) {
  const merged = new Set(sources);
  const primary = works.find((w) => w.id === main);
  if (
    !primary ||
    merged.has(main) ||
    lang(primary.editions[0].language) === "未识别语言"
  )
    throw Error("请先确定主条目和语言。");
  const entries = [primary, ...works.filter((w) => merged.has(w.id))];
  if (
    new Set(entries.flatMap((w) => w.editions.map((e) => lang(e.language))))
      .size !== 1
  )
    throw Error("不同语言请分别建档，在文献详情中建立对应关系。");
  return works
    .filter((w) => !merged.has(w.id))
    .map((w) => {
      const all = w.id === main ? entries : [w];
      const links: Link[] = [];
      const seen = new Set([w.id]);
      for (const entry of all) {
        for (const link of entry.links) {
          const to = merged.has(link.to) ? main : link.to;
          if (seen.has(to)) continue;
          seen.add(to);
          links.push(to === link.to ? link : { ...link, to });
        }
      }
      return w.id !== main
        ? { ...w, links }
        : {
            ...w,
            sample: false,
            links,
            tags: uniq(all.flatMap((w) => w.tags)),
            star: all.some((v) => v.star),
            note: all
              .map((v) => v.note)
              .filter(Boolean)
              .join("\n"),
            editions: newest(all.flatMap((v) => v.editions)),
          };
    });
}
export function separate(works: Work[], id: string, edition: string) {
  const prev = works.find((w) => w.id === id),
    ed = prev?.editions.find((e) => e.id === edition);
  if (!prev || !ed || prev.editions.length < 2) throw Error("需要至少两个版本");
  const next = newWork(prev.topic, ed, prev.type);
  next.note = prev.note;
  next.tags = [...prev.tags];
  return [
    next,
    ...works.map((w) =>
      w === prev
        ? { ...w, sample: false, editions: w.editions.filter((e) => e !== ed) }
        : w,
    ),
  ];
}
export function drop(works: Work[], ids: string[]) {
  const removed = new Set(ids);
  return works
    .filter((w) => !removed.has(w.id))
    .map((w) => ({ ...w, links: w.links.filter((l) => !removed.has(l.to)) }));
}
export function filesFor(works: Work[]) {
  return works.flatMap((w) =>
    w.editions.flatMap((e) => [
      e,
      ...e.volumes.map((v) => ({
        ...e,
        id: v.id,
        title: [e.title, v.no, v.title === e.title ? "" : v.title]
          .filter(Boolean)
          .join("・"),
        year: v.year || e.year,
        publisher: v.publisher || e.publisher,
        credit: v.credit || e.credit,
      })),
    ]),
  );
}

export const defaultNaming = "{主要责任者}：《{标题}》（{年份}年第{版次}版）";
export const westernNaming = "{主要责任者}, {标题}, {年份}, {版次}";
export type NamingGroup = { languages: string[]; format: string };
export function namingGroups(previous?: string): NamingGroup[] {
  const custom =
    previous &&
    previous !== "作者 - 标题 - 版次 - 年份" &&
    previous !== defaultNaming
      ? previous.replaceAll("作者", "主要责任者")
      : "";
  return [
    { languages: ["中文", "日文"], format: custom || defaultNaming },
    {
      languages: ["英文", "德文", "法文", "意大利文", "拉丁文"],
      format: custom || westernNaming,
    },
  ];
}
export function validNaming(groups: NamingGroup[]) {
  if (!Array.isArray(groups)) return false;
  const seen = new Set<string>();
  return groups.every(
    (g) =>
      g &&
      Array.isArray(g.languages) &&
      g.languages.length &&
      g.languages.every((v: string) => {
        if (typeof v !== "string" || !v.trim() || seen.has(lang(v)))
          return false;
        seen.add(lang(v));
        return true;
      }) &&
      typeof g.format === "string" &&
      g.format.length <= 200 &&
      /主要责任者|标题|版次|年份|出版社|丛书|语言|册数/.test(g.format),
  );
}
export function namingTemplate(language: string) {
  return [
    "英文",
    "德文",
    "法文",
    "荷兰文",
    "意大利文",
    "西班牙文",
    "葡萄牙文",
    "俄文",
    "拉丁文",
    "古希腊文",
  ].includes(lang(language))
    ? westernNaming
    : defaultNaming;
}
function spaced(v: string) {
  return v
    .replace(
      /([\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}])\s*([\p{sc=Latin}\p{sc=Greek}\p{sc=Cyrillic}0-9])/gu,
      "$1 $2",
    )
    .replace(
      /([\p{sc=Latin}\p{sc=Greek}\p{sc=Cyrillic}0-9])\s*([\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}])/gu,
      "$1 $2",
    );
}
export const defaultExtensions =
  "PDF、EPUB、MOBI、AZW3、CAJ、TXT、DOC、DOCX、DJVU";
export function extensions(raw: string) {
  const values = uniq(
    raw
      .toLowerCase()
      .split(/[\s、，,;；|]+/)
      .map((k) => k.replace(/^\*?\./, "")),
  );
  if (
    !values.length ||
    values.some((k) => !/^[a-z0-9][a-z0-9_+-]{0,30}$/.test(k))
  )
    throw Error("文件格式无效");
  return values;
}
export function fileName(
  e: Edition,
  ext: string,
  rules: NamingGroup[] | string = [],
) {
  const format =
    typeof rules === "string"
      ? rules
      : rules.find((g) => g.languages.includes(lang(e.language)))?.format ||
        namingTemplate(e.language);
  const east = format === defaultNaming;
  const names = e.people?.map((p) => p.name.trim()).filter(Boolean);
  const author = (
    names?.length ? names.join(east ? "、" : ", ") : e.author
  ).replace(/\s*[·・‧･]\s*/gu, "·");
  const edition =
    Number(editionNumber(e.edition)) > 1 ? ordinal(e.edition, e.language) : "";
  const map: Record<string, string> = {
    主要责任者: author,
    标题: e.title,
    版次: edition,
    年份: e.year,
    出版社: e.publisher,
    丛书: e.series,
    语言: e.language,
    册数: String(e.volumes.length || 1),
  };
  const details = (e.year ? e.year + " 年" : "") + edition;
  const base = east
    ? (author ? author + "：" : "") +
      "《" +
      e.title +
      "》" +
      (details ? "（" + details + "）" : "")
    : format === westernNaming
      ? [author, e.title, e.year, edition].filter(Boolean).join(", ")
      : format
          .replace(/第\s*\{版次\}\s*版/g, "{版次}")
          .replace(
            /\{?(主要责任者|标题|版次|年份|出版社|丛书|语言|册数)\}?/g,
            (_, key: string) => map[key] || "",
          )
          .replace(/（\s*）|\(\s*\)/g, "")
          .replace(/(?:\s*[,，、-])+\s*$/g, "");
  return safeFileName(spaced(base), ext);
}
export function safeFileName(base: string, ext: string) {
  const clean = base.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim();
  // Preserve complete Unicode characters within a cross-platform filename component.
  let safe = "",
    left = 255 - new TextEncoder().encode(ext).length;
  for (const c of clean) {
    const cp = c.codePointAt(0)!;
    left -= cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
    if (left < 0) break;
    safe += c;
  }
  // Share a final abbreviation point with the extension separator (ed.pdf).
  if (ext) safe = safe.replace(/[. ]+$/, "");
  if (!safe || /^(con|prn|aux|nul|com\d|lpt\d)(?:$|\.)/i.test(safe))
    return "_" + safe + ext;
  return safe + ext;
}

export function defaultVolume(n: number, count: number) {
  if (count === 1) return "全一册";
  if (count === 2) return ["上册", "下册"][n - 1];
  if (count === 3) return ["上册", "中册", "下册"][n - 1];
  return "第 " + n + " 卷";
}
export function renumber(next: Volume[], prev: Volume[]) {
  return next.map((v, i) => {
    const old = prev.findIndex((x) => x.id === v.id);
    const auto =
      old < 0 ||
      v.no === defaultVolume(old + 1, prev.length) ||
      v.no === "第 " + (old + 1) + " 卷";
    return auto ? { ...v, no: defaultVolume(i + 1, next.length) } : v;
  });
}
// Compare contiguous windows at every offset, including alternate author names.
export function smartMatch(
  files: { id: string; name: string }[],
  works: Work[],
  aliases: Data["aliases"] = {},
  onSkip?: (file: string, top: string[]) => void,
  minimum = 4,
) {
  if (!Number.isSafeInteger(minimum) || minimum < 1)
    throw Error("连续字符数应为正整数。");
  const profiles = new Map(authors(works, aliases).map((p) => [p.id, p.names]));
  const windows = new Map<string, Set<number>>();
  const candidates: {
    e: Edition;
    titles: string[];
    names: string[];
    volume?: Volume;
  }[] = [];
  const chars = (s: string) => Array.from(norm(s));
  function add(e: Edition, titles: string[], names: string[], volume?: Volume) {
    const idx = candidates.push({ e, titles, names, volume }) - 1;
    for (const field of [...titles, ...names]) {
      const text = chars(field);
      for (let i = 0; i <= text.length - minimum; i++) {
        const s = text.slice(i, i + minimum).join("");
        if (!windows.has(s)) windows.set(s, new Set());
        windows.get(s)!.add(idx);
      }
    }
  }
  for (const w of works)
    for (const e of w.editions) {
      const names = uniq(
        e.people.flatMap((p) => [
          p.name,
          ...(p.id ? profiles.get(p.id) || [] : []),
        ]),
      );
      add(e, [e.title], names);
      for (const v of e.volumes)
        add(e, uniq([e.title, v.title, e.title + v.no + v.title]), names, v);
    }
  const out: { id: string; match: string }[] = [];
  for (const file of files) {
    const name = norm(file.name.replace(/\.[a-z0-9]{1,8}$/i, "")),
      a = Array.from(name);
    const hits = new Set<number>();
    for (let i = 0; i <= a.length - minimum; i++)
      for (const idx of windows.get(a.slice(i, i + minimum).join("")) || [])
        hits.add(idx);
    const cache = new Map<string, number>();
    function strength(field: string) {
      const key = norm(field);
      if (cache.has(key)) return cache.get(key)!;
      const b = Array.from(key);
      let longest = 0;
      if (key && name.includes(key)) longest = b.length;
      else {
        const lengths = new Uint32Array(b.length + 1);
        for (const c of a)
          for (let j = b.length; j >= 1; j--) {
            lengths[j] = c === b[j - 1] ? 1 + lengths[j - 1] : 0;
            if (lengths[j] > longest) longest = lengths[j];
          }
      }
      const score =
        longest < minimum ? 0 : (2 * longest) / (a.length + b.length);
      cache.set(key, score);
      return score;
    }
    const contains = (v: string) => !!norm(v) && name.includes(norm(v));
    let best = 0,
      match = "",
      top: string[] = [];
    for (const idx of hits) {
      const { e, titles, names, volume: v } = candidates[idx];
      const hasVolume =
        v && (contains(v.no) || (v.title !== e.title && strength(v.title) > 0));
      if (v && !hasVolume) continue;
      const title = Math.max(0, ...titles.map(strength)),
        author = Math.max(0, ...names.map(strength));
      if (!title && !author) continue;
      const score =
        title +
        author * 0.8 +
        0.1 * Number(title > 0 && !author && names.some(contains)) +
        0.12 * Number(contains(v?.year || e.year)) +
        0.08 *
          Number(
            !!e.edition &&
              [ordinal(e.edition, e.language), "第" + e.edition + "版"].some(
                contains,
              ),
          ) +
        0.17 * Number(!!hasVolume);
      if (score > best + 1e-9) {
        best = score;
        match = v?.id || e.id;
        top = [match];
      } else if (Math.abs(score - best) < 1e-9) {
        match = "";
        top.push(v?.id || e.id);
      }
    }
    if (match) out.push({ id: file.id, match });
    else onSkip?.(file.id, top);
  }
  return out;
}

export function hasDuplicate(data: Data, rows: Work[]) {
  const aliases = new Map<string, string>();
  for (const a of authors(data.works, data.aliases)) {
    for (const name of a.names) {
      const k = norm(name);
      aliases.set(k, aliases.has(k) && aliases.get(k) !== a.id ? "" : a.id);
    }
  }
  const fingerprint = (e: Edition) => {
    const names = (e.people.length ? e.people : readPeople(e.author))
      .map((p) => aliases.get(norm(p.name)) || norm(p.name))
      .filter(Boolean)
      .sort();
    return norm(e.title) && names.length && e.year.trim()
      ? JSON.stringify([norm(e.title), names, e.year.trim()])
      : "";
  };
  const known = new Set(
    data.works.flatMap((w) => w.editions.map(fingerprint)).filter(Boolean),
  );
  return rows.some((w) => w.editions.some((e) => known.has(fingerprint(e))));
}
