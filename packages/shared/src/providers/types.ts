/**
 * 统一的消息与流事件类型。
 * 前端和具体模型厂商之间只通过这套类型通信。
 *
 * 第 3 期：加上 tool 角色与工具调用事件，让「模型 → 工具 → 模型」的
 * Agent 循环能通过同一条 SSE 管道汇报进度。
 */
import type { ToolCall, ToolDefinition, ToolResult } from "../tools";
import type { Span, TraceMetrics } from "../observability/types";

export type Role = "system" | "user" | "assistant" | "tool";

/**
 * 第 5 期：用户随消息附带的图片。
 *
 * 只收浏览器转成 data URL 的图片，不收任意文件；服务端还会再做一次
 * MIME、体积和文件头校验。content 继续保留纯文本，这样第 2～4 期的
 * 输入隔离、摘要、画像、RAG 都不用改。
 */
export interface ImageAttachment {
  type: "image";
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  /** 原始文件名，只用于界面展示；服务端限制长度 */
  name?: string;
  /** data:image/...;base64,... */
  dataUrl: string;
  /** 前端压缩后的字节数，仅用于展示与提示 */
  size?: number;
}

export interface ChatMessage {
  role: Role;
  content: string;
  /** tool 消息专用：对应哪一次工具调用 */
  toolCallId?: string;
  /** assistant 消息专用：本轮发出的工具调用 */
  toolCalls?: ToolCall[];
  /** tool 消息专用：工具名（部分厂商要求） */
  name?: string;
  /** 第 5 期：仅 user 消息允许携带图片附件 */
  attachments?: ImageAttachment[];
}

export interface Usage {
  promptTokens?: number;
  completionTokens?: number;
}

/** 服务端 -> 前端的 SSE 事件 */
export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "tool_call"; call: ToolCall }
  | { type: "tool_result"; result: ToolResult }
  /** 第 4 期：检索命中的知识库引用，前端展示来源卡片 */
  | { type: "citation"; citations: import("../memory/retrieval").CitationView[] }
  /** 第 4 期：本轮实际注入了哪些记忆（摘要 / 画像 / 知识库），用于 UI 透明化 */
  | { type: "memory"; summaryUsed: boolean; profileUsed: boolean; chunksUsed: number }
  /** 第 7 期：子 Agent 开始执行一个派发任务 */
  | {
      type: "subagent_start";
      task: {
        id: string;
        role: string;
        roleLabel: string;
        goal: string;
        parallel: boolean;
      };
    }
  /** 第 7 期：子 Agent 执行完毕（成功或失败），结果作为 tool 消息回填主 Agent */
  | {
      type: "subagent_done";
      task: {
        id: string;
        role: string;
        roleLabel: string;
        goal: string;
        ok: boolean;
        content: string;
        elapsedMs: number;
        parallel: boolean;
        toolsUsed: string[];
      };
    }
  /** 第 8 期：一个 span 结束，前端可实时画瀑布图 */
  | { type: "trace"; traceId: string; span: Span }
  /** 第 8 期：整条 trace 结束后的指标汇总 */
  | { type: "trace_summary"; traceId: string; metrics: TraceMetrics }
  | { type: "done"; usage?: Usage }
  | { type: "error"; message: string };

export interface StreamOptions {
  signal?: AbortSignal;
  /** 是否开启深度思考（模型支持时生效） */
  enableThinking?: boolean;
  /** 第 3 期：本轮可用工具清单。不传 = 普通对话 */
  tools?: ToolDefinition[];
}

/**
 * 所有模型提供商都要实现的接口。
 * 新增一家厂商 = 新增一个实现，不改前端、不改 API 路由。
 */
export interface ChatProvider {
  readonly name: string;
  streamChat(
    messages: ChatMessage[],
    options?: StreamOptions
  ): AsyncGenerator<StreamEvent>;
}
