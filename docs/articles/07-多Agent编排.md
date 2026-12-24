# 从零手写一个 AI Agent（7）：给 Agent 配几个帮手

> 望叙系列第 7 期 · 配套代码 tag：`ep07-multi-agent`
> 这一期我让主 Agent 把复杂任务拆给子 Agent 并行处理。Agent 循环一行没改，只往执行器里加了一个零件。

![第 7 期封面](images/ep07-封面.png)

## 六期走完，工具能插拔了，活还是一个人干

第 6 期做完，望叙已经能挂外部 MCP Server，工具从写死在 `tools.ts` 里的三个函数变成了可插拔的。但有一件事没变：不管问题多复杂，都是**一个 Agent 从头干到尾**。

让它「帮我拆解并对比一下 Agent 和聊天机器人的区别」，它会自己检索一下、自己作答。这没问题，但如果你想让它一边查资料、一边做量化核算、一边挑前提里的漏洞，单 Agent 就只能一轮一轮串行地换工具，而且所有东西都挤在同一段上下文里。

所以第 7 期我想做多 Agent 编排：主 Agent 负责拆任务、汇总结果，子 Agent 各管一摊、并行执行。

先放一张跑起来的样子。

![多 Agent 编排界面](images/ep07-agents.png)

输入栏多了个「协作」开关，默认关着。打开之后，主 Agent 一次派出两个子 Agent：一个做数据分析，一个做资料核查。气泡里能看到每张子任务卡片标了「并行」、写了目标、耗时和用了哪个工具。资料核查那个真的调了 `search_knowledge`，把检索结果带回来了；数据分析那个在我的白名单里没有检索工具，就如实说「没有命中允许的工具」——没编。

## 循环没改，只往执行器里加一个零件

这期最容易走偏的地方，是一上来就另起炉灶写一套「Orchestrator 框架」，把第 3 期的 Agent 循环推翻重来。我没有这么做。

回头看这几次演进：

![执行器的三次进化](images/fig-07-overview.png)

第 3 期写了 `runAgent()`：模型出意图、服务端执行工具、结果回填、继续推理。第 6 期给它开了个可注入 `executeTool` 的口，把 MCP 工具塞进组合执行器，循环本身一行没动。第 7 期顺着同一条路再走一步：**在 `executeTool` 里挂一个「派发器」**。

主 Agent 还是跑原来那个 `runAgent()`。它发出 `delegate_task` 工具调用，派发器接住，转手启动一个轻量的子 `runAgent()`，子 Agent 的结果作为 tool 消息回填给主 Agent，主 Agent 再汇总。整个编排对原循环是透明的。

```ts
// packages/shared/src/orchestration/delegator.ts
export function createDelegatingExecutor(
  options: DelegationOptions
): AgentToolExecutor {
  return async (call: ToolCall): Promise<ToolResult> => {
    if (call.name !== DELEGATE_TOOL_NAME) {
      return options.baseExecutor(call); // 普通工具照旧走内置 + MCP
    }
    // 校验角色、goal、预算 → 派发子 Agent → 把结果作为 tool 消息返回
  };
}
```

前端只传一个 `enableDelegation` 布尔值，和前几期传 `enableTools`、`enableVision` 一个纪律。角色提示词、工具白名单、护栏参数全在服务端。默认关闭，不开的话前六期的行为一个字不变。

## 主 Agent 怎么表达「派活」

我给主 Agent 加了一个普通工具 `delegate_task`：

```ts
// packages/shared/src/orchestration/delegator.ts
export const DELEGATE_TOOL: ToolDefinition = {
  name: "delegate_task",
  description: "把一个子任务派发给指定角色的子 Agent 处理……",
  parameters: {
    type: "object",
    properties: {
      role: {
        type: "string",
        enum: ["researcher", "analyst", "critic", "writer"],
      },
      goal: { type: "string", description: "子任务目标，不超过 500 字" },
    },
    required: ["role", "goal"],
  },
};
```

用工具来表达派发意图，而不是让模型另起一套 JSON 计划格式，好处是它完全复用第 3 期已经跑通的 Function Calling 链路：模型输出结构化调用、服务端执行、结果回填、模型继续推理。同一轮可以输出多个 `delegate_task`，天然就是并行派发。

