/**
 * 第 8 期 · Trace / Span 数据模型
 *
 * 不引入 OpenTelemetry，先手写最小可用的 span 树：
 *  - 一次请求 = 一条 Trace，带唯一 traceId
 *  - Trace 内每个有耗时的动作 = 一个 Span，通过 parentId 串成树
 *  - 子 Agent 的 span 挂在主 Agent 的 delegate_task span 下面，
 *    所以一次多 Agent 编排在时间轴上能看出「谁等谁、谁并行」
 */
export type SpanKind =
  | "agent"
  | "model"
  | "tool"
  | "subagent"
  | "memory"
  | "rag"
  | "mcp";

export type SpanStatus = "ok" | "error" | "running";

export type SpanAttributeValue = string | number | boolean | undefined;

export interface SpanAttributes {
  [key: string]: SpanAttributeValue;
}

export interface Span {
  id: string;
  traceId: string;
  parentId?: string;
  name: string;
  kind: SpanKind;
  /** 相对 trace 起点的毫秒偏移（含小数） */
  startMs: number;
  /** 相对 trace 起点的结束毫秒偏移 */
  endMs?: number;
  durationMs?: number;
  status: SpanStatus;
  attributes: SpanAttributes;
  error?: string;
}

export interface TraceMetrics {
  /** 首字延迟：从请求开始到第一个 delta 的毫秒数 */
  ttftMs?: number;
  /** 模型推理轮数 */
  rounds: number;
  modelCalls: number;
  toolCalls: number;
  toolErrors: number;
  subAgents: number;
  promptTokens: number;
  completionTokens: number;
  /** 教学用估算成本，单位人民币元 */
  estimatedCostCNY: number;
}

export interface Trace {
  id: string;
  userId: string;
  sessionId: string;
  startedAt: number;
  endedAt?: number;
  durationMs?: number;
  status: SpanStatus;
  spans: Span[];
  metrics: TraceMetrics;
}

/** 列表接口只返回摘要，避免把整棵 span 树和属性全拉下来 */
export interface TraceSummary {
  id: string;
  userId: string;
  sessionId: string;
  startedAt: number;
  durationMs: number;
  status: SpanStatus;
  spanCount: number;
  metrics: TraceMetrics;
}

export function emptyMetrics(): TraceMetrics {
  return {
    rounds: 0,
    modelCalls: 0,
    toolCalls: 0,
    toolErrors: 0,
    subAgents: 0,
    promptTokens: 0,
    completionTokens: 0,
    estimatedCostCNY: 0,
  };
}
