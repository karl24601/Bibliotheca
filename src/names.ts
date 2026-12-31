export type NameRules = {
  givenFirst?: boolean;
  chars: string;
  split: string;
  protect: string;
};
export const defaultRules: NameRules = {
  givenFirst: false,
  chars: "，,、；/\\",
  split: String.raw`[、；/\\]`,
  protect: "[A-Z]\\.",
};

export function checkRules(rules: NameRules) {
  if (
    !rules ||
    (rules.givenFirst !== undefined && typeof rules.givenFirst !== "boolean") ||
    !["chars", "split", "protect"].every(
      (k) => typeof rules[k as keyof NameRules] === "string",
    )
  )
    throw Error("姓名识别设置无效");
  for (const pattern of [rules.split, rules.protect])
    if (pattern) new RegExp(pattern, "gu");
}

// Literal separators and regex matches share the same protected ranges.
export function splitNames(
  text: string,
  rules: NameRules = defaultRules,
  editing = false,
) {
  const blocked = new Set<number>();
  if (rules.protect) {
    for (const m of text.matchAll(new RegExp(rules.protect, "gu"))) {
      for (let i = 0; i < m[0].length; i++) blocked.add(m.index + i);
    }
  }
  const cuts = new Map<number, number>();
  if (rules.split) {
    for (const m of text.matchAll(new RegExp(rules.split, "gu"))) {
      const end = m.index + m[0].length;
      if (m.index === end && (end === 0 || end === text.length)) continue;
      let ok = !blocked.has(m.index);
      for (let j = m.index; ok && j < end; j++) if (blocked.has(j)) ok = false;
      if (ok) cuts.set(m.index, end);
    }
  }
  const chars = new Set([...rules.chars, "\r", "\n"]);
  // Mixed delimiters indicate an inverted byline, e.g. "Larenz, Karl / Canaris, Claus-Wilhelm".
  if (
    /[、；/\\]/u.test(text) &&
    (rules.split === defaultRules.split || !rules.split)
  ) {
    chars.delete(",");
    chars.delete("，");
  }
  let i = 0;
  for (const c of text) {
    if (chars.has(c) && !blocked.has(i))
      cuts.set(i, Math.max(cuts.get(i) || 0, i + c.length));
    i += c.length;
  }
  const parts: string[] = [];
  let start = 0;
  for (const [a, b] of [...cuts].sort((x, y) => x[0] - y[0])) {
    if (a < start) continue;
    const part = text.slice(start, a).trim();
    if (part) parts.push(part);
    start = b;
  }
  const tail = text.slice(start);
  if (editing) parts.push(start ? tail.trimStart() : tail);
  else if (tail.trim()) parts.push(tail.trim());
  return parts;
}

export type Credit = { role: string; name: string };
export const roleName = (v: string) =>
  v === "校"
    ? "校对者"
    : v === "注"
      ? "注释者"
      : v === "译"
        ? "译者"
        : v === "评"
          ? "评者"
          : v;
// 5.0 stored a free-form string. Decode old grouped bylines without changing their book IDs.
export function credits(text: string): Credit[] {
  if (!text) return [];
  if (text.startsWith("@names:")) {
    try {
      const rows = JSON.parse(text.slice(7));
      if (
        Array.isArray(rows) &&
        rows.every(
          (x) => typeof x?.role === "string" && typeof x.name === "string",
        )
      )
        return rows;
    } catch {}
  }
  const result: Credit[] = [];
  let previous = "其他责任者";
  // A semicolon may separate people even if each surname has its own comma.
  const rules = /[、；/\\]/u.test(text)
    ? { ...defaultRules, chars: defaultRules.chars.replace(/[，,]/gu, "") }
    : defaultRules;
  for (const value of text.split(/[；;\r\n]/)) {
    const v = value.trim();
    if (!v) continue;
    const pair = v.match(/^([^:：]+)[:：](.*)$/);
    const postfix = pair ? null : v.match(/^(.+?)\s*(译|校|注|评|评者)$/);
    const role = roleName(pair?.[1].trim() || postfix?.[2] || previous);
    const name = pair ? pair[2] : postfix ? postfix[1] : v;
    const names = splitNames(name, rules);
    for (const part of names.length ? names : [""])
      result.push({ role, name: part });
    previous = role;
  }
  return result;
}
export const formatCredits = (rows: Credit[]) =>
  rows.map((p) => (p.role ? p.role + "：" + p.name : p.name)).join("；");
export function creditText(rows: Credit[]) {
  // An intentionally unsplit name may contain a legacy delimiter.
  if (
    rows.some(
      (p) =>
        /[，,、；;\/\\\n\r]/.test(p.name) ||
        !p.role ||
        p.name !== p.name.trim() ||
        /[：:；;\n\r]/.test(p.role),
    )
  )
    return "@names:" + JSON.stringify(rows);
  return formatCredits(rows);
}
export const tidyCredit = (s: string) =>
  creditText(
    credits(s)
      .map((p) => ({ ...p, name: p.name.trim() }))
      .filter((p) => p.name),
  );
export function visibleCredits(text: string) {
  return formatCredits(credits(text));
}
export const containsText = (value: string, q: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .includes(q.trim().normalize("NFKC").toLowerCase());

// Interpret a comma only within an individual catalog byline. Do not reverse
// Chinese lists, existing full-name lists or organization/suffix qualifiers.
export function givenFirstName(raw: string) {
  const s = raw.trim();
  const parts = s.split(/[,，]/u);
  if (parts.length !== 2) return s;
  const [family, given] = parts.map((t) => t.trim());
  const western =
    /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}][\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{M}.'’\-‐‑·\s]*$/u;
  if (!western.test(family) || !western.test(given)) return s;
  if (/^(?:jr|sr|II|III|IV|ed|eds|ph\.?d|inc|ltd|co|gmbh)\.?$/i.test(given))
    return s;
  if (
    /\b(?:press|university|institute|association|society|committee|department|college|corporation|company|foundation|office|verlag|library|group|council)\b/i.test(
      s,
    )
  )
    return s;
  if (
    /\s/.test(family) &&
    /\s/.test(given) &&
    !(
      /^(?:van|von|de|da|del|du|la|di|den|der|le|dos|el|al)\s/i.test(family) ||
      /\./.test(given)
    )
  )
    return s;
  return given + " " + family;
}
