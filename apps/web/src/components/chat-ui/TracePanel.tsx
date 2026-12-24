"use client";

import { useCallback, useEffect, useState } from "react";
import {
  formatCostCNY,
  formatMs,
  type Span,
  type SpanKind,
  type Trace,
  type TraceMetrics,
  type TraceSummary,
} from "@vonsue/shared";

const KIND_STYLE: Record<SpanKind, { label: string; color: string }> = {
  agent: { label: "Agent", color: "#2E5A5A" },
  model: { label: "模型", color: "#4A7C7A" },
  tool: { label: "工具", color: "#D9A441" },
  subagent: { label: "子 Agent", color: "#8A6A22" },
  memory: { label: "记忆", color: "#6D8C8A" },
  rag: { label: "RAG", color: "#7B8F6A" },
  mcp: { label: "MCP", color: "#8A6A22" },
};

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-[#eee] bg-[#fcfcfc] px-2.5 py-1.5">
      <div className="text-[10px] text-[#999]">{label}</div>
      <div className="font-mono text-[12px] font-medium text-[#2E5A5A]">{value}</div>
    </div>
  );
}

function Waterfall({ spans, total }: { spans: Span[]; total: number }) {
  if (spans.length === 0) {
    return (
      <p className="py-6 text-center text-[12px] text-[#bbb]">
        还没有 trace，先发一条消息试试
      </p>
    );
  }
  const sorted = [...spans].sort((a, b) => a.startMs - b.startMs);
  return (
    <div className="space-y-1">
      {sorted.map((span) => {
        const style = KIND_STYLE[span.kind] ?? KIND_STYLE.agent;
        const left = Math.min(100, (span.startMs / total) * 100);
        const width = Math.max(1.2, Math.min(100 - left, ((span.durationMs ?? 0) / total) * 100));
        const attrs = Object.entries(span.attributes)
          .filter(([, value]) => value !== undefined && value !== "")
          .slice(0, 4)
          .map(([key, value]) => `${key}=${value}`)
          .join(" · ");
        return (
          <div key={span.id} className="rounded-md border border-[#f0f0f0] px-2.5 py-1.5">
            <div className="flex items-center gap-2 text-[11px]">
              <span
                className="shrink-0 rounded px-1.5 py-0.5 text-[10px] text-white"
                style={{ backgroundColor: style.color }}
              >
                {style.label}
              </span>
              <span className="truncate font-medium text-[#333]" title={span.name}>
                {span.name}
              </span>
              <span className="ml-auto shrink-0 font-mono text-[10px] text-[#888]">
                {formatMs(span.durationMs)}
              </span>
              {span.status === "error" && (
                <span className="shrink-0 rounded bg-[#FBECE8] px-1.5 py-0.5 text-[10px] text-[#B4553D]">
                  失败
                </span>
              )}
            </div>
            <div className="mt-1 h-2 w-full rounded-full bg-[#f2f2f2]">
              <div
                className="h-2 rounded-full"
                style={{ marginLeft: `${left}%`, width: `${width}%`, backgroundColor: style.color }}
              />
            </div>
            {(attrs || span.error) && (
              <div className="mt-1 truncate font-mono text-[10px] text-[#aaa]" title={attrs || span.error}>
                {span.error ? `error: ${span.error}` : attrs}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * 第 8 期 · Trace 瀑布图面板
 *
 * 默认显示当前这条请求的实时 span 树；也可以从历史列表中回看
 * 同一 userId 下的旧 trace。所有内容都来自服务端脱敏后的数据。
 */
export function TracePanel({
  open,
  onClose,
  userId,
  currentTraceId,
  currentSpans,
  currentMetrics,
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
  currentTraceId: string;
  currentSpans: Span[];
  currentMetrics?: TraceMetrics;
}) {
  const [history, setHistory] = useState<TraceSummary[]>([]);
  const [viewing, setViewing] = useState<Trace | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/traces?userId=${encodeURIComponent(userId || "anonymous")}`);
      if (!res.ok) return;
      const data = (await res.json()) as { traces: TraceSummary[] };
      setHistory(data.traces);
      setError("");
    } catch {
      setError("无法加载历史 trace");
    }
  }, [userId]);

  useEffect(() => {
    if (!open) return;
    const handle = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(handle);
  }, [open, refresh]);

  async function openTrace(traceId: string) {
    try {
      const res = await fetch(
        `/api/traces?userId=${encodeURIComponent(userId || "anonymous")}&traceId=${encodeURIComponent(traceId)}`
      );
      if (!res.ok) throw new Error("trace 不存在或无权访问");
      const data = (await res.json()) as { trace: Trace };
      setViewing(data.trace);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!open) return null;

  const spans = viewing?.spans ?? currentSpans;
  const metrics = viewing?.metrics ?? currentMetrics;
  const traceId = viewing?.id ?? currentTraceId;
  const duration = viewing?.durationMs ?? Math.max(0, ...spans.map((span) => span.endMs ?? 0));
  const total = Math.max(
    duration,
    ...spans.map((span) => span.endMs ?? span.startMs + (span.durationMs ?? 0)),
    1
  );

  return (
    <div className="absolute bottom-[calc(100%+8px)] left-0 z-30 flex max-h-[min(430px,58vh)] w-[min(680px,calc(100vw-32px))] flex-col rounded-xl border border-[#e8e8e8] bg-white p-4 shadow-[0_10px_40px_rgba(0,0,0,0.12)]">
      <div className="mb-3 flex items-start justify-between">
        <div>
          <h3 className="text-[14px] font-medium">Trace · 第 8 期</h3>
          <p className="mt-0.5 font-mono text-[10px] text-[#999]">
            {traceId ? `traceId: ${traceId}` : "等待请求"}
          </p>
        </div>
        <button onClick={onClose} className="text-[18px] leading-none text-[#999] hover:text-black">
          ×
        </button>
      </div>

      {metrics && (
        <div className="mb-3 grid grid-cols-4 gap-1.5">
          <Metric label="首字 TTFT" value={formatMs(metrics.ttftMs)} />
          <Metric label="总耗时" value={formatMs(duration)} />
          <Metric label="模型轮数" value={String(metrics.rounds)} />
          <Metric label="工具 / 失败" value={`${metrics.toolCalls} / ${metrics.toolErrors}`} />
          <Metric label="子 Agent" value={String(metrics.subAgents)} />
          <Metric label="Tokens" value={`${metrics.promptTokens} + ${metrics.completionTokens}`} />
          <Metric label="估算成本" value={formatCostCNY(metrics.estimatedCostCNY)} />
          <Metric label="Span 数" value={String(spans.length)} />
        </div>
      )}

      {viewing && (
        <button
          onClick={() => setViewing(null)}
          className="mb-2 self-start rounded-full border border-[#e0e0e0] px-2.5 py-0.5 text-[11px] text-[#555] hover:bg-[#f7f7f7]"
        >
          ← 回到当前请求
        </button>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        <Waterfall spans={spans} total={total} />
        {history.length > 0 && (
          <div className="mt-3 border-t border-[#f0f0f0] pt-2">
            <div className="mb-1.5 text-[11px] font-medium text-[#666]">最近请求（当前用户）</div>
            <div className="space-y-1">
              {history.slice(0, 10).map((item) => (
                <button
                  key={item.id}
                  onClick={() => void openTrace(item.id)}
                  className={`flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[11px] hover:bg-[#f7f7f7] ${
                    item.id === traceId ? "bg-[#FBF3E2]" : ""
                  }`}
                >
                  <span className="font-mono text-[#999]">
                    {new Date(item.startedAt).toLocaleTimeString("zh-CN", { hour12: false })}
                  </span>
                  <span className="truncate font-mono text-[#666]">{item.id}</span>
                  <span className="ml-auto shrink-0 font-mono text-[#888]">
                    {formatMs(item.durationMs)} · {item.spanCount} spans
                  </span>
                  {item.status === "error" && (
                    <span className="shrink-0 rounded bg-[#FBECE8] px-1 text-[10px] text-[#B4553D]">
                      失败
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
        {error && <p className="mt-2 text-[11px] text-[#c0392b]">{error}</p>}
      </div>

      <p className="mt-2 border-t border-[#f0f0f0] pt-2 text-[10px] leading-4 text-[#aaa]">
        默认脱敏（不记录 System Prompt、API Key、图片数据）；trace 只在服务端进程内保留 30 分钟，按 userId 隔离。
      </p>
    </div>
  );
}
