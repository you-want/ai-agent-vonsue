"use client";

import Image from "next/image";
import type { ChatSession } from "@vonsue/shared";
import {
  ChatIcon,
  DownloadIcon,
  FolderIcon,
  MoreIcon,
  PenIcon,
} from "./icons";
import { SideItem } from "./ui";

export function Sidebar({
  sessions,
  activeId,
  onSelect,
  onNew,
}: {
  sessions: ChatSession[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
}) {
  return (
    <aside className="hidden w-[260px] shrink-0 flex-col border-r border-[#f0f0f0] bg-white md:flex">
      <div className="px-3 pt-3">
        <div className="flex items-center gap-2.5 px-3 py-2">
          <Image
            src="/vonsue-icon.svg"
            alt="望叙"
            width={28}
            height={28}
            priority
          />
          <span className="text-[15px] font-medium">望叙</span>
        </div>

        <nav className="mt-3 space-y-0.5">
          <SideItem icon={<PenIcon />} label="新工作任务" onClick={onNew} />
          <SideItem icon={<ChatIcon />} label="新对话" onClick={onNew} />
          <SideItem icon={<FolderIcon />} label="项目" />
          <SideItem icon={<MoreIcon />} label="更多" trailing />
        </nav>
      </div>

      <div className="mt-5 flex-1 overflow-y-auto px-3">
        {sessions.length > 1 && (
          <p className="px-3 pb-2 text-[11px] text-[#b0b0b0]">最近对话</p>
        )}
        {sessions.map((session) => (
          <button
            key={session.id}
            onClick={() => onSelect(session.id)}
            className={`mb-0.5 w-full truncate rounded-lg px-3 py-2 text-left text-[13px] ${
              session.id === activeId
                ? "bg-[#f5f5f5] text-[#1a1a1a]"
                : "text-[#666] hover:bg-[#fafafa]"
            }`}
          >
            {session.title}
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between border-t border-[#f0f0f0] px-5 py-3 text-[11px] text-[#a0a0a0]">
        <span>关于望叙</span>
        <DownloadIcon />
      </div>
    </aside>
  );
}
