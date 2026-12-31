import { FollowUp, SearchOptions, ResearchOptions } from "./followup";
import { ResearchResults } from "./references";
import {
  parseFeed,
  filterFeed,
  defaultFeedRules,
  type Candidate,
} from "./feeds";
import { feedText, limit } from "./feedCodec";
import { Suggest } from "./inputs";
import { authors, inside, label, loose, summary, domainOption } from "./model";

import type { SearchBatch } from "./evidence";
import { useState, useRef, useEffect, useMemo } from "react";
import {
  useAI,
  Connect,
  AISettings,
  Findings,
  ReportText,
  researchModes,
} from "./ai";
import { hasThinking, officialDeepSeek, apiKey } from "./completion";
import {
  progressText,
  snapshot,
  refreshLibraryRefs,
  appendLibraryRefs,
  mergeEvidence,
  includeFootnotes,
  type Ref,
  parseReport,
  analysisFormat,
  type Report,
  type FollowContext,
} from "./research";
import {
  RefreshCw,
  RotateCcw,
  Settings,
  Plus,
  Upload,
  Trash2,
  Rss,
  Sparkles,
  LoaderCircle,
} from "lucide-react";
import { type Work, type Data, type Edition, type Feed, norm } from "./model";
import { Modal, Empty } from "./ui";

type Props = {
  data: Data;
  save: (data: Data) => void;
  open: (w: Work, index?: number) => void;
  add: (e: Partial<Edition>, type?: string, topic?: string) => string;
  toast: (s: string) => void;
};
async function readFeed(f: Feed) {
  const xml = await window.desktop.service({ action: "feed", params: f });
  let title = "";
  const entries = parseFeed(xml, f.name, (value) => {
    title = value;
  });
  return { title, entries };
}
const detail = (err: any) =>
  String(err?.message || err)
    .replace(/^Error invoking remote method .*?: (?:\w*Error: )?/, "")
    .replace(/^Error: /, "");
