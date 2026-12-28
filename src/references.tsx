import { Markdown } from "./markdown";
import {
  createContext,
  useContext,
  useRef,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import type { SearchBatch } from "./evidence";
import { sourceFragments, type Ref } from "./research";
import { ordinal, type Data } from "./model";
import { BookPlus, X } from "lucide-react";
import { AppendSources } from "./appendSources";

type Links = {
  byNumber: Map<string, string>;
  byURL: Map<string, string>;
  onlineIds: string[];
  locate: (id: string) => void;
};
const SourceContext = createContext<Links | null>(null);

export function ResearchResults({
  batch,
  local = [],
  data,
  onAppend,
  onRemove,
  locked,
  onOpen,
  empty,
  children,
}: {
  batch: SearchBatch | null;
  local?: Ref[];
  data?: Data;
  locked?: boolean;
  onAppend?: (ids: string[]) => void;
  onRemove?: (id: string) => void;
  onOpen?: (ref: Ref) => void;
  empty?: string;
  children: ReactNode;
}) {
  const [picking, pick] = useState(false);
  const focusId = useRef("");
  const panel = useRef<HTMLDetailsElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const rows = useRef(new Map<string, HTMLDivElement>());
  function locate(id: string) {
    const details = panel.current,
      body = list.current,
      row = rows.current.get(id);
    if (!details || !body || !row) return;
    details.open = true;
    body.scrollTop +=
      row.getBoundingClientRect().top - body.getBoundingClientRect().top;
    row.focus({ preventScroll: true });
    details.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  const remote = batch?.sources || [];
  const boundary =
    batch?.empty.length || remote.some((s) => s.数据源 !== "模型回答")
      ? "网络资料"
      : "参考来源";
  // Keep the assigned numbers even when new library entries appear above
  // earlier web results. Legacy S-prefixed citations index the web list only.
  const onlineIds = remote.map((s, i) =>
    /^[1-9]\d*$/.test(s.编号) ? s.编号 : String(local.length + i + 1),
  );
  const byNumber = new Map(local.map((r) => [String(r.input.编号), r.title]));
  remote.forEach((s, i) => byNumber.set(onlineIds[i], s.标题));
  const links: Links = {
    byNumber,
    byURL: new Map(remote.map((s, i) => [s.链接, onlineIds[i]])),
    onlineIds,
    locate,
  };
  useLayoutEffect(() => {
    if (!focusId.current || picking) return;
    const ref = local.find((r) => r.id === focusId.current);
    focusId.current = "";
    if (ref) locate(String(ref.input.编号));
  }, [local, picking]);
  function entry(id: string, content: ReactNode) {
    return (
      <div
        key={id}
        className="word sourceEntry"
        tabIndex={-1}
        aria-label={"检索资料 [" + id + "]"}
        ref={(el) => {
          if (el) rows.current.set(id, el);
          else rows.current.delete(id);
        }}
      >
        {content}
      </div>
    );
  }
  return (
    <SourceContext.Provider value={links}>
      <div className="sourcePanel">
        <details className="card researchSources" ref={panel}>
          <summary>检索资料・{links.byNumber.size} 条</summary>
          <div className="sourceList" ref={list}>
            {local.map((r) =>
              entry(
                String(r.input.编号),
                <>
                  <div className="sourceTitle">
                    <button
                      type="button"
                      className="link"
                      onClick={() => onOpen?.(r)}
                    >
                      [{r.input.编号}] {r.title}
                    </button>
                    {r.input.手动追加 && onRemove && (
                      <button
                        type="button"
                        className="icon"
                        title="移除"
                        aria-label={"移除 " + r.title}
                        onClick={() => onRemove(r.id)}
                      >
                        <X />
                      </button>
                    )}
                  </div>
                  <p className="muted">
                    {[
                      r.byline,
                      r.input.出版社,
                      r.year,
                      r.edition && ordinal(r.edition, r.input.语言),
                    ]
                      .filter(Boolean)
                      .join("・")}
                  </p>
                </>,
              ),
            )}
            {!!local.length && (!!remote.length || !!batch?.empty.length) && (
              <div
                role="separator"
                aria-label={boundary}
                className="sourceBoundary"
              >
                {boundary}
              </div>
            )}
            {!!batch?.empty.length && (
              <small className="warn">
                {batch.empty.join("、")} 未能获取检索结果。
              </small>
            )}
            {!links.byNumber.size && !batch?.empty.length && empty && (
              <small className="muted">{empty}</small>
            )}
            {remote.map((s, i) => {
              const id = onlineIds[i];
              return entry(
                id,
                <>
                  {/^https:\/\//i.test(s.链接) &&
                  URL.canParse(s.链接) &&
                  !new URL(s.链接).username &&
                  !new URL(s.链接).password ? (
                    <a href={s.链接} target="_blank" rel="noreferrer">
                      [{id}] {s.标题}
                    </a>
                  ) : (
                    <span>
                      [{id}] {s.标题}・{s.链接}
                    </span>
                  )}
                  <p className="muted">
                    {[s.作者, s.年份, s.载体 || s.出版社, s.数据源]
                      .filter(Boolean)
                      .join("・")}
                  </p>
                  {!!s.摘要 && (
                    <p>
                      <Markdown inline value={s.摘要} />
                    </p>
                  )}
                </>,
              );
            })}
          </div>
        </details>
        {data && onAppend && (
          <button
            type="button"
            aria-label="追加文献"
            title="追加文献"
            className="icon sourceAdd"
            disabled={locked}
            onClick={() => pick(true)}
          >
            <BookPlus />
          </button>
        )}
      </div>
      {picking && data && onAppend && (
        <AppendSources
          data={data}
          listed={local}
          close={() => pick(false)}
          append={(ids) => {
            focusId.current = ids[0] || "";
            onAppend(ids);
            pick(false);
          }}
        />
      )}
      {children}
    </SourceContext.Provider>
  );
}

function refButton(links: Links, id: string, key: number) {
  return (
    <button
      type="button"
      key={key}
      className="sourceRef"
      aria-label={"定位检索资料 [" + id + "]"}
      title={links.byNumber.get(id)}
      onClick={() => links.locate(id)}
    >
      [{id}]
    </button>
  );
}
export function CitedText({ value }: { value: string }) {
  const links = useContext(SourceContext);
  if (!links) return value;
  // Older models may group IDs or prefix online hits with S.
  const grouped = value.replace(
    /(?:[\[【［]\s*(S?[1-9]\d*(?:\s*[,，、;；]\s*S?[1-9]\d*)+)\s*[\]】］]|编号\s*([1-9]\d*(?:\s*[,，、]\s*[1-9]\d*)+)(?![\d年]))/gi,
    (_raw, a, b) => {
      const ids = String(a || b).split(/\s*[,，、;；]\s*/);
      return ids.map((id) => "[" + id + "]").join("");
    },
  );
  return sourceFragments(grouped).map(({ id, label }, i) => {
    if (!id) return label;
    const key = id.startsWith("S")
      ? (links.onlineIds[Number(id.slice(1)) - 1] ?? "")
      : id;
    if (links.byNumber.has(key)) return refButton(links, key, i);
    return id.startsWith("S") ? "[" + id.slice(1) + "]" : label;
  });
}
export function SourceMark({
  source,
  index,
}: {
  source: string;
  index: number;
}) {
  const links = useContext(SourceContext);
  const id = links?.byURL.get(source);
  return links && id
    ? refButton(links, id, 0)
    : "[" + ((links?.byNumber.size || 0) + index + 1) + "]";
}
