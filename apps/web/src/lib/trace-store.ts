import { createTraceStore, type TraceStore } from "@vonsue/shared";

/**
 * 进程级单例：Next.js dev 热重载会重新求值模块，挂到 globalThis 上避免
 * 每次编译都丢掉历史 trace。仍受 maxTraces / TTL 限制，不会无限膨胀。
 */
declare global {
  var __vonsueTraceStore: TraceStore | undefined;
}

export function getTraceStore(): TraceStore {
  if (!globalThis.__vonsueTraceStore) {
    globalThis.__vonsueTraceStore = createTraceStore({
      maxTraces: 200,
      maxSpansPerTrace: 300,
      ttlMs: 30 * 60 * 1000,
    });
  }
  return globalThis.__vonsueTraceStore;
}
