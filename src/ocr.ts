// MinerU v4 file-urls/batch. MB follows the same decimal units as earlier releases.
export const ocrMaxBytes = 200_000_000;
export const ocrSizeMessage = "单个文件大小不能超过 200 MB";

type Job = {
  token: string;
  batch?: string;
  bytes?: Blob | Uint8Array<ArrayBuffer>;
  start: number;
  end: number;
};
export async function ocr({ token, batch, bytes, start, end }: Job) {
  try {
    if (!token?.trim()) return { error: "请填写密钥。" };
    const headers = {
      Authorization: "Bearer " + token.trim(),
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    const base = "https://mineru.net/api/v4/";
    if (batch) {
      if (!/^[a-zA-Z0-9_-]+$/.test(batch)) throw Error();
      const r = await fetch(base + "extract-results/batch/" + batch, {
        headers,
        signal: AbortSignal.timeout(25000),
        redirect: "error",
      });
      const result = ((await r.json()) as any).data?.extract_result?.[0];
      if (!result) throw Error();
      return {
        state: result.state,
        url: result.full_zip_url,
        error: result.err_msg || null,
      };
    }
    const size = bytes instanceof Blob ? bytes.size : bytes?.byteLength;
    if (!bytes || !size) return { error: "无法读取 PDF 文件。" };
    if (size > ocrMaxBytes) return { error: ocrSizeMessage };
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 1 ||
      end < start ||
      end - start >= 200
    )
      return { error: "每次最多选择连续 200 页。" };
    const r = await fetch(base + "file-urls/batch", {
      headers,
      method: "POST",
      signal: AbortSignal.timeout(30000),
      redirect: "error",
      body: JSON.stringify({
        files: [
          {
            name: "document.pdf",
            is_ocr: true,
            page_ranges: start + "-" + end,
          },
        ],
        model_version: "pipeline",
      }),
    });
    const json = (await r.json()) as any;
    if (Number(json.code) === -60005) return { error: ocrSizeMessage };
    const target = new URL(json.data.file_urls[0]);
    if (target.protocol !== "https:") throw Error();
    // Pass the file-backed Blob straight to fetch. Do not duplicate the PDF in memory.
    const upload = await fetch(target.href, {
      method: "PUT",
      signal: AbortSignal.timeout(
        Math.max(180000, Math.ceil(size / 50000000) * 180000),
      ),
      body: bytes,
      redirect: "error",
    });
    if (upload.status === 413) return { error: ocrSizeMessage };
    if (upload.ok) return { id: json.data.batch_id };
  } catch {}
  return { error: "请求未完成，请检查 MinerU 密钥、文件大小和网络。" };
}
