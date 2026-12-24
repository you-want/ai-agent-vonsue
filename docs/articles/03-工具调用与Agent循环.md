# 从零手写一个 AI Agent（3）：让 AI 自己调用工具

> 望叙系列第 3 期 · 配套代码 tag：`ep03-tool-use`
> 这一期我把 Function Calling 协议、流式 `tool_calls` 分片归并、Agent 循环六步拆开写。这是前五期里技术密度最高的一篇。

![第 3 期封面](images/ep03-封面.png)

## 有性格，但仍然只能心算

上一期结束的时候，望叙已经有人设、有边界了。同一个问题，换个人设，回答风格完全不同；遇到越狱话术，它也会拒绝。

但它还有一个硬伤：**它只能生成文本**。

我问它「128 加 37 乘以 2 等于多少」，它只能靠预测下一个 token 去心算。算对了算运气好，算错了还会一本正经地给出错答案。问它「北京今天天气怎么样」，它只能凭训练数据里的旧印象——它并不知道今天的天气。

问题出在哪？第 2 期的服务端组装好 System Prompt、把用户消息包进隔离标签，然后直接调模型，模型吐什么就显示什么。**整条链路里，没有任何一步能让模型去外部拿数据。**

这一期我补的就是这一环。三个目标：Function Calling 协议——工具怎么描述给模型、调用意图长什么样、结果怎么回填；流式工具调用的分片怎么拼回完整的一次调用；最后把这两件事装进一个循环，让望叙自己判断「这个问题我得查一下」。

**这一期结束，它才真正配叫 Agent。**

## 跑起来的样子

![工具卡片与开关对比](images/ep03-110s.png)

输入框下面多了一个开关：「工具」，默认开着。

我问一句「计算 128 加 37 括号乘以 2」。注意看——先出现一条金色工具卡片，「调用工具 · 计算器」，状态「执行中」，参数是 expression 等于这个表达式。卡片变成「已完成」，结果 330 出来。然后模型才给最终回答，而且明确说结果来自工具。

**重点是：我没告诉它「去算」，它自己判断这需要工具。**

再试「北京天气怎么样」，这次是「天气查询」卡片，参数是 city 等于北京，返回演示数据。

现在把开关关掉，问同一个计算题。没有工具卡片了，回答直接说「当前工具已关闭，只能凭已有知识回答」。同一个问题、同一套代码，开关不同，行为完全不同。

补一句实话：现在的天气是内置数据，检索是本地知识库，但**协议是真的**。配好 API Key，这串动作由真实模型自主完成，代码一行不用改。

## Function Calling 在我这里是一个协议

先建立一个心智模型：**Function Calling 不是模型在跑业务代码。**

模型只做一件事：输出一个结构化意图——「我要调哪个工具、参数是什么」。真正执行工具的是我们自己的服务端。这个分工我先分清楚，不然后面的安全边界会全乱。

![Function Calling 协议](images/fig-03-toolcall.png)

看开头三个类型：

```ts
export interface ToolDefinition {
  name: string;
  description: string;
  parameters: JsonSchema;
}

/** 模型发出的调用意图。id 用来把结果和这次调用对齐 */
export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  rawArguments?: string;   // 解析失败时保留原文便于调试
}

export interface ToolResult {
  callId: string;
  name: string;
  content: string;
  ok: boolean;
}
```

`JsonSchema` 是极简版的 JSON Schema：type 固定 object，里面是 properties 和可选的 required。没引入 ajv 这类依赖，够描述函数调用就行。

这里有个容易忽略的重点：**description 是写给模型读的，不是写给人看的**。模型靠它判断「这个问题该不该用这个工具」。所以描述里要写清楚「什么时候用」——计算器的描述专门写了「用于算术问题，避免模型心算出错」。描述含糊，模型就不知道何时该调。

`ToolCall` 的 `id` 非常关键：结果回填时靠它把结果和这次调用对齐。`ToolResult` 的 `callId` 就是同一个值。

![tools.ts 代码屏](images/ep03-240s.png)

### 工具注册表与边界

往下看注册表，三个内置工具：

