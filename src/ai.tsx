import { officialDeepSeek, apiKey } from "./completion";
import { CitedText, SourceMark } from "./references";
import { Markdown } from "./markdown";
import { useEffect, useState, useRef, useId } from "react";
import {
  Eye,
  EyeOff,
  Plus,
  SquarePen,
  Trash2,
  RotateCcw,
  BookmarkCheck,
  Check,
  BookPlus,
  ChevronRight,
} from "lucide-react";
import { Modal } from "./ui";
import {
  loadPrompts,
  knownTitles,
  applySuggestion,
  suggestionState,
  type Suggestion,
  type Prompts,
  type Report,
} from "./research";
import { summary, norm, ordinal, type Data, type Edition } from "./model";
type Profile = {
  id: string;
  name?: string;
  target: string;
  model: string;
  token: string;
  locked?: boolean;
};
type Profiles = { items: Omit<Profile, "token">[]; current: Profile };
const empty: Profile = { id: "", target: "", model: "", token: "" };
function profileLabel(item: Omit<Profile, "token">, items: Profiles["items"]) {
  const title = (p: Omit<Profile, "token">) =>
    p.name ? p.name + "・" + p.model : p.model;
  const label = title(item);
  const same = items.filter((x) => title(x) === label);
  return same.length > 1
    ? label + " (" + (same.findIndex((x) => x.id === item.id) + 1) + ")"
    : label;
}
const message = (e: any) =>
  String(e?.message || e).replace(
    /^Error invoking remote method .*?: Error: /,
    "",
  );
