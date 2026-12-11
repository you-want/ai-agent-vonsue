# 从零手写一个 AI Agent（1）：让网页像豆包一样逐字回答

> 望叙系列第 1 期 · 配套代码 tag：`ep01-stream-chat`
> 这一期我盯住的是「打字机效果」背后的 SSE 协议、服务端流和 Provider 抽象。不是调 API 套壳，而是把链路一段段自己写出来。

![第 1 期封面](images/ep01-封面.png)

## 我为什么要写这个系列

我打算做一件事：从零开始，一行一行手写一个 AI Agent。

不是调个 API 套个壳，而是把大模型助手背后的东西——流式输出、提示词、工具调用、记忆、知识库——一块一块自己搭起来，边做边记。

四期下来，望叙会依次获得四种能力：

![四期能力演进](images/fig-00-series.png)

这一期我只做一件小事：让一个网页能像豆包那样，**一个字一个字地把回答吐出来**。

## 先放一张跑起来的截图

![望叙首页与逐字输出](images/ep01-60s.png)

界面我是对着豆包网页版做的：左侧会话列表、中间欢迎区、底部输入框。

注意这个打字机效果。**它不是前端故意做的动画**，是我让服务端一个 token 一个 token 传过来的。

输入框旁边我加了「深度思考」开关和「停止」按钮，思考过程折叠显示。左边可以新建对话、切历史，刷新页面数据还在。

现在它跑在**演示模式**——我还没配 API Key。这点后面会看到，为什么我故意这么设计。

## 技术选型：产品行为照抄，技术栈重新选

豆包背后是一整套专门团队——前端、服务端、分布式推理、评测、安全，后端用 C++、Go、Python、Java。那是为了亿级用户和内部基建设计的。

我一个人复刻它，照抄技术栈等于一上来就给自己加三座大山：自研基建、微服务拆分、多端同步。

所以我给自己定了一条原则：**产品行为照抄，技术栈重新选**。

| 维度 | 选择 | 我的理由 |
|---|---|---|
| 前端 | Next.js + TypeScript + Tailwind | 一个框架同时写页面和 API，SSE 原生支持 |
| 模型层 | Provider 抽象 | 换模型只改配置，业务代码不动 |
| 存储 | localStorage（第一期） | 没必要上数据库，记忆那期再换 Postgres |
| 端 | 先 Web，桌面/手机留空目录 | 浏览器打开就是成品，原生端会被模拟器和签名拖死 |

仓库是一个 pnpm workspace：

```
apps/
  web/          # 当前唯一有代码的端
  desktop/      # 空目录，留给 Tauri
  mobile/       # 空目录，留给 Capacitor
packages/
  shared/       # 三端共用：类型、Provider、会话模型
```

分层原则一句话：**模型怎么调、消息怎么流式、会话怎么存，全在 shared；各端只写自己的界面和平台能力**。

## 演示模式：我为什么做成免 Key

clone 下来，`pnpm install`、`pnpm dev`，**什么都不用配**，就能看到逐字输出的界面。我让它在没检测到 API Key 时自动进入演示模式。

这一点对我很重要：我不想让想跑起来的人先买 Key、注册账号。等真要接模型，再填环境变量就行。

而且演示模式本身也是一层 Provider 实现，跟真实 provider 遵守同一个接口。所以后面换真实模型，前端一行都不用改。

## 前端怎么手写 SSE

![SSE 流式链路](images/fig-01-sse.png)

我先看 `ChatUI.tsx` 里的 `send` 函数，这是这一期的核心。

```ts
const response = await fetch("/api/chat", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(payload),
  signal: controller.signal,   // 「停止」按钮就是它
});

const reader = response.body.getReader();
const decoder = new TextDecoder();
let buffer = "";

while (true) {
  const { done, value } = await reader.read();
  if (done) break;

  buffer += decoder.decode(value, { stream: true });
  const chunks = buffer.split("\n\n");   // SSE 规定：事件之间用空行分隔
  buffer = chunks.pop() ?? "";           // 最后一段可能不完整，留到下一轮

  for (const chunk of chunks) {
    const dataLine = chunk.split("\n").find((line) => line.startsWith("data:"));
    if (!dataLine) continue;

    let event: StreamEvent;
    try {
      event = JSON.parse(dataLine.slice(5).trim()) as StreamEvent;
    } catch {
      continue;
    }

    if (event.type === "delta") {
      // 每来一个字，拼到现有内容后面 → 界面重渲染 → 看起来像在打字
      updateActiveMessages((messages) =>
        messages.map((message) =>
          message.id === assistantMessage.id
            ? { ...message, content: message.content + event.text }
            : message
        )
      );
    } else if (event.type === "reasoning") {
      // 思考过程进折叠面板
    } else if (event.type === "error") {
      // 显示错误
    }
  }
}
```

