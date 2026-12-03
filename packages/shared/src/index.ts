/**
 * @vonsue/shared — 望叙多端共享层
 *
 * Web / 桌面 / 手机端都从这里导入类型、Provider 抽象和会话模型。
 * 这一层不依赖任何框架，只依赖浏览器与 Node 都有的标准 API（fetch / ReadableStream / localStorage）。
 */

export {
  getProvider,
  createMockProvider,
  createOpenAICompatibleProvider,
} from "./providers/index";
export type {
  ChatMessage,
  ChatProvider,
  Role,
  StreamEvent,
  StreamOptions,
  Usage,
} from "./providers/types";

export type { ChatMessageView, ChatSession } from "./chat";
export {
  createSession,
  loadSessions,
  saveSessions,
  makeId,
} from "./chat";

// 第 2 期：人设预设与 System Prompt（服务端注入、前端只传预设 id）
export {
  PERSONA_PRESETS,
  DEFAULT_PERSONA_ID,
  USER_INPUT_OPEN,
  USER_INPUT_CLOSE,
  RUNTIME_GUARD,
  getPersonaPreset,
  listPersonaSummaries,
  buildSystemPrompt,
  sanitizeMessages,
  wrapUserInput,
  unwrapUserInput,
  detectInjection,
} from "./personas";
export type {
  PersonaPreset,
  PersonaSections,
  PersonaSummary,
} from "./personas";
