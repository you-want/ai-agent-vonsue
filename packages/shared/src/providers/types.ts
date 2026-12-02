/**
 * 统一的消息与流事件类型。
 * 前端和具体模型厂商之间只通过这套类型通信。
 */

export type Role = "system" | "user" | "assistant";

export interface ChatMessage {
  role: Role;
  content: string;
}

export interface Usage {
  promptTokens?: number;
  completionTokens?: number;
}

/** 服务端 -> 前端的 SSE 事件 */
export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "done"; usage?: Usage }
  | { type: "error"; message: string };

export interface StreamOptions {
  signal?: AbortSignal;
  /** 是否开启深度思考（模型支持时生效） */
  enableThinking?: boolean;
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