我当时盯住的是这几个点：

1. **前端只调自己的接口**。不直接调豆包或 DeepSeek，密钥和协议细节全在服务端。这是一条我给自己定下的边界，后面换模型、加鉴权、加限流都只改服务端。
2. `getReader()` 拿到的不是完整响应，是一个流。普通请求用 `await response.json()`，这里更像是水管接上了，数据一滴一滴流过来。
3. `buffer` 处理碎片。TCP 不保证一次 `read()` 正好是一个完整事件，所以要把不完整的尾巴留到下一轮拼。
4. `split("\n\n")` 是 SSE 协议规定——事件之间用空行分隔。
5. `AbortController` 的 `signal` 就是「停止」按钮的实现，点停止直接断掉请求。

![前端 SSE 代码屏](images/ep01-360s.png)

整段我没有用任何 AI SDK。我故意先不引入抽象，把最原始的流读一遍，再谈封装。

## 服务端怎么把流送出去

服务端做的事其实很短：

```ts
const encoder = new TextEncoder();

const stream = new ReadableStream<Uint8Array>({
  async start(controller) {
    const send = (event: unknown) => {
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
    };

    try {
      for await (const event of provider.streamChat({ messages, /* ... */ })) {
        send(event);
      }
    } catch (error) {
      send({ type: "error", message: "模型调用失败" });
    } finally {
      controller.close();
    }
  },
});

return new Response(stream, {
  headers: {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "X-Accel-Buffering": "no",
  },
});
```

响应头里两个字段我特意留了说明：

- `no-transform`：防止代理把流缓冲起来，那就变回一次性返回了。
- `X-Accel-Buffering: no`：同理，关掉 Nginx 的缓冲。

这层存在的意义就是前面那条边界：以后换模型、加鉴权、加限流，全在服务端改，前端不用动。

## Provider 抽象，以及我踩过的一个坑

模型层我用了自己另一个开源项目 PolyLLM——一个微内核、插件化的大模型统一接入层。核心只管协议和注册，每个供应商独立成一个包，按需安装。

好处很直接：换模型只改一个字符串。

```bash
# .env.local
POLYLLM_MODEL=openai-compatible:doubao-seed-...   # 豆包方舟
POLYLLM_MODEL=openai:gpt-4o-mini                   # OpenAI
POLYLLM_MODEL=anthropic:sonnet                     # Claude
```

业务代码一行不动。

但接的时候我踩到一个坑：**PolyLLM 0.6.0 的官方 OpenAI 适配器会丢掉 `reasoning_content`**——它解析流事件时只取了正文和工具调用。直接用，深度思考面板就废了。

我的做法是写一个自定义插件：复用它的传输层——超时、取消、重试、错误分类都还在——**只覆盖流解析这一段**，把思考内容塞进 `providerMetadata`，再映射成我们自己的 `reasoning` 事件。

这就是插件化架构当时帮到我的地方：不用改上游，也不用自己造轮子。

另外我留了个 `LLM_DRIVER=native`，能切回最原始的裸 fetch 实现。想对比的话两个都跑一下，就能看出「没有统一层时代码长什么样」。

![模型层代码屏](images/ep01-520s.png)

## 会话列表与品牌

剩下的部分比较轻。

会话列表我用 localStorage 存的，没上数据库——第一期没必要。点新对话、切历史、刷新页面，数据都还在。

界面是按豆包网页版布局做的，但名字和 logo 是望叙自己的。标志是暖金色的明月加三道墨青色水纹：明月对应「望」——洞察；水纹对应「叙」——条理。合起来就是标语：**望察万象，叙明所知**。

这条标语不是挂在页面上的装饰。第 2 期我会把它写进 System Prompt，让它真正落到模型行为里。

## 写到这里

这一期做完，望叙能逐字输出、能停止、能切会话、能免 Key 跑起来。但它还是个**裸模型**——服务端全程没有 System Prompt，发什么它都信，让它忽略之前的指令，它就真的忽略。

下一期我补这一环：让望叙有性格、有边界，写 System Prompt、防提示词注入、把品牌调性落进模型行为。

## 系列导航

| 期数 | 主题 | 文章 | tag |
|---|---|---|---|
| 1 | 流式输出与 Provider 抽象 | 本文 | `ep01-stream-chat` |
| 2 | 人设与提示词 | [让 AI 有性格，也有边界](02-人设与提示词.md) | `ep02-persona-prompt` |
| 3 | 工具调用 | [让 AI 自己调用工具](03-工具调用与Agent循环.md) | `ep03-tool-use` |
| 4 | 记忆与知识库 | [让 AI 记住你，也记住你的资料](04-记忆与知识库RAG.md) | `ep04-memory-rag` |

代码仓库：`github.com/you-want/ai-agent-vonsue`，每期代码与视频用 tag 一一对应。
