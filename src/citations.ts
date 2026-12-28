import {
  detectLanguage,
  unknown,
  readPeople,
  creditText,
  editionNumber,
  type Edition,
  splitNames,
} from "./model";
import {
  defaultCitationRules,
  citationStyles,
  type CitationRules,
  stylesOf,
} from "./citationRules";
export type { CitationRules } from "./citationRules";

export function decodeText(text: string) {
  return text.replace(
    /&(#(?:x[\da-f]+|\d+)|quot|apos|amp|lt|gt|nbsp|ldquo|rdquo|lsquo|rsquo|laquo|raquo);/gi,
    (_, code: string) => {
      const chars: Record<string, string> = {
        quot: '"',
        apos: "'",
        amp: "&",
        lt: "<",
        gt: ">",
        nbsp: " ",
        ldquo: "“",
        rdquo: "”",
        lsquo: "‘",
        rsquo: "’",
        laquo: "«",
        raquo: "»",
      };
      if (code[0] !== "#") return chars[code.toLowerCase()] || "";
      const n =
        code[1].toLowerCase() === "x"
          ? parseInt(code.slice(2), 16)
          : +code.slice(1);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    },
  );
}
// Select a balanced pair. Apostrophes inside names and titles are not quote boundaries.
export function quotedTitles(text: string) {
  const pairs: Record<string, string> = {
    "《": "》",
    "「": "」",
    "『": "』",
    "“": "”",
    "‘": "’",
    '"': '"',
    "'": "'",
    "«": "»",
    "„": "“",
  };
  const list: { value: string; start: number; end: number; mark: string }[] =
    [];
  for (let i = 0; i < text.length && list.length < 20; i++) {
    const mark = text[i],
      end = pairs[mark];
    if (!end) continue;
    if (mark === "'" && /[a-zÀ-ž0-9]/i.test(text[i - 1] || "")) continue;
    let depth = 1;
    for (let j = i + 1; j < text.length && j - i < 500; j++) {
      if (mark !== end && text[j] === mark) depth++;
      if (text[j] !== end) continue;
      if (
        (end === "'" || end === "’") &&
        /[a-zÀ-ž]/i.test(text[j + 1] || "") &&
        /[a-zÀ-ž]/i.test(text[j - 1] || "")
      )
        continue;
      if (--depth === 0) {
        const value = text.slice(i + 1, j).trim();
        if (value) list.push({ value, start: i, end: j + 1, mark });
        i = j;
        break;
      }
    }
  }
  return list;
}
const clean = (s: string) =>
  s.trim().replace(/^[，,：:。;；\s]+|[\s，,、。;；：:]+$/gu, "");
const unquote = (s: string) => {
  const hit = quotedTitles(s)[0];
  return hit && hit.start === 0 && hit.end === s.length ? hit.value : s;
};
function stripPrefix(s: string, exclude: string) {
  let t = s
    .trim()
    .replace(
      /^(?:[\[〔【（(［]\s*\d+\s*[\]〕】）)］]|\d+[.)、．]|[①-⑳])\s*/,
      "",
    );
  const terms = exclude
    .split(/[\n,，；;]+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  for (let pass = 0; pass < 8; pass++) {
    const term = terms.find(
      (x) =>
        t.toLowerCase().startsWith(x.toLowerCase()) &&
        !(/[a-z]$/i.test(x) && /[a-z]/i.test(t[x.length] || "")),
    );
    if (!term) break;
    t = t.slice(term.length).replace(/^[\s:：，,]+/u, "");
  }
  return t;
}

const yearRe = /(?:1\d|20|21)\d\d/;
const eastEd = /(?:第\s*)?[\d〇零一二三四五六七八九十百]+\s*版|初版/;
function styleOf(s: string, mark?: string) {
  if (
    /\b(corpus [ij]uris|[ij]uris civilis|de legibus|de [ij]ure|de re publica|institutiones|iustinianus|digesta|iustiniani)\b/i.test(
      s,
    )
  )
    return "拉丁文";
  if (mark === "『" || mark === "「" || /[ぁ-ゖァ-ヺ]/.test(s)) return "日文";
  if (mark === "《") return "中文";
  if (/[\u3400-\u9fff]/.test(s))
    return /頁|有斐閣|商事法務|中央経済社|民法総則|岩波書店/.test(s) &&
      s.includes("・")
      ? "日文"
      : "中文";
  if (
    /\(\d{4}[a-z]?\)\.\s+[A-Z]|translated by |\d+(?:st|nd|rd|th) ed\./i.test(s)
  )
    return "英文";
  if (
    /(?:\b(?:Vgl\.|Siehe|Aufl\.|Auflage|Hrsg\.|Verlag|Bd\.|Rn\.|S\.\s*\d|BGB|StGB|NJW|BeckOK|Staudinger|MüKo)|§\s*\d|[äöüß])/i.test(
      s,
    )
  )
    return "德文";
  if (
    /\b(?:padova|giuffrè|torino|bologna|roma|milano|napoli|laterza|diritto|civile italiano|a cura di|cfr\.|trad\. di|codice|riv\.|diretto da|edizione)\b|\d+ª/i.test(
      s,
    )
  )
    return "意大利文";
  if (
    /(?:\b(?:LGDJ|PUF|PUAM|paris|droz|dalloz|thèse|coll\.|dir\.|droit|rev\.|lexisnexis|trad\. par|defrénois)|éd\.|«)/i.test(
      s,
    )
  )
    return "法文";
  if (
    /\b(?:press|published|ed\.|editions|edition|translated by|publisher|journal)\b|(?:\(\d{4}\)\.\s|\d+(?:st|th|nd|rd)\s+ed\.)/i.test(
      s,
    )
  )
    return "英文";
  const title = s.split(/[,，]/)[1] || s;
  const result = detectLanguage(title);
  if (
    result === unknown &&
    /^[\p{L}.'-]+,\s+[^,]+[.]\s+.+[.]\s+.+,\s*\d{4}/u.test(s)
  )
    return "英文";
  return result;
}
type Fields = Record<string, string>;
function east(
  s: string,
  key: string,
  quotes: ReturnType<typeof quotedTitles>,
): Fields {
  const jp = key === "日文",
    first = quotes[0];
  const row: Fields = {};
  let tail = "";
  if (first) {
    row.标题 = first.value;
    row.作者 = clean(s.slice(0, first.start));
    tail = s.slice(first.end);
  } else if (jp && s.includes("・")) {
    const m = s.match(/^(.+?)・(.+?)(?:\s*\d+頁)?\s*[（(](.*)$/);
    if (!m) return row;
    row.作者 = m[1];
    row.标题 = m[2];
    tail = m[3];
  } else return row;
  if (jp) {
    row.作者 = row.作者
      .replace(/，\s*(?=[A-Z](?:[.．]|$))/g, " ")
      .replace(/[（(]([^（）()]+?)\s*訳[)）]$/, (_, v) => {
        row.译者 = v;
        return "";
      })
      .replace(/ほか/g, "")
      .replace(/[＝=]/g, "、");
    if (/^[\p{Script=Han}ぁ-ん]+・[\p{Script=Han}ぁ-ん]+$/u.test(row.作者))
      row.作者 = row.作者.replaceAll("・", "、");
    if (first?.mark === "「" && quotes[1]?.mark === "『") {
      row.丛书 = quotes[1].value;
      const editor = clean(s.slice(first.end, quotes[1].start)).match(
        /^(.+?)編$/,
      )?.[1];
      if (editor) row.合编 = editor;
      tail = s.slice(quotes[1].end);
    }
    const group =
      Array.from(
        tail.matchAll(/[（(]([^（）()]*[12]\d{3}[^（）()]*)[）)]/g),
      ).at(-1)?.[1] || tail;
    const parts = group.split(/[,、，]/).map(clean);
    row.出版社 =
      parts.find(
        (x) => x && !eastEd.test(x) && !yearRe.test(x) && !/\d+頁/.test(x),
      ) || "";
    if (first?.mark === "「" && !quotes[1])
      row.期刊 = clean(tail.split(/[（(]|[0-9０-９]+[号巻頁]/)[0]);
    if (!row.丛书)
      row.丛书 = tail.match(/^[（(]([^（）()]+)[）)]\s*[（(]/)?.[1] || "";
    row.年份 = group.match(yearRe)?.[0] || "";
  } else {
    const journal = quotes[1] && /^\s*[，,]?\s*(?:载于?|见)?\s*《/.test(tail);
    if (journal) row.期刊 = quotes[1].value;
    if (quotes[1] && !journal) {
      row.丛书 = quotes[1].value;
      row.合编 =
        tail.match(/载(?:于)?\s*([^，,：:]+?)(?:主编|编)[：:]/)?.[1] || "";
      tail = s.slice(quotes[1].end);
    }
    const split = tail
      .replace(/[（(][^()（）]{0,40}[)）]/g, "")
      .split(/[，,。；;]/)
      .map(clean)
      .filter(Boolean);
    const seq: Record<string, string> = {
      翻译: "译者",
      译: "译者",
      校对: "校对者",
      校: "校对者",
      注释: "注释者",
      注: "注释者",
      编: "合编",
    };
    for (const x of split) {
      const r = x.match(/^(.{1,95}?)(翻译|译|校对|校|注释|注|编)$/);
      if (r) row[seq[r[2]]] = [row[seq[r[2]]], r[1]].filter(Boolean).join("、");
      else if (!journal) {
        const press = x
          .replace(/^.*?[:：]\s*/, "")
          .match(
            /^(.+?(?:出版社|书局|书店|公司|印书馆|集团|文库|出版中心|大学出版部|社))(?=\s*\d{4}|$)/,
          )?.[1];
        if (press) row.出版社 = press;
        else if (/^.+?[12]\d{3}\s*年版/.test(x))
          row.出版社 = clean(x.split(yearRe)[0]);
      }
    }
    if (
      !row.出版社 &&
      !journal &&
      split.length >= 2 &&
      yearRe.test(split[1]) &&
      !/(?:译|校|注)$/.test(split[0])
    )
      row.出版社 = split[0];
    row.年份 = tail.match(yearRe)?.[0] || "";
  }
  row.版次 = tail.replace(/[12]\d{3}\s*年版/g, "").match(eastEd)?.[0] || "";
  return row;
}
const westEd =
  /\b(\d{1,3})\s*(?:(?:st|nd|rd|th)?\s+ed(?:ition)?\.?|\.?\s*(?:Aufl(?:age)?|Ed)\.|(?:e|er|re|ère|ème|eme|ᵉ|ʳᵉ)\s*éd(?:ition)?\.?|[ªa°]\s*ed\.?)/i;
const imprint = (v: string) =>
  clean(v)
    .replace(/[.]$/, "")
    .replace(/^[^:]{1,60}:\s*/, "")
    .trim();
function closeInitial(name: string) {
  return /(?:^|[ .-])[A-Z]$/.test(name) ? name + "." : name;
}
function western(s: string, key: string): Fields {
  const row: Fields = {};
  const text = s
    .replace(/，/g, ",")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s*(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:).*$/i, "")
    .trim();
  const edition = text.match(westEd);
  row.版次 = edition?.[1] || "";
  const years = Array.from(
    text.matchAll(/(?:^|[,(.\s])((?:1\d|20|21)\d\d)(?=\b|[).,])/g),
  );
  row.年份 = years.at(-1)?.[1] || "";
  if (key === "德文") {
    const note = text.match(
      /^(.{2,96}?)\/([^,\/]{1,78}?)\s*(?:,\s*|\()(?:(?:\d+\.\s*(?:Aufl|Ed)\.)\s*,?\s*)?(?:\d{1,2}\.\d{1,2}\.)?((?:1\d|20|21)\d\d)(?=[),\s]|$)/i,
    );
    if (note) return { ...row, 标题: note[1], 作者: note[2], 年份: note[3] };
    const juris = text.match(/^([^,]+?)\s+in:\s*([^,]+),\s*([^,]+),/i);
    if (juris)
      return { ...row, 标题: juris[3], 作者: juris[1], 合编: juris[2] };
  }
  if (key === "英文") {
    const apa = text.match(
      /^(.{1,550}?)\s*\(((?:1\d|20|21)\d\d)[a-z]?\)\.\s+(.+)$/,
    );
    const date = text.match(/^(.{1,250}?)\.\s+((?:1\d|20|21)\d\d)\.\s+(.+)$/);
    const trans = text.match(
      /(?:translated by|trans\.\s+by|trans\.)\s+(.+?)(?=[,)]|\.\s+[A-Z][a-z]{2}|$)/i,
    );
    if (trans) row.译者 = imprint(trans[1]);
    if (apa || date) {
      const m = (apa || date)!;
      row.作者 = date && !apa ? closeInitial(m[1]) : m[1];
      row.年份 = m[2];
      let rest = m[3].replace(/(?:https?:\/\/|doi:).*/i, "").trim();
      rest = rest.replace(
        /\s*\(([^()]+?)\)\s*(?=\.)/g,
        (part, info: string) => {
          if (!/(?:ed\.|edition|trans\.)/i.test(info)) return part;
          const tr = info.match(/(.+?),\s*Trans\./i);
          if (tr) row.译者 = tr[1];
          return "";
        },
      );
      const split = rest.match(/^(.+?)[.?!]\s+(.*)$/);
      row.标题 = split ? split[1] : imprint(rest);
      row.出版社 = imprint(
        (split?.[2] || "")
          .replace(/^(?:\d+\w*\s+ed\.|Translated by .+?\.)\s*/i, "")
          .split(/,\s*\d/)[0],
      );
      return row;
    }
    const article = text.match(
      /^(.{1,200}?)[.,]\s+["“](.{2,350}?)["”][.,]?\s+([^,0-9]+?)(?:\s*,?\s*(?:vol\.|\d|no\.|\())/i,
    );
    if (article)
      return {
        ...row,
        作者: closeInitial(article[1]),
        标题: article[2].replace(/[.,]$/, ""),
        期刊: imprint(article[3]),
      };
    const end = text.match(
      /^(.*?)(?:,\s*|\s+)([12]\d{3})[.,)]?(?:\s+(?:pp?\.?\s*)?\d.*)?$/,
    );
    if (end) {
      const core = end[1].replace(/\s*\(\s*$/, "");
      const note = core.match(
        /^(.+?),\s*(.+?)(?:,\s*(?:\d+\w*\s+ed\.,?\s*)?)?\s*\(([^()]+)$/i,
      );
      if (note)
        return {
          ...row,
          作者: note[1],
          标题: note[2].replace(/,\s*\d+\w*\s+ed\.$/i, ""),
          出版社: imprint(note[3]),
        };
      const bibliog = core.match(
        /^(.{2,220}?)\.\s+((?![A-Z]\.(?:\s|$)).{2,}?[.?!])\s+(.+)$/,
      );
      if (
        bibliog &&
        !/^(?:[A-Z]\.\s*)+[A-Z]$/.test(bibliog[1]) &&
        !/^(?:.*?,\s*)?\d+\w*\s+ed\./i.test(bibliog[2]) &&
        (!bibliog[1].includes(",") ||
          /^[^,]+,\s*[^,]+(?:,\s*(?:and|&|ed|eds|editor|editors)\b.*)?$/i.test(
            bibliog[1],
          ))
      ) {
        const parts = bibliog[3].replace(
          /^(?:\d+(?:st|nd|rd|th)\s+ed\.|(?:translated|edited) by .+?(?=,|\.\s))[,.\s]*/i,
          "",
        );
        return {
          ...row,
          作者: closeInitial(bibliog[1]),
          标题: imprint(bibliog[2]),
          出版社: imprint(parts),
        };
      }
    }
  }
  let bits = text.split(/\s*,\s*/);
  if (bits.length < 2) return {};
  row.作者 = bits.shift()!;
  if (key === "法文" || key === "意大利文") {
    while (
      bits.length > 2 &&
      /^(?:[A-ZÀ-Ý](?:\.-?[A-Z])?\.\s+[\p{L}-]+|[\p{L}-]+\s+[A-ZÀ-Ý]\.)(?:\s+(?:e|et)\s+.+)?$/u.test(
        bits[0],
      )
    )
      row.作者 += "、" + bits.shift();
  }
  const q = quotedTitles(bits.join(", "))[0];
  if (q && q.start === 0) {
    row.标题 = q.value;
    bits = clean(bits.join(", ").slice(q.end)).split(/\s*,\s*/);
  } else row.标题 = bits.shift()!;
  if (key === "德文" && /^in:\s/i.test(bits[0] || "")) {
    const coll = bits.shift()!.replace(/^in:\s*/i, "");
    if (/\(Hrsg\.\)/.test(coll)) {
      row.合编 = coll.replace(/\s*\(Hrsg\.\)/, "");
      row.丛书 = bits.shift() || "";
    } else row.丛书 = coll;
  }
  if (key === "意大利文" && /^in\s/i.test(bits[0] || "")) {
    const coll = bits.shift()!.replace(/^in\s*/i, "");
    if (/^Riv|[Gg]iur|[Ff]oro|[Rr]ass/.test(coll)) row.期刊 = coll;
    else row.丛书 = coll;
  }
  const city =
    /^(?:Paris|Genève|Lyon|Berlin|München|Heidelberg|Tübingen|Frankfurt am Main|Wien|Bonn|Köln|Hamburg|Stuttgart|Oxford|New York|London|Roma|Padova|Milano|Bologna|Torino|Napoli|Firenze|Venezia|Bari|Pisa|Modena|Palermo|Verona|Cambridge|Chicago|Leiden)(?:[-–/][A-ZÀ-Ý][\p{L}]+)*$/iu;
  for (let b of bits) {
    if (/^(?:pp?\.|S\.|Rn\.|nos?\s|§|ISBN|Art\.|\d+\s+p\.)/i.test(b)) break;
    if (/^coll+\.\s*/i.test(b)) {
      row.丛书 = b
        .replace(/^coll+\.\s*/i, "")
        .replace(/[«»]/g, "")
        .trim();
      continue;
    }
    if (/^(?:a cura di |dir\. |diretto da )/i.test(b)) {
      row.合编 = b.replace(/^(?:a cura di |dir\. |diretto da )/i, "");
      continue;
    }
    if (/\(dir\.\)$/.test(b)) {
      row.合编 = b.replace(/\s*\(dir\.\)$/, "");
      continue;
    }
    if (
      /^(?:in\s|préf\.|th\.|thèse|mémoire|chap\.|vol\.|t\.\s*[\dIVX]|bd\.|aufl\.|éd\.)/i.test(
        b,
      )
    )
      continue;
    if (/^(?:trad\.|trans\.|translated by|übers\.)/i.test(b)) {
      row.译者 = b
        .replace(
          /^(?:trad\.(?:\s+(?:di|par))?|translated by|trans\.|übers\.(?: von)?)\s*/i,
          "",
        )
        .replace(/\.$/, "");
      continue;
    }
    b = b.replace(westEd, "").trim();
    if (
      /^(?:janv|févr|mars|avr|mai|juin|juil|août|sept|oct|nov|déc)\.?\s*\d{4}/i.test(
        b,
      )
    )
      continue;
    b = imprint(b.split(/(?:1\d|20|21)\d\d/)[0].replace(/[\s(]+$/, ""));
    if (!b || city.test(b) || /^[\d.\s-]+$/.test(b)) continue;
    if (!row.出版社 && !row.期刊) row.出版社 = b;
    else if (!row.丛书 && key === "法文") row.丛书 = b;
  }
  return row;
}
function westernNames(input: string, key: string) {
  const reversed = (s: string) =>
    s.replace(/^([^,]+),\s*([^,]+)$/, "$2 $1").trim();
  if (key === "英文") {
    return input
      .replace(/,\s*&\s*/g, " and ")
      .replace(/,\s*and\s+/g, " and ")
      .replace(/([A-Z]\.),\s*(?=[\p{Lu}][\p{L}’'-]+,\s+)/gu, "$1、")
      .split(/、|\s+(?:and|&)\s+/i)
      .map(reversed)
      .join("、");
  }
  return input.replace(/\s+(?:et|e|und|&)\s+/gi, "、");
}

const canonical = (s: string) =>
  s
    .replace(/，|、/g, ",")
    .replace(/：/g, ":")
    .replace(/（/g, "(")
    .replace(/）/g, ")")
    .replace(/\s*([(),:])\s*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
type Captures = Record<string, string>;
// Match template tokens with literal separators, without running user input as code or regex.
function matchTemplate(pattern: string, input: string): Captures | undefined {
  const parts = canonical(pattern).split(/(\{[^{}]+\})/);
  let text = canonical(input);
  if (!text.startsWith(parts[0])) return;
  text = text.slice(parts[0].length);
  const record: Captures = {};
  for (let i = 1; i < parts.length; i += 2) {
    const key = parts[i].slice(1, -1),
      sep = parts[i + 1];
    let end = sep ? text.indexOf(sep) : text.length;
    if (key === "年份" && !sep) end = 4;
    if (!sep && parts[i + 2] === "{年份}") end = text.search(yearRe);
    if (end <= 0 || end > text.length) return;
    const v = text.slice(0, end).trim();
    if (
      (key === "年份" && !/^(?:1\d|20|21)\d\d$/.test(v)) ||
      (key === "版次" &&
        !/^(?:第\s*)?[\d一二三四五六七八九十百]+(?:st|nd|rd|th)?$/i.test(v)) ||
      (key === "出版社" && /[,《》();]|译$|(?:Aufl|ed)\./i.test(v))
    )
      return;
    if (
      (key === "标题" || key === "书名") &&
      /[,;]\s*\d+(?:st|nd|rd|th|\.)\s*(?:Aufl|ed)/i.test(v)
    )
      return;
    record[key] = v;
    text = text.slice(end + sep.length);
  }
  if (text && !/^[，,.。;；\s、（(第]/.test(text)) return;
  return record;
}
export function parseCitation(
  raw: string,
  rules: CitationRules = defaultCitationRules,
  fallbackEdition = "1",
): Partial<Edition> {
  const s = stripPrefix(
    decodeText(raw)
      .slice(0, 20000)
      .replace(/[０-９]/g, (v) => String.fromCharCode(v.charCodeAt(0) - 65248))
      .replace(/\*{1,2}/g, "")
      .replace(/\s+/g, " "),
    rules.exclude,
  );
  if (!s) throw Error("没有可解析的引文。");
  const quotes = quotedTitles(s),
    first = quotes[0];
  let key = rules.style === "自动" ? styleOf(s, first?.mark) : rules.style;
  const choices =
    rules.style === "自动"
      ? Array.from(new Set([key, ...stylesOf(rules)]))
      : [key];
  let cap: Fields = {};
  outer: for (const k of choices) {
    if (!Object.hasOwn(rules.templates, k)) continue;
    const built = (defaultCitationRules.templates[k] || "").split("\n");
    for (const t of rules.templates[k]
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean)) {
      if (built.includes(t) || !/\{(标题|书名)\}/.test(t)) continue;
      const result = matchTemplate(t, s);
      if (result) {
        cap = result;
        key = k;
        break outer;
      }
    }
  }
  const asian = key === "中文" || key === "日文";
  if (!cap.标题 && !cap.书名) {
    const gb = s.match(/(?:^|[.．。]\s*)([^.．。]+?)\s*\[[MJDCA]\]/i);
    if (gb) {
      const rest = s.slice(gb.index! + gb[0].length);
      cap = {
        标题: gb[1],
        作者: s.slice(0, gb.index),
        年份: rest.match(yearRe)?.[0] || "",
        出版社: imprint(
          rest
            .split(yearRe)[0]
            .replace(/^[.．。\s]+/, "")
            .split(/[,，]/)[0],
        ),
        版次: rest.match(eastEd)?.[0] || "",
      };
    } else if (asian) cap = east(s, key, quotes);
    else if (citationStyles.includes(key)) cap = western(s, key);
    if (!cap.标题 && first)
      cap = {
        标题: first.value,
        作者: clean(s.slice(0, first.start)),
        年份: s.slice(first.end).match(yearRe)?.[0] || "",
      };
    if (!cap.标题) {
      const labels = s.split(/\s+[–—|-]\s+/);
      cap = {
        标题: labels[0],
        作者: labels[1] || "",
        年份: labels.slice(2).join(" ").match(yearRe)?.[0] || "",
      };
    }
  }
  const title = unquote(clean(cap.标题 || cap.书名 || ""));
  if (!title) throw Error("没有可识别的题名。");
  const source = clean(cap.作者 || cap.主要责任者 || cap.编者 || "");
  const roleRE =
    /(?:主编|编著|编|編著|編|編者|著|\s*\((?:Hrsg\.?|eds?\.?|dir\.?|a cura di)\)|,\s*(?:eds?|editors?)\.?)$/i;
  const role =
    (cap.编者 && !cap.作者 && !cap.主要责任者) ||
    (roleRE.test(source) && !/(?:著|作者)$/.test(source)) ||
    /编著$/.test(source)
      ? "编"
      : "著";
  const author = source
    .replace(roleRE, "")
    .replace(/等$/, "")
    .replace(/〔([^〕\d]{1,12})〕/g, "[$1]")
    .trim();
  const people = readPeople(asian ? author : westernNames(author, key)).map(
    (p) => ({
      ...p,
      nation:
        p.nation ||
        (key === "中文" && !rules.omit.includes("language") ? "中国" : ""),
      role: role as "编" | "著",
    }),
  );
  const row: Partial<Edition> = {
    title,
    author: people.map((p) => p.name).join("、"),
    people,
    language: key,
    year: cap.年份 || "",
    edition: editionNumber(cap.版次) || fallbackEdition,
    publisher: clean(cap.出版社 || cap.期刊 || ""),
    credit: creditText(
      [
        ["译者", cap.译者],
        ["校对者", cap.校对者],
        ["注释者", cap.注释者],
        ["编者", cap.合编 || (cap.作者 && cap.编者)],
      ].flatMap(([role, value]) =>
        value
          ? splitNames(asian ? value : westernNames(value, key)).map(
              (name) => ({ role, name }),
            )
          : [],
      ),
    ),
  };
  if (cap.丛书) row.series = cap.丛书;
  for (const k of rules.omit) {
    delete row[k];
    if (k === "author") delete row.people;
  }
  return row;
}
