import { decodeText } from "./citations";
import {
  detectLanguage,
  lang,
  unknown,
  readPeople,
  type Edition,
} from "./model";
import { limit } from "./feedCodec";

export type FeedRules = { split: string; pattern: string };
// These editable expressions are the only title recognition rules.
export const defaultFeedRules: FeedRules = {
  split: String.raw`(?<=[》〉」』”’"'»])\s*[、，,；;|｜/&和与及]*\s*(?=[《〈「『“‘"'«])`,
  pattern: String.raw`(?:^.*[(（]评论[:：]\s*(.+)[)）]$|《(.+?)》|〈(.+?)〉|「(.+?)」|『(.+?)』|«(.+?)»|“(.+?),?”|‘(.+?),?’(?![a-z])|"(.+?),?"|(?<![a-z])'(.+?),?'(?![a-z])|^(.+?)(?= by .+ review\b))(?: by (?<author>.+?)(?= review\b|$))?`,
};
export type Candidate = Partial<Edition> & {
  title: string;
  source: string;
  book: boolean;
  link: string;
};
function clean(s: string) {
  for (let i = 0; i < 3; i++) {
    const before = s;
    s = decodeText(
      s
        .replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, " ")
        .replace(/<\/?(?:p|div|br|li|h[1-6]|hr)\b[^>]*>/gi, " \n ")
        .replace(/<\/?[a-z][^>]*>/gi, ""),
    ).replace(/&(?:rsquo|#8217);/gi, "’");
    if (s === before) break;
  }
  return s
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[^\S\n]+/g, " ")
    .trim();
}
function parseDocument(xml: string) {
  if (xml.length > limit || /<!ENTITY\b|<!DOCTYPE[^>]*\[/i.test(xml))
    throw Error("订阅源大小或文档声明不受支持");
  const parser = new DOMParser();
  const raw = xml.trim().replace(/<!DOCTYPE[^>]*>/gi, "");
  let doc = parser.parseFromString(raw, "application/xml");
  const failed = () => !!doc.getElementsByTagNameNS("*", "parsererror").length;
  if (failed()) {
    const repaired = raw
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "")
      .replace(
        /<!\[CDATA\[[\s\S]*?\]\]>|&(?!(?:amp|lt|gt|apos|quot|#\d+|#x[\da-f]+);)/gi,
        (x) => (x === "&" ? "&amp;" : x),
      )
      .replace(
        /<!\[CDATA\[[\s\S]*?\]\]>|(<\/?)(?:dc|dcterms|content|atom|prism):([\w-]+)/gi,
        (x, a, b) => (a ? a + b : x),
      );
    doc = parser.parseFromString(repaired, "application/xml");
    if (failed()) throw Error("订阅源 XML 不完整或格式有误");
  }
  if (
    !/^(?:rss|rdf|feed|channel|item|entry)$/i.test(
      doc.documentElement.localName,
    )
  )
    throw Error("未收到 RSS 或 Atom 文档");
  return doc;
}
const direct = (el: Element, key: string) =>
  Array.from(el.children).filter(
    (c) =>
      c.localName.toLowerCase() === key.toLowerCase() && c.prefix !== "media",
  );
const val = (el: Element, key: string) =>
  clean(direct(el, key)[0]?.textContent || "");
export function parseFeed(
  xml: string,
  name: string,
  onTitle?: (title: string) => void,
): Candidate[] {
  const doc = parseDocument(xml),
    root = doc.documentElement;
  const container = direct(root, "channel")[0] || root;
  const entries = [
    ...Array.from(doc.getElementsByTagNameNS("*", "item")),
    ...Array.from(doc.getElementsByTagNameNS("*", "entry")),
  ];
  const source = name || val(container, "title");
  onTitle?.(source.trim());
  const defaultLang =
    val(container, "language") || root.getAttribute("xml:lang") || "";
  const results: Candidate[] = [];
  for (const el of entries.slice(0, 1200)) {
    const title = val(el, "title");
    if (!title) continue;
    const date =
      val(el, "published") ||
      val(el, "pubDate") ||
      val(el, "date") ||
      val(el, "updated");
    const names = Array.from(
      new Set(
        [...direct(el, "creator"), ...direct(el, "author")]
          .map((a) => val(a, "name") || a.textContent?.trim())
          .filter(Boolean),
      ),
    ).join("、");
    const link =
      direct(el, "link")
        .find(
          (l) =>
            l.hasAttribute("href") &&
            (!l.hasAttribute("rel") || l.getAttribute("rel") === "alternate"),
        )
        ?.getAttribute("href") || val(el, "link");
    const declared = val(el, "language") || el.getAttribute("xml:lang") || "";
    const press = val(el, "publicationName") || val(el, "publisher");
    const language = detectLanguage(title, press, declared || defaultLang);
    results.push({
      title,
      author: names,
      people: readPeople(names),
      year: date.match(/\d{4}/)?.[0] || "",
      language,
      publisher: press || source,
      source,
      book: false,
      link: /^https?:\/\//.test(link) ? link : "",
    });
  }
  return results;
}

export async function filterFeed(
  items: Candidate[],
  rules: FeedRules,
): Promise<Candidate[]> {
  const { pattern, split } = rules;
  if (!pattern && !split) return items;
  const hits: [number, string, string][] = await window.desktop.service({
    action: "feedFilter",
    params: { pattern, split, rows: items.map((v) => v.title) },
  });
  return hits.map(([index, title, author]) => {
    const raw = items[index];
    if (!title) return raw;
    // A review's writer and date are not book metadata.
    const detected = detectLanguage(title);
    return {
      title,
      author,
      people: readPeople(author),
      year: "",
      publisher: "",
      book: true,
      source: raw.source,
      link: raw.link,
      language: detected === unknown ? lang(raw.language) : detected,
    };
  });
}
