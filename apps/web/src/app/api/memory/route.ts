/**
 * 记忆 API：查看当前用户画像 / 清空画像 / 清空某会话摘要。
 * 前端只传 userId（隔离键）和 sessionId，不能读写画像字段本身。
 */
import { getMemoryStore, persistMemory } from "../../../lib/server-memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  const sessionId = url.searchParams.get("sessionId");
  const store = await getMemoryStore();

  return Response.json({
    profile: userId ? (store.getProfile(userId) ?? null) : null,
    summary: sessionId ? (store.getSummary(sessionId) ?? null) : null,
    stats: store.stats(),
  });
}

export async function DELETE(request: Request) {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  const sessionId = url.searchParams.get("sessionId");
  if (!userId && !sessionId) {
    return Response.json({ error: "请提供 userId 或 sessionId" }, { status: 400 });
  }

  const store = await getMemoryStore();
  if (userId) store.clearProfile(userId);
  if (sessionId) store.clearSummary(sessionId);
  await persistMemory(store);
  return Response.json({ ok: true, stats: store.stats() });
}
