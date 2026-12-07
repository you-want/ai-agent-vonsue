# 手写 Function Calling vs Vercel AI SDK

第 3 期我们手写了整套工具调用。这张表回答一个常被问到的问题：**既然 AI SDK 一行 `streamText({ tools })` 就能做，为什么还要手写？**

答案不是「手写更好」，而是：**先手写一遍，再看抽象，才知道抽象替你做了什么、隐藏了什么。**

## 同一件事的两种写法

### 我们手写的（第 3 期）

```ts
// 1. 定义工具：name / description / JSON Schema
const tools = listTools();

// 2. 请求时带上定义
llm.chatStream(model, { messages, tools }, { signal });

// 3. 解析流式 tool_calls 分片（按 index 累加 arguments）
if (piece.function?.arguments) slot.arguments += piece.function.arguments;

// 4.  ourselves 执行工具
const result = await executeTool(call);

// 5. 把结果作为 tool 消息回填，再问模型
working.push({
  role: "tool",
  content: result.content,
  toolCallId: result.callId,
});
// → 回到步骤 2，循环直到模型不再发 tool_call
```

对应代码：

| 步骤 | 文件 |
|---|---|
| 工具定义 / 白名单 / 参数校验 | `packages/shared/src/tools.ts` |
| 分片归并与 wire 格式转换 | `packages/shared/src/providers/openai-compatible.ts`、`polyllm.ts` |
| Agent 循环 | `packages/shared/src/agent.ts` |
| 服务端编排 | `apps/web/src/app/api/chat/route.ts` |

### AI SDK 的写法（对照，未引入依赖）

```ts
import { streamText, tool } from "ai";
import { z } from "zod";

const result = streamText({
  model: openai("gpt-4o-mini"),
  messages,
  tools: {
    calculator: tool({
      description: "计算数学表达式",
      parameters: z.object({ expression: z.string() }),
      execute: async ({ expression }) => compute(expression),
    }),
  },
  maxSteps: 5, // ← 这一行就是我们的 runAgent 循环
});

for await (const part of result.fullStream) {
  // part.type === "tool-call" / "tool-result" / "text-delta" ...
}
```

## 抽象替你做了什么

| 我们手写的事 | AI SDK 的对应能力 |
|---|---|
| `ToolDefinition` + JSON Schema | `tool({ parameters: z.object(...) })`，用 Zod 替你生成 schema 并校验参数 |
| 把工具转成各家 wire 格式 | provider 层自动处理 OpenAI / Anthropic / Google 的协议差异 |
| `tool_calls` 流式分片归并 | SDK 内部按 index 累加并 `JSON.parse` |
| `runAgent` 的「模型 → 工具 → 模型」循环 | `maxSteps: 5` 一个参数 |
| SSE 事件拼装 | `result.toDataStreamResponse()` 直接返回 Response |
| 错误 / 重试 / 取消 | SDK 统一的错误类型与 abort 信号 |

## 抽象隐藏了什么（这才是重点）

1. **谁执行工具**：`execute` 写在 `tools` 对象里，看起来像在前端跑。实际上 `streamText` 在服务端执行；但如果误把整段代码放进客户端组件，工具（和它持有的密钥）就泄露了。我们手写时把注册表放在 `shared/tools.ts`、只让服务端 import，这条边界是**看得见**的。
2. **轮数上限的意义**：`maxSteps: 5` 很方便，但不知道它为什么是 5，就不知道模型反复调工具时会发生什么。手写 `runAgent` 时那个 `for (round <= maxRounds)` 把成本和风险摆在眼前。
3. **回填协议**：`toolCallId` 对齐是 Function Calling 最容易踩坑的地方。SDK 自动处理，出问题时你却不知道该看哪里。我们显式 push `role: "tool", toolCallId`, 调试时一眼能看出「结果没对上」。
4. **供应商差异**：PolyLLM 和 AI SDK 都做了统一层，但抽象层次不同。手写一遍分片归并（`pending Map<index, ...>`）之后，再看 SDK 的 `fullStream` 事件类型，你会知道每个 part 大概从哪来。

## 什么时候该用 SDK

- **做产品**：用。省时间、协议变更有人维护、工具链成熟。
- **学原理**：先手写这一期，再用 SDK 对照。否则 `maxSteps: 5` 只是一个魔法数字。
- **需要深度定制**：看情况。比如我们的 PolyLLM 自定义插件要保留 `reasoning_content`、按会话绑定人设、做提示词注入防御——这些跨在 SDK 抽象边界上，手写反而更直接。

## 一句话总结

> 手写是为了理解，SDK 是为了效率。
> 理解了再上 SDK，你才知道自己在用什么。
