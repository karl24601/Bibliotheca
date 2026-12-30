import { lang } from "./language";
import { credits } from "./names";
import type { Edition } from "./model";

export const roleKeys = ["著", "编", "译", "校", "注"];
export type RoleFormats = Record<string, Record<string, string>>;
export const roleDefaults: Record<string, string[]> = {
  中文: roleKeys,
  日文: ["著", "編", "訳", "校訂", "注釈"],
  英文: ["Author", "Editor", "Translator", "Proofreader", "Annotator"],
  德文: ["Verfasser", "Hrsg.", "Übersetzer", "Korrektor", "Kommentator"],
  法文: ["Auteur", "Dir.", "Traducteur", "Correcteur", "Annotateur"],
  意大利文: [
    "Autore",
    "Curatore",
    "Traduttore",
    "Correttore di bozze",
    "Annotatore",
  ],
  西班牙文: [
    "Autor",
    "Editor",
    "Traductor",
    "Corrector de pruebas",
    "Anotador",
  ],
  葡萄牙文: ["Autor", "Editor", "Tradutor", "Revisor", "Anotador"],
  俄文: ["Автор", "Редактор", "Переводчик", "Корректор", "Комментатор"],
  古希腊文: ["Συγγραφεύς", "Ἐκδότης", "Ἑρμηνεύς", "Διορθωτής", "Σχολιαστής"],
  荷兰文: ["Auteur", "Redacteur", "Vertaler", "Corrector", "Annotator"],
  拉丁文: ["Auctor", "Editor", "Interpres", "Corrector", "Annotator"],
};
let active: RoleFormats = {};
// Store labels by role, so pruning an unused custom role cannot shift another label.
export function setRoleFormats(
  formats: Record<string, string[] | Record<string, string>>,
) {
  if (!formats || typeof formats !== "object" || Array.isArray(formats))
    throw Error("责任方式无效");
  return (active = Object.fromEntries(
    Object.entries(formats).map(([k, v]) => {
      if (
        !k.trim() ||
        !v ||
        typeof v !== "object" ||
        (Array.isArray(v) && v.length !== roleKeys.length) ||
        Object.values(v).some((x) => typeof x !== "string" || x.length > 52)
      )
        throw Error("责任方式无效");
      return [
        lang(k),
        Array.isArray(v)
          ? Object.fromEntries(v.map((x, i) => [roleKeys[i], x]))
          : v,
      ];
    }),
  ));
}
export function roleLabel(
  language: string,
  role: string,
  formats: RoleFormats = active,
) {
  const key = lang(language),
    group = Object.hasOwn(formats, key) ? formats[key] : {};
  return (
    (Object.hasOwn(group, role) && group[role].trim()) ||
    (Object.hasOwn(roleDefaults, key) &&
      roleDefaults[key][roleKeys.indexOf(role)]) ||
    role
  );
}
export function labelsFor(language: string, formats: RoleFormats = active) {
  return roleKeys.map((k) => roleLabel(language, k, formats));
}
const short: Record<string, string> = {
  译者: "译",
  校对者: "校",
  注释者: "注",
  编者: "编",
  著者: "著",
  评者: "评",
};
export function roleKey(role: string) {
  return Object.hasOwn(short, role) ? short[role] : role;
}
// CSV uses the catalog's short codes unless the user has edited the role.
export function csvRole(language: string, role: string) {
  const key = roleKey(role),
    text = roleLabel(language, key);
  return text !== roleLabel(language, key, {}) ? text : key;
}
// CSL "et-al" terms for the built-in languages (Greek uses el-GR).
// Truncation affects the display only. All names remain available for export.
const moreNames: Record<string, string> = {
  中文: "等",
  日文: "ほか",
  英文: " et al.",
  德文: " u. a.",
  法文: " et al.",
  荷兰文: " e.a.",
  意大利文: " et al.",
  西班牙文: " et al.",
  葡萄牙文: " et al.",
  俄文: " и др.",
  拉丁文: " et al.",
  古希腊文: " κ.ά.",
};

function abbreviated<T extends { name: string }>(
  people: T[],
  language: string,
) {
  const names = people.map((p) => p.name).join("");
  const truncated = people.length >= 3;
  const key = lang(language);
  const suffix = Object.hasOwn(moreNames, key) ? moreNames[key] : "…";
  return {
    people: truncated ? people.slice(0, 2) : people,
    truncated,
    suffix: truncated ? suffix : "",
    separator:
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
        names,
      )
        ? "、"
        : ", ",
  };
}
export function primaryNames(e: Edition) {
  const { people, separator, suffix } = abbreviated(
    e.people.filter((p) => p.name.trim()),
    e.language,
  );
  return people.map((p) => p.name.trim()).join(separator) + suffix;
}
export function responsibilityLines(e: Edition) {
  return [e.people, credits(e.credit)].flatMap((rows, section) => {
    const grouped = new Map<string, { name: string; id: string }[]>();
    for (const p of rows) {
      const key = roleKey(p.role);
      if (!p.name.trim()) continue;
      if (!grouped.has(key)) grouped.set(key, []);
      grouped
        .get(key)!
        .push({ name: p.name.trim(), id: "id" in p ? String(p.id) : "" });
    }
    return Array.from(grouped, ([k, people]) => ({
      section,
      role: roleLabel(e.language, k),
      ...abbreviated(people, e.language),
    }));
  });
}
