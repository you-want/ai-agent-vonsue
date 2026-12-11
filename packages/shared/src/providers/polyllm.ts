/**
 * PolyLLM provider —— 望叙的默认模型接入方式。
 *
 * PolyLLM 是微内核 + 插件架构：core 只负责协议、注册、解析和参数策略，
 * 供应商逻辑在插件里。这里复用了它的传输层（超时 / 取消 / 重试 / 错误分类），
 * 并写了一个 reasoning-aware 插件补上官方适配器丢掉的 reasoning_content。
 */
import {
  createLLM,
  providerStream,
  resolveProviderRuntime,
  PolyLLMError,
  type LLMPlugin,
  type UnifiedStreamChunk,
} from "@you-want/polyllm-core";
import { openAICompatiblePlugin } from "@you-want/polyllm-openai-compatible";
import {
  buildOpenAIRequestBody,
  openAIPlugin,
  parseOpenAIStreamEvent,
} from "@you-want/polyllm-openai";
import { deepSeekPlugin } from "@you-want/polyllm-deepseek";
import { anthropicPlugin } from "@you-want/polyllm-anthropic";
import { geminiPlugin } from "@you-want/polyllm-gemini";
import { parseToolArguments, type ToolCall } from "../tools";
import type {
  ChatMessage,
  ChatProvider,
  StreamEvent,
  StreamOptions,
  Usage,
} from "./types";

export interface PolyLLMProviderConfig {
  /** `provider:model`，例如 `openai-compatible:doubao-seed-1-6-250615` */
  model: string;
  apiKey: string;
  /** OpenAI 兼容网关地址，豆包方舟 / DeepSeek / 通义都填这里 */
  baseUrl: string;
  name?: string;
  enableThinking?: boolean;
}

/** 官方适配器会丢掉 reasoning_content；我们在 providerMetadata 里把它带出来 */
const REASONING_KEY = "vonsueReasoning";

/**
 * 自定义插件：OpenAI 兼容协议 + 保留思考过程。
 * 只覆盖 chatStream，其余能力（chat / listModels / createModelSpec）沿用官方插件。
 */
const reasoningCompatiblePlugin: LLMPlugin = {
  ...openAICompatiblePlugin,

  async *chatStream(request, config, context) {
    const runtime = resolveProviderRuntime("openai-compatible", config);

    const body = buildOpenAIRequestBody(
      { ...request, stream: true },
      context
    ) as unknown as Record<string, unknown>;

    // 豆包 / DeepSeek 用 thinking 字段开启深度思考，PolyLLM 的统一参数里没有这项
    if (runtime.extra.enableThinking === true) {
      body.thinking = { type: "enabled" };
    }

    const headers: Record<string, string> = {
      "content-type": "application/json",
      authorization: `Bearer ${runtime.apiKey}`,
      ...runtime.headers,
    };

    yield* providerStream<UnifiedStreamChunk>(
      "openai-compatible",
      `${runtime.baseUrl.replace(/\/$/, "")}/chat/completions`,
      { method: "POST", headers, body: JSON.stringify(body) },
      context,
      (event) => {
        const chunk = parseOpenAIStreamEvent(event, context.model.id);
        const choices = event.choices as
          | Array<{ delta?: { reasoning_content?: string; reasoning?: string } }>
          | undefined;
        const delta = choices?.[0]?.delta;
        const reasoning = delta?.reasoning_content ?? delta?.reasoning;

        if (!reasoning) return [chunk];

        return [
          {
            ...chunk,
            delta: { ...chunk.delta, content: undefined },
            providerMetadata: {
              ...(chunk.providerMetadata ?? {}),
              [REASONING_KEY]: reasoning,
            },
          },
        ];
      }
    );
  },
};

/**
 * 创建 PolyLLM provider。
 * 具体供应商由 model 前缀决定：`openai:` / `deepseek:` / `anthropic:` /
 * `gemini:` / `openai-compatible:`，换模型只改一个字符串。
 */
