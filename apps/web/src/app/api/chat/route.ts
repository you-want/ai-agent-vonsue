import {
  getProvider,
  buildSystemPrompt,
  detectInjection,
  getPersonaPreset,
  listPersonaSummaries,
  sanitizeMessages,
  wrapUserInput,
  listTools,
  runAgent,
  DEFAULT_PERSONA_ID,
  DEFAULT_TOOLS_ENABLED,
  RUNTIME_GUARD,
  // 第 4 期：纯算法从共享层来
  searchChunks,
  toCitationViews,
  buildReferenceSystemSection,
  buildMemorySystemSection,
  shouldCompact,
  splitForCompaction,
  summarizeConversation,
  extractProfile,
  DELEGATE_TOOL,
  createDelegatingExecutor,
  type ChatMessage,
  type Span,
  type StreamEvent,
} from "@vonsue/shared";
import { getMemoryStore as loadStore, getEmbedder as loadEmbedder, persistMemory } from "../../../lib/server-memory";
import { validateChatAttachments } from "../../../lib/multimodal";
import { getClients } from "../../../lib/mcp/store";
import { collectMcpTools, createCompositeExecutor } from "../../../lib/mcp/servers";
import { getTraceStore } from "../../../lib/trace-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ChatRequestBody {
  messages?: ChatMessage[];
  enableThinking?: boolean;
  /** 第 2 期：前端只能传预设 id（白名单），不能传 System Prompt 文本 */
  personaId?: string;
  /** 第 3 期：前端只能传一个开关，工具定义与执行全在服务端 */
  enableTools?: boolean;
  /** 第 4 期：会话与用户标识（隔离键）+ 记忆开关 */
  sessionId?: string;
  userId?: string;
  enableMemory?: boolean;
  /** 第 5 期：前端只能传开关；图片本体仍走 messages 里的附件 */
  enableVision?: boolean;
  /** 第 7 期：前端只能传一个开关；子 Agent 角色与护栏全在服务端 */
  enableDelegation?: boolean;
}

