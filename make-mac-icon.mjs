// Optional artwork rebuild. The Mac packager uses the checked-in ICNS.
import { readFileSync, writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";

// Reuse the original monogram, without the square bookplate.
const beta = readFileSync("src/icon.svg", "utf8").match(/<path d="M8 92[^"]+"\/>/)?.[0];
if (!beta) throw new Error("Check the monogram in src/icon.svg");

// Continuous corners, inset by 100 px in the 1024 px artwork.
const plate="M50 0 C73 0 80 -0.4 86.8 3.1 C91.1 5.3 94.7 8.9 96.9 13.2 C100.4 20 100 27 100 50 C100 73 100.4 80 96.9 86.8 C94.7 91.1 91.1 94.7 86.8 96.9 C80 100.4 73 100 50 100 C27 100 20 100.4 13.2 96.9 C8.9 94.7 5.3 91.1 3.1 86.8 C-0.4 80 0 73 0 50 C0 27 -0.4 20 3.1 13.2 C5.3 8.9 8.9 5.3 13.2 3.1 C20 -0.4 27 0 50 0Z"
const corner=`<path d="M5 36 C5 21 14 8 27 7.3 C37 7.3 35 16 29 15 C25 14 27 10 29 11" stroke="currentColor" stroke-width="1.24" fill="none" stroke-linecap="round"/>
  <path d="M7.2 23 C6.3 17 8.7 13 12 10.6 C12 15 11 18.5 7.2 23Z M13.9 12.3 C16.3 7.5 21 5.1 25.5 5 C23.1 8.2 19.8 9 13.9 12.3Z M10 23 C14 16 18 15 23 14 C20 21 15 21 10 23Z M6.7 32 C8.5 25 13.5 24 17 23 C14 29 10 30 6.7 32Z"/>
  <circle cx="5" cy="36" r="1.5"/>`
const simple=`<path d="M7 30Q8 7 30 7Q14 13 7 30Z M11 25Q15 14 25 12Q20 23 11 25Z"/>`
function render(n) {
  const s = n === 16 ? .76 : n === 32 ? .72 : .586;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${n}" height="${n}" viewBox="0 0 1024 1024">
 <defs>
  <linearGradient id="ink" x2="0%" y2="100%">
   <stop stop-color="#2c2c30"/><stop offset="0.5" stop-color="#131316"/><stop offset="1" stop-color="#08080a"/>
  </linearGradient>
  <linearGradient id="edge" x2="0%" y2="100%">
   <stop stop-color="#ffffff" stop-opacity=".34"/><stop offset=".45" stop-color="#ffffff" stop-opacity=".04"/><stop offset="1" stop-color="#ffffff" stop-opacity=".13"/>
  </linearGradient>
  <filter id="shadow" x="-15%" y="-15%" width="130%" height="140%" color-interpolation-filters="sRGB">
   <feGaussianBlur stdDeviation="2.4"/>
  </filter>
  <path id="tile" d="${plate}"/>
  <g id="flourish">${n>=128?corner:simple}</g>
 </defs>
 <g transform="translate(100 100) scale(8.24)" color="#fff9ed" fill="currentColor">
  ${n>=64?'<use xlink:href="#tile" y="1.55" fill="#000" opacity=".21" filter="url(#shadow)"/>':''}
  <use xlink:href="#tile" fill="url(#ink)"/>
  <use xlink:href="#tile" transform="translate(.34 .34) scale(.9932)" fill="none" stroke="url(#edge)" stroke-width=".55"/>
  ${n>=64?[0,90,180,270].map(a=>`<use xlink:href="#flourish" transform="rotate(${a} 50 50)"/>`).join('\n  '):''}
  ${n>=64?`<circle cx="50" cy="50" r="36.1" fill="none" stroke="currentColor" stroke-width="${n>=256?1.25:n===128?1.55:2.1}"/>`:''}
  <g transform="translate(${(50-(n>=64?44:46)*s).toFixed(2)} ${(50-(n>=64?51.8:50)*s).toFixed(2)}) scale(${s})" ${n<64?'stroke="currentColor" stroke-width="'+(n===16?4:1.9)+'" stroke-linejoin="round"':''}>
   ${beta}
  </g>
 </g>
</svg>\n`
  return new Resvg(svg).render().asPng();
}

function chunk(type, body) {
  const header = Buffer.alloc(8);
  header.write(type, "ascii");
  header.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([header, body]);
}

// Standard and Retina representations, with simplified artwork below 128 px.
const slots = {
  icp4: 16, icp5: 32, icp6: 64, ic07: 128, ic08: 256, ic09: 512, ic10: 1024,
  ic11: 32, ic12: 64, ic13: 256, ic14: 512,
};
const images = new Map();
const parts = Object.entries(slots).map(([type, pixels]) => {
  if (!images.has(pixels)) images.set(pixels, render(pixels));
  return chunk(type, images.get(pixels));
});
writeFileSync("src/macOS.icns", chunk("icns", Buffer.concat(parts)));
