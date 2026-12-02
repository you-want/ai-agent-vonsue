import type {
  ChatMessage,
  ChatProvider,
  StreamEvent,
  StreamOptions,
} from "./types";

interface OpenAICompatibleConfig {
  name: string;
  apiKey: string;
  baseUrl: string;
  model: string;
}

/**
 * OpenAI 兼容协议实现。
 * 豆包方舟、DeepSeek、通义千问、Kimi 等都提供兼容接口，
 * 所以一家实现，多家可用。
 */
export function createOpenAICompatibleProvider(
  config: OpenAICompatibleConfig
): ChatProvider {
  return {
    name: config.name,

    async *streamChat(
      messages: ChatMessage[],
      options: StreamOptions = {}
    ): AsyncGenerator<StreamEvent> {
      const { signal, enableThinking } = options;

      const response = await fetch(
        `${config.baseUrl.replace(/\/$/, "")}/chat/completions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: config.model,
            messages,
            stream: true,
            ...(enableThinking ? { thinking: { type: "enabled" } } : {}),
          }),
          signal,
        }
      );

      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new Error(
          `${config.name} 请求失败 (${response.status}): ${detail.slice(0, 300)}`
        );
      }

      if (!response.body) {
        throw new Error(`${config.name} 返回了空响应体`);
      }

      yield* parseSSE(response.body, signal);
    },
  };
}

/** 逐块读取 SSE 流，解析成 StreamEvent */
async function* parseSSE(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal
): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;

        const payload = trimmed.slice(5).trim();
        if (payload === "[DONE]") {
          yield { type: "done" };
          continue;
        }

        try {
          const json = JSON.parse(payload);
          const delta = json.choices?.[0]?.delta ?? {};

          // 思考过程：DeepSeek / 豆包等会把推理内容放在 reasoning_content
          const reasoning = delta.reasoning_content ?? delta.reasoning;
          if (reasoning) {
            yield { type: "reasoning", text: reasoning };
          }

          const text = delta.content;
          if (text) {
            yield { type: "delta", text };
          }

          if (json.usage) {
            yield {
              type: "done",
              usage: {
                promptTokens: json.usage.prompt_tokens,
                completionTokens: json.usage.completion_tokens,
              },
            };
          }
        } catch {
          // 忽略无法解析的碎片行，流式响应中偶尔会出现
        }
      }
    }

    if (signal?.aborted) return;
    yield { type: "done" };
  } finally {
    reader.releaseLock();
  }
}
