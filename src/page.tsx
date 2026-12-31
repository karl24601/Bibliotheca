import { LanguageChoice } from "./choice";
import { relationColor } from "./diagram";
import { Home } from "./home";
import { TagFilter } from "./inputs";
import { sample } from "./sample";
import { Authors, Domains } from "./directory";
import { Users, FolderTree, Check, Database } from "lucide-react";

import { memo, Fragment, useState, useEffect, useRef } from "react";
import {
  LibraryBig,
  Plug,
  Copy,
  KeyRound,
  ScanText,
  CloudUpload,
  Star,
  Network,
  FolderOpen,
  Rss,
  Sparkles,
  Settings,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Plus,
  Search,
  PanelLeft,
  Upload,
  Download,
  List,
  SlidersHorizontal,
  ArrowDownWideNarrow,
  Layers,
  Ellipsis,
  Trash2,
  Merge,
  ListChecks,
  SquarePen,
  X,
  FileDown,
  History,
} from "lucide-react";
import {
  type Data,
  type Work,
  type Edition,
  organize,
  setEditionFormats,
  publicationLine,
  separate,
  empty,
  inside,
  domainOption,
  label,
  lang,
  counts,
  children,
  loose,
  newWork,
  norm,
  haystack,
  responsibilityLines,
  setRoleFormats,
  languageOptions,
  optionRemoval,
  summary,
  combine,
  drop,
} from "./model";
import { Badge, Logo, Favorite, Modal, Empty, MapView } from "./ui";
import { Editor, Transfer, Importer } from "./records";
import { LocalFiles, FileSettings } from "./books";
import { AIManager } from "./ai";
import { ZoteroManager } from "./records";
import { Subscriptions, Analysis } from "./extras";

