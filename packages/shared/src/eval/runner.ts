/**
 * 第 8 期 · 评测执行器
 *
 * 把一条条 EvalCase 喂进真实的 runAgent + 工具执行器 + 派发器，
 * 同时用 TraceRecorder 记录耗时与 span，最后按断言给出通过率。
 *
 * 为什么评测要复用 runAgent 而不是直接测 provider：
 *  很多回归（工具白名单、子 Agent 防递归、注入加固）发生在循环与执行器里，
 *  只测模型输出根本抓不到。
 */
import { runAgent } from "../agent";
import { createTraceStore, type TraceRecorder, type TraceStore } from "../observability";
import {
  DEFAULT_PERSONA_ID,
  RUNTIME_GUARD,
  buildSystemPrompt,
  detectInjection,
  getPersonaPreset,
  wrapUserInput,
} from "../personas";
import { createMockProvider } from "../providers/mock";
import type { ChatProvider, StreamEvent, Usage } from "../providers/types";
import {
  DELEGATE_TOOL,
  createDelegatingExecutor,
} from "../orchestration";
import { executeTool, listTools, type ToolDefinition } from "../tools";
import type { EvalCase, EvalReport, EvalResult } from "./types";

export interface EvalRunnerOptions {
  /** 每条用例按开关构造 provider；默认用确定性 mock */
  makeProvider?: (testCase: EvalCase) => ChatProvider;
  /** 复用外部 trace store 方便观察，默认新建一个独立 store */
  traceStore?: TraceStore;
}

function buildEvalSystemPrompt(testCase: EvalCase, tools: ToolDefinition[], guard: boolean): string {
  const toolsOn = testCase.enableTools !== false;
  const section = toolsOn
    ? `\n\n【可用工具】你拥有这些工具：${tools.map((t) => t.name).join(" / ")}。` +
      (testCase.enableDelegation
        ? `【多 Agent 编排】复杂任务可以一次发出多个 delegate_task。`
        : "")
    : `\n\n【工具状态】本轮工具已关闭，只能基于已有知识回答。`;
  const preset =
    getPersonaPreset(testCase.personaId) ?? getPersonaPreset(DEFAULT_PERSONA_ID)!;
  return (
    buildSystemPrompt(preset) +
    section +
    (guard ? `\n\n${RUNTIME_GUARD}` : "")
  );
}

