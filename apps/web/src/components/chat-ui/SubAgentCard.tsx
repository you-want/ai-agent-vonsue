"use client";

import type { SubAgentTaskView } from "@vonsue/shared";

/**
 * 第 7 期：子 Agent 任务可视化。
 * 让观众看见主 Agent 把任务拆给了谁、目标是什么、是否并行、用了什么工具。
 */
export function SubAgentCard({ task }: { task: SubAgentTaskView }) {
  const statusText =
    task.status === "running"
      ? "执行中…"
      : task.status === "error"
        ? "未完成"
        : "已完成";

  return (
    <div className="mb-3 overflow-hidden rounded-xl border border-[#dce6e3] bg-[#F6FAF9]">
      <div className="flex items-center gap-2 border-b border-[#e2ece9] bg-[#EAF2F0] px-3 py-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#2E5A5A] text-[11px] text-white">
          ◇
        </span>
        <span className="text-[12px] font-medium text-[#2E5A5A]">
          子 Agent · {task.roleLabel}
          <span className="ml-1 font-mono text-[10px] text-[#6D8C8A]">
            {task.role}
          </span>
        </span>
        {task.parallel && (
          <span className="rounded-full bg-[#D9A441]/15 px-1.5 py-0.5 text-[10px] text-[#8A6A22]">
            并行
          </span>
        )}
        <span className="ml-auto text-[10px] text-[#6D8C8A]">
          {statusText}
          {task.elapsedMs !== undefined ? ` · ${(task.elapsedMs / 1000).toFixed(1)}s` : ""}
        </span>
      </div>
      <div className="space-y-2 px-3 py-2.5 text-[12px] leading-6 text-[#4a5c59]">
        <div className="text-[11px] text-[#6D8C8A]">目标：{task.goal}</div>
        {task.toolsUsed && task.toolsUsed.length > 0 && (
          <div className="font-mono text-[11px] text-[#8A6A22]">
            使用工具：{task.toolsUsed.join(" · ")}
          </div>
        )}
        {task.content ? (
          <div className="whitespace-pre-wrap text-[#334845]">{task.content}</div>
        ) : (
          <div className="flex items-center gap-1 text-[#7C9693]">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#2E5A5A]" />
            独立上下文运行中…
          </div>
        )}
      </div>
    </div>
  );
}
