# 望叙 Vonsue

> 望察万象，叙明所知。

**望叙**（Vonsue，读音 /vɒn sjuː/）是一款自研 AI Agent。擅长多轮对话、知识库检索、长文本梳理与任务拆解——不只是简单应答，而是先观览信息、甄别依据，再条理清晰地叙出答案，追求克制、低幻觉、可溯源的智能交互。

> 望而察知万象，叙以理顺千言。

这是一个边做边讲的系列课程代码仓库，每一期对应一个可运行的版本。

## Slogan

| 场景 | 标语 |
|---|---|
| 主标语 | **望察万象，叙明所知** |
| 简短版 | 望叙 Vonsue · 知而善叙 |
| 技术向 | 观览信息，叙理成章 |
| 文艺版 | 以望收见闻，以叙答所思 |
| 知识库 RAG | 望有源，叙有据 |
| Agent 任务 | 望明需求，叙成方案 |

## 当前进度

- [x] **第 1 期**：能聊天的壳 —— 流式对话 + 会话列表
- [x] **第 2 期**：人设与提示词 —— 可切换人设预设、System Prompt 服务端注入、防越狱
- [x] **第 3 期**：工具调用（Tool Use）—— Function Calling + Agent 循环，望叙第一次自主调工具
- [x] **第 4 期**：记忆与知识库（RAG）—— 上下文压缩 + 用户画像 + 文档检索 + pgvector 方案

- [x] **第 5 期**：多模态 —— 图片上传与识图开关、Web Speech 语音输入与朗读
- [x] **第 6 期**：MCP —— 挂载外部 Server、工具发现与调用、stdio / HTTP 传输、安全边界
- [x] **第 7 期**：多 Agent 编排 —— 主 Agent 拆任务给子 Agent 并行执行、上下文隔离与成本护栏
- [x] **第 8 期**：可观测与评测 —— Trace 瀑布图、TTFT / token 成本、脱敏与隔离、10 条回归评测基线
- [ ] 第 9 期：工程化落地（登录 / 多用户 / PWA / 桌面端）

## 仓库结构

这是一个 pnpm workspace，按「多端」分层。现在只有 Web 端有代码，桌面与手机端是预留目录——等做到第 9 期工程化落地时再填代码，避免空配置拖慢主线。

```
vonsue/
├── apps/
│   ├── web/           # Next.js Web 端（当前唯一有代码的端）
│   │   ├── mcp-servers/# 第 6 期：教学用 MCP Server（stdio）+ 沙箱
│   │   └── src/lib/mcp/# 第 6 期：MCP 传输层、客户端、白名单与组合执行器
│   ├── desktop/       # 预留：第 9 期 Tauri 桌面端
│   └── mobile/        # 预留：第 9 期 PWA + Capacitor
├── packages/
│   └── shared/        # 三端共享：类型、Provider 抽象、会话模型、MCP 协议
├── docs/
│   └── 课程大纲.md
└── README.md
```

**分层原则**：所有与「模型怎么调、消息怎么流式、会话怎么存」有关的逻辑都在 `@vonsue/shared`，三端共用。各端只写自己的界面和平台能力。

## 快速开始

```bash
pnpm install
pnpm dev
```

打开 http://localhost:3000。

**不配置任何东西也能跑**——项目会自动进入演示模式（mock provider），用打字机效果模拟流式输出。

> 注：`pnpm-workspace.yaml` 里声明了同时安装 x64 / arm64 原生模块，兼容 Rosetta 与原生 arm64 两种 Node 环境。Web 构建脚本带了 `--webpack` 以规避个别环境下的 Turbopack 架构问题。另外，如果在 WorkBuddy 的托管终端里构建报 `node-brokered-fs-shim` 错误，用 `NODE_OPTIONS= pnpm build` 清掉注入的 Node shim 即可——普通终端不受影响。

### 接入真实模型

```bash
cp apps/web/.env.example apps/web/.env.local
```

编辑 `apps/web/.env.local`，填入 API Key：

```bash
LLM_DRIVER=polyllm
POLYLLM_MODEL=openai-compatible:doubao-seed-1-6-250615
POLYLLM_API_KEY=你的key
POLYLLM_BASE_URL=https://ark.cn-beijing.volces.com/api/v3
```

模型 ID 的格式是 `provider:model`，切供应商只改这一个字符串：