export function createPolyLLMProvider(
  config: PolyLLMProviderConfig
): ChatProvider {
  const llm = createLLM({
    // 用自定义插件替换官方 openai-compatible，其余用官方插件
    plugins: [
      reasoningCompatiblePlugin,
      openAIPlugin,
      deepSeekPlugin,
      anthropicPlugin,
      geminiPlugin,
    ],
    providers: {
      "openai-compatible": {
        apiKey: config.apiKey,
        baseUrl: config.baseUrl,
        extra: { enableThinking: config.enableThinking === true },
      },
      openai: { apiKeyEnv: "OPENAI_API_KEY" },
      deepseek: { apiKeyEnv: "DEEPSEEK_API_KEY" },
      anthropic: { apiKeyEnv: "ANTHROPIC_API_KEY" },
      gemini: { apiKeyEnv: "GEMINI_API_KEY" },
    },
    // 豆方舟的 Endpoint ID 不在内置清单里，允许作为远端自定义模型透传
    allowUnlistedModels: true,
  });

  return {
    name: config.name ?? "PolyLLM",

    async *streamChat(
      messages: ChatMessage[],
      options: StreamOptions = {}
    ): AsyncGenerator<StreamEvent> {
      let usage: Usage | undefined;
      const pending = new Map<number, { id: string; name: string; args: string }>();
      const callOrder: number[] = [];

      try {
        const chunks = llm.chatStream(
          config.model,
          {
            // 第 3 期：透传 tool 消息与工具意图，并把 tools 定义交给统一层
            messages: messages.map((message) => {
              // 第 5 期：PolyLLM 的 UnifiedMessage.content 本来就支持 content parts，
              // 所以这里只要把附件按它的字段格式拼进去，不用动上游插件。
              const content = message.attachments?.length
                ? [
                    { type: "text" as const, text: message.content },
                    ...message.attachments.map((attachment) => ({
                      type: "image_url" as const,
                      imageUrl: { url: attachment.dataUrl },
                    })),
                  ]
                : message.content;
              return {
                role: message.role,
                content,
                ...(message.toolCallId ? { toolCallId: message.toolCallId } : {}),
                ...(message.name ? { name: message.name } : {}),
                ...(message.toolCalls?.length
                  ? {
                      toolCalls: message.toolCalls.map((call) => ({
                        id: call.id,
                        type: "function" as const,
                        function: {
                          name: call.name,
                          arguments: call.rawArguments ?? JSON.stringify(call.arguments),
                        },
                      })),
                    }
                  : {}),
              };
            }),
            ...(options.tools?.length
              ? {
                  tools: options.tools.map((tool) => ({
                    type: "function" as const,
                    function: {
                      name: tool.name,
                      description: tool.description,
                      parameters: tool.parameters as unknown as Record<string, unknown>,
                    },
                  })),
                }
              : {}),
          },
          { signal: options.signal }
        );

        for await (const chunk of chunks) {
          const reasoning = chunk.providerMetadata?.[REASONING_KEY];
          if (typeof reasoning === "string" && reasoning.length > 0) {
            yield { type: "reasoning", text: reasoning };
          }

          if (chunk.delta.content) {
            yield { type: "delta", text: chunk.delta.content };
          }

          // 第 3 期：流式 tool_calls 按 index 归并，结束后一次性发 tool_call
          for (const piece of chunk.delta.toolCalls ?? []) {
            const index = Number(piece.index ?? 0);
            if (!pending.has(index)) {
              pending.set(index, { id: "", name: "", args: "" });
              callOrder.push(index);
            }
            const slot = pending.get(index)!;
            if (piece.id) slot.id = piece.id;
            if (piece.function?.name) slot.name += piece.function.name;
            if (piece.function?.arguments) slot.args += piece.function.arguments;
          }

          if (chunk.finishReason === "tool_calls") {
            yield* flushPolyCalls(pending, callOrder);
          }

          if (chunk.usage) {
            usage = {
              promptTokens: chunk.usage.promptTokens,
              completionTokens: chunk.usage.completionTokens,
            };
          }
        }
      } catch (error) {
        if (error instanceof PolyLLMError) {
          const category = String(error.details?.category ?? "unknown");
          throw new Error(`[${category}] ${error.message}`);
        }
        throw error;
      }

      yield* flushPolyCalls(pending, callOrder);
      yield { type: "done", usage };
    },
  };
}

function* flushPolyCalls(
  pending: Map<number, { id: string; name: string; args: string }>,
  order: number[]
): Generator<StreamEvent> {
  for (const index of order) {
    const slot = pending.get(index);
    if (!slot || !slot.name) continue;
    const call: ToolCall = {
      id: slot.id || `call_${index}_${Date.now()}`,
      name: slot.name,
      arguments: parseToolArguments(slot.args),
      rawArguments: slot.args,
    };
    yield { type: "tool_call", call };
    pending.delete(index);
  }
  order.length = 0;
}
