// Export at diagram resolution regardless of the current pan, zoom or display.
export function pngSize(width: number, height: number) {
  const scale = Math.min(
    4,
    16384 / width,
    200000 / height,
    Math.sqrt(240_000_000 / (width * height)),
  );
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
  };
}

// PNG chunks are length + type + payload + CRC32(type and payload).
function chunk(type: string, data = new Uint8Array()) {
  const bytes = new Uint8Array(data.length + 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  bytes.set(new TextEncoder().encode(type), 4);
  bytes.set(data, 8);
  let crc = -1;
  for (let i = 4; i < bytes.length - 4; i++) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  view.setUint32(bytes.length - 4, ~crc);
  return bytes;
}

export async function diagramPng(svg: SVGSVGElement) {
  const box = svg.viewBox.baseVal;
  const { width, height } = pngSize(box.width, box.height);
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  const image = new Image();
  image.src =
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(new XMLSerializer().serializeToString(clone));
  await image.decode();

  // A single canvas can fail or be clipped on long trees. Draw the same
  // vector image at integer offsets and compress consecutive rows in one stream.
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.min(height, 4096, Math.floor(2_097_152 / width));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw Error("无法创建画布。");
  let y = 0;
  const rows = new ReadableStream<BufferSource>({
    async pull(controller) {
      const h = Math.min(canvas.height, height - y);
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, h);
      ctx.drawImage(image, 0, -y, width, height);
      const pixels = ctx.getImageData(0, 0, width, h).data;
      if (ctx.isContextLost()) throw Error("无法绘制导图。");
      const stride = width * 4;
      // Each RGBA scanline starts with filter byte 0.
      const strip = new Uint8Array(h * (stride + 1));
      for (let i = 0; i < h; i++)
        strip.set(
          pixels.subarray(i * stride, (i + 1) * stride),
          i * (stride + 1) + 1,
        );
      controller.enqueue(strip);
      y += h;
      if (y === height) controller.close();
      else await new Promise((resolve) => setTimeout(resolve, 0));
    },
  });
  const stream = rows.pipeThrough(new CompressionStream("deflate"));
  const compressed = await new Response(stream).arrayBuffer();
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 6], 8);
  return new Blob(
    [
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", header),
      chunk("IDAT", new Uint8Array(compressed)),
      chunk("IEND"),
    ],
    { type: "image/png" },
  ).arrayBuffer();
}
