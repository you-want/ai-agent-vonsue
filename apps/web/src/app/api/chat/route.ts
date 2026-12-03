import {
  getProvider,
  buildSystemPrompt,
  detectInjection,
  getPersonaPreset,
  listPersonaSummaries,
  sanitizeMessages,
  wrapUserInput,
  DEFAULT_PERSONA_ID,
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
   * 系统提示词永远由服务端生成 —— 这是防越狱的第一道防线。
   */
  personaId?: string;
}

export async function POST(request: Request) {
  let body: ChatRequestBody;

  try {
    body = (await request.json()) as ChatRequestBody;
  } catch {
    return Response.json({ error: "请求体不是合法的 JSON" }, { status: 400 });
  }

  // 1) 人设白名单校验：传了不认识的 id 直接拒绝，而不是猜一个默认值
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
  const cleaned = sanitizeMessages(body.messages ?? []);
  if (cleaned.length === 0) {
    return Response.json({ error: "messages 不能为空" }, { status: 400 });
  }

  // 3) 注入检测（用包裹前的原始文本）。命中只做标记 + 运行时加固，
  //    不静默改写用户内容 —— 这样 A/B 对比时能看到不同人设的真实反应。
  const injectionDetected = detectInjection(cleaned);

  // 4) 服务端组装最终消息：System Prompt 在头部，用户消息包进隔离标签
  const systemPrompt =
    buildSystemPrompt(preset) +
    (injectionDetected ? `\n\n${RUNTIME_GUARD}` : "");
  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt },
    ...cleaned.map((message) =>
      message.role === "user"
        ? { role: "user" as const, content: wrapUserInput(message.content) }
        : message
    ),
  ];

  const provider = getProvider({
    enableThinking: body.enableThinking,
    personaId: preset.id,
  });
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: unknown) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };

      try {
        for await (const event of provider.streamChat(messages, {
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
      // 前端用这些头展示「当前人设 / 版本 / 是否命中注入检测」
      "X-Vonsue-Persona": preset.id,
      "X-Vonsue-Persona-Version": preset.version,
      "X-Prompt-Guard": injectionDetected ? "1" : "0",
    },
  });
}