- `calculator` 只放行数字和加减乘除括号，正则一过再求值。为什么这么严格？模型可能生成任意表达式，直接 `eval` 等于开了一个远程代码执行入口，**白名单字符是底线**。
- `get_weather` 是城市到天气的固定映射，我故意做成静态数据，保证录像每次跑都一样。
- `search_knowledge` 是本地知识库，真实项目里换成联网检索，接口不用动。

注意 `listTools` 这个函数：

```ts
export function listTools(): ToolDefinition[] {
  return Object.values(REGISTRY).map(({ name, description, parameters }) => ({
    name,
    description,
    parameters,
  }));
}
```

它把注册表映射成工具清单发给模型，但**只取 name、description、parameters，把 execute 函数剥掉了**。

一方面函数体没法序列化；更重要的是边界——**模型只拿到说明书，拿不到实现**，执行权牢牢留在服务端。

### 宽容解析，严格校验

最后两个防御函数。`validateArguments` 照着 schema 检查必填参数和基础类型，模型漏参数、把数字传成字符串，这里统一挡掉。

`parseToolArguments` 处理模型的「手抖」：参数字符串有时候包一层 Markdown 代码块，有时候是空串。先去掉代码围栏再 `JSON.parse`；失败就返回空对象，原文留在 `rawArguments`。

**宽容解析、严格校验——这是我在跟模型打交道时给自己定的习惯。**

## 流式分片归并，这一段我卡得最久

普通文本流式输出是一段一段的文字，拼起来就行。但工具调用不一样——模型输出的 tool_calls 是**分片**来的。

![流式分片归并](images/fig-03-chunks.png)

真实分片大概长这样：第一片只有 index 和 id，第二片给 `function.name` 的开头，第三片给 name 的剩余，第四片开始给 arguments 的片段，后面好几片都在拼 arguments。

为什么这么碎？因为模型逐 token 生成，arguments 这种 JSON 字符串会被切成很多块。**不能在收到第一片时就去 `JSON.parse`**，那时参数还是半截。

所以我的做法是：**按 index 归并，收齐了再解析。**

### 请求方向：回填要还原原文

`toWireMessages` 把内部 `ChatMessage` 转成 OpenAI wire 格式，两处特殊处理：

1. `role: tool` 的消息要带 `tool_call_id`，字段名从驼峰转下划线，这是协议要求；
2. assistant 消息如果带工具意图，要转成 `tool_calls` 数组，里面 `function.arguments` 用的是 **rawArguments 原始字符串**。

为什么要用原始字符串？回填时要还原模型当初的原文，而不是解析后再 stringify 的版本，否则有些模型会认为调用对不上。

### 响应方向：pending Map

`parseSSE` 里有一个 `pending`，类型是 Map，key 是 index，value 是这次调用累加的槽位；还有一个 `callOrder` 数组记录调用顺序。

```ts
// 收到一片 tool_call
const index = piece.index ?? 0;
let slot = pending.get(index);
if (!slot) {
  slot = { id: "", name: "", arguments: "" };
  pending.set(index, slot);
  callOrder.push(index);
}
// 注意是 +=，不是赋值 —— 工具名也可能被切成两片发过来
slot.id += piece.id ?? "";
slot.name += piece.function?.name ?? "";
slot.arguments += piece.function?.arguments ?? "";
```

什么时候算收齐？两个时机：收到 `finish_reason` 等于 `tool_calls`，或者流结束。

这时调用 `flushCalls`：按 `callOrder` 遍历槽位，把 arguments 交给 `parseToolArguments` 解析，组装成完整 ToolCall，yield 出去，再从 pending 里删掉。id 是空的就兜底生成一个。

![分片归并代码屏](images/ep03-480s.png)

项目默认走 PolyLLM 统一层。它的 provider 里其实是**同一套逻辑**：pending Map 按 index 累加，finishReason 是 tool_calls 时 flush。PolyLLM 的 `UnifiedTool` 和 `StreamToolCall` 做了统一，但**分片归一的活儿仍在应用层**。看懂 native 这一版，再看任何 SDK 的 tool-call 事件，我就知道它从哪来、做了什么。

