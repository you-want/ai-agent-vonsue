/**
 * 第 7 期 · 多 Agent 编排端到端验证
 *
 * 前置：LLM_DRIVER=mock pnpm --filter @vonsue/web exec next start -p 3212
 * 运行：EP07_BASE=http://127.0.0.1:3217 node apps/web/scripts/e2e-ep07.mjs
 *
 * 覆盖：角色白名单、上下文隔离、防递归、任务/并发/轮数/超时/长度护栏、
 *       并行派发与失败隔离，以及通过 chat 路由的完整编排链路。
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.EP07_BASE ?? "http://127.0.0.1:3212";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..", "..");
const TSC = path.join(ROOT, "packages", "shared", "node_modules", ".bin", "tsc");
const ENTRY = path.join(ROOT, "packages", "shared", "src", "orchestration", "index.ts");
const OUT = "/tmp/ep07-lib";

let pass = 0;
let fail = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (ok) pass += 1;
  else fail += 1;
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 把 TypeScript 编排模块临时编译成 CommonJS，方便直接对护栏做单元测试
const compiled = spawnSync(
  TSC,
  [ENTRY, "--outDir", OUT, "--module", "commonjs", "--target", "es2022",
   "--moduleResolution", "node", "--esModuleInterop", "--skipLibCheck"],
  { encoding: "utf8" }
);
if (compiled.status !== 0) {
  console.error("编译编排模块失败：", compiled.stdout, compiled.stderr);
  process.exit(1);
}
const require = createRequire(import.meta.url);
const {
  SUB_AGENT_ROLES,
  SUB_AGENT_MARKER,
  getSubAgentRole,
  buildSubAgentSystemPrompt,
  DELEGATE_TOOL,
  DELEGATE_TOOL_NAME,
  createDelegatingExecutor,
} = require(path.join(OUT, "orchestration", "index.js"));

function makeCall(name, args, id) {
  return { id, name, arguments: args, rawArguments: JSON.stringify(args) };
}
function delegateCall(role, goal, id) {
  return makeCall(DELEGATE_TOOL_NAME, { role, goal }, id);
}

/** 假 provider：主 Agent 发指定调用，子 Agent 按给定行为产出 */
function fakeProvider(behavior = {}) {
  return {
    name: "fake",
    async *streamChat(messages) {
      const sys = messages.find((m) => m.role === "system")?.content ?? "";
      if (!sys.includes(SUB_AGENT_MARKER)) {
        for (const call of behavior.mainCalls ?? []) yield { type: "tool_call", call };
        return;
      }
      behavior.onSubStart?.();
      try {
        if (behavior.subDelay) await sleep(behavior.subDelay);
        if (behavior.subError) {
          yield { type: "error", message: behavior.subError };
          return;
        }
        yield { type: "delta", text: behavior.subText ?? "子 Agent 结论" };
        yield { type: "done" };
      } finally {
        behavior.onSubEnd?.();
      }
    },
  };
}

function makeDelegator(provider, overrides = {}, hooks = {}) {
  const events = [];
  const baseTools = hooks.baseTools ?? [
    { name: "calculator", description: "calc", parameters: { type: "object", properties: {} } },
    { name: "search_knowledge", description: "search", parameters: { type: "object", properties: {} } },
  ];
  const baseExecutor = hooks.baseExecutor ?? (async (call) => ({
    callId: call.id, name: call.name, content: `ok:${call.name}`, ok: true,
  }));
  const executor = createDelegatingExecutor({
    provider,
    baseTools,
    baseExecutor,
    onEvent: (event) => events.push(event),
    ...overrides,
  });
  return { executor, events, baseTools, baseExecutor };
}

console.log("=== 角色与协议 ===");
check("预置 4 个角色", SUB_AGENT_ROLES.length === 4);
check("角色白名单拒绝未知 id", getSubAgentRole("root") === undefined);
check("角色白名单命中 researcher", getSubAgentRole("researcher")?.label === "资料核查");
check(
  "角色提示词带隔离标记与目标",
  buildSubAgentSystemPrompt(getSubAgentRole("analyst"), "核算 1+1").includes(SUB_AGENT_MARKER) &&
    buildSubAgentSystemPrompt(getSubAgentRole("analyst"), "核算 1+1").includes("核算 1+1")
);
check(
  "delegate_task 参数 enum 与角色一致",
  DELEGATE_TOOL.parameters.properties.role.enum.join(",") === SUB_AGENT_ROLES.map((r) => r.id).join(",")
);