四个角色写死在 `roles.ts` 的白名单里，每个角色有自己的 `systemPrompt` 和 `allowedTools`：

| 角色 | 职责 | 允许的工具 |
|---|---|---|
| `researcher` | 资料核查 | `search_knowledge` |
| `analyst` | 数据分析 | `calculator`、`get_weather` |
| `critic` | 风险审查 | `search_knowledge` |
| `writer` | 归纳成文 | `search_knowledge` |

没有「让模型自己发明角色」这个选项。不是做不到，是我不想让外部输入直接拼进 System Prompt——第 2 期那条防线不能到第 7 期自己拆了。

## 同一轮多个调用，得真并行

第 3 期的 `runAgent` 执行工具是串行的：

```ts
for (const call of calls) {
  const result = await execTool(call);
  yield { type: "tool_result", result };
  working.push({ role: "tool", ... });
}
```

要让「并行工具调用」不是嘴上说说，我把这一步改成按 `maxParallelTools` 分批并行，但**仍按原顺序 yield 结果**：

```ts
// packages/shared/src/agent.ts
const results = new Array<ToolResult>(calls.length);
for (let i = 0; i < calls.length; i += batchSize) {
  const batch = calls.slice(i, i + batchSize);
  const batchResults = await Promise.all(batch.map((call) => execTool(call)));
  batchResults.forEach((result, offset) => { results[i + offset] = result; });
}
for (const result of results) {
  yield emit({ type: "tool_result", result });
  working.push({ role: "tool", content: result.content, toolCallId: result.callId, name: result.name });
}
```

并发执行、顺序回填，前端的 `tool_result` 卡片依然严格对应 `callId`。第 3～6 期不传 `maxParallelTools` 吗？传了，默认是 4；但 chat 路由里只有开启编排时才用 4，否则传 1，保证老行为完全一致。

## 五道护栏，少一道都不敢放出去

子 Agent 一旦能并行跑，最怕的是成本失控和无限套娃。我加了五道护栏：

**一是上下文隔离。** 子 Agent 的 `messages` 是全新的两数组——一条角色 System Prompt、一条任务目标，不带主会话历史。这样既防止主会话里的小道消息污染子任务，也避免把几十轮历史重复送给好几个子 Agent 烧 token。代价是 `goal` 必须写完整，所以 `delegate_task` 的描述里特意提醒了这一点。

**二是工具白名单与防递归。** 子 Agent 的工具清单按角色 `allowedTools` 过滤一遍，`delegate_task` 永远不在里面；它拿到的 `baseExecutor` 也是不含派发器的基础执行器。两道叠加，子 Agent 不可能再派子 Agent。

**三是任务总数。** `maxTasks = 4`，超过之后直接返回明确的错误文本给主 Agent，让它基于已有结果汇总，而不是静默丢掉。

**四是并发闸门。** 一个 20 行的信号量，`maxConcurrent = 2`。主 Agent 一轮发 3 个任务，第 3 个会排队等前面某个结束再起，避免同时拉起一堆进程和模型请求。

**五是轮数、超时和长度。** 每个子 Agent 最多 3 轮模型调用、15 秒超时、回填结果截断到 1200 字。超时信号用 `AbortSignal.any` 和外层请求取消信号合并，用户点「停止」时子 Agent 也会一起停。单个子 Agent 失败不会拖垮另外几个，它以 `ok: false` 的结果单独回填，主 Agent 自己决定要不要重试或换路。

完整链路画在这一张图里：

![一次编排的十步链路](images/fig-07-flow.png)

## 验证时抓到一个真 bug

写白名单的时候我以为稳了，跑 E2E 却看到一条不对劲的输出：

```
SUB_DONE analyst ok=true tools=["search_knowledge"]
```

`analyst` 的白名单是 `calculator` 和 `get_weather`，根本没有 `search_knowledge`。它凭什么调到的？

查下去发现是 mock provider 的 `detectTool` 在兜底匹配里写死了三个内置工具名，只看问题关键词，没检查这个工具在不在当前 `tools` 清单里。子 Agent 传进来的明明是过滤后的白名单，但 `detectTool` 绕过它直接返回了 `search_knowledge`。

