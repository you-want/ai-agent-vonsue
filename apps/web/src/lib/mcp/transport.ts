/**
 * 第 6 期 · MCP 传输层
 *
 * MCP 规定两种标准传输：
 *   1) stdio —— 客户端 spawn 一个本地进程，双方按「一行一个 JSON-RPC」通信
 *   2) Streamable HTTP —— 客户端 POST JSON-RPC 到一个 URL，服务端用 SSE 或 JSON 回复
 *
 * 这里把两种都实现成同一个接口 McpTransport，客户端不用关心底层是哪一种。
 * 这是 Node-only 模块（stdio 要用 child_process），只在服务端引。
 */
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import type {
  JsonRpcNotification,
  JsonRpcRequest,
  JsonRpcResponse,
} from "@vonsue/shared";

export interface McpTransport {
  readonly kind: "stdio" | "http";
  /** 发一条请求，等对应 id 的响应。超时抛错 */
  request(msg: JsonRpcRequest, timeoutMs?: number): Promise<JsonRpcResponse>;
  /** 发一条通知（initialize 之后必须发 initialized） */
  notify(msg: JsonRpcNotification): void;
  /** 关闭连接 / 子进程 */
  close(): void;
}

/** 收请求 id → resolve，按 id 对齐响应，和 Function Calling 的 callId 一个道理 */
function createDispatcher() {
  const pending = new Map<number, (res: JsonRpcResponse) => void>();

  function dispatch(line: string) {
    let msg: JsonRpcResponse;
    try {
      msg = JSON.parse(line) as JsonRpcResponse;
    } catch {
      return; // 非 JSON 行（比如 server 打到 stdout 的日志）忽略
    }
    if (msg.jsonrpc !== "2.0" || typeof msg.id !== "number") return;
    const resolve = pending.get(msg.id);
    if (!resolve) return;
    pending.delete(msg.id);
    resolve(msg);
  }

  function wait(
    id: number,
    send: () => void,
    timeoutMs: number
  ): Promise<JsonRpcResponse> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP 请求超时：${id}`));
      }, timeoutMs);
      pending.set(id, (res) => {
        clearTimeout(timer);
        resolve(res);
      });
      try {
        send();
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(error);
      }
    });
  }

  function failAll(reason: string) {
    for (const resolve of pending.values()) {
      resolve({
        jsonrpc: "2.0",
        id: -1,
        error: { code: -1, message: reason },
      });
    }
    pending.clear();
  }

  return { dispatch, wait, failAll };
}

/* ---------------- stdio 传输 ---------------- */

export interface StdioTransportOptions {
  command: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string>;
}

export function createStdioTransport(options: StdioTransportOptions): McpTransport {
  const child: ChildProcess = spawn(options.command, options.args, {
    cwd: options.cwd,
    env: { ...process.env, ...options.env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const dispatcher = createDispatcher();
  let closed = false;

  // MCP stdio 约定：协议帧走 stdout，一行一个 JSON；stderr 是日志
  const rl = createInterface({ input: child.stdout! });
  rl.on("line", (line) => dispatcher.dispatch(line));
  child.on("exit", () => {
    closed = true;
    dispatcher.failAll("MCP Server 进程已退出");
  });

  return {
    kind: "stdio",

    request(msg, timeoutMs = 8000) {
      if (closed) return Promise.reject(new Error("MCP Server 已关闭"));
      return dispatcher.wait(msg.id, () => {
        child.stdin!.write(`${JSON.stringify(msg)}\n`);
      }, timeoutMs);
    },

    notify(msg) {
      if (closed) return;
      child.stdin!.write(`${JSON.stringify(msg)}\n`);
    },

    close() {
      if (closed) return;
      closed = true;
      rl.close();
      child.stdin?.end();
      child.kill("SIGTERM");
    },
  };
}

/* ---------------- Streamable HTTP 传输 ---------------- */

export interface HttpTransportOptions {
  url: string;
  headers?: Record<string, string>;
}

/**
 * 简化版 Streamable HTTP：
 * - POST 一个 JSON-RPC 请求
 * - 响应可能是 application/json，也可能是 text/event-stream
 * - SSE 时取第一个带 data: 的 JSON 帧（教学够用，生产要处理多帧与 session）
 */
export function createHttpTransport(options: HttpTransportOptions): McpTransport {
  const dispatcher = createDispatcher();
  let sessionId = "";
  let closed = false;

  async function post(body: string): Promise<{ text: string; contentType: string | null }> {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...options.headers,
    };
    if (sessionId) headers["mcp-session-id"] = sessionId;
    const res = await fetch(options.url, {
      method: "POST",
      headers,
      body,
    });
    const sid = res.headers.get("mcp-session-id");
    if (sid) sessionId = sid;
    const contentType = res.headers.get("content-type");
    if (!res.ok) {
      throw new Error(`MCP HTTP ${res.status}：${await res.text()}`);
    }
    return { text: await res.text(), contentType };
  }

  function extractFrame(raw: string, contentType: string | null): string {
    if (contentType?.includes("text/event-stream")) {
      const dataLine = raw
        .split("\n")
        .find((line) => line.startsWith("data:"));
      return dataLine ? dataLine.slice(5).trim() : "";
    }
    return raw.trim();
  }

  return {
    kind: "http",

    request(msg, timeoutMs = 8000) {
      if (closed) return Promise.reject(new Error("MCP transport 已关闭"));
      return dispatcher.wait(
        msg.id,
        () => {
          void post(JSON.stringify(msg))
            .then(({ text, contentType }) => {
              const frame = extractFrame(text, contentType);
              if (frame) dispatcher.dispatch(frame);
              else dispatcher.dispatch(JSON.stringify({
                jsonrpc: "2.0",
                id: msg.id,
                error: { code: -2, message: "HTTP 响应没有可解析的 JSON-RPC 帧" },
              }));
            })
            .catch((error) => {
              dispatcher.dispatch(JSON.stringify({
                jsonrpc: "2.0",
                id: msg.id,
                error: { code: -1, message: (error as Error).message },
              }));
            });
        },
        timeoutMs
      );
    },

    notify(msg) {
      // 通知不需要响应，fire-and-forget，错误吞掉（initialized 通知失败不致命）
      void post(JSON.stringify(msg)).catch(() => undefined);
    },

    close() {
      closed = true;
      sessionId = "";
    },
  };
}
