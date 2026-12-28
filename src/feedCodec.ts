export const limit = 12 * 1024 * 1024;
export function feedText(bytes: Uint8Array, contentType = "") {
  if (bytes.length > limit) throw Error("订阅源超过 12 MB");
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 400));
  const charset =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? "utf-16le"
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? "utf-16be"
        : head.match(/<\?xml[^>]+\bencoding\s*=\s*['"]([\w-]+)/i)?.[1] ||
          contentType.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1] ||
          "utf-8";
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}