我的结论是：**流式 Function Calling 的难点不在「调」，在「拼」。** 分片按 index 累加、收齐再解析、回填还原原文——这三件事做对，协议就通了一大半。

## 我写的 Agent 循环

Function Calling 只是让模型「说出」要调什么工具。真正让望叙配叫 Agent 的，是我写的 `agent.ts` 里的循环。

![Agent 循环](images/fig-03-agent.png)

先说清楚一件事：**循环不是模型自己跑的，是应用层代码在驱动。模型每轮都是无状态的，是我在维持「对话—工具—对话」的节奏。**

`runAgent` 是一个 async generator，每产生一个事件就 yield 出去。API 路由只要转发事件，不用知道循环细节。

```ts
export async function* runAgent(
  options: RunAgentOptions
): AsyncGenerator<StreamEvent> {
  const { provider, messages, tools = [], maxRounds = MAX_AGENT_ROUNDS, signal } = options;
  // working 是本轮的会话副本：不修改调用方传进来的数组
  const working: ChatMessage[] = [...messages];

  for (let round = 1; round <= maxRounds; round++) {
    /* 六步走 */
  }
}
```

### 六步，我是一步步走下来的

**第一步，模型这一轮说了什么。** 调用 `provider.streamChat`，传 working 和工具清单。`delta` 文本累加并 yield；`reasoning` 直接 yield；`tool_call` 除了 yield 还要 push 进 calls 数组；中间的 `done` 不交给前端——**只有最后一轮的 done 才是真正的结束**。

这个细节很关键：每轮模型调用都会产生 done，但用户只想看到最终答案的结束信号。中间轮次的 done 被吞掉，靠 calls 数组判断要不要继续。

**第二步，没有工具调用，任务完成。** yield 一个 done，返回。

**第三步，轮数上限。** 如果已在最后一轮还在调工具，yield 一条 error 说明「为防止无限循环已停止」，再 yield done 返回。为什么要有上限？模型可能反复调同一个工具、或者调完还不满足一直调下去。**每轮都是真金白银的 API 调用**，5 轮是我给成本设的护栏。

**第四步，把模型本轮输出记进会话。** push 一条 `role: assistant` 的消息，content 是文本，有工具调用就带上 `toolCalls` 字段。

为什么要把工具意图也记进去？因为兼容协议要求：后面每条 tool 消息都必须能对应到前面 assistant 消息里的某次调用。少了这一步，下一次请求会被模型厂商拒绝。

**第五步，逐个执行工具，结果以 tool 消息回填。** 这里有一个 120 毫秒延时，纯粹为了让前端能看见「执行中」的状态——不然工具太快，卡片一闪而过。然后 `executeTool` 执行，yield `tool_result` 更新卡片，最后 push 一条 `role: tool` 消息，带上 `toolCallId`。

**第六步，回到第一步。** 让模型看着刚才的结果继续推理。它可能给最终答案，也可能决定再调一个工具——循环再来一轮。

![Agent 循环代码屏](images/ep03-660s.png)

最后补一个细节：**每一轮都带工具清单，不只是第一轮**。因为回填之后模型可能还需要调第二个工具；如果只在第一轮给工具，第二轮它就没工具可用了。

实战看一遍：我问「什么是 AI Agent」，模型判断需要检索，输出 `search_knowledge` 调用；服务端执行本地知识库拿到定义；回填给模型；模型基于定义组织最终回答。整个过程中前端只发了一次请求，一条 SSE 管道把「思考—调用—执行—回填—回答」全部推给浏览器。

界面上看到的是一次对话，背后跑的是一个循环。

## 边界和卡片

看请求体。前端只能传一个 `enableTools` 布尔开关。**不能传工具定义，不能指定执行哪个工具，不能传工具结果。**

`sanitizeMessages` 只保留 user 和 assistant 两种角色。第 2 期靠它剥掉伪造的 system 消息，这一期它顺手又剥掉了所有伪造的 tool 消息——**客户端说「工具返回了 42」，服务端根本不信**。工具清单只在服务端生成，前端传什么都不影响。

