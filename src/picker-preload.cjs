"use strict";
// Sandboxed, isolated renderer. No bridge is exposed to the catalog page.
// Respond on demand, without waiting for subresources or serializing the page.
const { ipcRenderer } = require("electron");
function capture() {
  const out = [];
  const escape = (s) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const add = (tag, s, attrs = "") => {
    if (s) out.push("<" + tag + attrs + ">" + escape(s) + "</" + tag + ">");
  };
  const take = (selector) =>
    document.querySelector(selector)?.textContent?.trim().slice(0, 8192);
  add("title", document.title);
  add(
    "h1",
    take("h1"),
    document.querySelector(".work-title") ? ' class="work-title"' : "",
  );
  add("h2", take("h2"));
  if (location.hostname.endsWith(".duxiu.com")) {
    out.push(
      escape((document.body?.innerText || "").slice(0, 100000)).replace(
        /\n/g,
        "<br>",
      ),
    );
    return out.join("\n");
  }
  const info = document.getElementById("info");
  if (info)
    out.push(
      '<div id="info">' +
        info.innerHTML.slice(0, 85000).replace(/<\/?div\b[^>]*>/gi, " ") +
        "</div>",
    );
  for (const node of Array.from(
    document.querySelectorAll(
      'script[type="application/ld+json"],script#__NEXT_DATA__',
    ),
  ).slice(0, 32)) {
    const next = node.id === "__NEXT_DATA__";
    if (next && !location.hostname.endsWith("worldcat.org")) continue;
    const raw = node.textContent;
    if (!raw || raw.length > 5500000) continue;
    let text = raw;
    if (next) {
      try {
        const record = JSON.parse(raw)?.props?.pageProps?.record;
        if (!record) continue;
        const fields = [
          "title",
          "creator",
          "publicationDate",
          "edition",
          "publisherName",
          "publisher",
          "publicationLanguage",
          "translator",
          "editor",
        ];
        const reduced = Object.fromEntries(fields.map((k) => [k, record[k]]));
        text = JSON.stringify({ props: { pageProps: { record: reduced } } });
      } catch {
        continue;
      }
    }
    if (text.length <= 300000)
      out.push(
        (next
          ? '<script id="__NEXT_DATA__">'
          : '<script type="application/ld+json">') +
          text.replace(/<\/script/gi, "<\\/script") +
          "</script>",
      );
  }
  for (const el of Array.from(
    document.querySelectorAll('[itemprop="author"], .ContributorLink__name'),
  ).slice(0, 100)) {
    add(
      "span",
      el.textContent?.trim().slice(0, 1000),
      el.hasAttribute("itemprop")
        ? ' itemprop="author"'
        : ' class="ContributorLink__name"',
    );
  }
  for (const k of ["datePublished", "publisher"]) {
    const el = document.querySelector('[itemprop="' + k + '"]');
    if (el)
      add(
        "span",
        (el.getAttribute("content") || el.textContent || "")
          .trim()
          .slice(0, 1200),
        ' itemprop="' + k + '"',
      );
  }
  add(
    "p",
    take('[data-testid="publicationInfo"]'),
    ' data-testid="publicationInfo"',
  );
  return out.join("\n").slice(0, 900000);
}
if (process.isMainFrame) {
  ipcRenderer.on("bibliotheca:read", (_event, id, expected, complete) => {
    let html = "";
    if (location.href === expected)
      try {
        html = complete
          ? document.documentElement.outerHTML.slice(0, 5000000)
          : capture();
      } catch {}
    ipcRenderer.send("bibliotheca:metadata", id, location.href, html);
  });
}
