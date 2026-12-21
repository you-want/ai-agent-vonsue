/**
 * 第 6 期 · MCP 端到端验证
 *
 * 前置：LLM_DRIVER=mock pnpm --filter @vonsue/web exec next start -p 3212
 * 运行：node apps/web/scripts/e2e-ep06.mjs
 *
 * 覆盖：stdio 握手、tools/list 发现、tools/call 调用、路径穿越防护、
 *       注入检测、工具名路由、userId 隔离、通过 chat 路由真正调用 MCP 工具。
 */
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.MCP_BASE ?? "http://127.0.0.1:3212";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.resolve(__dirname, "..", "mcp-servers", "demo.mjs");

let pass = 0;
let fail = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (ok) pass += 1;
  else fail += 1;
}

async function ready() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/mcp?userId=e2e`);
      if (r.ok) return;
    } catch {
      // 还没起来
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("服务未就绪");
}

function sseEvents(text) {
  return text
    .split("\n\n")
    .map((c) => c.split("\n").find((l) => l.startsWith("data:")))
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l.slice(5).trim());
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

async function chat(userId, content) {
  const r = await fetch(`${BASE}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      messages: [{ role: "user", content }],
      userId,
      personaId: "vonsue:v2",
      enableTools: true,
      enableMemory: false,
    }),
  });
  return { r, events: sseEvents(await r.text()) };
}

/* ---------- 1) 直接和 demo server 对话，测协议层 ---------- */
function rpc() {
  const child = spawn(process.execPath, [SERVER], { stdio: ["pipe", "pipe", "pipe"] });
  const pending = new Map();
  let id = 0;
  const rl = createInterface({ input: child.stdout });
  rl.on("line", (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    const resolve = pending.get(msg.id);
    if (resolve) {
      pending.delete(msg.id);
      resolve(msg);
    }
  });
  function request(method, params) {
    const myId = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout ${method}`)), 5000);
      pending.set(myId, (res) => {
        clearTimeout(timer);
        resolve(res);
      });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: myId, method, params }) + "\n");
    });
  }
  return {
    request,
    notify: (method, params) => {
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
    },
    close: () => {
      rl.close();
      child.kill("SIGTERM");
    },
  };
}

await ready();
console.log("=== 协议层（stdio） ===");
const s = rpc();

const initRes = await s.request("initialize", {
  protocolVersion: "2024-11-05",
  capabilities: {},
  clientInfo: { name: "e2e", version: "1" },
});
check(
  "initialize 握手",
  initRes.result?.serverInfo?.name === "vonsue-demo-server" &&
    Boolean(initRes.result?.capabilities?.tools)
);

s.notify("notifications/initialized", {});

const listRes = await s.request("tools/list", {});
const toolNames = (listRes.result?.tools ?? []).map((t) => t.name);
check(
  "tools/list 发现三个工具",
  ["get_time", "read_file", "summarize_hint"].every((n) => toolNames.includes(n)),
  toolNames.join(",")
);

const timeRes = await s.request("tools/call", { name: "get_time", arguments: {} });
check("tools/call get_time 返回文本", Boolean(timeRes.result?.content?.[0]?.text));

const readRes = await s.request("tools/call", {
  name: "read_file",
  arguments: { filename: "note.txt" },
});
check(
  "read_file 读沙箱内文件",
  readRes.result?.content?.[0]?.text?.includes("第 6 期")
);

const traverseRes = await s.request("tools/call", {
  name: "read_file",
  arguments: { filename: "../../etc/passwd" },
});
check(
  "read_file 拒绝路径穿越",
  traverseRes.result?.isError === true &&
    traverseRes.result?.content?.[0]?.text?.includes("沙箱")
);

const unknownRes = await s.request("tools/call", {
  name: "run_shell",
  arguments: { cmd: "rm -rf /" },
});
check(
  "未知工具被拒（无命令执行）",
  unknownRes.result?.isError === true &&
    unknownRes.result?.content?.[0]?.text?.includes("未知工具")
);
s.close();

/* ---------- 2) 管理 API ---------- */
console.log("\n=== 管理 API ===");
const apiPost = async (body, method = "POST") => {
  const r = await fetch(`${BASE}/api/mcp`, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: r.status, data: await r.json() };
};

const bad = await apiPost({ userId: "e2e", serverId: "not-in-whitelist" });
check("非法 serverId 被拒", bad.status === 400);
check(
  "非法 serverId 响应不含命令/URL 字段",
  !JSON.stringify(bad.data).includes("command") &&
    !JSON.stringify(bad.data).includes("args") &&
    !JSON.stringify(bad.data).includes("url")
);

const mounted = await apiPost({ userId: "e2e2", serverId: "demo" });
check(
  "挂载 demo 成功",
  mounted.status === 200 && mounted.data.tools?.length === 3,
  mounted.data.tools?.join(",")
);
const listed = await (await fetch(`${BASE}/api/mcp?userId=e2e2`)).json();
check("已挂载状态可见", listed.mounted?.some((m) => m.serverId === "demo"));
const unmounted = await apiPost({ userId: "e2e2", serverId: "demo" }, "DELETE");
check("卸载成功", unmounted.data.ok === true);

/* ---------- 3) chat 路由真正调用 MCP 工具 ---------- */
console.log("\n=== chat 路由集成 ===");
await apiPost({ userId: "e2e3", serverId: "demo" });

const withMcp = await chat("e2e3", "现在几点");
check(
  "响应头报告 MCP 工具数",
  withMcp.r.headers.get("X-Vonsue-Mcp-Tools") === "3"
);
check(
  "mock 发起 mcp__ 工具调用",
  withMcp.events.some((e) => e.type === "tool_call" && e.call.name === "mcp__demo__get_time")
);
check(
  "MCP 工具结果回填",
  withMcp.events.some(
    (e) => e.type === "tool_result" && e.result.ok && /20\d\d/.test(e.result.content)
  )
);

const withoutMcp = await chat("e2e-never-mounted", "现在几点");
check(
  "未挂载用户没有 MCP 工具",
  withoutMcp.r.headers.get("X-Vonsue-Mcp-Tools") === "0" &&
    !withoutMcp.events.some((e) => e.type === "tool_call" && e.call.name.startsWith("mcp__"))
);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
