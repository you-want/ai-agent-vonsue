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
  ImageAttachment,
  Role,
  StreamEvent,
  StreamOptions,
  Usage,
} from "./providers/types";

// 第 5 期：多模态附件约定（前端压缩 / 服务端校验共用）
export {
  IMAGE_MIME_TYPES,
  MAX_IMAGES_PER_MESSAGE,
  MAX_IMAGE_BYTES,
  extractBase64,
  formatImageSize,
  isImageAttachment,
} from "./multimodal";
export type { ImageMimeType } from "./multimodal";

export type { ChatMessageView, ChatSession, SubAgentTaskView } from "./chat";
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

// 第 3 期：工具调用与 Agent 循环
export { runAgent } from "./agent";
export type { RunAgentOptions } from "./agent";
export {
  listTools,
  listToolSummaries,
  getTool,
  validateArguments,
  parseToolArguments,
  executeTool,
  MAX_AGENT_ROUNDS,
  DEFAULT_TOOLS_ENABLED,
} from "./tools";
export type {
  ToolDefinition,
  ToolCall,
  ToolResult,
  ToolCallView,
  JsonSchema,
} from "./tools";

// 第 4 期：记忆与知识库（短期压缩 / 长期画像 / RAG）
export * from "./memory";

// 第 6 期：MCP 协议类型与纯逻辑（传输层在 web 服务端，Node-only）
export {
  MCP_PROTOCOL_VERSION,
  MCP_TOOL_PREFIX,
  makeRequest,
  nextRpcId,
  routeToolName,
  parseRoutedName,
  sanitizeName,
  hasMcpInjection,
  toToolParameters,
} from "./mcp/types";
export type {
  JsonRpcRequest,
  JsonRpcNotification,
  JsonRpcResponse,
  JsonRpcError,
  McpInitializeResult,
  McpToolDescriptor,
  McpContentItem,
  McpCallResult,
  McpServerSummary,
  McpRoutedTool,
} from "./mcp/types";

// 第 7 期：多 Agent 编排（角色白名单 / 派发器 / 成本护栏）
export {
  SUB_AGENT_ROLES,
  SUB_AGENT_MARKER,
  getSubAgentRole,
  listSubAgentSummaries,
  buildSubAgentSystemPrompt,
  DELEGATE_TOOL_NAME,
  DELEGATE_TOOL,
  DEFAULT_DELEGATION_LIMITS,
  createDelegatingExecutor,
} from "./orchestration";
export type {
  SubAgentRole,
  DelegationLimits,
  DelegationOptions,
} from "./orchestration";

// 第 8 期：可观测与评测（Trace / Span / 指标 / 脱敏）
export {
  createTraceStore,
  emptyMetrics,
  redactText,
  redactAttributes,
  redactError,
  estimateCostCNY,
  getModelPrice,
  summarizeSpans,
  formatMs,
  formatCostCNY,
  DEFAULT_MODEL_PRICE,
  MODEL_PRICES,
} from "./observability";
export type {
  Span,
  SpanKind,
  SpanStatus,
  SpanAttributes,
  SpanAttributeValue,
  SpanHandle,
  Trace,
  TraceMetrics,
  TraceSummary,
  TraceRecorder,
  TraceStore,
  TraceStoreOptions,
  ModelPrice,
} from "./observability";

// 第 8 期：回归评测（用例集 / 执行器 / 报告）
export { runEvalSuite } from "./eval";
export type {
  EvalCase,
  EvalResult,
  EvalReport,
  EvalRunnerOptions,
} from "./eval";