```ts
// 修之前：命中关键词就返回，不管工具在不在白名单
if (/搜|查一下|资料|什么是|agent/i.test(question)) {
  return { name: "search_knowledge", args: { query: question } };
}

// 修之后：先确认在当前白名单里
const has = (name: string) => tools.some((tool) => tool.name === name);
if (has("search_knowledge") && /搜|查一下|资料|什么是|agent/i.test(question)) {
  return { name: "search_knowledge", args: { query: question } };
}
```

修完再跑，`analyst` 的 `toolsUsed` 变成空数组，它如实说「没有命中允许的工具」；`researcher` 照旧调 `search_knowledge` 拿回检索结果。

这个 bug 值得单独记一笔，因为它是**白名单最容易写漏的地方**：你在派发侧过滤了工具清单，却在意图识别侧留了个硬编码兜底，两道防线只要有一道没对齐，权限就漏了。而且它只在 mock 模式暴露——真实 provider 只看工具清单，不会凭空捏一个不在清单里的名字。这也算是演示模式顺便帮了个忙。

## 我跑了哪些验证

`apps/web/scripts/e2e-ep07.mjs` 一共 32 条断言，全过：

- 角色白名单、提示词隔离标记、`delegate_task` 的 enum 一致性
- 非法角色、空 goal、超长 goal 被拒，且不会发出派发事件
- 子 Agent 只见 system + user 两条消息，工具清单严格等于角色白名单，不含 `delegate_task`
- 任务总数上限、并发上限（实测峰值 1）、超时失败隔离、结果长度截断
- chat 路由集成：默认关闭时响应头 `X-Vonsue-Delegation: off`、没有子任务事件；开启后并行派发 2 个子任务、白名单隔离生效、主 Agent 汇总作答
- 工具关闭时即使请求编排，编排也自动失效

`typecheck`、`lint`、`build` 全过。

## 我没做的几件事

这套编排故意做得很窄，有几条边界我想说清楚：

- **演示模式不代表模型的真实规划能力。** mock 是靠关键词模拟「拆成两个子任务」，配好 `POLYLLM_API_KEY` 后才由真实模型决定怎么拆、派给谁。
- **角色不动态生成。** 只有四个固定角色，没有「让模型临时写一个角色提示词」的能力，安全边界更清楚。
- **深度锁死为 1。** 子 Agent 不能再派子 Agent。真要放开，得配一套独立的预算树和递归上限，那不是这期要讲的事。
- **没有任务依赖图。** 这期所有子任务都是一轮并行派发、统一回填；串行的「先查再算」靠多轮 `runAgent` 循环本身就能做，不需要另造 DAG 调度器。

## 写到这里

第 7 期结束，望叙能从单 Agent 变成一个小团队：主 Agent 拆和汇总，子 Agent 各用独立上下文和受限工具干活，五道护栏兜住成本和权限。最有意思的是，这期改的其实不是 Agent 循环，而是第 6 期留出来的那个执行器接口——两期连起来看，才能看出「留一个口子」比「写一套框架」值钱在哪。

下一期我想做可观测与评测：把 trace、token 成本、延迟、回放数据集和 prompt 回归测试补上。前面七期都是让望叙「能跑」，这一期开始解决「怎么知道它跑得对、跑得值」。

## 系列导航

| 期数 | 主题 | 文章 | tag |
|---|---|---|---|
| 1 | 流式输出与 Provider 抽象 | [让网页像豆包一样逐字回答](01-流式输出与Provider抽象.md) | `ep01-stream-chat` |
| 2 | 人设与提示词 | [让 AI 有性格，也有边界](02-人设与提示词.md) | `ep02-persona-prompt` |
| 3 | 工具调用 | [让 AI 自己调用工具](03-工具调用与Agent循环.md) | `ep03-tool-use` |
| 4 | 记忆与知识库 | [让 AI 记住你，也记住你的资料](04-记忆与知识库RAG.md) | `ep04-memory-rag` |
| 5 | 多模态 | [让 AI 看图，也让它听话](05-多模态.md) | `ep05-multimodal` |
| 6 | MCP | [给 Agent 插上 MCP 接口](06-MCP.md) | `ep06-mcp` |
| 7 | 多 Agent 编排 | 本文 | `ep07-multi-agent` |

代码仓库：`github.com/you-want/ai-agent-vonsue`，每期代码与视频用 tag 一一对应。