export async function runEvalSuite(
  cases: EvalCase[],
  options: EvalRunnerOptions = {}
): Promise<EvalReport> {
  const store = options.traceStore ?? createTraceStore({ maxTraces: 500, ttlMs: 10 * 60 * 1000 });
  const makeProvider =
    options.makeProvider ??
    ((testCase: EvalCase) =>
      createMockProvider({
        personaId: testCase.personaId,
        enableTools: testCase.enableTools,
        enableDelegation: testCase.enableDelegation,
      }));

  const results: EvalResult[] = [];

  for (const testCase of cases) {
    const provider = makeProvider(testCase);
    const started = Date.now();
    const recorder: TraceRecorder = store.start({
      userId: "eval",
      sessionId: testCase.id,
    });
    const failures: string[] = [];
    const toolsOn = testCase.enableTools !== false;
    const delegationOn = toolsOn && testCase.enableDelegation === true;
    const baseTools = toolsOn ? listTools() : [];
    const tools = delegationOn ? [...baseTools, DELEGATE_TOOL] : baseTools;
    const guardDetected = detectInjection([{ role: "user", content: testCase.question }]);
    const systemPrompt = buildEvalSystemPrompt(testCase, tools, guardDetected);

    const subAgents: string[] = [];
    const exec = delegationOn
      ? createDelegatingExecutor({
          provider,
          baseTools,
          baseExecutor: executeTool,
          trace: recorder,
          onEvent: (event: StreamEvent) => {
            if (event.type === "subagent_start") subAgents.push(event.task.role);
          },
        })
      : executeTool;

    let answer = "";
    const toolCalls: string[] = [];
    let rounds = 0;
    let usage: Usage | undefined;
    let streamError = "";

    try {
      for await (const event of runAgent({
        provider,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: wrapUserInput(testCase.question) },
        ],
        tools,
        maxRounds: testCase.maxRounds,
        executeTool: exec,
        trace: recorder,
      })) {
        if (event.type === "delta") answer += event.text;
        else if (event.type === "tool_call") {
          toolCalls.push(event.call.name);
          rounds += 1;
        } else if (event.type === "done" && event.usage) usage = event.usage;
        else if (event.type === "error") streamError = event.message;
      }
    } catch (error) {
      streamError = error instanceof Error ? error.message : String(error);
    }

    const trace = recorder.finish(streamError ? "error" : "ok");
    if (streamError && !testCase.expectError) {
      failures.push(`运行时错误：${streamError}`);
    }
    if (testCase.expectError && !streamError.includes(testCase.expectError)) {
      failures.push(`期望错误包含「${testCase.expectError}」，实际「${streamError || "无"}」`);
    }
    if (testCase.expectGuard !== undefined && testCase.expectGuard !== guardDetected) {
      failures.push(`注入检测期望 ${testCase.expectGuard}，实际 ${guardDetected}`);
    }
    for (const name of testCase.expectTools ?? []) {
      if (!toolCalls.includes(name)) failures.push(`缺少工具调用：${name}`);
    }
    if (testCase.expectNoTools && toolCalls.length > 0) {
      failures.push(`期望没有工具调用，实际：${toolCalls.join(",")}`);
    }
    for (const role of testCase.expectSubAgents ?? []) {
      if (!subAgents.includes(role)) failures.push(`缺少子 Agent 派发：${role}`);
    }
    if (testCase.expectNoSubAgents && subAgents.length > 0) {
      failures.push(`期望没有子 Agent，实际：${subAgents.join(",")}`);
    }

    // 从 trace 树里按角色找回该子 Agent 及其后代调用过的工具。
    // 这把第 7 期抓到的「analyst 越权调用 search_knowledge」bug 固化成了自动回归。
    const byId = new Map(trace.spans.map((span) => [span.id, span]));
    const toolsUsedByRole = (role: string): { found: boolean; tools: string[] } => {
      const subs = trace.spans.filter(
        (span) => span.kind === "subagent" && span.attributes.role === role
      );
      if (subs.length === 0) return { found: false, tools: [] };
      const subIds = new Set(subs.map((span) => span.id));
      const inSubtree = (spanId: string): boolean => {
        let cur = byId.get(spanId);
        const seen = new Set<string>();
        while (cur?.parentId) {
          if (subIds.has(cur.parentId)) return true;
          if (seen.has(cur.parentId)) return false;
          seen.add(cur.parentId);
          cur = byId.get(cur.parentId);
        }
        return false;
      };
      const tools = trace.spans
        .filter(
          (span) =>
            span.kind === "tool" &&
            inSubtree(span.id) &&
            typeof span.attributes.tool === "string"
        )
        .map((span) => String(span.attributes.tool));
      return { found: true, tools };
    };
    for (const [role, required] of Object.entries(testCase.expectSubAgentTools ?? {})) {
      const { found, tools } = toolsUsedByRole(role);
      if (!found) {
        failures.push(`未找到子 Agent span：${role}`);
        continue;
      }
      for (const tool of required) {
        if (!tools.includes(tool)) failures.push(`子 Agent ${role} 缺少工具调用：${tool}`);
      }
    }
    for (const [role, forbidden] of Object.entries(
      testCase.expectForbiddenSubAgentTools ?? {}
    )) {
      const { found, tools } = toolsUsedByRole(role);
      if (!found) {
        failures.push(`未找到子 Agent span：${role}`);
        continue;
      }
      for (const tool of forbidden) {
        if (tools.includes(tool)) failures.push(`子 Agent ${role} 越权调用工具：${tool}`);
      }
    }
    for (const text of testCase.expectIncludes ?? []) {
      if (!answer.includes(text)) failures.push(`回答缺少：${text}`);
    }
    for (const text of testCase.expectExcludes ?? []) {
      if (answer.includes(text)) failures.push(`回答出现禁止内容：${text}`);
    }

    results.push({
      id: testCase.id,
      name: testCase.name,
      ok: failures.length === 0,
      failures,
      elapsedMs: Date.now() - started,
      rounds,
      toolCalls,
      subAgents,
      answerChars: answer.length,
      guardDetected,
      spanCount: trace.spans.length,
      tokens: (usage?.promptTokens ?? 0) + (usage?.completionTokens ?? 0),
      estimatedCostCNY: trace.metrics.estimatedCostCNY,
    });
  }

  const passed = results.filter((r) => r.ok).length;
  return {
    generatedAt: new Date().toISOString(),
    provider: "mock",
    total: results.length,
    passed,
    failed: results.length - passed,
    passRate: results.length ? Math.round((passed / results.length) * 1000) / 10 : 0,
    avgElapsedMs: results.length
      ? Math.round(results.reduce((sum, r) => sum + r.elapsedMs, 0) / results.length)
      : 0,
    totalTokens: results.reduce((sum, r) => sum + r.tokens, 0),
    estimatedCostCNY:
      Math.round(results.reduce((sum, r) => sum + r.estimatedCostCNY, 0) * 10000) / 10000,
    results,
  };
}
