/**
 * 第 6 期 · MCP 管理接口
 *
 * GET    ?userId=xxx              列出白名单 Server + 当前已挂载
 * POST   { userId, serverId }     挂载一个 Server（走真实 stdio/http 握手）
 * DELETE { userId, serverId }     卸载一个 Server
 *
 * 安全：前端只能传 serverId（白名单校验），命令/URL 全在服务端 presets 里。
 */
import { serverSummaries, findPreset } from "../../../lib/mcp/servers";
import { listMounted, mountServer, unmountServer } from "../../../lib/mcp/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function userIdOf(value: unknown): string {
  return typeof value === "string" && value ? value : "anonymous";
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const userId = userIdOf(url.searchParams.get("userId"));
  return Response.json({
    available: serverSummaries(),
    mounted: listMounted(userId),
  });
}

export async function POST(request: Request) {
  let body: { userId?: unknown; serverId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }
  const userId = userIdOf(body.userId);
  const serverId = typeof body.serverId === "string" ? body.serverId : "";
  if (!serverId || !findPreset(serverId)) {
    return Response.json(
      { error: `未知的 Server：${serverId}`, available: serverSummaries().map((s) => s.id) },
      { status: 400 }
    );
  }
  const result = await mountServer(userId, serverId);
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: 500 });
  }
  return Response.json({ ok: true, serverId, tools: result.tools });
}

export async function DELETE(request: Request) {
  let body: { userId?: unknown; serverId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }
  const userId = userIdOf(body.userId);
  const serverId = typeof body.serverId === "string" ? body.serverId : "";
  const ok = unmountServer(userId, serverId);
  return Response.json({ ok, mounted: listMounted(userId) });
}
