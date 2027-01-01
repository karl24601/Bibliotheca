"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { buildSync } = require("esbuild");
const tmp = fs.mkdtempSync(
  path.join(path.join(__dirname, "build"), "bibliotheca-test-"),
);
const { library, validateData } = require("./build/app/database.cjs"),
  { catalogue } = require("./build/app/files.cjs");
const m = require("./build/app/model.cjs");
const {
  targetURL,
  searchURL,
  fromBookPage,
} = require("./build/app/sources.cjs");
for (const name of [
  "sample",
  "transfer",
  "diagram",
  "diagramPng",
  "views",
  "citations",
  "feeds",
  "research",
]) {
  buildSync({
    entryPoints: ["src/" + name + ".ts"],
    bundle: true,
    platform: "node",
    target: "node24",
    outfile: path.join(tmp, name + ".cjs"),
  });
}
const { sample } = require(path.join(tmp, "sample.cjs"));
const {
  diagram,
  diagramName,
  branchColor,
  defaultRelationColor,
  hexColor,
} = require(path.join(tmp, "diagram.cjs"));
const { csv, ris, zotero, zoteroPath, readRecords, parseCitation } = require(
  path.join(tmp, "transfer.cjs"),
);
function testCloudNotes() {
  const { cloudNotes } = require("./build/app/cloud-notes.cjs");
  const dir = fs.mkdtempSync(path.join(tmp, "云端 脚注-"));
  const wrap = (s) =>
    '<small><span class="docvortex-page-footnote" data-block-type="page_footnote" style="color:#6b7280">' +
    s +
    "</span></small>";
  const body = (text) => ({ type: "text", text });
  const note = (text) => ({ type: "page_footnote", text });
  function run(md, files) {
    for (const [name, json] of Object.entries(files))
      fs.writeFileSync(
        path.join(dir, name),
        typeof json === "string" ? json : JSON.stringify(json),
      );
    return cloudNotes({ entry: "full.md", md, files: Object.keys(files) }, dir);
  }
  const sample = "正文。①还有（1）和（2）。";
  const raised = sample.replace("①", "<sup>①</sup>");
  const a = "① 注釈（上）2 頁以下。",
    b = "① 実例 B。";
  const doc = {
    "document_content_list.json": [
      body(sample),
      note(a),
      { type: "footer", text: "页脚" },
      { type: "table_footnote", text: "表注" },
      { type: "image_footnote", text: "图注" },
      { ...body(sample), page_idx: 1 },
      { ...note(b), page_idx: 1 },
    ],
  };
  const out = [raised, wrap(a), raised, wrap(b)].join("\n\n");
  assert.equal(run(sample + "\n\n" + sample, doc), out);
  assert.equal(run(out, doc), out);
  assert.equal(run([raised, wrap(a), sample].join("\n\n"), doc), out);
  assert.equal(
    run(sample, { "content_list.json": [body(sample), note(a), note(a)] }),
    raised + "\n\n" + wrap(a),
  );
  const items = [body(sample), note(a)];
  assert.equal(
    run(sample, {
      "layout.json": {
        pdf_info: [
          {
            para_blocks: [body(sample)],
            discarded_blocks: [
              { type: "page_footnote", lines: [{ spans: [{ content: a }] }] },
            ],
          },
        ],
      },
      "content_list.json": items,
    }),
    raised + "\n\n" + wrap(a),
  );
  assert.equal(
    run(sample, {
      "content_list_v2.json": [
        [
          {
            type: "paragraph",
            content: { paragraph_content: [{ content: sample }] },
          },
          {
            type: "page_footnote",
            content: { page_footnote_content: [{ content: a }] },
          },
        ],
      ],
    }),
    raised + "\n\n" + wrap(a),
  );
  const discarded = (text, y) => ({
    type: "discarded",
    bbox: [20, y, 980, y + 40],
    text,
  });
  const old = {
    "content_list.json": [
      body(sample),
      discarded("① 页眉", 10),
      discarded("52", 950),
      discarded("（1）项目", 870),
      discarded("② 未见对应标记", 835),
      discarded(a, 810),
    ],
  };
  assert.equal(run(sample, old), raised + "\n\n" + wrap(a));
  for (const m of ["（1）", "(1)", "〔1〕", "1", "⑧", "*", "ⅳ"]) {
    const prose = "正文中的" + m + "与" + m + "不动。";
    assert.equal(
      run(prose, {
        "structured_content.json": {
          pages: [
            {
              blocks: [
                body(prose),
                { type: "page_footnote", content: m + " 原文" },
              ],
            },
          ],
        },
      }),
      prose + "\n\n" + wrap(m + " 原文"),
    );
  }
  assert.equal(
    run(sample, { "layout.json": "{", "other.json": items }),
    sample,
  );
  assert.equal(
    run(sample, {
      "content_list.json": [body(sample), { type: "footer", text: "文字" }],
    }),
    sample,
  );
  assert.equal(
    run("正文", {
      "content_list.json": [note("① A <img src=x onerror=bad> & B")],
    }),
    "正文\n\n" + wrap("① A &lt;img src=x onerror=bad&gt; &amp; B"),
  );
  assert.equal(
    run("段末<sup>1</sup> 原注", {
      "content_list.json": [note("原注"), note("补注")],
    }),
    "段末<sup>1</sup> 原注\n\n" + wrap("补注"),
  );
  assert.equal(
    run("内容①和②", {
      "content_list.json": [body("内容①和②"), note("① 甲"), note("② 乙")],
    }),
    "内容<sup>①</sup>和<sup>②</sup>\n\n" + wrap("① 甲") + "\n\n" + wrap("② 乙"),
  );
  const pages = [],
    md = [],
    expected = [];
  for (let i = 0; i < 200; i++) {
    const s = "第 " + i + " 段内容。①";
    md.push(s);
    expected.push(s.replace("①", "<sup>①</sup>"));
    const blocks = [body(s)];
    for (let j = 0; j < 10; j++) {
      const n = j ? "〔" + j + "〕 第 " + i + " 页注释" : a;
      blocks.push(note(n));
      expected.push(wrap(n));
    }
    pages.push({ blocks });
  }
  const stress = { "structured_content.json": { pages } };
  const result = run(md.join("\n\n"), stress);
  assert.equal(result, expected.join("\n\n"));
  assert.equal(run(result, stress), result);
  console.log(
    "PASS cloud notes, partial and repeated notes, 200 pages / 2000 notes, no duplicate on re-import",
  );
}

function testLegacy() {
  const file = path.join(tmp, "Bibliotheca.sqlite3");
  const db = new DatabaseSync(file);
  db.exec(
    "CREATE TABLE topics(name TEXT,pos INTEGER); CREATE TABLE works(id TEXT,pos INTEGER,type TEXT,topic TEXT,note TEXT,star INTEGER,sample INTEGER,color INTEGER); CREATE TABLE editions(id TEXT,pos INTEGER,work TEXT,title TEXT,author TEXT,edition TEXT,year TEXT,publisher TEXT,credit TEXT,language TEXT,identifier TEXT,original TEXT); CREATE TABLE relations(work TEXT,target TEXT,kind TEXT); CREATE TABLE subscriptions(name TEXT,url TEXT); CREATE TABLE preferences(name TEXT,value TEXT); CREATE TABLE files(path TEXT,edition_id TEXT)",
  );
  db.exec(
    "INSERT INTO topics VALUES('法理学',0); INSERT INTO works VALUES('main',0,'专著','法理学','笔记',0,0,0); INSERT INTO editions VALUES('z',0,'main','中文题名','[英] 甲','初版','2008','甲社','乙译','中文','','g'),('z2',1,'main','另名','甲','二版','2009','乙社','丙译','zh-CN','','g'),('g',2,'main','English title','Alpha','1st','2002','A','','English','','');INSERT INTO files VALUES('local.pdf','g')",
  );
  db.close();
  const raw = fs.readFileSync(file);
  const upgraded = library(tmp);
  const d = upgraded.read();
  assert.equal(d.works.length, 2);
  assert.equal(d.works[0].editions.length, 2);
  assert.equal(d.works[0].topic, "A");
  assert.equal(d.works[0].editions[0].people[0].nation, "英国");
  assert.equal(d.works[0].editions[0].people[0].name, "甲");
  assert.equal(d.works[1].editions[0].language, "英文");
  assert.equal(d.works[0].links[0].to, d.works[1].id);
  assert.equal(upgraded.links().get("local.pdf"), "g");
  assert.equal(m.connections(d.works[1], d.works)[0].work.id, "main");
  upgraded.close();
  assert.deepEqual(fs.readFileSync(file), raw);
  console.log(
    "PASS old database read-only upgrade, cross-language split, edition IDs and linked files",
  );
}
async function checkNewFeatures() {
  assert.equal(m.ordinal("2"), "第 2 版");
  assert.equal(m.ordinal("12"), "第 12 版");
  assert.equal(m.ordinal("102"), "第 102 版");
  assert.equal(m.editionNumber("第二版"), "2");
  assert.deepEqual(m.credits("乙译；校：丙；注：丁；评者：甲"), [
    { role: "译者", name: "乙" },
    { role: "校对者", name: "丙" },
    { role: "注释者", name: "丁" },
    { role: "评者", name: "甲" },
  ]);
  const makeBook = (year) =>
    m.newWork("A", { title: "法学方法论", year, author: "甲" });
  const first = makeBook("1999"),
    second = makeBook("2012");
  assert.equal(m.missing([first]), "");
  for (const obj of [
    { title: "", year: "2020", author: "甲" },
    { title: "甲", year: "2020" },
    { title: "甲", author: "乙" },
  ])
    assert.ok(m.missing([m.newWork("A", obj)]));
  assert.equal(
    m.newest([first.editions[0], second.editions[0]])[0].year,
    "2012",
  );
  const match = (name, works = [first, second]) =>
    m.smartMatch([{ id: "file", name: name + ".pdf" }], works);
  assert.deepEqual(match("法学方 1999", [first]), []);
  assert.deepEqual(match("法学方法论"), []);
  assert.deepEqual(match("法学方法", [first]), [
    { id: "file", match: first.editions[0].id },
  ]);
  assert.deepEqual(match("法学方法论 2012"), [
    { id: "file", match: second.editions[0].id },
  ]);
  const { vault } = require("./build/app/vault.cjs"),
    { service } = require("./build/app/online.cjs");
  let stored;
  const keychain = vault(
    {
      isAsyncEncryptionAvailable: async () => true,
      getSelectedStorageBackend: () => "gnome_libsecret",
      encryptStringAsync: async (s) => Buffer.from("mock" + s),
      decryptStringAsync: async (b) => ({ result: b.toString().slice(4) }),
    },
    {
      get: (k, d) => stored || d,
      set: (k, v) => {
        stored = v;
      },
    },
  );
  const [row] = await keychain.settings({
    name: "测试密钥",
    expiry: "2099-12-31",
    token: "test-secret",
  });
  assert.deepEqual(Object.keys(row).sort(), ["expiry", "id", "name"]);
  assert(!JSON.stringify(stored).includes("test-secret"));
  assert.equal(await keychain.secret(row.id), "test-secret");
  await assert.rejects(() =>
    keychain.settings({ name: "过期", expiry: "2000-01-01", token: "test" }),
  );
  await keychain.settings({ op: "remove", id: row.id });
  await assert.rejects(() => keychain.secret(row.id));
  const fetch = global.fetch,
    requests = [];
  global.fetch = async (url, opt) => {
    requests.push(opt);
    return opt.method === "PUT"
      ? new Response("")
      : Response.json({
          data: {
            file_urls: ["https://test.invalid/upload"],
            batch_id: "test",
          },
        });
  };
  try {
    const params = {
      token: "test",
      bytes: new Uint8Array([1, 2, 3]),
      start: 201,
      end: 400,
    };
    assert.ok((await service("ocr", { ...params, end: 401 })).error);
    assert.ok((await service("ocr", { ...params, start: 0 })).error);
    assert.ok((await service("ocr", { ...params, start: 402 })).error);
    assert.equal(requests.length, 0);
    assert.equal((await service("ocr", params)).id, "test");
    assert.equal(JSON.parse(requests[0].body).files[0].page_ranges, "201-400");
    assert.equal(requests[1].method, "PUT");
    const large = path.join(tmp, "test200.pdf");
    fs.writeFileSync(large, "");
    fs.truncateSync(large, 200_000_000);
    const sendFile = async () =>
      service("ocr", { ...params, bytes: await fs.openAsBlob(large) });
    assert.equal((await sendFile()).id, "test");
    assert.equal(requests[3].body.size, 200_000_000);
    fs.truncateSync(large, 200_000_001);
    assert.equal((await sendFile()).error, "单个文件大小不能超过 200 MB");
    assert.equal(requests.length, 4);
    console.log(
      "PASS OCR 200 MB file-backed upload, 200 MB plus one byte blocked before request",
    );
  } finally {
    global.fetch = fetch;
  }
  console.log(
    "PASS numeric editions, roles, required fields, smart matching, key handling and OCR range fixtures",
  );
}
async function testVersion5() {
  const labels = {
    中文: ["第 1 版", "第 2 版", "第 3 版"],
    日文: ["第 1 版", "第 2 版", "第 3 版"],
    英文: ["1st ed.", "2nd ed.", "3rd ed."],
    德文: ["1. Aufl.", "2. Aufl.", "3. Aufl."],
    法文: ["1ʳᵉ éd.", "2ᵉ éd.", "3ᵉ éd."],
  };
  for (const [language, expected] of Object.entries(labels))
    assert.deepEqual(
      [1, 2, 3].map((n) => m.ordinal(String(n), language)),
      expected,
    );
  assert.deepEqual(
    [11, 12, 13, 21, 22, 23, 111].map((n) => m.ordinal(String(n), "en")),
    [
      "11th ed.",
      "12th ed.",
      "13th ed.",
      "21st ed.",
      "22nd ed.",
      "23rd ed.",
      "111th ed.",
    ],
  );
  const numbered = m.renumber([m.volume(1), m.volume(2)], []);
  assert.deepEqual(
    numbered.map((x) => x.no),
    ["上册", "下册"],
  );
  const three = m.renumber([...numbered, m.volume(3)], numbered);
  assert.deepEqual(
    three.map((x) => x.no),
    ["上册", "中册", "下册"],
  );
  const four = m.renumber([...three, m.volume(4)], three);
  assert.deepEqual(
    four.map((v) => v.no),
    ["第 1 卷", "第 2 卷", "第 3 卷", "第 4 卷"],
  );
  assert.deepEqual(m.renumber(four.slice(0, 3), four), three);
  three[1].no = "分则";
  assert.deepEqual(
    m.renumber(three.slice(0, 2), three).map((x) => x.no),
    ["上册", "分则"],
  );
  const one = m.newWork(
    "A.a",
    {
      title: "法哲学基本问题",
      people: [m.person("阿图尔·考夫曼", "德国", "kauf", "编")],
      series: "法律译丛",
      year: "2001",
      credit: "编纂者：某乙",
    },
    "讲稿",
  );
  one.tags = ["法律实证主义", "法哲学"];
  const e = one.editions[0];
  const data = m.organize({
    ...m.empty(),
    aliases: { kauf: ["Arthur Kaufmann"] },
    works: [one],
  });
  assert.equal(e.people[0].role, "编");
  assert.deepEqual(m.organize({ ...data, works: [] }).terms.tags, []);
  assert.deepEqual(
    m.organize({ ...data, works: [{ ...one, tags: ["法哲学"] }] }).terms.tags,
    ["法哲学"],
  );
  assert.deepEqual(
    m.organize({ ...data, works: [{ ...one, tags: [] }, one] }).terms.tags,
    one.tags,
  );
  assert.equal(data.terms.forms.includes("讲稿"), true);
  assert.equal(data.terms.roles.includes("编纂者"), true);
  assert.deepEqual(data.relations, ["文献译介", "理论回应"]);
  assert.deepEqual(m.migrate(JSON.parse(JSON.stringify(data))), data);
  for (const text of [
    csv([one]),
    ris([one]),
    JSON.stringify([zotero(one, e)]),
  ]) {
    const w = readRecords(text, "A.a").works[0];
    assert.equal(w.editions[0].series, e.series);
    assert.deepEqual(w.tags, text === csv([one]) ? [] : one.tags);
    assert.equal(w.editions[0].people[0].role, "编", text);
  }
  const title = m.haystack(one);
  assert(title.includes("法律实证主义") && title.includes("法律译丛"));
  const names = [
    "【高清】02-法哲学基本问题_扫.pdf",
    "批注版【哲学基本】复印本.pdf",
    "[旧版]阿图尔·考夫曼(编).pdf",
    "(paper)-thur Kaufma.work.pdf",
    "考夫曼.pdf",
  ];
  assert.deepEqual(
    m
      .smartMatch(
        names.map((name, i) => ({ name, id: String(i) })),
        [one],
        data.aliases,
      )
      .map((x) => x.id),
    ["0", "1", "2", "3"],
  );
  const two = m.newWork("A.b", {
    title: "其他书籍",
    people: e.people,
    year: "2003",
  });
  assert.equal(
    m.smartMatch(
      [{ id: "f", name: "任意-考夫曼-插图.pdf" }],
      [one],
      {},
      undefined,
      3,
    )[0].match,
    e.id,
  );
  assert.equal(
    m.smartMatch([{ id: "f", name: names[1] }], [one], {}, undefined, 5).length,
    0,
  );
  assert.throws(() => m.smartMatch([], [], {}, undefined, 0));
  let top;
  assert.deepEqual(
    m.smartMatch([{ name: names[2], id: "x" }], [one, two], {}, (_, s) => {
      top = s;
    }),
    [],
  );
  assert.equal(top.length, 2);
  assert.equal(
    m.smartMatch(
      [{ name: "藏书_阿图尔考夫曼-2003.pdf", id: "x" }],
      [one, two],
    )[0].match,
    two.editions[0].id,
  );
  const hidden = diagram([one], data.catalog, new Set(), {
    hidden: ["空白领域", "文献编码", "文献数量"],
  });
  assert(hidden.nodes.every((n) => !n.code));
  assert.equal(hidden.nodes.filter((n) => !n.work).length, 3);
  const folder = path.join(tmp, "v5");
  let db = library(folder);
  db.save(data);
  db.close();
  db = library(folder);
  assert.deepEqual(db.read(), data);
  const archive = Buffer.from(
    "UEsDBBQAAAAIAAatnV0gNVjZBwAAAAUAAAASAAAAd2VpcmQvdW5yZWxhdGVkLm1kyy/JSC0CAFBLAwQUAAAACAAGrZ1dZDw5t1UAAABQAAAADAAAAHRlc3QvZnVsbC5tZAFQAK//IyDkuabnm67mtYvor5UKCuWOn+aWhyDOsc6yzrM8c3VwPjE8L3N1cD4KCiFbXShpbWFnZXMv5Zu+LnBuZykKCjEuIOW3suacieiEmuazqApQSwMEFAAACAgABq2dXXQf1qI/AAAARAAAABMAAAB0ZXN0L2ltYWdlcy/lm74ucG5n6wzwc+flkuJiYGDg9fRwCQLSjCDMwQIkt8rwMAEpbk8Xx5CKW8l//sszMDMzMbxf7DoTKMzg6ernss4poQkAUEsDBBQAAAAIAAatnV35SCyUCAAAAAYAAAAWAAAAdGVzdC9pbWFnZXMvdW51c2VkLnBuZyvNKy1OTQEAUEsDBBQAAAAIAAatnV2M2/AOBQAAAAMAAAARAAAAdGVzdC9vcmlnaW5hbC5wZGYrSEkDAFBLAwQUAAAAAAAGrZ1dgcz25IoAAACKAAAAGgAAAHRlc3QvZG9jX2NvbnRlbnRfbGlzdC5qc29uW3sicGFnZV9pZHgiOiAwLCAidHlwZSI6ICJwYWdlX2Zvb3Rub3RlIiwgInRleHQiOiAiMS4g5bey5pyJ6ISa5rOoIn0sIHsicGFnZV9pZHgiOiAwLCAidHlwZSI6ICJwYWdlX2Zvb3Rub3RlIiwgInRleHQiOiAiMi4g6KGl5Zue6ISa5rOoIn1dUEsBAhQDFAAAAAgABq2dXSA1WNkHAAAABQAAABIAAAAAAAAAAAAAAIABAAAAAHdlaXJkL3VucmVsYXRlZC5tZFBLAQIUAxQAAAAIAAatnV1kPDm3VQAAAFAAAAAMAAAAAAAAAAAAAACAATcAAAB0ZXN0L2Z1bGwubWRQSwECFAMUAAAICAAGrZ1ddB/Woj8AAABEAAAAEwAAAAAAAAAAAAAAgAG2AAAAdGVzdC9pbWFnZXMv5Zu+LnBuZ1BLAQIUAxQAAAAIAAatnV35SCyUCAAAAAYAAAAWAAAAAAAAAAAAAACAASYBAAB0ZXN0L2ltYWdlcy91bnVzZWQucG5nUEsBAhQDFAAAAAgABq2dXYzb8A4FAAAAAwAAABEAAAAAAAAAAAAAAIABYgEAAHRlc3Qvb3JpZ2luYWwucGRmUEsBAhQDFAAAAAAABq2dXYHM9uSKAAAAigAAABoAAAAAAAAAAAAAAIABlgEAAHRlc3QvZG9jX2NvbnRlbnRfbGlzdC5qc29uUEsFBgAAAAAGAAYAhgEAAFgCAAAAAA==",
    "base64",
  );
  const { results, extractMarkdown } = require("./build/app/results.cjs");
  const originalMD =
    "# 书目测试\n\n原文 αβγ<sup>1</sup>\n\n![](images/图.png)\n\n1. 已有脚注\n";
  testCloudNotes();
  const cloudMD =
    originalMD +
    '\n\n<small><span class="docvortex-page-footnote" data-block-type="page_footnote" style="color:#6b7280">2. 补回脚注</span></small>';
  {
    const { reading } = require("./build/app/reading.cjs");
    const stage = fs.mkdtempSync(path.join(folder, "raw-"));
    const dest = fs.mkdtempSync(path.join(folder, "read-"));
    const pages = [];
    for (let i = 1; i <= 300; i++) {
      const markers = ["①", "1", "〔1〕", "（1）", "⑦", "7", "⑦"];
      pages.push(
        markers
          .map(
            (n, j) =>
              "正文<sup>" +
              n +
              '</sup>。文中（1）\n\n<small><span class="docvortex-page-footnote" data-block-type="page_footnote" style="color:#6b7280">' +
              n +
              " 菅野 815 頁，注釈労組法（上）2 頁以下，盛·総論 14 頁以下等。 " +
              i +
              "-" +
              j +
              "</span></small>",
          )
          .join("\n\n"),
      );
    }
    pages.push("原有[^7]\n\n[^7]: <a href='https://example.org'>注</a>");
    const md = pages.join("\n\n");
    fs.writeFileSync(
      path.join(stage, "structured_content.json"),
      JSON.stringify({
        pages: [
          { blocks: [{ type: "page_footnote", content: "1. 其他文字" }] },
        ],
      }),
    );
    const saved = reading(
      { entry: "full.md", files: ["full.md", "structured_content.json"], md },
      stage,
      dest,
    );
    assert.deepEqual(saved.files, ["full.md"]);
    assert(
      fs.readFileSync(path.join(dest, saved.entry)).equals(Buffer.from(md)),
    );
    fs.rmSync(stage, { recursive: true });
    fs.rmSync(dest, { recursive: true });
    console.log(
      "PASS original Markdown and HTML notes, 300 pages, 2100 repeated markers",
    );
  }
  assert.equal(extractMarkdown(archive), originalMD);
  assert.throws(() => extractMarkdown(archive.subarray(12)));
  const unsafe = Buffer.from(
    "UEsDBBQAAAAIAFOslF26Gqd/BgAAAAQAAAASAAAAd2VpcmQvVW5yZWxhdGVkLm1ky80sTgYAUEsDBBQAAAAIAFOslF0/U62vIwAAAB4AAAAMAAAAdGVzdC9mdWxsLm1kAR4A4f8jIOS5puebrua1i+ivlQoK5Y6f5paHIM6xzrLOswpQSwMEFAAACAgAU6yUXXQf1qI/AAAARAAAABMAAAB0ZXN0L2ltYWdlcy/lm74ucG5n6wzwc+flkuJiYGDg9fRwCQLSjCDMwQIkt8rwMAEpbk8Xx5CKW8l//sszMDMzMbxf7DoTKMzg6ernss4poQkAUEsDBBQAAAAAAFOslF1Fb5jMEwAAABMAAAAPAAAAdGVzdC9ub3Rlcy5qc29uW3sibm90ZSI6IuiEmuazqCJ9XVBLAwQUAAAACABTrJRdgHqZ+wkAAAAHAAAADQAAAC4uL2VzY2FwZS5wbmfLzCtLzMlMAQBQSwECFAMUAAAACABTrJRduhqnfwYAAAAEAAAAEgAAAAAAAAAAAAAAgAEAAAAAd2VpcmQvVW5yZWxhdGVkLm1kUEsBAhQDFAAAAAgAU6yUXT9Tra8jAAAAHgAAAAwAAAAAAAAAAAAAAIABNgAAAHRlc3QvZnVsbC5tZFBLAQIUAxQAAAgIAFOslF10H9aiPwAAAEQAAAATAAAAAAAAAAAAAACAAYMAAAB0ZXN0L2ltYWdlcy/lm74ucG5nUEsBAhQDFAAAAAAAU6yUXUVvmMwTAAAAEwAAAA8AAAAAAAAAAAAAAIAB8wAAAHRlc3Qvbm90ZXMuanNvblBLAQIUAxQAAAAIAFOslF2Aepn7CQAAAAcAAAANAAAAAAAAAAAAAACAATMBAAAuLi9lc2NhcGUucG5nUEsFBgAAAAAFAAUAMwEAAGcBAAAAAA==",
    "base64",
  );
  assert.throws(() => extractMarkdown(unsafe), /文件路径/);
  const bad = Buffer.from(archive);
  bad[bad.indexOf(Buffer.from("脚注"))] ^= 1;
  assert.throws(() => extractMarkdown(bad));
  let opened = "",
    revealed = "";
  const original = global.fetch;
  global.fetch = async () => new Response(archive);
  const start = () =>
    results({
      db,
      folder,
      demo: false,
      service: async (a, p) => {
        assert.equal(a, "ocr");
        assert(p.token);
        return { state: "done", url: "https://mock.invalid/result.zip" };
      },
      secret: async (id) => "temp-token",
      shell: {
        openPath: async (p) => {
          opened = p;
          return "";
        },
        showItemInFolder: (p) => {
          revealed = p;
        },
      },
    });
  let h = start();
  try {
    const booksDir = path.join(folder, "book-test");
    fs.mkdirSync(booksDir);
    const item = {
      name: "本地图书.pdf",
      full: path.join(booksDir, "本地图书.pdf"),
    };
    fs.writeFileSync(item.full, "pdf");
    {
      const cli = require("./build/app/mineru.cjs");
      assert.equal(cli.pages({ start: 1, end: null }), "all");
      assert.equal(cli.pages({ start: 8, end: null }), "8-r1");
      assert.equal(cli.pages({ start: 10, end: 10 }), "10");
      assert.equal(cli.pages({ start: 2, end: 350 }), "2-350");
      for (const [start, end] of [
        [0, 2],
        [2, 1],
        [3, 3.5],
        [1, NaN],
        [1, undefined],
      ]) {
        assert.throws(() => cli.pages({ start, end }), { mineru: "pages" });
      }
      const tool = path.join(folder, "未安装 工具", "mineru-kit");
      const preference = cli.settings(folder);
      assert.equal(preference.read(), "");
      preference.save(tool);
      assert.equal(cli.settings(folder).read(), tool);
      await assert.rejects(cli.detect(tool), { mineru: "missing" });
      preference.save("");
      const range = { start: 1, end: null };
      assert.throws(() => h.importLocal(item, range, unsafe));
      const { job } = h.importLocal(item, range, archive);
      h.close();
      h = start();
      const [local] = await h.act({ op: "list", source: item.full });
      assert.equal(job, local.id);
      assert.match(
        path.basename(path.dirname(local.location)),
        /^本地图书-all-[a-f0-9]{8}$/,
      );
      assert(local.local && local.exists && !local.batch && !local.keyId);
      assert.equal(fs.readFileSync(local.location, "utf8"), originalMD);
      assert.deepEqual(fs.readdirSync(path.dirname(local.location)).sort(), [
        ".bibliotheca",
        "images",
        "本地图书_P1–末页.md",
      ]);
      assert.deepEqual(
        fs.readdirSync(path.join(path.dirname(local.location), "images")),
        ["图.png"],
      );
      fs.unlinkSync(local.location);
      await h.act({ op: "refresh", id: job });
      assert(!(await h.act({ op: "list" }))[0].exists);
      await h.act({ op: "delete", id: job });
      assert.equal((await h.act({ op: "list" })).length, 0);
      assert(fs.existsSync(item.full));
      console.log(
        "PASS local MinerU ranges, custom path, archive checks, restart and offline removal",
      );
    }
    {
      const range = { start: 1, end: 300, mode: "local" };
      const gate = Promise.withResolvers();
      const pending = h.track(item, range, async (row) => {
        await gate.promise;
        return h.importLocal(item, range, archive, row);
      });
      const [live] = await h.act({ op: "list" });
      assert(live.busy && h.working && live.local && live.state === "running");
      assert.equal(
        (await h.track(item, range, () => assert.fail())).job,
        live.id,
      );
      await assert.rejects(h.act({ op: "delete", id: live.id }));
      assert.equal(db.get("ocrJobs").length, 0);
      gate.resolve();
      assert.equal((await pending).job, live.id);
      assert(!h.working);
      await h.act({ op: "delete", id: live.id });
      await h.track(item, range, async () => ({ issue: "models" }));
      const [failed] = await h.act({ op: "list" });
      assert(
        !h.working &&
          !failed.busy &&
          failed.state === "failed" &&
          failed.issue === "models",
      );
      await h.act({ op: "delete", id: failed.id });
      const cloud = {
        start: 1,
        end: 5,
        mode: "cloud",
        token: "background-test",
      };
      const uploaded = await h.track(item, cloud, async (row) => ({
        job: h.submit(item, cloud, "pending-1", row).id,
      }));
      assert(h.working);
      assert(!JSON.stringify(db.get("ocrJobs")).includes(cloud.token));
      await h.tick();
      const [saved] = await h.act({ op: "list" });
      assert(!h.working && saved.id === uploaded.job && saved.exists);
      assert.match(
        path.basename(path.dirname(saved.location)),
        /^本地图书-p1-5-[a-f0-9]{8}$/,
      );
      assert.equal(saved.batch, "pending-1");
      assert.equal(fs.readFileSync(saved.location, "utf8"), cloudMD);
      await h.act({ op: "delete", id: saved.id });
      console.log(
        "PASS background OCR tracking, deduplication, failure and cloud completion",
      );
    }
    {
      const book = {
        name: "劳动法第5版 925P.pdf",
        full: path.join(booksDir, "劳动法第5版 925P.pdf"),
      };
      fs.writeFileSync(book.full, "pdf");
      const f = catalogue(db, h.syncSources);
      await f.scan(booksDir);
      h.importLocal(book, { start: 51, end: 51 }, archive);
      h.importLocal(book, { start: 51, end: 52 }, archive);
      h.importLocal(book, { start: 51, end: 52 }, archive);
      const old = path.join(
        folder,
        "OCR",
        "Personal",
        "德国物权法-p46-59-" + crypto.randomUUID(),
      );
      fs.mkdirSync(old);
      fs.writeFileSync(path.join(old, "markdown.md"), "原文");
      const unrelated = path.join(
        folder,
        "OCR",
        "Personal",
        "笔记-p1-3-20261230",
      );
      fs.mkdirSync(unrelated);
      fs.writeFileSync(path.join(unrelated, "markdown.md"), "其他");
      await f.scan("");
      fs.unlinkSync(book.full);
      db.set("ocrJobs", []);
      await f.scan(booksDir);
      const rows = await h.act({ op: "list" });
      assert.equal(rows.length, 4);
      assert(rows.every((x) => x.exists));
      assert.equal(new Set(rows.map((r) => r.location)).size, 4);
      const titles = rows.map((x) => path.basename(x.location));
      assert.equal(
        titles.filter((x) => x === "劳动法第5版 925P_P51–52.md").length,
        2,
      );
      assert(titles.includes("劳动法第5版 925P_P51.md"));
      assert(
        rows.some(
          (x) => x.start === 46 && x.end === 59 && x.name === "德国物权法.pdf",
        ),
      );
      for (const r of rows) await h.act({ op: "delete", id: r.id });
      assert(fs.existsSync(path.join(unrelated, "markdown.md")));
      assert.equal((await h.act({ op: "list" })).length, 0);
      console.log(
        "PASS recover old and new OCR bundles without PDF, en dash, single page, duplicates and safe deletion",
      );
    }
    const a = h.submit(item, { start: 1, end: 100, keyId: "a" }, "ab");
    const b = h.submit(
      item,
      { start: 101, end: 300, token: "temporary-key" },
      "cd",
    );
    assert(!JSON.stringify(db.get("ocrJobs")).includes("temporary-key"));
    h.close();
    db.close();
    db = library(folder);
    h = start();
    await h.tick();
    const first = await h.act({ op: "list" });
    assert.equal(first.length, 2);
    assert.equal(first.find((x) => x.id === b.id).state, "retry");
    await h.act({ op: "refresh", id: b.id, token: "new-key" });
    h.close();
    db.close();
    db = library(folder);
    h = start();
    const rows = await h.act({ op: "list", source: item.full });
    assert(rows.every((j) => j.exists));
    assert.equal(rows.find((j) => j.id === a.id).batch, "ab");
    assert.equal(rows.find((j) => j.id === b.id).batch, "cd");
    assert.notEqual(rows[0].location, rows[1].location);
    for (const r of rows)
      assert.equal(fs.readFileSync(r.location, "utf8"), cloudMD);
    for (const r of rows) {
      assert.equal(r.fileCount, 2);
      assert.deepEqual(fs.readdirSync(path.dirname(r.location)).sort(), [
        ".bibliotheca",
        "images",
        r.start === 1 ? "本地图书_P1–100.md" : "本地图书_P101–300.md",
      ]);
      assert.equal(
        fs.readFileSync(
          path.join(path.dirname(r.location), "images", "图.png"),
        )[0],
        137,
      );
    }
    const local = catalogue(db, h.syncSources);
    const scanned = (await local.scan(booksDir)).files[0];
    const ed14 = m.filesFor(db.read().works)[0];
    await local.match(scanned.id, ed14.id);
    const target = m.fileName(ed14, ".pdf");
    assert.equal(
      (await local.rename([{ id: scanned.id, edition: ed14.id, target }])).ok,
      1,
    );
    const dest = path.join(booksDir, target);
    const renamed = await h.act({ op: "list", source: dest });
    assert.equal(renamed.length, 2);
    for (const row of renamed) {
      assert.equal(row.name, target);
      assert(!fs.existsSync(rows.find((v) => v.id === row.id).location));
      assert(row.location.includes(path.parse(target).name.slice(0, 5)));
      assert.equal(fs.readFileSync(row.location, "utf8"), cloudMD);
      assert.equal(
        fs.readFileSync(
          path.join(path.dirname(row.location), "images", "图.png"),
        )[0],
        137,
      );
    }
    fs.renameSync(dest, item.full);
    await local.scan();
    assert.equal((await h.act({ op: "list", source: item.full })).length, 2);
    for (const row of rows) assert(fs.existsSync(row.location));
    console.log("PASS OCR rename across multiple jobs and external rescan");
    const other = path.dirname(rows.find((r) => r.id === b.id).location);
    assert.notEqual(
      other,
      path.dirname(rows.find((r) => r.id === a.id).location),
    );
    for (const op of ["open", "reveal"]) await h.act({ op, id: a.id });
    await assert.rejects(h.act({ op: "copy", id: a.id }), /未知操作/);
    assert.equal(opened, revealed);
    await assert.rejects(h.act({ op: "read", id: a.id }), /未知操作/);
    await h.act({ op: "delete", id: a.id });
    assert(!fs.existsSync(path.dirname(opened)));
    assert(fs.existsSync(path.join(other, "images", "图.png")));
    assert(fs.existsSync(path.join(other, "本地图书_P101–300.md")));
    assert.equal((await h.act({ op: "list" })).length, 1);
    await assert.rejects(
      h.act({ op: "recover", batch: "older-job", keyId: "a" }),
    );
    assert.equal((await h.act({ op: "list" })).length, 1);
    const legacy = h.submit(item, { keyId: "a", start: 1, end: 10 }, "legacy");
    const oldFile = path.join(folder, "OCR", "Personal", legacy.file);
    fs.writeFileSync(oldFile, "4.0 原文");
    await h.tick();
    global.fetch = async () => new Response(unsafe);
    await assert.rejects(
      h.act({ op: "attachments", id: legacy.id }),
      /文件路径/,
    );
    assert.equal(fs.readFileSync(oldFile, "utf8"), "4.0 原文");
    assert(!fs.existsSync(path.join(folder, "OCR", "Personal", "escape.png")));
    global.fetch = async () => new Response(archive);
    await h.act({ op: "attachments", id: legacy.id });
    assert.equal(fs.readFileSync(oldFile, "utf8"), "4.0 原文");
    const bundle = (await h.act({ op: "list" })).find(
      (x) => x.id === legacy.id,
    );
    assert.equal(bundle.fileCount, 2);
    assert.equal(fs.readFileSync(bundle.location, "utf8"), cloudMD);
    const manual = path.join(path.dirname(bundle.location), "私人笔记.md");
    fs.writeFileSync(manual, "保留");
    await h.act({ op: "delete", id: legacy.id });
    assert.equal(fs.readFileSync(manual, "utf8"), "保留");
    assert(!fs.existsSync(bundle.location));
  } finally {
    global.fetch = original;
    h.close();
    db.close();
  }
  console.log(
    "PASS v5: localized editions, custom catalogs, tags and series, arbitrary match windows, tie diagnostics, OCR ZIP, restart, retry, copy, reveal, removal and legacy attachments",
  );
}

