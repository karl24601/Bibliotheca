import {
  type Work,
  type Catalog,
  counts,
  codes,
  parent,
  loose,
  inside,
  safeFileName,
} from "./model";
export type Knot = {
  key: string;
  title: string;
  code: string;
  meta: string;
  count: number;
  x: number;
  y: number;
  width: number;
  work?: Work;
  collapsed: boolean;
  expandable: boolean;
};
const charWidth = (c: string) => (c.codePointAt(0)! < 256 ? 0.57 : 1);
function crop(s: string, max: number) {
  let t = "",
    width = 0;
  for (const c of s) {
    width += charWidth(c);
    if (width > max) return t + "…";
    t += c;
  }
  return t;
}
function groupBy<T>(rows: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row),
      group = groups.get(k);
    if (group) group.push(row);
    else groups.set(k, [row]);
  }
  return groups;
}
export function diagramName(
  catalog: Catalog,
  scope: string,
  title = "全部文献",
) {
  const base = catalog[scope]
    ? scope + "_" + catalog[scope].name
    : scope || title;
  return safeFileName(base, ".png");
}

export const branchColor = "#b9bbc4";
export const defaultRelationColor = "#91a6c1";

export function hexColor(value: unknown) {
  if (typeof value !== "string") return "";
  const hex = value.trim().replace(/^#/, "").toLowerCase();
  if (!/^(?:[a-f0-9]{3}|[a-f0-9]{6})$/.test(hex)) return "";
  return "#" + (hex.length === 3 ? hex.replace(/./g, "$&$&") : hex);
}

export function relationColor(colors: Record<string, string>, kind: string) {
  return hexColor(colors[kind]) || defaultRelationColor;
}

// Draw the shared stem and spine once, including on very tall branches.
function branch(node: Knot, children: Knot[]) {
  const left = node.x + node.width,
    right = children[0].x;
  const stem = `M${left} ${node.y}`;
  if (children.length === 1) return stem + ` H${right}`;
  const x = Math.round((left + right) / 2) + 4;
  const r = 12;
  let d = stem + ` H${x} M${x} ${children[0].y + r} V${children.at(-1)!.y - r}`;
  for (const { y } of children) {
    const delta = node.y - y;
    if (Math.abs(delta) < r) d += ` M${x} ${y}`;
    else d += ` M${x} ${y + Math.sign(delta) * r} Q${x} ${y} ${x + r} ${y}`;
    d += ` H${right}`;
  }
  return d;
}

type DiagramOptions = {
  scope?: string;
  hidden?: string[];
  relations?: string[];
  hiddenRelations?: string[] | null;
  relationColors?: Record<string, string>;
};

// Route between visible leaves only. A pair has one path per kind, regardless
// of which book stored the link. Disjoint vertical spans share a lane.
function connect(
  nodes: Knot[],
  end: number,
  visible: Map<string, string>,
  measure: (s: string, size: number, weight: number) => number,
) {
  const leaves = nodes.filter((n) => n.work);
  const index = new Map(leaves.map((n, i) => [n.work!.id, i]));
  const seen = new Set<string>();
  const pairs: { a: number; b: number; kind: string; color: string }[] = [];
  leaves.forEach((n, i) => {
    for (const { to, kind } of n.work!.links) {
      const j = index.get(to),
        color = visible.get(kind);
      if (j === undefined || j === i || !color) continue;
      const a = Math.min(i, j),
        b = Math.max(i, j),
        key = a + ":" + b + ":" + kind;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ a, b, kind, color });
    }
  });
  pairs.sort((x, y) => x.a - y.a || x.b - y.b);
  const lanes: { last: number; width: number; x: number }[] = [];
  const ports = leaves.map(() => [] as number[]);
  const routes = pairs.map(({ a, b, kind, color }) => {
    let lane = lanes.find((l) => l.last < a);
    if (!lane) {
      lane = { last: b, width: 0, x: 0 };
      lanes.push(lane);
    }
    lane.last = b;
    const width = Math.ceil(measure(kind, 12.5, 550)) + 20;
    lane.width = Math.max(lane.width, width);
    return { a, b, kind, color, lane, width };
  });
  for (const lane of lanes) {
    lane.x = end + 22 + lane.width / 2;
    end = lane.x + lane.width / 2;
  }
  // Order the incoming strokes around a card: inner to outer at the top,
  // outer to inner at the bottom. Shared endpoints don't cross one another.
  for (const { a, b, lane } of routes) {
    ports[a].push(2 * end - lane.x);
    ports[b].push(lane.x);
  }
  for (const xs of ports) xs.sort((a, b) => a - b);
  function port(i: number, position: number) {
    const xs = ports[i],
      span = xs.length - 1;
    return (
      leaves[i].y +
      (xs.indexOf(position) - span / 2) * Math.min(13, 30 / Math.max(1, span))
    );
  }
  const head = (x: number, y: number) => `M${x + 7} ${y - 4}l-7 4 7 4`;
  const edges = routes.map(({ a, b, kind, color, lane: { x }, width }) => {
    const top = leaves[a],
      bottom = leaves[b],
      mid = Math.floor((a + b) / 2);
    const x1 = top.x + top.width + 4,
      x2 = bottom.x + bottom.width + 4;
    const y1 = port(a, 2 * end - x),
      y2 = port(b, x);
    const r = Math.min(14, (y2 - y1) / 2);
    const path = `M${x1} ${y1} H${x - r} Q${x} ${y1} ${x} ${y1 + r} V${y2 - r} Q${x} ${y2} ${x - r} ${y2} H${x2}`;
    const heads = head(x1, y1) + " " + head(x2, y2);
    // Inner labels sit between rows, clear of other connectors.
    const y =
      x === lanes.at(-1)!.x || b === a + 1
        ? (y1 + y2) / 2
        : (leaves[mid].y + leaves[mid + 1].y) / 2;
    return { kind, color, x, y, width, path, heads, ends: [top, bottom] };
  });
  return { edges, end };
}

