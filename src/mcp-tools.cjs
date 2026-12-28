"use strict";
const m = require("./model.cjs");
const text = (description, maxLength = 250) => ({
  type: "string",
  description,
  minLength: 1,
  maxLength,
});
const flag = { type: "boolean", description: "收藏状态" };
const id = text("文献 ID，来自 search_works", 150);
const topic = text(
  "知识领域编码，请通过 list_topics 查询。未归类时填「未归类」",
  120,
);
const tags = {
  type: "array",
  items: text("标签", 60),
  minItems: 1,
  maxItems: 20,
};
const page = {
  offset: { type: "integer", minimum: 0, maximum: 10000000, default: 0 },
  limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
};
const fields = {
  publisher: text("出版社"),
  series: text("丛书"),
  edition: { ...text("版次，正整数"), pattern: "^[1-9][0-9]{0,3}$" },
  source: text("来源网址（HTTPS）", 1600),
};
const editionId = text("get_work 返回的版本 ID，修改版本信息时必填", 150);
const versionFields = {
  ...fields,
  title: text("标题", 550),
  author: text("主要责任者，多人用分号分隔"),
  credit: text("其他责任者", 1000),
  year: { ...text("年份"), pattern: "^[0-9]{4}$" },
  language: text("语言", 40),
};
const workFields = {
  type: text("文献类型", 40),
  topic,
  tags: { ...tags, minItems: 0 },
  star: flag,
  note: { ...text("备注", 12000), minLength: 0 },
};
const items = (properties, required) => ({
  items: {
    type: "array",
    description:
      "单次最多 20 部。任务超过 20 部时，Agent 须先在对话中请用户确认，再分批调用。",
    minItems: 1,
    maxItems: 20,
    items: {
      type: "object",
      properties,
      required,
      additionalProperties: false,
    },
  },
});
const tool = (
  name,
  description,
  properties = {},
  required = [],
  write = false,
) => ({
  name,
  description:
    description +
    (write && !properties.items
      ? " 操作前在对话中列出文献和依据，操作后如实汇报。"
      : ""),
  inputSchema: {
    type: "object",
    properties,
    required,
    additionalProperties: false,
  },
  annotations: {
    readOnlyHint: !write,
    destructiveHint: name === "update_works" || name === "delete_works",
    openWorldHint: false,
  },
});
const tools = [
  tool("library_info", "查看当前文献库名称、统计和允许的操作。"),
  tool(
    "list_topics",
    "查看知识领域的编码、名称、路径和文献数量，包含下级知识领域。",
    {
      ...page,
      query: text("知识领域名称或编码"),
    },
  ),
  tool(
    "search_works",
    "分页检索文献、备注和标签。省略筛选条件时列出全部文献，按知识领域筛选时包含下级知识领域。",
    {
      ...page,
      query: text("关键词"),
      topic,
      authorId: text("search_authors 返回的作者 ID"),
      tag: text("完整标签"),
      star: flag,
    },
  ),
  tool(
    "get_work",
    "按文献 ID 查看所有版本、作者、备注、标签与关联文献。",
    { id },
    ["id"],
  ),
  tool("search_authors", "按作者姓名或其他名称查找作者 ID、国籍与文献数。", {
    ...page,
    query: text("姓名或其他名称"),
  }),
  tool(
    "add_work",
    "新增一部文献。先检索避免重复，不得虚构文献信息。",
    {
      title: text("标题", 550),
      author: text("主要责任者，多人用分号分隔"),
      year: { ...text("年份"), pattern: "^[0-9]{4}$" },
      type: text("文献类型，默认专著", 40),
      language: text("语言，如 中文", 40),
      topic,
      tags,
      ...fields,
    },
    ["title", "author", "year"],
    true,
  ),
  tool(
    "fill_metadata",
    "仅补指定版本的空白字段，已有值拒绝覆盖。",
    { id, editionId: text("get_work 中的版本 ID", 150), ...fields },
    ["id", "editionId"],
    true,
  ),
  tool(
    "organize_work",
    "更改知识领域、收藏状态或追加标签。只传需要变动的字段。",
    { id, topic, star: flag, tags },
    ["id"],
    true,
  ),
  tool(
    "append_note",
    "在文献的备注中追加内容，保留原文。",
    { id, note: text("新增备注", 12000) },
    ["id", "note"],
    true,
  ),
  tool(
    "link_works",
    "为两部文献新增关联。",
    {
      id,
      to: text("目标文献 ID", 150),
      kind: text("关联类型，如 理论回应", 50),
    },
    ["id", "to", "kind"],
    true,
  ),
  tool(
    "update_works",
    "修改文献。Agent 须先在对话中逐项说明修改内容和依据（用户明确指令原话或权威信息来源），完成后如实汇报。标签和备注会替换原内容。只提交需修改的字段，修改版本信息须指定版本 ID。",
    items({ id, editionId, ...workFields, ...versionFields }, ["id"]),
    ["items"],
    true,
  ),
  tool(
    "delete_works",
    "仅删除用户明确指定的文献及其全部版本。按文献 ID 和完整标题核对。Agent 须在对话中先列出对象和用户原话，同名时先明确对象，禁止推断。完成后如实汇报。",
    items(
      {
        id,
        title: text("文献的完整标题", 550),
      },
      ["id", "title"],
    ),
    ["items"],
    true,
  ),
];
// Older clients may still send explanation fields. Never treat them as edits.
const legacyWriteArgs = new Set(
  tools
    .filter((t) => !t.annotations.readOnlyHint)
    .map((t) => t.inputSchema.properties.items?.items || t.inputSchema),
);
class ToolError extends Error {}
function check(ok, message) {
  if (!ok) throw new ToolError(message);
}
function field(value, spec, key) {
  const bad = "参数无效：" + key;
  if (spec.type === "object") return validate(spec, value);
  if (spec.type === "string") {
    check(
      typeof value === "string" &&
        (value.trim() || spec.minLength === 0) &&
        value.length <= spec.maxLength &&
        !value.includes("\0"),
      bad,
    );
    const v = value.trim();
    if (spec.pattern) check(new RegExp(spec.pattern).test(v), bad);
    if (key === "source") {
      check(URL.canParse(v), bad);
      const u = new URL(v);
      check(u.protocol === "https:" && !u.username && !u.password, bad);
    }
    return v;
  }
  if (spec.type === "array") {
    if (key === "items" && Array.isArray(value) && value.length > spec.maxItems)
      throw new ToolError(
        "单次最多 20 部文献，本次未写入。请先在对话中向用户确认，获准后分批调用。",
      );
    check(
      Array.isArray(value) &&
        value.length >= spec.minItems &&
        value.length <= spec.maxItems,
      bad,
    );
    return value.map((v) => field(v, spec.items, key));
  }
  if (spec.type === "integer")
    check(
      Number.isInteger(value) && value >= spec.minimum && value <= spec.maximum,
      bad,
    );
  else check(typeof value === "boolean", bad);
  return value;
}
function validate(spec, raw) {
  check(
    raw && typeof raw === "object" && !Array.isArray(raw),
    "参数必须是对象",
  );
  const args = Object.create(null);
  for (const [key, v] of Object.entries(raw)) {
    if (
      legacyWriteArgs.has(spec) &&
      ["instruction", "authority", "sourceUrl"].includes(key)
    )
      continue;
    check(Object.hasOwn(spec.properties, key), "不支持的参数");
    args[key] = field(v, spec.properties[key], key);
  }
  for (const key of spec.required) check(key in args, "缺少参数：" + key);
  return args;
}
function get(data, id) {
  const w = data.works.find((v) => v.id === id);
  check(w, "未找到文献，请重新检索。");
  return w;
}
function read(name, a, d, library, writable) {
  const { works, catalog } = d;
  const slice = (rows, project) => {
    const offset = a.offset || 0,
      limit = a.limit || 20;
    return {
      total: rows.length,
      offset,
      items: rows.slice(offset, offset + limit).map(project),
    };
  };
  if (name === "library_info")
    return {
      library,
      writable,
      works: works.length,
      editions: works.reduce((n, w) => n + w.editions.length, 0),
      authors: m.authors(works, d.aliases).length,
      topics: d.topics.length,
    };
  if (name === "search_authors")
    return slice(
      m.matchingAuthors(m.authors(works, d.aliases), a.query || ""),
      ({ id, name, names, nation, works }) => ({
        id,
        name,
        names,
        nation,
        works: works.length,
      }),
    );
  if (name === "list_topics") {
    const counts = m.counts(works);
    return slice(
      [...d.topics, m.loose].filter(
        (t) =>
          !a.query ||
          t.includes(a.query) ||
          m.trail(catalog, t).includes(a.query),
      ),
      (code) => ({
        code,
        name: catalog[code]?.name || code,
        path: m.trail(catalog, code),
        count: counts[code] || 0,
      }),
    );
  }
  if (name === "get_work") {
    const w = get(d, a.id);
    const work = m.portableBackup({
      ...d,
      works: [w],
      topics: [],
      feeds: [],
      aliases: {},
    }).works[0];
    return {
      ...work,
      topicPath: m.trail(catalog, w.topic),
      related: m.connections(w, works).map(({ work, kind }) => ({
        id: work.id,
        title: work.editions[0]?.title,
        kind,
      })),
    };
  }
  const query = m.norm(a.query || "");
  return slice(
    works.filter(
      (w) =>
        (!a.topic || m.inside(w.topic, a.topic)) &&
        (a.star === undefined || w.star === a.star) &&
        (!a.tag || w.tags.includes(a.tag)) &&
        (!a.authorId ||
          w.editions.some((e) => e.people.some((p) => p.id === a.authorId))) &&
        (!query || m.haystack(w, catalog).includes(query)),
    ),
    (w) => ({
      id: w.id,
      topic: w.topic,
      type: w.type,
      star: w.star,
      tags: w.tags,
      editions: w.editions.map(({ id, title, author, year }) => ({
        id,
        title,
        author,
        year,
      })),
    }),
  );
}
// d is a fresh snapshot of the current SQLite library, never renderer state.
function edit(name, a, d) {
  if (a.topic)
    check(
      a.topic === m.loose || d.topics.includes(a.topic),
      "知识领域不存在，请先查询 list_topics。",
    );
  let w;
  if (name === "add_work") {
    const {
      title,
      author,
      year,
      publisher,
      series,
      edition,
      source,
      language,
    } = a;
    check(m.norm(title) && m.norm(author), "请提供有效的标题和作者。");
    w = m.newWork(
      a.topic,
      m.blank({
        title,
        author,
        year,
        publisher,
        series,
        edition,
        source,
        language,
      }),
      a.type,
    );
    const missing = m.missing([w]);
    check(!missing, missing);
    check(!m.hasDuplicate(d, [w]), "库中已有同名、同作者、同年份的文献。");
    w.tags = a.tags || [];
    d.works.unshift(w);
  } else {
    w = get(d, a.id);
    if (name === "update_works") {
      const keys = Object.keys(versionFields).filter((k) => k in a);
      if (keys.length || a.editionId) {
        const e = w.editions.find((e) => e.id === a.editionId);
        check(e, "请指定与文献对应的版本 ID。");
        for (const k of keys) e[k] = a[k];
        if ("author" in a) {
          const people = m.readPeople(a.author);
          check(
            people.length && people.every((p) => m.norm(p.name)),
            "请提供有效的主要责任者。",
          );
          e.people = people.map(
            (p) =>
              e.people.find(
                (old) =>
                  old.name === p.name && (!p.nation || p.nation === old.nation),
              ) || p,
          );
        }
        if ("title" in a) check(m.norm(e.title), "请提供有效的标题。");
        if ("language" in a && w.editions.length > 1)
          check(
            m.lang(a.language) === w.editions[0].language,
            "同一文献的版本须使用相同语言。",
          );
        if ("year" in a) check(Number(a.year) > 0, "请提供有效的年份。");
        if ("credit" in a)
          check(
            m.credits(a.credit).length &&
              m.credits(a.credit).every((x) => x.name.trim()),
            "请核对其他责任者。",
          );
      }
      for (const k of Object.keys(workFields)) if (k in a) w[k] = a[k];
    } else if (name === "fill_metadata") {
      const e = w.editions.find((e) => e.id === a.editionId);
      check(e, "未找到指定版本。");
      const keys = Object.keys(fields).filter((k) => k in a);
      check(keys.length, "请提供要补充的字段。");
      for (const key of keys) check(!e[key]?.trim(), "字段已有内容：" + key);
      for (const key of keys) e[key] = a[key];
    } else if (name === "organize_work") {
      check(
        a.topic || a.tags || "star" in a,
        "请指定知识领域、标签或收藏状态。",
      );
      if (a.topic) w.topic = a.topic;
      if (a.tags) w.tags = m.uniq([...w.tags, ...a.tags]);
      if ("star" in a) w.star = a.star;
    } else if (name === "append_note") {
      if (!w.note || !(w.note === a.note || w.note.endsWith("\n\n" + a.note)))
        w.note = [w.note, a.note].filter(Boolean).join("\n\n");
    } else if (name === "link_works") {
      const target = get(d, a.to);
      check(
        target !== w &&
          !m.connections(w, d.works).some((x) => x.work.id === a.to),
        "不能重复关联或关联自身。",
      );
      w.links.push({ to: a.to, kind: a.kind });
    } else throw new ToolError("操作不支持");
  }
  return w.id;
}

