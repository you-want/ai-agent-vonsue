/**
 * 第 8 期 · 可观测与评测端到端验证
 *
 * 前置：LLM_DRIVER=mock pnpm --filter @vonsue/web exec next start -p 3218
 * 运行：EP08_BASE=http://127.0.0.1:3218 node apps/web/scripts/e2e-ep08.mjs
 *
 * 覆盖：Trace/Span 树、脱敏、容量淘汰、userId 隔离、成本估算、
 *       SSE 实时 trace 事件、/api/traces 查询、编排嵌套 span 与白名单。
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.EP08_BASE ?? "http://127.0.0.1:3218";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..", "..");
const TSC = path.join(ROOT, "packages", "shared", "node_modules", ".bin", "tsc");
const ENTRY = path.join(ROOT, "packages", "shared", "src", "observability", "index.ts");
const OUT = "/tmp/ep08-obs-lib";

let pass = 0;
let fail = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (ok) pass += 1;
  else fail += 1;
}

const compiled = spawnSync(
  TSC,
  [ENTRY, "--outDir", OUT, "--module", "commonjs", "--target", "es2022",
   "--moduleResolution", "node", "--esModuleInterop", "--skipLibCheck"],
  { encoding: "utf8" }
);
if (compiled.status !== 0) {
  console.error("编译观测模块失败：", compiled.stdout, compiled.stderr);
  process.exit(1);
}
const require = createRequire(import.meta.url);
const {
  createTraceStore,
  redactText,
  redactAttributes,
  estimateCostCNY,
  summarizeSpans,
} = require(path.join(OUT, "index.js"));

async function chat(body) {
  const { question, ...rest } = body;
  const res = await fetch(`${BASE}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: [{ role: "user", content: question }],
      personaId: "vonsue:v2",
      enableTools: true,
      enableMemory: true,
      enableVision: true,
      userId: "alice",
      sessionId: "s-ep08",
      ...rest,
    }),
  });
  const raw = await res.text();
  const events = raw
    .split("\n\n")
    .map((chunk) => chunk.split("\n").find((line) => line.startsWith("data:")))
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line.slice(5).trim());
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  return { res, events, raw };
}

/* ---------- 1. 纯逻辑单元测试 ---------- */
console.log("=== 观测层单元测试 ===");

const store = createTraceStore({ maxTraces: 3, ttlMs: 60000 });
const rec = store.start({ userId: "alice", sessionId: "s1" });
const parent = rec.span("agent.loop", "agent", { maxRounds: 5 });
const child = rec.span("tool.calculator", "tool", { tool: "calculator" }, parent.id);
child.end("ok", { ok: true });
parent.end("ok");
rec.markTTFT(42);
rec.setModel("mock");
const finished = rec.finish();
check("span 树带 parentId 与耗时", finished.spans.length === 2 &&
  finished.spans[1].parentId === finished.spans[0].id &&
  typeof finished.spans[1].durationMs === "number");
check("指标汇总统计工具与 TTFT", finished.metrics.toolCalls === 1 &&
  finished.metrics.ttftMs === 42);

