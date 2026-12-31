import { useEffect, useRef, useState, type ReactNode } from "react";
import { Send, Square, X, ChevronDown } from "lucide-react";
import {
  BookRecommendations,
  MetadataSuggestions,
  ReportText,
  type RecommendationProps,
} from "./ai";
import type { SearchBatch } from "./evidence";
import { apiKey } from "./completion";
import {
  followPrompt,
  planPrompt,
  readPlan,
  planInput,
  mergeEvidence,
  includeFootnotes,
  followSources,
  type FollowPlan,
  type Ref,
  parseFollowUp,
  followPreview,
  followInput,
  type FollowContext,
  type Exchange,
} from "./research";

export function SearchOptions({
  web,
  catalog,
  official,
  disabled,
  update,
}: {
  web: boolean;
  catalog: boolean;
  official: boolean;
  disabled: boolean;
  update: (service: "web" | "catalog", checked: boolean) => void;
}) {
  const title =
    [web ? "AI 接口" : "", catalog ? "本地接口" : ""]
      .filter(Boolean)
      .join("、") || "关闭";
  return (
    <ResearchOptions label="联网检索" title={title} disabled={disabled}>
      <label className="row researchOption">
        <input
          type="checkbox"
          checked={web}
          disabled={!official}
          onChange={(e) => update("web", e.target.checked)}
        />
        AI 接口
      </label>
      <label className="row researchOption">
        <input
          type="checkbox"
          checked={catalog}
          onChange={(e) => update("catalog", e.target.checked)}
        />
        本地接口
      </label>
    </ResearchOptions>
  );
}

export function ResearchOptions({
  label,
  title,
  disabled,
  children,
}: {
  label: string;
  title: string;
  disabled: boolean;
  children: ReactNode;
}) {
  const [open, expand] = useState(false),
    [above, flip] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const area = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!area.current?.contains(e.target as Node)) expand(false);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);
  useEffect(() => {
    if (disabled) expand(false);
  }, [disabled]);
  return (
    <fieldset
      className="researchOptions relative"
      disabled={disabled}
      ref={area}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          expand(false);
          toggle.current?.focus();
        }
      }}
    >
      <legend>{label}</legend>
      <button
        type="button"
        className="folderToggle between"
        aria-label={label}
        title={title}
        ref={toggle}
        aria-expanded={open}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          flip(
            innerHeight - rect.bottom < 260 &&
              rect.top - 66 > innerHeight - rect.bottom,
          );
          expand(!open);
        }}
      >
        <span>{title}</span>
        <ChevronDown />
      </button>
      {open && (
        <div className={"dropdown searchChoices" + (above ? " above" : "")}>
          {children}
        </div>
      )}
    </fieldset>
  );
}

type Props = RecommendationProps & {
  children: ReactNode;
  context: FollowContext;
  refs: Ref[];
  save: (d: RecommendationProps["data"]) => void;
  toast: (s: string) => void;
  batch: SearchBatch | null;
  web: boolean;
  catalog: boolean;
  onSearch: (batch: SearchBatch) => void;
  model: { target: string; model: string; token: string; locked?: boolean };
  thinking: boolean;
  waiting: boolean;
  busy: boolean;
  setBusy: (pending: boolean) => void;
};

