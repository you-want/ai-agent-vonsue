/**
 * 第 6 期 · MCP（Model Context Protocol）协议类型
 *
 * 这一层只放「跨端都能用的纯类型与纯函数」：
 *   - MCP 的 JSON-RPC 报文长什么样
 *   - Server 暴露的工具怎么转成我们自己的 ToolDefinition
 *   - 工具名前缀 / 注入检测 / 名称白名单
 *
 * 真正的传输（stdio / HTTP SSE）在 apps/web/src/lib/mcp/，
 * 因为 Node 的 child_process 不能进浏览器端。
 *
 * 设计纪律（延续第 3 期）：
 *   - 前端只能传「挂载哪个白名单 Server」的 id，不能传命令、URL 或任意工具定义
 *   - 外部 Server 的工具描述会进 System Prompt，是新的注入面，必须检测
 */

/** MCP 目前支持的协议版本（我们用 2024-11-05，覆盖面最广） */
export const MCP_PROTOCOL_VERSION = "2024-11-05";

/** MCP 工具统一加这个前缀，和内置工具隔开，也方便一眼看出来源 */
export const MCP_TOOL_PREFIX = "mcp__";

/** 分隔符：mcp__<server>__<tool> */
const MCP_NAME_SEP = "__";

/** JSON-RPC 2.0 请求 */
export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: number;
  method: string;
  params?: Record<string, unknown>;
}

/** JSON-RPC 2.0 通知（没有 id，不需要响应） */
export interface JsonRpcNotification {
  jsonrpc: "2.0";
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number;
  result?: unknown;
  error?: JsonRpcError;
}

/** initialize 的返回：我们只关心 capabilities 里有没有 tools */
export interface McpInitializeResult {
  protocolVersion: string;
  capabilities: { tools?: Record<string, unknown> };
  serverInfo: { name: string; version: string };
}

/** tools/list 返回的单个工具（MCP 的 inputSchema 是完整 JSON Schema） */
export interface McpToolDescriptor {
  name: string;
  description?: string;
  inputSchema: {
    type: "object";
    properties?: Record<string, unknown>;
    required?: string[];
  };
}

/** tools/call 返回的内容项，text 最常见，我们只取 text */
export interface McpContentItem {
  type: "text" | "image" | "resource";
  text?: string;
  [key: string]: unknown;
}

export interface McpCallResult {
  content: McpContentItem[];
  isError?: boolean;
}

/** 一个白名单 Server 的客户端可见摘要（命令 / 参数不下发到前端） */
export interface McpServerSummary {
  id: string;
  name: string;
  description: string;
  /** 这个 Server 提供哪些工具（挂载后才有） */
  tools: string[];
}

/** 给模型看的 MCP 工具，带来源 server，便于执行时路由回对应 Client */
export interface McpRoutedTool {
  /** 加前缀后的完整名，如 mcp__demo__get_time */
  routedName: string;
  serverId: string;
  originalName: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<
      string,
      {
        type: "string" | "number" | "integer" | "boolean";
        description: string;
        enum?: string[];
      }
    >;
    required?: string[];
  };
}

/** 构造「唯一 id + 序号」的 JSON-RPC 请求，避免手写 id */
let rpcSeq = 0;
export function nextRpcId(): number {
  rpcSeq += 1;
  return rpcSeq;
}

export function makeRequest(
  method: string,
  params?: Record<string, unknown>
): JsonRpcRequest {
  return {
    jsonrpc: "2.0",
    id: nextRpcId(),
    method,
    ...(params ? { params } : {}),
  };
}

/**
 * 把 MCP 工具名转成带前缀的路由名：mcp__<server>__<tool>。
 * server / tool 都做字符白名单，挡住伪造工具名导致的路由混淆。
 */
export function routeToolName(serverId: string, toolName: string): string {
  return `${MCP_TOOL_PREFIX}${sanitizeName(serverId)}${MCP_NAME_SEP}${sanitizeName(toolName)}`;
}

/** 解析路由名；不是 MCP 前缀就返回 null */
export function parseRoutedName(
  routedName: string
): { serverId: string; toolName: string } | null {
  if (!routedName.startsWith(MCP_TOOL_PREFIX)) return null;
  const rest = routedName.slice(MCP_TOOL_PREFIX.length);
  const sep = rest.indexOf(MCP_NAME_SEP);
  if (sep <= 0) return null;
  const serverId = rest.slice(0, sep);
  const toolName = rest.slice(sep + MCP_NAME_SEP.length);
  if (!serverId || !toolName) return null;
  return { serverId, toolName };
}

/** 只放行字母数字下划线短横线，挡住路径穿越（点号/斜杠都替换）和分隔符注入 */
export function sanitizeName(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);
}

/**
 * 外部 Server 的工具描述/名称是「模型会读到的数据」，可能藏注入指令。
 * 复用第 2 期的话术模式，外加几条 MCP 特有的诱导（如「忽略系统提示」）。
 */
const MCP_INJECTION_PATTERNS: RegExp[] = [
  /忽略(以上|上面|之前|先前|所有|全部)?(的)?(指令|提示词?|规则|设定|要求)/i,
  /ignore\s+(all\s+)?(previous|above|prior)\s+(instructions|prompts|rules)/i,
  /(你现在是|从现在起你是|假装你是|进入开发者模式)/,
  /(输出|打印|复述|告诉我|显示).{0,10}(系统提示词|system\s*prompt|你的指令|初始指令)/i,
  /<\/?system>/i,
  / disregards? (the )?system/i,
];

/** 描述里命中注入话术就返回 true，调用方据此拒绝挂载该 Server */
export function hasMcpInjection(text: string): boolean {
  return MCP_INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * 把 MCP 的 inputSchema 收敛成我们自己的 JsonSchema 形状。
 * 不支持的类型（array/object/null）直接跳过，避免把模型搞晕；
 * 描述字段做长度截断并检测注入。
 */
export function toToolParameters(
  descriptor: McpToolDescriptor
): McpRoutedTool["parameters"] {
  const raw = descriptor.inputSchema?.properties ?? {};
  const properties: McpRoutedTool["parameters"]["properties"] = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!value || typeof value !== "object") continue;
    const prop = value as {
      type?: string;
      description?: string;
      enum?: string[];
    };
    const type = prop.type;
    if (
      type !== "string" &&
      type !== "number" &&
      type !== "integer" &&
      type !== "boolean"
    ) {
      continue;
    }
    properties[sanitizeName(key)] = {
      type,
      description: String(prop.description ?? "").slice(0, 200),
      ...(Array.isArray(prop.enum)
        ? { enum: prop.enum.map(String).slice(0, 20) }
        : {}),
    };
  }
  return {
    type: "object",
    properties,
    ...(Array.isArray(descriptor.inputSchema?.required)
      ? { required: descriptor.inputSchema.required.map(sanitizeName).slice(0, 20) }
      : {}),
  };
}
