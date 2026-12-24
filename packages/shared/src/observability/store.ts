/**
 * 第 8 期 · 进程内 Trace 存储与录制器
 *
 * 教学版不做外部 APM：所有 trace 留在进程内存里，带容量上限和 TTL，
 * 且按 userId 隔离。这样既能看清完整链路，又不会引入新的数据外发风险。
 */
import { summarizeSpans } from "./metrics";
import { redactAttributes, redactError } from "./redaction";
import {
  emptyMetrics,
  type Span,
  type SpanAttributes,
  type SpanKind,
  type SpanStatus,
  type Trace,
  type TraceMetrics,
  type TraceSummary,
} from "./types";

let idSeq = 0;
function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  }
  idSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${idSeq.toString(36)}`;
}

const clock = (): number =>
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

export interface SpanHandle {
  readonly id: string;
  setAttributes(attrs: SpanAttributes): void;
  end(status?: SpanStatus, attrs?: SpanAttributes, error?: string): Span;
}

export interface TraceRecorder {
  readonly id: string;
  readonly trace: Trace;
  onSpan?: (span: Span) => void;
  onFinish?: (trace: Trace) => void;
  span(name: string, kind: SpanKind, attrs?: SpanAttributes, parentId?: string): SpanHandle;
  markTTFT(ms: number): void;
  setModel(model: string): void;
  finish(status?: SpanStatus): Trace;
}

export interface TraceStoreOptions {
  /** 最多保留多少条 trace，超出淘汰最旧的 */
  maxTraces?: number;
  /** 单条 trace 最多保留多少个 span */
  maxSpansPerTrace?: number;
  /** 有效期（毫秒），默认 30 分钟 */
  ttlMs?: number;
}

export interface TraceStore {
  start(info: {
    userId?: string;
    sessionId?: string;
    id?: string;
    onSpan?: (span: Span) => void;
  }): TraceRecorder;
  list(userId?: string): TraceSummary[];
  get(traceId: string, userId?: string): Trace | undefined;
  clear(): void;
  readonly size: number;
}

function toSummary(trace: Trace): TraceSummary {
  return {
    id: trace.id,
    userId: trace.userId,
    sessionId: trace.sessionId,
    startedAt: trace.startedAt,
    durationMs: trace.durationMs ?? 0,
    status: trace.status,
    spanCount: trace.spans.length,
    metrics: trace.metrics,
  };
}

export function createTraceStore(options: TraceStoreOptions = {}): TraceStore {
  const maxTraces = Math.max(1, options.maxTraces ?? 100);
  const maxSpansPerTrace = Math.max(1, options.maxSpansPerTrace ?? 250);
  const ttlMs = options.ttlMs ?? 30 * 60 * 1000;

  const records = new Map<string, Trace>();

  const evictExpired = (now = Date.now()) => {
    for (const [id, trace] of records) {
      if (now - trace.startedAt > ttlMs || (trace.endedAt && now - trace.endedAt > ttlMs)) {
        records.delete(id);
      }
    }
    while (records.size > maxTraces) {
      const oldest = records.keys().next().value;
      if (oldest === undefined) break;
      records.delete(oldest);
    }
  };

  return {
    get size() {
      return records.size;
    },

    start({ userId = "", sessionId = "", id, onSpan }) {
      const traceId = id || makeId("tr");
      const trace: Trace = {
        id: traceId,
        userId,
        sessionId,
        startedAt: Date.now(),
        status: "running",
        spans: [],
        metrics: emptyMetrics(),
      };
      records.set(traceId, trace);
      evictExpired();

      const t0 = clock();
      let ttftMs: number | undefined;
      let model = "";
      let finished = false;

      const recorder: TraceRecorder = {
        id: traceId,
        trace,
        onSpan,

        markTTFT(ms: number) {
          if (ttftMs === undefined) ttftMs = Math.max(0, ms);
        },

        setModel(name: string) {
          if (name && !model) model = name;
        },

        span(name, kind, attrs = {}, parentId) {
          const span: Span = {
            id: makeId("sp"),
            traceId,
            parentId,
            name,
            kind,
            startMs: Math.max(0, clock() - t0),
            status: "running",
            attributes: redactAttributes(attrs),
          };
          if (trace.spans.length < maxSpansPerTrace) {
            trace.spans.push(span);
          }

          return {
            id: span.id,
            setAttributes(extra: SpanAttributes) {
              Object.assign(span.attributes, redactAttributes(extra));
            },
            end(status: SpanStatus = "ok", extra: SpanAttributes = {}, error?: string) {
              if (span.status !== "running") return span;
              const endMs = Math.max(0, clock() - t0);
              span.endMs = endMs;
              span.durationMs = Math.max(0, Math.round((endMs - span.startMs) * 10) / 10);
              span.status = status;
              Object.assign(span.attributes, redactAttributes(extra));
              if (error) span.error = redactError(error);
              recorder.onSpan?.({ ...span, attributes: { ...span.attributes } });
              return span;
            },
          };
        },

        finish(status: SpanStatus = "ok") {
          if (finished) return trace;
          finished = true;
          trace.endedAt = Date.now();
          trace.durationMs = Math.max(0, Math.round((clock() - t0) * 10) / 10);
          trace.status =
            status === "error" || trace.spans.some((s) => s.status === "error")
              ? "error"
              : "ok";
          trace.metrics = summarizeSpans(trace.spans, ttftMs, model);
          evictExpired();
          recorder.onFinish?.(trace);
          return trace;
        },
      };

      return recorder;
    },

    list(userId) {
      evictExpired();
      const all = [...records.values()];
      const filtered = userId ? all.filter((t) => t.userId === userId) : all;
      return filtered
        .sort((a, b) => b.startedAt - a.startedAt)
        .map(toSummary);
    },

    get(traceId, userId) {
      const trace = records.get(traceId);
      if (!trace) return undefined;
      // 不传 userId 仅限内部测试；传了就必须严格匹配
      if (userId !== undefined && trace.userId !== userId) return undefined;
      return trace;
    },

    clear() {
      records.clear();
    },
  };
}