const labels = {
  title: "标题",
  author: "主要责任者",
  credit: "其他责任者",
  language: "语言",
  year: "年份",
  edition: "版次",
  series: "丛书",
  publisher: "出版社",
  source: "来源网址",
  type: "文献类型",
  note: "备注",
  tags: "标签",
  topic: "知识领域",
  star: "收藏",
  links: "关联文献",
};
const summary = (e) => [e.title, e.author, e.year].filter(Boolean).join(" · ");
const equal = require("node:util").isDeepStrictEqual;
function prepare(name, args, before) {
  const remove = name === "delete_works",
    add = name === "add_work";
  const rows = args.items || [args],
    seen = new Set(),
    d = structuredClone(before);
  check(
    rows.length > 0 && rows.length <= 20,
    "每次操作应包含 1 至 20 部文献。",
  );
  const tasks = rows.map((a) => {
    if (remove)
      check(
        get(before, a.id).editions.some((e) => e.title === a.title),
        "文献 ID 与标题不符。",
      );
    check(!seen.has(a.id), "请勿重复提交同一部文献。");
    seen.add(a.id);
    const id = remove ? a.id : edit(name, a, d);
    return { id, a };
  });
  if (remove) d.works = m.drop(d.works, [...seen]);
  const next = m.organize(d);
  // Never normalize unrelated editions or change their authors during an MCP operation.
  next.works = next.works.map((w, i) =>
    seen.has(w.id) || (add && tasks[0].id === w.id) ? w : d.works[i],
  );
  const entries = tasks.map(({ id, a }) => {
    const old = add ? null : get(before, id),
      w = remove ? null : get(next, id);
    const target = old || w;
    const v =
      target.editions.find((e) =>
        remove ? e.title === a.title : e.id === a.editionId,
      ) || target.editions[0];
    const changes = [];
    function display(k, value) {
      if (value === undefined) return "";
      if (k === "star") return value ? "是" : "否";
      if (k === "topic") return m.trail(before.catalog, value) || value;
      if (k === "links")
        return value
          .map(
            (l) =>
              l.kind +
              " · " +
              summary(get(before, l.to).editions[0]) +
              " (" +
              l.to +
              ")",
          )
          .join("\n");
      return Array.isArray(value) ? value.join("、") : value;
    }
    function diff(keys, from, to) {
      for (const k of keys) {
        if (equal(from?.[k], to?.[k])) continue;
        const oldValue = display(k, from?.[k]),
          newValue = display(k, to?.[k]);
        if (oldValue !== newValue)
          changes.push({ field: labels[k], before: oldValue, after: newValue });
      }
    }
    if (remove) {
      for (const e of old.editions)
        changes.push({
          field: "删除版本",
          before: summary(e) + " (" + e.id + ")",
          after: "",
        });
      const related = m.connections(old, before.works);
      if (related.length)
        changes.push({
          field: "移除关联文献",
          before: related
            .map((x) => summary(x.work.editions[0]) + " (" + x.work.id + ")")
            .join("\n"),
          after: "",
        });
    } else {
      diff([...Object.keys(workFields), "links"], old, w);
      const e = w.editions.find((x) => x.id === v.id);
      diff(Object.keys(versionFields), add ? null : v, e);
      if (!add && a.author && !equal(v.people, e.people)) {
        const people = (ed) =>
          ed.people
            .map((p) => [p.name, p.nation, p.role].filter(Boolean).join(" · "))
            .join("、");
        const c = { field: "主要责任者", before: people(v), after: people(e) };
        const i = changes.findIndex((c) => c.field === "主要责任者");
        if (i < 0) changes.push(c);
        else changes[i] = c;
      }
      if (
        !add &&
        ["title", "author", "year"].some((k) => k in a) &&
        [v.title, v.author, v.year].join("|") !==
          [e.title, e.author, e.year].join("|")
      ) {
        const other = next.works.filter((x) => x.id !== id);
        if (w.editions.length > 1)
          other.push({
            ...w,
            editions: w.editions.filter((x) => x.id !== e.id),
          });
        check(
          !m.hasDuplicate({ ...next, works: other }, [{ ...w, editions: [e] }]),
          "修改后与已有文献重复。",
        );
      }
      check(changes.length, "没有可写入的更改。");
    }
    return {
      id,
      title: v.title,
      author: v.author,
      year: v.year,
      editionId: a.editionId,
      changes,
      ...(remove
        ? {
            deleted: m.portableBackup({
              ...before,
              works: [old],
              topics: [],
              feeds: [],
              aliases: {},
            }).works[0],
          }
        : {}),
    };
  });
  const action = remove ? "删除" : add ? "录入" : "修改";
  const first = tasks[0].id;
  const record = remove ? get(before, first) : get(next, first);
  return {
    next,
    remove,
    add,
    report: {
      action,
      count: entries.length,
      batches: 1,
      entries,
      ...(entries.length === 1
        ? {
            id: first,
            editionIds: record.editions.map((e) => e.id),
            title: entries[0].title,
          }
        : {}),
    },
  };
}
module.exports = { tools, ToolError, validate, read, prepare };
