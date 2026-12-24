/**
 * 第 7 期 · 多 Agent 编排
 *
 * 设计上和第 6 期同构：第 3 期给了 Agent 循环，第 6 期给了可注入的
 * executeTool，这一期只在 executeTool 里挂一个「子 Agent 派发器」——
 * 主 Agent 用 delegate_task 表达派发意图，循环本身一行不改。
 *
 * 三条护栏：
 *  1. 上下文隔离：子 Agent 只看自己的角色 prompt + 任务目标，不继承主会话
 *  2. 防递归：delegate_task 不在子 Agent 的工具白名单里，执行器也不含派发器
 *  3. 成本护栏：任务总数 / 并发数 / 子 Agent 轮数 / 超时 / 结果长度全有上限
 */
import { runAgent, type AgentToolExecutor } from "../agent";
import type { TraceRecorder } from "../observability";
import type { ChatProvider, StreamEvent } from "../providers/types";
import type { ToolCall, ToolDefinition, ToolResult } from "../tools";
import { buildSubAgentSystemPrompt, getSubAgentRole } from "./roles";

export const DELEGATE_TOOL_NAME = "delegate_task";

/** 主 Agent 看到的派发工具定义 */
export const DELEGATE_TOOL: ToolDefinition = {
  name: DELEGATE_TOOL_NAME,
  description:
    "把一个子任务派发给指定角色的子 Agent 处理。适合拆解后分头查证、多角度分析或计算与核查并行的复杂任务。" +
    "一次可以发出多个调用，它们会并行执行；子 Agent 看不到主会话历史，所以 goal 要写完整。",
  parameters: {
    type: "object",
    properties: {
      role: {
        type: "string",
        description: "子 Agent 角色：researcher（资料核查）/ analyst（数据分析）/ critic（风险审查）/ writer（归纳成文）",
        enum: ["researcher", "analyst", "critic", "writer"],
      },
      goal: {
        type: "string",
        description: "子任务目标，写清要查什么、算什么或产出什么，不超过 500 字",
      },
    },
    required: ["role", "goal"],
  },
};

export interface DelegationLimits {
  /** 一次请求最多派发几个子 Agent */
  maxTasks: number;
  /** 同时运行的子 Agent 上限 */
  maxConcurrent: number;
  /** 每个子 Agent 最多几轮模型调用 */
  subAgentRounds: number;
  /** 单个子 Agent 超时（毫秒） */
  subAgentTimeoutMs: number;
  /** 单个子 Agent 回填给主 Agent 的结果长度上限 */
  maxResultChars: number;
}

export const DEFAULT_DELEGATION_LIMITS: DelegationLimits = {
  maxTasks: 4,
  maxConcurrent: 2,
  subAgentRounds: 3,
  subAgentTimeoutMs: 15000,
  maxResultChars: 1200,
};

export interface DelegationOptions {
  provider: ChatProvider;
  /** 子 Agent 可用的基础工具（含内置 + MCP，不含 delegate_task） */
  baseTools: ToolDefinition[];
  /** 子 Agent 执行基础工具的执行器（内置 + MCP 组合执行器） */
  baseExecutor: AgentToolExecutor;
  /** 把子 Agent 的事件冒泡给外层 SSE 流 */
  onEvent?: (event: StreamEvent) => void;
  signal?: AbortSignal;
  limits?: Partial<DelegationLimits>;
  /** 第 8 期：把子 Agent 的 span 挂进主链路时间轴 */
  trace?: TraceRecorder;
  parentSpanId?: string;
}

interface TaskView {
  id: string;
  role: string;
  roleLabel: string;
  goal: string;
  parallel: boolean;
}

/** 极简并发闸门：同时最多放行 maxConcurrent 个子 Agent */
function createSemaphore(limit: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  return {
    async acquire(): Promise<void> {
      if (active < limit) {
        active += 1;
        return;
      }
      await new Promise<void>((resolve) => queue.push(resolve));
      active += 1;
    },
    release(): void {
      active = Math.max(0, active - 1);
      queue.shift()?.();
    },
  };
}

/**
 * 构造一个可注入 runAgent 的 executeTool：
 * 遇到 delegate_task 就派发子 Agent，其余工具原样交给 baseExecutor。
 */
