import { francAll } from "franc-min";
export const unknown = "未识别语言";
// Only citation templates have their own, shorter language list.
export const commonLanguages = [
  "中文",
  "日文",
  "英文",
  "德文",
  "法文",
  "意大利文",
  "拉丁文",
];
export const builtIn = [
  "中文",
  "日文",
  "英文",
  "德文",
  "法文",
  "荷兰文",
  "意大利文",
  "西班牙文",
  "葡萄牙文",
  "俄文",
  "拉丁文",
  "古希腊文",
];
const aliases = [
  "zh zho chi chinese 汉语 汉文 中国语 中文简体 中文繁体 繁体中文 简体中文",
  "ja jpn japanese 日本語 日本语 日本文",
  "en eng english",
  "de deu ger german deutsch",
  "fr fra fre french français",
  "nl nld dut dutch nederlands",
  "it ita italian italiano",
  "es spa spanish español castellano",
  "pt por portuguese português",
  "ru rus russian русский",
  "la lat latin latina",
  "grc ancientgreek 古希腊语 古希腊文",
];
export const languages: Record<string, string> = Object.fromEntries(
  builtIn.flatMap((label, i) =>
    [label, label.replace(/文$/, "语"), ...aliases[i].split(" ")].map((k) => [
      k,
      label,
    ]),
  ),
);
const intl = new Intl.DisplayNames("zh-CN", {
  type: "language",
  fallback: "none",
});
export function lang(input = ""): string {
  const v = String(input || "")
    .trim()
    .replace(/^(简体|繁体)?中文[（(](简体|繁体|中国)[)）]$/, "中文");
  if (
    !v ||
    /^(?:语言待核|语种待核|未识别语言|未知|und|mul|zxx|unknown|unspecified|undefined|其它语种)$/i.test(
      v,
    )
  )
    return unknown;
  const code = v
    .toLowerCase()
    .replace(/^.*\/languages\//, "")
    .replace(/^([a-z]{2,3})[-_].+$/, "$1");
  if (/^ancient greek|^greek,? ancient/i.test(code)) return "古希腊文";
  if (Object.hasOwn(languages, code)) return languages[code];
  if (/^[a-z]{2,3}$/.test(code)) {
    const title = intl.of(code);
    return title ? title.replace(/语$/, "文") : unknown;
  }
  return v.replace(/语$/, "文");
}
export function languageOrder(xs: string[], includeDefault = false) {
  const seq = Array.from(
    new Set([...(includeDefault ? builtIn : []), ...xs.map(lang)]),
  );
  const rank = (k: string) =>
    k === unknown ? 999 : builtIn.includes(k) ? builtIn.indexOf(k) : 100;
  return seq.sort((a, b) => rank(a) - rank(b));
}
export const languageOptions = (items: string[]) =>
  Array.from(new Set(items.map(lang))).filter((k) => k !== unknown);
const signals: Record<string, RegExp> = {
  英文: /\b(the|of|with|without|in the|and|for|on|by|law|justice|laws|rights|handbook|property|history|legal|theory|introduction|understanding|book|review|contract|press)\b/gi,
  德文: /[äöüß]|\b(der|die|das|eines?|des|und|für|im|vom|zum|zur|dem|am|aus|mit|eine|verlag|kommentar|bgb|grundkurs|handbuch|recht|gesetz|einführung|rechts|deutsch|kapital)\b|\w*(?:recht|gesetz|lehre|buch|rechtswissenschaft|rechtlichen?)\b/gi,
  法文: /[œèêàç]|\b(le|les|la loi|du|des lois|des droits|et|une|dans|pour|sur|aux|auxquels|par|droit|lois|contrats|théorie|juridique|code civil|l['’]esprit|france)\b/gi,
  意大利文:
    /\b(il|lo|gli|dei|degli|della|delle|dello|dalla|del diritto|diritto|codice|civile|nella|nel|delle|istituzioni|italia|legge|giuridico|italiano|privato|trattato|dell['’])\b|[ìò]/gi,
  西班牙文:
    /[ñ¿¡]|\b(el|los|las|una ley|del derecho|derecho|leyes|jurídico|del estado|para el|constitución|tratado de derecho|en la|españa|teoría)\b/gi,
  葡萄牙文:
    /[ãõ]|\b(os|dos|das|da|do|direito|portugal|brasil|sobre o|leis|jurídica brasileira)\b/gi,
  荷兰文:
    /\b(het|een|van|nederlands|voor|wettelijke|burgerlijk|wetboek|privaatrecht)\b/gi,
  拉丁文:
    /\b(iuris|juris|romanorum|legibus|iure|iustitia|iustinianus|civili|civilis|corpus iuris)\b/gi,
};
export function detectLanguage(title = "", publisher = "", given = "") {
  const known = lang(given);
  if (known !== unknown) return known;
  const t = String(title || "")
    .normalize("NFKC")
    .trim()
    .slice(0, 650);
  if (!t || !/\p{L}/u.test(t)) return unknown;
  if (
    /[ぁ-ゖァ-ヺ]|[総権弁実釈経労関沢応択辺働遅発総団単戦読価仮拠継変様図対転気]/.test(
      t,
    ) ||
    (/\p{Script=Han}/u.test(t) &&
      /有斐閣|商事法務|岩波書店|東京大学出版会|中央経済社|弘文堂|法律文化社/.test(
        publisher,
      ))
  )
    return "日文";
  if (/\p{Script=Hangul}/u.test(t)) return unknown;
  if (/\p{Script=Han}/u.test(t)) return "中文";
  if (/\p{Script=Cyrillic}/u.test(t))
    return /[іїєґ]/i.test(t) ? unknown : "俄文";
  if (/\p{Script=Greek}/u.test(t))
    return /[\u1f00-\u1fff]/u.test(t) ? "古希腊文" : unknown;
  if (!/\p{Script=Latin}/u.test(t)) return unknown;
  const text = t
    .toLowerCase()
    .replace(/[^\p{L}’' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const scores = Object.entries(signals)
    .map(([key, re]) => ({ key, n: text.match(re)?.length || 0 }))
    .sort((a, b) => b.n - a.n);
  if (scores[0].n > scores[1].n) return scores[0].key;
  if (
    /springer verlag|c\.?\s*h\.?\s*beck|mohr siebeck|duncker|nomos/i.test(
      publisher,
    )
  )
    return "德文";
  if (/dalloz|lgdj|puf\b|lexisnexis france/i.test(publisher)) return "法文";
  if (/giuffr[eè]|laterza|giappichelli/i.test(publisher)) return "意大利文";
  if (
    /\b(press|books|publishing|publishers|routledge|penguin)\b/i.test(publisher)
  )
    return "英文";
  if (text.length < 8 || (!text.includes(" ") && text.length < 11))
    return unknown;
  const ranked = francAll(text, {
    minLength: 8,
    only: ["eng", "fra", "deu", "spa", "por", "ita", "nld"],
  });
  const first = ranked[0];
  if (
    !first ||
    first[0] === "und" ||
    (text.length < 24 && first[1] - (ranked[1]?.[1] || 0) < 0.095)
  )
    return unknown;
  return lang(first[0]);
}
