import { lang, commonLanguages, unknown } from "./language";
export const citationStyles = commonLanguages;
export type CitationStyle = string;
export const fields = {
  author: "主要责任者",
  credit: "其他责任者",
  language: "语言",
  year: "年份",
  edition: "版次",
  publisher: "出版社",
} as const;
export type CitationRules = {
  style: CitationStyle | "自动";
  templates: Record<CitationStyle, string>;
  exclude: string;
  omit: (keyof typeof fields)[];
};
const previous: CitationRules = {
  style: "自动",
  templates: {
    中文: [
      "{作者}：《{标题}》（第{版次}版），{译者}译，{出版社}{年份}年版",
      "{作者}：《{标题}》（第{版次}版），{出版社}{年份}年版",
      "{作者}：《{标题}》，{译者}译，{出版社}{年份}年版",
      "{作者}：《{标题}》，{出版社}{年份}年版",
      "{作者}：《{标题}》，载《{期刊}》{年份}年第{期次}期",
    ].join("\n"),
    英文: [
      "{作者}, {标题}, {版次} ed., {出版社}, {年份}",
      "{作者}, {标题} ({出版社}, {年份})",
      "{作者}, {标题}, {出版社}, {年份}",
      "{作者}. {标题}. {出版地}: {出版社}, {年份}.",
    ].join("\n"),
    德语: [
      "{作者}, {标题}, {版次}. Aufl., {出版地}: {出版社}, {年份}",
      "{作者}, {标题}, {版次}. Aufl., {出版社}, {年份}",
      "{作者}: {标题}, {出版社}, {年份}",
    ].join("\n"),
    日语: [
      "{作者}『{标题}』（第{版次}版，{出版社}，{年份}年）",
      "{作者}『{标题}』（{出版社}，{年份}年）",
      "{作者}「{标题}」『{期刊}』{年份}年",
    ].join("\n"),
  },
  exclude:
    "参见\n详见\n另见\n参阅\n转引自\n见\nSee also\nSee generally\nSee\nCf.\nVgl.\nSiehe\n参照",
  omit: [],
};
export const defaultCitationRules: CitationRules = {
  ...previous,
  templates: {
    中文: [
      previous.templates.中文,
      "{编者}主编：《{标题}》，{出版社}{年份}年版",
      "{作者}：《{标题}》，《{期刊}》{年份}年第{期次}期",
      "{作者}：《{标题}》，载{编者}主编：《{丛书}》，{出版社}{年份}年版",
    ].join("\n"),
    日文: [
      "{作者}『{标题}』（{出版社}，第{版次}版，{年份}年）",
      "{作者}『{标题}』{页码}頁（{出版社}，{年份}年）",
      "{作者}（{译者}訳）『{标题}』（{出版社}，{年份}年）",
      "{作者}「{标题}」{期刊}（{年份}年）",
      previous.templates.日语,
    ].join("\n"),
    英文: [
      "{作者} ({年份}). {标题} ({版次} ed.). {出版社}.",
      "{作者} ({年份}). {标题}. {出版社}.",
      "{作者}. {标题}. {版次} ed., {出版社}, {年份}.",
      "{作者}. {标题}. {出版社}, {年份}.",
      "{作者}. {年份}. {标题}. {出版社}.",
      previous.templates.英文,
    ].join("\n"),
    德文: [
      "{作者}, {标题}, {版次}. Aufl. {年份}, S. {页码}",
      "{作者}, {标题}, {年份}, S. {页码}",
      "{标题}/{作者}, {版次}. Aufl. {年份}, {忽略}",
      "{作者}, {标题}, {期刊} {年份}, S. {页码}",
      previous.templates.德语,
    ].join("\n"),
    法文: [
      "{作者}, {标题}, {版次}e éd., {年份}, {出版地}, {出版社}",
      "{作者}, {标题}, {出版地}, {出版社}, {年份}",
      "{作者}, {标题}, {出版社}, coll. {丛书}, {年份}",
      "{作者}, « {标题} », {期刊} {年份}, p. {页码}",
    ].join("\n"),
    拉丁文: [
      "{作者}, {标题}, ed. {版次}, {出版地}: {出版社}, {年份}",
      "{作者}, {标题}, {出版社}, {年份}",
    ].join("\n"),
    意大利文: [
      "{作者}, {标题}, {出版地}, {出版社}, {年份}, p. {页码}",
      "{作者}, {标题}, {出版地}, {年份}, p. {页码}",
      "{作者}, {标题}, trad. di {译者}, {出版地}, {年份}",
      "{作者}, {标题}, in {丛书}, a cura di {编者}, {出版地}, {年份}",
      "{作者}, {标题}, in {期刊}, {年份}, {期次}, p. {页码}",
    ].join("\n"),
  },
  exclude: previous.exclude + "\nCfr.\nVedi\nVoir\nV.\n具体参见\n亦见\n另参见",
};
export const stylesOf = (r: CitationRules) => [
  ...commonLanguages,
  ...Object.keys(r.templates).filter((k) => !commonLanguages.includes(k)),
];
export function normalizedRules(old: CitationRules): CitationRules {
  const result = structuredClone(defaultCitationRules);
  if (!old?.templates) return result;
  for (const [k, v] of Object.entries(old.templates)) {
    const key = lang(k);
    if (!Object.hasOwn(previous.templates, k) || v !== previous.templates[k])
      result.templates[key] = v;
  }
  result.style = "自动";
  result.omit = old.omit || [];
  if (old.exclude !== previous.exclude) result.exclude = old.exclude;
  return result;
}
export function checkCitationRules(v: CitationRules) {
  if (
    !v ||
    !v.templates ||
    ![...Object.keys(v.templates), "自动"].includes(v.style) ||
    Object.keys(v.templates).length > 100 ||
    typeof v.exclude !== "string" ||
    v.exclude.length > 4000 ||
    !Array.isArray(v.omit) ||
    v.omit.some((k) => !Object.hasOwn(fields, k))
  )
    throw Error("排除规则无效");
  for (const k of Object.keys(v.templates)) {
    if (
      k === unknown ||
      !k.trim() ||
      Object.hasOwn(Object.prototype, k) ||
      k.length > 48 ||
      k === "自动"
    )
      throw Error("语言名称无效");
    const text = v.templates[k];
    if (
      typeof text !== "string" ||
      text.length > 12000 ||
      (!citationStyles.includes(k) && !text.trim())
    )
      throw Error("引用规则无效");
    for (const part of text
      .split(/\n/)
      .map((l) => l.trim())
      .filter(Boolean)) {
      const rest = part.replace(
        /\{(标题|书名|作者|主要责任者|版次|出版社|出版地|年份|译者|校对者|注释者|编者|期刊|期次|页码|丛书|忽略)\}/g,
        "",
      );
      if (
        !/\{(标题|书名)\}/.test(part) ||
        /[{}]/.test(rest) ||
        part.length > 512
      )
        throw Error(k + "引用规则无效");
    }
  }
}
