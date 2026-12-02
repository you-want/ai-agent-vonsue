import type { ChatMessage, ChatProvider, StreamEvent } from "./types";

/** 没有配置 API Key 时使用的演示 provider，保证项目开箱可跑 */
export function createMockProvider(): ChatProvider {
  return {
    name: "mock",

    async *streamChat(
      messages: ChatMessage[]
    ): AsyncGenerator<StreamEvent> {
      const lastUser = [...messages]
        .reverse()
        .find((message) => message.role === "user");
      const question = lastUser?.content ?? "你好";

      yield {
        type: "reasoning",
        text: "让我想想……用户在问一个很有意思的问题。",
      };
      await sleep(400);

      const reply =
        `你刚才问的是「${question}」。\n\n` +
        "我是望叙 Vonsue，望察万象，叙明所知。\n\n" +
        "现在运行在**演示模式**——因为我还没有拿到 API Key。" +
        "去 `apps/web/.env.local` 里配置 `LLM_API_KEY` 和 `LLM_BASE_URL`，" +
        "我就能真的思考并调用模型了。\n\n" +
        "以望收见闻，以叙答所思。";

      for (const char of reply) {
        yield { type: "delta", text: char };
        await sleep(18);
      }

      yield { type: "done" };
    },
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
