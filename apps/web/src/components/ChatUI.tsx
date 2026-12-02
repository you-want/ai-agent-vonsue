"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  createSession,
  loadSessions,
  makeId,
  saveSessions,
  type ChatMessageView,
  type ChatSession,
} from "@vonsue/shared";
import type { StreamEvent } from "@vonsue/shared";

const RECOMMENDATIONS = {
  对话: [
    "你是谁？",
    "用一句话解释什么是 AI Agent",
    "用一句话介绍望叙 Vonsue",
    "AI Agent 和聊天机器人有什么区别？",
  ],
  工作: [
    "帮我写一份本周工作总结",
    "把这段话改写成正式的邮件",
    "生成一份产品介绍 PPT 大纲",
    "帮我梳理这个项目的亮点",
  ],
};

const SKILLS = ["PPT 生成", "图片生成", "帮我写作", "视频生成", "录音转写"];

export default function ChatUI() {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [enableThinking, setEnableThinking] = useState(false);
  const [mode, setMode] = useState<"对话" | "工作">("对话");
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const activeSession = sessions.find((session) => session.id === activeId);

  useEffect(() => {
    const stored = loadSessions();
    if (stored.length > 0) {
      setSessions(stored);
      setActiveId(stored[0].id);
    } else {
      const first = createSession();
      setSessions([first]);
      setActiveId(first.id);
    }
  }, []);

  useEffect(() => {
    if (sessions.length > 0) saveSessions(sessions);
  }, [sessions]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [activeSession?.messages]);

  const updateActiveMessages = useCallback(
    (updater: (messages: ChatMessageView[]) => ChatMessageView[]) => {
      setSessions((prev) =>
        prev.map((session) =>
          session.id === activeId
            ? {
                ...session,
                messages: updater(session.messages),
                updatedAt: Date.now(),
              }
            : session
        )
      );
    },
    [activeId]
  );

  async function send(text: string) {
    const content = text.trim();
    if (!content || thinking || !activeId) return;

    if (activeSession?.messages.length === 0) {
      setSessions((prev) =>
        prev.map((session) =>
          session.id === activeId
            ? { ...session, title: content.slice(0, 20) }
            : session
        )
      );
    }

    const userMessage: ChatMessageView = {
      id: makeId(),
      role: "user",
      content,
      createdAt: Date.now(),
    };
    const assistantMessage: ChatMessageView = {
      id: makeId(),
      role: "assistant",
      content: "",
      reasoning: "",
      createdAt: Date.now(),
    };

    const history = (activeSession?.messages ?? []).map((message) => ({
      role: message.role,
      content: message.content,
    }));
    const payload = [...history, { role: "user" as const, content }];

    updateActiveMessages((messages) => [
      ...messages,
      userMessage,
      assistantMessage,
    ]);
    setInput("");
    setThinking(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: payload, enableThinking }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        throw new Error(`请求失败 (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";

        for (const chunk of chunks) {
          const dataLine = chunk
            .split("\n")
            .find((line) => line.startsWith("data:"));
          if (!dataLine) continue;

          let event: StreamEvent;
          try {
            event = JSON.parse(dataLine.slice(5).trim()) as StreamEvent;
          } catch {
            continue;
          }

          if (event.type === "delta") {
            updateActiveMessages((messages) =>
              messages.map((message) =>
                message.id === assistantMessage.id
                  ? { ...message, content: message.content + event.text }
                  : message
              )
            );
          } else if (event.type === "reasoning") {
            updateActiveMessages((messages) =>
              messages.map((message) =>
                message.id === assistantMessage.id
                  ? {
                      ...message,
                      reasoning: (message.reasoning ?? "") + event.text,
                    }
                  : message
              )
            );
          } else if (event.type === "error") {
            updateActiveMessages((messages) =>
              messages.map((message) =>
                message.id === assistantMessage.id
                  ? { ...message, content: `出错：${event.message}` }
                  : message
              )
            );
          }
        }
      }
    } catch (error) {
      if ((error as Error).name !== "AbortError") {
        updateActiveMessages((messages) =>
          messages.map((message) =>
            message.id === assistantMessage.id
              ? { ...message, content: `连接中断：${(error as Error).message}` }
              : message
          )
        );
      }
    } finally {
      setThinking(false);
      abortRef.current = null;
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  function newSession() {
    const session = createSession();
    setSessions((prev) => [session, ...prev]);
    setActiveId(session.id);
  }

  const messages = activeSession?.messages ?? [];
  const recommendations = RECOMMENDATIONS[mode];

  return (
    <div className="flex h-dvh bg-white text-[#1a1a1a]">
      {/* 左侧边栏 */}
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
            <SideItem icon={<PenIcon />} label="新工作任务" onClick={newSession} />
            <SideItem icon={<ChatIcon />} label="新对话" onClick={newSession} />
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
              onClick={() => setActiveId(session.id)}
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

      {/* 主内容区 */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-end gap-5 px-6">
          <button className="text-[13px] text-[#333] hover:text-black">
            下载电脑版
          </button>
          <button className="rounded-full bg-[#111] px-5 py-1.5 text-[13px] text-white hover:bg-black">
            登录
          </button>
        </header>

        <div ref={scrollRef} className="flex-1 overflow-y-auto">
          {messages.length === 0 ? (
            <div className="mx-auto max-w-[860px] px-6 pt-[20vh]">
              <h1 className="text-center text-[26px] font-semibold tracking-tight">
                有什么我能帮你的吗？
              </h1>

              <div className="mt-6 flex justify-center">
                <div className="flex rounded-full bg-[#f5f5f5] p-1">
                  {(["对话", "工作"] as const).map((item) => (
                    <button
                      key={item}
                      onClick={() => setMode(item)}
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
                      onClick={() => void send(item)}
                      className="rounded-[10px] border border-[#ebebeb] bg-white px-4 py-2.5 text-left text-[13px] text-[#444] transition hover:border-[#d5d5d5] hover:bg-[#fafafa]"
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="mx-auto flex max-w-[760px] flex-col gap-6 px-6 py-8">
              {messages.map((message) => (
                <div
                  key={message.id}
                  className={`flex ${
                    message.role === "user" ? "justify-end" : "justify-start"
                  }`}
                >
                  <div
                    className={`max-w-[82%] text-[14px] leading-7 ${
                      message.role === "user"
                        ? "rounded-2xl rounded-br-md bg-[#f5f5f5] px-4 py-3"
                        : "py-1"
                    }`}
                  >
                    {message.role === "assistant" && (
                      <div className="mb-2 flex items-center gap-2">
                        <Image
                          src="/vonsue-icon.svg"
                          alt="望叙"
                          width={24}
                          height={24}
                        />
                        <span className="text-[12px] text-[#999]">望叙 Vonsue</span>
                      </div>
                    )}
                    {message.reasoning && (
                      <details className="mb-3 rounded-lg bg-[#f8f8f8] px-3 py-2 text-[12px] text-[#777]">
                        <summary className="cursor-pointer">思考过程</summary>
                        <p className="mt-2 leading-6">{message.reasoning}</p>
                      </details>
                    )}
                    <p className="whitespace-pre-wrap">{message.content}</p>
                    {message.role === "assistant" && thinking && (
                      <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-[#333]" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 输入框 */}
        <div className="shrink-0 px-6 pb-5 pt-2">
          <div className="mx-auto max-w-[860px] rounded-[20px] border border-[#e8e8e8] bg-white px-4 pb-3 pt-3 shadow-[0_2px_14px_rgba(0,0,0,0.04)] focus-within:border-[#d0d0d0]">
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send(input);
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
                  onClick={() => setInput(`帮我${skill}：`)}
                />
              ))}
              <ToolButton label="更多技能" trailing />

              <div className="ml-auto flex items-center gap-2">
                <button
                  onClick={() => setEnableThinking((value) => !value)}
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
                    onClick={stop}
                    className="rounded-full bg-[#111] px-4 py-1.5 text-[12px] text-white"
                  >
                    停止
                  </button>
                ) : (
                  <button
                    onClick={() => void send(input)}
                    disabled={!input.trim()}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[#111] text-white disabled:bg-[#e5e5e5]"
                  >
                    <SendIcon />
                  </button>
                )}
              </div>
            </div>
          </div>

          <p className="mt-2 text-center text-[10px] text-[#bbb]">
            内容由 AI 生成，仅供参考 · 望察万象，叙明所知
          </p>
        </div>
      </main>
    </div>
  );
}

function SideItem({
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

function ToolButton({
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

/* --- 内联 SVG 图标 --- */

function PenIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function ChatIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-4-.9L3 21l1.9-4.8A8.4 8.4 0 0 1 12 3.1a8.4 8.4 0 0 1 9 8.4Z" />
    </svg>
  );
}

function FolderIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
    </svg>
  );
}

function MoreIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <circle cx="5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="19" cy="12" r="1.6" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M4 20h16" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

function ChevronDownIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="3" width="6" height="12" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 19V5" />
      <path d="m5 12 7-7 7 7" />
    </svg>
  );
}