const api = (p: unknown) => window.desktop.aiProfiles(p);
export const researchModes = ["文献研究", "作者研究"];
function Fields({
  form,
  change,
  disabled = false,
}: {
  form: Profile;
  change: (p: Profile) => void;
  disabled?: boolean;
}) {
  const keyId = useId();
  const [visible, show] = useState(false);
  useEffect(() => show(false), [form.id]);
  return (
    <>
      <label>
        <span>
          Chat Completions 完整地址
          <sup className="required" aria-hidden="true">
            *
          </sup>
        </span>
        <input
          required
          aria-label="Chat Completions 完整地址"
          disabled={disabled}
          type="url"
          placeholder="https://…/v1/chat/completions"
          maxLength={4096}
          value={form.target}
          onChange={(e) => change({ ...form, target: e.target.value })}
        />
      </label>
      <label>
        <span>
          模型名称
          <sup className="required" aria-hidden="true">
            *
          </sup>
        </span>
        <input
          required
          aria-label="模型名称"
          disabled={disabled}
          placeholder="服务商提供的模型 ID"
          maxLength={512}
          value={form.model}
          onChange={(e) => change({ ...form, model: e.target.value })}
        />
      </label>
      <div>
        <label htmlFor={keyId}>
          <span>
            API 密钥
            <sup className="required" aria-hidden="true">
              *
            </sup>
          </span>
        </label>
        <div className="relative keyField">
          <input
            id={keyId}
            required
            aria-label="API 密钥"
            type={visible ? "text" : "password"}
            disabled={disabled}
            maxLength={8192}
            autoComplete="off"
            spellCheck={false}
            value={form.token}
            onChange={(e) =>
              change({ ...form, locked: false, token: e.target.value })
            }
          />
          {form.token && (
            <button
              className="icon"
              title={visible ? "隐藏密钥" : "显示密钥"}
              onClick={() => show(!visible)}
            >
              {visible ? <EyeOff /> : <Eye />}
            </button>
          )}
        </div>
        {form.locked && (
          <small className="warn">无法解密 API 密钥，请重新填写。</small>
        )}
      </div>
    </>
  );
}
export function useAI(manager = false) {
  const [state, put] = useState<Profiles>({ items: [], current: empty }),
    [waiting, wait] = useState(true),
    [error, note] = useState("");
  const [prompts, update] = useState<Prompts>(() =>
    loadPrompts(window.desktop.aiPrompts()),
  );
  const seq = useRef(0);
  useEffect(() => {
    let live = true;
    const load = () => {
      const revision = ++seq.current;
      wait(true);
      api({ op: "list" })
        .then((v) => {
          if (live && revision === seq.current) saved(v);
        })
        .catch((e) => {
          if (live && revision === seq.current) note(message(e));
        })
        .finally(() => {
          if (live) wait(false);
        });
    };
    load();
    if (!manager) window.addEventListener("ai-profiles-changed", load);
    return () => {
      live = false;
      window.removeEventListener("ai-profiles-changed", load);
    };
  }, [manager]);
  function change(form: Profile) {
    const id = ++seq.current;
    const current = { ...form, id: "" };
    put({ ...state, current });
    note("");
    api({ op: "draft", form: current }).catch((e) => {
      if (id === seq.current) note(message(e));
    });
  }
  async function select(id: string) {
    wait(true);
    try {
      saved(await api({ op: "select", id }));
    } catch (e) {
      note(message(e));
    } finally {
      wait(false);
    }
  }
  function saved(next: Profiles) {
    seq.current++;
    note("");
    put(next);
  }
  return { state, waiting, error, change, select, saved, prompts, update };
}
type Config = ReturnType<typeof useAI>;
export function Connect({
  config,
  disabled,
}: {
  config: Config;
  disabled: boolean;
}) {
  const {
    state: { items, current },
    waiting,
    error,
    select,
    change,
  } = config;
  const [testing, checking] = useState(false),
    [test, hint] = useState("");
  const locked = waiting || disabled || testing;
  const editingManual =
    !current.id &&
    !!(current.target || current.model || current.token || current.locked);
  const counter = useRef(0);
  useEffect(() => {
    counter.current++;
    hint("");
    checking(false);
  }, [current]);
  async function check() {
    const revision = ++counter.current;
    checking(true);
    hint("");
    try {
      const { target, token, model } = current;
      const reply = await window.desktop.service({
        action: "checkDeepSeek",
        params: { target, token: apiKey(token), model },
      });
      if (revision === counter.current) hint(reply);
    } catch (e) {
      if (revision === counter.current) hint(message(e));
    } finally {
      if (revision === counter.current) checking(false);
    }
  }
  return (
    <>
      <div className="between">
        <h3>模型接口</h3>
        {officialDeepSeek(current.target) && (
          <button
            className="link"
            disabled={locked || !current.token.trim() || current.locked}
            onClick={check}
          >
            {testing ? "验证中…" : "验证密钥"}
          </button>
        )}
      </div>
      {!!items.length && (
        <select
          aria-label="选择 API"
          disabled={locked}
          value={editingManual ? "draft" : current.id}
          onChange={(e) => select(e.target.value)}
        >
          {editingManual && (
            <option hidden value="draft">
              手动填写
            </option>
          )}
          <option value="">手动填写</option>
          {items.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name?.trim() || p.model}
            </option>
          ))}
        </select>
      )}
      <Fields form={current} change={change} disabled={locked} />
      {test && (
        <small
          role="status"
          className={test.startsWith("密钥验证通过") ? "muted" : "warn"}
        >
          {test}
        </small>
      )}
      {error && (
        <small role="alert" className="warn">
          {error}
        </small>
      )}
    </>
  );
}
export function AIManager({ close }: { close: () => void }) {
  const config = useAI(true);
  if (config.waiting || config.error)
    return (
      <Modal title="AI API" close={close}>
        <div className="body">{config.error || "正在读取…"}</div>
      </Modal>
    );
  return <AISettings config={config} type={0} apiOnly close={close} />;
}
export function AISettings({
  apiOnly = false,
  config,
  type,
  close,
}: {
  config: Config;
  type: number;
  apiOnly?: boolean;
  close: () => void;
}) {
  const {
    state: { items, current },
  } = config;
  const [tab, setTab] = useState(0),
    [mode, choose] = useState(type),
    [p, edit] = useState(config.prompts);
  const [form, change] = useState<Profile | null>(
    items.length ? null : { ...current },
  );
  const [pending, ask] = useState(""),
    [busy, wait] = useState(false),
    [error, note] = useState("");
  const ready =
    !!form?.target.trim() &&
    !!form.model.trim() &&
    !!form.token.trim() &&
    !form.locked;
  async function action(op: string, id?: string) {
    wait(true);
    note("");
    try {
      if (op === "edit") change(await api({ op, id }));
      else if (op === "prompts") {
        window.desktop.aiPrompts(p);
        config.update(p);
        close();
      } else {
        const next: Profiles = await api(
          op === "save" && form
            ? {
                op,
                form: { ...form, token: apiKey(form.token) },
                activate: true,
              }
            : { op, id },
        );
        config.saved(next);
        if (apiOnly) window.dispatchEvent(new Event("ai-profiles-changed"));
        ask("");
        if (op === "save") change(null);
        if (op === "delete" && !next.items.length) change({ ...next.current });
      }
    } catch (e) {
      ask("");
      note(message(e));
    } finally {
      wait(false);
    }
  }
  const setText = (value: string, field: "defaults" | "current" = "current") =>
    edit({ ...p, [field]: p[field].map((v, i) => (i === mode ? value : v)) });
  return (
    <Modal
      title={apiOnly ? "AI API" : "AI 设置"}
      close={() => !busy && close()}
    >
      <div className="body stack">
        {!apiOnly && (
          <div className="tabs">
            {["API 设置", "提示词设置"].map((name, i) => (
              <button
                key={i}
                className={tab === i ? "on" : ""}
                disabled={busy}
                onClick={() => {
                  setTab(i);
                  note("");
                }}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        {tab === 0 ? (
          <>
            {form ? (
              <>
                <label>
                  API 名称
                  <input
                    aria-label="API 名称"
                    value={form.name || ""}
                    disabled={busy}
                    maxLength={80}
                    onChange={(e) => change({ ...form, name: e.target.value })}
                  />
                </label>
                <Fields form={form} change={change} disabled={busy} />
              </>
            ) : (
              <div className="profileList">
                {!current.id &&
                  (current.target ||
                    current.model ||
                    current.token ||
                    current.locked) && (
                    <button
                      className="link"
                      disabled={busy}
                      onClick={() => {
                        note("");
                        change({ ...current });
                      }}
                    >
                      保存当前配置
                    </button>
                  )}
                {items.map((v) => (
                  <div key={v.id} className="row profileRow">
                    <button
                      type="button"
                      className="word profileChoice"
                      disabled={busy}
                      aria-pressed={current.id === v.id}
                      onClick={() => action("select", v.id)}
                    >
                      <span className="profileName">
                        <b>{profileLabel(v, items)}</b>
                        {current.id === v.id && <Check aria-label="当前 API" />}
                      </span>
                      <small className="muted">{v.target}</small>
                    </button>
                    <button
                      className="icon"
                      title="编辑 API"
                      disabled={busy}
                      onClick={() => action("edit", v.id)}
                    >
                      <SquarePen />
                    </button>
                    <button
                      className="icon danger"
                      title="删除 API"
                      disabled={busy}
                      onClick={() => ask(v.id)}
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="switch">
              {researchModes.map((v, i) => (
                <button
                  key={v}
                  className={mode === i ? "on" : ""}
                  onClick={() => {
                    choose(i);
                    note("");
                  }}
                >
                  {v}
                </button>
              ))}
            </div>
            <textarea
              className="promptText"
              aria-label={researchModes[mode] + "提示词"}
              value={p.current[mode]}
              onChange={(e) => {
                setText(e.target.value);
                note("");
              }}
            />
            <div className="between">
              <button
                className="link"
                onClick={() => {
                  setText(p.defaults[mode]);
                  note("");
                }}
              >
                <RotateCcw />
                重置为默认
              </button>
              <button
                className="link"
                disabled={
                  !p.current[mode].trim() ||
                  p.current[mode] === p.defaults[mode]
                }
                onClick={() => {
                  setText(p.current[mode], "defaults");
                  note("");
                }}
              >
                <BookmarkCheck /> 设置为默认
              </button>
            </div>
          </>
        )}
        {error && (
          <p className="warn" role="alert">
            {error}
          </p>
        )}
      </div>
      <footer>
        {!tab && !form ? (
          <>
            <button className="btn" disabled={busy} onClick={close}>
              关闭
            </button>
            <button
              className="btn primary"
              disabled={busy}
              onClick={() => {
                note("");
                change({ ...empty });
              }}
            >
              <Plus />
              新增 API
            </button>
          </>
        ) : (
          <>
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                if (!tab && items.length) {
                  change(null);
                  note("");
                } else close();
              }}
            >
              取消
            </button>
            <button
              className="btn primary"
              data-save=""
              disabled={busy || (!tab && !ready)}
              onClick={() => action(tab ? "prompts" : "save")}
            >
              保存
            </button>
          </>
        )}
      </footer>
      {pending && (
        <Modal title="删除 API" close={() => !busy && ask("")}>
          <div className="body">是否删除该 API？</div>
          <footer>
            <button className="btn" disabled={busy} onClick={() => ask("")}>
              取消
            </button>
            <button
              className="btn destructive"
              disabled={busy}
              onClick={() => action("delete", pending)}
            >
              确定
            </button>
          </footer>
        </Modal>
      )}
    </Modal>
  );
}

export function ReportText({ value }: { value: string }) {
  return <Markdown value={value} Text={CitedText} />;
}
export function MetadataSuggestions({
  suggestions,
  data,
  save,
  toast,
}: {
  suggestions: Suggestion[];
  data: Data;
  save: (data: Data) => void;
  toast: (message: string) => void;
}) {
  const [applied, mark] = useState<Suggestion[]>([]);
  return (
    <>
      {suggestions.map((s, i) => {
        const state = suggestionState(data, s, applied);
        const changing = s.ref.input.可修改字段.includes(s.label);
        const display = (value: string) =>
          s.field === "edition" ? ordinal(value, s.ref.input.语言) : value;
        return (
          <div className="toolrow" key={i}>
            <div className="suggestionBody">
              <b>
                {[
                  s.ref.title,
                  s.ref.year,
                  s.ref.edition && ordinal(s.ref.edition, s.ref.input.语言),
                ]
                  .filter(Boolean)
                  .join("・")}
              </b>
              <p>
                <span className="metadataLabel">{s.label}</span>
                {changing && (
                  <>
                    <span className="muted">{display(s.original)}</span>
                    {" → "}
                  </>
                )}
                {display(s.value)}{" "}
                <sup>
                  <SourceMark source={s.source} index={i} />
                </sup>
              </p>
              <small>
                <SourceMark source={s.source} index={i} /> {citation(s.source)}
              </small>
            </div>
            <button
              className="btn smallBtn"
              disabled={state !== "ready"}
              onClick={() => {
                const next = applySuggestion(data, s, applied);
                if (!next) {
                  toast("文献信息已变更，未写入");
                  return;
                }
                try {
                  save(next);
                  mark((v) => [...v, s]);
                  toast((changing ? "已修改" : "已补充") + s.label);
                } catch {}
              }}
            >
              {state !== "changed" && <Check />}
              {state === "changed"
                ? "已变更"
                : state === "applied"
                  ? "已应用"
                  : "应用"}
            </button>
          </div>
        );
      })}
    </>
  );
}

export function Findings({
  report,
  data,
  save,
  add,
  topic,
  toast,
}: RecommendationProps & {
  report: Report;
  save: (d: Data) => void;
  toast: (s: string) => void;
}) {
  const books = report.books;
  return (
    <div className="stack findings">
      <h3>一、元数据建议</h3>
      {report.metadata && <ReportText value={report.metadata} />}
      {!report.metadata && !report.suggestions.length && (
        <p className="muted">未检索到可靠信息</p>
      )}
      <MetadataSuggestions
        suggestions={report.suggestions}
        data={data}
        save={save}
        toast={toast}
      />
      <h3>二、文献推荐</h3>
      {report.description && <ReportText value={report.description} />}
      {!report.description && !books.length && (
        <p className="muted">未检索到可靠信息</p>
      )}
      <BookRecommendations books={books} data={data} add={add} topic={topic} />
      <h3>三、问题归纳与定位</h3>
      <ReportText value={report.analysis || "未检索到可靠信息"} />
    </div>
  );
}

const citation = (source: string) =>
  source.startsWith("https://") ? (
    <a target="_blank" href={source} rel="noreferrer">
      {source}
    </a>
  ) : (
    source
  );

export type RecommendationProps = {
  data: Data;
  topic: string;
  add: (e: Partial<Edition>, type?: string, topic?: string) => string;
};
export function BookRecommendations({
  books,
  data,
  add,
  topic,
}: RecommendationProps & { books: Report["books"] }) {
  type Book = Report["books"][number];
  const [opened, track] = useState(new Map<Book, string>());
  const review = (book: Book) => {
    const id = add(book.edition, book.type, topic);
    track((prev) => new Map(prev).set(book, id));
  };
  const savedIds = new Set(data.works.map((w) => w.id)),
    titles = knownTitles(data);
  const entered = (b: Book) =>
    savedIds.has(opened.get(b) || "") || titles.has(norm(b.edition.title));
  return (
    <>
      {" "}
      {books.map((b, i) => (
        <div key={i} className="toolrow">
          <div className="suggestionBody">
            <button
              className="link"
              disabled={entered(b)}
              onClick={() => review(b)}
            >
              {b.edition.title}
              {!entered(b) && <ChevronRight />}
            </button>
            {(summary(b.edition, false) || b.edition.publisher) && (
              <p className="muted">
                {[summary(b.edition, false), b.edition.publisher]
                  .filter(Boolean)
                  .join("・")}
              </p>
            )}
            {b.reason && (
              <p>
                <Markdown inline Text={CitedText} value={b.reason} />
              </p>
            )}
            <small>
              <SourceMark source={b.source} index={i} /> {citation(b.source)}
            </small>
          </div>
          <button
            className="btn smallBtn"
            disabled={entered(b)}
            onClick={() => review(b)}
          >
            {entered(b) ? (
              "已录入"
            ) : (
              <>
                <BookPlus />
                核对并录入
              </>
            )}
          </button>
        </div>
      ))}
    </>
  );
}