console.log("\n=== 护栏（单元） ===");
{
  const { executor, events } = makeDelegator(fakeProvider());
  const r = await executor(delegateCall("hacker", "调工具"));
  check("非法角色被拒", !r.ok && r.content.includes("未知子 Agent 角色"));
  check("非法角色未派发子任务", events.length === 0);
}
{
  const { executor } = makeDelegator(fakeProvider());
  check("空 goal 被拒", !(await executor(delegateCall("analyst", "  "))).ok);
  check("超长 goal 被拒", !(await executor(delegateCall("analyst", "x".repeat(501)))).ok);
}
{
  let seenMessages = null;
  let seenTools = null;
  const provider = {
    name: "spy",
    async *streamChat(messages, options) {
      seenMessages = messages;
      seenTools = options?.tools ?? [];
      yield { type: "delta", text: "结论" };
      yield { type: "done" };
    },
  };
  const { executor, events } = makeDelegator(provider, {}, {
    baseTools: [
      { name: "calculator", description: "calc", parameters: { type: "object", properties: {} } },
      { name: "search_knowledge", description: "search", parameters: { type: "object", properties: {} } },
    ],
  });
  await executor(delegateCall("researcher", "查资料"));
  check(
    "上下文隔离：子 Agent 只见 system + user",
    seenMessages.length === 2 && seenMessages[0].role === "system" && seenMessages[1].role === "user"
  );
  check(
    "工具白名单：researcher 仅见 search_knowledge",
    seenTools.map((t) => t.name).join(",") === "search_knowledge"
  );
  check(
    "防递归：子 Agent 工具不含 delegate_task",
    !seenTools.some((t) => t.name === DELEGATE_TOOL_NAME)
  );
  check("产出 subagent_start / subagent_done", events.map((e) => e.type).join(",") === "subagent_start,subagent_done");
}
{
  const { executor, events } = makeDelegator(fakeProvider(), { limits: { maxTasks: 2 } });
  const results = await Promise.all([
    executor(delegateCall("analyst", "任务一", "c1")),
    executor(delegateCall("researcher", "任务二", "c2")),
    executor(delegateCall("critic", "任务三", "c3")),
  ]);
  check("任务总数上限：第 3 个被拒", results[0].ok && results[1].ok && !results[2].ok);
  check("被拒任务没有派发事件", events.filter((e) => e.type === "subagent_start").length === 2);
}
{
  let active = 0;
  let peak = 0;
  const provider = fakeProvider({
    subDelay: 80,
    onSubStart: () => { active += 1; peak = Math.max(peak, active); },
    onSubEnd: () => { active -= 1; },
  });
  const { executor, events } = makeDelegator(provider, { limits: { maxConcurrent: 1 } });
  await Promise.all([
    executor(delegateCall("analyst", "任务一", "c1")),
    executor(delegateCall("researcher", "任务二", "c2")),
  ]);
  check("并发上限生效（峰值 1）", peak === 1);
  check("并发派发仍标记 parallel", events.filter((e) => e.type === "subagent_start").every((e) => e.task.parallel));
}
{
  const provider = fakeProvider({ subDelay: 600, subError: "子任务超时", subText: "x".repeat(300) });
  const { executor, events } = makeDelegator(provider, {
    limits: { subAgentTimeoutMs: 120, maxResultChars: 40 },
  });
  const r = await executor(delegateCall("analyst", "跑一个会超时的任务"));
  check("子 Agent 超时被捕获为失败", !r.ok && r.content.includes("未完成"));
  check("超时事件正常发出", events.some((e) => e.type === "subagent_done" && !e.task.ok));
}
{
  let baseCalls = 0;
  const { executor } = makeDelegator(fakeProvider({ subText: "这是一段很长的结论".repeat(20) }), {
    limits: { maxResultChars: 30 },
  }, {
    baseExecutor: async (call) => { baseCalls += 1; return { callId: call.id, name: call.name, content: "ok", ok: true }; },
  });
  const r = await executor(delegateCall("writer", "整理要点"));
  check("结果长度被截断", r.content.length < 80, `${r.content.length} 字`);
  check("子 Agent 未调用基础执行器", baseCalls === 0);
}

console.log("\n=== chat 路由集成 ===");
async function parseEvents(response) {
  const text = await response.text();
  return text
    .split("\n\n")
    .map((chunk) => chunk.split("\n").find((line) => line.startsWith("data:")))
    .filter(Boolean)
    .map((line) => {
      try { return JSON.parse(line.slice(5).trim()); } catch { return null; }
    })
    .filter(Boolean);
}
async function chat(body) {
  return fetch(`${BASE}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      messages: [{ role: "user", content: "帮我拆解并对比一下 Agent 和聊天机器人的区别" }],
      personaId: "vonsue:v2",
      enableMemory: false,
      ...body,
    }),
  });
}
{
  const r = await chat({ enableTools: true });
  const events = await parseEvents(r);
  check("默认不启用编排", r.headers.get("X-Vonsue-Delegation") === "off");
  check("默认工具清单不含 delegate_task", !(r.headers.get("X-Vonsue-Tools") ?? "").includes("delegate_task"));
  check("默认无子 Agent 事件", !events.some((e) => e.type === "subagent_start"));
}
{
  const r = await chat({ enableTools: false, enableDelegation: true });
  check("工具关闭时编排自动失效", r.headers.get("X-Vonsue-Delegation") === "off");
}
{
  const r = await chat({ enableTools: true, enableDelegation: true });
  const events = await parseEvents(r);
  const starts = events.filter((e) => e.type === "subagent_start");
  const dones = events.filter((e) => e.type === "subagent_done");
  const delta = events.filter((e) => e.type === "delta").map((e) => e.text).join("");
  check("响应头声明编排开启", r.headers.get("X-Vonsue-Delegation") === "on");
  check("工具清单含 delegate_task", (r.headers.get("X-Vonsue-Tools") ?? "").includes("delegate_task"));
  check("主 Agent 并行派发 2 个子任务", starts.length === 2 && starts.every((t) => t.task.parallel));
  check("两个子任务都完成并回填", dones.length === 2 && dones.every((t) => t.task.ok));
  const analyst = dones.find((t) => t.task.role === "analyst");
  const researcher = dones.find((t) => t.task.role === "researcher");
  check(
    "白名单生效：analyst 未越权检索",
    Boolean(analyst) && !analyst.task.toolsUsed.includes("search_knowledge")
  );
  check(
    "白名单生效：researcher 正常检索",
    Boolean(researcher) && researcher.task.toolsUsed.includes("search_knowledge")
  );
  check("主 Agent 汇总作答", delta.includes("第 7 期 · 多 Agent 编排演示"));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
