import { getTraceStore } from "../../../lib/trace-store";

/**
 * 第 8 期 · Trace 查询 API
 *
 * GET /api/traces?userId=xxx              列表（仅摘要，按时间倒序）
 * GET /api/traces?userId=xxx&traceId=yyy  单条完整 span 树
 *
 * userId 是隔离键：A 用户拿不到 B 用户的 trace，哪怕知道 traceId。
 * 所有 trace 只存在进程内存中，默认脱敏、30 分钟过期。
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function userIdOf(value: unknown): string {
  return typeof value === "string" && value ? value : "anonymous";
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const userId = userIdOf(
    url.searchParams.get("userId") ?? request.headers.get("x-vonsue-user-id")
  );
  const traceId = url.searchParams.get("traceId");
  const store = getTraceStore();

  if (traceId) {
    const trace = store.get(traceId, userId);
    if (!trace) {
      return Response.json({ error: "trace 不存在或无权访问" }, { status: 404 });
    }
    return Response.json({ trace });
  }

  return Response.json({ traces: store.list(userId) });
}
