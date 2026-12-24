/**
 * 第 3 期 · Agent 循环
 *
 * Function Calling 只让模型"说出"要调什么工具，真正让望叙配叫 Agent 的是这个循环：
 *
 *   ┌──────── 用户问题 ────────┐
 *   │                          ▼
 *   │   ┌──────────────── 模型 ────────────────┐
 *   │   │  输出文本 or 输出 tool_call          │
 *   │   └───────┬──────────────────┬───────────┘
 *   │           │ 有调用            │ 无调用 → 结束
 *   │           ▼                  │
 *   │   ┌──────────────┐           │
 *   │   │ 服务端执行工具 │           │
 *   │   └──────┬───────┘           │
 *   │          │ 结果作为 tool 消息  │
 *   └──────────┴───────────────────┘
 *
 * 关键纪律：
 *  - 工具**只在服务端执行**，模型返回的是意图不是代码
 *  - 每轮都把 tool 消息回填进 messages，模型才知道结果对应哪次调用
 *  - 必须有轮数上限，否则模型反复调工具会无限循环烧钱
 */
import type {
  ChatMessage,
  ChatProvider,
  StreamEvent,
  StreamOptions,
  Usage,
} from "./providers/types";
import type { TraceRecorder } from "./observability";
import {
  executeTool,
  MAX_AGENT_ROUNDS,
  type ToolCall,
  type ToolDefinition,
  type ToolResult,
} from "./tools";

/**
 * 第 6 期：工具执行器签名。
 * 默认用内置的 executeTool；MCP 接入时传入一个组合执行器，
 * 把 mcp__ 前缀的工具路由到外部 Server，其余仍走内置。
 */
export type AgentToolExecutor = (
  call: ToolCall
) => Promise<ToolResult> | ToolResult;

export interface RunAgentOptions extends StreamOptions {
  provider: ChatProvider;
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  /** 最多几轮模型调用，默认 5 */
  maxRounds?: number;
  /** 第 6 期：覆盖工具执行方式。不传则完全等同第 3 期的内置执行 */
  executeTool?: AgentToolExecutor;
  /** 第 7 期：同一轮里最多并行执行几个工具，默认 4；设 1 即串行 */
  maxParallelTools?: number;
  /** 第 7 期：事件旁路回调，用于把子 Agent 的进度冒泡给外层流 */
  onEvent?: (event: StreamEvent) => void;
  /** 第 8 期：可选 trace 录制器，不传则完全零开销 */
  trace?: TraceRecorder;
  /** 第 8 期：把本轮 Agent 的 span 挂到父 span 下（子 Agent 用它形成嵌套） */
  parentSpanId?: string;
}

/**
 * 跑一次 Agent 循环，把全过程以 StreamEvent 流式吐出。
 * 调用方（API route）只需要转发事件，不需要知道循环细节。
 */
