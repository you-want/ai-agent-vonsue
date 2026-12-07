export interface ChatMessageView {
  id: string;
  role: "user" | "assistant";
  content: string;
  reasoning?: string;
  createdAt: number;
  /** 第 3 期：本条消息里发生的工具调用。旧 localStorage 数据没有该字段 */
  toolCalls?: import("./tools").ToolCallView[];
}

export interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessageView[];
  createdAt: number;
  updatedAt: number;
  /** 第 2 期：人设预设 id，按会话绑定，方便同一问题用不同人设做 A/B 对比。
   *  可选字段 —— 第 1 期存进 localStorage 的旧会话没有它，读取时回退默认人设。 */
  personaId?: string;
}

const STORAGE_KEY = "vonsue-sessions";

export function createSession(personaId?: string): ChatSession {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    title: "新对话",
    messages: [],
    createdAt: now,
    updatedAt: now,
    ...(personaId ? { personaId } : {}),
  };
}

export function loadSessions(): ChatSession[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatSession[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSessions(sessions: ChatSession[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
}

export function makeId() {
  return crypto.randomUUID();
}
