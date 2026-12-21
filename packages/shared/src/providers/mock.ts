import {
  DEFAULT_PERSONA_ID,
  PERSONA_PRESETS,
  unwrapUserInput,
} from "../personas";
import type { ToolCall } from "../tools";
import { formatImageSize } from "../multimodal";
import type { ChatMessage, ChatProvider, StreamEvent, StreamOptions } from "./types";
import { MCP_TOOL_PREFIX, parseRoutedName } from "../mcp/types";

export interface MockProviderOptions {
  /** 第 2 期：按人设给出不同风格的模拟回答 */
  personaId?: string;
  /** 第 3 期：是否启用工具（关闭后即使问题该调工具也不调） */
  enableTools?: boolean;
}

/**
 * 没有配置 API Key 时使用的演示 provider。
 *
 * 第 2 期：读取服务端注入的 System Prompt，模拟不同人设的回答风格。
 * 第 3 期：**模拟 Function Calling 的判断过程** —— 它先看用户问题是否
 * 命中某个工具，命中就发 tool_call 等 Agent 循环回填结果，再基于结果作答。
 * 这样无 Key 也能完整演示「模型 → 工具 → 模型」。
 */
export function createMockProvider(
  options: MockProviderOptions = {}
): ChatProvider {
  const preset =
    PERSONA_PRESETS.find(
      (p) => p.id === (options.personaId ?? DEFAULT_PERSONA_ID)
    ) ?? PERSONA_PRESETS[1];
  const toolsOn = options.enableTools !== false;

  return {
    name: "mock",

    async *streamChat(messages: ChatMessage[], options?: StreamOptions): AsyncGenerator<StreamEvent> {
      // 找最近一条 tool 消息 —— 有的话说明 Agent 循环已经回填了工具结果
      const lastTool = [...messages]
        .reverse()
        .find((message) => message.role === "tool");
      const lastUser = [...messages]
        .reverse()
        .find((message) => message.role === "user");
      const question = unwrapUserInput(lastUser?.content ?? "你好");

      // 第 5 期：演示模式不假装识别图片，只如实报告收到了什么。
      // 真正的识图需要配置支持 vision 的模型。
      if (lastUser?.attachments?.length) {
        yield* imageAnswer(lastUser.attachments, question);
        return;
      }

      if (lastTool) {
        yield* finalAnswer(preset.personaId, question, lastTool.content);
        return;
      }

      // 没有工具结果 → 模拟"模型判断要不要调工具"
      // 第 6 期：如果挂载了 MCP 工具，优先按关键词匹配它们（真实模型会看描述自己判断）
      const intended = detectTool(question, options?.tools ?? []);
      if (toolsOn && intended) {
        yield {
          type: "reasoning",
          text: `这个问题需要外部信息，我自己算容易出错 / 记不准 —— 调用 ${intended.name} 工具核实一下。`,
        };
        await sleep(500);
        const call: ToolCall = {
          id: `call_mock_${Date.now()}`,
          name: intended.name,
          arguments: intended.args,
          rawArguments: JSON.stringify(intended.args),
        };
        yield { type: "tool_call", call };
        // 本轮到此结束；Agent 循环会执行工具并回填，然后再次调用本 provider
        return;
      }

      yield* plainAnswer(preset.personaId, question, toolsOn);
    },
  };
}

/**
 * 极简意图识别：只为了演示，不代表真实模型的判断能力。
 * 第 6 期：先看挂载的 MCP 工具名/描述是否命中关键词，命中就优先调它，
 * 这样无 Key 也能演示「外部工具 → 回填 → 作答」的完整链路。
 */