function testPeopleRevision() {
  const names = [
    "许家馨，李冠宜,A. B. Smith",
    "Jean-Paul·Test",
    "甲",
    "乙",
    "丙",
  ];
  assert.deepEqual(
    m.splitNames("许家馨，李冠宜,A. B. Smith、Jean-Paul·Test；甲/乙\\丙"),
    names,
  );
  assert.deepEqual(
    m.splitNames("A.B. Hart.乙||Kim-Long·Lee", {
      ...m.defaultRules,
      chars: ".",
      split: "\\|+",
    }),
    ["A.B. Hart", "乙", "Kim-Long·Lee"],
  );
  assert.deepEqual(
    m.splitNames("王，李", { chars: "", split: "", protect: "" }),
    ["王，李"],
  );
  assert.deepEqual(m.splitNames("甲、", { ...m.defaultRules }, true), [
    "甲",
    "",
  ]);
  assert.throws(() => m.checkRules({ ...m.defaultRules, split: "[a" }));
  assert.deepEqual(m.credits("译者：许家馨、李冠宜"), [
    { role: "译者", name: "许家馨" },
    { role: "译者", name: "李冠宜" },
  ]);
  assert.deepEqual(
    m.credits("许家馨、李冠宜 译"),
    m.credits("译者：许家馨、李冠宜"),
  );
  const protectedName = [{ role: "译者", name: "Yang, Amy；II" }];
  assert.deepEqual(
    m.credits(m.tidyCredit(m.creditText(protectedName))),
    protectedName,
  );
  const w = m.newWork("A.b", {
    title: "测试法学",
    year: "2020",
    people: [m.person("甲", "中国", "A"), m.person("乙", "中国", "B", "编")],
    credit: "许家馨、李冠宜 译；校对者：王五、张三",
    volumes: [
      m.volume(1, { credit: "译者：许家馨" }),
      m.volume(2, { credit: "译者：许家馨" }),
    ],
  });
  const prof = m.authors([w], { A: ["H. L. A. Hart", "哈特"], B: ["Hartman"] });
  assert.equal(m.findAuthor(prof, "哈").id, "A");
  assert.equal(m.findAuthor(prof, "hart"), undefined);
  assert.equal(m.findAuthor(prof, "H.L.A. Hart").id, "A");
  assert.equal(m.matchingAuthors(prof, "HART").length, 2);
  assert.equal(prof.length, 2);
  const lines = ris([w]).split("\r\n");
  assert.deepEqual(
    lines.filter((s) => /^(AU|ED|A4)  - /.test(s)),
    ["AU  - 甲", "ED  - 乙", "A4  - 许家馨", "A4  - 李冠宜"],
  );
  assert(!lines.some((s) => s.includes("译者：")));
  assert(!lines.some((s) => s.startsWith("N1  -")));
  const z = zotero(w, w.editions[0]);
  assert.deepEqual(
    z.creators.map((p) => [p.name, p.creatorType]),
    [
      ["甲", "author"],
      ["乙", "editor"],
      ["许家馨", "translator"],
      ["李冠宜", "translator"],
      ["王五", "contributor"],
      ["张三", "contributor"],
    ],
  );
  assert(!("extra" in z));
  const legacyItem = { ...z, extra: "校对者：王五\n校对者：张三" };
  for (const text of [
    ris([w]),
    JSON.stringify([z]),
    JSON.stringify([legacyItem]),
    csv([w]),
  ]) {
    const roundtrip = readRecords(text, "A.b").works[0];
    assert.deepEqual(
      m.credits(roundtrip.editions[0].credit),
      m
        .credits(w.editions[0].credit)
        .filter((p) => text !== ris([w]) || p.role === "译者")
        .map((p) =>
          text === JSON.stringify([z]) && p.role === "校对者"
            ? { ...p, role: "其他责任者" }
            : p,
        ),
    );
    assert.equal(m.authors([roundtrip]).length, 2);
  }
  const prior = m.newWork("A.b", {
    title: "旧版",
    people: [m.person("甲、乙")],
    year: "2001",
  });
  assert.deepEqual(
    ris([prior])
      .split("\r\n")
      .filter((s) => s.startsWith("AU  - ")),
    ["AU  - 甲", "AU  - 乙"],
  );
  const dir = path.join(tmp, "detached");
  let db = library(dir);
  w.editions[0].people[1].detached = true;
  db.save(m.organize({ ...m.empty(), works: [w] }));
  db.set("nameRules", { ...m.defaultRules, chars: "|." });
  db.close();
  db = library(dir);
  assert.equal(db.read().works[0].editions[0].people[1].detached, true);
  assert.equal(db.get("nameRules").chars, "|.");
  db.close();
  console.log(
    "PASS person splitting, exception regexes, aliases, ambiguous matching, unmatch/reopen and per-person RIS/CSV/Zotero creators",
  );
}

function testDirectoryAndLabels() {
  const d = structuredClone(sample);
  const preview = m.siblingPlan(d, "C");
  assert.equal(preview.code, "D");
  assert.equal(preview.map("D.a.1"), "E.a.1");
  assert.equal(preview.map("C.b"), "C.b");
  assert.throws(() => preview.insert("   "));
  assert.deepEqual(d, sample);
  const next = preview.insert(" 新领域 ");
  assert.equal(next.catalog.D.name, "新领域");
  assert.equal(next.catalog.E.name, "民法");
  assert.equal(next.catalog.K.name, sample.catalog.J.name);
  assert.equal(next.catalog["E.d.3"].note, "");
  assert.equal(next.works[6].topic, "E.a.1");
  assert.equal(next.works[6].editions[0].id, d.works[6].editions[0].id);
  for (const w of next.works) {
    const prior = d.works.find((v) => v.id === w.id);
    assert.deepEqual({ ...w, topic: prior.topic }, prior);
    assert.equal(d.catalog[prior.topic].name, next.catalog[w.topic].name);
  }
  validateData(next);
  const mid = m.siblingPlan(next, "E.a").insert("新子目录");
  assert.equal(mid.works[7].topic, "E.d.1");
  assert.equal(mid.catalog["E.b"].name, "新子目录");
  const bottom = m.siblingPlan(mid, "E.a.1").insert("三级测试");
  assert.equal(bottom.catalog["E.a.3"].name, d.catalog["D.a.2"].name);
  assert.equal(bottom.catalog["E.a.2"].name, "三级测试");
  assert.deepEqual(m.children(bottom, "E.a").slice(0, 3), [
    "E.a.1",
    "E.a.2",
    "E.a.3",
  ]);
  const tail = m.recode(
    m.recode(bottom, "", "Z", "末尾", ""),
    "",
    "Z.z",
    "末尾子目录",
    "",
  );
  const after = m.siblingPlan(tail, "Z").insert("次位");
  assert.equal(m.children(after).at(-1), "AA");
  const child = m.siblingPlan(after, "Z.z").insert("次位子目录");
  assert.equal(m.children(child, "Z").at(-1), "Z.aa");
  const from9 = m.recode(child, "", "Z.z.9", "第九", "");
  const ten = m.siblingPlan(from9, "Z.z.9").insert("第十");
  const eleven = m.siblingPlan(ten, "Z.z.9").insert("新第十");
  assert.equal(eleven.catalog["Z.z.11"].name, "第十");
  assert.deepEqual(m.children(eleven, "Z.z"), ["Z.z.9", "Z.z.10", "Z.z.11"]);
  validateData(eleven);
  assert.throws(() => m.removeDomain(eleven, m.loose));
  const pruned = m.removeDomain(eleven, "E");
  assert(!pruned.topics.some((key) => m.inside(key, "E")));
  assert.equal(pruned.works.length, d.works.length);
  assert.equal(pruned.works.filter((w) => w.topic === m.loose).length, 4);
  assert.equal(pruned.catalog.F.name, "商法");
  const emptied = m
    .children(pruned)
    .reduce((a, t) => m.removeDomain(a, t), pruned);
  assert.deepEqual(emptied.topics, []);
  assert(emptied.works.every((w) => w.topic === m.loose));
  const folder = path.join(tmp, "remove-catalog");
  let db = library(folder);
  db.save(d);
  const book = d.works[6].editions[0];
  db.link("local/book.pdf", book.id);
  db.save(eleven);
  db.close();
  db = library(folder);
  assert.deepEqual(db.read(), eleven);
  db.save(emptied);
  db.close();
  db = library(folder);
  assert.deepEqual(db.read(), emptied);
  assert.equal(db.links().get("local/book.pdf"), book.id);
  assert.deepEqual(m.migrate(emptied).topics, []);
  const rebuilt = m.siblingPlan(db.read(), m.loose).insert("重新开始");
  assert.deepEqual(rebuilt.topics, ["A"]);
  db.save(rebuilt);
  db.close();
  const w = structuredClone(d.works[0]);
  const creditsFor = (e) =>
    m
      .responsibilityLines(e)
      .filter((l) => l.section)
      .map((l) => l.people.map((p) => p.name).join(l.separator) + " " + l.role);
  assert.deepEqual(creditsFor(w.editions[0]), ["许家馨、李冠宜 译"]);
  w.editions[0].credit =
    "译者：许家馨；注释者：谢觉哉；译者：李冠宜；校对者：林觉民";
  assert.deepEqual(creditsFor(w.editions[0]), [
    "许家馨、李冠宜 译",
    "谢觉哉 注",
    "林觉民 校",
  ]);
  w.editions[0].credit = "译者：A. Smith；译者：N. López；校对者：E. Müller";
  assert.deepEqual(creditsFor(w.editions[0]), [
    "A. Smith, N. López 译",
    "E. Müller 校",
  ]);
  const graph = diagram(d.works.slice(0, 2), d.catalog, new Set(), {
    relations: d.relations,
    hiddenRelations: [],
  });
  const cards = graph.nodes.filter((n) => n.work);
  assert.equal(cards[0].meta, "H.L.A. 哈特・2011");
  assert.equal(cards[1].meta, "H. L. A. Hart・2012");
  assert.equal(graph.edges[0].kind, "文献译介");
  console.log(
    "PASS inline sibling insertion and rollover, subtree shifts, deletion with empty-catalog restart, linked files, grouped credit labels, graph metadata",
  );
}