export function createDelegatingExecutor(
  options: DelegationOptions
): AgentToolExecutor {
  const limits = { ...DEFAULT_DELEGATION_LIMITS, ...options.limits };
  const semaphore = createSemaphore(Math.max(1, limits.maxConcurrent));
  let dispatched = 0;

  // 同一轮主 Agent 发出的多个 delegate_task 会在同一个同步 tick 进入这里。
  // 用一个 0ms 窗口统计本批数量，给 UI 标出「并行派发」。
  let batchCount = 0;
  let batchTimer: ReturnType<typeof setTimeout> | null = null;
  let lastBatchSize = 1;
  const nextBatchSize = (): Promise<number> =>
    new Promise((resolve) => {
      batchCount += 1;
      if (batchTimer === null) {
        batchTimer = setTimeout(() => {
          lastBatchSize = batchCount;
          batchCount = 0;
          batchTimer = null;
        }, 0);
      }
      setTimeout(() => resolve(lastBatchSize), 0);
    });

  return async (call: ToolCall): Promise<ToolResult> => {
    if (call.name !== DELEGATE_TOOL_NAME) {
      return options.baseExecutor(call);
    }

    const roleId = String(call.arguments.role ?? "");
    const goal = String(call.arguments.goal ?? "").trim();

    const fail = (message: string): ToolResult => ({
      callId: call.id,
      name: call.name,
      content: message,
      ok: false,
    });

    const role = getSubAgentRole(roleId);
    if (!role) {
      return fail(`未知子 Agent 角色：${roleId || "（空）"}。可用角色：researcher / analyst / critic / writer`);
    }
    if (!goal) {
      return fail("子任务目标 goal 不能为空");
    }
    if (goal.length > 500) {
      return fail("子任务目标 goal 超过 500 字，请拆得更具体");
    }
    if (dispatched >= limits.maxTasks) {
      return fail(
        `已达到本轮子 Agent 数量上限（${limits.maxTasks} 个），请基于已有结果汇总作答。`
      );
    }
    if (options.signal?.aborted) {
      return fail("请求已取消，子 Agent 未启动");
    }

    dispatched += 1;
    const parallel = (await nextBatchSize()) > 1;
    const taskId = `sub_${call.id}`;
    const start: TaskView = {
      id: taskId,
      role: role.id,
      roleLabel: role.label,
      goal,
      parallel,
    };
    options.onEvent?.({ type: "subagent_start", task: start });

    const queuedAt = Date.now();
    await semaphore.acquire();
    const startedAt = Date.now();
    const subSpan = options.trace?.span(
      `subagent.${role.id}`,
      "subagent",
      { role: role.id, parallel, goal, queuedMs: startedAt - queuedAt },
      options.parentSpanId
    );

    // 子 Agent 的工具白名单：只放行角色允许的工具；delegate_task 永远不在其中。
    const allowed = new Set(role.allowedTools);
    const subTools = options.baseTools.filter((tool) => allowed.has(tool.name));

    // 上下文隔离：全新 messages，不继承主会话；不带 enableThinking 省成本。
    const subMessages = [
      { role: "system" as const, content: buildSubAgentSystemPrompt(role, goal) },
      { role: "user" as const, content: goal },
    ];

    // 超时信号与外层取消信号合并；超时后子 Agent 的循环会自然停止。
    const signals: AbortSignal[] = [AbortSignal.timeout(limits.subAgentTimeoutMs)];
    if (options.signal) signals.push(options.signal);
    const subSignal = signals.length > 1 ? AbortSignal.any(signals) : signals[0];

    let output = "";
    let subError = "";
    let toolsUsed: string[] = [];
    try {
      for await (const event of runAgent({
        provider: options.provider,
        messages: subMessages,
        tools: subTools,
        maxRounds: limits.subAgentRounds,
        maxParallelTools: 2,
        signal: subSignal,
        executeTool: options.baseExecutor, // 关键：不含派发器，杜绝无限套娃
        trace: options.trace,
        parentSpanId: subSpan?.id, // 子 Agent 的 model/tool span 嵌在 subagent span 下
      })) {
        if (event.type === "delta") output += event.text;
        else if (event.type === "tool_result") toolsUsed.push(event.result.name);
        else if (event.type === "error") subError = event.message;
      }
    } catch (error) {
      subError = error instanceof Error ? error.message : String(error);
    } finally {
      semaphore.release();
    }

    const elapsedMs = Date.now() - startedAt;
    output = output.trim().slice(0, limits.maxResultChars);
    const ok = !subError && Boolean(output);
    subSpan?.end(ok ? "ok" : "error", {
      ok,
      elapsedMs,
      toolsUsed: toolsUsed.join(",") || "-",
    }, subError || undefined);
    const content = ok
      ? `【${role.label} · 子 Agent 结果】\n${output}`
      : `【${role.label} · 子 Agent 未完成】${subError || "没有产出有效结论，可能已超时"}`;

    options.onEvent?.({
      type: "subagent_done",
      task: { ...start, ok, content, elapsedMs, parallel, toolsUsed },
    });

    return { callId: call.id, name: call.name, content, ok };
  };
}
