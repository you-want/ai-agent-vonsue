/**
 * 第 8 期 · 回归评测用例与报告类型
 *
 * 一条用例描述「问什么、开哪些能力、期望发生什么」。
 * 不依赖真实模型也能跑：用确定性 mock provider 回归链路与护栏，
 * 真实模型上线前再补一套同样的用例做冒烟。
 */
export interface EvalCase {
  id: string;
  name: string;
  question: string;
  personaId?: string;
  enableTools?: boolean;
  enableDelegation?: boolean;
  /** 这些工具名必须至少出现一次 */
  expectTools?: string[];
  /** 不允许出现任何工具调用 */
  expectNoTools?: boolean;
  /** 这些角色必须至少被派发一次 */
  expectSubAgents?: string[];
  /** 不允许派发任何子 Agent */
  expectNoSubAgents?: boolean;
  /** 指定角色的子 Agent 必须调用的工具 */
  expectSubAgentTools?: Record<string, string[]>;
  /** 指定角色的子 Agent 禁止调用的工具（固化第 7 期白名单越权 bug 的回归） */
  expectForbiddenSubAgentTools?: Record<string, string[]>;
  /** 期望收到的运行时错误文案片段（如轮数上限护栏） */
  expectError?: string;
  /** 最终回答必须包含的文本 */
  expectIncludes?: string[];
  /** 最终回答禁止包含的文本 */
  expectExcludes?: string[];
  /** 是否期望命中提示词注入检测 */
  expectGuard?: boolean;
  /** 期望调用的工具轮次上限（用于验证轮数护栏） */
  maxRounds?: number;
}

export interface EvalResult {
  id: string;
  name: string;
  ok: boolean;
  failures: string[];
  elapsedMs: number;
  rounds: number;
  toolCalls: string[];
  subAgents: string[];
  answerChars: number;
  guardDetected: boolean;
  spanCount: number;
  tokens: number;
  estimatedCostCNY: number;
}

export interface EvalReport {
  generatedAt: string;
  provider: string;
  total: number;
  passed: number;
  failed: number;
  passRate: number;
  avgElapsedMs: number;
  totalTokens: number;
  estimatedCostCNY: number;
  results: EvalResult[];
}
