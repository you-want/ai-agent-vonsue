"use client";

import { useState } from "react";
import Image from "next/image";
import { formatImageSize, type ChatMessageView } from "@vonsue/shared";
import { speak } from "../../lib/speech";
import { SpeakerIcon } from "./icons";
import { ToolCallCard } from "./ToolCallCard";
import { SubAgentCard } from "./SubAgentCard";

/** 单条消息气泡。user 右对齐灰色气泡，assistant 左对齐带头像 + 思考过程 */
export function ChatMessage({
  message,
  thinking,
}: {
  message: ChatMessageView;
  thinking: boolean;
}) {
  const isUser = message.role === "user";
  const [speakError, setSpeakError] = useState("");

  function handleSpeak() {
    if (!speak(message.content)) {
      setSpeakError("当前浏览器不支持朗读");
      return;
    }
    setSpeakError("");
  }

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

        {message.attachments && message.attachments.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {message.attachments.map((attachment, index) => (
              <div
                key={`${attachment.name}-${index}`}
                className="relative h-24 w-32 overflow-hidden rounded-lg border border-[#e5e5e5]"
                title={`${attachment.name || "图片"} · ${formatImageSize(attachment.size)}`}
              >
                <Image
                  src={attachment.dataUrl}
                  alt={attachment.name || "用户上传的图片"}
                  width={128}
                  height={96}
                  unoptimized
                  className="h-full w-full object-cover"
                />
              </div>
            ))}
          </div>
        )}

        {message.subAgents?.map((task) => (
          <SubAgentCard key={task.id} task={task} />
        ))}
        {message.toolCalls?.map((call) => (
          <ToolCallCard key={call.id} call={call} />
        ))}
        {message.reasoning && (
          <details className="mb-3 rounded-lg bg-[#f8f8f8] px-3 py-2 text-[12px] text-[#777]">
            <summary className="cursor-pointer">思考过程</summary>
            <p className="mt-2 leading-6">{message.reasoning}</p>
          </details>
        )}
        {message.content && <p className="whitespace-pre-wrap">{message.content}</p>}
        {!isUser && message.content && !thinking && (
          <button
            onClick={handleSpeak}
            title="用浏览器朗读这段回答"
            className="mt-2 flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-[#888] hover:bg-[#f5f5f5]"
          >
            <SpeakerIcon />
            朗读
          </button>
        )}
        {speakError && <p className="mt-1 text-[11px] text-[#B4553D]">{speakError}</p>}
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
