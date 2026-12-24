import { createMockProvider } from "./mock";
import { createOpenAICompatibleProvider } from "./openai-compatible";
import { createPolyLLMProvider } from "./polyllm";
import type { ChatProvider } from "./types";

export { createMockProvider } from "./mock";
export { createOpenAICompatibleProvider } from "./openai-compatible";
export { createPolyLLMProvider } from "./polyllm";
export type {
  ChatMessage,
  ChatProvider,
  Role,
  StreamEvent,
  StreamOptions,
  Usage,
} from "./types";

export interface GetProviderOptions {
  enableThinking?: boolean;
  /** 第 2 期：透传给演示模式，让人设切换在没有 API Key 时也能看出效果 */
  personaId?: string;
  /** 第 3 期：演示模式下是否启用工具调用 */
  enableTools?: boolean;
  /** 第 7 期：演示模式下是否启用多 Agent 编排 */
  enableDelegation?: boolean;
}

/**
 * 根据环境变量选择 provider。
 *
 * - polyllm（默认）：走 PolyLLM 统一接入层，换模型只改 `provider:model`
 * - native：原始的裸 fetch + SSE 实现，保留作教学对照
 * - mock：无 key 时的演示模式，clone 下来就能跑
 */
export function getProvider(options: GetProviderOptions = {}): ChatProvider {
  const driver = process.env.LLM_DRIVER ?? "polyllm";
  const apiKey = process.env.POLYLLM_API_KEY ?? process.env.LLM_API_KEY;

  if (driver === "mock" || !apiKey) {
    return createMockProvider({
      personaId: options.personaId,
      enableTools: options.enableTools,
      enableDelegation: options.enableDelegation,
    });
  }

  const name = process.env.LLM_PROVIDER_NAME ?? "PolyLLM";

  if (driver === "native") {
    return createOpenAICompatibleProvider({
      name,
      apiKey,
      baseUrl:
        process.env.LLM_BASE_URL ??
        "https://ark.cn-beijing.volces.com/api/v3",
      model: process.env.LLM_MODEL ?? "doubao-seed-1-6-250615",
    });
  }

  const model = process.env.POLYLLM_MODEL;
  return createPolyLLMProvider({
    name,
    apiKey,
    baseUrl:
      process.env.POLYLLM_BASE_URL ??
      process.env.LLM_BASE_URL ??
      "https://ark.cn-beijing.volces.com/api/v3",
    model:
      model ??
      `openai-compatible:${
        process.env.LLM_MODEL ?? "doubao-seed-1-6-250615"
      }`,
    enableThinking: options.enableThinking === true,
  });
}
