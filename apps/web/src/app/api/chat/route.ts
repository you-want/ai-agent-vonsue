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
  type ChatMessage,
} from "@vonsue/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ChatRequestBody {
  messages?: ChatMessage[];
  enableThinking?: boolean;
  /**
   * 第 2 期：前端只能传预设 id（白名单），**不能传 System Prompt 文本**。
   */
  personaId?: string;
  /**
   * 第 3 期：前端只能传一个开关，**不能传工具定义、不能指定执行哪个工具**。
   * 工具有哪些、怎么执行，完全由服务端 tools.ts 决定。
   */
  enableTools?: boolean;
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

  // 2) 清洗消息：剥掉客户端伪造的 system 消息、限制历史长度与单条长度
  //    第 3 期：同样剥掉客户端伪造的 tool/toolCalls 消息（工具结果只能服务端回填）
  const cleaned = sanitizeMessages(body.messages ?? []);
  if (cleaned.length === 0) {
    return Response.json({ error: "messages 不能为空" }, { status: 400 });
  }

  // 3) 注入检测（用包裹前的原始文本）
  const injectionDetected = detectInjection(cleaned);

  // 4) 服务端组装最终消息：System Prompt 在头部，用户消息包进隔离标签
  const toolsOn = body.enableTools !== false && DEFAULT_TOOLS_ENABLED;
  const toolSection = toolsOn
    ? `\n\n【可用工具】你拥有 calculator / get_weather / search_knowledge 三个工具。` +
      `涉及计算、天气、需要查证的事实时，优先调用工具而不是凭记忆回答；` +
      `工具结果以 tool 消息返回后，再据此作答。`
    : `\n\n【工具状态】本轮工具已关闭，只能基于已有知识回答。`;
  const systemPrompt =
    buildSystemPrompt(preset) +
    toolSection +
    (injectionDetected ? `\n\n${RUNTIME_GUARD}` : "");

  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt },
    ...cleaned.map((message) =>
      message.role === "user"
        ? { role: "user" as const, content: wrapUserInput(message.content) }
        : message
    ),
  ];

  // 工具清单只在这里生成，前端传什么都不影响
  const tools = toolsOn ? listTools() : [];
  const provider = getProvider({
    enableThinking: body.enableThinking,
    personaId: preset.id,
    enableTools: toolsOn,
  });
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: unknown) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };

      try {
        // 第 3 期：由 Agent 循环驱动「模型 → 工具 → 模型」
        for await (const event of runAgent({
          provider,
          messages,
          tools,
          signal: request.signal,
          enableThinking: body.enableThinking,
        })) {
          send(event);
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "模型调用失败，请稍后再试";
        send({ type: "error", message });
      } finally {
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
    },
  });
}
