/** 第 7 期：子 Agent 任务在消息气泡里的视图 */
export interface SubAgentTaskView {
  id: string;
  role: string;
  roleLabel: string;
  goal: string;
  parallel: boolean;
  status: "running" | "done" | "error";
  content?: string;
  elapsedMs?: number;
  toolsUsed?: string[];
}

export interface ChatMessageView {
  id: string;
  role: "user" | "assistant";
  content: string;
  reasoning?: string;
  createdAt: number;
  /** 第 3 期：本条消息里发生的工具调用。旧 localStorage 数据没有该字段 */
  toolCalls?: import("./tools").ToolCallView[];
  /** 第 5 期：用户消息里的图片缩略图。旧 localStorage 数据没有该字段 */
  attachments?: import("./providers/types").ImageAttachment[];
  /** 第 7 期：本条消息里派发的子 Agent 任务。旧 localStorage 数据没有该字段 */
  subAgents?: SubAgentTaskView[];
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
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
  } catch (error) {
    // 第 5 期：图片会撑大 localStorage。存不下时退回只保留会话骨架，
    // 至少不让整个页面因为 QuotaExceededError 崩掉。
    const isQuota =
      error instanceof DOMException &&
      (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED");
    if (!isQuota) throw error;
    const slim = sessions.map((session) => ({
      ...session,
      messages: session.messages.map(({ attachments: _attachments, ...message }) => message),
    }));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
  }
}

export function makeId() {
  return crypto.randomUUID();
}
