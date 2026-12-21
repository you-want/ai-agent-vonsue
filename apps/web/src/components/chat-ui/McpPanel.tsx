"use client";

import { useCallback, useEffect, useState } from "react";

interface ServerSummary {
  id: string;
  name: string;
  description: string;
}

interface MountedServer {
  serverId: string;
  tools: string[];
}

/**
 * 第 6 期 · MCP 面板
 *
 * 前端只做两件事：从 /api/mcp 拿白名单 Server 列表、点挂载/卸载。
 * 命令、URL、工具定义全在服务端；前端一个字都碰不到。
 */
export function McpPanel({
  open,
  onClose,
  userId,
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
}) {
  const [available, setAvailable] = useState<ServerSummary[]>([]);
  const [mounted, setMounted] = useState<MountedServer[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/mcp?userId=${encodeURIComponent(userId)}`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        available: ServerSummary[];
        mounted: MountedServer[];
      };
      setAvailable(data.available);
      setMounted(data.mounted);
    } catch {
      // 面板是辅助功能，失败不打断对话
    }
  }, [userId]);

  useEffect(() => {
    if (!open) return;
    const handle = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(handle);
  }, [open, refresh]);

  async function toggle(serverId: string, isMounted: boolean) {
    setBusy(serverId);
    setError("");
    try {
      const res = await fetch("/api/mcp", {
        method: isMounted ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, serverId }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "操作失败");
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  if (!open) return null;

  const mountedIds = new Set(mounted.map((m) => m.serverId));

  return (
    <div className="absolute bottom-[calc(100%+8px)] left-0 z-30 w-[min(560px,calc(100vw-32px))] rounded-xl border border-[#e8e8e8] bg-white p-4 shadow-[0_10px_40px_rgba(0,0,0,0.12)]">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="text-[14px] font-medium">MCP · 第 6 期</h3>
          <p className="mt-0.5 text-[11px] text-[#999]">
            挂载外部 Server，望叙的工具清单会实时增加
          </p>
        </div>
        <button onClick={onClose} className="text-[18px] leading-none text-[#999] hover:text-black">
          ×
        </button>
      </div>

      <div className="space-y-2">
        {available.length === 0 && (
          <p className="text-[12px] text-[#bbb]">服务端没有配置任何白名单 Server。</p>
        )}
        {available.map((server) => {
          const isMounted = mountedIds.has(server.id);
          const tools = mounted.find((m) => m.serverId === server.id)?.tools ?? [];
          return (
            <div
              key={server.id}
              className="rounded-lg border border-[#eee] bg-[#fcfcfc] px-3 py-2.5"
            >
              <div className="flex items-center gap-2">
                <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${isMounted ? "bg-[#D9A441]" : "bg-[#ccc]"}`} />
                <span className="text-[13px] font-medium">{server.name}</span>
                <button
                  onClick={() => void toggle(server.id, isMounted)}
                  disabled={busy === server.id}
                  className="ml-auto shrink-0 rounded-full border border-[#e0e0e0] px-3 py-1 text-[11px] text-[#555] hover:bg-white disabled:opacity-50"
                >
                  {busy === server.id ? "…" : isMounted ? "卸载" : "挂载"}
                </button>
              </div>
              <p className="mt-1 pl-4 text-[11px] leading-4 text-[#999]">{server.description}</p>
              {isMounted && tools.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1 pl-4">
                  {tools.map((tool) => (
                    <span
                      key={tool}
                      className="rounded bg-[#FBF3E2] px-1.5 py-0.5 text-[10px] text-[#8A6A22]"
                    >
                      {tool}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {error && <p className="text-[11px] text-[#c0392b]">{error}</p>}
      </div>

      <p className="mt-3 border-t border-[#f0f0f0] pt-2 text-[10px] leading-4 text-[#aaa]">
        挂载后，试试问「现在几点」或「读一下 note.txt」。外部工具的描述会进提示词，
        服务端已做注入检测；命令与 URL 只存在服务端，前端无法指定。
      </p>
    </div>
  );
}