const pc = window.desktop;
const session = pc.state();
function applyFonts(v: ReturnType<typeof pc.fontSettings>) {
  const root = document.documentElement.style;
  if (v.serif) root.setProperty("--selected-serif", JSON.stringify(v.serif));
  else root.removeProperty("--selected-serif");
  for (const k of ["serif", "sans"] as const) {
    const el = document.documentElement.style;
    if (!v[k]) el.removeProperty("--" + k);
    else
      el.setProperty(
        "--" + k,
        JSON.stringify(v[k]) + ", var(--default-" + k + ")",
      );
  }
}
applyFonts(pc.fontSettings());
function McpSettings({ close }: { close: () => void }) {
  const [state, put] = useState<Awaited<ReturnType<typeof pc.mcp>> | null>(
    null,
  );
  const [client, choose] = useState("config");
  const [port, setPort] = useState("26754"),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [copied, done] = useState("");
  async function request(op: string, write = false) {
    wait(true);
    warn("");
    done("");
    try {
      const s = await pc.mcp({
        op,
        libraryId: session.libraryId,
        port: Number(port),
        write,
      });
      put(s);
      if (s.enabled || op === "status") setPort(String(s.port));
      if (["token", "config", "vscode", "codex"].includes(op))
        done(op === "token" ? "令牌已复制" : "配置已复制，内含访问令牌。");
    } catch (e: any) {
      warn(e.message.replace(/^.*?Error: /, ""));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void request("status");
  }, []);
  return (
    <Modal title="MCP 接口" close={close}>
      <div className="body stack">
        <div className="between">
          <h3 className="word">{session.libraryName}</h3>
          <span className="muted">
            {state?.enabled ? (state.write ? "允许写入" : "只读") : "未启用"}
          </span>
        </div>
        {state?.enabled ? (
          <>
            <label>
              服务地址
              <input
                readOnly
                value={state.url}
                onFocus={(e) => e.target.select()}
              />
            </label>
            <label className="row option">
              <input
                type="checkbox"
                checked={state.write}
                disabled={busy}
                onChange={(e) => request("permission", e.target.checked)}
              />
              允许 Agent 写入当前文献库
            </label>
            <label>
              客户端配置
              <select
                value={client}
                onChange={(e) => {
                  choose(e.target.value);
                  done("");
                }}
              >
                <option value="config">通用 JSON</option>
                <option value="codex">Codex · config.toml</option>
                <option value="vscode">VS Code · mcp.json</option>
              </select>
            </label>
            <div className="row wrap">
              <button
                disabled={busy}
                className="btn"
                onClick={() => request(client)}
              >
                <Copy />
                复制配置
              </button>
              <button
                disabled={busy}
                className="btn"
                onClick={() => request("token")}
              >
                <Copy />
                复制令牌
              </button>
            </div>
            {copied && <small role="status">{copied}</small>}
            <small className="muted">
              仅限本机。每次启用后请重新复制配置。切换文献库或退出软件时令牌失效。
            </small>
          </>
        ) : (
          <>
            <label>
              本机端口
              <input
                type="number"
                min="1024"
                max="65535"
                disabled={busy}
                value={port}
                onChange={(e) => setPort(e.target.value)}
              />
            </label>
          </>
        )}
        {error && (
          <div role="alert" className="warn">
            {error}
          </div>
        )}
      </div>
      <footer>
        <button className="btn" onClick={close}>
          关闭
        </button>
        {state?.enabled ? (
          <button
            className="btn"
            disabled={busy}
            onClick={() => request("stop")}
          >
            停用并撤销令牌
          </button>
        ) : (
          <button
            disabled={busy || !state}
            className="btn primary"
            onClick={() => request("start")}
          >
            启用 MCP
          </button>
        )}
      </footer>
    </Modal>
  );
}
function ApiManager() {
  const [screen, open] = useState("");
  const close = () => open("");
  return (
    <>
      <section>
        <h3>API 管理</h3>
        <div className="row wrap apiActions">
          <button className="btn" onClick={() => open("zotero")}>
            <KeyRound />
            Zotero API
          </button>
          <button className="btn" onClick={() => open("mineru")}>
            <ScanText />
            MinerU API
          </button>
          <button className="btn" onClick={() => open("ai")}>
            <Sparkles />
            AI API
          </button>
          <button className="btn" onClick={() => open("mcp")}>
            <Plug />
            MCP 接口
          </button>
        </div>
      </section>
      {screen === "mcp" && <McpSettings close={close} />}
      {screen === "zotero" && <ZoteroManager close={close} />}
      {screen === "mineru" && <FileSettings keysOnly close={close} />}
      {screen === "ai" && <AIManager close={close} />}
    </>
  );
}
function LibraryPicker({
  close,
  reset,
  canReset,
}: {
  close: () => void;
  reset: () => void;
  canReset: boolean;
}) {
  const [rows, updateRows] = useState(() => pc.libraries()),
    [pending, ask] = useState<(typeof rows)[number] | null>(null),
    [creating, create] = useState(false),
    [name, write] = useState(""),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  function failed(e: any) {
    wait(false);
    warn(
      String(e.message || e).replace(
        /^Error invoking remote method .*?: Error: /,
        "",
      ),
    );
  }
  function choose(id: string) {
    if (busy || id === session.libraryId) return;
    wait(true);
    try {
      pc.swap(id);
    } catch (e) {
      failed(e);
    }
  }
  async function add(newName?: string) {
    if (busy) return;
    wait(true);
    warn("");
    try {
      if (await pc.openLibrary({ name: newName })) close();
      else wait(false);
    } catch (e) {
      failed(e);
    }
  }
  async function erase() {
    if (!pending || busy) return;
    wait(true);
    warn("");
    try {
      const result = await pc.deleteLibrary({
        id: pending.id,
        filename: pending.filename,
      });
      if (!result.active) {
        updateRows(result.rows);
        ask(null);
        wait(false);
      }
    } catch (e) {
      ask(null);
      failed(e);
    }
  }
  return (
    <>
      <section className="librarySwitch">
        <h3>文献库管理</h3>
        <div className="libraryOptions">
          <div className="libraryRow libraryHead">
            <span>数据库名称</span>
            <span>数据库目录</span>
          </div>
          {rows.map((row) => {
            const selected = row.id === session.libraryId;
            return (
              <div
                className="libraryItem"
                key={row.id}
                data-current={selected ? "true" : undefined}
              >
                <button
                  className="libraryRow"
                  title={row.filename}
                  aria-label={row.name}
                  aria-current={selected ? "true" : undefined}
                  disabled={busy || creating}
                  onClick={() => choose(row.id)}
                >
                  <span className="libraryName">
                    <Database />
                    <span>{row.name}</span>
                    {selected && <Check />}
                  </span>
                  <span className="libraryPath">{row.filename}</span>
                </button>
                <button
                  className="icon removeLibrary"
                  title="删除数据库"
                  aria-label={"删除" + row.name}
                  disabled={busy || creating}
                  onClick={() => {
                    warn("");
                    ask(row);
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            );
          })}
        </div>
        {creating && (
          <label>
            文献库名称
            <input
              autoFocus
              aria-label="文献库名称"
              maxLength={80}
              value={name}
              disabled={busy}
              onChange={(e) => {
                write(e.target.value);
                warn("");
              }}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.nativeEvent.isComposing &&
                  name.trim()
                )
                  void add(name.trim());
              }}
            />
          </label>
        )}
        {error && (
          <span className="warn" role="alert">
            {error}
          </span>
        )}
        <div className="row wrap libraryActions">
          {creating ? (
            <>
              <button
                className="btn"
                disabled={busy}
                onClick={() => {
                  create(false);
                  write("");
                  warn("");
                }}
              >
                取消
              </button>
              <button
                className="btn primary"
                disabled={!name.trim() || busy}
                onClick={() => void add(name.trim())}
              >
                创建
              </button>
            </>
          ) : (
            <>
              <button
                className="btn"
                disabled={busy}
                onClick={() => {
                  create(true);
                  warn("");
                }}
              >
                <Plus />
                新建文献库
              </button>
              <button
                className="btn"
                disabled={busy || !canReset}
                onClick={reset}
              >
                <RefreshCw />
                重置文献库
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={() => void add()}
              >
                <FolderOpen />
                打开文献库
              </button>
            </>
          )}
        </div>
      </section>
      {pending && (
        <Modal title="删除数据库" close={() => !busy && ask(null)}>
          <div className="body stack">
            <p>是否删除该数据库？</p>
            <div className="deleteTarget">
              <b>{pending.name}</b>
              <small className="libraryPath">{pending.filename}</small>
            </div>
          </div>
          <footer>
            <button className="btn" disabled={busy} onClick={() => ask(null)}>
              取消
            </button>
            <button className="btn primary" disabled={busy} onClick={erase}>
              确认
            </button>
          </footer>
        </Modal>
      )}
    </>
  );
}
function FontSettings() {
  const [fonts, list] = useState<string[]>([]),
    [values, update] = useState(() => pc.fontSettings()),
    [error, note] = useState("");
  useEffect(() => {
    let live = true;
    pc.fontList()
      .then((xs) => {
        if (live) list(xs);
      })
      .catch(() => {
        if (live) note("无法读取本机字体");
      });
    return () => {
      live = false;
    };
  }, []);
  return (
    <section>
      <h3>字体设置</h3>
      <div className="twocol fontChoices">
        {(["serif", "sans"] as const).map((k, i) => (
          <label key={k}>
            {i ? "无衬线体" : "衬线体"}
            <select
              aria-label={i ? "无衬线体" : "衬线体"}
              value={values[k]}
              onChange={(e) => {
                const next = pc.fontSettings({
                  ...values,
                  [k]: e.target.value,
                });
                applyFonts(next);
                update(next);
              }}
            >
              <option value="">默认</option>
              {[...new Set([values[k], ...fonts])].filter(Boolean).map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {error && <small className="warn">{error}</small>}
    </section>
  );
}

setEditionFormats(pc.editionFormats());
setRoleFormats(pc.roleFormats());
const initial: Data = session.data || (session.demo ? sample : empty());
if (!session.data) pc.save({ data: initial, libraryId: session.libraryId });
const views = ["列表", "导图"];
const modules = [
  { title: "文献总库", Icon: LibraryBig },
  { title: "知识导图", Icon: Network },
  { title: "我的收藏", Icon: Star },
  { title: "最近浏览", Icon: History },
  { title: "本地书库", Icon: FolderOpen },
  { title: "学术订阅", Icon: Rss },
  { title: "AI 分析", Icon: Sparkles },
  { title: "作者索引", Icon: Users },
  { title: "知识领域", Icon: FolderTree },
  { title: "首页", Icon: Logo },
] as const;
const hideLabels = [
  "空白领域",
  "文献编码",
  "文献数量",
  "单一版本",
  "多个版本",
  "责任方式",
];
const orders = [
  { k: "作者音序", i: "author", forward: "A–Z", reverse: "Z–A" },
  { k: "标题音序", i: "title", forward: "A–Z", reverse: "Z–A" },
  { k: "添加时间", i: "added", forward: "新到旧", reverse: "旧到新" },
  { k: "出版时间", i: "year", forward: "新到旧", reverse: "旧到新" },
  { k: "版本数量", i: "editions", forward: "多到少", reverse: "少到多" },
] as const;
type Order = (typeof orders)[number]["i"] | "recent";
const pinyin = new Intl.Collator("zh-Hans-CN-u-co-pinyin");
const filters = {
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
type View = { filter: typeof filters; sort: Order; descending: boolean };
type Views = Record<"library" | "favorites" | "history", View>;
function cleanFilter(data: Data, f?: typeof filters) {
  const result = { ...filters };
  if (!f) return result;
  for (const k of ["from", "to", "type", "language", "tag", "domain"] as const)
    if (typeof f[k] === "string") result[k] = f[k];
  if (Array.isArray(f.hidden))
    result.hidden = hideLabels.filter((x) => f.hidden.includes(x));
  if (Array.isArray(f.hiddenRelations)) {
    const hidden = f.hiddenRelations.filter((k) => data.relations.includes(k));
    result.hiddenRelations =
      hidden.length === f.hiddenRelations.length ? f.hiddenRelations : hidden;
  }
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
function RelationFilter({
  kinds,
  hidden,
  set,
}: {
  kinds: string[];
  hidden: string[] | null;
  set: (v: string[] | null) => void;
}) {
  const selected = hidden ?? kinds;
  if (!kinds.length) return null;
  return (
    <div className="relationFilter" role="group" aria-label="文献关联">
      <b>文献关联</b>
      <label className="row">
        <input
          type="checkbox"
          checked={selected.length === kinds.length}
          ref={(el) => {
            if (el)
              el.indeterminate =
                selected.length > 0 && selected.length < kinds.length;
          }}
          onChange={(e) => set(e.target.checked ? null : [])}
        />
        全部关联
      </label>
      {kinds.map((kind, i) => (
        <label key={kind} className="row">
          <input
            type="checkbox"
            checked={selected.includes(kind)}
            onChange={(e) => {
              const next = e.target.checked
                ? [...selected, kind]
                : selected.filter((k) => k !== kind);
              set(next.length === kinds.length ? null : next);
            }}
          />
          <span>{kind}</span>
          <i style={{ background: relationColor(i) }} />
        </label>
      ))}
    </div>
  );
}
function restoreOptions(data: Data): Views {
  const all = pc.viewOptions() as Partial<Views> | null;
  function restore(k: keyof Views): View {
    const v = all?.[k];
    return {
      filter: cleanFilter(data, v?.filter),
      sort:
        v && orders.some((o) => o.i === v.sort)
          ? v.sort
          : k === "history"
            ? "recent"
            : "added",
      descending: !!v?.descending,
    };
  }
  return {
    library: restore("library"),
    favorites: restore("favorites"),
    history: restore("history"),
  };
}
type Visit = { id: string; index: number };
type Overlay = {
  trail?: Visit[];
  revision?: number;
  name: string;
  w?: Work;
  index?: number;

  works?: Work[];
};
// Preserve the live request and report while other views are active.
const ResearchView = memo(
  (props: React.ComponentProps<typeof Analysis> & { active: boolean }) => (
    <Analysis {...props} />
  ),
  (_, next) => !next.active,
);
export default function Page() {
  const [data, setData] = useState<Data>(initial),
    [error, setError] = useState("");
  const [, redraw] = useState(0);
  const formatsChanged = (
    change: string[] | Pick<Data, "countries" | "terms" | "relations">,
  ) => {
    if (!Array.isArray(change))
      save({
        ...data,
        ...change,
        works: data.works.map(optionRemoval(data, change).clear),
      });
    else if (change.some((k) => !data.terms.languages.includes(k)))
      save({
        ...data,
        terms: {
          ...data.terms,
          languages: languageOptions([...data.terms.languages, ...change]),
        },
      });
    redraw((n) => n + 1);
    return current.current;
  };
  const [autoBackups, configureBackups] = useState(false);
  const [destination, to] = useState("");
  const [localMatch, matchLocal] = useState("");
  const [page, setPage] = useState(9),
    [mode, setMode] = useState(0),
    [q, search] = useState(""),
    [viewsState, setViews] = useState(() => restoreOptions(data)),
    [recent, record] = useState<string[]>(session.recent);
  const [pop, popup] = useState(""),
    [overlay, show] = useState<Overlay>({ name: "" }),
    [selected, select] = useState<string[]>([]),
    [p, paginate] = useState(1),
    [size, pageSize] = useState(12);
  const [notice, notify] = useState(""),
    [collapsed, collapse] = useState(false),
    [mobile, menu] = useState(false);
  const [focus, focusOn] = useState(""),
    [main, chooseMain] = useState(""),
    [draft, editFilter] = useState(filters);
  const input = useRef<HTMLInputElement>(null),
    timer = useRef<any>(null),
    current = useRef(data);
  const scope = page === 2 ? "favorites" : page === 3 ? "history" : "library";
  // A sidebar shortcut is a fresh view; its filters/sort never enter viewOptions.
  const [quick, setQuick] = useState<View | null>(null);
  const currentView = quick ?? viewsState[scope];
  const { filter, sort, descending } = currentView;
  const domain = page <= 3 ? filter.domain : "";
  function updateView(change: Partial<View>) {
    if (quick) {
      setQuick({ ...quick, ...change });
      return;
    }
    setViews((prev) => ({ ...prev, [scope]: { ...prev[scope], ...change } }));
  }
  function setFilter(filter: typeof filters) {
    updateView({ filter });
  }
  function focusDomain(code: string) {
    const next = { ...filter, domain: code };
    if (scope === "library" && code) setQuick({ ...currentView, filter: next });
    else setFilter(next);
  }
  useEffect(() => {
    try {
      pc.viewOptions({ libraryId: session.libraryId, views: viewsState });
    } catch (e) {
      console.warn("未能保存视图设置", e);
    }
  }, [viewsState]);
  useEffect(
    () =>
      pc.onMcpWrite((id) => {
        // Do not race an unsaved editor. The MCP caller receives the busy result.
        const allowed = !document.querySelector(
          'dialog[open]:not([aria-label="工作台设置"]):not([aria-label="MCP 接口"])',
        );
        const next = pc.mcpCommit({
          id,
          libraryId: session.libraryId,
          allowed,
        });
        if (!next) return;
        current.current = next;
        setData(next);
        const keep = new Set(next.works.map((w) => w.id));
        record((old) => old.filter((id) => keep.has(id)));
        select((old) => old.filter((id) => keep.has(id)));
      }),
    [],
  );
  const [visitedAI, rememberAI] = useState(false);
  useEffect(() => {
    if (page === 6) rememberAI(true);
  }, [page]);
  const { works } = data;
  const quantities = counts(works);
  function visit(id: string) {
    close();
    nav(7);
    focusOn(id);
  }
  function folder(t: string) {
    close();
    nav(8);
    focusOn(t);
  }
  const toast = (msg: string) => {
    notify(msg);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => notify(""), 3700);
  };
  function save(next: Data, restore = false, reset = false) {
    try {
      next = organize(next);
      pc.save({ data: next, restore, reset, libraryId: session.libraryId });
      setData(next);
      setViews((prev) => {
        let result = prev;
        for (const k of Object.keys(prev) as (keyof Views)[]) {
          const v = prev[k],
            f = cleanFilter(next, v.filter);
          if (
            f.hiddenRelations !== v.filter.hiddenRelations ||
            f.tag !== v.filter.tag ||
            f.domain !== v.filter.domain ||
            f.language !== v.filter.language ||
            f.type !== v.filter.type
          )
            result = { ...result, [k]: { ...v, filter: f } };
        }
        return result;
      });
      setQuick((v) => {
        if (!v) return null;
        const f = cleanFilter(next, v.filter);
        return !f.domain && v.filter.domain
          ? null
          : f.hiddenRelations === v.filter.hiddenRelations &&
              f.tag === v.filter.tag &&
              f.type === v.filter.type &&
              f.language === v.filter.language
            ? v
            : { ...v, filter: f };
      });
      current.current = next;
      setError("");
    } catch (err: any) {
      setError("保存未完成・" + err.message);
      window.alert("保存未完成，请核对书目信息和磁盘空间。\\n" + err.message);
      throw err;
    }
  }
  async function backup() {
    if (await pc.exportBackup(session.libraryId)) toast("已保存 JSON 备份");
  }
  function imported(d: Data, restore: boolean) {
    save(d, restore);
    if (restore) {
      pc.recent([]);
      record([]);
    }
    close();
    nav(0);
    toast(restore ? "已恢复备份" : "已导入文献");
  }
  function replace(list: Work[]) {
    save({ ...current.current, works: list });
  }
  useEffect(() => {
    const close = (e: MouseEvent) => {
      // Row and page checkboxes close the popup in the same React update as selection.
      if (
        !(e.target as HTMLElement).closest(
          '[data-popup], .table input[type="checkbox"]',
        )
      )
        popup("");
    };
    const keys = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === "s"
      ) {
        e.preventDefault();
        if (e.repeat || e.isComposing) return;
        const dialog =
          (e.target as Element)?.closest?.("dialog[open]") ??
          Array.from(document.querySelectorAll("dialog[open]")).at(-1);
        // Only the active dialog may save. Never activate an unrelated primary action.
        const saveButton = dialog?.querySelector<HTMLButtonElement>(
          "button[data-save]:enabled",
        );
        if (saveButton && saveButton.closest("dialog") === dialog)
          saveButton.click();
        return;
      }
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") {
        popup("");
        menu(false);
        if (e.target === input.current) {
          search("");
          input.current?.blur();
        }
      }
    };
    document.addEventListener("click", close, true);
    window.addEventListener("keydown", keys);
    return () => {
      document.removeEventListener("click", close, true);
      window.removeEventListener("keydown", keys);
    };
  }, []);
  useEffect(() => {
    paginate(1);
    select([]);
  }, [q, filter, sort, descending, size]);
  const [directoryView, reopenDirectory] = useState(0);
  function nav(index: number, t?: string) {
    if (index === 8) reopenDirectory((v) => v + 1);
    focusOn("");
    matchLocal("");
    setPage(index);
    setMode(index === 1 ? 1 : 0);
    search("");
    setQuick(
      index < 2 && t
        ? {
            filter: { ...filters, domain: t },
            sort: "added",
            descending: false,
          }
        : null,
    );
    menu(false);
    popup("");
    select([]);
    paginate(1);
  }
  function view(i: number) {
    if (i === 1) select([]);
    setMode(i);

    if (page < 2) setPage(i);
    popup("");
  }
  function toggle(s: string) {
    popup(pop === s ? "" : s);
  }
  function modal(name: string, w?: Work, index = 0) {
    popup("");
    menu(false);
    show({ name, w, index });
  }
  function create(t = domain || loose) {
    to(t);
    modal("导入");
  }
  function close() {
    show({ name: "" });
  }

  function star(w: Work) {
    replace(works.map((v) => (v.id === w.id ? { ...v, star: !v.star } : v)));
  }
  function open(w: Work, index = 0) {
    visitWork(w, [], index);
  }
  function visitWork(w: Work, trail: Visit[] = [], index = 0) {
    let ids = [w.id, ...recent.filter((id) => id !== w.id)].slice(0, 60);
    record(ids);
    pc.recent(ids);
    popup("");
    menu(false);
    show({ name: "详情", w, index, trail });
  }
  const tokens = q.trim().split(/\s+/).map(norm).filter(Boolean);
  const nfilter = Object.entries(filter).filter(([k, v]) =>
    k === "hiddenRelations"
      ? v !== null
      : k === "hidden"
        ? JSON.stringify(filter.hidden) !== JSON.stringify(filters.hidden)
        : !!v,
  ).length;
  // The detail pane shows incoming links as well as outgoing ones.
  const incoming = new Map<string, string[]>();
  if (tokens.length)
    for (const w of works)
      for (const { to, kind } of w.links) {
        if (!incoming.has(to)) incoming.set(to, []);
        incoming.get(to)!.push(kind);
      }
  function matchesSearch(w: Work) {
    if (!tokens.length) return true;
    const value = haystack(w, data.catalog, incoming.get(w.id));
    return tokens.every((token) => value.includes(token));
  }
  const list = works.filter(
    (w) =>
      (page !== 2 || w.star) &&
      (page !== 3 || recent.includes(w.id)) &&
      (!domain || inside(w.topic, domain)) &&
      matchesSearch(w) &&
      (!filter.type || filter.type === w.type) &&
      (!filter.tag || w.tags.includes(filter.tag)) &&
      !filter.hidden.includes(
        w.editions.length === 1 ? "单一版本" : "多个版本",
      ) &&
      w.editions.some(
        (e) =>
          (!filter.language || filter.language === e.language) &&
          (!filter.from || +e.year >= +filter.from) &&
          (!filter.to || (!!e.year && +e.year <= +filter.to)),
      ),
  );
  const positions = new Map(works.map((w, i) => [w.id, i]));
  function compare(a: Work, b: Work) {
    const x = a.editions[0],
      y = b.editions[0];
    switch (sort) {
      case "year":
        return +y.year - +x.year;
      case "editions":
        return b.editions.length - a.editions.length;
      case "author":
      case "title":
        return pinyin.compare(x[sort], y[sort]);
      case "recent":
        return recent.indexOf(a.id) - recent.indexOf(b.id);
      case "added":
        return positions.get(a.id)! - positions.get(b.id)!;
    }
  }
  list.sort((a, b) => (descending ? compare(b, a) : compare(a, b)));
  const pages = Math.max(1, Math.ceil(list.length / size)),
    cur = Math.min(pages, p),
    visible = list.slice((cur - 1) * size, cur * size);
  const marked = new Set(selected);
  const chosen = mode === 1 ? [] : list.filter((w) => marked.has(w.id));
  const count = list.reduce((v, w) => v + w.editions.length, 0);
  const mixed =
    new Set(chosen.map((w) => lang(w.editions[0].language))).size > 1 ||
    chosen.some((w) => lang(w.editions[0].language) === "未识别语言");
  const title = domain
    ? filter.hidden.includes("文献编码")
      ? data.catalog[domain]?.name || domain
      : label(data.catalog, domain)
    : page < 2
      ? "全部文献"
      : modules[page].title;
  function exp(rows: Work[]) {
    popup("");
    show({ name: "导出", works: rows });
  }
  function del(rows: Work[]) {
    popup("");
    show({ name: "删除", works: rows });
  }
  function removeWorks(ids: string[]) {
    replace(drop(works, ids));
    const kept = recent.filter((id) => !ids.includes(id));
    record(kept);
    pc.recent(kept);
    select(selected.filter((id) => !ids.includes(id)));
    close();
    toast("已移除所选文献");
  }
  function onSave(
    w: Work,
    target?: string,
    unlinked: string[] = [],
    opts?: Pick<Data, "countries" | "relations" | "terms">,
    reverse: Record<string, string> = {},
    removed: string[] = [],
    editionId?: string,
  ) {
    const prev = works.find((v) => v.id === w.id);
    const base = removed.length
      ? works.map((v) => ({
          ...v,
          links: v.links.filter(
            (l) =>
              !removed.includes(l.kind) ||
              (l.to === w.id &&
                !!reverse[v.id] &&
                !removed.includes(reverse[v.id])),
          ),
        }))
      : works;
    let list = prev ? base.map((v) => (v.id === w.id ? w : v)) : [w, ...base];
    if (unlinked.length)
      list = list.map((v) =>
        unlinked.includes(v.id)
          ? { ...v, links: v.links.filter((l) => l.to !== w.id) }
          : v,
      );
    list = list.map((v) =>
      reverse[v.id]
        ? {
            ...v,
            links: v.links.map((l) =>
              l.to === w.id ? { ...l, kind: reverse[v.id] } : l,
            ),
          }
        : v,
    );
    const changed = new Map<string, string>();
    for (const e of w.editions)
      for (const p of e.people) {
        if (!p.id) continue;
        const prior = prev?.editions
          .find((z) => z.id === e.id)
          ?.people.find((x) => x.id === p.id);
        if ((prior && prior.nation !== p.nation) || (!prior && p.nation))
          changed.set(p.id, p.nation);
      }
    if (changed.size)
      list = list.map((v) => ({
        ...v,
        editions: v.editions.map((e) => ({
          ...e,
          people: e.people.map((p) =>
            changed.has(p.id) ? { ...p, nation: changed.get(p.id)! } : p,
          ),
        })),
      }));
    if (target) list = combine(list, target, [w.id]);
    save({ ...data, ...opts, works: list });
    if (prev) {
      const updated = current.current.works.find(
        (v) => v.id === (target || w.id),
      )!;
      const index = Math.max(
        0,
        updated.editions.findIndex((v) => v.id === editionId),
      );
      show({
        ...overlay,
        w: updated,
        index,
        revision: (overlay.revision || 0) + 1,
      });
    } else {
      close();
      if (page !== 6) nav(0);
    }
    toast(target ? "已合并" : prev ? "文献信息已更新" : "文献已入库");
  }
  const toolProps = {
    data,
    save,
    toast,
    open,
    add: (e: Partial<Edition>, type?: string, topic?: string) => {
      const work = newWork(topic || domain || loose, e, type);
      modal("编辑", work);
      return work.id;
    },
  };
  const navBtn = (i: number) => {
    const { title, Icon } = modules[i];
    return (
      <button
        key={i}
        className={"navBtn " + (!domain && page === i ? "active" : "")}
        onClick={() => {
          if (page < 2 && i < 2 && i !== page && !quick && !domain) view(i);
          else {
            if (i < 2 && viewsState.library.filter.domain) {
              setViews((prev) => ({
                ...prev,
                library: {
                  ...prev.library,
                  filter: { ...prev.library.filter, domain: "" },
                },
              }));
            }
            nav(i);
          }
        }}
        title={title}
      >
        <Icon />
        <span>{title}</span>
      </button>
    );
  };
  const active =
    (overlay.w && works.find((w) => w.id === overlay.w?.id)) || overlay.w;
  const trail = overlay.trail || [];
  const previous = trail.at(-1);
  const lastBook = previous && works.find((v) => v.id === previous.id);
  function rowTools(w: Work) {
    return (
      <div className="rowtools" onClick={(e) => e.stopPropagation()}>
        <Favorite w={w} star={star} />
        <div className="relative" data-popup>
          <button
            className={"icon more " + (pop === w.id ? "pressed" : "")}
            aria-label="更多操作"
            onClick={() => toggle(w.id)}
          >
            <Ellipsis />
          </button>
          {pop === w.id && (
            <div className="dropdown menu right">
              <button onClick={() => open(w)}>
                <SquarePen />
                编辑文献
              </button>
              <button onClick={() => modal("详情", w, -1)}>
                <Plus />
                添加版本
              </button>
              <button onClick={() => exp([w])}>
                <FileDown />
                导出文献
              </button>
              <hr />
              <button className="danger" onClick={() => del([w])}>
                <Trash2 />
                删除文献
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }
  function toggleSelection(ids: string[], checked: boolean) {
    popup("");
    select((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return [...next];
    });
  }
  function checkbox(w: Work) {
    return (
      <input
        type="checkbox"
        aria-label={"选择 " + w.editions[0].title}
        checked={marked.has(w.id)}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => toggleSelection([w.id], e.target.checked)}
      />
    );
  }
  function clearRecent() {
    pc.recent([]);
    record([]);
    toast("已清空最近浏览");
  }
  const firstSteps = (
    <section className="card firstSteps">
      <div className="intro">
        <h2>建立你的第一份文献档案</h2>
        <div className="row wrap">
          <button className="btn primary" onClick={() => create()}>
            <Plus />
            录入第一部文献
          </button>
        </div>
        <figure className="epigraph">
          <blockquote lang="grc">
            <p>
              Τοὺς θησαυροὺς τῶν πάλαι σοφῶν ἀνδρῶν, οὓς ἐκεῖνοι κατέλιπον ἐν
              βιβλίοις γράψαντες, ἀνελίττων κοινῇ σὺν τοῖς φίλοις διέρχομαι.
            </p>
          </blockquote>
          <figcaption lang="en">
            — Xenophon, <cite>Memorabilia</cite>, 1.6.14
          </figcaption>
        </figure>
      </div>
    </section>
  );
  const home = (
    <Home
      {...{ data, recent, nav, open }}
      clear={clearRecent}
      emptyIntro={firstSteps}
      showBackups={() => modal("文献库备份")}
      preferences={() => modal("设置")}
    />
  );
  return (
    <div
      className={
        "workspace " +
        (collapsed ? "compact " : "") +
        (mobile ? "mobileOpen" : "")
      }
    >
      {mobile && <div className="shade" onClick={() => menu(false)} />}
      <aside>
        <button className="brand" title="返回首页" onClick={() => nav(9)}>
          <Logo />
        </button>
        <div className="navigation">
          <nav>{[0, 1, 7, 8].map(navBtn)}</nav>
          <div className="sidegroup">
            {[...children(data), loose].map((t) => (
              <div
                key={t}
                className={"domain " + (t === domain ? "active" : "")}
              >
                <button
                  className="navBtn"
                  title={label(data.catalog, t)}
                  onClick={() => nav(0, t)}
                >
                  <span className="code">{t === loose ? "—" : t}</span>
                  <span>{data.catalog[t]?.name || t}</span>
                  <small>{quantities[t] || 0}</small>
                </button>
              </div>
            ))}
          </div>
          <div className="sidegroup">{[4, 5, 6].map(navBtn)}</div>
        </div>
      </aside>
      <main>
        <header className="top">
          <button
            className="icon panel"
            title="切换侧栏"
            onClick={() =>
              window.innerWidth <= 840 ? menu(!mobile) : collapse(!collapsed)
            }
          >
            <PanelLeft />
          </button>
          <span className="vline" />
          <div className="search">
            <Search />
            <input
              ref={input}
              type="search"
              aria-label="检索文献"
              placeholder={
                page === 7
                  ? "搜索姓名、别名、国籍…"
                  : page === 8
                    ? "搜索编码、领域、分类说明…"
                    : "搜索标题、主要责任者、出版社、标签、知识领域等信息"
              }
              value={q}
              onChange={(e) => {
                if (page === 9 || (page > 3 && page < 7)) {
                  setPage(0);
                  setMode(0);
                }
                search(e.target.value);
              }}
            />
          </div>
          <div className="spacer" />
          {error && <span className="warn">{error}</span>}
          <button
            className="btn primary create"
            aria-label="录入文献"
            title="录入文献"
            onClick={() => create()}
          >
            <Plus />
            录入文献
          </button>
          <button
            className="icon workspacePreferences"
            title="工作台设置"
            aria-label="工作台设置"
            onClick={() => modal("设置")}
          >
            <Settings />
          </button>
        </header>
        <div className="content">
          {session.demo && (
            <div className="demoNotice">
              正在使用示例文献库，内容仅供演示。所做的修改仍会保存。
            </div>
          )}
          <div className="pageHead">
            <div className="viewHeading">
              <h1>{title}</h1>
              {page <= 3 && (
                <div className="summary">
                  {q ? "找到" : "共"} <strong>{list.length}</strong> 部文献
                  <span>・</span>
                  <strong>{count}</strong> 个版本
                </div>
              )}
            </div>
            {page === 3 && (
              <button
                className="btn"
                disabled={!recent.length}
                onClick={clearRecent}
              >
                <Trash2 />
                清空最近浏览
              </button>
            )}
          </div>
          {(page === 6 || visitedAI) && (
            <div hidden={page !== 6}>
              <ResearchView active={page === 6} {...toolProps} />
            </div>
          )}
          <Fragment key={page}>
            {page === 9 ? (
              home
            ) : page === 7 ? (
              <Authors {...{ data, save, open, q, focus, focusOn }} />
            ) : page === 8 ? (
              <Domains
                key={directoryView}
                {...{
                  data,
                  save,
                  open,
                  q,
                  focus,
                  focusOn: (s: string) => {
                    focusOn(s);
                    search("");
                  },
                  nav,
                }}
                add={create}
              />
            ) : page === 4 ? (
              <LocalFiles {...toolProps} selectedId={localMatch} />
            ) : page === 5 ? (
              <Subscriptions
                {...toolProps}
                rememberTitles={(titles) => {
                  const latest = current.current;
                  const feeds = latest.feeds.map((f) =>
                    !f.name && titles.has(f.url)
                      ? { ...f, name: titles.get(f.url)! }
                      : f,
                  );
                  if (feeds.some((v, i) => v !== latest.feeds[i]))
                    save({ ...latest, feeds });
                }}
              />
            ) : page === 6 ? null : (
              <>
                <div className="toolbar">
                  <div className="switch">
                    {[List, Network].map((I, i) => (
                      <button
                        key={i}
                        className={mode === i ? "on" : ""}
                        onClick={() => view(i)}
                        title={views[i] + "视图"}
                      >
                        <I />
                        <span>{views[i]}</span>
                      </button>
                    ))}
                  </div>
                  <div className="tools">
                    <div data-popup className="relative">
                      <button
                        className={"plain " + (nfilter ? "selected" : "")}
                        onClick={() => {
                          editFilter(filter);
                          toggle("filter");
                        }}
                      >
                        <SlidersHorizontal />
                        筛选{nfilter ? "・" + nfilter : ""}
                        <ChevronDown className="chev" />
                      </button>
                      {pop === "filter" && (
                        <div className="dropdown right filter">
                          <div className="between">
                            <b>筛选文献</b>
                            <button
                              className="link"
                              onClick={() => {
                                editFilter(filters);
                                setFilter(filters);
                                popup("");
                              }}
                            >
                              重置
                            </button>
                          </div>
                          <div className="filterPair">
                            {(
                              [
                                ["type", "类型", data.terms.forms],
                                ["language", "语言", data.terms.languages],
                              ] as const
                            ).map(([k, label, values]) => (
                              <label key={k}>
                                {label}
                                {k === "language" ? (
                                  <LanguageChoice
                                    placeholder="全部"
                                    value={draft.language}
                                    items={data.terms.languages}
                                    add={(v) => formatsChanged([v])}
                                    set={(v) =>
                                      editFilter({ ...draft, language: v })
                                    }
                                  />
                                ) : (
                                  <select
                                    aria-label={label}
                                    value={draft[k]}
                                    onChange={(e) =>
                                      editFilter({
                                        ...draft,
                                        [k]: e.target.value,
                                      })
                                    }
                                  >
                                    <option value="">全部</option>
                                    {values.map((v) => (
                                      <option key={v}>{v}</option>
                                    ))}
                                  </select>
                                )}
                              </label>
                            ))}
                          </div>
                          <label>
                            领域
                            <select
                              aria-label="领域"
                              value={draft.domain}
                              onChange={(e) => {
                                const next = {
                                  ...draft,
                                  domain: e.target.value,
                                };
                                editFilter(next);
                                setFilter(next);
                              }}
                            >
                              <option value="">全部领域</option>
                              {[...data.topics, loose].map((c) => (
                                <option key={c} value={c}>
                                  {domainOption(data.catalog, c)}
                                </option>
                              ))}
                            </select>
                          </label>
                          <div className="hideFields">
                            <span>隐藏</span>
                            <details>
                              <summary>
                                {[
                                  ...draft.hidden,
                                  ...((draft.hiddenRelations ?? data.relations)
                                    .length
                                    ? ["文献关联"]
                                    : []),
                                ].join("、") || "不隐藏"}
                              </summary>
                              {hideLabels.map((k) => (
                                <label key={k} className="row">
                                  <input
                                    type="checkbox"
                                    checked={draft.hidden.includes(k)}
                                    onChange={(e) =>
                                      editFilter({
                                        ...draft,
                                        hidden: e.target.checked
                                          ? [...draft.hidden, k]
                                          : draft.hidden.filter((v) => v !== k),
                                      })
                                    }
                                  />
                                  {k}
                                </label>
                              ))}
                              <RelationFilter
                                kinds={data.relations}
                                hidden={draft.hiddenRelations}
                                set={(hiddenRelations) =>
                                  editFilter({ ...draft, hiddenRelations })
                                }
                              />
                            </details>
                          </div>
                          <TagFilter
                            value={draft.tag}
                            options={data.terms.tags}
                            set={(tag) => editFilter({ ...draft, tag })}
                          />
                          <label>
                            出版年份
                            <div className="row">
                              <input
                                placeholder="起始年"
                                type="number"
                                value={draft.from}
                                onChange={(e) =>
                                  editFilter({ ...draft, from: e.target.value })
                                }
                              />
                              <span>至</span>
                              <input
                                placeholder="截止年"
                                type="number"
                                value={draft.to}
                                onChange={(e) =>
                                  editFilter({ ...draft, to: e.target.value })
                                }
                              />
                            </div>
                          </label>
                          <button
                            className="btn primary"
                            onClick={() => {
                              setFilter(draft);
                              popup("");
                            }}
                          >
                            应用筛选
                          </button>
                        </div>
                      )}
                    </div>
                    <div data-popup className="relative">
                      <button
                        className="plain"
                        title="排序"
                        onClick={() => toggle("sort")}
                      >
                        <ArrowDownWideNarrow />

                        <span>排序</span>
                        <ChevronDown className="chev" />
                      </button>
                      {pop === "sort" && (
                        <div className="dropdown right mapSort">
                          {orders.map(({ k, i, forward, reverse }) => (
                            <div
                              key={i}
                              className={sort === i ? "activeSort" : ""}
                            >
                              <span>{k}</span>
                              <select
                                aria-label={k}
                                value={
                                  sort === i
                                    ? descending
                                      ? "desc"
                                      : "asc"
                                    : ""
                                }
                                onChange={(e) => {
                                  const desc = e.target.value === "desc";
                                  updateView({ sort: i, descending: desc });
                                  popup("");
                                }}
                              >
                                <option value="" disabled hidden>
                                  选择顺序
                                </option>
                                <option value="asc">正序・{forward}</option>
                                <option value="desc">倒序・{reverse}</option>
                              </select>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <span className="vline" />
                    <button
                      className="plain"
                      onClick={() => exp(chosen.length ? chosen : list)}
                      disabled={!list.length}
                    >
                      <Download />
                      导出
                    </button>
                  </div>
                </div>
                {mode === 0 && chosen.length > 0 && (
                  <div className="selection">
                    <b>已选 {chosen.length} 部</b>
                    <div className="spacer" />
                    {chosen.length > 1 && (
                      <button
                        onClick={() => {
                          chooseMain(chosen[0].id);
                          show({ name: "合并", works: chosen });
                        }}
                      >
                        <Merge />
                        合并
                      </button>
                    )}
                    <button onClick={() => select(list.map((w) => w.id))}>
                      <ListChecks />
                      全选
                    </button>
                    <button className="danger" onClick={() => del(chosen)}>
                      <Trash2 />
                      删除
                    </button>
                    <button className="icon" onClick={() => select([])}>
                      <X />
                    </button>
                  </div>
                )}
                {!works.length && page < 2 ? (
                  <div className="card">
                    <Empty title="尚未录入文献" />
                  </div>
                ) : !list.length && mode !== 1 ? (
                  <div className="card">
                    <Empty
                      title={
                        page === 3 && !q
                          ? "暂无浏览记录"
                          : page === 2 && !q
                            ? "还没有收藏文献"
                            : "这里还没有匹配的文献"
                      }
                    >
                      {q || nfilter ? (
                        <button
                          className="btn"
                          onClick={() => {
                            search("");
                            setFilter(filters);
                          }}
                        >
                          清除搜索和筛选
                        </button>
                      ) : page >= 2 ? (
                        <button className="btn" onClick={() => nav(0)}>
                          查看文献总库
                        </button>
                      ) : null}
                    </Empty>
                  </div>
                ) : mode === 1 ? (
                  <MapView
                    list={list}
                    scope={domain}
                    focusDomain={focusDomain}
                    hidden={filter.hidden}
                    catalog={data.catalog}
                    title={title}
                    relations={data.relations}
                    hiddenRelations={filter.hiddenRelations}
                    open={open}
                  />
                ) : (
                  <>
                    <div className="card table">
                      <div className="tr th">
                        <input
                          type="checkbox"
                          aria-label="选择当前页"
                          checked={visible.every((w) => marked.has(w.id))}
                          onChange={(e) =>
                            toggleSelection(
                              visible.map((w) => w.id),
                              e.target.checked,
                            )
                          }
                        />
                        <span>标题</span>
                        <span className="author">责任者</span>
                        <span className="country">语言</span>
                        <span className="pub">出版信息</span>
                        <span className="field">知识领域</span>
                        <span className="vers">版本</span>
                        <span />
                      </div>
                      {visible.map((w) => {
                        const e = w.editions[0],
                          hideRoles = filter.hidden.includes("责任方式"),
                          lines = responsibilityLines(e).filter(
                            (x) => !hideRoles || !x.section,
                          ),
                          publication = publicationLine(e);
                        return (
                          <div
                            key={w.id}
                            className={
                              "tr entry " + (marked.has(w.id) ? "checked" : "")
                            }
                            onClick={() => open(w)}
                          >
                            {checkbox(w)}
                            <button className="book">
                              <span>
                                <b title={e.title}>{e.title}</b>
                              </span>
                            </button>
                            <span className="author">
                              {lines.length
                                ? lines.map(
                                    (
                                      {
                                        section,
                                        role,
                                        people,
                                        suffix,
                                        separator,
                                      },
                                      idx,
                                    ) => (
                                      <span
                                        key={idx}
                                        className={
                                          "byRole" +
                                          (section ? " secondary" : "")
                                        }
                                      >
                                        {people.map(({ name, id }, n) => (
                                          <span key={n}>
                                            {n ? separator : ""}
                                            {id ? (
                                              <button
                                                title={name}
                                                onClick={(ev) => {
                                                  ev.stopPropagation();
                                                  visit(id);
                                                }}
                                              >
                                                {name}
                                              </button>
                                            ) : (
                                              name
                                            )}
                                          </span>
                                        ))}
                                        {suffix && (
                                          <span className="bylineSuffix">
                                            {suffix}
                                          </span>
                                        )}{" "}
                                        {!hideRoles && <small>{role}</small>}
                                      </span>
                                    ),
                                  )
                                : "—"}
                            </span>
                            <span className="country">{e.language}</span>
                            <div className="pub">
                              <span>{e.publisher || "—"}</span>
                              <small title={publication}>{publication}</small>
                            </div>
                            <span className="field">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  folder(w.topic);
                                }}
                              >
                                <Badge
                                  hideCode={filter.hidden.includes("文献编码")}
                                  catalog={data.catalog}
                                  name={w.topic}
                                />
                              </button>
                            </span>
                            <button className="vers" title="查看全部版本">
                              <Layers />
                              {w.editions.length} <span>个版本</span>
                            </button>
                            {rowTools(w)}
                          </div>
                        );
                      })}
                    </div>
                    <footer className="pagination">
                      <span>
                        第 {(cur - 1) * size + 1} –{" "}
                        {(cur - 1) * size + visible.length} 部，共 {list.length}{" "}
                        部
                      </span>
                      <div className="spacer" />
                      <select
                        aria-label="每页数量"
                        value={size}
                        onChange={(e) => pageSize(+e.target.value)}
                      >
                        {[12, 24, 48, 96].map((n) => (
                          <option value={n} key={n}>
                            {n} 部 / 页
                          </option>
                        ))}
                      </select>
                      <button
                        className="icon"
                        disabled={cur === 1}
                        onClick={() => {
                          paginate(cur - 1);
                          window.scrollTo(0, 0);
                        }}
                      >
                        <ChevronLeft />
                      </button>
                      {Array.from({ length: pages }, (_, i) => i + 1)
                        .filter((i) => Math.abs(i - cur) <= 2)
                        .map((n) => (
                          <button
                            className={"icon " + (n === cur ? "pressed" : "")}
                            key={n}
                            onClick={() => {
                              paginate(n);
                              window.scrollTo(0, 0);
                            }}
                          >
                            {n}
                          </button>
                        ))}
                      <button
                        className="icon"
                        disabled={cur === pages}
                        onClick={() => {
                          paginate(cur + 1);
                          window.scrollTo(0, 0);
                        }}
                      >
                        <ChevronRight />
                      </button>
                    </footer>
                  </>
                )}
              </>
            )}
          </Fragment>
        </div>
      </main>
      {overlay.name === "详情" && active && (
        <Editor
          formatsChanged={formatsChanged}
          index={overlay.index ?? 0}
          submit={onSave}
          key={active.id + "-" + (overlay.revision || 0)}
          removeLast={() => removeWorks([active.id])}
          detach={(id) => {
            replace(separate(works, active.id, id));
            close();
            nav(0);
            toast("已拆分");
          }}
          author={visit}
          folder={folder}
          initial={active}
          data={data}
          close={close}
          star={star}
          open={(next, index) =>
            visitWork(next, [...trail, { id: active.id, index }])
          }
          back={
            lastBook && previous
              ? () => visitWork(lastBook, trail.slice(0, -1), previous.index)
              : undefined
          }

          exp={() => exp([active])}
          local={() => {
            close();
            nav(4);
            matchLocal(active.id);
          }}
        />
      )}
      {overlay.name === "编辑" && active && (
        <Editor
          formatsChanged={formatsChanged}
          initial={active}
          index={overlay.index || 0}
          data={data}
          close={close}
          submit={onSave}
        />
      )}
      {overlay.name === "导出" && (
        <Transfer data={data} rows={overlay.works!} close={close} />
      )}
      {["导入", "恢复"].includes(overlay.name) && (
        <Importer
          submit={onSave}
          formatsChanged={formatsChanged}
          batch={overlay.name === "恢复"}
          pick={(e, type) =>
            modal("编辑", newWork(destination || loose, e, type))
          }
          data={data}
          topic={destination || loose}
          close={close}
          done={imported}
        />
      )}

      {["删除", "合并"].includes(overlay.name) && (
        <Modal title={overlay.name + "文献"} close={close}>
          <div className="body">
            {overlay.name === "合并" ? (
              <>
                {chosen.map((w) => (
                  <label className="row option" key={w.id}>
                    <input
                      type="radio"
                      onChange={() => chooseMain(w.id)}
                      checked={main === w.id}
                    />
                    {summary(w.editions[0])}
                  </label>
                ))}
              </>
            ) : (
              <p>
                {"将删除 " +
                  (overlay.works!.length === 1
                    ? "《" + overlay.works![0].editions[0].title + "》"
                    : overlay.works!.length + " 部文献") +
                  "及其所有版本。"}
                本地文件不受影响。此操作无法撤销。
              </p>
            )}
          </div>
          <footer>
            <button className="btn" onClick={close}>
              取消
            </button>
            <button
              disabled={overlay.name === "合并" && mixed}
              className={
                "btn " + (overlay.name === "合并" ? "primary" : "destructive")
              }
              onClick={() => {
                const ids = (
                  overlay.works || works.filter((w) => w.sample)
                ).map((w) => w.id);
                if (overlay.name === "删除") {
                  removeWorks(ids);
                  return;
                }
                replace(
                  combine(
                    works,
                    main,
                    ids.filter((id) => id !== main),
                  ),
                );
                select([]);
                close();
                toast("已合并");
              }}
            >
              确认{overlay.name}
            </button>
          </footer>
        </Modal>
      )}
      {overlay.name === "文献库备份" && (
        <BackupPanel
          editing={autoBackups}
          close={close}
          restore={() => {
            to(loose);
            modal("恢复");
          }}
          apply={(d) => imported(d, true)}
          exportLocal={backup}
          schedule={() => configureBackups(true)}
        />
      )}
      {overlay.name === "文献库备份" && autoBackups && (
        <BackupSettings close={() => configureBackups(false)} />
      )}
      {overlay.name === "设置" && (
        <Modal title="工作台设置" close={close}>
          <div className="body stack settingsList">
            <FontSettings />
            <ApiManager />
            <LibraryPicker
              close={close}
              reset={() => modal("重置文献库")}
              canReset={session.demo || works.length > 0}
            />
          </div>
        </Modal>
      )}
      {overlay.name === "重置文献库" && (
        <Modal title="重置文献库" close={() => modal("设置")}>
          <div className="body">
            <p>
              {session.demo
                ? "将恢复示例文献库的默认数据和设置，是否继续？"
                : "将清空「" +
                  session.libraryName +
                  "」中的 " +
                  works.length +
                  " 部文献和全部文件关联。磁盘上的图书不会被删除。是否继续？"}
            </p>
          </div>
          <footer>
            <button className="btn" onClick={() => modal("设置")}>
              取消
            </button>
            <button
              className="btn destructive"
              onClick={() => {
                if (session.demo) {
                  try {
                    pc.resetExample(sample);
                  } catch (error: any) {
                    window.alert(error.message);
                    return;
                  }
                } else {
                  save({ ...data, works: [], aliases: {} }, false, true);
                  record([]);
                  pc.recent([]);
                  nav(0);
                  toast("文献库已清空");
                }
                close();
              }}
            >
              确认重置
            </button>
          </footer>
        </Modal>
      )}
      {notice && (
        <div role="status" className="toast">
          {notice}
        </div>
      )}
    </div>
  );
}

function BackupSettings({ close }: { close: () => void }) {
  const [schedule, change] = useState(() => pc.backupSchedule());
  const [error, warn] = useState("");
  return (
    <Modal title="自动备份" close={close}>
      <div className="body stack">
        <button
          className="btn"
          style={{ alignSelf: "flex-start" }}
          onClick={async () => {
            try {
              warn(await pc.directory("backup"));
            } catch (e: any) {
              warn(e.message);
            }
          }}
        >
          <FolderOpen />
          查看备份
        </button>
        <div className="rulePatterns">
          <label>
            备份周期
            <select
              aria-label="备份周期"
              value={schedule.interval}
              onChange={(e) =>
                change({ ...schedule, interval: +e.target.value })
              }
            >
              {Array.from({ length: 10 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1} 天
                </option>
              ))}
            </select>
          </label>
          <label>
            保存周期
            <select
              aria-label="保存周期"
              value={schedule.retention}
              onChange={(e) =>
                change({
                  ...schedule,
                  retention:
                    e.target.value === "month" ? "month" : +e.target.value,
                })
              }
            >
              <option value={7}>一周</option>
              <option value={14}>两周</option>
              <option value={21}>三周</option>
              <option value="month">一个月</option>
            </select>
          </label>
        </div>
      </div>
      <footer>
        {error && (
          <span role="alert" className="warn">
            {error}
          </span>
        )}
        <button className="btn" onClick={close}>
          取消
        </button>
        <button
          data-save=""
          className="btn primary"
          onClick={() => {
            try {
              pc.backupSchedule(schedule);
              close();
            } catch (e: any) {
              warn(e.message);
            }
          }}
        >
          保存
        </button>
      </footer>
    </Modal>
  );
}

function BackupPanel({
  editing,
  close,
  restore,
  apply,
  exportLocal,
  schedule,
}: {
  editing: boolean;
  close: () => void;
  restore: () => void;
  apply: (d: Data) => void;
  exportLocal: () => Promise<void>;
  schedule: () => void;
}) {
  type Reply = Awaited<ReturnType<typeof pc.cloudBackup>>;
  const providers: Record<string, string> = {
    webdav: "WebDAV",
  };
  const [provider, choose] = useState("webdav");
  const [server, address] = useState(""),
    [account, user] = useState(""),
    [password, secret] = useState("");
  const [state, display] = useState<Reply | null>(null);
  const [files, show] = useState<Reply["files"]>();
  const [error, warn] = useState(""),
    [busy, working] = useState("status");
  const [pending, ask] = useState<{ name: string; data: Data } | null>(null);
  const dav = provider === "webdav";
  const connected = !!state?.provider;
  const request = (
    op: string,
    extra: Partial<Parameters<typeof pc.cloudBackup>[0]> = {},
  ) => pc.cloudBackup({ libraryId: session.libraryId, op, ...extra });
  const failed = (e: any) =>
    warn(
      String(e?.message || e).replace(
        /^Error invoking remote method .*?: (?:\w*Error: )?/,
        "",
      ),
    );
  async function act(
    op: string,
    extra: Partial<Parameters<typeof pc.cloudBackup>[0]> = {},
  ) {
    working(op);
    warn("");
    try {
      const { files: items, data, ...next } = await request(op, extra);
      display(next);
      if (next.provider) choose(next.provider);
      if (["connect", "disconnect", "write"].includes(op)) {
        secret("");
        show(undefined);
      }
      if (op === "disconnect") {
        user("");
        address("");
      }
      if (op === "list") show(items);
      if (data && op === "read")
        ask({ name: files?.find((f) => f.id === extra.id)?.name || "", data });
    } catch (e) {
      failed(e);
    } finally {
      working("");
    }
  }
  useEffect(() => {
    if (!editing) void act("status");
  }, [editing]);
  function stop() {
    void request("cancel").catch(failed);
  }
  return (
    <Modal title="文献库备份" close={() => (busy ? stop() : close())}>
      <div className="body stack settingsList">
        <section>
          <h3>网络备份</h3>
          {!connected ? (
            <div className="cloudFields">
              {dav && (
                <label>
                  WebDAV 服务器地址
                  <input
                    aria-label="服务器地址"
                    type="url"
                    value={server}
                    disabled={!!busy}
                    onChange={(e) => address(e.target.value)}
                  />
                </label>
              )}
              {dav && (
                <div className="cloudPair">
                  <label>
                    账号
                    <input
                      aria-label="账号"
                      autoComplete="off"
                      disabled={!!busy}
                      value={account}
                      onChange={(e) => user(e.target.value)}
                    />
                  </label>
                  <label>
                    密码
                    <input
                      aria-label="密码"
                      type="password"
                      autoComplete="new-password"
                      value={password}
                      disabled={!!busy}
                      onChange={(e) => secret(e.target.value)}
                    />
                  </label>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="between cloudLine">
                <strong>{providers[state!.provider]}</strong>
                <button
                  className="link"
                  disabled={!!busy}
                  onClick={() => act("disconnect")}
                >
                  断开连接
                </button>
              </div>
              {state?.last ? (
                <small className="muted word">
                  上次备份　{new Date(state.last).toLocaleString("zh-CN")}
                </small>
              ) : null}
            </>
          )}
          <div className="row wrap">
            {!connected ? (
              <button
                className="btn primary"
                disabled={
                  !!busy ||
                  !state ||
                  (dav && (!server.trim() || !account.trim() || !password))
                }
                onClick={() =>
                  act(
                    "connect",
                    dav
                      ? { provider, server, account, password }
                      : { provider },
                  )
                }
              >
                {busy === "connect" ? "连接中…" : "连接"}
              </button>
            ) : (
              <>
                <button
                  className="btn primary"
                  disabled={!!busy}
                  onClick={() => act("write")}
                >
                  <CloudUpload />
                  {busy === "write" ? "备份中…" : "立即备份"}
                </button>
                <button
                  className="btn"
                  disabled={!!busy}
                  onClick={() => (files ? show(undefined) : act("list"))}
                >
                  <History />
                  {busy === "list"
                    ? "读取中…"
                    : files
                      ? "收起记录"
                      : "备份记录"}
                </button>
              </>
            )}
            {!!busy && busy !== "status" && (
              <button className="btn" onClick={stop}>
                取消
              </button>
            )}
          </div>
          {connected && (
            <label className="row wrap">
              <input
                type="checkbox"
                checked={!!state?.automatic}
                disabled={!!busy}
                onChange={(e) =>
                  act("automatic", { enabled: e.target.checked })
                }
              />
              自动网络备份（每 {pc.backupSchedule().interval} 天）
            </label>
          )}
          {(error || state?.error) && (
            <small role="alert" className="warn word">
              {error || state?.error}
            </small>
          )}
          {files && (
            <div className="cloudFiles">
              {!files.length && <small className="muted">暂无备份</small>}
              {files.map((f) => (
                <div className="between" key={f.id}>
                  <small className="word">{f.name}</small>
                  <button
                    className="btn"
                    disabled={!!busy}
                    onClick={() => act("read", { id: f.id })}
                  >
                    恢复
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
        <section>
          <h3>本地备份</h3>
          <div className="row wrap">
            <button
              className="btn"
              disabled={!!busy}
              onClick={() => exportLocal().catch(failed)}
            >
              <Download />
              导出备份
            </button>
            <button className="btn" disabled={!!busy} onClick={restore}>
              <Upload />
              恢复备份
            </button>
            <button className="btn" disabled={!!busy} onClick={schedule}>
              <RefreshCw />
              自动备份
            </button>
          </div>
          <small className="muted">
            JSON
            备份含文献库信息、作者信息、知识领域分类和学术订阅，不含本地书库、OCR
            文件以及 API 密钥。
          </small>
        </section>
      </div>
      {pending && (
        <Modal title="恢复备份" close={() => ask(null)}>
          <div className="body stack">
            <div className="word">{pending.name}</div>
            <p>将用备份替换「{session.libraryName}」，是否继续？</p>
          </div>
          <footer>
            <button className="btn" onClick={() => ask(null)}>
              取消
            </button>
            <button
              className="btn destructive"
              onClick={() => {
                apply(pending.data);
                ask(null);
              }}
            >
              确认
            </button>
          </footer>
        </Modal>
      )}
    </Modal>
  );
}
