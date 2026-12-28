type Send = (url: string, init: RequestInit) => Promise<Response>;
type Chat = {
  target: string;
  model: string;
  prompt: string;
  format: string;
  input: unknown;
  token?: string;
  thinking?: boolean;
};
export function officialDeepSeek(target: string) {
  return /^https:\/\/api\.deepseek\.com\/(?:v1\/)?chat\/completions\/?$/i.test(
    target.trim(),
  );
}
// Accept either the API key alone or a pasted Authorization header.
// Never echo credentials or response bodies in diagnostics.
export function apiKey(raw: string) {
  const unquote = (s: string) =>
    s
      .trim()
      .replace(/^(['"\x60])([\s\S]*)\1$/, "$2")
      .trim();
  const key = unquote(
    unquote((raw || "").replace(/[\u200B-\u200D\u2060\uFEFF]/g, ""))
      .replace(/^authorization\s*:\s*/i, "")
      .replace(/^(?:Bearer\s+)+/i, ""),
  );
  if (
    !key ||
    /[^\x21-\x7e]|\*{3,}|\.{3,}/.test(key) ||
    /^(?:Bearer|undefined|null)$/i.test(key)
  )
    throw Error("请填写完整的 API 密钥，不能使用掩码或空格。");
  return key;
}
export function apiFailure(code: number, deepseek: boolean) {
  const label = deepseek ? "DeepSeek" : "模型接口";
  if (code === 401)
    return (
      label + " 认证失败（401）。请核对当前接口的 API 密钥，或更换有效密钥。"
    );
  if (code === 402 && deepseek) return "DeepSeek 余额不足（402）。";
  if (code === 403) return label + " 拒绝访问（403），请核对账号权限。";
  if (code === 429) return label + " 请求过于频繁（429），请稍后重试。";
  if (code === 404) return label + " 返回 404，请核对接口地址和模型名称。";
  return label + " 返回 " + code + "，请检查接口配置或稍后重试。";
}
export async function checkDeepSeek(
  p: { target: string; model: string; token: string },
  send: Send = fetch,
) {
  if (!officialDeepSeek(p.target))
    throw Error("请核对 DeepSeek 官方接口地址。");
  const token = apiKey(p.token);
  let response: Response;
  try {
    response = await send("https://api.deepseek.com/models", {
      method: "GET",
      signal: AbortSignal.timeout(12000),
      credentials: "omit",
      redirect: "error",
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    });
  } catch {
    throw Error("无法连接 DeepSeek，请检查网络。");
  }
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    throw Error(apiFailure(response.status, true));
  }
  let models;
  try {
    models = (await response.json()).data;
  } catch {}
  if (!Array.isArray(models)) throw Error("未能读取 DeepSeek 模型列表。");
  return !p.model.trim() ||
    models.some((item: any) => item?.id === p.model.trim())
    ? "密钥验证通过。"
    : "密钥验证通过，模型列表中未找到所填名称。";
}
export function hasThinking(target: string, model: string) {
  return (
    officialDeepSeek(target) &&
    /^deepseek-(?:v4-(?:pro|flash)|flash)$/.test(model.trim())
  );
}
const idleLimit = 5 * 60_000;
const overallLimit = 30 * 60_000;

// Watch inactivity, not time spent generating tokens. Keep the complete answer
// separate from reasoning, keep-alive frames and usage counters.
export async function complete(
  chat: Chat,
  send: Send = fetch,
  cancel?: AbortSignal,
  progress?: (text: string) => void,
) {
  let endpoint: URL;
  try {
    endpoint = new URL(chat.target);
  } catch {
    throw Error("请使用 HTTPS 接口地址。");
  }
  if (
    endpoint.username ||
    endpoint.password ||
    endpoint.protocol !== "https:" ||
    endpoint.hash
  )
    throw Error("请使用 HTTPS 接口地址。");
  if (typeof chat.prompt !== "string" || !chat.prompt.trim())
    throw Error("请填写提示词");
  const token = apiKey(chat.token || "");
  if (!chat.model?.trim() || !token) throw Error("请填写模型名称和 API 密钥。");
  const abort = new AbortController();
  const signal = cancel
    ? AbortSignal.any([cancel, abort.signal])
    : abort.signal;
  const timeout = () => abort.abort();
  const overall = setTimeout(timeout, overallLimit);
  let idle = setTimeout(timeout, idleLimit);
  const touch = () => {
    clearTimeout(idle);
    idle = setTimeout(timeout, idleLimit);
  };
  const messages = [
    { role: "system", content: chat.format },
    {
      role: "user",
      content:
        chat.prompt +
        "\n\n" +
        JSON.stringify(chat.input, (key, value) =>
          key && value === "" && !/^\d+$/.test(key) ? undefined : value,
        ),
    },
  ];
  const post = (stream: boolean) =>
    send(endpoint.href, {
      method: "POST",
      redirect: "error",
      credentials: "omit",
      signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({
        model: chat.model,
        stream,
        messages,
        ...(hasThinking(chat.target, chat.model)
          ? { thinking: { type: chat.thinking ? "enabled" : "disabled" } }
          : {}),
      }),
    });
  function problem(message: string): never {
    throw new ModelError(message);
  }
  class ModelError extends Error {}
  try {
    let response = await post(true);
    if ([400, 422].includes(response.status)) {
      const reason = await response.text();
      // Only retry a request explicitly rejected before generation.
      if (/\bstream(?:ing)?\b|流式/i.test(reason)) response = await post(false);
    }
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      problem(apiFailure(response.status, officialDeepSeek(chat.target)));
    }
    if (!response.body) return problem("模型未返回内容。");
    const reader = response.body.getReader(),
      decoder = new TextDecoder();
    let pending = "",
      answer = "",
      bytes = 0,
      finished = false,
      ended = false;
    let sse = /text\/event-stream/i.test(
      response.headers.get("content-type") || "",
    );
    let notified = 0,
      thinking = false;
    function consume(value: string, chunk: boolean) {
      let json;
      try {
        json = JSON.parse(value);
      } catch {
        return problem("模型响应不完整，请重试。");
      }
      if (json?.error) problem("模型服务返回错误，请稍后重试。");
      const choice = json?.choices?.[0];
      if (choice?.finish_reason === "length")
        problem("模型输出达到长度上限，请缩小研究范围后重试。");
      if (choice?.finish_reason === "content_filter")
        problem("模型服务中止了输出。");
      if (choice?.finish_reason) finished = true;
      const text = choice?.delta?.content ?? choice?.message?.content;
      if (typeof text === "string" && text) {
        answer += text;
        const now = Date.now();
        if (
          chunk &&
          progress &&
          (!notified || now - notified >= 150) &&
          answer.length <= 80000
        ) {
          notified = now;
          progress(answer);
        }
      } else if (
        chunk &&
        !answer &&
        !thinking &&
        choice?.delta?.reasoning_content
      ) {
        thinking = true;
        progress?.("");
      }
      if (!chunk && !answer) problem("请检查模型响应格式。");
    }
    function line(raw: string) {
      if (!raw.startsWith("data:")) return;
      const data = raw.slice(5).trim();
      if (data === "[DONE]") {
        ended = true;
        return;
      }
      if (data) consume(data, true);
    }
    try {
      while (!ended) {
        const { done, value } = await reader.read();
        if (done) {
          pending += decoder.decode();
          break;
        }
        touch();
        bytes += value.byteLength;
        if (bytes > 32 * 1024 * 1024) problem("模型响应过大，请缩小研究范围。");
        pending += decoder.decode(value, { stream: true });
        if (!sse && /^\s*(?:data:|:)/.test(pending)) sse = true;
        if (sse) {
          const lines = pending.split(/\r?\n/);
          pending = lines.pop()!;
          for (const entry of lines) {
            line(entry);
            if (ended) break;
          }
        }
      }
      if (sse) {
        if (!ended) line(pending);
        if (!ended && !finished) problem("模型连接中断，请重试。");
      } else consume(pending, false);
      if (!answer.trim()) problem("模型未返回分析内容。");
      return answer;
    } finally {
      void reader.cancel().catch(() => {});
    }
  } catch (e: any) {
    if (cancel?.aborted) throw Error("已停止分析。");
    if (
      abort.signal.aborted ||
      /Timeout|timed out|timeout/i.test(
        e?.name + " " + e?.message + " " + e?.cause?.code,
      )
    )
      throw Error("模型响应超时，请重试或缩小研究范围。");
    if (e instanceof ModelError) throw e;
    throw Error("模型连接中断，请检查网络或稍后重试。");
  } finally {
    clearTimeout(idle);
    clearTimeout(overall);
  }
}
