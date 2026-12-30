import { LanguageChoice } from "./choice";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Search, Check, Plus, Trash2, RotateCcw, X } from "lucide-react";
import {
  containsText,
  editionPattern,
  ordinal,
  lang,
  languageOptions,
  roleLabel,
  roleKey,
  uniq,
  roleKeys,
  type RoleFormats,
  type EditionFormats,
  matchingAuthors,
  defaultRules,
  checkRules,
  type Profile,
  type NameRules,
} from "./model";
import { Modal } from "./ui";

// The native top layer keeps completions visible inside the scrolling detail table.
export function Suggest({
  value,
  options,
  label,
  placeholder,
  update,
  required = false,
  showAll = false,
  field,
}: {
  value: string;
  options: string[];
  label: string;
  placeholder?: string;
  required?: boolean;
  showAll?: boolean;
  field?: string;
  update: (value: string, input: HTMLInputElement, picked: boolean) => void;
}) {
  const id = useId(),
    input = useRef<HTMLInputElement>(null),
    panel = useRef<HTMLDivElement>(null);
  const [opened, show] = useState(false),
    [index, point] = useState(-1),
    [composition, compose] = useState<string | null>(null);
  const composing = useRef(false);
  const choices =
    opened && composition === null && (showAll || value.trim())
      ? options.filter((x) => containsText(x, value))
      : [];
  const active = !!choices.length;
  useLayoutEffect(() => {
    const menu = panel.current,
      el = input.current;
    if (!active || !menu || !el) return;
    function position() {
      if (!el || !menu) return;
      const r = el.getBoundingClientRect();
      const width = Math.min(innerWidth - 20, Math.max(210, r.width));
      const above =
        innerHeight - r.bottom < 160 && r.top > innerHeight - r.bottom;
      Object.assign(menu.style, {
        width: width + "px",
        left: Math.max(9, Math.min(innerWidth - width - 10, r.left)) + "px",
        top: above ? "auto" : r.bottom + 4 + "px",
        bottom: above ? innerHeight - r.top + 4 + "px" : "auto",
        maxHeight:
          Math.min(212, (above ? r.top : innerHeight - r.bottom) - 14) + "px",
      });
    }
    position();
    menu.showPopover();
    const scroll = (e: Event) => {
      if (e.target !== menu) position();
    };
    window.addEventListener("resize", position);
    document.addEventListener("scroll", scroll, true);
    return () => {
      if (menu.matches(":popover-open")) menu.hidePopover();
      window.removeEventListener("resize", position);
      document.removeEventListener("scroll", scroll, true);
    };
  }, [active]);
  useLayoutEffect(() => {
    const menu = panel.current;
    if (!menu || !active) return;
    if (index < 0) menu.scrollTop = 0;
    else menu.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index, active, value]);
  const pick = (s: string) => {
    show(false);
    point(-1);
    if (input.current) update(s, input.current, true);
  };
  function enter(el: HTMLInputElement) {
    point(-1);
    show(true);
    update(el.value, el, false);
  }
  return (
    <>
      <input
        ref={input}
        aria-label={label}
        role="combobox"
        aria-expanded={active}
        aria-controls={active ? id : undefined}
        aria-autocomplete="list"
        aria-activedescendant={
          active && index >= 0 ? id + "-" + index : undefined
        }
        data-name-input={field}
        autoComplete="off"
        required={required}
        value={composition ?? value}
        placeholder={placeholder ?? label}
        onCompositionStart={(e) => {
          composing.current = true;
          compose(e.currentTarget.value);
        }}
        onCompositionEnd={(e) => {
          composing.current = false;
          compose(null);
          enter(e.currentTarget);
        }}
        onChange={(e) => {
          if (composing.current) compose(e.target.value);
          else enter(e.currentTarget);
        }}
        onFocus={() => {
          show(true);
          point(-1);
        }}
        onClick={() => show(true)}
        onBlur={() => {
          show(false);
          point(-1);
        }}
        onKeyDown={(e) => {
          if (composing.current || e.nativeEvent.isComposing) return;
          if (e.key === "Escape" && active) {
            e.preventDefault();
            e.stopPropagation();
            show(false);
            point(-1);
          }
          if (!active) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            point(
              e.key === "ArrowDown"
                ? (index + 1) % choices.length
                : index <= 0
                  ? choices.length - 1
                  : index - 1,
            );
          }
          if (e.key === "Enter" && (index >= 0 || choices.length === 1)) {
            e.preventDefault();
            pick(choices[index < 0 ? 0 : index]);
          }
        }}
      />
      {active && (
        <div
          className="completions"
          id={id}
          ref={panel}
          popover="manual"
          role="listbox"
          onMouseDown={(e) => e.preventDefault()}
        >
          {choices.map((v, i) => (
            <div
              role="option"
              aria-selected={i === index}
              id={id + "-" + i}
              key={v}
              onClick={(e) => {
                e.preventDefault();
                pick(v);
              }}
            >
              {v}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
export function TagFilter({
  value,
  options,
  set,
}: {
  value: string;
  options: string[];
  set: (s: string) => void;
}) {
  const [text, write] = useState(value);
  return (
    <div className="tagFilter">
      <span>标签</span>
      <div className="tagQuery">
        <Search />
        <Suggest
          label="检索标签"
          placeholder="全部标签"
          showAll
          options={options}
          value={text}
          update={(s, _, picked) => {
            write(s);
            set(picked || options.includes(s) ? s : "");
          }}
        />
        {text && (
          <button
            type="button"
            title="清除标签筛选"
            className="icon"
            onClick={() => {
              write("");
              set("");
            }}
          >
            <X />
          </button>
        )}
      </div>
    </div>
  );
}

export function AuthorMatch({
  profiles,
  current,
  close,
  apply,
}: {
  profiles: Profile[];
  current: string;
  close: () => void;
  apply: (p?: Profile) => void;
}) {
  const [query, search] = useState(""),
    [selected, select] = useState(current);
  const rows = matchingAuthors(profiles, query).sort(
    (a, b) => Number(b.id === current) - Number(a.id === current),
  );
  const hit = rows.find((p) => p.id === selected);
  const unlink = !!current && hit?.id === current;
  return (
    <Modal title="作者匹配" close={close}>
      <div className="body stack matchBody">
        <div className="inlineSearch">
          <Search />
          <input
            type="search"
            aria-label="检索作者名称"
            placeholder="检索作者"
            value={query}
            autoFocus
            onChange={(e) => {
              search(e.target.value);
              select("");
            }}
          />
        </div>
        <div className="authorMatches" role="listbox" aria-label="作者">
          {rows.map((p) => (
            <button
              role="option"
              aria-selected={selected === p.id}
              key={p.id}
              onClick={() => select(p.id)}
              className="authorHit"
            >
              <span>{p.name}</span>
              {p.id === selected && <Check />}
            </button>
          ))}
          {!rows.length && <p className="muted">未找到作者</p>}
        </div>
      </div>
      <footer>
        <button className="btn" onClick={close}>
          取消
        </button>
        <button
          className={"btn " + (unlink ? "danger" : "primary")}
          disabled={!hit}
          onClick={() => apply(unlink ? undefined : hit)}
        >
          {unlink ? "取消匹配" : "匹配"}
        </button>
      </footer>
    </Modal>
  );
}
export function DetailSettings({
  languages,
  creditRoles,
  language,
  initial,
  types,
  close,
  save,
}: {
  languages: string[];
  creditRoles: string[];
  initial: NameRules;
  language: string;
  types: string[];
  close: () => void;
  save: (
    rules: NameRules,
    kinds: string[],
    formats: EditionFormats,
    roles: RoleFormats,
    languages: string[],
  ) => void;
}) {
  const [allLanguages, updateLanguages] = useState(() =>
    languageOptions(languages),
  );
  const addLanguage = (v: string) =>
    updateLanguages(languageOptions([...allLanguages, v]));
  const current = allLanguages.includes(lang(language))
    ? lang(language)
    : "中文";
  const [locale, select] = useState(current),
    [formats, change] = useState<EditionFormats>(() =>
      window.desktop.editionFormats(),
    );
  const [roleLang, chooseLang] = useState(current),
    [roles, changeRoles] = useState<RoleFormats>(() =>
      window.desktop.roleFormats(),
    );
  const keys = uniq([...roleKeys, ...creditRoles.map(roleKey)]);
  const [role, chooseRole] = useState(keys[0]);
  const entries = Object.hasOwn(roles, roleLang) ? roles[roleLang] : {};
  const pattern = Object.hasOwn(formats, locale)
    ? formats[locale]
    : editionPattern(locale, {});
  const [rules, edit] = useState(initial),
    [kinds, update] = useState(types),
    [text, write] = useState(""),
    [error, warn] = useState("");
  function add() {
    const k = text.trim();
    if (k && !kinds.includes(k)) update([...kinds, k]);
    write("");
  }
  return (
    <Modal title="文献设置" close={close}>
      <div className="body stack rulePanel">
        <h3>名称格式</h3>
        <label className="row">
          <input
            type="checkbox"
            aria-label="姓前名后改为名前姓后"
            checked={!!rules.givenFirst}
            onChange={(e) => edit({ ...rules, givenFirst: e.target.checked })}
          />
          “姓前名后”改为“名前姓后”
        </label>
        <div className="between kindTitle">
          <h3>姓名识别</h3>
          <button
            title="重置为默认"
            className="icon"
            onClick={() => {
              edit({ ...defaultRules, givenFirst: rules.givenFirst });
              warn("");
            }}
          >
            <RotateCcw />
          </button>
        </div>
        <label>
          字符判断
          <input
            aria-label="字符判断"
            value={rules.chars}
            onChange={(e) => edit({ ...rules, chars: e.target.value })}
          />
        </label>
        <div className="ruleCaption">正则判断</div>
        <div className="rulePatterns">
          {(["split", "protect"] as const).map((key, i) => (
            <label key={key}>
              {i ? "保留正则" : "分隔正则"}
              <input
                spellCheck={false}
                aria-label={i ? "保留正则" : "分隔正则"}
                value={rules[key]}
                onChange={(e) => {
                  edit({ ...rules, [key]: e.target.value });
                  warn("");
                }}
              />
            </label>
          ))}
        </div>
        <div className="between kindTitle">
          <h3>版次格式</h3>
          <div className="row">
            <small className="formatDemo">
              {["1", "2", "3"]
                .map((n) => ordinal(n, locale, formats))
                .join("・")}
            </small>
            <button
              className="icon"
              title="重置为默认"
              onClick={() => {
                const next = { ...formats };
                delete next[locale];
                change(next);
              }}
            >
              <RotateCcw />
            </button>
          </div>
        </div>
        <div className="rulePatterns">
          <LanguageChoice
            label="版次语言"
            value={locale}
            items={allLanguages}
            add={addLanguage}
            set={select}
          />
          <input
            aria-label="版次格式"
            maxLength={100}
            spellCheck={false}
            value={pattern}
            placeholder="{n}"
            onChange={(e) => change({ ...formats, [locale]: e.target.value })}
          />
        </div>
        <div className="between kindTitle">
          <h3>责任方式</h3>
          <button
            className="icon"
            title="重置为默认"
            onClick={() => {
              const copy = { ...roles };
              delete copy[roleLang];
              changeRoles(copy);
            }}
          >
            <RotateCcw />
          </button>
        </div>
        <div className="roleFormats">
          <LanguageChoice
            label="责任方式语言"
            value={roleLang}
            items={allLanguages}
            add={addLanguage}
            set={chooseLang}
          />
          <select
            aria-label="责任方式"
            value={role}
            onChange={(e) => chooseRole(e.target.value)}
          >
            {keys.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <input
            aria-label={"责任方式" + role}
            value={
              Object.hasOwn(entries, role)
                ? entries[role]
                : roleLabel(roleLang, role, {})
            }
            maxLength={52}
            placeholder={roleLabel(roleLang, role, {})}
            onChange={(e) =>
              changeRoles({
                ...roles,
                [roleLang]: { ...entries, [role]: e.target.value },
              })
            }
          />
        </div>
        <h3 className="kindTitle">关联类型</h3>
        <div className="row">
          <input
            aria-label="新增关联类型"
            value={text}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) add();
            }}
          />
          <button
            title="新增关联类型"
            disabled={!text.trim()}
            className="btn"
            onClick={add}
          >
            <Plus />
          </button>
        </div>
        {!!kinds.length && (
          <div className="row wrap kindChips">
            {kinds.map((k) => (
              <button
                key={k}
                title={"删除关联类型 " + k}
                className="btn smallBtn"
                onClick={() => update(kinds.filter((x) => x !== k))}
              >
                {k}
                <Trash2 />
              </button>
            ))}
          </div>
        )}
      </div>
      <footer>
        {error && (
          <span className="warn" role="alert">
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
              checkRules(rules);
            } catch {
              warn("正则表达式无效");
              return;
            }
            try {
              save(
                rules,
                text.trim() && !kinds.includes(text.trim())
                  ? [...kinds, text.trim()]
                  : kinds,
                Object.fromEntries(
                  Object.entries(formats)
                    .map(([k, v]) => [k, v.trim()])
                    .filter(([, v]) => v),
                ),
                roles,
                allLanguages,
              );
            } catch {
              warn("设置保存失败");
            }
          }}
        >
          保存
        </button>
      </footer>
    </Modal>
  );
}