export function diagram(
  list: Work[],
  catalog: Catalog,
  collapsed: Set<string>,
  {
    scope = "",
    hidden = ["空白领域"],
    relations = [],
    hiddenRelations = null,
    relationColors = {},
  }: DiagramOptions = {},
) {
  const showEmpty = !hidden.includes("空白领域"),
    hideCode = hidden.includes("文献编码"),
    hideCount = hidden.includes("文献数量");
  const total = counts(list),
    folders = [...codes(catalog), loose].filter(
      (c) => (inside(c, scope) || inside(scope, c)) && (total[c] || showEmpty),
    );
  const nodes: Knot[] = [],
    paths: string[] = [];
  const branches = groupBy(folders, parent);
  const grouped = groupBy(list, (w) => w.topic);
  const pen =
    typeof document !== "undefined"
      ? document.createElement("canvas").getContext("2d")
      : null;
  const font = pen ? getComputedStyle(document.body).fontFamily : "";
  const measure = (s: string, size: number, weight = 400) => {
    if (!pen)
      return Array.from(s).reduce((sum, c) => sum + charWidth(c), 0) * size;
    pen.font = weight + " " + size + "px " + font;
    return pen.measureText(s).width;
  };
  let y = 12,
    end = 0;
  function visit(key: string, x: number, work?: Work): Knot {
    const root = key === "",
      code = hideCode || work || root || key === loose ? "" : key;
    const e = work?.editions[0],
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
    const numberWidth =
      work || hideCount ? 0 : measure(String(count), root ? 14 : 12) + 12;
    const width = Math.ceil(
      e
        ? Math.max(nameWidth, measure(meta, 11.8)) + 30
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
      count,
      work,
      collapsed: collapsed.has(key),
      expandable: !root && !work && (branches.has(key) || grouped.has(key)),
    };
    nodes.push(node);
    end = Math.max(end, x + width);
    const kids: Knot[] = [];
    if (!node.collapsed && !work) {
      const start = x + width + (root ? 70 : 61);
      for (const k of branches.get(key) ?? []) kids.push(visit(k, start));
      for (const w of grouped.get(key) || [])
        kids.push(visit("@" + w.id, start, w));
    }
    if (!kids.length) {
      const advance = work ? 31 : 25;
      y += advance;
      node.y = y;
      y += advance;
    } else {
      node.y = (kids[0].y + kids.at(-1)!.y) / 2;
      paths.push(branch(node, kids));
      if (kids.length > 1) y += 10;
    }
    return node;
  }
  visit("", 30);
  const visible = new Map<string, string>();
  if (hiddenRelations !== null)
    relations.forEach((kind) => {
      if (!hiddenRelations.includes(kind))
        visible.set(kind, relationColor(relationColors, kind));
    });
  const links = visible.size
    ? connect(nodes, end, visible, measure)
    : { edges: [], end };
  return {
    nodes,
    paths,
    edges: links.edges,
    width: links.end + 36,
    height: y + 12,
  };
}