async function testRevision3() {
  const multi = structuredClone(sample.works[4]);
  assert.equal(
    m.responsibilityLines(multi.editions[0])[1].people[0].name,
    "张雁深",
  );
  assert(m.haystack(multi).includes("法意"));
  assert.equal(m.publicationLine(multi.editions[0]), "1961・第 1 版・2 册");
  multi.editions[0].edition = "1";
  assert.equal(m.publicationLine(multi.editions[0]), "1961・第 1 版・2 册");
  assert.equal(
    m.publicationLine({ ...multi.editions[0], language: "英文" }),
    "1961・1st ed.・2 册",
  );
  assert.equal(
    m.publicationLine({ ...multi.editions[0], volumes: [] }),
    "1961・第 1 版",
  );

  const langs = {
    中文: "第 2 版",
    英文: "2nd ed.",
    德文: "2. Aufl.",
    日文: "第 2 版",
    法文: "2ᵉ éd.",
    意大利文: "2ª ed.",
    西班牙文: "2.ª ed.",
    葡萄牙文: "2.ª ed.",
    俄文: "2-е изд.",
    古希腊文: "2η έκδ.",
    荷兰文: "2e druk",
    拉丁文: "ed. 2",
  };
  for (const lang of m.empty().terms.languages) {
    assert.equal(m.ordinal("2", lang), langs[lang], lang);
  }
  assert.equal(m.ordinal("2", "it-IT"), "2ª ed.");
  assert.equal(m.ordinal("2", "新增语种"), "2");
  m.setEditionFormats({ 意大利文: "edizione {n}", 自定义: "vol. 1" });
  assert.equal(m.ordinal("7", "ita"), "edizione 7");
  assert.equal(m.ordinal("11", "自定义"), "vol. 11");
  assert.match(
    m.fileName(m.blank({ title: "A", edition: "2", language: "it" }), ".pdf"),
    /edizione 2/,
  );
  m.setEditionFormats({});
  const zh = parseCitation(
    "参见〔英〕哈特：《法律的概念》（第2版），许家馨、李冠宜译，法律出版社2011年版，第13页。",
  );
  assert.deepEqual(
    [
      zh.author,
      zh.people[0].nation,
      zh.title,
      zh.edition,
      zh.publisher,
      zh.credit,
      zh.year,
    ],
    [
      "哈特",
      "英国",
      "法律的概念",
      "2",
      "法律出版社",
      "译者：许家馨；译者：李冠宜",
      "2011",
    ],
  );
  for (const [source, expected] of [
    [
      "See H. L. A. Hart, The Concept of Law, 2nd ed., Oxford University Press, 1994, p. 17.",
      [
        "英文",
        "H. L. A. Hart",
        "The Concept of Law",
        "2",
        "Oxford University Press",
        "1994",
      ],
    ],
    [
      "Vgl. Karl Larenz, Methodenlehre der Rechtswissenschaft, 6. Aufl., Berlin: Springer, 1991, S. 23.",
      [
        "德文",
        "Karl Larenz",
        "Methodenlehre der Rechtswissenschaft",
        "6",
        "Springer",
        "1991",
      ],
    ],
    [
      "山田太郎『民法総則』（第3版，有斐閣，2021年）15頁。",
      ["日文", "山田太郎", "民法総則", "3", "有斐閣", "2021"],
    ],
    [
      "参见王利明：《民法理论》，载《中国法学》2023年第4期，第3页。",
      ["中文", "王利明", "民法理论", "1", "中国法学", "2023"],
    ],
    [
      "Hart, H. L. A. (1994). The Concept of Law. Oxford University Press.",
      [
        "英文",
        "H. L. A. Hart",
        "The Concept of Law",
        "1",
        "Oxford University Press",
        "1994",
      ],
    ],
  ]) {
    const row = parseCitation(source);
    assert.deepEqual(
      [
        row.language,
        row.author,
        row.title,
        row.edition,
        row.publisher,
        row.year,
      ],
      expected,
    );
  }
  const rules = structuredClone(m.defaultCitationRules);
  rules.templates.英文 = "{年份} | {作者} | {标题} | {出版社}";
  rules.exclude = "compare,参见";
  rules.omit = ["year", "publisher"];
  m.checkCitationRules(rules);
  const parsed = parseCitation(
    "Compare 1994 | H.L.A. Hart | The Concept of Law | OUP",
    rules,
  );
  assert.equal(parsed.title, "The Concept of Law");
  assert.equal(parsed.author, "H.L.A. Hart");
  assert(!("year" in parsed || "publisher" in parsed));
  const { quotedTitles } = require(path.join(tmp, "citations.cjs"));
  for (const [open, close] of [
    ["《", "》"],
    ["“", "”"],
    ['"', '"'],
    ["'", "'"],
    ["‘", "’"],
    ["「", "」"],
    ["『", "』"],
  ])
    assert.equal(
      quotedTitles("Review " + open + "O'Neill's Work" + close)[0].value,
      "O'Neill's Work",
    );
  const dx =
    "https://book.duxiu.com/views/specific/4010/bookDetail.jsp?dxNumber=01234";
  const gr = "https://www.goodreads.com/book/show/111.The_Law";
  assert.equal(targetURL(dx), dx);
  assert.equal(targetURL(gr), gr);
  assert.equal(
    targetURL(gr.replace("goodreads.com", "goodreads.com.example.org")),
    "",
  );
  assert.match(searchURL("duxiu", "测试"), /ecode=utf-8/);
  assert.equal(
    fromBookPage(
      "<h2>法哲学</h2><p>【作 者】甲著；乙译</p><p>【出版发行】北京：测试出版社，2011.03</p>",
      dx,
    ).credit,
    "译者：乙",
  );
  assert.equal(
    fromBookPage(
      '<script type="application/ld+json">' +
        JSON.stringify({
          "@type": "Book",
          name: "Book",
          author: [{ name: "Author" }],
          datePublished: "2001",
          inLanguage: "it",
        }) +
        "</script>",
      gr,
    ).language,
    "意大利文",
  );
  console.log(
    "PASS localized edition patterns, citation templates, exclusions, RSS titles, Duxiu and Goodreads",
  );
  const dir = path.join(tmp, "schedule");
  let db = library(dir);
  assert.deepEqual(db.schedule(), { interval: 1, retention: 7 });
  db.save(structuredClone(sample));
  const daily = () =>
    fs.readdirSync(db.backups).filter((x) => x.startsWith("daily-"));
  assert.equal(daily().length, 1);
  const base = new Date();
  base.setHours(12, 0, 0, 0);
  const future = (n) =>
    new Date(base.getFullYear(), base.getMonth(), base.getDate() + n, 12);
  const original = path.join(db.backups, daily()[0]);
  const manual = path.join(db.backups, "daily-2001-01-01.json"),
    foreign = path.join(db.backups, "daily-1999-01-01.json");
  fs.copyFileSync(original, manual);
  db.protectExport(manual);
  fs.writeFileSync(foreign, "{}");
  db.schedule({ interval: 3, retention: 7 }, base);
  db.maintain(future(2));
  assert.equal(daily().length, 3);
  db.maintain(future(3));
  assert.equal(daily().length, 4);
  db.maintain(future(6));
  assert.equal(daily().length, 5);
  db.maintain(future(7));
  assert(!fs.existsSync(original));
  assert(fs.existsSync(manual) && fs.existsSync(foreign));
  assert.equal(daily().length, 4);
  assert.throws(() => db.schedule({ interval: 11, retention: 7 }));
  assert.throws(() => db.schedule({ interval: 1, retention: 0 }));
  db.schedule({ interval: 10, retention: "month" }, new Date(2061, 0, 31, 12));
  const jan = path.join(db.backups, "daily-2061-01-31.json");
  db.maintain(new Date(2061, 1, 27, 12));
  assert(fs.existsSync(jan));
  db.maintain(new Date(2061, 1, 28, 12));
  assert(!fs.existsSync(jan));
  db.close();
  db = library(dir);
  assert.deepEqual(db.schedule(), { interval: 10, retention: "month" });
  db.close();
  console.log(
    "PASS day scheduling, calendar-month expiration, manual and unrelated files protected",
  );
  const call = require("./build/app/online.cjs").service;
  const native = global.fetch;
  let requests = 0;
  try {
    global.fetch = async (url) => {
      requests++;
      assert(!url.includes("fields="));
      return Response.json({
        docs: [
          {
            title: "Result",
            author_name: "Author",
            first_publish_year: 2001,
            language: ["ita"],
          },
          null,
        ],
      });
    };
    const search = () =>
      call("lookup", { query: "network fixture" }, async (url) => {
        if (!url.includes("fields=")) return global.fetch(url);
        requests++;
        assert(url.includes("fields="));
        return new Response("", { status: 503 });
      });
    const [a, b] = await Promise.all([search(), search()]);
    assert.equal(requests, 2);
    assert.deepEqual(a, b);
    assert.equal(a[0].language, "意大利文");
    assert.equal(a[0].author, "Author");
    await search();
    assert.equal(requests, 2);
    const denied = await call(
      "lookup",
      { query: "throttled" },
      async () =>
        new Response("", { status: 429, headers: { "Retry-After": "60" } }),
    );
    assert.match(denied.error, /受限/);
    let crossrefRequests = 0;
    global.fetch = async (url) => {
      crossrefRequests++;
      assert.match(url, /crossref/);
      return Response.json({
        message: {
          items: [
            {
              title: ["Article"],
              published: { "date-parts": [[2004]] },
              author: [{ given: "Herbert", family: "Hart" }],
              editor: [{ name: "Editor One" }],
              translator: [
                { name: "Translator One" },
                { name: "Translator Two" },
              ],
              "edition-number": "3",
            },
          ],
        },
      });
    };
    const paper = () => call("lookup", { query: "paper", article: true });
    const [[item], [same]] = await Promise.all([paper(), paper()]);
    assert.deepEqual(item, same);
    assert.deepEqual(await paper(), [item]);
    assert.equal(crossrefRequests, 1);
    assert.equal(item.title, "Article");
    assert.equal(item.edition, "3");
    assert.deepEqual(
      item.people.map((p) => [p.role, p.name]),
      [
        ["著", "Herbert Hart"],
        ["编", "Editor One"],
      ],
    );
    assert.equal(m.credits(item.credit).length, 2);
  } finally {
    global.fetch = native;
  }
  console.log(
    "PASS Open Library retry, coalescing, cache, rate limits, missing metadata and Crossref",
  );
}

async function testFourthRevision() {
  const examples = [
    ["中文", "法律的概念"],
    ["日文", "民法総則"],
    ["英文", "The Concept of Law"],
    ["德文", "Das Kapital"],
    ["法文", "De l’esprit des lois"],
    ["意大利文", "Istituzioni di diritto civile"],
    ["西班牙文", "El concepto de derecho"],
    ["葡萄牙文", "O conceito de direito"],
    ["俄文", "Теория права"],
    ["未识别语言", "2026!"],
  ];
  for (const [locale, title] of examples)
    assert.equal(m.detectLanguage(title), locale, title);
  assert.deepEqual(
    m.languageOrder([
      "法语",
      "英语",
      "德语",
      "日语",
      "意大利语",
      "中文",
      "en",
      "语种待核",
    ]),
    ["中文", "日文", "英文", "德文", "法文", "意大利文", "未识别语言"],
  );
  const newEdition = m.newWork("A", { title: "法学", author: "王某、[德]甲" })
    .editions[0];
  assert.equal(newEdition.edition, "1");
  assert.deepEqual(
    newEdition.people.map((p) => p.nation),
    ["中国", "德国"],
  );
  assert.equal(
    m.publicationLine({ ...newEdition, year: "2022" }),
    "2022・第 1 版",
  );
  assert.equal(m.ordinal(2, "中文", { 中文: "第{n}版" }), "第 2 版");
  const row = m.forEntry({
    author: "甲、乙、丙、丁",
    title: "法哲学",
    credit:
      "译者：甲；译者：乙；译者：丙；译者：丁；校对者：戊；注释者：王、张、林",
  });
  const lines = m.responsibilityLines(row);
  assert.deepEqual(
    lines.map((g) => [g.role, g.people.length, g.truncated]),
    [
      ["著", 2, true],
      ["译", 2, true],
      ["校", 1, false],
      ["注", 2, true],
    ],
  );
  assert.deepEqual(m.labelsFor("en"), [
    "Author",
    "Editor",
    "Translator",
    "Proofreader",
    "Annotator",
  ]);
  m.setRoleFormats({ 英语: ["A", "E", "T", "P", "N"] });
  assert.equal(
    m.responsibilityLines({ ...row, language: "英文" })[1].role,
    "T",
  );
  m.setRoleFormats({});
  const old = m.normalizedRules({
    style: "德语",
    templates: { 德语: "{标题} | {作者}" },
    exclude: "See",
    omit: [],
  });
  assert.equal(old.style, "自动");
  assert.equal(old.templates.德文, "{标题} | {作者}");
  assert(old.templates.法文);
  assert.deepEqual(Object.values(m.fields), [
    "主要责任者",
    "其他责任者",
    "语言",
    "年份",
    "版次",
    "出版社",
  ]);
  const custom = structuredClone(m.defaultCitationRules);
  custom.templates.西班牙文 = "{标题} :: {作者} :: {出版社} :: {年份}";
  m.checkCitationRules(custom);
  assert.equal(
    parseCitation("El Derecho :: A. Muñoz :: Editorial :: 2000", custom)
      .language,
    "西班牙文",
  );
  for (const [citation, language, author, title, publisher, year, edition] of [
    [
      "参见王某主编：《合同法》（第 3 版），法律出版社 2024 年版，第 9 页。",
      "中文",
      "王某",
      "合同法",
      "法律出版社",
      "2024",
      "3",
    ],
    [
      "Hart, H. L. A. (1994). The concept of law (2nd ed.). Clarendon Press.",
      "英文",
      "H. L. A. Hart",
      "The concept of law",
      "Clarendon Press",
      "1994",
      "2",
    ],
    [
      "Smith, John, and Jane Doe. Justice. 3rd ed., Example Press, 2020.",
      "英文",
      "John Smith、Jane Doe",
      "Justice",
      "Example Press",
      "2020",
      "3",
    ],
    [
      "H. L. A. Hart, The Concept of Law, 2nd ed. (Oxford: Clarendon Press, 1994), 22.",
      "英文",
      "H. L. A. Hart",
      "The Concept of Law",
      "Clarendon Press",
      "1994",
      "2",
    ],
    [
      "塩野宏『行政法』121頁（有斐閣，第五版，2009）",
      "日文",
      "塩野宏",
      "行政法",
      "有斐閣",
      "2009",
      "5",
    ],
    [
      "Musielak/Hau, Grundkurs BGB, 16. Aufl. 2019, S. 8, Rn. 20.",
      "德文",
      "Musielak、Hau",
      "Grundkurs BGB",
      "",
      "2019",
      "16",
    ],
    [
      "MüKoBGB/Busche, 9. Aufl. 2021, BGB § 150 Rn. 2-4.",
      "德文",
      "Busche",
      "MüKoBGB",
      "",
      "2021",
      "9",
    ],
    [
      "Gautier P.-Y., Propriété littéraire et artistique, vol. 1, 9e éd., 2015, Paris, PUF, Droit fondamental, Classiques, 912 p.",
      "法文",
      "Gautier P.-Y.",
      "Propriété littéraire et artistique",
      "PUF",
      "2015",
      "9",
    ],
    [
      "C. Ghisalberti, La codificazione del diritto in Italia, Roma-Bari, Laterza, 2006, p. 15.",
      "意大利文",
      "C. Ghisalberti",
      "La codificazione del diritto in Italia",
      "Laterza",
      "2006",
      "1",
    ],
  ]) {
    const parsed = parseCitation(citation);
    assert.deepEqual(
      [
        parsed.language,
        parsed.author,
        parsed.title,
        parsed.publisher,
        parsed.year,
        parsed.edition,
      ],
      [language, author, title, publisher, year, edition],
      citation,
    );
  }
  assert.equal(
    parseCitation(
      "Theodor Mommsen, Disegno del diritto pubblico romano, trad. di Pietro Bonfante, Milano, 1973, p. 45.",
    ).credit,
    "译者：Pietro Bonfante",
  );
  assert.equal(
    parseCitation(
      "ワインスティン（山本隆司 訳）『アメリカ著作権法』（商事法務研究会、1990年）",
    ).credit,
    "译者：山本隆司",
  );
  console.log(
    "PASS multilingual language detection, role grouping, existing settings, six citation languages, added language",
  );
  const prefDir = path.join(tmp, "rss-pref-migration");
  let prefs = library(prefDir);
  prefs.set("rssSplit", "old-split");
  prefs.set("rssPattern", "old-pattern");
  prefs.set("matchMinimum", 5);
  prefs.close();
  prefs = library(prefDir);
  assert.equal(prefs.get("rssSplit"), null);
  assert.equal(prefs.get("rssPattern"), null);
  assert.equal(prefs.get("matchMinimum"), 5);
  prefs.set("rssRules", { pattern: "", split: "" });
  prefs.close();
  prefs = library(prefDir);
  assert.deepEqual(prefs.get("rssRules"), { pattern: "", split: "" });
  prefs.close();
  const { defaultFeedRules } = require(path.join(tmp, "feeds.cjs"));
  const service = require("./build/app/online.cjs").service;
  const rows = [
    "Book Review: ‘Letters of O’Neill,’ by John Smith",
    "Title by Author Name review – ‘comment’",
    "“一周书评”",
    "未能匹配时保留 RSS 标题！",
    "新闻《别的书名》 (评论: 民法(上))",
    "新书《甲》、『乙』与「丙」",
    'A look at "Civil Law"',
    "‘The Book’",
    "'The Book'",
    "On «Méthode»",
    "论〈法学〉",
  ];
  assert.deepEqual(await service("feedFilter", { ...defaultFeedRules, rows }), [
    [0, "Letters of O’Neill", "John Smith"],
    [1, "Title", "Author Name"],
    [2, "一周书评", ""],
    [3, "", ""],
    [4, "民法(上)", ""],
    [5, "甲", ""],
    [5, "乙", ""],
    [5, "丙", ""],
    [6, "Civil Law", ""],
    [7, "The Book", ""],
    [8, "The Book", ""],
    [9, "Méthode", ""],
    [10, "法学", ""],
  ]);
  assert.deepEqual(
    await service("feedFilter", {
      pattern: "^书名：(?<title>.+)$",
      rows: ["《默认不再生效》", "书名：法哲学"],
    }),
    [
      [0, "", ""],
      [1, "法哲学", ""],
    ],
  );
  await assert.rejects(
    () => service("feedFilter", { pattern: "[", rows }),
    /正则表达式/,
  );
  const bytes = Buffer.concat([
    Buffer.from(
      '<?xml version="1.0" encoding="gbk"?><rss><channel><item><title>',
    ),
    Buffer.from("b7a8c9cc", "hex"),
    Buffer.from("</title></item></channel></rss>"),
  ]);
  const xml = await service(
    "feed",
    { url: "https://example.org/rss" },
    async (u) =>
      u.endsWith("/rss")
        ? new Response("", { status: 302, headers: { Location: "/books" } })
        : new Response(bytes),
  );
  assert(xml.includes("法商"));
  await assert.rejects(
    () =>
      service(
        "feed",
        { url: "https://example.org/rss" },
        async () => new Response("", { status: 403 }),
      ),
    /403/,
  );
  console.log(
    "PASS RSS transport, redirect, GBK, book review bylines and regular expression filtering",
  );
}

function testSupplement() {
  const entry = structuredClone(sample.works[0].editions[0]);
  entry.credit = "译者：许家馨；注释者：林某";
  entry.edition = "";
  entry.publisher = "";
  const profiles = m.authors(sample.works);
  const extra = parseCitation(
    "［英］哈特、作者乙：《另题》（第 3 版），许家馨、李冠宜译，林某校，示例出版社2020年版。",
  );
  const next = m.supplementEdition(entry, extra, profiles);
  assert.equal(next.title, entry.title);
  assert.equal(next.year, entry.year);
  assert.equal(next.id, entry.id);
  assert.equal(next.edition, "3");
  assert.equal(next.publisher, "示例出版社");
  assert.deepEqual(
    next.people.map((x) => x.name),
    ["H.L.A. 哈特", "作者乙"],
  );
  assert.deepEqual(next.people[0], entry.people[0]);
  assert.deepEqual(m.credits(next.credit), [
    { role: "译者", name: "许家馨" },
    { role: "注释者", name: "林某" },
    { role: "译者", name: "李冠宜" },
    { role: "校对者", name: "林某" },
  ]);
  assert.deepEqual(m.supplementEdition(next, extra, profiles), next);
  const twice = m.supplementEdition(
    next,
    { author: "H. L. A. Hart", edition: "7", language: "英文", year: "2026" },
    profiles,
  );
  assert.deepEqual(twice, next);
  const withBlanks = m.supplementEdition(
    {
      ...entry,
      credit: "译者：许家馨；译者：",
      people: [entry.people[0], m.person()],
    },
    extra,
    profiles,
  );
  assert.equal(withBlanks.people.length, 2);
  assert.equal(m.credits(withBlanks.credit)[1].name, "李冠宜");
  assert.equal(entry.edition, "");
  assert.equal(
    m.supplementEdition({ ...entry, edition: "1" }, extra, profiles).edition,
    "1",
  );
  assert.equal(
    m.supplementEdition({ ...entry, edition: "1" }, extra, profiles, true)
      .edition,
    "3",
  );
  const page = fromBookPage(
    '<h1>另一题名</h1><div id="info">作者: [英] 哈特 / 新作者<br/>出版社: 测试出版社<br/>译者: 许家馨 / 李冠宜<br/>版次: 第 4 版<br/>校对: 甲<br/>丛书: 译丛</div>',
    "https://book.douban.com/subject/6803346/",
  );
  const updated = m.supplementEdition(entry, page, profiles);
  assert.deepEqual(
    updated.people.map((p) => p.name),
    ["H.L.A. 哈特", "新作者"],
  );
  assert.equal(updated.edition, "4");
  assert.equal(updated.series, "译丛");
  assert.deepEqual(
    m.credits(updated.credit).map((n) => n.name),
    ["许家馨", "林某", "李冠宜", "甲"],
  );
  console.log(
    "PASS selective bibliography enrichment, roles, aliases, empty rows and idempotence",
  );
}

