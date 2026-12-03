"use client";

import { ChevronRightIcon } from "./icons";

/** 侧边栏通用条目 */
export function SideItem({
  icon,
  label,
  onClick,
  trailing,
}: {
  icon: React.ReactNode;
  label: string;
  onClick?: () => void;
  trailing?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] text-[#444] hover:bg-[#f7f7f7]"
    >
      <span className="text-[#666]">{icon}</span>
      <span>{label}</span>
      {trailing && (
        <span className="ml-auto text-[#bbb]">
          <ChevronRightIcon />
        </span>
      )}
    </button>
  );
}

/** 输入框工具条按钮 */
export function ToolButton({
  label,
  onClick,
  trailing,
}: {
  label: string;
  onClick?: () => void;
  trailing?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1 rounded-md px-2 py-1.5 whitespace-nowrap hover:bg-[#f5f5f5]"
    >
      {label}
      {trailing && <ChevronRightIcon />}
    </button>
  );
}
