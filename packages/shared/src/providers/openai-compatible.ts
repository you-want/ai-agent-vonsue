import { parseToolArguments, type ToolCall } from "../tools";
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
 * OpenAI 兼容协议实现（第 3 期加上 Function Calling）。
 *
 * 豆包方舟、DeepSeek、通义千问、Kimi 等都提供兼容接口，
 * 所以一家实现，多家可用。
 *
 * 工具调用的两个难点：
 *  1. 请求体要把我们的 ToolDefinition 转成 { type: "function", function: {...} }
 *  2. 流式 tool_calls 是**分片**来的（index + 累加的 arguments 字符串），
 *     必须按 index 拼完整，最后才能 JSON.parse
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
      const { signal, enableThinking, tools = [] } = options;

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
            messages: toWireMessages(messages),
            stream: true,
            ...(enableThinking ? { thinking: { type: "enabled" } } : {}),
            ...(tools.length
              ? {
                  tools: tools.map((tool) => ({
                    type: "function",
                    function: {
                      name: tool.name,
                      description: tool.description,
                      parameters: tool.parameters,
                    },
                  })),
                }
              : {}),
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

/** 我们的 ChatMessage → OpenAI wire 格式（tool 消息要带 tool_call_id） */
function toWireMessages(messages: ChatMessage[]) {
  return messages.map((message) => {
    if (message.role === "tool") {
      return {
        role: "tool",
        content: message.content,
        tool_call_id: message.toolCallId,
        ...(message.name ? { name: message.name } : {}),
      };
    }
    if (message.role === "assistant" && message.toolCalls?.length) {
      return {
        role: "assistant",
        content: message.content,
        tool_calls: message.toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: {
            name: call.name,
            arguments: call.rawArguments ?? JSON.stringify(call.arguments),
          },
        })),
      };
    }
    // 第 5 期：用户图片转成 OpenAI 兼容的 content parts。
    // 文本仍放在第一段，这样第 2 期的 <user_input> 隔离不会被拆散。
    if (message.role === "user" && message.attachments?.length) {
      return {
        role: "user" as const,
        content: [
          { type: "text", text: message.content },
          ...message.attachments.map((attachment) => ({
            type: "image_url",
            image_url: { url: attachment.dataUrl },
          })),
        ],
      };
    }
    return { role: message.role, content: message.content };
  });
}

/** 工具调用分片：index 相同的是同一次调用，arguments 要累加 */
interface PendingCall {
  id: string;
  name: string;
  arguments: string;
}

/** 逐块读取 SSE 流，解析成 StreamEvent */
async function* parseSSE(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal
): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const pending = new Map<number, PendingCall>();
  let callOrder: number[] = [];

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
          yield* flushCalls(pending, callOrder);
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

          // 工具调用分片，按 index 归并
          for (const piece of delta.tool_calls ?? []) {
            const index = Number(piece.index ?? 0);
            if (!pending.has(index)) {
              pending.set(index, { id: "", name: "", arguments: "" });
              callOrder.push(index);
            }
            const slot = pending.get(index)!;
            if (piece.id) slot.id = piece.id;
            if (piece.function?.name) slot.name += piece.function.name;
            if (piece.function?.arguments) {
              slot.arguments += piece.function.arguments;
            }
          }

          const finish = json.choices?.[0]?.finish_reason;
          if (finish === "tool_calls") {
            yield* flushCalls(pending, callOrder);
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
    yield* flushCalls(pending, callOrder);
    yield { type: "done" };
  } finally {
    reader.releaseLock();
  }
}

function* flushCalls(
  pending: Map<number, PendingCall>,
  order: number[]
): Generator<StreamEvent> {
  for (const index of order) {
    const slot = pending.get(index);
    if (!slot) continue;
    const call: ToolCall = {
      id: slot.id || `call_${index}_${Date.now()}`,
      name: slot.name,
      arguments: parseToolArguments(slot.arguments),
      rawArguments: slot.arguments,
    };
    yield { type: "tool_call", call };
    pending.delete(index);
  }
  order.length = 0;
}