async function testDesktopRevision() {
  const m7 = ["中文", "日文", "英文", "德文", "法文", "意大利文", "拉丁文"];
  assert.deepEqual(m.commonLanguages, m7);
  assert.deepEqual(m.stylesOf(m.normalizedRules(m.defaultCitationRules)), m7);
  assert.deepEqual(m.empty().terms.languages, [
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
  ]);
  assert.deepEqual(m.empty().relations, ["文献译介", "理论回应"]);
  assert.deepEqual(m.extensions("*.PDF、.cbz, .md   .MD"), [
    "pdf",
    "cbz",
    "md",
  ]);
  assert.throws(() => m.extensions(".pdf ../test"));
  assert.equal(
    m.fileName(
      m.blank({ title: "test", year: "2011" }),
      ".pdf",
      "标题（年份）",
    ),
    "test（2011）.pdf",
  );
  const named = (
    language,
    author,
    title,
    year,
    edition,
    ext = ".pdf",
    rules = m.namingGroups(),
  ) =>
    m.fileName(
      m.blank({
        language,
        author,
        title,
        year,
        edition,
        publisher: "出版社",
        credit: "译者：乙",
      }),
      ext,
      rules,
    );
  for (const e of ["", "1", "初版", "1st ed."]) {
    assert.equal(
      named("中文", "奥拉夫・穆托斯特", "德国强制执行法", "2019", e),
      "奥拉夫·穆托斯特：《德国强制执行法》（2019 年）.pdf",
    );
    assert.equal(
      named("en", "H. L. A. Hart", "The Concept of Law", "1961", e),
      "H. L. A. Hart, The Concept of Law, 1961.pdf",
    );
  }
  assert.equal(
    named("中文", "奥拉夫 · 穆托斯特", "德国强制执行法", "2019", "2"),
    "奥拉夫·穆托斯特：《德国强制执行法》（2019 年第 2 版）.pdf",
  );
  assert.equal(
    named("日文", "甲", "AI法2026年", "2026", "3"),
    "甲：《AI 法 2026 年》（2026 年第 3 版）.pdf",
  );
  assert.equal(
    named(
      "德文",
      "Olaf Muthorst",
      "Grundzüge des Zwangsvollstreckungsrechts",
      "2015",
      "2",
    ),
    "Olaf Muthorst, Grundzüge des Zwangsvollstreckungsrechts, 2015, 2. Aufl.pdf",
  );
  assert.equal(
    named("英文", "H. L. A. Hart", "The Concept of Law", "2012", "3"),
    "H. L. A. Hart, The Concept of Law, 2012, 3rd ed.pdf",
  );
  assert.equal(
    named("法文", "A", "Droit", "2000", "2"),
    "A, Droit, 2000, 2ᵉ éd.pdf",
  );
  assert(m.validNaming(m.namingGroups()));
  assert(
    !m.validNaming([
      ...m.namingGroups(),
      { languages: ["英文"], format: "{标题}" },
    ]),
  );
  assert(!m.validNaming([{ languages: [], format: "{标题}" }]));
  m.setEditionFormats({ 中文: "修订第{n}版", 波兰文: "wyd. {n}" });
  assert.equal(
    named("中文", "甲", "法", "2026", "2"),
    "甲：《法》（2026 年修订第 2 版）.pdf",
  );
  assert.equal(
    named("波兰文", "A", "Test", "2000", "3", ".epub", [
      { languages: ["波兰文"], format: m.westernNaming },
    ]),
    "A, Test, 2000, wyd. 3.epub",
  );
  m.setEditionFormats({});
  const catalog = m.empty();
  assert.deepEqual(catalog.countries, []);
  catalog.terms.languages.push("波兰文");
  const work = m.newWork(
    "A",
    {
      language: "英文",
      people: [m.person("A", "瑞士")],
      volumes: [m.volume(1, { credit: "审订：甲" })],
    },
    "测试",
  );
  const used = m.organize({ ...catalog, works: [work] });
  assert.deepEqual(used.countries, ["瑞士"]);
  assert(
    used.terms.roles.includes("审订") && used.terms.forms.includes("测试"),
  );
  m.setRoleFormats({ 英文: { 审订: "Reviser" } });
  assert.equal(
    m.responsibilityLines({ ...work.editions[0], credit: "审订：甲" })[1].role,
    "Reviser",
  );
  m.setRoleFormats({});
  const unused = m.organize({ ...used, works: [] });
  assert.deepEqual(unused.countries, []);
  assert.deepEqual(unused.terms.roles, m.roles);
  assert.deepEqual(unused.terms.forms, m.types);
  assert.deepEqual(unused.terms.languages, [...m.builtIn, "波兰文"]);
  console.log(
    "PASS naming groups, spacing, first editions, custom roles, countries and dynamic terms",
  );
  {
    const dir = path.join(tmp, "option-management");
    let db = library(dir);
    const catalog = structuredClone(sample);
    catalog.works[1].type = "教科书";
    db.save(catalog);
    const original = db.read();
    const { editions } = original.works[0];
    db.link("fixture.pdf", editions[0].id);
    const prefs = {
      countries: [
        "芬兰",
        ...original.countries.filter((v) => v !== "英国").reverse(),
      ],
      relations: [...original.relations].reverse(),
      terms: {
        ...original.terms,
        fixedCountries: ["芬兰"],
        fixedForms: ["工具书", "评注", "教科书"],
        forms: ["工具书", "评注", "教科书"],
        languages: [
          "波兰文",
          ...original.terms.languages.filter((v) => v !== "中文").reverse(),
        ],
      },
    };
    const result = m.organize({
      ...original,
      ...prefs,
      works: original.works.map(m.optionRemoval(original, prefs).clear),
    });
    assert.equal(original.works[0].type, "专著");
    assert.equal(editions[0].language, "中文");
    assert.equal(editions[0].people[0].nation, "英国");
    db.save(result);
    assert(
      fs
        .readdirSync(db.backups)
        .some((name) => name.startsWith("before-change-")),
    );
    db.close();
    db = library(dir);
    const saved = db.read();
    assert.equal(db.links().get("fixture.pdf"), editions[0].id);
    assert.deepEqual(saved.countries, prefs.countries);
    assert.deepEqual(saved.terms, prefs.terms);
    assert.deepEqual(saved.relations, prefs.relations);
    const expected = structuredClone(original.works);
    for (const w of expected) {
      if (w.type === "专著") w.type = "";
      for (const e of w.editions) {
        if (e.language === "中文") e.language = m.unknown;
        for (const p of e.people) if (p.nation === "英国") p.nation = "";
      }
    }
    assert.deepEqual(saved.works, expected);
    const backup = JSON.stringify(db.exportData());
    db.close();
    const restored = readRecords(backup, "A").backup;
    assert.deepEqual(restored, saved);
    const empty = m.organize({ ...restored, works: [] });
    assert.deepEqual(empty.countries, ["芬兰"]);
    assert.deepEqual(empty.terms.forms, prefs.terms.forms);
    assert(m.hasBackupContent(empty));
    assert.equal(m.newWork("A", undefined, "").type, "");
    console.log(
      "PASS managed catalog order, clear referenced options, blank type, linked editions, SQLite and backup restore",
    );
  }
  {
    const folder = path.join(tmp, "role-options");
    const data = m.empty();
    const work = m.newWork("A", {
      id: "manual-edition",
      title: "民法研究",
      year: "2024",
      language: "中文",
      people: [
        m.person("甲", "中国", "", "主编"),
        m.person("乙", "", "", "著"),
      ],
      credit: "审订：丙；注释者：丁",
      volumes: [
        m.volume(1, { credit: "审订：甲；译者：戊" }),
        m.volume(2, { credit: "审订：己" }),
      ],
    });
    work.tags = ["必读", "选读"];
    data.works.push(work);
    Object.assign(data.terms, {
      primaryRoles: ["主编", "著", "编"],
      fixedRoles: ["审订", "注释者", "校对者", "译者"],
      roles: ["审订", "注释者", "校对者", "译者"],
      tags: ["选读", "必读", "待阅"],
      fixedTags: ["待阅"],
    });
    let db = library(folder);
    db.save(m.organize(data));
    db.close();
    db = library(folder);
    const old = db.read();
    assert.deepEqual(old.terms, data.terms);
    const { markdownBooks } = require(path.join(tmp, "transfer.cjs"));
    const md = markdownBooks(old.works);
    const restored = readRecords(md, "A", undefined, "role.md", data.terms)
      .works[0].editions[0];
    assert.equal(restored.people[0].role, "主编");
    assert.equal(m.credits(restored.credit)[0].role, "审订");
    const next = structuredClone(old);
    next.terms.primaryRoles = ["编"];
    next.terms.fixedRoles = next.terms.roles = ["注释者", "校对者", "译者"];
    next.terms.tags = ["选读", "待阅"];
    const removal = m.optionRemoval(old, next);
    next.works = old.works.map(removal.clear);
    db.save(m.organize(next));
    db.close();
    db = library(folder);
    const saved = db.read(),
      w = saved.works[0],
      e = w.editions[0];
    assert.deepEqual(saved.terms, next.terms);
    assert.deepEqual(w.tags, ["选读"]);
    assert.deepEqual(
      e.people.map((p) => [p.name, p.role, p.nation]),
      [
        ["甲", "", "中国"],
        ["乙", "", ""],
      ],
    );
    assert.deepEqual(
      [e, ...e.volumes].map((x) =>
        m.credits(x.credit).map((p) => [p.name, p.role]),
      ),
      [
        [
          ["丙", ""],
          ["丁", "注释者"],
        ],
        [
          ["甲", ""],
          ["戊", "译者"],
        ],
        [["己", ""]],
      ],
    );
    assert.deepEqual(
      m.migrate(JSON.parse(JSON.stringify(db.exportData()))),
      saved,
    );
    assert(!markdownBooks(saved.works).includes(" 著"));
    assert.equal(
      readRecords(csv(saved.works), "A", undefined, "role.csv", saved.terms)
        .works[0].editions[0].people[0].role,
      "",
    );
    db.close();
    console.log(
      "PASS primary, edition and volume roles, tag order and selective removal, retained names and blank roles after restart",
    );
  }
  const names = ["Larenz, Karl", "Canaris, Claus-Wilhelm"];
  for (const sep of ["、", "；", "/", "\\"]) {
    const author = names.join(" " + sep + " ");
    assert.deepEqual(
      m.readPeople(author).map((p) => p.name),
      names,
    );
    assert.deepEqual(
      m.credits("译者：" + author).map((p) => p.name),
      names,
    );
  }
  assert.deepEqual(m.splitNames("甲，乙,丙"), ["甲", "乙", "丙"]);
  const title = "Methodenlehre der Rechtswissenschaft",
    year = "1995";
  const w = m.newWork("A", {
    title,
    author: names.join(" / "),
    language: "德文",
    year,
    credit: m.creditText(names.map((name) => ({ name, role: "译者" }))),
  });
  w.editions.push(m.blank({ ...w.editions[0], id: m.uid(), year: "1991" }));
  const z = m.newWork("A.a", {
    title: "Juris",
    author: "Müller, Anna",
    language: "德文",
    people: [m.person("Müller, Anna")],
    credit: m.creditText([{ role: "注释者", name: "Maier, Peter" }]),
    year: "2016",
  });
  w.links = [{ kind: "理论回应", to: z.id }];
  const d = m.organize({ ...m.empty(), works: [w, z] });
  assert(
    m.hasDuplicate(d, [
      m.newWork("B", { title, year: "1991", author: names.join(" / ") }),
    ]),
  );
  assert(
    !m.hasDuplicate(d, [
      m.newWork("B", { title, year: "1992", author: names.join(" / ") }),
    ]),
  );
  const first = d.works[0].editions[0];
  assert.deepEqual(
    zotero(d.works[0], first).creators.map((p) => p.name),
    [...names, ...names],
  );
  const table = csv(d.works, d);
  assert(!/著作ID|文献ID|版本ID/i.test(table));
  assert(!/^ID\s*-/m.test(ris(d.works)));
  for (const text of [table, ris(d.works, undefined, d)]) {
    assert(!text.includes(first.id) && !text.includes(w.id));
    const rows = readRecords(text, "B").works;
    assert.deepEqual(
      rows.map((row) => row.editions.length),
      [1, 1, 1],
    );
    assert.deepEqual(
      rows[0].editions[0].people.map((p) => p.name),
      names,
    );
    assert.deepEqual(
      m.credits(rows[0].editions[0].credit).map((p) => p.name),
      names,
    );
    assert.deepEqual(
      rows[2].editions[0].people.map((p) => p.name),
      ["Müller, Anna"],
    );
    assert.deepEqual(
      m.credits(rows[2].editions[0].credit).map((p) => p.name),
      text === table ? ["Maier, Peter"] : [],
    );
    assert.equal(rows[0].links.length, 0);
  }
  console.log(
    "PASS ordered language menus, mixed separators, duplicate editions, CSV/RIS round trips, extensions and names",
  );
  const service = require("./build/app/online.cjs").service;
  assert.deepEqual(
    await service("feedFilter", {
      split: "(｜)",
      pattern: "^法",
      rows: ["甲｜法理学｜法律史"],
    }),
    [
      [0, "法理学", ""],
      [0, "法律史", ""],
    ],
  );
  const page =
    '<h1>法律方法</h1><div id="info">作者: 甲 / 乙<br>出版社: 新出版社<br>译者: 丙 / 丁<br>出版年: 2011<br>版次: 2</div>';
  const get = async (url) =>
    new Response(
      url.includes("/subject/")
        ? page
        : '<a href="https://book.douban.com/subject/6803346/">法律方法</a>',
    );
  const params = { source: "douban", title: "法律方法", year: "2011" };
  const listing = await service(
    "bookSearch",
    { source: "douban", title: "法律方法" },
    async () =>
      new Response(
        "window.__DATA__ = " +
          JSON.stringify({
            items: [
              {
                url: "https://book.douban.com/subject/6803346/",
                title: "法律方法 : 第二版",
                abstract:
                  "[英] 哈特 / 丙 / 丁 / 法律出版社 / 2011-8-1 / 39.00元",
              },
            ],
          }) +
          ";",
      ),
  );
  assert.equal(listing[0].preview, true);
  assert.equal(listing[0].title, "法律方法");
  assert.equal(listing[0].edition, "2");
  assert.equal(listing[0].publisher, "法律出版社");
  assert.equal(m.summary(listing[0]), "法律方法・哈特・2011");
  const rows = await service("bookSearch", params, get);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, params.title);
  console.log("PASS combined RSS expressions and public book lookup");
}
function testLibrarySelection() {
  const { libraries } = require("./build/app/libraries.cjs");
  const folder = path.join(tmp, "portable", "Data");
  const main = library(folder);
  main.save(m.empty());
  main.set("matchMinimum", 5);
  const index = libraries(folder, main);
  assert.deepEqual(
    index.list().map((x) => x.id),
    ["personal", "example"],
  );
  assert.equal(index.choose(main.filename).id, "personal");
  assert.throws(() => main.reset(sample));
  for (const name of ["NUL", "..", "test/other", "aux.txt", "A.", "我的文献库"])
    assert.throws(() => index.create(name));
  const fiction = index.create("法学资料");
  const opened = index.open(fiction);
  assert.deepEqual(opened.db.read().works, []);
  opened.db.save(sample);
  opened.db.set("matchMinimum", 9);
  opened.db.close();
  assert.throws(() => index.create("法学资料"));
  assert.equal(index.choose(fiction.filename).id, fiction.id);
  assert.equal(index.list().length, 3);
  assert.equal(
    path.isAbsolute(
      JSON.parse(
        fs.readFileSync(path.join(folder, "LibraryIndex.json"), "utf8"),
      ).rows[0].file,
    ),
    false,
  );

  const demo = index.open(index.known("example")).db;
  demo.save(m.empty());
  for (const [name, value] of Object.entries({
    recent: ["previous"],
    recognition: [{ name: "test" }],
    folder: "test",
    ocrJobs: [{ id: 1 }],
    matchMinimum: 7,
    fontSettings: { serif: "test", sans: "test" },
    rssSplit: "//",
    editionFormats: {},
    nameRules: {},
    fileOptions: { format: "标题" },
  }))
    demo.set(name, value);
  demo.link("test.pdf", "missing");
  demo.schedule({ interval: 3, retention: 21 });
  assert.throws(() => demo.reset({}));
  assert.equal(demo.get("matchMinimum"), 7);
  demo.reset(sample);
  assert.equal(demo.read().works.length, sample.works.length);
  for (const k of [
    "recent",
    "recognition",
    "ocrJobs",
    "matchMinimum",
    "fontSettings",
    "rssSplit",
    "editionFormats",
    "nameRules",
    "fileOptions",
  ])
    assert.equal(demo.get(k), null);
  assert.deepEqual(demo.schedule(), { interval: 1, retention: 7 });
  assert.equal(demo.get("folder"), "");
  assert.equal(demo.links().size, 0);
  demo.close();
  assert.equal(main.read().works.length, 0);
  assert.equal(main.get("matchMinimum"), 5);
  main.close();

  const moved = path.join(tmp, "moved-Data");
  fs.renameSync(folder, moved);
  const primary = library(moved),
    next = libraries(moved, primary);
  const catalog = next.open(next.known(fiction.id)).db;
  assert.equal(catalog.get("matchMinimum"), 9);
  assert.equal(catalog.read().works.length, sample.works.length);
  assert.notEqual(catalog.backups, primary.backups);
  catalog.close();
  const external = path.join(tmp, "external.sqlite");
  const foreign = new DatabaseSync(external);
  foreign.exec(
    "PRAGMA user_version=5;CREATE TABLE books(id INTEGER PRIMARY KEY);",
  );
  foreign.close();
  const before = fs.readFileSync(external);
  assert.throws(() => next.open(next.choose(external)), /有效的 Bibliotheca/);
  assert.deepEqual(fs.readFileSync(external), before);
  assert.equal(next.list().length, 3);
  fs.copyFileSync(next.known(fiction.id).filename, external);
  const imported = next.open(next.choose(external)).db;
  assert.equal(imported.read().works.length, sample.works.length);
  assert.equal(next.list().length, 4);
  imported.close();
  fs.unlinkSync(external);
  assert.throws(() => next.open(next.list()[3]));
  assert(!fs.existsSync(external));
  primary.close();
  console.log(
    "PASS portable database selection, relocation, independent settings, example reset and invalid files",
  );
}
async function testKeySettings() {
  const { vault } = require("./build/app/vault.cjs");
  const prefs = new Map();
  const storage = {
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => "gnome_libsecret",
    encryptStringAsync: async (token) => Buffer.from("test:" + token),
    decryptStringAsync: async (buf) => ({ result: buf.toString().slice(5) }),
  };
  const v = vault(storage, {
    get: (k, d) => prefs.get(k) ?? d,
    set: (k, val) => prefs.set(k, val),
  });
  const form = {
    op: "apply",
    editing: true,
    name: "first",
    expiry: "2099-10-03",
    token: "original",
  };
  const [first] = await v.settings(form);
  const edit = {
    ...form,
    removed: [first.id],
    name: "second",
    token: "replacement",
  };
  storage.isAsyncEncryptionAvailable = async () => false;
  await assert.rejects(() => v.settings(edit));
  assert.deepEqual(await v.settings({ op: "list" }), [first]);
  storage.isAsyncEncryptionAvailable = async () => true;
  assert.equal(await v.secret(first.id), "original");
  const [second] = await v.settings(edit);
  await assert.rejects(() => v.secret(first.id));
  await v.settings({ ...form, name: "new", id: second.id, token: "" });
  assert.equal(await v.secret(second.id), "replacement");
  assert.deepEqual(
    await v.settings({ op: "apply", editing: false, removed: [second.id] }),
    [],
  );
  const local = new Date();
  const date = new Date(+local - local.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10)
    .replaceAll("-", "/");
  const id = await v.remember("auto-one");
  assert.deepEqual(await v.settings({ op: "list" }), [
    { id, name: date, expiry: "" },
  ]);
  assert.equal(await v.secret(id), "auto-one");
  assert.equal(await v.settings({ op: "edit", id }), "auto-one");
  assert.equal(await v.remember("auto-one"), id);
  const next = await v.remember("auto-two");
  assert.equal((await v.settings({ op: "list" }))[0].name, date + "（2）");
  const [replacement] = await v.settings({
    ...form,
    removed: [id, next],
    name: " ",
    expiry: "",
    token: "replacement",
  });
  assert.equal(replacement.name, date);
  assert.equal(await v.secret(replacement.id), "replacement");
  await assert.rejects(() => v.secret(id));
  await assert.rejects(() => v.settings({ op: "edit", id: next }));
  await assert.rejects(() => v.settings({ ...form, expiry: "2099-02-30" }));
  await assert.rejects(() =>
    v.settings({ ...form, token: " ", removed: [replacement.id] }),
  );
  prefs.get("recognition")[0].expiry = "2001-01-01";
  await assert.rejects(() => v.secret(replacement.id));
  assert.equal(
    await v.settings({ op: "edit", id: replacement.id }),
    "replacement",
  );
  console.log(
    "PASS OCR optional dates, date names, key reuse, expiry, editing and replacement",
  );
  console.log(
    "PASS OCR settings save, retain token on rename, rollback on error and deferred deletion",
  );
}

