"use client";

import type { ToolCallView } from "@vonsue/shared";

const LABELS: Record<string, string> = {
  calculator: "计算器",
  get_weather: "天气查询",
  search_knowledge: "知识检索",
};

/**
 * 第 3 期：工具调用可视化。
 * 让观众看见 Agent 的"思考痕迹" —— 调了什么工具、传了什么参数、拿到什么结果。
 */
export function ToolCallCard({ call }: { call: ToolCallView }) {
  const label = LABELS[call.name] ?? call.name;
  const args = Object.entries(call.args ?? {})
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join(" · ");

  return (
    <div className="mb-3 overflow-hidden rounded-xl border border-[#e8e4da] bg-[#FCFAF4]">
      <div className="flex items-center gap-2 border-b border-[#eee9dc] bg-[#F7F2E6] px-3 py-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#D9A441] text-[11px] text-white">
          ⚙
        </span>
        <span className="text-[12px] font-medium text-[#8A6A22]">
          调用工具 · {label}
        </span>
        <span className="ml-auto text-[10px] text-[#B49A5C]">
          {call.status === "calling"
            ? "执行中…"
            : call.status === "error"
              ? "失败"
              : "已完成"}
        </span>
      </div>
      <div className="space-y-2 px-3 py-2.5 text-[12px] leading-6 text-[#6b6355]">
        {args && (
          <div className="font-mono text-[11px] text-[#9A8A6B]">参数 {args}</div>
        )}
        {call.result ? (
          <div className="whitespace-pre-wrap text-[#4a4238]">{call.result}</div>
        ) : (
          <div className="flex items-center gap-1 text-[#A89B82]">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#D9A441]" />
            等待工具返回…
          </div>
        )}
      </div>
    </div>
  );
}
