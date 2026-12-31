import { ocrMaxBytes, ocrSizeMessage } from "./ocr";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import {
  FolderOpen,
  X,
  Check,
  RotateCcw,
  BookmarkCheck,
  Search,
  Settings,
  Trash2,
  SquarePen,
  HardDrive,
  ScanText,
  Eye,
  EyeOff,
  History,
  FolderSearch,
  FileText,
  FilePenLine,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
} from "lucide-react";
import {
  type Data,
  type Work,
  type Edition,
  filesFor,
  ordinal,
  norm,
  fileName,
  summary,
  defaultExtensions,
  type NamingGroup,
  validNaming,
  languageOptions,
  namingTemplate,
  lang,
  unknown,
} from "./model";
import { Modal, Empty } from "./ui";
type Item = {
  id: string;
  name: string;
  path: string;
  size: number;
  match: string | null;
};
type Active = Item & { match: string };
type LibraryProps = {
  data: Data;
  save: (d: Data) => void;
  open: (w: Work) => void;
  add: (e: Partial<Edition>) => void;
  selectedId?: string;
};
const clean = (e: any) =>
  String(e.message || e).replace(
    /^Error invoking remote method .*?: Error: /,
    "",
  );
export function LocalFiles({
  data,
  save,
  open,
  add,
  selectedId,
}: LibraryProps) {
  const [minimum, setMinimum] = useState(() => window.desktop.matchMinimum()),
    [preferences, configure] = useState(false);
  const [skipped, why] = useState<Record<string, string[]>>({});
  const [history, browse] = useState<{
    file?: Active;
    warning?: string;
  } | null>(null);
  const [files, list] = useState<Active[]>([]),
    [root, setRoot] = useState(""),
    [busy, wait] = useState(false),
    [message, note] = useState(""),
    [problem, problemSet] = useState(""),
    [q, search] = useState(""),
    [unmatched, toggle] = useState(false),
    [page, show] = useState(0),
    [focused, focus] = useState(selectedId || ""),
    [selected, select] = useState<Active[]>([]),
    [ocr, choose] = useState<Active | null>(null),
    [working, lock] = useState(false);
  const [options, saveOptions] = useState(() => window.desktop.fileOptions()),
    [scanSettings, editScan] = useState(false),
    [renaming, begin] = useState(false),
    [matching, pick] = useState<Active | null>(null),
    [term, query] = useState("");
  async function smart() {
    wait(true);
    problemSet("");
    try {
      const { suggestions: changes, skipped: miss } =
        await window.desktop.smart();
      why(miss);
      const updated = new Map(changes.map((c) => [c.id, c.match]));
      list((before) =>
        before.map((f) => ({ ...f, match: updated.get(f.id) || f.match })),
      );
      note(
        "新增匹配 " +
          changes.length +
          " 个，待匹配 " +
          Object.keys(miss).length +
          " 个。",
      );
      show(0);
    } catch (e) {
      problemSet(clean(e));
    } finally {
      wait(false);
    }
  }
  const editions = filesFor(data.works),
    index = new Map(editions.map((e) => [e.id, e]));
  const matched = matching && index.get(matching.match);
  const account = data.works.find((w) => w.id === focused);
  const scan = async (action: string) => {
    wait(true);
    problemSet("");
    try {
      const directory = await window.desktop.books(action);
      if (!directory) return;
      setRoot(directory.root);
      saveOptions(window.desktop.fileOptions());
      why({});
      list(
        directory.files.map((f: Item) => ({
          ...f,
          match:
            f.match !== null && (!f.match || index.has(f.match)) ? f.match : "",
        })),
      );
      note(
        [
          directory.missing
            ? "未找到子文件夹「" + directory.missing + "」。"
            : "",
          directory.skipped
            ? "未能读取 " + directory.skipped + " 个项目。"
            : "",
        ].join(""),
      );
      show(0);
    } catch (e) {
      problemSet(clean(e));
    } finally {
      wait(false);
    }
  };
  useEffect(() => {
    void scan("refresh");
  }, []);
  const rows = files.filter(
    (f) =>
      (!unmatched || !f.match) &&
      (!account || filesFor([account]).some((e) => e.id === f.match)) &&
      norm(f.path).includes(norm(q)),
  );
  const target = (f: Active) =>
    f.match && index.has(f.match)
      ? fileName(
          index.get(f.match)!,
          f.name.slice(f.name.lastIndexOf(".")),
          options.naming,
        )
      : "";
  const available = rows.filter((f) => target(f) && target(f) !== f.name);
  async function assign(f: Active, edition: string) {
    try {
      await window.desktop.match({ id: f.id, edition });
      pick(null);
      note("");
      why((prev) => {
        const next = { ...prev };
        delete next[f.id];
        return next;
      });
      list((old) => old.map((x) => (x === f ? { ...x, match: edition } : x)));
    } catch (e) {
      problemSet(clean(e));
    }
  }
  async function apply() {
    lock(true);
    try {
      const r = await window.desktop.rename(
        selected.map((f) => ({
          id: f.id,
          edition: f.match,
          target: target(f),
        })),
      );
      await scan("refresh");
      note(
        "已重命名 " +
          r.ok +
          " 个文件。" +
          (r.errors.length
            ? "有 " +
              r.errors.length +
              " 个未完成。" +
              r.errors.slice(0, 6).join(" / ")
            : ""),
      );
    } catch (e) {
      problemSet(clean(e));
    } finally {
      select([]);
      begin(false);
      lock(false);
    }
  }
  const view = (id: string, reveal = false) =>
    window.desktop.open({ id, reveal }).catch((e) => problemSet(clean(e)));
  const limit = 30,
    last = Math.max(0, Math.ceil(rows.length / limit) - 1),
    n = Math.min(page, last);
  return (
    <div className="stack">
      <section className="card pad stack">
        <div className="between wrap">
          <h3 className="row">
            <HardDrive size={20} /> {root ? "已关联本地书库" : "关联本地书库"}
          </h3>
          <div className="row wrap">
            {root && (
              <button
                className="btn"
                onClick={() => scan("refresh")}
                disabled={busy}
              >
                <RefreshCw size={16} />
                重新扫描
              </button>
            )}
            <button
              className="btn primary"
              onClick={() => scan("choose")}
              disabled={busy}
            >
              <FolderOpen />
              {root ? "更换目录" : "选择文件夹"}
            </button>
            <button
              className="icon"
              title="扫描设置"
              aria-label="扫描设置"
              disabled={busy}
              onClick={() => editScan(true)}
            >
              <Settings />
            </button>
          </div>
        </div>
        {root && (
          <div className="between">
            <p className="word">{root}</p>
            <button className="link" onClick={() => scan("disconnect")}>
              断开
            </button>
          </div>
        )}
        {account && (
          <div className="hint between">
            {summary(account.editions[0])}
            <button className="link" onClick={() => focus("")}>
              显示全部文件
            </button>
          </div>
        )}
        {message && <div className="hint">{message}</div>}
        {problem && <div className="hint error">{problem}</div>}
      </section>
      <section className="card pad stack">
        <div className="between">
          <h3>
            已匹配 {files.filter((f) => f.match).length} / {files.length} 个文件
          </h3>
          <div className="row fileActions">
            <button
              className="btn"
              disabled={busy || !available.length}
              onClick={() => {
                select([]);
                begin(true);
              }}
            >
              <FilePenLine />
              规范命名
            </button>
            <button className="btn" onClick={() => browse({})}>
              <History />
              识别结果
            </button>
            <button
              className="btn"
              disabled={
                busy || !editions.length || !files.some((f) => !f.match)
              }
              onClick={smart}
            >
              <Search />
              一键匹配
            </button>
            <button
              className="icon"
              disabled={busy}
              title="偏好设置"
              aria-label="偏好设置"
              onClick={() => configure(true)}
            >
              <Settings />
            </button>
          </div>
        </div>
        {busy ? (
          <p>正在读取文件目录…</p>
        ) : !files.length ? (
          <Empty
            title={root ? "此文件夹中没有可管理的图书" : "尚未关联本地书库"}
          ></Empty>
        ) : (
          <>
            <div className="row">
              <input
                placeholder="搜索文件名或路径"
                value={q}
                onChange={(e) => {
                  search(e.target.value);
                  show(0);
                }}
              />
              <label
                className="row"
                style={{ flexShrink: 0, whiteSpace: "nowrap" }}
              >
                <input
                  type="checkbox"
                  checked={unmatched}
                  onChange={(e) => {
                    toggle(e.target.checked);
                    show(0);
                  }}
                />
                仅显示未匹配文件
              </label>
            </div>
            {rows.length === 0 && <p>未找到对应文件</p>}
            {rows.slice(n * limit, n * limit + limit).map((f) => (
              <div className="toolrow" key={f.path}>
                <div style={{ flex: "1 1 295px" }}>
                  <button className="link word" onClick={() => view(f.id)}>
                    <FileText />
                    {f.path}
                  </button>
                  <p className="muted">
                    {summary(index.get(f.match)) ||
                      (skipped[f.id]?.length
                        ? "有 " +
                          skipped[f.id].length +
                          " 个并列候选，请检索匹配"
                        : skipped[f.id]
                          ? "标题及作者均未连续命中 " + minimum + " 个字符"
                          : "未匹配")}
                  </p>
                  <div className="row wrap">
                    <button className="link" onClick={() => view(f.id, true)}>
                      文件位置
                    </button>
                    {f.match ? (
                      <button
                        className="link"
                        onClick={() =>
                          open(
                            data.works.find((w) =>
                              filesFor([w]).some((e) => e.id === f.match),
                            )!,
                          )
                        }
                      >
                        文献详情
                      </button>
                    ) : (
                      <button
                        className="link"
                        onClick={() =>
                          add({ title: f.name.replace(/\.[^.]+$/, "") })
                        }
                      >
                        新建文献
                      </button>
                    )}
                    {/\.pdf$/i.test(f.name) && (
                      <>
                        <button className="link" onClick={() => choose(f)}>
                          <ScanText />
                          MinerU OCR
                        </button>
                      </>
                    )}
                    {f.match && (
                      <button
                        className="link"
                        disabled={busy}
                        onClick={() => assign(f, "")}
                      >
                        取消匹配
                      </button>
                    )}
                  </div>
                </div>
                <button
                  className="btn smallBtn"
                  onClick={() => {
                    pick(f);
                    query("");
                  }}
                >
                  <Search />
                  检索匹配
                </button>
              </div>
            ))}
            {last > 0 && (
              <div className="row">
                <button
                  className="icon"
                  disabled={!n}
                  onClick={() => show(n - 1)}
                >
                  <ChevronLeft />
                </button>
                {n + 1} / {last + 1}
                <button
                  className="icon"
                  disabled={n === last}
                  onClick={() => show(n + 1)}
                >
                  <ChevronRight />
                </button>
              </div>
            )}
          </>
        )}
      </section>
      {renaming && (
        <Modal
          title="重命名文献"
          close={() => {
            if (!working) begin(false);
          }}
        >
          <div className="body stack">
            <label className="row">
              <input
                type="checkbox"
                checked={available.length === selected.length}
                disabled={working}
                onChange={(e) => select(e.target.checked ? available : [])}
              />
              全选
            </label>
            {available.map((f) => (
              <label key={f.id} className="row importLine">
                <input
                  type="checkbox"
                  disabled={working}
                  checked={selected.includes(f)}
                  onChange={(e) =>
                    select(
                      e.target.checked
                        ? [...selected, f]
                        : selected.filter((x) => x !== f),
                    )
                  }
                />
                <div className="word">
                  <p className="renameLine">
                    <span>{f.path}</span>
                    <span className="token">旧</span>
                  </p>
                  <p className="renameLine success">
                    <span>{target(f)}</span>
                    <span className="token">新</span>
                  </p>
                </div>
              </label>
            ))}
          </div>
          <footer>
            <button
              className="btn"
              disabled={working}
              onClick={() => begin(false)}
            >
              取消
            </button>
            <button
              className="btn primary"
              disabled={working || !selected.length}
              onClick={apply}
            >
              {working ? "处理中…" : "确认"}
            </button>
          </footer>
        </Modal>
      )}
      {scanSettings && (
        <ScanSettings
          initial={options}
          root={root}
          close={() => editScan(false)}
          saved={(v) => {
            saveOptions(v);
            editScan(false);
            void scan("refresh");
          }}
        />
      )}
      {preferences && (
        <FileSettings
          languages={data.terms.languages}
          minimum={minimum}
          options={options}
          close={() => configure(false)}
          saved={(n, opts, languages) => {
            if (languages.some((k) => !data.terms.languages.includes(k)))
              save({ ...data, terms: { ...data.terms, languages } });
            saveOptions(opts);
            if (n !== minimum) {
              setMinimum(n);
              why({});
              note("");
            }
            configure(false);
          }}
        />
      )}
      {matching && (
        <Modal title="检索匹配" close={() => pick(null)}>
          <div className="body stack">
            <p className="word">
              {matched ? "已匹配：" + summary(matched) : "未匹配"}
            </p>
            <div className="inlineSearch">
              <Search />
              <input
                autoFocus
                type="search"
                placeholder="检索标题、作者、年份、分册"
                value={term}
                onChange={(e) => query(e.target.value)}
              />
            </div>
            <div className="matchScroll">
              {[...editions]
                .sort(
                  (a, b) =>
                    Number(skipped[matching.id]?.includes(b.id) || false) -
                    Number(skipped[matching.id]?.includes(a.id) || false),
                )
                .filter((e) =>
                  term
                    .split(/\s+/)
                    .every((t) =>
                      norm(
                        [
                          e.title,
                          e.author,
                          e.series,
                          ...e.people.flatMap((p) => data.aliases[p.id] || []),
                          e.year,
                          e.publisher,
                          ordinal(e.edition, e.language),
                          e.edition,
                        ].join(" "),
                      ).includes(norm(t)),
                    ),
                )
                .map((e) => (
                  <button
                    key={e.id}
                    className={
                      "dirItem " + (matching.match === e.id ? "picked" : "")
                    }
                    aria-pressed={matching.match === e.id}
                    onClick={() => assign(matching, e.id)}
                  >
                    <div>
                      <b>{e.title}</b>
                      <small>{summary(e, false)}</small>
                    </div>
                  </button>
                ))}
              <p className="noHits">没有符合条件的书目。</p>
            </div>
          </div>
          <footer>
            <button className="btn" onClick={() => pick(null)}>
              关闭
            </button>
          </footer>
        </Modal>
      )}
      {ocr && (
        <OCR
          file={ocr}
          close={() => choose(null)}
          history={(warning) => {
            browse({ file: ocr, warning });
            choose(null);
          }}
        />
      )}
      {history && (
        <ResultHistory
          file={history.file}
          warning={history.warning}
          close={() => browse(null)}
        />
      )}
    </div>
  );
}
type Key = { id: string; name: string; expiry: string };
const validDate = (expiry: string) => !expiry || expiry >= today();
const today = () => {
  const d = new Date();
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
function NamingEditor({
  groups,
  languages,
  update,
  add,
}: {
  groups: NamingGroup[];
  languages: string[];
  update: (g: NamingGroup[]) => void;
  add: (v: string) => void;
}) {
  const [opened, open] = useState(-1);
  const [creating, create] = useState(false);
  const [text, write] = useState("");
  const options = languageOptions(languages);
  function expand(index: number) {
    open(index);
    create(false);
    write("");
  }
  function toggle(i: number, v: string) {
    const selected = groups[i].languages.includes(v);
    update(
      groups.map((row, j) => ({
        languages:
          j === i && !selected
            ? languageOptions([...options, v]).filter(
                (k) => k === v || row.languages.includes(k),
              )
            : row.languages.filter((k) => k !== v),
        format:
          j === i && !row.languages.length && !row.format
            ? namingTemplate(v)
            : row.format,
      })),
    );
  }
  return (
    <div className="namingEditor stack">
      <div className="namingLine">
        <span>语言</span>
        <span>命名格式</span>
      </div>
      {groups.map((g, i) => {
        const title = g.languages.join("、") || "选择语言";
        const v = lang(text);
        function insert() {
          if (v === unknown || v === "__create__") return;
          add(v);
          if (!g.languages.includes(v)) toggle(i, v);
          write("");
          create(false);
        }
        return (
          <div key={i}>
            <div className="namingLine">
              <button
                type="button"
                className="folderToggle row"
                aria-expanded={opened === i}
                title={title}
                onClick={() => expand(opened === i ? -1 : i)}
              >
                <span>{title}</span>
                <ChevronDown />
              </button>
              <input
                aria-label="命名格式"
                maxLength={200}
                disabled={!g.languages.length}
                value={g.format}
                onChange={(e) =>
                  update(
                    groups.map((x, j) =>
                      j === i ? { ...x, format: e.target.value } : x,
                    ),
                  )
                }
              />
              <button
                type="button"
                className="icon"
                title="删除规则"
                aria-label="删除规则"
                onClick={() => {
                  expand(-1);
                  update(groups.filter((_, j) => j !== i));
                }}
              >
                <X />
              </button>
            </div>
            {opened === i && (
              <div className="namingChoices">
                {options.map((k) => (
                  <label className="row" key={k}>
                    <input
                      type="checkbox"
                      checked={g.languages.includes(k)}
                      onChange={() => toggle(i, k)}
                    />
                    {k}
                  </label>
                ))}
                {creating ? (
                  <div className="newChoice">
                    <input
                      aria-label="新增语言"
                      autoFocus
                      value={text}
                      maxLength={48}
                      placeholder="新增语言"
                      onChange={(e) => write(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          insert();
                        }
                      }}
                    />
                    <button
                      title="保存语言"
                      disabled={v === unknown}
                      onClick={insert}
                    >
                      <Check />
                    </button>
                    <button title="取消新增" onClick={() => create(false)}>
                      <X />
                    </button>
                  </div>
                ) : (
                  <button className="link" onClick={() => create(true)}>
                    ＋ 新增语言
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
      <button
        type="button"
        className="link fit"
        onClick={() => {
          expand(-1);
          update([...groups, { languages: [], format: "" }]);
        }}
      >
        ＋ 新增规则
      </button>
    </div>
  );
}

export function FileSettings(
  props: { close: () => void } & (
    | { keysOnly: true }
    | {
        keysOnly?: false;
        languages: string[];
        minimum: number;
        options: ScanOptions;
        saved: (value: number, next: ScanOptions, languages: string[]) => void;
      }
  ),
) {
  const { close, keysOnly } = props;
  const minimum = keysOnly ? 1 : props.minimum;
  const initialNaming = keysOnly ? [] : props.options.naming;
  const [setting, settings] = useState(keysOnly ? 1 : 0),
    [draft, draftMinimum] = useState(String(minimum)),
    [namingRows, changeNaming] = useState(initialNaming),
    [namingDefaults, setDefaults] = useState(
      keysOnly ? [] : props.options.namingDefaults,
    ),
    [revision, resetEditor] = useState(0),
    [languages, updateLanguages] = useState(keysOnly ? [] : props.languages),
    [removed, remove] = useState<string[]>([]);
  const [keys, list] = useState<Key[]>([]),
    [name, write] = useState(""),
    [expiry, set] = useState(""),
    [token, secret] = useState(""),
    [revealed, reveal] = useState(false),
    [id, target] = useState(""),
    [msg, note] = useState(""),
    [busy, wait] = useState(false);
  const [tool, setTool] = useState(""),
    [paths, setPaths] = useState<{ file: string; auto: string }>();
  useEffect(() => {
    if (keysOnly) return;
    let live = true;
    window.desktop
      .mineru({ op: "get" })
      .then((p) => {
        if (live) {
          setPaths(p);
          setTool(p.file);
        }
      })
      .catch((e) => {
        if (live) note(clean(e));
      });
    return () => {
      live = false;
    };
  }, [keysOnly]);
  const toolChanged = !!paths && paths.file !== tool;
  async function chooseTool() {
    wait(true);
    try {
      const file = await window.desktop.mineru({ op: "pick" });
      if (file) {
        setTool(file);
        note("");
      }
    } catch (e) {
      note(clean(e));
    } finally {
      wait(false);
    }
  }
  const reset = () => {
    write("");
    set("");
    secret("");
    reveal(false);
    target("");
  };
  useEffect(() => {
    let live = true;
    window.desktop
      .recognition({ op: "list" })
      .then((xs) => {
        if (live) list(xs);
      })
      .catch((e) => {
        if (live) note(clean(e));
      });
    return () => {
      live = false;
    };
  }, []);
  const editing = !!(id || name.trim() || token.trim() || expiry);
  const validKey = !!token.trim() && validDate(expiry);
  // Unassigned rows are drafts, never saved as rules or defaults.
  const naming = namingRows.filter((g) => g.languages.length);
  const changed =
    draft !== String(minimum) ||
    namingRows !== initialNaming ||
    toolChanged ||
    removed.length > 0 ||
    editing;
  const badTab =
    !Number.isSafeInteger(+draft) || +draft < 1
      ? 0
      : editing && !validKey
        ? 1
        : naming.some((g) => !g.format.trim())
          ? 2
          : -1;
  const invalid = busy || badTab === setting || (setting === 1 && !changed);
  async function editKey(k: Key) {
    wait(true);
    note("");
    target(k.id);
    write(k.name);
    set(k.expiry);
    secret("");
    reveal(false);
    try {
      secret(await window.desktop.recognition({ op: "edit", id: k.id }));
      reveal(true);
    } catch (e) {
      note(clean(e));
    } finally {
      wait(false);
    }
  }
  async function commit() {
    if (invalid) return;
    if (badTab !== -1) {
      settings(badTab);
      note("");
      return;
    }
    wait(true);
    note("");
    try {
      if (!validNaming(naming)) {
        settings(2);
        throw Error("命名格式需包含书目字段");
      }
      if (
        toolChanged &&
        !(await window.desktop.mineru({ op: "save", file: tool }))
      )
        throw Error("设置保存失败");
      if (editing || removed.length)
        await window.desktop.recognition({
          op: "apply",
          removed,
          id,
          name,
          expiry,
          token,
          editing,
        });
      if (props.keysOnly) return close();
      const next = window.desktop.fileOptions({
        ...props.options,
        naming,
        namingDefaults,
      });
      props.saved(window.desktop.matchMinimum(+draft), next, languages);
    } catch (e) {
      note(clean(e));
      wait(false);
    }
  }
  return (
    <Modal
      title={keysOnly ? "MinerU API" : "偏好设置"}
      close={() => !busy && close()}
    >
      <div className="body stack">
        {!keysOnly && (
          <div className="tabs">
            {["匹配设置", "OCR 设置", "重命名设置"].map((k, i) => (
              <button
                key={k}
                disabled={busy}
                className={setting === i ? "on" : ""}
                onClick={() => {
                  settings(i);
                  reveal(false);
                  note("");
                }}
              >
                {k}
              </button>
            ))}
          </div>
        )}
        {setting === 0 && (
          <label>
            最少连续命中字符数
            <input
              aria-label="最少连续命中字符数"
              autoFocus
              type="number"
              min={1}
              step={1}
              value={draft}
              onChange={(e) => draftMinimum(e.target.value)}
            />
          </label>
        )}
        {setting === 2 && (
          <>
            <NamingEditor
              key={revision}
              groups={namingRows}
              languages={languages}
              update={changeNaming}
              add={(v) => updateLanguages(languageOptions([...languages, v]))}
            />
            <div className="between">
              <button
                className="link"
                onClick={() => {
                  changeNaming(namingDefaults);
                  resetEditor(revision + 1);
                  note("");
                }}
              >
                <RotateCcw /> 重置为默认
              </button>
              <button
                className="link"
                disabled={
                  !validNaming(naming) ||
                  JSON.stringify(naming) === JSON.stringify(namingDefaults)
                }
                onClick={() => {
                  setDefaults(naming);
                  note("");
                }}
              >
                <BookmarkCheck /> 设置为默认
              </button>
            </div>
          </>
        )}
        {setting === 1 && (
          <>
            {!keysOnly && (
              <>
                <h3>本地解析</h3>
                <div className="row">
                  <input
                    type="text"
                    readOnly
                    aria-label="mineru-kit"
                    value={tool}
                    placeholder={paths?.auto || "mineru-kit"}
                    disabled={busy || !paths}
                    onClick={chooseTool}
                  />
                  {tool && (
                    <button
                      className="icon"
                      aria-label="清除"
                      disabled={busy}
                      onClick={() => setTool("")}
                    >
                      <X />
                    </button>
                  )}
                  <button
                    className="btn"
                    aria-label="选择 mineru-kit"
                    disabled={busy || !paths}
                    onClick={chooseTool}
                  >
                    <FolderOpen />
                  </button>
                </div>
                <h3>在线解析（MinerU API）</h3>
              </>
            )}
            {keys
              .filter((k) => !removed.includes(k.id))
              .map((k) => (
                <div className="row" key={k.id}>
                  <b>{k.name}</b>
                  {k.expiry && (
                    <small>
                      {k.expiry}
                      {k.expiry < today() ? " 已到期" : " 到期"}
                    </small>
                  )}
                  <div className="spacer" />
                  <button
                    title="编辑密钥"
                    className="icon"
                    disabled={busy}
                    onClick={() => editKey(k)}
                  >
                    <SquarePen />
                  </button>
                  <button
                    className="icon danger"
                    title="移除密钥"
                    disabled={busy}
                    onClick={() => {
                      if (confirm("确认移除密钥「" + k.name + "」？")) {
                        remove((xs) => [...xs, k.id]);
                        if (id === k.id) reset();
                        note("");
                      }
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
            <div className="twocol">
              <label>
                密钥名称
                <input
                  aria-label="密钥名称"
                  disabled={busy}
                  value={name}
                  onChange={(e) => write(e.target.value)}
                />
              </label>
              <label>
                到期日期
                <input
                  type="date"
                  lang="zh-CN"
                  aria-label="到期日期"
                  disabled={busy}
                  className={expiry ? "" : "emptyDate"}
                  min={today()}
                  value={expiry}
                  onChange={(e) => set(e.target.value)}
                />
              </label>
            </div>
            <div>
              <label htmlFor="minerToken">
                <span>
                  API 密钥<sup className="required">*</sup>
                </span>
              </label>
              <div className="relative keyField">
                <input
                  id="minerToken"
                  type={revealed ? "text" : "password"}
                  aria-label="API 密钥"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={busy}
                  value={token}
                  onChange={(e) => secret(e.target.value)}
                />
                {token && (
                  <button
                    className="icon"
                    disabled={busy}
                    title={revealed ? "隐藏密钥" : "显示密钥"}
                    onClick={() => reveal(!revealed)}
                  >
                    {revealed ? <EyeOff /> : <Eye />}
                  </button>
                )}
              </div>
            </div>
            {id && (
              <button className="link fit" disabled={busy} onClick={reset}>
                新增密钥
              </button>
            )}
          </>
        )}
        {msg && (
          <p className="hint" role="alert">
            {msg}
          </p>
        )}
      </div>
      <footer>
        <div className="spacer" />
        <button disabled={busy} className="btn" onClick={close}>
          取消
        </button>
        <button
          data-save=""
          className="btn primary"
          disabled={invalid}
          onClick={commit}
        >
          保存
        </button>
      </footer>
    </Modal>
  );
}
function localError(issue?: string) {
  return ["missing", "version", "models"].includes(issue || "")
    ? "本地解析失败，请检查 MinerU 配置。"
    : states.failed;
}
function OCR({
  file,
  close,
  history,
}: {
  file: Active;
  close: () => void;
  history: (warning?: string) => void;
}) {
  const [defaultLocal, setDefaultLocal] = useState(
      () => window.desktop.ocrDefault() === "local",
    ),
    [local, setLocal] = useState(defaultLocal),
    [keys, show] = useState<Key[]>([]),
    [keyId, select] = useState(""),
    [token, set] = useState(""),
    [busy, wait] = useState(false),
    [msg, note] = useState(""),
    [localRange, setLocalRange] = useState({ start: "1", end: "" }),
    [onlineRange, setOnlineRange] = useState({ start: "1", end: "200" });
  const range = local ? localRange : onlineRange;
  const changeRange = local ? setLocalRange : setOnlineRange;
  const { start, end } = range;
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (local || loaded) return;
    let live = true;
    window.desktop
      .recognition({ op: "list" })
      .then((xs) => {
        if (!live) return;
        show(xs);
        select(xs.find((x) => validDate(x.expiry))?.id || "");
        setLoaded(true);
      })
      .catch((e) => {
        if (live) note(clean(e));
      });
    return () => {
      live = false;
    };
  }, [local, loaded]);
  const tooLarge = file.size > ocrMaxBytes;
  const count = Number(end) - Number(start) + 1;
  const valid =
    Number.isSafeInteger(+start) &&
    +start > 0 &&
    ((local && end === "") ||
      (Number.isSafeInteger(+end) && count >= 1 && (local || count <= 200)));
  const [badEnd, setBadEnd] = useState(false);
  const disabled =
    busy ||
    badEnd ||
    !valid ||
    (!local && (tooLarge || (!keyId && !token.trim())));
  // A completed task must not open a dialog over the user's next activity.
  const attached = useRef(true);
  useLayoutEffect(() => {
    attached.current = true;
    return () => {
      attached.current = false;
    };
  }, []);
  async function run() {
    if (disabled) return;
    wait(true);
    note("");
    try {
      const j = await window.desktop.service({
        action: "ocr",
        params: {
          id: file.id,
          start: +start,
          end: end === "" ? null : +end,
          ...(local
            ? { mode: "local" }
            : { mode: "cloud", keyId, token: keyId ? "" : token.trim() }),
        },
      });
      if (!attached.current) return;
      if (j.job) history(j.warning);
      else
        note(
          local
            ? localError(j.issue)
            : j.error || "未收到 Request ID，请检查服务状态。",
        );
    } catch (e) {
      note(local ? states.failed : clean(e));
    } finally {
      wait(false);
    }
  }
  return (
    <Modal title="MinerU OCR" close={close}>
      <div className="body stack">
        <p>{file.name}</p>
        <div className="ocrMode">
          <div className="between">
            <label htmlFor="ocrMode">选择解析方式</label>
            <button
              type="button"
              className="ocrDefault"
              disabled={busy || defaultLocal === local}
              aria-pressed={defaultLocal === local}
              onClick={() => {
                try {
                  setDefaultLocal(
                    window.desktop.ocrDefault(local ? "local" : "cloud") ===
                      "local",
                  );
                } catch (e) {
                  note(clean(e));
                }
              }}
            >
              设为默认
            </button>
          </div>
          <select
            id="ocrMode"
            value={local ? "local" : "cloud"}
            disabled={busy}
            onChange={(e) => {
              setLocal(e.target.value === "local");
              setBadEnd(false);
              note("");
            }}
          >
            <option value="cloud">在线解析</option>
            <option value="local">本地解析</option>
          </select>
        </div>
        {!local && keys.length > 0 && (
          <label>
            选择密钥
            <select
              value={keyId}
              disabled={busy}
              onChange={(e) => select(e.target.value)}
            >
              {keys.map((x) => (
                <option key={x.id} value={x.id} disabled={!validDate(x.expiry)}>
                  {x.name}
                </option>
              ))}
              <option value="">请填写密钥</option>
            </select>
          </label>
        )}
        {!local && !keyId && (
          <label>
            API 密钥
            <input
              type="password"
              autoComplete="off"
              value={token}
              disabled={busy}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        )}
        <div className="twocol">
          <label>
            起始页
            <input
              type="number"
              min={1}
              disabled={busy}
              value={start}
              onChange={(e) => changeRange({ ...range, start: e.target.value })}
            />
          </label>
          <label>
            结束页
            <input
              type="number"
              min={+start || 1}
              max={local ? undefined : +start + 199}
              disabled={busy}
              value={end}
              onChange={(e) => {
                setBadEnd(e.target.validity.badInput);
                changeRange({ ...range, end: e.target.value });
              }}
            />
          </label>
        </div>
        {!local && (
          <small className={valid ? "muted" : "warn"}>
            {valid ? (
              <>
                本次识别 {count} 页，
                <span
                  className={
                    tooLarge || msg === ocrSizeMessage ? "warn" : undefined
                  }
                >
                  {ocrSizeMessage}
                </span>
              </>
            ) : (
              "起始页须大于零，结束页不得早于起始页，总计不超过 200 页。"
            )}
          </small>
        )}
        {msg && msg !== ocrSizeMessage && <div className="hint">{msg}</div>}
      </div>
      <footer>
        <button className="link" onClick={() => history()}>
          <History />
          识别结果
        </button>
        <div className="spacer" />
        <button className="btn" onClick={close}>
          关闭
        </button>
        <button className="btn primary" disabled={disabled} onClick={run}>
          {busy ? (local ? states.running + "…" : "请求中…") : "解析"}
        </button>
      </footer>
    </Modal>
  );
}
type Job = {
  fileCount?: number;
  id: string;
  name: string;
  local?: boolean;
  batch?: string;
  issue?: string;
  state: string;
  start: number;
  end: number | null;
  created: number;
  location: string;
  exists: boolean;
  message: string;
  keyId: string;
  busy: boolean;
};
const states: Record<string, string> = {
  done: "已保存",
  running: "识别中",
  pending: "排队中",
  "waiting-file": "等待处理",
  converting: "转换中",
  saving: "正在保存",
  retry: "待重试",
  failed: "识别失败",
};
function ResultHistory({
  file,
  warning,
  close,
}: {
  file?: Active;
  warning?: string;
  close: () => void;
}) {
  const [rows, list] = useState<Job[]>([]),
    [keys, setKeys] = useState<Key[]>([]),
    [message, note] = useState(warning || ""),
    [pending, wait] = useState(""),
    [selected, choose] = useState(""),
    [token, auth] = useState(""),
    [query, search] = useState("");
  const api = window.desktop.results;
  async function reload() {
    try {
      list(await api({ op: "list", fileId: file?.id }));
    } catch (e) {
      note(clean(e));
    }
  }
  useEffect(() => {
    void reload();
    window.desktop
      .recognition({ op: "list" })
      .then(setKeys)
      .catch((e) => note(clean(e)));
    const id = setInterval(reload, 3500);
    return () => clearInterval(id);
  }, []);
  async function action(op: string, row?: Job) {
    if (
      op === "delete" &&
      !confirm(
        row?.exists || row?.fileCount
          ? "删除本次识别的 Markdown、附件和任务记录？原 PDF 会保留。"
          : !row?.batch
            ? "删除本地任务记录？"
            : "删除本地任务记录？此操作不会取消已提交的云端任务。",
      )
    )
      return;
    wait(row?.id || "-");
    note("");
    try {
      const refresh = ["refresh", "attachments"].includes(op);
      await api({
        op,
        id: row?.id,
        keyId: refresh ? selected : "",
        token: refresh && !selected ? token : "",
      });
      if (op === "delete") {
        note("已删除本地记录。");
      }
      if (op === "refresh" || op === "attachments") auth("");
      if (op === "attachments") {
        note("已补取完整结果，原 Markdown 文件保留。");
      }
      await reload();
    } catch (e) {
      note(clean(e));
    } finally {
      wait("");
    }
  }
  const visible = rows.filter((r) =>
    norm(r.name + " " + (r.batch || "")).includes(norm(query)),
  );
  return (
    <Modal wide title="识别结果" close={close}>
      <div className="body stack historyBody">
        <div className="between">
          <b className="word">
            {file?.name || "全部文件"}・{rows.length} 次
          </b>
          <button className="btn smallBtn" onClick={() => action("folder")}>
            <FolderOpen />
            查看所有结果
          </button>
        </div>
        {!file && rows.length > 0 && (
          <div className="search resultSearch">
            <Search aria-hidden="true" />
            <input
              type="search"
              aria-label="检索文件名或 Request ID"
              placeholder="检索文件名或 Request ID"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </div>
        )}
        {!rows.length && <Empty title="暂无识别记录"></Empty>}
        {message && (
          <div role="status" className="hint">
            {message}
          </div>
        )}
        {rows.some(
          (r) =>
            r.batch &&
            (r.state === "retry" ||
              (r.state === "done" && (!r.exists || !r.fileCount))),
        ) && (
          <div className="stack retryAuth">
            <div className="row">
              <select
                aria-label="查询密钥"
                value={selected}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">原密钥或手动填写</option>
                {keys
                  .filter((k) => validDate(k.expiry))
                  .map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name}
                    </option>
                  ))}
              </select>
              {!selected && (
                <input
                  type="password"
                  autoComplete="off"
                  placeholder="留空沿用原密钥"
                  value={token}
                  onChange={(e) => auth(e.target.value)}
                />
              )}
            </div>
          </div>
        )}
        {visible.map((r) => (
          <div key={r.id} className="resultRow">
            <div className="between">
              <b className="word">
                {file
                  ? r.start
                    ? r.end === r.start
                      ? "第 " + r.start + " 页"
                      : r.local && r.end === null && r.start === 1
                        ? "整本"
                        : "第 " +
                          r.start +
                          " – " +
                          (r.end === null ? "末页" : r.end + " 页")
                    : "旧任务"
                  : r.name}
              </b>
              <span className="token">
                {r.exists
                  ? "已保存"
                  : r.state === "done"
                    ? "本地文件缺失"
                    : states[r.state] || "进行中"}
              </span>
            </div>
            <small>{new Date(r.created).toLocaleString("zh-CN")}</small>
            {!r.local && r.batch && (
              <small className="word">Request ID: {r.batch}</small>
            )}
            {r.exists ? (
              <p className="word">{r.location}</p>
            ) : !r.batch ? (
              r.state === "failed" && (r.local || r.message) ? (
                <p>{r.local ? localError(r.issue) : r.message}</p>
              ) : null
            ) : (
              <p>{r.message}</p>
            )}
            <div className="row wrap">
              {r.exists ? (
                <>
                  <button
                    className="btn smallBtn"
                    onClick={() => action("open", r)}
                  >
                    <FileText />
                    查看文件
                  </button>
                  <button
                    className="btn smallBtn"
                    onClick={() => action("reveal", r)}
                  >
                    <FolderSearch />
                    打开路径
                  </button>
                  {r.batch && !r.fileCount && (
                    <button
                      className="btn smallBtn"
                      disabled={!!pending || r.busy}
                      onClick={() => action("attachments", r)}
                    >
                      <RefreshCw />
                      {pending === r.id || r.busy ? "查询中…" : "补取附件"}
                    </button>
                  )}
                </>
              ) : !r.batch ? null : (
                <button
                  className="btn smallBtn"
                  onClick={() => action("refresh", r)}
                  disabled={!!pending || r.busy}
                >
                  <RefreshCw />
                  {pending === r.id || r.busy
                    ? "查询中…"
                    : r.state === "retry"
                      ? "重试"
                      : "查询结果"}
                </button>
              )}
              <div className="spacer" />
              <button
                className="link danger"
                onClick={() => action("delete", r)}
                disabled={!!pending || r.busy}
              >
                <Trash2 />
                删除
              </button>
            </div>
          </div>
        ))}
      </div>
      <footer>
        <button className="btn" onClick={close}>
          关闭
        </button>
      </footer>
    </Modal>
  );
}

type ScanOptions = ReturnType<Window["desktop"]["fileOptions"]>;
function ScanSettings({
  initial,
  root,
  close,
  saved,
}: {
  initial: ScanOptions;
  root: string;
  close: () => void;
  saved: (next: ScanOptions) => void;
}) {
  const [draft, set] = useState(initial),
    [folders, list] = useState<string[] | null>(null),
    [error, warn] = useState("");
  useEffect(() => {
    if (!root || !draft.recursive || folders) return;
    let live = true;
    window.desktop
      .subfolders()
      .then((v) => {
        if (live) list(v);
      })
      .catch((e) => {
        if (live) {
          list([]);
          warn(clean(e));
        }
      });
    return () => {
      live = false;
    };
  }, [root, draft.recursive, folders]);
  const [expanded, expand] = useState(false);
  const chosen = new Set(draft.subfolders);
  const available = new Set(folders ?? []);
  const all = [...new Set([...(folders ?? []), ...draft.subfolders])];
  const title = !draft.recursive
    ? "仅当前文件夹"
    : root && !folders
      ? "正在读取…"
      : !chosen.size
        ? "全部子文件夹"
        : chosen.size === 1
          ? draft.subfolders[0]
          : "已选 " + chosen.size + " 个子文件夹";
  function toggleFolder(dir: string) {
    const next = new Set(draft.subfolders);
    if (!dir) next.clear();
    else if (next.has(dir)) next.delete(dir);
    else next.add(dir);
    set({ ...draft, subfolders: [...next] });
  }
  return (
    <Modal title="扫描设置" close={close}>
      <div className="body stack settingsList">
        <section>
          <h3>子文件夹扫描</h3>
          <div className="row scanFolders">
            <label className="row">
              <input
                type="checkbox"
                aria-label="扫描"
                checked={draft.recursive}
                onChange={(e) => set({ ...draft, recursive: e.target.checked })}
              />
              扫描
            </label>
            <button
              type="button"
              className="folderToggle between"
              aria-expanded={expanded && draft.recursive}
              aria-label="子文件夹"
              title={title}
              disabled={!draft.recursive || !root || !folders || !all.length}
              onClick={() => expand(!expanded)}
            >
              <span>{title}</span>
              <ChevronDown />
            </button>
          </div>
          {expanded && draft.recursive && (
            <div role="group" aria-label="选择子文件夹" className="scanChoices">
              <label className="row">
                <input
                  type="checkbox"
                  checked={!chosen.size}
                  onChange={() => toggleFolder("")}
                />
                全部子文件夹
              </label>
              {all.map((dir) => (
                <label className="row" key={dir}>
                  <input
                    type="checkbox"
                    checked={chosen.has(dir)}
                    aria-label={dir}
                    onChange={() => toggleFolder(dir)}
                  />
                  <span>
                    {dir}
                    {available.has(dir) ? "" : "（未找到）"}
                  </span>
                </label>
              ))}
            </div>
          )}
        </section>
        <section>
          <div className="between scanHeading">
            <h3>格式限制</h3>
            <button
              className="ocrDefault"
              onClick={() => set({ ...draft, extensions: defaultExtensions })}
            >
              恢复默认
            </button>
          </div>
          <input
            aria-label="文件格式"
            value={draft.extensions}
            onChange={(e) => set({ ...draft, extensions: e.target.value })}
          />
        </section>
        {error && (
          <p className="warn" role="alert">
            {error}
          </p>
        )}
      </div>
      <footer>
        <button className="btn" onClick={close}>
          取消
        </button>
        <button
          className="btn primary"
          data-save=""
          onClick={() => {
            try {
              saved(window.desktop.fileOptions(draft));
            } catch (e) {
              warn(clean(e));
            }
          }}
        >
          保存
        </button>
      </footer>
    </Modal>
  );
}