async function testLibraryRemoval() {
  const { libraries } = require("./build/app/libraries.cjs");
  const dir = path.join(tmp, "removal");
  const primary = library(dir);
  primary.save(m.empty());
  // Recreate the original 5.0 list before migrating the index out of the database.
  const legacy = library(path.join(dir, "retained"));
  legacy.save(sample);
  primary.set("libraryList", [
    { id: "legacy", name: "旧库", file: path.relative(dir, legacy.filename) },
  ]);
  legacy.close();
  const index = libraries(dir, primary);
  const row = index.create("临时文献库");
  const { db } = index.open(row);
  db.save(sample);
  const keep = [
    path.join(path.dirname(row.filename), "原始图书.pdf"),
    path.join(db.backups, "keep.json"),
    path.join(path.dirname(row.filename), "ocr.md"),
  ];
  db.close();
  for (const name of keep) fs.writeFileSync(name, "preserve");
  const calls = [];
  const recycle = async (f) => {
    calls.push(f);
    fs.renameSync(f, f + ".trash");
  };
  const lock = new DatabaseSync(row.filename);
  lock.exec("BEGIN IMMEDIATE");
  try {
    await assert.rejects(() => index.remove(row.id, recycle), /正在使用/);
  } finally {
    lock.close();
  }
  assert.equal(calls.length, 0);
  assert.equal(index.known(row.id).filename, row.filename);
  await assert.rejects(
    () =>
      index.remove(row.id, async () => {
        throw Error("unavailable");
      }),
    /unavailable/,
  );
  assert(fs.existsSync(row.filename));
  assert.equal(index.known(row.id).filename, row.filename);
  await index.remove(row.id, recycle);
  assert.deepEqual(calls, [row.filename]);
  assert.throws(() => index.known(row.id));
  for (const f of keep) assert.equal(fs.readFileSync(f, "utf8"), "preserve");
  const recovered = new DatabaseSync(row.filename + ".trash", {
    readOnly: true,
  });
  assert.equal(
    recovered.prepare("SELECT COUNT(*) AS n FROM works").get().n,
    sample.works.length,
  );
  recovered.close();
  const decoy = index.create("被替换");
  index.open(decoy).db.close();
  fs.writeFileSync(decoy.filename, "not-a-database");
  await assert.rejects(
    () => index.remove(decoy.id, recycle),
    /有效的 Bibliotheca/,
  );
  assert.equal(fs.readFileSync(decoy.filename, "utf8"), "not-a-database");
  fs.unlinkSync(decoy.filename);
  await index.remove(decoy.id, recycle);
  await index.remove("personal", recycle);
  assert.deepEqual(calls, [row.filename, primary.filename]);
  const fresh = libraries(dir);
  assert.deepEqual(
    fresh.list().map((r) => r.id),
    ["example", "legacy"],
  );
  assert(!fs.existsSync(primary.filename));
  const other = fresh.open(fresh.known("legacy")).db;
  assert.equal(other.read().works.length, sample.works.length);
  other.close();
  console.log(
    "PASS catalog removal, writer lock, replaced file, recovery, prior library list and restart",
  );
}
async function testPublicCatalogAndExports() {
  const page =
    '<h1>Methodenlehre</h1><div id="info">作者: [德] Larenz, Karl<br>编者: Canaris, Claus-Wilhelm<br>译者: Müller, Anna<br>出版社: Springer<br>出版年: 1995<br>语言: 德文</div>';
  const url = "https://book.douban.com/subject/3812901/";
  const { byURL } = require("./build/app/sources.cjs");
  let requests = 0,
    stopped = false;
  const get = async () => {
    requests++;
    return new Response(
      new ReadableStream({
        start(controller) {
          const bytes = new TextEncoder().encode(page + "数据");
          controller.enqueue(bytes.subarray(0, 49));
          controller.enqueue(bytes.subarray(49, bytes.length - 1));
          this.timer = setTimeout(() => controller.close(), 1000);
        },
        cancel() {
          clearTimeout(this.timer);
          stopped = true;
        },
      }),
    );
  };
  const [raw, duplicate] = await Promise.all([
    byURL(url, get),
    byURL(url + "?ref=abc", get),
  ]);
  assert.equal(requests, 1);
  assert(stopped, "Should stop after a complete public book entry");
  assert.deepEqual(duplicate, raw);
  assert.deepEqual(await byURL(url, get), raw);
  assert.equal(requests, 1);
  assert.deepEqual(
    m.onlineEdition(raw).people.map((p) => p.name),
    ["Larenz, Karl", "Canaris, Claus-Wilhelm"],
  );
  const fresh = m.onlineEdition(raw, true);
  assert.deepEqual(
    fresh.people.map((p) => [p.role, p.name]),
    [
      ["著", "Karl Larenz"],
      ["编", "Claus-Wilhelm Canaris"],
    ],
  );
  assert.equal(fresh.people[0].nation, "德国");
  assert.deepEqual(m.credits(fresh.credit), [
    { role: "译者", name: "Anna Müller" },
  ]);
  assert.equal(
    m.onlineEdition({ author: "van der Meer, Jan" }, true).author,
    "Jan van der Meer",
  );
  assert.equal(
    m.onlineEdition({ author: "王五，李四" }, true).author,
    "王五、李四",
  );
  for (const text of [
    "John Smith, Jane Doe",
    "Smith, Jr.",
    "中山大学",
    "Foundation, Inc.",
  ])
    assert.equal(m.givenFirstName(text), text);
  const w = m.newWork("A.b", {
    ...fresh,
    edition: "3",
    credit: "译者：甲、丁；注释者：乙；校对者：丙",
    series: "法学丛书",
  });
  w.tags = ["PRIVATE_TAG"];
  w.star = true;
  const tail = [
    "语言",
    "类型",
    "版次",
    "册数",
    "年份",
    "出版社",
    "丛书",
    "备注",
  ];
  const primary = ["主要责任者", "责任方式"],
    others = ["其他责任者", "责任方式"];
  const exact = [
    "标题",
    ...primary,
    ...primary,
    ...others,
    ...others,
    ...others,
    ...tail,
  ];
  const fields = [
    "Methodenlehre",
    "Karl Larenz",
    "著",
    "Claus-Wilhelm Canaris",
    "编",
    "甲、丁",
    "译",
    "乙",
    "注",
    "丙",
    "校",
    "德文",
    "专著",
    "3",
    "1",
    "1995",
    "Springer",
    "法学丛书",
    "",
  ];
  const quote = (row) => row.map((v) => '"' + v + '"').join(",");
  assert.equal(csv([w]), "\uFEFF" + quote(exact) + "\r\n" + quote(fields));
  const small = m.newWork("B", {
    title: "法律的概念",
    author: "哈特",
    year: "2011",
    language: "中文",
    credit: "译者：许家馨、李冠宜",
  });
  const basic = ["标题", ...primary, ...others, ...tail];
  const compact = [
    "法律的概念",
    "哈特",
    "著",
    "许家馨、李冠宜",
    "译",
    "中文",
    "专著",
    "1",
    "1",
    "2011",
    "",
    "",
    "",
  ];
  assert.equal(csv([small]), "\uFEFF" + quote(basic) + "\r\n" + quote(compact));
  const together = csv([small, w]);
  assert.equal(
    together.split("\r\n")[1],
    quote([
      ...compact.slice(0, 3),
      "",
      "",
      ...compact.slice(3, 5),
      "",
      "",
      "",
      "",
      ...compact.slice(5),
    ]),
  );
  const roundtrip = readRecords(together, "A").works.map((v) => v.editions[0]);
  assert.deepEqual(
    m.credits(roundtrip[0].credit),
    m.credits(small.editions[0].credit),
  );
  assert.deepEqual(
    m.credits(roundtrip[1].credit),
    m.credits(w.editions[0].credit),
  );
  assert.deepEqual(
    roundtrip[1].people.map((p) => p.role),
    ["著", "编"],
  );
  const legacy =
    quote(basic) +
    "\r\n" +
    quote([
      "题目",
      "甲、乙",
      "著、编",
      "丙、丁、戊",
      "译、译、校",
      ...compact.slice(5),
    ]);
  const old = readRecords(legacy, "A").works[0].editions[0];
  assert.deepEqual(
    m.credits(old.credit).map((p) => p.role),
    ["译者", "译者", "校对者"],
  );
  assert.deepEqual(
    old.people.map((p) => p.role),
    ["著", "编"],
  );
  assert(!/^N1\s*-/m.test(ris([w])));
  w.note = "  ";
  assert(!/^N1\s*-/m.test(ris([w])));
  w.note = '个人备注，"甲"\n内容';
  assert.deepEqual(ris([w]).match(/^N1.*$/gm), ['N1  - 个人备注，"甲" 内容']);
  assert.equal(readRecords(csv([w]), "A").works[0].note, w.note);
  assert.equal(m.csvRole("德文", "著"), "著");
  m.setRoleFormats({ 德文: ["作者", "主编", "译者", "校者", "注者"] });
  assert.deepEqual(
    ["著", "编", "译者", "注释者", "校对者"].map((k) => m.csvRole("德文", k)),
    ["作者", "主编", "译者", "注者", "校者"],
  );
  m.setRoleFormats({});
  console.log(
    "PASS selected online bylines, bounded public reads, grouped CSV, Rev10 import, aligned columns and note-only RIS",
  );
  const { zoteroVault } = require("./build/app/vault.cjs");
  const mock = {
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => "gnome_libsecret",
    encryptStringAsync: async (text) =>
      Buffer.from(text.split("").reverse().join("")),
    decryptStringAsync: async (bytes) => ({
      result: bytes.toString().split("").reverse().join(""),
    }),
  };
  const { aiVault } = require("./build/app/vault.cjs");
  const aiRoot = path.join(tmp, "research");
  let aiDB = library(aiRoot),
    ai = aiVault(mock, aiDB);
  const form = {
    target: "https://service.invalid/v1/chat/completions",
    model: "test",
    token: "api-token-test",
  };
  await assert.rejects(
    ai.request({
      op: "save",
      form: { ...form, target: "http://service.invalid/" },
    }),
  );
  await Promise.all([
    ai.request({ op: "draft", form: { ...form, token: "temp" } }),
    ai.request({ op: "draft", form }),
  ]);
  await ai.flush();
  await assert.rejects(
    ai.request({ op: "save", form: { ...form, token: " " } }),
    /API 密钥/,
  );
  assert(!JSON.stringify(aiDB.get("aiProfiles")).includes(form.token));
  aiDB.close();
  aiDB = library(aiRoot);
  ai = aiVault(mock, aiDB);
  assert.equal((await ai.request({ op: "list" })).current.token, form.token);
  const saved = await ai.request({ op: "save", form });
  const id = saved.current.id;
  assert(id && !("token" in saved.items[0]));
  const second = await ai.request({
    op: "save",
    form: { ...form, name: "备用", model: "test-2", token: "test-2-token" },
  });
  const edited = await ai.request({
    op: "save",
    form: { ...form, id, model: "test-1" },
  });
  assert.equal(edited.items.length, 2);
  assert.equal((await ai.request({ op: "edit", id })).model, "test-1");
  assert.equal(
    (await ai.request({ op: "delete", id })).current.token,
    "test-2-token",
  );
  await assert.rejects(ai.request({ op: "select", id }));
  assert.equal(edited.current.id, second.current.id);
  await ai.request({ op: "delete", id: second.current.id });
  assert.equal((await ai.request({ op: "list" })).current.token, "");
  await assert.rejects(
    aiVault(
      { ...mock, isAsyncEncryptionAvailable: async () => false },
      aiDB,
    ).request({ op: "save", form }),
  );
  assert.equal(aiDB.get("aiProfiles").items.length, 0);
  const a = (await ai.request({ op: "save", form: { ...form, name: "研究" } }))
    .current;
  const b = (
    await ai.request({
      op: "save",
      form: { ...form, name: "译介", token: "different-key" },
    })
  ).current;
  assert.notEqual(a.id, b.id);
  await ai.request({ op: "select", id: a.id });
  aiDB.close();
  aiDB = library(aiRoot);
  ai = aiVault(mock, aiDB);
  const again = await ai.request({ op: "list" });
  assert.deepEqual(again.current, a);
  assert.equal(again.items.length, 2);
  assert.deepEqual((await ai.request({ op: "select", id: b.id })).current, b);
  assert(!JSON.stringify(again.items).includes("different-key"));
  assert(!JSON.stringify(aiDB.get("aiProfiles")).includes("different-key"));
  await assert.rejects(ai.request({ op: "edit", id: "deleted" }));
  assert.deepEqual((await ai.request({ op: "delete", id: b.id })).current, a);
  console.log(
    "PASS multiple named APIs with identical models, separate credentials, active profile on restart and delete fallback",
  );
  await ai.request({ op: "draft", form: { ...form, token: "stale" } });
  await ai.request({ op: "select", id: a.id });
  const manualEntry = await ai.request({ op: "select", id: "" });
  assert.deepEqual(manualEntry.current, {
    id: "",
    target: "",
    model: "",
    token: "",
  });
  assert.equal(aiDB.get("aiProfiles").draft, null);
  assert.deepEqual((await ai.request({ op: "select", id: a.id })).current, a);
  console.log(
    "PASS manual entry clears prior draft and credentials without changing saved profiles",
  );
  await ai.request({ op: "draft", form: { ...form, token: "stale" } });
  const corrected = await ai.request({
    op: "save",
    activate: true,
    form: { ...a, token: "corrected" },
  });
  assert.equal(corrected.current.token, "corrected");
  assert.equal((await ai.request({ op: "list" })).current.id, a.id);
  aiDB.close();
  console.log(
    "PASS AI draft, profile selection, encrypted storage adapter, edit, delete and restart",
  );
  const target = path.join(tmp, "Zotero.key");
  const store = zoteroVault(mock, tmp);
  assert.equal(await store.change(), false);
  await Promise.all([store.change("temporary"), store.change("example-key")]);
  assert(!fs.readFileSync(target).includes("example-key"));
  const reopened = zoteroVault(mock, tmp);
  assert.equal(await reopened.change(), true);
  assert.equal(await reopened.read(), "example-key");
  await reopened.change("");
  assert.equal(await store.read(), "");
  await assert.rejects(
    zoteroVault(
      { ...mock, isAsyncEncryptionAvailable: async () => false },
      tmp,
    ).change("not-stored"),
  );
  assert(!fs.existsSync(target));
  console.log(
    "PASS Zotero key storage, restart, erase and unavailable OS storage",
  );
}
async function testZoteroFolders() {
  const { service } = require("./build/app/online.cjs");
  const work = { ...sample.works[0], star: true, note: "私人备注" };
  const record = zotero(work, work.editions[0]);
  assert(!("extra" in record));
  const catalog = { ...sample.catalog, "A.b.1": { name: "分支" } };
  const first = zoteroPath("A.b", catalog);
  assert.deepEqual(first, ["A 法哲学", "A.b 法概念论"]);
  assert.deepEqual(zoteroPath(m.loose, catalog), []);
  const paths = [
    first,
    zoteroPath("A.b.1", catalog),
    [],
    ["A 法哲学"],
    ["A 法哲学", "A.b 法学"],
    ["B 法社科", "A.b 法概念论"],
    ["A 法哲学", "A.c 重名"],
    ["A 法哲学", "A.b 法概念论", "A.b.2 缺少"],
  ];
  while (paths.length < 51) paths.push(first);
  const folder = (key, name, parentCollection = false) => ({
    key,
    data: { name, parentCollection },
  });
  const folders = [
    folder("WRONG000", "A.b 法概念论", "DIFF0000"),
    folder("LEAF0000", "A.b.1 分支", "MIDDLE00"),
    folder("TOP00000", " A　法哲学 "),
    folder("DUP00001", "A.c 重名", "TOP00000"),
    folder("DUP00002", "A.c 重名", "TOP00000"),
    ...Array.from({ length: 95 }, (_, i) => folder("other" + i, "其他" + i)),
    folder("MIDDLE00", "A.b   法概念论", "TOP00000"),
  ];
  const original = global.fetch,
    posts = [],
    starts = [];
  let scenario = "success";
  global.fetch = async (url, opts) => {
    if (url.endsWith("/keys/current"))
      return Response.json({
        userID: 987,
        access: { user: { write: true, library: true } },
      });
    if (url.includes("/collections?")) {
      const start = Number(new URL(url).searchParams.get("start"));
      starts.push(start);
      if (scenario === "denied") return new Response("", { status: 403 });
      return Response.json(folders.slice(start, start + 100), {
        headers: {
          "Total-Results": String(folders.length),
          "Last-Modified-Version":
            scenario === "changed" && start ? "36" : "35",
        },
      });
    }
    if (
      url !== "https://api.zotero.org/users/987/items" ||
      opts.method !== "POST"
    )
      throw Error();
    const rows = JSON.parse(opts.body);
    posts.push(rows);
    return Response.json({
      successful: Object.fromEntries(
        rows.map((_, i) => [i, { key: "book" + i, version: 36 }]),
      ),
    });
  };
  const send = (p) =>
    service("zotero", {
      key: "fixture",
      paths: p,
      records: p.map(() => ({
        ...record,
        extra: "Bibliotheca・不应发送",
        note: "个人备注",
        relations: {},
        collections: ["WRONG000"],
      })),
    });
  try {
    const result = await send(paths);
    assert.equal(result.saved.length, 51);
    assert.equal(result.saved[50].i, 50);
    assert.equal(result.unmatched, 4);
    assert.deepEqual(starts, [0, 100]);
    assert.deepEqual(
      posts.map((x) => x.length),
      [50, 1],
    );
    assert.deepEqual(
      posts[0].slice(0, 8).map((x) => x.collections),
      [["MIDDLE00"], ["LEAF0000"], [], ["TOP00000"], [], [], [], []],
    );
    assert.deepEqual(posts[1][0].collections, ["MIDDLE00"]);
    for (const book of posts.flat()) {
      assert(!("extra" in book || "note" in book || "relations" in book));
      assert.doesNotMatch(
        JSON.stringify(book),
        /Bibliotheca|个人备注|私人备注|法概念论|法哲学|文献译介|理论回应|收藏|英国/,
      );
    }
    for (scenario of ["denied", "changed"]) {
      const failure = await send([first]);
      assert.match(failure.error, /未发送/);
      assert.equal(posts.length, 2);
    }
    const last = starts.length;
    assert.equal((await send([[]])).saved.length, 1);
    assert.equal(starts.length, last);
    assert.deepEqual(posts[2][0].collections, []);
  } finally {
    global.fetch = original;
  }
  console.log(
    "PASS Zotero direct export, field allowlist, paginated paths, ambiguous siblings, version changes and multi-batch writes",
  );
}
function testResearch() {
  const r = require(path.join(tmp, "research.cjs"));
  const data = structuredClone(sample),
    work = data.works.find((w) => w.editions.length > 1),
    e = work.editions[0];
  e.series = "";
  e.publisher = "已有出版社";
  const refs = r.snapshot([{ work, refs: 0 }], data);
  const row = { 编号: 1, 字段: "丛书", 值: "法学文丛", 来源: "测试书目" };
  const book = { 标题: "新书测试", 类型: "专著", 来源: "出版社" };
  const raw = JSON.stringify({
    元数据补充: {
      建议: [
        null,
        { ...row, 编号: 999 },
        { ...row, 字段: "出版社", 值: e.publisher },
        { ...row, 字段: "备注" },
        { ...row, 值: "未检索到可靠信息" },
        { ...row, 来源: "" },
        row,
        row,
      ],
    },
    文献推荐: {
      书目: [{ ...book, 标题: e.title }, book, book, { 标题: "缺少来源" }],
    },
    问题归纳与定位: "测试",
  });
  const report = r.parseReport(raw, refs, data);
  assert.equal(report.suggestions.length, 1);
  assert.equal(report.books.length, 1);
  assert.equal(report.books[0].edition.title, book.标题);
  assert.equal(
    r.parseReport("分析如下\n" + raw + "\n完", refs, data).books.length,
    1,
  );
  assert.equal(report.books[0].edition.edition, "");
  const s = report.suggestions[0];
  work.editions.reverse();
  const next = r.applySuggestion(data, s);
  assert.equal(e.series, "");
  const copy = structuredClone(data);
  copy.works
    .find((w) => w.id === work.id)
    .editions.find((v) => v.id === e.id).series = row.值;
  assert.deepEqual(next, copy);
  assert.equal(r.applySuggestion(next, s), null);
  e.series = "手工补填";
  assert.equal(r.applySuggestion(data, s), null);
  e.series = "";
  e.title += "改名";
  assert.equal(r.applySuggestion(data, s), null);
  assert.equal(r.parseReport("普通文本", refs, data), null);
  console.log(
    "PASS sourced recommendations, stable version selection and conflict-safe filling",
  );
}
async function testBackupsAndFolders() {
  const folder = path.join(tmp, "network"),
    db = library(folder);
  const fixture = structuredClone(sample);
  fixture.aliases.hart = ["Herbert Lionel Adolphus Hart"];
  fixture.catalog["A.b"].note = "法概念论的说明";
  fixture.feeds = [{ name: "订阅", url: "https://example.org/articles.xml" }];
  fixture.works[0].tags = ["法学"];
  fixture.works[0].note = "读书记录";
  fixture.works[0].editions[0].people[0].detached = true;
  const d = m.organize(fixture),
    rules = { split: "；", pattern: "《(.+?)》" };
  db.set("rssRules", rules);
  for (const field of [
    "aiProfiles",
    "recognition",
    "ocrJobs",
    "folder",
    "zoteroKey",
  ])
    db.set(field, ["never-include"]);
  db.save(d);
  db.link("never-include.pdf", d.works[0].editions[0].id);
  const exported = db.exportData();
  const raw = fs.readFileSync(
    path.join(
      db.backups,
      fs.readdirSync(db.backups).find((f) => f.startsWith("daily-")),
    ),
    "utf8",
  );
  assert(!raw.includes("never-include"));
  assert.deepEqual(JSON.parse(raw), exported);
  assert.deepEqual(exported.aliases.hart, fixture.aliases.hart);
  assert.deepEqual(exported.rssRules, rules);
  assert.equal(exported.catalog["A.b"].note, "法概念论的说明");
  assert.deepEqual(exported.feeds, fixture.feeds);
  const restored = library(path.join(tmp, "fresh"));
  restored.save(readRecords(raw, "A").backup, true);
  assert.deepEqual(restored.exportData(), exported);
  assert.deepEqual(
    m.authors(restored.read().works, restored.read().aliases),
    m.authors(db.read().works, db.read().aliases),
  );
  assert.equal(restored.links().size, 0);
  assert.deepEqual(restored.get("rssRules"), rules);
  restored.close();
  for (const dataType of ["subscriptions", "domains"]) {
    const fresh = library(path.join(tmp, dataType)),
      data = m.empty();
    fresh.save(data);
    assert(!fs.readdirSync(fresh.backups).length);
    if (dataType === "subscriptions") data.feeds = fixture.feeds;
    else data.catalog.A.note = "学术领域";
    fresh.save(data);
    assert(fs.readdirSync(fresh.backups).some((n) => n.startsWith("daily-")));
    fresh.close();
  }
  console.log(
    "PASS clean backup and restore including editions, authors, aliases, titles, domains, notes, subscriptions and rules",
  );
  const storage = {
    getSelectedStorageBackend: () => "gnome_libsecret",
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (s) => Buffer.from("test:" + s),
    decryptStringAsync: async (b) => ({ result: b.toString().slice(5) }),
  };
  const { cloudBackups } = require("./build/app/backup.cjs");
  const row = { id: "test", name: "法学/参考" };
  for (const isJGY of [false, true]) {
    const provider = "webdav";
    let filename,
      bytes,
      conflict = 0,
      wrong = false,
      puts = 0,
      checked = true;
    const send = async (url, opt) => {
      const u = new URL(url),
        method = opt.method || "GET";
      const contents = () => new Response(wrong ? "invalid" : bytes);
      if (provider === "webdav" || isJGY) {
        checked &&=
          url.startsWith(
            (isJGY ? "https://dav.jianguoyun.com" : "https://example.org") +
              "/dav/Bibliotheca/",
          ) &&
          opt.headers.Authorization ===
            "Basic " + Buffer.from("user:password").toString("base64");
        if (method === "PROPFIND")
          return new Response(
            '<d:multistatus xmlns:d="DAV:"><d:collection/><d:href>/dav/Bibliotheca/' +
              encodeURIComponent(filename || "") +
              "</d:href></d:multistatus>",
            { status: 207 },
          );
        if (method === "PUT") {
          assert.equal(opt.headers["If-None-Match"], "*");
          if (conflict) return new Response(null, { status: conflict });
          filename = decodeURIComponent(u.pathname.split("/").pop());
          bytes = Buffer.from(opt.body);
          puts++;
          return new Response(null, { status: 201 });
        }
        return contents();
      }
    };
    const options = {
      folder,
      storage,
      send,
    };
    let cloud = cloudBackups(options);
    const now = new Date(2026, 1, 3, 12).getTime(),
      day = 86400000;
    const call = (op, args = {}, time = now) =>
      cloud.run(row, db, { op, ...args }, time);
    const status = await call("connect", {
      provider: isJGY ? "webdav" : provider,
      server: isJGY
        ? "https://dav.jianguoyun.com/dav/"
        : "https://example.org/dav/",
      account: "user",
      password: "password",
    });
    assert.equal(status.provider, isJGY ? "webdav" : provider);
    assert(!JSON.stringify(status).includes("password"));
    assert(!cloud.status("other").provider);
    await call("write", { scheduled: true });
    assert(!puts);
    await call("automatic", { enabled: true });
    cloud = cloudBackups(options);
    const first = await call("write", { scheduled: true });
    assert(first.last === now);
    assert.equal(first.filename, filename);
    assert.deepEqual(JSON.parse(bytes.toString()), exported);
    await call("write", { scheduled: true }, now + 1000);
    assert.equal(puts, 1);
    await call("write", { scheduled: true }, now + day);
    assert.equal(puts, 2);
    const { files: inventory } = await call("list");
    assert.equal(inventory[0].name, filename);
    const id = inventory[0].id;
    await assert.rejects(call("read", { id: "../unexpected" }), /重新选择/);
    assert.deepEqual((await call("read", { id })).data, exported);
    for (conflict of [409, 412]) {
      await assert.rejects(
        call("write", {}, now + 2 * day),
        new RegExp(String(conflict)),
      );
      assert.equal(cloud.status(row.id).last, now + day);
      assert.equal(puts, 2);
    }
    conflict = 0;
    wrong = true;
    await assert.rejects(call("read", { id }), /校验/);
    await assert.rejects(call("write", {}, now + 2 * day), /回读/);
    assert.equal(cloud.status(row.id).last, now + day);
    assert(checked);
    await call("disconnect");
    assert(!cloud.status(row.id).provider);
    console.log(
      "PASS simulated " +
        provider +
        " consent, isolated schedule, upload, verification, restore and failure handling",
    );
  }

  const base = path.join(folder, "books");
  const sub = path.join("a", "b");
  for (const file of [
    "root.pdf",
    "a/ignore.pdf",
    "a/b/book.pdf",
    "a/b/skip.txt",
    "a/b/c/next.pdf",
    "ab/sibling.pdf",
  ]) {
    const p = path.join(base, file);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, "abc");
  }
  db.set("fileOptions", { format: "标题", extensions: "PDF" });
  const files = catalogue(db);
  const names = async (root) =>
    (await files.scan(root)).files.map((v) => v.name).sort();
  assert(files.options().recursive);
  assert.equal((await names(base)).length, 5);
  files.options({ ...files.options(), subfolder: sub });
  assert.deepEqual(await names(), ["book.pdf", "next.pdf", "root.pdf"]);
  assert.throws(() =>
    files.options({
      ...files.options(),
      subfolder: path.join("..", "outside"),
    }),
  );
  files.options({
    ...files.options(),
    subfolders: [sub, "ab", path.join(sub, "c"), sub],
  });
  assert.deepEqual(await names(), [
    "book.pdf",
    "next.pdf",
    "root.pdf",
    "sibling.pdf",
  ]);
  assert.equal(catalogue(db).options().subfolders.length, 3);
  assert.throws(() =>
    files.options({ ...files.options(), subfolders: ["ab", "../x"] }),
  );
  files.options({ ...files.options(), subfolders: [sub, "ab"] });
  fs.renameSync(path.join(base, sub), path.join(base, "other"));
  assert.deepEqual(await names(), ["root.pdf", "sibling.pdf"]);
  assert.equal((await files.scan()).missing, sub);
  files.options({ ...files.options(), recursive: false });
  assert.deepEqual(await names(), ["root.pdf"]);
  assert.equal(catalogue(db).options().recursive, false);
  files.options({ ...files.options(), recursive: true });
  assert.deepEqual(await names(), ["root.pdf", "sibling.pdf"]);
  await names(path.join(base, "ab"));
  assert.deepEqual(files.options().subfolders, []);
  console.log(
    "PASS multiple subfolders, overlapping, missing, root-only, changing root",
  );
  db.close();
  console.log(
    "PASS legacy format limits, selected subtree, missing branch and top-level scan",
  );
}
function testAnswers() {
  const output = path.join(tmp, "answer.cjs");
  buildSync({
    stdin: {
      contents:
        'export {Markdown} from "./src/markdown";export {ResearchResults,CitedText,SourceMark} from "./src/references";export {AppendSources} from "./src/appendSources";',
      resolveDir: __dirname,
      loader: "tsx",
    },
    bundle: true,
    external: ["react", "react/*"],
    platform: "node",
    target: "node24",
    jsx: "automatic",
    outfile: output,
  });
  const { createElement: h } = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const {
    Markdown,
    CitedText,
    ResearchResults,
    SourceMark,
    AppendSources,
  } = require(output);
  const data = m.empty();
  data.works = [
    m.newWork("A", {
      title: "法律的概念",
      author: "H.L.A. 哈特",
      publisher: "法律出版社",
      year: "2011",
      edition: "2",
      language: "中文",
    }),
    m.newWork("A", {
      title: "The Concept of Law",
      author: "H. L. A. Hart",
      publisher: "Oxford University Press",
      year: "2012",
      edition: "3",
      language: "英文",
    }),
    m.newWork("A", { title: "出版信息不全", author: "甲", year: "2001" }),
    m.newWork("A", { title: "已在资料中", author: "乙", year: "2002" }),
  ];
  data.works[2].editions[0].edition = "";
  const picker = renderToStaticMarkup(
    h(AppendSources, { data, listed: [{ id: data.works[3].editions[0].id }] }),
  );
  assert(picker.includes("<strong>法律的概念</strong>"));
  assert(picker.includes("H.L.A. 哈特・法律出版社・2011・第 2 版"));
  assert(
    picker.includes("H. L. A. Hart・Oxford University Press・2012・3rd ed."),
  );
  assert(picker.includes(">甲・2001</small>"));
  assert(!picker.includes("已在资料中") && !picker.includes("・・"));
  console.log(
    "PASS compact source picker byline, publisher, year, edition and exclusion of current sources",
  );
  const render = (value) => renderToStaticMarkup(h(Markdown, { value }));
  const result = render(
    "首先，德沃金 **《认真对待权利》**（*Taking Rights Seriously*）。\n\n德沃金**《原则问题》**和 **《法律中的正义》**。\n\n凯尔森 ** 《纯粹法理论》 **。",
  );
  assert.equal((result.match(/<strong>/g) || []).length, 4);
  assert(result.includes("<em>Taking Rights Seriously</em>"));
  assert(!result.includes("*"));
  const safe = render(
    "**标题**\n\n1. 一\n2. 二\n\n> 引言\n\n\x60**《原文》**\x60\n\n[安全](https://example.org/guide) [本地](file:///x) [禁止](javascript:evil)\n\n![不加载](https://example.org/hidden)\n\n<script>ignored</script>",
  );
  assert(
    safe.includes("<ol") &&
      safe.includes("<blockquote>") &&
      safe.includes("<code>**《原文》**</code>"),
  );
  assert(!/<script|<img|file:|javascript:|\/hidden/.test(safe));
  assert(safe.includes('href="https://example.org/guide"'));
  console.log(
    "PASS Markdown emphasis with CJK book titles, lists, quotations, code, safe links and inert HTML",
  );
  const batch = {
    sources: [
      {
        编号: "S1",
        标题: "测试",
        链接: "https://example.org/book",
        数据源: "Crossref",
      },
    ],
    empty: ["豆瓣读书", "Open Library"],
    failed: ["原始原因"],
  };
  const table = renderToStaticMarkup(
    h(
      ResearchResults,
      { batch },
      h(Markdown, {
        Text: CitedText,
        value:
          "| 时间 | 文献 |\n|---|---|\n| 1961 | **《法律的概念》** [S1] |\n\n[S1][S1]",
      }),
    ),
  );
  assert(
    table.includes("<table>") &&
      table.includes("<strong>《法律的概念》</strong>"),
  );
  assert.equal((table.match(/定位检索资料 \[1\]/g) || []).length, 3);
  assert(table.includes("豆瓣读书、Open Library 未能获取检索结果。"));
  assert(!table.includes("原始原因"));
  const mixed = renderToStaticMarkup(
    h(
      ResearchResults,
      {
        local: [{ input: { 编号: 1, 主要责任者: [] }, title: "本地书" }],
        batch: {
          ...batch,
          sources: [
            batch.sources[0],
            {
              ...batch.sources[0],
              编号: "S2",
              标题: "书二",
              链接: "https://example.org/b2",
            },
          ],
        },
      },
      h(Markdown, {
        Text: CitedText,
        value: "见 [1]、S1【S2】[S1,S2][2，3]，编号 1。1961 年。",
      }),
    ),
  );
  assert.deepEqual(
    [...mixed.matchAll(/定位检索资料 \[(\d+)\]/g)].map((m) => m[1]),
    ["1", "2", "3", "2", "3", "2", "3", "1"],
  );
  assert(!mixed.includes("S1"));
  assert(mixed.includes("1961 年"));
  const interleaved = renderToStaticMarkup(
    h(
      ResearchResults,
      {
        local: [1, 3].map((编号) => ({
          input: { 编号, 主要责任者: [["作者"]] },
          title: "图书" + 编号,
        })),
        batch: {
          ...batch,
          empty: [],
          sources: ["2", "4"].map((编号) => ({
            ...batch.sources[0],
            编号,
            标题: "网页" + 编号,
            链接: "https://example.org/" + 编号,
          })),
        },
      },
      h(CitedText, { value: "[1] [S1] [3] S2 [2] [4]" }),
      h(SourceMark, { source: "https://example.org/2", index: 0 }),
    ),
  );
  assert.deepEqual(
    [...interleaved.matchAll(/aria-label="检索资料 \[(\d+)\]/g)].map(
      (m) => m[1],
    ),
    ["1", "3", "2", "4"],
  );
  assert.deepEqual(
    [...interleaved.matchAll(/定位检索资料 \[(\d+)\]/g)].map((m) => m[1]),
    ["1", "2", "3", "4", "2", "4", "2"],
  );
  assert(!interleaved.includes("文献库"));
  assert(
    interleaved.indexOf("图书3") < interleaved.indexOf('role="separator"'),
  );
  assert(
    interleaved.indexOf('role="separator"') < interleaved.indexOf("网页2"),
  );
  console.log(
    "PASS grouped library and online sources with stable URLs and citation targets",
  );
  console.log(
    "PASS one numeric citation format for library, web, adjacent and grouped marks",
  );
  console.log(
    "PASS Markdown tables, adjacent source references and uniform unavailable source labels",
  );
}
async function testEvidence() {
  const { service } = require("./build/app/online.cjs");
  const r = require(path.join(tmp, "research.cjs"));
  const transport = async (url, opt) => {
    assert(!opt.headers.Authorization && !String(url).includes("secret"));
    if (url.includes("openlibrary.org"))
      return Response.json({
        docs: [
          {
            title: "Second Book",
            key: "/works/OL123W",
            author_name: ["Alice Doe"],
            first_publish_year: 2014,
          },
        ],
      });
    assert(url.startsWith("https://api.crossref.org/"));
    return Response.json({
      message: {
        items: [
          {
            DOI: "10.1234/test",
            type: "book",
            title: ["Example Book"],
            author: [{ name: "Jane Doe" }],
            abstract: "<jats:p>Abstract</jats:p>",
            published: { "date-parts": [[2000]] },
            publisher: "Example Press",
          },
          { title: ["Missing DOI"] },
        ],
      },
    });
  };
  const batch = await service(
    "researchSearch",
    {
      scope: "",
      token: "secret",
      items: [
        {
          title: "Example Book",
          author: "Jane Doe",
          year: "2000",
          note: "secret",
        },
      ],
    },
    transport,
  );
  assert.equal(batch.sources.length, 2);
  assert.deepEqual(batch.empty, []);
  let retries = 0;
  const recovered = await service(
    "researchSearch",
    { items: [{ title: "Example Book", author: "Try again", year: "2022" }] },
    async (url, opt) => {
      if (++retries === 1) return new Response("", { status: 503 });
      return transport(url, opt);
    },
  );
  assert.equal(retries, 2);
  assert.deepEqual(recovered.failed, []);
  const unavailable = await service(
    "researchSearch",
    { items: [{ title: "Example Book", author: "Forbidden", year: "2021" }] },
    async () => new Response("", { status: 403 }),
  );
  assert.deepEqual(unavailable.failed, ["Crossref 返回 HTTP 403"]);
  assert(unavailable.sources.some((doc) => doc.数据源 === "Open Library"));
  const doubanPaths = [],
    times = [],
    titles = [];
  const chineseParams = {
    items: [{ title: "法律方法", author: "张三", year: "2011" }],
  };
  const byTitle = await service(
    "researchSearch",
    chineseParams,
    async (url, opt) => {
      assert(!opt.headers.Authorization);
      const u = new URL(url);
      if (u.hostname === "api.crossref.org") {
        times.push(Date.now());
        if (u.searchParams.has("query.title")) {
          titles.push(u.searchParams.get("query.title"));
          assert.equal(u.searchParams.get("query.author"), "张三");
          assert.match(u.searchParams.get("filter"), /type:book/);
        }
        return Response.json({
          message: {
            items: [
              null,
              { title: "法律方法", type: "book", DOI: "10.1000/test-22" },
            ],
          },
        });
      }
      if (u.hostname === "openlibrary.org") {
        titles.push(u.searchParams.get("q"));
        return Response.json({ docs: [] });
      }
      doubanPaths.push(u.hostname);
      if (doubanPaths.length === 1) return new Response(null, { status: 503 });
      return new Response(
        '<a href="https://www.douban.com/link2/?url=https%3A%2F%2Fbook.douban.com%2Fsubject%2F6820317%2F"><img></a><a href="https://book.douban.com/subject/6820317/">法律方法</a>',
      );
    },
  );
  assert.deepEqual(byTitle.failed, []);
  assert.deepEqual(titles, ["法律方法", "法律方法"]);
  assert(times.length === 2 && times[1] - times[0] >= 1000);
  assert.deepEqual(doubanPaths, ["search.douban.com", "www.douban.com"]);
  assert(
    byTitle.sources.some(
      (x) =>
        x.链接 === "https://book.douban.com/subject/6820317/" &&
        x.标题 === "法律方法",
    ),
  );
  assert(
    byTitle.sources.some(
      (x) => x.数据源 === "Crossref" && x.标题 === "法律方法",
    ),
  );
  const cachedTitle = await service(
    "researchSearch",
    chineseParams,
    async () => {
      throw Error("unexpected network request");
    },
  );
  assert.deepEqual(cachedTitle.failed, []);
  const inline = await service(
    "bookSearch",
    { source: "douban", title: "法学通论" },
    async () =>
      new Response(
        "<script>window.__DATA__ = " +
          JSON.stringify(
            {
              items: [
                {
                  title: "法学通论",
                  url: "https://book.douban.com/subject/2344567/",
                  abstract: "某甲 / 法律出版社 / 2020-01",
                },
              ],
            },
            null,
            2,
          ) +
          ";</script>",
      ),
  );
  assert.equal(inline[0].publisher, "法律出版社");
  assert.equal(inline[0].year, "2020");
  console.log(
    "PASS throttled title queries, Chinese coverage, alternate public links, multiline data and cache",
  );
  let blocked = 0;
  const verify = await service(
    "researchSearch",
    {
      scope: "法哲学",
      items: [{ title: "Example Book", author: "Jane Doe", year: "2000" }],
    },
    async (url, opt) => {
      if (!url.includes("douban.com")) return transport(url, opt);
      blocked++;
      return new Response("<html><title>安全验证</title></html>");
    },
  );
  assert.equal(blocked, 1);
  assert.deepEqual(verify.failed, ["豆瓣读书 需要访问验证"]);
  assert.deepEqual(verify.empty, ["豆瓣读书"]);
  const paused = await service(
    "researchSearch",
    {
      scope: "法哲学",
      items: [{ title: "Example Book", author: "Jane Doe", year: "2000" }],
    },
    async (url, opt) => {
      if (url.includes("douban.com")) blocked++;
      return transport(url, opt);
    },
  );
  assert.equal(blocked, 1);
  assert.deepEqual(paused.failed, verify.failed);
  console.log(
    "PASS Douban verification pauses network requests without dropping other sources",
  );
  assert(verify.sources.some((x) => x.数据源 === "Open Library"));
  console.log(
    "PASS research retries, recovery, verification, permanent errors and partial results",
  );
  const official = "https://api.deepseek.com/chat/completions";
  let webCalls = 0;
  let publicCalls = 0;
  const web = (target, catalog) =>
    service(
      "researchSearch",
      {
        scope: catalog === true ? "New English Topic" : "Jurisprudence",
        items: [
          {
            title: "Example Book",
            author: "John",
            year: "2000",
            note: "secret",
          },
        ],
        catalog,
        web: target ? { target, token: "private-key" } : undefined,
      },
      async (url, opt) => {
        if (url !== "https://api.deepseek.com/v1/tools/search") {
          publicCalls++;
          return transport(url, opt);
        }
        webCalls++;
        assert.equal(opt.headers.Authorization, "Bearer private-key");
        assert.equal(opt.redirect, "error");
        assert(!opt.body.includes("secret"));
        return Response.json({
          results: [
            {
              title: "书评",
              url: "https://example.org/review",
              summary: "summary",
            },
            { title: "invalid", url: "javascript:void(0)" },
          ],
        });
      },
    );
  const transient = async (mode) => {
    let tries = 0;
    const reply = await service(
      "researchSearch",
      {
        web: { target: official, token: "test-only" },
        catalog: false,
        items: [{ title: "Example Book", author: "Jane Doe", year: "2000" }],
      },
      async (url, opt) => {
        tries++;
        assert.equal(url, "https://api.deepseek.com/v1/tools/search");
        assert.equal(opt.headers.Authorization, "Bearer test-only");
        assert(!opt.body.includes("test-only"));
        if (mode === "timeout")
          throw new DOMException("timeout", "TimeoutError");
        if (mode === "busy")
          return new Response("", {
            status: 429,
            headers: { "Retry-After": "45" },
          });
        if (tries === 1) return new Response("", { status: 503 });
        return Response.json({
          results: [{ title: "Book", url: "https://example.org/one-book" }],
        });
      },
    );
    return { reply, tries };
  };
  const recoveredWeb = await transient("recover");
  assert.equal(recoveredWeb.tries, 2);
  assert.equal(recoveredWeb.reply.sources.length, 1);
  assert.deepEqual(recoveredWeb.reply.failed, []);
  for (const mode of ["busy", "timeout"]) {
    const wait = await transient(mode);
    assert.equal(wait.tries, 1);
    assert.match(wait.reply.failed[0], mode === "busy" ? /限制访问/ : /超时/);
  }
  console.log(
    "PASS DeepSeek explicit temporary failure recovery and no replay on timeout or long Retry-After",
  );
  const combined = await web(official);
  assert.deepEqual(
    combined.sources.map((s) => s.数据源).sort(),
    ["DeepSeek 网页搜索", "Crossref", "Open Library"].sort(),
  );
  assert(!JSON.stringify(combined).includes("private-key"));
  const sentence =
    "见S5、S25，另见[S1][S2][S3][S4]、【S8】、[S9, s10]、［S11］。AS1、S2B、https://example.org/S4";
  const fragments = r.sourceFragments(sentence);
  assert.equal(fragments.map((x) => x.label).join(""), sentence);
  assert.deepEqual(fragments.map((x) => x.id).filter(Boolean), [
    "S5",
    "S25",
    "S1",
    "S2",
    "S3",
    "S4",
    "S8",
    "S9",
    "S10",
    "S11",
  ]);
  console.log(
    "PASS combined search, adjacent and grouped source IDs, preserved report punctuation",
  );
  assert.equal(
    (await web("https://api.deepseek.com.invalid/chat/completions")).sources
      .length,
    2,
  );
  assert.equal(webCalls, 1);
  const count = publicCalls;
  const webOnly = await web(official, false);
  assert.deepEqual(
    webOnly.sources.map((x) => x.数据源),
    ["DeepSeek 网页搜索"],
  );
  assert.equal(webCalls, 2);
  assert.equal(publicCalls, count);
  assert.equal((await web("", false)).sources.length, 0);
  const noHits = await service(
    "researchSearch",
    {
      web: { target: official, token: "test-only" },
      catalog: false,
      items: [{ title: "No Hits", author: "Example", year: "2011" }],
    },
    async () => Response.json({ results: [] }),
  );
  assert.deepEqual(noHits.failed, []);
  assert.deepEqual(noHits.empty, ["DeepSeek 网页搜索"]);
  const partialBatch = await service(
    "researchSearch",
    {
      items: [
        { title: "Example Book", author: "Jane Doe", year: "2000" },
        { title: "Example Book", author: "Another", year: "2000" },
      ],
    },
    async () => new Response("", { status: 403 }),
  );
  assert(partialBatch.failed.length);
  assert.deepEqual(partialBatch.empty, []);
  console.log(
    "PASS distinguish empty, disabled and partially successful search providers",
  );
  assert.equal(webCalls, 2);
  assert.equal(publicCalls, count);
  assert.equal((await web("", true)).sources.length, 2);
  assert.equal(webCalls, 2);
  assert(publicCalls > count);
  assert.equal((await web(official, true)).sources.length, 3);
  assert.equal(webCalls, 3);
  console.log("PASS independent AI and catalog search, both and neither");
  assert.equal(r.progressText('{"元数据补充":{"说明":"不完整'), "不完整");
  console.log(
    "PASS opt-in web evidence, token isolation and partial report preview",
  );
  const [first, second] = batch.sources;
  assert.equal(first.摘要, "Abstract");
  assert.equal(second.链接, "https://openlibrary.org/works/OL123W");
  const d = structuredClone(sample),
    work = d.works[0],
    e = work.editions[0];
  Object.assign(e, {
    title: first.标题,
    year: "2000",
    publisher: "",
    source: "",
    people: [m.person("Jane Doe")],
    author: "Jane Doe",
  });
  const refs = r.snapshot([{ work, refs: 0 }], d);
  const row = {
    编号: 1,
    字段: "出版社",
    值: "Example Press",
    来源: first.编号,
  };
  const raw = JSON.stringify({
    元数据补充: {
      建议: [{ ...row, 值: "fabricated" }, { ...row, 来源: "S929" }, row],
    },
    文献推荐: {
      书目: [
        { 标题: "unknown", 来源: second.编号 },
        { 标题: "Second Book", 来源: second.编号, 主要责任者: "invention" },
      ],
    },
  });
  const result = r.parseReport(raw, refs, d, false, batch.sources);
  assert.equal(result.suggestions.length, 1);
  assert.equal(result.suggestions[0].value, "Example Press");
  assert.equal(result.books.length, 1);
  assert.equal(result.books[0].edition.people[0].name, "Alice Doe");
  const ctx = {
    文献: refs.map((x) => x.input),
    原分析: result,
    研究范围: "测试",
    检索资料: batch.sources,
  };
  const ask = { 选中文字: "引用", 提问: "依据是什么？" };
  const follow = r.followInput(ctx, [], ask);
  const scoped = { ...ctx, 文献类型: ["评注"], 标签: ["法学", "译作"] };
  for (const f of [r.planInput, r.followInput]) {
    const payload = f(scoped, [], ask);
    assert.deepEqual(payload.标签, scoped.标签);
    assert.deepEqual(payload.文献类型, scoped.文献类型);
    assert(!("标签" in f(ctx, [], ask)));
  }
  console.log("PASS selected research tags and document types in follow-ups");
  assert.deepEqual(follow.本次提问, ask);
  assert(!JSON.stringify(follow).includes("fabricated"));
  assert(!JSON.stringify(follow).includes(work.id));
  assert.equal(follow.原分析.建议[0].值, "Example Press");
  assert.equal(follow.检索资料[0].编号, first.编号);
  const replies = r.followInput(
    { ...ctx, 原分析: "作者分析" },
    [{ ...ask, 回答: "上次回答" }],
    ask,
  );
  assert.equal(replies.此前问答[0].回答, "上次回答");
  assert.equal(replies.原分析, "作者分析");
  assert.match(r.followPrompt, /不得推荐期刊文章/);
  const intent = "Which books would you put on my reading list?";
  const query = { 选中文字: "与问题相关的文字", 提问: intent };
  const plain = { 选中文字: intent, 提问: "这里的论证是怎样展开的？" };
  const rows = [
    {
      标题: second.标题,
      类型: "专著",
      来源: second.编号,
      主要责任者: "incorrect",
      理由: "**基础理论**",
    },
    { 标题: second.标题, 来源: second.编号 },
    { 标题: first.标题, 来源: first.编号 },
    { 标题: "虚构的标题", 来源: second.编号 },
    { 标题: "期刊论文", 类型: "期刊文章", 来源: "S3" },
    { 标题: "其他论文", 类型: "专著", 来源: "S4" },
  ];
  const docs = [
    ...batch.sources,
    { ...first, 标题: "期刊论文", 编号: "S3", 文献类型: "journal-article" },
    { ...first, 标题: "其他论文", 编号: "S4", 文献类型: "journal-article" },
  ];
  const obj = {
    书目请求: intent,
    回答: "可先看以下书籍。",
    文献推荐: { 书目: rows },
  };
  const packed = JSON.stringify(obj);
  const turn = r.parseFollowUp(packed, query, d, false, docs);
  assert.equal(turn.书目.length, 1);
  assert.equal(turn.书目[0].edition.title, second.标题);
  assert.equal(turn.书目[0].edition.author, "Alice Doe");
  assert.equal(turn.书目[0].source, second.链接);
  assert.equal(turn.回答, obj.回答);
  assert.equal(r.followPreview(packed.slice(0, -9)), obj.回答);
  assert.equal(r.followPreview("**解释**"), "**解释**");
  assert.equal(r.parseFollowUp(packed, plain, d, false, docs).书目, undefined);
  assert.equal(
    r.parseFollowUp(
      JSON.stringify({ ...obj, 书目请求: "" }),
      query,
      d,
      false,
      docs,
    ).书目,
    undefined,
  );
  assert.equal(
    r.parseFollowUp("仅提及《某书》。", plain, d, false, docs).书目,
    undefined,
  );
  const next = r.followInput(ctx, [turn], plain);
  assert.equal(next.此前问答[0].书目[0].标题, second.标题);
  assert(!JSON.stringify(next).includes(turn.书目[0].edition.id));
  assert(!JSON.stringify(next).includes("incorrect"));
  console.log(
    "PASS current-turn book requests, references, duplicate and article exclusion, ordinary reply and safe history",
  );
  const localRow = {
    类型: "专著",
    标题: "新书",
    主要责任者: "张三",
    年份: "2005",
    来源: "https://example.com/book",
  };
  const offline = r.parseFollowUp(
    JSON.stringify({
      ...obj,
      文献推荐: {
        书目: [
          localRow,
          { ...localRow, 标题: "非书", 类型: "期刊文章" },
          { ...localRow, 标题: "无出处", 来源: "S1" },
        ],
      },
    }),
    query,
    d,
  );
  assert.equal(offline.书目.length, 1);
  assert.equal(offline.书目[0].edition.title, "新书");
  console.log(
    "PASS recommendations without prior web results require book type and a source link",
  );
  console.log(
    "PASS follow up with source links, selection, filtered findings and author conversation",
  );
  for (const mismatch of [
    { 年份: "2011" },
    { 作者: "Someone else" },
    { 版次: "900" },
  ]) {
    assert.equal(
      r.parseReport(raw, refs, d, false, [{ ...first, ...mismatch }])
        .suggestions.length,
      0,
    );
  }
  for (const online of [true, false])
    for (const author of [true, false])
      assert.match(r.analysisFormat(author, online), /不得推荐期刊文章/);
  assert(r.builtin.every((t) => t.includes("不得推荐期刊文章")));
  assert.equal(r.loadPrompts({ current: ["定制", ""] }).current[0], "定制");
  for (const kind of [
    "journal-article",
    "book-chapter",
    "peer-review",
    "",
    "期刊文章",
  ]) {
    const rejected = r.parseReport(
      raw,
      refs,
      d,
      false,
      batch.sources.map((doc) => ({ ...doc, 文献类型: kind })),
    );
    assert.equal(rejected.books.length, 0);
    assert.equal(rejected.suggestions.length, 0);
  }
  assert.equal(
    r.progressText('{"文献推荐":{"说明":"错误","书目":[{"标题":"期刊文章"}]}}'),
    "",
  );
  assert(r.analysisFormat(true, true).includes("检索资料"));
  console.log(
    "PASS public discovery, source IDs, mismatched editions, linked recommendations and rejection of invented values",
  );
}
async function testSlowAnalysis() {
  const { service } = require("./build/app/online.cjs");
  const params = {
    target: "https://model.invalid/chat/completions",
    model: "example",
    token: "private-test",
    format: "format",
    prompt: "研究",
    input: { 检索资料: Array(29).fill({ 编号: "S1", 标题: "文献" }) },
  };
  const ask = (send, signal) => service("ai", params, send, signal);
  const ds = {
    ...params,
    target: "https://api.deepseek.com/chat/completions",
    model: "deepseek-v4-pro",
    token: 'Authorization: Bearer Bearer "sk-ta\u200bst" ',
  };
  let callsToModel = 0;
  const send = async (url, opts) => {
    assert.equal(opts.headers.Authorization, "Bearer sk-tast");
    assert.equal(opts.redirect, "error");
    assert.equal(opts.credentials, "omit");
    if (opts.method === "GET") {
      assert.equal(url, "https://api.deepseek.com/models");
      assert(!opts.body);
      return Response.json({ data: [{ id: ds.model }] });
    }
    callsToModel++;
    assert.equal(url, ds.target);
    assert(!opts.body.includes("sk-tast"));
    return Response.json({ error: { message: "sk-tast" } }, { status: 401 });
  };
  assert.match(await service("checkDeepSeek", ds, send), /通过/);
  await assert.rejects(
    service("ai", ds, send),
    (e) => e.message.includes("401") && !e.message.includes("sk-tast"),
  );
  assert.equal(callsToModel, 1);
  for (const token of ["sk-***", "sk-•••", "sk-part1 part2", "Bearer "])
    await assert.rejects(service("ai", { ...ds, token }, send), /API 密钥/);
  await assert.rejects(service("checkDeepSeek", params, send), /官方/);
  const recovered = await service(
    "ai",
    { ...ds, token: "Bearer sk-valid" },
    async (_, opts) => {
      assert.equal(opts.headers.Authorization, "Bearer sk-valid");
      return Response.json({ choices: [{ message: { content: "分析完成" } }] });
    },
  );
  assert.equal(recovered, "分析完成");
  console.log(
    "PASS DeepSeek authentication headers, masked-key rejection, credential validation and recovery after 401",
  );
  const event = (delta) =>
    "data: " + JSON.stringify({ choices: [{ delta }] }) + "\r\n\r\n";
  const bytes = Buffer.from(
    ": keep-alive\r\n\r\n" +
      event({ reasoning_content: "private" }) +
      event({ content: "文献" }) +
      event({ content: "研究" }) +
      "data: [DONE]\n\n",
  );
  const calls = [];
  const reply = await ask(async (url, o) => {
    calls.push(JSON.parse(o.body));
    return new Response(
      new ReadableStream({
        start(c) {
          for (const b of bytes) c.enqueue(Uint8Array.of(b));
          c.close();
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
  });
  assert.equal(reply, "文献研究");
  assert(calls[0].stream);
  assert(!("thinking" in calls[0]));
  for (const thinking of [false, true]) {
    const progress = [];
    await service(
      "ai",
      {
        ...params,
        model: "deepseek-v4-pro",
        target: "https://api.deepseek.com/chat/completions",
        thinking,
      },
      async (_, opt) => {
        calls.push(JSON.parse(opt.body));
        return new Response(bytes, {
          headers: { "Content-Type": "text/event-stream" },
        });
      },
      undefined,
      (t) => progress.push(t),
    );
    assert.equal(calls.at(-1).thinking.type, thinking ? "enabled" : "disabled");
    assert(progress.some((t) => t.includes("文献")));
    assert(!JSON.stringify(progress).includes("private"));
  }
  await assert.rejects(service("ai", { ...params, token: "  " }), /API 密钥/);
  console.log(
    "PASS model-specific thinking switch and visible SSE text without reasoning",
  );
  assert(!calls[0].messages[1].content.includes("private-test"));
  const json = () =>
    Response.json({ choices: [{ message: { content: "一次性响应" } }] });
  assert.equal(await ask(async () => json()), "一次性响应");
  assert.equal(
    await ask(async (_, o) =>
      JSON.parse(o.body).stream
        ? new Response("Stream not supported", { status: 400 })
        : json(),
    ),
    "一次性响应",
  );
  await assert.rejects(
    ask(async () => new Response(event({ content: "未完成" }))),
    /中断/,
  );
  await assert.rejects(
    ask(async () => {
      throw new DOMException("timed out", "TimeoutError");
    }),
    /超时/,
  );
  const ctrl = new AbortController();
  await assert.rejects(
    ask(async (_, o) => {
      ctrl.abort();
      o.signal.throwIfAborted();
    }, ctrl.signal),
    /停止/,
  );
  const { mock } = require("node:test");
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    let stream;
    const running = ask(
      async (_, opts) =>
        new Response(
          new ReadableStream({
            start(c) {
              stream = c;
              opts.signal.addEventListener("abort", () =>
                c.error(opts.signal.reason),
              );
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        ),
    );
    const turn = () => new Promise((r) => setImmediate(r));
    for (let n = 0; n < 4; n++) {
      await turn();
      mock.timers.tick(120000);
      stream.enqueue(Buffer.from(event({ content: "长" })));
    }
    stream.enqueue(Buffer.from("data: [DONE]\n\n"));
    stream.close();
    assert.equal(await running, "长长长长");
    const silent = ask(
      (_, o) =>
        new Promise((_, reject) =>
          o.signal.addEventListener("abort", () => reject(o.signal.reason)),
        ),
    );
    mock.timers.tick(301000);
    await assert.rejects(silent, /超时/);
  } finally {
    mock.timers.reset();
  }
  console.log(
    "PASS 8-minute AI stream, split UTF-8, reasoning isolation, JSON fallback, interruption and idle timeout",
  );
}

async function testMcp() {
  const { createMCP } = require("./build/app/mcp.cjs");
  const db = library(path.join(tmp, "mcp"));
  db.save(m.empty());
  db.set("aiProfiles", { secret: "nonbibliographic" });
  const old = library(path.join(tmp, "old-mcp"));
  old.save(m.empty());
  old.set("mcpCredential", "obsolete-test-placeholder");
  old.close();
  const reopened = library(path.join(tmp, "old-mcp"));
  assert.equal(reopened.get("mcpCredential"), null);
  reopened.close();
  let copied = "",
    allow = true,
    notifications = [],
    outcomes = [],
    beforeCommit,
    pause;
  const mcp = createMCP({
    copy: (s) => (copied = s),
    notify: (id) => {
      assert.equal(typeof id, "string");
      notifications.push(id);
      if (pause) {
        pause(id);
        return;
      }
      queueMicrotask(() => {
        beforeCommit?.(id);
        outcomes.push(mcp.commit(id, allow));
      });
    },
  });
  const probe = require("node:net").createServer();
  await new Promise((res, rej) =>
    probe.once("error", rej).listen(0, "127.0.0.1", res),
  );
  const port = probe.address().port;
  const control = (op, write) =>
    mcp.control(db, "临时文献库", { op, port, write });
  try {
    await assert.rejects(control("start"), /端口/);
    await new Promise((r) => probe.close(r));
    const { url } = await control("start");
    assert.equal(url, "http://127.0.0.1:" + port + "/mcp");
    await control("config");
    const headers = JSON.parse(copied).mcpServers.bibliotheca.headers;
    assert(!JSON.stringify(db.exportData()).includes("mcpCredential"));
    assert.equal(db.get("mcpCredential"), null);
    const post = (payload, changes = {}) =>
      fetch(url, {
        method: "POST",
        headers: {
          ...headers,
          "Content-Type": "application/json",
          Connection: "close",
          ...changes,
        },
        body: JSON.stringify(payload),
      });
    await control("codex");
    assert(
      copied.startsWith("[mcp_servers.bibliotheca]\n") &&
        copied.includes(headers.Authorization),
    );
    await control("vscode");
    assert.equal(
      JSON.parse(copied).servers.bibliotheca.headers.Authorization,
      headers.Authorization,
    );
    const ping = { jsonrpc: "2.0", id: "client", method: "ping" };
    assert.equal((await post(ping, { Authorization: "" })).status, 401);
    assert.equal(
      (await post(ping, { Origin: "https://example.org" })).status,
      403,
    );
    assert.equal(
      (await post(ping, { "MCP-Protocol-Version": "bad" })).status,
      400,
    );
    assert.equal(
      (await post({ jsonrpc: "2.0", method: "notifications/initialized" }))
        .status,
      202,
    );
    assert.equal(
      (await fetch(url, { headers: { ...headers, Connection: "close" } }))
        .status,
      405,
    );
    const call = async (method, params) =>
      (await post({ ...ping, method, params })).json();
    const invoke = (name, args = {}) =>
      call("tools/call", { name, arguments: args });
    assert.equal(
      (await call("initialize", { protocolVersion: "2025-06-18" })).result
        .protocolVersion,
      "2025-06-18",
    );
    assert.equal((await call("tools/list")).result.tools.length, 5);
    const book = {
      instruction: "请录入这两部文献",
      title: "示例法",
      author: "作者",
      year: "2002",
      topic: "A",
    };
    assert((await invoke("add_work", book)).error);
    await control("permission", true);
    assert.equal((await call("tools/list")).result.tools.length, 12);
    assert((await invoke("delete_work")).error);
    allow = false;
    assert((await invoke("add_work", book)).result.isError);
    allow = true;
    for (const bad of [
      { year: "0000" },
      { topic: "whatever" },
      { foo: "bar" },
      { source: "file:///bad" },
    ])
      assert((await invoke("add_work", { ...book, ...bad })).result.isError);
    const addResult = await invoke("add_work", book);
    assert(!addResult.result.isError, JSON.stringify(addResult));
    const a = addResult.result.structuredContent;
    assert((await invoke("add_work", book)).result.isError);
    const b = (await invoke("add_work", { ...book, title: "另一部著作" }))
      .result.structuredContent;
    const id = a.id,
      editionId = a.editionIds[0];
    const fill = (publisher) =>
      invoke("fill_metadata", {
        id,
        editionId,
        publisher,
        instruction: "补充出版社为" + publisher,
      });
    assert(!(await fill("初始出版社")).result.isError);
    assert((await fill("覆盖出版社")).result.isError);
    await invoke("append_note", {
      id,
      instruction: "追加备注原文",
      note: "原文",
    });
    await invoke("append_note", {
      id,
      instruction: "追加备注校对",
      note: "校对",
    });
    await invoke("organize_work", {
      id,
      instruction: "收藏并添加标签文献",
      star: true,
      tags: ["文献"],
    });
    await invoke("link_works", {
      id,
      instruction: "增加两部文献的关联",
      to: b.id,
      kind: "理论回应",
    });
    const work = (await invoke("get_work", { id })).result.structuredContent;
    assert.equal(work.editions[0].publisher, "初始出版社");
    assert.equal(work.related[0].id, b.id);
    assert.equal(work.note, "原文\n\n校对");
    assert(!JSON.stringify(work).includes("nonbibliographic"));
    assert.equal(
      (await invoke("search_works", { star: true, tag: "文献", query: "校对" }))
        .result.structuredContent.total,
      1,
    );
    assert.equal(
      (await invoke("search_authors")).result.structuredContent.items[0].works,
      2,
    );
    assert.equal(
      (await invoke("list_topics", { query: "A" })).result.structuredContent
        .items[0].count,
      2,
    );
    const descriptors = JSON.stringify((await call("tools/list")).result.tools);
    assert(!/题录|笔记|(?<!知识)领域/.test(descriptors));
    const current = () => db.read().works.find((w) => w.id === id);
    const update = (...items) =>
      invoke("update_works", { items }).then((x) => x.result);
    const del = (...items) =>
      invoke("delete_works", { items }).then((x) => x.result);
    const manual = { id, editionId, publisher: "修订出版社" };
    const change = {
      ...manual,
      authority: "出版社官方网站的出版信息",
      sourceUrl: "https://example.org/books/1",
    };
    const explicit = { id, title: "示例法", instruction: "删除《示例法》" };
    const backups = () =>
      fs.readdirSync(db.backups).filter((f) => f.startsWith("mcp-"));
    const waiting = new Promise((resolve) => {
      pause = resolve;
    });
    const canceled = update(change);
    const shown = await waiting;
    assert.equal(current().editions[0].publisher, "初始出版社");
    assert.equal(
      (
        await post({
          jsonrpc: "2.0",
          method: "notifications/cancelled",
          params: { requestId: "client" },
        })
      ).status,
      202,
    );
    assert((await canceled).isError);
    assert.equal(mcp.commit(shown, true), undefined);
    pause = null;
    const savedCount = backups().length;
    assert.equal(savedCount, 7);
    assert(
      !descriptors.includes("instruction") &&
        !descriptors.includes("authority"),
    );
    const rules = (await call("initialize", { protocolVersion: "2025-06-18" }))
      .result.instructions;
    for (const key of [
      "Agent",
      "对话",
      "20",
      "用户确认",
      "权威信息来源",
      "原话",
      "如实汇报",
    ])
      assert(rules.includes(key));
    assert((await update({ ...change, editionId: "bad" })).isError);
    assert((await update(change, change)).isError);
    assert((await del({ id, title: "另一部著作" })).isError);
    allow = false;
    assert((await del(explicit)).isError);
    assert.equal(backups().length, savedCount);
    assert.equal(current().editions[0].publisher, "初始出版社");
    allow = true;
    beforeCommit = () => {
      db.save({
        ...db.read(),
        works: db
          .read()
          .works.map((w) => (w.id === id ? { ...w, note: "在桌面修改" } : w)),
      });
    };
    const stale = await update(change);
    assert.match(stale.content[0].text, /已变化/);
    beforeCommit = null;
    assert.equal(current().note, "在桌面修改");
    assert.equal(backups().length, savedCount);
    const edited = await update(manual);
    assert(!edited.isError, edited.content[0].text);
    const { backup, entries } = edited.structuredContent;
    assert.deepEqual(entries[0].changes, [
      { field: "出版社", before: "初始出版社", after: "修订出版社" },
    ]);
    assert.equal(current().editions[0].publisher, "修订出版社");
    const json = fs.readFileSync(path.join(db.backups, backup), "utf8");
    assert(
      !json.includes("nonbibliographic") && !json.includes("mcpCredential"),
    );
    assert.equal(
      JSON.parse(json).works.find((w) => w.id === id).editions[0].publisher,
      "初始出版社",
    );
    assert(
      !(
        await update({
          id,
          editionId,
          instruction: "改标题、主要责任者、年份和标签",
          title: "修订标题",
          author: "修订作者",
          year: "2024",
          tags: [],
          note: "",
        })
      ).isError,
    );
    assert.equal(current().editions[0].author, "修订作者");
    assert.equal(current().note, "");
    assert.deepEqual(current().tags, []);
    const root = db.read();
    const more = Array.from({ length: 21 }, (_, i) =>
      m.newWork(
        "A",
        m.blank({ title: "测试书籍" + i, year: "2000", author: "甲" }),
      ),
    );
    db.save(m.organize({ ...root, works: [...root.works, ...more] }));
    db.link("test.pdf", more[0].editions[0].id);
    db.set("recent", [id, more[0].id]);
    const requests = more.map((w, i) => ({
      id: w.id,
      note: "修改" + i,
      instruction: "按编号修改测试书籍的备注",
    }));
    const rollback = db.read();
    const sql = new DatabaseSync(db.filename);
    const batch1 = requests.slice(0, 20),
      batch2 = requests.slice(20);
    const beforeCount = backups().length,
      noticeCount = notifications.length;
    const tooMany = await update(...requests);
    assert(tooMany.isError);
    assert.match(tooMany.content[0].text, /20 部文献/);
    assert.equal(backups().length, beforeCount);
    assert.equal(notifications.length, noticeCount);
    assert.deepEqual(db.read(), rollback);
    sql.exec(
      "CREATE TRIGGER failBatch BEFORE UPDATE ON works WHEN NEW.note='修改19' BEGIN SELECT RAISE(ABORT,'test'); END",
    );
    const failed = await update(...batch1);
    assert(failed.isError);
    assert.match(failed.content[0].text, /已回退到备份版本/);
    assert.deepEqual(db.read(), rollback);
    assert.equal(db.links().get("test.pdf"), more[0].editions[0].id);
    sql.exec("DROP TRIGGER failBatch");
    const changed = await update(...batch1);
    assert.equal(changed.structuredContent.entries.length, 20);
    assert.equal(changed.structuredContent.batches, 1);
    assert.equal((await update(...batch2)).structuredContent.entries.length, 1);
    assert.equal(db.read().works.at(-1).note, "修改20");
    const removing = more.map((w) => ({
      id: w.id,
      title: w.editions[0].title,
    }));
    const countBeforeDelete = backups().length;
    assert((await del(...removing)).isError);
    assert.equal(backups().length, countBeforeDelete);
    assert.equal(db.read().works.length, 23);
    sql.exec(
      "CREATE TRIGGER failDelete BEFORE DELETE ON works WHEN OLD.note='修改19' BEGIN SELECT RAISE(ABORT,'test'); END",
    );
    const failDelete = await del(...removing.slice(0, 20));
    assert.match(failDelete.content[0].text, /已回退到备份版本/);
    assert.equal(db.read().works.length, 23);
    assert.equal(db.links().get("test.pdf"), more[0].editions[0].id);
    sql.exec("DROP TRIGGER failDelete");
    sql.close();
    const removed = await del(...removing.slice(0, 20));
    assert(!removed.isError, removed.content[0].text);
    assert.equal(removed.structuredContent.entries.length, 20);
    assert.equal(
      (await del(removing[20])).structuredContent.entries[0].deleted.note,
      "修改20",
    );
    assert.equal(db.links().size, 0);
    assert.deepEqual(db.get("recent"), [id]);
    assert.equal(db.read().works.length, 2);
    const oldFolder = db.backups + ".hold";
    fs.renameSync(db.backups, oldFolder);
    try {
      const noBackup = await update({
        id,
        note: "不应保存",
        instruction: "请在备注填写不应保存",
      });
      assert(noBackup.isError);
      assert.match(noBackup.content[0].text, /未写入/);
      assert.equal(current().note, "");
    } finally {
      fs.renameSync(oldFolder, db.backups);
    }
    const demo = library(path.join(tmp, "mcp-demo"), true);
    try {
      demo.save(structuredClone(sample));
      const before = demo.read();
      const item = before.works[0];
      const { prepare } = require("./build/app/mcp-tools.cjs");
      const plan = prepare(
        "update_works",
        {
          items: [
            {
              id: item.id,
              star: !item.star,
              instruction: "切换这部文献的收藏状态",
            },
          ],
        },
        before,
      );
      const out = demo.saveMcp(before, plan);
      assert(out.data, out.message);
      assert.equal(out.data.works[0].star, !item.star);
      assert.equal(
        JSON.parse(fs.readFileSync(path.join(demo.backups, out.backup)))
          .works[0].star,
        item.star,
      );
    } finally {
      demo.close();
    }
    console.log(
      "PASS MCP cancellation, invalidated request and example library backup",
    );
    console.log(
      "PASS MCP agent instructions, exact deletion targets, stale edit, verified backup and abort on backup error",
    );
    console.log(
      "PASS MCP strict 20-item limit, reject 21 before any write, rollback within batch and return actual changes to agent",
    );
    await control("permission", false);
    assert((await invoke("append_note", { id, note: "不应写入" })).error);
    assert.equal(db.read().works.length, 2);
    mcp.stop();
    await control("start");
    await control("config");
    assert.equal(db.get("mcpCredential"), null);
    assert.equal((await post(ping)).status, 401);
    const newHeaders = JSON.parse(copied).mcpServers.bibliotheca.headers;
    assert.equal((await post(ping, newHeaders)).status, 200);
    console.log(
      "PASS MCP session token only, purge old entry, reject obsolete session on same port",
    );
    assert.notEqual(
      JSON.parse(copied).mcpServers.bibliotheca.headers.Authorization,
      headers.Authorization,
    );
    assert.equal((await control("status")).write, false);
    await control("stop");
    await control("start");
    await control("config");
    assert.notEqual(
      JSON.parse(copied).mcpServers.bibliotheca.headers.Authorization,
      headers.Authorization,
    );
    assert.equal((await post(ping)).status, 401);
    console.log(
      "PASS MCP HTTP negotiation, auth, origin, permissions, busy editor, twelve tools, validation, duplicate and overwrite protection, restart and revocation",
    );
  } finally {
    mcp.stop();
    if (probe.listening) probe.close();
    db.close();
  }
}

function testMarkdownBooks() {
  const { markdownBooks } = require(path.join(tmp, "transfer.cjs"));
  const single =
    "H.L.A. 哈特 著\n\n- 法律的概念（许家馨、李冠宜 译・法律出版社・2011・第 2 版・上、下册）";
  const d = readRecords(single, "A");
  assert.equal(d.works.length, 1);
  const e = d.works[0].editions[0];
  assert.equal(e.people[0].name, "H.L.A. 哈特");
  assert.equal(e.publisher, "法律出版社");
  assert.equal(e.year, "2011");
  assert.equal(e.edition, "2");
  assert.deepEqual(
    m.credits(e.credit).map((p) => [p.name, p.role]),
    [
      ["许家馨", "译者"],
      ["李冠宜", "译者"],
    ],
  );
  assert.equal(markdownBooks(d.works).trim(), single);
  assert.equal(e.people[0].role, "著");
  assert.deepEqual(
    e.volumes.map((v) => v.no),
    ["上册", "下册"],
  );
  assert.equal(
    markdownBooks(readRecords(single.replace(" 著", ""), "A").works).trim(),
    single,
  );
  for (const [label, expected, count] of [
    ["上下册", "上、下册", 2],
    ["上、下册", "上、下册", 2],
    ["2 册", "上、下册", 2],
    ["上中下册", "上、中、下册", 3],
    ["上、中、下册", "上、中、下册", 3],
    ["3 册", "上、中、下册", 3],
    ["4册", "4 册", 4],
    ["5 册", "5 册", 5],
    ["12 册", "12 册", 12],
  ]) {
    const input = single.replace("上、下册", label).replace(" 著", " 编");
    const items = readRecords(input, "A").works;
    const imported = items[0].editions[0];
    assert.equal(imported.people[0].role, "编");
    assert.equal(new Set(imported.volumes.map((v) => v.id)).size, count);
    assert.deepEqual(
      imported.volumes.map((v) => v.no),
      Array.from({ length: count }, (_, i) => m.defaultVolume(i + 1, count)),
    );
    const result = markdownBooks(items).trim();
    assert.equal(result, input.replace(label, expected));
    assert.equal(
      readRecords(result, "A", undefined, "书目.md").works[0].editions[0]
        .volumes.length,
      count,
    );
  }
  const one = single.replace("・上、下册", "");
  const solo = readRecords(one, "A").works;
  assert.equal(solo[0].editions[0].volumes.length, 0);
  assert.equal(markdownBooks(solo).trim(), one);
  assert.throws(
    () =>
      readRecords(
        single.replace("上、下册", "0 册"),
        "A",
        undefined,
        "items.md",
      ),
    /第 3 行/,
  );
  console.log(
    "PASS Markdown default authorship, editors, two, three and numeric volume counts and round trips",
  );
  const withoutEdition = single.replace("・第 2 版", "");
  assert.equal(
    markdownBooks(readRecords(withoutEdition, "A").works).trim(),
    withoutEdition,
  );
  console.log(
    "PASS Markdown bibliography exact author, translators, publication, year and edition",
  );
  const several =
    single +
    "\n- 法律的概念（同一出版社・2015・第 3 版）\n- 第二部著作（副标题）（甲、乙 译；丙 校・法学社・2010・第 1 版）\n\n甲、乙、丙 著\n\n- 多人合著（甲、乙、丙 译・东方\\・法律出版社・2023・第 1 版）";
  const rows = readRecords(
    "\uFEFF" + several.replaceAll("\n", "\r\n"),
    "A",
    undefined,
    "input.MD",
  ).works;
  assert.equal(rows.length, 3);
  assert.equal(rows[0].editions.length, 2);
  assert.equal(rows[1].editions[0].title, "第二部著作（副标题）");
  assert.equal(rows[2].editions[0].publisher, "东方・法律出版社");
  assert.equal(markdownBooks(rows).trim(), several);
  assert.throws(
    () =>
      readRecords("作者\n\n- 不完整的文献", "A", undefined, "list.markdown"),
    /第 3 行/,
  );
  const check = m.responsibilityLines(rows[2].editions[0]);
  assert.deepEqual(
    check.map((x) => [x.people.map((p) => p.name), x.truncated]),
    [
      [["甲", "乙"], true],
      [["甲", "乙"], true],
    ],
  );
  assert(!m.responsibilityLines(e)[1].truncated);
  console.log(
    "PASS Markdown groups, editions, multiple roles, escaped delimiters, validation and complete author names",
  );
}

async function testSubsequentSearch() {
  const r = require(path.join(tmp, "research.cjs")),
    { service } = require("./build/app/online.cjs");
  const job = { 提问: "文献呢", 选中文字: "" };
  const prior = {
    提问: "什么是解释性法理论，推荐相关经典专著文献",
    选中文字: "解释性法理论",
    回答: "解释",
  };
  const input = r.planInput(
    { 研究范围: "法哲学", 原分析: "要点", 文献: [] },
    [prior],
    job,
  );
  assert.equal(input.此前问答[0].提问, prior.提问);
  assert.equal(input.本次提问.提问, job.提问);
  const plan = r.readPlan(
    JSON.stringify({
      推荐书籍: true,
      检索词: "legal reasoning",
      候选书籍: [
        { 标题: "Legal Theory", 作者: "Author" },
        { 标题: "Legal Theory" },
        { 标题: "https://example.org/" },
        { 标题: "sk-redacted" },
      ],
    }),
  );
  assert.deepEqual(
    plan.items.map((i) => i.title),
    ["Legal Theory"],
  );
  assert.throws(() => r.readPlan("{}"));
  const no = r.readPlan(
    '{"推荐书籍":false,"检索词":"","候选书籍":[{"标题":"Quoted"}]}',
  );
  assert.equal(no.items.length, 0);
  const options = {
    follow: true,
    booksOnly: true,
    scope: plan.scope,
    items: plan.items,
    catalog: false,
    web: {
      target: "https://api.deepseek.com/chat/completions",
      token: "test-only",
    },
  };
  const urls = [];
  const response = await service(
    "researchSearch",
    options,
    async (url, opts) => {
      urls.push(url);
      const q = JSON.parse(opts.body).query;
      assert(q.includes("legal reasoning"));
      assert(!q.includes("文献呢"));
      return Response.json({
        results: [
          {
            title: "Legal Theory | Open Library",
            url: "https://openlibrary.org/works/OL1234567W",
            summary: "Inferred author and year 2020",
          },
          { title: "Legal Theory", url: "https://example.org/news" },
        ],
      });
    },
  );
  assert.deepEqual(urls, ["https://api.deepseek.com/v1/tools/search"]);
  assert.equal(response.sources[0].文献类型, "图书");
  assert.equal(response.sources[0].年份, "");
  assert.equal(response.sources[1].文献类型, "");
  console.log(
    "PASS contextual follow-up planning, restricted public terms, web-only search and catalogue link verification",
  );
  const old = r.includeFootnotes(2, null, [
    { source: response.sources[0].链接, title: "Legal Theory" },
  ]);
  const merged = r.mergeEvidence(2, old, response);
  assert.deepEqual(merged.hits, ["3", "4"]);
  assert.equal(merged.batch.sources.length, 2);
  const next = {
    ...response,
    sources: [
      {
        ...response.sources[0],
        标题: "Book Two",
        数据源: "Crossref",
        链接: "https://doi.org/10.1111/second",
        文献类型: "book",
      },
      ...response.sources,
    ],
  };
  const more = r.mergeEvidence(2, merged.batch, next);
  assert.deepEqual(more.hits, ["5", "3", "4"]);
  assert.equal(more.batch.sources[0].编号, "3");
  assert.equal(more.batch.sources[2].标题, "Book Two");
  assert.equal(merged.batch.sources.length, 2);
  const stable = r.mergeEvidence(2, more.batch, { ...response, sources: [] });
  assert.deepEqual(stable.batch.sources, more.batch.sources);
  const docs = more.batch.sources;
  const packed = JSON.stringify({
    回答: "请参考",
    文献推荐: {
      书目: [
        { 标题: "Legal Theory", 来源: "[3]" },
        { 标题: "Book Two", 来源: 5 },
      ],
    },
  });
  assert.equal(
    r.parseFollowUp(packed, job, m.empty(), false, docs, plan).书目.length,
    2,
  );
  assert.equal(
    r.parseFollowUp(packed, job, m.empty(), false, docs, no).书目,
    undefined,
  );
  const prose = r.parseFollowUp(
    "《Book Two》[5]",
    job,
    m.empty(),
    false,
    docs,
    { ...plan, items: [{ title: "Book Two" }] },
  );
  assert.equal(prose.书目.length, 1);
  const list = Array.from({ length: 90 }, (_, i) => ({ 编号: String(i + 1) }));
  const used = r.followSources(list, ["3"], { 提问: "[2]", 选中文字: "[1]" });
  assert(
    used.length <= 52 &&
      ["1", "2", "3", "90"].every((k) => used.some((v) => v.编号 === k)),
  );
  console.log(
    "PASS append-only source numbers, deduplication, older selected sources, book-only review and ordinary replies",
  );
  const cancel = new AbortController();
  await assert.rejects(
    service(
      "researchSearch",
      options,
      async (url, opts) => {
        cancel.abort();
        opts.signal.throwIfAborted();
      },
      cancel.signal,
    ),
    { name: "AbortError" },
  );
  console.log("PASS stopping further retrieval aborts transport");
}

function testLibraryAdditions() {
  const r = require(path.join(tmp, "research.cjs"));
  const data = m.empty();
  const one = m.newWork("A", { title: "第一部", author: "甲", year: "2001" });
  const second = m.newWork("D", {
    title: "第二部",
    author: "乙",
    year: "2011",
  });
  second.editions.push(
    m.forEntry({ title: "第二部", year: "2015", author: "乙", edition: "2" }),
  );
  second.links.push({ to: one.id, kind: "相关" });
  data.works = [one, second];
  const original = structuredClone(data);
  const local = r.snapshot([{ work: one, refs: 0 }], data);
  const online = { 编号: "S1", 标题: "检索", 链接: "https://example.org/book" };
  const batch = r.mergeEvidence(1, null, { sources: [online] }).batch;
  const [a, b] = second.editions;
  const next = r.appendLibraryRefs(
    local,
    batch,
    [b.id, "missing", b.id, local[0].id, a.id],
    data,
  );
  assert.deepEqual(
    next.map((i) => [i.input.编号, i.year, i.input.库内关联数]),
    [
      [1, "2001", 0],
      [3, "2015", 1],
      [4, "2011", 1],
    ],
  );
  assert.equal(r.appendLibraryRefs(next, batch, [a.id], data), next);
  assert.equal(local.length, 1);
  assert.deepEqual(original, data);
  const merged = r.mergeEvidence(next.length, batch, {
    sources: [online, { ...online, 链接: "https://example.org/other" }],
  });
  assert.deepEqual(merged.hits, ["2", "5"]);
  assert.deepEqual(
    batch.sources.map((s) => s.编号),
    ["2"],
  );
  const context = {
    研究范围: "法哲学",
    出版时间: "不限",
    文献: next.map((i) => i.input),
    原分析: "见[2]",
    检索资料: merged.batch.sources,
  };
  const job = { 提问: "分析追加的两版", 选中文字: "" };
  assert.deepEqual(r.planInput(context, [], job).追加文献编号, [3, 4]);
  const follow = r.followInput(context, [], job);
  assert.deepEqual(
    follow.文献.map((v) => v.年份),
    ["2001", "2015", "2011"],
  );
  assert(!JSON.stringify(follow).includes(b.id));
  console.log(
    "PASS append selected editions in order, skip duplicates, preserve previous results and include additions in follow-ups",
  );
}
function testNameAbbreviations() {
  const terms = {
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
  assert.deepEqual(Object.keys(terms).sort(), [...m.builtIn].sort());
  const entry = m.forEntry({
    title: "合著",
    author: "甲、乙、丙",
    credit: "一、二、三 译",
  });
  for (const [language, term] of Object.entries({
    ...terms,
    "fr-FR": terms.法文,
    "de-DE": terms.德文,
    未识别语言: "…",
  })) {
    assert.equal(m.primaryNames({ ...entry, language }), "甲、乙" + term);
    const lines = m.responsibilityLines({ ...entry, language });
    assert.deepEqual(
      lines.map((l) => [l.people.length, l.suffix]),
      [
        [2, term],
        [2, term],
      ],
    );
  }
  assert.equal(entry.people.length, 3);
  assert.equal(m.credits(entry.credit).length, 3);
  const pair = m.forEntry({
    author: "甲、乙",
    credit: "一、二 译",
    language: "英文",
  });
  assert.deepEqual(
    m.responsibilityLines(pair).map((l) => l.suffix),
    ["", ""],
  );
  console.log(
    "PASS localized name truncation across built-in languages for both responsibility groups",
  );
}
function testCorrections() {
  const r = require(path.join(tmp, "research.cjs"));
  const data = m.empty(),
    work = m.newWork("A", {
      title: "示例",
      author: "甲",
      publisher: "旧出版社",
      year: "2000",
      edition: "2",
      language: "中文",
    });
  data.works = [work];
  const e = work.editions[0],
    refs = r.snapshot([{ work, refs: 0 }], data);
  const s = {
    编号: "2",
    标题: "示例",
    数据源: "豆瓣读书",
    文献类型: "图书",
    作者: "甲",
    年份: "2000",
    版次: "2",
    出版社: "新出版社",
    语言: "中文",
    丛书: "法学丛书",
    链接: "https://example.org/catalog/one",
  };
  const row = (字段, 值, 来源 = "[2]") => ({ 编号: 1, 字段, 值, 来源 });
  const parse = (建议, sources = [s]) =>
    r.parseReport(
      JSON.stringify({ 元数据建议: { 建议 } }),
      refs,
      data,
      false,
      sources,
    ).suggestions;
  assert(refs[0].input.可修改字段.includes("出版社"));
  assert(!refs[0].input.可补字段.includes("出版社"));
  assert(refs[0].input.可补字段.includes("丛书"));
  const edit = row("出版社", "新出版社");
  const [change, addition] = parse(
    [
      row("出版社", "捏造"),
      edit,
      edit,
      row("丛书", "法学丛书", "3"),
      row("版次", "2", "3"),
    ],
    [
      s,
      {
        ...s,
        编号: "3",
        出版社: e.publisher,
        链接: "https://example.org/catalog/three",
      },
    ],
  );
  assert.equal(change.original, "旧出版社");
  assert.equal(addition.original, "");
  const updated = r.applySuggestion(data, change);
  assert.equal(updated.works[0].editions[0].publisher, "新出版社");
  assert.equal(updated.works[0].editions[0].series, "");
  assert.equal(e.publisher, "旧出版社");
  assert.equal(r.suggestionState(updated, change), "applied");
  const reloaded = r.refreshLibraryRefs(refs, updated);
  assert.equal(reloaded[0].input.出版社, "新出版社");
  assert.equal(refs[0].input.出版社, "旧出版社");
  e.publisher = "手工修改";
  assert.equal(r.applySuggestion(data, change), null);
  e.publisher = "旧出版社";
  for (const mismatch of [
    { 年份: "2008" },
    { 标题: "不同书" },
    { 版次: "3" },
    { 作者: "乙" },
    { 文献类型: "journal-article" },
    { 数据源: "Open Library" },
  ])
    assert.deepEqual(parse([edit], [{ ...s, ...mismatch }]), []);
  assert.deepEqual(
    parse([
      row("出版社", "新出版社", "99"),
      row("出版社", ""),
      row("丛书", "伪造"),
    ]),
    [],
  );
  const yr = parse(
    [row("年份", 2001)],
    [{ ...s, 年份: "2001", 出版社: e.publisher }],
  )[0];
  const withYear = r.applySuggestion(data, yr);
  assert.equal(r.applySuggestion(withYear, change), null);
  assert.equal(
    r.applySuggestion(withYear, change, [yr]).works[0].editions[0].publisher,
    "新出版社",
  );
  const older = m.forEntry({
    title: "示例",
    author: "甲",
    year: "1998",
    language: "中文",
  });
  work.editions.push(older);
  const olderFirst = r.applySuggestion(
    data,
    parse(
      [row("年份", 1996)],
      [{ ...s, 年份: "1996", 出版社: e.publisher }],
    )[0],
  );
  assert.equal(olderFirst.works[0].editions[0].id, older.id);
  const fresh = r.refreshLibraryRefs(refs, olderFirst);
  assert.equal(fresh.length, 1);
  assert.equal(fresh[0].input.年份, "1996");
  assert.equal(fresh[0].input.编号, 1);
  assert(!fresh[0].input.可修改字段.includes("语言"));
  assert(r.builtin[0].includes("修改建议"));
  assert(!r.builtin[0].includes("无需提出修改意见"));
  assert.equal(
    r.loadPrompts({ current: ["定制提示词"] }).current[0],
    "定制提示词",
  );
  console.log(
    "PASS sourced edits, opt-in, stale guard, independent fields and stable edition numbers after sort",
  );
  const job = { 提问: "再核对", 选中文字: "" };
  const res = r.parseFollowUp(
    JSON.stringify({ 回答: "核对完成", 元数据建议: { 建议: [edit] } }),
    job,
    data,
    false,
    [s],
    { books: false, items: [] },
    refs,
  );
  assert.equal(res.建议[0].value, "新出版社");
  assert(!res.书目);
  console.log("PASS metadata suggestions also supported in follow-up replies");
}
function testFollowCitations() {
  const r = require(path.join(tmp, "research.cjs"));
  const plan = { books: true, items: [{ title: "计划中的其他图书" }] },
    job = { 提问: "还有推荐的其他文献吗", 选中文字: "" };
  const make = (编号, 标题, 链接, 文献类型 = "") => ({
    编号,
    标题,
    链接,
    文献类型,
    数据源: "DeepSeek 网页搜索",
    作者: "",
    年份: "",
    版次: "",
    出版社: "",
    摘要: "",
    其他责任者: "",
    语言: "",
    丛书: "",
  });
  const sources = [
    make(
      "40",
      "专著甲 - 商务印书馆",
      "https://www.cp.com.cn/book/12345678-a.html",
    ),
    make("41", "二手信息", "https://example.org/secondary"),
    make("42", "专著乙 (豆瓣)", "https://book.douban.com/subject/1234567/"),
    make("43", "学术论文", "https://example.org/journal", "journal-article"),
    {
      ...make("44", "商务印书馆", "https://www.cp.com.cn/book/12345678-b.html"),
      摘要: "丛书所含品种",
    },
    make(
      "45",
      "拟推荐",
      "https://www.cp.com.cn.example.org/book/12345678-b.html",
    ),
    make("46", "其他文章", "https://example.org/review", "book-review"),
  ];
  const answer = "可补充两种专著[40][42]。其余资料未核实[41][43][44][45][46]。";
  for (const raw of [
    answer,
    JSON.stringify({ 回答: answer, 文献推荐: { 书目: [] } }),
    "两种【40、42】",
    JSON.stringify({ 回答: "两种", 文献推荐: [{ 来源: 40 }, { 来源: 42 }] }),
  ]) {
    const reply = r.parseFollowUp(raw, job, m.empty(), false, sources, plan);
    assert.deepEqual(
      reply.书目.map((b) => b.edition.title),
      ["专著甲", "专著乙"],
    );
    assert.equal(reply.书目[0].edition.publisher, "商务印书馆");
    assert.equal(reply.书目[1].source, sources[2].链接);
  }
  assert(
    !r.parseFollowUp(answer, job, m.empty(), false, sources, {
      ...plan,
      books: false,
    }).书目,
  );
  const data = m.empty();
  data.works = [m.newWork("A", { title: "专著甲" })];
  assert.deepEqual(
    r
      .parseFollowUp(answer, job, data, false, sources, plan)
      .书目.map((b) => b.edition.title),
    ["专著乙"],
  );
  assert(
    !r.parseFollowUp("暂无合适书目[41][43]", job, data, false, sources, plan)
      .书目,
  );
  console.log(
    "PASS numbered and empty-array replies, real book links, unknown sources, journal exclusions and duplicates",
  );
}

async function run() {
  testCorrections();
  testFollowCitations();
  testNameAbbreviations();
  testLibraryAdditions();
  testMarkdownBooks();
  await testSubsequentSearch();
  await testMcp();
  await testSlowAnalysis();
  await testBackupsAndFolders();
  testAnswers();
  await testEvidence();
  testResearch();
  await testZoteroFolders();
  await testPublicCatalogAndExports();
  await testLibraryRemoval();
  testLibrarySelection();
  await testKeySettings();
  await testDesktopRevision();
  testSupplement();
  await testFourthRevision();
  await testRevision3();
  testDirectoryAndLabels();
  testPeopleRevision();
  await testVersion5();
  await checkNewFeatures();
  testLegacy();
  assert.deepEqual(
    [1, 2, 3].map(
      (n) => sample.topics.filter((t) => t.split(".").length === n).length,
    ),
    [10, 51, 58],
  );
  assert.equal(sample.catalog["D.d.3"].name, "用益让与合同");
  assert.equal(sample.topics.filter((t) => sample.catalog[t].note).length, 0);
  assert.equal(
    m.authors(sample.works).find((a) => a.id === "hart").works.length,
    2,
  );
  assert.equal(
    m.authors(sample.works).find((a) => a.id === "wang").works.length,
    3,
  );
  assert.equal(m.counts(sample.works).A, 10);
  assert.equal(m.counts(sample.works)["A.b"], 5);
  assert.equal(m.counts(sample.works).D, 4);
  assert.equal(m.counts(sample.works)["D.d"], 1);
  assert(m.haystack(sample.works[4]).includes("法意"));
  assert(m.haystack(sample.works[4]).includes("下册"));
  const d = m.recode(sample, "", "K", "其他", ""),
    a = m.recode(d, "D.d", "K.a", "合同法", "说明");
  assert.equal(a.catalog["K.a.3"].name, "用益让与合同");
  assert.equal(a.works[9].topic, "K.a.1");
  assert.throws(() => m.recode(a, "K", "K.a.1.k", "循环", ""));
  assert.throws(() => m.recode(a, "A", "B", "重复", ""));
  assert.throws(() => m.recode(a, "A", "Z.a", "缺少父级", ""));
  assert(m.recode(a, "", "K.a.1.1", "第四层", "").topics.includes("K.a.1.1"));
  const separate = m.separate(sample.works, "eg0", "hart1996");
  assert.equal(separate.length, 17);
  assert.deepEqual(separate[0].editions, [
    sample.works[0].editions.find((e) => e.id === "hart1996"),
  ]);
  const fieldTest = structuredClone(sample.works[4]);
  fieldTest.note = "隐蔽的备注内容";
  fieldTest.editions[1].series = "古典名著丛书";
  fieldTest.editions[0].people[0].role = "总纂";
  fieldTest.editions[0].volumes[1].publisher = "第二分册出版社";
  const index = m.haystack(fieldTest, sample.catalog, ["另一关联类型"]);
  for (const q of [
    "备注内容",
    "名著丛书",
    "总纂",
    "第二分册出版社",
    "文献译介",
    "另一关联类型",
    "2 册",
    "张雁深",
    "法意",
    "下册",
    "法国",
    "商务印书馆",
    "法律思想史",
  ])
    assert(index.includes(m.norm(q)), q);
  console.log(
    "PASS detail fields across editions, volume, note, role and link search",
  );
  assert.equal(m.combine(separate, "eg0", [separate[0].id]).length, 16);
  assert.throws(() => m.combine(sample.works, "eg0", ["eg1"]));
  const p = m.assignPeople([
    m.newWork("A", { title: "甲", author: "[英] A" }),
    m.newWork("B", { title: "乙", author: "A", language: "英文" }),
  ]);
  assert.equal(m.authors(p).length, 1);
  assert.equal(m.authors(p)[0].nation, "英国");
  const { pngSize } = require(path.join(tmp, "diagramPng.cjs"));
  assert.deepEqual(pngSize(960, 600), { width: 3840, height: 2400 });
  for (const [w, h] of [
    [6094, 344],
    [3870, 19874],
    [1185, 105434],
    [700, 250000],
  ]) {
    const size = pngSize(w, h);
    assert(size.width <= 16384 && size.height <= 200000);
    assert(size.width * size.height <= 240_000_000);
    assert(Math.abs(size.width / w - size.height / h) <= 1 / Math.min(w, h));
    if (h < 200000) assert(size.width >= w && size.height >= h);
  }
  console.log("PASS diagram PNG scaling for wide, tall and large maps");
  const tree = diagram(sample.works, sample.catalog, new Set());
  assert.equal(tree.nodes.filter((n) => n.work).length, 16);
  assert.equal(
    new Set(tree.nodes.filter((n) => n.work).map((n) => n.work.id)).size,
    16,
  );
  // Each shared spine is drawn once, every non-root node has one incoming arm.
  assert.equal(
    tree.paths.length,
    1 + tree.nodes.filter((n) => n.expandable).length,
  );
  const ends = tree.paths.flatMap((d) =>
    d
      .split(/ M/)
      .filter((part) => part.includes(" H"))
      .slice(d.includes(" V") ? 1 : 0),
  );
  assert.equal(ends.length, tree.nodes.length - 1);
  assert(tree.paths.some((d) => d.includes(" V") && d.includes(" Q")));
  assert(tree.paths.every((d) => !d.includes(" C") && !d.includes("NaN")));
  const single = diagram([sample.works[0]], sample.catalog, new Set());
  assert(single.paths.every((d) => /^M[\d.]+ [\d.]+ H[\d.]+$/.test(d)));
  console.log(
    "PASS shared rounded spines, horizontal single-child arms and all visible endpoints",
  );
  assert(!tree.nodes.some((n) => n.title === "法意" || n.title === "上册"));
  assert.equal(
    diagram(sample.works, sample.catalog, new Set(["A"])).nodes.filter(
      (n) => n.work,
    ).length,
    6,
  );
  assert.equal(
    diagram(sample.works, sample.catalog, new Set(), {
      hidden: [],
    }).nodes.filter((n) => n.code).length,
    119,
  );
  const pair = structuredClone(sample.works.slice(0, 3));
  pair[1].links = [{ to: pair[0].id, kind: "文献译介" }];
  pair[2].links = [{ to: pair[0].id, kind: "理论回应" }];
  const map = (hiddenRelations, rows = pair, closed = []) =>
    diagram(rows, sample.catalog, new Set(closed), {
      relations: sample.relations,
      hiddenRelations,
    });
  assert.equal(map().edges.length, 0);
  assert.equal(map(null).edges.length, 0);
  const linked = map([]);
  assert.equal(linked.edges.length, 2);
  const same = structuredClone(pair);
  same[2].links[0].kind = same[1].links[0].kind;
  const sameKind = map([], same).edges;
  assert.equal(sameKind.length, 2);
  assert.deepEqual(
    sameKind
      .map((edge) =>
        edge.ends
          .map((n) => n.work.id)
          .sort()
          .join(":"),
      )
      .sort(),
    [1, 2].map((i) => [same[0].id, same[i].id].sort().join(":")).sort(),
  );
  console.log(
    "PASS each relation targets its own two visible books, including repeated labels",
  );
  assert.equal(branchColor, "#b9bbc4");
  assert.equal(defaultRelationColor, "#91a6c1");
  assert(linked.edges.every((e) => e.color === defaultRelationColor));
  assert.equal(hexColor(" #AbC "), "#aabbcc");
  assert.equal(hexColor("00ffCC"), "#00ffcc");
  for (const bad of ["#12", "4444", "#12345678", "url(#e)", "", null, 32])
    assert.equal(hexColor(bad), "");
  const colored = diagram(pair, sample.catalog, new Set(), {
    relations: [...sample.relations].reverse(),
    hiddenRelations: [],
    relationColors: { 文献译介: "#EE9900", 理论回应: "invalid" },
  });
  assert.deepEqual(
    colored.edges.map((e) => e.color),
    ["#ee9900", defaultRelationColor],
  );
  console.log(
    "PASS distinct branch and relation colors, HEX validation and per-kind overrides after reordering",
  );
  assert(linked.width > map().width);
  assert.equal(new Set(linked.edges.map((e) => e.x)).size, 2);
  for (const e of linked.edges) {
    assert.equal(e.heads.split("M").length, 3);
    assert(
      e.x + e.width / 2 < linked.width && e.y > 12 && e.y < linked.height - 12,
    );
  }
  assert.deepEqual(
    map(["理论回应"]).edges.map((e) => e.kind),
    ["文献译介"],
  );
  assert.deepEqual(
    map(["文献译介"]).edges.map((e) => e.kind),
    ["理论回应"],
  );
  assert.equal(map([], pair.slice(1)).edges.length, 0);
  assert.equal(map([], pair, ["A.b"]).edges.length, 0);
  assert.equal(diagramName(sample.catalog, ""), "全部文献.png");
  assert.equal(diagramName(sample.catalog, "A"), "A_法哲学.png");
  assert.equal(diagramName(sample.catalog, "A.b"), "A.b_法概念论.png");
  assert.equal(diagramName({ X: { name: "甲/乙:丙" } }, "X"), "X_甲_乙_丙.png");
  assert.equal(diagramName(sample.catalog, m.loose), "未归类.png");
  console.log(
    "PASS map dual arrows, shared nodes, deduplication, type filtering, collapsed endpoints and filenames",
  );
  console.log(
    "PASS hierarchy, moving subtrees, notes, multi-author aliases, independent languages, map counts",
  );
  let db = library(tmp);
  db.save(sample, true);
  {
    const {
      restoreOptions,
      optionsRemoved,
      filterSummary,
      hiddenFields,
    } = require(path.join(tmp, "views.cjs"));
    const views = restoreOptions(sample, null);
    const f = views.library.filter;
    const summary = (patch) =>
      filterSummary({ ...f, ...patch }, sample.relations);
    const count = (patch) => summary(patch).count;
    assert.equal(summary({}).limitsResults, false);
    assert.equal(summary({ hidden: ["多个版本"] }).limitsResults, true);
    assert.equal(summary({ to: "2000" }).limitsResults, true);
    assert.deepEqual(hiddenFields(f, sample.relations), [
      "空白领域",
      "文献关联",
    ]);
    assert.equal(count({}), 1);
    assert.equal(count({ hiddenRelations: [], hidden: [] }), 0);
    assert.equal(count({ hidden: [] }), 1);
    assert.equal(count({ hidden: [], hiddenRelations: ["文献译介"] }), 1);
    assert.equal(
      count({ hidden: ["责任方式", "多个版本"], hiddenRelations: [] }),
      1,
    );
    assert.equal(count({ from: "1900" }), 2);
    assert.equal(count({ to: "2000" }), 2);
    assert.equal(count({ from: "1900", to: "2000" }), 2);
    assert.equal(
      count({
        from: "1900",
        to: "2000",
        domain: "B",
        language: "中文",
        type: "专著",
        tag: "A",
      }),
      6,
    );
    const dirty = { ...views.library, filter: { ...f, from: "-1", to: "1.1" } };
    assert.deepEqual(
      restoreOptions(sample, { library: dirty }).library.filter,
      f,
    );
    console.log(
      "PASS active filter fields count defaults, grouped hidden options and year range",
    );
    for (const value of [
      "0",
      "0000",
      "-1",
      "−1",
      "+3",
      "1.5",
      ".2",
      "1e3",
      "12a",
      "9007199254740992",
      null,
      undefined,
    ])
      assert.equal(m.positiveInteger(value), "");
    assert.equal(m.positiveInteger("１９９９", 9999), "1999");
    assert.equal(m.positiveInteger("1"), "1");
    assert.equal(m.positiveInteger("10000", 9999), "");
    assert.equal(m.positiveInteger("65535", 65535), "65535");
    assert.equal(m.positiveInteger("65536", 65535), "");
    console.log(
      "PASS positive integer edits, invalid input and legacy filter values",
    );
    views.domains["B.c"] = {
      ...views.library,
      sort: "title",
      descending: true,
      filter: {
        ...views.library.filter,
        hiddenRelations: ["理论回应"],
        from: "1984",
      },
    };
    views.domains[m.loose] = { ...views.library, sort: "editions" };
    views.favorites.filter.domain = "B.c";
    views.relationColors = { 文献译介: "#48776a" };
    db.set("viewOptions", views);
    db.close();
    db = library(tmp);
    const recalled = restoreOptions(sample, db.get("viewOptions", {}));
    assert.deepEqual(recalled, views);
    const plan = m.siblingPlan(sample, "A");
    const shifted = restoreOptions(plan.insert("新领域"), recalled, plan.map);
    assert.deepEqual(shifted.domains["C.c"], views.domains["B.c"]);
    assert(!shifted.domains["B.c"]);
    assert.equal(shifted.favorites.filter.domain, "C.c");
    assert.equal(shifted.history.sort, "recent");
    assert.equal(shifted.library.sort, "added");
    const moved = m.recode(sample, "B", "K", "新名称", "");
    assert.deepEqual(
      restoreOptions(moved, views, m.domainMove("B", "K")).domains["K.c"],
      views.domains["B.c"],
    );
    const trimmed = m.removeDomain({ ...sample, relations: [] }, "B");
    assert(optionsRemoved(sample, trimmed));
    const cleaned = restoreOptions(trimmed, views);
    assert(!cleaned.domains["B.c"]);
    assert.deepEqual(cleaned.relationColors, {});
    assert.deepEqual(cleaned.domains[m.loose], views.domains[m.loose]);
    assert.equal(cleaned.favorites.filter.domain, "");
    console.log(
      "PASS SQLite view persistence, independent scopes, renumbering, moving and removal",
    );
  }
  const copy = db.read();
  assert.deepEqual(copy, sample);
  const bad = structuredClone(sample);
  bad.works[0].editions[1].language = "法文";
  assert.throws(() => db.save(bad));
  assert.deepEqual(db.read(), copy);
  assert.deepEqual(readRecords(JSON.stringify(copy), "A").backup, copy);
  const data = readRecords(csv(copy.works), "A").works;
  const count = copy.works.flatMap((w) => w.editions).length;
  assert.equal(data.length, count);
  assert.equal(
    data.find((w) => w.editions[0].volumes.length === 2).editions[0].volumes[1]
      .no,
    "下册",
  );
  assert(!csv(copy.works).includes("作者国籍"));
  assert.equal(readRecords(ris(copy.works), "A").works.length, count);
  assert.equal(
    zotero(copy.works[4], copy.works[4].editions[0]).numberOfVolumes,
    "2",
  );
  assert.equal(
    readRecords(
      "@book{t,title={My Title},year={2001},author={A and B},language={eng}}",
      "C",
    ).works[0].editions[0].people.length,
    2,
  );
  assert.equal(
    readRecords("[英] 哈特：《法律的概念》，法律出版社，2011。", "A").works[0]
      .editions[0].people[0].name,
    "哈特",
  );
  assert.equal(
    parseCitation("张三：《测试书》，甲出版社，2021。").year,
    "2021",
  );
  assert.equal(
    readRecords(
      "题名,作者,作者国籍,著作ID,语言\n甲,甲,中国,1,中文\n乙,乙,英国,1,英文",
      "D",
    ).works.length,
    2,
  );
  assert.equal(
    readRecords(
      '[{"title":"Book","language":"de","author":[{"family":"Schmidt"}]}]',
      "A",
    ).works[0].editions[0].language,
    "德文",
  );
  assert(fs.readdirSync(db.backups).some((n) => n.startsWith("before-change")));
  console.log(
    "PASS SQLite restart, integrity rejection, backup, JSON/CSV/RIS/BibTeX, Zotero and multi-volume export",
  );
  const folder = path.join(tmp, "books");
  fs.mkdirSync(folder);
  const file = path.join(folder, "input.pdf");
  fs.writeFileSync(file, "test book");
  const ed = m.filesFor(copy.works).find((e) => e.title.includes("下册"));
  const files = catalogue(db),
    rec = (await files.scan(folder)).files[0];
  await files.match(rec.id, ed.id);
  const plan = { id: rec.id, edition: ed.id, target: m.fileName(ed, ".pdf") },
    dest = path.join(folder, plan.target);
  fs.writeFileSync(dest, "existing");
  assert.equal((await files.rename([plan])).ok, 0);
  assert.equal(fs.readFileSync(dest, "utf8"), "existing");
  fs.unlinkSync(dest);
  assert.equal((await files.rename([plan])).ok, 1);
  assert.equal(fs.readFileSync(dest, "utf8"), "test book");
  db.close();
  db = library(tmp);
  assert.equal((await catalogue(db).scan()).files[0].match, ed.id);
  const prefs = catalogue(db),
    custom = [{ languages: ["中文", "日文"], format: "{标题}（{年份}）" }];
  prefs.options({ ...prefs.options(), naming: custom, namingDefaults: custom });
  db.close();
  db = library(tmp);
  const restart = catalogue(db);
  assert.deepEqual(restart.options().namingDefaults, custom);
  assert.deepEqual(restart.options().naming, custom);
  restart.options({ ...restart.options(), naming: m.namingGroups() });
  assert.deepEqual(restart.options().namingDefaults, custom);
  assert.throws(() =>
    restart.options({ ...restart.options(), naming: [...custom, ...custom] }),
  );
  console.log(
    "PASS independent current and default rename templates across database restart",
  );
  db.close();
  console.log(
    "PASS volume-specific file links, rename, collision handling, persistence",
  );
  const douban = "https://book.douban.com/subject/1234/",
    wc = "https://search.worldcat.org/title/1234";
  assert.equal(targetURL("https://example.org/subject/1234"), "");
  assert.equal(targetURL(douban + "?foo=1"), douban);
  assert.equal(targetURL(wc), wc);
  assert.match(
    searchURL("worldcat", "中文"),
    /search\.worldcat\.org\/search\?q=/,
  );
  assert.equal(
    fromBookPage(
      '<h1>图书</h1><div id="info">作者: [英] 甲<br>出版社: 测试出版社<br>译者: 乙</div>',
      douban,
    ).people[0].nation,
    "英国",
  );
  assert.equal(
    fromBookPage(
      '<script id="__NEXT_DATA__" type="application/json">' +
        JSON.stringify({
          props: {
            pageProps: {
              record: { title: "World title", publicationLanguage: "ger" },
            },
          },
        }) +
        "</script>",
      wc,
    ).language,
    "德文",
  );
  assert.equal(
    fromBookPage(
      '<h1>图书</h1><div id="info">作者: 甲<br>出版社: 乙</div>',
      douban,
    ).people[0].nation,
    "中国",
  );
  assert.throws(() => fromBookPage("unavailable", douban));
  console.log("PASS offline metadata fixtures");
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => fs.rmSync(tmp, { recursive: true, force: true }));