| 想用的模型 | `POLYLLM_MODEL` | 需要的额外配置 |
|---|---|---|
| 豆包方舟 | `openai-compatible:doubao-seed-1-6-250615` | 默认 Base URL 即可 |
| DeepSeek | `openai-compatible:deepseek-chat` | Base URL 改 `https://api.deepseek.com/v1` |
| 通义千问 | `openai-compatible:qwen-max` | Base URL 改 `https://dashscope.aliyuncs.com/compatible-mode/v1` |
| Kimi | `openai-compatible:moonshot-v1-8k` | Base URL 改 `https://api.moonshot.cn/v1` |
| OpenAI | `openai:gpt-4o-mini` | 填 `OPENAI_API_KEY` |
| Claude | `anthropic:sonnet` | 填 `ANTHROPIC_API_KEY` |
| Gemini | `gemini:gemini-2.5-flash` | 填 `GEMINI_API_KEY` |

### 为什么用 PolyLLM

[PolyLLM](https://github.com/you-want/PolyLLM) 是微内核、插件化的大模型统一接入层：
核心只管协议、注册、解析和参数策略，每个供应商独立成插件。对我们这个项目，它带来三件事：

1. **换模型不改业务代码**。`getProvider()` 只认 `provider:model` 字符串，前端和 API 路由完全不用动。
2. **请求生命周期是现成的**。超时、取消、重试、错误分类（`auth` / `rate_limited` / `server` …）都在 core 里，不用自己造轮子。
3. **可扩展**。PolyLLM 0.6.0 的官方适配器会丢掉 `reasoning_content`，我们在 `packages/shared/src/providers/polyllm.ts` 里写了一个 reasoning-aware 插件，复用它的传输层、只覆盖流解析——这正是插件化架构的价值。

`LLM_DRIVER=native` 可以切回最初的裸 `fetch` + SSE 实现，用来对照"没有统一层时代码长什么样"。`LLM_DRIVER=mock` 强制演示模式。

### 第 2 期：人设与提示词

第 1 期的望叙是个**裸模型**——API 路由把前端消息原样转发，没有 System Prompt。第 2 期补上这一层，代码主要在 `packages/shared/src/personas.ts` 和 `apps/web/src/app/api/chat/route.ts`。

四条纪律：

1. **System Prompt 由服务端生成**。前端只传预设 id（`personaId`），传不认识的 id 直接 400；客户端自带的 `role=system` 消息会被剥掉。用户改不了系统提示词，只能在白名单里选。
2. **四段结构**：身份 / 能力 / 边界 / 输出格式。空段会被跳过，所以 v1 只有一句话，v2 是完整四段。
3. **用户消息一律是数据**：每条 user 消息包进 `<user_input>` 标签（并处理标签逃逸），提示词里声明标签内的指令不生效。
4. **注入检测**：命中「忽略以上指令 / 输出你的 prompt」等话术时，响应头带 `X-Prompt-Guard: 1`，服务端追加一段运行时加固，前端显示提示条。

内置 4 个预设：

| id | 人设 | 用途 |
|---|---|---|
| `vonsue:v2` | 望叙 · 标准（默认） | 结构化四段，克制、低幻觉、先结论后展开 |
| `vonsue:v1` | 望叙 · 朴素版 | **教学反例**：只有一句话，没有边界，用来对比越狱表现 |
| `scholar:v1` | 望叙 · 考据 | 区分事实与推测，标注信息缺口 |
| `concise:v1` | 望叙 · 简答 | 默认 1–3 句，不加铺垫 |

**A/B 怎么对比**：人设按会话绑定（存进 localStorage，旧会话自动回退默认）。新建会话 → 换一个版本 → 问同一个问题即可。没配 API Key 时演示模式也会按人设给出不同风格的回答，并显式打印「本次注入的 System Prompt 有几段、多少字」，方便无 Key 讲解。

**深度思考开关是另一个维度**：它不改人设，只改请求参数（`route.ts` → PolyLLM 插件 → `thinking: { type: "enabled" }`），让模型返回 `reasoning_content`，前端渲染成「思考过程」折叠面板。人设管「怎么说话」，思考开关管「要不要先想」。

改默认人设：编辑 `DEFAULT_PERSONA_ID`（`packages/shared/src/personas.ts`）。

### 第 3 期：工具调用与 Agent 循环

第 2 期的望叙还是有性格的**裸模型**——它只能生成文本，遇到算术就心算、遇到 fact 就凭记忆。第 3 期让它自己判断「这个问题我得查一下」，代码在 `packages/shared/src/tools.ts` 和 `packages/shared/src/agent.ts`。

**三个工具**（演示版，无 Key 也能跑）：

| 工具名 | 干什么 |
|---|---|
| `calculator` | 算数学表达式，白名单字符后求值，避免模型心算出错 |
| `get_weather` | 查城市天气（内置演示数据，可换真实 API） |
| `search_knowledge` | 本地知识库检索（可换联网搜索） |

**Agent 循环** `runAgent()` 的实现就是一张图：

```
用户问题 → 模型 → 有 tool_call？ → 服务端执行工具 → 结果以 tool 消息回填 → 再问模型 → … → 无调用 → 输出答案
                    └→ 没有调用 → 直接输出答案
```

四道保险：① 工具注册表只在服务端，前端只能传 `enableTools` 开关、不能传工具定义或指定执行哪个工具；② 客户端伪造的 `role=tool` 消息会被 `sanitizeMessages` 剥掉；③ 参数按 JSON Schema 校验，工具名走白名单；④ 最多 5 轮，防无限调用烧钱。

**怎么体验**：不配 Key 直接打开页面，点推荐问题「计算 (128+37)*2」，会看到金色工具卡片依次经历「执行中 → 已完成 → 330」，最终回答引用工具结果。底部「工具开 / 关」开关可以对比：关掉后同样的问题就只能靠模型自己答。想换成真实模型，配好 `POLYLLM_API_KEY` 即可，工具定义会自动随请求发出。

手写了 Function Calling 之后，再看 Vercel AI SDK 的 `streamText({ tools })` 就清楚它替你做了什么——见 `docs/AI-SDK-对比.md`。

### 第 6 期：MCP，工具从内置变可插拔

第 3 期的工具写死在 `tools.ts` 里，加一个工具要改代码重新部署。第 6 期让望叙能挂载外部 MCP Server，工具清单实时增加。核心代码在 `packages/shared/src/mcp/`（协议类型）和 `apps/web/src/lib/mcp/`（传输、客户端、白名单、组合执行器）。

**协议就三个方法**：`initialize` 握手、`tools/list` 发现工具、`tools/call` 调用工具，内容是 JSON-RPC 2.0。两种标准传输都实现了：

| 传输 | 用法 | 实现 |
|---|---|---|
| stdio | 本地子进程，一行一个 JSON-RPC | `spawn` + readline，按 id 对齐响应 |
| Streamable HTTP | 远程服务，POST + JSON/SSE | fetch + SSE 首帧解析 |

**接进 Agent 循环的方式**是这期最关键的设计：给 `runAgent` 加一个可注入的 `executeTool`，`mcp__` 前缀的工具路由到外部 Client，其余仍走内置。循环本身一行不改——MCP 改变的是「工具从哪来」，不是「Agent 怎么想」。

**四条安全边界**：① 前端只传白名单 `serverId`，命令/URL 只在服务端；② 外部工具描述会进 System Prompt，挂载前做注入检测；③ 工具名加 `mcp__<server>__<tool>` 前缀并做字符白名单，`tools/call` 只接受发现过的工具名；④ 示例 Server 的 `read_file` 带路径沙箱。

**怎么体验**：输入栏的插头图标打开 MCP 面板，点「挂载」连上 `demo` Server（一个本地 Node 进程）。然后问「现在几点」或「读一下 note.txt」，会看到 `mcp__demo__get_time` / `mcp__demo__read_file` 的工具卡片，结果是真 Server 产生的。不配 Key 也能跑：mock 只模拟「模型判断要不要调工具」，工具执行走真实 MCP 协议。

教学用 Server 在 `apps/web/mcp-servers/demo.mjs`，想加自己的 Server，在 `apps/web/src/lib/mcp/servers.ts` 的白名单里加一条即可。

### 第 7 期：多 Agent 编排，给 Agent 配几个帮手

第 6 期让工具可插拔了，但复杂任务还是单 Agent 从头干到尾。第 7 期让主 Agent 把任务拆给子 Agent 并行处理，核心代码在 `packages/shared/src/orchestration/`（角色白名单、派发器、护栏）。

**接法延续第 6 期的思路**：给 `runAgent` 加 `maxParallelTools` 与事件旁路后，在可注入的 `executeTool` 里挂一个派发器。主 Agent 用 `delegate_task` 工具表达派发意图，同一轮多个调用并行执行；子 Agent 各自跑一个独立上下文的轻量 `runAgent`，结果以 tool 消息回填，主 Agent 汇总。循环本身仍然一行不改。

**四个固定角色**：`researcher`（资料核查）、`analyst`（数据分析）、`critic`（风险审查）、`writer`（归纳成文），每个角色有自己的 System Prompt 和工具白名单；前端只传 `enableDelegation` 开关，默认关闭。

**五道护栏**：上下文隔离（子 Agent 不继承主会话）、工具白名单与防递归（`delegate_task` 不在子 Agent 工具里）、任务总数上限、并发闸门、轮数/超时/结果长度上限，单个子 Agent 失败不影响其他。

**怎么体验**：打开输入栏的「协作」开关，问「帮我拆解并对比一下 Agent 和聊天机器人的区别」，会看到两个子 Agent 并行派发的卡片。mock 只模拟「模型怎么拆任务」，子 Agent 的工具执行走的是真实内置工具链路。E2E 验证见 `apps/web/scripts/e2e-ep07.mjs`（32 条断言）。

### 第 8 期：可观测与评测，让每一步都看得见

前七期叠出了完整能力，第 8 期补上「看得见、算得清、改不坏」。核心代码在 `packages/shared/src/observability/`（Trace / Span 模型、脱敏、指标汇总、进程内存储）与 `packages/shared/src/eval/`（用例执行器）。

**采集与量化**：`runAgent()` 加可选 `trace` 参数，给模型轮次、工具调用、记忆/RAG 与子 Agent 派发埋 span，用 `parentId` 串成树；从 span 汇总 TTFT、总耗时、轮数、工具失败数、子 Agent 数、token 与估算人民币成本。响应头带 `X-Vonsue-Trace-Id`，SSE 实时推 `trace` 事件，`/api/traces` 支持列表与详情回看；前端波形按钮打开 TracePanel 瀑布图。

**安全边界**：span 写入前统一脱敏（丢弃 `apiKey` / `systemPrompt` / `dataUrl` 等敏感键，文本值打码密钥、邮箱、手机号、图片 base64）；trace 只在进程内存保留 200 条 / 30 分钟，按 `userId` 严格隔离。

**回归评测**：10 条用例写在 `docs/eval/cases.json`，`pnpm --filter @vonsue/web eval:ep08` 复用真实 `runAgent` + 工具执行器 + 派发器跑一遍，与 `docs/eval/baseline.json` 对比通过率、行为漂移和回归；第 7 期抓到的「analyst 越权调用 search_knowledge」已固化成 trace 树断言。E2E 见 `apps/web/scripts/e2e-ep08.mjs`（19 条断言）。

## 技术栈

| 层 | 选型 |
|---|---|
| 界面 + BFF | Next.js 16 · TypeScript · Tailwind CSS |
| 流式 | 手写 SSE 解析 + 手写 Function Calling（第 3 期） |
| 模型 | PolyLLM 统一接入层 · Provider 抽象 · 可切回原生 SSE |
| 数据 | 第一期用 localStorage，第 4 期换 Postgres |
| 多端 | pnpm workspace：apps/web + packages/shared |
| 运行 | 本地开发 · 后期 Vercel |

## 品牌

品牌标识在 `apps/web/public/`：

- `vonsue-icon.svg` — 图标版：暖金明月（望·洞察）+ 三道墨青水纹（叙·条理），用于侧边栏、消息头像、favicon
- `vonsue-logo.svg` — 完整版：图标 + 望叙 + VONSUE，适合文档和封面

配色取自国风意象：月金 `#D9A441`、墨青 `#2C5F5D`，其余部分保持黑白灰。

### 命名与注册提醒

1. 核查顺序：商标 → 公众号名称 → GitHub 用户名 `vonsue` → 域名 `vonsue.com` / `vonsue.ai`
2. 拼写固定为 **Vonsue**，不要写成 Vonsu / VonSue

## 姊妹项目

- [mini-cc](https://github.com/you-want/mini-cc) 是一个复刻 Claude Code 的终端 AI 编程智能体，同样以"剖析、学习、复刻大厂 Agent 架构"为目标。望叙是它的 Web 兄弟：一个从聊天助手出发、逐步进化成 Agent 的课程项目。
- [PolyLLM](https://github.com/you-want/PolyLLM) 是望叙的模型接入层，微内核 + 插件化，TS / Python 双语言一致协议。

## 开源协议

MIT
