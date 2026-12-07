"use client";

import Image from "next/image";
import type { ChatMessageView } from "@vonsue/shared";
import { ToolCallCard } from "./ToolCallCard";

/** 单条消息气泡。user 右对齐灰色气泡，assistant 左对齐带头像 + 思考过程 */
export function ChatMessage({
  message,
  thinking,
}: {
  message: ChatMessageView;
  thinking: boolean;
}) {
  const isUser = message.role === "user";
  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[82%] text-[14px] leading-7 ${
          isUser
            ? "rounded-2xl rounded-br-md bg-[#f5f5f5] px-4 py-3"
            : "py-1"
        }`}
      >
        {!isUser && (
          <div className="mb-2 flex items-center gap-2">
            <Image src="/vonsue-icon.svg" alt="望叙" width={24} height={24} />
            <span className="text-[12px] text-[#999]">望叙 Vonsue</span>
          </div>
        )}
        {message.toolCalls?.map((call) => (
          <ToolCallCard key={call.id} call={call} />
        ))}
        {message.reasoning && (
          <details className="mb-3 rounded-lg bg-[#f8f8f8] px-3 py-2 text-[12px] text-[#777]">
            <summary className="cursor-pointer">思考过程</summary>
            <p className="mt-2 leading-6">{message.reasoning}</p>
          </details>
        )}
        <p className="whitespace-pre-wrap">{message.content}</p>
        {!isUser && thinking && (
          <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-[#333]" />
        )}
      </div>
    </div>
  );
}

/** 消息列表（容器层，负责布局与滚动容器外的占位样式） */
export function MessageList({
  messages,
  thinking,
}: {
  messages: ChatMessageView[];
  thinking: boolean;
}) {
  if (messages.length === 0) return null;
  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-6 px-6 py-8">
      {messages.map((message) => (
        <ChatMessage key={message.id} message={message} thinking={thinking} />
      ))}
    </div>
  );
}
