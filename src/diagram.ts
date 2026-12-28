import { type Work, type Catalog, counts, codes, parent, loose } from "./model";
export type Knot = {
  key: string;
  title: string;
  code: string;
  meta: string;
  relationName?: string;
  count: number;
  x: number;
  y: number;
  width: number;
  work?: Work;
  collapsed: boolean;
};
const approx = (s: string) =>
  Array.from(s).reduce((n, c) => n + (c.codePointAt(0)! < 256 ? 0.57 : 1), 0);
function crop(s: string, max: number) {
  let t = "";
  for (const c of s) {
    if (approx(t + c) > max) return t + "…";
    t += c;
  }
  return t;
}
export function diagram(
  list: Work[],
  catalog: Catalog,
  collapsed: Set<string>,
  relations?: Work,
  showEmpty = false,
  hideCode = false,
  hideCount = false,
  includeLoose = true,
) {
  const total = counts(list),
    folders = [...codes(catalog), ...(includeLoose ? [loose] : [])].filter(
      (c) => total[c] || showEmpty,
    );
  const nodes: Knot[] = [],
    paths: string[] = [];
  const grouped = new Map<string, Work[]>();
  for (const w of list) {
    if (!grouped.has(w.topic)) grouped.set(w.topic, []);
    grouped.get(w.topic)!.push(w);
  }
  const pen =
    typeof document !== "undefined"
      ? document.createElement("canvas").getContext("2d")
      : null;
  const font = pen ? getComputedStyle(document.body).fontFamily : "";
  const measure = (s: string, size: number, weight = 400) => {
    if (!pen) return approx(s) * size;
    pen.font = weight + " " + size + "px " + font;
    return pen.measureText(s).width;
  };
  let y = 12,
    end = 0;
  function visit(
    key: string,
    x: number,
    work?: Work,
    relationName?: string,
  ): Knot {
    const top = y;
    const root = key === "",
      code = hideCode || work || root || key === loose ? "" : key;
    const e = (work || (root ? relations : undefined))?.editions[0],
      title = e
        ? crop(e.title, 20)
        : root
          ? "文献总库"
          : catalog[key]?.name || key;
    const meta = e
      ? [crop(e.author, 22), e.year].filter(Boolean).join("・")
      : "";
    const count = work ? 0 : root ? list.length : total[key] || 0;
    const nameWidth = measure(title, root ? 16 : 14.5, root ? 600 : 550);
    const numberWidth = hideCount
      ? 0
      : measure(String(count), root ? 14 : 12) + 12;
    const width = Math.ceil(
      e
        ? Math.max(nameWidth, measure(meta, 11.8)) + (root ? 36 : 30)
        : nameWidth +
            (root ? 36 : 24) +
            (code ? measure(code, 12) + 8 : 0) +
            numberWidth,
    );
    const node: Knot = {
      key,
      x,
      y: 0,
      width,
      title,
      code,
      meta,
      relationName,
      count,
      work,
      collapsed: collapsed.has(key),
    };
    nodes.push(node);
    end = Math.max(end, x + width);
    const kids: Knot[] = [];
    if (!node.collapsed && !work) {
      const start = x + width + (root ? 70 : 61);
      if (relations) {
        for (const w of list) {
          const link = relations.links.find((l) => l.to === w.id),
            back = w.links.find((l) => l.to === relations.id);
          kids.push(
            visit(
              "@" + w.id,
              start,
              w,
              link?.kind || (back?.kind === "引用" ? "被引用" : back?.kind),
            ),
          );
        }
      } else {
        for (const k of folders.filter((t) => parent(t) === key))
          kids.push(visit(k, start));
        for (const w of grouped.get(key) || [])
          kids.push(visit("@" + w.id, start, w));
      }
    }
    if (!kids.length) {
      const advance = work ? 31 : 25;
      y += advance;
      node.y = y;
      y += advance;
    } else {
      node.y = kids.length === 1 ? kids[0].y : (top + y) / 2;
      for (const c of kids) {
        const x1 = x + width,
          x2 = c.x,
          mid = (x2 + x1) * 0.5;
        paths.push(
          ["M", x1, node.y, "C", mid + 7, node.y, mid - 7, c.y, x2, c.y].join(
            " ",
          ),
        );
      }
      if (kids.length > 1) y += 10;
    }
    return node;
  }
  visit("", 30);
  return { nodes, paths, width: end + 36, height: y + 12 };
}
