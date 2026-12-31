import { norm } from "./model";
import { Search } from "lucide-react";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Download,
  X,
  Star,
  Minus,
  Plus,
  Maximize,
  Minimize,
  BookOpenText,
  RotateCcw,
} from "lucide-react";
import {
  type Work,
  type Catalog,
  label,
  connections,
  counts,
  codes,
  parent,
} from "./model";
import { diagram } from "./diagram";
import { diagramPng } from "./diagramPng";
export function Logo() {
  return (
    <div className="logo" title="Bibliotheca 1.0.0">
      <img src="./icon.svg" alt="" width={32} height={32} draggable={false} />
      <span>Bibliotheca</span>
    </div>
  );
}
export function Badge({
  name,
  catalog,
  hideCode = false,
}: {
  name: string;
  catalog: Catalog;
  hideCode?: boolean;
}) {
  return (
    <span className="badge" title={label(catalog, name)}>
      {hideCode ? catalog[name]?.name || name : label(catalog, name)}
    </span>
  );
}
export function Favorite({ w, star }: { w: Work; star: (w: Work) => void }) {
  const label = w.star ? "取消收藏" : "添加收藏";
  return (
    <button
      className={"icon fav " + (w.star ? "gold" : "")}
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        star(w);
      }}
    >
      <Star size={18} fill={w.star ? "currentColor" : "none"} />
    </button>
  );
}
export function Modal({
  children,
  title,
  close,
  side = false,
  wide = false,
}: {
  children: ReactNode;
  title: string;
  close: () => void;
  side?: boolean;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const root = document.documentElement;
    // Measure the real scrollbar before and after locking page scroll.
    // An inline margin preserves vw-based sizes, including at fractional zoom.
    const first = !document.querySelector("dialog[open]");
    const before = first ? root.getBoundingClientRect().width : 0;
    el.showModal();
    if (first) {
      const delta = root.getBoundingClientRect().width - before;
      if (delta > 0) {
        const scale = window.devicePixelRatio;
        const gutter = Math.round(delta * scale) / scale;
        root.style.setProperty("--dialog-gutter", gutter + "px");
      }
    }
    return () => {
      el.close();
      if (!document.querySelector("dialog[open]"))
        root.style.removeProperty("--dialog-gutter");
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={(side ? "drawer " : "") + (wide ? "wide" : "")}
      aria-label={title}
      onCancel={(e) => e.preventDefault()}
    >
      <section className="modal">
        <header>
          <h2>{title}</h2>
          <button onClick={close} className="icon" aria-label="关闭">
            <X />
          </button>
        </header>
        {children}
      </section>
    </dialog>
  );
}
export function Empty({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <BookOpenText size={35} />
      <h3>{title}</h3>
      {children}
    </div>
  );
}
export function MapView({
  hidden,
  list,
  catalog,
  open,
  includeLoose,
  scope,
  focusDomain,
}: {
  list: Work[];
  catalog: Catalog;
  open: (w: Work) => void;
  includeLoose: boolean;
  scope: string;
  focusDomain: (code: string) => void;
  hidden: string[];
}) {
  const folders = codes(catalog),
    groups = counts(list);
  const start = () => {
    const shut = new Set<string>();
    if (scope || list.length <= 10) return shut;
    let dir = "";
    while (true) {
      const branch = folders.filter((c) => parent(c) === dir && groups[c]);
      if (!branch.length) break;
      const [first, ...others] = branch;
      if (branch.length > 1) for (const other of others) shut.add(other);
      if (
        !folders.some((c) => parent(c) === first && groups[c]) &&
        groups[first] > 9 &&
        branch.length > 1
      )
        shut.add(first);
      dir = first;
    }
    return shut;
  };
  const [collapsed, set] = useState(start),
    [full, max] = useState(false),
    [scale, zoom] = useState(1),
    [which, choose] = useState(""),
    [related, switchMode] = useState(false),
    [term, search] = useState(""),
    [menu, popup] = useState(false);
  const board = useRef<HTMLDivElement>(null),
    svg = useRef<SVGSVGElement>(null),
    drag = useRef<number[]>([]);
  // Keep fullscreen and the other filters intact while changing the branch.
  const previousScope = useRef(scope);
  useLayoutEffect(() => {
    if (previousScope.current === scope) return;
    previousScope.current = scope;
    set(start());
    zoom(1);
    board.current?.scrollTo(0, 0);
  }, [scope]);
  const origin = related ? list.find((w) => w.id === which) : undefined;
  const eligible = list.filter((w) =>
    w.editions.some((e) =>
      norm(e.title + " " + e.author + " " + e.year).includes(norm(term)),
    ),
  );
  const items = origin
    ? connections(origin, list).map((x) => x.work)
    : related
      ? []
      : list;
  const drawing = diagram(
    items,
    catalog,
    origin ? new Set() : collapsed,
    origin,
    !hidden.includes("空白领域"),
    hidden.includes("文献编码"),
    hidden.includes("文献数量"),
    includeLoose,
  );
  const { nodes, paths, width, height } = drawing;
  const [vw, setWidth] = useState(950),
    [vh, setHeight] = useState(600);
  useEffect(() => {
    const ro = new ResizeObserver(() => {
      setWidth(board.current?.clientWidth || 950);
      setHeight(board.current?.clientHeight || 600);
    });
    ro.observe(board.current!);
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") max(false);
    };
    window.addEventListener("keydown", esc);
    return () => {
      ro.disconnect();
      window.removeEventListener("keydown", esc);
    };
  }, []);
  const ratio = Math.max(
    0.3,
    Math.min(
      2.2,
      scale *
        Math.min(
          1.08,
          Math.max(0.78, Math.min((vw - 18) / width, (vh - 6) / height)),
        ),
    ),
  );
  function toggle(k: string) {
    const s = new Set(collapsed);
    if (s.has(k)) s.delete(k);
    else s.add(k);
    set(s);
  }
  function fit() {
    const factor = Math.min(
      (board.current!.clientWidth - 12) / width,
      (board.current!.clientHeight - 10) / height,
      1.2,
    );
    zoom(
      factor /
        Math.min(
          1.08,
          Math.max(0.78, Math.min((vw - 18) / width, (vh - 6) / height)),
        ),
    );
  }
  const [exporting, setExporting] = useState(false);
  async function save() {
    if (!svg.current || exporting) return;
    setExporting(true);
    try {
      const png = await diagramPng(svg.current);
      await window.desktop.exportFile({ name: "Bibliotheca-知识导图.png", png });
    } catch (e: any) {
      window.alert("文件保存失败。" + e.message);
    } finally {
      setExporting(false);
    }
  }
  return (
    <div className={"card map " + (full ? "max" : "")}>
      <div className="mapbar">
        <div className="row">
          <select
            className={"mindpick " + (related ? "mint" : "")}
            aria-label="导图视角"
            value={related ? "links" : "tree"}
            onChange={(e) => {
              const on = e.target.value === "links";
              switchMode(on);
              choose("");
              search("");
              popup(on);
              zoom(1);
            }}
          >
            <option value="tree">知识领域</option>
            <option value="links">关联文献</option>
          </select>
          {related && (
            <div
              className="relationSearch"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node))
                  popup(false);
              }}
            >
              <div className="inlineSearch">
                <Search />
                <input
                  autoFocus
                  type="search"
                  aria-label="检索关联文献"
                  placeholder="输入标题或作者"
                  value={term}
                  onFocus={() => popup(true)}
                  onClick={() => popup(true)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") popup(false);
                    if (
                      e.key === "Enter" &&
                      !e.nativeEvent.isComposing &&
                      eligible.length
                    ) {
                      choose(eligible[0].id);
                      search(eligible[0].editions[0].title);
                      popup(false);
                    }
                  }}
                  onChange={(e) => {
                    search(e.target.value);
                    popup(true);
                  }}
                />
              </div>
              {menu && (
                <div className="matchMenu card">
                  {eligible.map((w) => (
                    <button
                      key={w.id}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        choose(w.id);
                        popup(false);
                        search(w.editions[0].title);
                        zoom(1);
                        board.current?.scrollTo(0, 0);
                      }}
                    >
                      <b>{w.editions[0].title}</b>
                      <small>
                        {[w.editions[0].author, w.editions[0].year]
                          .filter(Boolean)
                          .join("・")}
                      </small>
                    </button>
                  ))}
                  {!eligible.length && <p>未找到匹配文献</p>}
                </div>
              )}
            </div>
          )}
          {!related && (
            <>
              <button onClick={() => set(new Set())}>全部展开</button>
              <button
                onClick={() =>
                  set(new Set([...folders.filter((t) => !parent(t)), "未归类"]))
                }
              >
                收起分支
              </button>
            </>
          )}
        </div>
        <div className="row">
          <button
            className="icon"
            title="缩小"
            onClick={() => zoom(Math.max(0.31, scale - 0.12))}
          >
            <Minus />
          </button>
          <button style={{ minWidth: 42 }} title="适应画布" onClick={fit}>
            {Math.round(ratio * 100)}%
          </button>
          <button
            className="icon"
            title="放大"
            onClick={() => zoom(Math.min(2.6, scale + 0.12))}
          >
            <Plus />
          </button>
          <button
            title="重置为默认"
            className="icon"
            onClick={() => {
              set(start());
              zoom(1);
              board.current?.scrollTo(0, 0);
            }}
          >
            <RotateCcw />
          </button>
          <span className="vline" />
          <button
            className="icon"
            disabled={exporting || (related && !origin)}
            onClick={save}
            title="导出当前画面为 PNG"
          >
            <Download />
          </button>
          <button
            className="icon"
            onClick={() => max(!full)}
            title={full ? "退出全屏" : "全屏"}
          >
            {full ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </div>
      <div
        className="canvas"
        ref={board}
        onPointerDown={(e) => {
          if ((e.target as Element).closest("[role=button]")) return;
          const el = e.currentTarget;
          el.setPointerCapture(e.pointerId);
          drag.current = [e.clientX, e.clientY, el.scrollLeft, el.scrollTop];
        }}
        onPointerMove={(e) => {
          if (!drag.current.length) return;
          const [x, y, l, t] = drag.current;
          e.currentTarget.scrollTo(x + l - e.clientX, y + t - e.clientY);
        }}
        onLostPointerCapture={() => (drag.current = [])}
      >
        {related && !origin && (
          <div className="mapMessage">
            在上方检索并选择一部文献，查看与它直接关联的书目。
          </div>
        )}
        {origin && !items.length && (
          <div className="mapNote">
            这部文献尚未添加关联，点击标题即可设置。
          </div>
        )}
        <div
          className="mindwrap"
          hidden={related && !origin}
          style={{ width: width * ratio, height: height * ratio }}
        >
          <svg
            ref={svg}
            width={width * ratio}
            height={height * ratio}
            viewBox={"0 0 " + width + " " + height}
            fontFamily={getComputedStyle(document.body).fontFamily}
            fill="#292932"
            style={{ backgroundColor: "transparent" }}
          >
            {paths.map((d, i) => (
              <path
                d={d}
                fill="none"
                stroke="#b9bbc4"
                strokeWidth="1.65"
                key={i}
              />
            ))}
            {nodes.map((n) => {
              const root = !n.key,
                leaf = !!n.work,
                expandable =
                  !root &&
                  !leaf &&
                  (n.count > 0 ||
                    (!hidden.includes("空白领域") &&
                      folders.some((c) => parent(c) === n.key))),
                button = leaf || !root || !!origin || !!scope,
                W = n.width;
              const act = () => {
                if (n.work) open(n.work);
                else if (root && origin) open(origin);
                else if (n.key !== scope) focusDomain(n.key);
              };
              const toggleLabel =
                (n.collapsed ? "展开" : "收起") + " " + n.title;
              return (
                <Fragment key={n.key}>
                  <g
                    transform={"translate(" + n.x + "," + n.y + ")"}
                    className={
                      leaf ? "worknode" : root ? "mindroot" : "foldernode"
                    }
                    role={button ? "button" : undefined}
                    tabIndex={button ? 0 : undefined}
                    aria-label={n.work?.editions[0].title || n.title}
                    onKeyDown={(e) => {
                      if (
                        button &&
                        !e.repeat &&
                        ["Enter", " "].includes(e.key)
                      ) {
                        e.preventDefault();
                        act();
                      }
                    }}
                    onClick={() => button && act()}
                  >
                    <title>
                      {leaf || (root && origin)
                        ? [
                            (n.work || origin)!.editions[0].title,
                            n.meta,
                            n.relationName,
                          ]
                            .filter(Boolean)
                            .join("・")
                        : [
                            n.code,
                            n.title,
                            hidden.includes("文献数量") ? "" : n.count + " 部",
                          ]
                            .filter(Boolean)
                            .join(" ")}
                    </title>
                    {root ? (
                      <>
                        <rect
                          width={W}
                          height={48}
                          y={-24}
                          rx="13"
                          fill="#2c2c35"
                        />
                        <text
                          x={18}
                          y={origin ? -3 : 5.5}
                          fill="white"
                          fontWeight={600}
                          fontSize="16"
                        >
                          {n.title}
                        </text>
                        {origin ? (
                          <text x={18} y={15} fill="#e2e2e9" fontSize="11.8">
                            {n.meta}
                          </text>
                        ) : (
                          !hidden.includes("文献数量") && (
                            <text
                              x={W - 18}
                              y={5}
                              textAnchor="end"
                              fontSize="14"
                              fill="#e2e2e9"
                            >
                              {n.count}
                            </text>
                          )
                        )}
                      </>
                    ) : leaf ? (
                      <>
                        <rect
                          className="target"
                          x="0"
                          y="-25"
                          width={W}
                          height="50"
                          rx="9"
                          fill="#fff"
                          stroke="#dddde4"
                          strokeWidth="1.1"
                        />
                        <text x="15" y="-3" fontSize="14.5" fontWeight={550}>
                          {n.title}
                        </text>
                        <text x="15" y="15" fill="#777781" fontSize="11.8">
                          {n.meta}
                        </text>
                      </>
                    ) : (
                      <>
                        <rect
                          className="target"
                          width={W}
                          height="37"
                          y="-18.5"
                          rx="9"
                          fill="#f2f2f5"
                          stroke="#e1e1e6"
                          strokeWidth="1"
                        />
                        <text x="12" y="5" fontSize="14.5" fontWeight="550">
                          <tspan fill="#757580" fontSize="12" fontWeight="400">
                            {n.code}
                          </tspan>
                          <tspan dx={n.code ? 8 : 0}>{n.title}</tspan>
                        </text>
                        {!hidden.includes("文献数量") && (
                          <text
                            x={W - 12}
                            y="4"
                            fontSize="12"
                            textAnchor="end"
                            fill="#61616e"
                          >
                            {n.count}
                          </text>
                        )}
                      </>
                    )}
                  </g>
                  {expandable && (
                    <g
                      className="branchToggle"
                      transform={
                        "translate(" + (n.x + W + 8.5) + "," + n.y + ")"
                      }
                      role="button"
                      tabIndex={0}
                      aria-label={toggleLabel}
                      aria-expanded={!n.collapsed}
                      onClick={() => toggle(n.key)}
                      onKeyDown={(e) => {
                        if (["Enter", " "].includes(e.key)) {
                          e.preventDefault();
                          if (!e.repeat) toggle(n.key);
                        }
                      }}
                    >
                      <title>{toggleLabel}</title>
                      <circle
                        className="target"
                        r="8.5"
                        fill="white"
                        stroke="#c4c4cf"
                        strokeWidth="1.15"
                      />
                      <path
                        stroke="#676775"
                        strokeWidth="1.2"
                        d={
                          n.collapsed
                            ? "M-3.5 0H3.5 M0 -3.5V3.5"
                            : "M-3.5 0H3.5"
                        }
                      />
                    </g>
                  )}
                </Fragment>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
}
