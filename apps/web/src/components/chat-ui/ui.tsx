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

/**
 * 输入框技能行里的入口按钮。
 * 固定不换行、不收缩，长标签在容器里横向滚动，避免被挤压成竖排文字。
 */
export function ToolButton({
  label,
  icon,
  onClick,
  trailing,
}: {
  label: string;
  icon?: React.ReactNode;
  onClick?: () => void;
  trailing?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[12px] text-[#555] transition-colors hover:bg-[#f2f2f2] hover:text-[#1a1a1a]"
    >
      {icon && <span className="text-[#9a8358]">{icon}</span>}
      {label}
      {trailing && (
        <span className="text-[#bbb]">
          <ChevronRightIcon />
        </span>
      )}
    </button>
  );
}

/**
 * 能力开关胶囊：图标 + 「识图开 / 记忆关」文字。
 * 开：浅金底 + 金棕字；关：灰底 + 灰字。状态一眼可辨，且文字绝不换行。
 */
export function ToggleChip({
  icon,
  label,
  active,
  onClick,
  title,
  disabled = false,
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onClick?: () => void;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      disabled={disabled}
      aria-pressed={active}
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[12px] leading-none transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
        active
          ? "bg-[#FBF3E2] text-[#8A6A22] hover:bg-[#F6E8CC]"
          : "bg-[#f4f4f4] text-[#8c8c8c] hover:bg-[#eaeaea]"
      }`}
    >
      <span className={active ? "text-[#B4862A]" : "text-[#aaa]"}>{icon}</span>
      <span className="shrink-0">{label}</span>
    </button>
  );
}
