import { type Data, loose, positiveInteger } from "./model";
import { defaultRelationColor, hexColor } from "./diagram";

export const hideLabels = [
  "空白领域",
  "文献编码",
  "文献数量",
  "单一版本",
  "多个版本",
  "责任方式",
];
export const orders = [
  { k: "作者音序", i: "author", forward: "A–Z", reverse: "Z–A" },
  { k: "标题音序", i: "title", forward: "A–Z", reverse: "Z–A" },
  { k: "添加时间", i: "added", forward: "新到旧", reverse: "旧到新" },
  { k: "出版时间", i: "year", forward: "新到旧", reverse: "旧到新" },
  { k: "版本数量", i: "editions", forward: "多到少", reverse: "少到多" },
] as const;
type Order = (typeof orders)[number]["i"] | "recent";
export const filters = {
  hidden: ["空白领域"],
  // null hides all kinds, including any added later. [] shows all.
  hiddenRelations: null as string[] | null,
  tag: "",
  type: "",
  language: "",
  from: "",
  to: "",
  domain: "",
};
export function hiddenFields(f: typeof filters, relations: string[]) {
  return (f.hiddenRelations ?? relations).length
    ? [...f.hidden, "文献关联"]
    : f.hidden;
}

// A range and a group of checkboxes each occupy one field in the filter menu.
export function filterSummary(f: typeof filters, relations: string[]) {
  const fields = [f.type, f.language, f.domain, f.tag, f.from || f.to].filter(
    Boolean,
  );
  const hidden = hiddenFields(f, relations);
  return {
    count: fields.length + (hidden.length ? 1 : 0),
    // Display preferences alone cannot make the list empty.
    limitsResults:
      fields.length > 0 ||
      f.hidden.some((k) => k === "单一版本" || k === "多个版本"),
  };
}

export type View = { filter: typeof filters; sort: Order; descending: boolean };
export type Views = {
  library: View;
  favorites: View;
  history: View;
  domains: Record<string, View>;
  relationColors: Record<string, string>;
};
export const defaultView: View = {
  filter: filters,
  sort: "added",
  descending: false,
};

function cleanFilter(data: Data, f?: typeof filters) {
  const result = { ...filters };
  if (!f) return result;
  result.from = positiveInteger(f.from, 9999);
  result.to = positiveInteger(f.to, 9999);
  for (const k of ["type", "language", "tag", "domain"] as const)
    if (typeof f[k] === "string") result[k] = f[k];
  if (Array.isArray(f.hidden))
    result.hidden = hideLabels.filter((x) => f.hidden.includes(x));
  const hidden = f.hiddenRelations;
  if (Array.isArray(hidden))
    result.hiddenRelations = data.relations.filter((k) => hidden.includes(k));
  if (!data.terms.forms.includes(result.type)) result.type = "";
  if (!data.terms.languages.includes(result.language)) result.language = "";
  if (result.tag && !data.terms.tags.includes(result.tag)) result.tag = "";
  if (
    result.domain &&
    result.domain !== loose &&
    !data.topics.includes(result.domain)
  )
    result.domain = "";
  return result;
}

export function optionsRemoved(before: Data, next: Data) {
  function removed(a: string[], b: string[]) {
    if (a === b || a.every((v, i) => v === b[i])) return false;
    const remaining = new Set(b);
    return a.some((v) => !remaining.has(v));
  }
  return (
    removed(before.topics, next.topics) ||
    removed(before.relations, next.relations) ||
    removed(before.terms.forms, next.terms.forms) ||
    removed(before.terms.languages, next.terms.languages) ||
    removed(before.terms.tags, next.terms.tags)
  );
}

// A library domain is identified by its key. Only favorites and history
// need their own domain filter. Remap keys when the catalog is renumbered.
export function restoreOptions(
  data: Data,
  saved: Partial<Views> | null,
  move = (k: string) => k,
): Views {
  function restore(v?: View, fallback: Order = "added"): View {
    const filter = cleanFilter(
      data,
      v && {
        ...v.filter,
        domain:
          typeof v.filter?.domain === "string" ? move(v.filter.domain) : "",
      },
    );
    return {
      filter,
      sort: v && orders.some((o) => o.i === v.sort) ? v.sort : fallback,
      descending: !!v?.descending,
    };
  }
  const domains: Record<string, View> = {};
  const topics = new Set([...data.topics, loose]);
  const library = restore(saved?.library);
  // Older builds sometimes stored a selected domain in the general filter.
  if (library.filter.domain) {
    const key = library.filter.domain;
    library.filter.domain = "";
    domains[key] = library;
  }
  for (const [key, v] of Object.entries(saved?.domains ?? {})) {
    const code = move(key);
    if (topics.has(code)) {
      const view = restore(v);
      view.filter.domain = "";
      domains[code] = view;
    }
  }
  const relationColors = Object.fromEntries(
    data.relations.flatMap((kind) => {
      const color = hexColor(saved?.relationColors?.[kind]);
      return color && color !== defaultRelationColor ? [[kind, color]] : [];
    }),
  );
  return {
    library,
    favorites: restore(saved?.favorites),
    history: restore(saved?.history, "recent"),
    domains,
    relationColors,
  };
}
