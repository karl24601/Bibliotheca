import { LanguageChoice } from "./choice";
import { useId, useLayoutEffect, useRef, useState } from "react";
import {
  Search,
  Check,
  Plus,
  Trash2,
  RotateCcw,
  X,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import {
  containsText,
  positiveInteger,
  editionPattern,
  ordinal,
  lang,
  unknown,
  relationLabel,
  roleLabel,
  roleKey,
  uniq,
  roleName,
  type RoleFormats,
  type EditionFormats,
  matchingAuthors,
  defaultRules,
  checkRules,
  type Profile,
  type NameRules,
} from "./model";
import { Modal } from "./ui";

// A number control can temporarily display signs, decimals and exponents even
// when its value is empty. Validate the complete edit, including pasted text.
export function IntegerInput({
  value,
  max = Number.MAX_SAFE_INTEGER,
  update,
  formatted,
  ...props
}: Omit<
  React.ComponentProps<"input">,
  "type" | "value" | "onChange" | "max"
> & {
  value: string;
  max?: number;
  update: (next: string) => void;
  formatted?: string;
}) {
  const digits = positiveInteger(value, max);
  return (
    <input
      {...props}
      type="text"
      inputMode="numeric"
      value={formatted ?? digits}
      onChange={(e) => {
        const raw = e.currentTarget.value;
        const next = positiveInteger(raw, max);
        if (!raw || next) update(next);
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        const step = e.key === "ArrowUp" ? 1 : -1;
        update(String(Math.min(max, Math.max(1, +digits + step))));
      }}
    />
  );
}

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
const optionNames = {
  countries: "国籍",
  languages: "语言",
  primaryRoles: "主要责任方式",
  roles: "其他责任方式",
  forms: "文献类型",
  tags: "标签",
  relations: "文献关联",
};
type Group = keyof typeof optionNames;
export type DetailOptions = Record<Group, string[]>;

export function DetailSettings({
  options,
  language,
  initial,
  close,
  save,
}: {
  options: DetailOptions;
  initial: NameRules;
  language: string;
  close: () => void;
  save: (
    rules: NameRules,
    next: DetailOptions,
    formats: EditionFormats,
    roles: RoleFormats,
  ) => void;
}) {
  const [deleting, confirmDelete] = useState("");
  const [lists, update] = useState(options);
  const [group, switchGroup] = useState<Group>("countries");
  const [drafts, write] = useState<Partial<Record<Group, string>>>({});
  const items = lists[group];
  const managingRoles = group === "primaryRoles" || group === "roles";
  const caption = (v: string) => (group === "roles" ? roleKey(v) : v);
  const allLanguages = lists.languages;
  const addLanguage = (v: string) =>
    update({ ...lists, languages: uniq([...allLanguages, v]) });
  const current = allLanguages.includes(lang(language))
    ? lang(language)
    : allLanguages[0] || "";
  const [locale, select] = useState(current),
    [formats, change] = useState<EditionFormats>(() =>
      window.desktop.editionFormats(),
    );
  const [roleLang, chooseLang] = useState(current),
    [roles, changeRoles] = useState<RoleFormats>(() =>
      window.desktop.roleFormats(),
    );
  const keys = uniq([...lists.primaryRoles, ...lists.roles.map(roleKey)]);
  const [selectedRole, chooseRole] = useState(keys[0]);
  const role = keys.includes(selectedRole) ? selectedRole : keys[0] || "";
  const entries = Object.hasOwn(roles, roleLang) ? roles[roleLang] : {};
  const pattern = Object.hasOwn(formats, locale)
    ? formats[locale]
    : editionPattern(locale, {});
  const [rules, edit] = useState(initial),
    [error, warn] = useState("");
  function withDrafts(groups: Group[]) {
    const result = { ...lists };
    for (const k of groups) {
      const text = drafts[k]?.trim();
      if (!text) continue;
      const value =
        k === "languages"
          ? lang(text)
          : k === "relations"
            ? relationLabel(text)
            : k === "roles"
              ? roleName(text)
              : text;
      if (
        value === "__create__" ||
        ((k === "roles" || k === "primaryRoles") &&
          (/[;；:：、]/.test(text) || text === "选择责任方式")) ||
        (k === "languages" && value === unknown) ||
        (k === "countries" && value === "选择国籍") ||
        (k === "relations" && value === "选择关联类型") ||
        (k === "languages" && value === "选择语言") ||
        (k === "forms" && ["选择类型", "选择文献类型"].includes(value))
      ) {
        switchGroup(k);
        warn("请填写有效的" + optionNames[k]);
        return;
      }
      result[k] = uniq([...result[k], value]);
    }
    return result;
  }
  function add() {
    const next = withDrafts([group]);
    if (!next) return;
    if (!allLanguages.length && next.languages.length) {
      select(next.languages[0]);
      chooseLang(next.languages[0]);
    }
    update(next);
    write({ ...drafts, [group]: "" });
    warn("");
  }
  function move(i: number, delta: number) {
    const next = items.slice();
    next.splice(i + delta, 0, ...next.splice(i, 1));
    update({ ...lists, [group]: next });
  }
  function remove(value: string) {
    const next = items.filter((v) => v !== value);
    if (group === "languages") {
      if (locale === value) select(next[0] || "");
      if (roleLang === value) chooseLang(next[0] || "");
    }
    update({ ...lists, [group]: next });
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
        {!!allLanguages.length && (
          <>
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
            {!!keys.length && (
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
            )}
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
                onChange={(e) =>
                  change({ ...formats, [locale]: e.target.value })
                }
              />
            </div>
          </>
        )}
        <h3 className="kindTitle">选项管理</h3>
        <div className="tabs">
          {(
            [
              "countries",
              "languages",
              "primaryRoles",
              "forms",
              "tags",
              "relations",
            ] as const
          ).map((k) => {
            const on = k === "primaryRoles" ? managingRoles : k === group;
            return (
              <button
                key={k}
                className={on ? "on" : ""}
                aria-pressed={on}
                onClick={() => {
                  if (!on) switchGroup(k);
                  warn("");
                }}
              >
                {k === "primaryRoles" ? "责任方式" : optionNames[k]}
              </button>
            );
          })}
        </div>
        {managingRoles && (
          <div className="switch roleSwitch">
            {(["primaryRoles", "roles"] as const).map((k) => (
              <button
                key={k}
                className={group === k ? "on" : ""}
                aria-pressed={group === k}
                onClick={() => {
                  switchGroup(k);
                  warn("");
                }}
              >
                {k === "primaryRoles" ? "主要责任者" : "其他责任者"}
              </button>
            ))}
          </div>
        )}
        <div className="row">
          <input
            aria-label={"新增" + optionNames[group]}
            placeholder={"新增" + optionNames[group]}
            maxLength={
              group === "relations" ? undefined : group === "tags" ? 60 : 48
            }
            value={drafts[group] || ""}
            onChange={(e) => {
              write({ ...drafts, [group]: e.target.value });
              warn("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                add();
              }
            }}
          />
          <button
            title={"新增" + optionNames[group]}
            disabled={!drafts[group]?.trim()}
            className="btn"
            onClick={add}
          >
            <Plus />
          </button>
        </div>
        <div className="optionList">
          {items.map((v, i) => (
            <div className="row" key={v}>
              <span>{caption(v)}</span>
              <button
                className="icon"
                title={"上移 " + caption(v)}
                disabled={!i}
                onClick={() => move(i, -1)}
              >
                <ChevronUp />
              </button>
              <button
                className="icon"
                title={"下移 " + caption(v)}
                disabled={i === items.length - 1}
                onClick={() => move(i, 1)}
              >
                <ChevronDown />
              </button>
              <button
                className="icon"
                aria-label={"删除 " + caption(v)}
                title={"删除 " + caption(v)}
                onClick={() =>
                  group === "relations" ? remove(v) : confirmDelete(v)
                }
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </div>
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
              const next = withDrafts(Object.keys(drafts) as Group[]);
              if (!next) return;
              save(
                rules,
                next,
                Object.fromEntries(
                  Object.entries(formats)
                    .map(([k, v]) => [k, v.trim()])
                    .filter(([, v]) => v),
                ),
                roles,
              );
            } catch {
              warn("设置保存失败");
            }
          }}
        >
          保存
        </button>
      </footer>
      {deleting && (
        <Modal
          title={"删除" + optionNames[group] + "「" + caption(deleting) + "」"}
          close={() => confirmDelete("")}
        >
          <div className="body">
            删除该选项后，相关条目中对应的选项将被清空。是否删除？
          </div>
          <footer>
            <button className="btn" onClick={() => confirmDelete("")}>
              取消
            </button>
            <button
              className="btn primary"
              onClick={() => {
                remove(deleting);
                confirmDelete("");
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
