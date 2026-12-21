/**
 * 第 6 期 · Server 白名单与组合执行器
 *
 * 前端只能传 Server 的 id（如 "demo"），不能传命令、参数或 URL。
 * 真正的启动方式写死在这里 —— 延续第 2/3 期的「注册表只在服务端」纪律。
 */
import path from "node:path";
import {
  parseRoutedName,
  type ToolCall,
  type ToolDefinition,
  type ToolResult,
} from "@vonsue/shared";
import { executeTool } from "@vonsue/shared";
import { McpClient } from "./client";
import { createStdioTransport, createHttpTransport } from "./transport";

export interface ServerPreset {
  id: string;
  name: string;
  description: string;
  transport: "stdio" | "http";
  /** stdio 用：命令与参数（相对本模块所在 web 目录） */
  command?: string;
  args?: string[];
  cwd?: string;
  /** http 用：目标 URL */
  url?: string;
}

/** 白名单：想加新 Server，在这里加一条，前端自然能看到 */
export const SERVER_PRESETS: ServerPreset[] = [
  {
    id: "demo",
    name: "望叙演示 Server",
    description: "本地 Node 进程，提供 get_time / read_file / summarize_hint 三个工具。",
    transport: "stdio",
    command: process.execPath,
    args: [path.join(process.cwd(), "mcp-servers", "demo.mjs")],
  },
];

export function findPreset(id: string): ServerPreset | undefined {
  return SERVER_PRESETS.find((item) => item.id === id);
}

/** 给前端看的摘要（不含命令 / 参数） */
export function serverSummaries() {
  return SERVER_PRESETS.map((item) => ({
    id: item.id,
    name: item.name,
    description: item.description,
  }));
}

/** 按白名单预设建一个 Client，并连上发现工具 */
export async function connectPreset(preset: ServerPreset): Promise<McpClient> {
  const transport =
    preset.transport === "stdio"
      ? createStdioTransport({
          command: preset.command!,
          args: preset.args ?? [],
          cwd: preset.cwd,
        })
      : createHttpTransport({ url: preset.url! });
  const client = new McpClient({ serverId: preset.id, transport });
  await client.connect();
  return client;
}

/**
 * 组合执行器：mcp__ 前缀的工具路由到对应 Client，其余走内置 executeTool。
 * 这是第 6 期接进 runAgent 的唯一入口。
 */
export function createCompositeExecutor(
  clients: Map<string, McpClient>
): (call: ToolCall) => Promise<ToolResult> {
  return async (call: ToolCall): Promise<ToolResult> => {
    const routed = parseRoutedName(call.name);
    if (!routed) {
      // 内置工具：完全复用第 3 期的校验与执行
      return executeTool(call);
    }
    const client = clients.get(routed.serverId);
    if (!client) {
      return {
        callId: call.id,
        name: call.name,
        content: `MCP Server 未挂载：${routed.serverId}`,
        ok: false,
      };
    }
    try {
      const content = await client.call(routed.toolName, call.arguments);
      return { callId: call.id, name: call.name, content, ok: true };
    } catch (error) {
      return {
        callId: call.id,
        name: call.name,
        content: `MCP 工具调用失败：${error instanceof Error ? error.message : String(error)}`,
        ok: false,
      };
    }
  };
}

/** 把已挂载 Client 的工具转成模型能看的 ToolDefinition 清单 */
export function collectMcpTools(
  clients: Map<string, McpClient>
): ToolDefinition[] {
  const out: ToolDefinition[] = [];
  for (const client of clients.values()) {
    for (const tool of client.listRoutedTools()) {
      out.push({
        name: tool.routedName,
        description: tool.description,
        parameters: tool.parameters,
      });
    }
  }
  return out;
}