export function Subscriptions({
  data,
  save,
  add,
  rememberTitles,
}: Props & { rememberTitles: (titles: Map<string, string>) => void }) {
  const [items, set] = useState<Candidate[]>([]),
    [name, label] = useState(""),
    [url, link] = useState(""),
    [busy, wait] = useState(false),
    [msg, note] = useState(""),
    [fresh, hide] = useState(true),
    [active, show] = useState("");

  const [all, raw] = useState<Candidate[]>([]),
    [rules, store] = useState(
      () => window.desktop.rssRules() ?? defaultFeedRules,
    ),
    [divider, divide] = useState(""),
    [draft, edit] = useState(""),
    [modal, config] = useState(false),
    [problem, warn] = useState(""),
    [checking, check] = useState(false);
  const keyOf = (e: { language?: string; title: string }) =>
    e.language + "|" + norm(e.title);
  const library = new Set(data.works.flatMap((w) => w.editions.map(keyOf)));
  const known = (v: Candidate) => library.has(keyOf(v));
  const seen = new Set<string>();
  const visible = items.filter((v) => {
    const key = keyOf(v);
    if (seen.has(key) || (fresh && known(v))) return false;
    seen.add(key);
    return true;
  });
  async function applyPattern() {
    check(true);
    warn("");
    try {
      const edited = { pattern: draft.trim(), split: divider.trim() };
      const next = await filterFeed(all, edited);
      window.desktop.rssRules(edited);
      store(edited);
      set(next);
      config(false);
    } catch (e) {
      warn(detail(e));
    } finally {
      check(false);
    }
  }
  async function receive(next: Candidate[]) {
    raw(next);
    try {
      set(await filterFeed(next, rules));
    } catch (e) {
      set([]);
      note(detail(e));
    }
  }
  async function refresh(feeds: Feed[], key = "") {
    wait(true);
    note("");
    show(key);
    try {
      const results = await Promise.allSettled(feeds.map(readFeed));
      const next = results.flatMap((r) =>
        r.status === "fulfilled" ? r.value.entries : [],
      );
      const titles = new Map<string, string>();
      results.forEach((r, i) => {
        if (r.status === "fulfilled" && !feeds[i].name && r.value.title)
          titles.set(feeds[i].url, r.value.title);
      });
      if (titles.size) rememberTitles(titles);
      const errors = results.flatMap((r, i) =>
        r.status === "rejected"
          ? [
              (feeds[i].name || new URL(feeds[i].url).hostname) +
                "・" +
                detail(r.reason),
            ]
          : [],
      );
      note(
        errors.length
          ? errors.join(" / ")
          : !next.length
            ? "该订阅源暂无可识别的条目。"
            : "",
      );
      await receive(next);
    } finally {
      wait(false);
    }
  }
  function subscribe() {
    try {
      const v = url.trim();
      const u = new URL(v.match(/^\[.*?\]\((https:\/\/[^)\s]+)\)$/i)?.[1] || v);
      if (u.protocol !== "https:" || u.username || u.password) throw 0;
      if (data.feeds.some((f) => f.url === u.href)) {
        note("该订阅源已存在。");
        return;
      }
      const f = { name: name.trim(), url: u.href };
      save({ ...data, feeds: [...data.feeds, f] });
      label("");
      link("");
      void refresh([f], f.url);
    } catch {
      note("请输入公开的 HTTPS 订阅地址。");
    }
  }
  return (
    <div className="toolgrid">
      <div className="card pad stack">
        <h3>订阅来源</h3>
        <div className="buttonlist">
          <button
            className={!active ? "on" : ""}
            onClick={() => refresh(data.feeds)}
            disabled={busy}
          >
            <Rss />
            全部订阅 ({data.feeds.length})
          </button>
          {data.feeds.map((f) => (
            <div key={f.url} className="between">
              <button
                disabled={busy}
                className={(active === f.url ? "on " : "") + "word"}
                onClick={() => refresh([f], f.url)}
              >
                {f.name || new URL(f.url).hostname}
              </button>
              <button
                className="icon"
                title="取消订阅"
                disabled={busy}
                onClick={() => {
                  const feeds = data.feeds.filter((v) => v !== f);
                  save({ ...data, feeds });
                  set([]);
                  raw([]);
                  show("");
                  note("");
                }}
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </div>
        <hr />
        <label>
          来源名称
          <input
            aria-label="来源名称"
            value={name}
            onChange={(e) => label(e.target.value)}
            placeholder="使用默认标题"
          />
        </label>
        <label>
          订阅地址
          <input
            type="url"
            value={url}
            onChange={(e) => link(e.target.value)}
            placeholder="https://…"
          />
        </label>
        <button
          className="btn primary"
          disabled={!url.trim() || busy}
          onClick={subscribe}
        >
          <Plus />
          添加订阅
        </button>
        <label className="btn row">
          <Upload />
          导入 RSS / Atom 文件
          <input
            hidden
            type="file"
            accept=".rss,.xml,.atom,.rdf"
            disabled={busy}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                wait(true);
                if (f.size > limit) throw Error("订阅源超过 12 MB");
                note("");
                await receive(
                  parseFeed(
                    feedText(new Uint8Array(await f.arrayBuffer())),
                    name,
                  ),
                );
                show("file");
              } catch (err: any) {
                note(err.message);
              }
              wait(false);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      <div className="card pad stack">
        <div className="between wrap">
          <h3>候选文献・{visible.length}</h3>
          <div className="row wrap">
            <button
              className="btn smallBtn"
              disabled={busy || !data.feeds.length}
              onClick={() => refresh(data.feeds)}
            >
              <RefreshCw className={busy ? "spin" : ""} />
              更新全部
            </button>
            <button
              className="btn smallBtn"
              disabled={busy}
              onClick={() => {
                edit(rules.pattern);
                divide(rules.split);
                warn("");
                config(true);
              }}
            >
              <Settings />
              识别设置
            </button>
          </div>
          {modal && (
            <Modal title="识别设置" close={() => !checking && config(false)}>
              <div className="body stack">
                <div className="stack feedRule">
                  <div className="between">
                    <h3>
                      <label htmlFor="feedSplit">分隔正则</label>
                    </h3>
                    <button
                      className="icon"
                      title="重置为默认"
                      aria-label="重置分隔正则为默认"
                      disabled={checking}
                      onClick={() => {
                        divide(defaultFeedRules.split);
                        warn("");
                      }}
                    >
                      <RotateCcw />
                    </button>
                  </div>
                  <textarea
                    id="feedSplit"
                    className="rssRegex"
                    rows={2}
                    spellCheck={false}
                    aria-label="分隔正则"
                    value={divider}
                    maxLength={512}
                    onChange={(e) => {
                      divide(e.target.value);
                      warn("");
                    }}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !e.nativeEvent.isComposing &&
                        !checking
                      ) {
                        e.preventDefault();
                        void applyPattern();
                      }
                    }}
                  />
                </div>
                <div className="stack feedRule">
                  <div className="between">
                    <h3>
                      <label htmlFor="feedPattern">保留正则</label>
                    </h3>
                    <button
                      className="icon"
                      title="重置为默认"
                      aria-label="重置保留正则为默认"
                      disabled={checking}
                      onClick={() => {
                        edit(defaultFeedRules.pattern);
                        warn("");
                      }}
                    >
                      <RotateCcw />
                    </button>
                  </div>
                  <textarea
                    id="feedPattern"
                    className="rssRegex"
                    rows={4}
                    aria-label="保留正则"
                    spellCheck={false}
                    value={draft}
                    maxLength={512}
                    onChange={(e) => {
                      edit(e.target.value);
                      warn("");
                    }}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !e.nativeEvent.isComposing &&
                        !checking
                      ) {
                        e.preventDefault();
                        void applyPattern();
                      }
                    }}
                  />
                </div>
                {problem && (
                  <span className="warn" role="alert">
                    {problem}
                  </span>
                )}
              </div>
              <footer>
                <button
                  className="btn"
                  onClick={() => {
                    edit("");
                    divide("");
                    warn("");
                  }}
                  disabled={checking}
                >
                  清空
                </button>
                <button
                  data-save=""
                  className="btn primary"
                  disabled={checking}
                  onClick={applyPattern}
                >
                  保存
                </button>
              </footer>
            </Modal>
          )}
        </div>
        <label className="row">
          <input
            type="checkbox"
            checked={fresh}
            onChange={(e) => hide(e.target.checked)}
          />
          隐藏已有文献
        </label>
        {msg && <div className="hint">{msg}</div>}
        {busy || !visible.length ? (
          <Empty
            title={
              busy
                ? "正在获取信息"
                : items.length && fresh
                  ? "候选文献均已入库"
                  : "暂无候选文献"
            }
          ></Empty>
        ) : (
          visible.map((v, i) => (
            <div className="toolrow" key={i}>
              <div className="stack" style={{ gap: 6, flex: "1 1 270px" }}>
                <h3>{v.title}</h3>
                <p>{summary(v, false)}</p>
                {v.link ? (
                  <a
                    className="small"
                    target="_blank"
                    rel="noreferrer"
                    href={v.link}
                  >
                    查看来源
                  </a>
                ) : null}
              </div>
              <button
                className="btn smallBtn"
                onClick={() => {
                  const {
                    title,
                    author,
                    year,
                    publisher,
                    language,
                    edition,
                    credit,
                  } = v;
                  add(
                    {
                      title,
                      author,
                      people: v.people,
                      year,
                      publisher,
                      language,
                      edition,
                      credit,
                    },
                    v.book ? "专著" : "论文",
                  );
                }}
              >
                <Plus />
                {known(v) ? "添加版本" : "核对并入库"}
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
function AnalysisProgress({
  live,
}: {
  live: { current: { text: string | null; start: number } };
}) {
  const [, draw] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => draw((v) => v + 1), 200);
    return () => clearInterval(timer);
  }, []);
  const { text, start } = live.current;
  const partial = text ? progressText(text) : "";
  return (
    <div className="card pad stack">
      <div className="between">
        <h3>
          {text === null ? "等待 AI 响应" : text ? "正在生成分析" : "AI 思考中"}
        </h3>
        <small className="muted">
          {Math.max(0, Math.floor((Date.now() - start) / 1000))} 秒
          {text ? " ・ " + text.length + " 字符" : ""}
        </small>
      </div>
      {partial && <ReportText value={partial} />}
    </div>
  );
}
export function Analysis({ data, open, save, toast, add }: Props) {
  const [context, remember] = useState<FollowContext | null>(null);
  const [answering, setAnswering] = useState(false);
  const config = useAI();
  const [settings, configure] = useState(false),
    [report, result] = useState<Report | null>(null),
    [reportTopic, rememberTopic] = useState(""),
    [error, warn] = useState("");
  const revision = useRef(0);
  const live = useRef<{ text: string | null; start: number }>({
    text: null,
    start: 0,
  });
  const [thinking, think] = useState(() => window.desktop.researchThinking());
  const { target: address, model: modelName } = config.state.current;
  const running = useRef("");
  const retry = useRef<{ key: string; evidence: SearchBatch } | null>(null);
  function cancelAnalysis() {
    if (running.current)
      void window.desktop
        .service({ action: "cancelAnalysis", params: { id: running.current } })
        .catch(() => {});
    running.current = "";
  }
  const official = officialDeepSeek(address);
  const [preferences, enable] = useState(() => ({
    catalog: window.desktop.researchOnline(),
    deepseek: window.desktop.researchOnline({ deepseek: true }),
    web: window.desktop.researchOnline({ web: true }),
  }));
  const catalogOption = official ? "deepseek" : "catalog";
  const catalog = preferences[catalogOption];
  const web = official && preferences.web;
  const online = catalog || web;
  function updateSearch(key: keyof typeof preferences, checked: boolean) {
    const enabled = window.desktop.researchOnline({
      web: key === "web",
      deepseek: key === "deepseek",
      enabled: checked,
    });
    enable((prev) => ({ ...prev, [key]: enabled }));
    clear();
  }
  const [manualIds, setManualIds] = useState<string[]>([]);
  const [fixed, freeze] = useState<Ref[] | null>(null);
  const [batch, retrieved] = useState<SearchBatch | null>(null);
  useEffect(() => {
    warn("");
  }, [config.state.current]);
  const [searching, searchStart] = useState(false);
  useEffect(
    () => () => {
      revision.current++;
      cancelAnalysis();
    },
    [],
  );
  const [type, mode] = useState(0),
    [topic, set] = useState(data.topics[0] || loose),
    [author, who] = useState(""),
    [choices, setChoices] = useState<{ forms: string[]; tags: string[] }[]>([
      { forms: [], tags: [] },
      { forms: [], tags: [] },
    ]),
    [ranges, rangesSet] = useState([
      ["", ""],
      ["", ""],
    ]),
    [msg, note] = useState(""),
    [busy, wait] = useState(false),
    [maximum, cap] = useState("100");
  const chosen = {
    forms: data.terms.forms.filter((v) => choices[type].forms.includes(v)),
    tags: data.terms.tags.filter((v) => choices[type].tags.includes(v)),
  };
  function selectOptions(key: keyof typeof chosen, values: string[]) {
    setChoices((prev) =>
      prev.map((row, i) => (i === type ? { ...row, [key]: values } : row)),
    );
    setManualIds([]);
    clear();
  }
  const [start, year] = ranges[type];
  const rangeLabel =
    start && year
      ? start + " – " + year
      : start
        ? start + " 年起"
        : year
          ? "截至 " + year + " 年"
          : "不限年份";
  function rangeChange(which: number, value: string) {
    rangesSet(
      ranges.map((row, i) =>
        i === type ? row.map((item, j) => (which === j ? value : item)) : row,
      ),
    );
    clear();
  }
  const valid =
    [start, year].every((s) => !s || (/^\d{4}$/.test(s) && Number(s) > 0)) &&
    (!start || !year || Number(start) <= Number(year));
  const pool = data.works;
  const records = authors(pool, data.aliases);
  const ids = new Set(
    records
      .filter((p) => p.names.some((n) => norm(n).includes(norm(author))))
      .map((p) => p.id),
  );
  const subset = pool
    .filter(
      (w) =>
        valid &&
        (!chosen.forms.length || chosen.forms.includes(w.type)) &&
        (!chosen.tags.length ||
          w.tags.some((tag) => chosen.tags.includes(tag))) &&
        (type ? !!author.trim() : inside(w.topic, topic)),
    )
    .map((w) => ({
      ...w,
      editions: w.editions.filter(
        (e) =>
          (!type || e.people.some((p) => ids.has(p.id))) &&
          (!(start || year) ||
            (!!Number(e.year) &&
              (!start || Number(e.year) >= Number(start)) &&
              (!year || Number(e.year) <= Number(year)))),
      ),
    }))
    .filter((w) => w.editions.length > 0);
  // Count both directions once without scanning the full list per record.
  const edges = new Map(subset.map((w) => [w.id, new Set<string>()]));
  for (const w of subset)
    for (const { to } of w.links) {
      if (!edges.has(to)) continue;
      edges.get(w.id)!.add(to);
      edges.get(to)!.add(w.id);
    }
  const scored = subset
    .map((w) => ({ work: w, refs: edges.get(w.id)!.size }))
    .sort((a, b) =>
      type
        ? +b.work.editions[0].year - +a.work.editions[0].year
        : b.refs - a.refs || b.work.editions.length - a.work.editions.length,
    )
    .slice(0, Number.isInteger(+maximum) && +maximum > 0 ? +maximum : 0);

  const preview = () =>
    appendLibraryRefs(snapshot(scored, data), null, manualIds, data);
  const refreshed = useMemo(
    () => fixed && refreshLibraryRefs(fixed, data),
    [fixed, data],
  );
  const visibleRefs = refreshed ?? preview();
  function appendLocal(ids: string[]) {
    if (busy || answering) return;
    const previous = context ? visibleRefs : preview();
    const updated = appendLibraryRefs(
      previous,
      context ? batch : null,
      ids,
      data,
    );
    if (updated.length === previous.length) return;
    retry.current = null;
    warn("");
    const included = updated.slice(previous.length).map((r) => r.id);
    setManualIds((current) => [...new Set([...current, ...included])]);
    if (context) {
      freeze(updated);
      remember({ ...context, 文献: updated.map((r) => r.input) });
    } else {
      freeze(null);
      retrieved(null);
    }
  }
  function clear() {
    if (busy) return;
    retry.current = null;
    if (!context) {
      freeze(null);
      retrieved(null);
    }
    warn("");
  }
  async function run() {
    if (busy || answering) return;
    const reuse = retry.current;
    const prompt = config.prompts.current[type];
    if (!prompt.trim()) {
      warn("请填写提示词");
      return;
    }
    const { target, model, token: rawKey, locked } = config.state.current;
    if (!target.trim() || !model.trim() || !rawKey.trim() || locked) {
      warn("请核对 API 配置");
      return;
    }
    let token;
    try {
      token = apiKey(rawKey);
    } catch (e) {
      warn(detail(e));
      return;
    }
    const refs = preview();
    if (!refs.length) {
      warn("请选择研究范围");
      return;
    }
    try {
      const u = new URL(target);
      if (u.protocol !== "https:" || u.username || u.password || u.hash)
        throw Error();
    } catch {
      warn("请使用 HTTPS 接口地址。");
      return;
    }
    const request = ++revision.current;
    retry.current = null;
    rememberTopic(topic);
    warn("");
    retrieved(null);
    note("");
    result(null);
    remember(null);
    live.current = { text: null, start: Date.now() };
    wait(true);
    const stop = window.desktop.onAnalysisProgress(({ id, text }) => {
      if (id === running.current) live.current.text = text;
    });
    try {
      freeze(refs);
      let evidence: SearchBatch | undefined;
      if (online) {
        const params = {
          catalog,
          scope: type ? author : data.catalog[topic]?.name || "",
          items: refs.map(({ input: v }) => ({
            title: v.标题,
            author: v.主要责任者[0]?.[0] || "",
            year: v.年份,
          })),
        };
        const key = JSON.stringify([params, web]);
        if (
          reuse?.key === key &&
          !reuse.evidence.failed.some((v) => /DeepSeek.*401/.test(v))
        )
          evidence = reuse.evidence;
        else {
          searchStart(true);
          running.current = crypto.randomUUID();
          evidence = (await window.desktop.service({
            action: "researchSearch",
            params: {
              ...params,
              id: running.current,
              web: web
                ? { target: target.trim(), token: token.trim() }
                : undefined,
            },
          })) as SearchBatch;
          searchStart(false);
        }
        if (request !== revision.current) return;
        evidence = mergeEvidence(refs.length, null, evidence).batch;
        retrieved(evidence);
        if (!evidence.sources.length) {
          warn("未能获取检索结果。");
          return;
        }
        retry.current = { key, evidence };
      }
      const input = {
        研究范围: type ? author : label(data.catalog, topic),
        出版时间: rangeLabel,
        ...(chosen.forms.length ? { 文献类型: chosen.forms } : {}),
        ...(chosen.tags.length ? { 标签: chosen.tags } : {}),
        文献: refs.map((x) => x.input),
        检索资料: evidence?.sources,
      };
      running.current = crypto.randomUUID();
      live.current.start = Date.now();
      const value = await window.desktop.service({
        action: "ai",
        params: {
          id: running.current,
          thinking,
          target: target.trim(),
          model: model.trim(),
          token: token.trim(),
          prompt,
          format: analysisFormat(!!type, online),
          input,
        },
      });
      if (request !== revision.current) return;
      if (typeof value !== "string" || !value.trim())
        throw Error("模型未返回分析内容。");
      const parsed = type
        ? null
        : parseReport(
            value,
            refs,
            data,
            window.desktop.nameRules().givenFirst,
            evidence?.sources,
          );
      retry.current = null;
      if (parsed) {
        result(parsed);
        if (!evidence && (parsed.suggestions.length || parsed.books.length)) {
          retrieved(
            includeFootnotes(refs.length, null, [
              ...parsed.suggestions.map((s) => ({
                title: s.ref.title,
                source: s.source,
              })),
              ...parsed.books.map((b) => ({
                title: b.edition.title,
                source: b.source,
              })),
            ]),
          );
        }
      } else if (type) note(value);
      else throw Error("未获得可核对的分析结果，请重新分析。");
      remember({ ...input, 原分析: parsed || value });
    } catch (e) {
      if (request === revision.current) warn("分析未完成。" + detail(e));
    } finally {
      stop();
      running.current = "";
      searchStart(false);
      wait(false);
    }
  }
  return (
    <div className="toolgrid">
      <div className="card pad stack">
        <div className="between">
          <h3>研究范围</h3>
          <button
            className="icon"
            aria-label="AI 设置"
            title="AI 设置"
            disabled={config.waiting || busy || answering}
            onClick={() => configure(true)}
          >
            <Settings />
          </button>
        </div>
        {settings && (
          <AISettings
            type={type}
            config={config}
            close={() => {
              configure(false);
              warn("");
            }}
          />
        )}
        <div className="tabs">
          {researchModes.map((t, i) => (
            <button
              key={i}
              className={type === i ? "on" : ""}
              onClick={() => {
                if (i !== type) setManualIds([]);
                mode(i);
                clear();
              }}
            >
              {t}
            </button>
          ))}
        </div>
        {!type ? (
          <label>
            知识领域
            <select
              value={topic}
              onChange={(e) => {
                setManualIds([]);
                set(e.target.value);
                clear();
              }}
            >
              {[...data.topics, loose].map((t) => (
                <option key={t} value={t}>
                  {domainOption(data.catalog, t)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <label>
              作者
              <Suggest
                label="作者"
                placeholder="检索作者"
                showAll
                value={author}
                options={[...new Set(records.flatMap((p) => p.names))]}
                update={(v) => {
                  setManualIds([]);
                  who(v);
                  clear();
                }}
              />
            </label>
          </>
        )}
        <div className="stack" style={{ gap: 8 }}>
          <div className="between">
            <span>出版时间</span>
            <button
              className="link muted"
              onClick={() => {
                rangesSet(ranges.map((r, i) => (i === type ? ["", ""] : r)));
                clear();
              }}
            >
              不限年份
            </button>
          </div>
          <div className="twocol">
            {["起始年份", "结束年份"].map((l, i) => (
              <label key={l}>
                {l}
                <input
                  type="number"
                  min="1"
                  max="9999"
                  placeholder="不限"
                  value={ranges[type][i]}
                  onChange={(e) => rangeChange(i, e.target.value)}
                />
              </label>
            ))}
          </div>
          {!valid && (
            <small className="warn">
              请填写有效的四位年份，起始年份不得晚于结束年份。
            </small>
          )}
        </div>
        {(
          [
            ["forms", "文献类型", "全部类型"],
            ["tags", "标签", "全部标签"],
          ] as const
        ).map(([key, label, all]) => {
          const selected = chosen[key];
          return (
            <ResearchOptions
              key={key}
              label={label}
              title={selected.join("、") || all}
              disabled={busy || answering}
            >
              <label className="row researchOption">
                <input
                  type="checkbox"
                  checked={!selected.length}
                  onChange={() => selectOptions(key, [])}
                />
                {all}
              </label>
              {data.terms[key].map((v) => (
                <label className="row researchOption" key={v}>
                  <input
                    type="checkbox"
                    checked={selected.includes(v)}
                    onChange={(e) =>
                      selectOptions(
                        key,
                        e.target.checked
                          ? [...selected, v]
                          : selected.filter((x) => x !== v),
                      )
                    }
                  />
                  {v}
                </label>
              ))}
            </ResearchOptions>
          );
        })}
        <label>
          数量上限
          <input
            type="number"
            min="1"
            step="1"
            aria-label="数量上限"
            value={maximum}
            onChange={(e) => {
              cap(e.target.value);
              clear();
            }}
          />
        </label>
        <hr />
        <Connect config={config} disabled={busy || answering} />
        <SearchOptions
          web={web}
          catalog={catalog}
          official={official}
          disabled={busy || answering || config.waiting}
          update={(key, enabled) =>
            updateSearch(key === "web" ? "web" : catalogOption, enabled)
          }
        />
        {hasThinking(address, modelName) && (
          <label className="row researchOption">
            <input
              type="checkbox"
              checked={thinking}
              disabled={busy || answering}
              onChange={(e) =>
                think(window.desktop.researchThinking(e.target.checked))
              }
            />
            深度思考
          </label>
        )}
        {error && (
          <div className="warn" role="alert">
            {error}
          </div>
        )}
        <button
          className="btn primary"
          disabled={answering || config.waiting}
          onClick={
            busy
              ? () => {
                  revision.current++;
                  cancelAnalysis();
                  warn("");
                }
              : run
          }
        >
          {busy ? <LoaderCircle className="spin" /> : <Sparkles />}
          {searching
            ? "停止检索"
            : busy
              ? "停止分析"
              : retry.current
                ? "重新分析"
                : "发送并分析"}
        </button>
      </div>
      <div className="stack">
        <ResearchResults
          batch={batch}
          local={visibleRefs}
          data={data}
          locked={busy || answering}
          onAppend={appendLocal}
          onRemove={
            !context && !busy
              ? (id) => {
                  setManualIds((prev) => prev.filter((k) => k !== id));
                  clear();
                }
              : undefined
          }
          empty={type && !author ? "请选择或输入作者" : "所选范围内暂无文献"}
          onOpen={(ref) => {
            const work = data.works.find((w) => w.id === ref.work);
            const index =
              work?.editions.findIndex((e) => e.id === ref.id) ?? -1;
            if (work && index >= 0) open(work, index);
            else toast("该版本已不存在");
          }}
        >
          {busy && !searching && <AnalysisProgress live={live} />}
          {context && (
            <FollowUp
              key={revision.current}
              context={{ ...context, 文献: visibleRefs.map((r) => r.input) }}
              refs={visibleRefs}
              save={save}
              toast={toast}
              batch={batch}
              web={web}
              catalog={catalog}
              onSearch={(next) => {
                retrieved(next);
                const sources = next.sources.filter(
                  (s) => s.数据源 !== "模型回答",
                );
                remember({
                  ...context,
                  检索资料: sources.length ? sources : undefined,
                });
              }}
              data={data}
              add={add}
              topic={
                report && data.topics.includes(reportTopic)
                  ? reportTopic
                  : loose
              }
              model={config.state.current}
              thinking={thinking}
              waiting={config.waiting}
              busy={answering}
              setBusy={setAnswering}
            >
              {report && (
                <Findings
                  key={revision.current}
                  report={report}
                  data={data}
                  add={add}
                  topic={
                    data.topics.includes(reportTopic) ? reportTopic : loose
                  }
                  save={save}
                  toast={toast}
                />
              )}
              {msg && <ReportText value={msg} />}
            </FollowUp>
          )}
        </ResearchResults>
      </div>
    </div>
  );
}