export function FollowUp({
  data,
  topic,
  add,
  children,
  context,
  refs,
  save,
  toast,
  batch,
  web,
  catalog,
  onSearch,
  model,
  thinking,
  waiting,
  busy,
  setBusy,
}: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const followPanel = useRef<HTMLDetailsElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const running = useRef("");
  const [turns, append] = useState<Exchange[]>([]);
  const [quote, cite] = useState(""),
    [question, edit] = useState("");
  const [phase, status] = useState("");
  const [error, warn] = useState(""),
    [partial, preview] = useState<string | null>(null);
  const [jump, place] = useState<{ left: number; top: number } | null>(null);
  function cancel() {
    const id = running.current;
    running.current = "";
    if (id)
      void window.desktop
        .service({ action: "cancelAnalysis", params: { id } })
        .catch(() => {});
  }
  useEffect(() => () => cancel(), []);
  useEffect(() => {
    const hide = () => place(null);
    window.addEventListener("resize", hide);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    document.addEventListener("pointerdown", hide);
    return () => {
      window.removeEventListener("resize", hide);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
      document.removeEventListener("pointerdown", hide);
    };
  }, []);
  function selected() {
    if (busy) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    const element = (n: Node) => (n instanceof Element ? n : n.parentElement);
    const block = element(range.startContainer)?.closest("[data-answer]");
    if (
      !block ||
      !panel.current?.contains(block) ||
      !block.contains(range.endContainer)
    )
      return;
    const value = selection.toString().trim();
    if (!value) return;
    cite(value);
    if (followPanel.current) followPanel.current.open = true;
    const input = field.current?.getBoundingClientRect();
    if (input && input.top >= 0 && input.bottom <= innerHeight) return;
    const boxes = range.getClientRects();
    const end = boxes[boxes.length - 1];
    if (end)
      place({
        left: Math.min(innerWidth - 128, Math.max(12, end.right - 52)),
        top:
          end.bottom + 55 > innerHeight
            ? Math.max(6, end.top - 45)
            : end.bottom + 6,
      });
  }
  function focus() {
    place(null);
    if (followPanel.current) followPanel.current.open = true;
    field.current?.focus({ preventScroll: true });
    field.current?.scrollIntoView({ block: "center" });
  }
  function stop() {
    cancel();
    preview(null);
    setBusy(false);
  }
  async function send() {
    const text = question.trim();
    if (!text || waiting || running.current || busy) return;
    const { target, token, locked } = model;
    if (!target.trim() || !model.model.trim() || !token.trim() || locked) {
      warn("请核对模型接口。");
      return;
    }
    let key: string;
    try {
      key = apiKey(token);
    } catch (e) {
      warn((e as Error).message);
      return;
    }
    const id = crypto.randomUUID();
    const job = { 提问: text, 选中文字: quote };
    running.current = id;
    setBusy(true);
    warn("");
    preview(null);
    place(null);
    const online = web || catalog;
    let accepting = false;
    status(online ? "AI 思考中" : "等待 AI 响应");
    const off = window.desktop.onAnalysisProgress(({ id: source, text }) => {
      if (accepting && source === id && running.current === id)
        preview(followPreview(text));
    });
    const service = async (action: string, params: Record<string, unknown>) => {
      if (running.current !== id) throw Error("已停止");
      const response = await window.desktop.service({
        action,
        params: { ...params, id },
      });
      if (running.current !== id) throw Error("已停止");
      if (response?.error) throw Error(response.error);
      return response;
    };
    const params = {
      target: target.trim(),
      model: model.model.trim(),
      token: key,
    };
    try {
      let plan: FollowPlan | undefined;
      let all = context.检索资料;
      let hits: string[] = [];
      let searched = false;
      if (online) {
        const raw = await service("ai", {
          ...params,
          thinking: false,
          format: planPrompt,
          prompt: "结合对话为本次提问选择检索词。",
          input: planInput(context, turns, job),
        });
        plan = readPlan(raw);
        if (plan.scope || plan.items.length) {
          status("正在检索…");
          const response: SearchBatch = await service("researchSearch", {
            follow: true,
            booksOnly: plan.books,
            scope: plan.scope,
            items: plan.items,
            catalog,
            web: web ? { target: params.target, token: key } : undefined,
          });
          const merged = mergeEvidence(context.文献.length, batch, response);
          all = merged.batch.sources.filter((s) => s.数据源 !== "模型回答");
          hits = merged.hits;
          searched = true;
          onSearch(merged.batch);
        }
      }
      const docs = all && followSources(all, hits, job);
      const input = followInput({ ...context, 检索资料: docs }, turns, job);
      status("等待 AI 响应");
      accepting = true;
      const value = await service("ai", {
        ...params,
        thinking,
        format:
          followPrompt +
          (plan?.books
            ? "本轮已确认用户要求推荐书籍。书名、理由、来源必须逐部填入文献推荐.书目数组。即使只用已有资料也要列出书目，不能在正文中只写数量或引用编号。来源为对应资料的编号，每本只填一个。优先核对本轮命中的新书。"
            : plan
              ? "本轮不生成推荐书目。请求核对元数据时使用元数据建议格式，否则直接回答。"
              : "") +
          (searched
            ? "客户端刚完成本轮检索。本轮命中编号对应检索资料中的编号，如无可靠书目明确说明，不能捏造来源。"
            : "本轮没有另行检索，不能声称已重新检索。"),
        prompt: "请回答本次提问。",
        input: searched ? { ...input, 本轮命中编号: hits } : input,
      });
      if (typeof value !== "string" || !value.trim())
        throw Error("模型未返回回答。");
      const reply = parseFollowUp(
        value,
        job,
        data,
        window.desktop.nameRules().givenFirst,
        docs,
        plan,
        refs,
      );
      const notes = [
        ...(reply.书目 || []).map((b) => ({
          title: b.edition.title,
          source: b.source,
        })),
        ...(reply.建议 || []).map((s) => ({
          title: s.ref.title,
          source: s.source,
        })),
      ];
      if (!all && notes.length) {
        onSearch(includeFootnotes(context.文献.length, batch, notes));
      }
      append((old) => [...old, reply]);
      edit("");
      cite("");
    } catch (e) {
      if (running.current === id)
        warn(
          String((e as Error).message || e).replace(
            /^Error invoking remote method .*?: (?:\w*Error: )?/,
            "",
          ),
        );
    } finally {
      off();
      if (running.current === id) {
        running.current = "";
        preview(null);
        setBusy(false);
      }
    }
  }
  return (
    <div
      className="stack followThread"
      ref={panel}
      onMouseUp={selected}
      onKeyUp={(e) => {
        if (e.shiftKey || e.key === "Shift") selected();
      }}
    >
      <details className="card answerPanel initialPanel" open>
        <summary onClick={() => place(null)}>分析结果</summary>
        <div className="answerBody" data-answer="initial">
          {children}
        </div>
      </details>
      <details className="card answerPanel followPanel" open ref={followPanel}>
        <summary onClick={() => place(null)}>追加提问</summary>
        <div className="answerBody stack">
          {turns.map((turn, i) => (
            <details key={i} className="followTurn" open>
              <summary>
                <strong className="word">{turn.提问}</strong>
              </summary>
              <div className="stack turnContent">
                {turn.选中文字 && (
                  <blockquote className="followQuote">
                    {turn.选中文字}
                  </blockquote>
                )}
                <div className="stack" data-answer="follow">
                  {turn.回答 && <ReportText value={turn.回答} />}
                  {!!turn.建议?.length && (
                    <div className="stack findings">
                      <MetadataSuggestions
                        suggestions={turn.建议}
                        data={data}
                        save={save}
                        toast={toast}
                      />
                    </div>
                  )}
                  {!!turn.书目?.length && (
                    <div className="stack findings">
                      <BookRecommendations
                        books={turn.书目}
                        data={data}
                        add={add}
                        topic={topic}
                      />
                    </div>
                  )}
                </div>
              </div>
            </details>
          ))}
          {busy ? (
            <div className="stack followPending">
              <div className="turnRow">
                <strong className="word">{question.trim()}</strong>
                <button className="btn smallBtn" onClick={stop}>
                  <Square />
                  停止回答
                </button>
              </div>
              {quote && (
                <blockquote className="followQuote">{quote}</blockquote>
              )}
              <div role="status" className="stack">
                {partial ? (
                  <ReportText value={partial} />
                ) : (
                  <small className="muted">
                    {partial === null ? phase : "AI 思考中"}
                  </small>
                )}
              </div>
            </div>
          ) : (
            <div className="stack followForm">
              {quote && (
                <div className="followSelection">
                  <blockquote className="followQuote">{quote}</blockquote>
                  <button
                    className="icon"
                    type="button"
                    disabled={busy}
                    aria-label="移除引用"
                    onClick={() => {
                      cite("");
                      focus();
                    }}
                  >
                    <X />
                  </button>
                </div>
              )}
              <textarea
                ref={field}
                aria-label="追加提问"
                rows={3}
                value={question}
                disabled={busy}
                onChange={(e) => {
                  edit(e.target.value);
                  warn("");
                }}
                onKeyDown={(e) => {
                  if (
                    (e.ctrlKey || e.metaKey) &&
                    e.key === "Enter" &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    void send();
                  }
                }}
              />
              {error && (
                <small className="warn word" role="alert">
                  {error}
                </small>
              )}
              <button
                type="button"
                className="btn primary"
                disabled={waiting || !question.trim()}
                onClick={send}
              >
                <Send />
                发送
              </button>
            </div>
          )}
        </div>
      </details>
      {jump && (
        <button
          className="btn smallBtn quoteJump"
          style={jump}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={focus}
        >
          追加提问
        </button>
      )}
    </div>
  );
}
