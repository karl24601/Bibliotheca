import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { type Data, norm, ordinal, credits, primaryNames } from "./model";
import { Modal } from "./ui";
import type { Ref } from "./research";

type Props = {
  data: Data;
  listed: Ref[];
  close: () => void;
  append: (ids: string[]) => void;
};

const pageSize = 80;
export function AppendSources({ data, listed, close, append }: Props) {
  const [query, search] = useState("");
  const [selected, select] = useState(new Set<string>());
  const [limit, show] = useState(pageSize);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    field.current?.focus();
  }, []);
  const candidates = useMemo(() => {
    const already = new Set(listed.map((r) => r.id));
    const editions = data.works.flatMap((w) =>
      w.editions.filter((e) => !already.has(e.id)),
    );
    return editions.map((e) => ({
      id: e.id,
      title: e.title,
      line: [
        primaryNames(e),
        e.publisher,
        e.year,
        e.edition && ordinal(e.edition, e.language),
      ]
        .filter(Boolean)
        .join("・"),
      text: norm(
        [
          e.title,
          e.publisher,
          e.year,
          e.language,
          ...e.people.map((p) => p.name),
          ...credits(e.credit).map((p) => p.name),
        ].join(" "),
      ),
    }));
  }, [data.works, listed]);
  const found = useMemo(() => {
    const tokens = query.trim().split(/\s+/).map(norm).filter(Boolean);
    return tokens.length
      ? candidates.filter((row) => tokens.every((t) => row.text.includes(t)))
      : candidates;
  }, [candidates, query]);

  // Work on the complete filtered list, including editions not rendered yet.
  const allSelected =
    found.length > 0 && found.every(({ id }) => selected.has(id));
  function toggleAll() {
    const next = new Set(selected);
    for (const { id } of found) {
      if (allSelected) next.delete(id);
      else next.add(id);
    }
    select(next);
  }
  return (
    <Modal title="追加文献" close={close}>
      <div
        className="sourcePicker"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
      >
        <label className="inlineSearch">
          <Search />
          <input
            type="search"
            ref={field}
            aria-label="检索文献"
            placeholder="检索文献"
            value={query}
            onChange={(event) => {
              search(event.target.value);
              show(pageSize);
              if (list.current) list.current.scrollTop = 0;
            }}
          />
        </label>
        <div className="sourceChoices" ref={list}>
          {!found.length && (
            <p className="muted">
              {candidates.length ? "无匹配文献" : "暂无可追加文献"}
            </p>
          )}
          {found.slice(0, limit).map((row) => (
            <label key={row.id} className="sourceChoice">
              <input
                type="checkbox"
                checked={selected.has(row.id)}
                onChange={(event) => {
                  const next = new Set(selected);
                  if (event.target.checked) next.add(row.id);
                  else next.delete(row.id);
                  select(next);
                }}
              />
              <span className="word">
                <strong>{row.title}</strong>
                {row.line && <small className="muted">{row.line}</small>}
              </span>
            </label>
          ))}
          {found.length > limit && (
            <button
              type="button"
              className="link"
              onClick={() => show(limit + pageSize)}
            >
              加载更多
            </button>
          )}
        </div>
      </div>
      <footer>
        <button
          type="button"
          className="btn toggleSources"
          disabled={!found.length}
          onClick={toggleAll}
        >
          {allSelected ? "取消全选" : "全选"}
        </button>
        <button className="btn" type="button" onClick={close}>
          取消
        </button>
        <button
          className="btn primary"
          type="button"
          disabled={selected.size === 0}
          onClick={() => append([...selected])}
        >
          追加
        </button>
      </footer>
    </Modal>
  );
}
