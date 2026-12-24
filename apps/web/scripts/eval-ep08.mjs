/**
 * 第 8 期 · 回归评测脚本
 *
 * 运行：pnpm --filter @vonsue/web eval:ep08
 * 首次生成基线：EVAL_WRITE_BASELINE=1 pnpm --filter @vonsue/web eval:ep08
 *
 * 用确定性 mock provider 跑 docs/eval/cases.json，检查通过率与行为漂移；
 * 出现「基线通过但现在失败」的回归时，退出码为 1，可直接进 CI。
 */
import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..", "..");
const TSC = path.join(ROOT, "packages", "shared", "node_modules", ".bin", "tsc");
const ENTRY = path.join(ROOT, "packages", "shared", "src", "eval", "index.ts");
const OUT = "/tmp/ep08-eval-lib";
const CASES_FILE = path.join(ROOT, "docs", "eval", "cases.json");
const BASELINE_FILE = path.join(ROOT, "docs", "eval", "baseline.json");

const compiled = spawnSync(
  TSC,
  [ENTRY, "--outDir", OUT, "--module", "commonjs", "--target", "es2022",
   "--moduleResolution", "node", "--esModuleInterop", "--skipLibCheck"],
  { encoding: "utf8" }
);
if (compiled.status !== 0) {
  console.error("编译评测模块失败：", compiled.stdout, compiled.stderr);
  process.exit(1);
}

const require = createRequire(import.meta.url);
const { runEvalSuite } = require(path.join(OUT, "eval", "index.js"));

const cases = JSON.parse(await readFile(CASES_FILE, "utf8"));
let baseline = null;
try {
  baseline = JSON.parse(await readFile(BASELINE_FILE, "utf8"));
} catch {
  // 第一次运行还没有基线
}

const report = await runEvalSuite(cases);

console.log("=== 第 8 期 · 回归评测 ===");
for (const result of report.results) {
  const status = result.ok ? "✓" : "✗";
  const detail = [
    `${result.elapsedMs}ms`,
    `tools=[${result.toolCalls.join(",") || "-"}]`,
    `sub=[${result.subAgents.join(",") || "-"}]`,
    `${result.spanCount} spans`,
  ].join(" · ");
  console.log(`${status} ${result.id.padEnd(20)} ${result.name} — ${detail}`);
  for (const failure of result.failures) {
    console.log(`    ! ${failure}`);
  }
}
console.log(
  `\n通过率 ${report.passed}/${report.total} (${report.passRate}%) · ` +
  `平均 ${report.avgElapsedMs}ms · tokens=${report.totalTokens} · ` +
  `估算成本 ¥${report.estimatedCostCNY.toFixed(4)}`
);

const snapshot = {
  provider: "mock",
  total: report.total,
  passed: report.passed,
  passRate: report.passRate,
  cases: report.results.map((r) => ({
    id: r.id,
    ok: r.ok,
    tools: r.toolCalls,
    subAgents: r.subAgents,
  })),
};

if (process.env.EVAL_WRITE_BASELINE === "1") {
  await writeFile(BASELINE_FILE, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  console.log(`\n基线已写入 ${BASELINE_FILE}`);
  process.exit(report.failed > 0 ? 1 : 0);
}

if (!baseline) {
  console.log("\n尚无基线，可用 EVAL_WRITE_BASELINE=1 生成一次。");
  process.exit(report.failed > 0 ? 1 : 0);
}

let regressions = 0;
let drifts = 0;
const before = new Map(baseline.cases.map((item) => [item.id, item]));
console.log("\n=== 与基线对比 ===");
for (const item of snapshot.cases) {
  const prev = before.get(item.id);
  if (!prev) {
    console.log(`+ 新增用例 ${item.id}`);
    continue;
  }
  if (prev.ok && !item.ok) {
    console.log(`✗ 回归 ${item.id}：基线通过，现在失败`);
    regressions += 1;
  } else if (!prev.ok && item.ok) {
    console.log(`✓ 修复 ${item.id}：基线失败，现在通过`);
  }
  const prevTools = (prev.tools ?? []).join(",");
  const nowTools = item.tools.join(",");
  const prevSub = (prev.subAgents ?? []).join(",");
  const nowSub = item.subAgents.join(",");
  if (prevTools !== nowTools || prevSub !== nowSub) {
    console.log(`~ 行为漂移 ${item.id}：tools ${prevTools || "-"} → ${nowTools || "-"}；sub ${prevSub || "-"} → ${nowSub || "-"}`);
    drifts += 1;
  }
}
console.log(`基线通过率 ${baseline.passRate}% → ${report.passRate}% · 回归 ${regressions} · 漂移 ${drifts}`);
process.exit(regressions > 0 || report.failed > 0 ? 1 : 0);
