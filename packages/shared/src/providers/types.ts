/**
 * 统一的消息与流事件类型。
 * 前端和具体模型厂商之间只通过这套类型通信。
 *
 * 第 3 期：加上 tool 角色与工具调用事件，让「模型 → 工具 → 模型」的
 * Agent 循环能通过同一条 SSE 管道汇报进度。
 */
import type { ToolCall, ToolDefinition, ToolResult } from "../tools";

export type Role = "system" | "user" | "assistant" | "tool";

export interface ChatMessage {
  role: Role;
  content: string;
  /** tool 消息专用：对应哪一次工具调用 */
  toolCallId?: string;
  /** assistant 消息专用：本轮发出的工具调用 */
  toolCalls?: ToolCall[];
  /** tool 消息专用：工具名（部分厂商要求） */
  name?: string;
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
