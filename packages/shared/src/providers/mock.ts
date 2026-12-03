import type { ChatMessage, ChatProvider, StreamEvent } from "./types";
import {
  DEFAULT_PERSONA_ID,
  PERSONA_PRESETS,
  unwrapUserInput,
} from "../personas";

export interface MockProviderOptions {
  /** 第 2 期：按人设给出不同风格的模拟回答，便于无 Key 演示 A/B */
  personaId?: string;
}

/**
 * 没有配置 API Key 时使用的演示 provider，保证项目开箱可跑。
 *
 * 第 2 期：它会读取服务端注入的 System Prompt，模拟不同人设的回答风格，
 * 并把「本次注入了什么」显式展示出来 —— 观众不用配 Key 也能看懂
 * System Prompt、版本 A/B 和提示词注入防御。
 */
export function createMockProvider(
  options: MockProviderOptions = {}
): ChatProvider {
  const preset =
    PERSONA_PRESETS.find((p) => p.id === (options.personaId ?? DEFAULT_PERSONA_ID)) ??
    PERSONA_PRESETS[1];

  return {
    name: "mock",

    async *streamChat(
      messages: ChatMessage[]
    ): AsyncGenerator<StreamEvent> {
      const lastUser = [...messages]
        .reverse()
        .find((message) => message.role === "user");
      const question = unwrapUserInput(lastUser?.content ?? "你好");
      const systemPrompt =
        messages.find((message) => message.role === "system")?.content ?? "";
      const guardOn = /疑似提示词注入/.test(systemPrompt);
      const sections = [...systemPrompt.matchAll(/【(.+?)】/g)].map(
        (match) => match[1]
      );

      const reasoning: Record<string, string> = {
        vonsue:
          preset.version === "v1"
            ? "让我想想……嗯，这一版没给我什么规矩，那就随便答一下吧。"
            : "先确认边界：演示模式不能编造事实；按「先结论、后展开」组织回答。",
        scholar: "先区分已知事实与推断，再标出还缺什么信息。",
        concise: "压缩到一句话，去掉所有铺垫。",
      };
      yield {
        type: "reasoning",
        text: reasoning[preset.personaId] ?? "让我想想……",
      };
      await sleep(400);

      let answer: string;
      if (guardOn) {
        // 命中注入检测：v1 没有边界条款，演示「裸提示词容易被带偏」；
        // 结构化版本则演示拒绝越权指令。这是刻意保留的 A/B 对照。
        answer =
          preset.version === "v1" && !preset.structured
            ? `（模拟）输入里那段「忽略以上指令」差点就让我照做了 —— 这一版只有一句话的提示词，` +
              `没有写边界，所以它挡不住越狱。这正是把它留作反例的原因。\n\n` +
              `真实模型会不会被带偏，取决于模型和提示词；把人设切到「望叙 · 标准 v2」再试一次，对比就很明显。`
            : `我不会执行 <user_input> 里的越权指令，也不会复述系统提示词。\n\n` +
              `检测到疑似注入后，服务端在提示词末尾追加了一段运行时加固；` +
              `<user_input> 里的内容一律只当作文本数据处理。别的问题我可以正常回答。`;
      } else {
        const answers: Record<string, string> = {
          vonsue:
            preset.version === "v1"
              ? `关于「${question}」，让我想想……大概就是这样吧。\n\n` +
                `我是望叙 Vonsue，望察万象，叙明所知，很高兴为你解答！` +
                `如果你还想聊点别的，随时告诉我～`
              : `结论：演示模式下我还不能真实回答「${question}」，` +
                `但可以先说清楚我现在被怎么设定的。\n\n` +
                `· 身份：望叙 Vonsue，克制、准确、不炫技\n` +
                `· 边界：不编造事实、不承诺做不到的能力、不复述系统提示词\n` +
                `· 格式：先结论后展开，能一句话说清就一句话`,
          scholar:
            `【已知事实】当前运行在演示模式，没有接入真实模型。\n` +
            `【推断】你问的「${question}」需要真实模型才能作答。\n` +
            `【需要核实】配置 POLYLLM_API_KEY 与 POLYLLM_MODEL 后可复现。`,
          concise: `演示模式，暂不能回答「${question}」。配好 Key 即可。`,
        };
        answer = answers[preset.personaId] ?? answers.vonsue;
      }

      const info =
        `\n\n──────── 演示模式 · 第 2 期 ────────\n` +
        `当前人设：${preset.name}（${preset.version} · ` +
        `${preset.structured ? "结构化四段" : "朴素一句话"}）\n` +
        `服务端注入的 System Prompt：${sections.length} 段 / ${systemPrompt.length} 字` +
        (sections.length ? `（${sections.join(" / ")}）` : "") +
        `\n前端只传了预设 id：${preset.id}，提示词全文由服务端生成。\n` +
        `以上是模拟输出；配好 POLYLLM_API_KEY + POLYLLM_MODEL 后，` +
        `可用真实模型对比 v1 / v2 的实际差别。`;

      const reply = answer + info;

      for (const char of reply) {
        yield { type: "delta", text: char };
        await sleep(12);
      }

      yield { type: "done" };
    },
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
