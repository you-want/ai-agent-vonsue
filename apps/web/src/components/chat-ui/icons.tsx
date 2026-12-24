/** 内联 SVG 图标集合 */

function SvgIcon({
  size = 16,
  strokeWidth = 1.6,
  children,
  filled = false,
}: {
  size?: number;
  strokeWidth?: number;
  children: React.ReactNode;
  filled?: boolean;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke={filled ? "none" : "currentColor"}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

export function PersonaIcon() {
  return (
    <SvgIcon size={13} strokeWidth={1.7}>
      <circle cx="12" cy="8" r="3.2" />
      <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
    </SvgIcon>
  );
}

export function PenIcon() {
  return (
    <SvgIcon size={16}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </SvgIcon>
  );
}

export function ChatIcon() {
  return (
    <SvgIcon size={16}>
      <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-4-.9L3 21l1.9-4.8A8.4 8.4 0 0 1 12 3.1a8.4 8.4 0 0 1 9 8.4Z" />
    </SvgIcon>
  );
}

export function FolderIcon() {
  return (
    <SvgIcon size={16}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
    </SvgIcon>
  );
}

export function MoreIcon() {
  return (
    <SvgIcon size={16} filled>
      <circle cx="5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="19" cy="12" r="1.6" />
    </SvgIcon>
  );
}

export function DownloadIcon() {
  return (
    <SvgIcon size={15}>
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M4 20h16" />
    </SvgIcon>
  );
}

export function PlusIcon() {
  return (
    <SvgIcon size={17} strokeWidth={1.8}>
      <path d="M12 5v14M5 12h14" />
    </SvgIcon>
  );
}

export function ChevronRightIcon() {
  return (
    <SvgIcon size={12} strokeWidth={2}>
      <path d="m9 18 6-6-6-6" />
    </SvgIcon>
  );
}

export function ChevronDownIcon() {
  return (
    <SvgIcon size={12} strokeWidth={2}>
      <path d="m6 9 6 6 6-6" />
    </SvgIcon>
  );
}

export function MicIcon() {
  return (
    <SvgIcon size={17}>
      <rect x="9" y="3" width="6" height="12" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3" />
    </SvgIcon>
  );
}

export function ImageIcon() {
  return (
    <SvgIcon size={17}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9" r="1.5" />
      <path d="m4 17 4.5-4.5 3.5 3.5 3-3L20 17" />
    </SvgIcon>
  );
}

export function CloseIcon() {
  return (
    <SvgIcon size={12} strokeWidth={2}>
      <path d="M6 6l12 12M18 6 6 18" />
    </SvgIcon>
  );
}

export function SpeakerIcon() {
  return (
    <SvgIcon size={14}>
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18 6a9 9 0 0 1 0 12" />
    </SvgIcon>
  );
}

export function SendIcon() {
  return (
    <SvgIcon size={15} strokeWidth={2}>
      <path d="M12 19V5" />
      <path d="m5 12 7-7 7 7" />
    </SvgIcon>
  );
}

/** 识图开关：眼睛 */
export function EyeIcon() {
  return (
    <SvgIcon size={15} strokeWidth={1.6}>
      <path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.4" />
    </SvgIcon>
  );
}

/** 记忆开关：大脑 */
export function BrainIcon() {
  return (
    <SvgIcon size={15} strokeWidth={1.5}>
      <path d="M12 5.5a2.8 2.8 0 0 0-4.8-1.4A2.8 2.8 0 0 0 4.7 9a2.8 2.8 0 0 0 .2 4.3 2.8 2.8 0 0 0 4.1 4.2 2.7 2.7 0 0 0 3 1V5.5Z" />
      <path d="M12 5.5a2.8 2.8 0 0 1 4.8-1.4A2.8 2.8 0 0 1 19.3 9a2.8 2.8 0 0 1-.2 4.3 2.8 2.8 0 0 1-4.1 4.2 2.7 2.7 0 0 1-3 1" />
      <path d="M12 5.5V19" />
    </SvgIcon>
  );
}

/** 工具开关：扳手 */
export function WrenchIcon() {
  return (
    <SvgIcon size={15} strokeWidth={1.6}>
      <path d="M15.5 6.5a4.2 4.2 0 0 0-5.1 5.2L4.6 17.5 7 19.9l5.8-5.8a4.2 4.2 0 0 0 5.2-5.1l-2.7 2.7-2.5-2.5 2.7-2.7Z" />
    </SvgIcon>
  );
}

/** MCP 入口：插头 */
export function PlugIcon() {
  return (
    <SvgIcon size={16} strokeWidth={1.6}>
      <path d="M9 3v5M15 3v5" />
      <path d="M7 8h10v3a5 5 0 0 1-10 0V8Z" />
      <path d="M12 16v5" />
    </SvgIcon>
  );
}

/** 多 Agent 编排入口：一分为二再汇合 */
export function BranchIcon() {
  return (
    <SvgIcon size={16} strokeWidth={1.6}>
      <circle cx="5" cy="12" r="2" />
      <circle cx="19" cy="6" r="2" />
      <circle cx="19" cy="18" r="2" />
      <path d="M7 11.2 17 6.8M7 12.8 17 17.2" />
    </SvgIcon>
  );
}

/** 可观测入口：脉冲波形 */
export function ActivityIcon() {
  return (
    <SvgIcon size={16} strokeWidth={1.6}>
      <path d="M3 12h3.5l2-6 3 12 2.5-6H21" />
    </SvgIcon>
  );
}

/** 技能入口：微光 */
export function SparkleIcon() {
  return (
    <SvgIcon size={14} strokeWidth={1.5}>
      <path d="m12 3 1.5 3.8L17.3 8.3l-3.8 1.5L12 13.6l-1.5-3.8-3.8-1.5 3.8-1.5L12 3Z" />
      <path d="m18.5 14 .8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2Z" />
    </SvgIcon>
  );
}
