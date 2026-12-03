"use client";

import { useEffect, useRef } from "react";
import { PERSONAS } from "./constants";
import { ChevronDownIcon, PersonaIcon } from "./icons";
import type { PersonaSummary } from "@vonsue/shared";

export function PersonaSelector({
  currentPersonaId,
  currentPreset,
  open,
  onToggle,
  onSelect,
}: {
  currentPersonaId: string;
  currentPreset: PersonaSummary | undefined;
  open: boolean;
  onToggle: () => void;
  onSelect: (id: string) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);

  // 点击外部关闭面板
  useEffect(() => {
    if (!open) return;
    const handler = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        onToggle();
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open, onToggle]);

  return (
    <div ref={rootRef} className="relative">
      <div className="mb-2 flex items-center gap-2">
        <button
          onClick={onToggle}
          title="切换人设预设（System Prompt 由服务端注入）"
          className="flex items-center gap-1.5 rounded-full border border-[#e8e8e8] bg-white px-3 py-1 text-[12px] text-[#444] transition hover:border-[#d0d0d0]"
        >
          <PersonaIcon />
          <span className="font-medium">
            {currentPreset?.name ?? "望叙 · 标准"}
          </span>
          <span className="rounded bg-[#f2f2f2] px-1.5 py-0.5 text-[10px] text-[#888]">
            {currentPreset?.version ?? "v2"}
          </span>
          <ChevronDownIcon />
        </button>
        <span className="text-[11px] text-[#bbb]">
          System Prompt 由服务端注入 · 第 2 期
        </span>
      </div>

      {open && (
        <div className="absolute bottom-full left-0 z-30 mb-2 w-[350px] rounded-xl border border-[#e8e8e8] bg-white p-2 shadow-[0_8px_30px_rgba(0,0,0,0.12)]">
          <p className="px-2 pb-1.5 pt-1 text-[11px] text-[#aaa]">
            选择人设预设
          </p>
          {PERSONAS.map((preset) => (
            <button
              key={preset.id}
              onClick={() => onSelect(preset.id)}
              className={`mb-0.5 flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left transition hover:bg-[#f7f7f7] ${
                preset.id === currentPersonaId ? "bg-[#f5f5f5]" : ""
              }`}
            >
              <span className="mt-0.5 text-[11px] text-[#c9a227]">
                {preset.id === currentPersonaId ? "●" : "○"}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="text-[13px] font-medium text-[#333]">
                    {preset.name}
                  </span>
                  <span className="rounded bg-[#f0f0f0] px-1.5 py-0.5 text-[10px] text-[#888]">
                    {preset.version}
                  </span>
                  {!preset.structured && (
                    <span className="rounded bg-[#FFF6E5] px-1.5 py-0.5 text-[10px] text-[#A9761B]">
                      对照版
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block text-[11px] leading-4 text-[#999]">
                  {preset.tagline}
                </span>
              </span>
            </button>
          ))}
          <p className="mt-1 border-t border-[#f0f0f0] px-2 pt-2 text-[11px] leading-4 text-[#aaa]">
            人设按会话绑定，切换只影响后续消息：System Prompt 每次请求由服务端注入。
            想对比 A/B，新建会话换一个版本，问同一个问题即可。
          </p>
        </div>
      )}
    </div>
  );
}