`toolSection` 按开关拼进系统提示词：开着就告诉模型「你拥有三个工具，涉及计算、天气、查证时优先调用」；关着就明确说「本轮工具已关闭，只能基于已有知识回答」。

**开关不只是控制工具清单，还写进了提示词**，这样模型知道自己有没有工具，不会出现「想调工具但清单里没有」的错乱。

前端 `ToolCallCard` 把工具调用画成卡片：标题栏显示工具名和状态——执行中、已完成、失败；下面显示参数，结果是等 `tool_result` 事件填进来的。

`ChatUI` 处理两个事件：`tool_call` 来的时候追加一张 status 是 calling 的卡片；`tool_result` 来的时候用 callId 找到对应卡片更新结果和状态。

**callId 在这里又用了一次**——服务端靠它对齐模型调用，前端靠它对齐卡片。这就是为什么我从协议层就要把这个 id 设计好。

## 手写完再看 AI SDK

手写完这一套，再看 Vercel AI SDK，感觉完全不一样。

```ts
// AI SDK 的写法
const result = streamText({
  model,
  messages,
  tools: {
    calculator: tool({
      description: "用于算术问题",
      parameters: z.object({ expression: z.string() }),
      execute: async ({ expression }) => calculate(expression),
    }),
  },
  maxSteps: 5,
});
```

定义工具用 `tool()`，参数用 Zod schema；调用是 `streamText({ tools, maxSteps: 5 })`；循环、分片归并、SSE 拼装全在 SDK 里。

**注意 `maxSteps: 5` 这一行——它就是我的 runAgent 循环。** 手写时我知道这个 5 是哪来的：轮数上限、成本护栏。看 SDK 时它只是一个魔法数字。

| 抽象替你做了 | 抽象隐藏了 |
|---|---|
| schema 校验 | 谁执行工具：写在前端配置里的 execute，误放进客户端组件就会泄露密钥 |
| 各家 wire 格式转换 | 回填协议：toolCallId 对不齐时，不好定位问题 |
| 分片归并 | 轮数上限的取舍、成本护栏 |
| 循环 / SSE 响应 / 错误与取消 | 失败时工具状态如何呈现给用户 |

手写时我把注册表放在 `shared/tools.ts`、只让服务端 import，这条边界是看得见的；显式 push `role: tool`，调试时一眼就能看出结果对没对上。

所以我的结论不是「手写更好」，也不是「SDK 不好」。**手写是为了理解，SDK 是为了效率。理解了再上 SDK，我才知道自己在用什么。** 做产品我会直接用 SDK；学原理，先手写这一期。

## 我跑了哪些验证

代码照例跑过 typecheck、lint、build，全绿；端到端测试 17 项全过，覆盖三条工具链、工具开关关闭、伪造 tool 消息被剥离、以及 SSE 事件顺序。

这一期望叙第一次自己调用了工具。但把页面关掉，它明天再来，对前一天的事一无所知——上次说过喜欢 TypeScript，它不记得；发过一份产品文档，它也读不了。

下一期我补最后一环：短期记忆怎么压缩、长期记忆怎么存、Postgres 加 pgvector 怎么做 RAG。那一期，望叙才有「望有源，叙有据」的底气。

## 系列导航

| 期数 | 主题 | 文章 | tag |
|---|---|---|---|
| 1 | 流式输出与 Provider 抽象 | [让网页像豆包一样逐字回答](01-流式输出与Provider抽象.md) | `ep01-stream-chat` |
| 2 | 人设与提示词 | [让 AI 有性格，也有边界](02-人设与提示词.md) | `ep02-persona-prompt` |
| 3 | 工具调用 | 本文 | `ep03-tool-use` |
| 4 | 记忆与知识库 | [让 AI 记住你，也记住你的资料](04-记忆与知识库RAG.md) | `ep04-memory-rag` |
| 5 | 多模态 | [让 AI 看图，也让它听话](05-多模态.md) | `ep05-multimodal` |

代码仓库：`github.com/you-want/ai-agent-vonsue`，每期代码与视频用 tag 一一对应。
