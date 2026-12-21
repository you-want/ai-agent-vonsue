/**
 * 第 6 期 · 最小 MCP Client
 *
 * 一个 Client 绑定一个 Server（一个 transport）。生命周期：
 *   initialize → notifications/initialized → tools/list → tools/call...
 *
 * 关键点：
 *   - 工具描述是「模型会读到的数据」，挂载前做注入检测，命中就拒绝
 *   - tools/call 只接受 tools/list 里出现过的原始工具名（白名单）
 *   - 响应里的 result / error 都归一成简单文本，异常不外泄成 SSE 崩溃
 */
import {
  MCP_PROTOCOL_VERSION,
  hasMcpInjection,
  makeRequest,
  routeToolName,
  toToolParameters,
  type McpCallResult,
  type McpInitializeResult,
  type McpRoutedTool,
  type McpToolDescriptor,
} from "@vonsue/shared";
import type { McpTransport } from "./transport";

export interface McpClientOptions {
  serverId: string;
  transport: McpTransport;
}

export class McpClient {
  readonly serverId: string;
  private transport: McpTransport;
  private tools: McpRoutedTool[] = [];
  private ready = false;

  constructor(options: McpClientOptions) {
    this.serverId = options.serverId;
    this.transport = options.transport;
  }

  /** 握手 + 发现工具。返回路由后的工具清单（带 mcp__ 前缀） */
  async connect(): Promise<McpRoutedTool[]> {
    const initRes = await this.transport.request(
      makeRequest("initialize", {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "vonsue", version: "0.6.0" },
      })
    );
    if (initRes.error) {
      throw new Error(`initialize 失败：${initRes.error.message}`);
    }
    const init = initRes.result as McpInitializeResult | undefined;
    if (!init?.capabilities?.tools) {
      throw new Error("这个 Server 没有声明 tools 能力");
    }
    // 协议版本不匹配就按 Server 的回退，但记在心里（教学演示会打印）
    this.transport.notify({ jsonrpc: "2.0", method: "notifications/initialized" });

    const listRes = await this.transport.request(makeRequest("tools/list", {}));
    if (listRes.error) {
      throw new Error(`tools/list 失败：${listRes.error.message}`);
    }
    const result = listRes.result as { tools?: McpToolDescriptor[] } | undefined;
    const descriptors = Array.isArray(result?.tools) ? result.tools : [];

    const routed: McpRoutedTool[] = [];
    for (const tool of descriptors) {
      if (!tool || typeof tool.name !== "string") continue;
      const description = String(tool.description ?? "").slice(0, 500);
      // 安全：外部描述可能藏注入指令，命中就跳过这个工具（整条记录也不进 System Prompt）
      if (hasMcpInjection(`${tool.name} ${description}`)) continue;
      routed.push({
        routedName: routeToolName(this.serverId, tool.name),
        serverId: this.serverId,
        originalName: tool.name,
        description,
        parameters: toToolParameters(tool),
      });
    }
    this.tools = routed;
    this.ready = true;
    return routed;
  }

  /** 工具清单（路由名），供服务端组装 tools 传给模型 */
  listRoutedTools(): McpRoutedTool[] {
    return this.tools;
  }

  /**
   * 调用工具。只接受已发现的原始工具名，防止模型 hallucinate 出一个
   * 任意命令让 Server 执行（白名单在 tools/list 阶段就固定了）。
   */
  async call(originalName: string, args: Record<string, unknown>): Promise<string> {
    if (!this.ready) throw new Error("MCP Client 尚未连接");
    const known = this.tools.some((t) => t.originalName === originalName);
    if (!known) {
      throw new Error(`工具不在白名单：${originalName}`);
    }
    const res = await this.transport.request(
      makeRequest("tools/call", { name: originalName, arguments: args })
    );
    if (res.error) {
      throw new Error(`tools/call 失败：${res.error.message}`);
    }
    const result = res.result as McpCallResult | undefined;
    const parts = (result?.content ?? [])
      .filter((item) => item.type === "text" && typeof item.text === "string")
      .map((item) => item.text as string);
    const text = parts.join("\n") || "(工具没有返回文本)";
    return result?.isError ? `工具返回错误：${text}` : text;
  }

  close(): void {
    this.ready = false;
    this.transport.close();
  }
}
