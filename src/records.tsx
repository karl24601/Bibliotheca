import { CitationSettings } from "./citationSettings";
import { targetURL, bookSource } from "./sources";
import {
  Suggest,
  AuthorMatch,
  DetailSettings,
  type DetailOptions,
} from "./inputs";
import { splitNames, findAuthor, type Profile, type NameRules } from "./model";
import { Choice, LanguageChoice } from "./choice";
import {
  newWork,
  optionRemoval,
  renumber,
  onlineEdition,
  newest,
  ordinal,
  setEditionFormats,
  setRoleFormats,
  type RoleFormats,
  detectLanguage,
  languageOptions,
  summary,
  hasDuplicate,
  unknown,
  type EditionFormats,
  creditText,
  credits,
  roles,
  types,
  roleKey,
  roleName,
  missing,
  uniq,
  lang,
  authors,
  person,
  volume,
  blank,
  label,
  trail,
  loose,
  locate,
  norm,
  codes,
  uid,
  supplementEdition,
  type Volume,
  type Person,
  type Data,
  type Work,
  type Edition,
} from "./model";
import { Modal, Favorite } from "./ui";
import { useState, useRef, useMemo, useEffect } from "react";
import {
  Plus,
  Search,
  Download,
  Trash2,
  LoaderCircle,
  Eye,
  EyeOff,
  Settings,
  FolderOpen,
  ChevronRight,
  X,
  Copy,
  ArrowUpRight,
  ArrowLeft,
  Minus,
} from "lucide-react";
import {
  api,
  csv,
  ris,
  markdownBooks,
  zotero,
  zoteroPath,
  readRecords,
  download,
  parseCitation,
} from "./transfer";
type Close = { close: () => void };
type WFn = (w: Work) => void;
const bits = (...a: any[]) => a.filter(Boolean).join("・");
type EditProps = Close & {
  staged?: boolean;
  initial: Work;
  index: number;
  data: Data;
  submit: (
    w: Work,
    target?: string,
    unlinked?: string[],
    opts?: Pick<Data, "countries" | "relations" | "terms">,
    reverse?: Record<string, string>,
    removed?: string[],
    editionId?: string,
  ) => void;
  formatsChanged: (
    change: string[] | Pick<Data, "countries" | "terms" | "relations">,
  ) => Data;
  star?: WFn;
  open?: (w: Work, index: number) => void;
  back?: () => void;
  author?: (id: string) => void;
  folder?: (t: string) => void;
  detach?: (id: string, language: string) => void;
  removeLast?: () => void;
  translate?: (kind: string) => void;
  exp?: () => void;
  local?: () => void;
};
function focusNext(el: HTMLInputElement, offset: number) {
  if (!offset) return;
  const box = el.closest(".bylines,.creditList");
  if (!box) return;
  const start = Array.from(
    box.querySelectorAll("input[data-name-input]"),
  ).indexOf(el);
  requestAnimationFrame(() => {
    const input = box.querySelectorAll<HTMLInputElement>(
      "input[data-name-input]",
    )[start + offset];
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  });
}
const emptyCredit = (options: string[]) => ({
  role: options.includes("译者") ? "译者" : "",
  name: "",
});
function CreditRows({
  rules,
  names,
  options,
  add,
  value,
  set,
}: {
  value: string;
  rules: NameRules;
  names: string[];
  options: string[];
  add: (v: string) => void;
  set: (s: string) => void;
}) {
  const rows = credits(value);
  const labels = uniq(options.map(roleKey));
  return (
    <div className="creditList">
      {rows.map((r, i) => (
        <div className="row" key={i}>
          <Suggest
            value={r.name}
            field="other"
            placeholder="姓名"
            label={r.role + "姓名"}
            options={names}
            update={(s, input, picked) => {
              const parts = picked ? [s] : splitNames(s, rules, true);
              const copy = rows.slice();
              copy.splice(i, 1, ...parts.map((name) => ({ ...r, name })));
              set(creditText(copy));
              focusNext(input, parts.length - 1);
            }}
          />
          <Choice
            kind="责任方式"
            items={labels}
            value={roleKey(r.role)}
            placeholder="选择责任方式"
            add={(v) => add(roleName(v))}
            set={(role) =>
              set(
                creditText(
                  rows.map((v, j) =>
                    j === i
                      ? {
                          ...v,
                          role:
                            options.find((k) => roleKey(k) === role) ??
                            roleName(role),
                        }
                      : v,
                  ),
                ),
              )
            }
          />
          <button
            className="icon"
            title="移除其他责任者"
            onClick={() => set(creditText(rows.filter((_, j) => j !== i)))}
          >
            <X />
          </button>
        </div>
      ))}
      <button
        className="link compactLink"
        onClick={() => set(creditText([...rows, emptyCredit(options)]))}
      >
        <Plus />
        添加其他责任者
      </button>
    </div>
  );
}
function NumberEntry({
  language,
  value,
  edit,
}: {
  value: string;
  edit: (s: string) => void;
  language: string;
}) {
  const [typing, set] = useState(false);
  return (
    <input
      aria-label="版次"
      className="numberEntry"
      inputMode="numeric"
      maxLength={typing ? 4 : undefined}
      value={typing ? value : ordinal(value, language)}
      placeholder="填写数字，如 2"
      onFocus={(e) => {
        set(true);
        const el = e.currentTarget;
        requestAnimationFrame(() => el.select());
      }}
      onBlur={() => set(false)}
      onChange={(x) => {
        const n = x.target.value
          .normalize("NFKC")
          .replace(/[^0-9]/g, "")
          .slice(0, 4);
        edit(n ? String(+n) : "");
      }}
    />
  );
}
export function Editor({
  staged = false,
  formatsChanged,
  initial,
  index,
  data,
  submit,
  close,
  author,
  folder,
  star,
  open,
  back,
  translate,
  local,
  exp,
  detach,
  removeLast,
}: EditProps) {
  const fresh = staged || !data.works.some((v) => v.id === initial.id);
  const first = initial.editions[0];
  const newEdition = (e: Edition) =>
    blank({
      edition: "1",
      title: e.title,
      people: e.people,
      language: e.language,
      series: e.series,
    });
  const [w, put] = useState<Work>(() =>
    index === -1
      ? { ...initial, editions: [...initial.editions, newEdition(first)] }
      : initial,
  );
  const [i, go] = useState(index < 0 ? initial.editions.length : index),
    [msg, say] = useState(""),
    [searching, lookup] = useState(false),
    [split, divide] = useState(false),
    [language, change] = useState(""),
    [target, merge] = useState(""),
    [terms, query] = useState(""),
    [kind, select] = useState("");
  const [countries, setCountries] = useState(data.countries),
    [relations, setRelations] = useState(() =>
      uniq([...data.relations, ...initial.links.map((l) => l.kind)]),
    ),
    [unlinked, unlink] = useState<string[]>([]),
    [reverse, relink] = useState<Record<string, string>>({});

  const [dict, setDict] = useState(data.terms),
    [adding, addLink] = useState(false),
    [manage, showKinds] = useState(false),
    [rules, setRules] = useState<NameRules>(() => window.desktop.nameRules()),
    [matching, match] = useState<number | null>(null),
    [deleting, confirmLast] = useState(false),
    [removed, removeKinds] = useState<string[]>([]),
    [reset, bump] = useState(0);
  const [autoLanguage, auto] = useState(
    fresh &&
      initial.editions.length === 1 &&
      (staged || !first.title) &&
      first.language === unknown,
  );
  const addTerm =
    (k: "forms" | "roles" | "languages" | "tags") => (v: string) =>
      setDict((d) => ({
        ...d,
        [k]: uniq([...d[k], k === "languages" ? lang(v) : v]),
      }));
  const newPerson = () =>
    person("", "", "", dict.primaryRoles.includes("著") ? "著" : "");
  const e = w.editions[i],
    people = e.people.length ? e.people : [newPerson()],
    all = useMemo(() => authors(data.works, data.aliases), [data]);
  const suggestions = useMemo(() => {
    const editions = data.works.flatMap((w) => w.editions);
    const books = editions.flatMap((e) => [e, ...e.volumes]);
    const names = all.flatMap((p) => p.names);
    const others = books.flatMap((v) => credits(v.credit).map((p) => p.name));
    return {
      main: uniq([...names, ...others]),
      other: uniq([...others, ...names]),
      publishers: uniq(books.map((x) => x.publisher)),
      series: uniq(editions.map((x) => x.series)),
    };
  }, [data, all]);
  const linked = (p: Person) =>
    p.detached ? undefined : all.find((x) => x.id === p.id);
  const candidates = (p: Person) =>
    p.detached ? all.filter((x) => x.id !== p.id) : all;
  function editName(
    n: number,
    value: string,
    input: HTMLInputElement,
    picked: boolean,
  ) {
    const p = people[n];
    const parts = picked ? [value] : splitNames(value, rules, true);
    const next = people.slice();
    next.splice(
      n,
      1,
      ...parts.map((name, i) => {
        if (!i && name === p.name && !picked) return p;
        const hit = findAuthor(candidates(p), name);
        const previous = !i ? linked(p) : undefined;
        const nation = i
          ? ""
          : previous?.nation && p.nation === previous.nation
            ? ""
            : p.nation;
        return person(name, hit?.nation || nation, hit?.id || "", p.role);
      }),
    );
    edit({ people: next });
    focusNext(input, parts.length - 1);
  }
  function applyMatch(profile?: Profile) {
    if (matching === null) return;
    const p = people[matching];
    const next = profile
      ? person(
          p.name.trim() || profile.name,
          profile.nation || p.nation,
          profile.id,
          p.role,
        )
      : { ...p, id: uid(), detached: true };
    edit({ people: people.map((v, n) => (n === matching ? next : v)) });
    match(null);
  }

  const others = data.works.filter((x) => x.id !== w.id);
  const same = (x: Work) => lang(x.editions[0].language) === lang(e.language);
  const incoming = others.filter(
    (x) => !unlinked.includes(x.id) && x.links.some((l) => l.to === w.id),
  );
  const peers = others.filter(same),
    hits = peers.filter((v) =>
      v.editions.some((z) => norm(z.title) === norm(e.title)),
    );
  const termsChanged = (
    ["languages", "forms", "primaryRoles", "roles", "tags"] as const
  ).some(
    (k) =>
      dict[k] !== data.terms[k] &&
      JSON.stringify(dict[k]) !== JSON.stringify(data.terms[k]),
  );
  const dirty =
    JSON.stringify({ ...w, star: initial.star }) !== JSON.stringify(initial) ||
    !!unlinked.length ||
    Object.keys(reverse).length > 0 ||
    JSON.stringify(countries) !== JSON.stringify(data.countries) ||
    termsChanged ||
    JSON.stringify(relations) !== JSON.stringify(data.relations) ||
    removed.length > 0;
  const changeCountry = (v: string) => setCountries(uniq([...countries, v]));
  const addKind = (v: string) => setRelations(uniq([...relations, v]));
  const patch = (p: Partial<Work>) => {
    put({ ...w, ...p });
    say("");
  };
  function changeTitle(title: string, publisher = e.publisher) {
    if (!autoLanguage || w.editions.length > 1)
      return edit({ title, publisher });
    const detected = detectLanguage(title, publisher);
    const language = dict.languages.includes(detected) ? detected : unknown;
    edit({
      title,
      publisher,
      language,
    });
  }
  function edit(v: Partial<Edition>, type?: string) {
    const a = { ...e, ...v };
    a.author = a.people
      .map((p) => p.name)
      .filter(Boolean)
      .join("、");
    patch({
      editions: w.editions.map((x, j) => (i === j ? a : x)),
      type: type || w.type,
    });
  }
  function setPerson(n: number, v: Partial<Person>) {
    const id = people[n].id;
    if (id && v.id === undefined && v.nation !== undefined) {
      patch({
        editions: w.editions.map((z) => ({
          ...z,
          people: z.people.map((p) =>
            p.id === id ? { ...p, nation: v.nation! } : p,
          ),
        })),
      });
      return;
    }
    edit({ people: people.map((p, j) => (n === j ? { ...p, ...v } : p)) });
  }
  function setVolume(n: number, v: Partial<Volume>) {
    edit({ volumes: e.volumes.map((p, j) => (n === j ? { ...p, ...v } : p)) });
  }
  function addVolume() {
    const a = e.volumes.length ? e.volumes : [volume(1)];
    edit({ volumes: renumber([...a, volume(a.length + 1)], e.volumes) });
  }
  function dropVolume(n: number) {
    const rest = renumber(
      e.volumes.filter((_, j) => n !== j),
      e.volumes,
    );
    const v = rest[0];
    edit({
      volumes:
        rest.length === 1 &&
        v.no === "全一册" &&
        !v.year &&
        !v.publisher &&
        !v.credit &&
        !v.title
          ? []
          : rest,
    });
  }
  function inherit() {
    edit({
      volumes: e.volumes.map((z) => ({
        ...z,
        title: z.title || e.title,
        publisher: z.publisher || e.publisher,
        year: z.year || e.year,
        credit: z.credit || e.credit,
      })),
    });
  }
  const editedNumbers = useRef(new Set<string>());
  function apply(v: Partial<Edition>, type?: string) {
    const isDraft = !data.works.some(
      (work) =>
        work.id === w.id &&
        work.editions.some((version) => version.id === e.id),
    );
    const canUseReportedNumber =
      isDraft &&
      !editedNumbers.current.has(e.id) &&
      (!initial.editions.some((z) => z.id === e.id) || !first.title);
    const next = supplementEdition(
      e,
      v,
      all,
      canUseReportedNumber,
      !!rules.givenFirst,
    );
    if (v.edition) editedNumbers.current.add(e.id);
    if (w.editions.length > 1) next.language = e.language;
    auto(false);
    setCountries(uniq([...countries, ...next.people.map((p) => p.nation)]));
    edit(next, fresh && !e.title && !e.author ? type : undefined);
    lookup(false);
  }
  function save() {
    const editions = w.editions.map((z) => ({
      ...z,
      title: z.title.trim(),
      year: z.year.trim(),
      language: lang(z.language),
      people: z.people
        .filter((p) => p.name.trim())
        .map((p) => {
          if (p.id || p.detached) return p;
          const hit = findAuthor(all, p.name);
          return hit ? { ...p, id: hit.id, nation: hit.nation || p.nation } : p;
        }),
    }));
    const error = missing([{ ...w, editions }]);
    if (error) return say(error);
    if (editions.some((z) => z.volumes.some((b) => !b.no.trim())))
      return say("请为每个分册填写卷号。");
    if (
      editions.some(
        (z) =>
          credits(z.credit).some((c) => !c.name.trim()) ||
          z.volumes.some((v) => credits(v.credit).some((c) => !c.name.trim())),
      )
    )
      return say("请填写其他责任者姓名，或移除空行。");
    if (new Set(editions.map((z) => z.language)).size !== 1)
      return say("一部文献中的所有版本须使用相同语言。");
    if (
      (target || editions.length > initial.editions.length) &&
      editions[0].language === "未识别语言"
    )
      return say("请先核对语言。");
    if (w.links.some((l) => !l.kind || !relations.includes(l.kind)))
      return say("请选择关联类型或移除该行。");
    if (target && !peers.some((v) => v.id === target))
      return say("请选择同语言文献。");
    submit(
      { ...w, editions, star: initial.star, sample: false },
      target || undefined,
      unlinked,
      { countries, relations, terms: dict },
      reverse,
      removed,
      e.id,
    );
  }
  const onClose = () => {
    if (fresh || !dirty) {
      close();
      return;
    }
    put(initial);
    tab(
      Math.max(
        0,
        initial.editions.findIndex((x) => x.id === e.id),
      ),
    );
    editedNumbers.current.clear();
    setCountries(data.countries);
    setRelations(data.relations);
    setDict(data.terms);
    unlink([]);
    relink({});
    select("");
    merge("");
    query("");
    removeKinds([]);
    addLink(false);
    showKinds(false);
    bump(reset + 1);
  };
  function tab(n: number) {
    go(n);
    divide(false);
    lookup(false);
    say("");
  }
  function applySettings(
    rules: NameRules,
    {
      countries: nextCountries,
      languages,
      forms,
      primaryRoles,
      roles: otherRoles,
      tags,
      relations: kinds,
    }: DetailOptions,
    formats: EditionFormats,
    roleFormats: RoleFormats,
  ) {
    const deleted = relations.filter((k) => !kinds.includes(k));
    const affected = data.works.reduce(
      (n, v) => n + v.links.filter((l) => deleted.includes(l.kind)).length,
      0,
    );
    if (
      affected &&
      !window.confirm("保存修改时一并移除 " + affected + " 条关联？")
    )
      return;
    setRules(window.desktop.nameRules(rules));
    setEditionFormats(window.desktop.editionFormats(formats));
    setRoleFormats(window.desktop.roleFormats(roleFormats));
    const next = {
      ...dict,
      languages,
      forms,
      primaryRoles,
      roles: otherRoles,
      tags,
    };
    const fixed = (items: string[], previous: string[], kept: string[]) =>
      items.filter((v) => kept.includes(v) || !previous.includes(v));
    if (otherRoles !== dict.roles)
      next.fixedRoles = fixed(otherRoles, dict.roles, dict.fixedRoles ?? roles);
    if (tags !== dict.tags)
      next.fixedTags = fixed(tags, dict.tags, dict.fixedTags ?? []);
    if (forms !== dict.forms)
      next.fixedForms = fixed(forms, dict.forms, dict.fixedForms ?? types);
    if (nextCountries !== countries)
      next.fixedCountries = fixed(
        nextCountries,
        countries,
        dict.fixedCountries ?? [],
      );
    const prefs = {
      countries: nextCountries,
      terms: next,
      // Deleting linked relations remains part of the outer record edit.
      relations: affected || removed.length ? data.relations : kinds,
    };
    const saved =
      nextCountries !== countries ||
      forms !== dict.forms ||
      primaryRoles !== dict.primaryRoles ||
      otherRoles !== dict.roles ||
      tags !== dict.tags ||
      languages !== dict.languages ||
      kinds !== relations
        ? formatsChanged(prefs)
        : undefined;
    const cleared =
      (w === initial && !fresh && saved?.works.find((x) => x.id === w.id)) ||
      optionRemoval({ countries, terms: dict }, prefs).clear(w);
    if (cleared.editions[i].language !== e.language) {
      merge("");
      auto(false);
    }
    setDict(next);
    setCountries(nextCountries);
    setRelations(kinds);
    if (deleted.includes(kind)) select("");
    if (affected)
      removeKinds(
        uniq([
          ...removed,
          ...deleted.filter((k) => data.relations.includes(k)),
        ]),
      );
    unlink(
      uniq([
        ...unlinked,
        ...incoming
          .filter((x) => deleted.includes(reverse[x.id] || incomingKind(x)))
          .map((x) => x.id),
      ]),
    );
    put(
      deleted.length
        ? {
            ...cleared,
            links: w.links.filter((l) => !deleted.includes(l.kind)),
          }
        : cleared,
    );
    showKinds(false);
  }
  const incomingKind = (x: Work) => x.links.find((l) => l.to === w.id)!.kind;
  return (
    <>
      <Modal
        wide
        title={staged ? "修改信息" : fresh ? "录入文献" : "文献详情"}
        close={onClose}
      >
        <div key={reset} className="body stack recordBody">
          <div className="between wrap versionSwitch">
            <div className="row wrap">
              {w.editions.map((v, n) => (
                <button
                  key={v.id}
                  className={"yearTab " + (n === i ? "selected" : "")}
                  onClick={() => tab(n)}
                >
                  {v.year ? v.year + " 版" : "版本待定"}
                  {w.editions.filter((x) => x.year === v.year).length > 1 &&
                    "・" + (ordinal(v.edition, v.language) || String(n + 1))}
                </button>
              ))}
              <button
                className="icon"
                title="添加新版本"
                aria-label="添加新版本"
                onClick={() => {
                  patch({ editions: [...w.editions, newEdition(e)] });
                  tab(w.editions.length);
                }}
              >
                <Plus />
              </button>
            </div>
            <div className="row">
              <button className="link" onClick={() => lookup(!searching)}>
                <Search />
                {searching ? "收起检索" : "网络检索"}
              </button>
              {star && <Favorite star={star} w={initial} />}
              <button
                className="icon"
                title="文献设置"
                aria-label="文献设置"
                onClick={() => showKinds(true)}
              >
                <Settings />
              </button>
            </div>
          </div>
          {searching && <Retriever seed={e.title} pick={apply} />}
          <label className="titleBox">
            标题<span className="required">*</span>
            <input
              aria-label="标题"
              required
              value={e.title}
              placeholder="填写标题"
              onChange={(x) => changeTitle(x.target.value)}
            />
          </label>
          <div className="bylines">
            <div className="linePerson captions">
              <span>
                主要责任者<em>*</em>
              </span>
              <span>责任方式</span>
              <span>国籍</span>
              <span>作者匹配</span>
            </div>
            {people.map((p, n) => (
              <div className="linePerson" key={n}>
                <div className="authorName">
                  <Suggest
                    label="主要责任者"
                    field="main"
                    required={n === 0}
                    options={suggestions.main}
                    value={p.name}
                    update={(s, el, picked) => editName(n, s, el, picked)}
                  />
                </div>
                <select
                  className="primaryRole"
                  aria-label="主要责任方式"
                  value={p.role}
                  onChange={(x) => setPerson(n, { role: x.target.value })}
                >
                  {!p.role && (
                    <option hidden disabled value="">
                      选择责任方式
                    </option>
                  )}
                  {dict.primaryRoles.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                  {p.role && !dict.primaryRoles.includes(p.role) && (
                    <option>{p.role}</option>
                  )}
                </select>
                <Choice
                  kind="国家"
                  items={countries}
                  set={(nation) => {
                    setPerson(n, { nation });
                  }}
                  value={p.nation}
                  add={changeCountry}
                  placeholder="选择国籍"
                />
                <div className="matchCell">
                  <button
                    type="button"
                    className={"authorLookup " + (linked(p) ? "bound" : "")}
                    aria-label="作者匹配"
                    title={linked(p)?.name || "作者匹配"}
                    onClick={() => match(n)}
                  >
                    <Search />
                    <span>{linked(p)?.name || "检索作者"}</span>
                  </button>
                  {author && linked(p) && !dirty && (
                    <button
                      type="button"
                      title="查看作者全部作品"
                      className="icon"
                      onClick={() => author(p.id)}
                    >
                      <ArrowUpRight />
                    </button>
                  )}
                </div>
                <button
                  className="icon"
                  aria-label="移除主要责任者"
                  onClick={() =>
                    edit({ people: people.filter((_, j) => j !== n) })
                  }
                >
                  <X />
                </button>
              </div>
            ))}
            <button
              className="link compactLink"
              onClick={() =>
                edit({
                  people: [...people, newPerson()],
                })
              }
            >
              <Plus />
              添加主要责任者
            </button>
          </div>
          <div className="between">
            <div className="row">
              <h3>详细信息</h3>
              {e.source && !!targetURL(e.source) && (
                <a href={e.source} target="_blank" rel="noreferrer">
                  来源 ↗
                </a>
              )}
            </div>
            {!e.credit && (
              <button
                className="link compactLink"
                onClick={() =>
                  edit({ credit: creditText([emptyCredit(dict.roles)]) })
                }
              >
                <Plus />
                添加其他责任者
              </button>
            )}
          </div>
          <div className="metaTable">
            <table>
              <tbody>
                {!!e.credit && (
                  <tr>
                    <th>其他责任者</th>
                    <td colSpan={3}>
                      <CreditRows
                        rules={rules}
                        names={suggestions.other}
                        options={dict.roles}
                        add={addTerm("roles")}
                        value={e.credit}
                        set={(credit) => edit({ credit })}
                      />
                    </td>
                  </tr>
                )}
                <tr>
                  <th>语言</th>
                  <td>
                    <LanguageChoice
                      items={dict.languages}
                      value={e.language}
                      add={addTerm("languages")}
                      set={(v) => {
                        merge("");
                        auto(false);
                        patch({
                          editions: w.editions.map((z) => ({
                            ...z,
                            language: lang(v),
                          })),
                        });
                      }}
                    />
                  </td>
                  <th>文献类型</th>
                  <td>
                    <Choice
                      kind="类型"
                      label="文献类型"
                      placeholder="选择文献类型"
                      items={dict.forms}
                      add={addTerm("forms")}
                      value={w.type}
                      set={(type) => patch({ type })}
                    />
                  </td>
                </tr>
                <tr>
                  <th>版次</th>
                  <td>
                    <NumberEntry
                      language={e.language}
                      key={e.id}
                      value={e.edition}
                      edit={(edition) => {
                        editedNumbers.current.add(e.id);
                        edit({ edition });
                      }}
                    />
                  </td>
                  <th>册数</th>
                  <td>
                    <div className="stepper">
                      <button
                        title="减少分册"
                        disabled={!e.volumes.length}
                        onClick={() => dropVolume(e.volumes.length - 1)}
                      >
                        <Minus />
                      </button>
                      <span>{e.volumes.length || 1}</span>
                      <button title="添加分册" onClick={addVolume}>
                        <Plus />
                      </button>
                    </div>
                  </td>
                </tr>
                <tr>
                  <th>
                    年份<em>*</em>
                  </th>
                  <td>
                    <input
                      aria-label="年份"
                      placeholder="填写出版年"
                      inputMode="numeric"
                      value={e.year}
                      required
                      maxLength={4}
                      onChange={(x) =>
                        edit({
                          year: x.target.value.replace(/\D/g, "").slice(0, 4),
                        })
                      }
                    />
                  </td>
                  <th>出版社</th>
                  <td>
                    <Suggest
                      label="出版社"
                      placeholder="填写出版社"
                      value={e.publisher}
                      options={suggestions.publishers}
                      update={(publisher) => changeTitle(e.title, publisher)}
                    />
                  </td>
                </tr>{" "}
                <tr>
                  <th>丛书</th>
                  <td colSpan={3}>
                    <Suggest
                      label="丛书"
                      placeholder="填写丛书名称"
                      value={e.series}
                      options={suggestions.series}
                      update={(series) => edit({ series })}
                    />
                  </td>
                </tr>
                <tr>
                  <th>标签</th>
                  <td colSpan={3}>
                    <Tags
                      tags={w.tags}
                      options={dict.tags}
                      set={(tags) => patch({ tags })}
                    />
                  </td>
                </tr>
                <tr>
                  <th>知识领域</th>
                  <td colSpan={3}>
                    <div className="row">
                      <Topic
                        t={w.topic}
                        data={data}
                        set={(topic) => patch({ topic })}
                      />
                      {folder && !dirty && (
                        <button
                          className="icon"
                          title="查看知识领域"
                          onClick={() => folder(w.topic)}
                        >
                          <ArrowUpRight />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="volHead row">
            <b>分册</b>
            <button
              className="btn smallBtn inherit"
              disabled={!e.volumes.length}
              onClick={inherit}
            >
              <Copy />
              沿用信息
            </button>
            <div className="spacer" />
            <button className="link compactLink" onClick={addVolume}>
              <Plus />
              添加分册
            </button>
          </div>
          {e.volumes.map((v, n) => (
            <div className="sheet" key={v.id}>
              <div className="formgrid volumeFields">
                {(
                  [
                    ["no", "卷号"],
                    ["title", "标题"],
                    ["year", "年份"],
                    ["publisher", "出版社"],
                  ] as const
                ).map(([k, l]) => (
                  <label key={k}>
                    {l}
                    {k === "publisher" ? (
                      <Suggest
                        label="分册出版社"
                        value={v.publisher}
                        options={suggestions.publishers}
                        update={(publisher) => setVolume(n, { publisher })}
                      />
                    ) : (
                      <input
                        value={v[k]}
                        onChange={(x) => setVolume(n, { [k]: x.target.value })}
                        aria-label={"分册" + l}
                      />
                    )}
                  </label>
                ))}
                <button
                  className="icon"
                  title="移除此册"
                  onClick={() => dropVolume(n)}
                >
                  <X />
                </button>
              </div>
              <CreditRows
                rules={rules}
                names={suggestions.other}
                options={dict.roles}
                add={addTerm("roles")}
                value={v.credit}
                set={(credit) => setVolume(n, { credit })}
              />
            </div>
          ))}
          {fresh && !staged && peers.length > 0 && (
            <label>
              归入已有文献 {hits.length ? "・发现同名文献，请核对内容" : ""}
              <select value={target} onChange={(x) => merge(x.target.value)}>
                <option value="">单独建立文献</option>
                {[...hits, ...peers.filter((x) => !hits.includes(x))].map(
                  (x) => (
                    <option key={x.id} value={x.id}>
                      {bits(
                        x.editions[0].title,
                        x.editions[0].author,
                        x.editions[0].year,
                      )}
                    </option>
                  ),
                )}
              </select>
            </label>
          )}
          <div className="between">
            <h3>关联文献</h3>
            <div className="row">
              <button
                className="link compactLink"
                onClick={() => {
                  addLink(!adding);
                  select("");
                  query("");
                }}
              >
                {adding ? <X /> : <Plus />}
                {adding ? "收起" : "新建关联"}
              </button>
            </div>
          </div>
          {incoming.map((x) => (
            <div className="relatedRow" key={x.id}>
              <Choice
                kind="关联类型"
                items={relations}
                value={reverse[x.id] || incomingKind(x)}
                set={(k) => {
                  const copy = { ...reverse };
                  if (k === incomingKind(x)) delete copy[x.id];
                  else copy[x.id] = k;
                  relink(copy);
                }}
                add={addKind}
              />
              <button
                className="link"
                disabled={!open || dirty}
                onClick={() => open?.(x, i)}
              >
                {x.editions[0].title}
                <small>{summary(x.editions[0], false)}</small>
                <ChevronRight />
              </button>
              <button
                className="icon"
                title="移除关联"
                onClick={() => unlink([...unlinked, x.id])}
              >
                <X />
              </button>
            </div>
          ))}
          {w.links.map((l, n) => {
            const x = others.find((y) => y.id === l.to);
            return (
              <div key={l.to} className="relatedRow">
                <Choice
                  kind="关联类型"
                  items={relations}
                  value={l.kind}
                  set={(k) =>
                    patch({
                      links: w.links.map((a, j) =>
                        j === n ? { ...a, kind: k } : a,
                      ),
                    })
                  }
                  add={addKind}
                />
                <button
                  className="link"
                  disabled={!x || !open || dirty}
                  onClick={() => x && open?.(x, i)}
                >
                  {x?.editions[0].title}
                  <small>{summary(x?.editions[0], false)}</small>
                  <ChevronRight />
                </button>
                <button
                  className="icon"
                  title="移除关联"
                  onClick={() =>
                    patch({ links: w.links.filter((_, j) => j !== n) })
                  }
                >
                  <X />
                </button>
              </div>
            );
          })}
          {adding && (
            <div className="linkMaker">
              <div className="formgrid related">
                <Choice
                  kind="关联类型"
                  value={kind}
                  placeholder="选择关联类型"
                  items={relations}
                  set={select}
                  add={addKind}
                />
                <input
                  placeholder="筛选标题"
                  value={terms}
                  onChange={(x) => query(x.target.value)}
                />
                <select
                  aria-label="添加关联文献"
                  disabled={!kind}
                  value=""
                  onChange={(x) => {
                    if (x.target.value && kind) {
                      patch({
                        links: [...w.links, { kind, to: x.target.value }],
                      });
                      addLink(false);
                      select("");
                      query("");
                    }
                  }}
                >
                  <option value="" disabled hidden>
                    选择已有文献
                  </option>
                  {others
                    .filter(
                      (x) =>
                        x.id !== target &&
                        !incoming.includes(x) &&
                        !w.links.some((l) => l.to === x.id) &&
                        x.editions.some((v) =>
                          norm(v.title + " " + v.author).includes(norm(terms)),
                        ),
                    )
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {bits(
                          x.editions[0].title,
                          x.editions[0].author,
                          x.editions[0].year,
                        )}
                      </option>
                    ))}
                </select>
              </div>
              {translate && (
                <button
                  className="link compactLink"
                  disabled={
                    !kind ||
                    JSON.stringify(w) !== JSON.stringify(initial) ||
                    !!removed.length ||
                    !!unlinked.length ||
                    !!Object.keys(reverse).length ||
                    termsChanged
                  }
                  onClick={() => translate(kind)}
                >
                  <Plus />
                  录入一部新文献并关联
                </button>
              )}
            </div>
          )}
          <label>
            备注
            <textarea
              value={w.note}
              onChange={(x) => patch({ note: x.target.value })}
            />
          </label>
        </div>
        <footer>
          <>
            {!fresh && removeLast && (
              <button
                className="icon danger"
                title="删除该版本"
                aria-label="删除该版本"
                onClick={() => {
                  if (w.editions.length === 1) {
                    confirmLast(true);
                    return;
                  }
                  const editions = w.editions.filter((z) => z.id !== e.id);
                  patch({ editions });
                  tab(Math.min(i, editions.length - 1));
                }}
              >
                <Trash2 />
              </button>
            )}
            {back && (
              <button
                type="button"
                className="icon"
                title="返回上一部文献"
                aria-label="返回上一部文献"
                onClick={() => {
                  if (
                    !dirty ||
                    window.confirm("放弃尚未保存的修改并返回上一部文献？")
                  )
                    back();
                }}
              >
                <ArrowLeft />
              </button>
            )}
            {!fresh && dirty && <div className="spacer" />}
            {msg && (
              <span className="warn" role="alert">
                {msg}
              </span>
            )}
            {!fresh && !dirty && (
              <>
                <div className="spacer" />
                {local && (
                  <button className="btn" onClick={local}>
                    <FolderOpen />
                    本地文件
                  </button>
                )}
                {detach && w.editions.length > 1 && (
                  <button
                    className="btn"
                    onClick={() => {
                      change(e.language);
                      divide(true);
                    }}
                  >
                    拆分
                  </button>
                )}
                {exp && (
                  <button className="btn" onClick={exp}>
                    导出
                  </button>
                )}
              </>
            )}
            {(dirty || fresh) && (
              <button className="btn" onClick={onClose}>
                取消
              </button>
            )}
            {(dirty || fresh) && (
              <button data-save="" className="btn primary" onClick={save}>
                {staged ? "保存" : fresh ? "保存文献" : "保存修改"}
              </button>
            )}
          </>
        </footer>
      </Modal>
      {deleting && removeLast && (
        <Modal title="删除文献" close={() => confirmLast(false)}>
          <div className="body">
            <p className="word">
              这是《{e.title.trim() || initial.editions[0].title}
              》的最后一个版本。是否删除该文献？
            </p>
          </div>
          <footer>
            <button className="btn" onClick={() => confirmLast(false)}>
              取消
            </button>
            <button className="btn destructive" onClick={removeLast}>
              确认删除
            </button>
          </footer>
        </Modal>
      )}
      {matching !== null && (
        <AuthorMatch
          profiles={candidates(people[matching])}
          current={linked(people[matching])?.id || ""}
          close={() => match(null)}
          apply={applyMatch}
        />
      )}
      {manage && (
        <DetailSettings
          options={{
            languages: dict.languages,
            countries,
            forms: dict.forms,
            roles: dict.roles,
            primaryRoles: dict.primaryRoles,
            tags: dict.tags,
            relations,
          }}
          language={e.language}
          initial={rules}
          close={() => showKinds(false)}
          save={applySettings}
        />
      )}
      {split && detach && (
        <Modal title="拆分" close={() => divide(false)}>
          <div className="body stack">
            <b>{summary(e)}</b>
            <LanguageChoice
              label="拆分后的语言"
              items={dict.languages}
              value={language}
              add={(v) => {
                addTerm("languages")(v);
                formatsChanged(languageOptions([...dict.languages, v]));
              }}
              set={change}
            />
          </div>
          <footer>
            <button className="btn" onClick={() => divide(false)}>
              取消
            </button>
            <button
              className="btn primary"
              disabled={!language.trim()}
              onClick={() => detach(e.id, language)}
            >
              确认拆分
            </button>
          </footer>
        </Modal>
      )}
    </>
  );
}

type ChooseRecord = (e: Partial<Edition>, type?: string) => void;
function Retriever({ pick, seed = "" }: { pick: ChooseRecord; seed?: string }) {
  const engines = [
    "douban",
    "duxiu",
    "worldcat",
    "crossref",
    "goodreads",
    "openlibrary",
    "citation",
  ];
  const [mode, set] = useState(0),
    [settings, configure] = useState(false),
    [q, query] = useState(seed),
    [busy, wait] = useState(false),
    [msg, say] = useState(""),
    [hits, results] = useState<Partial<Edition>[]>([]);
  const source = engines[mode];
  const box = useRef<HTMLDivElement>(null);
  const normalizeRows = (rows: Partial<Edition>[]) => {
    const preference = window.desktop.nameRules().givenFirst;
    return rows.map((v) => onlineEdition(v, preference));
  };
  async function chooseHit(hit: Partial<Edition> & { preview?: boolean }) {
    if (busy) return;
    const { preview, ...v } = hit;
    if (preview && v.source) {
      wait(true);
      try {
        const full = await api("bookPage", { url: v.source });
        if (!box.current?.isConnected) return;
        if (
          full &&
          full.title &&
          (!full.year || !v.year || v.year === full.year)
        ) {
          pick(
            normalizeRows([
              {
                ...v,
                ...full,
                people: full.people?.length ? full.people : v.people,
                year: full.year || v.year,
                publisher: full.publisher || v.publisher,
                edition: full.edition || v.edition,
              },
            ])[0],
          );
          return;
        }
      } catch {
        /* The public listing remains usable if its detail page is unavailable. */
      } finally {
        wait(false);
      }
      if (!box.current?.isConnected) return;
    }
    pick(v, source === "crossref" ? "论文" : undefined);
  }
  async function run() {
    if (!q.trim() || busy) return;
    const s = q.trim();
    wait(true);
    say("");
    results([]);
    try {
      let rows;
      if (source === "citation") {
        const rules = window.desktop.citationRules();
        const row = parseCitation(s, rules, "");
        if (rules.omit.includes("language")) row.language = "未识别语言";
        rows = [row];
      } else if (targetURL(s)) {
        try {
          rows = [await api("bookPage", { url: s })];
        } catch {
          const book = await window.desktop.pickBook({
            source: bookSource(s),
            query: s,
          });
          if (!book) return;
          rows = Array.isArray(book) ? book : [book];
        }
      } else if (
        ["douban", "duxiu", "worldcat", "goodreads"].includes(source)
      ) {
        const book = await window.desktop.pickBook({ source, query: s });
        if (!book) return;
        rows = Array.isArray(book) ? book : [book];
      } else
        rows = await api("lookup", {
          query: s,
          article: source === "crossref",
        });
      if (!rows.length) say("没有找到可用的题录，请切换来源或使用标题检索。");
      results(source === "citation" ? rows : normalizeRows(rows));
    } catch (err: any) {
      say(err.message);
    } finally {
      wait(false);
    }
  }
  return (
    <div ref={box} className="fetchBox stack">
      <div className="tabs">
        {[
          "豆瓣读书",
          "读秀",
          "WorldCat",
          "Crossref",
          "Goodreads",
          "Open Library",
          "粘贴引文",
        ].map((x, i) => (
          <button
            key={x}
            className={mode === i ? "on" : ""}
            disabled={busy}
            onClick={() => {
              set(i);
              results([]);
              say("");
            }}
          >
            {x}
          </button>
        ))}
        <button
          type="button"
          className="icon"
          disabled={busy}
          aria-label="引文识别设置"
          title="引文识别设置"
          onClick={() => configure(true)}
        >
          <Settings />
        </button>
      </div>
      {settings && (
        <CitationSettings
          source={source === "citation" ? q : ""}
          close={() => configure(false)}
          apply={() => {
            results([]);
            say("");
          }}
        />
      )}
      <div className="row">
        <input
          disabled={busy}
          aria-label="检索内容"
          placeholder={
            [
              "标题、作者或豆瓣网址链接",
              "标题、作者或读秀网址链接",
              "标题、作者或 WorldCat 网址链接",
              "标题或作者",
              "标题、作者或 Goodreads 网址链接",
              "标题或作者",
              "具体引文信息",
            ][mode]
          }
          value={q}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              run();
            }
          }}
          onChange={(e) => {
            query(e.target.value);
            results([]);
          }}
        />
        <button
          className="btn primary"
          disabled={busy || !q.trim()}
          onClick={run}
        >
          {busy ? <LoaderCircle className="spin" /> : <Search />}
          {source === "citation" ? "解析" : "检索"}
        </button>
      </div>
      {["douban", "duxiu", "worldcat", "goodreads"].includes(source) &&
        !msg &&
        !hits.length && (
          <small>
            在检索窗口打开任意文献条目后点击「选取」，或直接粘贴相应链接。
          </small>
        )}
      {msg && <p className="hint">{msg}</p>}
      {msg && source === "openlibrary" && (
        <button
          className="btn"
          disabled={busy}
          onClick={async () => {
            wait(true);
            try {
              const v = await window.desktop.pickBook({
                source,
                query: q.trim(),
              });
              if (v) {
                results(normalizeRows(Array.isArray(v) ? v : [v]));
                say("");
              }
            } catch (e: any) {
              say(e.message);
            } finally {
              wait(false);
            }
          }}
        >
          在 Open Library 中检索
        </button>
      )}
      {hits.map((v, i) => (
        <button
          key={i}
          className="dirItem"
          disabled={busy}
          onClick={() => void chooseHit(v)}
        >
          <div>
            <b>{v.title}</b>
            <small>{summary(v, false)}</small>
          </div>
          <span>填入书目</span>
        </button>
      ))}
    </div>
  );
}
function Topic({
  data,
  t,
  set,
}: {
  data: Data;
  t: string;
  set: (x: string) => void;
}) {
  const [s, query] = useState("");
  const [before, preserve] = useState(t);
  return (
    <div className="topicSelect">
      <label>
        <input
          placeholder="查找编码或名称"
          aria-label="领域编码或名称"
          value={s}
          onChange={(e) => {
            const text = e.target.value;
            if (!s) preserve(t);
            query(text);
            const code = text.trim().normalize("NFKC").replace(/。/g, ".");
            if (Object.hasOwn(data.catalog, code)) set(code);
            else if (s && t !== before) set(before);
          }}
        />
      </label>
      <select
        aria-label="选择知识领域"
        title={trail(data.catalog, t)}
        value={t}
        onChange={(e) => {
          set(e.target.value);
          query("");
        }}
      >
        {[loose, ...data.topics]
          .filter(
            (c) => c === t || norm(label(data.catalog, c)).includes(norm(s)),
          )
          .map((k) => (
            <option key={k} value={k}>
              {"　".repeat(k.split(".").length - 1)}
              {label(data.catalog, k)}
            </option>
          ))}
      </select>
    </div>
  );
}
export function Importer({
  data,
  topic,
  close,
  done,
  submit,
  pick,
  batch = false,
  formatsChanged,
}: Close & {
  data: Data;
  topic: string;
  done: (d: Data, restore: boolean) => void;
  submit: EditProps["submit"];
  pick: ChooseRecord;
  batch?: boolean;
  formatsChanged: EditProps["formatsChanged"];
}) {
  const [manual, setManual] = useState<Work | null>(null);
  const [mode, set] = useState(batch ? 1 : 0),
    [text, write] = useState(""),
    [rows, prepare] = useState<Work[]>([]),
    [backup, restore] = useState<Data | null>(null),
    [msg, say] = useState(""),
    [checked, check] = useState<Set<number>>(new Set()),
    [editing, edit] = useState<number | null>(null),
    [confirming, confirm] = useState(false),
    [filename, file] = useState(""),
    [settings, options] = useState<Pick<
      Data,
      "relations" | "terms" | "countries"
    > | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  function reset() {
    prepare([]);
    restore(null);
    say("");
    check(new Set());
    file("");
    options(null);
  }
  function preview(content: string, name = "") {
    reset();
    file(name);
    try {
      const read = readRecords(
        content,
        topic,
        window.desktop.citationRules(),
        name,
        data.terms,
      );
      if (batch && !read.backup) throw Error("请选择书库备份文件。");
      prepare(read.works);
      restore(read.backup);
    } catch (err: any) {
      say("无法读取书目。" + err.message);
    }
  }
  const selected = rows.filter((_, i) => checked.has(i));
  function append(confirmed = false) {
    const error = missing(selected);
    if (error) {
      say(error);
      return;
    }
    if (!confirmed && hasDuplicate(data, selected)) {
      confirm(true);
      return;
    }
    const map = new Map(selected.map((w) => [w.id, uid()]));
    const catalog = { ...backup?.catalog, ...data.catalog };
    const knownIds = new Set(
      data.works.flatMap((w) =>
        w.editions.flatMap((e) => e.people.map((p) => p.id)),
      ),
    );
    const added = selected.map((w) => ({
      ...w,
      id: map.get(w.id)!,
      topic: locate(catalog, w.topic),
      sample: false,
      editions: w.editions.map((e) => ({
        ...e,
        id: uid(),
        people: e.people.map((p) => ({
          ...p,
          id: backup || knownIds.has(p.id) || p.detached ? p.id : "",
        })),
        volumes: e.volumes.map((v) => ({ ...v, id: uid() })),
      })),
      links: w.links
        .filter((l) => map.has(l.to) || data.works.some((x) => x.id === l.to))
        .map((l) => ({ ...l, to: map.get(l.to) || l.to })),
    }));
    const mergeTerms = (
      k: "forms" | "primaryRoles" | "roles" | "languages" | "tags",
    ) =>
      uniq([
        ...data.terms[k],
        ...(backup?.terms[k] || []),
        ...(settings?.terms[k] || []),
      ]);
    done(
      {
        ...data,
        works: [...added, ...data.works],
        countries: uniq([
          ...data.countries,
          ...(settings?.countries || []),
          ...(backup?.countries || []),
        ]),
        relations: uniq([
          ...data.relations,
          ...(settings?.relations || []),
          ...(backup?.relations || []),
        ]),
        terms: {
          ...(settings?.terms ?? data.terms),
          forms: mergeTerms("forms"),
          primaryRoles: mergeTerms("primaryRoles"),
          roles: mergeTerms("roles"),
          languages: mergeTerms("languages"),
          tags: mergeTerms("tags"),
        },
        aliases: { ...backup?.aliases, ...data.aliases },
        catalog,
        topics: codes(catalog),
      },
      false,
    );
  }
  return (
    <>
      <Modal wide title={batch ? "恢复备份" : "录入文献"} close={close}>
        <div className="body stack">
          {!batch && (
            <div className="entryMode" role="group" aria-label="录入方式">
              {["网络检索", "批量导入"].map((l, k) => (
                <button
                  key={l}
                  aria-pressed={mode === k}
                  onClick={() => set(k)}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
          {mode === 0 ? (
            <Retriever pick={pick} />
          ) : (
            <>
              <div className="importSource">
                {!batch && (
                  <div className="sourceHeading" id="sourceHeading">
                    选择 RIS、BibTeX、CSV、Markdown、JSON 文件
                  </div>
                )}
                <div
                  className="row"
                  role="group"
                  aria-labelledby={batch ? undefined : "sourceHeading"}
                >
                  <input
                    hidden
                    style={{ display: "none" }}
                    ref={picker}
                    type="file"
                    accept={
                      batch
                        ? ".json"
                        : ".ris,.bib,.bibtex,.csv,.tsv,.md,.markdown,.json,.txt"
                    }
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      e.target.value = "";
                      try {
                        const s = await f.text();
                        write("");
                        preview(s, f.name);
                      } catch {
                        reset();
                        say("无法读取文件。");
                      }
                    }}
                  />
                  <button
                    className="btn"
                    onClick={() => picker.current?.click()}
                  >
                    选择文件
                  </button>
                  <span className="fileStatus word">
                    {filename || "未选择任何文件"}
                  </span>
                </div>
              </div>
              {!batch && (
                <>
                  <label>
                    粘贴引文信息
                    <textarea
                      value={text}
                      rows={4}
                      onChange={(x) => {
                        write(x.target.value);
                        reset();
                      }}
                    />
                  </label>
                  <button
                    className="btn fit"
                    disabled={!text.trim()}
                    onClick={() => preview(text)}
                  >
                    识别引文
                  </button>
                </>
              )}
              {msg && (
                <span className="warn" role="alert">
                  {msg}
                </span>
              )}
              {(rows.length > 0 || backup) && (
                <div>
                  <div className="between importSummary">
                    <h3>{rows.length} 部文献</h3>
                    {!batch && (
                      <label className="row">
                        <input
                          type="checkbox"
                          checked={
                            !!rows.length && checked.size === rows.length
                          }
                          onChange={(e) =>
                            check(
                              new Set(
                                e.target.checked ? rows.map((_, i) => i) : [],
                              ),
                            )
                          }
                        />
                        全选
                      </label>
                    )}
                  </div>
                  {rows.map((w, i) => (
                    <div key={w.id} className="importLine row">
                      {!batch && (
                        <input
                          type="checkbox"
                          aria-label={"选择 " + w.editions[0].title}
                          checked={checked.has(i)}
                          onChange={(e) => {
                            const next = new Set(checked);
                            if (e.target.checked) next.add(i);
                            else next.delete(i);
                            check(next);
                            say("");
                          }}
                        />
                      )}
                      <div className="word">
                        {w.editions.map((e) => (
                          <div key={e.id}>
                            <b>{e.title}</b>
                            <small>{summary(e, false)}</small>
                          </div>
                        ))}
                      </div>
                      {!batch && (
                        <button
                          className="btn smallBtn"
                          disabled={!checked.has(i)}
                          onClick={() => edit(i)}
                        >
                          修改信息
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        <footer>
          {!batch && (
            <button
              className="btn"
              onClick={() => setManual(newWork(topic, undefined, ""))}
            >
              <Plus />
              手动录入
            </button>
          )}
          <div className="spacer" />
          {batch ? (
            <button
              className="btn destructive"
              disabled={!backup}
              onClick={() => confirm(true)}
            >
              恢复备份
            </button>
          ) : mode === 1 ? (
            <button
              className="btn primary"
              disabled={!selected.length}
              onClick={() => append()}
            >
              导入文献
            </button>
          ) : (
            <button className="btn" onClick={close}>
              关闭
            </button>
          )}
        </footer>
      </Modal>
      {manual && (
        <Editor
          initial={manual}
          index={0}
          data={data}
          formatsChanged={formatsChanged}
          close={() => setManual(null)}
          submit={submit}
        />
      )}
      {editing !== null && (
        <Editor
          staged
          initial={rows[editing]}
          index={0}
          formatsChanged={formatsChanged}
          data={{
            ...data,
            ...settings,
            catalog: { ...backup?.catalog, ...data.catalog },
            topics: codes({ ...backup?.catalog, ...data.catalog }),
          }}
          close={() => edit(null)}
          submit={(w, _target, _unlinked, opts) => {
            prepare(rows.map((x, i) => (i === editing ? w : x)));
            if (opts) options(opts);
            edit(null);
            say("");
          }}
        />
      )}
      {confirming && (
        <Modal
          title={batch ? "恢复备份" : "导入文献"}
          close={() => confirm(false)}
        >
          <div className="body">
            <p>
              {batch
                ? "将用备份替换当前书库，是否继续？"
                : "该文献已存在，是否导入？"}
            </p>
          </div>
          <footer>
            <button className="btn" onClick={() => confirm(false)}>
              取消
            </button>
            <button
              className={"btn " + (batch ? "destructive" : "primary")}
              onClick={() => {
                confirm(false);
                if (batch && backup) done(backup, true);
                else append(true);
              }}
            >
              确认
            </button>
          </footer>
        </Modal>
      )}
    </>
  );
}

function useZotero(active: boolean, autoSave: boolean) {
  const [exists, setExists] = useState(false),
    [loading, setLoading] = useState(true),
    [auth, key] = useState(""),
    [stored, remember] = useState(false),
    [shown, showKey] = useState<string | null>(null),
    [keyError, warnKey] = useState("");
  const keyRevision = useRef(0);
  const revealRevision = useRef(0);
  function hideKey() {
    revealRevision.current++;
    showKey(null);
  }
  async function toggleKey() {
    if (shown !== null) return hideKey();
    if (!stored) return showKey(auth);
    const rev = ++revealRevision.current;
    try {
      const full = await window.desktop.revealZoteroKey();
      if (rev !== revealRevision.current) return;
      warnKey("");
      remember(!!full);
      showKey(full || null);
    } catch {
      if (rev === revealRevision.current)
        warnKey("无法读取 Zotero 密钥，请重新填写。");
    }
  }
  useEffect(() => {
    if (!active || keyRevision.current) return;
    let live = true;
    window.desktop
      .zoteroKey()
      .then((exists) => {
        if (live && !keyRevision.current) {
          remember(exists);
          setExists(exists);
        }
      })
      .catch(() => {
        if (live) warnKey("无法读取 Zotero 密钥。");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [active]);
  function changeKey(text: string) {
    revealRevision.current++;
    const rev = ++keyRevision.current;
    remember(false);
    const next = text.replaceAll("•", "");
    key(next);
    if (shown !== null) showKey(next || null);
    warnKey("");
    if (!autoSave) return;
    window.desktop.zoteroKey(next).catch((err) => {
      if (keyRevision.current === rev)
        warnKey(
          err.message.replace(/^Error invoking remote method .*?: Error: /, ""),
        );
    });
  }

  return {
    auth,
    stored,
    shown,
    keyError,
    hideKey,
    toggleKey,
    changeKey,
    exists,
    loading,
  };
}
function ZoteroField({
  state,
  busy,
}: {
  state: ReturnType<typeof useZotero>;
  busy: boolean;
}) {
  const { auth, stored, shown, keyError, toggleKey, changeKey } = state;
  return (
    <>
      <div>
        <label htmlFor="zoteroToken">Zotero API 密钥</label>
        <div className="relative keyField">
          <input
            id="zoteroToken"
            type={shown === null ? "password" : "text"}
            autoComplete="off"
            spellCheck={false}
            aria-label="Zotero API 密钥"
            value={shown ?? (stored ? "••••••••••••" : auth)}
            disabled={busy}
            maxLength={128}
            onFocus={(e) => {
              if (stored && shown === null) e.target.select();
            }}
            onChange={(e) => changeKey(e.target.value)}
          />
          {(stored || auth) && (
            <button
              className="icon"
              disabled={busy}
              title={shown === null ? "显示密钥" : "隐藏密钥"}
              aria-label={shown === null ? "显示密钥" : "隐藏密钥"}
              onClick={toggleKey}
            >
              {shown === null ? <Eye /> : <EyeOff />}
            </button>
          )}
        </div>
      </div>
      {keyError && (
        <span role="alert" className="warn">
          {keyError}
        </span>
      )}
    </>
  );
}
export function ZoteroManager({ close }: Close) {
  const state = useZotero(true, false);
  const [busy, wait] = useState(false),
    [error, note] = useState("");
  async function save(remove = false) {
    if (remove && !confirm("确认移除 Zotero API 密钥？")) return;
    wait(true);
    try {
      await window.desktop.zoteroKey(remove ? "" : state.auth.trim());
      close();
    } catch (e: any) {
      note(
        String(e.message || e).replace(
          /^Error invoking remote method .*?: Error: /,
          "",
        ),
      );
      wait(false);
    }
  }
  return (
    <Modal title="Zotero API" close={() => !busy && close()}>
      <div className="body stack">
        <ZoteroField state={state} busy={busy || state.loading} />
        {error && (
          <p role="alert" className="warn">
            {error}
          </p>
        )}
      </div>
      <footer>
        {state.exists && (
          <button
            className="link danger"
            disabled={busy}
            onClick={() => save(true)}
          >
            移除密钥
          </button>
        )}
        <div className="spacer" />
        <button className="btn" disabled={busy} onClick={close}>
          取消
        </button>
        <button
          className="btn primary"
          data-save=""
          disabled={busy || state.loading || !state.auth.trim()}
          onClick={() => save()}
        >
          保存
        </button>
      </footer>
    </Modal>
  );
}
export function Transfer({
  data,
  rows,
  close,
}: Close & {
  rows: Work[];
  data: Data;
}) {
  const [mode, set] = useState(0),
    [latest, toggle] = useState(false),
    [busy, wait] = useState(false),
    [msg, note] = useState(""),
    [done, finish] = useState(false);
  const state = useZotero(mode === 1, true);
  const { auth, stored, hideKey } = state;
  const selected = rows.map((w) => ({
      ...w,
      editions: latest ? newest(w.editions).slice(0, 1) : w.editions,
    })),
    pairs = selected.flatMap((w) => w.editions.map((e) => ({ e, w })));
  async function send() {
    hideKey();
    wait(true);
    note("准备导出…");
    const rules = window.desktop.nameRules();
    let saved = 0;
    try {
      if (
        mode === 0 &&
        !(await download(ris(selected, rules, data), "Bibliotheca.ris"))
      ) {
        note("已取消导出");
        return;
      }
      if (
        mode === 2 &&
        !(await download(csv(selected, data, rules), "Bibliotheca.csv"))
      ) {
        note("已取消导出");
        return;
      }
      if (
        mode === 3 &&
        !(await download(markdownBooks(selected, rules), "Bibliotheca.md"))
      ) {
        note("已取消导出");
        return;
      }
      if (mode === 1) {
        note("正在发送至 Zotero…");
        const {
          saved: ids,
          unmatched = 0,
          error,
        } = await window.desktop.service({
          action: "zotero",
          params: {
            key: auth.trim(),
            records: pairs.map(({ e, w }) => zotero(w, e, rules)),
            paths: pairs.map(({ w }) => zoteroPath(w.topic, data.catalog)),
          },
        });
        saved = ids?.length || 0;
        if (error) throw new Error(error);
        if (saved !== pairs.length) {
          note(
            "Zotero 已接收 " +
              saved +
              " / " +
              pairs.length +
              " 个版本，请核对未写入的条目。",
          );
          return;
        }
        if (unmatched) {
          note(
            "已导出 " +
              rows.length +
              " 部文献。其中 " +
              unmatched +
              " 个版本未找到唯一对应的文件夹，已存入 Zotero 个人库。",
          );
          finish(true);
          return;
        }
      }
      note("已导出 " + rows.length + " 部文献");
      finish(true);
    } catch (err: any) {
      note((saved ? "已写入 " + saved + " 个版本。" : "") + err.message);
    } finally {
      wait(false);
    }
  }
  return (
    <Modal
      title="导出文献"
      close={() => {
        if (!busy) close();
      }}
    >
      <div className="body stack">
        <div className="tabs">
          {["Zotero・RIS", "直连 Zotero", "CSV 表格", "Markdown 文件"].map(
            (t, i) => (
              <button
                key={i}
                disabled={busy}
                className={mode === i ? "on" : ""}
                onClick={() => {
                  hideKey();
                  set(i);
                  note("");
                  finish(false);
                }}
              >
                {t}
              </button>
            ),
          )}
        </div>
        <h3>
          {rows.length} 部文献・{pairs.length} 个版本
        </h3>
        <label className="row">
          <input
            type="checkbox"
            disabled={busy}
            checked={latest}
            onChange={(e) => {
              toggle(e.target.checked);
              note("");
              finish(false);
            }}
          />
          仅导出文献最新版本
        </label>
        {mode === 1 && <ZoteroField state={state} busy={busy} />}
        {msg && <div className="hint">{msg}</div>}
      </div>
      <footer>
        <button disabled={busy} className="btn" onClick={close}>
          {done ? "完成" : "取消"}
        </button>
        {!done && (
          <button
            className="btn primary"
            onClick={send}
            disabled={busy || (mode === 1 && !stored && !auth.trim())}
          >
            {busy ? <LoaderCircle className="spin" /> : <Download />}
            {mode === 1 ? "发送到 Zotero" : "另存为"}
          </button>
        )}
      </footer>
    </Modal>
  );
}
function Tags({
  tags,
  options,
  set,
}: {
  tags: string[];
  options: string[];
  set: (v: string[]) => void;
}) {
  const [adding, start] = useState(false),
    [text, write] = useState("");
  function choose(s: string) {
    const v = s.trim();
    if (!v) return;

    set(uniq([...tags, v]));
    write("");
    start(false);
  }
  return (
    <div className="tagEntry">
      <div className="row wrap">
        {tags.map((t) => (
          <button
            className="tagChip"
            key={t}
            title={"移除标签 " + t}
            onClick={() => set(tags.filter((v) => v !== t))}
          >
            {t}
            <X />
          </button>
        ))}
        {!adding && (
          <button className="link compactLink" onClick={() => start(true)}>
            <Plus />
            新增标签
          </button>
        )}
      </div>
      {adding && (
        <>
          <div className="row">
            <input
              aria-label="标签名称"
              autoFocus
              maxLength={60}
              value={text}
              onChange={(e) => write(e.target.value)}
              placeholder="输入标签名称"
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  choose(text);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  start(false);
                }
              }}
            />
            <button
              className="btn smallBtn"
              disabled={!text.trim()}
              onClick={() => choose(text)}
            >
              添加
            </button>
            <button
              className="icon"
              title="关闭标签输入"
              onClick={() => start(false)}
            >
              <X />
            </button>
          </div>
          <div className="row wrap tagOptions">
            {options
              .filter((t) => !tags.includes(t) && norm(t).includes(norm(text)))
              .map((t) => (
                <button className="tagChip" onClick={() => choose(t)} key={t}>
                  {t}
                </button>
              ))}
          </div>
        </>
      )}
    </div>
  );
}