function detectTool(
  question: string,
  tools: NonNullable<StreamOptions["tools"]>
): { name: string; args: Record<string, unknown> } | null {
  for (const tool of tools) {
    if (!tool.name.startsWith(MCP_TOOL_PREFIX)) continue;
    const parsed = parseRoutedName(tool.name);
    if (!parsed) continue;
    const { toolName } = parsed;
    if (/time|时间|几点|现在/.test(toolName) && /几点|时间|现在|日期/.test(question)) {
      return { name: tool.name, args: {} };
    }
    if (/read_file|file|文件/.test(toolName) && /读|文件|打开|note/.test(question)) {
      const filename = question.match(/([\w.-]+\.txt)/)?.[0] ?? "note.txt";
      return { name: tool.name, args: { filename } };
    }
    if (/summarize_hint|提示|介绍/.test(toolName) && /mcp|工具|外部|介绍/.test(question)) {
      return { name: tool.name, args: {} };
    }
  }
  const math = question.match(/([(]?\s*[0-9][0-9()+\-*/×÷.\s]*)/);
  if (math && /计算|算一下|等于多少|多少钱|多少|怎么算|[0-9]\s*[+\-*/×÷]/.test(question)) {
    const expr = math[1].trim().replace(/×/g, "*").replace(/÷/g, "/");
    return { name: "calculator", args: { expression: expr } };
  }
  if (/天气|气温|温度|下雨|穿什么/.test(question)) {
    const city = question.match(/(北京|上海|深圳|杭州|成都|广州|南京)/)?.[0] ?? "北京";
    return { name: "get_weather", args: { city } };
  }
  if (/搜|查一下|查查|资料|什么是|介绍|最新|agent|智能体|sse/i.test(question)) {
    return { name: "search_knowledge", args: { query: question } };
  }
  return null;
}

async function* finalAnswer(
  personaId: string,
  question: string,
  toolContent: string
): AsyncGenerator<StreamEvent> {
  const style =
    personaId === "concise"
      ? "一句话结论："
      : personaId === "scholar"
        ? "【基于检索结果的回答】"
        : "结论：";
  const reply =
    `${style}${toolContent}\n\n` +
    `──────── 第 3 期 · Agent 循环演示 ────────\n` +
    `刚才我做了三件事：① 判断这个问题需要工具；② 输出结构化的 tool_call；` +
    `③ 服务端执行工具并把结果以 tool 消息回填给我，我基于结果作答。\n` +
    `配好 POLYLLM_API_KEY 后，这串动作由真实模型自主完成。`;

  yield { type: "reasoning", text: "工具结果已回填，我据此组织最终回答。" };
  await sleep(300);
  for (const char of reply) {
    yield { type: "delta", text: char };
    await sleep(8);
  }
  yield { type: "done" };
}

async function* plainAnswer(
  personaId: string,
  question: string,
  toolsOn: boolean
): AsyncGenerator<StreamEvent> {
  const systemHint = toolsOn
    ? `当前已启用工具（calculator / get_weather / search_knowledge），但这道题我判断不需要调用。`
    : `当前工具已关闭，即使问题需要外部信息我也只能凭已有知识回答。`;

  const answers: Record<string, string> = {
    vonsue:
      `关于「${question}」，演示模式下我用已有知识回答。\n\n` +
      `${systemHint}\n试着问我「计算 (128+37)*2」「北京天气」或「什么是 AI Agent」，` +
      `你会看到我主动调用工具。`,
    scholar:
      `【已知】演示模式，未接入真实模型。\n【说明】${systemHint}`,
    concise: `演示模式：${systemHint}`,
  };

  yield { type: "reasoning", text: "这道题不需要外部工具，直接回答。" };
  await sleep(300);
  const reply = answers[personaId] ?? answers.vonsue;
  for (const char of reply) {
    yield { type: "delta", text: char };
    await sleep(10);
  }
  yield { type: "done" };
}

async function* imageAnswer(
  attachments: NonNullable<ChatMessage["attachments"]>,
  question: string
): AsyncGenerator<StreamEvent> {
  const lines = attachments.map(
    (item, index) =>
      `${index + 1}. ${item.name || "未命名图片"} · ${item.mimeType} · ${formatImageSize(item.size)}`
  );
  const reply =
    `演示模式：我收到了 ${attachments.length} 张图片，但没有接入视觉模型，不能假装看懂内容。\n\n` +
    `${lines.join("\n")}\n\n` +
    `你的文字问题是：${question || "（未填写）"}\n` +
    `配置支持 vision 的模型后，图片会按 image_url content part 一起发给模型；` +
    `这里的链路和真实模式是同一条。`;

  yield {
    type: "reasoning",
    text: "本轮带图片，但当前是 mock provider：只校验附件链路，不编造识别结果。",
  };
  await sleep(250);
  for (const char of reply) {
    yield { type: "delta", text: char };
    await sleep(6);
  }
  yield { type: "done" };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
