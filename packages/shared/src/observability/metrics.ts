/**
 * 第 8 期 · 从 span 树汇总指标与估算成本
 *
 * 成本是教学用估算：真实账单以各家厂商为准，这里只为了让「多开一层能力
 * 多花多少钱」变得可量化，避免把 token 和钱混为一谈。
 */
import { emptyMetrics, type Span, type TraceMetrics } from "./types";

export interface ModelPrice {
  /** 每 1000 prompt tokens 的人民币价格 */
  promptCNYPer1K: number;
  /** 每 1000 completion tokens 的人民币价格 */
  completionCNYPer1K: number;
}

export const DEFAULT_MODEL_PRICE: ModelPrice = {
  promptCNYPer1K: 0.002,
  completionCNYPer1K: 0.008,
};

/** 按模型名做前缀匹配，未命中用默认价 */
export const MODEL_PRICES: Record<string, ModelPrice> = {
  "doubao-seed": { promptCNYPer1K: 0.0008, completionCNYPer1K: 0.002 },
  "deepseek-chat": { promptCNYPer1K: 0.001, completionCNYPer1K: 0.002 },
  mock: { promptCNYPer1K: 0, completionCNYPer1K: 0 },
};

export function getModelPrice(model: string): ModelPrice {
  for (const [prefix, price] of Object.entries(MODEL_PRICES)) {
    if (model.startsWith(prefix)) return price;
  }
  return DEFAULT_MODEL_PRICE;
}

export function estimateCostCNY(
  promptTokens: number,
  completionTokens: number,
  model = ""
): number {
  const price = getModelPrice(model);
  const cost =
    (promptTokens / 1000) * price.promptCNYPer1K +
    (completionTokens / 1000) * price.completionCNYPer1K;
  return Math.round(cost * 10000) / 10000;
}

export function summarizeSpans(
  spans: Span[],
  ttftMs?: number,
  model = ""
): TraceMetrics {
  const metrics = emptyMetrics();
  metrics.ttftMs = ttftMs === undefined ? undefined : Math.round(ttftMs * 10) / 10;

  for (const span of spans) {
    if (span.kind === "model") {
      metrics.modelCalls += 1;
      metrics.rounds = Math.max(metrics.rounds, Number(span.attributes.round ?? 0));
      metrics.promptTokens += Number(span.attributes.promptTokens ?? 0);
      metrics.completionTokens += Number(span.attributes.completionTokens ?? 0);
    } else if (span.kind === "tool") {
      metrics.toolCalls += 1;
      if (span.status === "error") metrics.toolErrors += 1;
    } else if (span.kind === "subagent") {
      metrics.subAgents += 1;
    }
  }

  metrics.estimatedCostCNY = estimateCostCNY(
    metrics.promptTokens,
    metrics.completionTokens,
    model
  );
  return metrics;
}

export function formatMs(ms?: number): string {
  if (ms === undefined) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatCostCNY(cost: number): string {
  if (cost === 0) return "¥0.0000";
  return `¥${cost.toFixed(4)}`;
}
