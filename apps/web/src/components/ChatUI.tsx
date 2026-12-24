"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  createSession,
  getPersonaPreset,
  loadSessions,
  makeId,
  saveSessions,
  DEFAULT_PERSONA_ID,
  DEFAULT_TOOLS_ENABLED,
  type ChatMessageView,
  type ChatSession,
  type CitationView,
  type ImageAttachment,
  type Span,
  type StreamEvent,
  type TraceMetrics,
} from "@vonsue/shared";
import { Sidebar } from "./chat-ui/Sidebar";
import { PersonaSelector } from "./chat-ui/PersonaSelector";
import { EmptyState } from "./chat-ui/EmptyState";
import { MessageList } from "./chat-ui/MessageList";
import { ChatInput } from "./chat-ui/ChatInput";
import { KnowledgePanel, CitationList } from "./chat-ui/KnowledgePanel";
import { McpPanel } from "./chat-ui/McpPanel";
import { TracePanel } from "./chat-ui/TracePanel";
import type { ChatMode } from "./chat-ui/constants";

export default function ChatUI() {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [enableThinking, setEnableThinking] = useState(false);
  const [enableTools, setEnableTools] = useState(DEFAULT_TOOLS_ENABLED);
  // 第 7 期：默认关闭，保证前六期行为不变；工具关闭时协作自动失效
  const [enableDelegation, setEnableDelegation] = useState(false);
  const [enableMemory, setEnableMemory] = useState(true);
  // 第 5 期：识图开关与待发送图片。图片先存在内存里，发送后随消息一起进 localStorage
  const [enableVision, setEnableVision] = useState(true);
  const [attachments, setAttachments] = useState<ImageAttachment[]>([]);
  const [mode, setMode] = useState<ChatMode>("对话");
  const [personaOpen, setPersonaOpen] = useState(false);
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  // 第 8 期：实时 trace 瀑布图数据
  const [traceOpen, setTraceOpen] = useState(false);
  const [traceId, setTraceId] = useState("");
  const [traceSpans, setTraceSpans] = useState<Span[]>([]);
  const [traceMetrics, setTraceMetrics] = useState<TraceMetrics | undefined>();
  const [guardNotice, setGuardNotice] = useState(false);
  // 第 4 期：userId 是记忆隔离键，存在 localStorage（这一期还没登录系统）
  const [userId, setUserId] = useState("");
  const [citations, setCitations] = useState<CitationView[]>([]);
  const [memoryNotice, setMemoryNotice] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const activeSession = sessions.find((session) => session.id === activeId);
  // 人设按会话绑定；第 1 期存下的旧会话没有该字段，回退到默认人设
  const currentPersonaId = activeSession?.personaId ?? DEFAULT_PERSONA_ID;
  const currentPreset = getPersonaPreset(currentPersonaId);

  useEffect(() => {
    const KEY = "vonsue-user-id";
    let id = window.localStorage.getItem(KEY);
    if (!id) {
      id = crypto.randomUUID();
      window.localStorage.setItem(KEY, id);
    }
    setUserId(id);
  }, []);

  useEffect(() => {
    const stored = loadSessions();
    if (stored.length > 0) {
      setSessions(stored);
      setActiveId(stored[0].id);
    } else {
      const first = createSession(DEFAULT_PERSONA_ID);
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

  useEffect(() => {
    setPersonaOpen(false);
    setGuardNotice(false);
    setMcpOpen(false);
  }, [activeId]);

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
    const typed = text.trim();
    const images = [...attachments];
    // 只发图片也允许：默认补一句问法，模型才知道要做什么
    const content = typed || (images.length > 0 ? "请描述这张图片" : "");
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
      ...(images.length > 0 ? { attachments: images } : {}),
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
      ...(message.role === "user" && message.attachments?.length
        ? { attachments: message.attachments }
        : {}),
    }));
    const payload = [
      ...history,
      {
        role: "user" as const,
        content,
        ...(images.length > 0 ? { attachments: images } : {}),
      },
    ];

    updateActiveMessages((messages) => [
      ...messages,
      userMessage,
      assistantMessage,
    ]);
    setInput("");
    setAttachments([]);
    setThinking(true);
      setGuardNotice(false);
      setCitations([]);
      setMemoryNotice("");

      const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // 前端只传预设 id；System Prompt 全文由服务端生成
        body: JSON.stringify({
          messages: payload,
          enableThinking,
          personaId: currentPersonaId,
          enableTools,
          enableVision,
          enableDelegation: enableTools && enableDelegation,
          sessionId: activeId,
          userId,
          enableMemory,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let detail = `请求失败 (${response.status})`;
        try {
          const data = (await response.json()) as { error?: string };
          if (data.error) detail = data.error;
        } catch {
          // 响应不是 JSON，保留状态码信息
        }
        throw new Error(detail);
      }
      if (!response.body) {
        throw new Error("响应没有内容");
      }

      // 服务端把「是否命中提示词注入检测」放在响应头里
      setGuardNotice(response.headers.get("X-Prompt-Guard") === "1");
      setTraceId(response.headers.get("X-Vonsue-Trace-Id") ?? "");
      setTraceSpans([]);
      setTraceMetrics(undefined);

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
          } else if (event.type === "tool_call") {
            // 模型说"我要调工具" → 先在气泡里显示调用中
            updateActiveMessages((messages) =>
              messages.map((message) =>
                message.id === assistantMessage.id
                  ? {
                      ...message,
                      toolCalls: [
                        ...(message.toolCalls ?? []),
                        {
                          id: event.call.id,
                          name: event.call.name,
                          args: event.call.arguments,
                          status: "calling" as const,
                        },
                      ],
                    }
                  : message
              )
            );
          } else if (event.type === "tool_result") {
            // 服务端执行完并回填 → 更新对应卡片
            updateActiveMessages((messages) =>
              messages.map((message) =>
                message.id === assistantMessage.id
                  ? {
                      ...message,
                      toolCalls: (message.toolCalls ?? []).map((call) =>
                        call.id === event.result.callId
                          ? {
                              ...call,
                              result: event.result.content,
                              ok: event.result.ok,
                              status: event.result.ok ? ("done" as const) : ("error" as const),
                            }
                          : call
                      ),
                    }
                  : message
              )
            );
          } else if (event.type === "subagent_start") {
            // 第 7 期：主 Agent 派发子任务 → 先显示执行中卡片
            updateActiveMessages((messages) =>
              messages.map((message) =>
                message.id === assistantMessage.id
                  ? {
                      ...message,
                      subAgents: [
                        ...(message.subAgents ?? []),
                        {
                          id: event.task.id,
                          role: event.task.role,
                          roleLabel: event.task.roleLabel,
                          goal: event.task.goal,
                          parallel: event.task.parallel,
                          status: "running" as const,
                        },
                      ],
                    }
                  : message
              )
            );
          } else if (event.type === "subagent_done") {
            // 第 7 期：子 Agent 完成 → 更新卡片，结果同时作为 tool 回填给主 Agent
            updateActiveMessages((messages) =>
              messages.map((message) =>
                message.id === assistantMessage.id
                  ? {
                      ...message,
                      subAgents: (message.subAgents ?? []).map((task) =>
                        task.id === event.task.id
                          ? {
                              ...task,
                              status: event.task.ok ? ("done" as const) : ("error" as const),
                              content: event.task.content,
                              elapsedMs: event.task.elapsedMs,
                              toolsUsed: event.task.toolsUsed,
                            }
                          : task
                      ),
                    }
                  : message
              )
            );
          } else if (event.type === "citation") {
            // 第 4 期：检索命中的片段，展示来源卡片
            setCitations(event.citations);
          } else if (event.type === "memory") {
            // 第 4 期：透明展示本轮实际注入了哪些记忆
            const parts: string[] = [];
            if (event.summaryUsed) parts.push("历史摘要");
            if (event.profileUsed) parts.push("用户画像");
            if (event.chunksUsed > 0) parts.push(`知识库 ${event.chunksUsed} 条`);
            setMemoryNotice(parts.length > 0 ? `本轮已注入：${parts.join(" · ")}` : "本轮未命中记忆");
          } else if (event.type === "trace") {
            // 第 8 期：span 结束即追加到瀑布图，按 id 去重
            setTraceSpans((prev) =>
              prev.some((span) => span.id === event.span.id)
                ? prev
                : [...prev, event.span]
            );
          } else if (event.type === "trace_summary") {
            setTraceId(event.traceId);
            setTraceMetrics(event.metrics);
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
    // 新会话继承当前人设：想做 A/B，就「新建会话 → 换人设 → 问同一个问题」
    const session = createSession(currentPersonaId);
    setSessions((prev) => [session, ...prev]);
    setActiveId(session.id);
  }

  function selectPersona(id: string) {
    setPersonaOpen(false);
    setSessions((prev) =>
      prev.map((session) =>
        session.id === activeId ? { ...session, personaId: id } : session
      )
    );
  }

  const messages = activeSession?.messages ?? [];

  return (
    <div className="flex h-dvh bg-white text-[#1a1a1a]">
      <Sidebar
        sessions={sessions}
        activeId={activeId}
        onSelect={setActiveId}
        onNew={newSession}
      />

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
            <EmptyState
              mode={mode}
              onModeChange={setMode}
              onSend={(text) => void send(text)}
            />
          ) : (
            <MessageList messages={messages} thinking={thinking} />
          )}
          {citations.length > 0 && (
            <div className="mx-auto max-w-[760px] px-6 pb-4">
              <CitationList citations={citations} />
            </div>
          )}
        </div>

        <div className="relative shrink-0 px-6 pb-5 pt-2">
          <div className="mx-auto max-w-[860px]">
            <KnowledgePanel
              open={knowledgeOpen}
              onClose={() => setKnowledgeOpen(false)}
            />
            <McpPanel
              open={mcpOpen}
              onClose={() => setMcpOpen(false)}
              userId={userId}
            />
            <TracePanel
              open={traceOpen}
              onClose={() => setTraceOpen(false)}
              userId={userId}
              currentTraceId={traceId}
              currentSpans={traceSpans}
              currentMetrics={traceMetrics}
            />
            <PersonaSelector
              currentPersonaId={currentPersonaId}
              currentPreset={currentPreset}
              open={personaOpen}
              onToggle={() => setPersonaOpen((value) => !value)}
              onSelect={selectPersona}
            />

            {(guardNotice || memoryNotice) && (
              <div className="mb-2 flex flex-wrap gap-2">
                {guardNotice && (
                  <span className="rounded-md bg-[#FFF6E5] px-2 py-1 text-[11px] text-[#A9761B]">
                    ⚠️ 检测到疑似提示词注入，服务端已加固
                  </span>
                )}
                {memoryNotice && (
                  <span className="rounded-md bg-[#F1F6F2] px-2 py-1 text-[11px] text-[#4A7C59]">
                    {memoryNotice}
                  </span>
                )}
              </div>
            )}

            <ChatInput
              input={input}
              onInputChange={setInput}
              onSend={(text) => void send(text)}
              thinking={thinking}
              onStop={stop}
              enableThinking={enableThinking}
              onToggleThinking={() =>
                setEnableThinking((value) => !value)
              }
              enableTools={enableTools}
              onToggleTools={() => {
                setEnableTools((value) => {
                  if (!value) setEnableDelegation(false);
                  return !value;
                });
              }}
              enableDelegation={enableDelegation}
              onToggleDelegation={() => setEnableDelegation((value) => !value)}
              enableMemory={enableMemory}
              onToggleMemory={() => setEnableMemory((value) => !value)}
              enableVision={enableVision}
              onToggleVision={() => setEnableVision((value) => !value)}
              attachments={attachments}
              onAttachmentsChange={setAttachments}
              knowledgeOpen={knowledgeOpen}
              onToggleKnowledge={() => setKnowledgeOpen((value) => !value)}
              mcpOpen={mcpOpen}
              onToggleMcp={() => setMcpOpen((value) => !value)}
              traceOpen={traceOpen}
              onToggleTrace={() => setTraceOpen((value) => !value)}
            />

            <p className="mt-2 text-center text-[10px] text-[#bbb]">
              内容由 AI 生成，仅供参考 · 望察万象，叙明所知
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
