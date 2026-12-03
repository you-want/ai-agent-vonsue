"use client";

import {
  ChevronDownIcon,
  MicIcon,
  PlusIcon,
  SendIcon,
} from "./icons";
import { SKILLS } from "./constants";
import { ToolButton } from "./ui";

export function ChatInput({
  input,
  onInputChange,
  onSend,
  thinking,
  onStop,
  enableThinking,
  onToggleThinking,
}: {
  input: string;
  onInputChange: (value: string) => void;
  onSend: (text: string) => void;
  thinking: boolean;
  onStop: () => void;
  enableThinking: boolean;
  onToggleThinking: () => void;
}) {
  return (
    <div className="mx-auto max-w-[860px] rounded-[20px] border border-[#e8e8e8] bg-white px-4 pb-3 pt-3 shadow-[0_2px_14px_rgba(0,0,0,0.04)] focus-within:border-[#d0d0d0]">
      <textarea
        value={input}
        onChange={(event) => onInputChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            onSend(input);
          }
        }}
        rows={2}
        placeholder="发消息..."
        className="min-h-[52px] w-full resize-none bg-transparent px-1 text-[14px] leading-6 outline-none placeholder:text-[#bbb]"
      />

      <div className="flex items-center gap-1 text-[12px] text-[#555]">
        <button
          title="添加附件（第 4 期实现）"
          className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[#f5f5f5]"
        >
          <PlusIcon />
        </button>
        <ToolButton label="对话" trailing />
        <ToolButton label="项目" trailing />
        {SKILLS.map((skill) => (
          <ToolButton
            key={skill}
            label={skill}
            onClick={() => onInputChange(`帮我${skill}：`)}
          />
        ))}
        <ToolButton label="更多技能" trailing />

        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={onToggleThinking}
            title="切换快速 / 深度思考模式"
            className="flex items-center gap-1 rounded-md px-2 py-1 hover:bg-[#f5f5f5]"
          >
            {enableThinking ? "深度思考" : "快速"}
            <ChevronDownIcon />
          </button>
          <button
            title="语音输入（第 5 期实现）"
            className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[#f5f5f5]"
          >
            <MicIcon />
          </button>
          {thinking ? (
            <button
              onClick={onStop}
              className="rounded-full bg-[#111] px-4 py-1.5 text-[12px] text-white"
            >
              停止
            </button>
          ) : (
            <button
              onClick={() => onSend(input)}
              disabled={!input.trim()}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#111] text-white disabled:bg-[#e5e5e5]"
            >
              <SendIcon />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
