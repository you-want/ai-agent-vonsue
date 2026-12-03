"use client";

import { MODES, RECOMMENDATIONS, type ChatMode } from "./constants";

/** 无会话消息时的「推荐 + 模式切换」空态 */
export function EmptyState({
  mode,
  onModeChange,
  onSend,
}: {
  mode: ChatMode;
  onModeChange: (mode: ChatMode) => void;
  onSend: (text: string) => void;
}) {
  const recommendations = RECOMMENDATIONS[mode];
  return (
    <div className="mx-auto max-w-[860px] px-6 pt-[20vh]">
      <h1 className="text-center text-[26px] font-semibold tracking-tight">
        有什么我能帮你的吗？
      </h1>

      <div className="mt-6 flex justify-center">
        <div className="flex rounded-full bg-[#f5f5f5] p-1">
          {MODES.map((item) => (
            <button
              key={item}
              onClick={() => onModeChange(item)}
              className={`min-w-[76px] rounded-full px-5 py-1.5 text-[13px] transition ${
                mode === item
                  ? "bg-white text-[#1a1a1a] shadow-sm"
                  : "text-[#888]"
              }`}
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-14">
        <p className="mb-3 text-[12px] text-[#aaa]">为你推荐</p>
        <div className="flex flex-col items-start gap-2.5">
          {recommendations.map((item) => (
            <button
              key={item}
              onClick={() => onSend(item)}
              className="rounded-[10px] border border-[#ebebeb] bg-white px-4 py-2.5 text-left text-[13px] text-[#444] transition hover:border-[#d5d5d5] hover:bg-[#fafafa]"
            >
              {item}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