export async function POST(request: Request) {
  let body: ChatRequestBody;
  try {
    body = (await request.json()) as ChatRequestBody;
  } catch {
    return Response.json({ error: "请求体不是合法的 JSON" }, { status: 400 });
  }

  // 1) 人设白名单校验
  const personaId = body.personaId ?? DEFAULT_PERSONA_ID;
  const preset = getPersonaPreset(personaId);
  if (!preset) {
    return Response.json(
      {
        error: `未知的人设预设：${personaId}`,
        available: listPersonaSummaries().map((item) => item.id),
      },
      { status: 400 }
    );
  }

  // 2) 清洗消息：剥掉客户端伪造的 system / tool 消息
  const sanitized = sanitizeMessages(body.messages ?? []);
  if (sanitized.length === 0) {
    return Response.json({ error: "messages 不能为空" }, { status: 400 });
  }

  // 第 5 期：图片在服务端做真正的白名单 / 体积 / 文件头校验
  const attachmentCheck = validateChatAttachments(sanitized);
  if (!attachmentCheck.ok) {
    return Response.json({ error: attachmentCheck.error }, { status: 400 });
  }

  const visionOn = body.enableVision !== false;
  let cleaned = attachmentCheck.messages;
  let imageCount = attachmentCheck.imageCount;
  if (!visionOn && imageCount > 0) {
    // 关闭识图时直接剥掉附件，并且不把它们送进任何 provider
    cleaned = cleaned.map((message: ChatMessage) => ({ ...message, attachments: undefined }));
    imageCount = 0;
  }

  // 3) 注入检测
  const injectionDetected = detectInjection(cleaned);

  // 4) 服务端组装 System Prompt
  const toolsOn = body.enableTools !== false && DEFAULT_TOOLS_ENABLED;
  // 第 7 期：默认关闭，保证前六期行为不变；开启时增加 delegate_task 工具
  const delegationOn = toolsOn && body.enableDelegation === true;

  // 第 5 期：把图片状态写进 System Prompt，让模型知道有没有图可看
  const visionSection = !visionOn
    ? `\n\n【图片状态】本轮识图已关闭，用户附带的图片没有传给你；不要假装看过图。`
    : imageCount > 0
      ? `\n\n【图片状态】本轮用户附带 ${imageCount} 张图片，已按模型协议传入。` +
        `只描述图中确实可见的内容；看不清就说看不清，不要脑补文字或细节。`
      : "";

  // ── 第 4 期：记忆与 RAG ────────────────────────────────────────────
  const memoryOn = body.enableMemory !== false;
  const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
  const userId = typeof body.userId === "string" ? body.userId : "";

  // ── 第 6 期：MCP 工具 ──────────────────────────────────────────────
  // 只按 userId 取已挂载 Client，前端无法指定工具或命令。
  const mcpClients = toolsOn ? getClients(userId) : new Map();
  const mcpTools = collectMcpTools(mcpClients);
  const allToolNames = [
    ...(toolsOn ? ["calculator", "get_weather", "search_knowledge"] : []),
    ...mcpTools.map((tool) => tool.name),
    ...(delegationOn ? [DELEGATE_TOOL.name] : []),
  ];
  const toolSection = toolsOn
    ? `\n\n【可用工具】你拥有这些工具：${allToolNames.join(" / ") || "（暂无）"}。` +
      (mcpTools.length
        ? `其中 mcp__ 开头的是外部 Server 提供的工具，和普通工具一样调用即可。`
        : "") +
      (delegationOn
        ? `【多 Agent 编排】复杂任务可以一次发出多个 delegate_task，把子任务派给 researcher / analyst / critic / writer 并行处理。` +
          `子 Agent 看不到本会话历史，goal 要写完整；收到各子 Agent 的 tool 结果后汇总作答。`
        : "") +
      `涉及计算、天气、需要查证、或要读外部文件时优先调用工具；` +
      `工具结果以 tool 消息返回后，再据此作答。`
    : `\n\n【工具状态】本轮工具已关闭，只能基于已有知识回答。`;

  const provider = getProvider({
    enableThinking: body.enableThinking,
    personaId: preset.id,
    enableTools: toolsOn,
    enableDelegation: delegationOn,
  });

  let memorySection = "";
  let referenceSection = "";
  let citations: ReturnType<typeof toCitationViews> = [];
  let summaryUsed = false;
  let profileUsed = false;
  let workingMessages: ChatMessage[] = [...cleaned];

  // 第 8 期：一条请求一条 trace，先起好录制器，后面各阶段都往里挂 span
  const recorder = getTraceStore().start({
    userId: userId || "anonymous",
    sessionId,
  });
  // SSE 流还没建立时（如记忆准备阶段）先缓存已经结束的 span，开流后补发
  const bufferedSpans: Span[] = [];
  let emitSpan: ((span: Span) => void) | undefined;
  recorder.onSpan = (span) => {
    if (emitSpan) emitSpan(span);
    else bufferedSpans.push(span);
  };

  if (memoryOn && (sessionId || userId)) {
    const memorySpan = recorder.span("memory.prepare", "memory", {
      memoryOn,
      hasSession: Boolean(sessionId),
      hasUser: Boolean(userId),
    });
    try {
      const store = await loadStore();
      const summary = sessionId ? store.getSummary(sessionId) : undefined;
      const profile = userId ? store.getProfile(userId) : undefined;

      // 4a) 短期记忆：历史过长就压缩，之后只带摘要 + 最近几轮
      if (shouldCompact(workingMessages)) {
        const { toSummarize, recent } = splitForCompaction(workingMessages);
        if (toSummarize.length > 0) {
          const compactSpan = recorder.span("memory.compact", "memory", {
            messages: toSummarize.length,
          }, memorySpan.id);
          const text = await summarizeConversation(provider, toSummarize);
          compactSpan.end("ok", { summaryChars: text.length });
          const fresh = {
            sessionId: sessionId || "anonymous",
            text,
            coveredCount: toSummarize.length,
            lastMessageId: toSummarize[toSummarize.length - 1]?.content.slice(0, 64),
            updatedAt: Date.now(),
          };
          store.setSummary(fresh);
          workingMessages = [...recent];
          // 本轮立刻用新摘要，不用等下一次请求
          memorySection = buildMemorySystemSection(fresh, profile?.facts);
          summaryUsed = true;
        }
      } else if (summary || profile) {
        memorySection = buildMemorySystemSection(summary, profile?.facts);
        summaryUsed = Boolean(summary && summary.text.trim());
      }
      profileUsed = Boolean(profile && Object.keys(profile.facts).length > 0);
      // 摘要刚生成时要立刻写盘，不能只靠 4c 的异步写（那一步用户没填画像也会触发）
      void persistMemory(store);

      // 4b) RAG：用最新用户问题检索知识库
      const lastUser = [...workingMessages].reverse().find((m) => m.role === "user");
      if (lastUser && store.getChunks().length > 0) {
        const ragSpan = recorder.span("rag.search", "rag", {
          chunks: store.getChunks().length,
        }, memorySpan.id);
        const hits = await searchChunks(lastUser.content, store.getChunks(), loadEmbedder(), {
          topK: 3,
        });
        ragSpan.end("ok", { hits: hits.length });
        citations = toCitationViews(hits);
        referenceSection = buildReferenceSystemSection(hits);
      }

      // 4c) 长期记忆：从最新用户消息抽取结构化事实。
      // 注意成本：真实 provider 下这多一次模型调用（教学版为了展示完整链路没做优化）。
      // 生产环境建议先用规则/小模型粗筛，只在疑似含画像信息时才调用。
      // 写盘是异步的，不阻塞 SSE 首字。
      if (userId && lastUser) {
        const profileSpan = recorder.span("memory.profile", "memory", {}, memorySpan.id);
        const facts = await extractProfile(provider, lastUser.content);
        profileSpan.end("ok", { facts: Object.keys(facts).length });
        if (Object.keys(facts).length > 0) {
          store.updateProfile(userId, facts);
        }
        void persistMemory(store);
      }
      memorySpan.end("ok", {
        summaryUsed,
        profileUsed,
        citations: citations.length,
      });
    } catch (error) {
      // 记忆库失败不能拖垮对话：记在响应头里，回答照常进行
      const message = error instanceof Error ? error.message : String(error);
      memorySpan.end("error", {}, message);
      console.error("[memory] 加载失败", error);
    }
  }

  const systemPrompt =
    buildSystemPrompt(preset) +
    toolSection +
    visionSection +
    memorySection +
    referenceSection +
    (injectionDetected ? `\n\n${RUNTIME_GUARD}` : "");

  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt },
    ...workingMessages.map((message) =>
      message.role === "user"
        ? {
            role: "user" as const,
            content: wrapUserInput(message.content),
            ...(message.attachments?.length
              ? { attachments: message.attachments }
              : {}),
          }
        : message
    ),
  ];

  const baseTools = toolsOn ? [...listTools(), ...mcpTools] : [];
  const tools = delegationOn ? [...baseTools, DELEGATE_TOOL] : baseTools;
  const compositeExecutor = createCompositeExecutor(mcpClients);
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: unknown) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };
      emitSpan = (span) => send({ type: "trace", traceId: recorder.id, span });
      for (const span of bufferedSpans) emitSpan(span);
      bufferedSpans.length = 0;

      // 第 7 期：在基础执行器上挂子 Agent 派发器；默认关闭时完全等价第 6 期
      const executeToolForRequest = delegationOn
        ? createDelegatingExecutor({
            provider,
            baseTools,
            baseExecutor: compositeExecutor,
            signal: request.signal,
            trace: recorder,
            onEvent: (event: StreamEvent) => {
              if (event.type === "subagent_start" || event.type === "subagent_done") {
                send(event);
              }
            },
          })
        : compositeExecutor;

      try {
        // 第 4 期：先把本轮用了哪些记忆、命中了哪些引用告诉前端
        if (memoryOn) {
          send({
            type: "memory",
            summaryUsed,
            profileUsed,
            chunksUsed: citations.length,
          });
          if (citations.length > 0) send({ type: "citation", citations });
        }

        for await (const event of runAgent({
          provider,
          messages,
          tools,
          signal: request.signal,
          enableThinking: body.enableThinking,
          executeTool: executeToolForRequest,
          maxParallelTools: delegationOn ? 4 : 1,
          trace: recorder,
        })) {
          send(event);
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "模型调用失败，请稍后再试";
        send({ type: "error", message });
      } finally {
        const trace = recorder.finish();
        send({ type: "trace_summary", traceId: trace.id, metrics: trace.metrics });
        emitSpan = undefined;
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "X-Vonsue-Persona": preset.id,
      "X-Vonsue-Persona-Version": preset.version,
      "X-Prompt-Guard": injectionDetected ? "1" : "0",
      "X-Vonsue-Tools": toolsOn ? tools.map((t) => t.name).join(",") : "off",
      "X-Vonsue-Memory": memoryOn ? "on" : "off",
      "X-Vonsue-Citations": String(citations.length),
      "X-Vonsue-Vision": visionOn ? "on" : "off",
      "X-Vonsue-Images": String(imageCount),
      "X-Vonsue-Mcp-Tools": String(mcpTools.length),
      "X-Vonsue-Delegation": delegationOn ? "on" : "off",
      "X-Vonsue-Trace-Id": recorder.id,
    },
  });
}