const redacted = redactText("key sk-abcdefgh12345678 邮箱 a@b.com 手机 13800138000 data:image/png;base64,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
check("文本脱敏覆盖密钥/邮箱/手机/图片", !redacted.includes("sk-abcdefgh") &&
  !redacted.includes("a@b.com") && !redacted.includes("13800138000") && !redacted.includes("AAAA"), redacted);

const attrs = redactAttributes({ tool: "calculator", apiKey: "sk-secret", systemPrompt: "机密", dataUrl: "data:image/png;base64,AAA", round: 1 });
check("敏感属性键被丢弃", !("apiKey" in attrs) && !("systemPrompt" in attrs) &&
  !("dataUrl" in attrs) && attrs.tool === "calculator" && attrs.round === 1);

check("userId 隔离查询", store.get(finished.id, "bob") === undefined &&
  store.get(finished.id, "alice") !== undefined &&
  store.list("bob").length === 0);

store.start({ userId: "u1" }).finish();
store.start({ userId: "u2" }).finish();
store.start({ userId: "u3" }).finish();
check("容量上限淘汰最旧 trace", store.size === 3 && store.get(finished.id) === undefined);

check("成本估算与模型定价", estimateCostCNY(1000, 1000, "mock") === 0 &&
  estimateCostCNY(1000, 1000, "unknown-model") === 0.01);
const metrics = summarizeSpans([
  { id: "s1", traceId: "t1", name: "m", kind: "model", startMs: 0, status: "ok", attributes: { promptTokens: 500, completionTokens: 100, round: 1 } },
  { id: "s2", traceId: "t1", name: "t", kind: "tool", startMs: 1, status: "error", attributes: { tool: "calculator" } },
], 25, "mock");
check("从 span 汇总指标", metrics.promptTokens === 500 && metrics.completionTokens === 100 &&
  metrics.toolErrors === 1 && metrics.ttftMs === 25);

/* ---------- 2. HTTP 集成测试 ---------- */
console.log("\n=== HTTP 集成测试 ===");

const calc = await chat({ question: "计算 (128+37)*2" });
const traceId = calc.res.headers.get("x-vonsue-trace-id") ?? "";
check("chat 响应带 X-Vonsue-Trace-Id", calc.res.ok && Boolean(traceId), traceId);
const traceEvents = calc.events.filter((e) => e.type === "trace").map((e) => e.span);
const summaryEvent = calc.events.find((e) => e.type === "trace_summary");
check("SSE 实时推送 span 与汇总", traceEvents.length >= 4 && Boolean(summaryEvent),
  `${traceEvents.length} spans, summary=${Boolean(summaryEvent)}`);
check("包含记忆/模型/工具 span",
  traceEvents.some((s) => s.name === "memory.prepare") &&
  traceEvents.some((s) => s.kind === "model") &&
  traceEvents.some((s) => s.name === "tool.calculator"));

const listRes = await fetch(`${BASE}/api/traces?userId=alice`);
const listData = await listRes.json();
check("列表接口能查到本条 trace", listRes.ok &&
  listData.traces.some((t) => t.id === traceId));

const getRes = await fetch(`${BASE}/api/traces?userId=alice&traceId=${encodeURIComponent(traceId)}`);
const getData = await getRes.json();
const trace = getData.trace;
check("详情接口返回完整 span 树与指标", getRes.ok && trace?.spans.length >= 4 &&
  typeof trace.metrics.ttftMs === "number" && trace.metrics.toolCalls >= 1,
  `ttft=${trace?.metrics?.ttftMs}ms, tools=${trace?.metrics?.toolCalls}`);

const crossRes = await fetch(`${BASE}/api/traces?userId=bob&traceId=${encodeURIComponent(traceId)}`);
check("跨 userId 取 trace 被拒绝", crossRes.status === 404);

const secret = "sk-liveSecretKey123456789";
const secretChat = await chat({
  question: `查询 ${secret} 邮箱 alice@example.com 手机 13800138000 天气`,
  userId: "alice",
});
const secretTraceId = secretChat.res.headers.get("x-vonsue-trace-id") ?? "";
const secretDetail = await (await fetch(`${BASE}/api/traces?userId=alice&traceId=${encodeURIComponent(secretTraceId)}`)).json();
const serialized = JSON.stringify(secretDetail);
check("trace 详情不含密钥/邮箱/手机", !serialized.includes(secret) &&
  !serialized.includes("alice@example.com") && !serialized.includes("13800138000"));

const delegated = await chat({
  question: "拆解并对比两种方案",
  userId: "alice",
  enableDelegation: true,
});
const delegatedId = delegated.res.headers.get("x-vonsue-trace-id") ?? "";
const delegatedTrace = (await (await fetch(`${BASE}/api/traces?userId=alice&traceId=${encodeURIComponent(delegatedId)}`)).json()).trace;
const subSpans = delegatedTrace?.spans.filter((s) => s.kind === "subagent") ?? [];
check("编排链路产生子 Agent span", subSpans.length >= 2 &&
  subSpans.some((s) => s.attributes.role === "analyst") &&
  subSpans.some((s) => s.attributes.role === "researcher"));
check("编排指标统计子 Agent 数", delegatedTrace?.metrics.subAgents >= 2);

const toolsInSubtree = (spanId) => {
  const ids = new Set([spanId]);
  for (const span of delegatedTrace.spans) {
    if (span.parentId && ids.has(span.parentId)) ids.add(span.id);
  }
  return delegatedTrace.spans
    .filter((s) => ids.has(s.id) && s.kind === "tool" && s.attributes.tool)
    .map((s) => String(s.attributes.tool));
};
const analystSpan = subSpans.find((s) => s.attributes.role === "analyst");
const researcherSpan = subSpans.find((s) => s.attributes.role === "researcher");
check("子 Agent 工具白名单在 trace 中可验证",
  analystSpan && researcherSpan &&
  !toolsInSubtree(analystSpan.id).includes("search_knowledge") &&
  toolsInSubtree(researcherSpan.id).includes("search_knowledge"));

const noDelegation = await chat({
  question: "拆解并对比两种方案",
  userId: "alice",
  enableDelegation: false,
  enableTools: false,
});
const noDelegationId = noDelegation.res.headers.get("x-vonsue-trace-id") ?? "";
const noDelegationTrace = (await (await fetch(`${BASE}/api/traces?userId=alice&traceId=${encodeURIComponent(noDelegationId)}`)).json()).trace;
check("关闭工具与协作后没有 delegate_task/subagent span",
  noDelegation.res.headers.get("x-vonsue-delegation") === "off" &&
  !noDelegationTrace.spans.some((s) => s.name === "tool.delegate_task" || s.kind === "subagent"));

console.log(`\n=== 结果：${pass} passed, ${fail} failed ===`);
process.exit(fail > 0 ? 1 : 0);
