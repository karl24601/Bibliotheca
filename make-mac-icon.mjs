// Optional artwork rebuild. The Mac packager uses the checked-in ICNS.
import { mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

if (process.platform !== "darwin") {
  throw new Error("重绘 Mac 图标需要 macOS 自带的 iconutil。常规构建可直接使用 src/macOS.icns。");
}
const { Resvg } = await import("@resvg/resvg-js");

// Reuse the original monogram, without the square bookplate.
const beta = readFileSync("src/icon.svg", "utf8").match(/<path d="M8 92[^"]+"\/>/)?.[0];
if (!beta) throw new Error("Check the monogram in src/icon.svg");

// Keep the silhouette on whole pixels. A single dark fill reaches the
// transparent boundary, with no perimeter stroke or baked-in shadow.
const widths = new Map([
  [16, 14], [32, 26], [64, 52], [128, 104], [256, 206], [512, 412], [1024, 824],
]);
const plate = `M34.2 0 H65.8
  C75.65 0 80.58 0 85.43 1.64
  C91.46 3.84 96.16 8.54 98.36 14.57
  C100 19.42 100 24.35 100 34.2 V65.8
  C100 75.65 100 80.58 98.36 85.43
  C96.16 91.46 91.46 96.16 85.43 98.36
  C80.58 100 75.65 100 65.8 100 H34.2
  C24.35 100 19.42 100 14.57 98.36
  C8.54 96.16 3.84 91.46 1.64 85.43
  C0 80.58 0 75.65 0 65.8 V34.2
  C0 24.35 0 19.42 1.64 14.57
  C3.84 8.54 8.54 3.84 14.57 1.64
  C19.42 0 24.35 0 34.2 0 Z`;
const corner=`<path d="M5 36 C5 21 14 8 27 7.3 C37 7.3 35 16 29 15 C25 14 27 10 29 11" stroke="currentColor" stroke-width="1.24" fill="none" stroke-linecap="round"/>
  <path d="M7.2 23 C6.3 17 8.7 13 12 10.6 C12 15 11 18.5 7.2 23Z M13.9 12.3 C16.3 7.5 21 5.1 25.5 5 C23.1 8.2 19.8 9 13.9 12.3Z M10 23 C14 16 18 15 23 14 C20 21 15 21 10 23Z M6.7 32 C8.5 25 13.5 24 17 23 C14 29 10 30 6.7 32Z"/>
  <circle cx="5" cy="36" r="1.5"/>`
const simple=`<path d="M7 30Q8 7 30 7Q14 13 7 30Z M11 25Q15 14 25 12Q20 23 11 25Z"/>`
function render(n) {
  const width = widths.get(n);
  const inset = (n - width) / 2;
  const s = n === 16 ? .76 : n === 32 ? .72 : .586;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${n}" height="${n}" viewBox="0 0 ${n} ${n}">
 <defs>
  <linearGradient id="ink" x2="0%" y2="100%">
   <stop stop-color="#1c1c20"/><stop offset="0.5" stop-color="#131316"/><stop offset="1" stop-color="#08080a"/>
  </linearGradient>
  <g id="flourish">${n>=128?corner:simple}</g>
 </defs>
 <g transform="translate(${inset} ${inset}) scale(${width / 100})" color="#fff9ed" fill="currentColor">
  <path d="${plate}" fill="url(#ink)"/>
  ${n>=64?[0,90,180,270].map(a=>`<use xlink:href="#flourish" transform="rotate(${a} 50 50)"/>`).join('\n  '):''}
  ${n>=64?`<circle cx="50" cy="50" r="36.1" fill="none" stroke="currentColor" stroke-width="${n>=256?1.25:n===128?1.55:2.1}"/>`:''}
  <g transform="translate(${(50-(n>=64?44:46)*s).toFixed(2)} ${(50-(n>=64?51.8:50)*s).toFixed(2)}) scale(${s})" ${n<64?'stroke="currentColor" stroke-width="'+(n===16?4:1.9)+'" stroke-linejoin="round"':''}>
   ${beta}
  </g>
 </g>
</svg>\n`
  return new Resvg(svg).render().asPng();
}

// Give Apple the 5 logical sizes at both scales. Never write an ICNS header here.
const work = mkdtempSync("src/.mac-icon-");
try {
  const sources = join(work, "Bibliotheca.iconset");
  const compiled = join(work, "Bibliotheca.icns");
  const decoded = join(work, "decoded.iconset");
  mkdirSync(sources);
  const sizes = new Map();
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const filename = `icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`;
      const pixels = size * scale;
      sizes.set(filename, pixels);
      writeFileSync(join(sources, filename), render(pixels));
    }
  }
  execFileSync("/usr/bin/iconutil", ["-c", "icns", "-o", compiled, sources]);
  execFileSync("/usr/bin/iconutil", ["-c", "iconset", "-o", decoded, compiled]);
  for (const [filename, pixels] of sizes) {
    const png = readFileSync(join(decoded, filename));
    if (png.toString("ascii", 1, 4) !== "PNG" ||
        png.readUInt32BE(16) !== pixels || png.readUInt32BE(20) !== pixels) {
      throw new Error(`iconutil round-trip failed: ${filename}`);
    }
  }
  renameSync(compiled, "src/macOS.icns");
} finally {
  rmSync(work, { recursive: true, force: true });
}
