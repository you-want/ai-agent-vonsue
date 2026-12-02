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
- [ ] 第 2 期：人设与提示词
- [ ] 第 3 期：工具调用（Tool Use）
- [ ] 第 4 期：记忆与知识库（RAG）
- [ ] 第 5 期：多模态
- [ ] 第 6 期：PWA，装到手机上
- [ ] 第 7 期：Tauri / Capacitor 打包上架

## 仓库结构

这是一个 pnpm workspace，按「多端」分层。现在只有 Web 端有代码，桌面与手机端是预留目录——等做到对应期数再填代码，避免空配置拖慢主线。

```
vonsue/
├── apps/
│   ├── web/           # Next.js Web 端（当前唯一有代码的端）
│   ├── desktop/       # 预留：第 7 期 Tauri 桌面端
│   └── mobile/        # 预留：第 6 期 PWA + 第 7 期 Capacitor
├── packages/
│   └── shared/        # 三端共享：类型、Provider 抽象、会话模型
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

## 技术栈

| 层 | 选型 |
|---|---|
| 界面 + BFF | Next.js 16 · TypeScript · Tailwind CSS |
| 流式 | 手写 SSE 解析（第 3 期后引入 AI SDK） |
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
