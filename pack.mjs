import { NtExecutable, NtExecutableResource } from "pe-library";
import { Data, Resource } from "resedit";
import { extractFile } from "@electron/asar";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const out = "build/Bibliotheca-1.0.0",
  input = "tools/win32";
fs.mkdirSync(path.join(out, "resources"), { recursive: true });
for (const name of fs.readdirSync(input)) {
  if (["electron.exe", "resources"].includes(name)) continue;
  fs.cpSync(path.join(input, name), path.join(out, name), { recursive: true });
}
const exe = NtExecutable.from(
  fs.readFileSync(path.join(input, "electron.exe")),
  { ignoreCert: true },
);
assert(!exe.is32bit());
const res = NtExecutableResource.from(exe);
// One language-independent application icon. Remove all of the runtime's
// icon variants before installing the Ex Libris artwork, including small views.
const icon = fs.readFileSync("src/icon.ico");
const ic = Data.IconFile.from(icon);
const sizes = [
  16, 20, 24, 28, 32, 36, 40, 44, 48, 56, 64, 72, 80, 96, 128, 256,
];
assert.deepEqual(
  ic.icons.map((i) => i.width || 256),
  sizes,
);
for (let i = res.entries.length - 1; i >= 0; i--) {
  if ([3, 14].includes(res.entries[i].type)) res.entries.splice(i, 1);
}
Resource.IconGroupEntry.replaceIconsForResource(
  res.entries,
  1,
  0,
  ic.icons.map((i) => i.data),
);
const vi = Resource.VersionInfo.fromEntries(res.entries)[0];
vi.setFileVersion(1, 0, 0, 0, 1033);
vi.setProductVersion(1, 0, 0, 0, 1033);
vi.setStringValues(
  { lang: 1033, codepage: 1200 },
  {
    CompanyName: "Bibliotheca",
    ProductName: "Bibliotheca",
    FileDescription: "Bibliotheca",
    InternalName: "Bibliotheca",
    OriginalFilename: "Bibliotheca.exe",
  },
);
vi.outputToResourceEntries(res.entries);
res.outputResource(exe);
fs.writeFileSync(
  path.join(out, "Bibliotheca.exe"),
  Buffer.from(exe.generate()),
);
// Read back the executable from disk. Every size in the first (and only)
// group must resolve to the exact same bytes as the original ICO.
{
  const packed = NtExecutable.from(
    fs.readFileSync(path.join(out, "Bibliotheca.exe")),
  );
  const { entries } = NtExecutableResource.from(packed);
  const groups = Resource.IconGroupEntry.fromEntries(entries);
  assert.equal(groups.length, 1);
  assert.equal(entries.filter((e) => e.type === 3).length, sizes.length);
  assert.deepEqual(
    groups[0].icons.map((i) => i.width || 256),
    sizes,
  );
  groups[0].icons.forEach(({ iconID, bitCount, width, height }, i) => {
    const frame = entries.find(
      (e) => e.type === 3 && e.id === iconID && e.lang === 0,
    );
    const dir = 6 + i * 16;
    const offset = icon.readUInt32LE(dir + 12);
    const size = icon.readUInt32LE(dir + 8);
    assert.equal(width, height);
    assert.equal(bitCount, 32);
    assert(
      frame &&
        Buffer.from(frame.bin).equals(icon.subarray(offset, offset + size)),
      "Invalid icon resource " + sizes[i],
    );
  });
}
fs.writeFileSync(path.join(out, "resources", "Bibliotheca.ico"), icon);
const asar = path.join(out, "resources/app.asar");
fs.copyFileSync("build/app.asar", asar);
const pkg = JSON.parse(extractFile(asar, "package.json").toString());
assert.equal(pkg.main, "main.cjs");
assert.equal(pkg.version, "1.0.0");
assert.equal(pkg.license, "MIT");
for (const file of [
  "main.cjs",
  "mcp.cjs",
  "mcp-tools.cjs",
  "filter.cjs",
  "database.cjs",
  "libraries.cjs",
  "files.cjs",
  "preload.cjs",
  "app.js",
  "index.html",
  "globals.css",
  "icon.ico",
  "icon.svg",
  "online.cjs",
  "model.cjs",
  "sources.cjs",
  "picker.cjs",
  "picker-preload.cjs",
  "vault.cjs",
  "backup.cjs",
  "cloud-providers.cjs",
  "results.cjs",
  "reading.cjs",
  "cloud-notes.cjs",
  "mineru.cjs",
])
  assert.deepEqual(
    extractFile(asar, file),
    fs.readFileSync("build/app/" + file),
  );
fs.writeFileSync(
  path.join(out, "third-party-notices.txt"),
  [
    "react",
    "react-dom",
    "scheduler",
    "lucide-react",
    "marked",
    "franc-min",
    "trigram-utils",
    "n-gram",
    "collapse-white-space",
  ]
    .map(
      (name) =>
        name +
        "\n" +
        fs.readFileSync(
          name === "franc-min"
            ? "src/franc-license.txt"
            : "node_modules/" +
                name +
                (fs.existsSync("node_modules/" + name + "/LICENSE")
                  ? "/LICENSE"
                  : "/license"),
          "utf-8",
        ),
    )
    .join("\n\n"),
);
fs.copyFileSync("MCP.md", path.join(out, "MCP.md"));
fs.copyFileSync("LICENSE", path.join(out, "LICENSE-Bibliotheca.txt"));
console.log("Windows desktop bundle, resources and entrypoint verified.");

fs.mkdirSync(path.join(out, "Data"), { recursive: true });
