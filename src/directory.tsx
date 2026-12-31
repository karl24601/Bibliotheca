import { Choice, LanguageChoice } from "./choice";
import { Search, LibraryBig } from "lucide-react";
import { uniq, parts, languageOptions, summary, domainOption } from "./model";
import { useState, useRef, useLayoutEffect, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Folder,
  Plus,
  SquarePen,
  Network,
  BookOpen,
  Trash2,
} from "lucide-react";
import {
  type Data,
  type Work,
  authors,
  counts,
  norm,
  children,
  inside,
  label,
  recode,
  domainMove,
  siblingPlan,
  removeDomain,
  parent,
  loose,
  ancestry,
} from "./model";
import { Modal, Empty } from "./ui";
type Props = {
  data: Data;
  save: (d: Data) => void;
  open: (w: Work) => void;
  q: string;
  focus: string;
  focusOn: (s: string) => void;
};
function Results({
  items,
  open,
}: {
  items: Work[];
  open: Props["open"];
  data: Data;
}) {
  return (
    <div>
      {items.map((w) => {
        const a = w.editions[0];
        return (
          <button className="dirItem" key={w.id} onClick={() => open(w)}>
            <BookOpen />
            <div>
              <b>{a.title}</b>
              <small>{summary(a, false)}</small>
            </div>
            <ChevronRight />
          </button>
        );
      })}
    </div>
  );
}
export function Authors({ data, q, open, save, focus, focusOn }: Props) {
  const people = authors(data.works, data.aliases);
  const [query, search] = useState(""),
    [bar, toggle] = useState(false),
    [languageChoice, languageFilter] = useState(""),
    [typeChoice, type] = useState(""),
    [field, domain] = useState("");
  const matches = people.filter((p) =>
    [q, query].every(
      (t) =>
        !norm(t) ||
        [...p.names, p.nation].some((n) => norm(n).includes(norm(t))),
    ),
  );
  const a = matches.find((x) => x.id === focus) || matches[0];
  const [editor, edit] = useState(false),
    [nation, country] = useState(""),
    [other, merge] = useState(""),
    [extra, write] = useState(""),
    [pool, setPool] = useState(data.countries);
  const form = data.terms.forms.includes(typeChoice) ? typeChoice : "";
  const language = data.terms.languages.includes(languageChoice)
    ? languageChoice
    : "";
  const listed =
    a?.works.filter(
      (w) =>
        (!language || w.editions[0].language === language) &&
        (!form || w.type === form) &&
        (!field || inside(w.topic, field)),
    ) || [];
  function clear() {
    languageFilter("");
    type("");
    domain("");
  }
  function update() {
    const id = a.id,
      aliases = { ...data.aliases };
    aliases[id] = uniq([...parts(extra), ...(data.aliases[other] || [])]);
    delete aliases[other];
    const works = data.works.map((w) => ({
      ...w,
      editions: w.editions.map((e) => ({
        ...e,
        people: e.people.map((p) =>
          p.id === id || p.id === other
            ? { ...p, id, nation, ...(other ? { detached: false } : {}) }
            : p,
        ),
      })),
    }));
    save({ ...data, countries: pool, aliases, works });
    edit(false);
    focusOn(id);
  }
  return (
    <div className="binder card authorIndex">
      <section>
        <div className="between">
          <h3>作者数量　{matches.length}</h3>
          <button
            className="icon"
            title="检索作者"
            onClick={() => {
              toggle(!bar);
              search("");
              clear();
            }}
          >
            <Search />
          </button>
        </div>
        {bar && (
          <div className="inlineSearch">
            <Search />
            <input
              autoFocus
              type="search"
              aria-label="检索作者名称"
              placeholder="检索作者"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                clear();
              }}
            />
          </div>
        )}
        <div className="between caption">
          <span>作者</span>
          <span>文献</span>
        </div>
        <div className="indexList">
          {matches.map((p) => (
            <button
              className={"authorRow " + (a === p ? "active" : "")}
              key={p.id}
              onClick={() => {
                clear();
                focusOn(p.id);
              }}
            >
              <span>{p.name}</span>
              <small>{p.works.length}</small>
            </button>
          ))}
        </div>
      </section>
      {!a ? (
        <Empty title={q || query ? "没有匹配的作者" : "暂无作者"} />
      ) : (
        <section key={a.id}>
          <div className="between">
            <h2>{a.name}</h2>
            <button
              className="btn smallBtn"
              onClick={() => {
                setPool(data.countries);
                country(a.nation);
                merge("");
                write((data.aliases[a.id] || []).join("、"));
                edit(true);
              }}
            >
              <SquarePen />
              编辑档案
            </button>
          </div>
          <div className="authorFacts">
            <span>作者国籍</span>
            <div>
              <span className="token">{a.nation || "未填写"}</span>
            </div>
            <span>其他名称</span>
            <div className="row wrap">
              {a.names.slice(1).map((n) => (
                <span className="token" key={n}>
                  {n}
                </span>
              ))}
              {a.names.length === 1 && "—"}
            </div>
          </div>
          <div className="between wrap">
            <h3>全部作品　{listed.length}</h3>
            <div className="row smallSelectors">
              <LanguageChoice
                label="作品语言"
                items={data.terms.languages}
                placeholder="全部语言"
                value={language}
                set={languageFilter}
                add={(v) =>
                  save({
                    ...data,
                    terms: {
                      ...data.terms,
                      languages: languageOptions([...data.terms.languages, v]),
                    },
                  })
                }
              />
              <select
                aria-label="文献类型"
                value={form}
                onChange={(e) => type(e.target.value)}
              >
                <option value="">全部类型</option>
                {data.terms.forms.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <select
                aria-label="作品知识领域"
                value={field}
                onChange={(e) => domain(e.target.value)}
              >
                <option value="">全部领域</option>
                {[...data.topics, loose]
                  .filter(
                    (c) =>
                      a.works.some((w) => inside(w.topic, c)) || c === field,
                  )
                  .map((c) => (
                    <option value={c} key={c}>
                      {domainOption(data.catalog, c)}
                    </option>
                  ))}
              </select>
            </div>
          </div>
          {listed.length ? (
            <Results items={listed} open={open} data={data} />
          ) : (
            <button className="btn" onClick={clear}>
              清除作品筛选
            </button>
          )}
        </section>
      )}
      {a && editor && (
        <Modal title="编辑作者档案" close={() => edit(false)}>
          <div className="body stack">
            <h3>{a.name}</h3>
            <div className="stack" style={{ gap: 6 }}>
              作者国籍
              <Choice
                kind="国籍"
                items={pool}
                value={nation}
                set={country}
                add={(v) => setPool(uniq([...pool, v]))}
                placeholder="未填写"
              />
            </div>
            <label>
              补充其他名称
              <input
                value={extra}
                onChange={(e) => write(e.target.value)}
                placeholder="多个名称用顿号分隔"
              />
            </label>
            <label>
              合并其他档案
              <select value={other} onChange={(e) => merge(e.target.value)}>
                <option value="">保持独立</option>
                {people
                  .filter((p) => p.id !== a.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
            {other && <p>请确认两份档案属于同一人。</p>}
          </div>
          <footer>
            <button className="btn" onClick={() => edit(false)}>
              取消
            </button>
            <button
              data-save={other ? undefined : ""}
              className="btn primary"
              onClick={update}
            >
              {other ? "确认合并" : "保存修改"}
            </button>
          </footer>
        </Modal>
      )}
    </div>
  );
}
type Edit = {
  old: string;
  base: string;
  leaf: string;
  name: string;
  note: string;
};
export function Domains({
  data,
  q,
  open,
  save,
  focus,
  focusOn,
  nav,
  add,
}: Omit<Props, "save"> & {
  save: (d: Data, move?: (code: string) => string) => void;
  nav: (i: number, t: string) => void;
  add: (t: string) => void;
}) {
  const { catalog, topics, works } = data,
    count = counts(works);
  const [expanded, expand] = useState<string[]>(() =>
      ancestry(focus).slice(0, -1),
    ),
    [after, insertAfter] = useState<string | null>(null),
    [deleting, confirm] = useState(""),
    [editing, set] = useState<Edit | null>(null),
    [error, say] = useState("");

  const found = [...topics, loose].filter((c) =>
    norm(label(catalog, c) + (catalog[c]?.note || "")).includes(norm(q)),
  );
  const selected = found.includes(focus) ? focus : found[0];
  const matches = works.filter((w) => inside(w.topic, selected));
  const slot = after !== null ? siblingPlan(data, after) : null;
  const field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (after === null) return;
    field.current?.focus({ preventScroll: true });
    field.current?.scrollIntoView({ block: "nearest" });
  }, [after]);
  function startSibling() {
    if (!selected || slot) return;
    const anchor = selected === loose ? children(data).at(-1) || "" : selected;
    focusOn(anchor || loose);
    expand(uniq([...expanded, ...ancestry(anchor).slice(0, -1)]));
    insertAfter(anchor);
  }
  function commit(input: HTMLInputElement) {
    if (!slot || input.dataset.done) return;
    input.dataset.done = "yes";
    if (input.value.trim()) {
      save(slot.insert(input.value), slot.map);
      expand(
        uniq([...expanded.map(slot.map), ...ancestry(slot.code).slice(0, -1)]),
      );
      focusOn(slot.code);
    }
    insertAfter(null);
  }
  function newRow(depth: number) {
    return (
      slot && (
        <div
          className="branch pendingBranch"
          style={{ paddingLeft: depth * 17 + 26 }}
        >
          <Folder />
          <span>{slot.code}</span>
          <input
            ref={field}
            aria-label="同级领域名称"
            onBlur={(e) => commit(e.currentTarget)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") {
                e.preventDefault();
                commit(e.currentTarget);
              }
              if (e.key === "Escape") {
                e.preventDefault();
                e.currentTarget.dataset.done = "yes";
                insertAfter(null);
              }
            }}
          />
        </div>
      )
    );
  }
  function erase() {
    const next = removeDomain(data, deleting);
    save(next);
    const rest = children(next, parent(deleting));
    const pos = children(data, parent(deleting)).indexOf(deleting);
    const key =
      rest[pos] || rest[pos - 1] || parent(deleting) || next.topics[0] || loose;
    expand(
      uniq([
        ...expanded.filter((k) => !!next.catalog[k]),
        ...ancestry(key).slice(0, -1),
      ]),
    );
    focusOn(key);
    confirm("");
  }
  function pick(t: string) {
    focusOn(t);
    expand([...new Set([...expanded, ...ancestry(t)])]);
  }
  function dialog(old = "", base = "") {
    set({
      old,
      base,
      leaf: old.split(".").at(-1) || "",
      name: catalog[old]?.name || "",
      note: catalog[old]?.note || "",
    });
    say("");
  }
  function tree(t: string, depth: number): ReactNode {
    const sub = children(data, t),
      display =
        slot && t !== loose
          ? slot.map(t) + "  " + catalog[t].name
          : label(catalog, t),
      isOpen = expanded.includes(t) && t !== after,
      Icon = isOpen ? FolderOpen : Folder;
    return (
      <div key={t}>
        <div
          className={"branch " + (t === selected ? "active" : "")}
          style={{ paddingLeft: depth * 17 + 3 }}
        >
          {!q && sub.length ? (
            <button
              className="fold"
              title={isOpen ? "折叠" : "展开"}
              onClick={() =>
                expand(
                  isOpen ? expanded.filter((x) => x !== t) : [...expanded, t],
                )
              }
            >
              {isOpen ? <ChevronDown /> : <ChevronRight />}
            </button>
          ) : (
            <span style={{ width: 20 }} />
          )}
          <button title={display} onClick={() => pick(t)}>
            <Icon />
            <span>{display}</span>
            <small>{count[t] || 0}</small>
          </button>
        </div>
        {!q && isOpen && sub.map((k) => tree(k, depth + 1))}
        {after === t && newRow(depth)}
      </div>
    );
  }
  return (
    <div className="binder card">
      <section>
        <div className="between">
          <h3>领域数量　{topics.length}</h3>
          <button
            className="link"
            disabled={!selected || !!slot}
            onClick={startSibling}
          >
            <Plus />
            同级领域
          </button>
        </div>
        {!q && (
          <div className="between folderBar">
            <button onClick={() => expand(topics)}>全部展开</button>
            <button onClick={() => expand([])}>全部折叠</button>
          </div>
        )}
        <div className="indexList">
          {after === "" && newRow(0)}
          {(q ? found : [...children(data), loose]).map((k) => tree(k, 0))}
        </div>
      </section>
      {!selected ? (
        <Empty title="没有匹配的领域" />
      ) : (
        <section key={selected}>
          <div className="crumb">
            {ancestry(selected).map((t) => (
              <button key={t} onClick={() => pick(t)}>
                {catalog[t]?.name || t}
              </button>
            ))}
          </div>
          <div className="between">
            <h2>{label(catalog, selected)}</h2>
            {selected !== loose && (
              <div className="row">
                <button
                  className="icon"
                  title="编辑领域"
                  onClick={() => dialog(selected, parent(selected))}
                >
                  <SquarePen />
                </button>
                <button
                  className="icon danger"
                  title="删除领域"
                  aria-label="删除领域"
                  onClick={() => confirm(selected)}
                >
                  <Trash2 />
                </button>
              </div>
            )}
          </div>
          <div className="facts">
            <span>{children(data, selected).length} 个子领域</span>
            <span>{count[selected] || 0} 部文献</span>
          </div>
          {catalog[selected]?.note && (
            <div className="scope">
              <b>分类说明</b>
              <p>{catalog[selected].note}</p>
            </div>
          )}
          <div className="row wrap">
            <button className="btn smallBtn" onClick={() => add(selected)}>
              <BookOpen />
              录入文献
            </button>
            <button className="btn smallBtn" onClick={() => nav(1, selected)}>
              <Network />
              查看导图
            </button>
            <button className="btn smallBtn" onClick={() => nav(0, selected)}>
              <LibraryBig /> 在文献总库中打开
            </button>
          </div>
          {!!children(data, selected).length && (
            <div className="subdirs">
              {children(data, selected).map((c) => (
                <button key={c} onClick={() => pick(c)}>
                  <Folder />
                  {label(catalog, c)}
                  <small>{count[c] || 0}</small>
                </button>
              ))}
            </div>
          )}
          <hr className="topicDivider" />
          {matches.length ? (
            <Results items={matches} data={data} open={open} />
          ) : (
            <p className="scope">这里还没有录入文献。</p>
          )}
        </section>
      )}
      {deleting && (
        <Modal title="删除领域" close={() => confirm("")}>
          <div className="body">
            <p className="word">
              将删除「{label(catalog, deleting)}」及其所有子领域。
              {count[deleting]
                ? "其中的 " + count[deleting] + " 部文献将移至「未归类」。"
                : ""}
              确定继续删除吗？
            </p>
          </div>
          <footer>
            <button className="btn" onClick={() => confirm("")}>
              取消
            </button>
            <button className="btn" onClick={erase}>
              确定
            </button>
          </footer>
        </Modal>
      )}
      {editing && (
        <Modal
          title={editing.old ? "编辑知识领域" : "添加知识领域"}
          close={() => set(null)}
        >
          <div className="body stack">
            <label>
              上级领域
              <select
                value={editing.base}
                onChange={(e) => set({ ...editing, base: e.target.value })}
              >
                <option value="">—</option>
                {topics
                  .filter((t) => !editing.old || !inside(t, editing.old))
                  .map((t) => (
                    <option key={t} value={t}>
                      {domainOption(catalog, t)}
                    </option>
                  ))}
              </select>
            </label>
            <div className="row">
              {editing.base && <span>{editing.base}.</span>}
              <label style={{ flex: 1 }}>
                本级编码
                <input
                  value={editing.leaf}
                  placeholder={editing.base ? "字母或数字" : "大写字母，如 K"}
                  onChange={(e) => set({ ...editing, leaf: e.target.value })}
                />
              </label>
              <label style={{ flex: 2 }}>
                领域名称
                <input
                  value={editing.name}
                  onChange={(e) => set({ ...editing, name: e.target.value })}
                />
              </label>
            </div>
            <label>
              分类说明
              <textarea
                rows={6}
                value={editing.note}
                onChange={(e) => set({ ...editing, note: e.target.value })}
              />
            </label>
            {error && <p className="warn">{error}</p>}
          </div>
          <footer>
            <div className="spacer" />
            <button className="btn" onClick={() => set(null)}>
              取消
            </button>
            <button
              data-save=""
              className="btn primary"
              onClick={() => {
                try {
                  const code = [editing.base, editing.leaf.trim()]
                    .filter(Boolean)
                    .join(".");
                  if (!/^[a-zA-Z0-9]+$/.test(editing.leaf.trim()))
                    throw Error("请填写本级编码，父级编码由系统自动添加。");
                  save(
                    recode(data, editing.old, code, editing.name, editing.note),
                    editing.old && editing.old !== code
                      ? domainMove(editing.old, code)
                      : undefined,
                  );
                  pick(code);
                  set(null);
                } catch (e: any) {
                  say(e.message);
                }
              }}
            >
              保存
            </button>
          </footer>
        </Modal>
      )}
    </div>
  );
}
