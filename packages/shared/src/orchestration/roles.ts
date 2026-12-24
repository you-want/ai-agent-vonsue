/**
 * 第 7 期 · 子 Agent 角色白名单
 *
 * 和第 2 期人设、第 3 期工具同一条纪律：
 * 前端只能传一个「多 Agent」开关，不能传角色提示词或工具权限。
 * 角色定义、允许用的工具、轮数上限全在服务端这张表里。
 */

export interface SubAgentRole {
  readonly id: string;
  readonly label: string;
  /** 子 Agent 的 System Prompt，只描述自己的职责和边界 */
  readonly systemPrompt: string;
  /** 允许使用的工具白名单（不含 delegate_task，杜绝无限套娃） */
  readonly allowedTools: readonly string[];
}

export const SUB_AGENT_ROLES: readonly SubAgentRole[] = [
  {
    id: "researcher",
    label: "资料核查",
    systemPrompt:
      "你是资料核查子 Agent。只负责查证事实、检索资料，并给出可核对的条目。" +
      "优先调用 search_knowledge 等检索工具；没有依据就直说没有，不要编造。",
    allowedTools: ["search_knowledge"],
  },
  {
    id: "analyst",
    label: "数据分析",
    systemPrompt:
      "你是数据分析子 Agent。只负责计算、比较和量化判断。" +
      "涉及算术必须调用 calculator，不心算；结论要写清用了什么数据。",
    allowedTools: ["calculator", "get_weather"],
  },
  {
    id: "critic",
    label: "风险审查",
    systemPrompt:
      "你是风险审查子 Agent。只负责指出前提漏洞、边界条件和可能出错的地方。" +
      "可以检索资料佐证；不负责给出最终方案，只列风险与建议。",
    allowedTools: ["search_knowledge"],
  },
  {
    id: "writer",
    label: "归纳成文",
    systemPrompt:
      "你是归纳成文子 Agent。只负责把给定的要点整理成条理清晰的短段落。" +
      "不要新增未经核实的事实；没有工具结果就基于任务目标做结构化整理。",
    allowedTools: ["search_knowledge"],
  },
];

const ROLE_MAP = new Map(SUB_AGENT_ROLES.map((role) => [role.id, role]));

export function getSubAgentRole(id: string): SubAgentRole | undefined {
  return ROLE_MAP.get(id);
}

export function listSubAgentSummaries(): Array<{ id: string; label: string }> {
  return SUB_AGENT_ROLES.map(({ id, label }) => ({ id, label }));
}

/** 子 Agent 的 System Prompt 里带唯一标记，方便 mock provider 区分主/子轮次 */
export const SUB_AGENT_MARKER = "[subagent-context]";

export function buildSubAgentSystemPrompt(role: SubAgentRole, goal: string): string {
  return [
    SUB_AGENT_MARKER,
    role.systemPrompt,
    `【本次子任务】${goal}`,
    "【边界】你只处理这一个子任务，看不到主会话历史；不能派发新的子任务；" +
      "直接给出可复用的结论，不要寒暄，篇幅控制在 300 字以内。",
  ].join("\n\n");
}
