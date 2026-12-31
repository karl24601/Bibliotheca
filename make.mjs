import fs from "node:fs";
import { build } from "esbuild";
import { createPackage } from "@electron/asar";
const out = "build/app";
fs.mkdirSync(out, { recursive: true });
for (const file of [
  "main.cjs",
  "mcp.cjs",
  "mcp-tools.cjs",
  "filter.cjs",
  "picker.cjs",
  "picker-preload.cjs",
  "picker-bar.html",
  "picker-bar.cjs",
  "vault.cjs",
  "results.cjs",
  "reading.cjs",
  "cloud-notes.cjs",
  "mineru.cjs",
  "database.cjs",
  "libraries.cjs",
  "files.cjs",
  "backup.cjs",
  "cloud-providers.cjs",
  "preload.cjs",
  "globals.css",
  "icon.ico",
  "icon.svg",
  "icon.png",
  "library.png",
  "index.html",
])
  fs.copyFileSync("src/" + file, out + "/" + file);
fs.writeFileSync(
  out + "/package.json",
  JSON.stringify({
    name: "bibliotheca",
    license: "MIT",
    productName: "Bibliotheca",
    main: "main.cjs",
    version: "1.0.0",
    description: "本地文献管理工作台",
  }),
);
await build({
  entryPoints: ["src/start.tsx"],
  bundle: true,
  jsx: "automatic",
  minify: true,
  charset: "utf8",
  target: "chrome130",
  define: { "process.env.NODE_ENV": '"production"' },
  outfile: out + "/app.js",
});
await build({
  entryPoints: ["src/online.ts"],
  bundle: true,
  platform: "node",
  target: "node24",
  charset: "utf8",
  outfile: out + "/online.cjs",
});
await build({
  entryPoints: ["src/model.ts"],
  bundle: true,
  platform: "node",
  target: "node24",
  charset: "utf8",
  outfile: out + "/model.cjs",
});
await build({
  entryPoints: ["src/sources.ts"],
  bundle: true,
  platform: "node",
  target: "node24",
  charset: "utf8",
  outfile: out + "/sources.cjs",
});
await createPackage(out, "build/app.asar");
