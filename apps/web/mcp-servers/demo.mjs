#!/usr/bin/env node
/**
 * 第 6 期 · 教学用 MCP Server（stdio）
 *
 * 按 MCP 协议实现三个方法：initialize / tools/list / tools/call。
 * 用「一行一个 JSON-RPC」和父进程通信，stdout 只写协议帧，日志走 stderr。
 *
 * 三个工具：
 *   - get_time       当前时间（可带时区）
 *   - read_file      读沙箱目录下的文本文件（路径穿越会被拒）
 *   - summarize_hint 返回一句演示用的提示
 *
 * 故意在 read_file 上做路径白名单：这是讲「外部工具也要有边界」的活例子。
 */
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SANDBOX = path.resolve(__dirname, "sandbox");

const TOOLS = [
  {
    name: "get_time",
    description: "获取指定时区的当前时间。用于回答「现在几点」这类问题。",
    inputSchema: {
      type: "object",
      properties: {
        timeZone: {
          type: "string",
          description: "IANA 时区名，如 Asia/Shanghai，留空用本地时区",
        },
      },
      required: [],
    },
  },
  {
    name: "read_file",
    description: "读取沙箱目录里的一个文本文件。只能读 demo-server/sandbox 下的文件。",
    inputSchema: {
      type: "object",
      properties: {
        filename: { type: "string", description: "相对沙箱目录的文件名，如 note.txt" },
      },
      required: ["filename"],
    },
  },
  {
    name: "summarize_hint",
    description: "返回一段演示文本，用于说明 MCP 工具可以来自任意外部进程。",
    inputSchema: { type: "object", properties: {}, required: [] },
  },
];

function ok(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
}
function fail(id, code, message) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }) + "\n");
}

async function callTool(name, args) {
  if (name === "get_time") {
    const timeZone = typeof args.timeZone === "string" && args.timeZone ? args.timeZone : undefined;
    const now = new Date();
    const text = timeZone
      ? new Intl.DateTimeFormat("zh-CN", {
          dateStyle: "full", timeStyle: "medium", timeZone,
        }).format(now)
      : now.toLocaleString("zh-CN");
    return { content: [{ type: "text", text }] };
  }

  if (name === "read_file") {
    const filename = String(args.filename ?? "");
    if (!filename) throw new Error("缺少 filename");
    // 路径穿越防护：解析后必须仍在沙箱内
    const target = path.resolve(SANDBOX, filename);
    if (target !== SANDBOX && !target.startsWith(SANDBOX + path.sep)) {
      throw new Error("不允许读取沙箱目录之外的文件");
    }
    const info = await stat(target).catch(() => null);
    if (!info?.isFile()) throw new Error("文件不存在或不是普通文件");
    const text = await readFile(target, "utf8");
    return { content: [{ type: "text", text: text.slice(0, 4000) }] };
  }

  if (name === "summarize_hint") {
    return {
      content: [{
        type: "text",
        text: "我是一个独立的 Node 进程，通过 MCP 协议把工具借给望叙。换掉我，望叙不用改一行代码。",
      }],
    };
  }

  throw new Error(`未知工具：${name}`);
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let idx;
  while ((idx = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    handle(line);
  }
});

async function handle(line) {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = msg;

  if (method === "initialize") {
    ok(id, {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "vonsue-demo-server", version: "0.1.0" },
    });
    return;
  }
  if (method === "notifications/initialized") return;
  if (method === "tools/list") {
    ok(id, { tools: TOOLS });
    return;
  }
  if (method === "tools/call") {
    try {
      const args = (params?.arguments ?? {}) ;
      const result = await callTool(String(params?.name ?? ""), args);
      ok(id, result);
    } catch (error) {
      ok(id, { content: [{ type: "text", text: `执行失败：${error.message}` }], isError: true });
    }
    return;
  }
  if (typeof id === "number") fail(id, -32601, `未知方法：${method}`);
}
