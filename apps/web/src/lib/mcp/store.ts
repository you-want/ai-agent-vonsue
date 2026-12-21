/**
 * 第 6 期 · 挂载状态（进程级单例）
 *
 * 教学版用内存 Map 存「哪些 Server 已挂载」，按 userId 隔离。
 * 生产环境应换成持久化 + 每个用户的进程配额；这里刻意保持简单，
 * 好让观众把注意力放在协议本身。
 */
import { McpClient } from "./client";
import { connectPreset, findPreset } from "./servers";

/** userId → (serverId → Client) */
const mounted = new Map<string, Map<string, McpClient>>();

function bucket(userId: string): Map<string, McpClient> {
  let b = mounted.get(userId);
  if (!b) {
    b = new Map();
    mounted.set(userId, b);
  }
  return b;
}

/** 挂载一个白名单 Server（已挂载则直接返回现有连接） */
export async function mountServer(
  userId: string,
  serverId: string
): Promise<{ ok: boolean; error?: string; tools?: string[] }> {
  const preset = findPreset(serverId);
  if (!preset) {
    return { ok: false, error: `未知的 Server：${serverId}` };
  }
  const b = bucket(userId);
  if (b.has(serverId)) {
    return { ok: true, tools: b.get(serverId)!.listRoutedTools().map((t) => t.routedName) };
  }
  try {
    const client = await connectPreset(preset);
    b.set(serverId, client);
    return { ok: true, tools: client.listRoutedTools().map((t) => t.routedName) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function unmountServer(userId: string, serverId: string): boolean {
  const b = mounted.get(userId);
  if (!b) return false;
  const client = b.get(serverId);
  if (!client) return false;
  client.close();
  b.delete(serverId);
  return true;
}

export function unmountAll(userId: string): void {
  const b = mounted.get(userId);
  if (!b) return;
  for (const client of b.values()) client.close();
  b.clear();
}

/** 取某个用户的已挂载 Client（供 chat 路由组装组合执行器） */
export function getClients(userId: string): Map<string, McpClient> {
  return bucket(userId);
}

/** 已挂载状态摘要（给前端 UI 展示） */
export function listMounted(userId: string): Array<{ serverId: string; tools: string[] }> {
  const b = mounted.get(userId);
  if (!b) return [];
  return [...b.entries()].map(([serverId, client]) => ({
    serverId,
    tools: client.listRoutedTools().map((t) => t.routedName),
  }));
}