export async function* runAgent(
  options: RunAgentOptions
): AsyncGenerator<StreamEvent> {
  const {
    provider,
    messages,
    tools = [],
    maxRounds = MAX_AGENT_ROUNDS,
    signal,
    enableThinking,
    executeTool: execTool = executeTool,
    maxParallelTools = 4,
    onEvent,
    trace,
    parentSpanId,
  } = options;

  /** 每个事件先给旁路回调，再交给调用方；顺序完全一致 */
  const emit = (event: StreamEvent): StreamEvent => {
    onEvent?.(event);
    return event;
  };

  const agentSpan = trace?.span("agent.loop", "agent", {
    maxRounds,
    toolCount: tools.length,
    parallel: maxParallelTools,
  }, parentSpanId);
  if (trace) trace.setModel(provider.name);

  // working 是本轮的会话副本：不修改调用方传进来的数组
  const working: ChatMessage[] = [...messages];

  for (let round = 1; round <= maxRounds; round++) {
    if (signal?.aborted) {
      agentSpan?.end("error", { aborted: true });
      return;
    }

    let text = "";
    let firstDelta = true;
    let usage: Usage | undefined;
    const calls: ToolCall[] = [];
    const modelSpan = trace?.span(
      "model.round",
      "model",
      { round, provider: provider.name, messages: working.length },
      agentSpan?.id
    );

    // ---- 1) 模型这一轮说了什么 ----
    for await (const event of provider.streamChat(working, {
      signal,
      enableThinking,
      tools, // 回填后仍带工具，允许连续调用
    })) {
      switch (event.type) {
        case "delta":
          if (firstDelta && trace) {
            firstDelta = false;
            trace.markTTFT(Math.max(0, Date.now() - trace.trace.startedAt));
          }
          text += event.text;
          yield emit(event);
          break;
        case "reasoning":
        case "tool_call":
          if (event.type === "tool_call") calls.push(event.call);
          yield emit(event);
          break;
        case "error":
          modelSpan?.end("error", { round }, event.message);
          agentSpan?.end("error", { round }, event.message);
          yield emit(event);
          return;
        case "done":
          // 最后一轮才把 done 交给前端；中间轮次只是"模型这一轮说完了"
          if (event.usage) usage = event.usage;
          break;
      }
    }

    modelSpan?.end("ok", {
      round,
      textChars: text.length,
      toolCalls: calls.length,
      promptTokens: usage?.promptTokens ?? 0,
      completionTokens: usage?.completionTokens ?? 0,
    });

    // ---- 2) 没有工具调用 = 任务完成 ----
    if (calls.length === 0) {
      agentSpan?.end("ok", { rounds: round });
      yield emit({ type: "done" });
      return;
    }

    // ---- 3) 达到上限：把已执行的调用截断，避免无限循环 ----
    if (round === maxRounds) {
      const message = `已连续调用 ${maxRounds} 轮工具仍未完成任务，为防止无限循环已停止。`;
      agentSpan?.end("error", { rounds: round }, message);
      yield emit({ type: "error", message });
      yield emit({ type: "done" });
      return;
    }

    // ---- 4) 把模型的本轮输出（含工具意图）记进会话 ----
    working.push({
      role: "assistant",
      content: text,
      ...(calls.length ? { toolCalls: calls } : {}),
    });

    // ---- 5) 执行工具，结果以 tool 消息回填 ----
    // 第 7 期：同一轮多个调用按 maxParallelTools 分批并行；
    // 并发执行、按原顺序 yield，前端 tool_result 仍严格对齐 callId。
    const results = new Array<ToolResult>(calls.length);
    const batchSize = Math.max(1, maxParallelTools);
    for (let i = 0; i < calls.length; i += batchSize) {
      if (signal?.aborted) return;
      const batch = calls.slice(i, i + batchSize);
      const batchResults = await Promise.all(
        batch.map(async (call) => {
          const toolSpan = trace?.span(
            `tool.${call.name}`,
            "tool",
            { tool: call.name, callId: call.id, round, parallel: batch.length > 1 },
            agentSpan?.id
          );
          try {
            await new Promise((resolve) => setTimeout(resolve, 120)); // 让前端看得到调用过程
            const result = await execTool(call);
            toolSpan?.end(result.ok === false ? "error" : "ok", {
              ok: result.ok !== false,
              resultChars: result.content.length,
            });
            return result;
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            toolSpan?.end("error", { ok: false }, message);
            throw error;
          }
        })
      );
      batchResults.forEach((result, offset) => {
        results[i + offset] = result;
      });
    }

    for (const result of results) {
      if (signal?.aborted) {
        agentSpan?.end("error", { aborted: true });
        return;
      }
      yield emit({ type: "tool_result", result });
      working.push({
        role: "tool",
        content: result.content,
        toolCallId: result.callId,
        name: result.name,
      });
    }

    // ---- 6) 回到步骤 1，让模型看着结果继续推理 ----
  }

  agentSpan?.end("ok", { rounds: maxRounds });
}
